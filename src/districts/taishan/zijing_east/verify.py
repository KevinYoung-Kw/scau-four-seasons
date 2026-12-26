# SPDX-License-Identifier: GPL-3.0-only
"""泰山 · 紫荆桥东引道沿街精修（zijing_east）几何质量、净空与高差核验脚本。

支持作为模块调用 `run_checks(root_col, check_terrain=False) -> dict`，
也可通过 Blender 命令行输出 JSON 报告：
  blender --factory-startup -b <scene.blend> --python-exit-code 1 -P verify.py -- <out.json>
"""
from __future__ import annotations

import argparse
import importlib
import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

if __package__:
    from . import config as C
else:
    _HERE = Path(__file__).resolve().parent
    _PKG_PARENT = str(_HERE.parent)
    if _PKG_PARENT not in sys.path:
        sys.path.insert(0, _PKG_PARENT)
    C = importlib.import_module(f"{_HERE.name}.config")


def _south_sw_z(x: float) -> float:
    return C.road_z(x, C.kerb_south_y(x)) + C.KERB_HEIGHT


def _north_sw_z(x: float) -> float:
    return C.road_z(x, C.kerb_north_y(x)) + C.KERB_HEIGHT


def _world_verts(ob: bpy.types.Object) -> list[Vector]:
    mw = ob.matrix_world
    return [mw @ v.co for v in ob.data.vertices]


def _count_xy_clusters(pts_xy: list[tuple[float, float]], eps: float) -> int:
    """按欧氏距离 eps 聚类统计独立设施点位数（用于核验 16 路灯、12 花箱等）。"""
    if not pts_xy:
        return 0
    visited = [False] * len(pts_xy)
    eps2 = eps * eps
    clusters = 0
    for i in range(len(pts_xy)):
        if visited[i]:
            continue
        clusters += 1
        stack = [i]
        visited[i] = True
        while stack:
            cur = stack.pop()
            cx, cy = pts_xy[cur]
            for j in range(len(pts_xy)):
                if not visited[j]:
                    dx = pts_xy[j][0] - cx
                    dy = pts_xy[j][1] - cy
                    if dx * dx + dy * dy <= eps2:
                        visited[j] = True
                        stack.append(j)
    return clusters


def _mesh_island_centroids_xy(ob: bpy.types.Object) -> list[tuple[float, float]]:
    """通过顶点邻接连通分量求单个合并网格内各独立构件的 XY 中心。"""
    me = ob.data
    n_v = len(me.vertices)
    if n_v == 0:
        return []
    adj: list[list[int]] = [[] for _ in range(n_v)]
    for e in me.edges:
        a, b = e.vertices[0], e.vertices[1]
        adj[a].append(b)
        adj[b].append(a)
    mw = ob.matrix_world
    seen = [False] * n_v
    centers: list[tuple[float, float]] = []
    for i in range(n_v):
        if seen[i]:
            continue
        stack = [i]
        seen[i] = True
        sx = 0.0
        sy = 0.0
        cnt = 0
        while stack:
            u = stack.pop()
            w = mw @ me.vertices[u].co
            sx += w.x
            sy += w.y
            cnt += 1
            for nxt in adj[u]:
                if not seen[nxt]:
                    seen[nxt] = True
                    stack.append(nxt)
        if cnt > 0:
            centers.append((sx / cnt, sy / cnt))
    return centers


def _edge_samples_hit_corridor(
    p0: Vector,
    p1: Vector,
    y_half: float,
    z_lo_off: float,
    z_hi_off: float,
    step: float = 0.25,
) -> tuple[float, float, float, float] | None:
    """沿线段均匀采样检查是否侵入车行道中央安全走廊。"""
    x0, x1 = min(p0.x, p1.x), max(p0.x, p1.x)
    if x1 < C.CORRIDOR_X_MIN or x0 > C.CORRIDOR_X_MAX:
        return None
    length = (p1 - p0).length
    n_seg = max(1, int(math.ceil(length / step)))
    for k in range(n_seg + 1):
        t = k / n_seg
        x = p0.x + t * (p1.x - p0.x)
        if x < C.CORRIDOR_X_MIN or x > C.CORRIDOR_X_MAX:
            continue
        y = p0.y + t * (p1.y - p0.y)
        if abs(y - C.road_center_y(x)) <= y_half:
            z = p0.z + t * (p1.z - p0.z)
            rz = C.road_z(x, y)
            if rz + z_lo_off <= z <= rz + z_hi_off:
                return (round(x, 3), round(y, 3), round(z, 3), round(z - rz, 3))
    return None


def _check_required_and_counts(mesh_objs: list[bpy.types.Object]) -> tuple[dict, list[str]]:
    by_name = {o.name: o for o in mesh_objs}
    names = set(by_name.keys())
    failures: list[str] = []

    required_exact = (
        # 龙门架
        "TS_ZE_SF_Gantry_Steel",
        "TS_ZE_SF_Gantry_LedGreen",
        "TS_ZE_SF_Gantry_SignRed",
        "TS_ZE_SF_Gantry_SignWhite",
        "TS_ZE_SF_Gantry_ControlBox",
        # 花箱
        "TS_ZE_SF_Planter_Wood",
        "TS_ZE_SF_Planter_Reflective",
        "TS_ZE_SF_Planter_Hedge",
        "TS_ZE_SF_Planter_Feet",
        # 白拱护栏与黄绿防撞柱
        "TS_ZE_SF_ArchFence_Arches",
        "TS_ZE_SF_ArchFence_Rails",
        "TS_ZE_SF_ArchFence_Bases",
        "TS_ZE_SF_Bollard_Body",
        # 标线、斑马线、减速带、测速识别区
        "TS_ZE_SF_Mark_Yellow",
        "TS_ZE_SF_Mark_White",
        "TS_ZE_SF_SpeedBump_Yellow",
        "TS_ZE_SF_SpeedBump_Grey",
        "TS_ZE_SF_Mark_Manholes",
        # 弯臂路灯
        "TS_ZE_SF_Lamp_Poles",
        "TS_ZE_SF_Lamp_Housings",
        "TS_ZE_SF_Lamp_Lenses",
        # 交安牌
        "TS_ZE_SF_Sign_Poles",
        "TS_ZE_SF_Sign_Blue",
        "TS_ZE_SF_Sign_Yellow",
        "TS_ZE_SF_Sign_Red",
        "TS_ZE_SF_Sign_Green",
        # 市政小品
        "TS_ZE_SF_Prop_Hydrant",
        "TS_ZE_SF_Prop_Postbox",
        "TS_ZE_SF_Prop_Stainless",
        # 硬景构筑
        "ZE_Kerb_South",
        "ZE_Kerb_North",
        "ZE_Sidewalk_South",
        "ZE_Sidewalk_North_Red",
        "ZE_Sidewalk_North_Pink",
        "ZE_Sidewalk_Tactile",
        "ZE_Guardrail_Zhiyuan",
        "ZE_Sign_Zhiyuan_Gold",
        "ZE_South_Retaining_Wall",
        "ZE_South_Wall_Coping",
        "ZE_South_Backfill_Grass",
        "ZE_South_Stairs_Concrete",
        "ZE_South_Stairs_Walls",
        "ZE_South_Stairs_Handrail",
        "ZE_North_Terrace_Plinth",
        "ZE_North_Terrace_Coping",
        "ZE_North_Terrace_Grass",
        "ZE_North_Brick_Wall",
        "ZE_North_Brick_Coping",
        "ZE_North_Brick_Fence",
        "ZE_Bridge_North_Kerb",
        "ZE_Bridge_North_Fence",
    )
    missing = [n for n in required_exact if n not in names]
    if missing:
        failures.append(f"缺少必选对象: {missing}")

    # 16 只花箱（7 对主列 + 2 只斑马线旁；按垫脚连通分量中心聚类，单只花箱 4 脚最大间距约 1.16 m，相邻花箱间距 >= 6.0 m）
    planter_count = 0
    if "TS_ZE_SF_Planter_Feet" in by_name:
        feet_c = _mesh_island_centroids_xy(by_name["TS_ZE_SF_Planter_Feet"])
        planter_count = _count_xy_clusters(feet_c, eps=1.35)
    if planter_count != 16:
        failures.append(f"花箱数量异常: {planter_count}（期望 16）")

    # 16 杆弯臂路灯（按灯头或灯罩连通分量聚类）
    lamp_count = 0
    if "TS_ZE_SF_Lamp_Lenses" in by_name:
        lamp_c = _mesh_island_centroids_xy(by_name["TS_ZE_SF_Lamp_Lenses"])
        lamp_count = _count_xy_clusters(lamp_c, eps=1.0)
    if lamp_count != 16:
        failures.append(f"弯臂路灯数量异常: {lamp_count}（期望 16）")

    # 10 面交安标志牌（按标志牌杆聚类）
    sign_count = 0
    if "TS_ZE_SF_Sign_Poles" in by_name:
        sign_c = _mesh_island_centroids_xy(by_name["TS_ZE_SF_Sign_Poles"])
        sign_count = _count_xy_clusters(sign_c, eps=0.60)
    if sign_count < 10:
        failures.append(f"交安牌数量不足: {sign_count}（期望 >= 10）")

    # 15 级台阶核验（ZE_South_Stairs_Concrete 在 X=[593.0, 597.5] 存在多级平台高差 >= 2.20 m）
    stairs_rise_m = 0.0
    if "ZE_South_Stairs_Concrete" in by_name:
        st_zs = [
            v.z for v in _world_verts(by_name["ZE_South_Stairs_Concrete"])
            if 591.4 <= v.x <= 599.6
        ]
        if st_zs:
            bot_ref = _south_sw_z(598.5)
            stairs_rise_m = round(max(st_zs) - bot_ref, 4)
    if stairs_rise_m < 2.20:
        failures.append(f"南侧 15 级台阶总升程不足: {stairs_rise_m:.3f} m（期望 >= 2.20 m）")

    # 测速识别区黄字与框（X ∈ [597.5, 612.0] 顶点充足）
    speed_zone_verts = 0
    if "TS_ZE_SF_Mark_Yellow" in by_name:
        speed_zone_verts = sum(
            1 for v in _world_verts(by_name["TS_ZE_SF_Mark_Yellow"])
            if 597.5 <= v.x <= 612.0
        )
    if speed_zone_verts < 50:
        failures.append(f"测速识别区黄色标线顶点异常过少: {speed_zone_verts}")

    # 刷白行道树与山坡密林
    street_trees_s = [o for o in mesh_objs if o.name.startswith("ZE_StreetTree_S_")]
    street_trees_n = [o for o in mesh_objs if o.name.startswith("ZE_StreetTree_N_")]
    street_trees_total = len(street_trees_s) + len(street_trees_n)
    hill_trees = [o for o in mesh_objs if o.name.startswith("ZE_HillTree_S_")]
    hill_shrubs = [o for o in mesh_objs if o.name.startswith("ZE_HillShrub_S_")]
    bg_trees_n = [o for o in mesh_objs if o.name.startswith("ZE_BgTree_N_")]
    bg_shrubs_n = [o for o in mesh_objs if o.name.startswith("ZE_BgShrub_N_")]

    if street_trees_total < 35:
        failures.append(f"刷白行道树数量不足: {street_trees_total}（期望约 40-42）")
    if len(hill_trees) < 20:
        failures.append(f"南坡密林乔木数量不足: {len(hill_trees)}")
    if len(hill_shrubs) < 15:
        failures.append(f"南坡灌木数量不足: {len(hill_shrubs)}")
    if len(bg_trees_n) < 10:
        failures.append(f"北侧背景乔木数量不足: {len(bg_trees_n)}")

    # 桥前深绿护栏覆盖检查
    bridge_fence_span_x = [0.0, 0.0]
    if "ZE_Bridge_North_Fence" in by_name:
        fxs = [v.x for v in _world_verts(by_name["ZE_Bridge_North_Fence"])]
        if fxs:
            bridge_fence_span_x = [round(min(fxs), 3), round(max(fxs), 3)]
            if fxs and (min(fxs) > 559.0 or max(fxs) < 613.0):
                failures.append(f"桥前深绿护栏覆盖区间不足: {bridge_fence_span_x}")

    counts = {
        "missingRequired": missing,
        "planters": planter_count,
        "streetLamps": lamp_count,
        "trafficSigns": sign_count,
        "stairsRiseM": stairs_rise_m,
        "speedZoneYellowVerts": speed_zone_verts,
        "streetTreesSouth": len(street_trees_s),
        "streetTreesNorth": len(street_trees_n),
        "streetTreesTotal": street_trees_total,
        "hillTreesSouth": len(hill_trees),
        "hillShrubsSouth": len(hill_shrubs),
        "bgTreesNorth": len(bg_trees_n),
        "bgShrubsNorth": len(bg_shrubs_n),
        "bridgeNorthFenceX": bridge_fence_span_x,
    }
    return counts, failures


def run_checks(root_col: bpy.types.Collection | None = None, check_terrain: bool = False) -> dict:
    if root_col is None:
        root_col = bpy.data.collections.get(C.COLLECTION_NAME)
    if root_col is None:
        raise RuntimeError(f"未找到集合 '{C.COLLECTION_NAME}'")

    mesh_objs = [o for o in root_col.all_objects if o.type == "MESH"]
    failures: list[str] = []
    if len(mesh_objs) < 80:
        failures.append(f"网格对象总数异常过少: {len(mesh_objs)}")

    # 1. 唯一网格与实例化统计 + 零面积面断言
    unique_meshes: dict[str, bpy.types.Mesh] = {}
    inst_verts = 0
    inst_faces = 0
    inst_tris = 0
    w_min = [1e9, 1e9, 1e9]
    w_max = [-1e9, -1e9, -1e9]

    for ob in mesh_objs:
        me = ob.data
        if len(me.vertices) == 0 or len(me.polygons) == 0:
            failures.append(f"空网格对象: {ob.name}")
            continue
        unique_meshes[me.name] = me
        inst_verts += len(me.vertices)
        inst_faces += len(me.polygons)
        inst_tris += sum(max(0, len(p.vertices) - 2) for p in me.polygons)
        for v in _world_verts(ob):
            if v.x < w_min[0]:
                w_min[0] = v.x
            if v.y < w_min[1]:
                w_min[1] = v.y
            if v.z < w_min[2]:
                w_min[2] = v.z
            if v.x > w_max[0]:
                w_max[0] = v.x
            if v.y > w_max[1]:
                w_max[1] = v.y
            if v.z > w_max[2]:
                w_max[2] = v.z

    uniq_verts = 0
    uniq_faces = 0
    uniq_tris = 0
    zero_area_faces = 0
    zero_area_examples: list[str] = []
    for me_name, me in unique_meshes.items():
        uniq_verts += len(me.vertices)
        uniq_faces += len(me.polygons)
        for p in me.polygons:
            uniq_tris += max(0, len(p.vertices) - 2)
            if p.area < 1e-8:
                zero_area_faces += 1
                if len(zero_area_examples) < 5:
                    zero_area_examples.append(me_name)

    if zero_area_faces != 0:
        failures.append(f"存在 {zero_area_faces} 个零面积面: {zero_area_examples}")

    # 2. 必选构件齐备性与数量
    comp_counts, comp_failures = _check_required_and_counts(mesh_objs)
    failures.extend(comp_failures)

    # 3. 北人行道与 eastpool 零穿模（X ∈ [690, 735] 最大 Y <= -471.20）
    eastpool_sw_max_y = -1e9
    eastpool_sw_worst_obj = None
    for ob in mesh_objs:
        if ob.name in ("ZE_Sidewalk_North_Red", "ZE_Sidewalk_North_Pink", "ZE_Kerb_North", "ZE_Sidewalk_Tactile"):
            for v in _world_verts(ob):
                if 690.0 <= v.x <= 735.0 and v.y > eastpool_sw_max_y:
                    eastpool_sw_max_y = v.y
                    eastpool_sw_worst_obj = ob.name
    eastpool_sw_max_y_out = None if eastpool_sw_max_y < -1e8 else round(eastpool_sw_max_y, 4)
    if eastpool_sw_max_y_out is None:
        failures.append("X∈[690,735] 未检测到北人行道顶点")
    elif eastpool_sw_max_y_out > -471.20:
        failures.append(f"北人行道在东泳池南侧越界: maxY={eastpool_sw_max_y_out} > -471.20 ({eastpool_sw_worst_obj})")

    # 4. 主车行道中央安全走廊净空 + 龙门架下方净空
    corridor_hits: list[dict] = []
    gantry_min_clearance = 1e9
    gantry_worst_pt: tuple[float, float, float] | None = None
    for ob in mesh_objs:
        mw = ob.matrix_world
        me = ob.data
        is_gantry = ob.name.startswith("TS_ZE_SF_Gantry_")
        w_verts = [mw @ v.co for v in me.vertices]

        # 快速包围盒剔除
        xs = [v.x for v in w_verts]
        if max(xs) < C.CORRIDOR_X_MIN or min(xs) > C.CORRIDOR_X_MAX:
            continue

        # 检查龙门架横梁下方净空（悬跨车道区域）
        if is_gantry:
            for v in w_verts:
                if C.GANTRY_SPAN_Y[0] - 0.30 <= v.y <= C.GANTRY_SPAN_Y[1] + 0.10:
                    clr = v.z - C.road_z(v.x, v.y)
                    if clr < gantry_min_clearance:
                        gantry_min_clearance = clr
                        gantry_worst_pt = (round(v.x, 3), round(v.y, 3), round(v.z, 3))

        # 跳过纯地面标线/减速丘（它们严格 <= road_z + 0.045 < 0.08，仍验证顶点）
        hit = None
        for v in w_verts:
            if C.CORRIDOR_X_MIN <= v.x <= C.CORRIDOR_X_MAX and abs(v.y - C.road_center_y(v.x)) <= 2.55:
                rz = C.road_z(v.x, v.y)
                if rz + 0.08 <= v.z <= rz + 4.00:
                    hit = (round(v.x, 3), round(v.y, 3), round(v.z, 3), round(v.z - rz, 3))
                    break
        # 若顶点未命中但不是行道树叶簇（叶簇极密，只查主干/横杆边防跨线），也对硬构件做边采样检查
        if hit is None and not ob.name.startswith(("ZE_StreetTree_", "ZE_HillTree_", "ZE_BgTree_", "ZE_HillShrub_", "ZE_BgShrub_", "TS_ZE_SF_Mark_", "TS_ZE_SF_SpeedBump_")):
            for e in me.edges:
                p0 = w_verts[e.vertices[0]]
                p1 = w_verts[e.vertices[1]]
                if max(p0.z, p1.z) < 4.0 or min(p0.z, p1.z) > 15.0:
                    continue
                res = _edge_samples_hit_corridor(p0, p1, 2.55, 0.08, 4.00, step=0.25)
                if res is not None:
                    hit = res
                    break
        if hit is not None:
            corridor_hits.append({"object": ob.name, "xyz": hit[:3], "relZ": hit[3]})

    gantry_clearance_out = None if gantry_min_clearance > 1e8 else round(gantry_min_clearance, 4)
    if corridor_hits:
        failures.append(f"主车行道中央安全走廊存在 {len(corridor_hits)} 个实体阻挡: {corridor_hits[:5]}")
    if gantry_clearance_out is None or gantry_clearance_out < 4.05:
        failures.append(f"龙门架悬臂下方净空不足: {gantry_clearance_out} m（期望 >= 4.05 m）at {gantry_worst_pt}")

    # 5. 高低落差数值核验
    plinth_objs = [by for name in ("ZE_North_Terrace_Plinth", "ZE_North_Terrace_Coping") if (by := bpy.data.objects.get(name)) is not None and by in mesh_objs]
    plinth_verts = [v for ob in plinth_objs for v in _world_verts(ob)]
    p684_zs = [v.z for v in plinth_verts if 683.4 <= v.x <= 684.6]
    p618_zs = [v.z for v in plinth_verts if 617.4 <= v.x <= 618.6]
    drop_684 = round(max(p684_zs) - _north_sw_z(684.0), 4) if p684_zs else -999.0
    drop_618 = round(max(p618_zs) - _north_sw_z(618.0), 4) if p618_zs else 999.0
    if drop_684 < 1.35:
        failures.append(f"北台基 X=684 高差不足: {drop_684:.3f} m（期望 >= 1.35 m）")
    if drop_618 > 0.05:
        failures.append(f"北台基 X=618 未归零: {drop_618:.3f} m（期望 <= 0.05 m）")

    # 南挡墙基脚埋深（全段抽检）
    south_wall_obj = next((o for o in mesh_objs if o.name == "ZE_South_Retaining_Wall"), None)
    south_footing_margins: list[float] = []
    if south_wall_obj is not None:
        sw_verts = _world_verts(south_wall_obj)
        for sx in (560.0, 580.0, 605.0, 635.0, 665.0, 695.0, 720.0):
            local_zs = [v.z for v in sw_verts if abs(v.x - sx) <= 1.2]
            if local_zs:
                margin = min(local_zs) - _south_sw_z(sx)
                south_footing_margins.append(round(margin, 4))
    south_footing_worst = max(south_footing_margins) if south_footing_margins else 999.0
    if not south_footing_margins or south_footing_worst >= -0.30:
        failures.append(f"南挡墙基脚埋深不足: 最浅相对人行道 {south_footing_worst:.3f} m（期望 < -0.30 m）")

    # 6. 可选上下文检查（地形、邻域装配与局部裁面残留）
    context_info: dict = {"terrainChecked": bool(check_terrain)}
    if check_terrain:
        terr_ob = next((o for o in bpy.data.objects if o.type == "MESH" and "五山地貌" in o.name), None)
        road_ob = bpy.data.objects.get("校园车行道")
        context_info["terrainPresent"] = terr_ob is not None
        context_info["roadPresent"] = road_ob is not None
        context_info["eastpoolInstalled"] = bpy.data.collections.get("TS09_10 · 东区游泳场与更衣室看台") is not None
        context_info["weststandInstalled"] = bpy.data.collections.get("TS08 · 东区运动场西看台") is not None
        context_info["zijingBridgePreserved"] = bpy.data.collections.get("紫荆桥 · 实拍精修") is not None
        for key, label in (("terrainPresent", "五山地貌地形"), ("roadPresent", "校园车行道"), ("zijingBridgePreserved", "紫荆桥 · 实拍精修")):
            if not context_info[key]:
                failures.append(f"上下文缺少必需场景对象/集合: {label}")

        pruned_leftovers: dict[str, int] = {}
        for spec in C.PRUNE_BOXES:
            ob = bpy.data.objects.get(spec["object"])
            if ob is None or ob.type != "MESH":
                pruned_leftovers[spec["object"]] = -1
                continue
            x0, x1, y0, y1 = spec["bbox_xy"]
            mw = ob.matrix_world
            me = ob.data
            inside_faces = 0
            for p in me.polygons:
                if all(x0 <= (mw @ me.vertices[vi].co).x <= x1 and y0 <= (mw @ me.vertices[vi].co).y <= y1 for vi in p.vertices):
                    inside_faces += 1
            pruned_leftovers[spec["object"]] = inside_faces
            if inside_faces > 0:
                failures.append(f"裁面对象 {spec['object']} 在裁切框内仍残留 {inside_faces} 面")
        context_info["prunedLeftovers"] = pruned_leftovers

        retired_visible = [
            name for name in C.RETIRED_OBJECTS
            if (ob := bpy.data.objects.get(name)) is not None and not ob.hide_render
        ]
        context_info["retiredVisible"] = retired_visible
        if retired_visible:
            failures.append(f"旧泳池覆盖体仍可见: {retired_visible}")

    report = {
        "ok": len(failures) == 0,
        "collection": root_col.name,
        "objects": len(mesh_objs),
        "uniqueMeshes": len(unique_meshes),
        "uniqueMeshVertices": uniq_verts,
        "uniqueMeshFaces": uniq_faces,
        "uniqueMeshTriangles": uniq_tris,
        "instancedTotalVertices": inst_verts,
        "instancedTotalFaces": inst_faces,
        "instancedTotalTriangles": inst_tris,
        "zeroAreaFaces": zero_area_faces,
        "worldBounds": [round(x, 3) for x in (w_min + w_max)] if mesh_objs else [],
        "components": comp_counts,
        "clearances": {
            "eastpoolNorthSidewalkMaxY": eastpool_sw_max_y_out,
            "eastpoolNorthSidewalkLimitY": -471.20,
            "corridorBlockedCount": len(corridor_hits),
            "corridorBlockedExamples": corridor_hits[:5],
            "gantryBeamMinClearanceM": gantry_clearance_out,
            "gantryWorstPoint": gantry_worst_pt,
        },
        "elevations": {
            "northTerraceDropX684M": drop_684,
            "northTerraceDropX618M": drop_618,
            "southWallFootingMarginsM": south_footing_margins,
            "southWallFootingWorstM": south_footing_worst,
        },
        "context": context_info,
        "failures": failures,
    }
    return report


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser(description="核验紫荆桥东引道 zijing_east 几何与净空")
    ap.add_argument("out_json", nargs="?", help="可选：输出 JSON 报告路径")
    ap.add_argument("--check-terrain", action="store_true", help="显式开启上下文/地形核验")
    args = ap.parse_args(argv)

    has_terr = args.check_terrain or any(
        o.type == "MESH" and "五山地貌" in o.name for o in bpy.data.objects
    )
    report = run_checks(check_terrain=has_terr)
    payload = json.dumps(report, ensure_ascii=False, indent=2)
    print(payload, flush=True)
    if args.out_json:
        out = Path(args.out_json).resolve()
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(payload + "\n", encoding="utf-8", newline="\n")
    if not report["ok"]:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
