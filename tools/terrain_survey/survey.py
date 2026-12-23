# SPDX-License-Identifier: GPL-3.0-only
"""Read the historical DWG locally. Fit horizontal coordinates only.
All numerical observations remain separate from the current source and game.
"""

import argparse
import csv
import hashlib
import json
import math
import re
import subprocess
import sys
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import shapely as sh
from scipy.optimize import least_squares
from scipy.spatial import cKDTree
from shapely.ops import polygonize

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
INPUT = ROOT / "src/campus/terrain74/inputs"
sys.path.insert(0, str(ROOT / "src/districts"))
import atlas  # existing survey ownership, not a second copy of the boundary logic


def sha(path):
    with Path(path).open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def read(path):
    return json.loads(Path(path).read_text(encoding="utf-8-sig"))


def write(path, data):
    with Path(path).open("x", encoding="utf8") as f:
        json.dump(data, f, ensure_ascii=False, allow_nan=False, separators=(",", ":"))
        f.write("\n")


def table(path, rows, cols):
    with Path(path).open("x", encoding="utf-8-sig", newline="") as stream:
        w = csv.writer(stream)
        w.writerow(list(cols.values()))
        for row in rows:
            vals = [row.get(key, "") for key in cols]
            w.writerow(
                [
                    "'" + x
                    if isinstance(x, str)
                    and x.lstrip().startswith(("=", "+", "-", "@"))
                    and not re.fullmatch(r"-?\d+(\.\d+)?", x)
                    else x
                    for x in vals
                ]
            )


def xy(z):
    if z["entity"] == "LWPOLYLINE":
        pts = z["points"]
        if len(pts) < 2:
            return []
        return pts + pts[:1] if z.get("flag", 0) & 512 and pts[0] != pts[-1] else pts
    if z["entity"] == "LINE":
        return [z["start"][:2], z["end"][:2]]
    return []


def model(d):
    records = d["OBJECTS"]
    layers = {q["handle"][-1]: q["name"] for q in records if q.get("object") == "LAYER"}
    blocks = {q["handle"][-1]: q["name"] for q in records if q.get("object") == "BLOCK_HEADER"}
    kinds = defaultdict(list)
    for src in records:
        if src.get("entmode") != 2:
            continue
        q = dict(src)
        q["layer"] = layers[q["layer"][-1]]
        q["id"] = "%X" % q["handle"][-1]
        if q["entity"] == "INSERT":
            q["blockname"] = blocks[q["block_header"][-1]]
        kinds[q["entity"]].append(q)
    return kinds, list(layers.values())


def sim(coords, params):
    """Local planar similarity transform. Raw DWG east/north -> Wushan east/north."""
    a = math.radians(params[2])
    c, s = math.cos(a) * params[3], math.sin(a) * params[3]
    return (np.asarray(coords) - [50200.0, 31330.0]) @ [[c, s], [-s, c]] + params[:2]


def inv(coords, params):
    a = math.radians(params[2])
    c, s = math.cos(a) / params[3], math.sin(a) / params[3]
    return (np.asarray(coords) - params[:2]) @ [[c, -s], [s, c]] + [50200.0, 31330.0]


def tie(lines, blocks):
    # Rough seed from layer 1 footprint alignment only. Never use text height
    # or spot height to fit XY. For a different edition the seed must be reviewed.
    initial = [-12.0, 47.0, -0.5, 1.0]
    paths = [sh.LineString(xy(q)) for q in lines if q["layer"].lstrip("-") == "1" and len(xy(q)) > 1]
    shapes = [g for g in polygonize(sh.union_all(sh.set_precision(paths, 0.003))) if 80 < g.area < 27000]
    target = np.array([sh.from_geojson(q[2]).buffer(0) for q in blocks])
    old = sh.transform(shapes, lambda x: sim(x, initial))
    i, j = sh.STRtree(old).query(target, predicate="intersects")
    a, b = sh.area(target)[i], sh.area(old)[j]
    overlap = sh.area(sh.intersection(target[i], old[j]))
    score = overlap / (a + b - overlap)
    keep = (score >= 0.50) & (a > 160) & (np.minimum(a, b) >= 0.70 * np.maximum(a, b))
    # One-to-one, no manual removal of poor holdouts. Split by 250 m blocks
    # before fitting. Holdout measures outline agreement, not absolute accuracy.
    rows = []
    seen_left, seen_right = set(), set()
    for u, v, quality in sorted(
        zip(i[keep], j[keep], score[keep]), key=lambda t: (-t[2], str(blocks[t[0]][0]))
    ):
        if u in seen_left or v in seen_right:
            continue
        seen_left.add(u)
        seen_right.add(v)
        p = target[u].centroid
        slot = (math.floor(p.x / 250) + 2 * math.floor(p.y / 250)) % 4
        rows.append(
            dict(
                key=str(blocks[u][0]),
                name=blocks[u][1] or "",
                old=list(shapes[v].centroid.coords[0]),
                ref=list(p.coords[0]),
                iou=round(float(quality), 5),
                holdout=slot == 0,
            )
        )
    fit = [q for q in rows if not q["holdout"]]
    if len(fit) < 24 or len(rows) - len(fit) < 8:
        raise ValueError("同名轮廓不足，无法使用本图幅的初始值")
    x = np.array([q["old"] for q in fit])
    y = np.array([q["ref"] for q in fit])
    p = least_squares(
        lambda a: (sim(x, a) - y).ravel(),
        initial,
        loss="soft_l1",
        f_scale=1.5,
        bounds=([-35, 22, -1.1, 0.996], [10, 70, 0.1, 1.004]),
    ).x.tolist()
    for q in rows:
        q["residual"] = round(float(np.linalg.norm(sim(q["old"], p) - q["ref"])), 4)
    test = [q["residual"] for q in rows if q["holdout"]]
    if np.median(test) > 6 or np.quantile(test, 0.95) > 13:
        raise ValueError("保留轮廓偏差过大，不能把这张图按同一版本试装")
    return dict(
        origin=[50200, 31330],
        xy_rotation_scale=p,
        coarseSeed=initial,
        fit=len(fit),
        held=len(test),
        holdout_median_p95_max=np.round(np.quantile(test, [0.5, 0.95, 1]), 3).tolist(),
        note="自动轮廓配准，仅作历史地形研究。留出轮廓同样经过粗配准筛选，非测量控制点。",
        rows=rows,
    )


def spot_points(kinds):
    # 8311 is a set of concentric circles. Include matching exploded symbols
    # only if they exactly reproduce several sizes around one centre.
    marks = [
        dict(id=z["id"], p=z["ins_pt"][:2], kind="8311", layer=z["layer"])
        for z in kinds["INSERT"]
        if z["blockname"] == "8311" and z["layer"].lstrip("-") == "39"
    ]
    circles = defaultdict(list)
    for q in kinds["CIRCLE"]:
        if q["layer"].lstrip("-") == "39":
            circles[tuple(np.round(q["center"][:2], 4))].append(q)
    for pos, items in circles.items():
        sizes = {round(z["radius"], 3) for z in items}
        if len(sizes & {0.04, 0.12, 0.2, 0.28, 0.36, 0.4, 0.16, 0.32, 0.48}) >= 4:
            marks.append(
                dict(
                    id="+".join(q["id"] for q in items),
                    p=list(map(float, pos)),
                    kind="circles",
                    layer=items[0]["layer"],
                )
            )
    return marks


def tag_line(z, lines, tree, ids):
    """Small inline type lies on a polyline. Larger type interrupts the line.
    Never assign the same height to an arbitrary nearest unlabeled neighbour.
    """
    xy0 = np.array(z["alignment_pt"][:2])
    p = sh.Point(xy0)
    theta = z.get("rotation", 0)
    a = np.array([math.cos(theta), math.sin(theta)])
    if z["height"] < 2:
        near = sorted((lines[j].distance(p), j) for j in tree.query(p, predicate="dwithin", distance=1.2))
        if len(near) != 1 or near[0][0] > 0.45:
            return [], "线旁重叠或偏位"
        j = near[0][1]
        l = lines[j]
        u = l.project(p)
        tangent = np.subtract(
            l.interpolate(min(u + 0.6, l.length)).coords[0], l.interpolate(max(0, u - 0.6)).coords[0]
        )
        if abs(tangent @ a) < 0.9 * np.linalg.norm(tangent):
            return [], "标注方向与线不平行"
        return [ids[j]], "小字在线"
    pairs = []
    for j in sorted(tree.query(p, predicate="dwithin", distance=4.45)):
        for end in (0, -1):
            v = np.asarray(lines[j].coords[end]) - xy0
            along = float(v @ a)
            across = float(v @ [-a[1], a[0]])
            if 2.0 <= abs(along) <= 4.4 and abs(across) <= 1.65:
                pairs.append((ids[j], along))
    if len(pairs) == 2 and pairs[0][1] * pairs[1][1] < 0:
        return sorted({k for k, _ in pairs}), "两端夹字"
    return [], "断线端点不成对"


def observe(kinds, paths, tf, domain, zones):
    contours = [q for q in paths if q["layer"].lstrip("-") == "38" and len(xy(q)) >= 2]
    if any(
        z.get("elevation") or z.get("bulges") or any(z.get(k, [0, 0, 0])[2] for k in ("start", "end"))
        for z in contours
    ):
        raise ValueError("图层 38 的曲线或高程结构与参考版不符")
    lines = [sh.LineString(xy(q)) for q in contours]
    ids = [q["id"] for q in contours]
    line_index = sh.STRtree(lines)
    marks = spot_points(kinds)
    pts = np.asarray([z["p"] for z in marks])
    if len(pts) < 2:
        raise ValueError("图内缺少高程点符号")
    idx = cKDTree(pts)
    rows, line_hits, spot_hits = [], defaultdict(list), defaultdict(list)
    for z in kinds["TEXT"]:
        name = z["layer"].lstrip("-")
        raw = z["text_value"].strip()
        if name not in ("60", "62", "55") or not re.fullmatch(r"\d+(\.\d+)?", raw):
            continue
        if name == "55" and ("." not in raw or not 15 <= float(raw) <= 70):
            continue
        h = float(raw)
        at = z["alignment_pt"][:2]
        row = dict(
            text=z["id"],
            raw=raw,
            h=h,
            layer=z["layer"],
            size=z["height"],
            label=at,
            symbol="",
            kind="review",
            reason="旁注，仅供复查",
            paired=False,
            curves=[],
        )
        rows.append(row)
        if name == "55":
            continue
        if not 12 <= h <= 70:
            row["reason"] = "与本图标高范围不符"
            continue
        if z["height"] < 2 or "." not in raw:
            refs, reason = tag_line(z, lines, line_index, ids)
            row.update(kind="contour", reason=reason, curves=refs)
            for k in refs:
                line_hits[k].append(row)
            continue
        dist, order = idx.query(at, k=2)
        q = marks[order[0]]
        row.update(kind="spot", gap=round(float(dist[0]), 3), gap2=round(float(dist[1]), 3))
        if dist[0] > 10.5 or dist[1] - dist[0] < 4.0 or dist[0] < 2.0:
            row["reason"] = "字与符号距离异常或存在近邻"
        elif z["layer"].startswith("-") != q["layer"].startswith("-"):
            row["reason"] = "图幅分组不同"
        else:
            row.update(symbol=q["id"], pos=q["p"], reason="单一邻近点符号")
            spot_hits[q["id"]].append(row)
    for rows2 in spot_hits.values():
        if len(rows2) == 1:
            rows2[0]["paired"] = True
        else:
            for r in rows2:
                r["reason"] = "多个文字竞争同一符号"
    for row in rows:
        if row["curves"]:
            if any(len({a["h"] for a in line_hits[k]}) != 1 for k in row["curves"]):
                row["reason"] = "同线标签矛盾"
            else:
                row["paired"] = True
        x, y = sim(row.get("pos", row["label"]), tf)
        row.update(
            x=round(float(x), 4),
            y=round(float(y), 4),
            zone=next((k for k, v in zones.items() if sh.covers(v, sh.Point(x, y))), None),
        )
    refs = []
    for k, curve in zip(ids, lines):
        linked = [e for e in line_hits.get(k, []) if e["paired"]]
        if not linked:
            continue
        if len({z["h"] for z in linked}) != 1:
            raise ValueError("高程冲突")
        route = sh.LineString(sim(curve.coords, tf))
        refs.append(
            dict(
                id=k,
                labels=[e["text"] for e in linked],
                h=linked[0]["h"],
                points=np.round(np.asarray(route.coords), 4).tolist(),
                inside=round(route.intersection(domain).length, 3),
            )
        )
    return rows, refs, marks, contours


def decode(dwg, exe):
    proc = subprocess.run(
        [str(Path(exe).resolve()), "-O", "minJSON", str(Path(dwg).resolve())],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        timeout=150,
        check=True,
    )
    return json.loads(proc.stdout.decode("utf8"))


def survey(d, dwg_sha, out):
    kinds, layers = model(d)
    paths = kinds["LINE"] + kinds["LWPOLYLINE"]
    base = read(INPUT / "geo/base.json")
    domain, zones = atlas.zones(base, read(INPUT / "geo/extension.json"))
    blocks = read(INPUT / "terrain74/blocks.json")
    fit = tie(paths, blocks)
    tf = fit["xy_rotation_scale"]
    observations, curves, marks, contours = observe(kinds, paths, tf, domain, zones)
    h = d["HEADER"]
    info = dict(
        schema=1,
        fileSha256=dwg_sha,
        decoder=d["created_by"],
        unitCode=h.get("INSUNITS"),
        extents=[h["EXTMIN"], h["EXTMAX"]],
        version=d["FILEHEADER"]["version"],
        counts={k: len(v) for k, v in kinds.items()},
        layers=len(layers),
        polylineNonzero=sum(bool(z.get("elevation")) for z in kinds["LWPOLYLINE"]),
        projection="五山局部米制 X 东 Y 北。DWG 未声明坐标系和高程基面。用形状对齐，采用提供者给出的米制标注。",
        contourLayerPaths=len(contours),
        marks=len(marks),
        withLabel=len(curves),
        labels=len(observations),
        inCampusSpots=sum(
            r["kind"] == "spot" and r["paired"] and r["zone"] is not None for r in observations
        ),
        inCampusCurves=sum(r["inside"] > 0 for r in curves),
        byType=dict(Counter((r["kind"] + "." + ("linked" if r["paired"] else "held")) for r in observations)),
    )
    info["unconfirmedZ"] = []
    for q in kinds["INSERT"] + kinds["POINT"] + kinds["TEXT"]:
        if q["entity"] == "INSERT":
            pos = q["ins_pt"]
        elif q["entity"] == "TEXT":
            pos = q.get("alignment_pt", q["ins_pt"])[:2] + [q.get("elevation", 0)]
        else:
            pos = [q["x"], q["y"], q["z"]]
        if pos[2]:
            info["unconfirmedZ"].append(
                dict(
                    id=q["id"],
                    entity=q["entity"],
                    layer=q["layer"],
                    raw=pos,
                    xy=sim(pos[:2], tf).round(4).tolist(),
                    text=q.get("text_value", ""),
                )
            )
    if not info["inCampusSpots"] or not curves:
        raise ValueError("没有可用的标高依据")
    out = Path(out)
    out.mkdir(parents=True, exist_ok=False)
    write(out / "survey.json", dict(source=info, registration=fit, observations=observations, curves=curves))
    table(
        out / "observations.csv",
        observations,
        dict(
            text="文字句柄",
            raw="原值",
            layer="图层",
            size="字高",
            kind="类别",
            paired="配对",
            reason="判据",
            zone="片区",
            x="东向米",
            y="北向米",
            symbol="点符号句柄",
            curves="曲线句柄",
            gap="到第一符号米",
            gap2="到第二符号米",
            label="原图字心",
            pos="原图点位",
        ),
    )
    table(
        out / "alignment.csv",
        fit["rows"],
        dict(
            key="轮廓号",
            name="名称",
            old="旧图形心",
            ref="工程形心",
            iou="初始交并比",
            holdout="留出检查",
            residual="平面偏差米",
        ),
    )
    print(
        json.dumps(
            dict(info, registration={k: v for k, v in fit.items() if k != "rows"}),
            ensure_ascii=False,
            indent=1,
        )
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("dwg", type=Path)
    p.add_argument("out", type=Path)
    p.add_argument("--dwgread", required=True, type=Path)
    args = p.parse_args()
    survey(decode(args.dwg, args.dwgread), sha(args.dwg), args.out)
