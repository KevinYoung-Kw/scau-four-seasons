# SPDX-License-Identifier: GPL-3.0-only
"""启林 37 灯箱版 → 办公椅版。椅子局部坐标以米为单位，正面朝 -Y。"""

import argparse
from math import cos, exp, pi, sin, tau
from pathlib import Path
import sys

import bmesh
import bpy
from mathutils import Vector as V
import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from surfaces import place  # noqa: E402

PATH = "部件路径"
FIRST = "工作椅/东排弓形椅 01"
WHITE = "测试工位/人体工学转椅"
X, Y, Z = (V(v) for v in ((1, 0, 0), (0, 1, 0), (0, 0, 1)))


def cameras(scene):
    group = scene.camera.users_collection[0]
    shots = [
        ("东排弓形椅", (-.295, 4.014, 1.078), (-.66, 4.895, .718), 31, 9),
        ("工位转椅", (2.065, 8.43, 1.32), (1.04, 7.4, .648), 22, 11),
        ("接待椅", (-1.93, 3.82, 1.14), (-1.16, 3.018, .705), 31, 11),
        ("头枕与腰托", (1.644, 6.405, 1.321), (1.066, 7.203, .933), 33, 9),
        ("弓形底架与坐垫", (-.292, 4.02, .423), (-.76, 4.883, .302), 25, 11),
    ]
    scene.frame_end = 36 + len(shots)
    for i, (name, eye, target, lens, fstop) in enumerate(shots, 37):
        title = f"{i} · {name}"
        data = bpy.data.cameras.new(title)
        obj = bpy.data.objects.new(title, data)
        group.objects.link(obj)
        obj.location = eye
        ray = V(target) - V(eye)
        obj.rotation_euler = ray.to_track_quat("-Z", "Y").to_euler()
        data.lens, data.clip_start = lens, .01
        data.sensor_fit = "HORIZONTAL"
        data.dof.use_dof = True
        data.dof.aperture_fstop = fstop
        data.dof.focus_distance = ray.length - .033
        scene.timeline_markers.new(title, frame=i).camera = obj


def textile():
    """周期纹样的 R 是纱线覆盖率，G 是起伏，B 是丝束明暗。用打包图保留远景滤波。"""
    n = 512
    y, x = (np.indices((n, n)) + .5) * (8 / n)
    # 相邻行错半格，菱形孔两侧各有一股回绕的长丝。
    dx = (x + np.floor(y) * .5) % 1 - .5
    dy = y % 1 - .5
    r = (abs(dx / .364) ** 1.55 + abs(dy / .416) ** 1.55) ** (1/1.55)
    cover = np.clip((r - .97) * 18, 0, 1)
    thread = np.sin(4 * tau * (x + .5 * y)) * np.sin(4 * tau * (x - .5 * y))
    ridge = np.exp(-((r - 1.25) / .26) ** 2)
    relief = cover * (.48 + .33 * ridge + .15 * thread)
    value = .42 + .25 * thread + .27 * ridge + .06 * np.cos(tau * 12 * y)
    pixels = np.stack((cover, relief, value, np.ones_like(x)), axis=-1).astype('f')
    image = bpy.data.images.new("椅背 · 错行双股编织", n, n, alpha=False)
    image.colorspace_settings.name = "Non-Color"
    image.pixels.foreach_set(pixels.ravel())
    image.update()
    image.pack()
    return image


def material(title, rgb, rough, metal=0, grain=950, sheen=0, weave=None):
    mat = bpy.data.materials.new("椅 · " + title)
    if not mat.node_tree:
        mat.use_nodes = True
    mat.diffuse_color = (*rgb, 1)
    mat.roughness, mat.metallic = rough, metal
    tree = mat.node_tree
    link = tree.links.new
    bs = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
    bs.inputs["Metallic"].default_value = metal
    bs.inputs["Sheen Weight"].default_value = sheen
    bs.inputs["Sheen Roughness"].default_value = .6
    bs.inputs["Specular IOR Level"].default_value = .35 if sheen else .48
    tex = tree.nodes.new("ShaderNodeTexCoord")
    grain_node = tree.nodes.new("ShaderNodeTexNoise")
    grain_node.inputs["Scale"].default_value = grain
    grain_node.inputs["Detail"].default_value = 2
    link(tex.outputs["Object"], grain_node.inputs["Vector"])
    noise = grain_node.outputs["Fac"]
    height = tint = noise
    if weave:
        tile = tree.nodes.new("ShaderNodeTexImage")
        tile.image = weave
        tile.label = "红 · 覆盖率　绿 · 起伏　蓝 · 明暗"
        link(tex.outputs["UV"], tile.inputs["Vector"])
        separate = tree.nodes.new("ShaderNodeSeparateColor")
        link(tile.outputs["Color"], separate.inputs[0])
        alpha, height, tint = list(separate.outputs)[:3]
        if rgb[0] > .1:
            # 浅色网的衬纱让背景略微透出。
            backing = tree.nodes.new("ShaderNodeMapRange")
            backing.label = "浅灰衬纱"
            backing.inputs[3].default_value = .48
            link(alpha, backing.inputs[0])
            alpha = backing.outputs[0]
        link(alpha, bs.inputs["Alpha"])
        mat.surface_render_method = 'DITHERED'
    elif sheen:
        # 座面与侧边用同一份米制坐标，顺纱形成细肋。
        scale = tree.nodes.new("ShaderNodeVectorMath")
        scale.operation = 'MULTIPLY'
        scale.inputs[1].default_value = (1, .32, .82)
        link(tex.outputs["Object"], scale.inputs[0])
        rib = tree.nodes.new("ShaderNodeTexNoise")
        rib.inputs["Scale"].default_value = 1860
        rib.inputs["Detail"].default_value = 1.2
        link(scale.outputs[0], rib.inputs[0])
        height = rib.outputs["Fac"]
        # 细密斜纹叠在纱线毛羽上，避免大块同色布面只剩平滑的亮边。
        band = tree.nodes.new("ShaderNodeTexWave")
        band.bands_direction = "DIAGONAL"
        band.inputs["Scale"].default_value = 176
        band.inputs["Distortion"].default_value = 1.35
        band.inputs["Detail Scale"].default_value = 2.0
        link(tex.outputs["Object"], band.inputs["Vector"])
        mix = tree.nodes.new("ShaderNodeMixRGB")
        mix.inputs[0].default_value = .36
        link(height, mix.inputs[1])
        link(band.outputs["Fac"], mix.inputs[2])
        height = tint = mix.outputs[0]

    def remap(source, midpoint, delta, target):
        m = tree.nodes.new("ShaderNodeMapRange")
        m.inputs[3].default_value, m.inputs[4].default_value = midpoint-delta, midpoint+delta
        link(source, m.inputs[0])
        link(m.outputs[0], bs.inputs[target])
    remap(noise, rough, .105 if not metal else .057, "Roughness")
    ramp = tree.nodes.new("ShaderNodeValToRGB")
    delta = .55 if sheen else .07
    for el, factor in zip(ramp.color_ramp.elements, (1-delta, 1+delta)):
        el.color = (*(c*factor for c in rgb), 1)
    link(tint, ramp.inputs[0])
    link(ramp.outputs[0], bs.inputs["Base Color"])
    bump = tree.nodes.new("ShaderNodeBump")
    bump.inputs["Distance"].default_value = .00043 if sheen else .000065
    bump.inputs["Strength"].default_value = .46 if sheen else .18
    link(height, bump.inputs["Height"])
    link(bump.outputs[0], bs.inputs["Normal"])
    place(tree)
    return mat


def palette(white, weave):
    return {
        "body": material("暖白注塑", (.69, .668, .611), .38) if white else
                material("炭黑注塑", (.014, .017, .022), .365),
        "edge": material("雾灰嵌条", (.40, .415, .426), .45) if white else
                material("压网胶条", (.006, .007, .009), .53),
        "pad": material("浅灰扶手", (.53, .528, .515), .51) if white else
               material("软触扶手", (.022, .024, .028), .486),
        "net": material("银灰网", (.30, .343, .445), .67, sheen=.14, weave=weave) if white else
               material("石墨网", (.016, .019, .024), .665, sheen=.103, weave=weave),
        "cloth": material("冷灰座布", (.249, .272, .352), .73, grain=590, sheen=.185) if white else
                 material("墨黑座布", (.017, .019, .024), .75, grain=570, sheen=.163),
        "piping": material("灰滚边", (.20, .217, .257), .67, sheen=.10) if white else
                  material("黑滚边", (.006, .007, .009), .68, sheen=.085),
        "steel": material("拉丝钢", (.43, .46, .5), .25, .94),
        "finish": material("缎黑烤漆", (.015, .018, .022), .248, .14),
        "rubber": material("防滑胶", (.009, .011, .014), .62),
    }


def power(a, exponent):
    return abs(a)**exponent * (1 if a >= 0 else -1)


def bezier(start, *segments, steps=12):
    points = [V(start)]
    for handle1, handle2, end in segments:
        p, a, b, c = points[-1], V(handle1), V(handle2), V(end)
        for i in range(1, steps + 1):
            t = i / steps
            points.append(p*(1-t)**3 + a*(3*t*(1-t)**2) + b*(3*t*t*(1-t)) + c*t**3)
    return points


def rounded(points, radius, steps=10):
    """直管与圆弯之间相切，radius 是从折点到切点的距离。"""
    pts = [V(p) for p in points]
    result = [pts[0]]
    for a, b, c in zip(pts, pts[1:], pts[2:]):
        u, v = (a-b).normalized(), (c-b).normalized()
        r = min(radius, (a-b).length*.45, (c-b).length*.45)
        mid = b + (u+v) * (r/(1+u.dot(v)))
        start, end = b + r*u - mid, b + r*v - mid
        result.extend(mid + start.normalized().slerp(end.normalized(), i/steps)*start.length for i in range(steps+1))
    return result + [pts[-1]]


class Part:
    """在椅子坐标中放样，最后将网格转至各自原点。"""
    def __init__(self, origin):
        self.origin = V(origin)
        self.verts, self.faces, self.keys = [], [], []
        self.slots = []

    def loft(self, key, rows, loop=False, caps=True):
        if key not in self.slots:
            self.slots.append(key)
        index = self.slots.index(key)
        start, n = len(self.verts), len(rows[0])
        for row in rows:
            self.verts.extend(row)
        for j in range(len(rows) if loop else len(rows)-1):
            a = start + j*n
            b = start + ((j+1) % len(rows))*n
            for i in range(n):
                k = (i+1) % n
                self.faces.append((a+i, a+k, b+k, b+i))
                self.keys.append(index)
        if not loop and caps:
            end = len(self.verts)
            self.faces.extend((tuple(reversed(range(start, start+n))), tuple(range(end-n, end))))
            self.keys.extend((index, index))

    def bar(self, key, points, width, depth=None, axis=X, shape=1, n=16, loop=False):
        """用给定截面轴扫掠。width 和 depth 是半径，允许沿路径渐变。"""
        points = [V(p) for p in points]
        rows = []
        for i, center in enumerate(points):
            prev = points[i-1] if i or loop else center
            nxt = points[(i+1) % len(points)] if loop or i+1 < len(points) else center
            tangent = ((center-prev).normalized() + (nxt-center).normalized()).normalized()
            side = tangent.cross(axis).normalized()
            across = side.cross(tangent)
            t = i/(len(points)-1)
            w = width(t) if callable(width) else width
            d = depth(t) if callable(depth) else depth or w
            rows.append([center + across*(w*power(cos(tau*j/n), shape))
                          + side*(d*power(sin(tau*j/n), shape)) for j in range(n)])
        self.loft(key, rows, loop)

    def turned(self, key, position, axis, profile, n=28):
        # 水平轮轴从竖直方向起算，保证胎面有采样点恰落在地面上。
        u = Z if axis.z == 0 else axis.orthogonal().normalized()
        v = axis.cross(u)
        ring = [u*cos(tau*i/n) + v*sin(tau*i/n) for i in range(n)]
        self.loft(key, [[V(position) + axis*h + vec*r for vec in ring] for h, r in profile])

    def mesh(self, name, mats, white):
        me = bpy.data.meshes.new(name)
        me.from_pydata([v-self.origin for v in self.verts], [], self.faces)
        for key in self.slots:
            me.materials.append(mats[key])
        me.polygons.foreach_set('material_index', self.keys)
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        for f in bm.faces:
            f.smooth = len(f.verts) <= 4
        bm.to_mesh(me)
        bm.free()
        if "net" in self.slots:
            uv = me.uv_layers.new(name="网布 · 织距")
            pitch = .00258 if white else .00425
            for loop in me.loops:
                x, _, z = me.vertices[loop.vertex_index].co + self.origin
                uv.data[loop.index].uv = (x/(pitch*8), z/(pitch*7))
        me.update()
        if me.validate():
            raise ValueError(name)
        return me


def cushion(parts):
    base = parts[""] = Part((0, 0, 0))
    foam = parts["坐垫"] = Part((0, 0, .446))
    seam = parts["坐垫/滚边"] = Part((0, 0, .456))

    def ring(r, h, mound=0):
        row = []
        for i in range(96):
            t = tau*i/96
            x, y = r*power(cos(t), .45), r*power(sin(t), .45)
            # 前沿下卷、两翼抬升，后半段坐骨区微凹。
            z = h + mound*(.009*x*x - .011*exp(-3*x*x-5*(y-.26)**2)
                           - .014*max(-y, 0)**4 + .006*max(y, 0)**2)
            side = .228*x*(1-.042*y) - .009*x**5*exp(-15*(y+.46)**2)
            rear = .218*y-.008 - .012*max(y, 0)**4
            row.append(V((side, rear, z)))
        return row

    base.loft("body", [ring(r, z) for r, z in [
        (.79, .392), (.843, .393), (.922, .398), (.966, .407), (.981, .413),
        (.981, .417), (.976, .42), (.957, .422)]])
    base.bar("edge", ring(.978, .419), .0018, axis=Z, loop=True, n=8)
    rows = [ring(*p) for p in [(.91, .417), (.97, .42), (.992, .424, .12),
            (1, .432, .29), (1.002, .443, .52), (.998, .452, .75), (.994, .456, .83),
            (.994, .459, .86), (.984, .464, .94), (.965, .469, .98), (.936, .473, 1)]]
    rows += [ring(.9*i/18, .476 + .003*(1-i/18), 1) for i in range(18, 0, -1)]
    foam.loft("cloth", rows)
    seam.bar("piping", ring(.995, .4565, .835), .00165, axis=Z, n=10, loop=True)



def back_y(x, z, white):
    t = (z-.49) / (.535 if white else .47)
    return .226 + (.083 if white else .062)*t - .057*sin(pi*t) - .037*(x/.223)**2


def outline(white):
    """内外两道闭合样条分别决定网孔边界和注塑外缘，肩部没有拼接球。"""
    if white:
        outer = bezier((0, 1.037),
            ((.075, 1.037), (.154, 1.037), (.204, 1.036)),
            ((.224, 1.035), (.234, 1.026), (.233, 1.005)),
            ((.231, .899), (.183, .767), (.191, .571)),
            ((.193, .515), (.21, .487), (.154, .481)),
            ((.113, .477), (.064, .473), (0, .473)))
        inner = bezier((0, 1.010),
            ((.075, 1.010), (.150, 1.011), (.192, 1.01)),
            ((.203, 1.009), (.205, 1.003), (.205, .991)),
            ((.205, .9), (.153, .753), (.162, .575)),
            ((.164, .535), (.175, .517), (.143, .513)),
            ((.11, .509), (.059, .506), (0, .506)))
    else:
        outer = bezier((0, .966),
            ((.051, .966), (.099, .971), (.164, .961)),
            ((.225, .952), (.245, .926), (.229, .847)),
            ((.22, .802), (.188, .71), (.177, .641)),
            ((.174, .626), (.159, .672), (.119, .659)),
            ((.08, .645), (.046, .628), (0, .628)), steps=16)
        inner = bezier((0, .919),
            ((.042, .919), (.08, .947), (.149, .933)),
            ((.197, .923), (.208, .904), (.196, .85)),
            ((.18, .778), (.164, .75), (.147, .728)),
            ((.138, .716), (.13, .704), (.108, .694)),
            ((.073, .678), (.042, .668), (0, .668)), steps=16)
    def mirror(half):
        return half + [V((-x, z)) for x, z in half[-2:0:-1]]
    return mirror(inner), mirror(outer)


def panel(frame, binding, net, inner, outer, surface, middle, depth=1):
    def ring(t, offset):
        row = []
        for a, b in zip(inner, outer):
            x, z = a.lerp(b, t)
            row.append(V((x, surface(x, z) + offset*depth, z)))
        return row
    profile = [(0, -.008), (.012, -.011), (.056, -.013), (.14, -.014),
               (.20, -.0138), (.265, -.013), (.36, -.014), (.70, -.015),
               (.82, -.0145), (.925, -.012), (.985, -.008), (1, -.003),
               (.997, .006), (.965, .011), (.88, .015), (.74, .017),
               (.38, .017), (.19, .015), (.071, .012), (.018, .008), (0, .004)]
    frame.loft("body", [ring(*p) for p in profile], loop=True)
    # 前后两道嵌压边，中间的网布向内多留一截，避免斜视漏光。
    binding.loft("edge", [ring(*p) for p in [
        (-.055, -.003), (-.046, -.009), (.01, -.012), (.072, -.014),
        (.136, -.0147), (.18, -.013), (.15, -.008), (.075, .008),
        (.056, .012), (-.016, .010), (-.055, .005)]], loop=True)
    rows = []
    for i in range(18, 0, -1):
        row = []
        for pt in ring(.025, 0):
            x, z = V((0, middle)).lerp(V((pt.x, pt.z)), i/18)
            row.append(V((x, surface(x, z), z)))
        rows.append(row)
    net.loft("net", rows, caps=False)
    # 中心三角扇只占很小面积。外周是网布唯一的开口边。
    center = len(net.verts)
    net.verts.append(V((0, surface(0, middle), middle)))
    n = len(inner)
    for i in range(n):
        net.faces.append((center-n+i, center-n+(i+1)%n, center))
        net.keys.append(0)


def backrest(parts, white):
    frame = parts["网背"] = Part((0, .19, .456))
    center = .754 if white else .808
    bead = parts["网背/压条"] = Part((0, .23, center))
    net = parts["网背/编织面"] = Part(bead.origin)
    lumbar = parts["网背/腰托"] = Part((0, .189, .688 if white else .582))

    def surface(x, z):
        return back_y(x, z, white)

    panel(frame, bead, net, *outline(white), surface, center)
    for sign in (-1, 1):
        if white:
            path = bezier((.156*sign, .106, .405),
                ((.183*sign, .173, .403), (.184*sign, .205, .439), (.181*sign, .193, .518)))
            frame.bar("body", path, .016, .019, shape=.43)
            tab = V((.181*sign, surface(.181, .694)+.019, .694))
            lumbar.bar("body", [tab-.045*Z, tab+.045*Z], .017, .012, shape=.39)
        else:
            path = bezier((.155*sign, .105, .404),
                ((.207*sign, .151, .396), (.183*sign, .206, .427), (.18*sign, .189, .511)),
                ((.177*sign, .174, .574), (.183*sign, .154, .652), (.181*sign, .179, .728)))
            frame.bar("body", path, lambda t: .0185-.007*t**5, lambda t: .017-.006*t**4, shape=.55, n=20)
            # 实拍上缘的小紧固件。
            p = V((sign*.041, surface(.041, .946)+.016, .946))
            frame.turned("finish", p, Y, [(-.002, .0054), (.0015, .0054), (.002, .0046)])
            frame.turned("steel", p, Y, [(.0019, .003), (.0025, .003), (.0028, .0025)], 16)
            frame.turned("edge", p, Y, [(.0027, .00155), (.00284, .00155)], 6)
    if white:
        path = [V((x, surface(x, .694)+.031, .694-.006*(x/.18)**2))
                for x in np.linspace(-.181, .181, 32)]
        lumbar.bar("body", path, lambda t: .03+.009*sin(pi*t), .009, Z, .38, 24)
        lumbar.bar("pad", [p-.009*Y for p in path], .027, .007, Z, .45)
    else:
        for i in range(2):
            path = [V((x, surface(x, .631)+.005, .629 - .016*i + .043*(x/.15)**2))
                    for x in np.linspace(-.15, .15, 36)]
            frame.bar("body", path, .0055, .012, Z, .56)
        # 中间承力脊、透空腰托与两侧的扇形收边。
        path = bezier((0, .173, .408), ((0, .267, .447), (0, .189, .533), (0, .202, .649)))
        frame.bar("body", path, lambda t: .029+.037*t**4, .014, shape=.44, n=20)
        for j in range(7):
            z = .509+j*.015
            w = .119-.014*sin(j*pi/6)
            row = [V((x*w, .179-.023*x*x-.009*sin(j*pi/6), z+.012*x*x))
                   for x in np.linspace(-1, 1, 22)]
            lumbar.bar("body", row, .0052, .006, Z, .54, 12)
        for s in (-1, 1):
            path = [V((s*(.119-.014*sin(t*pi)), .156-.009*sin(t*pi), .521+.09*t))
                    for t in np.linspace(0, 1, 16)]
            lumbar.bar("body", path, .0058, .007, shape=.67)
        lumbar.bar("body", [(0, .174, .509), (0, .177, .614)], .021, .011, shape=.43)
        lumbar.bar("body", [(0, .178, .566), (0, .21, .566)], .017, .026, shape=.5)


def arms(parts, white):
    for s, name in [(-1, "左扶手"), (1, "右扶手")]:
        arm = parts[name] = Part((s*.209, .122, .432))
        pad = parts[name+"/扶手面"] = Part((s*.218, 0, .642))
        x = s*.219
        path = bezier((s*.191, -.091, .411),
            ((s*.254, -.093, .416), (s*.239, -.114, .511), (s*.224, -.134, .566)),
            ((s*.222, -.145, .596), (x, -.144, .619), (x, -.102, .627)),
            ((x, -.064, .635), (x, .038, .633), (x, .088, .629)),
            ((x, .123, .626), (x, .156, .613), (s*.18, .166, .602)), steps=10)
        arm.bar("body", path, lambda t: .0135+.005*sin(t*pi)**2,
                lambda t: .010+.008*cos(t*pi)**4, shape=.48, n=20)
        # 接头带沉孔和轴帽。
        hub = V((s*.191, .166, .602))
        arm.turned("body", hub, X*s, [(-.023, .019), (.012, .021), (.016, .019)])
        arm.turned("edge", hub, X*s, [(.0155, .012), (.0165, .012), (.017, .010)])
        arm.turned("pad", hub, X*s, [(.0166, .0085), (.0174, .0085), (.018, .007)])
        # 左右扶手宽度受接待区原有 0.50 m 椅距约束。
        for key, dz, w, h in [("edge", -.007, .024, .006), ("body" if white else "pad", .002, .027, .01)]:
            rows = []
            for i in range(41):
                t = -cos(pi*(i+.32)/40.64)
                taper = (1-t**8)**.37
                p = V((x+s*.002*(1-t*t), -.011+.148*t, .646-.009*t*t+.002*t+dz))
                rows.append([p + X*(w*taper*power(cos(tau*j/24), .61))
                              + Z*(h*taper*power(sin(tau*j/24), .8)) for j in range(24)])
            pad.loft(key, rows)


def sled(parts):
    rail = parts["底架"] = Part((0, 0, 0))
    feet = parts["底架/防滑脚垫"] = Part((0, 0, .009))
    # 一根连续弯管跨过后横档，沿切线平行移动截面，避免弯角处扭结。
    half = [(.207, .138, .389), (.207, -.203, .389),
            (.207, -.212, .0185), (.207, .198, .0185)]
    path = rounded(half + [(-x, y, z) for x, y, z in reversed(half)], .046, 12)
    rows, u = [], X
    for i, p in enumerate(path):
        tangent = ((p-path[max(0, i-1)]).normalized() + (path[min(len(path)-1, i+1)]-p).normalized()).normalized()
        v = tangent.cross(u).normalized()
        u = v.cross(tangent)
        rows.append([p + .0125*(cos(tau*j/24)*u + sin(tau*j/24)*v) for j in range(24)])
    rail.loft("finish", rows)
    for s in (-1, 1):
        x = s*.207
        rail.turned("rubber", (x, .138, .389), Y, [(-.001, .0126), (.002, .0127), (.004, .010)])
        for y in (-.124, .115):
            rail.bar("body", [(s*.139, y, .398), (s*.209, y, .398)], .016, .020, Z, .45)
            rail.turned("steel", (s*.163, y, .38), Z, [(0, .006), (.001, .008), (.004, .008)], 20)
            rail.turned("edge", (s*.163, y, .38), Z, [(-.0001, .003), (.001, .003)], 6)
            rows = []
            for r, z in [(.84, 0), (.97, .0015), (1, .004), (1, .009), (.98, .012), (.91, .014)]:
                rows.append([V((x+.016*r*power(cos(tau*i/24), .48),
                                y+.029*r*power(sin(tau*i/24), .48), z)) for i in range(24)])
            feet.loft("rubber", rows)
            feet.turned("rubber", (x, y, .0185), Y, [
                (-.022, .0126), (-.020, .0138), (.020, .0138), (.022, .0126)])


def prototype(white, weave):
    parts = {}
    mats = palette(white, weave)
    cushion(parts)
    backrest(parts, white)
    arms(parts, white)
    if white:
        swivel(parts)
        headrest(parts)
    else:
        sled(parts)
    return {key: (part.origin, part.mesh(key or "座壳", mats, white)) for key, part in parts.items()}


def install(root, prototype):
    """沿用原来的主体和已存在的部件。每件网格和材质都可以单独修改。"""
    old = {o[PATH]: o for o in root.children}
    by_key = {"": root}
    for key, (origin, template) in prototype.items():
        path = root[PATH] + "/" + key if key else root[PATH]
        label = path.split("/", 1)[1].replace("/", " · ")
        obj = old.pop(path, None) if key else root
        data = template.copy()
        if obj is None:
            obj = bpy.data.objects.new(label, data)
            root.users_collection[0].objects.link(obj)
            obj[PATH] = path
        else:
            prior = obj.data
            obj.data = data
            if prior.users == 0:
                bpy.data.meshes.remove(prior)
        data.name = obj.name
        if key:
            parent_key = key.rpartition("/")[0]
            obj.parent = by_key[parent_key]
            obj.matrix_parent_inverse.identity()
            obj.rotation_euler = (0, 0, 0)
            obj.location = origin - prototype[parent_key][0]
        for i, mat in enumerate(data.materials):
            local = mat.copy()
            local.name = mat.name + " · " + label
            data.materials[i] = local
        by_key[key] = obj
    if old:
        raise ValueError(f"未知的旧组件 {list(old)}")
    print(root.name, len(by_key), sum(len(o.data.polygons) for o in by_key.values()), flush=True)


def swivel(parts):
    base = parts["底架"] = Part((0, 0, 0))
    lift = parts["底架/气杆与托盘"] = Part((0, 0, .159))
    base.turned("body", (0, 0, 0), Z,
                [(.107, .045), (.112, .052), (.132, .054), (.157, .049), (.161, .044)], 48)
    lift.turned("steel", (0, 0, 0), Z, [(.118, .024), (.353, .024), (.356, .022)], 40)
    lift.turned("body", (0, 0, 0), Z, [(.151, .037), (.158, .039), (.268, .035), (.273, .033)], 40)
    lift.turned("edge", (0, 0, 0), Z, [(.269, .033), (.274, .033), (.276, .031)], 40)
    lift.turned("finish", (0, 0, 0), Z, [(.339, .036), (.345, .04), (.368, .041)], 32)
    lift.bar("finish", [(0, -.086, .375), (0, .11, .375)], .088, .02, shape=.34, n=28)
    lift.bar("steel", rounded([(.068, .013, .374), (.135, .016, .356), (.161, -.044, .35)], .015),
             .0045, axis=Z)
    lift.bar("rubber", [(.153, -.024, .351), (.178, -.093, .348)], .008, .018, Z, .49)
    for i in range(5):
        theta = i*tau/5+.35
        spoke = X*cos(theta) + Y*sin(theta)
        cross = Z.cross(spoke)
        path = [spoke*(.036+.251*t)+Z*(.135-.055*t+.009*sin(pi*t)) for t in np.linspace(0, 1, 19)]
        base.bar("body", path, lambda t: .031-.015*t, lambda t: .021-.011*t, cross, .44, 24)
        tip = .287*spoke
        base.turned("body", tip, Z, [(.065, .015), (.067, .017), (.085, .017), (.091, .013)])
        wheel = parts[f"底架/脚轮 {i+1:02}"] = Part(tip + .062*Z)
        wheel.turned("steel", tip, Z, [(.048, .008), (.066, .008)])
        axis = V((-sin(theta+.55), cos(theta+.55), 0))
        center = tip + .029*Z + axis.cross(Z)*.013
        wheel.bar("finish", [tip+.056*Z, center], .009, .016, axis, .58)
        for s in (-1, 1):
            wheel.turned("rubber", center, axis*s, [
                (.004, .025), (.005, .028), (.007, .029), (.017, .029), (.019, .028),
                (.020, .025), (.020, .021), (.019, .020)], 32)
            wheel.turned("finish", center, axis*s, [(.018, .019), (.02, .019), (.021, .017)], 32)
            wheel.turned("edge", center, axis*s, [(.0205, .011), (.0215, .011), (.022, .009)], 24)


def headrest(parts):
    # 背面弧形托叉、伸缩套与横向转轴。
    fork = parts["头枕"] = Part((0, .325, 1.033))
    fork.bar("body", [(0, .319, 1.016), (0, .328, 1.067)], .036, .017, shape=.44, n=24)
    fork.bar("edge", [(0, .329, 1.063), (0, .33, 1.071)], .031, .014, shape=.45)
    fork.bar("body", [(0, .33, 1.068), (0, .34, 1.119)], .027, .012, shape=.42)
    fork.turned("body", (0, .338, 1.108), X, [
        (-.043, .014), (-.04, .018), (.04, .018), (.043, .014)])
    for s in (-1, 1):
        fork.turned("edge", (0, .338, 1.108), X*s, [(.042, .011), (.044, .011), (.045, .009)])
        path = bezier((0, .344, 1.11),
            ((s*.08, .344, 1.11), (s*.117, .30, 1.161), (s*.138, .282, 1.177)), steps=20)
        fork.bar("body", path, lambda t: .015+.007*t*t, .01, Z, .56, 20)
    edge = parts["头枕/包边"] = Part((0, .305, 1.144))
    cloth = parts["头枕/枕面"] = Part(edge.origin)
    def loop(w, h):
        return [V((w*power(cos(t), .44), 1.144+h*power(sin(t), .56)))
                for t in np.linspace(0, -tau, 88, endpoint=False)]
    panel(fork, edge, cloth, loop(.134, .059), loop(.148, .072),
          lambda x, z: .296-.033*(x/.148)**2+.25*(z-1.144), 1.144, .73)


def build(scene):
    by_path = {o[PATH]: o for o in scene.objects if PATH in o}
    roots = sorted(p.rsplit("/", 1)[0] for p in by_path if p.endswith("/网背"))
    if len(roots) != 9 or FIRST not in roots or WHITE not in roots:
        raise ValueError(f"办公椅清单与灯箱版不同 {roots}")
    weave = textile()
    for white in (False, True):
        templates = prototype(white, weave)
        for path in roots:
            if (path == WHITE) == white:
                install(by_path[path], templates)
        for _, mesh in templates.values():
            bpy.data.meshes.remove(mesh)

    # 此处原来座壳、左扶手和椅背穿过沙发右扶手。只把这一把往桌下推。
    by_path["接待台/接待椅 01"].location.x += .105
    head = by_path[WHITE+"/头枕"]
    head.parent = by_path[WHITE+"/网背"]
    head.location -= head.parent.location
    for obj in [head, *head.children]:
        obj[PATH] = obj[PATH].replace("/头枕", "/网背/头枕")
    cameras(scene)
    scene["办公椅版"] = len(roots)
    guide = bpy.data.texts["启林37 · 编辑说明.txt"]
    guide.from_string(
        "启林 37 · 办公椅版\n"
        "37 东排弓形椅，38 测试转椅，39 接待椅，40 白椅头枕与腰托，41 弯管底架。4、12 看工作岛。\n"
        "选「工作椅」「接待台」「测试工位」集合里的椅子主体移动整把。主体原点在地面。\n"
        "网背带动压条、编织面、腰托和白椅头枕。坐垫带动滚边，底架带动脚垫或轮组。\n"
        "网格、材质可逐件编辑。网纹共用内置图，编辑「网布 · 织距」UV 可改局部密度。\n"
        "接待椅 01 向桌下移了 10.5 cm，避让沙发。以下为前版说明。\n\n"
        + guide.as_string().replace("打开时位于第 3 帧", "打开时位于第 37 帧"))
    guide.cursor_set(0)
    scene.frame_set(37)
    bpy.ops.object.select_all(action="DESELECT")
    focus = by_path[FIRST]
    focus.select_set(True)
    bpy.context.view_layer.objects.active = focus
    for area in bpy.context.screen.areas:
        if area.type == 'VIEW_3D':
            space = area.spaces.active
            space.camera = scene.camera
            space.region_3d.view_perspective = 'CAMERA'
            space.region_3d.view_location = focus.location + .65*Z
            space.region_3d.view_distance = 1.4
            space.overlay.show_overlays = False
    bpy.context.view_layer.update()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args(sys.argv[sys.argv.index("--")+1:])
    scene = bpy.context.scene
    if scene.get("展厅灯箱版") != 20 or scene.get("办公椅版") or scene.frame_end != 36:
        parser.error("请使用尚未改造办公椅的 36 机位展厅灯箱版")
    target = args.out.resolve() / "Wushan-Zhanguan-Chairs.blend"
    if target.exists():
        parser.error("请指定新输出位置，避免覆盖已有工程")
    build(scene)
    target.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(target), compress=True)


if __name__ == "__main__":
    main()
