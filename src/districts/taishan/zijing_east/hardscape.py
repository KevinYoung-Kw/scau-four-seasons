# SPDX-License-Identifier: GPL-3.0-only
"""泰山 · 紫荆桥东引道两侧构筑、红砖人行道与山地高低落差（X=558..784 m）。

严格依据 `config.py` 内嵌实测剖面与现场实拍关键帧（pair_005/015/025/035/040/045）构建：
1. 双侧混凝土立缘石（支路口断开 + 斜角降坡收口 + 排水口凹槽）、暗红/浅粉红砖人行道、
   盲道、铸铁雨水箅、树池石边框与深褐土床、芷园不锈钢护栏与南立面金色立体字「芷园」；
2. 南侧连续收分毛石挡土墙、6 点倒角压顶、泄水孔、山坡回填草裙与东实前低矮花坛石坎；
3. 桥前南侧嵌入式 15 级混凝土上坡台阶与双侧拉丝不锈钢弯头斜扶手；
4. 北侧运动场顺坡递减毛石台基（X=684 高差 1.40 m -> X=618 归零）、高台草地回填层、
   华农红砖矮墙 + 方柱（双层石柱帽）+ 深绿竖条金属栅栏与支路口转角翼墙；
5. 桥前北侧旧化混凝土坎 + 深绿竖条金属护栏，顺坡直通紫荆桥东桥头（X=558.5 m）。

仅暴露 `build_hardscape(col, mats) -> list[bpy.types.Object]`，绝不侵入车行道或东泳池挡墙。
"""
from __future__ import annotations

import math
from typing import Callable, Sequence

import bpy
from mathutils import Vector

try:
    from . import config as C
    from . import geom as G
except ImportError:
    import config as C  # type: ignore[no-redef]
    import geom as G  # type: ignore[no-redef]

NumberFn = Callable[[float], float]


# ---------------------------------------------------------------------------
# 1. 区间与采样辅助
# ---------------------------------------------------------------------------

def _sample_xs(
    x0: float,
    x1: float,
    step: float = 1.0,
    extra: Sequence[float] = (),
) -> list[float]:
    """生成严格升序的 X 采样序列，强制包含端点与全部 2 m 道路剖面节点。"""
    xa, xb = float(x0), float(x1)
    if xb <= xa + 1e-5:
        return []
    pts: set[float] = {xa, xb}
    # 包含全部 ROAD_PROFILE_2M 偶数节点以消除插值弦高误差
    k_start = math.ceil(xa / 2.0) * 2
    k_end = math.floor(xb / 2.0) * 2
    for k in range(k_start, k_end + 1, 2):
        pts.add(float(k))
    n_steps = max(1, int(math.ceil((xb - xa) / max(step, 0.25))))
    for i in range(1, n_steps):
        pts.add(xa + (xb - xa) * i / n_steps)
    for e in extra:
        ef = float(e)
        if xa + 1e-4 < ef < xb - 1e-4:
            pts.add(ef)
    out = sorted(pts)
    clean = [out[0]]
    for x in out[1:]:
        if x - clean[-1] > 1e-4:
            clean.append(x)
    return clean if len(clean) >= 2 else []


def _subtract_intervals(
    base: Sequence[tuple[float, float]],
    holes: Sequence[tuple[float, float]],
    min_len: float = 0.05,
) -> list[tuple[float, float]]:
    """从区间列表 base 中干净扣除 holes，返回不重叠有效区间。"""
    segs = [(float(a), float(b)) for a, b in base if b - a > min_len]
    for ha, hb in holes:
        nxt: list[tuple[float, float]] = []
        for sa, sb in segs:
            if hb <= sa + 1e-5 or ha >= sb - 1e-5:
                nxt.append((sa, sb))
            else:
                if ha - sa > min_len:
                    nxt.append((sa, ha))
                if sb - hb > min_len:
                    nxt.append((hb, sb))
        segs = nxt
    return segs


def _south_sw_z(x: float) -> float:
    return C.road_z(x, C.kerb_south_y(x)) + C.KERB_HEIGHT


def _north_sw_z(x: float) -> float:
    return C.road_z(x, C.kerb_north_y(x)) + C.KERB_HEIGHT


def _north_eastpool_sw_outer_y(x: float) -> float:
    """X∈[686, 737] 北侧红砖人行道外沿：严格限制在 Y<=-471.25 避让 eastpool 南挡墙。"""
    return min(C.kerb_north_y(x) + 2.65, -471.25)


def _in_any(x: float, ranges: Sequence[tuple[float, float]], pad: float = 0.0) -> bool:
    return any(a - pad <= x <= b + pad for a, b in ranges)


# ---------------------------------------------------------------------------
# 2. 专用 BMesh 构筑原语（收分挡墙、倒角压顶、闭合回填草裙、构件小品）
# ---------------------------------------------------------------------------

def _add_battered_wall(
    mb: G.MeshBuilder,
    xs: Sequence[float],
    y_south_bot_fn: NumberFn,
    y_north_bot_fn: NumberFn,
    y_south_top_fn: NumberFn,
    y_north_top_fn: NumberFn,
    z_bot_fn: NumberFn,
    z_top_fn: NumberFn,
    uv_scale: float = 1.0,
) -> None:
    """沿 xs 生成南北面独立控制的闭合收分挡墙（带米制立面 UV 与两端封口）。"""
    if len(xs) < 2:
        return
    rings = []
    meta = []
    for x in xs:
        xf = float(x)
        ysb = float(y_south_bot_fn(xf))
        ynb = float(y_north_bot_fn(xf))
        yst = float(y_south_top_fn(xf))
        ynt = float(y_north_top_fn(xf))
        zb = float(z_bot_fn(xf))
        zt = max(zb + 0.02, float(z_top_fn(xf)))
        p0 = Vector((xf, ysb, zb))
        p1 = Vector((xf, ynb, zb))
        p2 = Vector((xf, ynt, zt))
        p3 = Vector((xf, yst, zt))
        rings.append([mb.bm.verts.new(p) for p in (p0, p1, p2, p3)])
        meta.append((xf, zb, zt, max(ynb - ysb, 0.01)))

    created = []
    for i in range(len(rings) - 1):
        a0, a1, a2, a3 = rings[i]
        b0, b1, b2, b3 = rings[i + 1]
        xa, zba, zta, _ = meta[i]
        xb, zbb, ztb, _ = meta[i + 1]
        u0, u1 = xa * uv_scale, xb * uv_scale

        # 南侧立面 (-Y)
        f = mb._safe_face((a0, b0, b3, a3), created)
        if f:
            for loop, uv in zip(f.loops, ((u0, zba * uv_scale), (u1, zbb * uv_scale), (u1, ztb * uv_scale), (u0, zta * uv_scale))):
                loop[mb.uv_layer].uv = uv
        # 北侧立面 (+Y)
        f = mb._safe_face((b1, a1, a2, b2), created)
        if f:
            for loop, uv in zip(f.loops, ((u1, zbb * uv_scale), (u0, zba * uv_scale), (u0, zta * uv_scale), (u1, ztb * uv_scale))):
                loop[mb.uv_layer].uv = uv
        # 顶面 (+Z)
        f = mb._safe_face((a3, b3, b2, a2), created)
        if f:
            for loop in f.loops:
                co = loop.vert.co
                loop[mb.uv_layer].uv = (co.x * uv_scale, co.y * uv_scale)
        # 底面 (-Z)
        f = mb._safe_face((b0, a0, a1, b1), created)
        if f:
            for loop in f.loops:
                co = loop.vert.co
                loop[mb.uv_layer].uv = (co.x * uv_scale, co.y * uv_scale)

    # 西/东端封口
    a0, a1, a2, a3 = rings[0]
    f = mb._safe_face((a1, a0, a3, a2), created)
    if f:
        for loop in f.loops:
            co = loop.vert.co
            loop[mb.uv_layer].uv = (co.y * uv_scale, co.z * uv_scale)
    b0, b1, b2, b3 = rings[-1]
    f = mb._safe_face((b0, b1, b2, b3), created)
    if f:
        for loop in f.loops:
            co = loop.vert.co
            loop[mb.uv_layer].uv = (co.y * uv_scale, co.z * uv_scale)

    if created:
        import bmesh
        bmesh.ops.recalc_face_normals(mb.bm, faces=created)
        mb._closed_faces.extend(created)


def _add_chamfered_coping(
    mb: G.MeshBuilder,
    xs: Sequence[float],
    y_south_fn: NumberFn,
    y_north_fn: NumberFn,
    z_bot_fn: NumberFn,
    z_top_fn: NumberFn,
    chamfer: float = 0.016,
    uv_scale: float = 1.0,
) -> None:
    """沿 xs 生成 6 点顶棱倒角压顶石条，强化 Cycles 晴天边缘高光。"""
    if len(xs) < 2:
        return
    rings = []
    for x in xs:
        xf = float(x)
        ys = float(y_south_fn(xf))
        yn = float(y_north_fn(xf))
        zb = float(z_bot_fn(xf))
        zt = max(zb + 0.03, float(z_top_fn(xf)))
        ch = min(chamfer, 0.35 * (zt - zb), 0.20 * max(yn - ys, 0.05))
        pts = (
            (xf, ys, zb),
            (xf, yn, zb),
            (xf, yn, zt - ch),
            (xf, yn - ch, zt),
            (xf, ys + ch, zt),
            (xf, ys, zt - ch),
        )
        rings.append([mb.bm.verts.new(p) for p in pts])

    n_p = 6
    created = []
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for k in range(n_p):
            kn = (k + 1) % n_p
            f = mb._safe_face((r0[k], r1[k], r1[kn], r0[kn]), created)
            if f:
                for loop in f.loops:
                    co = loop.vert.co
                    if abs(f.normal.z) >= 0.7:
                        loop[mb.uv_layer].uv = (co.x * uv_scale, co.y * uv_scale)
                    else:
                        loop[mb.uv_layer].uv = (co.x * uv_scale, co.z * uv_scale)

    f0 = mb._safe_face(list(reversed(rings[0])), created)
    if f0:
        for loop in f0.loops:
            co = loop.vert.co
            loop[mb.uv_layer].uv = (co.y * uv_scale, co.z * uv_scale)
    f1 = mb._safe_face(rings[-1], created)
    if f1:
        for loop in f1.loops:
            co = loop.vert.co
            loop[mb.uv_layer].uv = (co.y * uv_scale, co.z * uv_scale)

    if created:
        import bmesh
        bmesh.ops.recalc_face_normals(mb.bm, faces=created)
        mb._closed_faces.extend(created)


def _add_closed_surface_strip(
    mb: G.MeshBuilder,
    xs: Sequence[float],
    y_rows_fn: Callable[[float], list[float]],
    z_rows_fn: Callable[[float, list[float]], list[float]],
    skirt_depth: float = 1.25,
    uv_scale: float = 0.35,
) -> None:
    """生成带四周下插裙面的闭合草坪回填垫层，杜绝任何视角露出缝洞或背面。"""
    if len(xs) < 2:
        return
    top_grid: list[list] = []
    bot_min_z = 1e9
    coords_grid: list[list[tuple[float, float, float]]] = []
    for x in xs:
        xf = float(x)
        ys = y_rows_fn(xf)
        zs = z_rows_fn(xf, ys)
        row_v = []
        row_c = []
        for y, z in zip(ys, zs):
            bot_min_z = min(bot_min_z, z)
            row_v.append(mb.bm.verts.new((xf, y, z)))
            row_c.append((xf, y, z))
        top_grid.append(row_v)
        coords_grid.append(row_c)

    nx = len(top_grid)
    ny = len(top_grid[0])
    if ny < 2:
        return
    up = Vector((0.0, 0.0, 1.0))

    # 顶部朝 +Z 曲面
    for i in range(nx - 1):
        for j in range(ny - 1):
            v00 = top_grid[i][j]
            v10 = top_grid[i + 1][j]
            v11 = top_grid[i + 1][j + 1]
            v01 = top_grid[i][j + 1]
            f = mb._safe_face((v00, v10, v11, v01), desired_normal=up)
            if f:
                for loop in f.loops:
                    co = loop.vert.co
                    loop[mb.uv_layer].uv = (co.x * uv_scale, co.y * uv_scale)

    # 下插垂直裙面：前边 j=0、后边 j=ny-1、西端 i=0、东端 i=nx-1
    def _make_skirt(edge_verts, edge_coords, out_vec: Vector) -> None:
        bot_verts = [mb.bm.verts.new((cx, cy, cz - skirt_depth)) for cx, cy, cz in edge_coords]
        for k in range(len(edge_verts) - 1):
            f = mb._safe_face(
                (edge_verts[k], edge_verts[k + 1], bot_verts[k + 1], bot_verts[k]),
                desired_normal=out_vec,
            )
            if f:
                for loop in f.loops:
                    co = loop.vert.co
                    if abs(out_vec.x) > abs(out_vec.y):
                        loop[mb.uv_layer].uv = (co.y * uv_scale, co.z * uv_scale)
                    else:
                        loop[mb.uv_layer].uv = (co.x * uv_scale, co.z * uv_scale)

    y_dir_0 = -1.0 if coords_grid[0][0][1] < coords_grid[0][-1][1] else 1.0
    _make_skirt([r[0] for r in top_grid], [r[0] for r in coords_grid], Vector((0.0, y_dir_0, 0.0)))
    _make_skirt([r[-1] for r in top_grid], [r[-1] for r in coords_grid], Vector((0.0, -y_dir_0, 0.0)))
    _make_skirt(top_grid[0], coords_grid[0], Vector((-1.0, 0.0, 0.0)))
    _make_skirt(top_grid[-1], coords_grid[-1], Vector((1.0, 0.0, 0.0)))


def _add_weep_hole(
    mb_pipe: G.MeshBuilder,
    mb_core: G.MeshBuilder,
    x: float,
    y_face: float,
    z: float,
    out_dir_y: float,
) -> None:
    """在挡土墙/毛石台基立面嵌设暗灰排水泄水孔管与深色内芯。"""
    s = 1.0 if out_dir_y >= 0.0 else -1.0
    p_in = (x, y_face - s * 0.08, z)
    p_out = (x, y_face + s * 0.045, z - 0.008)
    mb_pipe.add_cylinder(p_in, p_out, 0.042, 0.042, segs=10, cap_ends=True)
    # 深黑内芯略微外露 2 mm 以模拟空腔暗影
    mb_core.add_cylinder(
        (x, y_face + s * 0.008, z - 0.002),
        (x, y_face + s * 0.048, z - 0.009),
        0.029,
        0.029,
        segs=10,
        cap_ends=True,
    )


def _add_grate_unit(
    mb_grate: G.MeshBuilder,
    mb_pit: G.MeshBuilder,
    x_c: float,
    side: str,
) -> None:
    """在路缘缺口内嵌设贴合路面边沟的铸铁雨水箅（严格不侵入车行道 ±0.02 m）。"""
    length_x = 0.74
    hx = 0.5 * length_x
    if side == "south":
        ks_edge = min(C.kerb_south_y(x_c - hx), C.kerb_south_y(x_c), C.kerb_south_y(x_c + hx))
        y0, y1 = ks_edge - 0.195, ks_edge - 0.002
        z_road = C.road_z(x_c, C.kerb_south_y(x_c))
        z_sw = z_road + C.KERB_HEIGHT
        y_back = y0 - 0.01
    else:
        kn_edge = max(C.kerb_north_y(x_c - hx), C.kerb_north_y(x_c), C.kerb_north_y(x_c + hx))
        y0, y1 = kn_edge + 0.002, kn_edge + 0.195
        z_road = C.road_z(x_c, C.kerb_north_y(x_c))
        z_sw = z_road + C.KERB_HEIGHT
        y_back = y1 + 0.01

    yc = 0.5 * (y0 + y1)
    wy = y1 - y0
    z_top = z_road + 0.022
    pitch = -math.atan(C.road_slope_x(x_c))

    # 浅平集水底板与后壁封口（顶面贴近箅底，消除左下暗坑观感）
    mb_pit.add_box((x_c, yc, z_road - 0.014), (length_x - 0.02, wy - 0.01, 0.036), pitch=pitch)
    mb_pit.add_box((x_c, y_back, 0.5 * (z_road + z_sw)), (length_x + 0.02, 0.04, z_sw - z_road), pitch=pitch)

    # 四周铸铁边框
    bar_h = 0.022
    frame_w = 0.030
    mb_grate.add_box((x_c - 0.5 * length_x + 0.5 * frame_w, yc, z_top - 0.5 * bar_h), (frame_w, wy, bar_h), pitch=pitch)
    mb_grate.add_box((x_c + 0.5 * length_x - 0.5 * frame_w, yc, z_top - 0.5 * bar_h), (frame_w, wy, bar_h), pitch=pitch)
    mb_grate.add_box((x_c, y0 + 0.5 * frame_w, z_top - 0.5 * bar_h), (length_x, frame_w, bar_h), pitch=pitch)
    mb_grate.add_box((x_c, y1 - 0.5 * frame_w, z_top - 0.5 * bar_h), (length_x, frame_w, bar_h), pitch=pitch)

    # 11 根密排排水格栅横条（平齐路缘底沟）
    n_bars = 11
    inner_x = length_x - 2.0 * frame_w
    for k in range(1, n_bars + 1):
        bx = x_c - 0.5 * inner_x + inner_x * k / (n_bars + 1)
        bz = (C.road_z(bx, C.kerb_south_y(bx) if side == "south" else C.kerb_north_y(bx)) + 0.022) - 0.5 * bar_h
        mb_grate.add_box((bx, yc, bz), (0.028, wy - frame_w, bar_h), pitch=pitch)


def _add_kerb_return(
    mb_kerb: G.MeshBuilder,
    x_edge: float,
    side: str,
    is_west_edge_of_gap: bool,
) -> None:
    """支路口斜角降坡立缘石收口（绝不侵入车行道 ±0.02 m）。"""
    ramp_len = 1.25
    dx = -1.0 if is_west_edge_of_gap else 1.0
    if side == "south":
        y_base = C.kerb_south_y(x_edge)
        z_fn = _south_sw_z
        y_out_dir = -1.0
    else:
        y_base = C.kerb_north_y(x_edge)
        z_fn = _north_sw_z
        y_out_dir = 1.0

    # 1.25 m 主路方向降坡段（从 +0.14 m 平滑降至 +0.025 m）
    x_a = x_edge + dx * ramp_len
    x0, x1 = (x_a, x_edge) if x_a < x_edge else (x_edge, x_a)
    xs = _sample_xs(x0, x1, step=0.35)

    def _zt(x: float) -> float:
        t = abs(x - x_edge) / ramp_len
        return z_fn(x) - C.KERB_HEIGHT + 0.025 + (C.KERB_HEIGHT - 0.025) * t

    def _zb(x: float) -> float:
        return z_fn(x) - C.KERB_HEIGHT - 0.35

    y_mid = (lambda x: C.kerb_south_y(x) - 0.082) if side == "south" else (lambda x: C.kerb_north_y(x) + 0.082)
    mb_kerb.add_sloped_wall(xs, y_mid, 0.16, _zb, _zt, embed=0.0)

    # 向支路外侧转折 2.10 m 的降坡翼缘（严格在 y<=ks-0.002 或 y>=kn+0.002）
    z_corner = z_fn(x_edge) - C.KERB_HEIGHT
    wing_x = x_edge + dx * 0.082
    wing_len = 2.00
    mb_kerb.add_box(
        (wing_x, y_base + y_out_dir * (0.16 + 0.5 * wing_len), z_corner - 0.16 + 0.025 * 0.5),
        (0.16, wing_len, 0.365),
    )


def _add_tree_pit(
    mb_kerb: G.MeshBuilder,
    mb_soil: G.MeshBuilder,
    x_c: float,
    y_c: float,
    sx: float,
    sy: float,
    z_fn: NumberFn,
) -> None:
    """在人行道树位处建 4 边混凝土树池边框与微隆深褐土床。"""
    z_sw = float(z_fn(x_c))
    pitch = -math.atan(C.road_slope_x(x_c))
    bw = 0.085
    bh = 0.11
    z_top = z_sw + 0.030
    z_mid = z_top - 0.5 * bh

    mb_kerb.add_box((x_c, y_c - 0.5 * sy + 0.5 * bw, z_mid), (sx, bw, bh), pitch=pitch)
    mb_kerb.add_box((x_c, y_c + 0.5 * sy - 0.5 * bw, z_mid), (sx, bw, bh), pitch=pitch)
    mb_kerb.add_box((x_c - 0.5 * sx + 0.5 * bw, y_c, z_mid), (bw, sy - 2.0 * bw, bh), pitch=pitch)
    mb_kerb.add_box((x_c + 0.5 * sx - 0.5 * bw, y_c, z_mid), (bw, sy - 2.0 * bw, bh), pitch=pitch)

    # 土床微高于人行道防穿模且略带中心微隆
    ix, iy = sx - 2.0 * bw + 0.01, sy - 2.0 * bw + 0.01
    mb_soil.add_box((x_c, y_c, z_sw + 0.008 - 0.03), (ix, iy, 0.06), pitch=pitch)
    mb_soil.add_box((x_c, y_c, z_sw + 0.018), (0.65 * ix, 0.65 * iy, 0.016), pitch=pitch)


def _build_sidewalk_kerbs_and_zhiyuan(
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
) -> list[bpy.types.Object]:
    objs: list[bpy.types.Object] = []
    mb_kerb_s = G.MeshBuilder("ZE_Kerb_South", mats["concrete_kerb"])
    mb_kerb_n = G.MeshBuilder("ZE_Kerb_North", mats["concrete_kerb"])
    mb_kerb_ret = G.MeshBuilder("ZE_Kerb_Returns", mats["concrete_kerb"])
    mb_sw_s = G.MeshBuilder("ZE_Sidewalk_South", mats["red_paver_sidewalk"])
    mb_sw_n_red = G.MeshBuilder("ZE_Sidewalk_North_Red", mats["red_paver_sidewalk"])
    mb_sw_n_pink = G.MeshBuilder("ZE_Sidewalk_North_Pink", mats["pink_paver_apron"])
    mb_tactile = G.MeshBuilder("ZE_Sidewalk_Tactile", mats["tactile_paving"])
    mb_zy_rail = G.MeshBuilder("ZE_Guardrail_Zhiyuan", mats["stainless_steel"])
    mb_zy_gold = G.MeshBuilder("ZE_Sign_Zhiyuan_Gold", mats["gold_sign_zhiyuan"])
    mb_zy_mounts = G.MeshBuilder("ZE_Sign_Zhiyuan_Mounts", mats["stainless_steel"])
    mb_grate = G.MeshBuilder("ZE_Drain_Grates", mats["cast_iron_grate"])
    mb_pit = G.MeshBuilder("ZE_Drain_Pits", mats["rubber_base_black"])
    mb_tp_kerb = G.MeshBuilder("ZE_TreePit_Kerbs", mats["concrete_kerb"])
    mb_tp_soil = G.MeshBuilder("ZE_TreePit_Soil", mats["soil_bed"])

    south_drains = [566.0, 581.0, 596.0, 611.0, 629.0, 644.0, 659.0, 674.0, 689.0, 704.0, 719.0, 734.0, 749.0, 764.0, 779.0]
    north_drains = [566.0, 581.0, 596.0, 611.0, 629.0, 644.0, 659.0, 689.0, 704.0, 719.0, 732.0, 748.5, 759.0, 774.0]
    grate_half = 0.37

    # 南侧立缘石（断开于 SOUTH_SIDE_ROAD_X，并预留雨水口槽口）
    s_main_segs = _subtract_intervals([(558.0, 784.0)], [C.SOUTH_SIDE_ROAD_X])
    s_ramp_holes = [
        (C.SOUTH_SIDE_ROAD_X[0] - 1.25, C.SOUTH_SIDE_ROAD_X[0]),
        (C.SOUTH_SIDE_ROAD_X[1], C.SOUTH_SIDE_ROAD_X[1] + 1.25),
    ]
    s_drain_holes = [(dx - grate_half, dx + grate_half) for dx in south_drains if not _in_any(dx, [C.SOUTH_SIDE_ROAD_X], 1.6)]
    for sa, sb in _subtract_intervals(s_main_segs, s_ramp_holes + s_drain_holes):
        xs = _sample_xs(sa, sb, step=1.0)
        mb_kerb_s.add_sloped_wall(
            xs,
            lambda x: C.kerb_south_y(x) - 0.082,
            0.16,
            lambda x: C.road_z(x, C.kerb_south_y(x)) - 0.35,
            _south_sw_z,
            embed=0.0,
        )
    _add_kerb_return(mb_kerb_ret, C.SOUTH_SIDE_ROAD_X[0], "south", True)
    _add_kerb_return(mb_kerb_ret, C.SOUTH_SIDE_ROAD_X[1], "south", False)

    # 北侧立缘石（断开于 NORTH_SIDE_ROAD_X 与 EASTPOOL_ALLEY_X，预留雨水口槽口）
    n_gaps = [C.NORTH_SIDE_ROAD_X, C.EASTPOOL_ALLEY_X]
    n_main_segs = _subtract_intervals([(558.0, 784.0)], n_gaps)
    n_ramp_holes = []
    for ga, gb in n_gaps:
        n_ramp_holes.append((ga - 1.25, ga))
        n_ramp_holes.append((gb, gb + 1.25))
    n_drain_holes = [(dx - grate_half, dx + grate_half) for dx in north_drains if not _in_any(dx, n_gaps, 1.6)]
    for sa, sb in _subtract_intervals(n_main_segs, n_ramp_holes + n_drain_holes):
        xs = _sample_xs(sa, sb, step=1.0)
        mb_kerb_n.add_sloped_wall(
            xs,
            lambda x: C.kerb_north_y(x) + 0.082,
            0.16,
            lambda x: C.road_z(x, C.kerb_north_y(x)) - 0.35,
            _north_sw_z,
            embed=0.0,
        )
    for ga, gb in n_gaps:
        _add_kerb_return(mb_kerb_ret, ga, "north", True)
        _add_kerb_return(mb_kerb_ret, gb, "north", False)

    # 铸铁雨水箅（每 ~15 m 嵌入缘石缺口，绝不凸起也不侵入车行道 ±0.02 m）
    for dx in south_drains:
        if not _in_any(dx, [C.SOUTH_SIDE_ROAD_X], 1.6):
            _add_grate_unit(mb_grate, mb_pit, dx, "south")
    for dx in north_drains:
        if not _in_any(dx, n_gaps, 1.6):
            _add_grate_unit(mb_grate, mb_pit, dx, "north")

    # 南侧暗红花纹砖人行道（外沿微插入毛石墙脚消除缝隙）
    for sa, sb in s_main_segs:
        xs = _sample_xs(sa, sb, step=1.0)
        mb_sw_s.add_ribbon(
            xs,
            lambda x: C.kerb_south_y(x) - 2.16,
            lambda x: C.kerb_south_y(x) - 0.16,
            lambda x, y: _south_sw_z(x) - 0.002,
            thickness=0.26,
        )

    # 北侧暗红花纹砖人行道（分段避让支路口与粉红过渡带，X∈[686,737] 严守 Y<=-471.25）
    north_sw_specs: list[tuple[float, float, NumberFn, NumberFn]] = [
        (558.0, 613.5, lambda x: C.kerb_north_y(x) + 0.16, lambda x: C.BRICK_WALL_Y + 0.06),
        (613.5, 673.0, lambda x: C.kerb_north_y(x) + 0.16, lambda x: C.BRICK_WALL_Y + 0.06),
        (681.5, 686.0, lambda x: C.kerb_north_y(x) + 0.16, lambda x: C.BRICK_WALL_Y + 0.06),
        (686.0, 737.0, lambda x: C.kerb_north_y(x) + 0.16, _north_eastpool_sw_outer_y),
        (745.0, 748.5, lambda x: C.kerb_north_y(x) + 0.16, lambda x: C.kerb_north_y(x) + 2.68),
        (757.5, 784.0, lambda x: C.kerb_north_y(x) + 0.16, lambda x: C.kerb_north_y(x) + 2.68),
    ]
    for sa, sb, y0_fn, y1_fn in north_sw_specs:
        xs = _sample_xs(sa, sb, step=1.0)
        mb_sw_n_red.add_ribbon(
            xs,
            y0_fn,
            y1_fn,
            lambda x, y: _north_sw_z(x) - 0.002,
            thickness=0.26,
        )

    # 芷园斑马线旁浅粉红过渡铺装带（X=748.5..757.5 m，对齐 cw_zhiyuan_west 750.5..755.5）
    xs_pink = _sample_xs(748.5, 757.5, step=0.5)
    mb_sw_n_pink.add_ribbon(
        xs_pink,
        lambda x: C.kerb_north_y(x) + 0.16,
        lambda x: C.kerb_north_y(x) + 2.68,
        lambda x, y: _north_sw_z(x) - 0.001,
        thickness=0.26,
    )

    # 芷园段浅米黄盲道带（宽 0.35 m，避开靠路缘树池与内沿不锈钢护栏）
    xs_tac = _sample_xs(745.8, 783.2, step=0.8)
    mb_tactile.add_ribbon(
        xs_tac,
        lambda x: C.kerb_north_y(x) + 1.505,
        lambda x: C.kerb_north_y(x) + 1.855,
        lambda x, y: _north_sw_z(x) + 0.008,
        thickness=0.018,
    )

    # 芷园人行道内沿拉丝不锈钢护栏（高 1.05 m，X=745.2..783.4，对标 pair_005.jpg 右侧）
    rx0, rx1 = 745.2, 783.4
    n_rbays = max(1, round((rx1 - rx0) / 2.0))
    for i in range(n_rbays + 1):
        px = rx0 + (rx1 - rx0) * i / n_rbays
        py = C.kerb_north_y(px) + 2.58
        pz = _north_sw_z(px)
        mb_zy_rail.add_box((px, py, pz + 0.008), (0.11, 0.11, 0.016))
        mb_zy_rail.add_cylinder((px, py, pz), (px, py, pz + 1.06), 0.026, 0.026, segs=10)
        if i < n_rbays:
            qx = rx0 + (rx1 - rx0) * (i + 1) / n_rbays
            qy = C.kerb_north_y(qx) + 2.58
            qz = _north_sw_z(qx)
            # 上/中上/下三道圆管横栏
            mb_zy_rail.add_cylinder((px, py, pz + 1.04), (qx, qy, qz + 1.04), 0.024, 0.024, segs=10)
            mb_zy_rail.add_cylinder((px, py, pz + 0.88), (qx, qy, qz + 0.88), 0.018, 0.018, segs=8)
            mb_zy_rail.add_cylinder((px, py, pz + 0.14), (qx, qy, qz + 0.14), 0.016, 0.016, segs=8)
            # 密排竖杆（间距 ~0.13 m）
            bay_len = qx - px
            n_bal = max(1, int(round(bay_len / 0.13)) - 1)
            for k in range(1, n_bal + 1):
                t = k / (n_bal + 1)
                bx = px + t * (qx - px)
                by = py + t * (qy - py)
                bz = _north_sw_z(bx)
                mb_zy_rail.add_cylinder((bx, by, bz + 0.14), (bx, by, bz + 0.88), 0.010, 0.010, segs=6)

    # 芷园南立面西南可见角竖排金色立体字「芷园」（朝南 -Y，背衬不锈钢锚固销接入墙面防悬空）
    zy_sign_x, zy_sign_y, zy_sign_z = 750.4, C.ZHIYUAN_SOUTH_FACADE_Y - 0.14, 13.3
    mb_zy_gold.add_glyph_text(
        "芷园",
        origin=(zy_sign_x, zy_sign_y, zy_sign_z),
        x_axis=(1.0, 0.0, 0.0),
        y_axis=(0.0, 0.0, 1.0),
        z_axis=(0.0, -1.0, 0.0),
        char_height=1.45,
        depth=0.12,
        align="center",
        vertical=True,
        spacing=1.22,
    )
    for cz_off in (-0.90, 0.90):
        for sx_off in (-0.34, 0.34):
            for sz_off in (-0.34, 0.34):
                mb_zy_mounts.add_cylinder(
                    (zy_sign_x + sx_off, zy_sign_y + 0.01, zy_sign_z + cz_off + sz_off),
                    (zy_sign_x + sx_off, C.ZHIYUAN_SOUTH_FACADE_Y + 0.25, zy_sign_z + cz_off + sz_off),
                    0.018,
                    0.018,
                    segs=8,
                )

    # 双侧树池石边框与深褐土床（避让支路口、雨水箅、斑马线与台阶入口）
    south_trees = [564.0, 577.0, 589.5, 605.0, 627.5, 640.0, 653.5, 667.5, 681.5, 696.0, 710.0, 723.5, 738.5, 753.0, 769.0, 781.0]
    for tx in south_trees:
        if _in_any(tx, [C.SOUTH_SIDE_ROAD_X], 1.2) or any(abs(tx - d) < 1.3 for d in south_drains):
            continue
        _add_tree_pit(mb_tp_kerb, mb_tp_soil, tx, C.kerb_south_y(tx) - 0.62, 1.05, 0.84, _south_sw_z)

    north_trees = [565.0, 578.0, 591.0, 604.5, 619.5, 633.5, 647.5, 661.5, 697.0, 711.0, 725.5, 751.0, 766.2, 777.5]
    for tx in north_trees:
        if _in_any(tx, n_gaps, 1.2) or any(abs(tx - d) < 1.3 for d in north_drains):
            continue
        pit_wy = 0.74 if 613.5 <= tx <= 673.0 else 0.84
        _add_tree_pit(mb_tp_kerb, mb_tp_soil, tx, C.kerb_north_y(tx) + 0.19 + 0.5 * pit_wy, 1.05, pit_wy, _north_sw_z)

    for mb in (
        mb_kerb_s, mb_kerb_n, mb_kerb_ret, mb_sw_s, mb_sw_n_red, mb_sw_n_pink,
        mb_tactile, mb_zy_rail, mb_zy_gold, mb_zy_mounts, mb_grate, mb_pit,
        mb_tp_kerb, mb_tp_soil,
    ):
        ob = mb.finalize(col)
        if ob is not None:
            objs.append(ob)
    return objs


# ---------------------------------------------------------------------------
# 3. 南侧连续毛石挡土墙、回填草裙、东实前低花坛与嵌入式带扶手台阶
# ---------------------------------------------------------------------------

def _build_south_wall_and_stairs(
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
) -> list[bpy.types.Object]:
    objs: list[bpy.types.Object] = []
    mb_wall = G.MeshBuilder("ZE_South_Retaining_Wall", mats["rubble_stone_wall"])
    mb_coping = G.MeshBuilder("ZE_South_Wall_Coping", mats["stone_coping"])
    mb_wp_pipe = G.MeshBuilder("ZE_South_Weep_Pipes", mats["concrete_kerb"])
    mb_wp_core = G.MeshBuilder("ZE_South_Weep_Cores", mats["rubber_base_black"])
    mb_grass = G.MeshBuilder("ZE_South_Backfill_Grass", mats["grass_terrace"])
    mb_pl_wall = G.MeshBuilder("ZE_South_East_Planter_Wall", mats["rubble_stone_wall"])
    mb_pl_cop = G.MeshBuilder("ZE_South_East_Planter_Coping", mats["stone_coping"])
    mb_pl_soil = G.MeshBuilder("ZE_South_East_Planter_Soil", mats["soil_bed"])
    mb_pl_grass = G.MeshBuilder("ZE_South_East_Planter_Grass", mats["grass_terrace"])

    mb_st_conc = G.MeshBuilder("ZE_South_Stairs_Concrete", mats["concrete_stairs"])
    mb_st_wall = G.MeshBuilder("ZE_South_Stairs_Walls", mats["rubble_stone_wall"])
    mb_st_cop = G.MeshBuilder("ZE_South_Stairs_Coping", mats["stone_coping"])
    mb_st_rail = G.MeshBuilder("ZE_South_Stairs_Handrail", mats["stainless_steel"])

    wall_segs = _subtract_intervals([(558.0, 728.0)], [C.STAIRS_X_RANGE, C.SOUTH_SIDE_ROAD_X])
    for wa, wb in wall_segs:
        xs = _sample_xs(wa, wb, step=1.0)
        # 南挡墙略收分：墙底前缘 ks-2.12，墙顶前缘 ks-2.20，墙背垂直 ks-2.78（平均厚 0.62/0.58 m）
        _add_battered_wall(
            mb_wall,
            xs,
            lambda x: C.kerb_south_y(x) - 2.78,
            lambda x: C.kerb_south_y(x) - 2.12,
            lambda x: C.kerb_south_y(x) - 2.78,
            lambda x: C.kerb_south_y(x) - 2.20,
            lambda x: _south_sw_z(x) - 0.50,
            C.south_wall_top_z,
        )
        # 挑出 0.05 m 的 6 点倒角压顶石（宽 0.68 m，厚 0.13 m）
        _add_chamfered_coping(
            mb_coping,
            xs,
            lambda x: C.kerb_south_y(x) - 2.83,
            lambda x: C.kerb_south_y(x) - 2.15,
            lambda x: C.south_wall_top_z(x) - 0.03,
            lambda x: C.south_wall_top_z(x) + 0.10,
            chamfer=0.018,
        )
        # 每 4 m 一排排水泄水孔管（高墙处加错列上排孔）
        wx = wa + 2.0
        while wx < wb - 1.2:
            swz = _south_sw_z(wx)
            wtz = C.south_wall_top_z(wx)
            h_wall = wtz - swz
            y_face_lo = C.kerb_south_y(wx) - (2.12 + 0.08 * min(1.0, 0.45 / max(h_wall, 0.5)))
            _add_weep_hole(mb_wp_pipe, mb_wp_core, wx, y_face_lo, swz + 0.45, 1.0)
            if h_wall >= 1.95:
                wx2 = wx + 2.0
                if wx2 < wb - 1.0:
                    swz2 = _south_sw_z(wx2)
                    wtz2 = C.south_wall_top_z(wx2)
                    h2 = wtz2 - swz2
                    y_face_hi = C.kerb_south_y(wx2) - (2.12 + 0.08 * min(1.0, 1.22 / max(h2, 0.5)))
                    _add_weep_hole(mb_wp_pipe, mb_wp_core, wx2, y_face_hi, swz2 + 1.22, 1.0)
            wx += 4.0

    # 支路口南侧挡土墙转折翼墙收口（X=615 与 X=623）
    for edge_x, sgn in ((C.SOUTH_SIDE_ROAD_X[0], -1.0), (C.SOUTH_SIDE_ROAD_X[1], 1.0)):
        xc = edge_x + sgn * 0.29
        ks = C.kerb_south_y(edge_x)
        swz = _south_sw_z(edge_x)
        wtz = C.south_wall_top_z(edge_x)
        mb_wall.add_box((xc, ks - 4.40, 0.5 * (swz - 0.50 + wtz - 0.15)), (0.56, 3.60, wtz - swz + 0.35))
        mb_coping.add_box((xc, ks - 4.40, wtz - 0.10), (0.66, 3.70, 0.12))

    # 桥前西端（558.0）与东端跌落处（728.0）石质收口端柱
    for ex, sgn in ((558.0, 1.0), (728.0, -1.0)):
        ks = C.kerb_south_y(ex)
        swz = _south_sw_z(ex)
        wtz = C.south_wall_top_z(ex)
        mb_wall.add_box((ex + sgn * 0.28, ks - 2.48, 0.5 * (swz - 0.50 + wtz + 0.04)), (0.58, 0.72, wtz - swz + 0.54))
        mb_coping.add_box((ex + sgn * 0.28, ks - 2.48, wtz + 0.09), (0.68, 0.82, 0.12))

    # 墙后山坡回填草裙（西段拉远至 ks-14 m，东实前段吻合东实台基北沿不埋首层）
    def _backfill_strip(xa: float, xb: float, d_max_fn: NumberFn) -> None:
        xs = _sample_xs(xa, xb, step=1.5)
        fracs = (0.0, 0.22, 0.48, 0.74, 1.0)

        def _y_rows(x: float) -> list[float]:
            ks = C.kerb_south_y(x)
            y0 = ks - 2.70  # 内嵌压顶石后沿防缝隙
            y1 = ks - float(d_max_fn(x))
            return [y0 + f * (y1 - y0) for f in fracs]

        def _z_rows(x: float, ys: list[float]) -> list[float]:
            ks = C.kerb_south_y(x)
            z_crest = C.south_wall_top_z(x) - 0.03
            zs: list[float] = []
            for f, y in zip(fracs, ys):
                d = ks - y
                g = C.south_ground_z(x, d)
                if f == 0.0:
                    zs.append(z_crest)
                else:
                    blend = f * f * (3.0 - 2.0 * f)
                    target = g + (0.10 if d > 8.0 else 0.03)
                    zs.append(z_crest + blend * (target - z_crest))
            return zs

        _add_closed_surface_strip(mb_grass, xs, _y_rows, _z_rows, skirt_depth=1.40)

    _backfill_strip(558.0, 591.5, lambda x: 14.0)
    _backfill_strip(599.5, 615.0, lambda x: 14.0)
    _backfill_strip(
        623.0,
        728.0,
        lambda x: 14.0 - 7.55 * C._smoothstep(623.0, 626.5, x) if x < 626.5 else min(6.45, C.kerb_south_y(x) - (C.EASTLAB_PLINTH_NORTH_Y + 0.04)),
    )

    # 东段 X=728..784 m 东实前低矮缓坡花坛石坎（高 0.45 m，柔化硬坡）
    xs_pl = _sample_xs(728.0, 784.0, step=1.0)
    _add_battered_wall(
        mb_pl_wall,
        xs_pl,
        lambda x: C.kerb_south_y(x) - 2.54,
        lambda x: C.kerb_south_y(x) - 2.12,
        lambda x: C.kerb_south_y(x) - 2.54,
        lambda x: C.kerb_south_y(x) - 2.14,
        lambda x: _south_sw_z(x) - 0.45,
        lambda x: _south_sw_z(x) + 0.45,
    )
    _add_chamfered_coping(
        mb_pl_cop,
        xs_pl,
        lambda x: C.kerb_south_y(x) - 2.59,
        lambda x: C.kerb_south_y(x) - 2.09,
        lambda x: _south_sw_z(x) + 0.42,
        lambda x: _south_sw_z(x) + 0.52,
        chamfer=0.015,
    )
    mb_pl_soil.add_ribbon(
        xs_pl,
        lambda x: C.kerb_south_y(x) - 3.92,
        lambda x: C.kerb_south_y(x) - 2.50,
        lambda x, y: _south_sw_z(x) + 0.42 + 0.06 * max(0.0, (C.kerb_south_y(x) - 2.50 - y) / 1.42),
        thickness=0.32,
    )
    _add_closed_surface_strip(
        mb_pl_grass,
        xs_pl,
        lambda x: [C.kerb_south_y(x) - 3.85, C.kerb_south_y(x) - 5.15, C.kerb_south_y(x) - 6.42],
        lambda x, ys: [
            _south_sw_z(x) + 0.47,
            0.5 * (_south_sw_z(x) + 0.47 + max(_south_sw_z(x) + 0.45, C.south_ground_z(x, 6.42) - 0.05)),
            max(_south_sw_z(x) + 0.42, C.south_ground_z(x, 6.42) - 0.05),
        ],
        skirt_depth=1.00,
    )

    # 桥前南侧嵌入式带扶手混凝土上坡台阶（STAIRS_X_RANGE = 591.5..599.5，对标 pair_045.jpg 左缘）
    st_x0, st_x1 = C.STAIRS_X_RANGE
    ks_st = C.kerb_south_y(0.5 * (st_x0 + st_x1))
    y_st_front = ks_st - 2.16
    st_w = 1.85
    y_st_back = y_st_front - st_w
    y_st_mid = 0.5 * (y_st_front + y_st_back)
    z_bot = _south_sw_z(598.5)
    n_steps = 15
    riser = 0.15
    tread = 0.30
    z_top = z_bot + n_steps * riser
    x_step_start = 597.5
    x_step_end = x_step_start - n_steps * tread  # 593.0

    # 底部平台（597.5..599.5 顺坡贴合人行道消除暗凹缺口）与顶部平台（591.5..593.0）
    xs_bot_land = _sample_xs(597.5, 599.5, step=0.5)
    mb_st_conc.add_ribbon(
        xs_bot_land,
        y_st_back,
        y_st_front,
        lambda x, y: _south_sw_z(x) + 0.002,
        thickness=0.52,
    )
    mb_st_conc.add_box((592.25, y_st_mid, 0.5 * (z_bot - 0.50 + z_top)), (1.50, st_w, z_top - z_bot + 0.50))

    # 15 级实心混凝土踏步（缩进 0.14 m 交由临路护帮壁统一收口，每级加 0.02 m 防滑挑唇）
    st_inner_w = st_w - 0.14
    y_st_inner_mid = y_st_back + 0.5 * st_inner_w
    for i in range(n_steps):
        xa = x_step_start - (i + 1) * tread
        xb = x_step_start - i * tread
        zt = z_bot + (i + 1) * riser
        zb = z_bot - 0.50
        mb_st_conc.add_box((0.5 * (xa + xb), y_st_inner_mid, 0.5 * (zb + zt)), (tread + 0.015, st_inner_w, zt - zb))
        # 0.02 m 踏面微挑防滑鼻沿
        mb_st_conc.add_box((0.5 * (xa + xb) + 0.01, y_st_inner_mid, zt - 0.018), (tread + 0.020, st_inner_w, 0.036))

    # 临路外缘统一 0.14 m 厚斜向混凝土护帮壁（彻底盖住 15 级竖向拼缝）
    xs_cheek = _sample_xs(st_x0, st_x1, step=0.4, extra=(x_step_end, x_step_start))

    def _cheek_top_z(x: float) -> float:
        if x <= x_step_end:
            return z_top + 0.10
        if x >= x_step_start:
            return _south_sw_z(x) + 0.06
        t = (x_step_start - x) / max(x_step_start - x_step_end, 1e-4)
        return z_bot + t * (z_top - z_bot) + 0.16

    mb_st_conc.add_sloped_wall(
        xs_cheek,
        lambda x: y_st_front - 0.07,
        0.14,
        lambda x: _south_sw_z(x) - 0.50,
        _cheek_top_z,
        embed=0.0,
    )

    # 台阶后侧毛石挡墙 + 东西侧翼挡壁 + 压顶石
    back_wall_top = max(C.south_wall_top_z(st_x0), z_top) + 0.18
    xs_back = _sample_xs(st_x0, st_x1, step=0.8)
    _add_battered_wall(
        mb_st_wall,
        xs_back,
        lambda x: y_st_back - 0.56,
        lambda x: y_st_back,
        lambda x: y_st_back - 0.56,
        lambda x: y_st_back,
        lambda x: z_bot - 0.50,
        lambda x: back_wall_top - 0.55 * C._smoothstep(x_step_start - 0.5, st_x1, x),
    )
    _add_chamfered_coping(
        mb_st_cop,
        xs_back,
        lambda x: y_st_back - 0.61,
        lambda x: y_st_back + 0.05,
        lambda x: back_wall_top - 0.55 * C._smoothstep(x_step_start - 0.5, st_x1, x) - 0.03,
        lambda x: back_wall_top - 0.55 * C._smoothstep(x_step_start - 0.5, st_x1, x) + 0.10,
    )
    # 东、西毛石侧翼封墙
    mb_st_wall.add_box((st_x0 + 0.25, y_st_mid - 0.26, 0.5 * (z_bot - 0.50 + back_wall_top)), (0.50, st_w + 0.56, back_wall_top - z_bot + 0.50))
    mb_st_cop.add_box((st_x0 + 0.25, y_st_mid - 0.26, back_wall_top + 0.04), (0.60, st_w + 0.66, 0.12))
    ew_top = C.south_wall_top_z(st_x1)
    mb_st_wall.add_box((st_x1 - 0.25, y_st_mid - 0.26, 0.5 * (z_bot - 0.50 + ew_top)), (0.50, st_w + 0.56, ew_top - z_bot + 0.50))
    mb_st_cop.add_box((st_x1 - 0.25, y_st_mid - 0.26, ew_top + 0.04), (0.60, st_w + 0.66, 0.12))

    # 台阶槽口后方山坡草裙补面（杜绝槽口背后露空）
    _add_closed_surface_strip(
        mb_grass,
        xs_back,
        lambda x: [y_st_back - 0.48, y_st_back - 3.6, y_st_back - 7.5, C.kerb_south_y(x) - 14.0],
        lambda x, ys: [
            back_wall_top - 0.55 * C._smoothstep(x_step_start - 0.5, st_x1, x) - 0.05,
            max(back_wall_top - 0.50, C.south_ground_z(x, C.kerb_south_y(x) - ys[1])),
            max(z_top - 0.20, C.south_ground_z(x, C.kerb_south_y(x) - ys[2])),
            C.south_ground_z(x, 14.0) + 0.10,
        ],
        skirt_depth=1.40,
    )

    # 双侧拉丝不锈钢斜扶手（立柱 + Ø45 mm 连续圆管 + 弯头回折，临路侧稳落护帮壁顶面）
    for side_i, hy in enumerate((y_st_front - 0.07, y_st_back + 0.09)):
        on_cheek = (side_i == 0)
        dz_post = 0.08 if on_cheek else 0.0
        # 平台与梯级立柱
        post_pts: list[tuple[float, float]] = [(598.10, (_south_sw_z(598.10) + 0.06) if on_cheek else _south_sw_z(598.10))]
        for i in (0, 3, 6, 9, 12, 15):
            px = x_step_start - i * tread
            pz = _cheek_top_z(px) if on_cheek else (z_bot + i * riser)
            post_pts.append((px, pz))
        post_pts.append((592.15, z_top + (0.10 if on_cheek else 0.0)))
        for px, pz in post_pts:
            mb_st_rail.add_box((px, hy, pz + 0.008), (0.09, 0.09, 0.016))
            mb_st_rail.add_cylinder((px, hy, pz - 0.04), (px, hy, z_bot + min(1.0, max(0.0, (x_step_start - px) / max(x_step_start - x_step_end, 1e-4))) * (z_top - z_bot) + 0.94 + dz_post), 0.024, 0.024, segs=10)

        top_path = [
            (598.28, hy, z_bot + 0.72 + dz_post),
            (598.28, hy, z_bot + 0.91 + dz_post),
            (598.20, hy, z_bot + 0.95 + dz_post),
            (597.50, hy, z_bot + 0.95 + dz_post),
            (x_step_end, hy, z_top + 0.95 + dz_post),
            (592.05, hy, z_top + 0.95 + dz_post),
            (591.97, hy, z_top + 0.91 + dz_post),
            (591.97, hy, z_top + 0.72 + dz_post),
        ]
        mid_path = [
            (598.10, hy, z_bot + 0.50 + dz_post),
            (597.50, hy, z_bot + 0.50 + dz_post),
            (x_step_end, hy, z_top + 0.50 + dz_post),
            (592.15, hy, z_top + 0.50 + dz_post),
        ]
        mb_st_rail.add_tube_polyline(top_path, radius=0.0225, segs=12, cap_ends=True)
        mb_st_rail.add_tube_polyline(mid_path, radius=0.016, segs=10, cap_ends=True)

    for mb in (
        mb_wall, mb_coping, mb_wp_pipe, mb_wp_core, mb_grass,
        mb_pl_wall, mb_pl_cop, mb_pl_soil, mb_pl_grass,
        mb_st_conc, mb_st_wall, mb_st_cop, mb_st_rail,
    ):
        ob = mb.finalize(col)
        if ob is not None:
            objs.append(ob)
    return objs


# ---------------------------------------------------------------------------
# 4. 北侧顺坡递减毛石台基、华农红砖柱金属栅栏围墙与桥前深绿护栏
# ---------------------------------------------------------------------------

def _add_brick_pier(
    mb_brick: G.MeshBuilder,
    mb_cop: G.MeshBuilder,
    px: float,
    py: float,
    z_base: float,
) -> None:
    """华农经典红砖方柱（0.42×0.42 m，总高 2.05 m + 底座线脚 + 双层浅灰柱帽）。"""
    # 底座石线脚 / 加宽砖基（0.48×0.48 m）
    mb_brick.add_box((px, py, z_base - 0.03 + 0.09), (0.48, 0.48, 0.18))
    # 柱身（底埋入台基压顶 -0.10 m，顶至 +1.93 m）
    mb_brick.add_box((px, py, 0.5 * (z_base - 0.10 + z_base + 1.93)), (0.42, 0.42, 2.03))
    # 两级台阶浅灰柱帽（顶至 +2.05 m）
    mb_cop.add_box((px, py, z_base + 1.93 + 0.0325), (0.52, 0.52, 0.065))
    mb_cop.add_box((px, py, z_base + 1.995 + 0.0275), (0.44, 0.44, 0.055))


def _build_north_brick_wall_and_bridge_fence(
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
) -> list[bpy.types.Object]:
    objs: list[bpy.types.Object] = []
    mb_plinth = G.MeshBuilder("ZE_North_Terrace_Plinth", mats["rubble_stone_wall"])
    mb_pl_cop = G.MeshBuilder("ZE_North_Terrace_Coping", mats["stone_coping"])
    mb_wp_pipe = G.MeshBuilder("ZE_North_Terrace_Weep_Pipes", mats["concrete_kerb"])
    mb_wp_core = G.MeshBuilder("ZE_North_Terrace_Weep_Cores", mats["rubber_base_black"])
    mb_grass = G.MeshBuilder("ZE_North_Terrace_Grass", mats["grass_terrace"])

    mb_brick = G.MeshBuilder("ZE_North_Brick_Wall", mats["red_brick_wall"])
    mb_br_cop = G.MeshBuilder("ZE_North_Brick_Coping", mats["stone_coping"])
    mb_fence = G.MeshBuilder("ZE_North_Brick_Fence", mats["fence_dark_green"])

    mb_bg_kerb = G.MeshBuilder("ZE_Bridge_North_Kerb", mats["concrete_kerb"])
    mb_bg_fence = G.MeshBuilder("ZE_Bridge_North_Fence", mats["fence_dark_green"])

    wy = C.BRICK_WALL_Y  # -472.35
    bw_segs = _subtract_intervals([C.BRICK_WALL_X], [C.NORTH_SIDE_ROAD_X])  # (613.5, 673.0), (681.5, 686.0)

    for seg_idx, (xa, xb) in enumerate(bw_segs):
        xs = _sample_xs(xa, xb, step=1.0)
        # 顺坡递减毛石台基：X=684 高出北人行道 1.40 m -> X=618 归零持平，底埋 -0.50 m
        _add_battered_wall(
            mb_plinth,
            xs,
            lambda x: wy - 0.31,
            lambda x: wy + 0.29,
            lambda x: wy - 0.27,
            lambda x: wy + 0.29,
            lambda x: _north_sw_z(x) - 0.50,
            lambda x: C.north_terrace_top_z(x) - 0.04,
        )
        # 台基顶压线石（宽 0.66 m，厚 0.08 m）
        _add_chamfered_coping(
            mb_pl_cop,
            xs,
            lambda x: wy - 0.32,
            lambda x: wy + 0.34,
            lambda x: C.north_terrace_top_z(x) - 0.06,
            lambda x: C.north_terrace_top_z(x) + 0.02,
            chamfer=0.012,
        )
        # 台基 exposed 立面泄水孔（高差 >= 0.45 m 处每 4 m）
        wx = xa + 2.0
        while wx < xb - 1.0:
            dz = C.north_terrace_top_z(wx) - _north_sw_z(wx)
            if dz >= 0.45:
                _add_weep_hole(mb_wp_pipe, mb_wp_core, wx, wy - 0.295, _north_sw_z(wx) + 0.28, -1.0)
            wx += 4.0

        # 红砖矮墙（高 0.55 m，厚 0.30 m）+ 浅灰压顶（厚 0.07 m）
        mb_brick.add_sloped_wall(
            xs,
            wy,
            0.30,
            lambda x: C.north_terrace_top_z(x) - 0.02,
            lambda x: C.north_terrace_top_z(x) + 0.55,
            embed=0.0,
        )
        _add_chamfered_coping(
            mb_br_cop,
            xs,
            lambda x: wy - 0.19,
            lambda x: wy + 0.19,
            lambda x: C.north_terrace_top_z(x) + 0.55,
            lambda x: C.north_terrace_top_z(x) + 0.62,
            chamfer=0.010,
        )

        # 红砖方柱与深绿金属栅栏跨间
        span_c = (xb - 0.21) - (xa + 0.21)
        n_bays = 18 if seg_idx == 0 else max(1, round(span_c / 2.1))
        pier_xs = [(xa + 0.21) + span_c * i / n_bays for i in range(n_bays + 1)]
        for px in pier_xs:
            _add_brick_pier(mb_brick, mb_br_cop, px, wy, C.north_terrace_top_z(px))

        for i in range(n_bays):
            p0, p1 = pier_xs[i] + 0.19, pier_xs[i + 1] - 0.19
            if p1 - p0 < 0.20:
                continue
            b_xs = _sample_xs(p0, p1, step=0.8)
            # 上中下三道横方管（顶平齐柱帽下沿 0.15 m -> 中心 +1.762 m，顶 +1.78 m）
            for h_rail, sz_rail in ((1.762, 0.036), (1.22, 0.032), (0.70, 0.036)):
                mb_fence.add_sloped_wall(
                    b_xs,
                    wy,
                    sz_rail,
                    lambda x, hr=h_rail, sr=sz_rail: C.north_terrace_top_z(x) + hr - 0.5 * sr,
                    lambda x, hr=h_rail, sr=sz_rail: C.north_terrace_top_z(x) + hr + 0.5 * sr,
                    embed=0.0,
                )
            # 每 0.13 m 一根竖向方杆
            n_pick = max(1, int(round((p1 - p0) / 0.13)) - 1)
            for k in range(1, n_pick + 1):
                kx = p0 + (p1 - p0) * k / (n_pick + 1)
                zb = C.north_terrace_top_z(kx)
                mb_fence.add_box((kx, wy, zb + 1.22), (0.018, 0.018, 1.16))

    # 运动场东口支路转角（X=673 与 X=681.5）与东端（X=686.0）完整翼墙与端柱收口
    for edge_x, sgn, add_brick_return in (
        (C.NORTH_SIDE_ROAD_X[0], -1.0, True),
        (C.NORTH_SIDE_ROAD_X[1], 1.0, True),
        (C.BRICK_WALL_X[1], -1.0, False),
    ):
        xc = edge_x + sgn * 0.29
        swz = _north_sw_z(edge_x)
        ntz = C.north_terrace_top_z(edge_x)
        wing_len = 4.20 if add_brick_return else 3.20
        yc = wy + 0.29 + 0.5 * wing_len
        mb_plinth.add_box((xc, yc, 0.5 * (swz - 0.50 + ntz - 0.04)), (0.58, wing_len, ntz - swz + 0.46))
        mb_pl_cop.add_box((xc, yc, ntz - 0.02), (0.68, wing_len + 0.08, 0.08))
        if add_brick_return:
            b_len = 2.00
            bx = edge_x + sgn * 0.21
            mb_brick.add_box((bx, wy + 0.21 + 0.5 * b_len, ntz + 0.27), (0.30, b_len, 0.58))
            mb_br_cop.add_box((bx, wy + 0.21 + 0.5 * b_len, ntz + 0.585), (0.38, b_len + 0.06, 0.07))
            _add_brick_pier(mb_brick, mb_br_cop, bx, wy + 0.21 + b_len, ntz)

    # 高台草地回填垫层（宽 ~7.5 m 止于 Y<=-464.6，绝不侵占运动场跑道 Y>-462，东段避让 eastpool）
    xs_gw = _sample_xs(613.5, 673.0, step=1.5)
    fracs = (0.0, 0.25, 0.55, 0.80, 1.0)
    _add_closed_surface_strip(
        mb_grass,
        xs_gw,
        lambda x: [wy + 0.24 + f * (-464.6 - (wy + 0.24)) for f in fracs],
        lambda x, ys: [
            C.north_terrace_top_z(x) - 0.03
            if f == 0.0
            else (C.north_terrace_top_z(x) - 0.03)
            + (f * f * (3.0 - 2.0 * f)) * (C.north_ground_z(x, 8.0) - (C.north_terrace_top_z(x) - 0.03))
            for f in fracs
        ],
        skirt_depth=1.35,
    )
    xs_ge = _sample_xs(681.5, 686.0, step=1.0)
    _add_closed_surface_strip(
        mb_grass,
        xs_ge,
        lambda x: [wy + 0.24 + f * ((-466.5 - 2.0 * C._smoothstep(682.5, 686.0, x)) - (wy + 0.24)) for f in fracs],
        lambda x, ys: [
            C.north_terrace_top_z(x) - 0.03
            if f == 0.0
            else (C.north_terrace_top_z(x) - 0.03)
            + (f * f * (3.0 - 2.0 * f)) * (C.north_ground_z(x, 7.0) - (C.north_terrace_top_z(x) - 0.03))
            for f in fracs
        ],
        skirt_depth=1.35,
    )

    # 桥前北侧深绿竖条金属护栏（X=558.5..613.5，对标 pair_040/045 右侧，零碰撞桥头蓝牌）
    bf0, bf1 = C.BRIDGE_FENCE_NORTH_X
    xs_bf = _sample_xs(bf0, bf1, step=1.0)
    mb_bg_kerb.add_sloped_wall(
        xs_bf,
        wy,
        0.26,
        lambda x: _north_sw_z(x) - 0.40,
        lambda x: _north_sw_z(x) + 0.28,
        embed=0.0,
    )
    # 护栏高 1.28 m（+0.28 -> +1.56 m），立柱每 ~2.4 m，上下横管，竖杆每 0.12 m
    n_fbays = max(1, round((bf1 - bf0) / 2.4))
    post_xs = [bf0 + (bf1 - bf0) * i / n_fbays for i in range(n_fbays + 1)]
    for px in post_xs:
        zb = _north_sw_z(px) + 0.28
        mb_bg_fence.add_box((px, wy, zb + 0.64), (0.045, 0.045, 1.28))
        mb_bg_fence.add_box((px, wy, zb + 1.29), (0.065, 0.065, 0.020))

    # 上下连续横方管
    mb_bg_fence.add_sloped_wall(
        xs_bf,
        wy,
        0.040,
        lambda x: _north_sw_z(x) + 0.28 + 1.22,
        lambda x: _north_sw_z(x) + 0.28 + 1.256,
        embed=0.0,
    )
    mb_bg_fence.add_sloped_wall(
        xs_bf,
        wy,
        0.040,
        lambda x: _north_sw_z(x) + 0.28 + 0.08,
        lambda x: _north_sw_z(x) + 0.28 + 0.116,
        embed=0.0,
    )
    for i in range(n_fbays):
        p0, p1 = post_xs[i] + 0.025, post_xs[i + 1] - 0.025
        n_pick = max(1, int(round((p1 - p0) / 0.12)) - 1)
        for k in range(1, n_pick + 1):
            kx = p0 + (p1 - p0) * k / (n_pick + 1)
            zb = _north_sw_z(kx) + 0.28
            mb_bg_fence.add_box((kx, wy, zb + 0.66), (0.018, 0.018, 1.20))

    for mb in (
        mb_plinth, mb_pl_cop, mb_wp_pipe, mb_wp_core, mb_grass,
        mb_brick, mb_br_cop, mb_fence, mb_bg_kerb, mb_bg_fence,
    ):
        ob = mb.finalize(col)
        if ob is not None:
            objs.append(ob)
    return objs


# ---------------------------------------------------------------------------
# 5. 对外总入口
# ---------------------------------------------------------------------------

def build_hardscape(
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
) -> list[bpy.types.Object]:
    """构建紫荆桥东引道全段两侧构筑、红砖人行道、台阶、围墙护栏与高低落差地形垫层。"""
    objs: list[bpy.types.Object] = []
    objs.extend(_build_sidewalk_kerbs_and_zhiyuan(col, mats))
    objs.extend(_build_south_wall_and_stairs(col, mats))
    objs.extend(_build_north_brick_wall_and_bridge_fence(col, mats))
    return objs
