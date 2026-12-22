# SPDX-License-Identifier: MIT
"""Optional local closed course, built from the installed campus fleet."""
import gzip
import json
import os
import shutil
import struct
from pathlib import Path

from rides import KEYS, NATIVE, asset
from runtime import ROOT, regular
from vehicle_catalog import catalog, describe


def parcel_truck(dest, vehicles, ids, folder):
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
        (dest / (key + ".glb")).write_bytes(raw)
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
    if not (package / "package.json").is_file():
        raise ValueError("试车场需要 Three.js，请先运行 npm --prefix engine ci")
    version = json.loads(regular(package, "package.json").read_text("utf8"))["version"]
    if version not in {"0.187.0", "0.180.0"}:
        raise ValueError("试车场需要 engine/ 锁定的 three@0.187.0 或 three@0.180.0")
    su7 = os.environ.get("WUSHAN_TRACK_SU7")
    dest = site.root / "track"
    dest.mkdir()
    src = ROOT / "game/rides/track"
    for name in ["index.html", *sorted(f.name for f in src.glob("*.mjs"))]:
        shutil.copyfile(regular(src, name), dest / name)
    libraries = ["build/three.module.js", "build/three.core.js", "LICENSE",
                 "examples/jsm/loaders/GLTFLoader.js", "examples/jsm/utils/BufferGeometryUtils.js"]
    if version == "0.187.0":
        libraries.append("examples/jsm/utils/SkeletonUtils.js")
    for name in libraries:
        (dest / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(regular(package, name), dest / name)
    paths = site.manifest["maps"]["campus"]["paths"]
    aliases = {asset(key): key for key in KEYS}
    native = {entity_id: key for key, entity_id in NATIVE.items()}
    for entity in site.world["entities"]:
        if entity["id"] in native and entity.get("ride"):
            aliases[entity["view"]["asset"]] = native[entity["id"]]
    vehicles, ids = catalog(site, dest, site.world, aliases)
    if "formula" not in ids.values():
        raise ValueError("试车场需要五山 26 车队，请使用当前源码或带车队的运行版")
    parcel_truck(dest, vehicles, ids, os.environ.get('WUSHAN_PARCEL42'))
    definitions = json.loads(regular(ROOT, "game/rides/track/mounts.json").read_text("utf8"))
    poses = json.loads(regular(ROOT, "game/rides/vehicles.json").read_text("utf8"))
    riders = {item["id"]: {key: item[key] for key in ("seat", "grip", "foot")}
              for item in poses["vehicles"] if item["category"] in ("电动两轮车", "配送电动车")}
    for row in vehicles:
        if row["kind"] == "single" and row["id"] in riders:
            row["rider"] = riders[row["id"]]
        if row["id"] in definitions:
            row["attachments"] = definitions[row["id"]]
    for key in ("arena", "dingying"):
        raw = gzip.decompress(regular(site.root, paths[key]).read_bytes())
        (dest / (key + ".glb")).write_bytes(raw)
    if su7:
        raw = Path(su7).read_bytes()
        if raw[:8] != b"glTF\x02\0\0\0":
            raise ValueError("需要用 bake_su7.py 转换的 SU7 模型")
        model = json.loads(raw[20:20 + struct.unpack_from("<I", raw, 12)[0]])
        if not {"body", "wheelFL", "wheelFR", "wheelRL", "wheelRR"}.issubset(
            n.get("name") for n in model["nodes"]
        ) or model.get("images") or any("uri" in b for b in model["buffers"]):
            raise ValueError("SU7 需要独立轮组和自包含网格")
        (dest / "su7.glb").write_bytes(raw)
    # Reuse the MIT-licensed campus fastback for the public test variant.
    # An optional local mesh replaces only its artwork, never fleet.so7.
    base = None if su7 else next((v["id"] for v in vehicles if v["asset"] == "so7"), None)
    data = {"schema": 2, "su7": bool(su7 or base), "su7Base": base, "vehicles": vehicles, "ids": ids}
    if source := os.environ.get("WUSHAN_ROR_SOURCE"):
        from softbody import build as solver
        solver.install(dest, source, os.environ.get("WUSHAN_ZIG"))
        data["truss"] = True
        data["simd"] = True
    (dest / "models.json").write_text(json.dumps(data, ensure_ascii=False), encoding="utf8")
    count = len(set(ids.values())) + int(data["su7"])
    print(f"五山试车场 · {count} 款载具 · /track/", flush=True)
