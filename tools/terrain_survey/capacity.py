# SPDX-License-Identifier: GPL-3.0-only
"""Plan marginal bytes for an incoming batch. Does not move, replace or delete anything."""

import argparse
import json
from pathlib import Path
import re
import shutil

from catalog import filehash, resolve


def plan(db, paths, capacity=400_000_000_000, reserve=100_000_000_000, extra=0):
    if capacity <= 0 or not 0 <= reserve < capacity or extra < 0:
        raise ValueError("check capacity, reserve and build bytes")
    catalog = {}
    for row in db["files"]:
        key = row["sha256"]
        if (
            not re.fullmatch("[a-f0-9]{64}", key)
            or row["size"] < 0
            or catalog.setdefault(key, row["size"]) != row["size"]
        ):
            raise ValueError("inconsistent inventory")
    batch = {}
    result = []
    for p in paths:
        stat = p.lstat()
        if p.is_symlink() or not p.is_file():
            raise ValueError("expect ordinary files")
        key = filehash(p)
        end = p.lstat()
        if (stat.st_ino, stat.st_size, stat.st_mtime_ns) != (end.st_ino, end.st_size, end.st_mtime_ns):
            raise ValueError("changed during scan")
        if key in catalog and catalog[key] != stat.st_size:
            raise ValueError("size mismatch")
        kind = "add"
        if key in batch:
            kind = "same-batch"
        elif key in catalog:
            # A cached hash alone is not an available library. Re-open the source.
            try:
                resolve(db, key)
                kind = "verified-library"
            except (FileNotFoundError, PermissionError):
                kind = "restore-unavailable"
        added = stat.st_size if kind in ("add", "restore-unavailable") else 0
        batch[key] = stat.st_size
        result.append(dict(name=p.name, sha256=key, bytes=stat.st_size, action=kind, copyBytes=added))
    different = sum(catalog.values())
    existing = sum(row["size"] for row in db["files"])
    newContent = sum(size for k, size in batch.items() if k not in catalog)
    ingest = sum(r["copyBytes"] for r in result)
    packed = different + newContent
    raw = sum(r["bytes"] for r in result)
    return dict(
        schema=1,
        sourceErrors=len(db.get("errors", [])),
        capacity=capacity,
        reserve=reserve,
        unindexedAndBuildBytes=extra,
        existingLogicalBytes=existing,
        existingUniqueBytes=different,
        batchBytes=raw,
        addedUniqueBytes=newContent,
        copyBytes=ingest,
        uniqueAfterBytes=packed,
        headroomIfOneCopy=capacity - reserve - extra - packed,
        headroomIfAllPathsCopied=capacity - reserve - extra - existing - raw,
        items=result,
        note="十进制字节。按清单模拟新库和全路径复制的预算，未计入清单外数据、贴图依赖和快照时不能当作磁盘余量。",
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("inventory", type=Path)
    p.add_argument("files", nargs="*", type=Path)
    p.add_argument("--gb", type=float, default=400.0)
    p.add_argument("--reserve-gb", type=float, default=100.0)
    p.add_argument(
        "--extra-bytes",
        type=int,
        default=0,
        help="known dependencies, caches, other users or trial bake space",
    )
    p.add_argument("--volume", type=Path, help="optional actual target mount to inspect")
    p.add_argument("--out", type=Path)
    a = p.parse_args()
    doc = plan(
        json.loads(a.inventory.read_text()),
        a.files,
        round(a.gb * 1e9),
        round(a.reserve_gb * 1e9),
        a.extra_bytes,
    )
    if a.volume:
        space = shutil.disk_usage(a.volume)
        doc["reportedVolume"] = dict(total=space.total, free=space.free)
    text = json.dumps(doc, ensure_ascii=False, indent=2)
    if a.out:
        with a.out.open("x", encoding="utf-8") as stream:
            stream.write(text + "\n")
    else:
        print(text)
