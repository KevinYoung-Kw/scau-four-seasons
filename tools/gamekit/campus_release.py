# SPDX-License-Identifier: MIT
"""Compare the *selected* playable map with the installed campus in this checkout.

An intact release can still be an older map. Extra hashed files left on Pages
for previous sessions must never count as currently installed content.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from runtime import ROOT, Release


def compare(release, sites, atlas, sectors, overview):
    world = release.world
    current = release.manifest["maps"]["campus"]
    entities = {row["id"]: row for row in world["entities"]}
    paths = current["paths"]
    errors = []

    def check_file(label, path, expected):
        if not path or release.hashes.get(path) != expected:
            errors.append(label)

    installed = [s for s in sites if s["status"] == "installed"]
    for site in installed:
        asset, owner = site["asset"], site["owner"]
        name = f'{site["name"]} ({asset})'
        if entities.get(owner, {}).get("view", {}).get("asset") != asset:
            errors.append(f"{name} 实体 {owner}")
        for key in site["anchors"]:
            if key not in entities:
                errors.append(f"{name} 出发点 {key}")
        if world["models"].get(asset, {}).get("sha256") != site["glbSHA256"]:
            errors.append(f"{name} 模型签名")
        check_file(f"{name} 加载路径", paths.get(asset), site["glbSHA256"])

    # Layer order affects support selection. Match the compiled world AND
    # the transport paths, including terrain patches outside the site list.
    surface, compiled = current["surface"], world["atlas"]
    for key in ("navigation", "cover", "finishes", "contact"):
        if compiled[key] != atlas[key]:
            errors.append(atlas[key]["path"])
        check_file(key, surface.get(key), atlas[key]["sha256"])
    layers = atlas["layers"]
    if compiled["layers"] != layers or len(surface["layers"]) != len(layers):
        errors.append("地面碰撞层或装配顺序有变化")
    paths_in_order = surface["layers"]
    for i, item in enumerate(layers):
        path = paths_in_order[i] if i < len(paths_in_order) else None
        check_file(item["path"], path, item["sha256"])

    check_file("校园航拍", current.get("overflight"), overview["sha256"])
    flights = current.get("sectors", [])
    if len(flights) != len(sectors):
        errors.append("航拍分区数量")
    for source, tile in zip(sectors, flights):
        if source["box"] != tile["box"]:
            errors.append(f'{source["file"]} 分区范围')
        check_file(source["file"], tile["path"], source["sha256"])
    if errors:
        raise ValueError("运行地图与源码不符，检查以下项目\n" + "\n".join(errors))
    return len(installed), len(layers), len(sectors)


def check(release):
    content = ROOT / "engine/content"

    def load(name):
        return json.loads((content / name).read_bytes())

    counts = compare(release, load("authoring/districts/index.json")["sites"],
                     load("campus/atlas.json"), load("authoring/flight-regions.json")["tiles"],
                     load("authoring/overflight.json"))
    print("地图核对 · 已装配地点 %d · 地面层 %d · 航拍分区 %d" % counts)


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("site", type=Path, help="已构建的完整试玩站或 gh-pages 工作树")
    game = Release(cli.parse_args().site)
    game.verify()
    check(game)
