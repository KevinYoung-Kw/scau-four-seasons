# SPDX-License-Identifier: MIT
"""Audit versioned Pages files, then optionally stage a reviewed removal list. Never push."""
from __future__ import annotations

import argparse
from collections import defaultdict
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parent))
from runtime import GAME, GameIndex, Release, regular

# Identities are a narrower set than all the files copied to the public site.
# In particular, do not infer expiry from an extension, a timestamp or a directory.
MANAGED = re.compile(
    r"engine\.[a-f0-9]{12}\.js|maps/campus\.[a-f0-9]{12}\.[a-f0-9]{12}\.json"
    r"|models/lights\.[a-f0-9]{16}\.bin\.gz"
    r"|models/[\w.-]+\.[a-f0-9]{12}\.(?:bin|gz)"
    r"|campus/[\w.-]+\.[a-f0-9]{12,16}\.(?:bin\.)?gz"
    r"|campus/pages/[a-f0-9]{16}\.gz|campus/flight/[a-f0-9]{16}\.bin\.gz"
    r"|campus/art/[\w.-]+\.[a-f0-9]{12}\.gz"
    r"|arrival/[\w-]+\.[a-f0-9]{12}\.webp"
    r"|(?:explore|art/preview|art/components)/[a-f0-9]{24}\.(?:webp|jpg)", re.ASCII)
GRACE = 24 * 60 * 60
ENTRIES = ("play.html", "explore.html", "art/index.html", "art/components/index.html")
LINKS = re.compile(rb"[A-Za-z0-9_.-]+\.(?:js|json|gz|bin|webp|jpg)\b")


def git(root, *args, data=None):
    return subprocess.check_output(["git", "-C", str(root), "--literal-pathspecs", *args],
                                   input=data, timeout=120)


def clean_head(root):
    top = Path(git(root, "rev-parse", "--show-toplevel").decode().strip()).resolve()
    if top != root or git(root, "status", "--porcelain", "-uall"):
        raise ValueError("请选择干净的独立 Pages 工作树根目录")
    if git(root, "rev-parse", "--is-shallow-repository").strip() != b"false":
        raise ValueError("无法从浅副本认定旧文件。请先取得完整 gh-pages 历史")
    return git(root, "rev-parse", "HEAD").decode().strip()


def inventory(root):
    result = {}
    for row in git(root, "ls-tree", "-rlz", "HEAD").split(b"\0"):
        if not row:
            continue
        meta, name = row.split(b"\t", 1)
        mode, kind, _, size = meta.split()
        if kind != b"blob" or mode not in (b"100644", b"100755"):
            raise ValueError("发布树存在链接或子模块，需人工核查")
        result[name.decode()] = int(size)
    return result


def references(entry, html, read_map):
    """Read data only. Never import code or run scripts from a historical release."""
    if entry != "play.html":
        prefix = {"art/index.html": "art/preview/", "art/components/index.html": "art/components/",
                  "explore.html": "explore/"}[entry]
        return {prefix + img: img[:24] for img in re.findall(r"\b[0-9a-f]{24}\.(?:webp|jpg)\b", html)}
    return GameIndex(html, read_map).hashes


def history(root, entry):
    log = git(root, "log", "--first-parent", "--format=%H %ct", "HEAD", "--", entry)
    for line in log.decode().splitlines():
        rev, timestamp = line.split()
        html = git(root, "show", rev + ":" + entry).decode()
        yield rev, int(timestamp), references(entry, html, lambda name: git(root, "show", rev + ":" + name))


def collect(versions, now):
    """Age starts when a later release replaced this one, never when a file first appeared."""
    keep, seen, protected = {}, {}, []
    replaced = None
    previous = None
    for rev, stamp, refs in versions:
        if not refs:
            raise ValueError("页面缺少有效资源清单，无法清理 " + rev)
        if refs == previous:
            replaced = stamp
            continue
        if len(protected) < 2 or replaced is None or replaced >= now - GRACE:
            protected.append(rev)
            for name, digest in refs.items():
                if name in keep and keep[name] != digest:
                    raise ValueError("保留版本复用了同名不同内容的资源 " + name)
                keep[name] = digest
        for name, digest in refs.items():
            if MANAGED.fullmatch(name):
                seen.setdefault(name, (digest, rev))
        previous, replaced = refs, stamp
    return keep, seen, protected


def other_links(root, paths, candidates):
    """Protect direct references in ancillary pages, registries and their dependencies."""
    targets = defaultdict(set)
    for name in candidates:
        targets[Path(name).name.encode()].add(name)
    queue = list(set(paths) - candidates)
    linked = set()
    while queue:
        name = queue.pop()
        if Path(name).suffix.lower() in {".html", ".htm", ".js", ".mjs", ".css", ".json",
                                         ".txt", ".md", ".svg", ".webmanifest", ".xml"}:
            for match in LINKS.finditer((root / name).read_bytes()):
                for item in targets.pop(match[0], ()):
                    linked.add(item)
                    queue.append(item)
    return linked


def plan(root, pinned, now):
    head = clean_head(root)
    paths = inventory(root)
    live = Release(root)
    live.verify()
    protected = set(live.files)
    advertised, known, retained = {}, {}, {}

    def protect(refs):
        if not refs:
            raise ValueError("保留版本缺少资源清单")
        for name, digest in refs.items():
            if name in advertised and advertised[name] != digest:
                raise ValueError("保留版本的文件指纹冲突 " + name)
            advertised[name] = digest

    for entry in ENTRIES:
        if entry not in paths:
            continue
        keep, seen, versions = collect(history(root, entry), now)
        protect(keep)
        known.update(seen)
        retained[entry] = versions
    for rev in sorted(set(pinned)):
        if not re.fullmatch("[0-9a-f]{40}", rev):
            raise ValueError("额外保留的版本应为完整的 Pages 提交号")
        git(root, "merge-base", "--is-ancestor", rev, head)
        for entry in ENTRIES:
            if git(root, "ls-tree", rev, "--", entry):
                html = git(root, "show", rev + ":" + entry).decode()
                protect(references(entry, html, lambda name: git(root, "show", rev + ":" + name)))
    protected.update(advertised)
    if not protected.issubset(paths):
        raise ValueError("保留版本已缺件，暂停清理 " + str(sorted(protected - paths)[:3]))
    for name, expected in advertised.items():
        if not hashlib.sha256(regular(root, name).read_bytes()).hexdigest().startswith(expected):
            raise ValueError("保留版本签名不符 " + name)
    candidates = (known.keys() & paths.keys()) - protected
    linked = other_links(root, paths, candidates)
    remove = []
    for name in sorted(candidates - linked):
        expected, rev = known[name]
        digest = hashlib.sha256(regular(root, name).read_bytes()).hexdigest()
        if not re.fullmatch(r"(?:[0-9a-f]{12}|[0-9a-f]{16}|[0-9a-f]{24}|[0-9a-f]{64})", expected) or not digest.startswith(expected):
            raise ValueError("文件与历史记录不符，需人工复核 " + name)
        remove.append(dict(path=name, bytes=paths[name], sha256=digest, lastSeen=rev))
    if clean_head(root) != head:
        raise ValueError("分析期间 Pages 发生变化")
    return dict(schema=1, head=head, live=live.game, graceSeconds=GRACE, pinned=sorted(set(pinned)),
                retained=retained, linked=sorted(linked), total=sum(paths.values()), remove=remove)


def stage(root, report, current):
    if report != current or clean_head(root) != current["head"]:
        raise ValueError("清单、保留范围或 Pages 版本已变化，请重新生成并核对")
    names = [item["path"] for item in current["remove"]]
    if not names:
        return
    if any(not MANAGED.fullmatch(n) for n in names):
        raise ValueError("拒绝处理非受管资源")
    git(root, "rm", "--quiet", "--pathspec-from-file=-", "--pathspec-file-nul",
        data=b"".join(n.encode() + b"\0" for n in names))
    staged = git(root, "diff", "--cached", "--name-only", "-z").decode().split("\0")[:-1]
    if sorted(staged) != names:
        raise ValueError("暂存区与计划不符，暂停发布")
    Release(root).verify()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pages", required=True, type=Path)
    parser.add_argument("--keep", action="append", default=[], help="另保留一个固定 Pages 提交，可重复")
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--plan", type=Path, help="在工作树外新建 JSON 清单")
    action.add_argument("--stage", type=Path, help="复验指定清单并仅暂存其中的过期版本文件")
    args = parser.parse_args()
    try:
        root = args.pages.resolve(strict=True)
        pinned = [json.loads((GAME / "runtime.lock.json").read_bytes())["commit"], *args.keep]
        current = plan(root, pinned, time.time())
        if args.plan:
            if args.plan.resolve().is_relative_to(root):
                raise ValueError("请将清单放在 Pages 目录外")
            with args.plan.open("x", encoding="utf-8") as out:
                json.dump(current, out, indent=2)
                out.write("\n")
        if args.stage:
            stage(root, json.loads(args.stage.read_bytes()), current)
        removed = sum(item["bytes"] for item in current["remove"])
        verb = "仅本地暂存" if args.stage else "只读预估"
        print(f'{verb} · {current["head"][:12]} · 可清理 {len(current["remove"])} 个文件，'
              f'{removed/2**20:.2f} MiB · 保留 {(current["total"]-removed)/2**20:.2f} MiB')
    except (ValueError, KeyError, TypeError, IndexError, OSError, subprocess.SubprocessError) as e:
        parser.exit(1, f"无法安全清理 Pages — {e}\n")


if __name__ == "__main__":
    main()
