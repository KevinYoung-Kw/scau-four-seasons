# SPDX-License-Identifier: GPL-3.0-only
import unittest

import numpy as np

from game_relief import field
from review_samples import jitter
from root_contacts import Roots
from root_neighborhood import classify, neighborhood


class ProbeCoverage(unittest.TestCase):
    def test_sampling_repeats_without_modifying_terrain_or_covering_unchanged_cells(self):
        frame = {"cell": 2, "x": -4, "z": -2}
        delta = np.array([[0, 0, 0, 0], [0, 0, 8, 0], [0, 0, 0, 0]])
        before = delta.copy()
        p = jitter(delta, frame, 7424, 32)
        np.testing.assert_array_equal(p, jitter(delta, frame, 7424, 32))
        self.assertFalse(np.array_equal(p, jitter(delta, frame, 243, 32)))
        self.assertTrue(np.all(field(delta, *p.T, frame) > 1e-5))
        self.assertTrue(np.all(abs(p) < 2))
        np.testing.assert_array_equal(delta, before)
        with self.assertRaises(ValueError):
            jitter(delta, frame, 1, 0)
        with self.assertRaises(ValueError):
            jitter(np.zeros_like(delta), frame, 1, 12)


class RootEvidence(unittest.TestCase):
    def test_neighbor_only_and_level_only_remain_diagnostics(self):
        row = {"id": "tree", "p": [0.0, 0.0, 0.0], "basis": "forest", "host": "campus"}
        group = {"rows": list(neighborhood(row)), "world": "site"}
        primary = Roots(group)
        extended = Roots(group, above=4.0, below=4.0)
        for obj in (primary, extended):
            obj.inspect(
                np.array([[[-2.0, -2.0, -1.0], [0.0, -2.0, 2.0], [2.0, -2.0, -1.0]]]), lambda i: ["low", i]
            )
        self.assertEqual(primary.report(group)["summary"]["unresolved"], 9)
        self.assertEqual(classify(extended.report(group)["points"])["kind"], "lower-level")
        extended.inspect(
            np.array([[[0.25, 0.0, -0.08], [0.25, 0.0, 0.08], [0.45, 0.0, 0.0]]]), lambda i: ["east", i]
        )
        context = classify(extended.report(group)["points"])
        self.assertEqual(context["kind"], "nearby")
        self.assertEqual(context["ringHits"], 1)
        self.assertEqual(context["nearby"]["source"], ["east", 0])
        self.assertEqual(context["source"], ["low", 0])
        self.assertEqual(primary.report(group)["summary"]["unresolved"], 9)

    def test_existing_nearby_center_is_not_reviewed_as_missing(self):
        with self.assertRaises(ValueError):
            classify([{"deltaM": 0.05}])
        self.assertEqual(classify([{"deltaM": -1.5}])["kind"], "upper-level")
        self.assertEqual(classify([{"deltaM": None}])["kind"], "no-level")
