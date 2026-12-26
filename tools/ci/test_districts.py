# SPDX-License-Identifier: MIT
"""用临时 Git 树验证分区检查，运行 python3 -I tools/ci/test_districts.py -v。"""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

CHECK = Path(__file__).with_name("check_districts.py")


class DistrictChecks(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.git("init", "-q")
        self.src = self.root / "src/districts"
        self.put("scene.py", "import sys\nassert sys.argv[1:]\nprint('ran scene')")
        for zone in ("center", "south", "taishan", "yanshan"):
            self.put(zone + "/model.py")
            self.put(zone + ("/check.py" if zone == "yanshan" else "/test_model.py"))
        for test in ("center/library_test", "taishan/zhiyuan_test", "taishan/shop_test",
                     "facade78/package"):
            self.put(test + ".py")
        self.put("south/input.json", "{}")
        self.base = self.tree()

    def git(self, *args):
        return subprocess.check_output(["git", *args], cwd=self.root, text=True).strip()

    def put(self, name, text="pass"):
        path = self.src / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")

    def tree(self):
        self.git("add", "-A")
        return self.git("write-tree")

    def check(self, *args, code=0, head=None, **env):
        mode = [] if "--all" in args else ["--base", self.base, "--head", head or self.tree()]
        result = subprocess.run([sys.executable, "-I", CHECK, *mode, *args],
                                cwd=self.root, capture_output=True, text=True, env={**os.environ, **env})
        self.assertEqual(result.returncode, code, result.stdout + result.stderr)
        return result.stdout + result.stderr

    def test_skips_docs_unrelated_unknown_and_unbuilt(self):
        for name in ("center/evidence.md", "songshan/frontage.partial.py", "history/status.json",
                     "fake/model.py", "fake/test_model.py", "facade78/README.md"):
            self.put(name)
        (self.root / "README.md").write_text("other files")
        out = self.check()
        self.assertIn("跳过", out)
        self.assertNotIn("scene.py", out)

    def test_only_registered_entry_points_and_no_execution_in_list(self):
        self.put("taishan/shop_super62/glyph62.json.gz")
        self.put("taishan/other_test.py", "raise SystemExit(9)")
        self.put("taishan/odd\nname.py", "raise SystemExit(10)")
        out = self.check("--list")
        self.assertNotIn("ran scene", out)
        self.assertIn("scene.py taishan\n", out)
        self.assertNotIn("other_test", out)
        self.assertNotIn("south", out)
        for name in ("test_model", "shop_test", "zhiyuan_test"):
            self.assertEqual(out.count(f"taishan/{name}.py"), 1)
        self.assertIn("ran scene", self.check())

    def test_shared_collector_and_new_district(self):
        self.put("scene.py", "pass")
        self.put("qilin_north/model.py")
        out = self.check("--list")
        self.assertIn("scene.py center south taishan qilin_north yanshan\n", out)
        for name in ("center/library_test.py", "yanshan/check.py", "facade78/package.py"):
            self.assertIn(name, out)
        self.assertNotIn("qilin_north/test_model.py", out)

    def test_all_reads_worktree_and_checker_change_selects_all(self):
        checker = self.root / "tools/ci/check_districts.py"
        checker.parent.mkdir(parents=True)
        checker.write_text("pass")
        out = self.check("--list", GITHUB_EVENT_NAME="push")
        self.assertIn("scene.py center south taishan yanshan", out)
        self.assertIn("facade78/package.py", out)
        self.put("history/model.py")
        out = self.check("--all", GITHUB_EVENT_NAME="workflow_dispatch")
        self.assertIn("scene.py center south history taishan yanshan", out)
        self.assertIn("ran scene", out)

    def outputs(self, *args, **env):
        path = self.root / "outputs"
        if path.exists():
            path.unlink()
        out = self.check(*args, GITHUB_OUTPUT=str(path), **env)
        values = dict(line.split("=", 1) for line in path.read_text(encoding="utf-8").splitlines()
                      if "=" in line)
        return out, values

    def test_nested_blender_modules_reported_manual_not_pass(self):
        self.put("history/jiaosan/build.py")
        out, values = self.outputs()
        self.assertIn("跳过", out)
        self.assertIn("需人工复测", out)
        self.assertIn("history/jiaosan", out)
        self.assertEqual(values["ran"], "0")
        self.assertEqual(json.loads(values["manual"]), ["history/jiaosan"])
        self.assertEqual(json.loads(values["uncovered"]), [])
        self.put("huashan/model.py")
        self.put("huashan/test_model.py")
        self.put("huashan/dorm_12_13/check.py")
        self.put("taishan/shop_super62/checkout62.py")
        for name in ("maker18", "eastpool", "express", "weststand", "northfield"):
            self.put("taishan/" + name + "/build.py", "raise SystemExit(9)")
        out, values = self.outputs()
        self.assertIn("huashan/test_model.py", out)
        self.assertIn("需人工复测", out)
        self.assertEqual(json.loads(values["manual"]),
                         ["history/jiaosan", "huashan/dorm_12_13", "taishan/eastpool",
                          "taishan/express", "taishan/maker18", "taishan/northfield",
                          "taishan/shop_super62", "taishan/weststand"])
        self.assertEqual(json.loads(values["uncovered"]), [])
        self.assertGreater(int(values["ran"]), 0)

    def test_yanshan_check_does_not_cover_hospital_blender_model(self):
        self.put("yanshan/hospital/build.py", "raise SystemExit(9)")
        self.put("yanshan/hospital/check.py", "raise SystemExit(9)")
        self.put("yanshan/status.json", "{}")
        out, values = self.outputs()
        self.assertIn("scene.py yanshan", out)
        self.assertIn("yanshan/check.py", out)
        self.assertEqual(json.loads(values["manual"]), ["yanshan/hospital"])
        self.assertEqual(json.loads(values["uncovered"]), [])

    def test_nested_python_extra_test_covers_nested_dir(self):
        # 把测试登记为 EXTRA_TESTS 的嵌套路径 zone/nested/test.py，coverage 应视为已覆盖；
        # 用临时复制的 checker 替换登记表，避免改仓库里的真实登记。
        checker = self.root / "tools/ci/check_districts.py"
        checker.parent.mkdir(parents=True, exist_ok=True)
        source = CHECK.read_text(encoding="utf-8")
        old = '"taishan": ("shop_test.py", "zhiyuan_test.py"),'
        assert old in source
        checker.write_text(source.replace(
            old, '"taishan": ("shop_test.py", "zhiyuan_test.py", "shop_extra/unit_test.py"),'),
            encoding="utf-8")
        self.put("taishan/shop_extra/unit_test.py")
        self.put("taishan/shop_extra/extra.py")
        out_path = self.root / "outputs"
        result = subprocess.run([sys.executable, "-I", "tools/ci/check_districts.py",
                                 "--base", self.base, "--head", self.tree()],
                                cwd=self.root, capture_output=True, text=True,
                                env={**os.environ, "GITHUB_OUTPUT": str(out_path)})
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        values = dict(line.split("=", 1) for line in out_path.read_text(encoding="utf-8").splitlines()
                      if "=" in line)
        self.assertIn("taishan/shop_extra/unit_test.py", result.stdout)
        self.assertEqual(json.loads(values["manual"]), [])
        self.assertEqual(json.loads(values["uncovered"]), [])
        self.assertGreater(int(values["ran"]), 0)

        # 声明仍在，测试文件缺失时不能用同区成功入口冒充覆盖。
        out_path.unlink()
        (self.src / "taishan/shop_extra/unit_test.py").unlink()
        result = subprocess.run([sys.executable, "-I", checker, "--base", self.base,
                                 "--head", self.tree()], cwd=self.root,
                                capture_output=True, text=True,
                                env={**os.environ, "GITHUB_OUTPUT": str(out_path)})
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        values = dict(line.split("=", 1) for line in out_path.read_text().splitlines())
        self.assertEqual(json.loads(values["uncovered"]), ["taishan/shop_extra"])

    def test_all_reports_unknown_modules_without_running_them(self):
        self.put("center/new_single/build.py", "raise SystemExit(9)")
        self.put("new_zone/model.py", "raise SystemExit(10)")
        self.put("history/docs/notes.md")
        out, values = self.outputs("--all", GITHUB_EVENT_NAME="pull_request")
        self.assertEqual(json.loads(values["uncovered"]), ["center/new_single", "new_zone"])
        self.assertNotIn("build.py", out)
        self.assertNotIn("new_zone/model.py", out)
        self.assertGreater(int(values["ran"]), 0)

    def test_unbuilt_zones_cannot_borrow_results_from_another_zone(self):
        self.put("center/test_model.py", "print('ok')")
        self.put("songshan/frontage.partial.py")
        self.put("history/status.json", "{}")
        _, values = self.outputs()
        self.assertGreater(int(values["ran"]), 0)
        self.assertEqual(json.loads(values["uncovered"]), ["history", "songshan"])

    def test_manual_module_can_include_its_own_status(self):
        self.put("history/jiaosan/build.py")
        self.put("history/status.json", "{}")
        _, values = self.outputs()
        self.assertEqual(values["ran"], "0")
        self.assertEqual(json.loads(values["manual"]), ["history/jiaosan"])
        self.assertEqual(json.loads(values["uncovered"]), [])
        self.put("history/other.py")
        _, values = self.outputs()
        self.assertEqual(json.loads(values["uncovered"]), ["history"])

    def commit_fixture(self):
        self.git("add", "-A")
        self.git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
                 "-c", "commit.gpgsign=false", "commit", "-qm", "fixture")

    def test_all_with_base_includes_deleted_entry(self):
        (self.src / "south/test_model.py").unlink()
        self.commit_fixture()
        out = self.check("--all", "--base", self.base, code=2)
        self.assertIn("分区检查失败", out)
        self.assertIn("south/test_model.py", out)

    def test_all_with_base_preserves_changed_unbuilt_zone(self):
        self.put("history/status.json", "{}")
        self.commit_fixture()
        out, values = self.outputs("--all", "--base", self.base)
        self.assertIn("scene.py center south taishan yanshan", out)
        self.assertIn("history/jiaosan", json.loads(values["manual"]))
        self.assertEqual(json.loads(values["uncovered"]), ["history"])

    def test_unregistered_zone_and_unknown_nested_are_uncovered(self):
        self.put("history/other/build.py")
        self.put("fake/model.py")
        out, values = self.outputs()
        self.assertEqual(json.loads(values["uncovered"]), ["fake", "history/other"])
        self.assertEqual(values["ran"], "0")
        self.assertIn("未登记/未自动覆盖", out)
        self.assertIn("不视为通过", out)

    def test_all_reports_manual_modules_without_uncovered(self):
        out, values = self.outputs("--all", GITHUB_EVENT_NAME="workflow_dispatch")
        self.assertEqual(json.loads(values["manual"]),
                         ["history/jiaosan", "huashan/dorm_12_13", "taishan/eastpool",
                          "taishan/express", "taishan/maker18", "taishan/northfield",
                          "taishan/shop_super62", "taishan/weststand", "taishan/zijing_east",
                          "yanshan/hospital"])
        self.assertEqual(json.loads(values["uncovered"]), [])
        self.assertGreater(int(values["ran"]), 0)

    def test_list_does_not_write_outputs(self):
        self.put("history/jiaosan/build.py")
        path = self.root / "outputs"
        self.check("--list", GITHUB_OUTPUT=str(path))
        self.assertFalse(path.exists())

    def test_campus_mask_only_checks_chashan(self):
        self.put("chashan/model.py")
        self.put("chashan/test_model.py")
        self.base = self.tree()
        campus = self.root / "src/campus/reference/campus.gz"
        campus.parent.mkdir(parents=True)
        campus.write_bytes(b"test")
        out = self.check()
        self.assertIn("scene.py chashan\n", out)
        self.assertIn("chashan/test_model.py", out)

    def test_rename_checks_both_districts(self):
        (self.src / "south/input.json").rename(self.src / "yanshan/input.json")
        out = self.check()
        self.assertIn("scene.py south yanshan\n", out)
        self.assertIn("yanshan/check.py", out)

    def test_r79_runs_ledger_and_flags_blender(self):
        self.put("integration79/check.py")
        self.put("integration79/assemble.py", "raise SystemExit(9)")
        self.put("qilin_south/dorm35_test.py")
        out, values = self.outputs(GITHUB_EVENT_NAME="pull_request")
        self.assertIn("integration79/check.py", out)
        self.assertIn("qilin_south/dorm35_test.py", out)
        self.assertEqual(json.loads(values["manual"]), ["integration79"])
        self.assertEqual(json.loads(values["uncovered"]), [])

    def test_r80_tests_center_but_keeps_assembly_manual(self):
        self.put("integration80/zhuyuan.py", "raise SystemExit(9)")
        out, values = self.outputs(GITHUB_EVENT_NAME="pull_request")
        self.assertIn("scene.py center", out)
        self.assertIn("center/test_model.py", out)
        self.assertEqual(json.loads(values["manual"]), ["integration80"])
        self.assertEqual(json.loads(values["uncovered"]), [])
        self.put("integration80/unknown.py", "raise SystemExit(9)")
        _, values = self.outputs(GITHUB_EVENT_NAME="pull_request")
        self.assertIn("integration80", json.loads(values["uncovered"]))

    def test_only_r78(self):
        self.put("facade78/fit.json")
        out = self.check()
        self.assertIn("facade78/package.py", out)
        self.assertNotIn("scene.py", out)

    def test_r78_package_runs_when_its_zones_change(self):
        # package.py 汇总 south/center/taishan/qilin_south 与 addon 的锚点/移除 ID。
        self.put("taishan/model.py", "changed")
        out = self.check("--list")
        self.assertIn("facade78/package.py", out)

    def test_r78_package_not_run_for_unrelated_district(self):
        self.put("chashan/model.py")
        self.put("chashan/test_model.py")
        out = self.check("--list")
        self.assertIn("scene.py chashan\n", out)
        self.assertNotIn("facade78/package.py", out)

    def test_deleted_test_and_cross_district_import(self):
        (self.src / "south/test_model.py").unlink()
        out = self.check("--list")
        self.assertIn("south/test_model.py", out)
        self.assertIn("taishan/zhiyuan_test.py", out)
        self.assertIn("分区检查失败", self.check(code=2))

    def test_publishes_actual_attempts_after_early_failure(self):
        self.put("scene.py", "raise SystemExit(17)")
        out, values = self.outputs("--all", code=17)
        self.assertEqual(values["ran"], "1")
        self.assertNotIn("center/test_model.py", out)

    def test_partial_success_has_no_blanket_pass(self):
        self.put("center/new_single/build.py")
        out, _ = self.outputs()
        self.assertNotIn("分区建模检查通过", out)
        self.assertIn("仍有未覆盖", out)

    def test_failure_preserves_exit_code(self):
        self.put("center/test_model.py", "raise SystemExit(17)")
        self.assertIn("分区检查失败", self.check(code=17))

    def test_rejects_privileged_event_or_wrong_checkout(self):
        self.put("center/model.py", "changed")
        out = self.check(code=2, GITHUB_ACTIONS="true", GITHUB_EVENT_NAME="pull_request_target")
        self.assertNotIn("ran scene", out)
        self.assertIn("普通 pull_request", out)
        head = self.tree()
        self.put("center/model.py", "different")
        self.assertIn("不一致", self.check(head=head, code=2))


if __name__ == "__main__":
    unittest.main()
