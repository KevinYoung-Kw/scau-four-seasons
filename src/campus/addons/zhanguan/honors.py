# SPDX-License-Identifier: GPL-3.0-only
"""启林 37 栋首层社区空间 · M1 荣誉展陈精细建模与物理材质模块。

覆盖独占对象集合：
- 证书架/角钢架 1..2（含 层板 1..6、调平脚垫、紧固螺钉）
- 证书架/证书 01..24（原型 A 双层钻石斜边亚克力磁吸框 / 原型 B 细框玻璃装裱 / 原型 C 金属拉丝与红木牌匾）
- 风采墙/奖牌展台 01..06（3 mm 实体倒角、模块拼缝与 6 mm 炭黑底脚暗槽）
- 奖牌/奖牌 01..24（L1 雕边木框玻璃 / L2 3D 荷叶卷草浮雕盾框 / L3 无框斜边木托拉丝金属牌）

对外导出：
- apply(scene, maps_dir=None, add_cameras=True) -> dict
- main()（支持 --maps <dir> 与 --out <dir>，拒绝覆盖已有 Wushan-Zhanguan-Honors.blend）
"""

import argparse
from math import cos, pi, radians, sin
from pathlib import Path
import sys
import tempfile

import bmesh
import bpy
from mathutils import Matrix, Vector as V
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import honors_maps  # noqa: E402

PATH = "部件路径"
UV_HONORS = "荣誉版面"
UV_PRINT = "印刷版面"
UV_WOOD = "木纹 · 米制"
OUT_BLEND = "Wushan-Zhanguan-Honors.blend"

# 层板与展台基准高度参数（严格锁死与基线一致）
RACK_X = 5.180
RACK_YS = (0.5845, 1.3965)
SHELF_Z0 = 0.121
SHELF_STEP = 0.350
PEDESTAL_HS = (0.646, 0.482, 0.522, 0.438, 0.508, 0.471)
PEDESTAL_X0 = -3.285
PEDESTAL_DX = 0.481

# 物理防穿模微间隙（0.2 mm，严格低于 0.5 mm 接地公差）
SEAT_EPS = 0.0002

# 右廊 24 件证书原型与图集槽位映射（编号 1..24）
CERT_PROTO_A = {5, 6, 7, 8, 9, 10, 19, 20, 21, 22}
CERT_PROTO_B = {11, 12, 13, 14, 23, 24}
CERT_PROTO_C = {1, 2, 3, 4, 15, 16, 17, 18}

CERT_SLOTS = {
    1: "gold_plain",
    2: "league",
    3: "unit",
    4: "union",
    5: "cert_award",
    6: "cert_comp",
    7: "cert_award",
    8: "cert_honor",
    9: "cert_award",
    10: "cert_merit",
    11: "cert_award",
    12: "cert_comp",
    13: "cert_award",
    14: "cert_honor",
    15: "gold_plain",
    16: "league",
    17: "gold_plain",
    18: "red_plain",
    19: "cert_award",
    20: "cert_honor",
    21: "cert_comp",
    22: "cert_merit",
    23: "cert_award",
    24: "cert_merit",
}

# 左廊 24 面奖牌原型与图集槽位映射（编号 1..24）
MEDAL_WIDE = {6, 14, 22}
MEDAL_L2 = {3, 4, 7, 9, 13, 19}
MEDAL_L3 = {1, 15, 18, 24}
MEDAL_SLOTS = {
    1: "plaque_bronze_v",
    2: "plaque_gold_v",
    3: "plaque_silver_v",
    4: "plaque_gold_v",
    5: "plaque_silver_v",
    6: "plaque_gold_h",
    7: "plaque_silver_v",
    8: "plaque_silver_v",
    9: "plaque_silver_v",
    10: "plaque_honor_v",
    11: "plaque_silver_v",
    12: "plaque_silver_v",
    13: "plaque_gold_v",
    14: "plaque_org_h",
    15: "plaque_gold_v",
    16: "plaque_silver_v",
    17: "plaque_silver_v",
    18: "plaque_bronze_v",
    19: "plaque_silver_v",
    20: "plaque_gold_v",
    21: "plaque_honor_v",
    22: "plaque_gold_h",
    23: "plaque_gold_v",
    24: "plaque_bronze_v",
}


# ---------------------------------------------------------------------------
# 材质与节点组构建（全部新建资产以“荣誉 · ”为前缀，仅只读调用“启林 37 · *”）
# ---------------------------------------------------------------------------

def _new_material(name: str, diffuse=(0.5, 0.5, 0.5, 1.0)) -> bpy.types.Material:
    """新建或重置指定名称的荣誉专用材质，不碰触其他既有材质。"""
    old = bpy.data.materials.get(name)
    if old is not None:
        mat = old
        if mat.node_tree is None:
            mat.use_nodes = True
        mat.node_tree.nodes.clear()
    else:
        mat = bpy.data.materials.new(name)
        if mat.node_tree is None:
            mat.use_nodes = True
        mat.node_tree.nodes.clear()
    mat.diffuse_color = diffuse
    return mat


def _ensure_image(filepath: Path, colorspace: str) -> bpy.types.Image:
    """加载并打包贴图文件，确保 .blend 脱离外部目录亦可独立渲染。"""
    name = f"荣誉 · {filepath.name}"
    old = bpy.data.images.get(name)
    if old is not None:
        bpy.data.images.remove(old, do_unlink=True)
    img = bpy.data.images.load(str(filepath))
    img.name = name
    img.colorspace_settings.name = colorspace
    img.pack()
    img.filepath_raw = "//maps/" + filepath.name
    return img


def _build_arch_glass(
    name: str,
    ior: float,
    trans_color: tuple[float, float, float, float],
    glossy_color: tuple[float, float, float, float],
    roughness: float,
    extra_fresnel: float = 0.0,
    max_reflect: float = 0.28,
) -> bpy.types.Material:
    """Cycles 建筑薄玻璃阴影穿透材质：屏蔽背面全内反射(TIR)，保留正面柔和斜角高光与阴影穿透。"""
    mat = _new_material(name, diffuse=trans_color)
    nt = mat.node_tree
    nodes, links = nt.nodes, nt.links

    lp = nodes.new("ShaderNodeLightPath")
    lp.location = (-520, 320)

    geom = nodes.new("ShaderNodeNewGeometry")
    geom.location = (-740, 260)

    # 薄玻璃两面折射相互抵消，背面直接屏蔽全内反射，彻底避免大斜角下奖牌玻璃变黑镜
    front_mask = nodes.new("ShaderNodeMath")
    front_mask.operation = "SUBTRACT"
    front_mask.use_clamp = True
    front_mask.location = (-520, 220)
    front_mask.inputs[0].default_value = 1.0
    links.new(geom.outputs["Backfacing"], front_mask.inputs[1])

    fresnel = nodes.new("ShaderNodeFresnel")
    fresnel.location = (-520, 60)
    fresnel.inputs["IOR"].default_value = ior

    fac_out = fresnel.outputs["Fac"]
    if extra_fresnel > 0.0:
        add_n = nodes.new("ShaderNodeMath")
        add_n.operation = "ADD"
        add_n.use_clamp = True
        add_n.location = (-360, 60)
        add_n.inputs[1].default_value = extra_fresnel
        links.new(fac_out, add_n.inputs[0])
        fac_out = add_n.outputs["Value"]

    cap_n = nodes.new("ShaderNodeMath")
    cap_n.operation = "MINIMUM"
    cap_n.location = (-230, 80)
    cap_n.inputs[1].default_value = max_reflect
    links.new(fac_out, cap_n.inputs[0])

    mul_front = nodes.new("ShaderNodeMath")
    mul_front.operation = "MULTIPLY"
    mul_front.use_clamp = True
    mul_front.location = (-120, 140)
    links.new(cap_n.outputs["Value"], mul_front.inputs[0])
    links.new(front_mask.outputs["Value"], mul_front.inputs[1])
    fac_out = mul_front.outputs["Value"]

    trans_vis = nodes.new("ShaderNodeBsdfTransparent")
    trans_vis.location = (-310, -80)
    trans_vis.inputs["Color"].default_value = trans_color

    glossy = nodes.new("ShaderNodeBsdfGlossy")
    glossy.location = (-310, -230)
    glossy.inputs["Color"].default_value = glossy_color
    glossy.inputs["Roughness"].default_value = roughness

    mix_vis = nodes.new("ShaderNodeMixShader")
    mix_vis.location = (40, -60)
    links.new(fac_out, mix_vis.inputs["Fac"])
    links.new(trans_vis.outputs["BSDF"], mix_vis.inputs[1])
    links.new(glossy.outputs["BSDF"], mix_vis.inputs[2])

    trans_shadow = nodes.new("ShaderNodeBsdfTransparent")
    trans_shadow.location = (40, 180)
    trans_shadow.inputs["Color"].default_value = (1.0, 1.0, 1.0, 1.0)

    mix_shadow = nodes.new("ShaderNodeMixShader")
    mix_shadow.location = (260, 80)
    links.new(lp.outputs["Is Shadow Ray"], mix_shadow.inputs["Fac"])
    links.new(mix_vis.outputs["Shader"], mix_shadow.inputs[1])
    links.new(trans_shadow.outputs["BSDF"], mix_shadow.inputs[2])

    out = nodes.new("ShaderNodeOutputMaterial")
    out.location = (480, 80)
    links.new(mix_shadow.outputs["Shader"], out.inputs["Surface"])
    return mat


def _build_face_node_group(albedo_img: bpy.types.Image, pbr_img: bpy.types.Image) -> bpy.types.NodeTree:
    """构建共享节点组「荣誉 · 牌面与纸张」：按 R=金属度、G=蚀刻高度、B=粗糙度驱动 Principled BSDF。"""
    ng_name = "荣誉 · 牌面与纸张"
    old = bpy.data.node_groups.get(ng_name)
    if old is not None:
        bpy.data.node_groups.remove(old, do_unlink=True)

    ng = bpy.data.node_groups.new(ng_name, "ShaderNodeTree")
    iface = ng.interface
    s_metal = iface.new_socket("金属开关", in_out="INPUT", socket_type="NodeSocketFloat")
    s_metal.default_value = 0.0
    s_metal.min_value = 0.0
    s_metal.max_value = 1.0

    s_brush = iface.new_socket("拉丝强度", in_out="INPUT", socket_type="NodeSocketFloat")
    s_brush.default_value = 0.05
    s_brush.min_value = 0.0
    s_brush.max_value = 0.25

    s_aniso = iface.new_socket("各向异性", in_out="INPUT", socket_type="NodeSocketFloat")
    s_aniso.default_value = 0.65
    s_aniso.min_value = 0.0
    s_aniso.max_value = 1.0

    s_coat = iface.new_socket("清漆权重", in_out="INPUT", socket_type="NodeSocketFloat")
    s_coat.default_value = 0.30
    s_coat.min_value = 0.0
    s_coat.max_value = 1.0

    s_ior = iface.new_socket("折射率", in_out="INPUT", socket_type="NodeSocketFloat")
    s_ior.default_value = 1.49

    iface.new_socket("Shader", in_out="OUTPUT", socket_type="NodeSocketShader")

    nodes, links = ng.nodes, ng.links
    gin = nodes.new("NodeGroupInput")
    gin.location = (-960, -140)
    gout = nodes.new("NodeGroupOutput")
    gout.location = (560, 80)

    uv = nodes.new("ShaderNodeUVMap")
    uv.uv_map = UV_HONORS
    uv.location = (-960, 260)

    tex_alb = nodes.new("ShaderNodeTexImage")
    tex_alb.image = albedo_img
    tex_alb.extension = "EXTEND"
    tex_alb.location = (-660, 360)
    links.new(uv.outputs["UV"], tex_alb.inputs["Vector"])

    tex_pbr = nodes.new("ShaderNodeTexImage")
    tex_pbr.image = pbr_img
    tex_pbr.extension = "EXTEND"
    tex_pbr.location = (-660, 60)
    links.new(uv.outputs["UV"], tex_pbr.inputs["Vector"])

    sep = nodes.new("ShaderNodeSeparateColor")
    sep.location = (-360, 60)
    links.new(tex_pbr.outputs["Color"], sep.inputs["Color"])

    # R 乘以单件金属开关接 Metallic
    mul_metal = nodes.new("ShaderNodeMath")
    mul_metal.operation = "MULTIPLY"
    mul_metal.use_clamp = True
    mul_metal.location = (-120, 220)
    links.new(sep.outputs["Red"], mul_metal.inputs[0])
    links.new(gin.outputs["金属开关"], mul_metal.inputs[1])

    # B 叠加水平微拉丝噪点接 Roughness
    map_brush = nodes.new("ShaderNodeMapping")
    map_brush.location = (-660, -240)
    map_brush.inputs["Scale"].default_value = (6.0, 220.0, 1.0)
    links.new(uv.outputs["UV"], map_brush.inputs["Vector"])

    noise = nodes.new("ShaderNodeTexNoise")
    noise.location = (-440, -240)
    noise.inputs["Scale"].default_value = 3.5
    noise.inputs["Detail"].default_value = 6.0
    noise.inputs["Roughness"].default_value = 0.55
    links.new(map_brush.outputs["Vector"], noise.inputs["Vector"])

    sub_n = nodes.new("ShaderNodeMath")
    sub_n.operation = "SUBTRACT"
    sub_n.location = (-240, -240)
    links.new(noise.outputs["Fac"], sub_n.inputs[0])
    sub_n.inputs[1].default_value = 0.5

    mul_n = nodes.new("ShaderNodeMath")
    mul_n.operation = "MULTIPLY"
    mul_n.location = (-60, -240)
    links.new(sub_n.outputs["Value"], mul_n.inputs[0])
    links.new(gin.outputs["拉丝强度"], mul_n.inputs[1])

    # 金属牌面适当抬高粗糙度至柔和缎面拉丝范围，避免斜视暗墙时发黑并柔化局部反光斑。
    mul_metal_r = nodes.new("ShaderNodeMath")
    mul_metal_r.operation = "MULTIPLY"
    mul_metal_r.location = (-120, 40)
    links.new(mul_metal.outputs["Value"], mul_metal_r.inputs[0])
    mul_metal_r.inputs[1].default_value = 0.115

    add_rough_base = nodes.new("ShaderNodeMath")
    add_rough_base.operation = "ADD"
    add_rough_base.location = (-10, 40)
    links.new(sep.outputs["Blue"], add_rough_base.inputs[0])
    links.new(mul_metal_r.outputs["Value"], add_rough_base.inputs[1])

    add_rough = nodes.new("ShaderNodeMath")
    add_rough.operation = "ADD"
    add_rough.use_clamp = True
    add_rough.location = (110, 40)
    links.new(add_rough_base.outputs["Value"], add_rough.inputs[0])
    links.new(mul_n.outputs["Value"], add_rough.inputs[1])

    # G 接 Bump(Distance=0.00018) 增强蚀刻字迹与边框在斜角下的立体高光层次
    bump = nodes.new("ShaderNodeBump")
    bump.location = (80, -160)
    bump.inputs["Strength"].default_value = 1.0
    bump.inputs["Distance"].default_value = 0.00018
    links.new(sep.outputs["Green"], bump.inputs["Height"])

    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (280, 120)
    links.new(tex_alb.outputs["Color"], bsdf.inputs["Base Color"])
    links.new(mul_metal.outputs["Value"], bsdf.inputs["Metallic"])
    links.new(add_rough.outputs["Value"], bsdf.inputs["Roughness"])
    links.new(gin.outputs["各向异性"], bsdf.inputs["Anisotropic"])
    links.new(gin.outputs["清漆权重"], bsdf.inputs["Coat Weight"])
    bsdf.inputs["Coat Roughness"].default_value = 0.16
    links.new(gin.outputs["折射率"], bsdf.inputs["IOR"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Coat Normal"])

    links.new(bsdf.outputs["BSDF"], gout.inputs["Shader"])
    return ng


def _build_q37_wrapper(
    name: str,
    group_name: str,
    color: tuple[float, float, float, float],
    roughness: float,
    bump_mm: float,
    *,
    use_wood_uv: bool = False,
    coat: float = 0.0,
    metallic: float = 0.0,
    ior: float = 1.49,
) -> bpy.types.Material:
    """只读调用既有共享节点组「启林 37 · *」构建荣誉专用材质（若缺省则自动回退到标准 Principled）。"""
    mat = _new_material(name, diffuse=color)
    nt = mat.node_tree
    nodes, links = nt.nodes, nt.links

    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (220, 120)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Coat Weight"].default_value = coat
    bsdf.inputs["IOR"].default_value = ior

    out = nodes.new("ShaderNodeOutputMaterial")
    out.location = (520, 120)
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    shared = bpy.data.node_groups.get(group_name)
    if shared is not None:
        grp = nodes.new("ShaderNodeGroup")
        grp.node_tree = shared
        grp.location = (-120, 120)
        grp.inputs["基色"].default_value = color
        grp.inputs["粗糙度"].default_value = roughness
        grp.inputs["起伏 mm"].default_value = bump_mm
        if use_wood_uv:
            uv = nodes.new("ShaderNodeUVMap")
            uv.uv_map = UV_WOOD
            uv.location = (-400, 40)
            links.new(uv.outputs["UV"], grp.inputs["坐标 m"])
        else:
            tc = nodes.new("ShaderNodeTexCoord")
            tc.location = (-400, 40)
            links.new(tc.outputs["Object"], grp.inputs["坐标 m"])
        links.new(grp.outputs["漫反射与反射色"], bsdf.inputs["Base Color"])
        links.new(grp.outputs["粗糙度"], bsdf.inputs["Roughness"])
        links.new(grp.outputs["法线"], bsdf.inputs["Normal"])
        if coat > 0.0:
            links.new(grp.outputs["法线"], bsdf.inputs["Coat Normal"])
            links.new(grp.outputs["粗糙度"], bsdf.inputs["Coat Roughness"])
    else:
        bsdf.inputs["Base Color"].default_value = color
        bsdf.inputs["Roughness"].default_value = roughness
    return mat


def _build_relief_metal(
    name: str,
    crevice_rgb: tuple[float, float, float, float],
    peak_rgb: tuple[float, float, float, float],
    rough_peak: float = 0.18,
    rough_crevice: float = 0.42,
) -> bpy.types.Material:
    """浮雕银/金盾框材质：Metallic=1.0 并用 Ambient Occlusion 压暗凹槽、提高凹槽粗糙度。"""
    mat = _new_material(name, diffuse=peak_rgb)
    nt = mat.node_tree
    nodes, links = nt.nodes, nt.links

    ao = nodes.new("ShaderNodeAmbientOcclusion")
    ao.samples = 16
    ao.inputs["Distance"].default_value = 0.012
    ao.location = (-520, 180)

    ramp_col = nodes.new("ShaderNodeValToRGB")
    ramp_col.location = (-260, 260)
    ramp_col.color_ramp.elements[0].position = 0.18
    ramp_col.color_ramp.elements[0].color = crevice_rgb
    ramp_col.color_ramp.elements[1].position = 0.88
    ramp_col.color_ramp.elements[1].color = peak_rgb
    links.new(ao.outputs["AO"], ramp_col.inputs["Fac"])

    mr = nodes.new("ShaderNodeMapRange")
    mr.location = (-260, 0)
    mr.inputs["From Min"].default_value = 0.15
    mr.inputs["From Max"].default_value = 0.90
    mr.inputs["To Min"].default_value = rough_crevice
    mr.inputs["To Max"].default_value = rough_peak
    links.new(ao.outputs["AO"], mr.inputs["Value"])

    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (80, 140)
    bsdf.inputs["Metallic"].default_value = 1.0
    bsdf.inputs["Coat Weight"].default_value = 0.12
    bsdf.inputs["Coat Roughness"].default_value = 0.16
    links.new(ramp_col.outputs["Color"], bsdf.inputs["Base Color"])
    links.new(mr.outputs["Result"], bsdf.inputs["Roughness"])

    out = nodes.new("ShaderNodeOutputMaterial")
    out.location = (380, 140)
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def _build_simple_pbr(
    name: str,
    color: tuple[float, float, float, float],
    roughness: float,
    metallic: float = 0.0,
    anisotropic: float = 0.0,
    coat: float = 0.0,
    ior: float = 1.49,
) -> bpy.types.Material:
    """简洁物理材质（五金件、卡纸、橡胶脚垫、炭黑暗槽等）。"""
    mat = _new_material(name, diffuse=color)
    nt = mat.node_tree
    nodes, links = nt.nodes, nt.links

    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (0, 120)
    bsdf.inputs["Base Color"].default_value = color
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Anisotropic"].default_value = anisotropic
    bsdf.inputs["Coat Weight"].default_value = coat
    bsdf.inputs["IOR"].default_value = ior

    out = nodes.new("ShaderNodeOutputMaterial")
    out.location = (320, 120)
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def build_materials(maps_dir: Path) -> dict[str, bpy.types.Material]:
    """构建并返回全部荣誉展陈专用物理材质字典。"""
    albedo_path = maps_dir / "honors_albedo.png"
    pbr_path = maps_dir / "honors_pbr.png"
    if not albedo_path.exists() or not pbr_path.exists():
        albedo_path, pbr_path = honors_maps.generate(maps_dir)

    alb_img = _ensure_image(albedo_path, "sRGB")
    pbr_img = _ensure_image(pbr_path, "Non-Color")
    face_ng = _build_face_node_group(alb_img, pbr_img)

    def _face_mat(name: str, metal_sw: float, brush: float, aniso: float, coat: float, ior: float, diff):
        mat = _new_material(name, diffuse=diff)
        nt = mat.node_tree
        nodes, links = nt.nodes, nt.links
        grp = nodes.new("ShaderNodeGroup")
        grp.node_tree = face_ng
        grp.location = (-80, 120)
        grp.inputs["金属开关"].default_value = metal_sw
        grp.inputs["拉丝强度"].default_value = brush
        grp.inputs["各向异性"].default_value = aniso
        grp.inputs["清漆权重"].default_value = coat
        grp.inputs["折射率"].default_value = ior
        out = nodes.new("ShaderNodeOutputMaterial")
        out.location = (220, 120)
        links.new(grp.outputs["Shader"], out.inputs["Surface"])
        return mat

    mats = {
        "acrylic_face": _build_arch_glass(
            "荣誉 · 亚克力面板",
            ior=1.49,
            trans_color=(0.968, 0.990, 0.986, 1.0),
            glossy_color=(0.975, 0.996, 0.992, 1.0),
            roughness=0.024,
            max_reflect=0.26,
        ),
        "acrylic_bevel": _build_arch_glass(
            "荣誉 · 亚克力抛光斜边",
            ior=1.49,
            trans_color=(0.86, 0.965, 0.942, 1.0),
            glossy_color=(0.80, 0.985, 0.955, 1.0),
            roughness=0.018,
            extra_fresnel=0.14,
            max_reflect=0.44,
        ),
        "glass": _build_arch_glass(
            "荣誉 · 细框玻璃",
            ior=1.52,
            trans_color=(0.972, 0.992, 0.986, 1.0),
            glossy_color=(0.975, 0.996, 0.992, 1.0),
            roughness=0.024,
            max_reflect=0.22,
        ),
        "face_metal": _face_mat("荣誉 · 金属牌面", 0.78, 0.055, 0.58, 0.24, 1.49, (0.84, 0.68, 0.36, 1.0)),
        "face_paper": _face_mat("荣誉 · 纸质证书面", 0.0, 0.0, 0.0, 0.0, 1.43, (0.92, 0.90, 0.85, 1.0)),
        "redwood": _build_q37_wrapper(
            "荣誉 · 红木雕边框", "启林 37 · 深木", (0.315, 0.114, 0.072, 1.0), 0.26, 0.085, use_wood_uv=True, coat=0.38
        ),
        "walnut": _build_q37_wrapper(
            "荣誉 · 胡桃木框", "启林 37 · 深木", (0.215, 0.086, 0.048, 1.0), 0.28, 0.085, use_wood_uv=True, coat=0.32
        ),
        "steel": _build_q37_wrapper(
            "荣誉 · 哑黑喷粉钢", "启林 37 · 喷粉钢", (0.036, 0.039, 0.044, 1.0), 0.41, 0.045
        ),
        "frame_black": _build_q37_wrapper(
            "荣誉 · 炭黑金属框", "启林 37 · 喷粉钢", (0.052, 0.056, 0.064, 1.0), 0.30, 0.035, coat=0.22
        ),
        "ped_red": _build_q37_wrapper(
            "荣誉 · 展台烤漆红", "启林 37 · 烤漆", (0.5395, 0.0110, 0.0160, 1.0), 0.28, 0.018, coat=0.18
        ),
        "ped_blue": _build_q37_wrapper(
            "荣誉 · 展台烤漆蓝", "启林 37 · 烤漆", (0.0033, 0.0976, 0.3712, 1.0), 0.28, 0.018, coat=0.18
        ),
        "relief_silver": _build_relief_metal(
            "荣誉 · 浮雕银盾框", (0.38, 0.40, 0.43, 1.0), (0.90, 0.91, 0.93, 1.0), 0.18, 0.40
        ),
        "relief_gold": _build_relief_metal(
            "荣誉 · 浮雕金盾框", (0.44, 0.27, 0.09, 1.0), (0.96, 0.72, 0.28, 1.0), 0.18, 0.38
        ),
        "brass_trim": _build_simple_pbr("荣誉 · 拉丝黄铜金线", (0.96, 0.70, 0.28, 1.0), 0.20, 0.95, 0.45, coat=0.18),
        "brass_pin": _build_simple_pbr("荣誉 · 抛光黄铜角钉", (0.96, 0.70, 0.28, 1.0), 0.15, 1.0, 0.15),
        "nickel": _build_simple_pbr("荣誉 · 镀镍磁吸柱", (0.78, 0.79, 0.81, 1.0), 0.15, 1.0, 0.20),
        "silver_alu": _build_simple_pbr("荣誉 · 拉丝银铝框", (0.84, 0.86, 0.88, 1.0), 0.22, 0.92, 0.42, coat=0.18),
        "bolt_black": _build_simple_pbr("荣誉 · 黑化内六角螺钉", (0.055, 0.058, 0.064, 1.0), 0.32, 0.88),
        "zinc_stem": _build_simple_pbr("荣誉 · 镀锌螺杆", (0.62, 0.64, 0.66, 1.0), 0.34, 0.95),
        "rubber": _build_simple_pbr("荣誉 · 哑黑橡胶脚垫", (0.018, 0.019, 0.021, 1.0), 0.72, 0.0, ior=1.43),
        "matboard": _build_simple_pbr("荣誉 · 白卡纸衬边", (0.89, 0.875, 0.84, 1.0), 0.78, 0.0, ior=1.43),
        "backing": _build_simple_pbr("荣誉 · 深灰背板", (0.042, 0.042, 0.046, 1.0), 0.68, 0.0, ior=1.45),
        "toe_kick": _build_simple_pbr("荣誉 · 展台炭黑底脚", (0.014, 0.015, 0.018, 1.0), 0.56, 0.0),
    }
    return mats


# ---------------------------------------------------------------------------
# 通用多材质精密网格构建器（支持多 UV 层、每面法向校核、实体倒角与放样）
# ---------------------------------------------------------------------------

class MeshBuilder:
    """支持多材质槽与多 UV 层（木纹 · 米制 / 荣誉版面 / 印刷版面）的流形网格构造器。"""

    def __init__(self, uv_names: tuple[str, ...] = ()):
        self.verts: list[tuple[float, float, float]] = []
        self.faces: list[tuple[int, ...]] = []
        self.mat_ids: list[int] = []
        self.smooth_flags: list[bool] = []
        self.mats: list[bpy.types.Material] = []
        self._mat_map: dict[str, int] = {}
        self.uv_names = tuple(uv_names)
        self.uvs: dict[str, list[tuple[float, float]]] = {u: [] for u in self.uv_names}

    def mat_slot(self, mat: bpy.types.Material) -> int:
        idx = self._mat_map.get(mat.name)
        if idx is None:
            idx = len(self.mats)
            self._mat_map[mat.name] = idx
            self.mats.append(mat)
        return idx

    def add_v(self, pt) -> int:
        idx = len(self.verts)
        self.verts.append((float(pt[0]), float(pt[1]), float(pt[2])))
        return idx

    def add_face(
        self,
        ids: tuple[int, ...] | list[int],
        mat: bpy.types.Material,
        smooth: bool = False,
        uv_map: dict[str, list[tuple[float, float]]] | None = None,
    ) -> None:
        slot = self.mat_slot(mat)
        f = tuple(ids)
        self.faces.append(f)
        self.mat_ids.append(slot)
        self.smooth_flags.append(smooth)
        for uname in self.uv_names:
            if uv_map and uname in uv_map:
                self.uvs[uname].extend(uv_map[uname])
            else:
                # 兜底按顶点投影生成非退化 UV
                pts = [self.verts[i] for i in f]
                self.uvs[uname].extend((p[0] + p[1], p[2]) for p in pts)

    def shift_z(self, dz: float) -> None:
        """沿局部 Z 轴整体平移所有顶点（用于精确锁死 z_local=0 接地）。"""
        if abs(dz) < 1e-9:
            return
        self.verts = [(x, y, z + dz) for (x, y, z) in self.verts]

    def min_z(self) -> float:
        return min(v[2] for v in self.verts)

    def add_box(
        self,
        center,
        size,
        mat: bpy.types.Material,
        basis: Matrix | None = None,
        uv_wood: bool = False,
    ) -> None:
        """添加标准闭合六面体，法向严格朝外。"""
        cx, cy, cz = center
        hx, hy, hz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
        rot = basis if basis is not None else Matrix.Identity(3)
        c = V((cx, cy, cz))
        corners = [
            c + rot @ V((-hx, -hy, -hz)),
            c + rot @ V((+hx, -hy, -hz)),
            c + rot @ V((+hx, +hy, -hz)),
            c + rot @ V((-hx, +hy, -hz)),
            c + rot @ V((-hx, -hy, +hz)),
            c + rot @ V((+hx, -hy, +hz)),
            c + rot @ V((+hx, +hy, +hz)),
            c + rot @ V((-hx, +hy, +hz)),
        ]
        base = len(self.verts)
        for pt in corners:
            self.add_v(pt)
        quads = [
            (0, 3, 2, 1),  # -Z
            (4, 5, 6, 7),  # +Z
            (0, 1, 5, 4),  # -Y
            (2, 3, 7, 6),  # +Y
            (0, 4, 7, 3),  # -X
            (1, 2, 6, 5),  # +X
        ]
        dims = (size[0], size[1], size[2])
        long_axis = max(range(3), key=lambda k: dims[k])
        local_pts = [
            (-hx, -hy, -hz), (+hx, -hy, -hz), (+hx, +hy, -hz), (-hx, +hy, -hz),
            (-hx, -hy, +hz), (+hx, -hy, +hz), (+hx, +hy, +hz), (-hx, +hy, +hz),
        ]
        for q in quads:
            uvm = None
            if uv_wood and UV_WOOD in self.uv_names:
                coords = []
                for idx in q:
                    lp = local_pts[idx]
                    u = lp[long_axis]
                    others = [lp[k] for k in range(3) if k != long_axis]
                    v = others[0] + others[1]
                    coords.append((u, v))
                uvm = {UV_WOOD: coords}
            self.add_face([base + i for i in q], mat, smooth=False, uv_map=uvm)

    def add_beveled_prism(
        self,
        center,
        size,
        bevel: float,
        mat: bpy.types.Material,
        axis: str = "Z",
        bevel_mat: bpy.types.Material | None = None,
        smooth_bevel: bool = True,
        uv_wood: bool = False,
        end_bevel: float = 0.0,
    ) -> None:
        """沿指定主轴拉伸带实体倒角截面的棱柱（用于方管、层板挡条、亚克力板、展台等）。"""
        sx, sy, sz = size
        if axis == "Z":
            w, d, length = sx, sy, sz
            rot = Matrix.Identity(3)
        elif axis == "Y":
            w, d, length = sx, sz, sy
            rot = Matrix(((1, 0, 0), (0, 0, 1), (0, -1, 0)))
        else:  # "X"
            w, d, length = sy, sz, sx
            rot = Matrix(((0, 0, 1), (1, 0, 0), (0, 1, 0)))

        b = min(bevel, w * 0.42, d * 0.42)
        eb = min(end_bevel, length * 0.35, b)
        hw, hd, hl = w * 0.5, d * 0.5, length * 0.5
        c = V(center)

        def _ring_xy(scale_inset: float):
            r = max(0.0002, b - scale_inset)
            rw, rd = hw - scale_inset, hd - scale_inset
            # 8 顶点倒角矩形（逆时针）
            return [
                (-rw + r, -rd),
                (+rw - r, -rd),
                (+rw, -rd + r),
                (+rw, +rd - r),
                (+rw - r, +rd),
                (-rw + r, +rd),
                (-rw, +rd - r),
                (-rw, -rd + r),
            ]

        if eb > 1e-5:
            z_levels = [(-hl, eb), (-hl + eb, 0.0), (hl - eb, 0.0), (hl, eb)]
        else:
            z_levels = [(-hl, 0.0), (hl, 0.0)]

        rings = []
        for zl, inset in z_levels:
            ring_ids = []
            for rx, ry in _ring_xy(inset):
                pt = c + rot @ V((rx, ry, zl))
                ring_ids.append(self.add_v(pt))
            rings.append((zl, ring_ids))

        n = 8
        bmat = bevel_mat if bevel_mat is not None else mat
        for r_idx in range(len(rings) - 1):
            z0, r0 = rings[r_idx]
            z1, r1 = rings[r_idx + 1]
            is_end_chamfer = eb > 1e-5 and r_idx in (0, len(rings) - 2)
            for i in range(n):
                j = (i + 1) % n
                is_corner = (i % 2 == 1)
                use_mat = bmat if (is_corner or is_end_chamfer) else mat
                sm = smooth_bevel and (is_corner or is_end_chamfer)
                uvm = None
                if uv_wood and UV_WOOD in self.uv_names:
                    uvm = {UV_WOOD: [(z0, i * 0.02), (z0, (i + 1) * 0.02), (z1, (i + 1) * 0.02), (z1, i * 0.02)]}
                self.add_face((r0[i], r0[j], r1[j], r1[i]), use_mat, smooth=sm, uv_map=uvm)

        # 底盖 (-Z 局部) 与 顶盖 (+Z 局部)，拆成规整四边形避免细长三角
        for end_i, (zl, r_ids) in ((0, rings[0]), (1, rings[-1])):
            # 8 顶点八边形拆为 3 块凸四边形：(0,1,4,5) 居中主块，(1,2,3,4) 右翼，(5,6,7,0) 左翼
            for quad in ((0, 1, 4, 5), (1, 2, 3, 4), (5, 6, 7, 0)):
                ids = [r_ids[k] for k in (quad if end_i == 1 else quad[::-1])]
                uvm = None
                if uv_wood and UV_WOOD in self.uv_names:
                    uvm = {UV_WOOD: [(self.verts[idx][0], self.verts[idx][1]) for idx in ids]}
                self.add_face(ids, mat, smooth=False, uv_map=uvm)

    def add_lathe(
        self,
        origin,
        axis: V,
        profile_rz: list[tuple[float, float]],
        segments: int,
        mat: bpy.types.Material,
        cap_bottom: bool = True,
        cap_top: bool = True,
        smooth: bool = True,
    ) -> None:
        """绕任意轴旋转生成闭合回转体（脚垫、螺钉、磁吸柱、黄铜角钉等）。"""
        az = axis.normalized()
        ref = V((0, 0, 1)) if abs(az.z) < 0.9 else V((1, 0, 0))
        ax = ref.cross(az).normalized()
        ay = az.cross(ax).normalized()
        o = V(origin)

        angles = np.linspace(0.0, 2.0 * pi, segments, endpoint=False)  # 生成周向等分弧度数组
        cos_a = np.cos(angles)  # 计算周向余弦分量
        sin_a = np.sin(angles)  # 计算周向正弦分量

        rings = []
        for rad, z_off in profile_rz:
            ring = []
            for k in range(segments):
                pt = o + az * z_off + (ax * float(cos_a[k]) + ay * float(sin_a[k])) * rad
                ring.append(self.add_v(pt))
            rings.append(ring)

        for j in range(len(rings) - 1):
            r0, r1 = rings[j], rings[j + 1]
            for k in range(segments):
                kn = (k + 1) % segments
                self.add_face((r0[k], r0[kn], r1[kn], r1[k]), mat, smooth=smooth)

        if cap_bottom and profile_rz[0][0] > 1e-5:
            self.add_face(tuple(reversed(rings[0])), mat, smooth=False)
        if cap_top and profile_rz[-1][0] > 1e-5:
            self.add_face(tuple(rings[-1]), mat, smooth=False)

    def add_mitered_frame(
        self,
        origin: V,
        u_right: V,
        u_up: V,
        u_front: V,
        w: float,
        h: float,
        profile: list[tuple[float, float]],
        mat: bpy.types.Material,
        smooth: bool = False,
    ) -> None:
        """沿矩形四边构建 45° 精确斜拼实体画框/雕边框，4 条框边各自沿长向展开「木纹 · 米制」UV。

        profile: 闭合截面点列表 [(inset_from_outer, depth_along_front), ...]，
                 按从外向前向内向后的逆时针顺序排列（使外法向严格指向框外）。
        """
        m = len(profile)
        # 计算截面周向累积弧长，用于木纹 V 方向真实米制尺度
        arc = [0.0]
        for i in range(m):
            p0 = profile[i]
            p1 = profile[(i + 1) % m]
            arc.append(arc[-1] + ((p1[0] - p0[0]) ** 2 + (p1[1] - p0[1]) ** 2) ** 0.5)

        # 四个斜拼转角：0=左下(BL), 1=右下(BR), 2=右上(TR), 3=左上(TL)
        # 每条边独立分配顶点，确保 45° 斜拼处的硬折线与独立木纹长向 UV 不互相拉扯
        def _corner_pt(corner_idx: int, inset: float, depth: float) -> V:
            if corner_idx == 0:
                rx, ry = -w * 0.5 + inset, inset
            elif corner_idx == 1:
                rx, ry = +w * 0.5 - inset, inset
            elif corner_idx == 2:
                rx, ry = +w * 0.5 - inset, h - inset
            else:
                rx, ry = -w * 0.5 + inset, h - inset
            return origin + u_right * rx + u_up * ry + u_front * depth

        edges = [
            (0, 1, w),  # 底边（沿 u_right）
            (1, 2, h),  # 右边（沿 u_up）
            (2, 3, w),  # 顶边（沿 -u_right）
            (3, 0, h),  # 左边（沿 -u_up）
        ]
        for c0, c1, bar_len in edges:
            ring0 = [self.add_v(_corner_pt(c0, ins, dep)) for ins, dep in profile]
            ring1 = [self.add_v(_corner_pt(c1, ins, dep)) for ins, dep in profile]
            for i in range(m):
                inext = (i + 1) % m
                v0, v1 = arc[i], arc[i + 1]
                # 沿框边长向为 U（米制），截面弧长为 V（米制）
                u0_a = profile[i][0]
                u0_b = bar_len - profile[i][0]
                u1_a = profile[inext][0]
                u1_b = bar_len - profile[inext][0]
                uvm = None
                if UV_WOOD in self.uv_names:
                    uvm = {UV_WOOD: [(u0_a, v0), (u0_b, v0), (u1_b, v1), (u1_a, v1)]}
                self.add_face((ring0[i], ring1[i], ring1[inext], ring0[inext]), mat, smooth=smooth, uv_map=uvm)

    def add_beveled_board(
        self,
        origin: V,
        u_right: V,
        u_up: V,
        u_front: V,
        w: float,
        h: float,
        d_back: float,
        d_front: float,
        bevel_w: float,
        bevel_d: float,
        mat_main: bpy.types.Material,
        mat_bevel: bpy.types.Material | None = None,
        uv_wood: bool = True,
    ) -> None:
        """构建带 45°/宽斜切前缘的实木底板或亚克力平板（支持前后斜边独立材质）。"""
        bmat = mat_bevel if mat_bevel is not None else mat_main
        hw = w * 0.5

        def _rect(inset: float, depth: float) -> list[int]:
            pts = [
                origin + u_right * (-hw + inset) + u_up * inset + u_front * depth,
                origin + u_right * (+hw - inset) + u_up * inset + u_front * depth,
                origin + u_right * (+hw - inset) + u_up * (h - inset) + u_front * depth,
                origin + u_right * (-hw + inset) + u_up * (h - inset) + u_front * depth,
            ]
            return [self.add_v(p) for p in pts]

        r_back = _rect(0.0, d_back)
        r_mid = _rect(0.0, d_front - bevel_d)
        r_front = _rect(bevel_w, d_front)

        def _wood_uv(ids):
            if not (uv_wood and UV_WOOD in self.uv_names):
                return None
            coords = []
            for idx in ids:
                p = V(self.verts[idx]) - origin
                coords.append((p.dot(u_right), p.dot(u_up)))
            return {UV_WOOD: coords}

        # 背面 (-u_front)
        back_ids = (r_back[0], r_back[3], r_back[2], r_back[1])
        self.add_face(back_ids, mat_main, smooth=False, uv_map=_wood_uv(back_ids))
        # 正面 (+u_front)
        front_ids = (r_front[0], r_front[1], r_front[2], r_front[3])
        self.add_face(front_ids, mat_main, smooth=False, uv_map=_wood_uv(front_ids))
        # 四周直边 + 45° 斜切边
        for i in range(4):
            j = (i + 1) % 4
            side_ids = (r_back[i], r_back[j], r_mid[j], r_mid[i])
            bev_ids = (r_mid[i], r_mid[j], r_front[j], r_front[i])
            self.add_face(side_ids, bmat, smooth=False, uv_map=_wood_uv(side_ids))
            self.add_face(bev_ids, bmat, smooth=False, uv_map=_wood_uv(bev_ids))

    def finish(self, name: str, recalc_normals: bool = False) -> bpy.types.Mesh:
        """写入 Blender Mesh 数据块并执行严格校验（无坏面、无零面积面、无空材质槽）。"""
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.verts, [], self.faces)
        mesh.update()
        if not self.mats:
            raise ValueError(f"网格 {name} 缺少材质槽")
        for m in self.mats:
            mesh.materials.append(m)
        mesh.polygons.foreach_set("material_index", self.mat_ids)
        mesh.polygons.foreach_set("use_smooth", self.smooth_flags)

        for i, uname in enumerate(self.uv_names):
            layer = mesh.uv_layers.new(name=uname, do_init=False)
            flat = [c for uv in self.uvs[uname] for c in uv]
            layer.uv.foreach_set("vector", flat)
            if i == 0:
                mesh.uv_layers.active_index = 0
                layer.active_render = True

        if recalc_normals:
            bm = bmesh.new()
            bm.from_mesh(mesh)
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            bm.to_mesh(mesh)
            bm.free()

        mesh.update()
        if mesh.validate():
            raise ValueError(f"网格 {name} 拓扑校验失败")
        if any(p.area < 1e-10 for p in mesh.polygons):
            raise ValueError(f"网格 {name} 含零面积面")
        return mesh


# ---------------------------------------------------------------------------
# 1. 双联黑钢展示架（证书架/角钢架 1..2 + 层板 1..6 + 调平脚垫 + 紧固螺钉）
# ---------------------------------------------------------------------------

def _build_notched_shelf_mesh(name: str, steel_mat: bpy.types.Material) -> bpy.types.Mesh:
    """构建 20 mm 厚折边层板（顶面严格 z_local=0，四角立柱避让缺口，前微凸挡条+后挡条）。"""
    mb = MeshBuilder()
    # 层板外包络：X ∈ [-0.180, +0.180]，Y ∈ [-0.398, +0.398]，立柱占 |x|>=0.158, |y|>=0.376，留 1.0 mm 避让缺口
    x_out, x_in = 0.180, 0.1570
    y_out, y_in = 0.398, 0.3750
    thick = 0.020
    bev = 0.0012

    # 12 顶点缺口轮廓（逆时针）；倒角收边时外沿与缺口沿均向板体内侧收缩
    def _notched_ring(z_val: float, shrink: float) -> list[int]:
        xo, xi = x_out - shrink, x_in - shrink
        yo, yi = y_out - shrink, y_in - shrink
        pts = [
            (-xi, -yo), (+xi, -yo), (+xi, -yi), (+xo, -yi),
            (+xo, +yi), (+xi, +yi), (+xi, +yo), (-xi, +yo),
            (-xi, +yi), (-xo, +yi), (-xo, -yi), (-xi, -yi),
        ]
        return [mb.add_v((px, py, z_val)) for px, py in pts]

    z_levels = [
        (-thick, bev),
        (-thick + bev, 0.0),
        (-bev, 0.0),
        (0.0, bev),
    ]
    rings = [_notched_ring(zv, sh) for zv, sh in z_levels]
    n = 12
    for r_i in range(len(rings) - 1):
        r0, r1 = rings[r_i], rings[r_i + 1]
        sm = r_i in (0, 2)
        for k in range(n):
            kn = (k + 1) % n
            mb.add_face((r0[k], r0[kn], r1[kn], r1[k]), steel_mat, smooth=sm)

    # 顶面 (z=0.000) 与底面 (z=-0.020) 拆分为 5 块无重叠凸四边形（无凹多边形）
    # 顶点索引：0:(-xi,-yo), 1:(+xi,-yo), 2:(+xi,-yi), 3:(+xo,-yi), 4:(+xo,+yi), 5:(+xi,+yi),
    #           6:(+xi,+yo), 7:(-xi,+yo), 8:(-xi,+yi), 9:(-xo,+yi), 10:(-xo,-yi), 11:(-xi,-yi)
    cap_quads = (
        (11, 2, 5, 8),   # 中央主板
        (0, 1, 2, 11),   # 南翼 (-Y)
        (8, 5, 6, 7),    # 北翼 (+Y)
        (2, 3, 4, 5),    # 后翼 (+X)
        (10, 11, 8, 9),  # 前翼 (-X)
    )
    for is_top, ring in ((False, rings[0]), (True, rings[-1])):
        for q in cap_quads:
            ids = [ring[k] for k in (q if is_top else q[::-1])]
            mb.add_face(ids, steel_mat, smooth=False)

    # 前微凸挡条（位于前翼最外侧，避让证书落脚区，微凸 +3.5 mm）
    lip_y = (y_in - 0.002) * 2.0
    mb.add_beveled_prism((-x_out + 0.0045, 0.0, 0.00175), (0.007, lip_y, 0.0035), 0.0012, steel_mat, axis="Y")
    # 后挡条（位于后翼最外侧，微凸 +5.5 mm）
    mb.add_beveled_prism((+x_out - 0.0045, 0.0, 0.00275), (0.007, lip_y, 0.0055), 0.0012, steel_mat, axis="Y")
    return mb.finish(name)


def _rebuild_racks(parts: dict[str, bpy.types.Object], mats: dict[str, bpy.types.Material]) -> tuple[int, int]:
    """原位重建双联黑钢证书架（角钢架 1..2）、12 块折边层板及调平脚垫/紧固螺钉子件。"""
    rack_count = 0
    shelf_count = 0
    post_xs = (-0.169, +0.169)
    post_ys = (-0.387, +0.387)
    foot_h = 0.014
    post_z0 = foot_h + 0.0003  # 0.3 mm 防 BVH 重叠间隙
    post_z1 = 2.090
    post_h = post_z1 - post_z0

    for bay_idx, bay_y in enumerate(RACK_YS, start=1):
        rack_path = f"证书架/角钢架 {bay_idx}"
        rack_obj = parts[rack_path]
        col = rack_obj.users_collection[0]

        # 清理旧的同名额外子件（幂等重跑）
        for extra_suffix in ("/调平脚垫", "/紧固螺钉"):
            epath = rack_path + extra_suffix
            old_extra = parts.get(epath)
            if old_extra is not None:
                bpy.data.objects.remove(old_extra, do_unlink=True)

        # 原位锚定坐标
        rack_obj.location = V((RACK_X, bay_y, 0.0))
        rack_obj.rotation_euler = (0.0, 0.0, 0.0)
        rack_obj.scale = (1.0, 1.0, 1.0)

        # 1. 方管主架网格（4 根 22×22 mm 带 1.6 mm 倒角立柱 + 顶底侧联横方管 + 6 层承托横梁）
        mb_frame = MeshBuilder()
        for px in post_xs:
            for py in post_ys:
                mb_frame.add_beveled_prism(
                    (px, py, (post_z0 + post_z1) * 0.5),
                    (0.022, 0.022, post_h),
                    0.0016,
                    mats["steel"],
                    axis="Z",
                    end_bevel=0.0010,
                )

        # 顶/底侧联横方管（沿 X 方向连接前后立柱，留 0.2 mm 与立柱内侧面防自交）
        span_x = (post_xs[1] - post_xs[0]) - 0.022 - 0.0004
        span_y = (post_ys[1] - post_ys[0]) - 0.022 - 0.0004
        for z_tie in (0.052, post_z1 - 0.012):
            for py in post_ys:
                mb_frame.add_beveled_prism((0.0, py, z_tie), (span_x, 0.018, 0.018), 0.0014, mats["steel"], axis="X")
        # 顶部后纵联管
        mb_frame.add_beveled_prism((post_xs[1], 0.0, post_z1 - 0.012), (0.018, span_y, 0.018), 0.0014, mats["steel"], axis="Y")

        # 6 层层板下方承托横梁框架（顶面距层板底面留 0.3 mm 防 BVH 重叠）
        for j in range(6):
            z_top = SHELF_Z0 + j * SHELF_STEP
            z_beam_top = z_top - 0.020 - 0.0003
            beam_h = 0.016
            z_c = z_beam_top - beam_h * 0.5
            for px in post_xs:
                mb_frame.add_beveled_prism((px, 0.0, z_c), (0.014, span_y, beam_h), 0.0012, mats["steel"], axis="Y")
            for py in post_ys:
                mb_frame.add_beveled_prism((0.0, py, z_c), (span_x, 0.014, beam_h), 0.0012, mats["steel"], axis="X")
            # 中央加强肋
            mb_frame.add_beveled_prism((0.0, 0.0, z_c + 0.001), (span_x - 0.018, 0.012, beam_h - 0.002), 0.0010, mats["steel"], axis="X")

        old_mesh = rack_obj.data
        rack_obj.data = mb_frame.finish(f"荣誉 · 角钢架 {bay_idx}")
        if old_mesh and old_mesh.users == 0:
            bpy.data.meshes.remove(old_mesh)
        rack_count += 1

        # 2. 独立子件：调平脚垫（底严格贴 z=0.000）
        mb_feet = MeshBuilder()
        pad_prof = [
            (0.0135, 0.0000),
            (0.0142, 0.0015),
            (0.0142, 0.0065),
            (0.0125, 0.0080),
        ]
        stem_prof = [
            (0.0045, 0.0081),
            (0.0045, 0.0102),
            (0.0072, 0.0105),
            (0.0072, 0.0135),
            (0.0045, 0.0138),
            (0.0045, foot_h),
        ]
        for px in post_xs:
            for py in post_ys:
                mb_feet.add_lathe((px, py, 0.0), V((0, 0, 1)), pad_prof, 16, mats["rubber"], True, True, True)
                mb_feet.add_lathe((px, py, 0.0), V((0, 0, 1)), stem_prof, 6, mats["zinc_stem"], True, True, False)
        feet_obj = bpy.data.objects.new(f"角钢架 {bay_idx} · 调平脚垫", mb_feet.finish(f"荣誉 · 角钢架 {bay_idx} · 调平脚垫"))
        col.objects.link(feet_obj)
        feet_obj.parent = rack_obj
        feet_obj.location = V((0.0, 0.0, 0.0))
        feet_obj[PATH] = rack_path + "/调平脚垫"

        # 3. 独立子件：紧固螺钉（黑化圆头内六角）
        mb_bolts = MeshBuilder()
        bolt_prof = [
            (0.0046, 0.0000),
            (0.0048, 0.0007),
            (0.0043, 0.0018),
            (0.0031, 0.0025),
            (0.0022, 0.0025),
            (0.0022, 0.0011),
        ]
        bolt_zs = [0.052, post_z1 - 0.012] + [SHELF_Z0 + j * SHELF_STEP - 0.0283 for j in range(6)]
        for bz in bolt_zs:
            # 前立柱朝 -X 外露螺钉
            for py in post_ys:
                mb_bolts.add_lathe(
                    (post_xs[0] - 0.0112, py, bz), V((-1, 0, 0)), bolt_prof, 10, mats["bolt_black"], True, True, True
                )
            # 南北外侧立柱朝 ±Y 外露螺钉
            for px in post_xs:
                mb_bolts.add_lathe(
                    (px, post_ys[0] - 0.0112, bz), V((0, -1, 0)), bolt_prof, 10, mats["bolt_black"], True, True, True
                )
                mb_bolts.add_lathe(
                    (px, post_ys[1] + 0.0112, bz), V((0, 1, 0)), bolt_prof, 10, mats["bolt_black"], True, True, True
                )
        bolts_obj = bpy.data.objects.new(f"角钢架 {bay_idx} · 紧固螺钉", mb_bolts.finish(f"荣誉 · 角钢架 {bay_idx} · 紧固螺钉"))
        col.objects.link(bolts_obj)
        bolts_obj.parent = rack_obj
        bolts_obj.location = V((0.0, 0.0, 0.0))
        bolts_obj[PATH] = rack_path + "/紧固螺钉"

        # 4. 6 块折边层板（顶面严格锁死 z = 0.121 + j * 0.350）
        for j in range(6):
            s_path = f"{rack_path}/层板 {j + 1}"
            s_obj = parts[s_path]
            z_top = SHELF_Z0 + j * SHELF_STEP
            s_obj.parent = rack_obj
            s_obj.matrix_parent_inverse = Matrix.Identity(4)
            s_obj.location = V((0.0, 0.0, z_top))
            s_obj.rotation_euler = (0.0, 0.0, 0.0)
            s_obj.scale = (1.0, 1.0, 1.0)
            old_sm = s_obj.data
            s_obj.data = _build_notched_shelf_mesh(f"荣誉 · 角钢架 {bay_idx} · 层板 {j + 1}", mats["steel"])
            if old_sm and old_sm.users == 0:
                bpy.data.meshes.remove(old_sm)
            shelf_count += 1

    return rack_count, shelf_count


# ---------------------------------------------------------------------------
# 通用版面几何辅助（严格执行 UV 正向铁律 + 背面折脚支架）
# ---------------------------------------------------------------------------

def _basis(facing: str, tilt_rad: float, yaw_rad: float = 0.0) -> tuple[V, V, V]:
    """构造展品局部正交基 (u_right, u_up, u_front)，确保外法向朝观众且向后倾斜。"""
    if facing == "-X":
        # 从 -X 看 +X：左=+Y，右=-Y，上=+Z；后倾即顶部向 +X 偏移
        u_right = V((0.0, -1.0, 0.0))
        u_up = V((sin(tilt_rad), 0.0, cos(tilt_rad)))
        u_front = u_right.cross(u_up).normalized()
        return u_right, u_up, u_front
    else:
        # 从 -Y 看 +Y：左=-X，右=+X，上=+Z；后倾即顶部向 +Y 偏移
        rz = Matrix.Rotation(yaw_rad, 3, "Z")
        u_right = rz @ V((1.0, 0.0, 0.0))
        u_up = rz @ V((0.0, sin(tilt_rad), cos(tilt_rad)))
        u_front = u_right.cross(u_up).normalized()
        return u_right, u_up, u_front


def _build_graphic_plate_mesh(
    name: str,
    origin: V,
    u_right: V,
    u_up: V,
    u_front: V,
    w: float,
    h: float,
    d_face: float,
    slot_key: str,
    mat: bpy.types.Material,
    *,
    thickness: float = 0.0005,
    curl_amp: float = 0.0,
    grid_xy: tuple[int, int] = (1, 1),
) -> bpy.types.Mesh:
    """构建带「荣誉版面」与「印刷版面」双 UV 层的图文面板（纸页微曲或厚金属牌面）。"""
    mb = MeshBuilder(uv_names=(UV_HONORS, UV_PRINT))
    u0, v0, u1, v1 = honors_maps.CELLS[slot_key]
    nx, ny = grid_xy

    us = np.linspace(0.0, 1.0, nx + 1)  # 横向网格归一化坐标（0=左，1=右）
    vs = np.linspace(0.0, 1.0, ny + 1)  # 纵向网格归一化坐标（0=底，1=顶）

    front_ids = [[0] * (nx + 1) for _ in range(ny + 1)]
    back_ids = [[0] * (nx + 1) for _ in range(ny + 1)]
    for iy in range(ny + 1):
        vf = float(vs[iy])
        for ix in range(nx + 1):
            uf = float(us[ix])
            bow = curl_amp * sin(uf * pi) * sin(vf * pi)
            p_base = origin + u_right * ((uf - 0.5) * w) + u_up * (vf * h)
            front_ids[iy][ix] = mb.add_v(p_base + u_front * (d_face + bow))
            back_ids[iy][ix] = mb.add_v(p_base + u_front * (d_face - thickness + bow))

    def _uv_pair(uv_list):
        return {UV_HONORS: uv_list, UV_PRINT: uv_list}

    # 正面（法向 +u_front）：四角 (BL, BR, TR, TL) -> ((u0,v0), (u1,v0), (u1,v1), (u0,v1))
    for iy in range(ny):
        vf0, vf1 = float(vs[iy]), float(vs[iy + 1])
        vt0, vt1 = v0 + (v1 - v0) * vf0, v0 + (v1 - v0) * vf1
        for ix in range(nx):
            uf0, uf1 = float(us[ix]), float(us[ix + 1])
            ut0, ut1 = u0 + (u1 - u0) * uf0, u0 + (u1 - u0) * uf1
            f_quad = (front_ids[iy][ix], front_ids[iy][ix + 1], front_ids[iy + 1][ix + 1], front_ids[iy + 1][ix])
            uvs_f = [(ut0, vt0), (ut1, vt0), (ut1, vt1), (ut0, vt1)]
            mb.add_face(f_quad, mat, smooth=(curl_amp > 0.0), uv_map=_uv_pair(uvs_f))
            # 背面（法向 -u_front）取边缘基色避免透视漏白
            b_quad = (back_ids[iy][ix], back_ids[iy + 1][ix], back_ids[iy + 1][ix + 1], back_ids[iy][ix + 1])
            edge_uv = [(u0, v0)] * 4
            mb.add_face(b_quad, mat, smooth=(curl_amp > 0.0), uv_map=_uv_pair(edge_uv))

    # 周边封闭边带
    edge_uv = [(u0, v0)] * 4
    for ix in range(nx):
        mb.add_face((back_ids[0][ix], back_ids[0][ix + 1], front_ids[0][ix + 1], front_ids[0][ix]), mat, False, _uv_pair(edge_uv))
        mb.add_face((front_ids[ny][ix], front_ids[ny][ix + 1], back_ids[ny][ix + 1], back_ids[ny][ix]), mat, False, _uv_pair(edge_uv))
    for iy in range(ny):
        mb.add_face((front_ids[iy][0], front_ids[iy + 1][0], back_ids[iy + 1][0], back_ids[iy][0]), mat, False, _uv_pair(edge_uv))
        mb.add_face((back_ids[iy][nx], back_ids[iy + 1][nx], front_ids[iy + 1][nx], front_ids[iy][nx]), mat, False, _uv_pair(edge_uv))

    return mb.finish(name)


def _build_shield_graphic_plate_mesh(
    name: str,
    origin: V,
    u_right: V,
    u_up: V,
    u_front: V,
    w: float,
    h: float,
    d_face: float,
    slot_key: str,
    mat: bpy.types.Material,
    *,
    thickness: float = 0.0014,
    n_seg: int = 64,
) -> bpy.types.Mesh:
    """构建与 L2 荷叶卷草浮雕盾框内口完全贴合的超椭圆圆角金属牌面（零四角穿模，正向平面 UV）。"""
    mb = MeshBuilder(uv_names=(UV_HONORS, UV_PRINT))
    u0, v0, u1, v1 = honors_maps.CELLS[slot_key]
    thetas = np.linspace(0.0, 2.0 * pi, n_seg, endpoint=False)  # 盾形牌面周向角度采样数组
    sx = np.sign(np.cos(thetas)) * (np.abs(np.cos(thetas)) ** 0.44)  # 与浮雕内口一致的超椭圆 X 轮廓
    sy = np.sign(np.sin(thetas)) * (np.abs(np.sin(thetas)) ** 0.44)  # 与浮雕内口一致的超椭圆 Y 轮廓

    rx, ry = w * 0.5, h * 0.5
    mid_c = origin + u_up * ry
    cf = mb.add_v(mid_c + u_front * d_face)
    cb = mb.add_v(mid_c + u_front * (d_face - thickness))

    f_ring = []
    b_ring = []
    uv_ring = []
    for k in range(n_seg):
        lx = float(sx[k]) * rx
        ly = float(sy[k]) * ry
        p_base = mid_c + u_right * lx + u_up * ly
        f_ring.append(mb.add_v(p_base + u_front * d_face))
        b_ring.append(mb.add_v(p_base + u_front * (d_face - thickness)))
        uf = 0.5 + lx / w
        vf = 0.5 + ly / h
        uv_ring.append((u0 + (u1 - u0) * uf, v0 + (v1 - v0) * vf))

    uv_mid = ((u0 + u1) * 0.5, (v0 + v1) * 0.5)
    edge_uv = [(u0, v0)] * 4

    def _uv_pair(uv_list):
        return {UV_HONORS: uv_list, UV_PRINT: uv_list}

    for k in range(n_seg):
        kn = (k + 1) % n_seg
        # 正面三角扇（法向 +u_front，UV 严格满足左=-X, 右=+X, 上=+Z）
        mb.add_face((cf, f_ring[k], f_ring[kn]), mat, False, _uv_pair([uv_mid, uv_ring[k], uv_ring[kn]]))
        # 背面三角扇（法向 -u_front）
        mb.add_face((cb, b_ring[kn], b_ring[k]), mat, False, _uv_pair([(u0, v0)] * 3))
        # 侧边闭合带
        mb.add_face((b_ring[k], b_ring[kn], f_ring[kn], f_ring[k]), mat, True, _uv_pair(edge_uv))

    return mb.finish(name)


def _add_easel_leg(
    mb: MeshBuilder,
    hinge_pt: V,
    foot_pt: V,
    u_right: V,
    top_w: float,
    bot_w: float,
    thick: float,
    mat: bpy.types.Material,
    hinge_mat: bpy.types.Material | None = None,
) -> None:
    """添加从背板铰链斜撑至 z_local=0 水平落脚面的梯形实体支架脚，可选黄铜合页轴。"""
    # 沿支架中心线构造局部坐标系，确保底面精确落于 z_local=0.0000 水平面
    spine = foot_pt - hinge_pt
    length = spine.length
    if length < 0.02:
        return
    u_down = spine.normalized()
    u_thick = u_right.cross(u_down).normalized()  # 垂直于支架板面朝外（偏后上方）
    if u_thick.z < 0:
        u_thick = -u_thick

    # 顶端 4 点、底端前/后水平截切 4 点（底面严格 z=0.0000）
    ht = thick * 0.5
    p_top_f_l = hinge_pt - u_right * (top_w * 0.5) - u_thick * ht
    p_top_f_r = hinge_pt + u_right * (top_w * 0.5) - u_thick * ht
    p_top_b_r = hinge_pt + u_right * (top_w * 0.5) + u_thick * ht
    p_top_b_l = hinge_pt - u_right * (top_w * 0.5) + u_thick * ht

    # 底面两棱水平落在 z=0，沿支架水平投影方向展开厚度
    horiz_back = V((u_down.x, u_down.y, 0.0))
    if horiz_back.length < 1e-6:
        horiz_back = V((1.0, 0.0, 0.0))
    horiz_back.normalize()
    sole_depth = max(thick * 1.45, 0.011)
    foot_z0 = V((foot_pt.x, foot_pt.y, 0.0))
    p_bot_f_l = foot_z0 - u_right * (bot_w * 0.5) - horiz_back * (sole_depth * 0.45)
    p_bot_f_r = foot_z0 + u_right * (bot_w * 0.5) - horiz_back * (sole_depth * 0.45)
    p_bot_b_r = foot_z0 + u_right * (bot_w * 0.5) + horiz_back * (sole_depth * 0.55)
    p_bot_b_l = foot_z0 - u_right * (bot_w * 0.5) + horiz_back * (sole_depth * 0.55)

    pts = [p_top_f_l, p_top_f_r, p_top_b_r, p_top_b_l, p_bot_f_l, p_bot_f_r, p_bot_b_r, p_bot_b_l]
    vids = [mb.add_v(p) for p in pts]
    # 6 个四边形面（按右手定则校验外法向）
    raw_quads = [
        (0, 1, 2, 3),  # 顶端
        (4, 7, 6, 5),  # 底脚面 (z=0)
        (0, 4, 5, 1),  # 前斜腹面
        (2, 6, 7, 3),  # 后斜背面
        (0, 3, 7, 4),  # 左侧面
        (1, 5, 6, 2),  # 右侧面
    ]
    center_avg = sum(pts, V((0, 0, 0))) / 8.0
    for q in raw_quads:
        p0, p1, p2 = pts[q[0]], pts[q[1]], pts[q[2]]
        nrm = (p1 - p0).cross(p2 - p0)
        fc = (pts[q[0]] + pts[q[1]] + pts[q[2]] + pts[q[3]]) * 0.25
        if nrm.dot(fc - center_avg) < 0:
            q = q[::-1]
        mb.add_face([vids[k] for k in q], mat, smooth=False)

    # 可选黄铜合页轴筒
    if hinge_mat is not None:
        barrel_prof = [(0.0028, -top_w * 0.42), (0.0031, -top_w * 0.40), (0.0031, top_w * 0.40), (0.0028, top_w * 0.42)]
        mb.add_lathe(hinge_pt + u_thick * (ht + 0.0025), u_right, barrel_prof, 10, hinge_mat, True, True, True)


def _sync_child_mesh(
    parent: bpy.types.Object,
    sub_name: str,
    mesh: bpy.types.Mesh,
    existing: bpy.types.Object | None = None,
) -> bpy.types.Object:
    """创建或更新绑定在 parent 下的局部零位子对象（保证父子严格随动）。"""
    path = f"{parent[PATH]}/{sub_name}"
    obj_name = f"{parent.name} · {sub_name}"
    if existing is not None:
        obj = existing
        old_m = obj.data
        obj.data = mesh
        obj.name = obj_name
        if old_m and old_m.users == 0:
            bpy.data.meshes.remove(old_m)
    else:
        obj = bpy.data.objects.new(obj_name, mesh)
        parent.users_collection[0].objects.link(obj)
    obj.parent = parent
    obj.matrix_parent_inverse = Matrix.Identity(4)
    obj.location = V((0.0, 0.0, 0.0))
    obj.rotation_euler = (0.0, 0.0, 0.0)
    obj.scale = (1.0, 1.0, 1.0)
    obj[PATH] = path
    return obj


# ---------------------------------------------------------------------------
# 2. 右廊 24 件证书（面朝 -X，三原型精建）
# ---------------------------------------------------------------------------

def _rebuild_certificates(parts: dict[str, bpy.types.Object], mats: dict[str, bpy.types.Material]) -> int:
    """原位重建右廊 24 件证书/牌匾（原型 A/B/C），原点严格落底，后倾建入局部坐标。"""
    count = 0
    for idx in range(24):
        c_num = idx + 1
        c_path = f"证书架/证书 {c_num:02}"
        obj = parts[c_path]

        bay = idx // 12
        j = (idx % 12) // 2
        k = idx % 2
        bay_y = RACK_YS[bay]
        y_world = (bay_y - 0.1895) if k == 0 else (bay_y + 0.1825)
        z_top = SHELF_Z0 + j * SHELF_STEP
        x_world = 5.136

        # 宽高与后倾角（11°–15.5°）
        w = 0.288 + 0.022 * sin(idx * 1.15)
        h = 0.198 + 0.020 * sin(3.0 * idx + 0.4)
        tilt_deg = 13.2 + 1.9 * cos(idx * 1.3)  # 11.3° .. 15.1°
        tilt = radians(tilt_deg)
        u_right, u_up, u_front = _basis("-X", tilt)

        # 清理旧子件，保留「图面」对象句柄以原位更新
        old_face = None
        for ch in list(obj.children):
            if ch.get(PATH) == f"{c_path}/图面" and old_face is None:
                old_face = ch
            else:
                bpy.data.objects.remove(ch, do_unlink=True)

        obj.parent = None
        obj.location = V((x_world, y_world, z_top + SEAT_EPS))
        obj.rotation_euler = (0.0, 0.0, 0.0)
        obj.scale = (1.0, 1.0, 1.0)

        slot_key = CERT_SLOTS[c_num]

        if c_num in CERT_PROTO_A:
            # ── 原型 A：双层 45° 钻石抛光斜边亚克力磁吸框 ──
            d_back, d_mid = -0.0090, -0.0012
            d_front_in, d_front_out = 0.0012, 0.0052
            z_shift = -d_back * sin(tilt)
            o_loc = V((0.0, 0.0, z_shift))

            mb_body = MeshBuilder(uv_names=(UV_WOOD,))
            # 后 8 mm 亚克力底板（四边带 2 mm 钻石抛光斜边）
            mb_body.add_beveled_board(
                o_loc, u_right, u_up, u_front, w, h, d_back, d_mid, 0.0020, 0.0020,
                mats["acrylic_face"], mats["acrylic_bevel"], uv_wood=False
            )
            # 4 颗镀镍磁吸柱（嵌于四角安全边距内，避让内缩纸面）
            for sx in (-1.0, 1.0):
                for sz in (0.011, h - 0.011):
                    p_stud = o_loc + u_right * (sx * (w * 0.5 - 0.011)) + u_up * sz
                    prof_rear = [(0.0046, d_back - 0.0005), (0.0048, d_back + 0.0005), (0.0048, d_mid + 0.0009), (0.0044, d_mid + 0.0010)]
                    mb_body.add_lathe(p_stud, u_front, prof_rear, 14, mats["nickel"], True, True, True)

            # 后双支脚（圆润透明/镀镍支撑柱，底严格 z_local=0 且 x_world <= 5.32）
            foot_x = min(0.118, 5.315 - x_world)
            for sx in (-0.31, 0.31):
                h_pt = o_loc + u_right * (sx * w) + u_up * (0.42 * h) + u_front * (d_back - 0.0003)
                f_pt = V((foot_x, h_pt.y, 0.0))
                _add_easel_leg(mb_body, h_pt, f_pt, u_right, 0.014, 0.012, 0.006, mats["acrylic_bevel"])

            dz_fix = -mb_body.min_z()
            mb_body.shift_z(dz_fix)
            o_loc = o_loc + V((0.0, 0.0, dz_fix))

            # 内缩微曲纸面（前后均保留 >= 0.45 mm 物理气隙）
            pw, ph = w - 0.032, h - 0.030
            p_origin = o_loc + u_up * 0.015
            face_mesh = _build_graphic_plate_mesh(
                f"荣誉 · 证书 {c_num:02} · 图面",
                p_origin, u_right, u_up, u_front, pw, ph, 0.00015, slot_key, mats["face_paper"],
                thickness=0.00035, curl_amp=0.00030, grid_xy=(8, 6)
            )
            _sync_child_mesh(obj, "图面", face_mesh, existing=old_face)

            # 前 4 mm 钻石抛光斜边亚克力面板 + 前磁吸帽（独立子件）
            mb_front = MeshBuilder()
            mb_front.add_beveled_board(
                o_loc, u_right, u_up, u_front, w, h, d_front_in, d_front_out, 0.0018, 0.0018,
                mats["acrylic_face"], mats["acrylic_bevel"], uv_wood=False
            )
            for sx in (-1.0, 1.0):
                for sz in (0.011, h - 0.011):
                    p_stud = o_loc + u_right * (sx * (w * 0.5 - 0.011)) + u_up * sz
                    prof_f = [(0.0044, d_front_in + 0.0001), (0.0048, d_front_out + 0.0006), (0.0044, d_front_out + 0.0010)]
                    mb_front.add_lathe(p_stud, u_front, prof_f, 14, mats["nickel"], True, True, True)
            _sync_child_mesh(obj, "透明面板", mb_front.finish(f"荣誉 · 证书 {c_num:02} · 亚克力前板"))

            old_m = obj.data
            obj.data = mb_body.finish(f"荣誉 · 证书 {c_num:02}")
            if old_m and old_m.users == 0:
                bpy.data.meshes.remove(old_m)

        elif c_num in CERT_PROTO_B:
            # ── 原型 B：45° 斜拼多阶细框 + 45° 白卡纸衬边 + 2 mm 薄玻璃 + 折脚 ──
            if c_num == 13:
                frame_mat = mats["frame_black"]
            elif c_num in (11, 14, 23):
                frame_mat = mats["walnut"]
            else:
                frame_mat = mats["silver_alu"]

            d_back, d_front = -0.012, 0.006
            z_shift = -d_back * sin(tilt)
            o_loc = V((0.0, 0.0, z_shift))

            mb_body = MeshBuilder(uv_names=(UV_WOOD,))
            # 多阶细框截面（宽 14 mm × 厚 18 mm）
            slim_prof = [
                (0.0000, d_back),
                (0.0000, d_front - 0.0015),
                (0.0015, d_front),
                (0.0095, d_front),
                (0.0110, d_front - 0.0022),
                (0.0140, d_front - 0.0022),
                (0.0140, d_back),
            ]
            mb_body.add_mitered_frame(o_loc, u_right, u_up, u_front, w, h, slim_prof, frame_mat, smooth=False)

            # 45° 斜切白卡纸衬边（宽 13 mm，位于框内口）
            mat_w, mat_h = w - 0.0286, h - 0.0286
            mat_o = o_loc + u_up * 0.0143
            passe_prof = [
                (0.0000, -0.0018),
                (0.0000, 0.0000),
                (0.0112, 0.0000),
                (0.0130, -0.0018),
            ]
            mb_body.add_mitered_frame(mat_o, u_right, u_up, u_front, mat_w, mat_h, passe_prof, mats["matboard"], smooth=False)

            # 背板
            mb_body.add_beveled_board(
                o_loc + u_up * 0.0143, u_right, u_up, u_front,
                mat_w, mat_h, d_back + 0.0003, -0.0038, 0.0004, 0.0004,
                mats["backing"], uv_wood=False
            )

            # 后折脚支架（底严格 z_local=0，x_world <= 5.32）
            foot_x = min(0.128, 5.315 - x_world)
            h_pt = o_loc + u_up * (0.62 * h) + u_front * (d_back - 0.0004)
            f_pt = V((foot_x, 0.0, 0.0))
            _add_easel_leg(mb_body, h_pt, f_pt, u_right, 0.044, 0.032, 0.0055, mats["backing"])

            dz_fix = -mb_body.min_z()
            mb_body.shift_z(dz_fix)
            o_loc = o_loc + V((0.0, 0.0, dz_fix))

            # 纸质证书图面（退于卡纸背后 0.4 mm，防 BVH 重叠）
            pw, ph = mat_w - 0.022, mat_h - 0.022
            face_mesh = _build_graphic_plate_mesh(
                f"荣誉 · 证书 {c_num:02} · 图面",
                o_loc + u_up * (0.0143 + 0.011), u_right, u_up, u_front, pw, ph, -0.0023, slot_key, mats["face_paper"],
                thickness=0.0004, curl_amp=0.0, grid_xy=(2, 2)
            )
            _sync_child_mesh(obj, "图面", face_mesh, existing=old_face)

            # 2 mm 薄玻璃子件（前于卡纸 0.5 mm，内缩于细框内口）
            mb_glass = MeshBuilder()
            mb_glass.add_beveled_board(
                o_loc + u_up * 0.0145, u_right, u_up, u_front,
                w - 0.0290, h - 0.0290, 0.0006, 0.0026, 0.0003, 0.0003,
                mats["glass"], uv_wood=False
            )
            _sync_child_mesh(obj, "透明面板", mb_glass.finish(f"荣誉 · 证书 {c_num:02} · 细框玻璃"))

            old_m = obj.data
            obj.data = mb_body.finish(f"荣誉 · 证书 {c_num:02}")
            if old_m and old_m.users == 0:
                bpy.data.meshes.remove(old_m)

        else:
            # ── 原型 C：金属拉丝与红木牌匾（C03 无框斜边木托拉丝银板；其余 Ogee 红木雕边框+金线） ──
            if c_num == 3:
                d_back, d_wood_f = -0.015, 0.003
                z_shift = -d_back * sin(tilt)
                o_loc = V((0.0, 0.0, z_shift))

                mb_body = MeshBuilder(uv_names=(UV_WOOD,))
                mb_body.add_beveled_board(
                    o_loc, u_right, u_up, u_front, w, h, d_back, d_wood_f, 0.0075, 0.0075,
                    mats["walnut"], mats["walnut"], uv_wood=True
                )
                # 4 枚微小黄铜角钉（位于拉丝银板四角外）
                mw, mh = w - 0.020, h - 0.020
                for sx in (-1.0, 1.0):
                    for sy in (0.019, h - 0.019):
                        pin_o = o_loc + u_right * (sx * (mw * 0.5 - 0.009)) + u_up * sy
                        pin_prof = [(0.0025, d_wood_f + 0.0024), (0.0028, d_wood_f + 0.0030), (0.0014, d_wood_f + 0.0036)]
                        mb_body.add_lathe(pin_o, u_front, pin_prof, 10, mats["brass_pin"], True, True, True)

                foot_x = min(0.132, 5.315 - x_world)
                h_pt = o_loc + u_up * (0.62 * h) + u_front * (d_back - 0.0004)
                _add_easel_leg(mb_body, h_pt, V((foot_x, 0.0, 0.0)), u_right, 0.048, 0.036, 0.007, mats["walnut"], mats["brass_pin"])

                dz_fix = -mb_body.min_z()
                mb_body.shift_z(dz_fix)
                o_loc = o_loc + V((0.0, 0.0, dz_fix))

                face_mesh = _build_graphic_plate_mesh(
                    f"荣誉 · 证书 {c_num:02} · 图面",
                    o_loc + u_up * 0.010, u_right, u_up, u_front, mw, mh, d_wood_f + 0.0021, slot_key, mats["face_metal"],
                    thickness=0.0018, curl_amp=0.0, grid_xy=(2, 2)
                )
                _sync_child_mesh(obj, "图面", face_mesh, existing=old_face)

                old_m = obj.data
                obj.data = mb_body.finish(f"荣誉 · 证书 {c_num:02}")
                if old_m and old_m.users == 0:
                    bpy.data.meshes.remove(old_m)
            else:
                d_back, d_front = -0.014, 0.008
                z_shift = -d_back * sin(tilt)
                o_loc = V((0.0, 0.0, z_shift))

                mb_body = MeshBuilder(uv_names=(UV_WOOD,))
                # Ogee S 形红木雕边截面（宽 21 mm × 厚 22 mm）
                ogee_prof = [
                    (0.0000, d_back),
                    (0.0000, d_front - 0.0055),
                    (0.0025, d_front - 0.0025),
                    (0.0065, d_front),
                    (0.0110, d_front - 0.0008),
                    (0.0145, d_front - 0.0040),
                    (0.0185, d_front - 0.0028),
                    (0.0210, d_front - 0.0052),
                    (0.0210, d_back),
                ]
                mb_body.add_mitered_frame(o_loc, u_right, u_up, u_front, w, h, ogee_prof, mats["redwood"], smooth=False)

                # 内嵌拉丝黄铜金线（留 0.3 mm 避让红木内口）
                tw, th = w - 0.0426, h - 0.0426
                t_o = o_loc + u_up * 0.0213
                trim_prof = [
                    (0.0000, -0.0025),
                    (0.0000, 0.0024),
                    (0.0035, 0.0024),
                    (0.0042, 0.0014),
                    (0.0042, -0.0025),
                ]
                mb_body.add_mitered_frame(t_o, u_right, u_up, u_front, tw, th, trim_prof, mats["brass_trim"], smooth=False)

                # 深灰背板
                mb_body.add_beveled_board(
                    t_o, u_right, u_up, u_front, tw, th, d_back + 0.0003, -0.0032, 0.0004, 0.0004,
                    mats["backing"], uv_wood=False
                )

                # 后折脚支架与黄铜合页
                foot_x = min(0.132, 5.315 - x_world)
                h_pt = o_loc + u_up * (0.62 * h) + u_front * (d_back - 0.0004)
                _add_easel_leg(mb_body, h_pt, V((foot_x, 0.0, 0.0)), u_right, 0.050, 0.036, 0.007, mats["redwood"], mats["brass_pin"])

                dz_fix = -mb_body.min_z()
                mb_body.shift_z(dz_fix)
                o_loc = o_loc + V((0.0, 0.0, dz_fix))

                # 独立分离金属/红漆牌面（位于黄铜金线内口，留 0.4 mm 气隙）
                mw, mh = tw - 0.0092, th - 0.0092
                face_mesh = _build_graphic_plate_mesh(
                    f"荣誉 · 证书 {c_num:02} · 图面",
                    o_loc + u_up * (0.0213 + 0.0046), u_right, u_up, u_front, mw, mh, 0.0006, slot_key, mats["face_metal"],
                    thickness=0.0016, curl_amp=0.0, grid_xy=(2, 2)
                )
                _sync_child_mesh(obj, "图面", face_mesh, existing=old_face)

                old_m = obj.data
                obj.data = mb_body.finish(f"荣誉 · 证书 {c_num:02}")
                if old_m and old_m.users == 0:
                    bpy.data.meshes.remove(old_m)

        count += 1
    return count


# ---------------------------------------------------------------------------
# 3. 左廊 6 座红蓝展台（风采墙/奖牌展台 01..06）
# ---------------------------------------------------------------------------

def _add_pedestal_block(
    mb: MeshBuilder,
    cx: float,
    cy: float,
    wx: float,
    dy: float,
    h: float,
    paint_mat: bpy.types.Material,
    kick_mat: bpy.types.Material,
) -> None:
    """构建带 6 mm 炭黑内收底脚暗槽、3 mm 实体倒角与顶部拼缝收口的单座烤漆展台模块。"""
    kick_h = 0.006
    kick_inset = 0.006
    # 6 mm 炭黑底脚暗槽（底严格 z=0.0000）
    mb.add_beveled_prism(
        (cx, cy, kick_h * 0.5),
        (wx - 2.0 * kick_inset, dy - 2.0 * kick_inset, kick_h),
        0.0015,
        kick_mat,
        axis="Z",
    )
    # 主烤漆箱体（从 z=0.0062 至 z=h，留 0.2 mm 微暗槽线；3 mm 实体倒角）
    body_z0 = kick_h + 0.0002
    body_h = h - body_z0
    mb.add_beveled_prism(
        (cx, cy, body_z0 + body_h * 0.5),
        (wx, dy, body_h),
        0.0030,
        paint_mat,
        axis="Z",
        smooth_bevel=True,
        end_bevel=0.0030,
    )


def _rebuild_pedestals(parts: dict[str, bpy.types.Object], mats: dict[str, bpy.types.Material]) -> int:
    """原位重建左廊 6 座红蓝展台，严格保持原位置与顶高 [0.646, 0.482, 0.522, 0.438, 0.508, 0.471]。"""
    count = 0
    for i in range(6):
        p_path = f"风采墙/奖牌展台 {i + 1:02}"
        obj = parts[p_path]
        x_w = PEDESTAL_X0 + PEDESTAL_DX * i
        h = PEDESTAL_HS[i]

        # 原点放在展台底部主中心 (x_w, 1.541, 0.0)
        obj.parent = None
        obj.location = V((x_w, 1.541, 0.0))
        obj.rotation_euler = (0.0, 0.0, 0.0)
        obj.scale = (1.0, 1.0, 1.0)

        main_mat = mats["ped_blue"] if i in (1, 3) else mats["ped_red"]
        step_mat = mats["ped_blue"] if (i % 2 == 1) else mats["ped_red"]

        mb = MeshBuilder()
        # 主后展台（y_world ∈ [1.300, 1.782]，距风采卡墙 1.790 留 8 mm 净空）
        _add_pedestal_block(mb, 0.0, 0.0, 0.475, 0.482, h, main_mat, mats["toe_kick"])
        # 中阶前踏台（与主台留 2 mm 清晰模块拼缝，y_world ∈ [1.118, 1.298]）
        _add_pedestal_block(mb, 0.0, 1.208 - 1.541, 0.291, 0.178, 0.293, step_mat, mats["toe_kick"])
        # 低阶前踏台（i ∈ {1, 3, 4}，留 2 mm 拼缝，y_world ∈ [0.850, 1.116]）
        if i in (1, 3, 4):
            _add_pedestal_block(mb, 0.0, 0.983 - 1.541, 0.248, 0.264, 0.256, step_mat, mats["toe_kick"])

        old_m = obj.data
        obj.data = mb.finish(f"荣誉 · 奖牌展台 {i + 1:02}")
        if old_m and old_m.users == 0:
            bpy.data.meshes.remove(old_m)
        count += 1
    return count


# ---------------------------------------------------------------------------
# 4. 左廊 24 面奖牌（面朝 -Y，L1 / L2 3D 浮雕盾框 / L3 无框斜边金属牌）
# ---------------------------------------------------------------------------

def _add_lotus_shield_relief(
    mb: MeshBuilder,
    origin: V,
    u_right: V,
    u_up: V,
    u_front: V,
    w_inner: float,
    h_inner: float,
    d_base: float,
    mat: bpy.types.Material,
) -> None:
    """在实木底板上构建 3D 程序化荷叶/卷草浮雕银/金盾边框（96 段闭合流形立体浮雕环）。"""
    n_seg = 96
    thetas = np.linspace(0.0, 2.0 * pi, n_seg, endpoint=False)  # 盾框周向角度采样数组
    cos_t = np.cos(thetas)  # 周向余弦分量
    sin_t = np.sin(thetas)  # 周向正弦分量

    # 超椭圆盾形基底（四角略圆润、顶部微起冠拱）
    sx = np.sign(cos_t) * (np.abs(cos_t) ** 0.44)  # 超椭圆水平方向轮廓函数
    sy = np.sign(sin_t) * (np.abs(sin_t) ** 0.44)  # 超椭圆竖直方向轮廓函数
    top_crown = np.exp(-((thetas - pi * 0.5) / 0.32) ** 2)  # 顶部王冠花叶突起高斯权重
    bot_scroll = np.exp(-((thetas - pi * 1.5) / 0.30) ** 2)  # 底部卷草收尾突起高斯权重

    # 内轮廓严格包裹牌面（留 0.8 mm 安全外扩，防穿模）
    rx_in = w_inner * 0.5 + 0.0008
    ry_in = h_inner * 0.5 + 0.0008
    # 外轮廓宽约 13 mm 并叠加荷叶/卷草波浪起伏
    lobe = 1.0 + 0.042 * np.cos(12.0 * thetas) + 0.022 * np.cos(4.0 * thetas) + 0.048 * top_crown + 0.036 * bot_scroll
    rx_out = (rx_in + 0.0125) * lobe
    ry_out = (ry_in + 0.0135) * lobe

    # 8 点闭合雕塑截面（s ∈ [0, 1] 为内到外插值，h_off 为基础浮雕厚度）
    # 沿环向再叠加正弦叶脉高浮雕起伏
    section = [
        (0.00, 0.0000),  # 0: 内底
        (0.00, 0.0024),  # 1: 内珠边起棱
        (0.18, 0.0032),  # 2: 内珠边顶
        (0.32, 0.0018),  # 3: 内暗槽（AO 压暗带）
        (0.58, 0.0046),  # 4: 主荷叶卷草高脊
        (0.84, 0.0035),  # 5: 外卷边
        (1.00, 0.0014),  # 6: 外滚沿
        (1.00, 0.0000),  # 7: 外底贴木板
    ]
    m_sec = len(section)
    mid_c = origin + u_up * (h_inner * 0.5)

    rings = []
    for k in range(n_seg):
        c_x, c_y = float(sx[k]), float(sy[k])
        # 叶脉与卷草高低起伏调制
        scroll_h = 1.0 + 0.28 * (sin(6.0 * float(thetas[k])) ** 2) + 0.30 * float(top_crown[k] + bot_scroll[k])
        ring_ids = []
        for s_frac, h_base in section:
            rx = rx_in * (1.0 - s_frac) + float(rx_out[k]) * s_frac
            ry = ry_in * (1.0 - s_frac) + float(ry_out[k]) * s_frac
            z_h = h_base * (scroll_h if s_frac >= 0.30 and h_base > 0.0 else 1.0)
            pt = mid_c + u_right * (c_x * rx) + u_up * (c_y * ry) + u_front * (d_base + z_h)
            ring_ids.append(mb.add_v(pt))
        rings.append(ring_ids)

    for k in range(n_seg):
        kn = (k + 1) % n_seg
        r0, r1 = rings[k], rings[kn]
        for s_i in range(m_sec):
            s_n = (s_i + 1) % m_sec
            # 校验环向外法向：沿 +theta 切向 × 截面切向
            mb.add_face((r0[s_i], r1[s_i], r1[s_n], r0[s_n]), mat, smooth=True)


def _rebuild_medals(parts: dict[str, bpy.types.Object], mats: dict[str, bpy.types.Material]) -> int:
    """原位重建左廊 24 面奖牌（面朝 -Y，保留 P06/P14/P22 横牌，严格防穿墙防越台）。"""
    count = 0
    for i in range(6):
        x_ped = PEDESTAL_X0 + PEDESTAL_DX * i
        h_ped = PEDESTAL_HS[i]
        for j in range(4):
            p_num = 4 * i + j + 1
            p_path = f"奖牌/奖牌 {p_num:02}"
            obj = parts[p_path]

            wide = p_num in MEDAL_WIDE
            w = 0.210 if wide else 0.168
            h = 0.150 if wide else (0.224 + 0.008 * sin(i + j * 1.4))
            side = -1.0 if (j % 2 == 0) else 1.0
            x_world = x_ped + side * 0.111
            is_back = j < 2
            y_base = 1.665 if is_back else 1.408
            y_max_limit = 1.762 if is_back else 1.532

            tilt_deg = 15.0 if is_back else 19.0
            tilt = radians(tilt_deg)
            yaw = sin(4 * i + j) * 0.055  # 约 ±3.1° 自然微偏摆，绝不碰邻牌或台边
            u_right, u_up, u_front = _basis("-Y", tilt, yaw)

            # 清理旧子件，保留「图面」对象原位更新
            old_face = None
            for ch in list(obj.children):
                if ch.get(PATH) == f"{p_path}/图面" and old_face is None:
                    old_face = ch
                else:
                    bpy.data.objects.remove(ch, do_unlink=True)

            obj.parent = None
            obj.location = V((x_world, y_base, h_ped + SEAT_EPS))
            obj.rotation_euler = (0.0, 0.0, 0.0)
            obj.scale = (1.0, 1.0, 1.0)

            slot_key = MEDAL_SLOTS[p_num]
            wood_mat = mats["redwood"] if (p_num % 3 == 1) else mats["walnut"]

            # 计算折脚落点（严格满足 y_world <= y_max_limit）
            foot_y_local = min(0.088 if is_back else 0.105, y_max_limit - y_base)

            if p_num in MEDAL_L2:
                # ── L2：宽斜切 Ogee 实木底板 + 3D 荷叶/卷草浮雕银/金盾边框 + 内嵌牌面 + 折脚 ──
                d_back, d_front = -0.015, 0.005
                z_shift = -d_back * sin(tilt)
                o_loc = V((0.0, 0.0, z_shift))

                mb_body = MeshBuilder(uv_names=(UV_WOOD,))
                mb_body.add_beveled_board(
                    o_loc, u_right, u_up, u_front, w, h, d_back, d_front, 0.0085, 0.0065,
                    wood_mat, wood_mat, uv_wood=True
                )
                # 3D 荷叶/卷草浮雕盾框（位于木板正面之上 0.3 mm，围绕内嵌牌面）
                relief_mat = mats["relief_gold"] if p_num in (4, 13) else mats["relief_silver"]
                fw, fh = w - 0.052, h - 0.056
                face_o = o_loc + u_up * 0.028
                _add_lotus_shield_relief(mb_body, face_o, u_right, u_up, u_front, fw, fh, d_front + 0.00025, relief_mat)

                # 后折脚
                h_pt = o_loc + u_up * (0.58 * h) + u_front * (d_back - 0.0004)
                f_pt = V((h_pt.x, foot_y_local, 0.0))
                _add_easel_leg(mb_body, h_pt, f_pt, u_right, 0.036, 0.028, 0.0065, wood_mat, mats["brass_pin"])

                dz_fix = -mb_body.min_z()
                mb_body.shift_z(dz_fix)
                o_loc = o_loc + V((0.0, 0.0, dz_fix))

                # 内嵌超椭圆圆角金属牌面（严格贴合浮雕盾框内口并保留 0.8 mm 均布缝隙，零穿模）
                face_mesh = _build_shield_graphic_plate_mesh(
                    f"荣誉 · 奖牌 {p_num:02} · 图面",
                    o_loc + u_up * 0.028, u_right, u_up, u_front,
                    fw - 0.0012, fh - 0.0012, d_front + 0.0018, slot_key, mats["face_metal"],
                    thickness=0.0014,
                )
                _sync_child_mesh(obj, "图面", face_mesh, existing=old_face)

                old_m = obj.data
                obj.data = mb_body.finish(f"荣誉 · 奖牌 {p_num:02}", recalc_normals=True)
                if old_m and old_m.users == 0:
                    bpy.data.meshes.remove(old_m)

            elif p_num in MEDAL_L3:
                # ── L3：无框斜边木托拉丝整板金属牌 + 4 枚黄铜角钉 + 折脚 ──
                d_back, d_front = -0.014, 0.004
                z_shift = -d_back * sin(tilt)
                o_loc = V((0.0, 0.0, z_shift))

                mb_body = MeshBuilder(uv_names=(UV_WOOD,))
                mb_body.add_beveled_board(
                    o_loc, u_right, u_up, u_front, w, h, d_back, d_front, 0.007, 0.0065,
                    wood_mat, wood_mat, uv_wood=True
                )
                mw, mh = w - 0.018, h - 0.018
                # 4 枚圆顶黄铜角钉（立于金属牌正面 0.25 mm 之外，零穿模）
                for sx in (-1.0, 1.0):
                    for sy in (0.017, h - 0.017):
                        pin_o = o_loc + u_right * (sx * (mw * 0.5 - 0.008)) + u_up * sy
                        pin_prof = [(0.0026, d_front + 0.0024), (0.0029, d_front + 0.0031), (0.0015, d_front + 0.0038)]
                        mb_body.add_lathe(pin_o, u_front, pin_prof, 10, mats["brass_pin"], True, True, True)

                h_pt = o_loc + u_up * (0.58 * h) + u_front * (d_back - 0.0004)
                f_pt = V((h_pt.x, foot_y_local, 0.0))
                _add_easel_leg(mb_body, h_pt, f_pt, u_right, 0.036, 0.028, 0.0065, wood_mat, mats["brass_pin"])

                dz_fix = -mb_body.min_z()
                mb_body.shift_z(dz_fix)
                o_loc = o_loc + V((0.0, 0.0, dz_fix))

                face_mesh = _build_graphic_plate_mesh(
                    f"荣誉 · 奖牌 {p_num:02} · 图面",
                    o_loc + u_up * 0.009, u_right, u_up, u_front, mw, mh, d_front + 0.0021, slot_key, mats["face_metal"],
                    thickness=0.0017, curl_amp=0.0, grid_xy=(2, 2)
                )
                _sync_child_mesh(obj, "图面", face_mesh, existing=old_face)

                old_m = obj.data
                obj.data = mb_body.finish(f"荣誉 · 奖牌 {p_num:02}")
                if old_m and old_m.users == 0:
                    bpy.data.meshes.remove(old_m)

            else:
                # ── L1：红木/胡桃木 Ogee 阶梯雕边框 + 内嵌金属边与角钉 + 薄玻璃 + 折脚 ──
                d_back, d_front = -0.013, 0.007
                z_shift = -d_back * sin(tilt)
                o_loc = V((0.0, 0.0, z_shift))

                mb_body = MeshBuilder(uv_names=(UV_WOOD,))
                ogee_prof = [
                    (0.0000, d_back),
                    (0.0000, d_front - 0.0045),
                    (0.0020, d_front - 0.0020),
                    (0.0055, d_front),
                    (0.0095, d_front - 0.0008),
                    (0.0125, d_front - 0.0035),
                    (0.0160, d_front - 0.0025),
                    (0.0180, d_front - 0.0046),
                    (0.0180, d_back),
                ]
                mb_body.add_mitered_frame(o_loc, u_right, u_up, u_front, w, h, ogee_prof, wood_mat, smooth=False)

                trim_mat = mats["brass_trim"] if (p_num % 2 == 0) else mats["silver_alu"]
                tw, th = w - 0.0366, h - 0.0366
                t_o = o_loc + u_up * 0.0183
                trim_prof = [
                    (0.0000, -0.0025),
                    (0.0000, 0.0024),
                    (0.0014, 0.0031),
                    (0.0034, 0.0026),
                    (0.0042, 0.0014),
                    (0.0042, -0.0025),
                ]
                mb_body.add_mitered_frame(t_o, u_right, u_up, u_front, tw, th, trim_prof, trim_mat, smooth=False)

                # 4 枚金属框角钉
                for sx in (-1.0, 1.0):
                    for sy in (0.010, h - 0.010):
                        pin_o = o_loc + u_right * (sx * (w * 0.5 - 0.010)) + u_up * sy
                        pin_prof = [(0.0020, d_front - 0.0004), (0.0022, d_front + 0.0005), (0.0012, d_front + 0.0010)]
                        mb_body.add_lathe(pin_o, u_front, pin_prof, 8, mats["brass_pin"], True, True, True)

                # 背板
                mb_body.add_beveled_board(
                    t_o, u_right, u_up, u_front, tw, th, d_back + 0.0003, -0.0032, 0.0004, 0.0004,
                    mats["backing"], uv_wood=False
                )

                h_pt = o_loc + u_up * (0.58 * h) + u_front * (d_back - 0.0004)
                f_pt = V((h_pt.x, foot_y_local, 0.0))
                _add_easel_leg(mb_body, h_pt, f_pt, u_right, 0.036, 0.028, 0.0065, wood_mat, mats["brass_pin"])

                dz_fix = -mb_body.min_z()
                mb_body.shift_z(dz_fix)
                o_loc = o_loc + V((0.0, 0.0, dz_fix))

                # 内嵌奖牌图面
                mw, mh = tw - 0.0084, th - 0.0084
                face_mesh = _build_graphic_plate_mesh(
                    f"荣誉 · 奖牌 {p_num:02} · 图面",
                    o_loc + u_up * (0.0183 + 0.0042), u_right, u_up, u_front, mw, mh, -0.0006, slot_key, mats["face_metal"],
                    thickness=0.0014, curl_amp=0.0, grid_xy=(2, 2)
                )
                _sync_child_mesh(obj, "图面", face_mesh, existing=old_face)

                # 1.6 mm 薄玻璃子件（前于牌面 0.9 mm，位于内嵌金属边内口）
                mb_glass = MeshBuilder()
                mb_glass.add_beveled_board(
                    o_loc + u_up * (0.0183 + 0.0042), u_right, u_up, u_front,
                    mw, mh, 0.0004, 0.0020, 0.0003, 0.0003,
                    mats["glass"], uv_wood=False
                )
                _sync_child_mesh(obj, "透明面板", mb_glass.finish(f"荣誉 · 奖牌 {p_num:02} · 薄玻璃"))

                old_m = obj.data
                obj.data = mb_body.finish(f"荣誉 · 奖牌 {p_num:02}")
                if old_m and old_m.users == 0:
                    bpy.data.meshes.remove(old_m)

            count += 1
    return count


# ---------------------------------------------------------------------------
# 5. 保留机位 49–53 帧（不碰触 1–48 号既有相机与时间轴标记）
# ---------------------------------------------------------------------------

def _add_cameras(scene: bpy.types.Scene) -> int:
    """添加 49–53 号荣誉展陈专属检验相机并绑定 timeline_markers。"""
    group = bpy.data.collections.get("走查相机")
    if group is None:
        group = scene.camera.users_collection[0] if scene.camera else scene.collection

    shots = [
        (49, "49 · 证书与金属牌近景", (4.32, 0.56, 0.86), (5.14, 0.58, 0.78), 38.0, 11.0),
        (50, "50 · 亚克力磁吸框特写", (4.66, 0.62, 1.32), (5.14, 0.74, 1.27), 62.0, 10.0),
        (51, "51 · 双联黑钢证书架全貌", (3.52, 0.36, 1.18), (5.16, 1.02, 1.04), 24.0, 11.0),
        (52, "52 · 左廊浮雕与木框奖牌近景", (-2.15, 0.52, 0.82), (-2.22, 1.52, 0.62), 44.0, 11.0),
        (53, "53 · 背面支架与层板收口", (4.72, 0.14, 1.12), (5.16, 0.72, 1.02), 45.0, 11.0),
    ]

    for frame, title, eye, aim, lens, fstop in shots:
        old_cam = bpy.data.objects.get(title)
        if old_cam is not None:
            bpy.data.objects.remove(old_cam, do_unlink=True)
        for mk in list(scene.timeline_markers):
            if mk.frame == frame:
                scene.timeline_markers.remove(mk)

        cam_data = bpy.data.cameras.new(title)
        cam_data.lens = lens
        cam_data.clip_start = 0.01
        cam_data.dof.use_dof = True
        cam_data.dof.aperture_fstop = fstop
        ray = V(aim) - V(eye)
        cam_data.dof.focus_distance = ray.length

        cam_obj = bpy.data.objects.new(title, cam_data)
        group.objects.link(cam_obj)
        cam_obj.location = V(eye)
        cam_obj.rotation_euler = ray.to_track_quat("-Z", "Y").to_euler()
        scene.timeline_markers.new(title, frame=frame).camera = cam_obj

    scene.frame_end = max(scene.frame_end, 53)
    return len(shots)


# ---------------------------------------------------------------------------
# 对外接口：apply() 与 CLI main()
# ---------------------------------------------------------------------------

def apply(scene: bpy.types.Scene, maps_dir: str | Path | None = None, add_cameras: bool = True) -> dict:
    """在当前 Blender 场景原位升级荣誉展陈部件，返回精简统计字典。"""
    if maps_dir is None:
        maps_path = Path(tempfile.gettempdir()) / "zhanguan_honors_maps"
    else:
        maps_path = Path(maps_dir).resolve()

    if not (maps_path / "honors_albedo.png").exists() or not (maps_path / "honors_pbr.png").exists():
        honors_maps.generate(maps_path)

    parts = {o[PATH]: o for o in scene.objects if PATH in o}
    mats = build_materials(maps_path)

    racks_n, shelves_n = _rebuild_racks(parts, mats)
    certs_n = _rebuild_certificates(parts, mats)
    peds_n = _rebuild_pedestals(parts, mats)
    medals_n = _rebuild_medals(parts, mats)
    cams_n = _add_cameras(scene) if add_cameras else 0

    scene["荣誉展陈版"] = True
    bpy.context.view_layer.update()

    return {
        "racks": racks_n,
        "shelves": shelves_n,
        "certificates": certs_n,
        "pedestals": peds_n,
        "medals": medals_n,
        "cameras": cams_n,
        "materials": len(mats),
        "maps_dir": str(maps_path),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="启林 37 荣誉展陈独立试建 CLI")
    parser.add_argument("--maps", type=Path, default=None, help="honors_albedo.png 与 honors_pbr.png 所在目录")
    parser.add_argument("--out", type=Path, required=True, help="输出工程目录（拒绝覆盖已有同名 .blend）")
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    args = parser.parse_args(argv)

    out_dir = args.out.resolve()
    target = out_dir / OUT_BLEND
    if target.exists():
        parser.error(f"目标工程已存在，拒绝覆盖：{target}")

    stats = apply(bpy.context.scene, maps_dir=args.maps, add_cameras=True)
    out_dir.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(target), compress=True)
    print("HONORS_BUILD_OK:", stats)


if __name__ == "__main__":
    main()
