# SPDX-License-Identifier: MIT
"""Ground floor of No. 9, using the walk into the shop and back out (clip 4)."""

from itertools import pairwise
from math import cos, hypot, pi, sin
from random import Random

from huashan_scene import tint

FLOOR = 1.345
# The self-service doorway is the survey line across both terminal screens.
# Reference the entire dispatch bay to the towers, preserving its 4.062 m
# depth to the rear wall when the recess is moved.
DOOR_IN, DOOR_OUT = 276.96, 278.27
SCREEN_FACE = 0.339
TOWER_Y = (DOOR_IN + DOOR_OUT) / 2 - SCREEN_FACE
REAR_Y = TOWER_Y - 4.062
# Align the glass room with the retained-parcel rack all the way to the street.
GLASS_X = -989.806
JAMB_X = GLASS_X + 0.217
# Inside corner where the outside parcel bay turns back to the RR shelf.
RETURN_X = -997.215
RACK_DEPTH = 0.62
MILK = "fffef6"
BLUE = "2361a4"
INK = "262737"
RED = "e73043"
METAL = "b2bac4"
WOOD = "f5d49d"
# Front elevations. Strokes run left to right, with the cap line at v=0.
GLYPHS = {
    "A": "095099 2676",
    "B": "19107092855515 5585977919",
    "C": "9170200217297998",
    "E": "90101999 1474",
    "L": "101999",
    "滞": "0012 0314 1908 3191 4042 6062 8082 35339395 48458588 6469",
    "留": "31111433 3244 51918373 6254 15198985 1585 1757 5559",
    "货": "3003 2124 50538594 9252 18158588 565639 5699",
    "架": "01514333 202204 61649391 0595 5459 4509 5599",
    "F": "191090 1575",
    "G": "91702002172979989555",
    "J": "1090 7078592907",
    "P": "19107092845515",
    "Q": "207092977929071220 6699",
    "R": "19107092845515 5599",
    "S": "9170200214458577892998",
    "T": "0090 5059",
    "2": "02709194840999",
    "3": "00905485979809",
    "4": "7079 70360696",
    "1": "235059 2979",
    "-": "1585",
    "Z": "10901999",
    "D": "19106092876919",
    "柜": "0232 1019 1306 1325 90303999 33838636",
    "校": "0232 1019 1306 1325 6051 3191 5234 7294 4499 8439",
    "华": "3003 2125 50548593 9253 0696 5559",
    "南": "0191 5053 1913838979 3445 7465 2575 2777 5559",
    "农": "13128273 50442608 464978 5599 9576",
    "业": "3039 6069 0216 9276 0999",
    "大": "0393 50533409 5399",
    "学": "1022 4052 8172 04138394 2575565849 0797",
    "快": "0215 2029 3233 438285 3595 605629 6599",
    "递": "0012 04141709172999 3042 8062 32928434 3436969888 6269 5638",
    "服": "091511414939 1343 1646 5951919373 54947959 5599",
    "务": "3013 21715406 2395 26968869 545629",
    "中": "12168682 1282 5059",
    "心": "1307 32377896 4052 8296",
    "寄": "4051 03118193 2373 524315 4375 0696 868979 17194947 1747",
    "件": "3004 2229 4235 4383 6069 3696",
    "区": "90101999 3277 7237",
    "京": "4051 0292 23257573 2373 555949 3719 7799",
    "东": "0191 40255595 535949 2709 7799",
    "点": "4044 4181 24267674 2474 1709 3739 6769 8799",
    "顺": "101708 3037 4049 5090 7062 57529297 737559 7799",
    "丰": "1181 1383 0696 5059",
    "速": "0012 041417092999 3191 33358583 3383 6068 5537 6597",
    "运": "0012 041417092999 4181 3494 544787 7688",
    "自": "5042 22297972 2272 2474 2676",
    "助": "17114147 1343 1545 0857 53938969 706529",
    "出": "10148480 5059 06099996",
    "库": "4051 2191 212609 3383 532666 6869 3777 6569 2898",
    "取": "0050 1018 4049 1242 1444 0746 51917759 5299",
    "圆": "00099990 0090 21237371 2171 27247477 555638 6678",
    "通": "0012 041417092999 319162 38339398 3595 3797 426368",
}
NORTH = 0
EAST = -pi / 2
WEST = pi / 2


class Front:
    """A fixture's local horizontal axis and outward normal."""

    def __init__(self, s, x, y, yaw=0):
        self.s, self.x, self.y, self.a = s, x, y, yaw
        self.c, self.t = cos(yaw), sin(yaw)

    def p(self, u, v, h):
        return self.x + self.c * u - self.t * v, self.y + self.t * u + self.c * v, h

    def box(self, u, v, h, w, d, k, col, a=0):
        self.s.box(self.p(u, v, h), (w, d, k), col, self.a + a)

    def block(self, u, v, z, w, d, h):
        if abs(self.t) > 0.5:
            w, d = d, w
        self.s.barriers.append((self.p(u, v, z), (w, d, h), 0))

    def panel(self, u, v, z, w, h, col):
        self.polygon(
            v,
            [
                (u + w / 2, z + h / 2),
                (u - w / 2, z + h / 2),
                (u - w / 2, z - h / 2),
                (u + w / 2, z - h / 2),
            ],
            col,
        )

    def polygon(self, v, points, col):
        self.s.mesh(
            [self.p(u, v, h) for u, h in points],
            [tuple(reversed(range(len(points))))],
            col,
        )

    def label(self, text, u, v, z, size, col):
        label(self.s, text, *self.p(u, v, z), size, col, self.a)

    def disc(self, u, v, z, r, col):
        self.polygon(
            v,
            [(u + r * cos(i * pi / 16), z + r * sin(i * pi / 16)) for i in range(32)],
            col,
        )


def label(s, text, x, y, z, size, color, yaw=0):
    f = Front(s, x, y, yaw)
    for i, ch in enumerate(text):
        mid = ((len(text) - 1) * 0.5 - i) * 1.18 * size
        r = size * (0.043 if ord(ch) > 255 else 0.062)
        for stroke in GLYPHS[ch].split():
            points = [
                (mid + size * (0.5 - int(a) / 9), z + size * (0.5 - int(b) / 9))
                for a, b in zip(stroke[::2], stroke[1::2])
            ]
            for (u, h), (v, k) in pairwise(points):
                length = hypot(v - u, k - h)
                if not length:
                    continue
                a, b = r * (v - u) / length, r * (k - h) / length
                f.polygon(
                    0,
                    [
                        (u - a + b, h - b - a),
                        (v + a + b, k + b - a),
                        (v + a - b, k + b + a),
                        (u - a - b, h - b + a),
                    ],
                    color,
                )


def carton(f, rng, u, v, z, w, d, h, stamp=True):
    c = rng.choice(
        ("bd9566", "d9ac74", "e5c18d", "e8c897", "a48565", "b7976b", "cba579")
    )
    f.box(u, v - d / 2, z + h / 2, w, d, h, c)
    tape = rng.choice(("edcea1", "d5b277", "d7b388", "b83231", "b6914d", "edc536"))
    if rng.random() < 0.65:
        strip = min(0.047, w * 0.21)
        f.panel(u, v + 0.002, z + h * 0.5, strip, h, tape)
        f.s.mesh(
            [
                f.p(u + a, v + b, z + h + 0.0015)
                for a, b in (
                    (-strip / 2, -d),
                    (strip / 2, -d),
                    (strip / 2, 0),
                    (-strip / 2, 0),
                )
            ],
            [(0, 1, 2, 3)],
            tape,
        )
    else:
        band = min(h * 0.32, 0.046)
        pts = [
            f.p(u + a, v + b, z + h * 0.72 + k)
            for k in (-band / 2, band / 2)
            for a, b in (
                (-w / 2 - 0.001, -d - 0.001),
                (w / 2 + 0.001, -d - 0.001),
                (w / 2 + 0.001, 0.002),
                (-w / 2 - 0.001, 0.002),
            )
        ]
        f.s.mesh(pts, [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], tape)
    if stamp:
        x = u + rng.uniform(-0.23, 0.23) * w
        y = z + rng.uniform(0.34, 0.68) * h
        a, b = min(w * 0.47, 0.125), min(0.079, h * 0.55)
        f.panel(x, v + 0.004, y, a, b, "fffdf3")
        f.panel(x - 0.067 * a, v + 0.005, y + 0.172 * b, a * 0.63, b * 0.146, "56504b")
        f.panel(x - 0.125 * a, v + 0.005, y - 0.167 * b, a * 0.517, b * 0.051, "8c8480")
    if w > 0.38 and h > 0.215:
        # A top shipping slip on the larger parcels visible by the door.
        f.s.mesh(
            [
                f.p(u + 0.218 * w + a, v - 0.41 * d + b, z + h + 0.002)
                for a, b in (
                    (-0.057, -0.039),
                    (0.056, -0.044),
                    (0.061, 0.032),
                    (-0.052, 0.037),
                )
            ],
            [(0, 1, 2, 3)],
            "f7efe2",
        )
        # Small handling stamps and the dark lid fold on the larger boxes.
        f.panel(u, v + 0.003, z + h - 0.008, w - 0.009, 0.005, "97704a")
        for i in range(3):
            f.panel(
                u + w / 2 - 0.029 - i * 0.022,
                v + 0.003,
                z + 0.031,
                0.016,
                0.022,
                "896844",
            )


def mailer(f, rng, u, v, z, w, d, h, col=None):
    # Full bags have a wide folded bottom, chamfered corners and a pinched
    # heat seal. The broad front panel carries the label on the same plane.
    c = col or rng.choice(
        (
            "b6bfd2",
            "f7f7f2",
            "f3eee1",
            "f1ebff",
            "eeb4c4",
            "c0bfca",
            "b8d7df",
            "dddfe3",
            "454356",
            "f7f5ed",
        )
    )
    tilt = rng.uniform(-0.09, 0.09) * w
    pts = []
    for t, a, b in ((0, 0.7, 0.63), (0.2, 1, 1), (0.76, 0.94, 1), (1, 0.73, 0.18)):
        # Restrict the lean to the neck. A flat printable area prevents the
        # waybill floating above a creased shoulder.
        for dx, dy in (
            (-0.71, -1),
            (0.78, -1),
            (1, -0.58),
            (1, 0.56),
            (0.66, 1),
            (-0.69, 1),
            (-1, 0.67),
            (-1, -0.43),
        ):
            q = t + (rng.uniform(-0.076, 0) if t == 1 else 0)
            fold = rng.uniform(0.875, 1) if t == 1 or (t > 0 and dy < 1) else 1
            pts.append(
                f.p(
                    u + tilt * t + dx * w * a * 0.5 * fold,
                    v + d * (dy * b * fold - 1) * 0.5,
                    z + h * q,
                )
            )
    faces = [tuple(reversed(range(8))), tuple(range(24, 32))]
    for j in (0, 8, 16):
        for k in range(8):
            a, b = j + k, j + (k + 1) % 8
            faces.append((a, b, b + 8, a + 8))
    f.s.mesh(pts, faces, c)
    if col in ("d5d9d9", "bab8c1") and w > 0.32 and h > 0.2:
        r = min(0.077, 0.22 * h)
        f.disc(u + tilt * 0.48, v + 0.002, z + h * 0.48, r, INK)
        f.label("SF", u + tilt * 0.48, v + 0.004, z + h * 0.48, r * 0.61, MILK)
    elif rng.random() < 0.7:
        x, y = u + tilt * 0.49, z + h * 0.47
        f.panel(x, v + 0.002, y, min(0.126, w * 0.5), min(0.089, h * 0.39), MILK)
        f.panel(
            x,
            v + 0.003,
            y + h * 0.067,
            min(0.073, w * 0.34),
            min(0.012, h * 0.06),
            "6d6971",
        )


def _files(f, rng, w, z, height, sign):
    # CC and PP, clip 4 at 55.5 and 59 s. The plastic envelopes are filed
    # upright. Small clusters share a lean, with different front setbacks.
    cols = (
        "fbf7ef",
        "e9e9e1",
        "e7e7ec",
        "fff4e6",
        "f5f7fa",
        "c6c7cd",
        "ede5e8",
        "adbac1",
        "f5eef4",
        "d9d9db",
        "c5dbd1",
        "e886aa",
        "708ea9",
    )
    count = max(1, round((w - 0.24) / 0.087))
    spacing = (w - 0.22) / count
    for i in range(count):
        u = (i - (count - 1) / 2) * spacing
        depth = rng.uniform(0.209, 0.368)
        t = sign * (0.049 + 0.015 * (i // 4 % 2) + rng.uniform(-0.006, 0.006))
        h = height * rng.uniform(0.7, 0.98)
        a = spacing * rng.uniform(0.337, 0.46)
        points = [
            f.p(u + dx * (1 - 0.23 * k) + t * k, v, z + h * k)
            for k in (0, 1)
            for dx, v in ((-a, -0.174), (a, -0.174), (a, depth), (-a, depth))
        ]
        f.s.mesh(
            points,
            [
                (3, 2, 1, 0),
                (4, 5, 6, 7),
                (0, 1, 5, 4),
                (1, 2, 6, 5),
                (2, 3, 7, 6),
                (3, 0, 4, 7),
            ],
            rng.choice(cols),
        )
        # White paper sleeves and the coloured binding at the leading edge
        # follow the same slant as the parcel.
        y = depth + 0.002
        lo, hi = (0.26, 0.88) if rng.random() < 0.47 else (0.6, 0.89)
        f.polygon(
            y,
            [
                (u + k * t + q * a, z + k * h)
                for k, q in ((hi, 0.66), (hi, -0.66), (lo, -0.66), (lo, 0.66))
            ],
            rng.choice(("fdfdf7", "fffaf1", "f8f5f6", "e0e5ed")),
        )
        # The folded edge of the plastic envelope runs across the top.
        f.polygon(
            y,
            [
                (u + k * t + q * a, z + k * h)
                for k, q in ((0.99, 0.76), (0.96, -0.76), (0.913, -0.76), (0.938, 0.76))
            ],
            rng.choice(("b4afab", "d3d9e1", "81a2a1", "fcfaf9")),
        )


def rack(s, rng, x, y, w, yaw=0, kind="mixed"):
    f = Front(s, x, y, yaw)
    f.block(0, 0, 2.36, w, RACK_DEPTH, 2.03)
    for side in (-1, 1):
        for v in (-0.285, 0.285):
            u = side * (w / 2 - 0.021)
            f.box(u, v, 2.364, 0.042, 0.051, 2.038, BLUE)
            if v > 0:
                for j in range(14):
                    f.panel(u, v + 0.027, 1.46 + j * 0.135, 0.011, 0.028, "14355d")
        u = side * (w / 2 - 0.019)
        for k in (0, 1):
            s.beam(
                f.p(u, -0.28, 1.43 + k * 0.88),
                f.p(u, 0.28, 2.31 + k * 0.88),
                0.027,
                0.023,
                "5585a7",
            )
    # R/Z has no low board. The two large sacks sit directly on the tile.
    if kind in ("rz", "large"):
        levels = (1.919, 2.398, 2.877, 3.335)
        if kind == "large" and yaw != EAST:
            levels = (1.44,) + levels
    elif kind in ("soft", "hold", "boxes"):
        levels = (1.43, 1.846, 2.262, 2.678, 3.094)
    else:
        levels = (1.434, 1.821, 2.208, 2.595, 2.982, 3.369)

    if kind == "jd":
        f.box(0, -0.303, 2.388, w - 0.055, 0.012, 1.947, "242d43")
    if kind == "large" and yaw == EAST:
        _grille(f, w)

    bag_ratio = {"large": 0.4, "soft": 0.79, "boxes": 0.065, "jd": 0.32}.get(kind, 0.31)
    for j, z in enumerate(levels):
        deck = "393941" if kind in ("rz", "large", "sf", "jd") else "194c83"
        f.box(0, 0, z, w - 0.041, 0.584, 0.044, deck)
        if kind in ("rz", "large"):
            f.panel(0, 0.294, z, w - 0.063, 0.043, "29262b")
            f.panel(w * 0.19, 0.296, z, w * 0.134, 0.041, "e53167")
            for k in (0.37, -0.37):
                f.panel(w * k, 0.296, z, 0.139, 0.031, "e3dcca")
        elif kind in ("jd", "sf"):
            f.panel(
                0, 0.294, z, w - 0.061, 0.054, "e22043" if kind == "jd" else "b82434"
            )
            for k in (-0.33, 0, 0.33):
                f.panel(k * w, 0.296, z, 0.095, 0.024, MILK)
        else:
            f.panel(0, 0.294, z + 0.013, w - 0.07, 0.008, "5588ac")
            if kind == "boxes":
                f.panel(0.12 * w, 0.296, z, 0.34, 0.043, "c82d41")

        if kind == "rz":
            continue  # Chosen by hand below, from both directions in clip 4.
        top = j == len(levels) - 1
        if top and kind not in ("soft", "hold", "boxes"):
            break
        space = (3.469 if top else levels[j + 1] - 0.024) - z - 0.026
        # Recess the concealed underside into the 44 mm board by 4 mm.
        # Even when the camera clips a shelf the two materials never share
        # a plane. Stacked parcels need the same allowance on the lower lid.
        seat = z + 0.018
        if kind == "soft" and j in (1, 2, 3):
            _files(f, rng, w, seat, space, (-1 if j == 2 else 1))
            continue
        # At 00:53 the hold shelves nearest the camera have large gaps.
        # The L shelf at 01:01 only has scattered packages on its left.
        if kind == "large" and yaw == EAST:
            if j == 0:
                continue
            left, end = -w * 0.41, -0.004 if j < 2 else w * 0.263
        elif kind == "hold":
            left = -w * 0.44 + rng.uniform(0.04, 0.23) * w
            end = left + w * rng.uniform(0.27, 0.58)
        else:
            left, end = -w / 2 + 0.055, w / 2 - 0.055
        while (room := end - left) > 0.135:
            bag = rng.random() < bag_ratio
            if kind == "large":
                span = rng.uniform(0.382, 0.584)
            elif kind == "boxes":
                span = rng.uniform(0.149, 0.33)
            else:
                span = rng.uniform(0.195, 0.398)
            width = min(room, span)
            u = left + width / 2
            left += width + rng.uniform(0.011, 0.046)
            if kind == "jd" and rng.random() < 0.15:
                continue
            v = rng.uniform(0.178, 0.313)
            height = space * rng.uniform(0.51, 0.98)
            bottom = seat
            if bag:
                colour = None
                if kind == "jd":
                    colour = rng.choice(
                        ("f4f2e9", "eef1f7", "66a89b", "5d7183", "ddb4c2")
                    )
                mailer(f, rng, u, v, bottom, width, 0.411, height, colour)
                continue
            if rng.random() < 0.265 and height > 0.213:
                # Stacked cartons are narrower above, with uneven reveals.
                h = height * rng.uniform(0.43, 0.64)
                carton(f, rng, u, v, bottom, width, 0.423, h)
                bottom += h - 0.004
                v -= rng.uniform(0.011, 0.056)
                width *= rng.uniform(0.7, 0.93)
                height -= h
            carton(
                f,
                rng,
                u,
                v,
                bottom,
                width,
                rng.uniform(0.22, 0.354),
                height,
                rng.random() < 0.76,
            )
    return f


def _grille(f, w):
    f.box(0, -0.322, 2.368, w - 0.031, 0.022, 2.04, "34323a")
    count = round(w / 0.092)
    for i in range(count):
        f.panel(
            (i - (count - 1) / 2) * w / count, -0.307, 2.368, 0.011, 2.037, "aba8a0"
        )


def sf(f, u, v, h, r):
    f.disc(u, v, h, r, MILK)
    f.disc(u, v + 0.002, h, r * 0.81, "434450")
    f.label("SF", u, v + 0.005, h, 0.557 * r, MILK)
    f.disc(u - 0.6 * r, v + 0.006, h + 0.19 * r, 0.098 * r, RED)


def notices(f, u, v, z, w, h, base=RED):
    f.panel(u, v, z, w, h, base)
    f.panel(u, v + 0.002, z + 0.23 * h, 0.76 * w, 0.18 * h, MILK)
    for i in range(5):
        f.panel(
            u,
            v + 0.004,
            z + h * (0.03 - i * 0.088),
            (0.59 + 0.13 * (i % 2)) * w,
            0.031 * h,
            MILK if i else "ffdb57",
        )


def endcaps(s, x, y, a, b, facing=WEST):
    f = Front(s, x, y, facing)
    # The CC / BB signs show the original print. The next aisles have
    # replacement aisle letters taped over the older red boards.
    patched = (a, b) in (("G", "F"), ("P", "Q"), ("E", "D"))
    for i, ch in enumerate((a, b)):
        u = 0.166 - i * 0.332
        f.box(u, 0, 2.776, 0.326, 0.028, 1.12, "db3934")
        f.panel(u, 0.016, 3.251, 0.016, 0.015, "efdfcb")
        f.panel(u, 0.017, 2.941, 0.289, 0.454, MILK)
        f.label("自助取件", u, 0.019, 3.082, 0.054, "cc393e")
        if not patched:
            for k in (-1, 1):
                f.label(ch, u + k * 0.064, 0.024, 2.927, 0.101, INK)
        f.polygon(0.022, [(u + 0.102, 2.813), (u - 0.102, 2.813), (u, 2.738)], "bd2d31")
        for j in range(3):
            f.panel(u, 0.018, 2.647 - j * 0.027, 0.25, 0.012, "f4dbc4")
        f.panel(u, 0.017, 2.466, 0.276, 0.174, "fff7e6")
        f.label("2-3-2441", u, 0.02, 2.463, 0.027, "b6504c")
        if i == 0:
            for k in (-1, 1):
                f.polygon(
                    0.018,
                    [
                        (u + k * 0.08 + 0.061, 2.216),
                        (u + k * 0.08 - 0.061, 2.216),
                        (u + k * 0.08 - 0.022, 2.25),
                    ],
                    "f0e7d8",
                )
    if patched:
        f.panel(0, 0.021, 2.931, 0.664, 0.212, "f9f3e6")
        for i, ch in enumerate((a, a, b, b)):
            f.label(ch, (1.5 - i) * 0.157, 0.024, 2.929, 0.112, "262635")


def extinguisher(s, x, y):
    for u in (x - 0.086, x + 0.086):
        s.cylinder((u, y, 1.565), 0.077, 0.44, "ec212f")
        s.cylinder((u, y, 1.793), 0.063, 0.047, "c4182d")
        s.cylinder((u, y, 1.663), 0.079, 0.046, "ffc234")
        s.cylinder((u, y, 1.832), 0.024, 0.05, "a2a0a4")
        s.box((u - 0.04, y, 1.868), (0.145, 0.039, 0.027), INK)
        s.beam((u, y, 1.85), (u - 0.09, y - 0.053, 1.68), 0.017, 0.018, INK)


def machines(s):
    # View looking south at 00:50. SF is the machine on the right.
    for x, jd in [(-992.72, True), (-993.54, False)]:
        f = Front(s, x, TOWER_Y)
        shell = "d91431" if jd else "eed9ba"
        f.box(0, 0, 2.228, 0.707, 0.48, 1.761, shell)
        f.box(0, 0.249, 2.433, 0.431, 0.048, 1.238, "e4e4de" if jd else "e9cba2")
        f.box(0, 0.296, 2.63, 0.326, 0.084, 0.587, "282732")
        f.panel(0, SCREEN_FACE, 2.63, 0.269, 0.432, "40619b" if not jd else "5388cd")
        f.panel(0, 0.341, 2.551, 0.244, 0.209, "516cb3" if not jd else MILK)
        if jd:
            for j in range(4):
                f.panel(0, 0.343, 2.61 - 0.033 * j, 0.18, 0.01, "acb6c2")
            f.panel(0, 0.343, 2.718, 0.223, 0.055, "fc7734")
        else:
            f.disc(0, 0.343, 2.566, 0.038, MILK)
            f.panel(0, 0.344, 2.497, 0.116, 0.045, "f3f7ff")
            f.panel(0, 0.344, 2.754, 0.206, 0.129, "e3eaf4")
            for j in range(5):
                f.panel(0.067 - j * 0.034, 0.345, 2.755, 0.013, 0.089, "899dcc")
        f.box(0, 0.263, 2.21, 0.213, 0.028, 0.064, "9d262d" if jd else "695b52")
        f.box(0, 0.114, 3.12, 0.518, 0.579, 0.085, "463a3f")
        f.box(0, 0.318, 3.07, 0.384, 0.15, 0.018, "fffeda")
        f.box(0, 0.083, 3.35, 0.805, 0.513, 0.423, shell if jd else MILK)
        if jd:
            # Red backing and overhanging header are wider than the light
            # silver screen tower. The other half of this island faces SF.
            f.box(0.065, 0.003, 2.282, 0.898, 0.382, 1.848, "d71b39")
            f.box(0.099, 0.257, 3.347, 0.987, 0.205, 0.43, "e22037")
            f.box(0, 0.355, 3.081, 0.469, 0.23, 0.063, "f6f8f5")
            f.panel(-0.271, 0.261, 2.722, 0.103, 0.517, "c31833")
            f.label("京东快递", 0.085, 0.365, 3.443, 0.138, MILK)
            f.label("寄件点", 0.085, 0.365, 3.243, 0.144, MILK)
            notices(f, -0.29, 0.245, 2.681, 0.113, 0.548)
        else:
            sf(f, 0.236, 0.344, 3.447, 0.084)
            f.label("顺丰速运", -0.058, 0.346, 3.463, 0.074, INK)
            f.polygon(
                0.344,
                [(0.4, 3.328), (0.4, 3.143), (-0.4, 3.143), (-0.4, 3.328)],
                "363442",
            )
            f.polygon(
                0.345,
                [(0.171, 3.328), (0.307, 3.143), (-0.402, 3.143), (-0.402, 3.328)],
                "cd1d33",
            )
            f.label("寄件区", -0.062, 0.348, 3.235, 0.126, MILK)
            # White instruction sheet beside the screen.
            f.box(-0.339, 0.281, 2.92, 0.228, 0.008, 0.391, "ffffef")
            for k in range(5):
                f.panel(-0.337, 0.288, 3.043 - k * 0.019, 0.165, 0.006, "9f9992")
            for k in range(10):
                for j in range(10):
                    if (j * 17 + k * k + 7 * k * j) % 11 < 5:
                        f.panel(
                            -0.393 + j * 0.012,
                            0.288,
                            2.771 + k * 0.012,
                            0.012,
                            0.012,
                            INK,
                        )
        # Individual scale, mat and laminated guide on the shared worktop.
        f.box(0, 0.714, 2.164, 0.664, 0.605, 0.062, "7e8289")
        f.box(0, 0.714, 2.207, 0.63, 0.587, 0.034, "c4bfb6")
        f.box(0, 0.721, 2.229, 0.548, 0.516, 0.009, "ff7240" if jd else "ffe455")
        for k in range(3):
            f.box(
                0,
                0.601 + 0.123 * k,
                2.235,
                0.366,
                0.086,
                0.004,
                "ffe3ac" if jd else "fff4b5",
            )
        f.box(0, 1.019, 2.168, 0.179, 0.012, 0.041, INK)
        f.box(0.219, 0.359, 2.977, 0.043, 0.083, 0.029, "e5e0cd")
    f = Front(s, -993.13, TOWER_Y)
    f.box(0, 0.649, 2.094, 1.741, 0.949, 0.069, WOOD)
    f.block(0, 0.429, 2.342, 1.74, 1.406, 1.994)
    for x in (-0.83, 0.83):
        for v in (0.293, 1.055):
            f.box(x, v, 1.72, 0.046, 0.05, 0.75, METAL)
    for k in range(4):
        f.box(-0.308, 0.612, 1.385 + 0.072 * k, 0.729, 0.65, 0.066, "3f5066", 0.031 * k)
    # Unlit overhead display and its rail.
    f.box(0, 0.361, 3.621, 1.874, 0.167, 0.061, "383745")
    # Hang the display clear of both headers from the outside
    # platform at eye height, as in the turn at 00:46.5.
    for u in (-0.241, 0.397):
        f.box(u, 0.885, 3.679, 0.033, 1.055, 0.033, "414453")
    f.box(0.078, 1.419, 3.579, 1.013, 0.063, 0.249, "30303b")
    f.panel(0.078, 1.453, 3.579, 0.974, 0.214, "14141f")
    f.panel(-0.381, 1.455, 3.464, 0.012, 0.006, "c94548")


def partition(s):
    """Glazed screen from the JD rack to the service counter, clip 4 at 53–55s."""
    # The doors stand open against the returns. The two upright pulls on
    # each leaf are through-bolted to each other on opposite faces.
    panels = s.glazing = []
    bottom, top = 1.362, 3.697
    x = GLASS_X

    def pane(f, width, latch=0):
        half = width / 2

        def sheet(coords, colour, alpha):
            pts = [f.p(u, 0, z) for u, z in coords]
            rgba = tint(colour)[:3] + bytes([alpha])
            panels.extend(
                [((pts[0], pts[1], pts[2]), rgba), ((pts[0], pts[2], pts[3]), rgba)]
            )

        def band(lo, hi, col, alpha):
            sheet([(-half, lo), (half, lo), (half, hi), (-half, hi)], col, alpha)

        band(bottom, top, "a3cdca", 59)
        # Frosted strip under the red notice. Keep the floor, chair and
        # scanner visible through the rest of the pane in both directions.
        band(2.388, 2.62, "d9e1cc", 131)
        band(2.629, 2.642, "ecf3eb", 140)
        # A soft reflection of the fluorescent tubes across the glazing.
        for off, w, a in ((0, 0.078, 26), (0.094, 0.012, 71)):
            u = -0.36 * width + off
            v = width * 0.11 + off
            sheet([(u, bottom), (u + w, bottom), (v + w, top), (v, top)], "f4fffa", a)
        f.block(0, 0, 2.53, width, 0.052, 2.35)
        for edge in (-half, half):
            f.box(edge, 0, 2.53, 0.013, 0.015, 2.345, "537e7b")
            f.box(edge + 0.004, 0, 2.53, 0.004, 0.018, 2.344, "c2dfd7")
        f.box(0, 0, 3.712, width, 0.043, 0.041, "919b9b")
        if not latch:
            f.box(0, 0, 1.366, width, 0.032, 0.042, "95a29f")
            return
        for z in (1.398, 3.652):
            hinge = -latch * (half - 0.089)
            f.box(hinge, 0, z, 0.17, 0.038, 0.074, "8a999a")
            f.box(hinge, 0, z + 0.024, 0.17, 0.041, 0.01, "e3ebeb")
            for side in (-1, 1):
                f.box(hinge + side * 0.051, 0, z, 0.009, 0.043, 0.009, "596368")
        u = latch * (half - 0.091)
        for side in (-1, 1):
            s.cylinder(f.p(u, side * 0.071, 2.528), 0.017, 0.744, "767f84", 12)
            s.cylinder(f.p(u + 0.008, side * 0.085, 2.529), 0.004, 0.733, "e9f0ef", 8)
        for z in (2.265, 2.79):
            f.box(u, 0, z, 0.022, 0.143, 0.023, "8a9393")
        w = width - 0.235
        u = -latch * 0.088
        f.box(u, 0, 2.955, w, 0.009, 0.575, "cc2836")
        notices(f, u, 0.006, 2.955, w, 0.575, "cd2435")
        # Printed side viewed from the JD aisle.
        g = Front(s, x, f.y, WEST)
        g.panel(-u, 0.009, 2.963, w * 0.68, 0.351, "fffef9")
        for j in range(7):
            g.panel(
                -u,
                0.012,
                3.083 - j * 0.038,
                w * (0.46 if j % 2 else 0.57),
                0.008,
                "738486" if j else "aa3f47",
            )
        g.panel(-u, 0.011, 2.731, w * 0.5, 0.018, "f9cd7d")

    # The open door leaves fold flush with the fixed panes. No projecting
    # corner or collision at the service desk on the JD side.
    for a, b, latch in (
        (REAR_Y + 0.075, 274.19, 0),
        (274.19, 275.04, 0),
        (275.04, 276.0, 0),
        (276.0, DOOR_IN, -1),
        (DOOR_OUT, 279.23, 1),
        (279.23, 280.17, 0),
        (280.17, 281.081, 0),
    ):
        pane(Front(s, x, (a + b) / 2, EAST), b - a, latch)


def desk(s):
    partition(s)
    # Light wood service desk, open shelf, documents, scanner and printer.
    f = Front(s, -989.663, 276.36, NORTH)
    # Shorten the wall end only, keeping the scale and the cross aisle fixed.
    left, right = GLASS_X + 0.04 - f.x, 1.18
    middle, width = (left + right) / 2, right - left
    f.box(middle, 0.108, 2.145, width, 0.695, 0.065, WOOD)
    f.block(middle, 0.082, 1.771, width, 0.731, 0.85)
    for u in (left + 0.022, 0.604, 1.139):
        f.box(u, 0.119, 1.742, 0.041, 0.626, 0.782, "dfc396")
    f.box(0.878, 0.119, 1.666, 0.515, 0.636, 0.046, "d8b988")
    f.box(0.878, 0.003, 1.486, 0.45, 0.412, 0.25, "bd996b")
    f.box(0.258, -0.163, 1.725, 0.633, 0.093, 0.682, "d5b990")
    f.box(0.598, 0.194, 2.183, 0.504, 0.39, 0.009, "f4f3ec")
    f.box(0.573, 0.169, 2.191, 0.319, 0.207, 0.009, "5b81bd")
    f.box(0.578, 0.209, 2.199, 0.203, 0.069, 0.009, "ec503a")
    f.box(0.027, 0.209, 2.242, 0.224, 0.227, 0.125, "444854")
    f.box(0.027, 0.223, 2.309, 0.164, 0.135, 0.012, "626c70")
    f.box(0.88, -0.098, 2.28, 0.404, 0.282, 0.201, "8f9fa9")
    f.box(0.88, -0.098, 2.403, 0.387, 0.25, 0.055, "e6e2d6")
    mailer(f, Random(59), 0.88, 0.036, 2.426, 0.411, 0.286, 0.09, "f4f2f3")
    f.box(0.286, 0.155, 2.186, 0.137, 0.301, 0.006, "f7f4e9")
    for i in range(6):
        f.box(
            0.284,
            0.065 + i * 0.035,
            2.192,
            0.11,
            0.014,
            0.005,
            "9fabbe" if i else "be4347",
        )
    f.box(0.575, 0.168, 2.207, 0.11, 0.19, 0.005, "df4338", 0.59)
    f.box(0.61, 0.133, 2.212, 0.084, 0.019, 0.004, "fff9df", 0.59)
    f.box(0.637, 0.294, 2.205, 0.243, 0.054, 0.003, "688756")
    f.box(0.88, 0.043, 2.266, 0.333, 0.014, 0.059, INK)
    for k in range(3):
        f.box(0.863, 0.086 + k * 0.01, 2.261 - 0.016 * k, 0.311, 0.185, 0.006, "fcf9ee")
    f.box(0.616, 0.433, 2.181, 1.018, 0.032, 0.008, "eee4d4")
    for j in range(20):
        f.box(
            0.134 + 0.049 * j,
            0.439,
            2.188,
            0.005,
            0.025 if j % 5 == 0 else 0.014,
            0.004,
            "827970",
        )
    # Open carton under the near edge and two laminated codes beside
    # the printed ruler and handheld reader (00:55.5).
    for v, color in [(0.146, "4778aa"), (0.295, "32865e")]:
        f.box(1.052, v, 2.182, 0.138, 0.131, 0.006, color)
        f.box(1.052, v, 2.186, 0.097, 0.096, 0.003, "f8f8f5")
        for i in range(6):
            for j in range(6):
                if (i * i + i * j + j) % 7 < 3:
                    f.box(
                        1.052 + (i - 2.5) * 0.012,
                        v + (j - 2.5) * 0.012,
                        2.189,
                        0.012,
                        0.012,
                        0.003,
                        INK,
                    )
    for j in range(5):
        f.box(
            0.39,
            0.059 + 0.04 * j,
            2.199,
            0.111,
            0.021,
            0.005,
            "fff1af" if j != 3 else RED,
        )
    f.box(0.117, 0.286, 2.331, 0.147, 0.095, 0.052, "292f33", 0.18)
    f.box(0.154, 0.29, 2.359, 0.043, 0.048, 0.012, "366897")
    for u in (-0.051, 0.311):
        f.box(u, 0.279, 1.474, 0.009, 0.494, 0.252, "bb905c")
    f.box(0.13, 0.516, 1.474, 0.362, 0.018, 0.252, "c99f71")
    f.box(0.13, 0.279, 1.359, 0.363, 0.486, 0.026, "8b6544")
    f.box(0.13, 0.579, 1.594, 0.36, 0.129, 0.011, "d7b07a")
    f.box(0.13, 0.361, 1.485, 0.218, 0.171, 0.174, "e4e6df")
    # The chair is at the desk end of the open glass leaf, on the JD
    # side. Its back clears the through-bolted handle and the walk-in gap.
    f = Front(s, GLASS_X - 0.394, DOOR_IN - 0.43, WEST)
    for u in (-0.182, 0.182):
        for v in (-0.202, 0.199):
            f.box(u, v, FLOOR + 0.228, 0.027, 0.027, 0.456, "8a8c94")
        f.box(u, -0.218, 2.065, 0.018, 0.058, 0.474, "bec0bf")
    f.box(0, 0, 1.829, 0.457, 0.47, 0.06, "858684")
    f.box(0, -0.218, 2.082, 0.46, 0.055, 0.451, "898b8c")
    f.block(0, 0.03, FLOOR + 0.482, 0.46, 0.56, 0.964)
    s.cylinder(f.p(0, 0.099, 1.83), 0.212, 0.057, "858684", 16)
    # Scale and empty tub beside the table's open end.
    s.cylinder((-988.306, 276.242, 1.574), 0.159, 0.431, "eee9db")
    s.cylinder((-988.306, 276.242, 1.792), 0.17, 0.054, MILK)
    s.cylinder((-988.306, 276.242, 1.826), 0.145, 0.021, INK)
    s.barriers.append(((-988.306, 276.242, 1.581), (0.314, 0.314, 0.47), 0))
    mailer(
        Front(s, -988.306, 276.242),
        Random(55),
        0,
        0.183,
        1.831,
        0.39,
        0.369,
        0.135,
        "efeeea",
    )


def checkout(s):
    """Exit scanner and parcel shelf against the indoor face of the glass."""
    # Clip 4, 59.5–60.5 s. Blue mesh pedestal with a silver weighing
    # platform. Both the controls and the shelf open into the pickup room.
    f = Front(s, GLASS_X, 278.786, EAST)
    f.block(0, 0.417, 2.301, 0.768, 0.644, 1.912)
    for u in (-0.356, 0.356):
        for v in (0.152, 0.697):
            s.cylinder(f.p(u, v, 1.384), 0.035, 0.078, "303443", 10)
            f.box(u, v, 1.75, 0.036, 0.036, 0.646, BLUE)
        for j in range(1, 7):
            f.box(u, 0.152 + j * 0.078, 1.757, 0.009, 0.009, 0.562, "6c8bac")
        for j in range(1, 7):
            f.box(u, 0.425, 1.478 + j * 0.078, 0.012, 0.544, 0.009, "7896ad")
    for j in range(1, 9):
        f.box(-0.356 + j * 0.079, 0.697, 1.757, 0.009, 0.011, 0.562, "6885a2")
    for j in range(1, 7):
        f.box(0, 0.697, 1.478 + j * 0.078, 0.704, 0.013, 0.009, "7696b4")
    f.box(0, 0.425, 1.447, 0.749, 0.6, 0.061, "234880")
    f.box(0, 0.425, 2.066, 0.767, 0.628, 0.064, BLUE)
    f.box(0, 0.466, 2.12, 0.616, 0.468, 0.049, "757f8d")
    f.box(0, 0.466, 2.151, 0.604, 0.459, 0.014, "d7dade")
    f.box(0, 0.705, 2.119, 0.155, 0.015, 0.034, INK)
    f.panel(0, 0.714, 2.119, 0.091, 0.016, "52cab6")
    # Upright, customer display and illuminated scanner head.
    for u in (-0.35, 0.35):
        f.box(u, 0.135, 2.681, 0.044, 0.068, 1.185, BLUE)
    f.box(0, 0.135, 2.68, 0.657, 0.056, 1.154, "c42537")
    f.box(0, 0.18, 3.128, 0.652, 0.05, 0.208, RED)
    f.label("自助出库", 0, 0.208, 3.129, 0.106, MILK)
    f.box(0, 0.198, 2.737, 0.458, 0.069, 0.427, "e5e5df")
    f.box(0, 0.237, 2.737, 0.411, 0.017, 0.381, INK)
    f.panel(0, 0.247, 2.739, 0.366, 0.329, "316496")
    f.panel(0, 0.249, 2.745, 0.201, 0.104, MILK)
    for i, w in enumerate((1, 2, 1, 2, 1, 1, 2, 1, 2, 1)):
        f.panel(-0.078 + 0.017 * i, 0.251, 2.745, 0.005 * w, 0.077, INK)
    f.panel(0, 0.253, 2.739, 0.24, 0.008, "fb4944")
    f.panel(0, 0.249, 2.633, 0.207, 0.021, "6cccb6")
    f.box(0, 0.296, 2.443, 0.204, 0.263, 0.077, "f4f4ea")
    f.box(0, 0.369, 2.407, 0.146, 0.102, 0.026, "333a49")
    s.cylinder(f.p(0, 0.369, 2.389), 0.03, 0.016, "24446b", 12)
    for u in (-0.073, 0.073):
        f.box(u, 0.369, 2.398, 0.014, 0.076, 0.01, "f9f9dd")
    # Stop before the TT water bottles and keep the glass door pull clear.
    rack(s, Random(460), GLASS_X + 0.36, 280.06, 1.646, EAST, "mixed")


def entrance(s):
    # Same tiled return on the left going in, on the right going out.
    f = Front(s, JAMB_X, 281.498, WEST)
    f.box(0, 0, 2.538, 0.833, 0.434, 2.386, "fffdf5")
    f.block(0, 0, 2.538, 0.833, 0.434, 2.386)
    for i in range(19):
        f.panel(0, 0.218, 1.389 + 0.126 * i, 0.828, 0.005, "c9c4bb")
    for i in range(6):
        f.panel(-0.328 + 0.126 * i, 0.219, 2.543, 0.005, 2.369, "c6c4b8")
    notices(f, -0.072, 0.223, 2.622, 0.41, 0.639, "e51e36")
    f.label("京东快递", -0.072, 0.23, 2.796, 0.067, RED)
    f.panel(-0.072, 0.231, 2.598, 0.284, 0.072, "ffdf28")
    f.panel(-0.072, 0.223, 2.218, 0.32, 0.104, "ffdc54")
    s.cylinder(f.p(0.286, 0.277, 2.539), 0.055, 2.386, "fffef0")
    for h in (1.42, 2.334, 3.144, 3.62):
        s.cylinder(f.p(0.286, 0.277, h), 0.063, 0.038, "dedcce")
    f.box(0.38, 0.233, 2.527, 0.014, 0.023, 2.323, "8f7774")
    f.box(0.416, 0, 2.518, 0.018, 0.42, 2.318, "f3f2e3")
    for j in range(18):
        f.box(0.427, 0, 1.45 + 0.126 * j, 0.008, 0.427, 0.005, "c1bfb8")
    s.box(
        ((-996.11 + GLASS_X) / 2, 281.413, 3.594),
        (GLASS_X + 996.11, 0.348, 0.21),
        "96989f",
    )
    s.box(
        ((-996.11 + GLASS_X) / 2, 281.603, 3.513),
        (GLASS_X + 996.11, 0.048, 0.052),
        "e2e0d7",
    )


def outside_bay(s, face):
    # Clip 4, 39–43 s. The first rack is on the upper landing, flush
    # with the yellow doors. Its short end turns in towards the RR sign.
    rng = Random(439)
    west = -998.964
    east = RETURN_X - 0.02
    rack(s, rng, (west + east) / 2, face - RACK_DEPTH / 2, east - west, NORTH, "large")
    # Folded frames and mop handles stand in the narrow gap at the steps.
    for i, color in enumerate(("49484b", "878d93", "d66330")):
        x = -999.073 + i * 0.036
        s.beam(
            (x, face - 0.017, FLOOR + 0.05),
            (x, face - 0.32, FLOOR + 1.45 + 0.065 * i),
            0.026,
            0.026,
            color,
        )
    s.box((-999.036, face - 0.015, FLOOR + 0.062), (0.131, 0.134, 0.119), "777878")
    s.barriers.append(((-999.04, face - 0.16, FLOOR + 0.8), (0.15, 0.43, 1.6), 0))
    # The outside run turns into the shop. Keep the middle of the U
    # open from the entrance all the way to the grille at its far end.
    rack(s, rng, RETURN_X + 0.64, face - RACK_DEPTH / 2, 1.24, pi, "large")
    for x in (-998.275, -996.845):
        rack(s, rng, x, 279.94, 1.41, NORTH, "large")
    endcaps(s, -996.5, 280.286, "R", "R", NORTH)

    # The oversized boxes sit between the posts, below and on the first
    # deck. The front edge of the rack is also the collision boundary.
    f = rack(s, rng, -998.7, 281.09, 1.61, EAST, "large")
    carton(f, rng, -0.45, 0.27, FLOOR, 0.54, 0.555, 0.484)
    carton(f, rng, 0.075, 0.275, FLOOR, 0.464, 0.503, 0.514)
    carton(f, rng, 0.535, 0.221, FLOOR, 0.385, 0.481, 0.424)
    carton(f, rng, -0.36, 0.263, 1.941, 0.706, 0.504, 0.396)
    mailer(f, rng, 0.364, 0.254, 1.941, 0.598, 0.49, 0.302, "519386")


def build(s, locker_face):
    rng = Random(9047)
    entrance(s)
    machines(s)
    desk(s)
    checkout(s)
    outside_bay(s, locker_face)
    # Across the aisle the same blue R/Z bay is visible at 00:47 and 01:01.
    rack(s, rng, -995.775, TOWER_Y - 0.118, 1.825, EAST, "large")
    rack(s, rng, -995.775, TOWER_Y + 1.727, 1.825, EAST, "rz")
    f = Front(s, -995.775, TOWER_Y + 1.727, EAST)
    # The red-taped wide carton, three SF sacks and the lidded tub are
    # visible from the entrance at 00:47.5 and from across the aisle at 01:01.
    _grille(f, 1.825)
    mailer(f, rng, 0.485, 0.348, FLOOR, 0.727, 0.643, 0.467, "62656b")
    mailer(f, rng, -0.252, 0.354, FLOOR, 0.716, 0.645, 0.403, "8f998c")
    mailer(f, rng, -0.217, 0.374, FLOOR + 0.378, 0.629, 0.533, 0.146, "1a64c4")
    carton(f, rng, 0.56, 0.272, 1.941, 0.542, 0.472, 0.394)
    f.box(0.086, 0.035, 2.126, 0.38, 0.525, 0.37, "ca9967")
    for k in (1.992, 2.178):
        f.polygon(
            0.301,
            [
                (0.274, k + 0.11),
                (-0.104, k - 0.019),
                (-0.104, k - 0.098),
                (0.274, k + 0.032),
            ],
            "c33036",
        )
    f.box(0.086, 0.035, 2.289, 0.389, 0.53, 0.048, "bb3436")
    f.panel(0.049, 0.304, 2.226, 0.103, 0.057, "ffedd9")
    mailer(f, rng, 0.572, 0.342, 2.42, 0.556, 0.537, 0.401, "d5d9d9")
    carton(f, rng, -0.081, 0.247, 2.42, 0.553, 0.443, 0.402)
    carton(f, rng, -0.664, 0.29, 2.42, 0.335, 0.421, 0.341)
    f.panel(-0.676, 0.296, 2.588, 0.066, 0.335, "f4b128")
    for u, h, w, col in [
        (0.608, 0.286, 0.48, "b4ced9"),
        (0.075, 0.306, 0.564, "eeeef4"),
        (-0.537, 0.275, 0.336, "bab8c1"),
    ]:
        mailer(f, rng, u, 0.324, 2.899, w, 0.529, h, col)
    carton(f, rng, -0.78, 0.32, 2.899, 0.135, 0.461, 0.303)
    # Grey-green storage bin above the sacks, under the ceiling beam.
    f.box(-0.587, 0.035, 3.443, 0.497, 0.512, 0.172, "719595")
    f.box(-0.587, 0.035, 3.542, 0.524, 0.532, 0.029, "3e5a63")
    f.panel(-0.587, 0.293, 3.508, 0.111, 0.021, "3c505a")
    f.box(0.112, 0.028, 3.408, 0.758, 0.504, 0.102, "d9b887")
    f.panel(0.112, 0.282, 3.41, 0.747, 0.009, "aa8a5e")

    # Slotted orange basket leaning against the grille.
    def rim(u, h, v):
        return f.p(0.237 + 0.953 * u - 0.303 * h, v, 3.453 + 0.303 * u + 0.953 * h)

    for v in (-0.115, 0.298):
        for j in range(7):
            u = (j - 3) * 0.079
            s.beam(rim(u, 0, v), rim(u, 0.196, v), 0.024, 0.026, "ffab17")
        for h in (0, 0.091, 0.196):
            s.beam(rim(-0.25, h, v), rim(0.25, h, v), 0.032, 0.018, "ffba16")
    for j in range(7):
        u = (j - 3) * 0.079
        s.beam(rim(u, 0, -0.115), rim(u, 0, 0.298), 0.071, 0.018, "ffad11")
    for u in (-0.242, 0.242):
        for h in (0.094, 0.196):
            s.beam(rim(u, h, -0.115), rim(u, h, 0.298), 0.026, 0.024, "ffac00")
    # Z is on the inner long face. The R/R end panel faces the outside.
    for h in (1.914, 2.398, 2.883):
        f.panel(0.014, 0.344, h, 0.073, 0.068, MILK)
        f.label("Z", 0.014, 0.346, h, 0.047, INK)
    for y, code in ((TOWER_Y + 1.346, "Z"), (TOWER_Y - 0.172, "L")):
        g = Front(s, -995.349, y)
        g.box(0, 0, 3.103, 0.226, 0.042, 0.313, MILK)
        g.label(code, 0, 0.025, 3.102, 0.148, INK)
        g.box(0, 0, 3.318, 0.025, 0.03, 0.147, INK)
    carton(f, rng, -0.741, 0.721, FLOOR, 0.773, 0.454, 0.485)
    f.block(-0.62, 0.467, 1.565, 1.1, 0.388, 0.44)
    f.box(-0.741, 0.719, 1.593, 0.759, 0.014, 0.04, "704f40")
    f.box(-0.741, 0.462, 1.832, 0.049, 0.497, 0.016, "704f40")
    f = Front(s, -995.254, TOWER_Y - 0.122)
    f.box(0, 0, 2.369, 0.488, 0.05, 1.754, "65b4eb")
    notices(f, 0, 0.027, 2.427, 0.468, 1.012, "437ecd")
    f.panel(0, 0.036, 2.59, 0.412, 0.584, "ddeaf5")
    f.label("自助取件", 0, 0.039, 2.784, 0.075, "304672")
    for j in range(5):
        f.panel(
            0,
            0.039,
            2.64 - 0.053 * j,
            0.284 if j % 2 else 0.338,
            0.016,
            "518ccf" if j != 3 else "da645a",
        )
    f.box(-0.161, 0.037, 2.042, 0.115, 0.017, 0.133, "909dbe")
    f.box(0.105, 0.237, 1.61, 0.246, 0.327, 0.53, "cb2739")
    f.panel(0.098, 0.404, 1.754, 0.156, 0.046, "f8e082")
    carton(Front(s, -994.149, TOWER_Y + 0.308), rng, 0, 0, FLOOR, 0.399, 0.409, 0.216)
    # The machines are one freestanding island. The stock behind it
    # separates the SF and JD lanes without closing either entrance.
    for x in (-998.082, -996.246, -994.41):
        rack(s, rng, x, REAR_Y + 0.588, 1.82, NORTH, "sf")
    for x in (-992.578, -990.751):
        rack(s, rng, x, REAR_Y + 0.588, 1.816, NORTH, "jd")
    for y in (REAR_Y + 1.668, TOWER_Y - 0.947):
        rack(s, rng, -992.782, y, 1.401, EAST, "mixed")
        rack(s, rng, -993.401, y, 1.401, WEST, "sf")
    # The second bay extends into the chair's former place. The label
    # faces the doorway from the new end of the row.
    start, finish = REAR_Y + 0.925, DOOR_IN - 0.97
    rack(s, rng, -990.22, start + 0.499, 0.998, WEST, "hold")
    joint = start + 1.014
    rack(s, Random(453), -990.22, (joint + finish) / 2, finish - joint, WEST, "hold")
    f = Front(s, -990.228, finish + 0.025)
    f.box(0, 0, 3.135, 0.625, 0.056, 0.306, "b72036")
    f.label("滞留件货架", 0, 0.032, 3.133, 0.095, MILK)
    f = Front(s, -990.561, (start + finish) / 2, WEST)
    f.box(0, 0, 3.438, finish - start, 0.037, 0.173, "d01f37")
    f.label("京东快递", 0, 0.022, 3.436, 0.125, MILK)
    f = Front(s, -991.643, REAR_Y + 0.927)
    f.box(0, 0, 3.364, 2.662, 0.09, 0.295, "ce1f31")
    f.label("京东快递", 0, 0.051, 3.365, 0.183, MILK)
    # Wheeled tray and its standing parcel stay together beside the
    # extended rack. Wheel bottoms sit on the same tile as the chair.
    f = Front(s, -990.544, finish - 0.35, WEST)
    for a in (-0.185, 0.185):
        for b in (0.059, 0.40):
            s.cylinder(f.p(a, b, FLOOR + 0.028), 0.028, 0.056, INK, 8)
    f.box(0, 0.231, FLOOR + 0.092, 0.46, 0.457, 0.072, "454eb1")
    mailer(f, rng, 0, 0.445, FLOOR + 0.128, 0.396, 0.418, 0.61, "c4c7c0")
    f.block(0, 0.231, FLOOR + 0.369, 0.46, 0.457, 0.738)
    mailer(f, rng, -0.489, 0.369, FLOOR, 0.332, 0.34, 0.353, "90aabd")
    f.block(-0.489, 0.199, FLOOR + 0.176, 0.332, 0.34, 0.352)
    # Narrow steel cabinet where the two-sided rack meets the tower.
    f = Front(s, -992.297, TOWER_Y - 0.642)
    f.box(0, 0, 1.722, 0.313, 0.547, 0.754, "99999d")
    f.block(0, 0, 1.722, 0.313, 0.547, 0.754)
    f.box(0, 0, 2.106, 0.329, 0.57, 0.024, "cac4bf")
    f.panel(0, 0.277, 2.017, 0.096, 0.016, "414048")
    f = Front(s, -994.965, REAR_Y + 1.091)
    f.box(0, 0, 3.364, 3.401, 0.148, 0.58, "696b75")
    f.panel(0, 0.076, 3.147, 3.391, 0.023, "ed3040")
    sf(f, 0.571, 0.08, 3.368, 0.26)
    for h, t in ((3.457, "华南农业大学"), (3.295, "快递服务中心")):
        f.label(t, -0.415, 0.081, h, 0.13, MILK)
    for u, code in ((0.609, "A"), (0.336, "S")):
        f.box(u, 0, 2.95, 0.193, 0.081, 0.218, INK)
        f.label(code, u, 0.045, 2.95, 0.121, MILK)
    s.cylinder((-994.52, TOWER_Y - 1.918, 3.602), 0.028, 0.26, MILK)
    s.cylinder((-994.52, TOWER_Y - 1.918, 3.48), 0.124, 0.085, "e1e3df")
    for i in range(3):
        angle = i * 2 * pi / 3 + 0.364
        s.box(
            (-994.52 + 0.417 * cos(angle), TOWER_Y - 1.918 + 0.417 * sin(angle), 3.493),
            (0.689, 0.129, 0.024),
            "fffdf4",
            angle,
        )
    # Four rows open onto the same cross aisle, including E/D between
    # C/B and G/F. Each row is three spans long, not a row of islands.
    for y, a, b, kind in [
        (276.06, "C", "B", "soft"),
        (277.44, "E", "D", "mixed"),
        (278.82, "G", "F", "boxes"),
        (280.20, "P", "Q", "soft"),
    ]:
        for j in range(3):
            x = -986.509 + 1.467 * j
            rack(s, rng, x, y, 1.445, NORTH, kind)
        endcaps(s, -987.304, y, a, b)
    # AA faces the counter on the far wall. The last bay must reach
    # past CC, otherwise the view over the scanner ends in a blank wall.
    aa_y = REAR_Y + 0.43
    for x in (-989.12, -987.87):
        rack(s, rng, x, aa_y, 1.225, NORTH, "mixed")
    g = Front(s, -987.788, aa_y + 0.361, NORTH)
    g.box(0, 0, 3.108, 0.415, 0.048, 0.311, "ede9e3")
    g.label("AA", 0, 0.029, 3.102, 0.106, INK)
    for j in range(3):
        rack(s, rng, -986.509 + 1.467 * j, aa_y, 1.442, NORTH, "mixed")
    extinguisher(s, -987.476, 278.967)
    # Fit TT between the moved tiled jamb and the far end of the room.
    tt_start = JAMB_X + 0.235
    pitch = (-982.968 - tt_start) / 4
    for j in range(4):
        rack(s, rng, tt_start + (j + 0.5) * pitch, 281.579, pitch - 0.008, pi, "mixed")
    for j in range(3):
        x = tt_start + 0.148 + 0.287 * j
        s.cylinder((x, 281.072, 1.504), 0.131, 0.307, "5777bf", 12)
        s.cylinder((x, 281.072, 1.677), 0.113, 0.048, "87a9ce", 12)
        s.cylinder((x, 281.072, 1.726), 0.049, 0.062, "435fab", 12)
        for z in (1.39, 1.48, 1.61, 1.645):
            s.cylinder((x, 281.072, z), 0.134, 0.016, "6495d5", 16)
        s.cylinder((x, 281.072, 1.762), 0.047, 0.033, "deddec", 12)
    # The low wall-side rack and high stack are visible together above
    # the right side of the table in the CC/BB view.
    for x in (-988.31, -987.72, -987.13, -986.54, -985.95):
        carton(Front(s, x, 274.47), rng, 0, 0.25, 3.395, 0.548, 0.49, 0.207)
    # A few parcels on the low apron by the shelf ends.
    f = Front(s, -987.436, 276.136, WEST)
    mailer(f, rng, 0.016, 0.41, FLOOR, 0.52, 0.434, 0.277, "dfdee1")
    mailer(f, rng, 0.044, 0.384, FLOOR + 0.275, 0.52, 0.401, 0.219, "f3eee6")
    f.block(0.02, 0.207, 1.59, 0.525, 0.434, 0.492)
    # Small sorting stool in the SF bay, and stock on the floor beneath it.
    for x in (-995.75, -995.435):
        for y in (REAR_Y + 1.273, REAR_Y + 1.585):
            s.beam(
                (x, y, FLOOR),
                (x * 0.81 - 995.592 * 0.19, y * 0.81 + (REAR_Y + 1.429) * 0.19, 1.67),
                0.029,
                0.029,
                "f8b72a",
            )
    s.box((-995.592, REAR_Y + 1.429, 1.669), (0.327, 0.303, 0.042), "f4cc4a")
    for i, x in enumerate((-993.266, -993.78, -994.291)):
        mailer(
            Front(s, x, REAR_Y + 1.411),
            rng,
            0,
            0,
            FLOOR,
            0.49,
            0.528,
            0.331,
            ("f2edea", "c0d2df", "d5d9d9")[i],
        )
    for i in (-1, 1):
        s.box(
            (-994.965 + i * 1.47, REAR_Y + 1.091, 3.66), (0.024, 0.024, 0.12), "696b75"
        )
    g = Front(s, tt_start + 0.58, 281.201, pi)
    g.box(0, 0, 3.351, 0.426, 0.047, 0.201, "eed9ac")
    g.label("TT", 0, 0.029, 3.351, 0.126, "4a4341")
    # Duct and pale cross-beam over the JD bay, visible as the
    # camera turns past the scales, then linear lights over the rows.
    s.box((-991.442, TOWER_Y - 1.892, 3.61), (0.46, 3.997, 0.212), "dddfe2")
    for y in (REAR_Y + 0.90, TOWER_Y - 1.722, TOWER_Y - 0.212):
        s.box((-991.442, y, 3.604), (0.477, 0.027, 0.232), "a3acb2")
    for y in ((aa_y + 276.06) / 2, 276.75, 278.13, 279.51, 280.89):
        s.box((-985.329, y, 3.654), (4.014, 0.137, 0.082), "deded6")
        for dv in (-0.032, 0.032):
            s.box((-985.329, y + dv, 3.603), (3.976, 0.027, 0.025), "fffffe")
    # Beam across the open end of the self-service racks.
    s.box(
        (-987.558, (REAR_Y + 281.866) / 2, 3.606),
        (0.284, 281.866 - REAR_Y, 0.239),
        "f2f0eb",
    )
    # The narrow ceiling strips run with the aisles.
    for x in (-997.711, -994.184, -990.972, -988.283):
        for y in (REAR_Y + 1.941, TOWER_Y + 0.159, 280.627):
            s.box((x, y, 3.68), (0.177, 1.755, 0.074), "e9e9e7")
            s.box((x, y, 3.635), (0.123, 1.719, 0.026), "ffffff")
    for x in (-995.074, -993.887):
        s.box((x, 279.573, 3.647), (0.036, 2.794, 0.037), "b9bdba")
    for y in (279.17, 280.68):
        s.box((-994.73, y, 3.607), (1.569, 0.119, 0.049), "dddeda")
        for i in (-1, 1):
            s.box((-994.73, y + 0.036 * i, 3.574), (1.506, 0.032, 0.037), "ffffff")
    for y in (280.955, 281.197):
        s.box((-989.523, y, 3.589), (5.829, 0.106, 0.095), "b1bcc6")
