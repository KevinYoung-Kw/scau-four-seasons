# SPDX-License-Identifier: GPL-3.0-only
"""Render saved cameras with Cycles, optionally with OptiX."""
import argparse
from pathlib import Path
import sys

import bpy

ap=argparse.ArgumentParser()
ap.add_argument('--out',type=Path,required=True)
ap.add_argument('--gpu',action='store_true')
ap.add_argument('--samples',type=int,default=128)
ap.add_argument('--width',type=int,default=3840)
ap.add_argument('views',nargs='*')
opt=ap.parse_args(sys.argv[sys.argv.index('--')+1:])
scene=bpy.context.scene
scene.cycles.device='CPU'
if opt.gpu:
    prefs=bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type='OPTIX'
    prefs.refresh_devices()
    for device in prefs.devices:
        device.use=device.type=='OPTIX'
        if device.use:
            print('OPTIX',device.name,flush=True)
            scene.cycles.device='GPU'
if opt.gpu and scene.cycles.device!='GPU':
    raise RuntimeError('未检测到可用的 OptiX 设备')
scene.cycles.samples=opt.samples
scene.cycles.use_auto_tile=True
scene.cycles.tile_size=1024 if opt.width>4096 else 1536
scene.cycles.denoiser='OPENIMAGEDENOISE'
scene.cycles.denoising_input_passes='RGB_ALBEDO_NORMAL'
scene.cycles.denoising_prefilter='ACCURATE'
scene.cycles.denoising_quality='HIGH'
scene.cycles.denoising_use_gpu=False
scene.cycles.adaptive_min_samples=12 if opt.samples>=100 else 0
scene.render.image_settings.compression=16
print('OUTPUT',opt.width,round(opt.width*9/16),'tile',scene.cycles.tile_size,'max spp',opt.samples,flush=True)
scene.cycles.adaptive_threshold=.02 if opt.samples>=100 else .06
scene.cycles.max_bounces=7 if opt.samples>=100 else 4
scene.cycles.use_denoising=True
scene.render.resolution_x=opt.width
scene.render.resolution_y=round(opt.width*9/16)
scene.render.image_settings.color_depth='16' if opt.width>2000 else '8'
opt.out.mkdir(parents=True,exist_ok=True)
for name in opt.views or [m.name for m in scene.timeline_markers]:
    camera=bpy.data.objects[name]
    scene.frame_set(next(m.frame for m in scene.timeline_markers if m.camera==camera))
    scene.camera=camera
    scene.view_settings.exposure=camera['ev']
    scene.render.filepath=str(opt.out/(name+'.png'))
    bpy.ops.render.render(write_still=True)
