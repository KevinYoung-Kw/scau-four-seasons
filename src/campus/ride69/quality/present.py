# SPDX-License-Identifier: GPL-3.0-only
"""Preserve the real rig and animation, open at a representative frame."""

from pathlib import Path
import sys, json, bpy as b
from mathutils import Vector as V

D = Path(__file__).resolve().parent
name = sys.argv[-1]
s = b.context.scene
a = s.camera
assert not b.data.libraries
assert a
if name == "qa_lift":
    f = 17
    stop = 0.15
    title = "启林北 · 从车筐取盔"
    blurb = "两腕顺车把上方把头盔拿起，抬到额前戴好。时间轴保留 39 帧，建议剪入第 14–34 帧，接扣盔。取盔过程以手的位置和头盔碰撞为依据。"
    marks = [(14, "入镜"), (17, "握住盔缘"), (30, "戴稳"), (34, "切出")]
elif name == "qa_clasp":
    f = 14
    stop = 0.16
    title = "启林北 · 扣好安全盔"
    blurb = "双侧织带、插扣、释放键和握持动作均可编辑。第 14 帧观察扣合处，随后双手先后松开。动作和面部表演为创作设定。"
    marks = [(5, "对位"), (14, "合扣"), (17, "松手")]
else:
    raise ValueError(name)
s.name = "R69 · " + title
s.frame_set(f)
s.render.motion_blur_shutter = stop
for x in s.objects:
    x.select_set(False)
    if x.type in ("MESH", "CURVE", "FONT") and x.hide_render and not x.hide_viewport:
        x.hide_set(True)
for i, n in marks:
    s.timeline_markers.new(n, frame=i)
b.context.view_layer.objects.active = a
for sc in b.data.screens:
    for area in sc.areas:
        if area.type != "VIEW_3D":
            continue
        sp = area.spaces.active
        sp.overlay.show_overlays = False
        sp.clip_end = 1900.0
        sp.clip_start = 0.02
        sp.shading.type = "SOLID"
        sp.shading.light = "STUDIO"
        sp.shading.color_type = "MATERIAL"
        sp.shading.show_cavity = False
        sp.camera = a
        sp.region_3d.view_distance = 1.2
        sp.region_3d.view_location = a.matrix_world @ V((0.0, 0.0, -1.2))
        sp.region_3d.view_perspective = "CAMERA"
        sp.region_3d.view_camera_zoom = 6.0
b.data.texts.new("分镜说明 · " + title).write(
    title
    + "\n\n"
    + blurb
    + "\n\n华南农业大学骑行支线。地理数据 © OpenStreetMap contributors · ODbL 1.0 · https://www.openstreetmap.org/copyright\n"
)
out = D / "final" / name / (name + ".blend")
out.parent.mkdir(parents=True, exist_ok=True)
assert not out.exists()
b.ops.wm.save_as_mainfile(filepath=str(out), compress=True, relative_remap=False)
