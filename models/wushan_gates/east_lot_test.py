# SPDX-License-Identifier: GPL-3.0-only
"""East gate parking layout and low-speed sedan sweep. Geometry only, no game save.

blender -b --factory-startup --disable-autoexec --python-exit-code 1 \
    -P models/wushan_gates/east_lot_test.py
"""

from math import atan, ceil, cos, degrees, pi, sin
from pathlib import Path
import sys

import bpy
import numpy as np
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
import east_cars
import east_parking as lot
import grounds
from geometry import Geometry

BAY = 6  # x=-30.15, between the two parked groups
RADIUS = 5.2  # rear axle centreline, metres
STEP = 0.02


def route(centre_offset):
    """South on the campus road, right into the apron, then left into a free bay."""
    x0, y0 = -2.15, 31.0
    x1, y1 = x0 - RADIUS, lot.AISLE + RADIUS
    tx, ty = lot.BAYS[BAY]
    x2, y2 = tx + RADIUS, lot.AISLE - RADIUS

    def samples(length):
        assert length > 0
        return np.linspace(0, length, ceil(length / STEP) + 1)

    for d in samples(y0 - y1):
        yield x0, y0 - d, -pi / 2
    for d in samples(pi * RADIUS / 2):
        t = d / RADIUS
        yield x1 + RADIUS * cos(t), y1 - RADIUS * sin(t), -pi / 2 - t
    for d in samples(x1 - x2):
        yield x1 - d, lot.AISLE, -pi
    for d in samples(pi * RADIUS / 2):
        t = d / RADIUS
        yield x2 - RADIUS * sin(t), y2 + RADIUS * cos(t), -pi + t
    for d in samples(y2 - ty - centre_offset):
        yield tx, y2 - d, -pi / 2


def site():
    """Generate actual kerbs, driveway, stops, raised shoulders and parking pad."""
    g = Geometry()
    grounds.palette(g)
    grounds.roadway(g, -10.0, 58.65)
    lot.parking(g)
    pavement, raised, low = [], [], []
    for (name, _), (vertices, faces) in g.buffers.items():
        if name in ("CampusRoad", "Driveway", "Lot"):
            pavement.append(BVHTree.FromPolygons(vertices, faces))
            continue
        # Use each face's box, including the top of every obstacle. Exclude
        # flush seams, paint and overhead fittings outside the car's height.
        for face in faces:
            v = [vertices[i] for i in face]
            z = [p[2] for p in v]
            if max(z) <= 0.015 or min(z) > 1.6:
                continue
            x, y, _ = zip(*v)
            if min(x) > 0 or max(x) < -34 or min(y) > 34 or max(y) < 4:
                continue
            boxes = low if name in ("LotStops", "LotStud") else raised
            boxes.append((min(x), min(y), max(x), max(y)))
    assert len(pavement) == 3 and raised and low
    return pavement, raised, low


def parked(raised):
    scene = bpy.context.scene
    root = bpy.data.objects.new("TestCars", None)
    scene.collection.objects.link(root)
    records = east_cars.place(scene.collection, root, lot.vehicles())
    bpy.context.view_layer.update()
    slots = [i for i, _, _ in lot.DISPLAY]
    assert len(slots) == len(set(slots)) and BAY not in slots
    for (index, kind, _), record in zip(lot.DISPLAY, records, strict=True):
        x, y = lot.BAYS[index]
        a, b = np.asarray(record["bounds_m"])
        assert kind == record["kind"]
        assert np.allclose((a[:2] + b[:2]) / 2, (x, y))
        assert np.all((b - a)[:2] < [lot.WIDTH, lot.DEPTH])
        assert abs(a[2] - lot.GROUND) < 1e-6
        raised.append((*a[:2], *b[:2]))
    return next(o.children[0] for o in root.children if o["model"] == "sedan")


def sweep(car, pavement, raised, low):
    # Use exact bounds from the library sedan, including its mirrors. The
    # axle measurements match engine/content/vehicles/sedan.json. Calculate
    # the rear axle relative to the silhouette centre from its actual tyres.
    parts = {name: xyz for name, xyz, *_ in east_cars._parts("sedan")}
    wheelbase, track = 2.785, 1.563
    points = np.vstack(list(parts.values()))
    centre_offset = wheelbase / 2 - (points[:, 2].min() + points[:, 2].max()) / 2
    inner = atan(wheelbase / (RADIUS - track / 2))
    assert inner < 0.725 and atan(wheelbase / RADIUS) < 0.618  # systems/steering.ts
    length, width, height = car.dimensions
    assert height < 1.6
    for end, z in (("F", -wheelbase / 2), ("R", wheelbase / 2)):
        for side, x in (("L", -track / 2), ("R", track / 2)):
            tyre = parts["wheel" + end + side]
            delta = tyre[:, (0, 2)] - [x, z]
            # The tyre sweep must stay inside the side mirror envelope.
            assert np.linalg.norm(delta, axis=1).max() < 0.36
            lateral, longitudinal = abs(delta).max(0)
            assert abs(x) + lateral + longitudinal * sin(inner) < width / 2
            assert abs(tyre[:, 1].min()) < 0.0001
    # Only the tyres reach the height of the rubber stops. Enclose each
    # steered wheel with a radius of 0.36 m, using full vehicle width.
    assert all(p[:, 1].min() > 0.12 for n, p in parts.items() if not n.startswith("wheel"))
    max_arm = ((length / 2 + centre_offset)**2 + (width / 2)**2)**0.5
    padding = STEP * (1 + max_arm / RADIUS)
    # A point can move by at most 'padding' between consecutive poses.
    # Separating axes for an oriented envelope against axis-aligned boxes.
    obstacles = []
    for boxes, offset, half_length in [
        (raised, centre_offset, length / 2),
        (low, wheelbase / 2, wheelbase / 2 + 0.36),
    ]:
        box = np.asarray(boxes)
        obstacles.append(((box[:, :2]+box[:, 2:])/2, (box[:, 2:]-box[:, :2])/2,
                          offset, np.array([half_length, width/2])))
    clearance = float("inf")
    for i, (x, y, angle) in enumerate(route(centre_offset), 1):
        c, s = cos(angle), sin(angle)
        basis = np.array([[c, s], [-s, c]])
        for centres, half, offset, dims in obstacles:
            delta = centres - ([x, y] + offset * basis[0])
            world = abs(delta) - half - dims @ abs(basis)
            local = abs(delta @ basis.T) - half @ abs(basis.T) - dims
            gap = np.maximum(world.max(1), local.max(1)).min()
            assert gap > padding, (i, x, y, angle, gap, padding)
            clearance = min(clearance, gap)
        for dx in (0, wheelbase):
            for dy in (-track / 2, track / 2):
                at = (x + c * dx - s * dy, y + s * dx + c * dy, 0.20)
                assert any(tree.ray_cast(at, (0, 0, -1), 0.202)[0] is not None
                           for tree in pavement), (i, at)
    assert np.allclose([x, y - centre_offset], lot.BAYS[BAY])
    print(f"SEDAN OK bay={BAY} centre={tuple(round(a, 3) for a in lot.BAYS[BAY])} poses={i} contacts={4*i} "
          f"radius={RADIUS} m inner={degrees(inner):.2f} deg "
          f"clearance>={clearance-padding:.3f} m")


if __name__ == "__main__":
    pavement, raised, low = site()
    sweep(parked(raised), pavement, raised, low)
