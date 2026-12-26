# SPDX-License-Identifier: GPL-3.0-only
"""泰山 · 紫荆桥东引道（zijing_east）双光影 RTX 3080 Cycles OPTIX/CUDA 渲染与对比拼图脚本。

严禁使用 Workbench 灰模，默认强制启用 GPU OPTIX/CUDA 与降噪：
  - `overcast`: 无缝阴天漫反射柔和穹顶（消除底本天空水平蓝白接缝伪影），按 `C.VIDEO_POSES_46`
    渲染 `t_XXX.jpg`，可选拼接 `pairs_new/`、`triplets/` 与 H.264 MP4。
  - `daylight`: 晴朗华南午后 Nishita 物理天空，渲染 `C.CAMERAS` 全部 8 个展示机位。

示例：
  blender --factory-startup -b scene.blend --python-exit-code 1 -P render.py -- \
    --mode overcast --out review/zijing_east/round1/overcast \
    --frames 0,5,10,15,20,25,30,35,40,45 --res 960x540 --samples 32 \
    --real-dir review/corridor_baseline/frames_real --old-dir review/corridor_baseline/frames_render
"""
from __future__ import annotations

import argparse
import importlib
import math
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

_HERE = Path(__file__).resolve().parent


def _load_config():
    if __package__:
        from . import config as C
        return C
    pkg_parent = str(_HERE.parent)
    if pkg_parent not in sys.path:
        sys.path.insert(0, pkg_parent)
    return importlib.import_module(f"{_HERE.name}.config")


def _parse_frames(frames_arg: str | None, all_frames: bool, poses_by_t: dict[int, dict]) -> list[int]:
    if all_frames:
        return sorted(poses_by_t.keys())
    if not frames_arg:
        return [0, 5, 10, 15, 20, 25, 30, 35, 40, 45]
    out: list[int] = []
    for part in frames_arg.split(","):
        p = part.strip()
        if not p:
            continue
        if "-" in p:
            a_s, b_s = p.split("-", 1)
            for v in range(int(a_s), int(b_s) + 1):
                if v in poses_by_t:
                    out.append(v)
        else:
            v = int(p)
            if v in poses_by_t:
                out.append(v)
    return sorted(set(out))


def _load_cjk_font(size: int):
    from PIL import ImageFont

    candidates = (
        r"C:\Windows\Fonts\msyhbd.ttc",
        r"C:\Windows\Fonts\msyh.ttc",
        r"C:\Windows\Fonts\simhei.ttf",
        r"C:\Windows\Fonts\NotoSansSC-VF.ttf",
        "/System/Library/Fonts/PingFang.ttc",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    )
    for fp in candidates:
        if os.path.isfile(fp):
            try:
                return ImageFont.truetype(fp, size=size)
            except Exception:
                continue
    return ImageFont.load_default()


def _compose_with_pil(
    out_dir: Path,
    frame_ts: list[int],
    labels_by_t: dict[int, tuple[str, float, float]],
    real_dir: Path | None,
    old_dir: Path | None,
    make_video: bool,
) -> None:
    from PIL import Image, ImageDraw

    if real_dir is None:
        return

    pairs_dir = out_dir / "pairs_new"
    pairs_dir.mkdir(parents=True, exist_ok=True)
    tri_dir = out_dir / "triplets"
    use_old = old_dir is not None and old_dir.is_dir()
    if use_old:
        tri_dir.mkdir(parents=True, exist_ok=True)

    bar_h = 36
    font = _load_cjk_font(18)

    for t_sec in frame_ts:
        new_p = out_dir / f"t_{t_sec:03d}.jpg"
        real_p = real_dir / f"t_{t_sec:03d}.jpg"
        if not new_p.is_file() or not real_p.is_file():
            print(f"[compose] Skip t={t_sec:03d}: missing {new_p.name} or real", flush=True)
            continue

        new_im = Image.open(new_p).convert("RGB")
        w, h = new_im.size
        real_im = Image.open(real_p).convert("RGB").resize((w, h), Image.Resampling.LANCZOS)
        lbl, x_val, y_val = labels_by_t.get(t_sec, ("", 0.0, 0.0))

        # 1. 双拼：左实拍 + 右新版 3D（顶部黑底独立标注条，不遮挡画面天际线）
        pair_im = Image.new("RGB", (w * 2, h + bar_h), (12, 14, 18))
        pair_im.paste(real_im, (0, bar_h))
        pair_im.paste(new_im, (w, bar_h))
        draw = ImageDraw.Draw(pair_im)
        draw.rectangle([0, 0, w * 2, bar_h], fill=(16, 18, 22))
        draw.line([(w, 0), (w, h + bar_h)], fill=(235, 238, 244), width=2)
        draw.text((14, 7), f"实拍视频 t={t_sec:02d}s | {lbl}", font=font, fill=(255, 255, 255))
        draw.text((w + 14, 7), f"新版 zijing_east (Cycles 阴天) t={t_sec:02d}s | X={x_val:.1f} Y={y_val:.1f}", font=font, fill=(140, 235, 175))
        pair_im.save(pairs_dir / f"pair_{t_sec:03d}.jpg", format="JPEG", quality=92)

        # 2. 三拼：左实拍 | 中原版 R74.4 | 右新版 zijing_east
        if use_old and old_dir is not None:
            old_p = old_dir / f"t_{t_sec:03d}.jpg"
            if old_p.is_file():
                old_im = Image.open(old_p).convert("RGB").resize((w, h), Image.Resampling.LANCZOS)
                tri_im = Image.new("RGB", (w * 3, h + bar_h), (12, 14, 18))
                tri_im.paste(real_im, (0, bar_h))
                tri_im.paste(old_im, (w, bar_h))
                tri_im.paste(new_im, (w * 2, bar_h))
                td = ImageDraw.Draw(tri_im)
                td.rectangle([0, 0, w * 3, bar_h], fill=(16, 18, 22))
                td.line([(w, 0), (w, h + bar_h)], fill=(235, 238, 244), width=2)
                td.line([(w * 2, 0), (w * 2, h + bar_h)], fill=(235, 238, 244), width=2)
                td.text((14, 7), f"实拍视频 t={t_sec:02d}s | {lbl}", font=font, fill=(255, 255, 255))
                td.text((w + 14, 7), f"原版 R74.4 3D 基线 t={t_sec:02d}s", font=font, fill=(255, 212, 130))
                td.text((w * 2 + 14, 7), f"新版 zijing_east + 邻域 (Cycles 阴天) t={t_sec:02d}s", font=font, fill=(140, 235, 175))
                tri_im.save(tri_dir / f"tri_{t_sec:03d}.jpg", format="JPEG", quality=92)

    print(f"[compose] Wrote pairs_new ({len(frame_ts)})" + (" and triplets" if use_old else ""), flush=True)

    if make_video:
        ffmpeg = shutil.which("ffmpeg")
        if ffmpeg is None:
            print("[video] ffmpeg not found, skipping MP4", flush=True)
            return
        src_dir = tri_dir if use_old and any(tri_dir.glob("tri_*.jpg")) else pairs_dir
        prefix = "tri_" if src_dir == tri_dir else "pair_"
        imgs = [src_dir / f"{prefix}{t:03d}.jpg" for t in frame_ts if (src_dir / f"{prefix}{t:03d}.jpg").is_file()]
        if not imgs:
            return
        mp4_path = out_dir / ("compare_triplets.mp4" if prefix == "tri_" else "compare_pairs.mp4")
        fd, concat_path = tempfile.mkstemp(prefix="ze_concat_", suffix=".txt")
        try:
            with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as fh:
                for p in imgs:
                    fh.write(f"file '{str(p.resolve()).replace(chr(92), '/')}'\n")
                    fh.write("duration 1.0\n")
                fh.write(f"file '{str(imgs[-1].resolve()).replace(chr(92), '/')}'\n")
            cmd = [
                ffmpeg, "-y", "-f", "concat", "-safe", "0", "-i", concat_path,
                "-vf", "fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p",
                "-t", f"{len(imgs):.3f}",
                "-c:v", "libx264", "-crf", "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
                str(mp4_path),
            ]
            res = subprocess.run(cmd, capture_output=True, text=True, check=False)
            if res.returncode != 0:
                raise RuntimeError(f"ffmpeg failed ({res.returncode}): {res.stderr[-1500:]}")
            print(f"[video] Saved {mp4_path}", flush=True)
        finally:
            if os.path.exists(concat_path):
                os.remove(concat_path)


def _run_compose(
    out_dir: Path,
    frame_ts: list[int],
    C,
    real_dir: Path | None,
    old_dir: Path | None,
    make_video: bool,
) -> None:
    if real_dir is None:
        return
    labels_by_t = {
        int(p["t"]): (str(p.get("label", "")), float(p["loc"][0]), float(p["loc"][1]))
        for p in C.VIDEO_POSES_46
    }
    try:
        import PIL  # noqa: F401
        _compose_with_pil(out_dir, frame_ts, labels_by_t, real_dir, old_dir, make_video)
    except ImportError:
        py_exe = shutil.which("python") or shutil.which("python3")
        if py_exe is None:
            print("[compose] PIL unavailable in Blender and no system python found", flush=True)
            return
        cmd = [
            py_exe,
            str(Path(__file__).resolve()),
            "--compose-only",
            "--out", str(out_dir.resolve()),
            "--frames", ",".join(str(t) for t in frame_ts),
            "--real-dir", str(real_dir.resolve()),
        ]
        if old_dir is not None:
            cmd.extend(["--old-dir", str(old_dir.resolve())])
        if make_video:
            cmd.append("--make-video")
        res = subprocess.run(cmd, check=False)
        if res.returncode != 0:
            raise RuntimeError(f"Compose subprocess failed with exit code {res.returncode}")


def _enable_gpu_cycles(scene) -> str:
    import bpy

    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for backend in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = backend
            prefs.refresh_devices()
            matched = [d for d in prefs.devices if d.type == backend]
            if matched:
                for d in prefs.devices:
                    d.use = (d.type == backend)
                scene.cycles.device = "GPU"
                scene.cycles.use_denoising = True
                try:
                    scene.cycles.denoiser = "OPTIX" if backend == "OPTIX" else "OPENIMAGEDENOISE"
                except Exception:
                    scene.cycles.denoiser = "OPENIMAGEDENOISE"
                print(f"[gpu] Using Cycles {backend}: {[d.name for d in matched]}", flush=True)
                return backend
        except Exception as exc:
            print(f"[gpu] Backend {backend} unavailable: {exc}", flush=True)
    raise RuntimeError("未检测到可用 RTX OPTIX/CUDA GPU 设备（严禁静默退化到 CPU/Workbench）")


def _make_overcast_world():
    """创建干净无缝阴天柔和漫反射穹顶，彻底消除底本地平线蓝白硬色带接缝。"""
    import bpy

    world = bpy.data.worlds.new("ZE_Tmp_OvercastWorld")
    if world.node_tree is None:
        world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = 2.35

    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Generated"], sep.inputs["Vector"])

    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.interpolation_type = "SMOOTHERSTEP"
    mr.clamp = True
    mr.inputs[1].default_value = -0.25
    mr.inputs[2].default_value = 0.92
    mr.inputs[3].default_value = 0.0
    mr.inputs[4].default_value = 1.0
    nt.links.new(sep.outputs["Z"], mr.inputs[0])

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    cr = ramp.color_ramp
    cr.interpolation = "B_SPLINE"
    cr.elements[0].position = 0.0
    cr.elements[0].color = (0.58, 0.59, 0.61, 1.0)
    cr.elements[1].position = 1.0
    cr.elements[1].color = (0.91, 0.92, 0.94, 1.0)
    e1 = cr.elements.new(0.24)
    e1.color = (0.85, 0.86, 0.88, 1.0)
    e2 = cr.elements.new(0.55)
    e2.color = (0.89, 0.90, 0.92, 1.0)
    nt.links.new(mr.outputs["Result"], ramp.inputs["Fac"])

    # 极轻微柔和层云起伏，仅作用于地平线上方
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 2.6
    noise.inputs["Detail"].default_value = 3.0
    noise.inputs["Roughness"].default_value = 0.55
    nt.links.new(tc.outputs["Generated"], noise.inputs["Vector"])

    cloud_mask = nt.nodes.new("ShaderNodeMapRange")
    cloud_mask.interpolation_type = "SMOOTHERSTEP"
    cloud_mask.clamp = True
    cloud_mask.inputs[1].default_value = 0.03
    cloud_mask.inputs[2].default_value = 0.35
    cloud_mask.inputs[3].default_value = 0.0
    cloud_mask.inputs[4].default_value = 0.10
    nt.links.new(sep.outputs["Z"], cloud_mask.inputs[0])

    cloud_ramp = nt.nodes.new("ShaderNodeValToRGB")
    cloud_ramp.color_ramp.elements[0].position = 0.30
    cloud_ramp.color_ramp.elements[0].color = (0.76, 0.78, 0.80, 1.0)
    cloud_ramp.color_ramp.elements[1].position = 0.75
    cloud_ramp.color_ramp.elements[1].color = (0.94, 0.95, 0.96, 1.0)
    nt.links.new(noise.outputs["Fac"], cloud_ramp.inputs["Fac"])

    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MIX"
    nt.links.new(cloud_mask.outputs["Result"], mix.inputs["Factor"])
    nt.links.new(ramp.outputs["Color"], mix.inputs["A"])
    nt.links.new(cloud_ramp.outputs["Color"], mix.inputs["B"])

    nt.links.new(mix.outputs["Result"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])
    return world


def _make_daylight_world():
    """创建华南晴朗午后物理 Nishita 天空（顺侧光拉出毛石/红砖/树冠立体阴影）。"""
    import bpy

    world = bpy.data.worlds.new("ZE_Tmp_DaylightWorld")
    if world.node_tree is None:
        world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = 0.35

    sky = nt.nodes.new("ShaderNodeTexSky")
    items = {e.identifier for e in sky.bl_rna.properties["sky_type"].enum_items}
    sky.sky_type = "NISHITA" if "NISHITA" in items else "MULTIPLE_SCATTERING"
    sky.sun_disc = True
    # 太阳高度角 38°，方位偏东南（顺侧光同时照亮 +X 东面龙门架/标牌与 -Y 南面红砖墙/毛石台基）
    sky.sun_elevation = math.radians(38.0)
    sky.sun_rotation = math.radians(308.0)
    sky.sun_intensity = 1.05
    sky.air_density = 1.35
    if hasattr(sky, "aerosol_density"):
        sky.aerosol_density = 0.25
    elif hasattr(sky, "dust_density"):
        sky.dust_density = 0.25
    sky.ozone_density = 3.40

    nt.links.new(sky.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])
    return world


def _configure_render_quality(scene, w: int, h: int, samples: int) -> None:
    scene.render.resolution_x = w
    scene.render.resolution_y = h
    scene.render.resolution_percentage = 100
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.025
    scene.cycles.max_bounces = 8
    scene.cycles.diffuse_bounces = 4
    scene.cycles.glossy_bounces = 4
    scene.cycles.transmission_bounces = 6
    scene.cycles.transparent_max_bounces = 16
    scene.cycles.sample_clamp_indirect = 10.0
    scene.render.use_persistent_data = True


def _render_overcast(scene, C, args, w: int, h: int) -> None:
    import bpy
    from mathutils import Vector

    out_dir = args.out.resolve() / ("overcast" if args.mode == "both" else "")
    out_dir.mkdir(parents=True, exist_ok=True)
    poses_by_t = {int(p["t"]): p for p in C.VIDEO_POSES_46}
    frame_ts = _parse_frames(args.frames, args.all_frames, poses_by_t)
    if not frame_ts:
        raise ValueError("未匹配到任何有效视频帧")

    orig_world = scene.world
    orig_cam = scene.camera
    orig_vt = scene.view_settings.view_transform
    orig_look = scene.view_settings.look
    orig_exp = scene.view_settings.exposure
    orig_fmt = scene.render.image_settings.file_format
    orig_qual = scene.render.image_settings.quality
    muted_suns = []
    tmp_world = _make_overcast_world()

    cam_data = bpy.data.cameras.new("ZE_Tmp_OvercastCam")
    cam_data.lens = float(C.VIDEO_CAMERA_FOCAL_MM)
    cam_data.sensor_width = float(C.VIDEO_SENSOR_WIDTH_MM)
    cam_data.sensor_fit = "HORIZONTAL"
    cam_data.clip_start = 0.15
    cam_data.clip_end = 1500.0
    cam_ob = bpy.data.objects.new("ZE_Tmp_OvercastCam", cam_data)
    scene.collection.objects.link(cam_ob)

    try:
        scene.world = tmp_world
        scene.camera = cam_ob
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Base Contrast"
        scene.view_settings.exposure = 0.48
        scene.render.image_settings.file_format = "JPEG"
        scene.render.image_settings.quality = 92
        _configure_render_quality(scene, w, h, args.samples)

        for ob in bpy.data.objects:
            if ob.type == "LIGHT" and ob.data.type == "SUN" and not ob.hide_render:
                ob.hide_render = True
                muted_suns.append(ob)

        t0 = time.time()
        for idx, t_sec in enumerate(frame_ts):
            pose = poses_by_t[t_sec]
            cam_ob.location = Vector(pose["loc"])
            cam_ob.rotation_mode = "XYZ"
            cam_ob.rotation_euler = tuple(float(a) for a in pose["rot"])
            fp = out_dir / f"t_{t_sec:03d}.jpg"
            scene.render.filepath = str(fp)
            tf = time.time()
            bpy.ops.render.render(write_still=True)
            print(f"[overcast] {idx + 1:02d}/{len(frame_ts)} t={t_sec:02d}s -> {fp.name} ({time.time() - tf:.2f}s)", flush=True)
        print(f"[overcast] DONE {len(frame_ts)} frames in {time.time() - t0:.2f}s", flush=True)
    finally:
        for ob in muted_suns:
            ob.hide_render = False
        scene.world = orig_world
        scene.camera = orig_cam
        scene.view_settings.view_transform = orig_vt
        scene.view_settings.look = orig_look
        scene.view_settings.exposure = orig_exp
        scene.render.image_settings.file_format = orig_fmt
        scene.render.image_settings.quality = orig_qual
        bpy.data.objects.remove(cam_ob, do_unlink=True)
        bpy.data.cameras.remove(cam_data)
        bpy.data.worlds.remove(tmp_world)

    _run_compose(
        out_dir,
        frame_ts,
        C,
        args.real_dir,
        args.old_dir,
        args.make_video,
    )


def _render_daylight(scene, C, args, w: int, h: int) -> None:
    import bpy
    from mathutils import Vector

    out_dir = args.out.resolve() / ("daylight" if args.mode == "both" else "")
    out_dir.mkdir(parents=True, exist_ok=True)
    all_views = list(C.CAMERAS.keys())
    if args.views.strip().lower() == "all":
        view_keys = all_views
    else:
        view_keys = [k.strip() for k in args.views.split(",") if k.strip()]
        for k in view_keys:
            if k not in C.CAMERAS:
                raise KeyError(f"未知晴天视角: {k}（可选: {all_views}）")

    orig_world = scene.world
    orig_cam = scene.camera
    orig_vt = scene.view_settings.view_transform
    orig_look = scene.view_settings.look
    orig_exp = scene.view_settings.exposure
    orig_fmt = scene.render.image_settings.file_format
    tmp_world = _make_daylight_world()
    tmp_cam_data = None
    tmp_cam_ob = None

    try:
        scene.world = tmp_world
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Medium High Contrast"
        scene.view_settings.exposure = -1.18
        scene.render.image_settings.file_format = "PNG"
        _configure_render_quality(scene, w, h, args.samples)

        tmp_cam_data = bpy.data.cameras.new("ZE_Tmp_DaylightCam")
        tmp_cam_data.sensor_width = 36.0
        tmp_cam_data.sensor_fit = "HORIZONTAL"
        tmp_cam_data.clip_start = 0.15
        tmp_cam_data.clip_end = 1500.0
        tmp_cam_ob = bpy.data.objects.new("ZE_Tmp_DaylightCam", tmp_cam_data)
        scene.collection.objects.link(tmp_cam_ob)
        scene.camera = tmp_cam_ob

        t0 = time.time()
        for idx, key in enumerate(view_keys):
            eye, target, lens = C.CAMERAS[key]
            tmp_cam_data.lens = float(lens)
            tmp_cam_ob.location = Vector(eye)
            tmp_cam_ob.rotation_euler = (Vector(target) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()
            fp = out_dir / f"{key}.png"
            scene.render.filepath = str(fp)
            tf = time.time()
            bpy.ops.render.render(write_still=True)
            print(f"[daylight] {idx + 1:02d}/{len(view_keys)} {key} -> {fp.name} ({time.time() - tf:.2f}s)", flush=True)
        print(f"[daylight] DONE {len(view_keys)} views in {time.time() - t0:.2f}s", flush=True)
    finally:
        scene.world = orig_world
        scene.camera = orig_cam
        scene.view_settings.view_transform = orig_vt
        scene.view_settings.look = orig_look
        scene.view_settings.exposure = orig_exp
        scene.render.image_settings.file_format = orig_fmt
        if tmp_cam_ob is not None:
            bpy.data.objects.remove(tmp_cam_ob, do_unlink=True)
        if tmp_cam_data is not None:
            bpy.data.cameras.remove(tmp_cam_data)
        bpy.data.worlds.remove(tmp_world)


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    ap = argparse.ArgumentParser(description="zijing_east 双光影 Cycles OPTIX/CUDA 渲染与拼图")
    ap.add_argument("--mode", choices=("overcast", "daylight", "both"), default="both")
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--frames", default=None, help="阴天关键帧列表，如 0,5,10,15")
    ap.add_argument("--all-frames", action="store_true", help="渲染全部 46 帧")
    ap.add_argument("--views", default="all", help="晴天视角列表，或 all")
    ap.add_argument("--res", default="960x540", help="分辨率 WxH")
    ap.add_argument("--samples", type=int, default=32)
    ap.add_argument("--real-dir", type=Path, default=None)
    ap.add_argument("--old-dir", type=Path, default=None)
    ap.add_argument("--make-video", action="store_true")
    ap.add_argument("--compose-only", action="store_true", help="仅用系统 Python+PIL 执行拼图与视频合成")
    args = ap.parse_args(argv)

    C = _load_config()
    if args.compose_only:
        poses_by_t = {int(p["t"]): p for p in C.VIDEO_POSES_46}
        frame_ts = _parse_frames(args.frames, args.all_frames, poses_by_t)
        labels_by_t = {
            int(p["t"]): (str(p.get("label", "")), float(p["loc"][0]), float(p["loc"][1]))
            for p in C.VIDEO_POSES_46
        }
        _compose_with_pil(args.out.resolve(), frame_ts, labels_by_t, args.real_dir, args.old_dir, args.make_video)
        return

    import bpy

    w, h = (int(x) for x in args.res.lower().split("x"))
    scene = bpy.context.scene
    _enable_gpu_cycles(scene)

    if args.mode in ("overcast", "both"):
        _render_overcast(scene, C, args, w, h)
    if args.mode in ("daylight", "both"):
        _render_daylight(scene, C, args, w, h)


if __name__ == "__main__":
    main()
