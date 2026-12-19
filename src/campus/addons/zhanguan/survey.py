# SPDX-License-Identifier: GPL-3.0-only
"""用标定的四角坐标烘焙展陈版面。只在重排图集时读取仓库外的指定帧。"""

from functools import lru_cache
from pathlib import Path
import cv2
import numpy as np
from PIL import Image, ImageDraw
from fonts import load_pil_font


# 坐标单位是 768 × 432 预览像素。只采样平面印刷品，不收录漫游画面、实时人物和二维码。
@lru_cache(1)
def frame(folder, number):
    path = Path(folder) / f"frame{number}.jpg"
    raw = cv2.imread(str(path))
    if raw is None or raw.shape[:2] != (2160, 3840):
        raise ValueError(f"需要 4K 参考帧 {path}")
    return raw


def bake(folder, tiles):
    def sample(key, number, quad, w=344, h=560, photos=()):
        src = np.float32(quad).reshape(4, 2) * 5
        target = np.float32([[0, 0], [w, 0], [w, h], [0, h]])
        uv = cv2.getPerspectiveTransform(src, target)
        buf = cv2.warpPerspective(frame(folder, number), uv, (w, h), flags=cv2.INTER_LINEAR)
        for x0, y0, x1, y1 in photos:
            # 照片区只保留色块和排版，不在图集保留可辨识人脸。
            a, b, c, d = round(w * x0), round(h * y0), round(w * x1), round(h * y1)
            crop = buf[b:d, a:c]
            size = (28, 17) if key.startswith("north") or key == "east0" else (13, 9)
            crop[:] = cv2.resize(
                cv2.resize(crop, size, interpolation=cv2.INTER_AREA),
                (c - a, d - b),
                interpolation=cv2.INTER_CUBIC,
            )
        tiles[key] = Image.fromarray(cv2.cvtColor(buf, cv2.COLOR_BGR2RGBA))

    sample("party", 1707, (5, 1, 497, 1, 483, 291, 56, 281), 1152, 820)
    sample("ex9", 2900, (496, 45, 608, 44, 586, 224, 483, 227))
    sample("ex10", 2900, (89, 42, 206, 43, 226, 228, 124, 228))
    sample("timeline", 1326, (493, 92, 575, 78, 556, 229, 483, 215), 486, 836)
    sample("is3", 1543, (650, 94, 758, 64, 715, 251, 629, 227), photos=[(0.04, 0.80, 0.97, 0.99)])
    # 东墙从北端至南端，北墙从西端至东端。
    sample(
        "east0",
        2028,
        (305, 67, 430, 63, 428, 270, 314, 267),
        photos=[
            (0.2, 0.15, 0.85, 0.31),
            (0.2, 0.34, 0.85, 0.52),
            (0.2, 0.54, 0.85, 0.77),
            (0.2, 0.78, 0.86, 0.99),
        ],
    )
    pair = [(0.20, 0.10, 0.82, 0.36), (0.19, 0.51, 0.83, 0.77)]
    sample("east1", 2028, (516, 59, 656, 55, 629, 274, 504, 271), photos=pair)
    for i, q in enumerate(
        [
            (150, 84, 269, 86, 277, 273, 168, 275),
            (342, 89, 455, 90, 449, 271, 345, 271),
            (494, 90, 601, 91, 586, 271, 484, 271),
        ]
    ):
        sample(f"east{i + 2}", 1848, q, photos=pair)

    for i, q in enumerate([(394, 66, 505, 63, 495, 245, 394, 242), (561, 63, 682, 59, 653, 249, 545, 246)]):
        sample(f"north{i + 2}", 2231, q, photos=[(0.03, 0.18, 0.98, 0.57), (0.05, 0.59, 0.96, 0.94)])
    sample("pledge", 3600, (412, 90, 562, 93, 553, 159, 410, 160), 428, 208)
    sample("gpu", 981, (446, 358, 567, 349, 556, 395, 452, 405), 340, 140)
    sample("gpu_white", 981, (311, 363, 394, 357, 394, 391, 312, 401), 280, 136)
    sample("power", 981, (317, 408, 383, 402, 391, 431, 319, 431), 224, 108)
    sample("padbox", 981, (531, 282, 601, 282, 632, 300, 563, 301), 320, 188)
    sample("cpu", 981, (571, 347, 629, 344, 623, 385, 562, 391), 154, 126)
    sample("book", 3600, (351, 332, 414, 326, 451, 416, 354, 425), 148, 190)


def stationery(panel, label, paragraph, rng):
    kai = load_pil_font("kai", 184)
    for name, words in [
        ("learn", "以赛促学"),
        ("teach", "竞教合一"),
        ("faculty", "名师风采"),
        ("values", "立德树人"),
    ]:
        vertical = name != "values"
        d = panel(name, 228 if vertical else 1300, 1100 if vertical else 218)
        for i, ch in enumerate(words):
            x, y = (115, 134 + i * 276) if vertical else (160 + i * 325, 105)
            d.text((x + 5, y + 6), ch, font=kai, anchor="mm", fill="#385064", stroke_width=3)
            d.text((x, y), ch, font=kai, anchor="mm", fill="#f3ede1", stroke_width=2)
    for i, title in enumerate(["三会一课制度", "党员的义务", "入党誓词", "党员的权利", "党支部工作职责"]):
        if i == 2:
            continue
        d = panel(f"vertical{i}", 70, 540, "#aa1e2a")
        for j, s in enumerate(title):
            label(d, 35, 40 + j * 48, s, 42, "#fff7e6")
        d = panel(f"rule{i}", 314, 530, "#f1eee7")
        for j in range(4):
            y = 30 + j * 107
            if i in (0, 4):
                d.rounded_rectangle((24, y, 95, y + 15), 5, "#ac1c31")
                label(d, 59, y + 8, "◆   ◆   ◆", 10, "white")
            paragraph(d, 23, y + 26, 264, 6 + j % 2, 11, "#413a35")
        for j in range(18):
            x = rng.randint(-85, 300)
            d.polygon(
                [(x, 530), (x + 110, rng.randrange(424, 497)), (x + 180, 530)],
                rng.choice(["#dccabe", "#dfd3c4", "#d8c1ac"]),
            )
    # 维修登记单和物料标签
    d = panel("form", 292, 390, "#f3f3e9")
    label(d, 146, 26, "计算机维护队  维修登记表", 18, "#27384d")
    for y in range(57, 365, 17):
        d.line((15, y, 277, y), "#516078")
    for x in [15, 41, 82, 154, 232, 277]:
        d.line((x, 57, x, 363), "#516078")
    for j, s in enumerate(["配件", "工具", "耗材", "转接线", "存储", "螺丝"]):
        d = panel(f"bin{j}", 160, 58, "#fff6e5")
        label(d, 76, 28, s, 29, "#2a4256")
        d.rectangle((2, 2, 157, 55), outline="#50637a", width=2)
    for j in range(4):
        d = panel(f"diploma{j}", 342, 234, ["#f3f4ef", "#efe8d7", "#d3923e", "#e9e8e5"][j])
        d.rectangle((6, 6, 335, 227), outline="#a98753", width=2)
        label(
            d,
            171,
            46,
            ["获 奖 证 书", "荣 誉 证 书", "优秀组织奖", "学术竞赛"][j],
            27,
            "#632421" if j != 3 else "#243b4f",
        )
        paragraph(d, 32, 87, 278, 5, 14, "#43392c")
        d.ellipse((225, 148, 282, 205), outline="#a63726", width=3)
        label(d, 254, 178, "★", 22, "#ab392b")
    # 只录入 219 帧 1108、1122 可以核实的题字，模糊处不猜年份、署名和奖名。
    for key, title, base in [
        ("league", "五四红旗团委", "#edb25e"),
        ("unit", "先 进 单 位", "#e3e1d8"),
        ("union", "优秀学生会", "#ffda80"),
        ("gold_plain", "", "#e4af65"),
        ("red_plain", "", "#943634"),
    ]:
        d = panel(key, 342, 234, base)
        if key == "union":
            d.rectangle((8, 8, 333, 225), outline="#bd8935", width=4)
            d.rectangle((15, 15, 326, 218), outline="#f9ebaa", width=3)
        if title:
            label(d, 171, 104, title, 42, "#8f2015", 760)
    d = panel("cup", 250, 81, "#d19845")
    d.rectangle((5, 5, 245, 76), outline="#854525", width=2)
    label(d, 125, 24, "华 南 农 业 大 学", 19, "#632813")
    label(d, 125, 53, "学 科 竞 赛", 21, "#622719")
    d = panel("honors", 1580, 960, "#f2ebdc")
    for j in range(7):
        for i in range(8):
            x, y = 12 + 195 * i, 12 + 135 * j
            d.rectangle((x, y, x + 182, y + 121), rng.choice(["#b2154b", "#a11255", "#c82554", "#971451"]))
            d.rectangle(
                (x + 7, y + 14, x + 61, y + 89), rng.choice(["#c9c4a0", "#4a93b1", "#8e663a", "#6f8067"])
            )
            d.ellipse((x + 20, y + 20, x + 48, y + 58), "#29222b")
            d.ellipse((x + 23, y + 28, x + 45, y + 60), "#d4a17a")
            d.pieslice(
                (x + 9, y + 55, x + 59, y + 119), 180, 360, rng.choice(["#241b27", "#e1d6c0", "#3c5874"])
            )
            d.rectangle((x + 71, y + 18, x + 105, y + 26), "#fddd8e")
            paragraph(d, x + 71, y + 39, 100, 8, 8, "#ffeacf")
    # 建筑剪影中段由现场可见的钟楼、拱顶及长窗组成
    d = panel("awards", 1360, 920)
    # 帧 960 的横细竖粗与三角收笔用宋体近似，不能从视频确认具体字库。
    motto = load_pil_font("serif", 89)
    d.text((680, 104), "营造优良学风   不负青春韶华", font=motto, anchor="mm",
           fill="#ffcf52", stroke_width=1)
    gold = "#eba967"
    for j in range(20):
        x = j * 70
        y = rng.randint(472, 675)
        d.line((x, 733, x, y, x + 35, y, x + 35, y + 25, x + 70, y + 25, x + 70, 744), gold, 2)
    for x in (330, 350, 370):
        d.arc((x, 475, x + 86, 821), 180, 360, gold, 4)
    d.line((520, 800, 492, 376, 565, 376, 535, 800), gold, 3)
    d.line((528, 376, 528, 333), gold, 3)
    d.ellipse((504, 381, 554, 431), outline=gold, width=4)
    for x in range(0, 1360, 91):
        y = rng.randint(598, 769)
        d.rectangle((x, y, x + 82, 909), "#d88e5b")
        for h in range(y + 10, 900, 20):
            for k in range(5):
                d.rectangle((x + 6 + k * 15, h, x + 17 + k * 15, h + 12), "#963c41")


def layout(tiles, label, paragraph):
    # 在原片反光和失焦处，重排可读标题、时间线与表格。小字保留行纹示意。
    sample = tiles["ex9"]
    tiles["campus"] = sample.crop((37, 337, 297, 517))

    def light_paper():
        w, h = 486, 836
        y, x = np.mgrid[0:h, 0:w]
        blue = np.array([15, 163, 222])
        base = np.array([248, 244, 215])
        a = 1 - (y + 0.31 * x) / 195
        b = 1 - ((h - y) + 0.23 * (w - x)) / 147
        mask = np.clip(np.maximum(a, b) + 0.097 * np.sin(x / 52 + y / 20), 0, 1)
        col = base + (blue - base) * mask[:, :, None]
        edges = np.exp(-np.minimum(x, w - x) / 16)
        col += (np.array([133, 226, 251]) - col) * edges[:, :, None]
        im = Image.fromarray(col.astype("uint8")).convert("RGBA")
        d = ImageDraw.Draw(im)
        for i in range(6):
            d.arc((-42, -100 + i * 7, 384, 81 + i * 9), 14, 142, "#cff5fb", 1)
        return im, d

    for k, topic in enumerate(
        ["发展历程", "学科建设", "科研平台", "学科竞赛", "师资队伍", "学科建设", "科研平台", "创新创业"]
    ):
        im, d = light_paper()
        label(d, 243, 66, topic, 38, "#77151a", 760)
        if k == 0:
            # 只增强原片内的深色笔画，压掉反光和渐变底色。保留八个条目的原行距。
            src = np.asarray(tiles.pop("timeline").convert("L"))
            ink = cv2.morphologyEx(src, cv2.MORPH_BLACKHAT, np.ones((19, 19), np.uint8))
            mask = np.clip((ink.astype(float) - 5) * 4.0, 0, 230).astype("uint8")
            box = (55, 100, 457, 778)
            im.paste("#49251a", box, Image.fromarray(mask).crop(box))
            for y in (118, 198, 245, 323, 400, 476, 553, 660):
                d.polygon([(28, y), (36, y - 8), (44, y), (36, y + 8)], fill="#106eae")
        elif k in (2, 6):
            paragraph(d, 38, 112, 410, 6, 23, "#462d20")
            if k == 2:
                label(d, 245, 260, "华南农业大学", 14, "#87241b")
            for j in range(6):
                b = 194 * (j % 2) + 50
                t = 266 + 165 * (j // 2)
                d.rectangle(
                    (b, t, b + 185, t + 152),
                    ["#aacdd7", "#f1cf70", "#edd977", "#ebbf66", "#eaba76", "#efb972"][j],
                )
                paragraph(d, b + 21, t + 44, 145, 2, 21, "#802825")
                paragraph(d, b + 51, t + 106, 83, 2, 9, "#665446")
        elif k == 3:
            for j in range(3):
                y = 126 + j * 169
                d.rectangle((32, y, 455, y + 33), "#95d1df")
                label(d, 242, y + 16, ["学科建设", "实践教学", "创新创业"][j], 19, "#135077")
                paragraph(d, 70, y + 63, 343, 4, 20, "#514433")
            im.paste(tiles["is3"].crop((15, 450, 332, 551)).resize((401, 131)), (42, 654))
        else:
            for j in range(5 if k != 1 else 6):
                y = 117 + j * (128 if k != 1 else 108)
                d.rectangle((38, y, 450, y + 27), "#95d1df" if k != 5 else "#e9ca75")
                for b in (143, 247, 355):
                    d.line((b, y, b, y + 27), "#f0f1dc", 3)
                paragraph(d, 44, y + 11, 393, 1, 9, "#385469")
                paragraph(d, 43, y + 48, 393, 3, 16, "#52403b")
        tiles["is" + str(k)] = im
    for key, title in [("ex9", "学院简介"), ("east0", "人才培养"), ("east1", "科学研究")]:
        im, d = light_paper()
        label(d, 243, 62, title, 37, "#77151a", 760)
        if key == "ex9":
            paragraph(d, 48, 112, 393, 14, 22, "#674c41")
            im.paste(tiles["campus"].resize((399, 322)), (42, 458))
        else:
            im.paste(tiles[key].crop((17, 65, 327, 538)).resize((401, 679)), (42, 110))
        tiles[key] = im
    im, d = light_paper()
    for t, z in [("爱 党 爱 国", 135), ("立 德 树 人", 215)]:
        label(d, 243, z, t, 43, "#a42621", 690)
    im.paste(tiles["ex10"].crop((43, 179, 311, 518)).resize((366, 484)), (58, 266))
    tiles["ex10"] = im
    im, d = light_paper()
    for j, txt in enumerate(["教 师 要 成 为", "塑 造 学 生", "品 格", "品 行", "品 味", "的  “ 大 先 生 ”"]):
        label(d, 243, [127, 215, 351, 435, 520, 674][j], txt, 43, "#822225" if 1 < j < 5 else "#432a26")
    tiles["north0"] = im
    im, d = light_paper()
    for j in range(4):
        label(
            d,
            243,
            141 + j * 162,
            ["广东省高校青年教师教学大赛", "学校青年教师教学竞赛", "广东省高校教师教学创新大赛", "教学团队"][
                j
            ],
            25,
            "#982228",
        )
        paragraph(d, 110, 186 + j * 162, 261, 2, 14, "#59382e")
    tiles["north1"] = im


def paths(tiles, dst):
    import json

    # 使用不依赖字体文件的轮廓挤出院名，保留字腔和英文点画。
    image = np.asarray(tiles["college"])[:, :, 3]
    # 在亚像素网格上追踪抗锯齿轮廓，避免细笔画的对角像素收缩成共顶点。
    scale = 4
    high = cv2.resize(image, None, fx=scale, fy=scale, interpolation=cv2.INTER_LINEAR)
    contours, _ = cv2.findContours((high > 126).astype("uint8"), cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
    loops = []
    for contour in contours:
        points = cv2.approxPolyDP(contour, 0.5 * scale, True).reshape(-1, 2)
        if len(points) >= 3 and abs(cv2.contourArea(points)) > 0.5 * scale**2:
            loops.append(((points + 0.5) / scale - 0.5).tolist())
    dst.write_text(json.dumps(loops, separators=(",", ":")) + "\n", encoding="utf8")
