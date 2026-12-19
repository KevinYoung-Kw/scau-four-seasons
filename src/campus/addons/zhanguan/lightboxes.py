# SPDX-License-Identifier: GPL-3.0-only
"""在启林 37 室内材质版内改造展厅灯箱，保留原有相机、图面与父子关系。"""

import argparse
from pathlib import Path
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from surfaces import place  # noqa: E402

PATH = "部件路径"
FIRST = "中央展岛/展柱 01/前灯箱"
ART = {
    # 党建主题横版大灯箱
    "党建灯箱/党建大灯箱": "party_wall",
    # 中轴隔墙双灯箱
    "前门洞/中段灯箱": "morality",
    "后门洞/学院简介灯箱": "overview",
    # 中央展岛 4 柱正反 8 面灯箱
    FIRST: "history",
    "中央展岛/展柱 01/后灯箱": "discipline",
    "中央展岛/展柱 02/前灯箱": "research",
    "中央展岛/展柱 02/后灯箱": "competition",
    "中央展岛/展柱 03/前灯箱": "faculty",
    "中央展岛/展柱 03/后灯箱": "discipline",
    "中央展岛/展柱 04/前灯箱": "research",
    "中央展岛/展柱 04/后灯箱": "east_innovation",
    # 东墙五联灯箱（01 南端 -> 05 北端）
    "东墙展陈/东墙灯箱 01": "east_volunteer",
    "东墙展陈/东墙灯箱 02": "east_practice",
    "东墙展陈/东墙灯箱 03": "east_innovation",
    "东墙展陈/东墙灯箱 04": "east_science",
    "东墙展陈/东墙灯箱 05": "east_talent",
    # 北墙四联灯箱
    "北墙展陈/北墙灯箱 01": "north_mentor",
    "北墙展陈/北墙灯箱 02": "north_teaching",
    "北墙展陈/北墙灯箱 03": "north_awards",
    "北墙展陈/北墙灯箱 04": "north_innovation",
}


def node(mat, kind):
    return next(n for n in mat.node_tree.nodes if n.type == kind)


def finish(obj, name, rgb, rough, metal=0, power=0):
    mat = bpy.data.materials.new(name + " · " + obj.name)
    if not mat.node_tree:
        mat.use_nodes = True
    mat.diffuse_color = (*rgb, 1)
    mat.roughness, mat.metallic = rough, metal
    bs = node(mat, "BSDF_PRINCIPLED")
    bs.inputs["Base Color"].default_value = (*rgb, 1)
    bs.inputs["Roughness"].default_value = rough
    bs.inputs["Metallic"].default_value = metal
    bs.inputs["Emission Color"].default_value = (*rgb, 1)
    bs.inputs["Emission Strength"].default_value = power
    obj.data.materials.append(mat)
    return bs


def child(owner, name, data, world):
    obj = bpy.data.objects.new(owner.name + " · " + name, data)
    owner.users_collection[0].objects.link(obj)
    obj.parent = owner
    obj.matrix_basis = owner.matrix_world.inverted() @ world
    obj[PATH] = owner[PATH] + "/" + name
    return obj


def mesh(obj, verts, faces, bevel=0):
    obj.data.from_pydata(verts, [], faces)
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    assert all(e.is_manifold for e in bm.edges)
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    if bevel:
        mod = obj.modifiers.new("收边倒角", "BEVEL")
        mod.width, mod.segments, mod.harden_normals = bevel, 3, True


def slab(obj, w, h, thick, basis, radius):
    verts = [basis @ Vector((x * w / 2, y * thick / 2, z * h / 2))
             for y in (-1, 1) for x, z in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    faces = [(i, (i + 1) % 4, (i + 1) % 4 + 4, i + 4) for i in range(4)]
    mesh(obj, verts, faces + [(0, 1, 2, 3), (7, 6, 5, 4)], radius)


def extrusion(obj, w, h, section):
    """沿矩形四边拉伸铝型材，截面用内缩量和距图面高度表示。斜切处留细缝。"""
    verts, faces = [], []
    for side in range(4):
        start, count = len(verts), len(section)
        for end in (-1, 1):
            for inset, height in section:
                a, b = w / 2 - inset, h / 2 - inset
                x, z = ((end * (a - .00042), -b), (a, end * (b - .00042)),
                        (-end * (a - .00042), b), (-a, -end * (b - .00042)))[side]
                verts.append((x, -height, z))
        for j in range(count):
            u, v = start + j, start + (j + 1) % count
            faces.append((u, v, v + count, u + count))
        faces.extend([tuple(range(k, k + count)) for k in (start, start + count)])
    mesh(obj, verts, faces, .00017)


def optics(art, image, warm):
    # 独立版面和旧图集都用第二套 0–1 坐标计算光衰减。旧图集的 UV 保持原样。
    mat = art.active_material
    assert mat.users == 1
    bs = node(mat, "BSDF_PRINCIPLED")
    layer = node(mat, "GROUP")
    layer.inputs[1].default_value = .27 if warm else .195
    layer.inputs[2].default_value = .003
    tree = mat.node_tree
    link, new = tree.links.new, tree.nodes.new
    tex = node(mat, "TEX_IMAGE")
    uv = art.data.uv_layers.new(name="灯片")
    for loop in art.data.loops:
        uv.data[loop.index].uv = ((0, 0), (1, 0), (1, 1), (0, 1))[loop.vertex_index]
    coords = new("ShaderNodeUVMap")
    coords.uv_map = uv.name
    if image:
        tex.image, tex.extension = image, "EXTEND"
        link(coords.outputs[0], tex.inputs[0])
    else:
        old = new("ShaderNodeUVMap")
        old.uv_map = art.data.uv_layers[0].name
        link(old.outputs[0], tex.inputs[0])
    bs.inputs["Coat Weight"].default_value = .16 if warm else .38
    bs.inputs["IOR"].default_value = 1.48
    bs.inputs["Emission Strength"].default_value = 2.08 if warm else 1.85
    # 降低图面反照率，保留背光颜色及窄反射。用薄涂层近似透明面罩。
    diffuse = new("ShaderNodeVectorMath")
    diffuse.operation, diffuse.label = "SCALE", "灯片反照率"
    diffuse.inputs["Scale"].default_value = .33
    link(layer.outputs[0], diffuse.inputs[0])
    link(diffuse.outputs[0], bs.inputs["Base Color"])
    if not warm:
        x = new("ShaderNodeSeparateXYZ")
        link(coords.outputs[0], x.inputs[0])
        distance = new("ShaderNodeMath")
        distance.operation = "PINGPONG"
        distance.inputs[1].default_value = .5
        link(x.outputs[0], distance.inputs[0])
        edge = new("ShaderNodeValToRGB")
        edge.label = "两侧导光 · 中央暖白"
        ramp = edge.color_ramp
        ramp.interpolation = "EASE"
        ramp.elements[1].position = .38
        for pos, rgb in [(0, (2.35, 4.4, 6.0)), (.035, (1.37, 2.16, 3.3)),
                         (.112, (1.04, 1.24, 1.59)), (.25, (1., 1.035, 1.07))]:
            el = ramp.elements.new(pos) if pos else ramp.elements[0]
            el.color = (*rgb, 1)
        link(distance.outputs[0], edge.inputs[0])
        light = new("ShaderNodeVectorMath")
        light.operation, light.label = "MULTIPLY", "透印"
        link(tex.outputs[0], light.inputs[0])
        link(edge.outputs[0], light.inputs[1])
        link(light.outputs[0], bs.inputs["Emission Color"])
    place(tree)


def housing(owner, art, image):
    # 以原画面四角恢复观察者坐标，兼容展柱背面、东墙和横版。局部 -Y 朝外。
    p, q, _, t = [art.matrix_world @ v.co for v in art.data.vertices]
    r, up = (q - p).normalized(), (t - p).normalized()
    n = r.cross(up)
    origin = (q + t) / 2
    basis = Matrix((r, -n, up)).transposed().to_4x4()

    def at(depth, offset=0):
        return Matrix.Translation(origin + depth * n + offset * r) @ basis

    warm = owner[PATH].startswith("党建灯箱/")
    rim, depth = (.045, .162) if warm else (.0255, .036)
    w, h = (q - p).length + 2 * rim, (t - p).length + 2 * rim
    owner.modifiers.clear()
    owner.data = bpy.data.meshes.new(owner.name + " · 铝背盒")
    slab(owner, w - .003, h - .003, depth - .010, owner.matrix_world.inverted() @ at(-depth / 2 - .004), .0012)
    finish(owner, "喷砂背盒", (.12, .13, .15), .36, .72)

    def part(name, offset=0):
        return child(owner, name, bpy.data.meshes.new(owner.name + " · " + name), at(offset))

    panel = part("乳白扩散板", -.00445)
    slab(panel, w - 2 * rim + .011, h - 2 * rim + .011, .008, Matrix.Identity(4), .00035)
    finish(panel, "导光边", (1., .36, .096) if warm else (.47, .86, 1.), .29, power=1.6 if warm else 5.4)
    lip = rim - (.001 if warm else .0032)
    seal = part("内衬压条")
    extrusion(seal, w, h, [(lip - .0018, -.00036), (lip, -.00036), (lip, .0024), (lip - .0018, .0024)])
    finish(seal, "石墨密封条", (.032, .041, .05), .44)
    cover = part("斜拼弧面铝框")
    extrusion(cover, w, h, [
        (0, -.0089), (0, .001), (.0004, .0024), (.0015, .0036), (.0032, .0044),
        (lip * .35, .0051), (lip * .68, .00515), (lip - .0034, .0047),
        (lip - .002, .0041), (lip - .001, .0032), (lip - .001, .0025),
        (lip - .003, .0025), (lip - .003, .0001), (rim - .007, .0001),
        (rim - .007, -.0089)])
    aluminum = (.29, .24, .19) if warm else (.68, .67, .625)
    bs = finish(cover, "阳极氧化铝", aluminum, .28, .76)
    bs.inputs["Anisotropic"].default_value = .22
    # 弧面连续反光，尖角和切口单独保留硬边。
    for face in cover.data.polygons:
        if len(face.vertices) == 4 and face.normal.y < -.34:
            face.use_smooth = True
    optics(art, image, warm)
    if not warm:
        for side, sign in (("左", -1), ("右", 1)):
            lamp = bpy.data.lights.new(owner.name + " · " + side + "侧漏光", "AREA")
            lamp.shape, lamp.size, lamp.size_y = "RECTANGLE", .024, h - .045
            lamp.color, lamp.energy = (.45, .78, 1.), .75 * h
            pos = at(-.012, sign * (w / 2 + .007)).translation
            rot = (r * sign - n * .6).to_track_quat("-Z", "Y")
            fill = child(owner, side + "侧漏光", lamp, Matrix.Translation(pos) @ rot.to_matrix().to_4x4())
            # 不让补光灯本身在覆膜上留下第二条发光管。
            fill.visible_glossy = False


def reflections(scene, parts):
    # 仅在展岛局部调整覆膜和反射，不修改全场地砖、共用节点组或曝光。
    for i in range(1, 5):
        col = parts[f"中央展岛/展柱 {i:02}"]
        for mat in col.data.materials:
            if mat.name.startswith("q37_hall_blue"):
                layer = node(mat, "GROUP")
                layer.inputs[1].default_value = .265
                layer.inputs[2].default_value = .012
                node(mat, "BSDF_PRINCIPLED").inputs["Coat Weight"].default_value = .29
            if mat.name.startswith("q37_poster_glow"):
                # 实拍柱侧是一条低对比度接缝，最亮处在图面内缘。
                bs = node(mat, "BSDF_PRINCIPLED")
                bs.inputs["Emission Strength"].default_value = 0
                bs.inputs["Base Color"].default_value = (.008, .098, .32, 1)
                bs.inputs["Roughness"].default_value = .25
    for mat in parts["中央展岛/椭圆展台"].data.materials:
        if mat.name.startswith("q37_island"):
            node(mat, "GROUP").inputs[1].default_value = .194
    for obj in scene.objects:
        if obj.type == "LIGHT" and obj.name.startswith("展厅轨道灯"):
            lamp = obj.data
            lamp.energy = 23 if obj.location.y > 5 else 16
            lamp.color = (1., .73, .48)
            lamp.spread = 1.88
    # 后导轨两只原有灯筒缺光源。沿灯口添加暖光，照向展岛后侧过道。
    for i in (1, 2):
        head = parts[f"轨道灯/后射灯 {i:02}"]
        pos = head.matrix_world @ Vector((0, .104, -.198))
        lamp = bpy.data.lights.new(head.name + " · 暖光", "AREA")
        lamp.shape, lamp.size = "DISK", .064
        lamp.color, lamp.energy, lamp.spread = (1., .636, .36), 33, 1.21
        direction = Vector((.12 if i == 1 else .42, -.38, -1))
        rot = direction.to_track_quat("-Z", "Y")
        child(head, "通道暖光", lamp, Matrix.Translation(pos) @ rot.to_matrix().to_4x4())


def build(scene, prints):
    parts = {o[PATH]: o for o in scene.objects if PATH in o}
    boxes = [p[:-3] for p, obj in parts.items() if p.endswith("/图面") and "灯箱" in p]
    if len(boxes) != 20:
        raise ValueError(f"需要 20 面灯箱，实际为 {len(boxes)}")
    images = {}
    for name in sorted(set(ART.values())):
        img = bpy.data.images.load(str(prints / (name + ".png")))
        img.pack()
        img.filepath_raw = "//prints/" + name + ".png"
        images[name] = img
    for path in boxes:
        housing(parts[path], parts[path + "/图面"], images.get(ART.get(path)))
    reflections(scene, parts)
    scene["展厅灯箱版"] = len(boxes)
    guide = bpy.data.texts["启林37 · 编辑说明.txt"]
    guide.from_string(
        "启林 37 · 展厅灯箱版\n"
        "3 展厅全景，26 展柱近景，16 东墙，10 党建灯箱。按 Z 选渲染或 F12。\n"
        "移动整套灯箱请选背盒主体。下级可单改斜拼铝框、内衬、扩散板、图面和侧漏光。\n"
        "图面材质中调整发射强度和「两侧导光」色带。手动换单张灯片时选 UV「灯片」。\n"
        "全厅 20 面灯箱均已配高清独立灯片（含中轴隔墙、东墙五联、北墙四联与展岛双面），文案为公共主题示意。\n\n"
        + guide.as_string().replace("打开时位于第 12 帧", "打开时位于第 3 帧")
    )
    guide.cursor_set(0)
    scene.frame_set(3)
    bpy.ops.object.select_all(action="DESELECT")
    box = parts[FIRST]
    box.select_set(True)
    bpy.context.view_layer.objects.active = box
    for area in bpy.context.screen.areas:
        if area.type == "VIEW_3D":
            space = area.spaces.active
            space.region_3d.view_perspective = "CAMERA"
            space.region_3d.view_location = box.matrix_world.translation
            space.region_3d.view_distance = 2.65
            space.camera = scene.camera


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--prints", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    scene = bpy.context.scene
    if not scene.get("全景材质版") or scene.get("展厅灯箱版"):
        parser.error("请打开未经灯箱改造的室内材质编辑版")
    target = args.out.resolve() / "Wushan-Zhanguan-Lightboxes.blend"
    if target.exists():
        parser.error("请指定新输出位置，避免覆盖已有工程")
    build(scene, args.prints.resolve())
    target.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(target), compress=True)


if __name__ == "__main__":
    main()
