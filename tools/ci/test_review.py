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
        guides = self.plan("web/README.md", "web/CONTRIBUTING.md", "src/districts/taishan/README.md")
        self.assertFalse(guides["web"] or guides["rules"] or guides["districts"])
        self.assertEqual(set(guides["counts"]), {"说明与资料"})
        for item in ("web/复建.md", "web/qa/requirements-ci.txt", "web/source/web/assets/bark.webp",
                     "tools/ci/test_web_checkout.py", "tools/html-pack/pack.py", "wushan.py"):
            self.assertTrue(self.plan(item)["web"], item)

    def test_models_and_client(self):
        taishan = self.plan("src/districts/taishan/shop.py")
        self.assertTrue(taishan["districts"] and taishan["web"])
        self.assertFalse(taishan["all_districts"])
        self.assertTrue(self.plan("web/source/web/assets/campus.gz")["districts"])
        ride = self.plan("web/source/web/src/ride.js", "web/source/web/src/direct.js")
        self.assertTrue(ride["web"])
        self.assertFalse(ride["districts"])
        self.assertIn("路面与通行", ride["counts"])
        self.assertIn("资源加载", ride["counts"])

    def test_maintenance_and_manual_runs(self):
        for path in (".github/workflows/contributions.yml", ".agents/skills/wushan-maintain/SKILL.md",
                     "AGENTS.md", "tools/ci/check_contributions.py"):
            self.assertTrue(self.plan(path)["rules"])
        for result in (self.plan(full=True), self.plan(".github/workflows/contributions.yml")):
            self.assertTrue(all(result[key] for key in ("districts", "all_districts", "web", "rules")))
        self.assertTrue(self.plan(full=True)["arena"])
        self.assertFalse(self.plan(".github/workflows/contributions.yml")["arena"])

    def test_arena_paths_set_web_and_manual_hint(self):
        arena = (
            "tools/arena/check-arena-layer.mjs", "tools/arena/walk-campus-check.mjs",
            "tools/arena/bundle.mjs", "tools/arena/USAGE.md",
            "src/campus/arena/indoor/model.py", "src/campus/arena/indoor/README.md",
            "web/source/web/src/arena/app.js", "web/source/web/src/arena/walk.mjs",
            "web/source/web/arena-client.js", "web/source/web/arena-layer.gz",
            "web/source/web/arena-layer.json", "web/source/web/arena-lights.json",
            "web/source/web/arena-indoor.gz", "web/source/web/arena-shell.bin.gz",
            "web/source/web/pack_arena.py", "web/source/web/pack_arena_layer.py",
            "web/source/web/src/arena-link.js", "web/source/web/src/arena-surface.js",
        )
        for item in arena:
            result = self.plan(item)
            self.assertTrue(result["arena"] and result["web"], item)
            self.assertIn("场馆内景与步行", result["counts"])
            self.assertFalse(result["districts"], item)
        for item in ("web/README.md", "docs/arena/lobby.png", "web/source/web/src/ride.js",
                     "web/source/web/build_online.py", "src/districts/taishan/model.py",
                     "web/source/web/src/immersion.js", "tools/arena-not/check.mjs"):
            result = self.plan(item)
            self.assertFalse(result["arena"], item)
        hint = self.plan("tools/arena/walk-campus-check.mjs", full=False)
        note = review["brief"](hint, "0" * 40, "1" * 40)
        self.assertIn("arena 客户端打包", note)
        full_note = review["brief"](self.plan(full=True), "0" * 40, "1" * 40)
        self.assertIn("场馆内景与步行", full_note)

    def test_site_geometry_paths_set_web_and_manual_hint(self):
        site = (
            "tools/site-geometry/check.cjs", "tools/site-geometry/portal.cjs",
            "tools/site-geometry/layouts/xy.json", "tools/site-geometry/layouts/js.json",
            "tools/site-geometry/pack.py", "tools/site-geometry/browser.py",
            "web/source/web/site-base.gz", "web/source/web/site-xy.gz",
            "web/source/web/site-signs.webp", "web/source/web/site-assets.json",
            "web/source/web/src/site-walk.js",
            "web/source/web/tools/check_contacts.cjs",
        )
        for item in site:
            result = self.plan(item)
            self.assertTrue(result["site"] and result["web"], item)
            self.assertIn("站点几何与步行", result["counts"])
            self.assertFalse(result["districts"], item)
        for item in ("tools/site-geometry/README.md", "models/xiyuan/xiyuan_v11.py",
                     "web/README.md", "web/复建.md", "web/source/web/src/ride.js",
                     "src/districts/history/jiaosan/build.py"):
            self.assertFalse(self.plan(item)["site"], item)
        self.assertTrue(self.plan(full=True)["site"])
        note = review["brief"](self.plan("tools/site-geometry/check.cjs"), "0" * 40, "1" * 40)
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
            (root / "web").mkdir()
            (root / "web/pack.py").write_text("untracked", encoding="utf-8")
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
            for name in ("tools/arena/walk-campus-check.mjs",
                         "src/campus/arena/indoor/model.py",
                         "web/source/web/arena-client.js"):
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
            self.assertIn("arena 客户端打包", normal)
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
