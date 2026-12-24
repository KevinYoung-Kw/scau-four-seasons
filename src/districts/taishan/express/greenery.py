# SPDX-License-Identifier: GPL-3.0-only
"""在独立参照层复用五山校门木本库。树种、数量、树位为实拍估计。"""
from math import cos, sin, tau, pi
from pathlib import Path
from random import Random
import sys

from kit import material, mesh

_rings = []
_tubes = {}

# 这两个模块是校门工程的同级脚本。不要把它们的路径留给站体其他模块。
_ROOT = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(_ROOT/'models/wushan_gates'))
try:
    import trees
    from geometry import Geometry
finally:
    sys.path.pop(0)

_crowns = []
_wood = ('林木/树皮褐', '林木/树皮灰', '林木/树皮浅')
for key, code in zip(_wood, ('#655244', '#6A5E50', '#827257')):
    material(key, code, .87, 0, .68)
_LIME = material('林木/刷白', '#D8D7C6', .91, 0, .31)


def _offset(p, a, distance, rise=0):
    return p[0] + cos(a)*distance, p[1] + sin(a)*distance, p[2] + rise


def _trunk(name, rings, bark, seed, white):
    """沿原木本的四圈截面重采样。树皮起伏依树高变化，树腰刷白有独立边界。"""
    n, steps = 88, 45
    centers, radii = [], []
    for ring in rings:
        c = tuple(sum(a)/len(ring) for a in zip(*ring))
        centers.append(c)
        radii.append(sum(sum((u-v)**2 for u, v in zip(p,c))**.5
                         for p in ring)/len(ring))
    v, f = [], []
    for j in range(steps+1):
        k, t = min(2, j//15), (j-min(2,j//15)*15)/15
        p = tuple(a+(b-a)*t for a,b in zip(centers[k], centers[k+1]))
        z = p[2]
        for i in range(n):
            a = i*tau/n
            u = a + .043*sin(3*a+3.4*z + seed) + .021*cos(8*a-6*z)
            r = radii[k] + (radii[k+1]-radii[k])*t
            r *= 1 + .024*cos(6*u+seed) + .046*sin(4*u+seed+z*.9)
            r += .002*sin(21*u+seed) + .004*cos(12*u+2*z) + .0018*cos(35*u-z*5)
            v.append(_offset(p,a,r))
            if j:
                l, m = (j-1)*n+i, (j-1)*n+(i+1)%n
                f.append((l,m,m+n,l+n))
    f += [tuple(reversed(range(n))), tuple(range(n*steps,n*(steps+1)))]
    uv = [((j%n)/n,p[2]+seed*.043) for j,p in enumerate(v)]
    if white:
        # 共享边环，无接缝或重叠套筒。
        row = min(range(1,steps), key=lambda j:abs(v[j*n][2]-1.14))
        mesh(name, v[:(row+1)*n], f[:row*n]+[f[-2]], _LIME, True)
        _rings.extend(uv[:(row+1)*n])
        uv=uv[row*n:]
        f=f[row*n:-2]+[f[-1]]
        v=v[row*n:]
        f=[tuple(i-row*n for i in face) for face in f]
    _rings.extend(uv)
    mesh(name, v, f, bark, True)


def _tree(x, y, z, h, r, seed, near=False, fig=False, street=False):
    g = Geometry()
    (trees.banyan if fig else trees.tree)(g, x, y, z, h, r, seed)
    bark = _wood[seed % 3]
    # 棚边直干在 3.6 米以上分杈。单调提高枝点及同位置叶簇，不拉长叶片。
    def transform(p):
        if not near:
            return p
        dx,dy,dz = (a-b for a,b in zip(p,(x,y,z)))
        t = max(0,dz/h)
        crown = .19 if not fig else .135
        base = 3.74 if not fig else 3.15
        height = dz if t <= .05 else (base+(h-base)*(t-crown)/(1-crown)
                 if t>=crown else .05*h+(base-.05*h)*(t-.05)/(crown-.05))
        # 直径随门冠和树位调整。保留校门树的原有根盘和枝条关系。
        factor = 1. if fig else .8 + .20*min(1., max(0.,(t-.24)/.19))
        return x+dx*factor, y+dy*factor, z+height

    for (label, _), (verts, faces) in g.buffers.items():
        v = [transform(q) for q in verts]
        if near and label=='EvergreenRoots':
            # 根盘留在地面。抬高分枝时，不把根翼拉到行人视线处。
            v = [(a,b,z+.47*(q[2]-z)) for (a,b,_),q in zip(v,verts)]
        if near and label in ('Evergreen','Banyan'):
            n = 16 if fig else 10
            _trunk('环境/近景树干', [v[j:j+n] for j in range(0,4*n,n)], bark,seed,street)
            v = v[n*4:]
            faces = [tuple(i-4*n for i in f) for f in faces if min(f)>=4*n]
        color = _LIME if street and label.endswith('Roots') and not fig else bark
        name = '环境/校门木本·'+label
        if label in ('Evergreen','Banyan','EvergreenRoots','BanyanRoots'):
            # 校门树库用四圈管段扫出主枝与板根。按每圈周长和中心线放样。
            n = {'Evergreen':6,'Banyan':9,'EvergreenRoots':5,'BanyanRoots':7}[label]
            uv = _tubes.setdefault(name,[])
            a = 0
            while a<len(v):
                sides = (10 if label=='Evergreen' else 16) if (
                    not near and not a and label in ('Evergreen','Banyan')) else n
                prev = None
                length = .071*a
                for j in range(4):
                    row = v[a+j*sides:a+(j+1)*sides]
                    c = tuple(sum(q)/sides for q in zip(*row))
                    if prev:
                        length += sum((d-e)**2 for d,e in zip(c,prev))**.5
                    prev=c
                    uv.extend((k/sides,length) for k in range(sides))
                a += sides*4
        mesh(name, v, faces, color, True)
    for kind, variant, pt, scale, rot in g.crowns:
        _crowns.append((kind,variant,transform(pt),scale,rot))


def _shrub(x,y,z,h,r,seed):
    g=Geometry()
    trees.shrub(g,x,y,z,h,r,seed)
    for (_, _mat),(v,f) in g.buffers.items():
        mesh('环境/灌木枝',v,f,_wood[0],True)
    _crowns.extend(g.crowns)


class _Ground:
    def __init__(self):
        self.buffers = {}
        self.greens = ['#182F20', '#203A21', '#304D26', '#476028',
                       '#526F33', '#70913A', '#90A94A', '#ABBB59']

    def part(self, group, color, points, faces):
        v, f = self.buffers.setdefault((group, color), ([], []))
        n = len(v)
        v.extend(points)
        f.extend(tuple(n+i for i in face) for face in faces)


    def verge(self, x, y):
        """树池附近的短草和落叶。独立种子避免改变上层树冠的投影。"""
        rnd = Random(int(x * 19))
        rand = rnd.uniform
        for _ in range(145):
            center = _offset((x, y, -.009), rand(0, tau), rand(.38, 1.29))
            for j in range(9):
                a = j*tau/9 + rand(-.2, .2)
                p = _offset(center, a, rand(.009, .092))
                side = rand(.004, .013)
                q = _offset(p, a, rand(.032, .116), rand(.045, .155))
                r = _offset(p, a, .021, (q[2]-p[2])*.57)
                self.part('环境/街树根际', rnd.choice(self.greens[3:]),
                          (_offset(p, a-tau/4, side), _offset(r, a-tau/4, side*.72),
                           q, _offset(r, a+tau/4, side*.72), _offset(p, a+tau/4, side)),
                          ((0, 1, 3, 4), (1, 2, 3)))
        for _ in range(65):
            a = rand(0, tau)
            p = _offset((x, y, .004), rand(0, tau), rand(.30, 1.28))
            length = rand(.055, .146)
            radius = length*rand(.18, .32)
            q = _offset(p, a, .43*length)
            self.part('环境/街树根际', rnd.choice(('#AC7A37', '#98713D', '#9E913E')),
                      (p, _offset(q, a-tau/4, radius, .006), _offset(p, a, length),
                       _offset(q, a+tau/4, radius, .01)), ((0, 1, 2), (0, 2, 3)))

    def finish(self):
        for (group, color), (v, f) in self.buffers.items():
            mesh(group, v, f, color)


def build(detailed=True):
    _crowns.clear()
    _rings.clear()
    _tubes.clear()
    rnd = Random(549)
    rand = rnd.uniform
    ground = _Ground()
    for j,(n, y, step) in enumerate(((10,14.8,5.65),(11,9.7,5.18))):
        for i in range(n):
            x,v = -13 + i*step + rand(-.8,.8), y+rand(-1.,1.)
            _tree(x,v,-.12+(v-7)*.35,rand(8.1,11.),rand(3.3,4.6),31*j+i,near=bool(j))
    for i in range(5):
        _tree(rand(39.8,41.4),-12.5+i*4.4,-.12,rand(8.6,10.),3.8,483+i,True)
    for i in range(60):
        x,y = rand(-14,40),rand(8.0,12.9)
        _shrub(x,y,-.12+(y-7)*.35,rand(.9,2.1),rand(.7,1.52),410+i)
    for i,(x,y) in enumerate(((-3.1,-8.84),(10.9,-9.48),(18.15,-9.70),(22.8,-8.9))):
        _tree(x,y,0,9.3+i*.21,4.21,420+i,True,street=True)
        ground.verge(x,y)
    _tree(30.50,-8.13,0,8.36,2.97,31,True)
    for i,(x,y) in enumerate(((31.516,-12.384),(32.04,-14.42),(33.8,-15.26),(36.07,-14.26))):
        _tree(x,y,-.033,9.1+.46*i,3.21,533+i,True)
    for i in range(5):
        _tree(31.6+i*2.24,-17.14+rand(-.7,.7),-.13,10.9,4.4,237 if i==1 else 276 if i==3 else 218+i,
              True,fig=i in (1,3))
    if detailed:
        # 林下保留稀疏的第二层树冠，透出枝间光隙。
        for i in range(11):
            _shrub(41.+.56*sin(i),-19.4+i*1.7,-.16,3.5+1.8*abs(cos(i)),1.95,684+i)
        # 红牌背面留出净空。灌木由真实枝梢构成，林下有疏密交错的空隙。
        for i in range(46):
            _shrub(rand(31.92,35.02),rand(-15.84,-12.80),-.034,rand(.28,1.14),rand(.35,.69),185+i)
        for i in range(45):
            _shrub(rand(34.58,40.), rand(-19.8,-13.43),-.14,rand(1.2,3.4),rand(.86,1.65),352+i)
        for i in range(430):
            u = (rand(30.32,31.98),rand(-15.85,-12.18),rand(-.032,-.027))
            phi = rand(0,tau)
            size = rand(.029,.138)
            if abs(u[0]-31.18-.09*(u[1]+13.62))<.091 and -14.61<u[1]<-12.59:
                continue
            # 红牌在局部旋转 0.09 弧度，换到世界坐标后沿 Y 负向延伸。
            if -14.75<u[1]<-12.49:
                delta = u[0]-31.184+.09024*(u[1]+13.623)
                if abs(delta)<.171:
                    u = (u[0]+(.19 if delta>0 else -.19),u[1],u[2])
            leaf=[u]
            for t,span in ((.27,.154),(.57,.202),(.8,.134)):
                c=_offset(u,phi,size*t,.004*sin(t*pi))
                leaf.extend((_offset(c,phi-tau/4,span*size,.003*t),
                             c,_offset(c,phi+tau/4,span*size,.006*t)))
            leaf.append(_offset(u,phi,size,.002))
            ground.part('环境/林缘落叶',rnd.choice(('#997249','#937345','#56442C','#746541')),
                        leaf,((0,1,2),(0,2,3),(1,4,5,2),(2,5,6,3),
                              (4,7,8,5),(5,8,9,6),(7,10,8),(8,10,9)))
    ground.finish()


def _shoot(kind, variant, leaf):
    import bpy
    from mathutils import Vector
    source=trees._spray(kind,variant)
    vs,fs,colors=[],[],[]
    for (label,key),(verts,faces) in source.buffers.items():
        c=source.colors[key][0]
        rgb=[(int(c[i:i+2],16)/255)**2.2 for i in (1,3,5)]
        if label!='Leaf':
            base=len(vs)
            vs.extend(verts)
            fs.extend(tuple(i+base for i in f) for f in faces)
            colors.extend([(*rgb,1.)]*len(verts))
            continue
        # 延用校门叶簇的各个着生点和叶序，按原来的脊线增补两侧弧面。
        for k in range(0,len(verts),5):
            p,r,q,l,m = map(Vector, verts[k:k+5])
            first=len(vs)
            vs.append(p)
            colors.append((*[a*.56 for a in rgb],1.))
            for t,w in ((.31,.78),(.59,.95),(.79,.59)):
                mid=p.lerp(q,t)
                mid.z += .026*sin(pi*t)-.018*t*t
                for side,tone in ((r,1.02),(m,1.29),(l,.86)):
                    u=mid.copy()
                    if side!=m:
                        u+=(side-m)*w*.86
                    vs.append(u)
                    colors.append((*[a*tone for a in rgb],1.))
            q.z-=.018
            vs.append(q)
            colors.append((*[a*1.12 for a in rgb],1.))
            for face in ((0,1,2),(0,2,3),(1,4,5,2),(2,5,6,3),
                         (4,7,8,5),(5,8,9,6),(7,10,8),(8,10,9)):
                fs.append(tuple(first+i for i in face))
    data=bpy.data.meshes.new('五山·'+kind+str(variant))
    data.from_pydata(vs,[],fs)
    data.update()
    assert not data.validate()
    data.polygons.foreach_set('use_smooth',[True]*len(fs))
    attr=data.color_attributes.new(name='Color',type='BYTE_COLOR',domain='POINT')
    attr.data.foreach_set('color',[v for c in colors for v in c])
    data.color_attributes.active_color=attr
    data.materials.append(leaf)
    return data


def plant(parent,mat):
    import bpy
    sys.path.insert(0,str(_ROOT/'src/campus'))
    try:
        from botany_detail import bark
    finally:
        sys.path.pop(0)
    col=parent.users_collection[0]
    from surfaces import bark_maps
    import numpy as np
    bark_map={name:bark(mat(name)) for name in _wood}
    skin=bark_maps(bark(mat(_wood[0])))
    for ob in col.objects:
        if ob.type!='MESH':
            continue
        near = ob.name=='环境/近景树干' or ob.name in _tubes
        if near:
            data=ob.data
            coords = _tubes.get(ob.name,_rings)
            assert len(coords)==len(data.vertices)
            indices=np.empty(len(data.loops),dtype=np.int32)
            data.loops.foreach_get('vertex_index',indices)
            uv=np.array(coords,dtype=np.float32)[indices]
            # 环末四边形从 87/88 过渡到 1，避免 UV 跨整张图回绕。
            for face in data.polygons:
                if face.loop_total==4 and uv[face.loop_start,0]>uv[face.loop_start+1,0]:
                    uv[face.loop_start+1:face.loop_start+3,0]=1.
            data.uv_layers.new(name='Bole').data.foreach_set('uv',uv.ravel())
        for slot in ob.material_slots:
            if slot.name in bark_map:
                slot.material=skin if near else bark_map[slot.name]
    leaf=mat(material('环境/校门树叶','#FFFFFF',.58))
    nt=leaf.node_tree
    p=nt.nodes.get('Principled BSDF')
    color=nt.nodes.new('ShaderNodeVertexColor')
    color.layer_name='Color'
    color.location=(-495,250)
    nt.links.new(color.outputs[0],p.inputs['Base Color'])
    p.inputs['Specular IOR Level'].default_value=.25
    trans=nt.nodes.new('ShaderNodeBsdfTranslucent')
    trans.location=(110,-220)
    mix=nt.nodes.new('ShaderNodeMixShader')
    mix.location=(410,100)
    mix.inputs[0].default_value=.28
    out=nt.nodes.get('Material Output')
    out.location=(680,100)
    nt.links.new(color.outputs[0],trans.inputs['Color'])
    nt.links.new(p.outputs[0],mix.inputs[1])
    nt.links.new(trans.outputs[0],mix.inputs[2])
    nt.links.new(mix.outputs[0],out.inputs[0])
    shoots={}
    for kind,variant,loc,scale,rot in _crowns:
        key=kind,variant
        if key not in shoots:
            shoots[key]=_shoot(kind,variant,leaf)
        ob=bpy.data.objects.new('环境/校门枝叶',shoots[key])
        col.objects.link(ob)
        ob.parent=parent
        ob.location=loc
        ob.scale=scale
        ob.rotation_euler=rot
    print('NURSERY',len(shoots),'SHOOTS',len(_crowns),flush=True)
