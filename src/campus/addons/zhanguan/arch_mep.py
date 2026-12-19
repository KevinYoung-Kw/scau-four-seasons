# SPDX-License-Identifier: GPL-3.0-only
"""启林 37 栋首层社区空间 · M6 空调、桌扇、门窗五金与板式家具精细化模块。

以只读基线工程为底，对西/北/东三台壁挂分体空调与管槽、维修台桌扇、
正门玻璃门五金（拉手/门夹/底锁/磁力锁/读卡器）、后门木门框与门扇执手、
以及维修家具/四拼桌/接待桌进行高精建模与材质升级，严格锁定台面高程与落地接触。
"""

import argparse
from math import cos, pi, sin, tau
from pathlib import Path
import random
import sys

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector
import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from surfaces import place  # noqa: E402

PATH_KEY = "部件路径"
GRAIN_UV = "木纹 · 米制"
MAT_PREFIX = "机电 · "

# 四组保留验证机位（帧 70–73），聚焦空调/后门、桌扇/矮柜、正门五金、四拼桌细节
ARCH_MEP_CAMERAS = [
    (70, "70 · 北墙空调与后门执手细节", (-1.82, 7.18, 1.84), (-1.64, 8.76, 1.84), 28.0, 11.0),
    (71, "71 · 维修台桌扇与矮柜五金", (-2.12, 3.66, 1.06), (-3.32, 4.18, 0.86), 34.0, 11.0),
    (72, "72 · 正门不锈钢拉手门夹与读卡器", (1.48, -1.24, 1.24), (1.38, -0.02, 1.12), 38.0, 11.0),
    (73, "73 · 四拼桌封边桌腿与矮柜细节", (-0.74, 5.10, 0.72), (-1.74, 5.60, 0.56), 32.0, 11.0),
]


# ---------------------------------------------------------------------------
# 1. 材质体系（所有新建材质均以「机电 · 」为前缀，仅只读调用既有「启林 37 · *」节点组）
# ---------------------------------------------------------------------------


def _new_mat(short_name):
    """创建或重建带「机电 · 」前缀的材质，保证节点树洁净。"""
    full_name = MAT_PREFIX + short_name
    mat = bpy.data.materials.get(full_name)
    if mat is None:
        mat = bpy.data.materials.new(full_name)
    tree = mat.node_tree
    tree.nodes.clear()
    out = tree.nodes.new("ShaderNodeOutputMaterial")
    bs = tree.nodes.new("ShaderNodeBsdfPrincipled")
    tree.links.new(bs.outputs["BSDF"], out.inputs["Surface"])
    return mat, tree, bs


def _make_group_mat(
    short_name,
    group_kind,
    rgb,
    rough,
    bump_mm,
    *,
    metallic=0.0,
    coat=0.0,
    ior=1.49,
    aniso=0.0,
    brush_axis=None,
    use_wood_uv=False,
    bevel_mm=0.0,
):
    """只读调用场景既有「启林 37 · <group_kind>」节点组构建精细材质。"""
    mat, tree, bs = _new_mat(short_name)
    link = tree.links.new
    mat.diffuse_color = (*rgb, 1.0)
    mat.roughness = rough
    mat.metallic = metallic
    bs.inputs["Metallic"].default_value = metallic
    bs.inputs["Coat Weight"].default_value = coat
    bs.inputs["IOR"].default_value = ior
    if aniso > 0.0:
        bs.inputs["Anisotropic"].default_value = aniso

    group = bpy.data.node_groups.get("启林 37 · " + group_kind)
    if group is not None:
        layer = tree.nodes.new("ShaderNodeGroup")
        layer.node_tree = group
        layer.label = group_kind + " · 只读引用"
        if use_wood_uv:
            uv_node = tree.nodes.new("ShaderNodeUVMap")
            uv_node.uv_map = GRAIN_UV
            pos_out = uv_node.outputs["UV"]
        else:
            pos_out = tree.nodes.new("ShaderNodeTexCoord").outputs["Object"]
            if brush_axis is not None:
                # 沿拉丝主轴压缩采样频率形成细长金属拉丝纹路
                scale_vec = tuple(0.03 if i == brush_axis else 1.0 for i in range(3))
                vm = tree.nodes.new("ShaderNodeVectorMath")
                vm.operation = "MULTIPLY"
                vm.inputs[1].default_value = scale_vec
                link(pos_out, vm.inputs[0])
                pos_out = vm.outputs[0]
                tan = tree.nodes.new("ShaderNodeVectorTransform")
                tan.vector_type = "VECTOR"
                tan.convert_from, tan.convert_to = "OBJECT", "WORLD"
                tan.inputs[0].default_value = tuple(float(i == brush_axis) for i in range(3))
                link(tan.outputs[0], bs.inputs["Tangent"])
        layer.inputs["基色"].default_value = (*rgb, 1.0)
        layer.inputs["粗糙度"].default_value = rough
        layer.inputs["起伏 mm"].default_value = bump_mm
        link(pos_out, layer.inputs["坐标 m"])
        link(layer.outputs[0], bs.inputs["Base Color"])
        link(layer.outputs[1], bs.inputs["Roughness"])
        normal_out = layer.outputs[2]
        if bevel_mm > 0.0:
            bev = tree.nodes.new("ShaderNodeBevel")
            bev.samples = 3
            bev.inputs["Radius"].default_value = bevel_mm * 0.001
            link(normal_out, bev.inputs["Normal"])
            normal_out = bev.outputs[0]
        link(normal_out, bs.inputs["Normal"])
        if coat > 0.0:
            link(normal_out, bs.inputs["Coat Normal"])
            link(layer.outputs[1], bs.inputs["Coat Roughness"])
    else:
        bs.inputs["Base Color"].default_value = (*rgb, 1.0)
        bs.inputs["Roughness"].default_value = rough
    place(tree)
    return mat


def _make_wrap_pipe_mat(short_name, rgb):
    """保温管包扎带材质：带斜向波纹缠绕凹凸，模拟空调扎带纹理。"""
    mat, tree, bs = _new_mat(short_name)
    link = tree.links.new
    mat.diffuse_color = (*rgb, 1.0)
    mat.roughness = 0.48
    bs.inputs["Base Color"].default_value = (*rgb, 1.0)
    bs.inputs["Roughness"].default_value = 0.48
    bs.inputs["Specular IOR Level"].default_value = 0.42
    tc = tree.nodes.new("ShaderNodeTexCoord")
    wave = tree.nodes.new("ShaderNodeTexWave")
    wave.wave_type = "BANDS"
    wave.bands_direction = "DIAGONAL"
    wave.wave_profile = "SAW"
    wave.inputs["Scale"].default_value = 34.0
    wave.inputs["Distortion"].default_value = 0.35
    wave.inputs["Detail"].default_value = 1.5
    link(tc.outputs["Object"], wave.inputs["Vector"])
    ramp = tree.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (*(c * 0.88 for c in rgb), 1.0)
    ramp.color_ramp.elements[1].color = (*(min(1.0, c * 1.04) for c in rgb), 1.0)
    link(wave.outputs["Fac"], ramp.inputs["Fac"])
    link(ramp.outputs["Color"], bs.inputs["Base Color"])
    bump = tree.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.32
    bump.inputs["Distance"].default_value = 0.0008
    link(wave.outputs["Fac"], bump.inputs["Height"])
    link(bump.outputs["Normal"], bs.inputs["Normal"])
    place(tree)
    return mat


def _make_emissive_mat(short_name, base_rgb, emit_rgb, strength, rough=0.14):
    """微亮指示窗/状态灯材质。"""
    mat, tree, bs = _new_mat(short_name)
    mat.diffuse_color = (*emit_rgb, 1.0)
    mat.roughness = rough
    bs.inputs["Base Color"].default_value = (*base_rgb, 1.0)
    bs.inputs["Roughness"].default_value = rough
    bs.inputs["Emission Color"].default_value = (*emit_rgb, 1.0)
    bs.inputs["Emission Strength"].default_value = strength
    place(tree)
    return mat


def _make_glossy_dark_mat(short_name, rgb=(0.012, 0.014, 0.018), rough=0.06, coat=0.65):
    """读卡器与空调数显窗深色高光亚克力/黑玻璃面板。"""
    mat, tree, bs = _new_mat(short_name)
    mat.diffuse_color = (*rgb, 1.0)
    mat.roughness = rough
    bs.inputs["Base Color"].default_value = (*rgb, 1.0)
    bs.inputs["Roughness"].default_value = rough
    bs.inputs["IOR"].default_value = 1.52
    bs.inputs["Coat Weight"].default_value = coat
    bs.inputs["Coat Roughness"].default_value = 0.03
    place(tree)
    return mat


def build_palette():
    """构建本模块独占材质表（全量以「机电 · 」前缀命名）。"""
    return {
        # 空调与管槽
        "ac_body": _make_group_mat(
            "空调珠光白壳", "磨砂壳", (0.745, 0.725, 0.680), 0.31, 0.018, coat=0.16, bevel_mm=0.6
        ),
        "ac_louver": _make_group_mat(
            "空调导风百叶", "磨砂壳", (0.715, 0.695, 0.650), 0.36, 0.020, coat=0.08
        ),
        "ac_cavity": _make_group_mat(
            "空调风道暗腔", "磨砂壳", (0.026, 0.028, 0.033), 0.62, 0.025
        ),
        "ac_trim": _make_group_mat(
            "空调银饰线", "拉丝金属", (0.62, 0.63, 0.65), 0.22, 0.010, metallic=1.0, aniso=0.38, brush_axis=0
        ),
        "ac_glass": _make_glossy_dark_mat("空调数显窗镜", (0.015, 0.017, 0.022), 0.07, 0.55),
        "ac_led": _make_emissive_mat("空调暖白数显", (0.95, 0.90, 0.78), (1.0, 0.93, 0.78), 1.8),
        "pipe_duct": _make_group_mat(
            "冷媒管槽白塑", "磨砂壳", (0.775, 0.760, 0.738), 0.43, 0.024, coat=0.05
        ),
        "pipe_clamp": _make_group_mat(
            "管槽固定卡箍", "磨砂壳", (0.640, 0.635, 0.618), 0.42, 0.022
        ),
        "pipe_wrap": _make_wrap_pipe_mat("保温管包扎带", (0.745, 0.735, 0.710)),
        "cable_black": _make_group_mat(
            "空调电源护套线", "橡胶", (0.022, 0.024, 0.028), 0.58, 0.040, ior=1.43
        ),
        # 维修台桌扇
        "fan_shell": _make_group_mat(
            "桌扇灰白壳", "磨砂壳", (0.835, 0.822, 0.790), 0.34, 0.020, coat=0.10
        ),
        "fan_grille": _make_group_mat(
            "桌扇浅灰网罩", "喷粉钢", (0.680, 0.685, 0.690), 0.36, 0.025, metallic=0.12
        ),
        "fan_stem": _make_group_mat(
            "桌扇支管", "磨砂壳", (0.495, 0.490, 0.485), 0.32, 0.018, coat=0.14
        ),
        "fan_blade": _make_group_mat(
            "桌扇灰蓝扇叶", "磨砂壳", (0.310, 0.365, 0.440), 0.28, 0.015, coat=0.16
        ),
        "fan_button": _make_group_mat(
            "桌扇按键", "磨砂壳", (0.140, 0.148, 0.160), 0.35, 0.018
        ),
        # 金属五金与门禁
        "ss_brushed": _make_group_mat(
            "拉丝不锈钢", "拉丝金属", (0.585, 0.592, 0.600), 0.25, 0.012,
            metallic=1.0, aniso=0.44, brush_axis=2, bevel_mm=0.35,
        ),
        "ss_brushed_x": _make_group_mat(
            "拉丝不锈钢横纹", "拉丝金属", (0.585, 0.592, 0.600), 0.26, 0.012,
            metallic=1.0, aniso=0.42, brush_axis=0, bevel_mm=0.35,
        ),
        "chrome_polish": _make_group_mat(
            "抛光铬钢", "抛光金属", (0.710, 0.720, 0.735), 0.15, 0.006,
            metallic=1.0, aniso=0.18, brush_axis=2,
        ),
        "alu_brushed": _make_group_mat(
            "拉丝阳极铝", "拉丝金属", (0.525, 0.540, 0.555), 0.29, 0.012,
            metallic=1.0, aniso=0.40, brush_axis=0, bevel_mm=0.35,
        ),
        "mag_core": _make_group_mat(
            "电磁铁吸面", "拉丝金属", (0.210, 0.218, 0.232), 0.35, 0.015,
            metallic=0.95, aniso=0.30, brush_axis=0,
        ),
        "brass_core": _make_group_mat(
            "铜质锁芯", "拉丝金属", (0.760, 0.575, 0.235), 0.26, 0.010,
            metallic=1.0, aniso=0.25, brush_axis=2,
        ),
        "rubber_black": _make_group_mat(
            "黑色防滑胶垫", "橡胶", (0.018, 0.019, 0.022), 0.68, 0.045, ior=1.425
        ),
        "reader_glass": _make_glossy_dark_mat("读卡器黑玻璃", (0.010, 0.012, 0.016), 0.055, 0.68),
        "reader_body": _make_group_mat(
            "读卡器黑壳", "磨砂壳", (0.020, 0.022, 0.026), 0.44, 0.024
        ),
        "led_green": _make_emissive_mat("门禁绿光指示", (0.14, 0.85, 0.26), (0.18, 0.98, 0.34), 2.2),
        "led_ring": _make_emissive_mat("读卡器微光圈", (0.15, 0.72, 0.55), (0.20, 0.90, 0.68), 1.6),
        "steel_frame": _make_group_mat(
            "喷粉钢桌架", "喷粉钢", (0.0561, 0.0666, 0.0685), 0.406, 0.045, bevel_mm=0.45
        ),
        # 木作与板式家具（只读调用「启林 37 · 浅木」「启林 37 · 深木」+ 「木纹 · 米制」UV）
        "wood_bench": _make_group_mat(
            "浅木维修台面", "浅木", (0.5149, 0.2918, 0.1119), 0.365, 0.96, coat=0.115, use_wood_uv=True
        ),
        "wood_desk": _make_group_mat(
            "浅木工作桌面", "浅木", (0.685, 0.447, 0.209), 0.365, 0.96, coat=0.115, use_wood_uv=True
        ),
        "wood_cab_body": _make_group_mat(
            "浅木矮柜柜体", "浅木", (0.5149, 0.2918, 0.1119), 0.365, 0.96, coat=0.115, use_wood_uv=True
        ),
        "wood_cab_front": _make_group_mat(
            "浅木柜门抽面", "浅木", (0.5841, 0.3325, 0.1356), 0.447, 0.96, coat=0.115, use_wood_uv=True
        ),
        "wood_edge": _make_group_mat(
            "浅木封边带", "浅木", (0.575, 0.355, 0.155), 0.340, 0.32, coat=0.150, use_wood_uv=True
        ),
        "wood_dark_door": _make_group_mat(
            "深木后门扇", "深木", (0.2384, 0.0844, 0.0578), 0.340, 0.085, coat=0.190, use_wood_uv=True
        ),
        "wood_dark_trim": _make_group_mat(
            "深木门框与线槽", "深木", (0.162, 0.0561, 0.0296), 0.340, 0.085, coat=0.190, use_wood_uv=True
        ),
        "white_cab_body": _make_group_mat(
            "白色抽屉柜体", "磨砂壳", (0.807, 0.7991, 0.7379), 0.42, 0.024, coat=0.06
        ),
        "white_cab_front": _make_group_mat(
            "白色抽屉面板", "磨砂壳", (0.9131, 0.8879, 0.7682), 0.34, 0.020, coat=0.10
        ),
        "cab_cavity": _make_group_mat(
            "柜内暗缝", "磨砂壳", (0.032, 0.028, 0.025), 0.76, 0.030
        ),
    }


# ---------------------------------------------------------------------------
# 2. 通用高精度几何构建器（零零面积面、自动法线校验、严格保持包围盒锁）
# ---------------------------------------------------------------------------


def _apply_wood_uv(mesh, seed_str, kind="浅木"):
    """按长边方向生成「木纹 · 米制」UV，兼容「启林 37 · 浅木/深木」节点组。"""
    layer = mesh.uv_layers.get(GRAIN_UV) or mesh.uv_layers.new(name=GRAIN_UV, do_init=False)
    rng = random.Random(seed_str)
    du, dv = rng.random(), rng.random()
    for poly in mesh.polygons:
        pts = [mesh.vertices[i].co for i in poly.vertices]
        edges = [a - b for a, b in zip(pts, pts[1:] + pts[:1])]
        longest = max(edges, key=lambda e: e.length_squared)
        if longest.length_squared < 1e-12:
            u = Vector((1.0, 0.0, 0.0))
        else:
            u = longest.normalized()
        if u[max(range(3), key=lambda j: abs(u[j]))] < 0.0:
            u.negate()
        v = poly.normal.cross(u)
        if kind == "深木":
            u, v = v, -u
        for loop_idx, pt in zip(poly.loop_indices, pts):
            layer.uv[loop_idx].vector = (pt.dot(u) + du, pt.dot(v) + dv)


class MeshBuilder:
    """基于 bmesh 的精细装配体网格构造器。"""

    def __init__(self):
        self.bm = bmesh.new()
        self.slots = []

    def slot(self, key):
        if key not in self.slots:
            self.slots.append(key)
        return self.slots.index(key)

    def add_box(self, mn, mx, mat_key, *, bevel=0.0, segs=2, smooth=False):
        """在严格包围盒 mn..mx 内生成长方体（可选保界倒角，不越出 mn..mx）。"""
        x0, y0, z0 = mn
        x1, y1, z1 = mx
        dx, dy, dz = x1 - x0, y1 - y0, z1 - z0
        if dx <= 1e-6 or dy <= 1e-6 or dz <= 1e-6:
            return
        idx = self.slot(mat_key)
        center = Vector(((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5))
        scale_mat = Matrix.Diagonal((dx, dy, dz, 1.0))
        ret = bmesh.ops.create_cube(self.bm, size=1.0, matrix=Matrix.Translation(center) @ scale_mat)
        verts = ret["verts"]
        faces = list({f for v in verts for f in v.link_faces})
        edges = list({e for v in verts for e in v.link_edges})
        if bevel > 0.0:
            r = min(bevel, dx * 0.42, dy * 0.42, dz * 0.42)
            if r > 1e-5:
                bev = bmesh.ops.bevel(
                    self.bm,
                    geom=edges,
                    offset=r,
                    offset_type="OFFSET",
                    segments=segs,
                    profile=0.5,
                    affect="EDGES",
                    clamp_overlap=True,
                )
                faces = list(set(faces) | set(bev["faces"]))
        for f in faces:
            if f.is_valid:
                f.material_index = idx
                f.smooth = smooth

    def add_board(self, mn, mx, face_mat, edge_mat, *, bevel=0.0016, segs=2, main_axis=2):
        """生成带 1.5–2 mm 真实封边倒角的板式家具板材，严格锁死 mn..mx 极值。"""
        x0, y0, z0 = mn
        x1, y1, z1 = mx
        dx, dy, dz = x1 - x0, y1 - y0, z1 - z0
        f_idx = self.slot(face_mat)
        e_idx = self.slot(edge_mat)
        center = Vector(((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5))
        ret = bmesh.ops.create_cube(
            self.bm,
            size=1.0,
            matrix=Matrix.Translation(center) @ Matrix.Diagonal((dx, dy, dz, 1.0)),
        )
        verts = ret["verts"]
        edges = list({e for v in verts for e in v.link_edges})
        faces = list({f for v in verts for f in v.link_faces})
        r = min(bevel, dx * 0.38, dy * 0.38, dz * 0.38)
        if r > 1e-5:
            bev = bmesh.ops.bevel(
                self.bm,
                geom=edges,
                offset=r,
                offset_type="OFFSET",
                segments=segs,
                profile=0.55,
                affect="EDGES",
                clamp_overlap=True,
            )
            faces = list(set(faces) | set(bev["faces"]))
        for f in faces:
            if not f.is_valid:
                continue
            f.normal_update()
            # 主饰面（法线沿板厚主轴）赋板面木纹材质，四周封边与倒角赋封边带材质
            is_face = abs(f.normal[main_axis]) > 0.85
            f.material_index = f_idx if is_face else e_idx
            f.smooth = not is_face

    def add_loft(self, rings, mat_key, *, loop=False, cap_start=True, cap_end=True, smooth=True):
        """由三维顶点环序列放样封闭网格。"""
        idx = self.slot(mat_key)
        n = len(rings[0])
        v_rings = [[self.bm.verts.new(Vector(p)) for p in ring] for ring in rings]
        count = len(v_rings) if loop else len(v_rings) - 1
        for j in range(count):
            a = v_rings[j]
            b = v_rings[(j + 1) % len(v_rings)]
            for i in range(n):
                k = (i + 1) % n
                try:
                    f = self.bm.faces.new((a[i], a[k], b[k], b[i]))
                    f.material_index = idx
                    f.smooth = smooth
                except ValueError:
                    pass
        if not loop:
            if cap_start:
                try:
                    f = self.bm.faces.new(tuple(reversed(v_rings[0])))
                    f.material_index = idx
                    f.smooth = False
                except ValueError:
                    pass
            if cap_end:
                try:
                    f = self.bm.faces.new(tuple(v_rings[-1]))
                    f.material_index = idx
                    f.smooth = False
                except ValueError:
                    pass

    def add_lathe(self, origin, axis, profile, mat_key, *, segs=28, smooth=True, cap_start=True, cap_end=True):
        """绕任意轴线回转生成车削件；profile 为 [(h, r), ...] 序列。"""
        org = Vector(origin)
        ax = Vector(axis).normalized()
        ref = Vector((0.0, 0.0, 1.0)) if abs(ax.z) < 0.9 else Vector((1.0, 0.0, 0.0))
        u = ax.cross(ref).normalized()
        v = ax.cross(u).normalized()
        ang = np.linspace(0.0, tau, segs, endpoint=False)  # 构造均匀圆周角度数组用于回转截面采样
        ca = np.cos(ang)  # 计算回转截面圆周余弦分量
        sa = np.sin(ang)  # 计算回转截面圆周正弦分量
        dirs = [u * float(c) + v * float(s) for c, s in zip(ca, sa)]
        rings = []
        for h, r in profile:
            rr = max(r, 1e-4)
            center = org + ax * h
            rings.append([center + d * rr for d in dirs])
        self.add_loft(rings, mat_key, loop=False, cap_start=cap_start, cap_end=cap_end, smooth=smooth)

    def add_cylinder(self, p0, p1, r0, r1=None, mat_key="", *, segs=24, cap_bevel=0.0, smooth=True):
        """在 p0 到 p1 之间生成带可选端面倒角的圆柱/圆台。"""
        a, b = Vector(p0), Vector(p1)
        vec = b - a
        length = vec.length
        if length < 1e-6:
            return
        r1 = r0 if r1 is None else r1
        ax = vec / length
        if cap_bevel > 0.0 and length > 2.5 * cap_bevel:
            cb = min(cap_bevel, r0 * 0.45, r1 * 0.45)
            prof = [
                (0.0, max(r0 - cb, 1e-4)),
                (cb, r0),
                (length - cb, r1),
                (length, max(r1 - cb, 1e-4)),
            ]
        else:
            prof = [(0.0, r0), (length, r1)]
        self.add_lathe(a, ax, prof, mat_key, segs=segs, smooth=smooth)

    def add_tube(self, pts, radius, mat_key, *, segs=16, rx=None, ry=None, loop=False, cap=True, smooth=True):
        """采用平行输运标架沿三维路径扫掠圆管或椭圆/超椭圆管。"""
        p_list = [Vector(p) for p in pts]
        m = len(p_list)
        if m < 2:
            return
        tangents = []
        for i in range(m):
            if loop:
                t = (p_list[(i + 1) % m] - p_list[(i - 1) % m])
            elif i == 0:
                t = p_list[1] - p_list[0]
            elif i == m - 1:
                t = p_list[-1] - p_list[-2]
            else:
                t = (p_list[i] - p_list[i - 1]).normalized() + (p_list[i + 1] - p_list[i]).normalized()
            tangents.append(t.normalized() if t.length > 1e-8 else Vector((0.0, 0.0, 1.0)))

        t0 = tangents[0]
        ref = Vector((0.0, 0.0, 1.0)) if abs(t0.z) < 0.9 else Vector((1.0, 0.0, 0.0))
        u = t0.cross(ref).normalized()
        v = t0.cross(u).normalized()

        ang = np.linspace(0.0, tau, segs, endpoint=False)  # 生成管截面的均匀极角序列
        ca = np.cos(ang)  # 计算管截面局部主轴余弦权重
        sa = np.sin(ang)  # 计算管截面局部副轴正弦权重

        rings = []
        for i, (center, t_cur) in enumerate(zip(p_list, tangents)):
            if i > 0:
                t_prev = tangents[i - 1]
                rot_axis = t_prev.cross(t_cur)
                sin_a = rot_axis.length
                cos_a = max(-1.0, min(1.0, t_prev.dot(t_cur)))
                if sin_a > 1e-7:
                    angle = np.arctan2(sin_a, cos_a)  # 计算相邻切向夹角以最小扭转输运法架
                    q = Matrix.Rotation(float(angle), 3, rot_axis / sin_a)
                    u = (q @ u).normalized()
                    v = t_cur.cross(u).normalized()
            frac = i / max(m - 1, 1)
            r_base = radius(frac) if callable(radius) else radius
            a_rad = (rx(frac) if callable(rx) else rx) if rx is not None else r_base
            b_rad = (ry(frac) if callable(ry) else ry) if ry is not None else r_base
            ring = [center + u * (a_rad * float(c)) + v * (b_rad * float(s)) for c, s in zip(ca, sa)]
            rings.append(ring)
        self.add_loft(rings, mat_key, loop=loop, cap_start=cap, cap_end=cap, smooth=smooth)

    def add_extrude_2d(self, profile_uv, origin, u_vec, v_vec, extrude_vec, mat_key, *, smooth=True, cap=True):
        """将二维闭合截面沿 extrude_vec 拉伸成三维实体。"""
        org = Vector(origin)
        u, v, e = Vector(u_vec), Vector(v_vec), Vector(extrude_vec)
        r0 = [org + u * float(pu) + v * float(pv) for pu, pv in profile_uv]
        r1 = [p + e for p in r0]
        self.add_loft([r0, r1], mat_key, loop=False, cap_start=cap, cap_end=cap, smooth=smooth)

    def transform(self, mat4):
        """将当前构建器内全部几何执行齐次变换。"""
        bmesh.ops.transform(self.bm, matrix=mat4, verts=self.bm.verts)

    def finalize_into(self, obj, palette, *, wood_kind=None):
        """写出干净校验后的网格并替换目标对象数据，完整保留父子、变换与部件路径。"""
        # 清理退化零面积面并统一外法线
        bmesh.ops.recalc_face_normals(self.bm, faces=list(self.bm.faces))
        bad_faces = [f for f in self.bm.faces if f.calc_area() < 1e-10]
        if bad_faces:
            bmesh.ops.delete(self.bm, geom=bad_faces, context="FACES")

        old_mesh = obj.data
        new_mesh = bpy.data.meshes.new(obj.name + " · 机电网格")
        self.bm.to_mesh(new_mesh)
        self.bm.free()

        for key in self.slots:
            new_mesh.materials.append(palette[key])
        if wood_kind is not None:
            _apply_wood_uv(new_mesh, obj.get(PATH_KEY, obj.name), kind=wood_kind)
        new_mesh.validate(verbose=False)
        new_mesh.update()

        obj.data = new_mesh
        new_mesh.name = obj.name
        if old_mesh and old_mesh.users == 0:
            bpy.data.meshes.remove(old_mesh)
        return len(new_mesh.vertices), len(new_mesh.polygons)


def _rounded_polyline(pts, radius, steps=8):
    """在折线拐角处插入相切圆弧过渡点。"""
    vecs = [Vector(p) for p in pts]
    if len(vecs) < 3:
        return vecs
    out = [vecs[0]]
    for a, b, c in zip(vecs, vecs[1:], vecs[2:]):
        ab, cb = a - b, c - b
        la, lc = ab.length, cb.length
        if la < 1e-6 or lc < 1e-6:
            out.append(b)
            continue
        u, v = ab / la, cb / lc
        r = min(radius, la * 0.45, lc * 0.45)
        dot_uv = max(-0.999, min(0.999, u.dot(v)))
        if dot_uv < -0.995:
            out.append(b)
            continue
        bis = (u + v)
        if bis.length < 1e-6:
            out.append(b)
            continue
        # 依据切距反算圆弧圆心与起止切点
        sin_half = ((1.0 - dot_uv) * 0.5) ** 0.5
        cos_half = ((1.0 + dot_uv) * 0.5) ** 0.5
        t_dist = r * cos_half / max(sin_half, 1e-4)
        t_dist = min(t_dist, la * 0.45, lc * 0.45)
        p_start = b + u * t_dist
        p_end = b + v * t_dist
        # 使用二次贝塞尔近似切向平滑圆角，保证曲率连续无自交
        t_arr = np.linspace(0.0, 1.0, steps + 1)  # 生成圆角参数采样点 [0, 1]
        for t in t_arr:
            ft = float(t)
            pt = p_start * ((1.0 - ft) ** 2) + b * (2.0 * (1.0 - ft) * ft) + p_end * (ft ** 2)
            out.append(pt)
    out.append(vecs[-1])
    return out


# ---------------------------------------------------------------------------
# 3. 三台壁挂分体空调（共用 1 套高质量原型）与冷媒管槽/保温管线
# ---------------------------------------------------------------------------


def _build_ac_prototype_body(width, depth, height):
    """构建标准坐标下壁挂分体空调主机原型：宽沿 X [-W/2, W/2]，背贴 +D/2，正面朝 -Y，高 Z [0, H]。"""
    mb = MeshBuilder()
    hw, hd = width * 0.5, depth * 0.5

    # (a) 弧面机身主体：Y-Z 截面沿 X 拉伸，顶部带进风凹槽预留，底部带出风口腔收口
    # 沿正面前弧生成平滑曲率采样点（从下出风口上沿 z=0.072 弧形过渡到顶前圆角 z=height）
    t_front = np.linspace(0.0, 1.0, 14)  # 生成前盖板弧面参数采样 [0, 1]
    z_front = 0.068 + (height - 0.084) * t_front  # 线性插值前弧面高度区间
    # 弧面凸起曲线：中部饱满，上下自然向后收拢
    y_front = -hd + 0.022 * ((2.0 * t_front - 1.0) ** 2) - 0.008 * np.sin(pi * t_front)  # 计算前弧面 Y 轮廓

    # 顶前圆角过渡到顶面
    t_top = np.linspace(0.0, 1.0, 5)[1:]  # 生成顶部前圆角采样 [0, 1]
    z_top = (height - 0.016) + 0.016 * np.sin(0.5 * pi * t_top)  # 计算顶前圆角 Z 坐标
    y_top = float(y_front[-1]) + 0.024 * (1.0 - np.cos(0.5 * pi * t_top))  # 计算顶前圆角 Y 坐标

    profile_yz = [
        (hd, 0.010),           # 后底倒角上沿
        (hd, height - 0.006),  # 后背板上沿
        (hd - 0.006, height),  # 顶后倒角
        (-hd + 0.046, height), # 顶部进风口后沿
    ]
    for yp, zp in zip(reversed(y_top), reversed(z_top)):
        profile_yz.append((float(yp), float(zp)))
    for yp, zp in zip(reversed(y_front), reversed(z_front)):
        profile_yz.append((float(yp), float(zp)))
    # 下出风口上唇向内折入暗腔（深至 -hd+0.066 留出充足百叶开合空间），再回到机身底面
    profile_yz.extend([
        (-hd + 0.038, 0.065),
        (-hd + 0.066, 0.062),
        (-hd + 0.066, 0.010),
        (-hd + 0.022, 0.002),
        (hd - 0.014, 0.000),
    ])

    # 主壳体沿 X 分 5 段拉伸，两端微收圆角端盖
    x_stations = [
        (-hw, 0.965),
        (-hw + 0.014, 1.0),
        (hw - 0.014, 1.0),
        (hw, 0.965),
    ]
    cy_mid, cz_mid = 0.015, height * 0.52
    rings = []
    for xs, sc in x_stations:
        ring = []
        for yp, zp in profile_yz:
            # 背面始终保持贴墙（y 不超过 hd）
            ny = min(hd, cy_mid + (yp - cy_mid) * sc) if yp < hd - 0.004 else yp
            nz = cz_mid + (zp - cz_mid) * sc
            ring.append(Vector((xs, ny, nz)))
        rings.append(ring)
    mb.add_loft(rings, "ac_body", loop=False, cap_start=True, cap_end=True, smooth=True)

    # (b) 后背贴墙安装挂板微缩影边
    mb.add_box((-hw + 0.018, hd - 0.005, 0.006), (hw - 0.018, hd, height - 0.010), "ac_cavity")

    # (c) 前盖板水平分缝线与银色装饰细条（紧贴前弧面外侧 1.5 mm，清晰刻画分缝层次）
    seam_z = 0.088
    seam_y = -hd + 0.008
    mb.add_box((-hw + 0.016, seam_y - 0.002, seam_z), (hw - 0.016, seam_y + 0.003, seam_z + 0.0025), "ac_cavity")
    mb.add_box((-hw + 0.016, seam_y - 0.0025, seam_z - 0.006), (hw - 0.016, seam_y + 0.002, seam_z - 0.001), "ac_trim", bevel=0.0006, segs=1)
    # 上部前盖板翻盖分缝线
    mb.add_box((-hw + 0.018, -hd + 0.015, height - 0.036), (hw - 0.018, -hd + 0.020, height - 0.034), "ac_cavity")

    # (d) 下出风口深色风道暗腔（采用真凹腔后壁与上下喉壁，留空前部容纳百叶与垂直扫风叶片零穿模）
    vent_hw = hw - 0.046
    # 暗腔后背壁（y = -hd + 0.062 .. -hd + 0.092）与左右端挡壁
    mb.add_box((-vent_hw, -hd + 0.062, 0.012), (vent_hw, -hd + 0.092, 0.064), "ac_cavity")
    mb.add_box((-vent_hw, -hd + 0.022, 0.014), (-vent_hw + 0.008, -hd + 0.064, 0.062), "ac_cavity")
    mb.add_box((vent_hw - 0.008, -hd + 0.022, 0.014), (vent_hw, -hd + 0.064, 0.062), "ac_cavity")

    # (e) 顶部进风格栅凹槽与 24 道肋条
    intake_hw = hw - 0.045
    mb.add_box((-intake_hw, -hd + 0.058, height - 0.008), (intake_hw, hd - 0.026, height + 0.001), "ac_cavity")
    rib_xs = np.linspace(-intake_hw + 0.016, intake_hw - 0.016, 24)  # 均匀排布顶部 24 道进风格栅肋条
    for rx in rib_xs:
        mb.add_box(
            (float(rx) - 0.003, -hd + 0.056, height - 0.006),
            (float(rx) + 0.003, hd - 0.024, height + 0.0025),
            "ac_louver",
            bevel=0.0008,
            segs=1,
        )
    # 顶部 3 道横向加强格栅筋
    for ry in np.linspace(-hd + 0.075, hd - 0.045, 3):  # 均匀排布 3 道横向格栅筋
        mb.add_box(
            (-intake_hw + 0.006, float(ry) - 0.0025, height - 0.005),
            (intake_hw - 0.006, float(ry) + 0.0025, height + 0.0015),
            "ac_louver",
        )

    # (f) 右前侧微亮暖白数字指示窗（极简几何七段码「26」+ 电源圆点，严禁虚构品牌字样）
    disp_cx = hw - 0.145
    disp_cz = 0.155
    disp_y = -hd - 0.0055
    # 暗色圆角指示窗镜面
    mb.add_box(
        (disp_cx - 0.038, disp_y - 0.0015, disp_cz - 0.014),
        (disp_cx + 0.038, disp_y + 0.004, disp_cz + 0.014),
        "ac_glass",
        bevel=0.002,
        segs=2,
    )
    # 简洁暖白发光指示段（左电源圆点 + 几何 7 段数字「26」）
    mb.add_cylinder(
        (disp_cx - 0.027, disp_y - 0.0022, disp_cz),
        (disp_cx - 0.027, disp_y - 0.0010, disp_cz),
        0.0024, 0.0024, "ac_led", segs=12,
    )
    # 7 段数码管局部定义（a顶, b右上, c右下, d底, e左下, f左上, g中）
    seg_w, seg_h, seg_t = 0.0075, 0.0065, 0.0013
    digits = [
        (disp_cx - 0.008, ("a", "b", "g", "e", "d")),      # 2
        (disp_cx + 0.012, ("a", "f", "g", "e", "d", "c")), # 6
    ]
    seg_boxes = {
        "a": (-seg_w * 0.5, seg_h, seg_w * 0.5, seg_h + seg_t),
        "g": (-seg_w * 0.5, -seg_t * 0.5, seg_w * 0.5, seg_t * 0.5),
        "d": (-seg_w * 0.5, -seg_h - seg_t, seg_w * 0.5, -seg_h),
        "b": (seg_w * 0.5 - seg_t, 0.0005, seg_w * 0.5, seg_h),
        "c": (seg_w * 0.5 - seg_t, -seg_h, seg_w * 0.5, -0.0005),
        "f": (-seg_w * 0.5, 0.0005, -seg_w * 0.5 + seg_t, seg_h),
        "e": (-seg_w * 0.5, -seg_h, -seg_w * 0.5 + seg_t, -0.0005),
    }
    for dcx, active in digits:
        for s_key in active:
            sx0, sz0, sx1, sz1 = seg_boxes[s_key]
            mb.add_box(
                (dcx + sx0, disp_y - 0.0024, disp_cz + sz0),
                (dcx + sx1, disp_y - 0.0012, disp_cz + sz1),
                "ac_led",
            )
    return mb


def _build_ac_prototype_louver(span_w):
    """构建独立子件「百叶」原型：主外导风大翼板 + 两端转轴臂 + 内部 12 片垂直扫风小叶片。"""
    mb = MeshBuilder()
    hw = span_w * 0.5

    # (a) 主外导风大翼板（微弧翼型截面，向下倾斜约 24° 展开）
    chord = 0.044
    thick = 0.0042
    pitch = -0.42  # 弧度，向前下导风
    t_c = np.linspace(-0.5, 0.5, 7)  # 沿导风翼板弦长均匀采样
    upper = [(float(s * chord), float(0.003 * (1.0 - 4.0 * s * s) + thick * 0.5)) for s in t_c]
    lower = [(float(s * chord), float(0.003 * (1.0 - 4.0 * s * s) - thick * 0.5)) for s in reversed(t_c)]
    foil = upper + lower
    rot_foil = []
    cp, sp = cos(pitch), sin(pitch)
    for fy, fz in foil:
        # 绕 X 轴旋转至展开导风角
        rot_foil.append((fy * cp - fz * sp, fy * sp + fz * cp))
    mb.add_extrude_2d(
        rot_foil,
        origin=(-hw, 0.0, 0.0),
        u_vec=(0.0, 1.0, 0.0),
        v_vec=(0.0, 0.0, 1.0),
        extrude_vec=(span_w, 0.0, 0.0),
        mat_key="ac_louver",
        smooth=True,
    )

    # (b) 主导风板两端与中部 3 处转轴连杆（收于暗腔 y ∈ [0.006, 0.030]，距后壁留足间隙）
    for ax_x in (-hw + 0.014, 0.0, hw - 0.014):
        mb.add_box((ax_x - 0.004, 0.006, -0.004), (ax_x + 0.004, 0.030, 0.005), "ac_cavity", bevel=0.001, segs=1)

    # (c) 内部垂直扫风小叶片组（12 片竖向小翼板 + 横向联动拉杆，安置于暗腔中段 y ∈ [0.022, 0.050] 零穿模）
    vane_xs = np.linspace(-hw + 0.045, hw - 0.045, 12)  # 均匀排布 12 片垂直扫风小叶片
    for vx in vane_xs:
        mb.add_box(
            (float(vx) - 0.0018, 0.022, -0.010),
            (float(vx) + 0.0018, 0.050, 0.013),
            "ac_cavity",
            bevel=0.0005,
            segs=1,
        )
    mb.add_box((-hw + 0.038, 0.036, 0.000), (hw - 0.038, 0.040, 0.004), "ac_cavity")
    return mb


def build_ac_units(by_path, pal):
    """复建三台壁挂空调及冷媒管槽/北墙管线，严格避让横梁、开关与墙垛。"""
    # 三处空调的局部映射参数：(部件路径, 宽, 深, 高, 绕Z旋转角, 局部偏移)
    # 东墙空调略向北偏 +0.135 m（仍在东墙空档 y=2.355..3.215）且底抬 11 mm 以完全避让前横梁(y<=2.35,z>=2.72)与东墙开关(z<=2.670)
    ac_specs = [
        ("后墙收纳/北墙空调", 0.950, 0.252, 0.290, 0.0, Vector((0.0, 0.0, 0.0)), 0.840),
        ("西墙设备/西墙空调", 0.950, 0.250, 0.290, pi * 0.5, Vector((0.0, 0.0, 0.0)), 0.820),
        ("东墙展陈/东墙空调", 0.860, 0.248, 0.268, -pi * 0.5, Vector((0.0, 0.135, 0.011)), 0.740),
    ]
    count = 0
    for path, w, d, h, rot_z, shift, louver_w in ac_specs:
        ac_obj = by_path[path]
        mb_body = _build_ac_prototype_body(w, d, h)
        # 东墙空调在南侧附带穿梁下方保温管弯头（z 严格在 2.674..2.714 < 前横梁底 2.720，且 x < 东墙 5.400）
        if path == "东墙展陈/东墙空调":
            # 原型坐标系下左侧为 -X，旋转 -90° 后对应世界 -Y（南侧），+Y 对应世界 +X（东墙在 d*0.5+0.001）
            p_start = Vector((-w * 0.5 + 0.010, d * 0.5 - 0.032, 0.025))
            p_mid = Vector((-w * 0.5 - 0.075, d * 0.5 - 0.032, 0.025))
            p_end = Vector((-w * 0.5 - 0.145, d * 0.5 - 0.032, 0.025))
            elbow_pts = _rounded_polyline([p_start, p_mid, p_end], 0.022, 6)
            mb_body.add_tube(elbow_pts, 0.018, "pipe_wrap", segs=18)
            mb_body.add_cylinder(
                p_end - Vector((0.010, 0.0, 0.0)),
                p_end + Vector((0.008, 0.0, 0.0)),
                0.024, 0.024, "pipe_clamp", segs=20, cap_bevel=0.002,
            )

        mat_rot = Matrix.Translation(shift) @ Matrix.Rotation(rot_z, 4, "Z")
        mb_body.transform(mat_rot)
        mb_body.finalize_into(ac_obj, pal)
        count += 1

        # 独立百叶子件，保持父子关系并精准对位出风口（留足避让间隙，零穿模）
        louver_obj = by_path[path + "/百叶"]
        if path == "东墙展陈/东墙空调":
            louver_obj.location = Vector((-d * 0.5 - 0.002, 0.135, 0.044))
        elif path == "西墙设备/西墙空调":
            louver_obj.location = Vector((d * 0.5 + 0.002, 0.0, 0.036))
        else:
            louver_obj.location = Vector((0.0, -d * 0.5 - 0.002, 0.036))
        mb_lv = _build_ac_prototype_louver(louver_w)
        mb_lv.transform(Matrix.Rotation(rot_z, 4, "Z"))
        mb_lv.finalize_into(louver_obj, pal)
        count += 1

    # (1) 西墙冷媒管槽（西墙设备/冷媒管槽）：
    # 原位 loc = (-3.57, 6.425, 2.76)，后横梁占 y=5.15..5.55, z=2.78..3.25，北墙在 y=8.800
    # 管槽主高设于世界 z=2.694..2.756（含卡箍顶耳最高 z=2.770 < 2.780），起止严控 y ∈ [4.102, 8.795]
    duct_obj = by_path["西墙设备/冷媒管槽"]
    mb_duct = MeshBuilder()
    z0_l, z1_l = -0.066, -0.004  # 世界 z = 2.694 .. 2.756
    x_wall = -0.0290             # 世界 x = -3.5990，紧贴西墙 -3.600 零穿模
    x_front = 0.024              # 世界 x = -3.546
    y_start, y_end = -2.323, 2.310  # 世界 y = 4.102 .. 8.735（避让西墙空调 4.100 与北墙 8.800）

    # 圆角矩形管槽主截面（X-Z 平面沿 Y 拉伸）
    rc = 0.010
    t_c1 = np.linspace(0.0, pi * 0.5, 5)  # 管槽外上圆角角度采样
    t_c2 = np.linspace(-pi * 0.5, 0.0, 5)  # 管槽外下圆角角度采样
    duct_prof = [(x_wall, z0_l), (x_wall, z1_l)]
    for ang in reversed(t_c1):
        duct_prof.append((x_front - rc + rc * cos(float(ang)), z1_l - rc + rc * sin(float(ang))))
    for ang in reversed(t_c2):
        duct_prof.append((x_front - rc + rc * cos(float(ang)), z0_l + rc + rc * sin(float(ang))))
    mb_duct.add_extrude_2d(
        duct_prof,
        origin=(0.0, y_start, 0.0),
        u_vec=(1.0, 0.0, 0.0),
        v_vec=(0.0, 0.0, 1.0),
        extrude_vec=(0.0, y_end - y_start, 0.0),
        mat_key="pipe_duct",
        smooth=True,
    )
    # 管槽扣盖上下双细缝线
    mb_duct.add_box((x_wall + 0.012, y_start + 0.01, z1_l - 0.002), (x_wall + 0.016, y_end - 0.01, z1_l + 0.001), "ac_cavity")
    mb_duct.add_box((x_wall + 0.012, y_start + 0.01, z0_l - 0.001), (x_wall + 0.016, y_end - 0.01, z0_l + 0.002), "ac_cavity")

    # 6 枚 U 型贴墙固定卡箍（含上下螺钉座凸耳，顶高最高 2.770 < 后横梁底 2.780）
    clamp_ys = np.linspace(y_start + 0.35, y_end - 0.35, 6)  # 沿管槽全长等距布置 6 枚固定卡箍
    for cy in clamp_ys:
        cyf = float(cy)
        mb_duct.add_box((x_wall, cyf - 0.014, z0_l - 0.004), (x_front + 0.004, cyf + 0.014, z1_l + 0.004), "pipe_clamp", bevel=0.002, segs=2)
        mb_duct.add_box((x_wall, cyf - 0.011, z1_l + 0.003), (x_wall + 0.010, cyf + 0.011, z1_l + 0.014), "pipe_clamp", bevel=0.0015, segs=1)
        mb_duct.add_box((x_wall, cyf - 0.011, z0_l - 0.014), (x_wall + 0.010, cyf + 0.011, z0_l - 0.003), "pipe_clamp", bevel=0.0015, segs=1)

    # 起点接西墙空调装饰法兰罩（严控 y >= y_start，不侵入空调体）& 终点圆角穿墙弯头与护套（严控 y_world <= 8.798）
    mb_duct.add_box((x_wall, y_start, z0_l - 0.006), (x_front + 0.007, y_start + 0.032, z1_l + 0.006), "pipe_clamp", bevel=0.003, segs=2)
    mb_duct.add_box((x_wall, y_end - 0.018, z0_l - 0.006), (x_front + 0.006, y_end + 0.020, z1_l + 0.006), "pipe_clamp", bevel=0.003, segs=2)
    # 末端包扎保温管弯头止于北墙前 6 mm（局部 y <= 2.352 + r=0.018 = 2.370 -> 世界 y=8.795 < 8.800）
    end_pipe = _rounded_polyline([
        (x_wall + 0.024, y_end + 0.016, (z0_l + z1_l) * 0.5),
        (x_wall + 0.024, y_end + 0.040, (z0_l + z1_l) * 0.5),
        (x_wall + 0.044, y_end + 0.042, (z0_l + z1_l) * 0.5),
    ], 0.016, 6)
    mb_duct.add_tube(end_pipe, 0.018, "pipe_wrap", segs=18)
    mb_duct.finalize_into(duct_obj, pal)
    count += 1

    # (2) 北墙空调管线（后墙收纳/北墙空调/管线）：
    # 原点世界 (-0.337, 8.740, 2.507)，北墙在局部 y=+0.060，北墙空调右侧在局部 x=-0.113，末段墙垛在局部 x=+0.157
    npipe_obj = by_path["后墙收纳/北墙空调/管线"]
    mb_np = MeshBuilder()
    # 主保温铜管束：从空调右侧外侧 2 mm 起顺弧穿向墙孔法兰（最深局部 y=0.036+r=0.056 < 北墙 0.060，严控不侵入空调 x=-0.113）
    pipe_path = _rounded_polyline([
        (-0.106, 0.028, 0.172),
        (-0.042, 0.030, 0.158),
        (0.034, 0.032, 0.095),
        (0.088, 0.034, 0.005),
        (0.105, 0.036, -0.065),
        (0.105, 0.036, -0.085),
    ], 0.040, 10)
    mb_np.add_tube(pipe_path, 0.020, "pipe_wrap", segs=20)
    # 贴靠空调右侧出口的管口装饰卡套（局部 x ∈ [-0.111, -0.103]，距空调右壁 -0.113 留 2 mm）
    mb_np.add_cylinder((-0.111, 0.028, 0.172), (-0.102, 0.028, 0.172), 0.024, 0.024, "pipe_clamp", segs=20, cap_bevel=0.002)
    # 穿墙装饰护圈法兰（紧贴北墙内面 y=+0.0585）
    mb_np.add_cylinder((0.105, 0.038, -0.085), (0.105, 0.0585, -0.085), 0.031, 0.033, "pipe_clamp", segs=24, cap_bevel=0.0025)
    # 2 枚管线贴墙卡箍
    for c_pt, c_dir in [
        (Vector((-0.022, 0.032, 0.140)), Vector((0.7, 0.0, -0.7)).normalized()),
        (Vector((0.068, 0.034, 0.038)), Vector((0.5, 0.0, -0.86)).normalized()),
    ]:
        mb_np.add_cylinder(c_pt - c_dir * 0.011, c_pt + c_dir * 0.011, 0.0255, 0.0255, "pipe_clamp", segs=20, cap_bevel=0.002)
        mb_np.add_box(
            (c_pt.x - 0.012, c_pt.y + 0.010, c_pt.z - 0.012),
            (c_pt.x + 0.012, 0.058, c_pt.z + 0.012),
            "pipe_clamp",
            bevel=0.002,
            segs=1,
        )
    # 空调 16A 墙面插座盒（局部 x=+0.085..+0.135, y=+0.036..+0.058, z=-0.195..-0.110，世界 x=-0.252..-0.202 远离墙垛 -0.18）
    mb_np.add_box((0.072, 0.040, -0.196), (0.140, 0.058, -0.112), "pipe_duct", bevel=0.003, segs=2)
    mb_np.add_box((0.084, 0.037, -0.175), (0.128, 0.042, -0.133), "pipe_clamp", bevel=0.0015, segs=1)
    # 实拍同款垂弧黑色电源线与三脚插头
    cord_pts = _rounded_polyline([
        (-0.088, 0.026, 0.155),
        (-0.018, 0.020, 0.060),
        (-0.035, 0.018, -0.125),
        (0.028, 0.018, -0.205),
        (0.086, 0.024, -0.185),
        (0.106, 0.030, -0.154),
    ], 0.032, 10)
    mb_np.add_tube(cord_pts, 0.0038, "cable_black", segs=12)
    # 插头本体
    mb_np.add_box((0.094, 0.020, -0.166), (0.118, 0.040, -0.142), "pipe_duct", bevel=0.0025, segs=2)
    mb_np.finalize_into(npipe_obj, pal)
    count += 1
    return count


# ---------------------------------------------------------------------------
# 4. 维修台灰白立式桌扇（维修用品/桌扇）
# ---------------------------------------------------------------------------


def build_desk_fan(by_path, pal):
    """复建维修台左侧灰白立式桌扇：圆润带按键底座(贴 z=0.760) + 倾斜支管 + 后电机壳 + 5叶扭转扇叶 + 前后放射网罩与外卡环。"""
    fan_obj = by_path["维修用品/桌扇"]
    mb = MeshBuilder()

    # 局部坐标原点在 (-3.4495, 4.0235, 0.760)，面向 +X，后方台面背板在 lx=-0.0805 -> 严控 lx >= -0.077
    # (a) 圆润加权底座（严格落地 local z = 0.000 -> 世界 z = 0.760）
    base_cx = 0.000
    base_prof = [
        (0.000, 0.068),  # 底部防滑圈落地边
        (0.003, 0.073),
        (0.008, 0.075),
        (0.015, 0.073),
        (0.021, 0.064),
        (0.024, 0.044),
        (0.025, 0.024),
    ]
    mb.add_lathe((base_cx, 0.0, 0.0), (0.0, 0.0, 1.0), base_prof, "fan_shell", segs=36, smooth=True)
    # 底部 4 枚防滑微垫（精准齐平 z = 0.000）
    for ang in np.linspace(0.0, tau, 4, endpoint=False):  # 底座底面 4 方位排布防滑胶垫
        fx = base_cx + 0.056 * cos(float(ang))
        fy = 0.056 * sin(float(ang))
        mb.add_cylinder((fx, fy, 0.000), (fx, fy, 0.0025), 0.008, 0.008, "rubber_black", segs=12)

    # 底座前侧按键控制面板凹台 + 4 枚实体按键（0/1/2/3 档位琴键）
    mb.add_box((0.024, -0.040, 0.016), (0.060, 0.040, 0.0235), "fan_grille", bevel=0.0025, segs=2)
    btn_ys = np.linspace(-0.026, 0.026, 4)  # 等距排列 4 枚调速实体按键
    for i, by in enumerate(btn_ys):
        bz_top = 0.0272 if i != 1 else 0.0258  # 模拟 1 档轻按状态增加层次
        mb.add_box(
            (0.032, float(by) - 0.0055, 0.021),
            (0.053, float(by) + 0.0055, bz_top),
            "fan_button",
            bevel=0.0014,
            segs=2,
        )

    # (b) 倾斜支管与仰俯铰接节
    # 底座根部装饰套环
    mb.add_lathe((-0.012, 0.0, 0.022), (0.0, 0.0, 1.0), [(0.0, 0.022), (0.010, 0.019), (0.016, 0.015)], "fan_grille", segs=24)
    stem_pts = [
        Vector((-0.012, 0.0, 0.024)),
        Vector((-0.010, 0.0, 0.110)),
        Vector((-0.003, 0.0, 0.215)),
        Vector((0.004, 0.0, 0.258)),
    ]
    mb.add_tube(stem_pts, lambda t: 0.0125 - 0.0022 * t, "fan_stem", segs=20)
    # 俯仰铰接双叉与手拧紧固旋钮
    mb.add_box((-0.010, -0.016, 0.244), (0.018, 0.016, 0.270), "fan_shell", bevel=0.004, segs=2)
    mb.add_cylinder((0.004, -0.022, 0.257), (0.004, 0.025, 0.257), 0.007, 0.007, "fan_button", segs=16, cap_bevel=0.0015)

    # (c) 后电机壳（子弹头流线型后罩 + 散热格栅凹槽 + 顶部摇头拉钮）
    head_c = Vector((0.038, 0.0, 0.296))  # 扇头旋转轴心
    motor_prof = [
        (-0.078, 0.006),  # 后端圆弧顶点（world x = -3.4495 + 0.038 - 0.078 = -3.4895，离背板 4 cm！）
        (-0.076, 0.017),
        (-0.070, 0.027),
        (-0.056, 0.035),
        (-0.034, 0.038),
        (-0.014, 0.036),
        (-0.008, 0.030),
    ]
    mb.add_lathe(head_c, (1.0, 0.0, 0.0), motor_prof, "fan_shell", segs=28, smooth=True)
    # 电机壳顶部摇头开关拉钮
    mb.add_cylinder(
        (head_c.x - 0.044, 0.0, head_c.z + 0.034),
        (head_c.x - 0.044, 0.0, head_c.z + 0.052),
        0.0045, 0.0062, "fan_button", segs=16, cap_bevel=0.0015,
    )
    # 电机转轴与叶轮中心整流罩
    mb.add_cylinder((head_c.x - 0.014, 0.0, head_c.z), (head_c.x + 0.014, 0.0, head_c.z), 0.0045, 0.0045, "ss_brushed", segs=14)
    hub_prof = [
        (-0.006, 0.022),
        (0.006, 0.023),
        (0.016, 0.020),
        (0.022, 0.013),
        (0.025, 0.004),
    ]
    mb.add_lathe(head_c, (1.0, 0.0, 0.0), hub_prof, "fan_blade", segs=24, smooth=True)

    # (d) 立体 5 叶扭转弧面扇叶（由根到梢扭转角递减，带前掠镰刀轮廓与真实厚度）
    blade_idx = mb.slot("fan_blade")
    r_vals = np.linspace(0.020, 0.106, 9)  # 沿叶片展向半径采样 9 站位
    u_vals = np.linspace(-0.5, 0.5, 5)     # 沿叶片弦向采样 5 站位
    for b_i in range(5):
        base_theta = b_i * (tau / 5.0) + 0.25
        top_grid, bot_grid = [], []
        for r in r_vals:
            rf = float(r)
            frac = (rf - 0.020) / (0.106 - 0.020)
            # 叶片弦宽先宽后圆润收尖（椭圆叶尖），安装角由 40° 扭转至 20°
            chord = 0.026 + 0.044 * sin(pi * (0.18 + 0.78 * frac))
            pitch = (40.0 - 20.0 * frac) * (pi / 180.0)
            sweep = 0.24 * (frac ** 1.35)  # 前掠角弧度
            thick = 0.0024 * (1.0 - 0.35 * frac)
            row_t, row_b = [], []
            for u in u_vals:
                uf = float(u)
                # 弦向弧度拱起（翼型弯度）
                camber = 0.0045 * (1.0 - 4.0 * uf * uf)
                s_c = uf * chord
                # 局部切向与轴向位移
                dx_a = s_c * sin(pitch) + camber * cos(pitch)
                d_tan = s_c * cos(pitch) - camber * sin(pitch)
                ang = base_theta + sweep + d_tan / max(rf, 0.015)
                # 叶片面法向加厚
                nx = cos(pitch) * thick * 0.5
                nt = -sin(pitch) * thick * 0.5
                pt_t = Vector((
                    head_c.x + 0.004 + dx_a + nx,
                    rf * cos(ang + nt / max(rf, 0.015)),
                    head_c.z + rf * sin(ang + nt / max(rf, 0.015)),
                ))
                pt_b = Vector((
                    head_c.x + 0.004 + dx_a - nx,
                    rf * cos(ang - nt / max(rf, 0.015)),
                    head_c.z + rf * sin(ang - nt / max(rf, 0.015)),
                ))
                row_t.append(mb.bm.verts.new(pt_t))
                row_b.append(mb.bm.verts.new(pt_b))
            top_grid.append(row_t)
            bot_grid.append(row_b)

        nr, nu = len(r_vals), len(u_vals)
        for ir in range(nr - 1):
            for iu in range(nu - 1):
                for quad in (
                    (top_grid[ir][iu], top_grid[ir + 1][iu], top_grid[ir + 1][iu + 1], top_grid[ir][iu + 1]),
                    (bot_grid[ir][iu], bot_grid[ir][iu + 1], bot_grid[ir + 1][iu + 1], bot_grid[ir + 1][iu]),
                ):
                    try:
                        f = mb.bm.faces.new(quad)
                        f.material_index = blade_idx
                        f.smooth = True
                    except ValueError:
                        pass
            # 前后缘封边
            for edge_q in (
                (top_grid[ir][0], bot_grid[ir][0], bot_grid[ir + 1][0], top_grid[ir + 1][0]),
                (top_grid[ir][-1], top_grid[ir + 1][-1], bot_grid[ir + 1][-1], bot_grid[ir][-1]),
            ):
                try:
                    f = mb.bm.faces.new(edge_q)
                    f.material_index = blade_idx
                    f.smooth = True
                except ValueError:
                    pass
        # 叶梢与叶根封边
        for iu in range(nu - 1):
            for end_q in (
                (top_grid[-1][iu], bot_grid[-1][iu], bot_grid[-1][iu + 1], top_grid[-1][iu + 1]),
                (top_grid[0][iu], top_grid[0][iu + 1], bot_grid[0][iu + 1], bot_grid[0][iu]),
            ):
                try:
                    f = mb.bm.faces.new(end_q)
                    f.material_index = blade_idx
                    f.smooth = True
                except ValueError:
                    pass

    # (e) 精细放射状前/后防护网罩 + 外卡环
    cage_r = 0.126
    cage_x0 = head_c.x - 0.022  # 后网罩外沿
    cage_x1 = head_c.x + 0.032  # 前网罩外沿
    cage_xm = (cage_x0 + cage_x1) * 0.5  # 外卡环中心

    # 外卡环（C 型包边圈，带底部卡扣）
    ring_ang = np.linspace(0.0, tau, 48, endpoint=False)  # 外卡环圆周 48 段采样
    ring_pts = [Vector((cage_xm, cage_r * cos(float(a)), head_c.z + cage_r * sin(float(a)))) for a in ring_ang]
    mb.add_tube(ring_pts, 0.0055, "fan_shell", segs=12, rx=0.011, ry=0.0052, loop=True, cap=False, smooth=True)
    # 底部防松卡扣
    mb.add_box(
        (cage_xm - 0.012, -0.012, head_c.z - cage_r - 0.007),
        (cage_xm + 0.012, 0.012, head_c.z - cage_r + 0.005),
        "fan_grille",
        bevel=0.002,
        segs=2,
    )

    # 前后两片放射网罩（各 28 根细辐丝 + 3 道同心加强环）
    spoke_angs = np.linspace(0.0, tau, 28, endpoint=False)  # 均匀排布 28 根放射防护丝
    s_t = np.linspace(0.0, 1.0, 7)  # 每根辐丝沿径向平滑拱起采样
    for side_sign, x_edge, r_inner in ((-1.0, cage_x0 - 0.008, 0.030), (1.0, cage_x1 + 0.008, 0.027)):
        for ang in spoke_angs:
            af = float(ang)
            ca, sa = cos(af), sin(af)
            pts = []
            for st in s_t:
                ft = float(st)
                rr = r_inner + (cage_r - r_inner) * ft
                # 前后罩面呈优雅浅球冠弧形并过渡到外卡环
                dome_x = x_edge - side_sign * 0.022 * (ft ** 2.6)
                pts.append(Vector((dome_x, rr * ca, head_c.z + rr * sa)))
            mb.add_tube(pts, 0.00105, "fan_grille", segs=6, cap=False, smooth=True)
        # 3 道同心圆环加强丝
        for frac in (0.38, 0.68, 0.92):
            rr = r_inner + (cage_r - r_inner) * frac
            dome_x = x_edge - side_sign * 0.022 * (frac ** 2.6)
            c_ang = np.linspace(0.0, tau, 40, endpoint=False)  # 同心加强环圆周采样
            c_pts = [Vector((dome_x, rr * cos(float(a)), head_c.z + rr * sin(float(a)))) for a in c_ang]
            mb.add_tube(c_pts, 0.00125, "fan_grille", segs=6, loop=True, cap=False, smooth=True)

    # 前网罩中心装饰圆徽盖（无虚构品牌字，拉丝银圈+灰白弧面盖）
    cap_prof = [
        (0.000, 0.027),
        (0.004, 0.028),
        (0.007, 0.024),
        (0.009, 0.012),
        (0.010, 0.003),
    ]
    mb.add_lathe((cage_x1 + 0.005, 0.0, head_c.z), (1.0, 0.0, 0.0), cap_prof, "fan_shell", segs=28, smooth=True)
    mb.add_lathe(
        (cage_x1 + 0.0055, 0.0, head_c.z), (1.0, 0.0, 0.0),
        [(0.0, 0.0285), (0.003, 0.0285), (0.004, 0.0265)], "ss_brushed", segs=28, smooth=True,
    )

    mb.finalize_into(fan_obj, pal)
    return 1


# ---------------------------------------------------------------------------
# 5. 正门无框玻璃门五金（拉手、门夹底锁、磁力锁、读卡器）与后门（木门框、门扇、执手）
# ---------------------------------------------------------------------------


def _build_glass_pull_handle(obj, pal):
    """拉丝不锈钢 H 型 Ø32 mm 圆管对穿拉手（严格挂于原玻璃门扇下，与玻璃 ±0.007 m 零穿模贴合）。"""
    mb = MeshBuilder()
    tube_r = 0.016       # Ø32 mm 主管
    half_len = 0.300     # 总长 600 mm
    standoff_z = 0.220   # 上下横撑距 ±220 mm（中心距 440 mm）
    bar_y = 0.088        # 管轴距玻璃中心 88 mm
    glass_half = 0.0072  # 贴合 14 mm 玻璃表面外侧 0.2 mm，确保零穿模

    for side in (-1.0, 1.0):
        yc = side * bar_y
        # 竖向 Ø32 mm 主圆管 + 倒角端帽
        mb.add_cylinder(
            (0.0, yc, -half_len + 0.006),
            (0.0, yc, half_len - 0.006),
            tube_r, tube_r, "ss_brushed", segs=32, cap_bevel=0.001,
        )
        # 上下精车倒角端帽与装饰分缝圈
        for sz in (-1.0, 1.0):
            z_base = sz * (half_len - 0.006)
            cap_prof = [
                (0.000, tube_r - 0.0012),
                (0.0012, tube_r),
                (0.0035, tube_r),
                (0.0060, tube_r - 0.0028),
            ]
            mb.add_lathe((0.0, yc, z_base), (0.0, 0.0, sz), cap_prof, "ss_brushed", segs=32)

        # 上下两根 Ø24 mm 横撑脚 + 装饰盖圈 + 黑色 EPDM 玻璃贴合胶垫
        for sz in (-standoff_z, standoff_z):
            # 贴玻璃黑胶垫 Ø38 mm × 2 mm
            mb.add_cylinder(
                (0.0, side * glass_half, sz),
                (0.0, side * (glass_half + 0.0022), sz),
                0.019, 0.019, "rubber_black", segs=28,
            )
            # 拉丝不锈钢装饰盖圈 Ø36 mm × 4.5 mm
            esc_prof = [
                (0.000, 0.0185),
                (0.0032, 0.0182),
                (0.0046, 0.0155),
                (0.0052, 0.0122),
            ]
            mb.add_lathe((0.0, side * (glass_half + 0.0022), sz), (0.0, side, 0.0), esc_prof, "ss_brushed", segs=28)
            # 横撑支脚管 Ø24 mm
            mb.add_cylinder(
                (0.0, side * (glass_half + 0.0065), sz),
                (0.0, side * (bar_y - tube_r * 0.72), sz),
                0.012, 0.012, "ss_brushed", segs=24,
            )
            # 横撑下侧内六角紧定螺钉凹孔装饰
            mb.add_cylinder(
                (0.0, side * (bar_y - 0.022), sz - 0.0125),
                (0.0, side * (bar_y - 0.022), sz - 0.0105),
                0.0022, 0.0022, "ac_cavity", segs=12,
            )
    mb.finalize_into(obj, pal)


def _build_glass_patch_and_lock(obj, pal, is_left):
    """拉丝不锈钢上下曲尺门夹与底锁（U 型马鞍护罩严格包夹玻璃，与玻璃本体零穿模，挂于对应门扇下）。"""
    mb = MeshBuilder()
    # 相对门夹与底锁局部原点：玻璃 Z ∈ [-1.087, +1.087]，Y ∈ [-0.007, +0.007]
    # 左侧门扇铰链在 -X (-0.4345..-0.2555)，底锁在 +X (0.3095..0.4345)；右扇镜像
    sgn = 1.0 if is_left else -1.0
    g_y = 0.0072  # 玻璃表面外侧 0.2 mm 避让
    g_z = 1.0872  # 玻璃上下沿外侧 0.2 mm 避让

    def add_u_patch(x0, x1, z_outer, z_inner, y_thick, is_bottom, has_lock=False):
        xa, xb = min(x0, x1), max(x0, x1)
        za, zb = min(z_outer, z_inner), max(z_outer, z_inner)
        # 前后两片倒角不锈钢盖板（分别在 -Y 与 +Y 夹持玻璃，不穿玻璃内部）
        for sy in (-1.0, 1.0):
            ya = sy * g_y if sy > 0 else -y_thick
            yb = y_thick if sy > 0 else sy * g_y
            mb.add_box((xa, ya, za), (xb, yb, zb), "ss_brushed_x", bevel=0.0022, segs=2)
            # 紧贴玻璃边缘的 1.2 mm 黑色橡胶防滑衬垫
            gy0 = sy * g_y if sy > 0 else -(g_y + 0.0014)
            gy1 = (g_y + 0.0014) if sy > 0 else sy * g_y
            mb.add_box((xa + 0.002, gy0, za + 0.002), (xb - 0.002, gy1, zb - 0.002), "rubber_black")
            # 护罩内侧表面 2 枚沉头固定螺钉凹孔（放在门内侧 +Y 面）
            if sy > 0 and not has_lock:
                for sx_f in (0.28, 0.72):
                    sx = xa + (xb - xa) * sx_f
                    sz = (za + zb) * 0.5
                    mb.add_cylinder((sx, y_thick - 0.001, sz), (sx, y_thick + 0.0008, sz), 0.0042, 0.0042, "ac_cavity", segs=16)
                    mb.add_cylinder((sx, y_thick - 0.0005, sz), (sx, y_thick + 0.0005, sz), 0.0028, 0.0028, "chrome_polish", segs=14)
        # 端沿包边桥接板（位于玻璃上/下沿外部，闭合 U 型马鞍轮廓）
        if is_bottom:
            mb.add_box((xa, -y_thick + 0.001, za), (xb, y_thick - 0.001, -g_z), "ss_brushed_x", bevel=0.001, segs=1)
        else:
            mb.add_box((xa, -y_thick + 0.001, g_z), (xb, y_thick - 0.001, zb), "ss_brushed_x", bevel=0.001, segs=1)

        if has_lock:
            cx = (xa + xb) * 0.5
            cz = (za + zb) * 0.5
            # 室外(-Y)底锁钥匙孔锁环与铜质锁芯槽
            mb.add_lathe(
                (cx, -y_thick, cz), (0.0, -1.0, 0.0),
                [(0.0, 0.013), (0.0025, 0.012), (0.003, 0.0095)], "chrome_polish", segs=24,
            )
            mb.add_cylinder((cx, -y_thick - 0.001, cz), (cx, -y_thick - 0.0028, cz), 0.0085, 0.0085, "brass_core", segs=20)
            mb.add_box((cx - 0.0012, -y_thick - 0.0034, cz - 0.0055), (cx + 0.0012, -y_thick - 0.0024, cz + 0.0055), "ac_cavity")
            # 室内(+Y)底锁拇指旋钮
            mb.add_lathe(
                (cx, y_thick, cz), (0.0, 1.0, 0.0),
                [(0.0, 0.0125), (0.004, 0.011), (0.008, 0.0065)], "chrome_polish", segs=24,
            )
            mb.add_box((cx - 0.004, y_thick + 0.007, cz - 0.012), (cx + 0.004, y_thick + 0.018, cz + 0.012), "ss_brushed", bevel=0.002, segs=2)

    # 下门夹 + 上门夹（铰链端起于门框立挺与胶条内沿外侧 ±0.402，宽 164 mm 标准曲尺门夹，零穿模中门框与胶条）+ 底锁
    x_hinge_outer = -0.402 * sgn
    x_hinge_inner = -0.238 * sgn
    add_u_patch(x_hinge_outer, x_hinge_inner, -1.090, -1.020, 0.022, is_bottom=True)
    add_u_patch(x_hinge_outer, x_hinge_inner, 1.090, 1.020, 0.022, is_bottom=False)
    add_u_patch(0.3095 * sgn, 0.4345 * sgn, -1.090, -1.027, 0.022, is_bottom=True, has_lock=True)
    mb.finalize_into(obj, pal)


def build_doors_and_hardware(by_path, pal):
    """升级正门双面拉手、门夹底锁、磁力锁、读卡器及后门木门框、门扇、执手。"""
    count = 0
    # 1. 正门双面拉手与门夹底锁
    _build_glass_pull_handle(by_path["正门/正门左扇/双面拉手"], pal)
    _build_glass_pull_handle(by_path["正门/正门右扇/双面拉手"], pal)
    _build_glass_patch_and_lock(by_path["正门/正门左扇/门夹与底锁"], pal, is_left=True)
    _build_glass_patch_and_lock(by_path["正门/正门右扇/门夹与底锁"], pal, is_left=False)
    count += 4

    # 2. 正门磁力锁（loc=(1.2, 0.0, 2.14)，上接中门框横梁 z=2.200，留 1 mm 避让不穿框）
    mag_obj = by_path["正门/磁力锁"]
    mb_mag = MeshBuilder()
    # 拉丝阳极铝挤压主壳体（500×46×46 mm）
    mb_mag.add_box((-0.250, -0.024, 0.004), (0.250, 0.022, 0.050), "alu_brushed", bevel=0.0025, segs=2)
    # 顶部 L 型安装固定架（贴横梁底面 z = 0.059 -> 世界 2.199）
    mb_mag.add_box((-0.246, -0.026, 0.050), (0.246, 0.026, 0.059), "alu_brushed", bevel=0.0012, segs=1)
    mb_mag.add_box((-0.246, 0.021, 0.018), (0.246, 0.028, 0.059), "alu_brushed", bevel=0.001, segs=1)
    # 左右双电磁铁硅钢吸面（底面微突出 2 mm，带叠片凹槽）
    for sx in (-0.122, 0.122):
        mb_mag.add_box((sx - 0.095, -0.020, 0.001), (sx + 0.095, 0.018, 0.006), "mag_core", bevel=0.0008, segs=1)
        mb_mag.add_box((sx - 0.088, -0.010, 0.0002), (sx + 0.088, 0.008, 0.002), "ac_cavity")
        # 室外(-Y)微亮绿灯状态指示灯（带银色嵌圈）
        mb_mag.add_cylinder((sx + 0.068, -0.0235, 0.027), (sx + 0.068, -0.0252, 0.027), 0.0046, 0.0042, "chrome_polish", segs=16)
        mb_mag.add_cylinder((sx + 0.068, -0.0245, 0.027), (sx + 0.068, -0.0262, 0.027), 0.0028, 0.0026, "led_green", segs=14)
    # 固定架螺钉帽
    for sx in (-0.21, -0.07, 0.07, 0.21):
        mb_mag.add_cylinder((sx, 0.027, 0.040), (sx, 0.030, 0.040), 0.0032, 0.0032, "chrome_polish", segs=12)
    mb_mag.finalize_into(mag_obj, pal)
    count += 1

    # 3. 正门读卡器（loc=(2.10, -0.004, 1.24)，紧贴中门框右侧立挺及胶条外侧面 y=-0.0315 -> 局部 y=-0.0280）
    # 机身位于局部 y ∈ [-0.055, -0.0280]（世界 y ∈ [-0.059, -0.0320]），与中门框、胶条及正门右扇三零穿模
    rdr_obj = by_path["正门/读卡器"]
    mb_rdr = MeshBuilder()
    y_back = -0.0280
    # 贴框防滑背板与哑黑圆角主外壳
    mb_rdr.add_box((-0.026, y_back - 0.003, 0.004), (0.026, y_back, 0.136), "rubber_black", bevel=0.001, segs=1)
    mb_rdr.add_box((-0.028, y_back - 0.021, 0.002), (0.028, y_back - 0.002, 0.138), "reader_body", bevel=0.005, segs=3)
    # 前侧圆角黑玻璃面板（带精致高光倒角）
    mb_rdr.add_box((-0.026, y_back - 0.0255, 0.005), (0.026, y_back - 0.020, 0.135), "reader_glass", bevel=0.0032, segs=3)
    # 顶部细长微亮绿光状态指示条
    mb_rdr.add_box((-0.013, y_back - 0.0264, 0.118), (0.013, y_back - 0.0250, 0.122), "led_green", bevel=0.0008, segs=1)
    # 中部微光圆环感应区（细圆环发光）
    ring_a = np.linspace(0.0, tau, 32, endpoint=False)  # 刷卡感应微光圈圆周 32 点采样
    ring_pts = [Vector((0.0135 * cos(float(a)), y_back - 0.0262, 0.068 + 0.0135 * sin(float(a)))) for a in ring_a]
    mb_rdr.add_tube(ring_pts, 0.0011, "led_ring", segs=8, loop=True, cap=False, smooth=True)
    # 感应圈内微弱无线波纹中心点
    mb_rdr.add_cylinder((0.0, y_back - 0.0254, 0.068), (0.0, y_back - 0.0264, 0.068), 0.0025, 0.0022, "led_ring", segs=14)
    mb_rdr.finalize_into(rdr_obj, pal)
    count += 1

    # 4. 后门木门框（loc=(-2.29, 8.865, 0.0)，北墙洞口精确为世界 x ∈ [-2.75, -1.83], y ∈ [8.80, 9.00], z ∈ [0, 2.10]）
    # 局部坐标系下洞口为 x ∈ [-0.460, +0.460], y ∈ [-0.065, +0.135], z ∈ [0.000, 2.100]
    # 后门扇占局部 x ∈ [-0.450, +0.450], y ∈ [-0.012, +0.036] (含背面线槽)，z ∈ [0.003, 2.090]
    frame_obj = by_path["后门/木门框"]
    mb_fr = MeshBuilder()
    # 左右立框与顶横框（严嵌于墙洞口内部 x ∈ [-0.4595, -0.4525] / [+0.4525, +0.4595]，y ∈ [-0.065, +0.135] 零穿北墙！）
    for sx in (-1.0, 1.0):
        xa = -0.4595 if sx < 0 else 0.4525
        xb = -0.4525 if sx < 0 else 0.4595
        mb_fr.add_box((xa, -0.065, 0.000), (xb, 0.135, 2.0995), "wood_dark_trim", bevel=0.0012, segs=1)
        # 门挡企口条（位于门扇背面 +0.036 之后 y ∈ [+0.038, +0.064]，向内探出 12 mm）
        sa = -0.453 if sx < 0 else 0.440
        sb = -0.440 if sx < 0 else 0.453
        mb_fr.add_box((sa, 0.038, 0.000), (sb, 0.064, 2.092), "wood_dark_trim", bevel=0.0012, segs=1)
        # 企口内黑色隔音橡胶密封条（y ∈ [+0.0355, +0.0385]，留 0.5 mm 不侵门扇）
        ra = -0.451 if sx < 0 else 0.443
        rb = -0.443 if sx < 0 else 0.451
        mb_fr.add_box((ra, 0.0365, 0.004), (rb, 0.0390, 2.090), "rubber_black")
    # 顶横框（严格嵌于洞口顶 z ∈ [2.0925, 2.0995]）与顶门挡企口
    mb_fr.add_box((-0.4595, -0.065, 2.0925), (0.4595, 0.135, 2.0995), "wood_dark_trim", bevel=0.0012, segs=1)
    mb_fr.add_box((-0.452, 0.038, 2.080), (0.452, 0.064, 2.0925), "wood_dark_trim", bevel=0.0012, segs=1)
    mb_fr.add_box((-0.450, 0.0365, 2.082), (0.450, 0.0390, 2.091), "rubber_black")

    # 室内(-Y: 贴北墙内面 y=-0.0655 向前凸出)与室外(+Y: 贴北墙外面 y=+0.1355 向后凸出)两级阶梯门套线（零穿北墙！）
    for face_y, out_dir in ((-0.0655, -1.0), (0.1355, 1.0)):
        for step_idx, (w_out, depth_out, z_top_extra) in enumerate(((0.064, 0.012, 0.064), (0.044, 0.018, 0.044))):
            y0 = face_y + (out_dir * depth_out if out_dir < 0 else 0.0)
            y1 = face_y + (0.0 if out_dir < 0 else out_dir * depth_out)
            z_lo = 0.0805 if (out_dir < 0 and step_idx == 0) else 0.000
            if out_dir < 0 and step_idx == 1:
                y0, y1 = -0.084, -0.0805  # 室内二级凸线位于踢脚线(-0.080..-0.065)前方，直接落地 z=0.000！
            for sx in (-1.0, 1.0):
                xa = -(0.4525 + w_out) if sx < 0 else 0.4525
                xb = -0.4525 if sx < 0 else (0.4525 + w_out)
                mb_fr.add_box((xa, y0, z_lo), (xb, y1, 2.0925 + z_top_extra), "wood_dark_trim", bevel=0.002, segs=2)
            mb_fr.add_box(
                (-(0.4525 + w_out), y0, 2.0925),
                (0.4525 + w_out, y1, 2.0925 + z_top_extra),
                "wood_dark_trim",
                bevel=0.002,
                segs=2,
            )
    mb_fr.finalize_into(frame_obj, pal, wood_kind="深木")
    count += 1

    # 5. 后门扇（loc=(-2.74, 8.875, 0.0)，局部 x ∈ [0, 0.90]，铰链轴在 x=0，可绕 Z 开合）
    door_obj = by_path["后门/后门扇"]
    mb_dr = MeshBuilder()
    # 主实木复合门芯板（厚 44 mm：y ∈ [-0.022, +0.022]，底部留 3 mm 扫地缝 z ∈ [0.003, 2.090]）
    mb_dr.add_board((0.000, -0.022, 0.003), (0.900, 0.022, 2.090), "wood_dark_door", "wood_dark_trim", bevel=0.002, segs=2, main_axis=1)
    # 双面上下两组凹凸造型线槽框（室内面凸 6 mm，室外面凸 3.5 mm 以避让门挡企口）
    for sy, relief in ((-1.0, 0.0060), (1.0, 0.0035)):
        yf = sy * 0.022
        for pz0, pz1 in ((0.19, 0.87), (1.06, 1.91)):
            px0, px1 = 0.125, 0.775
            bw = 0.022  # 造型压线宽 22 mm
            y_in = yf if sy > 0 else yf - relief
            y_out = yf + relief if sy > 0 else yf
            mb_dr.add_box((px0, y_in, pz0), (px1, y_out, pz0 + bw), "wood_dark_trim", bevel=0.0018, segs=2)
            mb_dr.add_box((px0, y_in, pz1 - bw), (px1, y_out, pz1), "wood_dark_trim", bevel=0.0018, segs=2)
            mb_dr.add_box((px0, y_in, pz0 + bw), (px0 + bw, y_out, pz1 - bw), "wood_dark_trim", bevel=0.0018, segs=2)
            mb_dr.add_box((px1 - bw, y_in, pz0 + bw), (px1, y_out, pz1 - bw), "wood_dark_trim", bevel=0.0018, segs=2)
            yi2 = yf if sy > 0 else yf - relief * 0.45
            yo2 = yf + relief * 0.45 if sy > 0 else yf
            mb_dr.add_box((px0 + bw + 0.005, yi2, pz0 + bw + 0.005), (px1 - bw - 0.005, yo2, pz1 - bw - 0.005), "wood_dark_trim", bevel=0.001, segs=1)
    # 锁边不锈钢锁舌侧面板与橡胶静音密封条
    mb_dr.add_box((0.899, -0.011, 0.905), (0.9012, 0.011, 1.065), "ss_brushed", bevel=0.0006, segs=1)
    mb_dr.add_box((0.898, -0.0225, 0.015), (0.901, -0.0185, 2.082), "rubber_black")
    mb_dr.add_box((0.010, -0.0225, 2.089), (0.890, -0.0185, 2.0912), "rubber_black")
    # 铰链边（局部 x=+0.0045，室内 -Y 侧）3 枚不锈钢合页（严控世界 x >= -2.741，零穿模木门框 -2.7425）
    for hz in (0.28, 1.05, 1.82):
        mb_dr.add_cylinder((0.0045, -0.026, hz - 0.048), (0.0045, -0.026, hz + 0.048), 0.0052, 0.0052, "ss_brushed", segs=20, cap_bevel=0.0016)
        mb_dr.add_box((0.000, -0.0235, hz - 0.045), (0.008, 0.014, hz + 0.045), "ss_brushed", bevel=0.0008, segs=1)
        for gz in (-0.022, 0.0, 0.022):
            mb_dr.add_cylinder((0.0045, -0.026, hz + gz - 0.001), (0.0045, -0.026, hz + gz + 0.001), 0.0056, 0.0056, "ac_cavity", segs=16)
    mb_dr.finalize_into(door_obj, pal, wood_kind="深木")
    count += 1

    # 6. 后门扇执手（父对象后门扇，保持 loc=(0.77081, -0.05481, 0.980)）
    # 在执手局部坐标中：门扇室内面 y = -0.022 - (-0.05481) = +0.03281，室外面 y = +0.022 - (-0.05481) = +0.07681
    hdl_obj = by_path["后门/后门扇/执手"]
    mb_hd = MeshBuilder()
    for y_face, out_s in ((0.03281, -1.0), (0.07681, 1.0)):
        # (a) 圆形倒角玫瑰底座（Ø52 mm × 8 mm，中心位于 x=+0.038 靠近锁边）
        rx = 0.038
        rose_prof = [(0.000, 0.026), (0.0055, 0.026), (0.0080, 0.0235), (0.0085, 0.011)]
        mb_hd.add_lathe((rx, y_face, 0.0), (0.0, out_s, 0.0), rose_prof, "ss_brushed", segs=32)
        # 执手颈柱与曲柄人体工学把手
        neck_y = y_face + out_s * 0.044
        mb_hd.add_cylinder((rx, y_face + out_s * 0.008, 0.0), (rx, neck_y, 0.0), 0.0095, 0.0095, "ss_brushed", segs=22)
        lever_pts = _rounded_polyline([
            (rx, y_face + out_s * 0.032, 0.0),
            (rx, neck_y + out_s * 0.006, 0.0),
            (rx - 0.032, neck_y + out_s * 0.010, 0.0),
            (rx - 0.105, neck_y + out_s * 0.004, 0.0),
            (rx - 0.122, neck_y + out_s * 0.002, 0.0),
        ], 0.016, 10)
        mb_hd.add_tube(lever_pts, 0.009, "ss_brushed_x", segs=20, rx=0.0072, ry=0.0098)
        # (b) 下方独立锁芯圆玫瑰（dz = -0.072，带铜质锁芯槽/室内反锁旋钮）
        kz = -0.072
        mb_hd.add_lathe((rx, y_face, kz), (0.0, out_s, 0.0), rose_prof, "ss_brushed", segs=28)
        if out_s > 0:
            # 室外锁芯钥匙孔
            mb_hd.add_cylinder((rx, y_face + 0.008, kz), (rx, y_face + 0.010, kz), 0.0085, 0.0085, "brass_core", segs=20)
            mb_hd.add_box((rx - 0.0012, y_face + 0.0095, kz - 0.0055), (rx + 0.0012, y_face + 0.0106, kz + 0.0055), "ac_cavity")
        else:
            # 室内静音反锁旋钮
            mb_hd.add_box((rx - 0.004, y_face - 0.022, kz - 0.013), (rx + 0.004, y_face - 0.008, kz + 0.013), "chrome_polish", bevel=0.002, segs=2)
    mb_hd.finalize_into(hdl_obj, pal)
    count += 1
    return count


# ---------------------------------------------------------------------------
# 6. 家具精细化与五金（维修台面/支腿、多门矮柜、白色抽屉柜、工作桌 01..04、接待桌）
# ---------------------------------------------------------------------------


def _add_u_bow_handle(mb, face_x, center_y, center_z, *, vertical=True, span=0.128, proj=0.028, tube_r=0.0048, mat="ss_brushed"):
    """沿 +X 方向在柜门/抽屉正面安装精致 U 型不锈钢圆管弓形拉手 + 两枚底座垫圈。"""
    hs = span * 0.5
    if vertical:
        p0 = Vector((face_x, center_y, center_z - hs))
        p1 = Vector((face_x + proj, center_y, center_z - hs))
        p2 = Vector((face_x + proj, center_y, center_z + hs))
        p3 = Vector((face_x, center_y, center_z + hs))
    else:
        p0 = Vector((face_x, center_y - hs, center_z))
        p1 = Vector((face_x + proj, center_y - hs, center_z))
        p2 = Vector((face_x + proj, center_y + hs, center_z))
        p3 = Vector((face_x, center_y + hs, center_z))
    # 两枚 stepped 不锈钢底座垫圈（Ø15 mm × 2.5 mm）
    for base_p in (p0, p3):
        mb.add_lathe(
            base_p, (1.0, 0.0, 0.0),
            [(0.000, 0.0078), (0.0018, 0.0075), (0.0026, 0.0054)], mat, segs=20,
        )
    # 弓形圆管主体（两端顺滑圆角过渡）
    bow_pts = _rounded_polyline([p0 + Vector((0.002, 0.0, 0.0)), p1, p2, p3 + Vector((0.002, 0.0, 0.0))], 0.011, 8)
    mb.add_tube(bow_pts, tube_r, mat, segs=16, cap=False, smooth=True)


def _add_cam_lock(mb, face_x, center_y, center_z):
    """在 +X 柜门/抽屉面安装带外锁环、抛光锁芯与竖向钥匙槽的凸轮柜门锁。"""
    # 外斜边锁环（Ø23 mm）
    mb.add_lathe(
        (face_x, center_y, center_z), (1.0, 0.0, 0.0),
        [(0.000, 0.0118), (0.0022, 0.0112), (0.0034, 0.0092), (0.0036, 0.0078)],
        "ss_brushed", segs=28,
    )
    # 内锁芯圆柱（抛光铬钢 Ø15.5 mm）
    mb.add_cylinder(
        (face_x + 0.001, center_y, center_z),
        (face_x + 0.0044, center_y, center_z),
        0.0078, 0.0076, "chrome_polish", segs=24, cap_bevel=0.0006,
    )
    # 中心锁芯钥匙槽（清晰暗槽）
    mb.add_box(
        (face_x + 0.0038, center_y - 0.0011, center_z - 0.0048),
        (face_x + 0.0049, center_y + 0.0011, center_z + 0.0048),
        "ac_cavity",
    )


def _add_steel_leg_with_pad(mb, cx, cy, z_bot, z_top, *, leg_w=0.036):
    """方管钢桌腿（带焊接倒角）+ 底部螺杆与黑色防滑调平垫（底严格落于 z_bot）。"""
    hw = leg_w * 0.5
    pad_h = 0.011       # 黑色防滑橡胶调平垫高 11 mm（z_bot .. z_bot+0.011）
    stud_h = 0.006      # 调平螺杆露出 6 mm
    tube_z0 = z_bot + pad_h + stud_h
    # 黑色圆台防滑调平垫（底严格 z_bot）
    pad_prof = [
        (0.000, hw * 0.96),
        (0.003, hw * 0.98),
        (0.0085, hw * 0.90),
        (pad_h, hw * 0.65),
    ]
    mb.add_lathe((cx, cy, z_bot), (0.0, 0.0, 1.0), pad_prof, "rubber_black", segs=24)
    # 镀锌调节螺杆
    mb.add_cylinder((cx, cy, z_bot + pad_h - 0.001), (cx, cy, tube_z0 + 0.002), 0.0048, 0.0048, "chrome_polish", segs=14)
    # 管底塑料堵头与方管立柱（带 2.4 mm 倒角）
    mb.add_box((cx - hw + 0.0015, cy - hw + 0.0015, tube_z0 - 0.002), (cx + hw - 0.0015, cy + hw - 0.0015, tube_z0 + 0.002), "rubber_black", bevel=0.001, segs=1)
    mb.add_box((cx - hw, cy - hw, tube_z0), (cx + hw, cy + hw, z_top), "steel_frame", bevel=0.0024, segs=2)


def build_furniture(by_path, pal):
    """全面升级维修台面与支腿、多门矮柜、白色抽屉柜、工作桌 01..04 与接待桌。"""
    count = 0

    # ---- (1) 维修台面（顶严格锁死世界 z = 0.76000，局部 z ∈ [0.0, 0.035]） ----
    bench_obj = by_path["维修家具/维修台面"]
    mb_bt = MeshBuilder()
    mb_bt.add_board((-0.290, -1.800, 0.000), (0.290, 1.800, 0.035), "wood_bench", "wood_edge", bevel=0.0018, segs=2, main_axis=2)
    mb_bt.finalize_into(bench_obj, pal, wood_kind="浅木")
    count += 1

    # ---- (2) 维修台面 · 支腿（loc=(0, -1.25, -0.3625)，底面严格锁死 z_local=-0.3625 -> 世界 z=0.000） ----
    bleg_obj = by_path["维修家具/维修台面/支腿"]
    mb_bl = MeshBuilder()
    for sx in (-0.260, 0.260):
        for sy in (-0.520, 0.520):
            _add_steel_leg_with_pad(mb_bl, sx, sy, -0.3625, 0.3625, leg_w=0.036)
    # 顶围框横梁（局部 z ∈ [0.328, 0.3625] -> 世界 z ∈ [0.6905, 0.725]，位于白色抽屉柜顶 0.680 上方 10.5 mm 零穿模！）
    mb_bl.add_box((-0.278, -0.502, 0.328), (-0.242, 0.502, 0.3625), "steel_frame", bevel=0.002, segs=2)
    mb_bl.add_box((0.242, -0.502, 0.328), (0.278, 0.502, 0.3625), "steel_frame", bevel=0.002, segs=2)
    mb_bl.add_box((-0.242, -0.538, 0.328), (0.242, -0.502, 0.3625), "steel_frame", bevel=0.002, segs=2)
    mb_bl.add_box((-0.242, 0.502, 0.328), (0.242, 0.538, 0.3625), "steel_frame", bevel=0.002, segs=2)
    # 后侧底横撑（紧贴西墙侧，避让白色抽屉柜 y ∈ [-0.30, +0.28] -> 仅放外侧两端加强短横撑）
    mb_bl.add_box((-0.242, -0.534, -0.260), (0.242, -0.506, -0.232), "steel_frame", bevel=0.002, segs=2)
    mb_bl.add_box((-0.242, 0.506, -0.260), (0.242, 0.534, -0.232), "steel_frame", bevel=0.002, segs=2)
    mb_bl.finalize_into(bleg_obj, pal)
    count += 1

    # ---- (3) 多门矮柜柜体（loc=(-3.295, 5.800, 0.0)，世界 z ∈ [0.000, 0.725]） ----
    cab_obj = by_path["维修家具/多门矮柜"]
    mb_cb = MeshBuilder()
    # 内缩踢脚底座（z ∈ [0.004, 0.038]，前缩 22 mm）+ 6 枚落地防滑脚垫（底严格 z = 0.000）
    mb_cb.add_board((-0.285, -1.248, 0.004), (0.263, 1.248, 0.038), "wood_cab_body", "wood_edge", bevel=0.0014, segs=1, main_axis=2)
    for fy in np.linspace(-1.18, 1.18, 3):  # 沿柜长均匀排布 3 组底脚
        for fx in (-0.255, 0.235):
            mb_cb.add_cylinder((fx, float(fy), 0.000), (fx, float(fy), 0.0045), 0.016, 0.015, "rubber_black", segs=16)
    # 左右侧板、顶板、底板与 3 块竖向中隔板（前缘止于 x = +0.283，与门/抽屉背面 +0.2865 保持 3.5 mm 清晰阴影门缝）
    mb_cb.add_board((-0.285, -1.250, 0.038), (0.283, -1.232, 0.725), "wood_cab_body", "wood_edge", bevel=0.0016, segs=2, main_axis=1)
    mb_cb.add_board((-0.285, 1.232, 0.038), (0.283, 1.250, 0.725), "wood_cab_body", "wood_edge", bevel=0.0016, segs=2, main_axis=1)
    mb_cb.add_board((-0.285, -1.232, 0.038), (0.283, 1.232, 0.056), "wood_cab_body", "wood_edge", bevel=0.0014, segs=1, main_axis=2)
    mb_cb.add_board((-0.285, -1.232, 0.707), (0.283, 1.232, 0.725), "wood_cab_body", "wood_edge", bevel=0.0014, segs=1, main_axis=2)
    # 3 道竖向分格隔板（精确对准 4 跨之间的门缝：y = -0.622, -0.0045, +0.612）
    for div_y in (-0.622, -0.0045, 0.612):
        mb_cb.add_board((-0.270, div_y - 0.009, 0.056), (0.282, div_y + 0.009, 0.707), "wood_cab_body", "wood_edge", bevel=0.0012, segs=1, main_axis=1)
    # 柜内深色暗腔背衬（退后 18 mm，使所有 3 mm 门缝与抽屉缝透出深沉真实立体暗影）
    mb_cb.add_box((-0.285, -1.232, 0.056), (0.265, 1.232, 0.707), "cab_cavity")
    mb_cb.finalize_into(cab_obj, pal, wood_kind="浅木")
    count += 1

    # ---- (4) 多门矮柜 · 4 扇柜门、4 枚拉手、2 枚凸轮锁（保留原 Z 转轴与图面子件！） ----
    door_specs = [
        ("维修家具/多门矮柜/柜门 1-左", 0.0015, 0.2985),
        ("维修家具/多门矮柜/柜门 1-右", -0.2985, -0.0015),
        ("维修家具/多门矮柜/柜门 4-左", 0.0015, 0.2985),
        ("维修家具/多门矮柜/柜门 4-右", -0.2985, -0.0015),
    ]
    for dpath, dy0, dy1 in door_specs:
        d_obj = by_path[dpath]
        mb_d = MeshBuilder()
        # 保留前面 x = +0.0095，使既有子件「图面」(x = +0.012) 完整浮现零穿模
        mb_d.add_board((-0.0095, dy0, 0.0015), (0.0095, dy1, 0.6585), "wood_cab_front", "wood_edge", bevel=0.0016, segs=2, main_axis=0)
        mb_d.finalize_into(d_obj, pal, wood_kind="浅木")
        count += 1

        # 柜门竖向 U 型拉手（保留原父子与原点 loc.x = 0.02665，门前面在局部 x = 0.0095 - 0.02665 = -0.01715）
        h_obj = by_path[dpath + "/拉手"]
        mb_h = MeshBuilder()
        _add_u_bow_handle(mb_h, -0.01715, 0.0, 0.0, vertical=True, span=0.132, proj=0.030, tube_r=0.0048, mat="ss_brushed")
        mb_h.finalize_into(h_obj, pal)
        count += 1

        # 左门带凸轮柜门锁（保留原父子与原点 loc.x = 0.012，门前面在局部 x = 0.0095 - 0.012 = -0.0025）
        lock_path = dpath + "/锁"
        if lock_path in by_path:
            l_obj = by_path[lock_path]
            mb_l = MeshBuilder()
            _add_cam_lock(mb_l, -0.0025, 0.0, 0.0)
            mb_l.finalize_into(l_obj, pal)
            count += 1

    # ---- (5) 多门矮柜 · 8 个独立可拉出抽屉（保留原点、父子与图面子件！） ----
    for col_i in (2, 3):
        for row_i in (1, 2, 3, 4):
            drw_path = f"维修家具/多门矮柜/抽屉 {col_i}-{row_i}"
            drw_obj = by_path[drw_path]
            mb_drw = MeshBuilder()
            # 抽屉面板保留前面 x = -0.0035（既有「图面」子件在 x = -0.002 完整可见），四周微缩 1.5 mm 留清晰抽屉缝
            mb_drw.add_board((-0.0225, -0.3015, -0.0785), (-0.0035, 0.3015, 0.0785), "wood_cab_front", "wood_edge", bevel=0.0016, segs=2, main_axis=0)
            # 精致横向 U 型不锈钢弓形拉手 + 底座垫圈
            _add_u_bow_handle(mb_drw, -0.0035, 0.0, 0.014, vertical=False, span=0.146, proj=0.026, tube_r=0.0046, mat="ss_brushed_x")
            # 顶层抽屉（2-4, 3-4）左侧补装同款凸轮锁（避让右侧图面标签 y ∈ [0.12, 0.24]）
            if row_i == 4:
                _add_cam_lock(mb_drw, -0.0035, -0.238, 0.044)
            mb_drw.finalize_into(drw_obj, pal, wood_kind="浅木")
            count += 1

    # ---- (6) 白色抽屉柜（loc=(-3.31, 3.99, 0.05)，补齐 50 mm 落地底脚严格贴地 z=0.000） + 抽屉 1..3 ----
    wcab_obj = by_path["维修家具/白色抽屉柜"]
    mb_wc = MeshBuilder()
    # 柜体围板（局部 z ∈ [0.000, 0.630] -> 世界 z ∈ [0.050, 0.680]，带 1.6 mm 倒角与前部暗腔）
    mb_wc.add_box((-0.250, -0.290, 0.000), (0.248, -0.272, 0.630), "white_cab_body", bevel=0.0016, segs=2)
    mb_wc.add_box((-0.250, 0.272, 0.000), (0.248, 0.290, 0.630), "white_cab_body", bevel=0.0016, segs=2)
    mb_wc.add_box((-0.250, -0.272, 0.000), (0.248, 0.272, 0.018), "white_cab_body", bevel=0.0014, segs=1)
    mb_wc.add_box((-0.250, -0.272, 0.612), (0.248, 0.272, 0.630), "white_cab_body", bevel=0.0016, segs=2)
    mb_wc.add_box((-0.250, -0.272, 0.018), (0.232, 0.272, 0.612), "cab_cavity")
    # 4 枚 50 mm 落地柜脚组件（局部 z = -0.050 .. 0.000 -> 世界 z = 0.000 .. 0.050，严格落地！）
    for fx in (-0.195, 0.195):
        for fy in (-0.235, 0.235):
            # 橡胶底垫 + 金属支腿柱 + 顶固定法兰
            mb_wc.add_lathe(
                (fx, fy, -0.050), (0.0, 0.0, 1.0),
                [(0.000, 0.019), (0.004, 0.020), (0.009, 0.017)], "rubber_black", segs=20,
            )
            mb_wc.add_cylinder((fx, fy, -0.042), (fx, fy, -0.005), 0.013, 0.015, "steel_frame", segs=20)
            mb_wc.add_cylinder((fx, fy, -0.006), (fx, fy, 0.001), 0.022, 0.022, "steel_frame", segs=20)
    mb_wc.finalize_into(wcab_obj, pal)
    count += 1

    for idx_d in (1, 2, 3):
        wd_obj = by_path[f"维修家具/白色抽屉柜/抽屉 {idx_d}"]
        mb_wd = MeshBuilder()
        # 抽屉面板（x ∈ [-0.022, 0.002]，四周微缩留清晰阴影缝）
        mb_wd.add_box((-0.022, -0.281, -0.089), (0.002, 0.281, 0.089), "white_cab_front", bevel=0.0018, segs=2)
        # 抛光铬钢 U 型圆管拉手 + 底座垫圈
        _add_u_bow_handle(mb_wd, 0.002, 0.0, 0.054, vertical=False, span=0.148, proj=0.022, tube_r=0.0045, mat="chrome_polish")
        if idx_d == 3:
            _add_cam_lock(mb_wd, 0.002, 0.228, 0.054)
        mb_wd.finalize_into(wd_obj, pal)
        count += 1

    # ---- (7) 四拼桌：工作桌 01..04（顶严格锁死世界 z = 0.75000） + 桌腿（底严格锁死 z = 0.00000） ----
    for i in range(1, 5):
        t_path = f"四拼桌/工作桌 {i:02d}"
        t_obj = by_path[t_path]
        mb_t = MeshBuilder()
        mb_t.add_board((-0.339, -0.674, 0.710), (0.339, 0.674, 0.750), "wood_desk", "wood_edge", bevel=0.0018, segs=2, main_axis=2)
        mb_t.finalize_into(t_obj, pal, wood_kind="浅木")
        count += 1

        tl_obj = by_path[t_path + "/桌腿"]
        mb_tl = MeshBuilder()
        for sx in (-0.279, 0.279):
            for sy in (-0.614, 0.614):
                _add_steel_leg_with_pad(mb_tl, sx, sy, -0.355, 0.355, leg_w=0.036)
        # 桌下围框钢梁（局部 z ∈ [0.317, 0.355] -> 世界 z ∈ [0.672, 0.710]，高出所有工作椅扶手顶 0.658 达 14 mm！）
        mb_tl.add_box((-0.295, -0.596, 0.317), (-0.263, 0.596, 0.355), "steel_frame", bevel=0.002, segs=2)
        mb_tl.add_box((0.263, -0.596, 0.317), (0.295, 0.596, 0.355), "steel_frame", bevel=0.002, segs=2)
        mb_tl.add_box((-0.263, -0.630, 0.317), (0.263, -0.598, 0.355), "steel_frame", bevel=0.002, segs=2)
        mb_tl.add_box((-0.263, 0.598, 0.317), (0.263, 0.630, 0.355), "steel_frame", bevel=0.002, segs=2)
        # 端框低位拉杆（贴两端 y=±0.614，不挡坐姿腿部）
        mb_tl.add_box((-0.261, -0.626, -0.255), (0.261, -0.602, -0.231), "steel_frame", bevel=0.002, segs=2)
        mb_tl.add_box((-0.261, 0.602, -0.255), (0.261, 0.626, -0.231), "steel_frame", bevel=0.002, segs=2)
        mb_tl.finalize_into(tl_obj, pal)
        count += 1

    # ---- (8) 接待台/接待桌（顶严格锁死世界 z = 0.75000） + 接待桌 · 钢架（底严格锁死 z = 0.00000） ----
    rec_obj = by_path["接待台/接待桌"]
    mb_rec = MeshBuilder()
    mb_rec.add_board((-0.300, -0.565, 0.710), (0.300, 0.565, 0.750), "wood_desk", "wood_edge", bevel=0.0018, segs=2, main_axis=2)
    mb_rec.finalize_into(rec_obj, pal, wood_kind="浅木")
    count += 1

    rl_obj = by_path["接待台/接待桌/钢架"]
    mb_rl = MeshBuilder()
    # 两端闭环口字型钢架（y = ±0.525），底部垫 4 枚 10 mm 黑色橡胶防滑调平垫（严格落于局部 z=-0.355 -> 世界 z=0.000）
    for sy in (-0.525, 0.525):
        # 底部调平脚垫
        for sx in (-0.252, 0.252):
            mb_rl.add_lathe(
                (sx, sy, -0.355), (0.0, 0.0, 1.0),
                [(0.000, 0.017), (0.003, 0.0175), (0.009, 0.0145), (0.011, 0.011)], "rubber_black", segs=20,
            )
        # 底横钢梁（z ∈ [-0.345, -0.315]）
        mb_rl.add_box((-0.280, sy - 0.020, -0.345), (0.280, sy + 0.020, -0.315), "steel_frame", bevel=0.0025, segs=2)
        # 左右立柱（z ∈ [-0.315, +0.355]）
        mb_rl.add_box((-0.280, sy - 0.020, -0.315), (-0.240, sy + 0.020, 0.355), "steel_frame", bevel=0.0025, segs=2)
        mb_rl.add_box((0.240, sy - 0.020, -0.315), (0.280, sy + 0.020, 0.355), "steel_frame", bevel=0.0025, segs=2)
        # 端框上横梁
        mb_rl.add_box((-0.240, sy - 0.018, 0.320), (0.240, sy + 0.018, 0.355), "steel_frame", bevel=0.002, segs=2)
    # 纵向桌下连接托梁（局部 z ∈ [0.320, 0.355] -> 世界 z ∈ [0.675, 0.710]，高出接待椅扶手 0.658 达 17 mm！）
    mb_rl.add_box((-0.274, -0.505, 0.320), (-0.246, 0.505, 0.355), "steel_frame", bevel=0.002, segs=2)
    mb_rl.add_box((0.246, -0.505, 0.320), (0.274, 0.505, 0.355), "steel_frame", bevel=0.002, segs=2)
    mb_rl.finalize_into(rl_obj, pal)
    count += 1

    return count


# ---------------------------------------------------------------------------
# 7. 机位 70–73 注册与模块公共入口 apply() / CLI main()
# ---------------------------------------------------------------------------


def add_arch_mep_cameras(scene):
    """添加保留机位 70–73 并绑定时间轴标记，不修改既有 1–48 号相机与当前主相机。"""
    cam_col = scene.camera.users_collection[0] if scene.camera else scene.collection
    added = 0
    for frame, title, eye, target, lens, fstop in ARCH_MEP_CAMERAS:
        # 避免重复创建
        cam_obj = bpy.data.objects.get(title)
        if cam_obj is None:
            cam_data = bpy.data.cameras.new(title)
            cam_obj = bpy.data.objects.new(title, cam_data)
            cam_col.objects.link(cam_obj)
            added += 1
        else:
            cam_data = cam_obj.data
        cam_obj.location = Vector(eye)
        ray = Vector(target) - Vector(eye)
        cam_obj.rotation_euler = ray.to_track_quat("-Z", "Y").to_euler()
        cam_data.lens = lens
        cam_data.clip_start = 0.01
        cam_data.sensor_fit = "HORIZONTAL"
        cam_data.dof.use_dof = True
        cam_data.dof.aperture_fstop = fstop
        cam_data.dof.focus_distance = max(0.2, ray.length - 0.05)

        marker = next((m for m in scene.timeline_markers if m.frame == frame), None)
        if marker is None:
            marker = scene.timeline_markers.new(title, frame=frame)
        else:
            marker.name = title
        marker.camera = cam_obj
    scene.frame_end = max(scene.frame_end, 73)
    return added


def apply(scene, maps_dir=None, add_cameras=True) -> dict:
    """对场景执行 M6 空调、风扇、门窗五金与家具细节精细化升级，返回精简统计字典。"""
    del maps_dir  # 本模块纯程序化几何与只读复用场景节点组，无需外部贴图路径
    by_path = {o[PATH_KEY]: o for o in scene.objects if PATH_KEY in o}
    pal = build_palette()

    n_ac = build_ac_units(by_path, pal)
    n_fan = build_desk_fan(by_path, pal)
    n_door = build_doors_and_hardware(by_path, pal)
    n_furn = build_furniture(by_path, pal)
    n_cam = add_arch_mep_cameras(scene) if add_cameras else 0

    scene["机电五金版"] = True
    bpy.context.view_layer.update()

    # 采集台面顶高锁定核验值
    def _world_z_max(path):
        o = by_path[path]
        return round(max((o.matrix_world @ Vector(c)).z for c in o.bound_box), 6)

    return {
        "upgraded_objects": n_ac + n_fan + n_door + n_furn,
        "ac_and_pipes": n_ac,
        "desk_fan": n_fan,
        "doors_and_hardware": n_door,
        "furniture_and_hardware": n_furn,
        "materials_created": len(pal),
        "cameras_added": n_cam,
        "tabletop_z": {
            "维修台面": _world_z_max("维修家具/维修台面"),
            "工作桌 01": _world_z_max("四拼桌/工作桌 01"),
            "工作桌 02": _world_z_max("四拼桌/工作桌 02"),
            "工作桌 03": _world_z_max("四拼桌/工作桌 03"),
            "工作桌 04": _world_z_max("四拼桌/工作桌 04"),
            "接待桌": _world_z_max("接待台/接待桌"),
        },
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True, help="输出工程目录（严禁覆盖已有同名工程）")
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    args = parser.parse_args(argv)

    target = args.out.resolve() / "Wushan-Zhanguan-ArchMEP.blend"
    if target.exists():
        parser.error(f"目标工程已存在，拒绝覆盖：{target}")

    stats = apply(bpy.context.scene, add_cameras=True)
    target.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(target), compress=True)
    print("ARCH_MEP_STATS:", stats)


if __name__ == "__main__":
    main()
