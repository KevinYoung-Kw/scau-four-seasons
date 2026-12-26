# SPDX-License-Identifier: GPL-3.0-only
"""泰山 · 东区运动场北侧运动带（TS-013）Blender 复建入口。

纯源码生成，零外部图片/二进制依赖。树木默认生成带 reuseCampusTree=True 的轻量审阅代理，
总装接入整校正式植栽层（或本地 Cycles 预览替换为 MIT 引擎阔叶树）时按标记替换即可。
"""
from __future__ import annotations
import argparse
import json
import math
from pathlib import Path
import sys
import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import config as C
from geom import (
    MeshBatch,
    add_box,
    add_cylinder,
    add_cylinder_between,
    add_dome_cap,
    add_ellipsoid,
    add_prism,
)
from materials import build_palette
import verify as verify_mod

ROOT = "TS13 · 东区运动场北侧设施"


def collection(name: str = ROOT):
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        bpy.context.scene.collection.children.link(col)
    return col


def _terrain_z_sampler():
    """若当前场景含全校真实地形网格，返回按世界 XY 采样地表 Z 的闭包，否则返回 None。"""
    scene = getattr(bpy.context, "scene", None)
    if scene is None:
        return None
    t_ob = next(
        (ob for ob in scene.objects if ob.type == "MESH" and not ob.hide_render
         and "五山地貌 · DSM 滤波与场坪修正" in ob.name),
        None,
    )
    if t_ob is None:
        return None
    inv = t_ob.matrix_world.inverted()
    down = (inv.to_3x3() @ Vector((0.0, 0.0, -1.0))).normalized()

    def sample(x: float, y: float):
        orig = inv @ Vector((x, y, 250.0))
        hit, loc, _, _ = t_ob.ray_cast(orig, down)
        if not hit:
            return None
        return (t_ob.matrix_world @ loc).z

    return sample


def _build_ground_and_drains(col, mats, z_at=None):
    """跑道外灰蓝缓冲带、环场镂空排水格栅、亮蓝健身带、西红砖入口广场、自然泥土树带与北侧排水沟。"""
    z = C.Z_GROUND
    z_skirt = C.Z_BASE - 0.15  # 深入 R74.4 场坪地表 (6.286 m) 以下 0.086 m，杜绝任何底缘悬空
    # 1. 灰蓝色颗粒塑胶缓冲带（紧贴 r=47.50 m 外缘，零重叠、齐平跑道外圈）
    add_prism(col, "TS13 · 跑道外侧灰蓝铺地", C.TRACKSIDE_POLY, z_skirt, z + 0.032, mats["trackside_blue"])
    # 2. 环场混凝土窄压边石
    add_prism(col, "TS13 · 环场格栅混凝土压边", C.CURB_POLY, z_skirt, z + 0.044, mats["concrete"])
    # 3. 亮天蓝色颗粒塑胶健身带（西起肋木架，东止东云梯外侧）
    add_prism(col, "TS13 · 蓝色弹性带主体", C.PATH_POLY, z_skirt, C.Z_PAD_TOP, mats["rubber_blue"])
    # 4. 亮蓝带北侧旧红砖窄收边带
    add_prism(col, "TS13 · 蓝带北沿旧红砖收边", C.BRICK_BORDER_POLY, z_skirt, z + 0.036, mats["brick_paver"])
    # 5. 西南门外旧联锁红砖入口广场
    add_prism(col, "TS13 · 门区红灰砖铺地", C.WEST_PLAZA_POLY, z_skirt, z + 0.038, mats["brick_paver"])
    # 6. 南树带、北树带与西侧草地自然泥土面
    add_prism(col, "TS13 · 南侧树带自然泥土面", C.SOUTH_TREE_DIRT_POLY, z_skirt, z + 0.022, mats["earth"])
    if z_at is None:
        add_prism(col, "TS13 · 球场北侧树带自然泥土面", C.NORTH_TREE_DIRT_POLY, z_skirt, z + 0.024, mats["earth"])
    else:
        # 整校真实地形下，北侧树带随坡面采样贴合铺设，避免平土板被北侧抬升地形埋没
        p_sw, p_se, p_ne, p_nw = C.NORTH_TREE_DIRT_POLY
        nx_seg, ny_seg = 24, 3
        verts, faces = [], []
        for j in range(ny_seg + 1):
            v = j / ny_seg
            x0 = p_sw[0] + (p_nw[0] - p_sw[0]) * v
            y0 = p_sw[1] + (p_nw[1] - p_sw[1]) * v
            x1 = p_se[0] + (p_ne[0] - p_se[0]) * v
            y1 = p_se[1] + (p_ne[1] - p_se[1]) * v
            for i in range(nx_seg + 1):
                u = i / nx_seg
                px = x0 + (x1 - x0) * u
                py = y0 + (y1 - y0) * u
                tz = z_at(px, py)
                pz = max(z + 0.024, (tz + 0.022) if tz is not None else (z + 0.024))
                verts.append((px, py, pz))
        row_len = nx_seg + 1
        for j in range(ny_seg):
            for i in range(nx_seg):
                a = j * row_len + i
                b = a + 1
                c = a + row_len + 1
                d = a + row_len
                faces.append((a, b, c, d))
        mesh = bpy.data.meshes.new("TS13 · 球场北侧树带自然泥土面")
        mesh.from_pydata(verts, [], faces)
        mesh.update()
        mesh.materials.append(mats["earth"])
        ob = bpy.data.objects.new("TS13 · 球场北侧树带自然泥土面", mesh)
        col.objects.link(ob)
    add_prism(col, "TS13 · 球场西侧枯叶草地", C.WEST_LAWN_POLY, z_skirt, z + 0.020, mats["lawn_earth"])

    # 7. 环场拼装镂空排水格栅（深槽 + 蓝灰拼装格栅 + 局部深色金属格栅，按实拍三排孔结构合并批次）
    trench_batch = MeshBatch("TS13 · 环场排水沟槽底", mats["drain_trench"])
    blue_grate = MeshBatch("TS13 · 环场排水格栅", mats["drain_blue"])
    dark_grate = MeshBatch("TS13 · 环场深色排水格栅段", mats["drain_dark"])
    for idx, (a, b) in enumerate(zip(C.DRAIN_CENTER, C.DRAIN_CENTER[1:])):
        dx, dy = b[0] - a[0], b[1] - a[1]
        seg_len = math.hypot(dx, dy)
        if seg_len < 1e-4:
            continue
        ang = math.atan2(dy, dx)
        mx, my = 0.5 * (a[0] + b[0]), 0.5 * (a[1] + b[1])
        trench_batch.add_box((mx, my, z + 0.015), (seg_len + 0.01, C.DRAIN_WIDTH_M, 0.038), ang)
        # 视频 t098/t102/t120 可见西门弯道夹杂几段暗铁色格栅，其余主体为深蓝灰格栅
        target_batch = dark_grate if (idx % 17 in (4, 5) or idx < 8) else blue_grate
        # 两条纵框 + 两条内纵肋 + 横向格栅齿（留出清晰透黑缝隙）
        tx, ty = dx / seg_len, dy / seg_len
        nx, ny = -ty, tx
        for off in (-0.155, -0.052, 0.052, 0.155):
            target_batch.add_box((mx + nx * off, my + ny * off, z + 0.036),
                                 (seg_len - 0.012, 0.024, 0.016), ang)
        n_ribs = max(4, int(round(seg_len / 0.11)))
        for k in range(n_ribs):
            t = (k + 0.5) / n_ribs
            rx, ry = a[0] + dx * t, a[1] + dy * t
            target_batch.add_box((rx, ry, z + 0.037), (0.030, C.DRAIN_WIDTH_M - 0.018, 0.015), ang)
    trench_batch.finish(col)
    blue_grate.finish(col)
    dark_grate.finish(col)

    # 8. 西门斜向排水沟（从球场西南角斜连至环场格栅，见视频 t106/t115/t120）
    _add_linear_grate_trench(
        col, mats, "TS13 · 西门斜向排水沟",
        (602.60, -264.10), C.track_arc_frame(124.0, C.DRAIN_OUTER_M)[:2],
        width=0.38, z_top=z + 0.040,
    )
    # 9. 大屏东侧直线排水沟（见视频 t024）
    _add_linear_grate_trench(
        col, mats, "TS13 · 大屏东侧排水沟",
        (653.40, -264.00), C.track_arc_frame(47.0, C.DRAIN_OUTER_M)[:2],
        width=0.36, z_top=z + 0.040,
    )
    # 10. 篮球场北边缘下凹混凝土排水沟与条缝盖板（见 photo 733 与 t132）
    _add_linear_grate_trench(
        col, mats, "TS13 · 球场北侧排水沟",
        (C.FENCE_X_WEST + 0.10, C.NORTH_DRAIN_Y),
        (C.FENCE_X_EAST - 0.10, C.NORTH_DRAIN_Y),
        width=C.NORTH_DRAIN_WIDTH_M, z_top=z + 0.042,
    )

    # 11. 嵌在亮蓝健身带里的方形树池（紧邻肋木架与双杠之间，见 t080/t092）
    px, py, tx, ty, nx, ny, tyaw = C.track_arc_frame(C.EMBEDDED_TREE_PIT_DEG, C.EMBEDDED_TREE_PIT_OFFSET_M)
    pit_w, pit_d = 2.08, 1.72
    add_box(col, "TS13 · 蓝带内嵌树池土面", (px, py, C.Z_PAD_TOP + 0.004), (pit_w - 0.14, pit_d - 0.14, 0.024), mats["earth"], tyaw)
    curb_batch = MeshBatch("TS13 · 蓝带内嵌树池压边", mats["concrete"])
    for side in (-1, 1):
        curb_batch.add_box((px + nx * side * (pit_d / 2), py + ny * side * (pit_d / 2), C.Z_PAD_TOP + 0.008),
                           (pit_w + 0.08, 0.08, 0.032), tyaw)
        curb_batch.add_box((px + tx * side * (pit_w / 2), py + ty * side * (pit_w / 2), C.Z_PAD_TOP + 0.008),
                           (0.08, pit_d, 0.032), tyaw)
    curb_batch.finish(col)

    # 12. 球场南侧混凝土小压边
    add_box(
        col, "TS13 · 篮球场南侧混凝土压边",
        (0.5 * (C.FENCE_X_WEST + C.FENCE_X_EAST), C.FENCE_Y_SOUTH - 0.08, z + 0.032),
        (C.FENCE_X_EAST - C.FENCE_X_WEST, 0.16, 0.064), mats["concrete"],
    )


def _add_linear_grate_trench(col, mats, prefix: str, p0, p1, width: float, z_top: float):
    dx, dy = p1[0] - p0[0], p1[1] - p0[1]
    length = math.hypot(dx, dy)
    if length < 0.2:
        return
    ang = math.atan2(dy, dx)
    mx, my = 0.5 * (p0[0] + p1[0]), 0.5 * (p0[1] + p1[1])
    tx, ty = dx / length, dy / length
    nx, ny = -ty, tx
    trench = MeshBatch(prefix + "沟体", mats["drain_trench"])
    kerb = MeshBatch(prefix + "混凝土侧边", mats["concrete"])
    grate = MeshBatch(prefix + "盖板", mats["drain_dark"])
    trench.add_box((mx, my, z_top - 0.028), (length, width, 0.048), ang)
    for side in (-1, 1):
        off = side * (width / 2 + 0.045)
        kerb.add_box((mx + nx * off, my + ny * off, z_top - 0.012), (length, 0.09, 0.044), ang)
    # 盖板纵边与密集横条缝
    for off in (-width * 0.42, 0.0, width * 0.42):
        grate.add_box((mx + nx * off, my + ny * off, z_top - 0.004), (length, 0.026, 0.016), ang)
    n_slats = max(6, int(round(length / 0.10)))
    for k in range(n_slats):
        t = (k + 0.5) / n_slats
        sx, sy = p0[0] + dx * t, p0[1] + dy * t
        grate.add_box((sx, sy, z_top - 0.003), (0.028, width - 0.02, 0.016), ang)
    trench.finish(col)
    kerb.finish(col)
    grate.finish(col)


def _disc_details(col, mats, rim_batch, center, axis, tangent, side, radius, depth):
    """外卷边、轴承端盖和偏心握柄跟随盘面姿态。尺寸按 t055 / t068 比例估计。"""
    front = center + axis * depth
    up = axis.cross(tangent).normalized()
    circle = []
    for k in range(48):
        angle = math.tau * k / 48
        spoke = tangent * math.cos(angle) + up * math.sin(angle)
        circle.append(front + spoke * (radius - 0.013) + axis * 0.004)
    rim_batch.add_tube(circle, axis, 0.014, closed=True, sides=8)
    add_cylinder_between(col, "TS13 · 圆盘轴承端盖", front + axis * 0.012, front + axis * 0.034,
                         0.033, mats["fitness_metal"], 16)
    grip = front + (side * tangent * 0.47 - up * 0.51) * radius
    add_cylinder_between(col, "TS13 · 圆盘偏心转轴", grip - axis * 0.006, grip + axis * 0.060,
                         0.012, mats["fitness_metal"], 12)
    add_cylinder_between(col, "TS13 · 圆盘转手握柄", grip + axis * 0.028, grip + axis * 0.095,
                         0.021, mats["steel"], 16)


def _build_fitness_lineup(col, mats):
    """按 7 张照片 + 169 秒视频由西向东精确复建全套健身器材。"""
    z0 = C.Z_PAD_TOP
    # 对标 747 实拍：立柱底环与柱身同为深绿烤漆套环，简洁贴地无突兀亮银圈
    feet = MeshBatch("TS13 · 健身器材金属法兰底环", mats["green_steel"])
    end_caps = MeshBatch("TS13 · 双杠与肋木横杆端盖", mats["fitness_metal"])

    def foot(x, y, radius, ground=z0):
        feet.add_rod((x, y, ground), (x, y, ground + 0.011), radius + 0.015, 20)
        feet.add_rod((x, y, ground + 0.009), (x, y, ground + 0.026), radius + 0.006, 20)

    # ① 西段 2 跨深绿色肋木架/爬梯架（t080/t092/t098/706）
    rib_pts = [C.track_arc_frame(d, C.RIB_LADDER_OFFSET_M)[:2] for d in C.RIB_LADDER_DEGS]
    for i, (x, y) in enumerate(rib_pts, 1):
        foot(x, y, 0.052)
        add_cylinder(col, f"TS13 · 肋木架立柱 {i:02d}", (x, y, z0 + C.RIB_LADDER_HEIGHT_M / 2),
                     0.052, C.RIB_LADDER_HEIGHT_M, mats["green_steel"], 12)
        add_dome_cap(col, f"TS13 · 肋木架柱顶白帽 {i:02d}", (x, y, z0 + C.RIB_LADDER_HEIGHT_M),
                     0.056, mats["white_cap"], 12, 4)
    rib_rungs = MeshBatch("TS13 · 肋木架横杆", mats["green_steel"])
    for a, b in zip(rib_pts, rib_pts[1:]):
        for k in range(7):
            zz = z0 + 0.34 + k * 0.30
            rib_rungs.add_rod((a[0], a[1], zz), (b[0], b[1], zz), 0.020, 8)
            for p, q in ((a, b), (b, a)):
                if p in (rib_pts[0], rib_pts[-1]):
                    tip = Vector((*p, zz))
                    axis = (tip - Vector((*q, zz))).normalized()
                    end_caps.add_rod(tip + axis * 0.044, tip + axis * 0.062, 0.023, 12)
    rib_rungs.finish(col, smooth=True)

    # ② 西段双杠（4 根深绿粗下套筒 + 细上撑柱 + 2 根浅灰长杠，见 t080/t092/706）
    pw = C.track_arc_frame(C.PARALLEL_BAR_DEG_W, C.PARALLEL_BAR_OFFSET_M)
    pe = C.track_arc_frame(C.PARALLEL_BAR_DEG_E, C.PARALLEL_BAR_OFFSET_M)
    for rail_idx, side in enumerate((-1, 1), 1):
        off = side * (C.PARALLEL_BAR_SPACING_M / 2)
        p_a = (pw[0] + pw[4] * off, pw[1] + pw[5] * off)
        p_b = (pe[0] + pe[4] * off, pe[1] + pe[5] * off)
        # 端头外延 0.25 m，双柱设在两端内缩处
        dx, dy = p_b[0] - p_a[0], p_b[1] - p_a[1]
        for end_t, label in ((0.14, "西"), (0.86, "东")):
            px, py = p_a[0] + dx * end_t, p_a[1] + dy * end_t
            foot(px, py, 0.064)
            add_cylinder(col, f"TS13 · 双杠下套筒柱 {rail_idx}{label}", (px, py, z0 + 0.44),
                         0.064, 0.88, mats["green_steel"], 12)
            add_dome_cap(col, f"TS13 · 双杠套筒肩帽 {rail_idx}{label}", (px, py, z0 + 0.88),
                         0.064, mats["green_steel"], 12, 3)
            add_cylinder(col, f"TS13 · 双杠上撑柱 {rail_idx}{label}", (px, py, z0 + 1.18),
                         0.024, 0.62, mats["green_steel"], 10)
        add_cylinder_between(
            col, f"TS13 · 双杠浅灰横杠 {rail_idx}",
            (p_a[0], p_a[1], z0 + C.PARALLEL_BAR_HEIGHT_M),
            (p_b[0], p_b[1], z0 + C.PARALLEL_BAR_HEIGHT_M),
            0.028, mats["fitness_metal"], 12,
        )
        axis = Vector((dx, dy, 0)).normalized()
        for pt, sign in ((p_a, -1), (p_b, 1)):
            tip = Vector((*pt, z0 + C.PARALLEL_BAR_HEIGHT_M))
            end_caps.add_rod(tip - axis * sign * 0.005, tip + axis * sign * 0.014, 0.030, 16)
    end_caps.finish(col)

    # ③ 中段 6 跨高低连体单杠（7 根立柱 + 白顶帽 + 白色卡箍 + 递增高度银灰横杠，见 t055/691/706）
    pull_pts = [C.track_arc_frame(d, C.STEPPED_PULLUP_OFFSET_M)[:2] for d in C.STEPPED_PULLUP_DEGS]
    post_heights = [C.STEPPED_PULLUP_BAR_HEIGHTS[0] + 0.14]
    for i in range(1, len(pull_pts) - 1):
        post_heights.append(max(C.STEPPED_PULLUP_BAR_HEIGHTS[i - 1], C.STEPPED_PULLUP_BAR_HEIGHTS[i]) + 0.14)
    post_heights.append(C.STEPPED_PULLUP_BAR_HEIGHTS[-1] + 0.14)
    for idx, ((x, y), h) in enumerate(zip(pull_pts, post_heights), 1):
        foot(x, y, 0.056)
        add_cylinder(col, f"TS13 · 普通单杠立柱 {idx:02d}", (x, y, z0 + h / 2),
                     0.056, h, mats["green_steel"], 12)
        add_dome_cap(col, f"TS13 · 普通单杠白顶帽 {idx:02d}", (x, y, z0 + h),
                     0.060, mats["white_cap"], 12, 4)
    for idx, (a, b, bh) in enumerate(zip(pull_pts, pull_pts[1:], C.STEPPED_PULLUP_BAR_HEIGHTS), 1):
        add_cylinder_between(
            col, f"TS13 · 普通单杠银色横杆 {idx:02d}",
            (a[0], a[1], z0 + bh), (b[0], b[1], z0 + bh),
            0.024, mats["fitness_metal"], 12,
        )
        # 两侧白色卡箍套环
        for (px, py), (qx, qy) in ((a, b), (b, a)):
            add_cylinder(col, f"TS13 · 单杠白卡箍 {idx:02d}", (px, py, z0 + bh),
                         0.068, 0.09, mats["white_cap"], 12)
            axis = Vector((qx - px, qy - py, 0)).normalized()
            joint = Vector((px, py, z0 + bh))
            add_cylinder_between(col, "TS13 · 单杠卡箍凸耳", joint + axis * 0.052,
                                 joint + axis * 0.115, 0.036, mats["white_cap"], 12)

    # ④ 蓝带北沿 4 座白色弧臂双轮太极推手器（t068 / 706）
    z_earth = C.Z_GROUND + 0.022
    arms = MeshBatch("TS13 · 白色太极弧臂", mats["green_steel"])
    white_rims = MeshBatch("TS13 · 白色太极圆盘凸边环", mats["white_cap"])
    yellow_rims = MeshBatch("TS13 · 米黄圆盘卷边环", mats["disc_yellow"])
    for idx, deg in enumerate(C.WHITE_TAIJI_DEGS, 1):
        x, y, tx, ty, nx, ny, _ = C.track_arc_frame(deg, C.WHITE_TAIJI_OFFSET_M)
        foot(x, y, 0.052, z_earth)
        add_cylinder(col, f"TS13 · 白色太极推手立柱 {idx:02d}", (x, y, z_earth + 0.54),
                     0.052, 1.08, mats["green_steel"], 12)
        # 由水平起步，按弦长和抬升量求圆心半径，每侧 4 段等角弧管。
        hub = Vector((x, y, z_earth + 0.92))
        tangent = Vector((tx, ty, 0))
        axis = Vector((-nx * 0.90, -ny * 0.90, 0.43)).normalized()
        reach, rise = 0.58, 0.26
        radius = (reach ** 2 + rise ** 2) / (2 * rise)
        sweep = 2 * math.atan2(rise, reach)
        for side in (-1, 1):
            points = []
            for k in range(5):
                angle = sweep * k / 4
                point = hub + tangent * (side * radius * math.sin(angle))
                point.z += radius * (1 - math.cos(angle))
                points.append(point)
            arms.add_tube(points, (nx, ny, 0), 0.028, sides=14)
            tip = points[-1]
            add_cylinder_between(col, f"TS13 · 白色太极圆盘 {idx:02d}", tip - axis * 0.020,
                                 tip + axis * 0.035, 0.27, mats["white_cap"], 48)
            add_cylinder_between(col, f"TS13 · 白色太极轴心 {idx:02d}", tip - axis * 0.052,
                                 tip + axis * 0.050, 0.045, mats["steel"], 16)
            _disc_details(col, mats, white_rims, tip, axis, tangent, side, 0.27, 0.035)
    arms.finish(col, smooth=True)
    white_rims.finish(col, smooth=True)

    # ⑤ 单杠与云梯交界外缘 2 座米黄色竖直双圆盘太极揉推器（t045 / t055 / 691 / 747）
    for idx, deg in enumerate(C.YELLOW_DISC_DEGS, 1):
        x, y, tx, ty, nx, ny, _ = C.track_arc_frame(deg, C.YELLOW_DISC_OFFSET_M)
        foot(x, y, 0.054, C.Z_GROUND + 0.036)
        add_cylinder(col, f"TS13 · 圆盘器材立柱 {idx:02d}", (x, y, z_earth + 0.65),
                     0.054, 1.30, mats["green_steel"], 12)
        add_dome_cap(col, f"TS13 · 圆盘立柱帽 {idx:02d}", (x, y, z_earth + 1.30),
                     0.056, mats["white_cap"], 12, 3)
        # 紧贴柱顶左右两侧的一对米黄色竖直圆盘（轴线垂直跑道法向，从跑道正面可见正圆盘面）
        for side in (-1, 1):
            dx, dy = tx * side * 0.26, ty * side * 0.26
            cx, cy, cz = x + dx, y + dy, z_earth + 1.24
            add_cylinder_between(
                col, f"TS13 · 竖直健身圆盘 {idx:02d}",
                (cx - nx * 0.032, cy - ny * 0.032, cz),
                (cx + nx * 0.032, cy + ny * 0.032, cz),
                0.24, mats["disc_yellow"], 48,
            )
            add_cylinder_between(
                col, f"TS13 · 圆盘轴心 {idx:02d}",
                (cx - nx * 0.055, cy - ny * 0.055, cz),
                (cx + nx * 0.055, cy + ny * 0.055, cz),
                0.042, mats["fitness_metal"], 12,
            )
            _disc_details(col, mats, yellow_rims, Vector((cx, cy, cz)), Vector((-nx, -ny, 0)),
                          Vector((tx, ty, 0)), side, 0.24, 0.032)
        add_cylinder_between(
            col, f"TS13 · 圆盘水平连杆 {idx:02d}",
            (x - tx * 0.26, y - ty * 0.26, z_earth + 1.24),
            (x + tx * 0.26, y + ty * 0.26, z_earth + 1.24),
            0.025, mats["green_steel"], 10,
        )

    yellow_rims.finish(col, smooth=True)

    # ⑥ 东段 2 座独立深绿四角云梯（每座 4 柱带白帽 + 两端低踏杠 + 浅灰斜折纵梁与 11 根密集横档，中间断开）
    half_w = C.MONKEY_BAR_WIDTH_M / 2.0
    for g_idx, (deg_w, deg_e) in enumerate(C.MONKEY_BAR_DEG_GROUPS, 1):
        fw = C.track_arc_frame(deg_w, C.MONKEY_BAR_OFFSET_M)
        fe = C.track_arc_frame(deg_e, C.MONKEY_BAR_OFFSET_M)
        corners = {}
        for end_key, fr in (("w", fw), ("e", fe)):
            for side_key, sgn in (("s", -1), ("n", 1)):
                px = fr[0] + fr[4] * sgn * half_w
                py = fr[1] + fr[5] * sgn * half_w
                corners[(end_key, side_key)] = (px, py)
                foot(px, py, 0.058)
                out = Vector((fr[4] * sgn, fr[5] * sgn, 0))
                joint = Vector((px, py, z0 + C.MONKEY_BAR_HEIGHT_M - 0.08))
                add_cylinder_between(col, f"TS13 · 云梯{g_idx}外侧银色螺栓头", joint + out * 0.049,
                                     joint + out * 0.077, 0.022, mats["fitness_metal"], 6)
                add_cylinder(
                    col, f"TS13 · 云梯{g_idx}立柱",
                    (px, py, z0 + C.MONKEY_BAR_HEIGHT_M / 2),
                    0.058, C.MONKEY_BAR_HEIGHT_M, mats["green_steel"], 12,
                )
                add_dome_cap(
                    col, f"TS13 · 云梯{g_idx}白顶帽",
                    (px, py, z0 + C.MONKEY_BAR_HEIGHT_M),
                    0.062, mats["white_cap"], 12, 4,
                )
            # 窄边两道深绿低位水平踏步杠（photo 747 清晰可见）
            pa = corners[(end_key, "s")]
            pb = corners[(end_key, "n")]
            for zz in (z0 + 0.56, z0 + 1.02):
                add_cylinder_between(
                    col, f"TS13 · 云梯{g_idx}低横杆",
                    (pa[0], pa[1], zz), (pb[0], pb[1], zz),
                    0.024, mats["green_steel"], 10,
                )
        # 浅灰白色云梯顶架：两端微向内斜折的双纵梁 + 密集横档（photo 747 特写）
        z_top = z0 + C.MONKEY_BAR_HEIGHT_M - 0.08
        z_rail = z0 + C.MONKEY_BAR_HEIGHT_M + 0.02
        inset = 0.26  # 顶部横梯内收宽度（photo 747 可见顶框略窄于外柱）
        ws, wn = corners[("w", "s")], corners[("w", "n")]
        es, en = corners[("e", "s")], corners[("e", "n")]
        # 每侧纵梁由柱顶外连点 -> 微微向内折的梯身纵梁
        for side_key, (pa, pb) in (("s", (ws, es)), ("n", (wn, en))):
            opp_a = wn if side_key == "s" else ws
            opp_b = en if side_key == "s" else es
            in_a = (pa[0] + (opp_a[0] - pa[0]) * (inset / C.MONKEY_BAR_WIDTH_M),
                    pa[1] + (opp_a[1] - pa[1]) * (inset / C.MONKEY_BAR_WIDTH_M))
            in_b = (pb[0] + (opp_b[0] - pb[0]) * (inset / C.MONKEY_BAR_WIDTH_M),
                    pb[1] + (opp_b[1] - pb[1]) * (inset / C.MONKEY_BAR_WIDTH_M))
            # 外端短斜接管
            p_a1 = (in_a[0] + (in_b[0] - in_a[0]) * 0.08, in_a[1] + (in_b[1] - in_a[1]) * 0.08, z_rail)
            p_b1 = (in_b[0] + (in_a[0] - in_b[0]) * 0.08, in_b[1] + (in_a[1] - in_b[1]) * 0.08, z_rail)
            add_cylinder_between(col, f"TS13 · 云梯{g_idx}银色纵梁", (pa[0], pa[1], z_top), p_a1, 0.032, mats["fitness_metal"], 10)
            add_cylinder_between(col, f"TS13 · 云梯{g_idx}银色纵梁", p_a1, p_b1, 0.032, mats["fitness_metal"], 10)
            add_cylinder_between(col, f"TS13 · 云梯{g_idx}银色纵梁", p_b1, (pb[0], pb[1], z_top), 0.032, mats["fitness_metal"], 10)
        # 柱顶两端浅灰横撑 + 中间密集梯级横档
        add_cylinder_between(col, f"TS13 · 云梯{g_idx}银色顶横档", (ws[0], ws[1], z_top), (wn[0], wn[1], z_top), 0.026, mats["fitness_metal"], 10)
        add_cylinder_between(col, f"TS13 · 云梯{g_idx}银色顶横档", (es[0], es[1], z_top), (en[0], en[1], z_top), 0.026, mats["fitness_metal"], 10)
        frac = inset / C.MONKEY_BAR_WIDTH_M
        ws_in = (ws[0] + (wn[0] - ws[0]) * frac, ws[1] + (wn[1] - ws[1]) * frac)
        wn_in = (wn[0] + (ws[0] - wn[0]) * frac, wn[1] + (ws[1] - wn[1]) * frac)
        es_in = (es[0] + (en[0] - es[0]) * frac, es[1] + (en[1] - es[1]) * frac)
        en_in = (en[0] + (es[0] - en[0]) * frac, en[1] + (es[1] - en[1]) * frac)
        n_rungs = C.MONKEY_BAR_RUNGS_PER_RIG
        for k in range(n_rungs):
            t = 0.09 + 0.82 * (k / max(1, n_rungs - 1))
            ra = (ws_in[0] + (es_in[0] - ws_in[0]) * t, ws_in[1] + (es_in[1] - ws_in[1]) * t, z_rail)
            rb = (wn_in[0] + (en_in[0] - wn_in[0]) * t, wn_in[1] + (en_in[1] - wn_in[1]) * t, z_rail)
            add_cylinder_between(col, f"TS13 · 云梯{g_idx}银色顶横档", ra, rb, 0.020, mats["fitness_metal"], 14)
    feet.finish(col)


def _build_scoreboard_and_pole(col, mats):
    """东端双排四柱户外 LED 大屏 + 混凝土硬化底座 + 右侧白色高灯杆（见 t024 与 691）。"""
    sx, sy = C.SCOREBOARD_CENTER
    z0 = C.Z_GROUND + 0.02
    yaw = C.SCOREBOARD_YAW
    wx, wy = math.cos(yaw), math.sin(yaw)
    nx, ny = -math.sin(yaw), math.cos(yaw)  # +n 指向东北背面，-n 指向西南跑道正面

    # 1. 地面混凝土硬化底座台
    add_box(col, "TS13 · 运动场大屏混凝土垫台", (sx, sy, z0 + 0.03),
            (C.SCOREBOARD_WIDTH_M + 1.20, 2.75, 0.08), mats["concrete"], yaw)

    # 2. 双排共 4 根粗深灰圆柱支柱 + 柱脚十字加强肋（排距 0.57 m > 底座径 0.49 m，零自穿且完全收进箱体底面）
    ribs = MeshBatch("TS13 · 大屏柱脚十字钢板加劲肋", mats["scoreboard_support"])
    for side in (-1, 1):
        for row in (-1, 1):
            px = sx + wx * side * 2.05 + nx * row * 0.285
            py = sy + wy * side * 2.05 + ny * row * 0.285
            add_cylinder(
                col, "TS13 · 运动场大屏支柱",
                (px, py, z0 + C.SCOREBOARD_BOTTOM_M / 2 + 0.02),
                0.175, C.SCOREBOARD_BOTTOM_M - 0.04, mats["scoreboard_support"], 14,
            )
            # 柱脚法兰加劲底座（直径 0.49 m，前后排留 0.08 m 清晰净距）
            add_cylinder(
                col, "TS13 · 大屏支柱底座",
                (px, py, z0 + 0.14), 0.245, 0.16, mats["scoreboard_support"], 12,
            )
            for k in range(4):
                ribs.add_profile((px, py, z0 + 0.215), yaw + k * math.pi / 2,
                                 ((0.158, 0), (0.240, 0), (0.188, 0.35), (0.158, 0.35)), 0.021)
    ribs.finish(col)

    # 3. 黑色厚金属箱体 + 侧散热百叶 + 灰褐无字 LED 屏面
    body_z = z0 + C.SCOREBOARD_BOTTOM_M + C.SCOREBOARD_HEIGHT_M / 2
    add_box(
        col, "TS13 · 运动场大屏深色背框",
        (sx, sy, body_z),
        (C.SCOREBOARD_WIDTH_M + 0.32, C.SCOREBOARD_DEPTH_M, C.SCOREBOARD_HEIGHT_M + 0.32),
        mats["scoreboard_side"], yaw,
    )
    # 屏幕正面凹框内 LED 屏面（朝 -n 面向跑道）
    face_off = C.SCOREBOARD_DEPTH_M / 2 + 0.015
    add_box(
        col, "TS13 · 运动场大屏屏面",
        (sx - nx * face_off, sy - ny * face_off, body_z),
        (C.SCOREBOARD_WIDTH_M, 0.04, C.SCOREBOARD_HEIGHT_M),
        mats["scoreboard_face"], yaw,
    )
    # 箱体到屏面前沿 0.035 m，框唇再向跑道侧凸出 0.08 m。
    bezel = MeshBatch("TS13 · 大屏黑色立体框边", mats["scoreboard_side"])
    lip_offset = face_off + 0.020 + 0.080 - 0.060
    fx, fy = sx - nx * lip_offset, sy - ny * lip_offset
    for sign in (-1, 1):
        u = sign * (C.SCOREBOARD_WIDTH_M / 2 + 0.080)
        dz = sign * (C.SCOREBOARD_HEIGHT_M / 2 + 0.080)
        bezel.add_box((fx + wx * u, fy + wy * u, body_z),
                      (0.16, 0.12, C.SCOREBOARD_HEIGHT_M), yaw)
        bezel.add_box((fx, fy, body_z + dz), (C.SCOREBOARD_WIDTH_M + 0.32, 0.12, 0.16), yaw)
    bezel.finish(col)
    # 东侧面浅灰矩形散热百叶窗（t024 右侧清晰可见）
    side_off = (C.SCOREBOARD_WIDTH_M + 0.32) / 2 + 0.012
    add_box(
        col, "TS13 · 运动场大屏侧散热窗",
        (sx + wx * side_off, sy + wy * side_off, body_z - 0.65),
        (0.03, 0.34, 0.50), mats["scoreboard_louver"], yaw,
    )
    louvers = MeshBatch("TS13 · 大屏东侧倾斜百叶", mats["scoreboard_louver"])
    for k in range(6):
        louvers.add_profile((sx + wx * side_off, sy + wy * side_off, body_z - 0.65 + (k - 2.5) * 0.071),
                            yaw, ((0.01, 0.013), (0.058, -0.027), (0.058, -0.013), (0.01, 0.027)), 0.30)
    louvers.finish(col)

    # 4. 大屏东侧白色监控/照明高灯杆 + 双箍方形控制箱（t024 / 691）
    ux, uy = C.UTILITY_POLE_XY
    add_cylinder(col, "TS13 · 大屏旁白色高灯杆", (ux, uy, z0 + C.UTILITY_POLE_HEIGHT_M / 2),
                 0.068, C.UTILITY_POLE_HEIGHT_M, mats["pole_white"], 12)
    add_box(col, "TS13 · 白灯杆底座法兰", (ux, uy, z0 + 0.04), (0.34, 0.34, 0.08), mats["concrete"])
    add_box(col, "TS13 · 白灯杆配电箱", (ux - 0.14, uy - 0.06, z0 + 3.45),
            (0.28, 0.22, 0.56), mats["pole_white"], yaw)
    for dz in (-0.175, 0.175):
        zz = z0 + 3.45 + dz
        add_cylinder(col, "TS13 · 白灯杆不锈钢抱箍", (ux, uy, zz), 0.076, 0.038, mats["fitness_metal"], 20)
        add_box(col, "TS13 · 配电箱不锈钢箍带", (ux - 0.14, uy - 0.06, zz),
                (0.288, 0.228, 0.032), mats["fitness_metal"], yaw)
    # 顶部白色挑臂（photo 691 大屏右侧可见水平挑臂）
    add_cylinder_between(
        col, "TS13 · 白灯杆顶挑臂",
        (ux, uy, z0 + C.UTILITY_POLE_HEIGHT_M - 0.25),
        (ux + 1.35, uy - 0.25, z0 + C.UTILITY_POLE_HEIGHT_M - 0.25),
        0.035, mats["pole_white"], 10,
    )
    cx, cy, cz = ux + 1.35, uy - 0.25, z0 + C.UTILITY_POLE_HEIGHT_M - 0.25
    add_cylinder(col, "TS13 · 挑臂球机吊架", (cx, cy, cz - 0.064), 0.027, 0.16, mats["pole_white"], 12)
    add_cylinder(col, "TS13 · 监控球机白色外壳", (cx, cy, cz - 0.176), 0.101, 0.094, mats["pole_white"], 20)
    add_ellipsoid(col, "TS13 · 监控球机深色下罩", (cx, cy, cz - 0.219),
                  (0.089, 0.089, 0.086), mats["scoreboard_side"], 20, 10)


def _build_fences_gate_and_props(col, mats):
    """篮球场南/西/东三面黑色链式围网、西南双扇门、蓝色管理牌、浅蓝垃圾桶与配电箱。"""
    z0 = C.Z_GROUND
    h = C.FENCE_HEIGHT_M
    wire_batch = MeshBatch("TS13 · 球场黑色链式围网丝", mats["wire_mesh"])
    brace_batch = MeshBatch("TS13 · 球场围网斜撑杆", mats["steel"])


    # 1. 南侧围网（x: FENCE_X_WEST -> FENCE_X_EAST, y = FENCE_Y_SOUTH），在 GATE_X0..GATE_X1 开双扇门
    south_posts = [C.FENCE_X_WEST, C.GATE_X0, C.GATE_X1]
    x_cur = C.GATE_X1 + 3.05
    while x_cur < C.FENCE_X_EAST - 1.2:
        south_posts.append(x_cur)
        x_cur += 3.05
    south_posts.append(C.FENCE_X_EAST)
    for idx, x in enumerate(south_posts):
        add_cylinder(col, "TS13 · 围网立柱", (x, C.FENCE_Y_SOUTH, z0 + h / 2), 0.044, h, mats["steel"], 8)
        # 外侧斜撑钢管（视频 t098/t126/t148 清晰可见）
        if idx > 2 and idx % 3 == 0:
            brace_batch.add_rod((x, C.FENCE_Y_SOUTH, z0 + 2.35), (x, C.FENCE_Y_SOUTH - 0.95, z0 + 0.04), 0.024, 6)
    # 贯穿顶部与门楣高度水平横梁
    add_cylinder_between(col, "TS13 · 围网上横梁", (C.FENCE_X_WEST, C.FENCE_Y_SOUTH, z0 + h - 0.05),
                         (C.FENCE_X_EAST, C.FENCE_Y_SOUTH, z0 + h - 0.05), 0.032, mats["steel"], 8)
    add_cylinder_between(col, "TS13 · 围网中横梁", (C.FENCE_X_WEST, C.FENCE_Y_SOUTH, z0 + C.GATE_HEIGHT_M),
                         (C.FENCE_X_EAST, C.FENCE_Y_SOUTH, z0 + C.GATE_HEIGHT_M), 0.028, mats["steel"], 8)
    for x0, x1 in ((C.FENCE_X_WEST, C.GATE_X0), (C.GATE_X1, C.FENCE_X_EAST)):
        add_cylinder_between(col, "TS13 · 围网下横梁", (x0, C.FENCE_Y_SOUTH, z0 + 0.16),
                             (x1, C.FENCE_Y_SOUTH, z0 + 0.16), 0.026, mats["steel"], 8)
        wire_batch.add_quad_uv((x0, C.FENCE_Y_SOUTH), (x1, C.FENCE_Y_SOUTH),
                               z0 + 0.16, z0 + h - 0.05, x0 - C.FENCE_X_WEST)
    # 门楣以上延续南围网相位，门洞本身留空。
    wire_batch.add_quad_uv((C.GATE_X0, C.FENCE_Y_SOUTH), (C.GATE_X1, C.FENCE_Y_SOUTH),
                           z0 + C.GATE_HEIGHT_M, z0 + h - 0.05, C.GATE_X0 - C.FENCE_X_WEST)

    # 2. 西南双扇对开黑铁丝网门（位于南侧围网西端，见 t106/t126）
    leaf_w = (C.GATE_X1 - C.GATE_X0) / 2.0 - 0.04
    for gate_idx, (hx, open_rad) in enumerate(((C.GATE_X0, 0.35), (C.GATE_X1, math.pi - 1.15)), 1):
        lx = hx + leaf_w * math.cos(open_rad)
        ly = C.FENCE_Y_SOUTH + leaf_w * math.sin(open_rad)
        zb, zm, zt = z0 + 0.16, z0 + 1.16, z0 + C.GATE_HEIGHT_M - 0.04
        for a, b in (
            ((hx, C.FENCE_Y_SOUTH, zb), (lx, ly, zb)),
            ((hx, C.FENCE_Y_SOUTH, zt), (lx, ly, zt)),
            ((hx, C.FENCE_Y_SOUTH, zb), (hx, C.FENCE_Y_SOUTH, zt)),
            ((lx, ly, zb), (lx, ly, zt)),
        ):
            add_cylinder_between(col, f"TS13 · 球场网门扇 {gate_idx} 框", a, b, 0.026, mats["steel"], 8)
        wire_batch.add_quad_uv((hx, C.FENCE_Y_SOUTH), (lx, ly), zb, zt)
        # 铰链和插销随门扇朝向布置，插销收回，不跨过通道。
        cx, cy = math.cos(open_rad), math.sin(open_rad)
        for zz in (zb + 0.22, zt - 0.22):
            add_cylinder(col, "TS13 · 网门铰链套筒", (hx, C.FENCE_Y_SOUTH, zz),
                         0.057, 0.145, mats["steel"], 16)
        add_box(col, "TS13 · 网门中部扁铁横撑", ((hx + lx) / 2, (C.FENCE_Y_SOUTH + ly) / 2, zm),
                (leaf_w, 0.028, 0.068), mats["steel"], open_rad)
        offset = 0.032 if gate_idx == 1 else -0.032
        ax, ay = lx + cy * offset, ly - cx * offset
        for d in (0.055, 0.185):
            add_box(col, "TS13 · 网门插销座", (ax - cx * d, ay - cy * d, zm),
                    (0.036, 0.044, 0.052), mats["steel"], open_rad)
        add_cylinder_between(col, "TS13 · 网门插销", (ax, ay, zm),
                             (ax - cx * 0.26, ay - cy * 0.26, zm), 0.012, mats["fitness_metal"], 12)
        add_cylinder(col, "TS13 · 网门插销柄", (ax - cx * 0.25, ay - cy * 0.25, zm - 0.038),
                     0.012, 0.094, mats["fitness_metal"], 12)

    # 3. 挂在门旁围网上的《篮球场管理规定》蓝色标牌（t106/t110/t126）
    sign_z = z0 + 2.05
    add_box(col, "TS13 · 蓝色球场管理牌底板", (C.SIGN_CENTER_X, C.FENCE_Y_SOUTH - 0.055, sign_z),
            (0.92, 0.035, 0.64), mats["sign_blue"])
    add_box(col, "TS13 · 管理牌边框", (C.SIGN_CENTER_X, C.FENCE_Y_SOUTH - 0.042, sign_z),
            (0.96, 0.020, 0.68), mats["sign_frame"])
    for offset in (-0.32, 0.32):
        add_box(col, "TS13 · 管理牌背面固定卡箍", (C.SIGN_CENTER_X + offset, C.FENCE_Y_SOUTH, sign_z),
                (0.035, 0.074, 0.58), mats["steel"])
    # t110 标题居中，时间两行共用左边距，底行通栏。保留无字条带。
    for dx, dz, w, height in ((0, 0.220, 0.55, 0.054), (-0.045, 0.072, 0.73, 0.036),
                              (-0.055, -0.075, 0.71, 0.036), (0, -0.218, 0.82, 0.047)):
        add_box(col, "TS13 · 管理牌白色文字条",
                (C.SIGN_CENTER_X + dx, C.FENCE_Y_SOUTH - 0.076, sign_z + dz),
                (w, 0.008, height), mats["sign_white"])

    # 4. 西侧围网与东侧围网（含西侧外斜撑，见 t115/721）
    for label, fx, strut_dir in (("西侧", C.FENCE_X_WEST, -1), ("东侧", C.FENCE_X_EAST, 1)):
        y_posts = [C.FENCE_Y_SOUTH + i * 3.20 for i in range(9)] + [C.FENCE_Y_NORTH]
        for idx, yy in enumerate(y_posts):
            if idx > 0:
                add_cylinder(col, f"TS13 · 球场{label}围网立柱", (fx, yy, z0 + h / 2), 0.044, h, mats["steel"], 8)
            if idx in (2, 5, 8):
                brace_batch.add_rod((fx, yy, z0 + 2.35), (fx + strut_dir * 0.95, yy, z0 + 0.04), 0.024, 6)
        for zz in (z0 + 0.16, z0 + C.GATE_HEIGHT_M, z0 + h - 0.05):
            add_cylinder_between(col, f"TS13 · 球场{label}围网横梁", (fx, C.FENCE_Y_SOUTH, zz),
                                 (fx, C.FENCE_Y_NORTH, zz), 0.028, mats["steel"], 8)
        wire_batch.add_quad_uv((fx, C.FENCE_Y_SOUTH), (fx, C.FENCE_Y_NORTH),
                               z0 + 0.16, z0 + h - 0.05, fx - C.FENCE_X_WEST)

    wire_batch.finish(col)
    brace_batch.finish(col)

    # 5. 西红砖广场旁浅青蓝色圆顶垃圾桶（t098/t102）
    bx, by, tx, ty, nx, ny, byaw = C.track_arc_frame(C.TRASH_BIN_DEG, C.TRASH_BIN_OFFSET_M)
    zb = z0 + 0.038
    add_cylinder(col, "TS13 · 门区浅蓝垃圾桶桶身", (bx, by, zb + 0.42), 0.25, 0.84, mats["bin_body"], 20)
    add_dome_cap(col, "TS13 · 门区垃圾桶圆顶盖", (bx, by, zb + 0.84), 0.25, mats["bin_body"], 20, 5)
    add_cylinder(col, "TS13 · 垃圾桶底座裙边", (bx, by, zb + 0.098), 0.266, 0.196, mats["bin_body"], 32)
    add_cylinder(col, "TS13 · 垃圾桶顶盖接缝压环", (bx, by, zb + 0.84), 0.259, 0.029, mats["bin_body"], 32)
    add_box(col, "TS13 · 门区垃圾桶黑色投口", (bx - nx * 0.23, by - ny * 0.23, zb + 0.64),
            (0.22, 0.04, 0.22), mats["bin_opening"], byaw)

    # 6. 围网旁灰白小配电箱（t080/t148）
    ex, ey = C.ELEC_BOX_XY
    add_cylinder(col, "TS13 · 配电箱立柱", (ex, ey, z0 + 0.55), 0.035, 1.10, mats["steel"], 8)
    add_box(col, "TS13 · 围网旁灰白配电箱", (ex, ey, z0 + 1.08), (0.34, 0.22, 0.46), mats["elec_box"])
    roof = MeshBatch("TS13 · 配电箱防雨斜檐", mats["elec_box"])
    roof.add_profile((ex, ey, z0 + 1.31), math.pi / 2,
                     ((-0.15, -0.018), (0.135, -0.003), (0.135, 0.019), (-0.15, 0.004)), 0.39)
    roof.finish(col)
    frame = MeshBatch("TS13 · 配电箱门框线", mats["steel"])
    for side in (-1, 1):
        frame.add_box((ex + side * 0.151, ey - 0.111, z0 + 1.08), (0.006, 0.005, 0.410))
        frame.add_box((ex, ey - 0.111, z0 + 1.08 + side * 0.202), (0.296, 0.005, 0.006))
    frame.finish(col)


def _build_campus_perimeter_wall(col, mats, z_at=None):
    """泰山区运动场外圈华农红砖柱裙 + 双白腰线 + 金属竖杆校园围墙（OSM 865195423，见 t015/t106/t132/t140/t156）。"""
    z_default = C.Z_GROUND - 0.02
    z_footing = C.Z_BASE - 0.25  # 深埋于场坪与边坡下方，杜绝贴坡悬空
    brick_batch = MeshBatch("TS13 · 校园红砖围墙主体", mats["wall_brick"])
    stripe_batch = MeshBatch("TS13 · 校园红砖围墙白腰线与压顶", mats["wall_stripe"])
    rail_batch = MeshBatch("TS13 · 校园围墙金属栅栏", mats["wall_rail"])

    def wall_z(x: float, y: float) -> float:
        if z_at is None:
            return z_default
        tz = z_at(x, y)
        return max(z_default, tz - 0.04) if tz is not None else z_default

    for seg_idx, (a, b) in enumerate(zip(C.CAMPUS_WALL_POLYLINE, C.CAMPUS_WALL_POLYLINE[1:])):
        dx, dy = b[0] - a[0], b[1] - a[1]
        seg_len = math.hypot(dx, dy)
        if seg_len < 0.5:
            continue
        ang = math.atan2(dy, dx)
        # 按跨段（~4.8 m）逐跨随真实地形阶梯贴地，既杜绝北侧抬升边坡埋没腰线，又向下延裙零悬空
        n_bays = max(1, int(round(seg_len / 4.8)))
        bay_len = seg_len / n_bays
        for k in range(n_bays):
            t0, t1 = k / n_bays, (k + 1) / n_bays
            tm = 0.5 * (t0 + t1)
            mx, my = a[0] + dx * tm, a[1] + dy * tm
            z0 = max(
                wall_z(a[0] + dx * t0, a[1] + dy * t0),
                wall_z(mx, my),
                wall_z(a[0] + dx * t1, a[1] + dy * t1),
            )
            skirt_h = (z0 + 0.78) - z_footing
            brick_batch.add_box((mx, my, z_footing + skirt_h / 2), (bay_len + 0.02, 0.28, skirt_h), ang)
            stripe_batch.add_box((mx, my, z0 + 0.22), (bay_len + 0.02, 0.30, 0.06), ang)
            stripe_batch.add_box((mx, my, z0 + 0.78), (bay_len + 0.02, 0.32, 0.07), ang)
            for rz in (0.92, 1.98):
                rail_batch.add_box((mx, my, z0 + rz), (bay_len, 0.045, 0.045), ang)
            n_pickets = max(4, int(round(bay_len / 0.22)))
            for p_i in range(1, n_pickets):
                u = p_i / n_pickets
                if min(u, 1.0 - u) * bay_len < 0.28:
                    continue
                tp = t0 + (t1 - t0) * u
                px, py = a[0] + dx * tp, a[1] + dy * tp
                rail_batch.add_box((px, py, z0 + 1.46), (0.024, 0.024, 1.24), ang)

        # 红砖方柱（共享折线内角去重，避免转角双柱共面重影；柱脚向下延至埋深基面）
        start_k = 0 if seg_idx == 0 else 1
        for k in range(start_k, n_bays + 1):
            t = k / n_bays
            px, py = a[0] + dx * t, a[1] + dy * t
            zp = wall_z(px, py)
            pier_h = (zp + 2.24) - z_footing
            brick_batch.add_box((px, py, z_footing + pier_h / 2), (0.50, 0.50, pier_h), ang)
            for sz in (0.22, 0.78, 1.56, 2.24):
                stripe_batch.add_box((px, py, zp + sz), (0.54, 0.54, 0.065), ang)

    brick_batch.finish(col)
    stripe_batch.finish(col)
    rail_batch.finish(col)


def _build_tree_proxies(col, mats, z_at=None):
    """生成带 reuseCampusTree=True 标记的轻量树木审阅代理（底部刷白漆树干 + 多层重叠冠团 + 空物体锚点）。"""
    crown_offsets = (
        ((-0.85, -0.25, 0.15), (0.25, 0.20, 0.55), (0.80, -0.15, 0.25)),
        ((-0.75, 0.20, 0.25), (-0.10, -0.25, 0.60), (0.75, 0.25, 0.20)),
        ((-0.80, 0.10, 0.20), (0.15, 0.25, 0.50), (0.85, -0.20, 0.30)),
    )
    for idx, (x, y) in enumerate(C.TREE_POINTS, 1):
        tz = z_at(x, y) if z_at is not None else None
        z0 = max(C.Z_GROUND, tz) if tz is not None else C.Z_GROUND
        scale = 0.88 + 0.07 * (idx % 4)
        trunk_h = 3.2 * scale
        # 下部刷白漆树干（实拍 664/733/t045/t098 特色）+ 上部深棕树干
        lime = add_cylinder(col, f"TS13 · 现场树干刷白段 {idx:02d}", (x, y, z0 + 0.55),
                            0.19 * scale, 1.15, mats["tree_lime"], 10)
        trunk = add_cylinder(col, f"TS13 · 现场树干代理 {idx:02d}", (x, y, z0 + 1.10 + (trunk_h - 1.10) / 2),
                             0.16 * scale, trunk_h - 1.05, mats["tree_trunk"], 10)
        # 3 根分枝 + 1 主冠团 + 2 辅冠团
        layout = crown_offsets[idx % len(crown_offsets)]
        parts = [lime, trunk]
        for b_idx, (ox, oy, oz) in enumerate(layout):
            cx, cy, cz = x + ox * scale, y + oy * scale, z0 + trunk_h + 0.45 * scale + oz * scale
            br = add_cylinder_between(
                col, f"TS13 · 树冠分枝 {idx:02d}",
                (x, y, z0 + trunk_h - 0.55 * scale), (cx, cy, cz - 0.35 * scale),
                0.065 * scale, mats["tree_trunk"], 6,
            )
            if br:
                parts.append(br)
            cname = f"TS13 · 现场树冠代理 {idx:02d}" if b_idx == 0 else f"TS13 · 现场树冠团 {idx:02d}"
            rad = (1.75 * scale, 1.65 * scale, 1.35 * scale) if b_idx == 0 else (1.35 * scale, 1.28 * scale, 1.05 * scale)
            parts.append(add_ellipsoid(col, cname, (cx, cy, cz), rad, mats["tree_canopy"], 10, 6))
        for p in parts:
            p["reuseCampusTree"] = True
            p["species"] = "tree.broad"
            p["treeIndex"] = idx

        marker = bpy.data.objects.new(f"TS13 · 复用整校树木位置 {idx:02d}", None)
        marker.empty_display_type = "SPHERE"
        marker.empty_display_size = 0.24
        marker.location = (x, y, z0)
        marker["reuseCampusTree"] = True
        marker["species"] = "tree.broad"
        marker["treeIndex"] = idx
        col.objects.link(marker)


def build_geometry(parent=None):
    col = parent or collection()
    mats = build_palette()
    z_at = _terrain_z_sampler()
    _build_ground_and_drains(col, mats, z_at=z_at)
    _build_fitness_lineup(col, mats)
    _build_scoreboard_and_pole(col, mats)
    _build_fences_gate_and_props(col, mats)
    _build_campus_perimeter_wall(col, mats, z_at=z_at)
    _build_tree_proxies(col, mats, z_at=z_at)
    return col


def add_cameras(col):
    for key, (eye, target, lens) in C.CAMERAS.items():
        data = bpy.data.cameras.new("Cam_" + key)
        data.lens, data.sensor_width = lens, 36.0
        data.clip_start, data.clip_end = 0.1, 1500.0
        cam = bpy.data.objects.new("Cam_" + key, data)
        col.objects.link(cam)
        cam.location = eye
        cam.rotation_euler = (Vector(target) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()


def install_geometry(parent):
    root = bpy.data.collections.new(ROOT)
    parent.children.link(root)
    build_geometry(root)
    return root


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("out_dir", nargs="?", default="review/northfield/standalone")
    ap.add_argument("--overwrite", action="store_true")
    args = ap.parse_args(argv)
    out = Path(args.out_dir).resolve()
    out.mkdir(parents=True, exist_ok=True)
    target = out / "taishan-northfield.blend"
    if target.exists() and not args.overwrite:
        raise FileExistsError(target)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    root = install_geometry(bpy.context.scene.collection)
    cam_col = bpy.data.collections.new("TS13 · 核验机位")
    root.children.link(cam_col)
    add_cameras(cam_col)
    bpy.context.view_layer.update()
    report = verify_mod.run_checks(root)
    (out / "verify.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    bpy.context.scene.camera = bpy.data.objects.get("Cam_photo_691_track_overview")
    bpy.ops.wm.save_as_mainfile(filepath=str(target), compress=True)
    print(json.dumps(report, ensure_ascii=False, indent=2))
    print("SAVED", target)


if __name__ == "__main__":
    main()
