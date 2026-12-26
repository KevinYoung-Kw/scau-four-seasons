# SPDX-License-Identifier: MIT
"""Build the standalone home and atlas. The engine is built separately."""
import argparse
from html import escape
import sys
import base64
from hashlib import sha256
import json
from pathlib import Path
import re
from shutil import copyfile
from tempfile import TemporaryDirectory

SOURCE = Path(__file__).resolve().parent
sys.path.insert(0, str(SOURCE))
import credits
import discovery

COVER = SOURCE / "cover"
ATLAS = SOURCE / "atlas"
ICONS = ("apple-touch-icon.png", "favicon-32.png", "favicon.ico", "favicon.svg",
         "wushan-192.png", "wushan-512.png", "site.webmanifest")


def read(file):
    return file.read_text(encoding="utf-8")


def digest(script):
    return "'sha256-" + base64.b64encode(sha256(script.encode()).digest()).decode() + "'"


def page(src, dst, **parts):
    text = read(src)
    for key, val in parts.items():
        tag = "@@" + key + "@@"
        if text.count(tag) != 1:
            raise ValueError(f"{src.name} needs exactly one {tag}")
        text = text.replace(tag, val)
    if re.search(r"@@[A-Z]+@@", text):
        raise ValueError("Unresolved template field in " + src.name)
    dst.write_bytes(text.encode())


def cover(out):
    links = read(COVER / "links.js")
    script = read(COVER / "album.js") + "\n" + read(COVER / "entry.js")
    notices = read(COVER / "OFL-Iansui.txt") + "\n" + read(COVER / "LICENSE-MIT")
    graph = discovery.structured()
    page(COVER / "index.html", out / "index.html",
         META=discovery.head("", "游历华南农业大学", discovery.HOME),
         GRAPH=graph, POLICY=" ".join(map(digest, (links, script, graph))), LINKS=links,
         STYLE=read(COVER / "cover.css"), SCRIPT=script, NOTICES=notices)
    dest = out / "home"
    dest.mkdir()
    for f in sorted((COVER / "home").iterdir()):
        if not f.is_symlink() and f.is_file() and re.fullmatch(r"[a-z0-9-]+\.(webp|mp4)", f.name):
            copyfile(f, dest / f.name)
    required = {f"film-{s}.mp4" for s in ("spring", "summer", "autumn", "winter", "making")}
    required.update(f"leaf-{n:02d}.webp" for n in (6, 7, 8, 9, 10, 23, 24, 34))
    required.update(re.findall(r'src="\./home/([\w.-]+)"', read(out / "index.html")))
    missing = required - {f.name for f in dest.iterdir()}
    if missing:
        raise ValueError("Missing home media: " + str(sorted(missing)))
    for name in ICONS:
        copyfile(SOURCE / "icons" / name, out / name)


def travel_aliases():
    # Match loadSources("campus") for authored packs. Do not ship world data
    # or require a running game to search a destination in the directory.
    content = SOURCE.parents[1] / "engine/content"
    packs = content / "packs"
    locations = content / "campus/locations.json"
    names = {p["id"]: [p["name"], *p.get("aliases", [])] for p in json.loads(read(locations))}
    for path in sorted(packs.glob("*.json")):
        if path.is_symlink() or not path.is_file():
            raise ValueError("Invalid pack file " + path.name)
        pack = json.loads(read(path))
        if pack.get("map") != "campus":
            continue
        for entity in pack.get("entities", []):
            anchor = entity.get("anchor", {})
            if anchor.get("travel") and anchor.get("aliases"):
                names[entity["id"]] = anchor["aliases"]
    return names


def atlas(out):
    data = json.loads(read(ATLAS / "stops.json"))
    if data["game"] != "play.html" or data["web"] is not True:
        raise ValueError("Atlas must enter the local game")
    ids = set()
    names = travel_aliases()
    for site in data["menu"]:
        points = [p["id"] for p in site["points"]]
        if site["area"] not in data["zones"] or site["main"] not in points:
            raise ValueError("Unknown zone or main point: " + site["name"])
        for point in site["points"]:
            p = point["id"]
            if p in ids or not re.fullmatch(r"[a-z][a-z0-9_.-]{0,63}", p):
                raise ValueError("Invalid or duplicate point " + p)
            ids.add(p)
            if p in names:
                point["aliases"] = names[p]
    if ids != data["photos"].keys():
        raise ValueError("Missing or orphaned point photography")
    (out / "explore").mkdir()
    for pair in data["photos"].values():
        if len(pair) != 2:
            raise ValueError("Each point needs a large and small preview")
        for path in pair:
            if not re.fullmatch(r"\./explore/[a-f0-9]{24}\.webp", path):
                raise ValueError("Invalid preview path")
            f = ATLAS / path
            if f.is_symlink() or not sha256(f.read_bytes()).hexdigest().startswith(f.stem):
                raise ValueError("Preview content changed: " + path)
            copyfile(f, out / path)
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    places = "".join(f'<li><a href="./play.html#{s["main"]}">{escape(s["name"])}</a></li>' for s in data["menu"])
    summary = (f'用照片选择华南农业大学的出发点。浏览 {len(data["menu"])} 处地点、{len(ids)} 个入口，'
               '从紫荆桥、六一运动场或学生宿舍开始漫游。')
    page(ATLAS / "explore.html", out / "explore.html", STOPS=payload, PLACES=places,
         META=discovery.head("explore.html", "校园地图与出发点 · 游历华南农业大学", summary),
         STYLE=read(ATLAS / "explore.css"), SCRIPT=read(ATLAS / "explore.js"))
    return len(data["menu"]), len(ids)


def guide(out, places, points):
    people, _ = credits.people()
    profiles, signatures = credits.html(people)
    graph = discovery.structured(guide=True)
    page(COVER / "about.html", out / "about.html",
         META=discovery.head("about.html", "游历五山项目指南 · 玩法、校园模型、开源引擎与作者", discovery.INTRO),
         GRAPH=graph, POLICY=digest(graph), STYLE=read(COVER / "about.css"),
         COUNT=f"{places} 处地点、{points} 个出发点", PROFILES=profiles, SIGNATURES=signatures)
    copyfile(SOURCE.parents[1] / "docs/play/wushan.jpg", out / "wushan.jpg")
    (out / "sitemap.xml").write_bytes(discovery.sitemap().encode())


def landing(out):
    if out.is_symlink() or (out.exists() and (not out.is_dir() or any(out.iterdir()))):
        raise ValueError("Choose a new or empty staging directory")
    out.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=out.parent) as scratch:
        stage = Path(scratch) / "pages"
        stage.mkdir()
        cover(stage)
        places, points = atlas(stage)
        guide(stage, places, points)
        if out.exists():
            out.rmdir()
        stage.rename(out)
    print(f"首页与出发点已生成 · {places} 处地点 · {points} 个起点")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    landing(parser.parse_args().out)
