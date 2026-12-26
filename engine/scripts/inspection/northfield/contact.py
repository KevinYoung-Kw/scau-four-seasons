# SPDX-License-Identifier: MIT
"""Only the active slabs, fence panels, actual equipment and poles are solid."""
from collections import defaultdict
import gzip

import numpy as np

from grade import DECK, Survey
from rebase import load, unpack
from supports import pages


def retired_posts(atlas):
    """The old six racks have 150 wall faces in four signed survey pages."""
    head, body = unpack(gzip.decompress(load(atlas['contact'])))
    at = len(body)-sum(r[3]*18 for r in head['pages'])
    result = []
    for tx, tz, kind, n, x, z, x1, z1 in head['pages']:
        start, at = at, at+n*18
        if kind != 'wall-ground' or x1 < 610 or x > 654 or z1 < 235 or z > 264:
            continue
        raw = np.frombuffer(body, 'u1', 18*n, start).reshape(18, n).T.copy()
        p = raw.view('<i2').reshape(n, 3, 3)*.01 + [tx*32, 0, tz*32]
        # Every vertex must be in the same small rack footprint.
        keep = np.zeros(n, dtype=bool)
        for pole in (611.33, 632.76, 652.9):
            for end in (236.2, 262.5):
                inside = np.abs(p-[pole, 2.37, end]) <= [1.06, 2., 1.06]
                keep |= inside.all((1, 2))
        if keep.any():
            edges, = np.where(np.diff(np.r_[False, keep, False]))
            drop = [[int(a), int(b-a)] for a, b in edges.reshape(-1, 2)]
            result.append(dict(id=f'surface.{kind}.{tx}.{tz}', faces=n, drop=drop))
    if sum(n for r in result for _, n in r['drop']) != 150:
        raise ValueError('Recheck the six old basket supports')
    return result


def render_cuts(source, atlas):
    """TS-008 already owns the west straight's old grey pavement.
    Keep that mask with its own low-detail fallback during streaming."""
    base = next(r for r in atlas['layers'] if r['path'] == 'campus/taishan.bin.gz')
    sections, _ = unpack(gzip.decompress(load(base)))
    west = next(s for s in sections['placements'] if s['asset'] == 'weststand')
    occupied = defaultdict(set)
    for row in west['render']:
        owned = occupied[row['page'], row['chunk']]
        for first, n in row['drop']:
            owned.update(range(first, first+n))
    result, shared = [], 0
    for row in source:
        owned = occupied.get((row['page'], row['chunk']))
        if not owned:
            result.append(row)
            continue
        keep = np.zeros(row['faces'], dtype=bool)
        for start, n in row['drop']:
            keep[start:start+n] = True
        shared += int(keep[list(owned)].sum())
        keep[list(owned)] = False
        edges, = np.where(np.diff(np.r_[False, keep, False]))
        drop = [[int(a), int(b-a)] for a, b in edges.reshape(-1, 2)]
        if drop or row['lower']:
            result.append({**row, 'drop': drop})
    if shared != 172:
        raise ValueError('Review the west stand / track seam')
    return result


def upper(tri, *, slope=False):
    """Clean, upward faces. Lower skirts must not become a second floor."""
    n = np.cross(tri[:, 1]-tri[:, 0], tri[:, 2]-tri[:, 0])
    keep = np.abs(n[:, 1]) > .82*np.linalg.norm(n, axis=1)
    if not slope:
        keep &= tri[:, :, 1].min(1) >= tri[:, :, 1].max()-.001
    return np.where((n[keep, 1] > 0)[:, None, None], tri[keep], tri[keep, ::-1])


def surfaces(export):
    groups = defaultdict(list)
    for obj in export['objects']:
        name, part = obj['name'].split(' · ')[-1], obj['part']
        p = np.asarray(obj['vertices'])
        for m in obj['groups']:
            if not m['faces']:
                continue
            tri = p[m['faces']]
            pigment = m['name'].split(' · ')[-1]
            if part == 'court':
                continue
            if part in ('continuous_red_apron', 'outer_ring'):
                # The apron spans all three courts. One support avoids
                # hidden layers and leaves the concrete sill at the gate.
                if pigment == '泰山场红':
                    tri[:, :, 1] = DECK
                key = 'rim-strip' if part == 'outer_ring' else 'court-floor'
                groups[key].extend(upper(tri))
            elif part == 'basketball_racks':
                if pigment in ('篮架蓝', '篮板透明', '篮筐'):
                    groups['racks'].extend(tri)
            elif part == 'court_side_lights':
                if pigment == '灯杆白':
                    groups['lamps'].extend(tri)
            elif name == '校园红砖围墙主体':
                # Preserve the surveyed slope per bay. The iron bars above
                # the sill have only 18 cm of clearance between pickets.
                bays = p.reshape(-1, 8, 3).copy()
                long = np.linalg.norm(bays[:, 1]-bays[:, 0], axis=1) > 1
                bays[long, 4:, 1] += 1.22
                groups['wall'].extend(bays.reshape(-1, 3)[m['faces']])
            elif name in ('跑道外侧灰蓝铺地', '蓝色弹性带主体'):
                groups['fitness-strip'].extend(upper(tri))
            elif name in ('南侧树带自然泥土面', '球场北侧树带自然泥土面', '球场西侧枯叶草地', '蓝带内嵌树池土面'):
                groups['bed'].extend(upper(tri, slope=name.startswith('球场北侧')))
            elif name in ('门区红灰砖铺地', '篮球场南侧混凝土压边', '环场格栅混凝土压边', '蓝带北沿旧红砖收边',
                          '运动场大屏混凝土垫台', '蓝带内嵌树池压边'):
                groups['paving'].extend(upper(tri))
            elif name.endswith(('沟体', '沟槽底')):
                # Continuous grate cover avoids snagging a wheel in every
                # slot. The coloured segmented ribs remain in the render.
                cover = upper(tri)
                cover[:, :, 1] = .38
                groups['grate'].extend(cover)
            elif name in ('球场黑色链式围网丝', '球场围网斜撑杆', '蓝色球场管理牌底板') or '围网立柱' in name:
                groups['net'].extend(tri)
            elif name in ('大屏支柱底座', '大屏旁白色高灯杆', '运动场大屏深色背框', '运动场大屏支柱',
                          '围网旁灰白配电箱', '配电箱立柱', '门区浅蓝垃圾桶桶身', '门区垃圾桶圆顶盖'):
                groups['board'].extend(tri)
            elif any(word in name for word in ('肋木架立柱', '肋木架横杆', '双杠下套筒柱', '双杠上撑柱', '双杠浅灰横杠',
                    '普通单杠立柱', '单杠银色横杆', '白色太极推手立柱', '白色太极圆盘 ', '圆盘器材立柱', '竖直健身圆盘',
                    '白色太极弧臂')) or name.startswith('云梯') and name.endswith(('立柱', '低横杆', '银色顶横档', '银色纵梁')):
                groups['gym'].extend(tri)
    return groups


def grove(markers, terrain, groups):
    # Sample the rendered top for every root, including the small tree
    # pit in the blue strip. Replacing source proxies keeps wind and seasons.
    tri = np.concatenate([groups[k] for k in ('bed', 'paving', 'fitness-strip')])
    q = tri[:, :, [0, 2]]
    a, b = q[:, 1]-q[:, 0], q[:, 2]-q[:, 0]
    det = a[:, 0]*b[:, 1]-a[:, 1]*b[:, 0]
    result = []
    for i, x, z in markers:
        x, z = round(x, 2), round(z, 2)
        d = [x, z]-q[:, 0]
        u = (d[:, 0]*b[:, 1]-d[:, 1]*b[:, 0])/det
        v = (a[:, 0]*d[:, 1]-a[:, 1]*d[:, 0])/det
        y = np.sum(np.column_stack((1-u-v, u, v))*tri[:, :, 1], axis=1)
        h = y[(u >= 0) & (v >= 0) & (u+v <= 1)].max(initial=terrain.height(x, z))
        scale = .88 + .07*(i % 4)
        # Broadleaf slot 0 spans ~2 x the forest radius and ~1.10 x the
        # height channel at mid LOD. Fit the Blender crown (4.69 × 5.56 m).
        result.append([round(100*x), round(100*h), round(100*z), round(235*scale), round(505*scale), 0, 115])
    return result


def assemble(export, data, atlas, digest):
    terrain = Survey(data)
    groups = surfaces(export)
    # Existing GrassGrid uses these support suffixes to exclude grass roots
    # on hard surfaces without loading the visual GLB. Keep tree beds porous.
    grades = {'bed': 'soil', 'paving': 'stone', 'court-floor': 'rubber', 'fitness-strip': 'rubber',
              'grate': 'metal', 'rim-strip': 'rubber'}
    solids = {'board': 'metal', 'gym': 'metal', 'lamps': 'metal', 'net': 'metal', 'racks': 'metal', 'wall': 'stone'}
    materials = {'northfield-'+k: v for k, v in {**grades, **solids}.items()}
    if set(groups) != set(grades) | set(solids):
        raise ValueError('Review the field contact groups')
    index, body = [], bytearray()
    for key, faces in sorted(groups.items()):
        for row, raw in pages(faces, 'northfield-'+key):
            index.append(row)
            body.extend(raw)
    mount = dict(site='taishan-northfield', asset='northfield', sha256=digest, grid=[],
                 survey=dict(road=data['road'], grid=terrain.changes),
                 saplings=grove(export['trees'], terrain, groups),
                 physical=retired_posts(atlas), render=render_cuts(data['render'], atlas))
    return dict(materials=materials, supports=['northfield-'+k for k in grades],
                pages=index, placements=[mount]), body
