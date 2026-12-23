# SPDX-License-Identifier: MIT
"""Blender 5.2 · build a new Zijing bridge without altering the signed R74.3 model."""
import argparse
import json
import os
from pathlib import Path
import sys

import bpy
from mathutils import Matrix, Vector

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import deck
import approach
from mesh import DATUM, position, source


def material(key, rgb, rough, metallic):
    mat = bpy.data.materials.new(key)
    if bpy.app.version < (5,0,0):
        mat.use_nodes = True
    color = tuple(((v/255+.055)/1.055)**2.4 for v in bytes.fromhex(rgb))+(1.,)
    mat.diffuse_color = color
    mat.use_backface_culling = False
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = color
    shader.inputs['Roughness'].default_value = rough
    shader.inputs['Metallic'].default_value = metallic
    return mat


def weather(mat):
    """Real-world pebble and concrete grain for Cycles. Keep glTF base pigments portable."""
    name = mat.name
    road = name in ('Deck.Asphalt','Deck.Cycle','Approach.Asphalt','Hump.Charcoal')
    paint = name.startswith(('Paint.', 'Hump.'))
    if not (road or paint or name.startswith(('Trellis.', 'Pier.', 'Walk.', 'Bed.', 'Balustrade.', 'Deck.'))):
        return
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    shader = nodes.get('Principled BSDF')
    coords = nodes.new('ShaderNodeTexCoord')
    coords.location = (-990,30)
    color = mat.diffuse_color[:]
    for i, scale in enumerate(([2.63, 74] if road else [4.7, 138] if paint else [1.75, 45])):
        tex = nodes.new('ShaderNodeTexNoise')
        tex.location = (-774,310-i*390)
        links.new(coords.outputs['Object'], tex.inputs['Vector'])
        tex.inputs['Scale'].default_value = scale
        tex.inputs['Detail'].default_value = 3.75
        if i == 0:
            pigment = nodes.new('ShaderNodeValToRGB')
            pigment.location = (-456,322)
            levels = (.83,1.035) if road else (.58,1.13) if paint else (.7,1.155)
            for stop, val, factor in zip(pigment.color_ramp.elements,(.26,.73),levels):
                stop.position = val
                stop.color = tuple(min(1,c*factor) for c in color[:3])+(1,)
            links.new(tex.outputs['Fac'], pigment.inputs['Fac'])
            shade = pigment.outputs[0]
            if road:
                # Longitudinal wear, plus a small aggregate grain.
                for j, axes in enumerate(((.09,2.4,0.), (145,145,145))):
                    vec = nodes.new('ShaderNodeVectorMath')
                    vec.operation = 'MULTIPLY'
                    vec.inputs[1].default_value = axes
                    grain = nodes.new('ShaderNodeTexNoise')
                    grain.inputs['Scale'].default_value = 1
                    grain.inputs['Detail'].default_value = 2
                    links.new(coords.outputs['Object'],vec.inputs[0])
                    links.new(vec.outputs[0],grain.inputs['Vector'])
                    ramp = nodes.new('ShaderNodeValToRGB')
                    lower = .72 if not j else .57
                    ramp.color_ramp.elements[0].color = (lower,lower,lower,1.)
                    ramp.color_ramp.elements[0].position = .24
                    ramp.color_ramp.elements[1].position = .78
                    links.new(grain.outputs['Fac'],ramp.inputs[0])
                    mix = nodes.new('ShaderNodeMixRGB')
                    mix.blend_type = 'MULTIPLY'
                    mix.inputs[0].default_value = .83
                    links.new(shade,mix.inputs[1])
                    links.new(ramp.outputs[0],mix.inputs[2])
                    for k,node in enumerate((vec, grain, ramp, mix)):
                        node.location = (-1130+240*k, 800+420*j)
                    shade = mix.outputs[0]
            links.new(shade,shader.inputs['Base Color'])
        else:
            bump = nodes.new('ShaderNodeBump')
            bump.location = (-430,-97)
            bump.inputs['Strength'].default_value = .5 if road else .29
            bump.inputs['Distance'].default_value = .0038 if road else .0013
            links.new(tex.outputs['Fac'],bump.inputs['Height'])
            links.new(bump.outputs['Normal'],shader.inputs['Normal'])


def labels(collection, materials):
    paths = [os.environ.get('WUSHAN_LABEL_FONT'), 'C:/Windows/Fonts/simhei.ttf',
             '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
             '/System/Library/Fonts/PingFang.ttc']
    path = next((Path(f) for f in paths if f and Path(f).is_file()), None)
    if not path:
        raise RuntimeError('Set WUSHAN_LABEL_FONT to a local Chinese font.')
    font = bpy.data.fonts.load(str(path))
    def lettering(text, name, center, w, h, right, up, key):
        curve = bpy.data.curves.new(name, type='FONT')
        curve.font = font
        curve.body = text
        curve.resolution_u = 6
        curve.align_x = 'CENTER'
        curve.align_y = 'CENTER'
        curve.fill_mode = 'BOTH'
        obj = bpy.data.objects.new(name, curve)
        collection.objects.link(obj)
        bpy.context.view_layer.update()
        if min(obj.dimensions.x,obj.dimensions.y) < .001:
            raise ValueError('Missing glyph '+text)
        rx, ry = w/obj.dimensions.x, h/obj.dimensions.y
        u,v = Vector(right).normalized(),Vector(up).normalized()
        matrix = Matrix((u*rx, v*ry, u.cross(v))).transposed().to_4x4()
        matrix.translation = Vector(center)
        mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        mesh.transform(matrix)
        if key=='Paint.Amber':
            # Conform the paint to the sloping approach instead of casting a raised shadow.
            for point in mesh.vertices:
                x, y = point.co[:2]
                point.co.z = position(x,y-source.median(x),.006)[2]
        mesh.materials.append(materials[key])
        label = bpy.data.objects.new(name+'.Mesh',mesh)
        collection.objects.link(label)
        label.visible_shadow = False
        bpy.data.objects.remove(obj,do_unlink=True)
        bpy.data.curves.remove(curve)
    for d, msg, width in [(4.58,'非机动车道',1.267),(7.07,'人行道',.806)]:
        lettering(msg, 'Sign.'+msg, position(555.602,d-.076,3.024),width,.246,
                  (0,1,0),(0,0,1),'Sign.White')
    for d, msg, width in [(1.72,'机动车道',.905),(4.57,'非机动车道',.716)]:
        for i, char in enumerate(msg):
            x = 558.47-i*.881
            t = Vector(position(x-.2,d))-Vector(position(x+.2,d))
            lettering(char,'Paint.'+msg+'.'+str(i),position(x,d,.024),width,.719,
                      (0,1,0),t,'Paint.Amber')
    bpy.data.fonts.remove(font)


def assemble(scene, g):
    root = bpy.data.collections.new('紫荆桥 · 实拍精修')
    scene.collection.children.link(root)
    groups = {}
    mats = {k:material(k,*v) for k,v in g.materials.items()}
    for key, (points,faces) in g.batches.items():
        kind = key.split('.')[0]
        if kind not in groups:
            groups[kind] = bpy.data.collections.new('ZJ.'+kind)
            root.children.link(groups[kind])
        data = bpy.data.meshes.new(key)
        data.from_pydata(points,[],faces)
        if data.validate(verbose=False):
            raise ValueError('invalid geometry '+key)
        data.update()
        data.materials.append(mats[key])
        obj = bpy.data.objects.new(key,data)
        groups[kind].objects.link(obj)
        if kind=='Paint' or key in ('Deck.Joint','Deck.Steel'):
            obj.visible_shadow = False
    labels(groups['Sign'],mats)
    return root


def camera(scene, collection, name, eye, target, lens=28):
    data = bpy.data.cameras.new(name)
    data.lens = lens
    data.clip_start, data.clip_end = .05, 1600
    obj = bpy.data.objects.new(name,data)
    collection.objects.link(obj)
    obj.location = eye
    obj.rotation_euler = (Vector(target)-Vector(eye)).to_track_quat('-Z','Y').to_euler()
    return obj


def studio(scene):
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 96
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = .015
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    scene.render.resolution_percentage = 100
    scene.render.resolution_x, scene.render.resolution_y = 3840,2160
    scene.render.image_settings.file_format = 'PNG'
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.world = bpy.data.worlds.new('Overcast')
    if bpy.app.version < (5,0,0):
        scene.world.use_nodes = True
    sky = scene.world.node_tree.nodes['Background']
    sky.inputs['Color'].default_value = (.76,.825,.92,1)
    sky.inputs['Strength'].default_value = .87
    col = bpy.data.collections.new('摄影 · 不导出')
    scene.collection.children.link(col)
    key = bpy.data.lights.new('Afternoon', 'SUN')
    key.energy = 2.27
    key.angle = .18
    key.color = (1.,.928,.821)
    sun = bpy.data.objects.new('Sun',key)
    col.objects.link(sun)
    sun.rotation_euler = (.47,.55,-.28)
    cameras = [
        camera(scene,col,'East',(570, source.median(570)+1.28, 11.12),position(543,1.05,1.42),24),
        camera(scene,col,'Crown',position(427,1.75,1.58),position(395,1.67,1.45),28),
        camera(scene,col,'Arbour',position(344,4.55,1.56),position(328,4.74,1.42),24),
        camera(scene,col,'Hump',approach.point(290.4,1.72,2.18),approach.point(280,1.52,.28),20),
        camera(scene,col,'Profile',approach.point(283.91,-3.04,.36),approach.point(282,-.72,.06),36),
        camera(scene,col,'Overview',(573,-666,129),(433,-482,12),28)]
    scene.camera = cameras[1]
    return cameras


def main():
    if not bpy.app.background:
        raise RuntimeError('Run in a new background process.')
    parser = argparse.ArgumentParser()
    parser.add_argument('--out',type=Path,required=True)
    parser.add_argument('--preview',action='store_true')
    parser.add_argument('--glb',action='store_true')
    args = parser.parse_args(sys.argv[sys.argv.index('--')+1:])
    out = args.out.resolve()
    out.mkdir(parents=True,exist_ok=True)
    if any(out.glob('ZijingBridge*')):
        raise FileExistsError('Choose a fresh output directory.')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.name = '紫荆桥 · 实拍精修'
    scene.unit_settings.system = 'METRIC'
    scene['attribution'] = 'SCAU Four Seasons · R74.3 · © OpenStreetMap contributors · ODbL 1.0 · https://www.openstreetmap.org/copyright'
    scene['source'] = source.WEBGL_SHA256
    scene['datum'] = DATUM
    scene['ways'] = '188244779 / 853584765'
    g = deck.build()
    assembly = assemble(scene,g)
    if args.glb:
        bpy.ops.export_scene.gltf(filepath=str(out/'ZijingBridge.glb'),export_format='GLB',
                                  export_extras=True,export_yup=True,export_cameras=False,
                                  export_copyright=scene['attribution'])
    for mat in bpy.data.materials:
        weather(mat)
    cameras = studio(scene)
    triangles = sum(len(o.data.loop_triangles) for o in assembly.all_objects)
    report = {'source':source.WEBGL_SHA256, 'axis':'X east / Y north / Z up',
              'datum':DATUM, 'piers':sum(len(v) for v in source.PIERS.values()),
              'triangles':triangles, 'meshes':len(assembly.all_objects), 'materials':len(g.materials)}
    (out/'ZijingBridge.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
    bpy.ops.wm.save_as_mainfile(filepath=str(out/'ZijingBridge.blend'),compress=True)
    if args.preview:
        for cam in cameras:
            scene.camera = cam
            scene.render.filepath = str(out/('ZijingBridge-'+cam.name+'.png'))
            bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    main()
