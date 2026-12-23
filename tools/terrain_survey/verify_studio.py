# SPDX-License-Identifier: GPL-3.0-only
"""Open the saved files, including relative links, and check physical edges."""

from pathlib import Path
import argparse
import json
import math
import sys
import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from lattice import topology, OPPOSITE, sample
from studio import LAYERS, load, sha


def need(value, msg):
    if not value:
        raise ValueError(msg)


def check_master(master, book, grid):
    data = load(master.with_suffix(".json"))
    need(
        data["terrain"] == sha(master) and data["lattice"] == sha(grid) == book["lattice"],
        "mismatched master",
    )
    bpy.ops.wm.open_mainfile(filepath=str(master.resolve()), load_ui=False, use_scripts=False)
    with np.load(grid) as f:
        bed = f["bed"]
        trial = bed + f["delta"].astype("f4") * 0.001
    info = book["tiles"]
    p, t, edges = topology()
    face_index = t.ravel()
    first = np.unique(face_index, return_index=True)[1]
    out = {}
    for i, layer in enumerate(bpy.context.scene.view_layers[:2]):
        terrain = [o for o in layer.objects if o.get("wushan.hash")]
        need(len(terrain) == len(info), "wrong tile count")
        ends = {}
        worst = 0.0
        for o in terrain:
            k = o.users_collection[0]["wushan.tile"]
            need(k not in ends and k in info, k)
            m = o.data
            a = info[k]
            pp, nn = sample(trial if i == 0 else bed, a["tx"], a["ty"])
            actual = np.empty_like(pp)
            m.vertices.foreach_get("co", actual.ravel())
            need(np.array_equal(actual, pp), "height mismatch " + k)
            indices = np.empty(len(m.loops), np.int32)
            m.loops.foreach_get("vertex_index", indices)
            need(np.array_equal(indices, face_index), "topology " + k)
            need(m.has_custom_normals, "missing split normals " + k)
            v = np.empty((len(m.loops), 3), np.float32)
            m.corner_normals.foreach_get("vector", v.ravel())
            error = float(np.linalg.norm(v - nn[indices], axis=1).max())
            worst = max(error, worst)
            ends[k] = {q: (actual[j], v[first[j]]) for q, j in edges.items()}
        joints = 0
        diff = 0.0
        for k, r in info.items():
            for side, h in r["adjacent"].items():
                if side not in ("E", "N"):
                    continue
                pa, na = ends[k][side]
                pb, nb = ends[h][OPPOSITE[side]]
                need(np.array_equal(pa, pb), "visible gap " + k + "/" + h)
                diff = max(diff, float(np.linalg.norm(na - nb, axis=1).max()))
                joints += 1
        angle = math.degrees(2 * math.asin(min(diff * 0.5, 1.0)))
        out[layer.name] = dict(
            tiles=len(ends),
            edges=joints,
            vertices=joints * 129,
            maxPositionErrorM=0,
            maxNormalAngleDeg=round(angle, 6),
            maxNormalDistance=round(worst, 7),
        )
        print(layer.name, out[layer.name], flush=True)
        need(joints == book["joints"] and angle < 0.001 and worst < 0.00001, "unsafe Blender edge")
    return out


def check_district(root, key, record, book):
    path = root / (record["name"] + ".blend")
    bpy.ops.wm.open_mainfile(filepath=str(path.resolve()), load_ui=False, use_scripts=False)
    scene = bpy.context.scene
    layers = list(scene.view_layers)
    need(scene["wushan.lattice"] == book["lattice"] and scene["wushan.zone"] == key, "wrong scene")
    need(list(scene.view_layers.keys()) == [s[0] for s in LAYERS], "view layers")
    libs = [a.filepath for a in bpy.data.libraries]
    need(libs and all(p.startswith("//") for p in libs), "non-portable path")
    need(
        all(Path(bpy.path.abspath(p)).resolve().is_relative_to(root.resolve().parent) for p in libs),
        "link outside package",
    )
    for group in (
        bpy.data.collections,
        bpy.data.libraries,
        bpy.data.objects,
        bpy.data.meshes,
        bpy.data.images,
    ):
        missing = [q.name for q in group if q.is_missing]
        need(not missing, str(missing[:3]))
    expected = {r["id"]: r for r in book["sites"] if r["owner"] == key and r["matched"]}
    placed = {q["wushan.site"]: q for q in bpy.data.collections if "wushan.site" in q}
    need(set(placed) == set(expected), "collection mismatch " + str(set(expected) ^ set(placed)))
    for k, q in placed.items():
        need(
            q["wushan.geometry"] == expected[k]["geometry"] and q["wushan.source"] == expected[k]["source"],
            "wrong site",
        )
        obj = next((o for o in q.all_objects if o.type == "MESH"), None)
        need(obj and obj.name in layers[3].objects, "missing site geometry " + k)
        if expected[k]["review"]:
            need(obj.name not in layers[0].objects, "unreviewed geometry shown by default " + k)
    for layer in layers[:2]:
        need(
            len([o for o in layer.objects if o.get("wushan.hash")])
            == len(record["tiles"]) + len(record["neighbours"]),
            "incomplete terrain",
        )
    need(len(layers[2].objects) > 0, "no current context")
    need(layers[0].active_layer_collection.name == "00 · 本区编辑", "wrong edit target")
    record = dict(
        file=path.name,
        sha256=sha(path),
        bytes=path.stat().st_size,
        libs=libs,
        available=sorted(placed),
        layers={l.name: len(l.objects) for l in layers},
        missing=0,
    )
    print(key, record["bytes"], len(libs), len(placed), flush=True)
    return record


def main():
    p = argparse.ArgumentParser()
    for k in ["layout", "grid", "master", "studios", "out"]:
        p.add_argument(k, type=Path)
    a = p.parse_args(sys.argv[sys.argv.index("--") + 1 :])
    doc = load(a.layout)
    result = dict(
        schema=1, version=bpy.app.version_string, master=check_master(a.master, doc, a.grid), studios={}
    )
    for k, r in doc["districts"].items():
        result["studios"][k] = check_district(a.studios, k, r, doc)
    with a.out.open("x", encoding="utf8") as f:
        json.dump(result, f, indent=1, ensure_ascii=False)


if __name__ == "__main__":
    main()
