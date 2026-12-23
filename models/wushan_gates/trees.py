# SPDX-License-Identifier: GPL-3.0-only
"""Procedural subtropical planting for the two gate studies. Units are metres.

The plant calls append wood to Geometry and keep leaves as reusable shoots.
No Blender dependency until plant() is called. Crown dimensions are nominal,
with slight individual variations at the outer tips.
"""

from math import cos, sin, tau, pi
from random import Random
from geometry import Geometry, sub, normal, cross


def _offset(p, a, d, dz):
    return p[0] + cos(a) * d, p[1] + sin(a) * d, p[2] + dz


def _mix(p, q, t):
    return tuple(x + (y - x) * t for x, y in zip(p, q))


def _sweep(g, label, mat, pts, radii, n=6, flute=0.0):
    """Taper along successive branch tangents without a twist at the zenith."""
    vs, fs = [], [tuple(reversed(range(n)))]
    direction = normal(sub(pts[1], pts[0]))
    v = (0.0, 1.0, 0.0) if abs(direction[1]) < 0.86 else (0.0, 0.0, 1.0)
    for i, (p, radius) in enumerate(zip(pts, radii)):
        d = normal(sub(pts[min(i + 1, len(pts) - 1)], pts[max(i - 1, 0)]))
        u = normal(cross(v, d))
        v = cross(d, u)
        for j in range(n):
            a = tau * j / n
            r = radius * (1.0 + flute * (sin(5 * a + 0.4 * i) * 0.70 + cos(3 * a - 0.22 * i) * 0.52))
            vs.append(tuple(p[k] + r * (cos(a) * u[k] + sin(a) * v[k]) for k in range(3)))
            if i:
                start = (i - 1) * n
                s, t = start + j, start + (j + 1) % n
                fs.append((s, t, t + n, s + n))
    fs.append(tuple(range(len(vs) - n, len(vs))))
    g.mesh(label, mat, vs, fs)


def _instance(g, species, variant, point, scale, rotation):
    if not hasattr(g, "crowns"):
        g.crowns = []
    g.crowns.append((species, variant, point, scale, rotation))


def _wood(g, x, y, z, h, r, seed, fig):
    rng = Random(seed)
    u = rng.uniform
    label = "Banyan" if fig else "Evergreen"
    bark = "bark"
    phi = u(0, tau)
    b = h * u(0.031, 0.040) if fig else h * u(0.015, 0.022)
    if fig and seed in (237, 276):
        b *= 0.56
    base = x, y, z - 0.035
    heel = _offset(base, phi, b * 0.09, 0.05 * h)
    bend = _offset(heel, phi, b * 0.51, h * (0.071 if fig else 0.116))
    crotch = _offset(bend, phi + u(-2, 2), b * 0.42, h * (0.061 if fig else 0.094))
    _sweep(
        g,
        label,
        bark,
        [base, heel, bend, crotch],
        [b * 1.55, b * 1.12, b, b * 0.8],
        16 if fig else 10,
        0.17 if fig else 0.075,
    )
    if getattr(g, "lot_trees", False):
        # Follow the centre line and taper so the painted band wraps the trunk.
        def ring_at(height):
            f = (height - .05*h) / (.116*h)
            return _mix(heel,bend,f), b*(1.12-.12*f)+.014
        p0,r0=ring_at(.695)
        p1,r1=ring_at(.821)
        _sweep(g,"Limewash","frost",[p0,p1],[r0,r1],10,.013)
    # The near-ground flanges are kept within the tree well.
    for j in range(10 if fig else 5):
        a = phi + j * 2.4
        t = _offset(bend, a + 0.28, 0.59 * b, 0.01 * h)
        f = _offset(heel, a, 1.02 * b, -0.007 * h)
        p = _offset(base, a + 0.11, 1.54 * b, 0.01 * h)
        q = _offset(base, a + u(-0.41, 0.41), u(2.1, 3.0) * b, 0.009)
        _sweep(
            g,
            label + "Roots",
            bark,
            [t, f, p, q],
            [0.33 * b, 0.41 * b, 0.29 * b, 0.06 * b],
            7 if fig else 5,
        )
    # Narrow braided aerial rootlets clinging to the near trunks.
    if fig and seed in (237, 276):
        for j in range(41):
            a = phi + j * 2.4
            end = _mix(bend, crotch, 0.61 + 0.36 * cos(2.11 * j))
            line = []
            for i in range(22):
                t = i / 21
                center = _mix(base, end, t)
                lean = 0.7 * sin(0.35 * j + 0.83 * t * pi)
                curl = max(0.0, (t - 0.62) / 0.38)
                pt = _offset(
                    center,
                    a + lean,
                    b * (1.41 - 0.28 * t + 0.131 * cos(14 * t + j)) * (1.0 - curl**2),
                    0.015,
                )
                line.append(pt)
            _sweep(
                g,
                "FigRootlets",
                bark,
                line,
                [b * (0.043 + 0.073 * abs(cos(2 * t * pi + j))) for t in [i / 21 for i in range(22)]],
                6,
            )
    # Low, spreading scaffold branches followed by successively higher leaders.
    n, forks = (8, 3) if fig else (5, 2)
    for i in range(n):
        a = phi + i * 2.4 + u(-0.19, 0.19)
        leader = i == n - 1
        start = _mix(bend, crotch, 0.44 + i * 0.55 / (n - 1))
        stem_r = b * (0.40 if fig else 0.48) * u(0.88, 1.2)
        level = 0.40 + 0.29 * i / (n - 1)
        span = (0.18 if leader else u(0.61, 0.82)) * r
        knee = _offset(start, a + u(-0.37, 0.37), span * 0.29, h * (0.076 if fig else 0.088))
        if fig and seed in (237, 276):
            # Keep scaffold limbs above the nameplate and the masonry.
            knee = _mix(start, knee, 0.68)
            knee = (knee[0], knee[1], knee[2] + 0.88)
        knuckle = _offset(knee, a + u(-0.37, 0.37), span * 0.27, h * (0.081 if fig else 0.078))
        tip = _offset(
            (x, y, z), a + u(-0.15, 0.15), span * 0.77, h * (0.748 if leader else max(0.48, level))
        )
        _sweep(
            g,
            label,
            bark,
            [start, knee, knuckle, tip],
            [stem_r * 1.3, stem_r, 0.69 * stem_r, 0.37 * stem_r],
            9 if fig else 6,
            0.075,
        )
        if fig:
            # Columnar aerial roots fuse into the fluted base of older figs.
            if i < 5:
                root = _offset(knee, a - 0.1, -0.09 * b, 0)
                toe = _offset(base, a + 0.31, b * u(1.1, 2.0), 0.03)
                neck = _offset(_mix(toe, root, 0.64), a + 0.77, 0.17 * b, 0)
                twist = _offset(_mix(toe, root, 0.23), a - 0.77, 0.17 * b, 0)
                if seed in (237, 276):
                    # Older, fused roots cling to the trunk, with a short
                    # branch near the top. Reserve a clear strip for lettering.
                    toe = _offset(base, a, b * 1.34, 0.023)
                    twist = _offset(heel, a + 0.38, b * 0.95, 0)
                    neck = _offset(bend, a + 0.21, b * 1.02, 0.08)
                _sweep(
                    g,
                    "FigStruts",
                    bark,
                    [toe, twist, neck, root],
                    [b * 0.42, b * 0.30, b * 0.22, b * 0.30],
                    8,
                    0.13,
                )
                for k in range(2):
                    wire = [
                        _offset(p, a + k * 1.25 + j * 0.64, b * (0.24 if j else 0.37), 0)
                        for j, p in enumerate((toe, twist, neck, root))
                    ]
                    _sweep(g, "FigStruts", bark, wire, [b * 0.07, b * 0.09, b * 0.06, b * 0.08], 5)
            # Short tassels hang from the undersides of outer limbs in clusters.
            for j in range(2):
                s = _mix(knuckle, tip, u(0.23, 0.98))
                length = min(h * u(0.06, 0.19), max(0.08, s[2] - z - 2.65))
                for k in range(rng.randrange(4, 9)):
                    p = _offset(s, u(0, tau), u(0, stem_r * 0.33), 0)
                    q = _offset(p, a, u(-0.1, 0.1), -length * u(0.46, 1.05))
                    m = _offset(_mix(p, q, 0.44), a + 0.8, u(-0.04, 0.04), 0)
                    _sweep(g, "FigAerialRoots", bark, [p, m, q], [0.011, 0.007, 0.0025], 4)
        for j in range(forks):
            angle = a + (j - (forks - 1) * 0.5) * (0.61 if fig else 0.78) + u(-0.12, 0.12)
            source = _mix(knuckle, tip, 0.42 if j == 0 else 0.94)
            rad = (0.13 + 0.18 * j if leader else u(0.48, 0.74)) * r
            elev = (0.775 if leader else max(0.49, level + 0.034)) + u(-0.022, 0.064)
            split = _offset((x, y, z), angle, rad * 0.91, h * elev)
            elbow = _offset(_mix(source, split, 0.54), angle + 1.53, u(-0.068, 0.068) * r, 0.015 * h)
            _sweep(
                g,
                label + "Limbs",
                bark,
                [source, elbow, split],
                [stem_r * 0.52, stem_r * 0.31, stem_r * 0.135],
                6 if fig else 5,
            )
            for k in range(3):
                direction = angle + (k - 1) * 1.73 + u(-0.42, 0.42)
                p = _offset(
                    split, direction, r * u(0.085, 0.18), (k - 1) * 0.042 * h + u(-0.03, 0.028) * h
                )
                p = p[0], p[1], min(p[2], z + 0.845 * h)
                _sweep(g, label + "Twigs", bark, [split, p], [stem_r * 0.17, 0.009], 4)
                width = r * u(0.285, 0.378) * (1 if fig else 1.11)
                # Foliage tips point outward, with the highest shoots a paler green.
                i_color = rng.choice([0, 0, 1, 1, 2]) if p[2] - z < 0.72 * h else rng.choice([1, 2, 2])
                _instance(
                    g,
                    "leaves",
                    i_color + 3 * rng.randrange(3),
                    p,
                    (width, width * u(0.84, 1.08), h * u(0.132, 0.176)),
                    (u(-0.18, 0.18), u(-0.19, 0.2), direction),
                )


def banyan(g, x, y, z, h, r, seed):
    _wood(g, x, y, z, h, r, seed, True)


def tree(g, x, y, z, h, r, seed):
    _wood(g, x, y, z, h, r, seed, False)


def shrub(g, x, y, z, h, r, seed, flowers=False):
    rng = Random(seed)
    u = rng.uniform
    for j in range(4):
        a = seed + j * 2.4
        p = _offset((x, y, z), a, r * (0.35 if j else 0.05), h * (0.195 if j else 0.43))
        _sweep(g, "ShrubStems", "bark", [(x, y, z - 0.012), p], [h * 0.026, h * 0.012], 4)
        size = u(0.51, 0.69) * r
        species = "azalea" if flowers and j != 2 else "hedge"
        _instance(
            g,
            species,
            rng.randrange(3),
            p,
            (size, size * u(0.85, 1.08), h * u(0.59, 0.76) if j else h * u(0.50, 0.62)),
            (u(-0.14, 0.14), u(-0.18, 0.22), a),
        )


def palm(g, x, y, z, h, r, seed):
    rng = Random(seed)
    u = rng.uniform
    trunk = g.material("palm_silver", "#898477", 0.82)
    ring = g.material("palm_ring", "#696655", 0.78)
    sheath = g.material("palm_shaft", "#677f32", 0.56)
    az = u(0, tau)
    b = max(0.095, min(0.235, h * u(0.015, 0.023)))
    height = h - min(0.52 * h, 0.694 * r)

    def pt(t):
        return _offset((x, y, z - 0.018), az, sin(t * pi * 0.66) * b * 1.62, height * t)

    _sweep(
        g,
        "RoyalPalm",
        trunk,
        [pt(q) for q in [0, 0.036, 0.15, 0.47, 0.68, 0.815, 0.89]],
        [b * 1.59, b * 1.29, b, b * 0.82, b * 0.96, b * 0.83, b * 0.68],
        12,
    )
    _sweep(
        g,
        "PalmCrownshaft",
        sheath,
        [pt(q) for q in [0.884, 0.90, 0.946, 1]],
        [b * 0.685, b * 0.79, b * 0.78, b * 0.38],
        12,
    )
    for j in range(30):
        t = 0.045 + j * 0.028
        c = pt(t)
        radius = b * (
            1.314 - (t - 0.036) * 0.29 / 0.114
            if t < 0.15
            else 1.027 - 0.18 * (t - 0.15) / 0.32
            if t < 0.47
            else 0.845 + 0.14 * (t - 0.47) / 0.21
            if t < 0.68
            else 0.981 - 0.13 * (t - 0.68) / 0.135
            if t < 0.815
            else 0.855 - 0.15 * (t - 0.815) / 0.075
        )
        _sweep(g, "PalmScars", ring, [c, (c[0], c[1], c[2] + 0.018)], [radius, radius], 10)
    for j in range(19):
        group = 0 if j < 6 else 1 if j < 14 else 2
        length = r * u(0.90, 1.03)
        a = az + j * 2.4 + u(-0.14, 0.14)
        origin = pt(0.982 + 0.001 * j)
        _instance(
            g,
            "frond",
            group + 3 * (j % 2),
            origin,
            (length, length, min(length, 0.72 * h)),
            (u(-0.19, 0.19), u(-0.074, 0.08), a),
        )


# Shared shoot library. Axes and radii are relative to a single crown tuft.
_greens = (
    ("#1c3f25", "#34592b", "#55743a", "#79983e"),
    ("#204326", "#41612b", "#628539", "#91a846"),
    ("#274622", "#50712d", "#779637", "#a9b44b"),
)


def _spray(kind, variant):
    g = Geometry()
    hedge = kind in ("azalea", "hedge")
    rng = Random(331 * variant + (17 if hedge else 7))
    u = rng.uniform
    palette = _greens[variant % 3]
    shoot = g.material("Foliage_Stem", "#625537", 0.78)
    green = [g.material("Foliage_" + v[1:], v, 0.57) for v in palette]
    if kind == "azalea":
        petals = [g.material("Foliage_" + v[1:], v, 0.59) for v in ("#c62169", "#fa539d", "#fc87ba")]
        pollen = g.material("Foliage_Pollen", "#ffedaf", 0.52)
    origin = (0, 0, 0)
    for j in range(10):
        a = j * 2.4 + u(-0.44, 0.44)
        wide = j < 7
        tip = _offset(
            origin,
            a,
            u(0.46, 0.77) if wide else u(0.11, 0.39),
            u(0.09, 0.52) if wide else u(0.57, 0.88),
        )
        elbow = _offset(_mix(origin, tip, 0.48), a + 1.57, u(-0.10, 0.10), u(0.01, 0.15))
        _sweep(g, "Shoot", shoot, [origin, elbow, tip], [0.014, 0.008, 0.003], 4)
        for k in range(4):
            node = _mix(elbow, tip, (k + 0.4) / 3.5)
            ang = a + (-1 if k % 2 else 1) * u(0.62, 1.39)
            q = _offset(node, ang, u(0.165, 0.28), u(-0.14, 0.17))
            _sweep(g, "Shoot", shoot, [node, q], [0.0045, 0.0025], 3)
            for l in range(7):
                root = _mix(node, q, (l + 0.58) / 7)
                az = ang + (-1 if l % 2 else 1) * u(0.22, 1.71)
                length = u(0.145, 0.305)
                w = length * u(0.18, 0.36)
                apex = _offset(root, az, length, u(-0.15, 0.16))
                mid = _mix(root, apex, u(0.36, 0.54))
                left = _offset(mid, az + pi * 0.5, w, u(-0.055, 0.052))
                right = _offset(mid, az - pi * 0.5, w, u(-0.055, 0.052))
                ridge = mid[0], mid[1], mid[2] + 0.034
                color = rng.choice([0, 0, 1, 1, 1, 2, 2, 3] if k < 3 else [1, 2, 2, 2, 3, 3])
                g.mesh(
                    "Leaf",
                    green[color],
                    [root, right, apex, left, ridge],
                    [(0, 1, 4), (4, 1, 2), (4, 2, 3), (0, 4, 3)],
                )
            if kind == "azalea" and k in (2, 3) and rng.random() > 0.25:
                for s in range(3):
                    az = ang + s * tau / 3
                    bud = _offset(q, az, 0.085, 0.05)
                    _sweep(g, "Pedicel", shoot, [q, bud], [0.009, 0.006], 3)
                    for m in range(3):
                        angle = ang + m * tau / 3
                        core = _offset(bud, angle, 0.046, 0.068)
                        top = _offset(bud, angle, 0.099, 0.107)
                        u1 = _offset(core, angle - pi * 0.5, 0.054, -0.014)
                        u2 = _offset(core, angle + pi * 0.5, 0.054, -0.014)
                        g.mesh(
                            "Bracts",
                            rng.choice(petals),
                            [bud, u1, top, u2, core],
                            [(0, 1, 4), (4, 1, 2), (4, 2, 3), (0, 4, 3)],
                        )
                    g.mesh(
                        "Pollen",
                        pollen,
                        [_offset(bud, i * tau / 3, 0.02, 0.068) for i in range(3)],
                        [(0, 1, 2)],
                    )
    return g


def _frond(v):
    g = Geometry()
    grade = v % 3
    rng = Random(321 + 51 * v)
    u = rng.uniform
    green = [
        g.material("Foliage_" + c[1:], c, 0.49)
        for c in ("#324623", "#465d22", "#65832b", "#8e9d30", "#acb349")
    ]
    tform = ((0.85, 0.43, -1.04), (0.974, 0.82, -0.88), (0.636, 1.31, -0.73))[grade]

    def p(t):
        sx, a, b = tform
        return sx * t, (0.068 if v >= 3 else -0.075) * sin(t * 2.73), a * t + b * t * t

    _sweep(
        g,
        "PalmRib",
        green[grade + 1],
        [p(i / 14) for i in range(15)],
        [0.015 - 0.013 * (i / 14) for i in range(15)],
        5,
    )
    for s in (-1, 1):
        for i in range(38):
            t = (i + 0.28) * 0.023 + 0.108 + (s + 1) * 0.003
            root = p(t)
            l = u(0.135, 0.21) * sin(pi * (t - 0.062)) ** 0.51 + 0.029
            pitch = u(0.04, 0.14)
            w = u(0.010, 0.017)
            vs = []
            for q in [0, 0.36, 0.69, 1]:
                mid = (
                    root[0] + q * pitch,
                    root[1] + q * s * l,
                    root[2] + l * (0.25 * q - 0.97 * q * q),
                )
                width = w * (0.41 if q == 0 else 0.045 if q == 1 else 1)
                vs += [(mid[0] + side * width * s, mid[1], mid[2] + side * 0.003) for side in (-1, 1)]
            g.mesh(
                "PalmLeaflet",
                green[rng.choice([grade, grade + 1, grade + 1, grade + 2])],
                vs,
                [(j, j + 1, j + 3, j + 2) for j in (0, 2, 4)],
            )
    return g


def _mesh(kind, variant, mats):
    import bpy
    from materials import material

    g = _frond(variant) if kind == "frond" else _spray(kind, variant)
    vs, fs, indices, names = [], [], [], []
    for (_, key), (verts, faces) in g.buffers.items():
        if key not in names:
            names.append(key)
        base = len(vs)
        vs.extend(verts)
        fs.extend(tuple(i + base for i in face) for face in faces)
        indices.extend([names.index(key)] * len(faces))
    mesh = bpy.data.meshes.new("SCAU." + kind + ".%02d" % variant)
    mesh.from_pydata(vs, [], fs)
    mesh.update()
    if mesh.validate(verbose=False):
        raise ValueError("Invalid shoot mesh " + mesh.name)
    for name in names:
        if name not in mats:
            mats[name] = material(name, g.colors)
        mesh.materials.append(mats[name])
    mesh.polygons.foreach_set("material_index", indices)
    return mesh


def plant(parent, crowns, mats):
    """Link unique meshes once, instance their leaf sprays, return object count."""
    import bpy

    groups = {}
    collection = parent.users_collection[0]
    for species, index, pos, scale, rot in crowns:
        key = (species, index)
        if key not in groups:
            groups[key] = _mesh(species, index, mats)
        ob = bpy.data.objects.new("Canopy." + species + ".%02d" % index, groups[key])
        collection.objects.link(ob)
        ob.parent = parent
        ob.location = pos
        ob.rotation_euler = rot
        ob.scale = scale
    return len(crowns)
