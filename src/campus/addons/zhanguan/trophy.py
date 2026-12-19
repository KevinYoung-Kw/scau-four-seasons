# SPDX-License-Identifier: GPL-3.0-only
"""在启林 37 三只靠偶编辑版的副本中细化奖杯。"""

import argparse
import os
import sys
from math import cos, pi, sin, tau
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fonts import find_font  # noqa: E402

SAMPLE = 12
PATH = "部件路径"
DEFAULT_FONT = find_font("sans") or Path("simhei.ttf")


def cameras(scene):
    shots = [
        ("32 · 荣誉廊金杯", (3.65, 0.106, 1.29), (3.94, 1.503, 0.697), 24.5, 11),
        ("33 · 06 号金杯", (4.38, 0.39, 1.235), (4.345, 1.642, 0.926), 36, 3.5),
        ("34 · 杯盖与旋纹", (4.485, 1.035, 1.284), (4.345, 1.642, 1.078), 39, 5.6),
        ("35 · 前排与敞口杯", (4.178, 0.337, 1.013), (3.636, 1.323, 0.558), 43, 4.5),
        ("36 · 前排金杯", (4.006, .245, .83), (4.059, 1.315, .552), 36, 11),
    ]
    previous_end = scene.frame_end
    scene.frame_end = 31 + len(shots)
    group = scene.camera.users_collection[0]
    for frame, (title, pos, target, lens, stop) in enumerate(shots, 32):
        if frame <= previous_end:
            continue
        data = bpy.data.cameras.new(title)
        cam = bpy.data.objects.new(title, data)
        group.objects.link(cam)
        cam.location = pos
        look = Vector(target) - Vector(pos)
        cam.rotation_euler = look.to_track_quat("-Z", "Y").to_euler()
        data.lens, data.clip_start = lens, 0.01
        data.sensor_fit = "HORIZONTAL"
        data.dof.use_dof = True
        data.dof.aperture_fstop = stop
        data.dof.focus_distance = look.length - (.047 if frame == 36 else .055)
        scene.timeline_markers.new(title, frame=frame).camera = cam


def metal(label, color, roughness, brushed=False, metallic=1):
    mat = bpy.data.materials.new("金杯 · " + label)
    if not mat.node_tree:
        mat.use_nodes = True
    mat.diffuse_color = (*color, 1)
    mat.metallic, mat.roughness = metallic, roughness
    tree = mat.node_tree
    bsdf = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
    inputs = bsdf.inputs
    inputs["Base Color"].default_value = (*color, 1)
    inputs["Metallic"].default_value = metallic
    inputs["Roughness"].default_value = roughness
    if not brushed:
        return mat

    # 局部坐标以米计。细车纹叠加较宽的抛光差异，不把明暗画进底色。
    def node(name, x, y):
        n = tree.nodes.new("ShaderNode" + name)
        n.location = (x, y)
        return n

    coords = node("TexCoord", -1300, 300)
    scale = node("VectorMath", -1080, 300)
    scale.operation = "MULTIPLY"
    scale.inputs[1].default_value = (31, 31, 2260)
    noise = node("TexNoise", -855, 300)
    noise.inputs["Scale"].default_value = 1
    noise.inputs["Detail"].default_value = 2
    polish = node("TexNoise", -855, -125)
    polish.inputs["Scale"].default_value = 38
    polish.inputs["Detail"].default_value = 3
    mix = node("MixRGB", -615, 290)
    mix.inputs[0].default_value = .58
    spread = node("MapRange", -390, 300)
    spread.inputs["To Min"].default_value = roughness - .061
    spread.inputs["To Max"].default_value = roughness + .061
    tree.links.new(coords.outputs["Object"], scale.inputs[0])
    tree.links.new(scale.outputs[0], noise.inputs["Vector"])
    tree.links.new(coords.outputs["Object"], polish.inputs["Vector"])
    tree.links.new(noise.outputs["Fac"], mix.inputs[1])
    tree.links.new(polish.outputs["Fac"], mix.inputs[2])
    tree.links.new(mix.outputs[0], spread.inputs[0])
    tree.links.new(spread.outputs[0], inputs["Roughness"])
    tangent = node("Tangent", -380, -150)
    tangent.direction_type, tangent.axis = "RADIAL", "Z"
    tree.links.new(tangent.outputs[0], inputs["Tangent"])
    inputs["Anisotropic"].default_value = .30
    return mat


class Surface:
    """按环桥接，使用底座局部坐标，写回时保留原有子件和原点。"""

    def __init__(self, obj):
        self.obj = obj
        self.verts, self.faces, self.slots, self.indices = [], [], [], []

    def strip(self, rows, material, closed=True, loop=False):
        if material not in self.slots:
            self.slots.append(material)
        slot = self.slots.index(material)
        rings = []
        for row in rows:
            start = len(self.verts)
            self.verts.extend(row)
            rings.append(range(start, len(self.verts)))
        if loop:
            rings.append(rings[0])
        for prev, cur in zip(rings, rings[1:]):
            n = max(len(prev), len(cur))
            for j in range(n if closed else n - 1):
                k = (j + 1) % n
                bottom = (prev[j], prev[k]) if len(prev) > 1 else (prev[0],)
                top = (cur[k], cur[j]) if len(cur) > 1 else (cur[0],)
                self.faces.append(bottom + top)
                self.indices.append(slot)

    def turn(self, profile, mat, n=128, flute=None, transform=None, loop=False):
        # (高度, 半径) 从底面中心沿外壁走到内底。轴上点只生成一个顶点。
        def row(z, r, *extra):
            for j in range(n if r else 1):
                a = j * tau / n
                radius = r + (flute(*extra, a) if flute and extra else 0)
                point = (radius * cos(a), radius * sin(a), z)
                yield transform(*point) if transform else point

        self.strip((row(*p) for p in profile), mat, loop=loop)

    def finish(self):
        data = self.obj.data
        data.clear_geometry()
        data.materials.clear()
        for mat in self.slots:
            data.materials.append(mat)
        data.from_pydata([Vector(v) - self.obj.location for v in self.verts], [], self.faces)
        data.polygons.foreach_set("material_index", self.indices)
        data.polygons.foreach_set("use_smooth", [True] * len(self.faces))
        data.update()


def body(obj, q, r, gold, bright, satin, flutes):
    surface = Surface(obj)
    # 大曲面只留浅槽，避免把展柜和灯影切割成密集的镜面碎片。
    profile = [
        (0, 0), (0, .59), (.002, .639), (.006, .663), (.012, .666),
        (.017, .656), (.020, .627), (.022, .592), (.027, .586),
        (.032, .604), (.038, .604), (.042, .592), (.046, .54),
        (.052, .514), (.067, .48), (.092, .396), (.115, .304),
        (.14, .245), (.163, .205), (.2, .176), (.24, .166), (.278, .178),
        (.303, .209), (.31, .24), (.313, .286), (.32, .305),
        (.325, .304), (.331, .28), (.336, .267), (.345, .298),
        (.356, .337), (.370, .35), (.384, .337), (.396, .298), (.406, .258),
        (.416, .222), (.43, .205), (.449, .226), (.455, .279), (.464, .281),
        (.47, .263), (.48, .298), (.49, .41), (.50, .49), (.52, .582),
        (.54, .649), (.56, .698), (.58, .737), (.60, .77), (.63, .811),
        (.66, .843), (.69, .87), (.72, .89), (.747, .906), (.762, .914),
        (.77, .915), (.776, .906), (.779, .906), (.782, .944), (.79, .947),
        (.796, .933), (.803, .925), (.836, .929), (.89, .946), (.928, .961),
        (.938, .966), (.942, .98), (.947, .982), (.951, .968), (.958, .968),
        (.97, .982), (.979, 1.01), (.985, 1.025), (.993, 1.023), (.998, 1.008),
        (1, .989), (.998, .971), (.992, .955), (.982, .946), (.962, .94),
        (.925, .932), (.84, .895), (.78, .87), (.702, .825), (.65, .772),
        (.605, .697), (.56, .582), (.53, .447), (.515, .297), (.51, .15), (.51, 0),
    ]

    def relief(t, a):
        if .49 < t < .77:
            u = (t - .49) / .28
            return r * .017 * sin(pi * u) ** 1.5 * cos(flutes * a - 1.8 * u)
        if .05 < t < .14:
            return r * .009 * sin(pi * (t - .05) / .09) ** 1.5 * cos(16 * a)
        return 0

    # 仅外表面做旋纹。
    rim = profile.index((1, .989))
    wall = [(.072 + q * t, r * d, t) for t, d in profile[:rim]]
    wall.extend((.072 + q * t, r * d) for t, d in profile[rim:])
    surface.turn(wall, gold, n=192, flute=relief)
    collar = next((m for m in obj.data.materials if m.name.startswith("ruby")), satin)
    for t, radius, width, mat in (
        (.025, .60, .021, bright), (.135, .26, .024, bright), (.30, .221, .02, bright),
        (.37, .349, .033, collar), (.44, .223, .018, bright), (.49, .409, .021, bright),
        (.787, .945, .013, bright), (.95, .977, .012, bright),
    ):
        bead(surface, .072 + q * t, r * radius, r * width, mat)
    surface.finish()


def bead(surface, z, radius, width, mat):
    profile = [(z + width * sin(j * tau / 10), radius + width * cos(j * tau / 10)) for j in range(10)]
    surface.turn(profile, mat, loop=True)


def lid(obj, q, r, gold, bright):
    surface = Surface(obj)
    badge = next((m for m in obj.data.materials if m.name.startswith(("jade", "ruby"))), None)
    # 从杯沿起算。盖顶保留原圆徽或球钮两种做法。
    z = .072 + q
    dome = [
        (0, 0), (0, .97), (.001, 1.01), (.006, 1.036), (.012, 1.04),
        (.018, 1.026), (.022, .991), (.024, .93), (.026, .917),
        (.031, .924), (.037, .921), (.041, .888), (.043, .846),
        (.049, .83), (.056, .804), (.062, .75), (.066, .69),
        (.067, .622), (.07, .596), (.075, .59), (.081, .573),
        (.089, .51), (.096, .411), (.103, .30), (.115, .20),
        (.12, .155), (.128, .142), (.131, .16), (.137, .16),
        (.141, .128), (.148, .095), (.151, .09), (.151, 0),
    ]
    surface.turn([(z + q * t, r * rad) for t, rad in dome], gold, 192)
    for t, radius in [(.024, .924), (.044, .86), (.069, .618), (.133, .158)]:
        bead(surface, z + q * t, r * radius, r * .018, bright)
    if badge:
        def upright(x, y, height):
            return x, -height, z + q * .21 + y

        disc = [(-.081, 0), (-.081, .34), (-.071, .379), (-.048, .395), (.048, .395),
                (.071, .379), (.081, .354), (.081, .329), (.061, .304), (.061, 0)]
        surface.turn([(t * r, d * r) for t, d in disc], bright, 96, transform=upright)
        inset = [(.059, 0), (.059, .304), (.067, .301), (.077, .29), (.087, .23), (.092, 0)]
        surface.turn([(t * r, d * r) for t, d in inset], badge, 96, transform=upright)
    else:
        ball = [(z + q * .17 - .2 * r * cos(pi * j / 24),
                 .2 * r * sin(pi * j / 24) if 0 < j < 24 else 0) for j in range(25)]
        surface.turn(ball, bright, 80)
    surface.finish()


def handles(obj, ribbon, q, r, gold, bright, number):
    ears = Surface(obj)
    silk = Surface(ribbon) if ribbon else None
    # 双耳错开相邻奖杯的柄，半径与各自杯口成比例。
    yaw = .235 if number <= 8 else .085
    for sign in (-1, 1):
        u = sign * Vector((cos(yaw), sin(yaw), 0))
        v = sign * Vector((-sin(yaw), cos(yaw), 0))
        up = Vector((0, 0, 1))

        def point(d, t):
            return u * (d * r) + up * (.072 + q * t)

        # 三段连续贝塞尔曲线，截面从根部的扁叶过渡至圆润卷耳。
        knots = [
            (.721, .593, .064), (.972, .622, .06), (1.24, .739, .045), (1.29, .839, .05),
            (1.34, .939, .055), (1.27, .985, .095), (1.133, .974, .085),
            (.996, .963, .075), (1.10, .914, .046), (.924, .901, .05),
        ]
        path = []
        for k in (0, 3, 6):
            a, b, c, d = map(Vector, knots[k:k + 4])
            for j in range(16):
                t = j / 16
                dr, h, w = (1 - t)**3 * a + 3*t*(1 - t)**2 * b + 3*t*t*(1 - t) * c + t**3 * d
                path.append((point(dr, h), r * w))
        path.append((point(*knots[-1][:2]), r * knots[-1][2]))
        rows = [[path[0][0]]]
        for j, (p, w) in enumerate(path):
            tangent = (path[min(j+1, len(path)-1)][0] - path[max(j-1, 0)][0]).normalized()
            normal = v.cross(tangent)
            rows.append([p + normal * (w * cos(a * tau / 16)) + v * (r * .065 * sin(a * tau / 16))
                         for a in range(16)])
        rows.append([path[-1][0]])
        ears.strip(rows, gold)

        if silk:
            # 收口箍抱住卷耳，缎面由箍下展开，三色共用经向边线。
            anchor = path[17][0]
            clasp = [(-.09, 0), (-.09, .092), (-.076, .103), (-.059, .103),
                     (-.048, .094), (.049, .094), (.058, .103), (.075, .103),
                     (.09, .092), (.09, 0)]
            ears.turn([(a*r, b*r) for a, b in clasp], bright, 32,
                      transform=lambda x, y, z: anchor + Vector((x, y, z)))
            rows = []
            drape = v if number <= 8 else -sign * v
            for j in range(49):
                t = j / 48
                theta = sign * (.6 * sin(6*t + number) + .45 * sin(3*t)) * t
                width = u * cos(theta) + v * sin(theta)
                # 错台上高杯的绶带向自身收拢，避让相邻低杯的杯口。
                gather = .16 * sin(pi*t)**1.4 if number <= 8 else 0
                p = (anchor + drape * (r * (.08 + .12 * (1 - (1-t)**16) + .11 * sin(6*t)))
                     + u * (r * (.055 * sin(6*t) - .21*t - gather)) - up * (q * .59*t + r * .075))
                row = []
                for l in range(13):
                    f = (l - 6) / 6
                    row.append(p + width * (r * f * (.142 - .104 * (1-t)**19))
                               + drape * (.0016 * sin(t * pi) * sin((1.5*f + t)*pi))
                               + up * (r * t**8 * (.055 * f - .045 * abs(f))))
                rows.append(row)
            colors = list(ribbon.data.materials)
            start = len(silk.indices)
            silk.strip(rows, colors[0], closed=False)
            silk.slots = colors
            silk.indices[start:] = [j // 4 for _ in range(48) for j in range(12)]
    ears.finish()
    if silk:
        silk.finish()


def lighting(scene, receivers):
    group = bpy.data.collections.new("奖杯 · 反射灯")
    scene.objects["展橱侧光"].users_collection[0].children.link(group)
    target = bpy.data.collections.new("奖杯 · 受光部件")
    for obj in receivers:
        target.objects.link(obj)

    def area(name, pos, aim, power, width, height, color):
        data = bpy.data.lights.new(name, "AREA")
        data.shape = "ELLIPSE"
        data.size, data.size_y = width, height
        data.energy, data.color = power, color
        obj = bpy.data.objects.new(name, data)
        group.objects.link(obj)
        obj.location = pos
        obj.rotation_euler = (Vector(aim) - obj.location).to_track_quat("-Z", "Y").to_euler()
        obj.light_linking.receiver_collection = target

    area("金杯 · 左柔光", (3.01, .65, 1), (3.91, 1.44, .775), 11, .64, 1.85, (.93, .97, 1))
    area("金杯 · 右轮廓", (4.885, 1.124, 1.12), (3.91, 1.44, .775), 3.2, .24, 1.57, (1, .95, .84))
    area("金杯 · 顶沿", (4.07, 1.725, 1.7), (3.91, 1.44, .775), 3, 1.64, .37, (1, .96, .91))
    area("金杯 · 正面柔光", (3.92, .388, .71), (3.91, 1.44, .775), 1.24, 1.49, 1.54, (.95, .99, 1))
    front = [o for o in receivers if (o.parent or o).location.y < 1.5]
    if not front:
        return
    target = bpy.data.collections.new("奖杯 · 前排受光部件")
    for obj in front:
        target.objects.link(obj)
    area("金杯 · 前排低位反光", (4.45, .76, .26), (3.91, 1.44, .775), 1.13, .61, .71, (1, .91, .81))
    area("金杯 · 蓝台反光", (2.848, 1.003, .28), (3.113, 1.41, .425), .83, .35, .70, (.91, .96, 1))


def inscription(scene, font_path):
    """将 survey.py 中原铭牌的两行题字转成轮廓。完成后不依赖外部字体。"""
    font = bpy.data.fonts.load(str(font_path))
    curve = bpy.data.curves.new("铭牌字模", "FONT")
    curve.font = font
    curve.resolution_u = 6
    curve.fill_mode = "FRONT"
    obj = bpy.data.objects.new("铭牌字模", curve)
    scene.collection.objects.link(obj)
    verts, faces = [], []
    try:
        for line, center, height in [("华 南 农 业 大 学", .00555, .0074),
                                     ("学 科 竞 赛", -.00555, .00795)]:
            curve.body = line
            evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
            mesh = evaluated.to_mesh()
            pts = [v.co.copy() for v in mesh.vertices]
            if not pts or not mesh.polygons:
                raise ValueError("无法生成中文铭牌，请指定支持中文的字体")
            x, y, _ = zip(*pts)
            cx, cy = (min(x) + max(x)) / 2, (min(y) + max(y)) / 2
            scale = height / (max(y) - min(y))
            offset = len(verts)
            verts.extend(((p.x - cx) * scale, center + (p.y - cy) * scale) for p in pts)
            faces.extend(tuple(offset + i for i in f.vertices) for f in mesh.polygons)
            evaluated.to_mesh_clear()
    finally:
        bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.curves.remove(curve)
        bpy.data.fonts.remove(font)
    return verts, faces


def plate(obj, letters, brass, ink):
    # 保留铭牌的斜角、父物体与局部原点。图面本身宽 94 mm，高 31 mm。
    mesh = obj.data
    verts = [v.co.copy() for v in mesh.vertices]
    across = (verts[1] - verts[0]).normalized()
    up = (verts[3] - verts[0]).normalized()
    out = across.cross(up)
    faces = [(0, 1, 2, 3)]
    for half_w, half_h in ((.045, .0136), (.04455, .01315)):
        for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            verts.append(i * half_w * across + j * half_h * up + .00005 * out)
    for i in range(4):
        j = (i + 1) % 4
        faces.append((4+i, 4+j, 8+j, 8+i))
    start = len(verts)
    verts.extend(x * across + y * up + .00006 * out for x, y in letters[0])
    faces.extend(tuple(start + i for i in face) for face in letters[1])
    mesh.clear_geometry()
    mesh.materials.clear()
    mesh.materials.append(brass)
    mesh.materials.append(ink)
    mesh.from_pydata(verts, [], faces)
    mesh.polygons.foreach_set("material_index", [0] + [1] * (len(faces) - 1))
    mesh.update()


def refine(scene, numbers, font_path=DEFAULT_FONT):
    gold = metal("旋压金", (.98, .69, .235), .246, brushed=True)
    bright = metal("抛光收边", (.99, .753, .34), .177)
    satin = metal("缎金", (.94, .636, .206), .286, brushed=True)
    letters = inscription(scene, font_path) if font_path.is_file() else None
    if letters:
        brass = metal("铭牌黄铜", (.76, .412, .135), .415, metallic=.65)
        ink = metal("铭牌深褐字", (.043, .012, .004), .48, metallic=.12)
    else:
        print("未找到中文字体，沿用原铭牌图集")
    receivers = []
    for number in numbers:
        root = scene.objects[f"奖杯 {number:02}"]
        parts = {o[PATH].split("/")[-1]: o for o in root.children}
        bowl = parts["杯身"]
        q, r = bowl.dimensions.z, bowl.dimensions.x / 2.04
        body(bowl, q, r, gold, bright, satin, 16 if "杯盖" in parts else 12)
        if "杯盖" in parts:
            lid(parts["杯盖"], q, r, satin, bright)
        handles(parts["双耳"], parts.get("绶带"), q, r, gold, bright, number)
        if letters:
            plate(parts["图面"], letters, brass, ink)
        bevel = root.modifiers.new("底座磨边", "BEVEL")
        bevel.width, bevel.segments, bevel.harden_normals = .00125, 3, True
        receivers.extend([root, *parts.values()])
    lighting(scene, receivers)


def quality(scene):
    # 视口缩放时的像素步长与 F12 的出图尺寸为独立设置。
    render = scene.render
    render.resolution_x, render.resolution_y = 3840, 2160
    render.resolution_percentage = 100
    render.preview_pixel_size = "1"
    cycles = scene.cycles
    cycles.preview_samples = 128
    cycles.preview_adaptive_threshold = .028
    cycles.preview_adaptive_min_samples = 12
    cycles.use_preview_denoising = True
    cycles.preview_denoising_start_sample = 4
    cycles.preview_denoising_input_passes = "RGB_ALBEDO_NORMAL"
    cycles.preview_denoising_prefilter = "ACCURATE"
    cycles.preview_denoising_quality = "HIGH"
    cycles.samples = 128
    cycles.adaptive_threshold = .012


def save(scene, folder, sample_only):
    scene.frame_set(36)
    root = scene.objects[f"奖杯 {SAMPLE:02}"]
    bpy.ops.object.select_all(action="DESELECT")
    root.select_set(True)
    bpy.context.view_layer.objects.active = root
    for area in bpy.context.screen.areas:
        if area.type == "VIEW_3D":
            space = area.spaces.active
            space.region_3d.view_location = Vector((4.059, 1.315, .552))
            space.region_3d.view_distance = 1.1
            space.region_3d.view_perspective = "CAMERA"
            space.region_3d.view_camera_zoom = 22
            space.shading.use_scene_lights_render = True
            space.shading.use_scene_world_render = True
            space.shading.type = "RENDERED"
            space.overlay.show_overlays = False
    guide = bpy.data.texts["启林37 · 编辑说明.txt"]
    title = "12 号样杯" if sample_only else "荣誉廊 13 座金杯 · 柔光版"
    guide.from_string(
        f"启林 37 · {title}\n"
        "36 前排正面，32 整排，33 为 06 号，34 杯盖与旋纹，35 前排斜视，14 原走查视角。\n"
        "按 Z 选「渲染」看实时反射，按 F12 渲染 4K。视口移动后需要几秒重新采样。\n"
        "在「奖杯」集合选底座移动整杯，展开可单改各部件。金杯材质共用，单独调色前请复制材质。\n"
        "「奖杯 · 反射灯」按灯光链接限定范围。移动到展柜外时，需按新位置调整灯光。\n\n"
        + guide.as_string().replace("第 15 帧，按小键盘", "第 36 帧，按小键盘").replace("1–31", "1–36")
    )
    guide.cursor_set(0)
    scene.render.filepath = "//renders/"
    bpy.ops.wm.save_as_mainfile(filepath=str(folder / "Wushan-Zhanguan-Trophies.blend"), compress=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True, help="新的输出目录")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--before", action="store_true", help="仅渲染输入工程同机位对照，可读上一版 35 帧工程")
    mode.add_argument("--sample-only", action="store_true", help="仅处理前排 12 号金杯")
    parser.add_argument("--font", type=Path, default=DEFAULT_FONT, help="铭牌中文字体，找不到时保留旧图面")
    parser.add_argument("--preview", action="store_true", help="保存工程后输出预览图")
    parser.add_argument("--size", type=int, default=100, choices=range(1, 101), metavar="PERCENT")
    parser.add_argument("--samples", type=int, default=64, help="预览采样上限，工程为 128")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    scene = bpy.context.scene
    valid_ends = (31, 35) if args.before else (31,)
    if scene.frame_end not in valid_ends or f"奖杯 {SAMPLE:02}" not in scene.objects:
        parser.error("复建须用三只靠偶编辑版。渲染对照时也可使用上一版 35 帧工程。")
    if args.samples < 1:
        parser.error("采样数必须为正")
    folder = args.out.resolve()
    folder.mkdir(exist_ok=False, parents=True)
    cameras(scene)
    quality(scene)
    if not args.before:
        refine(scene, [SAMPLE] if args.sample_only else range(1, 14), args.font)
        save(scene, folder, args.sample_only)
    if args.preview or args.before:
        if os.getenv("ZHANGUAN_OPTIX") == "1":
            prefs = bpy.context.preferences.addons["cycles"].preferences
            devices = prefs.get_devices_for_type("OPTIX")
            if any(d.type == "OPTIX" for d in devices):
                prefs.compute_device_type = "OPTIX"
                for device in devices:
                    device.use = device.type == "OPTIX"
                scene.cycles.device = "GPU"
        scene.render.resolution_percentage = args.size
        scene.cycles.samples = args.samples
        scene.render.use_persistent_data = True
        frames = (36,) if args.sample_only else (36, 34, 32, 35, 33, 14)
        for frame in frames:
            scene.frame_set(frame)
            scene.render.filepath = str(folder / f"preview_{frame}.png")
            bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    main()
