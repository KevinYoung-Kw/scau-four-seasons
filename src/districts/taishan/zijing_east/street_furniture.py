# SPDX-License-Identifier: GPL-3.0-only
"""泰山 · 紫荆桥东引道沿街精修（X=556..784 m）道路景物、标线与交安设施。

对外暴露 `build_street_furniture(col, mats) -> list[bpy.types.Object]`，构建：
1. 紫荆桥东口单悬臂限速 30 测速龙门架（LED 屏 + 30 圆牌 + 5 组抓拍相机 + 配电箱）
2. 桥前南北对称 7 对 + 南侧斑马线东侧 2 只红棕木条反光花箱与蓬松修剪灌木
3. 机非白色拱形隔离护栏及开口端荧光黄绿水滴形反光防撞柱
4. 全段贴地路面标线体系（黄实/虚线、白方块虚线、边线、斑马线、减速带、测速识别区、箭头、井盖）
5. 16 杆白色弯臂高杆 LED 路灯
6. 10 面沿线交通标志牌与市政小品（双分类不锈钢果皮箱、消火栓、绿机柜、2 根监控杆）
"""
from __future__ import annotations

import math
import random
from typing import Sequence

import bmesh
import bpy
from mathutils import Matrix, Vector

if __package__:
    from . import config as C
    from . import geom
else:
    import config as C
    import geom


# ---------------------------------------------------------------------------
# 内部通用辅助
# ---------------------------------------------------------------------------

def _get_mb(
    store: dict[str, geom.MeshBuilder],
    name: str,
    mats: dict[str, bpy.types.Material],
    mat_key: str,
) -> geom.MeshBuilder:
    mb = store.get(name)
    if mb is None:
        mb = geom.MeshBuilder(name, mats[mat_key])
        store[name] = mb
    return mb


def _finalize_store(
    store: dict[str, geom.MeshBuilder],
    col: bpy.types.Collection,
    smooth_keys: set[str] | None = None,
) -> list[bpy.types.Object]:
    out: list[bpy.types.Object] = []
    smooth_set = smooth_keys or set()
    for name, mb in store.items():
        ob = mb.finalize(collection=col, smooth=(name in smooth_set), center_origin=True)
        if ob is not None:
            out.append(ob)
    return out


def _frange(x0: float, x1: float, step: float) -> list[float]:
    if x1 <= x0 + 1e-6:
        return [float(x0), float(x1)]
    n = max(1, int(math.ceil((x1 - x0) / step)))
    return [float(x0) + (float(x1) - float(x0)) * i / n for i in range(n + 1)]


def _road_frame(x: float, y: float, heading_west: bool = True) -> tuple[Vector, Vector, Vector]:
    """返回贴合道路纵横坡的右手正交标架 (x_axis, y_axis, z_axis)。"""
    d = 0.4
    sx = (C.road_z(x + d, y) - C.road_z(x - d, y)) / (2.0 * d)
    sy = (C.road_z(x, y + d) - C.road_z(x, y - d)) / (2.0 * d)
    n = Vector((-sx, -sy, 1.0)).normalized()
    if heading_west:
        y_ax = Vector((-1.0, 0.0, -sx)).normalized()
    else:
        y_ax = Vector((1.0, 0.0, sx)).normalized()
    x_ax = y_ax.cross(n).normalized()
    z_ax = x_ax.cross(y_ax).normalized()
    return x_ax, y_ax, z_ax


def _safe_glyph_text(text: str) -> str:
    """剔除 glyphs.json 中不存在的字符，防止异常中断。"""
    glyphs = geom._load_glyphs()
    return "".join(ch for ch in text if ch == " " or ch in glyphs)


def _yellow_line_y(x: float) -> float:
    """桥口至东段中心黄线平滑中心轨迹（避让测速识别区框并衔接桥面中线）。"""
    yc = C.road_center_y(x)
    # X=556 衔接紫荆桥中线；X=578..622 略偏南至 -0.68 完整让出测速识别区；X>=640 回归 -0.25
    t_west = C._smoothstep(556.0, 578.0, x)
    t_east = C._smoothstep(622.0, 642.0, x)
    off = -0.68 * t_west
    off = off * (1.0 - t_east) + (-0.25) * t_east
    return yc + off


def _add_disc_x(
    mb: geom.MeshBuilder,
    center: Sequence[float],
    radius: float,
    thickness: float,
    segs: int = 32,
) -> None:
    """添加沿 +X 轴法向的圆盘。"""
    cx, cy, cz = center
    mb.add_cylinder(
        (cx - 0.5 * thickness, cy, cz),
        (cx + 0.5 * thickness, cy, cz),
        radius,
        segs=segs,
    )


def _add_ring_x(
    mb: geom.MeshBuilder,
    cx: float,
    cy: float,
    cz: float,
    r_in: float,
    r_out: float,
    thickness: float,
    segs: int = 36,
) -> None:
    """添加沿 X 轴对称的扁圆环（限速/禁令标志外圈与井盖外圈）。"""
    x0 = cx - 0.5 * thickness
    x1 = cx + 0.5 * thickness
    bm = mb.bm
    uv = mb.uv_layer
    rings = []
    for i in range(segs):
        ang = i * math.tau / segs
        ca, sa = math.cos(ang), math.sin(ang)
        rings.append((
            bm.verts.new((x0, cy + r_in * ca, cz + r_in * sa)),
            bm.verts.new((x0, cy + r_out * ca, cz + r_out * sa)),
            bm.verts.new((x1, cy + r_out * ca, cz + r_out * sa)),
            bm.verts.new((x1, cy + r_in * ca, cz + r_in * sa)),
        ))
    created = []
    for i in range(segs):
        a0, a1, a2, a3 = rings[i]
        b0, b1, b2, b3 = rings[(i + 1) % segs]
        for quad in (
            (a3, a2, b2, b3),  # +X front
            (a0, b0, b1, a1),  # -X back
            (a1, b1, b2, a2),  # outer
            (a3, b3, b0, a0),  # inner
        ):
            f = mb._safe_face(quad, created)
            if f is not None:
                for loop in f.loops:
                    co = loop.vert.co
                    loop[uv].uv = (co.y - cy, co.z - cz)
    if created:
        bmesh.ops.recalc_face_normals(bm, faces=created)
        mb._closed_faces.extend(created)


def _add_flat_poly_road(
    mb: geom.MeshBuilder,
    pts_xy: Sequence[tuple[float, float]],
    dz: float,
    uv_scale: float = 1.0,
) -> None:
    """在路面坡面上添加朝上贴地单面多边形（零浮空、零 Z-fighting）。"""
    if len(pts_xy) < 3:
        return
    verts = [mb.bm.verts.new((x, y, C.road_z(x, y) + dz)) for x, y in pts_xy]
    f = mb._safe_face(verts, desired_normal=Vector((0.0, 0.0, 1.0)))
    if f is not None:
        x0, y0 = pts_xy[0]
        for loop in f.loops:
            co = loop.vert.co
            loop[mb.uv_layer].uv = ((co.x - x0) * uv_scale, (co.y - y0) * uv_scale)
        mb._open_up_faces.append(f)


def _add_thick_quad_strip_road(
    mb: geom.MeshBuilder,
    xs: Sequence[float],
    y0: float,
    y1: float,
    z_offsets: Sequence[float],
    uv_scale: float = 1.0,
) -> None:
    """沿 X 剖面生成横跨 [y0, y1] 的闭合微隆起减速丘块体。"""
    if len(xs) < 2 or y1 <= y0 + 1e-4:
        return
    bm = mb.bm
    uv = mb.uv_layer
    bot_dz = 0.006
    rings = []
    for x, top_dz in zip(xs, z_offsets):
        zs0 = C.road_z(x, y0)
        zs1 = C.road_z(x, y1)
        rings.append((
            bm.verts.new((x, y0, zs0 + bot_dz)),
            bm.verts.new((x, y1, zs1 + bot_dz)),
            bm.verts.new((x, y1, zs1 + top_dz)),
            bm.verts.new((x, y0, zs0 + top_dz)),
        ))
    created = []
    x_ref = xs[0]
    for i in range(len(rings) - 1):
        a0, a1, a2, a3 = rings[i]
        b0, b1, b2, b3 = rings[i + 1]
        for quad in (
            (a3, b3, b2, a2),  # top
            (b0, a0, a1, b1),  # bottom
            (a0, b0, b3, a3),  # south
            (b1, a1, a2, b2),  # north
        ):
            f = mb._safe_face(quad, created)
            if f is not None:
                for loop in f.loops:
                    co = loop.vert.co
                    loop[uv].uv = ((co.x - x_ref) * uv_scale, (co.y - y0) * uv_scale)
    a0, a1, a2, a3 = rings[0]
    b0, b1, b2, b3 = rings[-1]
    for cap in ((a1, a0, a3, a2), (b0, b1, b2, b3)):
        f = mb._safe_face(cap, created)
        if f is not None:
            for loop in f.loops:
                co = loop.vert.co
                loop[uv].uv = ((co.y - y0) * uv_scale, co.z * uv_scale)
    if created:
        bmesh.ops.recalc_face_normals(bm, faces=created)
        mb._closed_faces.extend(created)


def _add_extruded_profile_x(
    mb: geom.MeshBuilder,
    pts_yz: Sequence[tuple[float, float]],
    x0: float,
    x1: float,
    uv_scale: float = 1.0,
) -> None:
    """将 (y, z) 闭合轮廓沿 X 轴挤出为实体（水滴反光柱、三角形边框等）。"""
    if len(pts_yz) < 3 or abs(x1 - x0) < 1e-5:
        return
    if x1 < x0:
        x0, x1 = x1, x0
    prof = geom._ensure_ccw_2d(pts_yz)
    bm = mb.bm
    uv = mb.uv_layer
    v0 = [bm.verts.new((x0, y, z)) for y, z in prof]
    v1 = [bm.verts.new((x1, y, z)) for y, z in prof]
    n = len(prof)
    created = []
    for i in range(n):
        j = (i + 1) % n
        f = mb._safe_face((v0[i], v0[j], v1[j], v1[i]), created)
        if f is not None:
            for loop in f.loops:
                co = loop.vert.co
                loop[uv].uv = (co.x * uv_scale, (co.y + co.z) * uv_scale)
    f_back = mb._safe_face(list(reversed(v0)), created)
    if f_back is not None:
        for loop in f_back.loops:
            co = loop.vert.co
            loop[uv].uv = (co.y * uv_scale, co.z * uv_scale)
    f_front = mb._safe_face(v1, created)
    if f_front is not None:
        for loop in f_front.loops:
            co = loop.vert.co
            loop[uv].uv = (co.y * uv_scale, co.z * uv_scale)
    if created:
        bmesh.ops.recalc_face_normals(bm, faces=created)
        mb._closed_faces.extend(created)


def _add_triangle_outline_x(
    mb: geom.MeshBuilder,
    cx: float,
    cy: float,
    cz: float,
    side: float,
    line_w: float,
    thickness: float,
) -> None:
    """添加面向 +X 的等边三角形实心黑边框。"""
    h = side * math.sqrt(3.0) * 0.5
    top = Vector((cx, cy, cz + h * 0.62))
    bl = Vector((cx, cy - side * 0.5, cz - h * 0.38))
    br = Vector((cx, cy + side * 0.5, cz - h * 0.38))
    corners = (top, br, bl)
    r = 0.5 * line_w
    for i in range(3):
        a = corners[i]
        b = corners[(i + 1) % 3]
        d = b - a
        ln = d.length
        if ln < 1e-5:
            continue
        mid = 0.5 * (a + b)
        # 绕 X 轴旋转（在 YZ 平面内）
        ang = math.atan2(d.z, d.y)
        mb.add_box(mid, (thickness, ln + r * 1.15, line_w), roll=ang)


def _add_pedestrian_icon_x(
    mb: geom.MeshBuilder,
    cx: float,
    cy: float,
    cz: float,
    scale: float,
    thickness: float = 0.010,
) -> None:
    """在面向 +X 的标志牌上绘制标准行人过街黑剪影与 3 条斑马短杠。"""
    s = scale
    # 头部
    _add_disc_x(mb, (cx, cy - 0.01 * s, cz + 0.14 * s), 0.036 * s, thickness, segs=16)
    # 躯干
    mb.add_box((cx, cy, cz + 0.045 * s), (thickness, 0.042 * s, 0.125 * s), roll=-0.10)
    # 四肢（迈步姿态）
    legs = (
        ((cy - 0.015 * s, cz + 0.01 * s), (cy - 0.068 * s, cz - 0.095 * s), 0.026 * s),
        ((cy + 0.012 * s, cz + 0.01 * s), (cy + 0.058 * s, cz - 0.095 * s), 0.026 * s),
        ((cy - 0.018 * s, cz + 0.088 * s), (cy - 0.068 * s, cz + 0.028 * s), 0.022 * s),
        ((cy + 0.022 * s, cz + 0.088 * s), (cy + 0.070 * s, cz + 0.038 * s), 0.022 * s),
    )
    for (y0, z0), (y1, z1), w in legs:
        dy, dz = y1 - y0, z1 - z0
        ln = math.hypot(dy, dz)
        mb.add_box(
            (cx, 0.5 * (y0 + y1), 0.5 * (z0 + z1)),
            (thickness, ln, w),
            roll=math.atan2(dz, dy),
        )
    # 下方 3 条斑马短杠
    for off in (-0.095, 0.0, 0.095):
        mb.add_box((cx, cy + off * s, cz - 0.132 * s), (thickness, 0.056 * s, 0.022 * s))


def _add_pole_clamp_bands(
    mb: geom.MeshBuilder,
    px: float,
    py: float,
    r_pole: float,
    zs: Sequence[float],
) -> None:
    for z in zs:
        mb.add_cylinder((px, py, z - 0.022), (px, py, z + 0.022), r_pole + 0.014, segs=16)


# ---------------------------------------------------------------------------
# 1. 紫荆桥东口单悬臂限速 30 测速龙门架
# ---------------------------------------------------------------------------

def build_speed_gantry(
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
) -> list[bpy.types.Object]:
    store: dict[str, geom.MeshBuilder] = {}
    smooth = {
        "TS_ZE_SF_Gantry_Steel",
        "TS_ZE_SF_Gantry_Silver",
        "TS_ZE_SF_Gantry_SignRed",
        "TS_ZE_SF_Gantry_SignWhite",
        "TS_ZE_SF_Gantry_SignBack",
    }

    mb_steel = _get_mb(store, "TS_ZE_SF_Gantry_Steel", mats, "gantry_white_steel")
    mb_silver = _get_mb(store, "TS_ZE_SF_Gantry_Silver", mats, "lamp_housing_silver")
    mb_box = _get_mb(store, "TS_ZE_SF_Gantry_ControlBox", mats, "control_box_grey")
    mb_bezel = _get_mb(store, "TS_ZE_SF_Gantry_Bezel", mats, "led_bezel_black")
    mb_led = _get_mb(store, "TS_ZE_SF_Gantry_LedGreen", mats, "led_green_glow")
    mb_red = _get_mb(store, "TS_ZE_SF_Gantry_SignRed", mats, "sign_red")
    mb_white = _get_mb(store, "TS_ZE_SF_Gantry_SignWhite", mats, "sign_white")
    mb_back = _get_mb(store, "TS_ZE_SF_Gantry_SignBack", mats, "sign_back_grey")
    mb_lens = _get_mb(store, "TS_ZE_SF_Gantry_FlashLens", mats, "lamp_lens")

    gx = float(C.GANTRY_X)
    col_y = float(C.GANTRY_COLUMN_Y)
    y_tip = float(C.GANTRY_SPAN_Y[0])  # -481.80（南端完全悬空）
    y_span_n = float(C.GANTRY_SPAN_Y[1])  # -474.56

    z_road_max = max(C.road_z(gx, y) for y in (y_tip, -480.0, -478.0, -476.0, y_span_n))
    z_sw = C.road_z(gx, C.kerb_north_y(gx)) + C.KERB_HEIGHT
    z_beam_ctr = z_road_max + float(C.GANTRY_BEAM_CLEARANCE)  # road_z + 5.00
    z_col_top = z_road_max + 5.65

    # 北侧人行道内沿立柱 Ø0.24 m + 基础法兰 + 4 颗地脚螺栓 + 4 块加劲肋
    mb_steel.add_cylinder((gx, col_y, z_sw - 0.16), (gx, col_y, z_sw + 0.04), 0.27, segs=24)
    mb_steel.add_cylinder((gx, col_y, z_sw - 0.18), (gx, col_y, z_col_top), 0.12, segs=24)
    mb_steel.add_cylinder((gx, col_y, z_col_top), (gx, col_y, z_col_top + 0.04), 0.145, segs=24)
    for ang_deg in (45, 135, 225, 315):
        ang = math.radians(ang_deg)
        bx = gx + 0.205 * math.cos(ang)
        by = col_y + 0.205 * math.sin(ang)
        mb_silver.add_cylinder((bx, by, z_sw + 0.04), (bx, by, z_sw + 0.11), 0.022, segs=6)
        rx = gx + 0.155 * math.cos(ang)
        ry = col_y + 0.155 * math.sin(ang)
        mb_steel.add_box((rx, ry, z_sw + 0.16), (0.09, 0.018, 0.24), yaw=ang)

    # 户外灰白金属配电控制箱（0.42 × 0.28 × 0.65 m，底距人行道 1.1 m）
    cb_z0 = z_sw + 1.10
    cb_x = gx + 0.27
    cb_y = col_y
    mb_box.add_box((cb_x, cb_y, cb_z0 + 0.325), (0.28, 0.42, 0.65))
    # 防雨顶檐与门框凹线
    mb_box.add_box((cb_x + 0.015, cb_y, cb_z0 + 0.665), (0.33, 0.46, 0.03))
    mb_box.add_box((cb_x + 0.145, cb_y, cb_z0 + 0.325), (0.016, 0.36, 0.56))
    mb_silver.add_box((cb_x + 0.156, cb_y + 0.12, cb_z0 + 0.34), (0.018, 0.028, 0.085))
    # 抱箍与穿线导管
    _add_pole_clamp_bands(mb_steel, gx, col_y, 0.12, (cb_z0 + 0.12, cb_z0 + 0.52))
    mb_steel.add_cylinder((gx + 0.135, col_y + 0.06, cb_z0 + 0.65), (gx + 0.135, col_y + 0.06, z_beam_ctr), 0.018, segs=10)

    # 顶部悬臂精炼单管横梁 + 轻巧上斜撑（贴近实拍 pair_040，左端 y_tip=-481.80 完全悬空）
    mb_steel.add_cylinder((gx, col_y, z_beam_ctr), (gx, y_tip, z_beam_ctr), 0.072, 0.056, segs=22)
    mb_steel.add_cylinder((gx, y_tip + 0.02, z_beam_ctr), (gx, y_tip - 0.02, z_beam_ctr), 0.062, segs=16)
    # 根部法兰套环与精炼斜拉撑（保证车行道上方 Z < road_z + 4.05 m 全空）
    mb_steel.add_cylinder((gx, col_y, z_beam_ctr - 0.14), (gx, col_y, z_beam_ctr + 0.14), 0.142, segs=22)
    mb_steel.add_cylinder((gx, col_y, z_col_top - 0.10), (gx, col_y - 2.35, z_beam_ctr + 0.055), 0.024, segs=12)
    mb_steel.add_cylinder((gx, col_y - 0.08, z_beam_ctr - 0.04), (gx, col_y - 0.65, z_beam_ctr - 0.04), 0.026, segs=10)
    z_low = z_beam_ctr - 0.07
    z_high = z_beam_ctr + 0.07

    # 文本坐标轴（面向 +X 东来车正向可读）
    tx_ax = (0.0, 1.0, 0.0)
    ty_ax = (0.0, 0.0, 1.0)
    tz_ax = (1.0, 0.0, 0.0)

    # 右中段 LED 电子屏（1.35 m 宽 × 0.85 m 高 × 0.14 m 厚，底高约 road_z + 4.18 m）
    led_y = -476.35
    led_w, led_h, led_d = 1.35, 0.85, 0.14
    led_z0 = z_road_max + 4.18
    led_zc = led_z0 + 0.5 * led_h
    led_x = gx + 0.16
    mb_bezel.add_box((led_x, led_y, led_zc), (led_d, led_w, led_h))
    # 遮阳帽檐（顶与两侧微前伸）
    mb_bezel.add_box((led_x + 0.11, led_y, led_z0 + led_h + 0.015), (0.12, led_w + 0.06, 0.03))
    mb_bezel.add_box((led_x + 0.10, led_y - 0.5 * led_w - 0.015, led_zc), (0.10, 0.03, led_h + 0.03))
    mb_bezel.add_box((led_x + 0.10, led_y + 0.5 * led_w + 0.015, led_zc), (0.10, 0.03, led_h + 0.03))
    # 屏面挂架
    for dy_br in (-0.42, 0.42):
        mb_steel.add_box((gx + 0.075, led_y + dy_br, z_low), (0.14, 0.045, 0.06))
        mb_steel.add_cylinder((gx + 0.08, led_y + dy_br, led_z0 + 0.12), (gx + 0.08, led_y + dy_br, z_high), 0.022, segs=10)
    # 绿色发光 LED 双行文字（适当收小留出舒适呼吸边框）
    line_top = _safe_glyph_text(C.GANTRY_LED_LINES[0])
    line_bot = _safe_glyph_text(C.GANTRY_LED_LINES[1])
    if line_top:
        mb_led.add_glyph_text(line_top, (led_x + 0.072, led_y, led_zc + 0.150), tx_ax, ty_ax, tz_ax, char_height=0.195, depth=0.010, spacing=1.08)
    if line_bot:
        mb_led.add_glyph_text(line_bot, (led_x + 0.072, led_y, led_zc - 0.150), tx_ax, ty_ax, tz_ax, char_height=0.195, depth=0.010, spacing=1.08)

    # 电子屏左侧上方标准红圈白底 30 限速圆牌（外径 0.78 m）
    sp_y = -477.85
    sp_z = z_beam_ctr + 0.02
    sp_x = gx + 0.155
    _add_disc_x(mb_back, (sp_x - 0.012, sp_y, sp_z), 0.39, 0.022, segs=40)
    _add_disc_x(mb_white, (sp_x + 0.002, sp_y, sp_z), 0.39, 0.010, segs=40)
    _add_ring_x(mb_red, sp_x + 0.010, sp_y, sp_z, 0.292, 0.376, 0.012, segs=40)
    _add_disc_x(mb_white, (sp_x + 0.008, sp_y, sp_z), 0.296, 0.010, segs=40)
    mb_bezel.add_glyph_text(
        _safe_glyph_text(C.GANTRY_SPEED_LIMIT),
        (sp_x + 0.016, sp_y, sp_z),
        tx_ax,
        ty_ax,
        tz_ax,
        char_height=0.39,
        depth=0.010,
        spacing=1.08,
    )
    mb_steel.add_cylinder((gx, sp_y, z_low), (gx + 0.13, sp_y, sp_z - 0.15), 0.022, segs=10)
    mb_steel.add_cylinder((gx, sp_y, z_high), (gx + 0.13, sp_y, sp_z + 0.15), 0.022, segs=10)

    # 横梁顶部与前端 5 组抓拍相机 + 矩形补光灯头
    cam_ys = (-478.75, -479.48, -480.22, -480.96, -481.66)
    for idx, cy in enumerate(cam_ys):
        # 上部斜支架与抓拍相机
        mb_steel.add_cylinder((gx, cy, z_high), (gx + 0.10, cy, z_high + 0.24), 0.018, segs=8)
        cam_pos = (gx + 0.18, cy, z_high + 0.24)
        mb_silver.add_box(cam_pos, (0.30, 0.13, 0.12), pitch=0.22)
        mb_bezel.add_box((cam_pos[0] + 0.155, cy, cam_pos[2] - 0.032), (0.04, 0.09, 0.08), pitch=0.22)
        mb_silver.add_box((cam_pos[0] + 0.06, cy, cam_pos[2] + 0.072), (0.28, 0.155, 0.018), pitch=0.22)
        # 下挂矩形补光灯（错位避免遮挡）
        fy = cy + (0.20 if idx < 4 else -0.20)
        fz = z_low - 0.16
        mb_steel.add_cylinder((gx, fy, z_low), (gx + 0.08, fy, fz), 0.016, segs=8)
        mb_silver.add_box((gx + 0.13, fy, fz), (0.11, 0.22, 0.17), pitch=0.18)
        mb_lens.add_box((gx + 0.188, fy, fz - 0.010), (0.018, 0.18, 0.13), pitch=0.18)

    return _finalize_store(store, col, smooth)


# ---------------------------------------------------------------------------
# 2. 桥前双列红棕木条反光花箱（14 + 2 = 16 只）
# ---------------------------------------------------------------------------

def _add_single_planter(
    mb_wood: geom.MeshBuilder,
    mb_refl: geom.MeshBuilder,
    mb_feet: geom.MeshBuilder,
    mb_soil: geom.MeshBuilder,
    mb_stems: geom.MeshBuilder,
    mb_hedge: geom.MeshBuilder,
    mb_hedge_warm: geom.MeshBuilder,
    px: float,
    py: float,
    seed: int,
) -> None:
    from mathutils import Euler

    length_x, width_y, height_z = C.PLANTER_SIZE  # 1.30, 0.52, 0.68
    z0 = C.road_z(px, py) - 0.012
    hx, hy = 0.5 * length_x, 0.5 * width_y

    # 4 只贴地橡胶垫脚
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            mb_feet.add_box((px + sx * (hx - 0.10), py + sy * (hy - 0.08), z0 + 0.03), (0.14, 0.10, 0.06))

    # 内缩深暗芯体（提供板条凹缝真实阴影）
    core_z0 = z0 + 0.055
    core_h = height_z - 0.105
    mb_soil.add_box((px, py, core_z0 + 0.5 * core_h), (length_x - 0.056, width_y - 0.056, core_h))

    # 6 层真实水平错缝红木板条（四面立体凸起）
    n_slats = 6
    slat_pitch = (height_z - 0.115) / n_slats
    slat_h = slat_pitch - 0.013
    slat_t = 0.024
    for i in range(n_slats):
        sz = core_z0 + slat_pitch * (i + 0.5)
        mb_wood.add_box((px, py - hy + 0.5 * slat_t, sz), (length_x, slat_t, slat_h))
        mb_wood.add_box((px, py + hy - 0.5 * slat_t, sz), (length_x, slat_t, slat_h))
        mb_wood.add_box((px - hx + 0.5 * slat_t, py, sz), (slat_t, width_y - 2.0 * slat_t, slat_h))
        mb_wood.add_box((px + hx - 0.5 * slat_t, py, sz), (slat_t, width_y - 2.0 * slat_t, slat_h))

    # 顶部厚木压边收口框
    rim_z = z0 + height_z - 0.028
    mb_wood.add_box((px, py - hy + 0.022, rim_z), (length_x + 0.028, 0.062, 0.056))
    mb_wood.add_box((px, py + hy - 0.022, rim_z), (length_x + 0.028, 0.062, 0.056))
    mb_wood.add_box((px - hx + 0.022, py, rim_z), (0.062, width_y + 0.028, 0.056))
    mb_wood.add_box((px + hx - 0.022, py, rim_z), (0.062, width_y + 0.028, 0.056))

    # 四角红白 45° 斜纹反光防撞包角（宽 0.09 m 贯通箱高）
    band_w = 0.092
    band_t = 0.018
    band_h = height_z - 0.055
    band_zc = z0 + 0.055 + 0.5 * band_h
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            cx = px + sx * (hx + 0.004)
            cy = py + sy * (hy + 0.004)
            mb_refl.add_box((cx - sx * (0.5 * band_w), cy, band_zc), (band_w, band_t, band_h))
            mb_refl.add_box((cx, cy - sy * (0.5 * band_w), band_zc), (band_t, band_w, band_h))

    # 顶部培养土床
    mb_soil.add_box((px, py, z0 + height_z - 0.055), (length_x - 0.09, width_y - 0.09, 0.06))

    # 细木枝骨架 + 每箱 240 片细碎交叉棱叶卡片（饱满微隆修剪矩形灌木冠，彻底消灭绿气球）
    rng = random.Random(seed)
    base_z = z0 + height_z - 0.03

    for i in range(18):
        su = rng.uniform(-0.50, 0.50)
        sv = rng.uniform(-0.17, 0.17)
        sh = rng.uniform(0.16, 0.30)
        tilt_x = rng.uniform(-0.10, 0.10)
        tilt_y = rng.uniform(-0.08, 0.08)
        mb_stems.add_cylinder(
            (px + su * 0.85, py + sv * 0.85, base_z - 0.02),
            (px + su + tilt_x, py + sv + tilt_y, base_z + sh),
            0.011,
            0.005,
            segs=5,
        )

    def _emit_leaf_card(mb: geom.MeshBuilder, center: Vector, rot_m: Matrix, w: float, ln: float, fold: float) -> None:
        hw, hl = 0.5 * w, 0.5 * ln
        pts = (
            Vector((0.0, -hl, -fold * 0.25)),
            Vector((hw, -hl * 0.08, fold)),
            Vector((0.0, hl, -fold * 0.40)),
            Vector((-hw, -hl * 0.08, fold)),
        )
        vs = [mb.bm.verts.new(center + (rot_m @ p)) for p in pts]
        for tri, uvs in (
            ((vs[0], vs[1], vs[2]), ((0.5, 0.0), (1.0, 0.45), (0.5, 1.0))),
            ((vs[0], vs[2], vs[3]), ((0.5, 0.0), (0.5, 1.0), (0.0, 0.45))),
        ):
            try:
                f = mb.bm.faces.new(tri)
            except ValueError:
                continue
            f.smooth = False
            for loop, uv in zip(f.loops, uvs):
                loop[mb.uv_layer].uv = uv

    n_leaves = 380
    for k in range(n_leaves):
        # 修剪矩形灌木冠：略微溢出花箱压边（X ±0.64, Y ±0.285），顶面柔和微隆
        if k < int(n_leaves * 0.72):
            u = rng.uniform(-0.62, 0.62)
            v = rng.uniform(-0.275, 0.275)
            dome = max(0.0, 1.0 - (u / 0.78) ** 4 - (v / 0.36) ** 4)
            cz = base_z + 0.03 + (0.29 + 0.10 * dome) * (rng.random() ** 0.50)
        else:
            # 沿箱口四周垂溢的细碎边缘叶，自然柔化木箱硬顶沿
            edge_sel = k % 4
            if edge_sel in (0, 1):
                u = rng.uniform(-0.65, 0.65)
                v = (0.275 if edge_sel == 0 else -0.275) + rng.uniform(-0.045, 0.045)
            else:
                u = (0.64 if edge_sel == 2 else -0.64) + rng.uniform(-0.045, 0.045)
                v = rng.uniform(-0.26, 0.26)
            cz = base_z + rng.uniform(-0.02, 0.26)
        leaf_l = rng.uniform(0.055, 0.115)
        leaf_w = rng.uniform(0.036, 0.068)
        fold = leaf_l * rng.uniform(0.10, 0.20)
        rot_m = Euler((rng.uniform(-0.95, 0.95), rng.uniform(-0.95, 0.95), rng.uniform(0.0, math.tau)), "XYZ").to_matrix()
        target_mb = mb_hedge if rng.random() < 0.72 else mb_hedge_warm
        _emit_leaf_card(target_mb, Vector((px + u, py + v, cz)), rot_m, leaf_w, leaf_l, fold)


def build_planters(
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
) -> list[bpy.types.Object]:
    store: dict[str, geom.MeshBuilder] = {}
    smooth: set[str] = set()

    mb_wood = _get_mb(store, "TS_ZE_SF_Planter_Wood", mats, "wood_planter_red")
    mb_refl = _get_mb(store, "TS_ZE_SF_Planter_Reflective", mats, "reflective_red_white")
    mb_feet = _get_mb(store, "TS_ZE_SF_Planter_Feet", mats, "rubber_base_black")
    mb_soil = _get_mb(store, "TS_ZE_SF_Planter_Soil", mats, "soil_bed")
    mb_stems = _get_mb(store, "TS_ZE_SF_Planter_Stems", mats, "bark_natural")
    mb_hedge = _get_mb(store, "TS_ZE_SF_Planter_Hedge", mats, "foliage_hedge")
    mb_hedge_warm = _get_mb(store, "TS_ZE_SF_Planter_HedgeWarm", mats, "foliage_broadleaf_a")

    idx = 0
    for px, ys, yn in C.PLANTER_PAIRS:
        _add_single_planter(mb_wood, mb_refl, mb_feet, mb_soil, mb_stems, mb_hedge, mb_hedge_warm, px, ys, 100 + idx)
        idx += 1
        _add_single_planter(mb_wood, mb_refl, mb_feet, mb_soil, mb_stems, mb_hedge, mb_hedge_warm, px, yn, 100 + idx)
        idx += 1

    # 南侧 X=690, 696 斑马线旁补 2 只同类花箱（内移 +3.05 m 避让南侧白拱护栏）
    for extra_x in (690.0, 696.0):
        ey = C.kerb_south_y(extra_x) + 3.05
        _add_single_planter(mb_wood, mb_refl, mb_feet, mb_soil, mb_stems, mb_hedge, mb_hedge_warm, extra_x, ey, 200 + idx)
        idx += 1

    return _finalize_store(store, col, smooth)


# ---------------------------------------------------------------------------
# 3. 机非白色拱形隔离护栏 + 荧光黄绿水滴形反光防撞柱
# ---------------------------------------------------------------------------

def _add_teardrop_bollard(
    mb_yg: geom.MeshBuilder,
    mb_base: geom.MeshBuilder,
    mb_badge: geom.MeshBuilder,
    mb_white: geom.MeshBuilder,
    bx: float,
    by: float,
    is_blue: bool,
) -> None:
    z0 = C.road_z(bx, by) - 0.010
    # 黑色重型八角橡胶底座
    mb_base.add_cylinder((bx, by, z0), (bx, by, z0 + 0.095), 0.195, 0.155, segs=8)
    # 荧光黄绿水滴/圆顶板式本体（总高 0.95 m，正面朝 +X/-X）
    pts_yz: list[tuple[float, float]] = [
        (by - 0.115, z0 + 0.08),
        (by + 0.115, z0 + 0.08),
        (by + 0.158, z0 + 0.44),
        (by + 0.175, z0 + 0.68),
    ]
    n_arc = 11
    for i in range(n_arc + 1):
        ang = i * math.pi / n_arc
        pts_yz.append((by + 0.175 * math.cos(ang), z0 + 0.775 + 0.175 * math.sin(ang)))
    pts_yz.extend([
        (by - 0.158, z0 + 0.44),
    ])
    _add_extruded_profile_x(mb_yg, pts_yz, bx - 0.048, bx + 0.048, uv_scale=1.5)

    # 双侧顶部精细圆标贴片（北蓝南红，缩小去卡通眼球感）
    for side_x in (-1.0, 1.0):
        fx = bx + side_x * 0.052
        _add_disc_x(mb_white, (fx, by, z0 + 0.74), 0.088, 0.008, segs=24)
        _add_disc_x(mb_badge, (fx + side_x * 0.004, by, z0 + 0.74), 0.078, 0.008, segs=24)
        if not is_blue:
            # 禁止驶入细白杠
            mb_white.add_box((fx + side_x * 0.009, by, z0 + 0.74), (0.008, 0.106, 0.024))
        else:
            # 细白环提示
            _add_ring_x(mb_white, fx + side_x * 0.009, by, z0 + 0.74, 0.044, 0.056, 0.008, segs=20)
        # 下方利落纤细白色反光竖条
        mb_white.add_box((fx, by, z0 + 0.37), (0.008, 0.032, 0.36))


def build_arch_fences(
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
) -> list[bpy.types.Object]:
    store: dict[str, geom.MeshBuilder] = {}
    smooth = {
        "TS_ZE_SF_ArchFence_Arches",
        "TS_ZE_SF_Bollard_BadgeBlue",
        "TS_ZE_SF_Bollard_BadgeRed",
        "TS_ZE_SF_Bollard_White",
    }

    mb_rail = _get_mb(store, "TS_ZE_SF_ArchFence_Rails", mats, "fence_white_arch")
    mb_arch = _get_mb(store, "TS_ZE_SF_ArchFence_Arches", mats, "fence_white_arch")
    mb_base = _get_mb(store, "TS_ZE_SF_ArchFence_Bases", mats, "rubber_base_black")
    mb_yg = _get_mb(store, "TS_ZE_SF_Bollard_Body", mats, "reflective_yellow_green")
    mb_blue = _get_mb(store, "TS_ZE_SF_Bollard_BadgeBlue", mats, "sign_blue")
    mb_red = _get_mb(store, "TS_ZE_SF_Bollard_BadgeRed", mats, "sign_red")
    mb_white = _get_mb(store, "TS_ZE_SF_Bollard_White", mats, "sign_white")

    def build_side(segments: Sequence[tuple[float, float]], is_north: bool) -> None:
        y_fn = (lambda x: C.kerb_north_y(x) - 2.45) if is_north else (lambda x: C.kerb_south_y(x) + 2.45)
        for seg_x0, seg_x1 in segments:
            length = seg_x1 - seg_x0
            n_panels = max(1, int(round(length / 2.20)))
            panel_dx = length / n_panels
            xs = [seg_x0 + i * panel_dx for i in range(n_panels + 1)]
            # 立柱与黑色重型橡胶底座
            for px in xs:
                py = y_fn(px)
                pz = C.road_z(px, py)
                mb_base.add_box((px, py, pz + 0.025), (0.34, 0.24, 0.07))
                mb_base.add_box((px, py, pz + 0.075), (0.22, 0.14, 0.045))
                mb_rail.add_box((px, py, pz + 0.455), (0.062, 0.062, 0.77))
                mb_base.add_box((px, py, pz + 0.85), (0.070, 0.070, 0.024))
            # 各片底横梁与 7 个连续半圆倒 U 拱形竖杆
            for i in range(n_panels):
                xa, xb = xs[i], xs[i + 1]
                ya, yb = y_fn(xa), y_fn(xb)
                za, zb = C.road_z(xa, ya), C.road_z(xb, yb)
                xm, ym = 0.5 * (xa + xb), 0.5 * (ya + yb)
                zm = 0.5 * (za + zb)
                yaw = math.atan2(yb - ya, xb - xa)
                pitch = -math.atan2(zb - za, math.hypot(xb - xa, yb - ya))
                span = math.hypot(xb - xa, yb - ya)
                mb_rail.add_box((xm, ym, zm + 0.18), (span, 0.038, 0.046), yaw=yaw, pitch=pitch)
                # 7 个倒 U 拱
                n_arches = 7
                inner_pad = 0.06
                arch_pitch = (span - 2.0 * inner_pad) / n_arches
                arch_hw = 0.40 * arch_pitch
                for k in range(n_arches):
                    t_c = (inner_pad + (k + 0.5) * arch_pitch) / span
                    u0 = t_c - arch_hw / span
                    u1 = t_c + arch_hw / span
                    pts = []
                    x_l, y_l, z_l = xa + u0 * (xb - xa), ya + u0 * (yb - ya), za + u0 * (zb - za)
                    x_r, y_r, z_r = xa + u1 * (xb - xa), ya + u1 * (yb - ya), za + u1 * (zb - za)
                    pts.append((x_l, y_l, z_l + 0.18))
                    arc_steps = 6
                    for s in range(arc_steps + 1):
                        ang = math.pi * (1.0 - s / arc_steps)
                        u_s = t_c + (arch_hw * math.cos(ang)) / span
                        ax = xa + u_s * (xb - xa)
                        ay = ya + u_s * (yb - ya)
                        az = za + u_s * (zb - za) + 0.72 + arch_hw * math.sin(ang)
                        pts.append((ax, ay, az))
                    pts.append((x_r, y_r, z_r + 0.18))
                    mb_arch.add_tube_polyline(pts, 0.0155, segs=6, cap_ends=False)

            # 开口端头配 1 根荧光黄绿水滴反光柱
            end_positions = []
            if seg_x0 > 620.0:
                end_positions.append(seg_x0 - 0.35)
            if seg_x1 < 780.0:
                end_positions.append(seg_x1 + 0.35)
            for ex in end_positions:
                _add_teardrop_bollard(
                    mb_yg,
                    mb_base,
                    mb_blue if is_north else mb_red,
                    mb_white,
                    ex,
                    y_fn(ex),
                    is_blue=is_north,
                )

    build_side(C.ARCH_FENCE_NORTH_SEGMENTS, is_north=True)
    build_side(C.ARCH_FENCE_SOUTH_SEGMENTS, is_north=False)
    return _finalize_store(store, col, smooth)


# ---------------------------------------------------------------------------
# 4. 全段贴地路面标线体系（X = 556..784 m）
# ---------------------------------------------------------------------------

def _add_dashed_ribbon(
    mb: geom.MeshBuilder,
    x0: float,
    x1: float,
    y_fn,
    half_w: float,
    dash_len: float,
    gap_len: float,
    dz: float,
    step: float = 1.0,
) -> None:
    period = dash_len + gap_len
    cur = x0
    while cur < x1 - 0.05:
        d_end = min(x1, cur + dash_len)
        xs = _frange(cur, d_end, step)
        mb.add_ribbon(xs, lambda x, hw=half_w: y_fn(x) - hw, lambda x, hw=half_w: y_fn(x) + hw, C.road_z, dz=dz, thickness=0.0)
        cur += period


def _add_road_arrow(
    mb: geom.MeshBuilder,
    cx: float,
    cy: float,
    heading_west: bool,
    kind: str,
    dz: float = 0.011,
) -> None:
    """贴地白色导向箭头（straight 直行 / merge_left 向左并线）。"""
    sgn = -1.0 if heading_west else 1.0
    if kind == "straight":
        # 箭杆（2.6 m）+ 箭首三角（1.6 m）
        pts_shaft = [
            (cx - sgn * 2.1, cy - 0.16),
            (cx + sgn * 0.5, cy - 0.16),
            (cx + sgn * 0.5, cy + 0.16),
            (cx - sgn * 2.1, cy + 0.16),
        ]
        pts_head = [
            (cx + sgn * 0.45, cy - 0.52),
            (cx + sgn * 2.10, cy),
            (cx + sgn * 0.45, cy + 0.52),
        ]
        _add_flat_poly_road(mb, pts_shaft, dz)
        _add_flat_poly_road(mb, pts_head, dz)
    else:
        # 向左并线箭头（对标 pair_040 右侧并入左侧车道）
        side_dir = -1.0 if heading_west else 1.0
        pts_shaft = [
            (cx - sgn * 1.9, cy - side_dir * 0.55 - 0.15),
            (cx + sgn * 0.5, cy + side_dir * 0.35 - 0.15),
            (cx + sgn * 0.5, cy + side_dir * 0.35 + 0.15),
            (cx - sgn * 1.9, cy - side_dir * 0.55 + 0.15),
        ]
        pts_head = [
            (cx + sgn * 0.15, cy + side_dir * 0.85),
            (cx + sgn * 1.85, cy + side_dir * 0.80),
            (cx + sgn * 0.72, cy - side_dir * 0.12),
        ]
        _add_flat_poly_road(mb, pts_shaft, dz)
        _add_flat_poly_road(mb, pts_head, dz)


def _add_manhole_cover(
    mb: geom.MeshBuilder,
    mx: float,
    my: float,
) -> None:
    """Ø0.75 m 硬边平贴铸铁圆形检查井盖（总高 0.004..0.007 m，严禁鼓包球面高光）。"""
    z0 = C.road_z(mx, my)
    ux, uy, uz = _road_frame(mx, my, heading_west=True)
    base = Vector((mx, my, z0))
    mb.add_cylinder(base + uz * 0.002, base + uz * 0.005, 0.380, segs=24)
    mb.add_cylinder(base + uz * 0.004, base + uz * 0.007, 0.332, segs=20)
    # 沿当地切平面布置平贴十字防滑筋条
    rot_m = Matrix((
        (ux.x, uy.x, uz.x, 0.0),
        (ux.y, uy.y, uz.y, 0.0),
        (ux.z, uy.z, uz.z, 0.0),
        (0.0, 0.0, 0.0, 1.0),
    ))
    for sx, sy in ((0.56, 0.042), (0.042, 0.56)):
        mat = Matrix.Translation(base + uz * 0.0072) @ rot_m @ Matrix.Diagonal((sx, sy, 0.0020, 1.0))
        ret = bmesh.ops.create_cube(mb.bm, size=1.0, matrix=mat)
        new_verts = set(ret["verts"])
        faces = [f for f in mb.bm.faces if all(v in new_verts for v in f.verts)]
        for f in faces:
            f.normal_update()
        geom._box_project_uv(faces, mb.uv_layer, 2.0)
        mb._closed_faces.extend(faces)


def _is_in_ranges(x: float, ranges: Sequence[tuple[float, float]]) -> bool:
    return any(a <= x <= b for a, b in ranges)


def build_road_markings(
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
) -> list[bpy.types.Object]:
    store: dict[str, geom.MeshBuilder] = {}
    smooth: set[str] = set()

    mb_yel = _get_mb(store, "TS_ZE_SF_Mark_Yellow", mats, "paint_yellow_road")
    mb_wht = _get_mb(store, "TS_ZE_SF_Mark_White", mats, "paint_white_road")
    mb_hump_y = _get_mb(store, "TS_ZE_SF_SpeedBump_Yellow", mats, "paint_yellow_road")
    mb_hump_g = _get_mb(store, "TS_ZE_SF_SpeedBump_Grey", mats, "speed_bump_grey")
    mb_mh = _get_mb(store, "TS_ZE_SF_Mark_Manholes", mats, "cast_iron_grate")

    # 1. 中心黄实/虚线（X = 556..784 m）
    # 桥口衔接段双黄实线（556..576）
    for off in (-0.14, 0.14):
        xs_dbl = _frange(556.0, 576.0, 1.5)
        mb_yel.add_ribbon(
            xs_dbl,
            lambda x, o=off: _yellow_line_y(x) + o - 0.06,
            lambda x, o=off: _yellow_line_y(x) + o + 0.06,
            C.road_z,
            dz=0.007,
        )
    # 桥前单黄实线（576..640，于 sb_gantry_crest 628.0±1.45 断开）及斑马线/减速带前后黄实线（于 sb_pool_east 746.8±1.45 断开）
    solid_yellow_segs = (
        (576.0, 626.55),
        (629.45, 640.0),
        (665.0, 673.4),
        (679.6, 688.0),
        (748.25, 749.9),
    )
    for x0, x1 in solid_yellow_segs:
        xs = _frange(x0, x1, 1.5)
        mb_yel.add_ribbon(xs, lambda x: _yellow_line_y(x) - 0.08, lambda x: _yellow_line_y(x) + 0.08, C.road_z, dz=0.007)
    # 中东段黄虚线（避让 sb_pool_east 与 cw_zhiyuan_west 750.5..755.5）
    for x0, x1 in ((640.0, 665.0), (688.0, 745.35), (756.1, 784.0)):
        _add_dashed_ribbon(mb_yel, x0, x1, _yellow_line_y, half_w=0.075, dash_len=4.0, gap_len=3.5, dz=0.007)

    # 2. 黄线南侧加粗白色方块虚线（对标 pair_015 / 025 / 040 / 045，避开 sb_gantry_crest 西沿 626.6）
    _add_dashed_ribbon(
        mb_wht,
        562.0,
        626.4,
        lambda x: _yellow_line_y(x) - 0.34,
        half_w=0.125,
        dash_len=0.55,
        gap_len=0.55,
        dz=0.007,
        step=0.55,
    )
    for x0, x1 in ((631.0, 671.0), (686.0, 730.0)):
        _add_dashed_ribbon(
            mb_wht,
            x0,
            x1,
            lambda x: _yellow_line_y(x) - 0.30,
            half_w=0.09,
            dash_len=1.20,
            gap_len=1.20,
            dz=0.007,
            step=0.60,
        )

    # 3. 双侧机非白色边实线（避开斑马线与支路开口）
    north_edge_segs = (
        (556.0, 672.5),
        (682.0, 736.5),
        (745.5, 749.5),
        (756.5, 784.0),
    )
    for x0, x1 in north_edge_segs:
        xs = _frange(x0, x1, 2.0)
        mb_wht.add_ribbon(
            xs,
            lambda x: C.kerb_north_y(x) - 2.75 - 0.075,
            lambda x: C.kerb_north_y(x) - 2.75 + 0.075,
            C.road_z,
            dz=0.006,
        )
    south_edge_segs = (
        (556.0, 614.5),
        (623.5, 672.5),
        (680.5, 749.5),
        (756.5, 784.0),
    )
    for x0, x1 in south_edge_segs:
        xs = _frange(x0, x1, 2.0)
        mb_wht.add_ribbon(
            xs,
            lambda x: C.kerb_south_y(x) + 2.75 - 0.075,
            lambda x: C.kerb_south_y(x) + 2.75 + 0.075,
            C.road_z,
            dz=0.006,
        )

    # 4. 3 处斑马线与停止线（C.CROSSWALKS，横向标线统一 y_segs=8 贴合拱冠）
    for cw in C.CROSSWALKS:
        cx0, cx1 = float(cw["x0"]), float(cw["x1"])
        xs_cw = _frange(cx0, cx1, 1.25)
        ym = 0.5 * (cx0 + cx1)
        ys_k = C.kerb_south_y(ym)
        yn_k = C.kerb_north_y(ym)
        if cw["id"] == "cw_jiaosi_west":
            # 避让测速识别区（597.8..611.6）与花箱（620.4），于支路口南翼及北侧边带绘斑马线
            for band_y0, band_y1 in ((ys_k + 0.14, -484.50), (-477.40, yn_k - 0.14)):
                cy = band_y0
                while cy + 0.45 <= band_y1 + 0.02:
                    mb_wht.add_ribbon(xs_cw, cy, cy + 0.45, C.road_z, dz=0.008, y_segs=2)
                    cy += 0.90
            # 停止线
            mb_wht.add_ribbon((cx1 + 1.1, cx1 + 1.48), -480.80, -477.45, C.road_z, dz=0.008, y_segs=8)
            mb_wht.add_ribbon((cx0 - 1.48, cx0 - 1.1), ys_k + 0.14, -484.50, C.road_z, dz=0.008, y_segs=8)
        else:
            cy = ys_k + 0.22
            while cy + 0.45 <= yn_k - 0.20:
                mb_wht.add_ribbon(xs_cw, cy, cy + 0.45, C.road_z, dz=0.008, y_segs=2)
                cy += 0.90
            y_mid = _yellow_line_y(ym)
            # 双向停止线
            mb_wht.add_ribbon((cx1 + 1.15, cx1 + 1.53), y_mid, yn_k - 2.60, C.road_z, dz=0.008, y_segs=8)
            mb_wht.add_ribbon((cx0 - 1.53, cx0 - 1.15), ys_k + 2.60, y_mid, C.road_z, dz=0.008, y_segs=8)

    # 5. 5 组黄/灰减速带与减速标线（C.SPEED_BUMPS，全启用 y_segs=8 贴合拱冠）
    for sb in C.SPEED_BUMPS:
        bx = float(sb["x"])
        bw = float(sb["w"])
        ys_b = C.kerb_south_y(bx) + 2.55
        yn_b = C.kerb_north_y(bx) - 2.55
        if sb["kind"] == "yellow_stripes":
            n_st = 4
            st_w = 0.36
            gap = (bw - n_st * st_w) / max(1, n_st - 1)
            for i in range(n_st):
                sx0 = bx - 0.5 * bw + i * (st_w + gap)
                mb_yel.add_ribbon((sx0, sx0 + st_w), ys_b, yn_b, C.road_z, dz=0.008, y_segs=8)
        else:
            # 微隆起 0.032 m 黄灰相间宽幅减速丘（按 8 等分跨幅逐段采样拱冠）
            xs_prof = (
                bx - 0.5 * bw,
                bx - 0.5 * bw + 0.45,
                bx + 0.5 * bw - 0.45,
                bx + 0.5 * bw,
            )
            zs_prof = (0.005, 0.036, 0.036, 0.005)
            n_blks = max(8, int(round((yn_b - ys_b) / 0.55)))
            blk_w = (yn_b - ys_b) / n_blks
            for idx_blk in range(n_blks):
                y0_blk = ys_b + idx_blk * blk_w
                y1_blk = ys_b + (idx_blk + 1) * blk_w
                target = mb_hump_y if idx_blk % 2 == 0 else mb_hump_g
                _add_thick_quad_strip_road(target, xs_prof, y0_blk, y1_blk, zs_prof, uv_scale=1.0)

    # 6. 桥前「测速识别区」收窄北移西调黄色矩形框与竖排大字（X = 597.8..611.6 m，t=40s 完整 5 字入画）
    # 实测底本 校园车行道 在坡顶 X=588..616 比 ROAD_PROFILE_2M 略高 +7..+20.4 mm，平贴标线统一取 dz=0.025（visible_shadow=False 零暗影）
    sz_x0, sz_x1 = 597.8, 611.6  # 13.8 m 长
    box_half_w = 1.22  # 2.44 m 宽
    line_w = 0.20
    box_y_off = 1.38  # 与中心黄线留出 ~0.76 m 清晰沥青缝
    xs_box = _frange(sz_x0, sz_x1, 1.38)
    for side in (-1.0, 1.0):
        off_c = box_y_off + side * (box_half_w - 0.5 * line_w)
        mb_yel.add_ribbon(
            xs_box,
            lambda x, o=off_c: C.road_center_y(x) + o - 0.5 * line_w,
            lambda x, o=off_c: C.road_center_y(x) + o + 0.5 * line_w,
            C.road_z,
            dz=0.025,
            y_segs=2,
        )
    for end_x0, end_x1 in ((sz_x0, sz_x0 + line_w), (sz_x1 - line_w, sz_x1)):
        em = 0.5 * (end_x0 + end_x1)
        ec = C.road_center_y(em) + box_y_off
        mb_yel.add_ribbon((end_x0, end_x1), ec - box_half_w, ec + box_half_w, C.road_z, dz=0.025, y_segs=8)

    # 框内竖排 5 字（平贴零厚度防浮空暗影；面向东来车正向可读：测→速→识→别→区）
    sz_chars = C.SPEED_ZONE_TEXT
    char_xs = (599.55, 602.13, 604.70, 607.28, 609.85)
    for ch, cx in zip(sz_chars, char_xs):
        cy = C.road_center_y(cx) + box_y_off
        ux, uy, uz = _road_frame(cx, cy, heading_west=True)
        cz = C.road_z(cx, cy) + 0.025
        mb_yel.add_glyph_text(ch, (cx, cy, cz), ux, uy, uz, char_height=1.50, depth=0.0, spacing=1.0)

    # 框西/东侧白色直行与并线箭头
    _add_road_arrow(mb_wht, 594.8, C.road_center_y(594.8) + box_y_off, heading_west=True, kind="straight", dz=0.025)
    _add_road_arrow(mb_wht, 621.5, C.road_center_y(621.5) + box_y_off, heading_west=True, kind="merge_left", dz=0.025)
    for ax in (636.0, 668.0, 724.0, 741.8, 770.0):
        _add_road_arrow(mb_wht, ax, _yellow_line_y(ax) + 1.65, heading_west=True, kind="straight", dz=0.020)

    # 桥口左（南/东行）车道 X=588..602 黄字「减速慢行」（南移至 yc-2.40 与白方块虚线净距 >0.50 m）
    slow_xs = (599.2, 596.0, 592.8, 589.6)
    for ch, cx in zip("行慢速减", slow_xs):
        cy = C.road_center_y(cx) - 2.40
        ux, uy, uz = _road_frame(cx, cy, heading_west=False)
        cz = C.road_z(cx, cy) + 0.025
        mb_yel.add_glyph_text(ch, (cx, cy, cz), ux, uy, uz, char_height=1.25, depth=0.0, spacing=1.0)

    # 7. 非机动车道简笔双横道与导向短箭（北/南边带轻量标识）
    for bx in (645.0, 706.0, 748.0):
        ny_b = C.kerb_north_y(bx) - 1.25
        _add_flat_poly_road(
            mb_wht,
            [(bx + 0.8, ny_b - 0.14), (bx - 0.8, ny_b), (bx + 0.8, ny_b + 0.14)],
            dz=0.006,
        )
        sy_b = C.kerb_south_y(bx) + 1.25
        _add_flat_poly_road(
            mb_wht,
            [(bx - 0.8, sy_b - 0.14), (bx + 0.8, sy_b), (bx - 0.8, sy_b + 0.14)],
            dz=0.006,
        )

    # 8. 12 处圆形铸铁检查井盖（Ø0.75 m，对齐实拍常见位）
    manholes = (
        (566.5, -482.3),
        (591.2, -482.6),
        (615.2, -482.4),
        (636.8, -482.2),
        (652.4, -478.6),
        (666.5, -483.1),
        (682.2, -483.8),
        (701.5, -478.5),
        (719.0, -482.9),
        (736.0, -479.0),
        (753.2, -483.2),
        (772.0, -478.4),
    )
    for mx, my in manholes:
        _add_manhole_cover(mb_mh, mx, my)

    objs = _finalize_store(store, col, smooth)
    # 全部平贴路面标线、文字、减速带与井盖统一关闭阴影投射，彻底消灭 3D 贴片浮空黑影
    for ob in objs:
        ob.visible_shadow = False
    return objs


# ---------------------------------------------------------------------------
# 5. 白色弯臂高杆 LED 路灯（16 杆）
# ---------------------------------------------------------------------------

def build_street_lamps(
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
) -> list[bpy.types.Object]:
    store: dict[str, geom.MeshBuilder] = {}
    smooth = {"TS_ZE_SF_Lamp_Poles"}

    mb_pole = _get_mb(store, "TS_ZE_SF_Lamp_Poles", mats, "gantry_white_steel")
    mb_head = _get_mb(store, "TS_ZE_SF_Lamp_Housings", mats, "lamp_housing_silver")
    mb_lens = _get_mb(store, "TS_ZE_SF_Lamp_Lenses", mats, "lamp_lens")

    for lamp in C.STREET_LAMPS:
        lx = float(lamp["x"])
        is_north = lamp["side"] == "north"
        y_kerb = C.kerb_north_y(lx) if is_north else C.kerb_south_y(lx)
        out_dir = 1.0 if is_north else -1.0
        in_dir = -out_dir  # 悬臂伸向车行道
        ly = y_kerb + out_dir * 0.45
        z0 = C.road_z(lx, y_kerb) + C.KERB_HEIGHT

        # 法兰底座 + 锥形细白钢杆 + 弯臂折线
        mb_pole.add_cylinder((lx, ly, z0 - 0.10), (lx, ly, z0 + 0.05), 0.21, segs=16)
        mb_pole.add_cylinder((lx, ly, z0 + 0.05), (lx, ly, z0 + 0.48), 0.14, 0.102, segs=12)
        mb_pole.add_cylinder((lx, ly, z0 + 0.48), (lx, ly, z0 + 7.20), 0.095, 0.048, segs=14)
        for ang_deg in (45, 135, 225, 315):
            ang = math.radians(ang_deg)
            mb_head.add_cylinder(
                (lx + 0.16 * math.cos(ang), ly + 0.16 * math.sin(ang), z0 + 0.05),
                (lx + 0.16 * math.cos(ang), ly + 0.16 * math.sin(ang), z0 + 0.095),
                0.014,
                segs=6,
            )

        arm_pts = []
        arm_radii = []
        n_arc = 11
        for i in range(n_arc + 1):
            t = i / n_arc
            reach = 1.90 * t
            # 先顺滑上扬再趋平悬挑
            dz_arm = 1.55 * (1.0 - (1.0 - t) ** 2.2)
            arm_pts.append((lx, ly + in_dir * reach, z0 + 7.20 + dz_arm))
            arm_radii.append(0.048 + (0.031 - 0.048) * t)
        mb_pole.add_tube_polyline(arm_pts, arm_radii, segs=12, cap_ends=True)

        # 扁平流线银灰 LED 灯头与乳白灯罩
        tip_y = ly + in_dir * 2.02
        tip_z = z0 + 8.76
        tilt = -0.10 * in_dir  # 略微仰向路面中央
        mb_head.add_box((lx, tip_y, tip_z), (0.26, 0.58, 0.078), roll=tilt)
        mb_head.add_box((lx, tip_y - in_dir * 0.06, tip_z + 0.046), (0.18, 0.36, 0.024), roll=tilt)
        mb_lens.add_box((lx, tip_y + in_dir * 0.03, tip_z - 0.042), (0.19, 0.44, 0.020), roll=tilt)

    return _finalize_store(store, col, smooth)


# ---------------------------------------------------------------------------
# 6. 沿线交通标志牌与市政小品
# ---------------------------------------------------------------------------

def build_signs_and_props(
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
) -> list[bpy.types.Object]:
    store: dict[str, geom.MeshBuilder] = {}
    smooth = {
        "TS_ZE_SF_Sign_Poles",
        "TS_ZE_SF_Sign_Red",
        "TS_ZE_SF_Sign_White",
        "TS_ZE_SF_Sign_Back",
        "TS_ZE_SF_Prop_Hydrant",
        "TS_ZE_SF_Prop_CctvPole",
    }

    mb_pole = _get_mb(store, "TS_ZE_SF_Sign_Poles", mats, "gantry_white_steel")
    mb_blue = _get_mb(store, "TS_ZE_SF_Sign_Blue", mats, "sign_blue")
    mb_yel = _get_mb(store, "TS_ZE_SF_Sign_Yellow", mats, "sign_yellow")
    mb_wht = _get_mb(store, "TS_ZE_SF_Sign_White", mats, "sign_white")
    mb_red = _get_mb(store, "TS_ZE_SF_Sign_Red", mats, "sign_red")
    mb_grn = _get_mb(store, "TS_ZE_SF_Sign_Green", mats, "sign_green")
    mb_back = _get_mb(store, "TS_ZE_SF_Sign_Back", mats, "sign_back_grey")
    mb_blk = _get_mb(store, "TS_ZE_SF_Sign_Black", mats, "led_bezel_black")

    mb_ss = _get_mb(store, "TS_ZE_SF_Prop_Stainless", mats, "stainless_steel")
    mb_rub = _get_mb(store, "TS_ZE_SF_Prop_Base", mats, "rubber_base_black")
    mb_hyd = _get_mb(store, "TS_ZE_SF_Prop_Hydrant", mats, "hydrant_red")
    mb_post = _get_mb(store, "TS_ZE_SF_Prop_Postbox", mats, "postbox_green")
    mb_kerb = _get_mb(store, "TS_ZE_SF_Prop_Footings", mats, "concrete_kerb")
    mb_cctv_p = _get_mb(store, "TS_ZE_SF_Prop_CctvPole", mats, "gantry_white_steel")
    mb_cctv_b = _get_mb(store, "TS_ZE_SF_Prop_CctvBox", mats, "control_box_grey")
    mb_cctv_s = _get_mb(store, "TS_ZE_SF_Prop_CctvCam", mats, "lamp_housing_silver")

    tx_ax = (0.0, 1.0, 0.0)
    ty_ax = (0.0, 0.0, 1.0)
    tz_ax = (1.0, 0.0, 0.0)

    # 10 面沿线交通标志牌（全部面向 +X 东来车）
    for sgn in C.SIGNS:
        sx = float(sgn["x"])
        is_north = sgn["side"] == "north"
        y_kerb = C.kerb_north_y(sx) if is_north else C.kerb_south_y(sx)
        sy = y_kerb + (0.55 if is_north else -0.55)
        z0 = C.road_z(sx, y_kerb) + C.KERB_HEIGHT
        style = sgn["style"]
        fx = sx + 0.056

        if style == "yellow_double":
            mb_pole.add_cylinder((sx, sy, z0 - 0.12), (sx, sy, z0 + 3.05), 0.036, segs=14)
            _add_pole_clamp_bands(mb_pole, sx, sy, 0.036, (z0 + 2.28, z0 + 2.86))
            zc = z0 + 2.57
            mb_back.add_box((fx - 0.015, sy, zc), (0.014, 0.56, 0.96))
            mb_yel.add_box((fx, sy, zc), (0.016, 0.56, 0.96))
            # 上方：注意行人三角形警告牌
            _add_triangle_outline_x(mb_blk, fx + 0.012, sy, zc + 0.21, side=0.42, line_w=0.028, thickness=0.010)
            _add_pedestrian_icon_x(mb_blk, fx + 0.014, sy, zc + 0.16, scale=0.68, thickness=0.010)
            # 下方：慢三角形警告牌
            _add_triangle_outline_x(mb_blk, fx + 0.012, sy, zc - 0.24, side=0.42, line_w=0.028, thickness=0.010)
            mb_blk.add_glyph_text(
                _safe_glyph_text("慢"),
                (fx + 0.014, sy, zc - 0.285),
                tx_ax,
                ty_ax,
                tz_ax,
                char_height=0.165,
                depth=0.008,
            )

        elif style == "blue_tall":
            mb_pole.add_cylinder((sx, sy, z0 - 0.12), (sx, sy, z0 + 3.25), 0.038, segs=14)
            _add_pole_clamp_bands(mb_pole, sx, sy, 0.038, (z0 + 2.25, z0 + 2.95))
            zc = z0 + 2.62
            pw, ph = 0.52, 1.12
            mb_back.add_box((fx - 0.015, sy, zc), (0.014, pw, ph))
            mb_blue.add_box((fx, sy, zc), (0.018, pw, ph))
            # 白色细边框
            for off_z in (-0.5 * ph + 0.035, 0.5 * ph - 0.035):
                mb_wht.add_box((fx + 0.012, sy, zc + off_z), (0.008, pw - 0.05, 0.020))
            for off_y in (-0.5 * pw + 0.035, 0.5 * pw - 0.035):
                mb_wht.add_box((fx + 0.012, sy + off_y, zc), (0.008, 0.020, ph - 0.05))
            # 两列竖排白字：右列「注意减速」、左列「路口来车」
            col_r = _safe_glyph_text(sgn["lines"][0])
            col_l = _safe_glyph_text(sgn["lines"][1])
            if col_r:
                mb_wht.add_glyph_text(col_r, (fx + 0.012, sy + 0.115, zc), tx_ax, ty_ax, tz_ax, char_height=0.19, depth=0.008, vertical=True, spacing=1.10)
            if col_l:
                mb_wht.add_glyph_text(col_l, (fx + 0.012, sy - 0.115, zc), tx_ax, ty_ax, tz_ax, char_height=0.19, depth=0.008, vertical=True, spacing=1.10)

        elif style == "blue_rect":
            mb_pole.add_cylinder((sx, sy, z0 - 0.12), (sx, sy, z0 + 2.86), 0.034, segs=14)
            _add_pole_clamp_bands(mb_pole, sx, sy, 0.034, (z0 + 2.40, z0 + 2.74))
            zc = z0 + 2.57
            pw, ph = 0.56, 0.56
            mb_back.add_box((fx - 0.015, sy, zc), (0.014, pw, ph))
            mb_blue.add_box((fx, sy, zc), (0.016, pw, ph))
            for off_z in (-0.5 * ph + 0.03, 0.5 * ph - 0.03):
                mb_wht.add_box((fx + 0.011, sy, zc + off_z), (0.008, pw - 0.04, 0.018))
            for off_y in (-0.5 * pw + 0.03, 0.5 * pw - 0.03):
                mb_wht.add_box((fx + 0.011, sy + off_y, zc), (0.008, 0.018, ph - 0.04))
            if sgn["id"] == "sgn_south_nowrong":
                # 禁止逆行图标（无缺失字符：白「禁止」+ 白箭头 + 红斜杠）
                mb_wht.add_glyph_text(
                    _safe_glyph_text("禁止"),
                    (fx + 0.012, sy, zc + 0.14),
                    tx_ax,
                    ty_ax,
                    tz_ax,
                    char_height=0.145,
                    depth=0.008,
                    spacing=1.08,
                )
                mb_wht.add_glyph_text(
                    _safe_glyph_text("↑"),
                    (fx + 0.012, sy, zc - 0.10),
                    tx_ax,
                    ty_ax,
                    tz_ax,
                    char_height=0.22,
                    depth=0.008,
                )
                mb_red.add_box((fx + 0.022, sy, zc - 0.10), (0.008, 0.28, 0.036), roll=0.78)
            else:
                # 标准人行横道白三角 + 黑行人过街图案
                tri_pts = [
                    (sy, zc + 0.20),
                    (sy - 0.22, zc - 0.18),
                    (sy + 0.22, zc - 0.18),
                ]
                _add_extruded_profile_x(mb_wht, tri_pts, fx + 0.008, fx + 0.016)
                _add_pedestrian_icon_x(mb_blk, fx + 0.018, sy, zc - 0.055, scale=0.76, thickness=0.010)

        elif style == "red_ban":
            mb_pole.add_cylinder((sx, sy, z0 - 0.12), (sx, sy, z0 + 2.86), 0.034, segs=14)
            _add_pole_clamp_bands(mb_pole, sx, sy, 0.034, (z0 + 2.40, z0 + 2.74))
            zc = z0 + 2.57
            _add_disc_x(mb_back, (fx - 0.013, sy, zc), 0.30, 0.016, segs=32)
            _add_disc_x(mb_wht, (fx, sy, zc), 0.30, 0.012, segs=32)
            if "驶入" in "".join(sgn["lines"]):
                _add_disc_x(mb_red, (fx + 0.009, sy, zc), 0.282, 0.010, segs=32)
                mb_wht.add_box((fx + 0.017, sy, zc), (0.008, 0.38, 0.10))
            else:
                _add_ring_x(mb_red, fx + 0.009, sy, zc, 0.232, 0.292, 0.012, segs=32)
                # 黑右转弯箭 + 红斜杠
                mb_blk.add_box((fx + 0.014, sy - 0.06, zc - 0.04), (0.008, 0.052, 0.20))
                mb_blk.add_box((fx + 0.014, sy + 0.03, zc + 0.055), (0.008, 0.18, 0.052))
                _add_extruded_profile_x(
                    mb_blk,
                    [(sy + 0.08, zc + 0.12), (sy + 0.165, zc + 0.055), (sy + 0.08, zc - 0.01)],
                    fx + 0.010,
                    fx + 0.018,
                )
                mb_red.add_box((fx + 0.021, sy, zc), (0.009, 0.49, 0.046), roll=-0.785)

        elif style == "green_guide":
            mb_pole.add_cylinder((sx, sy, z0 - 0.10), (sx, sy, z0 + 2.28), 0.030, segs=12)
            zc = z0 + 2.04
            pw, ph = 0.68, 0.42
            mb_back.add_box((fx - 0.014, sy, zc), (0.012, pw, ph))
            mb_grn.add_box((fx, sy, zc), (0.016, pw, ph))
            for off_z in (-0.5 * ph + 0.024, 0.5 * ph - 0.024):
                mb_wht.add_box((fx + 0.010, sy, zc + off_z), (0.006, pw - 0.04, 0.012))
            for off_y in (-0.5 * pw + 0.024, 0.5 * pw - 0.024):
                mb_wht.add_box((fx + 0.010, sy + off_y, zc), (0.006, 0.012, ph - 0.04))
            l0 = _safe_glyph_text(sgn["lines"][0])
            l1 = _safe_glyph_text(sgn["lines"][1])
            if l0:
                mb_wht.add_glyph_text(l0, (fx + 0.011, sy, zc + 0.088), tx_ax, ty_ax, tz_ax, char_height=0.125, depth=0.006, spacing=1.10)
            if l1:
                mb_wht.add_glyph_text(l1, (fx + 0.011, sy, zc - 0.088), tx_ax, ty_ax, tz_ax, char_height=0.125, depth=0.006, spacing=1.10)

    # 市政小品 1：桥头右侧拉丝不锈钢双分类果皮箱（X=593.5, 北人行道）
    bx = 593.5
    by = C.kerb_north_y(bx) + 1.20
    bz = C.road_z(bx, C.kerb_north_y(bx)) + C.KERB_HEIGHT
    mb_rub.add_box((bx, by, bz + 0.035), (0.34, 0.78, 0.075))
    mb_ss.add_box((bx, by, bz + 0.46), (0.36, 0.80, 0.80))
    mb_ss.add_box((bx, by, bz + 0.90), (0.40, 0.84, 0.09))
    mb_blk.add_box((bx + 0.183, by - 0.19, bz + 0.68), (0.020, 0.26, 0.16))
    mb_blk.add_box((bx + 0.183, by + 0.19, bz + 0.68), (0.020, 0.26, 0.16))
    mb_grn.add_box((bx + 0.186, by - 0.19, bz + 0.54), (0.010, 0.24, 0.035))
    mb_blue.add_box((bx + 0.186, by + 0.19, bz + 0.54), (0.010, 0.24, 0.035))

    # 市政小品 2：X=735 北侧红色地上消火栓
    hx = 735.0
    hy = C.kerb_north_y(hx) + 0.65
    hz = C.road_z(hx, C.kerb_north_y(hx)) + C.KERB_HEIGHT
    mb_hyd.add_cylinder((hx, hy, hz - 0.04), (hx, hy, hz + 0.045), 0.155, segs=16)
    mb_hyd.add_cylinder((hx, hy, hz + 0.04), (hx, hy, hz + 0.66), 0.092, 0.088, segs=16)
    mb_hyd.add_cylinder((hx, hy, hz + 0.66), (hx, hy, hz + 0.72), 0.112, 0.075, segs=16)
    mb_hyd.add_cylinder((hx, hy, hz + 0.72), (hx, hy, hz + 0.79), 0.030, segs=6)
    # 两侧出水口与正面大出水口
    mb_hyd.add_cylinder((hx - 0.145, hy, hz + 0.52), (hx + 0.145, hy, hz + 0.52), 0.040, segs=12)
    mb_hyd.add_cylinder((hx, hy, hz + 0.42), (hx, hy - 0.145, hz + 0.42), 0.052, segs=12)

    # 市政小品 3：深绿户外机柜/邮筒（避开 EASTPOOL_ALLEY_X 737..745，置 736.2 北人行道）
    gx = 736.2
    gy = C.kerb_north_y(gx) + 0.85
    gz = C.road_z(gx, C.kerb_north_y(gx)) + C.KERB_HEIGHT
    mb_kerb.add_box((gx, gy, gz + 0.035), (0.48, 0.66, 0.085))
    mb_post.add_box((gx, gy, gz + 0.66), (0.40, 0.58, 1.16))
    mb_post.add_box((gx, gy, gz + 1.26), (0.46, 0.64, 0.055), pitch=0.05)
    mb_ss.add_box((gx + 0.206, gy + 0.16, gz + 0.74), (0.016, 0.028, 0.095))
    for lz in (gz + 0.26, gz + 0.32, gz + 0.38):
        mb_blk.add_box((gx + 0.204, gy - 0.06, lz), (0.010, 0.26, 0.022))

    # 市政小品 4：2 根白色细监控杆（X=625 北侧、X=642 南侧，带枪机/球机与控制箱）
    for cx, is_north in ((625.0, True), (642.0, False)):
        yk = C.kerb_north_y(cx) if is_north else C.kerb_south_y(cx)
        cy = yk + (0.50 if is_north else -0.50)
        in_dir = -1.0 if is_north else 1.0
        cz = C.road_z(cx, yk) + C.KERB_HEIGHT
        mb_cctv_p.add_cylinder((cx, cy, cz - 0.12), (cx, cy, cz + 0.04), 0.14, segs=16)
        mb_cctv_p.add_cylinder((cx, cy, cz + 0.04), (cx, cy, cz + 4.60), 0.054, 0.036, segs=14)
        mb_cctv_b.add_box((cx + 0.15, cy, cz + 2.02), (0.20, 0.28, 0.36))
        _add_pole_clamp_bands(mb_cctv_p, cx, cy, 0.047, (cz + 1.90, cz + 2.14))
        # 顶横臂
        mb_cctv_p.add_cylinder((cx, cy, cz + 4.46), (cx, cy + in_dir * 0.68, cz + 4.46), 0.024, segs=10)
        # 枪机
        cam_y = cy + in_dir * 0.64
        mb_cctv_s.add_box((cx + 0.08, cam_y, cz + 4.58), (0.26, 0.10, 0.095), pitch=0.18)
        mb_blk.add_box((cx + 0.21, cam_y, cz + 4.558), (0.026, 0.075, 0.070), pitch=0.18)
        # 下吊球机
        mb_cctv_s.add_cylinder((cx, cam_y - in_dir * 0.24, cz + 4.46), (cx, cam_y - in_dir * 0.24, cz + 4.30), 0.020, segs=10)
        mb_cctv_s.add_cylinder((cx, cam_y - in_dir * 0.24, cz + 4.30), (cx, cam_y - in_dir * 0.24, cz + 4.18), 0.085, 0.055, segs=14)
        mb_blk.add_cylinder((cx, cam_y - in_dir * 0.24, cz + 4.18), (cx, cam_y - in_dir * 0.24, cz + 4.13), 0.054, 0.022, segs=14)

    return _finalize_store(store, col, smooth)


# ---------------------------------------------------------------------------
# 对外入口
# ---------------------------------------------------------------------------

def build_street_furniture(
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
) -> list[bpy.types.Object]:
    """构建紫荆桥东引道全段道路景物、标线与交安设施并挂入集合 col。"""
    objs: list[bpy.types.Object] = []
    objs.extend(build_speed_gantry(col, mats))
    objs.extend(build_planters(col, mats))
    objs.extend(build_arch_fences(col, mats))
    objs.extend(build_road_markings(col, mats))
    objs.extend(build_street_lamps(col, mats))
    objs.extend(build_signs_and_props(col, mats))
    return objs
