# SPDX-License-Identifier: MIT
"""验证维护者摘要对取消、失败、草稿与跳过组合的判断。"""
import json
import os
from pathlib import Path
import runpy
import subprocess
import sys
import tempfile
import unittest

SCRIPT = Path(__file__).with_name("report.py")
report = runpy.run_path(str(SCRIPT))


def job(result, **outputs):
    return {"result": result, "outputs": outputs}


class Summary(unittest.TestCase):
    def render(self, jobs, **opts):
        options = dict(draft=False, preview=False, event="pull_request", author_sha="")
        options.update(opts)
        return report["render"](jobs, **options)

    def test_cancelled_run_is_neutral_not_failure(self):
        # 与 PR #6 的 draft→ready 竞态同形：check 被取消，下游 skipped。
        jobs = {"check": job("cancelled"), "rules": job("skipped"),
                "districts": job("skipped"), "web": job("skipped"),
                "preview": job("skipped")}
        text, failed = self.render(jobs)
        self.assertFalse(failed)
        self.assertIn("运行已取消，以最新运行为准", text)
        self.assertIn("已取消（以最新运行为准）", text)
        self.assertNotIn("请处理检查异常", text)
        self.assertNotIn("请先查看这些作业", text)

    def test_real_failure_still_fails(self):
        jobs = {"check": job("failure"), "rules": job("skipped"),
                "districts": job("skipped"), "web": job("skipped")}
        text, failed = self.render(jobs)
        self.assertTrue(failed)
        self.assertIn("请处理检查异常", text)
        self.assertIn("源码", text)
        self.assertIn("前置检查未完成", text)

    def test_success_skipped_and_draft(self):
        checked = {"check": job("success", note="对比 `abc` → `def` · 2 个变动路径",
                                web="true", districts="false", rules="false"),
                   "rules": job("skipped"), "districts": job("skipped"),
                   "web": job("success", static="success", browser="success")}
        text, failed = self.render(checked)
        self.assertFalse(failed)
        self.assertIn("自动检查完成，待人工复核", text)
        self.assertIn("不涉及", text)
        self.assertIn("构建通过", text)
        self.assertIn("入口通过", text)
        pushed, _ = self.render(checked, event="push")
        self.assertIn("复测完成", pushed)
        draft_jobs = {"check": job("success", note="n", web="true", districts="true", rules="true"),
                      "rules": job("skipped"), "districts": job("skipped"),
                      "web": job("skipped")}
        draft, failed = self.render(draft_jobs, draft=True)
        self.assertFalse(failed)
        self.assertIn("草稿，等待作者", draft)
        self.assertIn("草稿，转为待审后运行", draft)

    def test_missing_flag_is_error(self):
        jobs = {"check": job("success", note="n", web="false", districts="false", rules="true"),
                "rules": job("skipped"), "districts": job("skipped"), "web": job("skipped")}
        text, failed = self.render(jobs)
        self.assertTrue(failed)
        self.assertIn("共建规则", text)
        self.assertIn("请处理检查异常", text)

    def test_preview_rows_and_cancelled_preview(self):
        jobs = {"check": job("success", note="n", web="false", districts="false", rules="false"),
                "rules": job("skipped"), "districts": job("skipped"), "web": job("skipped"),
                "preview": job("success")}
        text, failed = self.render(jobs, preview=True, event="workflow_dispatch")
        self.assertFalse(failed)
        self.assertIn("离线候选包", text)
        self.assertIn("复测完成", text)
        self.assertIn("已请求完整分区", text)
        cancelled = dict(jobs, preview=job("cancelled"))
        text, failed = self.render(cancelled, preview=True, event="workflow_dispatch")
        self.assertFalse(failed)
        self.assertIn("运行已取消", text)

    def test_districts_manual_only_not_called_pass(self):
        jobs = {"check": job("success", note="n", web="false", districts="true", rules="false"),
                "rules": job("skipped"),
                "districts": job("success", ran="0", manual='["history/jiaosan"]', uncovered="[]"),
                "web": job("skipped")}
        text, failed = self.render(jobs)
        self.assertFalse(failed)
        self.assertIn("未自动运行（需人工：`history/jiaosan`）", text)
        self.assertNotIn("| 分区建模 | 通过 |", text)
        self.assertIn("自动检查完成，待人工复核", text)

    def test_districts_ran_and_manual_is_pass_with_note(self):
        jobs = {"check": job("success", note="n", web="false", districts="true", rules="false"),
                "rules": job("skipped"),
                "districts": job("success", ran="2", manual='["huashan/dorm_12_13"]', uncovered="[]"),
                "web": job("skipped")}
        text, failed = self.render(jobs)
        self.assertFalse(failed)
        self.assertIn("通过 · 另有需人工：`huashan/dorm_12_13`", text)

    def test_districts_uncovered_is_error(self):
        jobs = {"check": job("success", note="n", web="false", districts="true", rules="false"),
                "rules": job("skipped"),
                "districts": job("success", ran="0", manual="[]",
                                 uncovered='["fake","history/other"]'),
                "web": job("skipped")}
        text, failed = self.render(jobs)
        self.assertTrue(failed)
        self.assertIn("未自动运行（未登记/未覆盖：`fake`、`history/other`）", text)
        self.assertIn("请处理检查异常", text)
        self.assertNotIn("| 分区建模 | 通过 |", text)

    def test_districts_uncovered_after_partial_run_is_error(self):
        jobs = {"check": job("success", note="n", web="false", districts="true", rules="false"),
                "rules": job("skipped"),
                "districts": job("success", ran="2", manual="[]", uncovered='["history/other"]'),
                "web": job("skipped")}
        text, failed = self.render(jobs)
        self.assertTrue(failed)
        self.assertIn("已运行已登记入口 · 未覆盖：`history/other`", text)

    def test_districts_zero_ran_is_error(self):
        jobs = {"check": job("success", note="n", web="false", districts="true", rules="false"),
                "rules": job("skipped"),
                "districts": job("success", ran="0", manual="[]", uncovered="[]"),
                "web": job("skipped")}
        text, failed = self.render(jobs)
        self.assertTrue(failed)
        self.assertIn("无已运行入口", text)
        self.assertNotIn("| 分区建模 | 通过 |", text)

    def test_districts_names_are_sanitized(self):
        jobs = {"check": job("success", note="n", web="false", districts="true", rules="false"),
                "rules": job("skipped"),
                "districts": job("success", ran="0", manual='["bad`name\\n## x"]', uncovered="[]"),
                "web": job("skipped")}
        text, failed = self.render(jobs)
        self.assertFalse(failed)
        self.assertNotIn("bad`name", text)
        self.assertNotIn("## x", text)
        self.assertIn("bad?name", text)

    def test_cli_writes_summary_and_exit_code(self):
        with tempfile.TemporaryDirectory() as tmp:
            summary = Path(tmp) / "summary.md"
            jobs = {"check": job("cancelled"), "rules": job("skipped"),
                    "districts": job("skipped"), "web": job("skipped")}
            env = {**os.environ, "RESULTS": json.dumps(jobs), "DRAFT": "false",
                   "PREVIEW": "false", "GITHUB_EVENT_NAME": "pull_request",
                   "AUTHOR_SHA": "8a0021fa160a337205c08f7b79a8381d802d3cb2",
                   "GITHUB_STEP_SUMMARY": str(summary)}
            result = subprocess.run([sys.executable, "-I", SCRIPT], env=env,
                                    capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            text = summary.read_text(encoding="utf-8")
            self.assertIn("运行已取消", text)
            self.assertIn("8a0021fa160a", text)
            self.assertNotIn("请处理检查异常", text)


if __name__ == "__main__":
    unittest.main()
