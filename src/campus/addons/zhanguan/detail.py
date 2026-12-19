# SPDX-License-Identifier: GPL-3.0-only
"""启林 37 · R2 的局部材质、印刷品与场景细节。只在独立工程中调用。"""

import json
from math import cos, sin, radians
from pathlib import Path
import random

import bpy
from mathutils import Vector as V

from kit import forms as f, finish60 as paint

from . import editable


def form_path(number):
    return ("桌面用品/登记本 01", "桌面用品/登记本 02", "沙发区/茶几记录本", "接待台/登记本")[number - 1]


ASSETS = Path(__file__).resolve().parent
X, Y, Z = f.X, f.Y, f.Z


def shader(m):
    return next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def node(m, kind, x, y):
    n = m.node_tree.nodes.new("ShaderNode" + kind)
    n.location = x, y
    return n


class Prints:
    """按集合分批，同一个打包的 RGBA 图集，世界空间中的印刷面各自带 UV。"""

    def __init__(self):
        self.rects = json.loads((ASSETS / "prints.json").read_text(encoding="utf8"))
        img = bpy.data.images.load(str(ASSETS / "prints.png"))
        self.width, self.height = img.size
        img.pack()
        img.filepath_raw = "//prints.png"
        self.parts = {}
        self.materials = {}
        for tag, strength, rough, cutout in [
            ("paint", 0, 0.37, True),
            ("paper", 0, 0.42, False),
            ("display", 1.30, 0.34, False),
            ("party_display", 2.17, 0.245, False),
            ("plaque", 0, 0.31, True),
            ("screen", 0.75, 0.20, False),
            ("silk", 0, 0.62, True),
            ("foliage", 0.65, 0.7, True),
        ]:
            m = paint.make("q37_" + tag, "eeeeee", rough)
            self.materials[tag] = m
            bs = shader(m)
            if tag == "plaque":
                bs.inputs["Metallic"].default_value = 0.54
                bs.inputs["Coat Weight"].default_value = 0.16
            tex = node(m, "TexImage", -380, 190)
            tex.image = img
            tex.extension = "CLIP"
            link = m.node_tree.links.new
            link(tex.outputs["Color"], bs.inputs["Base Color"])
            if cutout:
                link(tex.outputs["Alpha"], bs.inputs["Alpha"])
            if strength:
                link(tex.outputs["Color"], bs.inputs["Emission Color"])
                bs.inputs["Emission Strength"].default_value = strength
            if tag == "paint":
                bump = node(m, "Bump", 0, -190)
                # 只在印刷图形的透明边缘起伏，不是墙面的噪声。
                bump.inputs["Distance"].default_value = 0.001
                bump.inputs["Strength"].default_value = 0.20
                link(tex.outputs["Alpha"], bump.inputs["Height"])
                link(bump.outputs[0], bs.inputs["Normal"])

    def put(self, owner, name, center, right, w, h, style="paper", up=Z):
        col = owner.col
        key = (col, style == "foliage", owner.part_path)
        if key not in self.parts:
            title = col.name[:2] + " · 印刷与标识"
            self.parts[key] = f.G(col, title), []
        g, coords = self.parts[key]
        x, y, dx, dy = self.rects[name]
        pts = []
        for a, b in ((0, 0), (1, 0), (1, 1), (0, 1)):
            pts.append(V(center) + V(right) * ((a - 0.5) * w) + V(up) * ((b - 0.5) * h))
            coords.append(
                ((x + 1 + a * (dx - 2)) / self.width, 1 - (y + 1 + (1 - b) * (dy - 2)) / self.height)
            )
        g.face(pts, self.materials[style])

    def finish(self):
        for (_, _, path), (g, coords) in self.parts.items():
            obj = g.commit()
            if editable.ENABLED:
                assert path, f"缺少图面归属: {obj.name}"
                obj[editable.PATH] = path + "/图面"
            mesh = obj.data
            uv = mesh.uv_layers.new(name="印刷版面")
            for loop in mesh.loops:
                uv.data[loop.index].uv = coords[loop.vertex_index]


def finishes():
    # 建材的尺寸按米标定。这里的覆盖局限在本次空白场景，不改公共 kit。
    for name, params in {
        "beech": ("dcb67f", 0.335, 0, "wood", 0.39),
        "ply": ("be935e", 0.45, 0, "wood", 0.29),
        "woven": ("737979", 0.78, 0, "cloth", 0.36),
        "ink": ("0c1219", 0.14, 0.24),
        "gold": ("e9b245", 0.22, 0.83),
        "q37_vinyl": ("212328", 0.42, 0, "cloth", 0.18),
        "q37_felt": ("a3977c", 0.85, 0, "cloth", 0.39),
        "q37_mist": ("c2d1d5", 0.66, 0, "cloth", 0.26),
        "q37_edge": ("25282b", 0.30, 0.55),
        "q37_trim": ("e0e6e6", 0.23, 0.73),
        "q37_steel": ("999a91", 0.24, 0.89, "grain", 0.08),
        "q37_bark": ("594739", 0.79, 0, "wood", 0.49),
        "q37_track": ("fff1cc", 0.25, 0, "emit", 16),
        "q37_led": ("acdeff", 0.28, 0, "emit", 6.0),
        "q37_clay": ("9c5340", 0.67, 0, "cement", 0.42),
    }.items():
        paint.make(name, *params)
    # 仅调整本模型的平滑饰面，木纹、织物和瓷砖沿用各自的物理尺度。
    for key, strength in {
        "q37_hall_blue": 0.05, "wall": 0.07, "q37_dado_blue": 0.05,
        "q37_portal_red": 0.02, "q37_portal_yellow": 0.02, "q37_pcb_orange": 0.025,
        "q37_magenta": 0.025, "alu": 0.018, "acunit": 0.0,
    }.items():
        for n in paint.mat(key).node_tree.nodes:
            if n.type == "BUMP":
                n.inputs["Strength"].default_value = strength

    # 219 帧 1360 可见展岛上的柔和灯光倒影。独立控制，不影响两廊黑砖。
    island = shader(paint.make("q37_island", "1c222b", 0.31, 0.07))
    island.inputs["Coat Weight"].default_value = 0.26
    island.inputs["Coat Roughness"].default_value = 0.22
    for key in ("q37_cream_tile", "q37_black_tile"):
        m = paint.mat(key)
        bs = shader(m)
        bs.inputs["Coat Weight"].default_value = 0.57
        bs.inputs["Coat Roughness"].default_value = 0.095
        for n in m.node_tree.nodes:
            if n.type == "BUMP":
                n.inputs["Distance"].default_value = 0.00009
        # 细微不规则磨痕打散高光，保留光带及灯箱倒影
        noise = node(m, "TexNoise", -620, -610)
        noise.inputs["Scale"].default_value = 4.5
        noise.inputs["Detail"].default_value = 4
        spread = node(m, "MapRange", -240, -610)
        spread.inputs[3].default_value = 0.09
        spread.inputs[4].default_value = 0.27
        link = m.node_tree.links.new
        link(next(n for n in m.node_tree.nodes if n.type == "TEX_COORD").outputs["Object"], noise.inputs[0])
        link(noise.outputs["Fac"], spread.inputs[0])
        link(spread.outputs[0], bs.inputs["Roughness"])
    shader(paint.mat("q37_mist")).inputs["Alpha"].default_value = 0.62
    jug = shader(paint.mat("q37_water_jug"))
    jug.inputs["Transmission Weight"].default_value = 0.42
    jug.inputs["Coat Weight"].default_value = 0.55
    m = paint.mat("q37_clay")
    link = m.node_tree.links.new
    brick = node(m, "TexBrick", -150, 880)
    for i, val in {
        "Scale": 1,
        "Brick Width": 0.23,
        "Row Height": 0.113,
        "Mortar Size": 0.003,
        "Mortar Smooth": 0.002,
        "Color1": paint.col4("9a5242"),
        "Color2": paint.col4("6e3931"),
        "Mortar": paint.col4("674f47"),
    }.items():
        brick.inputs[i].default_value = val
    link(next(n for n in m.node_tree.nodes if n.type == "TEX_COORD").outputs["Object"], brick.inputs[0])
    bs = shader(m)
    dirt = node(m, "MixRGB", 120, 840)
    dirt.blend_type = "MULTIPLY"
    dirt.inputs[0].default_value = 0.44
    link(brick.outputs["Color"], dirt.inputs[1])
    link(bs.inputs["Base Color"].links[0].from_socket, dirt.inputs[2])
    link(dirt.outputs[0], bs.inputs["Base Color"])
    bump = node(m, "Bump", 130, 620)
    bump.invert = True
    bump.inputs["Distance"].default_value = 0.002
    link(brick.outputs["Fac"], bump.inputs["Height"])
    link(bs.inputs["Normal"].links[0].from_socket, bump.inputs["Normal"])
    link(bump.outputs[0], bs.inputs["Normal"])

    # 薄片玻璃。每个界面保留菲涅耳反射，直射光可穿过玻璃投到地面。
    m = paint.make("glass", "e1efeb", 0.045)
    bs = shader(m)
    bs.inputs["Metallic"].default_value = 1
    fresnel = node(m, "Fresnel", 190, -110)
    fresnel.inputs["IOR"].default_value = 1.51
    through = node(m, "BsdfTransparent", 475, -100)
    through.inputs[0].default_value = (0.963, 0.99, 0.981, 1)
    mix = node(m, "MixShader", 810, 130)
    out = next(n for n in m.node_tree.nodes if n.type == "OUTPUT_MATERIAL")
    out.location.x = 1060
    link = m.node_tree.links.new
    link(fresnel.outputs[0], mix.inputs[0])
    link(through.outputs[0], mix.inputs[1])
    link(bs.outputs[0], mix.inputs[2])
    link(mix.outputs[0], out.inputs[0])

    # 穿孔网布靠背的透光率由织线交叉决定
    mesh = paint.make("q37_mesh", "14171c", 0.59, 0, "cloth", 0.28)
    coords = node(mesh, "TexCoord", -1230, -520)
    split = node(mesh, "SeparateXYZ", -1010, -520)
    wire = node(mesh, "Math", 160, -490)
    wire.operation = "MAXIMUM"
    link = mesh.node_tree.links.new
    link(coords.outputs["Object"], split.inputs[0])
    for i, axis in enumerate(("Y", "Z")):
        v = split.outputs[axis]
        for k, (op, factor) in enumerate((("MULTIPLY", 168), ("FRACT", 0), ("LESS_THAN", 0.40))):
            n = node(mesh, "Math", -815 + 210 * k, -510 - 220 * i)
            n.operation = op
            n.inputs[1].default_value = factor
            link(v, n.inputs[0])
            v = n.outputs[0]
        link(v, wire.inputs[i])
    link(wire.outputs[0], shader(mesh).inputs["Alpha"])


def lightbox(g, art, key, center, normal, width, height):
    # 从面法向得到读者右手方向，背面也保持中文正读。
    n = V(normal).normalized()
    r = Z.cross(n)
    p = V(center)
    yaw = r.to_2d().angle_signed(X.to_2d())
    g.box(p + n * 0.016, (width, 0.032, height), "q37_trim", yaw)
    g.box(p + n * 0.033, (width - 0.032, 0.005, height - 0.032), "q37_led", yaw)
    art.put(g, key, p + n * 0.036, r, width - 0.051, height - 0.051, "display")


def surroundings(col, art=None):
    # 仅保留紧贴展馆主体外立面的上层墙板、檐口百叶与门套板缝；室外步行街、花池与大树由校园场景统一提供。
    del art
    g = editable.Batch(col, "檐口百叶与门套铝板分缝")
    g.part("檐口/上层墙板")
    g.span(-4.4, 6.2, -0.06, 0.1, 3.55, 4.87, "slate")
    g.part("门头/门楣衬板")
    g.span(-4.19, 5.99, 0.001, 0.09, 2.58, 3.25, "slate")
    for number, x in enumerate((-3.95, -0.55, 2.84, 5.66), 1):
        g.part(f"檐口/百叶 {number:02}")
        g.span(x - 0.21, x + 0.21, -0.45, -0.06, 3.55, 4.87, "concrete")
        for i in range(14):
            g.span(x - 0.19, x + 0.19, -0.475, -0.45, 3.59 + i * 0.09, 3.63 + i * 0.09, "alu")
    for x in (-2.94, 2.17, 4.58):
        g.part(f"门套/{'红' if x < 2.5 else '黄'}色门套/板缝")
        g.span(x - 0.004, x + 0.004, -0.441 if x < 2.5 else -0.381, -0.36, 2.6, 2.94, "seal")
    g.commit()


def trim(g, p, along, normal, start, stop, height, bottom=0):
    """三次缓入缓出的蓝色曲面裙板，沿墙面等距采样。"""
    rows = []
    for i in range(61):
        t = start + (stop - start) * i / 60
        z = height(t)
        foot = V(p) + along * t
        top = foot + Z * z
        rows.append([foot + Z * bottom, foot + Z * bottom + normal * 0.078, top + normal * 0.078, top])
    if along.cross(Z).dot(normal) < 0:
        rows.reverse()
    g.sweep(rows, "q37_dado_blue", soft=True)


def wave(g):
    def smooth(x):
        t = min(1, max(0, x))
        return t * t * (3 - 2 * t)

    trim(
        g,
        (5.4, 0, 0),
        Y,
        -X,
        2.45,
        8.78,
        lambda y: 0.52 + 0.40 * smooth((y - 4.76) / 0.97) - 0.40 * smooth((y - 7.01) / 0.85),
    )
    trim(
        g,
        (0, 8.80, 0),
        X,
        -Y,
        0.77,
        5.32,
        lambda x: 0.61 + 1.62 * smooth((x - 1.81) / 0.49) - 1.68 * smooth((x - 2.37) / 0.50),
    )


def lighting(scene, col):
    # 灯具尺寸决定高光的形状。光通量按走查机位调校，不作为现场照度测量值。
    def lamp(name, pos, target, tint, power, w, h):
        f.area(col, f.matrix((0, 0, 0)), name, pos, target, tint, power, w, h)

    day = (0.82, 0.91, 1.0)
    warm = (1.0, 0.84, 0.67)
    lamp("檐下日光", (-2.4, -5.6, 6.2), (1, 0, 1), (1, 0.94, 0.83), 920, 5.2, 3.1)
    lamp("入口漫射天光", (1.25, -1.6, 2.73), (1.3, 3, 0.3), day, 160, 3.3, 1.15)
    lamp("格栅反射光", (-2.58, -1.29, 2.65), (-2.3, 0, 3.16), day, 30, 2.8, 0.29)
    lamp("庭院阳光", (4, -6.7, 8.5), (1.4, -8.2, 0.2), (1, 0.89, 0.68), 3100, 5.5, 5.5)
    lamp("展厅顶面反光", (2.9, 5.22, 2.64), (2.9, 5.22, 3.2), day, 38, 2.15, 3.3)
    lamp("测试位补光", (0.9, 7.77, 2.86), (0.86, 8.12, 0.72), day, 28, 0.78, 0.29)
    for i, y in enumerate((3.40, 5.75, 7.75)):
        lamp("工作室灯盘 %02d" % (i + 1), (-1.8, y, 3.07), (-1.8, y, 0), (0.98, 0.98, 1), 82, 0.48, 1.08)
    for x in (-2.05, 4.16):
        lamp("展廊洗墙", (x, 0.72, 2.51), (x, 1.74, 1.28), warm, 48, 1.65, 0.14)
    for x in (2.32, 3.78):
        for y in (3.10, 4.30, 5.50, 6.70, 7.90):
            offset = 1 if x > 3 else -1
            lamp(
                "展厅轨道灯",
                (x + offset * 0.068, y + 0.06, 2.765),
                (x + offset * 1.04, y + 0.62, 0.55),
                warm,
                12,
                0.064,
                0.064,
            )
    lamp("门厅", (1.13, 1.50, 2.88), (1.12, 2.2, 0), warm, 42, 0.42, 0.22)
    scene.world = bpy.data.worlds.new("南向庭院漫射天光")
    if not scene.world.node_tree:
        scene.world.use_nodes = True
    wtree = scene.world.node_tree
    wnodes, wlinks = wtree.nodes, wtree.links
    bg_lit = next(n for n in wnodes if n.type == "BACKGROUND")
    out_world = next(n for n in wnodes if n.type == "OUTPUT_WORLD")
    # 环境照明与反射射线严格沿用原漫射天光，保证室内 74 盏灯光比与 -0.53 曝光不变。
    bg_lit.label = "环境照明天光"
    bg_lit.location = (120, 140)
    bg_lit.inputs[0].default_value = (0.68, 0.80, 1, 1)
    bg_lit.inputs[1].default_value = 0.77

    # 仅相机直视（含穿透薄片玻璃）显示柔和地平线天空渐变：下方微灰地坪 -> 淡灰白地平线 -> 柔浅天蓝上空。
    tex_coord = wnodes.new("ShaderNodeTexCoord")
    tex_coord.location = (-780, -140)
    sep_xyz = wnodes.new("ShaderNodeSeparateXYZ")
    sep_xyz.location = (-580, -140)
    map_z = wnodes.new("ShaderNodeMapRange")
    map_z.location = (-380, -140)
    map_z.clamp = True
    map_z.inputs["From Min"].default_value = -0.36
    map_z.inputs["From Max"].default_value = 0.24
    map_z.inputs["To Min"].default_value = 0.0
    map_z.inputs["To Max"].default_value = 1.0

    ramp = wnodes.new("ShaderNodeValToRGB")
    ramp.location = (-160, -140)
    ramp.color_ramp.interpolation = "B_SPLINE"
    elems = ramp.color_ramp.elements
    elems[0].position, elems[0].color = 0.00, (0.48, 0.53, 0.59, 1.0)
    elems[1].position, elems[1].color = 1.00, (0.36, 0.62, 0.94, 1.0)
    for pos, col_rgba in (
        (0.32, (0.64, 0.68, 0.73, 1.0)),
        (0.52, (0.87, 0.91, 0.95, 1.0)),
        (0.74, (0.52, 0.75, 0.97, 1.0)),
    ):
        el = elems.new(pos)
        el.color = col_rgba

    bg_cam = wnodes.new("ShaderNodeBackground")
    bg_cam.label = "直视柔和天空渐变"
    bg_cam.location = (120, -140)
    bg_cam.inputs[1].default_value = 1.02

    light_path = wnodes.new("ShaderNodeLightPath")
    light_path.location = (120, 340)
    mix_world = wnodes.new("ShaderNodeMixShader")
    mix_world.location = (380, 60)
    out_world.location = (600, 60)

    wlinks.new(tex_coord.outputs["Generated"], sep_xyz.inputs["Vector"])
    wlinks.new(sep_xyz.outputs["Z"], map_z.inputs["Value"])
    wlinks.new(map_z.outputs["Result"], ramp.inputs["Fac"])
    wlinks.new(ramp.outputs["Color"], bg_cam.inputs["Color"])
    wlinks.new(light_path.outputs["Is Camera Ray"], mix_world.inputs["Fac"])
    wlinks.new(bg_lit.outputs["Background"], mix_world.inputs[1])
    wlinks.new(bg_cam.outputs["Background"], mix_world.inputs[2])
    wlinks.new(mix_world.outputs["Shader"], out_world.inputs["Surface"])


def ivy(g, art):
    rng = random.Random(37)
    for i in range(186):
        x = -3.43 + 8.58 * i / 186
        a = 1.11 * i
        y, z = 2.08 + 0.049 * cos(a), 2.645 + 0.046 * sin(a)
        r = rng.uniform(0.038, 0.068)
        tilt = rng.uniform(-1, 1)
        direction = V((cos(tilt), sin(tilt), 0))
        up = (Z + direction.cross(Z) * rng.uniform(-1, 1) + direction * rng.uniform(-0.5, 0.5)).normalized()
        art.put(g, "leaf", (x, y, z), direction, 2 * r, 2.24 * r, "silk", up)


def workspace(col, art, light):
    """离散成组的桌面、维修边台和前后区陈设。"""
    if light:
        g = editable.Batch(col, "维修台 · 静电垫、主板与元件盘")
        for y in (5.26, 6.16):
            for j in range(7):
                g.box((-3.446, y - 0.268 + j * 0.088, 0.768), (0.074, 0.004, 0.005), "q37_hall_blue")
            g.box((-3.408, y, 0.768), (0.004, 0.54, 0.005), "q37_hall_blue")
            g.box((-3.24, y, 0.770), (0.23, 0.18, 0.007), "board", 0.12)
            u, v = V((cos(0.12), sin(0.12), 0)), V((-sin(0.12), cos(0.12), 0))
            art.put(g, "pcb", (-3.24, y, 0.774), u, 0.227, 0.178, up=v)
            for i in range(4):
                g.box((-3.29 + 0.034 * i, y + 0.038, 0.779), (0.023, 0.05, 0.011), "black", 0.12)
            g.box((-3.242, y - 0.034, 0.779), (0.049, 0.042, 0.011), "alu", 0.12)
            for k, color in enumerate(("amber", "sea", "red")):
                g.tube(
                    (-3.38, y + 0.18 + k * 0.027, 0.775),
                    (-3.29, y + 0.18 + k * 0.027, 0.775),
                    0.009,
                    color,
                    n=6,
                )
                g.tube(
                    (-3.29, y + 0.18 + k * 0.027, 0.775),
                    (-3.218, y + 0.18 + k * 0.027, 0.775),
                    0.003,
                    "ss",
                    n=5,
                )
        for k in range(6):
            y = 4.00 + k * 0.125
            g.box((-3.171, y, 0.783), (0.158, 0.115, 0.046), ("navy", "grey", "paper", "board")[k % 4])
            g.box((-3.171, y, 0.810), (0.146, 0.103, 0.008), "paper")
            g.box((-3.167, y, 0.815), (0.095, 0.022, 0.003), "blueink")
        g.commit()

    g = editable.Batch(col, "长桌 · 键盘、屏幕、供电和线束")
    for number, (x, y, a) in enumerate(((-1.92, 4.92, radians(-18)), (-1.42, 6.20, radians(155))), 1):
        u, v = V((cos(a), sin(a), 0)), V((-sin(a), cos(a), 0))
        p = V((x, y, 0.766))
        g.part(f"桌面电子/笔记本电脑 {number:02}")
        art.put(g, "keys", p + v * 0.033, u, 0.307, 0.125, up=v)
        g.part(f"桌面电子/笔记本电脑 {number:02}/触控板")
        g.box(p - v * 0.069, (0.094, 0.062, 0.0016), "q37_steel", a)
        g.part(f"桌面电子/笔记本电脑 {number:02}/屏盖")
        art.put(g, "monitor", (x - 0.113 * sin(a), y + 0.113 * cos(a), 0.861), u, 0.319, 0.184, "screen")
        g.part(f"桌面电子/笔记本电脑 {number:02}/屏盖/背标")
        g.box((x - 0.127 * sin(a), y + 0.127 * cos(a), 0.86), (0.031, 0.001, 0.012), "q37_steel", a)
    g.part("桌面电子/插线板/插孔")
    for x in (-1.758, -1.681, -1.605):
        g.box((x, 5.59, 0.779), (0.044, 0.05, 0.003), "beige")
        for dx in (-0.008, 0.008):
            g.box((x + dx, 5.586, 0.781), (0.004, 0.014, 0.003), "black")
    g.part("桌面电子/插线板/插头")
    g.box((-1.757, 5.59, 0.802), (0.051, 0.041, 0.046), "graphite")
    # 现有两处理线口降至接近桌面，避开四拼桌中央接缝。
    for number, (x, y) in enumerate(((-1.60, 4.48), (-1.60, 6.81)), 1):
        g.part(f"桌面电子/理线口 {number:02}")
        g.box((x, y, 0.7506), (0.087, 0.23, 0.0012), "q37_steel")
        g.box((x, y, 0.7515), (0.055, 0.186, 0.0006), "rubber")
    for number, pts in enumerate(
        [
            [
                (-1.76, 5.59, 0.824),
                (-1.822, 5.59, 0.79),
                (-1.88, 5.53, 0.756),
                (-1.92, 5.44, 0.755),
                (-1.87, 5.36, 0.755),
                (-1.76, 5.29, 0.755),
                (-1.68, 5.18, 0.755),
                (-1.69, 5.02, 0.756),
                (-1.74, 4.935, 0.758),
            ],
            [
                (-1.60, 4.52, 0.752),
                (-1.813, 4.55, 0.754),
                (-1.89, 4.62, 0.754),
                (-2.13, 4.68, 0.754),
                (-2.18, 4.78, 0.754),
                (-2.17, 4.91, 0.754),
                (-2.094, 4.95, 0.758),
            ],
            [
                (-1.236, 6.51, 0.759),
                (-1.20, 6.48, 0.753),
                (-1.15, 6.39, 0.753),
                (-1.21, 6.27, 0.755),
                (-1.258, 6.20, 0.756),
            ],
        ],
        1,
    ):
        g.part(f"桌面电子/信号线 {number:02}")
        if light:
            for p, q in zip(pts, pts[1:]):
                g.tube(p, q, 0.0034, "rubber", n=5, cap=False)
        else:
            from .closeup import arc

            arc(g, pts, 0.0034, "rubber")
    for number, (x, y, z) in enumerate([(-1.43, 4.83, 0.755), (-1.236, 6.51, 0.75), (-2.23, 6.52, 0.75)], 1):
        g.part(f"桌面电子/无线鼠标 {number:02}")
        g.pill((x, y, z + 0.016), (0.062, 0.105, 0.032), 0.03, "graphite", n=4)
        g.box((x, y + 0.02, z + 0.032), (0.007, 0.02, 0.005), "ss")
    for number, (x, y, z, a) in enumerate(
        [
            (-2.01, 6.43, 0.75, 0.11),
            (-2.19, 5.15, 0.75, -0.16),
            (-2.11, 3.173, 0.43, 0.18),
            (-0.62, 3.295, 0.75, 0.12),
        ],
        1,
    ):
        g.part(form_path(number))
        g.box((x, y, z + 0.009), (0.196, 0.26, 0.018), "navy", a)
        g.box((x, y, z + 0.017), (0.19, 0.25, 0.005), "paper", a)
        for k in range(6):
            g.box(
                (x - k * 0.009 * sin(a), y + k * 0.009 * cos(a), z + 0.020), (0.13, 0.0017, 0.0005), "grey", a
            )
        g.box((x - 0.04, y - 0.066, z + 0.024), (0.13, 0.008, 0.008), "blueink", a + 0.18)
    g.commit()

    g = editable.Batch(col, "接待与后区 · 纸箱、靠枕与整理柜")
    for number, (x, y, z, w, d, h) in enumerate(
        [
            (-2.97, 7.8, 0, 0.30, 0.41, 0.38),
            (-2.98, 7.39, 0, 0.29, 0.33, 0.21),
            (-1.42, 8.55, 0.81, 0.28, 0.23, 0.25),
            (-1.04, 8.55, 0.43, 0.27, 0.24, 0.30),
        ],
        1,
    ):
        g.part(f"后墙收纳/封箱 {number:02}")
        g.box((x, y, z + h / 2), (w, d, h), "dust")
        g.box((x, y, z + h / 2), (0.046, d + 0.002, h + 0.003), "beige")
        g.box((x + 0.055, y - d / 2 - 0.002, z + h * 0.65), (0.098, 0.003, 0.055), "paper")
    g.part("后墙收纳/柜顶书堆")
    for k in range(7):
        g.box(
            (-1.477, 8.62, 1.176 + 0.032 * k),
            (0.212, 0.203, 0.031),
            ("navy", "paper", "board")[k % 3],
            0.09 * sin(k),
        )
    if light:
        for i in range(3):
            x = -3.441 + i * 0.091
            g.profile(x, 3.78, [(0.76, 0.032), (0.921, 0.032), (0.947, 0.014)], "sea" if i else "milk", n=9)
            g.tube((x, 3.78, 0.941), (x, 3.78, 0.966), 0.016, "teal", n=8)
    g.commit()
    for x, angle in [(-2.52, 0.28), (-1.57, -0.35)] if light else []:
        g = editable.Batch(col, "斜靠织物抱枕")
        rot = f.M.Rotation(angle, 3, "Y") @ f.M.Rotation(-0.25, 3, "X")
        g.box((x, 2.402, 0.623), (0.32, 0.17, 0.323), "q37_felt" if x < -2 else "woven", rot)
        g.commit(0.073, seg=4)
    g = editable.Batch(col, "电器细节 · 主机、空调百叶和屏线")
    g.part("测试工位/测试键盘")
    art.put(g, "keys", (0.81, 8.125, 0.776), X, 0.29, 0.133, up=Y)
    g.part("测试工位/横屏")
    art.put(g, "monitor", (0.81, 8.379, 0.985), X, 0.394, 0.239, "screen")
    for x in (0.352, 0.407, 0.462) if light else []:
        g.box((x, 8.019, 1.067), (0.032, 0.003, 0.106), "sash")
        for k in range(5):
            g.box((x, 8.016, 1.028 + 0.02 * k), (0.022, 0.004, 0.008), "black")
    g.part("测试工位/白色机箱/前面板")
    g.box((0.591, 7.358, 0.227), (0.19, 0.006, 0.384), "metalwhite")
    for j in range(6):
        g.box((0.59, 7.353, 0.30 + j * 0.012), (0.12, 0.006, 0.004), "graphite")
    g.box((0.592, 7.352, 0.184), (0.037, 0.007, 0.013), "sash")
    g.part("测试工位/机箱纸箱/包装贴")
    g.box((0.274, 7.198, 0.223), (0.05, 0.006, 0.405), "dust")
    g.box((0.182, 7.198, 0.288), (0.095, 0.006, 0.055), "paper")
    g.part("测试工位/黑色主机/指示灯")
    g.box((0.416, 8.017, 0.962), (0.041, 0.004, 0.007), "greenled")
    for x, y, z in [(-3.348, 3.62, 2.69), (5.145, 2.70, 2.70)]:
        g.part("西墙设备/西墙空调/百叶" if x < 0 else "东墙展陈/东墙空调/百叶")
        for i in range(3):
            g.box((x, y, z + 0.013 * i - 0.012), (0.012, 0.814, 0.004), "metalwhite")
    for a, b in (
        []
        if not light
        else [
            ((1.56, 8.733, 1.51), (1.55, 8.692, 1.30)),
            ((1.55, 8.692, 1.30), (1.48, 8.691, 1.24)),
            ((1.48, 8.691, 1.24), (1.30, 8.69, 1.27)),
            ((1.30, 8.69, 1.27), (1.13, 8.70, 0.76)),
        ]
    ):
        g.tube(a, b, 0.005, "rubber", n=5, cap=False)
    g.commit()


def fixtures(col, light):
    g = editable.Batch(col, "维护台 · 零件盒、线盘、标签及耗材")
    if light:
        # 西墙边柜工具盒与测试仪表
        for i in range(4):
            y = 4.411 + i * 0.102
            g.box((-3.396, y, 0.913), (0.246, 0.088, 0.023), "teal")
            g.box((-3.396, y, 0.926), (0.201, 0.073, 0.005), "ink")
            for k in range(3):
                x = -3.442 + k * 0.049
                g.tube(
                    (x, y, 0.928),
                    (x + 0.013, y, 0.961 + 0.025 * ((i + k) % 3)),
                    0.011,
                    ("red", "tape", "teal", "sash")[(i + k) % 4],
                    n=6,
                )
        g.box((-3.343, 6.7, 0.892), (0.284, 0.398, 0.023), "grey")
        g.box((-3.373, 6.707, 0.908), (0.165, 0.282, 0.009), "graphite")
        g.box((-3.34, 6.63, 0.914), (0.068, 0.106, 0.005), "blueink")
        for i in range(4):
            g.box((-3.246, 6.635 + i * 0.047, 0.907), (0.03, 0.026, 0.01), "red" if not i else "slate")
        for i in range(12):
            y = 4.65 + 0.60 * (i // 3)
            z = 0.55 - i % 3 * 0.19
            g.box((-2.996, y + 0.232, z), (0.008, 0.517, 0.18), "ply")
            g.box((-2.989, y + 0.243, z), (0.011, 0.128, 0.018), "q37_trim")
            g.box((-2.991, y + 0.243, z + 0.044), (0.003, 0.091, 0.033), "paper")
    for i in range(4):
        for k in (0, 2, 5):
            g.part(f"前书架/前排图书 {i + 1}-{k + 1}/书脊标签")
            x = -3.467 + 0.068 * k
            g.box((x, 2.392, 0.215 + i * 0.38), (0.02, 0.004, 0.065), "paper")
    # 错落书脊与装箱胶带，保留五层钢架和挂旗
    for k in range(12):
        g.part(f"后钢架/后排图书 {k + 1:02}")
        y = 7.18 + 0.041 * k
        h = 0.252 + 0.046 * sin(2 * k)
        g.box(
            (-3.331, y, 1.345 + h * 0.5), (0.283, 0.039, h), ("board", "red", "navy", "paper", "beech")[k % 5]
        )
        g.box((-3.188, y, 1.417), (0.003, 0.032, 0.051), "paper")
    g.part("后钢架/顶层书堆")
    for j in range(3):
        x, y, z = -3.331, 7.84, 1.745 + 0.033 * j
        g.box((x, y, z + 0.016), (0.301, 0.276, 0.031), ("ivory", "ply", "paper")[j])
    for i in range(3):
        g.part("后钢架/底层木箱/箱贴" if i == 0 else f"后钢架/纸箱 {i}/箱贴")
        g.box((-3.178 if i == 0 else -3.198, 7.527, 0.317 + i * 0.4), (0.004, 0.112, 0.062), "beige")
    g.part("接待台/文件箱/纸张")
    for i in range(2):
        a = -0.18 + i * 0.36
        g.box((-0.52 + i * 0.024, 2.685, 0.865 + i * 0.008), (0.159, 0.218, 0.009), "paper", a)
        g.box((-0.52 + i * 0.024, 2.685, 0.870 + i * 0.008), (0.107, 0.023, 0.001), "navy", a)
    g.part("接待台/笔筒")
    g.profile(-0.803, 3.451, [(0.75, 0.04), (0.855, 0.038), (0.868, 0.04)], "rail", n=10)
    g.part("接待台/笔筒/彩笔")
    for i in range(4):
        x = -0.809 + 0.014 * sin(3 * i)
        g.tube(
            (x, 3.45, 0.86),
            (x + 0.014 * cos(2 * i), 3.45 + 0.04 * sin(i), 0.95 + 0.027 * sin(i)),
            0.005,
            ("red", "teal", "black", "amber")[i],
            n=5,
        )
    for number, (x, z) in enumerate(((-2.40, 1.85), (-2.12, 1.78), (-1.75, 1.90)), 1):
        g.part(f"沙发区/软木公告板/便签 {number}/图钉和字迹")
        g.tube((x, 2.076, z + 0.037), (x, 2.083, z + 0.037), 0.007, "red", n=6)
        for i in range(3):
            g.box((x, 2.077, z + 0.014 - i * 0.015), (0.073 + 0.018 * sin(i), 0.0007, 0.002), "grey")
    g.commit()


def stools(g):
    for number, (x, y) in enumerate(((0.23, 6.08), (1.52, 7.72), (1.85, 8.35)), 1):
        g.part(f"测试工位/方凳 {number:02}")
        g.pill((x, y, 0.406), (0.29, 0.29, 0.057), 0.046, "ivory", n=4)
        g.pill((x, y, 0.434), (0.254, 0.254, 0.012), 0.043, "chalk", n=4)
        for dx in (-1, 1):
            for dy in (-1, 1):
                g.beam(
                    (x + dx * 0.132, y + dy * 0.132, 0.004),
                    (x + dx * 0.108, y + dy * 0.108, 0.40),
                    0.051,
                    0.051,
                    "ivory",
                )
            g.box((x + dx * 0.108, y, 0.343), (0.036, 0.203, 0.085), "ivory")
            g.box((x, y + dx * 0.108, 0.343), (0.203, 0.036, 0.085), "ivory")


def water(g, y):
    g.profile(
        0.151,
        y,
        [
            (0, 0.112),
            (0.018, 0.129),
            (0.045, 0.129),
            (0.054, 0.123),
            (0.11, 0.123),
            (0.121, 0.13),
            (0.138, 0.13),
            (0.144, 0.12),
            (0.252, 0.12),
            (0.263, 0.13),
            (0.284, 0.13),
            (0.29, 0.121),
            (0.34, 0.121),
            (0.372, 0.112),
            (0.418, 0.056),
            (0.431, 0.038),
            (0.471, 0.038),
        ],
        "q37_water_jug",
        n=16,
    )
    g.tube((0.151, y, 0.452), (0.151, y, 0.483), 0.043, "q37_hall_blue", n=12)
    g.tube((0.151, y, 0.444), (0.151, y, 0.454), 0.042, "milk", n=12)


def trophy(g, x, y, z, h):
    """黑色刻字底座与旋压杯身，耳柄使用弯折铜条。"""
    g.box((x, y, z + 0.023), (0.114, 0.106, 0.046), "black")
    g.box((x, y - 0.054, z + 0.023), (0.087, 0.004, 0.025), "brass")
    g.profile(
        x,
        y,
        [
            (z + 0.045, 0.049),
            (z + 0.066, 0.032),
            (z + h * 0.37, 0.018),
            (z + h * 0.49, 0.024),
            (z + h * 0.62, 0.052),
            (z + h * 0.87, 0.064),
            (z + h * 0.94, 0.072),
            (z + h, 0.075),
            (z + h, 0.068),
            (z + h * 0.65, 0.045),
            (z + h * 0.54, 0.021),
        ],
        "gold",
        n=10,
    )
    for s in (-1, 1):
        path = [
            (x + s * r, y, z + t * h) for r, t in ((0.054, 0.64), (0.085, 0.72), (0.096, 0.89), (0.058, 0.86))
        ]
        if h > 0.32:
            a = V((x + s * 0.089, y - 0.004, z + h * 0.85))
            g.face(
                [
                    a - 0.009 * X,
                    a + 0.009 * X,
                    a + s * 0.018 * X - 0.19 * Z,
                    a + (s * 0.018 - 0.018) * X - 0.17 * Z,
                ],
                "red" if s > 0 else "q37_hall_blue",
            )
        for a, b in zip(path, path[1:]):
            g.tube(a, b, 0.0075, "gold", n=6, cap=False)
