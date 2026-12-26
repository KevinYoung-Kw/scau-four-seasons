# SPDX-License-Identifier: GPL-3.0-only
"""泰山 · 紫荆桥东引道沿街精修（zijing_east）总装与复建入口。

支持两种运行模式：
  1. 独立空场景复建（带基础日光天空与参考路面）：
     blender --factory-startup -b --python-exit-code 1 -P build.py -- <out_dir> --overwrite
  2. 上下文装配（隐藏旧泳池覆盖体、按 XY 框局部裁面旧合并网格、可选装入 eastpool/weststand 邻域）：
     blender --factory-startup -b --python-exit-code 1 -P build.py -- \
       --context <base.blend> --out <out.blend> --overwrite [--with-neighbors | --no-neighbors] [--slope-exp]

同时对外暴露 `install_geometry(parent=None) -> bpy.types.Collection`，
兼容 `integration79/taishan79.py` 的隔离导入约定。
"""
from __future__ import annotations

import argparse
from contextlib import contextmanager
import importlib
import json
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector
import numpy as np

_HERE = Path(__file__).resolve().parent
if __package__:
    from . import config as C
    from . import foliage
    from . import hardscape
    from . import materials
    from . import street_furniture
    from . import verify as verify_mod
else:
    _PKG_PARENT = str(_HERE.parent)
    if _PKG_PARENT not in sys.path:
        sys.path.insert(0, _PKG_PARENT)
    _PKG_NAME = _HERE.name
    C = importlib.import_module(f"{_PKG_NAME}.config")
    materials = importlib.import_module(f"{_PKG_NAME}.materials")
    hardscape = importlib.import_module(f"{_PKG_NAME}.hardscape")
    street_furniture = importlib.import_module(f"{_PKG_NAME}.street_furniture")
    foliage = importlib.import_module(f"{_PKG_NAME}.foliage")
    verify_mod = importlib.import_module(f"{_PKG_NAME}.verify")

ROOT_COL_NAME = C.COLLECTION_NAME
EASTPOOL_COL_NAME = "TS09_10 · 东区游泳场与更衣室看台"
WESTSTAND_COL_NAME = "TS08 · 东区运动场西看台"
ZIJING_BRIDGE_COL_NAME = "紫荆桥 · 实拍精修"
CAM_COL_NAME = "TS_ZE · 核验机位"
REF_COL_NAME = "TS_ZE · 独立预览参考"


@contextmanager
def _neighbor_module(name: str):
    """隔离导入同级建筑包（eastpool / weststand），避免顶层模块名冲突。"""
    folder = _HERE.parent / name
    if not folder.is_dir():
        raise FileNotFoundError(f"未找到邻域模块目录: {folder}")
    names = {p.stem for p in folder.glob("*.py")}
    before = sys.path[:]
    previous = {k: sys.modules.pop(k) for k in names if k in sys.modules}
    try:
        sys.path.insert(0, str(folder))
        yield importlib.import_module("build")
    finally:
        sys.path[:] = before
        for key in names:
            sys.modules.pop(key, None)
        sys.modules.update(previous)


def _clear_collection_tree(col: bpy.types.Collection) -> None:
    for ob in list(col.all_objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for ch in list(col.children):
        _clear_collection_tree(ch)
        bpy.data.collections.remove(ch)


def install_geometry(parent: bpy.types.Collection | None = None) -> bpy.types.Collection:
    """在指定父集合下清空并重建紫荆桥东引道沿街精修全部几何体。"""
    if parent is None:
        parent = bpy.context.scene.collection

    old = bpy.data.collections.get(C.COLLECTION_NAME)
    if old is not None:
        _clear_collection_tree(old)
        bpy.data.collections.remove(old)

    root = bpy.data.collections.new(C.COLLECTION_NAME)
    parent.children.link(root)

    sub_hard = bpy.data.collections.new("01 · 硬景与高低落差")
    sub_sf = bpy.data.collections.new("02 · 龙门架与道路设施")
    sub_fol = bpy.data.collections.new("03 · 行道树与山坡林荫")
    root.children.link(sub_hard)
    root.children.link(sub_sf)
    root.children.link(sub_fol)

    mats = materials.get_materials()
    hard_objs = hardscape.build_hardscape(sub_hard, mats)
    sf_objs = street_furniture.build_street_furniture(sub_sf, mats)
    fol_objs = foliage.build_foliage(sub_fol, mats)

    print(
        f"[build] Installed {C.COLLECTION_NAME}: "
        f"hardscape={len(hard_objs)}, street_furniture={len(sf_objs)}, foliage={len(fol_objs)}",
        flush=True,
    )
    return root


def _add_camera(col: bpy.types.Collection, key: str, eye, target, lens: float) -> bpy.types.Object:
    cam_data = bpy.data.cameras.new(f"Cam_{key}")
    cam_data.lens = float(lens)
    cam_data.sensor_width = 36.0
    cam_data.sensor_fit = "HORIZONTAL"
    cam_data.clip_start = 0.15
    cam_data.clip_end = 1500.0
    cam_obj = bpy.data.objects.new(f"Cam_{key}", cam_data)
    col.objects.link(cam_obj)
    cam_obj.location = Vector(eye)
    direction = Vector(target) - Vector(eye)
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    return cam_obj


def _install_cameras(scene: bpy.types.Scene) -> None:
    old = bpy.data.collections.get(CAM_COL_NAME)
    if old is not None:
        _clear_collection_tree(old)
        bpy.data.collections.remove(old)
    cam_col = bpy.data.collections.new(CAM_COL_NAME)
    scene.collection.children.link(cam_col)
    for key, (eye, target, lens) in C.CAMERAS.items():
        _add_camera(cam_col, key, eye, target, lens)
    first = bpy.data.objects.get("Cam_overview_se")
    if first is not None:
        scene.camera = first


def _hide_retired_objects(hide_weststand: bool = False) -> list[str]:
    hidden: list[str] = []
    targets = list(C.RETIRED_OBJECTS)
    if hide_weststand:
        targets.append("泰山 · 西看台")
    for name in targets:
        ob = bpy.data.objects.get(name)
        if ob is not None:
            ob.hide_viewport = True
            ob.hide_render = True
            hidden.append(name)
    print(f"[build] Hidden retired objects: {hidden}", flush=True)
    return hidden


def _collect_zijing_bridge_objects() -> set[str]:
    zj_col = bpy.data.collections.get(ZIJING_BRIDGE_COL_NAME)
    if zj_col is None:
        return set()
    return {ob.name for ob in zj_col.all_objects}


def _prune_faces_by_xy() -> dict[str, dict[str, int]]:
    """对全局合并网格做精确世界坐标 XY 局部裁面，保留全校其余区域并严禁触碰紫荆桥。"""
    protected = _collect_zijing_bridge_objects()
    stats: dict[str, dict[str, int]] = {}

    for spec in C.PRUNE_BOXES:
        name = spec["object"]
        x0, x1, y0, y1 = (float(v) for v in spec["bbox_xy"])
        ob = bpy.data.objects.get(name)
        if ob is None or ob.type != "MESH":
            print(f"[prune] Skip missing or non-mesh: {name}", flush=True)
            stats[name] = {"deleted_faces": 0, "remaining_faces": -1}
            continue
        if ob.name in protected or ob.name.startswith("ZJ."):
            raise RuntimeError(f"安全阻断：禁止裁剪紫荆桥对象 {ob.name}")

        # 单用户拷贝 mesh，避免误伤共享相同 datablock 的其他对象
        if ob.data.users > 1:
            ob.data = ob.data.copy()

        mw = ob.matrix_world
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        bm.verts.ensure_lookup_table()
        bm.faces.ensure_lookup_table()

        inside_v = [False] * len(bm.verts)
        for v in bm.verts:
            wv = mw @ v.co
            if x0 <= wv.x <= x1 and y0 <= wv.y <= y1:
                inside_v[v.index] = True

        del_faces = [
            f for f in bm.faces
            if all(inside_v[v.index] for v in f.verts)
        ]
        n_del = len(del_faces)
        if del_faces:
            bmesh.ops.delete(bm, geom=del_faces, context="FACES")
            loose_v = [v for v in bm.verts if not v.link_faces]
            if loose_v:
                bmesh.ops.delete(bm, geom=loose_v, context="VERTS")
            bm.to_mesh(ob.data)
            ob.data.update()

        rem = len(bm.faces)
        bm.free()
        stats[name] = {"deleted_faces": n_del, "remaining_faces": rem}
        print(
            f"[prune] {name}: deleted={n_del} faces in xy=[{x0},{x1},{y0},{y1}], remaining={rem}",
            flush=True,
        )
    return stats


def _install_neighbors(parent: bpy.types.Collection) -> list[str]:
    """按 taishan79.py 隔离导入方式装入 eastpool 与 weststand（若集合尚未存在）。"""
    installed: list[str] = []
    specs = (
        ("eastpool", EASTPOOL_COL_NAME),
        ("weststand", WESTSTAND_COL_NAME),
    )
    for pkg, col_name in specs:
        if bpy.data.collections.get(col_name) is not None:
            print(f"[neighbors] Already present, skip: {col_name}", flush=True)
            continue
        with _neighbor_module(pkg) as builder:
            builder.install_geometry(parent)
            bpy.context.view_layer.update()
        installed.append(pkg)
        print(f"[neighbors] Installed {pkg} -> {col_name}", flush=True)
    return installed


def _slope_exp_delta_z(x: np.ndarray) -> np.ndarray:
    """C1 平滑桥口纵坡试验偏移：X=562 处 0.0 m，X<=510 处 -0.75 m，全程连续无台阶。"""
    t = np.clip((562.0 - x) / (562.0 - 510.0), 0.0, 1.0)
    return -0.75 * (t * t * (3.0 - 2.0 * t))


def _apply_slope_exp(ze_root: bpy.types.Collection) -> dict[str, int]:
    """仅限本地试验副本：对 X<562 的紫荆桥桥面/精修构件及衔接路面做 C1 垂向试调。"""
    targets: dict[str, bpy.types.Object] = {}
    zj_col = bpy.data.collections.get(ZIJING_BRIDGE_COL_NAME)
    if zj_col is not None:
        for ob in zj_col.all_objects:
            if ob.type == "MESH":
                targets[ob.name] = ob
    road_ob = bpy.data.objects.get("校园车行道")
    if road_ob is not None and road_ob.type == "MESH":
        targets[road_ob.name] = road_ob
    # 对齐紫荆桥东头与东引道 X∈[556,562] 的衔接构件，消除 2.6 cm 微缝
    for ob in ze_root.all_objects:
        if ob.type == "MESH":
            targets[ob.name] = ob

    deformed_objs = 0
    deformed_verts = 0
    min_dz = 0.0

    for ob in targets.values():
        me = ob.data
        n_v = len(me.vertices)
        if n_v == 0:
            continue
        mw = np.asarray(ob.matrix_world, dtype=np.float64)
        coords = np.empty(n_v * 3, dtype=np.float32)
        me.vertices.foreach_get("co", coords)
        pts_l = coords.reshape(n_v, 3).astype(np.float64)
        pts_w = pts_l @ mw[:3, :3].T + mw[:3, 3]
        mask = pts_w[:, 0] < 562.0
        if not np.any(mask):
            continue

        if me.users > 1:
            ob.data = me.copy()
            me = ob.data

        dz = _slope_exp_delta_z(pts_w[mask, 0])
        pts_w[mask, 2] += dz
        mw_inv = np.asarray(ob.matrix_world.inverted(), dtype=np.float64)
        new_l = pts_w @ mw_inv[:3, :3].T + mw_inv[:3, 3]
        me.vertices.foreach_set("co", new_l.astype(np.float32).ravel())
        me.update()

        deformed_objs += 1
        deformed_verts += int(mask.sum())
        min_dz = min(min_dz, float(dz.min()))

    print(
        f"[slope-exp] Deformed objects={deformed_objs}, verts={deformed_verts}, "
        f"min_dz={min_dz:.4f} m (X=562->0.0, X<=510->-0.75)",
        flush=True,
    )
    return {
        "deformedObjects": deformed_objs,
        "deformedVertices": deformed_verts,
        "minDeltaZ": round(min_dz, 4),
    }


def _make_simple_mat(name: str, rgba: tuple[float, float, float, float], roughness: float) -> bpy.types.Material:
    mat = bpy.data.materials.get(name)
    if mat is None:
        mat = bpy.data.materials.new(name)
    if mat.node_tree is None:
        mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = rgba
    bsdf.inputs["Roughness"].default_value = roughness
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def _build_standalone_reference(scene: bpy.types.Scene) -> None:
    """独立空场景中补建简易沥青车行道参考条与远端草坡底托，方便离线预览。"""
    old = bpy.data.collections.get(REF_COL_NAME)
    if old is not None:
        _clear_collection_tree(old)
        bpy.data.collections.remove(old)
    ref_col = bpy.data.collections.new(REF_COL_NAME)
    scene.collection.children.link(ref_col)

    mat_asphalt = _make_simple_mat("ZE_Ref_Asphalt", (0.085, 0.088, 0.092, 1.0), 0.86)
    mat_ground = _make_simple_mat("ZE_Ref_Ground", (0.075, 0.095, 0.055, 1.0), 0.94)

    xs = [float(x) for x in range(554, 788, 2)]
    bm = bmesh.new()
    rows = []
    for x in xs:
        ys = C.kerb_south_y(x) - 0.15
        yc = C.road_center_y(x)
        yn = C.kerb_north_y(x) + 0.15
        rows.append((
            bm.verts.new((x, ys, C.road_z(x, ys) - 0.004)),
            bm.verts.new((x, yc, C.road_z(x, yc) - 0.004)),
            bm.verts.new((x, yn, C.road_z(x, yn) - 0.004)),
        ))
    for i in range(len(rows) - 1):
        a0, a1, a2 = rows[i]
        b0, b1, b2 = rows[i + 1]
        bm.faces.new((a0, b0, b1, a1))
        bm.faces.new((a1, b1, b2, a2))
    me = bpy.data.meshes.new("ZE_Ref_RoadStrip")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat_asphalt)
    ob = bpy.data.objects.new("ZE_Ref_RoadStrip", me)
    ref_col.objects.link(ob)

    # 简易底层地托，防独立预览悬空穿帮
    bm_g = bmesh.new()
    g_rows = []
    for x in range(546, 798, 6):
        xf = float(x)
        zs = C.south_ground_z(xf, 18.0) - 0.35
        zn = C.north_ground_z(xf, 12.0) - 0.35
        zm = C.road_z(xf) - 0.65
        g_rows.append((
            bm_g.verts.new((xf, -520.0, zs)),
            bm_g.verts.new((xf, -481.0, zm)),
            bm_g.verts.new((xf, -445.0, zn)),
        ))
    for i in range(len(g_rows) - 1):
        a0, a1, a2 = g_rows[i]
        b0, b1, b2 = g_rows[i + 1]
        bm_g.faces.new((a0, b0, b1, a1))
        bm_g.faces.new((a1, b1, b2, a2))
    me_g = bpy.data.meshes.new("ZE_Ref_GroundApron")
    bm_g.to_mesh(me_g)
    bm_g.free()
    me_g.materials.append(mat_ground)
    ob_g = bpy.data.objects.new("ZE_Ref_GroundApron", me_g)
    ref_col.objects.link(ob_g)


def _setup_standalone_world(scene: bpy.types.Scene) -> None:
    world = bpy.data.worlds.new("ZE_Standalone_Daylight")
    scene.world = world
    if world.node_tree is None:
        world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    sky = nt.nodes.new("ShaderNodeTexSky")
    items = {e.identifier for e in sky.bl_rna.properties["sky_type"].enum_items}
    sky.sky_type = "NISHITA" if "NISHITA" in items else "MULTIPLE_SCATTERING"
    sky.sun_disc = True
    sky.sun_elevation = math.radians(38.0)
    sky.sun_rotation = math.radians(305.0)
    sky.air_density = 1.15
    if hasattr(sky, "aerosol_density"):
        sky.aerosol_density = 1.15
    elif hasattr(sky, "dust_density"):
        sky.dust_density = 1.15
    sky.ozone_density = 1.50
    bg.inputs["Strength"].default_value = 0.35
    nt.links.new(sky.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    scene.render.engine = "CYCLES"
    scene.cycles.samples = 32
    scene.cycles.use_denoising = True
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.view_settings.exposure = -0.75


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser(description="构建并装配紫荆桥东引道 zijing_east")
    ap.add_argument("out_dir", nargs="?", help="独立空场景输出目录")
    ap.add_argument("--context", type=Path, help="底本上下文 .blend 路径")
    ap.add_argument("--out", type=Path, help="输出 .blend 路径")
    ap.add_argument("--overwrite", action="store_true", help="允许覆盖已有输出 .blend")
    ap.add_argument(
        "--neighbors",
        dest="with_neighbors",
        action=argparse.BooleanOptionalAction,
        default=None,
        help="控制 --context 模式下是否同步装入 eastpool 与 weststand（默认开启）",
    )
    ap.add_argument(
        "--with-neighbors",
        dest="with_neighbors",
        action="store_true",
        help="在 --context 模式下同步装入 eastpool 与 weststand",
    )
    ap.add_argument(
        "--slope-exp",
        action="store_true",
        help="仅限本地试验副本：对 X<562 紫荆桥桥面做平滑 C1 垂向试调",
    )
    ap.add_argument("--verify-out", type=Path, help="可选：保存校验 JSON 报告路径")
    args = ap.parse_args(argv)

    is_context = args.context is not None
    with_neighbors = is_context if args.with_neighbors is None else bool(args.with_neighbors)

    if is_context:
        bpy.ops.wm.open_mainfile(filepath=str(args.context.resolve()))
        target = (args.out or args.context.parent / "zijing_east_context.blend").resolve()
    else:
        if not args.out_dir:
            raise SystemExit("请指定独立输出目录，或传 --context <base.blend> --out <out.blend>")
        out_dir = Path(args.out_dir).resolve()
        out_dir.mkdir(parents=True, exist_ok=True)
        target = (args.out or (out_dir / "taishan-zijing-east.blend")).resolve()
        bpy.ops.wm.read_factory_settings(use_empty=True)
        _setup_standalone_world(bpy.context.scene)

    if target.exists() and not args.overwrite:
        raise FileExistsError(f"目标文件已存在（加 --overwrite 覆盖）: {target}")

    scene = bpy.context.scene
    if is_context:
        _hide_retired_objects(hide_weststand=with_neighbors)
        _prune_faces_by_xy()
        if with_neighbors:
            _install_neighbors(scene.collection)
    else:
        _build_standalone_reference(scene)

    root = install_geometry(scene.collection)
    _install_cameras(scene)
    bpy.context.view_layer.update()

    if args.slope_exp:
        if not is_context:
            raise SystemExit("--slope-exp 仅用于 --context 上下文试验副本")
        _apply_slope_exp(root)
        bpy.context.view_layer.update()

    report = verify_mod.run_checks(root, check_terrain=is_context)
    report_json = json.dumps(report, ensure_ascii=False, indent=2)
    print(report_json, flush=True)
    if args.verify_out is not None:
        v_out = args.verify_out.resolve()
        v_out.parent.mkdir(parents=True, exist_ok=True)
        v_out.write_text(report_json + "\n", encoding="utf-8", newline="\n")
    elif not is_context:
        v_out = target.parent / "verify_standalone.json"
        v_out.write_text(report_json + "\n", encoding="utf-8", newline="\n")

    if not report["ok"]:
        raise RuntimeError(f"zijing_east 校验未通过: {report['failures']}")

    target.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(target), compress=True)
    print("SAVED", target, flush=True)


if __name__ == "__main__":
    main()
