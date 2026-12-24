# SPDX-License-Identifier: MIT
"""Bake signed, ground-level GLB road footprints for the grass pass.

Supply the survey.ts fixed.json + capture.ts scene/ directory. Only the two
ground strips emitted by tools/gamekit/road_mesh.py in -road_mesh- batches
are eligible. Never infer a footprint from a model's rectangular bounds.
"""
from pathlib import Path
import argparse

import numpy as np
import shapely as sh

from fixed import Model, read
from parcel_grades import Grade, digest, encode
from roster import check, unpack

ATLAS = Path('content/campus/atlas.json')
OUT = Path('src/view/botany/pathRoots.json')
PUB = Path('public')
APRON = .182
STRIPS = ((32,36,38),(114,98,79))  # asphalt, footpath in linear RGB bytes


def panels(part):
    if '-road_mesh-' not in part.node['name']:
        return
    check(not part.repeated,'Survey instanced road strips separately')
    ink = np.rint(part.attrib('COLOR_0')[:,:3]*255).astype('i2')
    mask = np.logical_or.reduce([(ink==c).all(1) for c in STRIPS])
    faces = part.index[mask[part.index].all(1)]
    if not len(faces):
        return
    p = part.positions()[faces]
    a,b,c = p.transpose(1,0,2)
    return p[np.cross(b-a,c-a)[:,1]>1.e-5]


def outline(p, height):
    # A ramp, underpass or flyover can be above real grass. Only project
    # triangles which are on the measured soil, not merely above its XZ.
    v = np.concatenate((p, p.mean(1,keepdims=True)),axis=1).reshape(-1,3)
    dy = (v[:,1]-height(v)).reshape(-1,4)
    keep = (dy.min(1)>-.091)&(dy.max(1)<.25)
    planes = p[keep][:,:,[0,2]]
    if not len(planes):return sh.Polygon(), None
    # Import order can change after joining two Blender collections. Use
    # the same ring starts and diagonals when their geometry did not.
    shapes = sh.normalize(sh.polygons(planes))
    order = np.argsort(sh.to_wkb(shapes,byte_order=1))
    top = sh.normalize(sh.union_all(shapes[order],grid_size=.001))
    if top.is_empty:return top, None
    # Resolve root clearance before simplifying. A blade may lean across a
    # kerb. Preserve islands and holes, including narrow planted medians.
    region = sh.set_precision(top.simplify(.003).buffer(APRON+.018,quad_segs=3).simplify(.004),.001)
    pieces = sh.get_parts(sh.constrained_delaunay_triangles(sh.normalize(region)))
    # Exact integer millimetres give adjacent triangles identical edges.
    triangles = sorted(sorted((round(x*1000),round(z*1000)) for x,z in tri.exterior.coords[:-1])
                       for tri in pieces)
    packed = np.asarray(triangles)
    restored = sh.coverage_union_all(sh.polygons(packed*.001))
    check(restored.is_valid and abs(restored.area-region.area)<1.e-4,'Lost an island')
    check(top.buffer(APRON,quad_segs=8).difference(restored).area<1.e-5,'Narrow root mask')
    check(restored.difference(top.buffer(APRON+.03,quad_segs=8)).area<1.e-5,'Overgrown root mask')
    verts, idx = np.unique(packed.reshape(-1,2),axis=0,return_inverse=True)
    origin = verts.min(0)
    return top, dict(origin=origin.tolist(), points=(verts-origin).ravel().tolist(), indices=idx.ravel().tolist())


def live_grade(folder):
    atlas = read(ATLAS)
    fixed = read(folder/'fixed.json')
    scene = read(folder/'scene/capture.json')
    check(atlas['geometry']['sha256']==fixed['geometry']==scene['geometry'] and
          atlas['contact']['sha256']==fixed['contact']==scene['contact'] and
          atlas['layers']==scene['layers'],'Stale terrain survey')
    layers = {a['path']:a['sha256'] for a in atlas['layers']}
    road, fit = [PUB/f'campus/{key}.bin.gz' for key in ('roadbed','sitefit')]
    for path in (road,fit):
        check(digest(path.read_bytes())==layers[str(path.relative_to(PUB))],'Stale backing layer')
    placements = []
    for path,sha in layers.items():
        if PUB/path in (road,fit):
            continue
        check(digest((PUB/path).read_bytes())==sha,'Stale parcel layer '+path)
        for item in unpack(PUB/path)[0].get('placements',[]):
            placements.extend(item.get('grid',[]))
    grid = Grade(PUB/atlas['contact']['path'],road,unpack(fit)[0]['fit'],placements)
    # The live coarse grid also contains authored placements and ramp edits.
    grid.base = np.fromfile(folder/'scene/survey.i16','<i2')
    check(len(grid.base)==len(grid.delta),'Incomplete assembled height grid')
    return fixed,grid,layers


def bake(folder):
    fixed,grid,layers = live_grade(folder)
    files = {r['asset']:r for r in fixed['files']}
    sites = {r['asset']:r for r in fixed['sites']}
    groups = []
    total = area = 0
    for source in read('content/authoring/huashan/index.json')['sites']:
        key = source['asset']
        site = sites[key]
        row = files[key]
        check(site['region'] and site['yaw']==0 and
              site['digest']==row['sha256']==source['glbSHA256'] and
              row['origins']==[site['p']]==[[0,0,0]], 'New placement for '+key)
        model = Model(row)
        blocks = [p for part in model.parts() if (p:=panels(part)) is not None and len(p)]
        if not blocks:continue
        p = np.concatenate(blocks)
        top, stencil = outline(p,grid.grade)
        if not stencil:continue
        total += len(p)
        area += top.area
        groups.append(dict(site=site['id'],asset=key,sha256=row['sha256'],**stencil))
    check(groups,'Mark the new road materials in the exporter')
    print(len(groups),'placed assets,',total,'input faces,',round(area,1),'m² before clearance (sum per asset),',
          sum(len(g['indices'])//3 for g in groups),'mask faces')
    return encode(dict(inset=APRON, roadbed=layers['campus/roadbed.bin.gz'],
                       fit=layers['campus/sitefit.bin.gz'], groups=groups))+b'\n'


if __name__=='__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('survey',type=Path)
    parser.add_argument('--out',type=Path)
    args = parser.parse_args()
    data = bake(args.survey)
    if args.out:
        with args.out.open('xb') as f:f.write(data)
    else:
        check(OUT.read_bytes()==data,'Regenerate the changed path footprints with --out')
