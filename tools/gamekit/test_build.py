# SPDX-License-Identifier: MIT
"""Offline checks for the authoring boundary. Never contact GitHub or publish."""
import os
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build
import packs
import rides
import room_rules
from runtime import ROOT, regular, sha


class Preview(unittest.TestCase):
    def test_room_manifest_matches_node_build(self):
        example = {build.EXAMPLE: build.read(ROOT, build.EXAMPLE)}
        keys = room_rules.pack_keys(example)
        self.assertEqual(keys, [["plaza.rest", "1.0.0",
                                  "be1698e1c6550e543107d3e0b9142479134dd154f269e2285e55003b61bc8d3c"]])
        self.assertEqual(room_rules.checked(keys), keys)
        ten = {str(i): dict(id="a." + str(i), schema=1, entities=["广场", 1.0, -0.0, 1e-6, False])
               for i in range(10)}
        grouped = room_rules.pack_keys(ten)
        self.assertEqual(grouped, [["@set", "10",
                                     "d635dca11d74fb88a553cccf1c68cc4704c7abcffd4bc4b978566872c3fba3bc"]])
        self.assertEqual(room_rules.checked(grouped), grouped)
        for invalid in (keys * 2, [["name", "1.0", "0" * 64]], [{}], [["@set", "8", "c" * 64]]):
            with self.assertRaises(ValueError):
                room_rules.checked(invalid)

    def test_one_huashan_layer_per_site(self):
        legacy = {"packs": ["arena", "campus.world"]}
        native = {"packs": legacy["packs"] + ["campus.hsroads"]}
        self.assertTrue(build.road_overlay(legacy, False))
        self.assertFalse(build.road_overlay(legacy, True))
        self.assertFalse(build.road_overlay(native, False))
        self.assertFalse(build.road_overlay(native, True))

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.folder = self.root / "game/packs"
        self.folder.mkdir(parents=True)
        for name in ("base.json", "runtime.lock.json", "examples/plaza-rest.json",
                     "examples/wrist-left.json", "examples/air-duet.json", "examples/carry-home.json",
                     "examples/courier.json", "examples/observer.json", "examples/footprints.json"):
            dest = self.root / "game" / name
            dest.parent.mkdir(exist_ok=True)
            shutil.copyfile(ROOT / "game" / name, dest)

    def test_split_indexes(self):
        lock, base, empty = build.inputs(self.root)
        self.assertIs(packs.compose(base, empty), base)
        _, _, demo = build.inputs(self.root, True)
        result = packs.compose(base, demo)
        self.assertEqual(result["index"]["plaza.rest.bench"]["file"], build.EXAMPLE)
        self.assertNotEqual(result["version"], lock["world"])
        self.assertNotIn("plaza.rest", base["packs"])

    def test_opt_in_duet(self):
        _, base, dual = build.inputs(self.root, duet=True)
        self.assertEqual(set(dual), set(build.DUET))
        _, _, both = build.inputs(self.root, example=True, duet=True)
        self.assertEqual(set(both), {build.EXAMPLE, *build.DUET})
        model = packs.compose(base, both)
        self.assertIn("air.duet.pair", model["index"])
        self.assertIn("plaza.rest.bench", model["index"])
        self.assertNotIn("air.duet", base["packs"])
        _, _, all_examples = build.inputs(self.root, example=True, duet=True, errand=True)
        self.assertEqual(set(all_examples), {build.EXAMPLE, *build.DUET, build.ERRAND})
        game = packs.compose(base, all_examples)
        self.assertEqual(len(game["apps"]), 3)
        self.assertIn("errand.home", game["index"])

    def test_footprints_opt_in_with_other_examples(self):
        _, base, demo = build.inputs(self.root, footprints=True)
        self.assertEqual(set(demo), {build.FOOTPRINTS})
        _, _, all_seven = build.inputs(self.root, example=True, duet=True, errand=True, props=True, footprints=True)
        self.assertEqual(len(all_seven), 7)
        game = packs.compose(base, all_seven)
        self.assertEqual(game["index"]["treetop.relay"]["file"], build.FOOTPRINTS)
        self.assertIn("errand.home", game["index"])

    def test_props_are_optional_and_all_six_packs_link(self):
        _, base, props = build.inputs(self.root, props=True)
        self.assertEqual(tuple(props), build.PROPS)
        model = packs.compose(base, props)
        self.assertEqual(model["index"]["courier.lime"]["file"], build.PROPS[0])
        self.assertEqual(model["index"]["observer.toss"]["file"], build.PROPS[1])
        _, _, sources = build.inputs(self.root, example=True, duet=True, errand=True, props=True)
        self.assertEqual(set(sources), {build.EXAMPLE, *build.DUET, build.ERRAND, *build.PROPS})
        game = packs.compose(base, sources)
        self.assertEqual(len(game["apps"]), 4)
        self.assertEqual(len(game["entities"]), 3)
        self.assertEqual({a["id"] for a in game["actions"]},
                         {"plaza.rest.pause", "air.duet.first", "air.duet.pair", "errand.home", "observer.toss"})
        self.assertEqual(game["refs"]["courier.lime"], model["refs"]["courier.lime"])
        self.assertEqual(game["refs"]["sport.entryball"], ["errand.club.ball", "errand.home"])
        self.assertIn("observer.store", game["refs"]["fleet.blue"])
        self.assertIn("errand.home", game["refs"]["fleet.blue"])
        self.assertEqual(game, packs.compose(base, dict(reversed(list(sources.items())))))
        self.assertNotEqual(game["compatibility"], model["compatibility"])
        self.assertNotIn("courier.lime", base["gamekit"]["radii"])

    def test_props_cannot_bypass_source_limit_or_load_twice(self):
        shutil.copyfile(self.root / build.PROPS[0], self.folder / "local.json")
        _, base, solo = build.inputs(self.root)
        self.assertEqual(packs.compose(base, solo)["index"]["courier.parcel"]["file"], "game/packs/local.json")
        _, _, duplicate = build.inputs(self.root, props=True)
        with self.assertRaisesRegex(ValueError, "重复"):
            packs.compose(base, duplicate)
        for i in range(30):
            (self.folder / f"sample-{i}.json").write_text("{}", encoding="utf-8")
        _, _, many = build.inputs(self.root, props=True)
        with self.assertRaisesRegex(ValueError, "32"):
            packs.compose(base, many)

    def test_independent_author_and_source_pointer(self):
        example = (self.root / build.EXAMPLE).read_text(encoding="utf-8")
        (self.folder / "demo").mkdir()
        (self.folder / "demo/my.json").write_text(example.replace("plaza.rest", "demo.my"), encoding="utf-8")
        _, base, local = build.inputs(self.root)
        edit = packs.compose(base, local)
        self.assertEqual(edit["index"]["demo.my.bench"]["file"], "game/packs/demo/my.json")
        self.assertNotIn("plaza.rest", edit["packs"])

    def scaffold(self, *args, valid=True):
        # Follow the public command in an empty checkout, offline.
        kit = self.root / "tools/gamekit"
        if not kit.exists():
            kit.mkdir(parents=True)
            for script in ("new.py", "build.py", "runtime.py", "packs.py"):
                shutil.copyfile(ROOT / "tools/gamekit" / script, kit / script)
        run = subprocess.run([sys.executable, "-I", "-B", "-X", "utf8", kit / "new.py", *args],
                             cwd=self.root, capture_output=True, encoding="utf-8")
        self.assertEqual(run.returncode, 0 if valid else 1, run.stderr or run.stdout)
        return run.stdout if valid else run.stderr

    def test_new_activity_preview_install_and_remove(self):
        places = self.scaffold("--list", "Garden")
        self.assertIn("garden.zone.gate\t区域", places)
        self.assertIn("garden.seat.1\t座位", places)
        self.assertNotIn("garden.gate\t", places)  # No coordinates in the small index.
        args = ("--id", "my.walk", "--title", "散步 · 休息", "--place", "garden.zone.gate",
                "--place", "arena.foyer-seat-0")
        text = self.scaffold(*args, "--preview")
        self.assertFalse(list(self.folder.iterdir()))
        self.scaffold(*args)
        path = self.folder / "my.walk.json"
        self.assertEqual(path.read_text(encoding="utf-8"), text)
        lock, base, local = build.inputs(self.root)
        world = packs.compose(base, local)
        self.assertEqual(world["index"]["my.walk.phone.start"]["file"], "game/packs/my.walk.json")
        pack = json.loads(text)
        self.assertEqual(pack["requires"], ["arena", "campus.garden"])
        start = pack["apps"][0]["entries"][0]["cmd"]
        self.assertEqual(start, {"type": "action", "id": "my.walk.visit"})
        self.assertEqual([step["on"] for step in pack["actions"][0]["steps"]], [
            {"type": "zone.entered", "subject": "player", "target": "garden.zone.gate"},
            {"type": "seat.occupied", "where": {"host": "arena.foyer-seat-0"}}])
        self.assertEqual(pack["rules"][0]["on"], {"type": "activity.completed", "subject": start["id"]})
        path.unlink()
        self.assertEqual(packs.compose(base, build.inputs(self.root)[2])["version"], lock["world"])

    def test_new_never_shadows_an_existing_file_id_or_phone_entry(self):
        params = ("--title", "另一个活动", "--place", "garden.seat.1")
        source = (self.root / build.EXAMPLE).read_bytes()
        path = self.folder / "guest.json"  # Pack ID need not match its filename.
        path.write_bytes(source)
        for name in ("guest", "plaza.rest", "plaza.rest.guide.start", "arena.point.plaza",
                     "constructor", "../outside"):
            with self.subTest(name=name):
                self.scaffold("--id", name, *params, valid=False)
                self.assertEqual(path.read_bytes(), source)
        self.scaffold("--id", "x", "--title", "<script>", "--place", "garden.seat.1", valid=False)
        self.scaffold("--id", "x", "--title", "新活动", "--place", "garden.gate", valid=False)
        self.assertEqual(list(self.folder.iterdir()), [path])
        self.assertFalse((self.root / "game/outside.json").exists())

    def test_new_uses_author_anchor_and_refuses_replacement(self):
        anchor = {"id": "host.stop", "name": "入口", "p": [1, 0, 2], "anchor": {"target": [2, 1, 1]}}
        host = {"id": "host", "schema": 1, "title": "集合", "map": "campus", "entities": [anchor]}
        (self.folder / "another.json").write_text(json.dumps(host), encoding="utf-8")
        self.assertIn("host.stop", self.scaffold("--list", "入口"))
        args = ("--id", "guest", "--title", "抵达", "--place", "host.stop")
        self.scaffold(*args)
        path = self.folder / "guest.json"
        original = path.read_bytes()
        pack = json.loads(original)
        self.assertEqual(pack["requires"], ["host"])
        sensor, = pack["entities"]
        self.assertEqual(sensor["p"], [1, 1, 2])
        self.assertNotIn("body", sensor)
        step, = pack["actions"][0]["steps"]
        self.assertEqual(step["guide"], "host.stop")
        self.assertEqual(step["on"]["target"], sensor["id"])
        self.scaffold(*args, valid=False)
        self.assertEqual(path.read_bytes(), original)

    def test_reject_changed_index(self):
        path = self.root / "game/base.json"
        path.write_bytes(path.read_bytes() + b" ")
        with self.assertRaisesRegex(ValueError, "不匹配"):
            build.inputs(self.root)

    def test_reject_ambiguous_input(self):
        for text in ('{"a":1,"a":2}', '{"b":NaN}', '{"c":-1e500}', '[1]', '// note', 'x' * 262145):
            with self.subTest(text=text[:16]):
                (self.folder / "new.json").write_text(text, encoding="utf-8")
                with self.assertRaises(ValueError):
                    build.inputs(self.root)

    def test_reject_executable_file(self):
        (self.folder / "addon.js").touch()
        with self.assertRaises(ValueError):
            build.inputs(self.root)

    @unittest.skipIf(os.name == "nt", "symlink privileges vary on Windows")
    def test_reject_link(self):
        (self.folder / "example.json").symlink_to(self.root / build.EXAMPLE)
        with self.assertRaises(ValueError):
            build.inputs(self.root)

    def test_protect_paths(self):
        for name in ("../outside", "game//base.json", "game/../game/base.json", ".git/config", "/tmp/secret"):
            with self.assertRaises(ValueError):
                regular(self.root, name)
        with self.assertRaisesRegex(ValueError, "覆盖"):
            build.build(self.root, self.root / "in", {}, {}, {})

    def test_untrusted_extra_index(self):
        path = self.root / "game/base.json"
        data = json.loads(path.read_bytes())
        data["version"] = "0000"
        path.write_bytes(json.dumps(data).encode())
        lock_file = self.root / "game/runtime.lock.json"
        lock = json.loads(lock_file.read_bytes())
        lock["index"] = sha(path.read_bytes())
        lock_file.write_bytes(json.dumps(lock).encode())
        with self.assertRaisesRegex(ValueError, "索引版本"):
            build.inputs(self.root)


class VehicleTrack(unittest.TestCase):
    def test_collision_envelope_is_independent_of_vertex_order(self):
        from vehicle_catalog import envelope
        # A panel behind the leading 95 mm must not raise the contact point.
        points = [(0, 1.1, -.80), (0, .48, -.88), (0, .33, -.96)]
        def measure(vertices):
            return envelope(vertices, .5, 1, 1, 1.2, False, 1)
        front = measure(points)
        self.assertEqual(front, measure(points[::-1]))
        self.assertEqual(front[4], [.96, .33, .48])

    def test_native_formula_uses_detailed_asset_without_changing_campus(self):
        import gzip
        import struct
        from types import SimpleNamespace
        from vehicle_catalog import catalog

        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            names = ["Frame", "wheelFL", "wheelFR", "wheelRL", "wheelRR"]
            body = json.dumps({"nodes": [{"name": key} for key in names]}).encode()
            body += b" " * (-len(body) % 4)
            raw = struct.pack("<4sIII4s", b"glTF", 2, 28+len(body), len(body), b"JSON") + body
            raw += struct.pack("<I4s", 0, b"BIN\0")
            source = root / "near.glb.gz"
            source.write_bytes(gzip.compress(raw))
            paths = {"f76ArrowNear": source.name}
            site = SimpleNamespace(root=root, manifest={"maps": {"campus": {"paths": paths}}})
            view = {"asset": "f76Arrow", "detailAsset": "f76ArrowNear"}
            world = {"entities": [{"id": name, "view": view, "ride": {"maxSpeed": 40}}
                                  for name in ("fleet.arrow", "fleet.second")]}
            rows, ids, models = catalog(site, world, {"f76Arrow": "formula"})
            self.assertEqual(rows, [])
            self.assertEqual(ids, {"fleet.arrow": "formula", "fleet.second": "formula"})
            self.assertEqual(models, {"wsformula": source.name})
            self.assertEqual(list(root.iterdir()), [source])
            self.assertEqual(gzip.decompress(source.read_bytes()), raw)
            self.assertEqual(view["asset"], "f76Arrow")
            paths["other"] = "another.glb.gz"
            world["entities"][1]["view"] = {**view, "detailAsset": "other"}
            with self.assertRaisesRegex(ValueError, "绑定了不同的模型"):
                catalog(site, world, {"f76Arrow": "formula"})

    def test_procedural_bike_uses_exported_wheels_and_campus_pose(self):
        import gzip
        import struct
        from types import SimpleNamespace
        from vehicle_catalog import catalog

        ride = {"frontHub": [0, .21, -.6], "rearHub": [0, .21, .6],
                "seat": [0, .78, .2], "grip": [0, 1, -.4], "foot": [0, .3, -.15],
                "maxSpeed": 12}
        entity = {"id": "bike.1", "name": "青柠", "view": {"kind": "collectionBike"},
                  "ride": ride, "body": {"size": [.6, 1.2, 1.7], "mass": 90}}
        world = {"entities": [entity]}
        points = struct.pack("<9f", -.03, -.21, -.1, .03, .21, .1, .01, 0, .05)
        doc = {"asset": {"version": "2.0"}, "scenes": [{"nodes": [0, 1, 2]}],
               "nodes": [{"mesh": 0, "name": "Frame", "translation": [0, .4, 0]},
                         {"mesh": 0, "name": "FrontWheel", "translation": ride["frontHub"]},
                         {"mesh": 0, "name": "RearWheel", "translation": ride["rearHub"]}],
               "meshes": [{"primitives": [{"attributes": {"POSITION": 0}}]}],
               "accessors": [{"bufferView": 0, "type": "VEC3", "count": 3, "componentType": 5126}],
               "bufferViews": [{"buffer": 0, "byteLength": len(points)}],
               "buffers": [{"byteLength": len(points)}]}
        body = json.dumps(doc).encode()
        body += b" " * (-len(body) % 4)
        raw = struct.pack("<4sIII4s", b"glTF", 2, 28+len(body)+len(points), len(body), b"JSON") + body
        raw += struct.pack("<I4s", len(points), b"BIN\0") + points
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            source = root / "bike.glb.gz"
            source.write_bytes(gzip.compress(raw))
            site = SimpleNamespace(root=root, manifest={"maps": {"campus": {"paths": {}}}})
            generated = {"collectionBike": source.name}
            with self.assertRaisesRegex(ValueError, "缺少载具资源"):
                catalog(site, world, {})
            (row,), ids, models = catalog(site, world, {}, generated)
            self.assertEqual(ids, {"bike.1": "collectionBike"})
            self.assertEqual(models, generated)
            self.assertEqual((row["kind"], row["mass"]), ("single", 90))
            self.assertEqual(row["rider"], {k: ride[k] for k in ("seat", "grip", "foot")})
            ride["frontHub"][2] += .02
            with self.assertRaisesRegex(ValueError, "轮心与校园车架不符"):
                catalog(site, world, {}, generated)

    def test_preview_serves_modules_and_wasm(self):
        self.assertEqual(build.Server.extensions_map[".mjs"], "text/javascript")
        self.assertEqual(build.Server.extensions_map[".wasm"], "application/wasm")


class CampusRides(unittest.TestCase):
    def test_native_preview_preserves_all_vehicle_ids_once(self):
        ids = list(rides.NATIVE.values())
        self.assertEqual(set(rides.NATIVE), rides.KEYS)
        self.assertEqual(len(set(ids)), 11)
        world = {"packs": [], "entities": [{"id": k, "ride": {"summon": True}} for k in ids],
                 "index": {k: {"pack": "campus.fleet76"} for k in ids}}
        self.assertEqual(rides.native_slots(world), {})
        world["packs"].append("campus.fleet76")
        self.assertEqual(rides.native_slots(world), {k: i for i, k in enumerate(ids)})
        world["entities"].append(world["entities"][0])
        with self.assertRaisesRegex(ValueError, "不匹配"):
            rides.native_slots(world)
        del world["entities"][-2:]
        with self.assertRaisesRegex(ValueError, "缺少"):
            rides.native_slots(world)

    def setUp(self):
        self.plan = build.read(ROOT, rides.SOURCE)
        self.rows = {v["id"]: v for v in self.plan["vehicles"]}

    def test_fleet(self):
        rides.check(self.plan)
        self.assertEqual(len(self.rows), 11)
        self.assertEqual(len({rides.asset(k) for k in self.rows}), 11)
        self.assertEqual(sum("cabin" in v for v in self.rows.values()), 4)
        self.plan["vehicles"][0]["id"] = "formula"
        with self.assertRaisesRegex(ValueError, "车型 ID"):
            rides.check(self.plan)

    def test_mixed_radii(self):
        rig = {"front": [0, 0.206, -0.604], "rear": [0, 0.1905, 0.521],
               "size": [0.725, 1.256, 1.62], "pivot": [0, 0.591, -0.452]}
        spec = self.rows["b110s"]
        car = rides.entity(spec, rig, ["park"])
        self.assertEqual(car["ride"]["wheelRadius"], 0.1905)
        self.assertEqual(car["ride"]["wheelbase"], 1.125)
        self.assertAlmostEqual(car["p"][1] + car["view"]["offset"][1], spec["spot"][1])
        self.assertNotIn("cabin", car["ride"])
        self.assertTrue(car["ride"]["summon"])
        rig["front"], rig["rear"] = rig["rear"], rig["front"]
        with self.assertRaisesRegex(ValueError, "轮轴"):
            rides.entity(spec, rig, [])

    def test_cockpit(self):
        rig = {"front": [-0.805, 0.3525, -1.7], "rear": [-0.755, 0.355, 1.7],
               "size": [1.9, 1.0604, 5.599], "pivot": [0, 0.603, -0.494]}
        spec = self.rows["formula"]
        ride = rides.entity(spec, rig, [])["ride"]
        self.assertEqual(ride["wheelbase"], 3.4)
        self.assertEqual(len(ride["cabin"]["steps"]), 3)
        self.assertEqual(len(ride["cabin"]["entry"]), 6)
        self.assertEqual(len(spec["cabin"]["entry"]), 2)
        self.assertEqual(ride["cabin"]["entry"][0][0], -ride["cabin"]["entry"][1][0])
        spec["cabin"]["steps"] = []
        with self.assertRaisesRegex(ValueError, "上车踏步"):
            rides.check(self.plan)

    def test_invalid_spot(self):
        self.rows["nqi"]["spot"] = self.rows["uqi"]["spot"]
        with self.assertRaisesRegex(ValueError, "车位"):
            rides.check(self.plan)
        self.rows["nqi"]["spot"] = [0, float("nan"), 0]
        with self.assertRaisesRegex(ValueError, "无效坐标"):
            rides.check(self.plan)


if __name__ == "__main__":
    unittest.main()
