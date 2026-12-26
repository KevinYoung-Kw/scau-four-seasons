# SPDX-License-Identifier: MIT
"""Compile and register rideable fleet entities on a disposable Game Preview site."""

from __future__ import annotations

import gzip
import json
import os
import shutil
import subprocess
import tempfile
from copy import deepcopy
from math import dist, hypot, isfinite, pi
from pathlib import Path

from runtime import DIRECTORY, ROOT, Release, sha

SOURCE = "game/rides/vehicles.json"
PACK = "campus.rides"
CARS = {"formula", "tractor", "courier", "tricycle"}
KEYS = CARS | {"nqi", "uqi", "delivery", "b110s", "e125s", "scooter", "e2-plus"}


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def point(pos, n, key):
    if (
        not isinstance(pos, list)
        or len(pos) != n
        or any(type(x) not in (int, float) or not isfinite(x) for x in pos)
    ):
        raise ValueError("无效坐标 " + key)


def check(plan):
    rows = plan["vehicles"]
    if (
        plan["schema"] != 1
        or len(rows) != len(KEYS)
        or {row["id"] for row in rows} != KEYS
    ):
        raise ValueError("车型 ID 重复、缺失或未知")
    for i, row in enumerate(rows):
        key = row["id"]
        if not (row["name"] and row["category"] and 0 < row["speed"] <= 24):
            raise ValueError("车型名称或速度错误 " + key)
        if bool(row.get("cabin")) != (key in CARS):
            raise ValueError("车型与驾驶位不匹配 " + key)
        for k in ("spot", "grip", "seat", "foot"):
            point(row[k], 3, key)
        point(row["widths"], 2, key)
        if (
            min(*row["widths"], row["foot"][1], row["seat"][1]) <= 0
            or not max(row["foot"][1], row["seat"][1]) < row["grip"][1]
        ):
            raise ValueError("轮胎宽度或驾驶姿态无效 " + key)
        if any(dist(row["spot"], p["spot"]) < 1.5 for p in rows[:i]):
            raise ValueError("车位过近 " + key)
        if key in CARS:
            spec = row["cabin"]
            point(spec["entry"], 2, key)
            point(spec["eye"], 3, key)
            if "dashboard" in spec:
                dashboard = spec["dashboard"]
                point(dashboard["center"], 3, key)
                point(dashboard["size"], 2, key)
                point(dashboard["normal"], 3, key)
                if (
                    min(dashboard["size"]) <= 0
                    or abs(dist(dashboard["normal"], [0, 0, 0]) - 1) > 0.001
                ):
                    raise ValueError("仪表尺寸或法向错误 " + key)
            for pos in spec["steps"] + spec["headlights"]:
                point(pos, 3, key)
            if (
                not spec["steps"]
                or min(spec["track"], spec["steeringRatio"], spec["entry"][0]) <= 0
            ):
                raise ValueError("请配置上车踏步、轮距和转向比 " + key)


def asset(key):
    return "ws" + key.replace("-", "")


def protect_tyres(car):
    """Let the chassis stop first, leaving room to steer away at rest."""
    ride = car["ride"]
    cabin = ride.get("cabin")
    if not cabin:
        return
    # The front tyre's outer corner sweeps past the end of a straight
    # wheel. With the hub flush against a wall even reversing can be
    # rejected because the first steering step is larger than the travel.
    trike = cabin.get("trike")
    tyre = trike["front"] if trike else cabin["tyres"][0]
    side = tyre["width"] / 2 + abs(tyre.get("offsetX", tyre.get("outset", 0)))
    radius = ride.get("frontRadius", ride["wheelRadius"])
    reach = abs(ride["frontHub"][2]) + hypot(radius, side)
    rear = abs(ride["rearHub"][2]) + ride["wheelRadius"]
    size = car["body"]["size"]
    size[2] = max(size[2], round(2 * (max(reach, rear) + 0.012), 6))


def entity(spec, rig, parking):
    key = spec["id"]
    width, height, length = rig["size"]
    x, ground, z = spec["spot"]
    front, rear = rig["front"], rig["rear"]
    lift = round(height / 2, 6)
    if not (
        0 < front[1] <= height
        and 0 < rear[1] <= height
        and 0 < rear[2] - front[2] < length
        and width > 0
    ):
        raise ValueError("车身尺寸或轮轴错误 " + key)
    name = spec["name"]
    pivot = rig["pivot"]
    # Legacy sites share a radius. Native fleet builds below opt into an
    # independent front contact when the original rig supports it.
    ride = {
        "seat": spec["seat"],
        "foot": spec["foot"],
        "grip": spec["grip"],
        "frontHub": [0, *front[1:]],
        "rearHub": [0, *rear[1:]],
        "steeringPivot": pivot,
        "wheelRadius": min(front[1], rear[1]),
        "wheelbase": round(rear[2] - front[2], 6),
        "maxSpeed": spec["speed"],
        "steeringAxis": [0, 1, 0],
        "summon": True,
        "offset": [0, lift, 0],
        "parking": parking,
        "noRide": [],
    }
    if key in CARS:
        # The cabin solver uses mirrored access probes and an ordered stair path.
        # Both trikes have one visible steering wheel and two driven rear wheels.
        cabin = deepcopy(spec["cabin"])
        radius, at = cabin.pop("entry")
        cabin["entry"] = [
            [s * radius, 0, at + t] for t in (0, 0.18, -0.18) for s in (-1, 1)
        ]
        cabin["tyres"] = [
            {"width": w, "outset": 0} for w in spec["widths"] for _ in range(2)
        ]
        ride["cabin"] = cabin
        if key == "formula":
            ride["steeringAxis"] = [0, 0.3145666, 0.9492354]
        if key == "tractor":
            ride["steeringAxis"] = [0, 0.884, 0.467486]
    else:
        ride["tyres"] = [{"width": w, "offsetX": 0} for w in spec["widths"]]
        ride["clearance"] = {
            "below": spec["grip"][1] - 0.23,
            "bands": [[0, width * 0.42], [0.33, width * 0.4], [0.58, width * 0.2]],
            "frontHalfWidth": width * 0.45,
        }
    return {
        "id": "rides." + key,
        "name": name,
        "p": [x, round(ground + lift, 6), z],
        "yaw": pi,
        "tags": ["auto" if key in CARS else "commuter"],
        "body": {"mode": "kinematic", "shape": "box", "size": [width, height, length]},
        "view": {
            "kind": "vehicle",
            "asset": asset(key),
            "offset": [0, -lift, 0],
            "badge": {"name": name, "category": spec["category"]},
        },
        "ride": ride,
    }


# The published campus already has these Blender designs at their own
# parking spots. A --rides build is an alternate rig preview. Reuse the
# existing entity keys so phone lookups and pack references stay unique.
NATIVE = {
    "scooter": "fleet.gale", "e2-plus": "fleet.breeze",
    "b110s": "fleet.pearl", "e125s": "fleet.ruby", "delivery": "fleet.maple",
    "nqi": "fleet.cloud", "uqi": "fleet.plum", "formula": "fleet.arrow",
    "tractor": "fleet.furrow", "tricycle": "fleet.orchard", "courier": "fleet.post",
}


def native_slots(world):
    if "campus.fleet76" not in world["packs"]:
        return {}
    targets = set(NATIVE.values())
    slots = {}
    for i, item in enumerate(world["entities"]):
        name = item["id"]
        if name not in targets:
            continue
        if (name in slots or not item.get("ride") or
                world["index"].get(name, {}).get("pack") != "campus.fleet76"):
            raise ValueError("原车队实体不匹配 " + name)
        slots[name] = i
    if set(slots) != targets:
        raise ValueError("基础版原车队缺少实体")
    return slots


def install(staged, plan, compiled):
    check(plan)
    site = Release(staged)
    world = deepcopy(site.world)
    campus = site.manifest["maps"]["campus"]
    rigs = json.loads((compiled / "rigs.json").read_text(encoding="utf-8"))
    if set(rigs) != KEYS:
        raise ValueError("车队模型与车辆清单不一致")
    if PACK in world["packs"]:
        raise ValueError("车队已经装配")
    parking = next(
        (o["ride"]["parking"] for o in world["entities"] if o["id"] == "fleet.moped"),
        None,
    )
    if parking is None:
        raise ValueError("基础版缺少通勤车停车区")
    slots = native_slots(world)
    world["packs"].append(PACK)
    for i, spec in enumerate(plan["vehicles"]):
        key = spec["id"]
        rig = rigs[key]
        car = entity(spec, rig, parking)
        if slots:
            car["id"] = NATIVE[key]
        name, model = car["id"], car["view"]["asset"]
        if (
            (not slots and name in world["index"])
            or model in world["models"]
            or "asset." + model in world["index"]
            or model in campus["paths"]
        ):
            raise ValueError("车队 ID 已被占用 " + name)
        raw = (compiled / (key + ".glb")).read_bytes()
        data = gzip.compress(raw, compresslevel=5, mtime=0)
        digest = sha(data)
        filename = f"models/{model}.glb.{digest[:12]}.gz"
        world["models"][model] = {
            "path": f"models/{model}.glb.gz",
            "sha256": digest,
            "bytes": len(data),
            "rawBytes": len(raw),
            "nodes": rig["nodes"],
            "instances": rig["instances"],
            "triangles": rig["triangles"],
        }
        campus["paths"][model] = filename
        site.manifest["files"][filename] = {"bytes": len(data), "sha256": digest}
        (staged / filename).write_bytes(data)
        if slots:
            position = slots[name]
            old = world["entities"][position]
            for field in ("mass", "surface"):
                if field in old["body"]:
                    car["body"][field] = old["body"][field]
            native = old["ride"]
            if "frontRadius" in native:
                car["ride"]["frontRadius"] = rig["front"][1]
                car["ride"]["wheelRadius"] = rig["rear"][1]
            if key == "tricycle" and "basket" in native:
                car["ride"]["basket"] = deepcopy(native["basket"])
            if "deck" in native:
                car["ride"]["deck"] = native["deck"]
            cabin = native.get("cabin", {})
            if key in ("formula", "tractor"):
                car["ride"]["cabin"]["steeringRatio"] = cabin["steeringRatio"]
            if "springTravel" in cabin:
                car["ride"]["cabin"]["springTravel"] = cabin["springTravel"]
            for field in ("trike", "yoke"):
                if field in cabin:
                    car["ride"]["cabin"][field] = cabin[field]
                    car["ride"]["steeringAxis"] = native["steeringAxis"]
            for old_asset in ("asset", "detailAsset"):
                ref = "asset." + old["view"].get(old_asset, "")
                if name in world["refs"].get(ref, []):
                    world["refs"][ref].remove(name)
            world["entities"][position] = car
        else:
            world["entities"].append(car)
        protect_tyres(car)
        for ref in (name, "asset." + model):
            world["index"][ref] = {
                "pack": PACK,
                "file": SOURCE,
                "pointer": f"/vehicles/{i}",
            }
        world["refs"]["asset." + model] = [name]
    # Give this combined world its own saves. The lock and upstream index remain intact.
    world.pop("upgrades", None)
    world["version"] = sha(encode(world).encode())
    world["compatibility"] = sha(("rides/save/" + world["version"]).encode())
    manifest = encode(site.manifest).replace("<", "\\u003c")
    site.html = DIRECTORY.sub(lambda m: m[1] + manifest + m[3], site.html)
    path, data, html = site.assemble(world)
    (staged / path).write_bytes(data)
    (staged / "play.html").write_bytes(html)
    print(
        f"出行 · {len(rigs)} 款车 · {sum(v['triangles'] for v in rigs.values())} 个三角面"
    )
    return path


def apply(staged, plan, blender):
    exe = blender or os.environ.get("BLENDER") or shutil.which("blender")
    if not exe:
        raise ValueError("启用 --rides 需要 Blender，请用 --blender 指定可执行文件")
    if not (ROOT / "src/campus/addons/build_fleet.py").is_file():
        raise ValueError(
            "请完整检出 src/campus/addons/fleet 和 src/campus/addons/build_fleet.py"
        )
    native = "campus.fleet76" in Release(staged).world["packs"]
    with tempfile.TemporaryDirectory(dir=staged.parent) as temp:
        subprocess.run(
            [
                exe,
                "--background",
                "--factory-startup",
                "--disable-autoexec",
                "--python-exit-code",
                "1",
                "--python",
                Path(__file__).with_name("bake_rides.py"),
                "--",
                *([] if native else ["--legacy"]),
                temp,
            ],
            check=True,
        )
        return install(staged, plan, Path(temp))
