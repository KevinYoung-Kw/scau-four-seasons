# SPDX-License-Identifier: GPL-3.0-only
import unittest

import numpy as np

from game_relief import field
from grade_breaks import crossing_errors, include_breaks, internal_errors
from refine_soil import diagonals, refine, winding


class Breakpoints(unittest.TestCase):
    def test_a_diagonal_fold_crosses_an_edge_with_both_ends_on_grade(self):
        tri = np.array([[[0.5, 0.5, 0.5], [0.5, 0, 2.5], [1.5, 0, 1.5]]])

        def expected(p):
            return np.maximum(0, (2 - p[..., 0] - p[..., 2]) * 0.5)

        np.testing.assert_allclose(tri[:, :, 1], expected(tri))
        np.testing.assert_allclose(crossing_errors(tri, expected), [0.25])

    def test_interior_lattice_peak_and_source_maximum(self):
        hill = np.array([[-2.0, 0, -2], [-2, 0, 4], [4, 0, -2]])
        tri = np.array([hill, hill + [6, 0, 0]])

        def expected(p):
            x, z = p[..., 0], p[..., 2]
            return np.maximum(0, 1 - np.maximum.reduce([abs(x), abs(z), abs(x + z)]) * 0.5)

        np.testing.assert_allclose(crossing_errors(tri, expected), [0, 0])
        np.testing.assert_allclose(internal_errors(tri, expected), [1, 0])
        peak = np.array([0.01, 0.02])
        include_breaks(peak, tri * 1000, np.array([1, 1]), expected)
        np.testing.assert_allclose(peak, [0.01, 1])

    def test_retriangulation_respects_ownership_winding_and_boundary(self):
        p, q, w, z = [0, 0, 0], [1000, 0, 1000], [1000, 0, 0], [0, 0, 1000]
        original = np.array([[p, q, w], [q, p, z]])

        def sample(points):
            return points

        def swap(tri, owners):
            return diagonals(
                tri,
                np.array(owners),
                np.array([0]),
                np.array([1]),
                np.array([0]),
                np.array([0]),
                np.array([True]),
                np.array([95]),
                np.arange(1, 8) / 8,
                sample,
            )

        untouched = original.copy()
        self.assertFalse(swap(untouched, [0, 1]))
        np.testing.assert_array_equal(untouched, original)
        edited = original.copy()
        self.assertEqual(swap(edited, [0, 0]), {0, 1})
        np.testing.assert_array_equal(edited, np.array([[w, p, z], [w, z, q]]))
        self.assertEqual(winding(edited).sum(), winding(original).sum())
        self.assertTrue(np.all(winding(edited) > 0))
        shifted = original.copy()
        shifted[1, 0, 1] += 1
        self.assertFalse(swap(shifted, [0, 0]))
        folded = original.copy()
        folded[1, 2] = w
        self.assertFalse(swap(folded, [0, 0]))

    def test_split_neighbor_rechecks_new_interiors_without_spreading_to_other_parcels(self):

        # Source patch near X 221, Z 135. Three adjacent game soil faces.
        vertices = np.array(
            [
                [[222200, 9867, 136700], [218000, 10285, 134000], [220500, 9778, 139400]],
                [[218000, 10285, 134000], [222200, 9867, 136700], [223800, 10019, 134000]],
                [[220900, 10365, 131100], [218000, 10285, 134000], [223800, 10019, 134000]],
            ]
        )
        bed = np.array(
            [
                [1056, 1042, 1043, 1028],
                [1033, 1032, 1018, 1019],
                [1029, 1014, 1015, 1001],
                [1009, 1010, 989, 989],
                [997, 983, 984, 970],
                [977, 976, 957, 958],
            ]
        )

        def expected(p):
            return field(bed, p[..., 0], p[..., 2], {"x": 218, "z": 130, "cell": 2}) * 0.01 - 0.005

        a = vertices * 0.001
        c = a.mean(1)
        center = abs(c[:, 1] - expected(c))
        enabled = np.ones(3, bool)
        status, fine = refine(
            a,
            np.roll(a, -1, axis=1),
            enabled,
            np.arange(3),
            np.zeros(3, int),
            np.array([False, False, True]),
            center,
            {0: 0, 1: 0, 2: 0},
            [[0, 220, 10, 134, 0.001, 0, 0]],
            expected,
            enabled,
        )
        current = fine[1] * 0.001 + [220, 10, 134]
        self.assertEqual(status["targets"], 2)
        self.assertLess(center[1], 0.05)
        self.assertTrue(np.all(winding(fine[1]) > 0))
        self.assertLess(crossing_errors(current, expected).max(), 0.07)
        self.assertLess(internal_errors(current, expected).max(), 0.07)
