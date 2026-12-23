# SPDX-License-Identifier: MIT
"""Build a portable model preflight page from one checked-out Pages snapshot."""
import argparse
import gzip
import json
from pathlib import Path
import re
import struct
import subprocess
import sys
import zlib

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "gamekit"))
import capacity
from retire import git, inventory
from runtime import Release, regular, sha

MAX_RAW = 256 * capacity.MIB


def unpack(data, size):
    if type(size) is not int or not 28 <= size <= MAX_RAW:
        raise ValueError("单件展开大小超出离线分析范围")
    with gzip.GzipFile(fileobj=data) as f:
        raw = f.read(size + 1)
    if len(raw) != size or struct.unpack_from("<4sII", raw) != (b"glTF", 2, size):
        raise ValueError("GLB 版本或长度不符")
    n, tag = struct.unpack_from("<I4s", raw, 12)
    if tag != b"JSON" or n % 4 or n + 28 > size:
        raise ValueError("GLB 说明段异常")
    length, tag = struct.unpack_from("<I4s", raw, n + 20)
    if tag != b"BIN\0" or n + length + 28 != size:
        raise ValueError("缺少单一内嵌缓冲区")
    doc = json.loads(raw[20:20+n])
    geom, pictures = set(), set()
    for mesh in doc["meshes"]:
        for primitive in mesh["primitives"]:
            indices = list(primitive["attributes"].values())
            if "indices" in primitive:
                indices.append(primitive["indices"])
            for index in indices:
                if not 0 <= index < len(doc["accessors"]):
                    raise ValueError("顶点记录索引越界")
                geom.add(doc["accessors"][index]["bufferView"])
    for pic in doc.get("images", []):
        pictures.add(pic["bufferView"])
    # Current campus GLBs use non-overlapping views, sometimes shared across primitives.
    bounds = []
    for index in geom | pictures:
        if not 0 <= index < len(doc["bufferViews"]):
            raise ValueError("缓冲区索引越界")
        view = doc["bufferViews"][index]
        start = view.get("byteOffset", 0)
        stop = start + view["byteLength"]
        if view["buffer"] != 0 or not 0 <= start < stop <= length:
            raise ValueError("缓冲区布局不符")
        bounds.append((start, stop))
    bounds.sort()
    if pictures & geom or any(a[1] > b[0] for a, b in zip(bounds, bounds[1:])):
        raise ValueError("视图重叠，需要人工核算")

    def weight(group):
        return sum(doc["bufferViews"][i]["byteLength"] for i in group)

    return dict(rawHash=sha(raw), raw=size, geometry=weight(geom), textures=weight(pictures))


def models(live, catalogue):
    if live.world["version"] != catalogue["version"]:
        raise ValueError("图册与游戏不同版，请先同步")
    paths = {digest: path for path, digest in live.hashes.items() if path.startswith("models/")}
    rows = []
    for item in catalogue["rows"]:
        if item["kind"] != "model":
            continue
        key, = item["assets"]
        if not re.fullmatch(r"[a-zA-Z0-9_.-]+", key) or item["id"] != "model."+key:
            raise ValueError("未知模型键")
        ref = live.world["models"][key]
        origin, = [f for f in item["files"] if f["path"] == "public/"+ref["path"]]
        if (origin["sha256"] != ref["sha256"] or origin["bytes"] != ref["bytes"]
                or not ref["path"].endswith(".glb.gz")):
            raise ValueError("图册文件与游戏不一致 " + key)
        path = regular(live.root, paths[ref["sha256"]])
        if path.stat().st_size != ref["bytes"] or sha(path.read_bytes()) != ref["sha256"]:
            raise ValueError("模型指纹不符 " + key)
        with path.open("rb") as src:
            rows.append(dict(key=key, name=item["name"], packed=ref["bytes"],
                             instances=ref.get("instances"), **unpack(src, ref["rawBytes"])))
    if not rows or len({r["key"] for r in rows}) != len(rows) or len(rows) != catalogue["counts"]["model"]:
        raise ValueError("图册静态模型条目不完整或重复")
    return sorted(rows, key=lambda r: (-r["packed"], r["key"]))


def snapshot(root):
    if Path(git(root, "rev-parse", "--show-toplevel").decode().strip()).resolve() != root:
        raise ValueError("请指定完整的 Pages 检出目录")

    def head():
        if git(root, "status", "--porcelain", "-uall"):
            raise ValueError("请使用干净的 Pages 副本")
        return git(root, "rev-parse", "HEAD").decode().strip()

    commit = head()
    sizes = inventory(root)
    if sizes != capacity.folder(root):
        raise ValueError("文件表和本地目录不一致")
    live = Release(root)
    live.verify()
    catalogue = json.loads(regular(root, "art/campus.json").read_bytes())
    rows = models(live, catalogue)
    if head() != commit:
        raise ValueError("核对期间 Pages 已改变")
    return dict(commit=commit, world=catalogue["version"], bytes=sum(sizes.values()),
                categories=capacity.distribution(sizes), budget=capacity.BUDGET, models=rows)


def render(data):
    template = Path(__file__).with_name("model_budget.html").read_text(encoding="utf-8")
    raw = json.dumps(data, ensure_ascii=True, separators=(",", ":"), allow_nan=False).replace("<", "\\u003c")
    slot = '<script type="application/json" id="snapshot">null</script>'
    if template.count(slot) != 1:
        raise ValueError("模板缺少数据位置")
    return template.replace(slot, slot.replace("null", raw))


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--pages", required=True, type=Path, help="已发布的 gh-pages 工作树，含在线美术库")
    cli.add_argument("--out", required=True, type=Path, help="站点外新建的离线 HTML 文件")
    args = cli.parse_args()
    try:
        root = args.pages.resolve(strict=True)
        if args.out.resolve().is_relative_to(root) or args.out.suffix.lower() != ".html":
            raise ValueError("请用发布目录之外的新 HTML 文件")
        data = snapshot(root)
        page = render(data)
        with args.out.open("x", encoding="utf-8") as out:
            out.write(page)
        print(f'{data["commit"][:12]} · {len(data["models"])} 个静态模型 · {args.out}')
    except (ValueError, TypeError, KeyError, IndexError, OSError, EOFError, zlib.error, subprocess.SubprocessError) as exc:
        cli.exit(1, f"未生成模型检查页 — {exc}\n")


if __name__ == "__main__":
    main()
