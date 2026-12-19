# SPDX-License-Identifier: GPL-3.0-only
"""启林 37 · M4 水杯、文具、纸张与桌面杂物精细化建模模块。"""

import argparse
from math import atan2, cos, pi, radians, sin, sqrt
from pathlib import Path
import sys

import bpy
from mathutils import Euler, Matrix, Vector as V
import numpy as np

PATH_KEY = "部件路径"
UV_PRINT = "印刷版面"
MAT_PREFIX = "杂物 · "

# 台面高程锁（单位：米；额外叠加 0.12mm 防 Cycles 共面 Z-fighting 与 BVH 贴面误报，接地误差 0.12mm 远小于 0.5mm）
Z_EPS = 0.00012
Z_ISLAND = 0.750 + Z_EPS
Z_RECEPTION = 0.750 + Z_EPS
Z_BENCH = 0.760 + Z_EPS
Z_TABLE_TOP = 0.430 + Z_EPS
Z_TABLE_SHELF = 0.170 + Z_EPS
Z_FLOOR = 0.000 + Z_EPS

# 独占替换路径清单（仅限这 30 个根/子对象，严禁越界触碰任何其他对象）
EXCLUSIVE_PATHS = {
    "桌面用品/马克杯",
    "桌面用品/透明水瓶 01",
    "桌面用品/透明水瓶 02",
    "桌面用品/长桌纸巾盒",
    "桌面用品/便笺本",
    "桌面用品/登记本 01",
    "桌面用品/登记本 01/图面",
    "桌面用品/登记本 02",
    "桌面用品/登记本 02/图面",
    "桌面用品/蓝色维修垫",
    "接待台/笔筒",
    "接待台/笔筒/彩笔",
    "接待台/登记本",
    "接待台/登记本/登记单",
    "接待台/登记本/登记单/图面",
    "接待台/文件箱",
    "接待台/文件箱/纸张",
    "接待台/接待立牌",
    "接待台/接待立牌/图面",
    "接待台/垃圾桶",
    "沙发区/茶几纸巾盒",
    "沙发区/茶几记录本",
    "沙发区/茶几礼盒",
    "维修用品/耗材瓶 01",
    "维修用品/耗材瓶 02",
    "维修用品/耗材瓶 03",
    "维修用品/维修表单 A",
    "维修用品/维修表单 A/图面",
    "维修用品/维修表单 B",
    "维修用品/维修表单 B/图面",
    "维修用品/白色收纳盒",
    "维修用品/收纳盒 01",
    "维修用品/收纳盒 01/图面",
    "维修用品/收纳盒 02",
    "维修用品/收纳盒 02/图面",
    "维修用品/收纳盒 03",
    "维修用品/收纳盒 03/图面",
    "维修用品/收纳盒 04",
    "维修用品/收纳盒 04/图面",
    "维修用品/台面背板",
}

# 保留的 62–65 号走查相机配置
CAMERAS = [
    (62, "接待台立牌笔筒与登记本", (-1.26, 3.06, 1.06), (-0.66, 3.16, 0.82), 44.0, 11.0),
    (63, "工作岛透明水瓶与便笺纸叠", (-1.58, 5.44, 1.02), (-1.99, 5.91, 0.84), 40.0, 11.0),
    (64, "维修台表单散页与耗材瓶", (-2.68, 4.22, 1.08), (-3.26, 4.30, 0.84), 44.0, 11.0),
    (65, "茶几纸巾盒记录本与礼盒", (-1.72, 3.86, 0.84), (-2.00, 3.24, 0.44), 42.0, 11.0),
]


# =============================================================================
# 一、材质工厂（全部以 "杂物 · " 为前缀，仅只读调用既有 "启林 37 · *" 节点组）
# =============================================================================


class MaterialBank:
    """集中缓存本次新建的 `杂物 · *` 材质，避免重复与空槽。"""

    def __init__(self):
        self._cache = {}
        self.created = []

    def _new_mat(self, short_name):
        full = MAT_PREFIX + short_name
        if full in self._cache:
            return self._cache[full]
        old = bpy.data.materials.get(full)
        if old is not None and old.users == 0:
            bpy.data.materials.remove(old)
        mat = bpy.data.materials.new(full)
        if mat.node_tree is None:
            mat.use_nodes = True
        self._cache[full] = mat
        self.created.append(full)
        return mat

    def surface(self, short_name, group_suffix, color, roughness, bump_mm,
                metallic=0.0, coat=0.0, coat_rough=0.18, ior=1.45):
        """基于只读共享节点组 `启林 37 · <group_suffix>` 创建标准物理材质。"""
        full = MAT_PREFIX + short_name
        if full in self._cache:
            return self._cache[full]
        mat = self._new_mat(short_name)
        mat.diffuse_color = (*color, 1.0)
        tree = mat.node_tree
        tree.nodes.clear()
        out = tree.nodes.new("ShaderNodeOutputMaterial")
        out.location = (520, 0)
        bsdf = tree.nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.location = (200, 0)
        bsdf.inputs["Metallic"].default_value = metallic
        bsdf.inputs["IOR"].default_value = ior
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = coat
            bsdf.inputs["Coat Roughness"].default_value = coat_rough
        tree.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

        ng = bpy.data.node_groups.get("启林 37 · " + group_suffix)
        if ng is not None:
            tc = tree.nodes.new("ShaderNodeTexCoord")
            tc.location = (-460, -80)
            grp = tree.nodes.new("ShaderNodeGroup")
            grp.node_tree = ng
            grp.location = (-160, 0)
            grp.inputs["基色"].default_value = (*color, 1.0)
            grp.inputs["粗糙度"].default_value = roughness
            grp.inputs["起伏 mm"].default_value = bump_mm
            tree.links.new(tc.outputs["Object"], grp.inputs["坐标 m"])
            tree.links.new(grp.outputs["漫反射与反射色"], bsdf.inputs["Base Color"])
            tree.links.new(grp.outputs["粗糙度"], bsdf.inputs["Roughness"])
            tree.links.new(grp.outputs["法线"], bsdf.inputs["Normal"])
        else:
            bsdf.inputs["Base Color"].default_value = (*color, 1.0)
            bsdf.inputs["Roughness"].default_value = roughness
        return mat

    def transparent_shadow(self, short_name, color, ior, roughness,
                           shadow_tint=(0.985, 0.992, 0.996), coat=0.15):
        """Cycles 阴影穿透透明物理着色器（Is Shadow Ray 切换至纯白透明，避免阴影发黑）。"""
        full = MAT_PREFIX + short_name
        if full in self._cache:
            return self._cache[full]
        mat = self._new_mat(short_name)
        mat.diffuse_color = (*color, 0.35)
        tree = mat.node_tree
        tree.nodes.clear()

        out = tree.nodes.new("ShaderNodeOutputMaterial")
        out.location = (640, 0)
        mix = tree.nodes.new("ShaderNodeMixShader")
        mix.location = (420, 0)

        lp = tree.nodes.new("ShaderNodeLightPath")
        lp.location = (120, 260)

        bsdf = tree.nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.location = (80, 20)
        bsdf.inputs["Base Color"].default_value = (*color, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["IOR"].default_value = ior
        if "Transmission Weight" in bsdf.inputs:
            bsdf.inputs["Transmission Weight"].default_value = 1.0
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = coat
            bsdf.inputs["Coat Roughness"].default_value = max(0.015, roughness * 0.6)

        transp = tree.nodes.new("ShaderNodeBsdfTransparent")
        transp.location = (120, -240)
        transp.inputs["Color"].default_value = (*shadow_tint, 1.0)

        tree.links.new(lp.outputs["Is Shadow Ray"], mix.inputs["Fac"])
        tree.links.new(bsdf.outputs["BSDF"], mix.inputs[1])
        tree.links.new(transp.outputs["BSDF"], mix.inputs[2])
        tree.links.new(mix.outputs["Shader"], out.inputs["Surface"])
        return mat

    def printed(self, short_name, group_suffix, roughness, bump_mm, prints_img):
        """保留 `prints.png` 与 `印刷版面` UV 的印刷纸/彩印材质。"""
        full = MAT_PREFIX + short_name
        if full in self._cache:
            return self._cache[full]
        mat = self._new_mat(short_name)
        mat.diffuse_color = (0.85, 0.84, 0.80, 1.0)
        tree = mat.node_tree
        tree.nodes.clear()

        out = tree.nodes.new("ShaderNodeOutputMaterial")
        out.location = (560, 0)
        bsdf = tree.nodes.new("ShaderNodeBsdfPrincipled")
        bsdf.location = (240, 0)
        tree.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

        uv = tree.nodes.new("ShaderNodeUVMap")
        uv.uv_map = UV_PRINT
        uv.location = (-740, 140)

        tex = tree.nodes.new("ShaderNodeTexImage")
        tex.image = prints_img
        tex.location = (-480, 160)
        tree.links.new(uv.outputs["UV"], tex.inputs["Vector"])

        ng = bpy.data.node_groups.get("启林 37 · " + group_suffix)
        if ng is not None:
            tc = tree.nodes.new("ShaderNodeTexCoord")
            tc.location = (-480, -140)
            grp = tree.nodes.new("ShaderNodeGroup")
            grp.node_tree = ng
            grp.location = (-120, 0)
            grp.inputs["粗糙度"].default_value = roughness
            grp.inputs["起伏 mm"].default_value = bump_mm
            tree.links.new(tex.outputs["Color"], grp.inputs["基色"])
            tree.links.new(tc.outputs["Object"], grp.inputs["坐标 m"])
            tree.links.new(grp.outputs["漫反射与反射色"], bsdf.inputs["Base Color"])
            tree.links.new(grp.outputs["粗糙度"], bsdf.inputs["Roughness"])
            tree.links.new(grp.outputs["法线"], bsdf.inputs["Normal"])
        else:
            tree.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
            bsdf.inputs["Roughness"].default_value = roughness
        return mat


def init_materials(bank, prints_img):
    """一次性初始化所有桌面杂物所需的 `杂物 · *` 材质字典。"""
    m = {}
    # 金属与五金
    m["ss"] = bank.surface("拉丝不锈钢", "拉丝金属", (0.64, 0.65, 0.66), 0.24, 0.010, metallic=0.95)
    m["chrome"] = bank.surface("抛光铬金属", "抛光金属", (0.78, 0.79, 0.80), 0.14, 0.005, metallic=0.98)
    m["alu"] = bank.surface("阳极银铝框", "拉丝金属", (0.72, 0.74, 0.75), 0.26, 0.012, metallic=0.92)
    m["coil"] = bank.surface("装订黑钢圈", "喷粉钢", (0.045, 0.048, 0.055), 0.34, 0.020, metallic=0.85)
    # 烤漆与杯瓶塑料
    m["mug_teal"] = bank.surface("松石绿哑光烤漆", "烤漆", (0.022, 0.155, 0.140), 0.36, 0.016, coat=0.18)
    m["rubber_blk"] = bank.surface("防滑黑硅胶", "橡胶", (0.020, 0.021, 0.024), 0.72, 0.040)
    m["pp_blk"] = bank.surface("炭黑磨砂杯盖", "磨砂壳", (0.024, 0.025, 0.028), 0.42, 0.022)
    m["cap_green"] = bank.surface("草绿水瓶盖", "磨砂壳", (0.175, 0.365, 0.145), 0.36, 0.018)
    m["cap_white"] = bank.surface("乳白水瓶盖", "磨砂壳", (0.86, 0.86, 0.82), 0.34, 0.016)
    # 阴影穿透透明材质
    m["pet"] = bank.transparent_shadow("透明PET瓶身", (0.965, 0.992, 0.986), ior=1.49, roughness=0.032)
    m["water"] = bank.transparent_shadow("透明清水", (0.970, 0.994, 1.000), ior=1.333, roughness=0.012,
                                         shadow_tint=(0.98, 0.995, 1.0), coat=0.05)
    m["acrylic"] = bank.transparent_shadow("透明亚克力立牌", (0.985, 0.992, 0.998), ior=1.49, roughness=0.022)
    # 耗材瓶
    m["chem_red"] = bank.surface("红色耗材瓶身", "烤漆", (0.38, 0.018, 0.022), 0.30, 0.015, coat=0.25)
    m["chem_yellow"] = bank.surface("亮黄清洁瓶身", "烤漆", (0.86, 0.56, 0.04), 0.32, 0.016, coat=0.20)
    m["chem_green"] = bank.surface("翠绿喷雾瓶身", "烤漆", (0.055, 0.34, 0.095), 0.28, 0.014, coat=0.25)
    m["label_matte"] = bank.surface("无字哑光环标", "纸张", (0.88, 0.87, 0.82), 0.62, 0.022)
    m["label_blue"] = bank.surface("浅蓝无字环标", "彩印", (0.14, 0.34, 0.58), 0.48, 0.015)
    m["nozzle_white"] = bank.surface("白色喷嘴旋盖", "磨砂壳", (0.90, 0.89, 0.86), 0.38, 0.018)
    # 纸张与本册
    m["paper_a"] = bank.surface("暖白表单纸", "纸张", (0.81, 0.79, 0.73), 0.74, 0.036)
    m["paper_b"] = bank.surface("本白打印纸", "纸张", (0.86, 0.85, 0.82), 0.70, 0.032)
    m["paper_c"] = bank.surface("米白便笺纸", "纸张", (0.84, 0.81, 0.71), 0.76, 0.038)
    m["tissue_paper"] = bank.surface("柔白抽纸", "纸张", (0.92, 0.91, 0.89), 0.82, 0.048)
    m["cover_navy"] = bank.surface("深蓝硬壳封面", "磨砂壳", (0.020, 0.046, 0.095), 0.52, 0.028)
    m["cover_sage"] = bank.surface("灰绿便笺背卡", "纸张", (0.24, 0.34, 0.26), 0.68, 0.030)
    m["cover_board"] = bank.surface("炭灰夹板底托", "磨砂壳", (0.075, 0.082, 0.092), 0.50, 0.024)
    m["card_blue"] = bank.surface("立牌深蓝卡纸", "彩印", (0.008, 0.125, 0.42), 0.46, 0.016)
    # 印刷图面
    m["print_paper"] = bank.printed("印刷表单纸面", "纸张", 0.72, 0.036, prints_img)
    m["print_gloss"] = bank.printed("印刷彩印面", "彩印", 0.46, 0.015, prints_img)
    # 纸巾包装、垫、收纳盒、白板、礼盒、垃圾桶
    m["tissue_peri"] = bank.surface("淡紫蓝抽纸包", "磨砂壳", (0.20, 0.31, 0.48), 0.34, 0.020, coat=0.22)
    m["tissue_navy"] = bank.surface("深蓝抽纸封边", "磨砂壳", (0.018, 0.045, 0.15), 0.36, 0.018, coat=0.18)
    m["tissue_shell"] = bank.surface("雾蓝茶几抽纸包", "磨砂壳", (0.28, 0.40, 0.50), 0.36, 0.020, coat=0.20)
    m["mat_blue"] = bank.surface("防静电蓝胶垫", "硅胶", (0.014, 0.235, 0.69), 0.56, 0.026)
    m["pen_holder"] = bank.surface("磨砂深灰笔筒", "喷粉钢", (0.14, 0.145, 0.155), 0.44, 0.026, metallic=0.65)
    m["bin_white"] = bank.surface("乳白磨砂收纳盒", "磨砂壳", (0.89, 0.87, 0.80), 0.40, 0.022)
    m["bin_lid"] = bank.surface("暖白盒盖卡扣", "磨砂壳", (0.84, 0.82, 0.74), 0.42, 0.020)
    m["bin_blue"] = bank.surface("蓝灰零件盒体", "磨砂壳", (0.19, 0.31, 0.47), 0.42, 0.022)
    m["bin_blue_lid"] = bank.surface("浅蓝零件盒盖", "磨砂壳", (0.27, 0.39, 0.49), 0.38, 0.020)
    m["filebox_blue"] = bank.surface("蓝白文件箱盖", "彩印", (0.028, 0.135, 0.38), 0.44, 0.020)
    m["filebox_white"] = bank.surface("乳白文件箱体", "纸张", (0.82, 0.81, 0.78), 0.58, 0.028)
    m["gift_kraft"] = bank.surface("暖木牛皮礼盒", "纸张", (0.50, 0.27, 0.125), 0.64, 0.034)
    m["gift_ribbon"] = bank.surface("米白绸面丝带", "绸面", (0.90, 0.86, 0.74), 0.38, 0.016)
    m["trash_blk"] = bank.surface("磨砂黑垃圾桶", "磨砂壳", (0.014, 0.016, 0.020), 0.48, 0.028)
    m["wb_face"] = bank.surface("烤漆小白板面", "烤漆", (0.92, 0.91, 0.88), 0.16, 0.006, coat=0.45, coat_rough=0.08)
    m["wb_corner"] = bank.surface("浅灰白板护角", "磨砂壳", (0.52, 0.54, 0.56), 0.46, 0.022)
    # 笔杆彩色系
    m["pen_black"] = bank.surface("黑色中性笔杆", "磨砂壳", (0.020, 0.022, 0.026), 0.34, 0.015)
    m["pen_blue"] = bank.surface("宝蓝圆珠笔杆", "烤漆", (0.015, 0.11, 0.36), 0.28, 0.012, coat=0.25)
    m["pen_red"] = bank.surface("朱红签字笔杆", "烤漆", (0.44, 0.045, 0.032), 0.28, 0.012, coat=0.25)
    m["pen_amber"] = bank.surface("琥珀荧光笔杆", "烤漆", (0.82, 0.36, 0.035), 0.30, 0.014, coat=0.20)
    m["pen_teal"] = bank.surface("青绿记号笔杆", "烤漆", (0.022, 0.24, 0.20), 0.30, 0.014, coat=0.20)
    m["pen_white"] = bank.surface("象牙白笔杆", "烤漆", (0.88, 0.87, 0.83), 0.26, 0.012, coat=0.25)
    return m


# =============================================================================
# 二、基础参数化网格构建器（统一使用 NumPy，确保零坏面、零零面积面、正确外法向）
# =============================================================================


class MeshBuilder:
    """多材质网格拼接器，支持精确 UV 层写入与法向/平滑组控制。"""

    def __init__(self, uv_name=None):
        self.verts = []
        self.faces = []
        self.mat_ids = []
        self.smooths = []
        self.mats = []
        self._mat_map = {}
        self.uv_name = uv_name
        self.uv_coords = []  # 与 faces 对齐的每面角点 UV 列表

    def mat_index(self, mat):
        key = mat.name
        if key not in self._mat_map:
            self._mat_map[key] = len(self.mats)
            self.mats.append(mat)
        return self._mat_map[key]

    def add_mesh(self, verts_arr, faces, mat, smooth=True, uvs=None):
        """追加一组顶点（N×3 float）与面片列表。"""
        base = len(self.verts)
        arr = np.asarray(verts_arr, dtype=np.float64)  # 将输入顶点转为双精度二维张量以便坐标拼接
        self.verts.extend(arr.tolist())
        mi = self.mat_index(mat)
        for fi, f in enumerate(faces):
            shifted = tuple(base + int(i) for i in f)
            self.faces.append(shifted)
            self.mat_ids.append(mi)
            self.smooths.append(smooth)
            if self.uv_name is not None:
                if uvs is not None:
                    self.uv_coords.extend(uvs[fi])
                else:
                    self.uv_coords.extend([(0.0, 0.0)] * len(f))

    def to_mesh(self, name):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.verts, [], self.faces)
        for mat in self.mats:
            mesh.materials.append(mat)
        if self.faces:
            mesh.polygons.foreach_set("material_index", self.mat_ids)
            mesh.polygons.foreach_set("use_smooth", self.smooths)
        if self.uv_name is not None and self.faces:
            layer = mesh.uv_layers.new(name=self.uv_name, do_init=False)
            flat_uv = np.asarray(self.uv_coords, dtype=np.float32).ravel()  # 展平UV坐标矩阵为一维浮点数组以批量写入Blender缓冲
            layer.uv.foreach_set("vector", flat_uv)
            mesh.uv_layers.active_index = 0
            mesh.uv_layers[0].active_render = True
        mesh.update()
        if mesh.validate(verbose=False):
            raise ValueError(f"网格校验失败: {name}")
        return mesh


def link_obj(col, name, mesh, path, loc=(0.0, 0.0, 0.0), rot=(0.0, 0.0, 0.0), parent=None):
    obj = bpy.data.objects.new(name, mesh)
    col.objects.link(obj)
    obj[PATH_KEY] = path
    if parent is not None:
        obj.parent = parent
    obj.location = V(loc)
    obj.rotation_euler = Euler(rot, "XYZ")
    return obj


def rounded_rect_ring(hx, hy, r, n_arc=5):
    """生成逆时针圆角矩形二维顶点环 (M, 2)，严格避开零长度边。"""
    r = min(r, hx * 0.92, hy * 0.92)
    if r < 1e-5:
        return np.array([[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]], dtype=np.float64)  # 无圆角时直接返回四角二维坐标矩阵
    centers = [
        (hx - r, -hy + r, -pi / 2.0, 0.0),
        (hx - r, hy - r, 0.0, pi / 2.0),
        (-hx + r, hy - r, pi / 2.0, pi),
        (-hx + r, -hy + r, pi, 1.5 * pi),
    ]
    pts = []
    for cx, cy, a0, a1 in centers:
        ang = np.linspace(a0, a1, n_arc + 1)  # 均匀采样单段四分之一圆角弧的角度序列
        seg = np.column_stack((cx + r * np.cos(ang), cy + r * np.sin(ang)))  # 由极坐标余弦正弦计算圆角弧二维坐标列向量
        pts.append(seg)
    ring = np.vstack(pts)  # 垂直堆叠四段圆角顶点形成完整闭合轮廓
    # 过滤极近重复点防止退化面
    diffs = np.linalg.norm(ring - np.roll(ring, 1, axis=0), axis=1)  # 计算相邻轮廓点欧氏距离向量以筛除重叠顶点
    return ring[diffs > 1e-6]


def loft_rings(rings, cap_bottom=True, cap_top=True):
    """沿 Z 方向逐圈放样闭合管壁并可选封底封顶，保证外法向朝外。"""
    k = len(rings)
    m = len(rings[0])
    stacked = np.vstack(rings)  # 将所有截面环堆叠为 (k*m, 3) 顶点坐标矩阵
    verts = stacked.tolist()
    faces = []
    for j in range(k - 1):
        row0 = j * m
        row1 = (j + 1) * m
        for i in range(m):
            ni = (i + 1) % m
            faces.append((row0 + i, row0 + ni, row1 + ni, row1 + i))
    if cap_bottom:
        c0 = np.mean(rings[0], axis=0)  # 求底环所有顶点的三维质心作为底面封口中心
        ci = len(verts)
        verts.append(c0.tolist())
        for i in range(m):
            ni = (i + 1) % m
            faces.append((ci, ni, i))
    if cap_top:
        c1 = np.mean(rings[-1], axis=0)  # 求顶环所有顶点的三维质心作为顶面封口中心
        ci = len(verts)
        verts.append(c1.tolist())
        top = (k - 1) * m
        for i in range(m):
            ni = (i + 1) % m
            faces.append((ci, top + i, top + ni))
    return np.asarray(verts, dtype=np.float64), faces  # 将放样后的顶点列表封装为双精度三维张量


def lathe_profile(profile_rz, segs=36, cap_bottom=True, cap_top=True, radial_mod=None, offset=(0.0, 0.0, 0.0)):
    """绕 Z 轴旋转放样，支持花瓣底/棱纹等角度调制函数 radial_mod(theta, z, r) -> (r', z')。"""
    theta = np.linspace(0.0, 2.0 * pi, segs, endpoint=False)  # 生成周向均匀角度向量 [0, 2pi)
    ct = np.cos(theta)  # 计算各周向采样点的余弦投影向量
    st = np.sin(theta)  # 计算各周向采样点的正弦投影向量
    ox, oy, oz = offset
    rings = []
    for r, z in profile_rz:
        if radial_mod is not None:
            rr, zz = radial_mod(theta, z, r)
        else:
            rr = np.full(segs, r, dtype=np.float64)  # 生成常数半径向量
            zz = np.full(segs, z, dtype=np.float64)  # 生成常数高度向量
        ring = np.column_stack((ox + rr * ct, oy + rr * st, oz + zz))  # 柱坐标转笛卡尔坐标构成单圈三维环
        rings.append(ring)
    return loft_rings(rings, cap_bottom=cap_bottom, cap_top=cap_top)


def rounded_box(hx, hy, z0, z1, r_xy=0.004, bevel_z=0.0015, n_arc=4, offset=(0.0, 0.0, 0.0), yaw=0.0):
    """生成带上下柔和倒角与四角圆角的实心圆角盒，支持局部平移与绕 Z 偏航。"""
    bz = min(bevel_z, (z1 - z0) * 0.28)
    inset = bz * 0.85
    levels = [
        (z0, max(1e-4, hx - inset), max(1e-4, hy - inset), max(0.0, r_xy - inset * 0.5)),
        (z0 + bz, hx, hy, r_xy),
        (z1 - bz, hx, hy, r_xy),
        (z1, max(1e-4, hx - inset), max(1e-4, hy - inset), max(0.0, r_xy - inset * 0.5)),
    ]
    base_ring = rounded_rect_ring(hx, hy, r_xy, n_arc=n_arc)
    m = len(base_ring)
    # 保持每一圈顶点数量完全一致
    rings = []
    c_yaw, s_yaw = cos(yaw), sin(yaw)
    ox, oy, oz = offset
    for z, lx, ly, lr in levels:
        ring_2d = rounded_rect_ring(lx, ly, lr, n_arc=n_arc)
        if len(ring_2d) != m:
            # 若倒角缩边导致点数变动，则按比例缩放基准轮廓保证拓扑对齐
            sx = lx / max(hx, 1e-6)
            sy = ly / max(hy, 1e-6)
            ring_2d = np.column_stack((base_ring[:, 0] * sx, base_ring[:, 1] * sy))  # 按比例缩放基准圆角环保持顶点数一致
        rx = ring_2d[:, 0] * c_yaw - ring_2d[:, 1] * s_yaw + ox
        ry = ring_2d[:, 0] * s_yaw + ring_2d[:, 1] * c_yaw + oy
        rz = np.full(m, z + oz, dtype=np.float64)  # 填充当前层固定高度向量
        rings.append(np.column_stack((rx, ry, rz)))  # 合并当前层旋转平移后的三维坐标矩阵
    return loft_rings(rings, cap_bottom=True, cap_top=True)


def hollow_rounded_box(hx_bot, hy_bot, hx_top, hy_top, z0, z1, wall, floor_t, r_xy=0.010, n_arc=4, lip_out=0.0025):
    """生成真实薄壁圆角收纳盒体（含外翻口沿、内底面与平滑圆角，单闭合流形壳）。"""
    # 从底部外缘 -> 上壁 -> 外翻口沿 -> 口顶 -> 内壁 -> 内底，闭环旋转放样
    base_unit = rounded_rect_ring(1.0, 1.0, 0.25, n_arc=n_arc)
    # 用各截面显式圆角矩形（固定 n_arc 且避免退化）
    r_eff = min(r_xy, hx_bot * 0.45, hy_bot * 0.45)
    ref_n = len(rounded_rect_ring(hx_bot, hy_bot, r_eff, n_arc=n_arc))

    def make_ring(lx, ly, lr, z):
        pts = rounded_rect_ring(lx, ly, min(lr, lx * 0.45, ly * 0.45), n_arc=n_arc)
        if len(pts) != ref_n:
            ang = np.linspace(0.0, 2.0 * pi, ref_n, endpoint=False)  # 兜底均匀角度采样以保证环点数严格一致
            pts = np.column_stack((lx * np.cos(ang), ly * np.sin(ang)))  # 椭圆参数方程回退截面
        return np.column_stack((pts[:, 0], pts[:, 1], np.full(len(pts), z, dtype=np.float64)))  # 拼接截面 XY 与标量高度 Z

    h = z1 - z0
    lip_h = min(0.008, h * 0.14)
    profile = [
        (hx_bot - 0.003, hy_bot - 0.003, r_eff * 0.85, z0),
        (hx_bot, hy_bot, r_eff, z0 + 0.003),
        (hx_top, hy_top, r_eff, z1 - lip_h),
        (hx_top + lip_out, hy_top + lip_out, r_eff + lip_out * 0.6, z1 - lip_h + 0.0018),
        (hx_top + lip_out, hy_top + lip_out, r_eff + lip_out * 0.6, z1 - 0.0015),
        (hx_top + lip_out * 0.4, hy_top + lip_out * 0.4, r_eff + lip_out * 0.2, z1),
        (hx_top - wall, hy_top - wall, max(0.002, r_eff - wall), z1),
        (hx_top - wall, hy_top - wall, max(0.002, r_eff - wall), z1 - 0.002),
        (hx_bot - wall, hy_bot - wall, max(0.002, r_eff - wall), z0 + floor_t + 0.002),
        (hx_bot - wall - 0.002, hy_bot - wall - 0.002, max(0.002, r_eff - wall), z0 + floor_t),
    ]
    rings = [make_ring(lx, ly, lr, z) for lx, ly, lr, z in profile]
    return loft_rings(rings, cap_bottom=True, cap_top=True)


def sweep_tube(points_3d, radius, segs=12, closed_ends=True):
    """沿三维折线/曲线中心点扫描圆形截面管（用于提手环、装订线圈、丝带等）。"""
    pts = np.asarray(points_3d, dtype=np.float64)  # 将三维路径点列转为双精度矩阵
    n = len(pts)
    tangents = np.zeros_like(pts)  # 预分配切向量数组
    tangents[0] = pts[1] - pts[0]
    tangents[-1] = pts[-1] - pts[-2]
    if n > 2:
        tangents[1:-1] = pts[2:] - pts[:-2]
    norms = np.linalg.norm(tangents, axis=1, keepdims=True)  # 计算各点切向量模长用于单位化
    tangents = tangents / np.maximum(norms, 1e-9)  # 对切向量做防零除归一化

    # 平行标架（Bishop frame）避免管子扭结
    ref = np.array([0.0, 0.0, 1.0]) if abs(tangents[0, 2]) < 0.85 else np.array([1.0, 0.0, 0.0])  # 选择与起始切向非共线的参考向量
    u_vec = np.cross(tangents[0], ref)  # 叉积构造初始法向基向量
    u_vec /= max(np.linalg.norm(u_vec), 1e-9)  # 归一化初始法向基向量
    v_vec = np.cross(tangents[0], u_vec)  # 叉积构造正交副法向基向量

    ang = np.linspace(0.0, 2.0 * pi, segs, endpoint=False)  # 采样圆管截面的周向角向量
    ca = np.cos(ang)[:, None]  # 列向量化余弦以广播到三维基向量
    sa = np.sin(ang)[:, None]  # 列向量化正弦以广播到三维基向量

    rings = []
    prev_t = tangents[0]
    for i in range(n):
        t = tangents[i]
        if i > 0:
            axis = np.cross(prev_t, t)  # 计算相邻切向间的旋转轴
            s = np.linalg.norm(axis)  # 计算旋转轴模长即夹角正弦
            c = float(np.dot(prev_t, t))  # 点积求相邻切向夹角余弦
            if s > 1e-7:
                axis = axis / s
                # 罗德里格斯旋转公式传递法向基向量
                u_cross = np.cross(axis, u_vec)  # 计算旋转轴与当前法向基向量的叉积项
                u_dot = float(np.dot(axis, u_vec))  # 计算旋转轴与当前法向基向量的点积投影
                u_vec = u_vec * c + u_cross * s + axis * u_dot * (1.0 - c)
            u_vec = u_vec - t * float(np.dot(u_vec, t))  # 施密特正交化消除数值漂移
            u_vec /= max(np.linalg.norm(u_vec), 1e-9)  # 重新归一化法向基向量
            v_vec = np.cross(t, u_vec)  # 叉积更新副法向基向量
            prev_t = t
        is_seq = isinstance(radius, (list, tuple, np.ndarray))  # 判断半径参数是随路径变化的数组还是标量
        rad = radius[i] if is_seq else radius
        ring = pts[i][None, :] + rad * (ca * u_vec[None, :] + sa * v_vec[None, :])  # 由局部正交标架展开单圈管壁顶点
        rings.append(ring)
    return loft_rings(rings, cap_bottom=closed_ends, cap_top=closed_ends)


def transform_verts(verts, rot_euler=(0.0, 0.0, 0.0), offset=(0.0, 0.0, 0.0)):
    """对 (N, 3) 顶点矩阵应用欧拉旋转与平移。"""
    mat = Matrix.Translation(V(offset)) @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
    rot_m = np.asarray(mat.to_3x3(), dtype=np.float64)  # 提取 3x3 旋转矩阵转为 NumPy 张量
    tr = np.asarray(mat.translation, dtype=np.float64)  # 提取三维平移向量
    return verts @ rot_m.T + tr[None, :]  # 右乘旋转矩阵转置并广播加上平移偏移


# =============================================================================
# 三、核心通用组件：微卷独立薄纸叠 & 真实圆珠笔/中性笔
# =============================================================================


def build_paper_sheet_geom(w, h, thickness, z_base, dx, dy, yaw, curl_amp, curl_phase,
                           nx=6, ny=8, uv_quad=None, flat_zone=None):
    """生成单张带自然微卷与真实薄边厚度的纸片（双面闭合薄壳，顶面支持双线性印刷 UV）。

    flat_zone: 可选 (u_min, u_max, v_min, v_max) 归一化压平区（如上方压有充电头时抑制翘曲）。
    """
    us = np.linspace(0.0, 1.0, nx + 1)  # 纸面宽向归一化网格参数 [0, 1]
    vs = np.linspace(0.0, 1.0, ny + 1)  # 纸面长向归一化网格参数 [0, 1]
    uu, vv = np.meshgrid(us, vs, indexing="ij")  # 构造 (nx+1, ny+1) 参数网格矩阵
    lx = (uu - 0.5) * w
    ly = (vv - 0.5) * h

    # 边缘微翘（中心贴平、四角与自由边呈自然低频拱翘，且只向上微翘避免下穿底面）
    edge_u = np.abs(uu - 0.5) * 2.0  # 计算宽向距中心归一化距离 [0, 1]
    edge_v = np.abs(vv - 0.5) * 2.0  # 计算长向距中心归一化距离 [0, 1]
    edge_w = np.clip((edge_u ** 2.2) * 0.55 + (edge_v ** 2.2) * 0.65, 0.0, 1.0)  # 幂函数平滑加权得到边缘翘曲权重
    wave = 0.55 + 0.45 * np.sin(uu * 3.8 + vv * 2.6 + curl_phase)  # 构造低频正弦非对称波纹调制
    dz = curl_amp * edge_w * wave

    if flat_zone is not None:
        u0, u1, v0, v1 = flat_zone
        # 在被压区域内将翘曲平滑衰减至 0
        in_u = np.clip((uu - u0) / max(u1 - u0, 1e-4), 0.0, 1.0)  # 计算压平区宽向相对坐标
        in_v = np.clip((vv - v0) / max(v1 - v0, 1e-4), 0.0, 1.0)  # 计算压平区长向相对坐标
        mask = np.where((uu >= u0 - 0.12) & (uu <= u1 + 0.12) & (vv >= v0 - 0.12) & (vv <= v1 + 0.12), 0.0, 1.0)  # 构造压平区软归零掩码
        dz = dz * mask * (0.0 * in_u + 0.0 * in_v + 1.0)

    c_y, s_y = cos(yaw), sin(yaw)
    wx = lx * c_y - ly * s_y + dx
    wy = lx * s_y + ly * c_y + dy
    wz_top = z_base + thickness + dz
    wz_bot = z_base + dz

    n_grid = (nx + 1) * (ny + 1)
    top_pts = np.column_stack((wx.ravel(), wy.ravel(), wz_top.ravel()))  # 展平顶面网格得到 (n_grid, 3) 顶点矩阵
    bot_pts = np.column_stack((wx.ravel(), wy.ravel(), wz_bot.ravel()))  # 展平底面网格得到 (n_grid, 3) 顶点矩阵
    verts = np.vstack((top_pts, bot_pts))  # 纵向合并顶底两层顶点形成薄纸实体

    faces = []
    uvs = [] if uv_quad is not None else None
    if uv_quad is not None:
        u_lo, u_hi, v_lo, v_hi = uv_quad

    def vid_t(i, j):
        return i * (ny + 1) + j

    def vid_b(i, j):
        return n_grid + i * (ny + 1) + j

    # 顶面（+Z 法向）
    for i in range(nx):
        for j in range(ny):
            f = (vid_t(i, j), vid_t(i + 1, j), vid_t(i + 1, j + 1), vid_t(i, j + 1))
            faces.append(f)
            if uvs is not None:
                uvs.append([
                    (u_lo + us[i] * (u_hi - u_lo), v_lo + vs[j] * (v_hi - v_lo)),
                    (u_lo + us[i + 1] * (u_hi - u_lo), v_lo + vs[j] * (v_hi - v_lo)),
                    (u_lo + us[i + 1] * (u_hi - u_lo), v_lo + vs[j + 1] * (v_hi - v_lo)),
                    (u_lo + us[i] * (u_hi - u_lo), v_lo + vs[j + 1] * (v_hi - v_lo)),
                ])
    # 底面（-Z 法向）
    for i in range(nx):
        for j in range(ny):
            faces.append((vid_b(i, j), vid_b(i, j + 1), vid_b(i + 1, j + 1), vid_b(i + 1, j)))
            if uvs is not None:
                uvs.append([(0.0, 0.0)] * 4)
    # 四周纸边闭合侧带
    for i in range(nx):
        faces.append((vid_b(i, 0), vid_b(i + 1, 0), vid_t(i + 1, 0), vid_t(i, 0)))
        faces.append((vid_b(i + 1, ny), vid_b(i, ny), vid_t(i, ny), vid_t(i + 1, ny)))
        if uvs is not None:
            uvs.append([(0.0, 0.0)] * 4)
            uvs.append([(0.0, 0.0)] * 4)
    for j in range(ny):
        faces.append((vid_b(nx, j), vid_b(nx, j + 1), vid_t(nx, j + 1), vid_t(nx, j)))
        faces.append((vid_b(0, j + 1), vid_b(0, j), vid_t(0, j), vid_t(0, j + 1)))
        if uvs is not None:
            uvs.append([(0.0, 0.0)] * 4)
            uvs.append([(0.0, 0.0)] * 4)

    return verts, faces, uvs


def add_paper_stack(builder, mats, count, w, h, z_start, total_h, base_yaw=0.0,
                    seed=42, max_shift=0.0018, max_yaw_deg=1.4, max_curl=0.0012,
                    top_uv_quad=None, top_print_mat=None, flat_zone=None, center_xy=(0.0, 0.0)):
    """生成 count（12–24）张错位微卷薄纸层，保证相邻层严格分离无穿模。"""
    rng = np.random.default_rng(seed)  # 初始化确定性随机数生成器以保证错位可复现
    paper_pool = [mats["paper_a"], mats["paper_b"], mats["paper_c"]]
    step = total_h / max(count, 1)
    # 纸张实体厚度保持在步距的 55% 以内（最小 0.32mm，最大 1.4mm），留出真实层间微缝
    sheet_t = min(max(step * 0.52, 0.00032), 0.0014)
    # 底层纸片翘曲极小，越往上越自然舒展，防止上下纸层互相穿插
    prev_curl = 0.0
    cx, cy = center_xy
    for k in range(count):
        frac = k / max(count - 1, 1)
        z_k = z_start + k * step
        # 顶页若带精确印刷图面则微收偏移，保留与原版一致的读图姿态
        scale_jit = 0.35 if (k == count - 1 and top_uv_quad is not None) else 1.0
        dx = cx + float(rng.uniform(-max_shift, max_shift)) * scale_jit  # 采样单页 X 向微错位
        dy = cy + float(rng.uniform(-max_shift, max_shift)) * scale_jit  # 采样单页 Y 向微错位
        dyaw = base_yaw + radians(float(rng.uniform(-max_yaw_deg, max_yaw_deg)) * scale_jit)  # 采样单页微小偏航抖动
        # 严格限制翘曲增速，确保第 k 页不会超过第 k+1 页的基准高度
        allowed_curl = min(max_curl * (0.25 + 0.75 * frac), max(0.00035, (step - sheet_t) * 0.80 + prev_curl))
        if k == count - 1:
            allowed_curl = max_curl * 1.10
        phase = float(rng.uniform(0.0, 2.0 * pi))  # 采样单页翘曲波相位
        prev_curl = allowed_curl * 0.6

        is_top_print = (k == count - 1 and top_uv_quad is not None and top_print_mat is not None)
        mat = top_print_mat if is_top_print else paper_pool[k % 3]
        v_s, f_s, uv_s = build_paper_sheet_geom(
            w, h, sheet_t, z_k, dx, dy, dyaw,
            curl_amp=allowed_curl, curl_phase=phase,
            nx=6 if is_top_print else 4,
            ny=8 if is_top_print else 5,
            uv_quad=top_uv_quad if is_top_print else None,
            flat_zone=flat_zone,
        )
        builder.add_mesh(v_s, f_s, mat, smooth=True, uvs=uv_s)


def add_pen_to_builder(builder, body_mat, grip_mat, metal_mat, length=0.142, radius=0.0044,
                       transform_mat=None, style="click"):
    """构造一支真实多段圆珠笔/中性笔（金属锥尖、握胶套、笔杆、金属笔夹、按动尾帽）。

    局部坐标：笔尖在 z=0，笔尾在 z=length，沿 +Z 向上。
    """
    if transform_mat is None:
        transform_mat = Matrix.Identity(4)
    rot_m = np.asarray(transform_mat.to_3x3(), dtype=np.float64)  # 提取局部到目标位姿的 3x3 旋转矩阵
    tr = np.asarray(transform_mat.translation, dtype=np.float64)  # 提取局部到目标位姿的三维平移向量

    def xf(v):
        return v @ rot_m.T + tr[None, :]  # 对局部顶点执行刚体旋转与平移

    # 1. 金属笔尖锥头 (0 ~ 16mm)
    tip_prof = [
        (0.0005, 0.0000),
        (0.0007, 0.0022),
        (radius * 0.52, 0.0065),
        (radius * 0.94, 0.0155),
        (radius * 0.96, 0.0170),
    ]
    vt, ft = lathe_profile(tip_prof, segs=16, cap_bottom=True, cap_top=False)
    builder.add_mesh(xf(vt), ft, metal_mat, smooth=True)

    # 2. 防滑橡胶握套 (17 ~ 52mm)
    grip_prof = [
        (radius * 0.96, 0.0170),
        (radius * 1.05, 0.0210),
        (radius * 1.03, 0.0340),
        (radius * 1.07, 0.0480),
        (radius * 1.00, 0.0520),
    ]
    vg, fg = lathe_profile(grip_prof, segs=16, cap_bottom=False, cap_top=False)
    builder.add_mesh(xf(vg), fg, grip_mat, smooth=True)

    # 3. 笔杆主体 (52 ~ length - 12mm)
    z_top_body = length - (0.012 if style == "click" else 0.004)
    body_prof = [
        (radius * 1.00, 0.0520),
        (radius * 1.02, 0.0550),
        (radius * 1.00, z_top_body - 0.004),
        (radius * 0.92, z_top_body),
    ]
    vb, fb = lathe_profile(body_prof, segs=16, cap_bottom=False, cap_top=True)
    builder.add_mesh(xf(vb), fb, body_mat, smooth=True)

    # 4. 笔尾按动帽或加粗笔盖装饰环
    if style == "click":
        cap_prof = [
            (radius * 0.72, z_top_body),
            (radius * 0.72, length - 0.002),
            (radius * 0.56, length),
        ]
        vc, fc = lathe_profile(cap_prof, segs=14, cap_bottom=False, cap_top=True)
        builder.add_mesh(xf(vc), fc, metal_mat, smooth=True)
    else:
        # 粗杆记号笔/荧光笔圆头盖
        cap_prof = [
            (radius * 1.04, length - 0.036),
            (radius * 1.08, length - 0.033),
            (radius * 1.06, length - 0.004),
            (radius * 0.85, length),
        ]
        vc, fc = lathe_profile(cap_prof, segs=16, cap_bottom=True, cap_top=True)
        builder.add_mesh(xf(vc), fc, body_mat, smooth=True)

    # 5. 金属侧挂笔夹（紧贴 +X 侧，从笔尾往下延伸 34mm）
    z_clip_top = z_top_body - 0.005
    clip_pts = [
        (radius * 0.85, 0.0, z_clip_top),
        (radius + 0.0024, 0.0, z_clip_top - 0.002),
        (radius + 0.0026, 0.0, z_clip_top - 0.028),
        (radius + 0.0012, 0.0, z_clip_top - 0.035),
    ]
    v_cl, f_cl = sweep_tube(clip_pts, 0.00095, segs=8, closed_ends=True)
    builder.add_mesh(xf(v_cl), f_cl, metal_mat, smooth=True)


def add_spiral_coils(builder, mat, spine_start, spine_end, count, radius=0.0082, wire_r=0.0009):
    """沿装订脊生成 count 枚金属双线圈环。"""
    p0 = np.asarray(spine_start, dtype=np.float64)  # 装订脊起点三维向量
    p1 = np.asarray(spine_end, dtype=np.float64)  # 装订脊终点三维向量
    axis = p1 - p0
    L = float(np.linalg.norm(axis))  # 计算装订脊总长
    axis = axis / max(L, 1e-6)
    up = np.array([0.0, 0.0, 1.0], dtype=np.float64)  # 竖直参考单位向量
    perp = np.cross(axis, up)  # 垂直于装订脊的平面内法向向量
    perp /= max(float(np.linalg.norm(perp)), 1e-6)  # 归一化平面垂向向量

    ang = np.linspace(0.0, 2.0 * pi, 18, endpoint=False)  # 采样单枚装订圆环的角度向量
    ca, sa = np.cos(ang), np.sin(ang)  # 计算圆环余弦与正弦分量
    for k in range(count):
        t = (k + 0.5) / count
        center = p0 + axis * (t * L)
        pts = (center[None, :]
               + (radius * ca)[:, None] * perp[None, :]
               + (radius * sa)[:, None] * up[None, :])  # 生成单枚装订线圈中心线三维坐标
        # 闭合首尾加一点重叠
        pts_loop = np.vstack((pts, pts[:1]))  # 拼接首点以闭合单圈扫描路径
        v_c, f_c = sweep_tube(pts_loop, wire_r, segs=8, closed_ends=False)
        builder.add_mesh(v_c, f_c, mat, smooth=True)


# =============================================================================
# 四、水杯、透明水瓶、耗材瓶精细建模
# =============================================================================


def build_thermos_mug(col, mats):
    """桌面用品/马克杯：松石绿双层不锈钢随行保温杯（含底胶圈、收腰杯身、旋盖、饮水翻盖与提手环）。"""
    path = "桌面用品/马克杯"
    loc = (-1.24, 5.38, Z_ISLAND)
    mb = MeshBuilder()

    # 1. 底部防滑硅胶圈 (z = 0 ~ 6mm)，精确贴 z = 0.750
    base_prof = [
        (0.0270, 0.0000),
        (0.0298, 0.0000),
        (0.0308, 0.0014),
        (0.0310, 0.0052),
        (0.0295, 0.0062),
    ]
    v, f = lathe_profile(base_prof, segs=40, cap_bottom=True, cap_top=False)
    mb.add_mesh(v, f, mats["rubber_blk"], smooth=True)

    # 2. 双层哑光烤漆不锈钢收腰杯身 (z = 5.5 ~ 187mm)
    body_prof = [
        (0.0296, 0.0055),
        (0.0315, 0.0085),
        (0.0322, 0.0220),
        (0.0318, 0.0680),  # 微微收腰增强手持握感
        (0.0332, 0.1380),
        (0.0336, 0.1750),
        (0.0326, 0.1845),
        (0.0312, 0.1870),
    ]
    v, f = lathe_profile(body_prof, segs=44, cap_bottom=False, cap_top=False)
    mb.add_mesh(v, f, mats["mug_teal"], smooth=True)

    # 3. 杯口不锈钢金属装饰环 (z = 186.5 ~ 195.5mm)
    rim_prof = [
        (0.0314, 0.1865),
        (0.0328, 0.1885),
        (0.0328, 0.1940),
        (0.0314, 0.1955),
    ]
    v, f = lathe_profile(rim_prof, segs=44, cap_bottom=False, cap_top=False)
    mb.add_mesh(v, f, mats["ss"], smooth=True)

    # 4. 炭黑旋盖（带细微竖向滚花防滑棱，z = 194.5 ~ 216mm）
    def lid_knurl(theta, z, r):
        if 0.197 <= z <= 0.211:
            rr = r + 0.00055 * np.sin(36.0 * theta)  # 在旋盖外侧壁叠加 36 齿正弦防滑滚花纹理
        else:
            rr = np.full_like(theta, r)  # 非滚花区保持标准圆形半径向量
        return rr, np.full_like(theta, z)  # 保持当前圈标量高度向量

    lid_prof = [
        (0.0312, 0.1945),
        (0.0332, 0.1965),
        (0.0332, 0.2035),
        (0.0332, 0.2115),
        (0.0320, 0.2145),
        (0.0285, 0.2160),
        (0.0240, 0.2155),
    ]
    v, f = lathe_profile(lid_prof, segs=72, cap_bottom=False, cap_top=True, radial_mod=lid_knurl)
    mb.add_mesh(v, f, mats["pp_blk"], smooth=True)

    # 5. 翻盖饮水口卡扣凸台与锁扣按钮
    v_sp, f_sp = rounded_box(0.011, 0.016, 0.214, 0.2235, r_xy=0.0045, bevel_z=0.0018, offset=(0.010, 0.0, 0.0))
    mb.add_mesh(v_sp, f_sp, mats["pp_blk"], smooth=True)
    v_btn, f_btn = rounded_box(0.0055, 0.0085, 0.201, 0.2115, r_xy=0.0022, bevel_z=0.001, offset=(0.031, 0.0, 0.0))
    mb.add_mesh(v_btn, f_btn, mats["ss"], smooth=True)

    # 6. 顶部半折提手环（从旋盖两侧转轴起弧至 z = 0.2295，严格留在 R <= 0.034 内）
    t_arc = np.linspace(0.0, pi, 22)  # 采样提手半圆弧的参数角序列
    hx = -0.012 - 0.015 * np.sin(t_arc)  # 提手向 -X 侧微倾伸展的 X 坐标
    hy = 0.0285 * np.cos(t_arc)  # 提手横跨杯盖两侧铰链的 Y 坐标
    hz = 0.208 + 0.020 * np.sin(t_arc)  # 提手弧形抬升高度，最高不超 0.2295m
    handle_pts = np.column_stack((hx, hy, hz))  # 拼接提手三维中心路径点阵
    v_h, f_h = sweep_tube(handle_pts, 0.0024, segs=10, closed_ends=True)
    mb.add_mesh(v_h, f_h, mats["pp_blk"], smooth=True)

    mesh = mb.to_mesh("杂物 · 马克杯")
    return [link_obj(col, "马克杯", mesh, path, loc=loc)]


def build_water_bottle(col, mats, idx, loc, fill_ratio, cap_mat):
    """桌面用品/透明水瓶 01..02：透明 PET 花瓣底瓶身 + 独立内部清水与弯月面 + 提环瓶盖。"""
    name = f"透明水瓶 {idx:02d}"
    path = f"桌面用品/{name}"
    r_max = 0.0345  # 外径 69mm < 原 76mm，更贴合运动/矿泉水瓶且彻底避开便笺本

    # 1. 透明 PET 瓶身（5 瓣花瓣凹底 + 3 道加强凹环 + 弧肩 + 螺纹瓶颈）
    def petal_mod(theta, z, r):
        if z < 0.014:
            # 花瓣凹底：5 个瓣脚平稳触地 z=0，瓣间凹槽微微上拱
            w = max(0.0, 1.0 - z / 0.014)
            petal = 0.5 * (1.0 - np.cos(5.0 * theta))  # 5瓣周期余弦凹槽调制因子 [0, 1]
            rr = r * (1.0 - 0.11 * w * petal)
            zz = np.full_like(theta, z) + (0.0045 * w * petal if z < 0.005 else 0.0)  # 底部瓣间微微内拱，5个瓣脚稳贴 z=0
            return rr, zz
        return np.full_like(theta, r), np.full_like(theta, z)  # 瓶身以上保持圆截面半径与高度

    bottle_prof = [
        (0.0180, 0.0042),  # 内凹底心
        (0.0265, 0.0000),  # 瓣脚触地外圈
        (0.0305, 0.0000),
        (0.0338, 0.0055),
        (r_max, 0.0180),
        (r_max, 0.0520),
        # 第 1 道加强凹环
        (r_max - 0.0020, 0.0565),
        (r_max, 0.0610),
        (r_max, 0.0880),
        # 第 2 道加强凹环
        (r_max - 0.0022, 0.0925),
        (r_max, 0.0970),
        (r_max, 0.1240),
        # 第 3 道加强凹环
        (r_max - 0.0020, 0.1285),
        (r_max, 0.1330),
        # 渐缩弧形瓶肩
        (0.0332, 0.1440),
        (0.0295, 0.1560),
        (0.0235, 0.1680),
        (0.0178, 0.1780),
        # 瓶颈防盗支撑环与细螺纹
        (0.0172, 0.1825),
        (0.0195, 0.1840),
        (0.0195, 0.1862),
        (0.0168, 0.1875),
        (0.0176, 0.1905),
        (0.0168, 0.1930),
        (0.0176, 0.1960),
        (0.0165, 0.1985),
    ]
    mb_body = MeshBuilder()
    vb, fb = lathe_profile(bottle_prof, segs=45, cap_bottom=True, cap_top=True, radial_mod=petal_mod)
    mb_body.add_mesh(vb, fb, mats["pet"], smooth=True)
    # 瓶身中段透明极薄标签环腰线（提升视觉层次，不破坏透明感）
    root = link_obj(col, name, mb_body.to_mesh(f"杂物 · {name}"), path, loc=loc)

    # 2. 独立内部清水体（留出真实壁厚并避开花瓣凹底与加强凹环，顶面具毛细凹弯月面）
    z_water = 0.014 + fill_ratio * 0.122
    r_in = r_max - 0.0036
    water_prof = [
        (0.0180, 0.0085),
        (0.0255, 0.0145),
        (r_in, 0.0240),
        (r_in, z_water * 0.55),
        (r_in, z_water - 0.003),
        # 弯月面：近壁向上毛细爬升 2.0mm，再平滑收口回落至水面中心
        (r_in, z_water + 0.0020),
        (r_in * 0.88, z_water + 0.0005),
        (r_in * 0.65, z_water - 0.0003),
        (r_in * 0.30, z_water - 0.0005),
    ]
    mb_w = MeshBuilder()
    vw, fw = lathe_profile(water_prof, segs=36, cap_bottom=True, cap_top=True)
    mb_w.add_mesh(vw, fw, mats["water"], smooth=True)
    w_obj = link_obj(col, f"{name} · 内部清水", mb_w.to_mesh(f"杂物 · {name} · 清水"),
                     f"{path}/内部清水", loc=(0.0, 0.0, 0.0), parent=root)

    # 3. 瓶盖与便携提环（含防滑竖棱纹）
    def cap_rib(theta, z, r):
        if 0.194 <= z <= 0.213:
            rr = r + 0.00055 * np.sin(32.0 * theta)  # 在瓶盖柱面生成 32 道正弦防滑棱
        else:
            rr = np.full_like(theta, r)  # 瓶盖顶部圆角维持平滑圆截面
        return rr, np.full_like(theta, z)  # 保持单层标量高度

    cap_prof = [
        (0.0182, 0.1915),
        (0.0196, 0.1930),
        (0.0196, 0.2030),
        (0.0196, 0.2130),
        (0.0184, 0.2160),
        (0.0155, 0.2175),
    ]
    mb_c = MeshBuilder()
    vc, fc = lathe_profile(cap_prof, segs=64, cap_bottom=True, cap_top=True, radial_mod=cap_rib)
    mb_c.add_mesh(vc, fc, cap_mat, smooth=True)

    # 瓶颈提环圈 + 半收折弧形提手（高至 0.219m，不超原 0.220m）
    t_ring = np.linspace(0.0, 2.0 * pi, 24, endpoint=False)  # 采样瓶颈卡环周向角度
    r_pts = np.column_stack((0.0205 * np.cos(t_ring), 0.0205 * np.sin(t_ring), np.full(24, 0.1905)))  # 生成瓶颈提环底座三维点
    vr, fr = sweep_tube(np.vstack((r_pts, r_pts[:1])), 0.0014, segs=8, closed_ends=False)  # 首尾衔接闭合瓶颈卡环
    mb_c.add_mesh(vr, fr, cap_mat, smooth=True)

    t_h = np.linspace(0.0, pi, 18)  # 采样提手半圆弧角序列
    lx_h = 0.0205 * np.cos(t_h)  # 计算提手环沿 X 轴的半圆投影坐标
    ly_h = 0.0240 * np.sin(t_h)  # 计算提手环沿 Y 轴的微斜外展坐标
    lz_h = 0.1915 + 0.0255 * np.sin(t_h)  # 计算提手环沿 Z 轴的拱起高度
    loop_pts = np.column_stack((lx_h, ly_h, lz_h))  # 组合三轴坐标构成提手中心线矩阵
    vl, fl = sweep_tube(loop_pts, 0.0019, segs=8, closed_ends=True)
    mb_c.add_mesh(vl, fl, cap_mat, smooth=True)

    c_obj = link_obj(col, f"{name} · 瓶盖", mb_c.to_mesh(f"杂物 · {name} · 瓶盖"),
                     f"{path}/瓶盖", loc=(0.0, 0.0, 0.0), parent=root)
    return [root, w_obj, c_obj]


def build_consumable_bottle(col, mats, idx, loc, body_mat, cap_mat, label_mat, kind="dropper"):
    """维修用品/耗材瓶 01..03：真实瓶肩、哑光无字环标、尖嘴/翻盖/喷雾头，底面贴 z = 0.760。"""
    name = f"耗材瓶 {idx:02d}"
    path = f"维修用品/{name}"
    mb = MeshBuilder()

    if kind == "spray":
        # 实拍右侧细长翠绿清洁喷雾瓶
        r_b = 0.0245
        body_prof = [
            (r_b * 0.84, 0.0000),
            (r_b * 0.96, 0.0025),
            (r_b, 0.0090),
            (r_b, 0.1280),
            (r_b * 0.88, 0.1440),
            (0.0145, 0.1560),
            (0.0135, 0.1640),
        ]
        v, f = lathe_profile(body_prof, segs=36, cap_bottom=True, cap_top=True)
        mb.add_mesh(v, f, body_mat, smooth=True)
        # 无字哑光环标（贴附瓶身外扩 0.35mm）
        lbl_prof = [
            (r_b + 0.00035, 0.0260),
            (r_b + 0.00035, 0.1160),
        ]
        vl, fl = lathe_profile(lbl_prof, segs=36, cap_bottom=False, cap_top=False)
        mb.add_mesh(vl, fl, label_mat, smooth=True)
        # 喷雾螺纹领与按压喷头
        neck_prof = [
            (0.0150, 0.1620),
            (0.0155, 0.1740),
            (0.0115, 0.1755),
            (0.0115, 0.1810),
            (0.0135, 0.1820),
            (0.0135, 0.1950),
            (0.0118, 0.1975),
        ]
        vn, fn = lathe_profile(neck_prof, segs=32, cap_bottom=True, cap_top=True)
        mb.add_mesh(vn, fn, cap_mat, smooth=True)
        # 侧向小喷嘴
        v_nz, f_nz = rounded_box(0.0055, 0.0038, 0.185, 0.192, r_xy=0.0015, bevel_z=0.0008, offset=(0.013, 0.0, 0.0))
        mb.add_mesh(v_nz, f_nz, mats["pp_blk"], smooth=True)
    elif kind == "flipcap":
        # 实拍左侧黄瓶红盖清洁剂瓶
        r_b = 0.0315
        body_prof = [
            (r_b * 0.86, 0.0000),
            (r_b * 0.98, 0.0030),
            (r_b, 0.0120),
            (r_b, 0.1250),
            (r_b * 0.90, 0.1450),
            (0.0190, 0.1600),
            (0.0165, 0.1670),
        ]
        v, f = lathe_profile(body_prof, segs=36, cap_bottom=True, cap_top=True)
        mb.add_mesh(v, f, body_mat, smooth=True)
        lbl_prof = [
            (r_b + 0.0004, 0.0240),
            (r_b + 0.0004, 0.1120),
        ]
        vl, fl = lathe_profile(lbl_prof, segs=36, cap_bottom=False, cap_top=False)
        mb.add_mesh(vl, fl, label_mat, smooth=True)
        # 红色翻盖顶帽
        cap_prof = [
            (0.0188, 0.1650),
            (0.0195, 0.1680),
            (0.0185, 0.1920),
            (0.0165, 0.1970),
            (0.0130, 0.1975),
        ]
        vc, fc = lathe_profile(cap_prof, segs=32, cap_bottom=True, cap_top=True)
        mb.add_mesh(vc, fc, cap_mat, smooth=True)
        # 翻盖扣槽装饰凸耳
        v_fl, f_fl = rounded_box(0.0045, 0.0075, 0.184, 0.195, r_xy=0.0018, bevel_z=0.0008, offset=(0.0175, 0.0, 0.0))
        mb.add_mesh(v_fl, f_fl, mats["nozzle_white"], smooth=True)
    else:
        # 耗材瓶 01：红/白尖嘴滴液清洁剂瓶（直径 64mm，确保与鼠标垫间隙 ≥ 7mm）
        r_b = 0.0310
        body_prof = [
            (r_b * 0.86, 0.0000),
            (r_b * 0.97, 0.0025),
            (r_b, 0.0100),
            (r_b, 0.1200),
            (r_b * 0.86, 0.1380),
            (0.0165, 0.1520),
            (0.0145, 0.1600),
        ]
        v, f = lathe_profile(body_prof, segs=36, cap_bottom=True, cap_top=True)
        mb.add_mesh(v, f, body_mat, smooth=True)
        lbl_prof = [
            (r_b + 0.0004, 0.0220),
            (r_b + 0.0004, 0.1060),
        ]
        vl, fl = lathe_profile(lbl_prof, segs=36, cap_bottom=False, cap_top=False)
        mb.add_mesh(vl, fl, label_mat, smooth=True)
        # 白色螺纹旋领 + 细长尖嘴滴管帽
        tip_prof = [
            (0.0168, 0.1575),
            (0.0172, 0.1695),
            (0.0155, 0.1715),
            (0.0088, 0.1740),
            (0.0042, 0.1955),
            (0.0028, 0.1975),
        ]
        vt, ft = lathe_profile(tip_prof, segs=28, cap_bottom=True, cap_top=True)
        mb.add_mesh(vt, ft, cap_mat, smooth=True)

    return [link_obj(col, name, mb.to_mesh(f"杂物 · {name}"), path, loc=loc)]


# =============================================================================
# 五、纸张叠、登记本、便笺本、笔筒与彩笔精细建模
# =============================================================================


def uv_quad_from_bounds(u_lo, u_hi, v_lo, v_hi):
    return (u_lo, u_hi, v_lo, v_hi)


def build_printed_top_page_obj(col, mats, name, path, parent, w, h, z_local, yaw,
                               uv_quad, curl_amp=0.0011, curl_phase=0.8, offset_xy=(0.0, 0.0)):
    """生成带 `印刷版面` UV 且随顶页微卷变形的独立图面顶页子对象。"""
    mb = MeshBuilder(uv_name=UV_PRINT)
    v, f, uvs = build_paper_sheet_geom(
        w, h, thickness=0.00036, z_base=z_local,
        dx=offset_xy[0], dy=offset_xy[1], yaw=yaw,
        curl_amp=curl_amp, curl_phase=curl_phase,
        nx=6, ny=8, uv_quad=uv_quad,
    )
    mb.add_mesh(v, f, mats["print_paper"], smooth=True, uvs=uvs)
    return link_obj(col, name, mb.to_mesh(f"杂物 · {name}"), path, loc=(0.0, 0.0, 0.0), parent=parent)


def build_notebook_with_coils(col, mats, name, path, loc, yaw_deg, seed,
                              with_print_child=False, print_uv=None, pen_color_key="pen_blue"):
    """构造硬壳+金属线圈+14张错位微卷内页+随本圆珠笔的登记本/记录本。"""
    yaw = radians(yaw_deg)
    w, h = 0.188, 0.252  # 严守原 ~196×260mm 包围盒内
    mb = MeshBuilder()

    # 1. 深蓝硬壳底封（3.2mm 厚，贴底面 z = 0）
    v_cov, f_cov = rounded_box(w * 0.505, h * 0.505, 0.0000, 0.0032, r_xy=0.005, bevel_z=0.0008, yaw=yaw)
    mb.add_mesh(v_cov, f_cov, mats["cover_navy"], smooth=True)

    # 2. 14 张错位微卷独立内页（0.0033 ~ 0.0205m）
    add_paper_stack(
        mb, mats, count=14, w=w * 0.96, h=h * 0.96,
        z_start=0.0034, total_h=0.0168, base_yaw=yaw,
        seed=seed, max_shift=0.0014, max_yaw_deg=1.1, max_curl=0.0010,
    )

    # 3. 左侧金属双线圈装订环（沿局部 -X 边，14 枚）
    c_y, s_y = cos(yaw), sin(yaw)
    spine_x = -w * 0.49
    p0 = (spine_x * c_y - (-h * 0.43) * s_y, spine_x * s_y + (-h * 0.43) * c_y, 0.0115)
    p1 = (spine_x * c_y - (h * 0.43) * s_y, spine_x * s_y + (h * 0.43) * c_y, 0.0115)
    add_spiral_coils(mb, mats["coil"], p0, p1, count=14, radius=0.0095, wire_r=0.00085)

    # 4. 本面旁斜放一支真实圆珠笔（稳稳落在本页之上，整支笔完全收在本面原 XY 包围盒内）
    pen_z = 0.0222 + 0.0044
    # 笔尖在局部 (0,0,0)，绕 X 转 +90° 后笔身沿 -Y 延伸，故将起点放在 +Y 侧使整支笔居中斜卧本面
    px_loc, py_loc = 0.026, 0.068
    px = px_loc * c_y - py_loc * s_y
    py = px_loc * s_y + py_loc * c_y
    pen_yaw = yaw + radians(18.0)
    pen_mat = (Matrix.Translation(V((px, py, pen_z)))
               @ Euler((0.0, 0.0, pen_yaw), "XYZ").to_matrix().to_4x4()
               @ Euler((pi / 2.0, 0.0, 0.0), "XYZ").to_matrix().to_4x4())
    add_pen_to_builder(mb, mats[pen_color_key], mats["rubber_blk"], mats["chrome"],
                       length=0.132, radius=0.0043, transform_mat=pen_mat, style="click")

    root = link_obj(col, name, mb.to_mesh(f"杂物 · {name}"), path, loc=loc)
    created = [root]

    if with_print_child and print_uv is not None:
        # 顶页保留原 `form` 图面 UV（放置于 14 张内页之上 z=0.0205，贴合而不穿笔）
        child = build_printed_top_page_obj(
            col, mats, f"{name} · 图面", f"{path}/图面", root,
            w=w * 0.94, h=h * 0.94, z_local=0.0206, yaw=yaw,
            uv_quad=print_uv, curl_amp=0.0009, curl_phase=seed * 0.37,
        )
        created.append(child)
    return created


def build_reception_register(col, mats):
    """接待台/登记本（+登记单 +图面）：夹板硬壳底托+顶部金属板夹+14张本页+6张微卷登记单+圆珠笔。"""
    path = "接待台/登记本"
    loc = (-0.62, 3.295, Z_RECEPTION)
    yaw = radians(6.9)
    w, h = 0.190, 0.252
    mb = MeshBuilder()

    # 1. 硬壳底板 + 14 张登记本微卷内页
    v_cov, f_cov = rounded_box(w * 0.505, h * 0.505, 0.0000, 0.0034, r_xy=0.005, bevel_z=0.0008, yaw=yaw)
    mb.add_mesh(v_cov, f_cov, mats["cover_navy"], smooth=True)
    add_paper_stack(
        mb, mats, count=14, w=w * 0.96, h=h * 0.96,
        z_start=0.0036, total_h=0.0170, base_yaw=yaw,
        seed=107, max_shift=0.0014, max_yaw_deg=1.1, max_curl=0.0009,
    )

    # 2. 顶部不锈钢弹簧板夹（沿本子 +Y 短边中央）
    c_y, s_y = cos(yaw), sin(yaw)
    clip_cx = 0.0 * c_y - (h * 0.44) * s_y
    clip_cy = 0.0 * s_y + (h * 0.44) * c_y
    v_cb, f_cb = rounded_box(0.044, 0.012, 0.021, 0.0275, r_xy=0.003, bevel_z=0.0008,
                             offset=(clip_cx, clip_cy, 0.0), yaw=yaw)
    mb.add_mesh(v_cb, f_cb, mats["ss"], smooth=True)
    v_ch, f_ch = rounded_box(0.026, 0.007, 0.0275, 0.0365, r_xy=0.002, bevel_z=0.0008,
                             offset=(clip_cx, clip_cy, 0.0), yaw=yaw)
    mb.add_mesh(v_ch, f_ch, mats["chrome"], smooth=True)

    root = link_obj(col, "登记本", mb.to_mesh("杂物 · 接待登记本"), path, loc=loc)

    # 3. 子对象：登记单（6 张独立微卷散页，放于登记本之上 z = 0.0210 ~ 0.0265）
    mb_slip = MeshBuilder()
    add_paper_stack(
        mb_slip, mats, count=6, w=0.172, h=0.222,
        z_start=0.0000, total_h=0.0052, base_yaw=radians(0.0),
        seed=209, max_shift=0.0018, max_yaw_deg=1.5, max_curl=0.0011,
    )
    # 登记单顶面斜放一支黑色签字圆珠笔（置于中下表格区，避免遮挡上方标题文字）
    pen_mat = (Matrix.Translation(V((0.046, -0.022, 0.0112)))
               @ Euler((0.0, 0.0, radians(-32.0)), "XYZ").to_matrix().to_4x4()
               @ Euler((pi / 2.0, 0.0, 0.0), "XYZ").to_matrix().to_4x4())
    add_pen_to_builder(mb_slip, mats["pen_black"], mats["rubber_blk"], mats["chrome"],
                       length=0.130, radius=0.0042, transform_mat=pen_mat, style="click")

    slip = link_obj(col, "登记本 · 登记单", mb_slip.to_mesh("杂物 · 登记单"),
                    f"{path}/登记单", loc=(-0.006, 0.001, 0.0212), parent=root)

    # 4. 登记单顶页图面（保留原 `form` UV 及朝向：原图面长边沿 Y 220mm、宽沿 X 170mm，逆时针旋转 90°）
    # 原 verts: (-0.711,3.406)->(u0,v0), (-0.711,3.186)->(u1,v0), (-0.541,3.186)->(u1,v1), (-0.541,3.406)->(u0,v1)
    # 对应 yaw = -90deg (即 +u 沿 -Y，+v 沿 +X)，宽 0.220 高 0.170
    form_uv = uv_quad_from_bounds(0.32007, 0.39087, 0.21067, 0.28538)
    top_sheet = build_printed_top_page_obj(
        col, mats, "登记本 · 登记单 · 图面", f"{path}/登记单/图面", slip,
        w=0.216, h=0.168, z_local=0.0056, yaw=-pi / 2.0,
        uv_quad=form_uv, curl_amp=0.0010, curl_phase=1.35,
    )
    return [root, slip, top_sheet]


def build_memo_pad(col, mats):
    """桌面用品/便笺本：12 张错位微卷便笺纸+顶部胶装封条+灰绿硬背卡（主动缩让避开透明水瓶 02）。"""
    path = "桌面用品/便笺本"
    # 置于 (-2.066, 5.832)、B6 尺寸 148×214mm，严守原包围盒内且与透明水瓶 02 净距 > 11mm
    loc = (-2.066, 5.832, Z_ISLAND)
    yaw = radians(-17.2)
    w, h = 0.148, 0.214
    mb = MeshBuilder()

    # 1. 灰绿硬卡纸背板（1.4mm）
    v_bk, f_bk = rounded_box(w * 0.50, h * 0.50, 0.0000, 0.0014, r_xy=0.003, bevel_z=0.0004, yaw=yaw)
    mb.add_mesh(v_bk, f_bk, mats["cover_sage"], smooth=True)

    # 2. 12 张错位微卷便笺纸（顶部微翘）
    add_paper_stack(
        mb, mats, count=12, w=w * 0.985, h=h * 0.985,
        z_start=0.0015, total_h=0.0064, base_yaw=yaw,
        seed=311, max_shift=0.0010, max_yaw_deg=0.9, max_curl=0.0013,
    )

    # 3. 顶部胶装深色包头封条
    c_y, s_y = cos(yaw), sin(yaw)
    head_y = h * 0.465
    hx_off = -head_y * s_y
    hy_off = head_y * c_y
    v_hd, f_hd = rounded_box(w * 0.502, 0.0085, 0.0002, 0.0085, r_xy=0.0015, bevel_z=0.0005,
                             offset=(hx_off, hy_off, 0.0), yaw=yaw)
    mb.add_mesh(v_hd, f_hd, mats["cover_board"], smooth=True)

    return [link_obj(col, "便笺本", mb.to_mesh("杂物 · 便笺本"), path, loc=loc)]


def build_repair_form_stack(col, mats, label, loc, total_h, n_sheets, base_yaw_deg,
                            print_uv, top_yaw_rad, seed):
    """维修用品/维修表单 A/B（+图面）：16–22 张独立错位微卷纸叠，保留顶页印刷 UV 与严守原包围盒。"""
    name = f"维修表单 {label}"
    path = f"维修用品/{name}"
    w, h = 0.224, 0.162  # 严守原 233×168mm 内，与维修手册/白色收纳盒留足安全净距
    mb = MeshBuilder()

    # 底部紧密贴合纸叠 + 上部自由微卷散页，避免高纸叠层距过大产生百叶窗空隙感
    top_loose_h = min(0.0140, (total_h - 0.0012) * 0.45)
    base_h = max(0.0, (total_h - 0.0012) - top_loose_h)
    if base_h > 0.001:
        n_blocks = max(6, int(round(base_h / 0.0045)))
        bh = base_h / n_blocks
        rng_b = np.random.default_rng(seed + 77)  # 固定随机种子生成纸叠分组微错位
        for b in range(n_blocks):
            dx_b = float(rng_b.uniform(-0.0014, 0.0014))  # 单组纸叠 X 向微小抖动
            dy_b = float(rng_b.uniform(-0.0014, 0.0014))  # 单组纸叠 Y 向微小抖动
            yaw_b = radians(base_yaw_deg + float(rng_b.uniform(-1.0, 1.0)))  # 单组纸叠微偏航
            vb, fb = rounded_box(
                w * 0.498, h * 0.498, b * bh, (b + 1) * bh - 0.00018,
                r_xy=0.0006, bevel_z=0.00012, offset=(dx_b, dy_b, 0.0), yaw=yaw_b,
            )
            mb.add_mesh(vb, fb, [mats["paper_a"], mats["paper_b"], mats["paper_c"]][b % 3], smooth=False)
    add_paper_stack(
        mb, mats, count=max(14, n_sheets), w=w, h=h,
        z_start=base_h, total_h=top_loose_h, base_yaw=radians(base_yaw_deg),
        seed=seed, max_shift=0.0018, max_yaw_deg=1.4, max_curl=0.0009,
    )

    root = link_obj(col, name, mb.to_mesh(f"杂物 · {name}"), path, loc=loc)

    # 顶页保留原 `form` 图面 UV（方向按原 verts 精确还原，w 对应 +u 边，h 对应 +v 边）
    top_obj = build_printed_top_page_obj(
        col, mats, f"{name} · 图面", f"{path}/图面", root,
        w=0.160, h=0.220, z_local=total_h - 0.0008, yaw=top_yaw_rad,
        uv_quad=print_uv, curl_amp=0.0014, curl_phase=seed * 0.51,
    )
    return [root, top_obj]


def build_pen_holder_and_pens(col, mats):
    """接待台/笔筒（+彩笔）：精细圆角镂空/磨砂金属笔筒 + 7 支形态各异的真实斜倚笔具。"""
    path = "接待台/笔筒"
    loc = (-0.803, 3.451, Z_RECEPTION)
    r_out = 0.0375  # 直径 75mm < 原 80mm
    r_in = 0.0345
    h_cup = 0.114
    z_floor = 0.0055

    mb_cup = MeshBuilder()
    # 1. 底部橡胶防滑底圈（贴 z = 0.750）
    foot_prof = [
        (0.0300, 0.0000),
        (0.0342, 0.0000),
        (0.0352, 0.0015),
        (0.0348, 0.0040),
    ]
    vf, ff = lathe_profile(foot_prof, segs=36, cap_bottom=True, cap_top=False)
    mb_cup.add_mesh(vf, ff, mats["rubber_blk"], smooth=True)

    # 2. 笔筒主体：底座实心杯托 + 8 根精致竖肋 + 中/顶金属加强圆环 + 圆润卷边口沿（透空微窗感且无穿模）
    # 下半段实壁筒（z = 0.0035 ~ 0.044）与上环（z = 0.098 ~ 0.114）完整内外双壁闭合
    lower_prof = [
        (0.0345, 0.0035),
        (r_out, 0.0075),
        (r_out, 0.0440),
        (r_out - 0.0005, 0.0460),
        (r_in, 0.0460),
        (r_in, z_floor + 0.0015),
        (r_in - 0.002, z_floor),
    ]
    vl, fl = lathe_profile(lower_prof, segs=40, cap_bottom=True, cap_top=True)
    mb_cup.add_mesh(vl, fl, mats["pen_holder"], smooth=True)

    # 顶部卷边加固圆环（z = 0.098 ~ 0.114）
    upper_prof = [
        (r_in, 0.0985),
        (r_out, 0.0985),
        (r_out + 0.0012, 0.1110),
        (r_out + 0.0008, 0.1135),
        (r_out - 0.0012, 0.1142),
        (r_in - 0.0005, 0.1130),
        (r_in, 0.1100),
        (r_in, 0.0985),
    ]
    vu, fu = lathe_profile(upper_prof, segs=40, cap_bottom=False, cap_top=False)
    mb_cup.add_mesh(vu, fu, mats["pen_holder"], smooth=True)

    # 中部装饰细加强环（z = 0.070 ~ 0.075）
    mid_prof = [
        (r_in + 0.0003, 0.0700),
        (r_out + 0.0003, 0.0700),
        (r_out + 0.0003, 0.0748),
        (r_in + 0.0003, 0.0748),
        (r_in + 0.0003, 0.0700),
    ]
    vm, fm = lathe_profile(mid_prof, segs=40, cap_bottom=False, cap_top=False)
    mb_cup.add_mesh(vm, fm, mats["pen_holder"], smooth=True)

    # 12 根均匀分布的竖向镂空圆角肋柱连接下筒与上环（既体现金属镂空笔筒质感，又杜绝任何笔具穿出）
    r_rib = 0.5 * (r_in + r_out)
    for k in range(12):
        ang = 2.0 * pi * k / 12.0
        pts = [
            (r_rib * cos(ang), r_rib * sin(ang), 0.044),
            (r_rib * cos(ang), r_rib * sin(ang), 0.100),
        ]
        v_r, f_r = sweep_tube(pts, 0.0016, segs=8, closed_ends=True)
        mb_cup.add_mesh(v_r, f_r, mats["pen_holder"], smooth=True)

    root = link_obj(col, "笔筒", mb_cup.to_mesh("杂物 · 笔筒"), path, loc=loc)

    # 3. 子对象：7 支形态各异的真实笔具（精确几何约束：笔底落于内底面 z_floor+0.5mm，筒口处严格留在 r_in - r_pen - 1.5mm 内）
    mb_pens = MeshBuilder()
    # (方位角 deg, 底端半径 m, 筒口偏移角 deg, 笔长 m, 笔半径 m, 笔杆材质, 风格)
    pen_specs = [
        (15.0, 0.014, 195.0, 0.148, 0.0044, "pen_red", "click"),
        (68.0, 0.015, 250.0, 0.142, 0.0042, "pen_blue", "click"),
        (122.0, 0.013, 305.0, 0.152, 0.0046, "pen_black", "click"),
        (175.0, 0.016, 355.0, 0.136, 0.0056, "pen_amber", "marker"),
        (228.0, 0.014, 48.0, 0.145, 0.0050, "pen_teal", "marker"),
        (280.0, 0.015, 98.0, 0.144, 0.0043, "pen_white", "click"),
        (330.0, 0.005, 140.0, 0.150, 0.0041, "ss", "click"),
    ]
    z_bot_pen = z_floor + 0.0006
    for idx_p, (a_bot_deg, r_bot, a_top_deg, plen, prad, mkey, style) in enumerate(pen_specs):
        a_b = radians(a_bot_deg)
        a_t = radians(a_top_deg)
        # 笔在筒口 z = h_cup 处靠向内壁，留出笔夹与安全余量（r_rim <= r_in - prad - 0.0038）
        r_rim = min(0.0245, r_in - prad - 0.0042)
        p_bot = V((r_bot * cos(a_b), r_bot * sin(a_b), z_bot_pen))
        p_rim = V((r_rim * cos(a_t), r_rim * sin(a_t), h_cup))
        axis = (p_rim - p_bot).normalized()
        # 校验笔尖圆锥下沿不穿透内底
        quat = V((0.0, 0.0, 1.0)).rotation_difference(axis)
        mat_p = Matrix.Translation(p_bot) @ quat.to_matrix().to_4x4()
        grip_m = mats["rubber_blk"] if style == "click" else mats[mkey]
        metal_m = mats["chrome"] if idx_p % 2 == 0 else mats["ss"]
        add_pen_to_builder(mb_pens, mats[mkey], grip_m, metal_m,
                           length=plen, radius=prad, transform_mat=mat_p, style=style)

    pens_obj = link_obj(col, "笔筒 · 彩笔", mb_pens.to_mesh("杂物 · 笔筒彩笔"),
                        f"{path}/彩笔", loc=(0.0, 0.0, 0.0), parent=root)
    return [root, pens_obj]


# =============================================================================
# 六、纸巾盒、亚克力立牌、收纳盒、文件箱、礼盒、白板与垃圾桶
# =============================================================================


def build_tissue_box(col, mats, name, path, loc, size_xyz, body_mat, trim_mat, seed=11):
    """长桌纸巾盒 & 茶几纸巾盒：软包鼓胀圆角纸巾盒 + 顶部椭圆抽取口 + 2 片自然褶皱拉出薄柔抽纸。"""
    sx, sy, sz = size_xyz
    # 盒体高度占原总高约 58%，其余高度留给自然挺立舒展的抽纸
    box_h = min(0.082, sz * 0.60)
    hx, hy = sx * 0.49, sy * 0.49
    mb = MeshBuilder()

    # 1. 圆润微鼓的软包抽纸主体（用多层放样做出中段柔和鼓胀感与压边折缝）
    levels = [
        (0.0000, hx * 0.94, hy * 0.92, 0.012),
        (0.0040, hx * 0.99, hy * 0.97, 0.014),
        (box_h * 0.35, hx * 1.01, hy * 1.01, 0.016),
        (box_h * 0.72, hx * 1.00, hy * 1.00, 0.016),
        (box_h * 0.93, hx * 0.96, hy * 0.94, 0.014),
        (box_h, hx * 0.89, hy * 0.86, 0.012),
    ]
    ref_m = len(rounded_rect_ring(hx, hy, 0.014, n_arc=5))
    rings = []
    for z, lx, ly, lr in levels:
        pts = rounded_rect_ring(lx, ly, lr, n_arc=5)
        if len(pts) != ref_m:
            base = rounded_rect_ring(hx, hy, 0.014, n_arc=5)
            pts = np.column_stack((base[:, 0] * (lx / hx), base[:, 1] * (ly / hy)))  # 按比例缩放圆角环保证每层顶点数统一
        rings.append(np.column_stack((pts[:, 0], pts[:, 1], np.full(len(pts), z))))  # 拼接软包轮廓 XY 与当前层高 Z
    vb, fb = loft_rings(rings, cap_bottom=True, cap_top=True)
    mb.add_mesh(vb, fb, body_mat, smooth=True)

    # 2. 左右两端软包热压封边翼片（实拍中典型的抽纸袋两侧压边折痕）
    for side in (-1.0, 1.0):
        v_s, f_s = rounded_box(0.0035, hy * 0.78, box_h * 0.34, box_h * 0.62,
                               r_xy=0.0015, bevel_z=0.001, offset=(side * (hx * 0.985), 0.0, 0.0))
        mb.add_mesh(v_s, f_s, trim_mat, smooth=True)

    # 3. 顶部椭圆抽取口边框（带光滑椭圆凹槽与内衬黑影槽）
    ang = np.linspace(0.0, 2.0 * pi, 32, endpoint=False)  # 采样顶部椭圆抽取口周向角
    ex, ey = hx * 0.56, hy * 0.24
    # 椭圆滚边环
    el_pts = np.column_stack((ex * np.cos(ang), ey * np.sin(ang), np.full(32, box_h + 0.0005)))  # 计算椭圆抽取口边框中心轨迹
    v_el, f_el = sweep_tube(np.vstack((el_pts, el_pts[:1])), 0.0022, segs=8, closed_ends=False)  # 闭合椭圆口滚边管
    mb.add_mesh(v_el, f_el, trim_mat, smooth=True)
    # 抽取口深色开口内底面
    slot_rings = [
        np.column_stack((ex * 0.90 * np.cos(ang), ey * 0.85 * np.sin(ang), np.full(32, box_h + 0.0002))),  # 椭圆槽上沿内环
        np.column_stack((ex * 0.86 * np.cos(ang), ey * 0.80 * np.sin(ang), np.full(32, box_h + 0.0014))),  # 椭圆槽微凸内口
    ]
    vs_sl, fs_sl = loft_rings(slot_rings, cap_bottom=False, cap_top=True)
    mb.add_mesh(vs_sl, fs_sl, mats["pp_blk"], smooth=True)

    # 4. 2 片自然褶皱拉出的薄柔抽纸（S 形舒展 + 波浪垂褶 + 真实 0.45mm 薄实体）
    avail_h = max(0.042, sz - box_h - 0.004)
    tissue_configs = [
        (avail_h * 0.95, 0.016, 0.000, 1.0, seed * 0.7),
        (avail_h * 0.66, -0.014, 0.005, -0.85, seed * 1.3 + 2.1),
    ]
    for th, lean_y, shift_x, bend_dir, ph in tissue_configs:
        nu, nv = 12, 10
        us = np.linspace(-1.0, 1.0, nu + 1)  # 抽纸宽向参数 [-1, 1]
        vs = np.linspace(0.0, 1.0, nv + 1)  # 抽纸从抽取口向上拉出的高度参数 [0, 1]
        uu, vv = np.meshgrid(us, vs, indexing="ij")  # 构造抽纸参数网格 (nu+1, nv+1)
        # 底部束窄卡入椭圆口，上部自然展开呈柔和扇形
        width_scale = (0.38 + 0.62 * (vv ** 0.65)) * (ex * 1.08)
        tx = shift_x + uu * width_scale + 0.006 * np.sin(vv * pi + ph) * vv  # 抽纸横向扇形展开叠加轻度漂移
        # 柔顺 S 形翻垂与纵向褶皱
        ripple = 0.0045 * np.sin(uu * 4.4 + ph) * (vv ** 1.1)  # 沿纸幅宽向生成柔和纵褶
        ty = lean_y * (vv ** 1.45) + bend_dir * 0.008 * np.sin(vv * pi * 1.15) + ripple  # 纸片顺垂 S 型曲线叠加褶皱
        # 顶端呈自然不规则斜角尖（经典三角拉出抽纸形态）
        peak_env = 1.0 - 0.34 * ((uu - 0.22 * bend_dir) ** 2)  # 抛物线轮廓塑造非对称抽纸角尖
        tz = box_h + 0.0006 + th * vv * np.clip(peak_env, 0.52, 1.05)  # 计算抽纸曲面高度并截断防止低陷

        # 沿 Y 方向偏移 0.45mm 构造双面闭合薄抽纸实体
        thick = 0.00045
        p_front = np.column_stack((tx.ravel(), (ty + thick * 0.5).ravel(), tz.ravel()))  # 展平抽纸正面顶点矩阵
        p_back = np.column_stack((tx.ravel(), (ty - thick * 0.5).ravel(), tz.ravel()))  # 展平抽纸背面顶点矩阵
        vt = np.vstack((p_front, p_back))  # 纵向堆叠正背面顶点构成闭合薄片
        ng_t = (nu + 1) * (nv + 1)
        ft = []

        def fid(i, j):
            return i * (nv + 1) + j

        def bid(i, j):
            return ng_t + i * (nv + 1) + j

        for i in range(nu):
            for j in range(nv):
                ft.append((fid(i, j), fid(i + 1, j), fid(i + 1, j + 1), fid(i, j + 1)))
                ft.append((bid(i, j), bid(i, j + 1), bid(i + 1, j + 1), bid(i + 1, j)))
        for i in range(nu):
            ft.append((bid(i, 0), bid(i + 1, 0), fid(i + 1, 0), fid(i, 0)))
            ft.append((bid(i + 1, nv), bid(i, nv), fid(i, nv), fid(i + 1, nv)))
        for j in range(nv):
            ft.append((bid(nu, j), bid(nu, j + 1), fid(nu, j + 1), fid(nu, j)))
            ft.append((bid(0, j + 1), bid(0, j), fid(0, j), fid(0, j + 1)))
        mb.add_mesh(vt, ft, mats["tissue_paper"], smooth=True)

    return [link_obj(col, name, mb.to_mesh(f"杂物 · {name}"), path, loc=loc)]


def build_reception_sign(col, mats):
    """接待台/接待立牌（+图面）：透明亚克力 T 型倒角底托 + 双层透明插片 + 内夹深蓝印刷立牌纸。"""
    path = "接待台/接待立牌"
    loc = (-0.66, 2.95, Z_RECEPTION)
    # 原 bbox: x[-0.74,-0.58], y[2.86,3.04], z[0.75,0.9435]；图面在 x=-0.647, y[2.8735,3.0065], z[0.826,0.936]
    mb_acr = MeshBuilder()

    # 1. 透明亚克力 6mm 厚倒角 T 型底托（贴 z = 0.750，宽 116mm × 长 164mm，严守原 160×180mm 内）
    v_base, f_base = rounded_box(0.056, 0.080, 0.0000, 0.0060, r_xy=0.006, bevel_z=0.0014)
    mb_acr.add_mesh(v_base, f_base, mats["acrylic"], smooth=True)

    # 2. 底托中央加强卡槽颈（z = 0.006 ~ 0.020）
    v_neck, f_neck = rounded_box(0.014, 0.076, 0.0055, 0.0185, r_xy=0.003, bevel_z=0.0010, offset=(0.008, -0.005, 0.0))
    mb_acr.add_mesh(v_neck, f_neck, mats["acrylic"], smooth=True)

    # 3. 双层透明亚克力立板插片（前片 x=+0.0145~+0.0172，后片 x=+0.0088~+0.0115，中间夹住立牌纸，顶部圆弧连接）
    # 前透明保护板（覆盖印刷图面外侧，阴影穿透材质不会遮暗文字）
    v_fp, f_fp = rounded_box(0.0013, 0.074, 0.016, 0.192, r_xy=0.0006, bevel_z=0.0008, offset=(0.0156, -0.008, 0.0))
    mb_acr.add_mesh(v_fp, f_fp, mats["acrylic"], smooth=True)
    # 后透明背板
    v_bp, f_bp = rounded_box(0.0013, 0.074, 0.016, 0.192, r_xy=0.0006, bevel_z=0.0008, offset=(0.0094, -0.008, 0.0))
    mb_acr.add_mesh(v_bp, f_bp, mats["acrylic"], smooth=True)
    # 顶部弯折圆弧连接脊（构成真实对折亚克力插套）
    v_top, f_top = rounded_box(0.0044, 0.074, 0.1905, 0.1935, r_xy=0.0012, bevel_z=0.0008, offset=(0.0125, -0.008, 0.0))
    mb_acr.add_mesh(v_top, f_top, mats["acrylic"], smooth=True)

    # 4. 内部深蓝立牌硬卡纸芯（居中夹于两层亚克力间 x = +0.0112 ~ +0.0138，四周留 3mm 透明边）
    v_card, f_card = rounded_box(0.0012, 0.070, 0.019, 0.188, r_xy=0.0005, bevel_z=0.0004, offset=(0.0124, -0.008, 0.0))
    mb_acr.add_mesh(v_card, f_card, mats["card_blue"], smooth=True)

    root = link_obj(col, "接待立牌", mb_acr.to_mesh("杂物 · 接待立牌"), path, loc=loc)

    # 5. 子对象：接待立牌 · 图面（紧贴蓝卡 +X 表面 x=+0.0139，位于前亚克力内侧，完整保留原 notice UV）
    # 原图面：y in [2.8735, 3.0065] (相对 loc.y=2.95 为 [-0.0765, +0.0565])，z in [0.826, 0.936] (相对 0.75 为 [0.076, 0.186])
    mb_p = MeshBuilder(uv_name=UV_PRINT)
    x_face = 0.0139
    y0, y1 = -0.0765, 0.0565
    z0, z1 = 0.0760, 0.1860
    vp_rows = [[x_face, y0, z0], [x_face, y1, z0], [x_face, y1, z1], [x_face, y0, z1]]
    vp = np.array(vp_rows, dtype=np.float64)  # 构造面向 +X 的立牌印刷矩形四顶点坐标张量
    fp = [(0, 1, 2, 3)]
    uv_notice = [[
        (0.75464, 0.05296),
        (0.79321, 0.05296),
        (0.79321, 0.08800),
        (0.75464, 0.08800),
    ]]
    mb_p.add_mesh(vp, fp, mats["print_gloss"], smooth=False, uvs=uv_notice)
    face_obj = link_obj(col, "接待立牌 · 图面", mb_p.to_mesh("杂物 · 接待立牌图面"),
                        f"{path}/图面", loc=(0.0, 0.0, 0.0), parent=root)
    return [root, face_obj]


def build_blue_mat(col, mats):
    """桌面用品/蓝色维修垫：圆角防滑防静电硅胶垫（顶面精准锁在 z=0.7548 完美承托无线鼠标 01）。"""
    path = "桌面用品/蓝色维修垫"
    loc = (-1.43, 4.85, Z_ISLAND)
    mb = MeshBuilder()

    # 主体圆角胶垫（376×396mm，厚 4.7mm -> 顶面 0.75482 < 无线鼠标 01 底面 0.7550，保持 0.18mm 安全间隙）
    v, f = rounded_box(0.188, 0.198, 0.0000, 0.0047, r_xy=0.015, bevel_z=0.0012, n_arc=6)
    mb.add_mesh(v, f, mats["mat_blue"], smooth=True)

    # 四周细微防滑边缘滚筋（仅在最外沿 10mm 处微高 0.4mm，远离中心鼠标区 [-0.031..+0.031, -0.073..+0.033]）
    # 沿 +Y 边缘做一段小零件格条（避开鼠标与充电线）
    for gx in (-0.125, -0.042, 0.042, 0.125):
        v_g, f_g = rounded_box(0.034, 0.014, 0.0046, 0.0062, r_xy=0.003, bevel_z=0.0005, offset=(gx, 0.168, 0.0))
        mb.add_mesh(v_g, f_g, mats["mat_blue"], smooth=True)

    return [link_obj(col, "蓝色维修垫", mb.to_mesh("杂物 · 蓝色维修垫"), path, loc=loc)]


def build_white_storage_box(col, mats):
    """维修用品/白色收纳盒：乳白薄壁圆角收纳盒 + 咬合凹筋盒盖 + 两侧卡扣（贴 z=0.760）。"""
    path = "维修用品/白色收纳盒"
    loc = (-3.119, 4.531, Z_BENCH)
    # 原尺寸 235×164×120.5mm
    mb = MeshBuilder()

    # 1. 上宽下窄圆角薄壁箱体 (z = 0 ~ 104mm)
    v_b, f_b = hollow_rounded_box(
        hx_bot=0.104, hy_bot=0.070, hx_top=0.114, hy_top=0.078,
        z0=0.000, z1=0.105, wall=0.0035, floor_t=0.004, r_xy=0.012, n_arc=5, lip_out=0.0025
    )
    mb.add_mesh(v_b, f_b, mats["bin_white"], smooth=True)

    # 2. 咬合式圆角盒盖（覆盖口沿 z = 0.101 ~ 0.1195）
    v_l, f_l = rounded_box(0.117, 0.081, 0.102, 0.1185, r_xy=0.014, bevel_z=0.0025, n_arc=5)
    mb.add_mesh(v_l, f_l, mats["bin_lid"], smooth=True)
    # 盖顶防滑叠放加强凸框
    v_r, f_r = rounded_box(0.088, 0.056, 0.1180, 0.1202, r_xy=0.008, bevel_z=0.0008, n_arc=4)
    mb.add_mesh(v_r, f_r, mats["bin_white"], smooth=True)

    # 3. 两侧卡扣搭扣（±Y 短边外侧，严守原包围盒）
    for side in (-1.0, 1.0):
        v_cl, f_cl = rounded_box(0.022, 0.0035, 0.090, 0.111, r_xy=0.0015, bevel_z=0.0008,
                                 offset=(0.0, side * 0.0795, 0.0))
        mb.add_mesh(v_cl, f_cl, mats["bin_lid"], smooth=True)

    return [link_obj(col, "白色收纳盒", mb.to_mesh("杂物 · 白色收纳盒"), path, loc=loc)]


def build_stacked_bins(col, mats):
    """维修用品/收纳盒 01..04（+图面）：4 层咬合蓝灰圆角周转收纳盒（主动缩让 Y 避开鼠标垫穿模）。"""
    # 原 x: [-3.4955, -3.1945], y: [3.5055, 3.7805]；鼠标垫 y >= 3.7643
    # 将盒体收紧至 y in [3.508, 3.758]（中心 y = 3.633，半深 0.125m），彻底消除与鼠标垫的 6 面穿模！
    cx, cy = -3.345, 3.633
    hx, hy = 0.148, 0.124
    bin_h = 0.0778
    z_starts = [Z_BENCH + i * 0.0785 for i in range(4)]  # 每层净留 0.7mm 叠放微缝，零穿透又贴合
    bin_uvs = [
        (0.77710, 0.81567, 0.03562, 0.04641),
        (0.81909, 0.85767, 0.03562, 0.04641),
        (0.86108, 0.89966, 0.03562, 0.04641),
        (0.90308, 0.94165, 0.03562, 0.04641),
    ]
    created = []
    for i in range(4):
        idx = i + 1
        name = f"收纳盒 {idx:02d}"
        path = f"维修用品/{name}"
        loc = (cx, cy, z_starts[i])
        mb = MeshBuilder()

        # 1. 盒底定位防滑脚唇（贴底面 z = 0）+ 圆角薄壁盒身
        v_body, f_body = hollow_rounded_box(
            hx_bot=hx - 0.005, hy_bot=hy - 0.005, hx_top=hx, hy_top=hy,
            z0=0.000, z1=bin_h - 0.011, wall=0.0035, floor_t=0.0035, r_xy=0.009, n_arc=4, lip_out=0.0020
        )
        mb.add_mesh(v_body, f_body, mats["bin_blue"], smooth=True)

        # 2. 浅蓝咬合盒盖（含四边加强凸沿）
        v_lid, f_lid = rounded_box(hx + 0.0015, hy + 0.0015, bin_h - 0.013, bin_h,
                                   r_xy=0.010, bevel_z=0.0018, n_arc=4)
        mb.add_mesh(v_lid, f_lid, mats["bin_blue_lid"], smooth=True)

        # 3. 正面 (+X) 标签边框加强槽与两侧扣手加强筋
        v_fr, f_fr = rounded_box(0.0022, 0.062, 0.010, 0.055, r_xy=0.001, bevel_z=0.0005,
                                 offset=(hx - 0.001, 0.008, 0.0))
        mb.add_mesh(v_fr, f_fr, mats["bin_blue_lid"], smooth=True)
        for side in (-1.0, 1.0):
            v_rib, f_rib = rounded_box(0.036, 0.0028, 0.042, 0.058, r_xy=0.0012, bevel_z=0.0006,
                                       offset=(0.0, side * (hy - 0.0005), 0.0))
            mb.add_mesh(v_rib, f_rib, mats["bin_blue_lid"], smooth=True)

        root = link_obj(col, name, mb.to_mesh(f"杂物 · {name}"), path, loc=loc)
        created.append(root)

        # 4. 子对象：收纳盒正面印刷标签图面（保留原 bin0..bin3 UV）
        mb_p = MeshBuilder(uv_name=UV_PRINT)
        x_lbl = hx + 0.0016
        y0, y1 = -0.051, 0.067  # 中心对齐原 y=3.643（相对 cy=3.633 为 +0.010）
        z0, z1 = 0.012, 0.053
        vp_rows = [[x_lbl, y0, z0], [x_lbl, y1, z0], [x_lbl, y1, z1], [x_lbl, y0, z1]]
        vp = np.array(vp_rows, dtype=np.float64)  # 构造面向 +X 的收纳盒标签四顶点坐标张量
        u0, u1, v0, v1 = bin_uvs[i]
        mb_p.add_mesh(vp, [(0, 1, 2, 3)], mats["print_gloss"], smooth=False,
                      uvs=[[(u0, v0), (u1, v0), (u1, v1), (u0, v1)]])
        lbl_obj = link_obj(col, f"{name} · 图面", mb_p.to_mesh(f"杂物 · {name} · 图面"),
                           f"{path}/图面", loc=(0.0, 0.0, 0.0), parent=root)
        created.append(lbl_obj)

    return created


def build_reception_filebox(col, mats):
    """接待台/文件箱（+纸张）：蓝白套扣式复印纸文件箱 + 14 张错位微卷文件叠（避让上方充电头 z=0.882）。"""
    path = "接待台/文件箱"
    loc = (-0.51, 2.68, Z_RECEPTION)
    # 原 bbox: x[-0.62,-0.40], y[2.52,2.84], z[0.75,0.86]
    hx, hy, h_box = 0.106, 0.156, 0.1095
    mb = MeshBuilder()

    # 1. 乳白文件箱体（带圆角折边与底边加强，z = 0 ~ 0.107）
    v_b, f_b = rounded_box(hx, hy, 0.0000, h_box - 0.003, r_xy=0.005, bevel_z=0.0012, n_arc=4)
    mb.add_mesh(v_b, f_b, mats["filebox_white"], smooth=True)

    # 2. 蓝色套扣式顶盖（包覆上部 28mm，对齐实拍 MultiCopy 蓝盖复印纸箱）
    v_lid, f_lid = rounded_box(hx + 0.0025, hy + 0.0025, h_box - 0.028, h_box,
                               r_xy=0.006, bevel_z=0.0015, n_arc=4)
    mb.add_mesh(v_lid, f_lid, mats["filebox_blue"], smooth=True)

    # 3. 两侧抠手孔暗槽装饰（±X 侧面）
    for side in (-1.0, 1.0):
        v_h, f_h = rounded_box(0.0025, 0.036, 0.044, 0.062, r_xy=0.007, bevel_z=0.0006,
                               offset=(side * (hx - 0.0008), 0.0, 0.0))
        mb.add_mesh(v_h, f_h, mats["cover_board"], smooth=True)

    root = link_obj(col, "文件箱", mb.to_mesh("杂物 · 文件箱"), path, loc=loc)

    # 4. 子对象：文件箱 · 纸张（14 张错位微卷文件叠，位于箱盖上 z=0.110 ~ 0.1285，
    # 对应世界 z = 0.860 ~ 0.8785，严守在上方接待充电头 z=0.882 以下零穿模！）
    mb_p = MeshBuilder()
    # 局部压平区：接待充电头在世界 x[-0.568,-0.436], y[2.6165,2.6635]（相对箱心 (-0.51,2.68) 居中偏 -Y）
    add_paper_stack(
        mb_p, mats, count=14, w=0.156, h=0.214,
        z_start=0.0000, total_h=0.0172, base_yaw=radians(-10.3),
        seed=419, max_shift=0.0016, max_yaw_deg=1.4, max_curl=0.0011,
        flat_zone=(0.15, 0.85, 0.12, 0.58),
    )
    papers_obj = link_obj(col, "文件箱 · 纸张", mb_p.to_mesh("杂物 · 文件箱纸张"),
                          f"{path}/纸张", loc=(-0.006, 0.004, h_box + 0.0005), parent=root)
    return [root, papers_obj]


def build_gift_box(col, mats):
    """沙发区/茶几礼盒：天地盖牛皮硬卡礼盒 + 交叉绸面丝带 + 立体蝴蝶结，底面贴下隔板 z=0.170。"""
    path = "沙发区/茶几礼盒"
    loc = (-2.214, 3.32, Z_TABLE_SHELF)  # 修复原版 z=0.1685 嵌板问题，严格锁在 z=0.170
    hx, hy, h_box = 0.112, 0.122, 0.160
    mb = MeshBuilder()

    # 1. 礼盒底盒 (z = 0 ~ 156mm)
    v_b, f_b = rounded_box(hx, hy, 0.0000, h_box - 0.004, r_xy=0.005, bevel_z=0.0012, n_arc=4)
    mb.add_mesh(v_b, f_b, mats["gift_kraft"], smooth=True)

    # 2. 天地套盖 (z = 118 ~ 160mm，略外扩 2.5mm)
    v_lid, f_lid = rounded_box(hx + 0.0025, hy + 0.0025, h_box - 0.042, h_box,
                               r_xy=0.006, bevel_z=0.0015, n_arc=4)
    mb.add_mesh(v_lid, f_lid, mats["gift_kraft"], smooth=True)

    # 3. 十字交叉米白绸面丝带（紧贴盒壁外扩 0.8mm）
    rb_w = 0.011
    v_rx, f_rx = rounded_box(hx + 0.0034, rb_w, 0.0005, h_box + 0.0012, r_xy=0.001, bevel_z=0.0004)
    mb.add_mesh(v_rx, f_rx, mats["gift_ribbon"], smooth=True)
    v_ry, f_ry = rounded_box(rb_w, hy + 0.0034, 0.0005, h_box + 0.0015, r_xy=0.001, bevel_z=0.0004)
    mb.add_mesh(v_ry, f_ry, mats["gift_ribbon"], smooth=True)

    # 4. 顶部立体双环绸面蝴蝶结与双垂尾（总高 <= 0.180，距上层茶几底 z=0.390 有 40mm 充足净空）
    v_kn, f_kn = rounded_box(0.011, 0.011, h_box + 0.0008, h_box + 0.011, r_xy=0.004, bevel_z=0.002)
    mb.add_mesh(v_kn, f_kn, mats["gift_ribbon"], smooth=True)
    for side in (-1.0, 1.0):
        t = np.linspace(0.0, pi, 18)  # 采样蝴蝶结单翼环路的参数角
        bx = side * (0.006 + 0.036 * np.sin(t))  # 结翼横向展开距离
        by = 0.012 * np.cos(t)  # 结翼前后微错开形成立体圈宽
        bz = h_box + 0.006 + 0.012 * np.sin(t) * (1.0 - 0.25 * np.sin(t))  # 结翼自然拱起高度
        v_lp, f_lp = sweep_tube(np.column_stack((bx, by, bz)), 0.0042, segs=8, closed_ends=True)  # 组合蝴蝶结单环三维点阵
        mb.add_mesh(v_lp, f_lp, mats["gift_ribbon"], smooth=True)
        # 丝带垂尾
        tail_pts = [
            (side * 0.006, 0.006, h_box + 0.005),
            (side * 0.024, 0.020, h_box + 0.003),
            (side * 0.044, 0.034, h_box + 0.002),
        ]
        v_tl, f_tl = sweep_tube(tail_pts, 0.0032, segs=6, closed_ends=True)
        mb.add_mesh(v_tl, f_tl, mats["gift_ribbon"], smooth=True)

    return [link_obj(col, "茶几礼盒", mb.to_mesh("杂物 · 茶几礼盒"), path, loc=loc)]


def build_trash_bin(col, mats):
    """接待台/垃圾桶：磨砂黑圆锥敞口垃圾桶（真实双壁、外翻卷沿、底圈防滑，贴地 z=0.000）。"""
    path = "接待台/垃圾桶"
    loc = (-1.12, 3.72, Z_FLOOR)
    # 原 bbox: 260×247.3×280mm，外径收至 244mm、高 280mm，完全留在原包围盒内
    mb = MeshBuilder()
    bin_prof = [
        # 底面内凹圈 + 外底圈稳贴 z = 0.000
        (0.0880, 0.0045),
        (0.0920, 0.0000),
        (0.0975, 0.0000),
        (0.1000, 0.0040),
        # 外壁上扩 + 加强腰线微棱
        (0.1095, 0.1400),
        (0.1112, 0.1440),
        (0.1105, 0.1480),
        (0.1190, 0.2640),
        # 顶部外翻圆润卷边桶沿
        (0.1225, 0.2700),
        (0.1230, 0.2770),
        (0.1205, 0.2800),
        (0.1165, 0.2795),
        (0.1155, 0.2740),
        # 内壁顺滑下收至内底面 (z = 0.0085)
        (0.1060, 0.1440),
        (0.0940, 0.0110),
        (0.0900, 0.0085),
    ]
    v, f = lathe_profile(bin_prof, segs=48, cap_bottom=True, cap_top=True)
    mb.add_mesh(v, f, mats["trash_blk"], smooth=True)
    return [link_obj(col, "垃圾桶", mb.to_mesh("杂物 · 垃圾桶"), path, loc=loc)]


def build_bench_whiteboard(col, mats):
    """维修用品/台面背板：带银铝圆角框、四角护套、顶部提手与避让笔槽的小白板（底端贴 z=0.760）。"""
    path = "维修用品/台面背板"
    # 原 bbox: x[-3.559, -3.530], y[3.9005, 4.5195], z[0.77, 1.244]
    # 将板体放在 x=-3.547（厚 18mm -> x in [-3.556, -3.538]，与桌扇 wmin.x=-3.532 净距 6mm！）
    # 底端护角稳稳立在维修台面 z=0.760，顶框与提手总高 0.483m -> z=1.243 <= 原 1.244
    loc = (-3.547, 4.210, Z_BENCH)
    half_y = 0.307  # 宽 614mm
    frame_h = 0.456  # 框顶 z = 0.456，上方 27mm 留给顶部便携提手
    frame_t = 0.018  # 铝框厚度（X 向 ±9mm）
    bar_w = 0.016  # 铝框正面边框宽
    mb = MeshBuilder()

    # 1. 白板漆面核心板（面向 +X）
    v_wb, f_wb = rounded_box(0.0045, half_y - bar_w * 0.6, bar_w * 0.6, frame_h - bar_w * 0.6,
                             r_xy=0.002, bevel_z=0.0005, offset=(0.001, 0.0, 0.0))
    mb.add_mesh(v_wb, f_wb, mats["wb_face"], smooth=True)

    # 2. 银色拉丝铝合金四边框（避开四角护套区）
    # 上下横框
    for z0, z1 in [(0.0015, bar_w), (frame_h - bar_w, frame_h)]:
        v_h, f_h = rounded_box(frame_t * 0.5, half_y - 0.020, z0, z1, r_xy=0.0025, bevel_z=0.001)
        mb.add_mesh(v_h, f_h, mats["alu"], smooth=True)
    # 左右竖框
    for side in (-1.0, 1.0):
        v_s, f_s = rounded_box(frame_t * 0.5, bar_w * 0.5, 0.020, frame_h - 0.020,
                               r_xy=0.0025, bevel_z=0.001, offset=(0.0, side * (half_y - bar_w * 0.5), 0.0))
        mb.add_mesh(v_s, f_s, mats["alu"], smooth=True)

    # 3. 四角浅灰圆角 ABS 护角包头（底端两只精确贴 z = 0.000 即台面 z = 0.760！）
    for sy in (-1.0, 1.0):
        for z_bot, z_top in [(0.0000, 0.024), (frame_h - 0.024, frame_h + 0.001)]:
            v_c, f_c = rounded_box(frame_t * 0.54, 0.013, z_bot, z_top, r_xy=0.0045, bevel_z=0.0015,
                                   offset=(0.0, sy * (half_y - 0.0115), 0.0))
            mb.add_mesh(v_c, f_c, mats["wb_corner"], smooth=True)

    # 4. 顶部中央拱形便携提手（实拍可见，不突出 +X，最高至 0.482m）
    t_h = np.linspace(0.0, pi, 18)  # 采样小白板顶部提手拱弧角度
    hy_pts = 0.058 * np.cos(t_h)  # 提手跨距 116mm
    hz_pts = frame_h - 0.002 + 0.024 * (np.sin(t_h) ** 0.72)  # 提手平顶拱形轮廓高度
    hx_pts = np.zeros_like(t_h)  # 提手居中于白板厚度平面 X=0
    v_hd, f_hd = sweep_tube(np.column_stack((hx_pts, hy_pts, hz_pts)), 0.0042, segs=10, closed_ends=True)  # 合成提手三维路径点阵
    mb.add_mesh(v_hd, f_hd, mats["wb_corner"], smooth=True)

    # 5. 右下段铝合金浅笔槽（位于 y 相对 [+0.01, +0.26] -> 世界 y[4.22, 4.47]，避开桌扇 y<=4.1555，
    # 向 +X 伸出 22mm 至世界 x=-3.516，距维修表单 A x=-3.438 仍有 78mm 安全余量！）
    tray_yc = 0.135
    v_tr, f_tr = rounded_box(0.013, 0.120, 0.010, 0.0155, r_xy=0.002, bevel_z=0.0008, offset=(0.018, tray_yc, 0.0))
    mb.add_mesh(v_tr, f_tr, mats["alu"], smooth=True)
    # 笔槽前挡沿
    v_lip, f_lip = rounded_box(0.0022, 0.120, 0.014, 0.024, r_xy=0.001, bevel_z=0.0006, offset=(0.029, tray_yc, 0.0))
    mb.add_mesh(v_lip, f_lip, mats["alu"], smooth=True)
    # 槽内横放一支白板笔
    marker_mat = (Matrix.Translation(V((0.020, tray_yc - 0.068, 0.0215)))
                  @ Euler((-pi / 2.0, 0.0, 0.0), "XYZ").to_matrix().to_4x4())
    add_pen_to_builder(mb, mats["pen_black"], mats["pen_white"], mats["ss"],
                       length=0.132, radius=0.0054, transform_mat=marker_mat, style="marker")

    return [link_obj(col, "台面背板", mb.to_mesh("杂物 · 小白板"), path, loc=loc)]


# =============================================================================
# 七、走查相机 62–65 与主入口 apply() / main()
# =============================================================================


def add_closeup_cameras(scene):
    """新增 62–65 号走查相机并绑定到 timeline_markers，严禁触碰原 1–48 号相机。"""
    cam_col = bpy.data.collections.get("走查相机")
    if cam_col is None:
        cam_col = scene.camera.users_collection[0] if scene.camera else scene.collection

    scene.frame_end = max(scene.frame_end, 65)
    added = 0
    for frame, label, eye, aim, lens, fstop in CAMERAS:
        title = f"{frame} · {label}"
        # 若已有同帧 marker 先清理同名旧项以支持幂等
        for mk in list(scene.timeline_markers):
            if mk.frame == frame and mk.name == title:
                scene.timeline_markers.remove(mk)
        old_cam = bpy.data.objects.get(title)
        if old_cam is not None:
            bpy.data.objects.remove(old_cam, do_unlink=True)

        cdata = bpy.data.cameras.new(title)
        cam = bpy.data.objects.new(title, cdata)
        cam_col.objects.link(cam)
        cam.location = V(eye)
        ray = V(aim) - V(eye)
        cam.rotation_euler = ray.to_track_quat("-Z", "Y").to_euler()
        cam["视轴目标"] = list(aim)
        cdata.lens = lens
        cdata.clip_start = 0.01
        cdata.dof.use_dof = True
        cdata.dof.aperture_fstop = fstop
        cdata.dof.focus_distance = ray.length
        scene.timeline_markers.new(title, frame=frame).camera = cam
        added += 1
    return added


def _remove_exclusive_objects(scene):
    """仅移除独占集合内的既有占位对象，严禁触碰任何其他对象。"""
    to_remove = [o for o in scene.objects if o.get(PATH_KEY) in EXCLUSIVE_PATHS]
    removed = len(to_remove)
    for o in to_remove:
        bpy.data.objects.remove(o, do_unlink=True)
    return removed


def apply(scene, maps_dir=None, add_cameras=True) -> dict:
    """在当前场景原地替换所有 M4 桌面杂物为精细模型，返回精简统计字典。"""
    del maps_dir  # 全部贴图直接只读复用已打包的 prints.png 与启林 37 节点组

    prints_img = bpy.data.images.get("prints.png")
    if prints_img is None:
        fallback = Path(__file__).resolve().parent / "prints.png"
        if fallback.exists():
            prints_img = bpy.data.images.load(str(fallback))
            prints_img.pack()
        else:
            raise FileNotFoundError("未找到 prints.png 贴图资源")

    cols = {
        k: bpy.data.collections.get(k)
        for k in ("桌面用品", "接待台", "沙发区", "维修用品")
    }
    missing = [k for k, v in cols.items() if v is None]
    if missing:
        raise ValueError(f"基线工程缺少必需集合: {missing}")

    removed_count = _remove_exclusive_objects(scene)
    bank = MaterialBank()
    mats = init_materials(bank, prints_img)
    form_uv = uv_quad_from_bounds(0.32007, 0.39087, 0.21067, 0.28538)

    created = []
    # 1. 桌面用品（四拼工作岛，z = 0.750）
    c_desk = cols["桌面用品"]
    created += build_thermos_mug(c_desk, mats)
    created += build_water_bottle(c_desk, mats, 1, (-1.236, 6.898, Z_ISLAND), 0.62, mats["cap_green"])
    created += build_water_bottle(c_desk, mats, 2, (-1.958, 5.958, Z_ISLAND), 0.48, mats["cap_white"])
    created += build_tissue_box(c_desk, mats, "长桌纸巾盒", "桌面用品/长桌纸巾盒",
                                (-1.936, 6.818, Z_ISLAND), (0.204, 0.124, 0.136),
                                mats["tissue_peri"], mats["tissue_navy"], seed=17)
    created += build_memo_pad(c_desk, mats)
    created += build_notebook_with_coils(c_desk, mats, "登记本 01", "桌面用品/登记本 01",
                                         (-2.01, 6.43, Z_ISLAND), yaw_deg=6.3, seed=51,
                                         with_print_child=True, print_uv=form_uv, pen_color_key="pen_blue")
    created += build_notebook_with_coils(c_desk, mats, "登记本 02", "桌面用品/登记本 02",
                                         (-2.19, 5.15, Z_ISLAND), yaw_deg=-9.2, seed=67,
                                         with_print_child=True, print_uv=form_uv, pen_color_key="pen_black")
    created += build_blue_mat(c_desk, mats)

    # 2. 接待台（接待桌 z = 0.750，地坪 z = 0.000）
    c_rec = cols["接待台"]
    created += build_pen_holder_and_pens(c_rec, mats)
    created += build_reception_register(c_rec, mats)
    created += build_reception_filebox(c_rec, mats)
    created += build_reception_sign(c_rec, mats)
    created += build_trash_bin(c_rec, mats)

    # 3. 沙发区（茶几顶面 z = 0.430，下隔板 z = 0.170）
    c_sofa = cols["沙发区"]
    created += build_tissue_box(c_sofa, mats, "茶几纸巾盒", "沙发区/茶几纸巾盒",
                                (-1.82, 3.28, Z_TABLE_TOP), (0.158, 0.118, 0.134),
                                mats["tissue_shell"], mats["tissue_navy"], seed=29)
    created += build_notebook_with_coils(c_sofa, mats, "茶几记录本", "沙发区/茶几记录本",
                                         (-2.11, 3.173, Z_TABLE_TOP), yaw_deg=10.3, seed=83,
                                         with_print_child=False, pen_color_key="pen_red")
    created += build_gift_box(c_sofa, mats)

    # 4. 维修用品（维修台面 z = 0.760）
    c_bench = cols["维修用品"]
    created += build_consumable_bottle(c_bench, mats, 1, (-3.150, 4.124, Z_BENCH),
                                       mats["chem_red"], mats["nozzle_white"], mats["label_matte"], kind="dropper")
    created += build_consumable_bottle(c_bench, mats, 2, (-3.456, 4.652, Z_BENCH),
                                       mats["chem_yellow"], mats["chem_red"], mats["label_blue"], kind="flipcap")
    created += build_consumable_bottle(c_bench, mats, 3, (-3.465, 5.712, Z_BENCH),
                                       mats["chem_green"], mats["nozzle_white"], mats["label_matte"], kind="spray")
    # 维修表单 A/B：根据原图面顶点计算精确 top_yaw_rad
    yaw_a = atan2(4.4003 - 4.2418, -3.2053 - (-3.1830))  # 约 +98.0°
    yaw_b = atan2(6.9130 - 6.7530, -3.0228 - (-3.0182))  # 约 +91.6°
    created += build_repair_form_stack(c_bench, mats, "A", (-3.2988, 4.3193, Z_BENCH),
                                       total_h=0.1440, n_sheets=22, base_yaw_deg=12.8,
                                       print_uv=form_uv, top_yaw_rad=yaw_a, seed=503)
    created += build_repair_form_stack(c_bench, mats, "B", (-3.1337, 6.8228, Z_BENCH),
                                       total_h=0.0670, n_sheets=16, base_yaw_deg=4.3,
                                       print_uv=form_uv, top_yaw_rad=yaw_b, seed=607)
    created += build_white_storage_box(c_bench, mats)
    created += build_stacked_bins(c_bench, mats)
    created += build_bench_whiteboard(c_bench, mats)

    cams_added = add_closeup_cameras(scene) if add_cameras else 0
    scene["桌面杂物版"] = True
    bpy.context.view_layer.update()

    total_verts = sum(len(o.data.vertices) for o in created if o.type == "MESH")
    total_polys = sum(len(o.data.polygons) for o in created if o.type == "MESH")
    return {
        "removed": removed_count,
        "created_objects": len(created),
        "created_materials": len(bank.created),
        "total_verts": total_verts,
        "total_polys": total_polys,
        "cameras_added": cams_added,
        "frame_end": scene.frame_end,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--no-cameras", action="store_true")
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    args = parser.parse_args(argv)

    target = args.out.resolve() / "Wushan-Zhanguan-DeskProps.blend"
    if target.exists():
        parser.error(f"拒绝覆盖已有工程文件，请指定新目录: {target}")

    stats = apply(bpy.context.scene, add_cameras=not args.no_cameras)
    target.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(target), compress=True)
    print("DESKPROPS_DONE:", stats)


if __name__ == "__main__":
    main()
