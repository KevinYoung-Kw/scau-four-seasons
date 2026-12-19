# SPDX-License-Identifier: GPL-3.0-only
"""启林 37 栋首层社区空间 · 门厅桶装水与测试工位简模精修模块。

原位精细化重建 5 类资产（共 10 个网格对象），严格保留既有「部件路径」自定义属性、
父子层级、集合归属与接地/贴墙关系，不触碰任何既有灯光、曝光、相机与台面高程：
1. 玄关/桶装水 A、B：双壁 18.9L PC 浅蓝半透水桶、三道环形加强筋、颈环与提手环、
   蓝色 PE 防尘密封盖、带弯月面的独立内部清水体（Cycles Is Shadow Ray 透光优化）。
2. 北墙展陈/壁挂大屏：65 寸窄边拉丝金属外框、底边红外接收与微暗待机指示位、
   微暗灰防眩光屏幕玻璃、阶梯散热背壳与紧贴北墙的重型 VESA 壁挂钢支架。
3. 测试工位/方凳 01..03：外撇圆角一体注塑 PP 塑料方凳、居中跑道形提手穿孔、
   四侧拱形镂空加厚翻边、坐底井字加强筋、腿间防滑横撑与接地防滑橡胶脚垫。
4. 测试工位/机箱纸箱及包装贴：微倒角瓦楞纸箱、顶部对折摇盖中缝与内盖、
   跨缝反光 BOPP 封箱胶带、两侧内凹搬运扣手槽，以及内存生成并打包的匿名物流规格贴。
5. 测试工位/白色机箱及前面板：ATX 中塔磨砂冷白烤漆钢板机身、可拆侧板拼缝与手拧螺丝、
   顶部与背部散热/IO/PCIe 结构、防滑脚垫，以及立体光驱位/IO 按键接口/进风格栅前面板。
"""

from math import cos, pi, radians, sin, sqrt, tau

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector
import numpy as np

PATH_KEY = "部件路径"
MAT_PREFIX = "厅位 · "
LABEL_IMG_NAME = "foyer_carton_label.png"


# ---------------------------------------------------------------------------
# 1. 通用网格构建器（支持多材质槽、UV、逐面平滑与合法性校验）
# ---------------------------------------------------------------------------


class MeshBuilder:
    """面向轻量精修的局部坐标系网格构建器。"""

    def __init__(self, name: str):
        self.name = name
        self.verts: list[tuple[float, float, float]] = []
        self.faces: list[tuple[int, ...]] = []
        self.mat_ids: list[int] = []
        self.smooths: list[bool] = []
        self.materials: list[bpy.types.Material] = []
        self._mat_map: dict[str, int] = {}
        self.face_uvs: dict[int, list[tuple[float, float]]] = {}

    def slot(self, mat: bpy.types.Material) -> int:
        idx = self._mat_map.get(mat.name)
        if idx is None:
            idx = len(self.materials)
            self.materials.append(mat)
            self._mat_map[mat.name] = idx
        return idx

    def add_raw(
        self,
        verts,
        faces,
        mat: bpy.types.Material,
        smooth: bool = True,
        uvs_per_face=None,
    ) -> int:
        base = len(self.verts)
        s = self.slot(mat)
        for v in verts:
            self.verts.append((float(v[0]), float(v[1]), float(v[2])))
        for idx, f in enumerate(faces):
            f_idx = len(self.faces)
            face_vids = tuple(base + int(i) for i in f)
            self.faces.append(face_vids)
            self.mat_ids.append(s)
            self.smooths.append(smooth)
            if uvs_per_face is not None:
                self.face_uvs[f_idx] = {vid: uv for vid, uv in zip(face_vids, uvs_per_face[idx])}
        return base

    def add_tube(
        self,
        points: list[Vector],
        radius: float,
        mat: bpy.types.Material,
        sides: int = 12,
        closed: bool = False,
        smooth: bool = True,
    ):
        """沿平滑空间点列无缝扫掠连续圆管（采用平行传输标架防扭曲与分段折角）。"""
        n_pts = len(points)
        if n_pts < 2:
            return
        tangents: list[Vector] = []
        for i in range(n_pts):
            if closed:
                p_prev = points[(i - 1) % n_pts]
                p_next = points[(i + 1) % n_pts]
                t = (p_next - p_prev)
            elif i == 0:
                t = points[1] - points[0]
            elif i == n_pts - 1:
                t = points[-1] - points[-2]
            else:
                t = points[i + 1] - points[i - 1]
            tangents.append(t.normalized() if t.length > 1e-8 else Vector((0.0, 0.0, 1.0)))

        # 初始化首节点正交法标架并逐点平行传输
        t0 = tangents[0]
        ref = Vector((0.0, 0.0, 1.0)) if abs(t0.z) < 0.9 else Vector((1.0, 0.0, 0.0))
        u_cur = ref.cross(t0).normalized()
        v_cur = t0.cross(u_cur).normalized()

        angles = np.linspace(0.0, tau, sides, endpoint=False)  # 生成圆管截面等分弧度向量
        ca = np.cos(angles)  # 截面圆周余弦分量
        sa = np.sin(angles)  # 截面圆周正弦分量

        rings = []
        for i in range(n_pts):
            ti = tangents[i]
            if i > 0:
                # 平行传输：将上一法向投影到当前切向的垂直平面
                u_proj = u_cur - ti * u_cur.dot(ti)
                if u_proj.length > 1e-7:
                    u_cur = u_proj.normalized()
                    v_cur = ti.cross(u_cur).normalized()
            pi_v = np.array([points[i].x, points[i].y, points[i].z], dtype=np.float64)  # 当前路径点坐标
            uv = np.array([u_cur.x, u_cur.y, u_cur.z], dtype=np.float64)  # 当前截面基向量 U
            vv = np.array([v_cur.x, v_cur.y, v_cur.z], dtype=np.float64)  # 当前截面基向量 V
            ring = pi_v[None, :] + radius * (ca[:, None] * uv[None, :] + sa[:, None] * vv[None, :])  # 广播展开当前圆管截面环
            rings.append(ring)

        verts = np.vstack(rings)  # 纵向堆叠所有扫掠截面圆环顶点
        faces = []
        seg_count = n_pts if closed else (n_pts - 1)
        for k in range(seg_count):
            k_next = (k + 1) % n_pts
            a0 = k * sides
            b0 = k_next * sides
            for j in range(sides):
                jn = (j + 1) % sides
                faces.append((a0 + j, a0 + jn, b0 + jn, b0 + j))
        if not closed:
            faces.append(tuple(range(sides - 1, -1, -1)))
            last0 = (n_pts - 1) * sides
            faces.append(tuple(range(last0, last0 + sides)))
        self.add_raw(verts.tolist(), faces, mat, smooth=smooth)

    def add_box(
        self,
        center,
        size,
        mat: bpy.types.Material,
        rot: Matrix | None = None,
        bevel: float = 0.0,
        segments: int = 2,
        smooth: bool = False,
    ):
        """添加局部坐标系下的长方体（支持几何倒角）。"""
        sx, sy, sz = float(size[0]), float(size[1]), float(size[2])
        c = Vector(center)
        r = rot if rot is not None else Matrix.Identity(3)

        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        for v in bm.verts:
            v.co.x *= sx
            v.co.y *= sy
            v.co.z *= sz
        if bevel > 1e-5:
            lim = min(bevel, sx * 0.44, sy * 0.44, sz * 0.44)
            bmesh.ops.bevel(
                bm,
                geom=list(bm.edges),
                offset=lim,
                segments=segments,
                profile=0.5,
                affect="EDGES",
                clamp_overlap=True,
            )
        bm.normal_update()
        verts = [c + r @ v.co for v in bm.verts]
        faces = [tuple(v.index for v in f.verts) for f in bm.faces]
        bm.free()
        self.add_raw(verts, faces, mat, smooth=smooth or bevel > 1e-5)

    def add_cylinder(
        self,
        p0,
        p1,
        r0: float,
        mat: bpy.types.Material,
        r1: float | None = None,
        sides: int = 20,
        cap0: bool = True,
        cap1: bool = True,
        smooth: bool = True,
    ):
        """在 p0 到 p1 之间生成平滑圆柱或圆台。"""
        a = Vector(p0)
        b = Vector(p1)
        d = b - a
        if d.length < 1e-7:
            return
        r1 = r0 if r1 is None else r1
        t = d.normalized()
        ref = Vector((0.0, 0.0, 1.0)) if abs(t.z) < 0.92 else Vector((0.0, 1.0, 0.0))
        u = ref.cross(t).normalized()
        v = t.cross(u).normalized()

        angles = np.linspace(0.0, tau, sides, endpoint=False)  # 生成圆周等分弧度向量
        ca = np.cos(angles)  # 计算圆周余弦分量
        sa = np.sin(angles)  # 计算圆周正弦分量
        uv = np.array([u.x, u.y, u.z], dtype=np.float64)  # 局部径向基向量 U
        vv = np.array([v.x, v.y, v.z], dtype=np.float64)  # 局部径向基向量 V
        av = np.array([a.x, a.y, a.z], dtype=np.float64)  # 起点坐标数组
        bv = np.array([b.x, b.y, b.z], dtype=np.float64)  # 终点坐标数组
        rdir = ca[:, None] * uv[None, :] + sa[:, None] * vv[None, :]  # 广播合成单位径向表 (sides, 3)
        ring0 = av[None, :] + r0 * rdir  # 起点圆环坐标
        ring1 = bv[None, :] + r1 * rdir  # 终点圆环坐标
        verts = np.vstack([ring0, ring1])  # 拼接双端圆环顶点矩阵

        faces = []
        for i in range(sides):
            j = (i + 1) % sides
            faces.append((i, j, sides + j, sides + i))
        if cap0 and r0 > 1e-6:
            faces.append(tuple(range(sides - 1, -1, -1)))
        if cap1 and r1 > 1e-6:
            faces.append(tuple(range(sides, 2 * sides)))
        self.add_raw(verts.tolist(), faces, mat, smooth=smooth)

    def add_lathe(
        self,
        profile: list[tuple[float, float]],
        mat: bpy.types.Material,
        sides: int = 48,
        center_xy: tuple[float, float] = (0.0, 0.0),
        cap_bottom: bool = False,
        cap_top: bool = False,
        closed_loop: bool = False,
        smooth: bool = True,
        radial_ripple: tuple[int, float] | None = None,
    ):
        """绕 Z 轴回转 profile=[(z, r), ...] 构造高精度回转体。"""
        cx, cy = center_xy
        angles = np.linspace(0.0, tau, sides, endpoint=False)  # 生成周向等分弧度序列
        ca = np.cos(angles)  # 周向余弦数组
        sa = np.sin(angles)  # 周向正弦数组
        if radial_ripple is not None:
            freq, amp = radial_ripple
            mod = 1.0 + amp * np.cos(angles * freq)  # 叠加周向防滑齿微起伏系数
        else:
            mod = np.ones(sides, dtype=np.float64)  # 生成全 1 径向恒定系数向量

        rings = []
        for z_val, r_val in profile:
            r_eff = max(float(r_val), 1e-4) * mod
            xs = cx + r_eff * ca
            ys = cy + r_eff * sa
            zs = np.full(sides, float(z_val), dtype=np.float64)  # 填充当前截面高度常数向量
            rings.append(np.column_stack([xs, ys, zs]))  # 按列组装当前圆环 N×3 顶点表

        verts = np.vstack(rings)  # 纵向堆叠全部截面圆环顶点矩阵
        n_rings = len(profile)
        faces = []
        limit = n_rings if closed_loop else (n_rings - 1)
        for k in range(limit):
            k_next = (k + 1) % n_rings
            a0 = k * sides
            b0 = k_next * sides
            for i in range(sides):
                j = (i + 1) % sides
                faces.append((a0 + i, a0 + j, b0 + j, b0 + i))

        if cap_bottom and not closed_loop:
            faces.append(tuple(range(sides - 1, -1, -1)))
        if cap_top and not closed_loop:
            top0 = (n_rings - 1) * sides
            faces.append(tuple(range(top0, top0 + sides)))

        self.add_raw(verts.tolist(), faces, mat, smooth=smooth)

    def add_rounded_rect_prism(
        self,
        center_xy: tuple[float, float],
        z0: float,
        z1: float,
        half_x: float,
        half_y: float,
        radius: float,
        mat: bpy.types.Material,
        corner_segs: int = 6,
        smooth: bool = True,
    ):
        """生成圆角矩形直棱柱（轴沿 Z）。"""
        ring2d = _rounded_rect_ring_2d(half_x, half_y, radius, corner_segs)
        cx, cy = center_xy
        n = len(ring2d)
        verts = [(cx + x, cy + y, z0) for x, y in ring2d] + [(cx + x, cy + y, z1) for x, y in ring2d]
        faces = []
        for i in range(n):
            j = (i + 1) % n
            faces.append((i, j, n + j, n + i))
        faces.append(tuple(range(n - 1, -1, -1)))
        faces.append(tuple(range(n, 2 * n)))
        self.add_raw(verts, faces, mat, smooth=smooth)

    def add_quad_uv(
        self,
        p00,
        p10,
        p11,
        p01,
        mat: bpy.types.Material,
        uvs=((0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)),
        smooth: bool = False,
    ):
        """添加带显式 UV 映射的单面四边形。"""
        self.add_raw([p00, p10, p11, p01], [(0, 1, 2, 3)], mat, smooth=smooth, uvs_per_face=[list(uvs)])

    def build_mesh(self, mesh_name: str) -> bpy.types.Mesh:
        mesh = bpy.data.meshes.new(mesh_name)
        mesh.from_pydata(self.verts, [], self.faces)
        for m in self.materials:
            mesh.materials.append(m)

        # 写入面材质索引与平滑标志，并用 bmesh 统一重算外法线
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bm.faces.ensure_lookup_table()
        for i, f in enumerate(bm.faces):
            f.material_index = self.mat_ids[i]
            f.smooth = self.smooths[i]
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

        if self.face_uvs:
            uv_layer = bm.loops.layers.uv.verify()
            for f_idx, vert_uv_map in self.face_uvs.items():
                if f_idx < len(bm.faces):
                    f = bm.faces[f_idx]
                    for loop in f.loops:
                        uv = vert_uv_map.get(loop.vert.index)
                        if uv is not None:
                            loop[uv_layer].uv = uv

        bm.to_mesh(mesh)
        bm.free()
        mesh.validate(clean_customdata=False)
        mesh.update()
        return mesh


def _rounded_rect_ring_2d(half_x: float, half_y: float, radius: float, corner_segs: int = 6) -> list[tuple[float, float]]:
    """按逆时针顺序生成圆角矩形外轮廓 2D 点列。"""
    r = min(radius, half_x * 0.92, half_y * 0.92)
    ix = half_x - r
    iy = half_y - r
    corners = [
        (ix, iy, 0.0, pi * 0.5),
        (-ix, iy, pi * 0.5, pi),
        (-ix, -iy, pi, pi * 1.5),
        (ix, -iy, pi * 1.5, tau),
    ]
    pts: list[tuple[float, float]] = []
    for cx, cy, a0, a1 in corners:
        for k in range(corner_segs + 1):
            a = a0 + (a1 - a0) * (k / corner_segs)
            pts.append((cx + r * cos(a), cy + r * sin(a)))
    return pts


def _rounded_rect_point_at_angle(theta: float, half_x: float, half_y: float, radius: float) -> tuple[float, float]:
    """按射线方位角 theta 精确求取圆角矩形边界点，便于内外圈一一对应放样。"""
    r = min(radius, half_x * 0.96, half_y * 0.96)
    dx = cos(theta)
    dy = sin(theta)
    ix = max(half_x - r, 1e-6)
    iy = max(half_y - r, 1e-6)

    # 先求射线与外接矩形的交点参数
    tx = (half_x / abs(dx)) if abs(dx) > 1e-9 else 1e9
    ty = (half_y / abs(dy)) if abs(dy) > 1e-9 else 1e9
    t_box = min(tx, ty)
    px = t_box * dx
    py = t_box * dy

    # 若落入圆角区，则改求射线与对应圆角圆弧的交点
    if abs(px) > ix and abs(py) > iy:
        cx = ix if dx >= 0.0 else -ix
        cy = iy if dy >= 0.0 else -iy
        b_coef = -(dx * cx + dy * cy)
        c_coef = cx * cx + cy * cy - r * r
        disc = max(b_coef * b_coef - c_coef, 0.0)
        t_arc = -b_coef + sqrt(disc)
        px = t_arc * dx
        py = t_arc * dy
    return (px, py)


# ---------------------------------------------------------------------------
# 2. 内存生成匿名纸箱物流/规格贴纸（纯 numpy 渲染并 .pack()，零外部路径依赖）
# ---------------------------------------------------------------------------


def _draw_rect(img: np.ndarray, x0: int, y0: int, x1: int, y1: int, color: tuple[float, float, float]):
    h, w, _ = img.shape
    xa, xb = max(0, min(w, x0)), max(0, min(w, x1))
    ya, yb = max(0, min(h, y0)), max(0, min(h, y1))
    if xb > xa and yb > ya:
        img[ya:yb, xa:xb, 0] = color[0]
        img[ya:yb, xa:xb, 1] = color[1]
        img[ya:yb, xa:xb, 2] = color[2]


def _draw_frame(img: np.ndarray, x0: int, y0: int, x1: int, y1: int, thick: int, color: tuple[float, float, float]):
    _draw_rect(img, x0, y0, x1, y0 + thick, color)
    _draw_rect(img, x0, y1 - thick, x1, y1, color)
    _draw_rect(img, x0, y0, x0 + thick, y1, color)
    _draw_rect(img, x1 - thick, y0, x1, y1, color)


def _draw_line(img: np.ndarray, x0: int, y0: int, x1: int, y1: int, thick: int, color: tuple[float, float, float]):
    steps = max(abs(x1 - x0), abs(y1 - y0), 1)
    xs = np.linspace(x0, x1, steps + 1)  # 插值直线段 X 像素采样点
    ys = np.linspace(y0, y1, steps + 1)  # 插值直线段 Y 像素采样点
    r = max(1, thick // 2)
    for x, y in zip(xs, ys):
        xi, yi = int(round(x)), int(round(y))
        _draw_rect(img, xi - r, yi - r, xi + r + 1, yi + r + 1, color)


def _build_packed_carton_label_image() -> bpy.types.Image:
    """在内存中绘制匿名工业硬件外箱规格/条码/搬运符号标签并打包进工程。"""
    existing = bpy.data.images.get(LABEL_IMG_NAME)
    if existing is not None:
        bpy.data.images.remove(existing)

    w, h = 512, 768
    rng = np.random.default_rng(202604)  # 初始化确定性随机数生成器用于纸张微噪点
    paper = np.ones((h, w, 4), dtype=np.float32)  # 创建 RGBA 浮点图像张量
    # 热敏不干胶淡米白底色并叠加轻微纸纹起伏
    noise = rng.uniform(-0.015, 0.015, size=(h, w)).astype(np.float32)  # 生成细微热敏纸底色随机起伏
    paper[:, :, 0] = np.clip(0.895 + noise, 0.0, 1.0)  # 写入 R 通道并截断到合法范围
    paper[:, :, 1] = np.clip(0.875 + noise, 0.0, 1.0)  # 写入 G 通道并截断到合法范围
    paper[:, :, 2] = np.clip(0.835 + noise, 0.0, 1.0)  # 写入 B 通道并截断到合法范围
    paper[:, :, 3] = 1.0

    ink = (0.09, 0.095, 0.105)
    muted = (0.32, 0.33, 0.35)
    accent = (0.14, 0.24, 0.42)

    # 外框与功能区隔线（图像坐标 y=0 在底部，y=h 在顶部）
    _draw_frame(paper, 22, 22, w - 22, h - 22, 5, ink)
    _draw_rect(paper, 24, h - 122, w - 24, h - 24, accent)
    # 顶部色块内的白色匿名规格条（模拟 "ATX CHASSIS / STD" 工业标头，无真实商标）
    _draw_rect(paper, 44, h - 94, 210, h - 68, (0.93, 0.93, 0.91))
    _draw_rect(paper, 44, h - 56, 152, h - 42, (0.82, 0.85, 0.90))
    _draw_rect(paper, 355, h - 96, 466, h - 46, (0.92, 0.91, 0.88))
    _draw_rect(paper, 368, h - 84, 453, h - 58, accent)

    # 中上部：参数表格框与模拟文字行块
    _draw_rect(paper, 24, h - 305, w - 24, h - 300, ink)
    _draw_rect(paper, 256, h - 300, 260, h - 122, ink)
    for row_i, y_bar in enumerate((h - 165, h - 205, h - 245, h - 285)):
        _draw_rect(paper, 42, y_bar, 118, y_bar + 12, muted)
        _draw_rect(paper, 130, y_bar, 232 - (row_i % 2) * 26, y_bar + 12, ink)
        _draw_rect(paper, 276, y_bar, 344, y_bar + 12, muted)
        _draw_rect(paper, 356, y_bar, 468 - ((row_i + 1) % 2) * 32, y_bar + 12, ink)

    # 中部：仿真一维条形码（宽窄黑白竖条组合）
    _draw_rect(paper, 24, h - 475, w - 24, h - 470, ink)
    x_cur = 46
    bar_pattern = [4, 2, 7, 3, 2, 6, 4, 2, 3, 8, 2, 4, 5, 2, 3, 6, 2, 4, 7, 2, 3, 5, 4, 2, 6, 3, 4, 2, 5, 3, 7, 2]
    for idx, bw in enumerate(bar_pattern):
        if x_cur + bw * 2 > w - 180:
            break
        if idx % 2 == 0:
            _draw_rect(paper, x_cur, h - 442, x_cur + bw * 2, h - 328, ink)
        x_cur += bw * 2 + 2
    # 条码下方数字占位细条
    for k in range(12):
        _draw_rect(paper, 52 + k * 22, h - 462, 64 + k * 22, h - 452, muted)

    # 中右侧：仿真二维码格阵
    qr_x0, qr_y0, cell = 352, h - 448, 8
    grid = rng.integers(0, 2, size=(14, 14))  # 生成 14×14 伪二维码黑白格阵
    for gy in range(14):
        for gx in range(14):
            if grid[gy, gx]:
                _draw_rect(paper, qr_x0 + gx * cell, qr_y0 + gy * cell, qr_x0 + (gx + 1) * cell, qr_y0 + (gy + 1) * cell, ink)
    # 三个二维码定位角标
    for cx, cy in ((0, 10), (10, 10), (0, 0)):
        _draw_rect(paper, qr_x0 + cx * cell, qr_y0 + cy * cell, qr_x0 + (cx + 4) * cell, qr_y0 + (cy + 4) * cell, ink)
        _draw_rect(paper, qr_x0 + (cx + 1) * cell, qr_y0 + (cy + 1) * cell, qr_x0 + (cx + 3) * cell, qr_y0 + (cy + 3) * cell, (0.90, 0.88, 0.84))
        _draw_rect(paper, qr_x0 + (cx + 1) * cell + 3, qr_y0 + (cy + 1) * cell + 3, qr_x0 + (cx + 3) * cell - 3, qr_y0 + (cy + 3) * cell - 3, ink)

    # 下部：三联标准搬运图标框（易碎酒杯 / 双向上箭头 / 防潮雨伞）
    _draw_rect(paper, 24, 210, w - 24, 215, ink)
    # 分栏线
    for x_sep in (180, 332):
        _draw_rect(paper, x_sep, 40, x_sep + 4, 198, muted)

    # 图标 1：酒杯（易碎）
    _draw_rect(paper, 76, 56, 130, 64, ink)
    _draw_rect(paper, 99, 64, 107, 114, ink)
    _draw_rect(paper, 74, 114, 132, 178, ink)
    _draw_rect(paper, 82, 124, 124, 178, (0.895, 0.875, 0.835))
    _draw_line(paper, 106, 174, 96, 146, 3, ink)
    _draw_line(paper, 96, 146, 110, 132, 3, ink)

    # 图标 2：双向上箭头（此端向上）
    _draw_rect(paper, 206, 58, 306, 68, ink)
    for ax in (232, 280):
        _draw_rect(paper, ax - 5, 78, ax + 5, 148, ink)
        _draw_line(paper, ax, 174, ax - 20, 142, 6, ink)
        _draw_line(paper, ax, 174, ax + 20, 142, 6, ink)

    # 图标 3：雨伞（怕湿防潮）
    _draw_rect(paper, 404, 62, 412, 142, ink)
    _draw_rect(paper, 390, 58, 412, 66, ink)
    _draw_rect(paper, 390, 58, 398, 76, ink)
    # 伞面半弧
    for dx in range(-44, 45):
        arc_h = int(sqrt(max(0.0, 44.0 * 44.0 - dx * dx)) * 0.72)
        _draw_rect(paper, 408 + dx, 136, 410 + dx, 136 + arc_h, ink)
    # 伞顶雨点
    for rx, ry in ((378, 176), (398, 184), (420, 184), (438, 176)):
        _draw_rect(paper, rx - 3, ry - 6, rx + 3, ry + 6, muted)

    # 底部细长批号栏
    _draw_rect(paper, 44, 232, 260, 246, muted)
    _draw_rect(paper, 44, 258, 448, 272, ink)

    img = bpy.data.images.new(LABEL_IMG_NAME, width=w, height=h, alpha=False)
    img.pixels.foreach_set(paper.ravel())  # 将展平后的 RGBA 像素张量直接写入 Blender 图像数据块
    img.filepath_raw = "//" + LABEL_IMG_NAME
    img.file_format = "PNG"
    img.pack()
    return img


# ---------------------------------------------------------------------------
# 3. 物理材质工厂（全部使用「厅位 · 」独占前缀，只读调用「启林 37 · *」节点组）
# ---------------------------------------------------------------------------


def _new_mat(short_name: str):
    full = MAT_PREFIX + short_name
    mat = bpy.data.materials.get(full)
    if mat is None:
        mat = bpy.data.materials.new(full)
    if mat.node_tree is None:
        mat.use_nodes = True
    tree = mat.node_tree
    tree.nodes.clear()
    out = tree.nodes.new("ShaderNodeOutputMaterial")
    out.location = (520, 0)
    bsdf = tree.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (220, 0)
    tree.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat, tree, bsdf, out


def _group_mat(
    short_name: str,
    group_suffix: str,
    rgb: tuple[float, float, float],
    rough: float,
    bump_mm: float,
    *,
    metallic: float = 0.0,
    coat: float = 0.0,
    coat_rough: float = 0.14,
    ior: float = 1.49,
    aniso: float = 0.0,
    brush_axis: int | None = None,
    sss_weight: float = 0.0,
    bevel_mm: float = 0.0,
) -> bpy.types.Material:
    """只读调用场景既有「启林 37 · <group_suffix>」节点组构造一致写实材质。"""
    mat, tree, bsdf, _ = _new_mat(short_name)
    link = tree.links.new
    mat.diffuse_color = (*rgb, 1.0)
    mat.roughness = rough
    mat.metallic = metallic
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["IOR"].default_value = ior
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = coat_rough
    if aniso > 0.0 and "Anisotropic" in bsdf.inputs:
        bsdf.inputs["Anisotropic"].default_value = aniso
    if sss_weight > 0.0 and "Subsurface Weight" in bsdf.inputs:
        bsdf.inputs["Subsurface Weight"].default_value = sss_weight
        if "Subsurface Scale" in bsdf.inputs:
            bsdf.inputs["Subsurface Scale"].default_value = 0.008

    ng = bpy.data.node_groups.get("启林 37 · " + group_suffix)
    if ng is not None:
        tc = tree.nodes.new("ShaderNodeTexCoord")
        tc.location = (-660, -80)
        pos_out = tc.outputs["Object"]
        if brush_axis is not None:
            vm = tree.nodes.new("ShaderNodeVectorMath")
            vm.operation = "MULTIPLY"
            vm.location = (-460, -80)
            vm.inputs[1].default_value = tuple(0.035 if i == brush_axis else 1.0 for i in range(3))
            link(pos_out, vm.inputs[0])
            pos_out = vm.outputs[0]
            tan = tree.nodes.new("ShaderNodeVectorTransform")
            tan.vector_type = "VECTOR"
            tan.convert_from, tan.convert_to = "OBJECT", "WORLD"
            tan.location = (-220, -260)
            tan.inputs[0].default_value = tuple(float(i == brush_axis) for i in range(3))
            if "Tangent" in bsdf.inputs:
                link(tan.outputs[0], bsdf.inputs["Tangent"])

        grp = tree.nodes.new("ShaderNodeGroup")
        grp.node_tree = ng
        grp.location = (-180, 0)
        grp.inputs["基色"].default_value = (*rgb, 1.0)
        grp.inputs["粗糙度"].default_value = rough
        grp.inputs["起伏 mm"].default_value = bump_mm
        link(pos_out, grp.inputs["坐标 m"])
        link(grp.outputs[0], bsdf.inputs["Base Color"])
        link(grp.outputs[1], bsdf.inputs["Roughness"])
        norm_out = grp.outputs[2]
        if bevel_mm > 0.0:
            bev = tree.nodes.new("ShaderNodeBevel")
            bev.samples = 3
            bev.location = (20, -180)
            bev.inputs["Radius"].default_value = bevel_mm * 0.001
            link(norm_out, bev.inputs["Normal"])
            norm_out = bev.outputs[0]
        link(norm_out, bsdf.inputs["Normal"])
    else:
        bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
        bsdf.inputs["Roughness"].default_value = rough
    return mat


def _make_pc_jug_material() -> bpy.types.Material:
    """18.9L PC 浅蓝半透饮水桶材质（IOR 1.585 + Light Path Is Shadow Ray 防焦散噪点）。"""
    mat, tree, bsdf, out = _new_mat("PC浅蓝水桶")
    link = tree.links.new
    mat.diffuse_color = (0.58, 0.80, 0.96, 0.42)

    bsdf.inputs["Base Color"].default_value = (0.76, 0.905, 0.992, 1.0)
    bsdf.inputs["IOR"].default_value = 1.585
    if "Transmission Weight" in bsdf.inputs:
        bsdf.inputs["Transmission Weight"].default_value = 0.96
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.28
        bsdf.inputs["Coat Roughness"].default_value = 0.025

    # 细微工业循环使用微划痕粗糙度与极浅吹塑波纹
    tc = tree.nodes.new("ShaderNodeTexCoord")
    tc.location = (-680, -80)
    noise = tree.nodes.new("ShaderNodeTexNoise")
    noise.location = (-440, -60)
    noise.inputs["Scale"].default_value = 42.0
    noise.inputs["Detail"].default_value = 5.0
    noise.inputs["Roughness"].default_value = 0.58
    link(tc.outputs["Object"], noise.inputs["Vector"])

    mr = tree.nodes.new("ShaderNodeMapRange")
    mr.location = (-200, -40)
    mr.inputs["From Min"].default_value = 0.25
    mr.inputs["From Max"].default_value = 0.75
    mr.inputs["To Min"].default_value = 0.042
    mr.inputs["To Max"].default_value = 0.105
    link(noise.outputs["Fac"], mr.inputs["Value"])
    link(mr.outputs["Result"], bsdf.inputs["Roughness"])

    bump = tree.nodes.new("ShaderNodeBump")
    bump.location = (-160, -240)
    bump.inputs["Strength"].default_value = 0.08
    bump.inputs["Distance"].default_value = 0.00025
    link(noise.outputs["Fac"], bump.inputs["Height"])
    link(bump.outputs["Normal"], bsdf.inputs["Normal"])

    # Light Path Is Shadow Ray 混入浅蓝透明着色器，避免 8GB VRAM 下焦散发黑与高噪点
    lp = tree.nodes.new("ShaderNodeLightPath")
    lp.location = (180, 260)
    transp = tree.nodes.new("ShaderNodeBsdfTransparent")
    transp.location = (220, -240)
    transp.inputs["Color"].default_value = (0.78, 0.91, 0.985, 1.0)
    mix = tree.nodes.new("ShaderNodeMixShader")
    mix.location = (460, 40)
    out.location = (680, 40)

    link(lp.outputs["Is Shadow Ray"], mix.inputs["Fac"])
    link(bsdf.outputs["BSDF"], mix.inputs[1])
    link(transp.outputs["BSDF"], mix.inputs[2])
    link(mix.outputs["Shader"], out.inputs["Surface"])
    return mat


def _make_jug_water_material() -> bpy.types.Material:
    """桶内饮用水体材质（IOR 1.333 + 低密度浅蓝体积吸收 + Is Shadow Ray 透光）。"""
    mat, tree, bsdf, out = _new_mat("桶内饮用水")
    link = tree.links.new
    mat.diffuse_color = (0.72, 0.92, 0.99, 0.25)

    bsdf.inputs["Base Color"].default_value = (0.945, 0.988, 1.0, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.006
    bsdf.inputs["IOR"].default_value = 1.333
    if "Transmission Weight" in bsdf.inputs:
        bsdf.inputs["Transmission Weight"].default_value = 1.0

    lp = tree.nodes.new("ShaderNodeLightPath")
    lp.location = (180, 240)
    transp = tree.nodes.new("ShaderNodeBsdfTransparent")
    transp.location = (220, -200)
    transp.inputs["Color"].default_value = (0.94, 0.985, 1.0, 1.0)
    mix = tree.nodes.new("ShaderNodeMixShader")
    mix.location = (460, 40)
    out.location = (680, 40)

    link(lp.outputs["Is Shadow Ray"], mix.inputs["Fac"])
    link(bsdf.outputs["BSDF"], mix.inputs[1])
    link(transp.outputs["BSDF"], mix.inputs[2])
    link(mix.outputs["Shader"], out.inputs["Surface"])

    vol = tree.nodes.new("ShaderNodeVolumeAbsorption")
    vol.location = (420, -240)
    vol.inputs["Color"].default_value = (0.64, 0.87, 0.98, 1.0)
    vol.inputs["Density"].default_value = 1.45
    link(vol.outputs["Volume"], out.inputs["Volume"])
    return mat


def _make_tv_screen_material() -> bpy.types.Material:
    """商用大屏熄屏防眩光玻璃材质：深石墨底色、低粗糙度柔和反射与大尺度微平整度。"""
    mat, tree, bsdf, _ = _new_mat("电视防眩光屏")
    link = tree.links.new
    mat.diffuse_color = (0.015, 0.017, 0.022, 1.0)

    bsdf.inputs["Base Color"].default_value = (0.011, 0.013, 0.017, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.04
    bsdf.inputs["IOR"].default_value = 1.52
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.58
        bsdf.inputs["Coat Roughness"].default_value = 0.085

    tc = tree.nodes.new("ShaderNodeTexCoord")
    tc.location = (-640, -80)
    noise = tree.nodes.new("ShaderNodeTexNoise")
    noise.location = (-400, -80)
    noise.inputs["Scale"].default_value = 3.2
    noise.inputs["Detail"].default_value = 2.5
    link(tc.outputs["Object"], noise.inputs["Vector"])

    mr = tree.nodes.new("ShaderNodeMapRange")
    mr.location = (-160, -40)
    mr.inputs["From Min"].default_value = 0.25
    mr.inputs["From Max"].default_value = 0.75
    mr.inputs["To Min"].default_value = 0.125
    mr.inputs["To Max"].default_value = 0.165
    link(noise.outputs["Fac"], mr.inputs["Value"])
    link(mr.outputs["Result"], bsdf.inputs["Roughness"])

    bump = tree.nodes.new("ShaderNodeBump")
    bump.location = (-120, -240)
    bump.inputs["Strength"].default_value = 0.03
    bump.inputs["Distance"].default_value = 0.00018
    link(noise.outputs["Fac"], bump.inputs["Height"])
    link(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def _make_corrugated_cardboard_material() -> bpy.types.Material:
    """瓦楞牛皮纸箱材质：牛皮纸纤维斑驳 + 横向细瓦楞波纹微起伏 + 棱边微浅磨损。"""
    mat, tree, bsdf, _ = _new_mat("瓦楞牛皮纸板")
    link = tree.links.new
    mat.diffuse_color = (0.37, 0.24, 0.135, 1.0)

    tc = tree.nodes.new("ShaderNodeTexCoord")
    tc.location = (-860, 0)

    # 纸纤维斑驳噪声
    fiber = tree.nodes.new("ShaderNodeTexNoise")
    fiber.location = (-600, 140)
    fiber.inputs["Scale"].default_value = 135.0
    fiber.inputs["Detail"].default_value = 8.0
    fiber.inputs["Roughness"].default_value = 0.68
    link(tc.outputs["Object"], fiber.inputs["Vector"])

    # 横向瓦楞微肋波纹（沿 Z 方向重复的细密瓦楞纹路）
    flute = tree.nodes.new("ShaderNodeTexWave")
    flute.location = (-600, -140)
    flute.wave_type = "BANDS"
    flute.bands_direction = "Z"
    flute.wave_profile = "SIN"
    flute.inputs["Scale"].default_value = 48.0
    flute.inputs["Distortion"].default_value = 0.15
    flute.inputs["Detail"].default_value = 1.0
    link(tc.outputs["Object"], flute.inputs["Vector"])

    # 纤维底色变化
    ramp = tree.nodes.new("ShaderNodeValToRGB")
    ramp.location = (-340, 180)
    ramp.color_ramp.elements[0].position = 0.26
    ramp.color_ramp.elements[0].color = (0.31, 0.195, 0.105, 1.0)
    ramp.color_ramp.elements[1].position = 0.76
    ramp.color_ramp.elements[1].color = (0.42, 0.275, 0.155, 1.0)
    link(fiber.outputs["Fac"], ramp.inputs["Fac"])

    # 结合 AO 让折缝与凹陷自然加深
    ao = tree.nodes.new("ShaderNodeAmbientOcclusion")
    ao.location = (-340, 360)
    ao.samples = 8
    ao.inputs["Distance"].default_value = 0.045
    link(ramp.outputs["Color"], ao.inputs["Color"])

    mix_ao = tree.nodes.new("ShaderNodeMix")
    mix_ao.data_type = "RGBA"
    mix_ao.blend_type = "MULTIPLY"
    mix_ao.location = (-80, 220)
    mix_ao.inputs["Factor"].default_value = 0.35
    link(ramp.outputs["Color"], mix_ao.inputs["A"])
    link(ao.outputs["AO"], mix_ao.inputs["B"])
    link(mix_ao.outputs["Result"], bsdf.inputs["Base Color"])

    # 粗糙度微起伏（哑光纸板 0.72..0.86）
    mr_r = tree.nodes.new("ShaderNodeMapRange")
    mr_r.location = (-120, 0)
    mr_r.inputs["To Min"].default_value = 0.73
    mr_r.inputs["To Max"].default_value = 0.87
    link(fiber.outputs["Fac"], mr_r.inputs["Value"])
    link(mr_r.outputs["Result"], bsdf.inputs["Roughness"])

    # 叠加瓦楞波纹与纤维微凹凸
    math_h = tree.nodes.new("ShaderNodeMath")
    math_h.operation = "MULTIPLY_ADD"
    math_h.location = (-320, -160)
    math_h.inputs[1].default_value = 0.35
    link(flute.outputs["Fac"], math_h.inputs[0])
    link(fiber.outputs["Fac"], math_h.inputs[2])

    bump = tree.nodes.new("ShaderNodeBump")
    bump.location = (-80, -180)
    bump.inputs["Strength"].default_value = 0.24
    bump.inputs["Distance"].default_value = 0.00055
    link(math_h.outputs["Value"], bump.inputs["Height"])
    link(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def _make_packing_tape_material() -> bpy.types.Material:
    """BOPP 琥珀色半透封箱胶带材质：低粗糙度高反光薄膜感。"""
    mat, tree, bsdf, _ = _new_mat("BOPP封箱胶带")
    link = tree.links.new
    mat.diffuse_color = (0.46, 0.34, 0.16, 1.0)

    bsdf.inputs["Base Color"].default_value = (0.47, 0.345, 0.175, 1.0)
    bsdf.inputs["IOR"].default_value = 1.50
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.85
        bsdf.inputs["Coat Roughness"].default_value = 0.055

    tc = tree.nodes.new("ShaderNodeTexCoord")
    tc.location = (-600, -80)
    noise = tree.nodes.new("ShaderNodeTexNoise")
    noise.location = (-380, -80)
    noise.inputs["Scale"].default_value = 28.0
    noise.inputs["Detail"].default_value = 3.0
    link(tc.outputs["Object"], noise.inputs["Vector"])

    mr = tree.nodes.new("ShaderNodeMapRange")
    mr.location = (-140, -20)
    mr.inputs["From Min"].default_value = 0.25
    mr.inputs["From Max"].default_value = 0.75
    mr.inputs["To Min"].default_value = 0.11
    mr.inputs["To Max"].default_value = 0.19
    link(noise.outputs["Fac"], mr.inputs["Value"])
    link(mr.outputs["Result"], bsdf.inputs["Roughness"])

    bump = tree.nodes.new("ShaderNodeBump")
    bump.location = (-120, -220)
    bump.inputs["Strength"].default_value = 0.07
    bump.inputs["Distance"].default_value = 0.0002
    link(noise.outputs["Fac"], bump.inputs["Height"])
    link(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def _make_carton_label_material(label_img: bpy.types.Image) -> bpy.types.Material:
    """纸箱匿名物流/规格热敏不干胶贴纸材质。"""
    mat, tree, bsdf, _ = _new_mat("纸箱匿名包装贴")
    link = tree.links.new
    mat.diffuse_color = (0.86, 0.84, 0.80, 1.0)

    uv = tree.nodes.new("ShaderNodeUVMap")
    uv.location = (-560, 80)
    tex = tree.nodes.new("ShaderNodeTexImage")
    tex.location = (-320, 80)
    tex.image = label_img
    link(uv.outputs["UV"], tex.inputs["Vector"])
    link(tex.outputs["Color"], bsdf.inputs["Base Color"])

    bsdf.inputs["Roughness"].default_value = 0.56
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.10
        bsdf.inputs["Coat Roughness"].default_value = 0.35
    return mat


def _make_emissive_mat(short_name: str, base_rgb, emit_rgb, strength: float, rough: float = 0.15) -> bpy.types.Material:
    mat, _, bsdf, _ = _new_mat(short_name)
    mat.diffuse_color = (*emit_rgb, 1.0)
    bsdf.inputs["Base Color"].default_value = (*base_rgb, 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    if "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (*emit_rgb, 1.0)
        bsdf.inputs["Emission Strength"].default_value = strength
    return mat


def _build_palette() -> dict[str, bpy.types.Material]:
    label_img = _build_packed_carton_label_image()
    return {
        # 1. 桶装水
        "jug_pc": _make_pc_jug_material(),
        "jug_water": _make_jug_water_material(),
        "jug_cap": _group_mat("桶盖宝蓝PE", "磨砂壳", (0.032, 0.225, 0.650), 0.28, 0.014, coat=0.24),
        "jug_seal": _group_mat("桶口白密封圈", "磨砂壳", (0.85, 0.87, 0.90), 0.34, 0.012, coat=0.10),
        "jug_handle": _group_mat("桶颈蓝提环", "磨砂壳", (0.048, 0.265, 0.690), 0.32, 0.016, coat=0.16),
        # 2. 壁挂大屏
        "tv_frame": _group_mat(
            "电视拉丝暗框", "拉丝金属", (0.042, 0.045, 0.052), 0.25, 0.010,
            metallic=0.92, aniso=0.45, brush_axis=0, bevel_mm=0.4,
        ),
        "tv_screen": _make_tv_screen_material(),
        "tv_back": _group_mat("电视背壳磨砂", "磨砂壳", (0.028, 0.030, 0.035), 0.48, 0.024, bevel_mm=0.5),
        "tv_vent": _group_mat("电视散热暗腔", "磨砂壳", (0.010, 0.011, 0.014), 0.72, 0.020),
        "tv_mount": _group_mat("电视壁挂烤漆钢", "喷粉钢", (0.026, 0.028, 0.032), 0.42, 0.025, metallic=0.68),
        "tv_ir": _group_mat("电视红外黑玻", "玻璃", (0.012, 0.014, 0.018), 0.06, 0.004, coat=0.8),
        "tv_led": _make_emissive_mat("电视待机微红灯", (0.28, 0.03, 0.03), (0.85, 0.08, 0.06), 0.45),
        # 3. 白色塑料方凳
        "stool_pp": _group_mat(
            "方凳注塑米白PP", "磨砂壳", (0.805, 0.785, 0.735), 0.35, 0.018,
            coat=0.14, coat_rough=0.22, sss_weight=0.05, bevel_mm=0.6,
        ),
        "stool_foot": _group_mat("方凳防滑脚垫", "橡胶", (0.145, 0.150, 0.160), 0.74, 0.038),
        # 4. 瓦楞纸箱与匿名包装贴
        "carton_paper": _make_corrugated_cardboard_material(),
        "carton_inner": _group_mat("瓦楞暗腔断层", "纸张", (0.165, 0.105, 0.058), 0.88, 0.045),
        "carton_tape": _make_packing_tape_material(),
        "carton_label": _make_carton_label_material(label_img),
        "carton_qc": _group_mat("纸箱白质检贴", "纸张", (0.86, 0.85, 0.81), 0.62, 0.020),
        # 5. 白色立式机箱与前面板
        "pc_steel": _group_mat(
            "机箱烤漆冷白钢", "喷粉钢", (0.795, 0.805, 0.820), 0.35, 0.020,
            metallic=0.08, coat=0.14, bevel_mm=0.5,
        ),
        "pc_abs": _group_mat(
            "机箱前面板ABS白", "磨砂壳", (0.760, 0.754, 0.732), 0.39, 0.018,
            coat=0.08, bevel_mm=0.45,
        ),
        "pc_trim": _group_mat("机箱面板灰饰条", "磨砂壳", (0.34, 0.35, 0.37), 0.42, 0.020),
        "pc_mesh": _group_mat("机箱暗灰金属网", "喷粉钢", (0.055, 0.058, 0.064), 0.56, 0.030, metallic=0.45),
        "pc_cavity": _group_mat("机箱深暗内腔", "磨砂壳", (0.014, 0.015, 0.018), 0.76, 0.020),
        "pc_metal": _group_mat(
            "机箱镀锌银件", "拉丝金属", (0.66, 0.68, 0.70), 0.24, 0.012,
            metallic=0.94, aniso=0.35, brush_axis=2,
        ),
        "pc_rubber": _group_mat("机箱黑胶脚垫", "橡胶", (0.026, 0.028, 0.032), 0.74, 0.038),
        "pc_usb_blue": _group_mat("机箱USB蓝舌", "磨砂壳", (0.04, 0.20, 0.58), 0.34, 0.012),
        "pc_audio_g": _group_mat("机箱音频绿环", "磨砂壳", (0.09, 0.42, 0.16), 0.34, 0.012),
        "pc_audio_p": _group_mat("机箱音频粉环", "磨砂壳", (0.58, 0.18, 0.24), 0.34, 0.012),
    }


# ---------------------------------------------------------------------------
# 4. 资产 #1：玄关 18.9L PC 桶装水（双壁桶身 + 加强筋 + 防尘盖 + 弯月面清水）
# ---------------------------------------------------------------------------


def _build_water_jug_mesh(
    name: str,
    mats: dict[str, bpy.types.Material],
    water_level: float = 0.366,
    handle_yaw_deg: float = 28.0,
) -> bpy.types.Mesh:
    """构建 18.9L 标准桶装水（外径 266 mm，总高 486 mm，精确接地 Z=0.000）。"""
    mb = MeshBuilder(name)

    # 1) 外壁轮廓 (z, r)：底部微拱站立环 -> 三道环形加强凹槽 -> 弧形收肩 -> 三道颈环
    outer_pts: list[tuple[float, float]] = [
        (0.012, 0.003),
        (0.012, 0.068),
        (0.006, 0.098),
        (0.000, 0.114),
        (0.000, 0.123),
        (0.004, 0.129),
        (0.012, 0.1325),
        (0.024, 0.1330),
        (0.098, 0.1330),
        # 第 1 道环形加强筋凹槽
        (0.105, 0.1320),
        (0.110, 0.1282),
        (0.116, 0.1282),
        (0.121, 0.1320),
        (0.128, 0.1330),
        (0.184, 0.1330),
        # 第 2 道环形加强筋凹槽
        (0.191, 0.1320),
        (0.196, 0.1280),
        (0.202, 0.1280),
        (0.207, 0.1320),
        (0.214, 0.1330),
        (0.270, 0.1330),
        # 第 3 道肩下加强筋凹槽
        (0.277, 0.1320),
        (0.282, 0.1282),
        (0.288, 0.1282),
        (0.293, 0.1320),
        (0.300, 0.1330),
        (0.322, 0.1324),
    ]

    # 弧形桶肩（光滑余弦 S 过渡，z = 0.322 -> 0.420，r = 0.1324 -> 0.0282）
    z_sh0, z_sh1 = 0.322, 0.420
    r_sh0, r_sh1 = 0.1324, 0.0282
    for k in range(1, 13):
        t = k / 12.0
        # 平滑肩部曲线：下段微饱满、上段缓收至瓶颈
        s_val = 0.5 - 0.5 * cos(pi * t)
        z_cur = z_sh0 + (z_sh1 - z_sh0) * t
        r_cur = r_sh1 + (r_sh0 - r_sh1) * ((1.0 - s_val) ** 0.88)
        outer_pts.append((z_cur, r_cur))

    # 颈部支撑环与卡口（标准 55.5 mm 瓶口）
    outer_pts.extend([
        (0.425, 0.0280),
        (0.427, 0.0322),  # 颈下支撑大凸缘
        (0.432, 0.0322),
        (0.434, 0.0278),
        (0.448, 0.0278),
        (0.451, 0.0298),  # 中颈环
        (0.455, 0.0298),
        (0.458, 0.0278),
        (0.474, 0.0278),
        (0.477, 0.0258),
    ])

    # 内壁轮廓（自瓶口向下退回至内底，壁厚约 2.3 mm，保证 Cycles 折射准确且无共面）
    wall = 0.0023
    inner_pts: list[tuple[float, float]] = [
        (0.475, 0.0242),
        (0.420, 0.0248),
    ]
    for k in range(11, 0, -1):
        t = k / 12.0
        s_val = 0.5 - 0.5 * cos(pi * t)
        z_cur = z_sh0 + (z_sh1 - z_sh0) * t
        r_cur = r_sh1 + (r_sh0 - r_sh1) * ((1.0 - s_val) ** 0.88) - wall
        inner_pts.append((z_cur, max(r_cur, 0.0245)))
    inner_pts.extend([
        (0.320, 0.1300),
        (0.285, 0.1258),
        (0.200, 0.1258),
        (0.114, 0.1258),
        (0.024, 0.1302),
        (0.015, 0.1220),
        (0.015, 0.003),
    ])

    mb.add_lathe(outer_pts + inner_pts, mats["jug_pc"], sides=48, closed_loop=True, smooth=True)

    # 2) 独立内部清水体（沿内壁微缩 1.5 mm 防 Z-fighting，顶部带自然弯月面液面）
    water_gap = 0.0015
    water_prof: list[tuple[float, float]] = [
        (0.017, 0.003),
        (0.017, 0.118),
        (0.026, 0.1285),
        (0.114, 0.1243),
        (0.200, 0.1243),
        (0.285, 0.1243),
        (0.320, 0.1282),
    ]
    # 沿肩部上升至 water_level 处
    for k in range(1, 10):
        t = k / 10.0
        z_cur = 0.322 + (water_level - 0.322) * t
        tt = (z_cur - z_sh0) / (z_sh1 - z_sh0)
        s_val = 0.5 - 0.5 * cos(pi * tt)
        r_in = r_sh1 + (r_sh0 - r_sh1) * ((1.0 - s_val) ** 0.88) - wall - water_gap
        water_prof.append((z_cur, max(r_in, 0.022)))

    r_top = water_prof[-1][1]
    # 弯月面（边缘上翘 2.6 mm 贴附桶壁，向中心平缓降回水面高度）
    water_prof.extend([
        (water_level + 0.0026, r_top),
        (water_level + 0.0014, r_top * 0.96),
        (water_level + 0.0004, r_top * 0.88),
        (water_level + 0.0001, r_top * 0.65),
        (water_level, r_top * 0.32),
        (water_level, 0.003),
    ])
    mb.add_lathe(water_prof, mats["jug_water"], sides=48, cap_bottom=True, cap_top=True, smooth=True)

    # 3) 蓝色 PE 聪明密封盖 + 热缩防尘颈膜（带轻微竖向防滑纹）
    cap_prof: list[tuple[float, float]] = [
        (0.436, 0.0285),  # 热缩膜下缘紧贴瓶颈
        (0.438, 0.0308),
        (0.445, 0.0308),  # 防拆撕拉环
        (0.447, 0.0294),
        (0.451, 0.0306),
        (0.481, 0.0304),
        (0.485, 0.0290),
        (0.486, 0.0265),
        (0.486, 0.0175),
        (0.4835, 0.0165),  # 聪明芯顶部微凹压环
        (0.4835, 0.003),
    ]
    mb.add_lathe(
        cap_prof,
        mats["jug_cap"],
        sides=48,
        cap_bottom=False,
        cap_top=True,
        smooth=True,
        radial_ripple=(24, 0.008),
    )

    # 顶部白色聪明盖中心封口贴片
    seal_prof = [
        (0.4842, 0.002),
        (0.4842, 0.0155),
        (0.4850, 0.0155),
        (0.4850, 0.002),
    ]
    mb.add_lathe(seal_prof, mats["jug_seal"], sides=32, cap_bottom=True, cap_top=True, smooth=True)

    # 4) 瓶颈下方经典蓝塑料提手环与连续圆管扫掠握耳（无分段折角）
    ring_prof = [
        (0.419, 0.0292),
        (0.419, 0.0342),
        (0.425, 0.0342),
        (0.425, 0.0292),
    ]
    mb.add_lathe(ring_prof, mats["jug_handle"], sides=36, closed_loop=True, smooth=True)

    yaw = radians(handle_yaw_deg)
    rot_z = Matrix.Rotation(yaw, 3, "Z")
    # 沿桶肩参数化平滑曲线生成 25 点连续圆管提耳（紧贴桶肩斜垂，绝不超出外径 0.133 m）
    ear_rot: list[Vector] = []
    n_ear = 25
    for i in range(n_ear):
        s = i / (n_ear - 1)  # 0 -> 1 对称绕过握持弧端
        ang_loop = (s - 0.5) * pi  # -pi/2 -> +pi/2
        # 从颈环 (r=0.032) 平滑伸出至最远握端 (r=0.114)，并沿桶肩弧度自然下垂
        reach = cos(ang_loop) ** 0.72
        rad_cur = 0.032 + 0.082 * reach
        y_cur = 0.028 * sin(ang_loop) * (0.45 + 0.55 * cos(ang_loop * 0.5))
        z_cur = 0.422 - 0.068 * (reach ** 1.15)
        ear_rot.append(rot_z @ Vector((rad_cur, y_cur, z_cur)))
    mb.add_tube(ear_rot, 0.0036, mats["jug_handle"], sides=12, closed=False, smooth=True)

    return mb.build_mesh(name)


# ---------------------------------------------------------------------------
# 5. 资产 #2：北墙商用窄边壁挂大屏（65 寸商用机身 + 防眩光屏 + VESA 壁挂支架）
# ---------------------------------------------------------------------------


def _build_wall_tv_mesh(name: str, mats: dict[str, bpy.types.Material]) -> bpy.types.Mesh:
    """构建 65 寸商用窄边壁挂大屏。

    局部坐标保持与原对象完全一致：
    - X: [-0.700, +0.700]（宽 1.400 m）
    - Z: [ 0.000, +0.820]（高 0.820 m）
    - Y: [-0.0325（前表面）, +0.0420（紧贴 Y=8.800 北墙的支架安装板）]
    """
    mb = MeshBuilder(name)

    w = 1.400
    h = 0.820
    hw = w * 0.5
    bezel_side = 0.0105
    bezel_top = 0.0105
    bezel_bot = 0.0175
    front_y = -0.0325
    frame_d = 0.016  # 金属前框进深

    # 1) 极窄拉丝深灰金属四边框（带 1.2 mm CNC 微倒角，围合出真内嵌屏槽）
    # 上框
    mb.add_box(
        (0.0, front_y + frame_d * 0.5, h - bezel_top * 0.5),
        (w, frame_d, bezel_top),
        mats["tv_frame"],
        bevel=0.0014,
    )
    # 下框（商用屏特征：略宽下巴条）
    mb.add_box(
        (0.0, front_y + frame_d * 0.5, bezel_bot * 0.5),
        (w, frame_d, bezel_bot),
        mats["tv_frame"],
        bevel=0.0014,
    )
    # 左框与右框
    side_h = h - bezel_top - bezel_bot + 0.002
    side_zc = bezel_bot + (h - bezel_top - bezel_bot) * 0.5
    for sx in (-1.0, 1.0):
        mb.add_box(
            (sx * (hw - bezel_side * 0.5), front_y + frame_d * 0.5, side_zc),
            (bezel_side, frame_d, side_h),
            mats["tv_frame"],
            bevel=0.0014,
        )

    # 2) 防眩光暗灰液晶玻璃面板（内嵌于边框后 1.8 mm，形成真实边框投影阶差）
    scr_w = w - 2.0 * bezel_side + 0.003
    scr_h = h - bezel_top - bezel_bot + 0.003
    mb.add_box(
        (0.0, front_y + 0.0045, side_zc),
        (scr_w, 0.0055, scr_h),
        mats["tv_screen"],
        bevel=0.0004,
        smooth=False,
    )

    # 3) 底边中央红外接收与待机指示小凸起（无任何商标）
    mb.add_box((0.0, front_y + 0.005, -0.0038), (0.056, 0.014, 0.0085), mats["tv_ir"], bevel=0.0015)
    mb.add_box((0.016, front_y - 0.0016, -0.0040), (0.0045, 0.002, 0.0025), mats["tv_led"], bevel=0.0004)

    # 4) 两级阶梯式磨砂工程后背壳（四周斜收，侧面看层次轻薄利落）
    # 浅层金属衬背板（紧贴边框后端）
    mb.add_box(
        (0.0, front_y + frame_d + 0.004, h * 0.5),
        (w - 0.014, 0.010, h - 0.014),
        mats["tv_back"],
        bevel=0.0025,
    )
    # 主板与电源凸起中背壳（向下延伸至 z=0.028，精准容纳底部屏线起端）
    back_y_front = front_y + frame_d + 0.008
    back_depth = 0.025
    mb.add_box(
        (0.0, back_y_front + back_depth * 0.5, 0.365),
        (w - 0.140, back_depth, 0.675),
        mats["tv_back"],
        bevel=0.008,
        segments=3,
    )

    # 5) 顶部与底部散热条孔格栅（暗腔底 + 细栅条）
    vent_y = back_y_front + back_depth + 0.0002
    for z_vent in (0.655, 0.672, 0.068, 0.084):
        mb.add_box((-0.34, vent_y, z_vent), (0.36, 0.002, 0.007), mats["tv_vent"])
        mb.add_box((0.34, vent_y, z_vent), (0.36, 0.002, 0.007), mats["tv_vent"])

    # 下部右侧接线槽凹腔（衔接原有「壁挂大屏 · 屏线」）
    mb.add_box((0.16, back_y_front + back_depth * 0.65, 0.042), (0.58, 0.018, 0.036), mats["tv_vent"])

    # 6) 商用重型 VESA 壁挂钢支架（紧贴北墙 Y=8.800 -> local Y=+0.0422，零穿墙）
    wall_y = 0.0420  # world Y = 8.7575 + 0.0420 = 8.7995 < 8.800
    back_y_rear = back_y_front + back_depth  # 约 +0.0165
    # 贴墙横向主挂板（双槽钢结构）
    mb.add_box((0.0, wall_y - 0.004, 0.440), (0.660, 0.008, 0.195), mats["tv_mount"], bevel=0.0012)
    mb.add_box((0.0, wall_y - 0.010, 0.515), (0.640, 0.008, 0.024), mats["tv_mount"], bevel=0.001)
    mb.add_box((0.0, wall_y - 0.010, 0.365), (0.640, 0.008, 0.024), mats["tv_mount"], bevel=0.001)
    # 两侧竖向 VESA 挂臂（连接背壳与墙挂板，从侧视角清晰可见专业壁挂厚度）
    arm_y_mid = (back_y_rear + (wall_y - 0.006)) * 0.5
    arm_depth = max(0.012, (wall_y - 0.006) - back_y_rear + 0.004)
    for sx in (-0.210, 0.210):
        mb.add_box((sx, arm_y_mid, 0.430), (0.034, arm_depth, 0.440), mats["tv_mount"], bevel=0.0015)
        # VESA 固定螺栓头
        for sz in (0.245, 0.615):
            mb.add_cylinder(
                (sx, back_y_rear - 0.001, sz),
                (sx, back_y_rear + 0.006, sz),
                0.0055,
                mats["pc_metal"],
                sides=10,
            )

    return mb.build_mesh(name)


# ---------------------------------------------------------------------------
# 6. 资产 #3：测试工位注塑米白塑料方凳（一体外撇圆角 + 中心提手孔 + 拱形镂空）
# ---------------------------------------------------------------------------


def _build_plastic_stool_mesh(name: str, mats: dict[str, bpy.types.Material]) -> bpy.types.Mesh:
    """构建加厚一体注塑米白塑料方凳（外跨 332×332 mm，总高 440 mm，严丝合缝接地 Z=0.000）。"""
    mb = MeshBuilder(name)

    h_total = 0.440
    foot_h = 0.007  # 防滑橡胶脚垫高 7 mm（Z=0.000..0.007）
    z_skirt_bot = 0.396
    hw_bot = 0.166  # 底部半宽 166 mm（总宽 332 mm <= 原 336 mm）
    hw_top = 0.144  # 坐面外缘半宽 144 mm（经典外撇可叠放锥度）

    def leg_hw(z: float) -> float:
        t = max(0.0, min(1.0, (z - foot_h) / (z_skirt_bot - foot_h)))
        return hw_bot + (hw_top - hw_bot) * t

    def leg_rad(z: float) -> float:
        t = max(0.0, min(1.0, (z - foot_h) / (z_skirt_bot - foot_h)))
        return 0.025 + (0.036 - 0.025) * t

    # 1) 坐面 + 居中跑道形提手穿孔 + 圆润下翻裙边（100% 闭合纯四边形放样环体）
    n_ang = 64
    thetas = [tau * i / n_ang for i in range(n_ang)]
    # 沿断面从内孔中点 -> 孔顶圆角 -> 坐面装饰凹环 -> 坐面外圆角 -> 裙边外侧 -> 裙边底缘 -> 裙边内侧 -> 坐面底 -> 内孔底圆角闭合
    # 每条环用 (alpha_outer, z_val, extra_inset_outer) 描述，或在内外边界间插值
    hole_hx, hole_hy, hole_r = 0.038, 0.014, 0.0135

    def ring_pts(z_val: float, use_hole: bool, hx: float = 0.0, hy: float = 0.0, rad: float = 0.0, shrink: float = 0.0):
        pts = []
        for th in thetas:
            if use_hole:
                px, py = _rounded_rect_point_at_angle(th, hole_hx + shrink, hole_hy + shrink, hole_r + shrink * 0.5)
            else:
                px, py = _rounded_rect_point_at_angle(th, hx, hy, rad)
            pts.append((px, py, z_val))
        return pts

    seat_rings = [
        # 提手孔内壁与顶缘倒圆
        ring_pts(h_total - 0.011, True, shrink=0.0),
        ring_pts(h_total - 0.004, True, shrink=0.0006),
        ring_pts(h_total - 0.0008, True, shrink=0.0035),
        ring_pts(h_total, True, shrink=0.0085),
        # 坐面中区与细微装饰压环
        ring_pts(h_total, False, 0.104, 0.104, 0.024),
        ring_pts(h_total - 0.0012, False, 0.112, 0.112, 0.026),
        ring_pts(h_total, False, 0.120, 0.120, 0.029),
        # 坐面外缘圆润 R12 倒圆过渡到下翻裙边
        ring_pts(h_total - 0.0010, False, 0.135, 0.135, 0.034),
        ring_pts(h_total - 0.0055, False, 0.1425, 0.1425, 0.0365),
        ring_pts(h_total - 0.0135, False, 0.1455, 0.1455, 0.0375),
        ring_pts(z_skirt_bot + 0.003, False, 0.1475, 0.1475, 0.0375),
        ring_pts(z_skirt_bot, False, 0.1460, 0.1460, 0.0370),
        # 裙边底缘向内翻厚（厚 6.5 mm）并回升至坐面底板
        ring_pts(z_skirt_bot, False, 0.1395, 0.1395, 0.0335),
        ring_pts(h_total - 0.017, False, 0.1360, 0.1360, 0.0325),
        ring_pts(h_total - 0.017, False, 0.088, 0.088, 0.020),
        ring_pts(h_total - 0.017, True, shrink=0.006),
        ring_pts(h_total - 0.0155, True, shrink=0.002),
    ]

    verts_seat = [p for ring in seat_rings for p in ring]
    faces_seat = []
    n_r = len(seat_rings)
    for k in range(n_r):
        k_next = (k + 1) % n_r
        a0 = k * n_ang
        b0 = k_next * n_ang
        for i in range(n_ang):
            j = (i + 1) % n_ang
            faces_seat.append((a0 + i, a0 + j, b0 + j, b0 + i))
    mb.add_raw(verts_seat, faces_seat, mats["stool_pp"], smooth=True)

    # 2) 四条外撇圆角 L 形角腿（垂直顺滑切入上方一体圆拱，完全无竖缝折痕）
    z_arch_start = 0.285
    z_arch_top = 0.388
    z_levels = [
        foot_h,
        0.045,
        0.105,
        0.140,
        0.200,
        0.260,
        z_arch_start,
        0.305,
        0.326,
        0.346,
        0.363,
        0.376,
        0.384,
        z_arch_top,
        0.404,
    ]
    wall_t = 0.0075
    flange_in = 0.011  # 腿边缘内翻加强筋厚度

    def corner_leg_section(z: float) -> list[tuple[float, float, float]]:
        """生成单条 L 形圆角腿的闭合截面点列（逆时针，位于第一象限拐角）。"""
        hw = leg_hw(z)
        rad = leg_rad(z)
        # 腿翼展开宽度：z <= z_arch_start 时保持修长稳固直腿，
        # z_arch_start..z_arch_top 沿椭圆半拱（切线垂直顺接直腿、顶部切线水平汇合中线）
        base_span = 0.050 + 0.004 * min(1.0, max(0.0, (z - foot_h) / (z_arch_start - foot_h)))
        arch_half_w = hw - base_span  # 拱洞半宽（约 0.095 m）
        if z <= z_arch_start:
            wing_end = arch_half_w
        elif z < z_arch_top:
            u = (z - z_arch_start) / (z_arch_top - z_arch_start)  # 0 -> 1
            # 椭圆弧 x = a * sqrt(1 - u^2)：在 u=0 处 dx/dz=0（垂直顺切腿边），在 u=1 处平稳归零
            wing_end = arch_half_w * sqrt(max(0.0, 1.0 - u * u))
        else:
            wing_end = 0.0

        cx = hw - rad
        cy = hw - rad
        w_clamped = min(wing_end, cy - 0.002)
        # 外轮廓（固定 9 点）：从 +X 侧腿翼端 -> 右上圆角 -> +Y 侧腿翼端
        outer = [(hw, w_clamped), (hw, cy)]
        for k in range(1, 6):
            a = (pi * 0.5) * (k / 6.0)
            outer.append((cx + rad * cos(a), cy + rad * sin(a)))
        outer.extend([(cx, hw), (w_clamped, hw)])

        # 内轮廓（固定 9 点，反向返回形成真实厚壁与边缘翻边）
        inner_hw = hw - wall_t
        inner_rad = max(0.008, rad - wall_t)
        icx = inner_hw - inner_rad
        icy = inner_hw - inner_rad
        flange_eff = flange_in if w_clamped > 0.004 else wall_t
        edge_inner = min(w_clamped + (0.0025 if w_clamped > 0.004 else 0.0), icx - 0.002)

        inner = [
            (w_clamped, hw - flange_eff),
            (edge_inner, inner_hw),
            (icx, inner_hw),
        ]
        for k in range(5, 0, -1):
            a = (pi * 0.5) * (k / 6.0)
            inner.append((icx + inner_rad * cos(a), icy + inner_rad * sin(a)))
        inner.extend([
            (inner_hw, icy),
            (inner_hw, edge_inner),
            (hw - flange_eff, w_clamped),
        ])
        return [(x, y, z) for (x, y) in (outer + inner)]

    # 四侧拱顶连续过渡围裙（z = z_arch_top - 0.004 .. 0.405，无缝衔接四条腿与坐面裙边）
    skirt_z0 = z_arch_top - 0.002
    skirt_z1 = 0.405
    ring_s0_out = [(_rounded_rect_point_at_angle(th, leg_hw(skirt_z0) + 0.0005, leg_hw(skirt_z0) + 0.0005, leg_rad(skirt_z0))[0],
                    _rounded_rect_point_at_angle(th, leg_hw(skirt_z0) + 0.0005, leg_hw(skirt_z0) + 0.0005, leg_rad(skirt_z0))[1],
                    skirt_z0) for th in thetas]
    ring_s1_out = [(_rounded_rect_point_at_angle(th, leg_hw(skirt_z1) + 0.0005, leg_hw(skirt_z1) + 0.0005, leg_rad(skirt_z1))[0],
                    _rounded_rect_point_at_angle(th, leg_hw(skirt_z1) + 0.0005, leg_hw(skirt_z1) + 0.0005, leg_rad(skirt_z1))[1],
                    skirt_z1) for th in thetas]
    ring_s1_in = [(_rounded_rect_point_at_angle(th, leg_hw(skirt_z1) - wall_t, leg_hw(skirt_z1) - wall_t, max(0.01, leg_rad(skirt_z1) - wall_t))[0],
                   _rounded_rect_point_at_angle(th, leg_hw(skirt_z1) - wall_t, leg_hw(skirt_z1) - wall_t, max(0.01, leg_rad(skirt_z1) - wall_t))[1],
                   skirt_z1) for th in thetas]
    ring_s0_in = [(_rounded_rect_point_at_angle(th, leg_hw(skirt_z0) - wall_t, leg_hw(skirt_z0) - wall_t, max(0.01, leg_rad(skirt_z0) - wall_t))[0],
                   _rounded_rect_point_at_angle(th, leg_hw(skirt_z0) - wall_t, leg_hw(skirt_z0) - wall_t, max(0.01, leg_rad(skirt_z0) - wall_t))[1],
                   skirt_z0) for th in thetas]
    sk_rings = [ring_s0_out, ring_s1_out, ring_s1_in, ring_s0_in]
    verts_sk = [p for r in sk_rings for p in r]
    faces_sk = []
    for k in range(4):
        kn = (k + 1) % 4
        a0, b0 = k * n_ang, kn * n_ang
        for i in range(n_ang):
            j = (i + 1) % n_ang
            faces_sk.append((a0 + i, a0 + j, b0 + j, b0 + i))
    mb.add_raw(verts_sk, faces_sk, mats["stool_pp"], smooth=True)

    # 生成 4 条旋转对称角腿 + 对应 4 枚防滑橡胶脚垫
    for q in range(4):
        rot_q = Matrix.Rotation(q * pi * 0.5, 3, "Z")
        rings = []
        for z in z_levels:
            sec = corner_leg_section(z)
            rings.append([tuple(rot_q @ Vector(p)) for p in sec])

        m_sec = len(rings[0])
        verts_leg = [p for r in rings for p in r]
        faces_leg = []
        for k in range(len(rings) - 1):
            a0 = k * m_sec
            b0 = (k + 1) * m_sec
            for i in range(m_sec):
                j = (i + 1) % m_sec
                faces_leg.append((a0 + i, a0 + j, b0 + j, b0 + i))
        # 底端与顶端封口（纯四边形配对内外壁，避免细长凹 N-gon）
        half_n = m_sec // 2
        for i in range(half_n - 1):
            # 底端 (k=0)
            faces_leg.append((i, m_sec - 1 - i, m_sec - 2 - i, i + 1))
            # 顶端 (k=last)
            t0 = (len(rings) - 1) * m_sec
            faces_leg.append((t0 + i, t0 + i + 1, t0 + m_sec - 2 - i, t0 + m_sec - 1 - i))
        mb.add_raw(verts_leg, faces_leg, mats["stool_pp"], smooth=True)

        # 防滑橡胶脚垫（Z = 0.000 .. foot_h + 0.002，微包覆腿底 2 mm，底面严格 Z=0.000）
        pad_r0 = [tuple(rot_q @ Vector((p[0] * 0.992, p[1] * 0.992, 0.0))) for p in corner_leg_section(foot_h)]
        pad_r1 = [tuple(rot_q @ Vector((p[0] * 1.006, p[1] * 1.006, foot_h + 0.002))) for p in corner_leg_section(foot_h)]
        verts_pad = pad_r0 + pad_r1
        faces_pad = []
        for i in range(m_sec):
            j = (i + 1) % m_sec
            faces_pad.append((i, j, m_sec + j, m_sec + i))
        for i in range(half_n - 1):
            faces_pad.append((i, m_sec - 1 - i, m_sec - 2 - i, i + 1))
            faces_pad.append((m_sec + i, m_sec + i + 1, 2 * m_sec - 2 - i, 2 * m_sec - 1 - i))
        mb.add_raw(verts_pad, faces_pad, mats["stool_foot"], smooth=True)

    # 3) 腿间内侧防滑加强横撑（Z = 0.135 m，连接四条角腿内壁）
    z_brace = 0.135
    hw_b = leg_hw(z_brace) - 0.011
    brace_len = hw_b * 2.0 - 0.018
    for sgn in (-1.0, 1.0):
        mb.add_box((0.0, sgn * (hw_b - 0.006), z_brace), (brace_len, 0.011, 0.016), mats["stool_pp"], bevel=0.002)
        mb.add_box((sgn * (hw_b - 0.006), 0.0, z_brace), (0.011, brace_len, 0.016), mats["stool_pp"], bevel=0.002)

    # 4) 坐面底部井字加强筋（隐蔽细节，增强近景仰角真实度）
    for offset in (-0.056, 0.056):
        mb.add_box((0.0, offset, h_total - 0.024), (0.248, 0.005, 0.016), mats["stool_pp"], bevel=0.001)
        mb.add_box((offset, 0.0, h_total - 0.024), (0.005, 0.248, 0.016), mats["stool_pp"], bevel=0.001)

    return mb.build_mesh(name)


# ---------------------------------------------------------------------------
# 7. 资产 #4：测试工位瓦楞纸箱（摇盖中缝 + BOPP 封箱胶带 + 扣手槽 + 匿名包装贴）
# ---------------------------------------------------------------------------


def _build_carton_box_mesh(name: str, mats: dict[str, bpy.types.Material]) -> bpy.types.Mesh:
    """构建瓦楞纸箱本体（0.340 × 0.420 × 0.420 m，底面精确 Z=0.000）。"""
    mb = MeshBuilder(name)

    w, d, h = 0.340, 0.420, 0.420
    hw, hd = w * 0.5, d * 0.5
    flap_t = 0.0055  # 瓦楞纸板厚 5.5 mm
    body_h = h - flap_t  # 箱身主体顶至 0.4145，顶上叠加双对折摇盖总高精确 0.420

    # 1) 箱身主壳（带微倒角压痕棱边，底部接地 Z=0.000）
    mb.add_box((0.0, 0.0, body_h * 0.5), (w, d, body_h), mats["carton_paper"], bevel=0.0035, segments=2)

    # 2) 顶部内盖暗层（从双摇盖 4 mm 中缝隐约露出真实内摇盖阴影）
    mb.add_box((0.0, 0.0, body_h + 0.0012), (0.042, d - 0.012, 0.0025), mats["carton_inner"])

    # 3) 顶部左右对折外摇盖（X=0 留 4 mm 真实中缝，微翘 1.2 mm 呈现手工封箱张力）
    seam_half = 0.0022
    flap_w = hw - seam_half
    for sx in (-1.0, 1.0):
        rot_tilt = Matrix.Rotation(sx * radians(-0.65), 3, "Y")
        mb.add_box(
            (sx * (seam_half + flap_w * 0.5), 0.0, body_h + flap_t * 0.5 + 0.0005),
            (flap_w, d - 0.002, flap_t),
            mats["carton_paper"],
            rot=rot_tilt,
            bevel=0.0014,
            segments=2,
        )

    # 4) 底部对折封底线微凹压痕（让近景底部有折叠结构感）
    mb.add_box((0.0, -hd - 0.0002, 0.006), (0.004, 0.001, 0.012), mats["carton_inner"])

    # 5) 两侧（-X / +X）居中跑道形搬运扣手槽（内凹暗腔 + 瓦楞纸边护圈）
    slot_z = 0.318
    slot_w = 0.092  # 沿 Y
    slot_h = 0.026  # 沿 Z
    for sx in (-1.0, 1.0):
        # 扣手外沿微凸切边折痕（极薄 0.8 mm，不越界过大）
        mb.add_box(
            (sx * (hw + 0.0003), 0.0, slot_z),
            (0.0012, slot_w + 0.006, slot_h + 0.006),
            mats["carton_paper"],
            bevel=0.0005,
        )
        # 扣手暗腔（居中椭圆感，由中央矩形+两端半圆柱拼出平滑跑道口）
        mb.add_box(
            (sx * (hw + 0.0009), 0.0, slot_z),
            (0.0010, slot_w - slot_h, slot_h),
            mats["carton_inner"],
        )
        for sy in (-1.0, 1.0):
            mb.add_cylinder(
                (sx * (hw + 0.0004), sy * (slot_w - slot_h) * 0.5, slot_z),
                (sx * (hw + 0.0014), sy * (slot_w - slot_h) * 0.5, slot_z),
                slot_h * 0.5,
                mats["carton_inner"],
                sides=14,
            )

    # 6) BOPP 琥珀色半透封箱胶带（宽 50 mm，紧贴顶部中缝并向前后两侧折贴 68 mm）
    tape_w = 0.050
    tape_t = 0.0007
    tape_drop = 0.068
    z_top_tape = h + 0.0013
    # 顶面主带
    mb.add_box((0.0, 0.0, z_top_tape), (tape_w, d + 0.0016, tape_t), mats["carton_tape"], bevel=0.0002)
    # 前后垂翼（紧贴 -Y 与 +Y 箱面）
    for sy in (-1.0, 1.0):
        mb.add_box(
            (0.0, sy * (hd + 0.0006), h - tape_drop * 0.5 + 0.001),
            (tape_w, tape_t, tape_drop),
            mats["carton_tape"],
            bevel=0.0002,
        )
    # 前后沿防拆横向加固短胶带（工字封箱常见细节）
    for sy in (-1.0, 1.0):
        mb.add_box(
            (0.0, sy * (hd - 0.014), z_top_tape + 0.0003),
            (w - 0.006, 0.028, tape_t),
            mats["carton_tape"],
            bevel=0.0002,
        )

    return mb.build_mesh(name)


def _build_carton_label_mesh(name: str, mats: dict[str, bpy.types.Material]) -> bpy.types.Mesh:
    """构建贴合纸箱前面（-Y）的匿名热敏规格物流贴纸与小号质检贴。

    保留原父对象「机箱纸箱」与子对象原局部坐标 `loc=(-0.0532, -0.212, 0.223)`，
    使贴纸紧贴纸箱前面（父坐标 Y=-0.210 -> 子坐标 Y=+0.0014）。
    """
    mb = MeshBuilder(name)

    # 主匿名规格/条码贴纸（宽 132 mm × 高 188 mm，轻微手工偏斜 1.2°）
    lw, lh = 0.132, 0.188
    y_back = 0.0018   # 父坐标 Y = -0.212 + 0.0018 = -0.2102（紧贴纸箱前面 -0.210）
    y_front = 0.0012  # 厚 0.6 mm，面向 -Y
    ang = radians(1.2)
    ca, sa = cos(ang), sin(ang)
    cx, cz = 0.005, -0.015

    def rot_xz(dx: float, dz: float, yv: float):
        return (cx + dx * ca - dz * sa, yv, cz + dx * sa + dz * ca)

    # 纸张底托微厚度
    mb.add_box(
        (cx, (y_back + y_front) * 0.5 + 0.0001, cz),
        (lw, 0.0006, lh),
        mats["carton_qc"],
        rot=Matrix.Rotation(-ang, 3, "Y"),
    )
    # 带精准 UV 的正面印刷图层（直接按顶点索引绑定端正朝上的 UV，不受法线重算翻转影响）
    p00 = rot_xz(-lw * 0.5, -lh * 0.5, y_front)  # 左下 (u=0, v=0)
    p10 = rot_xz(lw * 0.5, -lh * 0.5, y_front)   # 右下 (u=1, v=0)
    p11 = rot_xz(lw * 0.5, lh * 0.5, y_front)    # 右上 (u=1, v=1)
    p01 = rot_xz(-lw * 0.5, lh * 0.5, y_front)   # 左上 (u=0, v=1)
    mb.add_quad_uv(p00, p10, p11, p01, mats["carton_label"], uvs=((0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)))

    # 右上方小号白色出厂质检副贴纸（同属包装贴对象，偏斜 -2.5°）
    mb.add_box(
        (0.148, 0.0015, 0.118),
        (0.054, 0.0006, 0.032),
        mats["carton_qc"],
        rot=Matrix.Rotation(radians(2.5), 3, "Y"),
    )

    return mb.build_mesh(name)


# ---------------------------------------------------------------------------
# 8. 资产 #5：测试工位 ATX 中塔白色立式机箱（机身 + 立体前面板）
# ---------------------------------------------------------------------------


def _build_white_pc_body_mesh(name: str, mats: dict[str, bpy.types.Material]) -> bpy.types.Mesh:
    """构建 ATX 中塔白色立式机箱本体（宽 214 mm × 深 452 mm × 高 440 mm，接地 Z=0.000）。"""
    mb = MeshBuilder(name)

    w = 0.214   # 略收 6 mm 留足与右侧转椅底架的安全净距
    d = 0.452   # 机身钢壳 Y: [-0.222, +0.230]（前端留给独立前面板扣合）
    h = 0.440
    foot_h = 0.014
    body_h = h - foot_h
    body_zc = foot_h + body_h * 0.5
    y_mid = 0.004
    y_front = y_mid - d * 0.5  # -0.222
    y_rear = y_mid + d * 0.5   # +0.230

    # 1) 4 枚底脚（黑色橡胶防滑脚垫 + 银色金属装饰环，底面精确 Z=0.000）
    for sx in (-1.0, 1.0):
        for sy in (-1.0, 1.0):
            fx = sx * (w * 0.5 - 0.026)
            fy = y_mid + sy * (d * 0.5 - 0.044)
            mb.add_cylinder((fx, fy, 0.0), (fx, fy, 0.005), 0.017, mats["pc_rubber"], r1=0.018, sides=18)
            mb.add_cylinder((fx, fy, 0.005), (fx, fy, foot_h + 0.002), 0.0185, mats["pc_metal"], r1=0.0195, sides=18)

    # 2) 主体钢制内框架（左右略收 3 mm，使可拆卸侧板边缘呈现清晰真实拼缝）
    mb.add_box((0.0, y_mid, body_zc), (w - 0.006, d - 0.002, body_h - 0.002), mats["pc_steel"], bevel=0.0025)

    # 3) 独立顶盖钢板 + 顶部防尘磁吸散热格栅（后半区）
    mb.add_box((0.0, y_mid, h - 0.005), (w - 0.003, d - 0.002, 0.010), mats["pc_steel"], bevel=0.0022)
    # 顶部散热网凹框与暗灰冲孔网底
    mb.add_box((0.0, y_mid + 0.036, h - 0.0002), (0.132, 0.248, 0.0018), mats["pc_trim"], bevel=0.0006)
    mb.add_box((0.0, y_mid + 0.036, h + 0.0002), (0.122, 0.238, 0.0014), mats["pc_mesh"])
    # 顶部格栅横筋
    for k in range(11):
        gy = y_mid - 0.072 + k * 0.0215
        mb.add_box((0.0, gy, h + 0.0008), (0.120, 0.0025, 0.0010), mats["pc_trim"])

    # 4) 左右独立可拆卸冲压侧板（微凸 1.8 mm，四周形成 2 mm 真实阴影分缝）
    panel_h = body_h - 0.018
    panel_d = d - 0.010
    for sx in (-1.0, 1.0):
        px = sx * (w * 0.5 - 0.0015)
        mb.add_box((px, y_mid + 0.001, body_zc), (0.004, panel_d, panel_h), mats["pc_steel"], bevel=0.0014)
        # 侧板后部拉手折凹与上下两颗滚花手拧螺丝
        mb.add_box((sx * (w * 0.5 - 0.0003), y_rear - 0.018, body_zc), (0.0025, 0.016, 0.068), mats["pc_trim"], bevel=0.0006)
        for sz in (foot_h + 0.055, h - 0.055):
            # 螺丝位于背板边缘外侧，方便免工具旋拧
            mb.add_cylinder(
                (sx * (w * 0.5 - 0.010), y_rear - 0.002, sz),
                (sx * (w * 0.5 - 0.010), y_rear + 0.0085, sz),
                0.0048,
                mats["pc_metal"],
                sides=12,
            )

    # 左侧板（-X）与右侧板（+X）中下部细长通风百叶阵列（老款办公白机箱标志性散热孔）
    for sx in (-1.0, 1.0):
        vx = sx * (w * 0.5 + 0.0007)
        for row in range(6):
            vz = foot_h + 0.118 + row * 0.014
            mb.add_box((vx, y_mid - 0.015, vz), (0.0012, 0.145, 0.0045), mats["pc_cavity"])

    # 5) 背面（+Y）完整 ATX 结构细节：主板 I/O 银挡板、120 mm 排气扇、7 槽 PCIe、下置电源位
    # 主板 I/O 凹框（左偏）
    mb.add_box((-0.056, y_rear + 0.0004, 0.295), (0.046, 0.002, 0.158), mats["pc_metal"], bevel=0.0005)
    for pz in (0.235, 0.268, 0.302, 0.336):
        mb.add_box((-0.056, y_rear + 0.0012, pz), (0.022, 0.0015, 0.014), mats["pc_cavity"])

    # 后置 120 mm 排气扇位（右偏）
    fan_x, fan_z = 0.032, 0.326
    mb.add_cylinder((fan_x, y_rear - 0.001, fan_z), (fan_x, y_rear + 0.0016, fan_z), 0.054, mats["pc_cavity"], sides=24)
    # 排气扇护网同心环与十字支撑条
    for bar_ang in (0.0, 45.0, 90.0, 135.0):
        mb.add_box(
            (fan_x, y_rear + 0.0020, fan_z),
            (0.106, 0.0012, 0.0032),
            mats["pc_mesh"],
            rot=Matrix.Rotation(radians(bar_ang), 3, "Y"),
        )

    # 7 条横置 PCIe 扩展槽挡板（带螺丝与缝隙）
    mb.add_box((-0.012, y_rear + 0.0005, 0.175), (0.128, 0.002, 0.125), mats["pc_cavity"])
    for slot_i in range(7):
        sz = 0.124 + slot_i * 0.017
        mb.add_box((-0.014, y_rear + 0.0014, sz), (0.118, 0.0016, 0.011), mats["pc_metal"])

    # 下置 ATX 电源位（宽 150 × 高 86 mm，含电源三脚插座与蜂窝格栅底）
    mb.add_box((0.0, y_rear + 0.0006, foot_h + 0.048), (0.150, 0.0022, 0.084), mats["pc_mesh"], bevel=0.0008)
    mb.add_box((-0.046, y_rear + 0.0018, foot_h + 0.044), (0.030, 0.002, 0.022), mats["pc_cavity"])
    mb.add_box((-0.016, y_rear + 0.0018, foot_h + 0.044), (0.016, 0.002, 0.020), mats["pc_rubber"])

    # 前端暗影扣合槽（防止前面板接缝露光）
    mb.add_box((0.0, y_front - 0.001, body_zc), (w - 0.014, 0.004, body_h - 0.014), mats["pc_cavity"])

    return mb.build_mesh(name)


def _build_white_pc_front_mesh(name: str, mats: dict[str, bpy.types.Material]) -> bpy.types.Mesh:
    """构建白色立式机箱独立 ABS 塑料前面板（光驱位 + IO 面板按键/接口 + 立体百叶进风格栅）。

    保留原父子坐标关系：父对象 loc=(0.59, 7.59, 0.0)，本对象 loc=(0.001, -0.2353, 0.227)。
    机身钢壳前端位于父 Y=-0.222 -> 本对象局部 Y=+0.0133；面板最前端在局部 Y=-0.012（世界 Y=7.3427）。
    """
    mb = MeshBuilder(name)

    pw = 0.210   # 略宽于原 0.190 与 214 mm 机身优雅收齐，两端带 2 mm 弧面倒角
    ph = 0.422   # 对应世界 Z = 0.227 ± 0.211 = [0.016, 0.438]，精准对齐钢壳 [0.014, 0.440]
    y_back = 0.0135
    y_face = -0.0105
    pd = y_back - y_face  # 厚 24 mm 立体 ABS 塑料前面板
    y_mid = (y_back + y_face) * 0.5

    # 1) 主 ABS 前面板壳体（两侧微弧倒角）
    mb.add_box((0.0, y_mid, 0.0), (pw, pd, ph), mats["pc_abs"], bevel=0.0045, segments=3)

    # 左右侧边进风微缝装饰灰条
    for sx in (-1.0, 1.0):
        mb.add_box((sx * (pw * 0.5 - 0.004), y_face + 0.004, 0.0), (0.004, 0.007, ph - 0.022), mats["pc_trim"])

    # 2) 上部 2 个 5.25 寸光驱挡板位（宽 148 × 高 42 mm，带深阴影分缝与弹出小键）
    for idx, z_bay in enumerate((0.168, 0.120)):
        # 凹槽阴影框
        mb.add_box((0.0, y_face - 0.0003, z_bay), (0.154, 0.0022, 0.044), mats["pc_cavity"])
        # 独立微凸光驱挡板
        mb.add_box((0.0, y_face - 0.0014, z_bay), (0.148, 0.0032, 0.039), mats["pc_abs"], bevel=0.0010)
        if idx == 0:
            # 顶部光驱位刻画托盘横缝、微小紧急退盘孔与细长弹出按键
            mb.add_box((0.0, y_face - 0.0030, z_bay + 0.003), (0.132, 0.0010, 0.0022), mats["pc_cavity"])
            mb.add_box((0.052, y_face - 0.0034, z_bay - 0.010), (0.018, 0.0018, 0.0055), mats["pc_trim"], bevel=0.0005)
            mb.add_cylinder((-0.048, y_face - 0.0035, z_bay - 0.010), (-0.048, y_face - 0.0025, z_bay - 0.010), 0.0018, mats["pc_cavity"], sides=10)

    # 3) 中上部 3.5 寸读卡器/扩展槽装饰条 + 前置 I/O 功能面板
    z_io = 0.054
    # 浅灰内凹 I/O 面板装饰条
    mb.add_box((0.0, y_face - 0.0008, z_io), (0.156, 0.0025, 0.052), mats["pc_trim"], bevel=0.0012)
    mb.add_box((0.0, y_face - 0.0016, z_io + 0.016), (0.146, 0.0016, 0.012), mats["pc_cavity"])  # 3.5" 扩展卡槽缝

    # 圆形带银边大电源键（左侧偏中）
    pwr_x, pwr_z = -0.052, z_io - 0.010
    mb.add_cylinder((pwr_x, y_face - 0.0038, pwr_z), (pwr_x, y_face - 0.0015, pwr_z), 0.0115, mats["pc_metal"], sides=20)
    mb.add_cylinder((pwr_x, y_face - 0.0046, pwr_z), (pwr_x, y_face - 0.0032, pwr_z), 0.0092, mats["pc_abs"], sides=20)
    # 小号重启按键
    mb.add_cylinder((-0.028, y_face - 0.0038, pwr_z), (-0.028, y_face - 0.0015, pwr_z), 0.0042, mats["pc_metal"], sides=14)
    # 2× USB-A 3.0/2.0 前置接口（金属外框 + 深暗腔 + 蓝色/黑色舌片）
    for ux, mat_tongue in ((0.002, mats["pc_usb_blue"]), (0.026, mats["pc_trim"])):
        mb.add_box((ux, y_face - 0.0022, pwr_z), (0.015, 0.0022, 0.0075), mats["pc_metal"])
        mb.add_box((ux, y_face - 0.0028, pwr_z), (0.013, 0.0018, 0.0056), mats["pc_cavity"])
        mb.add_box((ux, y_face - 0.0030, pwr_z + 0.0010), (0.0115, 0.0012, 0.0020), mat_tongue)
    # 2× 3.5 mm 音频圆孔（绿/粉标准色环）
    for ax, mat_ring in ((0.050, mats["pc_audio_g"]), (0.064, mats["pc_audio_p"])):
        mb.add_cylinder((ax, y_face - 0.0028, pwr_z), (ax, y_face - 0.0015, pwr_z), 0.0036, mat_ring, sides=14)
        mb.add_cylinder((ax, y_face - 0.0032, pwr_z), (ax, y_face - 0.0022, pwr_z), 0.0020, mats["pc_cavity"], sides=12)

    # 4) 中下部大面积立体进风格栅（内衬暗灰金属网 + 14 道立体倾角百叶条）
    grille_zc = -0.095
    grille_w = 0.154
    grille_h = 0.196
    # 外框与暗灰金属防尘网背衬
    mb.add_box((0.0, y_face - 0.0005, grille_zc), (grille_w + 0.008, 0.0028, grille_h + 0.008), mats["pc_trim"], bevel=0.0012)
    mb.add_box((0.0, y_face - 0.0012, grille_zc), (grille_w, 0.0020, grille_h), mats["pc_mesh"])
    # 14 道立体微倾百叶进风条（赋予真实光影节奏）
    rot_slat = Matrix.Rotation(radians(-18.0), 3, "X")
    for k in range(14):
        sz = (grille_zc - grille_h * 0.5 + 0.011) + k * ((grille_h - 0.022) / 13.0)
        mb.add_box((0.0, y_face - 0.0030, sz), (grille_w - 0.006, 0.0048, 0.0046), mats["pc_abs"], rot=rot_slat, bevel=0.0006)
    # 中央竖向加强细筋
    for sx in (-0.046, 0.046):
        mb.add_box((sx, y_face - 0.0020, grille_zc), (0.0035, 0.0028, grille_h - 0.004), mats["pc_abs"])

    return mb.build_mesh(name)


# ---------------------------------------------------------------------------
# 9. 原位替换工具与主入口 apply(scene)
# ---------------------------------------------------------------------------


def _find_by_path(scene: bpy.types.Scene, path: str) -> bpy.types.Object | None:
    for obj in scene.objects:
        if obj.get(PATH_KEY) == path:
            return obj
    return None


def _swap_mesh(obj: bpy.types.Object, new_mesh: bpy.types.Mesh) -> int:
    """原位替换网格数据块，保留原对象、自定义属性、父子关系与集合归属。"""
    old_mesh = obj.data
    obj.data = new_mesh
    if old_mesh is not None and old_mesh.users == 0:
        bpy.data.meshes.remove(old_mesh)
    return len(new_mesh.polygons)


def apply(scene: bpy.types.Scene, **kwargs) -> dict:
    """在当前场景原位精修门厅桶装水与测试工位 5 类资产（10 个对象），返回统计字典。"""
    del kwargs  # 兼容总装脚本可选参数，不新增相机或修改场景全局设置

    mats = _build_palette()

    upgraded: list[str] = []
    missing: list[str] = []
    total_polys = 0
    total_verts = 0

    def _run_upgrade(path: str, build_fn, *, snap_ground_z0: bool = False):
        nonlocal total_polys, total_verts
        obj = _find_by_path(scene, path)
        if obj is None or obj.type != "MESH":
            missing.append(path)
            return
        if snap_ground_z0:
            obj.location.z = 0.0
        new_mesh = build_fn(obj.name + " · 精修网格")
        polys = _swap_mesh(obj, new_mesh)
        total_polys += polys
        total_verts += len(new_mesh.vertices)
        upgraded.append(path)

    # 1. 玄关桶装水 A / B（液位与提环朝向微差异，增强自然真实感）
    _run_upgrade(
        "玄关/桶装水 A",
        lambda mname: _build_water_jug_mesh(mname, mats, water_level=0.368, handle_yaw_deg=32.0),
        snap_ground_z0=True,
    )
    _run_upgrade(
        "玄关/桶装水 B",
        lambda mname: _build_water_jug_mesh(mname, mats, water_level=0.354, handle_yaw_deg=-24.0),
        snap_ground_z0=True,
    )

    # 2. 北墙展陈 / 壁挂大屏（保留原点与子对象「壁挂大屏 · 屏线」）
    _run_upgrade(
        "北墙展陈/壁挂大屏",
        lambda mname: _build_wall_tv_mesh(mname, mats),
        snap_ground_z0=False,
    )

    # 3. 测试工位 / 方凳 01..03（修正原 1.8 mm 悬空，严丝合缝接地 Z=0.000）
    for idx in ("01", "02", "03"):
        _run_upgrade(
            f"测试工位/方凳 {idx}",
            lambda mname: _build_plastic_stool_mesh(mname, mats),
            snap_ground_z0=True,
        )

    # 4. 测试工位 / 机箱纸箱 & 包装贴
    _run_upgrade(
        "测试工位/机箱纸箱",
        lambda mname: _build_carton_box_mesh(mname, mats),
        snap_ground_z0=True,
    )
    _run_upgrade(
        "测试工位/机箱纸箱/包装贴",
        lambda mname: _build_carton_label_mesh(mname, mats),
        snap_ground_z0=False,
    )

    # 5. 测试工位 / 白色机箱 & 前面板
    _run_upgrade(
        "测试工位/白色机箱",
        lambda mname: _build_white_pc_body_mesh(mname, mats),
        snap_ground_z0=True,
    )
    _run_upgrade(
        "测试工位/白色机箱/前面板",
        lambda mname: _build_white_pc_front_mesh(mname, mats),
        snap_ground_z0=False,
    )

    bpy.context.view_layer.update()

    return {
        "upgraded_count": len(upgraded),
        "upgraded_paths": upgraded,
        "missing_paths": missing,
        "created_materials": len(mats),
        "total_verts": total_verts,
        "total_polys": total_polys,
    }
