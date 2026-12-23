# SPDX-License-Identifier: MIT
"""Rebuild the lakeside survey separately from the current campus and its saves."""

import argparse
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build
import huashan_east as east
from runtime import ROOT, Release, acquire, regular


def preview(target, source=None):
    lock = build.read(ROOT, "game/roads/huashan-preview.lock.json")
    source = source.resolve() if source else acquire(lock, build.CACHE)
    if target.exists() or target.is_symlink():
        raise ValueError("请选择新的预览目录")
    target = target.resolve()
    if target.is_relative_to(source) or target.is_relative_to(ROOT / "game"):
        raise ValueError("预览不能写入底包或 game 目录")
    release = Release(source)
    if not east.supports(release.world["atlas"]):
        raise ValueError("请使用本次华山调查的固定底包，禁止在已装配的校园上二次铺设")
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target.parent) as temp:
        staged = Path(temp) / "site"
        release.verify(lock, staged)
        for name in ("play.html", release.path):
            dest = staged / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(regular(source, name).read_bytes())
        path = east.apply(staged)
        result = Release(staged)
        if result.path != path or result.script != lock["script"]:
            raise ValueError("预览入口或引擎脚本不匹配")
        result.verify()
        staged.rename(target)
    print(f"华山独立预览 · {target} · {path}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", required=True, type=Path, help="新的试玩目录")
    parser.add_argument("--base", type=Path, help="已缓存的调查底包目录")
    args = parser.parse_args()
    preview(args.out, args.base)
