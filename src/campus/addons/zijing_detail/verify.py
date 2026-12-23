# SPDX-License-Identifier: MIT
"""Check the saved bridge in Blender. Optional sampled profiles are for preview cameras."""
import json
from pathlib import Path
import sys

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
from mesh import DATUM, original, position, source
import approach


def check_structure(objects):
    """Compare world coordinates, including any transforms applied after generation."""
    piers = 0
    for name, _, points, faces in original():
        if '/pier-' in name:
            key = 'Pier.' + name.replace('/', '.')
            piers += 1
        else:
            continue
        obj = objects[key]
        if len(obj.data.vertices) != len(points) or len(obj.data.polygons) != len(faces):
            raise ValueError(f'{key} vertex or face count changed')
        for vert, expected in zip(obj.data.vertices, points):
            if (obj.matrix_world @ vert.co - Vector(expected)).length > .0001:
                raise ValueError(f'{key} shifted at vertex {vert.index}')
    if piers != 15 or sum(key.startswith('Pier.') for key in objects) != piers:
        raise ValueError('Unexpected pier count')


def surface_tree(objects, west=False):
    vertices, faces = [], []
    for name, obj in objects.items():
        if west:
            if name not in ('Approach.Asphalt', 'Approach.Walk') and not name.startswith('Hump.'):
                continue
        elif name not in ('Deck.Asphalt', 'Deck.Cycle') and not name.startswith('Walk.'):
            continue
        start = len(vertices)
        vertices.extend(obj.matrix_world @ vertex.co for vertex in obj.data.vertices)
        faces.extend(tuple(start + k for k in face.vertices) for face in obj.data.polygons)
    return BVHTree.FromPolygons(vertices, faces, epsilon=.00001)


def check_routes(objects):
    # Sample in both directions on each carriageway, including the outside edges
    # of a vehicle with mirrors, a cyclist, or a pedestrian. Exclude painted lines.
    lanes = [(s*d, width, height) for d, width, height in
             [(1.72, 2.038, 2.07), (4.55, .8, 1.85), (6.98, .6, 1.85)] for s in (1, -1)]
    floor = surface_tree(objects)
    scene = bpy.context.scene
    deps = bpy.context.evaluated_depsgraph_get()
    rows = [[] for _ in range(1261)]
    for d, width, height in lanes:
        for shift in (0., -.5*width, .5*width):
            last = None
            for k in range(len(rows)):
                i = len(rows)-1-k if d > 0 else k
                # Ray cast just inside the open end triangles in single precision.
                x = min(558.9995, max(307.0005, 307 + i/5))
                start = position(x, d+shift, .4)
                hit = floor.ray_cast(start, (0, 0, -1), .52)[0]
                if hit is None:
                    # Stations exactly on a shared edge can miss both triangles.
                    hit = floor.ray_cast(position(x+.00025, d+shift, .4), (0, 0, -1), .52)[0]
                if hit is None or (last is not None and abs(hit.z-last) > .05):
                    raise ValueError(f'Discontinuous deck at x={x}, offset={d+shift}')
                last = hit.z
                # Skip relief from raised road paint and expansion joints.
                found, _, _, _, obj, _ = scene.ray_cast(
                    deps, hit + Vector((0, 0, .025)), (0, 0, 1), distance=height-.025)
                if found:
                    raise ValueError(f'{obj.name} in clearance at x={x}, offset={d+shift}')
                if shift == 0.:
                    rows[i].append(round(hit.z-DATUM, 5))
    return rows


def check_approach(objects):
    # Actual ray hits, including the taper, both wheel tracks and the
    # unobstructed outer strip for a bike. 20 mm longitudinal spacing.
    floor = surface_tree(objects, west=True)
    scene = bpy.context.scene
    deps = bpy.context.evaluated_depsgraph_get()
    rows = []
    for i in range(2401):
        x = min(306.9995, max(259.0005, approach.START+i/50))
        row = [-approach.axis(x)]
        for kind, (width, height) in enumerate([(2.038,2.07),(.8,1.85),(.6,1.85)]):
            d = approach.lane(x, kind)
            row.append(d)
            for sign in (1,-1):
                for offset in (0, -width/2, width/2):
                    t = sign*d+offset
                    start = approach.point(x,t,.48)
                    hit = floor.ray_cast(start,(0,0,-1),.6)[0]
                    if hit is None:
                        hit = floor.ray_cast(approach.point(x+.00025,t,.48),(0,0,-1),.6)[0]
                    if hit is None:
                        raise ValueError(f'No approach at {x}, {t}')
                    found,_,_,_,obj,_ = scene.ray_cast(
                        deps,hit+Vector((0,0,.025)),(0,0,1),distance=height-.025)
                    if found:
                        raise ValueError(f'{obj.name} blocks the approach at {x}, {t}')
                    if offset == 0:
                        row.append(hit.z-DATUM)
        rows.append([round(v,5) for v in row])
    for sign in (1,-1):
        for d, fraction in [(1.72,1.),(4.95,1.),(5.50,.5),(6.05,0.),(6.50,0.)]:
            t = sign*d
            for i in range(-49,50):
                x = approach.HUMP + i*.02 + t*approach.SKEW
                start = approach.point(x,t,.32)
                hit = floor.ray_cast(start,(0,0,-1),.45)[0]
                if hit is None:
                    hit = floor.ray_cast(approach.point(x+.00025,t,.32),(0,0,-1),.45)[0]
                expected = approach.base(x,t) + fraction*approach.profile67.road(i*.02)
                if hit is None or abs(hit.z-expected)>.0015:
                    raise ValueError(f'Hump section mismatch at x={x}, d={t}')
    return rows


if __name__ == '__main__':
    if bpy.context.scene.get('source') != source.WEBGL_SHA256:
        raise ValueError('Open the isolated ZijingBridge.blend before verifying')
    objects = {o.name: o for o in bpy.data.collections['紫荆桥 · 实拍精修'].all_objects}
    check_structure(objects)
    profiles = check_routes(objects)
    west = check_approach(objects)
    if '--' in sys.argv:
        path = Path(sys.argv[sys.argv.index('--')+1])
        with path.open('x', encoding='utf8') as f:
            json.dump(dict(bridge=profiles, west=west), f, separators=(',', ':'))
    print('ZijingBridge OK: 15 piers, 6 routes, 65916 vertical checks, 990 hump profile samples')
