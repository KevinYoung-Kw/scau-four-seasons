# SPDX-License-Identifier: GPL-3.0-only
"""启林 37 荣誉展陈图集生成器。

固定随机种子生成 2048×2048 的 4×4 网格贴图：
- honors_albedo.png (sRGB)：15 个证书/牌匾槽位，每格向外延展 6px 边缘出血像素。
- honors_pbr.png (Non-Color)：R=金属度、G=蚀刻高度、B=粗糙度。

严格真实性原则：仅使用实拍核验或原 survey.py/typeset.py 已审定词条，正文以匿名行纹表现，
空白牌匾不猜奖项，不虚构任何姓名、团队、年份、赛事名称或商标。
"""

from functools import lru_cache
import math
from pathlib import Path
import random
import shutil
import subprocess
import sys

import numpy as np

ATLAS_SIZE = 2048
GRID = 4
CELL_SIZE = ATLAS_SIZE // GRID  # 512
BLEED = 6
INNER = CELL_SIZE - 2 * BLEED  # 500
SEED = 3737

SLOT_KEYS = (
    "league",
    "unit",
    "union",
    "gold_plain",
    "red_plain",
    "cert_honor",
    "cert_award",
    "cert_merit",
    "cert_comp",
    "plaque_silver_v",
    "plaque_gold_v",
    "plaque_bronze_v",
    "plaque_honor_v",
    "plaque_gold_h",
    "plaque_org_h",
)


def _cell_uv(idx: int) -> tuple[float, float, float, float]:
    """计算指定槽位在 Blender UV 空间 (u0, v0, u1, v1) 中的内框范围（满足 v0 < v1）。"""
    col = idx % GRID
    row = idx // GRID
    x0 = col * CELL_SIZE + BLEED
    x1 = col * CELL_SIZE + CELL_SIZE - BLEED
    y_top = row * CELL_SIZE + BLEED
    y_bot = row * CELL_SIZE + CELL_SIZE - BLEED
    u0 = x0 / ATLAS_SIZE
    u1 = x1 / ATLAS_SIZE
    v0 = 1.0 - y_bot / ATLAS_SIZE
    v1 = 1.0 - y_top / ATLAS_SIZE
    return (u0, v0, u1, v1)


CELLS: dict[str, tuple[float, float, float, float]] = {
    key: _cell_uv(i) for i, key in enumerate(SLOT_KEYS)
}


@lru_cache(None)
def _load_font(style: str, size: int, weight: int = 700):
    """按风格跨平台加载中文字体并设置可变字重。"""
    from fonts import load_pil_font

    return load_pil_font(style, size, weight=weight, fallback_default=True)


def _draw_centered_text(
    draw,
    cx: float,
    cy: float,
    text: str,
    style: str,
    size: int,
    fill,
    weight: int = 750,
    stroke_width: int = 0,
    stroke_fill=None,
) -> None:
    """按字形实际包围盒居中绘制中文标题，避免基线偏移。"""
    f = _load_font(style, size, weight)
    left, top, right, bottom = draw.textbbox((0, 0), text, font=f, stroke_width=stroke_width)
    tx = cx - (left + right) * 0.5
    ty = cy - (top + bottom) * 0.5
    draw.text(
        (tx, ty),
        text,
        font=f,
        fill=fill,
        stroke_width=stroke_width,
        stroke_fill=stroke_fill,
    )


def _draw_anon_lines(
    draw,
    rng: random.Random,
    x0: int,
    y0: int,
    width: int,
    lines: int,
    step: int,
    fill,
    indent_first: bool = True,
    centered: bool = False,
) -> None:
    """绘制匿名印刷行纹，仅保留字块与标点节奏，不伪造可读人名或年份。"""
    for i in range(lines):
        y = y0 + i * step
        bar_h = max(3, int(step * 0.38))
        ratio = rng.uniform(0.42, 0.78) if i == lines - 1 else rng.uniform(0.86, 1.0)
        line_w = int(width * ratio)
        if centered:
            cx0 = x0 + (width - line_w) // 2
            cur = cx0
            end = cx0 + line_w
        else:
            cur = x0 + (int(step * 1.15) if (indent_first and i == 0) else 0)
            end = x0 + line_w
        while cur + 6 < end:
            seg = min(rng.randint(8, 22), end - cur)
            draw.rounded_rectangle((cur, y, cur + seg, y + bar_h), radius=1, fill=fill)
            cur += seg + rng.randint(3, 6)
            if rng.random() < 0.14 and cur + 4 < end:
                draw.rectangle((cur, y + bar_h - 2, cur + 2, y + bar_h), fill=fill)
                cur += 5


def _draw_red_seal(
    draw_rgb,
    draw_mask,
    cx: int,
    cy: int,
    rx: int,
    ry: int | None = None,
) -> None:
    """绘制无具体单位字样的红色圆形星章，按版面长宽比预补偿使三维贴图呈正圆。"""
    if ry is None:
        ry = rx
    crimson = (182, 34, 30)
    w_outer = max(2, min(rx, ry) // 11)
    draw_rgb.ellipse((cx - rx, cy - ry, cx + rx, cy + ry), outline=crimson, width=w_outer)
    irx, iry = int(rx * 0.84), int(ry * 0.84)
    draw_rgb.ellipse((cx - irx, cy - iry, cx + irx, cy + iry), outline=crimson, width=1)
    # 中心五角星多边形顶点
    pts = []
    for k in range(10):
        ang = -math.pi * 0.5 + k * math.pi / 5.0
        scale = 0.44 if k % 2 == 0 else 0.18
        pts.append((cx + rx * scale * math.cos(ang), cy + ry * scale * math.sin(ang)))
    draw_rgb.polygon(pts, fill=crimson)
    # 外环匿名刻度点示意印章环纹
    for deg in range(-140, 145, 16):
        a = math.radians(deg - 90)
        px = cx + rx * 0.67 * math.cos(a)
        py = cy + ry * 0.67 * math.sin(a)
        draw_rgb.ellipse((px - 1.5, py - 1.5, px + 1.5, py + 1.5), fill=crimson)
    if draw_mask is not None:
        draw_mask.ellipse((cx - rx, cy - ry, cx + rx, cy + ry), outline=200, width=w_outer)
        draw_mask.polygon(pts, fill=200)


def _brushed_metal_field(
    rng_np: np.random.Generator,
    base_rgb: tuple[int, int, int],
    brush_amp: float = 9.0,
    rough_base: float = 0.30,
    vertical_streak: bool = False,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """生成拉丝金属基底的反照率、微高度与粗糙度场（尺寸 INNER×INNER）。"""
    h, w = INNER, INNER
    # 沿拉丝主方向生成低频长条随机序列，模拟机械拉丝纹
    if vertical_streak:
        fine = rng_np.normal(0.0, 1.0, size=(32, w)).astype(np.float32)  # 竖向拉丝噪声采样张量
        fine_full = np.repeat(fine, h // 32 + 1, axis=0)[:h, :]  # 沿竖向拉伸扩展为整格拉丝纹理
        coarse = rng_np.normal(0.0, 1.0, size=(8, w // 4)).astype(np.float32)  # 粗尺度拉丝带宽噪声
        coarse_full = np.repeat(np.repeat(coarse, h // 8 + 1, axis=0), 4, axis=1)[:h, :w]  # 双轴最近邻展开至目标分辨率
    else:
        fine = rng_np.normal(0.0, 1.0, size=(h, 24)).astype(np.float32)  # 横向拉丝噪声采样张量
        fine_full = np.repeat(fine, w // 24 + 1, axis=1)[:, :w]  # 沿横向拉伸扩展为整格拉丝纹理
        coarse = rng_np.normal(0.0, 1.0, size=(h // 4, 8)).astype(np.float32)  # 粗尺度拉丝带宽噪声
        coarse_full = np.repeat(np.repeat(coarse, 4, axis=0), w // 8 + 1, axis=1)[:h, :w]  # 双轴展开至目标分辨率

    # 轻微平滑过渡，避免像素块边界过硬
    micro = rng_np.normal(0.0, 0.35, size=(h, w)).astype(np.float32)  # 高频金属表面颗粒噪声
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)  # 生成二维像素坐标网格用于大尺度光泽渐变
    sheen = 0.55 * np.sin((xx / w) * math.pi) * np.sin((yy / h) * math.pi) - 0.25  # 模拟金属板中心微亮、四角略沉的柔和梯度
    streak = 0.65 * fine_full + 0.35 * coarse_full + micro

    base = np.array(base_rgb, dtype=np.float32).reshape(1, 1, 3)  # 将基础 RGB 颜色转为可广播三维张量
    delta = (streak * brush_amp + sheen * 8.0)[:, :, None]
    albedo = np.clip(base + delta, 0.0, 255.0).astype(np.uint8)  # 叠加拉丝与渐变亮度并裁剪到 uint8 区间

    height = np.clip(192.0 + streak * 8.0, 0.0, 255.0).astype(np.float32)  # 金属基底高度场（高台面约 192）
    rough = np.clip((rough_base + streak * 0.028 - sheen * 0.02) * 255.0, 28.0, 240.0).astype(np.float32)  # 金属基底粗糙度场
    return albedo, height, rough


def _paper_field(
    rng_np: np.random.Generator,
    base_rgb: tuple[int, int, int],
    rough_base: float = 0.76,
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """生成证书纸张纤维基底的反照率、微高度与粗糙度场（尺寸 INNER×INNER）。"""
    h, w = INNER, INNER
    grain_lo = rng_np.normal(0.0, 1.0, size=(h // 4, w // 4)).astype(np.float32)  # 纸浆低频纤维起伏噪声
    grain_lo_full = np.repeat(np.repeat(grain_lo, 4, axis=0), 4, axis=1)[:h, :w]  # 上采样低频纸张纤维场
    grain_hi = rng_np.normal(0.0, 1.0, size=(h, w)).astype(np.float32)  # 纸面高频细颗粒噪声
    fiber = 0.55 * grain_lo_full + 0.45 * grain_hi

    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)  # 构造像素坐标网格用于极柔和纸边微暗
    edge_dist = np.minimum(np.minimum(xx, w - 1 - xx), np.minimum(yy, h - 1 - yy))  # 计算到四边的最近像素距离
    vignette = -4.5 * np.exp(-edge_dist / 18.0)  # 边缘轻微自然泛旧衰减

    base = np.array(base_rgb, dtype=np.float32).reshape(1, 1, 3)  # 将纸张底色转为三维广播张量
    albedo = np.clip(base + (fiber * 2.6 + vignette)[:, :, None], 0.0, 255.0).astype(np.uint8)  # 合成纸张反照率并裁剪
    height = np.clip(186.0 + fiber * 6.5, 0.0, 255.0).astype(np.float32)  # 纸张纤维微凹凸高度场
    rough = np.clip((rough_base + fiber * 0.025) * 255.0, 145.0, 235.0).astype(np.float32)  # 纸张高粗糙度场
    return albedo, height, rough


def _compose_metal_plaque(
    key: str,
    rng: random.Random,
    rng_np: np.random.Generator,
) -> tuple[np.ndarray, np.ndarray]:
    """渲染拉丝金属/红漆牌匾槽位，返回 (albedo_uint8, pbr_uint8)。"""
    from PIL import Image, ImageDraw, ImageFilter

    specs = {
        "league": ((236, 188, 102), "五四红旗团委", (148, 22, 16), False, "double_red"),
        "unit": ((226, 229, 232), "先 进 单 位", (142, 22, 18), False, "simple_dark"),
        "union": ((244, 208, 120), "优秀学生会", (152, 24, 18), False, "ornate_gold"),
        "gold_plain": ((234, 188, 108), "", (128, 86, 32), False, "subtle_gold"),
        "red_plain": ((164, 46, 44), "", (244, 206, 114), False, "lacquer_red"),
        "plaque_silver_v": ((232, 236, 240), "银 奖", (162, 24, 22), True, "medal_v"),
        "plaque_gold_v": ((244, 204, 114), "金 奖", (158, 20, 16), True, "medal_v"),
        "plaque_bronze_v": ((222, 170, 112), "铜 奖", (126, 22, 16), True, "medal_v"),
        "plaque_honor_v": ((240, 220, 172), "荣誉证书", (154, 22, 18), True, "medal_honor_v"),
        "plaque_gold_h": ((234, 236, 238), "金 奖", (152, 22, 20), False, "medal_h"),
        "plaque_org_h": ((240, 196, 106), "优秀组织奖", (150, 22, 16), False, "medal_h"),
    }
    base_rgb, title, ink_rgb, is_vert, style_tag = specs[key]
    is_red_lacquer = key == "red_plain"

    if is_red_lacquer:
        # 红漆底板采用低金属度平滑烤漆基底
        albedo_arr, height_arr, rough_arr = _brushed_metal_field(
            rng_np, base_rgb, brush_amp=2.2, rough_base=0.27, vertical_streak=False
        )
        metal_arr = np.full((INNER, INNER), 16.0, dtype=np.float32)  # 红漆面几乎非金属（约 0.06）
    else:
        albedo_arr, height_arr, rough_arr = _brushed_metal_field(
            rng_np, base_rgb, brush_amp=9.5, rough_base=0.31, vertical_streak=is_vert
        )
        metal_arr = np.full((INNER, INNER), 242.0, dtype=np.float32)  # 拉丝金属面高金属度（约 0.95）

    img = Image.fromarray(albedo_arr, mode="RGB")
    draw = ImageDraw.Draw(img)
    etch_img = Image.new("L", (INNER, INNER), 0)
    d_etch = ImageDraw.Draw(etch_img)
    gold_inlay_img = Image.new("L", (INNER, INNER), 0)
    d_inlay = ImageDraw.Draw(gold_inlay_img)

    # 1. 边框装饰与蚀刻线
    if style_tag == "double_red":
        draw.rectangle((16, 16, INNER - 17, INNER - 17), outline=(146, 30, 22), width=4)
        draw.rectangle((26, 26, INNER - 27, INNER - 27), outline=(146, 30, 22), width=2)
        d_etch.rectangle((16, 16, INNER - 17, INNER - 17), outline=235, width=4)
        d_etch.rectangle((26, 26, INNER - 27, INNER - 27), outline=210, width=2)
    elif style_tag == "simple_dark":
        draw.rectangle((16, 16, INNER - 17, INNER - 17), outline=(92, 96, 102), width=2)
        d_etch.rectangle((16, 16, INNER - 17, INNER - 17), outline=180, width=2)
    elif style_tag == "ornate_gold":
        draw.rectangle((14, 14, INNER - 15, INNER - 15), outline=(156, 104, 34), width=6)
        draw.rectangle((26, 26, INNER - 27, INNER - 27), outline=(252, 232, 162), width=3)
        draw.rectangle((34, 34, INNER - 35, INNER - 35), outline=(142, 34, 22), width=2)
        d_etch.rectangle((14, 14, INNER - 15, INNER - 15), outline=220, width=6)
        d_etch.rectangle((34, 34, INNER - 35, INNER - 35), outline=210, width=2)
    elif style_tag == "subtle_gold":
        draw.rectangle((18, 18, INNER - 19, INNER - 19), outline=(168, 122, 48), width=3)
        draw.rectangle((28, 28, INNER - 29, INNER - 29), outline=(244, 212, 134), width=2)
        d_etch.rectangle((18, 18, INNER - 19, INNER - 19), outline=170, width=3)
    elif style_tag == "lacquer_red":
        draw.rectangle((16, 16, INNER - 17, INNER - 17), outline=(246, 208, 116), width=6)
        draw.rectangle((28, 28, INNER - 29, INNER - 29), outline=(232, 188, 98), width=3)
        d_inlay.rectangle((16, 16, INNER - 17, INNER - 17), outline=255, width=6)
        d_inlay.rectangle((28, 28, INNER - 29, INNER - 29), outline=255, width=3)
        for cx in (40, INNER - 41):
            for cy in (40, INNER - 41):
                draw.rectangle((cx - 7, cy - 7, cx + 7, cy + 7), outline=(248, 214, 128), width=3)
                d_inlay.rectangle((cx - 7, cy - 7, cx + 7, cy + 7), outline=255, width=3)
    elif style_tag in ("medal_v", "medal_honor_v"):
        bd = (112, 72, 26) if "silver" not in key else (58, 68, 84)
        hi = (254, 232, 162) if "silver" not in key else (248, 250, 254)
        draw.rectangle((16, 16, INNER - 17, INNER - 17), outline=bd, width=6)
        draw.rectangle((24, 24, INNER - 25, INNER - 25), outline=hi, width=2)
        draw.rectangle((30, 30, INNER - 31, INNER - 31), outline=bd, width=3)
        d_etch.rectangle((16, 16, INNER - 17, INNER - 17), outline=235, width=6)
        d_etch.rectangle((30, 30, INNER - 31, INNER - 31), outline=205, width=3)
        # 四角小回纹点缀
        for cx in (42, INNER - 43):
            for cy in (42, INNER - 43):
                draw.rectangle((cx - 6, cy - 6, cx + 6, cy + 6), outline=bd, width=3)
                d_etch.rectangle((cx - 6, cy - 6, cx + 6, cy + 6), outline=220, width=3)
    elif style_tag == "medal_h":
        bd = (72, 78, 88) if key == "plaque_gold_h" else (142, 32, 22)
        hi = (248, 250, 254) if key == "plaque_gold_h" else (254, 232, 162)
        draw.rectangle((15, 15, INNER - 16, INNER - 16), outline=bd, width=6)
        draw.rectangle((24, 24, INNER - 25, INNER - 25), outline=hi, width=2)
        draw.rectangle((30, 30, INNER - 31, INNER - 31), outline=bd, width=3)
        d_etch.rectangle((15, 15, INNER - 16, INNER - 16), outline=235, width=6)
        d_etch.rectangle((30, 30, INNER - 31, INNER - 31), outline=205, width=3)

    # 2. 主标题与匿名细行纹（空白牌匾不加文字）
    if title:
        if key == "league":
            _draw_centered_text(draw, INNER * 0.5, 198, title, "serif", 64, ink_rgb, 820, 1, ink_rgb)
            _draw_centered_text(d_etch, INNER * 0.5, 198, title, "serif", 64, 245, 820, 1, 245)
            _draw_anon_lines(draw, rng, 118, 306, 264, 2, 26, (78, 44, 26), False, True)
            _draw_anon_lines(d_etch, rng, 118, 306, 264, 2, 26, 210, False, True)
        elif key == "unit":
            _draw_anon_lines(draw, rng, 96, 98, 308, 2, 22, (74, 72, 68), False, True)
            _draw_anon_lines(d_etch, rng, 96, 98, 308, 2, 22, 190, False, True)
            _draw_centered_text(draw, INNER * 0.5, 228, title, "serif", 66, ink_rgb, 820, 1, ink_rgb)
            _draw_centered_text(d_etch, INNER * 0.5, 228, title, "serif", 66, 245, 820, 1, 245)
            _draw_anon_lines(draw, rng, 148, 356, 204, 2, 22, (74, 72, 68), False, True)
            _draw_anon_lines(d_etch, rng, 148, 356, 204, 2, 22, 190, False, True)
        elif key == "union":
            _draw_centered_text(draw, INNER * 0.5, 212, title, "serif", 68, ink_rgb, 820, 1, ink_rgb)
            _draw_centered_text(d_etch, INNER * 0.5, 212, title, "serif", 68, 245, 820, 1, 245)
            _draw_anon_lines(draw, rng, 130, 326, 240, 2, 24, (92, 54, 24), False, True)
            _draw_anon_lines(d_etch, rng, 130, 326, 240, 2, 24, 205, False, True)
        elif style_tag in ("medal_v", "medal_honor_v"):
            # 顶部两行匿名赛事引导纹 + 中上部醒目等级标题 + 中下部色块徽标与落款行纹
            sub_ink = (48, 52, 60) if "silver" in key else (76, 40, 20)
            _draw_anon_lines(draw, rng, 72, 68, 356, 2, 22, sub_ink, False, True)
            _draw_anon_lines(d_etch, rng, 72, 68, 356, 2, 22, 200, False, True)
            fsize = 68 if len(title) <= 3 else 58
            _draw_centered_text(draw, INNER * 0.5, 178, title, "serif", fsize, ink_rgb, 860, 2, ink_rgb)
            _draw_centered_text(d_etch, INNER * 0.5, 178, title, "serif", fsize, 250, 860, 2, 250)
            # 分隔金/银细线
            draw.line((84, 232, INNER - 84, 232), fill=sub_ink, width=3)
            d_etch.line((84, 232, INNER - 84, 232), fill=215, width=3)
            # 抽象小色块徽标带（呼应实拍银奖牌底部三色小块，不含真实商标）
            if style_tag == "medal_v":
                palette = [(188, 44, 40), (38, 114, 176), (218, 156, 38)]
                for idx_b, col_b in enumerate(palette):
                    bx = 166 + idx_b * 62
                    draw.rounded_rectangle((bx, 258, bx + 44, 294), radius=5, fill=col_b)
                    d_etch.rounded_rectangle((bx, 258, bx + 44, 294), radius=5, fill=200)
                _draw_anon_lines(draw, rng, 82, 326, 336, 3, 24, sub_ink, False, True)
                _draw_anon_lines(d_etch, rng, 82, 326, 336, 3, 24, 195, False, True)
            else:
                _draw_anon_lines(draw, rng, 76, 268, 348, 4, 26, sub_ink, True, False)
                _draw_anon_lines(d_etch, rng, 76, 268, 348, 4, 26, 195, True, False)
                _draw_red_seal(draw, d_etch, 368, 412, 42, 32)
        elif style_tag == "medal_h":
            sub_ink = (48, 52, 60) if key == "plaque_gold_h" else (76, 40, 20)
            _draw_anon_lines(draw, rng, 88, 92, 324, 2, 22, sub_ink, False, True)
            _draw_anon_lines(d_etch, rng, 88, 92, 324, 2, 22, 200, False, True)
            fsize = 76 if len(title) <= 3 else 60
            _draw_centered_text(draw, INNER * 0.5, 224, title, "serif", fsize, ink_rgb, 860, 2, ink_rgb)
            _draw_centered_text(d_etch, INNER * 0.5, 224, title, "serif", fsize, 250, 860, 2, 250)
            _draw_anon_lines(draw, rng, 118, 326, 264, 2, 24, sub_ink, False, True)
            _draw_anon_lines(d_etch, rng, 118, 326, 264, 2, 24, 205, False, True)

    # 3. 根据蚀刻蒙版与嵌金蒙版合成 PBR（R=金属度, G=蚀刻高度, B=粗糙度）
    etch_soft = etch_img.filter(ImageFilter.GaussianBlur(radius=0.6))
    etch_f = np.asarray(etch_soft, dtype=np.float32) / 255.0  # 将蚀刻掩码归一化为 [0, 1] 浮点权重
    inlay_f = np.asarray(gold_inlay_img, dtype=np.float32) / 255.0  # 将红漆嵌金线掩码归一化为 [0, 1]

    # 蚀刻文字和边框处：金属度降为漆墨非金属、高度下凹、粗糙度略抬高
    r_ch = metal_arr * (1.0 - 0.92 * etch_f) + 242.0 * inlay_f * (1.0 - metal_arr / 255.0)
    g_ch = height_arr - 125.0 * etch_f + 22.0 * inlay_f
    b_ch = rough_arr * (1.0 - etch_f) + 146.0 * etch_f - 20.0 * inlay_f

    pbr = np.stack(
        [
            np.clip(r_ch, 0.0, 255.0),  # R: 金属度通道限幅
            np.clip(g_ch, 0.0, 255.0),  # G: 蚀刻微高度通道限幅
            np.clip(b_ch, 0.0, 255.0),  # B: 粗糙度通道限幅
        ],
        axis=2,
    ).astype(np.uint8)  # 合并为三通道 uint8 PBR 纹理张量
    return np.asarray(img, dtype=np.uint8), pbr  # 将 PIL 反照率图转为 uint8 数组返回


def _compose_paper_cert(
    key: str,
    rng: random.Random,
    rng_np: np.random.Generator,
) -> tuple[np.ndarray, np.ndarray]:
    """渲染纸质证书槽位（非金属、细腻纸纤维与红章），返回 (albedo_uint8, pbr_uint8)。"""
    from PIL import Image, ImageDraw

    paper_colors = {
        "cert_honor": (244, 239, 224),
        "cert_award": (246, 245, 238),
        "cert_merit": (248, 244, 232),
        "cert_comp": (244, 247, 250),
    }
    albedo_arr, height_arr, rough_arr = _paper_field(rng_np, paper_colors[key], rough_base=0.77)
    img = Image.fromarray(albedo_arr, mode="RGB")
    draw = ImageDraw.Draw(img)
    ink_mask = Image.new("L", (INNER, INNER), 0)
    d_ink = ImageDraw.Draw(ink_mask)

    if key == "cert_honor":
        # 传统暖白荣誉证书：双层典雅金褐边 + 楷/宋红色主标题 + 匿名正文 + 红星章
        draw.rectangle((16, 16, INNER - 17, INNER - 17), outline=(176, 134, 68), width=4)
        draw.rectangle((26, 26, INNER - 27, INNER - 27), outline=(196, 158, 92), width=2)
        for cx in (26, INNER - 27):
            for cy in (26, INNER - 27):
                draw.ellipse((cx - 8, cy - 8, cx + 8, cy + 8), outline=(176, 134, 68), width=2)
        _draw_centered_text(draw, INNER * 0.5, 96, "荣誉证书", "kai", 66, (158, 30, 26), 780, 1, (158, 30, 26))
        _draw_centered_text(d_ink, INNER * 0.5, 96, "荣誉证书", "kai", 66, 220, 780, 1, 220)
        draw.line((124, 144, INNER - 124, 144), fill=(184, 142, 76), width=2)
        _draw_anon_lines(draw, rng, 62, 182, 376, 6, 26, (68, 56, 48), True, False)
        _draw_anon_lines(d_ink, rng, 62, 182, 376, 6, 26, 180, True, False)
        _draw_anon_lines(draw, rng, 146, 386, 150, 2, 22, (82, 70, 62), False, True)
        _draw_red_seal(draw, d_ink, 382, 398, 32, 44)

    elif key == "cert_award":
        # 典雅白底获奖证书：细蓝金双框 + 庄重宋体主标题 + 匿名正文 + 印章
        draw.rectangle((16, 16, INNER - 17, INNER - 17), outline=(56, 94, 138), width=3)
        draw.rectangle((24, 24, INNER - 25, INNER - 25), outline=(178, 142, 76), width=2)
        _draw_centered_text(draw, INNER * 0.5, 98, "获奖证书", "serif", 62, (132, 28, 28), 800)
        _draw_centered_text(d_ink, INNER * 0.5, 98, "获奖证书", "serif", 62, 220, 800)
        _draw_anon_lines(draw, rng, 64, 174, 372, 6, 26, (56, 58, 64), True, False)
        _draw_anon_lines(d_ink, rng, 64, 174, 372, 6, 26, 180, True, False)
        _draw_anon_lines(draw, rng, 152, 388, 148, 2, 22, (74, 76, 82), False, True)
        _draw_red_seal(draw, d_ink, 382, 396, 30, 42)

    elif key == "cert_merit":
        # 奖状版式：呼应 frame1108 右上亚克力框内醒目白底奖状
        draw.rectangle((18, 18, INNER - 19, INNER - 19), outline=(186, 56, 44), width=3)
        draw.rectangle((26, 26, INNER - 27, INNER - 27), outline=(212, 168, 86), width=2)
        _draw_centered_text(draw, INNER * 0.5, 96, "奖 状", "serif", 68, (166, 28, 24), 820, 1, (166, 28, 24))
        _draw_centered_text(d_ink, INNER * 0.5, 96, "奖 状", "serif", 68, 220, 820, 1, 220)
        _draw_anon_lines(draw, rng, 66, 178, 368, 5, 28, (64, 54, 48), True, False)
        _draw_anon_lines(d_ink, rng, 66, 178, 368, 5, 28, 180, True, False)
        _draw_anon_lines(draw, rng, 148, 382, 150, 2, 22, (78, 68, 62), False, True)
        _draw_red_seal(draw, d_ink, 382, 396, 32, 44)

    elif key == "cert_comp":
        # 现代学术竞赛获奖证书版式：呼应 frame1108 C06 蓝灰顶栏与左侧小几何色块
        draw.rectangle((14, 14, INNER - 15, INNER - 15), outline=(66, 98, 132), width=3)
        draw.rectangle((18, 18, INNER - 19, 86), fill=(224, 234, 244))
        draw.line((18, 86, INNER - 19, 86), fill=(52, 96, 146), width=3)
        _draw_centered_text(draw, INNER * 0.5, 52, "获奖证书", "sans", 38, (28, 58, 96), 780)
        _draw_centered_text(d_ink, INNER * 0.5, 52, "获奖证书", "sans", 38, 210, 780)
        # 左侧装饰性匿名几何小徽标矩阵（无任何商标文字）
        swatches = [(46, 114, 178), (196, 62, 54), (218, 162, 46), (52, 142, 112)]
        for k_s, col_s in enumerate(swatches):
            sx = 44 + (k_s % 2) * 34
            sy = 148 + (k_s // 2) * 34
            draw.rounded_rectangle((sx, sy, sx + 26, sy + 26), radius=4, fill=col_s)
        draw.line((124, 128, 124, 344), fill=(192, 202, 214), width=2)
        _draw_anon_lines(draw, rng, 146, 132, 304, 7, 28, (54, 62, 74), False, False)
        _draw_anon_lines(d_ink, rng, 146, 132, 304, 7, 28, 180, False, False)
        draw.rectangle((146, 346, 430, 392), outline=(146, 166, 192), width=2, fill=(236, 241, 247))
        _draw_anon_lines(draw, rng, 166, 362, 240, 1, 20, (44, 68, 102), False, True)
        _draw_red_seal(draw, d_ink, 82, 408, 25, 35)

    ink_f = np.asarray(ink_mask, dtype=np.float32) / 255.0  # 将油墨蒙版归一化到 [0, 1]
    r_ch = np.zeros((INNER, INNER), dtype=np.float32)  # 纸质证书全区域金属度严格为 0
    g_ch = height_arr + 8.0 * ink_f  # 油墨字迹极微凸
    b_ch = rough_arr - 24.0 * ink_f  # 油墨处粗糙度略低于素纸

    pbr = np.stack(
        [
            np.clip(r_ch, 0.0, 255.0),  # R: 金属度=0
            np.clip(g_ch, 0.0, 255.0),  # G: 纸张纤维与微凸墨迹高度
            np.clip(b_ch, 0.0, 255.0),  # B: 纸张高粗糙度
        ],
        axis=2,
    ).astype(np.uint8)  # 拼接为三通道 uint8 PBR 图像张量
    return np.asarray(img, dtype=np.uint8), pbr  # 将 PIL 图像转换为 uint8 数组返回


def _pad_bleed(tile: np.ndarray) -> np.ndarray:
    """将 500×500 槽位边缘像素向外复制延展 6px bleed，填满 512×512 网格消除 Mipmap 渗色。"""
    return np.pad(tile, ((BLEED, BLEED), (BLEED, BLEED), (0, 0)), mode="edge")  # 沿宽高方向执行边界复制填充 6 像素


def generate(out_dir: str | Path) -> tuple[Path, Path]:
    """生成 honors_albedo.png 与 honors_pbr.png 到指定目录并返回文件路径。"""
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    albedo_path = out / "honors_albedo.png"
    pbr_path = out / "honors_pbr.png"

    try:
        from PIL import Image
    except ImportError:
        py = shutil.which("python") or shutil.which("python3") or shutil.which("py")
        if not py:
            raise RuntimeError("当前解释器缺少 Pillow 且未在 PATH 找到外部 Python")
        cmd = [py, "-3", str(Path(__file__).resolve()), str(out)] if Path(py).stem.lower() == "py" else [py, str(Path(__file__).resolve()), str(out)]
        subprocess.run(cmd, check=True)
        return albedo_path, pbr_path

    rng = random.Random(SEED)
    rng_np = np.random.default_rng(SEED)  # 创建固定种子的 NumPy 随机数生成器保证可复现

    albedo_atlas = np.full((ATLAS_SIZE, ATLAS_SIZE, 3), 24, dtype=np.uint8)  # 初始化 2048×2048 反照率总图画布
    pbr_atlas = np.zeros((ATLAS_SIZE, ATLAS_SIZE, 3), dtype=np.uint8)  # 初始化 2048×2048 PBR 总图画布
    pbr_atlas[:, :, 1] = 190
    pbr_atlas[:, :, 2] = 190

    paper_keys = {"cert_honor", "cert_award", "cert_merit", "cert_comp"}
    for idx, key in enumerate(SLOT_KEYS):
        if key in paper_keys:
            alb_tile, pbr_tile = _compose_paper_cert(key, rng, rng_np)
        else:
            alb_tile, pbr_tile = _compose_metal_plaque(key, rng, rng_np)
        alb_padded = _pad_bleed(alb_tile)
        pbr_padded = _pad_bleed(pbr_tile)
        col = idx % GRID
        row = idx // GRID
        x0, y0 = col * CELL_SIZE, row * CELL_SIZE
        albedo_atlas[y0 : y0 + CELL_SIZE, x0 : x0 + CELL_SIZE] = alb_padded
        pbr_atlas[y0 : y0 + CELL_SIZE, x0 : x0 + CELL_SIZE] = pbr_padded

    Image.fromarray(albedo_atlas, mode="RGB").save(albedo_path, optimize=True)
    Image.fromarray(pbr_atlas, mode="RGB").save(pbr_path, optimize=True)
    return albedo_path, pbr_path


if __name__ == "__main__":
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent
    alb, pbr = generate(target)
    print(f"Generated {alb} and {pbr} ({len(CELLS)} cells)")
