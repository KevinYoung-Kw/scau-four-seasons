# SPDX-License-Identifier: GPL-3.0-only
"""Bake a kerb from an intact inner course of the same signed Blender road.

A 2 m grid cannot encode a 68 cm verge, a lake wall and asphalt at once.
Only vertices still on their own, verified source grade are eligible. Keep
IDs and primitive order so an unmounted map and previous saves can use the
same model. The client applies measured millimetres once per loaded mesh.
"""

import gzip
import json
import sys
from copy import copy

import numpy as np
import shapely as sh
from survey import read, sha


def road_primitive(engine, atlas, recipe):
    layer = next(r for r in atlas["layers"] if r["path"] == "campus/hsreal.bin.gz")
    path = engine / "public" / layer["path"]
    if sha(path) != layer["sha256"]:
        raise ValueError("mismatched host package")
    packet = gzip.decompress(path.read_bytes())
    manifest = json.loads(packet[4 : 4 + int.from_bytes(packet[:4], "little")])
    asset = recipe["asset"]
    digest = recipe["sha256"]
    pack = read(engine / "content/packs/campus.hsroads.json")
    placed = [p for p in manifest["placements"] if p["asset"] == asset]
    if "owner" in recipe:
        # Fine material splits have a district entity at world origin.
        # Only contact-bearing meshes have their own placement record.
        (unit,) = [v for v in pack["entities"] if v.get("view",{}).get("asset")==asset]
        if (placed or unit["id"] != recipe["owner"] or unit["p"] != [0,0,0]
            or set(unit) != {"id","name","p","view"} or unit["view"] != {"kind":"model","asset":asset}):
            raise ValueError("changed district shell")
        site = {"site":recipe["site"], "sha256":manifest["models"][asset]}
    else:
        (site,) = placed
    (source,) = [
        p
        for p in read(engine / "content/authoring/huashan/index.json")["sites"]
        if p["id"] == site["site"] and p["asset"] == asset
        and ("owner" not in recipe or p["owner"] == recipe["owner"])
    ]
    if any(
        h != digest
        for h in [site["sha256"], source["glbSHA256"], manifest["models"].get(asset)]
    ):
        raise ValueError("rebake shore after replacing Blender source")
    name = pack["models"][asset]
    data = (engine / "public" / name).read_bytes()
    record = {
        "asset": asset,
        "path": name,
        "sha256": digest,
        "bytes": len(data),
        "rawBytes": len(gzip.decompress(data)),
        "origins": [[0, 0, 0]],
    }
    sitefit = str(engine / "scripts/inspection/sitefit")
    if sitefit not in sys.path:
        sys.path.append(sitefit)
    from fixed import Model

    (part,) = [
        p for p in Model(record, engine).parts() if p.node["name"] == recipe["part"]
    ]
    if part.repeated or set(part.node) - {"name", "mesh", "extras"}:
        raise ValueError("new road origin or transform")
    return part


def inside_trace(xz, offset):
    """Take a normal in the road plane, including a bisector at bends."""
    heading = np.diff(xz, axis=0)
    norms = np.linalg.norm(heading, axis=1)
    if (
        len(xz) < 3
        or np.any(norms < 0.01)
        or np.any(norms > 0.75)
        or np.any(heading[:, 0] <= 0)
    ):
        raise ValueError("kerb is discontinuous")
    heading /= norms[:, None]
    tangent = np.vstack((heading[0], heading[:-1] + heading[1:], heading[-1]))
    tangent /= np.linalg.norm(tangent, axis=1, keepdims=True)
    return xz + offset * tangent[:, ::-1] * [-1, 1]


def repaint(part, corrected):
    # The original asphalt compiler excluded the folded faces by slope.
    # Rerun it, with no changes to its thresholds or the shared palette.
    from commons import ASPHALT, SURFACES, select

    temporary = copy(part)
    temporary.local = corrected
    styles = SURFACES[part.node["name"]][1]
    original, _ = select(part, styles)
    current, _ = select(temporary, styles)
    if np.any(current < original) or np.any(current[original != current] != ASPHALT):
        raise ValueError("grading changed another finish")
    return np.setdiff1d(part.index[current > 0], part.index[original > 0]).tolist()


def road(engine, atlas, spec, grade):
    part = road_primitive(engine, atlas, spec)
    xyz = part.positions(0)
    x, y, z = xyz.T
    ink = np.rint(part.attrib("COLOR_0")[:, 0] * 255).astype(int)
    margin = z - np.interp(x, *np.array(spec["profile"]).T)
    lo, hi = spec["range"]
    curb = np.flatnonzero((x >= lo) & (x < hi) & (abs(margin) < 0.004) & (ink == 106))
    curb = curb[np.unique(x[curb], return_index=True)[1]]
    path = xyz[curb].copy()
    chain = path[:, ::2]
    if len(curb) != 97 or abs(np.diff(path[:, 1])).max() < 0.45:
        raise ValueError("the observed road collapse changed")
    sample = path.copy()
    sample[:, ::2] = inside_trace(chain, spec["witnessM"])
    levels = grade(sample)
    if np.max(abs(np.diff(levels))) > 0.07:
        raise ValueError("unreliable inner road course")
    a, b = spec["damaged"]
    selected = np.flatnonzero((x > a) & (x < b) & (margin >= -0.005) & (margin < 3.6))
    line = sh.LineString(chain)
    probes = sh.points(xyz[selected, ::2])
    arc = sh.line_locate_point(line, probes)
    dist = sh.distance(line, probes)
    stations = np.r_[0, np.cumsum(np.linalg.norm(np.diff(chain, axis=0), axis=1))]
    old = grade(xyz[selected])
    level = np.interp(arc, stations, levels)
    finish = np.array([spec["offsetsMM"][str(k)] for k in ink[selected]])
    if np.max(abs(old + finish * 0.001 - y[selected])) > 0.001:
        raise ValueError("existing surface differs from original surveyed grade")
    take = (level - old > 0.024) & (dist < 1.8)
    at = selected[take]
    new = xyz.copy()
    new[at, 1] = (np.rint(level[take] * 1000) + finish[take]) * 0.001
    before = float(np.max(abs(np.diff(path[:, 1]))))
    after = float(np.max(abs(np.diff(new[curb, 1]))))
    if not len(at) or np.max(abs(new[at, 1] - y[at])) > 2 or after > 0.07:
        raise ValueError("cannot resolve the road without reauthoring")
    rows = [
        [int(i), *np.rint(xyz[i] * 1000).astype(int).tolist(), round(new[i, 1] * 1000)]
        for i in at
    ]
    paint = repaint(part, new)
    asset = {
        "asset": spec["asset"],
        "part": spec["part"],
        "sha256": spec["sha256"],
        "vertices": len(xyz),
        "rows": rows,
        "asphalt": paint,
    }
    stats = {
        "stations": len(path),
        "changed": len(rows),
        "repainted": len(paint),
        "liftMM": max(p[4] - p[2] for p in rows),
        "beforeStepMM": round(before * 1000),
        "afterStepMM": round(after * 1000),
    }
    return asset, np.rint(new[curb] * 1000).astype(np.int64), stats
