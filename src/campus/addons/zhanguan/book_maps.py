# SPDX-License-Identifier: GPL-3.0-only
"""启林 37 图书贴图。用项目字体与旧手册图面生成展开图，纸页和覆膜共用各自的平铺贴图。"""

from pathlib import Path
import json
import math
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageColor

from typeset import font

# 每格含封底、书脊、封面。标题只作陈设示意，不是现场书单。
CELL = 1024, 680
TITLES = [
    ("离散数学", "Discrete Mathematics", "234965", "88dcce"),
    ("算法设计与分析", "Design of Algorithms", "9c3c33", "ffbf78"),
    ("概率论基础", "Probability Theory", "e7d6af", "aa5037"),
    ("计算机网络", "Computer Networks", "10676a", "9cd4bd"),
    ("线性代数", "Linear Algebra", "f1ece0", "2b6894"),
    ("操作系统原理", "Operating Systems", "7993a7", "eaebcc"),
    ("数值分析", "Numerical Analysis", "243355", "efac51"),
    ("程序设计基础", "Programming", "e4e5dc", "b04428"),
    ("图论与应用", "Graph Theory", "254c41", "c4cc82"),
    ("数据结构", "Data Structures", "d6dedb", "317ba0"),
    ("数学建模", "Mathematical Modeling", "c78d42", "562922"),
    ("计算机图形学", "Computer Graphics", "1e536d", "74dada"),
    ("数据库系统", "Database Systems", "eee6d1", "198285"),
    ("软件工程导论", "Software Engineering", "982f34", "ecbb90"),
    ("组合数学", "Combinatorics", "e6e2d8", "496c82"),
    ("模式识别", "Pattern Recognition", "394051", "cba989"),
    ("机器学习基础", "Machine Learning", "efe7d7", "ae402c"),
    ("信号与系统", "Signals and Systems", "326584", "9dd7db"),
    ("计算方法", "Scientific Computing", "284661", "e3b868"),
    ("高等数学", "Advanced Mathematics", "ede7d8", "a74e39"),
    ("最优化方法", "Optimization", "487c78", "d7eabc"),
    ("微分方程", "Differential Equations", "efeae0", "448781"),
    ("人工智能导论", "Artificial Intelligence", "5c3443", "df9b79"),
    ("维修手册", "Service Manual", "b29162", "583725"),
]
HERE = Path(__file__).resolve().parent


def mix(a, b, t):
    return tuple(round(x*(1-t) + y*t) for x, y in zip(a, b))


def pattern(tile, i, cx, cy, radius, bg, accent):
    """曲面、弦图和相交圆构成三类印刷插图，图形跟随书号变化。"""
    cos, sin, tau = math.cos, math.sin, math.tau
    # 线稿做三倍超采样，斜看时减少锯齿。
    size = 2*radius+12
    art = Image.new("RGB", (size*3, size*3), bg)
    d = ImageDraw.Draw(art)
    x = y = size*1.5
    r = radius*3
    if i % 3 == 0:
        for k in range(52):
            t = k/51
            pts = [(x+r*a, y+r*(.93*(t-.5) + .42*sin(3*a+t*4+.28*i)
                                  + .17*sin(5*a-6*t))) for a in np.linspace(-1, 1, 95)]
            d.line(pts, mix(bg, accent, .48+t*.5), 5 if radius > 100 else 3)
    elif i % 3 == 1:
        for j in range(4):
            p = (x-r+j*r*.27, y-r+j*r*.25)
            d.ellipse((*p, p[0]+1.22*r, p[1]+1.22*r), fill=mix(bg, accent, .95-j*.18))
        for j in range(20):
            a = r*(.7+j*.015)
            d.ellipse((x-a, y-a, x+a, y+a), outline=mix(bg, accent, .9), width=3)
    else:
        for j in range(140):
            a = tau*j/140
            b = a*(2 + i % 4) + .5
            d.line((x+cos(a)*r, y+sin(a)*r, x+cos(b)*r, y+sin(b)*r), accent, 3)
            d.ellipse((x+cos(a)*r-5, y+sin(a)*r-5, x+cos(a)*r+5, y+sin(a)*r+5), accent)
    tile.paste(art.resize((size, size), Image.Resampling.LANCZOS), (cx-size//2, cy-size//2))


def jacket(i, title, en, base, highlight):
    bg, ac = [ImageColor.getrgb("#"+c) for c in (base, highlight)]
    ink = (29, 44, 58) if sum(bg) > 495 else (251, 246, 227)
    soft = mix(bg, ink, .71)
    tile = Image.new("RGB", CELL, bg)
    d = ImageDraw.Draw(tile)
    group = "数学基础" if i in (0, 2, 4, 6, 8, 10, 14, 18, 19, 20, 21) else "计算机科学"
    series = f"{group}   /   {i+1:02}"
    if i % 4 == 1:
        d.rectangle((0, 0, 1023, 198), mix(bg, ink, .09))
        d.rectangle((0, 195, 1023, 199), ac)
    elif i % 4 == 2:
        d.rectangle((0, 542, 1023, 679), mix(bg, ac, .86))
    d.text((628, 55), series, font=font(14, 540), fill=ink)
    d.line((626, 83, 958, 83), soft, 1)
    title_font = font(50 if len(title) < 6 else 45, 740)
    d.text((622, 91), title, font=title_font, fill=ink)
    d.text((627, 158), en.upper(), font=font(15, 610), fill=soft)
    pattern(tile, i, 789, 376, 152, bg, ac)
    d.text((626, 607), "MATH    /    COMPUTER SCIENCE", font=font(12, 580), fill=ink)
    # 封底保留留白和简短书目，避免臆造作者、校徽或 ISBN。
    d.text((54, 65), title, font=font(31, 650), fill=ink)
    d.text((55, 111), en, font=font(16, 540), fill=soft)
    d.line((56, 150, 400, 150), soft, 2)
    for j in range(4):
        text, name, *_ = TITLES[(i+2*j+2) % 23]
        d.text((57, 227+31*j), text, font=font(14, 520), fill=soft)
        d.text((399, 228+31*j), name, font=font(12, 470), fill=soft, anchor="ra")
    pattern(tile, i, 313, 445, 78, bg, ac)
    d.text((56, 603), series, font=font(15, 550), fill=ink)
    # 书脊的字号按约 35 mm 宽设计。馆藏签印在同一张展开图上。
    if i % 4 in (0, 3):
        d.rectangle((450, 0, 573, 61), ac)
        d.rectangle((450, 65, 573, 68), ac)
    for j, ch in enumerate(title):
        d.text((512, 110+j*42), ch, fill=ink, font=font(39, 710), anchor="mm")
    d.line((486, 394, 538, 394), soft, 2)
    d.text((512, 422), f"{i+1:02}", font=font(22, 570), fill=ink, anchor="mm")
    if i % 3 != 1:
        d.rounded_rectangle((469, 477, 555, 565), 3, (239, 236, 216), (192, 183, 160), 2)
        d.line((470, 503, 554, 503), (165, 75, 55), 3)
        d.text((512, 518), "O1" if group == "数学基础" else "TP3",
               font=font(15, 560), anchor="mm", fill="#333335")
        d.text((512, 541), f"{87+i*3}", font=font(15, 460), anchor="mm", fill="#333335")
    d.line((482, 594, 542, 594), ink, 2)
    d.text((512, 618), "数学" if group == "数学基础" else "计算", font=font(17, 660), fill=ink, anchor="mm")
    if i == 23:
        x, y, w, h = json.loads((HERE/"prints.json").read_text(encoding="utf8"))["book"]
        with Image.open(HERE/"prints.png") as old:
            tile.paste(old.crop((x, y, x+w, y+h)).resize((436, 656)), (574, 12))
    return tile


def save(path, data):
    Image.fromarray(np.clip(data, 0, 255).astype(np.uint8)).save(path)


def make_maps(out):
    out.mkdir(exist_ok=True, parents=True)
    atlas = Image.new("RGB", (4096, 4096))
    for i, entry in enumerate(TITLES):
        atlas.paste(jacket(i, *entry), (i % 4*1024, i//4*680))
    rng = np.random.default_rng(3737)
    # 同色包边少量掉墨，避免给书封烘入固定方向的光影。
    for y in range(0, 4080, 680):
        a = np.array(atlas.crop((0, y, 4096, y+680)), dtype=np.float32)
        yy, xx = np.ogrid[:680, :4096]
        xx = xx % 1024
        dist = np.minimum(np.minimum(abs(xx-14), abs(xx-1009)), np.minimum(abs(yy-12), abs(yy-667)))
        dist = np.minimum(dist, np.minimum(abs(xx-450), abs(xx-574)))
        n = rng.normal(size=dist.shape).astype(np.float32)
        a += (238-a)*(.24*np.exp(-dist/2.4)*np.clip(.68+n, 0, 1))[:, :, None]
        atlas.paste(Image.fromarray(np.rint(a).astype("uint8")), (0, y))
    atlas.save(out/"jackets.png")

    n = 1024

    def field(w=n, h=n):
        data = rng.standard_normal((h, w), dtype=np.float32)
        # 用周期插值保证书口沿周向平铺没有接缝。
        for axis, size in enumerate((h, w)):
            if size == n:
                continue
            x = np.arange(n, dtype=np.float32)*size/n
            k = x.astype(int)
            t = (x-k).reshape((-1, 1) if axis == 0 else (1, -1))
            data = np.take(data, k, axis=axis)*(1-t) + np.take(data, (k+1)%size, axis=axis)*t
        return data

    def finish(prefix, height, rough):
        # 切线空间 +Y，图像向下为负 V。G 为粗糙度，B 为非金属。
        dx = np.roll(height, 1, 1)-np.roll(height, -1, 1)
        dy = np.roll(height, -1, 0)-np.roll(height, 1, 0)
        normal = np.stack([dx, dy, np.ones_like(dx)], axis=2)
        normal /= np.linalg.norm(normal, axis=2, keepdims=True)
        save(out/(prefix+"_n.png"), 127.5+127.5*normal)
        save(out/(prefix+"_mr.png"), np.stack([np.ones_like(dx), rough, np.zeros_like(dx)], axis=2)*255)

    grain = field() + .68*field(433, 285) + .4*field(123, 127)
    finish("coat", .026*grain + .048*field(80, 96), .415 + .041*grain + .036*field(19, 21))
    # 纵向 64 mm。纸页、书帖、压切不齐的断续细纹分三个尺度。
    row = (np.arange(n)[:, None] + .49*field(5, 31) + .22*field(17, 10)) % n
    layers = rng.normal(0, 1, n)
    sheets = np.interp(row, np.arange(n+1), np.r_[layers, layers[0]])
    lines = np.zeros(n)
    k = 11
    while k < n-4:
        lines[k-2:k+3] = [.12, .48, 1, .43, -.27]
        k += rng.integers(14, 42)
    folds = np.interp(row, np.arange(n+1), np.r_[lines, 0]) * np.clip(.91+.31*field(11, 33), .22, 1.3)
    fiber = field() + .56*field(280, 896)
    flecks = np.maximum(field(336, 940)-1.48, 0)
    marks = 13*sheets + 6*field(5, 67) + 4*fiber - 46*folds + 4.1*field(8, 8) - 24*flecks
    save(out/"paper.png", [220, 209, 188] + marks[:, :, None])
    finish("paper", sheets*.137 - .37*folds + .036*fiber, .785 + .048*fiber - .028*sheets)


if __name__ == "__main__":
    make_maps(Path(sys.argv[1]))
