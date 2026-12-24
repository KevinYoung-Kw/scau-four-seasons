# SPDX-License-Identifier: GPL-3.0-only
"""Index active masters and installed models side by side. No geometry duplication.
Bounding boxes are search hints only. Geometry ownership is not inferred here.
"""

import argparse
from collections import Counter, defaultdict
import gzip
import json
import math
from pathlib import Path

from survey import ROOT, read, write, sha, table
from lattice import EDGE, name


def legacy(path):
    a = json.loads(gzip.decompress(path.read_bytes()))
    if a["schema"] != 1 or a["units"] != "m" or a.get("fingerprint") != "mesh-once-v1":
        raise ValueError("unsupported master index")
    return a


def tile_ids(rect, tiles):
    if rect is None:
        return []
    w, s, e, n = rect
    if not all(math.isfinite(i) for i in rect) or w > e or s > n:
        raise ValueError("invalid bounds")
    return [
        k
        for k, d in tiles.items()
        if w < d["xy"][2] and e >= d["xy"][0] and s < d["xy"][3] and n >= d["xy"][1]
    ]


def groups(index, reference, book):
    original = {o["key"]: o["fingerprint"] for o in reference["objects"] if o["fingerprint"]}
    current = {o["key"]: o["fingerprint"] for o in index["objects"] if o["fingerprint"]}
    matches = Counter()
    grouped = defaultdict(list)
    for o in index["objects"]:
        if o["fingerprint"]:
            f = original.get(o["key"])
            matches["unchanged" if f == o["fingerprint"] else "modified" if f else "newKey"] += 1
        for k in o["collections"]:
            grouped[k].append(o)
    matches["onlyInPrevious"] = len(original.keys() - current.keys())
    active = []
    for k, v in index["collections"].items():
        roster = grouped[k]
        meshes = [o for o in roster if o["fingerprint"]]
        boxes = [o["bounds"] for o in meshes if o["bounds"] and not o["hidden"]]
        extent = None
        if boxes:
            cols = list(zip(*boxes))
            extent = [min(cols[0]), min(cols[1]), max(cols[3]), max(cols[4])]
        ids = tile_ids(extent, book["tiles"])
        note = (
            "集合容器或无活动网格"
            if not meshes
            else "隐藏或无外框"
            if not boxes
            else "全域或分散集合"
            if len(ids) > 16
            else "未落入工作区块"
            if not ids
            else "按外框候选"
        )
        active.append(
            dict(
                name=k,
                parents=v["parent"],
                direct=len(roster),
                meshes=len(meshes),
                geometryMatches=sum(o["fingerprint"] == original.get(o["key"]) for o in meshes),
                meshVertices=sum(o["vertices"] for o in meshes),
                bounds=extent,
                tiles=ids,
                classification=note,
            )
        )
    return active, dict(matches)


def assembled(index, book, ref):
    atlas = ROOT / "engine/content/campus/atlas.json"
    header = read(atlas)
    if (
        sha(atlas) != book["runtime"]["atlas"]
        or index["geometry"] != header["geometry"]["sha256"]
        or index["contact"] != header["contact"]["sha256"]
    ):
        raise ValueError("incorrect current atlas")
    models = defaultdict(list)
    for q in index["sites"]:
        models[q["asset"]].append(q)
    verified = {}
    rows = []
    public = (ROOT / "engine/public").resolve()
    for file in index["files"]:
        p = (public / file["path"]).resolve()
        if (
            not p.is_relative_to(public)
            or not p.is_file()
            or p.stat().st_size != file["bytes"]
            or sha(p) != file["sha256"]
        ):
            raise ValueError("unverified installed model " + file["asset"])
        verified[file["sha256"]] = file["bytes"]
        for q in models.get(file["asset"]) or [{}]:
            if q and q["digest"] != file["sha256"]:
                raise ValueError("different installed file")
            bounds = q.get("bounds")
            rect = [bounds[0], -bounds[3], bounds[2], -bounds[1]] if bounds else None
            keys = tile_ids(rect, book["tiles"])
            candidates = [s["id"] for s in book["sites"] if q.get("id") == s["id"]]
            rows.append(
                dict(
                    asset=file["asset"],
                    site=q.get("id"),
                    name=q.get("name"),
                    owners=file["owners"],
                    positions=file["origins"],
                    yaw=q.get("yaw"),
                    turn=q.get("turn"),
                    sha256=file["sha256"],
                    bytes=file["bytes"],
                    expanded=file["rawBytes"],
                    path=file["path"],
                    mode=q.get("mode", "fixed"),
                    region=q.get("region", False),
                    bounds=rect,
                    tiles=keys,
                    match=candidates,
                    where="装配范围候选" if keys else "需从实体核对范围",
                )
            )
    return rows, dict(
        files=len(index["files"]),
        distinct=len(verified),
        bytesDistinct=sum(verified.values()),
        rawBytes=sum(q["rawBytes"] for q in index["files"]),
        sites=len(index["sites"]),
        activeRegions=sum(1 for q in rows if q["region"]),
        spatial=sum(1 for q in rows if q["tiles"]),
        indexFile=sha(ref),
    )


def join(a):
    book = read(a.layout)
    old, new = legacy(a.previous), legacy(a.current)
    if old["sha256"] == new["sha256"]:
        raise ValueError("choose two editions")
    coll, diff = groups(new, old, book)
    assets, summary = assembled(read(a.assets), book, a.assets)
    a.out.mkdir(exist_ok=False, parents=True)
    out = a.out
    table(
        out / "masters.csv",
        coll,
        dict(
            name="集合名",
            parents="上级集合",
            direct="当前场景直接对象",
            meshes="直接网格数",
            geometryMatches="与上一底本同名同原网格签名",
            meshVertices="引用顶点数",
            bounds="直接可见网格外框 西南东北",
            classification="使用范围",
            tiles="候选区块",
        ),
    )
    table(
        out / "compiled.csv",
        assets,
        dict(
            asset="装配键",
            site="作者站点",
            name="装配名称",
            owners="实体",
            mode="方式",
            bytes="已压缩字节",
            expanded="展开字节",
            path="引擎相对位置",
            sha256="SHA256",
            match="同站点的原生模型",
            bounds="西南东北",
            tiles="候选区块",
            where="范围依据",
        ),
    )
    zones = {}
    for k, b in book["districts"].items():
        ids = set(b["tiles"])
        models = [q for q in assets if ids.intersection(q["tiles"])]
        unique = {q["sha256"]: q["bytes"] for q in models}
        zones[k] = dict(
            name=b["name"],
            registered=b["sites"],
            nearby=[q["asset"] for q in models],
            modelBytes=sum(unique.values()),
            shared=sum(1 for q in models if set(q["tiles"]) - ids),
        )
    table(
        out / "models-by-zone.csv",
        list(zones.values()),
        dict(
            name="片区",
            registered="工作台已登记原件",
            nearby="与工作区块相交的装配资产",
            modelBytes="相交去重字节 · 片区间不可相加",
            shared="同时在其他区块的资产数",
        ),
    )
    meta = dict(
        schema=1,
        grid=book["lattice"],
        previous=old["sha256"],
        current=new["sha256"],
        objects=new["count"],
        instances=new["instances"],
        previousInstances=old["instances"],
        active=new["active"],
        scenes=new["scenes"],
        collections=len(coll),
        meshGroups=sum(q["meshes"] > 0 for q in coll),
        diff=diff,
        installed=summary,
        zones=zones,
        note="仅比较当前场景中同名网格的原始顶点、面、材质槽序和世界变换。未核修改器、贴图、材质内容与现状位置。",
    )
    same = defaultdict(list)
    for row in new["objects"]:
        if row["meshKey"]:
            same[row["meshKey"]].append(row)
    reused = [
        dict(
            mesh=mesh,
            instances=len(entries),
            vertices=entries[0]["vertices"],
            meshVertices=entries[0]["vertices"] * len(entries),
            example=entries[0]["key"],
            groups=sorted(set(k for r in entries for k in r["collections"])),
        )
        for mesh, entries in same.items()
        if len(entries) > 1
    ]
    reused.sort(key=lambda a: -a["meshVertices"])
    table(
        out / "shared-geometry.csv",
        reused,
        dict(
            mesh="几何签名",
            instances="同原网格引用数",
            vertices="单件顶点",
            meshVertices="按对象展开的顶点引用量",
            example="示例对象",
            groups="所在集合",
        ),
    )
    meta["reusedGeometry"] = len(reused)
    write(out / "sources.json", dict(**meta, groups=coll, assets=assets))
    write(out / "summary.json", meta)
    print("collections", len(coll), meta["meshGroups"], "mesh inventory", diff)
    print("assets", summary)


def find(a):
    db = read(a.directory / "sources.json")
    query = (a.find or "").casefold().replace(" ", "")
    if not query and not a.at:
        raise ValueError("supply a text or a point")

    def fits(row):
        text = (
            " ".join(str(row.get(k, "")) for k in ("name", "site", "asset", "owners", "sha256"))
            .casefold()
            .replace(" ", "")
        )
        if query not in text:
            return False
        if a.at is None:
            return True
        if not row.get("bounds"):
            return False
        w, s, e, n = row["bounds"]
        return w - a.radius <= a.at[0] <= e + a.radius and s - a.radius <= a.at[1] <= n + a.radius

    tile = None
    if a.at:
        tile = name(*(math.floor(t / EDGE) for t in a.at))
    matches = {}
    for k in ["groups", "assets"]:
        hits = [r for r in db[k] if fits(r)]
        hits.sort(key=lambda r: len(r["tiles"]))
        matches[k] = dict(count=len(hits), rows=hits[: a.limit])
    print(
        json.dumps(
            dict(grid=db["grid"], tile=tile, current=db["current"], **matches), ensure_ascii=False, indent=1
        )
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    cmd = p.add_subparsers(required=True, dest="mode")
    c = cmd.add_parser("join")
    for k in ["previous", "current", "assets", "layout", "out"]:
        c.add_argument(k, type=Path)
    f = cmd.add_parser("find")
    f.add_argument("directory", type=Path)
    f.add_argument("--find")
    f.add_argument("--at", nargs=2, type=float)
    f.add_argument("--radius", type=float, default=0.0)
    f.add_argument("--limit", type=int, default=15)
    a = p.parse_args()
    (find if a.mode == "find" else join)(a)
