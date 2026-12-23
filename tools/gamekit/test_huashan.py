# SPDX-License-Identifier: MIT
"""Offline regression tests. A cached public runtime enables the full grid checks."""
import csv
import gzip
from itertools import pairwise
import json
import math
from struct import iter_unpack
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build
import huashan as hs
import huashan_court as court
import huashan_east as east
import huashan_entries as entries
import huashan_lake as lake
import huashan_landmarks as landmarks
import huashan_xiyuan as xiyuan
from huashan_scene import Scene
from runtime import ROOT, Release, cached, regular, sha
from road_preview import _filename, _read, read_navigation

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
        layer = {"path": "campus/hsreal.bin.gz", "sha256": east.HS}
        atlas = {"navigation": {"sha256": east.NAV}, "layers": [layer]}
        self.assertTrue(east.supports(atlas))
        self.assertFalse(east.supports({**atlas, "layers": []}))
        self.assertFalse(east.supports({**atlas, "navigation": {"sha256": "other"}}))
        self.assertFalse(east.supports({**atlas, "layers": [{**layer, "sha256": "other"}]}))

    def test_landmark_survey(self):
        from huashan_bridge import top, level, NORTH, SOUTH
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

    def test_entrance_walks(self):
        paths = entries.walks()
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
                self.assertLessEqual(set(entries.TREES), {t[0] for t in moves})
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
