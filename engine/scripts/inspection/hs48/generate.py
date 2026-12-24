# SPDX-License-Identifier: MIT
"""Resurvey the lower courts with the upstream model. No runtime site rewrites."""

import gzip
import json
import math
import struct
import sys
from collections import defaultdict
from hashlib import sha256
from pathlib import Path
from types import SimpleNamespace

HERE = Path(__file__).resolve().parent
IN = HERE / "inputs"
OUT = HERE / "output"
PINNED = HERE / "audited"


def unpack(raw):
    end = int.from_bytes(raw[:4], "little") + 4
    return json.loads(raw[4:end]), raw[end:]


def output(filename, data):
    (OUT / filename).write_text(compact(data))


def compact(value):
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False, allow_nan=False)


def digest(data):
    return sha256(data).hexdigest()


class Page:
    def __init__(self, data):
        self.data = data

    def read_bytes(self):
        return self.data


def regular(root, key):
    if root == PINNED:
        return PINNED / Path(key).name
    return (root / key) if isinstance(root, Path) else root[key]


def inputs():
    head, data = unpack((IN / "scene.wsp").read_bytes())
    atlas = json.loads((IN / "atlas.json").read_bytes())
    atlas["pages"] = head["pages"]
    pages = {}
    offset = 0
    for row in head["pages"]:
        size, key = row[10:12]
        pages["campus/pages/" + key + ".gz"] = Page(data[offset : offset + size])
        offset += size
    if offset != len(data):
        raise ValueError("Truncated survey")
    plots = json.loads((IN / "plots.json").read_bytes())
    pack = json.loads((IN / "campus.hsroads.json").read_bytes())
    entities = [{"id": p["id"], "p": p["p"], "plot": p} for p in plots]
    entities.extend(pack["entities"])
    # A measurement of a suggested pose, never a second live fleet.
    entities.append({"id": "fleet.stock.139", "ride": {"access": {}}})
    atlas["stock"] = {"pages": [], "units": [["fleet.stock.139", None, None, None, None]]}
    return SimpleNamespace(
        root=pages,
        world={"entities": entities, "paths": [], "atlas": atlas, "index": {e["id"]: {} for e in entities}},
    )


def read(_, name):
    return json.loads((PINNED / Path(name).name).read_bytes())


def binary(_, ref):
    data = (IN / Path(ref["path"]).name).read_bytes()
    if digest(data) != ref["sha256"]:
        raise ValueError(ref["path"])
    header, body = unpack(gzip.decompress(data))
    if ref["path"] == "campus/hs17.bin.gz":
        # The two exports share the old external lawn at the charging
        # apron. Calculate the new target first. The final fitter below
        # binds it to the installed wing's actual 74 signed values.
        (site,) = header["placements"]
        assert len(site["grid"]) == 74
        assert all(
            362 <= 1152 - 2 * (k // 1601) <= 366 and -1074 <= 2 * (k % 1601) - 1600 <= -1020
            for k, *_ in site["grid"]
        )
        site["grid"] = []
    return header, body


def glb(raw):
    n = int.from_bytes(raw[12:16], "little")
    h = json.loads(raw[20 : 20 + n])
    v = raw[28 + n :]
    return h, [v[q["byteOffset"] : q["byteOffset"] + q["byteLength"]] for q in h["bufferViews"]]


# The standalone preview, source builder and publisher are not imported.
sys.modules["runtime"] = SimpleNamespace(Release=None, ROOT=PINNED, regular=regular, sha=digest)
sys.modules["build"] = SimpleNamespace(ROOT=PINNED, read=read)
sys.modules["road_preview"] = SimpleNamespace(
    _read=binary, _json=compact, _filename=None, finish=None, install=None, read_navigation=None
)
sys.path.append(str(PINNED))
import huashan_east as east
from huashan_east import (
    Ground,
    Scene,
    Surface,
    court15,
    entries,
    lake,
    landmarks,
    xiyuan,
)

# The southern facade in #48 is pinned to R74. The installed inhabited
# building has a different footprint. Survey the two B1 slab corners,
# keep the 19 bays and realign only the basement infill and accessories.
# Never put a second window or floor through occupied dormitory rooms.
court12 = east.lakeside
gallery = court12.south_gallery
sheds = east.parcel.shelters
assert (gallery.WEST, gallery.SOUTH, gallery.BAYS) == (-1087.269, 366.872, 19)
assert sheds.TWELVE == (-1072.0, 366.42, 5)
# From HS_12栋_B1_01_结构, fitted to the .003 rad south edge.
gallery.WEST, gallery.SOUTH = -1084.029, 363.874
gallery.PITCH = math.hypot(-1015.706 - gallery.WEST, 364.079 - gallery.SOUTH) / 19
gallery.SILL = 2.991
gallery.MID = 2.91


def facing(scene):
    gallery._base(scene)
    gallery._course(scene, 0, 19)
    # Back the facade below the slab, with the same angle and bounds.
    # Partition long edges so a central tile need not own both ends.
    for start, end in ((0, 6), (6, 13), (13, 19)):
        scene.barriers.append(
            (
                gallery._point((start + end) * gallery.PITCH * 0.5, 0.091, -0.25),
                ((end - start) * gallery.PITCH, 0.23, 5.50),
                gallery.ANGLE,
            )
        )


gallery.build = facing
sheds.TWELVE = (-1072.0, 363.51, 5)
sheds.RIDGE_Y = 358.06
court12.PIT_TREES[4554] = (-1050.24, 362.65)
court12.BEDS = (
    court12.BEDS[0],
    (-1025.17, 360.65, 2.18, 5.40),
    (-1037.20, 362.36, 6.48, 1.92),
    court12.BEDS[3],
    (-1075.20, 362.60, 3.2, 1.57),
)
entries.TREES.update(court12.PIT_TREES)
for tree, bed_id in [(480, 2), (12077, 4)]:
    entries.TREES[tree] = court12.BEDS[bed_id][:2]

site = inputs()
world = site.world
atlas = world["atlas"]
refs = {r["path"].split("/")[1].split(".")[0]: r for r in atlas["layers"]}
hs, contacts = binary(site, refs["hsreal"])
header, _ = binary(site, refs["roadbed"])
bed = header["roadbed"]
fit = binary(site, refs["sitefit"])[0]["fit"]
prior = (IN / "prior-hsreal.bin.gz").read_bytes()
if east.HS != digest(prior) or east.NAV != atlas["navigation"]["sha256"]:
    raise ValueError("Survey revision")
former = unpack(gzip.decompress(prior))[0]
for old, current in zip(former["placements"], hs["placements"], strict=True):
    if old["asset"] == "hsyard":
        old["sha256"] = current["sha256"]
    if old != current:
        raise ValueError("Changed address for " + current["asset"])
targets = {k: east.CUT[k][0] for k in ("hslane", "hsyard", "hscourts", "hsnorth")}
for name, key in targets.items():
    data = (IN / (name + ".glb.gz")).read_bytes()
    if digest(data) != hs["models"][name] or former["models"][name] != key:
        raise ValueError(name)
    if name != "hsyard" and digest(data) != key:
        raise ValueError(name)
    # Native .3 yard carries regraded points at identical source indices.
    if name == "hsyard" and digest((IN / "prior-hsyard.glb.gz").read_bytes()) != key:
        raise ValueError(name)

east.check()
ground = Ground(*binary(site, atlas["contact"]), bed)
east.grade(ground, bed)
landmarks.approaches(ground, bed)
lake.datum(ground, fit)


# The preview predates the two new inhabited wings. Keep their 3 m
# gallery, two inner flights, west stair and all courtyard bricks on
# the floor they share. The charging apron ends on the south plinth.
def lower_edge(x, y):
    h, w = upstream_grade(x, y)
    return h, w * max(0, min(1, (370 - y) / 3))


upstream_grade = east.basement.grade_at
east.basement.grade_at = lower_edge
east.streets.landing(ground, fit)
paths = entries.walks(parcel=True)
# Door easing also writes a residual under the lake road. The last
# author of those points must be the surveyed road, not the door ramp.
# Resolve against SHORE/LEVEL before any paving or contacts are baked.
original_grade = court12.grade


def coast_grade(g, writes):
    original_grade(g, writes)
    shared = 0
    for i, (amount, delta) in list(writes.items()):
        row, col = divmod(i, 6401)
        if not (row % 4 or col % 4):
            continue
        x, y = col / 2 - 1600, 1152 - row / 2
        if not (278.27 <= y < 365 and -1095 <= x <= -1033):
            continue
        gap, height = court12.near(x, y)
        if gap > court12.SHORE_WIDTH / 2:
            continue
        road = round(100 * (height - g.height(x, -y)))
        if abs(road - delta) > 2:
            writes[i] = (1, road)
            shared += 1
    print("shared road/door samples", shared)


court12.grade = coast_grade
upper_cells = entries.fine_grade(ground, bed, paths, site)
court12.grade = original_grade
nav, costs = binary(site, atlas["navigation"])
costs = entries.route_walks(nav, east.routing(nav, costs), paths)
placements = {p["asset"]: p for p in hs["placements"]}
east.trim_hill(site, hs, ground)
entries.settle_grass(site, placements, ground, paths, fit, bed)
east.parcel.strip_old_paths(site, fit)
east.bend.install(site, fit)
court15.mask(site, placements, bed)
retained = []
for i, old, new in fit["grid"]:
    x, z = 2 * (i % 1601) - 1600, 2 * (i // 1601) - 1152
    if (
        i in upper_cells
        or lake.inside(x, -z)
        or lake.verge(x, -z)
        or (east.basement.inside(x, -z) and east.basement.grade_at(x, -z)[1] > 0)
    ):
        continue
    if ground.grid[i] != old:
        if not (-1110 <= x <= -1096 and z == -386):
            raise ValueError(("Grade conflict", i, x, z, old, new, ground.grid[i]))
        continue
    retained.append([i, old, new])
fit["grid"] = retained
fit["roots"] = [r for r in fit["roots"] if r[0] not in (481, 8584) and r[0] not in entries.TREES]
scenes = {k: Scene(site, ground) for k in east.CUT}
meshes = {k: Surface(ground) for k in east.CUT}
loop = {k: Scene(site, ground) for k in ("hscourts", "hslane", "hsyard")}
spans = defaultdict(list)
if "--ride-bays" in sys.argv:
    from depot_seams import Junction
    from east_join import Approach

    loop["hscourts"].ride_bays = []
    loop["hscourts"].junction = Junction()
    loop["hscourts"].junction.approach = Approach(
        json.loads((IN / "edge.json").read_bytes())
    )
# Keep draw-to-source identity across the contributor's opaque, light,
# glass and tile batches, even if two blocks use the very same paint.
owners = defaultdict(list)
slots = {id(s): k for k, s in loop.items()}
add_mesh = Scene.mesh


def mesh(scene, *args, **opts):
    start = len(scene.indices) // 3
    # Wall brackets begin at the former masonry axis, whereas all
    # remaining canopy parts already follow the relocated row centre.
    # Resolve them before emitting normals, not by stretching a GLB.
    if (
        scene is loop["hscourts"]
        and args
        and args[0]
        and -1073 < args[0][0][0] < -1053
        and sys._getframe(1).f_globals["__name__"] == "huashan_scene"
    ):
        caller = sys._getframe(2)
        if caller.f_globals["__name__"] == "huashan_shelters" and caller.f_code.co_name == "_row":
            delta = gallery.SOUTH - 366.872 + (-1087.269 - gallery.WEST) * math.sin(gallery.ANGLE)
            args = ([(x, y + delta if y > 365 else y, h) for x, y, h in args[0]], *args[1:])
    result = add_mesh(scene, *args, **opts)
    key = slots.get(id(scene))
    if key and len(scene.indices) > 3 * start:
        frame = sys._getframe(1)
        while frame.f_globals["__name__"] == "huashan_scene":
            frame = frame.f_back
        name = frame.f_globals["__name__"]
        n = len(scene.indices) // 3 - start
        rows = owners[key]
        if rows and rows[-1][2] == name and sum(rows[-1][:2]) == start:
            rows[-1][1] += n
        else:
            rows.append([start, n, name])
    return result


Scene.mesh = mesh


def record(fn, *args):
    def positions():
        return {
            (name, kind): len(obj.indices) // 3
            for kind, groups in [("mesh", meshes), ("scene", scenes), ("loop", loop)]
            for name, obj in groups.items()
        }

    before = positions()
    result = fn(*args)
    for (name, kind), n in positions().items():
        start = before[name, kind]
        if n > start:
            spans[name].append([kind, start, n - start, fn.__module__, fn.__name__])
    return result


record(east.canteen, meshes["hsyard"])
court, yard = scenes["hscourts"], scenes["hsyard"]
# The .3 hscross pavement was already cut back to the same kerb. Its
# sloped landing terminates at X -1008.82. Do not remove or cover it.
if not any(a["id"] == "hscross" and a["contacts"] == 1392 for a in fit["aprons"]):
    raise ValueError("Missing hscross")
# The installed hscross already uses the cut, two floor splits and
# shortened wall. Re-cutting them would remove real walkway triangles.
record(east.frontage, court)
record(east.furnish, court, yard)
record(east.hillside, court)
record(east.railing, yard)
# Rear landing 6 is only 1.5 m into the transition between the two
# grades. The original interpolation drags its door, lintel and soffit
# below the retained 8.36 m tread. Use the uphill storey at this return,
# including the two ends of its continuous gallery beam. The six frame
# heads keep their full thickness and clear 2.13 m at shoulder width.
elevation = court15.elevation


def entrance_height(h, u, v):
    y = elevation(h, u, v)
    t = max(0, min(1, (u - 25.0) / 1.4, (v + 22.3) / 3.1, (3.2 - v) / 2.2))
    if t > 0:
        y += (elevation(h, 29, 6) - y) * t
    if abs(h - (court15.REAR + 2.55)) < 0.066:
        y += 0.05
    return y


court15.elevation = entrance_height
try:
    shell = court15.build_shell(site, ground)
finally:
    court15.elevation = elevation
record(court15.square, scenes, meshes, east.planter, east.bicycle)
record(entries.walk_meshes, meshes, paths)
record(entries.squares, meshes)
platform = xiyuan.extend(site, fit, ground, scenes["hsnorth"].steps)
record(xiyuan.furniture, platform, scenes["hsnorth"])
record(lake.build, site, fit, platform, yard, meshes["hsyard"], loop["hscourts"])
record(entries.halls, court, world)

# The upper wing's original underside is a separate loadable asset.
# Derive under-eave paving from the lower apron, not the uncut slope.
court_floor = loop["hscourts"].ground


def footprint(x, y):
    h = court_floor(x, y)
    if -1075 <= x <= east.lakeside.FOOT and 360 <= y <= 367:
        return east.basement.CHARGING_BED
    return h


loop["hscourts"].ground = footprint
# The survey emits its own faceted tree crowns after the shrubs. Keep
# the authored verge intact; translate complete tree records to the
# existing campus forest. This also retires each duplicate box collider.
bank = east.parcel.bank
plant_verge = bank.verge
trees = []


class TreeSink:
    def __init__(self, source):
        self.current = source
        self.template = Scene(site, ground)

    def cylinder(self, center, radius, height, color, *args, **kwargs):
        if color == "eeeeea" and height == 1.534:
            self.current = self.template
            trees.append([*center, radius, len(self.template.positions)])
        return self.current.cylinder(center, radius, height, color, *args, **kwargs)

    def __getattr__(self, name):
        return getattr(self.current, name)


def native_verge(scene):
    sink = TreeSink(scene)
    plant_verge(sink)
    prototypes = sink.template
    assert len(prototypes.barriers) == len(trees) == 2
    ends = [r[4] for r in trees[1:]] + [len(prototypes.positions)]
    for row, end, (center, size, yaw) in zip(trees, ends, prototypes.barriers, strict=True):
        x, y, h, r, start = row
        assert (x, y) == center[:2] and size == (2 * r, 2 * r, 2.97) and yaw == 0
        crest = max(v[1] for v in struct.iter_unpack("<3f", prototypes.positions[start:end]))
        row[4] = round(100 * (crest - h + 0.467))
    print("replaced crowns", len(prototypes.indices) // 3, trees)


bank.verge = native_verge
if "--ride-bays" in sys.argv:
    from east_join import approach

    approach(ground, bed)
record(east.parcel.build, loop, world, east.planter)
bank.verge = plant_verge
assert len(trees) == 2
output("treeSockets.json", trees)
loop["hscourts"].ground = court_floor
record(east.streets.sidewalk, loop["hsyard"], east.bicycle)
record(east.streets.apron, loop["hslane"])
record(east.streets.surface, loop["hslane"], True)
record(east.streets.surface, loop["hscourts"], False)
court15.address(world)
for x, y in [(-927.35, 258.1), (-927.35, 260.0), (-929.9, 266.65)]:
    record(east.planter, court, x, y, court.ground(x, y) + 0.083, math.pi / 2)
for i, color in enumerate(("4c7779", "a05f3b", "607188", "414952", "75869b")):
    x, y = -941.6 + i * 1.02, 268.06
    record(east.bicycle, court, x, y, court.ground(x, y) + 0.106, color, 1.31)
court.barriers.append(((-939.56, 268.06, court.ground(-939.56, 268.06) + 0.53), (4.96, 1.68, 0.90), 0))
entries.open_arc(placements["hscourts"])
record(east.parcel.contacts, placements["hscourts"], loop["hscourts"])
record(east.spur.install, site, placements["hscourts"], loop["hscourts"])
record(east.lowerdoors.install, site, placements["hscourts"], loop["hscourts"])
entries.tree_positions(site, placements, ground, bed)
# Keep the installed dorm's model and all material/physical spans.
# Both the exterior and the room collision are carried by hs17.
east.streetscape(placements, ground)
east.garden_path(site, court.arch, placements["hsagro"])
for name in targets:
    raw = gzip.decompress((IN / (name + ".glb.gz")).read_bytes())
    raw, delta, nodes = record(
        east.splice,
        raw,
        name,
        scenes[name],
        meshes[name],
        shell if name == "hsyard" else None,
        loop.get(name),
    )
    print(name, "delta", delta, "bytes", len(raw), "nodes", nodes)
    (OUT / (name + ".glb")).write_bytes(raw)
for name, scene in loop.items():
    (OUT / (name + ".xyz")).write_bytes(scene.positions)
    with (OUT / (name + ".idx")).open("wb") as dest:
        from array import array

        indices = array("I", scene.indices)
        if sys.byteorder != "little":
            indices.byteswap()
        indices.tofile(dest)
if "--ride-bays" in sys.argv:
    output("ride-bays.json", loop["hscourts"].ride_bays)
output("owners.json", owners)
parts = {**scenes, **{k + "-lower": v for k, v in loop.items()}}
output("paths.json", world["paths"])
output("visits.json", [e for e in world["entities"] if e.get("anchor")])
output("spans.json", {"groups": spans, "cuts": {k: v[1] for k, v in east.CUT.items()}})
output("boxes.json", {k: scene.barriers for k, scene in parts.items()})
output("placements.json", hs["placements"])
output("bed.json", bed)
output("fit.json", fit)
output("navigation.json", nav)
(OUT / "costs.bin").write_bytes(costs)
output("steps.json", {k: s.steps for k, s in parts.items()})
output("paving.json", {k: s.paving for k, s in parts.items() if getattr(s, "paving", None)})
