# SPDX-License-Identifier: MIT
"""Record a clean, published engine snapshot. This only updates two source files."""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
import campus_release
import packs
from runtime import GAME, PROJECT, Release, sha


def encode(data, pretty=False):
    return (json.dumps(data, ensure_ascii=False, sort_keys=True, allow_nan=False,
                       indent=2 if pretty else None, separators=None if pretty else (",", ":")) + "\n").encode()


def pin(path):
    def git(*args):
        return subprocess.check_output(["git", "-C", str(path), *args], timeout=120, text=True).strip()

    if Path(git("rev-parse", "--show-toplevel")).resolve() != path.resolve() or git("status", "--porcelain"):
        raise ValueError("请指定独立、干净的 gh-pages 工作树根目录")
    commit = git("rev-parse", "HEAD")
    if not git("ls-remote", PROJECT, "refs/heads/gh-pages").startswith(commit + "\t"):
        raise ValueError("只允许锁定已发布的 gh-pages 分支顶端")
    release = Release(path)
    campus_release.check(release)
    if any(x["file"].startswith("game/") for x in release.world["index"].values()):
        raise ValueError("请使用未叠加任何共建包的基础运行版，避免重复应用")
    index = encode(packs.preview_index(release.world))
    lock = dict(schema=1, commit=commit, index=sha(index), **release.verify())
    for name, data in (("base.json", index), ("runtime.lock.json", encode(lock, True))):
        dest = GAME / name
        if dest.is_symlink() or GAME.is_symlink():
            raise ValueError("索引不能是链接")
        dest.write_bytes(data)
    print(f'{commit[:12]} · {lock["files"]} 个文件 · {len(release.world["entities"])} 个实体')


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--source", type=Path, required=True, help="已发布且干净的 gh-pages 工作目录")
    try:
        pin(cli.parse_args().source)
    except (OSError, subprocess.SubprocessError, ValueError, KeyError) as exc:
        cli.exit(1, f"无法更新索引 — {exc}\n")
