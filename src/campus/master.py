# SPDX-License-Identifier: GPL-3.0-only
"""Full campus assembly. Run in Blender. The supplied studies file is a whitelist of work from the four photo studies."""
import bpy as b,sys,os,time,json,pickle,math,numpy as np
from mathutils import Vector
from pathlib import Path
root=Path(__file__).resolve().parent;os.chdir(root)
sys.path[:0]=[str(root),str(root/'arena'),str(root/'landmarks')]
import route,green,gym,fields,landmarks,bridge
D=b.data
def log(*a):print(time.ctime(),*a,flush=True)
b.ops.wm.read_factory_settings(use_empty=True);b.context.preferences.filepaths.save_version=0
s=b.context.scene;seas='春夏秋冬'
sc=[s]+[D.scenes.new(i+' · 五山') for i in seas[1:]];s.name='春 · 五山'
def group(name,owner=None):
 g=D.collections.new(name)
 if owner:owner.children.link(g)
 return g
common=group('五山 · 全域共用');native=group('四景 · 自建近景',common)
annual=[group(n+' · 物候与光照') for n in seas]
for j,a in enumerate(sc):
 a.collection.children.link(common);a.collection.children.link(annual[j])
def attach(parent,c):
 if c.name not in parent.children:parent.children.link(c)
log('Load isolated studies')
with D.libraries.load(str(root/'prep/material14.blend'),link=False) as (src,dst):
 dst.collections=[n for n in src.collections if n.startswith(('02　','03　','04　','05　','07　','08　','10　','15　','18　','行政楼 · 南向','茶山 · 额板','茶山 · 门内','单车与电动','休憩与信息','花序标本','夏 · 莲塘','稻香花落','异木棉落花','校巴 ·','落杉 · 水面','时令 · 春 |','时令 · 秋 |','时令 · 冬 |','时令 · 夏 |','鄱阳路 ·','00　摄影机','摄影机 | 运动镜头','06　','09　','11　','13　','14　','16　','17　','19　','两湖 ·','水下介质','湿土 ·','洪泽湖 · 惠泽亭','排水与','路障 ·'))]
 dst.objects=[n for n in src.objects if n.startswith(('湖上风 · ningyin','天河 · 空气','湖盆散射域')) or n in ('mud','bed')]
 dst.worlds=src.worlds[:];dst.materials=[n for n in src.materials if n.startswith(('沥青 · 骨料','步道 · 混凝土','草海 · 枯荣','沉积物 ·','驳岸 ·'))]
for c in dst.collections:
 if c.name.startswith('时令 · '):attach(annual[seas.index(c.name[5])],c)
 elif c.name.startswith(('花序标本','稻香花落')):attach(annual[0],c)
 elif c.name.startswith('夏 · 莲塘'):attach(annual[1],c)
 elif c.name.startswith('异木棉落花'):attach(annual[2],c)
 elif c.name.startswith('落杉 · 水面'):attach(annual[3],c)
 elif not any(c.name in g.children for g in dst.collections):attach(native,c)
 if c.name.startswith('05　'):
  for ob in c.objects:
   if not ob.parent:ob.location+=Vector((-559.4+416.2,325.4-234.5,0))
for ob in dst.objects:
 if ob.name.startswith('湖上风'):
  for j in ([1] if '夏荷' in ob.name else [0,2,3]):annual[j].objects.link(ob)
 elif ob.name in ('mud','bed'):native.objects.link(ob)
 elif ob.name.startswith('湖盆散射'):annual[3].objects.link(ob)
 elif ob.name.startswith('天河 · 空气'):
  name=ob.data.materials[0].name;j=next((i for i,st in enumerate(seas) if st in name),0);annual[j].objects.link(ob)
for c in dst.collections:
 if c.name.startswith('14　'):
  for ob in list(c.objects):
   if ob.name.startswith('水面 ·'):c.objects.unlink(ob)
 if c.name.startswith(('06　','16　','09　','湿土')):
  for ob in list(c.objects):
   x,y=ob.location.xy
   close=((-599<x<-234 and 177<y<520) or (-863<x<-564 and -318<y<-122) or (-193<x<-85 and -567<y<-472) or (-581<x<-390 and -294<y<-222))
   if not close or (-598<x<-543 and 318<y<341):c.objects.unlink(ob)
log('Isolated', len(D.objects),[g.name for g in dst.worlds])
palette=dict(distant='4b6055',bluewall='7290a2',carred='832821',auto='364954',ctx1='aba395',ctx2='aba391',ctx3='a7a095',joint='473d37',river='3f6d61',slate='777c7c',wood='813d29',jade='245243',pale='d8ceba',granite='958f82',brick='953d2d',shade='273638',frame='b5bbb4',glassA='33525a',glassB='465d64',glassC='708886',white='f3f1e8',alum='a9afad',brick2='b05941',cream='d8bc99',ochre='c88e65',terra='a35238',lightstone='c2ad94',plaster='d1ccbf',tar='716c66',tin='827e78',ash='958e81',dust='a39384',ledge='b6ac9d',curtain='85807a',grille='485454',linen='c6cbc7',navy='2a4555',cotton='a4b0a7',clay='8d3a29',outerground='57694a',lawn='7e964e',woods='3d542f',mud='564835',lake='255451',silt='355442',deep='193938',bank='847b61',walk='aa947a',pavers='aeaa99',concrete='b5ad99',asphalt='555755',stripe='e2dfa9',steel='565e5f',crop0='6e8c32',crop1='a6ae4e',crop2='99934a',crop3='60772e',crop4='897242',crop5='435f4f')
materials={}
def mat(n):
 if n in materials:return materials[n]
 ref={'asphalt':'沥青 · 骨料','walk':'步道 · 混凝土','lawn':'草海 · 枯荣','mud':'驳岸 · 腐殖土'}
 found=next((m for m in dst.materials if n in ref and m.name.startswith(ref[n])),None)
 if found:m=found.copy()
 else:m=D.materials.new('五山 / '+n)
 m.name='五山 / '+n;materials[n]=m;m.use_nodes=True;t=m.node_tree;bs=t.nodes.get('Principled BSDF');c=green.e(palette[n]);m.diffuse_color=c
 if found:return m
 bs.inputs['Base Color'].default_value=c;bs.inputs['Roughness'].default_value=.71
 if n.startswith('glass') or n in ('alum','frame','steel','shade','lake'):
  bs.inputs['Roughness'].default_value=.18 if n!='lake' else .085;bs.inputs['Metallic'].default_value=.37 if n!='lake' else .08;bs.inputs['Coat Weight'].default_value=.27
 if n=='lake':
  bs.inputs['IOR'].default_value=1.333;bs.inputs['Transmission Weight'].default_value=.13
 if n in ('asphalt','concrete','pavers','slate','lake','lawn','outerground','woods','bank','brick','brick2','ochre','pale','terra','dust','tar','tin','ash','plaster','cream') or n.startswith('crop'):
  def node(ty,x,y):
   a=t.nodes.new('ShaderNode'+ty);a.location=(x,y);return a
  link=t.links.new;geo=node('NewGeometry',-1050,125);noise=node('TexNoise',-816,140);link(geo.outputs['Position'],noise.inputs[0]);noise.inputs['Detail'].default_value=5.3
  noise.inputs['Scale'].default_value=.046 if n in ('lawn','woods','outerground') else 3.75 if n=='lake' else .61
  ramp=node('ValToRGB',-522,290);link(noise.outputs[0],ramp.inputs[0])
  for k,q in enumerate((.47,1.36)):
   elem=ramp.color_ramp.elements[k];elem.position=.19+.61*k;elem.color=tuple(v*q for v in c[:3])+(1,)
  link(ramp.outputs[0],bs.inputs['Base Color'])
  if n=='lake':
   noise.noise_dimensions='4D'
   for frame,val in ((1,.11),(2929,6.73)):
    w=noise.inputs['W'];w.default_value=val;w.keyframe_insert('default_value',frame=frame)
  bump=node('Bump',-286,-140);bump.inputs['Distance'].default_value=.014 if n=='lake' else .038;bump.inputs['Strength'].default_value=.45
  link(noise.outputs[0],bump.inputs['Height']);link(bump.outputs[0],bs.inputs['Normal'])
 return m
sections={'':common}
def layer(path):
 if path not in sections:
  a,_,n=path.rpartition(' / ');sections[path]=group(n+' · '+a.split(' / ')[-1] if a else n,layer(a))
 return sections[path]
def emit(batch):
 with open('build/'+batch+'.bin','rb') as fp:
  while True:
   try:g,n,p,v,tri,ids,keys,info=pickle.load(fp)
   except EOFError:break
   if g=='地形与水系' and n.startswith(('宁荫湖','洪泽湖')) and '水岸' not in n:continue
   m=D.meshes.new(n);m.vertices.add(len(v));m.vertices.foreach_set('co',np.ascontiguousarray(v.ravel()))
   m.loops.add(tri.size);m.loops.foreach_set('vertex_index',np.ascontiguousarray(tri.ravel()))
   m.polygons.add(len(tri));m.polygons.foreach_set('loop_start',np.arange(0,tri.size,3,dtype='i4'))
   for k in keys:m.materials.append(mat(k))
   m.polygons.foreach_set('material_index',ids)
   if info.get('smooth'):m.polygons.foreach_set('use_smooth',np.ones(len(tri),dtype=bool))
   m.update(calc_edges=True)
   ob=D.objects.new(n,m);layer(g).objects.link(ob);ob.location=p
   for k,u in info.items():ob[k]=u
 log(batch,len(D.objects))
emit('terrain');emit('structures')
log('Sports halls');gym.build(layer('体育中心'))
fields.build(layer('运动场与泳池'));landmarks.build(layer('历史地标'))
bridge.install(layer('桥隧与快速路'))
if Path('entrance.py').exists():
 import entrance
 entrance.build(layer('校门与设施'))
if Path('clocktower.py').exists():
 import clocktower
 clocktower.build(layer('教四钟楼与阶梯教室'))
if Path('aging.py').exists() and __import__('os').getenv('WEATHER','1')=='1':
 import aging
 aging.apply(native)
for module in ['plumage','lily','finesse']:
 if Path(module+'.py').exists():__import__(module).apply(native)
for module,title in [('residence','五山老宿舍'),('libdetail','图书馆近景'),('dining','竹园与稻香园'),('arena_detail','三馆近景')]:
 if Path(module+'.py').exists():__import__(module).build(layer(title))
log('Trees')
import verdure
verdure.plant(root,layer,annual,green)
if Path('finish.py').exists():
 import finish
 finish.build(layer,annual)
log('Cameras')
cams,fly=route.build(layer('五山镜位'))
for j,a in enumerate(sc):
 a['五山_天况']='原光';a['五山_雨后湿度']=0.;a.id_properties_ui('五山_雨后湿度').update(min=0.,max=1.,soft_min=0.,soft_max=1.)
 a.camera=cams[0];a.world=next(x for x in dst.worlds if seas[j]+' ·' in x.name)
 a.render.engine='CYCLES';a.cycles.device='GPU';a.render.resolution_x=3840;a.render.resolution_y=2160;a.render.resolution_percentage=100
 a.render.image_settings.file_format='PNG';a.render.image_settings.color_mode='RGB';a.render.fps=24;a.frame_start=1;a.frame_end=2929
 a.render.filepath='//输出/'+seas[j]+'/';a.cycles.samples=48;a.cycles.use_denoising=True;a.cycles.max_bounces=5;a.cycles.transparent_max_bounces=7;a.cycles.diffuse_bounces=2
 a.cycles.use_adaptive_sampling=True;a.cycles.adaptive_threshold=.032;a.cycles.sample_clamp_indirect=6
 a.unit_settings.system='METRIC';a.view_settings.view_transform='AgX';a.view_settings.look='AgX - Medium High Contrast';a.view_settings.exposure=[1.05,1.26,1.09,1.06][j]
 if j==3:
  sun=D.lights.new('低角度日光','SUN');sun.energy=2.88;sun['五山_光强']=float(sun.energy);sun.angle=.038;sun.color=(1,.748,.515);o=D.objects.new(sun.name,sun);annual[j].objects.link(o);o.rotation_euler=Vector((-.614,.629,-.477)).to_track_quat('-Z','Y').to_euler()
 a['坐标']='WGS84 (113.353,23.160) · 1 单位=1米 · X东 Y北';a['资料']='© OpenStreetMap contributors ODbL, Shi et al. East Asian Buildings CC BY 4.0 / Overture, Copernicus GLO-30. 见源资料。'
 a['范围']='全校园外景模型，楼层、植被、高差含推定，具体几何精度分级见台账。'
 a.frame_set(1)
for area in b.context.screen.areas:
 if area.type=='VIEW_3D':
  v=area.spaces.active;v.clip_end=25000;v.clip_start=.2;v.overlay.show_overlays=False;v.region_3d.view_perspective='CAMERA';v.region_3d.view_location=(0,96,0);v.region_3d.view_distance=2440
  v.shading.color_type='MATERIAL';v.shading.light='STUDIO';v.shading.show_cavity=True;v.shading.cavity_type='WORLD'
D.texts.new('先读我 · 五山.txt').write('游历五山 · 华南农业大学\n\n切换场景选择春夏秋冬。共用建筑、地形和道路，分季树冠、花木、湖面细节和天空。\nW01 全境，W02 正射，W03 综合体育馆。W00 为 122 秒连续运镜。选择相机再按 Ctrl+数字键盘 0。\n普通楼可选取，属性内记录来源与楼层推定。相机清单如下。\n\n'+'\n'.join(o.name for o in cams)+'\n\n'+s['资料']+'\n\nC11 至 C44 为四季试景，首位季节，次位景别。文本编辑器选择 wushan_panel.py，运行后按 N 展开五山。')
for fn in ['wushan_panel.py','route.py']:
 if Path(fn).exists():D.texts.load(str(root/fn),internal=True).use_module=False
log('Pack',len(D.objects),len(D.meshes))
b.ops.file.pack_all()
b.ops.wm.save_as_mainfile(filepath=str(root/'build'/os.getenv('BLEND','wushan.blend')),compress=True)
log('Ready')
