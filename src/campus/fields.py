# SPDX-License-Identifier: GPL-3.0-only
"""Outdoor sports facilities for Wushan. Entrypoint build(parent_collection).
Units in metres. Requires only Blender Python and the adjacent geo/base.json.
Additional survey notes and assumptions are in geo/FIELDS.md.
"""
from pathlib import Path
from math import pi, sin, cos, atan2, hypot, sqrt, acos, ceil
import json, random
import bpy
from mathutils import Vector
from collections.abc import Mapping

DATA=Path(__file__).resolve().parent/'geo'/'base.json'
TOP=.12
PAINT=.137
# sRGB pigment targets. Welt-scale procedural wear is shared between batches.
COLORS={
 '跑道':'A44F3A','跑道深':'934432','跑道浅':'B55D45','跑道端部':'915043',
 '内场':'4C8158','草浅':'629547','草深':'5A8C42','草中':'5E9148',
 '六一草深':'437043','六一草浅':'72A44C',
 '线漆':'ECE9D9','标黄':'E4C04C','棕红':'AD5943','海蓝':'43738B','淡绿':'538575',
 '暗绿':'326C61','蓝绿':'35797A','水泥':'ABA799','深水泥':'797B72','旧墙':'C6C3AF',
 '看台绿':'528274','看台蓝':'426EA0','浅蓝':'709FB4','立柱':'4C5558','金属':'B6C0BE',
 '钢索':'778583','棚面':'D0D5D2','背光':'364047','栅绿':'23574F','砖沙':'C4A071',
 '篮筐':'C64226','单杠蓝':'27508F','篮架蓝':'163F74',
 '篮板透明':'78AFC0','泰山跑道灰蓝':'5B7692',
 '泰山场蓝':'238FBD','泰山场红':'BD5D68','泳池':'389BB1','浅池':'59B1BF','泳道':'1A596C','浮橙':'E3733D',
 '泳道浅':'83C4C2','网绳':'E0E1D5','遮棚蓝':'6896AE','玻璃':'8CABA9','地垫':'356C89',
 '灯板':'EBE9DE','灯杆白':'EDEDE8','球场灯头':'24282A','水磨石':'B7B5A6','踏道':'928E80','暗红':'934D42'}

# Stable IDs and names used by the R79 local assembler. Keep these separate
# from the generic OSM pitch loop so a caller can install this parcel once.
TAISHAN_NORTH_COURT_IDS=(865195428,865195429,865195430)
TAISHAN_NORTH_COURT_NAMES={rid:'泰山 · 篮球 '+str(rid) for rid in TAISHAN_NORTH_COURT_IDS}
TAISHAN_NORTH_APRON_NAME='泰山 · 北侧篮球场连续红铺地'
TAISHAN_NORTH_BASKET_NAMES={rid:'泰山 · 篮架 '+str(rid) for rid in TAISHAN_NORTH_COURT_IDS}
TAISHAN_NORTH_LIGHTS_NAME='泰山 · 北侧篮球场白色侧灯'
def create_materials():
    items={}
    for key,hexcode in COLORS.items():
        mid='五山运动 · '+key
        m=bpy.data.materials.get(mid)
        if m:items[key]=m;continue
        m=bpy.data.materials.new(mid)
        rgb=[int(hexcode[n:n+2],16)/255 for n in (0,2,4)]
        base=[v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4 for v in rgb]
        m.diffuse_color=(*base,1)
        m.use_nodes=True
        nodes=m.node_tree.nodes; cable=m.node_tree.links.new
        bs=next(n for n in nodes if n.type=='BSDF_PRINCIPLED')
        bs.inputs['Base Color'].default_value=(*base,1)
        bs.inputs['Roughness'].default_value=.74
        if key in ('金属','钢索','立柱','棚面','栅绿','看台蓝','篮筐','单杠蓝','篮架蓝'):
            bs.inputs['Metallic'].default_value=.42
            bs.inputs['Roughness'].default_value=.4
        if key in ('泳池','浅池','玻璃','泳道','泳道浅'):
            bs.inputs['Roughness'].default_value=.16
            bs.inputs['IOR'].default_value=1.333
        if key=='篮板透明':
            bs.inputs['Roughness'].default_value=.09
            bs.inputs['IOR'].default_value=1.45
            if 'Transmission Weight' in bs.inputs:
                bs.inputs['Transmission Weight'].default_value=.58
            bs.inputs['Alpha'].default_value=.30
            try:m.surface_render_method='DITHERED'
            except (AttributeError,TypeError):pass
            items[key]=m;continue
        if key in ('金属','钢索','标黄','线漆','网绳','灯板','灯杆白','球场灯头','玻璃','立柱','栅绿','浮橙','单杠蓝','篮架蓝'):
            items[key]=m;continue
        # Use metres so neighbouring stripes share continuous discoloration.
        p=nodes.new('ShaderNodeNewGeometry');p.location=(-840,35)
        noise=nodes.new('ShaderNodeTexNoise');noise.location=(-635,90)
        noise.inputs['Scale'].default_value=.32 if '草' in key else .6
        noise.inputs['Detail'].default_value=4.0
        noise.inputs['Roughness'].default_value=.68
        cable(p.outputs['Position'],noise.inputs['Vector'])
        ramp=nodes.new('ShaderNodeValToRGB');ramp.location=(-385,110)
        a,b=ramp.color_ramp.elements
        spread=.10 if key.startswith('六一草') else .32 if key.startswith('草') else .15
        a.position=.18;b.position=.85
        a.color=(*[v*(1-spread) for v in base],1)
        b.color=(*[min(v*(1+spread),1) for v in base],1)
        cable(noise.outputs['Fac'],ramp.inputs['Fac'])
        cable(ramp.outputs['Color'],bs.inputs['Base Color'])
        if key=='泰山跑道灰蓝':
            _lin=lambda hx:(*( (v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4) for v in (int(hx[n:n+2],16)/255 for n in (0,2,4)) ),1)
            # 与 northfield/materials.py 的 _epdm("TS13 · 灰蓝跑道缓冲带") 逐项同频对齐（世界米坐标零色差接缝）
            vor=nodes.new('ShaderNodeTexVoronoi');vor.location=(-860,220);vor.inputs['Scale'].default_value=180.0
            sep=nodes.new('ShaderNodeSeparateXYZ');sep.location=(-660,220)
            cable(p.outputs['Position'],vor.inputs['Vector']);cable(vor.outputs['Color'],sep.inputs['Vector'])
            noise.inputs['Scale'].default_value=235.0;noise.inputs['Detail'].default_value=2.0;noise.inputs['Roughness'].default_value=.62
            ramp.color_ramp.elements[0].position=.04;ramp.color_ramp.elements[0].color=_lin('33495F')
            ramp.color_ramp.elements[1].position=.94;ramp.color_ramp.elements[1].color=_lin('91A7BC')
            for pos,hx in ((.18,'5B7692'),(.83,'5B7692'),(.987,'91A7BC'),(.998,'E4ECED')):
                e=ramp.color_ramp.elements.new(pos);e.color=_lin(hx)
            cable(sep.outputs['X'],ramp.inputs['Fac'])
            grit_ramp=nodes.new('ShaderNodeValToRGB');grit_ramp.location=(-385,-10)
            grit_ramp.color_ramp.elements[0].position=.23;grit_ramp.color_ramp.elements[0].color=_lin('33495F')
            grit_ramp.color_ramp.elements[1].position=.77;grit_ramp.color_ramp.elements[1].color=_lin('91A7BC')
            gm=grit_ramp.color_ramp.elements.new(.50);gm.color=(*base,1)
            cable(noise.outputs['Fac'],grit_ramp.inputs['Fac'])
            mix0=nodes.new('ShaderNodeMix');mix0.data_type='RGBA';mix0.location=(-200,110)
            mix0.inputs[0].default_value=.34
            cable(ramp.outputs['Color'],mix0.inputs[6]);cable(grit_ramp.outputs['Color'],mix0.inputs[7])
            wear=nodes.new('ShaderNodeTexNoise');wear.location=(-660,-180)
            wear.inputs['Scale'].default_value=.35;wear.inputs['Detail'].default_value=5.0;wear.inputs['Roughness'].default_value=.62
            cable(p.outputs['Position'],wear.inputs['Vector'])
            def _mr(val,lo,hi,a,b,x,y):
                n=nodes.new('ShaderNodeMapRange');n.clamp=True;n.location=(x,y)
                cable(val,n.inputs[0])
                for idx,v in enumerate((lo,hi,a,b),1):n.inputs[idx].default_value=v
                return n.outputs['Result']
            mix1=nodes.new('ShaderNodeMix');mix1.data_type='RGBA';mix1.location=(-40,110)
            cable(_mr(wear.outputs['Fac'],.29,.47,.27,0.,-360,-180),mix1.inputs[0])
            cable(mix0.outputs[2],mix1.inputs[6]);mix1.inputs[7].default_value=_lin('44443F')
            mix2=nodes.new('ShaderNodeMix');mix2.data_type='RGBA';mix2.location=(120,110)
            cable(_mr(wear.outputs['Fac'],.52,.74,0.,.19,-360,-340),mix2.inputs[0])
            cable(mix1.outputs[2],mix2.inputs[6]);mix2.inputs[7].default_value=_lin('91A7BC')
            cable(mix2.outputs[2],bs.inputs['Base Color'])
            cable(_mr(wear.outputs['Fac'],.30,.70,.72,.90,-180,-340),bs.inputs['Roughness'])
            mul_d=nodes.new('ShaderNodeMath');mul_d.operation='MULTIPLY';mul_d.location=(-480,-360)
            cable(vor.outputs['Distance'],mul_d.inputs[0]);mul_d.inputs[1].default_value=.64
            sub_h=nodes.new('ShaderNodeMath');sub_h.operation='SUBTRACT';sub_h.location=(-300,-360)
            cable(noise.outputs['Fac'],sub_h.inputs[0]);cable(mul_d.outputs[0],sub_h.inputs[1])
            bump=nodes.new('ShaderNodeBump');bump.location=(-100,-360)
            bump.inputs['Strength'].default_value=.38;bump.inputs['Distance'].default_value=.004
            cable(sub_h.outputs[0],bump.inputs['Height']);cable(bump.outputs['Normal'],bs.inputs['Normal'])
        elif key in ('泳池','浅池','泳道','泳道浅'):
            noise.inputs['Scale'].default_value=4.5
            bump=nodes.new('ShaderNodeBump');bump.location=(-390,-145)
            bump.inputs['Strength'].default_value=.20;bump.inputs['Distance'].default_value=.036
            cable(noise.outputs['Fac'],bump.inputs['Height']);cable(bump.outputs['Normal'],bs.inputs['Normal'])
        items[key]=m
    return items

def group(parent,label):
    coll=bpy.data.collections.new(label)
    parent.children.link(coll)
    return coll

def frame(record):
    """Long local axis Y, short axis X. Fit parallel sides of OSM quadrilateral."""
    vs=record['xy'][:-1]
    x=sum(v[0] for v in vs)/len(vs);y=sum(v[1] for v in vs)/len(vs)
    edges=[(b[0]-a[0],b[1]-a[1]) for a,b in zip(vs,vs[1:]+vs[:1])]
    sizes=[hypot(dx,dy) for dx,dy in edges]
    k=sizes.index(max(sizes));t=(k+2)%len(vs)
    dx=edges[k][0]-edges[t][0];dy=edges[k][1]-edges[t][1]
    angle=atan2(-dx,dy)%pi
    if angle>pi*.5:angle-=pi
    return (x,y,angle),(sizes[k]+sizes[t])/2,(sizes[k-1]+sizes[(k+1)%4])/2

def arc(px,py,r,start=0,end=2*pi,n=36):
    return [(px+r*cos(start+(end-start)*i/n),py+r*sin(start+(end-start)*i/n)) for i in range(n+1)]

def stadium(r,a=42.195):
    return arc(0,a,r,0,pi,48)+arc(0,-a,r,pi,2*pi,48)+[(r,a)]

class Mesh:
    def __init__(self,collection,name,pose,materials,refs):
        self.coll=collection;self.label=name;self.pose=pose;self.materials=materials
        self.v=[];self.f=[];self.shade=[];self.refs=refs
    def face(self,c,*vertices):
        start=len(self.v)
        self.v.extend(vertices);self.f.append(tuple(range(start,len(self.v))));self.shade.append(c)
    def quad(self,c,p,z=TOP):
        self.face(c,*[(x,y,z) for x,y in p])
    def deck(self,c,x,y,w,d,z=TOP):
        u=w*.5;v=d*.5
        self.quad(c,[(x-u,y-v),(x+u,y-v),(x+u,y+v),(x-u,y+v)],z)
    def prism(self,c,contour,z1,z2):
        n=len(contour);idx=len(self.v)
        self.v.extend((x,y,z) for z in (z1,z2) for x,y in contour)
        self.f.extend([tuple(range(idx+n-1,idx-1,-1)),tuple(range(idx+n,idx+n*2))])
        self.f.extend((idx+k,idx+(k+1)%n,idx+n+(k+1)%n,idx+n+k) for k in range(n))
        self.shade.extend([c]*(n+2))
    def box(self,c,x,y,z,w,d,h):
        a=w*.5;b=d*.5
        self.prism(c,[(x-a,y-b),(x+a,y-b),(x+a,y+b),(x-a,y+b)],z-h*.5,z+h*.5)
    def rod(self,c,p,q,r=.042,sides=6):
        A,B=Vector(p),Vector(q)
        seg=(B-A)
        if seg.length<.00001:return
        axis=seg.normalized()
        u=axis.orthogonal().normalized();v=axis.cross(u)
        start=len(self.v)
        offsets=[r*(u*cos(i*2*pi/sides)+v*sin(i*2*pi/sides)) for i in range(sides)]
        self.v.extend(tuple(o+dv) for o in (A,B) for dv in offsets)
        for i in range(sides):
            j=(i+1)%sides
            self.f.append((start+i,start+j,start+sides+j,start+sides+i))
            self.shade.append(c)
    def path(self,seq,w=.095,color='线漆',z=PAINT):
        for (x,y),(u,v) in zip(seq,seq[1:]):
            dx=u-x;dy=v-y;L=hypot(dx,dy)
            if L<1e-5:continue
            b=.5*w/L
            self.quad(color,[(x+b*dy,y-b*dx),(u+b*dy,v-b*dx),(u-b*dy,v+b*dx),(x-b*dy,y+b*dx)],z)
    def rect(self,w,d,z=PAINT,color='线漆',line=.08):
        x=w*.5;y=d*.5
        self.path([(-x,-y),(x,-y),(x,y),(-x,y),(-x,-y)],line,color,z)
    def ring(self,c,u,v,z=TOP):
        a,b=stadium(u),stadium(v)
        for i in range(len(a)-1):
            self.quad(c,[a[i],b[i],b[i+1],a[i+1]],z)
    def finish(self):
        g=bpy.data.meshes.new(self.label)
        g.from_pydata(self.v,[],self.f)
        order={key:i for i,key in enumerate(dict.fromkeys(self.shade))}
        for key in order:g.materials.append(self.materials[key])
        g.polygons.foreach_set('material_index',[order[c] for c in self.shade])
        if g.validate(verbose=False):raise RuntimeError('Invalid sports mesh '+self.label)
        g.update()
        ob=bpy.data.objects.new(self.label,g)
        self.coll.objects.link(ob)
        x,y,a=self.pose
        ob.location=(x,y,0);ob.rotation_euler[2]=a
        ob['osm_ids']=','.join(map(str,self.refs))
        ob['source']='© OpenStreetMap contributors | ODbL 1.0'
        return ob

def goals(m,y,sgn):
    behind=y+sgn*1.75
    for end in (-3.66,3.66):
        m.rod('线漆',(end,y,.12),(end,y,2.56),.065,8)
        m.rod('网绳',(end,behind,.12),(end,behind,2.3),.036)
        m.rod('网绳',(end,y,2.56),(end,behind,2.3),.04)
        for j in range(1,6):
            m.rod('网绳',(end,y,.12+.4*j),(end,behind,.12+.355*j),.009,3)
    m.rod('线漆',(-3.66,y,2.56),(3.66,y,2.56),.066,8)
    for j in range(21):
        x=3.66*(j/10-1)
        m.rod('网绳',(x,behind,.12),(x,behind,2.3),.009,3)
        m.rod('网绳',(x,behind,2.3),(x,y,2.56),.009,3)
    for j in range(8):
        m.rod('网绳',(-3.66,behind,.13+.31*j),(3.66,behind,.13+.31*j),.009,3)

def field(m,w,l,loc=None):
    # Offset repeated swaths slightly in value, leaving full geometry viewable at oblique angles.
    W=w*.5;L=l*.5
    for j in range(16):
        col=('六一草深','六一草浅')[j%2] if loc=='六一' else ('草深','草浅','草中','草浅')[j%4]
        m.deck(col,0,(j-7.5)*l/16,w,l/16)
    m.rect(w,l,line=.13)
    m.path([(-W,0),(W,0)],.12)
    m.path(arc(0,0,9.15,n=64),.12)
    m.quad('线漆',arc(0,0,.17)[:-1],PAINT)
    for s in (-1,1):
        y=s*L
        goals(m,y,s)
        for a,b in [(20.16,16.5),(9.16,5.5)]:
            m.path([(-a,y),(-a,y-s*b),(a,y-s*b),(a,y)],.12)
        m.quad('线漆',arc(0,y-11*s,.16)[:-1],PAINT)
        beta=acos(5.5/9.15)
        m.path(arc(0,y-11*s,9.15,-s*pi/2-beta,-s*pi/2+beta,28),.12)
        for t in (-1,1):
            a=atan2(-s,-t)
            m.path(arc(W*t,y,1,a-pi/4,a+pi/4,8),.11)
            m.rod('线漆',(W*t,y,.12),(W*t,y,1.55),.025)
            m.face('标黄',(W*t,y,1.55),(W*t+.48,y+.13,1.43),(W*t,y,1.26))

def _side_goal(m,x_goal,y_center,side):
    # Permanent 7/8-a-side portable goal (5.0 m wide x 2.05 m high x 1.45 m deep)
    # facing inward from a touchline (side = -1 for east, +1 for west).
    half_w,h,depth = 2.5,2.05,1.45
    back = x_goal - side*depth
    for sy in (-half_w,half_w):
        y = y_center + sy
        m.rod('线漆',(x_goal,y,.12),(x_goal,y,h+.12),.045,8)
        m.rod('网绳',(back,y,.12),(back,y,h-.10),.028,5)
        m.rod('网绳',(x_goal,y,h+.12),(back,y,h-.10),.030,5)
        m.rod('网绳',(x_goal,y,.12),(back,y,.12),.024,5)
        for j in range(1,5):
            t=j/5
            m.rod('网绳',(x_goal,y,.12+h*t),(back,y,.12+(h-.22)*t),.008,3)
    m.rod('线漆',(x_goal,y_center-half_w,h+.12),(x_goal,y_center+half_w,h+.12),.046,8)
    for j in range(11):
        y = y_center + half_w*(j/5-1)
        m.rod('网绳',(back,y,.12),(back,y,h-.10),.008,3)
        m.rod('网绳',(back,y,h-.10),(x_goal,y,h+.12),.008,3)
    for j in range(6):
        z = .14 + (h-.26)*j/5
        m.rod('网绳',(back,y_center-half_w,z),(back,y_center+half_w,z),.008,3)


def _mini_goal_striped(m,x_front,yc,face_x):
    # East/west-facing red-and-white striped mini goal on the north red D-zone
    # (130835.jpg zoomed crops: left faces east +1, right faces west -1).
    half_w,h,depth = 1.5,2.0,1.10
    back = x_front - face_x*depth
    segs = 6
    for end in (yc-half_w,yc+half_w):
        for k in range(segs):
            za,zb = .12+h*k/segs, .12+h*(k+1)/segs
            m.rod('篮筐' if k%2==0 else '线漆',(x_front,end,za),(x_front,end,zb),.040,8)
        m.rod('网绳',(back,end,.12),(back,end,h-.08),.024,5)
        m.rod('网绳',(x_front,end,h+.12),(back,end,h-.08),.026,5)
        m.rod('网绳',(x_front,end,.12),(back,end,.12),.022,5)
        for j in range(1,5):
            t=j/5
            m.rod('网绳',(x_front,end,.12+h*t),(back,end,.12+(h-.20)*t),.008,3)
    for k in range(segs):
        ya,yb = yc-half_w+2*half_w*k/segs, yc-half_w+2*half_w*(k+1)/segs
        m.rod('线漆' if k%2==0 else '篮筐',(x_front,ya,h+.12),(x_front,yb,h+.12),.042,8)
    for j in range(9):
        y = yc + half_w*(j/4-1)
        m.rod('网绳',(back,y,.12),(back,y,h-.08),.008,3)
        m.rod('网绳',(back,y,h-.08),(x_front,y,h+.12),.008,3)
    for j in range(6):
        z = .14 + (h-.24)*j/5
        m.rod('网绳',(back,yc-half_w,z),(back,yc+half_w,z),.008,3)


def _liuyi_lamps(m):
    # 2026-12-20 field photos (130828, 130831, 131052, 131142) show:
    # - 2 west poles outside the west green fence along the straight;
    # - 2 east poles elevated on the hillside slope behind the rainbow stand;
    # each mast carries a 4-top + 2-bottom (6-head) LED floodlight array.
    towers = [
        (-49.8, -28.0, 0.0,  1, 0.0,  0.64),
        (-49.8,  22.0, 0.0,  1, 0.0,  0.64),
        ( 55.0, -34.0, 2.40, -1, 0.80, 2.75),
        ( 55.0,  22.0, 2.40, -1, 0.80, 2.75),
    ]
    for x,y,z0,face,ped_bot,ped_top in towers:
        m.box('深水泥',x,y,.5*(ped_bot+ped_top),1.2,1.2,ped_top-ped_bot)
        pole_top = z0 + 16.2
        m.rod('金属',(x,y,ped_top-.05),(x,y,pole_top),.165,10)
        m.rod('立柱',(x,y,pole_top),(x,y,pole_top+.32),.28,10)
        # Upper row: 4 floodlight heads; lower row: 2 heads flanking the mast.
        z_hi,z_lo = pole_top-.20, pole_top-1.02
        m.box('立柱',x,y,z_hi,.20,4.1,.13)
        for dy in (-1.65,-0.65,0.65,1.65):
            m.box('立柱',x,y+dy,z_hi,.34,.78,.68)
            m.box('灯板',x+face*.18,y+dy,z_hi,.058,.70,.61)
        m.box('立柱',x,y,z_lo,.20,2.1,.13)
        for dy in (-0.65,0.65):
            m.box('立柱',x,y+dy,z_lo,.34,.78,.68)
            m.box('灯板',x+face*.18,y+dy,z_lo,.058,.70,.61)


def _liuyi_ne_corner(m):
    # 2026-12-20 supplement photo: NE outer green rubber apron north-west of
    # the north restroom stair hosts stepped blue-post pull-up bars and stored
    # spare 5/7-a-side football goals with bold white diagonal V-braces.
    cy_arc = 42.195
    # Green rubber apron pocket outside the lane-8 curb (R in [47.85, 53.6], theta in [7, 52] deg).
    r0, r1 = 47.85, 53.6
    n_seg = 18
    for i in range(n_seg):
        a0 = (7.0 + 45.0 * i / n_seg) * pi / 180.0
        a1 = (7.0 + 45.0 * (i + 1) / n_seg) * pi / 180.0
        m.quad('淡绿', [
            (r0 * cos(a0), cy_arc + r0 * sin(a0)),
            (r1 * cos(a0), cy_arc + r1 * sin(a0)),
            (r1 * cos(a1), cy_arc + r1 * sin(a1)),
            (r0 * cos(a1), cy_arc + r0 * sin(a1)),
        ], .098)

    def arc_frame(r, deg):
        a = deg * pi / 180.0
        cx, cy = r * cos(a), cy_arc + r * sin(a)
        # Tangent along increasing theta (NW), outward along +R (NE).
        tx, ty = -sin(a), cos(a)
        nx, ny = cos(a), sin(a)
        return (cx, cy), (tx, ty), (nx, ny)

    def pt(o, t_vec, n_vec, s, d, z):
        return (o[0] + t_vec[0] * s + n_vec[0] * d,
                o[1] + t_vec[1] * s + n_vec[1] * d, z)

    # Stepped pull-up bar clusters along theta in [13, 30] deg.
    clusters = [
        (50.8, 15.5, [1.92, 2.18, 2.40], 1.55),
        (50.8, 22.8, [1.92, 2.18, 2.40], 1.55),
        (50.9, 28.8, [1.65, 2.02], 1.45),
    ]
    for r_bar, deg, heights, bay in clusters:
        o, tv, nv = arc_frame(r_bar, deg)
        n_bays = len(heights)
        xs = [(i - n_bays * 0.5) * bay for i in range(n_bays + 1)]
        post_h = [heights[0]] + [max(heights[i - 1], heights[i]) for i in range(1, n_bays)] + [heights[-1]]
        for s, h in zip(xs, post_h):
            p0 = pt(o, tv, nv, s, 0.0, .10)
            p1 = pt(o, tv, nv, s, 0.0, .10 + h + .08)
            m.rod('深水泥', pt(o, tv, nv, s, 0.0, .095), pt(o, tv, nv, s, 0.0, .145), .09, 6)
            m.rod('单杠蓝', p0, p1, .045, 8)
            m.rod('单杠蓝', pt(o, tv, nv, s, 0.0, .10 + h + .08), pt(o, tv, nv, s, 0.0, .10 + h + .11), .052, 8)
        for i, h in enumerate(heights):
            m.rod('旧墙', pt(o, tv, nv, xs[i], 0.0, .10 + h), pt(o, tv, nv, xs[i + 1], 0.0, .10 + h), .022, 8)

    # Stored spare football goals along theta in [35, 49] deg facing SW toward track.
    def stored_goal(r_g, deg, w_g=3.4, h_g=2.05, d_g=1.10, striped=True, v_brace=True):
        o, tv, nv = arc_frame(r_g, deg)
        hw = w_g * 0.5
        z0 = .10
        segs = 6
        for end in (-hw, hw):
            if striped:
                for k in range(segs):
                    za, zb = z0 + h_g * k / segs, z0 + h_g * (k + 1) / segs
                    m.rod('篮筐' if k % 2 == 0 else '线漆',
                          pt(o, tv, nv, end, 0.0, za), pt(o, tv, nv, end, 0.0, zb), .040, 6)
            else:
                m.rod('线漆', pt(o, tv, nv, end, 0.0, z0), pt(o, tv, nv, end, 0.0, z0 + h_g), .042, 6)
            # Rear frame & side struts (back along +nv toward outer edge).
            m.rod('线漆', pt(o, tv, nv, end, d_g, z0), pt(o, tv, nv, end, d_g, z0 + h_g - .10), .028, 5)
            m.rod('线漆', pt(o, tv, nv, end, 0.0, z0 + h_g), pt(o, tv, nv, end, d_g, z0 + h_g - .10), .030, 5)
            m.rod('线漆', pt(o, tv, nv, end, 0.0, z0), pt(o, tv, nv, end, d_g, z0), .026, 5)
        # Crossbar & rear top/bottom bars.
        m.rod('线漆', pt(o, tv, nv, -hw, 0.0, z0 + h_g), pt(o, tv, nv, hw, 0.0, z0 + h_g), .042, 6)
        m.rod('线漆', pt(o, tv, nv, -hw, d_g, z0 + h_g - .10), pt(o, tv, nv, hw, d_g, z0 + h_g - .10), .026, 5)
        m.rod('线漆', pt(o, tv, nv, -hw, d_g, z0), pt(o, tv, nv, hw, d_g, z0), .024, 5)
        # Distinctive bold white diagonal V-brace struts visible in the NE corner photo.
        if v_brace:
            for s_mid in (-hw * 0.48, hw * 0.48):
                s_out = -hw if s_mid < 0 else hw
                m.rod('线漆', pt(o, tv, nv, s_out, .12, z0 + h_g - .06),
                      pt(o, tv, nv, s_mid, .12, z0 + .08), .032, 5)
                m.rod('线漆', pt(o, tv, nv, 0.0, .12, z0 + h_g - .06),
                      pt(o, tv, nv, s_mid, .12, z0 + .08), .032, 5)
        # Sparse pale netting on back & roof.
        for j in range(9):
            s = hw * (j / 4.0 - 1.0)
            m.rod('网绳', pt(o, tv, nv, s, d_g, z0), pt(o, tv, nv, s, d_g, z0 + h_g - .10), .008, 3)
            m.rod('网绳', pt(o, tv, nv, s, d_g, z0 + h_g - .10), pt(o, tv, nv, s, 0.0, z0 + h_g), .008, 3)
        for j in range(5):
            z = z0 + .16 + (h_g - .28) * j / 4.0
            m.rod('网绳', pt(o, tv, nv, -hw, d_g, z), pt(o, tv, nv, hw, d_g, z), .008, 3)

    # Front pair with bold white V-braces + nested red-white pair slightly recessed.
    stored_goal(50.2, 46.8, w_g=3.4, h_g=2.05, d_g=1.10, striped=False, v_brace=True)
    stored_goal(50.3, 42.4, w_g=3.4, h_g=2.05, d_g=1.10, striped=True, v_brace=True)
    stored_goal(51.1, 38.2, w_g=3.2, h_g=1.98, d_g=1.05, striped=True, v_brace=False)
    stored_goal(51.5, 34.4, w_g=3.0, h_g=1.95, d_g=1.00, striped=True, v_brace=False)


def _liuyi_details(m,w,l):
    # 2026-12-20 field photos (#1-#4) verify: two cross-field yellow 7/8-a-side
    # pitches with 4 touchline small goals, east long-jump sand pit with twin
    # takeoff boards inside the green apron, west drain channel & green fence.
    W=w*.5;L=l*.5
    yp = PAINT + .002
    # Two cross-field yellow 7/8-a-side pitches (one per half of the 11-a-side turf).
    for sy in (-1,1):
        ya,yb = sy*2.2, sy*(L-2.2)
        y_lo,y_hi = min(ya,yb), max(ya,yb)
        yc = .5*(y_lo+y_hi)
        m.path([(-W,y_lo),(W,y_lo),(W,y_hi),(-W,y_hi),(-W,y_lo)],.095,'标黄',yp)
        m.path([(0,y_lo),(0,y_hi)],.090,'标黄',yp)
        m.path(arc(0,yc,5.5,n=40),.090,'标黄',yp)
        m.quad('标黄',arc(0,yc,.14)[:-1],yp)
        for sx in (-1,1):
            xg = sx*W
            # Penalty box (16.0 x 9.5 m), goal box (8.6 x 3.8 m), penalty spot.
            m.path([(xg,yc-8.0),(xg-sx*9.5,yc-8.0),(xg-sx*9.5,yc+8.0),(xg,yc+8.0)],.090,'标黄',yp)
            m.path([(xg,yc-4.3),(xg-sx*3.8,yc-4.3),(xg-sx*3.8,yc+4.3),(xg,yc+4.3)],.085,'标黄',yp)
            m.quad('标黄',arc(xg-sx*7.0,yc,.13)[:-1],yp)
            _side_goal(m,xg,yc,-sx)

    # Two east/west-facing red-and-white striped mini goals on the north red D-zone (130835.jpg).
    _mini_goal_striped(m,-19.0,59.5,1)
    _mini_goal_striped(m, 19.0,59.5,-1)

    # East-side long-jump sand pit & takeoff boards in green apron between lane 8
    # (x=46.26) and east stand front kerb (x=48.29), just south of north restroom.
    px0,px1,py0,py1 = 46.66, 47.94, 25.6, 34.4
    pcx,pcy = .5*(px0+px1), .5*(py0+py1)
    m.deck('砖沙',pcx,pcy,px1-px0,py1-py0,.118)
    for cx,cy,cw,cd in ((pcx,py0-.04,px1-px0+.16,.08),(pcx,py1+.04,px1-px0+.16,.08),
                        (px0-.04,pcy,.08,py1-py0),(px1+.04,pcy,.08,py1-py0)):
        m.box('水泥',cx,cy,.112,cw,cd,.036)
    for by in (23.2, 14.8):
        m.deck('线漆',pcx,by,1.22,.22,.126)

    # West straight muted-green apron extension, grated drain channel & high green fence.
    m.deck('淡绿',-48.265,0,.43,84.39,.105)
    m.deck('深水泥',-48.63,0,.30,84.39,.098)
    for k in range(-28,29):
        m.deck('水泥',-48.63,k*1.5,.24,.10,.106)
    fx = -48.92
    y0,span,count = -42.0, 3.0, 28
    m.box('深水泥',fx,0,.12,.18,span*count+.24,.24)
    for i in range(count+1):
        y = y0 + i*span
        m.rod('栅绿',(fx,y,.24),(fx,y,3.26),.042,6)
    for z in (.28, 1.75, 3.24):
        m.rod('栅绿',(fx,y0-.04,z),(fx,y0+span*count+.04,z),.032,6)
    for i in range(count):
        ya = y0 + i*span
        for side in (1,-1):
            for j in range(-2,6):
                a,b = max(.04,j*.60), min(span-.04,j*.60+1.50)
                if b-a<.06:continue
                t0,t1 = (a-j*.60)/1.50, (b-j*.60)/1.50
                z0,z1 = (.30+2.90*t0,.30+2.90*t1) if side>0 else (3.20-2.90*t0,3.20-2.90*t1)
                m.rod('栅绿',(fx+.008*side,ya+a,z0),(fx+.008*side,ya+b,z1),.012,3)
    _liuyi_ne_corner(m)


def track(m,loc,w,l):
    m.quad('跑道' if loc=='六一' else '跑道端部',stadium(36.5)[:-1],.102)
    if loc=='六一':
        m.ring('淡绿',46.26,48.05,.100)
        m.ring('水泥',48.05,48.20,.104)
    elif loc=='泰山':
        m.ring('泰山跑道灰蓝',46.26,47.50,.112)
    else:
        m.ring('水泥',46.26,47.50,.095)
    m.ring('旧墙',36.32,36.5,.125)
    for j in range(8):
        r=36.5+1.22*j
        m.ring(('跑道','跑道','跑道浅','跑道','跑道','跑道','跑道','跑道深')[j],r,r+1.22)
        if j==0:m.ring('线漆',36.46,36.54,PAINT)
        m.ring('线漆',r+1.18,r+1.26,PAINT)
        s=2*pi*(r-36.5)/(r+.6)
        p=lambda x:(x*cos(s),42.195+x*sin(s))
        m.path([p(r),p(r+1.22)],.104,'线漆',.143)
        for end in (-1,1):
            m.deck('标黄',end*(r+.6),-34+j*1.5,.65,.18,.143)
    m.deck('线漆',-41.38,-37.25,9.76,.15,.144)
    for side in (-1,1):
        x=side*(w*.25+18.25)
        m.deck('内场',x,0,36.4-w*.5,83.7,.115)
    field(m,w,l,loc)
    if loc=='泰山':
        for s in (-1,1):
            m.quad('砖沙',[(s*3,-l/2-4),(s*24,-l/2-4),(s*14,-l/2-15)] if s>0 else [(s*3,-l/2-4),(s*14,-l/2-15),(s*24,-l/2-4)],.116)
            m.path(arc(s*3,-l/2-3,1.05),.095)
    elif loc!='六一':
        m.deck('砖沙',0,-l/2-10,9,3.2,.121)
        m.deck('线漆',0,-l/2-7,8.4,.12,PAINT)
    if loc=='六一':
        _liuyi_details(m,w,l)
        _liuyi_lamps(m)
    else:
        for side in (-1,1):
            for end in (-1,1):
                x=side*46.5;y=end*59
                m.box('深水泥',x,y,.32,1.4,1.4,.64)
                m.rod('金属',(x,y,.6),(x,y,16.4),.165,10)
                for k in range(2):
                    z=16.6+k*.84
                    m.box('立柱',x,y,z,.21,4.8,.14)
                    for j in range(-2,3):
                        m.box('立柱',x,y+j*.92,z,.35,.82,.72)
                        m.box('灯板',x-side*.18,y+j*.92,z,.058,.74,.65)

def grandstand(m):
    # Shape follows the surveyed trapezoidal ground plan, front width ~129 m, back ~41 m.
    def x(j):return -50.8-.91*j
    def length(j):return 126-j*3.3
    m.prism('旧墙',[(x(24),-20),(x(0),-64),(x(0),64),(x(24),20)],0,1.2)
    for i in range(22):
        a=length(i)/2;b=length(i+1)/2;h=1.20+i*.38
        m.prism('水泥',[(x(i+1),-b),(x(i),-a),(x(i),a),(x(i+1),b)],1,h+.14)
        n=int(b/5)
        for j in range(-n,n):
            y=(j+.5)*5
            if abs(y)<3 or (i>15 and abs(y)<13):continue
            color=('看台蓝','浅蓝','旧墙')[(j//2+int(i>10))%3]
            m.box(color,x(i)-.45,y,h+.28,.56,4.38,.23)
            m.box(color,x(i)-.70,y,h+.48,.09,4.38,.37)
    m.box('旧墙',-69,0,10.8,6.5,24,3.45)
    m.box('背光',-65.7,0,11.1,.1,23,1.75)
    for j in range(-6,7):
        m.box('金属',-65.58,1.88*j,11.1,.17,.10,1.82)
    for j in range(-6,7):
        y=9.*j;half=abs(y)
        tail=-72.8+max(0,half-19)*.54
        z=15.3-.03*half
        m.rod('金属',(tail+1,y,.35),(tail+1,y,z),.22,8)
        m.rod('金属',(tail+1,y,z-3),(-48.5,y,z+1.6),.16,8)
        m.rod('金属',(tail,y,z),(-48.5,y,z+1.6),.17)
        for k in range(1,8):
            i=k/8
            xi=tail+(-48.5-tail)*i
            m.rod('金属',(xi,y,z+1.6*i),(xi,y,z-3+4.6*i),.06)
        if j==6:continue
        y2=y+9;tail2=-72.8+max(0,abs(y2)-19)*.54
        z2=15.3-.03*abs(y2)
        m.face('棚面',(tail,y,z+.15),(-48.,y,z+1.75),(-48.,y2,z2+1.75),(tail2,y2,z2+.15))
        m.face('金属',(-48.,y,z+1.75),(-48.,y,z+.95),(-48.,y2,z2+.95),(-48.,y2,z2+1.75))
        for k in range(6):
            t=k/6;xt=tail*(1-t)+tail2*t;zt=z*(1-t)+z2*t
            m.rod('金属',(xt,y+9*t,zt+.18),(-48.,y+9*t,zt+1.78),.049,5)

def bleachers(m,zone):
    if zone=='泰山':grandstand(m);return
    side=-1 if zone in ('华山','六一') else 1
    rows=7 if zone=='华山' else 8 if zone=='六一' else 9
    for i in range(rows):
        x=side*(47.9+i*.75);z=.34+.34*i
        m.box('看台绿' if zone=='启林南' else '深水泥',x,0,z*.5,.75,84,z)
        for j in range(-5,5):
            y=(j+.5)*8.4
            if zone=='华山':
                col='看台蓝' if (j//2+i//4)%2 else '旧墙'
                m.box(col,x,y,z+.11,.48,7.48,.21)
                m.box(col,x+side*.22,y,z+.25,.08,7.48,.24)
            else:m.box('浅蓝' if zone=='启林南' else '水泥',x,y,z+.026,.68,7.5,.05)
    x=side*(47.9+rows*.75)
    for j in range(-10,11):
        m.box('栅绿',x,j*4.2,z+.55,.08,.08,1.3)
    m.box('栅绿',x,0,z+1.15,.08,84,.08)
    if zone=='六一':
        for y in (-5,5):m.box('金属',x,y,z+2.3,.22,.22,4.6)
        m.box('旧墙',x,0,z+4.7,.32,13.6,3.9)
        m.box('背光',x+.18,0,z+4.7,.05,12.9,3.3)

def net(m,w,height,depth):
    half=w*.5+.36
    low=height-depth
    for side in (-1,1):
        m.rod('立柱',(side*half,0,TOP),(side*half,0,height+.11),.045)
    for j in range(5):
        z=low+depth*j/4
        sag=.08 if depth<.9 else .12
        for k in range(5):
            x=half*(k*.4-1);u=x+half*.4
            z0=z-sag*(1-(x/half)**2);z1=z-sag*(1-(u/half)**2)
            m.rod('网绳' if j==4 else '立柱',(x,0,z0),(u,0,z1),.025 if j==4 else .01,4)
    for k in range(1,16):
        x=half*(k/8-1)
        m.rod('立柱',(x,0,low-.085),(x,0,height-.085),.009,3)
def court(m,sport,W,L,index,with_racks=True,with_apron=True):
    W=min(W,15.0 if sport=='basketball' else 10.97 if sport=='tennis' else 9 if sport=='volleyball' else 6.1)
    L=min(L,28 if sport=='basketball' else 23.77 if sport=='tennis' else 18 if sport=='volleyball' else 13.4)
    w=W*.5;l=L*.5
    apron=.83 if sport!='badminton' else .55
    taishan_basketball = index in (865195428,865195429,865195430)
    if with_apron:
        m.box('深水泥',0,0,.029,W+apron*2+.23,L+apron*2+.23,.078)
    if taishan_basketball and with_apron:
        # Video survey confirms the three Taishan north courts were resurfaced
        # in blue with red key areas and a red perimeter apron.
        m.deck('泰山场红',0,0,W+apron*2,L+apron*2,.098)
    elif not taishan_basketball and with_apron:
        m.deck('暗绿',0,0,W+apron*2,L+apron*2,.098)
    pigment={'basketball':('泰山场蓝' if taishan_basketball else '淡绿' if index%3 else '棕红'),'tennis':'海蓝','badminton':'淡绿','volleyball':'棕红'}[sport]
    m.deck(pigment,0,0,W,L,.108 if taishan_basketball else TOP)
    m.rect(W,L,line=.075)
    if sport=='basketball':
        half=index==922693994
        if not half:
            m.path([(-w,0),(w,0)])
            m.path(arc(0,0,1.8))
            if taishan_basketball:
                # 678 / 721 / t156 可辨白色内环，保留无字中圈。
                inner,outer=arc(0,0,1.30,n=72),arc(0,0,1.45,n=72)
                for a,b,c,d in zip(inner,outer,outer[1:],inner[1:]):
                    m.quad('线漆',[a,b,c,d],PAINT+.001)
        for side in ((-1,) if half else (-1,1)):
            y=l*side;rim=y-1.58*side
            key_color = ('泰山场红' if taishan_basketball else '淡绿' if pigment=='棕红' else '暗红')
            m.deck(key_color,0,y-side*2.9,4.85,5.78,.129)
            m.path([(-2.42,y),(-2.42,y-side*5.8),(2.42,y-side*5.8),(2.42,y)])
            m.path(arc(0,y-side*5.8,1.79,n=24))
            r=min(6.75,w-.51)
            m.path(arc(0,rim,r,-side*pi/2-pi/2,-side*pi/2+pi/2,n=32))
            for t in (-1,1):m.path([(r*t,y),(r*t,rim)])
            if taishan_basketball and with_racks:
                _basketball_rack(m,side,l)
            elif not taishan_basketball:
                m.box('栅绿',0,y+side*.49,1.8,.145,.16,3.36)
                m.box('地垫',0,y+side*.49,.96,.31,.32,1.65)
                m.rod('金属',(0,y+side*.49,2.1),(0,y-side*1.2,3.49),.076)
                m.box('金属',0,y-side*.34,3.48,.15,1.7,.15)
                m.box('玻璃',0,y-side*1.20,3.61,1.8,.08,1.05)
            if with_racks and not taishan_basketball:
                m.box('线漆',0,y-side*1.20,3.08,1.84,.105,.069)
                pts=arc(0,rim,.225,n=12)
                for k,((x1,y1),(x2,y2)) in enumerate(zip(pts,pts[1:])):
                    m.rod('篮筐',(x1,y1,3.17),(x2,y2,3.17),.024,4)
                    if k%2==0:m.rod('网绳',(x1,y1,3.17),(x1*.58,rim+.58*(y1-rim),2.79),.011,3)
    else:
        serve=min(l*.83,6.4 if sport=='tennis' else 1.98 if sport=='badminton' else 3.0)
        sideMargin=1.37 if sport=='tennis' else .46
        m.path([(-w,0),(w,0)],.07)
        for s in (-1,1):
            inner=w if sport!='tennis' else (w-sideMargin)
            m.path([(-inner,s*serve),(inner,s*serve)],.067)
            if sport!='volleyball':
                xx=s*(w-sideMargin)
                m.path([(xx,-l),(xx,l)],.067)
                if sport=='badminton':
                    m.path([(0,s*serve),(0,s*l)],.067)
                    m.path([(-w,s*(l-.76)),(w,s*(l-.76))],.067)
                else:m.path([(0,s*serve),(0,0)],.067)
        net(m,W,1.18 if sport=='tennis' else 1.67 if sport=='badminton' else 2.55,.95 if sport!='badminton' else .76)
        if sport=='tennis':
            for s in (-1,1):
                for j in range(-2,3):m.box('栅绿',j*(w+.6)/2,s*(l+1.12),1.70,.081,.081,3.16)
                for z in (1.24,2.19,3.27):m.box('栅绿',0,s*(l+1.12),z,W+1.30,.08,.08)

def _record_id(record):
    if isinstance(record, Mapping):
        return int(record.get('id', record.get('osm_id')))
    return int(record)

def _record_for(records, rid):
    if isinstance(records, Mapping):
        rec=records.get(rid, records.get(str(rid)))
        if rec is None: raise KeyError(f'missing Taishan north court {rid}')
        return rec
    for rec in records:
        if _record_id(rec)==rid:return rec
    raise KeyError(f'missing Taishan north court {rid}')

def _basketball_rack(m, side, l, *, base_z=0.0):
    y=l*side
    post_y=y+side*.49; board_y=y-side*1.20
    # The field photos show a blue near-round column without the old thick pad.
    m.rod('篮架蓝',(0,post_y,base_z+.10),(0,post_y,base_z+3.23),.17,16)
    arm=[(0,post_y,base_z+3.13),
         (0,post_y-side*.10,base_z+3.34),
         (0,post_y-side*.38,base_z+3.55),
         (0,post_y-side*.78,base_z+3.58),
         (0,board_y,base_z+3.56)]
    for p,q,r in zip(arm,arm[1:],(.135,.13,.12,.115)):
        m.rod('篮架蓝',p,q,r,12)
    for brace_x in (-.22,.22):
        # Upper twin stays and lower triangular stays remain visible through
        # the glass-board silhouette, matching the photo's layered arm.
        m.rod('篮架蓝',(brace_x,post_y-side*.16,base_z+3.20),
              (brace_x,board_y-side*.14,base_z+3.72),.043,8)
        m.rod('篮架蓝',(brace_x,post_y-side*.08,base_z+2.33),
              (brace_x,board_y-side*.08,base_z+3.31),.052,8)
    # Open dark-blue perimeter frame leaves the transparent centre and braces
    # readable in oblique views.
    board_bottom,board_top=base_z+3.02,base_z+4.20
    for p,q in (((-.99,board_y,board_bottom),(.99,board_y,board_bottom)),
                ((.99,board_y,board_bottom),(.99,board_y,board_top)),
                ((.99,board_y,board_top),(-.99,board_y,board_top)),
                ((-.99,board_y,board_top),(-.99,board_y,board_bottom))):
        m.rod('篮架蓝',p,q,.055,10)
    m.box('篮板透明',0,board_y-side*.015,base_z+3.61,1.84,.02,1.08)
    # Backboard target square and red hoop / white-red net.
    target_y=board_y-side*.030
    for xa,za,xb,zb in ((-.295,3.36-.225,.295,3.36-.225),
                        (.295,3.36-.225,.295,3.36+.225),
                        (.295,3.36+.225,-.295,3.36+.225),
                        (-.295,3.36+.225,-.295,3.36-.225)):
        m.rod('线漆',(xa,target_y,base_z+za),(xb,target_y,base_z+zb),.018,4)
    rim=board_y-side*.31
    pts=arc(0,rim,.225,n=16)
    for k,((x1,y1),(x2,y2)) in enumerate(zip(pts,pts[1:])):
        m.rod('篮筐',(x1,y1,base_z+3.17),(x2,y2,base_z+3.17),.024,4)
        if k%2==0:
            m.rod('网绳' if (k//2)%2 else '篮筐',(x1,y1,base_z+3.17),
                  (x1*.58,rim+.58*(y1-rim),base_z+2.79),.011,3)

def build_taishan_north_courts(parent, records, *, base_z=0.0):
    """Build the three photographed Taishan north courts as a local parcel.

    `records` accepts the OSM records sequence or an id-keyed mapping. The
    original three court objects keep their stable names and OSM IDs. The
    adjacent red apron is one continuous mesh, so blue courts never expose a
    green strip between them. Separate rack and light meshes let R79 replace
    legacy objects without duplicating collision surfaces. The red-apron top
    remains 4 mm below the blue-court finish to avoid z-fighting at its seams.
    """
    mats=create_materials(); built=[]; court_data=[]
    for rid in TAISHAN_NORTH_COURT_IDS:
        rec=_record_for(records,rid); pose,L,W=frame(rec); x,y,a=pose
        L=min(L,28.0);W=min(W,15.0)
        court_data.append((rid,rec,pose,L,W))
    minx=min(pose[0]-W/2-.83 for _,_,pose,L,W in court_data)
    maxx=max(pose[0]+W/2+.83 for _,_,pose,L,W in court_data)
    miny=min(pose[1]-L/2-.83 for _,_,pose,L,W in court_data)
    maxy=max(pose[1]+L/2+.83 for _,_,pose,L,W in court_data)
    # One shared red apron under all three courts. Keep its finish below the
    # per-court blue finish while leaving old collision/base elevations intact.
    apron=Mesh(parent,TAISHAN_NORTH_APRON_NAME,(0,0,0),mats,list(TAISHAN_NORTH_COURT_IDS))
    apron.box('深水泥',(minx+maxx)/2,(miny+maxy)/2,base_z+.029,maxx-minx+.23,maxy-miny+.23,.078)
    apron.deck('泰山场红',(minx+maxx)/2,(miny+maxy)/2,maxx-minx,maxy-miny,base_z+.094)
    aob=apron.finish(); aob['part']='continuous_red_apron'; aob['source_courts']=','.join(map(str,TAISHAN_NORTH_COURT_IDS))
    built.append(aob)
    for rid,rec,pose,L,W in court_data:
        m=Mesh(parent,TAISHAN_NORTH_COURT_NAMES[rid],pose,mats,[rid])
        court(m,'basketball',W,L,rid,with_racks=False,with_apron=False)
        ob=m.finish(); ob.location.z=base_z; ob['part']='court'; ob['osm_id']=rid
        built.append(ob)
        # Make the racks separately callable while preserving court object names.
        rack=Mesh(parent,TAISHAN_NORTH_BASKET_NAMES[rid],pose,mats,[rid])
        _basketball_rack(rack,-1,L/2,base_z=base_z); _basketball_rack(rack,1,L/2,base_z=base_z)
        rob=rack.finish(); rob['part']='basketball_racks'; rob['source_court']=rid; built.append(rob)
    lights=Mesh(parent,TAISHAN_NORTH_LIGHTS_NAME,(0,0,0),mats,list(TAISHAN_NORTH_COURT_IDS))
    # Photos 1/2/5/6 and east148 place the white lamps at the red seams and
    # outer edges, away from the basket-post x axes. These are proportional
    # placements because the photos have no measured survey grid.
    lamp_xy=((603.1,-249.4),(622.0,-249.4),(642.7,-249.4),(661.1,-249.4))
    for x,y in lamp_xy:
        lights.box('灯杆白',x,y,base_z+.135,.34,.34,.08)
        lights.rod('灯杆白',(x,y,base_z+.16),(x,y,base_z+8.15),.072,12)
        lights.box('球场灯头',x,y,base_z+8.10,1.08,.13,.11)
        for offset in (-.34,.34):
            lights.box('球场灯头',x+offset,y,base_z+7.92,.48,.13,.22)
            lights.box('灯板',x+offset,y-.071,base_z+7.92,.39,.012,.15)
    lob=lights.finish();lob['part']='court_side_lights';lob['source_courts']=','.join(map(str,TAISHAN_NORTH_COURT_IDS));built.append(lob)
    return built
def pool(m,W,L,covered):
    count=8 if L>40 else 4
    spacing=W/count
    m.deck('泳池' if L>40 else '浅池',0,0,W,L)
    m.rect(W+.4,L+.4,z=.159,line=.46)
    for j in range(count):
        x=spacing*(j+.5)-W/2
        m.deck('泳道',x,0,.2,L-3,.127)
        for s in (-1,1):
            m.deck('泳道',x,s*(L/2-1.48),1,.22,.128)
            y=s*(L/2+.6)
            if L>40:
                m.box('金属',x,y,.46,.28,.33,.6)
                m.box('地垫',x,y,.78,.63,.68,.14)
        if j:
            x-=spacing*.5
            for k in range(ceil(L)):
                y=-L*.5+k+.5
                m.rod('浮橙' if k<5 or k>L-6 else '线漆' if k%2 else '地垫',(x,y-.50,.18),(x,y+.48,.18),.063,5)
    for s in (-1,1):
        for t in (-1,1):
            for k in (-.27,.27):
                x=s*W/2;y=t*(L/2-2.4)+k
                m.rod('金属',(x+s*.55,y,.15),(x+s*.55,y,.98),.035)
                m.rod('金属',(x+s*.55,y,.98),(x-s*.24,y,.98),.035)
                m.rod('金属',(x-s*.24,y,.98),(x-s*.24,y,.15),.035)
    if covered:
        # OSM marks only the Taishan 50 m pool as covered. Retain opening strips.
        for j in range(7):
            y=L*(j/6-.5)
            for side in (-1,1):
                x=side*(W/2+1)
                m.box('金属',x,y,2.64,.16,.16,5.28)
                m.rod('金属',(x,y,5.28),(0,y,7.95),.102)
                if j<6:
                    a=y+.17;b=y+L/6-.17
                    coords=[(x,a,5.25),(0,a,7.90),(0,b,7.90),(x,b,5.25)]
                    m.face('遮棚蓝' if j%2==0 else '棚面',*(coords if side<0 else coords[::-1]))
def build(parent_collection):
    src=json.loads(DATA.read_text())
    sport={r['id']:r for r in src['sport']}
    mats=create_materials()
    outdoor=group(parent_collection,'室外运动场地')
    groups={zone:group(outdoor,zone+' · 运动场地') for zone in ('华山','六一','泰山','启林南','启林北','嵩山','校本部')}
    built=[]
    inventory=[
        ('华山',922693988,922693989,316797587),
        ('六一',362332929,969710160,969710161),
        ('启林南',875393855,875393856,875393857),
        ('泰山',865195423,865195424,205495157)]
    by_id={int(rid):r for rid,r in sport.items()}
    for zone,land,oval,pitch in inventory:
        parent=groups[zone]
        pl=sport[oval]
        pose,L,W=frame(sport[pitch])
        x,y=pl['center']; angle=pose[2]
        pose=(x,y,angle)
        m=Mesh(parent,zone+' · 八道田径场与足球场',pose,mats,[oval,pitch,land])
        track(m,zone,min(W,68),min(L,105))
        track_ob=m.finish()
        if zone=='泰山':
            # Compare both the eight-lane red edge and the surrounding gray
            # concrete ring with the OSM running-polygon bound. Photos show
            # the red/gray transition meeting the blue apron, but do not give
            # a metric survey or the complete lane count. Preserve the existing
            # eight-lane geometry and expose both differences to the R79 audit.
            track_record=by_id[oval]
            track_pose,_,_=frame(sport[pitch])
            tx,ty=track_record['center'];ta=track_pose[2]
            a_straight=42.195
            red_radius=36.5+8*1.22
            gray_radius=47.50
            generated_red_north=ty+(a_straight+red_radius)*cos(ta)
            generated_gray_north=ty+(a_straight+gray_radius)*cos(ta)
            osm_north=max(p[1] for p in track_record['xy'][:-1])
            track_ob['north_edge_osm_y_m']=round(osm_north,3)
            track_ob['north_red_edge_generated_y_m']=round(generated_red_north,3)
            track_ob['north_gray_edge_generated_y_m']=round(generated_gray_north,3)
            track_ob['north_red_edge_minus_osm_m']=round(generated_red_north-osm_north,3)
            track_ob['north_gray_edge_minus_osm_m']=round(generated_gray_north-osm_north,3)
            track_ob['north_edge_review']='OSM north boundary y=-279.024 m; generated red edge is about 4.28 m north and its gray ring outer edge about 5.52 m north. Photo 4 shows the red/gray transition adjacent to the blue belt, but cannot settle the metric perimeter. Eight lanes are retained pending local measurement.'
        built.append(track_ob)
        refs=[205495150] if zone=='泰山' else [land]
        m=Mesh(parent,zone+' · 西看台' if zone!='启林南' else zone+' · 东看台',pose,mats,refs)
        bleachers(m,zone);built.append(m.finish())
    for rid,r in sport.items():
        tag=r['tags'];kind=tag.get('sport');facility=tag.get('leisure')
        if facility=='sports_centre' and kind=='swimming':
            zone='华山' if r['center'][0]<0 else '泰山'
            m=Mesh(groups[zone],zone+' · 泳池铺装',(0,0,0),mats,[rid])
            p=r['xy'][:-1]
            if sum(a[0]*b[1]-a[1]*b[0] for a,b in zip(p,p[1:]+p[:1]))<0:p=p[::-1]
            m.quad('水磨石',p,.087);built.append(m.finish())
        if facility!='swimming_pool' and (facility!='pitch' or kind not in ('basketball','tennis','badminton','volleyball')):continue
        pose,L,W=frame(r)
        x,y,a=pose
        zone='华山' if x<-900 else '启林北' if x>900 and y>310 else '启林南' if x>900 else '泰山' if x>400 else '六一' if y>550 else '嵩山' if -160<x<120 and 140<y<380 else '校本部'
        label='泳池' if facility=='swimming_pool' else {'tennis':'网球','basketball':'篮球','badminton':'羽毛球','volleyball':'排球'}[kind]
        if rid==969710162:
            # 2026-12-20 field photos confirm the northern semicircle is plain green
            # turf with no basketball court. Skip the legacy OSM 969710162 placeholder.
            continue
        if rid in TAISHAN_NORTH_COURT_IDS:
            # These three adjacent courts are assembled together below so
            # their red apron is continuous and racks/lights stay separable.
            continue
        m=Mesh(groups[zone],zone+' · '+label+' '+str(rid),pose,mats,[rid])
        if facility=='swimming_pool':pool(m,W,L,tag.get('covered')=='yes')
        else:court(m,kind,W,L,rid)
        built.append(m.finish())
    if all(rid in sport for rid in TAISHAN_NORTH_COURT_IDS):
        built.extend(build_taishan_north_courts(
            groups['泰山'],
            {rid:sport[rid] for rid in TAISHAN_NORTH_COURT_IDS},
            base_z=0.0,
        ))
    return built
