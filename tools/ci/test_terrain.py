# SPDX-License-Identifier: MIT
"""Exercise the input/runtime boundary, skipped evidence and real route semantics."""
from pathlib import Path
import runpy
import unittest

folder = Path(__file__).parent
qa = runpy.run_path(str(folder / "terrain.py"))
scope = runpy.run_path(str(folder / "review.py"))["plan"]
render = runpy.run_path(str(folder / "report.py"))["render"]


class Terrain(unittest.TestCase):
    def test_upstream_only_and_assembled_are_different(self):
        src = "src/districts/huashan/dorm_12_13/six.py"
        asset = "engine/public/models/hsyard.glb.gz"
        for path in ("src/campus/terrain74/inputs/geo/base.json", src, "models/xiyuan/source.py",
                     "src/campus/terrain74/street-seeds.npz", "tools/site_patch/restore.py"):
            data = scope([("M", path)])
            self.assertTrue(data["source_change"] and data["ground_inputs"] and data["rules"], path)
            self.assertFalse(data["asset_change"] or data["terrain"], path)
        both = scope([("D", asset), ("M", src)])
        self.assertTrue(all(both[k] for k in ("asset_change", "source_change", "ground_inputs", "terrain", "web")))
        for changed in (asset, "engine/src/content/siteFit.ts", "engine/public/campus/surface.bin.gz",
                        "engine/content/authoring/huashan/index.json", "engine/content/venues/grounds.json",
                        "engine/src/view/grounds/verge.ts", "engine/src/view/roadOverlay.ts",
                        "engine/tests/map-roadbed.test.ts", "engine/scripts/qa/terrain.ts",
                        "engine/scripts/qa/routes.ts", "engine/src/systems/route.ts", "engine/src/systems/roadPlanner.ts",
                        "engine/tests/pathing.test.ts", "engine/tests/fleet.test.ts",
                        "engine/tests/zijing.test.ts", "engine/tests/taishan-express.test.ts",
                        "engine/scripts/inspection/districts/walk.ts", "engine/scripts/inspection/sitefit/gallery.py",
                        "engine/src/content/landscape-kit.json", "engine/src/adapters/artSources.ts",
                        "engine/scripts/art/inventory.mjs", "engine/src/view/botany/understory.ts",
                        "engine/tests/map-gallery.test.ts", "engine/tests/transit.test.ts"):
            plan = scope([("D", changed)])
            self.assertTrue(plan["terrain"] and plan["web"], changed)
        self.assertTrue(scope([], full=True)["terrain"])
        self.assertTrue(scope([], full=True)["ground_inputs"])

    def test_shelf_scope_and_installed_art(self):
        for name in ("shelf.html", "shelf-check.mjs", "shelf-render.mjs", "shelf.mjs", "upstream.mjs", "upstream.test.mjs"):
            data = scope([("M", "engine/scripts/inspection/library/" + name)])
            self.assertTrue(data["art"] and data["web"], name)
            self.assertFalse(data["ground_inputs"] or data["terrain"], name)
        for path in ("engine/public/models/linfeng.glb.gz", "engine/content/authoring/roads/qnsouth.json",
                     "engine/src/content/landscape-kit.json", "engine/scripts/art/inventory.mjs",
                     "engine/src/view/flightPlate.ts", "engine/src/adapters/artSources.ts"):
            data = scope([("D", path)])
            self.assertTrue(data["art"] and data["web"] and data["terrain"], path)
        for path in ("src/districts/huashan/dorm_12_13/six.py", "src/districts/yanshan/tianhe_archives/front.jpg"):
            data = scope([("M", path)])
            self.assertTrue(data["art"] and data["web"])
            self.assertFalse(data["asset_change"] or data["terrain"])
        for path in ("engine/scripts/inspection/library/README.md",
                     "engine/docs/campus-art.md", "engine/src/ui/avatar.ts", "engine/src/kernel/physics.ts"):
            self.assertFalse(scope([("M", path)])["art"], path)
        self.assertTrue(scope([], full=True)["art"])

    def test_reuse_and_flight_tools_trigger_their_own_checks(self):
        for name in ("components.json", "components.ts", "part-viewer.mjs", "part-shelf.html",
                     "impact.mjs", "impact.test.mjs", "assembly-impact.mjs", "build_parts.py",
                     "part_cache.py", "tree-check.mjs", "tree_parts.py", "grove_blend.py"):
            d = scope([("M", "engine/scripts/inspection/library/" + name)])
            self.assertTrue(d["art"] and d["web"], name)
            self.assertFalse(d["terrain"], name)
        for path in ("tools/gamekit/export_huashan.py", "game/roads/landmarks/middle.ply.gz"):
            d = scope([("M", path)])
            self.assertTrue(d["source_change"] and d["art"] and d["ground_inputs"])
            self.assertFalse(d["asset_change"] or d["terrain"])
        for name in ("botany", "map-shore", "map-threshold", "footpath-assembly", "garage-overhead",
                     "tree-finishes", "survey-road-support", "shore-assembly", "west-street", "relief-restore", "tree-stands"):
            self.assertIn(name, qa["TESTS"])
            self.assertTrue(scope([("M", f"engine/tests/{name}.test.ts")])["terrain"])
        self.assertTrue(scope([("M", "engine/scripts/qa/path-driver.ts")])["terrain"])

    def test_terrain_bakes_and_tree_addresses_trigger_the_installed_checks(self):
        for path in ("engine/src/content/reliefAccess.ts", "engine/src/adapters/treeIdentity.ts",
                     "engine/src/kernel/streetUpgrade.ts", "engine/scripts/inspection/library/tree-roots.ts",
                     "engine/scripts/inspection/sitefit/grade_models.py", "engine/tests/test_flight_cache.py",
                     "engine/scripts/inspection/library/tree-stands.ts",
                     "tools/terrain_survey/west_course.json", "tools/terrain_survey/grade_surface.py",
                     "tools/terrain_survey/test_street.py", "tools/terrain_survey/street_access.py"):
            change = scope([("M", path)])
            self.assertTrue(change["terrain"] and change["web"], path)
            self.assertFalse(change["asset_change"], path)
        for path in ("tools/terrain_survey/RELIEF.md", "tools/terrain_survey/tree_map/map.js",
                     "tools/terrain_survey/tree_map.py"):
            self.assertFalse(scope([("M", path)])["terrain"], path)

    def test_docs_game_and_skills(self):
        for path in ("engine/src/ui/avatar.ts", "engine/content/campus/README.md",
                     "src/campus/terrain74/README.md", "game/packs/example.json"):
            data = scope([("M", path)])
            self.assertFalse(data["terrain"] or data["ground_inputs"], path)
        for path in ("engine/.agents/skills/wushan-character/SKILL.md", ".agents/skills/wushan-site-edit/SKILL.md"):
            data = scope([("M", path)])
            self.assertTrue(data["rules"])
            self.assertFalse(data["terrain"] or data["web"])

    def test_arrival_requires_the_correct_build_and_completed_transfer(self):
        check = qa["arrivals"]
        landings = [dict(id="hall", version="a"), dict(id="court", version="a")]
        hall = dict(landings[0], ok=True, gap=0, route=dict(reachable=True))
        court = dict(landings[1], ok=True, gap=0, route=dict(reachable=True, transfer=dict(destination="court")),
                     transfer=dict(ok=True, arrived=True, gap=.01, landing=.01))
        self.assertEqual(check([court, hall], landings), 2)
        for case in ([hall], [hall, hall], [court, dict(hall, version="b")],
                     [court, dict(hall, route=dict(reachable=True, approach=True))],
                     [hall, dict(court, transfer=None)],
                     [hall, dict(court, transfer=dict(court["transfer"], landing=70))],
                     [hall, dict(court, transfer=dict(court["transfer"], arrived=False))]):
            with self.assertRaises(ValueError):
                check(case, landings)

    def test_valid_archive_and_bad_transforms(self):
        road = dict(id=815, part=0, width_m=4, bbox=[0, 0, 3, 4], xy=[[0, 0], [3, 4]], length_m=5)
        lines = {"815/ext@0,0": road["xy"]}
        check = qa["network"]
        self.assertEqual(check([road], lines), (1, 1))
        for change in (dict(width_m=-1), dict(bbox=[1, 0, 3, 4]), dict(xy=[[0, 0], [0, 0]]),
                       dict(xy=[[0, 0], [float("nan"), 3]]), dict(length_m=10)):
            with self.assertRaises(ValueError):
                check([{**road, **change}], lines)
        with self.assertRaises(ValueError):
            check([road, road], lines)
        with self.assertRaises(ValueError):
            check([road], {"815": [[0, 0]]})

    def test_empty_or_partial_tap_does_not_pass(self):
        good = "# tests 9\n# pass 9\n# fail 0\n# skipped 0\n# cancelled 0\n# todo 0\n"
        self.assertEqual(qa["unit_count"](good), 9)
        for log in ("", good.replace("9", "0"), good.replace("skipped 0", "skipped 1"),
                    good.replace("pass 9", "pass 8"), good.replace("cancelled", "other")):
            with self.assertRaises(ValueError):
                qa["unit_count"](log)

    def test_physically_incomplete_results_do_not_pass(self):
        landing = dict(id="test", okay=True, grounded=True, support={"id": "tread"}, diff=.11)
        for records in ([], [landing, landing], [dict(landing, support=None)], [dict(landing, grounded=False)]):
            with self.assertRaisesRegex(ValueError, "落点|落脚"):
                qa["evidence"](records, [], [])
        with self.assertRaisesRegex(ValueError, "过桥"):
            qa["evidence"]([landing], [], [])

    def test_drive_requires_every_direction_and_vehicle_on_the_recorded_version(self):
        check = qa["drive_evidence"]
        version = "f" * 64
        road = dict(name="hill", way="97854.1", start=39, end=2)
        entry = dict(name="hill", way=road["way"], id="fleet.blue", stage="arrived",
                     end=2.05, goal=.51, travel=36.8, version=version)
        car = dict(entry, id="fleet.arrow")
        self.assertEqual(check([road], [entry, car], version), 2)
        for plan in ([], [road, road], [dict(road, vehicles=[])], [dict(road, start=2)],
                     [dict(road, vehicles=["fleet.blue", "fleet.blue"])]):
            with self.assertRaises(ValueError):
                check(plan, [entry, car], version)
        for rows in ([], [entry], [entry, entry], [entry, car, car]):
            with self.assertRaises(ValueError):
                check([road], rows, version)
        for patch in (dict(first={"target": "wall"}), dict(way="97854.2"), dict(error="jam"),
                      dict(version="c" * 64), dict(stage="parked"), dict(end=5), dict(goal=8),
                      dict(travel=1), dict(travel=float("inf")), dict(goal=float("nan"))):
            with self.assertRaises(ValueError):
                check([road], [entry, dict(car, **patch)], version)

    def test_departure_cannot_borrow_another_door_or_a_stale_walk(self):
        check = qa["departures"]
        anchors = {"a": "v1"}
        plan = {"exit": {"path": "walk.f", "from": "a"}}
        walk = dict(plan["exit"], version="v1", step=120, metres=4, passed=True, swimming=0, longest=2)
        self.assertEqual(check(plan, {"exit": walk}, anchors), {"a"})
        for patch in ({"from": "b"}, dict(path="walk.g"), dict(version="v2"), dict(metres=.2),
                      dict(longest=42), dict(passed=False), dict(step=0), dict(swimming=9)):
            with self.assertRaises(ValueError):
                check(plan, {"exit": dict(walk, **patch)}, anchors)
        with self.assertRaises(ValueError):
            check(plan, {}, anchors)

    def test_report_detects_missing_or_skipped_steps(self):
        job = lambda **data: dict(result="success", outputs=data)
        flags = dict(art="true", terrain="true", ground_inputs="true", web="true", rules="true", districts="false")
        jobs = dict(check=job(**flags), web=job(terrain="success", art="success"), rules=job(ground_inputs="success"),
                    districts=dict(result="skipped"))
        for name, field in (("web", "terrain"), ("web", "art"), ("rules", "ground_inputs")):
            for value in ("skipped", "", "cancelled", "failure"):
                _, bad = render({**jobs, name: job(**{**jobs[name]["outputs"], field: value})}, event="push", draft=False, preview=False)
                self.assertTrue(bad, field)
        text, bad = render(jobs, event="push", draft=False, preview=False)
        self.assertFalse(bad)
        self.assertIn("地形输入通过", text)
        self.assertIn("装配地形通过", text)
        self.assertIn("美术库通过", text)


if __name__ == "__main__":
    unittest.main()
