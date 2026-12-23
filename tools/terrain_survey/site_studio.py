# SPDX-License-Identifier: GPL-3.0-only
"""Compile or inspect a standalone selection. Use with Blender in offline mode.
This only checks references. Artwork remains in the user's local edit collection.
"""

from pathlib import Path
import argparse
import json
import sys

import bpy
from mathutils import Vector
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from studio import begin, build, COLORS, load, routes, save, sha

EDIT = "00 · 本区编辑"
BASE = ("active", "deck", "step", "supports", "water", "entity", "hump", "garage")
VIEWS = [
    ("A · 装配与路网", (*BASE, "roads", "issues")),
    ("B · 地面以下", ("garage", "active", "issues")),
    ("C · 加入屋面", (*BASE, "roof")),
    ("D · 原土层", ("r74",)),
    ("E · 试算土层", ("study",)),
    ("F · 游戏可见网格", ("visual",)),
    ("G · R74 路桥水系", ("r74", "oldRoad")),
]
KEYS = {
    "visual": ("14 · 游戏 WSP 选区", "slab"),
    "oldRoad": ("15 · R74 道路桥隧和水", "foot"),
    "active": ("01 · 当前地面含岸下开挖", "current"),
    "supports": ("02 · 独立支撑", "slab"),
    "deck": ("03 · 桥面与覆土", "deck"),
    "step": ("04 · 阶梯", "paving"),
    "water": ("05 · 水面", "water"),
    "entity": ("06 · 实体地坪与平台", "foot"),
    "garage": ("07 · 车库与坡道", "garage"),
    "hump": ("08 · 减速带", "verge"),
    "roof": ("09 · 屋面", "roof"),
    "roads": ("10 · 导线", "lane"),
    "issues": ("11 · 复查标记", "flag"),
    "r74": ("12 · R74 土层", "soil"),
    "study": ("13 · 试算土层", "soil"),
}
COLORS.update(
    garage=("车库结构", (0.307, 0.405, 0.45)),
    flag=("高差或开口", (0.81, 0.125, 0.104)),
    clearance=("净空核查", (0.946, 0.424, 0.04)),
)


def reference(a):
    site = load(a.input / "site.json")
    if site["schema"] != 1 or sha(a.input / "geometry.npz") != site["sha256"]:
        raise ValueError("check source packet")
    return site


def create(site, a):
    scene = begin("五山 · " + a.file.stem)
    for k in ["world", "lattice", "sha256"]:
        scene["wushan." + k] = site[k]
    scene["wushan.receipt"] = sha(a.input / "site.json")
    scene["wushan.bounds"] = site["bounds"]
    groups = {}
    edit = bpy.data.collections.new(EDIT)
    scene.collection.children.link(edit)

    def group(k):
        if k not in groups:
            c = bpy.data.collections.new(KEYS[k][0])
            c.hide_select = True
            scene.collection.children.link(c)
            groups[k] = c
        return groups[k]

    with np.load(a.input / "geometry.npz") as data:
        for entry in site["pieces"]:
            i, k, uid = entry["key"], entry["layer"], entry["id"]
            obj = build(
                group(k),
                uid,
                data[i + "v"],
                data[i + "f"],
                entry.get("kind", KEYS[k][1]),
                data[i + "n"] if i + "n" in data else None,
            )
            if k == "visual":
                obj["wushan.page"] = entry["page"]
                obj["wushan.chunk"] = entry["chunk"]
                obj["wushan.fragment"] = entry["first"]
                mesh = obj.data
                refs = mesh.attributes.new("sourceFace", "INT", "FACE")
                refs.data.foreach_set("value", data[i + "s"].astype("i4"))
                rgb = data[i + "c"].reshape(-1, 3)
                ink = mesh.color_attributes.new(name="WSP", type="BYTE_COLOR", domain="CORNER")
                paint = np.ones((len(rgb), 4), "f4")
                paint[:, :3] = rgb / 255.0
                ink.data.foreach_set("color_srgb", paint.ravel())
                mesh.color_attributes.active_color_index = 0
            obj["wushan.piece"] = i
            obj["wushan.host"] = uid
    for r in site["roads"]:
        lines = []
        for u, v in zip(r["samples"], r["samples"][1:]):
            if v[0] == u[0] + 1 and u[4] is not None and v[4] is not None and abs(u[4] - v[4]) < 0.55:
                lines.append(
                    [r["id"], "walk" if r["kind"] in ("steps", "path", "footway") else "lane", u[2:5], v[2:5]]
                )
        if lines:
            routes(group("roads"), r["id"], lines)
    for n, q in enumerate(site["issues"]):
        x, y, z = q["xyz"]
        points = np.array(
            [[0, 0, 0.02], [0.29, 0, 0.75], [0, 0.29, 0.75], [-0.29, 0, 0.75], [0, -0.29, 0.75], [0, 0, 1.25]]
        ) + [x, y, z]
        faces = np.array([[0, j % 4 + 1, j] for j in range(1, 5)] + [[5, j, j % 4 + 1] for j in range(1, 5)])
        o = build(
            group("issues"),
            q["note"] + " · " + q["road"] + " · " + str(q["i"]),
            points,
            faces,
            "clearance" if q["note"] == "核对净空" else "flag",
        )
        o["wushan.issue"] = n
        o["wushan.height"] = z
        o["wushan.lower"] = json.dumps(q["contacts"], ensure_ascii=False)
        o.show_in_front = True
    x, y, e, n = site["bounds"]
    size = max(e - x, n - y)
    xyz = []
    for ob in scene.objects:
        if ob.get("wushan.piece") is not None:
            xyz.append(float(ob.bound_box[0][2]))
    z = float(np.median(xyz)) if xyz else 0.0
    center = ((x + e) / 2, (y + n) / 2, z)
    scene.cursor.location = center
    for o in scene.objects:
        if o.type != "MESH" or len(o.data.color_attributes):
            continue
        mesh = o.data
        ink = mesh.color_attributes.new(name="参考色", type="BYTE_COLOR", domain="CORNER")
        color = np.asarray(mesh.materials[0].diffuse_color, "f4")
        ink.data.foreach_set("color", np.tile(color, len(mesh.loops)))
        mesh.color_attributes.active_color_index = 0
    views = [
        (name, contents)
        for name, contents in VIEWS
        if any(k in groups for k in contents) and ("oldRoad" not in contents or "oldRoad" in groups)
    ]
    for i, (name, contents) in enumerate(views):
        l = scene.view_layers.new(name) if i else scene.view_layers[0]
        l.name = name
        for k, c in groups.items():
            l.layer_collection.children[c.name].exclude = k not in contents
        l.active_layer_collection = l.layer_collection.children[EDIT]
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type != "VIEW_3D":
                continue
            sp = area.spaces.active
            sp.clip_start = 0.08
            sp.clip_end = 4000.0
            region = sp.region_3d
            region.view_perspective = "ORTHO"
            region.view_location = center
            region.view_rotation = Vector((0.19, 0.50, -1.0)).to_track_quat("-Z", "Y")
            region.view_distance = max(22.0, 0.79 * size)
            sp.shading.type = "SOLID"
            sp.shading.color_type = "VERTEX"
            sp.shading.show_cavity = True
            sp.shading.cavity_type = "WORLD"
            sp.shading.show_specular_highlight = False
            sp.overlay.show_overlays = False
    note = bpy.data.texts.new("先读我 · 单点工作包")
    note.write(
        "X 东、Y 北、Z 上，单位米。参考面按选区切片，保持校园坐标。\n"
        "仅在 00 · 本区编辑 制作新物件，另存新文件。原件改造另用 site_patch。\n"
        "A 显示装配接触面，橙标查净空，红标查开口与岸线。导线仅用于定位。\n"
        "B 隐去上盖，C 显示已登记屋面。D 和 E 只比较本地土层，不含路面与桥面。\n"
        "F 显示本版游戏的 WSP 不透明顶点色网格，不含独立加载模型、材质贴图或光照。G 为 R74 原土层与路桥水系。\n"
        "切片边缘和标记不参加导出。缺少支撑时不要补面。核对作者原件和装配版本。\n"
    )
    bpy.context.view_layer.update()
    save(a.file)


def inspect(site, a):
    bpy.ops.wm.open_mainfile(filepath=str(a.file.resolve()), load_ui=False, use_scripts=False)
    scene = bpy.context.scene
    if (
        scene.get("wushan.receipt") != sha(a.input / "site.json")
        or scene.get("wushan.lattice") != site["lattice"]
        or scene.get("wushan.world") != site["world"]
        or scene.unit_settings.system != "METRIC"
        or scene.unit_settings.scale_length != 1
    ):
        raise ValueError("wrong local frame or packet")
    if not scene.collection.children.get(EDIT):
        raise ValueError("missing edit group")
    by_key = {}
    for ob in scene.objects:
        k = ob.get("wushan.piece")
        if k is not None:
            if k in by_key:
                raise ValueError("duplicated terrain reference")
            by_key[k] = ob
    if len(site["pieces"]) != len(by_key):
        raise ValueError("reference count changed")
    with np.load(a.input / "geometry.npz") as data:
        for entry in site["pieces"]:
            key = entry["key"]
            obj = by_key[key]
            if (
                obj.type != "MESH"
                or obj.get("wushan.host") != entry["id"]
                or not np.array_equal(np.asarray(obj.matrix_world), np.eye(4))
                or obj.modifiers
                or obj.data.shape_keys
            ):
                raise ValueError("altered or moved contact source " + key)
            m = obj.data
            if key + "n" in data:
                attr = m.attributes["custom_normal"]
                n = np.empty(len(m.vertices) * 3, "<f4")
                attr.data.foreach_get("vector", n)
                if not np.array_equal(n, data[key + "n"].ravel()):
                    raise ValueError("terrain normal changed " + obj.name)
            if entry["layer"] == "visual":
                ids = np.empty(len(m.polygons), "i4")
                m.attributes["sourceFace"].data.foreach_get("value", ids)
                if not np.array_equal(ids, data[key + "s"]):
                    raise ValueError("lost source face " + obj.name)
                ink = np.empty(len(m.loops) * 4, "f4")
                m.color_attributes["WSP"].data.foreach_get("color_srgb", ink)
                if not np.array_equal(
                    (ink.reshape(-1, 4)[:, :3] * 255).round(), data[key + "c"].reshape(-1, 3)
                ):
                    raise ValueError("color difference " + obj.name)
            p = np.empty(len(m.vertices) * 3, "<f4")
            t = np.empty(len(m.loops), "<i4")
            m.vertices.foreach_get("co", p)
            m.loops.foreach_get("vertex_index", t)
            if (
                not np.array_equal(p, data[key + "v"].ravel())
                or not np.array_equal(t, data[key + "f"].ravel())
                or len(m.polygons) * 3 != len(t)
            ):
                raise ValueError("edited reference mesh " + obj.name)
    added = []
    anchors = []
    for o in scene.collection.children[EDIT].all_objects:
        if o.get("wushan.piece") is not None:
            raise ValueError("reference in edit group")
        if o.type == "EMPTY" and o.get("wushan.anchor"):
            point = dict(name=o.name, role=str(o["wushan.anchor"]), xyz=list(o.matrix_world.translation))
            if o.get("wushan.host"):
                point["host"] = str(o["wushan.host"])
            anchors.append(point)
        if o.type == "MESH":
            corners = np.array([o.matrix_world @ Vector(p) for p in o.bound_box])
            added.append(dict(name=o.name, min=corners.min(0).tolist(), max=corners.max(0).tolist()))
    record = dict(
        file=a.file.name,
        sha256=sha(a.file),
        verified=len(by_key),
        libraries=len(bpy.data.libraries),
        edits=added,
        anchors=anchors,
        bounds=site["bounds"],
        tiles=list(site["edges"]),
        issues=len(site["issues"]),
        roads=len(site["roads"]),
        faces=site["faces"],
        world=site["world"],
        lattice=site["lattice"],
    )
    print(a.file.name, len(by_key), "reference objects", len(added), "edit meshes")
    with a.receipt.open("x", encoding="utf8") as f:
        json.dump(record, f, indent=1, ensure_ascii=False)


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("action", choices=["create", "check"])
    for k in ["input", "file", "receipt"]:
        cli.add_argument(k, type=Path)
    a = cli.parse_args(sys.argv[sys.argv.index("--") + 1 :])
    if a.receipt.exists() or a.receipt.resolve() == a.file.resolve():
        raise FileExistsError("use a separate new receipt")
    data = reference(a)
    if a.action == "create":
        create(data, a)
    inspect(data, a)
