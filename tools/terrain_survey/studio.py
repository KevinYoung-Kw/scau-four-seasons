# SPDX-License-Identifier: GPL-3.0-only
"""Blender in background mode. Compile the shared terrain and small linked studios."""

import argparse
import hashlib
import json
import os
import re
from pathlib import Path
import sys

import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from lattice import sample, topology, digest

TITLES = dict(
    soil="地表 · 两版共用",
    base="原地表 · R74",
    trial="旧图地形 · 试算",
    road="R74 · 道路桥隧和水",
    live="装配 · 接触层",
    route="装配 · 路网参考线",
    native="原生建筑 · 定位参考",
    hold="原生建筑 · 待核高程",
)
LAYERS = [
    ("A · 旧图试算", ("soil", "trial", "road", "native")),
    ("B · R74 对照", ("soil", "base", "road", "native")),
    ("C · 游戏支撑", ("live", "route")),
    ("D · 建筑锚点复查", ("soil", "base", "road", "native", "hold")),
]
COLORS = {
    "soil": ("山岗", (0.308, 0.474, 0.297)),
    "drive": ("车行", (0.145, 0.171, 0.18)),
    "paving": ("广场", (0.59, 0.54, 0.43)),
    "foot": ("步道", (0.79, 0.635, 0.404)),
    "verge": ("路缘", (0.55, 0.535, 0.46)),
    "water": ("水体", (0.036, 0.339, 0.47)),
    "span": ("桥隧", (0.46, 0.331, 0.211)),
    "current": ("现行地表", (0.26, 0.378, 0.345)),
    "roof": ("屋顶支撑", (0.411, 0.516, 0.636)),
    "slab": ("场地支撑", (0.611, 0.571, 0.46)),
    "deck": ("独立路面", (0.234, 0.29, 0.33)),
    "lane": ("路网中线", (0.97, 0.51, 0.037)),
    "walk": ("步行中线", (0.98, 0.852, 0.57)),
}
ALIASES = dict(edrive="verge", everge="verge", efoot="verge", portal="span")
MATS = {}


def load(p):
    return json.loads(Path(p).read_text(encoding="utf8"))


def sha(p):
    with Path(p).open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def begin(title):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATS.clear()
    scene = bpy.context.scene
    scene.name = title
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1
    scene.render.engine = "BLENDER_WORKBENCH"
    bpy.context.preferences.filepaths.save_version = 0
    return scene


def material(k):
    k = ALIASES.get(k, k)
    if k not in MATS:
        title, rgb = COLORS[k]
        mat = bpy.data.materials.new("地形参考 · " + title)
        mat.diffuse_color = (*rgb, 1.0)
        mat.roughness = 0.86
        MATS[k] = mat
    return MATS[k]


def build(group, title, p, t, finish, normals=None):
    if len(t) < 1 or not np.isfinite(p).all() or t.min() < 0 or t.max() >= len(p):
        raise ValueError(title)
    m = bpy.data.meshes.new(title)
    m.vertices.add(len(p))
    m.vertices.foreach_set("co", np.ascontiguousarray(p, dtype="f4").ravel())
    m.loops.add(t.size)
    m.loops.foreach_set("vertex_index", np.ascontiguousarray(t, dtype="i4").ravel())
    m.polygons.add(len(t))
    m.polygons.foreach_set("loop_start", np.arange(0, t.size, 3, dtype="i4"))
    if normals is not None:
        m.polygons.foreach_set("use_smooth", np.ones(len(t), dtype=bool))
    m.materials.append(material(finish))
    m.update(calc_edges=True)
    if normals is not None:
        # The compact corner representation encodes relative to each
        # triangle fan; its small-angle dead band can differ across a cut.
        # Blender 5.2 respects the absolute point-vector representation.
        normal_attr = m.attributes.new("custom_normal", "FLOAT_VECTOR", "POINT")
        normal_attr.data.foreach_set("vector", np.ascontiguousarray(normals, dtype="f4").ravel())
        m.update()
        if not m.has_custom_normals:
            raise ValueError("use Blender with absolute point normals")
    obj = bpy.data.objects.new(title, m)
    obj["wushan.source"] = finish
    obj.hide_select = True
    group.objects.link(obj)
    return obj


def routes(c, token, lines):
    # Survey marks only, never a drive surface. Use a small width for
    # legibility in a local authoring view. Unknown contacts were omitted.
    for k, w in [("lane", 0.22), ("walk", 0.13)]:
        a = [(x, y) for _, kind, x, y in lines if kind == k]
        if not a:
            continue
        u, v = np.array(a).transpose(1, 0, 2)
        off = v - u
        n = np.c_[-off[:, 1], off[:, 0], np.zeros(len(v))]
        n = n / np.maximum(1e-6, np.linalg.norm(n, axis=1))[:, None] * w
        p = np.vstack([u - n, v - n, u + n, v + n])
        p[:, 2] += 0.035
        i = np.arange(len(u))
        t = np.r_[np.c_[i, i + len(u), i + len(u) * 2], np.c_[i + len(u), i + len(u) * 3, i + len(u) * 2]]
        obj = build(c, "查线 · " + k + " · " + token, p, t, k)
        obj.hide_render = True


def setup(scene, groups, center, size, local=False):
    edit = None
    if local:
        edit = bpy.data.collections.new("00 · 本区编辑")
        scene.collection.children.link(edit)
    for i, (key, c) in enumerate(groups.items(), 1):
        c.hide_select = True
        scene.collection.children.link(c)
    for i, (name, visible) in enumerate(LAYERS if local else LAYERS[:3]):
        if i:
            layer = scene.view_layers.new(name)
        else:
            layer = scene.view_layers[0]
            layer.name = name
        for key, c in groups.items():
            if key not in visible:
                layer.layer_collection.children[c.name].exclude = True
        if edit:
            layer.active_layer_collection = layer.layer_collection.children[edit.name]
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type != "VIEW_3D":
                continue
            view = area.spaces.active
            view.clip_start = 0.1
            view.clip_end = 12000
            region = view.region_3d
            region.view_perspective = "ORTHO"
            region.view_rotation = Vector((-0.20, 0.49, -1.0)).to_track_quat("-Z", "Y")
            region.view_distance = max(30.0, size)
            region.view_location = (*center, 5.0)
            view.shading.type = "SOLID"
            view.shading.color_type = "MATERIAL"
            view.shading.light = "STUDIO"
            view.shading.show_specular_highlight = False
            view.shading.show_cavity = True
            view.shading.cavity_type = "WORLD"
            view.shading.curvature_ridge_factor = 1.2
            view.shading.curvature_valley_factor = 1.0
            view.overlay.show_overlays = False
    scene.cursor.location = (*center, 0.0)
    scene["wushan.frame"] = "X 东 Y 北 Z 上，米。A 旧图试算，B 原土层，C 线上版本接触参考。"
    how = bpy.data.texts.new("先读我 · 地形参考")
    how.write(
        "A、B 层的道路和桥面沿用 R74。C 层显示游戏装配支撑以便对照。\n"
        "切换右上角视图层查看。路网色线仅供定位，不能导出为通行面。\n"
        "Z 不含绝对高程。旧图试算未做现状测量，图面不能直接决定门槛。\n"
        "分区中仅把新增内容放入 00 · 本区编辑。用另存为保留链接，禁止对共享底本应用位移。\n"
        "D 层多显示待核高程的建筑。树根调整单另存，不在本文件中落树。\n"
    )
    bpy.context.view_layer.update()


def save(file):
    if file.exists():
        raise FileExistsError(file)
    file.parent.mkdir(parents=True, exist_ok=True)
    result = bpy.ops.wm.save_as_mainfile(filepath=str(file.resolve()), relative_remap=False, compress=True)
    if "FINISHED" not in result:
        raise RuntimeError(str(result))
    print("saved", file.name, file.stat().st_size, flush=True)


def master(a):
    scene = begin("五山 · 共用地形 · 旧图试算")
    pack = load(a.buffers / "groups.json")
    book = load(a.layout)
    if sha(a.layout) != pack["layout"] or sha(a.grid) != book["lattice"]:
        raise ValueError("layout / geometry mismatch")
    parents = {
        k: bpy.data.collections.new(TITLES[k]) for k in ["soil", "base", "trial", "road", "live", "route"]
    }
    index = {k: {} for k in parents}

    def group(k, token):
        if token not in index[k]:
            u = bpy.data.collections.new(k + " " + token)
            u["wushan.tile"] = token
            u["wushan.role"] = k
            parents[k].children.link(u)
            index[k][token] = u.name
        return bpy.data.collections[index[k][token]]

    with np.load(a.grid) as f:
        bed = f["bed"]
        candidate = bed + f["delta"].astype("f4") * 0.001
    for token, info in book["tiles"].items():
        shared = info["original"] == info["trial"]
        for key, array, field in (
            [("soil", bed, "original")]
            if shared
            else [("base", bed, "original"), ("trial", candidate, "trial")]
        ):
            p, n = sample(array, info["tx"], info["ty"])
            if digest(p, n) != info[field]:
                raise ValueError("terrain changed " + token)
            obj = build(group(key, token), TITLES[key] + " · " + token, p, topology()[1], "soil", n)
            obj["wushan.hash"] = info[field]
    print("ground ready", len(bpy.data.objects), flush=True)
    used = sorted(set(i for s in pack["attach"].values() for i in s))
    for j, token in enumerate(used):
        if not re.fullmatch(r"X[+-][0-9]+Y[+-][0-9]+", token):
            raise ValueError("invalid piece name")
        if token in pack["groups"]:
            with np.load(a.buffers / (token + ".npz")) as f:
                for r in pack["groups"][token]:
                    k = r["kind"]
                    label = r["key"]
                    cat = "live" if k in ["slab", "deck", "current", "roof"] else "road"
                    obj = build(
                        group(cat, token), r["source"] + " · " + token, f[label + "p"], f[label + "t"], k
                    )
                    obj["wushan.source"] = r["source"]
        lines = pack["paths"].get(token)
        if lines:
            routes(group("route", token), token, lines)
        if not j % 75:
            print("context", j, len(bpy.data.objects), flush=True)
    setup(scene, parents, (0, 140), 2130)
    scene["wushan.lattice"] = book["lattice"]
    scene["wushan.world"] = book["runtime"]["world"]
    save(a.output)
    info = dict(
        groups=index,
        attach=pack["attach"],
        layout=sha(a.layout),
        terrain=sha(a.output),
        lattice=book["lattice"],
        objects=len(scene.objects),
    )
    with a.output.with_suffix(".json").open("x", encoding="utf8") as f:
        json.dump(info, f, ensure_ascii=False, indent=1)


def link(file, selected, parents, origins):
    if not selected:
        return
    with bpy.data.libraries.load(str(file.resolve()), link=True) as (avail, req):
        absent = set(selected) - set(avail.collections)
        if absent:
            raise ValueError(absent)
        req.collections = list(selected)
    libs = set()
    for col in req.collections:
        group = selected[col.name]
        if group not in parents:
            parents[group] = bpy.data.collections.new(TITLES[group])
        parents[group].children.link(col)
        libs.add(col.library)
    for lib in libs:
        origins[lib] = file.resolve()


def studios(a):
    book = load(a.layout)
    catalog = load(a.master.with_suffix(".json"))
    if sha(a.layout) != catalog["layout"] or sha(a.master) != catalog["terrain"]:
        raise ValueError("master changed")
    if a.native and sha(a.native.with_name("library.json")) != book["sources"][0]:
        raise ValueError("wrong original collection inventory")
    keys = a.zones or list(book["districts"])
    for k in keys:
        zone = book["districts"][k]
        title = zone["name"]
        if not title or title in (".", "..") or any(ch in title for ch in "/\\:"):
            raise ValueError("invalid district title")
        scene = begin(title + " · 五山分区工作台")
        target = a.output / (title + ".blend")
        parents = {}
        origins = {}
        tiles = set(zone["tiles"])
        context = set(zone["neighbours"]) if not a.narrow else set()
        selected = tiles | context
        include = {i for t in selected for i in catalog["attach"][t]}
        links = {
            n: key
            for key, index in catalog["groups"].items()
            for i, n in index.items()
            if i in (selected if key in ("soil", "base", "trial") else include)
        }
        link(a.master, links, parents, origins)
        if a.native:
            models = {
                i["collection"]: ("hold" if i["review"] else "native")
                for i in book["sites"]
                if i["owner"] == k and i["matched"] and i["packet"] == "campus.blend"
            }
            link(a.native, models, parents, origins)
        if a.extra:
            if len(book["sources"]) < 3 or sha(a.extra / "districts.json") != book["sources"][2]:
                raise ValueError("district file list mismatch")
            for row in load(a.extra / "districts.json"):
                if row["owner"] != k or "file" not in row:
                    continue
                if Path(row["file"]).name != row["file"] or sha(a.extra / row["file"]) != row["digest"]:
                    raise ValueError("changed district reference")
                link(
                    a.extra / row["file"],
                    {row["collection"]: "native" if row["status"] == "source-aligned" else "hold"},
                    parents,
                    origins,
                )
        x, y, s, t = zone["box"]
        setup(scene, parents, ((x + s) / 2, (y + t) / 2), max((s - x) * 0.68, (t - y) * 1.1), local=True)
        scene["wushan.zone"] = k
        scene["wushan.lattice"] = book["lattice"]
        scene["wushan.world"] = book["runtime"]["world"]
        scene["wushan.tiles"] = " ".join(sorted(tiles))
        scene["wushan.context"] = " ".join(sorted(context))
        # Loading another library can normalise previously assigned // paths.
        # Change all paths together, after the last link and before saving.
        for lib, path in origins.items():
            lib.filepath = "//" + Path(os.path.relpath(path, target.parent.resolve())).as_posix()
        save(target)


def main():
    p = argparse.ArgumentParser()
    cmd = p.add_subparsers(required=True, dest="method")
    q = cmd.add_parser("master")
    for k in ["grid", "layout", "buffers", "output"]:
        q.add_argument(k, type=Path)
    q = cmd.add_parser("studios")
    for k in ["layout", "master", "output"]:
        q.add_argument(k, type=Path)
    q.add_argument("--native", type=Path)
    q.add_argument("--extra", type=Path)
    q.add_argument("--zones", nargs="+")
    q.add_argument("--narrow", action="store_true")
    a = p.parse_args(sys.argv[sys.argv.index("--") + 1 :])
    (master if a.method == "master" else studios)(a)


if __name__ == "__main__":
    main()
