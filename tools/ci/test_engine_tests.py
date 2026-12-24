# SPDX-License-Identifier: MIT
"""Exercise engine test selection on disposable Git trees."""
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

SCRIPT = Path(__file__).with_name("engine_tests.py")


class EngineTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.git("init", "-q")
        self.git("config", "user.email", "test@example.invalid")
        self.git("config", "user.name", "Test")
        for name in ("a.test.ts", "b.test.ts", "helper.ts"):
            self.put("engine/tests/" + name, "export {}\n")
        self.put("engine/src/foo.ts", "export {}\n")
        self.base = self.commit("base")

    def git(self, *args):
        return subprocess.check_output(["git", *args], cwd=self.root, text=True).strip()

    def put(self, name, text="export {}\n"):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")

    def commit(self, message):
        self.git("add", "-A")
        self.git("commit", "-qm", message)
        return self.git("rev-parse", "HEAD")

    def run_selector(self, base=None, head="HEAD"):
        return subprocess.run(
            [sys.executable, "-I", str(SCRIPT), "--base", base or self.base, "--head", head],
            cwd=self.root, capture_output=True, text=True)

    def lines(self, result):
        self.assertEqual(result.returncode, 0, result.stderr)
        return result.stdout.splitlines()

    def test_added_modified_deleted_and_renamed(self):
        self.put("engine/tests/a.test.ts", "export const changed = true\n")
        (self.root / "engine/tests/b.test.ts").unlink()
        self.put("engine/tests/c.test.ts")
        self.put("engine/tests/d.test.ts")
        self.git("add", "engine/tests/d.test.ts")
        self.git("mv", "engine/tests/d.test.ts", "engine/tests/e.test.ts")
        self.put("engine/tests/README.md")
        self.put("engine/tests/sub/nested.test.ts")
        self.put("engine/tests/helper.ts", "export const helper = 1\n")
        self.put("engine/src/foo.test.ts")
        self.put("engine/src/bar.ts")
        head = self.commit("change tests")
        self.assertEqual(self.lines(self.run_selector(head=head)),
                         ["tests/a.test.ts", "tests/c.test.ts", "tests/e.test.ts"])

    def test_no_changed_tests_is_empty(self):
        self.put("engine/tests/helper.ts", "export const helper = 1\n")
        self.put("engine/src/bar.ts")
        self.put("docs/notes.md")
        head = self.commit("non-test change")
        self.assertEqual(self.lines(self.run_selector(head=head)), [])
        self.assertEqual(self.lines(self.run_selector(base=head, head=head)), [])

    def test_invalid_test_name_fails_instead_of_skipping(self):
        self.put("engine/tests/bad name.test.ts")
        head = self.commit("bad name")
        result = self.run_selector(head=head)
        self.assertEqual(result.returncode, 1)
        self.assertIn("不支持的引擎测试文件名", result.stderr)

    def test_invalid_revision_fails(self):
        result = self.run_selector(base="0" * 40)
        self.assertEqual(result.returncode, 1)
        self.assertIn("无法列出引擎测试", result.stderr)


if __name__ == "__main__":
    unittest.main()
