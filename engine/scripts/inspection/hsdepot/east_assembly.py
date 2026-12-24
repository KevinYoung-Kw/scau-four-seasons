# SPDX-License-Identifier: MIT
"""A signed cut of the first dual carriageway, and its short graded verge."""

import gzip
from pathlib import Path

import numpy as np
from east_join import DX, DZ, END, ORIGIN
from gzip_stamp import HS48_OS, pinned
from rebase import digest, ref, unpack, zipped


def court(source, page):
    """Cut the original approaches at one plane. Derive the seam from the
    original asphalt, never a projected height across the island or a decal.
    """
    items = {item["id"]: item for item in page["objects"]}
    join = [[], []]
    mesh = []
    for node, fields, indices, mat in source.draws:
        name = node["name"]
        meta = items[node["extras"]["sourceSpans"][0][2]]
        if name == "hscourts-road_mesh-0":
            assert (
                meta["source"] == "tools/gamekit/road_mesh.py" and len(indices) == 5904
            )
            pts = fields["POSITION"].astype("f8")
            x = pts[:, 0] - ORIGIN[0]
            z = pts[:, 2] + ORIGIN[1]
            ts = x * DX + z * DZ
            across = z * DX - x * DZ
            assert set(fields) == {"POSITION", "COLOR_0", "NORMAL"}
            removed = 0
            split = []
            keep = []
            for abc in indices:
                if (
                    ts[abc].min() >= END
                    or ts[abc].max() <= -8.1
                    or abs(across[abc].mean()) > 5.5
                ):
                    keep.append(abc)
                    continue
                assert ts[abc].min() > -8.1 and abs(across[abc]).max() < 5.45
                removed += 1
                if ts[abc].max() <= END:
                    continue
                polygon = []
                for a, b in zip(abc, np.roll(abc, -1)):
                    if ts[a] >= END:
                        polygon.append(a)
                    if (ts[a] >= END) == (ts[b] >= END):
                        continue
                    u = (END - ts[a]) / (ts[b] - ts[a])
                    polygon.append(len(pts) + len(split))
                    split.append((a, b, u))
                    if tuple(fields["COLOR_0"][abc[0], :3]) == (32, 36, 38):
                        d = across[a] + (across[b] - across[a]) * u
                        h = pts[a, 1] + (pts[b, 1] - pts[a, 1]) * u
                        join[int(d > 0)].append((float(d), float(h)))
                for j in range(2, len(polygon)):
                    keep.append([polygon[0], polygon[j - 1], polygon[j]])
            assert 1100 < removed < 1300

            def extend(data, split=split):
                base = data.astype("f8")
                rows = np.array(
                    [base[a] + (base[b] - base[a]) * u for a, b, u in split]
                )
                if data.dtype.kind != "f":
                    rows = np.rint(rows)
                return np.concatenate((data, rows.astype(data.dtype)))

            fields = {k: extend(v) for k, v in fields.items()}
            indices = np.asarray(keep, dtype="i4")
            meta = dict(meta, edit="engine/scripts/inspection/hsdepot/east_assembly.py")
        mesh.append((name, fields, indices, meta, node["extras"]["siteZone"], mat))
    for i, row in enumerate(join):
        row.sort()
        assert len(row) > 8
        assert abs(row[-1][0] - row[0][0] - 4.1) < 0.002
        assert all(abs(y - 3.47) < 0.025 for _, y in row)
        join[i] = [
            q for j, q in enumerate(row) if not j or q[0] - row[j - 1][0] > 0.00001
        ]
    return mesh, join


def road_grade(before, after, atlas, baseline, out, changes):
    """Preserve every other source of elevation. Only change row addresses
    that had the same value in the contributor's #48 survey and the game.
    """
    from ground import merge

    path = Path("public/campus/roadbed.bin.gz")
    prior = baseline(path)
    head, raw = unpack(gzip.decompress(prior))
    grade = head["roadbed"]
    assert before.keys() == after.keys()
    for k in after:
        if k not in ("grid", "refine"):
            assert before[k] == after[k]
            continue
        a, b = ({r[0]: r for r in s[k]} for s in (before, after))
        step, cols = (2, 1601) if k == "grid" else (0.5, 6401)
        edited = [i for i in a.keys() | b.keys() if a.get(i) != b.get(i)]
        assert 0 < len(edited) < 400
        for key in edited:
            x, y = step * (key % cols) - 1600, 1152 - step * (key // cols)
            assert -959 <= x <= -937 and 277 <= y <= 298
        print("east approach", k, len(edited))
        grade[k] = merge(k, before[k], after[k], grade[k])
    assert len(grade["refine"]) <= 50000
    out[path] = pinned(zipped(head, raw), HS48_OS)
    files = {p["path"]: p for p in atlas["layers"]}
    stamp = digest(prior)
    updated = digest(out[path])
    owned = [
        "roadbed",
        "central",
        "taishan",
        "districts",
        "northbank",
        "sitefit",
        "tsexpress",
    ]
    for key in owned:
        file = "campus/" + key + ".bin.gz"
        dest = Path("public") / file
        old = baseline(dest)
        if dest != path:
            payload = gzip.decompress(old)
            header = unpack(payload)[0]
            expected = (
                1
                if key == "sitefit"
                else sum(
                    p.get("survey", {}).get("road") == stamp
                    for p in header.get("placements", [])
                )
            )
            assert expected and expected == payload.count(stamp.encode()), (
                key,
                expected,
            )
            # Replace only the equal-length upstream digest. Even whitespace,
            # lamp masks, remote site bytes and face ordering stay intact.
            new = payload.replace(stamp.encode(), updated.encode())
            out[dest] = pinned(gzip.compress(new, compresslevel=8, mtime=0), HS48_OS)
        signed = files[file]
        current = dest.read_bytes()
        assert signed == ref(file, current)
        if current not in (old, out[dest]):
            raise ValueError("Intervening survey. Rebase before replacing " + file)
        changes[file] = (digest(current), digest(out[dest]))
        signed.update(ref(file, out[dest]))
