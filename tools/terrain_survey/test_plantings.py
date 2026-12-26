# SPDX-License-Identifier: GPL-3.0-only
"""Small authoring regressions. No client assets or private survey needed."""

import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

import numpy as np

from grade_surface import Grade
from planting_fit import boundary_bias, fit, profile
from rebuild_world import ATLAS, PACK, staged_engine
from review_plantings import overlap
from review_relief import compare_probes, fixed_probes, tree_support
from root_contacts import Roots
from soil_patch import closed_corners, constrain_bank, footprint, locked_sites
from survey import write


def flat(a):
    return np.zeros(a.shape[:-1])


class Plantings(unittest.TestCase):
    def test_subcell_walk_height_and_stale_road(self):
        f = {"cols": 2, "rows": 2, "x": -1, "z": -1, "cell": 2}
        row = [0] * 26
        row[7] = 100
        for i, rows in enumerate(
            (
                [row],
                [row, row],
                [row[:20]],
                [[1, *row[1:]]],
                [[0, 1, *row[2:]]],
                [[0, *row[1:7], 0.4, *row[8:]]],
            )
        ):
            with self.subTest(rows=i), tempfile.TemporaryDirectory() as temp:
                base = Path(temp)
                write(base / "road-grade.json", {"rows": 2, "cols": 2, "divisions": 4, "patches": rows})
                grid = np.zeros((2, 2))
                if i:
                    with self.assertRaisesRegex(ValueError, "invalid road patch"):
                        Grade(base, f, grid)
                else:
                    # First square's diagonal runs top right to bottom left.
                    points = np.array(
                        [
                            [-0.9, 8, -0.9],
                            [-0.75, 0, -0.75],
                            [-0.625, -1, -0.625],
                            [-0.5, 1, -0.5],
                            [0.1, 0, 0.2],
                        ]
                    )
                    np.testing.assert_allclose(Grade(base, f, grid)(points), [0, 0, 0.5, 1, 0])

    def test_compare_exact_same_rays_and_keep_missing(self):
        change = np.zeros((2, 2))
        change[0, 0] = 10
        frame = {"x": 0, "z": 0, "cell": 2}
        # One raised corner only influences the upper triangle.
        np.testing.assert_allclose(fixed_probes(change, frame), [[0.47, 0.61]])
        change[1, 1] = 10
        probe = fixed_probes(change, frame)
        self.assertEqual(probe.shape, (4, 2))
        before = np.array([0.24, np.nan, -0.2, 0.1])
        after = np.array([0.03, 0.05, np.nan, 0.15])
        contacts = compare_probes(probe, before, after)
        self.assertEqual([contacts[q] for q in ("shared", "beforeOnly", "afterOnly")], [2, 1, 1])
        self.assertEqual(contacts["before"]["over16cm"], 1)
        self.assertEqual(contacts["after"]["over16cm"], 0)

    def test_lawn_requires_closed_upward_ring(self):
        ring = np.array([[1.0, 0, 0], [0.0, 0, -1], [-1.0, 0, 0], [0.0, 0, 1]])
        t = np.stack([np.tile([0.0, -0.25, 0.0], (4, 1)), ring, np.roll(ring, -1, axis=0)], axis=1)

        def fn(faces):
            return closed_corners(faces, np.ones(len(faces), bool), flat)

        self.assertEqual(len(fn(t)), 1)
        self.assertFalse(fn(t[:-1]))
        self.assertFalse(fn(t[:, ::-1]))
        self.assertFalse(fn(np.vstack([t, t + [0, 1, 0]])))
        broken = t.copy()
        broken[1, 1, 1] = 0.01
        self.assertFalse(fn(broken))

    def test_carves_water_road_and_wet_corners_remain_locked(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)
            frame = {"x": 0, "z": 0, "cols": 7, "rows": 2, "cell": 2}
            cells = np.zeros((1, 6, 5), dtype="<f4")
            cells[:, :, 4] = 1
            cells[0, 0, 4] = 0
            cells[0, 1, 2] = 1
            cells[0, 2, 1] = 0.1
            cells.tofile(path / "grid.f32")
            wet = np.zeros(14, dtype="u1")
            wet[11] = 1
            np.packbits(wet, bitorder="little").tofile(path / "water.u8")
            sites = {i: [i * 2 + 0.5, 0, 1.0] for i in range(7)}
            self.assertEqual(locked_sites(path, frame, sites), {0, 1, 2, 3, 4, 6})

    def test_hard_edge_only_limits_its_free_neighbour(self):
        patch = np.array([[[0, -1.0, 0], [1, -1, 0], [1, -1, 1]]])
        k = footprint(patch[0, 0])
        edits = {k: ([(0, 0)], 0.0)}
        adjusted = constrain_bank(patch, edits, {k}, set(), flat)
        self.assertEqual(adjusted, {k})
        self.assertAlmostEqual(edits[k][1], -0.25)
        self.assertEqual(patch[0, 1, 1], -1)
        anchors = np.array([[0.0, -1, 0], [3, 0, 0], [0, -4, 1]])
        sample = np.array([[0, 0, 0], [2, 0, 0], [3, 0, 0]])
        bias = boundary_bias(flat, anchors, sample, np.array([[1.0, 0, 0], [1 / 3, 2 / 3, 0], [0, 1, 0]]))
        np.testing.assert_allclose(bias, [-1.0, 0.0, 0.0])

    def test_nonplanar_edge_is_paired_and_pick_slots_are_odd(self):
        points = np.array([[[0, 0, 0], [0, 0, 2], [2, 0, 0]], [[2, 0, 0], [0, 0, 2], [2, 0, 2]]], float)

        def ground(x):
            return np.maximum(0, 1 - abs(x[..., 0] - 1)) * 0.4

        edge = profile(points[0, 1], points[0, 2], ground)
        self.assertGreaterEqual(len(edge), 2)
        self.assertEqual(len(edge) % 2, 0)
        surface = SimpleNamespace(
            raw=np.arange(2), local=lambda i, t: t, chunks=[0, 1], frames=[[0] * 5 + [20]] * 2, repairs={}
        )
        surface.chunks = np.asarray(surface.chunks)
        out, _ = fit(surface, np.arange(2), np.array([1, 0], bool), points, ground)

        def boundary(tris):
            return {tuple(p) for p in tris.reshape(-1, 3) if abs(p[0] + p[2] - 2.0) < 1e-6}

        self.assertEqual(boundary(out[0]), boundary(out[1]))
        self.assertGreater(len(boundary(out[0])), 2)
        for tri in out.values():
            self.assertEqual(len(tri) % 2, 1)
            a, b, c = tri.transpose(1, 0, 2)
            self.assertTrue(np.all(np.cross(b - a, c - a)[:, 1] > 0))
        points[1, :, 1] += 0.5
        multiple, report = fit(surface, np.arange(2), np.array([1, 0], bool), points, ground)
        self.assertNotIn(1, multiple)
        self.assertEqual(report["profiles"], 0)

    def test_visible_soil_intersection_is_not_a_vertex_count(self):
        deck = np.array([[[0.0, 0, 0], [0, 0, 2], [2, 0, 0]]])
        soil = deck.copy()
        soil[0, :, 1] = [0.1, -0.1, -0.1]
        lo, hi = np.array([0, -2, 0]), np.array([2, 2, 2])
        result = overlap(deck, np.vstack([soil, soil]), lo, hi)
        self.assertEqual(result["intersectionM2"], 2.0)
        self.assertEqual(result["aboveM2"], 0.5)
        self.assertEqual(result["highestM"], 0.1)
        low = overlap(deck, soil - [0, 0.2, 0], lo, hi)
        self.assertEqual(low["aboveM2"], 0.0)
        self.assertLess(low["highestM"], 0)
        self.assertEqual(overlap(deck, soil + [10, 0, 0], lo, hi)["status"], "disjoint")

    def test_trunk_hits_nearest_level_and_keeps_a_real_missing_row(self):
        source = {"rows": [{"p": [0.25, 0, 0.25]}, {"p": [1.0, 2.0, 1.0]}]}
        r = Roots(source)
        face = np.array([[[0.0, -0.2, 0], [0.0, -0.2, 2], [2.0, -0.2, 0]]])
        r.inspect(face[:, ::-1], lambda i: "down")
        self.assertEqual(r.source, [None, None])
        r.inspect(face[:, ::-1], lambda i: "two", True)
        self.assertEqual(r.source, ["two", None])
        r.inspect(face + [0, 0.3, 0], lambda i: "bed")
        r.inspect(face + [0, 5, 0], lambda i: "roof")
        self.assertEqual(r.source, ["bed", None])
        self.assertAlmostEqual(r.dy[0], -0.1)
        heights, coverage = tree_support(face, r.xyz)
        self.assertAlmostEqual(heights[0], 0.2)
        self.assertEqual(coverage[0], 1)

    def test_out_of_order_packet_is_not_silently_reordered(self):
        for last in ["campus/other.bin.gz", str(PACK.relative_to("public"))]:
            with tempfile.TemporaryDirectory() as temp:
                src = Path(temp) / "source"
                (src / ATLAS).parent.mkdir(parents=True)
                (src / PACK).parent.mkdir(parents=True)
                write(src / ATLAS, {"layers": [{"path": "campus/relief.bin.gz"}, {"path": last}]})
                with self.assertRaisesRegex(ValueError, "unique final layer"):
                    staged_engine(Path(temp) / "stage", src)


if __name__ == "__main__":
    unittest.main()
