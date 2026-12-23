# SPDX-License-Identifier: GPL-3.0-only
"""复开 station.blend，核对固定部件、落地与所选通道的净空。"""
import math
from pathlib import Path
import bpy
from mathutils import Vector

scene = bpy.context.scene
deps = bpy.context.evaluated_depsgraph_get()
scene.frame_set(1)
names = [o.name for o in scene.objects if o.type == 'MESH']
assert len(scene.timeline_markers)==13
assert not [x for x in names if any(t in x for t in ('纸箱','包裹','贴纸','编织袋','货车','广告'))]
for tag in ('蓝白柜/终端','黄柜/终端','京东/JDL','京东/快递','顺丰/标圈','顺丰/字','门楣/校徽与校名',
            '货架/端架斜拉杆','取件机/读码窗','寄件台/台板','风扇/叶片','路牌/中文'):
    assert any(tag in x for x in names), tag
assert not [x for x in bpy.utils.blend_paths(absolute=True) if not Path(x).exists()]

# 幕布、树皮的图像嵌在工程内，UV 与网格分开做检查。
for name in ('蓝篷/编织围布','蓝篷/遮阳布','蓝篷/热合筋'):
    data=scene.objects[name].data
    assert len(data.uv_layers.active.data)==len(data.loops)
for name in ('蓝篷/金属孔圈','蓝篷/穿孔绑绳','蓝篷/热合筋','靠梯/人字撑','靠梯/六角帽'):
    assert name in names
# 树穴一圈的轴向射线也必须落在侧棚铺面的边界上。居中的通行射线
# 检查不到向外飞出的长三角形，逐点检查复开的几何。
slab = scene.objects['侧棚/水泥地'].data.vertices
for vertex in slab:
    x, y, z = vertex.co
    assert 29.733 <= x <= 37.453 and -12.101 <= y <= 6.101 and -.159 <= z <= -.009, tuple(vertex.co)
assert any(abs(v.co.x-30.5)<.001 and abs(v.co.y+12.1)<.001 for v in slab)
feet=scene.objects['靠梯/外梁'].data.vertices
assert abs(min(v.co.z for v in feet)+.010)<.001
images=['TS-sheet-N.png','TS-sheet-ORM.png']
if '环境/近景树干' in names:
    images.extend(('TS-bark-N.png','TS-bark-C.png'))
    branches=[o for o in scene.objects if o.name.startswith('环境/校门枝叶')]
    prototypes={o.data for o in branches}
    assert len(prototypes)<len(branches)
    assert all(ob.color_attributes.get('Color') for ob in prototypes)
    assert scene.objects['环境/近景树干'].data.uv_layers.active.name=='Bole'
    # 机位前方靠梯和树干分离。测量值只对应这次独立件。
    tree=scene.objects['环境/近景树干'].data.vertices
    assert min((v.co.y+8.13)**2+(v.co.x-30.50)**2 for v in tree if v.co.z<.1)<.08
    print('SHARED',len(prototypes),'INSTANCES',len(branches))
for name in images:
    assert bpy.data.images[name].packed_file, name
print('EMBEDDED',images)


def check_clearance():
    """只检查棚、牌、木梯和 06 组相交，不把贴地根、叶与土层算作障碍。"""
    from mathutils.bvhtree import BVHTree

    def triangles(ob):
        data=ob.evaluated_get(deps).data
        return BVHTree.FromPolygons([ob.matrix_world @ v.co for v in data.vertices],
                                    [p.vertices[:] for p in data.polygons])

    def bounds(ob):
        corners=(ob.matrix_world @ Vector(v) for v in ob.bound_box)
        return [(min(axis),max(axis)) for axis in zip(*corners)]

    def overlap(a,b):
        return all(u[0]<=v[1] and v[0]<=u[1] for u,v in zip(a,b))

    targets=('蓝篷/编织围布','蓝篷/遮阳布','支架/沿街柱','蓝篷/脚管','靠梯/','京东/红牌','顺丰/牌座')
    bodies={ob.name:(bounds(ob),triangles(ob)) for ob in scene.objects
            if ob.type=='MESH' and ob.name.startswith(targets)}
    canopy=('蓝篷/编织围布','蓝篷/遮阳布')
    for curtain in canopy:
        for name,(_,shape) in bodies.items():
            if name not in canopy:
                assert not bodies[curtain][1].overlap(shape), (curtain,name)
    if '06 林带参照' in bpy.data.collections:
        for ob in bpy.data.collections['06 林带参照'].objects:
            if ob.type!='MESH':
                continue
            box=bounds(ob)
            shape=None
            for name,(target_box,tree) in bodies.items():
                if not overlap(box,target_box):
                    continue
                if shape is None:
                    shape=triangles(ob)
                assert not shape.overlap(tree), (name,ob.name)
    print('CLEARANCE OK',len(bodies),'targets')


check_clearance()

# Six paths in the local frame. Check the centre and both shoulders.
routes={
    'entry and through aisle':[(4,-1.43),(4,4.51),(27.85,4.51)],
    'middle exit':[(16.54,4.51),(16.54,-1.76)],
    'counter exit':[(23.83,4.51),(23.83,-1.64)],
    'blue aisle':[(29.11,2.046),(35.99,2.046)],
    'blue aisle 2':[(29.45,.41),(35.98,.41)],
    'service':[(29.18,-9.21),(35.70,-9.21)],
}
count=0
errors=[]
for path,points in routes.items():
    for (x,y),(u,v) in zip(points,points[1:]):
        dist=math.hypot(u-x,v-y)
        n=math.ceil(dist/.04)
        for j in range(n+1):
            for s in (-.245,0,.245):
                a=x+(u-x)*j/n+s*(y-v)/dist
                b=y+(v-y)*j/n+s*(u-x)/dist
                hit,p,normal,_,ob,_=scene.ray_cast(deps,Vector((a,b,1.89)),Vector((0,0,-1)),distance=2.09)
                if not hit or p.z>.04 or p.z<-.15:
                    errors.append((path,round(a,3),round(b,3),ob.name if hit else 'gap'))
                count+=1
print('ROUTES',len(routes),'RAYS',count,'ISSUES',len(errors),errors[:7])
assert not errors
print('OK',len(names),'mesh groups, 13 cameras')
