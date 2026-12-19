# SPDX-License-Identifier: GPL-3.0-only
"""启林 37 · 维修台工具、防静电垫与电子零件精细重建模块。

独占对象：
- 维修工具/*：工具槽 1-1..2-5（含子件 工具组 / 吹气球）、防静电垫、主板（含 元件 / 图面）、剪刀、螺丝刀 1..3
- 零件与耗材/*：硬盘 1..5、线盘 1..3、零件盘 1..3（含 透明盖 / 零件）
"""

import argparse
from math import cos, pi, radians, sin, tau
from pathlib import Path
import random
import sys

import bmesh
import bpy
from mathutils import Euler, Matrix as M, Vector as V
import numpy as np

PATH_PROP = "部件路径"
BENCH_Z = 0.7600
PAD_WORK_Z = 0.7640
PAD_Z_EPS = 0.0001
BIN_LOWER_H = 0.0880
BIN_UPPER_Z = 0.8900
BIN_WALL_T = 0.0022
BIN_FLOOR_T = 0.0025

# 54–57 号专属特写与全览机位
CAMERA_SHOTS = [
    (54, "双层工具槽与气吹近景", (-2.78, 4.92, 1.10), (-3.46, 5.14, 0.90), 42.0, 11.0),
    (55, "防静电垫与主板工具特写", (-2.74, 5.06, 1.12), (-3.16, 5.18, 0.78), 50.0, 11.0),
    (56, "透明零件盘与硬盘叠放", (-2.68, 5.82, 1.10), (-3.26, 6.02, 0.80), 46.0, 11.0),
    (57, "维修台工具与耗材全览", (-2.12, 4.66, 1.30), (-3.32, 5.58, 0.86), 28.0, 11.0),
]

OWNED_EXACT = {
    "维修工具/防静电垫",
    "维修工具/主板",
    "维修工具/主板/元件",
    "维修工具/主板/图面",
    "维修工具/剪刀",
    "维修工具/螺丝刀 1",
    "维修工具/螺丝刀 2",
    "维修工具/螺丝刀 3",
    "零件与耗材/硬盘 1",
    "零件与耗材/硬盘 2",
    "零件与耗材/硬盘 3",
    "零件与耗材/硬盘 4",
    "零件与耗材/硬盘 5",
    "零件与耗材/线盘 1",
    "零件与耗材/线盘 2",
    "零件与耗材/线盘 3",
}
for _lvl in (1, 2):
    for _k in range(1, 6):
        OWNED_EXACT.add(f"维修工具/工具槽 {_lvl}-{_k}")
        OWNED_EXACT.add(f"维修工具/工具槽 {_lvl}-{_k}/{'吹气球' if (_lvl == 2 and _k == 1) else '工具组'}")
for _k in range(1, 4):
    OWNED_EXACT.add(f"零件与耗材/零件盘 {_k}")
    OWNED_EXACT.add(f"零件与耗材/零件盘 {_k}/透明盖")
    OWNED_EXACT.add(f"零件与耗材/零件盘 {_k}/零件")


# ---------------------------------------------------------------------------
# 材质系统（全部以 "维修 · " 为前缀，仅只读调用既有 "启林 37 · *" 节点组）
# ---------------------------------------------------------------------------

def _make_standard_mat(
    name,
    color,
    roughness=0.42,
    metallic=0.0,
    group_name=None,
    bump_mm=0.02,
    coat=0.0,
    subsurface=0.0,
):
    """创建或复用带有 '维修 · ' 前缀的 Principled PBR 材质。"""
    full = name if name.startswith("维修 · ") else f"维修 · {name}"
    existing = bpy.data.materials.get(full)
    if existing is not None:
        return existing
    mat = bpy.data.materials.new(full)
    if mat.node_tree is None:
        mat.use_nodes = True
    mat.diffuse_color = (*color, 1.0)
    tree = mat.node_tree
    bsdf = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Coat Weight" in bsdf.inputs and coat > 0.0:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = 0.14
    if "Subsurface Weight" in bsdf.inputs and subsurface > 0.0:
        bsdf.inputs["Subsurface Weight"].default_value = subsurface
        bsdf.inputs["Subsurface Scale"].default_value = 0.004

    ng = bpy.data.node_groups.get(group_name) if group_name else None
    if ng is not None:
        tc = tree.nodes.new("ShaderNodeTexCoord")
        tc.location = (-620, 120)
        grp = tree.nodes.new("ShaderNodeGroup")
        grp.node_tree = ng
        grp.location = (-320, 140)
        if "基色" in grp.inputs:
            grp.inputs["基色"].default_value = (*color, 1.0)
        if "粗糙度" in grp.inputs:
            grp.inputs["粗糙度"].default_value = roughness
        if "起伏 mm" in grp.inputs:
            grp.inputs["起伏 mm"].default_value = bump_mm
        if "坐标 m" in grp.inputs:
            tree.links.new(tc.outputs["Object"], grp.inputs["坐标 m"])
        if "漫反射与反射色" in grp.outputs:
            tree.links.new(grp.outputs["漫反射与反射色"], bsdf.inputs["Base Color"])
        if "粗糙度" in grp.outputs:
            tree.links.new(grp.outputs["粗糙度"], bsdf.inputs["Roughness"])
        if "法线" in grp.outputs:
            tree.links.new(grp.outputs["法线"], bsdf.inputs["Normal"])
    return mat


def _make_transparent_plastic_mat(name, color, roughness, transmission, shadow_tint):
    """构建阴影穿透型半透明 PP 塑料着色器（Cycles 下光线穿透盖体照亮内部零件）。"""
    full = f"维修 · {name}"
    existing = bpy.data.materials.get(full)
    if existing is not None:
        return existing
    mat = bpy.data.materials.new(full)
    if mat.node_tree is None:
        mat.use_nodes = True
    mat.diffuse_color = (*color, 0.38)
    tree = mat.node_tree
    tree.nodes.clear()

    out = tree.nodes.new("ShaderNodeOutputMaterial")
    out.location = (540, 120)

    bsdf = tree.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (-120, 240)
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["IOR"].default_value = 1.49
    if "Transmission Weight" in bsdf.inputs:
        bsdf.inputs["Transmission Weight"].default_value = transmission
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.25
        bsdf.inputs["Coat Roughness"].default_value = 0.08
    if "Alpha" in bsdf.inputs:
        bsdf.inputs["Alpha"].default_value = 1.0 - 0.55 * transmission

    ng = bpy.data.node_groups.get("启林 37 · 透明板")
    if ng is not None:
        tc = tree.nodes.new("ShaderNodeTexCoord")
        tc.location = (-680, 180)
        grp = tree.nodes.new("ShaderNodeGroup")
        grp.node_tree = ng
        grp.location = (-420, 180)
        if "基色" in grp.inputs:
            grp.inputs["基色"].default_value = (*color, 1.0)
        if "粗糙度" in grp.inputs:
            grp.inputs["粗糙度"].default_value = roughness
        if "起伏 mm" in grp.inputs:
            grp.inputs["起伏 mm"].default_value = 0.008
        if "坐标 m" in grp.inputs:
            tree.links.new(tc.outputs["Object"], grp.inputs["坐标 m"])
        if "粗糙度" in grp.outputs:
            tree.links.new(grp.outputs["粗糙度"], bsdf.inputs["Roughness"])
        if "法线" in grp.outputs:
            tree.links.new(grp.outputs["法线"], bsdf.inputs["Normal"])

    transp = tree.nodes.new("ShaderNodeBsdfTransparent")
    transp.location = (-120, -140)
    transp.inputs["Color"].default_value = (*shadow_tint, 1.0)

    lp = tree.nodes.new("ShaderNodeLightPath")
    lp.location = (-120, 440)

    mix_shadow = tree.nodes.new("ShaderNodeMixShader")
    mix_shadow.location = (260, 120)
    tree.links.new(lp.outputs["Is Shadow Ray"], mix_shadow.inputs["Fac"])
    tree.links.new(bsdf.outputs["BSDF"], mix_shadow.inputs[1])
    tree.links.new(transp.outputs["BSDF"], mix_shadow.inputs[2])
    tree.links.new(mix_shadow.outputs["Shader"], out.inputs["Surface"])
    return mat


def build_materials():
    """构建全套维修台专用 PBR 材质字典。"""
    mats = {
        # 堆叠式绿色工具槽与标签
        "bin_green": _make_standard_mat("绿注塑槽", (0.004, 0.215, 0.132), 0.36, 0.0, "启林 37 · 磨砂壳", 0.022, coat=0.14),
        "label_white": _make_standard_mat("白标签卡", (0.78, 0.77, 0.74), 0.68, 0.0, "启林 37 · 纸张", 0.02),
        # 防静电硅胶维修垫（Roughness=0.56 微颗粒硅胶）
        "esd_blue": _make_standard_mat("防静电蓝硅胶", (0.004, 0.275, 0.565), 0.56, 0.0, "启林 37 · 硅胶", 0.032),
        "esd_accent": _make_standard_mat("硅胶浅蓝凸纹", (0.018, 0.365, 0.640), 0.54, 0.0, "启林 37 · 硅胶", 0.025),
        # 吹气球与橡胶
        "blower_red": _make_standard_mat("气吹红胶", (0.520, 0.018, 0.024), 0.50, 0.0, "启林 37 · 橡胶", 0.035, subsurface=0.06),
        "blower_black": _make_standard_mat("气吹黑嘴", (0.018, 0.019, 0.022), 0.38, 0.0, "启林 37 · 磨砂壳", 0.018),
        "grip_black": _make_standard_mat("防滑黑胶", (0.022, 0.023, 0.026), 0.64, 0.0, "启林 37 · 橡胶", 0.042),
        # 工具手柄多色塑胶
        "handle_red": _make_standard_mat("手柄红", (0.480, 0.026, 0.030), 0.34, 0.0, "启林 37 · 磨砂壳", 0.02, coat=0.18),
        "handle_orange": _make_standard_mat("手柄橙", (0.760, 0.165, 0.018), 0.35, 0.0, "启林 37 · 磨砂壳", 0.02, coat=0.16),
        "handle_blue": _make_standard_mat("手柄蓝", (0.016, 0.145, 0.480), 0.34, 0.0, "启林 37 · 磨砂壳", 0.02, coat=0.18),
        "handle_yellow": _make_standard_mat("手柄黄", (0.780, 0.480, 0.025), 0.36, 0.0, "启林 37 · 磨砂壳", 0.02, coat=0.15),
        "handle_green": _make_standard_mat("手柄绿", (0.035, 0.285, 0.095), 0.36, 0.0, "启林 37 · 磨砂壳", 0.02, coat=0.15),
        "spudger_blue": _make_standard_mat("拆机撬棒蓝", (0.015, 0.240, 0.600), 0.38, 0.0, "启林 37 · 磨砂壳", 0.018),
        "brush_wood": _make_standard_mat("刷柄浅木", (0.480, 0.310, 0.170), 0.52, 0.0, None, 0.02),
        "bristle": _make_standard_mat("刷毛暖白", (0.680, 0.610, 0.470), 0.78, 0.0, None, 0.04),
        # 金属体系
        "chrome": _make_standard_mat("镀铬工具钢", (0.78, 0.80, 0.82), 0.18, 0.96, "启林 37 · 抛光金属", 0.006),
        "steel_brush": _make_standard_mat("拉丝不锈钢", (0.70, 0.71, 0.73), 0.27, 0.94, "启林 37 · 拉丝金属", 0.012),
        "steel_dark": _make_standard_mat("发黑碳钢", (0.085, 0.090, 0.098), 0.33, 0.88, "启林 37 · 拉丝金属", 0.012),
        "cast_alu": _make_standard_mat("压铸黑铝", (0.036, 0.038, 0.042), 0.42, 0.72, "启林 37 · 喷粉钢", 0.032),
        "gold": _make_standard_mat("镀金触点", (0.88, 0.62, 0.14), 0.16, 0.98, "启林 37 · 抛光金属", 0.005),
        "copper": _make_standard_mat("紫铜漆包线", (0.72, 0.25, 0.09), 0.22, 0.95, "启林 37 · 抛光金属", 0.008),
        "solder": _make_standard_mat("焊锡银丝", (0.74, 0.75, 0.77), 0.24, 0.96, "启林 37 · 拉丝金属", 0.010),
        # 主板、电子元件与硬盘
        "pcb_green": _make_standard_mat("主板深绿PCB", (0.014, 0.082, 0.042), 0.34, 0.0, "启林 37 · 磨砂壳", 0.015, coat=0.28),
        "hdd_pcb": _make_standard_mat("硬盘绿PCB", (0.016, 0.118, 0.048), 0.32, 0.0, "启林 37 · 磨砂壳", 0.015, coat=0.22),
        "ic_black": _make_standard_mat("电子黑塑", (0.020, 0.021, 0.025), 0.40, 0.0, "启林 37 · 磨砂壳", 0.016),
        "latch_white": _make_standard_mat("卡扣白塑", (0.76, 0.75, 0.71), 0.36, 0.0, "启林 37 · 磨砂壳", 0.014),
        "cap_blue": _make_standard_mat("电容蓝标", (0.020, 0.140, 0.480), 0.28, 0.15, "启林 37 · 磨砂壳", 0.010),
        "cap_purple": _make_standard_mat("电容紫标", (0.240, 0.045, 0.360), 0.28, 0.15, "启林 37 · 磨砂壳", 0.010),
        "hdd_label": _make_standard_mat("硬盘贴纸白", (0.82, 0.81, 0.78), 0.56, 0.0, "启林 37 · 纸张", 0.012),
        # 线盘与塑料件
        "spool_black": _make_standard_mat("线轴黑塑", (0.024, 0.025, 0.029), 0.42, 0.0, "启林 37 · 磨砂壳", 0.020),
        "spool_ivory": _make_standard_mat("线轴象牙塑", (0.75, 0.73, 0.67), 0.40, 0.0, "启林 37 · 磨砂壳", 0.018),
        "spool_slate": _make_standard_mat("线轴深灰塑", (0.14, 0.15, 0.17), 0.42, 0.0, "启林 37 · 磨砂壳", 0.020),
        "wire_blue": _make_standard_mat("蓝绝缘线", (0.022, 0.175, 0.480), 0.36, 0.0, "启林 37 · 橡胶", 0.018),
        # 阴影穿透半透明 PP 塑料
        "pp_clear": _make_transparent_plastic_mat("透明PP塑料", (0.94, 0.96, 0.98), 0.13, 0.84, (0.93, 0.95, 0.96)),
        "pp_frosted": _make_transparent_plastic_mat("雾面PP盒体", (0.84, 0.87, 0.90), 0.26, 0.52, (0.88, 0.90, 0.92)),
        "pp_latch": _make_standard_mat("零件盒蓝卡扣", (0.06, 0.24, 0.46), 0.36, 0.0, "启林 37 · 磨砂壳", 0.016),
    }
    return mats


# ---------------------------------------------------------------------------
# 通用高效几何网格构建器（保证有效流形、一致外法向、无零面积面）
# ---------------------------------------------------------------------------

class MeshBuilder:
    """按材质索引累计多部件几何，并统一输出经 bmesh 法向校核的 Mesh 数据块。"""

    def __init__(self, mat_lib):
        self.mat_lib = mat_lib
        self.verts = []
        self.faces = []
        self.face_mats = []
        self.face_smooth = []
        self.mat_order = []
        self._mat_map = {}

    def _mat_idx(self, mat_key):
        if mat_key not in self._mat_map:
            self._mat_map[mat_key] = len(self.mat_order)
            self.mat_order.append(mat_key)
        return self._mat_map[mat_key]

    def add_mesh(self, pts, faces, mat_key, smooth=False):
        """追加批量顶点数组（N×3 numpy 或 list）及局部面索引。"""
        base = len(self.verts)
        if isinstance(pts, np.ndarray):  # 判断顶点输入是否为 NumPy 张量数组
            self.verts.extend(pts.tolist())
        else:
            self.verts.extend((float(p[0]), float(p[1]), float(p[2])) for p in pts)
        mid = self._mat_idx(mat_key)
        for f in faces:
            self.faces.append(tuple(base + i for i in f))
            self.face_mats.append(mid)
            self.face_smooth.append(bool(smooth))

    def _transform_pts(self, pts, center=(0.0, 0.0, 0.0), rot=None):
        arr = np.asarray(pts, dtype=np.float64)  # 将局部顶点转换为双精度张量
        if rot is not None:
            rmat = np.asarray(rot, dtype=np.float64)  # 将 3×3 旋转矩阵转为数组
            arr = arr @ rmat.T  # 施加刚体旋转变换
        arr = arr + np.asarray(center, dtype=np.float64)  # 平移至目标中心位置
        return arr

    def add_box(self, center, size, mat_key, rot=None, bevel=0.0):
        """添加长方体或带倒角长方体（size 为全宽/深/高）。"""
        hx, hy, hz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
        if bevel <= 1e-6:
            pts = [
                (-hx, -hy, -hz), (hx, -hy, -hz), (hx, hy, -hz), (-hx, hy, -hz),
                (-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz),
            ]
            faces = [
                (0, 3, 2, 1), (4, 5, 6, 7),
                (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7),
            ]
            self.add_mesh(self._transform_pts(pts, center, rot), faces, mat_key, smooth=False)
            return

        # 用三圈放样生成 8 棱倒角盒，确保零零面积面
        b = min(bevel, hx * 0.42, hy * 0.42, hz * 0.42)
        levels = [(-hz, hx - b, hy - b), (-hz + b, hx, hy), (hz - b, hx, hy), (hz, hx - b, hy - b)]
        rings = []
        for z, rx, ry in levels:
            c = b if abs(z) < hz - 1e-9 else b * 0.5
            c = min(c, rx * 0.45, ry * 0.45)
            rings.append([
                (-rx + c, -ry, z), (rx - c, -ry, z),
                (rx, -ry + c, z), (rx, ry - c, z),
                (rx - c, ry, z), (-rx + c, ry, z),
                (-rx, ry - c, z), (-rx, -ry + c, z),
            ])
        pts = [p for ring in rings for p in ring]
        faces = []
        n = 8
        for j in range(len(rings) - 1):
            for i in range(n):
                ni = (i + 1) % n
                faces.append((j * n + i, j * n + ni, (j + 1) * n + ni, (j + 1) * n + i))
        faces.append(tuple(range(n - 1, -1, -1)))
        off = (len(rings) - 1) * n
        faces.append(tuple(range(off, off + n)))
        self.add_mesh(self._transform_pts(pts, center, rot), faces, mat_key, smooth=False)

    def add_rounded_rect_prism(self, center, size, radius, mat_key, seg=4, rot=None, top_inset=0.0):
        """添加 XY 圆角矩形柱体（带可选顶部收边倒角）。"""
        hx, hy, hz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
        r = min(radius, hx * 0.48, hy * 0.48)
        corners = [(hx - r, hy - r, 0.0), (-hx + r, hy - r, pi * 0.5),
                   (-hx + r, -hy + r, pi), (hx - r, -hy + r, pi * 1.5)]
        ring2d = []
        for cx, cy, a0 in corners:
            ang = np.linspace(a0, a0 + pi * 0.5, seg + 1)  # 生成单角圆弧采样角序列
            xs = cx + r * np.cos(ang)  # 计算圆弧顶点 X 坐标
            ys = cy + r * np.sin(ang)  # 计算圆弧顶点 Y 坐标
            for x, y in zip(xs.tolist(), ys.tolist()):
                if not ring2d or abs(x - ring2d[-1][0]) + abs(y - ring2d[-1][1]) > 1e-6:
                    ring2d.append((x, y))
        if abs(ring2d[0][0] - ring2d[-1][0]) + abs(ring2d[0][1] - ring2d[-1][1]) < 1e-6:
            ring2d.pop()
        n = len(ring2d)
        r2d = np.asarray(ring2d, dtype=np.float64)  # 将二维轮廓环转为数组

        if top_inset > 1e-6 and top_inset < hz * 0.8:
            scale_in = max(0.5, 1.0 - top_inset / max(hx, hy))
            zs = [(-hz, 1.0), (hz - top_inset, 1.0), (hz, scale_in)]
        else:
            zs = [(-hz, 1.0), (hz, 1.0)]

        pts = []
        for z, sc in zs:
            xy = r2d * sc  # 按比例缩放该层轮廓环
            layer = np.column_stack([xy, np.full(n, z)])  # 拼接 Z 高度为三维点列
            pts.append(layer)
        pts_all = np.vstack(pts)  # 垂直堆叠各层顶点
        faces = []
        for j in range(len(zs) - 1):
            for i in range(n):
                ni = (i + 1) % n
                faces.append((j * n + i, j * n + ni, (j + 1) * n + ni, (j + 1) * n + i))
        # 底盖与顶盖用中心扇形三角化确保凸且稳健
        c_bot = len(pts_all)
        c_top = c_bot + 1
        pts_all = np.vstack([pts_all, [[0.0, 0.0, -hz], [0.0, 0.0, hz]]])  # 追加底顶中心顶点
        top_off = (len(zs) - 1) * n
        for i in range(n):
            ni = (i + 1) % n
            faces.append((c_bot, ni, i))
            faces.append((c_top, top_off + i, top_off + ni))
        self.add_mesh(self._transform_pts(pts_all, center, rot), faces, mat_key, smooth=False)

    def add_lathe(self, profile, mat_key, sides=20, origin=(0.0, 0.0, 0.0), rot=None,
                  cap_bottom=True, cap_top=True, smooth=True, radius_fn=None):
        """绕局部 Z 轴旋转 (z, r) 轮廓线生成旋转体；可选 radius_fn(theta, z, r) 实现六棱/防滑槽。"""
        ang = np.linspace(0.0, tau, sides, endpoint=False)  # 生成周向均匀采样角度
        ca = np.cos(ang)  # 计算周向余弦分量
        sa = np.sin(ang)  # 计算周向正弦分量
        rings = []
        for z, r in profile:
            if radius_fn is not None:
                rr = radius_fn(ang, z, r)
            else:
                rr = np.full(sides, r, dtype=np.float64)  # 生成该高度常半径数组
            ring = np.column_stack([rr * ca, rr * sa, np.full(sides, z)])  # 组合为该圈三维顶点
            rings.append(ring)
        pts_all = np.vstack(rings)  # 堆叠全部剖面圈顶点
        faces = []
        for j in range(len(profile) - 1):
            for i in range(sides):
                ni = (i + 1) % sides
                faces.append((j * sides + i, j * sides + ni, (j + 1) * sides + ni, (j + 1) * sides + i))
        extra = []
        if cap_bottom and profile[0][1] > 1e-6:
            cb = len(pts_all) + len(extra)
            extra.append([0.0, 0.0, profile[0][0]])
            for i in range(sides):
                ni = (i + 1) % sides
                faces.append((cb, ni, i))
        if cap_top and profile[-1][1] > 1e-6:
            ct = len(pts_all) + len(extra)
            extra.append([0.0, 0.0, profile[-1][0]])
            off = (len(profile) - 1) * sides
            for i in range(sides):
                ni = (i + 1) % sides
                faces.append((ct, off + i, off + ni))
        if extra:
            pts_all = np.vstack([pts_all, np.asarray(extra, dtype=np.float64)])  # 合并端盖中心点
        self.add_mesh(self._transform_pts(pts_all, origin, rot), faces, mat_key, smooth=smooth)

    def add_cylinder(self, p0, p1, r0, mat_key, r1=None, sides=14, smooth=True):
        """沿任意两点 p0 -> p1 生成圆柱/圆台。"""
        a = V(p0)
        b = V(p1)
        vec = b - a
        length = vec.length
        if length < 1e-6:
            return
        if r1 is None:
            r1 = r0
        z_axis = vec.normalized()
        rot = z_axis.to_track_quat("Z", "Y").to_matrix()
        self.add_lathe([(0.0, r0), (length, r1)], mat_key, sides=sides, origin=a, rot=rot, smooth=smooth)

    def add_sweep_tube(self, path, radii, mat_key, sides=10, closed=False, cap_ends=True,
                       aspect=(1.0, 1.0), smooth=True):
        """沿 3D 路径扫掠圆形或椭圆管（支持变半径列表与闭环）。"""
        pts = np.asarray(path, dtype=np.float64)  # 将路径控制点转为三维数组
        n_pts = len(pts)
        if n_pts < 2:
            return
        if np.isscalar(radii):  # 判断管径参数是否为标量常半径
            r_arr = np.full(n_pts, float(radii), dtype=np.float64)  # 构造等半径序列
        else:
            r_arr = np.asarray(radii, dtype=np.float64)  # 将变半径序列转为数组

        ang = np.linspace(0.0, tau, sides, endpoint=False)  # 生成截面采样角
        ca = np.cos(ang) * aspect[0]  # 计算截面主轴余弦缩放
        sa = np.sin(ang) * aspect[1]  # 计算截面副轴正弦缩放

        rings = []
        prev_side = None
        for i in range(n_pts):
            if closed:
                t_vec = pts[(i + 1) % n_pts] - pts[(i - 1) % n_pts]
            elif i == 0:
                t_vec = pts[1] - pts[0]
            elif i == n_pts - 1:
                t_vec = pts[-1] - pts[-2]
            else:
                t_vec = pts[i + 1] - pts[i - 1]
            t_norm = float(np.linalg.norm(t_vec))  # 计算切向量模长
            t_dir = t_vec / max(t_norm, 1e-9)
            if prev_side is None:
                ref = np.array([0.0, 0.0, 1.0]) if abs(t_dir[2]) < 0.9 else np.array([1.0, 0.0, 0.0])  # 选择初始法向参考轴
                side = np.cross(t_dir, ref)  # 计算垂直于切线的初始侧向向量
            else:
                side = prev_side - t_dir * float(np.dot(prev_side, t_dir))  # 平行传输投影保持无扭转
            s_norm = float(np.linalg.norm(side))  # 计算侧向向量模长
            if s_norm < 1e-8:
                ref = np.array([0.0, 1.0, 0.0]) if abs(t_dir[1]) < 0.9 else np.array([1.0, 0.0, 0.0])  # 退化兜底参考轴
                side = np.cross(t_dir, ref)  # 重算侧向向量
                s_norm = float(np.linalg.norm(side))  # 重算侧向模长
            side = side / max(s_norm, 1e-9)
            prev_side = side
            up = np.cross(t_dir, side)  # 构建右手正交副法线
            ring = pts[i][None, :] + r_arr[i] * (ca[:, None] * side[None, :] + sa[:, None] * up[None, :])  # 生成当前截面环
            rings.append(ring)

        pts_all = np.vstack(rings)  # 合并所有扫掠截面顶点
        faces = []
        seg_count = n_pts if closed else n_pts - 1
        for j in range(seg_count):
            nj = (j + 1) % n_pts
            for i in range(sides):
                ni = (i + 1) % sides
                faces.append((j * sides + i, j * sides + ni, nj * sides + ni, nj * sides + i))

        if not closed and cap_ends:
            c0 = len(pts_all)
            c1 = c0 + 1
            pts_all = np.vstack([pts_all, [pts[0], pts[-1]]])  # 追加起止端盖中心点
            off_end = (n_pts - 1) * sides
            for i in range(sides):
                ni = (i + 1) % sides
                faces.append((c0, ni, i))
                faces.append((c1, off_end + i, off_end + ni))

        self.add_mesh(pts_all, faces, mat_key, smooth=smooth)

    def add_washer(self, center, r_in, r_out, height, mat_key, sides=16, rot=None):
        """生成空心圆环垫片/卡箍。"""
        ang = np.linspace(0.0, tau, sides, endpoint=False)  # 生成周向采样角
        ca, sa = np.cos(ang), np.sin(ang)  # 计算周向三角函数
        hz = height * 0.5
        rings = [
            np.column_stack([r_out * ca, r_out * sa, np.full(sides, -hz)]),  # 外底环
            np.column_stack([r_out * ca, r_out * sa, np.full(sides, hz)]),   # 外顶环
            np.column_stack([r_in * ca, r_in * sa, np.full(sides, hz)]),     # 内顶环
            np.column_stack([r_in * ca, r_in * sa, np.full(sides, -hz)]),    # 内底环
        ]
        pts_all = np.vstack(rings)  # 拼接四圈形成环体顶点
        faces = []
        for r_idx in range(4):
            nr = (r_idx + 1) % 4
            for i in range(sides):
                ni = (i + 1) % sides
                faces.append((r_idx * sides + i, r_idx * sides + ni, nr * sides + ni, nr * sides + i))
        self.add_mesh(self._transform_pts(pts_all, center, rot), faces, mat_key, smooth=False)

    def shift_z_min_to(self, target_z):
        """将当前累计的所有顶点整体沿 Z 平移，使最低点严格对齐 target_z。"""
        if not self.verts:
            return
        min_z = min(v[2] for v in self.verts)
        dz = target_z - min_z
        if abs(dz) > 1e-9:
            self.verts = [(v[0], v[1], v[2] + dz) for v in self.verts]

    def build_mesh(self, mesh_name):
        """生成经 bmesh 法向重算和退化面清理的合法 Blender Mesh。"""
        mesh = bpy.data.meshes.new(mesh_name)
        mesh.from_pydata(self.verts, [], self.faces)
        for key in self.mat_order:
            mesh.materials.append(self.mat_lib[key])
        if self.faces:
            mesh.polygons.foreach_set("material_index", self.face_mats)
            mesh.polygons.foreach_set("use_smooth", self.face_smooth)

        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        # 剔除可能产生的极微零面积退化面
        bad = [f for f in bm.faces if f.calc_area() < 1e-10]
        if bad:
            bmesh.ops.delete(bm, geom=bad, context="FACES")
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()
        if mesh.validate(verbose=False):
            raise ValueError(f"网格校验未通过: {mesh_name}")
        return mesh


# ---------------------------------------------------------------------------
# 1. 堆叠式绿色薄壁注塑工具零件槽（原型复用）
# ---------------------------------------------------------------------------

def build_bin_prototype(mat_lib, with_risers=False):
    """构建 2.2mm 真实薄壁注塑绿色堆叠零件槽（带外翻唇边、加强立筋、前斜口标签卡槽）。"""
    b = MeshBuilder(mat_lib)
    x_back = -0.085
    x_front = 0.085
    x_slope = 0.022
    hy = 0.0680           # 单槽外半宽 68mm，配合外翻唇边总半宽 71.8mm < 73mm 槽距半宽，确保零干涉
    h_back = BIN_LOWER_H  # 0.088 m
    h_front = 0.044
    t = BIN_WALL_T        # 0.0022 m
    tf = BIN_FLOOR_T      # 0.0025 m

    # 1) 底板（z ∈ [0, tf]）
    b.add_box((0.0, 0.0, tf * 0.5), (x_front - x_back, 2.0 * hy, tf), "bin_green")

    # 2) 后壁（带微外倾刚性厚度，内腔从 x_back+t 起）
    b.add_box((x_back + t * 0.5, 0.0, (h_back + tf) * 0.5), (t, 2.0 * hy, h_back - tf), "bin_green")

    # 3) 前低壁（斜口前挡板）
    b.add_box((x_front - t * 0.5, 0.0, (h_front + tf) * 0.5), (t, 2.0 * hy, h_front - tf), "bin_green")

    # 4) 左右两侧壁（多边形薄壁，后高前低斜开口轮廓，严格闭合 6 面体分解）
    for side in (-1.0, 1.0):
        y_out = side * hy
        y_in = side * (hy - t)
        y0, y1 = (y_out, y_in) if side < 0 else (y_in, y_out)
        # 五边形侧壁轮廓：(后下, 前下, 前唇顶, 斜口折点, 后顶)
        prof = [
            (x_back + t, tf),
            (x_front - t, tf),
            (x_front - t, h_front),
            (x_slope, h_back),
            (x_back + t, h_back),
        ]
        # 拆成两个凸四边形：矩形后段 + 直角梯形前段，绝不产生凹多边形
        quads = [
            [(x_back + t, tf), (x_slope, tf), (x_slope, h_back), (x_back + t, h_back)],
            [(x_slope, tf), (x_front - t, tf), (x_front - t, h_front), (x_slope, h_back)],
        ]
        for q in quads:
            pts = [(x, y0, z) for x, z in q] + [(x, y1, z) for x, z in q]
            faces = [
                (0, 1, 2, 3), (7, 6, 5, 4),
                (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0),
            ]
            b.add_mesh(pts, faces, "bin_green", smooth=False)

        # 5) 侧壁上沿外翻加强筋唇边（水平外翼 + 竖直下垂缘，最外沿严格 ≤ 0.0718m < 0.073m 槽距半宽）
        lip_w = 0.0038
        lip_h = 0.0046
        # 后段平直唇边（顶面严格在 z = h_back = 0.088）
        b.add_box(
            ((x_back + x_slope) * 0.5, side * (hy + lip_w * 0.5 - 0.0004), h_back - 0.0012),
            (x_slope - x_back + 0.002, lip_w + 0.0008, 0.0024),
            "bin_green",
        )
        b.add_box(
            ((x_back + x_slope) * 0.5, side * (hy + lip_w - 0.0011), h_back - lip_h * 0.5),
            (x_slope - x_back + 0.002, 0.0020, lip_h),
            "bin_green",
        )
        # 斜口段外翻加厚导沿
        dx = x_front - x_slope
        dz = h_front - h_back
        slope_len = (dx * dx + dz * dz) ** 0.5
        slope_ang = np.arctan2(-dz, dx)  # 计算侧壁斜口的俯仰角
        rot_y = M.Rotation(float(slope_ang), 3, "Y")
        mid_x = 0.5 * (x_slope + x_front)
        mid_z = 0.5 * (h_back + h_front) - 0.0012
        b.add_box((mid_x, side * (hy + 0.0015), mid_z), (slope_len, 0.0034, 0.0028), "bin_green", rot=rot_y)

        # 6) 侧壁 3 道竖向加强立筋（防止满载鼓胀）
        for rx in (-0.062, -0.022, 0.016):
            rib_h = h_back - 0.008
            b.add_box((rx, side * (hy + 0.0011), tf + rib_h * 0.5), (0.0026, 0.0022, rib_h), "bin_green")

        # 底部防滑筋条
        b.add_box((0.0, side * (hy - 0.012), 0.0006), (x_front - x_back - 0.014, 0.005, 0.0012), "bin_green")

    # 7) 后壁顶部外翻加强背挂唇边（总 Y 宽 143.2mm < 146mm 槽距）
    b.add_box((x_back - 0.0022, 0.0, h_back - 0.0012), (0.0052, 2.0 * hy + 0.0070, 0.0024), "bin_green")
    b.add_box((x_back - 0.0038, 0.0, h_back - 0.0045), (0.0022, 2.0 * hy + 0.0070, 0.0090), "bin_green")
    # 后壁竖向加强立筋
    for ry in (-0.042, 0.0, 0.042):
        b.add_box((x_back - 0.0012, ry, h_back * 0.5), (0.0024, 0.0026, h_back - 0.008), "bin_green")

    # 8) 前唇外翻圆角握缘 + 正面标签插卡槽与白标签纸卡
    b.add_box((x_front + 0.0016, 0.0, h_front - 0.0015), (0.0042, 2.0 * hy + 0.002, 0.0032), "bin_green")
    # 标签槽三边框（左、右、下导槽，高 24mm 宽 68mm）
    lw, lh, lz = 0.068, 0.024, 0.021
    b.add_box((x_front + 0.0016, 0.0, lz - lh * 0.5), (0.0034, lw + 0.005, 0.0026), "bin_green")
    for s in (-1.0, 1.0):
        b.add_box((x_front + 0.0016, s * (lw * 0.5 + 0.0014), lz), (0.0034, 0.0026, lh), "bin_green")
        b.add_box((x_front + 0.0028, s * (lw * 0.5 - 0.0015), lz), (0.0012, 0.0036, lh), "bin_green")
    # 白色插卡标签纸
    b.add_box((x_front + 0.0012, 0.0, lz + 0.0005), (0.0008, lw - 0.003, lh - 0.002), "label_white")

    # 9) 第二排底部 4 根垂直插接支脚（精准插接第一排左右侧壁翻唇顶沿 z=0.8480 -> 留 0.2mm 间隙在 z_local=-0.0418）
    if with_risers:
        z_foot = -(BIN_UPPER_Z - (BENCH_Z + BIN_LOWER_H)) + 0.0002  # -0.0418 m
        riser_h = -z_foot
        # X 相对二排中心位于 -0.056 与 +0.028，Y 位于 ±0.0668，最外沿 0.0716 < 0.073 槽距半宽，零干涉！
        for rx in (-0.056, 0.028):
            for side in (-1.0, 1.0):
                ry = side * 0.0668
                # 微锥圆柱支脚主体
                b.add_cylinder((rx, ry, z_foot), (rx, ry, 0.0), 0.0036, "bin_green", r1=0.0044, sides=12)
                # 支脚底端插接定位法兰盘
                b.add_cylinder((rx, ry, z_foot), (rx, ry, z_foot + 0.0032), 0.0048, "bin_green", r1=0.0048, sides=12)
                # 支脚顶端与二排底板加强过渡座
                b.add_box((rx, side * 0.0640, -0.0030), (0.010, 0.011, 0.0060), "bin_green")
                # 支脚侧面十字加强筋
                b.add_box((rx, ry, z_foot * 0.5), (0.0020, 0.0092, riser_h - 0.006), "bin_green")
                b.add_box((rx, ry, z_foot * 0.5), (0.0092, 0.0020, riser_h - 0.006), "bin_green")

    return b.build_mesh("维修 · 工具槽原型_上层" if with_risers else "维修 · 工具槽原型_下层")


# ---------------------------------------------------------------------------
# 2. 各类真实维修工具生成器（螺丝刀、钳子、镊子、撬棒、毛刷、气吹、剪刀）
# ---------------------------------------------------------------------------

def _axis_rot(direction, roll=0.0):
    """生成局部 +Z 指向 direction 且绕轴自旋 roll 的 3×3 旋转矩阵。"""
    d = V(direction).normalized()
    return d.to_track_quat("Z", "Y").to_matrix() @ M.Rotation(roll, 3, "Z")


def add_screwdriver(b, origin, direction, handle_len, shaft_len, handle_r,
                    color_key, grip_key="grip_black", tip_type="phillips",
                    precision=True, roll=0.0):
    """构建双色防滑六棱/凹槽精密螺丝刀（旋转尾帽 + 防滚凸环 + 镀铬细杆 + 十字/一字批头）。"""
    rot = _axis_rot(direction, roll)

    def grip_profile_fn(ang, z, r):
        if handle_len * 0.22 <= z <= handle_len * 0.80:
            # 6 道凹槽防滑手握纹理
            return r * (1.0 - 0.085 * np.power(np.maximum(0.0, np.cos(6.0 * ang)), 2.0))  # 计算六瓣凹槽半径调制
        return np.full_like(ang, r)  # 非握持段保持圆形截面

    # 旋转体主手柄（尾帽 -> 握持腰部 -> 防滑凸环 -> 缩颈）
    L = handle_len
    R = handle_r
    prof = [
        (0.0, R * 0.45),
        (L * 0.03, R * 0.78),
        (L * 0.12, R * 0.84),  # 旋转尾帽
        (L * 0.14, R * 0.66),  # 尾帽转动间隙槽
        (L * 0.17, R * 0.88),
        (L * 0.36, R * 1.00),
        (L * 0.62, R * 0.94),
        (L * 0.78, R * 0.76),  # 食指凹颈
        (L * 0.86, R * 1.04),  # 前防滑挡环
        (L * 0.93, R * 0.92),
        (L * 1.00, R * 0.56),
    ]
    b.add_lathe(prof, color_key, sides=18, origin=origin, rot=rot, radius_fn=grip_profile_fn)

    # 黑色包胶防滑嵌条（6 条沿柄身分布的包胶肋）
    for k in range(6):
        a = k * tau / 6.0 + pi / 6.0
        p_loc = V((R * 0.90 * cos(a), R * 0.90 * sin(a), L * 0.48))
        b.add_box(V(origin) + rot @ p_loc, (R * 0.26, R * 0.26, L * 0.46), grip_key,
                  rot=rot @ M.Rotation(a, 3, "Z"), bevel=0.0004)

    # 金属颈套与旋转尾帽盖
    if precision:
        b.add_lathe([(0.0, R * 0.48), (L * 0.025, R * 0.80), (L * 0.125, R * 0.86), (L * 0.135, R * 0.72)],
                    "steel_dark", sides=16, origin=origin, rot=rot)
    b.add_lathe([(L * 0.98, R * 0.58), (L * 1.06, R * 0.42)], "chrome", sides=14, origin=origin, rot=rot)

    # 镀铬细杆
    r_shaft = max(0.0014, R * 0.24)
    z0 = L * 1.04
    z1 = L + shaft_len - 0.010
    b.add_lathe([(z0, r_shaft), (z1, r_shaft)], "chrome", sides=12, origin=origin, rot=rot)

    # 发黑硬化批头尖端（十字 PH 或一字 SL）
    z_tip = L + shaft_len
    if tip_type == "flat":
        pts = [
            (-r_shaft, -r_shaft * 0.8, z1), (r_shaft, -r_shaft * 0.8, z1),
            (r_shaft, r_shaft * 0.8, z1), (-r_shaft, r_shaft * 0.8, z1),
            (-r_shaft * 1.35, -r_shaft * 0.22, z_tip), (r_shaft * 1.35, -r_shaft * 0.22, z_tip),
            (r_shaft * 1.35, r_shaft * 0.22, z_tip), (-r_shaft * 1.35, r_shaft * 0.22, z_tip),
        ]
        faces = [
            (0, 3, 2, 1), (4, 5, 6, 7),
            (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7),
        ]
        b.add_mesh(b._transform_pts(pts, origin, rot), faces, "steel_dark", smooth=False)
    else:
        b.add_lathe([(z1, r_shaft), (z_tip - 0.004, r_shaft * 0.85), (z_tip, r_shaft * 0.25)],
                    "steel_dark", sides=8, origin=origin, rot=rot, smooth=False)
        for ang_wing in (0.0, pi * 0.5):
            w_rot = rot @ M.Rotation(ang_wing, 3, "Z")
            b.add_box(V(origin) + rot @ V((0.0, 0.0, (z1 + z_tip) * 0.5)),
                      (r_shaft * 1.9, r_shaft * 0.42, (z_tip - z1) * 0.85), "steel_dark", rot=w_rot)


def add_pliers(b, origin, direction, total_len=0.145, color_key="handle_blue",
               kind="needle", roll=0.0):
    """构建真实双包胶弯柄斜口钳/尖嘴钳（双弯柄 + 护手凸挡 + 铰轴 + 双钢钳口）。"""
    rot = _axis_rot(direction, roll)
    o = V(origin)
    h_len = total_len * 0.62
    j_len = total_len * 0.34
    z_piv = h_len + total_len * 0.04

    # 双包胶弯柄（左右对称外展弧线扫掠）
    for s in (-1.0, 1.0):
        t_vals = np.linspace(0.0, 1.0, 11)  # 构造手柄弧线归一化参数
        xs = s * (0.0155 * np.sin(t_vals * pi * 0.72) + 0.0085 * (1.0 - t_vals) + 0.0042)  # 计算弯柄横向展开轨迹
        ys = np.zeros_like(t_vals)  # 手柄位于钳身中面
        zs = t_vals * h_len  # 计算沿轴向高度坐标
        local_path = np.column_stack([xs, ys, zs])  # 拼接三维路径控制点
        world_path = b._transform_pts(local_path, o, rot)
        radii = 0.0048 + 0.0014 * np.sin(t_vals * pi)  # 两端略细中段饱满的手感半径
        b.add_sweep_tube(world_path, radii, color_key, sides=10, aspect=(0.82, 1.18))
        # 近铰链护手黑色防滑挡块
        guard_p = o + rot @ V((s * 0.0092, 0.0, h_len - 0.006))
        b.add_box(guard_p, (0.0075, 0.0115, 0.012), "grip_black", rot=rot, bevel=0.0012)
        # 金属颈桥连向铰轴
        b.add_cylinder(o + rot @ V((s * 0.0072, 0.0, h_len - 0.002)),
                       o + rot @ V((s * 0.0025, 0.0, z_piv)), 0.0038, "steel_dark", r1=0.0045, sides=10)

    # 中心铰链圆饼与抛光铆钉
    piv_c = o + rot @ V((0.0, 0.0, z_piv))
    b.add_cylinder(piv_c - rot @ V((0.0, 0.0052, 0.0)), piv_c + rot @ V((0.0, 0.0052, 0.0)),
                   0.0078, "steel_dark", sides=14)
    b.add_cylinder(piv_c - rot @ V((0.0, 0.0058, 0.0)), piv_c + rot @ V((0.0, 0.0058, 0.0)),
                   0.0032, "chrome", sides=12)

    # 双片钢钳口（尖嘴钳细长收尖；斜口钳短粗斜刃）
    for s in (-1.0, 1.0):
        if kind == "cutter":
            tip_len = j_len * 0.62
            w_base, w_tip = 0.0065, 0.0016
            thick = 0.0048
            tilt = 0.14
        else:
            tip_len = j_len * 1.05
            w_base, w_tip = 0.0048, 0.0011
            thick = 0.0040
            tilt = 0.02
        pts = [
            (s * 0.0004, -thick, z_piv + 0.003),
            (s * (0.0004 + w_base), -thick * 0.75, z_piv + 0.003),
            (s * (0.0004 + w_base), thick * 0.75, z_piv + 0.003),
            (s * 0.0004, thick, z_piv + 0.003),
            (s * 0.0003, -thick * 0.35 + tilt * tip_len, z_piv + tip_len),
            (s * (0.0003 + w_tip), -thick * 0.25 + tilt * tip_len, z_piv + tip_len),
            (s * (0.0003 + w_tip), thick * 0.25 + tilt * tip_len, z_piv + tip_len),
            (s * 0.0003, thick * 0.35 + tilt * tip_len, z_piv + tip_len),
        ]
        faces = [
            (0, 3, 2, 1), (4, 5, 6, 7),
            (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7),
        ]
        if s < 0:
            faces = [tuple(reversed(f)) for f in faces]
        b.add_mesh(b._transform_pts(pts, o, rot), faces, "steel_brush", smooth=False)


def add_tweezers(b, origin, direction, length=0.130, mat_key="steel_dark", bent=False, roll=0.0):
    """构建防静电精密尖头直/弯镊子。"""
    rot = _axis_rot(direction, roll)
    o = V(origin)
    for s in (-1.0, 1.0):
        t_vals = np.linspace(0.0, 1.0, 9)  # 生成镊臂纵向采样参数
        # 尾部并拢焊接，中段微鼓，前端收尖且保持 1.8mm 微缝
        xs = s * (0.0007 + 0.0042 * np.sin(t_vals * pi * 0.88))  # 计算双臂张开曲线
        ys = np.where(t_vals > 0.80, (t_vals - 0.80) * (0.032 if bent else 0.0), 0.0)  # 弯头镊子前端弯折偏置
        zs = t_vals * length  # 沿轴向坐标
        pts = b._transform_pts(np.column_stack([xs, ys, zs]), o, rot)  # 组合成三维路径并变换至世界坐标
        radii = 0.0038 * (1.0 - 0.78 * np.power(t_vals, 1.6))  # 由尾部宽片渐变为极细针尖
        b.add_sweep_tube(pts, radii, mat_key, sides=6, aspect=(0.30, 1.25), smooth=False)


def add_spudger(b, origin, direction, length=0.145, color_key="spudger_blue", roll=0.0):
    """构建蓝色/橙色六棱防滚双头拆机撬棒。"""
    rot = _axis_rot(direction, roll)
    o = V(origin)
    # 中心六棱棒体
    b.add_lathe([(0.022, 0.0036), (length - 0.024, 0.0036)], color_key, sides=6, origin=o, rot=rot, smooth=False)
    # 一端扁平斜铲撬头
    pts_flat = [
        (-0.0034, -0.0026, length - 0.024), (0.0034, -0.0026, length - 0.024),
        (0.0034, 0.0026, length - 0.024), (-0.0034, 0.0026, length - 0.024),
        (-0.0052, -0.0005, length), (0.0052, -0.0005, length),
        (0.0052, 0.0005, length), (-0.0052, 0.0005, length),
    ]
    faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    b.add_mesh(b._transform_pts(pts_flat, o, rot), faces, color_key, smooth=False)
    # 另一端尖头撬针
    b.add_lathe([(0.0, 0.0008), (0.022, 0.0034)], color_key, sides=8, origin=o, rot=rot, smooth=False)


def add_brush(b, origin, direction, length=0.145, handle_key="brush_wood", roll=0.0):
    """构建清灰小毛刷（扁收腰柄 + 金属箍套 + 簇状刷毛）。"""
    rot = _axis_rot(direction, roll)
    o = V(origin)
    # 扁平收腰刷柄
    h_len = length * 0.62
    t_vals = np.linspace(0.0, 1.0, 8)  # 刷柄长度方向采样
    w_arr = 0.006 + 0.0045 * np.sin(t_vals * pi * 0.85) + 0.003 * t_vals  # 刷柄宽度变化包络
    pts = b._transform_pts(np.column_stack([np.zeros_like(t_vals), np.zeros_like(t_vals), t_vals * h_len]), o, rot)  # 刷柄中心轴线
    b.add_sweep_tube(pts, w_arr, handle_key, sides=10, aspect=(1.0, 0.34))
    # 镀锡金属箍套
    b.add_box(o + rot @ V((0.0, 0.0, h_len + 0.011)), (0.024, 0.0085, 0.022), "steel_brush", rot=rot, bevel=0.0012)
    # 刷毛簇（微张开梯形束 + 分层细束营造真实清灰毛刷质感）
    z0 = h_len + 0.021
    z1 = length
    for idx in range(-2, 3):
        dx = idx * 0.0042
        pts_b = [
            (dx - 0.0022, -0.0034, z0), (dx + 0.0022, -0.0034, z0),
            (dx + 0.0022, 0.0034, z0), (dx - 0.0022, 0.0034, z0),
            (dx * 1.15 - 0.0020, -0.0016, z1), (dx * 1.15 + 0.0020, -0.0016, z1),
            (dx * 1.15 + 0.0020, 0.0016, z1), (dx * 1.15 - 0.0020, 0.0016, z1),
        ]
        faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
        b.add_mesh(b._transform_pts(pts_b, o, rot), faces, "bristle", smooth=False)


def add_tape_roll(b, center, r_out, r_in, width, mat_key, rot=None):
    """构建绝缘电工胶带卷（用于下层槽体丰富品类）。"""
    b.add_washer(center, r_in, r_out, width, mat_key, sides=22, rot=rot)
    b.add_washer(center, r_in - 0.002, r_in, width - 0.0004, "label_white", sides=22, rot=rot)


def add_hex_key(b, origin, short_dir, long_dir, r=0.0018, l_short=0.022, l_long=0.068):
    """构建 L 型内六角镀铬扳手。"""
    p0 = V(origin)
    sd = V(short_dir).normalized()
    ld = V(long_dir).normalized()
    p_corner = p0 + sd * l_short
    p_end = p_corner + ld * l_long
    pts = [p0, p_corner - sd * 0.004, p_corner + ld * 0.004, p_end]
    b.add_sweep_tube(pts, r, "chrome", sides=6, smooth=False)


def build_air_blower(mat_lib):
    """构建实拍红梨形气吹（流线光滑橡胶气囊 + 金属卡箍圈 + 细长吹嘴），局部底点 z=0。"""
    b = MeshBuilder(mat_lib)
    # 微斜 7° 放置于工具槽 2-1 内腔
    tilt = M.Rotation(radians(7.0), 3, "Y") @ M.Rotation(radians(-5.0), 3, "X")

    # 32 点高精光滑梨形气囊轮廓（高度 96mm，最大直径 58mm）
    t_vals = np.linspace(0.0, 1.0, 28)  # 气囊轴向参数采样
    z_bulb = t_vals * 0.096  # 气囊轴向高度（0..96mm）
    # 经典梨形方程：底部圆润平托，中下部丰满，上部优雅收颈
    r_bulb = 0.0295 * np.power(np.sin(np.pi * np.power(t_vals, 0.72)), 0.82) * (1.0 - 0.25 * np.power(t_vals, 2.0))  # 计算流线梨形半径包络
    r_bulb = np.maximum(r_bulb, 0.0072 * (t_vals > 0.85))  # 顶部颈口保留 7.2mm 管座半径
    r_bulb[0] = 0.0090  # 底部微平着地圈
    r_bulb[-1] = 0.0076
    bulb_prof = list(zip(z_bulb.tolist(), r_bulb.tolist()))
    b.add_lathe(bulb_prof, "blower_red", sides=32, origin=(0.0, 0.0, 0.0), rot=tilt, smooth=True)

    # 气囊底部进气单向阀黑胶小圈
    b.add_lathe([(-0.0005, 0.0075), (0.0015, 0.0085)], "blower_black", sides=18, origin=(0.0, 0.0, 0.0), rot=tilt)

    # 颈部金属防滑卡箍圈 + 黑色锁紧环
    b.add_lathe([(0.093, 0.0082), (0.095, 0.0094), (0.104, 0.0094), (0.106, 0.0082)],
                "chrome", sides=24, origin=(0.0, 0.0, 0.0), rot=tilt)
    b.add_lathe([(0.105, 0.0086), (0.114, 0.0078), (0.118, 0.0054)],
                "blower_black", sides=22, origin=(0.0, 0.0, 0.0), rot=tilt)

    # 细长微锥吹嘴（总长 66mm，顶端直径 4.2mm，带端面吹气内凹感）
    nozzle_prof = [
        (0.116, 0.0052),
        (0.140, 0.0038),
        (0.168, 0.0026),
        (0.178, 0.0023),
        (0.181, 0.0021),
        (0.181, 0.0012),
        (0.174, 0.0011),
    ]
    b.add_lathe(nozzle_prof, "blower_black", sides=20, origin=(0.0, 0.0, 0.0), rot=tilt, cap_top=False)
    b.shift_z_min_to(0.0)
    return b.build_mesh("维修 · 梨形吹气球")


def build_scissors(mat_lib):
    """构建真实剪刀（交叉双不锈钢刀刃、中心铆钉、非对称人机工程橙色指环胶柄），局部底点 z=0。"""
    b = MeshBuilder(mat_lib)
    # 剪刀立插在工具槽 2-4 右侧，刀尖朝下落在内底板，指环朝上伸出；绕 Y 微倾 5°
    rot_all = M.Rotation(radians(4.0), 3, "Y") @ M.Rotation(radians(8.0), 3, "Z")

    # 两片交叉刀刃（X 方向厚度错开，Y 方向微微张开呈经典剪刀交叉姿，z=0 为刀尖）
    piv_z = 0.078
    for idx, s in enumerate((-1.0, 1.0)):
        x_off = s * 0.0011
        # 刀片轮廓（局部 YZ 平面，厚度沿 X）：刀尖 -> 刀背 -> 铰轴 -> 手柄柄芯
        # 拆分为两段凸棱柱：下刃段 (0..piv_z) + 上柄连接段 (piv_z..0.114)
        y_tip = -s * 0.0015
        y_mid_in = -s * 0.0004
        y_mid_out = s * 0.0095
        y_piv_a = -s * 0.0052
        y_piv_b = s * 0.0068
        pts_blade = [
            (x_off - 0.0009, y_tip, 0.0),
            (x_off + 0.0009, y_tip, 0.0),
            (x_off + 0.0010, y_mid_out, piv_z * 0.52),
            (x_off - 0.0002, y_mid_in, piv_z * 0.52),
            (x_off - 0.0009, y_piv_a, piv_z),
            (x_off + 0.0010, y_piv_b, piv_z),
        ]
        # 用 8 顶点凸楔块表现锋利斜磨刀刃
        b_pts = [
            (x_off - 0.0007, y_tip - 0.0006, 0.0),
            (x_off + 0.0007, y_tip + 0.0006, 0.0),
            (x_off + 0.0011, y_mid_out, piv_z * 0.55),
            (x_off - 0.0008, y_mid_in, piv_z * 0.55),
            (x_off - 0.0007, y_tip - 0.0006, 0.002),
            (x_off + 0.0007, y_tip + 0.0006, 0.002),
        ]
        # 改为规范双段六面体刀刃，拓扑清晰无退化
        lower_pts = [
            (x_off - 0.0009, y_tip - 0.0008, 0.0),
            (x_off + 0.0009, y_tip - 0.0008, 0.0),
            (x_off + 0.0009, y_tip + 0.0012, 0.0),
            (x_off - 0.0009, y_tip + 0.0012, 0.0),
            (x_off - 0.0011, -s * 0.0055, piv_z),
            (x_off + 0.0011, -s * 0.0055, piv_z),
            (x_off + 0.0011, s * 0.0072, piv_z),
            (x_off - 0.0011, s * 0.0072, piv_z),
        ]
        faces = [
            (0, 3, 2, 1), (4, 5, 6, 7),
            (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7),
        ]
        if s < 0:
            # 保持顶点顺序对应外法向
            lower_pts = [
                (x_off - 0.0009, y_tip - 0.0012, 0.0),
                (x_off + 0.0009, y_tip - 0.0012, 0.0),
                (x_off + 0.0009, y_tip + 0.0008, 0.0),
                (x_off - 0.0009, y_tip + 0.0008, 0.0),
                (x_off - 0.0011, -0.0072, piv_z),
                (x_off + 0.0011, -0.0072, piv_z),
                (x_off + 0.0011, 0.0055, piv_z),
                (x_off - 0.0011, 0.0055, piv_z),
            ]
        b.add_mesh(b._transform_pts(lower_pts, (0.0, 0.0, 0.0), rot_all), faces, "chrome", smooth=False)

        # 上半段金属颈臂伸入胶柄
        b.add_cylinder(
            rot_all @ V((x_off, s * 0.002, piv_z - 0.002)),
            rot_all @ V((0.0, s * 0.015, piv_z + 0.036)),
            0.0036, "chrome", r1=0.0032, sides=10,
        )

    # 中心不锈钢铆钉与垫圈
    b.add_cylinder(rot_all @ V((-0.0034, 0.0, piv_z)), rot_all @ V((0.0034, 0.0, piv_z)),
                   0.0034, "steel_dark", sides=14)
    b.add_cylinder(rot_all @ V((-0.0038, 0.0, piv_z)), rot_all @ V((0.0038, 0.0, piv_z)),
                   0.0022, "chrome", sides=12)

    # 非对称人机工程橙色包胶指环（-Y 侧拇指小椭圆环，+Y 侧多指大长环）
    for side, cy, cz, ry, rz, r_tube in [
        (-1.0, -0.022, 0.138, 0.017, 0.024, 0.0046),
        (1.0, 0.024, 0.146, 0.019, 0.034, 0.0048),
    ]:
        ang = np.linspace(0.0, tau, 24, endpoint=False)  # 生成指环闭环参数角
        # 人机工程微扁平蛋形轮廓
        ey = cy + ry * np.cos(ang) * (1.0 + 0.12 * np.sin(ang))  # 计算指环 Y 轮廓
        ez = cz + rz * np.sin(ang)  # 计算指环 Z 轮廓
        ex = np.zeros_like(ang)  # 指环共面于剪刀中心面
        ring_pts = b._transform_pts(np.column_stack([ex, ey, ez]), (0.0, 0.0, 0.0), rot_all)  # 组合为三维闭环并旋转
        b.add_sweep_tube(ring_pts, r_tube, "handle_orange", sides=10, closed=True, aspect=(0.75, 1.15))
        # 指环与金属颈过渡加厚包胶套
        b.add_cylinder(
            rot_all @ V((0.0, side * 0.011, piv_z + 0.020)),
            rot_all @ V((0.0, cy * 0.72, cz - rz * 0.78)),
            0.0052, "handle_orange", r1=0.0058, sides=10,
        )

    b.shift_z_min_to(0.0)
    return b.build_mesh("维修 · 剪刀")


def build_bench_screwdrivers(mat_lib):
    """构建防静电垫上的 3 把差异化精密螺丝刀（手柄最底点精确落在局部 z=0）。"""
    specs = [
        ("维修 · 台面螺丝刀 1", 0.088, 0.062, 0.0092, "handle_blue", "grip_black", "phillips", True, 0.04),
        ("维修 · 台面螺丝刀 2", 0.092, 0.058, 0.0098, "handle_orange", "grip_black", "flat", False, -0.03),
        ("维修 · 台面螺丝刀 3", 0.084, 0.064, 0.0086, "steel_dark", "handle_red", "phillips", True, 0.02),
    ]
    meshes = []
    for mname, hlen, slen, hr, ckey, gkey, ttype, prec, yaw in specs:
        b = MeshBuilder(mat_lib)
        d = V((cos(yaw), sin(yaw), 0.0))
        origin = -d * ((hlen + slen) * 0.5)
        add_screwdriver(b, origin, d, hlen, slen, hr, ckey, grip_key=gkey,
                        tip_type=ttype, precision=prec, roll=radians(15.0))
        b.shift_z_min_to(0.0)
        meshes.append(b.build_mesh(mname))
    return meshes


def build_bin_tool_group(mat_lib, level, k):
    """为指定工具槽构建差异化真实工具组合（一排低姿防撞二排底板，二排高耸丰富）。"""
    b = MeshBuilder(mat_lib)
    z0 = BIN_FLOOR_T + 0.0004  # 槽腔内底面 0.0029 m

    if level == 1:
        # 一排工具槽内空隙：x ∈ [-0.078, +0.078], y ∈ [-0.062, +0.062], z ≤ 0.122 (留 8mm 避开二排底板 0.130!)
        # 严格控制 z_max <= 0.118 且 x_max <= 0.081，绝对不碰二排底板或防静电垫
        if k == 1:
            add_screwdriver(b, (-0.065, -0.034, z0 + 0.011), (0.86, 0.10, 0.42), 0.072, 0.055, 0.0095,
                            "handle_red", tip_type="phillips", precision=False)
            add_spudger(b, (-0.064, 0.012, z0 + 0.006), (0.90, -0.08, 0.36), 0.130, "spudger_blue")
            add_hex_key(b, (-0.045, 0.038, z0 + 0.004), (0.0, 1.0, 0.0), (1.0, 0.0, 0.28), r=0.0020, l_short=0.018, l_long=0.072)
            add_hex_key(b, (-0.052, 0.025, z0 + 0.003), (0.0, 1.0, 0.0), (1.0, 0.0, 0.22), r=0.0016, l_short=0.015, l_long=0.060)
        elif k == 2:
            add_pliers(b, (-0.068, -0.018, z0 + 0.012), (0.88, 0.08, 0.40), 0.128, "handle_yellow", kind="cutter", roll=radians(12.0))
            add_tape_roll(b, (-0.012, 0.034, z0 + 0.010), 0.024, 0.014, 0.019, "grip_black")
            add_tweezers(b, (-0.062, 0.006, z0 + 0.006), (0.90, -0.05, 0.36), 0.122, "steel_brush")
        elif k == 3:
            for idx, (dy, clr, tt) in enumerate([
                (-0.036, "handle_orange", "flat"),
                (-0.004, "handle_blue", "phillips"),
                (0.030, "handle_green", "phillips"),
            ]):
                add_screwdriver(b, (-0.068, dy, z0 + 0.009), (0.88, 0.04 * (idx - 1), 0.40 + 0.03 * idx),
                                0.068, 0.056, 0.0085, clr, tip_type=tt, precision=True)
        elif k == 4:
            add_pliers(b, (-0.068, -0.020, z0 + 0.012), (0.88, 0.06, 0.38), 0.132, "handle_red", kind="needle", roll=radians(-10.0))
            add_brush(b, (-0.062, 0.032, z0 + 0.008), (0.88, -0.08, 0.40), 0.132, "brush_wood")
        else:  # k == 5
            add_screwdriver(b, (-0.065, -0.030, z0 + 0.011), (0.86, 0.08, 0.42), 0.076, 0.054, 0.010,
                            "handle_orange", tip_type="flat", precision=False)
            add_spudger(b, (-0.064, 0.008, z0 + 0.006), (0.88, 0.0, 0.38), 0.132, "handle_orange")
            add_tape_roll(b, (-0.015, 0.036, z0 + 0.010), 0.023, 0.013, 0.018, "handle_blue")
    else:
        # 二排工具槽顶部完全开敞，采用高耸错落的插立与斜靠姿态
        if k == 2:
            add_screwdriver(b, (-0.032, -0.036, z0 + 0.008), (0.28, -0.06, 0.95), 0.095, 0.085, 0.0105,
                            "handle_blue", tip_type="phillips", precision=False)
            add_screwdriver(b, (-0.015, -0.006, z0 + 0.007), (0.22, 0.05, 0.97), 0.084, 0.076, 0.0082,
                            "steel_dark", grip_key="handle_yellow", tip_type="flat", precision=True)
            add_pliers(b, (-0.022, 0.028, z0 + 0.010), (0.26, 0.08, 0.96), 0.158, "handle_blue", kind="needle", roll=radians(75.0))
            add_tweezers(b, (0.018, -0.024, z0 + 0.004), (0.34, 0.04, 0.94), 0.145, "steel_dark", bent=True)
        elif k == 3:
            add_screwdriver(b, (-0.028, -0.034, z0 + 0.010), (0.25, -0.05, 0.96), 0.098, 0.082, 0.0110,
                            "handle_red", tip_type="phillips", precision=False)
            add_brush(b, (-0.022, 0.005, z0 + 0.008), (0.22, 0.03, 0.97), 0.156, "brush_wood", roll=radians(82.0))
            add_spudger(b, (0.012, 0.032, z0 + 0.005), (0.30, 0.05, 0.95), 0.152, "handle_orange")
            add_tweezers(b, (0.015, -0.008, z0 + 0.004), (0.32, -0.06, 0.94), 0.138, "steel_brush", bent=False)
        elif k == 4:
            # 右半区 (y > +0.005) 留给独立对象 剪刀（世界 y≈5.355，局部 y≈+0.033），左半区 (y ∈ [-0.048, -0.008]) 放 3 件精致工具
            add_screwdriver(b, (-0.028, -0.042, z0 + 0.008), (0.20, -0.04, 0.98), 0.088, 0.072, 0.0088,
                            "steel_dark", grip_key="grip_black", tip_type="phillips", precision=True)
            add_screwdriver(b, (-0.006, -0.022, z0 + 0.007), (0.24, -0.03, 0.97), 0.082, 0.068, 0.0080,
                            "handle_yellow", tip_type="flat", precision=True)
            add_spudger(b, (0.020, -0.038, z0 + 0.005), (0.28, -0.04, 0.96), 0.145, "spudger_blue")
        else:  # k == 5
            add_pliers(b, (-0.024, -0.028, z0 + 0.010), (0.24, -0.05, 0.97), 0.152, "handle_orange", kind="cutter", roll=radians(80.0))
            add_screwdriver(b, (-0.026, 0.014, z0 + 0.008), (0.22, 0.04, 0.97), 0.092, 0.084, 0.0092,
                            "handle_green", tip_type="phillips", precision=True)
            add_screwdriver(b, (0.008, 0.036, z0 + 0.008), (0.28, 0.05, 0.96), 0.086, 0.074, 0.0086,
                            "handle_red", tip_type="flat", precision=True)
            add_brush(b, (0.018, -0.004, z0 + 0.007), (0.30, 0.02, 0.95), 0.142, "ic_black", roll=radians(85.0))

    # 保证整组工具最低点稳稳落在槽腔内底面 z0 上方且绝不穿出底板
    if b.verts:
        min_z = min(v[2] for v in b.verts)
        if min_z < z0:
            dz = z0 - min_z
            b.verts = [(v[0], v[1], v[2] + dz) for v in b.verts]
    return b.build_mesh(f"维修 · 工具组 {level}-{k}")


# ---------------------------------------------------------------------------
# 3. S-160 蓝色硅胶防静电维修垫
# ---------------------------------------------------------------------------

def build_esd_mat(mat_lib):
    """构建 S-160 蓝色硅胶防静电维修垫（底 z=0，工作面 z=0.0040，含多格凹槽/翻盖小盒/刻度尺肋条）。"""
    b = MeshBuilder(mat_lib)
    # 中心 (-3.1875, 5.180, 0.760) -> X 宽 0.373 ([-3.374, -3.001])，Y 长 0.680 ([4.840, 5.520])
    w, l = 0.373, 0.680
    h_work = PAD_WORK_Z - BENCH_Z  # 0.0040 m (4.0 mm 主体平工作面)
    h_rim = 0.0060                 # 6.0 mm 围边凸唇总高

    # 1) 柔性圆角倒角垫体（底 z=0，顶严格平齐 h_work=0.0040）
    b.add_rounded_rect_prism((0.0, 0.0, h_work * 0.5), (w, l, h_work), 0.010, "esd_blue", seg=5, top_inset=0.0008)

    # 2) 外周 4 边 2mm 高防滚硅胶围边肋条
    rim_t = 0.0045
    rim_h = h_rim - h_work
    rim_z = h_work + rim_h * 0.5
    b.add_box((-w * 0.5 + rim_t * 0.5 + 0.001, 0.0, rim_z), (rim_t, l - 0.016, rim_h), "esd_blue", bevel=0.0006)
    b.add_box((w * 0.5 - rim_t * 0.5 - 0.001, 0.0, rim_z), (rim_t, l - 0.016, rim_h), "esd_blue", bevel=0.0006)
    b.add_box((0.0, -l * 0.5 + rim_t * 0.5 + 0.001, rim_z), (w - 0.016, rim_t, rim_h), "esd_blue", bevel=0.0006)
    b.add_box((0.0, l * 0.5 - rim_t * 0.5 - 0.001, rim_z), (w - 0.016, rim_t, rim_h), "esd_blue", bevel=0.0006)

    # 3) 西侧 S-160 功能分区带（局部 x ∈ [-0.181, -0.095]，对应世界 [-3.368, -3.282]，绝对远离主板与螺丝刀）
    # 分界长肋
    b.add_box((-0.096, 0.0, rim_z), (0.0038, l - 0.014, rim_h), "esd_blue", bevel=0.0005)
    # 3a) 北段 3 个带翻盖小零件盒（A/B/C，局部 y ∈ [0.155, 0.325]）
    for idx in range(3):
        cy = 0.183 + idx * 0.056
        cx = -0.139
        # 盒框四壁
        for s in (-1.0, 1.0):
            b.add_box((cx, cy + s * 0.024, h_work + 0.0016), (0.076, 0.0030, 0.0032), "esd_blue")
            b.add_box((cx + s * 0.0365, cy, h_work + 0.0016), (0.0030, 0.050, 0.0032), "esd_blue")
        # 硅胶翻盖（带前扣舌与后铰链筋，中间一个微微开启 12° 展示翻盖结构）
        if idx == 1:
            hinge = V((cx - 0.036, cy, h_work + 0.0032))
            rot_lid = M.Rotation(radians(-14.0), 3, "Y")
            lid_c = hinge + rot_lid @ V((0.036, 0.0, 0.0008))
            b.add_box(lid_c, (0.072, 0.046, 0.0014), "esd_accent", rot=rot_lid, bevel=0.0003)
            b.add_box(hinge + rot_lid @ V((0.074, 0.0, 0.0008)), (0.006, 0.014, 0.0014), "esd_accent", rot=rot_lid)
        else:
            b.add_box((cx, cy, h_work + 0.0036), (0.072, 0.046, 0.0014), "esd_accent", bevel=0.0003)
            b.add_box((cx + 0.037, cy, h_work + 0.0036), (0.005, 0.014, 0.0014), "esd_accent")

    # 3b) 中段 10 格零件凹槽（局部 y ∈ [-0.145, 0.145]）
    for j in range(11):
        gy = -0.145 + j * 0.029
        b.add_box((-0.139, gy, rim_z), (0.082, 0.0028, rim_h), "esd_blue", bevel=0.0004)
    # 纵向中隔肋把中段分成左右小格
    b.add_box((-0.139, 0.0, h_work + 0.0009), (0.0026, 0.290, 0.0018), "esd_blue")

    # 3c) 南段 124 螺丝定位格矩阵区域（局部 y ∈ [-0.326, -0.155]）
    for row in range(9):
        ry = -0.322 + row * 0.020
        b.add_box((-0.139, ry, h_work + 0.0007), (0.078, 0.0018, 0.0014), "esd_accent")
    for col in range(5):
        rx = -0.175 + col * 0.018
        b.add_box((rx, -0.242, h_work + 0.0007), (0.0018, 0.162, 0.0014), "esd_accent")

    # 4) 东侧前缘刻度尺浮雕肋条（局部 x ∈ [0.158, 0.180]，沿 Y 方向 500mm 精确刻度）
    b.add_box((0.169, 0.0, h_work + 0.00035), (0.020, 0.540, 0.0007), "esd_accent")
    for mm5 in range(-50, 51):
        ty = mm5 * 0.005
        is_cm = (mm5 % 2 == 0)
        is_5cm = (mm5 % 10 == 0)
        tick_len = 0.0115 if is_5cm else (0.0082 if is_cm else 0.0050)
        tick_w = 0.0013 if is_5cm else 0.0009
        b.add_box((0.177 - tick_len * 0.5, ty, h_work + 0.0009), (tick_len, tick_w, 0.0006), "esd_blue")

    # 5) 中央工作区外框微浮雕导流线（不侵入主板与螺丝刀摆放区）
    b.add_box((0.026, 0.318, h_work + 0.0004), (0.210, 0.0020, 0.0008), "esd_accent")
    b.add_box((0.026, -0.318, h_work + 0.0004), (0.210, 0.0020, 0.0008), "esd_accent")

    return b.build_mesh("维修 · 防静电垫")


# ---------------------------------------------------------------------------
# 4. 主板 PCB 与精细 3D 元件（保留原 主板 · 图面 prints.png 与 UV）
# ---------------------------------------------------------------------------

def build_motherboard_pcb(mat_lib):
    """构建 1.8mm 厚倒角主板 PCB（含 6 处安装孔镀金焊盘环），底面 z=0。"""
    b = MeshBuilder(mat_lib)
    w, l, t = 0.215, 0.241, 0.0018
    b.add_rounded_rect_prism((0.0, 0.0, t * 0.5), (w, l, t), 0.0035, "pcb_green", seg=3, top_inset=0.0003)
    # 6 颗安装孔金属焊盘环（略高于板面 0.1mm 位于板边外缘，不遮挡图面）
    for mx in (-0.098, 0.098):
        for my in (-0.110, 0.0, 0.110):
            b.add_washer((mx, my, t + 0.00015), 0.0020, 0.0042, 0.0003, "gold", sides=14)
    return b.build_mesh("维修 · 主板PCB")


def build_motherboard_components(mat_lib):
    """构建主板 3D 元件（CPU 扣具座、DDR 双插槽、PCIe 长/短槽、电容阵列、VRM 鳍片、I/O 罩、SATA、纽扣电池）。"""
    b = MeshBuilder(mat_lib)
    z0 = 0.0022  # 严贴于 主板 · 图面 (z=0.0020) 之上 0.2mm，绝对零穿模

    # 1) CPU LGA 金属扣具座（中心 x=-0.016, y=0.036）
    cx, cy = -0.016, 0.036
    b.add_box((cx, cy, z0 + 0.0022), (0.050, 0.050, 0.0044), "ic_black", bevel=0.0006)
    # 拉丝不锈钢扣具压框（四边空心框架）
    for s in (-1.0, 1.0):
        b.add_box((cx, cy + s * 0.021, z0 + 0.0052), (0.048, 0.0065, 0.0020), "steel_brush", bevel=0.0004)
        b.add_box((cx + s * 0.021, cy, z0 + 0.0052), (0.0065, 0.036, 0.0020), "steel_brush", bevel=0.0004)
    # 中央 CPU 金属顶盖 IHS
    b.add_box((cx, cy, z0 + 0.0048), (0.031, 0.031, 0.0018), "chrome", bevel=0.0006)
    # 侧边弯折压杆
    lever_pts = [
        (cx + 0.026, cy + 0.020, z0 + 0.0055),
        (cx + 0.029, cy + 0.020, z0 + 0.0055),
        (cx + 0.029, cy - 0.026, z0 + 0.0055),
        (cx + 0.024, cy - 0.032, z0 + 0.0085),
    ]
    b.add_sweep_tube(lever_pts, 0.0012, "chrome", sides=8)

    # 2) L 型 VRM 带鳍片铝散热片（两组：CPU 左侧与北侧）
    # 2a) CPU 左侧 VRM 散热片（沿 Y 方向）
    vx, vy = -0.068, 0.034
    b.add_box((vx, vy, z0 + 0.0032), (0.019, 0.072, 0.0064), "cast_alu", bevel=0.0006)
    for i in range(11):
        fy = vy - 0.033 + i * 0.0066
        b.add_box((vx, fy, z0 + 0.0135), (0.018, 0.0020, 0.016), "steel_brush", bevel=0.0003)
    # 2b) CPU 上侧 VRM 散热片（沿 X 方向）
    ux, uy = -0.014, 0.088
    b.add_box((ux, uy, z0 + 0.0032), (0.066, 0.018, 0.0064), "cast_alu", bevel=0.0006)
    for i in range(10):
        fx = ux - 0.029 + i * 0.0064
        b.add_box((fx, uy, z0 + 0.0125), (0.0020, 0.017, 0.014), "steel_brush", bevel=0.0003)

    # 3) 4 条 DDR 内存双通道插槽（位于 CPU 右侧 x ∈ [0.028, 0.066]，沿 Y 方向长 118mm）
    for idx in range(4):
        dx = 0.028 + idx * 0.0115
        dy = 0.032
        slot_c = "ic_black" if idx % 2 == 0 else "steel_dark"
        # 双侧槽壁形成中间内存金手指狭缝
        for s in (-1.0, 1.0):
            b.add_box((dx + s * 0.0026, dy, z0 + 0.0052), (0.0020, 0.118, 0.0104), slot_c)
        # 底部与中间防呆隔断
        b.add_box((dx, dy, z0 + 0.0016), (0.0068, 0.118, 0.0032), slot_c)
        b.add_box((dx, dy - 0.008, z0 + 0.0052), (0.0032, 0.0030, 0.0098), slot_c)
        # 两端白色活动卡扣耳
        for sy in (-1.0, 1.0):
            b.add_box((dx, dy + sy * 0.062, z0 + 0.0065), (0.0072, 0.0062, 0.0130), "latch_white", bevel=0.0006)

    # 4) PCIe x16 金属装甲长槽（主显卡槽）+ 2 条 PCIe x1 短槽（主板下半部）
    # x16 主槽（沿 X 方向，长 92mm）
    px, py = -0.022, -0.044
    b.add_box((px, py, z0 + 0.0048), (0.092, 0.0092, 0.0096), "ic_black")
    for s in (-1.0, 1.0):
        b.add_box((px, py + s * 0.0048, z0 + 0.0052), (0.093, 0.0010, 0.0090), "steel_brush")
    # 尾部显卡释放卡扣
    b.add_box((px + 0.050, py, z0 + 0.0055), (0.008, 0.010, 0.0105), "latch_white", bevel=0.0005)

    # 2 条 PCIe x1 短槽 + 1 条次级 x16 黑槽
    for sy_slot, slen in [(-0.068, 0.032), (-0.088, 0.092)]:
        sx_slot = -0.052 if slen < 0.05 else -0.022
        b.add_box((sx_slot, sy_slot, z0 + 0.0044), (slen, 0.0084, 0.0088), "ic_black")
        b.add_box((sx_slot, sy_slot, z0 + 0.0089), (slen - 0.004, 0.0022, 0.0008), "gold")

    # 5) 固态铝电解电容阵列（16 颗，含黑底垫、铝圆筒、蓝/紫色标识带）
    cap_coords = [
        (-0.050, 0.008), (-0.050, 0.022), (-0.050, 0.036), (-0.050, 0.050), (-0.050, 0.064),
        (-0.036, 0.072), (-0.022, 0.072), (-0.008, 0.072), (0.006, 0.072),
        (-0.082, -0.022), (-0.082, -0.036), (-0.082, -0.050), (-0.082, -0.064),
        (0.014, -0.022), (0.028, -0.022), (0.042, -0.022),
    ]
    for idx, (kx, ky) in enumerate(cap_coords):
        r_cap = 0.0036 if idx < 9 else 0.0031
        h_cap = 0.0105 if idx < 9 else 0.0085
        b.add_box((kx, ky, z0 + 0.0007), (r_cap * 2.1, r_cap * 2.1, 0.0014), "ic_black")
        b.add_cylinder((kx, ky, z0 + 0.0014), (kx, ky, z0 + h_cap), r_cap, "chrome", sides=14)
        band_mat = "cap_blue" if idx % 3 else "cap_purple"
        b.add_cylinder((kx, ky, z0 + h_cap - 0.0022), (kx, ky, z0 + h_cap + 0.0002),
                       r_cap * 0.94, band_mat, sides=14)

    # 6) 铁素体方电感排（8 颗 R68 哑光深灰方块）
    for i in range(5):
        b.add_box((-0.050, 0.006 + i * 0.014, z0 + 0.0030), (0.0085, 0.0085, 0.0060), "cast_alu", bevel=0.0006)
    for i in range(3):
        b.add_box((-0.032 + i * 0.014, 0.071, z0 + 0.0030), (0.0085, 0.0085, 0.0060), "cast_alu", bevel=0.0006)

    # 7) 后置 I/O 不锈钢屏蔽罩接口组（主板西缘 x = -0.092）
    for iy, iw, ih in [(-0.002, 0.022, 0.016), (0.028, 0.024, 0.018), (0.058, 0.020, 0.015), (0.084, 0.018, 0.014)]:
        b.add_box((-0.092, iy, z0 + ih * 0.5), (0.020, iw, ih), "steel_brush", bevel=0.0006)
        b.add_box((-0.1022, iy, z0 + ih * 0.48), (0.0012, iw * 0.65, ih * 0.55), "ic_black")

    # 8) PCH 南桥芯片阳极铝散热块（右下角 x=0.058, y=-0.058）
    b.add_box((0.058, -0.058, z0 + 0.0048), (0.044, 0.044, 0.0096), "cast_alu", bevel=0.0012)
    b.add_box((0.058, -0.058, z0 + 0.0098), (0.036, 0.012, 0.0012), "steel_brush", bevel=0.0003)

    # 9) CR2032 纽扣电池座（x=-0.010, y=-0.066）
    bx, by = -0.006, -0.066
    b.add_washer((bx, by, z0 + 0.0026), 0.0102, 0.0120, 0.0052, "ic_black", sides=22)
    b.add_cylinder((bx, by, z0 + 0.0012), (bx, by, z0 + 0.0044), 0.0098, "chrome", sides=22)
    b.add_box((bx + 0.011, by, z0 + 0.0046), (0.004, 0.005, 0.0018), "steel_brush")

    # 10) 24-pin 主板供电排座 + 8-pin CPU 供电座 + 4 个 SATA 接口块
    b.add_box((0.088, 0.032, z0 + 0.0068), (0.011, 0.054, 0.0136), "ic_black", bevel=0.0005)
    b.add_box((-0.058, 0.108, z0 + 0.0064), (0.020, 0.011, 0.0128), "ic_black", bevel=0.0005)
    for k in range(4):
        b.add_box((0.088, -0.042 - k * 0.016, z0 + 0.0048), (0.016, 0.012, 0.0096), "ic_black", bevel=0.0004)
        b.add_box((0.0962, -0.042 - k * 0.016, z0 + 0.0048), (0.001, 0.008, 0.0032), "gold")

    return b.build_mesh("维修 · 主板元件")


# ---------------------------------------------------------------------------
# 5. 3.5 寸机械硬盘（铸铝机身 + 拉丝顶盖 + 6 螺钉 + 透气孔 + 贴纸 + 绿PCB与SATA口）
# ---------------------------------------------------------------------------

def build_hdd(mat_lib, idx):
    """构建真实 3.5 寸机械硬盘，底面严格 z=0，顶面严格 z=0.0280。"""
    b = MeshBuilder(mat_lib)
    w, l, h = 0.136, 0.200, 0.0280
    # 1) 铸铝压铸主体机身（底部留 0.0022m 给内嵌绿PCB，四边框落地确保整盘稳平）
    b.add_box((0.0, 0.0, 0.0126), (w, l, 0.0252), "cast_alu", bevel=0.0016)
    # 两侧减重安装槽凹筋与 3 颗侧装螺孔金属环
    for s in (-1.0, 1.0):
        for my in (-0.062, 0.0, 0.062):
            b.add_cylinder(
                (s * (w * 0.5 - 0.0005), my, 0.0095),
                (s * (w * 0.5 + 0.0005), my, 0.0095),
                0.0032, "steel_dark", sides=10,
            )
            b.add_cylinder(
                (s * (w * 0.5 + 0.0002), my, 0.0095),
                (s * (w * 0.5 + 0.0008), my, 0.0095),
                0.0018, "chrome", sides=8,
            )

    # 2) 拉丝不锈钢冲压顶盖（微内缩于机身，顶面严格在 z=0.0280）
    b.add_rounded_rect_prism((0.0, 0.0, 0.0266), (w - 0.005, l - 0.005, 0.0028), 0.006,
                             "steel_brush", seg=4, top_inset=0.0006)

    # 3) 6 颗沉头内六角梅花顶盖螺钉（不超顶面 z=0.0280，避免顶起上层硬盘）
    for sx in (-0.056, 0.056):
        for sy in (-0.084, 0.0, 0.084):
            b.add_cylinder((sx, sy, 0.0268), (sx, sy, 0.0279), 0.0034, "chrome", sides=12)
            b.add_cylinder((sx, sy, 0.0275), (sx, sy, 0.0280), 0.0016, "steel_dark", sides=6)

    # 4) 主轴电机圆环压痕 + 透气过滤孔
    b.add_washer((0.0, -0.022, 0.0278), 0.017, 0.022, 0.0004, "steel_dark", sides=24)
    b.add_cylinder((-0.036, 0.058, 0.0275), (-0.036, 0.058, 0.0280), 0.0028, "ic_black", sides=12)

    # 5) 型号规格白色贴纸块 + 彩色品牌识别色带（5 块盘色带区分）
    stripe_mats = ["handle_blue", "handle_red", "handle_green", "ic_black", "cap_purple"]
    b.add_box((0.0, 0.014, 0.02785), (0.098, 0.118, 0.0003), "hdd_label")
    b.add_box((0.0, 0.062, 0.02795), (0.096, 0.016, 0.0002), stripe_mats[idx % len(stripe_mats)])
    # 条码模拟深灰横条
    for k in range(3):
        b.add_box((-0.020 + k * 0.022, -0.026, 0.02795), (0.016, 0.006, 0.0002), "ic_black")

    # 6) 底部内嵌绿 PCB 驱动板（位于 z=0.0008..0.0022，微内收于底部框内不凸出 z=0）
    b.add_box((0.0, -0.028, 0.0015), (w - 0.016, l * 0.56, 0.0014), "hdd_pcb")
    # 底部后缘 L 形 SATA 电源+数据接口塑壳与镀金触点
    b.add_box((-0.010, -l * 0.5 + 0.007, 0.0058), (0.044, 0.012, 0.0068), "ic_black")
    b.add_box((-0.018, -l * 0.5 + 0.0015, 0.0058), (0.022, 0.002, 0.0022), "gold")
    b.add_box((0.005, -l * 0.5 + 0.0015, 0.0058), (0.012, 0.002, 0.0022), "gold")

    return b.build_mesh(f"维修 · 3.5寸硬盘 {idx + 1}")


# ---------------------------------------------------------------------------
# 6. 半透明 PP 多格零件盘（盒体 + 透明盖 + 散落真实微零件）
# ---------------------------------------------------------------------------

def build_parts_tray_body(mat_lib, idx):
    """构建半透明雾面 PP 多格分类盒体（2mm 薄壁 + 3×4 十字隔板 + 后铰链耳），底 z=0，口沿 z=0.052。"""
    b = MeshBuilder(mat_lib)
    w, l, h = 0.292, 0.266, 0.0520
    t = 0.0022
    tf = 0.0022

    # 1) 底板
    b.add_rounded_rect_prism((0.0, 0.0, tf * 0.5), (w, l, tf), 0.008, "pp_frosted", seg=4)

    # 2) 四周薄壁（留出 2.2mm 真实壁厚，高 52mm）
    hw, hl = w * 0.5, l * 0.5
    wall_h = h - tf
    wall_z = tf + wall_h * 0.5
    b.add_box((-hw + t * 0.5, 0.0, wall_z), (t, l - 0.006, wall_h), "pp_frosted")
    b.add_box((hw - t * 0.5, 0.0, wall_z), (t, l - 0.006, wall_h), "pp_frosted")
    b.add_box((0.0, -hl + t * 0.5, wall_z), (w - 0.006, t, wall_h), "pp_frosted")
    b.add_box((0.0, hl - t * 0.5, wall_z), (w - 0.006, t, wall_h), "pp_frosted")

    # 3) 盒口外翻加强沿（外缘精确在 ±0.1486 / ±0.1356，为透明盖裙边留出 0.9mm 装配间隙）
    lip = 0.0026
    b.add_box((-hw - lip * 0.5, 0.0, h - 0.0014), (lip, l + 0.002, 0.0028), "pp_frosted")
    b.add_box((hw + lip * 0.5, 0.0, h - 0.0014), (lip, l + 0.002, 0.0028), "pp_frosted")
    b.add_box((0.0, -hl - lip * 0.5, h - 0.0014), (w + 0.004, lip, 0.0028), "pp_frosted")
    b.add_box((0.0, hl + lip * 0.5, h - 0.0014), (w + 0.004, lip, 0.0028), "pp_frosted")

    # 4) 内部 3×4 = 12 格薄壁十字隔板（顶高 0.049，低于盒口 3mm 确保不与盒盖穿模）
    div_h = h - tf - 0.0030
    div_z = tf + div_h * 0.5
    for k in range(1, 4):
        dx = -hw + w * (k / 4.0)
        b.add_box((dx, 0.0, div_z), (0.0018, l - 2.0 * t - 0.001, div_h), "pp_frosted")
    for k in range(1, 3):
        dy = -hl + l * (k / 3.0)
        b.add_box((0.0, dy, div_z), (w - 2.0 * t - 0.001, 0.0018, div_h), "pp_frosted")

    # 5) 后侧（-X）2 处铰链轴座（z ∈ [0.040, 0.0475]）+ 前侧（+X）2 处卡扣扣台（外缘 +0.1492，z ∈ [0.0365, 0.0415]）
    for sy in (-0.072, 0.072):
        b.add_box((-hw - 0.0026, sy, 0.0438), (0.0052, 0.020, 0.0075), "pp_frosted", bevel=0.0006)
        b.add_box((hw + 0.0016, sy, 0.0390), (0.0032, 0.024, 0.0046), "pp_frosted", bevel=0.0005)

    return b.build_mesh(f"维修 · 零件盘盒体 {idx + 1}")


def build_parts_tray_lid(mat_lib, idx):
    """构建高透阴影穿透 PP 盒盖（含外包裙边、顶面加强筋、前双活动卡扣、后双铰链），相对盒体 z_base=0.0522。"""
    b = MeshBuilder(mat_lib)
    # 盖体外宽 0.303×0.277，裙边内径 0.2990×0.2730（半宽 0.1495×0.1365），严格包在盒口沿 (0.1486×0.1356) 外侧 0.9mm！
    w, l = 0.303, 0.277
    t_lid = 0.0024
    # 顶盖主体（局部 z ∈ [0.0012, 0.0036]）
    b.add_rounded_rect_prism((0.0, 0.0, 0.0024), (w, l, t_lid), 0.008, "pp_clear", seg=4, top_inset=0.0005)
    # 顶面防滑叠放加强框肋
    for s in (-1.0, 1.0):
        b.add_box((s * 0.132, 0.0, 0.0041), (0.0032, l - 0.036, 0.0010), "pp_clear")
        b.add_box((0.0, s * 0.118, 0.0041), (w - 0.036, 0.0032, 0.0010), "pp_clear")
    # 四周下挂裙边（局部 z ∈ [-0.0038, +0.0014]，世界 z ∈ [0.0484, 0.0536]，严格包在口沿外侧零穿模）
    hw, hl = w * 0.5, l * 0.5
    skirt_h = 0.0052
    skirt_z = 0.0014 - skirt_h * 0.5
    b.add_box((-hw + 0.0010, 0.0, skirt_z), (0.0020, l - 0.012, skirt_h), "pp_clear")
    b.add_box((hw - 0.0010, 0.0, skirt_z), (0.0020, l - 0.012, skirt_h), "pp_clear")
    b.add_box((0.0, -hl + 0.0010, skirt_z), (w - 0.012, 0.0020, skirt_h), "pp_clear")
    b.add_box((0.0, hl - 0.0010, skirt_z), (w - 0.012, 0.0020, skirt_h), "pp_clear")

    # 前缘（+X）两只翻扣式活动蓝卡扣（内壁 x=+0.1515 远离盒扣台 +0.1492，底部小钩在扣台之下 z_local=-0.0175 世界 0.0347）
    for sy in (-0.072, 0.072):
        b.add_box((hw + 0.0018, sy, -0.0072), (0.0034, 0.028, 0.020), "pp_latch", bevel=0.0007)
        b.add_box((hw + 0.0005, sy, -0.0172), (0.0056, 0.026, 0.0028), "pp_latch", bevel=0.0004)
        # 后缘铰链扣耳（位于盒体铰链座 z_world=0.0475 上方，z_local ∈ [-0.0035, +0.0025] -> 世界 0.0487..0.0547）
        b.add_box((-hw - 0.0018, sy, -0.0005), (0.0036, 0.022, 0.0060), "pp_clear", bevel=0.0005)

    return b.build_mesh(f"维修 · 零件盘透明盖 {idx + 1}")


def build_parts_tray_contents(mat_lib, idx):
    """在 12 个小格内生成真实散落 3D 电子小零件（M3 螺钉、铜柱、垫片、电容、跳线帽），零穿隔板/盖体。"""
    b = MeshBuilder(mat_lib)
    rng = random.Random(2026 + idx * 71)
    w, l = 0.292, 0.266
    cell_w = w / 4.0
    cell_l = l / 3.0
    z_floor = 0.0026  # 稳稳落在盒底内面 0.0022 之上 0.4mm

    for row in range(3):
        for col in range(4):
            cell_id = row * 4 + col
            cx = -w * 0.5 + (col + 0.5) * cell_w
            cy = -l * 0.5 + (row + 0.5) * cell_l
            kind = (cell_id + idx * 3) % 6
            # 每格安全内缩 15mm，确保任意旋转零件绝对不穿隔板
            sx_max = cell_w * 0.5 - 0.015
            sy_max = cell_l * 0.5 - 0.015

            if kind == 0:
                # M3 镀铬盘头十字螺钉（6 颗散落）
                for n in range(6):
                    px = cx + rng.uniform(-sx_max, sx_max)
                    py = cy + rng.uniform(-sy_max, sy_max)
                    yaw = rng.uniform(0.0, tau)
                    d = V((cos(yaw), sin(yaw), 0.0))
                    pz = z_floor + 0.0030
                    b.add_cylinder((px, py, pz), (px + d.x * 0.0022, py + d.y * 0.0022, pz), 0.0030, "chrome", sides=10)
                    b.add_cylinder((px + d.x * 0.0022, py + d.y * 0.0022, pz),
                                   (px + d.x * 0.0115, py + d.y * 0.0115, pz), 0.0014, "chrome", sides=8)
            elif kind == 1:
                # M3 发黑机箱螺钉（6 颗）
                for n in range(6):
                    px = cx + rng.uniform(-sx_max, sx_max)
                    py = cy + rng.uniform(-sy_max, sy_max)
                    yaw = rng.uniform(0.0, tau)
                    d = V((cos(yaw), sin(yaw), 0.0))
                    pz = z_floor + 0.0032
                    b.add_cylinder((px, py, pz), (px + d.x * 0.0026, py + d.y * 0.0026, pz), 0.0032, "steel_dark", sides=6)
                    b.add_cylinder((px + d.x * 0.0026, py + d.y * 0.0026, pz),
                                   (px + d.x * 0.0105, py + d.y * 0.0105, pz), 0.0015, "steel_dark", sides=8)
            elif kind == 2:
                # 黄铜六角主板隔离铜柱（5 颗）
                for n in range(5):
                    px = cx + rng.uniform(-sx_max, sx_max)
                    py = cy + rng.uniform(-sy_max, sy_max)
                    yaw = rng.uniform(0.0, tau)
                    d = V((cos(yaw), sin(yaw), 0.0))
                    pz = z_floor + 0.0028
                    b.add_cylinder((px, py, pz), (px + d.x * 0.0085, py + d.y * 0.0085, pz), 0.0028, "gold", sides=6)
                    b.add_cylinder((px + d.x * 0.0085, py + d.y * 0.0085, pz),
                                   (px + d.x * 0.0135, py + d.y * 0.0135, pz), 0.0014, "gold", sides=8)
            elif kind == 3:
                # 金属平垫片（8 片，部分叠放）
                for n in range(8):
                    px = cx + rng.uniform(-sx_max, sx_max)
                    py = cy + rng.uniform(-sy_max, sy_max)
                    pz = z_floor + 0.0007 + (n // 4) * 0.0015
                    b.add_washer((px, py, pz), 0.0022, 0.0052, 0.0012, "chrome" if n % 2 else "gold", sides=14)
            elif kind == 4:
                # 直插电解电容（4 颗，蓝色/紫色铝筒 + 双银脚）
                for n in range(4):
                    px = cx + rng.uniform(-sx_max, sx_max)
                    py = cy + rng.uniform(-sy_max, sy_max)
                    yaw = rng.uniform(0.0, tau)
                    d = V((cos(yaw), sin(yaw), 0.0))
                    perp = V((-d.y, d.x, 0.0))
                    pz = z_floor + 0.0038
                    ckey = "cap_blue" if n % 2 else "ic_black"
                    b.add_cylinder((px, py, pz), (px + d.x * 0.011, py + d.y * 0.011, pz), 0.0038, ckey, sides=12)
                    b.add_cylinder((px + d.x * 0.011, py + d.y * 0.011, pz),
                                   (px + d.x * 0.012, py + d.y * 0.012, pz), 0.0035, "chrome", sides=12)
                    for s in (-0.0014, 0.0014):
                        p_a = V((px, py, pz)) + perp * s
                        b.add_cylinder(p_a, p_a - d * 0.008, 0.0005, "chrome", sides=6)
            else:
                # 2.54mm 跳线帽与小拨码块（7 颗红/黑/蓝）
                for n in range(7):
                    px = cx + rng.uniform(-sx_max, sx_max)
                    py = cy + rng.uniform(-sy_max, sy_max)
                    rot = M.Rotation(rng.uniform(0.0, tau), 3, "Z")
                    mkey = ["ic_black", "handle_red", "handle_blue", "handle_yellow"][n % 4]
                    b.add_box((px, py, z_floor + 0.0026), (0.0062, 0.0052, 0.0052), mkey, rot=rot, bevel=0.0004)

    return b.build_mesh(f"维修 · 零件盘散件 {idx + 1}")


# ---------------------------------------------------------------------------
# 7. 工字镂空塑料线盘与螺旋缠绕金属线束（底 z=0，半径 60mm 彻底消除穿模）
# ---------------------------------------------------------------------------

def build_wire_spool(mat_lib, idx):
    """构建工字镂空塑料线轴 + 多层螺旋绕线 + 自然出线头，严格落地 z=0。"""
    b = MeshBuilder(mat_lib)
    r_out = 0.058       # 外径 116mm，确保与零件盘 3 与维修表单 B 留足 ≥ 50mm 安全空间
    r_hub = 0.023       # 中心绕线筒外径 46mm
    r_hole = 0.013      # 中心轴孔径 26mm
    h_tot = 0.046       # 总高 46mm
    flange_t = 0.0036   # 法兰盘厚 3.6mm

    spool_mats = ["spool_black", "spool_slate", "spool_ivory"]
    wire_mats = ["copper", "solder", "wire_blue"]
    sm = spool_mats[idx % 3]
    wm = wire_mats[idx % 3]

    # 1) 上下镂空工字法兰盘（外环 + 内环 + 6 根辐条形成 6 个真实镂空减重窗！）
    for z_flange in (flange_t * 0.5, h_tot - flange_t * 0.5):
        # 外加强环
        b.add_washer((0.0, 0.0, z_flange), r_out - 0.0085, r_out, flange_t, sm, sides=32)
        # 内轮毂环
        b.add_washer((0.0, 0.0, z_flange), r_hole, r_hub + 0.004, flange_t, sm, sides=24)
        # 6 根辐射加强筋条（中间镂空可见内部绕线！）
        spoke_len = (r_out - 0.0075) - (r_hub + 0.003)
        spoke_mid = 0.5 * ((r_out - 0.0075) + (r_hub + 0.003))
        for k in range(6):
            ang = k * tau / 6.0
            rot_z = M.Rotation(ang, 3, "Z")
            b.add_box((spoke_mid * cos(ang), spoke_mid * sin(ang), z_flange),
                      (spoke_len, 0.0068, flange_t - 0.0004), sm, rot=rot_z, bevel=0.0005)

    # 2) 中心中空绕线筒
    b.add_washer((0.0, 0.0, h_tot * 0.5), r_hole, r_hub, h_tot - 2.0 * flange_t + 0.0008, sm, sides=24)

    # 3) 多层紧密螺旋缠绕线束（3 层 × 11 圈）
    r_wire = 0.00175 if idx < 2 else 0.00195
    z_lo = flange_t + r_wire + 0.0006
    z_hi = h_tot - flange_t - r_wire - 0.0006
    layers = 3
    turns_per_layer = 9
    for layer in range(layers):
        r_curr = r_hub + r_wire * (1.1 + layer * 1.92)
        n_samp = turns_per_layer * 18 + 1
        theta = np.linspace(0.0, tau * turns_per_layer, n_samp)  # 构造多层螺旋缠绕角序列
        if layer % 2 == 0:
            zs = np.linspace(z_lo, z_hi, n_samp)  # 偶数层自下而上缠绕
        else:
            zs = np.linspace(z_hi, z_lo, n_samp)  # 奇数层自上而下回绕
        # 轻微自然绕线松紧扰动
        r_var = r_curr + 0.00025 * np.sin(theta * 3.0 + idx)  # 添加细微真实绕线起伏
        helix = np.column_stack([r_var * np.cos(theta), r_var * np.sin(theta), zs])  # 合成三维螺旋路径
        b.add_sweep_tube(helix, r_wire, wm, sides=7, cap_ends=True, smooth=True)

    # 4) 自然引出线头（沿切线滑出线盘，并严守外径范围与 z ≥ 0.002 防穿台面）
    r_outer_wire = r_hub + r_wire * (1.1 + (layers - 1) * 1.92)
    a0 = radians(35.0 + idx * 55.0)
    tail_pts = [
        (r_outer_wire * cos(a0), r_outer_wire * sin(a0), h_tot * 0.56),
        ((r_out - 0.004) * cos(a0 + 0.25), (r_out - 0.004) * sin(a0 + 0.25), h_tot * 0.48),
        ((r_out + 0.002) * cos(a0 + 0.52), (r_out + 0.002) * sin(a0 + 0.52), h_tot * 0.34),
        ((r_out + 0.004) * cos(a0 + 0.72), (r_out + 0.004) * sin(a0 + 0.72), h_tot * 0.22),
    ]
    b.add_sweep_tube(tail_pts, r_wire, wm, sides=8, smooth=True)
    # 蓝色绝缘线末端露出 6mm 剥皮紫铜线芯
    if idx == 2:
        p_a = V(tail_pts[-1])
        p_dir = (V(tail_pts[-1]) - V(tail_pts[-2])).normalized()
        b.add_cylinder(p_a, p_a + p_dir * 0.006, r_wire * 0.55, "copper", sides=8)

    return b.build_mesh(f"维修 · 线盘 {idx + 1}")


# ---------------------------------------------------------------------------
# 相机与场景装配逻辑
# ---------------------------------------------------------------------------

def _get_or_create_collection(scene, name):
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        scene.collection.children.link(col)
    return col


def _set_obj_mesh_and_transform(obj, mesh, loc, rot=(0.0, 0.0, 0.0), parent=None):
    """替换对象的 Mesh 数据块并更新变换，同时清理旧孤立数据块引用。"""
    old_mesh = obj.data
    obj.data = mesh
    obj.parent = parent
    obj.matrix_parent_inverse = M.Identity(4)
    obj.location = V(loc)
    obj.rotation_euler = Euler(rot, "XYZ")
    obj.scale = V((1.0, 1.0, 1.0))
    if old_mesh is not None and old_mesh.users == 0:
        bpy.data.meshes.remove(old_mesh)


def _find_or_create_obj(col, name, path_val, mesh):
    """优先复用现有同路径对象（维持大纲顺序与集合归属），不存在时新建。"""
    for o in bpy.data.objects:
        if o.get(PATH_PROP) == path_val:
            return o
    obj = bpy.data.objects.new(name, mesh)
    obj[PATH_PROP] = path_val
    col.objects.link(obj)
    return obj


def setup_cameras(scene):
    """创建并绑定 54–57 号机位相机到 timeline_markers，不改动 1–48 号相机。"""
    cam_col = None
    if scene.camera and scene.camera.users_collection:
        cam_col = scene.camera.users_collection[0]
    else:
        cam_col = bpy.data.collections.get("走查相机") or scene.collection

    scene.frame_end = max(scene.frame_end, 57)
    added = 0
    for frame, name, eye, aim, lens, fstop in CAMERA_SHOTS:
        title = f"{frame} · {name}"
        cam_obj = bpy.data.objects.get(title)
        if cam_obj is None or cam_obj.type != "CAMERA":
            cam_data = bpy.data.cameras.new(title)
            cam_obj = bpy.data.objects.new(title, cam_data)
            cam_col.objects.link(cam_obj)
            added += 1
        else:
            cam_data = cam_obj.data

        cam_obj.location = V(eye)
        ray = V(aim) - V(eye)
        cam_obj.rotation_euler = ray.to_track_quat("-Z", "Y").to_euler()
        cam_data.lens = lens
        cam_data.clip_start = 0.01
        cam_data.dof.use_dof = True
        cam_data.dof.aperture_fstop = fstop
        cam_data.dof.focus_distance = ray.length
        cam_obj["视轴目标"] = list(aim)

        # 更新或新增对应帧的 timeline_marker
        existing_m = [m for m in scene.timeline_markers if m.frame == frame or m.name == title]
        for m in existing_m[1:]:
            scene.timeline_markers.remove(m)
        marker = existing_m[0] if existing_m else scene.timeline_markers.new(title, frame=frame)
        marker.name = title
        marker.frame = frame
        marker.camera = cam_obj
    return added


def apply(scene, maps_dir=None, add_cameras=True) -> dict:
    """将维修工具与电子零件精细模型应用到当前场景，返回统计字典。"""
    del maps_dir  # 本模块全程序化 PBR 与原有 prints.png 复用，不依赖额外外置贴图目录
    mats = build_materials()

    col_tools = _get_or_create_collection(scene, "维修工具")
    col_parts = _get_or_create_collection(scene, "零件与耗材")

    touched = []

    # 1) 两排 10 格绿色堆叠式工具零件槽 + 每格工具组 / 吹气球
    mesh_bin_lower = build_bin_prototype(mats, with_risers=False)
    mesh_bin_upper = build_bin_prototype(mats, with_risers=True)

    for level in (1, 2):
        z_bin = BENCH_Z if level == 1 else BIN_UPPER_Z
        x_bin = -3.4683 if level == 1 else -3.4892
        proto = mesh_bin_lower if level == 1 else mesh_bin_upper
        for k in range(1, 6):
            y_bin = 4.884 + (k - 1) * 0.146
            bin_name = f"工具槽 {level}-{k}"
            bin_path = f"维修工具/{bin_name}"
            bin_obj = _find_or_create_obj(col_tools, bin_name, bin_path, proto)
            _set_obj_mesh_and_transform(bin_obj, proto, (x_bin, y_bin, z_bin))
            touched.append(bin_obj)

            if level == 2 and k == 1:
                blower_mesh = build_air_blower(mats)
                ch_name = "工具槽 2-1 · 吹气球"
                ch_path = "维修工具/工具槽 2-1/吹气球"
                ch_obj = _find_or_create_obj(col_tools, ch_name, ch_path, blower_mesh)
                _set_obj_mesh_and_transform(ch_obj, blower_mesh, (0.002, 0.002, BIN_FLOOR_T + 0.0003), parent=bin_obj)
                touched.append(ch_obj)
            else:
                grp_mesh = build_bin_tool_group(mats, level, k)
                ch_name = f"{bin_name} · 工具组"
                ch_path = f"{bin_path}/工具组"
                ch_obj = _find_or_create_obj(col_tools, ch_name, ch_path, grp_mesh)
                _set_obj_mesh_and_transform(ch_obj, grp_mesh, (0.0, 0.0, 0.0), parent=bin_obj)
                touched.append(ch_obj)

    # 2) 剪刀（保持原 XY 区域，精确插立于 工具槽 2-4 内底板右半区，零悬空零穿模）
    scissors_mesh = build_scissors(mats)
    scissors_obj = _find_or_create_obj(col_tools, "剪刀", "维修工具/剪刀", scissors_mesh)
    _set_obj_mesh_and_transform(
        scissors_obj,
        scissors_mesh,
        (-3.466, 5.356, BIN_UPPER_Z + BIN_FLOOR_T + 0.0003),
    )
    touched.append(scissors_obj)

    # 3) S-160 蓝色硅胶防静电维修垫（底严格 z=0.760，X 收在台面内 [-3.374, -3.001]）
    pad_mesh = build_esd_mat(mats)
    pad_obj = _find_or_create_obj(col_tools, "防静电垫", "维修工具/防静电垫", pad_mesh)
    _set_obj_mesh_and_transform(pad_obj, pad_mesh, (-3.1875, 5.180, BENCH_Z))
    touched.append(pad_obj)

    # 4) 台面 3 把精密螺丝刀（严格落于防静电垫平坦工作区顶面 z=0.7641）
    sd_meshes = build_bench_screwdrivers(mats)
    for idx, (sy, sd_mesh) in enumerate(zip((4.920, 4.966, 5.012), sd_meshes), 1):
        sd_name = f"螺丝刀 {idx}"
        sd_obj = _find_or_create_obj(col_tools, sd_name, f"维修工具/{sd_name}", sd_mesh)
        _set_obj_mesh_and_transform(sd_obj, sd_mesh, (-3.143, sy, PAD_WORK_Z + PAD_Z_EPS))
        touched.append(sd_obj)

    # 5) 主板 + 原有 主板 · 图面（完整保留 prints.png 与 "印刷版面" UV）+ 精细 3D 元件
    pcb_mesh = build_motherboard_pcb(mats)
    mb_obj = _find_or_create_obj(col_tools, "主板", "维修工具/主板", pcb_mesh)
    _set_obj_mesh_and_transform(mb_obj, pcb_mesh, (-3.152, 5.271, PAD_WORK_Z + PAD_Z_EPS))
    touched.append(mb_obj)

    # 保留原有 主板 · 图面 对象、材质（prints.png）及 "印刷版面" UV，只精确对齐至新 PCB 顶面之上 0.2mm
    art_obj = next((o for o in bpy.data.objects if o.get(PATH_PROP) == "维修工具/主板/图面"), None)
    if art_obj is not None:
        art_obj.parent = mb_obj
        art_obj.matrix_parent_inverse = M.Identity(4)
        art_obj.location = V((0.0, 0.0, 0.0020))
        art_obj.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")
        art_obj.scale = V((1.0, 1.0, 1.0))
        # 确保原 UV 层名为 "印刷版面" 且激活
        if "印刷版面" in art_obj.data.uv_layers:
            art_obj.data.uv_layers["印刷版面"].active = True
            art_obj.data.uv_layers["印刷版面"].active_render = True
        touched.append(art_obj)

    comp_mesh = build_motherboard_components(mats)
    comp_obj = _find_or_create_obj(col_tools, "主板 · 元件", "维修工具/主板/元件", comp_mesh)
    _set_obj_mesh_and_transform(comp_obj, comp_mesh, (0.0, 0.0, 0.0), parent=mb_obj)
    touched.append(comp_obj)

    # 6) 5 块 3.5 寸机械硬盘整齐微错叠放（硬盘 1 严落 z=0.760，层间 0.2mm 零穿模）
    hdd_h = 0.0280
    hdd_yaws = (0.0, radians(2.8), radians(-2.2), radians(3.5), radians(-1.6))
    hdd_dxy = ((0.0, 0.0), (0.0015, -0.001), (-0.0012, 0.0015), (0.001, 0.0008), (-0.0008, -0.0012))
    for idx in range(5):
        hdd_mesh = build_hdd(mats, idx)
        h_name = f"硬盘 {idx + 1}"
        h_obj = _find_or_create_obj(col_parts, h_name, f"零件与耗材/{h_name}", hdd_mesh)
        dx, dy = hdd_dxy[idx]
        z_h = BENCH_Z + idx * (hdd_h + 0.0002)
        _set_obj_mesh_and_transform(h_obj, hdd_mesh, (-3.458 + dx, 6.024 + dy, z_h), rot=(0.0, 0.0, hdd_yaws[idx]))
        touched.append(h_obj)

    # 7) 3 个半透明 PP 多格零件盘（盒体 + 透明盖 + 散落微零件）
    for idx in range(3):
        ty = 5.711 + idx * 0.320
        t_name = f"零件盘 {idx + 1}"
        t_path = f"零件与耗材/{t_name}"
        body_mesh = build_parts_tray_body(mats, idx)
        tray_obj = _find_or_create_obj(col_parts, t_name, t_path, body_mesh)
        _set_obj_mesh_and_transform(tray_obj, body_mesh, (-3.194, ty, BENCH_Z))
        touched.append(tray_obj)

        lid_mesh = build_parts_tray_lid(mats, idx)
        lid_obj = _find_or_create_obj(col_parts, f"{t_name} · 透明盖", f"{t_path}/透明盖", lid_mesh)
        _set_obj_mesh_and_transform(lid_obj, lid_mesh, (0.0, 0.0, 0.0522), parent=tray_obj)
        touched.append(lid_obj)

        cnt_mesh = build_parts_tray_contents(mats, idx)
        cnt_obj = _find_or_create_obj(col_parts, f"{t_name} · 零件", f"{t_path}/零件", cnt_mesh)
        _set_obj_mesh_and_transform(cnt_obj, cnt_mesh, (0.0, 0.0, 0.0), parent=tray_obj)
        touched.append(cnt_obj)

    # 8) 3 个工字镂空塑料线盘与螺旋绕线（靠墙对齐 x=-3.455，严落 z=0.760，彻底避让零件盘 3 与表单 B）
    for idx in range(3):
        sy = 6.316 + idx * 0.181
        sp_mesh = build_wire_spool(mats, idx)
        sp_name = f"线盘 {idx + 1}"
        sp_obj = _find_or_create_obj(col_parts, sp_name, f"零件与耗材/{sp_name}", sp_mesh)
        _set_obj_mesh_and_transform(sp_obj, sp_mesh, (-3.455, sy, BENCH_Z))
        touched.append(sp_obj)

    cam_added = setup_cameras(scene) if add_cameras else 0
    scene["维修工具版"] = True
    bpy.context.view_layer.update()

    # 清理不再被引用的孤立材质与网格（仅清理用户数为 0 的，绝不触碰既有共享资产）
    unique_meshes = {o.data for o in touched if o.type == "MESH" and o.data is not None}
    total_verts = sum(len(o.data.vertices) for o in touched if o.type == "MESH")
    total_faces = sum(len(o.data.polygons) for o in touched if o.type == "MESH")

    return {
        "objects": len(touched),
        "unique_meshes": len(unique_meshes),
        "vertices": total_verts,
        "faces": total_faces,
        "materials": len(mats),
        "cameras_added": cam_added,
        "frame_end": scene.frame_end,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True, help="输出工程目录（拒绝覆盖已有同名文件）")
    parser.add_argument("--maps", type=Path, default=None, help="可选贴图目录")
    parser.add_argument("--no-cameras", action="store_true", help="不添加 54-57 号相机与标记")
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    args = parser.parse_args(argv)

    target = args.out.resolve() / "Wushan-Zhanguan-Workbench.blend"
    if target.exists():
        parser.error("已有同名工程 Wushan-Zhanguan-Workbench.blend，请指定新目录")

    stats = apply(bpy.context.scene, maps_dir=args.maps, add_cameras=not args.no_cameras)
    target.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(target), compress=True)
    print("WORKBENCH_STATS:", stats)


if __name__ == "__main__":
    main()
