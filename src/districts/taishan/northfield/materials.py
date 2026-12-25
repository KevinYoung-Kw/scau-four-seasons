# SPDX-License-Identifier: GPL-3.0-only
"""泰山 · 东区运动场北侧设施。除围网以米制 UV 展开，纹理均取世界米坐标。

色调参考补拍 664–747 和现场视频，颗粒、砖缝、丝径及屏幕分格是视觉估算。
"""
from __future__ import annotations

from math import sqrt

import bpy


def srgb_to_linear(hex_str: str) -> tuple[float, float, float, float]:
    h = hex_str.lstrip("#")
    vals = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255.0
        vals.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return (vals[0], vals[1], vals[2], 1.0)


class _Surface:
    """为每种材质单独建图。颜色常量统一用 sRGB，遮罩和物理参数保持线性。"""

    def __init__(self, name, color, roughness, metallic=0.0):
        self.mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
        self.mat.diffuse_color = srgb_to_linear(color)
        self.mat.use_nodes = True
        self.tree = self.mat.node_tree
        self.tree.nodes.clear()
        self.geom = self.node("ShaderNodeNewGeometry")
        self.pos = self.geom.outputs["Position"]
        self.bsdf = self.node("ShaderNodeBsdfPrincipled")
        self.set(self.bsdf, "Base Color", color)
        self.set(self.bsdf, "Roughness", roughness)
        self.set(self.bsdf, "Metallic", metallic)

    def node(self, kind, label=""):
        node = self.tree.nodes.new(kind)
        node.label = label
        return node

    def set(self, node, key, value):
        socket = node.inputs[key]
        if isinstance(value, bpy.types.NodeSocket):
            self.tree.links.new(value, socket)
        else:
            socket.default_value = srgb_to_linear(value) if isinstance(value, str) else value

    def finish(self, color=None, roughness=None, normal=None):
        for key, value in (("Base Color", color), ("Roughness", roughness), ("Normal", normal)):
            if value is not None:
                self.set(self.bsdf, key, value)
        out = self.node("ShaderNodeOutputMaterial")
        self.set(out, "Surface", self.bsdf.outputs["BSDF"])

        # 从输出向上游排版，共用节点放在所有使用者的左边。
        depths = {out: 0}
        pending = [out]
        while pending:
            node = pending.pop()
            for socket in node.inputs:
                for link in socket.links:
                    source = link.from_node
                    if depths.get(source, 0) <= depths[node]:
                        depths[source] = depths[node] + 1
                        pending.append(source)
        rows = {}
        for node, depth in depths.items():
            node.location = (640 - depth * 340, rows.get(depth, 0))
            rows[depth] = node.location.y - 520
        return self.mat

    def math(self, operation, a, b=None):
        node = self.node("ShaderNodeMath")
        node.operation = operation
        self.set(node, 0, a)
        if b is not None:
            self.set(node, 1, b)
        return node.outputs[0]

    def remap(self, value, lo, hi, start=0.0, end=1.0):
        node = self.node("ShaderNodeMapRange")
        node.clamp = True
        for i, param in enumerate((value, lo, hi, start, end)):
            self.set(node, i, param)
        return node.outputs["Result"]

    def mix(self, factor, a, b, mode="MIX"):
        node = self.node("ShaderNodeMix")
        node.data_type = "RGBA"
        node.blend_type = mode
        # ShaderNodeMix 的浮点、向量和颜色端口同名，只连接 RGBA 组。
        self.set(node, 0, factor)
        self.set(node, 6, a)
        self.set(node, 7, b)
        return node.outputs[2]

    def ramp(self, value, *stops):
        node = self.node("ShaderNodeValToRGB")
        elements = node.color_ramp.elements
        for i, (pos, color) in enumerate(stops):
            element = elements[i] if i < 2 else elements.new(pos)
            element.position = pos
            element.color = srgb_to_linear(color)
        self.set(node, "Fac", value)
        return node.outputs["Color"]

    def noise(self, scale, detail=3.0, stretch=None):
        vector = self.pos
        if stretch is not None:
            mapping = self.node("ShaderNodeVectorMath")
            mapping.operation = "MULTIPLY"
            self.set(mapping, 0, vector)
            self.set(mapping, 1, stretch)
            vector = mapping.outputs["Vector"]
        node = self.node("ShaderNodeTexNoise")
        self.set(node, "Vector", vector)
        self.set(node, "Scale", scale)
        self.set(node, "Detail", detail)
        self.set(node, "Roughness", 0.62)
        return node.outputs["Fac"]

    def bump(self, height, strength, distance, *, invert=False, normal=None):
        node = self.node("ShaderNodeBump")
        node.invert = invert
        self.set(node, "Height", height)
        self.set(node, "Strength", strength)
        self.set(node, "Distance", distance)
        if normal is not None:
            self.set(node, "Normal", normal)
        return node.outputs["Normal"]

    def xyz(self, vector):
        node = self.node("ShaderNodeSeparateXYZ")
        self.set(node, "Vector", vector)
        return node.outputs

    def facade(self):
        # 立面沿水平切向 (-ny, nx) 取米数，屏幕和折墙都无需硬编码朝向。
        # 上下盖面改用 XY，防止竖直投影把纹理拉成一道线。
        x, y, z = self.xyz(self.pos)
        nx, ny, nz = self.xyz(self.geom.outputs["True Normal"])
        along = self.math("SUBTRACT", self.math("MULTIPLY", nx, y), self.math("MULTIPLY", ny, x))
        uv = self.node("ShaderNodeCombineXYZ", "沿面距离 / 高度（米）")
        self.set(uv, "X", self.math("ADD", along, self.math("MULTIPLY", nz, x)))
        self.set(uv, "Y", self.math("ADD", z, self.math("MULTIPLY", nz, y)))
        return uv.outputs["Vector"]

    def brick(self, vector, colors, width, height, joint, *, scale=1.0, offset=0.5):
        node = self.node("ShaderNodeTexBrick")
        node.offset = offset
        node.offset_frequency = 2
        self.set(node, "Vector", vector)
        for key, color in zip(("Color1", "Color2", "Mortar"), colors):
            self.set(node, key, color)
        self.set(node, "Scale", scale)
        self.set(node, "Brick Width", width)
        self.set(node, "Row Height", height)
        self.set(node, "Mortar Size", joint)
        self.set(node, "Mortar Smooth", 0.55)
        return node.outputs["Color"], node.outputs["Fac"]


def _wire_mesh():
    g = _Surface("TS13 · 深绿黑链式铁丝网", "#1E2B24", 0.44, 0.58)
    try:
        g.mat.surface_render_method = 'DITHERED'
    except (AttributeError, TypeError):
        pass
    uv = g.node("ShaderNodeTexCoord", "UVMap · 沿网长与离地高度（米）")
    u, v, _ = g.xyz(uv.outputs["UV"])
    # PINGPONG 的周期是第二输入的两倍，|∇(u±v)| = √2。
    radius = 0.0055 * sqrt(2.0) / 2.0
    d1 = g.math("PINGPONG", g.math("ADD", u, v), 0.068 / 2)
    d2 = g.math("PINGPONG", g.math("SUBTRACT", u, v), 0.068 / 2)
    mask = g.math("MAXIMUM", g.math("LESS_THAN", d1, radius), g.math("LESS_THAN", d2, radius))
    g.set(g.bsdf, "Alpha", mask)
    profile = g.remap(g.math("MINIMUM", d1, d2), 0.0, radius, 1.0, 0.0)
    normal = g.bump(profile, 0.42, 0.0024)
    return g.finish(normal=g.bump(g.noise(210, 2), 0.035, 0.0006, normal=normal))


def _epdm(name, base, dark, light):
    g = _Surface(name, base, 0.82)
    # 747：以每粒独立的随机色选出少量白粒，叠一层破碎细胶粒。
    granules = g.node("ShaderNodeTexVoronoi", "EPDM 粗粒")
    g.set(granules, "Vector", g.pos)
    g.set(granules, "Scale", 180.0)
    seed = g.xyz(granules.outputs["Color"])[0]
    flecks = g.ramp(seed, (0.04, dark), (0.18, base), (0.83, base),
                    (0.94, light), (0.987, light), (0.998, "#E4ECED"))
    grit = g.noise(235, 2)
    color = g.mix(0.34, flecks, g.ramp(grit, (0.23, dark), (0.50, base), (0.77, light)))
    wear = g.noise(0.35, 5)
    color = g.mix(g.remap(wear, 0.29, 0.47, 0.27, 0.0), color, "#44443F")
    color = g.mix(g.remap(wear, 0.52, 0.74, 0.0, 0.19), color, light)
    relief = g.math("SUBTRACT", grit, g.math("MULTIPLY", granules.outputs["Distance"], 0.64))
    return g.finish(color, g.remap(wear, 0.30, 0.70, 0.72, 0.90), g.bump(relief, 0.38, 0.004))


def _masonry(*, wall):
    if wall:
        g = _Surface("TS13 · 校园围墙暗红砖墙", "#9D483E", 0.84)
        brick, seams = g.brick(g.facade(), ("#9D483E", "#8A3C33", "#C2BDB2"), 0.24, 0.065, 0.0035)
        runoff = g.noise(5, 4, (1, 1, 0.12))
        patina = g.remap(runoff, 0.47, 0.72, 0.0, 0.26)
        color = g.mix(patina, brick, "#504A3E", "MULTIPLY")
    else:
        g = _Surface("TS13 · 门区旧联锁红砖", "#9C5E50", 0.88)
        # t098–106：缩放后砖约 20 × 10 cm，灰沙淤积处削弱缝深。
        brick, seams = g.brick(g.pos, ("#9C5E50", "#846B60", "#7E7566"), 1.0, 0.50, 0.03, scale=5)
        dust = g.noise(0.85, 6)
        patina = g.remap(dust, 0.42, 0.65, 0.03, 0.85)
        color = g.mix(patina, brick, "#978772")
        seams = g.math("MULTIPLY", seams, g.math("SUBTRACT", 1.0, patina))
    grit = g.noise(125, 3)
    color = g.mix(g.remap(grit, 0.32, 0.69, 0.19, 0.0), color, "#615545", "MULTIPLY")
    normal = g.bump(grit, 0.16, 0.002)
    # Brick 的 Fac 在灰缝处为 1，反转高度让灰缝下凹。
    normal = g.bump(seams, 0.32, 0.007, invert=True, normal=normal)
    return g.finish(color, g.remap(patina, 0.0, 0.8, 0.83, 0.96), normal)


def _soil(name, lawn=False):
    g = _Surface(name, "#706049" if lawn else "#66533F", 0.94)
    patches = g.noise(1.45, 5)
    color = g.ramp(patches, (0.31, "#584735"), (0.55, "#746049"), (0.68, "#7A705E"))
    moss = g.remap(g.noise(3.6, 5), 0.54 if lawn else 0.62, 0.68 if lawn else 0.74)
    color = g.mix(moss, color, "#4E5E35")
    # 664 / 733：不连续的落叶碎斑与更细的表土颗粒共用一张高度场。
    litter = g.noise(32, 3, (1.0, 1.65, 1.0))
    leaves = g.remap(litter, 0.565, 0.61)
    color = g.mix(leaves, color, g.ramp(litter, (0.60, "#8B6D4B"), (0.73, "#C0A379")))
    grit = g.noise(135, 2)
    color = g.mix(g.remap(grit, 0.27, 0.57, 0.30, 0.0), color, "#4A392D", "MULTIPLY")
    relief = g.math("ADD", litter, g.math("MULTIPLY", 0.28, grit))
    return g.finish(color, g.remap(patches, 0.3, 0.7, 0.90, 0.98), g.bump(relief, 0.35, 0.013))


def _paint(name, base, metallic, coat):
    g = _Surface(name, base, 0.31, metallic)
    weather = g.noise(3.8)
    color = g.mix(g.remap(weather, 0.30, 0.64, 0.095, 0.0), base, "#8C8272", "MULTIPLY")
    peel = g.noise(320, 2)
    normal = g.bump(peel, 0.03, 0.0007)
    g.set(g.bsdf, "Coat Weight", coat)
    g.set(g.bsdf, "Coat Roughness", g.remap(peel, 0.27, 0.73, 0.19, 0.28))
    g.set(g.bsdf, "Coat Normal", normal)
    return g.finish(color, g.remap(weather, 0.31, 0.69, 0.38, 0.24), normal)


def _weathered(name, base, stain, roughness, metallic=0.0, *, grain=160, strength=0.08):
    """普通户外构件共用斑驳和细颗粒，分别调节积尘色、粗糙度和法线。"""
    g = _Surface(name, base, roughness, metallic)
    wear = g.noise(3.2, 4, (1, 1, 0.45))
    grit = g.noise(grain, 2)
    dirt = g.math("ADD", wear, g.math("MULTIPLY", grit, 0.32))
    amount = g.remap(dirt, 0.56, 0.91)
    color = g.mix(amount, base, stain)
    rough = g.remap(amount, 0.0, 1.0, roughness - 0.04, min(roughness + 0.12, 0.98))
    return g.finish(color, rough, g.bump(grit, strength, 0.002))


def _rail():
    g = _Surface("TS13 · 校园围墙金属栅栏", "#ABB0B1", 0.38, 0.74)
    brush = g.noise(420, 2, (1, 1, 0.035))
    color = g.ramp(brush, (0.25, "#91989A"), (0.75, "#BDC1C1"))
    return g.finish(color, g.remap(brush, 0.28, 0.72, 0.46, 0.29), g.bump(brush, 0.07, 0.0004))


def _screen():
    # t024 / 691：未点亮的灰褐屏。两层共用米制投影，每箱 20 × 20 个细格。
    g = _Surface("TS13 · 记分牌浅褐LED屏面", "#807462", 0.58, 0.10)
    uv = g.facade()
    panels, joints = g.brick(uv, ("#847968", "#807361", "#363536"), 0.64, 0.64, 0.004, offset=0)
    pixels, grid = g.brick(uv, ("#FFFFFF", "#F9F9F9", "#656465"), 0.032, 0.032, 0.0012, offset=0)
    color = g.mix(0.70, panels, pixels, "MULTIPLY")
    normal = g.bump(grid, 0.10, 0.0008, invert=True)
    return g.finish(color, normal=g.bump(joints, 0.18, 0.003, invert=True, normal=normal))


def _support():
    import config as C
    g = _Surface("TS13 · 记分牌深灰圆柱", "#404346", 0.52, 0.48)
    # 在本模块地坪上方约 60 cm 内加重柱脚溅水痕迹（自动跟随世界 Z_GROUND）。
    z = g.xyz(g.pos)[2]
    z0 = C.Z_GROUND + 0.05
    splash = g.remap(z, z0, z0 + 0.60, 0.62, 0.08)
    streaks = g.noise(13, 4, (1, 1, 0.14))
    amount = g.math("MULTIPLY", splash, g.remap(streaks, 0.35, 0.65))
    color = g.mix(amount, "#404346", "#736555")
    return g.finish(color, g.remap(amount, 0.0, 0.6, 0.49, 0.74), g.bump(streaks, 0.12, 0.004))


def _louver():
    g = _Surface("TS13 · 记分牌侧散热百叶", "#ADB2B6", 0.42, 0.59)
    z = g.xyz(g.pos)[2]
    blade = g.math("FRACT", g.math("MULTIPLY", z, 55.0))
    color = g.ramp(blade, (0.08, "#363D42"), (0.30, "#A4AAAC"), (0.88, "#C7CBCD"), (0.98, "#52595D"))
    return g.finish(color, normal=g.bump(blade, 0.58, 0.009))


def _bark(lime=False):
    name = "TS13 · 树干下部刷白漆代理" if lime else "TS13 · 现场树干代理"
    g = _Surface(name, "#CFCBC0" if lime else "#4C3B2B", 0.91)
    # 刷白段和裸露段使用同一组纵向沟纹，石灰剥脱时露出下层树皮。
    ridges = g.noise(19, 5, (1, 1, 0.16))
    grain = g.noise(105, 3, (1, 1, 0.36))
    color = g.ramp(ridges, (0.33, "#30261F"), (0.51, "#514133"), (0.70, "#807261"))
    if lime:
        flakes = g.math("ADD", g.noise(6, 5), g.math("MULTIPLY", 0.26, ridges))
        coverage = g.remap(flakes, 0.50, 0.59)
        limewash = g.ramp(grain, (0.30, "#ADA899"), (0.70, "#DBD8CD"))
        color = g.mix(coverage, color, limewash)
    normal = g.bump(grain, 0.23, 0.003)
    return g.finish(color, normal=g.bump(ridges, 0.40, 0.022, normal=normal))


def _canopy():
    g = _Surface("TS13 · 现场树冠代理", "#365B2A", 0.86)
    clusters = g.noise(1.6, 4)
    leaves = g.noise(24, 2)
    color = g.ramp(clusters, (0.29, "#223D23"), (0.51, "#365B2A"), (0.73, "#718241"))
    color = g.mix(g.remap(leaves, 0.31, 0.69, 0.62, 0.0), color, "#516439", "MULTIPLY")
    return g.finish(color, g.remap(leaves, 0.3, 0.7, 0.93, 0.71), g.bump(leaves, 0.35, 0.025))


def build_palette() -> dict[str, bpy.types.Material]:
    """沿用北侧设施的材质键和 Blender 数据块名称，重复运行时原位重建节点。"""
    return {
        # 地面与排水
        "trackside_blue": _epdm("TS13 · 灰蓝跑道缓冲带", "#5B7692", "#33495F", "#91A7BC"),
        "rubber_blue": _epdm("TS13 · 蓝色弹性铺地", "#338CC7", "#155183", "#7EC0E1"),
        "drain_blue": _weathered("TS13 · 蓝色拼装排水格栅", "#38689A", "#495760", 0.59, 0.14),
        "drain_dark": _weathered("TS13 · 深色金属排水格栅", "#3C3936", "#715340", 0.62, 0.53, strength=0.18),
        "drain_trench": _weathered("TS13 · 排水沟暗腔", "#16191A", "#28261F", 0.89),
        "concrete": _weathered("TS13 · 混凝土压边", "#B2AEA4", "#817969", 0.84, grain=95, strength=0.23),
        "brick_paver": _masonry(wall=False),
        "earth": _soil("TS13 · 树带自然泥土落叶"),
        "lawn_earth": _soil("TS13 · 西侧枯叶疏草地", lawn=True),

        # 健身器材
        "green_steel": _paint("TS13 · 深绿色健身器材", "#12583F", 0.24, 0.38),
        "fitness_metal": _paint("TS13 · 健身架浅钢色横档", "#C8CAC6", 0.63, 0.30),
        "white_cap": _paint("TS13 · 器材白色防雨帽与圆盘", "#DFDFD8", 0.06, 0.27),
        "disc_yellow": _paint("TS13 · 米黄色健身圆盘", "#C5AE6A", 0.12, 0.29),

        # 围网与门区
        "steel": _weathered("TS13 · 黑色围网钢构", "#232826", "#513C32", 0.46, 0.58),
        "wire_mesh": _wire_mesh(),
        "bin_body": _paint("TS13 · 门区浅蓝垃圾桶", "#79C0C4", 0.04, 0.25),
        "bin_opening": _weathered("TS13 · 垃圾桶深色投口", "#171C1E", "#272D2D", 0.85),
        "sign_blue": _weathered("TS13 · 球场管理牌蓝底", "#1E4686", "#405E8D", 0.38, 0.10, strength=0.025),
        "sign_white": _weathered("TS13 · 管理牌白色文字条", "#E8ECEB", "#C0C1B6", 0.46, strength=0.02),
        "sign_frame": _weathered("TS13 · 管理牌边框", "#1E2226", "#3C3C37", 0.45, 0.55),
        "elec_box": _weathered("TS13 · 围网旁灰白配电箱", "#C5C8C4", "#999B92", 0.44, 0.30, strength=0.04),

        # 户外大屏与高杆
        "scoreboard_face": _screen(),
        "scoreboard_side": _weathered("TS13 · 记分牌深灰箱体", "#25292D", "#393C3E", 0.46, 0.52),
        "scoreboard_louver": _louver(),
        "scoreboard_support": _support(),
        "pole_white": _paint("TS13 · 大屏旁白色高灯杆", "#E3E5E1", 0.22, 0.28),

        # 校园围墙和可替换树木代理
        "wall_brick": _masonry(wall=True),
        "wall_stripe": _weathered("TS13 · 校园围墙白色腰线", "#DAD9D2", "#B3AEA1", 0.79, grain=210, strength=0.14),
        "wall_rail": _rail(),
        "tree_trunk": _bark(),
        "tree_lime": _bark(lime=True),
        "tree_canopy": _canopy(),
    }
