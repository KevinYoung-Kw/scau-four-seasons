# SPDX-License-Identifier: GPL-3.0-only
"""Read-only, content-addressed inventory of explicitly selected .blend roots.
Do not commit this private path index or infer recoverable APFS space from it.
"""

import argparse
import csv
from collections import defaultdict, Counter
import hashlib
import json
import os
from pathlib import Path
import re
import stat

SKIP = {
    ".git",
    ".venv",
    "node_modules",
    "__pycache__",
    ".npm",
    ".npm-cache",
    "wheels",
    "site-packages",
    "venv",
    ".uv-cache",
    "dist",
    "build-cache",
}
HOME = Path.home().resolve()


def row(path, root):
    st = path.lstat()
    if not stat.S_ISREG(st.st_mode):
        return
    return dict(
        path=str(path.relative_to(HOME)),
        size=st.st_size,
        time=st.st_mtime_ns,
        blocks=st.st_blocks * 512,
        filekey=str(st.st_dev) + "-" + str(st.st_ino),
        group=root.name,
        source="delivery" if root.is_relative_to(HOME / "Downloads") else "work",
    )


def filehash(path):
    with path.open("rb", buffering=0) as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def identity(r):
    return r["filekey"], r["size"], r["time"]


def collect(roots, previous=None, exclude=()):
    files = []
    errors = []
    cache = {}
    if previous:
        for r in json.loads(previous.read_text())["files"]:
            if re.fullmatch("[a-f0-9]{64}", r.get("sha256", "")):
                cache[identity(r)] = r["sha256"]
    visited = set()
    for root in roots:
        if not root.is_relative_to(HOME) or not root.is_dir() or root == HOME:
            raise ValueError("choose explicit project subtrees under your home")
        for prefix, dirs, names in os.walk(root, followlinks=False, onerror=lambda e: errors.append(str(e))):
            dirs[:] = sorted(
                n
                for n in dirs
                if n not in SKIP
                and not n.endswith(".app")
                and Path(prefix, n) not in exclude
                and not Path(prefix, n).is_symlink()
            )
            for key in sorted(names):
                if not re.search(r"\.blend\d*$", key, re.I) or key.startswith("._"):
                    continue
                p = Path(prefix, key)
                if p in visited:
                    continue
                visited.add(p)
                try:
                    f = row(p, root)
                    if not f:
                        continue
                    ident = identity(f)
                    if ident not in cache:
                        cache[ident] = filehash(p)
                    updated = row(p, root)
                    if not updated or identity(updated) != ident:
                        raise ValueError("modified while reading")
                    f["sha256"] = cache[ident]
                    files.append(f)
                except (OSError, ValueError) as err:
                    errors.append(str(p.relative_to(HOME)) + ": " + str(err))
    return dict(roots=[str(a.relative_to(HOME)) for a in roots], files=files, errors=errors)


def resolve(db, digest):
    if not re.fullmatch("[0-9a-f]{64}", digest):
        raise ValueError("supply a complete SHA-256")
    for r in db["files"]:
        if r["sha256"] != digest:
            continue
        p = HOME / r["path"]
        if not p.is_symlink() and p.is_file() and p.resolve().is_relative_to(HOME) and filehash(p) == digest:
            return p
    raise FileNotFoundError("no unchanged copy found")


def report(db, out):
    files = db["files"]
    dest = Path(out)
    dest.mkdir(exist_ok=False, parents=True)
    unique = defaultdict(list)
    for r in files:
        if not re.fullmatch(r"[a-f0-9]{64}", r["sha256"]):
            raise ValueError("incomplete inventory")
        unique[r["sha256"]].append(r)
    for copies in unique.values():
        if len({q["size"] for q in copies}) != 1:
            raise ValueError("inconsistent size")
    logical = sum(q["size"] for q in files)
    different = sum(l[0]["size"] for l in unique.values())
    stats = dict(
        roots=len(db["roots"]),
        paths=len(files),
        inodes=len({q["filekey"] for q in files}),
        logical=logical,
        inodeBytes=sum({q["filekey"]: q["size"] for q in files}.values()),
        contentBytes=different,
        copies=logical - different,
        unique=len(unique),
        repeated=sum(len(l) > 1 for l in unique.values()),
        errorCount=len(db["errors"]),
        kinds=dict(Counter(Path(q["path"]).suffix for q in files)),
        note="按逻辑字节计。路径、硬链接、APFS 共享块及依赖关系不能混为可清理容量。",
    )
    for path, info in [("inventory.json", db), ("storage.json", stats)]:
        with (dest / path).open("x", encoding="utf8") as f:
            json.dump(info, f, ensure_ascii=False, indent=1)

    def safe(t):
        return "'" + t if isinstance(t, str) and t.lstrip().startswith(("=", "+", "-", "@")) else t

    with (dest / "sources.csv").open("x", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(
            ["SHA-256", "字节", "同内容路径数", "共享文件号路径数", "位置", "目录", "相对用户主目录的路径"]
        )
        for sha, rows in sorted(unique.items(), key=lambda e: -e[1][0]["size"]):
            counts = Counter(q["filekey"] for q in rows)
            for q in rows:
                w.writerow(
                    [
                        sha,
                        q["size"],
                        len(rows),
                        counts[q["filekey"]],
                        q["source"],
                        safe(q["group"]),
                        safe(q["path"]),
                    ]
                )
    with (dest / "duplicate-groups.csv").open("x", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(
            ["SHA-256", "单份字节", "路径数", "独立文件号", "相同内容逻辑重复字节", "路径举例 · 非删除建议"]
        )
        for sha, rows in sorted(unique.items(), key=lambda e: -(len(e[1]) - 1) * e[1][0]["size"]):
            if len(rows) > 1:
                n = rows[0]["size"]
                w.writerow(
                    [
                        sha,
                        n,
                        len(rows),
                        len({r["filekey"] for r in rows}),
                        (len(rows) - 1) * n,
                        safe(rows[0]["path"]),
                    ]
                )
    print(stats)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    items = p.add_subparsers(dest="cmd", required=True)
    s = items.add_parser("scan")
    s.add_argument("out", type=Path)
    s.add_argument("roots", nargs="+", type=Path)
    s.add_argument("--reuse", type=Path)
    s.add_argument("--exclude", action="append", type=Path, default=[])
    s = items.add_parser("resolve")
    s.add_argument("inventory", type=Path)
    s.add_argument("digest")
    s = items.add_parser("report")
    s.add_argument("inventory", type=Path)
    s.add_argument("out", type=Path)
    a = p.parse_args()
    if a.cmd == "scan":
        report(collect([x.resolve() for x in a.roots], a.reuse, {x.resolve() for x in a.exclude}), a.out)
    else:
        data = json.loads(a.inventory.read_text())
        if a.cmd == "resolve":
            print(resolve(data, a.digest))
        else:
            report(data, a.out)
