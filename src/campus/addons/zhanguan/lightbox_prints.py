# SPDX-License-Identifier: GPL-3.0-only
"""为展厅全部 20 面灯箱生成高清独立灯片。

参考各灯箱真实宽高比与原版面疏密，大标题使用可核实的公共展陈主题，
正文与配图采用清晰锐利的匿名化信息条纹、数据图表与矢量几何插画，不编造未核实正文或真实姓名。
"""

import math
from pathlib import Path
import random
import sys

import numpy as np
from PIL import Image, ImageDraw

from fonts import load_pil_font
from typeset import font, label


W, H = 1536, 2446
W_EAST, H_EAST = 1536, 2245
W_NORTH, H_NORTH = 1200, 2318
W_OVER, H_OVER = 1536, 2072
W_PARTY, H_PARTY = 2200, 1670


def _font(size: int, weight: int = 600, style: str = "sans"):
    """按风格与字重跨平台加载中文字体。"""
    if style == "sans":
        return font(size, weight)
    return load_pil_font(style, size, weight=weight, fallback_default=True)


def _center_text(draw, cx: float, cy: float, text: str, size: int, color, weight: int = 700, style: str = "sans",
                 stroke_width: int = 0, stroke_fill=None):
    """按实际字形包围盒精确居中绘制文字，防止溢出或基线偏移。"""
    f = _font(size, weight, style)
    l, t, r, b = draw.textbbox((0, 0), text, font=f, stroke_width=stroke_width)
    draw.text(
        (cx - (l + r) * 0.5, cy - (t + b) * 0.5),
        text,
        font=f,
        fill=color,
        stroke_width=stroke_width,
        stroke_fill=stroke_fill,
    )


def _anon_bars(draw, rng: random.Random, x: int, y: int, width: int, lines: int, step: int,
               bar_h: int, color, indent_first: bool = False, centered: bool = False):
    """绘制清晰圆角匿名化信息排版条纹，替代低清模糊伪字块。"""
    rad = max(2, bar_h // 2)
    for i in range(lines):
        cy = y + i * step
        ratio = rng.uniform(0.52, 0.80) if i == lines - 1 else rng.uniform(0.88, 1.0)
        total_w = int(width * ratio)
        if centered:
            cur = x + (width - total_w) // 2
            end = cur + total_w
        else:
            cur = x + (int(step * 1.1) if (indent_first and i == 0) else 0)
            end = x + total_w
        while cur + bar_h * 2 < end:
            seg = min(rng.randint(int(width * 0.14), int(width * 0.34)), end - cur)
            if end - (cur + seg) < bar_h * 3:
                seg = end - cur
            draw.rounded_rectangle((cur, cy, cur + seg, cy + bar_h), radius=rad, fill=color)
            cur += seg + rng.randint(max(8, bar_h), max(16, int(bar_h * 1.8)))


def paper(title: str, w: int = W, h: int = H, title_y: int | None = None, title_size: int | None = None):
    """生成展厅通用科技蓝白光晕底纸与顶部红标题（兼容不同宽高比）。"""
    y, x = np.ogrid[:h, :w]  # 构造像素纵横坐标网格用于背景蓝白波纹渐变
    x = x / float(w)  # 归一化横坐标到 [0, 1]
    y = y / float(h)  # 归一化纵坐标到 [0, 1]
    field = np.maximum(1.0 - 6.0 * y - 0.86 * x, 1.0 - 7.0 * (1.0 - y) - 0.82 * (1.0 - x))  # 计算上下对角水波覆盖权重
    data = np.tile(np.float32([244, 240, 210]), (h, w, 1))  # 初始化暖白底纸 RGB 浮点画布
    for i, tint in enumerate([(81, 211, 230), (0, 169, 222), (5, 123, 207)]):
        wave = field + 0.11 * np.sin(x * 9.0 + y * 13.0 + 2.0 * i) + 0.07 * np.cos(x * 5.0 - y * 22.0)  # 叠加柔和科技波纹
        alpha = np.clip((wave - 0.19 * i) * 1.6, 0.0, 1.0) ** 1.5  # 将波纹权重平滑映射到 [0, 1] 透明系数
        data += (np.float32(tint) - data) * alpha[:, :, None]  # 按层次混合三阶科技蓝渐变
    sheet = Image.fromarray(np.clip(data, 0, 255).astype("uint8"))  # 裁剪并转换为 PIL 图像对象
    d = ImageDraw.Draw(sheet, "RGBA")
    sx, sy = w / float(W), h / float(H)
    for i in range(9):
        d.arc(
            (-175 * sx, (-480 + i * 15) * sy, 1600 * sx, (277 + i * 13) * sy),
            13, 158, (255, 255, 255, 88), 2,
        )
        d.arc(
            (15 * sx, h - (290 - i * 13) * sy, w + 350 * sx, h + 556 * sy),
            196, 356, (255, 255, 255, 74), 2,
        )
    if title:
        ty = title_y if title_y is not None else int(184 * sy)
        ts = title_size if title_size is not None else int(112 * min(sx, 1.0))
        label(d, w // 2, ty, title, ts, "#9b201c", 790)
    return sheet, d


def _draw_card_frame(d, x0: int, y0: int, x1: int, y1: int, radius: int = 26,
                     fill=(255, 253, 247, 228), outline=(145, 198, 222, 235), width: int = 4):
    """绘制带轻微投影的现代展板圆角卡片。"""
    d.rounded_rectangle((x0 + 6, y0 + 8, x1 + 6, y1 + 8), radius=radius, fill=(14, 62, 102, 28))
    d.rounded_rectangle((x0, y0, x1, y1), radius=radius, fill=fill, outline=outline, width=width)


def _draw_scene_illustration(d, x0: int, y0: int, x1: int, y1: int, theme: str, seed: int = 1):
    """在卡片配图区绘制清晰锐利的矢量扁平几何插画（绝不使用模糊照片或真实人脸）。"""
    rng = random.Random(seed)
    w, h = x1 - x0, y1 - y0
    palettes = {
        "campus": ((132, 198, 240), (218, 242, 252), (186, 76, 62), (76, 148, 92)),
        "science": ((20, 62, 118), (58, 134, 196), (92, 212, 236), (236, 192, 92)),
        "innovation": ((24, 78, 138), (94, 174, 226), (242, 168, 68), (255, 244, 214)),
        "practice": ((124, 192, 234), (232, 244, 236), (78, 152, 96), (222, 146, 74)),
        "volunteer": ((196, 68, 62), (248, 184, 118), (255, 240, 206), (52, 122, 184)),
        "stage": ((142, 42, 96), (226, 118, 156), (246, 204, 118), (255, 246, 236)),
        "smart": ((18, 86, 154), (72, 172, 228), (188, 238, 255), (248, 198, 92)),
        "trophy": ((22, 68, 122), (56, 142, 202), (242, 194, 88), (255, 238, 178)),
    }
    c_top, c_bot, c_acc1, c_acc2 = palettes.get(theme, palettes["science"])

    # 渐变背景底色
    steps = max(24, h // 6)
    for s in range(steps):
        t = s / float(steps - 1)
        col = tuple(int(c_top[k] * (1.0 - t) + c_bot[k] * t) for k in range(3)) + (255,)
        ya = int(y0 + h * s / steps)
        yb = int(y0 + h * (s + 1) / steps) + 1
        d.rectangle((x0, ya, x1, min(yb, y1)), fill=col)

    if theme == "campus":
        # 晴空白云 + 经典高校教学楼立面 + 层次绿树
        for cx, cy, rx, ry in [(0.22, 0.22, 0.11, 0.06), (0.74, 0.18, 0.14, 0.07), (0.52, 0.30, 0.09, 0.05)]:
            d.ellipse((x0 + (cx - rx) * w, y0 + (cy - ry) * h, x0 + (cx + rx) * w, y0 + (cy + ry) * h),
                      fill=(255, 255, 255, 210))
        # 远山剪影
        d.polygon([
            (x0, y1), (x0, y0 + h * 0.68), (x0 + w * 0.24, y0 + h * 0.52),
            (x0 + w * 0.56, y0 + h * 0.62), (x0 + w * 0.82, y0 + h * 0.48), (x1, y0 + h * 0.60), (x1, y1),
        ], fill=(138, 196, 184, 180))
        # 主教学楼（红砖白柱现代院楼）
        bx0, bx1 = x0 + int(w * 0.20), x0 + int(w * 0.80)
        by0, by1 = y0 + int(h * 0.36), y0 + int(h * 0.82)
        d.rectangle((bx0, by0, bx1, by1), fill=(246, 240, 230, 255), outline=(176, 152, 134, 255), width=3)
        d.rectangle((bx0 - 10, by0 - 14, bx1 + 10, by0 + 12), fill=c_acc1 + (255,))
        # 教学楼左右翼楼
        d.rectangle((bx0 - int(w * 0.10), by0 + int(h * 0.12), bx0, by1), fill=(236, 228, 214, 255))
        d.rectangle((bx1, by0 + int(h * 0.12), bx1 + int(w * 0.10), by1), fill=(236, 228, 214, 255))
        # 整齐窗格
        for row in range(4):
            wy = by0 + int(h * 0.06) + row * int(h * 0.095)
            for col_i in range(9):
                wx = bx0 + int(w * 0.03) + col_i * int(w * 0.062)
                d.rectangle((wx, wy, wx + int(w * 0.042), wy + int(h * 0.058)), fill=(74, 132, 176, 235))
        # 底层草坪与树冠
        d.rectangle((x0, y0 + int(h * 0.80), x1, y1), fill=(96, 166, 98, 255))
        for tx, r_tree in [(0.10, 0.09), (0.18, 0.07), (0.84, 0.08), (0.92, 0.10), (0.36, 0.055), (0.66, 0.06)]:
            r_px = int(min(w, h) * r_tree * 1.45)
            cx_t = x0 + int(w * tx)
            cy_t = y0 + int(h * 0.78)
            d.ellipse((cx_t - r_px, cy_t - r_px, cx_t + r_px, cy_t + r_px),
                      fill=(58 + rng.randint(0, 36), 132 + rng.randint(0, 32), 74, 245))

    elif theme in ("science", "smart"):
        # 科技网格 + 节点连线网络 + 数据图表卡片
        step_g = max(36, w // 14)
        for gx in range(x0 + step_g, x1, step_g):
            d.line((gx, y0, gx, y1), fill=(255, 255, 255, 28), width=1)
        for gy in range(y0 + step_g, y1, step_g):
            d.line((x0, gy, x1, gy), fill=(255, 255, 255, 28), width=1)
        # 同心科技圆环
        cx, cy = x0 + int(w * 0.30), y0 + int(h * 0.52)
        for r_f, alp in [(0.34, 65), (0.24, 115), (0.14, 190)]:
            rr = int(min(w, h) * r_f)
            d.ellipse((cx - rr, cy - rr, cx + rr, cy + rr), outline=c_acc1 + (alp,), width=4)
        d.ellipse((cx - 18, cy - 18, cx + 18, cy + 18), fill=c_acc2 + (245,))
        # 神经网络/计算节点连线
        pts = [
            (x0 + int(w * px), y0 + int(h * py))
            for px, py in [(0.14, 0.28), (0.30, 0.52), (0.48, 0.26), (0.56, 0.68), (0.76, 0.36), (0.86, 0.66)]
        ]
        for i in range(len(pts) - 1):
            d.line((pts[i], pts[i + 1]), fill=c_acc1 + (175,), width=3)
            if i + 2 < len(pts):
                d.line((pts[i], pts[i + 2]), fill=(255, 255, 255, 95), width=2)
        for px, py in pts:
            d.ellipse((px - 10, py - 10, px + 10, py + 10), fill=(255, 255, 255, 240), outline=c_acc2 + (255,), width=3)
        # 右侧简洁数据柱状图
        bx_base = x0 + int(w * 0.60)
        by_base = y0 + int(h * 0.84)
        for idx_b, frac in enumerate([0.32, 0.48, 0.42, 0.62, 0.78]):
            bw = int(w * 0.045)
            bx = bx_base + idx_b * int(w * 0.068)
            bh = int(h * 0.52 * frac)
            col_b = c_acc2 if idx_b == 4 else c_acc1
            d.rounded_rectangle((bx, by_base - bh, bx + bw, by_base), radius=6, fill=col_b + (230,))

    elif theme == "innovation":
        # 阶梯上升箭头 + 趋势折线 + 齿轮/创意星标
        for k in range(5):
            r_arc = int(min(w, h) * (0.28 + k * 0.12))
            d.arc((x0 - r_arc // 2, y1 - r_arc, x0 + r_arc, y1 + r_arc // 2), 270, 360,
                  fill=(255, 255, 255, 58), width=3)
        # 5 根递进柱形 + 上升金线
        line_pts = []
        for idx_b, frac in enumerate([0.24, 0.38, 0.50, 0.66, 0.84]):
            bx = x0 + int(w * (0.14 + idx_b * 0.16))
            bw = int(w * 0.10)
            by_bot = y0 + int(h * 0.86)
            bh = int(h * 0.62 * frac)
            fill_b = c_acc1 + (235,) if idx_b >= 3 else (255, 255, 255, 165)
            d.rounded_rectangle((bx, by_bot - bh, bx + bw, by_bot), radius=10, fill=fill_b)
            line_pts.append((bx + bw // 2, by_bot - bh - int(h * 0.06)))
        d.line(line_pts, fill=c_acc2 + (245,), width=6)
        for px, py in line_pts:
            d.ellipse((px - 10, py - 10, px + 10, py + 10), fill=c_acc1 + (255,), outline=(255, 255, 255, 255), width=3)

    elif theme in ("practice", "volunteer"):
        # 柔和山川与社区剪影 + 温暖太阳/星徽 + 人形携手几何剪影
        sun_r = int(min(w, h) * 0.14)
        sx, sy = x0 + int(w * 0.78), y0 + int(h * 0.28)
        d.ellipse((sx - sun_r, sy - sun_r, sx + sun_r, sy + sun_r), fill=(255, 236, 178, 225))
        d.polygon([
            (x0, y1), (x0, y0 + h * 0.66), (x0 + w * 0.28, y0 + h * 0.48),
            (x0 + w * 0.62, y0 + h * 0.62), (x1, y0 + h * 0.46), (x1, y1),
        ], fill=c_acc1 + (180,))
        d.polygon([
            (x0, y1), (x0, y0 + h * 0.78), (x0 + w * 0.42, y0 + h * 0.64),
            (x0 + w * 0.78, y0 + h * 0.74), (x1, y0 + h * 0.66), (x1, y1),
        ], fill=c_acc2 + (215,))
        # 三组简洁匿名协作人物几何剪影（圆头+圆肩弧）
        for px, scale in [(0.32, 0.92), (0.50, 1.08), (0.68, 0.92)]:
            cx_p = x0 + int(w * px)
            cy_p = y0 + int(h * 0.64)
            hr = int(min(w, h) * 0.085 * scale)
            sw = int(min(w, h) * 0.16 * scale)
            sh = int(min(w, h) * 0.22 * scale)
            d.ellipse((cx_p - hr, cy_p - sh - hr, cx_p + hr, cy_p - sh + hr), fill=(255, 252, 246, 238))
            d.pieslice((cx_p - sw, cy_p - sh + hr // 2, cx_p + sw, cy_p + sh), 180, 360, fill=(255, 252, 246, 226))

    elif theme in ("stage", "trophy"):
        # 舞台光束 + 奖台/奖杯矢量图标
        cx_s = x0 + w // 2
        for dx in (-0.28, 0.0, 0.28):
            d.polygon([
                (cx_s + int(w * dx), y0),
                (cx_s + int(w * (dx - 0.16)), y1),
                (cx_s + int(w * (dx + 0.16)), y1),
            ], fill=(255, 245, 224, 34))
        # 居中讲台/荣誉杯几何造型
        d.rectangle((x0, y0 + int(h * 0.78), x1, y1), fill=(48, 22, 54, 150) if theme == "stage" else (16, 46, 86, 175))
        cup_r = int(min(w, h) * 0.20)
        cy_c = y0 + int(h * 0.44)
        d.pieslice((cx_s - cup_r, cy_c - cup_r, cx_s + cup_r, cy_c + cup_r), 0, 180, fill=c_acc1 + (245,))
        d.rectangle((cx_s - cup_r, cy_c - int(cup_r * 0.55), cx_s + cup_r, cy_c + 4), fill=c_acc1 + (245,))
        d.rectangle((cx_s - cup_r // 6, cy_c + cup_r - 2, cx_s + cup_r // 6, cy_c + int(cup_r * 1.48)), fill=c_acc2 + (245,))
        d.rounded_rectangle(
            (cx_s - int(cup_r * 0.65), cy_c + int(cup_r * 1.42), cx_s + int(cup_r * 0.65), cy_c + int(cup_r * 1.72)),
            radius=8, fill=c_acc2 + (245,),
        )
        # 两侧装饰星点
        for sx_f, sy_f in [(0.22, 0.34), (0.78, 0.34), (0.28, 0.62), (0.72, 0.62)]:
            px, py = x0 + int(w * sx_f), y0 + int(h * sy_f)
            d.ellipse((px - 8, py - 8, px + 8, py + 8), fill=(255, 246, 214, 210))

    # 统一外框收边
    d.rectangle((x0, y0, x1, y1), outline=(255, 255, 255, 210), width=4)


def history():
    sheet, d = paper("发展历程")
    # 沿用八个菱形节点和长短行。年份、专业和课程按学院公开资料节录重述。
    entries = [
        (1996, "基础课教学研究部与计算机中心\n合并，组建理学院。"),
        (2003, "信息学院成立。"),
        (2004, "软件学院成立，成为广东省首批\n示范性软件学院之一。"),
        (2014, "理学院数学系与信息学院合并组建\n数学与信息学院，与软件学院合署办公。"),
        (2019, "数学与应用数学入选国家级一流\n本科专业建设点。"),
        (2020, "《线性代数》入选首批国家级一流\n本科课程。"),
        (2022, "农业农村部华南热带智慧农业技术\n重点实验室获批建设。软件工程入选\n国家级一流本科专业建设点。"),
        (2023, "计算机科学进入 ESI 全球前 1%。\n《物联网智慧养殖管控系统虚拟仿真实验》\n《操作系统》入选国家级一流本科课程。"),
    ]
    y = 351
    for year, body in entries:
        x = 105
        d.polygon([(x, y - 22), (x + 19, y), (x, y + 22), (x - 19, y)], "#096ca0")
        d.text((161, y), f"{year}年", fill="#135879", font=font(62, 720), anchor="lm")
        for j, line in enumerate(body.splitlines()):
            start = 407 if j == 0 else 161
            face = font(57, 525)
            assert start + d.textlength(line, font=face) < W - 87
            d.text((start, y), line, fill="#4f3022", font=face, anchor="lm")
            y += 83
        y += 55
    return sheet


def research():
    sheet, d = paper("科研平台")
    # 还原两列三行的版式。仅列方向，不为模糊的铜牌虚构奖项、级别或落款。
    for j, line in enumerate([
        "学院设数学系、计算机科学与工程系、信息",
        "工程系，开展数学、计算机科学与技术、软件",
        "工程等领域的教学与研究。",
        "农业农村部华南热带智慧农业技术重点实验室",
        "面向华南地区，开展智慧农业技术研究。",
    ]):
        d.text((185 if j in (0, 3) else 87, 341 + j * 84), line,
               fill="#523523", font=font(58, 530), anchor="lm")
    label(d, 768, 840, "华 南 农 业 大 学", 45, "#913e2b", 660)
    for i, title in enumerate(("数学与应用数学", "计算机科学与技术", "软件工程",
                               "信息与计算科学", "数据科学与大数据技术", "智慧农业")):
        x, y = 106 + i % 2 * 672, 915 + i // 2 * 445
        tint = [(146, 187, 201), (242, 208, 108), (218, 204, 129),
                (235, 191, 111), (232, 174, 96), (251, 202, 112)][i]
        d.rectangle((x, y, x + 644, y + 413), "#b48245")
        for k in range(405):
            mult = 0.93 + 0.15 * float(np.sin(k * 0.014 + i * 0.64))  # 模拟金属牌面柔和横向光泽起伏
            d.line((x + 4, y + k + 4, x + 640, y + k + 4), tuple(min(255, int(v * mult)) for v in tint))
        d.rectangle((x + 19, y + 19, x + 625, y + 394), outline="#89643c", width=2)
        label(d, x + 322, y + 180, title, 51, "#732a1d", 710)
        label(d, x + 322, y + 315, "华南农业大学", 29, "#543c2b", 560)
    return sheet


def party_wall():
    """党建主题横版大灯箱（2200×1670）：红橙金放射渐变、金色山峦流线与礼堂剪影。"""
    w, h = W_PARTY, H_PARTY
    yy, xx = np.mgrid[:h, :w].astype(np.float32)  # 构造横版大灯箱二维像素网格
    xn = xx / float(w)  # 归一化水平坐标
    yn = yy / float(h)  # 归一化垂直坐标
    # 中心偏中下暖金高亮放射渐变，向左上与四周过渡为党旗深红橙
    dx = (xn - 0.56) * 1.12
    dy = (yn - 0.62) * 1.25
    rad = np.sqrt(dx * dx + dy * dy)  # 计算距发光中心的径向距离
    glow = np.clip(1.0 - rad * 1.05, 0.0, 1.0) ** 1.35  # 计算暖金高光衰减权重
    c_deep = np.float32([192, 26, 16])  # 边缘庄重深红基色
    c_mid = np.float32([232, 86, 18])  # 中景橙红过渡基色
    c_gold = np.float32([252, 208, 62])  # 中心暖金发光基色
    t1 = np.clip(glow * 1.65, 0.0, 1.0)[:, :, None]  # 第一段深红到橙红插值系数
    t2 = np.clip((glow - 0.38) * 1.85, 0.0, 1.0)[:, :, None]  # 第二段橙红到暖金插值系数
    rgb = c_deep + (c_mid - c_deep) * t1 + (c_gold - c_mid) * t2  # 合成三阶红橙金渐变底图
    # 顶部细微放射光线纹
    ang = np.arctan2(yn - 0.55, xn - 0.52)  # 计算相对中心角度以生成柔和光束
    rays = 0.5 + 0.5 * np.sin(ang * 26.0)  # 生成周期性柔和放射光晕
    rgb += rays[:, :, None] * (1.0 - yn)[:, :, None] * np.float32([18, 12, 4])  # 在上半画面叠加微弱金光束
    img = Image.fromarray(np.clip(rgb, 0, 255).astype("uint8"))  # 转为 PIL 图像对象
    d = ImageDraw.Draw(img, "RGBA")

    # 右上精致金色斜弧流线装饰
    for i in range(14):
        d.arc((w * 0.34 + i * 26, -h * 0.55 + i * 16, w * 1.28 + i * 26, h * 0.58 + i * 16),
              102, 205, (255, 224, 128, 78), 3)

    # 远中近三层暖金叠峦剪影
    x_s = np.linspace(0, w, 120)  # 沿灯箱宽度均匀采样山峦轮廓横坐标
    m1 = [(float(x), float(h * (0.62 - 0.10 * np.sin(x / w * 6.2 + 0.4) - 0.06 * np.cos(x / w * 11.0)))) for x in x_s]
    d.polygon([(0, h)] + m1 + [(w, h)], fill=(238, 134, 24, 150))
    m2 = [(float(x), float(h * (0.74 - 0.07 * np.sin(x / w * 5.0 - 0.7) - 0.03 * np.cos(x / w * 14.0)))) for x in x_s]
    d.polygon([(0, h)] + m2 + [(w, h)], fill=(214, 72, 18, 190))

    # 右中下方庄重矢量礼堂建筑剪影（多层飞檐屋顶 + 廊柱列阵）
    cx_b = int(w * 0.67)
    base_y = int(h * 0.80)
    # 主殿中庭
    d.rectangle((cx_b - 300, base_y - 230, cx_b + 300, base_y), fill=(232, 92, 20, 245), outline=(255, 212, 92, 235), width=4)
    # 中殿重檐大屋顶
    d.polygon([
        (cx_b - 360, base_y - 225), (cx_b - 220, base_y - 315),
        (cx_b + 220, base_y - 315), (cx_b + 360, base_y - 225),
    ], fill=(248, 168, 38, 250), outline=(255, 232, 136, 255), width=4)
    d.rectangle((cx_b - 225, base_y - 332, cx_b + 225, base_y - 310), fill=(255, 216, 98, 255))
    # 左右配殿
    for side in (-1, 1):
        px0 = cx_b + (side * 300 if side > 0 else -520)
        px1 = px0 + 220
        d.rectangle((px0, base_y - 165, px1, base_y), fill=(222, 78, 18, 245), outline=(255, 204, 86, 225), width=3)
        d.polygon([
            (px0 - 24, base_y - 162), (px0 + 26, base_y - 210),
            (px1 - 26, base_y - 210), (px1 + 24, base_y - 162),
        ], fill=(246, 158, 36, 248), outline=(255, 226, 128, 240), width=3)
    # 立面明亮柱廊
    for k in range(-9, 10):
        kx = cx_b + k * 48
        top_c = base_y - 208 if abs(k) <= 5 else base_y - 146
        d.rectangle((kx - 10, top_c, kx + 10, base_y - 6), fill=(255, 214, 96, 235))
    # 礼堂基座长台
    d.rectangle((cx_b - 555, base_y - 12, cx_b + 555, base_y + 34), fill=(244, 146, 30, 250), outline=(255, 222, 118, 235), width=3)

    # 前景波浪红金流线飘带
    for i in range(12):
        pts = [
            (float(x), float(h * (0.86 + 0.05 * np.sin(x / w * 6.4 + i * 0.08)) + i * 11))
            for x in x_s
        ]
        d.line(pts, fill=(255, 212, 92, 140 - i * 8), width=3)
    m3 = [(float(x), float(h * (0.91 - 0.035 * np.sin(x / w * 5.2 + 1.1)))) for x in x_s]
    d.polygon([(0, h)] + m3 + [(w, h)], fill=(186, 32, 16, 235))

    # 主标题（双行厚重白字配暖红投影，醒目清晰）
    for dy, txt, sz in [(310, "加强党性修养", 156), (518, "始终保持共产党人政治本色", 142)]:
        _center_text(d, w * 0.5 + 6, dy + 8, txt, sz, (132, 18, 12, 195), weight=820)
        _center_text(d, w * 0.5, dy, txt, sz, (255, 250, 238, 255), weight=820, stroke_width=2, stroke_fill=(255, 234, 174, 255))
    return img


def morality():
    """中轴隔墙中段灯箱（前门洞/中段灯箱，帧 06 主角）：爱党爱国 · 立德树人。"""
    sheet, d = paper("", W, H)
    rng = random.Random(202601)

    # 顶部醒目红金双行主标题 + 装饰分割线
    _center_text(d, W * 0.5, 240, "爱 党 爱 国", 136, "#a61c1c", weight=820, stroke_width=1, stroke_fill="#a61c1c")
    _center_text(d, W * 0.5, 420, "立 德 树 人", 136, "#a61c1c", weight=820, stroke_width=1, stroke_fill="#a61c1c")
    d.line((250, 526, W - 250, 526), fill=(196, 144, 58, 220), width=5)
    d.polygon([(W // 2, 512), (W // 2 + 18, 526), (W // 2, 540), (W // 2 - 18, 526)], fill="#b52020")

    # 核心理念红金横幅卡
    d.rounded_rectangle((280, 576, W - 280, 676), radius=48, fill=(176, 30, 32, 238), outline=(228, 182, 92, 255), width=4)
    _center_text(d, W * 0.5, 626, "根 本 任 务  ·  三 全 育 人", 52, "#fff8e8", weight=740)

    # 四个层次分明的育人主题卡片（2×2 精致矩阵）
    cards = [
        ("思想引领", ("坚持价值塑造与", "专业教育同向同行"), (176, 34, 38), "★"),
        ("学科筑基", ("夯实数理基础与", "前沿创新能力"), (18, 104, 168), "◆"),
        ("实践育人", ("依托科研平台与", "社会实践服务基层"), (28, 132, 128), "●"),
        ("科创报国", ("以赛促学、竞教合一", "培养时代新人"), (196, 128, 34), "▲"),
    ]
    cw, ch = 630, 540
    for idx, (ctitle, (sub1, sub2), badge_rgb, glyph) in enumerate(cards):
        col = idx % 2
        row = idx // 2
        x0 = 112 + col * 682
        y0 = 752 + row * 598
        _draw_card_frame(d, x0, y0, x0 + cw, y0 + ch, radius=28)
        # 顶彩色装饰条
        d.rounded_rectangle((x0 + 28, y0 + 28, x0 + cw - 28, y0 + 132), radius=18, fill=badge_rgb + (235,))
        # 左侧圆形徽标
        d.ellipse((x0 + 54, y0 + 46, x0 + 122, y0 + 114), fill=(255, 248, 232, 240))
        _center_text(d, x0 + 88, y0 + 80, glyph, 40, badge_rgb, weight=760)
        _center_text(d, x0 + 365, y0 + 80, ctitle, 58, "#fffaf0", weight=760)
        # 简明公共导向副题 + 清晰的匿名化细排版条
        _center_text(d, x0 + cw * 0.5, y0 + 206, sub1, 38, "#3e2c24", weight=620)
        _center_text(d, x0 + cw * 0.5, y0 + 260, sub2, 38, "#3e2c24", weight=620)
        d.line((x0 + 54, y0 + 306, x0 + cw - 54, y0 + 306), fill=(208, 198, 182, 220), width=2)
        _anon_bars(d, rng, x0 + 54, y0 + 338, cw - 108, 4, 42, 16, (108, 118, 132, 185))

    # 底部庄重红金飘带与远山轮廓收口
    x_s = np.linspace(96, W - 96, 80)  # 底部装饰波浪横坐标采样
    wave_pts = [(float(x), float(2100 - 38 * np.sin((x - 96) / (W - 192) * math.pi * 2.2))) for x in x_s]
    d.polygon([(96, 2260)] + wave_pts + [(W - 96, 2260)], fill=(182, 34, 34, 42))
    d.line(wave_pts, fill=(198, 146, 54, 215), width=6)
    _center_text(d, W * 0.5, 2188, "为党育人  ·  为国育才", 56, "#9c2220", weight=760)
    return sheet


def overview():
    """后门洞/学院简介灯箱（1536×2072，匹配 0.86×1.16）：学院简介 + 匿名概览卡 + 矢量校园插画。"""
    w, h = W_OVER, H_OVER
    sheet, d = paper("学院简介", w, h, title_y=162, title_size=108)
    rng = random.Random(202602)

    # 上部概览白卡：简短公开架构描述 + 规整匿名信息条
    _draw_card_frame(d, 96, 286, w - 96, 760, radius=26)
    d.rounded_rectangle((132, 320, 412, 384), radius=16, fill=(16, 108, 168, 232))
    _center_text(d, 272, 352, "学院概况", 40, "#ffffff", weight=720)
    intro_lines = [
        "立足华南，面向信息科技与智慧农业前沿，",
        "构建数学、计算机科学与软件工程协同育人格局。",
    ]
    for j, txt in enumerate(intro_lines):
        d.text((136, 426 + j * 66), txt, fill="#3f2b22", font=_font(44, 560), anchor="lm")
    _anon_bars(d, rng, 136, 548, w - 272, 4, 44, 16, (94, 114, 132, 185), indent_first=True)

    # 中部三联指标结构卡（无编造数字，使用图标与结构标签）
    pillars = [
        ("学科体系", "多学科交叉融合", (14, 116, 178)),
        ("科研平台", "产学研协同创新", (202, 138, 38)),
        ("人才培养", "以赛促学竞教合一", (166, 36, 42)),
    ]
    for i, (pt, ps, col) in enumerate(pillars):
        x0 = 96 + i * 462
        _draw_card_frame(d, x0, 804, x0 + 422, 1110, radius=22)
        d.rounded_rectangle((x0 + 24, 828, x0 + 398, 904), radius=14, fill=col + (232,))
        _center_text(d, x0 + 211, 866, pt, 44, "#fffdf6", weight=740)
        _center_text(d, x0 + 211, 954, ps, 34, "#4b362b", weight=580)
        _anon_bars(d, rng, x0 + 36, 1002, 350, 2, 38, 14, (112, 126, 142, 175), centered=True)

    # 下半幅精致矢量校园红砖教学楼插画
    _draw_card_frame(d, 96, 1162, w - 96, h - 148, radius=26)
    _draw_scene_illustration(d, 120, 1186, w - 120, h - 224, "campus", seed=11)
    _center_text(d, w * 0.5, h - 184, "教学科研环境与育人空间", 36, "#2c4c68", weight=650)
    return sheet


def faculty():
    """中央展岛/展柱 03/前灯箱（帧 07 左正中）：师资队伍高清结构化卡片。"""
    sheet, d = paper("师资队伍", W, H)
    rng = random.Random(202603)
    sections = [
        ("高层次人才梯队", (22, 124, 184)),
        ("教学名师与骨干", (36, 142, 166)),
        ("青年科研创新团队", (20, 108, 164)),
        ("一流课程教学团队", (188, 134, 42)),
        ("产教融合导师队伍", (28, 128, 148)),
    ]
    y = 326
    for idx, (sec_title, col) in enumerate(sections):
        _draw_card_frame(d, 104, y, W - 104, y + 344, radius=22)
        d.rounded_rectangle((128, y + 22, W - 128, y + 98), radius=14, fill=col + (225,))
        # 表头分栏装饰白线，呼应原灯箱清爽表格节奏
        for div_x in (600, 900, 1180):
            d.line((div_x, y + 32, div_x, y + 88), fill=(255, 255, 255, 110), width=3)
        d.text((160, y + 60), sec_title, fill="#ffffff", font=_font(44, 740), anchor="lm")
        # 左侧数据柱状小条 + 右侧匿名化文字排版
        for b_i in range(3):
            bw = int(140 + 110 * ((idx * 3 + b_i * 2) % 5) / 4.0)
            by = y + 136 + b_i * 58
            d.rounded_rectangle((156, by, 156 + bw, by + 24), radius=10, fill=col + (165,))
            d.rounded_rectangle((156 + bw + 14, by + 4, 430, by + 20), radius=8, fill=(214, 226, 236, 200))
        _anon_bars(d, rng, 488, y + 130, 888, 4, 46, 16, (78, 86, 98, 185))
        y += 388
    return sheet


def discipline():
    """中央展岛/展柱 01/后灯箱（帧 09 左近景）与展柱 03/后灯箱：学科建设。"""
    sheet, d = paper("学科建设", W, H)
    rng = random.Random(202604)
    modules = [
        ("学科方向布局", "基础学科与应用学科协同发展", (18, 116, 178)),
        ("一流本科专业", "数学、计算机与软件工程主干", (26, 134, 154)),
        ("核心课程体系", "理论教学与工程实践深度融合", (196, 138, 42)),
        ("实验教学平台", "开放共享的智慧计算实验环境", (20, 108, 166)),
        ("研究生培养体系", "面向前沿课题的科研训练机制", (164, 44, 46)),
        ("国际学术交流", "拓宽学术视野与高水平合作", (32, 128, 146)),
    ]
    y = 316
    for idx, (m_title, m_sub, col) in enumerate(modules):
        _draw_card_frame(d, 100, y, W - 100, y + 290, radius=22)
        d.rounded_rectangle((124, y + 20, W - 124, y + 88), radius=14, fill=col + (225,))
        d.text((156, y + 54), f"0{idx + 1}  {m_title}", fill="#fffdf8", font=_font(42, 740), anchor="lm")
        d.text((W - 156, y + 54), m_sub, fill="#eef7ff", font=_font(30, 520), anchor="rm")
        _anon_bars(d, rng, 152, y + 116, W - 304, 3, 48, 16, (76, 84, 96, 185), indent_first=True)
        y += 326
    return sheet


def competition():
    """中央展岛/展柱 02/后灯箱：学科竞赛。"""
    sheet, d = paper("学科竞赛", W, H)
    rng = random.Random(202605)
    blocks = [
        ("以赛促学 · 赛教融合", (16, 116, 178)),
        ("实践教学 · 创新实训", (24, 138, 156)),
        ("科创成果 · 梯度孵化", (196, 138, 42)),
    ]
    y = 318
    for b_title, col in blocks:
        _draw_card_frame(d, 100, y, W - 100, y + 410, radius=24)
        d.rounded_rectangle((126, y + 24, W - 126, y + 104), radius=16, fill=col + (230,))
        _center_text(d, W * 0.5, y + 64, b_title, 46, "#ffffff", weight=740)
        _anon_bars(d, rng, 152, y + 136, W - 304, 5, 48, 16, (78, 80, 90, 185), indent_first=True)
        y += 448

    # 底部矢量荣誉奖杯与光束插画带
    _draw_card_frame(d, 100, y + 10, W - 100, H - 156, radius=24)
    _draw_scene_illustration(d, 124, y + 34, W - 124, H - 180, "trophy", seed=21)
    return sheet


def _east_dual_cards(title: str, cards: list[tuple[str, str, tuple[int, int, int]]], seed: int):
    """东墙五联灯箱通用双卡片高清版式（1536×2245，匹配 0.78×1.14）。"""
    w, h = W_EAST, H_EAST
    sheet, d = paper(title, w, h, title_y=168, title_size=108)
    rng = random.Random(seed)
    y = 300
    card_h = 856
    for idx, (sub_title, ill_theme, accent) in enumerate(cards):
        _draw_card_frame(d, 104, y, w - 104, y + card_h, radius=28)
        # 顶小标牌
        d.rounded_rectangle((140, y + 30, 620, y + 102), radius=18, fill=accent + (235,))
        _center_text(d, 380, y + 66, sub_title, 42, "#fffdf8", weight=740)
        # 上半高清矢量配图框
        _draw_scene_illustration(d, 140, y + 128, w - 140, y + 548, ill_theme, seed=seed + idx * 17)
        # 下半清晰匿名化排版条
        _anon_bars(d, rng, 148, y + 584, w - 296, 5, 48, 17, (76, 82, 92, 190), indent_first=True)
        y += card_h + 62
    return sheet


def east_talent():
    """东墙灯箱 05：人才培养（四层横向图文卡片，呼应实拍结构）。"""
    w, h = W_EAST, H_EAST
    sheet, d = paper("人才培养", w, h, title_y=168, title_size=108)
    rng = random.Random(202611)
    rows = [
        ("协同育人 · 课程建设", "smart", (16, 114, 176)),
        ("产教融合 · 校企合作", "innovation", (28, 138, 154)),
        ("创新实训 · 工程实践", "science", (196, 136, 40)),
        ("学风引领 · 全面发展", "campus", (166, 38, 42)),
    ]
    y = 296
    rh = 412
    for idx, (rtitle, theme, col) in enumerate(rows):
        _draw_card_frame(d, 96, y, w - 96, y + rh, radius=24)
        # 左配图，右标题与匿名信息条
        _draw_scene_illustration(d, 124, y + 28, 686, y + rh - 28, theme, seed=31 + idx * 7)
        d.rounded_rectangle((724, y + 34, w - 128, y + 104), radius=14, fill=col + (230,))
        _center_text(d, (724 + w - 128) * 0.5, y + 69, rtitle, 40, "#ffffff", weight=740)
        _anon_bars(d, rng, 728, y + 136, w - 864, 5, 46, 16, (78, 84, 96, 185), indent_first=True)
        y += rh + 42
    return sheet


def east_science():
    """东墙灯箱 04：科学研究。"""
    return _east_dual_cards(
        "科学研究",
        [
            ("前沿科研探索", "science", (18, 108, 172)),
            ("学科交叉与成果转化", "smart", (26, 138, 152)),
        ],
        seed=202612,
    )


def east_innovation():
    """东墙灯箱 03 & 展柱 04 后灯箱：创新创业。"""
    return _east_dual_cards(
        "创新创业",
        [
            ("双创团队孵化", "innovation", (20, 116, 178)),
            ("高水平竞赛实践", "trophy", (196, 132, 38)),
        ],
        seed=202613,
    )


def east_practice():
    """东墙灯箱 02（帧 04 左侧可见）：实践育人。"""
    return _east_dual_cards(
        "实践育人",
        [
            ("社会实践赋能基层", "practice", (26, 136, 124)),
            ("专业服务与社区共建", "campus", (174, 48, 46)),
        ],
        seed=202614,
    )


def east_volunteer():
    """东墙灯箱 01（帧 07 右侧大特写）：成长风采 / 志愿服务。"""
    return _east_dual_cards(
        "志愿服务",
        [
            ("青春志愿 · 温暖同行", "volunteer", (182, 42, 44)),
            ("成长风采 · 担当奉献", "practice", (20, 118, 176)),
        ],
        seed=202615,
    )


def north_mentor():
    """北墙灯箱 01（1200×2318）：大先生立德树人主题海报。"""
    w, h = W_NORTH, H_NORTH
    sheet, d = paper("", w, h)
    # 典雅双层红金内框
    d.rounded_rectangle((76, 104, w - 76, h - 104), radius=32, fill=(255, 252, 245, 210),
                        outline=(192, 146, 66, 230), width=5)
    d.rounded_rectangle((98, 126, w - 98, h - 126), radius=24, outline=(172, 34, 34, 180), width=3)
    items = [
        (360, "教 师 要 成 为", 92, "#462b26", 740),
        (580, "塑 造 学 生", 92, "#462b26", 740),
        (930, "品  格", 118, "#9c1e22", 820),
        (1170, "品  行", 118, "#9c1e22", 820),
        (1410, "品  味", 118, "#9c1e22", 820),
        (1820, "的 “大先生”", 104, "#462b26", 780),
    ]
    for cy, txt, sz, col, wt in items:
        _center_text(d, w * 0.5, cy, txt, sz, col, weight=wt, style="serif")
    for ly in (740, 1605):
        d.line((220, ly, w - 220, ly), fill=(196, 148, 68, 220), width=4)
        d.polygon([(w // 2, ly - 14), (w // 2 + 14, ly), (w // 2, ly + 14), (w // 2 - 14, ly)], fill="#a62222")
    return sheet


def north_teaching():
    """北墙灯箱 02（1200×2318）：教学成果与教研团队。"""
    w, h = W_NORTH, H_NORTH
    sheet, d = paper("教学成果", w, h, title_y=170, title_size=96)
    rng = random.Random(202622)
    topics = [
        ("高校青年教师教学竞赛", (174, 34, 38)),
        ("学校青年教师教学大赛", (18, 114, 174)),
        ("高校教师教学创新大赛", (28, 136, 144)),
        ("一流课程与教学团队", (194, 134, 40)),
    ]
    y = 320
    for title, col in topics:
        _draw_card_frame(d, 80, y, w - 80, y + 412, radius=24)
        d.rounded_rectangle((108, y + 26, w - 108, y + 108), radius=16, fill=col + (232,))
        _center_text(d, w * 0.5, y + 67, title, 44, "#ffffff", weight=740)
        _anon_bars(d, rng, 132, y + 146, w - 264, 5, 46, 16, (82, 76, 72, 185), centered=True)
        y += 462
    return sheet


def north_awards():
    """北墙灯箱 03（1200×2318）：教学竞赛风采。"""
    w, h = W_NORTH, H_NORTH
    sheet, d = paper("教学竞赛", w, h, title_y=170, title_size=96)
    rng = random.Random(202623)
    y = 314
    for idx, (sub, theme, col) in enumerate([
        ("青年教师教学风采", "stage", (152, 42, 92)),
        ("课程思政示范课堂", "trophy", (186, 128, 38)),
    ]):
        _draw_card_frame(d, 80, y, w - 80, y + 890, radius=26)
        d.rounded_rectangle((110, y + 28, w - 110, y + 104), radius=16, fill=col + (232,))
        _center_text(d, w * 0.5, y + 66, sub, 44, "#ffffff", weight=740)
        _draw_scene_illustration(d, 110, y + 132, w - 110, y + 584, theme, seed=41 + idx * 9)
        _anon_bars(d, rng, 120, y + 622, w - 240, 5, 46, 16, (78, 82, 94, 185), indent_first=True)
        y += 944
    return sheet


def north_innovation():
    """北墙灯箱 04（1200×2318）：教学创新。"""
    w, h = W_NORTH, H_NORTH
    sheet, d = paper("教学创新", w, h, title_y=170, title_size=96)
    rng = random.Random(202624)
    y = 314
    for idx, (sub, theme, col) in enumerate([
        ("智慧教学创新探索", "smart", (18, 108, 174)),
        ("数字赋能课程改革", "science", (24, 138, 160)),
    ]):
        _draw_card_frame(d, 80, y, w - 80, y + 890, radius=26)
        d.rounded_rectangle((110, y + 28, w - 110, y + 104), radius=16, fill=col + (232,))
        _center_text(d, w * 0.5, y + 66, sub, 44, "#ffffff", weight=740)
        _draw_scene_illustration(d, 110, y + 132, w - 110, y + 584, theme, seed=51 + idx * 9)
        _anon_bars(d, rng, 120, y + 622, w - 240, 5, 46, 16, (78, 82, 94, 185), indent_first=True)
        y += 944
    return sheet


GENERATORS = {
    "history": history,
    "research": research,
    "party_wall": party_wall,
    "morality": morality,
    "overview": overview,
    "faculty": faculty,
    "discipline": discipline,
    "competition": competition,
    "east_talent": east_talent,
    "east_science": east_science,
    "east_innovation": east_innovation,
    "east_practice": east_practice,
    "east_volunteer": east_volunteer,
    "north_mentor": north_mentor,
    "north_teaching": north_teaching,
    "north_awards": north_awards,
    "north_innovation": north_innovation,
}


def generate_all(out_dir: str | Path) -> list[Path]:
    """生成全部高清灯箱灯片 PNG 到指定目录并返回路径列表。"""
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    written = []
    for name, fn in GENERATORS.items():
        path = out / f"{name}.png"
        fn().save(path, optimize=True)
        written.append(path)
    return written


if __name__ == "__main__":
    target = Path(sys.argv[1])
    files = generate_all(target)
    print(f"Generated {len(files)} lightbox prints in {target}")
