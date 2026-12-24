# SPDX-License-Identifier: MIT
"""Make the original No. 9 canvas tricycle steerable and its cargo bed usable."""

import argparse
import gzip
import json
import struct
import sys
from functools import lru_cache
from hashlib import sha256
from math import cos, hypot, sin, tau
from pathlib import Path

HERE = Path(__file__).resolve().parent
KIT = HERE.parents[3] / "tools/gamekit"
sys.path.insert(0, str(KIT))
import huashan_ten as ten
from truck_ride import Batches, finish, pack_vehicle

sys.path.insert(0, str(HERE.parent))
from gzip_stamp import pinned

MODEL = "hsCanopyTrike"
FRONT = [0, 0.28, -0.936]
REAR = [0, 0.282, 0.69]
BAR = [0, 1.104, -0.646]
LENS = [0, 0.901, -0.864]
HINGE = [0, 0.621, 1.227]
HUB = {
    "frame": [0, 0, 0],
    "wheelRL": [-0.488, *REAR[1:]],
    "wheelRR": [0.488, *REAR[1:]],
    "steering": BAR,
    "front": FRONT,
    "headlamp": LENS,
    "tailgate": HINGE,
    "brake": [0, 0.5, 1.267],
}


# Put the draw and all contact anchors in the same centred hull space.
# The artist's local origin is 50.75 mm ahead of the body centre.
MID = 0.05075


def chassis(pt):
    return [pt[0], pt[1], round(pt[2] - MID, 7)]


class Carrier(Batches):
    @staticmethod
    def convert(x, y, z):
        return [x, z, -y - MID]

    @staticmethod
    @lru_cache(None)
    def paint(color):
        ink = finish(color)
        values = {
            "566148": (0.94, 0.0),
            "424933": (0.88, 0.0),
            ten.BLUE: (0.28, 0.29),
            ten.NAVY: (0.39, 0.25),
            ten.STEEL: (0.24, 0.83),
            "f4d49a": (0.33, 0.04),
            "bc3729": (0.31, 0.03),
        }
        if color not in values:
            return ink
        return ink[:8] + struct.pack("<2H", *(round(a * 65535) for a in values[color]))

    def mesh(self, vertices, faces, color):
        # The static illustration supplies both windings of each canvas
        # panel. pack_vehicle already renders both sides of one GLB face.
        # Do not send an opposite quad with the same depth and a different
        # diagonal to the depth and shadow passes.
        loops = list(faces)
        if len(loops) != 2 or tuple(loops[0]) != tuple(reversed(loops[1])):
            return super().mesh(vertices, loops, color)
        front = loops[0]
        if self.active != "frame" or color != "566148" or len(front) != 4:
            raise ValueError("Unexpected paired surface in carrier")
        super().mesh(vertices, [front], color)
        positions, normals, *_ = self.groups[self.active]
        # Give both ends of each hoop the same outward normal at a seam.
        # The trim, folded valances and supporting tubes keep their own faces.
        for i, (x, y, _) in enumerate(positions[-4:]):
            slope = 2 * 0.121 * x / 0.554**2
            if abs(y - (ten.CANOPY_HEIGHT - slope * x / 2)) > 1e-6:
                raise ValueError("Recheck the canvas curve")
            inv = 1 / hypot(slope, 1)
            struct.pack_into(
                "<3f", normals, len(normals) - 48 + i * 12, slope * inv, inv, 0
            )
        self.panels += 1

    panels = 0

    def part(self, name):
        self.active = name


def details(v, batches):
    # Rear deck grooves, latch plate, guards and corner reflectors.
    batches.part("frame")
    for x in range(-5, 6):
        v.box(x * 0.083, -0.661, 0.621, 0.017, 1.072, 0.004, "1a2f5c")
    v.box(0, -1.245, 0.422, 0.682, 0.04, 0.036, "192545")
    for i in (-1, 1):
        v.box(i * 0.438, -1.248, 0.506, 0.196, 0.063, 0.097, "192545")
        v.box(i * 0.507, -1.282, 0.506, 0.048, 0.014, 0.07, "fac047")
        v.box(i * 0.5, -0.595, 0.741, 0.044, 1.21, 0.034, "c2d3c8")
        for j in range(5):
            v.box(
                i * 0.551,
                -1.202 + j * 0.228,
                0.695,
                0.01,
                0.076,
                0.025,
                "f7e5cc" if j % 2 == 0 else "bc3729",
            )
        for j in range(4):
            v.box(i * 0.225, 0.222 + j * 0.105, 0.293, 0.12, 0.035, 0.008, "1e2735")
        for z in (0.637, 0.958):
            v.box(i * 0.3, 0.091, z, 0.053, 0.069, 0.132, "1e2735")
        v.beam((i * 0.28, 0.09, 0.591), (i * 0.28, 0.09, 1.017), 0.041, 0.038, "818682")
        # Binding tape and stitches along the rolled front canvas seam.
        for row in (0.733, -0.656):
            for k in range(5):

                def point(j, i=i, row=row):
                    a = i * j / 5
                    return (0.554 * a, row, ten.CANOPY_HEIGHT - 0.121 * a * a)

                v.beam(point(k), point(k + 1), 0.014, 0.021, "3f493b")
    batches.part("tailgate")
    for k in range(3):
        v.box(0, -1.289, 0.638 + 0.073 * k, 0.93, 0.016, 0.013, ten.NAVY)
    for i in (-1, 1):
        v.box(0.396 * i, -1.296, 0.72, 0.044, 0.019, 0.199, "848989")
        v.box(0.396 * i, -1.307, 0.716, 0.058, 0.021, 0.081, "192545")
        v.box(0.199 * i, -1.304, 0.717, 0.204, 0.01, 0.033, "f4d49a")
    batches.part("brake")
    for i in (-1, 1):
        v.box(0.409 * i, -1.282, 0.506, 0.123, 0.015, 0.07, "bc3729")
    batches.part("steering")
    # Rounded speedometer housing at the true handlebar pivot.
    v.shell(
        "222833",
        (1.026, 0.666, 0.128, 0.086),
        (1.127, 0.678, 0.205, 0.134),
        (1.147, 0.678, 0.193, 0.113),
    )
    for i in (-1, 1):
        v.box(0.222 * i, 0.646, 1.102, 0.059, 0.091, 0.084, "3d444a")
        v.box(
            0.219 * i, 0.599, 1.1, 0.021, 0.008, 0.019, "d4523d" if i > 0 else "d6c366"
        )
        v.beam(
            (0.225 * i, 0.688, 1.109),
            (0.363 * i, 0.731, 1.104),
            0.014,
            0.014,
            ten.STEEL,
        )
        v.beam(
            (0.231 * i, 0.654, 1.122), (0.327 * i, 0.688, 1.289), 0.011, 0.011, "2a3337"
        )
        v.box(0.357 * i, 0.686, 1.302, 0.104, 0.034, 0.065, "2b3438")
        v.box(0.357 * i, 0.665, 1.302, 0.094, 0.011, 0.055, "849bad")
        for j in range(5):
            v.box((0.308 + j * 0.016) * i, 0.642, 1.104, 0.003, 0.073, 0.066, "282c31")
        # Link the fork to the lamp and add two amber reflectors.
        v.beam(
            (0.077 * i, 0.731, 0.863),
            (0.078 * i, 0.763, 0.917),
            0.026,
            0.024,
            ten.STEEL,
        )
        v.box(0.146 * i, 0.748, 0.884, 0.046, 0.073, 0.036, "f6a638")


class CloseUp(ten.Parked):
    """Higher resolution tyres, inset hub caps and valve stems, same contact axes."""

    def spoke_wheel(self, y, r, width, detail=True, motor=False):
        self.tyre(0, y, r, width, True)

    def wheel(self, x, y, radius, width):
        self.tyre(x, y, radius, width, False)

    def tyre(self, x, y, r, width, front):
        n = 40

        def ring(u, k):
            return [
                self.at(
                    x + width * u,
                    y + r * k * cos(j * tau / n),
                    r + r * k * sin(j * tau / n),
                )
                for j in range(n)
            ]

        def strip(a, b, col):
            self.scene.mesh(
                a + b, [(j, (j + 1) % n, n + (j + 1) % n, n + j) for j in range(n)], col
            )

        edge = 0.53 if front else 0.55
        strip(ring(-0.15, 1), ring(0.15, 1), "1c1e23")
        for i in (-1, 1):
            old = ring(0.15 * i, 1)
            section = [
                (0.20, 0.985, "11151a"),
                (0.23, 0.999, "262932"),
                (0.35, 0.988, "20232a"),
                (0.44, 0.953, "191c21"),
                (0.465, 0.897, "21242a"),
                (0.46, 0.87, "1b1e25"),
                (0.47, 0.858, "34373b"),
                (0.455, 0.837, "1b1e25"),
                (0.43, 0.723 if front else 0.604, "26282f"),
                (0.448, 0.704 if front else 0.575, ten.STEEL),
                (0.356, 0.656 if front else 0.537, "737880"),
            ]
            if not front:
                section.extend(
                    [
                        (0.38, 0.476, "343d4d"),
                        (0.44, 0.423, "879099"),
                        (0.44, 0.255, "939ea9"),
                        (0.51, 0.217, ten.STEEL),
                        (edge, 0.171, "252c34"),
                    ]
                )
            for w, k, col in section:
                a = ring(w * i, k)
                strip(old, a, col) if i > 0 else strip(a, old, col)
                old = a
            if front:
                if i > 0:
                    strip(old, ring(-0.356, 0.656), "545b63")
                old = ring(edge * i, 0.204)
                if i > 0:
                    strip(ring(-edge, 0.204), old, "404950")
            self.scene.mesh(old, [tuple(range(n))[::i]], "76828b")
            if not front:
                for j in range(5):
                    a = j * tau / 5
                    self.box(
                        x + 0.46 * width * i,
                        y + 0.092 * cos(a),
                        r + 0.092 * sin(a),
                        0.008,
                        0.019,
                        0.019,
                        "3d4651",
                    )
        if front:
            for j in range(5):
                a = j * tau / 5
                self.beam(
                    (0, y, r),
                    (0, y + 0.68 * r * cos(a), r + 0.68 * r * sin(a)),
                    0.017,
                    0.024,
                    "848e95",
                )
        for j in range(28):
            a = (j + 0.5) * tau / 28
            self.box(
                x + (-1 if x < 0 else 1) * width * 0.463,
                y + 0.808 * r * cos(a),
                r + 0.808 * r * sin(a),
                0.002,
                0.009,
                0.012,
                "383b40",
            )
        if front:
            self.beam((0, y, r * 0.35), (0, y, r * 0.42), 0.009, 0.009, "111416")


def model(near):
    batch = Carrier()
    vehicle = (CloseUp if near else ten.Parked)(batch, 0, 0, 0, floor=0)
    ten.trike(vehicle, batch.part)
    if batch.panels != 10:
        raise ValueError("Unverified canopy winding")
    details(vehicle, batch)
    groups = {k: batch.groups[k] for k in HUB}
    assert set(groups) == set(batch.groups)
    parent = {
        k: ("steering" if k in ("front", "headlamp") else "frame")
        for k in groups
        if k != "frame"
    }
    names = {
        "frame": "Frame",
        "steering": "Steering",
        "front": "FrontWheel",
        "headlamp": "VehicleHeadlamp",
        "tailgate": "CargoTailgate",
        "brake": "VehicleStop",
    }

    def pivot(k):
        return HUB[k] if k == "frame" else chassis(HUB[k])

    raw, stats = pack_vehicle(
        groups, pivot, "Huashan 9 / canopy", parents=parent, names=names
    )
    blob = pinned(gzip.compress(raw, compresslevel=8, mtime=0))
    parts = {}
    for name, (p, *_) in groups.items():
        lo = [round(min(row), 7) for row in zip(*p)]
        hi = [round(max(row), 7) for row in zip(*p)]
        parts[names.get(name, name)] = {
            "pivot": pivot(name),
            "box": {
                "min": lo,
                "max": hi,
                "size": [round(b - a, 7) for a, b in zip(lo, hi)],
            },
        }
    lo, hi = (
        [op(r["box"][key][i] for r in parts.values()) for i in range(3)]
        for op, key in ((min, "min"), (max, "max"))
    )
    size = [round(b - a, 6) for a, b in zip(lo, hi)]
    offset = [round((a + b) / 2, 6) for a, b in zip(lo, hi)]
    assert abs(lo[1]) < 0.000001 and offset[0] == offset[2] == 0
    for key in ("FrontWheel", "wheelRL", "wheelRR"):
        assert abs(parts[key]["box"]["min"][1]) < 1e-6
    return blob, dict(
        **stats, parts=parts, size=size, offset=offset, sha256=sha256(blob).hexdigest()
    )


def bake():
    blob, meta = model(False)
    near, high = model(True)
    assert meta["size"] == high["size"]
    for name, part in high["parts"].items():
        assert part["pivot"] == meta["parts"][name]["pivot"]
        if name in ("FrontWheel", "wheelRL", "wheelRR"):
            assert part["box"] == meta["parts"][name]["box"]
    dy, dz = BAR[1] - FRONT[1], BAR[2] - FRONT[2]
    axis = [0, round(dy / hypot(dy, dz), 8), round(dz / hypot(dy, dz), 8)]
    axles = {
        "frontHub": chassis(FRONT),
        "rearHub": chassis(REAR),
        "wheelRadius": REAR[1],
        "frontRadius": FRONT[1],
    }
    spec = dict(
        offset=meta["offset"],
        **axles,
        steeringPivot=chassis(BAR),
        steeringAxis=axis,
        seat=chassis([0, 0.825, -0.22]),
        grip=chassis([0.329, 1.104, -0.642]),
        foot=chassis([0.192, 0.295, -0.438]),
        wheelbase=round(REAR[2] - FRONT[2], 6),
        maxSpeed=6.35,
        cabin={
            "eye": chassis([0, 1.523, -0.302]),
            "entry": [chassis([sign * 0.994, 0, -0.279]) for sign in (-1, 1)],
            "steps": [chassis([0.337, 0.294, -0.369])],
            # Each collision strip spans two of the ten fabric facets.
            # The extra skin includes the curved cross bars underneath.
            "canopy": {
                "front": chassis([0, 0, -0.733])[2],
                "rear": chassis([0, 0, 0.656])[2],
                "skin": 0.03,
                "profile": [
                    [
                        round(0.554 * i / 5, 6),
                        round(ten.CANOPY_HEIGHT - 0.121 * (i / 5) ** 2, 6),
                    ]
                    for i in range(-5, 6, 2)
                ],
            },
            "track": 0.976,
            "steeringRatio": 1,
            "electricReduction": 8,
            "headlights": [chassis(LENS)],
            "loadHeight": 0.515,
            "dashboard": {
                "center": chassis([0, 1.149, -0.678]),
                "size": [0.14, 0.069],
                "normal": [0, 1, 0],
            },
        },
        basket={
            "floor": chassis([0, 0.623, 0.644]),
            "base": [0.934, 1.164],
            "rim": [0.934, 1.164],
            "height": 0.212,
            "tailgate": True,
        },
    )
    inputs = {
        p: sha256((KIT / p).read_bytes()).hexdigest()
        for p in (
            "huashan_ten.py",
            "huashan_delivery.py",
            "huashan_scene.py",
            "truck_ride.py",
        )
    }
    meta.update(
        source="tools/gamekit/huashan_ten.py#trike",
        inputs=inputs,
        **axles,
        track=spec["cabin"]["track"],
        near={
            "asset": MODEL + "Near",
            "sha256": high["sha256"],
            "triangles": high["triangles"],
        },
        ride=spec,
    )
    return {
        Path("public/models/" + MODEL + ".glb.gz"): blob,
        Path("public/models/" + MODEL + "Near.glb.gz"): near,
        Path("content/vehicles/" + MODEL + ".json"): (
            json.dumps(meta, indent=2, allow_nan=False) + "\n"
        ).encode(),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    for path, data in bake().items():
        if args.write:
            path.write_bytes(data)
        elif path.read_bytes() != data:
            raise ValueError("Rebuild " + str(path))
        print(path, len(data))
