# SPDX-License-Identifier: GPL-3.0-only
"""Build an overlay index, never a second authority for the campus survey."""

import argparse
from collections import Counter
import re
from pathlib import Path

import numpy as np
import shapely as sh

from ground import (
    DATUM,
    DIST,
    cells,
    edges,
    height,
    plot_bounds,
    read,
    read_csv,
    sha,
    table,
    write,
    ways,
    Snapshot,
)
from lattice import EDGE, STEPS, OPPOSITE, digest, fingerprints, name, sample


def roadbook(live, zones):
    roster = {a["底图道路编号"]: a for a in read_csv(DIST / "roads.csv")}
    old = {a[0]: a[-1] for a in ways()}
    road_rows = []
    audit = []
    for (key, n, w, kind, line), data in zip(live.ways(), live.doc["profiles"]):
        lengths = {k: round(g.intersection(line).length, 3) for k, g in zones.items()}
        members = sorted((k for k, m in lengths.items() if m > 0), key=lambda k: -lengths[k])
        previous = roster.get(re.sub(r"^(\d+)\.\d+$", r"\1", key), {}).get("归口 Agent", "")
        if not members:
            raise ValueError("road outside campus " + key)
        owner = previous if previous in members else members[0]
        changed = key not in old or not old[key].equals_exact(line, 1e-5)
        samples = data[-1]
        counts = Counter()
        last = None
        jump = 0.0
        for d, x, z, y, sid, bed, water in samples:
            flags = []
            if not sid:
                flags.append("无单一支撑")
            if sid and "roof" in sid:
                flags.append("遇到屋面")
            if water:
                flags.append("湿区")
            if last:
                diff = abs(y - last[1])
                jump = max(jump, diff)
                if diff > 0.32 and kind != "steps":
                    flags.append("相邻采样高差大")
            last = (d, y)
            if flags:
                counts.update(flags)
                audit.append(
                    dict(
                        way=key,
                        owner=owner,
                        m=round(d, 2),
                        x=round(x, 3),
                        y=round(-z, 3),
                        z=round(y + DATUM, 3),
                        bed=round(bed + DATUM, 3),
                        face=sid,
                        flags="、".join(flags),
                    )
                )
        road_rows.append(
            dict(
                id=key,
                name=n or "",
                kind=kind,
                width=w,
                length=round(line.length, 2),
                owner=owner,
                assigned=previous,
                shared=[k for k in members if k != owner],
                adjusted=changed,
                samples=len(samples),
                review=dict(counts),
                maxStep=round(jump, 3),
                service="原台账" if owner == previous else ("需复核归口" if previous else "按区内长度暂分"),
            )
        )
    return road_rows, audit


def positions(records, other, grid, extra=None):
    old = read(records)
    new = read(other)
    result = []
    by_id = {q["id"]: q for q in new["sites"]}
    for record in old["sites"]:
        q = by_id.get(record["id"], {})
        same = bool(q.get("matches") and record["matches"] and q["geometry"] == record["geometry"])
        x, h, z = record["pivot"]
        a, b = record["expectedBounds"]
        base = h + DATUM
        ref = float(height(grid["prior"], x, -z))
        change = float(height(grid["delta"], x, -z)) / 1000
        if change != 0:
            raise ValueError("anchored collection moved " + record["id"])
        pivot = "命名锚点" if record["pivotMaxError"] is not None else record["pivotSource"]
        result.append(
            dict(
                id=record["id"],
                owner=record["zone"],
                collection=record["collection"],
                packet="campus.blend",
                status="R79 / R80",
                count=record["objects"],
                matched=same,
                source=record["source"],
                geometry=record["geometry"],
                x=x,
                y=round(-z, 4),
                z=round(base, 4),
                xzBox=[a[0], -b[2], b[0], -a[2]],
                ref=round(ref, 4),
                delta=round(base - ref, 4),
                pivot=pivot,
                review=not same or abs(base - ref) > 0.05 or pivot != "命名锚点",
                tile=name(edges(x), edges(-z)),
            )
        )
    if extra:
        for q in read(extra):
            if q["status"] not in ["source-aligned", "source-reference"]:
                continue
            lo, hi = q["bounds"]
            x, y = (lo[0] + hi[0]) * 0.5, (lo[1] + hi[1]) * 0.5
            ref = float(height(grid["prior"], x, y))
            result.append(
                dict(
                    id=q["id"],
                    owner=q["owner"],
                    collection=q["collection"],
                    packet=q["file"],
                    count=q["visible"],
                    matched=True,
                    status=q["status"],
                    source=q["sha256"],
                    geometry=q["geometry"],
                    x=round(x, 3),
                    y=round(y, 3),
                    z=None,
                    xzBox=[lo[0], lo[1], hi[0], hi[1]],
                    ref=round(ref, 4),
                    delta=None,
                    pivot="定位用外框中心 · 非锚点",
                    review=q["status"] != "source-aligned",
                    extra=q["additions"],
                    maxXY=q["maxXY"],
                    maxZ=q["maxZ"],
                    tile=name(edges(x), edges(y)),
                )
            )
    return result


def tilebook(live, zones, grid, roads, sites):
    campus = sh.union_all(list(zones.values()))
    x0, y0, x1, y1 = map(edges, campus.bounds)
    prior = grid["bed"]
    delta = grid["delta"]
    new = prior + delta.astype("f4") * 0.001
    original = dict((i[0], i[-1]) for i in live.ways())
    lines = np.asarray([original[q["id"]].buffer(q["width"] / 2) for q in roads])
    road_index = sh.STRtree(lines)
    buildings = plot_bounds()
    building_index = sh.STRtree([g for _, g in buildings])
    tiles = {}
    for ty in range(y1, y0 - 1, -1):
        for tx in range(x0, x1 + 1):
            box = sh.box(tx * EDGE, ty * EDGE, (tx + 1) * EDGE, (ty + 1) * EDGE)
            area = {a: round(g.intersection(box).area, 2) for a, g in zones.items() if g.intersects(box)}
            owners = sorted([a for a, m2 in area.items() if m2 > 0], key=lambda i: -area[i])
            if not owners:
                continue
            k = name(tx, ty)
            p, n = sample(prior, tx, ty)
            q, v = sample(new, tx, ty)
            edge = fingerprints(q, v)
            original_edge = fingerprints(p, n)
            used_roads = [roads[i]["id"] for i in sorted(road_index.query(box, predicate="intersects"))]
            used_buildings = [
                buildings[i][0] for i in sorted(building_index.query(box, predicate="intersects"))
            ]
            used_sites = [a["id"] for a in sites if box.intersects(sh.box(*a["xzBox"]))]
            r = int((1269 - (ty + 1) * EDGE) // 2) + 1
            c = int((1779 + tx * EDGE) // 2) + 1
            cut = np.s_[r : r + EDGE // 2, c : c + EDGE // 2]
            mask = grid["zone"][cut] > 0
            changed = delta[cut] != 0
            tiles[k] = dict(
                tx=tx,
                ty=ty,
                id=k,
                owners=owners,
                area=area,
                xy=list(map(int, box.bounds)),
                roadIDs=used_roads,
                footprints=used_buildings,
                sites=used_sites,
                adjacent={},
                nodes=int(mask.sum()),
                changes=int(changed.sum()),
                evidence=int(np.isfinite(grid["history"][cut]).sum()),
                locked=int((mask & (grid["protection"][cut] > 0)).sum()),
                original=digest(p, n),
                trial=digest(q, v),
                edges=edge,
                baselineEdges=original_edge,
            )
    joints = 0
    for k, t in tiles.items():
        for side, (dx, dy) in STEPS.items():
            b = name(t["tx"] + dx, t["ty"] + dy)
            if b not in tiles:
                continue
            t["adjacent"][side] = b
            for field in ["edges", "baselineEdges"]:
                if t[field][side] != tiles[b][field][OPPOSITE[side]]:
                    raise ValueError("edge mismatch " + k + " " + b)
            joints += 1
    if sum(t["nodes"] for t in tiles.values()) != np.count_nonzero(grid["zone"]):
        raise ValueError("unassigned height samples")
    return tiles, joints // 2


def plan(root, snapshot, lib, other, out, extra=None):
    live = Snapshot(snapshot)
    report = read(root / "report.json")
    if sha(root / "elevation.npz") != report["stored"] or report["live"] != live.source():
        raise ValueError("different surface snapshot")
    with np.load(root / "elevation.npz") as s:
        grid = {k: s[k] for k in s.files}
    campus, zones = cells()
    sites = positions(lib, other, grid, extra)
    roads, audit = roadbook(live, zones)
    tiles, joints = tilebook(live, zones, grid, roads, sites)
    district = {}
    for k, g in zones.items():
        owned = [q["id"] for q in tiles.values() if k in q["owners"]]
        border = {a for i in owned for a in tiles[i]["adjacent"].values() if a not in owned}
        district[k] = dict(
            zone=k,
            tiles=owned,
            neighbours=sorted(border),
            area=round(g.area, 1),
            name=next(q["name"] for q in report["zones"] if q["zone"] == k),
            box=[round(x, 1) for x in g.bounds],
            center=sh.get_coordinates(g.representative_point())[0].round(1).tolist(),
            roads=[a["id"] for a in roads if a["owner"] == k],
            shared=[a["id"] for a in roads if k in a["shared"]],
            sites=[q["id"] for q in sites if q["owner"] == k],
        )
    tree = live.trees
    dz = height(grid["delta"], tree[:, 0], -tree[:, 2])
    trees = []
    for i in np.flatnonzero(abs(dz) >= 0.5):
        x, h, z, *_ = tree[i].astype(float)
        trees.append(
            dict(
                index=int(i),
                x=round(x, 2),
                y=round(-z, 2),
                z=round(h + DATUM, 3),
                delta=round(float(dz[i]) * 0.001, 4),
                target=round(h + DATUM + float(dz[i]) * 0.001, 3),
                tile=name(edges(x), edges(-z)),
            )
        )
    out.mkdir(exist_ok=False, parents=True)
    table(
        out / "trees.csv",
        trees,
        dict(
            index="当前装配树序号",
            x="东向米",
            y="北向米",
            z="原根部Z",
            delta="试算土面增量米",
            target="随地表移动的参考Z · 未回写",
            tile="区块",
        ),
    )
    table(
        out / "roads.csv",
        roads,
        dict(
            id="装配道路键",
            name="道路名",
            kind="类型",
            width="宽米",
            length="长度米",
            owner="主责",
            shared="会签",
            assigned="原台账",
            service="依据",
            adjusted="存在装配改线",
            samples="采样数",
            review="复查线索计数",
            maxStep="相邻样点最大高差米",
        ),
    )
    table(
        out / "road-review.csv",
        audit,
        dict(
            way="道路键",
            owner="主责",
            m="里程米",
            x="东向米",
            y="北向米",
            z="拾取面Z估计",
            bed="基础面Z",
            face="运行层",
            flags="待核原因 · 非故障定论",
        ),
    )
    table(
        out / "anchors.csv",
        sites,
        dict(
            id="站点",
            owner="主责",
            collection="原生集合",
            count="核对对象",
            packet="来源文件",
            status="核对方式",
            matched="已匹配来源",
            extra="装配层补件",
            maxXY="外框水平差米",
            maxZ="外框高差米",
            pivot="依据",
            x="东向米",
            y="北向米",
            z="源锚点Z",
            ref="R74参考面Z",
            delta="高程差米 · 不可直接平移",
            tile="锚点块",
            review="需单查",
        ),
    )
    table(
        out / "tiles.csv",
        list(tiles.values()),
        dict(
            id="区块",
            owners="相交片区",
            xy="西南东北坐标",
            nodes="格点数",
            evidence="旧图插值",
            locked="保护点",
            changes="调整点",
            sites="原生集合",
            adjacent="相邻块",
            trial="试算指纹",
        ),
    )
    info = dict(
        schema=1,
        lattice=report["stored"],
        runtime=live.source(),
        sources=[sha(lib), sha(other)] + ([sha(extra)] if extra else []),
        districts=district,
        edge=EDGE,
        joints=joints,
        samplesPerEdge=EDGE + 1,
        sites=sites,
        tiles=tiles,
        roads=roads,
        treeReview=len(trees),
    )
    write(out / "layout.json", info)
    print(
        "tiles/joints/changed", len(tiles), joints, sum(q["original"] != q["trial"] for q in tiles.values())
    )
    print("sites/pivot review", len(sites), sum(k["review"] for k in sites))
    print(
        "roads/shared/assignment",
        len(roads),
        sum(bool(k["shared"]) for k in roads),
        dict(Counter(r["service"] for r in roads)),
    )
    print("review", len(audit), "trees", len(trees), "changed", len([r for r in roads if r["adjusted"]]))
    print([(k, len(a["tiles"]), len(a["roads"])) for k, a in district.items()])


if __name__ == "__main__":
    cmd = argparse.ArgumentParser()
    for k in ["grid", "snapshot", "library", "comparison", "out"]:
        cmd.add_argument(k, type=Path)
    cmd.add_argument("--extra", type=Path)
    p = cmd.parse_args()
    plan(p.grid, p.snapshot, p.library, p.comparison, p.out, p.extra)
