# SPDX-License-Identifier: GPL-3.0-only
"""R79 · 泰山。只装配建筑及局部灯光，沿用校园地形、车道、绿化和车辆。"""
from contextlib import contextmanager
from importlib import import_module
from pathlib import Path
import sys

import bpy
from mathutils.bvhtree import BVHTree
import numpy as np

HERE = Path(__file__).resolve().parents[1] / "taishan"
RETIRED = (
    "教学科研楼 ｜ 205502513",
    "屋面25 ｜ 教学科研楼 ｜ 205502513",
    "检修层 ｜ 205502513",
    "窗内24 / 遮光与内衬 · 教学科研楼 ｜ 205502513",
    "泰山 · 泳池 205495148",
    "泰山 · 泳池 205495155",
    "泰山 · 泳池铺装",
    "泰山 · 西看台",
)
SHOTS = {
    "maker18": {
        "front_clear": "创客空间 · 西立面",
        "entry_close": "创客空间 · 门廊",
        "tower_close": "创客空间 · 塔楼",
    },
    "eastpool": {
        "se_aerial": "东区游泳场 · 双池",
        "south_blocks": "东区游泳场 · 出发台",
        "grandstand_hero": "更衣室看台 · 滨池侧",
        "portal_close": "更衣室看台 · 中央入口",
    },
    "weststand": {
        "hero_271": "东区运动场 · 西看台",
        "track_front": "东区运动场 · 跑道侧",
        "arch_underside": "东区运动场 · 主拱下方",
    },
    # TS-013 is a separate north-side field package. Its camera names are read
    # from the package so adding a view does not require changing the assembler.
    "northfield": {},
}


@contextmanager
def _module(name):
    # Each standalone package expects its own config, materials, geom, etc.
    folder = HERE / name
    names = {p.stem for p in folder.glob("*.py")}
    before = sys.path[:]
    previous = {k: sys.modules.pop(k) for k in names if k in sys.modules}
    try:
        sys.path.insert(0, str(folder))
        yield import_module("build")
    finally:
        sys.path[:] = before
        for key in names:
            sys.modules.pop(key, None)
        sys.modules.update(previous)


def _ground_bvh(terrain):
    """Clip to both probe sites before creating the triangle BVH."""
    mesh = terrain.data
    vertices = np.empty((len(mesh.vertices), 3), np.float32)
    mesh.vertices.foreach_get("co", vertices.ravel())
    if not terrain.matrix_world.is_identity:
        transform = np.asarray(terrain.matrix_world)
        vertices = vertices @ transform[:3, :3].T + transform[:3, 3]
    x, y = vertices[:, 0], vertices[:, 1]
    use = ((665 < x) & (x < 753) & (-488 < y) & (y < -370)) | (
        (1030 < x) & (x < 1162) & (-710 < y) & (y < -624)
    )
    triangles = np.empty((len(mesh.loop_triangles), 3), np.int32)
    mesh.loop_triangles.foreach_get("vertices", triangles.ravel())
    selected = triangles[use[triangles].all(axis=1)]
    indices, faces = np.unique(selected.ravel(), return_inverse=True)
    return BVHTree.FromPolygons(vertices[indices].tolist(), faces.reshape(-1, 3).tolist(),
                                all_triangles=True)


def _assemble(parent, ground):
    checks, views = {}, []
    for package, shots in SHOTS.items():
        with _module(package) as builder:
            if package == "northfield":
                # TS-013 is a light-weight field package with a direct geometry
                # entry point. It deliberately leaves the existing OSM courts
                # and their collision surfaces in place.
                north_root = bpy.data.collections.new("TS13 · 东区运动场北侧设施")
                parent.children.link(north_root)
                root = builder.build_geometry(north_root)
                verify_mod = import_module("verify")
            else:
                root = builder.install_geometry(parent)
                verify_mod = builder.verify_mod
            bpy.context.view_layer.update()
            if package in ("weststand", "northfield"):
                checks[package] = verify_mod.run_checks(root)
            else:
                checks[package] = verify_mod.run_checks(
                    root, check_terrain=ground is not None, ground_bvh=ground
                )
            shot_map = shots or {
                key: f"东区运动场北侧 · {key}" for key in builder.C.CAMERAS
            }
            for key, label in shot_map.items():
                eye, target, lens = builder.C.CAMERAS[key]
                views.append([f"ts_{package}_{key}", label, list(eye), list(target), lens])
    return checks, views


def install(parent):
    objects = bpy.context.scene.objects
    old = [objects[name] for name in RETIRED]
    for name in (
        "TS18 · 创新创业学院与创客空间",
        "TS09_10 · 东区游泳场与更衣室看台",
        "TS08 · 东区运动场西看台",
        "TS13 · 东区运动场北侧设施",
    ):
        if bpy.data.collections.get(name):
            raise RuntimeError(f"泰山模块已装配 {name}")
    matches = [ob for ob in objects if ob.type == "MESH" and not ob.hide_render
               and "五山地貌 · DSM 滤波与场坪修正" in ob.name]
    if len(matches) != 1:
        raise RuntimeError(f"应有一个可见的校园地形，找到 {[ob.name for ob in matches]}")
    ground = _ground_bvh(matches[0])
    checks, views = _assemble(parent, ground)
    for ob in old:
        ob.hide_viewport = ob.hide_render = True
    return {
        "sites": ["TS-012", "TS-009", "TS-010", "TS-008", "TS-013"],
        "hidden": list(RETIRED),
        "views": views,
        "checks": checks,
    }
