# SPDX-License-Identifier: GPL-3.0-only
"""East entrance vehicle controls. Blender-space metres, +Z up.

Geometry is authored with both booms down and the accordion fully extended.
Each joint's origin is in world coordinates. A positive Blender Y rotation
lowers a bar pointing in +X. The two faces of each link share one pivot.

For t = fold in [0,1], add dx*t to world X for Xslide, Scissor and Wheel.
Apply the signed Y angle times scissor_fraction(t) on Scissor, or times t
on Wheel. No part is scaled. Reference photographs do not establish the
drive's internals, exact retraction ratio or individual fittings.
"""

from math import acos, cos, degrees, pi, sin

P0 = 0.932
P1 = 0.084
L = 1.110
BAYS = 9
START = -4.332
LINE = -1.467
CENTRE = 0.790
A0 = acos(P0 / L)
A1 = acos(P1 / L)
HALF_RISE = (L * L - P0 * P0) ** 0.5 * 0.5
HUB = 1.066

# These keys belong to the palette declared by east.build.
ALLOY, STEEL, DARK = "e_alu", "e_steel", "e_sash"
RUBBER, WHITE, RED = "e_rubber", "e_white_steel", "e_reflector"
AMBER, SCREEN, BLUE = "e_amber", "glass_e_screen", "e_blue_edge"


def scissor_fraction(t):
    """Angle interpolation for constant-length links and linear travel."""
    return (acos((P0 + (P1 - P0) * t) / L) - A0) / (A1 - A0)


def _drum(g, part, material, x, y, z, radius, depth, n=16):
    """Cylindrical fitting on an axle parallel to world Y."""
    g.rod(part, material, (x, y - depth * 0.5, z), (x, y + depth * 0.5, z), radius, n)


def _island(g):
    # Rounded traffic island. The lower kerb is inset from the arm sweeps.
    rim = [(0.32 * cos(i * pi / 16), 0.862 + 0.32 * sin(i * pi / 16)) for i in range(17)]
    rim += [(0.32 * cos(i * pi / 16), -0.390 + 0.32 * sin(i * pi / 16)) for i in range(16, 33)]
    for scale, low, high, material in (
        (1, 0.001, 0.123, "granite"),
        (0.986, 0.123, 0.144, AMBER),
        (0.890, 0.144, 0.155, "granite"),
    ):
        g.poly("Drive", material, [(scale * x, 0.236 + (y - 0.236) * scale) for x, y in rim], low, high)
    for side in (-1, 1):
        for i in range(4):
            g.box("Drive", RUBBER, (0.3205 * side, -0.31 + 0.356 * i, 0.073), (0.003, 0.157, 0.075))


def _boom(g, side, y):
    """One independently raised arm, gearbox, service door and tip rest."""
    fixed = "Drive"
    box, rod = g.box, g.rod
    letter = "L" if side < 0 else "R"
    arm = "DriveArm" + letter
    x, ya = 0.116 * side, y + side * 0.231
    cx = 0.057 * side
    g.joints[arm] = ((x, ya, HUB), "Y", -88.5 * side, "drive" + letter, 0.0)

    # Gasketed plinth, anchor bolts, twin seams and overhanging rain cap.
    for mat, z, size in (
        (RUBBER, 0.173, (0.416, 0.411, 0.036)),
        (DARK, 0.214, (0.389, 0.385, 0.046)),
        (WHITE, 0.715, (0.328, 0.326, 0.956)),
        (DARK, 1.203, (0.341, 0.339, 0.020)),
        (ALLOY, 1.235, (0.356, 0.354, 0.044)),
        (WHITE, 1.263, (0.340, 0.338, 0.012)),
    ):
        box(fixed, mat, (cx, y, z), size)
    for sx in (-1, 1):
        for sy in (-1, 1):
            bx, by = cx + 0.177 * sx, y + 0.175 * sy
            rod(fixed, STEEL, (bx, by, 0.237), (bx, by, 0.248), 0.012, 6)
        box(fixed, RED, (cx, y + sx * 0.165, 0.843), (0.318, 0.005, 0.055))
        box(fixed, DARK, (cx, y + sx * 0.1655, 0.523), (0.244, 0.006, 0.447))
        box(fixed, WHITE, (cx, y + sx * 0.170, 0.523), (0.230, 0.004, 0.434))
        _drum(g, fixed, DARK, cx + 0.074, y + sx * 0.175, 0.671, 0.016, 0.007, 12)
        for k in range(4):
            box(fixed, DARK, (cx, y + sx * 0.174, 0.365 + 0.029 * k), (0.166, 0.005, 0.009))
        for z in (0.359, 0.682):
            px, py = cx - 0.113, y + sx * 0.174
            rod(fixed, STEEL, (px, py, z), (px, py, z + 0.048), 0.006, 8)
    box(fixed, SCREEN, (cx + side * 0.165, y, 0.740), (0.007, 0.152, 0.109))
    for i in range(5):
        box(fixed, DARK, (cx + side * 0.165, y, 0.436 + 0.028 * i), (0.009, 0.196, 0.012))

    # Axle and bearing plate are stationary. Clamp, four fasteners, beam
    # and cushion rotate together on the outward side of the enclosure.
    for mat, d, r, thick in (
        (DARK, 0.174, 0.103, 0.023),
        (STEEL, 0.190, 0.084, 0.011),
        (DARK, 0.225, 0.044, 0.088),
    ):
        _drum(g, fixed, mat, x, y + side * d, HUB, r, thick, 24)

    def localbox(mat, distance, dz, size):
        box(arm, mat, (x + side * distance, ya, HUB + dz), size)

    # Continuous white alloy extrusion. Reflectors are thin face-mounted
    # panels, not nested solid boxes. Overall reach is 4.348 m from centre.
    localbox(WHITE, 2.062, 0, (4.252, 0.058, 0.105))
    localbox(RUBBER, 2.181, -0.0595, (4.016, 0.049, 0.014))
    localbox(ALLOY, 2.184, 0.055, (4.010, 0.047, 0.005))
    for j in range(9):
        d = 0.326 + 0.452 * j
        for face in (-1, 1):
            box(arm, RED, (x + side * d, ya + face * 0.030, HUB), (0.224, 0.0024, 0.105))
    localbox("glow_e_stop", 2.16, 0, (3.964, .066, .024))
    localbox(DARK, 4.210, 0, (0.044, 0.068, 0.125))
    localbox(RED, 4.159, 0, (0.061, 0.061, 0.108))
    localbox(DARK, 0.021, 0, (0.291, 0.064, 0.149))
    _drum(g, arm, STEEL, x, ya + side * 0.041, HUB, 0.068, 0.020, 24)
    _drum(g, arm, DARK, x, ya + side * 0.053, HUB, 0.029, 0.011, 20)
    for k in range(4):
        a = (k + 0.5) * pi / 2
        _drum(
            g, arm, WHITE, x + 0.049 * cos(a), ya + side * 0.054, HUB + 0.049 * sin(a), 0.008, 0.009, 6
        )

    # A rubber saddle just below the beam leaves the full swing path free.
    xx = side * 4.263
    box(fixed, DARK, (xx, ya, 0.015), (0.171, 0.181, 0.030))
    box(fixed, STEEL, (xx, ya, 0.480), (0.057, 0.057, 0.90))
    for z in (0.302, 0.563, 0.826):
        box(fixed, RED, (xx, ya, z), (0.061, 0.061, 0.105))
    box(fixed, DARK, (xx, ya, 0.954), (0.085, 0.154, 0.050))
    box(fixed, RUBBER, (xx, ya, 0.9875), (0.083, 0.118, 0.017))
    for sy in (-1, 1):
        box(fixed, DARK, (xx, ya + sy * 0.070, 1.012), (0.083, 0.014, 0.070))


def _wheels(g, index, x, travel, powered=False):
    """Pair of coaxial rolling tyres. Forks remain attached to the trolley."""
    r, lateral, width = (0.098, 0.290, 0.066) if powered else (0.069, 0.235, 0.044)
    part = "FoldRoll" + str(index)
    truck = "FoldFrame" + str(index)
    g.joints[part] = ((x, LINE, r), "Wheel", degrees(travel / r), "fold", 1.0, travel)
    for side in (-1, 1):
        yy = LINE + side * lateral
        _drum(g, part, RUBBER, x, yy, r, r, width, 24)
        _drum(g, part, STEEL, x, yy, r, r * 0.645, width + 0.004, 20)
        _drum(g, part, DARK, x, yy, r, r * 0.338, width + 0.008, 16)
        for k in range(5):
            a = k * (2 * pi / 5)
            _drum(
                g,
                part,
                DARK,
                x + 0.49 * r * cos(a),
                yy + side * (width * 0.5 + 0.003),
                r + 0.49 * r * sin(a),
                0.067 * r,
                0.003,
                8,
            )
        for sign in (-1, 1):
            fy = yy + sign * (width * 0.5 + 0.011)
            top = 0.228 if powered else 0.166
            g.box(truck, DARK, (x, fy, (r + top) * 0.5), (0.037, 0.009, top - r))
            _drum(g, truck, DARK, x, fy, r, 0.018, 0.009, 12)
        _drum(g, truck, STEEL, x, yy, r, 0.010, width + 0.045, 10)


def _frame(g, i):
    """Rigid U-frame, twin slotted pin guides and optional wheel bogie."""
    x = START + i * P0
    travel = i * (P1 - P0)
    part = "FoldFrame" + str(i) if i else "StainlessGate"
    if i:
        g.joints[part] = ((x, LINE, CENTRE), "Xslide", travel, "fold", 1.0)
    box, rod = g.box, g.rod
    for s in (-1, 1):
        y = LINE + s * 0.266
        box(part, STEEL, (x, y, 0.784), (0.045, 0.042, 1.272))
        for z in (0.364, 1.216):
            box(part, DARK, (x, y + s * 0.022, z), (0.017, 0.003, 0.312))
        box(part, DARK, (x, y, 0.179), (0.051, 0.051, 0.060))
        box(part, STEEL, (x, y, 1.410), (0.051, 0.051, 0.049))
        rod(part, STEEL, (x, y, 1.434), (x, y, 1.453), 0.021, 12)
        if not i:
            box(part, DARK, (x, y, 0.023), (0.123, 0.137, 0.046))
            box(part, STEEL, (x, y, 0.0975), (0.052, 0.058, 0.103))
    for z in (0.166, 1.410):
        rod(part, STEEL, (x, LINE - 0.262, z), (x, LINE + 0.262, z), 0.018, 12)
    if i and i % 2 == 0 and i < BAYS:
        _wheels(g, i, x, travel)


def _links(g, i):
    """Two mirrored X assemblies on independent parallel planes.

    The right endpoint owns each moving slider. The first bay supplies the
    left anchor sliders too. Shared pins follow the true vertical stroke
    without separate Z translation tracks.
    """
    x0 = START + i * P0
    xm = x0 + P0 * 0.5
    travel = (i + 0.5) * (P1 - P0)
    pivot = (xm, LINE, CENTRE)
    tie = "FoldAxle" + str(i)
    g.joints[tie] = (pivot, "Xslide", travel, "fold", 1.0)
    _drum(g, tie, DARK, xm, LINE, CENTRE, 0.013, 0.686, 12)
    for s in (-1, 1):
        _drum(g, tie, STEEL, xm, LINE + s * 0.348, CENTRE, 0.023, 0.012, 16)

    for rise, suffix in ((1, "A"), (-1, "B")):
        part = "FoldLink" + str(i) + suffix
        angle = -rise * degrees(A1 - A0)
        g.joints[part] = (pivot, "Scissor", angle, "fold", 1.0, travel)
        z0, z1 = CENTRE - rise * HALF_RISE, CENTRE + rise * HALF_RISE
        for side in (-1, 1):
            y = LINE + side * (0.302 if rise == 1 else 0.327)
            g.beam(part, ALLOY, (x0, y, z0), (x0 + P0, y, z1), 0.014, 0.034)
            # Concentric radiused ends. Pins pass both link depths, while
            # the visible crosshead remains registered to its sliding slot.
            for end, z in enumerate((z0, z1)):
                x = x0 + end * P0
                _drum(g, part, ALLOY, x, y, z, 0.017, 0.014, 12)
                if end or i == 0:
                    _drum(g, part, DARK, x, LINE + side * 0.309, z, 0.009, 0.060, 10)
                    _drum(g, part, DARK, x, LINE + side * 0.342, z, 0.014, 0.008, 12)


def _motor(g):
    """Travelling drive unit, hinged service panel and warning beacon."""
    part = "FoldFrame" + str(BAYS)
    x0 = START + BAYS * P0
    x = x0 + 0.161
    y = LINE
    box, rod = g.box, g.rod
    _wheels(g, BAYS, x, BAYS * (P1 - P0), True)
    for s in (-1, 1):
        for z in (0.265, 1.223):
            box(part, STEEL, (x0 + 0.032, y + s * 0.257, z), (0.048, 0.030, 0.046))
    box(part, DARK, (x, y, 0.760), (0.235, 0.670, 1.090))
    box(part, STEEL, (x, y, 0.227), (0.240, 0.709, 0.035))
    box(part, STEEL, (x, y, 1.323), (0.246, 0.704, 0.051))
    box(part, RUBBER, (x + 0.126, y, 0.759), (0.023, 0.641, 1.022))
    box(part, STEEL, (x + 0.139, y, 0.762), (0.008, 0.588, 0.943))
    box(part, RED, (x + 0.145, y, 0.542), (0.006, 0.512, 0.107))
    for side in (-1, 1):
        yy = y + side * 0.340
        box(part, STEEL, (x, yy, 0.760), (0.207, 0.014, 1.028))
        box(part, SCREEN, (x, yy + side * 0.009, 1.137), (0.151, 0.009, 0.193))
        for k in range(3):
            box(part, AMBER, (x - 0.041 + k * 0.041, yy + side * 0.015, 1.163), (0.021, 0.004, 0.018))
        box(part, RED, (x, yy + side * 0.009, 0.874), (0.155, 0.008, 0.220))
        for z in (0.815, 0.927):
            box(part, WHITE, (x, yy + side * 0.014, z), (0.157, 0.003, 0.032))
        for k in range(5):
            box(part, DARK, (x, yy + side * 0.009, 0.355 + 0.035 * k), (0.141, 0.006, 0.014))
        _drum(g, part, DARK, x + 0.042, yy + side * 0.011, 0.654, 0.014, 0.011, 12)
    for z, h, r, mat in (
        (1.348, 0.032, 0.062, DARK),
        (1.380, 0.072, 0.049, AMBER),
        (1.452, 0.009, 0.045, STEEL),
    ):
        rod(part, mat, (x, y, z), (x, y, z + h), r, 16)


def add_drive(g):
    """Add the two boom arms, island and articulated telescopic gate."""
    if not hasattr(g, "joints"):
        g.joints = {}
    _island(g)
    _boom(g, -1, -0.128)
    _boom(g, 1, 0.589)
    for i in range(BAYS + 1):
        _frame(g, i)
    for i in range(BAYS):
        _links(g, i)
    _motor(g)
