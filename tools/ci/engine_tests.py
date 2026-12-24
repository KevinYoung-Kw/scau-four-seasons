# SPDX-License-Identifier: MIT
"""List engine tests added or modified between two commits for CI to run.

Only top-level metrics under ``engine/tests/*.test.ts`` are unit tests. The
selection is validated before printing so the workflow can pass the paths to
Node without shell parsing; unsupported test names fail instead of being
silently skipped.
"""
import argparse
import os
import re
import subprocess
import sys

PREFIX = "engine/tests/"
SUFFIX = ".test.ts"
NAME = re.compile(r"[A-Za-z0-9_.-]+")


def git(*args):
    return subprocess.check_output(["git", *args])


def commit(ref):
    return git("rev-parse", "--verify", "--end-of-options", ref + "^{commit}").decode().strip()


def changed(base, head):
    raw = git("diff", "--name-only", "-z", "--no-renames", "--diff-filter=ACMR",
              "--no-ext-diff", "--no-textconv", "--end-of-options", base, head, "--", PREFIX)
    tests = []
    for item in raw.rstrip(b"\0").split(b"\0"):
        if not item:
            continue
        path = os.fsdecode(item)
        if not path.startswith(PREFIX) or "/" in path[len(PREFIX):] or not path.endswith(SUFFIX):
            continue
        rel = path[len(PREFIX):]
        if not NAME.fullmatch(rel[:-len(SUFFIX)]):
            raise ValueError("不支持的引擎测试文件名：" + ascii(rel))
        tests.append("tests/" + rel)
    return sorted(set(tests))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", required=True, help="可信合并基线")
    parser.add_argument("--head", default="HEAD", help="待检查提交")
    args = parser.parse_args()
    try:
        for path in changed(commit(args.base), commit(args.head)):
            print(path)
    except (OSError, ValueError, subprocess.CalledProcessError) as exc:
        print(f"无法列出引擎测试：{exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
