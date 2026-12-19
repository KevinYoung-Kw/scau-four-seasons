# SPDX-License-Identifier: GPL-3.0-only
"""启林 37 · R3。可拆分的近景构件，尺寸均为米，方向与主工程一致。"""

import random
from math import sin, cos, pi, tau, radians
from mathutils import Matrix as M, Vector as V
from kit import forms as f, finish60 as paint
from .detail import X, Y, Z, shader, form_path
from . import editable


def finishes():
    for key, spec in {
        "lacquer": ("c21b22", 0.21, 0.09, "grain", 0.035),
        "cobalt": ("0b58a4", 0.19, 0.13),
        "cupgold": ("ffcb6a", 0.17, 0.87),
        "brassrim": ("eba949", 0.21, 0.85),
        "ruby": ("841126", 0.19, 0.38),
        "bin": ("087560", 0.38),
        "vinylblue": ("008bc5", 0.59, 0, "grain", 0.11),
        "drift": ("bba189", 0.74, 0, "cloth", 0.26),
        "honey": ("c99c67", 0.39, 0, "wood", 0.34),
        "maple": ("d8af77", 0.37, 0, "wood", 0.34),
        "fur": ("858684", 0.85, 0, "cloth", 0.65),
        "creamfur": ("eae1ce", 0.83, 0, "cloth", 0.56),
        "pinefur": ("709c68", 0.83, 0, "cloth", 0.59),
        "trimblue": ("142f53", 0.27, 0.07),
        "satin": ("f5f2e3", 0.34, 0.23),
        "cupred": ("b7192a", 0.37, 0.11, "cloth", 0.3),
        "cupblue": ("1857ac", 0.39, 0.1, "cloth", 0.36),
        "worktop": ("dfbb84", 0.36, 0.02, "wood", 0.36),
        "acrylic": ("e5ebee", 0.19, 0.08),
        "ferrule": ("aaa9aa", 0.22, 0.85),
        "boxoak": ("be8e61", 0.68, 0, "grain", 0.18),
        "disc": ("27282b", 0.24, 0, "grain", 0.06),
        "keycap": ("242429", 0.37, 0),
        "scarlet": ("9c1722", 0.32, 0.14),
        "jade": ("409454", 0.25, 0.12),
        "apricot": ("edab4b", 0.45),
        "tangerine": ("e97520", 0.44),
        "silicone": ("139bc7", 0.52),
        "plaster": ("dadad3", 0.80, 0, "stucco", 0.12),
        "periwinkle": ("7896b6", 0.49),
        "quartz": ("f3edda", 0.49, 0, "grain", 0.12),
        "sapphire": ("10316a", 0.34, 0.07),
        "night": ("111622", 0.25, 0.31),
        "q37_oak_panel": ("d6bda0", 0.43, 0.04),
    }.items():
        m = paint.make(key, *spec)
        if key in ["fur", "pinefur", "creamfur", "cupred", "cupblue"]:
            shader(m).inputs["Sheen Weight"].default_value = 0.32
        if key == "acrylic":
            shader(m).inputs["Alpha"].default_value = 0.29
        if key in ["lacquer", "cobalt", "cupgold", "jade", "ruby"]:
            shader(m).inputs["Coat Weight"].default_value = 0.35


def arc(g, points, radius, material, sides=6, steps=4):
    """沿过控制点的平滑路径扫掠连续圆管，避免分段弯头。"""
    p = list(map(V, points))
    path = []
    for i, (b, c) in enumerate(zip(p, p[1:])):
        a, d = p[max(i - 1, 0)], p[min(i + 2, len(p) - 1)]
        for k in range(steps):
            t = k / steps
            path.append(
                b + 0.5 * t * ((c - a) + t * ((2 * a - 5 * b + 4 * c - d) + t * (3 * (b - c) - a + d)))
            )
    path.append(p[-1])
    rows = []
    side = None
    for i, q in enumerate(path):
        axis = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        if side is None:
            side = axis.orthogonal()
        side = (side - axis * side.dot(axis)).normalized()
        v = axis.cross(side)
        rows.append(
            [q + radius * (cos(tau * j / sides) * side + sin(tau * j / sides) * v) for j in range(sides)]
        )
    g.sweep(rows, material, soft=True)


def hanging_lamp(g):
    """219 帧 4151：钟下斜挂的网罩设备，只复现外形和垂下的线。"""
    g.part("后墙收纳/挂网灯")
    center = V((-0.224, 8.05, 1.35))
    tilt = M.Rotation(radians(21), 3, "X")
    g.box(center, (0.084, 0.36, 0.215), "graphite", tilt)
    g.box(center - X * 0.044, (0.005, 0.322, 0.15), "alu", tilt)
    for i in range(-5, 6):
        g.box(center - X * 0.049 + tilt @ Z * (i * 0.014), (0.006, 0.325, 0.004), "sash", tilt)
    hook = (-0.195, 8.05, 1.72)
    g.tube((-0.18, 8.05, 1.72), hook, 0.013, "alu", 8)
    for s in (-1, 1):
        g.tube(hook, center + tilt @ V((0, s * 0.166, 0.1)), 0.003, "sash", 5)
    g.part("后墙收纳/挂网灯/电源线")
    arc(g, [center - tilt @ Y * 0.18, (-0.23, 7.84, 1.17), (-0.23, 7.85, 0.94),
            (-0.24, 7.83, 0.73), (-0.24, 7.87, 0.42)], 0.004, "rubber")
    g.box((-0.24, 7.87, 0.405), (0.02, 0.024, 0.038), "black")


def chair(g, x, y, yaw, white=False):
    """后背有收腰和后仰，圆管弯脚、扶手垫、轮组及腰靠各自成形。"""
    rot = M.Rotation(yaw, 3, "Z")

    def p(a, b, h):
        return V((x, y, h)) + rot @ V((a, b, 0))

    edge = "satin" if white else "q37_edge"
    fabric = "q37_mist" if white else "q37_mesh"
    seat = g.part_path
    g.part(seat, (x, y, 0), yaw)
    g.pill(
        p(0, 0, 0.443), (0.469, 0.455, 0.059), 0.094, "periwinkle" if white else "q37_vinyl", 5, rot, 0.023
    )
    g.pill(p(0, 0, 0.411), (0.454, 0.44, 0.026), 0.088, edge, 4, rot, 0.024)
    g.part(seat + "/底架")
    if white:
        g.tube(p(0, 0, 0.105), p(0, 0, 0.411), 0.025, "q37_steel", 12)
        g.tube(p(0, 0, 0.097), p(0, 0, 0.295), 0.038, edge, 12)
        for k in range(5):
            radial = V((cos(k * tau / 5), sin(k * tau / 5), 0))
            tangent = Z.cross(radial)
            tip = p(0, 0, 0.075) + 0.308 * radial
            g.tube(p(0, 0, 0.15), tip, 0.034, edge, 8, 0.016)
            g.tube(tip, tip - 0.04 * Z, 0.011, "graphite")
            for sign in (-1, 1):
                ctr = tip - 0.042 * Z + sign * 0.012 * tangent
                g.tube(ctr - 0.008 * tangent, ctr + 0.008 * tangent, 0.033, "graphite", 12)
                g.tube(ctr - 0.009 * tangent, ctr + 0.009 * tangent, 0.018, edge, 10)
        g.part(seat + "/头枕")
        g.pill(p(0, 0.254, 1.143), (0.29, 0.145, 0.058), 0.047, "q37_mist", 5, rot @ M.Rotation(1.33, 3, "X"))
        g.box(p(0, 0.26, 1.057), (0.069, 0.033, 0.146), edge, yaw)
    else:
        for s in (-1, 1):
            arc(
                g,
                [
                    p(0.214 * s, d, h)
                    for d, h in [
                        (0.187, 0.019),
                        (-0.145, 0.019),
                        (-0.194, 0.033),
                        (-0.208, 0.09),
                        (-0.208, 0.34),
                        (-0.186, 0.395),
                        (-0.13, 0.408),
                        (0.134, 0.41),
                    ]
                ],
                0.013,
                edge,
                7,
                3,
            )
            for d in (-0.124, 0.153):
                g.pill(p(0.214 * s, d, 0.008), (0.035, 0.072, 0.016), 0.015, "rubber", 2, rot)
        g.tube(p(-0.214, 0.187, 0.019), p(0.214, 0.187, 0.019), 0.013, edge)

    def support(t, u):
        w = 0.19 + 0.025 * t - 0.024 * sin(pi * t)
        return p(
            u * w,
            0.16 + 0.09 * t - 0.036 * sin(pi * t) + 0.032 * (1 - u * u),
            0.49 + (0.535 if white else 0.461) * t - 0.035 * (t**9) * u**6,
        )

    g.part(seat + "/网背")
    rows = [[support(t / 8, u / 5) for u in range(-5, 6)] for t in range(9)]
    g.sweep(rows, fabric, False, False, True)
    for s in (-1, 1):
        g.part(seat + "/网背")
        arc(
            g,
            [p(0.175 * s, 0.108, 0.415), p(0.182 * s, 0.151, 0.47)] + [support(t / 8, s) for t in range(9)],
            0.017,
            edge,
            7,
            2,
        )
        g.part(seat + ("/左扶手" if s < 0 else "/右扶手"))
        arc(
            g,
            [
                p(0.202 * s, -0.108, 0.425),
                p(0.218 * s, -0.134, 0.585),
                p(0.218 * s, -0.09, 0.632),
                p(0.218 * s, 0.114, 0.632),
                p(0.193 * s, 0.183, 0.604),
            ],
            0.015,
            edge,
            7,
            3,
        )
        g.pill(p(s * 0.22, 0.008, 0.641), (0.054, 0.303, 0.027), 0.025, edge, 4, rot)
    g.part(seat + "/网背")
    for s in (-1, 1):
        g.ellip(support(1, s), (0.021, 0.021, 0.021), edge, 8, 4)
    for t, r in [(0, 0.016), (1, 0.022)]:
        arc(g, [support(t, u / 4) for u in range(-4, 5)], r, edge, 8, 2)
    arc(g, [support(0.26, u / 4) + rot @ V((0, 0.015, 0)) for u in range(-4, 5)], 0.015, edge, 7, 2)


def cup(g, art, x, y, z, h, i):
    gold = "cupgold"
    rot = M.Rotation(0.085 * sin(i * 2), 3, "Z")
    p = V((x, y, z))
    g.part(f"奖杯/奖杯 {i + 1:02}", (x, y, z))
    g.box(p + 0.014 * Z, (0.128, 0.118, 0.028), "night", rot)
    g.box(p + 0.044 * Z, (0.114, 0.105, 0.044), "graphite", rot)
    g.box(p + 0.068 * Z, (0.117, 0.105, 0.008), "brassrim", rot)
    g.box(p + rot @ V((0, -0.053, 0.044)), (0.098, 0.003, 0.037), "brassrim", rot)
    art.put(g, "cup", p + rot @ V((0, -0.055, 0.044)), rot @ X, 0.094, 0.031)
    g.part(f"奖杯/奖杯 {i + 1:02}/杯身")
    r = min(0.086, 0.195 * h)
    q = (h - 0.072) * (0.79 if i % 3 == 1 else 0.88 if i % 3 == 2 else 1)

    def ht(t):
        return z + 0.072 + q * t

    profile = [
        (0, 0.67),
        (0.035, 0.68),
        (0.064, 0.50),
        (0.10, 0.46),
        (0.13, 0.30),
        (0.24, 0.18),
        (0.31, 0.20),
        (0.35, 0.36),
        (0.386, 0.39),
        (0.42, 0.29),
        (0.48, 0.31),
        (0.5, 0.45),
        (0.56, 0.63),
        (0.69, 0.79),
        (0.85, 0.92),
        (0.93, 0.93),
        (0.98, 1.02),
        (1, 1.02),
        (1, 0.94),
        (0.94, 0.87),
        (0.76, 0.79),
        (0.61, 0.59),
        (0.55, 0.28),
    ]
    g.profile(x, y, [(ht(t), r * rr) for t, rr in profile], gold, 20)
    for t, rr in ((0.12, 0.35), (0.37, 0.39), (0.53, 0.55), (0.93, 0.954)):
        g.tube(
            (x, y, ht(t) - 0.003),
            (x, y, ht(t) + 0.003),
            r * rr,
            "ruby" if t == 0.37 and i % 2 else "brassrim",
            16,
        )
    g.part(f"奖杯/奖杯 {i + 1:02}/杯盖")
    if i % 3:
        g.profile(
            x,
            y,
            [
                (ht(t), r * rr)
                for t, rr in (
                    (1, 1.04),
                    (1.028, 1.05),
                    (1.04, 0.89),
                    (1.08, 0.68),
                    (1.12, 0.35),
                    (1.15, 0.13),
                )
            ],
            gold,
            20,
        )
        if i % 3 == 1:
            a = V((x, y, ht(1.21)))
            g.tube(a - 0.006 * Y, a + 0.006 * Y, 0.38 * r, "brassrim", 16)
            g.tube(a - 0.007 * Y, a + 0.007 * Y, 0.285 * r, "jade" if i % 2 else "ruby", 16)
            g.ring(a, Y, 0.39 * r, 0.0025, gold, 16, 4)
        else:
            g.ellip((x, y, ht(1.17)), (0.2 * r, 0.2 * r, 0.2 * r), gold, 10, 5)
    for sign in (-1, 1):
        path = [
            V((x + sign * r * dr, y, ht(t)))
            for dr, t in [(0.65, 0.59), (1.19, 0.71), (1.4, 0.87), (1.27, 0.95), (0.94, 0.89)]
        ]
        g.part(f"奖杯/奖杯 {i + 1:02}/双耳")
        arc(g, path, 0.006, gold, 7, 4)
        if i % 4 == 0:
            continue
        g.part(f"奖杯/奖杯 {i + 1:02}/绶带")
        for k, clr in enumerate(["cupred", "satin", "cupblue"]):
            a = path[2] + V(((k - 1) * 0.008, -0.006 * k, 0))
            rows = []
            for j in range(11):
                t = j * 0.1
                u = V((cos(t * 2 + i * 0.6), sin(t * 2 + i * 0.6), 0))
                b = a + V(
                    (
                        sign * (0.016 * sin(t * 4) + 0.006 * k),
                        -0.023 * sin(5 * t + 0.15 * i),
                        -t * (0.57 * q + 0.008 * k),
                    )
                )
                rows.append([b + u * 0.006, b - u * 0.006])
            g.sweep(rows, clr, False, False, True)


def gallery(col, art):
    g = editable.Batch(col, "荣誉廊 · 错台烤漆柜与多式旋压奖杯")
    for j in range(4):
        u = 3.21 + j * 0.414
        h = (0.465, 0.572, 0.625, 0.536)[j]
        g.part(f"荣誉墙/奖杯展柜 {j + 1:02}")
        g.box((u + 0.204, 1.598, h * 0.5), (0.408, 0.41, h), "lacquer")
        g.box((u + 0.204, 1.397, h * 0.47), (0.385, 0.015, h * 0.84), "lacquer")
        g.box((u + 0.204, 1.313, 0.17), (0.409, 0.162, 0.34), "lacquer")
    g.part("荣誉墙/小展台")
    g.box((3.113, 1.40, 0.126), (0.19, 0.32, 0.252), "cobalt")
    g.commit(0.005, seg=2)
    g = editable.Batch(col, "荣誉廊 · 旋压金杯、杯盖、绶带与铭牌")
    for i, h in enumerate([0.293, 0.412, 0.451, 0.547, 0.491, 0.572, 0.385, 0.419]):
        cup(g, art, 3.31 + 0.207 * i, 1.665 - 0.023 * (i % 2), (0.465, 0.572, 0.625, 0.536)[i // 2], h, i)
    for i, h in enumerate([0.26, 0.39, 0.375, 0.411, 0.31]):
        cup(g, art, 3.113 + i * 0.321, 1.411 if i == 0 else 1.315, 0.252 if i == 0 else 0.34, h, i + 8)
    g.commit()
    g = editable.Batch(col, "荣誉廊 · 显卡、电源和配件彩盒")
    for j, stack in enumerate(
        [
            [("night", 0.17, None), ("graphite", 0.19, "power")],
            [("night", 0.23, "power"), ("paper", 0.16, "gpu_white")],
            [("ivory", 0.125, None), ("periwinkle", 0.135, "cpu")],
            [("night", 0.158, "gpu"), ("night", 0.174, "gpu")],
            [
                ("paper", 0.10, None),
                ("periwinkle", 0.19, "cpu"),
                ("paper", 0.052, "padbox"),
                ("paper", 0.049, "padbox"),
            ],
            [("night", 0.125, "power"), ("ivory", 0.13, None)],
        ]
    ):
        width = [0.227, 0.303, 0.166, 0.361, 0.299, 0.22][j]
        x = [3.33, 3.61, 3.86, 4.142, 4.49, 4.761][j]
        z = 0.002
        for k, (mat, h, label) in enumerate(stack):
            g.part(f"硬件彩盒/配件盒 {j + 1}-{k + 1}")
            yaw = sin(7 * j + 2 * k) * 0.048
            rot = M.Rotation(yaw, 3, "Z")
            a = V((x, 1.082 + 0.014 * sin(19 * j + k), z))
            g.box(a + Z * (h / 2), (width, 0.222, h - 0.002), mat, rot)
            g.box(a + Z * (h - 0.006), (width + 0.001, 0.225, 0.01), mat, rot)
            if label:
                if label != "padbox":
                    art.put(g, label, a + rot @ V((0, -0.112, h * 0.49)), rot @ X, width * 0.98, h * 0.94)
                art.put(g, label, a + Z * (h + 0.0004), rot @ X, width * 0.93, 0.202, up=rot @ Y)
            else:
                g.box(a + rot @ V((0.018, -0.112, h * 0.53)), (0.071, 0.003, 0.045), "quartz", rot)
            z += h
    g.commit(0.0008, seg=1)
    g = editable.Batch(col, "东端 · 双联角钢架、调节孔和横幅证书")
    # 219 帧 1108、1122。面对东墙时编号从画面右下角开始。
    plaques = {
        0: "gold_plain", 1: "league", 2: "unit", 3: "union",
        14: "gold_plain", 15: "league", 16: "gold_plain", 17: "red_plain",
    }
    for bay in range(2):
        y = 0.185 + bay * 0.812
        g.part(f"证书架/角钢架 {bay + 1}")
        for sx in (5.007, 5.352):
            for sy in (y + 0.014, y + 0.785):
                g.box((sx, sy, 1.045), (0.031, 0.032, 2.09), "graphite")
                for k in range(23):
                    g.box((sx - 0.016, sy, 0.09 + 0.085 * k), (0.001, 0.009, 0.023), "black")
        for j in range(6):
            g.part(f"证书架/角钢架 {bay + 1}/层板 {j + 1}")
            z = 0.105 + j * 0.35
            g.box((5.18, y + 0.4, z), (0.381, 0.797, 0.032), "graphite")
            g.box((5.00, y + 0.40, z + 0.015), (0.015, 0.797, 0.035), "sash")
            for k in range(2):
                idx = bay * 12 + j * 2 + k
                t = M.Rotation(0.23 + 0.08 * cos(idx), 3, "Y")
                w = 0.292 + 0.027 * sin(idx)
                h = 0.197 + 0.025 * sin(3 * idx)
                p = V((5.144, y + 0.21 + k * 0.372, z + 0.021 + 0.48 * h))
                g.part(f"证书架/证书 {idx + 1:02}")
                if idx in plaques:
                    frame = "q37_trim" if idx == 2 else "redwood"
                    g.box(p, (0.024, w, h), frame, t)
                    g.box(p - 0.013 * (t @ X), (0.003, w - 0.021, h - 0.021), "brassrim", t)
                    art.put(g, plaques[idx], p - 0.015 * (t @ X), -Y,
                            w - 0.025, h - 0.025, "plaque", up=t @ Z)
                    continue
                g.box(p, (0.018, w, h), ["sash", "walnut", "q37_trim"][idx % 3], t)
                art.put(
                    g,
                    f"diploma{idx % 2}",
                    p - 0.0095 * (t @ X),
                    -Y,
                    w - 0.019,
                    h - 0.016,
                    up=t @ Z,
                )
                g.box(p - 0.0101 * (t @ X), (0.0007, w - 0.012, h - 0.012), "acrylic", t)
    g.commit()


def board(col, art):
    """西墙金属细框、中心誓词与左右镜像错层制度板。"""
    g = editable.Batch(col, "党团活动室 · 镜面细框与五块悬浮制度牌")
    g.part("制度栏/制度栏外框")
    g.box((-3.586, 5.01, 1.795), (0.028, 3.51, 1.253), "plaster")
    for z in (1.181, 2.41):
        g.box((-3.565, 5.01, z), (0.016, 3.51, 0.026), "brass")
    for y in (3.268, 6.752):
        g.box((-3.565, y, 1.795), (0.016, 0.026, 1.231), "brass")
    for i in (0, 1, 3, 4):
        g.part(f"制度栏/制度牌 {i + 1:02}")
        s = 1 if i > 2 else -1
        cy = 5.01 + s * (0.70 if i in (1, 3) else 1.34)
        high = 2.20 if abs(i - 2) == 1 else 2.31
        # 有斜切上沿的红底板，珍珠白面板向外悬挑
        y0, y1 = cy - 0.262, cy + 0.262
        corners = [(y0, 1.303), (y1, 1.303), (y1, high + 0.061 * s), (y0, high - 0.061 * s)]
        g.sweep([[V((x, y, z)) for y, z in corners] for x in (-3.568, -3.543)], "scarlet")
        art.put(g, f"vertical{i}", (-3.541, cy - 0.203 * s, 1.724), Y, 0.106, 0.78)
        y = cy + 0.099 * s
        g.box((-3.519, y, 1.734), (0.023, 0.47, 0.769), "quartz")
        art.put(g, f"rule{i}", (-3.506, y, 1.734), Y, 0.465, 0.758)
        for sy in (-0.215, 0.215):
            for sz in (1.37, 2.096):
                g.tube((-3.537, y + sy, sz), (-3.5, y + sy, sz), 0.006, "ferrule", 8)
    g.part("制度栏/中央誓词牌")
    g.box((-3.551, 5.01, 1.799), (0.04, 0.789, 1.004), "scarlet")
    g.box((-3.513, 5.01, 1.519), (0.04, 0.787, 0.445), "quartz")
    art.put(g, "pledge", (-3.491, 5.01, 1.523), Y, 0.784, 0.432)
    # 上部红底金色图形
    center = V((-3.52, 4.79, 2.126))

    def p(y, z):
        return center + V((0, y, z))

    g.part("制度栏/中央誓词牌/立体徽记")
    arc(g, [p(0.1 * cos(a * 0.1), 0.10 * sin(a * 0.1)) for a in range(-24, 14, 2)], 0.019, "brassrim", 8, 2)
    for a, b, w in [
        ((-0.12, -0.12), (-0.059, -0.062), 0.029),
        ((-0.076, 0.052), (0.089, -0.102), 0.036),
        ((-0.102, 0.008), (-0.018, 0.09), 0.052),
    ]:
        g.beam(p(*a), p(*b), w, 0.02, "brassrim", up=X)
    g.part("制度栏/制度栏标题")
    g.box((-3.561, 5.01, 2.441), (0.023, 1.123, 0.113), "scarlet")
    art.put(g, "group", (-3.547, 5.01, 2.441), Y, 0.694, 0.102, "paint")
    g.commit()


def fan(g, x, y):
    p = V((x, y, 1.05))
    g.pill((x - 0.036, y, 0.769), (0.162, 0.157, 0.018), 0.06, "satin", 4)
    g.tube((x - 0.036, y, 0.772), p - 0.036 * X, 0.016, "cupred", 10)
    g.tube(p - 0.074 * X, p + 0.028 * X, 0.037, "satin", 16)
    for i in range(5):
        rot = M.Rotation(tau * i / 5, 3, "X")
        g.ellip(
            p + rot @ V((0, 0.068, 0)),
            (0.006, 0.051, 0.023),
            "periwinkle",
            10,
            4,
            rot @ M.Rotation(0.4, 3, "X"),
        )
    for t in (-0.028, 0.028):
        g.ring(p + t * X, X, 0.123, 0.004, "satin", 32, 5)
    for i in range(25):
        r = Y * cos(tau * i / 25) + Z * sin(tau * i / 25)
        arc(
            g,
            [
                p + 0.042 * X + r * 0.019,
                p + 0.03 * X + r * 0.119,
                p - 0.026 * X + r * 0.12,
                p - 0.031 * X + r * 0.038,
            ],
            0.0018,
            "satin",
            4,
            2,
        )
    g.ring(p + 0.035 * X, X, 0.075, 0.0015, "satin", 22, 4)
    g.tube(p + 0.018 * X, p + 0.048 * X, 0.027, "scarlet", 16)


def paperwork(g, art, x, y, z, n, seed):
    r = random.Random(seed)
    for i in range(n):
        a = r.uniform(-0.23, 0.23)
        rot = M.Rotation(a, 3, "Z")
        q = V((x + r.uniform(-0.013, 0.013), y + r.uniform(-0.012, 0.012), z))
        h = r.uniform(0.005, 0.014)
        g.box(q + Z * (h * 0.5), (0.233, 0.168, h), r.choice(["paper", "quartz", "ivory", "milk"]), rot)
        if i == n - 1:
            art.put(g, "form", q + Z * (h + 0.0004), rot @ Y, 0.16, 0.221, up=-(rot @ X))
        z += h + 0.0001
    return z


def repair(col, art):
    g = editable.Batch(col, "维修台 · 浅木门板、标签及拉手")
    for i in range(4):
        y = 4.87 + i * 0.617
        if i in (0, 3):
            for s in (-1, 1):
                g.part(
                    f"维修家具/多门矮柜/柜门 {i + 1}-{'左' if s < 0 else '右'}",
                    (-2.999, y + s * 0.303, 0.038),
                )
                g.box((-2.999, y + s * 0.153, 0.368), (0.019, 0.30, 0.66), "honey")
                g.part(f"维修家具/多门矮柜/柜门 {i + 1}-{'左' if s < 0 else '右'}/拉手")
                arc(
                    g,
                    [
                        (-2.99, y + s * 0.046, z) if j in (0, 3) else (-2.963, y + s * 0.046, z)
                        for j, z in enumerate((0.38, 0.397, 0.514, 0.526))
                    ],
                    0.006,
                    "q37_steel",
                )
            g.part(f"维修家具/多门矮柜/柜门 {i + 1}-左/锁")
            g.tube((-2.992, y - 0.06, 0.631), (-2.982, y - 0.06, 0.631), 0.013, "sash", 10)
            g.part(f"维修家具/多门矮柜/柜门 {i + 1}-右")
            art.put(g, "bin" + str(i), (-2.987, y + 0.189, 0.57), Y, 0.119, 0.047)
        else:
            for k in range(4):
                z = 0.118 + 0.166 * k
                g.part(f"维修家具/多门矮柜/抽屉 {i + 1}-{k + 1}")
                g.box((-2.999, y, z), (0.019, 0.606, 0.16), "honey")
                g.box((-2.97, y, z + 0.014), (0.013, 0.176, 0.012), "q37_steel")
                for t in (-0.08, 0.08):
                    g.box((-2.979, y + t, z + 0.014), (0.03, 0.01, 0.012), "q37_steel")
                art.put(g, f"bin{(k + i) % 6}", (-2.988, y + 0.178, z + 0.025), Y, 0.117, 0.045)
    for k in range(3):
        g.part(f"维修家具/白色抽屉柜/抽屉 {k + 1}")
        g.box((-3.041, 3.99, 0.169 + k * 0.188), (0.032, 0.567, 0.184), "satin")
        g.box((-3.02, 3.99, 0.225 + k * 0.188), (0.014, 0.178, 0.014), "ferrule")
    g.commit(0.002, seg=2)
    g = editable.Batch(col, "维修台 · 桌扇、表单、笔记本和收纳盒")
    g.part("维修用品/桌扇")
    fan(g, -3.415, 4.023)
    g.part("维修用品/台面背板")
    g.box((-3.547, 4.21, 1.007), (0.024, 0.619, 0.474), "q37_trim")
    g.box((-3.533, 4.21, 1.006), (0.006, 0.593, 0.446), "satin")
    for i in range(4):
        g.part(f"维修用品/收纳盒 {i + 1:02}")
        g.box((-3.345, 3.643, 0.799 + 0.079 * i), (0.297, 0.27, 0.078), "periwinkle")
        g.box((-3.345, 3.643, 0.829 + 0.079 * i), (0.301, 0.275, 0.018), "shellblue")
        art.put(g, "bin" + str(i), (-3.195, 3.643, 0.79 + 0.079 * i), Y, 0.118, 0.041)
    g.part("维修用品/鼠标垫")
    g.box((-3.134, 3.925, 0.771), (0.195, 0.318, 0.022), "graphite", 0.018)
    g.part("维修用品/维修鼠标")
    g.ellip((-3.144, 3.92, 0.804), (0.055, 0.031, 0.024), "satin")
    g.part("维修用品/维修表单 A")
    paperwork(g, art, -3.301, 4.316, 0.76, 15, 42)
    g.part("维修用品/白色收纳盒")
    g.box((-3.119, 4.531, 0.818), (0.226, 0.157, 0.116), "satin")
    g.box((-3.119, 4.531, 0.87), (0.235, 0.164, 0.021), "quartz")
    g.part("维修用品/维修手册")
    g.box((-3.099, 4.249, 0.775), (0.237, 0.169, 0.029), "boxoak", 0.03)
    art.put(g, "book", (-3.099, 4.249, 0.790), Y, 0.166, 0.227, up=-X)
    for number, (x, y, mat) in enumerate(
        [(-3.15, 4.124, "scarlet"), (-3.456, 4.652, "apricot"), (-3.465, 5.712, "jade")], 1
    ):
        g.part(f"维修用品/耗材瓶 {number:02}")
        g.profile(
            x, y, [(0.761, 0.031), (0.773, 0.035), (0.909, 0.035), (0.938, 0.021), (0.952, 0.021)], mat, 12
        )
        g.tube((x, y, 0.947), (x, y, 0.959), 0.022, "satin", 12)
        for k in range(3):
            g.tube((x, y, 0.791 + 0.012 * k), (x, y, 0.796 + 0.012 * k), 0.0354, "quartz", 12)
    g.commit()
    g = editable.Batch(col, "维修台 · 防静电硅胶垫、双层工具槽和吹气球")
    # 硅胶垫、压制浅槽和防滚凹位
    g.part("维修工具/防静电垫")
    g.pill((-3.171, 5.18, 0.766), (0.406, 0.682, 0.012), 0.012, "vinylblue", 4)
    for x in (-3.369, -3.307, -2.972):
        g.box((x, 5.18, 0.774), (0.005, 0.679, 0.009), "silicone")
    for k in range(12):
        y = 4.846 + 0.0605 * k
        g.box((-3.338, y, 0.776), (0.063, 0.005, 0.01), "silicone")
        if k % 3 == 0:
            g.tube((-3.341, y + 0.022, 0.772), (-3.341, y + 0.022, 0.781), 0.006, "ferrule", 6)
    for y in (4.843, 5.518):
        g.box((-3.168, y, 0.775), (0.405, 0.006, 0.009), "silicone")
    rng = random.Random(37)
    tools = ["cupred", "black", "apricot", "tangerine", "night", "satin", "jade", "cobalt"]
    for level in range(2):
        z = 0.76 + 0.13 * level
        for k in range(5):
            y = 4.884 + k * 0.146
            x = -3.469 - 0.021 * level
            g.part(f"维修工具/工具槽 {level + 1}-{k + 1}")
            g.box((x, y, z + 0.007), (0.171, 0.142, 0.014), "bin")
            g.box((x - 0.079, y, z + 0.067), (0.01, 0.142, 0.129), "bin")
            g.box((x + 0.081, y, z + 0.034), (0.012, 0.142, 0.061), "bin")
            for s in (-1, 1):
                g.box((x, y + s * 0.067, z + 0.068), (0.167, 0.009, 0.13), "bin")
            if level and k == 0:
                g.part(f"维修工具/工具槽 {level + 1}-{k + 1}/吹气球")
                g.ellip((x, y, z + 0.133), (0.041, 0.05, 0.059), "cupred")
                g.tube((x, y, z + 0.172), (x + 0.015, y + 0.01, z + 0.238), 0.011, "night", 9, 0.004)
                continue
            g.part(f"维修工具/工具槽 {level + 1}-{k + 1}/工具组")
            for j in range(5):
                a = V((x - 0.028 + 0.031 * (j % 3), y - 0.047 + j * 0.023, z + 0.016))
                b = a + V((rng.uniform(-0.014, 0.034), rng.uniform(-0.018, 0.018), rng.uniform(0.095, 0.186)))
                g.tube(a, b, 0.012, rng.choice(tools), 8)
                g.tube(b, b + (b - a) * 0.26, 0.003, "ferrule", 6)
                g.tube(b - 0.014 * Z, b, 0.0126, "graphite", 8)
    g.part("维修工具/剪刀")
    for k in range(2):
        g.ring((-3.458, 5.314 + k * 0.048, 1.071), X, 0.028, 0.006, "tangerine", 12, 5)
        g.tube((-3.458, 5.337, 0.962), (-3.458, 5.314 + k * 0.048, 1.049), 0.007, "alu", 6)
    for j, mat in enumerate(("night", "tangerine", "blue")):
        g.part(f"维修工具/螺丝刀 {j + 1}")
        y = 4.92 + j * 0.046
        g.tube((-3.219, y, 0.785), (-3.128, y, 0.785), 0.011, mat, 9)
        g.tube((-3.128, y, 0.785), (-3.067, y, 0.785), 0.003, "ferrule", 7)
        for k in range(4):
            g.tube((-3.21 + k * 0.009, y, 0.785), (-3.208 + k * 0.009, y, 0.785), 0.0117, "rubber", 8)
    # 主板的贴片、插槽、金手指和散热器
    g.part("维修工具/主板")
    g.box((-3.152, 5.271, 0.778), (0.215, 0.241, 0.009), "board")
    art.put(g, "pcb", (-3.152, 5.271, 0.783), X, 0.21, 0.238, up=Y)
    g.part("维修工具/主板/元件")
    for j in range(4):
        g.box((-3.228 + j * 0.019, 5.302, 0.789), (0.014, 0.136, 0.012), "night")
        for y in (5.23, 5.373):
            g.box((-3.228 + j * 0.019, y, 0.791), (0.012, 0.008, 0.013), "quartz")
    for i in range(12):
        g.box((-3.151 + 0.006 * i, 5.315, 0.796), (0.003, 0.062, 0.025), "ferrule")
        g.box((-3.218 + i * 0.009, 5.161, 0.784), (0.006, 0.014, 0.002), "cupgold")
        g.tube((-3.149 + 0.008 * i, 5.231, 0.783), (-3.149 + 0.008 * i, 5.231, 0.798), 0.0037, "q37_steel", 8)
    for i in range(6):
        g.box((-3.054, 5.186 + i * 0.031, 0.79), (0.025, 0.024, 0.015), "alu")
    g.commit()
    g = editable.Batch(col, "维修台 · 零件分装、硬盘和线轴")
    for j in range(3):
        a = V((-3.194, 5.711 + j * 0.32, 0.76))
        g.part(f"零件与耗材/零件盘 {j + 1}")
        g.box(a + 0.005 * Z, (0.30, 0.274, 0.01), "grey")
        for k in range(5):
            g.box(a + V((-0.147 + 0.0735 * k, 0, 0.028)), (0.004, 0.274, 0.052), "acrylic")
        for k in range(4):
            g.box(a + V((0, -0.135 + 0.09 * k, 0.028)), (0.30, 0.005, 0.052), "acrylic")
        g.part(f"零件与耗材/零件盘 {j + 1}/零件")
        for k in range(12):
            for b in range(3):
                p = a + V(
                    (
                        -0.109 + 0.0735 * (k % 4) + rng.uniform(-0.017, 0.017),
                        -0.09 + 0.09 * (k // 4) + rng.uniform(-0.019, 0.019),
                        0.017 + b * 0.006,
                    )
                )
                g.box(
                    p,
                    (0.029, 0.012, 0.012),
                    rng.choice(["q37_steel", "night", "graphite", "gold"]),
                    rng.uniform(-1, 1),
                )
        g.part(f"零件与耗材/零件盘 {j + 1}/透明盖")
        g.box(a + 0.055 * Z, (0.301, 0.275, 0.004), "acrylic")
    for j in range(5):
        g.part(f"零件与耗材/硬盘 {j + 1}")
        g.pill(
            (-3.458, 6.024, 0.775 + j * 0.032),
            (0.143, 0.223, 0.03),
            0.018,
            "graphite" if j % 2 else "sash",
            3,
            M.Rotation(0.06 * sin(3 * j), 3, "Z"),
        )
        g.box((-3.458, 6.024, 0.79 + j * 0.032), (0.114, 0.129, 0.002), "paper")
    for i in range(3):
        g.part(f"零件与耗材/线盘 {i + 1}")
        for j in range(4):
            g.ring(
                (-3.387, 6.316 + 0.181 * i, 0.771 + 0.011 * j),
                Z,
                0.072 + 0.003 * sin(j),
                0.005,
                ["rubber", "quartz", "cupblue"][i],
                22,
                5,
            )
    g.part("维修用品/维修表单 B")
    paperwork(g, art, -3.132, 6.829, 0.76, 7, 49)
    g.commit()


def blue_wall(g):
    """分段升起的电路带。下沿悬空，转角在两个墙面上同高。"""

    def smooth(t):
        t = min(1, max(0, t))
        return t * t * (3 - 2 * t)

    def strip(origin, axis, n, lo, hi, bottom, top):
        rows = []
        for j in range(129):
            d = lo + (hi - lo) * j / 128
            p = V(origin) + d * axis
            a, b = p + bottom(d) * Z, p + top(d) * Z
            rows.append([a, a + n * 0.078, b + n * 0.078, b])
        if axis.cross(Z).dot(n) < 0:
            rows.reverse()
        g.sweep(rows, "trimblue", soft=False)

    def lift(t):
        return smooth((t - 7.76) / 0.81)

    g.part("东墙展陈/东墙波浪裙板")
    strip(
        (5.4, 0, 0),
        Y,
        -X,
        2.13,
        8.8,
        lambda y: 0.163 + 0.98 * lift(y + 0.16),
        lambda y: 0.714 + 1.34 * lift(y - 0.21),
    )
    g.part("北墙展陈/北墙波浪裙板")
    strip(
        (0, 8.8, 0),
        X,
        -Y,
        0.015,
        5.35,
        lambda x: 0.223 + 1.024 * smooth((x - 1.87) / 0.64) - 0.103 * smooth((x - 4.6) / 0.7),
        lambda x: 0.638 + 1.57 * smooth((x - 1.686) / 0.648) - 0.156 * smooth((x - 2.28) / 0.80),
    )

    # 北墙展板嵌在深蓝带上。东墙低位灯箱连线延伸为箭头
    def arrow(p, axis, n, h):
        b = V(p)
        side = axis.cross(n)
        g.beam(b, b + axis * (h - 0.1), 0.078, 0.053, "trimblue", up=n)
        g.sweep(
            [
                [
                    b + axis * a + side * w + n * d
                    for a, w in [(h - 0.134, -0.106), (h, 0), (h - 0.134, 0.106)]
                ]
                for d in (0.029, -0.029)
            ],
            "trimblue",
        )

    g.part("东墙展陈/东墙电路箭头")
    arrow((5.347, 5.61, 0.669), -Y, -X, 2.57)
    g.box((5.344, 4.475, 0.811), (0.055, 2.30, 0.066), "trimblue")
    for y in (4.96, 6.76):
        arrow((5.35, y, 0.7), Z, -X, 0.375)
    g.part("北墙展陈/北墙电路箭头")
    arrow((1.18, 8.75, 0.625), Z, -Y, 0.313)
    g.part("东墙展陈/东墙开关")
    g.box((5.342, 3.364, 1.677), (0.104, 0.263, 0.188), "q37_trim")
    g.box((5.28, 3.364, 1.677), (0.033, 0.211, 0.082), "sash")
    for i in range(6):
        g.box((5.261, 3.29 + 0.03 * i, 1.67), (0.01, 0.017, 0.037), "ivory")
    arc(
        g,
        [(5.348, 3.365, 1.769), (5.348, 3.365, 2.575), (5.348, 3.318, 2.652), (5.348, 2.791, 2.655)],
        0.012,
        "ivory",
    )


def lights(col):
    def lamp(name, pos, target, tint, power, w, h):
        f.area(col, f.matrix((0, 0, 0)), name, pos, target, tint, power, w, h)

    lamp("北墙暗槽反射", (4.69, 8.467, 1.07), (4.62, 8.786, 0.26), (0.33, 0.65, 1), 8, 0.89, 0.042)
    for i in range(2):
        lamp(
            "灯箱漫反射",
            (4.963, 4.05 + i * 2.74, 1.763),
            (3.2, 4.5 + i * 2.02, 0.14),
            (0.38, 0.72, 1),
            15,
            0.54,
            1.05,
        )
    lamp("维修边柜灯", (-3.12, 5.039, 3.10), (-3.39, 5, 0.95), (0.93, 0.97, 1), 41, 0.12, 1.19)
    lamp("接待区漫射", (-2.808, 2.72, 2.82), (-2.81, 2.66, 0.58), (1, 0.92, 0.8), 24, 0.59, 0.68)
    lamp("展橱侧光", (4.86, 0.872, 2.15), (3.72, 1.545, 0.879), (0.76, 0.87, 1), 19, 0.165, 1.67)


def lounge(col, art):
    g = editable.Batch(col, "接待角 · 绒布靠偶、刺绣表情与滚边")

    def plush(x, y, z, scale, body, accent, yaw, ears):
        rot = M.Rotation(yaw, 3, "Z") @ M.Rotation(0.16, 3, "X")

        def p(a, b, c):
            return V((x, y, z)) + scale * (rot @ V((a, b, c)))

        def tuft(a, b, c, w, d, h, mat):
            g.ellip(p(a, b, c), (w * scale, d * scale, h * scale), mat, 16, 9, rot)

        tuft(0, 0, 0.10, 0.116, 0.101, 0.128, body)
        tuft(0, 0.012, 0.235, 0.154, 0.124, 0.128, body)
        tuft(0, 0.124, 0.201, 0.057, 0.022, 0.035, accent)
        tuft(0, 0.147, 0.217, 0.014, 0.006, 0.010, "night")
        for s in (-1, 1):
            tuft(0.104 * s, 0, 0.323, 0.05, 0.034, ears, body)
            tuft(0.104 * s, 0.024, 0.325, 0.029, 0.014, ears * 0.68, accent)
            tuft(0.049 * s, 0.128, 0.25, 0.015, 0.008, 0.02, "night")
            tuft(0.049 * s + 0.004, 0.135, 0.257, 0.005, 0.003, 0.006, "satin")
            tuft(0.088 * s, 0.113, 0.221, 0.023, 0.006, 0.01, "#da8f8f")
            tuft(0.116 * s, 0.054, 0.127, 0.046, 0.053, 0.067, body)
            tuft(0.069 * s, 0.076, 0.036, 0.058, 0.077, 0.055, body)
            tuft(0.069 * s, 0.14, 0.036, 0.037, 0.018, 0.029, accent)
            arc(
                g,
                [
                    p(0, 0.145, 0.211),
                    p(0, 0.146, 0.194),
                    p(0.013 * s, 0.143, 0.188),
                    p(0.023 * s, 0.141, 0.197),
                ],
                0.0018,
                "night",
                5,
                2,
            )
        g.ring(p(0, 0, 0.141), rot @ Z, 0.108 * scale, 0.009 * scale, "cupred", 24, 6)

    g.part("沙发区/沙发靠偶")
    plush(-2.492, 2.447, 0.436, 1, "fur", "creamfur", -0.58, 0.053)
    g.part("沙发区/茶几靠偶")
    plush(-2.26, 3.262, 0.445, 0.64, "creamfur", "apricot", -0.81, 0.101)
    g.part("沙发区/侧几靠偶")
    plush(-3.116, 2.698, 0.473, 0.91, "pinefur", "#b6ca91", -1.04, 0.042)
    for x in (-2.38, -1.72):
        g.part(f"沙发区/双人沙发/{'左' if x < -2 else '右'}坐垫/滚边")
        for z0 in (0.294, 0.393):
            arc(
                g,
                [
                    (x - 0.31, 2.419, z0),
                    (x - 0.31, 2.69, z0),
                    (x - 0.283, 2.791, z0),
                    (x, 2.803, z0),
                    (x + 0.283, 2.791, z0),
                    (x + 0.31, 2.69, z0),
                    (x + 0.31, 2.419, z0),
                ],
                0.0035,
                "fur",
                5,
                3,
            )
    g.commit()
    g = editable.Batch(col, "接待角 · 纪念相框、纸袋与书架侧几")
    g.part("沙发区/侧几")
    g.box((-3.187, 2.699, 0.43), (0.422, 0.404, 0.041), "maple")
    for x in (-3.375, -3.002):
        for y in (2.534, 2.871):
            g.box((x, y, 0.205), (0.032, 0.032, 0.41), "satin")
    g.part("沙发区/侧几书堆")
    for n in range(3):
        a = -0.015 + 0.18 * sin(2 * n)
        g.box((-3.19, 2.691, 0.035 + n * 0.062), (0.289, 0.324, 0.061), ["boxoak", "drift", "paper"][n], a)
    for j in [1, 2]:
        g.part(f"前书架/纪念相框 {j}")
        z = 0.531 + 0.38 * j
        x = -3.332 + 0.085 * (j % 2)
        t = M.Rotation(0.24, 3, "X")
        p = V((x, 2.428, z + 0.091))
        g.box(p, (0.248, 0.018, 0.188), "night" if j % 2 else "maple", t)
        g.box(p + t @ Y * 0.011, (0.226, 0.005, 0.165), "quartz", t)
        art.put(g, "campus", p + t @ Y * 0.014, -X, 0.21, 0.143, up=t @ Z)
    g.part("前书架/书架顶书堆")
    for j in range(4):
        g.box(
            (-3.239 + 0.02 * sin(j), 2.258, 1.70 + 0.027 * j),
            (0.368, 0.221, 0.026),
            ["night", "milk", "ply", "sapphire"][j],
            0.18 * sin(j * 1.5),
        )
    g.part("前书架/开放书架/护板")
    for x in (-3.533, -3.007):
        g.box((x, 2.267, 1.474), (0.032, 0.379, 0.391), "maple")
    g.part("沙发区/茶几书堆")
    for i in range(4):
        g.box(
            (-1.851, 3.299, 0.182 + 0.026 * i),
            (0.212, 0.274, 0.024),
            ("honey", "paper", "sapphire", "quartz")[i],
            0.09 * sin(i),
        )
    g.part("沙发区/茶几礼盒")
    g.box((-2.214, 3.32, 0.246), (0.231, 0.252, 0.155), "boxoak")
    for x in (-2.26, -2.17):
        g.box((x, 3.32, 0.328), (0.017, 0.252, 0.008), "quartz")
    g.part("接待台/登记本/登记单")
    for i in range(3):
        t = M.Rotation(0.03 * i, 3, "Z")
        g.box((-0.626, 3.296, 0.779 + 0.002 * i), (0.18, 0.248, 0.002), "quartz", t)
    art.put(g, "form", (-0.626, 3.296, 0.784), -Y, 0.22, 0.17, up=X)
    # 接待台电源、走线和挂线夹
    g.part("接待台/接待电源线")
    arc(
        g,
        [
            (-0.176, 2.413, 2.653),
            (-0.181, 2.416, 2.12),
            (-0.179, 2.413, 1.24),
            (-0.258, 2.439, 0.945),
            (-0.494, 2.63, 0.9),
        ],
        0.005,
        "ivory",
    )
    for z in (2.38, 1.96, 1.495):
        g.box((-0.179, 2.411, z), (0.026, 0.022, 0.018), "quartz")
    g.part("接待台/接待充电头")
    for i in range(3):
        g.box((-0.454 - 0.048 * i, 2.64, 0.907), (0.036, 0.047, 0.05), "sash" if i == 1 else "milk")
    for number, (x, y) in enumerate([(-0.236, 7.861), (-0.43, 7.98), (-0.661, 8.078)], 1):
        g.part(f"清洁角/提桶 {number}")
        g.profile(
            x,
            y,
            [
                (0.003, 0.098),
                (0.014, 0.106),
                (0.218, 0.127),
                (0.227, 0.132),
                (0.232, 0.121),
                (0.21, 0.117),
                (0.023, 0.096),
            ],
            "scarlet" if x < -0.24 else "graphite",
            16,
        )
        arc(
            g,
            [
                (x - 0.101, y, 0.074),
                (x - 0.066, y + 0.013, 0.119),
                (x + 0.045, y - 0.025, 0.132),
                (x + 0.10, y, 0.092),
            ],
            0.007,
            "ferrule",
        )
    for i in range(5):
        g.part(f"清洁角/清洁工具 {i + 1}")
        x = -0.724 + 0.102 * i
        y = 8.587 - 0.157 * (i % 2)
        top = (x + 0.078 * sin(i * 3), 8.71, 1.291 + 0.155 * sin(i))
        g.tube((x, y, 0.038), top, 0.012, ["ferrule", "apricot", "cupred", "cobalt", "sash"][i], 8)
        g.tube(V(top) - Z * 0.11, top, 0.016, "rubber", 8)
        if i % 2:
            g.box((x, y, 0.037), (0.184, 0.088, 0.039), "satin")
        else:
            for k in range(8):
                g.tube((x - 0.057 + k * 0.016, y, 0.005), (x - 0.033 + 0.009 * k, y, 0.143), 0.012, "teal", 6)
    # 木架上散置的文件、旧器材与门边储物
    for number, (sx, sy, z0) in enumerate(
        [(-1.375, 8.563, 0.042), (-1.027, 8.571, 0.041), (-1.001, 8.582, 1.161)], 1
    ):
        g.part(f"后墙收纳/器材堆 {number}")
        for i in range(5):
            p = V((sx + 0.009 * sin(i), sy, z0 + 0.024 + i * 0.044))
            g.box(
                p,
                (0.215, 0.244, 0.043),
                ["graphite", "honey", "sapphire", "night", "quartz"][i],
                0.084 * sin(i),
            )
            g.box(p - Y * 0.13, (0.097, 0.004, 0.013), "grey")
    g.part("后墙收纳/门边书堆")
    for j in range(3):
        x, y = -2.949, 7.388
        g.box(
            (x, y, 0.236 + 0.053 * j),
            (0.236, 0.266, 0.052),
            ["quartz", "periwinkle", "boxoak"][j],
            -0.16 + 0.076 * j,
        )
    g.commit()


def testing(col, art):
    g = editable.Batch(col, "测试台 · 网孔背板、散热风扇、显示器支架与信号线")
    g.part("测试工位/黑色主机/背板")
    g.box((0.42, 8.013, 0.925), (0.193, 0.008, 0.209), "graphite")
    for number, (y, dx) in enumerate([(0.906, 0), (1.084, 0.015)], 1):
        g.part(f"测试工位/黑色主机/风扇 {number}")
        a = V((0.411 + dx, 8.004, y))
        if y > 1:
            g.box(a + Y * 0.004, (0.18, 0.012, 0.15), "night")
        g.tube(a + 0.003 * Y, a - 0.006 * Y, 0.069, "night", 20)
        for j in range(7):
            t = M.Rotation(tau * j / 7, 3, "Y")
            g.ellip(
                a + t @ X * 0.038 - 0.008 * Y,
                (0.026, 0.006, 0.009),
                "q37_steel",
                9,
                4,
                t @ M.Rotation(0.35, 3, "Y"),
            )
        g.tube(a - 0.009 * Y, a - 0.016 * Y, 0.02, "sash", 12)
        for j in range(3):
            g.ring(a - Y * 0.016, Y, 0.029 + 0.018 * j, 0.0018, "ferrule", 20, 4)
        for j in range(3):
            t = M.Rotation(pi * j / 3, 3, "Y")
            g.tube(a - 0.016 * Y + 0.071 * (t @ X), a - 0.016 * Y - 0.071 * (t @ X), 0.0015, "ferrule", 4)
    g.part("测试工位/黑色主机/接口")
    for j in range(5):
        g.box((0.409, 8.002, 0.794 + 0.007 * j), (0.146, 0.017, 0.003), "night")
    for j in range(4):
        g.box((0.514, 8.002, 0.871 + 0.026 * j), (0.012, 0.011, 0.018), "sapphire")
    for i in range(3):
        g.part(f"测试工位/主机线缆 {i + 1}")
        a = V((0.513, 7.987, 0.875 + 0.026 * i))
        g.box(a, (0.013, 0.033, 0.011), "graphite")
        arc(
            g,
            [
                a,
                (0.532, 7.949, 0.811),
                (0.672, 7.978, 0.768),
                (0.735 + 0.048 * i, 8.03, 0.767),
                (0.64 + 0.035 * i, 8.277, 0.767),
                (0.748, 8.395, 0.767),
                (0.961, 8.621, 0.759),
                (0.911 + 0.052 * i, 8.704, 0.609),
                (0.85, 8.673, 0.126 + 0.031 * i),
                (0.739 + i * 0.112, 8.621, 0.018),
                (0.348, 8.493, 0.01 + 0.006 * i),
            ],
            0.0037,
            "rubber",
            6,
            4,
        )
    for p in ((0.81, 8.388, 0.772), (1.154, 8.42, 0.772)):
        g.part(f"测试工位/{'横屏' if p[0] < 1 else '竖屏'}/底座")
        g.pill(p, (0.21, 0.135, 0.018), 0.021, "graphite", 3)
    g.part("测试工位/竖屏/支架")
    g.box((1.159, 8.416, 0.953), (0.038, 0.032, 0.368), "sash")
    g.box((1.153, 8.369, 1.052), (0.063, 0.092, 0.097), "graphite")
    g.part("测试工位/测试键盘/按键")
    for i in range(4):
        for j in range(14):
            g.box((0.678 + 0.0202 * j, 8.105 + 0.023 * i, 0.778), (0.018, 0.02, 0.004), "keycap")
    g.part("测试工位/测试鼠标垫")
    g.pill((1.091, 8.123, 0.762), (0.186, 0.212, 0.004), 0.018, "night", 4)
    g.part("测试工位/测试鼠标")
    g.ellip((1.092, 8.144, 0.786), (0.032, 0.057, 0.024), "sash", 12, 6)
    g.part("测试工位/鼠标线")
    arc(
        g,
        [
            (1.092, 8.194, 0.771),
            (1.079, 8.252, 0.769),
            (0.918, 8.285, 0.766),
            (0.911, 8.47, 0.766),
            (0.96, 8.712, 0.711),
            (0.999, 8.671, 0.145),
            (0.984, 8.568, 0.007),
            (0.78, 8.466, 0.005),
        ],
        0.0029,
        "sash",
    )
    g.part("北墙展陈/壁挂大屏/屏线")
    arc(
        g,
        [
            (1.49, 8.755, 1.51),
            (1.5, 8.703, 1.29),
            (1.536, 8.683, 1.118),
            (1.625, 8.683, 1.066),
            (1.731, 8.692, 1.137),
            (1.755, 8.71, 1.51),
        ],
        0.0036,
        "sash",
        6,
        8,
    )
    arc(
        g,
        [(1.202, 8.749, 1.51), (1.194, 8.717, 1.284), (1.174, 8.699, 0.981), (1.179, 8.716, 0.896)],
        0.004,
        "sash",
    )
    # 竖屏边框与桌面开关
    t = M.Rotation(radians(-18), 3, "Z")
    g.part("测试工位/竖屏/边框")
    g.box(V((1.14, 8.34, 1.06)) - t @ Y * 0.013, (0.256, 0.003, 0.474), "disc", t)
    g.box(V((1.14, 8.34, 1.06)) + t @ V((0.104, -0.014, -0.244)), (0.012, 0.004, 0.0024), "greenled", t)
    for number, x in enumerate((2.883, 4.622), 1):
        g.part(f"北墙展陈/北墙插座 {number}")
        g.box((x, 8.784, 0.298), (0.149, 0.03, 0.083), "ivory")
        for s in (-1, 1):
            for k in (-1, 1):
                g.box((x + s * 0.037 + k * 0.008, 8.767, 0.312), (0.004, 0.007, 0.012), "sash")
    # 沿北墙打包的替换件、敞口瓦楞纸箱与线盘
    for i in range(4):
        g.part(f"北墙备件/备件机箱 {i + 1}")
        a = V((2.482 + 0.457 * i, 8.544, 0.134))
        g.box(a, (0.434, 0.329, 0.258), "night" if i % 2 else "disc")
        for j in range(9):
            g.box(a + V((0.077 + 0.012 * j, -0.166, 0.01)), (0.006, 0.009, 0.174), "graphite")
        g.box(a + V((-0.121, -0.166, 0.065)), (0.074, 0.006, 0.029), "ivory")
        g.part(f"北墙备件/备件机箱 {i + 1}/盘线")
        for k in range(2):
            g.ring(a + Z * (0.14 + 0.009 * k), Z, 0.097 + 0.014 * k, 0.005, "rubber", 20, 5)
    g.part("北墙备件/敞口纸箱")
    x, y = 3.061, 8.167
    g.box((x, y, 0.009), (0.372, 0.282, 0.014), "boxoak")
    for s in (-1, 1):
        g.box((x + s * 0.182, y, 0.108), (0.008, 0.28, 0.21), "boxoak")
        g.box((x, y + s * 0.137, 0.108), (0.359, 0.008, 0.21), "boxoak")
        g.box((x + s * 0.238, y, 0.238), (0.134, 0.272, 0.005), "boxoak", M.Rotation(-s * 0.425, 3, "Y"))
        g.box((x, y + s * 0.168, 0.254), (0.361, 0.114, 0.005), "boxoak", M.Rotation(s * 0.94, 3, "X"))
    g.part("北墙备件/地面电源线")
    arc(
        g,
        [
            (2.86, 8.743, 0.286),
            (2.817, 8.656, 0.062),
            (2.63, 8.428, 0.007),
            (2.297, 8.21, 0.006),
            (2.265, 7.994, 0.006),
            (2.557, 7.912, 0.006),
            (2.668, 8.06, 0.007),
            (2.298, 8.137, 0.006),
            (1.912, 8.067, 0.006),
            (1.39, 8.148, 0.01),
            (0.947, 8.451, 0.009),
        ],
        0.005,
        "rubber",
    )
    g.commit()


def desk(col, art):
    g = editable.Batch(col, "四拼桌 · 理线口、充电线、登记单与随身用品")
    for number, (x, y, a) in enumerate([(-2.01, 6.43, 0.11), (-2.19, 5.15, -0.16)], 1):
        t = M.Rotation(a, 3, "Z")
        g.part(form_path(number))
        art.put(g, "form", (x, y, 0.771), t @ X, 0.182, 0.24, up=t @ Y)
    for number, (x, y, z, a) in enumerate([(-1.92, 4.92, 0.765, -18), (-1.42, 6.20, 0.765, 155)], 1):
        t = M.Rotation(radians(a), 3, "Z")
        p = V((x, y, z))
        g.part(f"桌面电子/笔记本电脑 {number:02}/转轴和接口")
        for sign in (-1, 1):
            g.tube(
                p + t @ V((sign * 0.144, 0.115, 0)), p + t @ V((sign * 0.115, 0.115, 0)), 0.007, "night", 8
            )
        for j in range(3):
            g.box(p + t @ V((0.17, 0.083 - 0.031 * j, -0.007)), (0.002, 0.017, 0.006), "night", t)
    for number, (pts, clr) in enumerate(
        [
            (
                [
                    (-1.683, 5.609, 0.859),
                    (-1.656, 5.664, 0.889),
                    (-1.557, 5.674, 0.785),
                    (-1.493, 5.483, 0.756),
                    (-1.605, 5.45, 0.756),
                    (-1.651, 5.611, 0.845),
                    (-1.52, 5.761, 0.757),
                    (-1.31, 5.848, 0.753),
                    (-1.234, 5.764, 0.764),
                ],
                "rubber",
            ),
            (
                [
                    (-1.611, 5.582, 0.824),
                    (-1.545, 5.55, 0.835),
                    (-1.46, 5.389, 0.756),
                    (-1.554, 5.323, 0.754),
                    (-1.604, 5.382, 0.754),
                    (-1.478, 5.442, 0.754),
                    (-1.41, 5.31, 0.755),
                    (-1.698, 5.19, 0.756),
                    (-1.689, 4.975, 0.755),
                ],
                "quartz",
            ),
        ],
        1,
    ):
        g.part(f"桌面电子/充电线 {number:02}")
        arc(g, pts, 0.0032, clr, 6)
    for number, (x, h) in enumerate([(-1.683, 0.079), (-1.608, 0.043)], 1):
        g.part(f"桌面电子/充电器 {number:02}")
        g.pill((x, 5.59, 0.78 + h * 0.5), (0.043, 0.054, h), 0.008, "night" if h > 0.05 else "ivory", 3)
    g.part("桌面电子/手机")
    rot = M.Rotation(0.29, 3, "Z")
    g.pill((-1.225, 5.69, 0.757), (0.078, 0.157, 0.013), 0.012, "sash", 4, rot)
    g.pill((-1.225, 5.69, 0.764), (0.072, 0.15, 0.002), 0.011, "ink", 4, rot)
    for number, (x, y) in enumerate([(-1.236, 6.898), (-1.958, 5.958)], 1):
        g.part(f"桌面用品/透明水瓶 {number:02}")
        g.profile(
            x,
            y,
            [(0.751, 0.033), (0.759, 0.037), (0.919, 0.037), (0.934, 0.029), (0.943, 0.021)],
            "acrylic",
            16,
        )
        g.tube((x, y, 0.934), (x, y, 0.971), 0.023, "pinefur", 12)
        g.tube((x, y, 0.758), (x, y, 0.867), 0.032, "q37_mist", 16)
        g.ring((x, y, 0.859), Z, 0.036, 0.002, "satin", 16, 5)
    # 纸巾盒
    g.part("桌面用品/长桌纸巾盒")
    g.box((-1.936, 6.818, 0.786), (0.208, 0.126, 0.072), "periwinkle")
    g.box((-1.936, 6.818, 0.824), (0.118, 0.039, 0.004), "sapphire")
    g.sweep(
        [
            [(-1.976, 6.81, 0.825), (-1.896, 6.811, 0.825)],
            [(-1.983, 6.805, 0.857), (-1.903, 6.803, 0.865)],
            [(-2.011, 6.764, 0.882), (-1.918, 6.776, 0.889)],
        ],
        "paper",
        False,
        False,
        True,
    )
    g.commit()


def facade(col, window_posts):
    import json
    from pathlib import Path
    from mathutils.geometry import delaunay_2d_cdt

    outlines = json.loads(Path(__file__).with_name("college.json").read_text(encoding="utf8"))
    # 在像素坐标中做约束三角剖分。奇数重覆盖为字面，偶数重为字腔。
    points, polygons = [], []
    for loop in outlines:
        ring = [V((x, -y)) for x, y in loop]
        if sum(a.cross(b) for a, b in zip(ring, ring[1:] + ring[:1])) < 0:
            ring.reverse()
        polygons.append(list(range(len(points), len(points) + len(ring))))
        points.extend(ring)
    vertices, _, triangles, _, _, sources = delaunay_2d_cdt(points, [], polygons, 1, 1e-5)
    front = [tuple(t) for t, ids in zip(triangles, sources) if len(ids) % 2]
    edges = {(a, b) for t in front for a, b in zip(t, t[1:] + t[:1])}
    border = [(a, b) for a, b in edges if (b, a) not in edges]
    count = len(vertices)
    assert len({a for a, b in border}) == len(border) == count, "院名轮廓相交或含孤立点"
    # 前盖与侧壁分材质构建：深藏青烤漆正面压低眩光，暗夜蓝金属侧壁强化白格栅前的轮廓可读性。
    profile = [(-2.92 + 3.73 * x / 1590, 3.21 + 0.394 * (0.5 + y / 225)) for x, y in vertices]
    front_y, back_y = -0.194, -0.150
    front_coords = [(x, front_y, z) for x, z in profile]
    coords = [(x, y, z) for y in (front_y, back_y) for x, z in profile]
    back_and_side = [tuple(i + count for i in reversed(t)) for t in front]
    back_and_side += [(b, a, a + count, b + count) for a, b in sorted(border)]
    enamel = paint.make("enamel", "0f336b", 0.32, 0.02)
    bs = shader(enamel)
    bs.inputs["Specular IOR Level"].default_value = 0.34
    bs.inputs["Coat Weight"].default_value = 0.18
    bs.inputs["Coat Roughness"].default_value = 0.22
    g = editable.Batch(col, "门头 · 深蓝烤漆立体中英文字")
    g.part("门头/立体院名")
    g.add(front_coords, front, enamel)
    g.add(coords, back_and_side, "night")
    g.commit()

    g = editable.Batch(col, "门头 · 背挂型材、接缝、密封胶条与不锈钢收口")
    g.part("门头/立体院名/背挂型材")
    # 中英文分段挂装，跳过中英文空白间隙，避免横穿字符形成视觉干扰线。
    for top, z in ((True, 3.293), (False, 3.100)):
        row_xs = sorted(x for x, height in profile if (height > 3.21) == top)
        segs = []
        seg_start = prev = row_xs[0]
        for x in row_xs[1:]:
            if x - prev > 0.08:
                segs.append((seg_start, prev))
                seg_start = x
            prev = x
        segs.append((seg_start, prev))
        for x0, x1 in segs:
            if x1 - x0 > 0.04:
                g.span(x0 + 0.008, x1 - 0.008, back_y, -0.13, z - 0.004, z + 0.004, "q37_steel")
    for x in (-3.15, -1.9, -0.65, 0.3, 2.1, *window_posts):
        g.part(("玻璃幕墙/左窗框" if x < 0 else "正门/中门框" if x < 3 else "玻璃幕墙/右窗框") + "/胶条")
        for s in (-1, 1):
            g.box((x + 0.023 * s, -0.023, 1.29), (0.012, 0.017, 2.49), "rubber")
        for z in (0.138, 2.503):
            g.tube((x, -0.031, z), (x, -0.035, z), 0.0045, "q37_steel", 8)
    g.part("基地牌匾/中柱/铆钉")
    for x in (-0.636, -0.014):
        for i in range(8):
            z = 0.148 + i * 0.339
            g.tube((x, -0.098, z), (x, -0.103, z), 0.006, "brassrim", 8)
    g.part("门套/红色门套/收口")
    for x in (-3.30, 2.60):
        for z in (0.39, 1.46, 2.46):
            g.box(
                (x + (-0.02 if x > 0 else 0.02) * (2.6 - z) / 2.7, -0.419, z),
                (0.271, 0.005, 0.004),
                "scarlet",
            )
    g.part("门头/院徽/外圈")
    g.ring((-3.17, -0.161, 3.21), Y, 0.195, 0.007, "q37_trim", 42, 6)
    g.commit()


def foyer(col):
    g = editable.Batch(col, "玄关 · 电路线条、过孔、线脚和墙脚防撞条")
    # 219 帧 4924：线路从通道内侧伸向玻璃门，底部和中下部各有细横边。
    for x, d in [(0.041, 1), (2.359, -1)]:
        g.part(f"玄关/{'左' if x < 1 else '右'}翼墙/电路")
        for z, y, dz in [(0.48, 0.38, -0.18), (1.05, 0.045, 0), (1.69, 0.28, -0.22),
                         (1.97, 0.57, 0), (2.21, 0.045, 0.22)]:
            p = V((x, y, z + dz))
            path = [(x, 0.946, z)]
            if dz:
                path.extend([(x, 0.755, z), (x, 0.47, z + dz)])
            path.append(p)
            for a, b in zip(path, path[1:]):
                g.beam(a, b, 0.006, 0.002, "q37_trim", up=X)
            if y > 0.05:
                g.ring(p, X, 0.032, 0.003, "q37_trim", 16, 4)
                g.tube(p, p + 0.002 * X * d, 0.014, "alu", 8)
        g.box((x, 0.5, 0.032), (0.012, 0.892, 0.061), "q37_steel")
        g.box((x, 0.495, 2.593), (0.005, 0.91, 0.014), "q37_pcb_orange")
    g.commit()


def ceiling(col, art):
    g = editable.Batch(col, "顶棚 · 藤蔓、金属抱箍与明装支线")
    rng = random.Random(316)
    for i in range(12):
        g.part(f"消防管与绿植/垂藤 {i + 1:02}")
        x = -3.396 + i * 0.763
        g.ring((x, 2.08, 2.66), X, 0.029, 0.006, "q37_steel", 12, 4)
        a = V((x, 2.082, 2.666))
        t = i * 1.38
        pts = [
            a + V((j * 0.063, sin(j * 0.7 + t) * 0.092, -0.026 - 0.123 * sin(pi * j / 12) ** 2))
            for j in range(13)
        ]
        arc(g, pts, 0.003, "q37_ivy_dark", 4, 2)
        for j, p in enumerate(pts):
            for s in (-1, 1):
                angle = t + j * 0.8
                v = V((cos(angle), sin(angle), rng.uniform(-0.15, 0.52))).normalized()
                w = V((-0.1, s * 0.4, 1)).normalized()
                art.put(
                    g,
                    "leaf",
                    p + V((0, s * 0.029, -0.023)),
                    v,
                    rng.uniform(0.057, 0.113),
                    rng.uniform(0.077, 0.159),
                    "silk",
                    up=w,
                )
    for number, y in enumerate((3.393, 5.742, 7.755), 1):
        g.part(f"顶灯/灯具支线 {number:02}")
        g.box((-2.821, y, 3.232), (1.5, 0.021, 0.029), "satin")
        g.box((-3.478, y, 3.214), (0.105, 0.102, 0.042), "quartz")
    g.part("顶灯/主线槽")
    g.box((-3.52, 5.71, 3.23), (0.026, 4.341, 0.035), "satin")
    g.part("轨道灯/轨道吊架")
    for k in range(5):
        y = 2.75 + 1.33 * k
        g.box((3.05, y, 3.139), (0.021, 0.022, 0.212), "graphite")
        g.box((3.05, y, 3.025), (1.509, 0.021, 0.026), "sash")
    g.commit()


def medals(col, art):
    """前廊玫红展墙前的红蓝错台，短支撑脚卡住后倾木匾。"""
    g = editable.Batch(col, "风采廊 · 红蓝错台和多层镶框奖牌")
    g.part("风采墙/风采卡墙/分格条")
    for i in range(9):
        x = -3.503 + 2.91 * i / 8
        g.box((x, 1.794, 1.55), (0.009, 0.005, 1.926), "quartz")
    for j in range(8):
        g.box((-2.055, 1.794, 0.594 + 1.912 * j / 7), (2.927, 0.005, 0.009), "quartz")
    for i in range(6):
        g.part(f"风采墙/奖牌展台 {i + 1:02}")
        x = -3.285 + 0.481 * i
        h = [0.646, 0.482, 0.522, 0.438, 0.508, 0.471][i]
        g.box((x, 1.541, h / 2), (0.475, 0.482, h), "cobalt" if i in [1, 3] else "lacquer")
        g.box((x, 1.208, 0.147), (0.291, 0.18, 0.293), "cobalt" if i % 2 else "lacquer")
        if i in [1, 3, 4]:
            g.box((x, 0.983, 0.128), (0.248, 0.266, 0.256), "cobalt" if i % 2 else "lacquer")
        for j in range(4):
            g.part(f"奖牌/奖牌 {4 * i + j + 1:02}")
            wide = j == 1 and i % 2
            w, d = (0.211, 0.151) if wide else (0.171, 0.229 + 0.01 * sin(i + j))
            side = -1 if j % 2 == 0 else 1
            x1 = x + side * 0.111
            y = 1.677 if j < 2 else 1.421
            a = -0.27 - 0.128 * (j > 1)
            t = M.Rotation(sin(4 * i + j) * 0.095, 3, "Z") @ M.Rotation(a, 3, "X")
            p = V((x1, y, h + d * cos(a) * 0.5 - 0.011 * sin(a)))
            g.box(p, (w, 0.022, d), "walnut" if (j + i) % 3 else "redwood", t)
            g.box(p - t @ Y * 0.012, (w - 0.011, 0.006, d - 0.011), "brassrim" if j % 3 else "ferrule", t)
            g.box(p - t @ Y * 0.015, (w - 0.017, 0.004, d - 0.017), "night", t)
            art.put(
                g,
                "diploma2" if wide else f"cert{(i + j) % 2}",
                p - t @ Y * 0.0175,
                t @ X,
                w - 0.021,
                d - 0.021,
                up=t @ Z,
            )
            g.beam(p + 0.011 * (t @ Y), (x1, y + 0.075, h + 0.004), 0.018, 0.007, "walnut")
            for u in (-1, 1):
                for v in (-1, 1):
                    a0 = p + t @ V(((w * 0.5 - 0.012) * u, -0.017, (d * 0.5 - 0.012) * v))
                    g.tube(a0, a0 - 0.002 * (t @ Y), 0.0027, "brassrim", 6)
    g.part("风采墙/电路装饰")
    for j in range(5):
        y = 0.345 + 0.138 * (j % 3)
        z = 0.257 + j * 0.459
        a = V((-3.554, y, z))
        b = a + V((0, 0.274, 0.0))
        c = b + V((0, 0.249, (-1) ** j * 0.242))
        p = V((-3.554, 1.78, c.z))
        for start, stop in [(a, b), (b, c), (c, p)]:
            g.beam(start, stop, 0.009, 0.004, "q37_trim", up=X)
        g.ring(a, X, 0.032, 0.005, "q37_trim", 14, 5)
        g.tube(a, a + 0.004 * X, 0.015, "q37_trim", 9)
    g.commit()
