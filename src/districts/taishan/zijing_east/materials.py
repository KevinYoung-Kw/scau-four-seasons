# SPDX-License-Identifier: GPL-3.0-only
"""泰山 · 紫荆桥东引道（zijing_east）纯程序化 Blender 5.2 Cycles PBR 材质节点库。

零外部图片依赖，全部 41 款材质带 `ZE_` 前缀，均采用 sRGB -> Linear 精准校色、
多尺度 Noise / Voronoi / Brick / Wave 程序化色差、Bump 凹凸与空间 Roughness 变化，
兼顾阴天软光与晴天日光 Cycles 表现。

实拍色相与质感基于华农紫荆桥东引道现场实勘（阴天柔光与晴天日光双工况）校准。
"""
from __future__ import annotations

from collections.abc import Callable
import bpy


# ---------------------------------------------------------------------------
# 基础色空间与 Blender 5.2 节点辅助
# ---------------------------------------------------------------------------

def srgb_to_linear(hex_str: str, alpha: float = 1.0) -> tuple[float, float, float, float]:
    """将十六进制 sRGB 色值精确转换为 Cycles 线性 RGBA。"""
    h = hex_str.lstrip("#")
    vals: list[float] = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255.0
        vals.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return (vals[0], vals[1], vals[2], alpha)


def _set_input(node: bpy.types.Node, names: str | tuple[str, ...], value) -> None:
    """兼容 Blender 4.x / 5.2 接口名称的安全赋值。"""
    if isinstance(names, str):
        names = (names,)
    for name in names:
        sock = node.inputs.get(name)
        if sock is not None and sock.enabled:
            sock.default_value = value
            return


def _get_in(node: bpy.types.Node, *names: str) -> bpy.types.NodeSocket:
    """获取节点上首个匹配的已启用输入 Socket。"""
    for name in names:
        for sock in node.inputs:
            if sock.name == name and sock.enabled:
                return sock
    for name in names:
        sock = node.inputs.get(name)
        if sock is not None:
            return sock
    raise KeyError(f"Node {node.bl_idname!r} missing input socket {names!r}")


def _get_out(node: bpy.types.Node, *names: str) -> bpy.types.NodeSocket:
    """获取节点上首个匹配的已启用输出 Socket。"""
    for name in names:
        for sock in node.outputs:
            if sock.name == name and sock.enabled:
                return sock
    for name in names:
        sock = node.outputs.get(name)
        if sock is not None:
            return sock
    raise KeyError(f"Node {node.bl_idname!r} missing output socket {names!r}")


def _new_mat(name: str) -> tuple[bpy.types.Material, bpy.types.NodeTree, bpy.types.Node]:
    """按固定名称幂等获取或新建材质，并重置其 Principled BSDF 节点树（无 .001 副本）。"""
    mat = bpy.data.materials.get(name)
    if mat is None:
        mat = bpy.data.materials.new(name)
    if mat.node_tree is None:
        mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (980, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (640, 0)
    nt.links.new(_get_out(bsdf, "BSDF"), _get_in(out, "Surface"))
    return mat, nt, bsdf


def _mix_rgba(
    nt: bpy.types.NodeTree,
    blend_type: str = "MIX",
    factor: float = 0.5,
    clamp_result: bool = True,
) -> tuple[bpy.types.Node, bpy.types.NodeSocket, bpy.types.NodeSocket, bpy.types.NodeSocket, bpy.types.NodeSocket]:
    """创建 RGBA 模式 ShaderNodeMix，返回 (node, fac_in, a_in, b_in, result_out)。"""
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = blend_type
    mix.clamp_factor = True
    mix.clamp_result = clamp_result
    fac_in = _get_in(mix, "Factor", "Fac")
    fac_in.default_value = factor
    a_in = _get_in(mix, "A")
    b_in = _get_in(mix, "B")
    res_out = _get_out(mix, "Result")
    return mix, fac_in, a_in, b_in, res_out


def _mix_vec(
    nt: bpy.types.NodeTree,
    factor: float = 0.1,
) -> tuple[bpy.types.Node, bpy.types.NodeSocket, bpy.types.NodeSocket, bpy.types.NodeSocket, bpy.types.NodeSocket]:
    """创建 VECTOR 模式 ShaderNodeMix，返回 (node, fac_in, a_in, b_in, result_out)。"""
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "VECTOR"
    mix.clamp_factor = True
    fac_in = _get_in(mix, "Factor", "Fac")
    fac_in.default_value = factor
    a_in = _get_in(mix, "A")
    b_in = _get_in(mix, "B")
    res_out = _get_out(mix, "Result")
    return mix, fac_in, a_in, b_in, res_out


def _map_range(
    nt: bpy.types.NodeTree,
    in_min: float,
    in_max: float,
    out_min: float,
    out_max: float,
    value_out: bpy.types.NodeSocket | None = None,
    clamp: bool = True,
) -> bpy.types.NodeSocket:
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.clamp = clamp
    mr.inputs[1].default_value = in_min
    mr.inputs[2].default_value = in_max
    mr.inputs[3].default_value = out_min
    mr.inputs[4].default_value = out_max
    if value_out is not None:
        nt.links.new(value_out, mr.inputs[0])
    return _get_out(mr, "Result")


def _noise(
    nt: bpy.types.NodeTree,
    vec_out: bpy.types.NodeSocket,
    scale: float,
    detail: float = 5.0,
    roughness: float = 0.65,
    distortion: float = 0.0,
) -> bpy.types.Node:
    n = nt.nodes.new("ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = scale
    n.inputs["Detail"].default_value = detail
    n.inputs["Roughness"].default_value = roughness
    n.inputs["Distortion"].default_value = distortion
    nt.links.new(vec_out, n.inputs["Vector"])
    return n


def _ramp(
    nt: bpy.types.NodeTree,
    fac_out: bpy.types.NodeSocket,
    stops: list[tuple[float, tuple[float, float, float, float]]],
    interpolation: str = "LINEAR",
) -> bpy.types.NodeSocket:
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    cr = ramp.color_ramp
    cr.interpolation = interpolation
    # 预置两端点，再插入中间断点
    e0, e1 = cr.elements[0], cr.elements[1]
    e0.position, e0.color = stops[0]
    e1.position, e1.color = stops[-1]
    for pos, col in stops[1:-1]:
        el = cr.elements.new(pos)
        el.color = col
    nt.links.new(fac_out, _get_in(ramp, "Factor", "Fac"))
    return _get_out(ramp, "Color")


def _apply_ao(
    nt: bpy.types.NodeTree,
    color_out: bpy.types.NodeSocket,
    distance: float = 0.28,
    dark_factor: float = 0.62,
    strength: float = 0.55,
) -> bpy.types.NodeSocket:
    """叠加物理环境光遮蔽（AO），强化墙角、砌缝与踏步阴角立体感。"""
    ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao.samples = 8
    ao.inputs["Distance"].default_value = distance
    ao_col = _ramp(
        nt,
        _get_out(ao, "AO"),
        [
            (0.18, (dark_factor, dark_factor, dark_factor, 1.0)),
            (0.92, (1.0, 1.0, 1.0, 1.0)),
        ],
    )
    _, _, a_in, b_in, res_out = _mix_rgba(nt, blend_type="MULTIPLY", factor=strength)
    nt.links.new(color_out, a_in)
    nt.links.new(ao_col, b_in)
    return res_out


def _triplanar_2d_coords(
    nt: bpy.types.NodeTree,
    obj_vec: bpy.types.NodeSocket,
) -> bpy.types.NodeSocket:
    """基于表面世界法向在 (X, Z) / (Y, Z) / (X, Y) 间切换，使 Brick 贴图在四面墙柱与顶面均不拉伸。"""
    geom = nt.nodes.new("ShaderNodeNewGeometry")
    sep_n = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(_get_out(geom, "Normal"), sep_n.inputs["Vector"])

    abs_nx = nt.nodes.new("ShaderNodeMath")
    abs_nx.operation = "ABSOLUTE"
    nt.links.new(sep_n.outputs["X"], abs_nx.inputs[0])

    abs_ny = nt.nodes.new("ShaderNodeMath")
    abs_ny.operation = "ABSOLUTE"
    nt.links.new(sep_n.outputs["Y"], abs_ny.inputs[0])

    abs_nz = nt.nodes.new("ShaderNodeMath")
    abs_nz.operation = "ABSOLUTE"
    nt.links.new(sep_n.outputs["Z"], abs_nz.inputs[0])

    is_x_face = nt.nodes.new("ShaderNodeMath")
    is_x_face.operation = "GREATER_THAN"
    nt.links.new(abs_nx.outputs[0], is_x_face.inputs[0])
    nt.links.new(abs_ny.outputs[0], is_x_face.inputs[1])

    is_top_face = nt.nodes.new("ShaderNodeMath")
    is_top_face.operation = "GREATER_THAN"
    nt.links.new(abs_nz.outputs[0], is_top_face.inputs[0])
    is_top_face.inputs[1].default_value = 0.72

    sep_p = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(obj_vec, sep_p.inputs["Vector"])

    # Y 朝向墙面用 (X, Z)，X 朝向墙面用 (Y, Z)，顶/底面用 (X, Y)
    uv_xz = nt.nodes.new("ShaderNodeCombineXYZ")
    nt.links.new(sep_p.outputs["X"], uv_xz.inputs["X"])
    nt.links.new(sep_p.outputs["Z"], uv_xz.inputs["Y"])

    uv_yz = nt.nodes.new("ShaderNodeCombineXYZ")
    nt.links.new(sep_p.outputs["Y"], uv_yz.inputs["X"])
    nt.links.new(sep_p.outputs["Z"], uv_yz.inputs["Y"])

    uv_xy = nt.nodes.new("ShaderNodeCombineXYZ")
    nt.links.new(sep_p.outputs["X"], uv_xy.inputs["X"])
    nt.links.new(sep_p.outputs["Y"], uv_xy.inputs["Y"])

    _, f1, a1, b1, side_uv = _mix_vec(nt)
    nt.links.new(is_x_face.outputs[0], f1)
    nt.links.new(uv_xz.outputs["Vector"], a1)
    nt.links.new(uv_yz.outputs["Vector"], b1)

    _, f2, a2, b2, final_uv = _mix_vec(nt)
    nt.links.new(is_top_face.outputs[0], f2)
    nt.links.new(side_uv, a2)
    nt.links.new(uv_xy.outputs["Vector"], b2)
    return final_uv


def _combine_height(
    nt: bpy.types.NodeTree,
    h1: bpy.types.NodeSocket,
    w1: float,
    h2: bpy.types.NodeSocket,
    w2: float,
) -> bpy.types.NodeSocket:
    m1 = nt.nodes.new("ShaderNodeMath")
    m1.operation = "MULTIPLY"
    nt.links.new(h1, m1.inputs[0])
    m1.inputs[1].default_value = w1

    m2 = nt.nodes.new("ShaderNodeMath")
    m2.operation = "MULTIPLY_ADD"
    nt.links.new(h2, m2.inputs[0])
    m2.inputs[1].default_value = w2
    nt.links.new(m1.outputs[0], m2.inputs[2])
    return m2.outputs[0]


def _add_bump(
    nt: bpy.types.NodeTree,
    bsdf: bpy.types.Node,
    height_out: bpy.types.NodeSocket,
    strength: float,
    distance: float = 0.006,
) -> None:
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = strength
    bump.inputs["Distance"].default_value = distance
    nt.links.new(height_out, bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])


def _build_weathered_coat(
    name: str,
    hex_dark: str,
    hex_mid: str,
    hex_light: str,
    rough_min: float,
    rough_max: float,
    metallic: float = 0.0,
    specular: float = 0.35,
    coat_weight: float = 0.0,
    coat_roughness: float = 0.25,
    macro_scale: float = 0.85,
    micro_scale: float = 28.0,
    bump_strength: float = 0.04,
    bump_distance: float = 0.003,
    rain_streak: bool = False,
    emission_strength: float = 0.0,
) -> bpy.types.Material:
    """通用户外烤漆 / 标牌 / 橡胶 / 金属旧化材质构建器（带双尺度噪点、空间粗糙度与可选雨渍）。"""
    mat, nt, bsdf = _new_mat(name)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    obj = tc.outputs["Object"]

    if rain_streak:
        m_rain = nt.nodes.new("ShaderNodeMapping")
        m_rain.inputs["Scale"].default_value = (1.6, 1.6, 0.28)
        nt.links.new(obj, m_rain.inputs["Vector"])
        n_macro = _noise(nt, m_rain.outputs["Vector"], scale=macro_scale, detail=5.0, roughness=0.68)
    else:
        n_macro = _noise(nt, obj, scale=macro_scale, detail=4.5, roughness=0.64)

    n_micro = _noise(nt, obj, scale=micro_scale, detail=6.0, roughness=0.72)

    col_macro = _ramp(
        nt,
        _get_out(n_macro, "Factor", "Fac"),
        [
            (0.24, srgb_to_linear(hex_dark)),
            (0.54, srgb_to_linear(hex_mid)),
            (0.84, srgb_to_linear(hex_light)),
        ],
    )
    _, _, a_in, b_in, col_final = _mix_rgba(nt, blend_type="MULTIPLY", factor=0.14)
    nt.links.new(col_macro, a_in)
    micro_tint = _ramp(
        nt,
        _get_out(n_micro, "Factor", "Fac"),
        [(0.2, (0.86, 0.86, 0.86, 1.0)), (0.82, (1.05, 1.05, 1.05, 1.0))],
    )
    nt.links.new(micro_tint, b_in)
    nt.links.new(col_final, bsdf.inputs["Base Color"])

    rough_out = _map_range(nt, 0.25, 0.78, rough_min, rough_max, _get_out(n_macro, "Factor", "Fac"))
    nt.links.new(rough_out, bsdf.inputs["Roughness"])
    bsdf.inputs["Metallic"].default_value = metallic
    _set_input(bsdf, "Specular IOR Level", specular)
    if coat_weight > 0.0:
        _set_input(bsdf, "Coat Weight", coat_weight)
        _set_input(bsdf, "Coat Roughness", coat_roughness)
    if emission_strength > 0.0:
        _set_input(bsdf, "Emission Color", srgb_to_linear(hex_mid))
        _set_input(bsdf, "Emission Strength", emission_strength)

    if bump_strength > 0.0:
        _add_bump(nt, bsdf, _get_out(n_micro, "Factor", "Fac"), bump_strength, bump_distance)
    return mat


def _build_brushed_metal(
    name: str,
    hex_dark: str,
    hex_mid: str,
    hex_light: str,
    metallic: float,
    rough_min: float,
    rough_max: float,
    anisotropic: float = 0.42,
    coat_weight: float = 0.0,
    coat_roughness: float = 0.16,
) -> bpy.types.Material:
    """细拉丝金属材质（不锈钢护栏/果皮箱、香槟金招牌字）。"""
    mat, nt, bsdf = _new_mat(name)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    obj = tc.outputs["Object"]

    # 拉丝方向拉伸映射（微米级定向拉丝肌理）
    m_brush = nt.nodes.new("ShaderNodeMapping")
    m_brush.inputs["Scale"].default_value = (1.5, 1.5, 22.0)
    nt.links.new(obj, m_brush.inputs["Vector"])

    n_brush = _noise(nt, m_brush.outputs["Vector"], scale=16.0, detail=7.0, roughness=0.68)
    n_patina = _noise(nt, obj, scale=1.4, detail=4.0, roughness=0.62)

    col_out = _ramp(
        nt,
        _combine_height(nt, _get_out(n_patina, "Factor", "Fac"), 0.65, _get_out(n_brush, "Factor", "Fac"), 0.35),
        [
            (0.24, srgb_to_linear(hex_dark)),
            (0.55, srgb_to_linear(hex_mid)),
            (0.84, srgb_to_linear(hex_light)),
        ],
    )
    nt.links.new(col_out, bsdf.inputs["Base Color"])

    rough_fac = _combine_height(nt, _get_out(n_brush, "Factor", "Fac"), 0.55, _get_out(n_patina, "Factor", "Fac"), 0.45)
    rough_out = _map_range(nt, 0.25, 0.78, rough_min, rough_max, rough_fac)
    nt.links.new(rough_out, bsdf.inputs["Roughness"])

    bsdf.inputs["Metallic"].default_value = metallic
    _set_input(bsdf, "Specular IOR Level", 0.58)
    _set_input(bsdf, "Anisotropic", anisotropic)
    _set_input(bsdf, "Anisotropic Rotation", 0.25)
    if coat_weight > 0.0:
        _set_input(bsdf, "Coat Weight", coat_weight)
        _set_input(bsdf, "Coat Roughness", coat_roughness)

    _add_bump(nt, bsdf, _get_out(n_brush, "Factor", "Fac"), strength=0.032, distance=0.0015)
    return mat


# ---------------------------------------------------------------------------
# 1. 硬景与铺装（11 款）
# ---------------------------------------------------------------------------

def _build_rubble_stone_wall() -> bpy.types.Material:
    """浅暖灰褐勾缝毛石/片石挡土墙（左侧连续山坡挡墙与右侧围墙毛石台基）。"""
    mat, nt, bsdf = _new_mat("ZE_RubbleStoneWall")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    obj = tc.outputs["Object"]

    # 3D 卧砌拉伸：水平略宽、竖向偏扁，弱化规则 Voronoi 瓷砖感
    m_stone = nt.nodes.new("ShaderNodeMapping")
    m_stone.inputs["Scale"].default_value = (0.85, 0.85, 2.25)
    nt.links.new(obj, m_stone.inputs["Vector"])

    # 强扭曲坐标打破 Voronoi 直线棱角，还原自然敲凿片石边界
    n_warp = _noise(nt, m_stone.outputs["Vector"], scale=2.6, detail=6.0, roughness=0.65)
    _, _, w_a, w_b, warped_vec = _mix_vec(nt, factor=0.14)
    nt.links.new(m_stone.outputs["Vector"], w_a)
    nt.links.new(n_warp.outputs["Color"], w_b)

    vor_f1 = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_f1.feature = "F1"
    vor_f1.inputs["Scale"].default_value = 5.6
    vor_f1.inputs["Randomness"].default_value = 0.88
    nt.links.new(warped_vec, vor_f1.inputs["Vector"])

    vor_edge = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_edge.feature = "DISTANCE_TO_EDGE"
    vor_edge.inputs["Scale"].default_value = 5.6
    vor_edge.inputs["Randomness"].default_value = 0.88
    nt.links.new(warped_vec, vor_edge.inputs["Vector"])

    # 沉稳暖灰褐片石色阶（防阳光下泛白切瓷砖）
    stone_col = _ramp(
        nt,
        vor_f1.outputs["Color"],
        [
            (0.08, srgb_to_linear("#45423C")),  # 深潮湿灰褐石
            (0.32, srgb_to_linear("#5A5854")),  # 青灰花岗石
            (0.58, srgb_to_linear("#6F6960")),  # 暖灰褐片石
            (0.84, srgb_to_linear("#82786C")),  # 浅暖赭石
        ],
    )

    # 细微岩石矿粒肌理 + 潮湿旧化暗斑
    n_grain = _noise(nt, obj, scale=26.0, detail=7.0, roughness=0.74)
    n_damp = _noise(nt, obj, scale=0.42, detail=5.0, roughness=0.68)

    grain_tint = _ramp(
        nt,
        _get_out(n_grain, "Factor", "Fac"),
        [(0.20, (0.76, 0.75, 0.73, 1.0)), (0.82, (1.10, 1.09, 1.06, 1.0))],
    )
    _, _, g_a, g_b, stone_grain = _mix_rgba(nt, blend_type="MULTIPLY", factor=0.45)
    nt.links.new(stone_col, g_a)
    nt.links.new(grain_tint, g_b)

    damp_tint = _ramp(
        nt,
        _get_out(n_damp, "Factor", "Fac"),
        [(0.26, srgb_to_linear("#737065")), (0.68, (1.0, 1.0, 1.0, 1.0))],
    )
    _, _, d_a, d_b, stone_weathered = _mix_rgba(nt, blend_type="MULTIPLY", factor=0.46)
    nt.links.new(stone_grain, d_a)
    nt.links.new(damp_tint, d_b)

    # 深灰凹陷水泥勾缝（实拍中深缝衬托浅暖毛石，远近都极富识别度）
    mortar_mask = _map_range(nt, 0.022, 0.068, 0.0, 1.0, vor_edge.outputs["Distance"])
    _, m_fac, m_a, m_b, wall_col = _mix_rgba(nt, blend_type="MIX")
    nt.links.new(mortar_mask, m_fac)
    m_a.default_value = srgb_to_linear("#3C3B37")
    nt.links.new(stone_weathered, m_b)

    final_col = _apply_ao(nt, wall_col, distance=0.35, dark_factor=0.56, strength=0.58)
    nt.links.new(final_col, bsdf.inputs["Base Color"])

    rough_out = _map_range(nt, 0.0, 1.0, 0.94, 0.80, mortar_mask)
    nt.links.new(rough_out, bsdf.inputs["Roughness"])
    _set_input(bsdf, "Specular IOR Level", 0.12)

    h_out = _combine_height(nt, mortar_mask, 0.72, _get_out(n_grain, "Factor", "Fac"), 0.28)
    _add_bump(nt, bsdf, h_out, strength=0.82, distance=0.032)
    return mat


def _build_stone_coping() -> bpy.types.Material:
    """浅暖灰花岗岩/风化混凝土压顶（细颗粒麻点 + 边缘磨损微糙）。"""
    mat, nt, bsdf = _new_mat("ZE_StoneCoping")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    obj = tc.outputs["Object"]

    n_macro = _noise(nt, obj, scale=1.1, detail=5.0, roughness=0.66)
    n_speckle = _noise(nt, obj, scale=42.0, detail=8.0, roughness=0.78)
    vor_mineral = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_mineral.inputs["Scale"].default_value = 65.0
    nt.links.new(obj, vor_mineral.inputs["Vector"])

    base_col = _ramp(
        nt,
        _get_out(n_macro, "Factor", "Fac"),
        [
            (0.24, srgb_to_linear("#959087")),
            (0.55, srgb_to_linear("#ADA89F")),
            (0.84, srgb_to_linear("#BEB9B0")),
        ],
    )
    mineral_tint = _ramp(
        nt,
        vor_mineral.outputs["Distance"],
        [(0.12, (0.82, 0.82, 0.80, 1.0)), (0.65, (1.04, 1.04, 1.02, 1.0))],
    )
    _, _, a_in, b_in, speckled = _mix_rgba(nt, blend_type="MULTIPLY", factor=0.28)
    nt.links.new(base_col, a_in)
    nt.links.new(mineral_tint, b_in)

    final_col = _apply_ao(nt, speckled, distance=0.22, dark_factor=0.68, strength=0.45)
    nt.links.new(final_col, bsdf.inputs["Base Color"])

    rough_out = _map_range(nt, 0.22, 0.78, 0.74, 0.88, _get_out(n_macro, "Factor", "Fac"))
    nt.links.new(rough_out, bsdf.inputs["Roughness"])
    _set_input(bsdf, "Specular IOR Level", 0.22)

    h_out = _combine_height(nt, _get_out(n_speckle, "Factor", "Fac"), 0.65, vor_mineral.outputs["Distance"], 0.35)
    _add_bump(nt, bsdf, h_out, strength=0.20, distance=0.006)
    return mat


def _build_red_brick_wall() -> bpy.types.Material:
    """华农标志性暖暗红砖矮墙与方柱（右侧红砖围墙与方柱，四面无拉伸错缝砌筑）。"""
    mat, nt, bsdf = _new_mat("ZE_RedBrickWall")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    obj = tc.outputs["Object"]
    tri_uv = _triplanar_2d_coords(nt, obj)

    brick = nt.nodes.new("ShaderNodeTexBrick")
    brick.offset = 0.5
    brick.offset_frequency = 2
    brick.inputs["Color1"].default_value = srgb_to_linear("#783931")  # 沉稳深红褐砖
    brick.inputs["Color2"].default_value = srgb_to_linear("#9C4E40")  # 暖暗陶红砖
    brick.inputs["Mortar"].default_value = srgb_to_linear("#9E988E")  # 浅灰暖水泥砂浆缝
    brick.inputs["Scale"].default_value = 1.0
    brick.inputs["Mortar Size"].default_value = 0.009
    brick.inputs["Mortar Smooth"].default_value = 0.14
    brick.inputs["Bias"].default_value = -0.08
    brick.inputs["Brick Width"].default_value = 0.24
    brick.inputs["Row Height"].default_value = 0.068
    nt.links.new(tri_uv, brick.inputs["Vector"])

    # 砖面烧成色斑 + 华南湿润旧化
    n_macro = _noise(nt, obj, scale=0.85, detail=5.0, roughness=0.66)
    n_grain = _noise(nt, obj, scale=32.0, detail=6.5, roughness=0.76)

    wear_tint = _ramp(
        nt,
        _get_out(n_macro, "Factor", "Fac"),
        [
            (0.24, srgb_to_linear("#B0998D")),
            (0.58, (1.0, 1.0, 1.0, 1.0)),
            (0.86, srgb_to_linear("#F2E4D9")),
        ],
    )
    _, _, a_in, b_in, tinted = _mix_rgba(nt, blend_type="MULTIPLY", factor=0.45)
    nt.links.new(brick.outputs["Color"], a_in)
    nt.links.new(wear_tint, b_in)

    final_col = _apply_ao(nt, tinted, distance=0.30, dark_factor=0.62, strength=0.52)
    nt.links.new(final_col, bsdf.inputs["Base Color"])

    # Brick Factor: 1.0=砖块, 0.0=砂浆缝 -> 砂浆更糙(0.92)、砖面微哑光(0.78)
    brick_fac = _get_out(brick, "Factor", "Fac")
    rough_base = _map_range(nt, 0.0, 1.0, 0.92, 0.78, brick_fac)
    n_r = _map_range(nt, 0.25, 0.75, -0.05, 0.06, _get_out(n_macro, "Factor", "Fac"))
    r_add = nt.nodes.new("ShaderNodeMath")
    r_add.operation = "ADD"
    r_add.use_clamp = True
    nt.links.new(rough_base, r_add.inputs[0])
    nt.links.new(n_r, r_add.inputs[1])
    nt.links.new(r_add.outputs[0], bsdf.inputs["Roughness"])
    _set_input(bsdf, "Specular IOR Level", 0.22)

    h_out = _combine_height(nt, brick_fac, 0.78, _get_out(n_grain, "Factor", "Fac"), 0.22)
    _add_bump(nt, bsdf, h_out, strength=0.36, distance=0.010)
    return mat


def _build_paver_sidewalk(
    name: str,
    hex_c1: str,
    hex_c2: str,
    hex_mortar: str,
    brick_w: float,
    brick_h: float,
    rough_min: float,
    rough_max: float,
    mortar_size: float = 0.008,
    bump_strength: float = 0.28,
) -> bpy.types.Material:
    """人行道交错花纹地砖构建器（芷园红砖与浅粉红过渡砖共用结构）。"""
    mat, nt, bsdf = _new_mat(name)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    obj = tc.outputs["Object"]

    brick = nt.nodes.new("ShaderNodeTexBrick")
    brick.offset = 0.5
    brick.inputs["Color1"].default_value = srgb_to_linear(hex_c1)
    brick.inputs["Color2"].default_value = srgb_to_linear(hex_c2)
    brick.inputs["Mortar"].default_value = srgb_to_linear(hex_mortar)
    brick.inputs["Scale"].default_value = 1.0
    brick.inputs["Mortar Size"].default_value = mortar_size
    brick.inputs["Mortar Smooth"].default_value = 0.16
    brick.inputs["Brick Width"].default_value = brick_w
    brick.inputs["Row Height"].default_value = brick_h
    nt.links.new(obj, brick.inputs["Vector"])

    # 细碎防滑压花纹 + 步行磨损与阴天微湿色斑
    n_wear = _noise(nt, obj, scale=0.45, detail=5.0, roughness=0.65)
    n_emboss = _noise(nt, obj, scale=36.0, detail=6.0, roughness=0.72)

    dust_tint = _ramp(
        nt,
        _get_out(n_wear, "Factor", "Fac"),
        [(0.24, srgb_to_linear("#B3ACA5")), (0.68, (1.02, 1.01, 1.0, 1.0))],
    )
    _, _, a_in, b_in, col_wear = _mix_rgba(nt, blend_type="MULTIPLY", factor=0.40)
    nt.links.new(brick.outputs["Color"], a_in)
    nt.links.new(dust_tint, b_in)

    final_col = _apply_ao(nt, col_wear, distance=0.20, dark_factor=0.68, strength=0.42)
    nt.links.new(final_col, bsdf.inputs["Base Color"])

    # 缝隙积灰偏糙，砖面受行人磨耗与微湿影响呈现自然低光变化
    brick_fac = _get_out(brick, "Factor", "Fac")
    r_wear = _map_range(nt, 0.24, 0.78, rough_min, rough_max, _get_out(n_wear, "Factor", "Fac"))
    r_mix = nt.nodes.new("ShaderNodeMix")
    r_mix.data_type = "FLOAT"
    nt.links.new(brick_fac, _get_in(r_mix, "Factor", "Fac"))
    _get_in(r_mix, "A").default_value = min(0.95, rough_max + 0.08)
    nt.links.new(r_wear, _get_in(r_mix, "B"))
    nt.links.new(_get_out(r_mix, "Result"), bsdf.inputs["Roughness"])
    _set_input(bsdf, "Specular IOR Level", 0.28)

    h_out = _combine_height(nt, brick_fac, 0.74, _get_out(n_emboss, "Factor", "Fac"), 0.26)
    _add_bump(nt, bsdf, h_out, strength=bump_strength, distance=0.008)
    return mat


def _build_red_paver_sidewalk() -> bpy.types.Material:
    """暗红褐色花纹地砖人行道（芷园起点与全线人行道红砖铺装）。"""
    return _build_paver_sidewalk(
        name="ZE_RedPaverSidewalk",
        hex_c1="#724F49",
        hex_c2="#875F58",
        hex_mortar="#554F4B",
        brick_w=0.22,
        brick_h=0.11,
        rough_min=0.62,
        rough_max=0.84,
        mortar_size=0.013,
        bump_strength=0.45,
    )


def _build_pink_paver_apron() -> bpy.types.Material:
    """芷园起点段柔和浅粉红过渡人行道砖（克制灰粉，绝不刺眼）。"""
    return _build_paver_sidewalk(
        name="ZE_PinkPaverApron",
        hex_c1="#AE8483",
        hex_c2="#BF9492",
        hex_mortar="#847572",
        brick_w=0.24,
        brick_h=0.12,
        rough_min=0.66,
        rough_max=0.84,
    )


def _build_tactile_paving() -> bpy.types.Material:
    """旧化浅米黄盲道提示砖（细凸纹条棱 Bump + 路面灰尘感）。"""
    mat, nt, bsdf = _new_mat("ZE_TactilePaving")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    obj = tc.outputs["Object"]

    brick = nt.nodes.new("ShaderNodeTexBrick")
    brick.offset = 0.0
    brick.inputs["Color1"].default_value = srgb_to_linear("#B7A57E")
    brick.inputs["Color2"].default_value = srgb_to_linear("#C4B38C")
    brick.inputs["Mortar"].default_value = srgb_to_linear("#787061")
    brick.inputs["Scale"].default_value = 1.0
    brick.inputs["Mortar Size"].default_value = 0.008
    brick.inputs["Mortar Smooth"].default_value = 0.14
    brick.inputs["Brick Width"].default_value = 0.30
    brick.inputs["Row Height"].default_value = 0.30
    nt.links.new(obj, brick.inputs["Vector"])

    # 盲道平行凸起导盲条棱
    wave = nt.nodes.new("ShaderNodeTexWave")
    wave.wave_type = "BANDS"
    wave.bands_direction = "Y"
    wave.wave_profile = "SIN"
    wave.inputs["Scale"].default_value = 10.5
    wave.inputs["Distortion"].default_value = 0.0
    nt.links.new(obj, wave.inputs["Vector"])
    rib_h = _map_range(nt, 0.38, 0.72, 0.0, 1.0, _get_out(wave, "Factor", "Fac"))

    # 路面灰尘旧化
    n_dust = _noise(nt, obj, scale=1.2, detail=5.5, roughness=0.70)
    dust_tint = _ramp(
        nt,
        _get_out(n_dust, "Factor", "Fac"),
        [(0.22, srgb_to_linear("#9C9486")), (0.72, (1.0, 1.0, 1.0, 1.0))],
    )
    _, _, a_in, b_in, col_dust = _mix_rgba(nt, blend_type="MULTIPLY", factor=0.42)
    nt.links.new(brick.outputs["Color"], a_in)
    nt.links.new(dust_tint, b_in)
    nt.links.new(col_dust, bsdf.inputs["Base Color"])

    rough_out = _map_range(nt, 0.25, 0.78, 0.72, 0.88, _get_out(n_dust, "Factor", "Fac"))
    nt.links.new(rough_out, bsdf.inputs["Roughness"])
    _set_input(bsdf, "Specular IOR Level", 0.22)

    brick_fac = _get_out(brick, "Factor", "Fac")
    h_out = _combine_height(nt, brick_fac, 0.55, rib_h, 0.45)
    _add_bump(nt, bsdf, h_out, strength=0.38, distance=0.008)
    return mat


def _build_concrete_kerb() -> bpy.types.Material:
    """深灰旧化混凝土立缘石与树池边（路侧预制深灰立缘石）。"""
    mat, nt, bsdf = _new_mat("ZE_ConcreteKerb")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    obj = tc.outputs["Object"]

    # 1.0 m 预制立缘石接缝
    wave_j = nt.nodes.new("ShaderNodeTexWave")
    wave_j.wave_type = "BANDS"
    wave_j.bands_direction = "X"
    wave_j.wave_profile = "SAW"
    wave_j.inputs["Scale"].default_value = 0.50
    nt.links.new(obj, wave_j.inputs["Vector"])
    joint_mask = _map_range(nt, 0.0, 0.025, 0.0, 1.0, _get_out(wave_j, "Factor", "Fac"))

    n_macro = _noise(nt, obj, scale=0.85, detail=5.5, roughness=0.68)
    n_grit = _noise(nt, obj, scale=28.0, detail=7.0, roughness=0.76)

    base_col = _ramp(
        nt,
        _get_out(n_macro, "Factor", "Fac"),
        [
            (0.22, srgb_to_linear("#4B4945")),
            (0.54, srgb_to_linear("#64615C")),
            (0.84, srgb_to_linear("#7C7872")),
        ],
    )
    _, jf, ja, jb, col_joint = _mix_rgba(nt, blend_type="MIX")
    nt.links.new(joint_mask, jf)
    ja.default_value = srgb_to_linear("#353431")
    nt.links.new(base_col, jb)

    final_col = _apply_ao(nt, col_joint, distance=0.25, dark_factor=0.60, strength=0.55)
    nt.links.new(final_col, bsdf.inputs["Base Color"])

    rough_out = _map_range(nt, 0.25, 0.78, 0.78, 0.92, _get_out(n_macro, "Factor", "Fac"))
    nt.links.new(rough_out, bsdf.inputs["Roughness"])
    _set_input(bsdf, "Specular IOR Level", 0.20)

    h_out = _combine_height(nt, joint_mask, 0.45, _get_out(n_grit, "Factor", "Fac"), 0.55)
    _add_bump(nt, bsdf, h_out, strength=0.28, distance=0.008)
    return mat


def _build_concrete_stairs() -> bpy.types.Material:
    """风化浅中灰混凝土上坡台阶（桥前左侧带扶手混凝土台阶）。"""
    mat, nt, bsdf = _new_mat("ZE_ConcreteStairs")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    geom = nt.nodes.new("ShaderNodeNewGeometry")
    obj = tc.outputs["Object"]

    # 利用法向 Z 区分受光浅踏面与略暗踢面，增强级阶可读性
    sep_n = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(_get_out(geom, "Normal"), sep_n.inputs["Vector"])
    tread_fac = _map_range(nt, 0.35, 0.75, 0.0, 1.0, sep_n.outputs["Z"])

    _, tf, ta, tb, face_col = _mix_rgba(nt, blend_type="MIX")
    nt.links.new(tread_fac, tf)
    ta.default_value = srgb_to_linear("#7E7C76")  # 踢面中灰
    tb.default_value = srgb_to_linear("#9D9A93")  # 踏面浅暖灰

    n_wear = _noise(nt, obj, scale=0.95, detail=5.0, roughness=0.68)
    n_grit = _noise(nt, obj, scale=34.0, detail=7.0, roughness=0.78)

    wear_tint = _ramp(
        nt,
        _get_out(n_wear, "Factor", "Fac"),
        [(0.24, (0.82, 0.81, 0.79, 1.0)), (0.78, (1.06, 1.06, 1.04, 1.0))],
    )
    _, _, wa, wb, col_wear = _mix_rgba(nt, blend_type="MULTIPLY", factor=0.55)
    nt.links.new(face_col, wa)
    nt.links.new(wear_tint, wb)

    final_col = _apply_ao(nt, col_wear, distance=0.32, dark_factor=0.58, strength=0.60)
    nt.links.new(final_col, bsdf.inputs["Base Color"])

    rough_out = _map_range(nt, 0.24, 0.78, 0.80, 0.92, _get_out(n_wear, "Factor", "Fac"))
    nt.links.new(rough_out, bsdf.inputs["Roughness"])
    _set_input(bsdf, "Specular IOR Level", 0.18)

    _add_bump(nt, bsdf, _get_out(n_grit, "Factor", "Fac"), strength=0.26, distance=0.006)
    return mat


def _build_cast_iron_grate() -> bpy.types.Material:
    """深炭灰铸铁雨水箅与圆形检查井盖（路边雨水箅与机动车道圆形井盖）。"""
    mat, nt, bsdf = _new_mat("ZE_CastIronGrate")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    obj = tc.outputs["Object"]

    n_rust = _noise(nt, obj, scale=4.2, detail=6.5, roughness=0.74)
    n_cast = _noise(nt, obj, scale=48.0, detail=7.0, roughness=0.78)

    # 氧化暗铁锈微斑掩码（克制局部锈迹，不发亮橙）
    rust_mask = _map_range(nt, 0.58, 0.80, 0.0, 0.36, _get_out(n_rust, "Factor", "Fac"))

    iron_col = _ramp(
        nt,
        _get_out(n_cast, "Factor", "Fac"),
        [(0.25, srgb_to_linear("#36383B")), (0.78, srgb_to_linear("#4F5155"))],
    )
    _, rf, ra, rb, final_col = _mix_rgba(nt, blend_type="MIX")
    nt.links.new(rust_mask, rf)
    nt.links.new(iron_col, ra)
    rb.default_value = srgb_to_linear("#564137")
    nt.links.new(final_col, bsdf.inputs["Base Color"])

    # 哑光旧化灰黑铸铁，压低金属高光消除 UFO 亮黑壳感
    met_out = _map_range(nt, 0.0, 0.36, 0.48, 0.28, rust_mask)
    nt.links.new(met_out, bsdf.inputs["Metallic"])

    rough_out = _map_range(nt, 0.0, 0.36, 0.70, 0.84, rust_mask)
    nt.links.new(rough_out, bsdf.inputs["Roughness"])
    _set_input(bsdf, "Specular IOR Level", 0.28)

    h_out = _combine_height(nt, _get_out(n_cast, "Factor", "Fac"), 0.65, _get_out(n_rust, "Factor", "Fac"), 0.35)
    _add_bump(nt, bsdf, h_out, strength=0.30, distance=0.006)
    return mat


def _build_soil_bed() -> bpy.types.Material:
    """树池与花箱深褐潮湿栽培土（高粗糙度 + 颗粒凹凸）。"""
    mat, nt, bsdf = _new_mat("ZE_SoilBed")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    obj = tc.outputs["Object"]

    n_clump = _noise(nt, obj, scale=12.0, detail=7.0, roughness=0.78)
    vor_pebble = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_pebble.inputs["Scale"].default_value = 38.0
    nt.links.new(obj, vor_pebble.inputs["Vector"])

    soil_col = _ramp(
        nt,
        _get_out(n_clump, "Factor", "Fac"),
        [
            (0.22, srgb_to_linear("#261E17")),
            (0.55, srgb_to_linear("#3A2E23")),
            (0.84, srgb_to_linear("#504132")),
        ],
    )
    nt.links.new(soil_col, bsdf.inputs["Base Color"])

    rough_out = _map_range(nt, 0.25, 0.78, 0.90, 0.98, _get_out(n_clump, "Factor", "Fac"))
    nt.links.new(rough_out, bsdf.inputs["Roughness"])
    _set_input(bsdf, "Specular IOR Level", 0.14)

    h_out = _combine_height(nt, _get_out(n_clump, "Factor", "Fac"), 0.60, vor_pebble.outputs["Distance"], 0.40)
    _add_bump(nt, bsdf, h_out, strength=0.52, distance=0.015)
    return mat


def _build_grass_terrace() -> bpy.types.Material:
    """高台/坡边自然暖深绿草皮（低饱和、多尺度草丛肌理，绝不荧光绿）。"""
    mat, nt, bsdf = _new_mat("ZE_GrassTerrace")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    obj = tc.outputs["Object"]

    n_macro = _noise(nt, obj, scale=0.35, detail=5.0, roughness=0.66)
    n_tuft = _noise(nt, obj, scale=6.5, detail=6.0, roughness=0.74)
    n_blade = _noise(nt, obj, scale=45.0, detail=7.0, roughness=0.80)

    patch_fac = _combine_height(nt, _get_out(n_macro, "Factor", "Fac"), 0.58, _get_out(n_tuft, "Factor", "Fac"), 0.42)
    grass_col = _ramp(
        nt,
        patch_fac,
        [
            (0.22, srgb_to_linear("#2A391F")),  # 阴面深暗林下草
            (0.52, srgb_to_linear("#3E502C")),  # 自然暖深橄榄草皮
            (0.78, srgb_to_linear("#526137")),  # 略暖日晒草尖
            (0.92, srgb_to_linear("#616742")),  # 极少枯草杂斑
        ],
    )
    nt.links.new(grass_col, bsdf.inputs["Base Color"])

    rough_out = _map_range(nt, 0.25, 0.78, 0.84, 0.94, _get_out(n_tuft, "Factor", "Fac"))
    nt.links.new(rough_out, bsdf.inputs["Roughness"])
    _set_input(bsdf, "Specular IOR Level", 0.14)
    _set_input(bsdf, "Subsurface Weight", 0.08)
    _set_input(bsdf, "Subsurface Scale", 0.02)

    h_out = _combine_height(nt, _get_out(n_tuft, "Factor", "Fac"), 0.45, _get_out(n_blade, "Factor", "Fac"), 0.55)
    _add_bump(nt, bsdf, h_out, strength=0.42, distance=0.014)
    return mat


# ---------------------------------------------------------------------------
# 2. 护栏、龙门架与市政家具（13 款）
# ---------------------------------------------------------------------------

def _build_fence_dark_green() -> bpy.types.Material:
    """深墨绿/灰绿烤漆金属栅栏与桥前护栏。"""
    return _build_weathered_coat(
        name="ZE_FenceDarkGreen",
        hex_dark="#22342B",
        hex_mid="#2E4538",
        hex_light="#3B5446",
        rough_min=0.35,
        rough_max=0.45,
        metallic=0.65,
        specular=0.45,
        coat_weight=0.14,
        coat_roughness=0.28,
        macro_scale=1.6,
        micro_scale=38.0,
        bump_strength=0.035,
        bump_distance=0.002,
    )


def _build_fence_white_arch() -> bpy.types.Material:
    """白色烤漆机非拱形护栏（柔和暖灰白非纯白，带细微街面灰尘旧化）。"""
    return _build_weathered_coat(
        name="ZE_FenceWhiteArch",
        hex_dark="#C4C3BC",
        hex_mid="#D8D7D1",
        hex_light="#E3E2DD",
        rough_min=0.34,
        rough_max=0.48,
        metallic=0.16,
        specular=0.42,
        coat_weight=0.18,
        coat_roughness=0.24,
        macro_scale=1.4,
        micro_scale=32.0,
        bump_strength=0.03,
        bump_distance=0.002,
    )


def _build_rubber_base_black() -> bpy.types.Material:
    """拱形护栏深黑重型橡胶底座（微灰橡胶粒感 + 高粗糙）。"""
    return _build_weathered_coat(
        name="ZE_RubberBaseBlack",
        hex_dark="#1F2123",
        hex_mid="#2B2D30",
        hex_light="#393C3F",
        rough_min=0.78,
        rough_max=0.90,
        metallic=0.0,
        specular=0.24,
        macro_scale=3.2,
        micro_scale=55.0,
        bump_strength=0.18,
        bump_distance=0.004,
    )


def _build_stainless_steel() -> bpy.types.Material:
    """拉丝不锈钢（扶手、芷园护栏、果皮箱：Metallic 0.92，细拉丝 Roughness 0.24–0.34）。"""
    return _build_brushed_metal(
        name="ZE_StainlessSteel",
        hex_dark="#B8BFC4",
        hex_mid="#C9CFD4",
        hex_light="#D8DDE1",
        metallic=0.92,
        rough_min=0.24,
        rough_max=0.34,
        anisotropic=0.46,
    )


def _build_gantry_white_steel() -> bpy.types.Material:
    """龙门架白色钢柱/横梁与白色弯臂路灯杆（微冷灰白户外烤漆钢 + 轻微雨渍）。"""
    return _build_weathered_coat(
        name="ZE_GantryWhiteSteel",
        hex_dark="#B8BEC2",
        hex_mid="#CFD4D7",
        hex_light="#DCE0E3",
        rough_min=0.36,
        rough_max=0.50,
        metallic=0.26,
        specular=0.44,
        coat_weight=0.14,
        coat_roughness=0.28,
        macro_scale=0.65,
        micro_scale=28.0,
        bump_strength=0.03,
        bump_distance=0.002,
        rain_streak=True,
    )


def _build_lamp_housing_silver() -> bpy.types.Material:
    """灯头与抓拍相机铝制哑光银灰外壳。"""
    return _build_weathered_coat(
        name="ZE_LampHousingSilver",
        hex_dark="#989FA5",
        hex_mid="#ADB3B9",
        hex_light="#BEC4C9",
        rough_min=0.36,
        rough_max=0.46,
        metallic=0.78,
        specular=0.50,
        macro_scale=2.2,
        micro_scale=46.0,
        bump_strength=0.04,
        bump_distance=0.002,
    )


def _build_lamp_lens() -> bpy.types.Material:
    """灯头柔和乳白反光罩玻璃。"""
    mat, nt, bsdf = _new_mat("ZE_LampLens")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    n_frost = _noise(nt, tc.outputs["Object"], scale=35.0, detail=4.0, roughness=0.55)

    col_out = _ramp(
        nt,
        _get_out(n_frost, "Factor", "Fac"),
        [(0.25, srgb_to_linear("#DCE2E6")), (0.78, srgb_to_linear("#EDF1F3"))],
    )
    nt.links.new(col_out, bsdf.inputs["Base Color"])

    rough_out = _map_range(nt, 0.25, 0.78, 0.14, 0.22, _get_out(n_frost, "Factor", "Fac"))
    nt.links.new(rough_out, bsdf.inputs["Roughness"])
    bsdf.inputs["Metallic"].default_value = 0.05
    bsdf.inputs["IOR"].default_value = 1.49
    _set_input(bsdf, "Specular IOR Level", 0.64)
    _set_input(bsdf, "Coat Weight", 0.45)
    _set_input(bsdf, "Coat Roughness", 0.08)
    _set_input(bsdf, "Subsurface Weight", 0.24)
    _set_input(bsdf, "Subsurface Scale", 0.015)

    _add_bump(nt, bsdf, _get_out(n_frost, "Factor", "Fac"), strength=0.025, distance=0.001)
    return mat


def _build_control_box_grey() -> bpy.types.Material:
    """户外浅灰白金属配电箱（烤漆冷灰 + 轻微竖向雨渍）。"""
    return _build_weathered_coat(
        name="ZE_ControlBoxGrey",
        hex_dark="#A5ACB1",
        hex_mid="#BCC2C6",
        hex_light="#C9CFD3",
        rough_min=0.42,
        rough_max=0.54,
        metallic=0.30,
        specular=0.40,
        coat_weight=0.10,
        coat_roughness=0.30,
        macro_scale=1.2,
        micro_scale=36.0,
        bump_strength=0.035,
        bump_distance=0.002,
        rain_streak=True,
    )


def _build_wood_planter_red() -> bpy.types.Material:
    """暗红棕木条花箱（带横向木板条缝与木纹噪点 + 深暗红棕半哑光漆）。"""
    mat, nt, bsdf = _new_mat("ZE_WoodPlanterRed")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    obj = tc.outputs["Object"]

    # 横向木板条缝（每条约 0.105 m 高，在四面箱体侧壁清晰呈现横向拼条）
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(obj, sep.inputs["Vector"])

    z_scale = nt.nodes.new("ShaderNodeMath")
    z_scale.operation = "MULTIPLY"
    nt.links.new(sep.outputs["Z"], z_scale.inputs[0])
    z_scale.inputs[1].default_value = 9.5  # ~10.5 cm 一条木板

    plank_fract = nt.nodes.new("ShaderNodeMath")
    plank_fract.operation = "FRACT"
    nt.links.new(z_scale.outputs[0], plank_fract.inputs[0])

    # 仅条缝底部 ~8% 凹陷变暗
    seam_low = _map_range(nt, 0.0, 0.075, 0.0, 1.0, plank_fract.outputs[0])
    seam_high = _map_range(nt, 0.94, 1.0, 1.0, 0.0, plank_fract.outputs[0])
    slat_mask = nt.nodes.new("ShaderNodeMath")
    slat_mask.operation = "MINIMUM"
    nt.links.new(seam_low, slat_mask.inputs[0])
    nt.links.new(seam_high, slat_mask.inputs[1])

    # 沿水平拉长的木纹纤维噪点
    m_grain = nt.nodes.new("ShaderNodeMapping")
    m_grain.inputs["Scale"].default_value = (1.6, 1.6, 14.0)
    nt.links.new(obj, m_grain.inputs["Vector"])
    n_grain = _noise(nt, m_grain.outputs["Vector"], scale=5.5, detail=7.0, roughness=0.68, distortion=0.45)

    # 每条板微差（利用 Floor(z*9.5) 的 1D 离散噪点）
    plank_id = nt.nodes.new("ShaderNodeMath")
    plank_id.operation = "FLOOR"
    nt.links.new(z_scale.outputs[0], plank_id.inputs[0])
    plank_vec = nt.nodes.new("ShaderNodeCombineXYZ")
    nt.links.new(plank_id.outputs[0], plank_vec.inputs["Z"])
    n_plank = _noise(nt, plank_vec.outputs["Vector"], scale=3.1, detail=1.0, roughness=0.5)

    wood_fac = _combine_height(nt, _get_out(n_grain, "Factor", "Fac"), 0.70, _get_out(n_plank, "Factor", "Fac"), 0.30)
    wood_col = _ramp(
        nt,
        wood_fac,
        [
            (0.22, srgb_to_linear("#4B1716")),  # 深暗红木纹谷
            (0.54, srgb_to_linear("#68211E")),  # 主体暗红棕漆面
            (0.84, srgb_to_linear("#7D2C26")),  # 微暖受光红木纹脊
        ],
    )
    _, sf, sa, sb, col_slat = _mix_rgba(nt, blend_type="MIX")
    nt.links.new(slat_mask.outputs[0], sf)
    sa.default_value = srgb_to_linear("#260C0C")  # 深色板条凹缝
    nt.links.new(wood_col, sb)

    final_col = _apply_ao(nt, col_slat, distance=0.18, dark_factor=0.64, strength=0.45)
    nt.links.new(final_col, bsdf.inputs["Base Color"])

    rough_out = _map_range(nt, 0.24, 0.78, 0.44, 0.60, _get_out(n_grain, "Factor", "Fac"))
    nt.links.new(rough_out, bsdf.inputs["Roughness"])
    _set_input(bsdf, "Specular IOR Level", 0.36)
    _set_input(bsdf, "Coat Weight", 0.14)
    _set_input(bsdf, "Coat Roughness", 0.36)

    h_out = _combine_height(nt, slat_mask.outputs[0], 0.78, _get_out(n_grain, "Factor", "Fac"), 0.22)
    _add_bump(nt, bsdf, h_out, strength=0.34, distance=0.008)
    return mat


def _build_reflective_red_white() -> bpy.types.Material:
    """花箱四角 45° 斜向红白反光防撞条（基于 Object 坐标 x+y+z 锯齿波程序化生成）。"""
    mat, nt, bsdf = _new_mat("ZE_ReflectiveRedWhite")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    obj = tc.outputs["Object"]

    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(obj, sep.inputs["Vector"])

    # u = X + Y + Z 在任意 X 朝向或 Y 朝向竖直包角面上均形成精确 45° 斜条
    add_xy = nt.nodes.new("ShaderNodeMath")
    add_xy.operation = "ADD"
    nt.links.new(sep.outputs["X"], add_xy.inputs[0])
    nt.links.new(sep.outputs["Y"], add_xy.inputs[1])

    add_xyz = nt.nodes.new("ShaderNodeMath")
    add_xyz.operation = "ADD"
    nt.links.new(add_xy.outputs[0], add_xyz.inputs[0])
    nt.links.new(sep.outputs["Z"], add_xyz.inputs[1])

    # 周期约 0.11 m（每条约 5.5 cm 宽，贴合路侧花箱包角斜条疏密）
    freq = nt.nodes.new("ShaderNodeMath")
    freq.operation = "MULTIPLY"
    nt.links.new(add_xyz.outputs[0], freq.inputs[0])
    freq.inputs[1].default_value = 9.2

    saw = nt.nodes.new("ShaderNodeMath")
    saw.operation = "FRACT"
    nt.links.new(freq.outputs[0], saw.inputs[0])

    stripe_col = _ramp(
        nt,
        saw.outputs[0],
        [
            (0.00, srgb_to_linear("#E4E4DF")),  # 反光白条
            (0.47, srgb_to_linear("#E4E4DF")),
            (0.50, srgb_to_linear("#BD2220")),  # 反光警示红条
            (0.97, srgb_to_linear("#BD2220")),
            (1.00, srgb_to_linear("#E4E4DF")),
        ],
    )

    # 极轻微路面灰尘与反光膜微棱镜粗糙变化
    n_micro = _noise(nt, obj, scale=42.0, detail=4.0, roughness=0.60)
    nt.links.new(stripe_col, bsdf.inputs["Base Color"])

    rough_out = _map_range(nt, 0.25, 0.78, 0.20, 0.30, _get_out(n_micro, "Factor", "Fac"))
    nt.links.new(rough_out, bsdf.inputs["Roughness"])
    bsdf.inputs["Metallic"].default_value = 0.12
    _set_input(bsdf, "Specular IOR Level", 0.62)
    _set_input(bsdf, "Coat Weight", 0.65)
    _set_input(bsdf, "Coat Roughness", 0.10)
    # 极微弱定向回射提亮，避免阴影中发黑
    if "Emission Color" in bsdf.inputs and "Emission Strength" in bsdf.inputs:
        nt.links.new(stripe_col, bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = 0.06

    _add_bump(nt, bsdf, _get_out(n_micro, "Factor", "Fac"), strength=0.025, distance=0.001)
    return mat


def _build_reflective_yellow_green() -> bpy.types.Material:
    """荧光黄绿水滴形反光柱（含 0.15 辅助自发光模拟定向回射反光）。"""
    return _build_weathered_coat(
        name="ZE_ReflectiveYellowGreen",
        hex_dark="#B4CC22",
        hex_mid="#C9E02C",
        hex_light="#D8EC3C",
        rough_min=0.22,
        rough_max=0.30,
        metallic=0.10,
        specular=0.58,
        coat_weight=0.55,
        coat_roughness=0.12,
        macro_scale=2.5,
        micro_scale=48.0,
        bump_strength=0.025,
        bump_distance=0.001,
        emission_strength=0.15,
    )


def _build_hydrant_red() -> bpy.types.Material:
    """经典深消防红烤漆铸铁消火栓。"""
    return _build_weathered_coat(
        name="ZE_HydrantRed",
        hex_dark="#851B19",
        hex_mid="#A1221F",
        hex_light="#B52B26",
        rough_min=0.34,
        rough_max=0.46,
        metallic=0.26,
        specular=0.46,
        coat_weight=0.28,
        coat_roughness=0.24,
        macro_scale=2.8,
        micro_scale=45.0,
        bump_strength=0.08,
        bump_distance=0.003,
    )


def _build_postbox_green() -> bpy.types.Material:
    """邮政/市政深绿户外机柜烤漆。"""
    return _build_weathered_coat(
        name="ZE_PostboxGreen",
        hex_dark="#16462E",
        hex_mid="#1E5B3C",
        hex_light="#276C49",
        rough_min=0.36,
        rough_max=0.48,
        metallic=0.26,
        specular=0.42,
        coat_weight=0.22,
        coat_roughness=0.26,
        macro_scale=1.6,
        micro_scale=36.0,
        bump_strength=0.04,
        bump_distance=0.002,
        rain_streak=True,
    )


# ---------------------------------------------------------------------------
# 3. 路面标线与交通标识（12 款）
# ---------------------------------------------------------------------------

def _build_road_paint(
    name: str,
    hex_paint_dark: str,
    hex_paint_main: str,
    hex_asphalt_peek: str,
    rough_min: float = 0.72,
    rough_max: float = 0.88,
    wear_max: float = 0.42,
) -> bpy.types.Material:
    """旧化热熔交通标线漆（高频沥青颗粒微破损与粗糙凹凸，自然融合旧柏油路面）。"""
    mat, nt, bsdf = _new_mat(name)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    obj = tc.outputs["Object"]

    n_macro = _noise(nt, obj, scale=0.75, detail=5.0, roughness=0.66)
    n_asphalt = _noise(nt, obj, scale=42.0, detail=8.0, roughness=0.80)
    n_chip = _noise(nt, obj, scale=14.0, detail=6.0, roughness=0.74)

    paint_col = _ramp(
        nt,
        _get_out(n_macro, "Factor", "Fac"),
        [(0.24, srgb_to_linear(hex_paint_dark)), (0.78, srgb_to_linear(hex_paint_main))],
    )

    # 高频沥青骨料磨穿点位（让标线隐约透出底层柏油细点，拒绝塑料贴纸感）
    wear_src = _combine_height(nt, _get_out(n_asphalt, "Factor", "Fac"), 0.58, _get_out(n_chip, "Factor", "Fac"), 0.42)
    wear_mask = _map_range(nt, 0.62, 0.78, 0.0, wear_max, wear_src)

    _, wf, wa, wb, final_col = _mix_rgba(nt, blend_type="MIX")
    nt.links.new(wear_mask, wf)
    nt.links.new(paint_col, wa)
    wb.default_value = srgb_to_linear(hex_asphalt_peek)
    nt.links.new(final_col, bsdf.inputs["Base Color"])

    rough_out = _map_range(nt, 0.24, 0.78, rough_min, rough_max, _get_out(n_asphalt, "Factor", "Fac"))
    nt.links.new(rough_out, bsdf.inputs["Roughness"])
    _set_input(bsdf, "Specular IOR Level", 0.22)

    _add_bump(nt, bsdf, _get_out(n_asphalt, "Factor", "Fac"), strength=0.28, distance=0.005)
    return mat


def _build_paint_yellow_road() -> bpy.types.Material:
    """交通标线暖黄漆（测速识别区文字与宽幅减速带沉稳金黄，抵抗 AgX 日光偏桃）。"""
    return _build_road_paint(
        name="ZE_PaintYellowRoad",
        hex_paint_dark="#9E6E08",
        hex_paint_main="#BE870D",
        hex_asphalt_peek="#6D6659",
        rough_min=0.72,
        rough_max=0.86,
        wear_max=0.22,
    )


def _build_paint_white_road() -> bpy.types.Material:
    """交通标线灰白漆（斑马线与全线白色标线，自然融合旧柏油）。"""
    return _build_road_paint(
        name="ZE_PaintWhiteRoad",
        hex_paint_dark="#B5B4AE",
        hex_paint_main="#CECDC7",
        hex_asphalt_peek="#6C6B67",
        rough_min=0.74,
        rough_max=0.88,
    )


def _build_speed_bump_grey() -> bpy.types.Material:
    """宽幅减速带深炭灰橡胶/沥青间色段。"""
    return _build_weathered_coat(
        name="ZE_SpeedBumpGrey",
        hex_dark="#303235",
        hex_mid="#3E4044",
        hex_light="#4E5054",
        rough_min=0.78,
        rough_max=0.90,
        metallic=0.0,
        specular=0.22,
        macro_scale=1.8,
        micro_scale=46.0,
        bump_strength=0.24,
        bump_distance=0.005,
    )


def _build_sign_blue() -> bpy.types.Material:
    """标准交安深蓝反光牌面（「注意减速 路口来车」等稳重深蓝牌面）。"""
    return _build_weathered_coat(
        name="ZE_SignBlue",
        hex_dark="#103E73",
        hex_mid="#154D8D",
        hex_light="#1C5CA3",
        rough_min=0.26,
        rough_max=0.35,
        metallic=0.12,
        specular=0.52,
        coat_weight=0.44,
        coat_roughness=0.14,
        macro_scale=1.8,
        micro_scale=45.0,
        bump_strength=0.02,
        bump_distance=0.001,
    )


def _build_sign_yellow() -> bpy.types.Material:
    """标准交安暖黄警告牌面（「注意行人/慢」黄色警告牌面）。"""
    return _build_weathered_coat(
        name="ZE_SignYellow",
        hex_dark="#BFA929",
        hex_mid="#D4BD34",
        hex_light="#E0CA40",
        rough_min=0.26,
        rough_max=0.35,
        metallic=0.10,
        specular=0.50,
        coat_weight=0.44,
        coat_roughness=0.14,
        macro_scale=1.8,
        micro_scale=45.0,
        bump_strength=0.02,
        bump_distance=0.001,
    )


def _build_sign_white() -> bpy.types.Material:
    """标志牌白底/白字/限速圆牌白面（柔和耐曝反光白膜）。"""
    return _build_weathered_coat(
        name="ZE_SignWhite",
        hex_dark="#D2D4D1",
        hex_mid="#E0E2DF",
        hex_light="#EAECE9",
        rough_min=0.28,
        rough_max=0.36,
        metallic=0.08,
        specular=0.48,
        coat_weight=0.36,
        coat_roughness=0.16,
        macro_scale=1.8,
        micro_scale=45.0,
        bump_strength=0.02,
        bump_distance=0.001,
    )


def _build_sign_red() -> bpy.types.Material:
    """禁令红圈与警示红底（限速 30 红圈及禁令标志）。"""
    return _build_weathered_coat(
        name="ZE_SignRed",
        hex_dark="#9B1D1A",
        hex_mid="#B62421",
        hex_light="#C72C28",
        rough_min=0.26,
        rough_max=0.34,
        metallic=0.10,
        specular=0.52,
        coat_weight=0.44,
        coat_roughness=0.14,
        macro_scale=2.0,
        micro_scale=45.0,
        bump_strength=0.02,
        bump_distance=0.001,
    )


def _build_sign_green() -> bpy.types.Material:
    """校园小型墨绿指路牌底色。"""
    return _build_weathered_coat(
        name="ZE_SignGreen",
        hex_dark="#164A32",
        hex_mid="#1D5C3F",
        hex_light="#256D4C",
        rough_min=0.30,
        rough_max=0.38,
        metallic=0.12,
        specular=0.46,
        coat_weight=0.36,
        coat_roughness=0.18,
        macro_scale=2.0,
        micro_scale=42.0,
        bump_strength=0.02,
        bump_distance=0.001,
    )


def _build_sign_back_grey() -> bpy.types.Material:
    """镀锌灰标志牌背面铝板与抱箍。"""
    return _build_weathered_coat(
        name="ZE_SignBackGrey",
        hex_dark="#7E8388",
        hex_mid="#92979C",
        hex_light="#A4A9AE",
        rough_min=0.42,
        rough_max=0.55,
        metallic=0.72,
        specular=0.48,
        macro_scale=2.4,
        micro_scale=40.0,
        bump_strength=0.05,
        bump_distance=0.002,
    )


def _build_led_bezel_black() -> bpy.types.Material:
    """龙门架电子屏哑光炭黑金属外壳。"""
    return _build_weathered_coat(
        name="ZE_LedBezelBlack",
        hex_dark="#17191B",
        hex_mid="#202326",
        hex_light="#2B2E32",
        rough_min=0.50,
        rough_max=0.62,
        metallic=0.45,
        specular=0.36,
        macro_scale=2.6,
        micro_scale=52.0,
        bump_strength=0.05,
        bump_distance=0.002,
    )


def _build_led_green_glow() -> bpy.types.Material:
    """龙门架电子屏高亮绿字（Emission Strength 3.5，醒目清晰而不过曝发白）。"""
    mat, nt, bsdf = _new_mat("ZE_LedGreenGlow")
    tc = nt.nodes.new("ShaderNodeTexCoord")

    # 极细 LED 灯珠微质感，保证近看有像素颗粒、远看高亮均匀
    n_px = _noise(nt, tc.outputs["Object"], scale=90.0, detail=3.0, roughness=0.5)
    emit_col = _ramp(
        nt,
        _get_out(n_px, "Factor", "Fac"),
        [(0.20, srgb_to_linear("#16B846")), (0.80, srgb_to_linear("#26E85E"))],
    )
    bsdf.inputs["Base Color"].default_value = srgb_to_linear("#124E25")
    bsdf.inputs["Roughness"].default_value = 0.24
    _set_input(bsdf, "Specular IOR Level", 0.45)

    if "Emission Color" in bsdf.inputs:
        nt.links.new(emit_col, bsdf.inputs["Emission Color"])
    _set_input(bsdf, "Emission Strength", 3.5)
    return mat


def _build_gold_sign_zhiyuan() -> bpy.types.Material:
    """芷园外墙拉丝香槟金立体招牌金属字。"""
    return _build_brushed_metal(
        name="ZE_GoldSignZhiyuan",
        hex_dark="#B28E4E",
        hex_mid="#C9A55E",
        hex_light="#DBBA75",
        metallic=0.92,
        rough_min=0.22,
        rough_max=0.32,
        anisotropic=0.40,
        coat_weight=0.16,
        coat_roughness=0.16,
    )


# ---------------------------------------------------------------------------
# 4. 树木与绿化（5 款）
# ---------------------------------------------------------------------------

def _build_bark_core(
    nt: bpy.types.NodeTree,
    obj: bpy.types.NodeSocket,
) -> tuple[bpy.types.NodeSocket, bpy.types.NodeSocket]:
    """构建华南老行道树纵裂深褐树皮（返回 color_out, furrow_height_out）。"""
    m_bark = nt.nodes.new("ShaderNodeMapping")
    m_bark.inputs["Scale"].default_value = (3.4, 3.4, 0.55)
    nt.links.new(obj, m_bark.inputs["Vector"])

    n_ridge = _noise(nt, m_bark.outputs["Vector"], scale=3.2, detail=8.0, roughness=0.74, distortion=0.35)
    vor_crack = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_crack.feature = "DISTANCE_TO_EDGE"
    vor_crack.inputs["Scale"].default_value = 4.6
    vor_crack.inputs["Randomness"].default_value = 0.85
    nt.links.new(m_bark.outputs["Vector"], vor_crack.inputs["Vector"])

    n_moss = _noise(nt, obj, scale=1.6, detail=5.0, roughness=0.68)

    crack_h = _map_range(nt, 0.0, 0.24, 0.0, 1.0, vor_crack.outputs["Distance"])
    furrow_h = _combine_height(nt, _get_out(n_ridge, "Factor", "Fac"), 0.56, crack_h, 0.44)

    bark_base = _ramp(
        nt,
        furrow_h,
        [
            (0.18, srgb_to_linear("#25201B")),  # 深裂沟暗影
            (0.50, srgb_to_linear("#3D352E")),  # 深灰褐老树皮
            (0.84, srgb_to_linear("#554B41")),  # 树皮棱脊风化灰褐
        ],
    )
    # 华南树皮轻微苔藓/灰绿地衣斑
    moss_mask = _map_range(nt, 0.60, 0.80, 0.0, 0.32, _get_out(n_moss, "Factor", "Fac"))
    _, mf, ma, mb, bark_col = _mix_rgba(nt, blend_type="MIX")
    nt.links.new(moss_mask, mf)
    nt.links.new(bark_base, ma)
    mb.default_value = srgb_to_linear("#484E3B")
    return bark_col, furrow_h


def _build_bark_whitewashed() -> bpy.types.Material:
    """华农刷白树干（Object.Z 驱动：Z<1.15m 灰白石灰涂白，1.15–1.30m 参差刷漆过渡，Z>1.30m 粗糙纵裂老树皮）。"""
    mat, nt, bsdf = _new_mat("ZE_BarkWhitewashed")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    obj = tc.outputs["Object"]

    bark_col, furrow_h = _build_bark_core(nt, obj)

    # Object.Z + 多尺度噪点扰动模拟人工刷漆参差不齐边缘（调用方保证树原点在树底 z_local=0）
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(obj, sep.inputs["Vector"])

    n_edge_macro = _noise(nt, obj, scale=3.8, detail=5.0, roughness=0.65)
    n_edge_fine = _noise(nt, obj, scale=18.0, detail=6.0, roughness=0.72)

    jitter_m = _map_range(nt, 0.0, 1.0, -0.075, 0.075, _get_out(n_edge_macro, "Factor", "Fac"), clamp=False)
    jitter_f = _map_range(nt, 0.0, 1.0, -0.025, 0.025, _get_out(n_edge_fine, "Factor", "Fac"), clamp=False)

    z_p1 = nt.nodes.new("ShaderNodeMath")
    z_p1.operation = "ADD"
    nt.links.new(sep.outputs["Z"], z_p1.inputs[0])
    nt.links.new(jitter_m, z_p1.inputs[1])

    z_perturbed = nt.nodes.new("ShaderNodeMath")
    z_perturbed.operation = "ADD"
    nt.links.new(z_p1.outputs[0], z_perturbed.inputs[0])
    nt.links.new(jitter_f, z_perturbed.inputs[1])

    # Z < 1.15 m -> 0.0 (涂白区)；1.15–1.30 m -> 自然过渡；Z > 1.30 m -> 1.0 (原树皮)
    z_norm = _map_range(nt, 1.15, 1.30, 0.0, 1.0, z_perturbed.outputs[0])
    bark_mask_col = _ramp(
        nt,
        z_norm,
        [
            (0.0, (0.0, 0.0, 0.0, 1.0)),
            (0.45, (0.35, 0.35, 0.35, 1.0)),
            (1.0, (1.0, 1.0, 1.0, 1.0)),
        ],
    )
    sep_m = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(bark_mask_col, sep_m.inputs["Color"])

    # 涂白区石灰粉质感：略压灰并加强树皮深裂沟透灰，消除强光下刚刷纸白漆感
    lime_col = _ramp(
        nt,
        furrow_h,
        [
            (0.22, srgb_to_linear("#6C6961")),  # 树皮深裂沟石灰未全覆盖处
            (0.48, srgb_to_linear("#B8B7AE")),  # 旧化石灰涂白
            (0.86, srgb_to_linear("#CCCAC2")),  # 受光柔和石灰面
        ],
    )
    soil_splash = _map_range(nt, 0.0, 0.18, 0.42, 0.0, sep.outputs["Z"])
    _, sf, sa, sb, lime_grounded = _mix_rgba(nt, blend_type="MIX")
    nt.links.new(soil_splash, sf)
    nt.links.new(lime_col, sa)
    sb.default_value = srgb_to_linear("#6A6154")

    _, bf, ba, bb, final_col = _mix_rgba(nt, blend_type="MIX")
    nt.links.new(sep_m.outputs["Red"], bf)
    nt.links.new(lime_grounded, ba)
    nt.links.new(bark_col, bb)
    nt.links.new(final_col, bsdf.inputs["Base Color"])

    rough_out = _map_range(nt, 0.15, 0.85, 0.96, 0.86, furrow_h)
    nt.links.new(rough_out, bsdf.inputs["Roughness"])
    _set_input(bsdf, "Specular IOR Level", 0.15)

    _add_bump(nt, bsdf, furrow_h, strength=0.58, distance=0.024)
    return mat


def _build_bark_natural() -> bpy.types.Material:
    """高枝与山坡未刷白树木的深褐粗糙树皮。"""
    mat, nt, bsdf = _new_mat("ZE_BarkNatural")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    bark_col, furrow_h = _build_bark_core(nt, tc.outputs["Object"])
    nt.links.new(bark_col, bsdf.inputs["Base Color"])

    rough_out = _map_range(nt, 0.15, 0.85, 0.96, 0.86, furrow_h)
    nt.links.new(rough_out, bsdf.inputs["Roughness"])
    _set_input(bsdf, "Specular IOR Level", 0.15)

    _add_bump(nt, bsdf, furrow_h, strength=0.58, distance=0.024)
    return mat


def _build_foliage(
    name: str,
    hex_shadow: str,
    hex_mid: str,
    hex_warm: str,
    hex_alt: str,
    hex_translucent: str,
    clump_scale: float,
    leaf_scale: float,
    translucent_fac: float,
    rough_min: float,
    rough_max: float,
    bump_strength: float,
) -> bpy.types.Material:
    """华南阔叶行道树与绿篱程序化树叶构建器（零 SSS 防薄面橙红伪影 + Translucent 浅黄绿叶背透光）。"""
    mat, nt, bsdf = _new_mat(name)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    oi = nt.nodes.new("ShaderNodeObjectInfo")
    obj = tc.outputs["Object"]

    n_clump = _noise(nt, obj, scale=clump_scale, detail=5.5, roughness=0.68)
    n_leaf = _noise(nt, obj, scale=leaf_scale, detail=7.0, roughness=0.76)

    # 3D 簇状浓淡变化（拉出树冠明暗层次，绝不平涂）
    fac_3d = _combine_height(nt, _get_out(n_clump, "Factor", "Fac"), 0.62, _get_out(n_leaf, "Factor", "Fac"), 0.38)
    leaf_col_main = _ramp(
        nt,
        fac_3d,
        [
            (0.22, srgb_to_linear(hex_shadow)),
            (0.54, srgb_to_linear(hex_mid)),
            (0.84, srgb_to_linear(hex_warm)),
        ],
    )

    # Object Info Random 驱动每棵树自然深浅/冷暖微变
    rand_fac = _map_range(nt, 0.0, 1.0, 0.0, 0.38, oi.outputs["Random"])
    _, rf, ra, rb, final_col = _mix_rgba(nt, blend_type="MIX")
    nt.links.new(rand_fac, rf)
    nt.links.new(leaf_col_main, ra)
    rb.default_value = srgb_to_linear(hex_alt)
    nt.links.new(final_col, bsdf.inputs["Base Color"])

    rough_out = _map_range(nt, 0.25, 0.78, rough_min, rough_max, _get_out(n_leaf, "Factor", "Fac"))
    nt.links.new(rough_out, bsdf.inputs["Roughness"])
    _set_input(bsdf, "Specular IOR Level", 0.18)
    # 严禁零厚度单面叶卡开启 Random Walk SSS（否则 Cycles 产生橙红边缘伪影）
    _set_input(bsdf, "Subsurface Weight", 0.0)

    h_out = _combine_height(nt, _get_out(n_clump, "Factor", "Fac"), 0.42, _get_out(n_leaf, "Factor", "Fac"), 0.58)
    _add_bump(nt, bsdf, h_out, strength=bump_strength, distance=0.010)

    # 浅黄绿叶背透光：Principled BSDF + ShaderNodeBsdfTranslucent
    out_node = next(n for n in nt.nodes if n.bl_idname == "ShaderNodeOutputMaterial")
    transl = nt.nodes.new("ShaderNodeBsdfTranslucent")
    transl.location = (640, -320)
    _, _, t_a, t_b, transl_col = _mix_rgba(nt, blend_type="MIX", factor=0.48)
    nt.links.new(final_col, t_a)
    t_b.default_value = srgb_to_linear(hex_translucent)
    nt.links.new(transl_col, transl.inputs["Color"])

    mix_sh = nt.nodes.new("ShaderNodeMixShader")
    mix_sh.location = (840, -80)
    mix_sh.inputs["Fac"].default_value = translucent_fac
    nt.links.new(_get_out(bsdf, "BSDF"), mix_sh.inputs[1])
    nt.links.new(_get_out(transl, "BSDF"), mix_sh.inputs[2])
    nt.links.new(_get_out(mix_sh, "Shader"), _get_in(out_node, "Surface"))
    return mat


def _build_foliage_broadleaf_a() -> bpy.types.Material:
    """华南成熟阔叶行道树主叶色（贴近实拍柔和灰橄榄绿，通透自然）。"""
    return _build_foliage(
        name="ZE_FoliageBroadleafA",
        hex_shadow="#445A32",
        hex_mid="#627843",
        hex_warm="#7E9254",
        hex_alt="#50683A",
        hex_translucent="#98B25D",
        clump_scale=1.35,
        leaf_scale=10.5,
        translucent_fac=0.24,
        rough_min=0.62,
        rough_max=0.78,
        bump_strength=0.28,
    )


def _build_foliage_broadleaf_b() -> bpy.types.Material:
    """山坡密林与树冠阴面次叶色（沉稳柔和灰绿，与 A 搭配拉出林荫纵深）。"""
    return _build_foliage(
        name="ZE_FoliageBroadleafB",
        hex_shadow="#354A2A",
        hex_mid="#4B6338",
        hex_warm="#637947",
        hex_alt="#3F5531",
        hex_translucent="#7E9A50",
        clump_scale=1.10,
        leaf_scale=9.5,
        translucent_fac=0.20,
        rough_min=0.62,
        rough_max=0.78,
        bump_strength=0.30,
    )


def _build_foliage_hedge() -> bpy.types.Material:
    """花箱与灌木修剪绿篱（亮润蓬松小叶绿篱质感）。"""
    return _build_foliage(
        name="ZE_FoliageHedge",
        hex_shadow="#35522A",
        hex_mid="#4E7239",
        hex_warm="#6B8E4C",
        hex_alt="#416131",
        hex_translucent="#8EAE58",
        clump_scale=3.8,
        leaf_scale=26.0,
        translucent_fac=0.22,
        rough_min=0.58,
        rough_max=0.74,
        bump_strength=0.36,
    )


# ---------------------------------------------------------------------------
# 严格 41 键注册表与对外接口
# ---------------------------------------------------------------------------

_BUILDERS: dict[str, tuple[str, Callable[[], bpy.types.Material]]] = {
    # 1. 硬景与铺装（11）
    "rubble_stone_wall": ("ZE_RubbleStoneWall", _build_rubble_stone_wall),
    "stone_coping": ("ZE_StoneCoping", _build_stone_coping),
    "red_brick_wall": ("ZE_RedBrickWall", _build_red_brick_wall),
    "red_paver_sidewalk": ("ZE_RedPaverSidewalk", _build_red_paver_sidewalk),
    "pink_paver_apron": ("ZE_PinkPaverApron", _build_pink_paver_apron),
    "tactile_paving": ("ZE_TactilePaving", _build_tactile_paving),
    "concrete_kerb": ("ZE_ConcreteKerb", _build_concrete_kerb),
    "concrete_stairs": ("ZE_ConcreteStairs", _build_concrete_stairs),
    "cast_iron_grate": ("ZE_CastIronGrate", _build_cast_iron_grate),
    "soil_bed": ("ZE_SoilBed", _build_soil_bed),
    "grass_terrace": ("ZE_GrassTerrace", _build_grass_terrace),
    # 2. 护栏、龙门架与市政家具（13）
    "fence_dark_green": ("ZE_FenceDarkGreen", _build_fence_dark_green),
    "fence_white_arch": ("ZE_FenceWhiteArch", _build_fence_white_arch),
    "rubber_base_black": ("ZE_RubberBaseBlack", _build_rubber_base_black),
    "stainless_steel": ("ZE_StainlessSteel", _build_stainless_steel),
    "gantry_white_steel": ("ZE_GantryWhiteSteel", _build_gantry_white_steel),
    "lamp_housing_silver": ("ZE_LampHousingSilver", _build_lamp_housing_silver),
    "lamp_lens": ("ZE_LampLens", _build_lamp_lens),
    "control_box_grey": ("ZE_ControlBoxGrey", _build_control_box_grey),
    "wood_planter_red": ("ZE_WoodPlanterRed", _build_wood_planter_red),
    "reflective_red_white": ("ZE_ReflectiveRedWhite", _build_reflective_red_white),
    "reflective_yellow_green": ("ZE_ReflectiveYellowGreen", _build_reflective_yellow_green),
    "hydrant_red": ("ZE_HydrantRed", _build_hydrant_red),
    "postbox_green": ("ZE_PostboxGreen", _build_postbox_green),
    # 3. 路面标线与交通标识（12）
    "paint_yellow_road": ("ZE_PaintYellowRoad", _build_paint_yellow_road),
    "paint_white_road": ("ZE_PaintWhiteRoad", _build_paint_white_road),
    "speed_bump_grey": ("ZE_SpeedBumpGrey", _build_speed_bump_grey),
    "sign_blue": ("ZE_SignBlue", _build_sign_blue),
    "sign_yellow": ("ZE_SignYellow", _build_sign_yellow),
    "sign_white": ("ZE_SignWhite", _build_sign_white),
    "sign_red": ("ZE_SignRed", _build_sign_red),
    "sign_green": ("ZE_SignGreen", _build_sign_green),
    "sign_back_grey": ("ZE_SignBackGrey", _build_sign_back_grey),
    "led_bezel_black": ("ZE_LedBezelBlack", _build_led_bezel_black),
    "led_green_glow": ("ZE_LedGreenGlow", _build_led_green_glow),
    "gold_sign_zhiyuan": ("ZE_GoldSignZhiyuan", _build_gold_sign_zhiyuan),
    # 4. 树木与绿化（5）
    "bark_whitewashed": ("ZE_BarkWhitewashed", _build_bark_whitewashed),
    "bark_natural": ("ZE_BarkNatural", _build_bark_natural),
    "foliage_broadleaf_a": ("ZE_FoliageBroadleafA", _build_foliage_broadleaf_a),
    "foliage_broadleaf_b": ("ZE_FoliageBroadleafB", _build_foliage_broadleaf_b),
    "foliage_hedge": ("ZE_FoliageHedge", _build_foliage_hedge),
}

MATERIAL_NAMES: dict[str, str] = {k: name for k, (name, _) in _BUILDERS.items()}


def _is_valid_mat(mat: bpy.types.Material | None, expected_name: str) -> bool:
    if mat is None:
        return False
    try:
        return (
            mat.name == expected_name
            and bpy.data.materials.get(expected_name) is mat
            and mat.node_tree is not None
            and len(mat.node_tree.nodes) >= 2
        )
    except ReferenceError:
        return False


def build_materials() -> dict[str, bpy.types.Material]:
    """构建（或按同名原地重建）紫荆桥东引道全部 41 款程序化 PBR 材质。"""
    return {key: fn() for key, (_, fn) in _BUILDERS.items()}


def get_materials(
    cache: dict[str, bpy.types.Material] | None = None,
) -> dict[str, bpy.types.Material]:
    """幂等获取或复用全部 41 款 `ZE_*` 材质，避免重复创建 `.001` 副本。"""
    out = cache if cache is not None else {}
    for key, (mat_name, fn) in _BUILDERS.items():
        cached = out.get(key)
        if _is_valid_mat(cached, mat_name):
            continue
        existing = bpy.data.materials.get(mat_name)
        if _is_valid_mat(existing, mat_name):
            out[key] = existing
        else:
            out[key] = fn()
    return out
