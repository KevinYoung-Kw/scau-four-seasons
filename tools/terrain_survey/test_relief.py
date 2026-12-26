# SPDX-License-Identifier: GPL-3.0-only
"""Offline checks with no campus assets or Blender installation required."""

import struct
import tempfile
import unittest
from pathlib import Path

import numpy as np

from game_relief import encode, field, guarded
from rebuild_world import ATLAS, PACK, mount, staged_engine
from survey import read, write
from verges import close_ring


class ReliefTests(unittest.TestCase):
    def test_triangle_diagonal(self):
        grid = np.array([[0, 0], [0, 100]])
        frame = {"x": -2, "z": -6, "cell": 2}
        self.assertEqual(field(grid, -1, -5, frame), 0)
        self.assertEqual(field(grid, -0.5, -4.5, frame), 50)

    def test_displacement_respects_zeroes_and_buildings(self):
        raw = np.full((60, 60), 230, dtype=np.int16)
        raw[:30] *= -1
        raw[39, 32] = 0
        protected = np.zeros_like(raw, dtype=bool)
        protected[13:17, 12:26] = True
        fit = guarded(raw, protected)
        self.assertTrue(np.any(fit > 0) and np.any(fit < 0))
        self.assertFalse(fit[protected].any())
        self.assertEqual(fit[39, 32], 0)
        for y in (-1, 0, 1):
            for x in (-1, 0, 1):
                self.assertLessEqual(abs(fit[1:59, 1:59] - fit[1 + y : 59 + y, 1 + x : 59 + x]).max(), 15)

    def test_packet_carries_parent_height_and_splits_rows(self):
        grid = np.array([[3, 8, 6], [9, 7, 1]], dtype=np.int16)
        raw, runs = encode(grid, np.array([[0, 1, 2], [-2, 0, 0]]))
        self.assertEqual(runs, 2)
        self.assertEqual(struct.unpack("<IHhhhhIHhh", raw), (1, 2, 8, 6, 1, 2, 3, 1, 9, -2))

    def test_shared_verge_requires_every_elevation_and_edge(self):
        ring = np.array([[0, 0], [2000, 0], [2000, 2000], [0, 2000]])
        p = np.insert(ring, 1, [5, 15, 25, 35], axis=1)
        near = np.stack([p, np.roll(p, -1, axis=0), p * 2 + [-1, 0, -1]], axis=1)
        fitted = close_ring(ring, near)
        self.assertEqual(len(fitted), 2)
        self.assertEqual(set(map(tuple, fitted.reshape(-1, 3))), set(map(tuple, p)))
        for broken in (near[:-1], np.concatenate([near, near[:1]])):
            with self.assertRaisesRegex(ValueError, "ambiguous"):
                close_ring(ring, broken)
        near[0, 0, 1] += 50
        with self.assertRaisesRegex(ValueError, "disconnected"):
            close_ring(ring, near)

    def test_clean_mount_never_changes_original(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            src = root / "input"
            for p in [ATLAS, PACK]:
                (src / p).parent.mkdir(parents=True)
            (src / PACK).write_bytes(b"old")
            write(src / ATLAS, {"layers": [{"path": "campus/keep"}, {"path": "campus/relief.bin.gz"}]})
            dest = root / "candidate"
            staged_engine(dest, src)
            self.assertEqual(read(dest / ATLAS)["layers"], [{"path": "campus/keep"}])
            self.assertFalse((dest / PACK).exists())
            (root / "atlas.json").write_text("{}")
            (root / PACK.name).write_bytes(b"new")
            mount(dest, root)
            self.assertEqual((dest / PACK).read_bytes(), b"new")
            self.assertEqual((src / PACK).read_bytes(), b"old")
            self.assertEqual(len(read(src / ATLAS)["layers"]), 2)
            (dest / ATLAS).unlink()
            (dest / ATLAS).symlink_to(src / ATLAS)
            with self.assertRaisesRegex(ValueError, "unsafe"):
                mount(dest, root)
