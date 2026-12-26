# SPDX-License-Identifier: GPL-3.0-only
"""Build an offline tree picker from the mounted map without editing the game.

Requires the engine's locked Node dependencies. Height review, walk evidence,
a local HTML game and individual high-resolution flight sectors are optional.
"""

import argparse
import gzip
import hashlib
import json
import math
import mmap
import re
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import quote

HERE = Path(__file__).resolve().parent
ENGINE = HERE.parents[1] / "engine"
TEMPLATE = HERE / "tree_map"


def read(path):
    return json.loads(path.read_bytes())


def require(value, message):
    if not value:
        raise ValueError(message)


def digest(blob):
    return hashlib.sha256(blob).hexdigest()


def script(data):
    """User-supplied source names stay data even inside a script element."""
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"), allow_nan=False).replace("<", r"\u003c")


def colour(path, manifest, geometry):
    binary = path.read_bytes()
    require(
        len(binary) == manifest["bytes"] and digest(binary) == manifest["sha256"],
        f"stale flight image: {path.name}",
    )
    data = gzip.decompress(binary)
    end = 4 + int.from_bytes(data[:4], "little")
    header = json.loads(data[4:end])
    require(header["geometry"] == geometry and header["box"] == manifest["box"], "unrelated aerial")
    rgb = data[end : end + header["albedo"]]
    require(rgb[:4] == b"RIFF" and rgb[8:12] == b"WEBP" and len(rgb) == header["albedo"], "bad colour plate")
    return rgb


def layers(engine, index, fixed):
    overview = read(engine / "content/authoring/overflight.json")
    sectors = read(engine / "content/authoring/flight-regions.json")
    source = sectors["source"]
    parent = read(engine / "content/campus/atlas.json")
    for key in ("contact", "geometry"):
        require(
            index[key] == fixed[key] == overview[key] == source[key] == parent[key]["sha256"], f"mixed {key}"
        )
    require(index["layers"] == [[q["path"], q["sha256"]] for q in parent["layers"]], "different layer order")
    require([p for p, _ in index["layers"]] == fixed["layers"], "different survey layers")
    require(
        overview["layers"] == source["layers"] == dict(index["layers"]),
        "rebake flight maps after a layer change",
    )
    require(
        overview["models"] == source["models"] == {q["asset"]: q["sha256"] for q in fixed["files"]},
        "rebake flight maps after a model change",
    )
    require(
        source["projection"] == overview["projection"]
        and parent["source"] == fixed["source"] == overview["source"] == source["source"],
        "mismatched flight source",
    )
    require(source["box"] == overview["box"], "different world extents")
    return overview, sectors["tiles"]


def current(engine, directory, *, views=False, verify=False):
    def run(script, target, *options):
        path = directory / target
        subprocess.run(
            ["node", "--import", "tsx", "scripts/inspection/" + script, str(path), *options], cwd=engine, check=True
        )
        return read(path)

    inspector = "library/tree-stands.ts" if views else "library/tree-roots.ts"
    flags = ["--verify"] if verify else []
    return run(inspector, "roots.json", *flags), run("sitefit/survey.ts", "fixed.json")


def check_locations(rows, points):
    """Game links have two shapes. Never invent a camera at the tree origin."""
    anchors = {q["id"]: q["p"] for q in points}
    for row in rows:
        view = row.get("approach") or {}
        x, _, z = row["p"]
        delta = view.get("distance")
        require(isinstance(delta, (int, float)) and math.isfinite(delta) and delta >= 0, "missing approach")
        if "anchor" in view:
            p = anchors.get(view["anchor"])
            require(p and not view.get("location"), "invalid fallback")
            require(abs(math.hypot(x - p[0], z - p[2]) - delta) <= 0.501, "moved fallback")
        else:
            pin = re.fullmatch(r"here_(-?\d{1,6})_(-?\d{1,6})_(\d{1,3})_0_840", view.get("location", ""))
            require(pin and view.get("support"), "unsupported approach")
            a, b, yaw = map(int, pin.groups())
            require(-15650 <= a <= 15650 and -7970 <= b <= 11170 and yaw < 360, "invalid postcard")
            require(abs(math.hypot(x - a / 10, z + b / 10) - delta) <= 0.051, "moved approach")


def checked_rows(index, contacts=None, nearby=None):
    rows = index["rows"]
    require(rows and len({r["id"] for r in rows}) == len(rows), "duplicate tree addresses")
    for row in rows:
        addresses = row.get("addresses")
        if addresses:
            require(
                {addresses["before"], addresses["current"]} == {row["id"], row.get("alias", row["id"])},
                "transplant addresses do not match the published ID",
            )
    aliases = [r[k] for r in rows for k in ("alias","earlier") if r.get(k)]
    require(
        len(set(aliases)) == len(aliases) and not set(aliases).intersection(r["id"] for r in rows),
        "ambiguous former address",
    )
    if contacts is None:
        require(nearby is None, "a neighborhood report requires centre observations")
        return rows
    require(index["world"] == contacts["world"], "outdated contact report")
    if nearby is not None:
        require(index["world"] == nearby["world"], "outdated neighborhood report")
        require(
            [p["id"] for p in nearby["points"]] == [p["id"] for p in contacts["points"] if p["source"] is None],
            "different neighborhood selection",
        )
    missing = {p["id"]: p for p in nearby["points"]} if nearby else {}
    out = []
    for row, note in zip(rows, contacts["points"], strict=True):
        require(
            row["id"] == note["id"] and row["p"] == note["p"] and row["host"] == note["host"],
            "changed tree record",
        )
        item = {**row, "mesh": note["source"], "gap": note["deltaM"]}
        if note["source"] is None:
            item["review"] = missing.get(row["id"], {"kind": "missing"})
        out.append(item)
    return out


def routes(paths, world):
    output = []
    for path in paths:
        evidence = read(path)
        require(evidence["version"] == world, "walk belongs to a different world")
        for record in evidence["report"]:
            # Do not mirror an untested direction. Encode both actual traces.
            if record["error"] or record["wet"] or record["air"]:
                raise ValueError("unresolved walk: " + record["name"])
            points = []
            for x, _, z in record["trace"]:
                if not points or math.hypot(x - points[-1][0], z - points[-1][1]) > 0.7:
                    points.append([round(x, 2), round(z, 2)])
            require(points, "empty walk")
            x, _, z = record["trace"][-1]
            points.append([round(x, 2), round(z, 2)])
            output.append(points)
    return output


def tiles(target, engine, manifest, geometry):
    pages = []
    for item in manifest:
        require(re.fullmatch(r"sector--?\d+--?\d+\.bin\.gz", item["file"]), "invalid tile name")
        data = colour(engine / "public/campus/flight" / item["file"], item, geometry)
        sha = digest(data)
        dest = target.parent / "tree-map-pages" / (sha + ".webp")
        if dest.exists():
            require(digest(dest.read_bytes()) == sha, "modified local tile")
        else:
            dest.parent.mkdir(parents=True, exist_ok=True)
            with dest.open("xb") as out:
                out.write(data)
        pages.append({"box": item["box"], "image": dest.relative_to(target.parent).as_posix()})
    return pages


def render(payload):
    style = (TEMPLATE / "map.css").read_text(encoding="utf-8")
    logic = (TEMPLATE / "map.js").read_text(encoding="utf-8")
    html = (TEMPLATE / "map.html").read_text(encoding="utf-8")
    return html.replace("/*STYLE*/", style).replace("/*LOGIC*/", logic).replace("/*DATA*/", script(payload))


def check_game(path, world):
    """The optional link must open an offline copy of this specific campus."""
    marker = b'<script type="application/json" id="wushan-build">'
    with path.open("rb") as f, mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ) as data:
        start = data.find(marker)
        require(start >= 0, "no game manifest")
        start += len(marker)
        end = data.find(b"</script>", start)
        require(end >= 0 and data.find(b'id="payload-0">', end) >= 0, "expected a standalone game")
        info = json.loads(data[start:end])
    require(info.get("maps", {}).get("campus", {}).get("version") == world, "different campus version")


def build(out, engine=ENGINE, contacts=None, context=None, walks=(), detail=False, game=None, verify=False):
    from base64 import b64encode

    require(not verify or game is not None, "--verify-arrivals requires --game")
    require(not out.exists() and out.suffix.lower() == ".html", "choose a new HTML path")
    if game is not None:
        require(
            game.is_file() and game.suffix.lower() == ".html" and game.parent.resolve() == out.parent.resolve(),
            "place the optional game HTML beside the tree map",
        )
    with tempfile.TemporaryDirectory() as temp:
        index, fixed = current(engine, Path(temp).resolve(), views=game is not None, verify=verify)
    if game is not None:
        check_game(game, index["world"])
        check_locations(index["rows"], fixed["points"])
    overview, regions = layers(engine, index, fixed)
    aerial = colour(engine / "public/campus/overflight.bin.gz", overview, index["geometry"])
    rows = checked_rows(index, read(contacts) if contacts else None, read(context) if context else None)
    anchors = [{k: r[k] for k in ("id", "name", "p")} for r in fixed["points"]]
    require(anchors, "no game locations")
    data = {
        "world": index["world"],
        "trees": rows,
        "anchors": anchors,
        "box": overview["box"],
        "aerial": "data:image/webp;base64," + b64encode(aerial).decode("ascii"),
        "game": "./" + quote(game.name) if game else "",
        "aliases": sum(bool(t.get("alias")) for t in rows),
        "contacts": contacts is not None,
        "neighborhood": context is not None,
        "routes": routes(walks, index["world"]),
        "tiles": tiles(out, engine, regions, index["geometry"]) if detail else [],
    }
    page = render(data)
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.open("x", encoding="utf-8") as f:
        f.write(page)
    print(
        index["world"][:12],
        len(rows),
        "trunks,",
        data["aliases"],
        "address pairs,",
        len(data["tiles"]),
        "tiles,",
        out,
    )


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("output", type=Path)
    cli.add_argument("--contacts", type=Path, help="root-contacts.json from a matching --review")
    cli.add_argument("--context", type=Path, help="optional root_neighborhood.py report")
    cli.add_argument(
        "--walk", type=Path, action="append", default=[], help="reliefWalk.ts report, repeat as needed"
    )
    cli.add_argument("--detail", action="store_true", help="use matching local WebP flight pages on zoom")
    cli.add_argument("--game", type=Path, help="optional sibling HTML game")
    cli.add_argument("--verify-arrivals", action="store_true", help="replay every game link before export")
    args = cli.parse_args()
    build(args.output, ENGINE, args.contacts, args.context, args.walk, args.detail, args.game, args.verify_arrivals)
