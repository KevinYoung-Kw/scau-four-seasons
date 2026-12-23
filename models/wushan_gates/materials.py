# SPDX-License-Identifier: GPL-3.0-only
"""Texture-free PBR materials with local metric brick bonds and stonework."""

import bpy
from mathutils import Color

palette = {
    "brick": "#b55338",
    "brick_dark": "#913d2c",
    "brick_light": "#c76b47",
    "mortar": "#b4a599",
    "stone": "#817b6b",
    "stone_dark": "#685e56",
    "granite": "#ada69e",
    "stair": "#c2bdb5",
    "plaster": "#e7d9be",
    "ivory": "#f9eccf",
    "roof": ("#257563", 0.32, 0.06),
    "roof_light": ("#388371", 0.28, 0.04),
    "roof_dark": ("#145346", 0.32, 0.08),
    "wood": "#874d2e",
    "wood_dark": "#492622",
    "red": ("#913733", 0.45, 0.04),
    "metal": ("#605d52", 0.33, 0.44),
    "black": "#292a28",
    "glass": ("#243633", 0.103, 0.38),
    "glass_dark": ("#132521", 0.13, 0.30),
    "shadow": "#130f13",
    "gold": ("#b48a41", 0.31, 0.76),
    "leaf": "#4b742c",
    "leaf_light": "#799434",
    "flower": "#e94535",
    "earth": "#544230",
    "grass": "#617734",
    "water": ("#1f5859", 0.14, 0.15),
    "asphalt": "#757676",
    "bark": "#624c37",
}


def color(hex_code, scale=1):
    rgb = Color(
        tuple(int(hex_code[i : i + 2], 16) / 255 for i in (1, 3, 5))
    ).from_srgb_to_scene_linear()
    return (*[min(1, v * scale) for v in rgb], 1)


def material(key, custom, simple=False):
    code = custom[key] if key in custom else palette[key]
    col, rough, metal = (code, 0.70, 0.0) if isinstance(code, str) else code
    mat = bpy.data.materials.new(key + (".GLB" if simple else ""))
    mat.diffuse_color = color(col)
    mat.roughness = rough
    mat.metallic = metal
    if not mat.node_tree:
        mat.use_nodes = True
    tree = mat.node_tree
    bs = tree.nodes.get("Principled BSDF")
    bs.inputs["Base Color"].default_value = mat.diffuse_color
    bs.inputs["Roughness"].default_value = rough
    bs.inputs["Metallic"].default_value = metal
    if key.startswith("glow_"):
        tint = "#ffb560" if "rice" in key or "warm" in key or "slit" in key else col
        bs.inputs["Emission Color"].default_value = color(tint)
        bs.inputs["Emission Strength"].default_value = 0.16 if "rice" not in key else 0.015
    if simple:
        if key.startswith("glass_e_pane"):
            alpha = 0.24 if key.endswith("3") else 0.43
            bs.inputs["Alpha"].default_value = alpha
            mat.diffuse_color = (*mat.diffuse_color[:3], alpha)
            mat.surface_render_method = "BLENDED"
        return mat
    if key.startswith("glass_e_pane"):
        # Two surfaces per thin pane. A transparent closure avoids fireflies
        # on the office desk and keeps the mullions visible at oblique angles.
        bs.inputs["Roughness"].default_value = 0.085
        bs.inputs["Metallic"].default_value = 0.42
        clear = tree.nodes.new("ShaderNodeBsdfTransparent")
        clear.location = (265, -440)
        clear.inputs[0].default_value = (0.81, 0.936, 0.927, 1.0)
        mix = tree.nodes.new("ShaderNodeMixShader")
        mix.location = (495, 120)
        mix.inputs[0].default_value = 0.76
        tree.links.new(bs.outputs[0], mix.inputs[1])
        tree.links.new(clear.outputs[0], mix.inputs[2])
        output = tree.nodes.get("Material Output")
        output.location = (740, 120)
        tree.links.new(mix.outputs[0], output.inputs[0])
    if key == "glass_e_blue":
        bs.inputs["Transmission Weight"].default_value = 0.29
        bs.inputs["IOR"].default_value = 1.45
    if key.startswith("Foliage_"):
        bs.inputs["Sheen Weight"].default_value = 0.07
    if key.startswith("glass"):
        bs.inputs["Coat Weight"].default_value = 0.30 if key == "glass_e_blue" else 0.61
        bs.inputs["Coat Roughness"].default_value = 0.09
        bs.inputs["IOR"].default_value = 1.55
    if key.startswith("roof"):
        bs.inputs["Coat Weight"].default_value = 0.30

    def node(kind, x, y):
        n = tree.nodes.new("ShaderNode" + kind)
        n.location = x, y
        return n

    def link(a, out, b, inp):
        tree.links.new(a.outputs[out], b.inputs[inp])

    def bump(src, sock, strength, dist):
        n = node("Bump", -225, -300)
        n.inputs["Strength"].default_value = strength
        n.inputs["Distance"].default_value = dist
        link(src, sock, n, "Height")
        link(n, "Normal", bs, "Normal")

    def noise(coord, scale, x=-960, y=-500):
        n = node("TexNoise", x, y)
        n.inputs["Scale"].default_value = scale
        n.inputs["Detail"].default_value = 3
        n.inputs["Roughness"].default_value = 0.65
        link(coord, "Object", n, "Vector")
        return n

    if key == "e_brushed":
        coords = node("TexCoord", -1400, 80)
        axis = node("VectorMath", -1150, 80)
        axis.operation = "MULTIPLY"
        axis.inputs[1].default_value = (3, 3, 490)
        link(coords, "Object", axis, 0)
        t = node("TexNoise", -845, 80)
        t.inputs["Scale"].default_value = 1.6
        link(axis, 0, t, "Vector")
        bump(t, "Fac", .11, .00024)
        bs.inputs["Anisotropic"].default_value = .35
    if key.startswith("brick") or key in ("stone", "stone_dark"):
        tc = node("TexCoord", -1640, 100)
        split = node("SeparateXYZ", -1420, 100)
        link(tc, "Object", split, "Vector")
        add = node("Math", -1220, 140)
        add.operation = "ADD"
        link(split, "X", add, 0)
        link(split, "Y", add, 1)
        proj = node("CombineXYZ", -1000, 140)
        link(add, 0, proj, "X")
        link(split, "Z", proj, "Y")
        if key.startswith("brick"):
            br = node("TexBrick", -750, 170)
            link(proj, 0, br, "Vector")
            br.offset = 0.5
            br.offset_frequency = 2
            for f, v in [
                ("Color1", color(col, 0.79)),
                ("Color2", color(col, 1.18)),
                ("Mortar", color("#c8b7a6", 0.87)),
                ("Scale", 1.0),
                ("Mortar Size", 0.0035),
                ("Mortar Smooth", 0.4),
                ("Brick Width", 0.245),
                ("Row Height", 0.067),
            ]:
                br.inputs[f].default_value = v
            tex = noise(tc, 37, -755, -350)
            mix = node("MixRGB", -430, 100)
            mix.blend_type = "MULTIPLY"
            mix.inputs[0].default_value = 0.22
            link(br, "Color", mix, 1)
            link(tex, "Fac", mix, 2)
            link(mix, 0, bs, "Base Color")
            bump(br, "Fac", 0.6, 0.004)
        else:
            stone = node("TexVoronoi", -810, 60)
            stone.voronoi_dimensions = "2D"
            stone.feature = "F1"
            stone.inputs["Scale"].default_value = 4.65
            link(proj, 0, stone, "Vector")
            edge = node("TexVoronoi", -810, -385)
            edge.voronoi_dimensions = "2D"
            edge.feature = "DISTANCE_TO_EDGE"
            edge.inputs["Scale"].default_value = 4.65
            link(proj, 0, edge, "Vector")
            weather = noise(tc, 7, -1240, -570)
            distort = node("VectorMath", -1000, -250)
            distort.operation = "SCALE"
            distort.inputs["Scale"].default_value = 0.12
            link(weather, "Color", distort, 0)
            shift = node("VectorMath", -980, -20)
            shift.operation = "ADD"
            link(proj, 0, shift, 0)
            link(distort, 0, shift, 1)
            link(shift, 0, edge, "Vector")
            link(shift, 0, stone, "Vector")
            gray = node("RGBToBW", -588, 190)
            link(stone, "Color", gray, "Color")
            ramp = node("ValToRGB", -409, 245)
            ramp.color_ramp.elements[0].color = color(col, 0.50)
            ramp.color_ramp.elements[1].color = color(col, 1.75)
            link(gray, 0, ramp, 0)
            lines = node("Math", -565, -210)
            lines.operation = "MULTIPLY"
            lines.use_clamp = True
            lines.inputs[1].default_value = 23
            link(edge, "Distance", lines, 0)
            mix = node("MixRGB", -300, 20)
            link(lines, 0, mix, 0)
            mix.inputs[1].default_value = color("#4d453b")
            link(ramp, 0, mix, 2)
            grain = noise(tc, 26, -815, -705)
            blend = node("MixRGB", -213, 133)
            blend.blend_type = "MULTIPLY"
            blend.inputs[0].default_value = 0.53
            link(mix, 0, blend, 1)
            link(grain, "Fac", blend, 2)
            link(blend, 0, bs, "Base Color")
            coarse = node("Bump", -244, -535)
            link(grain, "Fac", coarse, "Height")
            coarse.inputs["Distance"].default_value = 0.026
            coarse.inputs["Strength"].default_value = 0.57
            bump(lines, 0, 0.65, 0.019)
            link(coarse, 0, bs.inputs["Normal"].links[0].from_node, "Normal")
    elif key.startswith(("w_clay", "w_lime", "rust_", "paver_", "facade_", "e_ceramic")) or key in (
        "concrete",
        "grass",
        "water",
        "asphalt",
        "granite",
        "stair",
        "plaster",
        "bark",
        "l_tile",
        "l_gravel",
        "l_warm",
        "l_pale",
    ):
        co = node("TexCoord", -1300, 150)
        rust = key.startswith("rust_")
        n = noise(
            co,
            3.4 if rust else {"grass": 0.8, "water": 2.5, "asphalt": 5, "bark": 6}.get(key, 13),
            -1010,
            150,
        )
        ramp = node("ValToRGB", -610, 150)
        for i, (val, pos) in enumerate(
            zip(
                (0.54, 1.42)
                if rust
                else (0.56, 1.35)
                if key in ("grass", "water", "bark")
                else (0.76, 1.1),
                (0.26, 0.78),
            )
        ):
            ramp.color_ramp.elements[i].color = color(col, val)
            ramp.color_ramp.elements[i].position = pos
        if rust or (key == "bark" and "w_clay00" in custom):
            # Dry gravity streaks on weathering steel, narrow bark furrows.
            axis = node("VectorMath", -1240, -942)
            axis.operation = "MULTIPLY"
            axis.inputs[1].default_value = (12.0, 12.0, 0.95) if rust else (4.4, 4.4, 0.57)
            link(co, "Object", axis, 0)
            streak = noise(co, 2.8 if rust else 6.7, -986, -1026)
            link(axis, "Vector", streak, "Vector")
            tint = node("MixRGB", -722, 310)
            tint.inputs[0].default_value = 0.48 if rust else 0.57
            link(n, "Fac", tint, 1)
            link(streak, "Fac", tint, 2)
            link(tint, 0, ramp, 0)
        else:
            link(n, "Fac", ramp, 0)
        link(ramp, "Color", bs, "Base Color")
        if key == "paver_park":
            # Two scales of patches for concrete aggregate and rain streaks.
            cloud = noise(co, .47, -990, 530)
            pits = noise(co, 3.4, -1000, 870)
            blend = node("MixRGB", -720, 580)
            blend.inputs[0].default_value = .38
            link(cloud,"Fac",blend,1)
            link(pits,"Fac",blend,2)
            link(blend,0,ramp,0)
            for e,v,p in zip(ramp.color_ramp.elements,(.48,1.32),(.31,.67)):
                e.color=color(col,v)
                e.position=p
        t = noise(co, {"grass": 28, "water": 4, "asphalt": 70, "bark": 25}.get(key, 66), -910, -300)
        if key in ("asphalt", "bark") or key.startswith(("rust_", "paver_")):
            fine = noise(co, {"asphalt": 172, "bark": 62}.get(key, 103), -1150, -725)
            grit = node("ValToRGB", -770, -705)
            for e, v, p in zip(grit.color_ramp.elements, (0.18, 1), (0.33, 0.69)):
                e.color = (v, v, v, 1)
                e.position = p
            link(fine, "Fac", grit, 0)
            mix = node("MixRGB", -275, 185)
            mix.blend_type = "MULTIPLY"
            mix.inputs[0].default_value = 0.68 if key == "asphalt" else 0.39
            link(ramp, 0, mix, 1)
            link(grit, 0, mix, 2)
            link(mix, 0, bs, "Base Color")
            roughness = node("MapRange", -420, -650)
            roughness.inputs[3].default_value = rough - 0.22
            roughness.inputs[4].default_value = min(rough + 0.23, 1.0)
            link(fine, "Fac", roughness, 0)
            link(roughness, 0, bs, "Roughness")
        bump(
            t,
            "Fac",
            0.31 if key != "water" else 0.17,
            {"water": 0.075, "grass": 0.09, "asphalt": 0.018, "bark": 0.05}.get(key, 0.009),
        )
    return mat
