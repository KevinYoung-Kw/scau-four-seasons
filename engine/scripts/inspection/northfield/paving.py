# SPDX-License-Identifier: MIT
"""Cut TS-013's layered paint and the southwest gate into one visible finish per point."""
import numpy as np
import shapely as sh

from grade import DECK

# Earlier entries own the footprint. Keep the physical tread and all rail
# hardware separate. A drain has to interrupt the bricks *under* its slats.
WEST = ['蓝带内嵌树池土面', '蓝带内嵌树池压边', '西门斜向排水沟沟体', '西门斜向排水沟混凝土侧边',
        '大屏东侧排水沟沟体', '大屏东侧排水沟混凝土侧边', '篮球场南侧混凝土压边',
        '蓝色弹性带主体', '门区红灰砖铺地', '蓝带北沿旧红砖收边', '南侧树带自然泥土面', '球场西侧枯叶草地']
COURT = ['线漆', '泰山场红', '泰山场蓝']
SNAP = .0001


def top(tri):
    return sh.union_all(sh.polygons(tri[:, :, [0, 2]]), grid_size=SNAP)


def tile(patch, y):
    # Orient the XZ plane clockwise for upward glTF normals. Discard zero
    # area sub-pixel slivers snapped off at a painted corner.
    d = sh.get_parts(sh.constrained_delaunay_triangles(sh.normalize(patch)))
    d = d[sh.area(d) > 1.e-8]
    if not len(d) or abs(sh.area(d).sum()-patch.area) > .0001:
        raise ValueError('Missing TS-013 surface')
    q = sh.get_coordinates(sh.orient_polygons(d, exterior_cw=True)).reshape(-1, 4, 2)[:, :3]
    return np.insert(q, 1, y, axis=2)


def rebuild(export):
    layers, fixed = [], {}
    for obj in export['objects']:
        name = obj['name'].split(' · ')[-1]
        for mat in obj['groups']:
            pigment = mat['name'].split(' · ')[-1]
            if obj['part'] == 'court':
                order, court = COURT.index(pigment), True
            elif obj['part'] == 'continuous_red_apron' and pigment == '泰山场红':
                order, court = len(COURT), True
            elif name in WEST:
                order, court = WEST.index(name), False
            else:
                continue
            tri = np.asarray(obj['vertices'])[mat['faces']]
            y = tri[:, :, 1].max()
            if court and pigment == '泰山场蓝' and abs(y-DECK) > 1.e-5:
                raise ValueError('Check TS-013 court height before recutting')
            # The geometry of the centre rings uses a second paint height.
            flat = np.ptp(tri[:, :, 1], axis=1) < 1.e-6
            plane = flat if court else flat & (tri[:, 0, 1] == y)
            patch = top(tri[plane])
            layers.append((court, order, (obj['name'], mat['name']), patch, tri[~flat], y))
    if len(layers) != len(WEST)+3*len(COURT)+1:
        raise ValueError('Review the changed court and paving sources')
    for group in [False, True]:
        covered, area = sh.GeometryCollection(), 0.
        for court, _, key, region, sides, y in sorted(layers, key=lambda row: row[1]):
            if group != court:
                continue
            visible = sh.difference(region, covered, grid_size=SNAP)
            covered = sh.union(covered, region, grid_size=SNAP)
            area += visible.area
            # Match the playable blue deck. Paint, key and apron meet along
            # their cut edges, never leaving the hidden red sheet beneath.
            fixed[key] = np.concatenate((sides, tile(visible, DECK if court else y)))
        if abs(area-covered.area) > .002:
            raise ValueError('Check for cracks or stacked paving at TS-013')
    return fixed
