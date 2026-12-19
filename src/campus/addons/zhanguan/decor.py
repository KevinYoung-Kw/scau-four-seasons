# SPDX-License-Identifier: GPL-3.0-only
"""启林 37 · 仿真绿藤、消防管、锦旗、软木公告板、纪念相框、挂钟与挂网灯精细建模。"""

import argparse
from math import atan2, cos, pi, radians, sin, sqrt, tau
from pathlib import Path
import random
import sys
import tempfile

import bmesh
import bpy
from mathutils import Matrix, Vector
import numpy as np

PATH = "部件路径"
WOOD_UV = "木纹 · 米制"
PRINT_UV = "印刷版面"
LEAF_ATTR = "叶色变化"

X_AXIS = Vector((1.0, 0.0, 0.0))
Y_AXIS = Vector((0.0, 1.0, 0.0))
Z_AXIS = Vector((0.0, 0.0, 1.0))


# ---------------------------------------------------------------------------
# 通用几何构建与矩阵工具
# ---------------------------------------------------------------------------

def _basis_from_dir(direction: Vector) -> tuple[Vector, Vector, Vector]:
    """根据给定轴向构造右手正交基 (tangent, side, up)。"""
    t = direction.normalized()
    ref = Z_AXIS if abs(t.dot(Z_AXIS)) < 0.92 else Y_AXIS
    s = ref.cross(t).normalized()
    u = t.cross(s).normalized()
    return t, s, u


def _rot_x(angle: float) -> Matrix:
    return Matrix.Rotation(angle, 3, "X")


def _rot_y(angle: float) -> Matrix:
    return Matrix.Rotation(angle, 3, "Y")


def _rot_z(angle: float) -> Matrix:
    return Matrix.Rotation(angle, 3, "Z")


class MeshBuilder:
    """支持多材质槽、自定义 UV 与顶点颜色属性的轻量网格构建器。"""

    def __init__(self, name: str, origin: Vector | tuple[float, float, float] = (0.0, 0.0, 0.0)):
        self.name = name
        self.origin = Vector(origin)
        self.verts: list[tuple[float, float, float]] = []
        self.faces: list[tuple[int, ...]] = []
        self.mat_indices: list[int] = []
        self.materials: list[bpy.types.Material] = []
        self._mat_map: dict[str, int] = {}
        self.smooth_faces: list[bool] = []
        # 可选属性：按面循环顺序或按顶点存储
        self.wood_uvs: list[tuple[float, float]] | None = None
        self.vert_colors: list[tuple[float, float, float, float]] | None = None

    def mat_slot(self, mat: bpy.types.Material) -> int:
        idx = self._mat_map.get(mat.name)
        if idx is None:
            idx = len(self.materials)
            self.materials.append(mat)
            self._mat_map[mat.name] = idx
        return idx

    def _to_local(self, pt) -> tuple[float, float, float]:
        p = Vector(pt) - self.origin
        return (float(p.x), float(p.y), float(p.z))

    def add_mesh_data(
        self,
        verts_world,
        faces,
        mat: bpy.types.Material,
        smooth: bool = True,
        uv_loops=None,
        v_colors=None,
    ) -> int:
        """批量写入世界坐标顶点与面（自动平移到对象局部坐标）。"""
        base = len(self.verts)
        slot = self.mat_slot(mat)
        ox, oy, oz = self.origin.x, self.origin.y, self.origin.z
        arr = np.asarray(verts_world, dtype=np.float64)  # 将世界坐标点列表转换为 N×3 双精度张量
        local_arr = arr - np.array([ox, oy, oz], dtype=np.float64)  # 广播减去对象原点实现世界坐标到局部坐标平移
        self.verts.extend(map(tuple, local_arr.tolist()))
        if v_colors is not None:
            if self.vert_colors is None:
                self.vert_colors = [(0.5, 0.5, 0.5, 1.0)] * base
            self.vert_colors.extend(v_colors)
        elif self.vert_colors is not None:
            self.vert_colors.extend([(0.5, 0.5, 0.5, 1.0)] * len(verts_world))

        if uv_loops is not None:
            if self.wood_uvs is None:
                # 补齐此前已有面循环的占位 UV
                prev_loops = sum(len(f) for f in self.faces)
                self.wood_uvs = [(0.0, 0.0)] * prev_loops
            self.wood_uvs.extend(uv_loops)
        elif self.wood_uvs is not None:
            new_loops = sum(len(f) for f in faces)
            self.wood_uvs.extend([(0.0, 0.0)] * new_loops)

        for f in faces:
            self.faces.append(tuple(base + int(i) for i in f))
            self.mat_indices.append(slot)
            self.smooth_faces.append(smooth)
        return base

    def add_box(
        self,
        center,
        size,
        mat: bpy.types.Material,
        rot: Matrix | None = None,
        bevel: float = 0.0,
        smooth: bool = False,
        wood_axis: str | None = None,
    ):
        """添加长方体（可选几何倒角及木纹长边 UV 展开）。"""
        sx, sy, sz = (float(size[0]) * 0.5, float(size[1]) * 0.5, float(size[2]) * 0.5)
        c = Vector(center)
        r = rot if rot is not None else Matrix.Identity(3)

        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        for v in bm.verts:
            v.co.x *= 2.0 * sx
            v.co.y *= 2.0 * sy
            v.co.z *= 2.0 * sz
        if bevel > 1e-5:
            b_lim = min(bevel, sx * 0.45, sy * 0.45, sz * 0.45)
            bmesh.ops.bevel(
                bm,
                geom=list(bm.edges),
                offset=b_lim,
                segments=2,
                profile=0.5,
                affect="EDGES",
                clamp_overlap=True,
            )
        bm.normal_update()
        verts_w = [c + r @ v.co for v in bm.verts]
        faces = [tuple(v.index for v in f.verts) for f in bm.faces]
        uv_loops = None
        if wood_axis is not None:
            uv_loops = []
            for f in bm.faces:
                n = f.normal
                for v in f.verts:
                    co = v.co
                    if wood_axis == "X":
                        u_val = co.x
                        v_val = co.z if abs(n.y) > 0.5 else co.y
                    elif wood_axis == "Y":
                        u_val = co.y
                        v_val = co.z if abs(n.x) > 0.5 else co.x
                    else:
                        u_val = co.z
                        v_val = co.x if abs(n.y) > 0.5 else co.y
                    uv_loops.append((float(u_val), float(v_val)))
        bm.free()
        self.add_mesh_data(verts_w, faces, mat, smooth=smooth or bevel > 1e-5, uv_loops=uv_loops)

    def add_cylinder(
        self,
        p0,
        p1,
        r0: float,
        mat: bpy.types.Material,
        r1: float | None = None,
        sides: int = 16,
        cap: bool = True,
        smooth: bool = True,
    ):
        """在 p0 到 p1 之间生成平滑圆管/圆台（支持双端封口）。"""
        a = Vector(p0)
        b = Vector(p1)
        delta = b - a
        if delta.length < 1e-7:
            return
        r1 = r0 if r1 is None else r1
        _, s, u = _basis_from_dir(delta)
        angles = np.linspace(0.0, tau, sides, endpoint=False)  # 生成圆周等分弧度向量
        ca = np.cos(angles)  # 计算圆周各采样点的余弦分量
        sa = np.sin(angles)  # 计算圆周各采样点的正弦分量
        sv = np.array([s.x, s.y, s.z], dtype=np.float64)  # 将侧向基向量转为 1×3 数组
        uv = np.array([u.x, u.y, u.z], dtype=np.float64)  # 将法向基向量转为 1×3 数组
        av = np.array([a.x, a.y, a.z], dtype=np.float64)  # 起点世界坐标数组
        bv = np.array([b.x, b.y, b.z], dtype=np.float64)  # 终点世界坐标数组
        ring_dir = ca[:, None] * sv[None, :] + sa[:, None] * uv[None, :]  # 广播叠加生成圆周单位方向张量 (sides, 3)
        ring0 = av[None, :] + r0 * ring_dir  # 缩放并平移得到起点端面圆环坐标
        ring1 = bv[None, :] + r1 * ring_dir  # 缩放并平移得到终点端面圆环坐标
        verts = np.vstack([ring0, ring1])  # 纵向堆叠两端圆环顶点为 (2*sides, 3) 矩阵
        faces = []
        for i in range(sides):
            j = (i + 1) % sides
            faces.append((i, j, sides + j, sides + i))
        if cap:
            if r0 > 1e-6:
                faces.append(tuple(range(sides - 1, -1, -1)))
            if r1 > 1e-6:
                faces.append(tuple(range(sides, 2 * sides)))
        self.add_mesh_data(verts, faces, mat, smooth=smooth)

    def add_lathe(
        self,
        origin,
        axis_dir,
        profile: list[tuple[float, float]],
        mat: bpy.types.Material,
        sides: int = 24,
        cap_start: bool = True,
        cap_end: bool = True,
        smooth: bool = True,
    ):
        """沿 axis_dir 旋转 profile=[(along, radius), ...] 构造高精度车削回转体。"""
        o = Vector(origin)
        t, s, u = _basis_from_dir(Vector(axis_dir))
        angles = np.linspace(0.0, tau, sides, endpoint=False)  # 生成回转体周向等分角
        ca = np.cos(angles)  # 周向余弦分量
        sa = np.sin(angles)  # 周向正弦分量
        tv = np.array([t.x, t.y, t.z], dtype=np.float64)  # 回转轴向单位向量
        sv = np.array([s.x, s.y, s.z], dtype=np.float64)  # 局部 X 径向单位向量
        uv = np.array([u.x, u.y, u.z], dtype=np.float64)  # 局部 Y 径向单位向量
        ov = np.array([o.x, o.y, o.z], dtype=np.float64)  # 回转基准原点
        rdir = ca[:, None] * sv[None, :] + sa[:, None] * uv[None, :]  # 周向径向单位向量表 (sides, 3)

        rings = []
        for along, rad in profile:
            rad = max(rad, 1e-4)
            ring = ov[None, :] + along * tv[None, :] + rad * rdir  # 沿轴向步进并按半径扩展当前圆环
            rings.append(ring)
        verts = np.vstack(rings)  # 纵向拼接所有截面圆环顶点
        n_rings = len(profile)
        faces = []
        for k in range(n_rings - 1):
            a0 = k * sides
            b0 = (k + 1) * sides
            for i in range(sides):
                j = (i + 1) % sides
                faces.append((a0 + i, a0 + j, b0 + j, b0 + i))
        if cap_start:
            faces.append(tuple(range(sides - 1, -1, -1)))
        if cap_end:
            last = (n_rings - 1) * sides
            faces.append(tuple(range(last, last + sides)))
        self.add_mesh_data(verts, faces, mat, smooth=smooth)

    def add_tube_path(
        self,
        points,
        radii,
        mat: bpy.types.Material,
        sides: int = 8,
        cap: bool = True,
        smooth: bool = True,
        v_color: tuple[float, float, float, float] | None = None,
    ):
        """沿三维折线路径平行标架扫掠连续变径圆管（避免扭转自交）。"""
        pts = np.asarray(points, dtype=np.float64)  # 将路径点转为 (M, 3) 数组
        n_pts = len(pts)
        if n_pts < 2:
            return
        if isinstance(radii, (int, float)):
            r_arr = np.full(n_pts, float(radii), dtype=np.float64)  # 构造常数半径数组
        else:
            r_arr = np.asarray(radii, dtype=np.float64)  # 转为变径半径数组

        angles = np.linspace(0.0, tau, sides, endpoint=False)  # 截面圆周等分角度
        ca = np.cos(angles)  # 截面局部 X 权重
        sa = np.sin(angles)  # 截面局部 Y 权重

        rings = []
        side = None
        for i in range(n_pts):
            p_prev = pts[max(i - 1, 0)]
            p_next = pts[min(i + 1, n_pts - 1)]
            tang = p_next - p_prev
            t_len = float(np.linalg.norm(tang))  # 计算当前节点切向量模长
            if t_len < 1e-8:
                tang = np.array([1.0, 0.0, 0.0])  # 退化切向兜底向量
            else:
                tang = tang / t_len
            if side is None:
                ref = np.array([0.0, 0.0, 1.0]) if abs(tang[2]) < 0.9 else np.array([0.0, 1.0, 0.0])  # 初始参考轴
                side = np.cross(ref, tang)  # 叉积构造初始侧向量
                side = side / max(float(np.linalg.norm(side)), 1e-8)  # 归一化初始侧向量
            else:
                side = side - np.dot(side, tang) * tang  # 施密特正交化保持平行标架连续无扭转
                s_len = float(np.linalg.norm(side))  # 检查正交化后长度
                if s_len < 1e-6:
                    ref = np.array([0.0, 0.0, 1.0]) if abs(tang[2]) < 0.9 else np.array([0.0, 1.0, 0.0])  # 重新选参考轴
                    side = np.cross(ref, tang)  # 重新叉积生成侧向量
                    s_len = max(float(np.linalg.norm(side)), 1e-8)  # 防除零
                side = side / s_len
            up = np.cross(tang, side)  # 叉积得到法向基向量
            r = max(float(r_arr[i]), 1e-4)
            ring = pts[i][None, :] + r * (ca[:, None] * side[None, :] + sa[:, None] * up[None, :])  # 生成当前截面圆环顶点
            rings.append(ring)

        verts = np.vstack(rings)  # 拼接所有扫描圆环顶点
        faces = []
        for k in range(n_pts - 1):
            a0 = k * sides
            b0 = (k + 1) * sides
            for i in range(sides):
                j = (i + 1) % sides
                faces.append((a0 + i, a0 + j, b0 + j, b0 + i))
        if cap:
            faces.append(tuple(range(sides - 1, -1, -1)))
            last = (n_pts - 1) * sides
            faces.append(tuple(range(last, last + sides)))
        vc = [v_color] * len(verts) if v_color is not None else None
        self.add_mesh_data(verts, faces, mat, smooth=smooth, v_colors=vc)

    def add_torus_arc(
        self,
        center,
        axis_dir,
        major_r: float,
        minor_r: float,
        mat: bpy.types.Material,
        start_angle: float = 0.0,
        end_angle: float = tau,
        major_seg: int = 24,
        minor_seg: int = 8,
        cap: bool = False,
        start_dir: Vector | None = None,
    ):
        """生成圆环或圆弧管（用于 U 型抱箍、金属环、卡箍弧壳）。"""
        c = Vector(center)
        t, s, u = _basis_from_dir(Vector(axis_dir))
        if start_dir is not None:
            sd = (Vector(start_dir) - t * Vector(start_dir).dot(t)).normalized()
            if sd.length > 1e-5:
                s = sd
                u = t.cross(s).normalized()
        is_closed = abs(abs(end_angle - start_angle) - tau) < 1e-4
        n_steps = major_seg if is_closed else major_seg + 1
        thetas = np.linspace(start_angle, end_angle, n_steps, endpoint=not is_closed)  # 沿主弧等分采样角
        phis = np.linspace(0.0, tau, minor_seg, endpoint=False)  # 截面圆周采样角

        cv = np.array([c.x, c.y, c.z], dtype=np.float64)  # 圆心向量
        tv = np.array([t.x, t.y, t.z], dtype=np.float64)  # 环轴单位向量
        sv = np.array([s.x, s.y, s.z], dtype=np.float64)  # 起始径向单位向量
        uv = np.array([u.x, u.y, u.z], dtype=np.float64)  # 正交径向单位向量

        ct = np.cos(thetas)  # 主弧余弦
        st = np.sin(thetas)  # 主弧正弦
        cp = np.cos(phis)  # 截面余弦
        sp = np.sin(phis)  # 截面正弦

        radial = ct[:, None] * sv[None, :] + st[:, None] * uv[None, :]  # 主弧径向基 (n_steps, 3)
        centers = cv[None, :] + major_r * radial  # 主弧中心点序列
        # (n_steps, minor_seg, 3)
        rings = (
            centers[:, None, :]
            + minor_r * (cp[None, :, None] * radial[:, None, :] + sp[None, :, None] * tv[None, None, :])
        )  # 广播计算三维环面全部顶点网格
        verts = rings.reshape(-1, 3)  # 展平为顶点列表矩阵
        faces = []
        n_ring_pairs = n_steps if is_closed else n_steps - 1
        for k in range(n_ring_pairs):
            a0 = k * minor_seg
            b0 = ((k + 1) % n_steps) * minor_seg
            for i in range(minor_seg):
                j = (i + 1) % minor_seg
                faces.append((a0 + i, a0 + j, b0 + j, b0 + i))
        if not is_closed and cap:
            faces.append(tuple(range(minor_seg - 1, -1, -1)))
            last = (n_steps - 1) * minor_seg
            faces.append(tuple(range(last, last + minor_seg)))
        self.add_mesh_data(verts, faces, mat, smooth=True)

    def build_mesh(
        self,
        recalc_normals: bool = True,
        create_leaf_attr: bool = False,
        uv_name: str = WOOD_UV,
    ) -> bpy.types.Mesh:
        """提交为验证通过的 Blender 网格数据块。"""
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.verts, [], self.faces)
        for mat in self.materials:
            mesh.materials.append(mat)
        for poly, mi, sm in zip(mesh.polygons, self.mat_indices, self.smooth_faces):
            poly.material_index = mi
            poly.use_smooth = sm

        if self.wood_uvs is not None:
            uv_layer = mesh.uv_layers.new(name=uv_name, do_init=False)
            flat_uv = [c for pair in self.wood_uvs for c in pair]
            uv_layer.uv.foreach_set("vector", flat_uv)
            mesh.uv_layers.active_index = 0
            uv_layer.active_render = True

        if create_leaf_attr and self.vert_colors is not None:
            attr = mesh.color_attributes.new(name=LEAF_ATTR, type="FLOAT_COLOR", domain="POINT")
            flat_c = [v for rgba in self.vert_colors for v in rgba]
            attr.data.foreach_set("color", flat_c)

        if recalc_normals:
            bm = bmesh.new()
            bm.from_mesh(mesh)
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            bm.to_mesh(mesh)
            bm.free()

        mesh.update()
        bad = mesh.validate(verbose=False)
        if bad:
            raise RuntimeError(f"网格校验未通过: {self.name}")
        if mesh.polygons:
            min_area = min(p.area for p in mesh.polygons)
            if min_area < 1e-10:
                raise RuntimeError(f"网格存在零面积面 ({min_area:.3e}): {self.name}")
        return mesh


def _catmull_rom(points, steps: int = 4) -> np.ndarray:
    """对三维控制点做 Catmull-Rom 平滑样条插值。"""
    p = np.asarray(points, dtype=np.float64)  # 将控制点序列转为 (K, 3) 浮点矩阵
    if len(p) < 2:
        return p
    out = []
    n = len(p)
    t_vals = np.linspace(0.0, 1.0, steps, endpoint=False)[:, None]  # 生成单段参数 t 列向量
    t2 = t_vals * t_vals  # 计算 t^2 幂次列向量
    t3 = t2 * t_vals  # 计算 t^3 幂次列向量
    for i in range(n - 1):
        a = p[max(i - 1, 0)]
        b = p[i]
        c = p[i + 1]
        d = p[min(i + 2, n - 1)]
        seg = b + 0.5 * (
            t_vals * (c - a)
            + t2 * (2.0 * a - 5.0 * b + 4.0 * c - d)
            + t3 * (3.0 * (b - c) - a + d)
        )  # 按 Catmull-Rom 三次多项式向量化计算段内插值点
        out.append(seg)
    out.append(p[-1:])
    return np.vstack(out)  # 拼接所有插值段为完整三维路径


# ---------------------------------------------------------------------------
# 材质系统：一律 `装饰 · ` 前缀，只读调用 `启林 37 · *` 共享节点组
# ---------------------------------------------------------------------------

class MaterialLibrary:
    """管理本次建模新建的 `装饰 · *` 材质，严禁改动已有共享节点组。"""

    def __init__(self):
        self._cache: dict[str, bpy.types.Material] = {}

    def _new_mat(self, suffix: str) -> tuple[bpy.types.Material, bpy.types.NodeTree, bpy.types.Node]:
        full = f"装饰 · {suffix}"
        if full in self._cache:
            m = self._cache[full]
            return m, m.node_tree, next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        m = bpy.data.materials.new(full)
        if m.node_tree is None:
            m.use_nodes = True
        tree = m.node_tree
        bs = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
        self._cache[full] = m
        return m, tree, bs

    def make_finish(
        self,
        suffix: str,
        group_kind: str | None,
        color: tuple[float, float, float],
        roughness: float = 0.45,
        metallic: float = 0.0,
        bump_mm: float = 0.04,
        sheen: float = 0.0,
        sheen_rough: float = 0.45,
        coat: float = 0.0,
        coat_rough: float = 0.18,
        use_wood_uv: bool = False,
        subsurface: float = 0.0,
        subsurface_scale: float = 0.005,
        alpha: float = 1.0,
        transmission: float = 0.0,
        ior: float = 1.45,
    ) -> bpy.types.Material:
        full = f"装饰 · {suffix}"
        if full in self._cache:
            return self._cache[full]
        mat, tree, bs = self._new_mat(suffix)
        mat.diffuse_color = (*color, 1.0)
        bs.inputs["Metallic"].default_value = metallic
        bs.inputs["IOR"].default_value = ior
        bs.inputs["Coat Weight"].default_value = coat
        bs.inputs["Coat Roughness"].default_value = coat_rough
        bs.inputs["Sheen Weight"].default_value = sheen
        bs.inputs["Sheen Roughness"].default_value = sheen_rough
        bs.inputs["Subsurface Weight"].default_value = subsurface
        bs.inputs["Subsurface Scale"].default_value = subsurface_scale
        bs.inputs["Alpha"].default_value = alpha
        bs.inputs["Transmission Weight"].default_value = transmission

        ng = bpy.data.node_groups.get(f"启林 37 · {group_kind}") if group_kind else None
        if ng is not None:
            grp = tree.nodes.new("ShaderNodeGroup")
            grp.node_tree = ng
            grp.location = (-280, 120)
            grp.inputs[0].default_value = (*color, 1.0)
            grp.inputs[1].default_value = roughness
            grp.inputs[2].default_value = bump_mm
            if use_wood_uv:
                uv = tree.nodes.new("ShaderNodeUVMap")
                uv.uv_map = WOOD_UV
                uv.location = (-560, 40)
                tree.links.new(uv.outputs["UV"], grp.inputs[3])
            else:
                tc = tree.nodes.new("ShaderNodeTexCoord")
                tc.location = (-560, 40)
                tree.links.new(tc.outputs["Object"], grp.inputs[3])
            tree.links.new(grp.outputs[0], bs.inputs["Base Color"])
            tree.links.new(grp.outputs[1], bs.inputs["Roughness"])
            tree.links.new(grp.outputs[2], bs.inputs["Normal"])
        else:
            bs.inputs["Base Color"].default_value = (*color, 1.0)
            bs.inputs["Roughness"].default_value = roughness
        return mat

    def make_ivy_leaf(self) -> bpy.types.Material:
        """仿真常春藤 3D 叶片材质：嫩绿至深绿自然色差 + 蜡质粗糙度 0.40–0.48 + SSS 0.22。"""
        full = "装饰 · 常春藤叶片"
        if full in self._cache:
            return self._cache[full]
        mat, tree, bs = self._new_mat("常春藤叶片")
        mat.diffuse_color = (0.075, 0.165, 0.045, 1.0)
        links = tree.links

        # 融合顶点属性 `叶色变化` 与 Object Info Random，确保单段内与段间均有丰富嫩绿-深绿过渡
        attr = tree.nodes.new("ShaderNodeAttribute")
        attr.attribute_name = LEAF_ATTR
        attr.location = (-960, 260)

        sep = tree.nodes.new("ShaderNodeSeparateColor")
        sep.location = (-760, 260)
        links.new(attr.outputs["Color"], sep.inputs["Color"])

        obj_info = tree.nodes.new("ShaderNodeObjectInfo")
        obj_info.location = (-960, 40)

        mix_fac = tree.nodes.new("ShaderNodeMath")
        mix_fac.operation = "MULTIPLY_ADD"
        mix_fac.location = (-560, 200)
        mix_fac.inputs[1].default_value = 0.82
        links.new(sep.outputs["Red"], mix_fac.inputs[0])

        obj_scale = tree.nodes.new("ShaderNodeMath")
        obj_scale.operation = "MULTIPLY"
        obj_scale.location = (-740, 40)
        obj_scale.inputs[1].default_value = 0.18
        links.new(obj_info.outputs["Random"], obj_scale.inputs[0])
        links.new(obj_scale.outputs[0], mix_fac.inputs[2])

        ramp = tree.nodes.new("ShaderNodeValToRGB")
        ramp.location = (-360, 280)
        elts = ramp.color_ramp.elements
        elts[0].position = 0.08
        elts[0].color = (0.026, 0.078, 0.024, 1.0)  # 深墨常春藤绿
        elts[1].position = 0.92
        elts[1].color = (0.145, 0.265, 0.052, 1.0)  # 嫩梢明亮黄绿
        mid = ramp.color_ramp.elements.new(0.50)
        mid.color = (0.058, 0.152, 0.036, 1.0)  # 标准鲜常春藤中绿
        links.new(mix_fac.outputs[0], ramp.inputs["Fac"])

        # 沿绿通道叠加叶脉亮色细节（叶脉处略微浅暖绿）
        vein_mix = tree.nodes.new("ShaderNodeMix")
        vein_mix.data_type = "RGBA"
        vein_mix.location = (-100, 260)
        vein_mix.inputs["B"].default_value = (0.17, 0.28, 0.075, 1.0)
        links.new(sep.outputs["Green"], vein_mix.inputs["Factor"])
        links.new(ramp.outputs["Color"], vein_mix.inputs["A"])

        # 粗糙度噪声控制在 0.40–0.48 哑光蜡质区间
        tc = tree.nodes.new("ShaderNodeTexCoord")
        tc.location = (-960, -180)
        noise = tree.nodes.new("ShaderNodeTexNoise")
        noise.location = (-720, -180)
        noise.inputs["Scale"].default_value = 28.0
        noise.inputs["Detail"].default_value = 5.0
        links.new(tc.outputs["Object"], noise.inputs["Vector"])

        r_map = tree.nodes.new("ShaderNodeMapRange")
        r_map.location = (-480, -180)
        r_map.inputs["From Min"].default_value = 0.25
        r_map.inputs["From Max"].default_value = 0.75
        r_map.inputs["To Min"].default_value = 0.40
        r_map.inputs["To Max"].default_value = 0.48
        links.new(noise.outputs["Fac"], r_map.inputs["Value"])

        ng = bpy.data.node_groups.get("启林 37 · 叶片")
        if ng is not None:
            grp = tree.nodes.new("ShaderNodeGroup")
            grp.node_tree = ng
            grp.location = (80, 120)
            grp.inputs[2].default_value = 0.045
            links.new(vein_mix.outputs["Result"], grp.inputs[0])
            links.new(r_map.outputs["Result"], grp.inputs[1])
            links.new(tc.outputs["Object"], grp.inputs[3])
            links.new(grp.outputs[0], bs.inputs["Base Color"])
            links.new(grp.outputs[1], bs.inputs["Roughness"])
            links.new(grp.outputs[2], bs.inputs["Normal"])
        else:
            links.new(vein_mix.outputs["Result"], bs.inputs["Base Color"])
            links.new(r_map.outputs["Result"], bs.inputs["Roughness"])

        bs.inputs["Subsurface Weight"].default_value = 0.22
        bs.inputs["Subsurface Scale"].default_value = 0.008
        bs.inputs["Coat Weight"].default_value = 0.10
        bs.inputs["Coat Roughness"].default_value = 0.34
        bs.inputs["IOR"].default_value = 1.42
        return mat

    def make_clear_glass(self, suffix: str, ior: float = 1.48, roughness: float = 0.035) -> bpy.types.Material:
        """薄玻璃/表镜材质：菲涅耳柔和反光 + Light Path 阴影穿透，绝不遮黑或糊化内部图面。"""
        full = f"装饰 · {suffix}"
        if full in self._cache:
            return self._cache[full]
        mat, tree, bs = self._new_mat(suffix)
        mat.diffuse_color = (0.85, 0.92, 0.95, 0.25)
        links = tree.links
        out = next(n for n in tree.nodes if n.type == "OUTPUT_MATERIAL")

        bs.inputs["Base Color"].default_value = (0.96, 0.985, 0.98, 1.0)
        bs.inputs["Metallic"].default_value = 1.0
        bs.inputs["Roughness"].default_value = roughness
        bs.location = (-160, 220)

        transp = tree.nodes.new("ShaderNodeBsdfTransparent")
        transp.inputs["Color"].default_value = (0.992, 0.996, 0.994, 1.0)
        transp.location = (-160, -40)

        fresnel = tree.nodes.new("ShaderNodeFresnel")
        fresnel.inputs["IOR"].default_value = ior
        fresnel.location = (-160, 380)

        # 略降菲涅耳反射上限，确保正视相框照片与表盘极其清晰
        refl_mul = tree.nodes.new("ShaderNodeMath")
        refl_mul.operation = "MULTIPLY"
        refl_mul.inputs[1].default_value = 0.65
        refl_mul.location = (60, 380)
        links.new(fresnel.outputs["Fac"], refl_mul.inputs[0])

        mix_vis = tree.nodes.new("ShaderNodeMixShader")
        mix_vis.location = (220, 140)
        links.new(refl_mul.outputs[0], mix_vis.inputs["Fac"])
        links.new(transp.outputs["BSDF"], mix_vis.inputs[1])
        links.new(bs.outputs["BSDF"], mix_vis.inputs[2])

        lp = tree.nodes.new("ShaderNodeLightPath")
        lp.location = (220, 380)
        transp_shadow = tree.nodes.new("ShaderNodeBsdfTransparent")
        transp_shadow.inputs["Color"].default_value = (1.0, 1.0, 1.0, 1.0)
        transp_shadow.location = (220, -60)

        mix_shadow = tree.nodes.new("ShaderNodeMixShader")
        mix_shadow.location = (480, 160)
        links.new(lp.outputs["Is Shadow Ray"], mix_shadow.inputs["Fac"])
        links.new(mix_vis.outputs["Shader"], mix_shadow.inputs[1])
        links.new(transp_shadow.outputs["BSDF"], mix_shadow.inputs[2])
        links.new(mix_shadow.outputs["Shader"], out.inputs["Surface"])
        return mat

    def make_card_paper(self, suffix: str, image: bpy.types.Image) -> bpy.types.Material:
        """带打包图集纹理的软木板印刷纸卡材质（严格使用 `印刷版面` UV，保留纸张哑光微凹凸）。"""
        full = f"装饰 · {suffix}"
        if full in self._cache:
            return self._cache[full]
        mat, tree, bs = self._new_mat(suffix)
        mat.diffuse_color = (0.92, 0.90, 0.86, 1.0)
        links = tree.links
        bs.inputs["Metallic"].default_value = 0.0
        bs.inputs["IOR"].default_value = 1.43
        bs.inputs["Diffuse Roughness"].default_value = 0.45

        uv = tree.nodes.new("ShaderNodeUVMap")
        uv.uv_map = PRINT_UV
        uv.location = (-780, 160)

        tex = tree.nodes.new("ShaderNodeTexImage")
        tex.image = image
        tex.extension = "EXTEND"
        tex.location = (-520, 160)
        links.new(uv.outputs["UV"], tex.inputs["Vector"])

        ng = bpy.data.node_groups.get("启林 37 · 纸张")
        if ng is not None:
            grp = tree.nodes.new("ShaderNodeGroup")
            grp.node_tree = ng
            grp.location = (-220, 120)
            grp.inputs[1].default_value = 0.74
            grp.inputs[2].default_value = 0.025
            tc = tree.nodes.new("ShaderNodeTexCoord")
            tc.location = (-520, -120)
            links.new(tex.outputs["Color"], grp.inputs[0])
            links.new(tc.outputs["Object"], grp.inputs[3])
            links.new(grp.outputs[0], bs.inputs["Base Color"])
            links.new(grp.outputs[1], bs.inputs["Roughness"])
            links.new(grp.outputs[2], bs.inputs["Normal"])
        else:
            links.new(tex.outputs["Color"], bs.inputs["Base Color"])
            bs.inputs["Roughness"].default_value = 0.74
        return mat


# ---------------------------------------------------------------------------
# 辅助：替换对象网格与清理旧子对象
# ---------------------------------------------------------------------------

def _replace_mesh(obj: bpy.types.Object, mesh: bpy.types.Mesh, origin: Vector | None = None):
    old_data = obj.data
    obj.data = mesh
    if origin is not None:
        obj.location = Vector(origin)
        obj.rotation_euler = (0.0, 0.0, 0.0)
        obj.scale = (1.0, 1.0, 1.0)
    if old_data is not None and old_data.users == 0:
        bpy.data.meshes.remove(old_data)


def _find_by_path(scene) -> dict[str, bpy.types.Object]:
    return {o[PATH]: o for o in scene.objects if PATH in o}


def _remove_obj(obj: bpy.types.Object):
    data = obj.data
    bpy.data.objects.remove(obj, do_unlink=True)
    if isinstance(data, bpy.types.Mesh) and data.users == 0:
        bpy.data.meshes.remove(data)


# ---------------------------------------------------------------------------
# 1. 消防红管 + 抱箍吊杆 + 沟槽卡箍法兰
# ---------------------------------------------------------------------------

def build_fire_pipe(parts: dict[str, bpy.types.Object], lib: MaterialLibrary) -> dict:
    pipe_obj = parts["消防管与绿植/消防红管"]
    # 移除旧的透明方片图面子对象，改由 12 段实体 3D 常春藤全面替代
    old_fig = parts.get("消防管与绿植/消防红管/图面")
    if old_fig is not None:
        _remove_obj(old_fig)

    mat_red = lib.make_finish(
        "消防管红漆", "烤漆", (0.49, 0.026, 0.024), roughness=0.27, metallic=0.04, bump_mm=0.015, coat=0.35
    )
    mat_galv = lib.make_finish(
        "镀锌管卡", "拉丝金属", (0.64, 0.66, 0.65), roughness=0.28, metallic=0.88, bump_mm=0.012
    )
    mat_gasket = lib.make_finish(
        "沟槽胶圈", "橡胶", (0.025, 0.027, 0.030), roughness=0.68, metallic=0.0, bump_mm=0.03
    )

    y_pipe = 2.080
    z_pipe = 2.660
    r_pipe = 0.024  # Ø 48 mm 烤漆消防钢管
    origin = Vector((0.875, y_pipe, z_pipe))
    mb = MeshBuilder("消防红管 · 精细管段与抱箍", origin)

    # 三跨同轴消防管段，精准避让立柱 A [-0.56, 0.01]、立柱 B [2.38, 2.97] 与东西外墙
    spans = [
        (-3.592, -0.566, 0.034),  # 西跨（西墙 -3.60 -> 立柱 A -0.56）
        (0.016, 2.374, 0.036),    # 中跨（立柱 A 0.01 -> 立柱 B 2.38）
        (2.976, 5.392, 0.0272),   # 东跨（立柱 B 2.97 -> 东墙 5.40；东展廊隔墙 y=2.05，法兰半径 <= 27.2mm）
    ]
    for x0, x1, r_flange in spans:
        mb.add_cylinder((x0, y_pipe, z_pipe), (x1, y_pipe, z_pipe), r_pipe, mat_red, sides=24, cap=True)
        # 两端穿墙/穿柱套管装饰法兰盘（距墙/柱保留 1.5–4 mm 微缝，严格零穿模）
        for x_end, inward in ((x0, 1.0), (x1, -1.0)):
            mb.add_cylinder(
                (x_end, y_pipe, z_pipe),
                (x_end + inward * 0.010, y_pipe, z_pipe),
                r_flange,
                mat_galv,
                sides=20,
                cap=True,
            )
            mb.add_cylinder(
                (x_end + inward * 0.010, y_pipe, z_pipe),
                (x_end + inward * 0.022, y_pipe, z_pipe),
                r_pipe + 0.0028,
                mat_galv,
                sides=20,
                cap=True,
            )
            # 朝向房间内侧 (+Y/+Z/-Z) 的法兰紧固螺栓头（绝不向 -Y 碰隔墙）
            for ang in (0.0, 0.55 * pi, -0.55 * pi):
                by = y_pipe + (r_flange - 0.003) * cos(ang)
                bz = z_pipe + (r_flange - 0.003) * sin(ang)
                if by >= 2.054:
                    mb.add_cylinder(
                        (x_end + inward * 0.008, by, bz),
                        (x_end + inward * 0.015, by, bz),
                        0.0028,
                        mat_galv,
                        sides=6,
                    )

    # 沟槽式管接头卡箍 + EPDM 橡胶垫圈 + 螺栓耳（5 处，含 66 号特写区 x=-1.20）
    couplings = [
        (-2.55, 0.030),
        (-1.20, 0.030),
        (1.19, 0.031),
        (3.75, 0.0272),
        (4.75, 0.0272),
    ]
    for xc, r_coup in couplings:
        # 居中 EPDM 黑色密封垫圈
        mb.add_cylinder((xc - 0.003, y_pipe, z_pipe), (xc + 0.003, y_pipe, z_pipe), r_pipe + 0.0020, mat_gasket, sides=20)
        # 两侧沟槽卡箍红色铸铁壳体（带中央加强筋）
        for sx in (-1.0, 1.0):
            mb.add_cylinder(
                (xc + sx * 0.003, y_pipe, z_pipe),
                (xc + sx * 0.018, y_pipe, z_pipe),
                r_coup,
                mat_red,
                sides=20,
            )
            mb.add_cylinder(
                (xc + sx * 0.018, y_pipe, z_pipe),
                (xc + sx * 0.022, y_pipe, z_pipe),
                r_pipe + 0.0022,
                mat_red,
                sides=20,
            )
        # 卡箍锁紧耳与螺栓螺母（置于 +Y 前侧与 -Z 底部，既真实又完全避开后方隔墙与梁底）
        for ear_y, ear_z, rot_a in ((r_coup + 0.005, 0.0, 0.0), (0.0, -(r_coup + 0.005), 0.5 * pi)):
            mb.add_box(
                (xc, y_pipe + ear_y, z_pipe + ear_z),
                (0.028, 0.010, 0.012),
                mat_red,
                rot=_rot_x(rot_a),
                bevel=0.0012,
            )
            mb.add_cylinder(
                (xc - 0.020, y_pipe + ear_y, z_pipe + ear_z),
                (xc + 0.020, y_pipe + ear_y, z_pipe + ear_z),
                0.0032,
                mat_galv,
                sides=6,
            )

    # U 型金属管卡抱箍 + 横栓 + M10 吊杆 + 梁底膨胀底座（9 处，连至前横梁底 z=2.720，止于 2.719 零穿模）
    hangers = [-3.20, -2.00, -0.82, 0.45, 1.20, 1.95, 3.30, 4.18, 5.00]
    for xh in hangers:
        is_east = xh > 2.95
        r_strap = 0.0256 if is_east else 0.0268
        # 下部 U 型圆弧抱箍（底部半圆 + 向上延展至顶部横栓）
        mb.add_torus_arc(
            (xh, y_pipe, z_pipe),
            X_AXIS,
            r_strap,
            0.0024,
            mat_galv,
            start_angle=-0.92 * pi,
            end_angle=0.05 * pi,
            major_seg=18,
            minor_seg=6,
            cap=True,
            start_dir=Y_AXIS,
        )
        # 抱箍顶部双竖耳（y 侧略偏向 +Y，东跨严格控制在 y >= 2.054）
        y_left = y_pipe - (0.024 if is_east else 0.026)
        y_right = y_pipe + 0.027
        for yy in (y_left, y_right):
            mb.add_box((xh, yy, z_pipe + 0.016), (0.012, 0.0032, 0.032), mat_galv, bevel=0.0005)
        # 上部倒 U 马鞍轭横梁 + 贯穿横螺栓
        mb.add_box((xh, 0.5 * (y_left + y_right), z_pipe + 0.032), (0.014, (y_right - y_left) + 0.006, 0.004), mat_galv, bevel=0.0006)
        mb.add_cylinder(
            (xh, y_left - 0.005, z_pipe + 0.024),
            (xh, y_right + 0.007, z_pipe + 0.024),
            0.0030,
            mat_galv,
            sides=6,
        )
        # M10 镀锌垂直吊杆 + 上下调节六角螺母 + 紧贴主梁底面 (z=2.720) 的金属膨胀底座
        mb.add_cylinder((xh, y_pipe, z_pipe + 0.032), (xh, y_pipe, 2.717), 0.0045, mat_galv, sides=10)
        mb.add_cylinder((xh, y_pipe, z_pipe + 0.034), (xh, y_pipe, z_pipe + 0.041), 0.0078, mat_galv, sides=6)
        mb.add_cylinder((xh, y_pipe, 2.708), (xh, y_pipe, 2.714), 0.0078, mat_galv, sides=6)
        # 梁底底座垫片：东跨宽度缩至 38 mm 保证 y_min >= 2.061 > 2.050
        mb.add_box((xh, y_pipe + 0.004, 2.7165), (0.046, 0.038, 0.0045), mat_galv, bevel=0.0006)

    mesh = mb.build_mesh(recalc_normals=True)
    _replace_mesh(pipe_obj, mesh, origin)
    return {"verts": len(mesh.vertices), "polys": len(mesh.polygons)}


# ---------------------------------------------------------------------------
# 2. 12 段高仿真 3D 常春藤（`消防管与绿植/垂藤 01..12`）
# ---------------------------------------------------------------------------

def _build_ivy_leaf_local(length: float, width: float, arch: float, v_fold: float, asym: float) -> tuple[np.ndarray, list[tuple[int, ...]], np.ndarray]:
    """生成单片真实三裂常春藤叶片局部网格（+Y 为叶柄至叶尖方向，+Z 为叶面法向）。

    结构特征：
    - 心形微凹叶基（base notch）
    - 左右明显侧裂尖角（side lobes）与叶窦收腰（sinus）
    - 细长主裂叶尖（central apex）
    - 沿中脉 V 形微折（v_fold）+ 沿叶长自然向下弓弯（arch）+ 侧翼轻微波浪卷曲
    返回：(局部顶点数组 (N,3), 四边形/三角形面列表, 叶脉权重 (N,))
    """
    # 沿叶长方向 6 行截面：(v_pos 相对叶长, 半宽比例, 侧向弯折高度系数, 叶尖偏移)
    # 真实常春藤轮廓：基部微宽心形 -> 侧裂突出最宽 -> 裂窦内收 -> 主裂渐尖
    rows_spec = [
        (0.00, 0.000, 0.00),  # 0: 叶柄汇合点（心形凹口底）
        (0.14, 0.360, 0.10),  # 1: 心形叶耳展开
        (0.36, 0.520, 0.25),  # 2: 左右侧裂叶尖（最宽处）
        (0.54, 0.310, 0.14),  # 3: 侧裂与主裂之间的叶窦收腰
        (0.76, 0.235, 0.08),  # 4: 主裂中段
        (1.00, 0.000, 0.00),  # 5: 主裂叶尖
    ]

    verts = []
    vein_w = []
    # 行 0（叶柄连接中心点）
    verts.append([0.0, 0.0, 0.0])
    vein_w.append(0.55)

    # 中间 4 行（每行 5 个点：左缘、左中、中脉、右中、右缘）
    for r_idx in range(1, 5):
        t, half_w, side_curl = rows_spec[r_idx]
        y_center = t * length
        w_l = width * half_w * (1.0 + asym)
        w_r = width * half_w * (1.0 - asym)
        # 沿叶长自然向下弓弯（二次+三次弧线）
        z_arch = -arch * length * (t ** 1.75)
        # 左右边缘在心形基部略向后缩形成心形缺口，在侧裂尖处略向前挑
        y_edge_shift = -0.055 * length if r_idx == 1 else (0.03 * length if r_idx == 2 else 0.0)
        xs = [-w_l, -0.48 * w_l, 0.0, 0.48 * w_r, w_r]
        ys = [
            y_center + y_edge_shift,
            y_center + 0.35 * y_edge_shift,
            y_center,
            y_center + 0.35 * y_edge_shift,
            y_center + y_edge_shift,
        ]
        # 中脉略微下凹，两侧叶肉呈 V 形抬起后再于叶缘轻微垂卷
        zs = [
            z_arch + v_fold * width * 0.42 - side_curl * 0.08 * width,
            z_arch + v_fold * width * 0.30,
            z_arch,
            z_arch + v_fold * width * 0.30,
            z_arch + v_fold * width * 0.42 + side_curl * 0.06 * width,
        ]
        vw = [0.0, 0.14, 0.48 * (1.0 - 0.55 * t), 0.14, 0.0]
        for x, y, z, wv in zip(xs, ys, zs, vw):
            verts.append([x, y, z])
            vein_w.append(wv)

    # 行 5（主裂尖端）
    verts.append([asym * 0.06 * width, length, -arch * length * 1.05])
    vein_w.append(0.08)

    # 索引规划：
    # 0 = 基点；行1: 1..5；行2: 6..10；行3: 11..15；行4: 16..20；尖端: 21
    faces = []
    # 基部扇形连接（4 个三角形无退化）
    for c in range(4):
        faces.append((0, 1 + c + 1, 1 + c))
    # 中间三带四边形网格（每带 4 个四边面）
    for band in range(3):
        r0 = 1 + band * 5
        r1 = r0 + 5
        for c in range(4):
            faces.append((r0 + c, r0 + c + 1, r1 + c + 1, r1 + c))
    # 尖端扇形收束（4 个三角形）
    for c in range(4):
        faces.append((16 + c, 16 + c + 1, 21))

    return np.asarray(verts, dtype=np.float64), faces, np.asarray(vein_w, dtype=np.float64)  # 返回叶片局部坐标张量、面拓扑与叶脉权重


def _clamp_point_to_zone(pt: np.ndarray, zone: dict) -> np.ndarray:
    """将单点软限制在所属跨段的安全包络内（避墙、避柱、避梁、避空调）。"""
    out = pt.copy()
    out[0] = np.clip(out[0], zone["x_min"], zone["x_max"])  # 限制 X 坐标在当前跨段净空内
    out[1] = np.clip(out[1], zone["y_min"], zone["y_max"])  # 限制 Y 坐标避开南北展廊隔墙
    out[2] = np.clip(out[2], zone["z_min"], zone["z_max"])  # 限制 Z 坐标避开主梁底面与最低垂限
    if zone.get("ac_avoid") and out[0] > 5.125 and out[1] > 2.138 and out[2] > 2.648:
        out[1] = 2.138
    return out


def _shift_leaf_into_zone(verts: np.ndarray, zone: dict) -> np.ndarray:
    """整体平移叶片所有顶点进入安全区，绝不压扁或扭曲叶片几何形状。"""
    shift = np.zeros(3, dtype=np.float64)  # 初始化三维整体平移补偿向量
    mn = verts.min(axis=0)  # 计算叶片包围盒最小角点
    mx = verts.max(axis=0)  # 计算叶片包围盒最大角点
    if mn[0] < zone["x_min"]:
        shift[0] += zone["x_min"] - mn[0]
    elif mx[0] > zone["x_max"]:
        shift[0] -= mx[0] - zone["x_max"]
    if mn[1] < zone["y_min"]:
        shift[1] += zone["y_min"] - mn[1]
    elif mx[1] > zone["y_max"]:
        shift[1] -= mx[1] - zone["y_max"]
    if mn[2] < zone["z_min"]:
        shift[2] += zone["z_min"] - mn[2]
    elif mx[2] > zone["z_max"]:
        shift[2] -= mx[2] - zone["z_max"]
    shifted = verts + shift[None, :]  # 对叶片全部顶点执行刚体平移
    if zone.get("ac_avoid"):
        # 避开东墙空调 (x>=5.15, y>=2.15, z>=2.66)
        hit = (shifted[:, 0] > 5.135) & (shifted[:, 1] > 2.138) & (shifted[:, 2] > 2.648)
        if np.any(hit):  # 判断是否存在任意顶点落入东墙空调禁入区
            dy = float(shifted[hit, 1].max() - 2.136)
            shifted = shifted - np.array([0.0, dy, 0.0], dtype=np.float64)  # 沿 -Y 平移叶片避开东墙空调
    return shifted


def build_ivy_vines(parts: dict[str, bpy.types.Object], lib: MaterialLibrary) -> dict:
    """打造 12 段自然缠绕与垂落的 3D 实体常春藤（彻底替换旧折线与透明方片）。"""
    mat_leaf = lib.make_ivy_leaf()
    mat_stem = lib.make_finish(
        "常春藤藤蔓", "叶片", (0.044, 0.088, 0.028), roughness=0.56, metallic=0.0, bump_mm=0.035, subsurface=0.08
    )

    y_pipe = 2.080
    z_pipe = 2.660

    # 12 段垂藤跨段分布（每跨 4 段，严格避开立柱 A [-0.56, 0.01] 与立柱 B [2.38, 2.97]）
    west_zone = {"x_min": -3.588, "x_max": -0.570, "y_min": 2.036, "y_max": 2.275, "z_min": 2.368, "z_max": 2.712, "ac_avoid": False}
    mid_zone = {"x_min": 0.018, "x_max": 2.370, "y_min": 1.892, "y_max": 2.275, "z_min": 2.368, "z_max": 2.712, "ac_avoid": False}
    east_zone = {"x_min": 2.980, "x_max": 5.388, "y_min": 2.056, "y_max": 2.275, "z_min": 2.368, "z_max": 2.712, "ac_avoid": True}

    segments = []
    # 西跨 4 段（略微首尾搭接 2 cm 形成视觉连续感）
    w_xs = np.linspace(-3.56, -0.59, 5)  # 等分西跨长度生成 4 段起止 X 边界
    for k in range(4):
        segments.append((float(w_xs[k]) - (0.015 if k > 0 else 0.0), float(w_xs[k + 1]) + (0.015 if k < 3 else 0.0), west_zone))
    # 中跨 4 段
    m_xs = np.linspace(0.035, 2.355, 5)  # 等分中跨长度生成 4 段起止 X 边界
    for k in range(4):
        segments.append((float(m_xs[k]) - (0.015 if k > 0 else 0.0), float(m_xs[k + 1]) + (0.015 if k < 3 else 0.0), mid_zone))
    # 东跨 4 段
    e_xs = np.linspace(2.995, 5.365, 5)  # 等分东跨长度生成 4 段起止 X 边界
    for k in range(4):
        segments.append((float(e_xs[k]) - (0.015 if k > 0 else 0.0), float(e_xs[k + 1]) + (0.015 if k < 3 else 0.0), east_zone))

    total_verts = 0
    total_polys = 0
    total_leaves = 0

    for idx in range(12):
        bp = f"消防管与绿植/垂藤 {idx + 1:02d}"
        vine_obj = parts[bp]
        old_fig = parts.get(bp + "/图面")
        if old_fig is not None:
            _remove_obj(old_fig)

        x0, x1, zone = segments[idx]
        rng = random.Random(3701 + idx * 97)
        origin = Vector((0.5 * (x0 + x1), y_pipe, z_pipe - 0.06))
        mb = MeshBuilder(f"垂藤 {idx + 1:02d} · 实体常春藤", origin)
        span_len = x1 - x0
        tight_back = zone["y_min"] > 2.02  # 西跨与东跨后侧有展廊隔墙

        def add_leaf_at(anchor: np.ndarray, grow_dir: np.ndarray, length: float, width: float, youth: float):
            nonlocal total_leaves
            # 先算一段弯曲叶柄（12–22 mm），连接到主藤/分枝
            petiole_len = rng.uniform(0.012, 0.022)
            gd = grow_dir / max(float(np.linalg.norm(grow_dir)), 1e-8)  # 归一化叶片伸展主方向
            # 叶柄略向重力偏转
            p_mid = anchor + gd * (0.55 * petiole_len) + np.array([0.0, 0.0, -0.003], dtype=np.float64)  # 叶柄中点微下垂
            p_tip = anchor + gd * petiole_len + np.array([0.0, 0.0, -0.005], dtype=np.float64)  # 叶柄末端连接叶基点
            p_mid = _clamp_point_to_zone(p_mid, zone)
            p_tip = _clamp_point_to_zone(p_tip, zone)

            arch = rng.uniform(0.16, 0.34)
            v_fold = rng.uniform(0.14, 0.26)
            asym = rng.uniform(-0.10, 0.10)
            lv_local, l_faces, vein_w = _build_ivy_leaf_local(length, width, arch, v_fold, asym)

            # 构造叶片三维朝向标架：叶长轴 +Y 沿叶片朝向，叶面法向 +Z 倾向斜上方/+Y 迎光面
            leaf_y = gd + np.array([rng.uniform(-0.22, 0.22), rng.uniform(-0.15, 0.25), rng.uniform(-0.45, -0.08)], dtype=np.float64)  # 添加自然随机垂角与偏转
            leaf_y = leaf_y / max(float(np.linalg.norm(leaf_y)), 1e-8)  # 归一化叶长方向向量
            # 期望叶面朝向（优先朝向房间内侧 +Y 与上方 +Z，带随机滚动）
            roll = rng.uniform(-0.65, 0.65)
            up_hint = np.array([sin(roll) * 0.35, 0.68 if tight_back else rng.uniform(-0.55, 0.75), 0.72], dtype=np.float64)  # 叶片迎光法向参考
            leaf_x = np.cross(leaf_y, up_hint)  # 叉积得到叶宽横轴
            if float(np.linalg.norm(leaf_x)) < 1e-5:  # 检查是否共线
                leaf_x = np.cross(leaf_y, np.array([1.0, 0.0, 0.0], dtype=np.float64))  # 共线兜底横轴
            leaf_x = leaf_x / max(float(np.linalg.norm(leaf_x)), 1e-8)  # 归一化叶宽横轴
            leaf_z = np.cross(leaf_x, leaf_y)  # 叉积得到精确叶面法向
            rot_m = np.column_stack([leaf_x, leaf_y, leaf_z])  # 组装 3×3 局部到世界旋转矩阵

            lv_world = p_tip[None, :] + lv_local @ rot_m.T  # 将局部叶片顶点经矩阵乘法变换到世界空间
            lv_world_safe = _shift_leaf_into_zone(lv_world, zone)
            # 若叶片整体平移了，叶柄末端同步跟随以保持真实相连不悬空
            actual_tip = lv_world_safe[0]
            actual_mid = 0.5 * (anchor + actual_tip) + np.array([0.0, 0.0, -0.002], dtype=np.float64)  # 更新叶柄中点与叶基精确对接
            actual_mid = _clamp_point_to_zone(actual_mid, zone)

            mb.add_tube_path(
                [anchor, actual_mid, actual_tip],
                [0.0014, 0.0011, 0.0009],
                mat_stem,
                sides=4,
                cap=False,
                v_color=(0.15, 0.0, 0.0, 1.0),
            )
            # 顶点颜色：R 通道控制嫩绿/深绿，G 通道控制叶脉亮线
            tone = float(np.clip(youth + rng.uniform(-0.18, 0.18), 0.02, 0.98))  # 计算该叶片基础绿阶并截断在 [0.02, 0.98]
            v_cols = [(tone, float(vw), 0.0, 1.0) for vw in vein_w]
            mb.add_mesh_data(lv_world_safe, l_faces, mat_leaf, smooth=True, v_colors=v_cols)
            total_leaves += 1

        # (A) 两根交织螺旋主藤（绕消防红管柔顺缠绕，后侧靠墙时自然贴管上沿绕过）
        for strand in range(2):
            n_ctrl = 11
            xs = np.linspace(x0, x1, n_ctrl)  # 沿当前段长度等分生成主藤控制点 X 坐标
            phase0 = idx * 1.47 + strand * pi * 0.85 + rng.uniform(-0.4, 0.4)
            turns = rng.uniform(1.35, 1.95)
            ctrl = []
            for j, xx in enumerate(xs):
                u = j / (n_ctrl - 1)
                ang = phase0 + turns * tau * u
                rad = rng.uniform(0.032, 0.044)
                dy = rad * cos(ang)
                dz = rad * sin(ang)
                # 若靠后展廊隔墙，把后侧藤条柔和导引到管顶或前下方，绝不碰墙
                if tight_back and (y_pipe + dy) < zone["y_min"] + 0.010:
                    dy = (zone["y_min"] + 0.012) - y_pipe + abs(dy) * 0.25
                    dz = -abs(dz) * 0.85 - 0.008
                # 柔顺自然垂腹感（段中略下垂 10–25 mm）
                sag = -rng.uniform(0.010, 0.026) * sin(pi * u) ** 1.3
                pt = np.array([xx, y_pipe + dy, z_pipe + dz + sag], dtype=np.float64)  # 构造主藤控制点三维向量
                ctrl.append(_clamp_point_to_zone(pt, zone))

            path = _catmull_rom(ctrl, steps=3)
            r_main = np.linspace(0.0026, 0.0020, len(path))  # 主藤平滑渐变半径
            mb.add_tube_path(path, r_main, mat_stem, sides=6, cap=True, v_color=(0.12, 0.0, 0.0, 1.0))

            # 沿主藤每隔节点长出丰满错落的大中型常春藤叶片
            n_nodes = 14 if strand == 0 else 11
            sample_ids = np.linspace(1, len(path) - 2, n_nodes).astype(int)  # 均匀抽取主藤生叶节点索引
            for k_idx, pid in enumerate(sample_ids):
                anchor = path[pid]
                # 朝向多偏向 +Y（室内走廊方向）与斜下方，中跨可双侧舒展
                if tight_back:
                    dir_y = rng.uniform(0.35, 1.05)
                else:
                    dir_y = rng.choice([-1.0, 1.0]) * rng.uniform(0.45, 1.0)
                dir_x = rng.uniform(-0.55, 0.55)
                dir_z = rng.uniform(-0.75, 0.22)
                grow_dir = np.array([dir_x, dir_y, dir_z], dtype=np.float64)  # 组合叶片自然伸展方向
                l_len = rng.uniform(0.056, 0.090)
                l_wid = l_len * rng.uniform(0.84, 0.98)
                youth = rng.uniform(0.18, 0.62)
                add_leaf_at(anchor, grow_dir, l_len, l_wid, youth)

        # (B) 5 条粗细渐变自然垂落分枝（每条长 0.11–0.24 m，从主藤垂挂并挂满嫩叶）
        n_drapes = 5
        for d in range(n_drapes):
            u_pos = (d + 0.5 + rng.uniform(-0.28, 0.28)) / n_drapes
            u_pos = max(0.06, min(0.94, u_pos))
            bx = x0 + u_pos * span_len
            # 分枝起点位于管前下方（中跨可在前后交替垂落）
            if tight_back:
                by = y_pipe + rng.uniform(0.025, 0.065)
            else:
                by = y_pipe + rng.choice([-1.0, 1.0]) * rng.uniform(0.032, 0.070)
            bz = z_pipe - rng.uniform(0.018, 0.036)
            drop = rng.uniform(0.115, 0.235)
            sway_x = rng.uniform(-0.065, 0.065)
            sway_y = rng.uniform(0.025, 0.085) if tight_back else rng.uniform(-0.075, 0.085)

            d_ctrl = []
            for s_i in range(5):
                f_t = s_i / 4.0
                px = bx + sway_x * (f_t ** 1.2) + 0.015 * sin(f_t * pi * 1.6 + d)
                py = by + sway_y * sin(f_t * pi * 0.72)
                pz = bz - drop * (f_t ** 1.15)
                d_ctrl.append(_clamp_point_to_zone(np.array([px, py, pz], dtype=np.float64), zone))  # 构造垂蔓控制点并安全钳制
            d_path = _catmull_rom(d_ctrl, steps=3)
            r_drape = np.linspace(0.0020, 0.0008, len(d_path))  # 垂落分枝从基部到梢端自然变细
            mb.add_tube_path(d_path, r_drape, mat_stem, sides=5, cap=True, v_color=(0.35, 0.0, 0.0, 1.0))

            # 沿垂枝交替生长 7–8 片叶片，末端为较小的嫩绿新叶
            n_dleaves = rng.randint(7, 8)
            d_ids = np.linspace(1, len(d_path) - 1, n_dleaves).astype(int)  # 沿垂枝路径抽取叶片附着节点
            for li, pid in enumerate(d_ids):
                f_t = li / max(n_dleaves - 1, 1)
                anchor = d_path[pid]
                side_sign = 1.0 if (li + d) % 2 == 0 else -1.0
                dir_x = side_sign * rng.uniform(0.45, 0.90)
                dir_y = rng.uniform(0.30, 0.95) if tight_back else rng.uniform(-0.65, 0.85)
                dir_z = rng.uniform(-0.85, -0.25)
                grow_dir = np.array([dir_x, dir_y, dir_z], dtype=np.float64)  # 垂枝叶片偏向斜下与外展
                # 越靠近梢端叶片越小越嫩绿
                scale = 1.0 - 0.44 * f_t
                l_len = rng.uniform(0.058, 0.080) * scale
                l_wid = l_len * rng.uniform(0.86, 0.98)
                youth = 0.35 + 0.58 * f_t
                add_leaf_at(anchor, grow_dir, l_len, l_wid, youth)

        mesh = mb.build_mesh(recalc_normals=False, create_leaf_attr=True)
        _replace_mesh(vine_obj, mesh, origin)
        total_verts += len(mesh.vertices)
        total_polys += len(mesh.polygons)

    return {"segments": 12, "leaves": total_leaves, "verts": total_verts, "polys": total_polys}


# ---------------------------------------------------------------------------
# 3. 两面丝绒金穗锦旗（`后墙收纳/北墙锦旗`、`后钢架/架侧锦旗`）
# ---------------------------------------------------------------------------

def _pennant_bottom_z(u_norm: float, z_top: float, z_corner: float, z_tip: float) -> float:
    """计算锦旗盾形底部轮廓高度（u_norm ∈ [-1, 1]，中央 0 为盾尖）。"""
    a = abs(u_norm)
    # 两侧柔和微凹弧线汇向中央尖角（真实中国传统锦旗盾底）
    return z_tip + (z_corner - z_tip) * (a ** 0.82)


def _pennant_drape_offset(u_norm: float, v_norm: float, seed: float) -> float:
    """柔顺垂坠微弧褶皱偏移（沿旗面法向正方向为凸出，v_norm=1 为顶杆，v_norm=0 为底边）。"""
    hang = max(0.0, 1.0 - v_norm) ** 1.35
    # 顶部受横杆平直固定，越往下产生柔和的 2–3 道纵向自然垂褶 + 边缘轻微内卷
    wave = 0.0052 * sin(pi * 1.5 * u_norm + seed) + 0.0024 * cos(pi * 3.0 * u_norm - 0.6 * seed)
    edge_curl = -0.0030 * (u_norm ** 4)
    belly = 0.0025 * sin(pi * hang) * (1.0 - u_norm * u_norm)
    return hang * (wave + edge_curl) + belly


def _build_one_pennant(
    flag_obj: bpy.types.Object,
    fig_obj: bpy.types.Object | None,
    lib: MaterialLibrary,
    *,
    center_u: float,
    plane_pos: float,
    z_top: float,
    z_corner: float,
    z_tip: float,
    half_w: float,
    facing: str,  # "-Y" (北墙锦旗) 或 "+X" (架侧锦旗)
    seed: float,
    extra_corner_tassel: bool = False,
) -> dict:
    mat_velvet = lib.make_finish(
        "锦旗暗红丝绒",
        "绸面",
        (0.142, 0.011, 0.017),
        roughness=0.78,
        metallic=0.0,
        bump_mm=0.055,
        sheen=0.68,
        sheen_rough=0.40,
    )
    mat_tassel = lib.make_finish(
        "锦旗金穗",
        "绸面",
        (0.78, 0.54, 0.075),
        roughness=0.38,
        metallic=0.16,
        bump_mm=0.035,
        sheen=0.55,
        sheen_rough=0.35,
    )
    mat_gold = lib.make_finish(
        "锦旗葫芦金杆",
        "抛光金属",
        (0.88, 0.65, 0.17),
        roughness=0.20,
        metallic=0.90,
        bump_mm=0.008,
    )

    if facing == "-Y":
        # u 轴 = +X，法向 = -Y（背墙在 y=8.80）
        u_dir = X_AXIS
        n_dir = -Y_AXIS
        base_center = Vector((center_u, plane_pos, z_tip))
        def to_world(u_m: float, n_m: float, z_m: float) -> Vector:
            return Vector((center_u + u_m, plane_pos - n_m, z_m))
    else:
        # u 轴 = +Y，法向 = +X（钢架在 x<=-3.140）
        u_dir = Y_AXIS
        n_dir = X_AXIS
        base_center = Vector((plane_pos, center_u, z_tip))
        def to_world(u_m: float, n_m: float, z_m: float) -> Vector:
            return Vector((plane_pos + n_m, center_u + u_m, z_m))

    mb = MeshBuilder(f"{flag_obj.name} · 丝绒金穗精细旗", base_center)

    # 1. 双面实体柔顺褶皱丝绒旗面（24×28 细分）
    nu, nv = 24, 28
    thick = 0.0032
    us = np.linspace(-1.0, 1.0, nu + 1)  # 旗面横向归一化参数 [-1, 1]
    vs = np.linspace(0.0, 1.0, nv + 1)  # 旗面纵向归一化参数 [0, 1]

    front_grid = []
    back_grid = []
    for iv, v in enumerate(vs):
        f_row = []
        b_row = []
        for iu, u in enumerate(us):
            zb = _pennant_bottom_z(float(u), z_top, z_corner, z_tip)
            z_val = zb + float(v) * (z_top - zb)
            off = _pennant_drape_offset(float(u), float(v), seed)
            f_row.append(to_world(float(u) * half_w, off + 0.5 * thick, z_val))
            b_row.append(to_world(float(u) * half_w, off - 0.5 * thick, z_val))
        front_grid.append(f_row)
        back_grid.append(b_row)

    # 组装封闭实体旗面网格
    f_verts = [p for row in front_grid for p in row]
    b_verts = [p for row in back_grid for p in row]
    n_grid = (nu + 1) * (nv + 1)
    velvet_verts = f_verts + b_verts
    velvet_faces = []
    stride = nu + 1
    for iv in range(nv):
        for iu in range(nu):
            a = iv * stride + iu
            b = a + 1
            c = a + stride + 1
            d = a + stride
            velvet_faces.append((a, b, c, d))
            velvet_faces.append((n_grid + d, n_grid + c, n_grid + b, n_grid + a))
    # 四周封边
    for iu in range(nu):
        # 底边 (iv=0)
        a, b = iu, iu + 1
        velvet_faces.append((a, n_grid + a, n_grid + b, b))
        # 顶边 (iv=nv)
        a2, b2 = nv * stride + iu, nv * stride + iu + 1
        velvet_faces.append((a2, b2, n_grid + b2, n_grid + a2))
    for iv in range(nv):
        # 左边 (iu=0)
        a, d = iv * stride, (iv + 1) * stride
        velvet_faces.append((a, d, n_grid + d, n_grid + a))
        # 右边 (iu=nu)
        b, c = iv * stride + nu, (iv + 1) * stride + nu
        velvet_faces.append((b, n_grid + b, n_grid + c, c))
    mb.add_mesh_data(velvet_verts, velvet_faces, mat_velvet, smooth=True)

    # 2. 顶部金黄穿杆袖套 + 顶部镀金横杆 + 两端精细旋转车削葫芦头 + 编织挂绳
    rod_z = z_top + 0.010
    rod_half = half_w + 0.028
    # 金黄缎面穿杆袖套
    mb.add_cylinder(to_world(-half_w - 0.002, 0.0, rod_z), to_world(half_w + 0.002, 0.0, rod_z), 0.0085, mat_tassel, sides=16)
    # 镀金横杆本体
    mb.add_cylinder(to_world(-rod_half, 0.0, rod_z), to_world(rod_half, 0.0, rod_z), 0.0062, mat_gold, sides=18)
    # 葫芦头车削剖面 (沿杆外伸 28 mm)
    gourd_profile = [
        (0.000, 0.0068),
        (0.003, 0.0082),  # 底座领环
        (0.005, 0.0060),  # 颈口
        (0.011, 0.0118),  # 葫芦大圆肚
        (0.016, 0.0095),
        (0.0185, 0.0052),  # 葫芦细束腰
        (0.0225, 0.0084),  # 葫芦上圆头
        (0.0265, 0.0046),
        (0.0295, 0.0018),  # 尖顶收珠
    ]
    for sgn in (-1.0, 1.0):
        mb.add_lathe(to_world(sgn * rod_half, 0.0, rod_z), u_dir * sgn, gourd_profile, mat_gold, sides=16)

    # 顶部人字形金色编织挂绳 + 墙钉/挂钮
    apex_z = rod_z + 0.068
    hook_pt = to_world(0.0, -0.003, apex_z)
    for sgn in (-1.0, 1.0):
        rope_pts = [
            to_world(sgn * (rod_half - 0.006), 0.0, rod_z + 0.004),
            to_world(sgn * (rod_half * 0.55), -0.001, rod_z + 0.036),
            hook_pt,
        ]
        mb.add_tube_path(_catmull_rom(rope_pts, steps=3), 0.0018, mat_tassel, sides=6)
    # 小黄铜挂钉头（紧贴墙/架侧，不穿入背景）
    mb.add_cylinder(to_world(0.0, -0.006, apex_z), to_world(0.0, 0.003, apex_z), 0.0042, mat_gold, sides=12)

    # 3. 沿左右侧边及盾形底边的立体金色编织镶边滚绳 + 密实立体金色流苏穗边
    rng = random.Random(int(seed * 1000))
    border_pts = []
    # 左边从上到下
    for iv in range(nv, -1, -1):
        border_pts.append(front_grid[iv][0])
    # 底边从左到右
    for iu in range(1, nu + 1):
        border_pts.append(front_grid[0][iu])
    # 右边从下到上
    for iv in range(1, nv + 1):
        border_pts.append(front_grid[iv][nu])
    # 沿内缘加一条精致的金色滚边编绳
    mb.add_tube_path(border_pts, 0.0036, mat_tassel, sides=6, cap=True)

    # 立体独立金色流苏垂穗束（彻底取代锯齿平面！）
    def add_tassel_strand(root_pt: Vector, length: float, out_u: float, phase: float):
        # 每束流苏由略带自然微摆的 5 边渐细垂丝锥束构成（4 段控制点，极富立体层次）
        sway_n = rng.uniform(-0.0022, 0.0028)
        sway_u = out_u * 0.0055 + rng.uniform(-0.0018, 0.0018)
        pts = [
            root_pt,
            root_pt + u_dir * (sway_u * 0.45) + n_dir * (sway_n * 0.5) - Z_AXIS * (length * 0.38),
            root_pt + u_dir * (sway_u * 0.85) + n_dir * sway_n - Z_AXIS * (length * 0.74),
            root_pt + u_dir * sway_u + n_dir * (sway_n * 0.7) - Z_AXIS * length,
        ]
        # 确保北墙锦旗流苏底部不低于 1.388（避让六格木柜顶书堆与器材堆 3）
        if facing == "-Y":
            min_z = 1.3885
            if pts[-1].z < min_z:
                scale_z = max(0.35, (root_pt.z - min_z) / max(root_pt.z - pts[-1].z, 1e-4))
                pts = [Vector((p.x, p.y, root_pt.z - (root_pt.z - p.z) * scale_z)) for p in pts]
        mb.add_tube_path(pts, [0.0024, 0.0020, 0.0015, 0.0008], mat_tassel, sides=5, cap=True)

    # 左右两侧垂直边密排流苏（每侧 46 束，略向外展并自然下垂）
    tassel_count = 0
    for sgn in (-1.0, 1.0):
        n_side = 44
        for k in range(n_side):
            v = k / (n_side - 1)
            zb = _pennant_bottom_z(sgn, z_top, z_corner, z_tip)
            z_val = zb + v * (z_top - zb - 0.008)
            off = _pennant_drape_offset(sgn, v, seed)
            root = to_world(sgn * (half_w + 0.004), off, z_val)
            add_tassel_strand(root, rng.uniform(0.032, 0.042), sgn, k * 0.3)
            tassel_count += 1

    # 盾形底边密排流苏（58 束，沿 V 形底边密集排列）
    n_bot = 58
    for k in range(n_bot):
        u = -1.0 + 2.0 * k / (n_bot - 1)
        zb = _pennant_bottom_z(u, z_top, z_corner, z_tip)
        off = _pennant_drape_offset(u, 0.0, seed)
        root = to_world(u * half_w, off, zb - 0.002)
        t_len = rng.uniform(0.034, 0.043) if facing != "-Y" else rng.uniform(0.030, 0.036)
        add_tassel_strand(root, t_len, 0.15 * u, k * 0.25)
        tassel_count += 1

    # 北墙锦旗按实拍（16_studio_north_door_clock）在左上角挂杆端加一束略长垂穗饰流苏
    if extra_corner_tassel:
        for t_i in range(7):
            ang = tau * t_i / 7.0
            r_pt = to_world(-half_w - 0.012 + 0.004 * cos(ang), 0.004 * sin(ang), rod_z - 0.006)
            add_tassel_strand(r_pt, rng.uniform(0.14, 0.17), -0.25, t_i)
            tassel_count += 1

    mesh = mb.build_mesh(recalc_normals=True)
    _replace_mesh(flag_obj, mesh, base_center)

    # 4. 同步弯曲 `图面` 子对象（完整保留原材质、prints.png 与 `印刷版面` UV）
    if fig_obj is not None:
        old_me = fig_obj.data
        old_mats = list(old_me.materials)
        uv_layer = old_me.uv_layers.get(PRINT_UV) or (old_me.uv_layers[0] if old_me.uv_layers else None)
        if uv_layer is not None and len(old_me.polygons) >= 1:
            # 读取原图面世界坐标边界与 UV 边界，精确双线性插值
            poly0 = old_me.polygons[0]
            w_pts = [fig_obj.matrix_world @ old_me.vertices[vi].co for vi in poly0.vertices]
            uv_pts = [uv_layer.data[li].uv.copy() for li in poly0.loop_indices]

            # 找出原矩形的四个角点 (u_min/max, z_min/max)
            u_coords = [p.x if facing == "-Y" else p.y for p in w_pts]
            z_coords = [p.z for p in w_pts]
            u_lo, u_hi = min(u_coords), max(u_coords)
            z_lo, z_hi = min(z_coords), max(z_coords)
            uv_u_lo = min(uv.x for uv in uv_pts)
            uv_u_hi = max(uv.x for uv in uv_pts)
            uv_v_lo = min(uv.y for uv in uv_pts)
            uv_v_hi = max(uv.y for uv in uv_pts)

            # 按 16×22 细分生成与丝绒旗面完全同步弯曲的图面网格
            fnu, fnv = 16, 22
            f_verts = []
            f_uv_grid = []
            for j in range(fnv + 1):
                fv = j / fnv
                z_val = z_lo + fv * (z_hi - z_lo)
                uv_v = uv_v_lo + fv * (uv_v_hi - uv_v_lo)
                for i in range(fnu + 1):
                    fu = i / fnu
                    u_abs = u_lo + fu * (u_hi - u_lo)
                    u_rel = (u_abs - center_u) / half_w
                    zb = _pennant_bottom_z(u_rel, z_top, z_corner, z_tip)
                    v_flag = max(0.0, min(1.0, (z_val - zb) / max(z_top - zb, 1e-4)))
                    off = _pennant_drape_offset(u_rel, v_flag, seed) + 0.5 * thick + 0.0012
                    wp = to_world(u_abs - center_u, off, z_val)
                    # 转换为父对象局部坐标
                    f_verts.append(tuple(wp - base_center))
                    # 保持原 UV 左右方向（对北墙 -Y，原 v0=(u_lo, uv_u_lo) -> v1=(u_hi, uv_u_hi)；对架侧 +X，v0=(y_lo, uv_u_lo) -> v1=(y_hi, uv_u_hi)）
                    uv_u = uv_u_lo + fu * (uv_u_hi - uv_u_lo)
                    f_uv_grid.append((uv_u, uv_v))

            f_faces = []
            f_loop_uvs = []
            st = fnu + 1
            for j in range(fnv):
                for i in range(fnu):
                    a = j * st + i
                    b = a + 1
                    c = a + st + 1
                    d = a + st
                    # 统一使法向朝向观察者（北墙朝 -Y、架侧朝 +X）
                    quad = (a, b, c, d)
                    f_faces.append(quad)
                    for idx_v in quad:
                        f_loop_uvs.append(f_uv_grid[idx_v])

            new_fig = bpy.data.meshes.new(f"{fig_obj.name} · 垂褶图面")
            new_fig.from_pydata(f_verts, [], f_faces)
            for m in old_mats:
                new_fig.materials.append(m)
            for poly in new_fig.polygons:
                poly.use_smooth = True
            new_uv = new_fig.uv_layers.new(name=PRINT_UV, do_init=False)
            new_uv.uv.foreach_set("vector", [c for pair in f_loop_uvs for c in pair])
            new_fig.uv_layers.active_index = 0
            new_fig.uv_layers[0].active_render = True
            new_fig.update()
            if new_fig.validate(verbose=False):
                raise RuntimeError(f"锦旗图面网格校验失败: {fig_obj.name}")

            # 保持与父对象同步随动：局部偏移置零（因为顶点已直接在父局部空间生成）
            fig_obj.parent = flag_obj
            fig_obj.matrix_parent_inverse = Matrix.Identity(4)
            _replace_mesh(fig_obj, new_fig, Vector((0.0, 0.0, 0.0)))

    return {"tassels": tassel_count, "verts": len(mesh.vertices), "polys": len(mesh.polygons)}


def build_pennants(parts: dict[str, bpy.types.Object], lib: MaterialLibrary) -> dict:
    # 1. 北墙锦旗：贴北墙 y=8.80 前方，背面留隙 y<=8.792，最低流苏 z>=1.388（高出柜顶书堆 1.377 与器材堆 1.3825）
    r1 = _build_one_pennant(
        parts["后墙收纳/北墙锦旗"],
        parts.get("后墙收纳/北墙锦旗/图面"),
        lib,
        center_u=-1.240,
        plane_pos=8.765,
        z_top=2.222,
        z_corner=1.505,
        z_tip=1.428,
        half_w=0.258,
        facing="-Y",
        seed=1.25,
        extra_corner_tassel=True,
    )
    # 2. 架侧锦旗：挂于后区钢架 (x_max=-3.140) 东侧前方，严格保持全部顶点 x >= -3.130，零穿模
    r2 = _build_one_pennant(
        parts["后钢架/架侧锦旗"],
        parts.get("后钢架/架侧锦旗/图面"),
        lib,
        center_u=7.460,
        plane_pos=-3.112,
        z_top=1.872,
        z_corner=1.212,
        z_tip=1.135,
        half_w=0.238,
        facing="+X",
        seed=2.70,
        extra_corner_tassel=False,
    )
    return {
        "tassels": r1["tassels"] + r2["tassels"],
        "verts": r1["verts"] + r2["verts"],
        "polys": r1["polys"] + r2["polys"],
    }


# ---------------------------------------------------------------------------
# 4. 软木公告板 + 3 张自然微卷便签 + 立体塑料工字图钉与金属针脚
# ---------------------------------------------------------------------------

def _add_miter_frame_bar(
    mb: MeshBuilder,
    p0: Vector,
    p1: Vector,
    out_dir: Vector,
    normal_dir: Vector,
    frame_w: float,
    depth: float,
    mat: bpy.types.Material,
    bevel: float = 0.0022,
    uv_scale: float = 1.0,
):
    """生成一根真实 45° 斜拼倒角实木框条（两端自动 45° 斜切，木纹沿框长展开）。"""
    along = (p1 - p0).normalized()
    length = (p1 - p0).length
    # 横截面轮廓（8 点带前缘与内口微倒角，y_local=向内凹深，x_local=框宽由内向外）
    # 为了简洁和零退化面，沿框条轴向将 6 点封闭断面在两端 45° 斜切面上扫掠
    b = min(bevel, frame_w * 0.2, depth * 0.2)
    # 断面点 (s_out: 0=内缘 .. frame_w=外缘, d_front: 0=背面 .. depth=前面)
    prof = [
        (0.0, 0.0),
        (frame_w, 0.0),
        (frame_w, depth - b),
        (frame_w - b, depth),
        (b, depth),
        (0.0, depth - b),
    ]
    n_p = len(prof)
    # 45° 斜切两端：在起点沿 +along 收缩 (frame_w - s_out)，在终点沿 -along 收缩 (frame_w - s_out)
    # 这样 4 根条的外缘顶点在角点精确 45° 拼合，同时留 0.3mm 微 V 拼缝线
    seam = 0.00025
    ring0 = []
    ring1 = []
    for s_out, d_front in prof:
        # 当 s_out=0（内缘），端面向内退 frame_w；当 s_out=frame_w（外缘），端面到达角点
        in_cut = (frame_w - s_out) + seam
        v0 = p0 + along * in_cut + out_dir * s_out + normal_dir * d_front
        v1 = p1 - along * in_cut + out_dir * s_out + normal_dir * d_front
        ring0.append(v0)
        ring1.append(v1)

    verts = ring0 + ring1
    faces = []
    uv_loops = []
    for i in range(n_p):
        j = (i + 1) % n_p
        faces.append((i, j, n_p + j, n_p + i))
        # 木纹严格顺框条长度方向展开
        u0 = (frame_w - prof[i][0]) * uv_scale
        u1 = (length - (frame_w - prof[i][0])) * uv_scale
        u0_j = (frame_w - prof[j][0]) * uv_scale
        u1_j = (length - (frame_w - prof[j][0])) * uv_scale
        v_i = (prof[i][0] + prof[i][1]) * uv_scale
        v_j = (prof[j][0] + prof[j][1]) * uv_scale
        uv_loops.extend([(u0, v_i), (u0_j, v_j), (u1_j, v_j), (u1, v_i)])
    # 两端 45° 斜切端面封口
    f_start = tuple(range(n_p - 1, -1, -1))
    f_end = tuple(range(n_p, 2 * n_p))
    faces.extend([f_start, f_end])
    for f in (f_start, f_end):
        for vi in f:
            pi_idx = vi % n_p
            uv_loops.append((prof[pi_idx][0] * uv_scale, prof[pi_idx][1] * uv_scale))

    mb.add_mesh_data(verts, faces, mat, smooth=False, uv_loops=uv_loops)


def _build_corkboard_atlas_image() -> tuple[bpy.types.Image, dict[str, tuple[float, float, float, float]]]:
    """程序化生成软木公告板 6 张匿名卡片的高清打包图集（纯内存写入并 .pack()，零外部路径残留）。"""
    atlas_w, atlas_h = 1024, 1024
    cols, rows = 2, 3
    cw = atlas_w // cols  # 512
    ch = atlas_h // rows  # 341
    bleed = 8

    # 使用 NumPy 构造 RGB 画布（y=0 为图像顶部），确保无 Pillow 环境下亦 100% 稳定可用
    canvas = np.full((atlas_h, atlas_w, 3), 240, dtype=np.uint8)  # 初始化 1024×1024 软木板卡片图集画布
    rng = random.Random(3706)

    def fill_rect(arr, x0, y0, x1, y1, rgb):
        xa, xb = max(0, int(x0)), min(arr.shape[1], int(x1))
        ya, yb = max(0, int(y0)), min(arr.shape[0], int(y1))
        if xb > xa and yb > ya:
            arr[ya:yb, xa:xb] = rgb

    def stroke_rect(arr, x0, y0, x1, y1, rgb, w=2):
        fill_rect(arr, x0, y0, x1, y0 + w, rgb)
        fill_rect(arr, x0, y1 - w, x1, y1, rgb)
        fill_rect(arr, x0, y0, x0 + w, y1, rgb)
        fill_rect(arr, x1 - w, y0, x1, y1, rgb)

    def draw_anon_bars_np(arr, x0, y0, w_span, lines, step, bar_h, rgb):
        for i in range(lines):
            yy = y0 + i * step
            ratio = rng.uniform(0.55, 0.82) if i == lines - 1 else rng.uniform(0.88, 1.0)
            end_x = x0 + int(w_span * ratio)
            cur = x0
            while cur + 18 < end_x:
                seg = min(rng.randint(36, 98), end_x - cur)
                if end_x - (cur + seg) < 22:
                    seg = end_x - cur
                fill_rect(arr, cur, yy, cur + seg, yy + bar_h, rgb)
                cur += seg + rng.randint(10, 18)

    # 6 张匿名卡片定义（无未核实正文或人名，几何排版清晰利落）
    card_keys = ("duty_roster", "borrow_notice", "weekly_meeting", "todo_mint", "repair_flow", "monthly_memo")
    titles_zh = {
        "duty_roster": "值 班 安 排 表",
        "borrow_notice": "设备借用须知",
        "weekly_meeting": "周 会 通 知",
        "todo_mint": "待 办 清 单",
        "repair_flow": "报 修 流 程",
        "monthly_memo": "月 度 备 忘",
    }

    # 尝试使用 Pillow + 跨平台字体在顶栏叠加清晰中文标题；若 Blender Python 未安装 Pillow 则绘制清爽矢量标题条
    pil_draw = None
    pil_img = None
    pil_font_fn = None
    try:
        from PIL import Image, ImageDraw
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        from fonts import load_pil_font
        pil_font_fn = load_pil_font
    except Exception:
        pil_font_fn = None

    uv_cells: dict[str, tuple[float, float, float, float]] = {}
    tile_meta = []

    for idx, key in enumerate(card_keys):
        c_i = idx % cols
        r_i = idx // cols
        x_base = c_i * cw
        y_base = r_i * ch
        tw, th = cw - 2 * bleed, ch - 2 * bleed
        tile = np.full((th, tw, 3), 248, dtype=np.uint8)  # 构造单张卡片像素缓冲

        if key == "duty_roster":
            # A5 竖版风格：暖白纸底 + 深蓝顶栏 + 5×6 规整排班表格与彩色班次块
            tile[:] = (247, 245, 238)
            fill_rect(tile, 0, 0, tw, 54, (32, 92, 152))
            fill_rect(tile, 16, 68, tw - 16, 94, (220, 232, 244))
            # 表格线与色块标记
            gx0, gy0, gx1, gy1 = 16, 68, tw - 16, th - 48
            stroke_rect(tile, gx0, gy0, gx1, gy1, (112, 134, 158), 2)
            for c_k in range(1, 5):
                gx = gx0 + int((gx1 - gx0) * c_k / 5.0)
                fill_rect(tile, gx, gy0, gx + 2, gy1, (158, 174, 192))
            for r_k in range(1, 6):
                gy = gy0 + int((gy1 - gy0) * r_k / 6.0)
                fill_rect(tile, gx0, gy, gx1, gy + 2, (158, 174, 192))
            # 班次匿名色块
            swatch_cols = [(72, 146, 206), (232, 176, 68), (82, 164, 132), (210, 102, 86)]
            for r_k in range(1, 6):
                for c_k in range(1, 5):
                    if (r_k + c_k) % 2 == 0:
                        bx0 = gx0 + int((gx1 - gx0) * c_k / 5.0) + 10
                        bx1 = gx0 + int((gx1 - gx0) * (c_k + 1) / 5.0) - 10
                        by0 = gy0 + int((gy1 - gy0) * r_k / 6.0) + 8
                        by1 = gy0 + int((gy1 - gy0) * (r_k + 1) / 6.0) - 8
                        fill_rect(tile, bx0, by0, bx1, by1, swatch_cols[(r_k * 3 + c_k) % 4])
            draw_anon_bars_np(tile, 20, th - 32, tw - 40, 1, 16, 9, (116, 124, 134))
            tile_meta.append((key, x_base + bleed, y_base + bleed, tw, 27, (255, 252, 244)))

        elif key == "borrow_notice":
            # A5 横版设备借用须知：米白纸底 + 青碧页眉 + 4 条圆点条目 + 右下签领方框
            tile[:] = (250, 247, 238)
            fill_rect(tile, 0, 0, tw, 52, (28, 128, 124))
            fill_rect(tile, 14, 62, tw - 14, 66, (206, 166, 76))
            for row_i in range(4):
                ry = 86 + row_i * 46
                fill_rect(tile, 26, ry, 42, ry + 16, (28, 128, 124))
                draw_anon_bars_np(tile, 56, ry - 2, tw - 84, 2, 18, 9, (74, 82, 92))
            # 右下登记框
            stroke_rect(tile, tw - 168, th - 70, tw - 22, th - 16, (124, 148, 152), 2)
            fill_rect(tile, tw - 166, th - 68, tw - 24, th - 48, (226, 238, 236))
            draw_anon_bars_np(tile, 26, th - 48, tw - 216, 2, 18, 8, (128, 132, 138))
            tile_meta.append((key, x_base + bleed, y_base + bleed, tw, 26, (255, 254, 248)))

        elif key == "weekly_meeting":
            # 竖版周会通知：浅暖纸 + 深红页眉 + 议程条 + 底部小日历网格
            tile[:] = (252, 248, 242)
            fill_rect(tile, 0, 0, tw, 54, (176, 40, 44))
            fill_rect(tile, 20, 72, tw - 20, 144, (244, 236, 224))
            stroke_rect(tile, 20, 72, tw - 20, 144, (214, 188, 166), 2)
            draw_anon_bars_np(tile, 34, 86, tw - 68, 3, 18, 8, (92, 68, 60))
            # 底部 7×4 小日历网格
            cx0, cy0, cx1, cy1 = 22, 162, tw - 22, th - 20
            fill_rect(tile, cx0, cy0, cx1, cy0 + 24, (228, 198, 194))
            stroke_rect(tile, cx0, cy0, cx1, cy1, (166, 132, 128), 2)
            for c_k in range(1, 7):
                gx = cx0 + int((cx1 - cx0) * c_k / 7.0)
                fill_rect(tile, gx, cy0, gx + 1, cy1, (192, 172, 168))
            for r_k in range(1, 4):
                gy = cy0 + 24 + int((cy1 - cy0 - 24) * r_k / 4.0)
                fill_rect(tile, cx0, gy, cx1, gy + 1, (192, 172, 168))
            # 标亮 2 个会议日期格
            for hc, hr in [(2, 1), (4, 2)]:
                hx0 = cx0 + int((cx1 - cx0) * hc / 7.0) + 4
                hx1 = cx0 + int((cx1 - cx0) * (hc + 1) / 7.0) - 4
                hy0 = cy0 + 24 + int((cy1 - cy0 - 24) * hr / 4.0) + 4
                hy1 = cy0 + 24 + int((cy1 - cy0 - 24) * (hr + 1) / 4.0) - 4
                fill_rect(tile, hx0, hy0, hx1, hy1, (206, 62, 58))
            tile_meta.append((key, x_base + bleed, y_base + bleed, tw, 27, (255, 250, 240)))

        elif key == "todo_mint":
            # 薄荷绿方形便利贴：柔和浅绿底 + 顶部浅色压边 + 4 项勾选清单
            tile[:] = (214, 240, 224)
            fill_rect(tile, 0, 0, tw, 46, (170, 218, 192))
            for row_i in range(4):
                ry = 76 + row_i * 58
                stroke_rect(tile, 36, ry, 62, ry + 26, (44, 118, 86), 3)
                if row_i < 2:
                    fill_rect(tile, 42, ry + 6, 56, ry + 20, (44, 138, 96))
                draw_anon_bars_np(tile, 82, ry + 5, tw - 116, 1, 20, 14, (58, 92, 74))
                fill_rect(tile, 36, ry + 38, tw - 36, ry + 40, (172, 208, 186))
            tile_meta.append((key, x_base + bleed, y_base + bleed, tw, 23, (32, 82, 62)))

        elif key == "repair_flow":
            # 暖杏色报修流程卡：3 步递进色块 + 连接横线 + 说明条
            tile[:] = (252, 236, 216)
            fill_rect(tile, 0, 0, tw, 48, (216, 124, 52))
            step_cols = [(52, 126, 186), (42, 148, 134), (212, 142, 46)]
            bw = 122
            for s_i, scol in enumerate(step_cols):
                bx = 26 + s_i * 158
                fill_rect(tile, bx, 82, bx + bw, 152, scol)
                fill_rect(tile, bx + 14, 108, bx + bw - 14, 122, (255, 250, 242))
                if s_i < 2:
                    fill_rect(tile, bx + bw + 6, 112, bx + 152, 120, (148, 112, 84))
            draw_anon_bars_np(tile, 28, 184, tw - 56, 4, 28, 11, (108, 76, 56))
            tile_meta.append((key, x_base + bleed, y_base + bleed, tw, 24, (255, 252, 244)))

        else:  # monthly_memo
            # 鹅黄月度备忘卡：亮暖黄底 + 暖橙页眉 + 横格记事线
            tile[:] = (252, 244, 198)
            fill_rect(tile, 0, 0, tw, 48, (226, 164, 42))
            for row_i in range(5):
                ry = 78 + row_i * 46
                fill_rect(tile, 26, ry + 24, tw - 26, ry + 26, (224, 206, 146))
                fill_rect(tile, 32, ry + 4, 44, ry + 16, (206, 98, 44) if row_i == 0 else (188, 142, 44))
                draw_anon_bars_np(tile, 58, ry + 4, tw - 92, 1, 20, 12, (98, 78, 42))
            tile_meta.append((key, x_base + bleed, y_base + bleed, tw, 24, (255, 252, 244)))

        # 边缘 8px 复制出血填充，防止 Mipmap 渗色
        padded = np.pad(tile, ((bleed, bleed), (bleed, bleed), (0, 0)), mode="edge")  # 沿四周复制边缘像素 8px 消除贴图渗色
        canvas[y_base : y_base + ch, x_base : x_base + cw] = padded

        u0 = (x_base + bleed) / float(atlas_w)
        u1 = (x_base + cw - bleed) / float(atlas_w)
        v0 = 1.0 - (y_base + ch - bleed) / float(atlas_h)
        v1 = 1.0 - (y_base + bleed) / float(atlas_h)
        uv_cells[key] = (u0, v0, u1, v1)

    if pil_font_fn is not None:
        from PIL import Image, ImageDraw
        pil_img = Image.fromarray(canvas, mode="RGB")
        pil_draw = ImageDraw.Draw(pil_img)
        face = pil_font_fn("sans", 28, weight=760, fallback_default=True)
        for key, tx0, ty0, tw, cy_rel, tcol in tile_meta:
            txt = titles_zh[key]
            l, t, r, b = pil_draw.textbbox((0, 0), txt, font=face)
            cx = tx0 + tw * 0.5 - (l + r) * 0.5
            cy = ty0 + cy_rel - (t + b) * 0.5
            pil_draw.text((cx, cy), txt, font=face, fill=tcol)
        canvas = np.asarray(pil_img, dtype=np.uint8)  # 将叠加中文标题后的 PIL 画布转回 uint8 像素矩阵
    else:
        # 无 Pillow 兜底：在页眉居中绘制清爽圆角白色标题条
        for key, tx0, ty0, tw, cy_rel, tcol in tile_meta:
            fill_rect(canvas, tx0 + tw * 0.28, ty0 + cy_rel - 7, tx0 + tw * 0.72, ty0 + cy_rel + 7, tcol)

    img_name = "装饰 · 软木板公告图集"
    old_img = bpy.data.images.get(img_name)
    if old_img is not None:
        bpy.data.images.remove(old_img, do_unlink=True)
    # 转换为 Blender 纹理自下而上的 [0, 1] 浮点 RGBA 数组，经临时 PNG 写入再加载以保证 100% 生成 packed_file
    flipped = np.flipud(canvas).astype(np.float32) / 255.0  # 垂直翻转并归一化到 [0, 1] 浮点色值
    rgba = np.ones((atlas_h, atlas_w, 4), dtype=np.float32)  # 构造四通道 RGBA 浮点缓冲
    rgba[:, :, :3] = flipped
    with tempfile.TemporaryDirectory(prefix="zhanguan_cork_") as tmp_dir:
        tmp_png = Path(tmp_dir) / "corkboard_cards.png"
        tmp_img = bpy.data.images.new("__tmp_cork_atlas__", width=atlas_w, height=atlas_h, alpha=False)
        tmp_img.pixels.foreach_set(rgba.ravel())  # 批量写入临时 Blender 图像像素缓存
        tmp_img.file_format = "PNG"
        tmp_img.filepath_raw = str(tmp_png)
        tmp_img.save()
        bpy.data.images.remove(tmp_img, do_unlink=True)
        img = bpy.data.images.load(str(tmp_png))
        img.name = img_name
        img.colorspace_settings.name = "sRGB"
        img.pack()
        img.filepath_raw = "//maps/corkboard_cards.png"
    assert img.packed_file is not None, "软木板公告图集打包失败"
    return img, uv_cells


def build_corkboard(parts: dict[str, bpy.types.Object], lib: MaterialLibrary) -> dict:
    board_obj = parts["沙发区/软木公告板"]

    mat_wood = lib.make_finish(
        "公告板浅木框", "浅木", (0.76, 0.56, 0.34), roughness=0.38, bump_mm=0.42, use_wood_uv=True
    )
    mat_cork = lib.make_finish(
        "细颗粒软木", "软木", (0.37, 0.255, 0.145), roughness=0.82, bump_mm=0.65
    )
    mat_back = lib.make_finish("公告板背板", "磨砂壳", (0.28, 0.24, 0.19), roughness=0.72, bump_mm=0.04)

    # 原坐标 x ∈ [-2.67, -1.43], y ∈ [2.03, 2.075], z ∈ [1.33, 2.12]
    # 紧贴西展廊隔墙 (y=2.030) 前方 y_back=2.0315 留 1.5 mm 零穿模缝
    cx, z_bot, z_top = -2.050, 1.330, 2.120
    x_l, x_r = -2.670, -1.430
    y_back = 2.0315
    frame_w = 0.030
    frame_d = 0.0365  # 框前缘到 y=2.0680
    cork_y = 2.0560   # 软木板面微凹 12 mm 于实木框内

    origin = Vector((cx, 2.050, z_bot))
    mb = MeshBuilder("软木公告板 · 实木斜拼框与细颗粒软木", origin)

    # 四条 45° 斜拼实木外框（外边缘精确对应公告板总外框，内口为软木视窗）
    xi_l, xi_r = x_l + frame_w, x_r - frame_w
    zi_b, zi_t = z_bot + frame_w, z_top - frame_w
    # 底框
    _add_miter_frame_bar(
        mb, Vector((x_l, y_back, zi_b)), Vector((x_r, y_back, zi_b)), -Z_AXIS, Y_AXIS, frame_w, frame_d, mat_wood
    )
    # 顶框
    _add_miter_frame_bar(
        mb, Vector((x_r, y_back, zi_t)), Vector((x_l, y_back, zi_t)), Z_AXIS, Y_AXIS, frame_w, frame_d, mat_wood
    )
    # 左框
    _add_miter_frame_bar(
        mb, Vector((xi_l, y_back, z_top)), Vector((xi_l, y_back, z_bot)), -X_AXIS, Y_AXIS, frame_w, frame_d, mat_wood
    )
    # 右框
    _add_miter_frame_bar(
        mb, Vector((xi_r, y_back, z_bot)), Vector((xi_r, y_back, z_top)), X_AXIS, Y_AXIS, frame_w, frame_d, mat_wood
    )

    # 微凹细颗粒软木板芯 + 背板
    cork_w = (xi_r - xi_l) + 0.004
    cork_h = (zi_t - zi_b) + 0.004
    mb.add_box((cx, 0.5 * (y_back + 0.006 + cork_y), 0.5 * (z_bot + z_top)), (cork_w, cork_y - (y_back + 0.006), cork_h), mat_cork)
    mb.add_box((cx, y_back + 0.003, 0.5 * (z_bot + z_top)), (cork_w + 0.012, 0.005, cork_h + 0.012), mat_back)

    board_mesh = mb.build_mesh(recalc_normals=True)
    _replace_mesh(board_obj, board_mesh, origin)

    # 共享工字图钉材质（标准 10–11.5 mm 彩色塑料帽 + 不锈钢针脚）
    mat_pin_metal = lib.make_finish("图钉钢针", "抛光金属", (0.78, 0.80, 0.82), roughness=0.18, metallic=0.95, bump_mm=0.004)
    mat_ink = lib.make_finish("便签手写字迹", "纸张", (0.14, 0.16, 0.20), roughness=0.78, bump_mm=0.01)
    pin_palette = {
        "红": lib.make_finish("红色透明图钉", "磨砂壳", (0.78, 0.08, 0.09), roughness=0.16, coat=0.58, coat_rough=0.08, ior=1.50),
        "蓝": lib.make_finish("蓝色透明图钉", "磨砂壳", (0.10, 0.36, 0.80), roughness=0.16, coat=0.58, coat_rough=0.08, ior=1.50),
        "黄": lib.make_finish("明黄透明图钉", "磨砂壳", (0.92, 0.68, 0.06), roughness=0.16, coat=0.58, coat_rough=0.08, ior=1.50),
        "绿": lib.make_finish("翠绿透明图钉", "磨砂壳", (0.10, 0.58, 0.28), roughness=0.16, coat=0.58, coat_rough=0.08, ior=1.50),
        "白": lib.make_finish("乳白透明图钉", "磨砂壳", (0.90, 0.91, 0.92), roughness=0.18, coat=0.55, coat_rough=0.09, ior=1.50),
        "橙": lib.make_finish("琥珀透明图钉", "磨砂壳", (0.88, 0.46, 0.07), roughness=0.16, coat=0.58, coat_rough=0.08, ior=1.50),
    }

    def _add_pushpin(pmb: MeshBuilder, anchor: Vector, rot_y: Matrix, cap_mat: bpy.types.Material, lean_x: float = 0.04):
        """在指定纸面锚点生成贴实软木面的 3D 工字图钉（标准 Ø11mm 帽 + 金属针脚，零穿模）。"""
        pin_dir = (rot_y @ Vector((lean_x, 1.0, 0.08))).normalized()
        # 金属针脚：从软木面表层穿出便签孔衔接到塑料底盘
        pmb.add_cylinder(anchor - pin_dir * 0.0004, anchor + pin_dir * 0.0024, 0.00072, mat_pin_metal, sides=10)
        pushpin_profile = [
            (0.0016, 0.0014),
            (0.0021, 0.0054),  # 宽压纸底盘 Ø10.8mm
            (0.0038, 0.0054),
            (0.0048, 0.0032),  # 凹腰握持部
            (0.0096, 0.0028),
            (0.0114, 0.0052),  # 顶帽下沿
            (0.0132, 0.0056),  # 顶帽外圆 Ø11.2mm
            (0.0144, 0.0040),
            (0.0150, 0.0014),  # 弧顶收口
        ]
        pmb.add_lathe(anchor, pin_dir, pushpin_profile, cap_mat, sides=18)

    # 1. 原位保留原有 3 张便签对象路径（`便签 1..3` + `图钉和字迹`）
    note_specs = [
        (1, -2.400, 1.850, radians(-2.4), (0.94, 0.91, 0.80), "暖白便签", "红", 0.0055, 0.0022),
        (2, -2.115, 1.780, radians(3.1),  (0.96, 0.86, 0.42), "明黄便签", "蓝", 0.0062, -0.0028),
        (3, -1.750, 1.900, radians(-1.7), (0.82, 0.92, 0.95), "淡蓝便签", "橙", 0.0048, 0.0019),
    ]

    note_verts = 0
    note_polys = 0
    for idx, nx, nz, tilt, paper_rgb, paper_lbl, pin_key, curl_amp, corner_asym in note_specs:
        note_obj = parts[f"沙发区/软木公告板/便签 {idx}"]
        pin_obj = parts.get(f"沙发区/软木公告板/便签 {idx}/图钉和字迹")

        mat_paper = lib.make_finish(paper_lbl, "纸张", paper_rgb, roughness=0.74, bump_mm=0.03)
        mat_pin_cap = pin_palette[pin_key]

        nw, nh = 0.140, 0.105
        note_world_origin = Vector((nx, cork_y + 0.0005, nz))
        rot_y = _rot_y(tilt)

        def note_surface_world(u_m: float, v_m: float, extra_y: float = 0.0) -> Vector:
            drop_frac = max(0.0, (0.38 * nh - v_m) / (0.88 * nh))
            curl_y = curl_amp * (drop_frac ** 2.15) + corner_asym * (u_m / (0.5 * nw)) * (drop_frac ** 1.7)
            curl_y += 0.0014 * ((u_m / (0.5 * nw)) ** 2) * (drop_frac ** 1.3)
            local_p = Vector((u_m, max(0.0, curl_y) + extra_y, v_m))
            return note_world_origin + rot_y @ local_p

        nmb = MeshBuilder(f"便签 {idx} · 微卷彩色纸片", note_world_origin)
        nu, nv = 10, 8
        pth = 0.00045
        us = np.linspace(-0.5 * nw, 0.5 * nw, nu + 1)  # 便签横向采样坐标
        vs = np.linspace(-0.5 * nh, 0.5 * nh, nv + 1)  # 便签纵向采样坐标
        fg = [[note_surface_world(float(u), float(v), pth) for u in us] for v in vs]
        bg = [[note_surface_world(float(u), float(v), 0.0) for u in us] for v in vs]
        fv = [p for row in fg for p in row]
        bv = [p for row in bg for p in row]
        ng_cnt = (nu + 1) * (nv + 1)
        nfaces = []
        st = nu + 1
        for j in range(nv):
            for i in range(nu):
                a = j * st + i
                b, c, d = a + 1, a + st + 1, a + st
                nfaces.append((a, b, c, d))
                nfaces.append((ng_cnt + d, ng_cnt + c, ng_cnt + b, ng_cnt + a))
        for i in range(nu):
            nfaces.append((i, ng_cnt + i, ng_cnt + i + 1, i + 1))
            a2 = nv * st + i
            nfaces.append((a2, a2 + 1, ng_cnt + a2 + 1, ng_cnt + a2))
        for j in range(nv):
            a = j * st
            nfaces.append((a, a + st, ng_cnt + a + st, ng_cnt + a))
            b = j * st + nu
            nfaces.append((b, ng_cnt + b, ng_cnt + b + st, b + st))
        nmb.add_mesh_data(fv + bv, nfaces, mat_paper, smooth=True)
        note_mesh = nmb.build_mesh(recalc_normals=True)

        note_obj.parent = board_obj
        note_obj.matrix_parent_inverse = Matrix.Identity(4)
        _replace_mesh(note_obj, note_mesh, note_world_origin - origin)
        note_verts += len(note_mesh.vertices)
        note_polys += len(note_mesh.polygons)

        if pin_obj is not None:
            pin_anchor = note_surface_world(0.0, 0.36 * nh, pth)
            pmb = MeshBuilder(f"便签 {idx} · 工字图钉与字迹", note_world_origin)
            _add_pushpin(pmb, pin_anchor, rot_y, mat_pin_cap, lean_x=0.04 if idx % 2 else -0.05)

            line_specs = [
                (0.14 * nh, -0.34 * nw, 0.30 * nw, 0.0022),
                (-0.01 * nh, -0.34 * nw, 0.24 * nw, 0.0019),
                (-0.15 * nh, -0.34 * nw, 0.33 * nw, 0.0019),
                (-0.29 * nh, -0.34 * nw, 0.14 * nw, 0.0019),
            ]
            for lv, u_a, u_b, lh in line_specs:
                seg_u = np.linspace(u_a, u_b, 7)  # 沿字迹行宽采样以严格贴合纸面弧度
                pts_top = [note_surface_world(float(u), lv + 0.5 * lh, pth + 0.00035) for u in seg_u]
                pts_bot = [note_surface_world(float(u), lv - 0.5 * lh, pth + 0.00035) for u in seg_u]
                k_n = len(seg_u)
                l_faces = [(i, i + 1, k_n + i + 1, k_n + i) for i in range(k_n - 1)]
                pmb.add_mesh_data(pts_bot + pts_top, l_faces, mat_ink, smooth=False)

            pin_mesh = pmb.build_mesh(recalc_normals=True)
            pin_obj.parent = note_obj
            pin_obj.matrix_parent_inverse = Matrix.Identity(4)
            _replace_mesh(pin_obj, pin_mesh, Vector((0.0, 0.0, 0.0)))
            note_verts += len(pin_mesh.vertices)
            note_polys += len(pin_mesh.polygons)

    # 2. 增补 6 张错落排布的匿名化通知/值班表/设备借用须知/便签卡片 + 彩色 3D 工字图钉
    #    所有卡片均严格落在软木内框 x ∈ [-2.63, -1.47], z ∈ [1.37, 2.08] 且彼此及与原 3 张便签零重叠
    atlas_img, uv_cells = _build_corkboard_atlas_image()
    mat_cards = lib.make_card_paper("公告板印刷卡片", atlas_img)
    col_link = board_obj.users_collection[0]

    # 幂等清理上次运行创建的增补公告卡对象
    for ch in list(board_obj.children):
        p_ch = ch.get(PATH, "")
        if p_ch.startswith("沙发区/软木公告板/公告卡 "):
            old_m = ch.data
            bpy.data.objects.remove(ch, do_unlink=True)
            if old_m and old_m.users == 0:
                bpy.data.meshes.remove(old_m)

    # (编号, x中心, z中心, 宽m, 高m, 倾角deg, 图集槽位, 图钉列表[(u_frac, 颜色)], 卷曲幅度, 翘角不对称)
    extra_cards = [
        (1, -2.465, 1.565, 0.148, 0.210, +1.6, "duty_roster",    [(-0.34, "红"), (+0.34, "蓝")], 0.0068, +0.0020),
        (2, -2.140, 1.535, 0.200, 0.142, -1.9, "borrow_notice",  [(-0.38, "绿"), (+0.38, "绿")], 0.0056, -0.0022),
        (3, -1.820, 1.595, 0.138, 0.188, +2.3, "weekly_meeting", [(0.00, "黄")],                 0.0064, +0.0026),
        (4, -1.585, 1.720, 0.092, 0.092, -4.2, "todo_mint",      [(0.00, "白")],                 0.0050, -0.0024),
        (5, -1.585, 1.510, 0.106, 0.082, +3.5, "repair_flow",    [(0.00, "蓝")],                 0.0048, +0.0018),
        (6, -2.130, 1.965, 0.118, 0.078, -1.4, "monthly_memo",   [(0.00, "红")],                 0.0044, -0.0015),
    ]

    for c_idx, cx_c, cz_c, cw_c, ch_c, tilt_deg, slot_key, pins, curl_amp, asym in extra_cards:
        c_origin = Vector((cx_c, cork_y + 0.0005, cz_c))
        rot_y = _rot_y(radians(tilt_deg))
        pth = 0.00048

        def card_surf(u_m: float, v_m: float, extra_y: float = 0.0) -> Vector:
            drop_frac = max(0.0, (0.40 * ch_c - v_m) / (0.90 * ch_c))
            curl_y = curl_amp * (drop_frac ** 2.10) + asym * (u_m / (0.5 * cw_c)) * (drop_frac ** 1.65)
            curl_y += 0.0012 * ((u_m / (0.5 * cw_c)) ** 2) * (drop_frac ** 1.25)
            return c_origin + rot_y @ Vector((u_m, max(0.0, curl_y) + extra_y, v_m))

        cmb = MeshBuilder(f"软木公告板 · 公告卡 {c_idx:02}", c_origin)
        nu, nv = 10, 8
        us = np.linspace(-0.5 * cw_c, 0.5 * cw_c, nu + 1)  # 卡片横向采样坐标
        vs = np.linspace(-0.5 * ch_c, 0.5 * ch_c, nv + 1)  # 卡片纵向采样坐标
        fg = [[card_surf(float(u), float(v), pth) for u in us] for v in vs]
        bg = [[card_surf(float(u), float(v), 0.0) for u in us] for v in vs]
        fv = [p for row in fg for p in row]
        bv = [p for row in bg for p in row]
        ng_cnt = (nu + 1) * (nv + 1)
        st = nu + 1

        u0, v0, u1, v1 = uv_cells[slot_key]
        # 软木板面向 +Y：观众面向软木板看 -Y 时，左侧为 +X (u=0)，右侧为 -X (u=1)，上方为 +Z (v=1)
        def _uv_at(ix: int, iy: int) -> tuple[float, float]:
            uf = 1.0 - ix / float(nu)
            vf = iy / float(nv)
            return (u0 + (u1 - u0) * uf, v0 + (v1 - v0) * vf)

        edge_uv = (u0 + 0.004, v0 + 0.004)
        cfaces = []
        cuvs = []
        for j in range(nv):
            for i in range(nu):
                a = j * st + i
                b, c, d = a + 1, a + st + 1, a + st
                # 正面 (法向 +Y)
                cfaces.append((a, b, c, d))
                cuvs.extend([_uv_at(i, j), _uv_at(i + 1, j), _uv_at(i + 1, j + 1), _uv_at(i, j + 1)])
                # 背面 (法向 -Y，取纸边素色)
                cfaces.append((ng_cnt + d, ng_cnt + c, ng_cnt + b, ng_cnt + a))
                cuvs.extend([edge_uv] * 4)
        for i in range(nu):
            cfaces.append((i, ng_cnt + i, ng_cnt + i + 1, i + 1))
            cuvs.extend([edge_uv] * 4)
            a2 = nv * st + i
            cfaces.append((a2, a2 + 1, ng_cnt + a2 + 1, ng_cnt + a2))
            cuvs.extend([edge_uv] * 4)
        for j in range(nv):
            a = j * st
            cfaces.append((a, a + st, ng_cnt + a + st, ng_cnt + a))
            cuvs.extend([edge_uv] * 4)
            b = j * st + nu
            cfaces.append((b, ng_cnt + b, ng_cnt + b + st, b + st))
            cuvs.extend([edge_uv] * 4)

        cmb.add_mesh_data(fv + bv, cfaces, mat_cards, smooth=True, uv_loops=cuvs)

        # 3D 彩色工字图钉 + 金属针脚（贴实卡片上缘）
        for p_u_frac, p_col in pins:
            p_anchor = card_surf(p_u_frac * cw_c, 0.40 * ch_c, pth)
            _add_pushpin(cmb, p_anchor, rot_y, pin_palette[p_col], lean_x=-0.04 if p_u_frac > 0 else 0.04)

        card_mesh = cmb.build_mesh(recalc_normals=True, uv_name=PRINT_UV)
        card_obj = bpy.data.objects.new(f"软木公告板 · 公告卡 {c_idx:02}", card_mesh)
        col_link.objects.link(card_obj)
        card_obj.parent = board_obj
        card_obj.matrix_parent_inverse = Matrix.Identity(4)
        card_obj.location = c_origin - origin
        card_obj.rotation_euler = (0.0, 0.0, 0.0)
        card_obj.scale = (1.0, 1.0, 1.0)
        card_obj[PATH] = f"沙发区/软木公告板/公告卡 {c_idx:02}"

        note_verts += len(card_mesh.vertices)
        note_polys += len(card_mesh.polygons)

    return {
        "verts": len(board_mesh.vertices) + note_verts,
        "polys": len(board_mesh.polygons) + note_polys,
    }


# ---------------------------------------------------------------------------
# 5. 两只纪念相框（`前书架/纪念相框 1..2` + `图面`）
# ---------------------------------------------------------------------------

def _build_one_photo_frame(
    frame_obj: bpy.types.Object,
    fig_obj: bpy.types.Object | None,
    lib: MaterialLibrary,
    *,
    cx: float,
    z_shelf: float,
    dark_wood: bool,
) -> dict:
    """构建落地精度 <= 0.1 mm 且严格避开前排立书的 45° 斜拼实木相框。"""
    if dark_wood:
        mat_wood = lib.make_finish(
            "相框胡桃木", "深木", (0.14, 0.085, 0.055), roughness=0.34, bump_mm=0.14, use_wood_uv=True
        )
    else:
        mat_wood = lib.make_finish(
            "相框浅橡木", "浅木", (0.76, 0.57, 0.35), roughness=0.36, bump_mm=0.32, use_wood_uv=True
        )
    mat_matboard = lib.make_finish("相框白卡纸", "纸张", (0.93, 0.92, 0.89), roughness=0.72, bump_mm=0.025)
    mat_glass = lib.make_clear_glass("相框清透玻璃", ior=1.48, roughness=0.03)
    mat_back = lib.make_finish("相框背板与撑脚", "磨砂壳", (0.10, 0.105, 0.115), roughness=0.62, bump_mm=0.03)
    mat_metal = lib.make_finish("相框背扣金属", "拉丝金属", (0.58, 0.60, 0.62), roughness=0.28, metallic=0.88, bump_mm=0.01)

    # 精确避让分析：
    # 开放书架层板 3/4 顶面 z=0.908 / 1.288，前沿 y=2.460
    # 前排图书 3-*/4-* 最前端书脊 y_max=2.3851；留安全裕度 >= 5 mm -> 相框与撑脚全程 y >= 2.3905
    tilt = radians(12.0)  # 后倾 12°（正面朝 +Y 微仰）
    fw_out = 0.244
    fh_out = 0.184
    bar_w = 0.016
    bar_d = 0.0165
    y_front_bot = 2.4565  # 框底前缘紧靠层板前缘内 3.5 mm
    z_floor = z_shelf + 0.0001  # 距层板顶面 0.1 mm（<= 0.5 mm 且零穿模）

    # 局部坐标系定义（以相框底背棱中点为基准）：
    # f_right = +X（面宽方向）
    # f_up = (0, -sin(tilt), cos(tilt))（沿相框面板向上）
    # f_front = (0, cos(tilt), sin(tilt))（垂直相框正面朝外）
    f_right = X_AXIS
    f_up = Vector((0.0, -sin(tilt), cos(tilt)))
    f_front = Vector((0.0, cos(tilt), sin(tilt)))

    # 计算底后棱基准点，使框底前棱精确落在 (cx, y_front_bot, z_floor)
    # 底前棱在局部坐标为 (u, depth=bar_d, h=0)，所以底后棱满足：
    # p_base + f_front * bar_d = (cx, y_front_bot, z_floor + bar_d * sin(tilt)) -> 改为让底后棱落地在 z_floor，
    # 还是让整个框底前缘切平落地？让底后棱 z = z_floor + 0.0001，底前棱稍微高出 bar_d*sin(tilt)=3.4mm，
    # 或者让底前棱最低点落于 z_floor！因为 f_front.z = +sin(tilt) > 0，所以底后棱 (depth=0, h=0) 是最低点！
    # 验证：p_base = (cx, y_front_bot - bar_d*cos(tilt), z_floor)
    #   底后棱 (depth=0, h=0): y = 2.4404, z = z_floor  <-- 精准落地！
    #   底前棱 (depth=bar_d, h=0): y = 2.4565, z = z_floor + 0.00343
    #   顶后棱 (depth=0, h=fh_out): y = 2.4404 - 0.184*sin(12°) = 2.4021 > 2.3851 (+17 mm 避让立书!)
    p_base = Vector((cx, y_front_bot - bar_d * cos(tilt), z_floor))
    origin = Vector((cx, 2.430, z_floor))

    def fp(u_m: float, d_m: float, h_m: float) -> Vector:
        return p_base + f_right * u_m + f_front * d_m + f_up * h_m

    mb = MeshBuilder(f"{frame_obj.name} · 斜拼实木框与后撑脚", origin)

    # 1. 四条 45° 斜拼实木外框
    hw = 0.5 * fw_out
    _add_miter_frame_bar(mb, fp(-hw, 0.0, bar_w), fp(hw, 0.0, bar_w), -f_up, f_front, bar_w, bar_d, mat_wood, bevel=0.0018, uv_scale=2.2)
    _add_miter_frame_bar(mb, fp(hw, 0.0, fh_out - bar_w), fp(-hw, 0.0, fh_out - bar_w), f_up, f_front, bar_w, bar_d, mat_wood, bevel=0.0018, uv_scale=2.2)
    _add_miter_frame_bar(mb, fp(-hw + bar_w, 0.0, fh_out), fp(-hw + bar_w, 0.0, 0.0), -f_right, f_front, bar_w, bar_d, mat_wood, bevel=0.0018, uv_scale=2.2)
    _add_miter_frame_bar(mb, fp(hw - bar_w, 0.0, 0.0), fp(hw - bar_w, 0.0, fh_out), f_right, f_front, bar_w, bar_d, mat_wood, bevel=0.0018, uv_scale=2.2)

    # 2. 45° 斜切白卡纸衬边（Passe-partout：外宽 214×154 mm，内窗 184×124 mm，厚 2.2 mm，真实 45° 内斜切口）
    mat_d_back = 0.0085
    mat_d_front = 0.0107
    ow, oh = 0.107, 0.077
    iw_front, ih_front = 0.092, 0.062
    iw_back, ih_back = 0.090, 0.060  # 内斜切白口（厚 2.2mm 对应 45° 内缩 2mm）
    hc = 0.5 * fh_out
    # 8 组角点：外框背/前 + 内窗背/前
    out_b = [fp(-ow, mat_d_back, hc - oh), fp(ow, mat_d_back, hc - oh), fp(ow, mat_d_back, hc + oh), fp(-ow, mat_d_back, hc + oh)]
    out_f = [fp(-ow, mat_d_front, hc - oh), fp(ow, mat_d_front, hc - oh), fp(ow, mat_d_front, hc + oh), fp(-ow, mat_d_front, hc + oh)]
    in_b = [fp(-iw_back, mat_d_back, hc - ih_back), fp(iw_back, mat_d_back, hc - ih_back), fp(iw_back, mat_d_back, hc + ih_back), fp(-iw_back, mat_d_back, hc + ih_back)]
    in_f = [fp(-iw_front, mat_d_front, hc - ih_front), fp(iw_front, mat_d_front, hc - ih_front), fp(iw_front, mat_d_front, hc + ih_front), fp(-iw_front, mat_d_front, hc + ih_front)]
    m_verts = out_b + out_f + in_b + in_f
    m_faces = []
    for i in range(4):
        j = (i + 1) % 4
        # 前表面环（外前 -> 内前）
        m_faces.append((4 + i, 4 + j, 12 + j, 12 + i))
        # 45° 内斜切口（内前 -> 内背）
        m_faces.append((12 + i, 12 + j, 8 + j, 8 + i))
        # 背面环（内背 -> 外背）
        m_faces.append((8 + i, 8 + j, j, i))
        # 外周侧面（外背 -> 外前）
        m_faces.append((i, j, 4 + j, 4 + i))
    mb.add_mesh_data(m_verts, m_faces, mat_matboard, smooth=False)

    # 3. 薄玻璃护面（位于白卡纸前方 1.6 mm，厚 1.2 mm，阴影穿透不糊图）
    glass_rot = _rot_x(tilt)
    mb.add_box(fp(0.0, 0.0128, hc), (2.0 * ow, 0.0012, 2.0 * oh), mat_glass, rot=glass_rot)

    # 4. 密度板背板 + 4 个金属旋扣 + 精准落地后撑脚（完全在 y >= 2.391 避让立书！）
    mb.add_box(fp(0.0, 0.0038, hc), (2.0 * ow + 0.002, 0.0042, 2.0 * oh + 0.002), mat_back, rot=glass_rot)
    for su in (-0.088, 0.088):
        for sh in (-0.058, 0.058):
            mb.add_box(fp(su, 0.0010, hc + sh), (0.016, 0.0016, 0.006), mat_metal, rot=glass_rot)

    # 铰链转轴（位于背板中上部 h=0.105）+ 梯形后撑脚（底边精切水平落于 z = z_floor, y = 2.392 > 2.3851）
    hinge_h = 0.108
    hinge_pt = fp(0.0, 0.0014, hinge_h)  # y ≈ 2.4193, z ≈ z_floor + 0.106
    mb.add_cylinder(fp(-0.022, 0.0008, hinge_h), fp(0.022, 0.0008, hinge_h), 0.0024, mat_metal, sides=10)

    # 撑脚从 hinge_pt 斜向后下延伸至层板顶面 z_floor, y_foot = 2.3925（距后排立书 2.3851 余 7.4 mm！）
    y_foot = 2.3925
    foot_thick = 0.0045
    hw_top = 0.024
    hw_bot = 0.016
    # 撑脚前后两面 8 个世界坐标顶点（底边严格水平落在 z_floor！）
    leg_verts = [
        Vector((cx - hw_bot, y_foot, z_floor)),
        Vector((cx + hw_bot, y_foot, z_floor)),
        Vector((cx + hw_top, hinge_pt.y - foot_thick, hinge_pt.z)),
        Vector((cx - hw_top, hinge_pt.y - foot_thick, hinge_pt.z)),
        Vector((cx - hw_bot, y_foot + foot_thick, z_floor)),
        Vector((cx + hw_bot, y_foot + foot_thick, z_floor)),
        Vector((cx + hw_top, hinge_pt.y, hinge_pt.z)),
        Vector((cx - hw_top, hinge_pt.y, hinge_pt.z)),
    ]
    leg_faces = [
        (0, 3, 2, 1),  # 后面
        (4, 5, 6, 7),  # 前面
        (0, 1, 5, 4),  # 精确水平底面（接地）
        (3, 7, 6, 2),  # 顶面
        (0, 4, 7, 3),  # 左面
        (1, 2, 6, 5),  # 右面
    ]
    mb.add_mesh_data(leg_verts, leg_faces, mat_back, smooth=False)

    mesh = mb.build_mesh(recalc_normals=True)
    _replace_mesh(frame_obj, mesh, origin)

    # 5. 精准重定位照片 `图面`（紧贴白卡纸背面 0.6 mm，完美保留原有材质、prints.png 与 `印刷版面` UV）
    if fig_obj is not None:
        old_me = fig_obj.data
        old_mats = list(old_me.materials)
        uv_layer = old_me.uv_layers.get(PRINT_UV) or (old_me.uv_layers[0] if old_me.uv_layers else None)
        if uv_layer is not None and len(old_me.polygons) >= 1:
            poly0 = old_me.polygons[0]
            uv_pts = [tuple(uv_layer.data[li].uv) for li in poly0.loop_indices]
            # 原相框图面顶点顺序：v0=(+x, bot), v1=(-x, bot), v2=(-x, top), v3=(+x, top)（法向朝 +Y 微仰）
            pw, ph = 0.095, 0.065  # 略大于白卡纸内窗 0.090×0.060，完全无白边漏缝
            d_photo = mat_d_back - 0.0006
            photo_verts = [
                tuple(fp(pw, d_photo, hc - ph) - origin),
                tuple(fp(-pw, d_photo, hc - ph) - origin),
                tuple(fp(-pw, d_photo, hc + ph) - origin),
                tuple(fp(pw, d_photo, hc + ph) - origin),
            ]
            new_fig = bpy.data.meshes.new(f"{fig_obj.name} · 校园纪念照")
            new_fig.from_pydata(photo_verts, [], [(0, 1, 2, 3)])
            for m in old_mats:
                new_fig.materials.append(m)
            new_uv = new_fig.uv_layers.new(name=PRINT_UV, do_init=False)
            new_uv.uv.foreach_set("vector", [c for pair in uv_pts[:4] for c in pair])
            new_fig.uv_layers.active_index = 0
            new_fig.uv_layers[0].active_render = True
            new_fig.update()
            if new_fig.validate(verbose=False):
                raise RuntimeError(f"相框图面校验失败: {fig_obj.name}")
            fig_obj.parent = frame_obj
            fig_obj.matrix_parent_inverse = Matrix.Identity(4)
            _replace_mesh(fig_obj, new_fig, Vector((0.0, 0.0, 0.0)))

    return {"verts": len(mesh.vertices), "polys": len(mesh.polygons), "z_min": z_floor}


def build_photo_frames(parts: dict[str, bpy.types.Object], lib: MaterialLibrary) -> dict:
    r1 = _build_one_photo_frame(
        parts["前书架/纪念相框 1"],
        parts.get("前书架/纪念相框 1/图面"),
        lib,
        cx=-3.247,
        z_shelf=0.908,
        dark_wood=True,
    )
    r2 = _build_one_photo_frame(
        parts["前书架/纪念相框 2"],
        parts.get("前书架/纪念相框 2/图面"),
        lib,
        cx=-3.332,
        z_shelf=1.288,
        dark_wood=False,
    )
    return {"verts": r1["verts"] + r2["verts"], "polys": r1["polys"] + r2["polys"]}


# ---------------------------------------------------------------------------
# 6. 圆形挂钟（圆弧表壳 + 内凹表盘 + 立体 3D 时分红秒针与中轴帽 + 弧面表镜）
# ---------------------------------------------------------------------------

def build_clock(parts: dict[str, bpy.types.Object], lib: MaterialLibrary) -> dict:
    clock_obj = parts["后墙收纳/挂钟"]
    fig_obj = parts.get("后墙收纳/挂钟/图面")

    mat_shell = lib.make_finish("挂钟圆弧表壳", "磨砂壳", (0.86, 0.87, 0.88), roughness=0.28, coat=0.28, bump_mm=0.012)
    mat_rim_in = lib.make_finish("挂钟内圈压边", "拉丝金属", (0.20, 0.21, 0.23), roughness=0.35, metallic=0.45, bump_mm=0.01)
    mat_hand_blk = lib.make_finish("挂钟黑指针", "烤漆", (0.035, 0.038, 0.042), roughness=0.28, metallic=0.15, bump_mm=0.008)
    mat_hand_red = lib.make_finish("挂钟红秒针", "烤漆", (0.68, 0.04, 0.035), roughness=0.26, metallic=0.05, coat=0.30, bump_mm=0.008)
    mat_cap = lib.make_finish("挂钟中轴帽", "抛光金属", (0.78, 0.80, 0.82), roughness=0.18, metallic=0.92, bump_mm=0.005)
    mat_lens = lib.make_clear_glass("挂钟弧面表镜", ior=1.49, roughness=0.025)

    # 挂于末段墙垛西侧 x=-0.180，正面朝 -X；所有顶点严格 x <= -0.1815
    cx, cy, cz = -0.1815, 8.050, 1.980
    origin = Vector((-0.200, cy, cz))
    mb = MeshBuilder("挂钟 · 圆弧壳体与立体三针", origin)

    # 1. 64 边高细分圆弧注塑表壳（沿 -X 方向回转，半径 R=0.160 m，深 42 mm）
    # profile = [(along_-X, radius)]
    shell_profile = [
        (0.000, 0.146),  # 贴墙背缘
        (0.002, 0.154),
        (0.008, 0.159),
        (0.020, 0.1605),  # 外圆最宽处
        (0.032, 0.1585),
        (0.038, 0.1540),  # 前缘圆弧过渡
        (0.042, 0.1480),  # 前口最高棱
        (0.041, 0.1435),  # 内口圆倒角
        (0.036, 0.1420),  # 表镜卡槽
        (0.025, 0.1415),  # 内凹表壁
        (0.024, 0.1360),  # 表盘底托环
    ]
    mb.add_lathe((cx, cy, cz), -X_AXIS, shell_profile, mat_shell, sides=64, cap_start=True, cap_end=False)
    # 背面内凹封闭底板 + 石英机芯盒（紧贴墙面内侧）
    mb.add_cylinder((cx, cy, cz), (cx - 0.024, cy, cz), 0.138, mat_shell, sides=48, cap=True)
    # 内圈细装饰压圈
    mb.add_torus_arc((cx - 0.037, cy, cz), -X_AXIS, 0.1425, 0.0018, mat_rim_in, major_seg=48, minor_seg=8)

    # 2. 立体 3D 时针、分针、红秒针与金属中轴帽
    # 表盘面向 -X，正视时：+Z 为 12 点，-Y 为 3 点（因为面向 -X，观察者在 -X 看向 +X，右手边是 -Y！）
    # 验证挂钟原图面：v0=(y=8.21, z=1.82) u=0.522(左), v1=(y=7.89, z=1.82) u=0.595(右) -> 左边是 +Y (9点)，右边是 -Y (3点)！
    def add_clock_hand(x_plane: float, deg_cw: float, length: float, tail: float, w_base: float, w_tip: float, thick: float, mat):
        rad = radians(deg_cw)
        # 顺时针角：0°=+Z(12点)，90°=-Y(3点)，180°=-Z(6点)，270°=+Y(9点)
        d_vec = Vector((0.0, -sin(rad), cos(rad)))
        s_vec = Vector((0.0, -cos(rad), -sin(rad)))  # 顺时针 90° 侧向
        c_pt = Vector((x_plane, cy, cz))
        # 梯形指针实体 8 顶点
        p_tb = c_pt - d_vec * tail
        p_tp = c_pt + d_vec * length
        ht = 0.5 * thick
        verts = [
            p_tb - s_vec * (0.55 * w_base) + X_AXIS * ht,
            p_tb + s_vec * (0.55 * w_base) + X_AXIS * ht,
            p_tp + s_vec * (0.5 * w_tip) + X_AXIS * ht,
            p_tp - s_vec * (0.5 * w_tip) + X_AXIS * ht,
            p_tb - s_vec * (0.55 * w_base) - X_AXIS * ht,
            p_tb + s_vec * (0.55 * w_base) - X_AXIS * ht,
            p_tp + s_vec * (0.5 * w_tip) - X_AXIS * ht,
            p_tp - s_vec * (0.5 * w_tip) - X_AXIS * ht,
        ]
        faces = [
            (0, 1, 2, 3),
            (4, 7, 6, 5),
            (0, 4, 5, 1),
            (1, 5, 6, 2),
            (2, 6, 7, 3),
            (3, 7, 4, 0),
        ]
        mb.add_mesh_data(verts, faces, mat, smooth=False)

    # 精确对齐 clock.png 原图指针角度，既显立体阴影又杜绝“双指针重影”：
    # 时针 ≈ 223° (7点半偏左)，分针 ≈ 50.5° (1–2点间)，红秒针 ≈ 265° (9点微偏下)
    dial_x = cx - 0.0255  # 表盘面在 x = -0.2070
    add_clock_hand(dial_x - 0.0022, 223.0, 0.080, 0.015, 0.0076, 0.0052, 0.0014, mat_hand_blk)
    add_clock_hand(dial_x - 0.0046, 50.5,  0.116, 0.018, 0.0056, 0.0034, 0.0012, mat_hand_blk)
    add_clock_hand(dial_x - 0.0068, 265.0, 0.124, 0.024, 0.0020, 0.0011, 0.0008, mat_hand_red)

    # 金属中轴套与镀铬弧顶轴帽（与表盘图面留 0.3 mm 间隙避免共面重叠）
    cap_profile = [
        (0.000, 0.0082),
        (0.004, 0.0076),
        (0.007, 0.0058),
        (0.009, 0.0048),
        (0.0102, 0.0026),
        (0.0108, 0.0008),
    ]
    mb.add_lathe((dial_x - 0.0003, cy, cz), -X_AXIS, cap_profile, mat_cap, sides=20, cap_start=True, cap_end=True)

    # 3. 弧面透明表镜（微凸球冠薄壳，边缘嵌于前口 x=-0.219，中心微鼓至 x=-0.227）
    r_lens = 0.1430
    sag_max = 0.0080
    l_thick = 0.0014
    n_rad = 6
    n_seg = 48
    lens_verts = []
    # 外表面 + 内表面同心环（中心点单独放）
    lens_verts.append(Vector((cx - 0.0385 - sag_max, cy, cz)))  # 0: 外中心
    lens_verts.append(Vector((cx - 0.0385 - sag_max + l_thick, cy, cz)))  # 1: 内中心
    angs = np.linspace(0.0, tau, n_seg, endpoint=False)  # 表镜周向采样角
    ca = np.cos(angs)  # 表镜 Y 向余弦
    sa = np.sin(angs)  # 表镜 Z 向正弦
    for k in range(1, n_rad + 1):
        frac = k / n_rad
        rr = r_lens * frac
        sag = sag_max * (1.0 - frac * frac)
        x_out = cx - 0.0385 - sag
        x_in = x_out + l_thick
        for j in range(n_seg):
            lens_verts.append(Vector((x_out, cy + rr * float(ca[j]), cz + rr * float(sa[j]))))
        for j in range(n_seg):
            lens_verts.append(Vector((x_in, cy + rr * float(ca[j]), cz + rr * float(sa[j]))))

    lens_faces = []
    # 中心扇面
    for j in range(n_seg):
        jn = (j + 1) % n_seg
        lens_faces.append((0, 2 + j, 2 + jn))
        lens_faces.append((1, 2 + n_seg + jn, 2 + n_seg + j))
    # 同心环面
    for k in range(1, n_rad):
        o0 = 2 + (k - 1) * 2 * n_seg
        i0 = o0 + n_seg
        o1 = 2 + k * 2 * n_seg
        i1 = o1 + n_seg
        for j in range(n_seg):
            jn = (j + 1) % n_seg
            lens_faces.append((o0 + j, o1 + j, o1 + jn, o0 + jn))
            lens_faces.append((i0 + j, i0 + jn, i1 + jn, i1 + j))
    # 外缘封边
    ol = 2 + (n_rad - 1) * 2 * n_seg
    il = ol + n_seg
    for j in range(n_seg):
        jn = (j + 1) % n_seg
        lens_faces.append((ol + j, il + j, il + jn, ol + jn))
    mb.add_mesh_data(lens_verts, lens_faces, mat_lens, smooth=True)

    mesh = mb.build_mesh(recalc_normals=True)
    _replace_mesh(clock_obj, mesh, origin)

    # 4. 内凹圆形表盘 `图面`（保留原材质、prints.png 与 `印刷版面` UV，精确贴合内凹面 dial_x）
    if fig_obj is not None:
        old_me = fig_obj.data
        old_mats = list(old_me.materials)
        uv_layer = old_me.uv_layers.get(PRINT_UV) or (old_me.uv_layers[0] if old_me.uv_layers else None)
        if uv_layer is not None and len(old_me.polygons) >= 1:
            poly0 = old_me.polygons[0]
            uv_pts = [uv_layer.data[li].uv for li in poly0.loop_indices]
            u_lo = min(u.x for u in uv_pts)
            u_hi = max(u.x for u in uv_pts)
            v_lo = min(u.y for u in uv_pts)
            v_hi = max(u.y for u in uv_pts)
            u_mid, u_half = 0.5 * (u_lo + u_hi), 0.5 * (u_hi - u_lo)
            v_mid, v_half = 0.5 * (v_lo + v_hi), 0.5 * (v_hi - v_lo)

            # 64 边圆形表盘，UV 略微内缩到 0.935 倍以避开原图外黑圈、完整露出 1-12 数字与分钟刻度
            r_dial = 0.1408
            uv_scale = 0.935
            n_d = 64
            d_verts = [tuple(Vector((dial_x, cy, cz)) - origin)]
            d_uvs = [(u_mid, v_mid)]
            for j in range(n_d):
                a = tau * j / n_d
                # 右侧(-Y) 对应 +u，上方(+Z) 对应 +v
                du = cos(a)
                dv = sin(a)
                wp = Vector((dial_x, cy - r_dial * du, cz + r_dial * dv))
                d_verts.append(tuple(wp - origin))
                d_uvs.append((u_mid + u_half * uv_scale * du, v_mid + v_half * uv_scale * dv))
            d_faces = []
            d_loop_uvs = []
            for j in range(n_d):
                jn = (j + 1) % n_d
                tri = (0, 1 + j, 1 + jn)
                d_faces.append(tri)
                for vi in tri:
                    d_loop_uvs.append(d_uvs[vi])

            new_fig = bpy.data.meshes.new("挂钟 · 内凹表盘图面")
            new_fig.from_pydata(d_verts, [], d_faces)
            for m in old_mats:
                new_fig.materials.append(m)
            new_uv = new_fig.uv_layers.new(name=PRINT_UV, do_init=False)
            new_uv.uv.foreach_set("vector", [c for pair in d_loop_uvs for c in pair])
            new_fig.uv_layers.active_index = 0
            new_fig.uv_layers[0].active_render = True
            new_fig.update()
            if new_fig.validate(verbose=False):
                raise RuntimeError("挂钟表盘图面校验失败")
            fig_obj.parent = clock_obj
            fig_obj.matrix_parent_inverse = Matrix.Identity(4)
            _replace_mesh(fig_obj, new_fig, Vector((0.0, 0.0, 0.0)))

    return {"verts": len(mesh.vertices), "polys": len(mesh.polygons)}


# ---------------------------------------------------------------------------
# 7. 挂网灯（防眩金属网框与交叉格栅 + 倒角散热背壳 + 挂绳挂钩 + 下垂贴墙电源线）
# ---------------------------------------------------------------------------

def build_hanging_lamp(parts: dict[str, bpy.types.Object], lib: MaterialLibrary) -> dict:
    lamp_obj = parts["后墙收纳/挂网灯"]
    cord_obj = parts.get("后墙收纳/挂网灯/电源线")

    mat_body = lib.make_finish("挂网灯磨砂壳", "磨砂壳", (0.042, 0.045, 0.050), roughness=0.44, bump_mm=0.022)
    mat_refl = lib.make_finish("挂网灯铝反光板", "拉丝金属", (0.76, 0.78, 0.80), roughness=0.22, metallic=0.92, bump_mm=0.01)
    mat_grid = lib.make_finish("挂网灯防眩钢网", "拉丝金属", (0.64, 0.66, 0.68), roughness=0.26, metallic=0.88, bump_mm=0.008)
    mat_tube = lib.make_finish("挂网灯管玻璃", "釉瓷", (0.86, 0.90, 0.96), roughness=0.14, coat=0.45, bump_mm=0.005)
    mat_hook_p = lib.make_finish("粘贴挂钩白座", "磨砂壳", (0.90, 0.90, 0.89), roughness=0.34, bump_mm=0.01)
    mat_rubber = lib.make_finish("挂网灯电源线", "橡胶", (0.026, 0.028, 0.031), roughness=0.66, bump_mm=0.03)
    mat_brass = lib.make_finish("电源插头铜片", "抛光金属", (0.82, 0.62, 0.20), roughness=0.22, metallic=0.92, bump_mm=0.006)

    # 严格贴墙于末段墙垛西侧 x=-0.180，灯体所有顶点 x <= -0.182
    center = Vector((-0.224, 8.050, 1.350))
    tilt = _rot_x(radians(21.0))  # 沿实拍斜挂姿态
    origin = Vector((-0.224, 8.050, 1.350))
    mb = MeshBuilder("挂网灯 · 防眩网框与散热背壳", origin)

    def lp(dx: float, dy: float, dz: float) -> Vector:
        return center + tilt @ Vector((dx, dy, dz))

    # 1. 倒角散热背壳（深 78 mm, 宽 358 mm, 高 214 mm，背面 x=-0.185 < -0.180 零穿模）
    w, h, d = 0.358, 0.214, 0.078
    # 后端主壳体（带柔和倒角）
    mb.add_box(lp(0.008, 0.0, 0.0), (d - 0.016, w, h), mat_body, rot=tilt, bevel=0.006)
    # 两侧垂直防眩塑料端盖（略突出于前网形成护框）
    for sy in (-1.0, 1.0):
        mb.add_box(lp(-0.006, sy * (0.5 * w - 0.012), 0.0), (d + 0.006, 0.024, h + 0.004), mat_body, rot=tilt, bevel=0.004)
    # 上下防眩框边条 + 散热百叶肋条
    for sz in (-1.0, 1.0):
        mb.add_box(lp(-0.008, 0.0, sz * (0.5 * h - 0.011)), (d + 0.004, w - 0.036, 0.022), mat_body, rot=tilt, bevel=0.003)
        # 顶底散热槽装饰凸肋
        for k in range(-6, 7):
            mb.add_box(lp(0.010, k * 0.022, sz * (0.5 * h + 0.001)), (0.044, 0.005, 0.003), mat_body, rot=tilt)

    # 2. 内凹拉丝铝反光背板 + 两支水平冷白荧光灯管 + 灯座
    mb.add_box(lp(-0.022, 0.0, 0.0), (0.004, w - 0.050, h - 0.048), mat_refl, rot=tilt)
    for tz in (-0.038, 0.038):
        mb.add_cylinder(lp(-0.032, -(0.5 * w - 0.038), tz), lp(-0.032, (0.5 * w - 0.038), tz), 0.0085, mat_tube, sides=16)
        for sy in (-1.0, 1.0):
            mb.add_cylinder(
                lp(-0.032, sy * (0.5 * w - 0.038), tz),
                lp(-0.032, sy * (0.5 * w - 0.026), tz),
                0.0105,
                mat_hook_p,
                sides=12,
            )

    # 3. 精致防眩金属网框与交叉格栅（外围金属细框 + 11 根水平钢丝 + 7 根纵向加强钢丝 + 4 颗固定螺钉）
    grid_x = -0.044
    gw = w - 0.044
    gh = h - 0.042
    # 四周金属边框圆丝
    mb.add_cylinder(lp(grid_x, -0.5 * gw, -0.5 * gh), lp(grid_x, 0.5 * gw, -0.5 * gh), 0.0020, mat_grid, sides=8)
    mb.add_cylinder(lp(grid_x, -0.5 * gw, 0.5 * gh), lp(grid_x, 0.5 * gw, 0.5 * gh), 0.0020, mat_grid, sides=8)
    mb.add_cylinder(lp(grid_x, -0.5 * gw, -0.5 * gh), lp(grid_x, -0.5 * gw, 0.5 * gh), 0.0020, mat_grid, sides=8)
    mb.add_cylinder(lp(grid_x, 0.5 * gw, -0.5 * gh), lp(grid_x, 0.5 * gw, 0.5 * gh), 0.0020, mat_grid, sides=8)
    # 11 根水平交叉细钢丝
    for i in range(-5, 6):
        zz = i * (gh / 12.0)
        mb.add_cylinder(lp(grid_x, -0.5 * gw, zz), lp(grid_x, 0.5 * gw, zz), 0.0011, mat_grid, sides=6)
    # 7 根纵向防眩格栅钢丝（略靠前 1.2 mm 形成真实交织立体感）
    for j in range(-3, 4):
        yy = j * (gw / 8.0)
        mb.add_cylinder(lp(grid_x - 0.0014, yy, -0.5 * gh), lp(grid_x - 0.0014, yy, 0.5 * gh), 0.0012, mat_grid, sides=6)
    # 四角固定小螺钉
    for sy in (-1.0, 1.0):
        for sz in (-1.0, 1.0):
            mb.add_cylinder(
                lp(grid_x + 0.002, sy * (0.5 * w - 0.012), sz * (0.5 * h - 0.012)),
                lp(grid_x - 0.003, sy * (0.5 * w - 0.012), sz * (0.5 * h - 0.012)),
                0.0026,
                mat_grid,
                sides=8,
            )

    # 4. 墙面白色方形粘钩底座 + 金属弯钩 + 顶部双吊环 + 三角形金属吊链
    hook_wall = Vector((-0.1825, 8.050, 1.720))
    mb.add_box(hook_wall - X_AXIS * 0.002, (0.004, 0.044, 0.048), mat_hook_p, bevel=0.0012)
    hook_curve = [
        hook_wall - X_AXIS * 0.004,
        hook_wall - X_AXIS * 0.016 - Z_AXIS * 0.004,
        hook_wall - X_AXIS * 0.022 + Z_AXIS * 0.002,
        hook_wall - X_AXIS * 0.020 + Z_AXIS * 0.012,
    ]
    mb.add_tube_path(_catmull_rom(hook_curve, steps=3), 0.0022, mat_grid, sides=8)
    hook_seat = hook_wall - X_AXIS * 0.018 - Z_AXIS * 0.002
    for sy in (-1.0, 1.0):
        ear = lp(0.0, sy * (0.5 * w - 0.016), 0.5 * h + 0.008)
        mb.add_torus_arc(ear, Y_AXIS, 0.007, 0.0018, mat_grid, major_seg=14, minor_seg=6)
        # 金属细吊链（用交替微鼓链节近似真实金属挂链）
        n_links = 14
        for lk in range(n_links):
            t0 = lk / n_links
            t1 = (lk + 1) / n_links
            p0 = hook_seat.lerp(ear, t0)
            p1 = hook_seat.lerp(ear, t1)
            r_lk = 0.0021 if lk % 2 == 0 else 0.0015
            mb.add_cylinder(p0, p1, r_lk, mat_grid, sides=6)

    lamp_mesh = mb.build_mesh(recalc_normals=True)
    _replace_mesh(lamp_obj, lamp_mesh, origin)

    # 5. 自然下垂贴墙的黑色电源线 + 护线尾套 + 两脚国标模压插头（保持为挂网灯子对象）
    cord_verts = 0
    cord_polys = 0
    if cord_obj is not None:
        exit_pt = lp(0.006, -0.5 * w - 0.001, -0.028)  # 灯箱右侧偏下出线口
        cmb = MeshBuilder("挂网灯 · 自然垂坠电源线与插头", origin)
        # 出线口弹性护线尾套
        cmb.add_cylinder(exit_pt, exit_pt - tilt @ Y_AXIS * 0.018, 0.0065, mat_rubber, r1=0.0042, sides=10)
        # 沿墙自然 S 形柔顺垂落至 z=0.425（高于提桶 1 顶 z=0.232，贴墙 x <= -0.195 零穿模）
        cord_ctrl = [
            exit_pt - tilt @ Y_AXIS * 0.016,
            Vector((-0.222, 7.845, 1.185)),
            Vector((-0.214, 7.838, 1.010)),
            Vector((-0.205, 7.856, 0.820)),
            Vector((-0.210, 7.842, 0.630)),
            Vector((-0.218, 7.868, 0.455)),
            Vector((-0.220, 7.872, 0.425)),
        ]
        cord_path = _catmull_rom(cord_ctrl, steps=5)
        cmb.add_tube_path(cord_path, 0.0033, mat_rubber, sides=10, cap=True)

        # 末端国标两脚模压插头（护套 + 握柄倒角体 + 两片黄铜插脚）
        plug_top = Vector((-0.220, 7.872, 0.426))
        cmb.add_cylinder(plug_top + Z_AXIS * 0.006, plug_top - Z_AXIS * 0.008, 0.0052, mat_rubber, r1=0.0068, sides=10)
        cmb.add_box(plug_top - Z_AXIS * 0.024, (0.017, 0.026, 0.032), mat_body, bevel=0.003)
        for sp in (-0.0063, 0.0063):
            cmb.add_box(plug_top + Vector((0.0, sp, -0.048)), (0.0018, 0.0060, 0.016), mat_brass)

        cord_mesh = cmb.build_mesh(recalc_normals=True)
        cord_obj.parent = lamp_obj
        cord_obj.matrix_parent_inverse = Matrix.Identity(4)
        _replace_mesh(cord_obj, cord_mesh, Vector((0.0, 0.0, 0.0)))
        cord_verts = len(cord_mesh.vertices)
        cord_polys = len(cord_mesh.polygons)

    return {
        "verts": len(lamp_mesh.vertices) + cord_verts,
        "polys": len(lamp_mesh.polygons) + cord_polys,
    }


# ---------------------------------------------------------------------------
# 7B. 门厅金属方框雨伞架与写实收拢雨伞陈设（`玄关/雨伞架`）
# ---------------------------------------------------------------------------

def _add_folded_umbrella(
    mb: MeshBuilder,
    tip_pt: Vector,
    axis_dir: Vector,
    fabric_mat: bpy.types.Material,
    handle_mat: bpy.types.Material,
    metal_mat: bpy.types.Material,
    strap_mat: bpy.types.Material,
    *,
    is_curved_handle: bool = True,
    total_len: float = 0.80,
    max_r: float = 0.025,
    hook_dir: Vector | None = None,
) -> None:
    """构建带金属伞尖、收拢褶皱伞布、束伞带银扣及弯柄/直柄的写实长柄雨伞。"""
    t, s, u = _basis_from_dir(axis_dir)
    # 1. 不锈钢圆锥伞尖 (0 .. 0.055m)
    tip_prof = [
        (0.000, 0.0022),
        (0.008, 0.0046),
        (0.048, 0.0062),
        (0.058, 0.0085),
    ]
    mb.add_lathe(tip_pt, t, tip_prof, metal_mat, sides=14)

    # 2. 收拢伞布（12 瓣自然波浪褶皱放样体，从 0.056m 至 total_len - 0.145m）
    z_fab0 = 0.056
    z_fab1 = total_len - 0.148
    n_rings = 9
    n_sides = 24
    angs = np.linspace(0.0, tau, n_sides, endpoint=False)  # 伞布周向等分采样角
    pleat = 1.0 + 0.095 * np.cos(8.0 * angs)  # 模拟 8 股伞骨收拢时的柔和褶皱起伏
    ca = np.cos(angs)  # 周向余弦分量
    sa = np.sin(angs)  # 周向正弦分量

    tv = np.array([t.x, t.y, t.z], dtype=np.float64)  # 伞轴方向向量
    sv = np.array([s.x, s.y, s.z], dtype=np.float64)  # 侧向基向量
    uv = np.array([u.x, u.y, u.z], dtype=np.float64)  # 法向基向量
    ov = np.array([tip_pt.x, tip_pt.y, tip_pt.z], dtype=np.float64)  # 伞尖基点
    rdir = ca[:, None] * sv[None, :] + sa[:, None] * uv[None, :]  # 周向单位径向表

    rings = []
    for k in range(n_rings):
        frac = k / float(n_rings - 1)
        along = z_fab0 + (z_fab1 - z_fab0) * frac
        # 伞尖细 -> 中段饱满 -> 束带处微收紧 -> 顶部收口
        base_r = 0.0082 + (max_r - 0.0082) * sin(frac * pi * 0.88) ** 0.72
        if 0.44 <= frac <= 0.62:
            base_r *= 0.87  # 束带勒紧腰身
        if frac > 0.88:
            base_r = max(0.011, base_r * (1.0 - (frac - 0.88) * 3.8))
        r_vec = (base_r * (1.0 + (pleat - 1.0) * sin(frac * pi)))[:, None]
        ring = ov[None, :] + along * tv[None, :] + r_vec * rdir  # 生成当前高度带褶皱的伞布圆环
        rings.append(ring)

    verts = np.vstack(rings)  # 纵向堆叠所有伞布环顶点
    faces = []
    for k in range(n_rings - 1):
        a0 = k * n_sides
        b0 = (k + 1) * n_sides
        for i in range(n_sides):
            j = (i + 1) % n_sides
            faces.append((a0 + i, a0 + j, b0 + j, b0 + i))
    faces.append(tuple(range(n_sides - 1, -1, -1)))
    last = (n_rings - 1) * n_sides
    faces.append(tuple(range(last, last + n_sides)))
    mb.add_mesh_data(verts, faces, fabric_mat, smooth=True)

    # 3. 中段束伞布带 + 银色按扣
    z_strap = z_fab0 + (z_fab1 - z_fab0) * 0.53
    r_strap = max_r * 0.89 + 0.0018
    mb.add_cylinder(
        tip_pt + t * (z_strap - 0.011),
        tip_pt + t * (z_strap + 0.011),
        r_strap,
        strap_mat,
        sides=20,
    )
    mb.add_cylinder(
        tip_pt + t * z_strap + s * (r_strap - 0.001),
        tip_pt + t * z_strap + s * (r_strap + 0.0032),
        0.0042,
        metal_mat,
        sides=12,
    )

    # 4. 金属上中棒与收口套环
    mb.add_cylinder(tip_pt + t * (z_fab1 - 0.008), tip_pt + t * (z_fab1 + 0.010), 0.0108, metal_mat, sides=16)
    mb.add_cylinder(tip_pt + t * (z_fab1 + 0.008), tip_pt + t * (total_len - 0.098), 0.0052, metal_mat, sides=12)

    # 5. 经典 J 形实木弯柄 或 磨砂直柄
    h_start = tip_pt + t * (total_len - 0.102)
    if is_curved_handle:
        hd = hook_dir if hook_dir is not None else s
        hd = (hd - t * hd.dot(t)).normalized()
        bend_r = 0.034
        # 直线手柄过渡 -> 半圆 J 弯钩 -> 微圆头收尾
        ctrl = [
            h_start,
            h_start + t * 0.045,
            h_start + t * (0.068 + bend_r * 0.72) + hd * (bend_r * 0.24),
            h_start + t * (0.072 + bend_r) + hd * bend_r,
            h_start + t * (0.068 + bend_r * 0.70) + hd * (bend_r * 1.78),
            h_start + t * 0.056 + hd * (bend_r * 2.02),
            h_start + t * 0.022 + hd * (bend_r * 2.02),
        ]
        path = _catmull_rom(ctrl, steps=5)
        mb.add_tube_path(path, 0.0098, handle_mat, sides=14, cap=True)
    else:
        straight_prof = [
            (0.000, 0.0068),
            (0.006, 0.0122),
            (0.014, 0.0138),
            (0.088, 0.0142),
            (0.098, 0.0128),
            (0.104, 0.0085),
            (0.107, 0.0025),
        ]
        mb.add_lathe(h_start, t, straight_prof, handle_mat, sides=18)
        # 顶端挂绳小圆环
        mb.add_torus_arc(h_start + t * 0.112, s, 0.0075, 0.0014, strap_mat, major_seg=14, minor_seg=6)


def build_umbrella_stand(parts: dict[str, bpy.types.Object], lib: MaterialLibrary) -> dict:
    """原位精修门厅右翼墙内侧 `玄关/雨伞架`：中空井字分格商用雨伞架 + 卷边接水盘 + 3 把收拢雨伞。"""
    stand_obj = parts.get("玄关/雨伞架")
    if stand_obj is None:
        return {"verts": 0, "polys": 0}

    mat_frame = lib.make_finish("雨伞架黑烤漆钢", "喷粉钢", (0.032, 0.035, 0.040), roughness=0.38, metallic=0.18, bump_mm=0.035)
    mat_tray = lib.make_finish("雨伞架接水盘", "磨砂壳", (0.062, 0.066, 0.074), roughness=0.46, metallic=0.05, bump_mm=0.02)
    mat_ss = lib.make_finish("雨伞架拉丝不锈钢", "拉丝金属", (0.74, 0.76, 0.78), roughness=0.24, metallic=0.92, bump_mm=0.008)
    mat_rubber = lib.make_finish("雨伞架橡胶脚垫", "橡胶", (0.020, 0.022, 0.025), roughness=0.72, bump_mm=0.03)
    mat_umb_navy = lib.make_finish("藏青伞布", "织物", (0.032, 0.068, 0.155), roughness=0.68, sheen=0.22, bump_mm=0.04)
    mat_umb_wine = lib.make_finish("酒红伞布", "织物", (0.275, 0.042, 0.062), roughness=0.66, sheen=0.24, bump_mm=0.04)
    mat_umb_grey = lib.make_finish("炭灰三折伞套", "织物", (0.145, 0.155, 0.172), roughness=0.70, sheen=0.18, bump_mm=0.04)
    mat_wood_h = lib.make_finish("伞柄浅胡桃木", "深木", (0.28, 0.14, 0.068), roughness=0.28, coat=0.36, bump_mm=0.06)
    mat_grip_blk = lib.make_finish("伞柄磨砂黑胶", "硅胶", (0.036, 0.038, 0.042), roughness=0.52, bump_mm=0.02)

    # 原坐标 x ∈ [2.05, 2.29], y ∈ [0.15, 0.37], z ∈ [0.00, 0.51]
    # 紧靠东侧橙金翼墙内侧 x=2.358，保持全件 x <= 2.332（留 >= 26 mm 净空），y >= 0.145，底脚严格 z=0.000
    cx, cy = 2.175, 0.260
    w_x, d_y = 0.256, 0.212  # x ∈ [2.047, 2.303], y ∈ [0.154, 0.366]
    h_top = 0.518
    post_t = 0.015
    foot_h = 0.010
    origin = Vector((cx, cy, 0.0))

    mb = MeshBuilder("玄关 · 商用金属分格雨伞架与雨伞", origin)

    x_posts = (cx - 0.5 * w_x + 0.5 * post_t, cx + 0.5 * w_x - 0.5 * post_t)
    y_posts = (cy - 0.5 * d_y + 0.5 * post_t, cy + 0.5 * d_y - 0.5 * post_t)

    # 1. 4 只橡胶防滑脚垫（严格落地 z=0.000）+ 4 根倒角黑烤漆方管立柱
    foot_prof = [(0.000, 0.0095), (0.002, 0.0102), (0.008, 0.0098), (0.010, 0.0082)]
    for px in x_posts:
        for py in y_posts:
            mb.add_lathe((px, py, 0.0), Z_AXIS, foot_prof, mat_rubber, sides=14)
            mb.add_box((px, py, 0.5 * (foot_h + h_top)), (post_t, post_t, h_top - foot_h), mat_frame, bevel=0.0018)

    # 2. 顶部中空井字分格插槽框（外周 15mm 方管框 + 拉丝不锈钢十字分隔圆杆，彻底告别实心封顶板）
    span_x = (x_posts[1] - x_posts[0]) - post_t - 0.0006
    span_y = (y_posts[1] - y_posts[0]) - post_t - 0.0006
    z_top_bar = h_top - 0.008
    for py in y_posts:
        mb.add_box((cx, py, z_top_bar), (span_x, post_t, post_t), mat_frame, bevel=0.0016)
    for px in x_posts:
        mb.add_box((px, cy, z_top_bar), (post_t, span_y, post_t), mat_frame, bevel=0.0016)
    # 十字不锈钢分格圆杆（划分 2×2 共 4 个敞口插槽）
    mb.add_cylinder((x_posts[0] + 0.007, cy, z_top_bar), (x_posts[1] - 0.007, cy, z_top_bar), 0.0034, mat_ss, sides=12)
    mb.add_cylinder((cx, y_posts[0] + 0.007, z_top_bar), (cx, y_posts[1] - 0.007, z_top_bar), 0.0034, mat_ss, sides=12)

    # 3. 中段四周细防倾护栏框（z=0.285）+ 前侧短柄折叠伞挂钩横杆（z=0.468）
    z_mid = 0.285
    for py in y_posts:
        mb.add_box((cx, py, z_mid), (span_x, 0.010, 0.010), mat_frame, bevel=0.0012)
    for px in x_posts:
        mb.add_box((px, cy, z_mid), (0.010, span_y, 0.010), mat_frame, bevel=0.0012)
    mb.add_cylinder((x_posts[0] + 0.007, y_posts[1], 0.468), (x_posts[1] - 0.007, y_posts[1], 0.468), 0.0030, mat_ss, sides=10)

    # 4. 底部卷边浅槽可拆卸接水盘（底板 z=0.024..0.030，四周 22mm 高挡水折边）
    tray_w = w_x - 2.0 * post_t - 0.002
    tray_d = d_y - 2.0 * post_t - 0.002
    tray_z0 = 0.024
    tray_floor = 0.030
    lip_h = 0.022
    lip_t = 0.0045
    mb.add_box((cx, cy, 0.5 * (tray_z0 + tray_floor)), (tray_w, tray_d, tray_floor - tray_z0), mat_tray, bevel=0.0012)
    for sy in (-1.0, 1.0):
        mb.add_box((cx, cy + sy * (0.5 * tray_d - 0.5 * lip_t), tray_floor + 0.5 * lip_h),
                   (tray_w, lip_t, lip_h), mat_tray, bevel=0.0010)
    for sx in (-1.0, 1.0):
        mb.add_box((cx + sx * (0.5 * tray_w - 0.5 * lip_t), cy, tray_floor + 0.5 * lip_h),
                   (lip_t, tray_d - 2.0 * lip_t, lip_h), mat_tray, bevel=0.0010)
    # 底部承托托梁
    for py in y_posts:
        mb.add_box((cx, py, tray_z0 - 0.005), (span_x, 0.012, 0.010), mat_frame, bevel=0.0012)
    for px in x_posts:
        mb.add_box((px, cy, tray_z0 - 0.005), (0.012, span_y, 0.010), mat_frame, bevel=0.0012)

    # 5. 陈设 1：藏青商务长柄实木弯钩伞（插于左后格，伞尖稳落接水盘内面 z=0.0305，优雅弯柄探出架顶）
    u1_tip = Vector((cx - 0.056, cy - 0.044, tray_floor + 0.0005))
    u1_dir = Vector((-0.024, 0.018, 0.800)).normalized()
    _add_folded_umbrella(
        mb, u1_tip, u1_dir,
        mat_umb_navy, mat_wood_h, mat_ss, mat_umb_navy,
        is_curved_handle=True, total_len=0.79, max_r=0.025,
        hook_dir=Vector((-0.82, 0.57, 0.0)),
    )

    # 6. 陈设 2：深酒红长柄直伞（插于右前格，微斜靠，与弯钩伞形成高低与方向层次）
    u2_tip = Vector((cx + 0.055, cy + 0.042, tray_floor + 0.0005))
    u2_dir = Vector((0.022, 0.020, 0.760)).normalized()
    _add_folded_umbrella(
        mb, u2_tip, u2_dir,
        mat_umb_wine, mat_grip_blk, mat_ss, mat_umb_wine,
        is_curved_handle=False, total_len=0.75, max_r=0.024,
    )

    # 7. 陈设 3：炭灰收拢三折短伞（挂绳自然垂挂于前侧上挂杆，落于左前格内绝不穿模）
    hook_anchor = Vector((cx - 0.055, y_posts[1], 0.468))
    u3_top = Vector((cx - 0.055, y_posts[1] - 0.032, 0.436))
    u3_bot = Vector((cx - 0.058, y_posts[1] - 0.036, 0.168))
    # 挂绳环从挂杆自然垂向三折伞柄顶
    loop_ctrl = [
        hook_anchor + Vector((0.0, 0.005, 0.005)),
        hook_anchor + Vector((0.0, -0.010, 0.004)),
        u3_top + Vector((0.0, 0.004, 0.010)),
        u3_top,
    ]
    mb.add_tube_path(_catmull_rom(loop_ctrl, steps=4), 0.0018, mat_grip_blk, sides=8, cap=True)
    # 哑黑圆头握柄 + 饱满收拢三折伞套 + 束带
    u3_axis = (u3_bot - u3_top).normalized()
    u3_handle_prof = [
        (0.000, 0.0145), (0.006, 0.0165), (0.026, 0.0165), (0.032, 0.0140), (0.036, 0.0125),
    ]
    mb.add_lathe(u3_top, u3_axis, u3_handle_prof, mat_grip_blk, sides=16)
    u3_body_prof = [
        (0.036, 0.0160), (0.052, 0.0245), (0.145, 0.0255), (0.242, 0.0240), (0.264, 0.0165), (0.270, 0.0045),
    ]
    mb.add_lathe(u3_top, u3_axis, u3_body_prof, mat_umb_grey, sides=18)
    mb.add_cylinder(u3_top + u3_axis * 0.132, u3_top + u3_axis * 0.154, 0.0268, mat_grip_blk, sides=18)

    mesh = mb.build_mesh(recalc_normals=True)
    _replace_mesh(stand_obj, mesh, origin)
    return {"verts": len(mesh.vertices), "polys": len(mesh.polygons)}


# ---------------------------------------------------------------------------
# 8. 保留机位 66–69 帧绑定
# ---------------------------------------------------------------------------

def add_decor_cameras(scene) -> int:
    """添加 66–69 号装饰特写机位并绑定 timeline_markers，不改动 1–48 号既有相机。"""
    cam_col = scene.camera.users_collection[0] if scene.camera and scene.camera.users_collection else scene.collection
    shots = [
        (66, "66 · 消防管与仿真绿藤特写", (-0.62, 3.05, 2.34), (-0.78, 2.08, 2.58), 45.0, 11.0),
        (67, "67 · 软木公告板与便签图钉", (-2.05, 3.06, 1.78), (-2.05, 2.06, 1.74), 42.0, 11.0),
        (68, "68 · 北墙锦旗挂钟与挂网灯", (-1.38, 7.22, 1.82), (-0.76, 8.58, 1.76), 28.0, 11.0),
        (69, "69 · 前书架纪念相框近景", (-2.66, 2.94, 1.24), (-3.26, 2.42, 1.18), 50.0, 11.0),
    ]
    scene.frame_end = max(scene.frame_end, 69)
    added = 0
    for frame, title, eye, aim, lens, fstop in shots:
        # 若已有同帧或同名 66–69 相机，仅清理该 66–69 范围后重建
        for mk in list(scene.timeline_markers):
            if mk.frame == frame or mk.name == title:
                scene.timeline_markers.remove(mk)
        old_cam = bpy.data.objects.get(title)
        if old_cam is not None and old_cam.type == "CAMERA":
            old_data = old_cam.data
            bpy.data.objects.remove(old_cam, do_unlink=True)
            if old_data.users == 0:
                bpy.data.cameras.remove(old_data)

        cdata = bpy.data.cameras.new(title)
        cam = bpy.data.objects.new(title, cdata)
        cam_col.objects.link(cam)
        cam.location = Vector(eye)
        ray = Vector(aim) - Vector(eye)
        cam.rotation_euler = ray.to_track_quat("-Z", "Y").to_euler()
        cdata.lens = lens
        cdata.clip_start = 0.01
        cdata.dof.use_dof = True
        cdata.dof.aperture_fstop = fstop
        cdata.dof.focus_distance = ray.length
        cam["视轴目标"] = list(aim)
        scene.timeline_markers.new(title, frame=frame).camera = cam
        added += 1
    return added


# ---------------------------------------------------------------------------
# 公开主入口 apply() 与独立 CLI main()
# ---------------------------------------------------------------------------

def apply(scene, maps_dir=None, add_cameras: bool = True) -> dict:
    """在启林 37 场景中就地升级全部仿真绿藤与室内装饰陈设部件。"""
    _ = maps_dir  # 预留接口参数；当前直接复用场景已打包贴图与只读共享节点组
    parts = _find_by_path(scene)
    required = [
        "消防管与绿植/消防红管",
        "消防管与绿植/垂藤 01",
        "消防管与绿植/垂藤 12",
        "沙发区/软木公告板",
        "前书架/纪念相框 1",
        "前书架/纪念相框 2",
        "后墙收纳/挂钟",
        "后墙收纳/挂网灯",
        "后墙收纳/北墙锦旗",
        "后钢架/架侧锦旗",
    ]
    missing = [k for k in required if k not in parts]
    if missing:
        raise ValueError(f"基线工程缺少预期装饰部件: {missing}")

    lib = MaterialLibrary()
    stats = {
        "fire_pipe": build_fire_pipe(parts, lib),
        "ivy_vines": build_ivy_vines(parts, lib),
        "pennants": build_pennants(parts, lib),
        "corkboard": build_corkboard(parts, lib),
        "photo_frames": build_photo_frames(parts, lib),
        "clock": build_clock(parts, lib),
        "hanging_lamp": build_hanging_lamp(parts, lib),
        "umbrella_stand": build_umbrella_stand(parts, lib),
    }
    cam_count = add_decor_cameras(scene) if add_cameras else 0
    scene["装饰绿藤版"] = True
    bpy.context.view_layer.update()

    total_verts = sum(v["verts"] for v in stats.values())
    total_polys = sum(v["polys"] for v in stats.values())
    return {
        "module": "M5_decor",
        "materials_created": len(lib._cache),
        "cameras_added": cam_count,
        "ivy_leaves": stats["ivy_vines"]["leaves"],
        "pennant_tassels": stats["pennants"]["tassels"],
        "total_verts": total_verts,
        "total_polys": total_polys,
        "details": stats,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True, help="输出目录（拒覆盖已有 Wushan-Zhanguan-Decor.blend）")
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    args = parser.parse_args(argv)

    scene = bpy.context.scene
    if scene.get("装饰绿藤版"):
        parser.error("当前工程已应用过装饰绿藤版，请从基线工程运行")
    target = args.out.resolve() / "Wushan-Zhanguan-Decor.blend"
    if target.exists():
        parser.error(f"已有同名工程，拒绝覆盖: {target}")

    summary = apply(scene, maps_dir=None, add_cameras=True)
    target.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(target), compress=True)
    print("M5_DECOR_SUMMARY:", summary)


if __name__ == "__main__":
    main()
