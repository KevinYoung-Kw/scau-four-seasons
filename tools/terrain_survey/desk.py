# SPDX-License-Identifier: GPL-3.0-only
"""Assemble a single private, network-free HTML inspection desk."""

import argparse
import base64
import gzip
import json
from pathlib import Path
import re

import contourpy
import numpy as np
import shapely as sh
from scipy import ndimage as nd

from ground import (
    ROOT,
    INPUT,
    DIST,
    DATUM,
    X0,
    Y0,
    STEP,
    atlas,
    cells,
    read,
    sha,
    write,
    read_csv,
    Snapshot,
    authored_sites,
)

HERE = Path(__file__).resolve().parent


def encode(b):
    return base64.b64encode(gzip.compress(b, compresslevel=6, mtime=0)).decode("ascii")


def packed(value):
    return encode(json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode())


def paths(geom, tol=0.23):
    out = []
    for part in sh.get_parts(sh.simplify(geom, tol)):
        if not isinstance(part, sh.Polygon):
            continue
        for ring in [part.exterior, *part.interiors]:
            out.append(np.asarray(ring.coords).round(2).tolist())
    return out


def contours(ground, campus, zones):
    y, x = ground.shape
    valid = nd.binary_dilation(zones != 0, iterations=3)
    # Cartographic contours from the modelling surface only. They are
    # explicitly not attested historical contours.
    c = contourpy.contour_generator(
        x=X0 + np.arange(x) * STEP,
        y=Y0 - np.arange(y) * STEP,
        z=np.ma.array(nd.gaussian_filter(ground, 1.15), mask=~valid),
    )
    return [
        [level, np.asarray(sh.simplify(sh.LineString(row), 0.6).coords).round(1).tolist()]
        for level in range(-20, 28, 2)
        for row in c.lines(level)
        if len(row) > 6
    ]


def context(site, base):
    ref = {q["轮廓编号"]: q for q in read_csv(DIST / "footprints.csv")}
    names = read_csv(DIST / "buildings.csv")
    inventory = {q["对应轮廓或候选"]: q for q in names if q["对应轮廓或候选"]}
    buildings = []
    seen = set()
    for k, title, shape, *_ in read(INPUT / "terrain74/blocks.json"):
        key = str(k)
        g = sh.from_geojson(shape).buffer(0)
        if g.is_empty:
            continue
        row = ref.get(key, {})
        station = inventory.get(key, {})
        point = g.representative_point()
        match = station.get("主体名称") if station else None
        label = match or row.get("工程标注") or title or ""
        if not site.intersects(g):
            label = ""
        obj = dict(
            id=key,
            title=str(label),
            xy=[round(point.x, 1), round(point.y, 1)],
            paths=paths(g),
            zone=row.get("归口 Agent", ""),
            clue=row.get("楼名或定位线索", ""),
            code=row.get("核查编号", ""),
            kind=row.get("关联情况", ""),
            inside=site.intersects(g),
        )
        buildings.append(obj)
        seen.add(key)
    # Some census entries have no proven match to a footprint. Keep their
    # names searchable, but limit the result to the district.
    refs = [
        [
            q["编号"],
            q["主体名称"],
            q["负责 Agent"],
            q["对应轮廓或候选"] if q["对应轮廓或候选"] in seen else "",
        ]
        for q in names
    ]
    ponds = [a for a in read(INPUT / "geo/extension.json") if a["kind"] == "pond"]
    water = [paths(atlas.poly(r).buffer(0)) for r in base["water"] + base["context_water"] + ponds]
    sports = [paths(atlas.poly(r).buffer(0)) for r in base["sport"] if len(r["xy"]) > 2]
    return buildings, water, sports, refs


def make(root, layout, live, survey, plan, output, secondary=None):
    info = read(root / "report.json")
    book = read(layout)
    obs = read(survey)
    data = Snapshot(live)
    if (
        info["live"] != data.source()
        or book["runtime"] != info["live"]
        or info["stored"] != sha(root / "elevation.npz")
        or book["lattice"] != info["stored"]
        or info["source"] != obs["source"]["fileSha256"]
    ):
        raise ValueError("mixed sources")
    with np.load(root / "elevation.npz") as f:
        grid = {k: f[k] for k in f.files}
    zones = grid["zone"]
    site, poly = cells()
    base = read(INPUT / "geo/base.json")
    buildings, water, sports, refs = context(site, base)
    shapes = {k: paths(p, 0.35) for k, p in poly.items()}
    periphery = paths(site, 0.2)
    old = grid["history"]
    correction = grid["delta"]
    # Compact reconstruction arrays. The historical value uses centimetres.
    # Current and proposed original Blender values use millimetres.
    arrays = []
    for q in [
        np.rint(grid["bed"] * 1000),
        np.rint(grid["prior"] * 1000),
        np.where(np.isfinite(old), np.rint(old * 100), -32768),
        correction,
    ]:
        if q.min() < -32768 or q.max() > 32767:
            raise ValueError("choose wider data type")
        v = q.astype("<i2")
        if len(arrays) < 2:
            v[~nd.binary_dilation(zones > 0, iterations=4)] = 0
        arrays.append(v)
    # Horizontal byte-plane differences retain exact millimetres.
    channels = []
    for v in arrays:
        b = np.diff(v, axis=1, prepend=np.zeros((len(v), 1), dtype="<i2")).astype("<u2")
        channels.extend([(b & 255).astype("u1"), (b >> 8).astype("u1")])
    channels.extend([zones, grid["protection"]])
    rasters = encode(b"".join(x.tobytes() for x in channels))
    selected = []
    for r in obs["observations"]:
        if not r.get("zone"):
            continue
        selected.append(
            [r["x"], r["y"], r["h"], r["text"], r["kind"], r["paired"], r["reason"], r.get("symbol")]
        )
    traced = [
        dict(id=r["id"], labels=r["labels"], h=r["h"], pts=r["points"]) for r in obs["curves"] if r["inside"]
    ]
    supplement = read(secondary) if secondary else None
    if supplement and (
        supplement["compatibility"]["previous"] != data.source()
        or not supplement["compatibility"]["reusable"]
    ):
        raise ValueError("rebuild road checks")
    physics = {(q["id"], q["i"]): q for q in supplement["physics"]["rows"]} if supplement else {}
    trees = []
    if supplement and supplement.get("trees"):
        treefile = secondary.parent / "tree-contact.csv"
        if sha(treefile) != supplement["trees"]:
            raise ValueError("stale tree register")
        for row in read_csv(treefile):
            trees.append(
                [int(row["当前快照树序号"])]
                + [
                    float(row[k])
                    for k in ["东向米", "北向米", "原根部Z", "Blender土面增量米", "游戏格网增量米"]
                ]
            )
    candidates = []
    parcel = ROOT / "game/roads/huashan-parcel.json"
    if parcel.is_file():
        for k, row in read(parcel)["walksEN"].items():
            candidates.append(
                dict(
                    id=k,
                    name="华山快递站 · " + ("凹廊" if k.endswith("arcade") else "外阶"),
                    source="game/roads/huashan-parcel.json",
                    pts=row,
                )
            )
    if (ROOT / "src/campus/addons/zijing_detail").is_dir():
        import sys

        sys.path.insert(0, str(ROOT / "src/campus/addons"))
        from build_zijing import median

        candidates.append(
            dict(
                id="bridge-detail",
                name="紫荆桥 · 精修方案",
                source="src/campus/addons/zijing_detail",
                pts=[[x, round(median(x), 3)] for x in range(307, 560, 2)],
            )
        )
    roads = []
    if len(data.doc["profiles"]) != len(book["roads"]):
        raise ValueError("route count changed")
    for row, ref in zip(data.doc["profiles"], book["roads"]):
        if ref["id"] != row[0]:
            raise ValueError("route order")
        profile = []
        problems = []
        for i, q in enumerate(row[5]):
            check = physics.get((ref["id"], i))
            h, host = q[3], q[4]
            if check:
                if check["state"] == "point-clear":
                    h, host = check["contactY"], check["contact"]
                else:
                    problems.append(
                        dict(
                            i=i,
                            m=round(q[0], 2),
                            xy=[round(q[1], 3), round(-q[2], 3)],
                            test=check["reason"],
                            host=check["contact"],
                            levels=[dict(id=p["id"], z=round(p["y"] + DATUM, 3)) for p in check["levels"]],
                        )
                    )
                    if not check["contact"]:
                        host = None
            profile.append(
                [
                    round(q[0], 2),
                    round(q[1], 2),
                    round(-q[2], 2),
                    round(h + DATUM, 3),
                    host,
                    q[6],
                    check["reason"] if check else "",
                ]
            )
        roads.append(dict(**ref, pts=[[x, -z] for x, z in row[4]], profile=profile, issues=problems))
    trial = grid["prior"] + correction * 0.001
    lines = contours(trial, site, zones)
    t = book["tiles"]
    tiles = {
        k: {b: v for b, v in r.items() if b not in ("edges", "baselineEdges", "original")}
        for k, r in t.items()
    }
    notes = {p + ":" + k: [round(x, 2) for x in coords] for (p, k), coords in authored_sites().items()}
    obj = dict(
        schema=1,
        overview=info,
        limits=[X0, Y0, STEP],
        districts=book["districts"],
        shapes=shapes,
        periphery=periphery,
        buildings=buildings,
        water=water,
        sports=sports,
        sites=book["sites"],
        bounds=notes,
        labels=selected,
        lines=traced,
        controls={k: v for k, v in obs["registration"].items() if k != "rows"},
        plan=read(plan) if plan else None,
        trees=trees,
        candidates=candidates,
        physical=supplement and supplement["physics"]["counts"],
        comparison=supplement and supplement["compatibility"]["current"],
        contours=lines,
        roads=roads,
        joints=book["joints"],
        tiles=tiles,
        entries=refs,
        treeReview=book["treeReview"],
    )
    write(output, dict(domain=packed(obj), values=rasters))
    print("bytes", output.stat().st_size, len(rasters), "paths", len(lines), "points", len(selected))


def render(cache, output):
    raw = cache.read_text(encoding="utf8")
    if not re.fullmatch(r'[\{\}":a-zA-Z0-9,+=/\n]+', raw):
        raise ValueError("unexpected HTML payload")
    doc = (HERE / "desk.html").read_text(encoding="utf8")
    code = (HERE / "desk.js").read_text(encoding="utf8")
    with output.open("x", encoding="utf8") as f:
        f.write(doc.replace("/* SCRIPT */", code).replace("/* DATA */", raw))
    print(output.name, output.stat().st_size)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    c = p.add_subparsers(dest="task", required=True)
    b = c.add_parser("collect")
    for n in ["root", "layout", "live", "survey", "cache"]:
        b.add_argument(n, type=Path)
    b.add_argument("--plan", type=Path)
    b.add_argument("--secondary", type=Path)
    b = c.add_parser("html")
    b.add_argument("cache", type=Path)
    b.add_argument("output", type=Path)
    a = p.parse_args()
    if a.task == "collect":
        make(a.root, a.layout, a.live, a.survey, a.plan, a.cache, a.secondary)
    else:
        render(a.cache, a.output)
