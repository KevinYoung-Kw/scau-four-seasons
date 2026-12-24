# SPDX-License-Identifier: MIT
"""Bounded native GLBs with exact material, face and authoring links."""

import gzip
import json
import math
import struct
from collections import defaultdict
from copy import deepcopy
from pathlib import Path

import models
import numpy as np
from rebase import compact, digest
from gzip_stamp import HS48_OS, pinned

ROOT = Path("content/authoring/huashan")
LABELS = {
    "huashan_dorms": "宿舍外廊、楼层及立面",
    "huashan_ten": "下院车棚、宿舍与停放车辆",
    "huashan_sorting": "9 栋快递站 · 分拣台与取件货架",
    "huashan_bank": "9 栋站前车道、坡口和路缘",
    "huashan_delivery": "快递站 · 装卸区与停放器材",
    "huashan_lakeside": "华山下院 · 步道、庭院和梯段",
    "huashan_streets": "沿湖路与交叉口",
    "huashan_nine": "9 栋外廊与门窗",
    "huashan_parcel": "9 栋快递站 · 装卸台与门廊",
    "huashan_upper": "宿舍上层门廊",
    "huashan_shelters": "华山车棚与充电设施",
    "huashan_yto": "9 栋快递站 · 圆通与柜机",
    "huashan_south_gallery": "12 栋 · 南侧基座",
    "huashan_lowerdoors": "下院出入口",
    **models.LABELS,
}
GROUPS = {
    "hall": "9 栋 · 快递站内装",
    "parcel": "9 栋 · 快递站与站前广场",
    "courier": "9 栋 · 取件廊与装卸区",
    "apron": "华山下院 · 门廊与沿湖路",
    "courtyard": "华山下院 · 车棚和楼梯",
    "canopy": "华山下院 · 停放区",
    "gallery": "8、9 栋 · 楼层与门窗",
    "terrace": "10、11 栋 · 楼层与门窗",
    "returns": "下院 · 外廊与墙面",
    "quay": "下院 · 草地和路面",
    "mosaic": "下院 · 站前铺地和车棚地砖",
}


class Source:
    def __init__(self, raw):
        n = int.from_bytes(raw[12:16], "little")
        self.doc = json.loads(raw[20 : 20 + n])
        self.buf = raw[28 + n :]
        self.draws = []
        for node in self.doc["nodes"]:
            (p,) = self.doc["meshes"][node["mesh"]]["primitives"]
            fields = {k: self.attribute(v) for k, v in p["attributes"].items()}
            tri = self.attribute(p["indices"]).reshape(-1, 3)
            assert len(tri) == node["extras"]["sourceSpans"][0][1]
            self.draws.append((node, fields, tri, p["material"]))

    def view(self, i):
        v = self.doc["bufferViews"][i]
        return self.buf[v["byteOffset"] : v["byteOffset"] + v["byteLength"]]

    def attribute(self, i):
        a = self.doc["accessors"][i]
        t = {5126: "<f4", 5123: "<u2", 5121: "u1", 5120: "i1"}[a["componentType"]]
        return np.frombuffer(self.view(a["bufferView"]), t).reshape(a["count"], -1)


def pack_model(src, draws):
    # Grouped source draws never convert UVs, bake alpha or re-shade normals.
    doc = {
        "asset": deepcopy(src.doc["asset"]),
        "scene": 0,
        "scenes": [{"nodes": []}],
        "nodes": [],
        "meshes": [],
        "accessors": [],
        "bufferViews": [],
        "materials": [],
    }
    doc["asset"]["copyright"] += " | Huashan lower courts / 349aa44"
    doc["extensionsUsed"] = ["KHR_mesh_quantization"]
    payload = bytearray()

    def add(data, **opts):
        i = len(doc["bufferViews"])
        doc["bufferViews"].append(dict(buffer=0, byteOffset=len(payload), byteLength=len(data), **opts))
        payload.extend(data)
        payload.extend(bytes(-len(payload) % 4))
        return i

    def attr(values, kind, form, **opts):
        idx = len(doc["accessors"])
        view = add(values.tobytes(), **({"byteStride": 4} if kind == 5120 else {}))
        doc["accessors"].append(
            dict(bufferView=view, componentType=kind, count=len(values), type=form, **opts)
        )
        return idx

    mats = {}

    def material(slot):
        if slot in mats:
            return mats[slot]
        mat = deepcopy(src.doc["materials"][slot])
        tex = mat["pbrMetallicRoughness"].get("baseColorTexture")
        if tex:
            link = src.doc["textures"][tex["index"]]
            img = deepcopy(src.doc["images"][link["source"]])
            img["bufferView"] = add(src.view(img["bufferView"]))
            tex["index"] = len(doc.setdefault("images", []))
            doc["images"].append(img)
            doc.setdefault("samplers", []).append(src.doc["samplers"][link["sampler"]])
            doc.setdefault("textures", []).append({"source": tex["index"], "sampler": tex["index"]})
        mats[slot] = len(doc["materials"])
        doc["materials"].append(mat)
        return mats[slot]

    objects = []
    points = []
    for name, fields, faces, obj, zone, slot in draws:
        ids, ind = np.unique(faces.ravel(), return_inverse=True)
        p = fields["POSITION"][ids]
        assert len(ids) < 65536 and np.isfinite(p).all() and len(faces)
        attrs = {
            "POSITION": attr(p, 5126, "VEC3", min=p.min(0).tolist(), max=p.max(0).tolist()),
            "NORMAL": attr(fields["NORMAL"][ids], 5120, "VEC3", normalized=True),
            "COLOR_0": attr(fields["COLOR_0"][ids], 5121, "VEC4", normalized=True),
        }
        if "TEXCOORD_0" in fields:
            attrs["TEXCOORD_0"] = attr(fields["TEXCOORD_0"][ids], 5126, "VEC2")
        idx = attr(ind.astype("<u2"), 5123, "SCALAR")
        key = material(slot)
        j = len(doc["nodes"])
        doc["scenes"][0]["nodes"].append(j)
        doc["nodes"].append(
            {
                "name": name,
                "mesh": j,
                "extras": {"siteZone": zone, "sourceSpans": [[0, len(faces), obj["id"]]]},
            }
        )
        doc["meshes"].append({"primitives": [{"attributes": attrs, "indices": idx, "material": key}]})
        objects.append(
            dict(
                obj,
                materials=[key],
                triangles=len(faces),
                draw=[{"node": name, "firstFace": 0, "faces": len(faces)}],
            )
        )
        points.append(p)
    assert len({o["id"] for o in objects}) == len(objects)
    assert len({n["name"] for n in doc["nodes"]}) == len(objects)
    doc["buffers"] = [{"byteLength": len(payload)}]
    head = compact(doc)
    head += b" " * (-len(head) % 4)
    raw = struct.pack("<4sIII4s", b"glTF", 2, 28 + len(head) + len(payload), len(head), b"JSON") + head
    raw += struct.pack("<I4s", len(payload), b"BIN\0") + payload
    xyz = np.concatenate(points)
    return (
        pinned(gzip.compress(raw, compresslevel=8, mtime=0), HS48_OS),
        objects,
        [xyz.min(0).tolist(), xyz.max(0).tolist()],
        [m["name"] for m in doc["materials"]],
    )


def source_rows(work, asset, draws, owners):
    # Match the exact ordered coordinates to the recorded mesh author.
    # Duplicates use stable ordinal order. Transparent panes are supplied
    # in a dedicated, independent glazing list by the sorting module.
    p = np.fromfile(work / (asset + ".xyz"), "<f4").reshape(-1, 3)
    ids = np.fromfile(work / (asset + ".idx"), "<u4").reshape(-1, 3)

    def keys(q):
        return np.ascontiguousarray(q).view("V36").ravel()

    original = keys(p[ids].reshape(-1, 9))
    order = np.argsort(original, kind="stable")
    tags = np.zeros(len(original), "u1")
    for i, num, key in owners:
        tags[i : i + num] = list(LABELS).index(key) + 1
    assert np.all(tags > 0)
    buckets = []
    for _, fields, faces, slot in draws:
        if slot != 8:
            buckets.append(keys(fields["POSITION"][faces].reshape(-1, 9)))
    baked = np.concatenate(buckets)
    order2 = np.argsort(baked, kind="stable")
    # Upstream drops zero-area triangles when it computes normals.
    if len(original) != len(baked):
        t = p[ids].astype("f8")
        valid = np.linalg.norm(np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]), axis=1) >= 1e-9
        order = order[valid[order]]
    if not np.array_equal(original[order], baked[order2]):
        raise ValueError(("stale material face", asset, len(order), len(order2)))
    out = np.empty_like(order2)
    out[order2] = tags[order]
    j = 0
    for _, _, faces, slot in draws:
        if slot == 8:
            yield np.full(len(faces), list(LABELS).index("huashan_sorting") + 1)
        else:
            yield out[j : j + len(faces)]
            j += len(faces)
    assert j == len(out)


def split(src, work, asset, count, read, pins):
    extra = src.draws[count:]
    result = defaultdict(list)
    if not extra:
        return result
    for idx, ((node, fields, faces, mat), owner) in enumerate(
        zip(extra, source_rows(work, asset, extra, read("owners")[asset]), strict=True)
    ):
        _x, _, z = fields["POSITION"][faces].mean(axis=1).T
        for number in np.unique(owner):
            module = list(LABELS)[number - 1]
            tag = module[8:]
            if asset != "hscourts":
                key = asset
            elif mat in (1, 2):
                key = "hsreturns"
            elif mat in (3, 4):
                key = "hsmosaic"
            elif mat == 5:
                key = "hsquay"
            elif tag in ("sorting", "yto"):
                key = "hshall"
            elif tag in ("bank", "parcel", "east", "upper"):
                key = "hsparcel"
            elif tag in ("delivery", "nine", "lowerdoors"):
                key = "hscourier"
            elif tag in ("lakeside", "shelters", "south_gallery"):
                key = "hscourtyard"
            elif tag == "ten":
                key = "hscanopy"
            elif tag == "dorms":
                key = "hsgallery"
            else:
                key = "hsapron"
            sub = owner == number
            selectors = [(key, sub)]
            if key == "hsgallery":
                selectors = [(key, sub & (z > -297)), ("hsterrace", sub & (z <= -297))]
            for slug, choice in selectors:
                if not np.any(choice):
                    continue
                k = slug + "-" + tag + "-" + str(idx)
                source = "tools/gamekit/" + module + ".py"
                obj = {
                    "id": "huashan-" + k[2:],
                    "name": LABELS[module],
                    "role": "ground" if mat in (2, 3, 4, 5) else "building",
                    "source": source,
                    "sha256": pins["files"][source],
                }
                result[slug].append((k, fields, faces[choice], obj, node["extras"]["siteZone"], mat))
    assert sum(len(v[2]) for rows in result.values() for v in rows) == sum(len(v[2]) for v in extra)
    return result


def base_draws(asset, src, prior, table, rows, count, pins):
    # Restore the native road/kerb grouping instead of one opaque primitive
    # covering five independent authoring functions.
    node, fields, faces, mat = src.draws[0]
    pin = node["extras"]["sourceSpans"][0][2]
    head = len(faces) - sum(r[2] for r in rows if r[0] != "loop")
    assert head > 0
    yield node["name"], fields, faces[:head], table[pin], node["extras"]["siteZone"], mat
    for mode in ("mesh", "scene"):
        groups = defaultdict(list)
        first = 0
        for m, pos, n, module, fn in rows:
            if m != mode:
                continue
            assert pos == first
            groups[module].append((head + pos, n, fn))
            first += n
        for module, ranges in groups.items():
            key = module[8:] + "-" + mode
            part = "huashan-" + asset[2:] + "." + key
            f = "tools/gamekit/" + module + ".py"
            obj = {
                "id": part,
                "name": LABELS[module],
                "role": "ground" if mode == "mesh" else "building",
                "source": f,
                "sha256": pins["files"][f],
                "ranges": ranges,
            }
            block = np.concatenate([faces[j : j + n] for j, n, _ in ranges])
            if asset == "hsyard" and key == "lake-mesh":
                # The later .40 lawn trim is attached to the same source under
                # the restaurant. Apply it only at its original painted corner.
                xyz = fields["POSITION"].copy()
                x, _y, z = xyz.T
                a, b, c = fields["COLOR_0"][:, :3].T
                lawn = (
                    (b > a)
                    & (a < 48)
                    & (b > 28)
                    & (c < 20)
                    & (abs(x + 1081.25) < 1.65)
                    & (abs(z + 430.6) < 1.3)
                )
                xyz[lawn, 1] -= 0.068
                fields = dict(fields, POSITION=xyz)
            yield asset + "-" + key, fields, block, obj, "furnishing" if mode == "mesh" else "shell", mat
        head += first
    assert head == len(faces)
    for node, fields, faces, mat in src.draws[1:count]:
        pin = node["extras"]["sourceSpans"][0][2]
        obj = table[pin]
        if asset == "hscourts" and len(faces) != obj["triangles"]:
            obj = dict(
                obj,
                edit="tools/gamekit/huashan_nine.py"
                if "614119148" in pin
                else "tools/gamekit/huashan_upper.py",
            )
        yield node["name"], fields, faces, obj, node["extras"]["siteZone"], mat
    if asset == "hsyard":
        node, fields, faces, mat = next(row for row in prior.draws if row[0]["name"] == "hsyard-west-bank")
        yield node["name"], fields, faces, table["huashan-yard.west-bank"], node["extras"]["siteZone"], mat


def assets(work, read, original, hs, pack, out, pins):
    index = ROOT / "index.json"
    data = json.loads(original(index))
    data["revisions"].append(pins["revision"])
    data["lowerCourt"] = pins["files"]
    table = {s["asset"]: s for s in data["sites"]}
    rows = read("spans")["groups"]
    groups = []
    for asset, n in [("hslane", 6), ("hsyard", 4), ("hscourts", 6)]:
        src = Source((work / "output" / (asset + ".glb")).read_bytes())
        prior = Source(gzip.decompress(original(Path("public/models") / (asset + ".glb.gz"))))
        info = table[asset]
        page = json.loads(gzip.decompress(original(ROOT / (info["id"] + ".json.gz"))))
        refs = {o["id"]: o for o in page["objects"]}
        original_bits = list(base_draws(asset, src, prior, refs, rows[asset], n, pins))
        extra = split(src, work / "output", asset, n, read, pins)
        original_bits.extend(extra.pop(asset, []))
        groups.append((asset, src, original_bits))
        groups.extend((k, src, draws) for k, draws in extra.items())
    for asset, src, draws in groups:
        if asset not in ("hslane", "hsyard", "hscourts"):
            slug = asset[2:]
            owner = "district.hsroads." + slug
            pack["models"][asset] = "models/" + asset + ".glb.gz"
            title = GROUPS[slug]
            pack["entities"].append(
                {"id": owner, "name": title, "p": [0, 0, 0], "view": {"kind": "model", "asset": asset}}
            )
            assert asset not in table
            table[asset] = {
                "id": "huashan-" + slug,
                "asset": asset,
                "owner": owner,
                "collection": title,
                "codes": [],
                "parcels": [],
                "status": "installed",
            }
            data["sites"].append(table[asset])
        info = table[asset]
        blob, objects, bounds, materials = pack_model(src, draws)
        faces = sum(q["triangles"] for q in objects)
        print(asset, len(blob), len(objects), faces)
        out[Path("public/models") / (asset + ".glb.gz")] = blob
        sha = digest(blob)
        hs["models"][asset] = sha
        hs["regions"][asset] = [
            math.floor(bounds[0][0]),
            math.floor(bounds[0][2]),
            math.ceil(bounds[1][0]),
            math.ceil(bounds[1][2]),
        ]
        for placement in hs["placements"]:
            if placement["asset"] == asset:
                placement["sha256"] = sha
        info.update(
            glbSHA256=sha,
            triangles=faces,
            bounds=bounds,
            source="Qiongkura · scau-four-seasons / 349aa44 + native thresholds",
            sha256=digest(compact(pins)),
        )
        desc = {
            k: info[k]
            for k in ("id", "asset", "owner", "collection", "codes", "source", "sha256", "glbSHA256")
        }
        doc = dict(schema=1, **desc, objects=objects, materials=materials)
        file = ROOT / (info["id"] + ".json.gz")
        out[file] = pinned(gzip.compress(compact(doc), compresslevel=8, mtime=0), HS48_OS)
        info.update(bytes=len(out[file]), digest=digest(out[file]))
    out[index] = (json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode()
