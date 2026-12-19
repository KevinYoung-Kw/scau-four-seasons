# SPDX-License-Identifier: GPL-3.0-only
"""启林 37 · 从金杯柔光编辑版生成独立材质版。仅用本地已校验的贴图，保留分件和灯光。"""

import argparse
from collections import Counter
from pathlib import Path
import random
import sys

import bpy

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from surface_maps import maps  # noqa: E402


# 各饰面的粗糙度中值、着色倒角半径 mm、凹凸距离 mm。按日景照片估计，非测量值。
FINISH = {
    "乳胶漆": (.69, 1.0, .095),
    "蓝墙漆": (.55, .9, .065),
    "矿物面": (.77, 1.2, .46),
    "浅木": (.365, 2., .96),
    "深木": (.34, .9, .085),
    "织物": (.77, 0, .32),
    "网布": (.72, 0, .075),
    "绸面": (.56, 0, .043),
    "皮纹": (.51, 2.4, .11),
    "浅釉砖": (.163, .67, .032),
    "黑釉砖": (.203, .55, .032),
    "展台": (.259, 1.1, .035),
    "烤漆": (.32, .85, .018),
    "展板": (.425, .85, .025),
    "喷粉钢": (.406, .58, .045),
    "拉丝金属": (.305, .44, .012),
    "抛光金属": (.204, .36, .006),
    "软木": (.82, 1, .49),
    "纸张": (.72, .08, .037),
    "书封与书口": (.446, .82, .034),
    "彩印": (.47, .18, .015),
    "覆膜": (.30, 0, .006),
    "橡胶": (.69, .55, .047),
    "硅胶": (.57, .45, .028),
    "磨砂壳": (.45, .72, .024),
    "釉瓷": (.193, .85, .01),
    "玻璃": (.058, .4, .004),
    "透明板": (.115, .12, .006),
    "屏幕": (.189, 0, .003),
    "水桶": (.162, .32, .014),
    "叶片": (.47, 0, .041),
    "树皮": (.83, 0, .94),
}

# 同一个旧色号可能是梁、书、桌面或机箱，先按分件用途分流。
BY_KEY = {
    kind: label
    for label, kinds in {
        "乳胶漆": "wall plaster mottle",
        "浅木": "beech maple honey oak ply q37_oak_panel",
        "深木": "walnut redwood",
        "矿物面": "concrete stone grout",
        "织物": "woven fur drift",
        "网布": "q37_mesh q37_mist",
        "绸面": "q37_pennant q37_silk",
        "皮纹": "q37_vinyl",
        "浅釉砖": "q37_cream_tile",
        "黑釉砖": "q37_black_tile",
        "展台": "q37_island",
        "烤漆": "q37_portal_red q37_portal_yellow enamel lacquer cobalt trimblue q37_dado_blue scarlet",
        "展板": "q37_magenta q37_pcb_orange",
        "喷粉钢": "sash metalwhite",
        "拉丝金属": "alu ss q37_trim q37_steel rail brass",
        "抛光金属": "ferrule gold brassrim cupgold",
        "软木": "q37_felt",
        "纸张": "paper post boxoak dust blueink",
        "彩印": "q37_paper q37_paint",
        "覆膜": "q37_display q37_party_display q37_plaque",
        "橡胶": "rubber seal",
        "硅胶": "q37_mat_blue silicone vinylblue",
        "磨砂壳": "keycap bin acunit black night graphite satin q37_edge milk ivory periwinkle",
        "玻璃": "glass",
        "透明板": "acrylic",
        "屏幕": "q37_screen ink",
        "水桶": "q37_water_jug",
        "叶片": "q37_ivy_dark",
        "树皮": "q37_bark",
    }.items()
    for kind in kinds.split()
}


def finish(key, path):
    if key == "q37_foliage" or key == "q37_clay" or key in {
        "q37_led", "q37_poster_glow", "q37_party_glow", "strip", "bulb", "greenled"
    }:
        return None  # 发光灯具、光源及无需重做的旧标签材质
    if key in {"q37_paper", "q37_paint"}:
        if any(word in path for word in ("表单", "本", "手册", "证书", "便签", "图书")):
            return "纸张"
        if any(word in path for word in ("牌匾", "制度", "相框", "奖牌")):
            return "覆膜"
        return "彩印"
    if key == "q37_silk" and "绿植" in path:
        return "叶片"
    if key == "q37_hall_blue":
        if "桶装水" in path:
            return "磨砂壳"
        return "蓝墙漆" if path.startswith(("外墙/", "前门洞/", "后门洞/")) or "隔墙" in path else "展板"
    if key in {"q37_mist", "pinefur"} and "水瓶" in path:
        return "水桶" if key == "q37_mist" else "磨砂壳"
    if key in {"graphite", "chalk", "slate"} and path.startswith(("梁板/", "前门洞/")):
        return "乳胶漆"
    if key in {"grey", "chalk", "slate", "board"} and path.startswith(("檐口/", "门前铺装/")):
        return "矿物面"
    if key in {"q37_edge", "satin"} and path.endswith("底架"):
        return "喷粉钢"
    if key == "periwinkle" and "人体工学转椅" in path:
        return "织物"
    if key in {"sash", "graphite", "night", "quartz", "black", "grey"}:
        if any(word in path for word in ("电源线", "充电线", "线缆", "鼠标线", "鼠标垫", "屏线", "吹气球")):
            return "橡胶"
        if any(word in path for word in ("架", "层板", "机箱", "主机", "吊杆", "桌腿", "轨道灯", "井盖")):
            return "喷粉钢"
    if key == "teal" and "马克杯" in path:
        return "釉瓷"
    if ("图书" in path or "书堆" in path) and "书脊标签" not in path:
        return "书封与书口"
    if any(word in path for word in ("硬件彩盒", "纸箱", "封箱", "登记单",
                                     "礼盒", "器材堆", "便笺", "手册", "表单", "记录本", "登记本")):
        return "纸张" if key in {"paper", "dust", "boxoak", "quartz", "beige", "grey"} else "彩印"
    if key.startswith("#") or key == "slate":
        return "展板"
    return BY_KEY.get(key, "磨砂壳")


# Poly Haven CC0。宽高按发布尺寸，线性 RGB 均值用于保留原工程配色。
SCANS = {
    "浅木": ("oak_veneer_04", (1., 1.), (.7155, .4827, .313), .592, 1.),
    "深木": ("walnut_veneer", (1.8, 1.8), (.2557, .143, .082), .576, .91),
    "织物": ("poly_wool_herringbone", (.27008, .27570), (.195, .1824, .1675), .861, .86),
    "乳胶漆": ("white_plaster_02", (1., 1.), (.2756, .2499, .202), .907, .17),
    "蓝墙漆": ("white_plaster_02", (1., 1.), (.2756, .2499, .202), .907, .154),
}
WOOD = {"浅木", "深木"}
GRAIN = "木纹 · 米制"
BOOK = "书口 · 厚度"


def book_uv(obj):
    """沿厚度放置纸页纹理。仅在书口三面露出纸张，书脊和封面保留原色。"""
    mesh = obj.data
    layer = mesh.uv_layers.new(name=BOOK, do_init=False)
    path = obj["部件路径"]
    # 分别为厚度轴、书脊朝向。平摞的书各自绕 Z 略有旋转。
    axis, spine = (2, 0) if "书堆" in path else (0, 1) if "前排" in path else (1, 0)
    for face in mesh.polygons:
        points = [mesh.vertices[i].co[axis] for i in face.vertices]
        mid = (max(points) + min(points)) / 2
        half = (max(points) - min(points)) / 2
        exposed = half > .001 and face.normal[spine] < .8
        for loop, p in zip(face.loop_indices, points):
            layer.uv[loop].vector = (p - mid, half if exposed else 0.)


def wood_uv(obj, index, kind):
    """独立 UV 层。板面沿长边开料，纹理跟着抽屉、门和桌子移动。"""
    mesh = obj.data
    layer = mesh.uv_layers.get(GRAIN) or mesh.uv_layers.new(name=GRAIN, do_init=False)
    rand = random.Random(obj["部件路径"] + kind)
    du, dv = rand.random(), rand.random()
    for face in mesh.polygons:
        if face.material_index != index:
            continue
        # 取每个板面的长边，避免组合书架的横板和竖板共用一个投影方向。
        points = [mesh.vertices[i].co for i in face.vertices]
        edges = [a - b for a, b in zip(points, points[1:] + points[:1])]
        u = max(edges, key=lambda edge: edge.length_squared).normalized()
        if u[max(range(3), key=lambda j: abs(u[j]))] < 0:
            u.negate()
        v = face.normal.cross(u)
        if kind == "深木":  # 胡桃木原片顺 V，橡木原片顺 U
            u, v = v, -u
        for loop, point in zip(face.loop_indices, points):
            layer.uv[loop].vector = point.dot(u) + du, point.dot(v) + dv


def connect(tree, value, dest):
    if isinstance(value, bpy.types.NodeSocket):
        tree.links.new(value, dest)
    else:
        dest.default_value = value


def place(tree):
    """按连线从右往左分列，避免同列节点重叠。"""
    cols = {}
    for _ in range(len(tree.nodes)):
        changed = False
        for link in tree.links:
            level = cols.get(link.to_node, 0) + 1
            if level > cols.get(link.from_node, 0):
                cols[link.from_node] = level
                changed = True
        if not changed:
            break
    y = Counter()
    for node in tree.nodes:
        col = cols.get(node, 0)
        node.location = 610 - col * 305, 250 - y[col]
        y[col] += {"TEX_IMAGE": 420, "TEX_NOISE": 485, "BSDF_PRINCIPLED": 720, "GROUP": 350,
                   "MAPPING": 470, "TEX_COORD": 350, "MAP_RANGE": 330}.get(node.type, 285)

# 微观纹理频率（每米）、底色变化幅度、粗糙度变化幅度。
GRAIN_TYPES = {
    "矿物面": (210, .26, .18), "软木": (295, .56, .14), "树皮": (88, .65, .16),
    "展板": (425, .061, .108), "烤漆": (640, .03, .085), "喷粉钢": (880, .082, .136),
    "磨砂壳": (1150, .045, .115), "釉瓷": (520, .018, .072),
    "纸张": (1450, .082, .135), "彩印": (1100, .045, .105),
    "覆膜": (420, .009, .035), "屏幕": (175, .012, .022),
    "玻璃": (90, .006, .014), "透明板": (170, .012, .027), "水桶": (350, .04, .047),
    "橡胶": (800, .11, .16), "硅胶": (1100, .064, .123),
    "皮纹": (615, .16, .165), "叶片": (290, .24, .13),
    "网布": (760, .245, .156), "绸面": (1420, .083, .12),
}


def surface_group(kind, images):
    """共用纹理算法。颜色、粗糙度、起伏和反射参数留在各单用户材质上。"""
    tree = bpy.data.node_groups.new("启林 37 · " + kind, "ShaderNodeTree")
    for io, fields in [
        ("INPUT", [("基色", "Color"), ("粗糙度", "Float"), ("起伏 mm", "Float"), ("坐标 m", "Vector")]),
        ("OUTPUT", [("漫反射与反射色", "Color"), ("粗糙度", "Float"), ("法线", "Vector")]),
    ]:
        for name, socket in fields:
            port = tree.interface.new_socket(name=name, in_out=io, socket_type="NodeSocket" + socket)
            if socket == "Float":
                port.min_value, port.max_value = 0., 1. if name == "粗糙度" else 3.
            if socket == "Vector":
                port.hide_value = True
    src = tree.nodes.new("NodeGroupInput").outputs
    dst = tree.nodes.new("NodeGroupOutput").inputs
    pos = src["坐标 m"]

    def node(type_name, label, *args):
        n = tree.nodes.new("ShaderNode" + type_name)
        n.label = label
        for dest, value in zip(n.inputs, args):
            connect(tree, value, dest)
        return n

    def math(op, a, b, label=""):
        n = node("Math", label, a, b)
        n.operation = op
        return n.outputs[0]

    def vec(a, b, label, op="MULTIPLY"):
        n = node("VectorMath", label, a, b)
        n.operation = op
        return n.outputs[0]

    def scale(a, min_in, max_in, low, high, label):
        return node("MapRange", label, a, min_in, max_in, low, high).outputs[0]

    def noise(p, freq, label, detail=3., distortion=0.):
        n = node("TexNoise", label, p)
        n.inputs["Scale"].default_value = freq
        n.inputs["Detail"].default_value = detail
        n.inputs["Roughness"].default_value = .62
        n.inputs["Distortion"].default_value = distortion
        return n.outputs["Fac"]

    def blend(a, b, fraction, label):
        return node("MixRGB", label, fraction, a, b).outputs[0]

    def bump(height, distance, normal=None):
        n = node("Bump", "微表面 · 不置换几何")
        n.inputs["Strength"].default_value = .65
        connect(tree, distance, n.inputs["Distance"])
        connect(tree, height, n.inputs["Height"])
        if normal is not None:
            connect(tree, normal, n.inputs["Normal"])
        return n.outputs[0]

    distance = math("MULTIPLY", src["起伏 mm"], .001, "毫米转米")
    normal = None
    base = src["基色"]
    if kind == "书封与书口":
        uv = node("SeparateXYZ", "厚度与半宽", pos)
        depth = math("SUBTRACT", uv.outputs[1], math("ABSOLUTE", uv.outputs[0], 0.))
        page = scale(depth, .0012, .0016, 0, 1, "保留书封边")
        grain = noise(vec(pos, (1, 0, 0), "沿书厚"), 1090, "叠页", 1.5)
        height = blend((.5, .5, .5, 1.), grain, page, "书口起伏")
        base = blend(base, (.744, .685, .559, 1.), page, "本色纸")
        tone = scale(height, .23, .77, .77, 1.15, "纸页层次")
        delta = math("MULTIPLY", page, .31, "哑光纸边")
    elif kind in SCANS:
        asset, (w, h), mean, mid, contrast = SCANS[kind]
        coords = vec(pos, (1 / w, 1 / h, 1 / h), "按采集尺寸平铺")
        textures = {}
        for channel, label in [("diff", "原色"), ("disp", "高度"), ("rough", "粗糙度")]:
            tex = node("TexImage", label, coords)
            tex.image = images[asset, channel]
            if kind not in WOOD:
                tex.projection = "BOX"
                tex.projection_blend = .22
            textures[channel] = tex.outputs["Color"]
        normalized = vec(textures["diff"], tuple(1 / c for c in mean), "保留现场配色")
        tone = blend((1, 1, 1, 1), normalized, contrast, "纹理占比")
        if kind == "浅木":
            # 浅色木皮的线性反差较小，在木孔和晚材处补一点深浅变化。
            tone = vec(tone, scale(textures["rough"], .42, .77, 1.13, .85, "木孔着色"), "浅木细纹")
            bands = noise(vec(pos, (.045, 1, 1), "顺纤维"), 49, "木皮深浅带", 2., .15)
            tone = vec(tone, scale(bands, .26, .74, .872, 1.096, "木色差"), "年轮宽纹")
        scatter = math("SUBTRACT", textures["rough"], mid, "扣除原片均值")
        delta = math("MULTIPLY", scatter, .50 if kind in WOOD else .73, "饰面反射差")
        height = textures["disp"]
        if kind in {"乳胶漆", "蓝墙漆"}:
            roller = noise(pos, 510, "漆辊细粒", 2.)
            height = blend(height, roller, .56, "薄涂遮盖")
            tone = vec(tone, scale(noise(pos, 1.43, "大面补漆"), .24, .76, .95, 1.04, "明暗"), "墙面底色")
        elif kind == "织物":
            nap = noise(pos, 12., "绒向变化", 4., .33)
            tone = vec(tone, scale(nap, .27, .73, .74, 1.22, "纱线明暗"), "织物双色")
            normal = bump(noise(pos, 9., "坐垫松弛", 2.), .00145)
        elif kind in WOOD:
            wipe = noise(pos, 5.4, "封闭漆磨耗", 4.)
            delta = math("ADD", delta, scale(wipe, .28, .72, -.047, .047, "擦拭差异"))
    elif kind in {"浅釉砖", "黑釉砖", "展台"}:
        # 砖已分成独立闭合网格，沿用现有缝宽与不整砖。展台无需分砖。
        island = node("NewGeometry", "独立砖块").outputs["Random Per Island"] if kind != "展台" else .5
        cloud = noise(pos, 3.8, "釉下细云", 5., .31)
        grain = noise(pos, 270, "瓷粉", 1.5)
        albedo = blend(cloud, grain, .34, "釉下层")
        tone = math("ADD", scale(albedo, .25, .75, .956, 1.038, "浅色细斑"),
                    scale(island, 0, 1, -.027, .027, "砖间色差"))
        wipe = noise(vec(pos, (1., .32, 1.), "保洁方向"), 14, "擦拭痕", 4., .48)
        delta = math("ADD", scale(wipe, .27, .73, -.036, .046, "磨耗"),
                     scale(island, 0, 1, -.023, .024, "逐砖光泽"))
        undulation = noise(pos, 6., "柔化灯带倒影", 2.)
        normal = bump(undulation, .00029)
        height = noise(pos, 70, "釉面起伏", 2.)
    elif kind in {"拉丝金属", "抛光金属"}:
        # 坐标由各零件沿长轴拉伸，细磨痕和较宽的抛光带分开。
        height = noise(pos, 1550, "细拉丝", 1.5)
        brush = noise(pos, 95, "磨带", 2.5)
        tone = scale(height, .21, .79, .93, 1.07, "金属色差")
        delta = scale(blend(height, brush, .56, "两级研磨"), .27, .73, -.081, .093, "反射展宽")
    else:
        freq, depth, spread = GRAIN_TYPES[kind]
        macro = noise(pos, 7.3, "接触与使用差异", 4., .21)
        if kind in {"软木", "皮纹"}:
            cells = node("TexVoronoi", "颗粒" if kind == "软木" else "压花纹", pos)
            cells.inputs["Scale"].default_value = freq
            cells.feature = "DISTANCE_TO_EDGE"
            height = scale(cells.outputs["Distance"], 0, .19, .04, .85, "压纹圆顶")
            height = blend(height, noise(pos, freq * 2, "细孔"), .54, "浅压纹")
        else:
            skew = {"纸张": (1, .29, 1), "绸面": (.17, 1, 1), "树皮": (1, 1, .12)}
            p = vec(pos, skew[kind], "纤维走向") if kind in skew else pos
            height = noise(p, freq, "微观纹理", 2.)
        pigment = blend(height, macro, .32, "色料变化")
        tone = scale(pigment, .27, .73, 1 - depth, 1 + depth, "深浅变化")
        gloss = blend(macro, height, .28, "表层磨耗")
        delta = scale(gloss, .27, .73, -spread, spread, "局部光泽")

    if kind in {"乳胶漆", "蓝墙漆", "浅釉砖", "黑釉砖", "织物", "浅木", "深木", "展板"}:
        # 限于收口与家具接触处的薄层积灰，不对整幅渲染叠加暗角。
        recess = node("AmbientOcclusion", "接缝积灰 · 仅近处")
        recess.samples = 3
        recess.inputs["Distance"].default_value = .085 if kind not in WOOD else .04
        tone = vec(tone, scale(recess.outputs["AO"], 0, 1, .71, 1., "缝隙深浅"), "收口")
    color = vec(base, tone, "保留原色 · 叠加纹理")
    rough = math("ADD", src["粗糙度"], delta, "反射粗糙度")
    rough.node.use_clamp = True
    connect(tree, color, dst[0])
    connect(tree, rough, dst[1])
    connect(tree, bump(height, distance, normal), dst[2])
    place(tree)
    return tree


def remove_unused(tree):
    """只清理替换后断开的旧网络。保留图集、透光、网背和薄玻璃的原有连线。"""
    live = {node for node in tree.nodes if node.type == "OUTPUT_MATERIAL"}
    todo = list(live)
    while todo:
        for socket in todo.pop().inputs:
            for link in socket.links:
                if link.from_node not in live:
                    live.add(link.from_node)
                    todo.append(link.from_node)
    for node in list(tree.nodes):
        if node not in live:
            tree.nodes.remove(node)


def apply_finish(obj, index, mat, key, kind, group):
    tree = mat.node_tree
    bs = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
    rough, radius, mm = FINISH[kind]
    atlas = next((n for n in tree.nodes if n.type == "TEX_IMAGE"), None)
    layer = tree.nodes.new("ShaderNodeGroup")
    layer.node_tree = group
    layer.width = 218
    layer.label = kind + " · 局部调节"
    if kind in WOOD or kind == "书封与书口":
        if kind in WOOD:
            wood_uv(obj, index, kind)
        elif not obj.data.uv_layers.get(BOOK):
            book_uv(obj)
        uv = tree.nodes.new("ShaderNodeUVMap")
        uv.uv_map = GRAIN if kind in WOOD else BOOK
        pos = uv.outputs["UV"]
    else:
        # 保留编辑版以原点补偿后的原始坐标。新材质如拉丝金属使用局部轴。
        remap = next((n for n in tree.nodes if n.type == "MAPPING" and n.label == "原建模坐标"), None)
        if remap and kind in {"乳胶漆", "蓝墙漆", "黑釉砖", "浅釉砖", "矿物面", "展板"}:
            pos = remap.outputs[0]
        else:
            pos = tree.nodes.new("ShaderNodeTexCoord").outputs["Object"]

    metallic = 0.
    tint = mat.diffuse_color[:3]
    coat, sheen, ior = 0., 0., 1.49
    if kind in {"拉丝金属", "抛光金属"}:
        metallic = 1.
        axis = max(range(3), key=lambda i: obj.dimensions[i])
        brush = tree.nodes.new("ShaderNodeVectorMath")
        brush.operation = "MULTIPLY"
        brush.label = "沿长边拉丝"
        brush.inputs[1].default_value = tuple(.025 if i == axis else 1. for i in range(3))
        connect(tree, pos, brush.inputs[0])
        pos = brush.outputs[0]
        bs.inputs["Anisotropic"].default_value = .42 if kind == "拉丝金属" else .17
        tangent = tree.nodes.new("ShaderNodeVectorTransform")
        tangent.vector_type = "VECTOR"
        tangent.convert_from, tangent.convert_to = "OBJECT", "WORLD"
        tangent.inputs[0].default_value = tuple(float(i == axis) for i in range(3))
        connect(tree, tangent.outputs[0], bs.inputs["Tangent"])
        if key in {"brass", "brassrim", "gold", "cupgold"}:
            tint = (.88, .553, .187) if key == "brass" else (.96, .633, .249)
        else:
            tint = tuple(.27 + .62 * c for c in tint)
    elif kind in WOOD:
        coat = .115 if kind == "浅木" else .19
        if key == "honey":
            rough = .447
        if key == "beech":
            tint = (.685, .447, .209)
    elif kind in {"乳胶漆", "蓝墙漆", "矿物面", "纸张", "软木"}:
        ior = 1.43
        bs.inputs["Diffuse Roughness"].default_value = .49
    elif kind == "展板" and key == "q37_hall_blue":
        rough = .465
    elif kind in {"织物", "绸面", "网布"}:
        ior = 1.39
        sheen = {"织物": .25, "绸面": .29, "网布": .15}[kind]
        bs.inputs["Sheen Roughness"].default_value = .63
        bs.inputs["Diffuse Roughness"].default_value = .51
        if kind == "织物":
            tint = tuple(.83 * c for c in tint)
        if "头枕" in obj.name:
            bs.inputs["Alpha"].default_value = 1
    elif kind in {"烤漆", "展台", "釉瓷"}:
        coat = .155 if kind == "烤漆" else .112
    elif kind in {"浅釉砖", "黑釉砖"}:
        tint = (.604, .559, .489) if kind == "浅釉砖" else (.012, .015, .020)
        ior = 1.53
    elif kind == "玻璃":
        # 原有透明直通 + 菲涅耳混合仅把这一路当反射瓣，不能再次应用电介质菲涅耳。
        metallic, tint = 1., (.96, .985, .977)
    elif kind == "透明板":
        # 原透明度只会淡化整层反光，改用双面薄片的透光与掠射反光。
        bs.inputs["Alpha"].default_value = 1.
        bs.inputs["Transmission Weight"].default_value = .995
        bs.inputs["Thin Wall"].default_value = True
        tint = (.982, .991, .997)
    elif kind == "水桶":
        bs.inputs["Alpha"].default_value = 1.
        bs.inputs["Transmission Weight"].default_value = .69
        ior = 1.46
        tint = tuple(.12 + .83 * c for c in tint)
    elif kind in {"橡胶", "硅胶", "皮纹"}:
        ior = 1.425
    elif kind == "叶片":
        bs.inputs["Subsurface Weight"].default_value = .106
        bs.inputs["Subsurface Scale"].default_value = .00036
    elif key == "q37_plaque":
        metallic = .54

    mat["饰面"] = kind
    mat.roughness, mat.metallic = rough, metallic if kind != "玻璃" else 0.
    bs.inputs["Metallic"].default_value = metallic
    bs.inputs["Coat Weight"].default_value = coat
    bs.inputs["Sheen Weight"].default_value = sheen
    bs.inputs["IOR"].default_value = ior
    connect(tree, atlas.outputs["Color"] if atlas else (*tint, 1.), layer.inputs[0])
    layer.inputs[1].default_value = rough
    layer.inputs[2].default_value = mm
    connect(tree, pos, layer.inputs[3])
    connect(tree, layer.outputs[0], bs.inputs["Base Color"])
    connect(tree, layer.outputs[1], bs.inputs["Roughness"])
    normal = layer.outputs[2]
    if key == "q37_paint":
        edge = bs.inputs["Normal"].links[0].from_node
        connect(tree, normal, edge.inputs["Normal"])
        normal = edge.outputs[0]
    elif radius and not atlas and not any(m.type == "BEVEL" for m in obj.modifiers):
        bevel = tree.nodes.new("ShaderNodeBevel")
        bevel.label = "边缘反光 · 不改变轮廓"
        bevel.samples = 3
        bevel.inputs["Radius"].default_value = radius / 1000
        connect(tree, normal, bevel.inputs["Normal"])
        normal = bevel.outputs[0]
    connect(tree, normal, bs.inputs["Normal"])
    if coat:
        connect(tree, normal, bs.inputs["Coat Normal"])
        connect(tree, layer.outputs[1], bs.inputs["Coat Roughness"])
    remove_unused(tree)
    place(tree)


def build(scene, folder):
    images = {}
    for asset, channel, path in maps(folder.resolve()):
        image = bpy.data.images.load(str(path))
        if channel != "diff":
            image.colorspace_settings.name = "Non-Color"
        image.pack()
        image.filepath_raw = "//textures/" + path.name
        images[asset, channel] = image

    groups = {}
    counts = Counter()
    for obj in scene.objects:
        path = obj.get("部件路径", "")
        if obj.type != "MESH" or not path or path.startswith("奖杯/") or "靠偶" in path:
            continue
        for index, mat in enumerate(obj.data.materials):
            key = mat.name.split(" · ")[0]
            kind = finish(key, path)
            if not kind:
                continue
            if mat.users != 1:
                raise ValueError(f"应为分件编辑版，检测到共享材质 {mat.name}")
            if kind not in groups:
                groups[kind] = surface_group(kind, images)
            apply_finish(obj, index, mat, key, kind, groups[kind])
            counts[kind] += 1
    print(f"更新 {sum(counts.values())} 份材质 · {len(counts)} 类", dict(counts))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True, help="新建输出目录")
    parser.add_argument("--maps", type=Path, required=True, help="surface_maps.py 校验过的贴图目录")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    scene = bpy.context.scene
    if scene.frame_end != 36 or "启林37 · 编辑说明.txt" not in bpy.data.texts or scene.get("全景材质版"):
        parser.error("须以未处理的启林 37 金杯柔光编辑版作为输入")
    if args.out.exists():
        parser.error("请指定新的输出目录")
    scene.frame_set(12)
    build(scene, args.maps)
    scene["全景材质版"] = True
    guide = bpy.data.texts["启林37 · 编辑说明.txt"]
    guide.from_string(
        "启林 37 · 室内材质版\n"
        "12 工作桌与接待区，3 展厅地砖和蓝墙，15 沙发布，8 维修台，19 门头，36 金杯。\n"
        "按 Z 选渲染或按 F12。实体视图只显示底色。\n"
        "在着色器编辑器的「局部调节」节点改基色、粗糙度、起伏 mm，单件独立。\n"
        "组内算法共用，进组改节点会影响同类材质。木板使用「木纹 · 米制」UV。\n"
        "Poly Haven · CC0 · 已打包\n"
        "Oak Veneer 04 / Walnut Veneer — Jenelle van Heerden\n"
        "White Plaster 02 — Rob Tuytel\n"
        "Poly Wool Herringbone — colormass / Rico Cilliers\n\n"
        + guide.as_string().replace("打开时位于第 36 帧", "打开时位于第 12 帧")
    )
    guide.cursor_set(0)
    bpy.ops.object.select_all(action="DESELECT")
    desk = next(o for o in scene.objects if o.get("部件路径") == "四拼桌/工作桌 01")
    desk.select_set(True)
    bpy.context.view_layer.objects.active = desk
    for area in bpy.context.screen.areas:
        if area.type == "VIEW_3D":
            space = area.spaces.active
            space.region_3d.view_perspective = "CAMERA"
            space.region_3d.view_location = (-1.92, 3.38, 1.11)
            space.region_3d.view_distance = 3.8
            space.region_3d.view_camera_zoom = 16
            space.overlay.show_overlays = False
            space.shading.use_scene_lights_render = True
            space.shading.use_scene_world_render = True
            space.shading.type = "RENDERED"
    args.out.mkdir(parents=True)
    scene.render.filepath = "//renders/"
    target = args.out.resolve() / "Wushan-Zhanguan-Materials.blend"
    bpy.ops.wm.save_as_mainfile(filepath=str(target), compress=True)


if __name__ == "__main__":
    main()
