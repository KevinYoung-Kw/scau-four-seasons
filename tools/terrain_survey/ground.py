# SPDX-License-Identifier: GPL-3.0-only
"""Shared terrain, in the original 2 m Blender triangle lattice.
A bridge's elevation, a walking surface and the soil below are distinct.
This compiler never writes to a .blend input or to engine/public.
"""

import argparse
import csv
import gzip
import hashlib
import math
import struct
from functools import lru_cache
from snapshot import Snapshot
from pathlib import Path

import numpy as np
import shapely as sh
from scipy import ndimage as nd
from scipy.spatial import Delaunay, cKDTree
from rasterio.features import rasterize
from rasterio.transform import from_origin

from survey import INPUT, ROOT, atlas, read, sha, table, write

ZERO = 30.0  # legacy modelling convention. Not a statement of vertical datum.
DATUM = 6.13
X0, Y0, STEP = -1779.0, 1269.0, 2.0
SHAPE = (1140, 1780)
PUBLIC = ROOT / "engine/public/campus"
AUTHOR = ROOT / "engine/content/authoring"
DIST = ROOT / "docs/progress/districts"
SURFACES = ("drive", "foot", "verge", "paving", "edrive", "everge", "efoot")
EDGE = 128


def edges(x):
    return math.floor(x / EDGE)


def read_csv(file):
    with Path(file).open(encoding="utf-8-sig") as f:
        return list(csv.DictReader(f))


def header(name):
    with gzip.open(PUBLIC / (name + ".bin.gz")) as stream:
        n = struct.unpack("<I", stream.read(4))[0]
        if not 0 < n < 8_000_000:
            raise ValueError("unexpected Wushan header")
        import json

        return json.loads(stream.read(n))


def indices(x, y):
    return (Y0 - np.asarray(y)) / STEP, (np.asarray(x) - X0) / STEP


def height(array, x, y):
    """Same diagonal as the visible mesh from ground_scene and contacts.py."""
    u, v = indices(x, y)
    if np.any((u < 0) | (v < 0) | (u > array.shape[0] - 1) | (v > array.shape[1] - 1)):
        raise ValueError("position outside terrain")
    r = np.minimum(u.astype(int), array.shape[0] - 2)
    c = np.minimum(v.astype(int), array.shape[1] - 2)
    i, j = u - r, v - c
    return (
        array[r, c] * np.maximum(0, 1.0 - i - j)
        + array[r + 1, c + 1] * np.maximum(0, i + j - 1)
        + array[r + 1, c] * np.minimum(i, 1.0 - j)
        + array[r, c + 1] * np.minimum(j, 1.0 - i)
    )


def mask(polygons):
    return rasterize(
        ((q, 1) for q in polygons if not q.is_empty),
        out_shape=SHAPE,
        transform=from_origin(X0 - 1.0, Y0 + 1.0, STEP, STEP),
        dtype="uint8",
        all_touched=True,
    ).astype(bool)


def distance(m):
    return nd.distance_transform_edt(~m) * STEP


def mesh(folder, k):
    with np.load(folder / (k + ".npz")) as data:
        p = data["p"]
        if "t" in data:
            return p, data["t"]
    # The legacy river exports reuse the original triangulation by object name.
    name = next(n for n, v in read(folder / "spans.json").items() if v == k)
    seed = folder.parent / "initial"
    rel = read(seed / "map.json")[name]
    if Path(rel).name != rel or not rel.endswith(".npz"):
        raise ValueError("bad triangle reference")
    with np.load(seed / rel) as src:
        return p, src["t"]


def union_contacts(folder):
    """Conservative envelope of EVERY triangle, including horizontal edges.
    Mark the 2 m grid nodes of ALL cells overlapped by triangle bounding boxes.
    The interval prefix-sum avoids one polygon per face and catches long, thin triangles.
    """
    im = np.zeros((SHAPE[0] + 1, SHAPE[1] + 1), np.int32)
    stats = {}
    inputs = (
        list(SURFACES)
        + sorted({*read(folder / "spans.json").values()})
        + sorted(x.stem for x in folder.glob("water-*.npz"))
    )
    for k in inputs:
        p, t = mesh(folder, k)
        y, x = indices(p[:, 0].astype(np.float64), p[:, 1].astype(np.float64))
        stats[k] = len(t)
        for start in range(0, len(t), 160000):
            tri = t[start : start + 160000]
            y0, x0 = [
                np.clip(np.floor(a[tri].min(axis=1) - 1e-6).astype(int), 0, n) for a, n in zip((y, x), SHAPE)
            ]
            y1, x1 = [
                np.clip(np.ceil(a[tri].max(axis=1) + 1e-6).astype(int) + 1, 0, n)
                for a, n in zip((y, x), SHAPE)
            ]
            np.add.at(im, (y0, x0), 1)
            np.add.at(im, (y1, x1), 1)
            np.add.at(im, (y0, x1), -1)
            np.add.at(im, (y1, x0), -1)
    return im.cumsum(axis=0).cumsum(axis=1)[:-1, :-1] > 0, stats


def cells():
    return atlas.zones(read(INPUT / "geo/base.json"), read(INPUT / "geo/extension.json"))


def plot_bounds():
    return [(str(a[0]), sh.from_geojson(a[2]).buffer(0)) for a in read(INPUT / "terrain74/blocks.json")]


def zones_raster(zones):
    return rasterize(
        [(g, i + 1) for i, g in enumerate(zones.values())],
        out_shape=SHAPE,
        transform=from_origin(X0 - 1, Y0 + 1, STEP, STEP),
        dtype="uint8",
    )


def ways():
    return [
        (i, n, float(w), kind, sh.LineString([(x, -z) for x, z in pts]))
        for i, n, w, kind, pts in header("navigation")["roads"]
    ]


@lru_cache(maxsize=1)
def dry_domain():
    campus, _ = cells()
    base = read(INPUT / "geo/base.json")
    ext = read(INPUT / "geo/extension.json")
    water = sh.union_all(
        [
            atlas.poly(q).buffer(0)
            for q in base["water"] + base["context_water"] + [a for a in ext if a["kind"] == "pond"]
        ]
    )
    dry = campus.buffer(2).difference(water)
    sh.prepare(dry)
    return dry


def authored_sites():
    # Some modelling groups arrive as generator-backed packages instead of a
    # matching .blend. Both can carry entrances, retaining walls and approaches.
    records = {}
    for p in sorted(AUTHOR.glob("*/index.json")):
        for a in read(p).get("sites", []):
            if "bounds" not in a:
                continue
            lo, hi = a["bounds"]
            if not (len(lo) == len(hi) == 3 and np.isfinite([lo, hi]).all() and np.all(np.asarray(hi) >= lo)):
                raise ValueError("non-spatial authoring bounds " + a["id"])
            bounds = [lo[0], -hi[2], hi[0], -lo[2]]
            records[(p.parent.name, a["id"])] = bounds
    return records


def lock_mask(folder, owner, routes):
    """Protection is for this migration experiment only, never a player rule."""
    street, stats = union_contacts(folder)
    road = mask([line.buffer(w / 2 + 1.0) for _, _, w, _, line in routes])
    base = read(INPUT / "geo/base.json")
    ext = read(INPUT / "geo/extension.json")
    water = mask(
        [
            atlas.poly(q)
            for q in base["water"] + base["context_water"] + [a for a in ext if a["kind"] == "pond"]
        ]
    )
    buildings = [g for _, g in plot_bounds()]
    buildings.extend(sh.box(*bounds) for bounds in authored_sites().values())
    pads = mask(buildings)
    sport = mask([atlas.poly(a) for a in base["sport"] + base["plazas"] if len(a["xy"]) >= 3])
    # 3-4 metres at each interface for the existing shoulder and its normals.
    with np.load(folder / "final.npz") as q:
        fixed = (q["bp"] <= 4) | (q["drive"] <= 3) | (q["foot"] <= 3) | (q["lake"] <= 4) | (q["sport"] <= 3)
    lock = (street | road).astype("u1")
    lock |= pads.astype("u1") * 2
    lock |= water.astype("u1") * 4
    lock |= sport.astype("u1") * 8
    lock |= fixed.astype("u1") * 16
    lock |= (owner == 0).astype("u1") * 32
    return lock, stats


def stations(s, domain):
    pts, ids, group = [], [], []
    for r in s["observations"]:
        if r["kind"] == "spot" and r["paired"] and r.get("zone"):
            pts.append([r["x"], r["y"], r["h"]])
            ids.append(r["text"])
            group.append("spot")
    for l in s["curves"]:
        if not l["inside"]:
            continue
        line = sh.LineString(l["points"]).intersection(domain)
        for g in sh.get_parts(line):
            if g.length < 0.25:
                continue
            a = sh.get_coordinates(
                sh.line_interpolate_point(g, np.linspace(0.0, g.length, 1 + math.ceil(g.length / 5.0)))
            )
            for x, y in a:
                pts.append([x, y, l["h"]])
                ids.append(l["id"])
                group.append("curve")
    xyh = np.asarray(pts)
    # A coincident annotation must not multiply the weight of a location.
    pairs = cKDTree(xyh[:, :2]).query_pairs(0.05)
    drop = set()
    for x, y in sorted(pairs):
        if abs(xyh[x, 2] - xyh[y, 2]) > 0.02:
            drop.update([x, y])
        else:
            drop.add(y)
    keep = [i for i in range(len(xyh)) if i not in drop]
    return xyh[keep], np.array(ids)[keep], np.array(group)[keep]


def historical(points):
    """A sparse historical reference, with explicit holes. No filling the hull."""
    tri = Delaunay(points[:, :2])
    a = points[tri.simplices]
    v = a[:, [1, 2, 0]] - a
    span = np.linalg.norm(v[:, :, :2], axis=2)
    slope = np.abs(v[:, :, 2]) / np.maximum(span, 1e-6)
    # Very long, steep or near-collinear connections have no defensible support.
    dz1, dz2 = v[:, 0, 2], v[:, 1, 2]
    det = v[:, 0, 0] * v[:, 1, 1] - v[:, 0, 1] * v[:, 1, 0]
    incl = np.hypot(v[:, 1, 1] * dz1 - v[:, 0, 1] * dz2, v[:, 0, 0] * dz2 - v[:, 1, 0] * dz1) / np.maximum(
        1e-9, abs(det)
    )
    ok = (span.max(axis=1) <= 105) & (slope.max(axis=1) < 0.65) & (incl < 0.80) & (abs(det) > 0.1)
    ok &= sh.covers(dry_domain(), sh.polygons(a[:, :, :2]))
    return tri, ok


def predict(tri, valid, z, a):
    k = tri.find_simplex(a)
    ok = (k >= 0) & valid[k]
    ij = k[ok]
    transforms = tri.transform[ij]
    w = np.einsum("ijk,ik->ij", transforms[:, :2, :], a[ok] - transforms[:, 2, :])
    out = np.full(len(a), np.nan)
    out[ok] = np.sum(np.c_[w, 1.0 - w.sum(axis=1)] * z[tri.simplices[ij]], axis=1)
    return out


def evaluate(xyh, group, baseline):
    # Withhold whole 80 m cells, and every point on the tested cell's side of
    # a contour. We score spot heights only. No mixing up station and grid counts.
    a = xyh[:, :2]
    prior = height(baseline, *a.T) + ZERO
    tags = ((a[:, 0] // 80) + 2 * (a[:, 1] // 80)).astype(int) % 5
    out = []
    for k in range(5):
        take = tags != k
        test = (~take) & (group == "spot")
        tr, m = historical(xyh[take])
        raw = predict(tr, m, xyh[take, 2], a[test])
        ok = np.isfinite(raw) & (cKDTree(a[take]).query(a[test])[0] < 62.0)
        out.extend(zip((prior[test] - xyh[test, 2])[ok], (raw - xyh[test, 2])[ok]))
    errs = np.abs(np.array(out))
    return {
        "withheldSpots": int((group == "spot").sum()),
        "evaluableSpots": len(out),
        "summary": "同一批留出点，旧模型相对高程加 30 米与旧图三角网分别对照标注。无法插值的点不计入误差。",
        "modelAbsMedianP90": np.quantile(errs[:, 0], [0.5, 0.9]).round(3).tolist() if len(out) else [],
        "surveyAbsMedianP90": np.quantile(errs[:, 1], [0.5, 0.9]).round(3).tolist() if len(out) else [],
    }


def smooth(a):
    v = np.clip(a, 0, 1)
    return v * v * (3.0 - 2.0 * v)


def proposal(xyh, mask_zones, locked, prior):
    """Only grade the soil between protected contacts. No nearest extrapolation."""
    tri, ok = historical(xyh)
    rows, cols = np.nonzero(mask_zones)
    coordinates = np.c_[X0 + cols * STEP, Y0 - rows * STEP]
    h = predict(tri, ok, xyh[:, 2], coordinates)
    closest = cKDTree(xyh[:, :2]).query(coordinates)[0]
    valid = np.isfinite(h) & (closest < 62.0)
    old = np.full(SHAPE, np.nan, dtype="f4")
    old[rows[valid], cols[valid]] = h[valid]
    clearance = distance(locked != 0)
    inside = nd.distance_transform_edt(np.isfinite(old)) * STEP
    # A continuous mask keeps both height and first differences zero along
    # existing foundations. The bias cap is a migration budget, not a survey.
    fade = smooth((clearance - 4.0) / 18.0) * smooth((inside - 2.0) / 16.0)
    raw = np.nan_to_num(old.astype("f8") - ZERO - prior, nan=0.0)
    wanted = np.clip(raw, -3.0, 3.0) * fade
    active = fade > 0
    # Solve the regularised correction with a zero rim. Limit additional
    # adjacent differences, preserving the sign of each requested correction.
    delta = wanted.copy()
    for _ in range(28):
        delta = nd.gaussian_filter(delta, 1.1)
        delta = np.where(active, delta * 0.78 + wanted * 0.22, 0.0)
    delta = np.where((delta * raw) > 0, np.sign(raw) * np.minimum(abs(delta), abs(raw)), 0.0)
    for _ in range(32):
        ring = nd.minimum_filter(delta, size=3)
        cap = nd.maximum_filter(delta, size=3)
        newer = np.where(
            delta >= 0,
            np.minimum(delta, np.maximum(0.0, ring + 0.145)),
            np.maximum(delta, np.minimum(0.0, cap - 0.145)),
        )
        if np.allclose(newer, delta, atol=0.00005, rtol=0):
            break
        delta = newer
    delta = np.round(delta * 1000).astype("<i2")
    # Opposite signs can cross zero in one edge. Reject unsafe deltas.
    slope = max(int(np.max(np.abs(np.diff(delta.astype(int), axis=k)))) for k in (0, 1))
    if slope > 146 or np.any(delta[(locked > 0) | ~np.isfinite(old)]):
        raise ValueError("unsafe or unanchored grade correction")
    return (
        old,
        delta,
        dict(
            triangles=len(tri.simplices), validFaces=int(ok.sum()), maxEdgeDeltaMm=slope, hardLockChangeMm=0
        ),
        tri.simplices[ok],
    )


def compile_site(path, work, installation, out):
    s = read(path)
    site, zones = cells()
    owner = zones_raster(zones)
    live = Snapshot(installation)
    routes = live.ways()
    original = {w[0]: w[4] for w in ways()}
    replaced = [
        key for key, n, w, k, g in routes if key not in original or not g.equals_exact(original[key], 1e-5)
    ]
    folder = work / "model"
    vertices = read(folder / "ground-verified.json")
    if vertices.get("bed") != np.prod(SHAPE):
        raise ValueError("Read back the current ground-only Blender build first")
    for rel in ["geo/base.json", "terrain74/blocks.json", "terrain74/alignment.json", "terrain74/layers.npz"]:
        if sha(work.parent / rel) != sha(INPUT / rel):
            raise ValueError("incompatible R74 input " + rel)
    prior_path = folder / "final.npz"
    with np.load(prior_path) as inputs:
        bed = inputs["bed"]
        z = inputs["z"]
        if bed.shape != SHAPE or not np.all(np.isfinite(bed)) or not np.all(np.isfinite(z)):
            raise ValueError("invalid base terrain")
    xyh, ids, kind = stations(s, site)
    locked, stats = lock_mask(folder, owner, routes + ways())
    additional, query = live.extra(X0, Y0, SHAPE, STEP)
    locked |= additional.astype("u1") * 64
    actual, delta, score, faces = proposal(xyh, owner, locked, z)
    cross = evaluate(xyh, kind, z)
    if not np.isfinite(actual).any():
        raise ValueError("no supported terrain")
    # Validate actual centre samples, not just the rasterized road envelope.
    rows2 = [q for r in live.doc["profiles"] for q in r[5]]
    x, y = np.array([[q[1], -q[2]] for q in rows2]).T
    worst = float(np.abs(height(delta, x, y)).max())
    if worst != 0:
        raise ValueError("the trial changes an installed road")
    tree_volume = height(delta, live.trees[:, 0], -live.trees[:, 2])
    query.update(
        authoringBounds=len(authored_sites()),
        changedRoutes=replaced,
        roadChecks=len(rows2),
        roadDeltaMm=worst,
        treeAnchorReview=int(np.count_nonzero(np.abs(tree_volume) >= 0.5)),
    )
    out.mkdir(parents=True, exist_ok=False)
    np.savez_compressed(
        out / "elevation.npz",
        bed=bed,
        prior=z,
        history=actual,
        delta=delta,
        zone=owner,
        protection=locked,
        xyz=xyh,
        ids=ids,
        kind=kind,
        faces=faces,
    )
    active = delta != 0
    metrics = []
    names = {a["id"]: a["name"] for a in read(ROOT / "src/districts/regions.json")}
    roster = read_csv(DIST / "buildings.csv")
    buildings = read_csv(DIST / "footprints.csv")
    for i, (key, g) in enumerate(zones.items(), 1):
        area = owner == i
        n = int(area.sum())
        active_zone = active & area
        spot = sum(
            row["kind"] == "spot" and row["paired"] and row["zone"] == key for row in s["observations"]
        )
        lengths = [sh.LineString(row["points"]).intersection(g).length for row in s["curves"]]
        metrics.append(
            dict(
                zone=key,
                name=names[key],
                ha=round(g.area / 1e4, 2),
                buildings=sum(a["负责 Agent"] == key for a in roster),
                footprints=sum(a["归口 Agent"] == key for a in buildings),
                spots=spot,
                lines=sum(v > 0 for v in lengths),
                metres=round(sum(lengths), 1),
                sampled=int(np.count_nonzero(np.isfinite(actual) & area)),
                support=round(np.count_nonzero(np.isfinite(actual) & area) * 100 / n, 1),
                locked=int(np.count_nonzero((locked > 0) & area)),
                nodes=n,
                altered=int(active_zone.sum()),
                changed=round(100 * active_zone.sum() / n, 2),
                absMax=round(float(np.abs(delta[area]).max()) / 1000, 3),
            )
        )
    table(
        out / "districts.csv",
        metrics,
        dict(
            zone="工程片区",
            name="名称",
            ha="公顷",
            buildings="在册主体",
            footprints="在册轮廓",
            spots="已配对点高",
            lines="相交标高曲线",
            metres="区内标高曲线米",
            support="历史三角网覆盖百分比",
            nodes="地形格点",
            locked="保护格点",
            altered="调整格点",
            changed="调整百分比",
            sampled="可插值格点",
            absMax="最大调整米",
        ),
    )
    info = dict(
        schema=1,
        source=s["source"]["fileSha256"],
        shape=list(SHAPE),
        frame="east,north,BlenderZ",
        n=int((owner > 0).sum()),
        sampled=int(np.isfinite(actual).sum()),
        edited=int(active.sum()),
        live=live.source(),
        installed=query,
        meanAbsM=round(float(np.abs(delta[active]).mean() / 1000), 3) if active.any() else 0.0,
        protected=int(np.count_nonzero((locked > 0) & (owner > 0))),
        differenceMm=[int(delta.min()), int(delta.max())],
        crossValidation=cross,
        network=score,
        protection=stats,
        zoneOrder=list(zones),
        zones=metrics,
        contacts=sha(PUBLIC / "surface.bin.gz"),
        navigation=sha(PUBLIC / "navigation.bin.gz"),
        routeCount=len(routes),
        bedSHA256=hashlib.sha256(bed.tobytes()).hexdigest(),
        stored=sha(out / "elevation.npz"),
    )
    write(out / "report.json", info)
    print(json_short(info))
    print("points / segments / support % / edited % / max change")
    for a in metrics:
        print(a["name"], a["spots"], a["lines"], a["support"], a["changed"], a["absMax"])


def json_short(info):
    return {
        k: v
        for k, v in info.items()
        if k
        not in ["protection", "zoneOrder", "zones", "contacts", "bedSHA256", "stored", "navigation", "source"]
    }


if __name__ == "__main__":
    cmd = argparse.ArgumentParser()
    cmd.add_argument("survey", type=Path)
    cmd.add_argument("terrain74", type=Path)
    cmd.add_argument("snapshot", type=Path)
    cmd.add_argument("out", type=Path)
    a = cmd.parse_args()
    compile_site(a.survey, a.terrain74, a.snapshot, a.out)
