# SPDX-License-Identifier: MIT
"""Optional local closed course, built from the installed campus fleet."""
import gzip
import json
import os
import shutil
import struct
import subprocess
from pathlib import Path

from rides import KEYS, NATIVE, asset
from runtime import ROOT, regular, sha
from vehicle_catalog import catalog, describe


def parcel_truck(dest, vehicles, ids, models, folder):
    """Use the installed Huashan rig or its standalone truck_ride.py export."""
    key = "hsparcel42"
    row = next((v for v in vehicles if v["asset"] == key), None)
    if row is None and folder:
        source = Path(folder)
        entity = json.loads((source / (key + ".json")).read_text("utf8"))
        if entity["view"].get("asset") != key or entity["id"] in ids:
            raise ValueError("请指定华山 4.2 米厢式货车的独立导出目录")
        raw = (source / (key + ".glb")).read_bytes()
        row = describe(entity, key, raw)
        if row["kind"] != "heavy" or len(row["wheels"]) != 4:
            raise ValueError("货车需要两个前轮及两组后双胎")
        (dest / (key + ".glb.gz")).write_bytes(gzip.compress(raw, mtime=0))
        models[key] = "track/" + key + ".glb.gz"
        vehicles.append(row)
        ids[entity["id"]] = key
    if row is not None:
        # An experimental unladen mass. Preserve any measured mass in the rig.
        if row["estimatedMass"]:
            row["mass"] = 3000
        row["crossbar"] = True
        row["crash"] = {"front": {"rate": .34, "knee": .41, "packing": 4.3},
                        "side": {"rate": .57, "shear": .76},
                        "rear": {"rate": .57, "packing": 3.6}}


def install(site):
    package = Path(os.environ.get("WUSHAN_TRACK_THREE") or ROOT / "engine/node_modules/three").resolve()
    if not all((ROOT / "engine/node_modules" / name / "package.json").is_file()
               for name in ("three", "tsx", "esbuild")) or not shutil.which("node"):
        raise ValueError("试车场需要 Node.js 和引擎依赖，请先运行 npm --prefix engine ci")
    if not (package / "package.json").is_file():
        raise ValueError("WUSHAN_TRACK_THREE 应指向 Three.js 包目录")
    version = json.loads(regular(package, "package.json").read_text("utf8"))["version"]
    if version not in {"0.187.0", "0.180.0"}:
        raise ValueError("试车场需要 engine/ 锁定的 three@0.187.0 或 three@0.180.0")
    su7 = os.environ.get("WUSHAN_TRACK_SU7")
    dest = site.root / "track"
    dest.mkdir()
    src = ROOT / "engine/src/physics/track"
    shutil.copyfile(regular(src, "index.html"), dest / "index.html")
    shutil.copyfile(regular(package, "LICENSE"), dest / "THREE-LICENSE.txt")
    shutil.copyfile(regular(ROOT, "LICENSE-MIT"), dest / "LICENSE-MIT.txt")
    paths = site.manifest["maps"]["campus"]["paths"]
    aliases = {asset(key): key for key in KEYS}
    native = {entity_id: key for key, entity_id in NATIVE.items()}
    for entity in site.world["entities"]:
        if entity["id"] in native and entity.get("ride"):
            aliases[entity["view"]["asset"]] = native[entity["id"]]
    # The script and the set of permissible adapters are maintained with
    # the engine. Neither pack metadata nor URL input can name an executable.
    generated = {}
    if any(e.get("ride") and e.get("view", {}).get("kind") == "collectionBike"
           for e in site.world["entities"]):
        generated["collectionBike"] = "track/collectionBike.glb.gz"
    subprocess.run(["node", "--import", "tsx", "scripts/inspection/physics-track.mjs",
                    str(dest), str(package), *generated], cwd=ROOT / "engine", check=True)
    vehicles, ids, models = catalog(site, site.world, aliases, generated)
    if "formula" not in ids.values():
        raise ValueError("试车场需要五山 26 车队，请使用当前源码或带车队的运行版")
    parcel_truck(dest, vehicles, ids, models, os.environ.get('WUSHAN_PARCEL42'))
    definitions = json.loads(regular(ROOT, "engine/src/physics/track/mounts.json").read_text("utf8"))
    poses = json.loads(regular(ROOT, "game/rides/vehicles.json").read_text("utf8"))
    riders = {item["id"]: {key: item[key] for key in ("seat", "grip", "foot")}
              for item in poses["vehicles"] if item["category"] in ("电动两轮车", "配送电动车")}
    for row in vehicles:
        if row["kind"] == "single" and row["id"] in riders:
            row["rider"] = riders[row["id"]]
        if row["id"] in definitions:
            row["attachments"] = definitions[row["id"]]
    for key in ("arena", "dingying"):
        models[key] = paths[key]
    if su7:
        raw = Path(su7).read_bytes()
        if raw[:8] != b"glTF\x02\0\0\0":
            raise ValueError("需要用 bake_su7.py 转换的 SU7 模型")
        model = json.loads(raw[20:20 + struct.unpack_from("<I", raw, 12)[0]])
        if not {"body", "wheelFL", "wheelFR", "wheelRL", "wheelRR"}.issubset(
            n.get("name") for n in model["nodes"]
        ) or model.get("images") or any("uri" in b for b in model["buffers"]):
            raise ValueError("SU7 需要独立轮组和自包含网格")
        (dest / "su7.glb.gz").write_bytes(gzip.compress(raw, mtime=0))
        models["su7"] = "track/su7.glb.gz"
    # Reuse the MIT-licensed campus fastback for the public test variant.
    # An optional local mesh replaces only its artwork, never fleet.so7.
    base = None if su7 else next((v["id"] for v in vehicles if v["asset"] == "so7"), None)
    files = {}
    for path in sorted(set(models.values())):
        if path.startswith("track/"):
            stored = regular(site.root, path).read_bytes()
            files[path] = {"bytes": len(stored), "sha256": sha(stored)}
        else:
            files[path] = site.manifest["files"][path]
    data = {"schema": 3, "world": site.world["version"], "models": models, "files": files,
            "su7": bool(su7 or base), "su7Base": base, "vehicles": vehicles, "ids": ids}
    if source := os.environ.get("WUSHAN_ROR_SOURCE"):
        from softbody import build as solver
        solver.install(dest, source, os.environ.get("WUSHAN_ZIG"))
        data["truss"] = True
        data["simd"] = True
    (dest / "models.json").write_text(json.dumps(data, ensure_ascii=False), encoding="utf8")
    count = len(set(ids.values())) + int(data["su7"])
    print(f"五山试车场 · {count} 款载具 · /track/", flush=True)
