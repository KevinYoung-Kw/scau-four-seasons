# SPDX-License-Identifier: MIT
"""Blender background conversion. Load the generated GLB and keep all images packed."""
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

source, dest, preview = map(lambda p: Path(p).resolve(), sys.argv[sys.argv.index('--') + 1:])
if not source.is_file() or dest.exists() or preview.exists():
    raise ValueError("Use an exported cabinet and fresh output paths")

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(source), import_pack_images=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.render.engine = 'CYCLES'
scene.cycles.samples = 40
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 5
scene.render.resolution_x = 1680
scene.render.resolution_y = 1560
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'PNG'
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
scene.world = bpy.data.worlds.new('Studio · twilight')
scene.world.color = (.15, .185, .265)

# The in-game mesh is dimensioned in metres.
# Controls retain a local actuator axis even in Blender's Z-up coordinates.
parts = list(scene.objects)
cabinet = bpy.data.objects['Ripple.Centre']
assert len([o for o in parts if '.Pad.' in o.name]) == 16
assert len([o for o in parts if o.name.endswith('.Screen')]) == 2
assert all(o.parent and o.parent.name.endswith('.Screen') for o in parts if '.Pad.' in o.name)
assert all(len(o.data.materials) == 2 for o in parts if '.Pad.' in o.name)
assert all(img.packed_file for img in bpy.data.images if img.source == 'FILE')
bpy.context.view_layer.update()
pts = [o.matrix_world @ v.co for o in parts if o.type == 'MESH' for v in o.data.vertices]
bottom = min(v.z for v in pts)
factor = float(cabinet['installationScale'])
assert factor > 0 and abs(bottom) < .002 * factor
width, height, depth = list(cabinet['collision'])
extent = [max(v[i] for v in pts) - min(v[i] for v in pts) for i in range(3)]
assert all(abs(a - b) < .005 * factor for a, b in zip(extent, (width, depth + .51 * factor, height)))
cabinet.location.z -= bottom
print('Verified shell', len(parts), 'nodes', len(pts), 'vertices', 'base', bottom, flush=True)

def collection(title):
    col = bpy.data.collections.new(title)
    scene.collection.children.link(col)
    return col


groups = [collection(label) for label in [
    '01 · 机架与灯箱', '02 · 左机', '03 · 右机', '04 · 摄影棚（仅供预览）']]
studio = groups[-1]
for obj in parts:
    side = 1 if 'L' in obj.name.split('.') else 2 if 'R' in obj.name.split('.') else 0
    for col in list(obj.users_collection):
        col.objects.unlink(obj)
    groups[side].objects.link(obj)
    if obj.type == 'MESH':
        obj.data.name = obj.name
for col in list(bpy.data.collections):
    if col not in groups and not col.objects and not col.children:
        bpy.data.collections.remove(col)


# Replace the viewer-specific unlit extension with image-driven coatings.
# Screens emit. Printed wraps reflect the studio lights and remain editable.
for m in list(bpy.data.materials):
    nodes = m.node_tree.nodes if m.node_tree else []
    tex = next((n.image for n in nodes if n.type == 'TEX_IMAGE' and n.image), None)
    if not tex and m.name != 'Ripple.LED':
        continue
    m.use_nodes = True
    tree = m.node_tree
    tree.nodes.clear()
    output = tree.nodes.new('ShaderNodeOutputMaterial')
    output.location = (380, 30)
    bs = tree.nodes.new('ShaderNodeBsdfPrincipled')
    bs.location = (30, 20)
    tree.links.new(bs.outputs[0], output.inputs['Surface'])
    if tex:
        src = tree.nodes.new('ShaderNodeTexImage')
        src.image = tex
        if not tex.name.startswith('Ripple.'):
            tex.name = 'Ripple.' + m.name
            tex.filepath_raw = '//' + tex.name + '.png'
        src.interpolation = 'Linear'
    else:
        src = tree.nodes.new('ShaderNodeVertexColor')
        src.layer_name = bpy.data.objects['Ripple.LED'].data.color_attributes[0].name
    src.location = (-400, 40)
    for target in ('Base Color', 'Emission Color'):
        tree.links.new(src.outputs['Color'], bs.inputs[target])
    bright = m.name.startswith(('Glass.', 'Ink.Video', 'Ink.Marquee'))
    strength = 1.12 if bright else .43 if m.name.startswith('Print.') else .075
    if m.name == 'Ripple.LED':
        strength = 3.5
    bs.inputs['Emission Strength'].default_value = strength
    bs.inputs['Roughness'].default_value = .26 if bright else .4
    bs.inputs['Specular IOR Level'].default_value = .21 if bright else .34
    bs.inputs['Coat Weight'].default_value = .17
    bs.inputs['Coat Roughness'].default_value = .22


def rig(label, data, position, target=None):
    obj = bpy.data.objects.new(label, data)
    studio.objects.link(obj)
    obj.location = Vector(position) * factor
    if target is not None:
        obj.rotation_euler = (Vector(target) * factor - obj.location).to_track_quat('-Z', 'Y').to_euler()
    return obj


# A seamless studio cove exists only in the fourth collection.
profile = [(-12., 0.), (1.6, 0.)]
profile.extend([(1.6 + 2.3 * math.sin(t * math.pi/48),
                 2.3 * (1 - math.cos(t * math.pi/48))) for t in range(1, 25)])
profile.append((3.9, 15.))
mesh = bpy.data.meshes.new('Preview sweep')
mesh.from_pydata([(x, y, z) for y, z in profile for x in [-16., 16.]], [],
                 [(i, i+1, i+3, i+2) for i in range(0, 2*len(profile)-2, 2)])
for f in mesh.polygons:
    f.use_smooth = True
floor = rig('Preview sweep', mesh, (0, 0, -.0005))
floor.scale = (factor, factor, factor)
paint = bpy.data.materials.new('Studio slate')
paint.use_nodes = True
bs = paint.node_tree.nodes.get('Principled BSDF')
bs.inputs['Base Color'].default_value = (.018, .032, .064, 1)
bs.inputs['Roughness'].default_value = .37
mesh.materials.append(paint)

def area(name, pos, target, color, power, size, height=None):
    light = bpy.data.lights.new(name, 'AREA')
    light.energy = power * factor**2
    light.color = color
    light.shape = 'RECTANGLE' if height else 'DISK'
    light.size = size * factor
    if height:
        light.size_y = height * factor
    rig(name, light, pos, target)


area('Key', (-3.3, -3.4, 4.8), (0, 0, .94), (.95, .99, 1), 365, 3.)
area('Right strip', (3.4, .8, 2.4), (.8, 0, 1.4), (1., .58, .38), 165, 1.1, 3.6)
area('Top softbox', (.3, 1.8, 4.2), (0, 0, 1.6), (.39, .7, 1.), 480, 3.8, 1.8)
area('Peer fill', (3, -2.6, 3.2), (0, -.2, .71), (.67, .91, 1), 135, 2.4)
area('Horizon', (-2.5, 1.2, 1.4), (-2.8, 3.6, 1.), (.04, .58, 1.), 160, 2.1)
for dx, tint in [(-.55, (.07, .89, 1.)), (.55, (1, .28, .08))]:
    area('Toe wash', (dx, -.42, .137), (dx, -.64, 0), tint, 1.65, .79, .052)

cam = rig('机台 · 主机位', bpy.data.cameras.new('Product 76'), (2.64, -6.44, 2.18), (0, -.12, 1.091))
cam.data.lens = 76
scene.camera = cam
for obj in studio.objects:
    obj.hide_set(True)
    obj.hide_select = True
bpy.ops.object.select_all(action='DESELECT')
bpy.context.view_layer.objects.active = cabinet
for screen in bpy.data.screens:
    for area_ in screen.areas:
        if area_.type == 'VIEW_3D':
            space = area_.spaces.active
            space.clip_start = .01
            space.region_3d.view_location = Vector((0, 0, height * .5))
            space.region_3d.view_rotation = cam.rotation_euler.to_quaternion()
            space.region_3d.view_distance = 4.8 * factor
            space.shading.color_type = 'TEXTURE'
            space.overlay.show_extras = False
            space.overlay.show_relationship_lines = False

scene.render.filepath = '//Ripple.png'
bpy.ops.file.pack_all()
bpy.ops.wm.save_as_mainfile(filepath=str(dest), compress=True)
# Reload the packed file before the actual proof render.
bpy.ops.wm.open_mainfile(filepath=str(dest))
assert all(img.packed_file for img in bpy.data.images if img.source == 'FILE')
bpy.context.scene.render.filepath = str(preview)
bpy.ops.render.render(write_still=True)
