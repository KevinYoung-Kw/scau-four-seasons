# SPDX-License-Identifier: MIT
"""Install the signed Huashan lower court without rewriting any web preview."""

import argparse
import gzip
import json
import subprocess
import sys
from functools import cache
from pathlib import Path
from tempfile import TemporaryDirectory

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from gzip_stamp import HS48_OS, pinned

sys.path.insert(0, str(HERE.parent / "hs40"))
from prepare import original as prior
from rebase import ATLAS, BED, LAYER, NAV, compact, put, ref, unpack, zipped

sys.path.insert(0, str(HERE))
import ground

PINS = json.loads((HERE / "pins.json").read_bytes())
BASE = PINS["base"]
FIT = "campus/sitefit.bin.gz"
PACK = Path("content/packs/campus.hsroads.json")


@cache
def original(file):
    return prior(str(file), BASE)


def pretty(obj):
    return (json.dumps(obj, ensure_ascii=False, indent=2) + "\n").encode()


def bake(work):
    out = {}
    atlas = json.loads(original(ATLAS))
    refs = {r["path"]: r for r in atlas["layers"]}
    refs[NAV] = atlas["navigation"]
    changes = {}

    def load(key):
        blob = original(Path("public") / key)
        assert ref(key, blob) == refs[key]
        return unpack(gzip.decompress(blob))

    def save(key, blob):
        blob = pinned(blob, HS48_OS)
        r = refs[key]
        before = r["sha256"]
        r.update(ref(key, blob))
        changes[before] = r["sha256"]
        out[Path("public") / key] = blob

    def read(name, before=False):
        return json.loads((work / ("before" if before else "output") / (name + ".json")).read_bytes())

    nav, costs = load(NAV)
    bed, raw = load(BED)
    fit, body = load(FIT)
    hs, payload = load(LAYER)
    costs = ground.survey(
        work, read, bed["roadbed"], fit["fit"], hs, nav, costs, load("campus/hs17.bin.gz")[0]
    )
    dorm = load("campus/hs17.bin.gz")[0]
    ground.trim_dorms(hs, fit["fit"], dorm)
    surface = unpack(gzip.decompress(original(Path("public") / atlas["contact"]["path"])))
    ground.roots(surface, bed["roadbed"], fit["fit"], dorm, hs, read("treeSockets"))
    save(NAV, zipped(nav, costs))
    bed["roadbed"]["navigation"] = refs[NAV]["sha256"]
    prev = refs[BED]["sha256"]
    save(BED, zipped(bed, raw))
    for key in ["districts", "central", "taishan", "northbank"]:
        name = "campus/" + key + ".bin.gz"
        src = gzip.decompress(original(Path("public") / name))
        meta = unpack(src)[0]
        owners = [p["survey"]["road"] for p in meta["placements"] if p.get("survey")]
        assert owners and all(h == prev for h in owners) and len(owners) == src.count(prev.encode())
        save(
            name,
            gzip.compress(src.replace(prev.encode(), refs[BED]["sha256"].encode()), compresslevel=8, mtime=0),
        )
    fit["fit"]["roadbed"] = refs[BED]["sha256"]
    save(FIT, zipped(fit, body))
    payload = ground.contact_pages(hs, payload, read)
    pack = json.loads(original(PACK))
    existing = {e["id"] for e in pack["entities"]}
    for r in read("visits"):
        if r["id"] not in existing:
            # The preview places visitors above the uncut raster.
            # Match the watched landing (cm), preserving the viewing axis.
            key = r["id"][8:]
            surface = {
                "lowsteps": -0.883,
                "locker": 0.912,
                "upperwalk": 5.852,
                "shedtop": 6.036,
                "westgarden": -2.908,
                "shore": -2.248,
                "lakegate": -0.44,
            }
            if key in (
                "dock",
                "sorting",
                "shelves",
                "outward",
                "yto",
                "jd",
                "checkout",
                "oversize",
                "glass",
                "arcade9",
                "parking9",
            ):
                r["p"][1] = 1.352
            if key in surface:
                r["p"][1] = surface[key]
            if key == "driver":
                r["anchor"]["aliases"].extend(["轻卡", "蓝色厢式轻卡", "厢式货车", "装卸区"])
            if key == "shelves":
                r["anchor"]["aliases"].extend(["华山快递站", "华山9栋快递站", "华山九栋快递站"])
                # Sight the middle shelf through the open glass aisle. A low
                # target puts the default third-person camera above the ceiling.
                r["anchor"]["target"] = [-987.27, 3.34, -276.16]
            if key == "sheds":
                # Centre the approach between the two fitted eaves.
                r["p"][2] = r["anchor"]["target"][2] = -(363.51 + 358.06) / 2
            pack["entities"].append(r)
    from approaches import links

    pack["paths"] = links(pack, read)
    from district import assets

    assets(work, read, original, hs, pack, out, PINS)
    out[PACK] = pretty(pack)
    # Bake with the canonical deck selector in an isolated, signed tree.
    # Unrelated assets must produce identical finish profiles.
    recipe = Path("src/adapters/commonsDecks.json")
    book = json.loads(original(recipe))
    with TemporaryDirectory(prefix="hs48-surfaces-") as temp:
        root = Path(temp)
        (root / PACK).parent.mkdir(parents=True)
        (root / PACK).write_bytes(out[PACK])
        catalog = Path("content/authoring/districts/index.json")
        (root / catalog).parent.mkdir(parents=True)
        (root / catalog).write_bytes(original(catalog))
        for asset in book:
            path = Path("public") / pack["models"][asset]
            (root / path).parent.mkdir(parents=True, exist_ok=True)
            (root / path).write_bytes(out[path] if path in out else original(path))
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
        out[recipe] = target.read_bytes()
    revised = json.loads(out[recipe])
    assert book.keys() == revised.keys()
    assert {k for k in book if book[k] != revised[k]} == {"hsyard", "hscourts", "hslane"}
    save(LAYER, zipped(hs, payload))
    for path in ("content/vehicles/links.json", "src/view/roadSurfaces.json"):
        data = original(Path(path))
        for old, new in changes.items():
            data = data.replace(old.encode(), new.encode())
        if path.endswith("roadSurfaces.json"):
            # Seven old lake-landing panels are now absent, even at LOD0.
            # Keep the remaining pavement and the #40 bridge projection.
            chunk = next(
                c
                for m in json.loads(data)["parcels"]
                if m["id"] == "lake"
                for c in m["chunks"]
                if c["page"] == "181bf4c80ada1e4e" and c["chunk"] == 8
            )
            signed = compact(chunk)
            cut = next(
                v for v in fit["fit"]["display"] if (v["page"], v["chunk"]) == (chunk["page"], chunk["chunk"])
            )
            removed = {j for i, n in cut["omit"] for j in range(i, i + n)}
            assert removed.intersection(chunk["paving"]) == {141, 212, 214, 215, 216, 1785, 1790}
            chunk["paving"] = [j for j in chunk["paving"] if j not in removed]
            chunk["panels"] = [v for v in chunk["panels"] if v[0] not in removed]
            assert data.count(signed) == 1
            data = data.replace(signed, compact(chunk))
        out[Path(path)] = data
    out[ATLAS] = compact(atlas) + b"\n"
    return out


def install(result, stage, apply):
    if stage:
        for file, data in result.items():
            put(stage / file, data)
        return
    # The bridge is installed after the lower courts. Verify its registered
    # bytes independently and retain that one subsequent layer. All other
    # atlas records, including their order, still have to match the bake.
    if ATLAS.is_file():
        installed = json.loads(ATLAS.read_bytes())["layers"]
        name = "campus/zijing.bin.gz"
        if any(layer["path"] == name for layer in installed):
            bridge = ref(name, (Path("public") / name).read_bytes())
            if installed[-1] != bridge:
                raise ValueError("Bridge signature or layer order changed, use --stage")
            expected = json.loads(result[ATLAS])
            expected["layers"].append(bridge)
            # The final bridge installer emits a canonical key ordering.
            result[ATLAS] = json.dumps(expected, sort_keys=True, ensure_ascii=False,
                                      separators=(",", ":"), allow_nan=False).encode() + b"\n"
    stale = [path for path, data in result.items() if not path.is_file() or path.read_bytes() != data]
    if not apply:
        if stale:
            raise ValueError("Changed: " + ", ".join(map(str, stale)))
        return
    for path in stale:
        if path.is_symlink():
            raise ValueError("symlink " + str(path))
        prior_file = subprocess.run(
            ["git", "show", BASE + ":engine/" + str(path)], capture_output=True, check=False
        )
        if prior_file.returncode:
            if not path.exists():
                continue
        elif path.is_file() and path.read_bytes() == prior_file.stdout:
            continue
        raise ValueError("Changed file: " + str(path) + "; rebase using --stage.")
    for file in stale:
        put(file, result[file])


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("work", type=Path)
    g = p.add_mutually_exclusive_group()
    g.add_argument("--stage", type=Path)
    g.add_argument("--install", action="store_true")
    args = p.parse_args()
    install(bake(args.work), args.stage, args.install)
