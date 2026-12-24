# SPDX-License-Identifier: GPL-3.0-only
"""Reopen the Blender projects, test camera cuts, and import each .glb into an empty scene."""

import bpy as b
import sys, json, math, struct
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
args = sys.argv[sys.argv.index("--") + 1 :]
path = Path(args[0]).resolve()
assert b.app.background and not b.data.filepath
for gate in ("East", "West"):
    name = gate + "-Gate"
    if len(args) > 1 and gate not in args[1:]:
        continue
    stats = json.loads((path / (name + ".json")).read_text("utf-8"))
    assert all(stats[i]["degenerate"] == 0 for i in ("01", "02", "03", "04"))
    b.ops.wm.open_mainfile(filepath=str(path / (name + ".blend")), load_ui=False, use_scripts=False)
    scene = b.context.scene
    assert not b.data.libraries
    assert not [
        f
        for f in b.data.fonts
        if f.filepath and f.users and not f.packed_file and f.filepath != "<builtin>"
    ]
    assert not [
        im for im in b.data.images if im.source == "FILE" and im.filepath and not im.packed_file
    ]
    check = 11 if gate == "East" else 7
    assert scene.cycles.device == "CPU" and not scene.cycles.denoising_use_gpu
    assert len(scene.timeline_markers) == check
    for i in range(1, check + 1):
        scene.frame_set(i)
        assert scene.camera.name.startswith("%02d " % i)
        assert (b.data.lights["日光"].energy > 1.0) == (i != 5 if gate == "East" else i <= 4)
    assert len([o for o in scene.objects if o.type == "MESH"]) == stats["mesh_objects"]
    for me in b.data.meshes:
        assert not me.validate(verbose=False), me.name
        assert me.materials[:] and None not in me.materials[:]
        assert all(math.isfinite(v) for pt in me.vertices for v in pt.co)
        assert all(0 <= p.material_index < len(me.materials) for p in me.polygons)
    if gate == "East":
        from access_rig import check as check_actuators

        check_actuators(scene, stats)
        from east_paving import tile_family, SIDE

        stripe = [1, 0, 0, 0, 2, 2, 0, 0, 0, 1]
        assert [tile_family(i, 5) for i in range(10)] == stripe
        assert [tile_family(5, j) for j in range(10)] == stripe
        for i in range(4):
            for j in range(4):
                assert tile_family(i-2,j-2) == ".RY".index(("RYYR", "YRRY", "YRRY", "RYYR")[j][i])
        slab = stats["02"]["plaza"]
        assert slab["units"] == sum(slab[k] for k in ("ash", "red", "ochre"))
        tiles = b.data.objects["E02.PlazaTiles.e_plaza"].data
        assert sum(p.normal.z > 0.9999 for p in tiles.polygons) == slab["units"]
        assert tiles.uv_layers.active.name == "PlazaUV"
        for which in ("Color", "Normal"):
            tex = b.data.images["East-Pavers-" + which]
            assert tex.packed_file and tuple(tex.size) == (SIDE, SIDE)
    if gate == "West":
        assert sum(o.name.startswith("RiceCut") for o in scene.objects) == 10
        assert len([o for o in scene.objects if o.name.startswith(("School.", "Gate."))]) == 8
        assert 0.03 < stats["01"]["rice_open_fraction"] < 0.5
    print("BLEND REOPEN OK", gate, check, stats["linked_triangles"], flush=True)
    for pr in ("-Core.glb", ".glb"):
        f = path / (name + pr)
        with f.open("rb") as stream:
            magic, v, n, l, t = struct.unpack("<4sIII4s", stream.read(20))
            assert magic == b"glTF" and v == 2 and n == f.stat().st_size and t == b"JSON"
            gl = json.loads(stream.read(l))
            assert not any("uri" in r for r in gl["buffers"] + gl.get("images", []))
            size, typ = struct.unpack("<I4s", stream.read(8))
            assert typ == b"BIN\x00" and size + stream.tell() == n
            assert all(bv.get("byteOffset", 0) + bv["byteLength"] <= size for bv in gl["bufferViews"])
            if gate == "East":
                pivots = [n for n in gl["nodes"] if n.get("name", "").startswith("J_")]
                assert len(pivots) == stats["joints"]
                assert all(n.get("children") and "channel" in n["extras"] for n in pivots)
                names = {n.get("name", "") for n in gl["nodes"]}
                assert any(n.startswith("E01.TakeawayRack.") for n in names)
                assert ("E02.PlazaTiles.e_plaza" in names) == ("Core" not in pr)
                if "Core" not in pr:
                    paver = next(m for m in gl["materials"] if m["name"] == "e_plaza")
                    assert "baseColorTexture" in paver["pbrMetallicRoughness"]
                    assert "normalTexture" in paver
                    assert len(gl["images"]) >= 2 and all("bufferView" in im for im in gl["images"])
            for mesh in gl["meshes"]:
                for group in mesh["primitives"]:
                    assert "POSITION" in group["attributes"]
                    assert group["material"] < len(gl["materials"])
            roots = gl["scenes"][gl["scene"]]["nodes"]
            assert len(roots) == (1 if "Core" in pr else 4 + int("parked" in stats))
        b.ops.wm.read_factory_settings(use_empty=True)
        assert "FINISHED" in b.ops.import_scene.gltf(filepath=str(f))
        meshobj = [o for o in b.context.scene.objects if o.type == "MESH"]
        assert len(meshobj) > 50 and (
            len(meshobj) == stats["01"]["objects"]
            if gate == "East" and "Core" in pr
            else len(meshobj) < 400
            if "Core" in pr
            else len(meshobj) > 400
        )
        assert all(all(math.isfinite(t) for t in xy) for ob in meshobj for xy in ob.bound_box)
        if gate == "East":
            # The core excludes roads. In the full export point each tip
            # toward the gate, keeping it on its side of the centreline.
            for lane, sign in (("Inbound", 1), ("Outbound", -1)):
                arrow = f"E02.RoadArrow{lane}.e_arrow_white"
                assert (arrow in names) == ("Core" not in pr)
                if "Core" not in pr:
                    obj = b.data.objects[arrow]
                    points = [obj.matrix_world @ v.co for v in obj.data.vertices]
                    assert all(0.06 < sign * pt.x < 4.1 and pt.y * sign < 0 for pt in points)
                    edge = max(pt.y * sign for pt in points)
                    tip = {pt.x for pt in points if abs(pt.y * sign - edge) < 1e-5}
                    assert len(tip) == 1 and max(pt.z for pt in points) > 0
        print("GLB IMPORT OK", f.name, len(meshobj), len(b.data.meshes), flush=True)
print("ALL CHECKS PASSED")
