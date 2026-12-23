# SPDX-License-Identifier: GPL-3.0-only
"""Blender background command. Extract only named collections from a verified parent."""

import argparse
import hashlib
import json
import gzip
import sys
from pathlib import Path

import bpy
import numpy as np

INDEX = Path(__file__).resolve().parents[2] / "engine/content/authoring/blender/index.json"


def parse():
    p = argparse.ArgumentParser()
    p.add_argument("base", type=Path)
    p.add_argument("out", type=Path)
    p.add_argument("--only", nargs="+")
    p.add_argument(
        "--audit-other", action="store_true", help="inspect another revision without writing a blend"
    )
    p.add_argument("--index", type=Path, default=INDEX)
    return p.parse_args(sys.argv[sys.argv.index("--") + 1 :])


def geometry(o, h):
    h.update(o.name.encode())
    h.update(o.type.encode())
    h.update(np.asarray(o.matrix_world, dtype="<f4").round(5).tobytes())
    if o.type != "MESH":
        return
    mesh_fingerprint(o.data, h)


def mesh_fingerprint(mesh, h):
    for source, key, channels, dtype in [
        (mesh.vertices, "co", 3, "<f4"),
        (mesh.loops, "vertex_index", 1, "<i4"),
        (mesh.polygons, "loop_total", 1, "<i4"),
        (mesh.polygons, "material_index", 1, "<i4"),
    ]:
        a = np.empty(len(source) * channels, dtype=dtype)
        source.foreach_get(key, a)
        h.update(a.tobytes())


def vertices(o):
    xyz = np.empty(len(o.data.vertices) * 3, np.float32)
    o.data.vertices.foreach_get("co", xyz)
    m = np.asarray(o.matrix_world)
    return xyz.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3]


def main(args):
    with args.base.open("rb") as f:
        sha = hashlib.file_digest(f, "sha256").hexdigest()
    src = json.loads(args.index.read_text(encoding="utf8"))
    sites = [a for a in src["sites"] if not args.only or a["id"] in args.only]
    if args.only and {a["id"] for a in sites} != set(args.only):
        raise ValueError("unknown site")
    if not sites or (not args.audit_other and any(q["sha256"] != sha for q in sites)):
        raise ValueError("wrong source edition for these sites")
    args.out.mkdir(parents=True, exist_ok=False)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.name = "五山 · 原生构件"
    scene.unit_settings.system = "METRIC"
    names = [q["collection"] for q in sites]
    lab = next((i for i, s in enumerate(sites) if s["id"] == "taishan-eastlab"), None)
    if lab is not None:
        names.append("R60 · 东实主梯")
    with bpy.data.libraries.load(str(args.base.resolve()), link=False) as (available, load):
        missing = set(names) - set(available.collections)
        if missing:
            raise ValueError(missing)
        load.collections = names
    collections = list(load.collections)
    if lab is not None:
        lift = collections.pop()
        if lift not in list(collections[lab].children_recursive):
            collections[lab].children.link(lift)
    for c in collections:
        scene.collection.children.link(c)
    bpy.context.view_layer.update()
    results = []
    for q, c in zip(sites, collections):
        obs = sorted(c.all_objects, key=lambda o: o.name)
        if q["id"] == "taishan-eastlab":
            obs = [o for o in obs if o.type == "MESH" and not o.hide_render]
        with gzip.open(args.index.parent / (q["id"] + ".json.gz"), "rt", encoding="utf8") as f:
            registered = {r["name"]: r["type"] for r in json.load(f)["objects"]}
        actual = {o.name: o.type for o in obs}
        h = hashlib.sha256()
        for o in obs:
            geometry(o, h)
        clouds = [vertices(o) for o in obs if o.type == "MESH" and len(o.data.vertices)]
        lo = np.min([p.min(axis=0) for p in clouds], axis=0)
        hi = np.max([p.max(axis=0) for p in clouds], axis=0)
        pivot = c.all_objects.get(q["pivotSource"])
        err = None
        if pivot:
            xyz = np.asarray(pivot.matrix_world.translation)
            world = [xyz[0], xyz[2] - src["datum"], -xyz[1]]
            err = round(float(np.max(np.abs(world - np.asarray(q["pivot"])))), 6)
        if registered != actual:
            print(
                "name differences",
                q["id"],
                len(registered),
                len(actual),
                list(set(registered) ^ set(actual))[:5],
                flush=True,
            )
        ok = actual == registered and len(obs) == q["counts"]["objects"] and (err is None or err < 0.0011)
        info = dict(
            id=q["id"],
            source=sha,
            collection=c.name,
            zone=q["zone"],
            objects=len(obs),
            expected=q["counts"]["objects"],
            matches=ok,
            geometry=h.hexdigest(),
            pivot=q["pivot"],
            pivotSource=q["pivotSource"],
            pivotMaxError=err,
            expectedBounds=q["bounds"],
            bounds=[lo.round(4).tolist(), hi.round(4).tolist()],
        )
        print(q["id"], len(obs), info["expected"], err, info["geometry"][:8], flush=True)
        results.append(info)
        c["wushan.site"] = q["id"]
        c["wushan.geometry"] = info["geometry"]
        c["wushan.source"] = sha
    # Appending can leave the source library data-block with no live users.
    for lib in list(bpy.data.libraries):
        print("library", lib.name, lib.users, "linked IDs", len(lib.users_id), flush=True)
        if not lib.users_id:
            bpy.data.libraries.remove(lib)
    external = [i.name for i in bpy.data.images if i.source == "FILE" and not i.packed_file]
    summary = dict(
        sha256=sha,
        objects=len(scene.objects),
        missingImages=external,
        libraries=len(bpy.data.libraries),
        sites=results,
    )
    (args.out / "library.json").write_text(json.dumps(summary, ensure_ascii=False, indent=1), encoding="utf8")
    if args.audit_other:
        return
    if not all(q["matches"] for q in results) or external or bpy.data.libraries:
        raise ValueError("unverified subset or unresolved links; no library written")
    scene.render.engine = "BLENDER_EEVEE"
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str((args.out / "campus.blend").resolve()), compress=True)


if __name__ == "__main__":
    main(parse())
