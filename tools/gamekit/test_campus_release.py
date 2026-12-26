# SPDX-License-Identifier: MIT
"""A successful file hash check does not imply that the selected map is current."""
from pathlib import Path
from types import SimpleNamespace
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from campus_release import compare


class CampusSelection(unittest.TestCase):
    def setUp(self):
        self.sites = [dict(status="installed", owner="bridge", anchors=["gantry"],
                           name="桥东", asset="ramp", glbSHA256="mesh")]
        self.flights = [dict(box=[0, 0, 16, 16], file="sector.gz", sha256="tile")]
        self.overview = dict(sha256="aerial")
        keys = ("navigation", "contact", "finishes", "cover")
        self.atlas = {k: dict(path=k, sha256=k) for k in keys}
        self.atlas["layers"] = [dict(path=k, sha256=k) for k in ("span", "road")]
        self.surface = dict({k: k for k in keys}, layers=["span", "road"])
        self.campus = dict(surface=self.surface, overflight="aerial", paths={"ramp": "mesh"},
                           sectors=[dict(box=[0, 0, 16, 16], path="tile")])
        self.game = SimpleNamespace(
            world=dict(models=dict(ramp=dict(sha256="mesh")), atlas=self.atlas,
                       entities=[dict(id="bridge", view=dict(asset="ramp")), dict(id="gantry")]),
            manifest=dict(maps=dict(campus=self.campus)),
            hashes={k: k for k in (*keys, "mesh", "old-mesh", "span", "road", "aerial", "tile")})

    def check(self):
        return compare(self.game, self.sites, self.atlas, self.flights, self.overview)

    def test_active_only(self):
        self.sites.append(dict(status="pending"))
        self.assertEqual(self.check(), (1, 2, 1))

    def test_a_retained_model_cannot_stand_in_for_the_selected_model(self):
        self.campus["paths"]["ramp"] = "old-mesh"
        with self.assertRaisesRegex(ValueError, "桥东.*加载路径"):
            self.check()

    def test_omitted_stop_and_owner(self):
        self.game.world["entities"] = []
        with self.assertRaisesRegex(ValueError, "出发点 gantry") as failure:
            self.check()
        self.assertIn("实体 bridge", str(failure.exception))

    def test_ground_layers_are_ordered(self):
        self.surface["layers"].reverse()
        with self.assertRaisesRegex(ValueError, "road"):
            self.check()

    def test_replaced_aerial_tile(self):
        self.campus["sectors"][0]["box"][2] = 18
        with self.assertRaisesRegex(ValueError, "分区范围"):
            self.check()


if __name__ == "__main__":
    unittest.main()
