# SPDX-License-Identifier: GPL-3.0-only
"""五山来信 · 启林37栋首层数信/软件学院社区空间独立模型（R3.5 实拍校准），单位为米。

坐标系采用局部建筑米制：X 向右（东向走廊展开）、Y 向室内纵深、Z 向上（室内地面 Z=0.00）。
基于实拍漫游，保留局部空间尺度，未接入全校地形。印刷版面随工程打包。

blender -b --factory-startup --disable-autoexec --python-exit-code 1 \
  -P src/campus/addons/zhanguan_studio.py -- --out Wushan-parts/zhanguan_r35 --preview
"""

import argparse
import json
import math
import os
import sys
from pathlib import Path
import bpy
from mathutils import Vector as V, Matrix

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from kit import forms as f, finish60, props  # noqa: E402
from kit.forms import X, Y, Z  # noqa: E402
from zhanguan import detail, closeup, editable  # noqa: E402


# 核心空间尺度常数（米制，以地面 0.80 m 地砖模数校准，严禁改动空间基准）
ROOM_X0, ROOM_X1 = -3.60, 5.40  # 室内净宽 9.00 m
ROOM_Y0, ROOM_Y1 = 0.00, 8.80  # 室内净深 8.80 m
LIGHT = os.environ.get("ZHANGUAN_LIGHT") == "1"
CEIL_Z = 3.25  # 室内楼板底标高
BEAM_Z = 2.72  # 主梁底标高


def _register_materials(finish60):
    """注册启林37栋首层空间专属程序化 PBR 材质（无外链贴图）。"""
    mats = {
        "q37_cream_tile": ("d1c3ad", 0.16, 0.0, "terrazzo", 0.055),
        "q37_black_tile": ("181b20", 0.24, 0.02, "terrazzo", 0.07),
        "q37_hall_blue": ("125da6", 0.317, 0.0, "stucco", 0.07),
        "q37_dado_blue": ("102d58", 0.33, 0.04, "grain", 0.08),
        "q37_portal_red": ("c0191d", 0.33, 0.08, "grain", 0.07),
        "q37_portal_yellow": ("e2b227", 0.40, 0.08, "grain", 0.07),
        "q37_pcb_orange": ("995930", 0.37, 0.05, "grain", 0.09),
        "q37_magenta": ("921143", 0.47, 0.02, "grain", 0.07),
        "q37_poster_glow": ("e2f2ff", 0.42, 0.0, "emit", 1.75),
        "q37_party_glow": ("f06d28", 0.45, 0.0, "emit", 1.50),
        "q37_gold_glow": ("ffe082", 0.40, 0.0, "emit", 1.90),
        "q37_pennant": ("6e1824", 0.85, 0.0, "cloth", 0.20),
        "q37_mat_blue": ("1e82d8", 0.65, 0.0, "grain", 0.12),
        "q37_water_jug": ("3983b7", 0.16, 0.08, "grain", 0.025),
        "q37_ivy_dark": ("2d5e24", 0.56, 0.0, "grain", 0.14),
    }
    for key, params in mats.items():
        m = finish60.make(key, *params)
        if key in ("q37_cream_tile", "q37_black_tile"):
            bs = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
            bs.inputs["Coat Weight"].default_value = 0.26 if key == "q37_cream_tile" else 0.24
            bs.inputs["Coat Roughness"].default_value = 0.14 if key == "q37_cream_tile" else 0.16


def _slanted_leg(g, x_bot, x_top, y0, y1, z0, z1, width, mat_key):
    """生成外倾斜门套立柱（梯形断面），保证闭合外法线。"""
    pts = [
        (x_bot - width * 0.5, y0, z0),
        (x_bot + width * 0.5, y0, z0),
        (x_bot + width * 0.5, y1, z0),
        (x_bot - width * 0.5, y1, z0),
        (x_top - width * 0.5, y0, z1),
        (x_top + width * 0.5, y0, z1),
        (x_top + width * 0.5, y1, z1),
        (x_top - width * 0.5, y1, z1),
    ]
    faces = (
        (0, 3, 2, 1),
        (4, 5, 6, 7),
        (0, 1, 5, 4),
        (1, 2, 6, 5),
        (2, 3, 7, 6),
        (3, 0, 4, 7),
    )
    g.add(pts, faces, mat_key)


def _frameless_glass_door(f, col, name, pivot_pos, w, h, open_rad, sign):
    """生成无框钢化玻璃地弹簧门，保留可独立旋转的门铰空物体。"""
    T = f.matrix(pivot_pos, open_rad)
    pivot = f.empty(col, name + " · 门铰", T)
    pivot["初始打开角度"] = round(math.degrees(open_rad), 2)
    g = editable.Batch(col, name + " · 门扇", T)
    cx = sign * w * 0.5
    # 整片透明钢化玻璃
    g.part(f"正门/{name}", (0, 0, 0))
    g.box((cx, 0.0, h * 0.5), (w - 0.008, 0.014, h - 0.016), "glass")
    # 上下不锈钢门夹（patch fittings）与底锁座
    g.part(f"正门/{name}/门夹与底锁")
    for z0, z1 in ((0.005, 0.075), (h - 0.075, h - 0.005)):
        g.span(*sorted((sign * 0.006, sign * 0.185)), -0.024, 0.024, z0, z1, "ss")
    g.span(*sorted((sign * (w - 0.14), sign * (w - 0.015))), -0.022, 0.022, 0.005, 0.068, "ss")
    # 双面竖向不锈钢 H 形大拉手
    hx = sign * (w - 0.115)
    g.part(f"正门/{name}/双面拉手")
    for d in (-1, 1):
        g.tube((hx, d * 0.088, 0.78), (hx, d * 0.088, 1.38), 0.016, "ss", n=10)
        for zh in (0.86, 1.30):
            g.tube((hx, 0.0, zh), (hx, d * 0.088, zh), 0.013, "ss", n=8)
    o = g.commit()
    o.parent = pivot
    o.matrix_basis = f.M.Identity(4)
    return pivot


def _bow_mesh_chair(g, cx, cy, yaw, mat_mesh="q37_mesh", mat_frame="q37_edge"):
    """生成弓形脚黑色网布办公椅。"""
    if not LIGHT:
        return closeup.chair(g, cx, cy, yaw, False)
    c, s = math.cos(yaw), math.sin(yaw)

    def pt(dx, dy, z):
        return (cx + dx * c - dy * s, cy + dx * s + dy * c, z)

    # 座垫与镂空背框网布
    g.pill((cx, cy, 0.441), (0.468, 0.45, 0.061), 0.075, "q37_vinyl", n=3, rot=Matrix.Rotation(yaw, 3, "Z"))
    g.face(
        [pt(x, 0.199, z) for x, z in ((-0.21, 0.46), (0.21, 0.46), (0.21, 0.955), (-0.21, 0.955))], mat_mesh
    )
    for sx in (-0.215, 0.215):
        p = pt(sx, 0.205, 0.72)
        g.box(p, (0.029, 0.030, 0.50), mat_frame, yaw)
    g.box(pt(0.0, 0.205, 0.96), (0.46, 0.036, 0.034), mat_frame, yaw)
    # 弓形悬臂钢管支架与左右扶手
    for sx in (-0.21, 0.21):
        pts_arm = [
            pt(sx, 0.21, 0.016),
            pt(sx, -0.21, 0.016),
            pt(sx, -0.21, 0.42),
            pt(sx, 0.14, 0.42),
        ]
        for a, b in zip(pts_arm, pts_arm[1:]):
            g.tube(a, b, 0.014, mat_frame, n=6)
        g.tube(pt(sx, 0.19, 0.45), pt(sx, 0.175, 0.636), 0.013, mat_frame, n=6)
        g.box(pt(sx, 0.02, 0.635), (0.044, 0.34, 0.022), mat_frame, yaw)
        g.tube(pt(sx, -0.125, 0.624), pt(sx, -0.115, 0.422), 0.012, mat_frame, n=6)
    g.tube(pt(-0.21, 0.21, 0.016), pt(0.21, 0.21, 0.016), 0.014, mat_frame, n=6)


def _ergo_swivel_chair(g, cx, cy, yaw):
    """生成白色网布人体工学五星转椅（展厅测试工位）。"""
    if not LIGHT:
        return closeup.chair(g, cx, cy, yaw, True)
    c, s = math.cos(yaw), math.sin(yaw)

    def pt(dx, dy, z):
        return (cx + dx * c - dy * s, cy + dx * s + dy * c, z)

    g.tube((cx, cy, 0.12), (cx, cy, 0.44), 0.026, "alu", n=10)
    for k in range(5):
        ang = yaw + k * math.tau / 5.0
        tx, ty = cx + 0.29 * math.cos(ang), cy + 0.29 * math.sin(ang)
        g.tube((cx, cy, 0.13), (tx, ty, 0.06), 0.017, "ivory", n=6)
        g.tube((tx, ty, 0.00), (tx, ty, 0.055), 0.025, "black", n=8)
    g.box((cx, cy, 0.46), (0.49, 0.48, 0.06), "shellblue", yaw)
    g.box((cx, cy, 0.425), (0.45, 0.44, 0.025), "ivory", yaw)
    g.face(
        [pt(x, 0.221, z) for x, z in ((-0.21, 0.49), (0.21, 0.49), (0.21, 1.04), (-0.21, 1.04))], "q37_mist"
    )
    g.box(pt(0, 0.221, 0.58), (0.41, 0.054, 0.067), "ivory", yaw)
    for sx in (-0.22, 0.22):
        g.box(pt(sx, 0.22, 0.77), (0.032, 0.038, 0.54), "ivory", yaw)
        g.tube(pt(sx, 0.04, 0.46), pt(sx, 0.04, 0.65), 0.016, "ivory", n=6)
        g.box(pt(sx, -0.02, 0.66), (0.065, 0.26, 0.024), "ivory", yaw)
    g.box(pt(0.0, 0.22, 1.04), (0.47, 0.038, 0.034), "ivory", yaw)
    # 头枕
    g.box(pt(0.0, 0.21, 1.15), (0.26, 0.045, 0.13), "shellblue", yaw)
    g.box(pt(0.0, 0.235, 1.09), (0.06, 0.025, 0.10), "ivory", yaw)


def _pennant(g, art, center, normal_dir, w, h):
    """生成带顶部黄铜横杆、黄穗金边与底部三角尖尾的丝绒锦旗。"""
    cx, cy, cz = center
    nx, ny, _ = normal_dir
    top_z = cz + h * 0.5
    bot_z = cz - h * 0.5
    tip_z = bot_z - 0.08
    n = V(normal_dir)
    r = Z.cross(n)
    art.put(g, "flag0" if nx else "flag1", V(center) + n * 0.016, r, w * 0.89, h * 0.94, "silk")
    for i in range(30):
        u = (i / 29 - 0.5) * w
        q = V((cx, cy, tip_z + 0.16 * abs(u) / w)) + u * r + n * 0.009
        g.face([q - 0.006 * r, q + 0.006 * r, q + 0.004 * r - 0.041 * Z, q - 0.005 * r - 0.039 * Z], "ochre")
    for side in (-1, 1):
        a = V((cx, cy, tip_z)) + n * 0.013
        g.beam(a, a + side * w * 0.5 * r + Z * 0.08, 0.009, 0.014, "ochre")
    if abs(nx) > 0.5:
        sx = 1.0 if nx > 0 else -1.0
        g.tube(
            (cx + sx * 0.012, cy - w * 0.56, top_z + 0.015),
            (cx + sx * 0.012, cy + w * 0.56, top_z + 0.015),
            0.010,
            "brass",
            n=8,
        )
        pts = [
            (cx, cy - w * 0.5, top_z),
            (cx, cy + w * 0.5, top_z),
            (cx, cy + w * 0.5, bot_z),
            (cx, cy, tip_z),
            (cx, cy - w * 0.5, bot_z),
        ]
        # 扁片体：前后两片构成立体锦旗
        pts3 = [(p[0], p[1], p[2]) for p in pts] + [(p[0] + sx * 0.012, p[1], p[2]) for p in pts]
        faces = [(0, 1, 2, 3, 4), (9, 8, 7, 6, 5)] + [
            (i, (i + 1) % 5, (i + 1) % 5 + 5, i + 5) for i in range(5)
        ]
        g.add(pts3, faces, "q37_pennant")
        # 金边与中心竖条纹
        for sy in (-1, 1):
            g.span(
                cx + sx * 0.002,
                cx + sx * 0.014,
                cy + sy * (w * 0.5 - 0.012) - 0.008,
                cy + sy * (w * 0.5 - 0.012) + 0.008,
                bot_z,
                top_z,
                "ochre",
            )
    else:
        sy = -1.0 if ny < 0 else 1.0
        g.tube(
            (cx - w * 0.56, cy + sy * 0.012, top_z + 0.015),
            (cx + w * 0.56, cy + sy * 0.012, top_z + 0.015),
            0.010,
            "brass",
            n=8,
        )
        pts = [
            (cx - w * 0.5, cy, top_z),
            (cx + w * 0.5, cy, top_z),
            (cx + w * 0.5, cy, bot_z),
            (cx, cy, tip_z),
            (cx - w * 0.5, cy, bot_z),
        ]
        pts3 = pts + [(p[0], p[1] + sy * 0.012, p[2]) for p in pts]
        faces = [(0, 1, 2, 3, 4), (9, 8, 7, 6, 5)] + [
            (i, (i + 1) % 5, (i + 1) % 5 + 5, i + 5) for i in range(5)
        ]
        g.add(pts3, faces, "q37_pennant")
        for sx in (-1, 1):
            g.span(
                cx + sx * (w * 0.5 - 0.012) - 0.008,
                cx + sx * (w * 0.5 - 0.012) + 0.008,
                cy + sy * 0.002,
                cy + sy * 0.014,
                bot_z,
                top_z,
                "ochre",
            )


def _build_facade(f, props, col, art):
    """01 · 外立面门头与花岗石门槛（不含室外步行街、花池与景观树）。"""
    g = editable.Batch(col, "花岗石门槛与檐口挑板")
    # 门槛底垫层延伸至完整门头宽度（X∈[-4.20, 6.00]，Y 止于 0.000 避免与室内地砖共面），承托两端格栅与门套脚底
    g.part("门前铺装/门槛")
    g.span(-4.20, 6.00, -0.34, 0.00, -0.105, -0.096, "grey")
    g.span(-4.20, -3.655, -0.34, 0.00, -0.096, 0.000, "stone")
    for k in range(10):
        x0 = -3.65 + k * 0.93
        x1 = min(5.65, x0 + 0.925)
        g.span(x0, x1, -0.34, 0.00, -0.096, 0.000, "stone")
    g.span(5.655, 6.00, -0.34, 0.00, -0.096, 0.000, "stone")
    # 218 帧 0：格栅顶端高过院名，檐口在格栅之后，不遮住第一排字。
    g.part("檐口/混凝土挑板")
    g.span(-4.40, 6.20, -0.015, 0.15, 3.42, 3.55, "concrete")
    g.commit(0.002, seg=1)

    # 218 帧 0：门套间净距约为红门楣宽度的 16%。固定主入口与右窗东端。
    yellow_left = 3.73
    window_left = yellow_left + 0.34
    window_posts = (window_left, (window_left + 5.35) / 2, 5.35)
    g = editable.Batch(col, "白色竖向格栅幕墙与门头院名")
    g.part("门头/白色格栅")
    for i in range(93):
        x = -4.15 + 0.11 * i
        in_opening = (-3.15 <= x <= 2.40) or (window_left <= x <= 5.35)
        z_start = 2.60 if in_opening else 0.012
        g.span(x - 0.024, x + 0.024, -0.13, -0.055, z_start, 3.45, "milk")
    # 落地格栅底槽与泛水收口（U 形铝底槽 + 端头封堵 + 防潮压条，紧贴花岗石基座内）
    g.part("门头/格栅底槽")
    for x0, x1 in ((-4.20, -3.42), (2.72, 3.74), (5.36, 6.00)):
        g.span(x0, x1, -0.142, -0.042, 0.0005, 0.006, "sash")
        g.span(x0, x1, -0.146, -0.038, 0.006, 0.018, "alu")
        g.span(x0, x1, -0.146, -0.130, 0.018, 0.034, "alu")
        g.span(x0, x1, -0.055, -0.038, 0.018, 0.034, "alu")
        for xe0, xe1 in ((x0, x0 + 0.014), (x1 - 0.014, x1)):
            g.span(xe0, xe1, -0.146, -0.038, 0.018, 0.034, "alu")
    g.part("门头/门套之间衬板")
    g.span(2.48, window_left - 0.025, -0.018, 0.00, 0, 2.58, "slate")
    g.part("门头/格栅横梁")
    g.span(-4.20, 6.00, -0.06, -0.02, 2.58, 2.64, "alu")
    g.span(-4.20, 6.00, -0.055, -0.02, 3.39, 3.43, "alu")
    # 门头上方院徽圆盘浮雕（白底盘 + 绿外圈 + 白内徽）
    g.part("门头/院徽")
    g.tube((-3.17, -0.16, 3.21), (-3.17, -0.13, 3.21), 0.198, "milk", n=36)
    art.put(g, "crest", (-3.17, -0.162, 3.21), X, 0.394, 0.394, "paint")
    if LIGHT:
        art.put(g, "college", (-1.055, -0.177, 3.21), X, 3.73, 0.394, "paint")
    g.commit()

    detail.surroundings(col, art)
    if not LIGHT:
        closeup.facade(col, window_posts)

    # 红黄斜腿门套与门套内铝型材压条
    g = editable.Batch(col, "红黄斜檐门套")
    g.part("门套/红色门套")
    _slanted_leg(g, -3.28, -3.30, -0.42, -0.02, -0.10, 2.60, 0.30, "q37_portal_red")
    _slanted_leg(g, 2.58, 2.60, -0.42, -0.02, -0.10, 2.60, 0.30, "q37_portal_red")
    g.span(-3.45, 2.75, -0.44, -0.02, 2.60, 2.94, "q37_portal_red")
    g.span(-3.16, 2.41, -0.045, -0.02, 2.575, 2.60, "sash")
    # 右侧黄色相邻门套
    g.part("门套/黄色门套")
    g.span(yellow_left, window_left, -0.38, -0.02, -0.10, 2.60, "q37_portal_yellow")
    g.span(yellow_left, 5.85, -0.38, -0.02, 2.60, 2.94, "q37_portal_yellow")
    g.span(window_left, 5.36, -0.045, -0.02, 2.575, 2.60, "sash")
    g.commit(0.002, seg=1)

    # 门头中柱七联基地牌匾柱（含香槟金竖向压边、白色踢脚、牌面文字横条与团徽）
    g = editable.Batch(col, "七联基地牌匾柱")
    g.part("基地牌匾/中柱")
    g.span(-0.65, 0.00, -0.08, 0.10, 0.00, 2.60, "ss")
    g.span(-0.655, -0.618, -0.098, -0.075, 0.00, 2.60, "brass")
    g.span(-0.032, 0.005, -0.098, -0.075, 0.00, 2.60, "brass")
    g.span(-0.618, -0.032, -0.095, -0.078, 0.00, 0.14, "ivory")
    plaque_colors = ("#1a6840", "#d63329", "#5c9e4e", "#1d7a5c", "#d63329", "#1a7a42", "#c8232c")
    for idx, clr in enumerate(plaque_colors):
        z1 = 2.54 - idx * 0.34
        z0 = z1 - 0.315
        g.part(f"基地牌匾/基地牌匾 {idx + 1:02}")
        g.span(-0.615, -0.035, -0.095, -0.075, z0, z1, clr)
        art.put(g, f"plaque{idx}", (-0.325, -0.096, (z0 + z1) * 0.5), X, 0.578, 0.313)
        g.box((-0.325, -0.093, z0 - 0.009), (0.581, 0.006, 0.014), "brass")
    g.commit(0.001, seg=1)

    # 前立面落地玻璃幕墙与中入口固定侧亮/横亮（含磁力锁与门禁刷卡器）
    g = editable.Batch(col, "前立面落地玻璃窗")
    g.part("玻璃幕墙/左窗框")
    g.span(-3.15, -0.65, -0.03, 0.03, 0.00, 0.04, "sash")
    g.span(-3.15, -0.65, -0.03, 0.03, 2.54, 2.58, "sash")
    for xm in (-3.15, -1.90, -0.65):
        g.span(xm - 0.025, xm + 0.025, -0.03, 0.03, 0.04, 2.54, "sash")
    g.part("玻璃幕墙/左窗框/玻璃 A")
    g.span(-3.12, -1.93, -0.008, 0.008, 0.04, 2.54, "glass")
    g.part("玻璃幕墙/左窗框/玻璃 B")
    g.span(-1.87, -0.68, -0.008, 0.008, 0.04, 2.54, "glass")
    # 主入口两侧固定侧亮与上部横亮 (0.00 .. 2.40)
    g.part("正门/中门框")
    g.span(0.00, 2.40, -0.03, 0.03, 2.20, 2.24, "sash")
    g.span(0.00, 2.40, -0.03, 0.03, 2.54, 2.58, "sash")
    for xm in (0.00, 0.30, 2.10, 2.40):
        g.span(xm - 0.02, xm + 0.02, -0.03, 0.03, 0.00, 2.54, "sash")
    g.part("正门/中门框/左侧亮")
    g.span(0.02, 0.28, -0.008, 0.008, 0.00, 2.20, "glass")
    g.part("正门/中门框/右侧亮")
    g.span(2.12, 2.38, -0.008, 0.008, 0.00, 2.20, "glass")
    g.part("正门/中门框/上横亮")
    g.span(0.02, 2.38, -0.008, 0.008, 2.24, 2.54, "glass")
    # 磁力门锁头与门禁刷卡器、蓝色温馨提示贴牌
    g.part("正门/磁力锁")
    g.span(0.95, 1.45, -0.042, 0.042, 2.14, 2.20, "alu")
    g.part("正门/读卡器")
    g.span(2.07, 2.13, -0.045, 0.040, 1.24, 1.38, "black")
    g.box((2.10, -0.046, 1.362), (0.035, 0.004, 0.005), "greenled")
    g.part("正门/门禁告示")
    g.span(2.14, 2.36, -0.015, 0.015, 1.26, 1.54, "q37_hall_blue")
    art.put(g, "notice", (2.25, -0.016, 1.40), X, 0.17, 0.212)
    art.put(g, "notice", (2.25, 0.016, 1.40), -X, 0.17, 0.212)
    # 地面不锈钢地弹簧盖板与门口过渡压条（置顶于 Z=0.001..0.005 避免共面）
    g.part("正门/压条与地弹簧")
    g.span(0.00, 2.40, -0.006, 0.006, 0.000, 0.003, "ss")
    g.span(0.24, 0.38, -0.07, 0.08, 0.001, 0.005, "ss")
    g.span(2.02, 2.16, -0.07, 0.08, 0.001, 0.005, "ss")
    # 右窗竖梃、玻璃与密封条共用轴线。
    g.part("玻璃幕墙/右窗框")
    g.span(window_left, 5.35, -0.03, 0.03, 0.00, 0.04, "sash")
    g.span(window_left, 5.35, -0.03, 0.03, 2.54, 2.58, "sash")
    for xm in window_posts:
        g.span(xm - 0.025, xm + 0.025, -0.03, 0.03, 0.04, 2.54, "sash")
    for letter, left, right in zip("AB", window_posts, window_posts[1:]):
        g.part(f"玻璃幕墙/右窗框/玻璃 {letter}")
        g.span(left + 0.03, right - 0.03, -0.008, 0.008, 0.04, 2.54, "glass")
    g.commit(0.001, seg=1)

    # 主入口无框钢化玻璃对开地弹簧门
    _frameless_glass_door(f, col, "正门左扇", (0.30, 0.00, 0.00), 0.89, 2.19, math.radians(-10), sign=1)
    _frameless_glass_door(f, col, "正门右扇", (2.10, 0.00, 0.00), 0.89, 2.19, math.radians(14), sign=-1)


def _build_structure(f, col, art):
    """02 · 结构柱网与外围墙体（含 0.80 m 抛光分格地砖与对景双柱标识）。"""
    g = editable.Batch(col, "室内 0.80 m 分格地砖铺装")
    g.part("地面/砂浆基层")
    g.span(-3.65, 5.45, 0.00, 8.85, -0.12, -0.004, "grout")
    gap = 0.0011
    for ix in range(12):
        x0 = max(ROOM_X0, -3.60 + ix * 0.80)
        x1 = min(ROOM_X1, -3.60 + (ix + 1) * 0.80)
        if x1 - x0 < 0.05:
            continue
        for iy in range(11):
            y0 = max(ROOM_Y0, iy * 0.80)
            y1 = min(ROOM_Y1, (iy + 1) * 0.80)
            if y1 - y0 < 0.05:
                continue
            cx = 0.5 * (x0 + x1)
            cy = 0.5 * (y0 + y1)
            in_left_gal = cx < -0.02 and cy < 1.85
            in_right_gal = cx > 2.42 and cy < 1.85
            mat_key = "q37_black_tile" if (in_left_gal or in_right_gal) else "q37_cream_tile"
            g.part(f"地面/{'黑色展廊砖' if in_left_gal or in_right_gal else '米色大厅砖'}")
            g.span(x0 + gap, x1 - gap, y0 + gap, y1 - gap, -0.004, 0.000, mat_key)
    # 左右前展廊入口过门不锈钢压条
    g.part("地面/过门压条")
    g.span(-0.04, 0.02, 0.95, 1.85, 0.000, 0.003, "ss")
    g.span(2.38, 2.44, 0.95, 1.85, 0.000, 0.003, "ss")
    g.commit()

    g = editable.Batch(col, "外围墙体、踢脚线与北墙后木门")
    # 左外墙（西墙）与踢脚线
    g.part("外墙/西墙")
    g.span(-3.80, -3.60, 0.00, 9.00, 0.00, CEIL_Z, "wall")
    g.part("外墙/西墙/踢脚线")
    g.span(-3.60, -3.585, 2.03, 8.80, 0.00, 0.08, "walnut")
    # 西前廊橙金电路饰面板与金属线路凹槽筋
    g.part("外墙/西墙电路板")
    g.span(-3.60, -3.56, 0.02, 1.85, 0.00, 2.62, "q37_pcb_orange")
    for z_t in (0.62, 1.38, 2.10):
        g.span(-3.56, -3.553, 0.12, 1.45, z_t, z_t + 0.012, "alu")
        g.tube((-3.555, 1.45, z_t + 0.006), (-3.55, 1.45, z_t + 0.006), 0.024, "alu", n=10)
    # 右外墙（东墙）蓝色展厅墙面
    g.part("外墙/东墙")
    g.span(5.40, 5.60, 0.00, 9.00, 0.00, CEIL_Z, "q37_hall_blue")
    # 后外墙（北墙，收于左右外墙内侧避免转角共面）
    g.part("外墙/北墙西段")
    g.span(-3.60, -2.75, 8.80, 9.00, 0.00, CEIL_Z, "wall")
    g.span(-1.83, -0.10, 8.80, 9.00, 0.00, CEIL_Z, "wall")
    g.span(-2.75, -1.83, 8.80, 9.00, 2.10, CEIL_Z, "wall")
    g.part("外墙/北墙西段/踢脚线")
    g.span(-3.60, -2.75, 8.785, 8.80, 0.00, 0.08, "walnut")
    g.span(-1.83, -0.18, 8.785, 8.80, 0.00, 0.08, "walnut")
    # 北墙后木门套与双芯板门扇、执手
    g.part("后门/木门框")
    g.span(-2.79, -2.75, 8.78, 8.95, 0.00, 2.14, "walnut")
    g.span(-1.83, -1.79, 8.78, 8.95, 0.00, 2.14, "walnut")
    g.span(-2.79, -1.79, 8.78, 8.95, 2.10, 2.15, "walnut")
    g.part("后门/后门扇", (-2.74, 8.875, 0))
    g.span(-2.74, -1.84, 8.85, 8.90, 0.00, 2.09, "redwood")
    for z0, z1 in ((0.18, 0.88), (1.06, 1.92)):
        g.span(-2.62, -1.96, 8.84, 8.85, z0, z1, "walnut")
    g.part("后门/后门扇/执手")
    g.tube((-1.93, 8.80, 0.98), (-1.93, 8.85, 0.98), 0.012, "ss", n=8)
    g.tube((-2.02, 8.80, 0.98), (-1.92, 8.80, 0.98), 0.010, "ss", n=8)
    # 后外墙右半段展厅蓝墙
    g.part("外墙/北墙东段")
    g.span(-0.10, 5.40, 8.80, 9.00, 0.00, CEIL_Z, "q37_hall_blue")
    g.commit(0.001, seg=1)

    # 门厅双柱与橙金电路纹玄关翼墙
    g = editable.Batch(col, "门厅对景双柱与玄关翼墙")
    # A 柱（「以赛促学」，无高裙座仅薄踢脚）
    g.part("玄关/立柱 A")
    g.span(-0.55, 0.00, 1.85, 2.40, 0.00, CEIL_Z, "q37_hall_blue")
    g.span(-0.56, 0.01, 1.84, 2.41, 0.00, 0.07, "q37_dado_blue")
    # B 柱（「竞教合一」，保留下段深蓝裙座）
    g.part("玄关/立柱 B")
    g.span(2.40, 2.95, 1.85, 2.40, 0.00, CEIL_Z, "q37_hall_blue")
    g.span(2.38, 2.97, 1.83, 2.42, 0.08, 0.55, "q37_dado_blue")
    g.span(2.39, 2.96, 1.84, 2.41, 0.00, 0.08, "black")
    # 219 帧 282、4924：两列字各占通道内侧一面，进门和回望看的是同一列字。
    g.part("玄关/立柱 A")
    art.put(g, "learn", (0.006, 2.125, 1.85), Y, 0.246, 1.28, "paint")
    g.part("玄关/立柱 B")
    art.put(g, "teach", (2.394, 2.125, 1.85), -Y, 0.246, 1.28, "paint")
    # 朝向接待桌，避开 X=-0.18 附近的白色明线。图案仍为示意点阵。
    g.part("玄关/立柱 A/报修告示")
    g.span(-0.47, -0.21, 2.40, 2.408, 1.38, 1.72, "milk")
    g.span(-0.44, -0.24, 2.408, 2.412, 1.66, 1.70, "sea")
    art.put(g, "notice", (-0.34, 2.413, 1.549), -X, 0.175, 0.198)
    for wy in (2.00, 2.34):
        g.part(f"玄关/桶装水 {'A' if wy < 2.1 else 'B'}")
        detail.water(g, wy)
    # 门厅左右橙金短翼墙（Y∈[0.04, 0.95]，留 0.90 m 通道）及不对称 PCB 电路凸筋
    for wx0, wx1, face_x, s_dir, flip in ((-0.08, 0.04, 0.042, 1.0, 0.0), (2.36, 2.48, 2.358, -1.0, 0.10)):
        g.part(f"玄关/{'左' if wx0 < 0 else '右'}翼墙")
        g.span(wx0, wx1, 0.04, 0.95, 0.00, 2.60, "q37_pcb_orange")
        if not LIGHT:
            continue  # 精细版用 foyer 的五道线路，避免重复叠加简模凸筋。
        for idx_z, z_t in enumerate((0.68, 1.35, 1.98)):
            z_b = z_t + (0.06 if (idx_z % 2 == 1 and flip > 0) else 0.0)
            turn_y = 0.66 - idx_z * 0.08 + flip
            g.beam((face_x, 0.10, z_b), (face_x, turn_y, z_b), 0.009, 0.004, "alu", up=(s_dir, 0, 0))
            dz = 0.14 if idx_z != 1 else -0.12
            g.beam(
                (face_x, turn_y, z_b),
                (face_x, turn_y + 0.14, z_b + dz),
                0.009,
                0.004,
                "alu",
                up=(s_dir, 0, 0),
            )
            g.tube(
                (face_x, turn_y + 0.14, z_b + dz),
                (face_x + s_dir * 0.004, turn_y + 0.14, z_b + dz),
                0.017,
                "alu",
                n=10,
            )
    if not LIGHT:
        closeup.foyer(col)
    # 右翼墙内侧小黑钢雨伞架
    g.part("玄关/雨伞架")
    for sx in (2.06, 2.28):
        for sy in (0.16, 0.36):
            g.tube((sx, sy, 0.00), (sx, sy, 0.50), 0.010, "black", n=6)
    g.span(2.05, 2.29, 0.15, 0.37, 0.02, 0.04, "black")
    g.span(2.05, 2.29, 0.15, 0.37, 0.49, 0.51, "black")
    g.commit()


def _build_galleries(f, col, art):
    """03 · 前侧双橱窗展廊。"""
    g = editable.Batch(col, "左前荣誉廊与风采卡墙")
    g.part("风采墙/西展廊隔墙")
    g.span(-3.60, -0.55, 1.85, 2.03, 0.00, CEIL_Z, "wall")
    # 玫红展墙底板与白框网格条
    g.part("风采墙/风采卡墙")
    g.span(-3.55, -0.56, 1.80, 1.85, 0.55, 2.55, "q37_magenta")
    g.span(-3.56, -0.55, 1.79, 1.84, 2.53, 2.56, "milk")
    g.span(-3.56, -0.55, 1.79, 1.84, 0.54, 0.57, "milk")
    art.put(g, "honors", (-2.055, 1.797, 1.55), X, 2.946, 1.934)
    if LIGHT:
        # 红蓝阶梯展示台与 16 块后倾木框奖牌
        tilt = f.M.Rotation(math.radians(-16), 3, "X")
        for i in range(6):
            x0 = -3.50 + i * 0.48
            h = 0.52 if i % 2 == 0 else 0.34
            clr = "q37_portal_red" if i % 2 == 0 else "q37_hall_blue"
            g.span(x0, x0 + 0.44, 1.34, 1.80, 0.001, h, clr)
            # 奖牌牌身
            for sub in (0.12, 0.32):
                mx = x0 + sub
                g.box((mx, 1.56, h + 0.125), (0.17, 0.022, 0.23), "redwood", tilt)
                art.put(
                    g,
                    f"cert{i % 2}",
                    V((mx, 1.56, h + 0.125)) - tilt @ Y * 0.012,
                    X,
                    0.143,
                    0.200,
                    up=tilt @ Z,
                )
        for j in range(4):
            px = -3.26 + j * 0.62
            g.span(px, px + 0.36, 0.96, 1.30, 0.001, 0.22, "q37_portal_red" if j % 2 else "q37_hall_blue")
            g.box((px + 0.18, 1.13, 0.33), (0.18, 0.022, 0.21), "walnut", tilt)
            art.put(g, "cert1", V((px + 0.18, 1.13, 0.33)) - tilt @ Y * 0.012, X, 0.140, 0.182, up=tilt @ Z)
    else:
        closeup.medals(col, art)
    g.commit()

    g = editable.Batch(col, "右前奖杯证书廊")
    # 证书架沿 Y 排列，背板位于东墙，不改变展厅或奖杯背景墙。
    g.part("证书架/暖色护墙板")
    for i in range(3):
        y0 = 0.04 + i * 0.59
        g.span(5.383, 5.40, y0, y0 + 0.587, 0.00, 2.65, "q37_oak_panel")
    g.part("荣誉墙/东展廊隔墙")
    g.span(2.95, 5.40, 1.85, 2.05, 0.00, CEIL_Z, "q37_hall_blue")
    g.part("荣誉墙/奖杯背景板")
    g.span(2.96, 5.38, 1.81, 1.85, 0.00, 2.65, "q37_magenta")
    # 玫红墙上方金色标语亮带与城市天际线折线装饰
    art.put(g, "awards", (4.14, 1.808, 1.55), X, 2.30, 1.68, "paint")
    if LIGHT:
        # 两层红色奖杯阶梯台 + 11 座金杯 + 硬件盒
        g.span(3.05, 4.82, 1.24, 1.81, 0.001, 0.34, "q37_portal_red")
        g.span(3.25, 4.62, 1.48, 1.81, 0.34, 0.56, "q37_portal_red")
        for k in range(6):
            tx = 3.36 + k * 0.23
            detail.trophy(g, tx, 1.65, 0.56, 0.353 + 0.143 * (k % 2))
        for k in range(5):
            detail.trophy(g, 3.22 + k * 0.34, 1.36, 0.34, 0.259 + 0.034 * (k % 3))
        for k, clr in enumerate(("black", "milk", "q37_ivy_dark", "graphite", "paper")):
            bx = 3.12 + k * 0.34
            g.span(bx, bx + 0.26, 0.96, 1.20, 0.001, 0.17 + (k % 2) * 0.05, clr)
        # 右端三联五层黑色角钢荣誉证书架：薄型后倾双证书牌
        cert_tilt = f.M.Rotation(math.radians(18), 3, "Y")
        for bay in range(3):
            yb = 0.22 + bay * 0.53
            for z_s in (0.14, 0.52, 0.90, 1.28, 1.66):
                g.span(5.00, 5.38, yb, yb + 0.49, z_s, z_s + 0.022, "graphite")
                for sub_y in (yb + 0.13, yb + 0.36):
                    g.box(
                        (5.21, sub_y, z_s + 0.155),
                        (0.018, 0.19, 0.26),
                        "walnut" if bay % 2 == 0 else "gold",
                        cert_tilt,
                    )
                    art.put(
                        g,
                        f"cert{bay % 2}",
                        V((5.21, sub_y, z_s + 0.155)) - cert_tilt @ X * 0.010,
                        -Y,
                        0.163,
                        0.232,
                        up=cert_tilt @ Z,
                    )
            for cy_p in (yb + 0.015, yb + 0.475):
                for cx_p in (5.015, 5.365):
                    g.span(cx_p - 0.015, cx_p + 0.015, cy_p - 0.015, cy_p + 0.015, 0.001, 1.98, "graphite")
        g.commit()
    else:
        g.commit()
        closeup.gallery(col, art)


def _build_exhibition(f, props, col, art):
    """04 · 蓝色科创展厅（右侧主空间）。"""
    g = editable.Batch(col, "党建主题发光灯箱与底座")
    g.part("党建灯箱/灯箱地台")
    g.span(2.96, 5.36, 2.05, 2.25, 0.08, 0.55, "q37_dado_blue")
    g.span(2.97, 5.35, 2.05, 2.24, 0.00, 0.08, "black")
    # 铝框与暖橙党建大灯箱画面 + 金色标题与礼堂建筑剪影
    g.part("党建灯箱/党建大灯箱")
    g.span(3.01, 5.30, 2.05, 2.20, 0.58, 2.34, "alu")
    g.span(3.05, 5.26, 2.18, 2.21, 0.62, 2.30, "q37_party_glow")
    art.put(g, "party", (4.155, 2.212, 1.46), -X, 2.20, 1.67, "party_display")
    g.commit(0.001, seg=1)

    g = editable.Batch(col, "中央双阶椭圆展岛与双面发光展柱")
    g.part("中央展岛/椭圆展台")
    g.pill((3.05, 5.35, 0.011), (2.39, 4.24, 0.019), 1.18, "alu", n=10)
    g.pill((3.05, 5.35, 0.027), (2.33, 4.18, 0.014), 1.14, "q37_island", n=16)
    pillars = (
        (2.32, 4.20, 0.20),
        (3.78, 4.20, -0.20),
        (2.32, 6.50, -0.20),
        (3.78, 6.50, 0.20),
    )
    for j, (px, py, yaw) in enumerate(pillars):
        g.part(f"中央展岛/展柱 {j + 1:02}", (px, py, 0.01), yaw)
        g.box((px, py, 1.12), (0.90, 0.20, 2.18), "q37_hall_blue", yaw)
        g.box((px, py, 0.045), (0.91, 0.21, 0.07), "q37_dado_blue", yaw)
        c, s = math.cos(yaw), math.sin(yaw)
        # 两侧窄边细冰蓝导光条
        for sx in (-0.452, 0.452):
            g.box((px + sx * c, py + sx * s, 1.32), (0.012, 0.025, 1.18), "q37_poster_glow", yaw)
        # 正反双面铝框图文灯箱
        for side_y in (-0.10, 0.10):
            g.part(f"中央展岛/展柱 {j + 1:02}/{'前' if side_y < 0 else '后'}灯箱")
            detail.lightbox(
                g,
                art,
                f"is{2 * j + int(side_y > 0)}",
                (px - side_y * s, py + side_y * c, 1.32),
                (-side_y * s, side_y * c, 0),
                0.76,
                1.18,
            )
        # 顶棚悬吊钢杆与上下法兰座
        g.part(f"中央展岛/展柱 {j + 1:02}/吊杆")
        for dx in (-0.34, 0.34):
            rx, ry = px + dx * c, py + dx * s
            g.tube((rx, ry, 2.21), (rx, ry, 2.25), 0.032, "graphite", n=8)
            g.tube((rx, ry, 2.21), (rx, ry, CEIL_Z), 0.016, "black", n=8)
            g.tube((rx, ry, CEIL_Z - 0.03), (rx, ry, CEIL_Z), 0.032, "graphite", n=8)
    g.commit()

    g = editable.Batch(col, "东墙与后墙波浪裙板、灯箱与角落双屏工位")
    if LIGHT:
        detail.wave(g)
    else:
        closeup.blue_wall(g)
    # 东墙 5 联铝框图文灯箱与「立德树人」标识
    for k in range(5):
        cy = 3.82 + k * 0.98
        g.part(f"东墙展陈/东墙灯箱 {k + 1:02}")
        detail.lightbox(g, art, f"east{4 - k}", (5.399, cy, 1.66), -X, 0.78, 1.14)
    g.part("东墙展陈/立德树人")
    g.span(5.33, 5.40, 4.10, 6.20, 2.28, 2.58, "q37_dado_blue")
    art.put(g, "values", (5.327, 5.15, 2.43), -Y, 1.66, 0.244, "paint")
    # 东墙挂机空调细部与冷媒管槽
    g.part("东墙展陈/东墙空调")
    g.span(5.16, 5.40, 2.25, 3.15, 2.66, 2.94, "acunit")
    g.span(5.15, 5.20, 2.28, 3.12, 2.68, 2.72, "graphite")
    g.span(5.35, 5.40, 2.15, 2.28, 2.75, 2.82, "milk")
    g.part("东墙展陈/东墙插座 A")
    props.plug(g, 5.38, 2.85, 0.34, m="milk")
    g.part("东墙展陈/东墙插座 B")
    props.plug(g, 5.38, 6.40, 0.34, m="milk")

    g.part("北墙展陈/北墙波浪裙板")
    art.put(g, "faculty", (2.332, 8.716, 1.56), X, 0.214, 0.98, "paint")
    # 北墙右侧 4 联铝框图文灯箱
    for k in range(4):
        cx = 2.817 + k * 0.694
        g.part(f"北墙展陈/北墙灯箱 {k + 1:02}")
        detail.lightbox(g, art, f"north{k}", (cx, 8.799 if LIGHT else 8.721, 1.64), -Y, 0.58, 1.12)

    # 后墙左半壁挂大屏（含边框与背挂线缆）
    g.part("北墙展陈/壁挂大屏")
    g.span(0.63, 2.03, 8.74, 8.79, 1.48, 2.30, "black")
    g.span(0.65, 2.01, 8.725, 8.745, 1.50, 2.28, "ink")
    if LIGHT:
        props.cable(g, [(1.35, 8.76, 1.48), (1.30, 8.76, 1.05), (1.28, 8.76, 0.68)], r=0.005)
    # 角落测试工位：口字形黑钢桌架 + 双显示器（左横屏 + 右竖屏）+ 黑塔机箱 + 地面机箱纸盒
    g.part("测试工位/测试桌", (0.80, 8.275, 0))
    g.span(0.25, 1.35, 7.90, 8.65, 0.72, 0.76, "beech")
    g.part("测试工位/测试桌/钢架")
    for lx in (0.29, 1.31):
        g.span(lx - 0.02, lx + 0.02, 7.94, 8.61, 0.00, 0.04, "sash")
        g.span(lx - 0.02, lx + 0.02, 7.94, 8.61, 0.68, 0.72, "sash")
        for ly in (7.96, 8.59):
            g.span(lx - 0.02, lx + 0.02, ly - 0.02, ly + 0.02, 0.04, 0.68, "sash")
    # 桌面主黑塔机箱（含风扇孔框）、主横屏与副竖屏、键鼠
    g.part("测试工位/黑色主机")
    g.span(0.31, 0.53, 8.02, 8.46, 0.76, 1.18, "black")
    g.tube((0.305, 8.20, 1.04), (0.312, 8.20, 1.04), 0.055, "graphite", n=10)
    g.part("测试工位/横屏", (0.81, 8.388, 0.76))
    g.span(0.60, 1.02, 8.38, 8.41, 0.85, 1.12, "ink")
    g.span(0.79, 0.83, 8.39, 8.44, 0.76, 0.85, "graphite")
    g.part("测试工位/竖屏", (1.154, 8.42, 0.76))
    g.box((1.14, 8.34, 1.06), (0.28, 0.025, 0.50), "ink", math.radians(-18))
    g.part("测试工位/测试键盘")
    g.span(0.66, 0.96, 8.05, 8.20, 0.76, 0.775, "graphite")
    # 桌旁纸箱与白机箱空壳、3 只塑料方凳（X 保持在 > 0.15 避让中轴墙垛）
    g.part("测试工位/机箱纸箱")
    g.span(0.10, 0.44, 7.20, 7.62, 0.00, 0.42, "dust")
    g.part("测试工位/白色机箱")
    g.span(0.48, 0.70, 7.36, 7.82, 0.00, 0.44, "ivory")
    detail.stools(g)
    if not LIGHT:
        closeup.testing(col, art)
    g.part("测试工位/人体工学转椅")
    _ergo_swivel_chair(g, 1.028, 7.39, math.radians(196))
    g.commit()


def _build_spine(f, col, art):
    """05 · 中轴隔墙与连通门洞（分隔展厅与工作室）。"""
    g = editable.Batch(col, "中轴隔墙与双连通门洞")
    # 前敞开门洞上方过梁与吊杆黑牌「计算机维护队」
    g.part("前门洞/前过梁")
    g.span(-0.18, 0.00, 2.40, 5.20, 2.45, CEIL_Z, "slate")
    g.part("前门洞/计算机维护队吊牌")
    g.span(-0.12, -0.05, 3.16, 4.44, 2.22, 2.45, "black")
    for dy in (3.28, 4.32):
        g.tube((-0.085, dy, 2.45), (-0.085, dy, 2.68), 0.008, "ss", n=6)
    art.put(g, "team", (-0.048, 3.8, 2.335), Y, 1.087, 0.17, "paint")
    art.put(g, "team", (-0.122, 3.8, 2.335), -Y, 1.087, 0.17, "paint")
    def partition(y0, y1, z0=0.0):
        # 同一闭合实体保留蓝色洞口端面。G.box 最后一面为 -X，朝工作室。
        g.span(-0.18, 0.00, y0, y1, z0, BEAM_Z, "q37_hall_blue")
        g.idx[-1] = g.mindex("wall")

    g.part("前门洞/中段墙垛")
    partition(5.20, 6.35)
    g.part("前门洞/中段灯箱")
    detail.lightbox(g, art, "ex10", (0, 5.77, 1.68), X, 0.72, 1.16)
    # 219 帧 4151、4598：工作室一侧为浅色窄收口，洞深仍露蓝色。
    g.part("后门洞/后过梁")
    partition(6.35, 7.35, 2.32)
    g.part("后门洞/后洞口包边")
    g.span(-0.186, -0.180, 6.333, 6.353, 0.00, 2.317, "q37_trim")
    g.span(-0.186, -0.180, 7.347, 7.367, 0.00, 2.317, "q37_trim")
    g.span(-0.186, -0.180, 6.333, 7.367, 2.317, 2.337, "q37_trim")
    g.part("后门洞/末段墙垛")
    partition(7.35, 8.80)
    g.part("后门洞/学院简介灯箱")
    detail.lightbox(g, art, "ex9", (0, 8.04, 1.68), X, 0.86, 1.16)
    g.commit()


def _build_studio(f, props, col, art):
    """06 · 党团活动与计维工作室（左侧主空间）。"""
    g = editable.Batch(col, "接待桌与前区沙发茶几及开放书架")
    # A 柱后接待桌（口字黑钢腿 + 接待立牌 + 文件箱 + 垃圾桶）
    g.part("接待台/接待桌", (-0.62, 2.985, 0))
    g.span(-0.92, -0.32, 2.42, 3.55, 0.71, 0.75, "beech")
    g.part("接待台/接待桌/钢架")
    for ly in (2.46, 3.51):
        g.span(-0.90, -0.34, ly - 0.02, ly + 0.02, 0.00, 0.03, "sash")
        for lx in (-0.88, -0.36):
            g.span(lx - 0.02, lx + 0.02, ly - 0.02, ly + 0.02, 0.03, 0.71, "sash")
    g.part("接待台/接待立牌")
    g.span(-0.74, -0.58, 2.86, 3.04, 0.75, 0.82, "q37_hall_blue")
    g.box((-0.654, 2.94, 0.871), (0.011, 0.159, 0.145), "q37_hall_blue")
    art.put(g, "notice", (-0.647, 2.94, 0.881), Y, 0.133, 0.11)
    g.part("接待台/文件箱")
    g.span(-0.62, -0.40, 2.52, 2.84, 0.75, 0.86, "milk")
    g.part("接待台/垃圾桶")
    g.profile(-1.12, 3.72, [(0.00, 0.11), (0.28, 0.13)], "black", n=10)
    g.part("接待台/接待椅 01")
    _bow_mesh_chair(g, -1.09, 2.75, math.radians(90))
    g.part("接待台/接待椅 02")
    _bow_mesh_chair(g, -1.09, 3.25, math.radians(90))

    # 靠前隔墙灰色双人布艺沙发（双坐垫 + 双靠背 + 抱枕）
    sofa = editable.Batch(col, "织物双人沙发 · 软包与圆角扶手")
    sofa.part("沙发区/双人沙发")
    sofa.span(-2.85, -1.25, 2.08, 2.82, 0.06, 0.26, "woven")
    sofa.part("沙发区/双人沙发/左坐垫")
    sofa.span(-2.70, -2.06, 2.245, 2.81, 0.26, 0.42, "woven")
    sofa.part("沙发区/双人沙发/右坐垫")
    sofa.span(-2.04, -1.40, 2.245, 2.81, 0.26, 0.42, "woven")
    sofa.part("沙发区/双人沙发/左靠背")
    sofa.span(-2.70, -2.06, 2.08, 2.242, 0.42, 0.80, "woven")
    sofa.part("沙发区/双人沙发/右靠背")
    sofa.span(-2.04, -1.40, 2.08, 2.242, 0.42, 0.80, "woven")
    sofa.part("沙发区/双人沙发/左扶手")
    sofa.span(-2.85, -2.71, 2.08, 2.82, 0.26, 0.62, "woven")
    sofa.part("沙发区/双人沙发/右扶手")
    sofa.span(-1.39, -1.25, 2.08, 2.82, 0.26, 0.62, "woven")
    sofa.commit(0.043, seg=3)
    # 白色弯管钢架双层木茶几与小物
    g.part("沙发区/茶几", (-2.04, 3.30, 0.003))
    g.span(-2.50, -1.58, 3.05, 3.55, 0.39, 0.43, "oak")
    g.part("沙发区/茶几/隔板")
    g.span(-2.46, -1.62, 3.09, 3.51, 0.14, 0.17, "oak")
    g.part("沙发区/茶几/弯管脚")
    for lx in (-2.47, -1.61):
        g.tube((lx, 3.08, 0.015), (lx, 3.52, 0.015), 0.012, "milk", n=6)
        for ly in (3.08, 3.52):
            g.tube((lx, ly, 0.015), (lx, ly, 0.39), 0.012, "milk", n=6)
    if LIGHT:
        g.ellip((-2.10, 3.30, 0.49), (0.18, 0.13, 0.06), "paper", n=10, h=5)
    g.part("沙发区/茶几纸巾盒")
    g.span(-1.90, -1.74, 3.22, 3.34, 0.43, 0.50, "shellblue")
    g.box((-1.82, 3.28, 0.502), (0.101, 0.048, 0.004), "navy")
    g.face([(-1.86, 3.28, 0.503), (-1.78, 3.28, 0.503), (-1.76, 3.31, 0.55), (-1.87, 3.28, 0.567)], "milk")
    # 218 帧 750：薄板直接固定在墙面，四角有固定件。
    g.part("沙发区/软木公告板")
    g.span(-2.67, -1.43, 2.03, 2.07, 1.33, 2.12, "q37_felt")
    for x in (-2.64, -1.46):
        for z in (1.36, 2.09):
            g.tube((x, 2.07, z), (x, 2.075, z), 0.009, "alu", n=8)
    for number, (nx, nz, clr) in enumerate(
        ((-2.40, 1.85, "paper"), (-2.12, 1.78, "post"), (-1.75, 1.90, "paper")), 1
    ):
        g.part(f"沙发区/软木公告板/便签 {number}")
        g.span(nx - 0.07, nx + 0.07, 2.068, 2.076, nz - 0.05, nz + 0.05, clr)
    # 左前角五层开放式黑钢浅木书架（每层错落彩色书排与相框）
    g.part("前书架/开放书架")
    for sx in (-3.53, -3.00):
        for sy in (2.10, 2.44):
            g.span(sx - 0.015, sx + 0.015, sy - 0.015, sy + 0.015, 0.00, 1.72, "black")
    book_pal = ("blue", "red", "ochre", "sea", "paper", "shellblue")
    for idx_z, zs in enumerate((0.12, 0.50, 0.88, 1.26, 1.66)):
        g.part(f"前书架/开放书架/层板 {idx_z + 1}")
        g.span(-3.55, -2.98, 2.08, 2.46, zs, zs + 0.028, "beech")
        if idx_z < 4:
            for bk in range(7):
                g.part(f"前书架/前排图书 {idx_z + 1}-{bk + 1}")
                bx = -3.49 + bk * 0.068
                bh = 0.21 + ((bk + idx_z) % 3) * 0.04
                g.span(
                    bx,
                    bx + 0.046,
                    2.13,
                    2.39,
                    zs + 0.028,
                    zs + 0.028 + bh,
                    book_pal[(bk + idx_z) % len(book_pal)],
                )
    g.commit()

    g = editable.Batch(col, "西墙党建制度栏、空调与维修边柜")
    if LIGHT:
        # 银色铝框党建制度展板大底框 + 5 块红白展板
        g.span(-3.60, -3.575, 3.28, 6.74, 1.26, 2.24, "alu")
        for k in range(5):
            cy = 3.65 + k * 0.68
            g.span(
                -3.575, -3.555, cy - 0.27, cy + 0.27, 1.32, 2.14, "q37_portal_red" if k % 2 == 0 else "paper"
            )
            art.put(g, "pledge" if k == 2 else f"rule{k}", (-3.553, cy, 1.73), Y, 0.535, 0.815)
        g.span(-3.57, -3.54, 4.55, 5.47, 2.26, 2.40, "q37_portal_red")
        art.put(g, "group", (-3.538, 5.01, 2.33), Y, 0.715, 0.117, "paint")
    else:
        closeup.board(col, art)
    # 西墙挂机空调与延伸冷媒白管槽
    g.part("西墙设备/西墙空调")
    g.span(-3.60, -3.36, 3.15, 4.10, 2.65, 2.94, "acunit")
    g.span(-3.40, -3.35, 3.18, 4.06, 2.67, 2.71, "graphite")
    g.part("西墙设备/冷媒管槽")
    g.span(-3.60, -3.54, 4.10, 8.75, 2.76, 2.83, "milk")
    # 维修边柜（前段黑钢桌 + 后段浅木多门抽屉矮柜）
    g.part("维修家具/维修台面")
    g.span(-3.58, -3.00, 3.45, 7.05, 0.725, 0.76, "ply")
    g.part("维修家具/维修台面/支腿")
    for sx in (-3.55, -3.03):
        for sy in (3.48, 4.52):
            g.span(sx - 0.018, sx + 0.018, sy - 0.018, sy + 0.018, 0.00, 0.725, "sash")
    g.part("维修家具/白色抽屉柜")
    g.span(-3.56, -3.06, 3.70, 4.28, 0.05, 0.68, "ivory")
    g.part("维修家具/多门矮柜")
    g.span(-3.58, -3.01, 4.55, 7.05, 0.00, 0.725, "ply")
    if LIGHT:
        for dy in (4.58, 5.18, 5.78, 6.40):
            g.span(-3.01, -3.001, dy, dy + 0.56, 0.06, 0.68, "walnut")

        # 台面上蓝色防静电维修垫与绿色零件格盒
        for my in (4.95, 5.85):
            g.span(-3.50, -3.04, my, my + 0.62, 0.76, 0.766, "q37_mat_blue")
        g.span(-3.54, -3.26, 4.35, 4.80, 0.76, 0.90, "sea")
        g.span(-3.52, -3.20, 6.45, 6.92, 0.76, 0.88, "milk")
    else:
        closeup.repair(col, art)
    # 北端五层开放式黑钢架（替代原实心灰大块）
    g.part("后钢架/后区钢架")
    for sx in (-3.56, -3.16):
        for sy in (7.14, 8.06):
            g.span(sx - 0.016, sx + 0.016, sy - 0.016, sy + 0.016, 0.00, 1.86, "black")
    for idx_z, zs in enumerate((0.12, 0.52, 0.92, 1.32, 1.72)):
        g.part(f"后钢架/后区钢架/层板 {idx_z + 1}")
        g.span(-3.58, -3.14, 7.12, 8.08, zs, zs + 0.025, "graphite")
        if idx_z == 0:
            g.part("后钢架/底层木箱")
            g.span(-3.54, -3.18, 7.30, 7.92, zs + 0.025, zs + 0.34, "oak")
        elif idx_z < 4:
            if idx_z != 3:
                g.part(f"后钢架/纸箱 {idx_z}")
                g.span(-3.54, -3.20, 7.20, 7.65, zs + 0.025, zs + 0.28, "paper")
            g.part(f"后钢架/蓝箱 {idx_z}")
            g.span(-3.52, -3.22, 7.72, 8.00, zs + 0.025, zs + 0.24, "shellblue")
    # 两面丝绒锦旗（黑钢架旁挂旗 + 北墙挂旗）
    g.part("后钢架/架侧锦旗")
    _pennant(g, art, (-3.12, 7.46, 1.54), (1.0, 0.0, 0.0), 0.48, 0.66)
    g.part("后墙收纳/北墙锦旗")
    _pennant(g, art, (-1.24, 8.77, 1.86), (0.0, -1.0, 0.0), 0.52, 0.72)
    # 219 帧 4155、4850：钟在转角东侧白墙，挂机在北墙上方。
    g.part("后墙收纳/挂钟")
    g.tube((-0.18, 8.05, 1.98), (-0.22, 8.05, 1.98), 0.16, "alu", n=32)
    art.put(g, "clock", (-0.222, 8.05, 1.98), -Y, 0.32, 0.32, "paint")
    g.part("后墙收纳/北墙空调")
    g.span(-1.40, -0.45, 8.56, 8.80, 2.60, 2.89, "acunit")
    g.span(-1.36, -0.49, 8.548, 8.56, 2.622, 2.67, "graphite")
    g.part("后墙收纳/北墙空调/百叶")
    for z in (2.63, 2.644, 2.658):
        g.box((-0.925, 8.544, z), (0.844, 0.012, 0.004), "metalwhite")
    g.part("后墙收纳/北墙空调/管线")
    g.path([(-0.45, 8.74, 2.68), (-0.33, 8.74, 2.63), (-0.24, 8.74, 2.46),
            (-0.24, 8.74, 2.31)], 0.026, "milk", n=8)
    if not LIGHT:
        closeup.hanging_lamp(g)
    # 北墙六格开放木柜
    g.part("后墙收纳/六格木柜")
    g.span(-1.60, -0.82, 8.42, 8.78, 0.00, 0.04, "ply")
    for sx in (-1.60, -1.22, -0.85):
        g.span(sx, sx + 0.03, 8.42, 8.78, 0.04, 1.16, "ply")
    for zs in (0.40, 0.78, 1.13):
        g.span(-1.60, -0.82, 8.42, 8.78, zs, zs + 0.03, "ply")
    g.part("后墙收纳/木柜左箱")
    g.span(-1.54, -1.26, 8.48, 8.74, 0.43, 0.64, "oak")
    g.part("后墙收纳/木柜右箱")
    g.span(-1.16, -0.90, 8.48, 8.74, 0.81, 1.02, "ivory")
    g.commit()

    if not LIGHT:
        closeup.lounge(col, art)
        closeup.desk(col, art)
    detail.workspace(col, art, LIGHT)
    detail.fixtures(col, LIGHT)
    g = editable.Batch(col, "中央四拼长桌工作岛与弓形网布椅")
    # 拆分为 4 张独立桌面（2×2 拼接留 4 mm 接缝）
    for ix, (tx0, tx1) in enumerate(((-2.36, -1.682), (-1.678, -1.00))):
        for iy, (ty0, ty1) in enumerate(((4.30, 5.648), (5.652, 7.00))):
            desk = f"四拼桌/工作桌 {1 + 2 * ix + iy:02}"
            g.part(desk, ((tx0 + tx1) / 2, (ty0 + ty1) / 2, 0))
            g.span(tx0, tx1, ty0, ty1, 0.71, 0.75, "beech")
            g.part(desk + "/桌腿")
            for lx in (tx0 + 0.06, tx1 - 0.06):
                for ly in (ty0 + 0.06, ty1 - 0.06):
                    g.span(lx - 0.018, lx + 0.018, ly - 0.018, ly + 0.018, 0.00, 0.71, "sash")
    # 桌面陈设：2 台笔记本、蓝色小维修垫、插线板、笔记本与水杯
    laptops = ((-1.92, 4.92, math.radians(-18)), (-1.42, 6.20, math.radians(155)))
    for number, (lpx, lpy, lyaw) in enumerate(laptops, 1):
        laptop = f"桌面电子/笔记本电脑 {number:02}"
        g.part(laptop, (lpx, lpy, 0.751), lyaw)
        g.box((lpx, lpy, 0.758), (0.34, 0.24, 0.014), "alu", lyaw)
        c_l, s_l = math.cos(lyaw), math.sin(lyaw)
        scr_p = (lpx - 0.12 * s_l, lpy + 0.12 * c_l, 0.86)
        g.part(laptop + "/屏盖", (scr_p[0], scr_p[1], 0.765), lyaw)
        g.box(scr_p, (0.34, 0.012, 0.21), "graphite", lyaw)
    g.part("桌面用品/蓝色维修垫")
    g.span(-1.62, -1.24, 4.65, 5.05, 0.75, 0.755, "q37_mat_blue")
    g.part("桌面电子/插线板")
    g.span(-1.80, -1.56, 5.55, 5.63, 0.75, 0.778, "milk")
    g.part("桌面电子/插线板电缆")
    props.cable(g, [(-1.60, 5.63, 0.754), (-1.52, 5.84, 0.754), (-1.45, 6.08, 0.754)], r=0.004)
    g.part("桌面用品/便笺本")
    props.pad(g, (-2.05, 5.85, 0.75), -0.30, size=0.18)
    g.part("桌面用品/马克杯")
    props.cup(g, (-1.24, 5.38, 0.75))
    for number, cy in enumerate((4.85, 5.65, 6.45), 1):
        g.part(f"工作椅/西排弓形椅 {number:02}")
        _bow_mesh_chair(g, -2.58, cy, math.radians(90 + (cy - 5.65) * 5))
        g.part(f"工作椅/东排弓形椅 {number:02}")
        _bow_mesh_chair(g, -0.77, cy, math.radians(-90 + (cy - 5.65) * 7))
    g.commit()


def _build_ceiling(f, props, col, art):
    """07 · 顶棚与主次梁（独立集合，支持一键隐藏看俯视透视）。"""
    g = editable.Batch(col, "顶棚楼板与纵横主梁")
    g.part("梁板/西顶板")
    g.span(-3.70, -0.10, 0.00, 8.90, CEIL_Z, 3.42, "chalk")
    g.part("梁板/东顶板")
    g.span(-0.10, 5.50, 0.00, 8.90, CEIL_Z, 3.42, "graphite")
    g.part("梁板/前横梁")
    g.span(-3.65, 5.45, 1.85, 2.35, BEAM_Z, CEIL_Z, "slate")
    g.part("梁板/后横梁")
    g.span(-3.65, 5.45, 5.15, 5.55, 2.78, CEIL_Z, "slate")
    g.part("梁板/纵梁")
    g.span(-0.22, 0.05, 0.00, 8.85, BEAM_Z, CEIL_Z, "slate")
    g.commit()

    g = editable.Batch(col, "顶棚灯具、导轨射灯与红管绿藤")
    for number, cy in enumerate((3.40, 5.75, 7.75), 1):
        g.part(f"顶灯/双管灯 {number:02}")
        props.fluorescent(g, (-1.80, cy, CEIL_Z - 0.02), w=0.55, d=1.15, count=2, n=6)
    # 展厅黑色导轨与 12 只圆筒射灯
    for cx in (2.32, 3.78):
        g.part(f"轨道灯/{'西' if cx < 3 else '东'}导轨")
        g.span(cx - 0.025, cx + 0.025, 2.50, 8.20, 2.98, 3.02, "black")
        for number, sy in enumerate((3.10, 4.30, 5.50, 6.70, 7.90), 1):
            g.part(f"轨道灯/{'西' if cx < 3 else '东'}射灯 {number:02}", (cx, sy, 2.98))
            g.tube((cx, sy, 2.98), (cx, sy, 2.90), 0.012, "black", n=6)
            g.tube((cx, sy, 2.88), (cx + (0.06 if cx > 3.0 else -0.06), sy + 0.05, 2.80), 0.036, "black", n=8)
            g.tube(
                (cx + (0.055 if cx > 3.0 else -0.055), sy + 0.045, 2.805),
                (cx + (0.065 if cx > 3.0 else -0.065), sy + 0.055, 2.795),
                0.028,
                "bulb",
                n=8,
            )
    g.part("轨道灯/后导轨")
    g.span(0.95, 2.25, 7.925, 7.975, 2.98, 3.02, "black")
    for sx in (1.20, 1.85):
        g.part(f"轨道灯/后射灯 {1 if sx < 1.5 else 2:02}", (sx, 7.95, 2.98))
        g.tube((sx, 7.95, 2.98), (sx, 7.95, 2.90), 0.012, "black", n=6)
        g.tube((sx, 7.95, 2.88), (sx, 8.05, 2.80), 0.036, "black", n=8)
    # 横梁下消防红管与螺旋常春藤绿叶簇
    g.part("消防管与绿植/消防红管")
    g.tube((-3.55, 2.08, 2.66), (5.30, 2.08, 2.66), 0.024, "q37_portal_red", n=10)
    for hx in (-3.20, -1.60, 0.20, 2.20, 4.00):
        g.tube((hx, 2.08, 2.66), (hx, 2.08, BEAM_Z + 0.02), 0.008, "alu", n=6)
    if not LIGHT:
        closeup.ceiling(col, art)
    g.part("消防管与绿植/消防红管")
    detail.ivy(g, art)
    g.commit()


def _setup_lighting_and_cameras(f, scene, col):
    """08 · 保留原 21 个机位，第 22–26 帧用于 R3.5 对照验收。"""
    ident = f.matrix((0, 0, 0))
    detail.lighting(scene, col)
    closeup.lights(col)

    shots = (
        ("01 · 门头正立面", (-0.10, -7.40, 1.62), (0.50, 1.20, 1.48), 26.0, "preview_01_facade.png", False),
        (
            "02 · 空间轴测总览",
            (-8.60, -8.80, 10.60),
            (0.90, 4.30, 1.00),
            32.0,
            "preview_02_cutaway.png",
            True,
        ),
        (
            "03 · 蓝色科创展厅",
            (1.20, 1.10, 1.58),
            (1.85, 6.40, 1.38),
            20.0,
            "preview_03_exhibition.png",
            False,
        ),
        (
            "04 · 党团与计维工作室",
            (-2.25, 8.10, 1.62),
            (0.55, 2.40, 1.30),
            20.0,
            "preview_04_studio.png",
            False,
        ),
        (
            "05 · 门厅回望与双展廊",
            (1.15, 3.20, 1.56),
            (1.10, -0.40, 1.35),
            20.0,
            "preview_05_foyer.png",
            False,
        ),
        (
            "06 · 后区双室连通视轴",
            (1.55, 7.15, 1.54),
            (-2.40, 5.80, 1.25),
            20.0,
            "preview_06_crossover.png",
            False,
        ),
        ("07 · 展岛与东墙", (0.48, 2.59, 1.61), (2.97, 5.39, 1.21), 18.5, "preview_07_island.png", False),
        (
            "08 · 工作室维修边台",
            (-0.46, 3.74, 1.55),
            (-2.68, 6.22, 1.21),
            22.0,
            "preview_08_bench.png",
            False,
        ),
        ("09 · 展厅回望门廊", (1.32, 5.36, 1.57), (1.10, 1.46, 1.39), 18.0, "preview_09_return.png", False),
        ("10 · 党建灯箱与门厅", (1.31, 3.98, 1.53), (3.01, 1.88, 1.51), 19.0, "preview_10_lobby.png", False),
        ("11 · 荣誉展廊", (2.54, 0.14, 1.31), (4.08, 1.71, 1.19), 15.4, "preview_11_awards.png", False),
        (
            "12 · 工作岛与接待区",
            (-3.065, 6.97, 1.48),
            (-1.92, 3.38, 1.11),
            23.0,
            "preview_12_lounge.png",
            False,
        ),
        (
            "13 · 硅胶垫与工具架",
            (-2.535, 4.668, 1.541),
            (-3.295, 5.206, 0.882),
            34.5,
            "preview_13_repair.png",
            False,
        ),
        (
            "14 · 奖杯与硬件盒",
            (3.047, 0.172, 1.347),
            (4.04, 1.572, 0.688),
            24.0,
            "preview_14_cups.png",
            False,
        ),
        (
            "15 · 接待角与开放书架",
            (-1.48, 4.187, 1.461),
            (-2.421, 2.508, 0.783),
            23.0,
            "preview_15_sofa.png",
            False,
        ),
        (
            "16 · 立德树人与东墙灯箱",
            (3.139, 5.321, 1.477),
            (5.37, 5.82, 1.492),
            14.0,
            "preview_16_ribbon.png",
            False,
        ),
        (
            "17 · 测试工位和后墙",
            (2.29, 6.962, 1.412),
            (0.883, 8.228, 1.05),
            21.5,
            "preview_17_testing.png",
            False,
        ),
        ("18 · 维修台全貌", (-0.31, 5.32, 1.51), (-3.39, 5.168, 1.294), 23.0, "preview_18_wall.png", False),
        (
            "19 · 入口格栅与立体院名",
            (-4.3, -3.97, 2.383),
            (-2.04, -0.08, 2.555),
            32.0,
            "preview_19_sign.png",
            False,
        ),
        ("20 · 去顶正交平面", (0.9, 3.25, 16), (0.9, 3.25, 0), 32.0, "preview_20_plan.png", True),
        (
            "21 · 风采墙与奖牌",
            (-0.31, 0.175, 1.452),
            (-2.169, 1.756, 1.076),
            18.5,
            "preview_21_honors.png",
            False,
        ),
        ("22 · 工作室隔墙", (-2.87, 6.15, 1.58), (-0.18, 6.63, 1.46), 15, "preview_22_partition.png", False),
        ("23 · 通道双柱", (1.20, 4.25, 1.55), (1.20, 2.10, 1.45), 15.5, "preview_23_columns.png", False),
        ("24 · 院名和门套", (0.40, -5.8, 2.05), (0.40, 0, 2.05), 23, "preview_24_portals.png", False),
        ("25 · 工作室东北角", (-2.44, 6.34, 1.64), (-0.62, 8.37, 1.89), 23, "preview_25_clock.png", False),
        ("26 · 展柱灯箱", (2.84, 2.47, 1.47), (3.05, 4.06, 1.32), 22, "preview_26_panels.png", False),
    )
    scene.frame_start = 1
    scene.frame_end = len(shots)
    cams = []
    for frame_i, (title, eye, aim, lens, filename, cutaway) in enumerate(shots, 1):
        p = f.pose(ident, eye, aim, lens, title, stop=5.6)
        cam_obj = f.cam(scene, p, col)
        if frame_i >= 13:
            cam_obj.data.dof.aperture_fstop = 9.0
        if frame_i == 20:
            cam_obj.data.type = "ORTHO"
            cam_obj.data.ortho_scale = 21.23
            cam_obj.data.dof.use_dof = False
        mark = scene.timeline_markers.new(title, frame=frame_i)
        mark.camera = cam_obj
        if frame_i == 1:
            scene.camera = cam_obj
        cams.append((cam_obj, filename, cutaway))
    return cams


def _validate_scene(scene, expected_collections):
    """核验网格合法性、无外链依赖及评估后总三角面边界。"""
    assert not bpy.data.libraries, "禁止包含外部库链接"
    assert not any(i.filepath and not i.packed_file for i in bpy.data.images), "禁止包含外部图片依赖"
    assert not bpy.data.fonts, "禁止外部字体依赖"
    atlas = bpy.data.images["prints.png"]
    assert atlas.packed_file and atlas.has_data and atlas.size[0] > 0, "印刷图集未打包"
    assert len(scene.timeline_markers) == scene.frame_end and all(m.camera for m in scene.timeline_markers)
    names = {c.name for c in scene.collection.children}
    assert set(expected_collections) == names, f"集合差异: {set(expected_collections) ^ names}"

    dg = bpy.context.evaluated_depsgraph_get()
    total_tris = 0
    mesh_count = 0
    for obj in scene.objects:
        if obj.type != "MESH":
            continue
        mesh_count += 1
        assert not obj.data.validate(verbose=True), f"非法网格: {obj.name}"
        ev_mesh = obj.evaluated_get(dg).data
        total_tris += sum(max(0, len(poly.vertices) - 2) for poly in ev_mesh.polygons)
    limit = 40000 if LIGHT else 220000
    assert total_tris < limit, f"模型评估三角面超出阈值: {total_tris}"
    return {
        "triangle_limit": limit,
        "objects": len(scene.objects),
        "meshes": mesh_count,
        "triangles": total_tris,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True, help="输出目录（写入 .blend、预览图与核验报告）")
    parser.add_argument("--preview", action="store_true", help="渲染 26 张多视角 Cycles 验收图")
    parser.add_argument("--editable", action="store_true", help="生成按实体和零件拆分的精细编辑版")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])

    if args.editable and LIGHT:
        parser.error("--editable 需要精细版，请取消 ZHANGUAN_LIGHT。")
    editable.ENABLED = args.editable
    dest = args.out.expanduser().resolve()
    dest.mkdir(parents=True, exist_ok=True)
    blend_path = dest / "Wushan-Zhanguan-Studio.blend"
    report_path = dest / "Wushan-Zhanguan-Studio.json"
    if blend_path.exists() or report_path.exists() or (args.preview and any(dest.glob("preview_*.png"))):
        parser.error("目标工程或预览已存在，请换一个 --out 目录。")
    if not bpy.app.background or bpy.data.filepath:
        parser.error("请在新的 Blender 后台进程运行本脚本。")

    bpy.ops.wm.read_factory_settings(use_empty=True)
    _register_materials(finish60)
    detail.finishes()
    closeup.finishes()
    art = detail.Prints()

    scene = bpy.context.scene
    scene.name = "五山 · 启林37栋社区空间模型"
    scene.unit_settings.system = "METRIC"

    col_names = (
        "01 · 场地与外立面门头",
        "02 · 结构柱网与外围墙体",
        "03 · 前侧双橱窗展廊",
        "04 · 蓝色科创展厅",
        "05 · 中轴隔墙与连通门洞",
        "06 · 党团活动与计维工作室",
        "07 · 顶棚与主次梁",
        "08 · 灯光与走查机位",
    )
    cols = {name: f.group(scene.collection, name) for name in col_names}
    if args.editable:
        for number, group in enumerate(cols.values(), 1):
            group.color_tag = f"COLOR_{number:02}"

    _build_facade(f, props, cols["01 · 场地与外立面门头"], art)
    _build_structure(f, cols["02 · 结构柱网与外围墙体"], art)
    _build_galleries(f, cols["03 · 前侧双橱窗展廊"], art)
    _build_exhibition(f, props, cols["04 · 蓝色科创展厅"], art)
    _build_spine(f, cols["05 · 中轴隔墙与连通门洞"], art)
    _build_studio(f, props, cols["06 · 党团活动与计维工作室"], art)
    _build_ceiling(f, props, cols["07 · 顶棚与主次梁"], art)
    art.finish()
    cams = _setup_lighting_and_cameras(f, scene, cols["08 · 灯光与走查机位"])

    scene.render.engine = "CYCLES"
    if args.editable:
        scene.cycles.device = "GPU"
        scene.cycles.preview_samples = 64
        scene.cycles.use_preview_denoising = True
    scene.cycles.samples = 64
    scene.cycles.max_bounces = 7
    scene.cycles.transparent_max_bounces = 16
    scene.cycles.sample_clamp_indirect = 5
    scene.cycles.adaptive_threshold = 0.021
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 1920, 1080
    scene.render.resolution_percentage = 100
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.view_settings.exposure = -0.53

    # 轴测保留旧镜头，平面使用正交机位。将顶棚去顶显隐写入时间线。
    overview = [i for i, (_, _, cutaway) in enumerate(cams, 1) if cutaway]
    cut_objects = list(cols["07 · 顶棚与主次梁"].objects)
    for obj in cut_objects:
        for frame in sorted({index + offset for index in overview for offset in (-1, 0, 1)}):
            obj.hide_render = obj.hide_viewport = frame in overview
            obj.keyframe_insert(data_path="hide_render", frame=frame)
            obj.keyframe_insert(data_path="hide_viewport", frame=frame)
    scene.frame_set(1)
    # 使用户打开时直接看到可操作的首帧机位，材质预览由用户按需切换。
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == "VIEW_3D":
                view = area.spaces.active
                view.clip_start = 0.01
                view.clip_end = 300
                view.region_3d.view_location = (0.9, 4.2, 1.3)
                view.region_3d.view_distance = 12
                view.region_3d.view_perspective = "CAMERA"
                view.shading.color_type = "MATERIAL"
                view.shading.show_cavity = True
                view.overlay.show_relationship_lines = False
                view.overlay.show_extras = False
    if args.editable:
        index = editable.organize(scene)
        scene.frame_set(2)
        for area in bpy.context.screen.areas:
            if area.type == "VIEW_3D":
                region = area.spaces.active.region_3d
                region.view_perspective = "PERSP"
                region.view_rotation = V((-3, 6, -11)).to_track_quat("-Z", "Y")
                region.view_location = (0.9, 4.2, 1.25)
                region.view_distance = 17
    stats = _validate_scene(scene, col_names)
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path), compress=True)

    previews = []
    if args.preview:
        # 只给本次预览进程启用 OptiX，不改本机偏好或工程的默认设备。
        if os.environ.get("ZHANGUAN_OPTIX") == "1":
            prefs = bpy.context.preferences.addons["cycles"].preferences
            devices = prefs.get_devices_for_type("OPTIX")
            if any(d.type == "OPTIX" for d in devices):
                prefs.compute_device_type = "OPTIX"
                for device in devices:
                    device.use = device.type == "OPTIX"
                scene.cycles.device = "GPU"
        for frame_i, (cam_obj, filename, _) in enumerate(cams, 1):
            scene.frame_set(frame_i)
            scene.camera = cam_obj
            out_png = dest / filename
            scene.render.filepath = str(out_png)
            bpy.ops.render.render(write_still=True)
            previews.append(filename)
        scene.frame_set(1)
        scene.camera = cams[0][0]

    report = {
        "site": "启林37栋首层数信/软件学院社区空间",
        "mode": "standalone-realistic-r3.5-light" if LIGHT else "standalone-realistic-r3.5",
        "envelope_m": {
            "width_x": ROOM_X1 - ROOM_X0,
            "depth_y": ROOM_Y1 - ROOM_Y0,
            "clear_height_z": CEIL_Z,
            "beam_bottom_z": BEAM_Z,
        },
        "collections": list(col_names),
        "stats": stats,
        "packed_images": [i.name for i in bpy.data.images if i.packed_file],
        "previews": previews,
        "camera_markers": {str(i): cam.name for i, (cam, _, _) in enumerate(cams, 1)},
        "cutaway_frames": overview,
        "resolution": [scene.render.resolution_x, scene.render.resolution_y],
    }
    if args.editable:
        report["mode"] = "standalone-realistic-r3.5-editable"
        report["editing"] = index
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print("BUILT_ZHANGUAN", json.dumps(stats, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    main()
