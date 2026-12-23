# SPDX-License-Identifier: GPL-3.0-only
"""Recover local Blender sources by digest, never by a similarly named file.
Writes independent local reference files. A local contact frame is not assumed.
"""

from collections import Counter, defaultdict
from pathlib import Path
import argparse
import gzip
import hashlib
import json
import sys
import math

from mathutils import Matrix

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from library import geometry, vertices, INDEX

SITES = INDEX.parents[1] / "districts"
NORTH = SITES.parents[2] / "scripts/inspection/districts"


def local_frame(base, site, scene):
    # Keep original geometry and bevels. Use exactly the game's approved
    # rigid placement and its contributor-side inclusion list.
    sys.path.insert(0, str(NORTH))
    from north_sources import RECIPE, inside, DATUM

    (spec,) = [rec for group in RECIPE.values() for rec in group if rec[0] == site["id"]]
    key, code, parcel, x, y, angle, level = spec
    if not site["source"].endswith(" / " + code):
        raise ValueError("station and frame disagree")
    with bpy.data.libraries.load(str(base), link=False) as (src, dst):
        if len(src.scenes) != 1:
            raise ValueError("ambiguous local scene")
        dst.scenes = list(src.scenes)
    local = dst.scenes[0]
    c = bpy.data.collections.new(code + " · " + site["name"])
    move = Matrix.Translation((x, y, level + DATUM)) @ Matrix.Rotation(math.radians(angle), 4, "Z")
    take = set()
    bpy.context.window.scene = local
    bpy.context.view_layer.update()
    for o in local.objects:
        if not o.parent:
            o.matrix_world = move @ o.matrix_world
        if inside(o, code):
            take.add(o)
            while o.parent:
                o = o.parent
                if o.type != "EMPTY":
                    raise ValueError("geometry parent needs checking")
                take.add(o)
    for o in sorted(take, key=lambda q: q.name):
        c.objects.link(o)
    bpy.context.window.scene = scene
    bpy.data.scenes.remove(local)
    c["wushan.frame"] = [float(x), float(y), float(angle), float(level + DATUM)]
    c["wushan.parcel"] = parcel
    return c


def pick(a, cut):
    # A short station code may live on the root object rather than the collection.
    selected = [c for c in a if c == cut]
    if not selected:
        selected = [c for c in a if c.startswith(cut)]
    if not selected:
        selected = [c for c in a if cut in c]
    if len(selected) != 1:
        print("candidate names", cut, selected[:6], flush=True)
        return None
    return selected[0]


def recover(site, options, root):
    key = site["id"]
    with gzip.open(SITES / (key + ".json.gz"), "rt") as f:
        data = json.load(f)
    sha = site["sha256"]
    if sha != data["sha256"] or data["id"] != key or data["glbSHA256"] != site["glbSHA256"]:
        raise ValueError("authoring manifest disagrees")
    rows = data["objects"]
    result = dict(
        id=key,
        title=site["name"],
        owner=site["area"],
        source=site["source"],
        sha256=sha,
        expected=len(rows),
        status="source-not-indexed",
    )
    if not options:
        return result
    base = None
    for row in options:
        candidate = (Path.home() / row["path"]).resolve()
        if (
            not candidate.is_file()
            or not candidate.is_relative_to(Path.home())
            or candidate.suffix.lower() != ".blend"
        ):
            continue
        with candidate.open("rb") as f:
            if hashlib.file_digest(f, "sha256").hexdigest() == sha:
                base = candidate
                break
    if base is None:
        result["status"] = "changed"
        return result
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    if key in ("history-twelve", "history-thirteen", "yanshan-hospital"):
        c = local_frame(base, site, scene)
        name = c.name
        result["frame"] = list(c["wushan.frame"])
    else:
        with bpy.data.libraries.load(str(base), link=False) as (available, request):
            label = site["source"].split(".blend / ", 1)[1]
            name = pick(available.collections, label)
            if not name:
                result.update(status="unresolved-collection", hints=available.collections[:12])
                return result
            request.collections = [name]
        c = request.collections[0]
    scene.collection.children.link(c)
    bpy.context.view_layer.update()
    nodes = list(c.all_objects)
    graph = bpy.context.evaluated_depsgraph_get()
    visible = [
        o
        for o in nodes
        if o.type == "MESH" and not o.hide_render and len(o.evaluated_get(graph).data.polygons)
    ]
    if not visible:
        result["status"] = "empty"
        return result
    fingerprint = hashlib.sha256()
    points = []
    for o in sorted(visible, key=lambda o: o.name):
        geometry(o, fingerprint)
        p = vertices(o.evaluated_get(graph))
        points.extend([p.min(0), p.max(0)])
    lo, hi = np.min(points, axis=0), np.max(points, axis=0)
    aim = np.array(site["bounds"])
    world = np.c_[aim[:, 0], -aim[::-1, 2], aim[:, 1] + 6.13]
    all_err = np.array([lo, hi]) - world
    # Engine-created aprons and door steps have no source mesh. Comparing
    # those ranges with the original file would wrongly move the building.
    attached = [o for o in rows if o.get("mesh")]
    other = [o["name"] for o in rows if not o.get("mesh")]
    if not attached:
        result["status"] = "no-source-mesh"
        return result
    box = np.array([o["bounds"] for o in attached])
    bounds = np.array([box[:, 0].min(0), box[:, 1].max(0)])
    target = np.c_[bounds[:, 0], -bounds[::-1, 2], bounds[:, 1] + 6.13]
    err = np.array([lo, hi]) - target
    expected = Counter(o.get("mesh") for o in rows if o.get("mesh"))
    found = Counter(o.data.name for o in visible)
    match = sum((expected & found).values())
    parents = Counter(o.get("parent") for o in rows if o.get("parent"))
    pivots = {
        o.name: [round(float(q), 5) for q in o.matrix_world.translation] for o in nodes if o.name in parents
    }
    for lib in list(bpy.data.libraries):
        if not lib.users_id:
            bpy.data.libraries.remove(lib)
    external = [i.name for i in bpy.data.images if i.source == "FILE" and not i.packed_file]
    result.update(
        objects=len(nodes),
        visible=len(visible),
        meshMatch=match,
        collection=name,
        anchors=pivots if len(pivots) < 12 else {},
        geometry=fingerprint.hexdigest(),
        bounds=np.array([lo, hi]).round(4).tolist(),
        registered=world.round(4).tolist(),
        additional=len(other),
        additions=sorted(set(other))[:20],
        sourceObjects=len(attached),
        maxAssemblyXY=float(round(abs(all_err[:, :2]).max(), 4)),
        maxAssemblyZ=float(round(abs(all_err[:, 2]).max(), 4)),
        maxXY=float(round(abs(err[:, :2]).max(), 4)),
        maxZ=float(round(abs(err[:, 2]).max(), 4)),
        external=external,
        libCount=len(bpy.data.libraries),
    )
    if external or bpy.data.libraries:
        result.update(status="unresolved-link")
        return result
    c["wushan.site"] = key
    c["wushan.geometry"] = result["geometry"]
    c["wushan.source"] = sha
    # Transform checks are diagnostics only. A geometry that changed at assembly
    # remains a native reference, never a silently approved replacement.
    verified = match == len(attached) == len(visible) and result["maxXY"] <= 0.02 and result["maxZ"] <= 0.02
    if result["maxXY"] > 20:
        result.update(status="frame-unconfirmed")
        return result
    result["status"] = "source-aligned" if verified else "source-reference"
    dest = root / (key + ".blend")
    bpy.ops.wm.save_as_mainfile(filepath=str(dest.resolve()), compress=True)
    with dest.open("rb") as f:
        result["file"] = dest.name
        result["bytes"] = dest.stat().st_size
        result["digest"] = hashlib.file_digest(f, "sha256").hexdigest()
    return result


def run(manifest, output, only=None):
    by_hash = defaultdict(list)
    for f in json.loads(manifest.read_text())["files"]:
        by_hash[f["sha256"]].append(f)
    source = json.loads(INDEX.read_text())
    native = {s["id"] for s in source["sites"]}
    extra = [s for s in json.loads((SITES / "index.json").read_text())["sites"] if s["id"] not in native]
    output.mkdir(parents=True, exist_ok=False)
    report = []
    for s in extra:
        if only and s["id"] not in only:
            continue
        if ".blend / " not in s["source"]:
            report.append(
                dict(
                    id=s["id"],
                    title=s["name"],
                    owner=s["area"],
                    sha256=s["sha256"],
                    source=s["source"],
                    status="other-pipeline",
                )
            )
            continue
        act = recover(s, by_hash[s["sha256"]], output)
        print(
            "record",
            s["id"],
            *(act.get(k) for k in ["expected", "visible", "meshMatch", "maxXY", "maxZ", "status"]),
            flush=True,
        )
        report.append(act)
    with (output / "districts.json").open("x", encoding="utf8") as f:
        json.dump(report, f, ensure_ascii=False, indent=1)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("inventory", type=Path)
    p.add_argument("out", type=Path)
    p.add_argument("--only", nargs="+")
    a = p.parse_args(sys.argv[sys.argv.index("--") + 1 :])
    run(a.inventory, a.out, a.only)
