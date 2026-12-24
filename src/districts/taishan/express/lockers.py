# SPDX-License-Identifier: GPL-3.0-only
"""泰山快递服务中心自提柜。00:20 入口旧柜，00:27–00:43 蓝白走廊和黄柜。"""
import math
from random import Random

from kit import box, rod, mesh, frame, material


# 自下向上。中部四层小件格，柜顶有一层大格。米制尺寸为画面比例估计。
_HEIGHTS = (.267, .212, .204, .131, .131, .131, .131, .215, .235, .361)
_EDGE = (.076,) + tuple(.076 + sum(_HEIGHTS[:i]) for i in range(1, 11))
_SHADOW = '#29323B'
_METAL = '#8E979E'
_DARK = '#505A60'


def _door(name, width, height, paint, hinge, opened=False):
    """局部原点在门板中心，前缘滚边宽 2 mm。锁片和铰链随门板一起转动。"""
    a, b = width * .5, height * .5
    # 4 mm 圆角，正面收口 2 mm。敞开门的反面额外建出内折冲压边。
    verts = []
    rings = [(.008, 0), (-.006, 0), (-.008, .002)]
    if opened:
        rings[:0] = [(.002, .014), (.008, .010)]
    for y, inset in rings:
        radius = max(.002, .004-inset)
        for sx, sz in ((-1,-1), (1,-1), (1,1), (-1,1)):
            u, v = a-inset-radius, b-inset-radius
            corner = [(radius, 0), (.7071*radius, .7071*radius), (0, radius)]
            if sx != sz:
                corner.reverse()
            verts.extend((sx*(u+du), y, sz*(v+dv)) for du, dv in corner)
    faces = [tuple(reversed(range(12))), tuple(range(len(verts)-12, len(verts)))]
    for k in range(0, len(verts)-12, 12):
        for i in range(12):
            p, q = k+i, k+(i+1) % 12
            faces.append((p, q, q+12, p+12))
    mesh(name+'门板', verts, faces, paint)
    lock = -hinge * (a-.014)
    box(name+'锁舌', (lock, -.009, b-.022), (.013, .002, .025), _DARK)
    box(name+'锁舌', (lock, -.0105, b-.019), (.006, .001, .011), _METAL)
    for end in (-1, 1):
        px, pz = hinge*(a-.003), end*(b-.021)
        rod(name+'铰链', (px, -.0089, pz-.013), (px, -.0089, pz+.013),
            .0021, _METAL, sides=6)
        if opened:
            rod(name+'销钉', (px, -.0089, pz-.015), (px, -.0089, pz+.015),
                .0012, _DARK, sides=10)
    if opened:
        box(name+'内锁', (lock+hinge*.011, .005, b-.029), (.018, .006, .027), _DARK)


def _terminal(name, x, width, paint):
    z0, z1 = _EDGE[4], _EDGE[9]
    z = (z0+z1)*.5
    w = min(.218, width-.038)
    # 折边面板围出 15 mm 深的操作凹槽，屏幕内收，扫码窗与键盘不突出门面。
    for side in (-1, 1):
        box(name+'终端', (x+side*((width-.005)+w)/4, -.252, z),
            ((width-.005-w)/2, .016, z1-z0-.004), paint)
        box(name+'终端', (x, -.252, z+side*((z1-z0)/2-.011)), (w, .016, .018), paint)
    box(name+'终端', (x, -.2445, z), (w, .001, z1-z0-.04), '#252932')
    box(name+'终端', (x, -.246, z+.024), (w-.019, .002, .51), '#58636C')
    glass = material('终端屏玻璃', '#B7CCD4', rough=.16, metal=.2, glow=.18)
    lens = material('读头镀膜', '#193848', rough=.095, metal=.52)
    box(name+'终端', (x, -.2476, z+.024), (w-.030, .0012, .49), glass)
    box(name+'终端', (x, -0.2485, z+.234), (w-.033, .0006, .064), '#2D7790')
    box(name+'终端', (x, -0.2485, z+.104), (w*.70, .0006, .044), '#F5F0E8')
    for i in range(3):
        for j in range(3):
            bx, bz = x+(i-1)*w*.216, z-.024-j*.048
            box(name+'按键', (bx, -.249, bz), (w*.19, .0016, .039), '#6D8093')
            box(name+'按键', (bx, -.2506, bz), (w*.173, .0016, .035), '#E9EAE8')
    box(name+'终端', (x, -0.2470, z-.297), (w*.55, .004, .053), '#10171C')
    box(name+'终端', (x, -0.2495, z-.291), (w*.31, .001, .004), '#BE5848')
    for r, ya, yb, color in ((.014, -.245, -.247, _METAL), (.011, -.247, -.249, '#0A1418'),
                              (.007, -.249, -.250, lens)):
        rod(name+'读头', (x, ya, z+.343), (x, yb, z+.343), r, color, sides=24)
    for side in (-1, 1):
        for dz in (-.342, .342):
            px = x+side*(w*.5-.012)
            rod(name+'固定螺钉', (px, -.245, z+dz), (px, -.246, z+dz), .003, _METAL, sides=8)


def bank(x, y, length, angle=0, kind='blue', number='', seed=1):
    """整排柜体，底面中心 (x, y, 0)，面向局部 -Y，宽 length、深 .52、高 2.13。

    number='7' 表示入口蓝柜中置终端，不显示柜号。入口柜保持全闭。"""
    if kind not in ('blue', 'yellow') or length < .24:
        raise ValueError('柜组应为 blue 或 yellow，长度至少 0.24 米')
    rng = Random(seed)
    yellow = kind == 'yellow'
    name = '黄柜/' if yellow else '蓝白柜/'
    cols = max(1, round(length/.35))
    pitch = (length-.020)/cols
    left = -length*.5
    body = material('取件柜深灰折边', '#616970', rough=.55, metal=.4, noise=.25)
    paints = [material('取件柜烤漆'+c[1:], c, rough=.39, metal=.18, noise=.25)
              for c in (('#F1CF32', '#F3D53F', '#EFC833') if yellow
                        else ('#4184BE', '#528FC5', '#C3C7C6', '#D1D3D1'))]
    screens = set(range(min(3, cols//2), cols, 14)) if yellow and cols > 2 else set()
    if not yellow and number == '7':
        screens.add(cols//2)
    openings = {}
    if not number and not yellow and cols >= 10:
        for i in range(0, cols-9, 16):
            openings[rng.randrange(i+2, min(i+14, cols-1))] = rng.choice((2, 4, 7))
    with frame(x, y, 0, angle):
        box(name+'踢脚', (0, .016, .038), (length-.018, .47, .076), body)
        box(name+'顶板', (0, 0, 2.112), (length, .52, .036), body)
        for sign in (-1, 1):
            box(name+'侧板', (sign*(length*.5-.005), .0, 1.085), (.01, .52, 2.018), body)
        for i in range(cols):
            cx = left+.01+(i+.5)*pitch
            hinge = -1 if (i//2) % 2 else 1
            slot = openings.get(i)
            # 仅为打开的格口留出完整 46 cm 腔深，闭合格的柜芯合批。
            spans = [(_EDGE[0], _EDGE[-1])]
            if slot is not None:
                lo, hi = _EDGE[slot], _EDGE[slot+1]
                spans = [(_EDGE[0], lo), (hi, _EDGE[-1])]
                box(name+'格口', (cx, .25, (lo+hi)*.5), (pitch, .02, hi-lo), _SHADOW)
                for offset in (-.30, -.15, 0, .15, .30):
                    box(name+'格口压筋', (cx+pitch*offset, .015, lo+.0095), (.012, .39, .003), body)
                for side in (-1, 1):
                    box(name+'格口', (cx+side*(pitch-.01)*.5, .001, (lo+hi)*.5),
                        (.01, .478, hi-lo), body)
                    box(name+'格口', (cx, 0, (lo+hi+side*(hi-lo-.008))*.5),
                        (pitch-.02, .48, .008), _METAL)
            for a, b in spans:
                box(name+'柜芯', (cx, .008, (a+b)*.5), (pitch-.0003, .504, b-a), _SHADOW)
            if i in screens:
                _terminal(name, cx, pitch, paints[0])
            for j, h in enumerate(_HEIGHTS):
                if i in screens and 4 <= j < 9:
                    continue
                z = _EDGE[j]+h*.5
                blue = (i+j) % 2 == 0 and not 3 <= j <= 6
                paint = rng.choice(paints if yellow else paints[:2] if blue else paints[2:])
                turn = hinge*math.radians(rng.uniform(67, 82)) if j == slot else 0
                arm = hinge*(pitch-.005)*.5
                with frame(cx+arm, -.26, z, turn):
                    with frame(-arm, .008, 0, 0):
                        _door(name, pitch-.005, h-.004, paint, hinge, j == slot)
            if i and i % 4 == 0:
                box(name+'分柜缝', (cx-pitch*.5, -.249, 1.085), (.004, .014, 2.018), body)
