# SPDX-License-Identifier: GPL-3.0-only
"""Diff two Blender masters. A moved mesh is explicitly different from a changed mesh.
Both the vacated site and the new footprint contribute to impact. No author files are edited.
"""

from collections import Counter
from pathlib import Path
import argparse

import shapely as sh

from ground import read, write, table, Snapshot
from register import legacy


def classify(a, b):
    if a is None:
        return "new-name"
    if b is None:
        return "old-name"
    if a["meshKey"] != b["meshKey"]:
        return "mesh"
    if a["fingerprint"] != b["fingerprint"]:
        return "transform"
    if a["hidden"] != b["hidden"] or set(a["collections"]) != set(b["collections"]):
        return "membership"
    return "same"


def delta(a, b, contains):
    def objects(d):
        return {q["key"]: q for q in d["objects"] if q["fingerprint"]}

    old, new = objects(a), objects(b)
    result = []
    counts = Counter()

    def applies(q):
        if q is None:
            return False
        return contains.casefold() in (q["key"] + " " + " ".join(q["collections"])).casefold()

    for k in sorted(set(old) | set(new)):
        p, q = old.get(k), new.get(k)
        kind = classify(p, q)
        counts[kind] += 1
        if kind == "same" or not (applies(p) or applies(q)):
            continue
        result.append(
            dict(
                key=k,
                kind=kind,
                previous=p["collections"] if p else [],
                current=q["collections"] if q else [],
                before=p and p["bounds"],
                after=q and q["bounds"],
            )
        )
    return result, dict(counts)


def affected(rows, field, tiles, ways, margin):
    shapes = []
    for q in rows:
        if q[field]:
            x, y, _, e, n, _ = q[field]
            if x == e and y == n:
                shapes.append(sh.Point(x, y))
            elif x == e or y == n:
                shapes.append(sh.LineString([(x, y), (e, n)]))
            else:
                shapes.append(sh.box(x, y, e, n))
    if not shapes:
        return dict(bounds=None, core=[], touch=[], near=[], roads=[])
    area = sh.union_all(shapes)
    if area.is_empty:
        return dict(bounds=None, core=[], touch=[], near=[], roads=[])
    outer = area.buffer(margin) if margin else area
    sh.prepare(outer)
    core = []
    touch = []
    for key, r in tiles.items():
        region = sh.box(*r["xy"])
        if area.intersects(region):
            core.append(key)
        if outer.intersects(region):
            touch.append(key)
    near = {adj for key in touch for adj in tiles[key]["adjacent"].values()} - set(touch)
    roads = [k for k, poly in ways.items() if outer.intersects(poly)]
    return dict(bounds=list(area.bounds), core=core, touch=touch, near=sorted(near), roads=roads)


def calculate(a):
    if not 0 <= a.margin <= 64:
        raise ValueError("invalid inspection margin")
    book = read(a.layout)
    old, new = legacy(a.previous), legacy(a.current)
    live = Snapshot(a.live)
    if live.source() != book["runtime"] and (
        not a.review or not matches(read(a.review)["compatibility"], book["runtime"], live.source())
    ):
        raise ValueError("rebuild model register")
    ways = {k: g.buffer(width / 2) for k, _, width, _, g in live.ways()}
    tiles = book["tiles"]
    differences, summary = delta(old, new, a.contains)
    if not differences:
        raise ValueError("no matching changed mesh")
    pre, post = [affected(differences, key, tiles, ways, a.margin) for key in ["before", "after"]]
    roads = set(pre["roads"] + post["roads"])
    check = set(pre["touch"] + post["touch"])
    adjacent = set(pre["near"] + post["near"]) - check
    owners = sorted({v for k in check for v in tiles[k]["owners"]})
    lines = [
        dict(
            key=q["id"],
            title=q["name"],
            owner=q["owner"],
            adjacent=q["shared"],
            previous=q["id"] in pre["roads"],
            current=q["id"] in post["roads"],
        )
        for q in book["roads"]
        if q["id"] in roads
    ]
    absent = sum(not (r["before"] or r["after"]) for r in differences)
    report = dict(
        schema=1,
        fromMaster=old["sha256"],
        toMaster=new["sha256"],
        lattice=book["lattice"],
        world=live.doc["world"],
        activeScenes=[old["active"], new["active"]],
        all=summary,
        filter=a.contains,
        marginM=a.margin,
        counts=dict(Counter(q["kind"] for q in differences)),
        noSpatialExtent=absent,
        previous=pre,
        current=post,
        check=sorted(check),
        adjacent=sorted(adjacent),
        tileOwners=owners,
        roads=lines,
        note="按对象名与原网格比对。旧址和新址均按外框与路宽求交，仅提示复查范围。动画、修改器、材质和实测变动需另核。",
    )
    a.out.mkdir(exist_ok=False, parents=True)
    write(a.out / "impact.json", report)
    table(
        a.out / "changed.csv",
        differences,
        dict(
            key="原始对象键",
            kind="变化类型",
            previous="旧集合",
            current="新集合",
            before="旧三维外框",
            after="新三维外框",
        ),
    )
    table(
        a.out / "affected-roads.csv",
        lines,
        dict(
            key="装配道路键",
            title="名称",
            owner="主责",
            adjacent="相邻片区",
            previous="旧址需核",
            current="新址需核",
        ),
    )
    print(
        "changed",
        report["counts"],
        "work tiles",
        sorted(check),
        "adjacent",
        len(adjacent),
        "road segments",
        len(lines),
    )


def matches(c, current, active):
    return c["reusable"] and c["previous"] == current and c["current"] == active


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    for key in ["previous", "current", "layout", "live", "out"]:
        p.add_argument(key, type=Path)
    p.add_argument("--contains", default="")
    p.add_argument("--margin", type=float, default=4.0)
    p.add_argument("--review", type=Path)
    calculate(p.parse_args())
