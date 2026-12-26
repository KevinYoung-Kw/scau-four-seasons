# SPDX-License-Identifier: MIT
"""Fetch and verify the campus base or one R69 riding scene. A completed part is never fetched twice."""
import argparse
import concurrent.futures
import errno
import hashlib
import json
import os
from pathlib import Path
import shutil
import tempfile
import time
import urllib.request

URL = "https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/"
BASE = json.loads(Path(__file__).with_name("base.json").read_text(encoding="utf-8"))


def valid(path, item):
    if not path.is_file() or path.stat().st_size != item["size"]:
        return False
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest() == item["sha256"]


def publish(staged, target):
    """Publish a verified file without clobbering an existing project."""
    try:
        os.link(staged, target)
    except OSError as exc:
        if exc.errno not in (errno.ENOTSUP, errno.EPERM, errno.ENOSYS, errno.EXDEV) and getattr(exc, 'winerror', 0) not in (1, 50):
            raise
        # Some removable drives do not support hard links.
        with staged.open("rb") as src, target.open("xb") as dst:
            shutil.copyfileobj(src, dst, 1024 * 1024)


def obtain(item, cache, offline):
    path = cache / item["name"]
    if valid(path, item):
        return path
    if offline or path.exists():
        raise ValueError(f"分卷缺失或校验失败，请检查 {path}")
    for attempt in range(3):
        try:
            with tempfile.TemporaryDirectory(dir=cache) as folder:
                temp = Path(folder) / "download"
                with urllib.request.urlopen(URL + item["name"], timeout=120) as response:
                    with temp.open("xb") as stream:
                        shutil.copyfileobj(response, stream, 1024 * 1024)
                if not valid(temp, item):
                    raise OSError("文件大小或 SHA-256 不符")
                publish(temp, path)
                print("已校验", path.name, flush=True)
                return path
        except OSError as exc:
            if attempt == 2:
                raise OSError(f"{path.name} 下载失败，重新运行可接续") from exc
            time.sleep(2 ** attempt)


def assemble(spec, folder, parts=None):
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / spec["name"]
    if target.exists():
        if valid(target, spec):
            return target
        raise FileExistsError(f"同名文件校验不符，已保留原件。请更换输出目录。{target}")
    cache = parts if parts is not None else folder / ".wushan-parts"
    if parts is None:
        cache.mkdir(exist_ok=True)
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        paths = list(pool.map(lambda item: obtain(item, cache, parts is not None), spec["parts"]))
    with tempfile.TemporaryDirectory(dir=folder) as temp:
        joined = Path(temp) / "assembled"
        with joined.open("xb") as dest:
            for path in paths:
                with path.open("rb") as source:
                    shutil.copyfileobj(source, dest, 1024 * 1024)
        if not valid(joined, spec):
            raise ValueError("合并后的底本 SHA-256 不符")
        publish(joined, target)
    return target


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=Path.cwd(), help="存放底本的目录")
    parser.add_argument("--parts", type=Path, help="从已有分卷离线合并")
    rides = json.loads(Path(__file__).with_name("rides.json").read_text(encoding="utf-8"))
    choices = {"campus": BASE, **rides}
    parser.add_argument("--model", default="campus", choices=choices,
                        help="campus 整校底本，bump 过带，pickup 取盔，buckle 扣盔")
    args = parser.parse_args()
    print("工程校验通过", assemble(choices[args.model], args.out, args.parts))
