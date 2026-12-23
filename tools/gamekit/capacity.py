# SPDX-License-Identifier: MIT
"""Count the assembled site by URL, including old downloads and retained versions."""
from __future__ import annotations

import argparse
from collections import Counter
import json
import os
from pathlib import Path
import re

# Published Pages limit is documented as 1 GB. Use decimal bytes for planning.
BUDGET = 1_000_000_000
MIB = 1 << 20


def folder(root):
    """Use payload bytes, not filesystem blocks, working copy metadata or Git pack sizes."""
    if root.is_symlink() or not root.is_dir():
        raise ValueError("请选择真实的站点目录")

    def fail(error):
        raise error

    sizes = {}
    for directory, dirs, files in os.walk(root, onerror=fail):
        path = Path(directory)
        if path == root:
            if ".git" in dirs:
                dirs.remove(".git")
            if ".git" in files:
                files.remove(".git")
        for item in dirs + files:
            if (path / item).is_symlink():
                raise ValueError("站点不能包含链接")
        for item in files:
            dest = path / item
            if not dest.is_file():
                raise ValueError("站点包含非常规文件")
            sizes[dest.relative_to(root).as_posix()] = dest.stat().st_size
    return sizes


def tree(data):
    """Only metadata from GitHub's recursive Git Trees response, never release blobs."""
    if not isinstance(data, dict) or data.get("truncated") is not False or not isinstance(data.get("tree"), list):
        raise ValueError("线上文件表缺失或被截断")
    if not re.fullmatch("[0-9a-f]{40}", data["sha"]):
        raise ValueError("无效的 Pages 基线")
    sizes = {}
    for row in data["tree"]:
        if row["type"] == "tree":
            continue
        name, size = row["path"], row["size"]
        if (not isinstance(name, str) or row["type"] != "blob" or row["mode"] not in ("100644", "100755")
                or type(size) is not int or size < 0 or not name or name in sizes
                or set(name.split("/")) & {"", ".", ".."}):
            raise ValueError("线上文件记录不完整、非法或重复")
        sizes[name] = size
    if not {"play.html", "index.html"} <= sizes.keys():
        raise ValueError("未取得完整官网入口")
    return sizes


def category(path):
    if path.endswith(".zip"):
        return "下载包"
    if path.startswith(("archive/", "data/")):
        return "历史存档"
    if path.startswith("campus/pages/"):
        return "地图分区"
    if path.startswith(("campus/flight/", "campus/overflight.")):
        return "传送画面"
    if path.startswith("models/"):
        return "模型与媒体"
    if path.startswith(("campus/", "maps/")):
        return "地图与接触数据"
    if path.startswith(("art/", "studies/")):
        return "图册与展览"
    return "入口、引擎与影集"


def distribution(sizes):
    result = Counter()
    for name, size in sizes.items():
        result[category(name)] += size
    return dict(result.most_common())


def measure(site, baseline=None):
    """Overlay by exact path. An absent older hash still consumes space until retired."""
    existing = baseline if baseline is not None else {}
    merged = {**existing, **site}
    total = sum(merged.values())
    report = dict(budget=BUDGET, files=len(site), bytes=sum(site.values()), projected=total,
                  headroom=BUDGET-total, categories=distribution(merged),
                  largest=sorted(merged.items(), key=lambda pair: (-pair[1], pair[0]))[:12])
    if baseline is not None:
        delta = {p: n-existing.get(p, 0) for p, n in site.items() if n != existing.get(p, 0)}
        report.update(existing=sum(existing.values()), additional=total-sum(existing.values()),
                      retained=sum(existing[k] for k in existing.keys()-site.keys()),
                      added=len(site.keys()-existing.keys()), growth=distribution(delta),
                      increases=sorted(((p, n) for p, n in delta.items() if n > 0),
                                       key=lambda pair: (-pair[1], pair[0]))[:12])
    return report


def markdown(result):
    # Only trusted labels, byte counts and fixed-format IDs enter Actions summaries.
    def mib(n):
        return f"{n/MIB:,.2f} MiB"

    def delta(n):
        if abs(n) < MIB/100:
            return f"{n:+,} B" if n else "0 B"
        return f"{n/MIB:+,.2f} MiB"

    r = result
    lines = ["### 官网容量", "", f"本次目录有 {r['files']:,} 个文件，共 {mib(r['bytes'])}。"]
    if "existing" in r:
        du = r["additional"]
        lines.append(f"按路径叠加到现站 {mib(r['existing'])}，新增 {r['added']} 个地址，"
                     f"净变化 {delta(du)}。未覆盖的旧路径继续计入。")
        lines.append(f"预计整站 {mib(r['projected'])}，按 1 GB 预算，余量 {mib(r['headroom'])}。")
    if "baseline" in r:
        lines.append(f'对照 gh-pages <code>{r["baseline"][:12]}</code>。')
    if "warning" in r:
        lines.append("**未取得完整线上基线。只列候选包大小，整站余量未知，请在完整 Pages 副本复核。**")
    if r["headroom"] < 0:
        lines.append("**超过 1 GB 预算。先检查旧版本和重复资源，复核实际发布目录。**")
    elif "warning" not in r and r["headroom"] < BUDGET // 10:
        lines.append("**余量不足 10%。下次合入前请复核复用、压缩与归档。**")
    elif "existing" not in r and "warning" not in r:
        lines.append(f'按 1 GB 预算，该目录余量 {mib(r["headroom"])}。')
    lines.extend(["", "| 内容 | 大小 | 本次变化 |", "| --- | ---: | ---: |"])
    for key in dict.fromkeys([*r["categories"], *r.get("growth", {})]):
        change = delta(r["growth"].get(key, 0)) if "growth" in r else "—"
        lines.append(f"| {key} | {mib(r['categories'].get(key, 0))} | {change} |")
    return "\n".join(lines)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--site", type=Path, required=True, help="实际站点目录或本次构建输出")
    baseline = cli.add_mutually_exclusive_group()
    baseline.add_argument("--pages", type=Path, help="对照现有 Pages 目录，预估合入后大小")
    baseline.add_argument("--tree", type=Path, help="对照 GitHub 递归 Git 树 JSON")
    cli.add_argument("--art", type=Path, help="同时叠加单独生成的美术库 web 目录")
    cli.add_argument("--report", type=Path, help="另存 JSON，含最大的文件和增长项")
    cli.add_argument("--check", action="store_true", help="发布前核对整站，超过预算时退出非零")
    args = cli.parse_args()
    try:
        current = folder(args.site)
        if not {"index.html", "play.html"} <= current.keys():
            raise ValueError("缺少首页或游戏入口")
        if args.art:
            current.update({"art/"+k: n for k, n in folder(args.art).items()})
        base = folder(args.pages) if args.pages else None
        if args.pages and not {"index.html", "play.html"} <= base.keys():
            raise ValueError("对照目录缺少官网入口")
        metadata = {}
        if args.tree:
            try:
                data = json.loads(args.tree.read_bytes())
                base = tree(data)
                metadata["baseline"] = data["sha"]
            except (OSError, ValueError, KeyError, TypeError):
                if args.check:
                    raise ValueError("无法核对完整的线上基线")
                metadata["warning"] = "incomplete baseline"
        report = {**measure(current, base), **metadata}
        print(markdown(report))
        if args.report:
            if any(args.report.resolve().is_relative_to(root.resolve()) for root in (args.site, args.pages, args.art) if root):
                raise ValueError("报告应存放在发布目录之外")
            with args.report.open("x", encoding="utf-8") as f:
                json.dump(report, f, ensure_ascii=False, indent=2)
                f.write("\n")
        if args.check and report["headroom"] < 0:
            cli.exit(1, "站点超出预算，请先核对后再发布\n")
    except (ValueError, OSError) as e:
        cli.exit(1, f"无法统计容量 — {e}\n")


if __name__ == "__main__":
    main()
