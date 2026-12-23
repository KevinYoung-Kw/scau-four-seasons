# SPDX-License-Identifier: MIT
"""Offline contract tests. All fixtures live inside a private temporary git repository."""
import base64
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import capacity
import retire
import runtime
import stage


class Capacity(unittest.TestCase):
    def test_replacement_inherits_previous_urls_and_archives(self):
        base = {"models/new.bin": 4, "models/old.bin": 9, "archive/old.zip": 100, "index.html": 5}
        build = {"models/new.bin": 4, "index.html": 2, "models/extra.bin": 20}
        result = capacity.measure(build, base)
        self.assertEqual((result["existing"], result["retained"], result["additional"]), (118, 109, 17))
        self.assertEqual((result["projected"], result["added"]), (135, 1))
        self.assertEqual(result["categories"]["下载包"], 100)
        self.assertEqual(result["increases"], [("models/extra.bin", 20)])
        self.assertEqual(result["headroom"], capacity.BUDGET - 135)
        self.assertIn("净变化 +17 B", capacity.markdown(result))
        self.assertIn("-3 B", capacity.markdown(capacity.measure({"x": 1}, {"x": 4})))

    def test_lamp_names_need_the_specific_format(self):
        self.assertIsNotNone(retire.MANAGED.fullmatch("models/lights."+"e"*16+".bin.gz"))
        for name in ["models/other."+"e"*16+".bin.gz", "models/lights.no-id.bin.gz",
                     "art/preview/inputs.json", "archive/d6991615be2b/data/"+"1"*24+".bin"]:
            self.assertIsNone(retire.MANAGED.fullmatch(name))

    def test_metadata_rejects_partial_duplicate_or_negative(self):
        rows = [dict(path=n, type="blob", mode="100644", size=50) for n in ("index.html", "play.html")]
        data = dict(tree=rows, truncated=False, sha="e" * 40)
        self.assertEqual(sum(capacity.tree(data).values()), 100)
        for change in ({"truncated": True}, {"tree": rows[:1]}, {"tree": rows*2},
                       {"tree": rows + [dict(rows[0], path="old", size=-5)]},
                       {"tree": rows + [dict(rows[0], path="link", mode="120000")]}):
            with self.assertRaises(ValueError):
                capacity.tree({**data, **change})

    def test_summary_does_not_interpolate_file_names(self):
        names = {"models/bad\n## name": 1_000_000_001}
        report = capacity.markdown(capacity.measure(names, {}))
        self.assertIn("超过 1 GB", report)
        self.assertNotIn("## name", report)
        self.assertIn("余量未知", capacity.markdown(dict(capacity.measure(names), warning="bad")))

    def test_symlink_is_not_a_regular_asset(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root / ".git").mkdir()
            (root / ".git/hidden").write_bytes(b"hidden")
            (root / "file").write_bytes(b"hello")
            self.assertEqual(capacity.folder(root), {"file": 5})
            try:
                (root / "link").symlink_to(root / "file")
            except OSError:
                self.skipTest("symlinks not available")
            with self.assertRaises(ValueError):
                capacity.folder(root)

    def test_sparse_patterns_are_literal(self):
        for name in ("*.bin", "../secret", "foo/../bar", ".git/config", "one\n/two", "/a", "dir/", "!old"):
            with self.subTest(name=name), self.assertRaises(ValueError):
                runtime.asset_path(name)

    def test_keep_last_two_and_recently_superseded(self):
        now = 10 * retire.GRACE
        times = [now - 10, now - 100, now - 4 * retire.GRACE, now - 7 * retire.GRACE]
        versions = [(str(i), t, {"engine." + str(i)*12 + ".js": str(i)*12}) for i, t in enumerate(times)]
        _, _, refs = retire.collect(versions, now)
        self.assertEqual(refs, ["0", "1", "2"])
        self.assertEqual(retire.collect(versions, now+2*retire.GRACE)[2], ["0", "1"])
        # A release with the same referenced assets does not spend the rollback slot.
        self.assertEqual(retire.collect([versions[0], *versions], now)[2], refs)


class Pages(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name).resolve()
        self.root = self.base / "pages"
        self.root.mkdir()
        self.git("init", "-q", "--template=")
        self.git("config", "uploadpack.allowfilter", "true")
        for f in runtime.SHELL:
            self.write(f, b"static")
        self.write("home/cover.webp", b"cover")
        photos = []
        for data in (b"large", b"small"):
            name = "explore/"+runtime.sha(data)[:24]+".webp"
            self.write(name, data)
            photos.append("./"+name)
        atlas = dict(game="play.html", web=True, menu=[dict(points=[dict(id="test")])], photos={"test": photos})
        self.write("explore.html", ('<script type="application/json" id="data">'+json.dumps(atlas)+'</script>').encode())
        self.write("archive/name/prior.zip", b"zip")
        self.write("models/unknown.aaaaaaaaaaaa.gz", b"private")
        self.history = [self.publish(i) for i in range(3)]
        self.latest = self.history[-1][0]
        self.lock = dict(commit=self.latest, **runtime.Release(self.root).verify())
        self.now = self.root.stat().st_mtime + 3 * retire.GRACE

    def write(self, name, data):
        p = self.root / name
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)

    def git(self, *args):
        return subprocess.check_output(["git", "-c", "user.name=Tests", "-c", "user.email=test@example.org",
                                        "-c", "commit.gpgSign=false", *args], cwd=self.root).decode().strip()

    def publish(self, i):
        script = b"never execute " + bytes([i])
        engine = "engine."+runtime.sha(script)[:12]+".js"
        self.write(engine, script)
        sri = base64.b64encode(hashlib.sha256(script).digest()).decode()
        raw = b"tile"+bytes([i])
        tag = runtime.sha(raw)[:16]
        tile = "campus/pages/"+tag+".gz"
        self.write(tile, raw)
        version = str(i)*64
        path = "maps/campus."+version[:12]+"."+"f"*12+".json"
        world = json.dumps(dict(version=version, id="campus", atlas=dict(pages=[[0]*10+[len(raw), tag]]))).encode()
        self.write(path, world)
        ref = {"bytes": len(world), "sha256": runtime.sha(world)}
        manifest = dict(schema=1, maps=dict(campus=dict(path=path, version=version)), files={path: ref})
        html = ('<script type="application/json" id="wushan-build">'+json.dumps(manifest)+'</script>'
                +f'<script src="./{engine}" integrity="sha256-{sri}"></script>')
        self.write("play.html", html.encode())
        self.git("add", ".")
        self.git("commit", "-qm", str(i))
        return self.git("rev-parse", "HEAD"), {engine, tile, path}

    def test_remote_cache_has_exact_files(self):
        with patch.object(runtime, "PROJECT", self.root.as_uri()):
            cache = runtime.acquire(self.lock, self.base/"cache")
            selected = {p.relative_to(cache).as_posix() for p in cache.rglob("*") if p.is_file()}
            self.assertEqual(selected, set(runtime.Release(self.root).files))
            self.assertFalse((cache / ".git").exists())
            self.assertEqual(runtime.acquire(self.lock, self.base/"cache"), cache)
            broken = {**self.lock, "inventory": "0"*64}
            with self.assertRaises(ValueError):
                runtime.acquire(broken, self.base/"broken")
            self.assertFalse((self.base/"broken"/self.latest).exists())

    def test_unchanged_game_reuses_other_commit_offline_but_checks_whole_inventory(self):
        folder = self.base / "cache"
        with patch.object(runtime, "PROJECT", self.root.as_uri()):
            original = runtime.acquire(self.lock, folder)
        moved = {**self.lock, "commit": "1"*40}
        with patch.object(runtime.subprocess, "check_output", side_effect=AssertionError("unexpected fetch")):
            self.assertEqual(runtime.acquire(moved, folder), original)
            self.assertFalse((folder / moved["commit"]).exists())
            (original / "home/cover.webp").write_bytes(b"bad cache")
            self.assertIsNone(runtime.cached(moved, folder))

    def test_publishing_guard_counts_archives_before_writing(self):
        current = sum(capacity.folder(self.root).values())
        with patch.object(capacity, "BUDGET", current + 10):
            stage.preflight(self.root, {"archive/name/prior.zip": 3, "new": 10})
            with self.assertRaisesRegex(ValueError, "未写入"):
                stage.preflight(self.root, {"new": 11})
        self.assertFalse(self.git("status", "--porcelain"))

    def test_retire_only_proven_unused_files_and_handle_stale_plan(self):
        report = retire.plan(self.root, [self.latest], self.now)
        self.assertEqual({r["path"] for r in report["remove"]}, self.history[0][1])
        self.assertFalse(retire.plan(self.root, [self.history[0][0]], self.now)["remove"])
        with self.assertRaises(ValueError):
            retire.stage(self.root, {**report, "remove": []}, report)
        self.assertFalse(self.git("status", "--porcelain"))
        retire.stage(self.root, report, report)
        self.assertEqual(set(self.git("diff", "--cached", "--name-only").splitlines()), self.history[0][1])
        runtime.Release(self.root).verify(self.lock)
        self.git("commit", "-qm", "retire")
        after = retire.plan(self.root, [self.latest], self.now)
        self.assertFalse(after["remove"])
        with self.assertRaises(ValueError):
            retire.stage(self.root, report, after)

    def test_untracked_work_and_other_public_references_protected(self):
        self.write("study.html", ('<a href="./'+next(iter(self.history[0][1]))+'">link</a>').encode())
        with self.assertRaises(ValueError):
            retire.plan(self.root, [], self.now)
        self.git("add", ".")
        self.git("commit", "-qm", "stable link")
        plan = retire.plan(self.root, [], self.now)
        self.assertEqual(len(plan["linked"]), 1)
        self.assertNotIn(plan["linked"][0], [r["path"] for r in plan["remove"]])

    def test_changed_old_blob_stops_staging(self):
        self.write(next(iter(self.history[0][1])), b"unexpected replacement")
        self.git("add", ".")
        self.git("commit", "-qm", "bad old object")
        with self.assertRaises(ValueError):
            retire.plan(self.root, [], self.now)


if __name__ == "__main__":
    unittest.main()
