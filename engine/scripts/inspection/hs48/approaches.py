# SPDX-License-Identifier: MIT
"""Pedestrian connectors. Reuse shared prefixes at branch and stair landings."""


def links(pack, read):
    points = {item["id"][8:]: item["p"] for item in pack["entities"] if item["id"].startswith("huashan.")}
    paths = list(read("paths"))

    def path(site, name, line):
        dest = "huashan." + name
        paths.append(
            {
                "id": "walk." + dest,
                "destination": dest,
                "walkOnly": True,
                "site": site,
                "points": [*line, points[name]],
            }
        )

    # The van masks its own door on the vehicle grid. Approach the step
    # on foot from the parcel lane, without routing through the chassis.
    path("hsapron", "driver", [points["bay"]])

    # Landing elevations on the authored access ramp and front aisle.
    roads = {r[0]: r[4] for r in read("navigation")["roads"]}
    arc = roads["hs.walk.parcel.arcade"]

    def step(i, h=1.34):
        x, z = arc[i]
        return [x, h, z]

    ramp = [step(5, 0.236), [-1012.6, 0.61, -285], step(6, 0.9)]
    path("hsparcel", "locker", ramp)
    aisle = [*ramp, step(7, 0.9), [-999.52, 0.9, -283.45], [-999.15, 1.12, -283.45], [-998.84, 1.34, -283.45]]
    path("hsparcel", "dock", aisle)
    lobby = [*aisle, step(8)]
    for name in ("yto", "jd", "arcade9"):
        path("hsparcel", name, lobby)
    path("hsparcel", "parking9", [*lobby, [-970.93, 1.34, -283.53]])
    service = [*lobby, step(9), step(10)]
    for name in ("sorting", "oversize"):
        path("hsparcel", name, service)
    crossing = [*service, step(11)]
    path("hsparcel", "outward", crossing)
    glass = [*crossing, step(12), step(13)]
    for name in ("glass", "shelves", "checkout"):
        path("hsparcel", name, glass)

    # Four flights down from the eastern street to the lower promenade.
    # Preserve the level rests. The rise and going belong to the treads.
    head = [[-999.1, 5.8, -353.58]]
    path("hscourtyard", "upperwalk", head)
    upper = [*head, [-1001.1, 5.84, -355.5]]
    path("hscourtyard", "shedtop", upper)
    feet = []
    y, x = -1.55, -1024.0
    for n in (12, 12, 12, 13):
        feet.append([round(x, 3), round(y, 3), -355.5])
        x += n * 0.26
        y += n * 0.15
        feet.append([round(x, 3), round(y, 3), -355.5])
        x += (16 - 49 * 0.26) / 3
    assert feet[-1] == [-1008.0, 5.8, -355.5]
    walk = [*upper, points["shedtop"], *reversed(feet)]
    path("hscourtyard", "shedwalk", walk)
    # Preserve the public lane ending at the south turn below building 11.
    # It is a navigation reference, not another selectable travel point.
    turn = roads["hs.link.d10-11.2"]
    assert turn[-1] == [-1026.978, -342.84]
    points["turn11"] = [turn[-1][0], -1.55, turn[-1][1]]
    pack["entities"].append(
        {
            "id": "huashan.turn11",
            "name": "下院步道 · 11 栋转角",
            "p": points["turn11"],
            "tags": ["district.huashan", "waypoint"],
            "anchor": {"target": [-1029.06, 0.04, -345.5]},
        }
    )
    path("hscourtyard", "turn11", [*walk, *([x, -1.55, z] for x, z in turn[4:-1])])
    walk.append(points["shedwalk"])
    path("hscourtyard", "shedstairs", walk)
    walk.extend([points["shedstairs"], [-1069.5, -1.55, -355.5]])
    path("hscourtyard", "shedlake", walk)
    path("hscourtyard", "sheds", [*walk, [-1073.65, -2.164, -355.5]])
    return paths
