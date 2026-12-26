# SPDX-License-Identifier: MIT
"""Prepare only the map + play.html in a clean Pages worktree. Never commit or push."""
from __future__ import annotations

import argparse
from pathlib import Path
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parent))
import capacity
from build import CACHE, inputs, variant
from runtime import PROJECT, ROOT, Release, acquire


def check_head(root, branch):
    def git(*args):
        return subprocess.check_output(["git", "-C", str(root), *args], text=True, timeout=120).strip()
    if Path(git("rev-parse", "--show-toplevel")).resolve() != root or git("status", "--porcelain"):
        raise ValueError(f"请先在干净的独立 {branch} 目录核对合入内容")
    commit = git("rev-parse", "HEAD")
    if not git("ls-remote", PROJECT, "refs/heads/" + branch).startswith(commit + "\t"):
        raise ValueError(f"当前目录与官方 {branch} 顶端不一致")
    return commit


def preflight(pages, updates):
    report = capacity.measure(updates, capacity.folder(pages))
    print(f'预计整站 {report["projected"]/capacity.MIB:.2f} MiB，'
          f'余量 {report["headroom"]/capacity.MIB:.2f} MiB')
    if report["headroom"] < 0:
        raise ValueError("超出官网容量预算，未写入。请检查新增文件和保留的旧版本")


def prepare(pages, source, lock, base, sources):
    live, release = Release(pages), Release(source)
    release.verify(lock)
    live.verify()
    if not sources and live.game == release.game:
        raise ValueError("没有待发布的共建包，运行版未变")
    # Only the campus record and preload may change across successive content releases.
    oldpath, olddata, oldhtml = release.assemble(live.world, live.manifest["maps"]["campus"].get("mods"))
    if live.game != release.game and (oldpath != live.path or oldhtml != live.html.encode()
                                      or olddata != (pages / live.path).read_bytes()):
        raise ValueError("线上运行版或页面已经变化。先更新基础版，复测后再发布")
    path, data, html = variant(release, base, sources)
    if live.html.encode() == html:
        raise ValueError("该版本已上线")
    dest = pages / path
    if dest.resolve() != dest or (dest.exists() and dest.read_bytes() != data):
        raise ValueError(f"拒绝覆盖异常文件 {path}")
    preflight(pages, {path: len(data), "play.html": len(html)})
    with tempfile.TemporaryDirectory(dir=pages) as folder:
        tmp = Path(folder)
        (tmp / "play.html").write_bytes(html)
        if not dest.exists():
            (tmp / "world").write_bytes(data)
            (tmp / "world").rename(dest)
        (tmp / "play.html").replace(pages / "play.html")
    return path


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--pages", type=Path, required=True, help="独立的 gh-pages 工作目录")
    args = cli.parse_args()
    try:
        pages = args.pages.resolve()
        main_sha = check_head(ROOT, "main")
        pages_sha = check_head(pages, "gh-pages")
        lock, base, sources = inputs()
        path = prepare(pages, acquire(lock, CACHE), lock, base, sources)
        print(f"仅准备本地变更 · main {main_sha[:12]} · gh-pages {pages_sha[:12]}")
        print(f"请复核 play.html 与 {path}，不会自动暂存、提交或推送")
    except (OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as exc:
        cli.exit(1, f"无法准备发布 — {exc}\n")


if __name__ == "__main__":
    main()
