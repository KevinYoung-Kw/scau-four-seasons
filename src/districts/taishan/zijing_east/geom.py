# SPDX-License-Identifier: GPL-3.0-only
"""泰山 · 紫荆桥东引道沿街精修通用 BMesh 几何构造库（纯 Blender API，零外部依赖）。

所有尺寸单位为米（+X 东，+Y 北，+Z 上）。
每个 MeshBuilder 生成单一材质可编辑 Blender 对象，自带真实世界米制 UV、
闭合外法线与退化面清理，兼容 Blender 5.2 LTS（不使用已弃用的 use_auto_smooth）。
"""
from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Callable, Sequence

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

HERE = Path(__file__).resolve().parent
_GLYPHS_PATH = HERE / "glyphs.json"
_GLYPHS_CACHE: dict[str, dict] | None = None

NumberOrFn = float | Callable[[float], float]
ZFn = float | Callable[..., float]


def _load_glyphs() -> dict[str, dict]:
    global _GLYPHS_CACHE
    if _GLYPHS_CACHE is None:
        data = json.loads(_GLYPHS_PATH.read_text(encoding="utf-8"))
        _GLYPHS_CACHE = data["chars"]
    return _GLYPHS_CACHE


def _eval_1(fn_or_val: NumberOrFn, x: float) -> float:
    return float(fn_or_val(x)) if callable(fn_or_val) else float(fn_or_val)


def _eval_z(fn_or_val: ZFn, x: float, y: float) -> float:
    if not callable(fn_or_val):
        return float(fn_or_val)
    try:
        return float(fn_or_val(x, y))
    except TypeError:
        return float(fn_or_val(x))


def _box_project_uv(faces: Sequence[bmesh.types.BMFace], uv_layer, uv_scale: float) -> None:
    """对新建面做世界米制三轴投影 UV，避免任何贴图拉伸。"""
    for f in faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in f.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                loop[uv_layer].uv = (co.x * uv_scale, co.y * uv_scale)
            elif ax >= ay:
                loop[uv_layer].uv = (co.y * uv_scale, co.z * uv_scale)
            else:
                loop[uv_layer].uv = (co.x * uv_scale, co.z * uv_scale)


def _ensure_ccw_2d(pts: Sequence[tuple[float, float]]) -> list[tuple[float, float]]:
    area2 = 0.0
    n = len(pts)
    for i in range(n):
        x0, y0 = pts[i]
        x1, y1 = pts[(i + 1) % n]
        area2 += x0 * y1 - x1 * y0
    return list(pts) if area2 >= 0.0 else list(reversed(pts))


def _arc_lengths(xs: Sequence[float], ys: Sequence[float]) -> list[float]:
    s = [0.0]
    for i in range(1, len(xs)):
        s.append(s[-1] + math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]))
    return s


def _normals_2d(xs: Sequence[float], ys: Sequence[float]) -> list[tuple[float, float]]:
    """计算 2D 折线各站点的左侧单位法向量（朝 +Y 方向）。"""
    n = len(xs)
    out: list[tuple[float, float]] = []
    for i in range(n):
        if i == 0:
            dx, dy = xs[1] - xs[0], ys[1] - ys[0]
        elif i == n - 1:
            dx, dy = xs[-1] - xs[-2], ys[-1] - ys[-2]
        else:
            dx, dy = xs[i + 1] - xs[i - 1], ys[i + 1] - ys[i - 1]
        length = math.hypot(dx, dy)
        if length < 1e-8:
            out.append((0.0, 1.0))
        else:
            nx, ny = -dy / length, dx / length
            # Ensure consistently oriented to the left of +X when x increases
            out.append((nx, ny))
    return out


class MeshBuilder:
    """单一对象、单一材质的 BMesh 几何累加器。"""

    def __init__(self, name: str, mat: bpy.types.Material | None = None):
        self.name = name
        self.mat = mat
        self.bm = bmesh.new()
        self.uv_layer = self.bm.loops.layers.uv.verify()
        self._closed_faces: list[bmesh.types.BMFace] = []
        self._open_up_faces: list[bmesh.types.BMFace] = []
        self._directed_faces: list[tuple[bmesh.types.BMFace, Vector]] = []

    def _safe_face(
        self,
        verts: Sequence[bmesh.types.BMVert],
        bucket: list | None = None,
        desired_normal: Vector | None = None,
    ) -> bmesh.types.BMFace | None:
        if len(verts) < 3 or len(set(verts)) < 3:
            return None
        try:
            f = self.bm.faces.new(verts)
        except ValueError:
            return None
        if f.calc_area() < 1e-9:
            self.bm.faces.remove(f)
            return None
        f.normal_update()
        if desired_normal is not None:
            if f.normal.dot(desired_normal) < 0.0:
                f.normal_flip()
            self._directed_faces.append((f, desired_normal))
        elif bucket is not None:
            bucket.append(f)
        return f

    def add_box(
        self,
        center: Sequence[float],
        size: Sequence[float],
        yaw: float = 0.0,
        pitch: float = 0.0,
        roll: float = 0.0,
        uv_scale: float = 1.0,
    ) -> None:
        """添加闭合长方体：center=(x,y,z), size=(sx,sy,sz)，欧拉角顺序 XYZ（弧度）。"""
        sx, sy, sz = float(size[0]), float(size[1]), float(size[2])
        if sx <= 1e-6 or sy <= 1e-6 or sz <= 1e-6:
            return
        rot = Euler((float(roll), float(pitch), float(yaw)), "XYZ").to_matrix().to_4x4()
        mat = Matrix.Translation(Vector(center)) @ rot @ Matrix.Diagonal((sx, sy, sz, 1.0))
        ret = bmesh.ops.create_cube(self.bm, size=1.0, matrix=mat)
        new_verts = set(ret["verts"])
        faces = [f for f in self.bm.faces if all(v in new_verts for v in f.verts)]
        for f in faces:
            f.normal_update()
        _box_project_uv(faces, self.uv_layer, uv_scale)
        self._closed_faces.extend(faces)

    def add_prism(
        self,
        profile_2d: Sequence[tuple[float, float]],
        path_pts: Sequence[Sequence[float]],
        cap_ends: bool = True,
        uv_scale: float = 1.0,
    ) -> None:
        """沿 3D 折线路径挤出任意 2D 断面（u=横向右/左轴，v=竖直上轴）。"""
        if len(profile_2d) < 3 or len(path_pts) < 2:
            return
        prof = _ensure_ccw_2d([(float(u), float(v)) for u, v in profile_2d])
        vecs = [Vector(p) for p in path_pts]
        # 过滤相邻重合点
        clean = [vecs[0]]
        for p in vecs[1:]:
            if (p - clean[-1]).length > 1e-5:
                clean.append(p)
        if len(clean) < 2:
            return

        n_pts = len(clean)
        n_prof = len(prof)
        # 断面周长 U 坐标
        p_perim = [0.0]
        for k in range(1, n_prof + 1):
            a = prof[k - 1]
            b = prof[k % n_prof]
            p_perim.append(p_perim[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))

        rings: list[list[bmesh.types.BMVert]] = []
        s_along = [0.0]
        prev_u: Vector | None = None
        for i in range(n_pts):
            if i > 0:
                s_along.append(s_along[-1] + (clean[i] - clean[i - 1]).length)
            if i == 0:
                tang = (clean[1] - clean[0]).normalized()
            elif i == n_pts - 1:
                tang = (clean[-1] - clean[-2]).normalized()
            else:
                t_sum = (clean[i] - clean[i - 1]).normalized() + (clean[i + 1] - clean[i]).normalized()
                tang = t_sum.normalized() if t_sum.length > 1e-6 else (clean[i + 1] - clean[i]).normalized()

            if prev_u is None:
                up_ref = Vector((0.0, 0.0, 1.0)) if abs(tang.z) < 0.92 else Vector((0.0, 1.0, 0.0))
                ax_u = tang.cross(up_ref).normalized()
            else:
                ax_u = prev_u - tang * prev_u.dot(tang)
                if ax_u.length < 1e-6:
                    up_ref = Vector((0.0, 0.0, 1.0)) if abs(tang.z) < 0.92 else Vector((0.0, 1.0, 0.0))
                    ax_u = tang.cross(up_ref).normalized()
                else:
                    ax_u.normalize()
            ax_v = ax_u.cross(tang).normalized()
            if prev_u is None and ax_v.z < 0.0 and abs(tang.z) < 0.92:
                ax_u = -ax_u
                ax_v = -ax_v
            prev_u = ax_u

            ring = [
                self.bm.verts.new(clean[i] + ax_u * u + ax_v * v)
                for u, v in prof
            ]
            rings.append(ring)

        created_faces: list[bmesh.types.BMFace] = []
        for i in range(n_pts - 1):
            r0, r1 = rings[i], rings[i + 1]
            s0, s1 = s_along[i] * uv_scale, s_along[i + 1] * uv_scale
            for k in range(n_prof):
                kn = (k + 1) % n_prof
                f = self._safe_face((r0[k], r0[kn], r1[kn], r1[k]), created_faces)
                if f is not None:
                    v0, v1 = p_perim[k] * uv_scale, p_perim[k + 1] * uv_scale
                    f.loops[0][self.uv_layer].uv = (s0, v0)
                    f.loops[1][self.uv_layer].uv = (s0, v1)
                    f.loops[2][self.uv_layer].uv = (s1, v1)
                    f.loops[3][self.uv_layer].uv = (s1, v0)

        if cap_ends:
            f_start = self._safe_face(list(reversed(rings[0])), created_faces)
            if f_start is not None:
                for loop, (u, v) in zip(f_start.loops, reversed(prof)):
                    loop[self.uv_layer].uv = (u * uv_scale, v * uv_scale)
            f_end = self._safe_face(rings[-1], created_faces)
            if f_end is not None:
                for loop, (u, v) in zip(f_end.loops, prof):
                    loop[self.uv_layer].uv = (u * uv_scale, v * uv_scale)

        if created_faces:
            bmesh.ops.recalc_face_normals(self.bm, faces=created_faces)
            self._closed_faces.extend(created_faces)

    def add_sloped_wall(
        self,
        xs: Sequence[float],
        y_fn: NumberOrFn,
        thickness: float,
        z_bot_fn: NumberOrFn,
        z_top_fn: NumberOrFn,
        embed: float = 0.45,
        uv_scale: float = 1.0,
    ) -> None:
        """沿 xs 生成贴合坡地的实心挡墙/围墙/缘石，y_fn 为墙体中心线 Y，带米制立面 UV。"""
        if len(xs) < 2 or thickness <= 1e-5:
            return
        xs_f = [float(x) for x in xs]
        ys_f = [_eval_1(y_fn, x) for x in xs_f]
        s_len = _arc_lengths(xs_f, ys_f)
        norms = _normals_2d(xs_f, ys_f)
        ht = 0.5 * float(thickness)

        # Build station quads (south_bot, north_bot, north_top, south_top)
        rings = []
        valid_s = []
        for x, y, s, (nx, ny) in zip(xs_f, ys_f, s_len, norms):
            zb = _eval_1(z_bot_fn, x) - float(embed)
            zt = _eval_1(z_top_fn, x)
            if zt <= zb + 0.01:
                zt = zb + 0.01
            p0 = Vector((x - nx * ht, y - ny * ht, zb))  # right/south bottom
            p1 = Vector((x + nx * ht, y + ny * ht, zb))  # left/north bottom
            p2 = Vector((x + nx * ht, y + ny * ht, zt))  # left/north top
            p3 = Vector((x - nx * ht, y - ny * ht, zt))  # right/south top
            rings.append([self.bm.verts.new(p) for p in (p0, p1, p2, p3)])
            valid_s.append((s, zb, zt))

        created: list[bmesh.types.BMFace] = []
        for i in range(len(rings) - 1):
            a0, a1, a2, a3 = rings[i]
            b0, b1, b2, b3 = rings[i + 1]
            sa, zba, zta = valid_s[i]
            sb, zbb, ztb = valid_s[i + 1]
            us0, us1 = sa * uv_scale, sb * uv_scale
            t_uv = float(thickness) * uv_scale

            # South face (a0, b0, b3, a3)
            f = self._safe_face((a0, b0, b3, a3), created)
            if f:
                for loop, uv in zip(f.loops, ((us0, zba * uv_scale), (us1, zbb * uv_scale), (us1, ztb * uv_scale), (us0, zta * uv_scale))):
                    loop[self.uv_layer].uv = uv
            # North face (b1, a1, a2, b2)
            f = self._safe_face((b1, a1, a2, b2), created)
            if f:
                for loop, uv in zip(f.loops, ((us1, zbb * uv_scale), (us0, zba * uv_scale), (us0, zta * uv_scale), (us1, ztb * uv_scale))):
                    loop[self.uv_layer].uv = uv
            # Top face (a3, b3, b2, a2)
            f = self._safe_face((a3, b3, b2, a2), created)
            if f:
                for loop, uv in zip(f.loops, ((us0, 0.0), (us1, 0.0), (us1, t_uv), (us0, t_uv))):
                    loop[self.uv_layer].uv = uv
            # Bottom face (b0, a0, a1, b1)
            f = self._safe_face((b0, a0, a1, b1), created)
            if f:
                for loop, uv in zip(f.loops, ((us1, 0.0), (us0, 0.0), (us0, t_uv), (us1, t_uv))):
                    loop[self.uv_layer].uv = uv

        # End caps
        t_uv = float(thickness) * uv_scale
        a0, a1, a2, a3 = rings[0]
        _, zba, zta = valid_s[0]
        f = self._safe_face((a1, a0, a3, a2), created)
        if f:
            for loop, uv in zip(f.loops, ((t_uv, zba * uv_scale), (0.0, zba * uv_scale), (0.0, zta * uv_scale), (t_uv, zta * uv_scale))):
                loop[self.uv_layer].uv = uv

        b0, b1, b2, b3 = rings[-1]
        _, zbb, ztb = valid_s[-1]
        f = self._safe_face((b0, b1, b2, b3), created)
        if f:
            for loop, uv in zip(f.loops, ((0.0, zbb * uv_scale), (t_uv, zbb * uv_scale), (t_uv, ztb * uv_scale), (0.0, ztb * uv_scale))):
                loop[self.uv_layer].uv = uv

        if created:
            bmesh.ops.recalc_face_normals(self.bm, faces=created)
            self._closed_faces.extend(created)

    def add_ribbon(
        self,
        xs: Sequence[float],
        y0_fn: NumberOrFn,
        y1_fn: NumberOrFn,
        z_fn: ZFn,
        dz: float = 0.0,
        thickness: float = 0.0,
        uv_scale: float = 1.0,
        y_segs: int = 1,
    ) -> None:
        """生成贴合道路坡面的带状构件（人行道/盲道/标线）。thickness>0 为闭合厚板，否则为朝上单面。

        y_segs>1 时在每个 x 站点沿 Y 等分插值并逐点采样 z_fn(x, y)，确保跨路宽标线严密贴合道路拱冠。
        """
        if len(xs) < 2:
            return
        xs_f = [float(x) for x in xs]
        x_base = xs_f[0]
        ny = max(1, int(y_segs))
        y_grid: list[list[float]] = []
        z_grid: list[list[float]] = []
        for x in xs_f:
            ya = _eval_1(y0_fn, x)
            yb = _eval_1(y1_fn, x)
            lo, hi = (ya, yb) if ya <= yb else (yb, ya)
            if hi - lo < 1e-5:
                hi = lo + 1e-5
            ys_row = [lo + (hi - lo) * j / ny for j in range(ny + 1)]
            zs_row = [_eval_z(z_fn, x, y) + float(dz) for y in ys_row]
            y_grid.append(ys_row)
            z_grid.append(zs_row)

        y_ref = y_grid[0][0]
        up_vec = Vector((0.0, 0.0, 1.0))

        if thickness <= 1e-6:
            # Open single-sided ribbon facing +Z (zero Z-fighting with road below)
            v_grid = [
                [self.bm.verts.new((x, y, z)) for y, z in zip(y_row, z_row)]
                for x, y_row, z_row in zip(xs_f, y_grid, z_grid)
            ]
            for i in range(len(xs_f) - 1):
                r0, r1 = v_grid[i], v_grid[i + 1]
                for j in range(ny):
                    f = self._safe_face((r0[j], r1[j], r1[j + 1], r0[j + 1]), desired_normal=up_vec)
                    if f is not None:
                        for loop in f.loops:
                            co = loop.vert.co
                            loop[self.uv_layer].uv = ((co.x - x_base) * uv_scale, (co.y - y_ref) * uv_scale)
                        self._open_up_faces.append(f)
            return

        th = float(thickness)
        top_grid = [
            [self.bm.verts.new((x, y, z)) for y, z in zip(y_row, z_row)]
            for x, y_row, z_row in zip(xs_f, y_grid, z_grid)
        ]
        bot_grid = [
            [self.bm.verts.new((x, y, z - th)) for y, z in zip(y_row, z_row)]
            for x, y_row, z_row in zip(xs_f, y_grid, z_grid)
        ]

        created: list[bmesh.types.BMFace] = []
        n_x = len(xs_f)
        for i in range(n_x - 1):
            t0, t1 = top_grid[i], top_grid[i + 1]
            b0, b1 = bot_grid[i], bot_grid[i + 1]
            for j in range(ny):
                # Top (+Z)
                f = self._safe_face((t0[j], t1[j], t1[j + 1], t0[j + 1]), created)
                if f:
                    for loop in f.loops:
                        co = loop.vert.co
                        loop[self.uv_layer].uv = ((co.x - x_base) * uv_scale, (co.y - y_ref) * uv_scale)
                # Bottom (-Z)
                f = self._safe_face((b0[j + 1], b1[j + 1], b1[j], b0[j]), created)
                if f:
                    for loop in f.loops:
                        co = loop.vert.co
                        loop[self.uv_layer].uv = ((co.x - x_base) * uv_scale, (co.y - y_ref) * uv_scale)
            # South side (j=0)
            f = self._safe_face((b0[0], b1[0], t1[0], t0[0]), created)
            if f:
                for loop in f.loops:
                    co = loop.vert.co
                    loop[self.uv_layer].uv = ((co.x - x_base) * uv_scale, co.z * uv_scale)
            # North side (j=ny)
            f = self._safe_face((b1[ny], b0[ny], t0[ny], t1[ny]), created)
            if f:
                for loop in f.loops:
                    co = loop.vert.co
                    loop[self.uv_layer].uv = ((co.x - x_base) * uv_scale, co.z * uv_scale)

        # End caps
        for j in range(ny):
            f = self._safe_face((bot_grid[0][j + 1], bot_grid[0][j], top_grid[0][j], top_grid[0][j + 1]), created)
            if f:
                for loop in f.loops:
                    co = loop.vert.co
                    loop[self.uv_layer].uv = ((co.y - y_ref) * uv_scale, co.z * uv_scale)
            f = self._safe_face((bot_grid[-1][j], bot_grid[-1][j + 1], top_grid[-1][j + 1], top_grid[-1][j]), created)
            if f:
                for loop in f.loops:
                    co = loop.vert.co
                    loop[self.uv_layer].uv = ((co.y - y_ref) * uv_scale, co.z * uv_scale)

        if created:
            bmesh.ops.recalc_face_normals(self.bm, faces=created)
            self._closed_faces.extend(created)

    def add_cylinder(
        self,
        p0: Sequence[float],
        p1: Sequence[float],
        r0: float,
        r1: float | None = None,
        segs: int = 12,
        cap_ends: bool = True,
        uv_scale: float = 1.0,
    ) -> None:
        """添加任意 3D 方向圆柱或圆台（r1 默认等于 r0）。"""
        va, vb = Vector(p0), Vector(p1)
        diff = vb - va
        length = diff.length
        ra = float(r0)
        rb = ra if r1 is None else float(r1)
        if length < 1e-5 or (ra <= 1e-5 and rb <= 1e-5):
            return
        segs_i = max(3, int(segs))
        axis_z = diff.normalized()
        ref = Vector((0.0, 0.0, 1.0)) if abs(axis_z.z) < 0.95 else Vector((1.0, 0.0, 0.0))
        axis_x = axis_z.cross(ref).normalized()
        axis_y = axis_z.cross(axis_x).normalized()
        mid = 0.5 * (va + vb)
        mat = Matrix((
            (axis_x.x, axis_y.x, axis_z.x, mid.x),
            (axis_x.y, axis_y.y, axis_z.y, mid.y),
            (axis_x.z, axis_y.z, axis_z.z, mid.z),
            (0.0, 0.0, 0.0, 1.0),
        ))
        ret = bmesh.ops.create_cone(
            self.bm,
            cap_ends=cap_ends,
            cap_tris=False,
            segments=segs_i,
            radius1=max(ra, 1e-5),
            radius2=max(rb, 1e-5),
            depth=length,
            matrix=mat,
        )
        new_verts = set(ret["verts"])
        faces = [f for f in self.bm.faces if all(v in new_verts for v in f.verts)]
        # Cylindrical UV in world meters
        inv = mat.inverted_safe()
        r_mid = 0.5 * (ra + rb)
        for f in faces:
            f.normal_update()
            if len(f.verts) == 4:
                for loop in f.loops:
                    lp = inv @ loop.vert.co
                    ang = math.atan2(lp.y, lp.x)
                    loop[self.uv_layer].uv = (ang * r_mid * uv_scale, (lp.z + 0.5 * length) * uv_scale)
            else:
                for loop in f.loops:
                    lp = inv @ loop.vert.co
                    loop[self.uv_layer].uv = (lp.x * uv_scale, lp.y * uv_scale)
        bmesh.ops.recalc_face_normals(self.bm, faces=faces)
        self._closed_faces.extend(faces)

    def add_tube_polyline(
        self,
        pts: Sequence[Sequence[float]],
        radius: float | Sequence[float],
        segs: int = 10,
        cap_ends: bool = True,
        closed: bool = False,
        uv_scale: float = 1.0,
    ) -> None:
        """沿 3D 折线生成平行传输无扭转无缝圆管（弯臂灯杆、拱形护栏、斜扶手）。"""
        vecs = [Vector(p) for p in pts]
        if len(vecs) < 2:
            return
        if isinstance(radius, (int, float)):
            r_list = [float(radius)] * len(vecs)
        else:
            r_list = [float(r) for r in radius]
        # Clean coincident points
        clean_v = [vecs[0]]
        clean_r = [r_list[0]]
        for p, r in zip(vecs[1:], r_list[1:]):
            if (p - clean_v[-1]).length > 1e-5:
                clean_v.append(p)
                clean_r.append(r)
        if len(clean_v) < 2:
            return
        if closed and (clean_v[-1] - clean_v[0]).length < 1e-5 and len(clean_v) > 2:
            clean_v.pop()
            clean_r.pop()

        n = len(clean_v)
        segs_i = max(3, int(segs))
        rings: list[list[bmesh.types.BMVert]] = []
        s_along = [0.0]
        prev_x: Vector | None = None
        for i in range(n):
            if i > 0:
                s_along.append(s_along[-1] + (clean_v[i] - clean_v[i - 1]).length)
            if closed:
                t_prev = (clean_v[i] - clean_v[(i - 1) % n]).normalized()
                t_next = (clean_v[(i + 1) % n] - clean_v[i]).normalized()
                ts = t_prev + t_next
                tang = ts.normalized() if ts.length > 1e-6 else t_next
            elif i == 0:
                tang = (clean_v[1] - clean_v[0]).normalized()
            elif i == n - 1:
                tang = (clean_v[-1] - clean_v[-2]).normalized()
            else:
                ts = (clean_v[i] - clean_v[i - 1]).normalized() + (clean_v[i + 1] - clean_v[i]).normalized()
                tang = ts.normalized() if ts.length > 1e-6 else (clean_v[i + 1] - clean_v[i]).normalized()

            if prev_x is None:
                ref = Vector((0.0, 0.0, 1.0)) if abs(tang.z) < 0.92 else Vector((1.0, 0.0, 0.0))
                ax = tang.cross(ref).normalized()
            else:
                ax = prev_x - tang * prev_x.dot(tang)
                if ax.length < 1e-6:
                    ref = Vector((0.0, 0.0, 1.0)) if abs(tang.z) < 0.92 else Vector((1.0, 0.0, 0.0))
                    ax = tang.cross(ref).normalized()
                else:
                    ax.normalize()
            ay = tang.cross(ax).normalized()
            prev_x = ax

            r = max(clean_r[i], 1e-5)
            ring = []
            for k in range(segs_i):
                ang = k * math.tau / segs_i
                off = ax * (r * math.cos(ang)) + ay * (r * math.sin(ang))
                ring.append(self.bm.verts.new(clean_v[i] + off))
            rings.append(ring)

        created: list[bmesh.types.BMFace] = []
        n_seg_links = n if closed else n - 1
        for i in range(n_seg_links):
            j = (i + 1) % n
            r0, r1 = rings[i], rings[j]
            s0 = s_along[i] * uv_scale
            s1 = (s_along[i] + (clean_v[j] - clean_v[i]).length) * uv_scale
            rm = 0.5 * (clean_r[i] + clean_r[j])
            for k in range(segs_i):
                kn = (k + 1) % segs_i
                f = self._safe_face((r0[k], r0[kn], r1[kn], r1[k]), created)
                if f is not None:
                    u0 = (k / segs_i) * math.tau * rm * uv_scale
                    u1 = ((k + 1) / segs_i) * math.tau * rm * uv_scale
                    f.loops[0][self.uv_layer].uv = (u0, s0)
                    f.loops[1][self.uv_layer].uv = (u1, s0)
                    f.loops[2][self.uv_layer].uv = (u1, s1)
                    f.loops[3][self.uv_layer].uv = (u0, s1)

        if cap_ends and not closed:
            f0 = self._safe_face(list(reversed(rings[0])), created)
            if f0 is not None:
                _box_project_uv([f0], self.uv_layer, uv_scale)
            f1 = self._safe_face(rings[-1], created)
            if f1 is not None:
                _box_project_uv([f1], self.uv_layer, uv_scale)

        if created:
            bmesh.ops.recalc_face_normals(self.bm, faces=created)
            self._closed_faces.extend(created)

    def add_glyph_text(
        self,
        text: str,
        origin: Sequence[float],
        x_axis: Sequence[float],
        y_axis: Sequence[float],
        z_axis: Sequence[float],
        char_height: float,
        depth: float = 0.02,
        align: str = "center",
        vertical: bool = False,
        spacing: float = 1.05,
    ) -> None:
        """从 glyphs.json 生成带 3D 厚度的中文/数字/箭头网格（支持横排与竖排）。

        - origin: 文本基准点（取决于 align）
        - x_axis: 字符横向 +x 方向（单位化）
        - y_axis: 字符纵向 +y 方向（单位化）
        - z_axis: 挤出厚度与正面法向 +z 方向（单位化）
        - align: 横排 'left'/'center'/'right'；竖排 'top'/'center'/'bottom'（兼容 left/right）
        """
        if not text:
            return
        glyphs = _load_glyphs()
        o = Vector(origin)
        ux = Vector(x_axis).normalized()
        uy = Vector(y_axis).normalized()
        uz = Vector(z_axis).normalized()
        h = float(char_height)
        d = max(0.0, float(depth))
        sp = float(spacing)
        right_handed = ux.cross(uy).dot(uz) >= 0.0

        # Compute per-character advance along primary layout axis
        advances: list[float] = []
        for ch in text:
            if ch == " ":
                advances.append(0.45 * h * sp)
            elif ch in glyphs:
                if vertical:
                    gh = float(glyphs[ch].get("h", 1.0))
                    advances.append(max(gh, 0.85) * h * sp)
                else:
                    gw = float(glyphs[ch].get("w", 0.9))
                    advances.append(max(gw, 0.35) * h * sp)
            else:
                raise KeyError(f"glyphs.json 缺少字符: {ch!r} (U+{ord(ch):04X})")

        total_span = sum(advances)
        if align in ("left", "top"):
            cursor = 0.0
        elif align in ("right", "bottom"):
            cursor = -total_span
        else:
            cursor = -0.5 * total_span

        created_solid: list[bmesh.types.BMFace] = []
        for ch, adv in zip(text, advances):
            if ch == " ":
                cursor += adv
                continue
            g = glyphs[ch]
            if vertical:
                # 竖排自上而下沿 -uy 推进
                center = o + uy * (-cursor - 0.5 * adv)
            else:
                center = o + ux * (cursor + 0.5 * adv)
            cursor += adv

            verts_2d = g["v"]
            faces_2d = g["f"]
            edges_2d = g["e"]

            f_verts = [
                self.bm.verts.new(center + ux * (x * h) + uy * (y * h) + uz * d)
                for x, y in verts_2d
            ]
            if d > 1e-6:
                b_verts = [
                    self.bm.verts.new(center + ux * (x * h) + uy * (y * h))
                    for x, y in verts_2d
                ]
                for i0, i1, i2 in faces_2d:
                    tri_f = (f_verts[i0], f_verts[i1], f_verts[i2]) if right_handed else (f_verts[i0], f_verts[i2], f_verts[i1])
                    tri_b = (b_verts[i2], b_verts[i1], b_verts[i0]) if right_handed else (b_verts[i0], b_verts[i1], b_verts[i2])
                    ff = self._safe_face(tri_f, created_solid)
                    if ff is not None:
                        for loop, idx in zip(ff.loops, (i0, i1, i2) if right_handed else (i0, i2, i1)):
                            loop[self.uv_layer].uv = (verts_2d[idx][0], verts_2d[idx][1])
                    fb = self._safe_face(tri_b, created_solid)
                    if fb is not None:
                        for loop, idx in zip(fb.loops, (i2, i1, i0) if right_handed else (i0, i1, i2)):
                            loop[self.uv_layer].uv = (verts_2d[idx][0], verts_2d[idx][1])
                for i0, i1 in edges_2d:
                    quad = (b_verts[i0], b_verts[i1], f_verts[i1], f_verts[i0]) if right_handed else (b_verts[i1], b_verts[i0], f_verts[i0], f_verts[i1])
                    fs = self._safe_face(quad, created_solid)
                    if fs is not None:
                        _box_project_uv([fs], self.uv_layer, 1.0 / max(h, 1e-4))
            else:
                for i0, i1, i2 in faces_2d:
                    tri_f = (f_verts[i0], f_verts[i1], f_verts[i2]) if right_handed else (f_verts[i0], f_verts[i2], f_verts[i1])
                    ff = self._safe_face(tri_f, desired_normal=uz)
                    if ff is not None:
                        for loop, idx in zip(ff.loops, (i0, i1, i2) if right_handed else (i0, i2, i1)):
                            loop[self.uv_layer].uv = (verts_2d[idx][0], verts_2d[idx][1])

        if created_solid:
            bmesh.ops.recalc_face_normals(self.bm, faces=created_solid)
            self._closed_faces.extend(created_solid)

    def finalize(
        self,
        collection: bpy.types.Collection | None = None,
        smooth: bool = False,
        center_origin: bool = True,
    ) -> bpy.types.Object | None:
        """清理退化面与孤立顶点、校准法线、设置对象原点并挂入集合。"""
        bad_f = [f for f in self.bm.faces if f.calc_area() < 1e-8]
        if bad_f:
            bmesh.ops.delete(self.bm, geom=bad_f, context="FACES")
        loose_v = [v for v in self.bm.verts if not v.link_faces]
        if loose_v:
            bmesh.ops.delete(self.bm, geom=loose_v, context="VERTS")
        if len(self.bm.faces) == 0:
            self.bm.free()
            return None

        # Only recalc normals on closed solid faces; open ribbons/flat text keep explicit desired normals
        valid_closed = [f for f in self._closed_faces if f.is_valid]
        if valid_closed:
            bmesh.ops.recalc_face_normals(self.bm, faces=valid_closed)
        for f, desired in self._directed_faces:
            if f.is_valid:
                f.normal_update()
                if f.normal.dot(desired) < 0.0:
                    f.normal_flip()

        origin = Vector((0.0, 0.0, 0.0))
        if center_origin and len(self.bm.verts) > 0:
            xs = [v.co.x for v in self.bm.verts]
            ys = [v.co.y for v in self.bm.verts]
            zs = [v.co.z for v in self.bm.verts]
            origin = Vector((0.5 * (min(xs) + max(xs)), 0.5 * (min(ys) + max(ys)), 0.5 * (min(zs) + max(zs))))
            bmesh.ops.translate(self.bm, verts=self.bm.verts[:], vec=-origin)

        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me)
        self.bm.free()

        if self.mat is not None:
            me.materials.append(self.mat)
        if smooth and len(me.polygons) > 0:
            me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
        me.update()

        ob = bpy.data.objects.new(self.name, me)
        ob.location = origin
        if collection is not None:
            collection.objects.link(ob)
        return ob
