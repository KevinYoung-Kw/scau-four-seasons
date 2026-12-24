# SPDX-License-Identifier: GPL-3.0-only
"""Calculate a dependency-closed subset of an existing pack. ZIP creation is opt-in."""

import argparse
import hashlib
import json
from pathlib import Path
import shutil
import zipfile


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def leaf(text):
    if (
        not text
        or text in (".", "..")
        or Path(text).name != text
        or any(c in text for c in ("/", "\\", ":", "\n", "\r"))
    ):
        raise ValueError("use a local name")
    return text


def regular(base, name):
    p = base / name
    if not p.is_file() or p.resolve() != p or not p.is_relative_to(base):
        raise ValueError("missing regular file " + str(name))
    return p


def read(root, key):
    return json.loads(regular(root, key).read_text(encoding="utf-8"))


def select(root, districts, sites):
    """Allow-list only. No directory recursion, inventory, papers, paths or Git files."""
    selected = {}
    sizes = []

    def add(group, key, expected=None):
        path = regular(root, key)
        if path not in selected:
            selected[path] = dict(
                name=path.relative_to(root).as_posix(),
                size=path.stat().st_size,
                sha256=digest(path),
                usedBy=[],
            )
        data = selected[path]
        if expected and data["sha256"] != expected:
            raise ValueError("changed file " + data["name"])
        if group not in data["usedBy"]:
            data["usedBy"].append(group)
        return data["size"]

    if not districts and not sites:
        raise ValueError("select at least one location")
    if districts:
        roster = read(root, "检查记录/Blender回读.json")["studios"]
        library = read(root, "共用底本/relief.json")
        extras = {
            "单体/" + r["file"]: r["digest"]
            for r in read(root, "共用底本/单体/districts.json")
            if r["status"] in ("source-reference", "source-aligned")
        }
        links = {"campus.blend": None, "relief.blend": library["terrain"], **extras}
        for name in sorted(set(districts)):
            item = next((q for k, q in roster.items() if k == name or q["file"] == name + ".blend"), None)
            if not item:
                raise ValueError("unregistered studio " + name)
            group = "分区工作台/" + leaf(item["file"])
            if group in {key for key, _ in sizes}:
                continue
            size = add(group, group, item["sha256"])
            if not item["libs"] or item["missing"]:
                raise ValueError("inspect unresolved libraries")
            for link in item["libs"]:
                key = link.removeprefix("//../共用底本/")
                if key not in links or link == key or ".." in Path(key).parts or Path(key).is_absolute():
                    raise ValueError("unsupported library " + link)
                size += add(group, "共用底本/" + key, links[key])
            sizes.append((group, size))
    for name in sorted(set(sites)):
        folder = "单点工作包/" + leaf(name) + "/"
        item = read(root, folder + "回读.json")
        doc = read(root, folder + "site.json")
        if (
            item["libraries"]
            or item["file"] != name + ".blend"
            or any(doc[k] != item[k] for k in ("world", "lattice"))
        ):
            raise ValueError("need a matching standalone file")
        size = add(folder, folder + item["file"], item["sha256"])
        size += add(folder, folder + "geometry.npz", doc["sha256"])
        for f in ["site.json", "回读.json", "selection.json", "models.json"]:
            if f != "models.json" or (root / (folder + f)).exists():
                size += add(folder, folder + f)
        sizes.append((folder, size))
    for file in ["分发说明.md", "LICENSE"] + (
        ["section.py", "site_studio.py", "lattice.py", "studio.py"] if sites else []
    ):
        add("说明与检查", "复建工具/" + file)
    return list(selected.values()), sizes


def plan(items, sizes, peer=None):
    files = []
    for data in items:
        done = False
        if peer:
            path = peer / data["name"]
            if path.exists():
                current = regular(peer, data["name"])
                if current.stat().st_size != data["size"] or digest(current) != data["sha256"]:
                    raise ValueError("destination has a different file, use a new folder: " + data["name"])
                done = True
        files.append(dict(**data, available=done))
    raw = sum(x["size"] for x in files)
    return dict(
        schema=1,
        standaloneBytes=sum(v for _, v in sizes),
        deduplicatedBytes=raw,
        commonToolsBytes=sum(x["size"] for x in files if "说明与检查" in x["usedBy"]),
        transferBytes=sum(x["size"] for x in files if not x["available"]),
        files=files,
    )


def archive(root, doc, target):
    if target.suffix.lower() != ".zip":
        raise ValueError("use a .zip file")
    with zipfile.ZipFile(target, "x", compression=zipfile.ZIP_DEFLATED, compresslevel=3) as z:
        for record in doc["files"]:
            if not record["available"]:
                path = regular(root, record["name"])
                with z.open(record["name"], "w", force_zip64=True) as dst, path.open("rb") as src:
                    shutil.copyfileobj(src, dst, 1 << 20)
        z.writestr("handoff.json", json.dumps(doc, ensure_ascii=False, indent=1))
    with zipfile.ZipFile(target) as z:
        if json.loads(z.read("handoff.json")) != doc:
            raise ValueError("archive inventory")
        for record in doc["files"]:
            if not record["available"]:
                with z.open(record["name"]) as src:
                    if hashlib.file_digest(src, "sha256").hexdigest() != record["sha256"]:
                        raise ValueError("archived bytes changed")


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("root", type=Path)
    cli.add_argument("--district", action="append", default=[])
    cli.add_argument("--site", action="append", default=[])
    cli.add_argument("--have", type=Path, help="existing matching destination, checked read-only")
    cli.add_argument("--zip", type=Path, help="optional new ZIP")
    a = cli.parse_args()
    base = a.root.resolve()
    if a.have and not a.have.is_dir():
        raise FileNotFoundError("check the existing folder")
    info = plan(*select(base, a.district, a.site), a.have.resolve() if a.have else None)
    print(json.dumps({k: v for k, v in info.items() if k != "files"}, indent=1))
    if a.zip:
        archive(base, info, a.zip)
        print(a.zip.name, a.zip.stat().st_size, digest(a.zip))
