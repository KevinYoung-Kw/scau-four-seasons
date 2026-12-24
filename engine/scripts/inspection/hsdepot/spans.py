# SPDX-License-Identifier: MIT
"""Keep the source addresses of meshes downstream of edited parking rows."""

from collections import defaultdict
from itertools import pairwise

import numpy as np


def families(resource, records):
    result = defaultdict(list)
    for tag, fields, indices, source, zone, slot in records:
        surface = resource.doc["materials"][slot]["name"]
        result[(source["source"], surface, zone)].append(
            (tag, fields, indices, source, zone, slot)
        )
    return result


def combine(rows):
    fields = {
        field: np.concatenate([row[1][field] for row in rows]) for field in rows[0][1]
    }
    start = 0
    out = []
    for _, part, ids, *_ in rows:
        out.append(ids.astype("i4") + start)
        start += len(part["POSITION"])
    return fields, np.concatenate(out)


def keep_rows(old, new):
    """Assign a changed run to its preceding source bucket, in drawing order.

    GPU draw boundaries are based on the number of preceding vertices. A
    shorter vehicle must not rename all later blocks. Use exact ordered
    source triangles as anchors on either side of each original split.
    """
    fields, faces = combine(new)

    def keys(attrs, ind):
        p = np.ascontiguousarray(attrs["POSITION"][ind], dtype="<f4")
        return p.reshape(-1, 9).view("V36").ravel()

    # Relocating cartons changes positions but keeps every shelf face in
    # sequence. The first fixed upright can be hundreds of faces past an
    # old draw boundary, so retain the published counts for identical runs.
    unit = old[0][3]["source"]
    tolerance = {
        # Seated packages (-4 or -8 mm), printed cabinet labels (+11 mm).
        "tools/gamekit/huashan_sorting.py": (0, 0.00801, 0.01101),
        # Gallery plinth bottoms, beam ends and inset fascia. Removed brick caps are
        # in the masonry batch, which still needs the anchor logic below.
        "tools/gamekit/huashan_dorms.py": (0, 0.01501, 0),
    }
    if unit in tolerance and sum(len(r[2]) for r in old) == len(faces):
        original, indices = combine(old)
        assert indices.shape == faces.shape
        for k in ("NORMAL", "COLOR_0"):
            assert np.array_equal(original[k][indices], fields[k][faces])
        delta = np.abs(original["POSITION"][indices] - fields["POSITION"][faces])
        assert np.all(delta.max(axis=(0, 1)) <= tolerance[unit])
        start = 0
        _, _, _, obj, zone, slot = new[0]
        for tag, _, subset, *_ in old:
            end = start + len(subset)
            yield (
                tag,
                fields,
                faces[start:end],
                dict(obj, id="huashan-" + tag[2:]),
                zone,
                slot,
            )
            start = end
        return

    ordered = keys(fields, faces)
    unique, first, counts = np.unique(ordered, return_index=True, return_counts=True)
    boundaries = []
    for tag, attrs, indices, *_ in old:
        relevant = np.intersect1d(unique, keys(attrs, indices), return_indices=True)[1]
        matches = first[relevant[counts[relevant] == 1]]
        if matches.size:
            boundaries.append((int(matches.min()) if boundaries else 0, tag))
        # These three batches consisted entirely of the retired vehicles.
        elif tag not in (
            "hscanopy-ten-4",
            "hscourier-delivery-2",
            "hscourier-delivery-5",
        ):
            raise ValueError("Missing source " + tag)
    assert boundaries and boundaries == sorted(boundaries)
    boundaries.append((len(faces), ""))
    for (start, tag), (end, _) in pairwise(boundaries):
        assert end > start
        _, _, _, obj, zone, slot = new[0]
        yield (
            tag,
            fields,
            faces[start:end],
            dict(obj, id="huashan-" + tag[2:]),
            zone,
            slot,
        )


def restore(previous, page, source, draws):
    objects = {o["id"]: o for o in page["objects"]}
    old = [
        (
            n["name"],
            fields,
            idx,
            objects[n["extras"]["sourceSpans"][0][2]],
            n["extras"]["siteZone"],
            mat,
        )
        for n, fields, idx, mat in previous.draws
    ]
    groups = families(previous, old)
    observed = families(source, draws)
    # No previous grass object belonged to this authoring module. Give
    # the graded back of the sidewalk its own stable source, appended so
    # no existing draw/selection index changes when it is introduced.
    additions = []
    verge = ("tools/gamekit/huashan_streets.py", "Huashan / turf", "shell")
    if verge in observed and verge not in groups:
        rows = observed.pop(verge)
        assert all(r[0].startswith("hsreturns-streets-") for r in rows)
        attrs, faces = combine(rows)
        _, _, _, info, zone, slot = rows[0]
        ident = "hsreturns-streets-verge"
        assert ident not in {x[0] for x in old}
        additions.append(
            (
                ident,
                attrs,
                faces,
                dict(info, id="huashan-returns-streets-verge", role="ground"),
                zone,
                slot,
            )
        )
    if groups.keys() != observed.keys():
        raise ValueError(
            f"Unreviewed material or source change: "
            f"added {observed.keys() - groups.keys()}, removed {groups.keys() - observed.keys()}"
        )
    replaced = {}
    same = True
    for family, rows in groups.items():
        next_rows = observed[family]
        a, ia = combine(rows)
        b, ib = combine(next_rows)
        if (
            ia.shape == ib.shape
            and a.keys() == b.keys()
            and all(np.array_equal(a[k][ia], b[k][ib]) for k in a)
        ):
            for tag, fields, indices, obj, zone, _ in rows:
                replaced[tag] = (
                    tag,
                    fields,
                    indices,
                    dict(obj, sha256=next_rows[0][3]["sha256"]),
                    zone,
                    next_rows[0][-1],
                )
        else:
            same = False
            for row in keep_rows(rows, next_rows):
                replaced[row[0]] = row
    if same and not additions:
        return None
    return [replaced[tag] for tag, *_ in old if tag in replaced] + additions
