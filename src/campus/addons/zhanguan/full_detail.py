# SPDX-License-Identifier: GPL-3.0-only
"""启林 37 · 全馆六模块精细化合流总装脚本。

在 Wushan-Zhanguan-Sofa.blend 只读基线上依次调用六个独立模块的 apply()，
另存为 Wushan-Zhanguan-Detail.blend，绝不覆盖原工程或改动已有灯光/曝光/机位。
"""

import argparse
import json
from pathlib import Path
import sys
import time

import bpy

HERE = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

import arch_mep  # noqa: E402
import decor  # noqa: E402
import deskprops  # noqa: E402
import electronics  # noqa: E402
import foyer_station  # noqa: E402
import honors  # noqa: E402
import honors_maps  # noqa: E402
import workbench  # noqa: E402


GUIDE_HEADER = (
    "启林 37 · 全馆细节版（六模块合流）\n"
    "在布艺沙发版基础上保留全部既有靠偶、金杯、室内材质、灯箱、办公椅、图书与沙发，\n"
    "并发精细化：M1 荣誉证书/奖牌/展示架（49–53）、M2 维修工具/工具槽/电子零件（54–57）、\n"
    "M3 笔记本/鼠标/插线板/充电器/线缆（58–61）、M4 水杯/瓶罐/文具/纸叠/杂物（62–65）、\n"
    "M5 消防管/仿真绿藤/锦旗/公告板/挂钟/相框（66–69）、M6 空调/风扇/门窗五金/家具倒角（70–73）。\n"
    "默认第 49 帧，按 Z 选渲染或 F12 输出 4K；同目录 compare.html 可分组拖动对照 16 组同机位前后画面。\n"
    "所有既有 1–48 号相机、74 盏灯、曝光 -0.53 与 4K/128 采样设置均完整保留。\n\n"
)


def run_all(scene, maps_dir):
    t0 = time.perf_counter()
    maps_path = Path(maps_dir)
    if not (maps_path / "honors_albedo.png").exists() or not (maps_path / "honors_pbr.png").exists():
        honors_maps.generate(maps_path)

    stats = {}
    steps = [
        ("honors", lambda: honors.apply(scene, maps_dir=maps_path, add_cameras=True)),
        ("workbench", lambda: workbench.apply(scene, add_cameras=True)),
        ("electronics", lambda: electronics.apply(scene, add_cameras=True)),
        ("deskprops", lambda: deskprops.apply(scene, add_cameras=True)),
        ("decor", lambda: decor.apply(scene, add_cameras=True)),
        ("arch_mep", lambda: arch_mep.apply(scene, add_cameras=True)),
        ("foyer_station", lambda: foyer_station.apply(scene)),
    ]
    for name, fn in steps:
        ts = time.perf_counter()
        print(f"[full_detail] 运行模块 {name} ...", flush=True)
        res = fn()
        stats[name] = res
        print(f"[full_detail] 完成 {name} ({time.perf_counter() - ts:.2f}s): {res}", flush=True)

    scene["全馆细节版"] = True
    scene.frame_end = max(scene.frame_end, 73)
    scene.frame_set(49)

    guide = bpy.data.texts.get("启林37 · 编辑说明.txt")
    if guide is not None:
        guide.from_string(GUIDE_HEADER + guide.as_string())
        guide.cursor_set(0)

    # 切回第 49 帧绑定的默认相机
    marker = next((m for m in scene.timeline_markers if m.frame == 49 and m.camera), None)
    if marker:
        scene.camera = marker.camera
        for area in bpy.context.screen.areas:
            if area.type == "VIEW_3D":
                space = area.spaces.active
                space.camera = marker.camera
                space.region_3d.view_perspective = "CAMERA"
                space.overlay.show_overlays = False

    bpy.context.view_layer.update()
    stats["elapsed_sec"] = round(time.perf_counter() - t0, 2)
    stats["total_objects"] = len(scene.objects)
    stats["total_meshes"] = sum(1 for o in scene.objects if o.type == "MESH")
    stats["total_polys"] = sum(len(o.data.polygons) for o in scene.objects if o.type == "MESH")
    stats["total_images"] = len(bpy.data.images)
    stats["packed_images"] = sum(1 for im in bpy.data.images if im.packed_file is not None)
    return stats


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--maps", type=Path, default=None)
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])

    scene = bpy.context.scene
    if not scene.get("沙发版") or scene.get("全馆细节版"):
        parser.error("请以尚未合流全馆细节版的 Wushan-Zhanguan-Sofa.blend 为输入")

    out_dir = args.out.resolve()
    target = out_dir / "Wushan-Zhanguan-Detail.blend"
    if target.exists():
        parser.error(f"目标已存在，拒绝覆盖: {target}")

    out_dir.mkdir(parents=True, exist_ok=True)
    maps_dir = args.maps.resolve() if args.maps else (out_dir / "maps")
    stats = run_all(scene, maps_dir)
    bpy.ops.wm.save_as_mainfile(filepath=str(target), compress=True)
    report = out_dir / "build_stats.json"
    report.write_text(json.dumps(stats, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[full_detail] 已保存: {target}", flush=True)


if __name__ == "__main__":
    main()
