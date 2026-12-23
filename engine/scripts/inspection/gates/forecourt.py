# SPDX-License-Identifier: MIT
"""Survey-fitted surfaces for the gate and the 26 marked spaces in PR 57."""
from collections import defaultdict
import numpy as np
from scipy import ndimage
from fit import rect

BAYS = [(-12.45-2.95*i, y) for y in (7.35, 24.15) for i in range(13)]
LOT = (-54.98, 4.23, -9.60, 27.08)
NECK = (-9.60, 14.60, -2.61, 22.10)
NAMES = {
    'LotStops': ('车轮定位挡', 'other'), 'LotStud': ('固定螺栓', 'other'),
    'LotTees': ('泊位标线', 'floor'), 'LotJoint': ('路面分缝', 'floor'),
    'LotAggregate': ('铺地骨料', 'floor'), 'LotMarker': ('停车标牌', 'sign'),
    'BlueLights': ('林下双排路灯', 'column'), 'PickupBank': ('雨篷取餐柜', 'furniture'),
    'GardenPots': ('沿街瓷盆', 'furniture'), 'ContainerPlants': ('花架植栽', 'plant'),
    'FlowerStands': ('盆栽木架', 'furniture'), 'Tent': ('等候绿篷', 'roof'),
    'BoxJunction': ('路口网格', 'floor'), 'MedianTrough': ('端头花槽', 'furniture')
}


def sample(table, u, v):
    x,y = np.broadcast_arrays(u,v)
    return ndimage.map_coordinates(table,[y.ravel()*4,x.ravel()*4],order=1,
                                   mode='nearest').reshape(x.shape)


def lines(a,b,pitch=.5):
    return np.linspace(a,b,int(np.ceil((b-a)/pitch))+1)


def linework(a, ix, tree_pit):
    """Drape the contributor's painted strokes over the crossfall.
    A single face at every intersection, including at the corners."""
    import shapely as shp
    tri = a[ix]
    top = np.cross(tri[:,1]-tri[:,0],tri[:,2]-tri[:,0])[:,2] > 1.e-8
    paint = shp.union_all(shp.polygons(tri[top,:,:2]),grid_size=.0001)
    if tree_pit:
        # Cut only the strokes at the existing TS-011 planter. Its raised
        # granite ring has no paint in the source plaza.
        paint = shp.difference(paint,shp.box(13.97,5.22,16.42,7.69),grid_size=.0001)
    # Stay on the same half-metre lattice as the carriageway sampler.
    lo = np.floor(np.array(paint.bounds[:2])*2)/2
    hi = np.ceil(np.array(paint.bounds[2:])*2)/2
    u,v = np.mgrid[lo[0]:hi[0]:.5,lo[1]:hi[1]:.5]
    cells = shp.box(u.ravel(),v.ravel(),u.ravel()+.5,v.ravel()+.5)
    shapes = shp.intersection(cells,paint,grid_size=.0001)
    faces = shp.get_parts(shp.constrained_delaunay_triangles(shapes))
    faces = faces[shp.area(faces)>1.e-8]
    xy = shp.get_coordinates(shp.orient_polygons(faces)).reshape(-1,4,2)[:,:3]
    if abs(sum(shp.area(faces))-paint.area)>.003 or not len(xy):
        raise ValueError('Broken lane marking')
    p = np.column_stack([xy.reshape(-1,2),np.zeros(xy.size//2)])
    return p,np.tile([0.,0.,1.],(len(p),1)),np.arange(len(p)).reshape(-1,3)


class Yard:
    def __init__(self,frame,paving,survey):
        self.f, self.survey = frame,survey
        self.west = np.array(survey['west'])/1000
        east = np.array(survey['east'])/1000
        # Fill discontinuities in the exported contact samples (the old
        # booth cut and its apron) from the actual retained TS-011 tiles.
        local = (paving-frame.origin)@frame.rotation.T
        for tri in local:
            a,b,c = tri
            n = np.cross(b-a,c-a)
            if abs(n[2]) < 1.e-6:
                continue
            x0,y0 = np.maximum(0,np.ceil((tri[:,:2].min(0)+[0,10])*4).astype(int))
            x1,y1 = np.minimum([east.shape[1]-1,east.shape[0]-1],
                               np.floor((tri[:,:2].max(0)+[0,10])*4).astype(int))
            if x0>x1 or y0>y1:
                continue
            v,u = np.mgrid[y0:y1+1,x0:x1+1]
            x,y = u/4-a[0],v/4-10-a[1]
            i = (x*(c[1]-a[1])-y*(c[0]-a[0]))/n[2]
            j = (y*(b[0]-a[0])-x*(b[1]-a[1]))/n[2]
            h = a[2]+i*(b[2]-a[2])+j*(c[2]-a[2])
            use = (i>=-1.e-5)&(j>=-1.e-5)&(i+j<=1.00001)&((east[v,u]==0)|(east[v,u]<h))
            east[v[use],u[use]] = h[use]
        # Interpolate over the cylindrical booth only. No replacement paving
        # in those holes, just a bearing height for a beam or projecting sign.
        filled = east[tuple(ndimage.distance_transform_edt(east==0,return_distances=False,
                                                           return_indices=True))]
        self.plaza = ndimage.gaussian_filter(filled,.65)
        self.art = defaultdict(list)

    def cut(self, sha):
        s = self.survey
        assert [r[0] for r in s['moves']]==[3263,3264,15083]
        return dict(site='ts-huijinggate',asset='huijinggate',sha256=sha,grid=[],physical=[],
                    render=s['patch'],trees=s['moves'],fallback=False)

    def drive(self,x,y):
        # Keep a constant kerb relief over the measured slope. Ease back
        # into the lane below the original sidewalk, without an entry lip.
        u = np.clip((NECK[2]-x)/.85,0,1)
        relief = .112+.052*np.clip((x+8.7)/2.6,0,1)
        return sample(self.west,x+58,y)+relief*u*u*(3-2*u)

    def apron(self,x,y):
        return sample(self.plaza,x,y+10)

    def slab(self,box,open_side):
        a,b,c,d = box
        # The two patches share every throat vertex, not only the corners.
        tx = lines(a,c,.2 if a==NECK[0] else .5)
        ty = np.concatenate([lines(b,NECK[1])[:-1],lines(NECK[1],NECK[3]),lines(NECK[3],d)[1:]]) \
            if a==LOT[0] else lines(b,d)
        x,y = np.meshgrid(tx,ty)
        p = np.stack([x,y,self.drive(x,y)],axis=-1)
        q,r,s,t = p[:-1,:-1],p[:-1,1:],p[1:,1:],p[1:,:-1]
        surface = np.stack([q,r,s,q,s,t],axis=2).reshape(-1,3,3)
        self.art['车道'].extend(surface)
        self.f.faces['parking'].append(surface)
        for points in (p[0],p[-1,::-1],p[::-1,0],p[:,-1]):
            for s,t in zip(points,points[1:]):
                if s[0]==t[0] and (s[0]==open_side and NECK[1]<=min(s[1],t[1]) and
                                  max(s[1],t[1])<=NECK[3] or s[0]==NECK[2]):
                    continue
                drop = np.array([0,0,.65])
                self.art['侧缘'].extend([(s,t-drop,t),(s,s-drop,t-drop)])

    def ground(self):
        self.slab(LOT,LOT[2])
        self.slab(NECK,NECK[0])
        for i,(x,y) in enumerate(BAYS):
            y += (1 if i>=13 else -1)*2.335
            # One two-piece rubber stop, sections split by the wheel track.
            for side in (-1,1):
                cx = x+side*.78
                ring = rect(cx-.31,y-.094,cx+.31,y+.094)
                z = self.drive(*np.array(ring).T)
                self.f.obstacle(ring,z-.01,z+.103,'stops')
        for y in (.37,4.37,8.37,12.37,14.10,22.60,24.38,28.38):
            z = sample(self.west,54.03,y)
            self.f.obstacle(rect(-4.08,y-.11,-3.86,y+.11),z-.06,z+.674)
        for x in [-11.45-7.65*i for i in range(6)]:
            z = self.drive(x,29.62)-.112
            self.f.obstacle(rect(x-.065,29.555,x+.065,29.685),z-.1,z+5.78)
        for label,rgb in [('车道',[.352,.323,.283,1]),('侧缘',[.218,.212,.192,1])]:
            p = np.asarray(self.art[label])
            n = np.cross(p[:,1]-p[:,0],p[:,2]-p[:,0])
            name = 'E02.Fitted.'+label
            mat = dict(name=name,pbrMetallicRoughness=dict(baseColorFactor=rgb,metallicFactor=0))
            self.f.archive.add('forecourt.py','林下停车场 · '+label,'floor',name,
                               self.f.world(p.reshape(-1,3)),np.repeat(n@self.f.rotation,3,axis=0),
                               np.arange(p.size//3).reshape(-1,3),mat)

    def fixed(self):
        for cx in (14.71,18.03):
            for x in (cx-1.52,cx+1.52):
                for y in (1.61,4.65):
                    z = self.apron(x,y)
                    self.f.obstacle(rect(x-.032,y-.032,x+.032,y+.032),z-.09,z+2.22)
            ring=rect(cx-1.62,1.51,cx+1.62,4.75)
            z=self.apron(*np.array(ring).T)
            self.f.obstacle(ring,z+2.055,z+2.26,'roof')
        # Freestanding shade, posts and three banks of lockers. Retain
        # the walk-through under the overhang, including the two end posts.
        ring=rect(17.25,-8.90,17.97,-.83)
        z=self.apron(*np.array(ring).T)
        self.f.obstacle(ring,z-.12,z+2.1)
        ring=rect(15.79,-8.93,18.17,-.83)
        z=self.apron(*np.array(ring).T)
        self.f.obstacle(ring,z+2.2,z+2.39,'roof')
        for j in range(4):
            y=-8.9+2.68*j
            for x in (16.11,18.08):
                z=self.apron(x,y)
                self.f.obstacle(rect(x-.05,y-.05,x+.05,y+.05),z-.10,z+2.28)
        # Pull the pots inboard of the surveyed tree pits along both
        # passages. The gap at the west end opens into the car park.
        for y in (-.38,.32,1.06,2.05,2.88,3.90,4.67,5.31,6.41,
                  7.19,7.94,8.84,9.76,10.59,11.34,12.32,13.11,13.96):
            z=sample(self.west,51.,y)
            self.f.obstacle(rect(-7.22,y-.195,-6.78,y+.195),z-.08,z+.48)
        for y in (12.65,13.93,15.21):
            ring=rect(-54.36,y-.6,-53.71,y+.6)
            z=self.drive(*np.array(ring).T)
            self.f.obstacle(ring,z-.05,z+.5)
        for x in (-15.65,-25.80,-39.85,-49.10):
            z=sample(self.west,x+58,27.91)
            self.f.obstacle(rect(x-.05,27.86,x+.05,27.96),z-.06,z+.617)
        for ring in [rect(4.29,2.12,4.69,10.22),rect(8.,3.89,11.79,4.23)]:
            z=self.apron(*np.array(ring).T)
            self.f.obstacle(ring,z-.085,z+.73)

    def add(self, model):
        self.ground()
        self.fixed()
        for name,t,prims in model.nodes():
            if not name.startswith('E02.'):
                continue
            key = name.split('.')[1]
            if key not in NAMES:
                continue
            title,role=NAMES[key]
            for prim in prims:
                a,n,ix,mat = model.mesh(t,prim)
                if key in ('LotTees','LotJoint','BoxJunction'):
                    a,n,ix = linework(a,ix,key=='BoxJunction')
                x,y,h = a.T
                if key.startswith('Lot'):
                    h += self.drive(x,y) + {'LotTees':.016,'LotAggregate':.005,'LotJoint':.011,
                                           'LotMarker':-.222}.get(key,-.005)
                elif key=='BoxJunction':
                    h += self.apron(x,y)+.014
                elif key=='BlueLights':
                    h += self.drive(x,29.62)-.231
                else:
                    if key in ('FlowerStands','GardenPots','ContainerPlants','MedianTrough'):
                        # The through lane follows the public #50 wheel path.
                        # Keep the three troughs AND their foliage together at
                        # the far end of the aisle, clear of both wheel tracks.
                        median = np.abs(x)<2
                        x[x< -2] -= 1.1
                        x[(x>2)&(x<6)] -= .47
                        x[median] -= 54.035
                        y[median] += 10.26
                    h += np.where(x< -50,self.drive(x,y),
                                  np.where(x<0,sample(self.west,x+58,y),self.apron(x,y))-.13)
                self.f.archive.add('East-Gate.glb',title+' · '+name,role,name,
                                   self.f.world(a),n@self.f.rotation,ix,mat)
