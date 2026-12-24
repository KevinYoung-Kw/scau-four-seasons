# SPDX-License-Identifier: MIT
"""Compile the loading-bay truck to the campus game's native vehicle rig, in metres."""

import gzip
import json
import struct
from collections import defaultdict
from functools import lru_cache
from math import cos, sin
from pathlib import Path

from huashan_delivery import (
    BOX,
    DECK,
    FRONT,
    LENGTH,
    PARK,
    REAR,
    TOP,
    TYRE,
    UNDERSIDE,
    WIDTH,
    YAW,
    Vehicle,
    cargo,
)
from huashan_scene import Scene, cross, difference, unit
from runtime import sha

ID = "fleet.parcel42"
MODEL = "hsparcel42"
NAME = "蓝色厢式轻卡"
CENTRE = LENGTH / 2 - 0.11
STEERING = (-0.465, 5.203, 1.444)
HINGE = (0.925, 5.478, 1.115)
SWING = 1.04
DASH = (-0.465, 5.558, 1.533)
PARKING = [PARK[0] - sin(YAW) * CENTRE, PARK[2], -PARK[1] - cos(YAW) * CENTRE]


def xyz(x, y, z):
    return [x, z, round(CENTRE - y, 6)]


def parked(x, y):
    return (
        PARK[0] + x * cos(YAW) - y * sin(YAW),
        PARK[1] + x * sin(YAW) + y * cos(YAW),
    )


def check():
    if not (0 < REAR < BOX < FRONT < LENGTH and 2 * TYRE < UNDERSIDE < DECK < TOP):
        raise ValueError("轻卡轮轴位置或货厢高度错误")
    if (
        abs(FRONT - REAR - 3.365) > 1e-7
        or abs(LENGTH - 5.995) > 1e-7
        or abs(BOX - 4.20) > 1e-7
    ):
        raise ValueError("轻卡外形与 4.2 米厢车规格不符")


@lru_cache(None)
def finish(rgb):
    r, g, b = bytes.fromhex(rgb.lstrip("#"))

    def linear(value):
        v = value / 255
        return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4

    if b > 1.38 * r and b > 1.18 * g and b > 77:
        rough, metal = 0.273, 0.415
    elif max(r, g, b) < 54:
        rough, metal = 0.81, 0.03
    elif abs(r - b) < 24 and min(r, b) > 94:
        rough, metal = 0.28, 0.76
    else:
        rough, metal = 0.52, 0.093
    return struct.pack(
        "<6H",
        *(round(f * 65535) for f in (linear(r), linear(g), linear(b), 1, rough, metal)),
    )


class Batches:
    box, beam, cylinder = Scene.box, Scene.beam, Scene.cylinder
    convert, paint = staticmethod(xyz), staticmethod(finish)

    def __init__(self):
        self.groups = defaultdict(
            lambda: ([], bytearray(), bytearray(), bytearray(), [])
        )
        self.active = "body"

    def mesh(self, vertices, faces, color):
        positions, normals, colors, materials, indices = self.groups[self.active]
        tint = self.paint(color)
        for face in faces:
            a, b, c = (vertices[k] for k in face[:3])
            n = unit(cross(difference(b, a), difference(c, a)))
            if n == (0, 0, 0):
                continue
            start = len(positions)
            positions.extend(self.convert(*vertices[k]) for k in face)
            normals.extend(struct.pack("<3f", n[0], n[2], -n[1]) * len(face))
            colors.extend(tint[:8] * len(face))
            materials.extend(tint[8:] * len(face))
            for i in range(2, len(face)):
                indices.extend((start, start + i - 1, start + i))


class Truck(Vehicle):
    def __init__(self):
        super().__init__(Batches(), 0, 0, 0)

    def at(self, u, v, h):
        return u, v, h

    def part(self, name):
        self.scene.active = {
            "stop": "brake",
            "indicatorL": "signal",
            "indicatorR": "signal",
        }.get(name, name)


def build():
    import truck_cab
    import truck_chassis

    check()
    v = Truck()
    cargo(v)
    truck_chassis.build(v)
    v.part("body")
    truck_cab.build(v)
    return v.scene.groups


def pivot(name):
    s = -1 if name.endswith("L") else 1
    if name.startswith("wheel"):
        return (
            xyz(s * 0.857, FRONT, TYRE)
            if name[5] == "F"
            else xyz(s * 0.797, REAR, TYRE)
        )
    if name == "steering":
        return xyz(*STEERING)
    if name.startswith(("door", "glassDoor")):
        return xyz(s * HINGE[0], *HINGE[1:])
    if name == "headlamp":
        return xyz(0, 5.862, 1.017)
    return [0, 0, 0]


def compile_model():
    return pack_vehicle(build(), pivot, "Huashan 9 / parcel42")


def pack_vehicle(groups, origin, generator, *, parents=None, names=None):
    """Bake a hierarchy of rigid components. Author all pivots in vehicle metres."""
    doc = {
        "asset": {"version": "2.0", "generator": generator},
        "scene": 0,
        "scenes": [{"nodes": []}],
        "nodes": [],
        "meshes": [],
        "buffers": [{}],
        "bufferViews": [],
        "accessors": [],
        "materials": [],
    }
    data = bytearray()

    def array(values, kind, dim, count, **kwargs):
        i = len(doc["accessors"])
        doc["accessors"].append(
            dict(bufferView=i, componentType=kind, type=dim, count=count, **kwargs)
        )
        doc["bufferViews"].append(
            {"buffer": 0, "byteOffset": len(data), "byteLength": len(values)}
        )
        data.extend(values)
        data.extend(bytes(-len(data) % 4))
        return i

    total = 0
    keys = list(groups)
    for i, (name, (pos, norm, tint, pbr, idx)) in enumerate(groups.items()):
        center = origin(name)
        extras = {"ws_part": name, "ws_finish": "enamel-1"}
        if name.startswith(("door", "glassDoor")):
            side = -1 if name.endswith("L") else 1
            extras["ws_door"] = {"side": side, "travel": [0, 0, 0], "yaw": side * SWING}
        parent = (parents or {}).get(name)
        translation = center
        if parent is not None:
            host = keys.index(parent)
            if host >= i:
                raise ValueError("Export the parent before " + name)
            doc["nodes"][host].setdefault("children", []).append(i)
            translation = [round(a - b, 7) for a, b in zip(center, origin(parent))]
        else:
            doc["scenes"][0]["nodes"].append(i)
        doc["nodes"].append(
            {
                "name": (names or {}).get(name, name),
                "mesh": i,
                "translation": translation,
                "extras": extras,
            }
        )
        coords = [difference(v, center) for v in pos]
        n = len(coords)
        points = b"".join(struct.pack("<3f", *p) for p in coords)
        attr = {
            "POSITION": array(
                points,
                5126,
                "VEC3",
                n,
                min=list(map(min, zip(*coords))),
                max=list(map(max, zip(*coords))),
            ),
            "NORMAL": array(norm, 5126, "VEC3", n),
            "COLOR_0": array(tint, 5123, "VEC4", n, normalized=True),
            "_WS_PBR": array(pbr, 5123, "VEC2", n, normalized=True),
        }
        fmt, kind = ("I", 5125) if n >= 65535 else ("H", 5123)
        index = array(struct.pack(f"<{len(idx)}{fmt}", *idx), kind, "SCALAR", len(idx))
        total += len(idx) // 3
        doc["meshes"].append(
            {
                "name": name,
                "primitives": [{"attributes": attr, "indices": index, "material": i}],
            }
        )
        mat = {"roughnessFactor": 0.37, "metallicFactor": 0.24}
        props = {"name": name, "doubleSided": True, "pbrMetallicRoughness": mat}
        if name.startswith("glass"):
            props["alphaMode"] = "BLEND"
            mat.update(
                baseColorFactor=[1, 1, 1, 0.165],
                roughnessFactor=0.1,
                metallicFactor=0.06,
            )
        lit = {
            "headlamp": [0.63, 0.62, 0.51],
            "brake": [0.76, 0.025, 0.006],
            "signal": [0.53, 0.185, 0.024],
            "instruments": [0.21, 0.265, 0.34],
        }
        if name in lit:
            props["emissiveFactor"] = lit[name]
        doc["materials"].append(props)
    doc["buffers"][0]["byteLength"] = len(data)
    raw = json.dumps(doc, allow_nan=False, separators=(",", ":")).encode()
    raw += b" " * (-len(raw) % 4)
    header = struct.pack(
        "<4sIII4s", b"glTF", 2, len(raw) + len(data) + 28, len(raw), b"JSON"
    )
    binary = header + raw + struct.pack("<I4s", len(data), b"BIN\0") + data
    return binary, {
        "nodes": i + 1,
        "instances": i + 1,
        "triangles": total,
        "rawBytes": len(binary),
    }


def entity(parking):
    seat = xyz(-0.465, 4.795, 1.164)
    cabin = {
        "track": 1.676,
        "steeringRatio": 12.5,
        "eye": xyz(-0.465, 4.849, 1.972),
        "entry": [
            xyz(sign * 1.56, y, 0) for y in (4.962, 5.18, 4.664) for sign in (-1, 1)
        ],
        "steps": [
            xyz(1.022, 5.429, 0.404),
            xyz(0.857, 5.399, 0.644),
            xyz(0.731, 5.215, 0.864),
        ],
        "headlights": [xyz(side * 0.74, 5.87, 1.017) for side in (-1, 1)],
        "door": {"hinge": xyz(*HINGE), "tip": xyz(0.93, 4.356, 1.115), "yaw": SWING},
        "tyres": [{"width": w, "outset": 0} for w in (0.218, 0.218, 0.39, 0.39)],
        "dashboard": {
            "center": xyz(*DASH),
            "size": [0.206, 0.088],
            "normal": [0, 0.28, 0.96],
        },
    }
    ride = {
        "seat": seat,
        "foot": xyz(-0.33, 5.299, 0.873),
        "grip": xyz(-0.274, STEERING[1], STEERING[2]),
        "frontHub": xyz(0, FRONT, TYRE),
        "rearHub": xyz(0, REAR, TYRE),
        "wheelRadius": TYRE,
        "wheelbase": round(FRONT - REAR, 6),
        "steeringAxis": [0, 0.8, 0.6],
        "steeringPivot": xyz(*STEERING),
        "maxSpeed": 12.5,
        "summon": True,
        "offset": [0, TOP / 2, 0],
        "parking": parking,
        "noRide": [],
        "cabin": cabin,
    }
    x, g, z = PARKING
    return {
        "id": ID,
        "name": NAME,
        "p": [x, g + TOP / 2, z],
        "yaw": YAW,
        "tags": ["auto"],
        "body": {"mode": "kinematic", "shape": "box", "size": [WIDTH, TOP, LENGTH]},
        "view": {
            "kind": "vehicle",
            "asset": MODEL,
            "offset": [0, -TOP / 2, 0],
            "badge": {"name": NAME, "category": "4.2 米厢式货车"},
        },
        "ride": ride,
    }


def install(world, campus, pending):
    if ID in world["index"] or MODEL in world["models"] or MODEL in campus["paths"]:
        raise ValueError("9 栋轻卡已经装配")
    raw, stats = compile_model()
    data = gzip.compress(raw, compresslevel=6, mtime=0)
    digest = sha(data)
    path = f"models/{MODEL}.glb.{digest[:12]}.gz"
    pending[path] = data
    campus["paths"][MODEL] = path
    world["models"][MODEL] = dict(
        path=f"models/{MODEL}.glb.gz", sha256=digest, bytes=len(data), **stats
    )
    parking = next(
        e["ride"]["parking"] for e in world["entities"] if e["id"] == "fleet.moped"
    )
    asset = "asset." + MODEL
    for key, pointer in [
        (ID, f"/entities/{len(world['entities'])}"),
        (asset, "/models/" + MODEL),
    ]:
        world["index"][key] = {
            "pack": "campus.hsroads",
            "file": "tools/gamekit/truck_ride.py",
            "pointer": pointer,
        }
    world["refs"][asset] = [ID]
    world["entities"].append(entity(parking))


if __name__ == "__main__":
    import argparse

    cli = argparse.ArgumentParser(
        description="Export the rigged Huashan truck and ride data"
    )
    cli.add_argument("directory", type=Path)
    out = cli.parse_args().directory
    out.mkdir(parents=True, exist_ok=True)
    raw, stats = compile_model()
    with (out / (MODEL + ".glb")).open("xb") as file:
        file.write(raw)
    with (out / (MODEL + ".json")).open("x", encoding="utf-8") as file:
        json.dump(entity([]), file, indent=2, ensure_ascii=False)
    print(stats)
