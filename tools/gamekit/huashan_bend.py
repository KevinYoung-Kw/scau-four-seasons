# SPDX-License-Identifier: MIT
"""Retire the baked diagonal road across the inside of the upper bend."""

from huashan_court import runs
from huashan_pages import _page

# R74 page, digest, chunk and half-open face runs. The old asphalt and
# paired footpaths cross the new carriageway and the apron at y=404.45.
# Include the thin median and the isolated fragments against the wall,
# but leave the retaining skirt and the lawn outside the bend intact.
_BEND = (
    (
        96,
        "181bf4c80ada1e4e",
        24,
        (
            (206, 207),
            (208, 214),
            (218, 221),
            (224, 225),
            (230, 231),
            (232, 235),
            (240, 248),
            (252, 254),
            (3060, 3065),
        ),
    ),
    (114, "28c8e109d0d07c8d", 4, ((68, 71), (81, 111), (323, 324))),
    (763, "dfff048d3d0f1d71", 52, ((2, 3), (7, 11))),
    (763, "dfff048d3d0f1d71", 53, ((735, 742),)),
    (794, "3faa3d94d175564a", 5, ((11, 16),)),
    (2210, "c9623204b4d492fc", 0, ((0, 1),)),
)


def install(site, fit):
    """Merge the old road cuts into site fit without changing face addresses."""
    blocks = {(r["page"], r["chunk"]): r for r in fit["display"]}
    for index, digest, chunk, spans in _BEND:
        page = site.world["atlas"]["pages"][index]
        if page[11] != digest:
            raise ValueError("华山上路弯道原图页有变")
        parts, _ = _page(site, page)
        start = sum(p[0] for p in parts[:chunk])
        count = parts[chunk][0]
        row = blocks.get((digest, chunk))
        if row is None:
            row = {"page": digest, "chunk": chunk, "fragment": start, "faces": count}
            fit["display"].append(row)
        if (row["fragment"], row["faces"]) != (start, count) or spans[-1][1] > count:
            raise ValueError("华山上路弯道分片范围有变")
        hidden = {i for a, n in row.get("omit", []) for i in range(a, a + n)}
        hidden.update(i for a, b in spans for i in range(a, b))
        row["omit"] = runs(hidden)
