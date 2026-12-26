# SPDX-License-Identifier: GPL-3.0-only
"""Authoring guardrails for neighbouring terrain and tree work."""

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np

from claims import reservations, review, tree_rows
from game_relief import FACES
from survey import write


class Claims(unittest.TestCase):
    def setUp(self):
        self.claim = {"owner": "example", "bounds": [2, 2, 4, 4], "pages": ["a" * 16], "treeRows": [2]}

    def test_owner_is_unique_and_rows_follow_a_transplant(self):
        for key, value in (("pages", []), ("treeRows", [])):
            with self.assertRaisesRegex(ValueError, "competing"):
                reservations([self.claim, {**self.claim, "owner": "neighbour", key: value}])
        with self.assertRaisesRegex(ValueError, "unknown"):
            tree_rows(np.zeros((2, 6)), [self.claim])
        forest = np.zeros((3, 6))
        forest[:, (0, 2)] = [[3, 3], [8, 8], [9, 9]]
        self.assertEqual(tree_rows(forest, [self.claim]), [0, 2])
        self.assertEqual(tree_rows(forest, []), [])

    def test_authoring_compares_intersecting_sources_and_bed(self):
        with tempfile.TemporaryDirectory() as tmp, patch("claims.reservations", return_value=[self.claim]):
            base, working = Path(tmp) / "a", Path(tmp) / "b"
            for d in (base, working):
                d.mkdir()
                write(d / "capture.json", {"frame": {"rows": 8, "cols": 8, "cell": 2, "x": 0, "z": 0}})
                write(d / "visible.json", [["a" * 16, 0, 0, 1, 0, 2]])
                face = np.zeros(2, dtype=FACES)
                # All three vertices are outside, one edge crosses the reservation.
                face["p"][0] = [[0, 0, 3], [6, 0, 3], [6, 0, 8]]
                face["p"][1] = [[9, 0, 9], [9, 0, 10], [10, 0, 9]]
                face["p"][1, 0, 1] = int(d == working)
                face.tofile(d / "visible.bin")
                forest = np.zeros((3, 6), "<f4")
                forest.tofile(d / "forest.f32")
                ground = np.zeros((8, 8), "<i2")
                ground.tofile(d / "survey.i16")
            self.assertTrue(review(base, working, FACES)[0]["clear"])
            face["p"][0, 0, 1] = 0.003
            face.tofile(working / "visible.bin")
            forest[2, 1] = 0.03
            forest.tofile(working / "forest.f32")
            ground[3, 3] = 1
            ground.tofile(working / "survey.i16")
            record = review(base, working, FACES)[0]
            self.assertFalse(record["clear"])
            for key in ("facesChanged", "nodesMoved", "rootsMoved"):
                self.assertEqual(record[key], 1)
