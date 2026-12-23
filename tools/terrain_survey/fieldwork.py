# SPDX-License-Identifier: GPL-3.0-only
"""Select field visits from the installed map. Candidate coordinates are never observations."""

import argparse
from collections import defaultdict
from datetime import date
import csv
import math
from pathlib import Path

import shapely as sh

from ground import read, write, table, cells, Snapshot
from lattice import name, EDGE


def crossings(bodies, live):
    channels = []
    for water in bodies["water"]:
        g = sh.union_all([sh.Polygon([(x, -z) for x, _, z in f]).buffer(0) for f in water["faces"]])
        if not g.is_empty:
            sh.prepare(g)
            channels.append((water["id"], g))
    rows = []
    for key, title, _, kind, pts, stations in live.doc["profiles"]:
        centre = sh.LineString([(x, -z) for x, z in pts])
        for uid, g in channels:
            if not g.intersects(centre):
                continue
            for part in sh.get_parts(centre.intersection(g)):
                if part.length < 0.005:
                    continue
                p = part.interpolate(0.5, normalized=True)
                near = [v for v in stations if part.distance(sh.Point(v[1], -v[2])) <= 0.51]
                wet = sum(v[6] for v in near)
                rows.append(
                    dict(
                        id=key,
                        water=uid,
                        title=title,
                        kind=kind,
                        metres=round(part.length, 3),
                        x=round(p.x, 3),
                        y=round(p.y, 3),
                        wet=wet,
                        count=len(near),
                        note="核对水面与通路" if wet else "重叠不代表断路，保持分层",
                    )
                )
    return rows


FIELDS = dict(
    code="任务号",
    name="片区",
    feature="查找位置",
    why="核实内容",
    tile="区块",
    x="定位东米",
    y="定位北米",
    road="路段键",
    type="观察对象",
    detail="现场部位",
    measuredX="实测东米",
    measuredY="实测北米",
    h="实测高程米",
    datum="高程基准",
    bench="基准点或转换依据",
    when="采集日期",
    source="证据编号",
)
KINDS = ("土面", "路面", "桥面", "门槛", "岸线", "水面", "地库")


def visits(live, book, review, cross):
    _, zones = cells()
    failed = {(q["id"], q["i"]) for q in review["physics"]["rows"] if q["state"] != "point-clear"}
    tasks = []
    roads = {q["id"]: q for q in book["roads"]}
    routes = defaultdict(list)

    def add(k, x, y, why, feature, road, kind):
        tasks.append(
            dict(
                name=book["districts"][k]["name"],
                zone=k,
                feature=feature,
                road=road,
                x=round(x, 3),
                y=round(y, 3),
                why=why,
                type=kind,
                tile=name(math.floor(x / EDGE), math.floor(y / EDGE)),
            )
        )

    for c in cross:
        if c["wet"]:
            q = roads[c["id"]]
            for k in ("岸线", "路面"):
                add(q["owner"], c["x"], c["y"], "确认溪上通行方式和两岸标高", "间歇溪交点", q["id"], k)
    for road, title, _, kind, _, samples in live.doc["profiles"]:
        if road == "188244779.0":
            for i, j in [(0, "西"), (-1, "东")]:
                x, z = samples[i][1:3]
                owner = next((k for k, g in zones.items() if g.covers(sh.Point(x, -z))), roads[road]["owner"])
                add(owner, x, -z, "确认桥面与桥头铺装交界，另记桥下道路", "紫荆桥" + j + "端", road, "桥面")
        if kind == "steps":
            continue
        # Spread suggestions across each district. Exclude water, openings
        # and non-ground faces. A model location is only a wayfinding aid.
        for i, (m, x, z, _, face, _, wet) in enumerate(samples):
            if not i % 15 or i == len(samples) - 1:
                if wet or not (face or "").startswith("surface.ground.") or (road, i) in failed:
                    continue
                point = sh.Point(x, -z)
                for k in [roads[road]["owner"], *roads[road]["shared"]]:
                    if zones[k].covers(point):
                        routes[k].append((x, -z, road, title, m))
                        break
    for k, r in book["districts"].items():
        pool = routes[k]
        target = 5 if k in ("qilin_north", "qilin_south", "yanshan", "huashan") else 3
        taken = []
        for _ in range(target):
            if not pool:
                break
            if not taken:
                x, y = r["center"]
                chosen = min(pool, key=lambda a: (not a[3], math.hypot(a[0] - x, a[1] - y)))
            else:

                def far(p):
                    return min(math.dist(p[:2], q[:2]) for q in taken)

                chosen = max(pool, key=far)
                if far(chosen) < 45:
                    break
            taken.append(chosen)
            x, y, road, title, m = chosen
            add(
                k,
                x,
                y,
                "核对硬质路面和旁侧原状地面，分行记录",
                (title or "未命名道路") + " · 距线首 " + str(round(m)) + " m",
                road,
                "路面",
            )
    for a in book["sites"]:
        if a["review"]:
            add(
                a["owner"],
                a["x"],
                a["y"],
                "先找到实际入口，分别记门槛和前场",
                "原生模型 " + a["id"],
                "",
                "门槛",
            )
    for i, q in enumerate(tasks, 1):
        q["code"] = "T%03d" % i
    return tasks


def collect(a):
    live = Snapshot(a.live)
    book, review, bodies = map(read, (a.layout, a.review, a.bodies))
    c = review["compatibility"]
    if (
        not c["reusable"]
        or c["previous"] != book["runtime"]
        or c["current"] != live.source()
        or bodies["world"] != live.doc["world"]
    ):
        raise ValueError("mismatched fieldwork inputs")
    cross = crossings(bodies, live)
    tasks = visits(live, book, review, cross)
    a.out.mkdir(parents=True, exist_ok=False)
    table(
        a.out / "water-crossings.csv",
        cross,
        dict(
            id="装配道路键",
            title="名称",
            kind="类别",
            water="水体实体",
            x="交叠中心东米",
            y="交叠中心北米",
            metres="交叠长度米",
            count="附近样点",
            wet="湿区样点",
            note="初判",
        ),
    )
    table(a.out / "field.csv", tasks, FIELDS)
    write(
        a.out / "requests.json",
        dict(
            schema=1,
            world=live.doc["world"],
            lattice=book["lattice"],
            kinds=KINDS,
            frame="local east north, measured H in stated reference",
            requests=tasks,
            intersections=cross,
        ),
    )
    print(
        len(cross),
        "water intervals",
        len(tasks),
        "visits",
        sum(q["type"] == "门槛" for q in tasks),
        "entrances",
    )


def inspect(requests, rows):
    choices = {q["code"]: q for q in requests["requests"]}
    records = []
    seen = set()
    datum = set()
    for n, row in enumerate(rows, 2):
        q = {k: (row.get(label) or "").strip() for k, label in FIELDS.items()}
        if not any(
            q[k] for k in ("detail", "measuredX", "measuredY", "h", "datum", "bench", "when", "source")
        ):
            continue
        needed = ("detail", "type", "datum", "bench", "source", "when", "h", "measuredX", "measuredY")
        if q["code"] not in choices or q["type"] not in KINDS or not all(q[k] for k in needed):
            raise ValueError("missing observation detail on row " + str(n))
        date.fromisoformat(q["when"])
        uid = (q["code"], q["detail"], q["type"], q["source"])
        if uid in seen:
            raise ValueError("duplicate observation on row " + str(n))
        seen.add(uid)
        x, y, h = map(float, (q["measuredX"], q["measuredY"], q["h"]))
        if not all(map(math.isfinite, (x, y, h))):
            raise ValueError("nonfinite coordinate")
        target = choices[q["code"]]
        delta = math.hypot(x - target["x"], y - target["y"])
        datum.add(q["datum"])
        records.append(
            dict(
                code=q["code"],
                type=q["type"],
                detail=q["detail"],
                x=x,
                y=y,
                h=h,
                datum=q["datum"],
                bench=q["bench"],
                date=q["when"],
                source=q["source"],
                offsetFromSuggestionM=round(delta, 3),
                eligibleForGroundReview=q["type"] == "土面",
            )
        )
    if len(datum) > 1:
        raise ValueError("separate vertical datums before comparison")
    return dict(
        schema=1,
        world=requests["world"],
        lattice=requests["lattice"],
        count=len(records),
        status="unverified-field-observations",
        datum=next(iter(datum), None),
        observations=records,
    )


def intake(a):
    with a.csv.open(encoding="utf-8-sig", newline="") as f:
        rows = csv.DictReader(f)
        if rows.fieldnames != list(FIELDS.values()):
            raise ValueError("use the unmodified field sheet header")
        d = inspect(read(a.requests), rows)
    write(a.out, d)
    print("received", d["count"], "not applied")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    cmd = parser.add_subparsers(dest="mode", required=True)
    for mode, params in [
        ("collect", ["live", "layout", "review", "bodies", "out"]),
        ("intake", ["requests", "csv", "out"]),
    ]:
        child = cmd.add_parser(mode)
        for k in params:
            child.add_argument(k, type=Path)
    a = parser.parse_args()
    (collect if a.mode == "collect" else intake)(a)
