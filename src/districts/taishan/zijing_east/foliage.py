# SPDX-License-Identifier: GPL-3.0-only
"""泰山 · 紫荆桥东引道（X=556..784 m）刷白行道树、山坡密林与围墙背景绿林模块。

设计要点：
1. 材质联动：刷白树干材质 `bark_whitewashed` 依赖对象局部坐标 `Object.Z`（0..1.15 m
   石灰涂白，1.15..1.30 m 噪点过渡），因此每棵刷白行道树均以独立 Object 实例化放置于
   树基 `(tx, ty, z_base)`，顶点局部最低点 `-0.35 m`（埋入树池/铺装）、地面平齐 `0.0 m`。
2. 原型库实例化：5 种行道树原型 + 1 棵桥头标志性微斜粗干修剪树 + 3 种山坡/背景乔木
   原型 + 2 种灌木丛原型，全部采用平滑渐细闭合分枝管（根部膨大→弯曲主干→4–5 根一级
   主枝→每枝 2–3 根二级细枝）叠加每枝梢 38–58 团双片交叉折面叶簇，搭配双色调阔叶
   材质交错透光，无单球体树冠。
3. 确定性复现：全局使用 `random.Random(20261226)`，零外部依赖。
4. 净空硬红线：严守车行道净空框（`Z < road_z + 3.8 m`）、测速龙门架东侧视线走廊
   （`X ∈ [588.6, 606.0], Y ∈ [-482.0, -474.0], Z_rel ∈ [3.6, 6.2]`）、支路开口、
   台阶、东实立面、东泳池围网与运动场篮球内场（`Y > -467.0`）。
"""
from __future__ import annotations

import math
import random
from typing import Sequence

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

from . import config as C

SEED = 20261226
STREET_TREE_MIN_Z_LOCAL = -0.35
BG_TREE_MIN_Z_LOCAL = -1.60


# ---------------------------------------------------------------------------
# 1. 轻量 BMesh 构造工具（平滑分枝圆管 + 交叉折面叶簇）
# ---------------------------------------------------------------------------

def _catmull_point(p0: Vector, p1: Vector, p2: Vector, p3: Vector, t: float) -> Vector:
    t2 = t * t
    t3 = t2 * t
    return 0.5 * (
        (2.0 * p1)
        + (-p0 + p2) * t
        + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
        + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
    )


def _sample_spline(ctrl_pts: Sequence[Vector], subdivisions: int) -> list[Vector]:
    pts = list(ctrl_pts)
    if len(pts) < 2:
        return pts
    if len(pts) == 2:
        return [pts[0].lerp(pts[1], i / max(1, subdivisions)) for i in range(subdivisions + 1)]
    out: list[Vector] = []
    n = len(pts)
    for i in range(n - 1):
        p0 = pts[max(0, i - 1)]
        p1 = pts[i]
        p2 = pts[i + 1]
        p3 = pts[min(n - 1, i + 2)]
        steps = subdivisions if i < n - 2 else subdivisions + 1
        for k in range(steps):
            t = k / float(subdivisions)
            out.append(_catmull_point(p0, p1, p2, p3, t))
    return out


def _add_branch_tube(
    bm: bmesh.types.BMesh,
    uv_layer,
    spine: Sequence[Vector],
    radii: Sequence[float],
    segs: int,
    mat_idx: int,
    flute_amp: float = 0.0,
    flute_freq: int = 5,
    flute_phase: float = 0.0,
    flute_fade_len: float = 0.85,
) -> list[bmesh.types.BMFace]:
    """沿 3D 折线生成平滑平行传输闭合圆管（支持根部纵棱微膨大）。"""
    clean_p: list[Vector] = [spine[0].copy()]
    clean_r: list[float] = [float(radii[0])]
    for p, r in zip(spine[1:], radii[1:]):
        if (p - clean_p[-1]).length > 1e-4:
            clean_p.append(p.copy())
            clean_r.append(float(r))
    if len(clean_p) < 2:
        return []

    n = len(clean_p)
    segs_i = max(4, int(segs))
    s_along = [0.0]
    for i in range(1, n):
        s_along.append(s_along[-1] + (clean_p[i] - clean_p[i - 1]).length)

    rings: list[list[bmesh.types.BMVert]] = []
    prev_ax: Vector | None = None
    for i in range(n):
        if i == 0:
            tang = (clean_p[1] - clean_p[0]).normalized()
        elif i == n - 1:
            tang = (clean_p[-1] - clean_p[-2]).normalized()
        else:
            t_sum = (clean_p[i] - clean_p[i - 1]).normalized() + (clean_p[i + 1] - clean_p[i]).normalized()
            tang = t_sum.normalized() if t_sum.length > 1e-6 else (clean_p[i + 1] - clean_p[i]).normalized()

        if prev_ax is None:
            ref = Vector((0.0, 0.0, 1.0)) if abs(tang.z) < 0.90 else Vector((1.0, 0.0, 0.0))
            ax = tang.cross(ref).normalized()
        else:
            ax = prev_ax - tang * prev_ax.dot(tang)
            if ax.length < 1e-6:
                ref = Vector((0.0, 0.0, 1.0)) if abs(tang.z) < 0.90 else Vector((1.0, 0.0, 0.0))
                ax = tang.cross(ref).normalized()
            else:
                ax.normalize()
        ay = tang.cross(ax).normalized()
        prev_ax = ax

        base_r = max(clean_r[i], 0.008)
        fade = 0.0
        if flute_amp > 0.0 and s_along[i] < flute_fade_len:
            fade = (1.0 - s_along[i] / max(flute_fade_len, 1e-4)) ** 1.5
        ring: list[bmesh.types.BMVert] = []
        for k in range(segs_i):
            ang = k * math.tau / segs_i
            r = base_r * (1.0 + flute_amp * fade * math.cos(flute_freq * ang + flute_phase))
            ring.append(bm.verts.new(clean_p[i] + ax * (r * math.cos(ang)) + ay * (r * math.sin(ang))))
        rings.append(ring)

    faces: list[bmesh.types.BMFace] = []
    for i in range(n - 1):
        r0, r1 = rings[i], rings[i + 1]
        v0, v1 = s_along[i], s_along[i + 1]
        rm = 0.5 * (clean_r[i] + clean_r[i + 1])
        circ = max(math.tau * rm, 0.05)
        for k in range(segs_i):
            kn = (k + 1) % segs_i
            try:
                f = bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))
            except ValueError:
                continue
            f.material_index = mat_idx
            f.smooth = True
            u0 = (k / segs_i) * circ
            u1 = ((k + 1) / segs_i) * circ
            f.loops[0][uv_layer].uv = (u0, v0)
            f.loops[1][uv_layer].uv = (u1, v0)
            f.loops[2][uv_layer].uv = (u1, v1)
            f.loops[3][uv_layer].uv = (u0, v1)
            faces.append(f)

    # 闭合上下端盖
    for ring_verts, reverse in ((rings[0], True), (rings[-1], False)):
        verts = list(reversed(ring_verts)) if reverse else list(ring_verts)
        try:
            cap = bm.faces.new(verts)
        except ValueError:
            continue
        cap.material_index = mat_idx
        cap.smooth = False
        for k, loop in enumerate(cap.loops):
            ang = k * math.tau / len(verts)
            loop[uv_layer].uv = (0.5 + 0.5 * math.cos(ang), 0.5 + 0.5 * math.sin(ang))
        faces.append(cap)

    return faces


def _add_leaf_tuft(
    bm: bmesh.types.BMesh,
    uv_layer,
    center: Vector,
    rot_mat: Matrix,
    width: float,
    length: float,
    fold: float,
    mat_idx: int,
    crossed: bool = True,
) -> None:
    """添加细碎 5 小叶叉枝叶簇（模拟真实枝梢羽状/掌状散叶剪影，彻底消除大块折纸三角板）。"""
    n_blades = 5 if crossed else 4
    phase = (center.x * 13.7 + center.y * 19.3 + center.z * 7.1) % math.tau

    def _emit_blade(b_center: Vector, b_rot: Matrix, bw: float, bl: float, bf: float) -> None:
        hw = 0.5 * bw
        hl = 0.5 * bl
        pts = (
            Vector((0.0, -hl, -bf * 0.28)),
            Vector((hw, -hl * 0.10, bf)),
            Vector((0.0, hl, -bf * 0.45)),
            Vector((-hw, -hl * 0.10, bf)),
        )
        uvs = ((0.5, 0.0), (1.0, 0.45), (0.5, 1.0), (0.0, 0.45))
        vs = [bm.verts.new(b_center + (b_rot @ p)) for p in pts]
        for tri, uv_t in (
            ((vs[0], vs[1], vs[2]), (uvs[0], uvs[1], uvs[2])),
            ((vs[0], vs[2], vs[3]), (uvs[0], uvs[2], uvs[3])),
        ):
            try:
                f = bm.faces.new(tri)
            except ValueError:
                continue
            f.material_index = mat_idx
            f.smooth = False
            for loop, uv in zip(f.loops, uv_t):
                loop[uv_layer].uv = uv

    for i in range(n_blades):
        ang = phase + i * (math.tau / n_blades)
        tilt = 0.36 + 0.24 * math.sin(phase * 1.7 + i * 2.3)
        spread_r = length * (0.42 + 0.18 * math.cos(phase + i * 1.9))
        loc_off = Vector((math.cos(ang) * spread_r, math.sin(ang) * spread_r, 0.18 * length * math.sin(i * 1.7 + phase)))
        b_scale = 0.80 + 0.28 * (0.5 + 0.5 * math.sin(phase * 2.1 + i * 3.1))
        b_rot = (
            rot_mat
            @ Matrix.Rotation(ang, 3, "Z")
            @ Matrix.Rotation(tilt, 3, "X")
            @ Matrix.Rotation(0.32 * math.sin(i * 2.7 + phase), 3, "Y")
        )
        _emit_blade(
            center + (rot_mat @ loc_off),
            b_rot,
            width * 0.62 * b_scale,
            length * 0.92 * b_scale,
            fold * 0.72 * b_scale,
        )


def _finalize_tree_mesh(
    name: str,
    bm: bmesh.types.BMesh,
    bark_faces: Sequence[bmesh.types.BMFace],
    materials: Sequence[bpy.types.Material],
) -> bpy.types.Mesh:
    """清理退化面与孤立点、仅重算树干闭合管法线（保留叶面朝向），生成共享 Mesh。"""
    bad = [f for f in bm.faces if f.calc_area() < 1e-7]
    if bad:
        bmesh.ops.delete(bm, geom=bad, context="FACES")
    loose = [v for v in bm.verts if not v.link_faces]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context="VERTS")

    valid_bark = [f for f in bark_faces if f.is_valid]
    if valid_bark:
        bmesh.ops.recalc_face_normals(bm, faces=valid_bark)

    existing = bpy.data.meshes.get(name)
    if existing is not None and existing.users == 0:
        bpy.data.meshes.remove(existing)

    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()

    for m in materials:
        me.materials.append(m)
    me.update()
    return me


def _spawn_branch_crown(
    bm: bmesh.types.BMesh,
    uv_layer,
    rng: random.Random,
    bark_faces: list[bmesh.types.BMFace],
    trunk_pts: Sequence[Vector],
    trunk_r_top: float,
    n_primary: int,
    prim_len_range: tuple[float, float],
    prim_elev_deg: tuple[float, float],
    n_secondary_range: tuple[int, int],
    sec_len_range: tuple[float, float],
    tufts_per_twig_range: tuple[int, int],
    tuft_size_range: tuple[float, float],
    cluster_radius_xy: float,
    cluster_radius_z: float,
    min_leaf_z: float,
    mat_a_prob_base: float = 0.58,
    crown_squash_y: float = 1.0,
    crown_bias: Vector | None = None,
) -> None:
    """从主干上部衍生一级主枝、二级细枝与枝梢交叉叶簇群（绝非光球）。"""
    bias = crown_bias if crown_bias is not None else Vector((0.0, 0.0, 0.0))
    n_t = len(trunk_pts)
    base_az = rng.uniform(0.0, math.tau)
    twig_tips: list[tuple[Vector, Vector, float]] = []

    for i in range(n_primary):
        az = base_az + i * (math.tau / n_primary) + rng.uniform(-0.34, 0.34)
        elev = math.radians(rng.uniform(*prim_elev_deg))
        t_idx = max(1, min(n_t - 1, int(round((n_t - 1) * rng.uniform(0.76, 0.98)))))
        start = trunk_pts[t_idx].copy()
        # 向主干中心微缩防接缝裂隙
        length = rng.uniform(*prim_len_range)
        dir_horiz = Vector((math.cos(az), math.sin(az) * crown_squash_y, 0.0))
        if dir_horiz.length < 1e-4:
            dir_horiz = Vector((1.0, 0.0, 0.0))
        dir_horiz.normalize()
        d0 = (dir_horiz * math.cos(elev) + Vector((0.0, 0.0, math.sin(elev)))).normalized()
        p1 = start + d0 * (length * 0.42) + Vector((rng.uniform(-0.14, 0.14), rng.uniform(-0.14, 0.14), 0.10)) + bias * 0.25
        # 主枝中后段自然微微上翘追光
        d1 = (d0 + Vector((0.0, 0.0, rng.uniform(0.18, 0.40)))).normalized()
        p2 = p1 + d1 * (length * 0.36) + Vector((rng.uniform(-0.16, 0.16), rng.uniform(-0.16, 0.16), 0.12)) + bias * 0.35
        d2 = (d1 + Vector((0.0, 0.0, rng.uniform(0.08, 0.28)))).normalized()
        p3 = p2 + d2 * (length * 0.28) + bias * 0.25

        prim_spine = _sample_spline([start, p1, p2, p3], 3)
        r_start = trunk_r_top * rng.uniform(0.56, 0.72)
        r_end = max(0.036, r_start * rng.uniform(0.32, 0.44))
        prim_r = [
            r_start + (r_end - r_start) * (k / max(1, len(prim_spine) - 1)) ** 0.85
            for k in range(len(prim_spine))
        ]
        bark_faces.extend(_add_branch_tube(bm, uv_layer, prim_spine, prim_r, segs=7, mat_idx=0))

        # 衍生 2–3 根二级细枝
        n_sec = rng.randint(*n_secondary_range)
        for j in range(n_sec):
            frac = rng.uniform(0.46, 0.94) if j < n_sec - 1 else rng.uniform(0.84, 1.0)
            s_idx = min(len(prim_spine) - 1, max(1, int(round(frac * (len(prim_spine) - 1)))))
            s_start = prim_spine[s_idx].copy()
            s_rad_start = max(0.032, prim_r[s_idx] * rng.uniform(0.62, 0.78))
            side_sign = -1.0 if (j % 2 == 0) else 1.0
            s_az = az + side_sign * rng.uniform(0.42, 1.05) + rng.uniform(-0.18, 0.18)
            s_elev = elev + math.radians(rng.uniform(-16.0, 26.0))
            s_elev = max(math.radians(8.0), min(math.radians(74.0), s_elev))
            s_len = rng.uniform(*sec_len_range)
            sh = Vector((math.cos(s_az), math.sin(s_az) * crown_squash_y, 0.0))
            sh.normalize()
            sd = (sh * math.cos(s_elev) + Vector((0.0, 0.0, math.sin(s_elev)))).normalized()
            sp1 = s_start + sd * (s_len * 0.52) + Vector((0.0, 0.0, rng.uniform(0.05, 0.22)))
            sp2 = sp1 + (sd + Vector((0.0, 0.0, rng.uniform(-0.08, 0.24)))).normalized() * (s_len * 0.48)
            sec_spine = _sample_spline([s_start, sp1, sp2], 2)
            sec_r = [
                s_rad_start + (0.018 - s_rad_start) * (k / max(1, len(sec_spine) - 1))
                for k in range(len(sec_spine))
            ]
            bark_faces.extend(_add_branch_tube(bm, uv_layer, sec_spine, sec_r, segs=5, mat_idx=0))
            twig_tips.append((sec_spine[-1], (sec_spine[-1] - sec_spine[0]).normalized(), s_len))
            # 在二级枝中段补挂内膛叶簇锚点，消除枝冠内部空洞
            twig_tips.append((sec_spine[len(sec_spine) // 2], (sec_spine[-1] - sec_spine[0]).normalized(), s_len * 0.65))
            if j == n_sec - 1 and frac < 0.90:
                twig_tips.append((prim_spine[-1], d2, length * 0.45))

    # 确定树冠中心高度以分配 A/B 双色调叶色（向阳顶层偏 A 橄榄暖绿，阴面下层偏 B 墨绿）
    if not twig_tips:
        return
    z_vals = [t[0].z for t in twig_tips]
    z_lo, z_hi = min(z_vals), max(z_vals)
    z_span = max(z_hi - z_lo, 0.8)

    # 在每根二级枝梢周围簇生 38–58 团错落倾斜的交叉折面叶簇
    for tip, t_dir, _ in twig_tips:
        n_tufts = rng.randint(*tufts_per_twig_range)
        # 每枝梢内形成 2–3 个微偏移子簇，自然产生枝叶剪影与天光透隙
        sub_centers = [
            tip + Vector((rng.uniform(-0.35, 0.35), rng.uniform(-0.35, 0.35) * crown_squash_y, rng.uniform(-0.18, 0.30)))
            for _ in range(3)
        ]
        for k in range(n_tufts):
            sc = sub_centers[k % 3]
            # 偏椭圆扁平枝簇分布，避免球状堆叠
            u = rng.random() ** 0.52
            phi = rng.uniform(0.0, math.tau)
            cos_th = rng.uniform(-0.78, 0.96)
            sin_th = math.sqrt(max(0.0, 1.0 - cos_th * cos_th))
            off = Vector((
                u * cluster_radius_xy * sin_th * math.cos(phi),
                u * cluster_radius_xy * crown_squash_y * sin_th * math.sin(phi),
                u * cluster_radius_z * cos_th + 0.14 * u,
            ))
            pos = sc + off
            if pos.z < min_leaf_z:
                pos.z = min_leaf_z + rng.uniform(0.04, 0.28)
            # 叶簇外缘略小更通透，内部略大更饱满
            sz = rng.uniform(*tuft_size_range) * (1.10 - 0.28 * u)
            w = sz * rng.uniform(0.76, 1.05)
            ln = sz * rng.uniform(1.05, 1.42)
            fold = sz * rng.uniform(0.08, 0.18)

            out_dir = (off + t_dir * 0.35 + Vector((0.0, 0.0, 0.25)))
            if out_dir.length < 1e-4:
                out_dir = Vector((0.0, 0.0, 1.0))
            out_dir.normalize()
            yaw = math.atan2(out_dir.y, out_dir.x) + rng.uniform(-0.85, 0.85)
            pitch = rng.uniform(-0.68, 0.72)
            roll = rng.uniform(-0.85, 0.85)
            rot = Euler((pitch, roll, yaw), "XYZ").to_matrix()

            # 上层与外缘偏向 foliage_broadleaf_a (slot 1)，下层/内膛偏向 foliage_broadleaf_b (slot 2)
            h_norm = max(0.0, min(1.0, (pos.z - z_lo) / z_span))
            prob_a = max(0.22, min(0.86, mat_a_prob_base + 0.28 * (h_norm - 0.45) + 0.10 * (u - 0.5)))
            mat_idx = 1 if rng.random() < prob_a else 2
            _add_leaf_tuft(bm, uv_layer, pos, rot, w, ln, fold, mat_idx, crossed=True)


# ---------------------------------------------------------------------------
# 2. 原型库构建器（5 行道树 + 1 标志修剪斜树 + 3 山坡/背景乔木 + 2 灌木）
# ---------------------------------------------------------------------------

def _build_street_tree_proto(
    name: str,
    seed: int,
    fork_z: float,
    r_base: float,
    r_top: float,
    lean_xy: tuple[float, float],
    n_primary: int,
    prim_len: tuple[float, float],
    sec_len: tuple[float, float],
    prim_elev_deg: tuple[float, float],
    tuft_range: tuple[int, int],
    tuft_size: tuple[float, float],
    cluster_xy: float,
    cluster_z: float,
    min_leaf_z: float,
    mats: tuple[bpy.types.Material, bpy.types.Material, bpy.types.Material],
    crown_squash_y: float = 1.0,
) -> bpy.types.Mesh:
    rng = random.Random(seed)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.verify()
    bark_faces: list[bmesh.types.BMFace] = []

    lx, ly = lean_xy
    mid_sway_x = lx * 0.45 + rng.uniform(-0.07, 0.07)
    mid_sway_y = ly * 0.45 + rng.uniform(-0.07, 0.07)
    trunk_ctrl = [
        Vector((0.0, 0.0, STREET_TREE_MIN_Z_LOCAL)),
        Vector((0.0, 0.0, 0.05)),
        Vector((mid_sway_x * 0.5, mid_sway_y * 0.5, fork_z * 0.42)),
        Vector((mid_sway_x, mid_sway_y, fork_z * 0.74)),
        Vector((lx, ly, fork_z)),
    ]
    trunk_pts = _sample_spline(trunk_ctrl, 3)
    trunk_r: list[float] = []
    for p in trunk_pts:
        if p.z <= 0.0:
            t_root = max(0.0, min(1.0, -p.z / abs(STREET_TREE_MIN_Z_LOCAL)))
            trunk_r.append(r_base * (1.16 + 0.24 * t_root))
        elif p.z < 0.55:
            t_fl = p.z / 0.55
            trunk_r.append(r_base * (1.16 - 0.16 * (t_fl ** 0.75)))
        else:
            t_up = max(0.0, min(1.0, (p.z - 0.55) / max(fork_z - 0.55, 0.4)))
            trunk_r.append(r_base + (r_top - r_base) * (t_up ** 0.90))

    bark_faces.extend(
        _add_branch_tube(
            bm, uv_layer, trunk_pts, trunk_r, segs=10, mat_idx=0,
            flute_amp=0.075, flute_freq=5, flute_phase=rng.uniform(0.0, math.tau), flute_fade_len=0.95,
        )
    )

    _spawn_branch_crown(
        bm, uv_layer, rng, bark_faces, trunk_pts, r_top,
        n_primary=n_primary,
        prim_len_range=prim_len,
        prim_elev_deg=prim_elev_deg,
        n_secondary_range=(2, 3),
        sec_len_range=sec_len,
        tufts_per_twig_range=tuft_range,
        tuft_size_range=tuft_size,
        cluster_radius_xy=cluster_xy,
        cluster_radius_z=cluster_z,
        min_leaf_z=min_leaf_z,
        mat_a_prob_base=0.60,
        crown_squash_y=crown_squash_y,
    )
    return _finalize_tree_mesh(name, bm, bark_faces, mats)


def _build_hero_leaning_pruned_tree(
    mats: tuple[bpy.types.Material, bpy.types.Material, bpy.types.Material],
) -> bpy.types.Mesh:
    """对标 pair_045.jpg 右前景：粗壮微斜、上部截干修剪并萌生小枝叶冠的标志性刷白大树。

    局部朝向与世界坐标一致（rotation_z = 0），主干沿 -Y（轻微向路侧）及微 -X 倾斜，
    但全程严守 `y >= -0.82 m`（安装于 `kerb_north_y + 1.35` 后距路缘净空 > 0.53 m，距净空框 > 0.83 m）。
    """
    rng = random.Random(20261245)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.verify()
    bark_faces: list[bmesh.types.BMFace] = []

    trunk_ctrl = [
        Vector((0.0, 0.0, STREET_TREE_MIN_Z_LOCAL)),
        Vector((-0.02, -0.02, 0.02)),
        Vector((-0.06, -0.14, 1.05)),
        Vector((-0.14, -0.34, 2.25)),
        Vector((-0.20, -0.50, 3.45)),
        Vector((-0.24, -0.58, 4.35)),
    ]
    trunk_pts = _sample_spline(trunk_ctrl, 4)
    r_base = 0.27
    trunk_r: list[float] = []
    for p in trunk_pts:
        if p.z <= 0.0:
            t_root = max(0.0, min(1.0, -p.z / abs(STREET_TREE_MIN_Z_LOCAL)))
            trunk_r.append(r_base * (1.18 + 0.22 * t_root))
        elif p.z < 0.65:
            t_fl = p.z / 0.65
            trunk_r.append(r_base * (1.18 - 0.18 * (t_fl ** 0.72)))
        else:
            t_up = max(0.0, min(1.0, (p.z - 0.65) / 3.70))
            trunk_r.append(r_base * (1.0 - 0.30 * (t_up ** 0.88)) + 0.015 * math.sin(t_up * math.pi * 2.5))

    bark_faces.extend(
        _add_branch_tube(
            bm, uv_layer, trunk_pts, trunk_r, segs=12, mat_idx=0,
            flute_amp=0.09, flute_freq=6, flute_phase=0.45, flute_fade_len=1.10,
        )
    )

    # 截干顶端的 2 根苍劲粗钝渐细双叉截桩 + 7 根舒展多方向萌发细枝（正反视角皆自然苍劲）
    top = trunk_pts[-1]
    stubs = [
        ([top - Vector((0.0, 0.0, 0.36)), top + Vector((0.24, 0.13, 0.24)), top + Vector((0.46, 0.26, 0.56)), top + Vector((0.60, 0.35, 0.72))], 0.145, 0.068),
        ([top - Vector((0.0, 0.0, 0.24)), top + Vector((-0.18, 0.08, 0.28)), top + Vector((-0.34, 0.18, 0.62)), top + Vector((-0.46, 0.26, 0.78))], 0.155, 0.072),
    ]
    twig_tips: list[tuple[Vector, Vector]] = []
    for ctrl, r0, r1 in stubs:
        sp = _sample_spline(ctrl, 3)
        rs = [r0 + (r1 - r0) * ((k / max(1, len(sp) - 1)) ** 0.85) for k in range(len(sp))]
        bark_faces.extend(_add_branch_tube(bm, uv_layer, sp, rs, segs=8, mat_idx=0))
        twig_tips.append((sp[-1], (sp[-1] - sp[0]).normalized()))

    # 从双叉截桩向多方向舒展萌生 7 根纤细复壮小枝（长度 1.05..1.48 m，消除背面僵硬“毛球木桩”感）
    sprout_specs = [
        (twig_tips[0][0], Vector((0.58, 0.38, 0.72)), 1.24),
        (twig_tips[0][0], Vector((0.42, -0.22, 0.78)), 1.08),
        (twig_tips[0][0], Vector((0.18, 0.54, 0.78)), 1.30),
        (twig_tips[0][0] - Vector((0.08, 0.04, 0.16)), Vector((0.64, -0.06, 0.68)), 1.16),
        (twig_tips[1][0], Vector((-0.46, 0.42, 0.78)), 1.36),
        (twig_tips[1][0], Vector((-0.56, -0.18, 0.74)), 1.14),
        (twig_tips[1][0] - Vector((-0.05, 0.03, 0.14)), Vector((-0.14, 0.34, 0.90)), 1.48),
    ]
    for s0, d_raw, slen in sprout_specs:
        d = d_raw.normalized()
        s_mid = s0 + d * (slen * 0.55) + Vector((rng.uniform(-0.10, 0.10), rng.uniform(-0.05, 0.10), 0.08))
        s_end = s0 + d * slen + Vector((rng.uniform(-0.12, 0.12), rng.uniform(-0.05, 0.14), 0.05))
        sp = _sample_spline([s0, s_mid, s_end], 2)
        rs = [0.036 + (0.011 - 0.036) * (k / max(1, len(sp) - 1)) for k in range(len(sp))]
        bark_faces.extend(_add_branch_tube(bm, uv_layer, sp, rs, segs=5, mat_idx=0))
        for k in range(44):
            u = rng.random() ** 0.56
            phi = rng.uniform(0.0, math.tau)
            ct = rng.uniform(-0.66, 0.96)
            st = math.sqrt(max(0.0, 1.0 - ct * ct))
            anchor = s_mid.lerp(s_end, rng.uniform(0.12, 1.0)) if k % 3 != 0 else s0.lerp(s_mid, rng.uniform(0.45, 1.0))
            off = Vector((u * 0.68 * st * math.cos(phi), u * 0.60 * st * math.sin(phi) + 0.10, u * 0.46 * ct + 0.06))
            pos = anchor + off
            if pos.z < 4.40:
                pos.z = 4.40 + rng.uniform(0.05, 0.24)
            # 严控向路侧偏移
            if pos.y < -0.92:
                pos.y = -0.92 + rng.uniform(0.0, 0.18)
            sz = rng.uniform(0.14, 0.27)
            rot = Euler((rng.uniform(-0.7, 0.7), rng.uniform(-0.8, 0.8), rng.uniform(0.0, math.tau)), "XYZ").to_matrix()
            mat_idx = 1 if rng.random() < 0.56 else 2
            _add_leaf_tuft(bm, uv_layer, pos, rot, sz * 0.92, sz * 1.18, sz * 0.13, mat_idx, crossed=True)

    return _finalize_tree_mesh("ZE_Proto_Tree_Hero_PrunedLean", bm, bark_faces, mats)


def _build_hillside_tree_proto(
    name: str,
    seed: int,
    fork_z: float,
    r_base: float,
    r_top: float,
    n_primary: int,
    prim_len: tuple[float, float],
    sec_len: tuple[float, float],
    tuft_range: tuple[int, int],
    tuft_size: tuple[float, float],
    cluster_xy: float,
    cluster_z: float,
    min_leaf_z: float,
    mats: tuple[bpy.types.Material, bpy.types.Material, bpy.types.Material],
    crown_squash_y: float = 1.0,
    mat_a_prob: float = 0.36,
) -> bpy.types.Mesh:
    rng = random.Random(seed)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.verify()
    bark_faces: list[bmesh.types.BMFace] = []

    lx = rng.uniform(-0.22, 0.22)
    ly = rng.uniform(-0.22, 0.22)
    trunk_ctrl = [
        Vector((0.0, 0.0, BG_TREE_MIN_Z_LOCAL)),
        Vector((0.0, 0.0, 0.2)),
        Vector((lx * 0.45, ly * 0.45, fork_z * 0.50)),
        Vector((lx, ly, fork_z)),
    ]
    trunk_pts = _sample_spline(trunk_ctrl, 3)
    trunk_r = [
        r_base * 1.28 if p.z < -0.5 else (r_base + (r_top - r_base) * max(0.0, min(1.0, (p.z + 0.5) / (fork_z + 0.5))))
        for p in trunk_pts
    ]
    bark_faces.extend(_add_branch_tube(bm, uv_layer, trunk_pts, trunk_r, segs=8, mat_idx=0))

    _spawn_branch_crown(
        bm, uv_layer, rng, bark_faces, trunk_pts, r_top,
        n_primary=n_primary,
        prim_len_range=prim_len,
        prim_elev_deg=(24.0, 56.0),
        n_secondary_range=(2, 3),
        sec_len_range=sec_len,
        tufts_per_twig_range=tuft_range,
        tuft_size_range=tuft_size,
        cluster_radius_xy=cluster_xy,
        cluster_radius_z=cluster_z,
        min_leaf_z=min_leaf_z,
        mat_a_prob_base=mat_a_prob,
        crown_squash_y=crown_squash_y,
    )
    return _finalize_tree_mesh(name, bm, bark_faces, mats)


def _build_shrub_proto(
    name: str,
    seed: int,
    spread_x: float,
    spread_y: float,
    height: float,
    n_stems: int,
    tufts_per_stem: int,
    mats: tuple[bpy.types.Material, bpy.types.Material, bpy.types.Material],
) -> bpy.types.Mesh:
    """多茎分枝自然垂枝灌木原型（含细木茎 + 交叉叶簇，无球体）。"""
    rng = random.Random(seed)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.verify()
    bark_faces: list[bmesh.types.BMFace] = []

    for i in range(n_stems):
        az = i * (math.tau / n_stems) + rng.uniform(-0.42, 0.42)
        ox = rng.uniform(-0.35, 0.35) * spread_x
        oy = rng.uniform(-0.30, 0.30) * spread_y
        reach = rng.uniform(0.55, 1.0)
        h_tip = height * rng.uniform(0.58, 1.0)
        p0 = Vector((ox, oy, -0.55))
        p1 = Vector((ox + math.cos(az) * spread_x * 0.25 * reach, oy + math.sin(az) * spread_y * 0.25 * reach, h_tip * 0.42))
        p2 = Vector((ox + math.cos(az) * spread_x * 0.58 * reach, oy + math.sin(az) * spread_y * 0.58 * reach, h_tip))
        sp = _sample_spline([p0, p1, p2], 2)
        rs = [0.036, 0.028, 0.020, 0.014, 0.010][:len(sp)]
        if len(rs) < len(sp):
            rs.extend([0.010] * (len(sp) - len(rs)))
        bark_faces.extend(_add_branch_tube(bm, uv_layer, sp, rs, segs=4, mat_idx=0))

        for k in range(tufts_per_stem):
            anchor = p1.lerp(p2, rng.uniform(0.15, 1.0))
            off = Vector((
                rng.uniform(-0.55, 0.55) * spread_x * 0.58,
                rng.uniform(-0.52, 0.52) * spread_y * 0.58,
                rng.uniform(-0.42, 0.44) * height * 0.52,
            ))
            pos = anchor + off
            if pos.z < -0.15:
                pos.z = -0.15 + rng.uniform(0.05, 0.35)
            sz = rng.uniform(0.15, 0.28)
            rot = Euler((rng.uniform(-0.85, 0.85), rng.uniform(-0.85, 0.85), rng.uniform(0.0, math.tau)), "XYZ").to_matrix()
            mat_idx = 1 if rng.random() < 0.62 else 2
            _add_leaf_tuft(bm, uv_layer, pos, rot, sz * 0.95, sz * 1.18, sz * 0.14, mat_idx, crossed=True)

    return _finalize_tree_mesh(name, bm, bark_faces, mats)


def _create_prototypes(mats: dict[str, bpy.types.Material]) -> dict[str, list[bpy.types.Mesh] | bpy.types.Mesh]:
    street_mats = (mats["bark_whitewashed"], mats["foliage_broadleaf_a"], mats["foliage_broadleaf_b"])
    bg_mats = (mats["bark_natural"], mats["foliage_broadleaf_a"], mats["foliage_broadleaf_b"])
    shrub_mats = (mats["bark_natural"], mats["foliage_hedge"], mats["foliage_broadleaf_b"])

    # 5 种刷白行道树原型（树高 ~8.2..11.2 m，细碎 0.14..0.28 m 5 小叶叉簇，最低叶簇局部 >= 4.26 m）
    street_protos = [
        _build_street_tree_proto(
            "ZE_Proto_Street_A_TallShade", 101,
            fork_z=3.25, r_base=0.205, r_top=0.128, lean_xy=(0.12, -0.08),
            n_primary=5, prim_len=(2.8, 3.8), sec_len=(1.55, 2.25),
            prim_elev_deg=(36.0, 56.0), tuft_range=(36, 46), tuft_size=(0.16, 0.28),
            cluster_xy=1.22, cluster_z=0.84, min_leaf_z=4.30, mats=street_mats,
        ),
        _build_street_tree_proto(
            "ZE_Proto_Street_B_Spread", 102,
            fork_z=2.98, r_base=0.215, r_top=0.130, lean_xy=(-0.14, 0.10),
            n_primary=5, prim_len=(2.7, 3.7), sec_len=(1.45, 2.15),
            prim_elev_deg=(32.0, 50.0), tuft_range=(36, 46), tuft_size=(0.15, 0.27),
            cluster_xy=1.26, cluster_z=0.78, min_leaf_z=4.26, mats=street_mats,
        ),
        _build_street_tree_proto(
            "ZE_Proto_Street_C_Slender", 103,
            fork_z=3.35, r_base=0.175, r_top=0.110, lean_xy=(0.08, 0.12),
            n_primary=4, prim_len=(2.2, 2.9), sec_len=(1.25, 1.85),
            prim_elev_deg=(40.0, 60.0), tuft_range=(34, 44), tuft_size=(0.14, 0.25),
            cluster_xy=1.02, cluster_z=0.84, min_leaf_z=4.36, mats=street_mats,
        ),
        _build_street_tree_proto(
            "ZE_Proto_Street_D_Mature", 104,
            fork_z=3.15, r_base=0.228, r_top=0.140, lean_xy=(-0.09, -0.11),
            n_primary=5, prim_len=(2.9, 3.9), sec_len=(1.55, 2.25),
            prim_elev_deg=(38.0, 58.0), tuft_range=(38, 48), tuft_size=(0.16, 0.28),
            cluster_xy=1.26, cluster_z=0.88, min_leaf_z=4.32, mats=street_mats,
        ),
        _build_street_tree_proto(
            "ZE_Proto_Street_E_Compact", 105,
            fork_z=3.35, r_base=0.180, r_top=0.112, lean_xy=(0.04, 0.10),
            n_primary=4, prim_len=(1.9, 2.45), sec_len=(1.05, 1.45),
            prim_elev_deg=(46.0, 66.0), tuft_range=(32, 42), tuft_size=(0.14, 0.24),
            cluster_xy=0.78, cluster_z=0.80, min_leaf_z=4.42, mats=street_mats, crown_squash_y=0.45,
        ),
    ]

    hero_proto = _build_hero_leaning_pruned_tree(street_mats)

    # 3 种山坡/背景常绿乔木原型（未刷白深褐树皮 + 柔和灰绿细叶密冠 0.22..0.42 m）
    hill_protos = [
        _build_hillside_tree_proto(
            "ZE_Proto_Hill_A_TallDense", 201,
            fork_z=3.20, r_base=0.25, r_top=0.145, n_primary=5,
            prim_len=(2.9, 3.9), sec_len=(1.55, 2.25), tuft_range=(24, 32), tuft_size=(0.24, 0.42),
            cluster_xy=1.48, cluster_z=1.06, min_leaf_z=2.55, mats=bg_mats, mat_a_prob=0.42,
        ),
        _build_hillside_tree_proto(
            "ZE_Proto_Hill_B_WideCanopy", 202,
            fork_z=2.85, r_base=0.26, r_top=0.150, n_primary=5,
            prim_len=(2.7, 3.6), sec_len=(1.5, 2.15), tuft_range=(24, 34), tuft_size=(0.24, 0.40),
            cluster_xy=1.44, cluster_z=0.98, min_leaf_z=2.25, mats=bg_mats, mat_a_prob=0.36,
        ),
        _build_hillside_tree_proto(
            "ZE_Proto_Hill_C_ScreenNarrow", 203,
            fork_z=2.65, r_base=0.21, r_top=0.125, n_primary=4,
            prim_len=(2.1, 2.9), sec_len=(1.2, 1.8), tuft_range=(22, 30), tuft_size=(0.22, 0.38),
            cluster_xy=1.22, cluster_z=1.05, min_leaf_z=1.95, mats=bg_mats,
            crown_squash_y=0.60, mat_a_prob=0.44,
        ),
    ]

    # 2 种自然垂枝灌木丛原型（细碎小叶，高密饱满）
    shrub_protos = [
        _build_shrub_proto(
            "ZE_Proto_Shrub_A_Spill", 301,
            spread_x=2.40, spread_y=1.80, height=1.85,
            n_stems=8, tufts_per_stem=26, mats=shrub_mats,
        ),
        _build_shrub_proto(
            "ZE_Proto_Shrub_B_TallBush", 302,
            spread_x=2.05, spread_y=1.65, height=2.55,
            n_stems=9, tufts_per_stem=28, mats=shrub_mats,
        ),
    ]

    return {
        "street": street_protos,
        "hero": hero_proto,
        "hill": hill_protos,
        "shrub": shrub_protos,
    }


# ---------------------------------------------------------------------------
# 3. 实例化放置辅助与四区点位真源
# ---------------------------------------------------------------------------

def _spawn_instance(
    col: bpy.types.Collection,
    name: str,
    mesh: bpy.types.Mesh,
    loc: tuple[float, float, float],
    yaw: float = 0.0,
    scale: tuple[float, float, float] = (1.0, 1.0, 1.0),
    tilt_xy: tuple[float, float] = (0.0, 0.0),
) -> bpy.types.Object:
    ob = bpy.data.objects.new(name, mesh)
    ob.location = loc
    ob.rotation_euler = (tilt_xy[0], tilt_xy[1], yaw)
    ob.scale = scale
    col.objects.link(ob)
    return ob


def _is_clear_of_obstacles(x: float, side: str) -> bool:
    """检查行道树 X 是否避开同侧路灯（>=2.5m）、交安牌（>=2.0m）、支路口、台阶与龙门架。"""
    for lamp in C.STREET_LAMPS:
        if lamp["side"] == side and abs(x - float(lamp["x"])) < 2.5:
            return False
    for sgn in C.SIGNS:
        if sgn["side"] == side and abs(x - float(sgn["x"])) < 2.0:
            return False
    if side == "south":
        if C.SOUTH_SIDE_ROAD_X[0] - 0.8 <= x <= C.SOUTH_SIDE_ROAD_X[1] + 0.8:
            return False
        if C.STAIRS_X_RANGE[0] - 0.8 <= x <= C.STAIRS_X_RANGE[1] + 0.8:
            return False
    else:
        if C.NORTH_SIDE_ROAD_X[0] - 0.8 <= x <= C.NORTH_SIDE_ROAD_X[1] + 0.8:
            return False
        if C.EASTPOOL_ALLEY_X[0] - 0.8 <= x <= C.EASTPOOL_ALLEY_X[1] + 0.8:
            return False
        if 584.0 <= x <= 593.0:
            return False
    return True


def _sidewalk_z(x: float, side: str) -> float:
    ky = C.kerb_south_y(x) if side == "south" else C.kerb_north_y(x)
    return C.road_z(x, ky) + C.KERB_HEIGHT


# 南侧（左侧）20 棵刷白行道树（X=563.5..773.0，间距 ~7.3–9.0m，避开路灯/标志/支路/台阶）
_SOUTH_STREET_XS: tuple[float, ...] = (
    563.5, 576.0, 584.5, 602.3, 610.5,
    627.5, 634.8, 643.0, 651.5, 660.0,
    670.5, 679.0, 687.5, 698.0, 706.5,
    715.5, 728.5, 737.0, 745.5, 756.0,
    764.5, 773.0,
)

# 北侧（右侧）18 棵常规刷白行道树 + 1 棵 X=579.5 标志性微斜修剪大树 = 19 棵（全线共 41 棵）
_HERO_NORTH_X = 579.5
_NORTH_STREET_XS: tuple[float, ...] = (
    564.5, 571.6,
    597.5, 611.6, 620.0, 627.8, 635.0,
    642.5, 650.5, 659.0,
    689.2, 695.0, 702.5, 711.5, 719.8, 732.8,
    750.2, 768.8, 776.2,
)


def build_foliage(
    col: bpy.types.Collection,
    mats: dict[str, bpy.types.Material],
) -> list[bpy.types.Object]:
    """构建紫荆桥东引道全段林荫系统并挂入目标集合，返回新建对象列表。"""
    rng = random.Random(SEED)
    protos = _create_prototypes(mats)
    street_protos: list[bpy.types.Mesh] = protos["street"]  # type: ignore[assignment]
    hero_proto: bpy.types.Mesh = protos["hero"]  # type: ignore[assignment]
    hill_protos: list[bpy.types.Mesh] = protos["hill"]  # type: ignore[assignment]
    shrub_protos: list[bpy.types.Mesh] = protos["shrub"]  # type: ignore[assignment]

    objs: list[bpy.types.Object] = []

    # -----------------------------------------------------------------------
    # 1. 南侧（左侧）刷白行道树（X=563.5..773.0）
    # -----------------------------------------------------------------------
    for idx, tx in enumerate(_SOUTH_STREET_XS):
        if not _is_clear_of_obstacles(tx, "south"):
            continue
        ty = C.kerb_south_y(tx) - 1.55 + rng.uniform(-0.08, 0.08)
        tz = _sidewalk_z(tx, "south")
        # 东实段（X>=655）偏向高大饱满林荫遮蔽东实 1–3 层外墙
        if tx >= 655.0:
            mesh = street_protos[rng.choice((0, 1, 3))]
            sxy = rng.uniform(0.96, 1.12)
            sz = rng.uniform(0.98, 1.10)
        else:
            mesh = street_protos[rng.choice((0, 1, 2, 3))]
            sxy = rng.uniform(0.90, 1.06)
            sz = rng.uniform(0.94, 1.08)
        ob = _spawn_instance(
            col,
            f"ZE_StreetTree_S_{idx:02d}_{int(round(tx))}",
            mesh,
            (tx, ty, tz),
            yaw=rng.uniform(0.0, math.tau),
            scale=(sxy, sxy, sz),
        )
        objs.append(ob)

    # -----------------------------------------------------------------------
    # 2. 北侧（右侧）标志性微斜修剪大树（pair_045.jpg 右前景 X=582.5）
    # -----------------------------------------------------------------------
    hero_y = C.kerb_north_y(_HERO_NORTH_X) + 1.35
    hero_z = _sidewalk_z(_HERO_NORTH_X, "north")
    objs.append(
        _spawn_instance(
            col,
            "ZE_StreetTree_N_Hero_PrunedLean_580",
            hero_proto,
            (_HERO_NORTH_X, hero_y, hero_z),
            yaw=0.0,
            scale=(1.02, 1.02, 1.04),
        )
    )

    # -----------------------------------------------------------------------
    # 3. 北侧（右侧）常规刷白行道树（X=564.5..776.2）
    # -----------------------------------------------------------------------
    for idx, tx in enumerate(_NORTH_STREET_XS):
        if not _is_clear_of_obstacles(tx, "north"):
            continue
        ty = C.kerb_north_y(tx) + 1.35 + rng.uniform(-0.05, 0.05)
        if 682.0 <= tx <= 736.5:
            ty = min(ty, -471.95)  # 严守防侵入 eastpool 围网
        tz = _sidewalk_z(tx, "north")

        # 龙门架东侧视线走廊与泳池紧贴段采用紧凑偏北树冠，严保 30 牌与绿屏无遮挡
        if 593.0 <= tx <= 606.5:
            mesh = street_protos[4]  # ZE_Proto_Street_E_Compact
            sxy = rng.uniform(0.72, 0.80)
            sz = rng.uniform(0.96, 1.04)
            yaw = rng.choice((0.0, math.pi)) + rng.uniform(-0.10, 0.10)
            ty = max(ty, -472.75)
        elif 682.0 <= tx <= 736.5:
            mesh = street_protos[rng.choice((2, 4))]
            sxy = rng.uniform(0.88, 1.02)
            sz = rng.uniform(0.95, 1.08)
            yaw = rng.uniform(0.0, math.tau)
        else:
            mesh = street_protos[rng.choice((0, 1, 2, 3))]
            sxy = rng.uniform(0.88, 1.04)
            sz = rng.uniform(0.94, 1.08)
            yaw = rng.uniform(0.0, math.tau)

        ob = _spawn_instance(
            col,
            f"ZE_StreetTree_N_{idx:02d}_{int(round(tx))}",
            mesh,
            (tx, ty, tz),
            yaw=yaw,
            scale=(sxy, sxy, sz),
        )
        objs.append(ob)

    # -----------------------------------------------------------------------
    # 4. 南侧（左侧）山坡密林（X=556..620.5，冠幅严控不侵入东实建筑 X>=625.35）
    # -----------------------------------------------------------------------
    hill_rows = (
        # (x_start, x_end, step, dist_min, dist_max, scale_xy, scale_z, skip_stairs)
        (556.5, 613.5, 6.2, 4.1, 5.4, (0.92, 1.12), (0.92, 1.12), True),
        (556.0, 619.5, 6.6, 8.0, 10.6, (1.02, 1.22), (1.02, 1.22), False),
        (556.0, 619.5, 7.2, 13.0, 16.8, (1.08, 1.28), (1.08, 1.32), False),
    )
    h_idx = 0
    for row_i, (x0, x1, step, d_min, d_max, sxy_rng, sz_rng, skip_stairs) in enumerate(hill_rows):
        x = x0 + (0.45 * step if row_i == 1 else (0.20 * step if row_i == 2 else 0.0))
        while x <= x1:
            jx = x + rng.uniform(-1.05, 1.05)
            jx = max(556.0, min(620.5, jx))
            if skip_stairs and C.STAIRS_X_RANGE[0] - 1.2 <= jx <= C.STAIRS_X_RANGE[1] + 1.2:
                x += step
                continue
            if row_i == 0 and C.SOUTH_SIDE_ROAD_X[0] - 1.2 <= jx <= C.SOUTH_SIDE_ROAD_X[1] + 1.2:
                x += step
                continue
            dist = rng.uniform(d_min, d_max)
            ty = C.kerb_south_y(jx) - dist
            tz = C.south_ground_z(jx, dist) - 0.50
            mesh = hill_protos[rng.choice((0, 1))]
            sxy = rng.uniform(*sxy_rng)
            sz = rng.uniform(*sz_rng)
            objs.append(
                _spawn_instance(
                    col,
                    f"ZE_HillTree_S_{row_i}_{h_idx:02d}_{int(round(jx))}",
                    mesh,
                    (jx, ty, tz),
                    yaw=rng.uniform(0.0, math.tau),
                    scale=(sxy, sxy, sz),
                    tilt_xy=(rng.uniform(-0.04, 0.04), rng.uniform(-0.04, 0.04)),
                )
            )
            h_idx += 1
            x += step

    # 桥头南坡西北角补密 4 棵高大 Hill_A_TallDense，尽可能遮挡桥西远楼左下缘（本体属桥西域）
    for extra_i, (ex, edist, sxy, sz) in enumerate((
        (556.5, 4.4, 1.30, 1.38),
        (558.2, 6.6, 1.34, 1.44),
        (560.4, 5.2, 1.28, 1.34),
        (559.6, 3.6, 1.24, 1.30),
    )):
        objs.append(
            _spawn_instance(
                col,
                f"ZE_HillTree_S_Screen_{extra_i}",
                hill_protos[0],
                (ex, C.kerb_south_y(ex) - edist, C.south_ground_z(ex, edist) - 0.50),
                yaw=rng.uniform(0.0, math.tau),
                scale=(sxy, sxy, sz),
            )
        )

    # -----------------------------------------------------------------------
    # 5. 南侧（左侧）挡墙顶外沿及东实段低花坛连续灌木带（X=557..782，东实段严守 Y > -492.5）
    # -----------------------------------------------------------------------
    s_idx = 0
    sx = 557.2
    while sx <= 782.0:
        jx = sx + rng.uniform(-0.38, 0.38)
        if jx > 782.0:
            break
        if (C.STAIRS_X_RANGE[0] - 0.7 <= jx <= C.STAIRS_X_RANGE[1] + 0.7) or (
            C.SOUTH_SIDE_ROAD_X[0] - 0.5 <= jx <= C.SOUTH_SIDE_ROAD_X[1] + 0.5
        ):
            sx += 3.0
            continue
        is_eastlab_planter = jx >= 728.0
        if is_eastlab_planter:
            dist = rng.uniform(2.65, 4.55)
            ty = max(C.kerb_south_y(jx) - dist, -491.20)
            tz = _sidewalk_z(jx, "south") + (0.36 if dist <= 3.7 else 0.44)
            mesh = shrub_protos[0]
            sxy = rng.uniform(0.86, 1.12)
            # Shrub_A 高度 1.85 m -> 0.85..1.75 m 连续低灌木带
            sz = rng.uniform(0.48, 0.92)
            step_x = rng.uniform(2.15, 2.75)
        else:
            dist = rng.uniform(3.05, 3.85) if jx >= 624.5 else rng.uniform(2.95, 4.15)
            ty = C.kerb_south_y(jx) - dist
            tz = C.south_wall_top_z(jx) - 0.25
            mesh = shrub_protos[rng.choice((0, 1))]
            sxy = rng.uniform(0.88, 1.22)
            sz = rng.uniform(0.85, 1.25)
            if jx >= 624.5:
                sxy = min(sxy, 1.02)
                ty = max(ty, -491.35)
            step_x = rng.uniform(2.85, 3.65)
        objs.append(
            _spawn_instance(
                col,
                f"ZE_HillShrub_S_Crest_{s_idx:02d}_{int(round(jx))}",
                mesh,
                (jx, ty, tz),
                yaw=rng.uniform(0.0, math.tau),
                scale=(sxy, sxy * (0.64 if is_eastlab_planter else 0.85), sz),
            )
        )
        s_idx += 1
        sx += step_x

    # 桥前南山坡中段林下灌木层（遮挡裸草斜坡）
    ux = 558.5
    u_idx = 0
    while ux <= 613.5:
        jx = ux + rng.uniform(-0.9, 0.9)
        dist = rng.uniform(5.8, 10.2)
        ty = C.kerb_south_y(jx) - dist
        tz = C.south_ground_z(jx, dist) - 0.35
        mesh = shrub_protos[rng.choice((0, 1))]
        sxy = rng.uniform(1.05, 1.42)
        sz = rng.uniform(1.00, 1.45)
        objs.append(
            _spawn_instance(
                col,
                f"ZE_HillShrub_S_Mid_{u_idx:02d}_{int(round(jx))}",
                mesh,
                (jx, ty, tz),
                yaw=rng.uniform(0.0, math.tau),
                scale=(sxy, sxy, sz),
            )
        )
        u_idx += 1
        ux += rng.uniform(4.4, 5.8)

    # -----------------------------------------------------------------------
    # 6. 北侧（右侧）护栏与红砖围墙内侧背景树阵（X=558..685，严守不侵入篮球场 Y>-467.0）
    # -----------------------------------------------------------------------
    nb_idx = 0
    bx = 558.8
    while bx <= 684.8:
        jx = bx + rng.uniform(-0.65, 0.65)
        if C.NORTH_SIDE_ROAD_X[0] - 0.8 <= jx <= C.NORTH_SIDE_ROAD_X[1] + 0.8:
            bx += 5.4
            continue
        is_brick_seg = jx >= 613.5
        ty = rng.uniform(-471.05, -470.05) if not is_brick_seg else rng.uniform(-471.10, -469.75)
        dist = max(1.0, ty - C.kerb_north_y(jx))
        tz = C.north_terrace_top_z(jx) if is_brick_seg else (C.north_ground_z(jx, dist) - 0.45)
        mesh = hill_protos[2]  # ScreenNarrow（Y 向收窄防侵入篮球场）
        sxy = rng.uniform(0.84, 1.04)
        sz = rng.uniform(0.95, 1.15) if is_brick_seg else rng.uniform(0.96, 1.18)
        # yaw 锁近 0/pi，保证冠幅收窄方向与 Y 轴一致
        yaw = rng.choice((0.0, math.pi)) + rng.uniform(-0.20, 0.20)
        objs.append(
            _spawn_instance(
                col,
                f"ZE_BgTree_N_{nb_idx:02d}_{int(round(jx))}",
                mesh,
                (jx, ty, tz),
                yaw=yaw,
                scale=(sxy, 0.72 * sxy, sz),
            )
        )
        nb_idx += 1
        bx += rng.uniform(5.2, 6.4)

    # 桥前深绿护栏后与红砖墙后低矮绿篱带（遮挡青红篮球场裸地面）
    nh_idx = 0
    hx = 558.5
    while hx <= 684.5:
        jx = hx + rng.uniform(-0.45, 0.45)
        if C.NORTH_SIDE_ROAD_X[0] - 0.6 <= jx <= C.NORTH_SIDE_ROAD_X[1] + 0.6:
            hx += 3.6
            continue
        is_brick_seg = jx >= 613.5
        ty = rng.uniform(-471.35, -470.55) if not is_brick_seg else rng.uniform(-471.25, -470.35)
        dist = max(1.0, ty - C.kerb_north_y(jx))
        # 桥前护栏外地坪较低，适当抬高采用 TallBush；红砖墙后加密 +35% 并抬高 sz=1.15..1.55
        tz = C.north_terrace_top_z(jx) - 0.15 if is_brick_seg else (C.north_ground_z(jx, dist) + 0.25)
        mesh = shrub_protos[1 if not is_brick_seg else rng.choice((0, 1))]
        sxy = rng.uniform(0.95, 1.25)
        sz = rng.uniform(1.15, 1.55) if is_brick_seg else rng.uniform(1.18, 1.52)
        objs.append(
            _spawn_instance(
                col,
                f"ZE_BgShrub_N_{nh_idx:02d}_{int(round(jx))}",
                mesh,
                (jx, ty, tz),
                yaw=rng.choice((0.0, math.pi)) + rng.uniform(-0.22, 0.22),
                scale=(sxy, 0.72 * sxy, sz),
            )
        )
        nh_idx += 1
        hx += rng.uniform(2.25, 2.95) if is_brick_seg else rng.uniform(2.55, 3.25)

    return objs
