# SPDX-License-Identifier: GPL-3.0-only
"""泰山快递站空置钢架。货架长向沿局部 X，短边为斜撑面，尺寸以米为单位。"""
from math import hypot, pi

from kit import box, frame, material, mesh, rod


def _upright(height, side, steel):
    """一体折边立柱，朝向过道的窄面为开有通孔的钢板。"""
    length = height-.01
    n = max(1, round(length/.092))
    pitch = length/n
    verts, faces = [], []

    # 内外两层钢板的各条水平边共用顶点，每排中部抽掉一个孔再补孔壁。
    def edge(w, h):
        j = len(verts)
        verts.extend([(x, y, h) for y in (0, .0025) for x in (-w, w)])
        return [j, j+1, j+2, j+3]

    lines = [edge(.018, i*pitch) for i in range(n+1)]
    for i in range(n):
        z = (i+.5)*pitch
        lo = edge(.0043, z-.010)
        hi = edge(.0043, z+.010)
        outer = lines[i][:2] + lines[i+1][1::-1]
        inner = lo[:2] + hi[1::-1]
        for j in range(4):
            k = (j+1) % 4
            a, b, c, d = outer[j], outer[k], inner[k], inner[j]
            faces += [(a, b, c, d), (d+2, c+2, b+2, a+2), (d, c, c+2, d+2)]
            if j in (1, 3) or (j == 0 and i == 0) or (j == 2 and i == n-1):
                faces.append((a, a+2, b+2, b))
    mesh('货架/冲孔角钢', verts, faces, steel)
    box('货架/立柱折边', (side*.0167, .019, length/2), (.0026, .033, length), steel)


def _brace(x, y0, z0, y1, z1, steel):
    """立柱间方形截面的拉条。"""
    norm = hypot(y1-y0, z1-z0)
    u, v = .011*(z1-z0)/norm, .011*(y0-y1)/norm
    verts = [(x+dx, y+s*u, z+s*v) for y, z in ((y0, z0), (y1, z1))
             for dx, s in ((-.009, -1), (.009, -1), (.009, 1), (-.009, 1))]
    mesh('货架/端架斜拉杆', verts, [(3, 2, 1, 0), (4, 5, 6, 7),
         (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], steel)


def rack(x, y, angle=0, length=1.6, depth=.56, height=2.1, levels=5, style='blue'):
    """以底面中心落位，金属立柱、层板、脚座和斜撑按用途分别合批。"""
    if length < .3 or depth < .15 or height < .45 or levels < 1:
        raise ValueError('货架尺寸或层数过小')
    blue = style == 'blue'
    steel = material('蓝漆货架' if blue else '镀锌货架',
                     '#206592' if blue else '#a2a7a8', .42, .35, .42)
    enamel = material('冷轧蓝板' if blue else '镀锌层板',
                      '#285d89' if blue else '#b9bbba', .5, .26, .33)
    edge = '#214e76' if blue else '#8a8e90'
    zinc = material('货架连接件', '#899091', .38, .62, .27)
    a, b = length/2-.019, depth/2-.018
    pitch = (height-.14)/levels

    with frame(x, y, 0, angle):
        for sx in (-1, 1):
            for sy in (-1, 1):
                box('货架/脚板', (a*sx, b*sy, .005), (.055, .055, .01), zinc)
                with frame(a*sx, sy*depth/2, .01, pi if sy > 0 else 0):
                    _upright(height, -sx*sy, steel)
                # 斜撑用端面内侧连接板固定，孔位有外露的六角螺帽。
                for k in range(4):
                    z = .16 + k*(height-.27)/3
                    box('货架/端部连接板', (sx*(a+.008), sy*b, z),
                        (.009, .029, .050), steel)
                    rod('货架/螺帽', (sx*(a+.019), sy*b, z),
                        (sx*(a+.025), sy*b, z), .008, zinc, 6)
            for k in range(3):
                s = (-1)**k
                _brace(a*sx, -s*(b-.02), .16+k*(height-.27)/3,
                       s*(b-.02), .16+(k+1)*(height-.27)/3, steel)
            for z in (.091, height-.044):
                box('货架/端部横档', (sx*a, 0, z), (.020, depth-.063, .029), steel)

        for i in range(levels):
            z = .13 + i*pitch
            box('货架/层板', (0, 0, z-.004), (length-.076, depth-.007, .008), enamel)
            for s in (-1, 1):
                # 前后承重槽梁及其内折唇，空架低视角可以看见底部的加强筋。
                box('货架/长横梁', (0, s*(b+.009), z-.029),
                    (length-.076, .011, .042), steel)
                box('货架/梁下折边', (0, s*(b-.009), z-.047),
                    (length-.076, .025, .006), edge)
                box('货架/短横梁', (s*(a-.030), 0, z-.024),
                    (.021, depth-.065, .032), steel)
                box('货架/层板底筋', (s*length*.16, 0, z-.015),
                    (.027, depth-.067, .014), enamel)
            # 少量缺漆露出底色，随层高打散位置。
            if blue:
                for j in range(3):
                    u = (((i*13+j*29) % 67)/67-.5)*(length-.18)
                    box('货架/横梁露底', (u, -b-.0147, z-.014-(j%2)*.018),
                        (.012+.009*j, .0004, .002+j*.0006), '#abb3ac')
