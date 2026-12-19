# SPDX-License-Identifier: GPL-3.0-only
"""启林 37 栋首层社区空间（zhanguan）· 一键全流程复建脚本。

从零串联执行 9 个阶段，生成最终可编辑精细工程 ``Wushan-Zhanguan-Detail.blend``：
  1. studio      → Wushan-Zhanguan-Studio.blend（R3.5 分件编辑版）
  2. plush       → Wushan-Zhanguan-Plush.blend（三只短绒靠偶）
  3. trophies    → Wushan-Zhanguan-Trophies.blend（13 座金杯柔光版）
  4. materials   → Wushan-Zhanguan-Materials.blend（Poly Haven CC0 2K 材质贴图）
  5. lightboxes  → Wushan-Zhanguan-Lightboxes.blend（展厅灯箱与独立灯片）
  6. chairs      → Wushan-Zhanguan-Chairs.blend（办公椅与测试工位转椅）
  7. books       → Wushan-Zhanguan-Books.blend（65 本精装图书与 GLB）
  8. sofa        → Wushan-Zhanguan-Sofa.blend（接待区布艺双人沙发）
  9. detail      → Wushan-Zhanguan-Detail.blend（全馆六模块细节合流总装）

在仓库根目录运行（需 Python 3.13 + Pillow + NumPy 与 Blender 5.2.2 LTS）：
  python3 -B src/campus/addons/zhanguan/rebuild_all.py --out Wushan-parts/zhanguan_rebuild
  python3 -B src/campus/addons/zhanguan/rebuild_all.py --out Wushan-parts/zhanguan_rebuild --dry-run
"""

import argparse
import os
from pathlib import Path
import shlex
import shutil
import subprocess
import sys

HERE = Path(__file__).resolve().parent
ADDONS = HERE.parent
STAGES = (
    "studio",
    "plush",
    "trophies",
    "materials",
    "lightboxes",
    "chairs",
    "books",
    "sofa",
    "detail",
)


def _format_cmd(cmd):
    return " ".join(shlex.quote(str(part)) for part in cmd)


def _blender_base(blender_bin, source_blend=None):
    cmd = [str(blender_bin), "--factory-startup", "-b"]
    if source_blend is None:
        cmd.append("--disable-autoexec")
    else:
        cmd.extend(["-Y", str(source_blend)])
    cmd.extend(["--python-exit-code", "1"])
    return cmd


def build_plan(args, out_dir, blender_bin, python_bin, maps_dir):
    stages_root = out_dir / "stages"
    d_studio = stages_root / "01_studio"
    d_plush = stages_root / "02_plush"
    d_trophies = stages_root / "03_trophies"
    d_materials = stages_root / "04_materials"
    d_lightboxes = stages_root / "05_lightboxes"
    d_chairs = stages_root / "06_chairs"
    d_books = stages_root / "07_books"
    d_sofa = stages_root / "08_sofa"
    d_detail = stages_root / "09_detail"

    b_studio = d_studio / "Wushan-Zhanguan-Studio.blend"
    b_plush = d_plush / "Wushan-Zhanguan-Plush.blend"
    b_trophies = d_trophies / "Wushan-Zhanguan-Trophies.blend"
    b_materials = d_materials / "Wushan-Zhanguan-Materials.blend"
    b_lightboxes = d_lightboxes / "Wushan-Zhanguan-Lightboxes.blend"
    b_chairs = d_chairs / "Wushan-Zhanguan-Chairs.blend"
    b_books = d_books / "Wushan-Zhanguan-Books.blend"
    b_sofa = d_sofa / "Wushan-Zhanguan-Sofa.blend"
    b_detail = d_detail / "Wushan-Zhanguan-Detail.blend"

    trophy_args = ["--out", str(d_trophies)]
    if args.font:
        trophy_args.extend(["--font", str(args.font.expanduser().resolve())])

    if args.offline:
        verify_code = (
            "import pathlib, sys; "
            f"sys.path.insert(0, {str(HERE)!r}); "
            "import surface_maps; "
            f"list(surface_maps.maps(pathlib.Path({str(maps_dir)!r}), download=False)); "
            "print('OK offline surface_maps verified')"
        )
        surface_cmd = [str(python_bin), "-B", "-c", verify_code]
    else:
        surface_cmd = [str(python_bin), "-B", str(HERE / "surface_maps.py"), str(maps_dir)]

    steps = {
        "studio": (
            b_studio,
            [
                (*_blender_base(blender_bin), "-P", str(ADDONS / "zhanguan_studio.py"),
                 "--", "--editable", "--out", str(d_studio)),
            ],
        ),
        "plush": (
            b_plush,
            [
                (*_blender_base(blender_bin, b_studio), "-P", str(HERE / "sofa_plush.py"),
                 "--", "--all-toys", "--out", str(d_plush)),
            ],
        ),
        "trophies": (
            b_trophies,
            [
                (*_blender_base(blender_bin, b_plush), "-P", str(HERE / "trophy.py"),
                 "--", *trophy_args),
            ],
        ),
        "materials": (
            b_materials,
            [
                tuple(surface_cmd),
                (*_blender_base(blender_bin, b_trophies), "-P", str(HERE / "surfaces.py"),
                 "--", "--maps", str(maps_dir), "--out", str(d_materials)),
            ],
        ),
        "lightboxes": (
            b_lightboxes,
            [
                (str(python_bin), "-B", str(HERE / "lightbox_prints.py"), str(d_lightboxes / "prints")),
                (*_blender_base(blender_bin, b_materials), "-P", str(HERE / "lightboxes.py"),
                 "--", "--prints", str(d_lightboxes / "prints"), "--out", str(d_lightboxes)),
            ],
        ),
        "chairs": (
            b_chairs,
            [
                (*_blender_base(blender_bin, b_lightboxes), "-P", str(HERE / "chairs.py"),
                 "--", "--out", str(d_chairs)),
            ],
        ),
        "books": (
            b_books,
            [
                (str(python_bin), "-B", str(HERE / "book_maps.py"), str(d_books / "maps")),
                (*_blender_base(blender_bin, b_chairs), "-P", str(HERE / "books.py"),
                 "--", "--out", str(d_books)),
            ],
        ),
        "sofa": (
            b_sofa,
            [
                (*_blender_base(blender_bin, b_books), "-P", str(HERE / "sofa.py"),
                 "--", "--out", str(d_sofa)),
            ],
        ),
        "detail": (
            b_detail,
            [
                (str(python_bin), "-B", str(HERE / "honors_maps.py"), str(d_detail / "maps")),
                (*_blender_base(blender_bin, b_sofa), "-P", str(HERE / "full_detail.py"),
                 "--", "--maps", str(d_detail / "maps"), "--out", str(d_detail)),
            ],
        ),
    }

    stop_idx = STAGES.index(args.stage)
    selected = STAGES[: stop_idx + 1]
    return [(name, *steps[name]) for name in selected]


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", type=Path, required=True, help="新建输出目录（各阶段产物写入 stages/）")
    parser.add_argument("--stage", choices=STAGES, default="detail", help="执行到的目标阶段（默认 detail）")
    parser.add_argument("--blender", default=os.environ.get("BLENDER") or shutil.which("blender") or "blender",
                        help="Blender 5.2.2 LTS 可执行文件路径")
    parser.add_argument("--python", dest="python_bin", default=sys.executable,
                        help="运行贴图生成脚本的 Python 解释器（需 Pillow/NumPy）")
    parser.add_argument("--maps", type=Path, default=None, help="已有 Poly Haven CC0 贴图目录")
    parser.add_argument("--offline", action="store_true", help="禁止联网下载贴图，仅校验 --maps 内文件")
    parser.add_argument("--font", type=Path, default=None, help="显式指定中文字体文件路径（透传 ZHANGUAN_FONT）")
    parser.add_argument("--optix", action="store_true", help="为支持 OptiX 的阶段启用 ZHANGUAN_OPTIX=1")
    parser.add_argument("--dry-run", action="store_true", help="仅打印执行计划，不启动 Blender 或下载")
    args = parser.parse_args()

    out_dir = args.out.expanduser().resolve()
    maps_dir = args.maps.expanduser().resolve() if args.maps else (out_dir / "surface_maps")
    blender_bin = args.blender
    python_bin = args.python_bin

    if not args.dry_run:
        resolved_blender = shutil.which(str(Path(blender_bin).expanduser()))
        if not resolved_blender:
            parser.error(f"未找到 Blender 可执行文件：{blender_bin}，请通过 --blender 指定。")
        blender_bin = resolved_blender
        if args.offline and not maps_dir.is_dir():
            parser.error(f"离线模式需要有效的 --maps 目录：{maps_dir}")

    plan = build_plan(args, out_dir, blender_bin, python_bin, maps_dir)
    final_target = plan[-1][1]
    if not args.dry_run and final_target.exists():
        parser.error(f"目标输出已存在，请换一个新的 --out 目录：{final_target}")

    print(f"[rebuild_all] 目标阶段：{args.stage}（共 {len(plan)} 个阶段）")
    print(f"[rebuild_all] 输出目录：{out_dir}")
    print(f"[rebuild_all] 材质贴图：{maps_dir}{'（仅离线校验）' if args.offline else '（缺失时按 SHA-256 下载校验）'}")

    env = os.environ.copy()
    env.pop("ZHANGUAN_LIGHT", None)
    if args.optix:
        env["ZHANGUAN_OPTIX"] = "1"
    if args.font:
        env["ZHANGUAN_FONT"] = str(args.font.expanduser().resolve())

    for idx, (name, target, commands) in enumerate(plan, 1):
        print(f"\n[{idx}/{len(plan)}] 阶段 {name} -> {target}")
        for cmd in commands:
            print("  $", _format_cmd(cmd))
            if not args.dry_run:
                subprocess.run(list(cmd), env=env, check=True)

    if args.dry_run:
        print("\n[rebuild_all] dry-run 完成，未执行实际命令。")
    else:
        print(f"\n[rebuild_all] 全部完成：{final_target}")


if __name__ == "__main__":
    main()
