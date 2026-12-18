# SPDX-License-Identifier: MIT
"""只读列出五山共建改动的范围和复测提示。支持暂存区或两个 Git 提交。"""
import argparse
from collections import Counter
import json
import os
import subprocess


def git(*args):
    return subprocess.check_output(["git", *args])


def changes(base, head):
    """Include deletions and both sides of renames. Never load submitted modules."""
    def commit(ref):
        return git("rev-parse", "--verify", "--end-of-options", ref + "^{commit}").decode().strip()

    base = commit(base)
    head = commit(head) if head else None
    revisions = [base, head] if head else ["--cached", base]
    raw = git("diff", "--name-status", "-z", "--no-renames", "--no-ext-diff",
              "--no-textconv", *revisions, "--")
    fields = iter(raw.rstrip(b"\0").split(b"\0"))
    return base, head, [(kind.decode(), os.fsdecode(path)) for kind, path in zip(fields, fields)]


# Labels and instructions are ours. Never write PR text or raw filenames to Actions.
TIPS = {
    "维护规则": "确认检查没有绕过失败，查看权限、触发范围和测试反例。",
    "分区建模": "对照依据和同机位前后图，换角度看接地、遮挡、重复面和网格导出。",
    "模型与场景": "核对尺度、资产来源和可编辑性，说明试装范围与仍需下载的底本。",
    "路面与通行": "沿路线双向试骑，检查桥头、坡口、碰撞与车轮接地。",
    "网页交互": "列出起点及操作，试键盘、触屏、旧链接和退出或复位。",
    "场馆内景与步行": "对照入馆、馆内步行与返回位置；复核 arena 客户端打包、内景图层和灯光。",
    "站点几何与步行": "核对西园、教三、华山与体育馆北门的布局、步行路线和门洞；布局或生成器改动要同步重建 site-*。",
    "资源加载": "对比正常、断网、慢网恢复时的请求与字节，检查重试、离线和隐私。",
    "复建与发布": "从干净目录复建，核对版本、所需输入、校验值和许可。",
    "说明与资料": "核对链接、来源和进度，确认没有把试装写成已上线。",
    "其他": "确认新增文件的用途、归属和复测方式。",
}


def is_arena(path):
    """Arena, gym indoor client, and the generated web files they own."""
    return (path.startswith(("tools/arena/", "src/campus/arena/",
                             "web/source/web/src/arena/"))
            or path in ("web/source/web/arena-client.js",
                        "web/source/web/arena-lights.json",
                        "web/source/web/arena-layer.json",
                        "web/source/web/src/arena-link.js",
                        "web/source/web/src/arena-surface.js")
            or (path.startswith("web/source/web/arena-")
                and path.endswith((".gz", ".json")))
            or (path.startswith("web/source/web/pack_arena")
                and path.endswith(".py")))


def is_site(path):
    """Site-geometry layouts/generators and the web runtime inputs they drive."""
    lower = path.lower()
    return ((path.startswith("tools/site-geometry/")
             and not lower.endswith((".md", ".rst")))
            or path.startswith("web/source/web/site-")
            or path in ("web/source/web/src/site-walk.js",
                        "web/source/web/tools/check_contacts.cjs"))


def plan(entries, full=False):
    groups = Counter()
    web = districts = rules = arena = site = full
    all_districts = full
    for _, path in entries:
        lower = path.lower()
        doc = lower.endswith((".md", ".rst"))
        tags = set()
        if is_arena(path):
            tags.add("场馆内景与步行")
            arena = True
        if is_site(path):
            tags.add("站点几何与步行")
            site = True
        if path.startswith((".github/", ".agents/", "tools/ci/")) or path == "AGENTS.md":
            tags.add("维护规则")
            rules = True
        if not doc and path.startswith("src/districts/"):
            tags.add("分区建模")
            districts |= lower.endswith((".py", ".json", ".json.gz"))
        elif not doc and path.startswith(("src/", "models/", "tools/preview_landmark.py")):
            tags.add("模型与场景")
        if not doc and path.startswith(("web/", "tools/html-pack/", "tools/wushan-render/")):
            tags.add("网页交互")
        if path.startswith("tools/release/") or path in ("wushan.py", "web/pack.py"):
            tags.add("复建与发布")
        if not doc and path.startswith("web/") and any(key in lower for key in
                ("build_online", "direct.js", "failure", "load", "cache", "manifest")):
            tags.add("资源加载")
        if not doc and path.startswith(("src/", "web/")) and any(key in lower for key in
                ("road", "terrain", "pavement", "bridge", "zijing", "ride", "collision", "ground")):
            tags.add("路面与通行")
        if doc or path.startswith("docs/"):
            tags.add("说明与资料")
        groups.update(tags or {"其他"})
        # Match the delivery inputs, including non-code assets and removals.
        web |= (path.startswith(("web/", "tools/html-pack/", "tools/wushan-render/"))
                and path not in ("web/README.md", "web/CONTRIBUTING.md")
                or (path.startswith("src/districts/") and not doc)
                or path in ("wushan.py", "tools/ci/test_web_checkout.py",
                            ".github/workflows/web-qa.yml", ".github/workflows/contributions.yml"))
        if path == "web/source/web/assets/campus.gz":
            districts = True
        if path in ("tools/ci/check_districts.py", "tools/ci/test_districts.py",
                    ".github/workflows/contributions.yml"):
            all_districts = True
    return dict(web=web or arena or site, arena=arena, site=site,
                districts=districts or all_districts, all_districts=all_districts,
                rules=rules, counts=dict(groups), files=len(entries),
                removed=sum(kind == "D" for kind, _ in entries))


def brief(data, base, head):
    target = head[:12] if head else "暂存区"
    lines = [f'对比 `{base[:12]}` → `{target}` · {data["files"]} 个变动路径']
    if data["removed"]:
        lines.append(f'**其中 {data["removed"]} 条旧路径移除**。重命名计入移除和新增两侧，请确认引用仍有效。')
    lines.append("\n### 人工复核" if data["removed"] else "### 人工复核")
    for label, hint in TIPS.items():
        if label in data["counts"]:
            lines.append(f'- **{label}**　{hint}')
    if data["arena"] and "场馆内景与步行" not in data["counts"]:
        lines.append(f'- **场馆内景与步行**　{TIPS["场馆内景与步行"]}')
    if data["site"] and "站点几何与步行" not in data["counts"]:
        lines.append(f'- **站点几何与步行**　{TIPS["站点几何与步行"]}')
    if not data["files"]:
        lines.append("未发现文件差异，请核对比较范围。")
    return lines[0] + "\n\n" + "\n".join(lines[1:])


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--base", default="HEAD")
    group = ap.add_mutually_exclusive_group(required=True)
    group.add_argument("--head")
    group.add_argument("--staged", action="store_true")
    ap.add_argument("--all", action="store_true", help="计划运行完整测试")
    ap.add_argument("--actions", action="store_true", help="向当前 Actions 步骤输出检查范围")
    args = ap.parse_args()
    base, head, entries = changes(args.base, args.head)
    data = plan(entries, args.all)
    note = brief(data, base, head)
    checks = ["源码"] + [name for key, name in (
        ("rules", "检查器自测"), ("districts", "分区"), ("web", "Web 构建与入口"),
        ("arena", "场馆内景与步行（arena）")
    ) if data[key]]
    print("## 五山共建 · 复核计划\n\n" + note + "\n\n计划检查 " + "、".join(checks) + "。尚未执行。")
    if args.actions:
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as out:
            for key in ("web", "arena", "districts", "all_districts", "rules"):
                print(f"{key}={json.dumps(data[key])}", file=out)
            print(f"base={base}", file=out)
            print(f"note<<END_NOTE\n{note}\nEND_NOTE", file=out)


if __name__ == "__main__":
    main()
