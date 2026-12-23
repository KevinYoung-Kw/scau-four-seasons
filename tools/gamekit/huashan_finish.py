# SPDX-License-Identifier: MIT
"""Repeat the 12/13 exterior ceramic brick courses on the adjacent wings."""

import math
import struct
import zlib
from random import Random

from huashan_scene import tint

BRICK = "Huashan / red facing brick"
PAINT = {tint(s) for s in ("af6356", "b57a68", "b97d69", "ad7160")}
LAWN = "Huashan / turf"
TURF = {
    tint(s)
    for s in (
        "698843",
        "708f47",
        "74934b",
        "79974d",
        "7d994e",
        "729346",
        "759046",
        "799246",
        "7c9846",
    )
}
WHITE = tint("ffffff")
PAVING = "Huashan / arcade paving"
PAVERS = "c8bfa7"


MOSAIC = "Huashan / lakeside mosaic"
ASPHALT = "Huashan / asphalt"


def asphalt():
    """Small, neutral aggregate under the parking markings."""
    rng = Random(910)
    n = 256
    rows = bytearray()
    for y in range(n):
        rows.append(0)
        for x in range(n):
            grain = round(
                rng.triangular(-15, 21, -5) + 1.7 * math.sin(math.tau * (x - y) / 128)
            )
            rows.extend((68 + grain, 70 + grain, 77 + grain))
    return png(n, n, rows)


def mosaic():
    """Red bands on small ivory squares, from the courtyard photograph."""
    rng = Random(1112)
    n, pitch = 384, 16
    shade = [[rng.randint(-7, 7) for _ in range(n // pitch)] for _ in range(n // pitch)]
    rows = bytearray()
    for y in range(n):
        rows.append(0)
        for x in range(n):
            i, j = x // pitch, y // pitch
            u, v = x % pitch, y % pitch
            base = (186, 122, 112) if min(i, j) < 2 else (208, 199, 182)
            t = shade[j][i] + rng.randint(-6, 6)
            if not u or not v:
                t -= 62
            elif u == 1 or v == 1:
                t += 8
            elif max(u, v) == pitch - 1:
                t -= 15
            rows.extend(c + t for c in base)
    return png(n, n, rows)


def ceramic():
    # Native courtyard courses are 227 x 67 mm, with a 7 mm staggered joint.
    # Bake a repeatable albedo once. Do not require the private atlas shader.
    rng = Random(12013)
    width, height = 512, 304
    rows = bytearray()
    pigment = [[rng.uniform(0.921, 1.062) for _ in range(8)] for _ in range(16)]
    for y in range(height):
        rows.append(0)
        v = y % 19
        for x in range(width):
            u = (x + 32 * ((y // 19) % 2)) % 512
            edge = min(u % 64, 63 - u % 64, v, 18 - v)
            gain = pigment[y // 19][u // 64] * (
                1 + 0.019 * math.cos(x * 0.06 + y * 0.07)
            ) + rng.uniform(-0.031, 0.031)
            if edge == 0:
                base = (177, 139, 121)
                gain = 0.98 + rng.uniform(-0.021, 0.021)
            else:
                base = (190, 117, 102)
                if edge == 1:
                    gain *= 0.94 if v == 1 or u % 64 == 1 else 1.022
            rows.extend(round(c * gain) for c in base)

    return png(width, height, rows)


def paving():
    """Six by six 60 cm slabs, with a narrow flush joint and stone grain."""
    rng = Random(9126)
    pitch = 80
    n = 6 * pitch
    shade = [[rng.randint(-4, 4) for _ in range(6)] for _ in range(6)]
    rows = bytearray()
    for y in range(n):
        rows.append(0)
        for x in range(n):
            u, v = x % pitch, y % pitch
            t = shade[y // pitch][x // pitch] + rng.randint(-5, 5)
            if not u or not v:
                t -= 32
            elif min(u, v) == 1:
                t += 6
            elif max(u, v) == pitch - 1:
                t -= 7
            rows.extend((196 + t, 187 + t, 173 + t))
    return png(n, n, rows)


def grass():
    # Tileable broad patches and individual blades keep the bank continuous
    # across the half-metre ground triangles when seen from the doorway.
    n = 256
    rng = Random(11085)
    field = [0.0] * (n * n)
    for grid, amplitude in ((4, 10), (8, 7), (16, 6), (32, 4), (64, 6), (128, 6)):
        lattice = [rng.uniform(-amplitude, amplitude) for _ in range(grid * grid)]
        for y in range(n):
            i = y * grid // n
            a = i * grid
            b = ((i + 1) % grid) * grid
            fy = y * grid / n - i
            for x in range(n):
                u = x * grid / n
                j = int(u)
                k = (j + 1) % grid
                fx = u - j
                field[y * n + x] += (
                    (1 - fx) * lattice[a + j] + fx * lattice[a + k]
                ) * (1 - fy) + ((1 - fx) * lattice[b + j] + fx * lattice[b + k]) * fy
    rows = bytearray()
    for y in range(n):
        rows.append(0)
        for x in range(n):
            t = round(field[y * n + x] + rng.uniform(-14, 14))
            rows.extend((113 + t, 142 + t, 71 + t // 2))
    return png(n, n, rows)


def png(width, height, rows):
    def chunk(kind, data):
        return (
            struct.pack(">I", len(data))
            + kind
            + data
            + struct.pack(">I", zlib.crc32(kind + data))
        )

    head = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", head)
        + chunk(b"IDAT", zlib.compress(rows))
        + chunk(b"IEND", b"")
    )


def apply(doc, chunks):
    primitives = [m["primitives"][0] for m in doc["meshes"]]
    for name, pattern in (
        (BRICK, ceramic),
        (LAWN, grass),
        (PAVING, paving),
        (MOSAIC, mosaic),
        (ASPHALT, asphalt),
    ):
        refs = [
            p for p in primitives if doc["materials"][p["material"]].get("name") == name
        ]
        if not refs:
            raise ValueError(f"缺少表面 {name}")
        attach(doc, chunks, refs, pattern())


def attach(doc, chunks, refs, texture):
    def block(blob):
        doc["bufferViews"].append({"buffer": 0})
        chunks.append(blob)
        return len(chunks) - 1

    tex = len(doc.setdefault("textures", []))
    sampler = len(doc.setdefault("samplers", []))
    image = len(doc.setdefault("images", []))
    doc["samplers"].append(
        {"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}
    )
    doc["images"].append({"bufferView": block(texture), "mimeType": "image/png"})
    doc["textures"].append({"sampler": sampler, "source": image})
    for prim in refs:
        params = doc["materials"][prim["material"]]["pbrMetallicRoughness"]
        params["baseColorTexture"] = {"index": tex}
        attr = prim["attributes"]

        def data(name, attr=attr):
            return chunks[doc["accessors"][attr[name]]["bufferView"]]

        uv = bytearray()
        for (x, h, z), (nx, ny, nz) in zip(
            struct.iter_unpack("<3f", data("POSITION")),
            struct.iter_unpack("<3bx", data("NORMAL")),
        ):
            a, b = (z, h) if abs(nx) > abs(nz) else (x, h)
            if abs(ny) > 95:
                a, b = x, z
            material = doc["materials"][prim["material"]]["name"]
            if material == PAVING:
                uv.extend(struct.pack("<2f", (x + 978.1) / 3.6, (-z - 284.02) / 3.6))
            elif material == ASPHALT:
                uv.extend(struct.pack("<2f", (x + 1000) / 1.5, (z + 293) / 1.5))
            elif material == MOSAIC:
                uv.extend(struct.pack("<2f", (x + 1056) / 1.92, (-z - 340) / 1.92))
            elif material == LAWN:
                uv.extend(struct.pack("<2f", (x + 1000) * 0.38, (z - 0.31 * h) * 0.38))
            else:
                uv.extend(struct.pack("<2f", (a + 1000) / 1.816, -b / 1.072))
        attr["TEXCOORD_0"] = len(doc["accessors"])
        doc["accessors"].append(
            {
                "bufferView": block(uv),
                "componentType": 5126,
                "count": len(uv) // 8,
                "type": "VEC2",
            }
        )
