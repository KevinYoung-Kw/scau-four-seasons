# SPDX-License-Identifier: GPL-3.0-only
"""Small, self-contained authoring windows. Input geometry is always read locally.
Map JSON is a selection, never a source of geometry, paths, or execution options.
"""

import argparse
import re
from collections import Counter
from pathlib import Path
from copy import copy

import numpy as np
from scipy.spatial.transform import Rotation

from ground import DATUM, read, sha, write, Snapshot
from lattice import sample, topology
from pieces import roadbed


def footprint(a):
    pts = np.asarray(a, float).reshape(-1, 2)
    return np.r_[pts.min(0), pts.max(0)]


def window(selected, book, live):
    if selected.get("schema") != "wushan.terrain.context.v1" or selected["grid"] != book["lattice"]:
        raise ValueError("select again using the matching terrain map")
    if (
        selected["world"] != book["runtime"]["world"]
        or (selected.get("checkedWorld") or selected["world"]) != live.doc["world"]
    ):
        raise ValueError("selection uses a different assembly")
    q = selected["selection"]
    t, k = q["type"], q.get("id")
    if t == "tile":
        return book["tiles"][k]["xy"]
    if t == "road":
        line = next(a[4] for a in live.doc["profiles"] if a[0] == k)
        return footprint(np.asarray(line) * [1, -1])
    if t == "site":
        return next(a["xzBox"] for a in book["sites"] if a["id"] == k)
    if t == "section":
        return footprint([q["a"], q["b"]])
    if t in ("point", "tree", "station"):
        return footprint(q["xy"])
    if t == "building":
        return footprint(np.concatenate(selected["building"]["paths"]))
    if t == "candidate":
        return footprint(selected["candidate"]["pts"])
    raise ValueError("open the full district workbench or select a smaller area")


def regional(box, pad, book):
    bounds = np.asarray(box, float) + np.array([-1, -1, 1, 1]) * pad
    size = bounds[2:] - bounds[:2]
    if not np.isfinite(bounds).all() or size.min() <= 0 or size.max() > 600 or not 0 <= pad <= 200:
        raise ValueError("select part of the route or use a district workbench")

    def overlaps(other):
        a, b, e, n = other
        return a < bounds[2] and b < bounds[3] and e > bounds[0] and n > bounds[1]

    tiles = {k: q for k, q in book["tiles"].items() if overlaps(q["xy"])}
    if not tiles:
        raise ValueError("outside authoring tiles")
    return list(map(float, bounds)), tiles


def to_local(coords):
    """Game RHS (X,elevation,south) to Blender RHS (east,north,Z)."""
    return np.asarray(coords)[..., [0, 2, 1]] * [1, -1, 1] + [0, 0, DATUM]


def solid(a):
    if "half" in a:
        pts = np.array([[i, j, k] for k in (-1, 1) for j in (-1, 1) for i in (-1, 1)]) * a["half"]
        quads = np.asarray(
            [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]
        )
        t = np.vstack([quads[:, [0, 1, 2]], quads[:, [2, 3, 0]]])
    else:
        pts = np.array(a["vertices"]).reshape(-1, 3)
        t = np.array(a["triangles"], int).reshape(-1, 3)
    return to_local(Rotation.from_quat(a["q"]).apply(pts) + a["p"])[t]


def clip(triangles, box):
    """Cut at the edge of the view only. Do not move or project a support."""
    if not len(triangles):
        return np.empty((0, 3, 3))
    keep = triangles
    for axis, limit, side in [(0, box[0], 1), (1, box[1], 1), (0, box[2], -1), (1, box[3], -1)]:
        dist = (keep[:, :, axis] - limit) * side
        inside = dist >= 0
        complete = inside.all(axis=1)
        partial = ~complete & inside.any(axis=1)
        cut = []
        for face, dx in zip(keep[partial], dist[partial]):
            pts = []
            for i in range(3):
                start, end = dx[i - 1], dx[i]
                if start * end < 0:
                    p = face[i - 1] + (face[i] - face[i - 1]) * (start / (start - end))
                    p[axis] = limit
                    pts.append(p)
                if end >= 0:
                    pts.append(face[i])
            for j in range(2, len(pts)):
                cut.append([pts[0], pts[j - 1], pts[j]])
        keep = keep[complete]
        if cut:
            keep = np.concatenate([keep, np.array(cut)])
        if not len(keep):
            return keep
    a, b, c = keep.transpose(1, 0, 2)
    return keep[np.linalg.norm(np.cross((b - a)[:, :3], (c - a)[:, :3]), axis=1) > 1e-9]


def project(live, bodies):
    field = copy(live)
    field.grid = live.grid.copy()
    for k, was, new in bodies["grid"]:
        if k < 0 or k >= live.grid.size or int(field.grid.flat[k]) != was:
            raise ValueError("wrong carved surface")
        field.grid.flat[k] = new
    return field


def in_box(u, v, box):
    return box[0] <= u <= box[2] and box[1] <= v <= box[3]


def visible(capture, live, box, add):
    """The opaque streaming mesh in this window. Attached GLBs stay separate."""
    meta = read(capture / "capture.json")
    w, s, e, n = box
    x, z, u, v = meta["rect"]
    if meta.get("authoringWorld") != live.doc["world"] or x > w or z > -n or u < e or v < -s:
        raise ValueError("capture does not cover current selection")
    data = np.fromfile(
        capture / "visible.bin", dtype=[("face", "<u4"), ("ink", "u1", (4,)), ("p", "<f4", (3, 3))]
    )
    rgb = np.fromfile(capture / "corners.bin", "u1").reshape(-1, 3, 4)
    if len(rgb) != len(data) or not np.array_equal(rgb[:, 0, :], data["ink"]):
        raise ValueError("missing corner colors")
    cursor = 0
    for page, chunk, band, first, size, count in read(capture / "visible.json"):
        row = data[cursor : cursor + count]
        raw = rgb[cursor : cursor + count, :, :3]
        if not len(row) or np.max(row["face"]) >= size:
            raise ValueError("invalid render range")
        source = np.broadcast_to(row["face"][:, None, None], (count, 3, 1))
        add(
            "visual",
            page + "." + str(chunk),
            np.concatenate([to_local(row["p"]), raw, source], axis=2),
            dict(page=page, chunk=chunk, band=band, first=first),
        )
        cursor += count
    if cursor != len(data):
        raise ValueError("wrong capture size")
    return dict(
        geometry=meta["geometry"], reference=sha(capture / "visible.bin"), colors=sha(capture / "corners.bin")
    )


def local_roads(root, layout, tiles, add):
    doc = read(root / "groups.json")
    if doc["layout"] != sha(layout):
        raise ValueError("old roadbook")
    use = {k for key in tiles for k in doc["attach"][key]}
    for k in sorted(use):
        if not re.fullmatch(r"X[+-][0-9]+Y[+-][0-9]+", k):
            raise ValueError("invalid road reference")
        if k not in doc["groups"]:
            continue
        with np.load(root / (k + ".npz")) as data:
            for ref in doc["groups"][k]:
                kind = ref["kind"]
                if kind in ("slab", "current", "roof", "deck"):
                    continue
                tag = ref["key"]
                add("oldRoad", k + " / " + ref["source"], data[tag + "p"][data[tag + "t"]], dict(kind=kind))
    return sha(root / "groups.json")


def site(a):
    live = Snapshot(a.live)
    bodies = read(a.bodies)
    checks = read(a.proof)
    book = read(a.layout)
    c = checks["compatibility"]
    if not (
        c["reusable"]
        and c["previous"] == book["runtime"]
        and c["current"] == live.source()
        and bodies["world"] == live.doc["world"]
        and sha(a.grid) == book["lattice"]
    ):
        raise ValueError("different revision, rebuild references")
    rect = window(read(a.selection), book, live) if a.selection else a.box
    box, tiles = regional(rect, a.margin, book)
    meshes = {}
    pieces = []
    counts = Counter()

    def add(layer, uid, faces, meta=None):
        # Keep distinct named sources, index coincident vertices only within one source.
        faces = clip(np.asarray(faces, np.float64), box).astype("<f4")
        if not len(faces):
            return
        key = str(len(pieces))
        p, t = np.unique(faces[:, :, :3].reshape(-1, 3), axis=0, return_inverse=True)
        if not np.isfinite(p).all():
            raise ValueError("invalid source geometry")
        meshes[key + "v"] = p
        meshes[key + "f"] = t.reshape(-1, 3).astype("<i4")
        if layer == "visual":
            meshes[key + "c"] = np.rint(faces[:, :, 3:6]).clip(0, 255).astype("u1")
            meshes[key + "s"] = np.rint(faces[:, 0, 6]).astype("<u4")
        if layer in ("r74", "study"):
            normals = faces[:, :, 3:6].reshape(-1, 3)
            normals = normals[np.unique(t.ravel(), return_index=True)[1]]
            meshes[key + "n"] = (normals / np.linalg.norm(normals, axis=1)[:, None]).astype("<f4")
        counts[layer] += len(faces)
        pieces.append(dict(layer=layer, id=uid, key=key, **(meta or {})))

    with np.load(a.grid) as f:
        bed, delta = f["bed"], f["delta"]
    trial = bed + delta.astype("f4") * 0.001
    edges = {}
    for k, t in tiles.items():
        for label, arr in [("r74", bed), ("study", trial)]:
            p, n = sample(arr, t["tx"], t["ty"])
            add(label, k, np.c_[p, n][topology()[1]])
        edges[k] = dict(owners=t["owners"], trial=t["edges"], original=t["baselineEdges"])
    archive = visible(a.capture, live, box, add) if a.capture else None
    roads = local_roads(a.roads, a.layout, tiles, add) if a.roads else None
    field = project(live, bodies)
    p, t = roadbed(field, box)
    add("active", "water.floor + grade", p[t])
    for uid, tri in live.pages():
        if (
            not len(tri)
            or tri[:, :, 0].max() < box[0]
            or tri[:, :, 0].min() > box[2]
            or -tri[:, :, 2].min() < box[1]
            or -tri[:, :, 2].max() > box[3]
        ):
            continue
        layer = (
            "roof"
            if "roof" in uid
            else "deck"
            if "deck" in uid or "ridge" in uid
            else "step"
            if "step" in uid or "stair" in uid
            else "supports"
        )
        add(layer, uid, to_local(tri))
    for obj in bodies["objects"]:
        uid = obj["id"]
        layer = (
            "garage"
            if uid.startswith("arena.garage.")
            else "hump"
            if uid.startswith("surface.hump.")
            else "entity"
        )
        add(layer, uid, solid(obj))
    for basin in bodies["water"]:
        if basin["faces"]:
            add("water", basin["id"], to_local(basin["faces"]))
    reviewed = {(q["id"], q["i"]): q for q in checks["physics"]["rows"]}
    focus = []
    affected = []
    roster = {q["id"]: q for q in book["roads"]}
    for uid, title, _, kind, _, samples in live.doc["profiles"]:
        line = []
        for i, (d, x, z, y, host, _, wet) in enumerate(samples):
            if not in_box(x, -z, box):
                continue
            point = reviewed.get((uid, i))
            if point and point["state"] == "point-clear":
                y, host = point["contactY"], point["contact"]
            issue = point and point["state"] != "point-clear"
            if issue:
                focus.append(
                    dict(
                        road=uid,
                        i=i,
                        xyz=[x, -z, point["grade"] + DATUM],
                        note=point["reason"],
                        contacts=[dict(id=q["id"], z=q["y"] + DATUM) for q in point["levels"]],
                    )
                )
            valid = not issue and host and "roof" not in host and not wet
            line.append([i, round(d, 3), x, -z, y + DATUM if valid else None, host])
        if line:
            r = roster[uid]
            affected.append(
                dict(id=uid, title=title, kind=kind, owner=r["owner"], shared=r["shared"], samples=line)
            )
    if not any(counts[k] for k in ["active", "supports", "deck", "entity", "garage"]):
        raise ValueError("no modelled surface here")
    a.out.mkdir(parents=True, exist_ok=False)
    np.savez_compressed(a.out / "geometry.npz", **meshes)
    report = dict(
        schema=1,
        world=live.doc["world"],
        lattice=book["lattice"],
        frame="east north up m",
        visible=archive,
        originalRoads=roads,
        selection=list(map(float, rect)),
        bounds=box,
        edges=edges,
        pieces=pieces,
        sha256=sha(a.out / "geometry.npz"),
        bodies=sha(a.bodies),
        proof=sha(a.proof),
        faces=dict(counts),
        issues=focus,
        roads=affected,
    )
    write(a.out / "site.json", report)
    print(
        a.out.name,
        len(tiles),
        "tiles",
        len(affected),
        "roads",
        len(focus),
        "flags",
        sum(counts.values()),
        "faces",
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    for n in ["grid", "layout", "live", "bodies", "proof", "out"]:
        p.add_argument(n, type=Path)
    g = p.add_mutually_exclusive_group(required=True)
    g.add_argument("--selection", type=Path)
    g.add_argument("--box", nargs=4, type=float, metavar=("W", "S", "E", "N"))
    p.add_argument("--capture", type=Path)
    p.add_argument("--roads", type=Path)
    p.add_argument("--margin", type=float, default=24.0)
    site(p.parse_args())
