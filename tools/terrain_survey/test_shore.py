# SPDX-License-Identifier: GPL-3.0-only
"""The shoreline survey must remain local, sealed and editable."""

import unittest

import numpy as np

from shore_profiles import approved_height
from shore_road import inside_trace
from shore_strip import drape_ends, fill, seal
from shore_support import partition, sample, witnesses


class ShoreSection(unittest.TestCase):
    def test_bank_must_be_signed_and_independently_visible(self):
        self.assertEqual(approved_height(-577, -220, -220, -5.769), -577)
        for args in [
            (-577, -220, -260, -5.769),
            (-577, -220, -220, -4.81),
            (-577, -110, -110, -5.769),
            (-577, -532, -532, -5.769),
            (-577, -600, -600, -5.769),
        ]:
            with self.assertRaises(ValueError):
                approved_height(*args)

    def test_road_trace_rejects_reversal_and_missing_stations(self):
        pts = np.array([[0.0, 1.0], [0.5, 1.0], [1.0, 1.0]])
        np.testing.assert_allclose(inside_trace(pts, 2), pts + [0, 2])
        for path in [pts[:2], pts[::-1], pts * 2]:
            with self.assertRaises(ValueError):
                inside_trace(path, 2)

    def test_constrained_fill_rejects_holes_and_overlays(self):
        boundary = np.array(
            [[0, 0, 0], [0, 0, 50], [0, 0, 100], [100, 0, 100], [100, 0, 0]]
        )
        cells = fill(boundary)
        self.assertEqual(len(cells), 3)
        self.assertEqual(seal(cells, []), (0.01, 0))
        with self.assertRaisesRegex(ValueError, "overlap"):
            seal([*cells, cells[0]], [])
        with self.assertRaises(ValueError):
            fill(boundary[[0, 3, 2, 4]])
        hole = []
        for dx in (0, 100, 200):
            for dz in (0, 100, 200):
                if (dx, dz) != (100, 100):
                    hole.extend(fill(boundary + [dx, 0, dz]))
        with self.assertRaisesRegex(ValueError, "hole"):
            seal(hole, [])

    def test_shared_crest_is_split_on_both_sides(self):
        first = np.array([[0, 0, 0], [0, 0, 1000], [1000, 0, 1000]])
        side = np.array([[0, 0, 0], [1000, 0, 1000], [1000, 0, 0]])

        def crest(q):
            return np.maximum(0.0, 200 - abs(q[..., 0] - 500) * 0.4)

        main, joined = drape_ends([first], [side], crest)
        common = set(map(tuple, np.concatenate(main))) & set(
            map(tuple, np.concatenate(joined))
        )
        self.assertTrue(any(y >= 200 for _, y, _ in common))
        self.assertEqual(len(joined) % 2, 1)
        self.assertEqual(seal([*main, *joined], []), (1.0, 0.0))
        self.assertTrue((first[:, 1] == 0).all())

    def test_support_crosses_four_cells_and_never_becomes_a_vertical_barrier(self):
        p = np.array(
            [
                [-32500, 0, -32500],
                [-32500, 100, -31500],
                [-31500, 200, -31500],
                [-31500, 100, -32500],
            ]
        )
        triangles = fill(p)
        chunks = partition({True: triangles})
        self.assertEqual(set(chunks), {(-1, -1), (-2, -1), (-2, -2), (-1, -2)})
        all_rows = []
        for (x, z), (grass, stone) in chunks.items():
            self.assertFalse(stone)
            row = np.asarray(grass)
            local = row[:, :, [0, 2]] - [x * 32000, z * 32000]
            self.assertTrue((local >= 0).all() and (local <= 32000).all())
            self.assertFalse((row % 10).any())
            all_rows.extend(grass)
        pts = witnesses(np.stack(triangles), 20)
        actual = sample(pts, lambda q: np.full(q.shape[:-1], -500.0), all_rows)
        np.testing.assert_allclose(actual, pts[:, :, 1], atol=0.001)
