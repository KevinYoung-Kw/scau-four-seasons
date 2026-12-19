# SPDX-License-Identifier: GPL-3.0-only
"""启林 37 栋首层社区空间（zhanguan）全馆细节版自动化回读校验脚本。

用法：
    blender --factory-startup -b <Wushan-Zhanguan-Detail.blend> --python-exit-code 1 -P src/campus/addons/zhanguan/check.py
"""

from __future__ import annotations

import math
import os
import re
from collections import defaultdict

import bpy
from mathutils import Vector

EXPECTED_EXPOSURE = -0.53
EXPOSURE_TOL = 1e-3
EXPECTED_LIGHT_COUNT = 74
EXPECTED_CAMERA_FRAMES = range(1, 74)
DESK_HEIGHT_TOL_M = 0.0005  # 0.5 mm

REQUIRED_SCENE_FLAGS = ("沙发版", "全馆细节版")

OUTDOOR_KEYWORDS = (
    "室外布景",
    "步行街",
    "花池",
    "景观树",
    "大树",
    "井盖",
    "人行道",
    "步砖",
)

# (类别名, 桌面对象名称前缀, 锁定顶高米)
DESK_TARGETS = (
    ("维修台", ("维修台面",), 0.760),
    ("工作桌", ("工作桌",), 0.750),
    ("接待桌", ("接待桌",), 0.750),
)

# 代表性父子层级（每组给出类别名与候选父对象名列表，至少全部存在且携带有效子级）
REPRESENTATIVE_PARENTS = (
    ("沙发与靠偶", ("双人沙发", "沙发靠偶", "茶几靠偶", "侧几靠偶")),
    ("办公椅", ("东排弓形椅 01", "人体工学转椅", "接待椅 01")),
    ("书架与图书", ("开放书架", "前排图书 1-1", "书架顶书堆")),
    ("荣誉展陈", ("奖杯 01", "奖牌 01", "角钢架 1", "证书 01")),
    ("展厅灯箱", ("东墙灯箱 01",)),
)

BUILTIN_IMAGES = {"Render Result", "Viewer Node"}
ABS_WIN_RE = re.compile(r"^[A-Za-z]:[/\\]")


def is_absolute_local_path(filepath: str) -> bool:
    """判断贴图路径是否为本机绝对路径（排除空路径与 Blender 相对路径 //）。"""
    if not filepath:
        return False
    if ABS_WIN_RE.match(filepath):
        return True
    if filepath.startswith("\\\\"):
        return True
    if filepath.startswith("/") and not filepath.startswith("//"):
        return True
    return False


def world_top_z(obj: bpy.types.Object) -> float:
    """计算网格对象在世界坐标系下的精确最高点 Z 值。"""
    mw = obj.matrix_world
    verts = obj.data.vertices
    if not verts:
        return max((mw @ Vector(corner)).z for corner in obj.bound_box)
    return max((mw @ v.co).z for v in verts)


def world_bbox_corners(obj: bpy.types.Object) -> list[Vector]:
    """返回对象世界坐标系下的 8 个包围盒角点。"""
    mw = obj.matrix_world
    return [mw @ Vector(corner) for corner in obj.bound_box]


def collect_descendants(root: bpy.types.Object) -> list[bpy.types.Object]:
    """深度优先收集对象的所有后代（带环路检测）。"""
    result: list[bpy.types.Object] = []
    seen = {root.name}
    stack = list(root.children)
    while stack:
        cur = stack.pop()
        if cur.name in seen:
            raise AssertionError(f"检测到父子层级循环引用：{root.name} -> {cur.name}")
        seen.add(cur.name)
        result.append(cur)
        stack.extend(cur.children)
    return result


def max_matrix_diff(a, b) -> float:
    """计算两个 4x4 矩阵元素差的最大绝对值。"""
    return max(abs(a[r][c] - b[r][c]) for r in range(4) for c in range(4))


def check_scene_and_lights(scene: bpy.types.Scene) -> tuple[bool, str, list[str]]:
    issues: list[str] = []
    for key in REQUIRED_SCENE_FLAGS:
        val = scene.get(key)
        if not val:
            issues.append(f"场景缺少或未启用自定义属性 {key!r}（当前值={val!r}）")

    exposure = float(scene.view_settings.exposure)
    exp_err = abs(exposure - EXPECTED_EXPOSURE)
    if exp_err >= EXPOSURE_TOL:
        issues.append(
            f"曝光偏离：{exposure:.6f}（目标 {EXPECTED_EXPOSURE:.2f}，容差 < {EXPOSURE_TOL}）"
        )

    lights = [o for o in scene.objects if o.type == "LIGHT"]
    if len(lights) != EXPECTED_LIGHT_COUNT:
        issues.append(f"灯具数量异常：{len(lights)} 盏（期望 {EXPECTED_LIGHT_COUNT} 盏）")

    detail = (
        f"属性={ {k: scene.get(k) for k in REQUIRED_SCENE_FLAGS} }，"
        f"曝光={exposure:.4f}，灯具={len(lights)} 盏"
    )
    return not issues, detail, issues


def check_images_and_libraries() -> tuple[bool, str, list[str]]:
    issues: list[str] = []

    libs = list(bpy.data.libraries)
    if libs:
        issues.append(f"存在外部库链接 {len(libs)} 个：{[l.filepath for l in libs[:5]]}")

    images = [im for im in bpy.data.images if im.name not in BUILTIN_IMAGES]
    if not images:
        issues.append("未找到任何场景贴图数据块")

    unpacked: list[str] = []
    invalid_size: list[str] = []
    abs_paths: list[str] = []
    for im in images:
        if im.packed_file is None:
            unpacked.append(im.name)
        if im.size[0] <= 0 or im.size[1] <= 0:
            invalid_size.append(f"{im.name}{tuple(im.size)}")
        for raw_fp in (im.filepath, getattr(im, "filepath_raw", "")):
            if is_absolute_local_path(raw_fp):
                abs_paths.append(f"{im.name}={raw_fp!r}")
                break

    if unpacked:
        issues.append(f"未打包贴图 {len(unpacked)} 张：{unpacked[:5]}")
    if invalid_size:
        issues.append(f"尺寸无效贴图 {len(invalid_size)} 张：{invalid_size[:5]}")
    if abs_paths:
        issues.append(f"贴图含本机绝对路径 {len(abs_paths)} 张：{abs_paths[:5]}")

    detail = f"贴图={len(images)} 张（全部打包且尺寸有效、无本机绝对路径），外部库={len(libs)}"
    return not issues, detail, issues


def check_no_outdoor_residuals() -> tuple[bool, str, list[str]]:
    issues: list[str] = []

    bad_cols = [
        col.name
        for col in bpy.data.collections
        if any(kw in col.name for kw in OUTDOOR_KEYWORDS)
    ]
    if bad_cols:
        issues.append(f"检测到室外布景残留集合：{bad_cols[:10]}")

    bad_objs: list[str] = []
    for obj in bpy.data.objects:
        texts = [obj.name]
        for prop_key in ("部件归属", "part", "scope"):
            val = obj.get(prop_key)
            if isinstance(val, str):
                texts.append(val)
        for prop_key in obj.keys():
            if prop_key not in ("部件归属", "part", "scope"):
                val = obj.get(prop_key)
                if isinstance(val, str):
                    texts.append(val)
        hit = next((kw for kw in OUTDOOR_KEYWORDS if any(kw in t for t in texts)), None)
        if hit is not None:
            bad_objs.append(f"{obj.name}({hit})")

    if bad_objs:
        issues.append(f"检测到室外布景残留对象 {len(bad_objs)} 个：{bad_objs[:10]}")

    detail = f"排查 {len(bpy.data.objects)} 个对象与 {len(bpy.data.collections)} 个集合，残留=0"
    return not issues, detail, issues


def check_desk_heights(scene: bpy.types.Scene) -> tuple[bool, str, list[str]]:
    issues: list[str] = []
    summaries: list[str] = []

    mesh_objs = [o for o in scene.objects if o.type == "MESH"]
    for label, prefixes, target_z in DESK_TARGETS:
        # 仅取台面主体对象，排除带“·”的桌腿/支腿/钢架等子件
        matched = [
            o
            for o in mesh_objs
            if "·" not in o.name and any(o.name.startswith(p) for p in prefixes)
        ]
        if not matched:
            issues.append(f"未找到{label}顶面网格对象（前缀={prefixes}）")
            summaries.append(f"{label}=缺失")
            continue

        tops = [(o.name, world_top_z(o)) for o in matched]
        max_err = 0.0
        for name, top_z in tops:
            err = abs(top_z - target_z)
            max_err = max(max_err, err)
            if err >= DESK_HEIGHT_TOL_M:
                issues.append(
                    f"{label}[{name}] 顶高 {top_z:.6f} m 偏离锁定值 {target_z:.3f} m"
                    f"（误差 {err * 1000:.3f} mm >= 0.5 mm）"
                )
        mean_top = sum(z for _, z in tops) / len(tops)
        summaries.append(
            f"{label}({len(tops)}块)={mean_top:.4f}m(误差≤{max_err * 1000:.2f}mm)"
        )

    return not issues, "，".join(summaries), issues


def check_meshes_and_hierarchies(scene: bpy.types.Scene) -> tuple[bool, str, list[str]]:
    issues: list[str] = []

    # 1. 全部网格合法性校验：Blender 5.2 中 validate() 返回 False 表示网格完全合法，True 表示存在非法几何并被修正
    meshes = list(bpy.data.meshes)
    invalid_meshes = [m.name for m in meshes if m.validate(verbose=False)]
    if invalid_meshes:
        issues.append(
            f"发现 {len(invalid_meshes)} 个非法网格：{invalid_meshes[:10]}"
        )

    # 2. 正门玻璃门铰随动测试（旋转后验证子级门扇及五金随动，随即还原并校验零残留）
    hinges = [
        o for o in scene.objects if o.type == "EMPTY" and "门铰" in o.name
    ]
    if len(hinges) < 2:
        issues.append(f"门铰空物体数量不足：找到 {[h.name for h in hinges]}（期望 ≥ 2）")

    tested_hinges = 0
    for hinge in hinges:
        descendants = collect_descendants(hinge)
        mesh_desc = [d for d in descendants if d.type == "MESH"]
        if not mesh_desc:
            issues.append(f"门铰 {hinge.name!r} 下无网格子级（门扇）")
            continue

        orig_rot = hinge.rotation_euler.copy()
        before_mats = {d.name: d.matrix_world.copy() for d in mesh_desc}
        before_pts = {d.name: world_bbox_corners(d) for d in mesh_desc}

        try:
            hinge.rotation_euler.z = orig_rot.z + math.radians(30.0)
            bpy.context.view_layer.update()

            max_disp = 0.0
            static_children: list[str] = []
            for d in mesh_desc:
                mat_diff = max_matrix_diff(d.matrix_world, before_mats[d.name])
                after_pts = world_bbox_corners(d)
                disp = max(
                    (p1 - p0).length for p0, p1 in zip(before_pts[d.name], after_pts)
                )
                max_disp = max(max_disp, disp)
                if mat_diff < 1e-4 or disp < 1e-3:
                    static_children.append(d.name)

            if static_children:
                issues.append(
                    f"门铰 {hinge.name!r} 旋转 30° 后以下子件未随动：{static_children}"
                )
            elif max_disp < 0.05:
                issues.append(
                    f"门铰 {hinge.name!r} 旋转 30° 后最大角点位移过小（{max_disp:.4f} m < 0.05 m）"
                )
        finally:
            hinge.rotation_euler = orig_rot
            bpy.context.view_layer.update()

        for d in mesh_desc:
            restore_err = max_matrix_diff(d.matrix_world, before_mats[d.name])
            if restore_err > 1e-6:
                issues.append(
                    f"门铰 {hinge.name!r} 还原后子件 {d.name!r} 世界矩阵存在残留偏差 {restore_err:.2e}"
                )
        tested_hinges += 1

    # 3. 代表性父子层级完整性与微平移随动验证（验证完立即还原）
    verified_groups = 0
    verified_parents = 0
    for group_name, parent_names in REPRESENTATIVE_PARENTS:
        group_ok = True
        for pname in parent_names:
            parent = scene.objects.get(pname)
            if parent is None:
                issues.append(f"代表性父级缺失（{group_name}）：{pname!r}")
                group_ok = False
                continue
            desc = collect_descendants(parent)
            if not desc:
                issues.append(f"代表性父级无子件（{group_name}）：{pname!r}")
                group_ok = False
                continue

            sample_child = desc[0]
            orig_loc = parent.location.copy()
            before_child_mat = sample_child.matrix_world.copy()
            try:
                parent.location = orig_loc + Vector((0.0, 0.0, 0.1))
                bpy.context.view_layer.update()
                dz = sample_child.matrix_world.translation.z - before_child_mat.translation.z
                if abs(dz - 0.1) > 1e-4:
                    issues.append(
                        f"父级 {pname!r} 沿 Z 平移 0.10 m 时子件 {sample_child.name!r} 随动异常（实际 {dz:.6f} m）"
                    )
                    group_ok = False
            finally:
                parent.location = orig_loc
                bpy.context.view_layer.update()

            if max_matrix_diff(sample_child.matrix_world, before_child_mat) > 1e-6:
                issues.append(f"父级 {pname!r} 还原后子件 {sample_child.name!r} 位姿未完全复原")
                group_ok = False
            verified_parents += 1
        if group_ok:
            verified_groups += 1

    detail = (
        f"网格={len(meshes)} 个全部合法，门铰随动={tested_hinges} 套通过并复原，"
        f"代表性父子组={verified_groups}/{len(REPRESENTATIVE_PARENTS)}（{verified_parents} 个父级）"
    )
    return not issues, detail, issues


def check_timeline_cameras(scene: bpy.types.Scene) -> tuple[bool, str, list[str]]:
    issues: list[str] = []
    markers = list(scene.timeline_markers)
    frame_to_cams: dict[int, list[str]] = defaultdict(list)

    for m in markers:
        cam = m.camera
        if cam is None:
            issues.append(f"标记 {m.name!r}（第 {m.frame} 帧）未绑定相机")
            continue
        if cam.type != "CAMERA":
            issues.append(f"标记 {m.name!r}（第 {m.frame} 帧）绑定对象 {cam.name!r} 类型非 CAMERA")
            continue
        if cam.name not in scene.objects:
            issues.append(f"标记 {m.name!r}（第 {m.frame} 帧）绑定相机 {cam.name!r} 不在当前场景中")
            continue
        frame_to_cams[m.frame].append(cam.name)

    conflicts = {f: cs for f, cs in frame_to_cams.items() if len(set(cs)) > 1}
    if conflicts:
        issues.append(f"存在同帧多相机冲突：{conflicts}")

    expected = set(EXPECTED_CAMERA_FRAMES)
    missing = sorted(expected - set(frame_to_cams.keys()))
    if missing:
        issues.append(f"缺失时间线相机帧 {len(missing)} 个：{missing[:15]}")

    cams_in_scene = [o for o in scene.objects if o.type == "CAMERA"]
    detail = (
        f"标记={len(markers)} 个，覆盖 1..{max(EXPECTED_CAMERA_FRAMES)} 全部 "
        f"{len(expected)} 帧，场景相机={len(cams_in_scene)} 台"
    )
    return not issues, detail, issues


def run_checks() -> None:
    scene = bpy.context.scene
    filepath = os.path.basename(bpy.data.filepath) or "<未保存工程>"

    checks = [
        ("1. 场景属性、曝光与灯具", *check_scene_and_lights(scene)),
        ("2. 贴图打包与外部库链接", *check_images_and_libraries()),
        ("3. 室外布景零残留排查", *check_no_outdoor_residuals()),
        ("4. 三大台面顶高锁定", *check_desk_heights(scene)),
        ("5. 网格合法性与父子随动", *check_meshes_and_hierarchies(scene)),
        ("6. 时间线相机标记校验", *check_timeline_cameras(scene)),
    ]

    mesh_objs = [o for o in scene.objects if o.type == "MESH"]
    total_polys = sum(len(o.data.polygons) for o in mesh_objs)

    print("=" * 78)
    print(f"启林 37 栋首层社区空间（zhanguan）自动回读校验：{filepath}")
    print(
        f"场景概览：对象 {len(scene.objects)} | 网格对象 {len(mesh_objs)} | "
        f"原始多边形 {total_polys:,} | Blender {bpy.app.version_string}"
    )
    print("-" * 78)
    print(f"{'检查项':<24} {'状态':<6} 说明")
    print("-" * 78)

    all_issues: list[str] = []
    for title, ok, detail, issues in checks:
        status = "PASS" if ok else "FAIL"
        print(f"{title:<24} [{status}] {detail}")
        for msg in issues:
            print(f"    ! {msg}")
            all_issues.append(f"[{title}] {msg}")

    print("=" * 78)
    passed = sum(1 for _, ok, _, _ in checks if ok)
    print(f"校验结论：{passed}/{len(checks)} 项通过。")

    if all_issues:
        raise AssertionError(
            f"zhanguan 回读校验失败（共 {len(all_issues)} 处问题）：\n"
            + "\n".join(f"  - {item}" for item in all_issues)
        )


if __name__ == "__main__":
    run_checks()
