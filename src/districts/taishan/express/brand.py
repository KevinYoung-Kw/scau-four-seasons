# SPDX-License-Identifier: GPL-3.0-only
"""校名组合沿用校园库 scau-logo-green.svg，标识权利归校方。

只解析现有字形和徽章的路径。经 Blender 内置 SVG 解析器展开圆弧后，
按同一图形的多个轮廓镂空，直接交给站点网格收集器，不导入场景对象。
"""
from functools import lru_cache
from math import ceil, sqrt
from pathlib import Path
from xml.etree import ElementTree

from kit import mesh

SOURCE = Path(__file__).resolve().parents[4] / 'engine/content/campus/scau-logo-green.svg'


def _paths(data):
    from io_curve_svg.import_svg import SVGPathParser
    from mathutils import Vector
    from mathutils.geometry import interpolate_bezier

    parser = SVGPathParser(data, True)
    parser.parse()
    for spline in parser.getSplines():
        points = spline['points']
        contour = []
        for a, b in zip(points, points[1:] + points[:1]):
            p = Vector((a['x'], a['y']))
            q = Vector((b['x'], b['y']))
            h = Vector(a['handle_right'] or p)
            k = Vector(b['handle_left'] or q)
            if p == h and q == k:
                contour.append(p)
            else:
                span = (p-h).length + (h-k).length + (k-q).length
                n = max(3, min(29, ceil(2.3*sqrt(span)) + 1))
                contour.extend(interpolate_bezier(p, h, k, q, n)[:-1])
        if len(contour) >= 3:
            yield contour


def _clip(poly, boundary):
    # 校徽中央五道山形线条裁切在内圆中。边界轮廓为凸多边形。
    for a, b in zip(boundary, boundary[1:] + boundary[:1]):
        if not poly:
            break
        result = []
        d = b-a
        s = poly[-1]
        u = d.cross(s-a)
        for t in poly:
            v = d.cross(t-a)
            if (u >= 0) != (v >= 0):
                result.append(s.lerp(t, u/(u-v)))
            if v >= 0:
                result.append(t)
            s, u = t, v
        poly = result
    return poly


@lru_cache(maxsize=1)
def _art():
    from io_curve_svg.import_svg import SVGParseTransform
    from mathutils import Matrix, Vector
    from mathutils.geometry import tessellate_polygon

    root = ElementTree.parse(SOURCE).getroot()
    _, _, w, h = map(float, root.attrib['viewBox'].split())
    vertices, faces = [], []

    def geometry(node, transform):
        if node.tag.endswith('rect'):
            u, v = float(node.attrib['width']), float(node.attrib['height'])
            paths = [[Vector(p) for p in ((0, 0), (u, 0), (u, v), (0, v))]]
        else:
            paths = _paths(node.attrib['d'])
        return [[(transform @ p.to_3d()).to_2d() for p in path] for path in paths]

    clip = root.find(".//{*}clipPath[@id='clip-path-2']/{*}path")
    boundary, = geometry(clip, SVGParseTransform(clip.attrib['transform']))
    if sum(a.cross(b) for a, b in zip(boundary, boundary[1:]+boundary[:1])) < 0:
        boundary.reverse()

    def visit(node, parent, mask=None):
        tag = node.tag.rsplit('}', 1)[-1]
        if tag == 'defs':
            return
        matrix = parent
        if 'transform' in node.attrib:
            matrix = parent @ SVGParseTransform(node.attrib['transform'])
        if node.get('clip-path') == 'url(#clip-path-2)':
            mask = [(matrix @ v.to_3d()).to_2d() for v in boundary]
        if tag in ('path', 'rect'):
            contours = geometry(node, matrix)
            if mask:
                contours = [p for c in contours if len(p := _clip(c, mask)) >= 3]
            pts = [p for contour in contours for p in contour]
            base = len(vertices)
            vertices.extend(((u-w/2)/w, (h/2-v)/w) for u, v in pts)
            for a, b, c in tessellate_polygon(contours):
                turn = (pts[b]-pts[a]).cross(pts[c]-pts[a])
                if abs(turn) < 1e-6:
                    continue
                if turn > 0:
                    b, c = c, b
                faces.append((base+a, base+b, base+c))
        for child in node:
            visit(child, matrix, mask)

    visit(root, Matrix.Identity(4))
    # 复合路径的重合端点和共线点可能未被三角化使用，排除这些游离顶点。
    used = sorted({index for face in faces for index in face})
    remap = {old: new for new, old in enumerate(used)}
    return ([vertices[i] for i in used],
            [tuple(remap[i] for i in face) for face in faces])


def crest(x, y, z, width, color):
    """组合标记的中心、总宽、颜色。正面朝局部 -Y。"""
    vertices, faces = _art()
    mesh('门楣/校徽与校名', [(x+u*width, y, z+v*width) for u, v in vertices],
         faces, color)
