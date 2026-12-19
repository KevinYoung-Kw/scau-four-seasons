# SPDX-License-Identifier: GPL-3.0-only
"""启林 37 版面与院名字形。重建 Blender 只需旁边的图集与两个 JSON。
重新排版时运行 python typeset.py <r3_select目录> [字体路径]。需要 OpenCV、Pillow、NumPy、Noto Sans SC、宋体与楷体。
"""

from pathlib import Path
from functools import lru_cache
import json
import math
import random
import sys
from PIL import Image, ImageDraw
from fonts import find_font, load_pil_font

HERE = Path(__file__).resolve().parent
FONT = str(find_font("sans") or "")
rng = random.Random(37)
tiles = {}


@lru_cache(None)
def font(px, weight):
    return load_pil_font("sans", px, weight=weight, override=FONT or None)


def panel(key, w, h, bg=None):
    tile = Image.new("RGBA", (w, h), bg)
    tiles[key] = tile
    return ImageDraw.Draw(tile)


def label(d, x, y, text, size, color, weight=650):
    f = font(size, weight)
    left, top, right, bottom = d.textbbox((0, 0), text, font=f)
    d.text((x - (left + right) / 2, y - (top + bottom) / 2), text, font=f, fill=color)


def gradient(d, w, h, a, b):
    for y in range(h):
        d.line((0, y, w, y), fill=tuple(round(m + (n - m) * y / h) for m, n in zip(a, b)))


def paragraph(d, x, y, w, lines, step, ink):
    """小字号仅表现字块、标点的节奏，不把看不清的材料误录成正文。"""
    for i in range(lines):
        end = x + w * (rng.uniform(0.38, 0.85) if i == lines - 1 else 1)
        j = x + (0.95 * step if not i else 0)
        size = max(2, int(step * 0.57))
        top = y + i * step
        while j + size < end:
            if size < 5:
                d.rectangle((j, top, j + size - 1, top + size - 1), ink)
            elif rng.random() > 0.069:
                for dy in rng.sample(range(size), 3 if size < 9 else 4):
                    d.line((j + rng.randrange(2), top + dy, j + size - rng.randrange(3), top + dy), ink, 1)
                for dx in rng.sample(range(size), 2 if size < 9 else 3):
                    d.line((j + dx, top + 1, j + dx, top + size - rng.randrange(3)), ink, 1)
            else:
                d.rectangle((j, top + size - 2, j + 1, top + size - 1), ink)
            j += size + max(1, step // 6)


def signage():
    navy = "#182f50"
    d = panel("college", 1590, 225)
    for y, cn, en, x in [
        (55, "数学与信息学院", "College of Mathematics and Informatics", 1100),
        (170, "软件学院", "College of Software Engineering", 758),
    ]:
        for i, ch in enumerate(cn):
            label(d, 52 + 102 * i, y, ch, 96, navy, 850)
        label(d, x, y + 10, en, 35, navy, 800)
    d = panel("crest", 288, 288)
    d.ellipse((2, 2, 286, 286), "#eff0e4", "#989f9a", 4)
    d.ellipse((29, 29, 259, 259), "#196748", "#3a8966", 5)
    d.line(
        [(66, 187), (66, 106), (144, 62), (222, 106), (222, 187), (144, 226), (144, 138)],
        "#edf2e6",
        16,
        joint="curve",
    )
    d.line([(101, 200), (101, 128), (144, 102), (188, 127), (144, 152)], "#edf2e6", 13)
    d.line([(144, 181), (219, 142)], "#edf2e6", 12)
    for deg in range(20, 162, 5):
        x, y = 144 + 125 * math.cos(math.radians(deg)), 144 + 125 * math.sin(math.radians(deg))
        d.ellipse((x - 2, y - 2, x + 2, y + 2), "#326749")
    entries = [
        ("#236243", "华南农业大学", "数学与信息学院、软件学院", "SOUTH CHINA AGRICULTURAL UNIVERSITY"),
        (
            "#b92d23",
            "华南农业大学数学与信息学院",
            "软件学院创新创业成果展示基地",
            "Exhibition Center for Entrepreneurship and Innovation",
        ),
        (
            "#6f933d",
            "华南农业大学数学与信息学院",
            "软件学院思想政治教育实务化基地",
            "College of Mathematics and Informatics",
        ),
        (
            "#006960",
            "华南农业大学数学与信息学院",
            "软件学院计算机维护队工作室",
            "Computer Service Team Studio",
        ),
        ("#d63320", "数学与信息学院、软件学院", "社区党团活动室", ""),
        ("#007452", "数学与信息学院   软件学院", "科创·竞赛服务中心", "（三全育人）"),
        ("#a31625", "共青团华南农业大学", "数学与信息学院委员会", "软件学院委员会"),
    ]
    for k, (bg, a, b, c) in enumerate(entries):
        d = panel(f"plaque{k}", 420, 204, bg)
        tone = "#ffe294" if k == 4 else "#fff9ed"
        for y, line in [(72, a), (111, b)]:
            label(d, 210, y, line, min(31, 376 // len(line)), tone, 620)
        if c:
            label(d, 210, 152, c, (24 if k > 4 else 14), tone, 500)
        if k == 6:
            d.ellipse((195, 10, 225, 39), outline="#ffce56", width=4)
            label(d, 210, 24, "★", 17, "#ffce56")
    for name, words in [("values", "立 德 树 人"), ("team", "计算机维护队"), ("group", "党 团 活 动 室")]:
        d = panel(name, 840, 130)
        label(d, 420, 65, words, 104, "#fffaed")
    for k, title in enumerate(["妙手回春", "技艺精湛"]):
        d = panel(f"flag{k}", 314, 456)
        for j in range(4):
            label(d, 148 if k else 200, 72 + 104 * j, title[j], 79, "#f0bc56", 780)
            if not k:
                label(d, 112, 72 + 104 * j, "情暖人间"[j], 76, "#f0bc56", 780)
        for j, char in enumerate("赠  计算机维护队"):
            label(d, 282, 40 + j * 19, char, 17, "#e4aa4f")
        for x in (9, 304):
            d.line((x, 0, x, 455), "#f9b947", 4)


def exhibits():
    for k in range(2):
        d = panel(f"cert{k}", 192, 258, "#f6e8cb" if k else "#dbad54")
        d.rectangle((5, 5, 186, 252), outline="#896638", width=4)
        d.rectangle((11, 11, 180, 246), outline="#996739", width=1)
        label(d, 96, 54, "荣誉证书" if k else "奖 状", 26, "#a1221a", 820)
        paragraph(d, 27, 96, 144, 5, 14, "#554038")
        d.ellipse((105, 172, 157, 224), outline="#c31212", width=3)
        label(d, 131, 198, "★", 21, "#c31212")


def workbench():
    d = panel("notice", 160, 184, "#f2eee2")
    label(d, 80, 16, "计算机维护队", 17, "#114359")
    # 装饰点阵，无链接或联系方式
    for j in range(19):
        for i in range(19):
            if rng.random() > 0.48:
                d.rectangle((23 + 6 * i, 35 + 6 * j, 28 + 6 * i, 40 + 6 * j), "#193033")
    label(d, 80, 166, "报 修 服 务", 15, "#183539")
    d = panel("keys", 480, 177, "#33373b")
    for row in range(6):
        for j in range(15):
            x, y = 4 + j * 31, 4 + row * 28
            if row == 5 and 4 < j < 10:
                continue
            d.rounded_rectangle(
                (x, y, x + (181 if row == 5 and j == 4 else 27), y + 24), 3, "#090909", "#b6b9be", 2
            )
            d.line((x + 6, y + 8, x + 11, y + 8), "#e9e9e9", 2)
    d = panel("monitor", 512, 300, "#162331")
    d.rectangle((0, 0, 511, 23), "#34455a")
    for i, col in enumerate(["#e35039", "#fece1d", "#46d771"]):
        d.ellipse((12 + i * 14, 8, 19 + i * 14, 15), col)
    for i in range(21):
        x = 20 + (i % 4) * 16
        paragraph(
            d,
            x,
            36 + 12 * i,
            rng.randint(150, 438),
            1,
            6,
            rng.choice(["#c2daec", "#6fd4e7", "#74c791", "#ffc894"]),
        )
    d = panel("pcb", 320, 230, "#10443a")
    for _ in range(100):
        x, y = rng.randint(0, 310), rng.randint(0, 220)
        d.line((x, y, x + 20, y, x + 37, y + 17, x + 60, y + 17), "#388975", 1)
        d.rectangle((x, y, x + 8, y + 4), "#b9bb9d")
    for x in range(12, 316, 42):
        d.rectangle((x, 37, x + 25, 94), "#101719")
    d.rectangle((98, 120, 178, 199), "#bfbdb0", "#343c46", 7)
    for j in range(20):
        d.rectangle((192 + j * 6, 207, 196 + j * 6, 230), "#ebbd65")
    d = panel("clock", 300, 300)
    d.ellipse((0, 0, 299, 299), "#eeece4", "#292e31", 12)
    for i in range(60):
        a = i * math.pi / 30

        def pos(r):
            return 150 + r * math.sin(a), 150 - r * math.cos(a)

        d.line([pos(135), pos(124 if i % 5 == 0 else 130)], "#151517", 3)
        if i % 5 == 0:
            label(d, *pos(104), str(i // 5 or 12), 31, "#25242a")
    for a, r, w in [(3.88, 77, 8), (0.87, 111, 5), (4.64, 116, 2)]:
        d.line([pos(-15), pos(r)], "#17181b" if w > 2 else "#a12722", w)
    d = panel("leaf", 152, 166)
    # 常春藤仍用透明叶片。圆滑叶缘，保留三裂轮廓与浅色叶脉。
    edge = [(76, 163), (51, 129), (8, 108), (19, 78), (4, 33), (52, 48),
            (76, 1), (99, 48), (148, 33), (132, 78), (144, 108), (101, 129)]
    for _ in range(2):
        edge = [((1-t) * x + t * u, (1-t) * y + t * v)
                for (x, y), (u, v) in zip(edge, edge[1:] + edge[:1]) for t in (0.21, 0.79)]
    d.polygon(edge, "#426b37")
    for tip in ((22, 101), (20, 51), (76, 16), (131, 51), (130, 101)):
        d.line([(76, 147), (76, 122), tip], "#799249", 2)
    d = panel("tree", 900, 900)

    # 门外远景枝叶剪影，透明裁切，给玻璃和地砖提供可反射的环境。
    def branch(x, y, a, length, depth):
        x1, y1 = x + math.sin(a) * length, y - math.cos(a) * length
        d.line((x, y, x1, y1), "#494435", max(1, depth**2 // 2))
        if depth:
            for sign in [-1, 1]:
                branch(
                    x1, y1, a + sign * rng.uniform(0.25, 0.83), length * rng.uniform(0.64, 0.83), depth - 1
                )
        else:
            for _ in range(290):
                u, v = rng.gauss(x1, 26), rng.gauss(y1, 24)
                r = rng.uniform(1, 6)
                col = rng.choice(["#5e7435", "#678436", "#405f2c", "#2a481f", "#83a340", "#375a30"])
                d.ellipse((u - r, v - r, u + r, v + r * 0.6), col)

    branch(450, 900, 0, 233, 6)
    branch(455, 888, -0.08, 215, 6)
    branch(450, 880, 0.22, 212, 6)


def save():
    # 分行紧排，预留多级采样边距，坐标以像素为单位
    atlas = Image.new("RGBA", (4096, 6144))
    x = y = 6
    row = 0
    rects = {}
    for key, tile in sorted(tiles.items(), key=lambda item: -item[1].height):
        w, h = tile.size
        if x + w + 6 > atlas.width:
            x, y, row = 6, y + row + 12, 0
        assert y + h + 6 <= atlas.height
        atlas.paste(tile, (x, y))
        rects[key] = [x, y, w, h]
        x += w + 12
        row = max(row, h)
    atlas = atlas.crop((0, 0, atlas.width, y + row + 6))
    atlas.save(HERE / "prints.png", optimize=True)
    (HERE / "prints.json").write_text(
        json.dumps(rects, sort_keys=True).replace("], ", "],\n") + "\n", encoding="utf-8"
    )
    print(atlas.size, len(rects))


if __name__ == "__main__":
    import survey

    if len(sys.argv) < 2:
        raise SystemExit("typeset.py <r3_select> [NotoSansSC-VF.ttf]")
    if len(sys.argv) > 2:
        FONT = sys.argv[2]
    signage()
    exhibits()
    workbench()
    survey.bake(sys.argv[1], tiles)
    survey.stationery(panel, label, paragraph, rng)
    survey.layout(tiles, label, paragraph)
    survey.paths(tiles, HERE / "college.json")
    save()
