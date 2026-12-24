# SPDX-License-Identifier: MIT
"""Exercise the maintenance planner without checking out or running a contribution."""
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile
import unittest

SCRIPT = Path(__file__).with_name("review.py")
review = runpy.run_path(str(SCRIPT))


class Scope(unittest.TestCase):
    def plan(self, *paths, full=False):
        return review["plan"]([("M", path) for path in paths], full=full)

    def test_build_inputs_and_documentation(self):
        guides = self.plan("engine/README.md", "game/README.md", "src/districts/taishan/README.md")
        self.assertFalse(guides["web"] or guides["rules"] or guides["districts"])
        self.assertEqual(set(guides["counts"]), {"说明与资料"})
        self.assertTrue(self.plan("engine/scripts/inspection/library/preview-cache.mjs")["art"])
        self.assertTrue(self.plan("tools/release/model_budget.html")["web"])
        self.assertFalse(self.plan("tools/release/model_budget.html")["terrain"])
        for item in ("engine/src/kernel/world.ts", "engine/src/systems/vehicleImpact.ts",
                     "engine/public/models/bark.webp", "engine/package-lock.json", "engine/tests/new.test.ts",
                     "tools/landing/cover/index.html", "game/packs/new/activity.json", "tools/gamekit/new.py",
                     "tools/ci/test_launcher.py", ".github/workflows/engine-qa.yml", "tools/html-pack/pack.py", "wushan.py"):
            self.assertTrue(self.plan(item)["web"], item)

    def test_models_and_client(self):
        taishan = self.plan("src/districts/taishan/shop.py")
        self.assertTrue(taishan["districts"] and taishan["web"])
        self.assertFalse(taishan["all_districts"])
        self.assertTrue(self.plan("src/campus/reference/campus.gz")["all_districts"])
        ride = self.plan("engine/src/systems/vehicleImpact.ts", "engine/src/kernel/stream.ts")
        self.assertTrue(ride["web"])
        self.assertFalse(ride["districts"])
        self.assertIn("路面与通行", ride["counts"])
        self.assertIn("资源加载", ride["counts"])
        self.assertIn("引擎与运行时", ride["counts"])
        self.assertIn("玩法与创作", self.plan("game/packs/team/goal.json")["counts"])
        self.assertIn("网页交互", self.plan("tools/landing/atlas/explore.js")["counts"])
        self.assertFalse(self.plan("engine/docs/arena-views.md")["web"])
        self.assertTrue(review["plan"]([("D", "engine/content/packs/old.json")])["web"])

    def test_maintenance_and_manual_runs(self):
        for path in (".github/workflows/contributions.yml", ".agents/skills/wushan-maintain/SKILL.md",
                     "AGENTS.md", "tools/ci/check_contributions.py", "wushan.py"):
            self.assertTrue(self.plan(path)["rules"])
        self.assertTrue(self.plan("wushan.py")["web"])
        for result in (self.plan(full=True), self.plan(".github/workflows/contributions.yml")):
            self.assertTrue(all(result[key] for key in ("districts", "all_districts", "web", "rules")))
        self.assertTrue(self.plan(full=True)["arena"])
        self.assertFalse(self.plan(".github/workflows/contributions.yml")["arena"])

    def test_arena_paths_set_web_and_manual_hint(self):
        arena = (
            "src/campus/arena/indoor/model.py", "src/campus/arena/indoor/README.md",
            "engine/public/models/arena.glb.gz", "engine/content/venues/arena.json",
            "engine/src/view/arena/facade.ts", "engine/src/view/arenaBoard.ts",
            "engine/src/adapters/arenaInstances.json", "engine/src/adapters/arenaSeats.ts",
            "engine/src/kernel/basketContacts.ts", "engine/scripts/qa/arena-views.mjs",
            "engine/tests/arena-visual.test.ts",
        )
        for item in arena:
            result = self.plan(item)
            self.assertTrue(result["arena"] and result["web"], item)
            self.assertIn("场馆内景与步行", result["counts"])
            self.assertFalse(result["districts"], item)
        for item in ("engine/README.md", "docs/arena/lobby.png", "engine/src/adapters/road.ts",
                     "engine/scripts/build.mjs", "src/districts/taishan/model.py",
                     "engine/docs/arena-seating.md", "src/campus/arena-not/check.mjs"):
            result = self.plan(item)
            self.assertFalse(result["arena"], item)
        hint = self.plan("engine/scripts/qa/arena-views.mjs", full=False)
        note = review["brief"](hint, "0" * 40, "1" * 40)
        self.assertIn("持球和离馆后的连续性", note)
        full_note = review["brief"](self.plan(full=True), "0" * 40, "1" * 40)
        self.assertIn("场馆内景与步行", full_note)

    def test_site_geometry_paths_set_web_and_manual_hint(self):
        site = (
            "tools/site_patch/check.py", "engine/src/adapters/campus.ts",
            "engine/src/adapters/mapGeometry.ts", "engine/src/adapters/mapGround.ts",
            "engine/content/campus/places.json", "engine/public/campus/tiles.bin.gz",
            "engine/scripts/inspection/entries/terrain.mjs", "engine/src/adapters/road.ts",
            "engine/tests/map-zhanguan.test.ts",
        )
        for item in site:
            result = self.plan(item)
            self.assertTrue(result["site"] and result["web"], item)
            self.assertIn("站点几何与步行", result["counts"])
            self.assertFalse(result["districts"], item)
        for item in ("tools/site_patch/README.md", "models/xiyuan/xiyuan_v11.py",
                     "engine/README.md", "engine/content/campus/README.md", "engine/src/ui/vehicles.ts",
                     "src/districts/history/jiaosan/build.py"):
            self.assertFalse(self.plan(item)["site"], item)
        self.assertFalse(self.plan("models/xiyuan/xiyuan_v11.py")["web"])
        for source in ("src/districts/history/jiaosan/build.py",
                       "src/districts/huashan/dorm_12_13/build.py"):
            scope = self.plan(source)
            self.assertTrue(scope["districts"] and scope["web"], source)
            self.assertFalse(scope["site"], source)
        self.assertTrue(self.plan(full=True)["site"])
        note = review["brief"](self.plan("engine/src/adapters/mapGeometry.ts"), "0" * 40, "1" * 40)
        self.assertIn("站点几何与步行", note)
        full_note = review["brief"](self.plan(full=True), "0" * 40, "1" * 40)
        self.assertIn("站点几何与步行", full_note)

    def test_git_range_deleted_paths_untrusted_names_and_staged_only(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)

            def git(*args):
                return subprocess.check_output(["git", "-c", "user.name=Test", "-c",
                    "user.email=test@example.org", "-c", "commit.gpgSign=false", *args],
                    cwd=root, text=True).strip()

            def add(name):
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text("raise RuntimeError('do not import me')", encoding="utf-8")
                git("add", "--", name)

            def cli(*args):
                return subprocess.check_output([sys.executable, "-I", SCRIPT, *args], cwd=root,
                    env={**os.environ, "GITHUB_OUTPUT": str(root / "outputs")}, text=True)

            git("init", "-q")
            original = "src/districts/center/model.py"
            add(original)
            git("commit", "-qm", "base")
            base = git("rev-parse", "HEAD")
            git("rm", "-q", original)
            bad = "notes/unsafe\nEND_NOTE\nweb=false\n::error::boom.md"
            add(bad)
            (root / "engine").mkdir()
            (root / "engine/package.json").write_text("untracked", encoding="utf-8")
            staged = cli("--staged", "--actions")
            self.assertIn("2 个变动路径", staged)
            self.assertIn("1 条旧路径", staged)
            output = (root / "outputs").read_text()
            self.assertIn("districts=true\n", output)
            self.assertIn("web=true\n", output)
            self.assertIn("arena=false\n", output)
            self.assertEqual(output.count("\nEND_NOTE\n"), 1)
            self.assertNotIn("boom", staged + output)
            git("commit", "-qm", "changes")
            result = cli("--base", base, "--head", "HEAD")
            self.assertIn("分区建模", result)
            self.assertNotIn("场馆内景与步行", result)
            self.assertIn("未发现文件差异", cli("--staged"))

    def test_source_footprint_tracks_duplicates_without_leaking_paths(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)

            def git(*args):
                return subprocess.check_output(["git", "-c", "user.name=Test", "-c",
                    "user.email=test@example.org", "-c", "commit.gpgSign=false", *args],
                    cwd=root, text=True).strip()

            def check(*args):
                return subprocess.check_output([sys.executable, "-I", SCRIPT, "--base", base, *args],
                                               cwd=root, text=True)

            git("init", "-q")
            data = b"m" * 1048576
            (root / "a.glb").write_bytes(data)
            git("add", ".")
            git("commit", "-qm", "base")
            base = git("rev-parse", "HEAD")
            (root / "a.glb").rename(root / "new name.glb")
            git("add", "-A")
            self.assertIn("总量未变", check("--staged"))
            (root / "private-model.glb").write_bytes(data)
            (root / "asset.webp").write_bytes(b"x" * 524288)
            git("add", "-A")
            staged = check("--staged")
            self.assertNotIn("private-model", staged)
            self.assertIn("+1.50 MiB", staged)
            self.assertIn("副本占 1.00 MiB", staged)
            git("commit", "-qm", "copies")
            self.assertIn("副本占 1.00 MiB", check("--head", "HEAD"))
            git("rm", "private-model.glb", "new name.glb", "asset.webp")
            self.assertIn("-1.00 MiB", check("--staged"))

    def test_arena_actions_and_all(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            git = lambda *args: subprocess.check_output(
                ["git", "-c", "user.name=Test", "-c", "user.email=test@example.org",
                 "-c", "commit.gpgSign=false", *args], cwd=root, text=True).strip()
            git("init", "-q")
            (root / "README.md").write_text("base", encoding="utf-8")
            git("add", "README.md")
            git("commit", "-qm", "base")
            base = git("rev-parse", "HEAD")
            for name in ("engine/scripts/qa/arena-views.mjs",
                         "src/campus/arena/indoor/model.py",
                         "engine/src/view/arena/court.ts"):
                path = root / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text("// arena", encoding="utf-8")
            git("add", ".")
            git("commit", "-qm", "arena")
            output = root / "outputs"
            env = {**os.environ, "GITHUB_OUTPUT": str(output)}
            cli = lambda *args: subprocess.check_output(
                [sys.executable, "-I", SCRIPT, *args], cwd=root, env=env, text=True)
            normal = cli("--base", base, "--head", "HEAD")
            self.assertIn("场馆内景与步行", normal)
            self.assertIn("持球和离馆后的连续性", normal)
            self.assertIn("计划检查", normal)
            cli("--base", base, "--head", "HEAD", "--actions")
            text = output.read_text(encoding="utf-8")
            for expected in ("web=true\n", "arena=true\n", "districts=false\n",
                             "all_districts=false\n", "rules=false\n"):
                self.assertIn(expected, text)
            self.assertEqual(text.count("\nEND_NOTE\n"), 1)
            output.unlink()
            cli("--base", base, "--head", "HEAD", "--actions", "--all")
            text = output.read_text(encoding="utf-8")
            for expected in ("web=true\n", "arena=true\n", "districts=true\n",
                             "all_districts=true\n", "rules=true\n"):
                self.assertIn(expected, text)


if __name__ == "__main__":
    unittest.main()
