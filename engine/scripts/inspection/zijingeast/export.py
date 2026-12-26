# SPDX-License-Identifier: MIT
"""Export the one standalone PR collection from Blender, without the survey reference."""
import sys
from pathlib import Path

import bpy
import numpy as np


def xyz(rows):
    x, y, z = np.asarray(rows, dtype='f8').T
    return np.stack([x, z-6.13, -y], axis=1)


def export(dst):
    out = {}
    plants = []
    collection = bpy.data.collections['TS_ZE · 紫荆桥东引道沿街精修']
    for obj in sorted(collection.all_objects, key=lambda o: o.name):
        if obj.type != 'MESH':
            continue
        mesh = obj.data
        n = obj.name
        coords = np.empty(3*len(mesh.vertices), dtype='f4')
        mesh.vertices.foreach_get('co', coords)
        world = np.asarray(obj.matrix_world)
        v = xyz(coords.reshape(-1, 3) @ world[:3, :3].T + world[:3, 3])
        if n.startswith(('ZE_StreetTree', 'ZE_HillTree', 'ZE_BgTree', 'ZE_HillShrub', 'ZE_BgShrub')):
            # One survey point per Blender instance. Body and foliage share
            # a single engine tree, rather than importing 1.1M canopy faces.
            anchor = xyz([world[:3, 3]])[0]
            size = np.ptp(v, axis=0)
            plants.append([n, *anchor, (size[0]+size[2])/2, v[:, 1].max()-anchor[1]])
            continue
        if len(mesh.materials) != 1 or obj.modifiers:
            raise RuntimeError('Review modifiers and materials: '+n)
        f = np.empty(3*len(mesh.loop_triangles), dtype='i4')
        mesh.loop_triangles.foreach_get('vertices', f)
        out[n+'@'+mesh.materials[0].name.removeprefix('ZE_')] = v[f.reshape(-1, 3)]
    if len(out) != 84 or len(plants) != 215:
        raise RuntimeError(f'Resurvey changed objects: {len(out)} batches, {len(plants)} saplings')
    np.savez(dst, plants=np.asarray(plants), **out)
    print('Exported', len(out), 'named batches and', len(plants), 'plant anchors')


if __name__ == '__main__':
    export(Path(sys.argv[sys.argv.index('--')+1]))
