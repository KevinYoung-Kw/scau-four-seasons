# SPDX-License-Identifier: GPL-3.0-only
"""Bake an optional, reversible Wushan ground amendment from a clean, unmounted
snapshot and a full client capture. No private survey or duplicate campus mesh
is needed by the client. All source paths are read-only. Output goes to staging.
"""

import argparse
import gzip
import hashlib
import json
import struct
from pathlib import Path

import numpy as np
from claims import FILE as CLAIMS
from claims import reservations, tree_rows
from ground import SHAPE, height
from scipy import ndimage as nd
from scipy.spatial.transform import Rotation
from survey import ROOT, read, sha, write

ENGINE = ROOT / "engine"
TARGET = "campus/relief.bin.gz"
FACES = [("face", "<u4"), ("ink", "u1", (4,)), ("p", "<f4", (3, 3))]
SOIL = (4, 7, 8)


def digest(b):
    return hashlib.sha256(b).hexdigest()


def packed(x):
    return json.dumps(
        x, ensure_ascii=False, separators=(",", ":"), allow_nan=False
    ).encode()


def field(a, x, z, f):
    i = (np.asarray(x, float) - f["x"]) / f["cell"]
    j = (np.asarray(z, float) - f["z"]) / f["cell"]
    r = j.astype(int).clip(0, a.shape[0] - 2)
    c = i.astype(int).clip(0, a.shape[1] - 2)
    u, v = i - c, j - r
    return (
        a[r, c]
        + (a[r, c + 1] - a[r, c]) * u
        + (a[r + 1, c] - a[r, c]) * v
        + (a[r, c] + a[r + 1, c + 1] - a[r, c + 1] - a[r + 1, c])
        * np.maximum(0, u + v - 1)
    )


def hard_edges(capture, f, parts):
    """Protect architecture and non-soil material seams missed by footprint data,
    including the rendered upper LODs and small static props with no plot.
    Rasterise conservative outward bounds in the contact frame.
    """
    rows, cols = f["rows"], f["cols"]
    counts = np.zeros((rows + 1, cols + 1), np.int32)

    def add(lo, hi):
        nonlocal counts
        left = np.floor((lo[:, 0] - f["x"]) / f["cell"]).astype(int).clip(0, cols)
        right = (1 + np.ceil((hi[:, 0] - f["x"]) / f["cell"]).astype(int)).clip(0, cols)
        top = np.floor((lo[:, 2] - f["z"]) / f["cell"]).astype(int).clip(0, rows)
        end = (1 + np.ceil((hi[:, 2] - f["z"]) / f["cell"]).astype(int)).clip(0, rows)
        for a, b, value in (
            (top, left, 1),
            (top, right, -1),
            (end, left, -1),
            (end, right, 1),
        ):
            np.add.at(counts, (a, b), value)

    for claim in reservations():
        x0, z0, x1, z1 = claim["bounds"]
        step = f["cell"]
        add(
            np.array([[x0 - step, 0, z0 - step]]), np.array([[x1 + step, 0, z1 + step]])
        )

    v = np.memmap(capture / "visible.bin", mode="r", dtype=FACES)
    blocks = read(capture / "visible.json")
    level = np.repeat(
        np.array([row[2] for row in blocks], dtype="u1"), [row[-1] for row in blocks]
    )
    if len(level) != len(v):
        raise ValueError("incomplete visible geometry")
    # The horizon is a kilometre-scale backdrop under the campus, not a slab.
    start = 0
    backs = []
    for page, chunk, _, _, _, count in blocks:
        if (page, chunk) == ("f647a6b352435262", 4):
            backs.append((start, start + count))
        start += count
    for k in range(0, len(v), 250000):
        faces = v[k : k + 250000]
        rigid = (level[k : k + len(faces)] != 0) | ~np.isin(faces["ink"][:, 3], SOIL)
        for start, end in backs:
            if end > k and start < k + len(faces):
                sl = slice(max(0, start - k), min(len(faces), end - k))
                rigid[sl] &= faces["ink"][sl, 3] != 9
        p = faces["p"][rigid]
        add(p.min(1), p.max(1))
    for obj in parts["objects"]:
        if "half" in obj:
            p = np.asarray([obj["p"]])
            h = np.abs(Rotation.from_quat(obj["q"]).as_matrix()) @ obj["half"]
            add(p - h, p + h)
        elif "vertices" in obj:
            v = Rotation.from_quat(obj["q"]).apply(
                np.asarray(obj["vertices"]).reshape(-1, 3)
            )
            xyz = (v + obj["p"])[obj["triangles"]].reshape(-1, 3, 3)
            add(xyz.min(1), xyz.max(1))
        else:
            raise ValueError("unsupported static body " + str(list(obj)))
    extras = np.fromfile(capture / "plantings.f32", "<f4").reshape(-1, 6)
    add(extras[:, :3] - 1, extras[:, :3] + 1)
    fronts = np.fromfile(
        capture / "fronts.bin", [("p", "<f4", (3, 3)), ("ink", "u1", (4,))]
    )["p"]
    add(fronts.min(1), fronts.max(1))
    hard = counts.cumsum(0).cumsum(1)[:-1, :-1] > 0
    return hard


def guarded(raw, lock):
    # Interpolate a C1 toe and cap the extra change from the nearest
    # locked vertex. Preserve the input sign, zeroes and 15 cm / edge budget.
    r = nd.distance_transform_cdt(~lock, metric="chessboard")
    t = np.clip((r - 2) / 9, 0, 1)
    out = np.rint(
        np.sign(raw)
        * np.minimum(abs(raw) * t * t * (3 - 2 * t), 13 * np.maximum(0, r - 2))
    ).astype("i2")
    for _ in range(32):
        low = nd.minimum_filter(out, size=3)
        high = nd.maximum_filter(out, size=3)
        new = np.where(
            out >= 0,
            np.minimum(out, np.maximum(0, low + 15)),
            np.maximum(out, np.minimum(0, high - 15)),
        )
        if np.array_equal(new, out):
            break
        out = new
    if np.any(out[lock]) or np.max(nd.maximum_filter(out, size=3) - out) > 15:
        raise ValueError("slope envelope")
    return out


def encode(grid, delta):
    # Split per row. Retain the expected base centimetres for each moved node.
    # Within a run, base and delta occupy separate little endian columns.
    payload = bytearray()
    runs = 0
    for r, row in enumerate(delta):
        for a, b in np.flatnonzero(np.diff(np.r_[False, row != 0, False])).reshape(
            -1, 2
        ):
            payload.extend(struct.pack("<IH", r * len(row) + a, b - a))
            payload.extend(grid[r, a:b].astype("<i2").tobytes())
            payload.extend(row[a:b].astype("<i2").tobytes())
            runs += 1
    return bytes(payload), runs


def assemble(survey, capture, bodies, dest, span=None, mesh=None):
    atlas = read(ENGINE / "content/campus/atlas.json")
    atlas["layers"] = [f for f in atlas["layers"] if f["path"] != TARGET]
    meta, parts = read(capture / "capture.json"), read(bodies)
    f = meta["frame"]
    if (
        f["cell"] != 2
        or f["stride"] != 32
        or meta["rect"] != [f["x"], f["z"], f["x"] + f["width"], f["z"] + f["height"]]
        or not meta.get("authoringWorld")
        or parts["world"] != meta["authoringWorld"]
        or meta["layers"] != atlas["layers"]
        or any(
            meta[k] != atlas[k]["sha256"] for k in ("contact", "geometry", "navigation")
        )
    ):
        raise ValueError("authoring capture must match the full unamended game")
    grid = np.fromfile(capture / "survey.i16", "<i2").reshape(f["rows"], f["cols"])
    with np.load(survey, allow_pickle=False) as data:
        mm = data["delta"]
        if (
            mm.shape != SHAPE
            or mm.dtype != "<i2"
            or np.max(abs(mm.astype(int))) > 3000
            or np.any(
                mm[
                    (data["zone"] == 0)
                    | ~np.isfinite(data["history"])
                    | (data["protection"] != 0)
                ]
            )
        ):
            raise ValueError("unsupported source displacement")
        r, c = np.indices(grid.shape)
        east = f["x"] + c * f["cell"]
        north = -f["z"] - r * f["cell"]
        raw = np.rint(height(mm, east, north) / 10).astype("i2")
    hard = hard_edges(capture, f, parts)
    delta = guarded(raw, hard)
    wet = np.unpackbits(
        np.fromfile(capture / "water.u8", "u1"), bitorder="little", count=grid.size
    )
    holes = np.unpackbits(
        np.fromfile(capture / "gaps.u8", "u1"),
        bitorder="little",
        count=(f["rows"] - 1) * (f["cols"] - 1),
    ).reshape(f["rows"] - 1, f["cols"] - 1)
    i, j = np.nonzero(holes)
    carve = np.asarray(parts["grid"], dtype=int).reshape(-1, 3)
    if (
        np.any(delta.ravel()[wet > 0])
        or np.any(delta.ravel()[carve[:, 0]])
        or np.any(delta[i[:, None] + [0, 0, 1, 1], j[:, None] + [0, 1, 0, 1]])
    ):
        raise ValueError("water or opening changed")
    # Local road survey corrections restore signed predecessors only.
    # Keep those corrections out of the historical grid and its drape.
    from shore_profiles import inspect as inspect_shore

    excluded = wet.astype(bool).reshape(grid.shape)
    for r in (0, 1):
        for c in (0, 1):
            excluded[i + r, j + c] = True
    excluded.ravel()[carve[:, 0]] = True
    undo = inspect_shore(capture, atlas, ENGINE, f, grid, delta, excluded, FACES)
    bank = grid.copy()
    for k, record in undo.items():
        bank.ravel()[k] = record["priorCM"]
    from grade_surface import Grade
    from street_grade import apply as apply_street
    from west_course import Course

    course = Course(ENGINE, atlas)
    course.verify_sill(capture)
    bank, active, street, courts = apply_street(course, capture, bank, f, excluded, delta, undo)
    from street_fixtures import bind, boxes, depot_lamp, poles, replant
    from street_front import frontage, weld
    pieces = list(course.revised_parts(active))
    pieces.extend(frontage(course, capture, active))
    weld(course,pieces)
    pieces.append(depot_lamp(course, active))
    posts,lamps = bind(poles(ENGINE,atlas,pieces),boxes(capture))
    forest = np.fromfile(capture / "forest.f32", "<f4").reshape(-1, 6)
    plants=replant(ENGINE, course, forest)
    y = forest[:, 1]
    from street_access import ties
    source_grade = Grade(capture, f, grid)
    street["access"] = ties(course.entrance, ENGINE / "content", source_grade, active)
    original = source_grade(forest)
    shift = (active(forest) - original) * 100
    if np.any(abs((y - original)[abs(shift) > 1e-6]) > .04):
        raise ValueError("tree on another level")
    protected = tree_rows(forest, reservations())
    if {p["tree"] for p in plants} & set(protected):
        raise ValueError("reserved planting moved")
    if np.any(abs(shift[protected]) > 1e-6):
        raise ValueError("reserved root changed")
    payload, runs = encode(grid, delta)
    spec = {
        "schema": 1,
        "reservedRows": protected,
        "restoreBank": list(undo),
        "graded": pieces,
        "street": street,
        "terraces": courts,
        "posts": posts,
        "transplants": plants,
        "frame": [f[k] for k in ("x", "z", "cols", "rows", "cell")],
        "navigation": meta["navigation"],
        "source": sha(survey),
        "parents": [
            [row["path"], row["sha256"]]
            for row in (atlas.get("cover"), atlas.get("finishes"), *atlas["layers"])
            if row
        ],
        "runs": runs,
        "nodes": int(np.count_nonzero(delta)),
        "bytes": len(payload),
    }
    header = {
        "schema": 1,
        "name": "relief",
        "geometry": meta["geometry"],
        "contact": meta["contact"],
        "pages": [],
        "supports": [],
        "relief": spec,
    }
    if span is not None:
        from walkway import attach

        payload = attach(header, span, capture) + payload
    fine = None
    if mesh is not None:
        from soil_fans import build_plan
        from verges import contact_bytes

        spec["fans"], fine, details, verges, road = build_plan(mesh, bank, delta, atlas,course,pieces,capture)
        # These arrivals depend on the finished kerb, which is absent
        # from the intermediate sample used to triangulate the lawn.
        street["access"]["adjacent"] = course.entrance["adjacent"]
        pieces.insert(0,road)
        at = len(payload) - spec["bytes"]
        payload = payload[:at] + contact_bytes(header, verges) + payload[at:]
    header["models"] = {part["asset"]: part["sha256"] for part in pieces+posts}
    h = packed(header)
    packet = gzip.compress(
        struct.pack("<I", len(h)) + h + payload, compresslevel=9, mtime=0
    )
    ref = {"path": TARGET, "bytes": len(packet), "sha256": digest(packet)}
    atlas["layers"].append(ref)
    dest.mkdir(parents=True)
    with (dest / Path(TARGET).name).open("xb") as stream:
        stream.write(packet)
    write(dest / "atlas.json", atlas)
    if mesh is not None:
        write(dest / "joins.json", details)
    with (dest / "delta.i16").open("xb") as stream:
        stream.write(delta.astype("<i2").tobytes())
    receipt = {
        "parent": meta["authoringWorld"],
        "claims": sha(CLAIMS),
        "shore": list(undo.values()),
        "lanterns": lamps,
        "plantings": plants,
        "street": {"coarse":len(street["coarse"]), "fine":len(street["fine"]),
                   "parts":{part["part"]:len(part["rows"])for part in pieces}},
        "inputs": [
            sha(survey),
            sha(capture / "capture.json"),
            sha(capture / "visible.bin"),
            sha(bodies),
        ],
        "projected": int(np.count_nonzero(raw)),
        "rigid": int(np.count_nonzero(raw[hard])),
        "changed": spec["nodes"],
        "roots": int(np.count_nonzero(abs(shift) > 1e-6)),
        "runs": runs,
        "layer": ref,
        "lo": int(delta.min()),
        "hi": int(delta.max()),
        "span": header["pages"],
        "mesh": fine,
    }
    write(dest / "receipt.json", receipt)
    print(json.dumps(receipt, ensure_ascii=False))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for name in ("survey", "capture", "bodies", "dest"):
        p.add_argument(name, type=Path)
    p.add_argument("--span", type=Path)
    p.add_argument("--mesh", type=Path)
    assemble(**vars(p.parse_args()))
