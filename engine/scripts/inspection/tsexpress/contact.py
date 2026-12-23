# SPDX-License-Identifier: MIT
"""Centimetre contacts in the original aisle frames, including the open paths."""
from collections import defaultdict

from frontage import BAY, H, T, CANOPY, SHOP, SHOP_EDGE, TENT_EDGE, frontage, quad
from station import HALL, TENT, street
from supports import pages


def cuboid(group, origin, x, y, width, depth, height, base=0.):
    ring = [(x+i*width/2, y+j*depth/2) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    lo = [street(origin, u, v, base) for u, v in ring]
    hi = [street(origin, u, v, height) for u, v in ring]
    quad(group, *hi)
    quad(group, *reversed(lo))
    for k in range(4):
        quad(group, lo[k-1], lo[k], hi[k], hi[k-1])


def plate(group, x0, x1, z0, z1, y0, y1):
    quad(group, (x0, y0, z0), (x0, y1, z1), (x1, y1, z1), (x1, y0, z0))


def main(f):
    x, _, z = HALL
    plate(f['hall'], *SHOP, SHOP_EDGE, z+6.30, H, H)
    plate(f['roof'], x-29.35, x+.40, z-1.16, z+6.56, H+3.35, H+3.04)
    cuboid(f['walls'], HALL, 14.5, 6.16, 29., .11, 3.)
    for u in (.04, 28.96):
        cuboid(f['walls'], HALL, u, 3.064, .104, 6.12, 3.11)
    for i in range(5):
        cuboid(f['walls'], HALL, .098+7.2*i, .04, .12, .12, 3.1)
    cuboid(f['walls'], HALL, 14.46, -.045, 28.85, .26, 3.23, 2.55)
    # Blue and yellow banks, central stacks and the front-facing units.
    for u, v, w in ((6, 5.794, 8.25), (14.09, 5.794, 7.89), (23.204, 5.794, 10.29),
                    (11.22, 3.207, 9.28), (26.8, 3.207, 3.01)):
        cuboid(f['lockers'], HALL, u, v, w, .54, 2.13)
    for a, w in ((7.43, 8.07), (17.68, 5.39)):
        cuboid(f['lockers'], HALL, a+w/2, .43, w, .634, 2.12)
    # Pale steel bays, followed by the dark blue oversized goods racks.
    def rack(u, v, w, d, h):
        cuboid(f['shelves'], HALL, u, v, w, d, h)
    for i in range(4):
        rack(17.98+i*1.554, 3.196, 1.52, .58, 2.18)
    for j in range(3):
        for i in range(2 if j == 1 else 3):
            rack(7.66+j*5.47+i*1.55, 2.615, 1.523, .525, 2.06)
    rack(.52, 1.62, .69, 2.55, 2.21)
    for u in (2.282, 2.948, 4.96):
        rack(u, 1.605, .616, 2.46, 2.14)
    rack(.908, 5.77, 1.68, .57, 2.147)
    rack(5.958, 3.139, 1.14, .612, 2.109)
    rack(5.179, 3.10, .185, .38, .54)
    for i in range(3):
        rack(25.091+1.48*i, 2.578, 1.436, .538, 2.01)
    rack(28.46, 1.09, .56, 1.759, 2.12)
    for u in (27.85, 27.17):
        rack(u, 1.052, .609, 1.68, 2.13)
    cuboid(f['counter'], HALL, 6.841, .286, .63, .706, 2.05)
    cuboid(f['counter'], HALL, 25.37, .49, 1.93, .805, .945)


def service(f):
    x, _, z = TENT
    plate(f['tent'], *CANOPY, TENT_EDGE, z+6.45, T, T)
    plate(f['bed'], BAY, CANOPY[0], z-.74, z+5.86, T-.02, T-.02)
    plate(f['shade'], x-18., x, z-.25, z+3.25, T+2.87, T+3.29)
    plate(f['shade'], x-18., x, z+3.25, z+6.45, T+3.29, T+2.87)
    for u in (0, 4, 8, 10, 14, 18):
        cuboid(f['walls'], TENT, u, 0, .09, .09, 2.87)
    # No collider across a real opening. Cloth partitions meet the poles.
    cuboid(f['fabric'], TENT, 9., 6.32, 18., .08, 2.82)
    for u in (0, 8.17, 13.96, 17.969):
        cuboid(f['fabric'], TENT, u, 3.195, .08, 6.23, 2.87)
    for u, w in ((0, .44), (6.75, 1.25), (12.2, 1.80)):
        cuboid(f['fabric'], TENT, u+w/2, 0., w, .08, 2.82)
    def rack(u, v, w, d, h):
        cuboid(f['shelves'], TENT, u, v, w, d, h, -.01)
    for u in (.71, 2.69, 4.76, 6.675, 7.65):
        for v in (1.48, 3.47):
            rack(u, v, .57, 1.93, 2.067)
    for u in (1.16, 3.08, 5.02, 6.92):
        rack(u, 5.88, 1.86, .58, 1.86)
    for u in (8.59, 13.433, 14.418, 17.48):
        for v in (1.596, 3.764):
            if u in (13.433, 17.48) and v < 2:
                continue
            rack(u, v, .61, 2.08, 2.05)
    for u in (9.65, 12.259, 15.028, 16.908):
        rack(u, 5.83, 2.494 if u < 14 else 1.82, .66, 1.92)
    cuboid(f['counter'], TENT, 11.07, .815, 2.376, .822, 1.08)
    cuboid(f['counter'], TENT, 17.213, .897, 1.04, .926, .93)
    cuboid(f['counter'], TENT, 19.62, .18, 1.98, .20, .61, -.04)
    cuboid(f['wood'], TENT, 13.45, -.38, .64, .42, 2.77, -.015)


def steps(f, survey):
    # Match the original skew. Keep side contacts and risers in the old page.
    rows = survey['entry18']
    for i, row in enumerate(rows):
        a, z, b, w, y = (v/100 for v in row)
        assert 2.38 <= b-a <= 3.42 and 0 <= z-w < .06
        if i+1 < len(rows):
            c, u, d, v, h = (m/100 for m in rows[i+1])
            assert 0 < round(h-y, 2) <= .15 and .26 < u-z < .94
            if d-c > b-a+.2:  # the wider top landing has its own nosing
                c, d = a, b
        else:
            c, u, d, v = a+.012, z+.98, b+.012, w+.98
        quad(f['stair'], (a, y, z), (c, y, u), (d, y, v), (b, y, w))


def build(survey):
    faces = defaultdict(list)
    main(faces)
    service(faces)
    steps(faces, survey)
    art = frontage(survey, faces)
    kinds = {'base': 'stone', 'stair': 'stone', 'approach': 'stone', 'hall': 'solid', 'tent': 'solid', 'bed': 'soil',
             'shade': 'cloth', 'roof': 'metal', 'walls': 'metal', 'lockers': 'metal',
             'shelves': 'metal', 'counter': 'metal', 'fabric': 'cloth', 'wood': 'wood'}
    records, data = [], bytearray()
    for key in sorted(faces):
        for row, raw in pages(faces[key], 'tsexpress-'+key):
            records.append(row)
            data.extend(raw)
    return dict(pages=records, supports=['tsexpress-'+k for k in ('hall', 'tent', 'approach', 'stair', 'bed', 'roof', 'shade')],
                materials={'tsexpress-'+k: mat for k, mat in kinds.items()}), data, art
