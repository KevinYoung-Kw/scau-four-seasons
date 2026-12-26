# SPDX-License-Identifier: GPL-3.0-only
"""Offline tree atlas source, identity and evidence contracts."""

import json
import tempfile
import unittest
from pathlib import Path

from tree_map import check_game, check_locations, checked_rows, render, routes, tiles


class TreeMap(unittest.TestCase):
    def test_address_direction_is_not_inferred_from_printed_coordinates(self):
        addresses = {"before": "ground.tree.10.10", "current": "ground.tree.10.25"}
        for first, second in (("before", "current"), ("current", "before")):
            row = {
                "id": addresses[first],
                "alias": addresses[second],
                "addresses": addresses,
                "p": [1, 0, 2.55],
            }
            self.assertEqual(checked_rows({"rows": [row]})[0]["addresses"], addresses)
            with self.assertRaisesRegex(ValueError, "transplant"):
                checked_rows({"rows": [{**row, "alias": "other"}]})
        with self.assertRaisesRegex(ValueError, "ambiguous"):
            checked_rows({"rows": [{"id": "a", "alias": "b"}, {"id": "b"}]})

    def test_nearby_face_is_never_reported_as_a_tree_centre_hit(self):
        row = {"id": "a", "host": "campus", "p": [1, 0, 2]}
        index = {"rows": [row], "world": "campus"}
        observations = {"world": "campus", "points": [{**row, "source": None, "deltaM": None}]}
        context = {"world": "campus", "points": [{"id": "a", "kind": "upper-level", "deltaM": -1.2}]}
        joined = checked_rows(index, observations, context)[0]
        self.assertIsNone(joined["gap"])
        self.assertEqual(joined["review"]["kind"], "upper-level")
        self.assertNotIn("mesh", row)
        with self.assertRaisesRegex(ValueError, "outdated"):
            checked_rows(index, observations, {**context, "world": "old"})
        with self.assertRaisesRegex(ValueError, "record"):
            checked_rows(index, {**observations, "points": [{**observations["points"][0], "host": "other"}]})

    def test_walk_overlay_requires_actual_trace_and_matching_world(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "paths.json"
            record = {
                "name": "slope",
                "error": "",
                "wet": 0,
                "air": 0,
                "trace": [[0, 1, 2], [0, 1, 2.2], [0, 1, 2.6]],
            }

            def save(item):
                path.write_text(json.dumps({"version": "now", "report": [item]}))

            save(record)
            self.assertEqual(routes([path], "now"), [[[0, 2], [0, 2.6]]])
            with self.assertRaisesRegex(ValueError, "different world"):
                routes([path], "other")
            save({**record, "wet": 1})
            with self.assertRaisesRegex(ValueError, "unresolved"):
                routes([path], "now")

    def test_duplicate_or_unrelated_review_is_refused(self):
        with self.assertRaisesRegex(ValueError, "duplicate"):
            checked_rows({"rows": [{"id": "a"}, {"id": "a"}]})
        with self.assertRaisesRegex(ValueError, "outdated"):
            checked_rows({"rows": [{"id": "a"}], "world": "today"}, {"world": "old"})

    def test_game_link_requires_same_offline_world(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "game.html"
            build = '<script type="application/json" id="wushan-build">'
            manifest = json.dumps({"maps": {"campus": {"version": "new"}}})
            html = build + manifest + "</script>"
            path.write_text(html)
            with self.assertRaisesRegex(ValueError, "standalone"):
                check_game(path, "new")
            path.write_text(html + '<script id="payload-0">data</script>')
            check_game(path, "new")
            with self.assertRaisesRegex(ValueError, "different campus"):
                check_game(path, "previous")

    def test_stands_belong_to_the_right_tree_and_world(self):
        tree = {"p": [-1126.9, -5.22, -389.9]}
        frame = {"location": "here_-11269_3937_180_0_840", "support": "shore", "distance": 3.8}
        check_locations([{**tree, "approach": frame}], [])
        fixed = [{"id": "site", "p": [-1126.9, 1, -385.9]}]
        named = {"anchor": "site", "distance": 4}
        check_locations([{**tree, "approach": named}], fixed)
        for change in [
            {}, {**frame, "support": ""}, {**frame, "distance": -3.8}, {**frame, "distance": 4.1},
            {**frame, "location": "here_-11269_3937_400_0_840"},
            {**named, "distance": 5}, {**named, "anchor": "closed"}, {**named, **frame},
        ]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                check_locations([{**tree, "approach": change}], fixed)

    def test_unsupported_sector_and_display_name(self):
        with self.assertRaisesRegex(ValueError, "invalid tile"):
            tiles(Path("map.html"), Path("."), [{"file": "sector-out-of-bounds.bin.gz"}], "a")
        result = render({"name": "楼 <北门> & 亭"})
        self.assertNotIn("<北门>", result)
        self.assertIn(r"\u003c北门>", result)
        for key in ("/*DATA*/", "/*LOGIC*/", "/*STYLE*/"):
            self.assertNotIn(key, result)
