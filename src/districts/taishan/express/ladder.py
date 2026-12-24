# SPDX-License-Identifier: GPL-3.0-only
"""靠在寄件区前檐的木梯。踏档、梯梁和螺栓共用同一倾斜面。"""
from math import cos, hypot, pi, sin, tau

from kit import material, mesh, rod


FLOOR = -.010
LEAN = .0731
C = 1 / hypot(1, LEAN)
S = LEAN * C
CENTER = 13.454
RAILS = (CENTER-.2905, CENTER+.2905)
HALF_DEPTH = .034
TREAD = .036


def _point(x, depth, z):
    """z 为梯梁中心线上的标高，depth 沿靠梯法线朝棚内。"""
    return x, -.493 + LEAN * (z - FLOOR) + C * depth, z - S * depth


def _timber(name, x, depth, z, width, thick, height, color, upright=False, slope=0):
    # 用四分之一圆扫过每条边，保留 GLB 中的端面和倒角。
    r = .0036
    u, v, h = width/2 - r, thick/2 - r, height/2 - r
    co = 1/hypot(1, slope)
    si = slope*co
    vertices, faces = [], []
    n = 20
    for side in (-1, 1):
        for step in range(5):
            a = pi/8 * (4-step if side < 0 else step)
            radius = max(.00025, r*cos(a))
            dz = side * (h + r*sin(a))
            start = len(vertices)
            for i, (sx, sy) in enumerate(((1,1), (-1,1), (-1,-1), (1,-1))):
                for j in range(5):
                    b = i*pi/2 + j*pi/8
                    dx = sx*u + radius*cos(b)
                    xx = x + co*dx + si*dz
                    d = depth + sy*v + radius*sin(b)
                    # 梯梁两端水平截断，两个梯脚都整面落在水泥地上。
                    zz = z+dz+S*d if upright else z+C*(co*dz - si*dx)
                    vertices.append(_point(xx, d, zz))
            if start:
                for j in range(n):
                    p, q = start+j, start+(j+1)%n
                    faces.append((p-n, q-n, q, p))
    faces.extend((tuple(reversed(range(n))), tuple(range(start, start+n))))
    mesh(name, vertices, faces, color)


def _fastener(x, z, steel, washer):
    # 垫圈和六角帽沿踏档正面的法线排布。
    front = -HALF_DEPTH - TREAD
    rod('靠梯/垫圈', _point(x, front+.0003, z),
        _point(x, front-.0016, z), .011, washer, 20)
    verts, faces = [], []
    for offset, radius in ((.0015, .0076), (.0056, .0076), (.0066, .0065)):
        start = len(verts)
        for i in range(6):
            a = i*tau/6 + 3*z + x
            verts.append(_point(x+radius*cos(a), front-offset, z+C*radius*sin(a)))
            if start:
                p, q = start+i, start+(i+1)%6
                faces.append((p-6, q-6, q, p))
    faces.extend(((5,4,3,2,1,0), (12,13,14,15,16,17)))
    mesh('靠梯/六角帽', verts, faces, steel)


def build():
    timber = material('木梯纵木', '#A37B51', .64)
    woods = (material('木梯横木', '#B78C5A', .63),
             material('木梯横木浅', '#BE9563', .64),
             material('木梯横木深', '#AC8051', .62))
    steel = material('梯帽发黑钢', '#59544B', .37, .79)
    washer = material('梯档垫圈', '#918C81', .43, .69)
    white = material('梯撑灰白漆', '#EBE7D8', .52)
    top = 2.914
    for side, x in zip((-1, 1), RAILS):
        _timber('靠梯/外梁', x, 0, (FLOOR+top)/2, .043, 2*HALF_DEPTH,
                top-FLOOR, timber, upright=True)
        _timber('靠梯/内木条', CENTER+side*.245, -.010, (FLOOR+top)/2,
                .037, .048, top-FLOOR, timber, upright=True)
        # 实拍 01:40 两组人字撑，浅色下撑较宽，端头藏在梯档后侧。
        for j, width, color in ((1, .054, white), (3, .029, timber)):
            rise = .309/C
            _timber('靠梯/人字撑', CENTER+side*.108, -.020, .232+.309*(j+.5),
                    width, .028, hypot(.156, rise), color, slope=-side*.156/rise)
    for j, tone in enumerate((2, 0, 1, 0, 0, 2, 1, 0, 1)):
        z = .232 + .309*j
        _timber('靠梯/踏档', CENTER, -HALF_DEPTH-TREAD/2, z,
                .647, TREAD, .065, woods[tone])
        for x in RAILS:
            _fastener(x, z, steel, washer)
