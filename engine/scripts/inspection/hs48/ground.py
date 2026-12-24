# SPDX-License-Identifier: MIT
"""Merge just the lower-court survey into the installed site/road sources."""

import numpy as np
from cuts import obstacles
from supports import pages


def index(key, r):
    if key in ("display", "render"):
        return r["page"], r["chunk"]
    if key == "physical":
        return r["id"]
    if key == "contact":
        return r["page"]
    return r[0]


def merge(key, before, draft, live, resolve=None):
    """Keyed edit. Keep unrelated authoring order and refuse silent losses."""
    a, b, c = [{index(key, r): r for r in rows} for rows in (before, draft, live)]
    if list(map(len, (a, b, c))) != list(map(len, (before, draft, live))):
        raise ValueError("duplicate in " + key)
    for i in dict.fromkeys([*a, *b]):
        x, y, z = a.get(i), b.get(i), c.get(i)
        if x == y or z == y:
            continue
        if z != x:
            if not resolve:
                raise ValueError(("overlapping survey", key, i, x, y, z))
            y = resolve(i, x, y, z)
        if y is None:
            c.pop(i, None)
        else:
            c[i] = y
    if key in ("move", "grid", "refine", "roots"):
        return [c[i] for i in sorted(c)]
    return list(c.values())


def spans(indices):
    out = []
    for i in sorted(indices):
        if out and sum(out[-1]) == i:
            out[-1][1] += 1
        else:
            out.append([i, 1])
    return out


def joint(i, x, y, z):
    # Both artists touched a handful of lake verges. Only replace the
    # signed vertical offsets in the new survey, keeping the live finish,
    # concealed median faces and all independent splits.
    keep = dict(z)
    assert i in {
        ("c2b4d1679051a357", 39),
        ("181bf4c80ada1e4e", 17),
        ("181bf4c80ada1e4e", 18),
        ("dc6b79a77f550a83", 60),
        ("7997b193e9d3e16b", 9),
        "surface.land.-35.-13",
        "surface.retaining.-35.-13",
    }

    def prefer(k, old, new, current):
        if new and current and new[1] != current[1]:
            # Existing site cuts change the incoming ordinate.
            return [k, current[1], new[2]] if current[1] != new[2] else None
        return new

    moves = merge("move", *[v.get("move", []) for v in (x, y, z)], prefer)
    if moves:
        keep["move"] = moves
    else:
        keep.pop("move", None)

    def omits(row):
        return {n for a, count in row.get("omit", []) for n in range(a, a + count)}

    omitted = omits(z) | (omits(y) - omits(x))
    if omitted:
        keep["omit"] = spans(omitted)
    return keep


def survey(work, read, bed, fit, hs, nav, costs, surface):
    def limited(key, live, after):
        # The older preview also re-graded the northern side of blocks
        # 12 & 13, the bridge approaches and unrelated distant paths.
        # Author against the newer foundations and dormant micro-grades.
        m, d = (6401, 0.5) if key == "refine" else (1601, 2)

        def owns(i):
            x, y = d * (i % m) - 1600, 1152 - d * (i // m)
            return -1110 <= x <= -940 and 268 <= y <= 366

        return sorted([r for r in live if not owns(r[0])] + [r for r in after if owns(r[0])])

    for key in ("grid", "refine"):
        after = merge(key, read("bed", True)[key], read("bed")[key], bed[key])
        bed[key] = limited(key, bed[key], after)
    for key in ("grid", "display"):
        after = merge(key, read("fit", True)[key], read("fit")[key], fit[key], joint)
        fit[key] = limited(key, fit[key], after) if key == "grid" else after
    # Keep the hs17 placement signed and active. The new grade is fitted
    # only after that layer has supplied its old exterior berm. Upstairs
    # thresholds, the inner court, and the 16 bicycle bays stay unchanged.
    shoulders = {r[0]: r for r in surface["placements"][0]["grid"]}
    retained = []
    result = {i: (a, b) for i, a, b in fit["grid"]}
    for i, a, b in bed["grid"]:
        if i in shoulders:
            _, base, after = shoulders[i]
            assert base == a and i not in result
            if after != b:
                result[i] = after, b
        else:
            retained.append([i, a, b])

    # Refinement is relative to the old diagonal. On shared edges use
    # the new full grid alone so both neighbouring cells get one slope.
    def safe_sample(i):
        x, z = i % 6401, i // 6401
        return not any(
            j * 1601 + k in shoulders
            for k in range((x - 1) // 4, x // 4 + 2)
            for j in range((z - 1) // 4, z // 4 + 2)
        )

    bed["refine"] = [p for p in bed["refine"] if safe_sample(p[0])]
    bed["grid"] = retained
    fit["grid"] = [[i, *result[i]] for i in sorted(result)]
    print("shared berm levels", len(set(result) & set(shoulders)))

    # The live eastern hairpin already has a signed before/after lane.
    # A new pedestrian branch adds a road vertex only to the after-vector.
    def branch(i, a, b, c):
        lane = next(r for r in fit["lanes"] if r["id"] == i)
        assert i == "1062376768.0" and c[4] == lane["before"] and a[4] == lane["after"]
        lane["after"] = b[4]
        return c

    nav["roads"] = merge(
        "roads", read("navigation", True)["roads"], read("navigation")["roads"], nav["roads"], branch
    )
    mask = np.frombuffer(costs, "u1").copy()
    a, b = [np.fromfile(work / k / "costs.bin", "u1") for k in ("before", "output")]
    change = a != b
    assert not np.any(change & (mask != a) & (mask != b))
    mask[change] = b[change]
    for i, old, new in fit["costs"]:
        assert old == mask[i], (i, old, int(mask[i]))
    base, new = [{r["asset"]: r for r in read("placements", v)} for v in [True, False]]
    for p in hs["placements"]:
        k = p["asset"]
        if k in ("hsactivity", "hstrack", "hslake") or k not in new:
            continue
        for key in ("trees", "render", "physical"):
            if base[k].get(key) != new[k].get(key):
                after = merge(key, base[k][key], new[k][key], p[key])
                if key == "trees":
                    # The preview also resets the grades of the 12/13
                    # dorm's west and north verges. Keep their mature trees
                    # at the current roots, including the three sitefit rows.
                    other = {row[0] for row in after if row[6] < -36600}
                    existing = {row[0]: row for row in p[key]}
                    after = [existing.get(r[0]) if r[0] in other else r for r in after]
                    after = [r for r in after if r is not None]
                p[key] = after
    return mask.tobytes()


def roots(surface, bed, fit, dorm, hs, sockets):
    # Re-evaluate adopted trees against the *assembled* ground. The
    # half-metre residual and the coarse grid use the same diagonal.
    h, data = surface
    w, n = 1601, 1601 * 993
    assert (h["width"], h["height"], h["step"]) == (3200, 1984, 2)
    a = np.frombuffer(data, "u1", count=2 * n).reshape(2, n).astype("i2")
    base = np.cumsum((a[0] + a[1] * 256).reshape(-1, w), axis=1, dtype="i2").ravel()
    for layer in (dorm["placements"][0], bed, fit):
        for i, prior, h in layer["grid"]:
            assert prior == base[i], (i, prior, base[i])
            base[i] = h
    fine = dict(bed["refine"])

    def sample(x, z):
        def joint(scale, pitch, at):
            u, v = (x + 160000) * scale / 200, (z + 115200) * scale / 200
            i = int(u) + int(v) * pitch
            u, v = u % 1, v % 1
            a, b, c, d = (float(at(j)) for j in (i, i + 1, i + pitch, i + pitch + 1))
            return a + u * (b - a) + v * (c - a) + max(0, u + v - 1) * (a - b - c + d)

        y = joint(1, w, base.__getitem__) + joint(4, 6401, lambda i: fine.get(i, 0))
        return int(np.floor(y + 0.5))

    # Keep the two root IDs that the standalone preview buried 40 m
    # below the wing. Their replacement GLB trees emit surveyed sockets
    # instead of duplicate coloured crowns or unregistered collisions.
    assert [(x, y, r) for x, y, h, r, _ in sockets] == [(-992.25, 298.97, 0.127), (-982.85, 296.39, 0.192)]
    # Forest widths are the same units consumed by the normal trunk
    # collider (radius = width * .045 m), not the diameter of an AABB.
    sizes = {542: (431, 1012), 604: (756, 1548)}
    lawn = {
        i: (round(x * 100), round(-y * 100), round(100 * r / 0.045), h)
        for i, (x, y, _, r, h) in zip(sizes, sockets, strict=True)
    }
    landed = set()
    for p in hs["placements"]:
        for row in p.get("trees", []):
            i, _x, _y, _z, X, Y, Z = row
            if i in lawn:
                assert Y < -3400
                X, Z, width, height = lawn[i]
                p.setdefault("treeSizes", []).append([i, *sizes[i], width, height])
                landed.add(i)
            if -111000 <= X <= -94000 and -36600 <= Z <= -26800:
                row[4:] = [X, sample(X, Z), Z]
    assert landed == set(lawn)
    # Last triangle in the bank straddles -366, past the last survey
    # grid point. Retain the trunk in place, including its source key.
    assert not any(r[0] == 4490 for r in fit["roots"])
    fit["roots"].append([4490, -447, sample(-110420, -36730)])
    fit["roots"].sort()


def contact_pages(hs, body, read):
    # Retain the arch, sports grounds, entrances and all non-overlapping
    # corrections, including the original activity centre's floor.
    parts = []
    start = 0
    for row in hs["pages"]:
        end = start + 18 * row[3]
        if row[2] not in ("hsreal-east-steps", "hsreal-east-rail"):
            parts.append((row, body[start:end]))
        start = end
    assert start == len(body)
    steps = read("steps")
    steps["hsactivity"] = read("steps", True)["hsactivity"]
    for name, sources in [("hsreal-east-steps", steps), ("hsreal-lower-paving", read("paving"))]:
        faces = np.asarray([face for q in sources.values() for face in q], dtype="f8")[:, :, [0, 2, 1]] * [
            1,
            1,
            -1,
        ]
        quant = np.rint(faces * 100).astype("i4")
        normal = np.cross(quant[:, 1] - quant[:, 0], quant[:, 2] - quant[:, 0])[:, 1]
        assert np.all(normal >= 0)
        parts.extend(pages(np.ascontiguousarray(faces[normal > 0]), name))
        hs["materials"][name] = "stone"
        if name not in hs["supports"]:
            hs["supports"].append(name)
    rails = read("boxes")
    rails["hstrack"] = read("boxes", True)["hstrack"]
    parts.extend(obstacles({"east-rail": [q for r in rails.values() for q in r]}))
    hs["pages"] = [p for p, _ in parts]
    return b"".join(b for _, b in parts)


def trim_dorms(hs, fit, dorm):
    # A triangle can only have one owner. Preserve the newer dorm archive
    # exactly and express remaining corner corrections *after* its cut.
    previous = {index("render", row): row for row in dorm["placements"][0]["render"]}
    display = {index("display", row): row for row in fit["display"]}
    count = 0
    for placement in hs["placements"]:
        for row in placement["render"]:
            key = index("render", row)
            if key not in previous:
                continue
            other = previous[key]
            vertical = {i: (a, b) for i, a, b in other["lower"]}
            group = {k // 3 for k in vertical}
            common = group & {k // 3 for k, _, _ in row["lower"]}
            if not common:
                continue
            count += len(common)
            assert placement["asset"] in ("hslane", "hscourts")
            block = display.setdefault(key, {k: row[k] for k in ("page", "chunk", "faces", "fragment")})
            new = {i: (a, b) for i, a, b in block.get("move", [])}
            retained = []
            for k, a, b in row["lower"]:
                if k // 3 not in common:
                    retained.append([k, a, b])
                    continue
                old, prior = vertical.get(k, (a, a))
                assert old == a
                slot = k * 3 + 1
                final = min(b, prior)
                if slot in new:
                    final = min(final, new[slot][1])
                    del new[slot]
                if prior != final:
                    new[slot] = prior, final
            row["lower"] = retained
            if new:
                block["move"] = [[i, *new[i]] for i in sorted(new)]
    for p in hs["placements"]:
        p["render"] = [r for r in p["render"] if r["lower"] or r["drop"]]
    fit["display"] = list(display.values())
    assert count == 915, count
    print("shared south berm faces", count)
