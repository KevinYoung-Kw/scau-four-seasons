# SPDX-License-Identifier: GPL-3.0-only
"""TS-013 东区运动场北侧运动带离线几何、防压路与净距体检。"""
from __future__ import annotations
import math
import config as C


def _dist_to_track_outer(x: float, y: float) -> float:
    """返回点 (x, y) 到田径场 r = 47.50 m 外边界的有符号径向净距（>0 表示严格在跑道外）。"""
    ca, sa = math.cos(-C.TRACK_AXIS_YAW), math.sin(-C.TRACK_AXIS_YAW)
    dx, dy = x - C.TRACK_CENTER[0], y - C.TRACK_CENTER[1]
    lx = dx * ca - dy * sa
    ly = dx * sa + dy * ca
    # 到北半圆心 (0, +42.195) 或直段的最短距离
    if ly >= C.TRACK_STRAIGHT_HALF_M:
        r = math.hypot(lx, ly - C.TRACK_STRAIGHT_HALF_M)
    elif ly <= -C.TRACK_STRAIGHT_HALF_M:
        r = math.hypot(lx, ly + C.TRACK_STRAIGHT_HALF_M)
    else:
        r = abs(lx)
    return r - C.TRACK_OUTER_RADIUS_M


def run_checks(root, check_terrain=True, ground_bvh=None, **_kwargs):
    objs = [o for o in root.all_objects if o.type == "MESH"]
    if len(objs) < 80:
        raise AssertionError(f"对象数过少: {len(objs)}")

    verts, zero = [], 0
    names = {o.name for o in objs}
    for ob in objs:
        if not ob.data.vertices or not ob.data.polygons:
            raise AssertionError(f"空网格: {ob.name}")
        for p in ob.data.polygons:
            if p.area < 1e-9:
                zero += 1
        verts.extend([ob.matrix_world @ v.co for v in ob.data.vertices])
    if zero:
        raise AssertionError(f"发现退化面: {zero}")

    required = (
        "TS13 · 跑道外侧灰蓝铺地",
        "TS13 · 环场排水格栅",
        "TS13 · 蓝色弹性带主体",
        "TS13 · 门区红灰砖铺地",
        "TS13 · 南侧树带自然泥土面",
        "TS13 · 球场北侧排水沟盖板",
        "TS13 · 校园红砖围墙主体",
        "TS13 · 校园围墙金属栅栏",
        "TS13 · 肋木架立柱 01",
        "TS13 · 双杠浅灰横杠 1",
        "TS13 · 普通单杠立柱 01",
        "TS13 · 白色太极圆盘 01",
        "TS13 · 竖直健身圆盘 01",
        "TS13 · 云梯1立柱",
        "TS13 · 云梯2立柱",
        "TS13 · 运动场大屏屏面",
        "TS13 · 大屏黑色立体框边",
        "TS13 · 大屏柱脚十字钢板加劲肋",
        "TS13 · 运动场大屏支柱",
        "TS13 · 大屏旁白色高灯杆",
        "TS13 · 围网立柱",
        "TS13 · 球场黑色链式围网丝",
        "TS13 · 球场网门扇 1 框",
        "TS13 · 球场网门扇 2 框",
        "TS13 · 蓝色球场管理牌底板",
        "TS13 · 门区浅蓝垃圾桶桶身",
        "TS13 · 现场树冠代理 01",
    )
    missing = [n for n in required if not any(name == n or name.startswith(n + ".") for name in names)]
    if missing:
        raise AssertionError(f"缺少关键实拍构件: {missing}")

    lo = [min(v[i] for v in verts) for i in range(3)]
    hi = [max(v[i] for v in verts) for i in range(3)]
    if lo[0] > 575 or hi[0] < 665 or lo[1] > -290 or hi[1] < -232:
        raise AssertionError(f"整体世界包围范围异常: {lo + hi}")

    # 1. 跑道防压路检查：灰蓝带内缘、排水格栅、亮蓝带内缘全部严格在 r = 47.50 m 之外
    apron_clearances = [_dist_to_track_outer(x, y) for x, y in C.APRON_SOUTH]
    path_clearances = [_dist_to_track_outer(x, y) for x, y in C.PATH_SOUTH]
    apron_overlap = sum(1 for d in apron_clearances if d < 0.0)
    path_overlap = sum(1 for d in path_clearances if d < 0.0)
    if apron_overlap or path_overlap:
        raise AssertionError(f"检测到压跑道重叠: apron={apron_overlap}, path={path_overlap}")

    # 2. 亮蓝健身带有效宽度核验
    widths = [math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(C.PATH_SOUTH, C.PATH_NORTH)]
    path_min, path_max = min(widths), max(widths)
    if not (3.45 <= path_min and path_max <= 4.55):
        raise AssertionError(f"亮蓝健身带宽度异常: {path_min:.3f}-{path_max:.3f}")

    # 3. 健身器材分组与数量检查
    monkey_posts = [
        o for o in objs
        if o.name.startswith("TS13 · 云梯1立柱") or o.name.startswith("TS13 · 云梯2立柱")
    ]
    monkey_rungs = [o for o in objs if "云梯" in o.name and "银色顶横档" in o.name]
    if len(monkey_posts) != 8:
        raise AssertionError(f"两座独立云梯应为 8 根立柱，实际 {len(monkey_posts)}")
    if len(monkey_rungs) < 22:
        raise AssertionError(f"云梯顶横档偏少: {len(monkey_rungs)}")

    pullup_posts = [o for o in objs if o.name.startswith("TS13 · 普通单杠立柱")]
    pullup_bars = [o for o in objs if o.name.startswith("TS13 · 普通单杠银色横杆")]
    if len(pullup_posts) != len(C.STEPPED_PULLUP_DEGS) or len(pullup_bars) != len(C.STEPPED_PULLUP_BAR_HEIGHTS):
        raise AssertionError("高低连体单杠立柱或横杆数量异常")

    # 4. 四柱大屏防碰撞净距检查
    sb_posts = [o for o in objs if o.name.startswith("TS13 · 运动场大屏支柱")]
    if len(sb_posts) != 4:
        raise AssertionError(f"实拍确认大屏为双排 4 根支柱，实际 {len(sb_posts)}")
    sb_parts = ("TS13 · 运动场大屏深色背框", "TS13 · 大屏黑色立体框边", "TS13 · 大屏东侧倾斜百叶")
    sb_verts = [o.matrix_world @ v.co for o in objs if o.name in sb_parts for v in o.data.vertices]
    sb_track_clear = min(_dist_to_track_outer(v.x, v.y) for v in sb_verts)
    sb_fence_clear = C.FENCE_Y_SOUTH - max(v.y for v in sb_verts)
    sb_wall_clear = min(C.WALL_ENE_CORNER[0], C.WALL_EAST_END[0]) - max(v.x for v in sb_verts)
    if sb_track_clear < 5.0 or sb_fence_clear < 2.0 or sb_wall_clear < 5.0:
        raise AssertionError(
            f"大屏净距不足: track={sb_track_clear:.2f}m, fence={sb_fence_clear:.2f}m, wall={sb_wall_clear:.2f}m"
        )

    # 5. 可替换树木代理一致性
    primary_canopies = [o for o in objs if o.name.startswith("TS13 · 现场树冠代理 ")]
    if len(primary_canopies) != C.TREE_COUNT:
        raise AssertionError(f"树冠代理数({len(primary_canopies)})与锚点数({C.TREE_COUNT})不一致")

    # 6. 围网高度核验
    fence_posts = [o for o in objs if o.name.startswith("TS13 · 围网立柱")]
    fence_min_h = min(
        max((o.matrix_world @ v.co).z for v in o.data.vertices)
        - min((o.matrix_world @ v.co).z for v in o.data.vertices)
        for o in fence_posts
    )
    if fence_min_h < 3.0:
        raise AssertionError(f"围网高度不足: {fence_min_h:.2f}m")

    # 南侧两段、门楣、两扇门、东西围网都应使用按米展开的双面四边形。
    wire = next(o for o in objs if o.name == "TS13 · 球场黑色链式围网丝")
    uv = wire.data.uv_layers.get("UVMap")
    if uv is None or len(wire.data.polygons) != 7 or wire.active_material.use_backface_culling:
        raise AssertionError("链式围网需有 7 片双面网片和 UVMap")
    for face in wire.data.polygons:
        if face.loop_total != 4:
            raise AssertionError("链式围网片必须是四边形")
        coords = [uv.uv[i].vector for i in face.loop_indices]
        points = [wire.data.vertices[i].co for i in face.vertices]
        length = (points[1] - points[0]).length
        for i, (coord, point) in enumerate(zip(coords, points)):
            expected_u = coords[0].x + (length if i in (1, 2) else 0)
            if abs(coord.x - expected_u) > 0.0001 or abs(coord.y - point.z) > 0.0001:
                raise AssertionError(f"围网片 {face.index} 的 UV 与实际米制尺寸不符")

    return {
        "objects": len(objs),
        "zeroAreaFaces": zero,
        "worldBounds": [round(v, 3) for v in lo + hi],
        "apronClearanceFromTrackM": round(min(apron_clearances), 3),
        "pathWidthM": round(path_max, 3),
        "pathClearanceFromTrackM": round(min(path_clearances), 3),
        "pathTrackOverlapSamples": apron_overlap + path_overlap,
        "drainWidthM": C.DRAIN_WIDTH_M,
        "monkeyBarGroups": len(C.MONKEY_BAR_DEG_GROUPS),
        "monkeyBarRungs": len(monkey_rungs),
        "pullupBays": len(pullup_bars),
        "whiteTaijiUnits": len(C.WHITE_TAIJI_DEGS),
        "yellowDiscUnits": len(C.YELLOW_DISC_DEGS),
        "scoreboardSupports": len(sb_posts),
        "scoreboardYawRad": C.SCOREBOARD_YAW,
        "scoreboardTrackClearanceM": round(sb_track_clear, 3),
        "scoreboardFenceClearanceM": round(sb_fence_clear, 3),
        "scoreboardWallClearanceM": round(sb_wall_clear, 3),
        "fenceHeightM": round(fence_min_h, 3),
        "fenceUVLayer": uv.name,
        "fenceMeshPanels": len(wire.data.polygons),
        "treeProxies": len(primary_canopies),
        "campusPerimeterWall": True,
        "northCourtDrain": True,
        "courtRefs": list(C.COURT_REFS),
        "status": "ok",
    }
