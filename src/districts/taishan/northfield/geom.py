# SPDX-License-Identifier: GPL-3.0-only
"""TS-013 通用轻量 Blender 几何构造工具（纯 mesh.from_pydata，零 bpy.ops 慢开销）。"""
from __future__ import annotations
import math
import bpy
from mathutils import Vector


def assign(obj, mat):
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    return obj


def _new_obj(collection, name, verts, faces, mat, smooth=False):
    me = bpy.data.meshes.new(name + "Mesh")
    me.from_pydata(verts, [], faces)
    me.update()
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    ob = bpy.data.objects.new(name, me)
    collection.objects.link(ob)
    return assign(ob, mat)


def add_box(collection, name, center, size, mat, yaw=0.0):
    x, y, z = center
    w, d, h = size
    c, s = math.cos(yaw), math.sin(yaw)
    verts = []
    for zz in (-h / 2, h / 2):
        for u, v in ((-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2)):
            verts.append((x + u * c - v * s, y + u * s + v * c, z + zz))
    faces = [
        (0, 1, 2, 3), (4, 7, 6, 5),
        (0, 4, 5, 1), (1, 5, 6, 2),
        (2, 6, 7, 3), (3, 7, 4, 0),
    ]
    return _new_obj(collection, name, verts, faces, mat)


def add_cylinder(collection, name, center, radius, depth, mat, vertices=12, yaw=0.0):
    cx, cy, cz = center
    z0, z1 = cz - depth / 2, cz + depth / 2
    verts = []
    for z in (z0, z1):
        for i in range(vertices):
            a = yaw + 2.0 * math.pi * i / vertices
            verts.append((cx + radius * math.cos(a), cy + radius * math.sin(a), z))
    faces = [tuple(reversed(range(vertices))), tuple(range(vertices, 2 * vertices))]
    for i in range(vertices):
        j = (i + 1) % vertices
        faces.append((i, j, vertices + j, vertices + i))
    return _new_obj(collection, name, verts, faces, mat, smooth=vertices >= 10)


def add_cylinder_between(collection, name, a, b, radius, mat, vertices=10):
    va, vb = Vector(a), Vector(b)
    diff = vb - va
    length = diff.length
    if length < 1e-6:
        return None
    z_axis = diff / length
    ref = Vector((0.0, 0.0, 1.0)) if abs(z_axis.z) < 0.95 else Vector((1.0, 0.0, 0.0))
    x_axis = ref.cross(z_axis).normalized()
    y_axis = z_axis.cross(x_axis).normalized()
    verts = []
    for base in (va, vb):
        for i in range(vertices):
            ang = 2.0 * math.pi * i / vertices
            p = base + (x_axis * math.cos(ang) + y_axis * math.sin(ang)) * radius
            verts.append((p.x, p.y, p.z))
    faces = [tuple(reversed(range(vertices))), tuple(range(vertices, 2 * vertices))]
    for i in range(vertices):
        j = (i + 1) % vertices
        faces.append((i, j, vertices + j, vertices + i))
    ob = _new_obj(collection, name, verts, faces, mat, smooth=vertices >= 10)
    # 盘面与轴承端面保持平整，圆周侧壁平滑。
    ob.data.polygons[0].use_smooth = ob.data.polygons[1].use_smooth = False
    return ob


def add_dome_cap(collection, name, center, radius, mat, segments=12, rings=4):
    """柱顶圆拱防雨帽（上半球）。"""
    cx, cy, cz = center
    verts = []
    for r_idx in range(rings):
        phi = (math.pi / 2) * (r_idx / rings)
        rr = radius * math.cos(phi)
        zz = cz + radius * math.sin(phi)
        for s_idx in range(segments):
            th = 2.0 * math.pi * s_idx / segments
            verts.append((cx + rr * math.cos(th), cy + rr * math.sin(th), zz))
    top_idx = len(verts)
    verts.append((cx, cy, cz + radius))
    faces = [tuple(reversed(range(segments)))]
    for r_idx in range(rings - 1):
        row0 = r_idx * segments
        row1 = (r_idx + 1) * segments
        for s_idx in range(segments):
            nxt = (s_idx + 1) % segments
            faces.append((row0 + s_idx, row0 + nxt, row1 + nxt, row1 + s_idx))
    last_row = (rings - 1) * segments
    for s_idx in range(segments):
        nxt = (s_idx + 1) % segments
        faces.append((last_row + s_idx, last_row + nxt, top_idx))
    return _new_obj(collection, name, verts, faces, mat, smooth=True)


def add_prism(collection, name, points, z0, z1, mat):
    pts = list(points)
    # 统一确保底面逆时针，避免翻转法线
    area2 = sum(
        pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1]
        for i in range(len(pts))
    )
    if area2 < 0:
        pts.reverse()
    verts = [(x, y, z0) for x, y in pts] + [(x, y, z1) for x, y in pts]
    n = len(pts)
    faces = [tuple(reversed(range(n))), tuple(range(n, 2 * n))]
    faces += [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    return _new_obj(collection, name, verts, faces, mat)


def add_ellipsoid(collection, name, center, scale, mat, segments=10, rings=6):
    """低多边形椭球，用于可替换校园树冠审阅代理。"""
    cx, cy, cz = center
    sx, sy, sz = scale
    verts = [(cx, cy, cz - sz)]
    for r_idx in range(1, rings):
        phi = -math.pi / 2 + math.pi * r_idx / rings
        cphi, sphi = math.cos(phi), math.sin(phi)
        for s_idx in range(segments):
            th = 2.0 * math.pi * s_idx / segments
            verts.append((cx + sx * cphi * math.cos(th),
                          cy + sy * cphi * math.sin(th),
                          cz + sz * sphi))
    top_idx = len(verts)
    verts.append((cx, cy, cz + sz))
    faces = []
    for s_idx in range(segments):
        nxt = (s_idx + 1) % segments
        faces.append((0, 1 + nxt, 1 + s_idx))
    for r_idx in range(rings - 2):
        row0 = 1 + r_idx * segments
        row1 = 1 + (r_idx + 1) * segments
        for s_idx in range(segments):
            nxt = (s_idx + 1) % segments
            faces.append((row0 + s_idx, row0 + nxt, row1 + nxt, row1 + s_idx))
    last_row = 1 + (rings - 2) * segments
    for s_idx in range(segments):
        nxt = (s_idx + 1) % segments
        faces.append((last_row + s_idx, last_row + nxt, top_idx))
    return _new_obj(collection, name, verts, faces, mat, smooth=True)


class MeshBatch:
    """将大量同类小构件（格栅条、围网丝、围墙铁艺竖杆等）合并为单一网格，保证零退化面且加载飞快。"""
    def __init__(self, name: str, mat):
        self.name = name
        self.mat = mat
        self.verts: list[tuple[float, float, float]] = []
        self.faces: list[tuple[int, ...]] = []
        self.face_uvs = {}

    def add_quad_uv(self, p0, p1, z0, z1, u0=0.0):
        """竖直网片用实际米数展开，沿围网累加 U，共用世界高度 V。"""
        x0, y0 = p0
        x1, y1 = p1
        length = math.hypot(x1 - x0, y1 - y0)
        if length < 1e-5 or z1 - z0 < 1e-5:
            raise ValueError("围网片的长度和高度必须为正")
        base = len(self.verts)
        self.verts.extend(((x0, y0, z0), (x1, y1, z0), (x1, y1, z1), (x0, y0, z1)))
        u1 = u0 + length
        self.face_uvs[len(self.faces)] = ((u0, z0), (u1, z0), (u1, z1), (u0, z1))
        self.faces.append((base, base + 1, base + 2, base + 3))

    def add_profile(self, origin, yaw, profile, width):
        """将局部 XZ 逆时针断面沿局部 Y 拉伸，用于加劲肋、百叶和雨檐。"""
        x, y, z = origin
        c, s = math.cos(yaw), math.sin(yaw)
        base, n = len(self.verts), len(profile)
        for v in (-width / 2, width / 2):
            for u, h in profile:
                self.verts.append((x + c * u - s * v, y + s * u + c * v, z + h))
        self.faces.append(tuple(range(base, base + n)))
        self.faces.append(tuple(reversed(range(base + n, base + 2 * n))))
        for i in range(n):
            a, b = base + i, base + (i + 1) % n
            self.faces.append((a, a + n, b + n, b))

    def add_tube(self, points, normal, radius, closed=False, sides=10):
        """扫掠平面弯管，共享相邻截面，消除折弯处的管口缝隙。开口端埋入连接件。"""
        path = [Vector(p) for p in points]
        axis = Vector(normal).normalized()
        base, count = len(self.verts), len(path)
        for i, point in enumerate(path):
            prev = path[i - 1] if i or closed else point
            nxt = path[(i + 1) % count] if closed or i + 1 < count else point
            radial = (nxt - prev).cross(axis).normalized()
            for j in range(sides):
                angle = math.tau * j / sides
                self.verts.append(tuple(point + radius * (axis * math.cos(angle) + radial * math.sin(angle))))
        for i in range(count if closed else count - 1):
            a, b = base + i * sides, base + ((i + 1) % count) * sides
            for j in range(sides):
                k = (j + 1) % sides
                self.faces.append((a + j, a + k, b + k, b + j))

    def add_box(self, center, size, yaw=0.0):
        x, y, z = center
        w, d, h = size
        c, s = math.cos(yaw), math.sin(yaw)
        base = len(self.verts)
        for zz in (-h / 2, h / 2):
            for u, v in ((-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2)):
                self.verts.append((x + u * c - v * s, y + u * s + v * c, z + zz))
        self.faces.extend([
            (base + 0, base + 1, base + 2, base + 3),
            (base + 4, base + 7, base + 6, base + 5),
            (base + 0, base + 4, base + 5, base + 1),
            (base + 1, base + 5, base + 6, base + 2),
            (base + 2, base + 6, base + 7, base + 3),
            (base + 3, base + 7, base + 4, base + 0),
        ])

    def add_rod(self, a, b, radius, vertices=6):
        va, vb = Vector(a), Vector(b)
        diff = vb - va
        length = diff.length
        if length < 1e-6:
            return
        z_axis = diff / length
        ref = Vector((0.0, 0.0, 1.0)) if abs(z_axis.z) < 0.95 else Vector((1.0, 0.0, 0.0))
        x_axis = ref.cross(z_axis).normalized()
        y_axis = z_axis.cross(x_axis).normalized()
        base = len(self.verts)
        for pt in (va, vb):
            for i in range(vertices):
                ang = 2.0 * math.pi * i / vertices
                p = pt + (x_axis * math.cos(ang) + y_axis * math.sin(ang)) * radius
                self.verts.append((p.x, p.y, p.z))
        self.faces.append(tuple(base + i for i in reversed(range(vertices))))
        self.faces.append(tuple(base + vertices + i for i in range(vertices)))
        for i in range(vertices):
            j = (i + 1) % vertices
            self.faces.append((base + i, base + j, base + vertices + j, base + vertices + i))

    def finish(self, collection, smooth=False):
        if not self.verts or not self.faces:
            return None
        ob = _new_obj(collection, self.name, self.verts, self.faces, self.mat, smooth=smooth)
        if self.face_uvs:
            # 使用同一张双面网片，避免重叠面和双倍透明阴影。
            self.mat.use_backface_culling = False
            layer = ob.data.uv_layers.new(name="UVMap", do_init=False)
            for index, coords in self.face_uvs.items():
                for loop, uv in zip(ob.data.polygons[index].loop_indices, coords):
                    layer.uv[loop].vector = uv
        return ob
