# SPDX-License-Identifier: GPL-3.0-only
"""Inventory one old master. Nothing is packed, resaved, or dereferenced into Git."""

import argparse
from pathlib import Path
import gzip
import hashlib
import json
import sys

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from library import mesh_fingerprint


def collect(source, out):
    before = source.stat()
    if out.exists():
        raise FileExistsError(out)
    with source.open("rb") as stream:
        key = hashlib.file_digest(stream, "sha256").hexdigest()
    bpy.ops.wm.open_mainfile(filepath=str(source.resolve()), load_ui=False, use_scripts=False)
    s = bpy.context.scene
    if s.unit_settings.scale_length != 1 or s.unit_settings.system != "METRIC":
        raise ValueError("verify master scale before registration")
    collections = {
        c.name: dict(
            parent=[],
            children=[a.name for a in c.children],
            hidden=c.hide_render,
            library=bool(c.library),
            direct=len(c.objects),
        )
        for c in bpy.data.collections
    }
    for parent, q in collections.items():
        for child in q["children"]:
            collections[child]["parent"].append(parent)
    # This is an active-scene catalogue. Historic scenes and prototype collections
    # are preserved in the master. Their counts are not added to the current world.
    records = []
    digests = {}
    referenced = stored = 0
    # Avoid scanning every collection for every object in large linked scenes.
    membership = {}
    for c in bpy.data.collections:
        for ob in c.objects:
            membership.setdefault(ob.name, []).append(c.name)
    for j, o in enumerate(s.objects):
        if j and j % 10000 == 0:
            print("indexed", j, flush=True)
        if o.type not in ("MESH", "EMPTY", "FONT", "CURVE", "SURFACE"):
            continue
        parents = membership.get(o.name, [])
        m = np.asarray(o.matrix_world)
        bounds = None
        fingerprint = None
        meshKey = None
        if o.type != "EMPTY":
            corners = np.asarray(o.bound_box)
            if not (corners == -1).all():
                p = corners @ m[:3, :3].T + m[:3, 3]
                bounds = np.r_[p.min(0), p.max(0)].round(4).tolist()
        if o.type == "MESH":
            # Instances may refer to millions of vertices each, hash a mesh
            # once. Material bindings, instances and transforms remain distinct.
            mesh = o.data
            referenced += len(mesh.vertices)
            if mesh not in digests:
                h = hashlib.sha256()
                mesh_fingerprint(mesh, h)
                digests[mesh] = h.digest()
                stored += len(mesh.vertices)
            meshKey = digests[mesh].hex()
            h = hashlib.sha256(o.name.encode())
            h.update(m.astype("<f4").round(5).tobytes())
            h.update(digests[mesh])
            fingerprint = h.hexdigest()
        records.append(
            dict(
                key=o.name,
                type=o.type,
                collections=parents,
                hidden=o.hide_render,
                parent=o.parent.name if o.parent else None,
                linked=bool(o.library),
                bounds=bounds,
                pivot=m[:3, 3].round(4).tolist(),
                fingerprint=fingerprint,
                meshKey=meshKey,
                vertices=len(o.data.vertices) if o.type == "MESH" else 0,
            )
        )
    if (source.stat().st_size, source.stat().st_mtime_ns) != (before.st_size, before.st_mtime_ns):
        raise ValueError("source changed during inventory")
    result = dict(
        schema=1,
        fingerprint="mesh-once-v1",
        sha256=key,
        instances=dict(
            references=referenced,
            vertices=stored,
            meshBlocks=len(digests),
            distinct=len(set(digests.values())),
        ),
        active=s.name,
        count=len(s.objects),
        units="m",
        scenes={a.name: len(a.objects) for a in bpy.data.scenes},
        objects=records,
        collections=collections,
        libraries=len(bpy.data.libraries),
    )
    raw = json.dumps(result, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode()
    with out.open("xb") as stream:
        stream.write(gzip.compress(raw, compresslevel=4, mtime=0))
    print("record", key[:10], len(records), len(collections), flush=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("source", type=Path)
    p.add_argument("out", type=Path)
    args = p.parse_args(sys.argv[sys.argv.index("--") + 1 :])
    collect(args.source, args.out)
