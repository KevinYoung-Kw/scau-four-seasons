# SPDX-License-Identifier: GPL-3.0-only
"""Blender adapter. Evaluate the contributors' editable sources, including the shared fields pass."""
import gzip
import hashlib
import json
from pathlib import Path
import sys

import bpy
import numpy as np

HERE = Path(__file__).resolve().parent
SRC = HERE.parents[3]/'src'
SITE = SRC/'districts/taishan/northfield'
sys.path[:0] = [str(HERE), str(SITE), str(SRC/'campus')]

from grade import DATUM, Survey
import build
import config as C
import fields


def extract(ob, survey):
    mesh = ob.data
    mesh.calc_loop_triangles()
    matrix = np.array(ob.matrix_world)
    p = np.array([v.co[:] for v in mesh.vertices])
    p = p @ matrix[:3, :3].T + matrix[:3, 3]
    p = p[:, [0, 2, 1]]*[1., 1., -1.] - [0., DATUM, 0.]
    if ob.get('part') == 'continuous_red_apron':
        # Extend only the concrete subbase to the fence and under the sill.
        m = p[:, 1] < .335
        p[m, 0] = np.where(p[m, 0] < 632, C.FENCE_X_WEST, C.FENCE_X_EAST)
        p[m, 2] = np.where(p[m, 2] < 249, -C.FENCE_Y_NORTH, -C.FENCE_Y_SOUTH)
        p[m & (p[:, 1] < .26), 1] = .065
    if ob.name.endswith(('校园红砖围墙主体', '南侧树带自然泥土面')):
        for i in np.flatnonzero(p[:, 1] < .12):
            p[i, 1] = min(p[i, 1], survey.height(p[i, 0], p[i, 2])-.10)
    indices = np.array([t.vertices[:] for t in mesh.loop_triangles])
    shade = np.array([t.material_index for t in mesh.loop_triangles])
    uv = None
    if mesh.uv_layers.active:
        data = np.array([u.uv[:] for u in mesh.uv_layers.active.data])
        uv = data[np.array([t.loops[:] for t in mesh.loop_triangles])]
    groups = []
    for i, mat in enumerate(mesh.materials):
        mask = shade == i
        rows = dict(name=mat.name, colour=list(mat.diffuse_color), faces=indices[mask].tolist())
        if uv is not None:
            rows['uv'] = uv[mask].round(6).tolist()
        groups.append(rows)
    return dict(name=ob.name, mesh=mesh.name, vertices=p.round(5).tolist(), groups=groups,
                part=ob.get('part', 'equipment'))


def run(survey_path, target):
    if not bpy.app.background or bpy.data.collections.get(build.ROOT) is not None:
        raise ValueError('Use a fresh background Blender process with --factory-startup')
    # The repo tracks the survey snapshot, not the working copy in campus/geo.
    fields.DATA = SRC/'campus/terrain74/inputs/geo/base.json'
    survey = Survey(json.loads(survey_path.read_bytes()))
    build._terrain_z_sampler = lambda: lambda x, y: DATUM + survey.height(x, -y)
    col = build.build_geometry()
    trees = sorted((o['treeIndex'], o.location.x, -o.location.y) for o in col.objects
                   if o.type == 'EMPTY' and o.get('reuseCampusTree'))
    racks = fields.build_taishan_north_courts(col, json.loads(fields.DATA.read_bytes())['sport'], base_z=C.Z_BASE)
    ring = fields.Mesh(col, '泰山 · 东区运动场灰蓝外圈', (*C.TRACK_CENTER, C.TRACK_AXIS_YAW),
                       fields.create_materials(), [865195424])
    # .20 m underlap accounts for 10 cm spatial quantisation plus chord drift.
    ring.ring('泰山跑道灰蓝', 46.06, 47.50, .112)
    band = ring.finish()
    band.location.z = C.Z_BASE
    band['part'] = 'outer_ring'
    bpy.context.view_layer.update()
    editable = (o for o in col.objects if o.type == 'MESH' and not o.get('reuseCampusTree'))
    rows = [extract(o, survey) for o in sorted(editable, key=lambda o: o.name)]
    if len(rows) != 361 or len(trees) != 28 or len(racks) != 8:
        raise ValueError((len(rows), len(trees), len(racks)))
    manifest = [fields.DATA, Path(fields.__file__),
                *(SITE/name for name in ('build.py', 'config.py', 'geom.py', 'materials.py'))]
    sources = {str(p.relative_to(SRC.parent)): hashlib.sha256(p.read_bytes()).hexdigest() for p in manifest}
    result = dict(objects=rows, trees=trees, sources=sources, survey=hashlib.sha256(survey_path.read_bytes()).hexdigest())
    target.write_bytes(gzip.compress(json.dumps(result, ensure_ascii=False, allow_nan=False,
                                               separators=(',', ':')).encode(), compresslevel=4, mtime=0))
    print(f'Exported {len(rows)} authored objects and {len(trees)} tree markers')


if __name__ == '__main__':
    run(*(Path(p).resolve() for p in sys.argv[sys.argv.index('--')+1:]))
