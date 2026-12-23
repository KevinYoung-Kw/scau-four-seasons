# SPDX-License-Identifier: MIT
"""Offline regression tests. A cached public runtime enables the full grid checks."""
import csv
import gzip
import json
import math
import sys
import unittest
from itertools import pairwise
from pathlib import Path
from struct import iter_unpack

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build
import huashan as hs
import huashan_court as court
import huashan_east as survey
import huashan_entries as entries
import huashan_lake as lake
import huashan_landmarks as landmarks
import huashan_parcel as parcel
import huashan_streets as streets
import huashan_xiyuan as xiyuan
from huashan_scene import Scene
from road_preview import _filename, _read, read_navigation
from runtime import ROOT, Release, cached, regular, sha

PLAN = build.read(ROOT, "game/roads/huashan.json")
LOCK = build.read(ROOT, "game/runtime.lock.json")
BASE = cached(LOCK, build.CACHE) or build.CACHE / LOCK["commit"]
CSV = ROOT / "docs/progress/districts/roads.csv"


def navigation(site):
    # The old overlay is tied to one source layout. A later campus is
    # already graded and has signed delta layers. Read that data directly,
    # without relaxing the input checks on the legacy overlay writer.
    if "campus.hsroads" not in site.world["packs"]:
        return read_navigation(BASE)
    lock = build.read(ROOT, "game/runtime.lock.json")
    meta, data = _read(site, site.world["atlas"]["navigation"])
    if (site.script != lock["script"] or site.world["version"] != lock["world"]
            or (meta["x"], meta["z"], meta["cols"], meta["rows"]) != (-1600, -1152, 3201, 1985)
            or len(data) != 3201 * 1985 + 3200 * 1984 // 32):
        raise ValueError("当前路网与锁定版本或栅格尺寸不符")
    return meta, data


def native_east(site):
    return "huashan.activity" in site.world["index"]


def decoded_faces(layer, group):
    """Read column-packed contact triangles in centimetres, east/north/up."""
    header, data = layer
    offset = 0
    for tx, tz, name, count, *_ in header["pages"]:
        if name == group:
            for i in range(count):
                values = []
                for col in range(9):
                    pos = offset + i + count * 2 * col
                    v = data[pos] + 256 * data[pos+count]
                    values.append(v - 65536 if v >= 32768 else v)
                yield tuple(sorted((tx*3200+x, -tz*3200-z, y)
                                   for x,y,z in zip(values[::3], values[1::3], values[2::3])))
        offset += count * 18
    if offset != len(data):
        raise ValueError("华山接触页字节数不符")


def courtyard_faces(site):
    """Use the installed 14–16 shell, including final clearance adjustments."""
    model = site.world["models"]["hsyard"]
    raw = regular(site.root, _filename(model)).read_bytes()
    if sha(raw) != model["sha256"]:
        raise ValueError("华山门厅文件与地图不符")
    data = gzip.decompress(raw)
    end = 20 + int.from_bytes(data[12:16], "little")
    doc = json.loads(data[20:end])
    body = memoryview(data)[end+8:]

    def rows(index, kind, component, fmt):
        accessor = doc["accessors"][index]
        view = doc["bufferViews"][accessor["bufferView"]]
        if (accessor["type"], accessor["componentType"]) != (kind,component) or "byteStride" in view:
            raise ValueError("门厅几何布局变化，需要复核")
        start = view.get("byteOffset",0) + accessor.get("byteOffset",0)
        return iter_unpack(fmt, body[start:start+view["byteLength"]])

    for node in doc["nodes"]:
        if not node["name"].startswith(f"hsyard-{court.PLOT}-"):
            continue
        if {"translation","rotation","scale","matrix"} & node.keys():
            raise ValueError("门厅不再使用世界坐标")
        for primitive in doc["meshes"][node["mesh"]]["primitives"]:
            pos = [(x,-z,y) for x,y,z in rows(primitive["attributes"]["POSITION"],"VEC3",5126,"<fff")]
            for a,b,c in rows(primitive["indices"],"SCALAR",5123,"<HHH"):
                yield [pos[a],pos[b],pos[c]]


class Roads(unittest.TestCase):
    def test_survey_requires_both_base_layers(self):
        layer = {"path": "campus/hsreal.bin.gz", "sha256": survey.HS}
        atlas = {"navigation": {"sha256": survey.NAV}, "layers": [layer]}
        self.assertTrue(survey.supports(atlas))
        self.assertFalse(survey.supports({**atlas, "layers": []}))
        self.assertFalse(survey.supports({**atlas, "navigation": {"sha256": "other"}}))
        self.assertFalse(survey.supports({**atlas, "layers": [{**layer, "sha256": "other"}]}))

    def test_landmark_survey(self):
        from huashan_bridge import NORTH, SOUTH, level, top
        for j in range(67):
            t = (j/66-.5) * math.hypot(7.966, 29.991)
            x, y = -1227.407 + j*7.966/66, 368.786 - j*29.991/66
            self.assertAlmostEqual(landmarks.bridge(x, y, top(t))[2], level(t), places=5)
            if abs(t) >= 7.5:
                self.assertEqual(level(t), NORTH if t<0 else SOUTH)
        self.assertAlmostEqual(top(0) - top(15), 1.665)
        cx, cy = -1223.424, 353.7905
        self.assertAlmostEqual(
            landmarks.bridge(cx, cy, 1.68)[2] - landmarks.bridge(cx, cy, 0.79)[2], 0.89
        )
        for name in (
            "bridge",
            "rotunda",
            "wing",
            "careers",
            "skylight",
            "square",
            "stands",
            *landmarks.BLOCKS,
        ):
            # The PLY reader decodes indices lazily. Stream every face so a
            # malformed tail cannot pass just because the first triangle fits.
            count = 0
            for count, (pts, color) in enumerate(landmarks.model(name, lambda *p: p), 1):
                if len(color) != 4 or len(pts) != 3 or len(set(pts)) != 3:
                    self.fail(f"{name} face {count}: invalid triangle or colour")
                for x, y, h in pts:
                    if not (-1473 < x < -915 and 178 < y < 375 and math.isfinite(h)):
                        self.fail(f"{name} face {count}: invalid ENU {(x, y, h)}")
            self.assertGreater(count, 0, name)

    @unittest.skipUnless(BASE.is_dir(), "需要内置华山的底图")
    def test_landmark_replacement(self):
        site = Release(BASE)
        atlas = site.world["atlas"]
        ref = next(i for i in atlas["layers"] if i["path"] == "campus/hsreal.bin.gz")
        placements = {i["asset"]: i for i in _read(site, ref)[0]["placements"]}
        models = site.world["models"]
        lake = placements["hslake"]
        if native_east(site):
            # Test the compiled replacements directly. Running the old survey
            # a second time would delete the new entrance and bridge.
            for key in (*landmarks.TARGETS, "hsarch"):
                self.assertEqual(placements[key]["sha256"], models[key]["sha256"])
            self.assertEqual(lake["sha256"], landmarks.TARGETS["hslake"])
            revised = "hsreal-bridge-deck" in _read(site, ref)[0]["supports"]
            self.assertEqual(sum(models[k]["triangles"] for k in ("hsarch","hslinks")),
                             146288 if revised else 141980)
            expected = {"render": []}
            landmarks.hide_bridge(site, expected)
            def drops(rows):
                return {(r["page"], r["chunk"], i) for r in rows
                        for start, n in r["drop"] for i in range(start, start+n)}
            old = drops(expected["render"])
            self.assertEqual(len(old), 488)
            self.assertEqual(drops(placements["hsarch"]["render"]), old)
            self.assertFalse(drops(lake["render"]) & old)
            expected = {"render": [], "physical": []}
            landmarks.hide_entry(site, expected)
            self.assertLessEqual(drops(expected["render"]), drops(placements["hsactivity"]["render"]))
            self.assertEqual(placements["hsactivity"]["physical"], expected["physical"])
        else:
            for key, digest in landmarks.TARGETS.items():
                self.assertEqual(placements[key]["sha256"], digest)
            before = sum(n for row in lake["render"] for _, n in row["drop"])
            landmarks.hide_bridge(site, lake)
            self.assertEqual(
                sum(n for row in lake["render"] for _, n in row["drop"]) - before, 488
            )
            landmarks.hide_entry(site, placements["hsactivity"])
        self.assertTrue(all(isinstance(r["lower"], list) for r in lake["render"]))
        self.assertIn(
            "surface.architecture-entry-1-614119144.-31.-7",
            [r["id"] for r in placements["hsactivity"]["physical"]],
        )
        track = placements["hstrack"]
        if not native_east(site):
            landmarks.stadium(track)
        pages, _ = _read(site, atlas["contact"])
        counts = {f"surface.{name}.{x}.{z}": n for x, z, name, n, *_ in pages["pages"]}
        self.assertEqual(
            sum(n for cut in track["physical"] for _, n in cut["drop"]), 48
        )
        for cut in track["physical"]:
            self.assertEqual(counts[cut["id"]], cut["faces"])
        if not native_east(site):
            landmarks.locations(site.world)
        for key in ("huashan.activity", "huashan.stands"):
            ref = site.world["index"][key]
            i = int(ref["pointer"].split("/")[-1])
            matches = [e for e in site.world["entities"] if e["id"] == key]
            self.assertEqual(len(matches), 1)
            # The engine's pointers are relative to the authoring pack.
            # Only the original preview writer indexed the flat entity list.
            if native_east(site):
                self.assertEqual(ref["pack"], "campus.hsroads")
                self.assertEqual(ref["file"], "content/packs/campus.hsroads.json")
            else:
                self.assertEqual(site.world["entities"][i]["id"], key)
            self.assertTrue(matches[0]["anchor"]["travel"])

    def test_xiyuan_level_and_facade(self):
        self.assertAlmostEqual(court.THRESHOLD, 2.13 + 1.50)
        self.assertAlmostEqual(court.UPPER - court.THRESHOLD, 3.24)
        for u, v in [(23.36, -8.2), (12.12, -1.46), (21.2, -28.28)]:
            self.assertAlmostEqual(
                court.elevation(court.PORTAL_SILL, u, v, court.PORTAL_SILL),
                court.THRESHOLD)
            self.assertAlmostEqual(
                court.elevation(court.REAR, u, v, court.PORTAL_SILL), court.UPPER)
        plot = next(b for b in hs.footprints()["buildings"] if b["id"] == court.PLOT)
        self.assertEqual(tuple(plot["xy"][4]), court.FRONT.a)
        self.assertEqual(tuple(plot["xy"][5]), court.FRONT.b)
        self.assertAlmostEqual(court.elevation(court.REAR, 12, -1), court.UPPER)
        self.assertAlmostEqual(court.elevation(court.REAR, 12, 10), court.REAR)
        for u, v in [(12, -1), (21, -27), (5, 12), (22, 28)]:
            heights = [court.elevation(court.REAR+i*hs.huashan_dorms.FLOOR,u,v)
                       for i in range(7)]
            self.assertTrue(all(b-a > 2.6 for a,b in pairwise(heights)))
            self.assertAlmostEqual(heights[-1], court.UPPER+6*court.PITCH)

    def test_no_15_plaza(self):
        paths = entries.walks()
        self.assertEqual(paths["d14-16.gate"][-1], paths["d15.bay"][0])
        self.assertIn(paths["d15.bay"][0], paths["d14-16.3"])
        samples = {}
        def collect(x, y, z, weight):
            if weight >= .999:
                samples[x,y] = z
        court.grade(collect)
        for x,y in (paths["d14-16.3"][-1],paths["d15.bay"][-1]):
            level = samples[round(2*x)/2,round(2*y)/2]+court.PAVING
            self.assertAlmostEqual(level, court.THRESHOLD, delta=.015)
        for x,y in samples:
            self.assertGreater(min(court.reach(*court.uv(x,y))),2.25)

    @unittest.skipUnless(BASE.is_dir(), "需要锁定底包中的西园 V11 铺装")
    def test_xiyuan_native_forecourt(self):
        site = Release(BASE)
        atlas = site.world["atlas"]
        def layer(name):
            ref = next(r for r in atlas["layers"] if r["path"] == "campus/"+name+".bin.gz")
            return _read(site, ref)[0]
        fit = layer("sitefit")["fit"]
        ground = hs.Ground(*_read(site, atlas["contact"]), layer("roadbed")["roadbed"])
        apron = xiyuan.Forecourt(fit, ground)
        support = []
        if native_east(site):
            # Re-project just the authored delta on the unmodified source
            # vertices. Compare both rendered tiles and actual walkable faces.
            plan = {**fit, "display": [{**r, "move": []} for r in fit["display"]]}
            xiyuan.extend(site, plan, ground, support)
            for source, expected in zip(fit["display"], plan["display"]):
                self.assertLessEqual(set(map(tuple,expected["move"])),
                                     set(map(tuple,source.get("move", []))))
            ref = next(r for r in atlas["layers"] if r["path"] == "campus/hsreal.bin.gz")
            faces = set(decoded_faces(_read(site, ref), "hsreal-east-steps"))
            expected = {tuple(sorted(tuple(round(v*100) for v in p) for p in tri))
                        for tri in support}
            self.assertFalse(expected-faces, len(expected-faces))
        else:
            xiyuan.extend(site, fit, ground, support)
        # Paved support follows the full return, including the curved
        # edge that the former road cut off at u=76.
        vertices = {pt for tri in support for pt in tri}
        for i in range(12,37):
            self.assertIn(lake.wing(i),vertices)
        self.assertIn((*lake.CREST,lake.FLAT),vertices)
        self.assertTrue(all(p[2] == lake.FLAT for p in vertices
                            if apron.local(*p[:2])[1] < apron.crest))
        self.assertTrue(all(sum((p[0]-tri[0][0])*(q[1]-tri[0][1])
                                - (p[1]-tri[0][1])*(q[0]-tri[0][0])
                                for p,q in pairwise(tri)) > 0 for tri in support))
        for row in apron.panels():
            self.assertAlmostEqual(row[0][2], 2.127, delta=.004)
            for x,y,z in row:
                u,v = apron.local(x,y)
                self.assertAlmostEqual(apron.height(u,v), z, delta=.001)
            x,y,_ = row[-1]
            if apron.local(x,y)[1] < apron.crest-.001:
                self.assertAlmostEqual(apron.local(x,y)[0],76)
                continue
            dx,dy = x-xiyuan.TIP[0], y-xiyuan.TIP[1]
            self.assertAlmostEqual(min(dy-xiyuan.LAKE*dx, -dy-xiyuan.HILL*dx), .005)
        for colour in (xiyuan.PINK,xiyuan.YELLOW):
            for side in (0,1):
                for edges in apron.inlays(colour,side):
                    for x,y,z in edges:
                        u,v = apron.local(x,y)
                        self.assertGreater(z,apron.height(u,v))
                        self.assertLessEqual(u,76+apron.span(v)+.001)

    def test_xiyuan_lake_lane(self):
        # V11 sections[120] and sections[0], transformed into map metres.
        for x,y in [(-1112.252,409.286),(-1112.52,413.938),
                    (-1112.468,417.336),(-1111.433,424.077)]:
            self.assertGreater(lake.profile(x,y)[0],2.125+.42)
        for i in range(37):
            self.assertGreater(lake.profile(*lake.wing(i)[:2])[0],2.125)
        self.assertLess(math.dist(lake.stair(lake.RUN*lake.COUNT,0,2.127),
                                  (-1093.191,425.003,2.127)),.01)
        self.assertAlmostEqual(lake.FLAT+.003-.17*lake.COUNT,.087)
        for a,b in pairwise(lake.LANE):
            self.assertLess(abs(a[2]-b[2])/math.dist(a[:2],b[:2]),.24)

    def test_hall_depth_and_passages(self):
        plots = {row["id"]: row["xy"] for row in hs.footprints()["buildings"]}
        paths = entries.walks()
        for name, east, west, y, _, radius in entries.HALLS:
            # The east arc and courtyard chord have different lengths on
            # the two mapped plots. Avoid scaling a copy of the 12/13 hall.
            outline = plots[hs.huashan_dorms.BLOCKS[int(name[1:3])]]
            chord = [x + (u-x)*(y-a)/(b-a)
                     for (x, a), (u, b) in pairwise(outline) if min(a, b) <= y < max(a, b)]
            self.assertAlmostEqual(max(chord), east, delta=.05)
            self.assertAlmostEqual(min(chord), west, delta=.05)
            front = paths[name + ".front"]
            back = paths[name + ".court"]
            self.assertGreater(front[0][0], east)
            self.assertLess(back[0][0], west)
            for suffix, sign in ((".hallA", -1), (".hallB", 1)):
                line = paths[name + suffix]
                self.assertEqual((line[0], line[-1]), (front[-1], back[-1]))
                for x, north in line[1:-1]:
                    self.assertTrue(west < x < east)
                    self.assertTrue(3.5 < sign*(north-y) < radius)

    def test_shore_and_dorm_road(self):
        self.assertEqual(len(streets.SHORE), len(streets.LEVEL))
        cells = set()
        rows = {"852603772.0": ["852603772.0", "", 4.45, "living_street", []]}
        streets.navigation(
            rows,
            [(-996.125, -355.16), (-1000.56, -378.04)],
            lambda x, z, c: cells.add((x, -z, c)),
        )
        self.assertAlmostEqual(rows["852603772.0"][2], 7.4)
        for line, half in [(streets.SHORE, 3.55), (streets.MAIN, 5.05)]:
            for a, b in pairwise(line):
                self.assertTrue(
                    all((x, y, 10) in cells for x, y, _ in hs.corridor([a, b], half))
                )
        for (a, b), (h, k) in zip(pairwise(streets.SHORE), pairwise(streets.LEVEL)):
            self.assertLess(abs(h - k) / math.dist(a, b), 0.09)
        for shore in [True, False]:
            scene = object.__new__(Scene)
            scene.ground = lambda x, y: 0
            scene.paving = []
            scene.barriers = []
            colours = set()
            scene.mesh = lambda q, faces, c, seen=colours: seen.add(c)
            streets.surface(scene, shore)
            self.assertEqual(streets.YELLOW in colours, not shore)

    def test_upper_walk_and_markings(self):
        import huashan_lakeside as court

        rows, knots = streets.sections()
        self.assertEqual(court.CLEAR, 1.50)
        self.assertEqual(court.RIGHT - court.LEFT - 2 * court.CHEEK, court.CLEAR)
        self.assertGreater(court.CENTRE, (342 + court.walk_edge()[-1][1]) / 2)
        for row in rows:
            if row.distance <= knots[1]:
                x, y = row.xy(row.half + streets.WALK)
                self.assertAlmostEqual(court.walk_x(y), x, places=6)
        # A legacy join left the tactile strip incomplete, with a tree at
        # the free end. Verify continuity on both sides of that join.
        scene = object.__new__(Scene)
        scene.ground = lambda x, y: 0.0
        scene.paving, scene.barriers, tactile, yellow = [], [], [], []

        def collect(q, faces, c):
            if c == "c6b18b":
                tactile.append(q)
            if c == streets.YELLOW:
                yellow.append(q)

        scene.mesh = collect
        streets.upper_road(scene)
        self.assertGreater(len(tactile), len(rows) * 0.9)
        for a, b in pairwise(tactile):
            self.assertLess(math.dist(a[1], b[0]), 1e-5)
            self.assertLess(math.dist(a[2], b[3]), 1e-5)
        for row in rows:
            if row.distance > knots[2]:
                break
            x, y = row.xy(row.half + 1.01)
            self.assertGreater(math.dist((x, y), entries.TREES[12193]), 1.5)
            self.assertTrue(
                any(math.dist(q[0][:2], row.xy(row.half - 0.29)) < 1e-5 for q in yellow)
            )
        for side in (-1, 1):
            pts = [r.xy(side * (r.half - 0.22)) for r in rows]
            headings = [math.atan2(y - v, x - u) for (u, v), (x, y) in pairwise(pts)]
            self.assertLess(
                max(math.acos(math.cos(a - b)) for a, b in pairwise(headings)),
                math.radians(4),
            )

    def test_bicycle_row_kerb_contact(self):
        scene = object.__new__(Scene)
        scene.ground = lambda x, y: 6.30
        scene.mesh = lambda *args: None
        scene.steps, scene.paving, scene.barriers = [], [], []
        survey.parking_deck(scene)
        survey.frontage(scene)
        streets.upper_road(scene)
        # Probe both sides of the bend, including the wedge at the last bike.
        # Round like the runtime contact archive before testing coverage.
        faces = [[(round(x, 2), round(y, 2)) for x, y, _ in tri]
                 for tri in scene.steps + scene.paving
                 if any(-1015 < x < -1005 and 399 < y < 408 for x, y, _ in tri)]
        for x, y in [(-1012, 403.25), (-1011, 402.75), (-1010, 402),
                     (-1009, 404.25), (-1008, 405), (-1007, 403)]:
            self.assertTrue(any(all((b-u)*(y-v) >= (c-v)*(x-u) - 1e-8
                                    for (u, v), (b, c) in pairwise(q + q[:1]))
                                for q in faces), (x, y))

    def test_lake_court_levels(self):
        import huashan_lakeside as shore
        import huashan_shelters as sheds

        # Sample the old high bank as the incoming elevation. It must not
        # raise either the asphalt or the lower entrance back to storey 1.
        for y, left, right, level in [
            (293, -1028, -1016, 0.15),
            (321, -1038, -1026, -0.85),
            (344, -1055, -1034, sheds.FLOOR - 0.1),
            (352, -1055, -1034, sheds.FLOOR - 0.1),
        ]:
            for x in range(left, right + 1):
                self.assertAlmostEqual(shore.target(x, y, 5.4), level, delta=0.01)
        for x, y, h in shore.EDGE[4:]:
            left, grade = shore.edge(y)
            self.assertAlmostEqual(left, x)
            self.assertAlmostEqual(grade, h)
        for y in (293, 321, 344, 352):
            left, _ = shore.edge(y)
            samples = [shore.target(left + i * 0.25, y, 5.4) for i in range(36)]
            self.assertLess(max(abs(a - b) for a, b in pairwise(samples)), 0.08)

    def test_west_garden_turning_apron(self):
        from types import SimpleNamespace

        import huashan_basement as basement
        import huashan_lake as lake

        # Both half-metre corrections and the later verge fit used to
        # create a ridge beneath the rear axle when backing off the steps.
        cells = {
            (2304 - iy) * 6401 + ix + 3200
            for ix in range(-2236, -2219)
            for iy in range(800, 808)
            if ix % 4 or iy % 4
        }
        ground = SimpleNamespace(
            height=lambda x, z: -2.92, fine=dict.fromkeys(cells, 36)
        )
        writes = dict.fromkeys(cells, (1, 36))
        lake.lower_verge(ground, writes)
        self.assertTrue(cells.isdisjoint(ground.fine))
        self.assertTrue(cells.isdisjoint(writes))
        self.assertAlmostEqual(basement.COURT - basement.LOW, 12 * 0.15)
        self.assertAlmostEqual(basement.SILL - basement.COURT, 0.28)

    def test_lower_walk_and_charging_bays(self):
        import huashan_lakeside as shore
        import huashan_shelters as sheds

        s = object.__new__(Scene)
        s.paving, s.barriers, s.steps = [], [], []
        s.ground = lambda x, y: shore.target(x, y, 5.4)
        s.mesh = lambda *args: None
        shore.build(s)
        # Keep continuous support over the former central ridge and both aisles.
        tiles = [
            t
            for t in s.paving
            if all(-1055 <= x <= -1034 and 341 <= y <= 356 for x, y, _ in t)
        ]
        area = sum(
            ((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])) / 2
            for p, q, r in tiles
        )
        self.assertAlmostEqual(area, 21 * 15)
        levels = [shore.LOW + shore.LIFT] + [
            p[2] for p, _, _ in s.steps[::2] if p[1] == 318
        ]
        self.assertAlmostEqual(levels[-1], shore.HIGH + shore.LIFT)
        self.assertTrue(all(0 <= b - a < 0.19 for a, b in pairwise(levels)))
        s.barriers.clear()
        sheds.build(s)
        self.assertEqual(len(s.barriers), len(set(s.barriers)))
        open_bikes = [p for p, _, _ in s.barriers if 348 < p[1] < 351]
        self.assertEqual(len(open_bikes), 6)
        self.assertEqual(len({p[:2] for p in open_bikes}), 6)
        for (x, y, h), _, _ in s.barriers:
            self.assertTrue(-1073 < x < -1034 and 340 < y < 367)
            self.assertAlmostEqual(
                s.ground(x, y) + shore.LIFT, sheds.FLOOR, delta=0.005
            )

    def test_charging_stair_in_marked_view(self):
        import huashan_lakeside as shore

        # Project the clear opening back to the annotated 1160 x 922 view.
        # Eye (-1017, 3.57, -349) looks at (-1029, -.24, -349), FOV 58°.
        depth = ((-1017 - shore.FOOT) * 12 + (3.57 - shore.BASE) * 3.81) / math.hypot(
            12, 3.81
        )
        pixels = 461 / (depth * math.tan(math.radians(29)))
        centre = 580 + (shore.CENTRE - 349) * pixels
        # Shift a further metre toward No. 12 from the previously marked opening.
        self.assertAlmostEqual(shore.CENTRE - 354.5, 1.0)
        self.assertAlmostEqual(centre - shore.CLEAR * pixels / 2, 1070 + pixels, delta=20)
        self.assertAlmostEqual(centre + shore.CLEAR * pixels / 2, 1200 + pixels, delta=20)
        self.assertAlmostEqual(shore.LEFT, 354.5)
        self.assertGreater(shore.walk_edge()[-1][1] - shore.RIGHT, 1.5)

        # The grass grid has metre-wide cells. Its two half-cell cuts
        # must close the old opening and meet the outside of both cheeks.
        s = object.__new__(Scene)
        s.paving = []
        s.ground = lambda x, y: shore.target(x, y, 5.4)
        spans = []

        def mesh(points, faces, colour):
            if points[0][0] == shore.FOOT:
                spans.append((points[0][1], points[2][1]))

        s.mesh = mesh
        shore.surface(s, 340, 365, shore.END, shore.north)
        self.assertEqual(
            [(b, c) for (_, b), (c, _) in pairwise(spans) if b != c],
            [(shore.LEFT, shore.RIGHT)],
        )
        self.assertTrue(any(a <= 349 < b for a, b in spans))

    def test_charging_court_layout(self):
        import huashan_lakeside as shore
        import huashan_shelters as sheds
        import huashan_south_gallery as south

        self.assertLess(shore.RIGHT, shore.walk_edge()[-1][1])
        self.assertLess(sheds.TWELVE[0], sheds.RIDGE_X)
        self.assertLess(sheds.RIDGE_X, sheds.ELEVEN[0])
        self.assertGreater(sheds.TWELVE[1] - sheds.RIDGE_Y - 2 * sheds.EAVE, 2)
        self.assertAlmostEqual(south.MID - south.SILL, south.UPPER - south.MID)
        self.assertAlmostEqual(south.MID - south.SILL, 3.5, delta=0.15)
        for x in range(-1072, -1025):
            for y in (364, 365, 366):
                self.assertAlmostEqual(
                    shore.target(x, y, 5.4) + shore.LIFT, shore.BASE, delta=0.005
                )
        for x in range(shore.FOOT, shore.END + 1):
            # No ridges at the transition to the wall beside the steps.
            row = [shore.target(x, y, 5.4) for y in range(358, 368)]
            self.assertLess(max(abs(a - b) for a, b in pairwise(row)), 0.5)
        s = object.__new__(Scene)
        s.paving, s.steps, s.barriers = [], [], []
        s.ground = lambda x, y: shore.target(x, y, 5.4)
        s.mesh = lambda *args: None
        shore.build(s)
        sheds.build(s)
        for (x, y, _), (w, d, _), yaw in s.barriers:
            if -1073 < x < shore.FOOT:
                half = (abs(math.sin(yaw)) * w + abs(math.cos(yaw)) * d) / 2
                self.assertGreater(abs(y - shore.CENTRE) - half, 1.25)
                if -1073 < x < -1054:
                    self.assertGreater(abs(y - 362.98) - half, 0.89)

    def test_upper_apron_corners_and_guard(self):
        import huashan_lakeside as shore

        # Shoot through both banks and the triangular gap behind the scooters.
        # No base terrain is present, so even a narrow missing face is visible.
        grass = [(-1007.9, 340.68), (-1005.4, 341.9), (-1011.2, 365.12),
                 (-1010.3, 369.2), (-1012.1, 376.98)]
        tiles = [(-1002.1, 341.9), (-1007.9, 358.6), (-1007.1, 359.6),
                 (-1007.98, 364.2)]
        s = Section(grass + tiles)
        s.paving = []
        s.ground = lambda x, y: 5.7 + .01 * (x + 1006) ** 2
        rails = []
        s.cylinder = lambda *args: None
        s.beam = lambda a, b, *args: rails.append((a, b))
        shore.upper_apron(s)
        for point, heights in s.hits.items():
            self.assertEqual(len(heights), 1, (point, heights))
        self.assertEqual(len(rails), 3 * len(s.barriers))
        # Each rail run continues to the next without a dangling end. The
        # only break on the west side must line up with the stair cheeks.
        for level in range(3):
            line = rails[level::3]
            breaks = [(b, c) for (_, b), (c, _) in pairwise(line) if b != c]
            self.assertEqual(len(breaks), 1)
            self.assertAlmostEqual(line[0][0][1], shore.LEFT + shore.CHEEK / 2)
            self.assertAlmostEqual(breaks[0][0][1], shore.SOUTH_EDGE + .08)
            self.assertAlmostEqual(breaks[0][1][1], shore.RIGHT - shore.CHEEK / 2)
            self.assertAlmostEqual(line[-1][1][1], streets.MOSAIC_JOIN)
        for (_, y, _), (width, depth, _), yaw in s.barriers:
            half = (abs(math.sin(yaw)) * width + abs(math.cos(yaw)) * depth) / 2
            self.assertGreaterEqual(abs(y - shore.CENTRE) - half, shore.CLEAR / 2)
        # Both meshes must share all five joint vertices in 3D, including
        # the intermediate ones where the parking strip changes grade.
        apron = {p for tri in s.paving for p in tri}
        s.paving = []
        streets.upper_road(s)
        road = {p for tri in s.paving for p in tri}
        first = next(r for r in streets.sections()[0] if r.distance >= streets.PARK_START)
        for k in range(5):
            x, y = first.xy(first.half + streets.WALK + streets.PARK_WIDTH * k / 4)
            joint = x, y, s.ground(x, y) + .206
            for vertices in (apron, road):
                self.assertLess(min(math.dist(p, joint) for p in vertices), 1e-7)

    def test_charging_court_to_upper_road(self):
        import huashan_lakeside as shore
        import huashan_shelters as sheds

        s = object.__new__(Scene)
        s.paving, s.barriers, s.steps = [], [], []
        s.mesh = lambda *args: None
        s.ground = lambda x, y: shore.target(x, y, 5.7)
        shore.charging_stair(s)
        z = sheds.FLOOR
        x = shore.FOOT
        rises = landings = 0
        for a, b, c in s.steps[::2]:
            self.assertAlmostEqual(a[0], x)
            self.assertAlmostEqual(c[1] - a[1], 1.50)
            self.assertAlmostEqual((a[1] + c[1]) / 2, shore.CENTRE)
            self.assertEqual(a[2], b[2])
            if b[0] - a[0] > 1:
                self.assertAlmostEqual(a[2], z)
                landings += 1
            else:
                self.assertAlmostEqual(a[2] - z, 0.15)
                rises += 1
            x, z = b[0], a[2]
            self.assertLess(s.ground(x, shore.CENTRE), z)
        self.assertEqual((rises, landings), (49, 3))
        self.assertAlmostEqual(x, shore.END)
        self.assertAlmostEqual(z, shore.landing_height(s, x, shore.CENTRE))
        self.assertTrue(
            all(
                abs(y - shore.CENTRE) - w / 2 >= 0.75 - 1e-6
                for (_, y, _), (_, w, _), _ in s.barriers
            )
        )
        for x, y in shore.PIT_TREES.values():
            self.assertTrue(y < shore.LEFT or y > shore.RIGHT)
        tx, ty = shore.WALK_TREE
        well = next(p for p, _, _ in s.barriers if p[:2] == (tx, ty))
        self.assertAlmostEqual(well[2] - 0.075, shore.landing_height(s, tx, ty))
        for x, y in shore.walk_edge()[1:]:
            self.assertAlmostEqual(
                shore.landing_height(s, x, y), s.ground(x, y) + 0.206
            )
        self.assertFalse(
            any(not math.isfinite(v) for tri in s.paving for p in tri for v in p)
        )

    def test_parcel_frontage(self):
        # Three locker banks share a datum clear of the public aisle.
        s = object.__new__(Scene)
        s.barriers, s.steps = [], []
        s.mesh = lambda *args: None
        parcel.arcade(s)
        interior = list(s.barriers)
        parcel.platform(s)
        self.assertEqual({round(q[0][2], 3) for q in s.steps}, {0.895, 1.120, 1.345})
        from huashan_bank import PAVING, bed

        road = bed(-994.26, 284.5) + PAVING
        self.assertAlmostEqual(parcel.EXIT_TOP - road, 1.113, places=3)
        self.assertAlmostEqual(parcel.delivery.PARK[2], road)
        self.assertAlmostEqual(parcel.LOCKER_TOP - road, 0.663)
        for x in (-1018.46, -1016, -1012.6, -1012, -1011, -1010, -1007, -1002, -999.48):
            reveal = parcel.LOCKER_TOP - (bed(x, 284) + PAVING)
            self.assertGreaterEqual(reveal, 0.15)
            self.assertLessEqual(reveal, 0.664)
        for (x, y, z), (w, d, h), _ in interior:
            if x in (-1015.51, -1010.32, -1002.182, -1005.405):
                self.assertAlmostEqual(z - h / 2, parcel.LOCKER_TOP)
        # The front edge remains level and unbroken across the doorway.
        lip = [(x, h) for face in s.steps for x, y, h in face if y > 283]
        self.assertEqual(
            {x for x, h in lip if h == parcel.EXIT_TOP and x <= -982.74},
            {-999.12, -982.74},
        )
        self.assertTrue(all(h == parcel.EXIT_TOP for x, h in lip if x > -999.12))
        self.assertEqual(min(x for x, h in lip), -1018.46)
        self.assertGreater(len(s.glazing), 0)
        self.assertTrue(all(0 < c[3] < 255 for _, c in s.glazing))
        # Include the two banks formerly drawn as 82 mm poster planes.
        cases = sorted(
            (x, y, d)
            for (x, y, _), (w, d, h), _ in s.barriers
            if w > 5 and 2.1 < h < 2.4 and y > 281.8
        )
        self.assertEqual(
            [x for x, y, d in cases],
            [-1015.51, -1010.32, -1002.182, parcel.yto.X + parcel.yto.WIDTH / 2],
        )
        for x, y, d in cases:
            self.assertGreaterEqual(d, 0.58)
            self.assertAlmostEqual(y - d / 2, parcel.yto.Y - parcel.yto.DEPTH)
            self.assertLess(abs(y + d / 2 - parcel.yto.Y), 0.05)
        self.assertFalse(
            any(w > 5 and d < 0.1 for _, (w, d, h), _ in s.barriers if h > 2.1)
        )
        # Check all four corners of the fixtures and every floor vertex
        # against the original 614119148 north wing, independent of the mesh.
        wing = next(
            b["xy"] for b in hs.footprints()["buildings"] if b["id"] == 614119148
        )
        west, north = wing[19]
        east, south = wing[17]
        self.assertAlmostEqual(north, parcel.FRONT)
        for (x, y, h), (w, d, height), angle in interior:
            self.assertEqual(angle, 0)
            self.assertGreaterEqual(x - w / 2, west)
            self.assertLessEqual(x + w / 2, east)
            self.assertGreater(y - d / 2, south)
            self.assertLessEqual(y + d / 2, north)
        for triangle in s.steps:
            for x, y, h in triangle:
                # The tiled platform ends under the original gallery lip.
                self.assertTrue(west <= x <= east and south < y <= 284.25)
                if y > north:
                    self.assertGreaterEqual(x, -1018.46)
        route = entries.walks(parcel=True)["parcel.arcade"]
        # The filmed turn stays on the front side of both dispatch
        # kiosks. The second zig-zag behind them was a false shortcut.
        self.assertTrue(277 < min(y for x, y in route) < 278)
        self.assertTrue(any(x > -989 and y < 278 for x, y in route))
        self.assertFalse(any(-994 < x < -992 and y < 279.4 for x, y in route))
        self.assertEqual(
            sum((a[1] > north) != (b[1] > north) for a, b in pairwise(route)), 2
        )

    def test_loading_truck(self):
        import struct

        import huashan_delivery as truck
        import truck_ride as rig

        batches = rig.build()
        for key in (
            "wheelFL",
            "wheelFR",
            "wheelRL",
            "wheelRR",
            "body",
            "doorL",
            "doorR",
            "brake",
            "headlamp",
            "steering",
            "glassFront",
            "glassDoorL",
            "glassDoorR",
            "cockpit",
        ):
            self.assertGreater(len(batches[key][4]), 0, key)
        # Actual rendered envelope excludes the wing mirrors.
        points = [p for pts, *_ in batches.values() for p in pts]
        _, height, length = (max(col) - min(col) for col in zip(*points))
        for got, expected in [(height, 3.4), (length, 5.995)]:
            self.assertAlmostEqual(got, expected, places=3)
        self.assertAlmostEqual(truck.BOX, 4.2)
        self.assertAlmostEqual(truck.FRONT - truck.REAR, 3.365)
        blob, stats = rig.compile_model()
        count = struct.unpack_from("<I", blob, 12)[0]
        doc = json.loads(blob[20 : 20 + count])
        self.assertEqual(stats["nodes"], len(doc["nodes"]))
        self.assertEqual(
            stats["triangles"], sum(len(v[-1]) // 3 for v in batches.values())
        )
        for n in doc["nodes"]:
            if n["name"].startswith("wheel"):
                self.assertEqual(n["translation"], rig.pivot(n["name"]))
                self.assertAlmostEqual(
                    min(p[1] for p in batches[n["name"]][0]), 0, places=4
                )
        spec = rig.entity([])
        self.assertEqual(spec["body"]["size"], [2.11, 3.4, 5.995])
        self.assertEqual(spec["ride"]["steeringPivot"], rig.pivot("steering"))
        s = object.__new__(Scene)
        s.barriers = []
        s.mesh = lambda *_: None
        truck.build(s)
        # No invisible truck-sized barrier after driving off.
        self.assertEqual(len(s.barriers), 1)
        self.assertLess(s.barriers[0][1][1], 1.5)

    def test_loading_dock(self):
        import truck_chassis
        import truck_ride as rig
        from huashan_bank import PAVING, bed

        truck = parcel.delivery
        # Measure the full-length floor panel in the exported coordinate frame.
        v = rig.Truck()
        truck.cargo(v)
        panel = [
            p
            for p in v.scene.groups["body"][0]
            if abs(abs(p[0]) - 1.049) < 1e-5 and abs(p[2] - rig.CENTRE) < 1e-5
        ]
        bottom, deck = min(p[1] for p in panel), max(p[1] for p in panel)
        self.assertAlmostEqual(bottom, 1.006)
        self.assertAlmostEqual(deck, 1.10)
        chassis = rig.Truck()
        truck_chassis.build(chassis)
        self.assertAlmostEqual(
            max(p[1] for p in chassis.scene.groups["body"][0]), bottom
        )
        self.assertAlmostEqual(truck.YAW, 0)
        for x in (-0.857, 0.857):
            for axle in (truck.REAR, truck.FRONT):
                road = bed(*rig.parked(x, axle)) + PAVING
                self.assertAlmostEqual(parcel.EXIT_TOP - (road + deck), 0.013)
        s = object.__new__(Scene)
        s.barriers, s.steps = [], []
        s.mesh = lambda *_: None
        parcel.platform(s)
        (x, y, z), (w, d, h), _ = s.barriers[0]
        self.assertLess(abs(x - truck.PARK[0]) + truck.WIDTH / 2, w / 2)
        self.assertAlmostEqual(y + d / 2, 284.028)
        self.assertLess(z + h / 2, parcel.EXIT_TOP)
        rear = -rig.PARKING[2] - max(p[2] for p in chassis.scene.groups["body"][0])
        self.assertAlmostEqual(rear - 284.058, 0.062)
        self.assertLess(rear - (y + d / 2), 0.10)

    def test_parcel_camera(self):
        # Installing the indoor view must preserve the engine tag and integrity.
        engine = '<script src="./engine.base.js" integrity="test"></script>'
        html = parcel.indoor_view("<body>" + engine + "</body>")
        self.assertIn(engine, html)
        self.assertEqual(html, parcel.indoor_view(html))
        self.assertEqual(html.count(parcel.INDOOR_VIEW), 1)
        self.assertNotIn("requestPointerLock", html)

    def test_jd_open_front_and_side_door(self):
        # Both the red terminal and its pickup aisle face the outside.
        # Check the shell as well as the fittings: the previous masonry
        # and locker wall were generated by different builders.
        s = object.__new__(Scene)
        s.barriers = []
        s.mesh = lambda *args: None
        parcel.shell(s)
        parcel.arcade(s)

        def clear(x0, x1, y0, y1, bottom=1.36, top=3.14):
            for (x, y, z), (w, d, h), angle in s.barriers:
                self.assertEqual(angle, 0)
                if z + h / 2 <= bottom or z - h / 2 >= top:
                    continue
                self.assertFalse(
                    x - w / 2 < x1
                    and x + w / 2 > x0
                    and y - d / 2 < y1
                    and y + d / 2 > y0,
                    (x0, x1, y0, y1, x, y),
                )

        clear(-993.04, -992.41, 279.25, 284.02)
        clear(-991.94, -991.30, 275.86, 284.02)
        clear(-991.62, -988.47, 277.28, 277.94)
        # Clear passages between AA, the four numbered rows and TT.
        for center in (275.265, 276.75, 278.13, 279.51, 280.89):
            clear(-988.15, -984, center - 0.31, center + 0.31)
        # The two sidelights still exist on either side of the passage.
        glass = [p for tri, _ in s.glazing for p in tri]
        self.assertTrue(all(x > -991.30 for x, y, z in glass))
        self.assertTrue(any(y < 276.97 for x, y, z in glass))
        self.assertTrue(any(y > 278.26 for x, y, z in glass))

    def test_parcel_bay_alignment(self):
        # Read the actual screen polygons and clear opening, not just their anchors.
        s = object.__new__(Scene)
        s.barriers = []
        screens = {}

        def capture(vertices, faces, color):
            if color in ("5388cd", "40619b"):
                screens[color] = {round(y, 5) for x, y, z in vertices}

        s.mesh = capture
        parcel.shell(s)
        parcel.arcade(s)
        panes = [p for tri, _ in s.glazing for p in tri]
        self.assertEqual({round(x, 3) for x, _, _ in panes}, {-989.806})
        back = max(y for x, y, z in panes if y < 277.6)
        front = min(y for x, y, z in panes if y > 277.6)
        self.assertAlmostEqual(front - back, 1.31)
        middle = round((front + back) / 2, 5)
        self.assertEqual(screens, {"5388cd": {middle}, "40619b": {middle}})
        # Neither storage nor the stock between the kiosks may be compressed.
        walls = [y for (x, y, _), (w, _, _), _ in s.barriers if w > 30 and y < 275]
        self.assertEqual(len(walls), 1)
        self.assertAlmostEqual(middle - walls[0], 4.401)
        rear = [
            y
            for (x, y, _), (w, d, _), _ in s.barriers
            if -999 < x < -990 and y < 275 and d == 0.62 and w > 1.8
        ]
        self.assertEqual(len(rear), 5)
        for y in rear:
            self.assertAlmostEqual(middle - y, 3.813)

    def test_parcel_shelves_and_checkout(self):
        s = object.__new__(Scene)
        s.barriers = []
        s.mesh = lambda *args: None
        parcel.shell(s)
        parcel.arcade(s)

        def covers(x, y, z):
            return any(
                abs(x - u) < w / 2 and abs(y - v) < d / 2 and abs(z - h) < k / 2
                for (u, v, h), (w, d, k), _ in s.barriers
            )

        # Above the cabinet height only the continuous backing can close this view.
        for i in range(24):
            self.assertTrue(covers(-999.59 + i * 0.1, 281.99, 3.56))
        # Enter the RR alcove between the returns; only its back is closed.
        for i in range(25):
            self.assertTrue(covers(-998.90 + i * 0.1, 279.55, 3.56))
            for h in (1.6, 2.51, 3.45):
                self.assertFalse(covers(-997.93 + i * 0.1, 281.10, h))
        self.assertTrue(covers(-990.20, 276.53, 1.70))
        self.assertTrue(covers(-990.22, 275.83, 2.42))
        for x in (-998.9, -998.1, -997.28):
            self.assertTrue(covers(x, 282.58, 2.35))
            self.assertFalse(covers(x, 283.36, 2.35))
        # Inside, from the door toward TT, first the scanner and then the shelf.
        for y in (278.79, 279.38, 280.75):
            self.assertTrue(covers(-989.40, y, 2.37))
            self.assertFalse(covers(-988.47, y, 2.37))
            self.assertFalse(covers(-990.18, y, 1.72))

    def test_parcel_door(self):
        # The tiled return is on the left going in and on the right coming
        # out. The two journeys cross the same narrow threshold at y=281.5.
        route = entries.walks(parcel=True)["parcel.arcade"]
        crossings = [
            a[0] + (281.5 - a[1]) * (b[0] - a[0]) / (b[1] - a[1])
            for a, b in pairwise(route)
            if min(a[0], b[0]) > -996 and (a[1] > 281.5) != (b[1] > 281.5)
        ]
        self.assertEqual(len(crossings), 2)
        self.assertTrue(all(-995.2 < x < -993.1 for x in crossings))
        s = object.__new__(Scene)
        s.barriers = []
        s.mesh = lambda *args: None
        parcel.arcade(s)
        # Chest-height clearance, including the turn round the service desk.
        for a, b in pairwise(route):
            for t in range(51):
                x, y = (u + (v - u) * t / 50 for u, v in zip(a, b))
                for (u, v, _), (w, d, _), angle in s.barriers:
                    clearance = math.hypot(
                        max(0, abs(x - u) - w / 2), max(0, abs(y - v) - d / 2)
                    )
                    self.assertGreater(clearance, 0.31, (x, y, u, v))

    def test_loading_lane_level(self):
        import huashan_bank as bank

        # The original standing point between the yellow marks. Check the
        # full bay and both wheel paths, including the tiled west joint.
        ground = bank.bed(-997.78, 287.15)
        self.assertAlmostEqual(ground, 0.15)
        for i in range(-2040, -1979):
            x = i / 2
            for j in range(568 if x >= -1010 else 576, 587):
                self.assertAlmostEqual(bank.bed(x, j / 2), ground, msg=(x, j / 2))
        for x, y, nx, ny, _ in bank.AXIS:
            if -1016 <= x <= -990.5:
                for d in (-2.74, 0, 2.74):
                    self.assertAlmostEqual(bank.bed(x + d * nx, y + d * ny), ground)

    def test_lane_and_bank(self):
        import huashan_bank as bank

        self.assertEqual(bank.STAIR_X, parcel.X)
        # The tricycle parking and the full stair mouth share one datum.
        self.assertAlmostEqual(parcel.BASE, 0.232)
        for x in (-995, -992, -990, -988, -987, parcel.X, -985.5):
            for y in (297.5, 298.5, 299.5, 300):
                self.assertAlmostEqual(bank.bed(x, y) + bank.PAVING, parcel.BASE)
        for x in (-985, -984, -982.5):
            flank = [bank.stair_side(x, 300 + i / 2) for i in range(21)]
            self.assertTrue(all(0 <= b - a <= 0.326 for a, b in pairwise(flank)))
        self.assertAlmostEqual(bank.bed(*bank.curve(1)), 4.67)
        lane = [bank.bed(x, y) for x, y, *_ in bank.AXIS[59:]]
        self.assertGreater(lane[-1] - lane[0], 3.15)
        self.assertTrue(all(0 <= b - a < 0.1 for a, b in pairwise(lane)))
        # From the speed bump to the full width of the bottom tread.
        for a, b in (
            ((-989.1, 290.42), (-989.1, 297.5)),
            ((-989.1, 297.5), (parcel.X, 300)),
        ):
            for t in range(21):
                x, y = hs.interpolate(a, b, t / 20)
                self.assertAlmostEqual(bank.bed(x, y) + bank.PAVING, parcel.BASE)
        self.assertAlmostEqual(bank.ISLAND, bank.BUMP_X - bank.BUMP_WIDTH / 2)
        # West of the speed bump the old raised island is open paving.
        for x in (-994, -992, -990, -988, parcel.X):
            heights = [bank.bed(x, 293.6 + i * 0.25) for i in range(16)]
            self.assertTrue(all(b >= a - 0.002 for a, b in pairwise(heights)))
        self.assertAlmostEqual(bank.landing(-962.1), 3.28)

    def test_parcel_paving_joins(self):
        import huashan_bank as bank

        s = object.__new__(Scene)
        s.paving, s.barriers = [], []
        s.ground = bank.bed
        s.mesh = lambda *args: None
        bank.paving(s)
        # Every half-metre apron cell needs both triangles. The former
        # distance cutoff missed the right edge of the first riser.
        for a, b, c, d in ((-988, -985.5, 297.5, 300), (-981, -974, 300, 307)):
            floor = [
                t for t in s.paving if all(a <= x <= b and c <= y <= d for x, y, _ in t)
            ]
            area = sum(
                ((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])) / 2
                for p, q, r in floor
            )
            self.assertAlmostEqual(area, (b - a) * (d - c))
        # Check both triangles per lawn cell, independently of the
        # curved asphalt strip that overlaps the north-west corner.
        from collections import Counter

        cells = Counter(
            (min(x for x, y, h in tri), min(y for x, y, h in tri))
            for tri in s.paving
            if all(
                -972 <= x <= -958
                and 288 <= y <= 295
                and x * 2 == round(x * 2)
                and y * 2 == round(y * 2)
                for x, y, h in tri
            )
        )
        self.assertEqual(
            cells,
            {(i / 2, j / 2): 2 for i in range(-1944, -1916) for j in range(576, 590)},
        )
        # The station-side planter and its kerbs must not return when
        # smoothing the transition from the concrete to the asphalt.
        self.assertFalse(
            any(-990 < x < -978 and 284 < y < 288 for (x, y, _), _, _ in s.barriers)
        )
        for i in range(-1980, -1955):
            x = i / 2
            heights = [bank.bed(x, 284 + k / 4) for k in range(15)]
            self.assertLess(max(abs(h - k) for h, k in pairwise(heights)), 0.1)

    def test_covered_walk_to_parking(self):
        import huashan_bank as bank

        s = object.__new__(Scene)
        s.barriers, s.steps, s.paving = [], [], []
        s.mesh = lambda *args: None
        s.ground = bank.bed
        parcel.recessed_arcade(s)
        parcel.parking_stairs(s)
        self.assertLess(parcel.PARK_INNER - parcel.FRONT, 0.4)
        self.assertAlmostEqual(s.steps[0][0][2], parcel.EXIT_TOP)
        levels = [t[0][2] for t in s.steps[::2]]
        self.assertAlmostEqual(levels[-1], 4.41)
        self.assertEqual(sum(h > k for k, h in pairwise(levels)), 18)
        for k, h in pairwise(levels):
            self.assertLessEqual(abs(h - k), 0.18)
        for x in (-977.7, -976, -974.12, -972.2, -970.22, -968.1, -966.6):
            for (u, v, z), (w, d, h), _ in s.barriers:
                if z - h / 2 < 3.20 and abs(x - u) < w / 2 + 0.31:
                    self.assertGreater(abs(283.61 - v), d / 2 + 0.31)
        self.assertGreaterEqual(
            sum(
                1
                for (x, y, z), (w, d, h), _ in s.barriers
                if y < 281 and w > 1 and h > 2
            ),
            6,
        )

    def test_parcel_walk(self):
        import huashan_bank as bank

        paths = entries.walks(parcel=True)
        covered, uphill = paths["parcel.arcade"], paths["parcel.stairs"]
        self.assertEqual(covered[-1], uphill[0])
        self.assertEqual(uphill[-1][1], paths["d10-11.front"][0][1])
        flights = list(parcel.stairs())
        self.assertEqual(len(flights), 27)
        self.assertEqual(sum(b - a > 1 for a, b, h in flights), 2)
        self.assertLess(uphill[-3][1], flights[0][0])
        self.assertGreater(uphill[-2][1], flights[-1][1])
        for (_, b, h), (c, _, k) in pairwise(flights):
            self.assertAlmostEqual(b, c)
            self.assertAlmostEqual(k - h, bank.STEP_RISE)
        self.assertAlmostEqual(flights[0][-1] - parcel.BASE, bank.STEP_RISE)
        self.assertAlmostEqual(flights[-1][-1], 5.132)
        self.assertAlmostEqual(flights[-1][1], bank.STAIR_END)

    def test_entrance_walks(self):
        paths = entries.walks(parcel=True)
        self.assertEqual(sum(key.split(".")[-1].isdigit() for key in paths), 26)
        head = {"roads": [["hs.link.hs.west", "", 1, "footway", []]]}
        raw = bytearray(3201*1985 + 400*248*2)
        def index(x, y):
            return (1152-round(y))*3201 + 1600+round(x)
        # Preserve the original vehicle lane and the exclusion at the porch.
        start, end = paths["d21.2"]
        raw[index(*start)], raw[index(*end)] = 10, 64
        result = entries.route_walks(head, raw, paths)
        self.assertEqual(result[index(*start)], 10)
        self.assertEqual(result[index(*end)], 64 | 128 | 15)
        self.assertEqual(result[index(end[0]+4, end[1])], 0)
        for name, line in paths.items():
            self.assertGreaterEqual(len(line), 2, name)
            for a, b in pairwise(line):
                self.assertGreater(math.dist(a, b), .1, name)
                for point in (a, b):
                    self.assertTrue(result[index(*point)] & 63, name)

    def test_footprints(self):
        subset = hs.footprints()
        source = ROOT / subset["source"]
        original = build.read(ROOT, subset["source"], limit=2**21) if source.is_file() else None
        for group, count in (("buildings", 28), ("sport", 16)):
            rows = subset[group]
            self.assertEqual(len(rows), count)
            self.assertEqual(len({r["id"] for r in rows}), count)
            if original:
                by_id = {r["id"]: r for r in original[group]}
                for row in rows:
                    self.assertEqual(row, {k: by_id[row["id"]][k] for k in row})

    @unittest.skipUnless(CSV.is_file(), "仅完整检出含十区清单")
    def test_district(self):
        with CSV.open(encoding="utf-8-sig", newline="") as fp:
            ways = {r["底图道路编号"]+".0" for r in csv.DictReader(fp) if r["归口 Agent"] == "huashan"}
        self.assertEqual(hs.check(PLAN), ways)

    def test_bad_reference(self):
        with self.assertRaises(ValueError):
            hs.check(dict(PLAN, bendsEN={"865860586.0": [[-1300, 300], [-1300, 300]]}))
        with self.assertRaises(ValueError):
            hs.check(dict(PLAN, detours={"unknown": [0, 1]}))
        with self.assertRaises(ValueError):
            hs.tie([[-1000, -320], [-980, -320]], [-997, -324])
        with self.assertRaises(ValueError):
            hs.tie([[-995, -320], [-995, -320]], [-995, -320])
        plan = dict(PLAN, bendsEN={}, detours={"613986259.0": [0, 2]})
        with self.assertRaisesRegex(ValueError, "613986259"):
            hs.rebuild([[key, "", 4, "service", [[-910, -240], [-906, -236]]]
                        for key in hs.check(plan)], plan)

    def test_shared_node(self):
        lane = [[-1000, -320], [-980, -320]]
        self.assertEqual(hs.tie(lane, [-995, -320.1]), [-995, -320])
        hs.tie(lane, [-995, -320])
        self.assertEqual(len(lane), 3)

    @unittest.skipUnless(BASE.is_dir(), "首次完整构建后核对原树位")
    def test_tree_moves(self):
        site = Release(BASE)
        atlas = site.world["atlas"]
        header, data = _read(site, atlas["contact"])
        bed = next(row for row in atlas["layers"] if row["path"] == "campus/roadbed.bin.gz")
        base = _read(site,bed)[0]["roadbed"]
        ground = hs.Ground(header,data,base)
        roads = navigation(site)[0]["roads"]
        assigned = hs.tree_moves()
        if "campus.hsroads" in site.world["packs"]:
            layer = next(row for row in atlas["layers"] if row["path"] == "campus/hsreal.bin.gz")
            placements = _read(site, layer)[0]["placements"]
            moves = [t for row in placements for t in row["trees"]]
            self.assertEqual(len(moves), len({t[0] for t in moves}))
            if native_east(site):
                # The road survey keeps trunk IDs and original coordinates.
                # Check the new endpoints against the final surface below.
                self.assertLessEqual({tuple(t[:4]) for t in assigned}, {tuple(t[:4]) for t in moves})
                self.assertLessEqual(set(entries.NATIVE_TREES), {t[0] for t in moves})
                assigned = moves
            else:
                self.assertLessEqual(set(map(tuple, assigned)), set(map(tuple, moves)))
            self.assertEqual(base["navigation"], atlas["navigation"]["sha256"])
        else:
            lines = hs.rebuild(roads, PLAN)
            hs.fit_sports(ground)
            hs.grade_paths(ground, lines)
        count = header["trees"]
        offset = 1601*993*2+math.ceil(1601*993/8)+1600*992//8
        raised = {idx:y for idx,_,y in base["roots"]}
        lamps = [(x,-y) for arr in PLAN["lampsEN"].values() for x,y,_ in arr]
        for idx,x,y,z,u,v,w in assigned:
            original = []
            for j in range(3):
                d = offset+idx+2*j*count
                value = (data[d]+256*data[d+count]+32768)%65536-32768
                original.append(value*(1 if j==1 else 10))
            original[1] = raised.get(idx,original[1])
            self.assertEqual(original,[x,y,z])
            q = (u/100,w/100)
            self.assertFalse(ground.lake(*q))
            self.assertLessEqual(abs(ground.height(*q)-v/100),.00501,idx)
            self.assertGreater(min(math.dist(q,p) for p in lamps),2.35)

    def test_clearance(self):
        import road_mesh
        def distance(p, a, b):
            t = sum((q-x)*(y-x) for q,x,y in zip(p,a,b))/math.dist(a,b)**2
            return math.dist(p,hs.interpolate(a,b,max(0,min(t,1))))

        # Check both directions of the closest-point tests around the lamp
        # footing at the southeast bend and two building corners.
        plots = {r["id"]:r["xy"] for r in hs.footprints()["buildings"]}
        pole = [[-1344.25,225.9],[-1342.7,225.9],[-1342.7,227.45],
                [-1344.25,227.45],[-1344.25,225.9]]
        for key, shape in [("865860585.0",pole), ("865860585.0",plots[693341427]),
                           ("693383718.0",plots[614119144])]:
            line = PLAN["bendsEN"][key]
            half = PLAN["pavement"][key]/2
            for path, border in [(line,shape),(shape,line)]:
                for p in path:
                    self.assertGreater(min(distance(p,a,b) for a,b in pairwise(border)), half+.12)
            normals = road_mesh.joins(line,2*half)
            for side in (-1,1):
                edge = [[x+side*half*u,y+side*half*v] for (x,y),(u,v) in zip(line,normals)]
                for p in shape:
                    self.assertGreater(min(distance(p,a,b) for a,b in pairwise(edge)),.10)

        poles = [p[:2] for fixtures in PLAN["lampsEN"].values() for p in fixtures]
        for i,p in enumerate(poles):
            for q in poles[i+1:]:
                self.assertGreater(math.dist(p,q),23.9)

    @unittest.skipUnless(BASE.is_dir(), "首次完整构建后复测网格")
    def test_runtime(self):
        site = Release(BASE)
        atlas = site.world["atlas"]
        bed = next(row for row in atlas["layers"] if row["path"] == "campus/roadbed.bin.gz")
        ground = hs.Ground(*_read(site, atlas["contact"]), _read(site, bed)[0]["roadbed"])
        meta, before = navigation(site)
        ways = hs.check(PLAN)
        native = "campus.hsroads" in site.world["packs"]
        rebuilt = meta["roads"] if native else hs.rebuild(meta["roads"], PLAN)
        lines = {key: line for key, _, _, _, line in rebuilt}
        if native:
            expected = ({"hs.activity.s"} | {"hs.link." + k for k in PLAN["approaches"]}
                        | {"hs.path." + k for k in PLAN["pathsEN"]})
            if native_east(site):
                # SiteFit stores the road control points before and after the
                # visible bends. Check all joins on the same curves as the game.
                fit = next(r for r in atlas["layers"] if r["path"] == "campus/sitefit.bin.gz")
                authored = lines.copy()
                for lane in _read(site,fit)[0]["fit"]["lanes"]:
                    self.assertEqual(lines[lane["id"]], lane["before"])
                    lines[lane["id"]] = lane["after"]
                for name, path in entries.walks().items():
                    key = "hs.walk." + name
                    expected.add(key)
                    self.assertEqual(authored[key], [[x,-y] for x,y in path])
                    guide = authored[key].copy()
                    if key == "hs.walk.d08-09.court":
                        self.assertEqual(guide[3], [-969.19, -261.35])
                        guide[3] = [-969.19, -261.65]
                    self.assertEqual(lines[key], guide)
                self.assertEqual(lines["hs.link.hs.west"], [[x,-y] for x,y in entries.WEST])
            self.assertEqual({k for k in lines if k.startswith("hs.")}, expected)
            self.assertLessEqual(set(ways), set(lines))
            # Validate shipped heights, costs, portals and connectivity,
            # without painting another road over the one under test.
            after = before
        else:
            hs.fit_bridge(lines[hs.BRIDGE], ground)
            hs.fit_sports(ground)
            hs.grade_paths(ground, rebuilt)
            after = hs.weights(before, rebuilt, ways, ground)
            self.assertEqual(len(rebuilt), len(meta["roads"])+1+len(PLAN["approaches"])+len(PLAN["pathsEN"]))
        self.assertEqual(len(lines), len(rebuilt))
        landmark = next((row for row in atlas["layers"] if row["path"] == "campus/hsreal.bin.gz"), None)
        if landmark and "hsreal-bridge-deck" in _read(site, landmark)[0]["supports"]:
            # The stone arch carries feet on the deck. Routing uses the bed
            # 35 mm lower, rounded to centimetres under 66 stone courses.
            from huashan_bridge import LENGTH, level
            u, v = 7.966/LENGTH, 29.991/LENGTH
            for distance in range(-13, 14):
                x, z = round(-1223.424 + u*distance), round(-353.7905 + v*distance)
                t = (x + 1223.424)*u + (z + 353.7905)*v
                self.assertFalse(ground.lake(x, z), (x, z))
                self.assertAlmostEqual(ground.height(x, z), level(t) - .035, delta=.015, msg=(x, z))
        else:
            self.assertAlmostEqual(ground.height(-1223, -354), -4.38, places=2)
        if native:
            pavement = {key: width for key, _, width, _, _ in rebuilt}
            for key, expected_width in PLAN["pavement"].items():
                self.assertEqual(pavement[key], expected_width, key)
        else:
            for old, new in zip(meta["roads"], rebuilt):
                self.assertEqual(old[:2]+old[3:4], new[:2]+new[3:4])
                self.assertEqual(new[2], PLAN["pavement"].get(old[0], old[2]))
                if old[0] not in ways:
                    self.assertEqual(old, new)
        for name, (parent, _) in PLAN["approaches"].items():
            self.assertIn(lines["hs.link."+name][0], lines[parent])
        for name, (parent, last, _, _) in PLAN["pathsEN"].items():
            self.assertIn(lines["hs.path."+name][0], lines[parent])
            if last:
                self.assertIn(lines["hs.path."+name][-1], lines[last])
        self.assertAlmostEqual(ground.height(-1404, -170), -6.38)
        self.assertAlmostEqual(ground.height(-1384, -290), -6.38)
        for x in (-1432,-1434):
            for y in range(130,140):
                self.assertLess(abs(ground.height(x,-y)-ground.height(x,-y-1)),.26)
        if not native:
            # Bridge, pool approach and the former stair walls on three road segments.
            permitted = {(z+1152)*3201+x+1600 for x, z, _ in hs.corridor(lines[hs.BRIDGE], 1.15)
                         if not ground.lake(x, z)}
            permitted.update((z+1152)*3201+x+1600 for x,z,_ in hs.corridor(lines["hs.path.pool"],1.15)
                             if -1369 <= x <= -1356 and -204 <= z <= -197 and not ground.lake(x,z))
            for key, spans in hs.CLEARED_ROAD.items():
                permitted.update((z+1152)*3201+x+1600 for x,z,_ in hs.corridor(lines[key],1.15)
                                 if any(a <= x <= b and c <= z <= d for a,b,c,d in spans))
            for i, (a, b) in enumerate(zip(before, after)):
                if i >= 3201*1985:
                    break
                if a == b:
                    continue
                if not a & 63:
                    self.assertIn(i, permitted)
                    self.assertTrue(b & 128)
                self.assertEqual(a & b & 192, a & 192)
        reference = bytearray(after)
        hs.portals(reference, ((x, z) for z in range(248) for x in range(400)))
        self.assertTrue(reference == after)
        # Travel direction does not change nearest-metre rounding. Sample every
        # centimetre, including both endpoints and the split activity path.
        for key, line in lines.items():
            if key not in ways and not key.startswith("hs."):
                continue
            for a, b in pairwise(line):
                steps = math.ceil(math.dist(a, b)*100)
                self.assertGreater(steps, 0)
                for j in range(steps+1):
                    x, z = hs.interpolate(a, b, j/steps)
                    cell = (math.floor(z+.5)+1152)*3201+math.floor(x+.5)+1600
                    if not after[cell] & 63:
                        self.fail(f"{key} 在 {x:.2f}, {z:.2f} 经过禁行格")


class Section(Scene):
    """Cross-sections in survey metres without the game cache or a renderer."""

    def __init__(self, probes, axis=2):
        self.axis = axis
        self.steps = []
        self.barriers = []
        self.hits = {point: [] for point in probes}
        self.ground = lambda x, y: 0.
        self.pads = {record["id"]: 0. for record in hs.footprints()["buildings"]}

    def mesh(self, vertices, faces, color):
        # Intersect a line parallel to the chosen axis with the same triangle
        # fan as Scene.mesh. Project first for barycentric coordinates.
        k = self.axis
        i, j = (k+1) % 3, (k+2) % 3
        for x, y in self.hits:
            if all(p[i] < x for p in vertices) or all(p[i] > x for p in vertices):
                continue
            if all(p[j] < y for p in vertices) or all(p[j] > y for p in vertices):
                continue
            for face in faces:
                a = vertices[face[0]]
                for s, t in pairwise(face[1:]):
                    b, c = vertices[s], vertices[t]
                    u, v = b[i]-a[i], b[j]-a[j]
                    w, z = c[i]-a[i], c[j]-a[j]
                    det = u*z-v*w
                    if abs(det) < 1e-9:
                        continue
                    r = ((x-a[i])*z-(y-a[j])*w)/det
                    q = (u*(y-a[j])-v*(x-a[i]))/det
                    if min(r, q, 1-r-q) >= 0:
                        self.hits[x,y].append(a[k]+r*(b[k]-a[k])+q*(c[k]-a[k]))


class Silhouettes(unittest.TestCase):
    buildings = {r["id"]:r for r in hs.footprints()["buildings"]}

    def test_college_hips_and_stairs(self):
        # A missing slope used to leave sky directly beneath the ridge.
        # Probe the visible tile shell, not just the roof collision surface.
        hall = hs.huashan_colleges
        for chem,a,b in ((True,20.47,11.09), (False,18.87,10.74)):
            with self.subTest(chem=chem):
                points = [(0.,0.), (0.,b*.45), (0.,-b*.83),
                          (-a+1.4,0.), (a-2.,1.), (a-3.15,b-3.14)]
                m = Section(points)
                f = hall.Frame(m,0,0,0)
                hall._roof(f,a,b,10.,6.)
                self.assertTrue(all(m.hits.values()))
                levels = [max(hits) for hits in m.hits.values()]
                self.assertTrue(16.2 < levels[0] < 17)
                self.assertTrue(levels[0] > levels[1] > levels[2] > 10.)
                self.assertTrue(all(10 < z < 13.5 for z in levels[3:]))
                self.assertTrue(all(hs.huashan_dorms._cross(*tri)>0 for tri in m.steps))

                m = Section([])
                m.colleges = []
                f = hall.Frame(m,0,0,0)
                count = 16 if chem else 18
                h = hall.GRADE+.165*count
                hall._stairs(f,9.25 if chem else 8.9,15.93 if chem else 15.44,
                             2.50 if chem else 2.20,4.80 if chem else 6.44,h,chem)
                treads = m.steps[::2]
                self.assertEqual(len(treads),count+1+int(chem))
                self.assertEqual(len(m.colleges),2 if chem else 4)
                self.assertEqual(len(set(round(t[0][2],3) for t in treads)),count)
                for t,u in pairwise(treads):
                    self.assertAlmostEqual(max(p[1] for p in t),min(p[1] for p in u))
                    self.assertTrue(0 <= u[0][2]-t[0][2] <= .166)
                self.assertAlmostEqual(treads[-1][0][2],h)

    def test_track_entrance(self):
        # On a 2.5 m plinth, both flights climb away from the bookshop.
        dorms = hs.huashan_dorms
        section = Section([])
        ring = self.buildings[dorms.BLOCKS[1]]["xy"][:-1]
        center = dorms.Edge(section, ring[23], ring[24])
        dorms._terraces(section, 1, ring, 2.5, 6, "#ca8476", {})
        flights = [[], []]
        for tri in section.steps:
            self.assertGreater(dorms._cross(*tri), 0)
            self.assertEqual(len({p[2] for p in tri}), 1)
            u = sum(center.local(p)[0] for p in tri)/3
            self.assertFalse(0 < u < center.length)
            flights[int(u > 0)].append((u,tri[0][2]))
        for direction, steps in zip((-1,1),flights):
            self.assertTrue(steps)
            self.assertAlmostEqual(steps[-1][1], 2.5)
            for (u,z),(v,h) in pairwise(steps):
                if h != z:
                    self.assertGreater((v-u)*direction, 0)
                    self.assertTrue(0 < h-z <= .165)
        self.assertNotIn("d04.3", PLAN["approaches"])
        x, z = PLAN["approaches"]["d01.1"][1][-1]
        along, depth = center.local((x,-z))
        self.assertAlmostEqual(along, center.length/2, delta=.1)
        self.assertTrue(1.7 < depth < 3.15)

    @unittest.skipUnless(BASE.is_dir(), "首次完整构建后核对入口页面")
    def test_retired_stair_contacts(self):
        import huashan_pages as pages
        site = Release(BASE)
        atlas = site.world["atlas"]
        arch = next(r for r in atlas["layers"] if r["path"] == "campus/architecture.bin.gz")
        header, data = _read(site, arch)
        targets = {f"campus.plot.{key}" for mod in hs.MODELS for key in mod.IDS}
        targets.add(f"campus.plot.{hs.huashan_dorms.ANNEX_ID}")
        removed = pages._removed_entries(targets)
        cuts, pads = pages._return_supports(site.world, header, data, targets)
        self.assertEqual(len(pads), 15)
        self.assertEqual(len({r["id"] for r in cuts}), len(cuts))
        drops, boxes = pages._entry_cuts(site, atlas, header, data, removed, True)
        self.assertEqual(len({r['id'] for r in drops}), len(drops))
        self.assertEqual(len(boxes), 31)
        index = {r['id']:r['drop'] for r in drops}
        self.assertEqual(index["surface.architecture-entry-3-693341427.-42.-8"], [[0,62]])
        self.assertNotIn("surface.architecture-entry-1-693341426.-40.-8", index)
        # Removing just the *visible* faces also retires the corresponding
        # runtime support, even when the collision drop list is correct.
        dorm = hs.huashan_dorms
        hosts = {f"campus.plot.{key}" for key in (*dorm.IDS, dorm.ANNEX_ID)}
        cut = pages._building_faces(atlas, header, data, targets, removed)
        self.assertTrue(set(range(8289,9476)) <= cut[81])
        self.assertNotIn(8081, cut[81])
        historic = pages._college_contacts(site, atlas, header, targets)
        self.assertEqual(len(historic), len({row["id"] for row in historic}))
        self.assertEqual(next(row["drop"] for row in historic
                              if row["id"] == "surface.wall-built.-38.-2"), [[0,76]])
        elevation = header["elevation"]
        parts = elevation["parts"]
        keep = {i for i, (host, role, *_) in enumerate(parts)
                if host in hosts and role.startswith(("entry-", "apron-"))
                and (host, role) not in removed}
        offset = sum(row[3] for row in header["pages"])*18
        runs = data[offset:offset+elevation["mesh"][0]*8]
        retained = pages._fragments(runs, atlas["pages"], keep, sum(parts[i][3] for i in keep))
        self.assertTrue(retained)
        for page, faces in retained.items():
            self.assertTrue(faces.isdisjoint(cut[page]), page)
        # Preserve the first twelve building shell faces and the light base.
        self.assertEqual(index["surface.wall-ground.-42.-8"], [[23,327]])
        for row in drops:
            last = 0
            for start, count in row["drop"]:
                self.assertGreaterEqual(start,last)
                self.assertGreater(count,0)
                last = start+count
                self.assertLessEqual(last,row["faces"])

    def test_gallery_and_terraces(self):
        for key, center, roof in [(614119148, (-955.45,263.32), (-988,248)),
                                  (614119150, (-1003.83,320.48), (-1014,307))]:
            section = Section([center, roof])
            hs.huashan_dorms._terraces(section, 8 if key == 614119148 else 10,
                                      self.buildings[key]["xy"][:-1], 0., 6, "#ca8476", {})
            self.assertFalse(section.hits[center])
            self.assertGreater(max(section.hits[roof]), 17)
        steps = [(-1339.41,215.66), (-1333.,216.48), (-1324.13,217.52)]
        section = Section(steps)
        hs.huashan_dorms._terraces(section, 4, self.buildings[693341427]["xy"][:-1],
                                  0., 6, "#ca8476", {})
        for a, b in pairwise(steps):
            self.assertGreater(max(section.hits[b])-max(section.hits[a]), 2.8)

    def test_lower_returns(self):
        dorm = hs.huashan_dorms

        def area(points):
            return abs(sum(x*v-u*y for (x,y),(u,v) in pairwise(points+points[:1])))*.5

        for n in (20, 21, 24):
            with self.subTest(block=n):
                ring = [tuple(p) for p in self.buildings[dorm.BLOCKS[n]]["xy"][:-1]]
                edges = [dorm.Edge(None,a,b) for a,b in pairwise(ring+ring[:1])]
                upper, _, low = dorm._return_plan(None,n,edges)
                self.assertEqual(len(upper), 4)
                self.assertGreater(area(low), 1.)
                self.assertAlmostEqual(area(upper)+area(low), area(ring), delta=.1)

    def test_north_dorm_sections(self):
        dorm = hs.huashan_dorms
        # Test each link through its width, away from the columns. The
        # round glazed first storey is visible only on the three-wing group.
        for n, joins, floors in ((14, (1,5), 7), (17, (2,), 5)):
            ring = self.buildings[dorm.BLOCKS[n]]["xy"]
            for k in joins:
                e = dorm.Edge(None,ring[k],ring[k+1])
                x,y,_ = e.p(e.length*.55,0)
                section = Section([(y,h) for h in (4.8,10.,11.)], axis=0)
                dorm._block(section,n,ring,dict(base=0.,floorsHint=floors),{})
                self.assertEqual(any(-5.6 < t-x < -4.3 for t in section.hits[y,4.8]), n == 14)
                self.assertTrue(any(-.5 < t-x < 0 for t in section.hits[y,10.]))
                self.assertFalse(any(-1 < t-x < 2.7 for t in section.hits[y,11.]))
        # The west and east ends of 19 both have terraces below the central roof.
        probes = [(-1334,372),(-1254,372),(-1300,373)]
        section = Section(probes)
        dorm._block(section,19,self.buildings[dorm.BLOCKS[19]]["xy"],
                    dict(base=0.,floorsHint=6),{})
        for p in probes[:2]:
            self.assertGreater(max(section.hits[probes[2]])-max(section.hits[p]),3.)

    @unittest.skipUnless(BASE.is_dir(), "首次构建后复查宿舍门口净空")
    def test_dorm_entrances(self):
        dorm = hs.huashan_dorms
        site = Release(BASE)
        atlas = site.world["atlas"]
        bed = next(r for r in atlas["layers"] if r["path"] == "campus/roadbed.bin.gz")
        ground = hs.Ground(*_read(site,atlas["contact"]), _read(site,bed)[0]["roadbed"])
        scene = Scene(site,ground)
        plots = {e["plot"]["key"]:e["plot"] for e in site.world["entities"] if "plot" in e}
        gates = dorm._gate_meshes(scene.arch)
        count = 0
        for n, ident in {**dorm.BLOCKS,25:dorm.ANNEX_ID}.items():
            if not gates[ident]:
                self.assertIn(n,(1,4))
                continue
            tops = {}
            for name, triangles in gates[ident].items():
                if 'entry-' not in name:
                    continue
                z = max(p[2] for t in triangles for p in t)
                points = {p for tri in triangles for p in tri if p[2] > z-.012}
                x,y,_ = (sum(col)/len(col) for col in zip(*points))
                if name == "architecture-entry-3-317145478" and native_east(site):
                    continue
                tops[x,y] = z
            section = Section(tops)
            section.ground = scene.ground
            plot = plots.get(str(ident),plots.get(ident))
            if ident == court.PLOT and native_east(site):
                # The old downhill stair was replaced by the open court.
                # Trace the six remaining landings against its actual sloped roof.
                for face in courtyard_faces(site):
                    section.mesh(face, [(0,1,2)], None)
                self.assertEqual(len(tops), 6)
                for point,z in tops.items():
                    self.assertTrue(any(0 < h-z < 4.2 for h in section.hits[point]),point)
            elif ident == dorm.ANNEX_ID:
                dorm._annex(section,plot,gates[ident])
            else:
                dorm._block(section,n,self.buildings[ident]["xy"],plot,gates[ident])
            if n == 20:
                # Only the raised opening facing the pool has a new flight.
                self.assertTrue(section.steps)
                for tri in section.steps:
                    self.assertTrue(all(-1395 < x < -1390 and 125.6 < y < 129.3
                                        for x,y,_ in tri))
            else:
                self.assertFalse(section.steps)
            for point, z in tops.items():
                self.assertFalse(any(.05 < h-z < 2.1 for h in section.hits[point]), (n,point))
                count += 1
        self.assertEqual(count,50 if native_east(site) else 51)

    @unittest.skipUnless(BASE.is_dir(), "首次构建后复查退台上方旧构件")
    def test_dorm_roof_trim(self):
        import huashan_pages as pages
        site = Release(BASE)
        host = f"campus.plot.{hs.huashan_dorms.BLOCKS[10]}"
        roofs = list(pages._dorm_roofs(site.world, {host}))
        self.assertEqual(len(roofs), 1)
        # R74 leaves a small diagonal metal rack beyond each of the two
        # receding roof edges. Nearby, unrelated geometry must survive.
        for page, first in ((764,86165), (765,2326)):
            row = site.world["atlas"]["pages"][page]
            chunks, data = pages._page(site,row)
            hidden = set(pages._surfaces(row, chunks, data, None, {}, [], roofs))
            self.assertTrue(set(range(first, first+16)) <= hidden)
            self.assertNotIn(first-1, hidden)
            self.assertNotIn(first+16, hidden)

    def test_bridge_and_podium(self):
        section = Section([(112.48, h) for h in (3,10,15,21)], axis=0)
        hs.huashan_south.engineering(section, self.buildings[693341416])
        for (_, h), hits in section.hits.items():
            self.assertEqual(any(-1319 < x < -1297 for x in hits), h in (3,21))
        court, roof = (-944.75,507.94), (-953.12,525.08)
        section = Section([court,roof])
        hs.huashan_north.courtyard(section, self.buildings[8503652])
        self.assertFalse(section.hits[court])
        self.assertTrue(3 < max(section.hits[roof]) < 5)

    def test_pool_house_and_stand(self):
        # An open roof drum has a low floor inside its rim. The wall flanks
        # project past the entrance, which is recessed behind the turn rail.
        sport = hs.huashan_sport
        house = self.buildings[921932536]
        roof = Section([(-1386.22,185.32), (-1381.26,179.35)])
        sport.changing_room(roof, house)
        for hits in roof.hits.values():
            self.assertTrue(3.7 < max(hits)-sport.LEVEL < 4)
        facade = Section([(y, sport.LEVEL+1.45) for y in (180.25,175.14)], axis=0)
        sport.changing_room(facade, house)
        entry, flank = facade.hits.values()
        self.assertGreater(min(entry)-min(flank), 1.)
        section = Section([(-1428.60,166.61), (-1427.1,166.61), (-1425.,166.61)])
        hs.huashan_sport.pool_stand(section)
        for a, b in pairwise(section.hits.values()):
            self.assertGreater(max(a), max(b))


def entrance_samples(root=BASE):
    """Export the centres of retained treads from the site under test."""
    site = Release(root)
    arch = next(r for r in site.world["atlas"]["layers"] if r["path"] == "campus/architecture.bin.gz")
    for parts in hs.huashan_dorms._gate_meshes(_read(site, arch)).values():
        for name, triangles in parts.items():
            if not name.startswith("architecture-entry-"):
                continue
            by_height = {}
            for triangle in triangles:
                by_height.setdefault(round(triangle[0][2], 2), set()).update(triangle)
            path = []
            for z, points in sorted(by_height.items()):
                # Two patches of the annex landing differ by one centimetre.
                if path and z-path[-1][1] < .02:
                    continue
                x, y, _ = (sum(col)/len(points) for col in zip(*points))
                path.append([round(x,4), z, round(-y,4)])
            yield name, path


if __name__ == "__main__":
    if sys.argv[1:2] == ["--entrances"] and len(sys.argv) in (2, 3):
        print(json.dumps(list(entrance_samples(Path(sys.argv[2]) if len(sys.argv) == 3 else BASE))))
    else:
        unittest.main()
