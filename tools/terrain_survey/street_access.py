# SPDX-License-Identifier: GPL-3.0-only
"""Anchor and shared parking directions on the optional surveyed approach.

Keep both the old itinerary and the vehicle's authored boarding point.
Bind the common path once, independently of the individual bays.
"""

import numpy as np
from survey import read


def ties(entrance, content, old, active):
    arrival = entrance["arrival"]
    rows = read(content / "packs/campus.hsroads.json")["entities"]
    (source,) = [r for r in rows if r["id"] == arrival["id"]]
    for point in entrance["adjacent"]:
        (row,) = [r for r in rows if r["id"] == point["id"]]
        previous = old(np.array([point["p"]]))[0]
        if (
            row["p"] != point["p"]
            or not row["anchor"]["travel"]
            or abs(point["p"][1] - previous - 0.013) > 0.004
        ):
            raise ValueError(f"changed approach by {point['id']}")
    if not source["anchor"]["travel"] or source["p"] != arrival["p"]:
        raise ValueError("changed arrival at the west incline")
    approach = entrance["sharedPath"]
    bays = approach["bays"]
    paths = [
        r
        for r in read(content / "campus/parking.json")["branches"]
        if r["key"].startswith(bays)
    ]
    prefix = approach["prefix"]
    owners = [r["key"] for r in paths]
    if owners != [f"{bays}{n:02}" for n in range(1, approach["count"] + 1)] or any(
        r["points"][: len(prefix)] != prefix for r in paths
    ):
        raise ValueError("different shared arrival paths")
    before = np.array([source["p"], *prefix])
    if abs(old(before) - before[:, 1]).max() > 0.035:
        raise ValueError("source paths no longer meet the unmodified street")
    updated = before.copy()
    # This waypoint must coincide with the start of the new rise. A
    # chord straight to the middle of the ramp runs above the turnout.
    x = before[0, 0]
    updated[3, 0] = x
    updated[3, 2] = np.round(np.interp(x, *np.asarray(entrance["axis"]).T), 4)
    y = active(updated)
    updated[:, 1] = np.round(y + [0.014, 0.02, 0.02, 0.02, 0.048, 0.02], 4)
    # Last signed tie is on the deployed apron. Do not move its walk,
    # stairs, stall positions or boarding heights even slightly.
    if abs(y[-1] - before[-1, 1]) > 0.035 or np.any(
        abs(updated[:, 1] - before[:, 1]) > 1.99
    ):
        raise ValueError("unsupported station on the access ramp")
    return {
        "arrival": source["id"],
        "paths": ["walk.fleet.commuter." + k for k in owners],
        "before": before.tolist(),
        "after": updated[:-1].tolist(),
    }
