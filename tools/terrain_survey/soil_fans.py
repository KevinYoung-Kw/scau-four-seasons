# SPDX-License-Identifier: GPL-3.0-only
"""Bake a small list of face ordinals, not a second WSP.
Only split edges verified in both incident faces in the assembled client,
including edges across streaming pages. A lone edge keeps the original chord.
"""

from collections import defaultdict

import numpy as np
from claims import reservations
from game_relief import FACES, SOIL, field
from survey import read


def build_plan(capture, grid, delta, atlas,course,parts,base):
    meta = read(capture / "capture.json")
    f = meta["frame"]
    if (
        meta["geometry"] != atlas["geometry"]["sha256"]
        or meta["contact"] != atlas["contact"]["sha256"]
        or not meta.get("authoringWorld")
        or meta["layers"][:-1] != atlas["layers"]
        or not np.array_equal(
            (grid + delta).ravel(), np.fromfile(capture / "survey.i16", "<i2")
        )
    ):
        raise ValueError("stale relief authoring bake")
    blocks = read(capture / "visible.json")
    frames = read(capture / "fragment-frames.json")["frames"]
    v = np.memmap(capture / "visible.bin", mode="r", dtype=FACES)
    ordinal = np.memmap(capture / "ordinals.u32", mode="r", dtype="<u4")
    if len(v) != len(ordinal) or sum(q[-1] for q in blocks) != len(v):
        raise ValueError("incomplete mesh table")
    # Do not touch masks, labels, water, hardscape or indexed plant batches.
    chunks = np.repeat(np.arange(len(blocks), dtype=int), [q[-1] for q in blocks])
    reserved = {page for claim in reservations() for page in claim["pages"]}
    eligible = np.array(
        [
            q[0] not in reserved and q[2] == 0 and not frame[6] and frame[4] <= 0.002
            for q, frame in zip(blocks, frames)
        ]
    )
    from west_course import covered

    turf,retired,hidden,area=covered(course,blocks,frames,ordinal,v,reserved)
    select = np.flatnonzero(eligible[chunks] & np.isin(v["ink"][:, 3], SOIL))
    select=select[~np.isin(select,list(hidden))]
    from stitch import conform
    from verges import plan as repair_strips

    strips, claimed, records, contacts, rigid = repair_strips(
        v, blocks, frames, ordinal
    )
    kept = select[~np.isin(select, list(claimed))]
    repaired, changed, stitch, details = conform(
        v, kept, chunks, blocks, frames, ordinal
    )
    if any(blocks[chunks[k]][0] in reserved for k in changed | claimed):
        raise ValueError("manual verge crossed a page reservation")
    if changed & claimed:
        raise ValueError("one verge has two owners")
    for k, rows in strips.items():
        repaired[k].extend(rows)
    changed.update(claimed)
    if changed & hidden:
        raise ValueError("two owners on west bank")
    changed.update(hidden)
    repaired[turf].extend(retired)
    stitch["westernBank"]=area
    stitch["verges"] = records
    from soil_patch import SoilPatch

    surface = SoilPatch(select, rigid, changed, repaired, v, chunks, frames, ordinal)

    # Client height and contact use a single fixed diagonal.
    from grade_surface import Grade

    grade = Grade(capture, f, grid + delta)

    def expected(points):
        return grade(points) - 0.005

    from west_course import verge
    joined,stitch["curbJoin"]=verge(course,surface,blocks,capture,f,expected)
    slots, active, focus, stitch["corners"] = surface.settle(
        capture, blocks, f, delta, expected, claimed - rigid,joined
    )
    ids = surface.raw[slots]
    xyz = surface.points[slots]
    a = xyz
    b = np.roll(xyz, -1, axis=1)
    length = np.linalg.norm((b - a)[:, :, [0, 2]], axis=2)
    area = np.cross(a[:, 1] - a[:, 0], a[:, 2] - a[:, 0])[:, 1]
    usable = (
        (abs(area) > 0.25)
        & (length.max(axis=1) < 9)
        & (abs(a[:, :, 1] - expected(a)).max(axis=1) < 0.055)
    )
    eligible = (
        (area > 0.01)
        & (length.max(axis=1) < 13.5)
        & (abs(a[:, :, 1] - expected(a)).max(axis=1) < 0.055)
    )
    from planting_fit import fit

    rooted, stitch["plantingFit"] = fit(surface, slots, focus, a, expected)
    used = np.isin(np.arange(len(slots)), list(rooted))
    eligible &= ~used
    usable &= active & ~surface.is_edit[slots] & ~used
    mid = (a + b) * 0.5
    edge_err = abs(mid[:, :, 1] - expected(mid))
    # A centre fan can refine its own interior without moving any shared vertex.
    center = xyz.mean(1)
    center_err = abs(center[:, 1] - expected(center))
    mask = np.zeros(len(xyz), dtype=np.int64)
    flags = (edge_err > 0.038) & (length > 1.15) & usable[:, None]
    flags &= abs(field(delta, mid[:, :, 0], mid[:, :, 2], f)) > 0.0001
    # Weld the same XZ key at 1 mm precision. Even a material boundary
    # requires both directed incidents, reversed and at identical heights.
    lookup = defaultdict(list)
    point = np.rint(xyz * 1000).astype(int)
    for i, j in np.argwhere(flags):
        u = tuple(point[i, j])
        v1 = tuple(point[i, (j + 1) % 3])
        lookup[min(u, v1), max(u, v1)].append((u, i, j))
    pairs = 0
    for edges in lookup.values():
        if len(edges) == 2 and edges[0][0] != edges[1][0]:
            pairs += 1
            for _, i, j in edges:
                mask[i] |= 1 << j
    flagged = (mask != 0) | (
        usable
        & (center_err > 0.042)
        & (abs(field(delta, center[:, 0], center[:, 2], f)) > 0.0001)
    )
    from refine_soil import refine

    # A long edge may span a changed cell even when the three corner
    # samples and the centre all land on the unchanged perimeter.
    boundary = active.copy()
    for t in (0.25, 0.5, 0.75):
        edge = a * (1 - t) + b * t
        boundary |= (abs(field(delta, edge[:, :, 0], edge[:, :, 2], f)) > 1e-5).any(1)
    adaptive, results = refine(
        a,
        b,
        eligible,
        ids,
        mask,
        flagged,
        center_err,
        chunks,
        frames,
        expected,
        boundary,
    )
    if results.keys() & rooted.keys():
        raise ValueError("two owners for a planted face")
    from street_clearance import tuck

    stitch["pavementClearance"]=tuck(course,parts,surface,slots,rooted)
    from street_turn import support
    extra_support,stitch["turn"]=support(course,parts,grade)
    contacts.extend(extra_support)
    surface.emit(slots, {**results, **rooted})
    from street_clearance import corner
    stitch["sillGrass"]=corner(course,parts,surface,blocks,set(ids[flagged]),reserved)
    from street_bank import patch as close_bank
    stitch["streetBank"]=close_bank(course,parts,capture,grade,surface,blocks,repaired,set(ids[flagged]),reserved)
    from foot_slope import shore_verge
    stitch["walkVerge"] = shore_verge(course, parts, grade, surface, blocks, set(ids[flagged]), reserved)
    from shore_strip import plan as shore_plan

    banks, owned, landings, road, stitch["shore"] = shore_plan(
        capture, grade, atlas, v, blocks, frames, ordinal, reserved
    )
    if owned & (changed | set(ids[flagged])):
        raise ValueError("shore intersects another terrain operation")
    for ix, rows in banks.items():
        prior = {row[0] for row in repaired[ix]}
        if prior & {row[0] for row in rows}:
            raise ValueError("shore intersects an existing seam")
        repaired[ix].extend(rows)
    contacts.extend(landings)
    groups = defaultdict(list)
    for k in np.flatnonzero(flagged):
        raw = ids[k]
        groups[chunks[raw]].append(int(ordinal[raw]) * 8 + int(mask[k]))
    plan = []
    total = 0
    for ix in sorted(set(groups) | set(repaired)):
        edits = groups[ix]
        seams = sorted(repaired[ix])
        page, chunk, _level, fragment, original, _ = blocks[ix]
        remaining = frames[ix][5]
        extra = sum(2 + 2 * (v & 7).bit_count() for v in edits)
        extra += sum(len(w) // 9 - 1 for _, _, w, *_ in seams if w)
        if extra > 8 * remaining + 128 or total + extra > 300000:
            raise ValueError(
                f"relief page budget exceeded at {page}/{chunk} (+{extra}, base {remaining})"
            )
        plan.append([page, chunk, fragment, original, remaining, extra, edits, seams])
        total += extra
    from course_beds import course_fans
    courts = course_fans(capture, base)
    owned = {tuple(row[:2]) for row in plan}
    for row in courts:
        if tuple(row[:2]) in owned or row[0] in reserved or row[5] > 8 * row[4] + 128:
            raise ValueError("Court profile overlaps an edited or protected fragment")
        owned.add(tuple(row[:2]))
        total += row[5]
        plan.append(row)
    if total > 300000:
        raise ValueError("Combined terrain exceeds split budget")
    return (
        plan,
        {
            "chunks": len(plan),
            "pages": len({q[0] for q in plan}),
            "pairs": pairs,
            "faces": int(flagged.sum()),
            "added": total,
            "seams": stitch,
            "adaptive": adaptive,
        },
        details,
        contacts,
        road,
    )
