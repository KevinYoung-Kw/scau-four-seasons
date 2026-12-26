# SPDX-License-Identifier: MIT
"""Convert a user-supplied Xiaomi_SU7_2024.blend for a local test circuit.

Run Blender with --factory-startup --disable-autoexec and the source open.
The vehicle itself is not part of this repository.
"""
import sys
from collections import defaultdict
from math import pi
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

out = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
if out.exists() or out.suffix != ".glb":
    raise ValueError("Choose a new .glb output")
parts = [o for o in bpy.context.scene.objects if o.type == "MESH" and not o.hide_render]


def center(o):
    return o.matrix_world @ (sum((Vector(v) for v in o.bound_box), Vector()) / 8)


def corner(v):
    return ("F" if v.x > 0 else "R") + ("L" if v.y > 0 else "R")


wheels = {corner(center(o)): center(o) for o in parts if o.name.startswith("tire_")}
if set(wheels) != {"FL", "FR", "RL", "RR"}:
    raise ValueError("Expected the four original LRW tyres")
origin = sum(wheels.values(), Vector()) / 4
origin.z = min(center(o).z - o.dimensions.z / 2 for o in parts if o.name.startswith("tire_"))
scale = 3 / (wheels["FL"].x - wheels["RL"].x)
axes = Matrix.Rotation(pi / 2, 4, "Z") @ Matrix.Scale(scale, 4) @ Matrix.Translation(-origin)
# Linear base colour, metalness, roughness. Replace renderer-specific node graphs.
palette = {
    "carpaint": ((.032, .43, .54), .59, .19),
    "plasticGlossy": ((.009, .012, .017), .46, .19),
    "glass_dark": ((.035, .060, .074), .4, .09, .68),
    "glass_darkB": ((.012, .023, .032), .45, .12, .87),
    "glass_clear": ((.26, .34, .4), .64, .1, .19),
    "glass_red": ((.53, .006, .009), .28, .18, .55),
    "red": ((.62, .008, .01), .2, .26),
    "red_illum": ((.9, .007, .01), .2, .2),
    "led": ((.8, .93, 1), .2, .17),
    "chrome": ((.8, .85, .89), .96, .15),
    "rimDark": ((.032, .038, .045), .78, .27),
    "rimBright": ((.68, .72, .76), .9, .23),
    "silver": ((.48, .51, .55), .83, .31),
    "reflect": ((.8, .82, .85), 1, .07),
    "brakeCaliper": ((.85, .175, .016), .38, .26),
    "leatherB": ((.43, .25, .13), .03, .64),
    "leatherB_perf": ((.37, .19, .085), .02, .65),
    "tire": ((.014, .016, .019), 0, .69),
}
materials = {}
groups = defaultdict(list)
for o in parts:
    k = "body"
    if o.name.endswith("_LRW"):
        static = o.name.startswith(("brake_caliper", "brake_pad", "brake_disk_covers"))
        k = ("caliper" if static else "wheel") + corner(center(o))
    groups[k].append(o)
    for slot in o.material_slots:
        key = slot.name
        if key not in materials:
            rgb, metal, rough, *alpha = palette.get(key, ((.016, .018, .021), .05, .55))
            m = bpy.data.materials.new("su7-" + key)
            m.use_nodes = True
            shader = m.node_tree.nodes.get("Principled BSDF")
            shader.inputs["Base Color"].default_value = (*rgb, 1)
            shader.inputs["Metallic"].default_value = metal
            shader.inputs["Roughness"].default_value = rough
            if alpha:
                shader.inputs["Alpha"].default_value = alpha[0]
                m.surface_render_method = "BLENDED"
            materials[key] = m
        slot.link = "OBJECT"
        slot.material = materials[key]
# Join each moving assembly. Keep the calipers unsprung, but out of the spin group.
export = []
for k, group in groups.items():
    pivot = Vector() if k == "body" else axes @ wheels[k[-2:]]
    bpy.ops.object.select_all(action="DESELECT")
    for o in group:
        matrix = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = axes @ matrix
        o.select_set(True)
    bpy.context.view_layer.objects.active = obj = group[0]
    bpy.ops.object.join()
    obj.name = k
    obj.data.transform(Matrix.Translation(-pivot) @ obj.matrix_world)
    obj.matrix_world = Matrix.Translation(pivot)
    export.append(obj)
    print(k, pivot, len(obj.data.polygons), len(obj.material_slots))
bpy.ops.object.select_all(action="DESELECT")
for obj in export:
    obj.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB", use_selection=True,
                          export_texcoords=False, export_animations=False, export_cameras=False,
                          export_lights=False, export_skins=False, export_image_format="NONE")
