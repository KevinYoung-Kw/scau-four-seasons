# SPDX-License-Identifier: GPL-3.0-only
"""启林 37 · 接待区灰布双人沙发。用 Blender 在办公椅版或图书版副本上运行。"""

import argparse
from math import pi
from pathlib import Path
import sys

import bpy
from mathutils import Vector as V
import numpy as np

PATH = "部件路径"
ROOT = "沙发区/双人沙发"
CENTER = V((-2.05, 2.45, 0))


def cameras(scene):
    group = scene.camera.users_collection[0]
    shots = [
        ("灰布双人沙发", (-1.754, 4.164, 1.194), (-2.055, 2.474, .444), 29, 13),
        ("坐面滚边与扶手", (-1.997, 3.072, .687), (-2.660, 2.782, .398), 68, 10),
        ("靠背下沿与布纹", (-1.776, 2.942, .754), (-2.263, 2.267, .501), 60, 11),
    ]
    scene.frame_end = 45 + len(shots)
    for i, (name, eye, aim, lens, stop) in enumerate(shots, 46):
        title = f"{i} · {name}"
        data = bpy.data.cameras.new(title)
        cam = bpy.data.objects.new(title, data)
        group.objects.link(cam)
        cam.location = eye
        ray = V(aim) - V(eye)
        cam.rotation_euler = ray.to_track_quat("-Z", "Y").to_euler()
        data.lens, data.clip_start = lens, .01
        data.dof.use_dof = True
        data.dof.aperture_fstop = stop
        data.dof.focus_distance = ray.length
        scene.timeline_markers.new(title, frame=i).camera = cam


# 几何参数用毫米，+Y 朝前。各截面绕自身法向逆时针，四段都从圆角中点开始。
def perimeter(bounds, radii, divisions):
    l, r, b, t = bounds
    bl, br, tr, tl = radii
    centers = [(l+bl, b+bl), (r-br, b+br), (r-tr, t-tr), (l+tl, t-tl)]
    nx, ny, k = divisions
    arcs = []
    for j, ((x, y), radius) in enumerate(zip(centers, radii)):
        a = np.linspace(j+2, j+3, 2*k+1) * (pi/2)
        arcs.append(np.stack((x + radius*np.cos(a), y + radius*np.sin(a)), axis=1))
    points = []
    for j, n in enumerate((nx, ny, nx, ny)):
        a, b = arcs[j], arcs[(j+1) % 4]
        points.extend([a[k:-1], np.linspace(a[-1], b[0], n, endpoint=False), b[:k]])
    return np.concatenate(points)


def cap(ring, divisions):
    """把四边精确接到规则网格，中心区域留给坐面的下陷和布褶。"""
    nx, ny, k = divisions
    n, m = nx + 2*k, ny + 2*k
    q = np.vstack([ring, ring[0]])
    bottom, right = q[:n+1], q[n:n+m+1]
    top, left = q[n+m:2*n+m+1][::-1], q[2*n+m:][::-1]
    u = np.linspace(0, 1, n+1)[None, :, None]
    v = np.linspace(0, 1, m+1)[:, None, None]
    bilinear = (1-v)*((1-u)*bottom[0]+u*bottom[-1]) + v*((1-u)*top[0]+u*top[-1])
    return (1-v)*bottom + v*top + (1-u)*left[:, None] + u*right[:, None] - bilinear


def shell(profile, divisions, deform):
    """沿围布逐圈放样。面片、包芯绳和针脚共享同一批变形后的边线。"""
    rings = []
    for depth, bounds, radii in profile:
        xy = perimeter(bounds, radii, divisions)
        rings.append(np.column_stack([xy, np.full(len(xy), depth)]))
    loops = np.stack(rings)
    vertices = loops.reshape(-1, 3).tolist()
    count = len(rings[0])
    faces = []
    for j in range(len(rings)-1):
        for i in range(count):
            a = j*count + i
            b = j*count + (i+1) % count
            faces.append((a, b, b+count, a+count))
    for end in (0, len(rings)-1):
        panel = cap(rings[end], divisions)
        m, n = np.array(panel.shape[:2])-1
        ids = np.empty((m+1, n+1), dtype=int)
        boundary = np.arange(count+1) % count + end*count
        ids[0], ids[:, -1] = boundary[:n+1], boundary[n:n+m+1]
        ids[-1, ::-1], ids[::-1, 0] = boundary[n+m:2*n+m+1], boundary[2*n+m:]
        ids[1:-1, 1:-1] = len(vertices) + np.arange((n-1)*(m-1)).reshape(m-1, n-1)
        vertices.extend(panel[1:-1, 1:-1].reshape(-1, 3).tolist())
        for j in range(m):
            for i in range(n):
                f = (ids[j, i], ids[j, i+1], ids[j+1, i+1], ids[j+1, i])
                faces.append(f if end else f[::-1])
    xyz = np.column_stack(deform(*np.asarray(vertices).T))
    return xyz, faces, xyz[:loops.size//3].reshape(loops.shape)


def unit(v):
    return v / np.linalg.norm(v, axis=-1, keepdims=True)


def seam(loops, index):
    line = loops[index]
    tangent = np.roll(line, -1, axis=0) - np.roll(line, 1, axis=0)
    normal = unit(np.cross(tangent, loops[index+1]-loops[index-1]))
    return line, normal


def stitches(points, normals, pitch=5.1):
    """沿弧长采样，每针两端没入布中。整排针脚是一个可隐藏的网格。"""
    points = np.vstack([points, points[0]])
    normals = np.vstack([normals, normals[0]])
    arc = np.r_[0., np.cumsum(np.linalg.norm(np.diff(points, axis=0), axis=1))]
    n = round(arc[-1]/pitch)
    t = np.array([.045, .19, .50, .81, .955])
    dist = ((np.arange(n)[:, None]+t)*arc[-1]/n).ravel()
    p = np.column_stack([np.interp(dist, arc, x) for x in points.T]).reshape(n, -1, 3)
    up = unit(np.column_stack([np.interp(dist, arc, x) for x in normals.T]).reshape(n, -1, 3))
    side = unit(np.cross(up, p[:, -1:, :]-p[:, :1, :]))
    offset = np.array([-.31, .01, .155, .01, -.31])
    p += up*offset[None, :, None]
    a = np.arange(6)*pi/3
    radius = np.array([.10, .272, .30, .272, .10])[None, :, None, None]
    thread = p[:, :, None] + radius*(up[:, :, None]*np.sin(a)[:, None]
                                    + side[:, :, None]*np.cos(a)[:, None])
    faces = []
    for start in range(0, n*30, 30):
        for i in range(24):
            j = i+1 if i % 6 < 5 else i-5
            faces.append((start+i, start+j, start+j+6, start+i+6))
        faces.append(tuple(range(start+5, start-1, -1)))
        faces.append(tuple(range(start+24, start+30)))
    return thread.reshape(-1, 3), faces


def ramp(t):
    q = np.clip(t, 0., 1.)
    return q*q*(3-2*q)


def fold(x, d, start, slope, length, width):
    """缝线附近的短褶，向面片中央逐渐散开。"""
    a = (x-start-slope*d)/(width+.052*np.maximum(d, 0))
    return (np.exp(-a*a) - .43*np.exp(-.21*a*a))*np.exp(-(d/length)**2)


def seat(pressed=True):
    # 围布从底面一直包到前沿，最后几圈形成绳槽与一行压线。
    profile = [
        (114, 622, 337, 17), (114, 638, 350, 23), (116, 646, 356, 27),
        (122, 651, 361, 30), (131, 654, 363, 33), (151, 655, 364, 35),
        (217, 656, 365, 40), (283, 656, 365, 44), (316, 656, 365, 46),
        (334, 656, 365, 47), (348, 656, 364, 48), (361, 655.6, 363, 49),
        (372, 655, 362, 50), (384, 653, 360, 50), (391, 651, 358, 50),
        (394, 649, 356, 49), (395.4, 646.6, 353.6, 47),
        (397.4, 647, 354, 47), (399.7, 644.8, 351.8, 45.8),
        (401.2, 642, 349, 44), (401.4, 640.7, 347.7, 43),
        (402.5, 639.4, 346.4, 42), (404.1, 636, 343, 40),
        (406.2, 629, 336, 36), (408, 620, 327, 32), (409, 610, 317, 28),
    ]

    def shape(x, y, z):
        edge = 317-y
        w = np.clip(1-(x/655)**4, 0., 1.)
        # 靠背下留水平支承面。前沿有轻微不平整，长边不会像硬尺一样平直。
        top = ramp((z-309)/100)
        depth = ramp((y+214)/205)
        swell = 14.6 + 8*np.cos((y-50)*.006) + 1.6*np.sin(.016*x+.006*y)
        swell += .71*np.sin(.043*x+.024*y)*np.exp(-((y-309)/101)**2)
        swell += 1.2*np.sin(.007*x+.3)*np.sin(.014*y+.5)
        gathers = np.zeros_like(x)
        for start, slope, length, strength in [
                (-577, .42, 98, 4.0), (-540, .29, 54, 2.6), (-387, -.25, 65, 2.1),
                (-141, .22, 51, 1.9), (241, -.12, 70, 1.85), (517, -.35, 57, 2.5),
                (561, -.46, 84, 3.5)]:
            swell -= strength*fold(x, edge+38, start, slope, length, 7.5)
            gathers += strength*fold(x, 397-z, start, -.62*slope, length*.7, 7.)
        # 脚掌外侧的拉褶在短距离内收平。
        if pressed:
            fade = 1-ramp((y-233)/70)
            swell -= 2.8*fold(x, y-130, -394, -.42, 87, 9.)*ramp((y-125)/46)*fade
            swell -= 2.1*fold(x, y-99, -273, .67, 76, 8.)*ramp((y-99)/36)*fade
        height = 409 + depth*(.34+.66*w)*swell
        # 旧靠偶底部是 420 mm 平面。只调整下面的布，两个脚掌各有自己的压区。
        load = np.zeros_like(x)
        for cx, cy, a, b in [(-386, 9, 124, 109), (-277, 55, 45, 46), (-386, 121, 44, 47)]:
            dist = np.hypot((x-cx)/a, (y-cy)/b)
            load = np.maximum(load, 1-ramp((dist-.89)/.78))
        if pressed:
            height += load*(420-height)
        y += ramp((y-264)/78)*(top*(1.2*np.sin(x*.016+.9)+.53*np.sin(x*.039))
                              - .65*gathers + 1.3*np.sin(.011*x+.012*z)*ramp((z-149)/160))
        z = z + top*(height-409)
        return x, y, z

    rows = [(z, (-a, a, -b, b), (r,)*4) for z, a, b, r in profile]
    return shell(rows, (206, 100, 7), shape)


def back(pressed=True):
    # 后靠下端的收口折回，往上过渡到饱满的圆肩。底面贴在坐面后部。
    profile = [
        (409.2, 611, -335, -231, 20), (409.2, 630, -348, -225, 25),
        (410, 641, -356, -210, 29), (413, 650, -362, -201, 32),
        (420, 653, -364, -195, 35), (431.5, 653, -365, -192, 36),
        (435, 652, -365, -192, 36), (438, 649.5, -365, -195.5, 35),
        (439.8, 648, -365, -198, 34), (442.5, 649, -365, -197, 34),
        (447, 651, -365, -195, 36), (455, 653, -365, -193, 37),
        (470, 654, -365, -191, 39), (498, 655, -365, -190, 40),
        (535, 655, -365, -190, 41), (584, 655, -365, -191, 41),
        (628, 655, -365, -193, 42), (672, 655, -365, -195, 42),
        (705, 654, -365, -197, 42), (727, 653, -365, -201, 42),
        (746, 652, -364, -208, 42), (762, 650, -362, -218, 41),
        (775, 647, -359, -231, 40), (785, 643, -353, -245, 37),
        (792, 637, -343, -261, 31), (796, 628, -331, -276, 23),
        (798, 618, -319, -290, 11),
    ]

    def shape(x, y, z):
        front = ramp((y+337)/108)
        across = 1-(x/657)**4
        level = ramp((z-409)/45)
        drape = 1.65*np.sin(x*.014+.8) + .8*np.sin(x*.032+.015*z)
        fullness = across*(4 + 4*np.cos(.014*(z-601))) + drape
        for start, slope, length in [(-549, .25, 61), (-328, -.21, 56), (-150, .19, 80),
                                     (94, -.28, 75), (335, .17, 58), (526, -.36, 88)]:
            fullness -= 3.8*fold(x, z-440, start, slope, length, 8.)
        y += front*level*fullness
        # 保留灰色靠偶与靠背接触的平面，向周围渐变。
        touch = (1-ramp((np.abs(x+480)-116)/122))*ramp((z-491)/84)
        if pressed:
            y -= touch*np.maximum(0, y+208)
        z += (ramp((z-710)/80)*across*(3.6+1.25*np.sin(.010*x))
              + front*np.exp(-((z-436)/56)**2)*drape*level)
        return x, y, z

    rows = [(z, (-a, a, rear, front), (r,)*4) for z, a, rear, front, r in profile]
    return shell(rows, (164, 12, 6), shape)


def arm(side):
    # 从后向前放样，扶手端片在转角内侧回针。左右复用轮廓，靠偶一侧局部让位。
    profile = [
        (-362, 45, 129, 587), (-360, 52, 119, 601), (-349, 62, 115, 614),
        (-331, 66, 114, 618), (-286, 67, 114, 620), (-218, 68, 114, 620),
        (-150, 68, 114, 620), (-90, 68, 114, 620), (-43, 68, 114, 620),
        (0, 68, 114, 620), (46, 68, 114, 620), (96, 68, 114, 620),
        (148, 68, 114, 620), (205, 68, 114, 620), (252, 68, 114, 619),
        (285, 68, 114, 617), (310, 67.5, 114, 611), (328, 67, 114, 603),
        (340, 66, 114, 596), (349, 64, 115, 589), (354, 61, 117, 583),
        (356.5, 57.8, 119, 579), (356.4, 55.8, 122, 575.8),
        (358.8, 55, 123, 575), (361, 52, 124, 571), (362.1, 49, 125, 568),
        (362, 47.7, 126.4, 566.7), (362.65, 46.5, 127.5, 565.5),
        (364, 42, 131, 561), (365, 36, 136, 555),
    ]

    def shape(u, z, y):
        v = ramp((z-120)/500)
        crown = 1-(u/69)**2
        drift = .9*np.sin(.021*y+side) + .46*np.sin(.031*y+.024*z)
        z = z + v*(-.145*y + .7*drift)
        z -= v*ramp((y-263)/99)*fold(u, 366-y, side*22, -.16*side, 70, 6)*2.4
        y += ramp((y-306)/60)*crown*(3.3*np.sin((z-120)*.008)+drift)
        x = side*730 - u
        # 内侧顶部在头部附近稍作压平，和靠偶原来的圆角接触面衔接。
        if side < 0:
            x -= 4*ramp((z-471)/83)*np.exp(-((y-3)/138)**4)
        return x, y, z

    rows = [(y, (-w, w, b, t), (12, 12, w-4, w-4)) for y, w, b, t in profile]
    return shell(rows, (7, 51, 8), shape)


def plain(name, color, roughness):
    mat = bpy.data.materials.new("双人沙发 · "+name)
    mat.use_nodes = True
    mat.diffuse_color = (*color, 1)
    bs = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bs.inputs["Base Color"].default_value = mat.diffuse_color
    bs.inputs["Roughness"].default_value = roughness
    return mat


def part(parent, name, origin, data, material):
    path = parent[PATH] + "/" + name
    obj = bpy.data.objects.new(path.split("/", 1)[1].replace("/", " · "), data)
    parent.users_collection[0].objects.link(obj)
    obj[PATH] = path
    obj.parent = parent
    obj.location = V(origin)*.001 - (parent.location if parent.parent else V())
    data.materials.append(material)
    return obj


def mesh_part(parent, name, origin, xyz, faces, material):
    mesh = bpy.data.meshes.new("沙发 · "+name)
    mesh.from_pydata(((xyz-origin)*.001).tolist(), [], faces)
    mesh.update()
    mesh.polygons.foreach_set("use_smooth", np.ones(len(mesh.polygons), dtype=bool))
    return part(parent, name, origin, mesh, material)


def upholster(parent, name, origin, body, mat, welt, thread, cord_index, stitch_index, radius):
    xyz, faces, rings = body
    pad = mesh_part(parent, name, origin, xyz, faces, mat)
    points, normals = seam(rings, cord_index)
    cord = bpy.data.curves.new(name+" · 包芯绳", "CURVE")
    cord.dimensions = "3D"
    cord.bevel_depth = radius*.001
    cord.bevel_resolution = 3
    spline = cord.splines.new("POLY")
    spline.points.add(len(points)-1)
    path = (points + .55*normals - origin)*.001
    spline.points.foreach_set("co", np.column_stack([path, np.ones(len(path))]).astype("f").ravel())
    spline.use_cyclic_u = True
    spline.use_smooth = True
    part(pad, "滚边", origin, cord, welt)
    xyz, faces = stitches(*seam(rings, stitch_index))
    mesh_part(pad, "明线", origin, xyz, faces, thread)
    return pad


def underframe(root):
    black = plain("炭黑脚架", (.013, .014, .016), .42)
    rubber = plain("止滑垫", (.024, .023, .022), .69)
    # 内收的底托串起坐面、扶手与四只脚。脚底 z=0 对应室内砖面。
    def block(location, rows):
        return shell([(z, (-w, w, -h, h), (r,)*4) for z, w, h, r in rows],
                     (4, 4, 3), lambda x, y, z: (x+location[0], y+location[1], z))[:2]

    deck = [(100, 746, 328, 18), (101, 749, 331, 20), (104, 750, 332, 21),
            (110, 750, 332, 21), (113, 749, 331, 20), (114, 746, 328, 18)]
    mesh_part(root, "底托", (0, 0, 107), *block((0, 0), deck), black)
    leg = [(4, 19, 19, 3), (5, 21, 21, 4), (8, 22, 22, 5),
           (87, 27, 27, 5), (90, 27, 27, 5), (92, 26, 26, 4),
           (93, 31, 31, 6), (95, 32, 32, 6), (99, 32, 32, 6), (100, 31, 31, 6)]
    glide = [(0, 17, 17, 5), (1, 18, 18, 5), (3, 18, 18, 5), (4, 17, 17, 5)]
    for x, side in [(-709, "左"), (709, "右")]:
        for y, end in [(-292, "后"), (292, "前")]:
            pos = (x, y, 0)
            foot = mesh_part(root, side+end+"脚", pos, *block(pos, leg), black.copy())
            mesh_part(foot, "脚垫", pos, *block(pos, glide), rubber.copy())


def build(scene):
    old = {o[PATH]: o for o in scene.objects if o.get(PATH, "").split("/")[:2] == ROOT.split("/")}
    if len(old) != 9 or (old[ROOT].location - V((-2.05, 2.45, .06))).length > 1e-4:
        raise ValueError("请先核对原版沙发的部件和位置")
    col = old[ROOT].users_collection[0]
    cloth = old[ROOT].data.materials[0]
    thread = plain("灰色缝纫线", (.237, .247, .238), .67)
    for o in old.values():
        bpy.data.objects.remove(o, do_unlink=True)
    root = bpy.data.objects.new("双人沙发", None)
    root[PATH] = ROOT
    root.empty_display_type = "PLAIN_AXES"
    root.empty_display_size = .21
    root.location = CENTER
    col.objects.link(root)
    underframe(root)

    def cover(name, origin, body, groove, needle, radius):
        mat = cloth.copy()
        mat.name = "灰布 · "+name
        edge = cloth.copy()
        edge.name = "本布滚边 · "+name
        return upholster(root, name, origin, body, mat, edge, thread.copy(), groove, needle, radius)

    for name, origin, form, groove, needle, radius in [
            ("通长坐面", (0, 0, 270), seat, 16, 20, 2.95),
            ("靠背", (0, -277, 410), back, 8, 5, 2.75)]:
        pad = cover(name, origin, form(), groove, needle, radius)
        pad.shape_key_add(name="原位")
        free = pad.shape_key_add(name="移开靠偶 · 回弹", from_mix=False)
        xyz = (form(pressed=False)[0] - origin)*.001
        free.data.foreach_set("co", xyz.astype("f").ravel())
        free.value = 0.
    for s, name in [(-1, "左扶手"), (1, "右扶手")]:
        cover(name, (s*730, 0, 114), arm(s), 22, 26, 2.35)
    cameras(scene)
    scene["沙发版"] = True
    guide = bpy.data.texts["启林37 · 编辑说明.txt"]
    guide.from_string(
        "启林 37 · 接待区布艺沙发\n"
        "46 看整体，47 看坐面转角与扶手，48 看靠背下沿。15 看接待区，27 看灰色靠偶。\n"
        "按 Z 选渲染或按 F12 看织物。展开 06 → 沙发区 → 双人沙发，选父级移动整张。\n"
        "滚边是闭合曲线，在曲线数据的倒角深度中调粗细。明线可按部件隐藏。\n"
        "灰色靠偶独立。移走靠偶后，分别把通长坐面和靠背的「移开靠偶 · 回弹」形态键调到 1。\n"
        "放回原位时调回 0。压痕按原有姿势制作，移动靠偶不会自动重算。\n\n"
        + guide.as_string())
    guide.cursor_set(0)
    scene.frame_set(46)
    bpy.ops.object.select_all(action="DESELECT")
    root.select_set(True)
    bpy.context.view_layer.objects.active = root
    for area in bpy.context.screen.areas:
        if area.type == 'VIEW_3D':
            space = area.spaces.active
            space.camera = scene.camera
            space.region_3d.view_perspective = 'CAMERA'
            space.region_3d.view_location = CENTER + V((0, 0, .43))
            space.region_3d.view_distance = 2.
            space.overlay.show_overlays = False
    bpy.context.view_layer.update()
    return root


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args(sys.argv[sys.argv.index("--")+1:])
    scene = bpy.context.scene
    if not scene.get("办公椅版") or scene.get("沙发版") or scene.frame_end not in (41, 45):
        parser.error("请打开尚未改造沙发的办公椅版或图书版")
    target = args.out.resolve() / "Wushan-Zhanguan-Sofa.blend"
    if target.exists():
        parser.error("已有同名工程，请指定新目录")
    build(scene)
    target.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(target), compress=True)


if __name__ == "__main__":
    main()
