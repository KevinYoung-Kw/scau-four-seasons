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
CAMPUS = "src/campus/reference/campus.gz"
CHECKERS = ("tools/ci/check_districts.py", "tools/ci/test_districts.py")
# 固定十区与非标准入口。历史建筑区、嵩山和启林北补上 model.py 后也能自动检查。
DISTRICTS = (
    "center", "south", "history", "huashan", "songshan", "taishan",
    "qilin_north", "yanshan", "qilin_south", "chashan",
)
EXTRA_TESTS = {
    "huashan": ("precinct/check.py",),
    "center": ("library_test.py", "lakeside_test.py", "gymnasium_test.py", "archives_test.py"),
    "south": ("huarui_test.py", "ruting_test.py", "linfeng_test.py"),
    "qilin_south": ("dorm32_test.py", "dorm35_test.py", "dorm36_test.py"),
    "taishan": ("shop_test.py", "zhiyuan_test.py"),
    "yanshan": ("check.py", "tianhe_archives/check.py", "dorm8_test.py"),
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
NESTED_MANUAL = ("history/jiaosan", "huashan/dorm_12_13", "taishan/shop_super62",
                 "taishan/maker18", "taishan/eastpool", "taishan/express",
                 "taishan/weststand", "taishan/northfield", "taishan/zijing_east",
                 "yanshan/hospital")
NESTED_COVERED = ()


def paths(*args, scope=(ROOT,)):
    data = subprocess.check_output(["git", *args, "--", *scope])
    return {os.fsdecode(p) for p in data.split(b"\0") if p}


def diff(*revisions, scope=(ROOT,)):
    # 把重命名拆成删、增，原区与新区都要检查。
    return paths("diff", "--name-only", "-z", "--no-renames", "--no-ext-diff",
                 "--no-textconv", "--end-of-options", *revisions, scope=scope)


def plan(base, head, *, full=False):
    changed = diff(base, head, scope=(ROOT, CAMPUS, *CHECKERS)) if base else set()
    inputs = {p.removeprefix(ROOT) for p in changed
              if p.startswith(ROOT) and p.lower().endswith((".py", ".json", ".json.gz"))}
    full = full or not base or bool(changed.intersection(CHECKERS))
    shared = full or any("/" not in p for p in inputs)
    touched = {p.split("/", 1)[0] for p in inputs if "/" in p}
    if "integration80/zhuyuan.py" in inputs:
        # R80 replaces a center model in the Blender R79 assembly.
        touched.add("center")
    if CAMPUS in changed:  # 茶山的视点测试依赖地面掩码。
        touched.add("chashan")
    if not shared and not touched.intersection((*DISTRICTS, "facade78", "integration79")):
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
    if (shared or "integration79" in touched or touched.intersection(FACADE_DEPENDENCIES)):
        if present("integration79/check.py"):
            tests.append((ROOT + "integration79/check.py",))
    if models:  # scene.py 无参数会扫描整个目录，始终显式传区名。
        tests.insert(0, (ROOT + "scene.py", *models))
    return tests


def _safe(value):
    return "".join(ch if ch.isalnum() or ch in "._-/" else "?" for ch in str(value))[:48] or "?"


def extra_nested(available):
    """EXTRA_TESTS 里形如 zone/nested/test.py 的入口覆盖对应嵌套目录。"""
    covered = set()
    for zone, tests in EXTRA_TESTS.items():
        for name in tests:
            parts = name.split("/")
            if len(parts) >= 2 and zone in DISTRICTS and f"{zone}/{name}" in available:
                covered.add(zone + "/" + parts[0])
    return covered


def coverage(base, head):
    """返回 (manual, uncovered)：需人工的已知嵌套模块、未登记/未覆盖入口。"""
    if base:
        changed = diff(base, head)
        inputs = {p.removeprefix(ROOT) for p in changed if p.startswith(ROOT)}
        available = {p.removeprefix(ROOT) for p in
                     paths("ls-tree", "-rz", "--name-only", "--end-of-options", head)}
        manual = set()
    else:
        # 工作流或检查器变更也走 --all。扫描输入以发现遗漏，不执行未登记的脚本。
        available = {p.relative_to(ROOT).as_posix() for p in Path(ROOT).rglob("*") if p.is_file()}
        inputs = available
        manual = set(NESTED_MANUAL)
    covered = set(NESTED_COVERED) | extra_nested(available)
    uncovered, unchecked = set(), set()
    for rel in inputs:
        if not rel.lower().endswith((".py", ".json", ".json.gz")):
            continue
        parts = rel.split("/")
        if len(parts) < 2:
            continue
        zone = parts[0]
        if rel == "integration80/zhuyuan.py":
            manual.add(zone)
            if not {"center/test_model.py", "center/model.py", rel}.issubset(available):
                uncovered.add(zone)
            continue
        if zone == "integration79" and len(parts) == 2:
            manual.add(zone)
            if "integration79/check.py" not in available:
                uncovered.add(zone)
            continue
        if zone not in DISTRICTS and zone != "facade78":
            uncovered.add(zone)
            continue
        if base and len(parts) == 2:
            # 全量清单允许保留未开工区，本次直接改动的区必须单独核对。
            names = (("package.py",) if zone == "facade78" else
                     ("model.py", "test_model.py", *EXTRA_TESTS.get(zone, ())))
            if not any(f"{zone}/{name}" in available for name in names):
                unchecked.add((zone, parts[1]))
        if len(parts) >= 3:
            nested = zone + "/" + parts[1]
            if nested in NESTED_MANUAL:
                manual.add(nested)
            elif nested not in covered:
                uncovered.add(nested)
    for zone, name in unchecked:
        # 同区 Blender 投稿附带的进度记录随该投稿一起人工复核（如教三 #14）。
        if name == "status.json" and any(item.startswith(zone + "/") for item in manual):
            continue
        uncovered.add(zone)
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
    parser.add_argument("--base", help="基线提交 SHA，与 --all 同用时另核对本次改动的覆盖情况")
    parser.add_argument("--all", action="store_true", help="检查当前工作区所有可用入口")
    parser.add_argument("--head", help="与 --base 搭配的目标提交，默认 HEAD")
    parser.add_argument("--list", action="store_true", help="只列出检查命令")
    args = parser.parse_args()
    if not args.all and not args.base:
        parser.error("请指定 --all 或 --base")
    if args.all and args.head:
        parser.error("--all 检查当前工作区，不能指定 --head")
    head = args.head or "HEAD"
    commands = plan(args.base, head, full=args.all)
    manual, uncovered = coverage(args.base, head)
    if args.all and args.base:
        all_manual, all_uncovered = coverage(None, head)
        manual = sorted(set(manual) | set(all_manual))
        uncovered = sorted(set(uncovered) | set(all_uncovered))
    if manual:
        print("需人工复测的嵌套模块（Blender/本机）：" + "、".join(_safe(x) for x in manual))
    if uncovered:
        print("未登记/未自动覆盖的入口（不视为通过）：" + "、".join(_safe(x) for x in uncovered),
              file=sys.stderr)
    if not commands:
        if not args.list:
            publish(0, manual, uncovered)
        print("跳过分区建模检查，未涉及已登记的可运行入口。")
        return 0
    if not args.list:
        if os.getenv("GITHUB_EVENT_NAME") == "pull_request_target":
            parser.error("禁止在 pull_request_target 中运行分区代码，请使用普通 pull_request")
        if args.base and diff(head, scope=(ROOT, CAMPUS)):
            parser.error("工作区的分区文件与 --head 不一致，请检出目标版本或使用 --list")

    print(f"分区建模检查共 {len(commands)} 项" + ("（仅列计划）" if args.list else ""), flush=True)
    for ran, command in enumerate(commands, 1):
        # 禁用 Python 环境变量、第三方包和字节码缓存，保留同目录导入（R78 的 garden）。
        print("python3 -E -S -B", *command, flush=True)
        if not args.list:
            code = subprocess.run([sys.executable, "-E", "-S", "-B", *command]).returncode
            if code:
                publish(ran, manual, uncovered)
                print("分区检查失败", *command, file=sys.stderr)
                return code
    if not args.list:
        publish(len(commands), manual, uncovered)
        if uncovered:
            print("已执行的检查完成，仍有未覆盖的入口。")
        elif manual:
            print("已执行的检查通过，另有模块需要人工复测。")
        else:
            print("分区建模检查通过。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
