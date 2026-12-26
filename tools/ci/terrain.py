# SPDX-License-Identifier: MIT
"""Offline ground checks. Run 'inputs' from source, 'world' against the installed map."""
import argparse
import json
import math
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[2]
ENGINE = ROOT / "engine"
TESTS = (
    "map-art", "art-inventory", "map-models", "map-district-catalog", "map-library", "map-gallery", "map-parkway", "map-junctions", "transit",
    "site-fit", "map-huashan", "map-roadbed", "map-roadbed-land", "map-roadbed-edges",
    "map-roadbed-clip", "map-roadbed-shore", "map-roadbed-arcade", "road-shoulder",
    "gate-apron", "map-ground-backdrop", "contact-layers", "surface-layers", "surface-decks",
    "map-site-cuts", "map-site-stream", "map-terraces", "map-rigid-placements", "map-ascent-access",
    "map-ascent-roof", "garden-bays", "garden-finishes", "garden-upgrade", "grounds",
    "site-planting", "map-ground", "water", "map-ascent-qilin", "map-gates",
    "zijing", "taishan-express", "pathing", "fleet",
    "map-shore", "map-threshold", "footpath-assembly", "garage-overhead", "botany", "tree-finishes",
    "survey-road-support", "shore-assembly", "west-street", "relief-restore", "tree-stands",
)


def need(ok, message):
    if not ok:
        raise ValueError(message)


def points(vertices, label):
    need(isinstance(vertices, list) and len(vertices) >= 2, label + " 线段缺少端点")
    for p in vertices:
        need(isinstance(p, list) and len(p) == 2 and
             all(type(x) in (int, float) and math.isfinite(x) for x in p), label + " 坐标无效")
    lengths = [math.dist(p, q) for p, q in zip(vertices, vertices[1:])]
    need(min(lengths) > 0, label + " 有连续重合端点")
    return sum(lengths)


def network(roads, alignment):
    """Check the survey and its stored index, without Blender or downloading a mother scene."""
    need(roads and isinstance(alignment, dict) and alignment, "缺失道路或对齐线")
    seen = set()
    for r in roads:
        key = r["id"], r["part"]
        need(all(type(v) is int for v in key), "路段编号无效")
        label = "way %d.%d" % key
        need(key not in seen, label + " 重复")
        seen.add(key)
        need(math.isfinite(r["width_m"]) and r["width_m"] > 0, label + " 路宽无效")
        length = points(r["xy"], label)
        x, y = zip(*r["xy"])
        # Bounds are recorded to a millimetre, lengths to a centimetre.
        actual = (min(x), min(y), max(x), max(y))
        need(len(r["bbox"]) == 4 and all(abs(p-q) <= .00051 for p, q in zip(r["bbox"], actual)),
             label + " 范围与折线不符")
        need(abs(length - r["length_m"]) <= .0051, label + " 长度与折线不符")
    for key, path in alignment.items():
        need(key.strip(), "对齐线编号无效")
        points(path, "alignment " + ascii(key)[:100])
    return len(seen), len(alignment)


def inputs():
    path = ROOT / "src/campus/terrain74"
    folder = path / "inputs"
    roads, lines = network(json.loads((folder / "geo/base.json").read_bytes())["roads"],
                           json.loads((folder / "terrain74/alignment.json").read_bytes()))
    with zipfile.ZipFile(path / "street-seeds.npz") as archive:
        members = archive.namelist()
        need("doors.npy" in members and len(members) == len(set(members)), "缺少门口记录或街道数据重复")
        need(archive.testzip() is None, "街道数据损坏")
    for args in (["-m", "unittest", "discover", "-s", "src/campus/terrain74", "-p", "test_download.py"],
                 ["tools/site_patch/tests/test_anchor.py"]):
        subprocess.run([sys.executable, "-IB", *args], check=True, cwd=ROOT)
    return f"{roads} 条底图路段，{lines} 组对齐线，街道数据完整性和锚点工具。未运行 Blender 回装。"


def unit_count(tap):
    counts = {name: int(n) for name, n in re.findall(
        r"^# (tests|pass|fail|skipped|cancelled|todo) (\d+)\s*$", tap, re.MULTILINE)}
    need(counts.get("tests", 0) > 0 and counts["tests"] == counts.get("pass")
         and all(counts.get(k) == 0 for k in ("fail", "skipped", "cancelled", "todo")),
         "地形测试未运行完整，请查看 TAP 输出")
    return counts["tests"]


def evidence(landings, crossings, replays):
    need(landings and len({r["id"] for r in landings}) == len(landings), "落点缺失或重复")
    for r in landings:
        need(r.get("okay") is True and r.get("grounded") is True and r.get("support") and
             not r.get("fail") and 0 <= r["diff"] < .17, "落脚或支撑异常 " + ascii(r["id"]))
    pairs = [("north", "south"), ("west", "east")]
    vehicles = ("fleet.blue", "fleet.yellow")
    expected = {("campus."+a+"-link", "campus."+b+"-link", v)
                for pair in pairs for a, b in (pair, pair[::-1]) for v in vehicles}
    need(len(crossings) == len(expected) and {(r["start"], r["end"], r["id"]) for r in crossings} == expected
         and all(r["grounded"] and not r["errors"] and not r.get("riding") and r["gap"] < .42
                 for r in crossings), "缺少双向过桥或下车证据")
    runs = {v+"-"+k for v in ("blue", "yellow") for k in ("gallery", "bank-118", "bank-270")}
    need(len(replays) == len(runs) and {r["label"] for r in replays} == runs
         and all(r["exactReplay"] is True for r in replays), "缺少坡道、岸线或回放证据")
    return (len(landings), len(crossings), len(replays), [r for r in landings if r.get("hit")])


def arrivals(routes, landings):
    """Require a route for every landing in the same build, including linked floors."""
    expected = {r["id"]: r["version"] for r in landings}
    need(expected and len(routes) == len(expected) and {r["id"] for r in routes} == set(expected),
         "步行导航与传送点清单不符")
    for row in routes:
        key = row["id"]
        leg = row["route"]
        need(row.get("version") == expected[key] and row.get("ok") is True and
             leg.get("reachable") is True and not leg.get("approach") and 0 <= row["gap"] < .75,
             "步行导航未抵达 " + ascii(key))
        if leg.get("transfer"):
            transfer = row.get("transfer") or {}
            need(leg["transfer"].get("destination") == key and transfer.get("ok") is True and
                 transfer.get("arrived") is True and 0 <= transfer["landing"] < .75 and
                 0 <= transfer["gap"] < .75, "缺少实际换层与抵达证据 " + ascii(key))
    return len(routes)


def departures(plan, records, landings):
    """A broad box can clip a tree or a stair riser. Check real fixed-step exits."""
    need(plan and set(records) == set(plan), "缺少出发路线")
    checked = set()
    for name, leg in plan.items():
        mark = leg["from"]
        row = records[name]
        need(row.get("version") == landings.get(mark) and mark in landings and
             row.get("from") == mark and row.get("path") == leg["path"], "出发路线与落点版本不符")
        need(row.get("passed") is True and row.get("swimming") == 0 and row["longest"] <= 25 and
             row["step"] > 0 and math.isfinite(row["metres"]) and row["metres"] > .5, "落脚后未能离开")
        checked.add(mark)
    return checked


def walk(node, folder, env, landing):
    path = "scripts/inspection/sitefit/departures.json"
    plan = json.loads((ENGINE / path).read_bytes())
    need(all(re.fullmatch("[a-z0-9_-]+", k) for k in plan), "出发路线名无效")
    subprocess.run([*node, "scripts/inspection/districts/walk.ts", ".", path],
                   cwd=ENGINE, check=True, env=env)
    records = {k: json.loads((folder / "walk" / (k + ".json")).read_bytes()) for k in plan}
    checked = departures(plan, records, {r["id"]: r["version"] for r in landing})
    return len(records), checked


def drive_evidence(plan, records, version):
    need(isinstance(version, str) and re.fullmatch("[a-f0-9]{64}", version), "无效地图版本")
    need(plan and len({r["name"] for r in plan}) == len(plan), "重复或空的路测计划")
    need(all(math.isfinite(r["start"]) and math.isfinite(r["end"]) and r["start"] != r["end"]
             for r in plan), "无效路测范围")
    matches = {(r["name"], v): r for r in plan for v in r.get("vehicles", ["fleet.blue", "fleet.arrow"])}
    need(matches and len(matches) == sum(len(r.get("vehicles", ["fleet.blue", "fleet.arrow"])) for r in plan)
         and all(r.get("vehicles", True) for r in plan), "路测缺少车型或同一路线重复")
    need(len(records) == len(matches), "路测结果数量不同")
    for item in records:
        route = matches.pop((item["name"], item["id"]), None)
        need(route and item.get("way") == route["way"] and item.get("version") == version, "路测路线或版本不同")
        need(all(math.isfinite(item[k]) for k in ("end", "goal", "travel"))
             and item.get("stage") == "arrived" and not item.get("error") and not item.get("first")
             and 0 <= item["goal"] <= 4 and item["travel"] >= .8 * abs(route["end"] - route["start"])
             and abs(item["end"] - route["end"]) < 2, "路测未达终点或沿途碰撞")
    return len(records)


def drive(node, folder, env, version):
    scripts = "scripts/inspection/sitefit/"
    plan = scripts + "drives.json"
    routes = json.loads((ENGINE / plan).read_bytes())
    ways = sorted(set(r["way"] for r in routes))
    need(ways and all(re.fullmatch(r"[0-9]+\.[0-9]+", w) for w in ways), "缺少路测路段")
    survey, trial = folder / "survey", folder / "drives"
    subprocess.run([*node, scripts + "network.ts", str(survey), "1.5", "--wide", "--hull", *ways],
                   cwd=ENGINE, check=True, env=env)
    subprocess.run([*node, scripts + "drive.ts", str(survey), str(trial), plan], cwd=ENGINE, check=True, env=env)
    need(json.loads((survey / "roads.json").read_bytes())["version"] == version, "路网与落点版本不符")
    return drive_evidence(routes, json.loads((trial / "report.json").read_bytes()), version)


def world():
    # Only the standard library is installed here. Do not fetch survey files
    # or require the native rasterizer to exercise cache invalidation.
    subprocess.run([sys.executable, "-IB", "tests/test_flight_cache.py"], cwd=ENGINE, check=True)
    with tempfile.TemporaryDirectory(prefix="wushan-terrain-") as tmp:
        folder = Path(tmp)
        env = dict(os.environ, QA_OUT=tmp)
        node = ["node", "--import", "tsx"]
        suite = [*node, "--test", "--test-reporter=tap", "--test-concurrency=2",
                 *["tests/"+name+".test.ts" for name in TESTS]]
        result = subprocess.run(suite, cwd=ENGINE, env=env, stdout=subprocess.PIPE, text=True)
        print(result.stdout, end="", flush=True)
        result.check_returncode()
        count = unit_count(result.stdout)
        for entry in ("landing", "routes", "bridges", "terrain"):
            args = [tmp] if entry == "landing" else []
            subprocess.run([*node, "scripts/qa/"+entry+".ts", *args], check=True, cwd=ENGINE, env=env)
        landing, bridge, replay = (json.loads((folder / file).read_bytes())
                                   for file in ("landing.json", "bridges.json", "terrain.json"))
        land, bridges, replays, nearby = evidence(landing, bridge, replay)
        reached = arrivals(json.loads((folder / "routes.json").read_bytes()), landing)
        versions = {r["version"] for r in landing}
        need(len(versions) == 1, "混用地图版本")
        walked, exits = walk(node, folder, env, landing)
        drives = drive(node, folder, env, versions.pop())
        nearby = [r for r in nearby if r["id"] not in exits]
        note = ""
        if nearby:
            ids = [re.sub(r"[^a-zA-Z0-9_.-]", "?", r["id"])[:80] for r in nearby[:8]]
            note = f" 落点预检盒有 {len(nearby)} 处接触，落稳后仍需复看。" + "、".join(ids)
        return f"{count} 项地形测试，{land} 个传送落点，{reached} 条步行导航，{walked} 条步行离开路线，{bridges} 次双向过桥，{replays} 次地形回放，{drives} 次实驾。" + note


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("inputs", "world"))
    args = p.parse_args()
    msg = inputs() if args.mode == "inputs" else world()
    print(msg)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as log:
            log.write("### 五山地形\n\n" + msg + "\n")


if __name__ == "__main__":
    main()
