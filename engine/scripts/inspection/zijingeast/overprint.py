# SPDX-License-Identifier: MIT
"""Remove coincident render faces without modifying the signed contact layer."""
import numpy as np
import shapely as sh

from fit import C, Tops, cross_section, normal

PREFIX = 'TS_ZE_SF_'


def outline(faces, axis=1):
    return sh.union_all(sh.polygons(np.delete(faces, axis, axis=2)), grid_size=.0001)


def triangles(shape):
    faces = sh.get_parts(sh.constrained_delaunay_triangles(sh.get_parts(shape)))
    return sh.get_coordinates(faces).reshape(-1, 4, 2)[:, :3]


def hump(t, limits):
    # The source strips have an inward-facing top, a bottom at +6 mm
    # piercing the ramps at +5 mm and one wall per colour on each joint.
    # Keep the actual crown. Seal ONLY the four outside edges to the road.
    top = t[normal(t)[:, 1] < -.9][:, ::-1]
    a, b = top.reshape(-1, 3), np.roll(top, -1, axis=1).reshape(-1, 3)
    rim = np.zeros(len(a), dtype=bool)
    for lo, hi in limits:
        for edge in [lo, hi]:
            rim |= ((abs(a[:, [0, 2]]-edge) < .0001) & (abs(b[:, [0, 2]]-edge) < .0001)).any(1)
    skirt = np.stack([a[rim], b[rim], b[rim], a[rim]], axis=1)
    skirt[:, 2:, 1] -= .055
    return np.concatenate([top, skirt[:, [0, 2, 1]], skirt[:, [0, 3, 2]]])


def paint(bed, shape):
    # Constrain long segments to the road grade, especially the bridge joint.
    uv = triangles(sh.segmentize(shape, .8))
    x, z = uv.transpose(2, 0, 1)
    y = bed.asphalt.sample(x, z, bed.ground(x, z))+.012
    t = np.stack([x, y, z], axis=2)
    flip = normal(t)[:, 1] < 0
    t[flip] = t[flip, ::-1]
    return t


def street(bed, batches):
    humps = [PREFIX+'SpeedBump_'+c for c in ['Grey', 'Yellow']]
    caps = [t[normal(t)[:, 1] < -.9] for t, _ in (batches[n] for n in humps)]
    mask = outline(np.concatenate(caps))
    limits = [(np.array(p.bounds[:2]), np.array(p.bounds[2:])) for p in sh.get_parts(mask)]
    if len(limits) != 2:
        raise ValueError('Check the two speed tables')
    for name in humps:
        t, colour = batches[name]
        batches[name] = hump(t, limits), colour
    # The iron lids, yellow strips and white stripes share a *single*
    # paint footprint. Do not stack alternate colours 1 mm apart.
    for kind in ['Manholes', 'Yellow', 'White']:
        name = PREFIX+'Mark_'+kind
        t, colour = batches[name]
        ink = outline(t[normal(t)[:, 1] > .9])
        if kind != 'Manholes':
            occupied = sh.buffer(mask, .0005, join_style='mitre')
            visible = paint(bed, sh.difference(ink, occupied, grid_size=.0001))
            if sh.intersection(outline(visible), mask, grid_size=.0001).area > .00001:
                raise ValueError('Layers of paint overlap: '+kind)
            at = np.concatenate([visible.mean(axis=1), ((visible + np.roll(visible, 1, 1))/2).reshape(-1, 3)])
            x, y, z = at.T
            if np.min(y-bed.asphalt.sample(x, z, bed.ground(x, z))) < .004:
                raise ValueError('Road paint passes through the asphalt: '+kind)
            batches[name] = visible, colour
        mask = sh.union(mask, ink, grid_size=.0001)


def trim_ends(batches, owner, *walls):
    # At a shared end, keep only one skin per orientation and subtract
    # the YZ footprint of higher-priority materials at exactly this X.
    t, colour = batches[owner]
    w = np.concatenate([batches[name][0] for name in walls])
    end = w[np.ptp(w[:, :, 0], axis=1) < .00001]
    for x in np.unique(end[:, 0, 0]):
        same = np.max(abs(t[:, :, 0]-x), axis=1) < .00001
        if not same.any():
            continue
        fill = outline(end[end[:, 0, 0] == x], 0)
        retained = [t[~same]]
        closing = t[same]
        for side in (-1, 1):
            faces = closing[normal(closing)[:, 0]*side > 0]
            if not len(faces):
                continue
            visible = sh.difference(outline(faces, 0), fill, grid_size=.0001)
            yz = triangles(visible)
            if len(yz):
                part = np.insert(yz, 0, x, axis=2)
                flip = normal(part)[:, 0]*side < 0
                part[flip] = part[flip, ::-1]
                retained.append(part)
        t = np.concatenate(retained)
    batches[owner] = t, colour


def signs(batches):
    # East-facing lettering is printed, not a set of closed boxes with
    # backs coplanar with the enamel. Keep its outer strokes in a single
    # plane, without removing the physical backing plates or the poles.
    led = PREFIX+'Gantry_LedGreen'
    t, colour = batches[led]
    batches[led] = t[normal(t)[:, 0] > .99], colour
    for ink in ['White', 'Black', 'Red']:
        name = PREFIX+'Sign_'+ink
        t, colour = batches[name]
        x = t[:, :, 0]
        decal = np.zeros(len(t), dtype=bool)
        for sign in C.SIGNS:
            if sign['style'] == 'red_ban':
                continue
            dx = x-sign['x']
            decal |= ((dx > .062) & (dx < .095)).all(1)
        x[decal] += .006
        batches[name] = t[~decal | (normal(t)[:, 0] > .99)], colour


def planter_rims(bed, batches):
    # The tape and the two crossing timber boards all ended at the same
    # height. Flush the tape with the underside of a single mitred frame.
    # Find each frame in the mesh, including the two non-paired boxes.
    board, tape = PREFIX+'Planter_Wood', PREFIX+'Planter_Reflective'
    wood, wc = batches[board]
    band, bc = batches[tape]
    x, y, z = band.reshape(-1, 3).T
    high = (y-bed.ground(x, z) > .48).reshape(-1, 3)
    band[high, 1] -= .054  # end 2 mm inside the 56 mm timber
    batches[tape] = band[~high.all(1)], bc

    half = np.asarray(C.PLANTER_SIZE[:2])*.5
    out = []
    for side in [-1, 1]:
        rows = wood[(wood[:, :, 2].mean(1)-481)*side > 0]
        rows = rows[rows[:, :, 0].mean(1).argsort(kind='stable')]
        for box in np.split(rows, np.where(np.diff(rows[:, :, 0].mean(1)) > 1.5)[0]+1):
            points = box[:, :, [0, 2]]
            center = (points.min((0, 1))+points.max((0, 1)))*.5
            delta = points-center
            # Every cap vertex overhangs the slats along at least one axis.
            reach = np.abs(delta)-half
            cap = (reach > .003).any(2).all(1)
            ends = ((np.ptp(points, axis=1) < .0001) & (reach.min(1) > .011)).any(1)
            if cap.sum() != 48 or ends.sum() != 16:
                raise ValueError('Resurvey planter corner joints')
            x, y, z = box[cap].reshape(-1, 3).T
            old = bed.ground(x, z)-cross_section(x, z)
            # Outer and inner vertices of adjacent boards meet on the same
            # diagonal. The 17 mm lip clears the tape by 4 mm on all sides.
            offset = np.where((reach[cap] > .003).all(2, keepdims=True), .017, -.053)
            a, c = (center+np.sign(delta[cap])*(half+offset)).reshape(-1, 2).T
            h = y-old+bed.ground(a, c)-cross_section(a, c)
            box[cap] = np.stack([a, h, c], axis=1).reshape(-1, 3, 3)
            out.append(box[~ends])
    framed = np.concatenate(out)
    joints = band[high]
    gap = Tops(framed).sample(joints[:, 0], joints[:, 2], -100)-joints[:, 1]
    if not len(gap) or gap.min() < .052 or gap.max() > .056:
        raise ValueError('Reflective tape must end inside the wooden frame')
    batches[board] = framed, wc


def finish(bed, batches):
    planter_rims(bed, batches)
    signs(batches)
    street(bed, batches)
    # A pier extends through the capping stones into the plinth. At an
    # opening only one of those materials should close each patch of wall.
    trim_ends(batches, 'ZE_North_Terrace_Plinth', 'ZE_North_Terrace_Coping')
    trim_ends(batches, 'ZE_North_Brick_Wall', 'ZE_North_Terrace_Coping',
              'ZE_North_Brick_Coping', 'ZE_North_Terrace_Plinth')
    trim_ends(batches, 'ZE_North_Terrace_Grass', 'ZE_North_Terrace_Coping', 'ZE_North_Terrace_Plinth')
    trim_ends(batches, 'ZE_South_Backfill_Grass', 'ZE_South_Retaining_Wall', 'ZE_South_Stairs_Walls')
    trim_ends(batches, 'ZE_South_Stairs_Concrete', 'ZE_South_Stairs_Walls')
