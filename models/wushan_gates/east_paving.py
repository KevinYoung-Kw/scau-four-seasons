# SPDX-License-Identifier: GPL-3.0-only
"""East forecourt. The crossing bands and octagonal imprint follow the exit footage.

One tile pitch includes its joint. The slab at the curb is a partial repeat.
The atlas is generated in memory, then packed into the project and full GLB.
"""

from math import cos, sin
from random import Random

PITCH = 0.2
REPEAT = 10
TILE = 128
GRID = 16
SIDE = TILE * GRID
MATERIAL = "e_plaza"
PART = "PlazaTiles"
NAMES = ("ash", "red", "ochre")


def tile_family(i, j):
    # The square at the centre and the red border are each two tiles wide.
    a, b = (abs(k % REPEAT + .5 - REPEAT / 2) for k in (i,j))
    if max(a, b) < 1:
        return 2
    if min(a, b) > 3:
        return 2 if (a > 4) != (b > 4) else 1
    return int(max(a, b) > 4)


def plaza(g):
    x0, y0, x1, y1 = 4.59, -9.98, 36.5, 24.0
    # Band centre along the kerb. The next field is aligned with the
    # outer cycle lane. Preserve the pitch even at cut boundary pieces.
    ox, oy = 4.59, -8.2
    rng = Random(68140)
    g.material("e_joint", "#504d48", 0.95)
    g.material(MATERIAL, "#ffffff", 0.79)
    g.box("Subbase", "e_joint", ((x0 + x1) * 0.5, (y0 + y1) * 0.5, 0.049), (x1 - x0, y1 - y0, 0.152))
    g.plaza_uv = uv = []
    count = [0, 0, 0]
    faces = [(8, 9, 10, 11)]
    for k in range(4):
        t = (k + 1) % 4
        faces.extend(((k, t, t + 4, k + 4), (k + 4, t + 4, t + 8, k + 8)))
    for j in range(-9, 161):
        bottom, top = max(y0, oy + j * PITCH), min(y1, oy + (j + 1) * PITCH)
        for i in range(160):
            left, right = max(x0, ox + i * PITCH), min(x1, ox + (i + 1) * PITCH)
            if min(right - left, top - bottom) < 0.01:
                continue
            x, y = (left + right) * 0.5, (bottom + top) * 0.5
            family = tile_family(i, j)
            count[family] += 1
            # Aged units and occasional replacements. Irregular patches
            # continue across red and grey areas without a repeating stain.
            shade = (
                0.43 * sin(x * 1.31 + 1.7 * cos(y * 1.03))
                + 0.32 * cos(y * 2.71 - 0.74 * x)
                + 0.25 * sin(y + 2.9 * x)
            )
            age = rng.random() * 0.62 + 0.19 - 0.22 * shade
            if x > 11.5 and y < -5:
                age += 0.21
            if 8.2 < x < 12.35 and -8.95 < y < -7.5:
                age += 0.12 + 0.08 * cos(x * 4)
            if rng.random() < 0.05:
                age = rng.random()
            start, n = ((0, 128), (128, 80), (208, 48))[family]
            patch = start + int(max(0.0, min(0.999, age)) * n)
            tx, ty = (patch % GRID) * TILE, (patch // GRID) * TILE
            joint = 0.0019 + rng.uniform(-0.00048, 0.00048)
            l, r = left + joint, right - joint
            b, t = bottom + joint, top - joint
            z = 0.12992 + rng.uniform(-0.00085, 0.00085)
            bevel = 0.00235 + rng.uniform(-0.0005, 0.0005)
            near = x < 17.4 and y < 9.0
            # Edge rings below the top use the dark part of the texture.
            verts = []
            for inset, h, pad in (
                [(0, 0.1248, 3), (0, z - bevel, 5), (bevel, z, 7)] if near else [(0, z, 6)]
            ):
                for u, v in ((0, 0), (1, 0), (1, 1), (0, 1)):
                    verts.append((r - inset if u else l + inset, t - inset if v else b + inset, h))
                    uv.append(
                        (
                            (tx + (TILE - pad if u else pad)) / SIDE,
                            (ty + (TILE - pad if v else pad)) / SIDE,
                        )
                    )
            g.mesh(PART, MATERIAL, verts, faces if near else [(0, 1, 2, 3)])
    g.plaza_stats = dict(
        pitch_m=PITCH, repeat=REPEAT, courses=2, units=sum(count), **dict(zip(NAMES, count))
    )


def atlas():
    """Synthesise cement paste, stone grains, pinholes and worn edges."""
    import numpy as np

    rng = np.random.default_rng(247896)

    def noise(step):
        # Interpolate value noise at the requested grain scale.
        a = rng.standard_normal((SIDE // step + 1, SIDE // step + 1), dtype=np.float32)
        pos = np.arange(SIDE, dtype=np.float32) / step
        lo = pos.astype(np.int32)
        f = pos - lo.astype(np.float32)
        f = f * f * (3 - 2 * f)
        m = a[lo, :] * (1 - f[:, None]) + a[lo + 1, :] * f[:, None]
        return m[:, lo] * (1 - f) + m[:, lo + 1] * f

    # Colour values are stored in the byte image's sRGB space.
    # Rows are sorted from cleaner to more weathered units within a family.
    colors = []
    for base, n in [((189, 187, 181), 128), ((145, 93, 89), 80), ((190, 158, 116), 48)]:
        for i in range(n):
            v = i / (n - 1) - 0.4
            colors.append(np.array(base, dtype=np.float32) * (1 - 0.36 * v) + rng.normal(0, 2.9, 3))
    colors = np.asarray(colors, dtype=np.float32).reshape(GRID, GRID, 3)
    fine = noise(1)
    chip = noise(2)
    grit = noise(4)
    sand = noise(8)
    patches = noise(32)
    v = np.arange(SIDE, dtype=np.float32) % TILE
    edge = np.minimum(v, TILE - 1 - v)
    distance = np.minimum(edge[None, :], edge[:, None])
    worn = np.clip((10.4 - distance + 1.6 * grit + 1.4 * sand) * 0.13, 0, 1)
    pits = np.clip((chip * 0.69 + grit * 0.5 + fine * 0.32 - 1.09) * 2, 0, 1)
    aggregate = np.clip((sand * 0.38 + grit * 0.74 + chip * 0.3 - 1.05) * 1.75, 0, 1)
    lime = np.clip((-grit * 0.56 - sand * 0.42 - fine * 0.28 - 0.82) * 1.7, 0, 1)
    patina = (
        1
        + 0.058 * patches
        + 0.05 * sand
        + 0.039 * grit
        + 0.04 * chip
        + 0.039 * fine
        - 0.53 * worn
        - 0.53 * pits
        - 0.35 * aggregate
        + 0.27 * lime
    )
    # Small pits and exposed aggregate also affect the surface normal.
    h = (
        0.041 * fine
        + 0.058 * chip
        + 0.072 * grit
        + 0.053 * sand
        - 0.31 * pits
        - 0.14 * aggregate
        - 0.46 * worn
    )
    # A small lozenge at the heart of every ash paver. Keep
    # the imprinted bed continuous across the two pairs of opposing seams.
    u = np.abs(v - (TILE - 1) * .5) / (TILE - 14)
    a, b = u[None, :], u[:, None]
    # The four radial chases leave the diamond at the cardinal points.
    stamp = np.minimum(np.abs(a+b-.112), np.where(a+b > .112,np.minimum(a,b),1.0))
    groove = np.clip(1 - stamp*60 + grit*.074, 0, 1)
    groove[8*TILE:, :] = 0
    patina *= 1 - .45*groove
    h -= 1.1*groove
    gy, gx = np.gradient(h)
    nrm = np.stack((-gx, -gy, np.ones_like(h)), axis=2)
    nrm *= 0.5 / np.sqrt(np.sum(nrm * nrm, axis=2, keepdims=True))
    nrm += 0.5
    color = colors.repeat(TILE, axis=0).repeat(TILE, axis=1)
    color *= patina[:, :, None] / 255
    return np.clip(color, 0, 1), nrm


def apply_surface(g, mesh, material):
    import bpy
    import numpy as np

    ids = np.empty(len(mesh.loops), dtype=np.int32)
    mesh.loops.foreach_get("vertex_index", ids)
    layer = mesh.uv_layers.new(name="PlazaUV")
    layer.uv.foreach_set("vector", np.asarray(g.plaza_uv, dtype=np.float32)[ids].ravel())
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    bs = nodes.get("Principled BSDF")

    def texture(label, array, linear, y):
        image = bpy.data.images.new(label, width=SIDE, height=SIDE, alpha=False, float_buffer=False)
        image.colorspace_settings.name = "Non-Color" if linear else "sRGB"
        pixels = np.ones((SIDE, SIDE, 4), dtype=np.float32)
        pixels[:, :, :3] = array
        image.pixels.foreach_set(pixels.ravel())
        image.update()
        image.pack()
        tex = nodes.new("ShaderNodeTexImage")
        tex.image = image
        tex.location = (-690, y)
        return tex.outputs["Color"]

    albedo, normal = atlas()
    links.new(texture("East-Pavers-Color", albedo, False, 245), bs.inputs["Base Color"])
    convert = nodes.new("ShaderNodeNormalMap")
    convert.location = (-320, -340)
    links.new(texture("East-Pavers-Normal", normal, True, -255), convert.inputs["Color"])
    links.new(convert.outputs["Normal"], bs.inputs["Normal"])
