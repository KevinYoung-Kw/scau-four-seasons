# SPDX-License-Identifier: MIT
"""Keep the relief plate and endpoint tiles tied to one authoring capture."""

import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(
    0, str(Path(__file__).resolve().parents[1] / "scripts/inspection/sitefit")
)
from flight_inputs import SAMPLES, capture_inputs, check_bake, intermediate, raster_code
from install_flight import install


class FlightCache(unittest.TestCase):
    def test_changed_grading_reader_or_capture_is_not_reusable(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "scene").mkdir()
            for name in (*SAMPLES, "aerial.png", "height.png"):
                (root / name).write_bytes(b"data")
            actual = {"code": raster_code(), "inputs": capture_inputs(root)}
            self.assertIn("grade_models.py", actual["code"])
            stamp = {**actual, "intermediate": intermediate(root, detail=False)}
            check_bake(stamp, actual, root, detail=False)
            code = {**actual["code"], "grade_models.py": "prior"}
            with self.assertRaisesRegex(ValueError, "rasterizer"):
                check_bake(stamp, {**actual, "code": code}, root, detail=False)
            for name in SAMPLES:
                with self.subTest(name=name):
                    (root / name).write_bytes(b"edit")
                    revision = {**actual, "inputs": capture_inputs(root)}
                    with self.assertRaisesRegex(ValueError, "survey"):
                        check_bake(stamp, revision, root, detail=False)
                    (root / name).write_bytes(b"data")

    def test_install_rechecks_the_live_atlas_before_touching_tiles(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "scene").mkdir()
            for name in SAMPLES:
                (root / name).write_bytes(b"data")
            layers = [{"path": k, "sha256": k} for k in ("bridge", "relief")]
            sample = dict(source="current", navigation="roads", layers=layers)
            (root / "scene/capture.json").write_text(json.dumps(sample))
            card = dict(source="current", geometry="mesh", contact="floor", models={},
                        layers={k["path"]: k["sha256"] for k in layers}, box=[], projection={},
                        code=raster_code(), inputs=capture_inputs(root))
            (root / "overflight.json").write_text(json.dumps(card))
            (root / "regions.json").write_text(json.dumps({"source": card}))
            live = root / "content/campus/atlas.json"
            live.parent.mkdir(parents=True)
            atlas = dict(source="current", layers=layers, navigation={"sha256": "roads"},
                         geometry={"sha256": "mesh"}, contact={"sha256": "floor"})
            for issue, change in (
                ("source", {"source": "next"}),
                ("layer order", {"layers": layers[::-1]}),
                ("navigation", {"navigation": {"sha256": "new"}}),
            ):
                with self.subTest(issue=issue):
                    live.write_text(json.dumps({**atlas, **change}))
                    with self.assertRaisesRegex(ValueError, issue):
                        install(root, root, root)
                    self.assertFalse((root / "public").exists())

    def test_only_matching_local_intermediates_can_be_reused(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for detail, files in (
                (False, ["aerial.png", "height.png"]),
                (True, ["world.field", "raster.so"]),
            ):
                for name in files:
                    (root / name).write_bytes(b"base")
                actual = {"source": "sample"}
                stamp = {**actual, "intermediate": intermediate(root, detail=detail)}
                check_bake(stamp, actual, root, detail=detail)
                for name in files:
                    with self.subTest(name=name):
                        (root / name).write_bytes(b"edit")
                        with self.assertRaisesRegex(ValueError, "cached aerial output"):
                            check_bake(stamp, actual, root, detail=detail)
                        (root / name).write_bytes(b"base")
                with self.assertRaises(ValueError):
                    check_bake(actual, actual, root, detail=detail)
                self.assertNotIn("intermediate", actual)


if __name__ == "__main__":
    unittest.main()
