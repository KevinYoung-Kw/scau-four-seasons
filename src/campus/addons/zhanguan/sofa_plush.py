# SPDX-License-Identifier: GPL-3.0-only
"""在启林 37 R3.5 编辑版副本中试做沙发靠偶。运行方式见 docs/progress/zhanguan-plush.md。"""

import argparse
import os
from pathlib import Path
import sys

import bpy
import numpy as np
from mathutils import Vector

PATH = "部件路径"
ASSET = "沙发区/沙发靠偶"
# 以坐垫面为局部原点，局部 +Y 朝脸前方。角度、软包尺寸与绒长按视频估计。
ORIGIN = Vector((-2.429, 2.458, 0.420))
YAW = -0.54
HEAD = (-0.086, -0.115, 0.252)
LEAN = (0.36, -0.28, -0.205)
SEED = 370835


def cameras(scene, all_toys=False):
    shots = [
        ("27 · 灰色靠偶", (-1.995, 3.552, 1.125), (-2.48, 2.44, 0.618), 43),
        ("28 · 靠偶侧面", (-1.475, 2.562, 1.023), (-2.527, 2.434, 0.619), 35),
        ("29 · 短绒与刺绣", (-2.179, 3.071, 0.984), (-2.480, 2.510, 0.722), 53),
    ]
    if all_toys:
        shots.extend([
            ("30 · 茶几白色靠偶", (-2.047, 3.928, 1.185), (-2.357, 3.284, 0.498), 40),
            ("31 · 侧几绿色靠偶", (-2.837, 3.285, 1.18), (-3.176, 2.70, 0.512), 41),
        ])
    group = scene.camera.users_collection[0]
    scene.frame_end = 26 + len(shots)
    for frame, (title, pos, target, lens) in enumerate(shots, 27):
        data = bpy.data.cameras.new(title)
        cam = bpy.data.objects.new(title, data)
        group.objects.link(cam)
        cam.location = pos
        look = Vector(target) - Vector(pos)
        cam.rotation_euler = look.to_track_quat("-Z", "Y").to_euler()
        data.lens, data.clip_start = lens, 0.01
        data.sensor_fit = "HORIZONTAL"
        data.dof.use_dof = True
        data.dof.aperture_fstop = 14
        data.dof.focus_distance = look.length - (0.04 if frame == 29 else 0.09)
        scene.timeline_markers.new(title, frame=frame).camera = cam


def render(scene, folder, frames, size):
    prefs = bpy.context.preferences.addons["cycles"].preferences
    devices = prefs.get_devices_for_type("OPTIX") if os.environ.get("ZHANGUAN_OPTIX") == "1" else []
    if any(d.type == "OPTIX" for d in devices):
        prefs.compute_device_type = "OPTIX"
        for device in devices:
            device.use = device.type == "OPTIX"
        scene.cycles.device = "GPU"
    scene.render.resolution_percentage = size
    for frame in frames:
        scene.frame_set(frame)
        assert scene.camera.name.startswith(str(frame))
        scene.render.filepath = str(folder / f"preview_{frame}.png")
        bpy.ops.render.render(write_still=True)


def textile(name, color, fiber=False, thread=False, owner="沙发靠偶"):
    """纤维根部略暗，布底用柔光和微小起伏作短绒衬底。"""
    mat = bpy.data.materials.new(owner + " · " + name)
    mat.diffuse_color = (*color, 1)
    tree = mat.node_tree
    shader = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
    pins = shader.inputs
    pins["Base Color"].default_value = mat.diffuse_color
    pins["Roughness"].default_value = 0.64 if thread else 0.84
    pins["Specular IOR Level"].default_value = 0.23 if thread else 0.16
    pins["Sheen Weight"].default_value = 0.09 if thread else 0.28
    pins["Sheen Roughness"].default_value = 0.65

    def node(kind, x, y):
        obj = tree.nodes.new("ShaderNode" + kind)
        obj.location = (x, y)
        return obj

    link = tree.links.new
    if fiber:
        info = node("HairInfo", -950, 130)
        amount = node("Math", -720, 200)
        amount.operation = "MULTIPLY_ADD"
        link(info.outputs["Random"], amount.inputs[0])
        amount.inputs[1].default_value = 0.48
        link(info.outputs["Intercept"], amount.inputs[2])
        tint = node("ValToRGB", -490, 200)
        link(amount.outputs[0], tint.inputs[0])
        for stop, factor in zip(tint.color_ramp.elements, (0.65, 1.22)):
            stop.color = (*(c * factor for c in color), 1)
        link(tint.outputs[0], pins["Base Color"])
    else:
        tex = node("TexCoord", -1100, 40)
        grain = node("TexWave" if thread else "TexNoise", -845, 40)
        link(tex.outputs["Object"], grain.inputs[0])
        grain.inputs["Scale"].default_value = 266 if thread else 1040
        grain.inputs["Detail"].default_value = 2.0
        if thread:
            grain.inputs["Distortion"].default_value = 0.65
            grain.inputs["Detail Scale"].default_value = 0.95
            # 近看时有绣线的平行明暗，在普通机位仍读作一个色块。
            weave = node("ValToRGB", -460, 350)
            for stop, factor in zip(weave.color_ramp.elements, (0.72, 1.04)):
                stop.color = (*(c * factor for c in color), 1)
            link(grain.outputs["Fac"], weave.inputs[0])
            link(weave.outputs[0], pins["Base Color"])
        bump = node("Bump", -520, 40)
        bump.inputs["Strength"].default_value = 0.52 if thread else 0.26
        bump.inputs["Distance"].default_value = 0.00021 if thread else 0.00028
        link(grain.outputs["Fac"], bump.inputs["Height"])
        link(bump.outputs[0], pins["Normal"])
    return mat


def child(parent, label, data, pos=(0, 0, 0), angles=(0, 0, 0)):
    obj = bpy.data.objects.new(parent[PATH].split("/")[1] + " · " + label, data)
    parent.users_collection[0].objects.link(obj)
    obj.parent = parent
    obj.location = pos
    obj.rotation_euler = angles
    obj[PATH] = parent[PATH] + "/" + label
    data.name = obj.name
    return obj


def shell(parent, label, pos, radii, material, *, angles=(0, 0, 0), shape=None, n=64):
    """一圈圈缝合封闭外皮。两极各用单点，布面和栽绒共用同一网格。"""
    m = n // 2
    theta = np.arange(n) * (2 * np.pi / n)
    lat = np.arange(1, m)[:, None] * (np.pi / m) - np.pi / 2
    xx, yy = np.cos(lat) * np.cos(theta), np.cos(lat) * np.sin(theta)
    zz = np.broadcast_to(np.sin(lat), xx.shape)
    pts = np.vstack(((0, 0, -1), np.stack([xx, yy, zz], axis=-1).reshape(-1, 3), (0, 0, 1)))
    if shape:
        pts = shape(*pts.T)
    verts = pts * radii
    faces = []
    last = (m - 2) * n
    for j in range(n):
        a, b = 1 + j, 1 + (j + 1) % n
        faces.extend(((0, b, a), (last + a, last + b, len(verts) - 1)))
        faces.extend((a + i, b + i, b + i + n, a + i + n) for i in range(0, last, n))
    mesh = bpy.data.meshes.new(label)
    mesh.from_pydata(verts.tolist(), [], faces)
    mesh.polygons.foreach_set("use_smooth", np.ones(len(faces), dtype=bool))
    mesh.materials.append(material)
    mesh.update()
    return child(parent, label, mesh, pos, angles)


def press(obj, seat=False):
    """在世界坐标压平接触区，避免歪靠时穿过坐垫、靠背或扶手。"""
    bpy.context.view_layer.update()
    mesh = obj.data
    points = np.empty(3 * len(mesh.vertices), dtype="f")
    mesh.vertices.foreach_get("co", points)
    world = np.array(obj.matrix_world)
    xyz = points.reshape(-1, 3) @ world[:3, :3].T + world[:3, 3]

    def limit(v, minimum, width):
        d = np.clip((v - minimum + width) / (2 * width), 0, 1)
        return np.maximum(minimum + width * d**2, v)

    if seat:
        xyz[:, 2] = limit(xyz[:, 2], ORIGIN.z + 0.0005, 0.009)
    xyz[:, 1] = limit(xyz[:, 1], 2.243, 0.012)
    # 扶手上缘为半径 43 mm 的圆角。
    corner = np.array([-2.753, 0.577])
    v = xyz[:, [0, 2]] - corner
    direction = np.maximum(v, 0)
    distance = np.linalg.norm(direction, axis=1, keepdims=True)
    if np.any(distance < 1e-8):
        raise ValueError(f"{obj.name} 已进入扶手内部，请先调整姿势")
    xyz[:, [0, 2]] += direction * (limit(distance, 0.044, 0.010) / distance - 1)
    local = (xyz - world[:3, 3]) @ world[:3, :3]
    mesh.vertices.foreach_set("co", local.astype("f").ravel())
    mesh.update()


def coat(obj, rng, material, length, mask=None, lining=None, table=None):
    """按三角形表面积均匀播种。顺着布面梳理成束，绒尖略弯且逐渐变细。"""
    mesh = obj.data
    verts = np.empty((len(mesh.vertices), 3), dtype="f")
    normals = np.empty_like(verts)
    mesh.vertices.foreach_get("co", verts.ravel())
    mesh.vertices.foreach_get("normal", normals.ravel())
    triangles = np.empty((len(mesh.loop_triangles), 3), dtype="i")
    mesh.loop_triangles.foreach_get("vertices", triangles.ravel())
    a, b, c = verts[triangles].transpose(1, 0, 2)
    areas = np.linalg.norm(np.cross(b - a, c - a), axis=1) * 0.5
    area = areas.sum()
    sample = rng.choice(len(areas), round(area * 800000), p=areas / area)
    indices = triangles[sample]
    uv = rng.random((len(indices), 2))
    uv[uv.sum(axis=1) > 1] = 1 - uv[uv.sum(axis=1) > 1]
    weights = np.column_stack((uv, 1 - uv.sum(axis=1)))[:, :, None]
    p = (verts[indices] * weights).sum(axis=1)
    n = (normals[indices] * weights).sum(axis=1)

    def unit(v):
        return v / np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-8)

    n = unit(n)
    ob = np.array(obj.matrix_world)
    world = p @ ob[:3, :3].T + ob[:3, 3]
    # 坐垫、靠背、扶手接触处收绒，脸部避开绣线。
    if table is None:
        gap = np.minimum(world[:, 2] - ORIGIN.z, world[:, 1] - 2.242)
        gap = np.minimum(gap, np.hypot(np.maximum(world[:, 0] + 2.753, 0),
                                       np.maximum(world[:, 2] - 0.577, 0)) - 0.043)
    else:
        gap = world[:, 2] - table
    factor = np.clip(gap / length, 0, 1)
    if mask:
        factor *= mask(*p.T)
    if lining:
        slots = np.empty(len(mesh.polygons), dtype="i")
        mesh.polygons.foreach_get("material_index", slots)
        polygons = np.empty(len(areas), dtype="i")
        mesh.loop_triangles.foreach_get("polygon_index", polygons)
        index = slots[polygons[sample]]
        factor[index == 1] *= 0.46
    keep = factor > 0.13
    p, n, factor = p[keep], n[keep], factor[keep, None]
    count = len(p)
    # 平缓的毛流叠加细小、不规则的绒束，避免一圈等长的放射状硬刺。
    flow = np.array((0.06, -0.24, -0.9)) + 0.24 * np.sin(p[:, [2, 0, 1]] * 102 + p * 63)
    curl = np.sin(p * 586 + 2 * np.sin(p[:, [1, 2, 0]] * 421 + np.sin(p * 170)))
    sweep = flow + 0.41 * curl + rng.normal(0, 0.39, p.shape)
    sweep -= (sweep * n).sum(axis=1, keepdims=True) * n
    h = length * factor * rng.uniform(0.71, 1.20, (count, 1))
    # 少量散开的细绒打破整齐的轮廓，接触区和绣片边缘不延长。
    wisps = (rng.random((count, 1)) < 0.065) & (factor > 0.94)
    h[wisps] *= 1.42
    h *= 1 + 0.09 * np.sin(p[:, :1] * 244 + p[:, 1:2] * 72 + 1.7 * curl[:, 2:])
    # 最长的绒尖离根不超过 1.07 h。随机延长后仍需给毛径和插值留出余量。
    h = np.minimum(h, gap[keep, None] * 0.78)
    bend = unit(n + sweep * 1.14)
    tip = unit(n * 0.45 + sweep + rng.normal(0, 0.23, p.shape))
    path = np.stack([p - n * 0.00021, p + h * n * 0.29,
                     p + h * (n * 0.25 + bend * 0.45),
                     p + h * (n * 0.25 + bend * 0.45 + tip * 0.37)], axis=1)
    fibers = bpy.data.hair_curves.new("短绒")
    fibers.add_curves([4] * count)
    fibers.set_types(type="CATMULL_ROM")
    fibers.position_data.foreach_set("vector", path.astype("f").ravel())
    radius = fibers.attributes.new("radius", "FLOAT", "POINT")
    widths = rng.uniform(0.78, 1.12, (count, 1)) * [0.00016, 0.00014, 0.00010, 0.000014]
    widths[wisps[:, 0]] *= 0.72
    radius.data.foreach_set("value", widths.astype("f").ravel())
    fibers.materials.append(material)
    if lining:
        fibers.materials.append(lining)
        fibers.attributes.new("material_index", "INT", "CURVE").data.foreach_set("value", index[keep])
    fibers.update_tag()
    child(obj, obj.name.rsplit(" · ", 1)[-1] + "短绒", fibers)


def head_shape(x, y, z):
    # 下颊饱满，太阳穴和后脑略收紧，侧片接缝压进面料。
    seam = np.exp(-((y - 0.36 + 0.12 * z) / 0.028) ** 2)
    width = 1 - 0.085 * z - 0.015 * seam
    return np.column_stack((x * width, y * (1 - 0.06 * z), z * (1 - 0.012 * seam)))


def face_depth(x, z):
    # 对应 head_shape 前片的解析表面，贴合脸的弧度。
    t = z / 0.154
    return 0.150 * (1 - 0.06 * t) * np.sqrt(1 - t**2 - (x / (0.195 * (1 - 0.085 * t))) ** 2)


def face_mask(x, y, z):
    eye = np.hypot((abs(x) - 0.041) / 0.020, (z - 0.043) / 0.025)
    lip = np.hypot(np.maximum(abs(x) - 0.032, 0), z + 0.0255 - 6.0 * x**2)
    tooth = np.hypot(x / 0.0135, (z + 0.034) / 0.010)
    nose = np.hypot(x / 0.009, (z - 0.016) / 0.007)
    clear = np.minimum.reduce((eye, tooth, nose))
    trim = np.minimum(np.clip(0.31 + 1.4 * (clear - 1), 0.08, 1), 0.45 + 48 * lip)
    return np.where(y > 0, np.minimum(trim, np.clip(1.2 - y * 3.1, 0.74, 1)), 1)


def face(head):
    """非贴图。薄绣片的底面压进面布，白色高光和牙齿是独立绣片。"""
    dark = textile("墨线", (0.009, 0.010, 0.017), thread=True)
    white = textile("米白绣线", (0.88, 0.91, 0.89), thread=True)
    gray = textile("灰褐绣线", (0.056, 0.042, 0.042), thread=True)

    def patch(name, x, z, w, h, color, level=0.001, thick=0.002, box=0):
        def fit(u, v, t):
            dx, dz = w * u * (1 + box * t**2), h * t * (1 + box * u**2)
            return np.column_stack((dx, face_depth(x + dx, z + dz) - face_depth(x, z) + thick * v, dz))

        shell(head, name, (x, face_depth(x, z) + level, z), (1, 1, 1), color, shape=fit, n=48)

    def stitch(name, points, width, color=dark, offset=0.003):
        data = bpy.data.curves.new(name, "CURVE")
        data.dimensions = "3D"
        data.bevel_depth, data.bevel_resolution = width, 3
        data.use_fill_caps = True
        spline = data.splines.new("BEZIER")
        spline.bezier_points.add(len(points) - 1)
        for point, (x, z, radius) in zip(spline.bezier_points, points):
            point.co = (x, face_depth(x, z) + offset, z)
            point.handle_left_type = point.handle_right_type = "AUTO"
            point.radius = radius
        data.materials.append(color)
        child(head, name, data)

    for s, name in ((1, "左"), (-1, "右")):
        x = s * 0.041
        patch(name + "眼", x, 0.043, 0.020, 0.025, dark, 0.0016, 0.0024, 0.25)
        patch(name + "眼大光点", x + 0.002, 0.050, 0.0115, 0.0117, white, 0.0040, 0.0013)
        patch(name + "眼小光点", x + 0.003, 0.030, 0.0056, 0.0057, white, 0.0037, 0.0012)
        stitch(name + "眼睑", [(s * a, b, r) for a, b, r in (
            (0.019, 0.057, 0.22), (0.033, 0.068, 1), (0.051, 0.067, 1),
            (0.062, 0.060, 0.85), (0.072, 0.058, 0.18))], 0.0026)
        stitch(name + "眉", [(s * 0.016, 0.078, 0.25), (s * 0.026, 0.083, 1),
                            (s * 0.039, 0.087, 0.2)], 0.0019, gray)
        for j in range(2):
            z = 0.024 - j * 0.010
            stitch(f"{name}颊 {j+1}", [(s * 0.077, z, 0.45), (s * 0.083, z - 0.001, 1),
                                     (s * 0.088, z - 0.003, 0.3)], 0.0017, gray)

    patch("鼻尖", 0, 0.018, 0.009, 0.005, gray)
    stitch("鼻下", [(0, 0.017, 1), (0, 0.009, 1), (-0.004, 0.006, 0.3)], 0.0016, gray)
    patch("门牙包边", 0, -0.034, 0.0135, 0.010, gray, 0.0011, 0.0018, 0.32)
    patch("门牙", 0, -0.034, 0.0105, 0.0078, white, 0.0026, 0.0016, 0.28)
    stitch("笑弧", [(-0.034, -0.019, 0.24), (-0.019, -0.024, 0.93), (0, -0.0255, 1),
                  (0.019, -0.024, 0.93), (0.034, -0.018, 0.24)], 0.0023, gray, 0.004)


def plush(old):
    rng = np.random.default_rng(SEED)
    root = bpy.data.objects.new("灰色靠偶", None)
    old.users_collection[0].objects.link(root)
    root.empty_display_size = 0.05
    root.location = ORIGIN
    root.rotation_euler.z = YAW
    root[PATH] = ASSET
    name = old.name
    bpy.data.objects.remove(old, do_unlink=True)
    root.name = name
    gray = (0.255, 0.267, 0.285)
    base = textile("灰绒底布", gray)
    fur = textile("雾灰短绒", gray, fiber=True)
    pink = textile("内耳绒布", (0.75, 0.35, 0.39))
    pink_fur = textile("内耳细绒", (0.76, 0.40, 0.44), fiber=True)
    ruby = (0.54, 0.024, 0.036)

    def belly(x, y, z):
        fold = np.exp(-((y - 0.14) / 0.045) ** 2)
        return np.column_stack((x * (1 - 0.14 * z - 0.025 * fold),
                                y * (1 - 0.13 * z), z * (1 - 0.02 * fold)))

    body = shell(root, "坐身", (0, 0, 0.082), (0.149, 0.128, 0.108),
                 base, shape=belly, angles=(0.09, -0.10, 0), n=112)
    press(body, seat=True)
    coat(body, rng, fur, 0.0062)
    head = shell(root, "头部", HEAD, (0.195, 0.150, 0.154), base, angles=LEAN, shape=head_shape, n=192)
    press(head)
    coat(head, rng, fur, 0.0060, face_mask)
    face(head)

    def pinna(x, y, z):
        # 将纬圈转向正面，粉色内衬沿 60° 纬圈收口。
        inset = np.exp(-((x**2 + y**2) / 0.29) ** 2)
        return np.column_stack((x * (1 - 0.09 * y), z - 0.42 * np.maximum(z, 0) * inset, -y))

    for s, side in ((1, "左"), (-1, "右")):
        ear = shell(head, side + "耳", (s * 0.131, -0.014, 0.116),
                    (0.066, 0.029, 0.055), base, angles=(0.76, s * 0.39, -s * 0.18), shape=pinna, n=96)
        ear.data.materials.append(pink)
        for poly in ear.data.polygons:
            x, y, z = poly.center
            if y > 0 and np.hypot(x / (0.066 * (1 + 0.09 * z / 0.055)), z / 0.055) < 0.50:
                poly.material_index = 1
        press(ear)
        coat(ear, rng, fur, 0.0055, lining=pink_fur)
        foot = shell(root, side + "脚", (s * 0.064, 0.094, 0.016),
                     (0.035, 0.039, 0.021), base, angles=(0.10, 0, -s * 0.14))
        press(foot, seat=True)
        coat(foot, rng, fur, 0.005)

    # 实拍只露出一小块红色，保留色块，不推定标识或具体物品。
    red = shell(root, "身侧红色软饰", (0.121, -0.038, 0.139), (0.034, 0.042, 0.048),
                textile("红绒底布", ruby), angles=(-0.31, 0.17, 0))
    press(red)
    coat(red, rng, textile("红色短绒", ruby, fiber=True), 0.004)
    paw = shell(root, "弯爪", (-0.126, 0.057, 0.149), (0.042, 0.039, 0.036),
                base, angles=(0.16, 0.14, -0.2))
    press(paw)
    coat(paw, rng, fur, 0.0052)
    for i, (x, z, angle) in enumerate(((-0.022, 0.006, 1.1), (0.003, 0.020, -0.18),
                                        (0.003, -0.010, 0.27)), 1):
        tip = shell(paw, f"爪尖 {i}", (x, 0.028, z), (0.025, 0.015, 0.012),
                    base, angles=(0, angle, 0), n=40)
        press(tip)
        coat(tip, rng, fur, 0.0042)
    return root, group_coat(root, "灰色靠偶")


def group_coat(root, label):
    zone = root.users_collection[0]
    pile = bpy.data.collections.new(label + " · 短绒")
    zone.children.link(pile)
    pile.color_tag = zone.color_tag
    for obj in root.children_recursive:
        if obj.type == "CURVES":
            pile.objects.link(obj)
            zone.objects.unlink(obj)
    return pile


def table_toy(scene, green):
    """保持原底布、梳绒和绣线做法，仅按桌面调整支撑面、姿态和配色。"""
    name = "侧几靠偶" if green else "茶几靠偶"
    old = scene.objects[name]
    root = bpy.data.objects.new(name + "支点", None)
    old.users_collection[0].objects.link(root)
    root[PATH] = old[PATH]
    root.empty_display_size = 0.04
    root.location = (-3.176, 2.707, 0.4505) if green else (-2.357, 3.286, 0.430)
    root.rotation_euler.z = -0.28 if green else 0.025
    bpy.data.objects.remove(old, do_unlink=True)
    root.name = name
    rng = np.random.default_rng(SEED + (2 if green else 1))

    def fabric(label, color):
        return (textile(label, color, owner=name),
                textile(label + "短绒", color, fiber=True, owner=name))

    def pad(label, pos, radii, cloth, length=0.005, angles=(0, 0, 0), mask=None):
        obj = shell(root, label, pos, radii, cloth[0], angles=angles, n=80)
        bpy.context.view_layer.update()
        # 把仰躺时受压的底部收平，其他位置仍用同一批短绒参数。
        world = obj.matrix_world
        inverse = world.inverted()
        for v in obj.data.vertices:
            p = world @ v.co
            h = p.z - root.location.z - 0.0005
            if h < 0.009:
                p.z = root.location.z + 0.0005 + max(h + 0.009, 0)**2 / 0.036
                v.co = inverse @ p
        obj.data.update()
        coat(obj, rng, cloth[1], length, mask, table=root.location.z)
        return obj

    if green:
        mint = fabric("浅绿", (0.48, 0.61, 0.295))
        pine = fabric("松绿", (0.070, 0.215, 0.144))
        gold = fabric("黄色", (0.98, 0.55, 0.075))
        pad("背部", (0, 0.012, 0.066), (0.112, 0.117, 0.080), pine, 0.0062)
        pad("浅绿前片", (0.008, 0.024, 0.093), (0.104, 0.109, 0.078), mint, 0.006)
        pad("横枕", (0, -0.108, 0.080), (0.127, 0.058, 0.067), mint, 0.0055)
        for s, side in ((1, "左"), (-1, "右")):
            pad(side + "端", (s * 0.116, -0.108, 0.081), (0.016, 0.034, 0.042), pine, 0.004)
            pad(side + "肢", (s * 0.108, 0.092, 0.047), (0.047, 0.101, 0.055),
                pine if s > 0 else mint, 0.0052, (0, 0, -s * 0.69))
        for j in (-1, 0, 1):
            pad(f"黄色软饰 {j+2}", (0.021 * j, -0.062, 0.145),
                (0.011, 0.012, 0.026 - abs(j) * 0.006), gold, 0.004, (0.36, j * 0.29, 0))
        # 可见深绿色小图样，旁边文字无法确认。
        pad("前片绣饰", (0.009, 0.041, 0.171), (0.014, 0.021, 0.006), pine, 0.004, (-0.1, 0, -0.23))
    else:
        ivory = fabric("乳白", (0.86, 0.825, 0.768))
        red = fabric("朱红", (0.67, 0.021, 0.029))
        ink = textile("黑绣线", (0.012, 0.009, 0.011), thread=True, owner=name)
        pad("躯干", (0, 0.054, 0.057), (0.087, 0.107, 0.069), ivory, 0.0062)
        pad("头部", (0, -0.094, 0.069), (0.108, 0.100, 0.081), ivory, 0.006,
            mask=lambda x, y, z: np.where(z > 0, np.clip(np.hypot(x / 0.060, y / 0.052) - 0.40, 0.46, 1), 1))

        def mark(label, x, y, w, d, mat, yaw=0):
            h = 0.081 * np.sqrt(1 - (x / 0.108)**2 - (y / 0.100)**2)
            shell(root, label, (x, y - 0.094, 0.069 + h + 0.001), (w, d, 0.0036),
                  mat, angles=(-0.81*y/0.1, 0.75*x/0.108, yaw), n=40)

        mark("鼻尖", 0, -0.004, 0.009, 0.005, ink)
        mark("鼻下", 0, 0.003, 0.002, 0.009, ink)
        mark("舌尖包边", 0, 0.020, 0.012, 0.014, ink)
        shell(root, "舌尖", (0, -0.074, 0.153), (0.009, 0.010, 0.003), red[0], angles=(-0.16, 0, 0))
        for s, side in ((1, "左"), (-1, "右")):
            pad(side + "垂耳", (s * 0.095, -0.105, 0.044), (0.026, 0.067, 0.047),
                ivory, 0.0055, (0.28, 0, s * 0.14))
            pad(side + "手", (s * 0.082, 0.037, 0.085), (0.028, 0.043, 0.031),
                ivory, 0.0052, (0.23, 0, s * 0.23))
            pad(side + "脚", (s * 0.044, 0.154, 0.040), (0.039, 0.061, 0.042),
                ivory, 0.005, (0.22, 0, -s * 0.14))
            pad(side + "领结", (s * 0.029, -0.008, 0.133), (0.031, 0.021, 0.014),
                red, 0.004, (-0.20, s * 0.26, s * 0.10))
            mark(side + "眼", s * 0.037, -0.021, 0.007, 0.005, ink)
            mark(side + "笑弧", s * 0.014, 0.010, 0.016, 0.0025, ink, -s * 0.25)
        pad("领结中心", (0, -0.008, 0.140), (0.015, 0.016, 0.014), red, 0.004)
    return root, group_coat(root, name)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", required=True, type=Path, help="新的输出目录")
    parser.add_argument("--preview", action="store_true")
    parser.add_argument("--all-toys", action="store_true", help="同时替换茶几和侧几靠偶")
    parser.add_argument("--before", action="store_true", help="仅在原版上渲染相同镜头")
    parser.add_argument("--size", type=int, default=100, choices=range(1, 101), metavar="PERCENT")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    folder = args.out.resolve()
    scene = bpy.context.scene
    old, = [o for o in scene.objects if o.get(PATH) == ASSET]
    if old.type != "MESH" or old.children or scene.frame_end != 26:
        parser.error("需要未替换靠偶的 R3.5 编辑版")
    folder.mkdir(parents=True, exist_ok=False)
    cameras(scene, args.all_toys)
    scene.cycles.samples = 96
    scene.cycles.adaptive_threshold = 0.014
    if args.before:
        render(scene, folder, (27, 28, 29, 15), args.size)
        return

    root, pile = plush(old)
    if args.all_toys:
        for green in (False, True):
            toy, fibers = table_toy(scene, green)
            print(toy.name, sum(len(o.data.curves) for o in fibers.objects))
    scene.frame_set(15 if args.all_toys else 27)
    for area in bpy.context.screen.areas:
        if area.type == "VIEW_3D":
            region = area.spaces.active.region_3d
            region.view_location = ORIGIN + Vector((0, 0, 0.21))
            region.view_distance = 1.25
            region.view_perspective = "CAMERA"
            area.spaces.active.overlay.show_overlays = False
    bpy.ops.object.select_all(action="DESELECT")
    root.select_set(True)
    bpy.context.view_layer.objects.active = root
    guide = bpy.data.texts["启林37 · 编辑说明.txt"]
    guide.from_string(guide.as_string().replace("第 2 帧，可自由旋转查看室内", "第 27 帧，按小键盘 0 退出相机视图")
                      .replace("1–26", "1–29").replace("R3.5 编辑版", "R3.5 灰色靠偶试作\n"
                      "27 整只靠偶，28 侧面，29 绒面与绣片。15 查看接待区。按 F12 看短绒。\n"
                      "选沙发靠偶移动整只。沙发区下的「灰色靠偶 · 短绒」集合可单独隐藏。\n"
                      "各部位下挂独立毛发，网格改形后需重新梳理毛发。各灰色部件共用底布和短绒材质。"))
    if args.all_toys:
        guide.from_string(guide.as_string().replace("灰色靠偶试作", "三只靠偶短绒版")
                          .replace("第 27 帧", "第 15 帧").replace("1–29", "1–31")
                          .replace("27 整只靠偶", "30 茶几白色靠偶，31 侧几绿色靠偶。各有独立短绒集合。\n27 灰色靠偶"))
    guide.cursor_set(0)
    count = sum(len(o.data.curves) for o in pile.objects)
    print("短绒根数", count, "靠偶子件", len(root.children_recursive))
    scene.render.filepath = "//renders/"
    bpy.ops.wm.save_as_mainfile(filepath=str(folder / "Wushan-Zhanguan-Plush.blend"), compress=True)
    if args.preview:
        if args.all_toys:
            render(scene, folder, (30, 31, 15), args.size)
            return
        render(scene, folder, (27, 28, 29, 15), args.size)
        pile.hide_render = True
        try:
            render(scene, folder / "without_hair", (29,), args.size)
        finally:
            pile.hide_render = False


if __name__ == "__main__":
    main()
