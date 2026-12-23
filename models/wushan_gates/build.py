# SPDX-License-Identifier: GPL-3.0-only
"""Build each gate in an isolated Blender 5.2 background session. Does not render."""

import bpy as b, math, sys, json
from pathlib import Path
from mathutils import Vector
from math import radians

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
from geometry import Geometry
import materials, grounds, trees, planting, bicycles, background

D = b.data
args = sys.argv[sys.argv.index("--") + 1 :]
which, out = args[0], Path(args[1]).resolve()
assert which in ("East", "West")
isE = which == "East"
if isE:
    import east as architecture
else:
    import west as architecture, details
out.mkdir(parents=True, exist_ok=True)
title = "东门 · 汇景北路" if isE else "西门 · 华山广场"
key = which + "-Gate"
target = out / (key + ".blend")
if not b.app.background or D.filepath or "--factory-startup" not in sys.argv:
    raise RuntimeError("Run in a new background instance.")
for suffix in (".blend", ".glb", "-Core.glb", ".json"):
    if (out / (key + suffix)).exists():
        raise FileExistsError(out / (key + suffix))
b.ops.wm.read_factory_settings(use_empty=True)
scene = b.context.scene
scene.name = "华农 · " + title
scene.unit_settings.system = "METRIC"
scene.unit_settings.length_unit = "METERS"
lon, lat = (113.3623303, 23.1536798) if isE else (113.3407062, 23.1660033)
origin = [round((lon - 113.353) * 102400, 3), round((lat - 23.16) * 110750, 3)]
angle = math.degrees(math.atan2(-1.423, 61.411)) if isE else math.degrees(math.atan2(-32.17, -56.53))
scene["approx_origin_xy_m"] = origin
scene["rotate_local_z_deg"] = angle
scene["approx_origin_lonlat"] = [lon, lat]
scene["location_status"] = (
    "Entrance node used for reference only, site orientation estimated. Z=0 temporary."
)
scene["provenance"] = (
    "© OpenStreetMap contributors, ODbL 1.0, https://www.openstreetmap.org/copyright | scau-four-seasons 6c6653c"
    + (" | East study e2149aa / TS-011 / TS-012 / 73 s walk-through" if isE else "")
)


def collection(name):
    c = D.collections.new(name)
    scene.collection.children.link(c)
    return c


stats = {
    "scene": scene.name,
    "approx_origin_xy_m": origin,
    "rotate_local_z_deg": angle,
    "approx_origin_lonlat": [lon, lat],
}
custom = {}
mats = {}


def get(key):
    if key not in mats:
        mats[key] = materials.material(key, custom)
    return mats[key]


def module(code, title, func):
    group = collection(code + " · " + title)
    root = D.objects.new(key + "." + code, None)
    root.empty_display_size = 0.25
    root.empty_display_type = "PLAIN_AXES"
    group.objects.link(root)
    g = Geometry()
    g.crowns = []
    func(g)
    if isE and code == "01":
        from east_inscriptions import labels
        labels(g)
    if isE and code == "04":
        from east_inscriptions import labels
        labels(g, skyline=True)
    if code == "02":
        (bicycles.east if isE else bicycles.west)(g)
    if code == "03":
        (background.east if isE else background.west)(g)
    if code == "01" and not isE:
        details.badge(g)
        g.material("rust_screen", "#b15d30", 0.50, 0.29)
    stat = stats[code] = g.inspect()
    if stat["degenerate"]:
        raise ValueError(stat)
    custom.update(g.colors)
    joints = {}
    if isE and code == "01":
        from access_rig import bind

        joints = bind(g, root, group, stats)

    for (part, k), (vs, fs) in g.buffers.items():
        name = which[0] + code + "." + part + "." + k
        me = D.meshes.new(name)
        joint = joints.get(part)
        if joint:
            x, y, z = g.joints[part][0]
            vs = [(a - x, c - y, h - z) for a, c, h in vs]
        me.from_pydata(vs, [], fs)
        me.update()
        if me.validate(verbose=False):
            raise ValueError(("Invalid mesh", name))
        ob = D.objects.new(name, me)
        ob.parent = joint or root
        group.objects.link(ob)
        me.materials.append(get(k))
        if k == "e_plaza":
            from east_paving import apply_surface

            stat["plaza"] = g.plaza_stats
            apply_surface(g, me, me.materials[0])
        if k == "bark":
            for face in me.polygons:
                face.use_smooth = len(face.vertices) == 4
        if code == "01" and k.startswith("w_clay") and part.startswith(("Monument", "Screen")):
            mod = ob.modifiers.new("红砖边缘", "BEVEL")
            mod.limit_method = "ANGLE"
            mod.width = 0.0017
            mod.segments = 2
            mod.harden_normals = True
        if (
            code == "01"
            and len(fs) < 1600
            and k.startswith(
                (
                    "e_interior",
                    "e_steel",
                    "e_sash",
                    "brick",
                    "rust",
                    "w_concrete",
                    "e_alu",
                    "e_white",
                    "e_rim",
                    "e_silk",
                    "w_cap",
                    "w_stone",
                    "w_green",
                    "e_blue_edge",
                    "w_jade",
                )
            )
        ):
            mod = ob.modifiers.new("建筑微倒角", "BEVEL")
            mod.limit_method = "ANGLE"
            mod.width = 0.006 if k.startswith("brick") else 0.003
            mod.segments = 2
            mod.harden_normals = True
    if code == "01" and not isE:
        get("rust_screen")
        get("sign_gold")
        details.signs(root, architecture.RICE_PLATES, mats, stat)
    if code == "03":
        stat["linked_sprays"] = trees.plant(root, g.crowns, mats)
    print("Built", code, stat, flush=True)
    return root


subject = module("01", "建筑与门区设施", architecture.build)
module("02", "街道与地面", grounds.east_paving if isE else grounds.west_paving)
module("03", "校园植栽", planting.east if isE else planting.west)
context = module("04", "环境体块 · 仅作配景", grounds.backdrop_e if isE else grounds.backdrop_w)
if isE:
    from east_inscriptions import campus_view
    stats["maker18"] = campus_view(context,angle,origin)
    if "--parked" in args:
        from east_cars import place
        from east_parking import vehicles, BAYS, DISPLAY
        cars = collection("06 · 停放车辆 · 可隐藏")
        lot = D.objects.new("East-Gate.Parked", None)
        cars.objects.link(lot)
        stats["parking_spaces"] = len(BAYS)
        stats["occupied"] = [i for i, *_ in DISPLAY]
        stats["parked"] = place(cars,lot,vehicles())
rig = collection("05 · 相机与日夜照明")


def camera(n, label, position, focus, lens, shift=0, ortho=0):
    name = "%02d " % n + label
    data = D.cameras.new(name)
    cam = D.objects.new(name, data)
    rig.objects.link(cam)
    cam.location = position
    cam.rotation_euler = (Vector(focus) - Vector(position)).to_track_quat("-Z", "Y").to_euler()
    data.lens = lens
    data.sensor_width = 36
    data.clip_start = 0.05
    data.clip_end = 480
    data.shift_y = shift
    data.passepartout_alpha = 1.0
    if ortho:
        data.type = "ORTHO"
        data.ortho_scale = ortho
    scene.timeline_markers.new(name, frame=n).camera = cam
    if n == 1:
        scene.camera = cam


if isE:
    camera(1, "校外 · 向内俯视", (-6.14, -14.47, 8.36), (12.08, -1.054, 3.21), 25.5)
    camera(2, "校内 · 临近出口", (-1.3, 24.8, 2.26), (4.2, 0.2, 2.26), 31, 0.072)
    camera(3, "弧窗 · 东南侧", (19.94, -13.95, 3.42), (10.26, -1.82, 1.99), 37)
    camera(4, "东门 · 鸟瞰", (-19.7, -29.9, 35.8), (5, 1.7, 1), 33)
    camera(5, "傍晚 · 雨棚下", (-1.8, -14.65, 4.17), (9.11, -0.88, 1.83), 35)
    camera(6, "校内 · 出口花列", (-1.3,24.8,2.26),(4.2,0.2,2.26),31)
    camera(7, "人行出口", (5.85,4.9,1.64),(6.16,-.5,1.05),30)
    camera(8, "非机动车", (5.15,-10.5,1.82),(10.65,-5.68,1.28),27)
    camera(9, "林下车位", (-23.95,16.35,1.51),(-30.2,23.85,.99),41)
    camera(10, "停车场", (-1,1.5,38),(-28.6,14.0,0),21)
    camera(11, "门前路口", (-26,44,20),(1,10,2),28)
else:
    camera(1, "西门 · 正面", (3.71, -22.1, 2.05), (2.05, 0.21, 2.05), 31, 0.094)
    camera(2, "树池 · 题字与景墙", (4.95, -7.91, 1.79), (10.79, 0.92, 1.56), 37)
    camera(3, "西门 · 校名柱", (-1.75, -11.25, 2.61), (-6.43, 0.17, 2.85), 33, 0.04)
    camera(4, "入校 · 鸟瞰", (-8.41, -28.5, 20.8), (3.08, 4.20, 2.36), 37)
    camera(5, "蓝调 · 西门广场", (3.2, -22.1, 2.21), (2.46, 0.57, 2.21), 30, 0.083)
    camera(6, "灯影 · 稻穗纹样", (6.42, 17.50, 0.98), (8.05, 19.52, 0.54), 36)
    camera(7, "灯影 · 古榕与红砖", (4.54, -9.1, 1.71), (10.93, 1.91, 2.14), 40)
scene.frame_start = 1
scene.frame_end = 11 if isE else 7
scene.render.fps = 1


def animate(obj, attr, a, d):
    keys = [(1,a), (4,a), (5,d)]
    if isE:
        keys.append((6,a))
    keys.append((scene.frame_end, a if isE else d))
    for fr,v in keys:
        setattr(obj, attr, v)
        obj.keyframe_insert(data_path=attr, frame=fr)


def light(name, typ, loc, tgt, power, tint, size=0.45, day=0, height=0):
    data = D.lights.new(name, typ)
    ob = D.objects.new(name, data)
    rig.objects.link(ob)
    ob.location = loc
    data.color = tint
    if tgt:
        ob.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    if typ == "AREA":
        data.size = size
        if height:
            data.shape = "RECTANGLE"
            data.size_y = height
    if typ == "POINT":
        data.shadow_soft_size = size
    if typ == "SUN":
        data.angle = radians(3.5)
    animate(data, "energy", day, power)
    return ob


light("日光", "SUN", (-16, -20, 28), (2, 1, 0), 0.073, (1, 0.854, 0.686), day=3.65)
for name, m in mats.items():
    if name.startswith("glow_"):
        bs = m.node_tree.nodes.get("Principled BSDF")
        animate(
            bs.inputs["Emission Strength"],
            "default_value",
            0.018 if "rice" in name or "slit" in name else 0.22,
            6.8 if "rice" in name else 1.3 if "slit" in name else 0.58 if "office" in name else 3.25,
        )
warm = (1, 0.59, 0.28)
if isE:
    for xx, yy in [(6.35, -0.28), (10.24, -5.87)]:
        light("棚灯", "AREA", (xx, yy, 2.36), (xx, yy, 0.1), 63, (1, 0.765, 0.50), 1.5)
    for xx, yy in [(-6.91,8.61),(-6.94,24.2),(5.19,18.85)]:
        light("路灯", "AREA", (xx, yy, 6.87), (xx + 1, yy + 1, 0), 425, (1, 0.75, 0.46), 2.5)
    for xx in (9.22, 11.30):
        for yy in (-1.37, 1.75):
            light(
                "值班室格栅灯",
                "AREA",
                (xx, yy, 3.054),
                (xx, yy, 0.53),
                34,
                (1, 0.848, 0.64),
                1.14,
                day=11,
                height=0.39,
            )
    light("窗前", "AREA", (10, -6.4, 3.12), (10, -1.31, 1.3), 88, warm, 3.9)
else:
    light("柱脚灯", "AREA", (-6.6, -1.63, 0.95), (-6.6, -0.55, 3.8), 16, warm, 1.02)
    light(
        "门牌补光",
        "AREA",
        (-7.35, -3.41, 4.76),
        (-6.6, -0.58, 4.2),
        62,
        (1, 0.78, 0.48),
        2.85,
        height=4.8,
    )
    light("栅栏与树冠", "AREA", (-4.0, 6.2, 3.1), (4.0, 8.0, 6.1), 180, (1, 0.73, 0.44), 4.25)
    light("标识灯", "AREA", (8.97, -0.58, 1.82), (8.97, 0.9, 0.88), 48, warm, 2.1)
    light("榕树投灯", "AREA", (12.18, -1.06, 1.06), (11.4, 1, 4.6), 130, (1, 0.875, 0.721), 1.45)
    light("榕树投灯", "AREA", (7.57, -1.06, 1.08), (8.31, 1, 4.1), 61, (1, 0.821, 0.645), 1.38)
    light("外侧路灯", "AREA", (5.04, -3.784, 5.84), (7.51, -0.88, 0), 312, (1.0, 0.884, 0.682), 1.93)
    light(
        "树池天光反射",
        "AREA",
        (9.8, -4.1, 3.6),
        (10.0, 1.54, 2.04),
        0,
        (1, 0.922, 0.818),
        6.75,
        day=425,
        height=3.11,
    )
    light("竹丛照明", "AREA", (-9.49, -1.27, 1.07), (-9.31, 0.58, 2.11), 41, (1, 0.76, 0.49), 1.66)
    for xx in [8.4, 11.45, 14.4, 17.7]:
        light(
            "景墙地灯",
            "AREA",
            (xx, 3.06, 0.31),
            (xx, 3.72, 2.82),
            46,
            (1, 0.57, 0.248),
            1.39,
            height=0.14,
        )
    for xx, yy in [(4, 5.7), (-3.7, 5.7), (3.8, 19.8), (-4, 19.8), (4, 34)]:
        light("道路照明", "AREA", (xx, yy, 7.1), (xx, yy, 0.01), 440, (1, 0.781, 0.53), 2.3)
    for i in range(4):
        y = 5.98 + 3.18 * i
        light(
            "稻穗洗墙",
            "AREA",
            (8.033, y, 0.56),
            (6.7, y, -0.02),
            6.25,
            (1, 0.42, 0.14),
            0.44,
            height=1.85,
        )
world = scene.world = D.worlds.new("亚热带 · 午后与蓝调")
if not world.node_tree:
    world.use_nodes = True
tree = world.node_tree
N = tree.nodes
L = tree.links
N.clear()


def node(t, x, y):
    n = N.new(t)
    n.location = x, y
    return n


env = node("ShaderNodeBackground", -315, 145)
animate(env.inputs[0], "default_value", (0.695, 0.86, 1.0, 1), (0.295, 0.426, 0.89, 1))
animate(env.inputs[1], "default_value", 0.78, 0.305)
sky = node("ShaderNodeBackground", -315, -110)
tc = node("ShaderNodeTexCoord", -1240, -164)
sep = node("ShaderNodeSeparateXYZ", -1040, -164)
L.new(tc.outputs["Generated"], sep.inputs[0])
mult = node("ShaderNodeMath", -840, -164)
mult.operation = "MULTIPLY"
mult.inputs[1].default_value = 2.4
L.new(sep.outputs[2], mult.inputs[0])
ramp = node("ShaderNodeValToRGB", -633, -130)
ramp.color_ramp.elements[0].color = (0.94, 1.25, 1.66, 1)
ramp.color_ramp.elements[1].color = (0.105, 0.385, 0.855, 1)
L.new(mult.outputs[0], ramp.inputs[0])
# High-altitude, patchy haze, keyed with the existing twilight exposure.
cloud = node("ShaderNodeTexNoise", -1000, -440)
L.new(tc.outputs["Generated"], cloud.inputs["Vector"])
cloud.inputs["Scale"].default_value = 5.3
cloud.inputs["Detail"].default_value = 5.0
cloud.inputs["Roughness"].default_value = 0.66
haze = node("ShaderNodeValToRGB", -708, -407)
haze.color_ramp.elements[0].position = 0.47
haze.color_ramp.elements[1].position = 0.68
haze.color_ramp.elements[1].color = (0.73, 0.73, 0.73, 1)
L.new(cloud.outputs["Fac"], haze.inputs[0])
sky_mix = node("ShaderNodeMixRGB", -492, -220)
sky_mix.inputs[2].default_value = (1.67, 1.71, 1.89, 1.0)
L.new(haze.outputs[0], sky_mix.inputs[0])
L.new(ramp.outputs[0], sky_mix.inputs[1])
L.new(sky_mix.outputs[0], sky.inputs[0])
animate(sky.inputs[1], "default_value", 1.0, 0.107)
mix = node("ShaderNodeMixShader", 0, 32)
ray = node("ShaderNodeLightPath", -315, 560)
L.new(ray.outputs["Is Camera Ray"], mix.inputs[0])
L.new(env.outputs[0], mix.inputs[1])
L.new(sky.outputs[0], mix.inputs[2])
L.new(mix.outputs[0], node("ShaderNodeOutputWorld", 246, 40).inputs["Surface"])
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 96
scene.cycles.max_bounces = 5
scene.cycles.diffuse_bounces = 3
scene.cycles.use_denoising = True
scene.cycles.denoiser = "OPENIMAGEDENOISE"
scene.cycles.denoising_use_gpu = False
scene.render.resolution_x = 2560
scene.render.resolution_y = 1600
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGB"
scene.render.filepath = "//renders/" + key + "_"
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"
scene.view_settings.exposure = 0.37
scene.frame_set(1)
b.context.preferences.filepaths.save_version = 0
for screen in D.screens:
    for area in screen.areas:
        if area.type != "VIEW_3D":
            continue
        space = area.spaces.active
        space.clip_end = 700
        space.overlay.show_overlays = False
        space.shading.color_type = "MATERIAL"
        space.shading.light = "STUDIO"
        space.shading.show_cavity = True
        space.region_3d.view_perspective = "CAMERA"
        space.region_3d.view_camera_zoom = 9
        space.region_3d.view_location = (7, 0, 2)
        space.region_3d.view_distance = 24
b.context.view_layer.update()
if (ROOT / "README.md").exists():
    D.texts.new("说明与来源.md").write((ROOT / "README.md").read_text(encoding="utf8"))
stats["mesh_objects"] = sum(o.type == "MESH" for o in scene.objects)
stats["unique_meshes"] = len(D.meshes)
stats["linked_triangles"] = sum(len(o.data.loop_triangles) for o in scene.objects if o.type == "MESH")
core_parts = set(subject.children_recursive)
stats["core_triangles"] = sum(
    len(o.data.loop_triangles) for o in scene.objects if o.type == "MESH" and o in core_parts
)
s = json.dumps(stats, ensure_ascii=False, indent=2)
D.texts.new("生成记录.json").write(s)
(out / (key + ".json")).write_text(s, encoding="utf8")
b.ops.wm.save_as_mainfile(filepath=str(target), compress=True)
if "--glb" in args:
    flat = {
        k: (
            v
            if k.startswith("Foliage_") or k == "e_plaza"
            else materials.material(k, custom, simple=True)
        )
        for k, v in mats.items()
    }
    for me in D.meshes:
        for idx, ma in enumerate(me.materials):
            if ma.name in flat:
                me.materials[idx] = flat[ma.name]
    options = dict(
        export_format="GLB",
        export_cameras=False,
        export_lights=False,
        export_apply=False,
        export_animations=False,
        export_yup=True,
    )
    if isE:
        options["export_extras"] = True
    b.ops.export_scene.gltf(filepath=str(out / (key + ".glb")), **options)
    selected = {subject, *subject.children_recursive}
    for ob in scene.objects:
        ob.select_set(ob in selected)
    b.context.view_layer.update()
    b.ops.export_scene.gltf(filepath=str(out / (key + "-Core.glb")), use_selection=True, **options)
print("GATE BUILD OK", key, stats["mesh_objects"], stats["linked_triangles"], flush=True)
