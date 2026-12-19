# SPDX-License-Identifier: GPL-3.0-only
"""启林 37 · 用可拆分的装帧和书芯替换旧书块，保留现有场景。另导出只含书的 GLB。"""

import argparse
from math import sin, cos, radians
from pathlib import Path
import sys

import bpy
from mathutils import Matrix, Vector as V

PATH = "部件路径"
INK = "印刷展开"
GRAIN = "覆膜微纹"
PAPER = "书口与纸纹"
NAME = "Wushan-Zhanguan-Books"
FRONT = "前书架/前排图书 "
REAR = "后钢架/后排图书 "
MANUAL = "维修用品/维修手册"
STACKS = {
    # 旧堆名、从下至上的封面编号、承托面高度。门边的胶带比箱面高 1.5 mm。
    "前书架/书架顶书堆": ([6, 19, 1, 0], 1.688),
    "沙发区/茶几书堆": ([10, 12, 11, 4], .170),
    "沙发区/侧几书堆": ([2, 3, 14], 0.0),
    "后钢架/顶层书堆": ([14, 8, 16], 1.745),
    "后墙收纳/柜顶书堆": ([6, 4, 20, 11, 9, 4, 13], 1.160),
    "后墙收纳/门边书堆": ([7, 17, 2], .2115),
}


def surface(folder, cover):
    """直接接入标准材质，颜色与非颜色数据分开，方便导出到游戏。"""
    mat = bpy.data.materials.new("图书 · 细砂哑膜" if cover else "图书 · 暖白纸芯")
    if mat.node_tree is None:
        mat.use_nodes = True
    mat.use_backface_culling = True
    tree = mat.node_tree
    bs = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
    bs.location = (160, 280)
    bs.inputs["Metallic"].default_value = 0
    mat.diffuse_color = (.09, .18, .26, 1) if cover else (.74, .65, .55, 1)

    def node(kind, x, y):
        n = tree.nodes.new("ShaderNode" + kind)
        n.location = x, y
        return n

    def texture(key, y, layer, color=False):
        path = folder/(key+".png")
        im = bpy.data.images.load(str(path))
        if not color:
            im.colorspace_settings.name = "Non-Color"
        im.pack()
        im.filepath_raw = "//maps/"+path.name
        uv = node("UVMap", -850, y)
        uv.uv_map = layer
        tex = node("TexImage", -590, y)
        tex.image = im
        if color:
            tree.nodes.active = tex
        tree.links.new(uv.outputs[0], tex.inputs["Vector"])
        return tex.outputs["Color"]

    tree.links.new(texture("jackets" if cover else "paper", 490, INK if cover else PAPER, True),
                   bs.inputs["Base Color"])
    key, layer = ("coat", GRAIN) if cover else ("paper", PAPER)
    channels = node("SeparateColor", -210, 70)
    tree.links.new(texture(key+"_mr", 145, layer), channels.inputs[0])
    tree.links.new(channels.outputs[1], bs.inputs["Roughness"])
    tree.links.new(channels.outputs[2], bs.inputs["Metallic"])
    normal = node("NormalMap", -205, -202)
    normal.uv_map = layer
    tree.links.new(texture(key+"_n", -205, layer), normal.inputs["Color"])
    tree.links.new(normal.outputs[0], bs.inputs["Normal"])
    next(n for n in tree.nodes if n.type == "OUTPUT_MATERIAL").location = (530, 280)
    return mat


class Part:
    def __init__(self, *layers):
        self.v = []
        self.f = []
        self.uv = {name: [] for name in layers}

    def face(self, ids, *maps):
        self.f.append(ids)
        for coords, values in zip(self.uv.values(), maps, strict=True):
            coords.extend(values)

    def finish(self, name, mat):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.v, [], self.f)
        mesh.update()
        mesh.materials.append(mat)
        for key, coords in self.uv.items():
            layer = mesh.uv_layers.new(name=key, do_init=False)
            layer.uv.foreach_set("vector", [v for uv in coords for v in uv])
        mesh.uv_layers.active_index = 0
        mesh.uv_layers[0].active_render = True
        if mesh.validate() or min(p.area for p in mesh.polygons) < 1e-10:
            raise ValueError("书本含坏面 " + name)
        return mesh


def jacket(w, h, t, board, design):
    """局部 +X 从书脊指向书口，+Y 从地脚指向天头，+Z 从封底指向封面。"""
    g = Part(INK, GRAIN)
    r = t/2
    # 沿封底、书脊、封面走一圈。每站记录外皮、内衬以及展开图的横坐标。
    edge, turn = .009, .005
    flat = [(w, 0), (w-.00042, 0), (edge+.004, 0), (edge+.002, .00028),
            (edge, .00087), (edge-.0014, .00055), (turn, .00008)]
    trail = []
    for x, depth in flat:
        trail.append(((x, depth-r), (x, board-r), 450-436*(x-turn)/(w-turn)))
    # 微凸脊背，书脊变厚时只增加中段弧度，不拉长圆角。
    for x, z, ix, iz, u in [
        (.003, r-.00035, .0037, r-board-.00025, 454),
        (.0013, r-.0014, .0028, r-board-.001, 459),
        (.0006, r-.003, .0022, r-board-.002, 464),
        (-.00015, r*.54, .00165, (r-board)*.54, 485),
        (-.0006, 0, .00135, 0, 512),
    ]:
        trail.append(((x, -z), (ix, -iz), u))
    for (x, z), (ix, iz), u in trail[-2::-1]:
        trail.append(((x, -z), (ix, -iz), 1024-u))

    def atlas(u, v):
        return ((design%4*1024+u)/4096, 1-(design//4*680+667-v*655/h)/4096)

    # 包边斜切在真实几何中完成。展开图上下各预留 12 像素出血。
    a = .00036
    ring = [(0, a), (0, h-a), (.19, h), (.84, h), (1, h-a),
            (1, a), (.84, 0), (.19, 0)]
    n = len(ring)
    offsets = [y + (1 if y > h/2 else -1)*f*board for f, y in ring]
    length = 0.
    for i, ((x, z), (ix, iz), u) in enumerate(trail):
        for f, y in ring:
            cut = .00027 if i in (0, len(trail)-1) and f in (0, 1) else 0
            g.v.append((x+(ix-x)*f-cut, y, z+(iz-z)*f))
        if not i:
            continue
        (px, pz), _, pu = trail[i-1]
        step = ((px-x)**2+(pz-z)**2)**.5
        for j in range(n):
            k = (j+1)%n
            ids = [(i-1)*n+j, i*n+j, i*n+k, (i-1)*n+k]
            y0, y1 = offsets[j], offsets[k]
            g.face(ids, [atlas(pu, y0), atlas(u, y0), atlas(u, y1), atlas(pu, y1)],
                   [(s/.113, b/.113) for s, b in ((length, y0), (length+step, y0),
                                                    (length+step, y1), (length, y1))])
        length += step
    # 折回的封板前缘。按厚度 × 高度投影，端面拆成四边形避免细长凹多边形。
    for idx, sign in ((0, -1), (len(trail)-1, 1)):
        for strip in ((0, 1, 4, 5), (1, 2, 3, 4), (5, 6, 7, 0)):
            ids = [idx*n+i for i in (strip[::-1] if idx else strip)]
            yz = [(g.v[i][1], sign*g.v[i][2]-r) for i in ids]
            g.face(ids, [atlas(trail[idx][2]-sign*z*436/w, y) for y, z in yz],
                   [(z/.113, y/.113) for y, z in yz])
    return g


def pages(w, h, t, board, seed):
    """微凹的裁切面。多层细纹靠贴图，网格只表现几组纸帖的边界和错动。"""
    g = Part(PAPER)
    v0, u0 = (seed*.371)%1, (seed*.618)%1
    zmax = t/2-board-.00004
    b, top = .0032, h-.0032
    a = .00512
    # 纸页三个切面按同一厚度坐标采样，平摞时也不会转错方向。
    for i, q in enumerate((-1, -.97, -.68, -.36, -.08, .24, .54, .83, .97, 1)):
        z = q*zmax
        d = .00019*sin(seed+11*i) - (.00019 if abs(q) == 1 else 0)
        x = w-.0033 - .00087*(1-q*q) + d
        y0, y1 = b-d, top+d
        c = .00058
        edge = [(a, y0), (x-c, y0), (x, y0+c), (x, y1-c), (x-c, y1), (a, y1)]
        g.v.extend((xx, yy, z) for xx, yy in edge)
        n = len(edge)
        if not i:
            continue
        for j in range(n):
            k = (j+1)%n
            ids = [(i-1)*n+j, (i-1)*n+k, i*n+k, i*n+j]
            lengths = (0, w, w+c, w+h, w+h+c, 2*w+h, 2*(w+h))
            g.face(ids, [(u0+lengths[m]/.180, v0+g.v[p][2]/.064)
                         for m, p in zip((j, j+1, j+1, j), ids)])
    # 四边形封口，便于 GLB 写入切线。
    for offset in (0, len(g.v)-n):
        for quad in ((0, 1, 4, 5), (1, 2, 3, 4)):
            ids = [offset+i for i in (quad if offset else quad[::-1])]
            g.face(ids, [(g.v[p][0]/.180, g.v[p][1]/.064) for p in ids])
    return g


def add_book(source, path, mats, dims, origin, rotation, design, seed, *, stack=False):
    w, h, t = dims
    board = max(.00165, min(.00245, t*.063))
    mesh = jacket(w, h, t, board, design).finish(path+" · 书封", mats[0])
    col = source.users_collection[0]
    if stack:
        obj = bpy.data.objects.new(path.split("/", 1)[1].replace("/", " · "), mesh)
        col.objects.link(obj)
        obj.parent = source
    else:
        obj = source
        # 原标签是凸出的白盒，维修手册图面已合入图集。
        for child in list(obj.children):
            if child[PATH] not in {path+"/书脊标签", path+"/图面"}:
                raise ValueError("旧书下有未知部件 " + child.name)
            bpy.data.objects.remove(child, do_unlink=True)
        obj.data = mesh
    obj[PATH] = path
    obj["封面格号"] = design+1
    obj["书本尺寸 mm"] = [round(v*1000, 2) for v in dims]
    obj.matrix_world = Matrix.Translation(origin) @ rotation.to_4x4()
    paper = pages(w, h, t, board, seed).finish(path+" · 书芯", mats[1])
    inner = bpy.data.objects.new(obj.name+" · 书芯", paper)
    col.objects.link(inner)
    inner.parent = obj
    inner[PATH] = path+"/书芯"
    return obj


def upright(parts, mats):
    # 前后架书脊分别朝 +Y、+X。选同一套装帧，书厚、开本、出架距离略有变化。
    front = Matrix(((0, 0, -1), (-1, 0, 0), (0, 1, 0)))
    rear = Matrix(((-1, 0, 0), (0, 0, 1), (0, 1, 0)))
    books = []
    for row, designs in enumerate([
        (0, 4, 19, 8, 9, 1, 6), (13, 12, 6, 2, 17, 4, 3),
        (10, 1, 7, 5, 21, 12, 0), (3, 9, 22, 15, 4, 16, 8),
    ]):
        x = (-3.472, -3.47, -3.45, -3.465)[row]
        for j, design in enumerate(designs):
            path = FRONT+f"{row+1}-{j+1}"
            i = row*7+j
            t = (.035, .029, .047, .033, .041, .025, .036)[(j+row*2)%7]
            h = (.253, .224, .275, .245, .268, .233, .238)[(j+row*4)%7]
            if row == 0 and j in (0, 6):
                h = .216 if j == 0 else .227
            w = .705*h+.009*sin(i*5)
            angle = radians((9, 0, 11, 0)[row] if j == 0 else
                            (-7, -13, 0, -10)[row] if j == 6 else 0)
            dx = abs(sin(angle))*h
            x += t/2*cos(angle) + (dx if angle < 0 else 0)
            y = (2.414 if row < 2 else 2.373) + .009*sin(3.76*i) + .005*cos(i)
            z = .148+.38*row + abs(sin(angle))*t/2
            books.append(add_book(parts[path], path, mats, (w, h, t), (x, y, z),
                                  Matrix.Rotation(angle, 3, "Y") @ front, design, i))
            leaning = (j == 0 and angle > 0) or (j == 5 and row != 2)
            gap = .00008 if leaning else .0011
            x += t/2*cos(angle) + (dx if angle > 0 else 0) + gap
            if j == 2:
                x += (.027, .038, .032, .058)[row]
        if x > -3.024:
            raise ValueError("书排超出前架")
    y = 7.167
    for i, design in enumerate((11, 16, 7, 4, 12, 19, 13, 6, 5, 14, 2, 9)):
        path = REAR+f"{i+1:02}"
        t = (.028, .034, .029, .034, .037, .033, .026)[i%7]
        h = .246 + .009*sin(i*3.7) + (.016 if i < 7 else -.018)
        x = -3.215 + .010*cos(i*2)
        books.append(add_book(parts[path], path, mats, (.72*h, h, t),
                              (x, y+t/2, 1.345), rear, design, i+28))
        y += t + (.019 if i == 6 else .0016)
    return books


def flat(parts, mats):
    books = []
    for group, (designs, level) in {**STACKS, MANUAL: ([23], .760)}.items():
        src = parts[group]
        pts = [src.matrix_world@v.co for v in src.data.vertices]
        if len(pts) != 8*len(designs):
            raise ValueError("平摞书数量变化 " + group)
        stack = group != MANUAL
        if stack:
            # 保留原书堆的路径、集合与水平中心，原点落在承托面。
            parent = bpy.data.objects.new("书堆父级", None)
            src.users_collection[0].objects.link(parent)
            parent[PATH] = group
            parent.empty_display_size = .045
            parent.location = (*src.location.xy, level)
            name = src.name
            bpy.data.objects.remove(src, do_unlink=True)
            parent.name = name
            src = parent
            bpy.context.view_layer.update()
        for i, design in enumerate(designs):
            p = pts[8*i:8*i+8]
            dx, dy, dz = (p[k]-p[0] for k in (1, 3, 4))
            center = (p[0]+p[6])/2
            t = dz.length
            swap = dx.length > dy.length
            width, height = (dy, -dx) if swap else (dx, dy)
            w, h = width.length, height.length
            if stack:
                w *= 1-.023*(i%3)
                h *= 1-.019*((i*3)%4)
            if "书架顶" in group:
                h *= .91
            if "侧几" in group:
                w, h = .247, .267
            if group == MANUAL:
                # 原手册伸出台沿且穿入表单，缩到两者之间的空位。
                w, h = .111, .148
                center.x = -3.082
            rotation = Matrix((width.normalized(), height.normalized(), (0, 0, 1))).transposed()
            center.z = level + t/2
            origin = center - rotation @ V((w/2, h/2, 0))
            path = group+f"/第{i+1:02}册" if stack else group
            books.append(add_book(src, path, mats, (w, h, t), origin, rotation,
                                  design, 40+len(books), stack=stack))
            level += t
    return books


def cameras(scene):
    group = scene.camera.users_collection[0]
    shots = [
        ("接待区书脊", (-2.83, 3.152, .969), (-3.288, 2.355, .658), 46),
        ("平摞封面与书口", (-2.66, 2.586, 2.197), (-3.238, 2.284, 1.732), 44),
        ("后钢架侧面", (-3.116, 7.155, 1.677), (-3.198, 7.354, 1.539), 26),
        ("书页近景", (-2.901, 2.507, 1.85), (-3.185, 2.349, 1.755), 70),
    ]
    for i, (name, eye, target, lens) in enumerate(shots, 42):
        title = f"{i} · {name}"
        data = bpy.data.cameras.new(title)
        data.lens, data.clip_start = lens, .01
        cam = bpy.data.objects.new(title, data)
        group.objects.link(cam)
        cam.location = eye
        cam.rotation_euler = (V(target)-V(eye)).to_track_quat("-Z", "Y").to_euler()
        scene.timeline_markers.new(title, frame=i).camera = cam
    scene.frame_end = 45
    scene.frame_set(42)


def build(scene, out):
    parts = {o[PATH]: o for o in scene.objects if PATH in o}
    mats = [surface(out/"maps", cover) for cover in (True, False)]
    books = upright(parts, mats) + flat(parts, mats)
    if len(books) != 65:
        raise ValueError("图书数量不符")
    scene["图书版"] = len(books)
    cameras(scene)
    guide = bpy.data.texts["启林37 · 编辑说明.txt"]
    guide.from_string(
        "启林 37 · 图书版\n"
        "42 接待区书脊，43 书架顶的封面，44 后钢架侧面，45 纸页，15 看与靠偶同框。\n"
        "按 Z 选材质预览或渲染，F12 输出。灯光、曝光沿用前版。\n"
        "选封皮移动整本，子级「书芯」可单独编辑。平摞的书可以选书堆父级整体移动。\n"
        "局部原点在书脊底端中央。封面格号从左到右、从上到下，4 列 6 行。\n"
        "印刷展开 UV 依次对应封底、书脊和正面，覆膜微纹 UV 单控纹理尺度。\n"
        "书名、色彩与馆藏签作陈设示意，维修手册保留旧图。下方是前版记录。\n\n"
        + guide.as_string())
    guide.cursor_set(0)
    bpy.ops.object.select_all(action="DESELECT")
    obj = books[9]
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    for area in bpy.context.screen.areas:
        if area.type == "VIEW_3D":
            space = area.spaces.active
            space.camera = scene.camera
            space.region_3d.view_perspective = "CAMERA"
            space.region_3d.view_location = V((-3.288, 2.355, .658))
            space.region_3d.view_distance = .92
            space.overlay.show_overlays = False
    bpy.context.view_layer.update()
    return books


def export(books, out):
    # 保存编辑版后在内存里去掉书堆空父级，GLB 保留单册原点与书芯。
    bpy.ops.object.select_all(action="DESELECT")
    for obj in books:
        matrix = obj.matrix_world.copy()
        obj.parent = None
        obj.matrix_world = matrix
        obj.select_set(True)
        obj.children[0].select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(out/(NAME+".glb")), use_selection=True, export_format="GLB",
        export_cameras=False, export_lights=False, export_animations=False,
        export_texcoords=True, export_normals=True, export_tangents=True,
        export_yup=True, export_extras=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args(sys.argv[sys.argv.index("--")+1:])
    scene = bpy.context.scene
    if not scene.get("展厅灯箱版") or scene.get("图书版") or scene.frame_end not in (36, 41):
        parser.error("请使用未改动图书的灯箱版或办公椅版")
    out = args.out.resolve()
    target = out/(NAME+".blend")
    if target.exists() or target.with_suffix(".glb").exists():
        parser.error("请指定新目录，避免覆盖已有工程")
    books = build(scene, out)
    bpy.ops.wm.save_as_mainfile(filepath=str(target), compress=True)
    export(books, out)


if __name__ == "__main__":
    main()
