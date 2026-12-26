# SPDX-License-Identifier: GPL-3.0-only
"""Build and independently check one bounded road-to-landing surface."""

import numpy as np
from game_relief import field
from grade_surface import Grade


def patch(rows, frame, updates):
    """Expand sparse sample addresses to *both* owners of each cell edge."""
    data = {row[0]: list(row[1:]) for row in rows}
    last = -1
    cols = frame["cols"]
    for p, old, new in updates:
        j, i = divmod(p, 4 * (cols - 1) + 1)
        if (
            p <= last
            or old == new
            or max(abs(old), abs(new), abs(new - old)) > 250
            or (i % 4 == 0 and j % 4 == 0)
            or not 0 < i < 4 * (cols - 1)
            or not 0 < j < 4 * (frame["rows"] - 1)
        ):
            raise ValueError("invalid subdivision revision")
        last = p
        for u in [i % 4] if i % 4 else [0, 4]:
            for v in [j % 4] if j % 4 else [0, 4]:
                k = (i - u) // 4 + (j - v) // 4 * cols
                cell = data.setdefault(k, [0] * 25)
                if cell[u + v * 5] != old:
                    raise ValueError("street spans a changed parent subdivision")
                cell[u + v * 5] = new
    return [[k, *cell] for k, cell in sorted(data.items()) if any(cell)]


def openings(folder, frame):
    height, width = frame["rows"] - 1, frame["cols"] - 1
    return (
        np.unpackbits(
            np.fromfile(folder / "gaps.u8", "u1"),
            bitorder="little",
            count=height * width,
        )
        .reshape(height, width)
        .astype(bool)
    )


def build(course, parent, gaps):
    """Keep off-road samples unchanged, including the affected 2 m halo.

    Coarse samples drive their original two triangles; solve the residual
    at every 50 cm node from the new coarse triangle, not from its old one.
    """
    f = parent.frame
    cols = f["cols"]
    if f["cell"] != 2 or parent.n != 4:
        raise ValueError("unsupported street lattice")
    lo, _, _, hi = course.source["shoulders"]
    axis = course.grid[
        (course.distance >= lo - 1) & (course.distance <= hi + 1), 4, ::2
    ]
    a, b = (np.floor((axis.min(0) - 12) / 2) * 2).astype(int)
    c, d = (np.ceil((axis.max(0) + 12) / 2) * 2).astype(int)
    x, z = np.meshgrid(np.arange(a, c + 0.25, 0.5), np.arange(b, d + 0.25, 0.5))
    u, v = (2 * (x - f["x"])).astype(int), (2 * (z - f["z"])).astype(int)
    old_offset = parent.offset(x, z).astype(int)
    bed = parent.grid.copy()
    prior = (field(bed, x, z, f) + old_offset) * 0.01
    y = course.level_at(x, z, prior)
    # The floor aperture of a dormitory or landing has its own faces.
    # Leave *every* owner of an opening boundary on the original grade.
    opened = np.zeros(x.shape, dtype=bool)
    for left in (0, 1):
        for above in (0, 1):
            opened |= gaps[(v - above) // 4, (u - left) // 4]
    y[opened] = prior[opened]
    if np.any(abs(y - prior) > 1.99):
        raise ValueError("unsupported street change")
    hard = (u % 4 == 0) & (v % 4 == 0)
    before = parent.grid.ravel()
    key = v // 4 * cols + u // 4
    coarse = np.rint(y * 100).astype(int)
    ids = key[hard & (coarse != before[key])]
    bed.ravel()[key[hard]] = coarse[hard]
    coarse = np.stack([ids, before[ids], bed.ravel()[ids]], -1)
    after = field(bed, x, z, f)
    offset = np.rint(y * 100 - after).astype(int)
    sel = (~hard) & (~opened) & (offset != old_offset)
    if np.any(abs(offset[sel]) > 250) or np.any(
        abs(offset[sel] - old_offset[sel]) > 250
    ):
        raise ValueError("unsupported road split")
    q = v * (4 * (cols - 1) + 1) + u
    fine = np.stack([q[sel], old_offset[sel], offset[sel]], -1)
    revision = {
        "asset": course.source["asset"],
        "part": course.source["part"],
        "sha256": course.source["sha256"],
        "coarse": coarse.tolist(),
        "fine": fine.tolist(),
    }
    return bed, revision


def with_courts(folder, frame, bed, revision):
    from course_beds import course_grades
    from survey import read

    courts = course_grades(folder, frame, bed)
    courts["geometry"] = read(folder / "capture.json")["geometry"]
    keys, before, after = np.asarray(courts["coarse"]).T
    if not np.array_equal(bed.ravel()[keys], before):
        raise ValueError("court and street already overlap")
    bed.ravel()[keys] = after
    return courts, {
        k: sorted(revision[k] + courts[k]) for k in ("coarse", "fine")
    }


def apply(course, folder, grid, f, excluded, delta, undo):
    from survey import read

    base = Grade(folder, f, grid)
    bed, revision = build(course, base, openings(folder, f))
    courts, combined = with_courts(folder, f, bed, revision)
    keys = np.array(combined["coarse"])[:, 0]
    if (
        np.any(excluded.ravel()[keys])
        or np.any(delta.ravel()[keys])
        or set(keys) & set(undo)
    ):
        raise ValueError("street intersects a protected vertex")
    patches = patch(read(folder / "road-grade.json")["patches"], f, combined["fine"])
    grade = Grade(folder, f, bed + delta, patches)
    return bed, grade, revision, courts


def verify(before, after, frame, grid, bed):
    """Recompute both sampling scales from the signed models and the
    original roadbed. Do not trust a candidate's revised sample list."""
    from game_relief import ENGINE, FACES
    from shore_profiles import inspect
    from survey import read
    from west_course import Course

    atlas = read(ENGINE / "content/campus/atlas.json")
    previous = read(before / "road-grade.json")
    installed = read(after / "road-grade.json")
    if installed == previous:
        return []
    source = Course(ENGINE, atlas)
    source.verify_sill(before)
    source.verify_sill(after)
    parent = grid.copy()
    undo = inspect(
        before,
        atlas,
        ENGINE,
        frame,
        grid,
        np.zeros_like(grid),
        np.zeros_like(grid, dtype=bool),
        FACES,
    )
    for k, record in undo.items():
        parent.ravel()[k] = record["priorCM"]
    predicted, revision = build(
        source, Grade(before, frame, parent), openings(before, frame)
    )
    _, revision = with_courts(before, frame, predicted, revision)
    keys = np.asarray(revision["coarse"])[:, 0]
    if not np.array_equal(bed.ravel()[keys], predicted.ravel()[keys]):
        raise ValueError("different street grade")
    expect = patch(previous["patches"], frame, revision["fine"])
    if installed != {**previous, "patches": expect}:
        raise ValueError("unrelated or asymmetric road sample")
    data = {r[0]: r[1:] for r in previous["patches"]}
    current = {r[0]: r[1:] for r in expect}
    return sorted(
        k for k in data.keys() | current.keys() if data.get(k) != current.get(k)
    )
