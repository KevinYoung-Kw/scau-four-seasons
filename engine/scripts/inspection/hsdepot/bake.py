# SPDX-License-Identifier: MIT
"""Re-survey the parcel yard using the signed #40/#48 inputs. Run in engine/."""

import argparse
import gzip
import json
import math
import shutil
import subprocess
import sys
from functools import cache
from pathlib import Path
from tempfile import TemporaryDirectory

HERE = Path(__file__).resolve().parent
HS = HERE.parent / "hs48"
sys.path.insert(0, str(HS))
import install as survey
from district import ROOT, Source, pack_model, split

sys.path.insert(0, str(HERE))
import east_assembly
from gzip_stamp import HS48_OS, pinned
from rebase import compact, digest, ref, unpack, zipped
from spans import restore

BASE = "f95618f01bcd53fdd6eea5b169de0c740aaf7a26"
CURRENT = ("delivery", "ten", "parcel", "bank", "streets", "sorting", "nine", "upper")
LAYER = Path("public/campus/hsreal.bin.gz")
INDEX = ROOT / "index.json"
SURFACES = Path("src/view/roadSurfaces.json")
DECK = Path("src/adapters/commonsDecks.json")
TRUNKS = Path("src/view/botany/treeProfiles.json")
ATLAS = Path("content/campus/atlas.json")


@cache
def baseline(path):
    return survey.prior(str(path), BASE)


def stage(work, reuse):
    if not reuse:
        subprocess.run(
            [sys.executable, "-I", "-B", HS / "prepare.py", work], check=True
        )
        (work / "output").rename(work / "reference")
        (work / "output").mkdir()
    pins = json.loads((HS / "pins.json").read_bytes())
    for module in CURRENT:
        key = "tools/gamekit/huashan_" + module + ".py"
        data = (Path("..") / key).read_bytes()
        assert key in pins["files"]
        pins["files"][key] = digest(data)
        (work / "audited" / Path(key).name).write_bytes(data)
    for name, expected in pins["files"].items():
        if digest((work / "audited" / Path(name).name).read_bytes()) != expected:
            raise ValueError("Unexpected input: " + name)
    shutil.copyfile(HERE / "depot_seams.py", work / "audited/depot_seams.py")
    shutil.copyfile(HERE / "east_join.py", work / "audited/east_join.py")
    pins["outlet"] = digest((HERE / "east_join.py").read_bytes())
    pins["transition"] = digest((HERE / "east_assembly.py").read_bytes())
    _, edges = east_assembly.court(
        Source(gzip.decompress(baseline(Path("public/models/hscourts.glb.gz")))),
        json.loads(gzip.decompress(baseline(ROOT / "huashan-courts.json.gz"))),
    )
    (work / "inputs/edge.json").write_bytes(compact(edges))
    pins["junction"] = digest((HERE / "depot_seams.py").read_bytes())
    pins["generator"] = digest((HS / "generate.py").read_bytes())
    shutil.copyfile(HS / "generate.py", work / "generate.py")
    subprocess.run(
        [sys.executable, "-I", "-B", work / "generate.py", "--ride-bays"], check=True
    )
    return pins


def stem_profile(out, hs, sockets):
    """Only transfer the old wash when both physical trees still match."""
    data = baseline(TRUNKS)
    old = json.loads(data)
    (profile,) = [p for p in old["forest"] if p["asset"] == "hscourts"]
    prior = profile["sha256"]
    path = Path("public/models/hscourts.glb.gz")
    (placement,) = [p for p in hs["placements"] if p["asset"] == profile["asset"]]
    target = digest(out[path])
    if prior != digest(baseline(path)) or target != placement["sha256"]:
        raise ValueError("Old or new tree host is unsigned")
    sizes = {t[0]: t[-2:] for t in placement["treeSizes"]}
    points = {t[0]: t[-3:] for t in placement["trees"]}
    if {r["id"] for r in profile["trunks"]} != set(sizes):
        raise ValueError("Changed measured tree set")
    for row, (x, z, _, radius, height) in zip(profile["trunks"], sockets, strict=True):
        tree = row["id"]
        a, _, b = points[tree]
        if (
            (row["x"], row["z"], row["radius"], row["height"])
            != (x, -z, radius, height / 100)
            or (a, b) != (round(x * 100), round(-z * 100))
            or sizes[tree] != [round(radius / 0.045 * 100), height]
        ):
            raise ValueError("Re-survey tree " + str(tree))
    if data.count(prior.encode()) != 1:
        raise ValueError("Ambiguous tree host")
    out[TRUNKS] = data.replace(prior.encode(), target.encode())


def finish_profiles(out):
    """Regenerate road face selections against the signed replacement mesh.

    The asphalt command spans are face indices, not material names. Reusing
    the previous ranges after cutting the east road would select other faces.
    """
    book = json.loads(baseline(DECK))
    catalog = Path("content/authoring/districts/index.json")
    pack = json.loads(baseline(survey.PACK))
    with TemporaryDirectory(prefix="hsdepot-decks-") as temp:
        root = Path(temp)
        for path in (survey.PACK, catalog):
            (root / path).parent.mkdir(parents=True, exist_ok=True)
            (root / path).write_bytes(baseline(path))
        for name in book:
            path = Path("public") / pack["models"][name]
            (root / path).parent.mkdir(parents=True, exist_ok=True)
            (root / path).write_bytes(out[path] if path in out else baseline(path))
        target = root / "book.json"
        subprocess.run(
            [
                sys.executable,
                "-B",
                str(HERE.parent / "sitefit/commons.py"),
                "--engine",
                str(root),
                str(target),
            ],
            check=True,
        )
        fresh = target.read_bytes()
    new = json.loads(fresh)
    if new.keys() != book.keys() or {k for k in book if book[k] != new[k]} != {
        "hscourts"
    }:
        raise ValueError("Unexpected surface masks outside the east join")

    def other_parts(data):
        return [
            part
            for part in data["hscourts"]["parts"]
            if part["name"] != "hscourts-road_mesh-0"
        ]

    if other_parts(book) != other_parts(new):
        raise ValueError("Court entrance materials changed")
    out[DECK] = fresh


def build(work, pins):
    def read(key, before=False):
        folder = "before" if before else "output"
        return json.loads((work / folder / (key + ".json")).read_bytes())

    def pretty(data):
        return (json.dumps(data, indent=2, ensure_ascii=False) + "\n").encode()

    for f in (
        "paths.json",
        "navigation.json",
        "costs.bin",
        "visits.json",
        "treeSockets.json",
        "fit.json",
    ):
        if (work / "output" / f).read_bytes() != (work / "reference" / f).read_bytes():
            raise ValueError("Unexpected input outside the parking survey: " + f)
    # Only shorten the obsolete flat apron where it covered the live lane.
    steps = json.loads((work / "reference/steps.json").read_bytes())
    moved = 0
    for tri in steps["hscourts-lower"]:
        for p in tri:
            if p[0] == -945.76 and p[2] == 4.41:
                assert p[1] in (282.92, 287.5)
                p[0] = -958
                moved += 1
    assert moved == 3 and steps == read("steps")
    was = json.loads((work / "reference/boxes.json").read_bytes())
    keys = read("ride-bays")
    assert len({v["key"] for v in keys}) == len(keys) == 29
    boxes = read("boxes")
    for k, prior in was.items():
        if k == "hscourts-lower":
            removed = [b for b in prior if b not in boxes[k]]
            added = [b for b in boxes[k] if b not in prior]
            assert len(removed) == len(keys)
            assert [b for b in prior if b not in removed] == [
                b for b in boxes[k] if b not in added
            ]
            # These are the surveyed stair pier and the gable it joins.
            # Neither box may reach the 2.06 m flight or cover the landing.
            assert len(added) == 2
            for i, x, y, width, depth in (
                (0, -988.772, 300.841, 0.722, 0.746),
                (1, -988.548, 305.432, 0.167, 9.434),
            ):
                p, size, yaw = added[i]
                assert p[:2] == [x, y] and size[:2] == [width, depth] and yaw == 0
                assert x + width / 2 < -988.23
            for bay in keys:
                x, y, _ = bay["at"]
                assert (
                    len(
                        [
                            b
                            for b in removed
                            if abs(b[0][0] - x) < 0.1 and abs(b[0][1] - y) < 0.1
                        ]
                    )
                    == 1
                )
        else:
            assert boxes[k] == prior
    hs, payload = unpack(gzip.decompress(baseline(LAYER)))
    # Retire only the replaceable lower-court slab pages. contact_pages
    # reconstructs both the pavement and the rail set from surveyed geometry.
    clean, body, pos = [], bytearray(), 0
    for row in hs["pages"]:
        end = pos + row[3] * 18
        if row[2] != "hsreal-lower-paving":
            clean.append(row)
            body += payload[pos:end]
        pos = end
    assert pos == len(payload)
    hs["pages"] = clean
    payload = survey.ground.contact_pages(hs, bytes(body), read)

    src = Source((work / "output/hscourts.glb").read_bytes())
    revised = split(src, work / "output", "hscourts", 6, read, pins)
    # Don't churn unrelated districts or regress the later plaza, bridge,
    # navigation or delivery truck work by importing a complete #48 atlas.
    out = {}
    old = json.loads(baseline(INDEX))
    assert set(revised) <= {site["asset"] for site in old["sites"]}
    for item in old["sites"]:
        name = item["asset"]
        if name not in revised and name != "hscourts":
            continue
        glb = Path("public/models/" + name + ".glb.gz")
        ident = ROOT / (item["id"] + ".json.gz")
        prior = Source(gzip.decompress(baseline(glb)))
        page = json.loads(gzip.decompress(baseline(ident)))
        if name == "hscourts":
            draws, _ = east_assembly.court(prior, page)
            material = prior
        else:
            draws = restore(prior, page, src, revised[name])
            material = src
        if draws is None:
            continue
        blob, objects, bounds, materials = pack_model(material, draws)
        triangles = sum(obj["triangles"] for obj in objects)
        print("rebuilt", name, item["triangles"], "->", triangles)
        assert materials == page["materials"]
        title = "Qiongkura · 349aa44 / 华山快递站 · 通行与共享车位"
        info = {
            "source": title,
            "sha256": digest(compact(pins)),
            "glbSHA256": digest(blob),
        }
        page.update(info, objects=objects)
        out[ident] = pinned(
            gzip.compress(compact(page), compresslevel=8, mtime=0), HS48_OS
        )
        out[glb] = blob
        item.update(
            info,
            bytes=len(out[ident]),
            digest=digest(out[ident]),
            triangles=triangles,
            bounds=bounds,
        )
        assert hs["models"][name] == digest(baseline(glb))
        hs["models"][name] = digest(blob)
        for placement in hs["placements"]:
            if placement["asset"] == name:
                placement["sha256"] = digest(blob)
        left, south, right, north = hs["regions"][name]
        hs["regions"][name] = [
            min(left, math.floor(bounds[0][0])),
            min(south, math.floor(bounds[0][2])),
            max(right, math.ceil(bounds[1][0])),
            max(north, math.ceil(bounds[1][2])),
        ]
    finish_profiles(out)
    stem_profile(out, hs, read("treeSockets"))
    old["lowerCourt"] = pins["files"]
    out[INDEX] = pretty(old)
    out[LAYER] = pinned(zipped(hs, payload), HS48_OS)
    path = str(LAYER.relative_to("public"))
    # A later delivery may have added layers or paint outside this site.
    # Substitute just the mounted signed reference in each present manifest.
    current = LAYER.read_bytes()
    previous = digest(current)
    atlas = json.loads(ATLAS.read_bytes())
    entry = next(v for v in atlas["layers"] if v["path"] == path)
    if entry["sha256"] != previous:
        raise ValueError("Stale Huashan layer before projection")
    entry.update(ref(path, out[LAYER]))
    changes = {path: (previous, entry["sha256"])}
    east_assembly.road_grade(
        json.loads((work / "reference/bed.json").read_bytes()),
        read("bed"),
        atlas,
        baseline,
        out,
        changes,
    )
    out[ATLAS] = compact(atlas) + b"\n"
    paint = json.loads(SURFACES.read_bytes())
    for area in paint["parcels"]:
        layers = area.get("layers", {})
        for key, (before, after) in changes.items():
            if key in layers:
                if layers[key] != before:
                    raise ValueError("Reproject road paint first: " + area["id"])
                layers[key] = after
    out[SURFACES] = compact(paint) + b"\n"
    print("layer", entry)
    return out


def check_mount(output):
    """Never restore yesterday's campus over a later district revision."""
    owned = {p.name.split(".")[0] for p in output if p.name.endswith(".glb.gz")}

    def untouched(data):
        header, payload = unpack(gzip.decompress(data))
        remaining = []
        offset = 0
        for row in header["pages"]:
            end = offset + row[3] * 18
            if row[2] not in {
                "hsreal-east-rail",
                "hsreal-east-steps",
                "hsreal-lower-paving",
            }:
                remaining.append((row, payload[offset:end]))
            offset = end
        del header["pages"]
        for asset in owned:
            for key in ("models", "regions"):
                header[key].pop(asset, None)
        for item in header["placements"]:
            if item["asset"] in owned:
                item.pop("sha256")
        return header, remaining

    # Accept the mounted release or a repeat of this exact bake. Even
    # changes made by another contributor inside our own site need a rebase.
    for dest in (
        LAYER,
        DECK,
        TRUNKS,
        *(p for p in output if p.name.endswith((".glb.gz", ".json.gz"))),
    ):
        if dest.read_bytes() not in (baseline(dest), output[dest]):
            raise ValueError(
                "New authoring revision. Rebase before replacing " + str(dest)
            )

    if untouched(LAYER.read_bytes()) != untouched(output[LAYER]):
        raise ValueError(
            "Huashan outside the rebuilt pages changed. Rebase the survey."
        )

    def index_without_bays(data):
        info = json.loads(data)
        del info["lowerCourt"]
        info["sites"] = [s for s in info["sites"] if s["asset"] not in owned]
        return info

    if index_without_bays(INDEX.read_bytes()) != index_without_bays(output[INDEX]):
        raise ValueError("Huashan contributors changed. Rebase the survey.")
    for site in json.loads(INDEX.read_bytes())["sites"]:
        if site["asset"] in owned:
            model = Path("public/models") / (site["asset"] + ".glb.gz")
            page = ROOT / (site["id"] + ".json.gz")
            if (
                digest(model.read_bytes()) != site["glbSHA256"]
                or digest(page.read_bytes()) != site["digest"]
            ):
                raise ValueError("Unindexed local changes: " + site["asset"])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("work", type=Path)
    parser.add_argument(
        "--reuse", action="store_true", help="Reuse your own signed #48 stage"
    )
    how = parser.add_mutually_exclusive_group()
    how.add_argument("--write", action="store_true")
    how.add_argument("--verify", action="store_true")
    args = parser.parse_args()
    work = args.work.resolve()
    if Path.cwd() != HERE.parents[2]:
        parser.error("Run in engine/")
    pins = stage(work, args.reuse)
    output = build(work, pins)
    if args.write:
        check_mount(output)
    for path, data in output.items():
        if args.write:
            if path.read_bytes() != data:
                path.write_bytes(data)
        elif args.verify:
            if path.read_bytes() != data:
                raise ValueError("Stale " + str(path))
        else:
            target = work / "candidate" / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
    print("verified" if args.verify else "built", len(output), "files")


if __name__ == "__main__":
    main()
