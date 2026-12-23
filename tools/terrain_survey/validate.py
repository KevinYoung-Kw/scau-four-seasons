# SPDX-License-Identifier: GPL-3.0-only
"""Verify an untouched terrain handoff from its own arrays and Blender read-back receipts."""

import argparse
import json
from pathlib import Path

import numpy as np

from lattice import OPPOSITE, STEPS, sample, digest, fingerprints, name
from probe import Master
from section import Packet, read, sha


def require(ok, message):
    if not ok:
        raise ValueError(message)


def verify_grid(master):
    d = master.data
    layout = master.layout
    info = master.report
    delta = d["delta"]
    valid = np.isfinite(d["history"])
    locked = d["protection"] != 0
    inside = d["zone"] != 0
    require(np.array_equal((~inside), (d["protection"] & 32) > 0), "mask")
    require(not np.any(delta[locked | ~valid | ~inside]), "changed a protected or unsupported node")
    for k, mask in [
        ("n", inside),
        ("edited", delta != 0),
        ("sampled", valid),
        ("protected", locked & inside),
    ]:
        require(np.count_nonzero(mask) == info[k], "grid count " + k)
    limit = max(int(np.max(np.abs(np.diff(delta.astype(int), axis=k)))) for k in (0, 1))
    require(
        limit == info["network"]["maxEdgeDeltaMm"]
        and limit <= 146
        and np.max(np.abs(delta.astype(int))) <= 3000,
        "grade",
    )
    sources = [
        (d["bed"], "original", "baselineEdges"),
        (d["bed"] + delta.astype("f4") * 0.001, "trial", "edges"),
    ]
    edges = 0
    for key, t in layout["tiles"].items():
        tx, ty = t["tx"], t["ty"]
        require(key == name(tx, ty), "grid key")
        for grid, tag, sides in sources:
            p, n = sample(grid, tx, ty)
            require(digest(p, n) == t[tag] and fingerprints(p, n) == t[sides], "changed tile " + key)
        for side, (dx, dy) in STEPS.items():
            k = name(tx + dx, ty + dy)
            peer = layout["tiles"].get(k)
            if not peer:
                require(side not in t["adjacent"], "orphan edge " + key)
                continue
            require(
                t["adjacent"][side] == k and peer["adjacent"][OPPOSITE[side]] == key, "missing pair " + key
            )
            for attr in ["edges", "baselineEdges"]:
                require(t[attr][side] == peer[attr][OPPOSITE[side]], "edge mismatch " + key)
            edges += 1
    require(edges == layout["joints"] * 2, "incomplete joints")
    ids = {row["id"] for row in layout["roads"]}
    owners = [key for z in layout["districts"].values() for key in z["roads"]]
    require(len(owners) == len(ids) == len(layout["roads"]) and set(owners) == ids, "road owners")
    require(
        all(row["id"] in layout["districts"][row["owner"]]["roads"] for row in layout["roads"]),
        "road registration",
    )
    return dict(
        vertices=info["n"],
        historical=info["sampled"],
        changed=info["edited"],
        protected=info["protected"],
        tiles=len(layout["tiles"]),
        joints=edges // 2,
        pairedSamplesPerVariant=edges // 2 * layout["samplesPerEdge"],
        roads=len(ids),
        shared=sum(bool(q["shared"]) for q in layout["roads"]),
        maxAdjacentCorrectionMm=limit,
    )


def verify_library(root, layout):
    r = root / "共用底本"
    info = read(r / "relief.json")
    require(
        info["terrain"] == sha(r / "relief.blend") and info["layout"] == sha(root / "分区数据/layout.json"),
        "base library",
    )
    for q in read(r / "单体/districts.json"):
        if q["status"] in ["source-reference", "source-aligned"]:
            require(sha(r / "单体" / q["file"]) == q["digest"], "site " + q["id"])
    receipt = read(root / "检查记录/Blender回读.json")
    require(set(receipt["studios"]) == set(layout["districts"]), "missing district")
    require(
        len(receipt["master"]) == 2
        and all(
            q["edges"] == layout["joints"] and q["maxPositionErrorM"] == 0 and q["maxNormalAngleDeg"] < 0.001
            for q in receipt["master"].values()
        ),
        "prior Blender check",
    )
    linked = set()
    for k, v in receipt["studios"].items():
        location = root / "分区工作台" / v["file"]
        require(
            location.name == layout["districts"][k]["name"] + ".blend"
            and v["missing"] == 0
            and sha(location) == v["sha256"],
            "studio " + k,
        )
        for item in v["libs"]:
            path = (location.parent / item[2:]).resolve()
            require(
                item.startswith("//") and path.is_relative_to(r.resolve()) and path.is_file(), "link " + k
            )
        linked.update(v["available"])
    require(linked == {v["id"] for v in layout["sites"] if v["matched"]}, "native sites")
    return dict(
        studios=len(receipt["studios"]), linked=len(linked), held=sum(q["review"] for q in layout["sites"])
    )


def verify(root):
    master = Master(root / "分区数据")
    result = verify_grid(master)
    book = master.layout
    sec = read(root / "检查记录/second-pass.json")
    comp = sec["compatibility"]
    require(comp["reusable"] and comp["previous"] == book["runtime"], "assembly changed")
    require(sec["trees"] == sha(root / "分区数据/tree-contact.csv"), "changed trees")
    world = comp["current"]["world"]
    result.update(verify_library(root, book))
    count = objects = 0
    for p in sorted((root / "单点工作包").iterdir()):
        if not p.is_dir() or p.name.startswith("."):
            continue
        pkt = Packet(p)
        receipt = read(p / "回读.json")
        require(
            receipt["sha256"] == sha(p / receipt["file"]) and not receipt["libraries"], "local mesh " + p.name
        )
        require(
            receipt["verified"] == len(pkt.data["pieces"]) and receipt["faces"] == pkt.data["faces"],
            "missing piece " + p.name,
        )
        require(pkt.data["proof"] == sha(root / "检查记录/second-pass.json"), "different support review")
        require(
            pkt.data["world"] == world == receipt["world"]
            and pkt.data["lattice"] == book["lattice"] == receipt["lattice"],
            "stale " + p.name,
        )
        for k in pkt.data["edges"]:
            require(k in book["tiles"], "tile outside parcel")
        if (p / "models.json").is_file():
            require(read(p / "models.json")["world"] == world, "model registry " + p.name)
        count += 1
        objects += receipt["verified"]
    require(count, "no standalone workspaces")
    return dict(
        schema=1, world=world, lattice=book["lattice"], **result, packets=count, reopenedReferences=objects
    )


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("root", type=Path)
    args = cli.parse_args()
    print(json.dumps(verify(args.root), ensure_ascii=False, indent=2))
