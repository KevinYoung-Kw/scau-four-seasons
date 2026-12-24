# SPDX-License-Identifier: GPL-3.0-only
"""Blender 5.2 background build. Independent survey model, in local metres."""
from pathlib import Path
import argparse
import json
import math
import os
import sys

import bpy
from mathutils import Vector

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import kit
import hall
import annex
import finish
import eaves
import greenery
import canvas
import surfaces


def rgb(code):
    def channel(v):
        v=int(v,16)/255
        return v/12.92 if v<.04045 else ((v+.055)/1.055)**2.4
    return tuple(channel(code[i:i+2]) for i in (1,3,5))+(1.,)


def mat(key):
    if key in materials:
        return materials[key]
    code,rough,metal,noise,glow=kit.palette.get(key,(key,.59,.05,0,0))
    color=rgb(code)
    m=bpy.data.materials.new(key)
    m.diffuse_color=color
    m.use_nodes=True
    n=m.node_tree.nodes
    link=m.node_tree.links.new
    p=n.get('Principled BSDF')
    for socket, v in [('Base Color',color),('Roughness',rough),('Metallic',metal)]:
        p.inputs[socket].default_value=v
    if glow:
        p.inputs['Emission Color'].default_value=color
        p.inputs['Emission Strength'].default_value=glow
    if key.startswith(('篷布/','压边/')):
        surfaces.fabric(m,key)
    elif key.startswith('木梯'):
        surfaces.wood(m,key)
    elif noise:
        coord=n.new("ShaderNodeTexCoord")
        coord.location=(-1020,0)
        grit=n.new('ShaderNodeTexNoise')
        grit.location=(-810,0)
        grit.inputs['Scale'].default_value=1.65 if '水泥' in key or '混凝土' in key else 5
        grit.inputs['Detail'].default_value=6.5
        grit.inputs['Roughness'].default_value=.68
        link(coord.outputs['Object'],grit.inputs['Vector'])
        ramp=n.new("ShaderNodeValToRGB")
        ramp.location=(-552,220)
        for stop,pt,k in zip(ramp.color_ramp.elements,(.3,.7),(1-.59*noise,1+.45*noise)):
            stop.position=pt
            stop.color=tuple(min(1,u*k) for u in color[:3])+(1,)
        link(grit.outputs['Fac'],ramp.inputs['Fac'])
        if key in ('原浆抹平水泥','路面拉毛混凝土','草地','拼缝人造草'):
            # Two-scale aggregate and independent roughness reveal grazing light.
            mix=n.new('ShaderNodeMixRGB')
            mix.blend_type='MULTIPLY'
            mix.location=(-210,340)
            mix.inputs[0].default_value=.41
            fleck=n.new('ShaderNodeValToRGB')
            fleck.location=(-510,-750)
            fleck.color_ramp.elements[0].position=.296
            fleck.color_ramp.elements[0].color=(.26,.235,.205,1)
            fleck.color_ramp.elements[1].position=.65
            fine_grain=n.new('ShaderNodeTexNoise')
            fine_grain.location=(-810,-700)
            fine_grain.inputs['Scale'].default_value=426 if key!='草地' else 61
            fine_grain.inputs['Detail'].default_value=2.2
            link(coord.outputs['Object'],fine_grain.inputs['Vector'])
            link(fine_grain.outputs['Fac'],fleck.inputs['Fac'])
            link(ramp.outputs['Color'],mix.inputs[1])
            link(fleck.outputs['Color'],mix.inputs[2])
            link(mix.outputs[0],p.inputs['Base Color'])
        else:
            link(ramp.outputs['Color'],p.inputs['Base Color'])
        sheen=n.new('ShaderNodeMapRange')
        sheen.location=(-248,-474)
        sheen.inputs['To Min'].default_value=max(.16,rough-noise*.25)
        sheen.inputs['To Max'].default_value=min(.97,rough+noise*.17)
        link(grit.outputs['Fac'],sheen.inputs['Value'])
        link(sheen.outputs[0],p.inputs['Roughness'])
        fine=n.new('ShaderNodeTexNoise')
        fine.location=(-768,-346)
        fine.inputs['Scale'].default_value=164 if '水泥' not in key else 86
        fine.inputs['Detail'].default_value=3
        link(coord.outputs['Object'],fine.inputs['Vector'])
        bump=n.new('ShaderNodeBump')
        bump.location=(-340,-140)
        bump.inputs['Strength'].default_value=.48*noise
        bump.inputs['Distance'].default_value=.005*noise
        link(fine.outputs['Fac'],bump.inputs['Height'])
        link(bump.outputs['Normal'],p.inputs['Normal'])
    materials[key]=m
    return m


def place(zone,ob):
    if zone not in groups:
        col=bpy.data.collections.new(zone)
        scene.collection.children.link(col)
        groups[zone]=col
        null=bpy.data.objects.new(zone,None)
        col.objects.link(null)
        null.empty_display_size=.26
        null.parent=root
        bases[zone]=null
    groups[zone].objects.link(ob)
    ob.parent=bases[zone]


def font():
    paths=[os.environ.get('WUSHAN_LABEL_FONT',''),'C:/Windows/Fonts/simhei.ttf',
           '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
           '/System/Library/Fonts/PingFang.ttc']
    path=next((x for x in paths if Path(x).is_file()),None)
    if not path:
        raise RuntimeError('请用 WUSHAN_LABEL_FONT 指定可用的中文字体')
    return bpy.data.fonts.load(path)


def lettering():
    face=font()
    for zone,name,chars,p,h,color,yaw,w in kit.letters:
        data=bpy.data.curves.new(name,type='FONT')
        data.body=chars
        data.align_x='CENTER'
        data.align_y='CENTER'
        data.font=face
        data.resolution_u=5
        data.extrude=.0007
        data.materials.append(mat(color))
        ob=bpy.data.objects.new(name,data)
        place(zone,ob)
        bpy.context.view_layer.update()
        spans=[(min(a[i] for a in ob.bound_box),max(a[i] for a in ob.bound_box)) for i in range(2)]
        sy=h/(spans[1][1]-spans[1][0])
        sx=w/(spans[0][1]-spans[0][0]) if w else sy
        ob.scale=(sx,sy,1)
        ob.rotation_euler=(math.pi/2,0,yaw)
        ob.location=Vector(p)-ob.rotation_euler.to_matrix()@Vector((sum(spans[0])*sx/2,sum(spans[1])*sy/2,0))
        bpy.context.view_layer.update()
        result=bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        obj=bpy.data.objects.new(name+'字形',result)
        place(zone,obj)
        obj.matrix_local=ob.matrix_local.copy()
        bpy.data.objects.remove(ob,do_unlink=True)
        bpy.data.curves.remove(data)
    bpy.data.fonts.remove(face)


def geometry():
    for (group,name),(vs,fs,mids,mats,soft) in kit.parts.items():
        data=bpy.data.meshes.new(name)
        data.from_pydata(vs,[],fs)
        if data.validate(verbose=True):
            raise ValueError(name)
        for color in mats:
            data.materials.append(mat(color))
        data.polygons.foreach_set("material_index",mids)
        data.polygons.foreach_set("use_smooth",soft)
        if name in canvas.UV:
            surfaces.unwrap(data,name)
        data.update()
        obj=bpy.data.objects.new(name,data)
        place(group,obj)
        # Non-destructive rolled metal lips for the close cameras. Keep the web mesh lean.
        width=next((r for token,r in [
            ('取件机/',.004),('服务台/',.0025),('寄件台/',.002),
            ('夹芯板',.0014),('路缘',.004),('路边/道牙',.005),('门头/封边',.0025),
            ('背板',.0013),('货架/层板',.0012),('货架/长横梁',.0014),
            ('蓝篷/脚管',.001),('门头/白底',.001),('沿街柜/散热',.001),
            ('压板',.001),('天沟',.002),('顺丰/牌座',.002),
            ('京东/红牌',.002),('灭火器',.003),('地坪/分缝',.0009)
        ] if token in name),0)
        if width:
            bevel=obj.modifiers.new("圆角 · 近景",type='BEVEL')
            bevel.width=width
            bevel.segments=3
            bevel.limit_method='ANGLE'
            bevel.harden_normals=True
            bevel.show_viewport=False
    lettering()
    for group,p,power,size in kit.lamps:
        data=bpy.data.lights.new("棚灯",type='POINT')
        data.energy=power
        data.color=(1,.92,.81)
        data.shadow_soft_size=size
        lamp=bpy.data.objects.new("棚灯",data)
        lamp.location=p
        place(group,lamp)


def studio():
    world=bpy.data.worlds.new('岭南午后')
    scene.world=world
    world.use_nodes=True
    n=world.node_tree.nodes
    bg=n.get('Background')
    bg.inputs['Color'].default_value=(.59,.76,1,1)
    bg.inputs['Strength'].default_value=.72
    sun=bpy.data.lights.new('日光',type='SUN')
    sun.energy=3.95
    sun.color=(1,.874,.695)
    sun.angle=math.radians(3)
    o=bpy.data.objects.new('斜日',sun)
    o.location=(-4,-11,14)
    o.rotation_euler=Vector((.45,.92,-1.12)).to_track_quat('-Z','Y').to_euler()
    scene.collection.objects.link(o)
    scene.render.engine='CYCLES'
    scene.cycles.max_bounces=7
    scene.cycles.diffuse_bounces=4
    scene.cycles.use_denoising=True
    scene.cycles.samples=192
    scene.cycles.use_auto_tile=True
    scene.cycles.tile_size=1024
    scene.cycles.denoising_use_gpu=False
    scene.cycles.adaptive_threshold=.022
    scene.render.resolution_x=3840
    scene.render.resolution_y=2160
    scene.render.resolution_percentage=100
    scene.view_settings.view_transform='AgX'
    scene.view_settings.look='AgX - Medium High Contrast'
    scene.render.image_settings.file_format='PNG'
    scene.render.image_settings.color_mode='RGB'
    scene.render.image_settings.color_depth='16'
    shots=[
        ('Front',(-4.72,-8.4,1.74),(7.4,.0,1.56),26,.27),
        ('Aisle',(5.32,4.476,1.608),(16.3,4.46,1.33),20,.86),
        ('Pickup',(17.02,4.36,1.57),(22.8,4.68,1.224),20,.75),
        ('Canopy',(25.134,-4.21,1.79),(31.49,.216,1.36),22,.38),
        ('Shelves',(31.47,2.40,1.567),(36.6,2.3,1.14),19,1.12),
        ('Street',(-.8,-12.2,1.57),(5.02,-2.86,1.67),31,.16),
        ('Entry',(3.92,-3.05,1.62),(3.922,3.79,1.19),22,.5),
        ('Overview',(12.61,-17.38,29.91),(18,-.83,.68),26,.04),
        ('Carriers',(24.115,-9.962,1.469),(31.19,-9.905,1.351),22,.38),
        ('SF',(28.36,-5.646,1.83),(30.868,-6.343,2.061),35,.39),
        ('JD',(28.904,-12.958,1.053),(31.24,-13.562,.496),36,.35),
        ('Cloth',(28.54,-6.265,1.59),(30.88,-7.13,1.32),32,.90),
        ('Hem',(28.51,-.506,.984),(30.94,-1.38,.699),32,.43)]
    for idx,(name,eye,p,f,ev) in enumerate(shots):
        data=bpy.data.cameras.new(name)
        data.lens=f
        data.clip_start=.034
        ob=bpy.data.objects.new(name,data)
        scene.collection.objects.link(ob)
        ob.location=eye
        ob.rotation_euler=(Vector(p)-Vector(eye)).to_track_quat('-Z','Y').to_euler()
        ob["ev"]=ev
        m=scene.timeline_markers.new(name,frame=idx+1)
        m.camera=ob
    scene.frame_end=len(shots)
    scene.frame_set(1)
    scene.camera=bpy.data.objects['Front']
    scene.view_settings.exposure=scene.camera["ev"]
    for scr in bpy.data.screens:
        for a in scr.areas:
            if a.type=='VIEW_3D':
                s=a.spaces.active
                s.clip_start=.028
                s.region_3d.view_perspective='CAMERA'
                s.overlay.show_overlays=False
                s.shading.color_type='MATERIAL'


def export(out,context=False):
    bpy.context.view_layer.update()
    stats={}
    for group,col in groups.items():
        stats[group]=sum(sum(len(p.vertices)-2 for p in ob.data.polygons)
                         for ob in col.objects if ob.type=='MESH')
    print('MESH STATS',stats,flush=True)
    (out/'groups.json').write_text(json.dumps(stats,ensure_ascii=False,indent=2),encoding='utf8')
    # Keep packed canvas textures and leaf colours in the portable copy.
    bpy.ops.object.select_all(action='DESELECT')
    root.select_set(True)
    for group,col in groups.items():
        if group.startswith("06"):
            continue
        for ob in col.objects:
            if ob.type in {'MESH','EMPTY'}:
                ob.select_set(True)
    for m in bpy.data.materials:
        if not m.node_tree or m.name.startswith(('篷布/','压边/')):
            continue
        if m.name.startswith('树皮/近景'):
            nodes=m.node_tree.nodes
            normal=next(n for n in nodes if n.type=='NORMAL_MAP')
            m.node_tree.links.new(normal.outputs[0],nodes.get('Principled BSDF').inputs['Normal'])
            continue
        for link in list(m.node_tree.links):
            if link.to_node.type=='BSDF_PRINCIPLED':
                m.node_tree.links.remove(link)
    bpy.ops.export_scene.gltf(filepath=str(out/'station.glb'),export_format='GLB',
                              export_animations=False,export_cameras=False,export_lights=False,
                              export_texcoords=True,export_vertex_color="ACTIVE",use_selection=True,export_yup=True)
    if context and '06 林带参照' in groups:
        for ob in groups['06 林带参照'].objects:
            ob.select_set(True)
        bpy.ops.export_scene.gltf(filepath=str(out/'context.glb'),export_format='GLB',
                                  export_animations=False,export_cameras=False,export_lights=False,
                                  export_texcoords=True,export_vertex_color="ACTIVE",use_selection=True,export_yup=True)


if __name__=='__main__':
    arg=argparse.ArgumentParser()
    arg.add_argument('--out',type=Path,required=True)
    arg.add_argument('--glb', action='store_true')
    arg.add_argument('--bare', action='store_true')
    arg.add_argument('--context', action='store_true')
    opt=arg.parse_args(sys.argv[sys.argv.index('--')+1:])
    opt.out.mkdir(parents=True,exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene=bpy.context.scene
    scene.unit_settings.system='METRIC'
    root=bpy.data.objects.new("TS Express | 泰山区快递服务中心",None)
    scene.collection.objects.link(root)
    groups,materials,bases={},{},{}
    hall.build()
    annex.build()
    with kit.area("01 校园通主厅"):
        eaves.detail()
    finish.detail(opt.bare)
    if not opt.bare:
        with kit.area("06 林带参照"):
            greenery.build()
    geometry()
    if not opt.bare:
        greenery.plant(bases['06 林带参照'],mat)
    studio()
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.wm.save_as_mainfile(filepath=str(opt.out/'station.blend'),compress=True)
    if opt.glb:
        export(opt.out, opt.context)
