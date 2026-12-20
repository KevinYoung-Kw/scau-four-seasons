# SPDX-License-Identifier: MIT
"""Run 'python3 -B check.py' here. Checks use only the district source."""
import json
import math
import sys
from pathlib import Path
from collections import Counter

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from scene import MeshCollector, cross, sub
from yanshan.model import PITCH_YAW, BAY, HALL, HALL_YAW


def edge_distance(x,y,a,b):
    ux,uy = b[0]-a[0], b[1]-a[1]
    t = max(0,min(1,((x-a[0])*ux+(y-a[1])*uy)/(ux**2+uy**2)))
    return math.hypot(x-a[0]-ux*t,y-a[1]-uy*t)


def frame(x,y):
    # Same reference and rotation as fields.py/frame on OSM 969710161.
    dx,dy = x+284.728,y-626.657
    c,s = math.cos(PITCH_YAW),math.sin(PITCH_YAW)
    return c*dx+s*dy,-s*dx+c*dy


def gap_to_track(x,y):
    u,v = frame(x,y)
    return math.hypot(u,max(abs(v)-42.195,0))-47.5


def samples(site):
    for p in site['parts']:
        vs = p['verts']
        for x,y,z in vs:
            yield x,y
        for f in p['faces']:
            yield (sum(vs[j][0] for j in f)/len(f),
                   sum(vs[j][1] for j in f)/len(f))


def solids(site):
    # Each part batches independent solid primitives. A closed edge appears
    # twice with opposite orientations. Check winding and nonzero volumes.
    for part in site['parts']:
        vertices, faces = part['verts'],part['faces']
        edges = Counter((a,b) for face in faces for a,b in zip(face,face[1:]+face[:1]))
        assert all(n==1 and edges[b,a]==1 for (a,b),n in edges.items()),part['name']
        volume = 0.
        origin = vertices[0]
        for f in faces:
            a = sub(vertices[f[0]],origin)
            for j in range(1,len(f)-1):
                b,c = sub(vertices[f[j]],origin),sub(vertices[f[j+1]],origin)
                n = cross(b,c)
                volume += sum(x*y for x,y in zip(a,n))/6
        assert volume>0, (part['name'],volume)


def run():
    m = MeshCollector().add("yanshan")
    reports = m.report()
    total = sum(a["triangles"] for a in reports)
    assert 0 < total < 60000
    status = json.loads((HERE/"status.json").read_text(encoding="utf8"))
    byid = {s['id']:s for s in status['sites']}
    assert set(m.sites)==set(byid)
    # 188244790 past the field, 188244788 along the dining hall, and the
    # neighbouring end of 188244805. These are the parallel road axes, not
    # property lines. Each road is estimated 7.2 m wide in geo/base.json.
    roads = [
        ((-221.102,543.162),(-220.396,586.964)),
        ((-220.396,586.964),(-219.771,626.192)),
        ((-219.771,626.192),(-218.245,721.060)),
        ((-219.771,626.192),(-139.858,626.347)),
        ((-139.858,626.347),(-41.841,626.103)),
        ((-218.245,721.06),(-197.806,719.665)),
    ]
    for name,site in m.sites.items():
        desc=byid[name]
        assert site['pad']==desc['pad'] and list(site['xy'])==desc['xy']
        assert site['name']==desc['name']
        solids(site)
        pts=list(samples(site))
        road=min(edge_distance(x,y,a,b)-3.60 for x,y in pts for a,b in roads)
        msg=f"{name}  road margin {road:.3f} m"
        assert road>5.,msg
        if site['pad']=="liuyi":
            # The existing lamp bases are 1.4 m squares near the ends of the
            # straights. Their bounding circles conservatively cover the pads.
            lamp=min(math.hypot(u-46.5,abs(v)-59)-.99 for u,v in (frame(x,y) for x,y in pts))
            track=min(gap_to_track(x,y) for x,y in pts)
            # OSM way 362332929, oblique east wall and its north return.
            wall=min(-230.994-.512*(y-549.597)/(715.855-549.597)-x
                     for x,y in pts)
            assert max(y for x,y in pts)<715.788
            msg+=f"  lamp margin {lamp:.3f} m  track margin {track:.3f} m  east wall margin {wall:.3f} m"
            # South field-verified green container booth sits at y in [-57.8, -51.8],
            # keeping ~2.8 m clearance from the fields.py lamp pad edge.
            assert lamp>2. and track>.20 and wall>.10,msg
        print(msg)
    p=json.loads((HERE/"plaza.json").read_text(encoding="utf8"))
    xy=p["xy"]
    area=.5*sum(x*v-u*y for (x,y),(u,v) in zip(xy,xy[1:]+xy[:1]))
    assert 330 < area < 345 and min(y for x,y in xy)>p["road"]["vergeLimitY"]
    # The centre cut-out terminates before the apron and clears both risers.
    assert xy[5][0] > HALL[0]+(BAY-.678)/2
    assert xy[8][0] < HALL[0]-(BAY-.678)/2-.021
    for side,pt in [(-1,xy[7]),(1,xy[6])]:
        y = (HALL[1]-4.878*math.cos(HALL_YAW)
             + side*(BAY-.678)*.5*math.sin(HALL_YAW))
        assert 0<y-pt[1]<.06
    print(f"{total} triangles, all parts closed, plaza outline {area:.2f} m²")


if __name__=="__main__":
    run()
