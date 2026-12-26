# SPDX-License-Identifier: GPL-3.0-only
"""Small independent failure cases for the court and verge samplers."""

import unittest

import numpy as np
import shapely as sh
from foot_slope import perimeter, settle
from review_courts import _higher, _plane


class Regrade(unittest.TestCase):
    def test_crossing_between_samples_is_still_an_overlap(self):
        roof = np.array([[0, 0.0, 0], [0, 0.0, 1], [1, 0.0, 0]])
        window = sh.Polygon(roof[:, ::2])
        substrate = roof.copy()
        substrate[:, 1] = [-.03, -.03, .01]
        shape, peak = _higher(window, substrate, _plane(roof))
        self.assertAlmostEqual(shape.area, .02)
        self.assertAlmostEqual(peak, .01)
        substrate[:, 1] = [-.03, -.03, -.005]
        self.assertIsNone(_higher(window, substrate, _plane(roof)))

    def test_edge_ownership_is_directed_and_three_dimensional(self):
        a = np.array([[0, 0, 0], [0, 0, 1], [1, 0, 0]], float)
        b = np.array([[1, 0, 0], [0, 0, 1], [1, 0, 1]], float)
        self.assertEqual(len(perimeter(np.array([a, b]))), 4)
        b[0, 1] = .001
        self.assertEqual(len(perimeter(np.array([a, b]))), 6)
        with self.assertRaisesRegex(ValueError, "duplicate"):
            perimeter(np.array([a, a]))

    def test_uncovered_or_penetrating_locked_rim_cannot_be_fitted(self):
        t = np.array([[[0, 0, 0], [0, 0, 1], [1, 0, 0]]], float)
        grade = lambda p: np.zeros(len(p))
        with self.assertRaisesRegex(ValueError, "missing road clearance"):
            settle(t, t, t + [3, 0, 0], grade)
        with self.assertRaisesRegex(ValueError, "no continuous fit"):
            settle(t, t, t, grade)
        fitted, result = settle(t, t, t + [0, .012, 0], grade)
        np.testing.assert_array_equal(t, fitted)
        self.assertEqual(result["clearanceM"], .012)
