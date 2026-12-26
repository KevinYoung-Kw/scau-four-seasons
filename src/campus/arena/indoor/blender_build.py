# SPDX-License-Identifier: GPL-3.0-only
"""Blender background script. Keep all generated files outside the source tree."""
from collections import defaultdict
from math import cos, pi, sin, radians
from pathlib import Path
import argparse
import sys

import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix, Euler

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent)]
import gym
from model import build, summary
from circulation import EAST


def args():
    p = argparse.ArgumentParser()
    p.add_argument("--output", type=Path)
    p.add_argument("--campus", action="store_true")
    p.add_argument("--before", action="store_true")
    p.add_argument("--images", type=Path)
    p.add_argument("--shots", default="main.1,main.2,pool.1,entry")
    p.add_argument("--width", type=int, default=1280)
    p.add_argument("--samples", type=int, default=16)
    p.add_argument("--font", type=Path)
    return p.parse_args(sys.argv[sys.argv.index("--")+1:])


def collection(name, parent):
    c = bpy.data.collections.new(name)
    parent.children.link(c)
    return c


def srgb(col):
    def comp(x):
        v = int(col[x:x+2], 16)/255
        return v/12.92 if v <= .04045 else ((v+.055)/1.055)**2.4
    return (*[comp(i) for i in (0, 2, 4)], 1)


def material(name, desc):
    rgb = srgb(desc[0])
    kind = desc[1]
    m = bpy.data.materials.new("WS / "+name)
    m.diffuse_color = rgb
    m.use_nodes = True
    nodes = m.node_tree.nodes
    link = m.node_tree.links.new
    bs = nodes.get("Principled BSDF")
    bs.inputs["Base Color"].default_value = rgb
    bs.inputs["Roughness"].default_value = {
        "tile": .42, "wood": .35, "paint": .396, "glass": .31, "metal": .308,
        "plastic": .412, "water": .158}.get(kind, .69)
    bs.inputs["Metallic"].default_value = .66 if kind == "metal" else .048
    if len(desc)>2:
        bs.inputs["Emission Color"].default_value = rgb
        bs.inputs["Emission Strength"].default_value = desc[2]*(2 if kind=="light" else 1)
    if name == "board":
        bs.inputs["Transmission Weight"].default_value = .74
        bs.inputs["IOR"].default_value = 1.44
    if kind in ("tile", "wood", "water"):
        tex = nodes.new("ShaderNodeTexCoord")
        tex.location = (-1090, 0)
        vec = tex.outputs["Object"]
        bump = nodes.new("ShaderNodeBump")
        bump.location = (-205, -312)
        link(bump.outputs[0], bs.inputs["Normal"])
        if kind == "water":
            bs.inputs["Transmission Weight"].default_value = .71
            bs.inputs["IOR"].default_value = 1.333
            tex2 = nodes.new("ShaderNodeTexNoise")
            tex2.location = (-704, -105)
            tex2.inputs["Scale"].default_value = 3.74
            tex2.inputs["Detail"].default_value = 3
            tex2.inputs["Roughness"].default_value = .48
            link(vec, tex2.inputs[0])
            link(tex2.outputs[0], bump.inputs["Height"])
            bump.inputs["Strength"].default_value = .28
            bump.inputs["Distance"].default_value = .063
        else:
            bt = nodes.new("ShaderNodeTexBrick")
            bt.location = (-732, 40)
            link(vec, bt.inputs[0])
            wood = kind=="wood"
            bt.inputs["Color1"].default_value = [min(v*1.16,1) for v in rgb]
            bt.inputs["Color2"].default_value = [v*.815 for v in rgb[:3]]+[1]
            bt.inputs["Mortar"].default_value = [v*.62 for v in rgb[:3]]+[1]
            bt.inputs["Scale"].default_value = 1
            bt.inputs["Mortar Size"].default_value = .0012 if wood else .0025
            bt.inputs["Mortar Smooth"].default_value = .001
            bt.inputs["Brick Width"].default_value = 1.37 if wood else .45
            bt.inputs["Row Height"].default_value = .099 if wood else .45
            bt.offset = .54 if wood else 0
            link(bt.outputs[1], bump.inputs["Height"])
            bump.inputs["Strength"].default_value = .118
            bump.inputs["Distance"].default_value = .003
            bump.invert = True
            link(bt.outputs[0], bs.inputs["Base Color"])
            if wood:
                scale = nodes.new("ShaderNodeVectorMath")
                scale.operation = "MULTIPLY"
                scale.location = (-869, -433)
                scale.inputs[1].default_value = (.69, 18, 9)
                link(vec, scale.inputs[0])
                grain = nodes.new("ShaderNodeTexNoise")
                grain.location = (-623, -408)
                grain.inputs["Scale"].default_value = 2.93
                link(scale.outputs[0], grain.inputs["Vector"])
                mix = nodes.new("ShaderNodeMixRGB")
                mix.blend_type = "MULTIPLY"
                mix.inputs[0].default_value = .222
                mix.location = (-376, 62)
                link(bt.outputs[0], mix.inputs[1])
                link(grain.outputs[0], mix.inputs[2])
                link(mix.outputs[0], bs.inputs["Base Color"])
    return m


class Mesh:
    def __init__(self):
        self.vertices, self.faces, self.slots, self.ids, self.smooth = [], [], {}, [], []

    def face(self, vertices, mat):
        j = len(self.vertices)
        self.vertices.extend(vertices)
        self.faces.append(tuple(range(j, j+len(vertices))))
        self.ids.append(self.slots.setdefault(mat, len(self.slots)))

    def solid(self, bottom, top, mat, smooth=False):
        j, n = len(self.vertices), len(bottom)
        self.vertices.extend(bottom)
        self.vertices.extend(top)
        self.faces.extend([tuple(reversed(range(j, j+n))), tuple(range(j+n, j+2*n))])
        for k in range(n):
            if smooth:
                self.smooth.append(len(self.faces))
            a, b = j+k, j+(k+1)%n
            self.faces.append((a, b, b+n, a+n))
        self.ids.extend([self.slots.setdefault(mat, len(self.slots))]*(n+2))

    def part(self, record):
        kind, mat, *a = record
        if kind == "b":
            x, y, z, w, d, h, angle = a
            u, v = cos(angle), sin(angle)
            ring = [(x+u*i-v*j, y+v*i+u*j) for i, j in
                    ((-w/2, -d/2), (w/2, -d/2), (w/2, d/2), (-w/2, d/2))]
            self.solid([(i, j, z-h/2) for i, j in ring], [(i, j, z+h/2) for i, j in ring], mat)
        elif kind == "r":
            p, q, r = Vector(a[:3]), Vector(a[3:6]), a[6]
            t = (q-p).normalized()
            u = t.orthogonal().normalized()
            v = t.cross(u)
            n = 16 if r > .051 else 8
            rim = [r*(u*cos(i*2*pi/n)+v*sin(i*2*pi/n)) for i in range(n)]
            self.solid([p+x for x in rim], [q+x for x in rim], mat, True)
        elif kind == "f":
            self.face(a[0], mat)
        else:
            raise ValueError(record)

    def data(self, name):
        data = bpy.data.meshes.new(name)
        data.from_pydata(self.vertices, [], self.faces)
        for key in self.slots:
            data.materials.append(mats[key])
        data.polygons.foreach_set("material_index", np.asarray(self.ids, dtype="i"))
        if self.smooth:
            flags = np.zeros(len(self.faces), dtype=bool)
            flags[self.smooth] = True
            data.polygons.foreach_set("use_smooth", flags)
        data.update()
        return data


def put(name, data, group, transform):
    ob = bpy.data.objects.new(name, data)
    group.objects.link(ob)
    ob.matrix_world = transform
    return ob


def transform(x, y, z, a=0):
    return Matrix.Translation((x, y, z)) @ Matrix.Rotation(a, 4, "Z")


def sign(rec, group, frame):
    _, mat, text, x, y, z, w, h, a = rec
    key = (mat, text, w, h)
    if key not in words:
        curve = bpy.data.curves.new("字 / "+text, "FONT")
        curve.body = text
        curve.align_x, curve.align_y = "CENTER", "CENTER"
        curve.font = font
        curve.resolution_u = 3
        curve.extrude = .001
        holder = bpy.data.objects.new("字形", curve)
        scene.collection.objects.link(holder)
        deps = bpy.context.evaluated_depsgraph_get()
        src = holder.evaluated_get(deps)
        mesh = bpy.data.meshes.new_from_object(src, depsgraph=deps)
        factor = min(w/max(.001, holder.dimensions.x), h/max(.001, holder.dimensions.y))
        mesh.transform(Matrix.Diagonal(Vector((factor, factor, 1, 1))))
        mesh.materials.append(mats[mat])
        words[key] = mesh
        bpy.data.objects.remove(holder, do_unlink=True)
        bpy.data.curves.remove(curve)
    return put("字 / "+text, words[key], group, frame @ transform(x, y, z, a) @ Matrix.Rotation(pi/2, 4, "X"))


def generate(group, name, records, frame):
    mesh = Mesh()
    instances = defaultdict(list)
    for part in records:
        if part[0] == "@":
            _, _, key, x, y, z, a = part
            instances[(key, a)].append((x, y, z))
        elif part[0] == "t":
            sign(part, group, frame)
        else:
            mesh.part(part)
    if mesh.vertices:
        put(name, mesh.data(name), group, frame)
    for (key, angle), coords in instances.items():
        if key not in prototypes:
            sub = bpy.data.collections.new("预制 / "+key)
            prototypes[key] = sub
            generate(sub, key, model["library"][key], Matrix.Identity(4))
        if len(coords) < 4:
            for point in coords:
                inst = put(key, None, group, frame @ transform(*point, angle))
                inst.instance_type = "COLLECTION"
                inst.instance_collection = prototypes[key]
                inst.empty_display_size = .24
            continue
        # All points in the same batch share a transform and reference a single collection.
        carrier = bpy.data.meshes.new("点位 / "+key)
        carrier.from_pydata(coords, [], [])
        carrier.update()
        ob = put("阵列 / "+key, carrier, group, frame)
        ob["instances"] = len(coords)
        mod = ob.modifiers.new("共享构件", "NODES")
        gn = bpy.data.node_groups.new("WS / "+key, "GeometryNodeTree")
        gn.interface.new_socket(name="Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
        gn.interface.new_socket(name="Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
        mod.node_group = gn
        nodes = gn.nodes
        n_in = nodes.new("NodeGroupInput")
        info = nodes.new("GeometryNodeCollectionInfo")
        info.inputs["Collection"].default_value = prototypes[key]
        n_inst = nodes.new("GeometryNodeInstanceOnPoints")
        n_inst.inputs["Rotation"].default_value = Euler((0, 0, angle))
        n_out = nodes.new("NodeGroupOutput")
        n_in.location = (-450, 120)
        info.location = (-450, -54)
        n_inst.location = (-105, 76)
        n_out.location = (172, 64)
        gn.links.new(n_in.outputs[0], n_inst.inputs["Points"])
        gn.links.new(info.outputs[0], n_inst.inputs["Instance"])
        gn.links.new(n_inst.outputs[0], n_out.inputs[0])


def empty_shell():
    # Remove only the two overview filler prisms. Check the generator signature first.
    for tag, footprint in (("主馆 · 竞赛", gym.MAIN), ("西馆 · 游泳", gym.POOL), ("东馆 · 训练", gym.EAST)):
        ob = bpy.data.objects[tag+" / 内墙、通透首层"]
        me = ob.data
        n = len(footprint)
        top = [me.polygons[j].vertices[:] for j in (0, 1, n+2, n+3)]
        assert all(set(ids)==set(range(k*n, (k+1)*n)) for k, ids in enumerate(top)), tag
        mesh = bmesh.new()
        mesh.from_mesh(me)
        # The old far-view glazing was recessed by 1.6 m. Pull only the glass
        # strips and their mullions outwards, keeping colonnades and setbacks.
        mesh.verts.ensure_lookup_table()
        shift = lifts[{"主": "MAIN", "东": "EAST", "西": "POOL"}[tag[0]]]
        M = ob.matrix_world
        for v in mesh.verts[6*n:]:
            w = M @ v.co
            if w.z-shift > 7.2:
                continue
            if tag[0]=="主" and 211.48 < w.x < 212.2 and -579 < w.y < -504:
                v.co.x += 1.51
            if tag[0]=="主" and 212.27 < w.x < 213.17 and -578 < w.y < -509.3:
                v.co.x += .88
            if tag[0]=="东" and 223.77 < w.x < 224.3 and -546 < w.y < -510:
                v.co.x -= 1.12
            if tag[0]=="东" and w.y > -507.22 and w.y < -505.77 and 239<w.x<288:
                v.co.y += .512
            if tag[0]=="东" and -545.64 < w.y < -544.32 and 237 < w.x < 293:
                v.co.y -= .92
            if tag[0]=="西" and -554.13 < w.y < -552.92:
                v.co.y -= 1.07
            if tag[0]=="西" and -542 < w.y < -531 and -50<w.x<-42:
                v.co.x -= .88
            if tag[0]=="主" and -505.1<w.y<-504.35 and 131<w.x<194.5:
                v.co.y += .97
        bmesh.ops.delete(mesh, geom=mesh.verts[:4*n], context="VERTS")
        mesh.to_mesh(me)
        mesh.free()
        me.update()
        ob["interior"] = "已移除概览填充体与中间封板，屋面、窗框、外墙保留"
    # The annex has an entrance slab and car-park parapet at Y=-544.2.
    # Restrict the edit to their two north edges, outside the tennis hall.
    annex = bpy.data.objects["东馆 / 辅房、连廊及台阶"]
    for v in annex.data.vertices:
        w = annex.matrix_world@v.co
        if 212.68<w.x<268 and -545.22<w.y<-544.16 and w.z-lifts["EAST"]<6.65:
            v.co.y -= 1.36
        if 211.7<w.x<213.35 and -570.4<w.y<-523.1:
            v.co.x += 1.49
        if 224.25<w.x<224.84 and -544.45<w.y<-523:
            v.co.x -= 1.35
    annex.data.update()


def lower_ground():
    # A small local excavation below B1, in the newly saved copy only.
    ob = bpy.data.objects["五山地貌 · DSM 滤波与场坪修正"]
    coords = np.empty(len(ob.data.vertices)*3, dtype="f")
    ob.data.vertices.foreach_get("co", coords)
    points = coords.reshape(-1, 3)
    assert np.allclose(np.asarray(ob.matrix_world), np.eye(4), atol=1e-4)
    x, y, z = points.T
    count = 0
    for key, depth in [("pool", -2.6), ("short", -2.2), ("net", -.61), ("cafe", -.59)]:
        room = model["rooms"][key]
        a, b, w, angle = room["origin"]
        u, v = (x-a, y-b) if not angle else (y-b, a-x)
        xmin, ymin, xmax, ymax = room["walk"]
        inside = (u>=xmin-2.75)&(u<=xmax+2.75)&(v>=ymin-2.75)&(v<=ymax+2.75)
        z[inside] = np.minimum(z[inside], w+lifts[room["wing"]]+depth)
        count += int(inside.sum())
    ob.data.vertices.foreach_set("co", coords)
    ob.data.update()
    print("B1 excavation", count, flush=True)


def area(group, frame, pos, length, width, watts, color):
    data = bpy.data.lights.new("漫射天光", "AREA")
    data.energy = watts*.183
    data.color = color
    data.shape = "RECTANGLE"
    data.size, data.size_y = length, width
    put("漫射天光", data, group, frame @ transform(*pos))


def lighting(group, key, frame):
    if key=="skate":
        return
    if key=="cafe":
        for y in (-5.6,0,5.6):
            area(group,frame,(-.44,y,3.61),4.1,5.1,1130,(1,.936,.813))
    elif key=="main":
        for x in (-29, -10, 10, 29):
            for y in (-21, 0, 21):
                area(group, frame, (x, y, 15.86), 15, 11, 5700 if y else 9240, (1, .943, .875))
        for y in (-11, 11):
            area(group, frame, (35, y, 12.27), 4, 7, 2080, (1, .79, .554))
    elif key=="pool":
        for i in range(6):
            area(group, frame, (-23+i*8.49, 0, 8.07+i*.67), 3.3, 29, 5980, (.812, .963, 1))
    elif key=="short":
        for i in (-1, 1):
            area(group, frame, (7*i, 0, 7.31), 10, 12, 5480, (.824, .97, 1))
    elif key=="lobby":
        for i in range(-2, 3):
            area(group, frame, (10*i, 3.19, 5.79), 8.75, 4.94, 3910, (1, .96, .911))
        for i in (-1, 0, 1):
            area(group, frame, (8*i, -4.18, 3.78), 6.7, 1.32, 880, (1, .922, .815))
    else:
        tennis = key in ("net","upper")
        top = {"net":8.72, "upper":11.36, "hoops":8.97, "bird":7.91, "table":4.6,
               "gym":4.852, "class":3.713}[key]
        for x in ((-10, 10) if tennis else (0,)):
            for y in ((-10, 10) if tennis else (-7, 7) if key in ("table","gym","class") else (-24, -8, 8, 24)):
                area(group, frame, (x, y, top), 11, 12, 8770 if tennis else 5100, (1, .969, .921))


def camera(key, label, frame, view, lens=21.8):
    obj = bpy.data.cameras.new(label)
    obj.lens, obj.clip_start, obj.clip_end = lens, .062, 8000
    p, t = map(Vector, view)
    cam = put("场馆 / "+label, obj, cameras, frame @
              Matrix.Translation(p) @ (t-p).to_track_quat("-Z", "Y").to_matrix().to_4x4())
    cams[key] = cam
    cam.data.dof.use_dof = False
    return cam


def setup_scene():
    scene.unit_settings.system = "METRIC"
    scene.render.engine = "CYCLES"
    scene.cycles.samples = opts.samples
    scene.cycles.max_bounces = 5
    scene.cycles.use_denoising = True
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for gpu in ("OPTIX", "CUDA", "METAL", "HIP"):
        try:
            prefs.compute_device_type = gpu
            prefs.refresh_devices()
            if not any(d.type == gpu for d in prefs.devices):
                continue
            for device in prefs.devices:
                device.use = device.type == gpu
            scene.cycles.device = "GPU"
            print("Render device", gpu, flush=True)
            break
        except (TypeError, RuntimeError):
            pass
    scene.render.resolution_x = opts.width
    scene.render.resolution_y = round(opts.width*9/16)
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = False
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.view_settings.exposure = .24
    scene.world = bpy.data.worlds.new("五山 / 晴空")
    scene.world.use_nodes = True
    back = scene.world.node_tree.nodes.get("Background")
    back.inputs[0].default_value = (.56, .727, .963, 1)
    back.inputs[1].default_value = .47
    sun = bpy.data.lights.new("午后", "SUN")
    sun.energy, sun.angle = 3.56, .178
    sun.color = (1, .9, .762)
    source = put("午后", sun, scene.collection, Matrix.Identity(4))
    source.rotation_euler = (.46, -.61, -.31)


opts = args()
model = build()
print(summary(model), flush=True)
lifts = {"MAIN": 0, "POOL": 0, "EAST": EAST, "PLAZA":0}
if opts.campus:
    assert "00 · R74 五山地形巡看" in bpy.data.scenes
    lifts.update(MAIN=6.23, POOL=6.23, EAST=8.32, PLAZA=6.23)
    base = bpy.data.scenes["00 · R74 五山地形巡看"]
    shell = bpy.data.objects["主馆 · 竞赛 / 内墙、通透首层"].users_collection[0]
    parent = next(c for c in bpy.data.collections if shell.name in c.children)
    scene = bpy.data.scenes.new("00 · 五山综合体育馆内景")
    scene.collection.children.link(parent)
    bpy.context.window.scene = scene
else:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.name = "五山综合体育馆"
    parent = gym.build(scene.collection)
    for ob in bpy.data.collections["03 东 · 训练馆"].objects:
        if ob.parent is None:
            ob.location.z += EAST
bpy.context.view_layer.update()  # gym.build centres its local meshes before assigning location
if not opts.before:
    empty_shell()
    if opts.campus:
        lower_ground()
setup_scene()
inside = collection("06 · 可进入空间", parent)
cameras = collection("07 · 场馆机位", scene.collection)
mats = {k:material(k, v) for k, v in model["palette"].items()}
prototypes, words, cams = {}, {}, {}
fonts = [opts.font, Path("C:/Windows/Fonts/SourceHanSansSC-Bold-2.otf"),
         Path("C:/Windows/Fonts/NotoSansSC-VF.ttf"), Path("/System/Library/Fonts/PingFang.ttc"),
         Path("/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc")]
font_path = next((f for f in fonts if f and f.is_file()), None)
if not font_path:
    raise SystemExit("请通过 --font 指定中文字体")
font = bpy.data.fonts.load(str(font_path))
for idx, (key, room) in enumerate(model["rooms"].items()):
    print("Space", key, flush=True)
    x, y, z, ang = room["origin"]
    frame = transform(x, y, z+lifts[room["wing"]], radians(ang))
    group = collection(f'{idx+1:02} · {room["level"]} {room["name"]}', inside)
    group["依据与限制"] = room["note"]
    lighting(group, key, frame)
    for i, view in enumerate(room["views"]):
        camera(key+"."+str(i+1), room["name"]+" "+str(i+1), frame, view, 20.1 if not i else 22)
    if opts.before:
        continue
    for layer, recs in room["layers"].items():
        sub = collection(key+" / "+layer, group)
        if layer in ("volleyball", "teaching") or (
                "variants" in room and layer not in ("building","access",room["variants"][room["sports"][0]])):
            sub.hide_viewport = sub.hide_render = True
        generate(sub, room["name"]+" / "+layer, recs, frame)
passages = transform(0,0,lifts["MAIN"])
if not opts.before:
    circulation = collection("14 · 步行连廊与楼梯", inside)
    circulation["依据与限制"] = "按场馆方位和标高连接的游戏路线，门位、导视和楼梯均为推定。"
    for label, records in model["route"]["geometry"].items():
        generate(collection(label, circulation), label, records, passages)
    for deck in model["route"]["decks"]:
        if deck["outdoor"]:
            continue
        for x,y,u,v in deck["rects"]:
            if min(u-x,v-y)<1:
                continue
            area(circulation,passages,((x+u)/2,(y+v)/2,deck["z"]+2.99),
                 (u-x)*.76,(v-y)*.76,41*(u-x)*(v-y),(1,.954,.907))
bpy.data.fonts.remove(font)
camera("entry", "树伞广场", Matrix.Identity(4), [(36, -450, 45), (110, -526, 8)], 29)
camera("outside", "三馆及步行连廊", Matrix.Identity(4), [(231, -285, 163), (126, -538, 4)], 24)
camera("north", "北门出发", passages, [(146.5,-517.44,1.73),(146.5,-527,1.66)], 19)
camera("east", "东馆通道", passages, [(189,-506.45,1.73),(211,-506.45,1.79)], 20)
scene.camera = cams["main.1"]
for j, cam in enumerate(cams.values()):
    marker = scene.timeline_markers.new(cam.name, frame=j+1)
    marker.camera = cam
scene.frame_start, scene.frame_end = 1, len(cams)
scene.frame_set(1)
for screen in bpy.data.screens:
    if screen.name.startswith("Layout"):
        for area_ in screen.areas:
            if area_.type == "VIEW_3D":
                v = area_.spaces.active
                v.region_3d.view_perspective = "CAMERA"
                v.region_3d.view_camera_zoom = 13
                v.overlay.show_overlays = False
                v.shading.color_type = "MATERIAL"
                v.shading.light = "STUDIO"
                v.shading.show_cavity = True
                v.clip_end = 8000
scene["室内规范"] = "WS Indoor v1 / 米制 ENU。时间线逐帧切换机位。模型依据公开资料近似重建。"
scene["布场"] = "主馆 basketball 默认开启。volleyball 与 teaching 二选一，切换时关闭 basketball，教学模式另关 retractable、sideline。"
scene["校准"] = "7570 为容量校准，座次、座距及训练区装修为推定。"
scene["教学"] = "综合教学室只显示 tables、mats、floor、tatami、run 之一，保留 building。体能训练室的器材为示意。"
if not opts.before:
    for key,room in model["rooms"].items():
        for i in (1,2):
            cam=cams[key+"."+str(i)]
            cam["room"]=key
            cam["level"]=room["level"]
            cam["依据与限制"]=room["note"]
    intro = bpy.data.texts.new("00 · 体育馆导览及建模依据.txt")
    intro.use_fake_user = True
    intro.write("华南农业大学  /  综合体育馆\n\n"+scene["室内规范"]+"\n"+scene["校准"]+
                "\n"+scene["布场"]+"\n"+scene["教学"]+"\n\n")
    for i,room in enumerate(model["rooms"].values()):
        intro.write(f'{i*2+1:02}–{i*2+2:02}　{room["level"]} {room["name"]}\n{room["note"]}\n\n')
    intro.write("公开资料\nhttps://www.scau.edu.cn/2024/0704/c1300a379886/page.htm\n"
                "https://www.gooood.cn/en/south-china-agricultural-university-gym-by-scut.htm\n"
                "https://www.archiposition.com/items/9628ce9147\n"
                "© OpenStreetMap contributors · https://www.openstreetmap.org/copyright\n")
scene.render.filepath = "//renders/gym_"
bpy.context.view_layer.update()
if opts.output:
    assert not (opts.campus and opts.output.resolve()==Path(bpy.data.filepath).resolve())
    opts.output.parent.mkdir(exist_ok=True, parents=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(opts.output.resolve()), compress=True)
if opts.images:
    opts.images.mkdir(parents=True, exist_ok=True)
    scene.timeline_markers.clear()
    for key in opts.shots.split(","):
        scene.camera = cams[key]
        scene.render.filepath = str((opts.images/(key+".png")).resolve())
        bpy.ops.render.render(write_still=True)
print("WS_BUILD_OK", flush=True)
