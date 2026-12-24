# SPDX-License-Identifier: GPL-3.0-only
"""Fast synthetic checks. Neither CAD data, a local campus, nor Blender is needed."""

import json
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import numpy as np
import shapely as sh

import capacity
import corridors
import probe
import catalog
import extract
import fieldwork
import ground
import impact
import lattice
import pieces
import section
import share
import survey


class Geometry(unittest.TestCase):
    def test_lattice_corner_triangles_retain_the_surface(self):
        source = np.random.default_rng(77).normal(size=(84, 148))
        pts, normals = lattice.sample(source, 0, 0, -15, 147)
        _, faces, edges = lattice.topology()
        self.assertEqual((len(pts), len(faces)), (4608, 8702))
        self.assertEqual({len(v) for v in edges.values()}, {129})
        triangles = pts[faces].astype(float)
        a, b, c = triangles.transpose(1, 0, 2)
        doubleArea = np.cross(b - a, c - a)[:, 2]
        self.assertGreater(doubleArea.min(), 0)
        self.assertEqual(doubleArea.sum(), 2 * 128**2)
        for weights in [[0.6, 0.15, 0.25], [0.1, 0.5, 0.4]]:
            x, y, z = (np.array(weights) @ triangles).T
            with patch.object(ground, "X0", -15), patch.object(ground, "Y0", 147):
                np.testing.assert_allclose(z, ground.height(source, x, y), atol=2e-7)
        second = lattice.sample(source, 1, 0, -15, 147)
        self.assertEqual(lattice.fingerprints(pts, normals)["E"], lattice.fingerprints(*second)["W"])

    def test_corridor_uses_full_width_even_if_centre_is_clear(self):
        d = np.zeros((3, 3))
        d[1, 1] = 10
        faces = corridors.changed_triangles(d, 0, 4, 2)
        self.assertEqual(len(faces), 6)
        road = sh.LineString([(-1.0, -1.0), (-1.0, 5.0)])
        tree = sh.STRtree(faces)
        self.assertEqual(corridors.classify(road, 3.0, tree), (-0.5, "overlap"))
        self.assertEqual(corridors.classify(road, 0.5, tree), (0.75, "within-1m"))
        self.assertEqual(corridors.classify(road, 0.5, sh.STRtree([])), (None, "clear"))

    def test_offline_probe_samples_the_same_diagonal(self):
        array = np.random.default_rng(123).normal(size=(6, 5))
        for x, y in [(-1779, 1269), (-1778, 1268), (-1777.26, 1267.66), (-1776.6, 1265.36)]:
            samples = list(probe.cell(x, y))
            self.assertAlmostEqual(sum(w for _, _, w in samples), 1)
            self.assertAlmostEqual(sum(array[r, c] * w for r, c, w in samples), ground.height(array, x, y))

    def test_lattice_needs_apron_and_uses_master_normals(self):
        r, c = np.indices((84, 148))
        grid = (2 * c - 15) * 0.3 + (147 - 2 * r) * 0.05
        p, n = lattice.sample(grid, 0, 0, -15, 147)
        vec = np.array([-0.3, -0.05, 1.0])
        expected = np.broadcast_to(vec / np.linalg.norm(vec), n.shape)
        np.testing.assert_allclose(n, expected, atol=1e-7)
        with self.assertRaisesRegex(ValueError, "apron"):
            lattice.sample(grid[:20], 0, 0, -15, 147)

    def test_historic_tin_does_not_span_a_pond(self):
        pts = np.array([[0, 0, 2], [20, 0, 4], [0, 20, 6]], float)
        v = sh.box(-1, -1, 25, 25)
        with patch.object(ground, "dry_domain", return_value=v):
            tri, ok = ground.historical(pts)
            values = ground.predict(tri, ok, pts[:, 2], np.array([[5, 5], [25, 0]]))
            self.assertAlmostEqual(values[0], 3.5)
            self.assertTrue(np.isnan(values[1]))
            self.assertFalse(ground.historical(pts + [[0, 0, 30], [0, 0, 0], [0, 0, 0]])[1].any())
        with patch.object(ground, "dry_domain", return_value=v - sh.box(9, 4, 10, 6)):
            self.assertFalse(ground.historical(pts)[1].any())
        with patch.object(ground, "dry_domain", return_value=sh.box(-10, -10, 300, 300)):
            self.assertFalse(ground.historical(pts * [10, 10, 1])[1].any())

    def test_openings_win_over_grade_refinement(self):
        h = np.zeros((4, 4), bool)
        h[1, 1] = True
        src = SimpleNamespace(
            shape=(5, 5),
            a=0,
            b=0,
            step=2,
            grid=np.zeros((5, 5)),
            holes=h,
            grade=[(6, 2, 2, 80), (7, 2, 2, 40)],
        )
        a, t = pieces.roadbed(src)
        z = a[t].astype(float)
        self.assertEqual(len(t), 14 * 2 + 32)
        self.assertAlmostEqual(float(a[:, 2].max()), ground.DATUM + 0.4)
        self.assertFalse(len(section.hit(z, 3, -3)[1]))
        pts, tris = pieces.roadbed(src, [2, -6, 6, -2])
        small = pts[tris].astype(float)
        self.assertFalse(len(section.hit(small, 3, -3)[1]))
        for test in [(5, -3), (4.3, -2.6), (3.2, -5.6)]:
            np.testing.assert_allclose(section.hit(small, *test)[1], section.hit(z, *test)[1])

    def test_clip_preserves_nonhorizontal_contact_and_source_frame(self):
        tri = np.array([[[-1.0, -1.0, 0], [4, -1, 5], [-1, 4, 5]]])
        cut = extract.clip(tri, [0, 0, 1, 1])
        a, b, c = cut.transpose(1, 0, 2)
        areas = np.cross(b - a, c - a)[:, 2] * 0.5
        self.assertTrue((areas > 0).all())
        self.assertAlmostEqual(float(areas.sum()), 1.0)
        np.testing.assert_allclose(cut[:, :, 2], 2 + cut[:, :, 0] + cut[:, :, 1])
        _, levels = section.hit(cut, 0.3, 0.4)
        np.testing.assert_allclose(levels, 2.7)
        np.testing.assert_allclose(extract.to_local([4, 2, -3]), [4, 3, 8.13])

    def test_territory_bounds_and_build_ids(self):
        b = {
            "lattice": "t",
            "runtime": {"world": "old"},
            "tiles": {"a": {"xy": [0, 0, 128, 128]}, "b": {"xy": [128, 0, 256, 128]}},
        }
        sel = dict(
            schema="wushan.terrain.context.v1",
            world="old",
            grid="t",
            checkedWorld="new",
            selection={"type": "tile", "id": "a"},
        )
        live = SimpleNamespace(doc={"world": "new"})
        box = extract.window(sel, b, live)
        self.assertEqual(set(extract.regional(box, 0, b)[1]), {"a"})
        self.assertEqual(set(extract.regional(box, 4, b)[1]), {"a", "b"})
        for k in ("world", "checkedWorld", "grid"):
            with self.assertRaises(ValueError):
                extract.window({**sel, k: "different"}, b, live)
        for rect in [[0, 0, np.nan, 1], [0, 0, 2000, 2000], [-5, -5, -4, -4]]:
            with self.assertRaises(ValueError):
                extract.regional(rect, 0, b)

    def test_choose_a_host_instead_of_using_topmost_face(self):
        packet = section.Packet.__new__(section.Packet)
        packet.column = lambda x, y: [
            dict(id="soil", layer="active", z=3),
            dict(id="bridge", layer="deck", z=6),
            dict(id="roof", layer="roof", z=17),
        ]
        self.assertEqual(packet.check({"xyz": [0, 0, 6]})["result"], "select-host")
        self.assertEqual(packet.check({"xyz": [0, 0, 6.06], "host": "bridge"})["dzM"], 0.06)
        self.assertEqual(packet.check({"xyz": [0, 0, 6], "host": "other"})["result"], "no-host")
        packet.column = lambda x, y: [dict(id="deck", layer="deck", z=z) for z in (2.0, 2.0, 4.0)]
        self.assertEqual(packet.check({"xyz": [0, 0, 3], "host": "deck"})["result"], "select-level")


class Observations(unittest.TestCase):
    def test_sim_inverse(self):
        points = np.array([[49789.0, 32017.0], [50212.0, 31359.0]])
        tf = np.array([-22.0, 42.0, 11.7, 0.98])
        np.testing.assert_allclose(survey.inv(survey.sim(points, tf), tf), points, atol=1e-9)

    def test_reject_ambiguous_label(self):
        label = dict(alignment_pt=[0, 0], height=1.5)
        lines = [sh.LineString([(-8.0, i), (8.0, i)]) for i in [0, 0.2]]
        self.assertEqual(survey.tag_line(label, lines, sh.STRtree(lines), ["A", "B"])[0], [])
        self.assertEqual(survey.tag_line(label, lines[:1], sh.STRtree(lines[:1]), ["A"])[0], ["A"])
        segments = [sh.LineString([(-8.0, 0), (-3.0, 0)]), sh.LineString([(3.0, 0), (8.0, 0)])]
        label["height"] = 2.1
        self.assertEqual(survey.tag_line(label, segments, sh.STRtree(segments), ["A", "B"])[0], ["A", "B"])

    def test_blank_fieldbook_partial_rows_and_datums(self):
        request = dict(world="W", lattice="L", requests=[dict(code="X", x=2, y=5)])
        f = fieldwork.FIELDS

        def row(**values):
            return {f[k]: v for k, v in values.items()}

        empty = row(code="X", x="2", y="5", type="路面")
        self.assertEqual(fieldwork.inspect(request, [empty])["count"], 0)
        first = dict(
            code="X",
            type="路面",
            detail="北端",
            h="36.2",
            measuredX="2",
            measuredY="6",
            when="2026-01-01",
            datum="A",
            source="1",
            bench="b",
        )
        r = fieldwork.inspect(request, [row(**first)])["observations"][0]
        self.assertFalse(r["eligibleForGroundReview"])
        self.assertEqual(r["offsetFromSuggestionM"], 1)
        for changes in [{}, {"h": "NaN", "source": "2"}, {"bench": ""}, {"datum": "B", "source": "2"}]:
            with self.assertRaises(ValueError):
                fieldwork.inspect(request, [row(**first), row(**{**first, **changes})])


class Workflow(unittest.TestCase):
    def test_source_move_and_retirement(self):
        item = dict(
            meshKey="same",
            fingerprint="original",
            hidden=False,
            key="House",
            collections=["A"],
            bounds=[4, 4, 0, 20, 20, 10],
        )
        move = dict(item, fingerprint="translated", bounds=[204, 4, 0, 220, 20, 10])
        previous = {"objects": [item]}
        current = {"objects": [move]}
        rows, summary = impact.delta(previous, current, "house")
        self.assertEqual(summary, {"transform": 1})
        tiles = {k: {"xy": [x, 0, x + 128, 128], "adjacent": {}} for k, x in [("w", 0), ("e", 128)]}
        ways = {"w-road": sh.box(22, 0, 25, 120)}
        before = impact.affected(rows, "before", tiles, ways, 3)
        after = impact.affected(rows, "after", tiles, ways, 3)
        self.assertEqual((before["core"], after["core"]), (["w"], ["e"]))
        self.assertEqual((before["roads"], after["roads"]), (["w-road"], []))
        self.assertEqual(impact.classify(item, dict(item, collections=["B"])), "membership")
        self.assertEqual(impact.classify(item, dict(item, meshKey="new")), "mesh")
        self.assertEqual(impact.classify(item, None), "old-name")

    def test_transfer_skips_only_identical_destination_files(self):
        with TemporaryDirectory() as folder:
            root = Path(folder).resolve()
            file = root / "tile.blend"
            file.write_bytes(b"first")
            items = [dict(name=file.name, size=5, sha256=share.digest(file), usedBy=["A", "B"])]
            doc = share.plan(items, [("A", 5), ("B", 5)])
            self.assertEqual((doc["standaloneBytes"], doc["deduplicatedBytes"]), (10, 5))
            self.assertEqual(share.plan(items, [], root)["transferBytes"], 0)
            archive = root / "pair.zip"
            share.archive(root, doc, archive)
            with self.assertRaises(FileExistsError):
                share.archive(root, doc, archive)
            file.write_bytes(b"other")
            with self.assertRaises(ValueError):
                share.plan(items, [], root)
            for invalid in ["..", "../library", "dir/s.blend", "/abs"]:
                with self.assertRaises(ValueError):
                    share.leaf(invalid)

    def test_content_is_not_space_or_permission_to_delete(self):
        with TemporaryDirectory() as root, patch.object(catalog, "HOME", Path(root)):
            folder = Path(root) / "source"
            folder.mkdir()
            src = folder / "a.blend"
            src.write_bytes(b"abc")
            (folder / "b.blend1").hardlink_to(src)
            (folder / "c.blend").symlink_to(src)
            (folder / "skip.txt").write_bytes(b"skip")
            db = catalog.collect([folder])
            self.assertEqual(len(db["files"]), 2)
            target = Path(root) / "results"
            with patch("builtins.print"):
                catalog.report(db, target)
            stats = json.loads((target / "storage.json").read_text())
            self.assertEqual([stats[k] for k in ["paths", "inodes", "unique", "copies"]], [2, 1, 1, 3])
            candidate = Path(root) / "new.blend"
            candidate.write_bytes(b"data")
            estimate = capacity.plan(db, [src, candidate, candidate], 100, 25, 10)
            self.assertEqual(estimate["copyBytes"], 4)
            self.assertEqual(estimate["headroomIfOneCopy"], 58)
            self.assertEqual(src.read_bytes(), b"abc")
            original = Path(root) / "other.blend"
            original.write_bytes(b"abc")
            src.write_bytes(b"changed")
            self.assertEqual(capacity.plan(db, [original])["items"][0]["action"], "restore-unavailable")


if __name__ == "__main__":
    unittest.main()
