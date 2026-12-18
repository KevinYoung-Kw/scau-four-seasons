# SPDX-License-Identifier: MIT
"""在仓库根目录按 Git 差异检查分区，或用 --all 检查当前工作区。
--list 只列命令。执行会运行工作区代码，请先审阅，PR 只用无密钥的隔离环境。
"""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys

ROOT = "src/districts/"
CAMPUS = "web/source/web/assets/campus.gz"
CHECKERS = ("tools/ci/check_districts.py", "tools/ci/test_districts.py")
# 固定十区与非标准入口。历史建筑区、嵩山和启林北补上 model.py 后也能自动检查。
DISTRICTS = (
    "center", "south", "history", "huashan", "songshan", "taishan",
    "qilin_north", "yanshan", "qilin_south", "chashan",
)
EXTRA_TESTS = {
    "center": ("library_test.py",),
    "taishan": ("shop_test.py", "zhiyuan_test.py"),
    "yanshan": ("check.py",),
}
# R78 的 package.py 汇总这些区的模型/status 与 fit.json 锚点；改其中任一区都应复测，
# 否则锚点或“待移除 ID”不一致只能等到整校/手动 --all 才暴露。
FACADE_DEPENDENCIES = ("south", "center", "taishan", "qilin_south")

# CI 没有 Blender：新的嵌套单楼贡献若只有 Blender 脚本，自动检查跑不了，必须显式
# 列出，摘要才不会把“未运行”写成通过。纯 Python 测试登记为 EXTRA_TESTS 的嵌套路径
# （zone/nested/test.py）即自动覆盖该嵌套目录；也可在 NESTED_COVERED 显式登记
# 已由区内注册入口覆盖的嵌套目录；其余嵌套目录按未覆盖处理。
# taishan/shop_super62 只被 shop_verify.py / facade78/assemble.py 的 Blender 调用读取，
# shop_test.py 不读它，故不能算已覆盖。
NESTED_MANUAL = ("history/jiaosan", "huashan/dorm_12_13", "taishan/shop_super62")
NESTED_COVERED = ()


def paths(*args, scope=(ROOT,)):
    data = subprocess.check_output(["git", *args, "--", *scope])
    return {os.fsdecode(p) for p in data.split(b"\0") if p}


def diff(*revisions, scope=(ROOT,)):
    # 把重命名拆成删、增，原区与新区都要检查。
    return paths("diff", "--name-only", "-z", "--no-renames", "--no-ext-diff",
                 "--no-textconv", "--end-of-options", *revisions, scope=scope)


def plan(base, head):
    changed = diff(base, head, scope=(ROOT, CAMPUS, *CHECKERS)) if base else set()
    inputs = {p.removeprefix(ROOT) for p in changed
              if p.startswith(ROOT) and p.lower().endswith((".py", ".json", ".json.gz"))}
    full = not base or bool(changed.intersection(CHECKERS))
    shared = full or any("/" not in p for p in inputs)
    touched = {p.split("/", 1)[0] for p in inputs if "/" in p}
    if CAMPUS in changed:  # 茶山的视点测试依赖网页地面掩码。
        touched.add("chashan")
    if not shared and not touched.intersection((*DISTRICTS, "facade78")):
        return []

    # --list 可查看历史提交。被删的入口仍要检查，不能因删除变绿。
    if base:
        entries = paths("ls-tree", "-rz", "--name-only", "--end-of-options", head) | changed

    def present(path):
        return ROOT + path in entries if base else Path(ROOT, path).is_file()

    # 只把登记的名字传给脚本，不按提交中的文件名发现可执行入口。
    models, tests = [], []
    for zone in DISTRICTS:
        if not shared and zone not in touched:
            continue
        if present(f"{zone}/model.py"):
            models.append(zone)
        for name in ("test_model.py", *EXTRA_TESTS.get(zone, ())):
            if present(f"{zone}/{name}"):
                tests.append((ROOT + zone + "/" + name,))

    # 芷园的几何检查复用南区的 Inspector。
    if not shared and "south/test_model.py" in inputs and "taishan" not in touched:
        if present("taishan/zhiyuan_test.py"):
            tests.append((ROOT + "taishan/zhiyuan_test.py",))
    if (full or "facade78" in touched or "scene.py" in inputs
            or touched.intersection(FACADE_DEPENDENCIES)) and present("facade78/package.py"):
        tests.append((ROOT + "facade78/package.py",))
    if models:  # scene.py 无参数会扫描整个目录，始终显式传区名。
        tests.insert(0, (ROOT + "scene.py", *models))
    return tests


def _safe(value):
    return "".join(ch if ch.isalnum() or ch in "._-/" else "?" for ch in str(value))[:48] or "?"


def extra_nested():
    """EXTRA_TESTS 里形如 zone/nested/test.py 的入口覆盖对应嵌套目录。"""
    covered = set()
    for zone, tests in EXTRA_TESTS.items():
        for name in tests:
            parts = name.split("/")
            if len(parts) >= 2:
                covered.add(zone + "/" + parts[0])
    return covered


def coverage(base, head):
    """返回 (manual, uncovered)：需人工的已知嵌套模块、未登记/未覆盖入口。"""
    if not base:
        return sorted(NESTED_MANUAL), []
    changed = diff(base, head, scope=(ROOT, CAMPUS, *CHECKERS))
    inputs = sorted({p.removeprefix(ROOT) for p in changed
                     if p.startswith(ROOT) and p.lower().endswith((".py", ".json", ".json.gz"))})
    manual, uncovered = set(), set()
    for rel in inputs:
        parts = rel.split("/")
        if len(parts) < 2:
            continue
        zone = parts[0]
        if zone not in DISTRICTS and zone != "facade78":
            uncovered.add(zone)
            continue
        if len(parts) >= 3:
            nested = zone + "/" + parts[1]
            covered = set(NESTED_COVERED) | extra_nested()
            if nested in NESTED_MANUAL:
                manual.add(nested)
            elif nested not in covered:
                uncovered.add(nested)
    return sorted(manual), sorted(uncovered)


def publish(ran, manual, uncovered):
    target = os.getenv("GITHUB_OUTPUT")
    if not target:
        return
    with open(target, "a", encoding="utf-8") as out:
        out.write(f"ran={ran}\n")
        out.write("manual=" + json.dumps(manual, ensure_ascii=False, separators=(",", ":")) + "\n")
        out.write("uncovered=" + json.dumps(uncovered, ensure_ascii=False, separators=(",", ":")) + "\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--base", help="基线提交 SHA")
    mode.add_argument("--all", action="store_true", help="检查当前工作区所有可用入口")
    parser.add_argument("--head", help="与 --base 搭配的目标提交，默认 HEAD")
    parser.add_argument("--list", action="store_true", help="只列出检查命令")
    args = parser.parse_args()
    if args.all and args.head:
        parser.error("--head 只与 --base 搭配使用")
    head = args.head or "HEAD"
    commands = plan(args.base, head)
    manual, uncovered = coverage(args.base, head)
    if not args.list:
        publish(len(commands), manual, uncovered)
    if manual:
        print("需人工复测的嵌套模块（Blender/本机）：" + "、".join(_safe(x) for x in manual))
    if uncovered:
        print("未登记/未自动覆盖的入口（不视为通过）：" + "、".join(_safe(x) for x in uncovered),
              file=sys.stderr)
    if not commands:
        print("跳过分区建模检查，未涉及已登记的可运行入口。")
        return 0
    if not args.list:
        if os.getenv("GITHUB_EVENT_NAME") == "pull_request_target":
            parser.error("禁止在 pull_request_target 中运行分区代码，请使用普通 pull_request")
        if args.base and diff(head, scope=(ROOT, CAMPUS)):
            parser.error("工作区的分区文件与 --head 不一致，请检出目标版本或使用 --list")

    print(f"分区建模检查共 {len(commands)} 项" + ("（仅列计划）" if args.list else ""), flush=True)
    for command in commands:
        # 禁用 Python 环境变量、第三方包和字节码缓存，保留同目录导入（R78 的 garden）。
        print("python3 -E -S -B", *command, flush=True)
        if not args.list:
            code = subprocess.run([sys.executable, "-E", "-S", "-B", *command]).returncode
            if code:
                print("分区检查失败", *command, file=sys.stderr)
                return code
    if not args.list:
        print("分区建模检查通过。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
