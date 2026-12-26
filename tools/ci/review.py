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


ART_SUFFIXES = (".blend", ".glb", ".gltf", ".obj", ".fbx", ".wsp", ".bin", ".gz", ".ktx2",
                ".png", ".jpg", ".jpeg", ".webp", ".exr", ".hdr", ".wav", ".ogg", ".mp3", ".mp4", ".zip")


def art_blobs(rev):
    """Only inspect object IDs from Git. Renaming a mesh does not add a second copy."""
    listing = git("ls-tree", "-rz", rev) if rev else git("ls-files", "-s", "-z")
    count = Counter()
    for row in listing.split(b"\0"):
        if not row:
            continue
        meta, name = row.split(b"\t", 1)
        # ls-tree returns <mode> blob <oid>, ls-files returns <mode> <oid> <stage>.
        fields = meta.split()
        mode, oid = fields[0], fields[2 if rev else 1]
        if mode in (b"100644", b"100755") and os.fsdecode(name).lower().endswith(ART_SUFFIXES):
            count[oid] += 1
    return count


def art_impact(base, head):
    before, after = art_blobs(base), art_blobs(head)
    changed = sorted(k for k in before.keys() | after.keys() if before[k] != after[k])
    if not changed:
        return "建模与媒体文件总量未变，未引入新的重复副本。"
    raw = subprocess.check_output(["git", "cat-file", "--batch-check=%(objectsize)"],
                                  input=b"".join(oid + b"\n" for oid in changed))
    sizes = dict(zip(changed, map(int, raw.splitlines())))
    net = sum(sizes[k] * (after[k] - before[k]) for k in changed)
    copies = sum(sizes[k] * max(0, after[k] - max(1, before[k])) for k in changed)
    note = f"建模与媒体文件按工作树路径净变化 {net/2**20:+,.2f} MiB。网页增量另按编译结果核算。"
    if copies:
        note += f" 新增的同内容副本占 {copies/2**20:,.2f} MiB，建议先查公共构件与现有引用。"
    return note


# Labels and instructions are ours. Never write PR text or raw filenames to Actions.
TIPS = {
    "维护规则": "确认检查没有绕过失败，查看权限、触发范围和测试反例。",
    "分区建模": "对照依据和同机位前后图，换角度看接地、遮挡、重复面和网格导出。",
    "模型与场景": "核对尺度、资产来源和可编辑性，说明试装范围与仍需下载的底本。",
    "路面与通行": "沿路线双向试骑，检查桥头、坡口、碰撞与车轮接地。",
    "引擎与运行时": "确认输入、物理、事件和回放一致。提交能复现改动的测试与操作步骤。",
    "玩法与创作": "用最小玩法包试装，检查来源、触发对象、撤销及与已有包的冲突。",
    "网页交互": "列出起点及操作，试键盘、触屏、旧链接和退出或复位。",
    "场馆内景与步行": "从广场步行入馆，检查内景、座椅、持球和离馆后的连续性。",
    "站点几何与步行": "检查地面接缝、门洞和步行路线，核对渲染与碰撞是否来自同一版地形。",
    "资源加载": "对比正常、断网、慢网恢复时的请求与字节，检查重试、离线和隐私。",
    "复建与发布": "从干净目录复建，核对版本、所需输入、校验值和许可。",
    "说明与资料": "核对链接、来源和进度，确认没有把试装写成已上线。",
    "其他": "确认新增文件的用途、归属和复测方式。",
}


def is_arena(path):
    return path.startswith(("src/campus/arena/", "engine/src/adapters/arena",
                            "engine/src/view/arena", "engine/content/venues/arena.",
                            "engine/public/models/arena.", "engine/tests/arena-",
                            "engine/scripts/qa/arena-", "engine/src/kernel/basketContacts."))


def is_site(path):
    return not path.lower().endswith((".md", ".rst")) and path.startswith((
        "src/campus/reference/", "tools/site_patch/", "engine/public/campus/",
        "engine/content/campus/", "engine/src/adapters/map", "engine/src/adapters/campus",
        "engine/src/adapters/road.", "engine/scripts/inspection/", "engine/tests/map-",
    ))


def terrain_scope(path):
    """Classify source, installed data and mechanics independently. Never import PR files."""
    if path.lower().endswith((".md", ".rst")):
        return False, False, False
    inputs = (path.startswith(("src/campus/terrain", "src/campus/reference/", "src/districts/",
                               "tools/site_patch/", "models/", "tools/gamekit/export_huashan.", "tools/gamekit/road_mesh.",
                               "tools/gamekit/huashan", "game/roads/"))
              and not path.lower().endswith((".jpg", ".png", ".jpeg", ".webp", ".gif", ".mp4")))
    installed = path.startswith(("engine/public/campus/", "engine/public/models/",
                                 "engine/content/authoring/", "engine/content/campus/",
                                 "engine/content/venues/grounds.", "engine/content/packs/campus."))
    runtime = path.startswith((
        "engine/src/content/landscape", "engine/src/content/compileAtlas", "engine/src/content/contact", "engine/src/content/site",
        "engine/src/content/surface", "engine/src/content/road", "engine/src/content/elevation",
        "engine/src/content/relief", "engine/src/content/streetFixtures", "engine/src/kernel/streetUpgrade",
        "engine/src/adapters/treeIdentity", "engine/scripts/inspection/library/tree-roots.",
        "engine/scripts/inspection/library/tree-stands.", "engine/tests/tree-stands.",
        "engine/src/content/cover", "engine/src/content/water", "engine/src/content/modelRegions",
        "engine/src/adapters/artSources", "engine/src/adapters/map", "engine/src/adapters/sitePlant", "engine/src/adapters/road",
        "engine/src/adapters/surface", "engine/src/adapters/campus", "engine/src/kernel/physics",
        "engine/src/view/campus", "engine/src/view/ground", "engine/src/view/joints",
        "engine/src/view/road", "engine/src/view/botany/", "engine/src/view/aprons",
        "engine/src/view/water", "engine/src/view/site", "engine/src/view/surface",
        "engine/src/view/gateApron", "engine/src/view/crossings", "engine/src/view/landing",
        "engine/scripts/inspection/districts/walk.", "engine/scripts/inspection/sitefit/", "engine/scripts/inspection/roadbed/",
        "engine/scripts/art/inventory.", "engine/scripts/inspection/library/catalog.",
        "engine/tests/art-inventory.", "engine/tests/transit.", "engine/src/view/flight",
        "engine/scripts/inspection/huashan/", "engine/scripts/inspection/hs40/", "engine/scripts/inspection/garden/",
        "engine/scripts/qa/path-driver.", "engine/tests/garage-overhead.", "engine/tests/footpath-assembly.",
        "engine/tests/botany.", "engine/tests/test_terrain_trial.", "engine/tests/test_flight_reuse.",
        "engine/tests/test_terrain_paths.", "engine/tests/test_flight_cache.", "engine/tests/tree-finishes.",
        "engine/tests/survey-road-support.", "engine/tests/shore-assembly.", "engine/tests/west-street.",
        "engine/tests/relief-restore.",
        "engine/scripts/inspection/entries/", "engine/scripts/inspection/ground",
        "engine/scripts/inspection/map-", "engine/scripts/inspection/joins.",
        "engine/scripts/qa/landing.", "engine/scripts/qa/terrain.", "engine/scripts/qa/routes.",
        "engine/src/systems/route.", "engine/src/systems/roadPlanner.",
        "engine/tests/zijing.", "engine/tests/taishan-express.", "engine/tests/pathing.", "engine/tests/fleet.",
        "engine/scripts/qa/bridges.", "engine/tests/map-", "engine/tests/site-",
        "engine/tests/road-", "engine/tests/garden-", "engine/tests/grounds.", "engine/tests/gate-",
        "engine/tests/water.", "engine/tests/surface-", "engine/tests/contact-",
    ))
    # A trial slope, shore or fixture edit can change the cooked world without
    # changing the raw Blender project. A picker-only edit is independent.
    if path.startswith("tools/terrain_survey/") and path.endswith((".py", ".json")):
        recipe = path.rsplit("/", 1)[-1].removeprefix("test_")
        runtime |= recipe.startswith(("street", "west_course.", "shore", "relief.", "game_relief.",
                                      "rebuild_world.", "grade_", "verges.", "soil_", "refine_soil.",
                                      "planting", "root_contacts.", "review_relief.", "claims."))
    return inputs, installed, runtime


def plan(entries, full=False):
    groups = Counter()
    web = districts = rules = arena = site = full
    all_districts = full
    terrain = inputs = art = full
    source_change = asset_change = False
    for _, path in entries:
        lower = path.lower()
        doc = lower.endswith((".md", ".rst"))
        tags = set()
        src, asset, logic = terrain_scope(path)
        source_change |= src
        asset_change |= asset
        self_test = path in ("tools/ci/terrain.py", "tools/ci/test_terrain.py", "tools/ci/review.py",
                             ".github/workflows/engine-qa.yml", ".github/workflows/contributions.yml")
        inputs |= src or self_test
        terrain |= asset or logic or self_test
        # Art previews read the compiled model, art cards and material recipes.
        # A shelf-only change should not re-run physics for every road.
        art |= asset or self_test or (not doc and path.startswith((
            "src/districts/", "engine/scripts/inspection/library/upstream.",
            "engine/scripts/inspection/library/part-", "engine/scripts/inspection/library/components.",
            "engine/scripts/inspection/library/impact.", "engine/scripts/inspection/library/assembly-impact.",
            "engine/scripts/inspection/library/build_parts.", "engine/scripts/inspection/library/part_cache.",
            "engine/scripts/inspection/library/tree-check.", "engine/scripts/inspection/library/tree_parts.",
            "engine/scripts/inspection/library/grove_blend.", "engine/tests/map-components.",
            "engine/tests/map-component-kit.", "engine/tests/test_tree_parts.", "engine/tests/test_part_cache.",
            "engine/scripts/inspection/hs40/", "tools/gamekit/export_huashan.", "tools/gamekit/huashan",
            "tools/gamekit/road_mesh.", "game/roads/",
            "engine/scripts/art/inventory.", "engine/scripts/inspection/library/shelf",
            "engine/scripts/inspection/library/preview-cache.",
            "engine/src/adapters/mapArt", "engine/src/adapters/artSources", "engine/src/adapters/surfaceDecks",
            "engine/src/content/landscape", "engine/src/view/botany/", "engine/src/view/aprons",
            "engine/src/view/roadSurfaces.", "engine/src/view/sitePaint.", "engine/src/view/flightPlate.",
            "engine/tests/map-art.", "engine/tests/art-inventory.",
        )))
        if is_arena(path):
            tags.add("场馆内景与步行")
            arena = True
        if is_site(path) or asset or logic:
            tags.add("站点几何与步行")
            site = True
        if path.startswith((".github/", ".agents/", "engine/.agents/", "tools/ci/")) or path == "AGENTS.md":
            tags.add("维护规则")
            rules = True
        if not doc and path.startswith("src/districts/"):
            tags.add("分区建模")
            districts |= lower.endswith((".py", ".json", ".json.gz"))
        elif not doc and path.startswith(("src/", "models/", "tools/preview_landmark.py")):
            tags.add("模型与场景")
        if not doc and path.startswith("engine/"):
            tags.add("引擎与运行时")
        if not doc and path.startswith(("game/", "tools/gamekit/", "engine/src/authoring/",
                                        "engine/src/content/", "engine/content/packs/")):
            tags.add("玩法与创作")
        if not doc and path.startswith(("tools/landing/", "engine/src/ui/", "engine/src/app/",
                                        "engine/src/view/", "tools/html-pack/", "tools/wushan-render/")):
            tags.add("网页交互")
        if not doc and (path.startswith(("tools/release/", "tools/gamekit/", "engine/scripts/build",
                                         "engine/scripts/site")) or path == "wushan.py"):
            tags.add("复建与发布")
        if not doc and path.startswith(("engine/", "tools/landing/")) and any(key in lower for key in
                ("stream", "site.mjs", "failure", "load", "cache", "manifest", "prewarm")):
            tags.add("资源加载")
        if not doc and path.startswith(("src/", "engine/")) and any(key in lower for key in
                ("road", "terrain", "pavement", "bridge", "zijing", "ride", "collision", "ground", "vehicle")):
            tags.add("路面与通行")
        if doc or path.startswith("docs/"):
            tags.add("说明与资料")
        groups.update(tags or {"其他"})
        # Match the delivery inputs, including non-code assets and removals.
        web |= (not doc and not path.startswith("engine/.agents/") and path.startswith(("engine/", "game/", "tools/gamekit/", "tools/landing/",
                                               "tools/html-pack/", "tools/wushan-render/", "src/districts/",
                                               "tools/release/model_budget.", "tools/release/test_model_budget."))
                or path in ("wushan.py", "tools/ci/test_launcher.py", "tools/ci/review.py",
                            ".github/workflows/engine-qa.yml", ".github/workflows/game-preview.yml",
                            ".github/workflows/contributions.yml"))
        if path == "src/campus/reference/campus.gz":
            all_districts = True
        if path in ("tools/ci/check_districts.py", "tools/ci/test_districts.py",
                    ".github/workflows/contributions.yml"):
            all_districts = True
    return dict(web=web or arena or site or terrain or art, art=art, arena=arena, site=site,
                terrain=terrain, ground_inputs=inputs, source_change=source_change, asset_change=asset_change,
                districts=districts or all_districts, all_districts=all_districts,
                rules=rules or inputs, counts=dict(groups), files=len(entries),
                removed=sum(kind == "D" for kind, _ in entries))


def brief(data, base, head):
    target = head[:12] if head else "暂存区"
    lines = [f'对比 `{base[:12]}` → `{target}` · {data["files"]} 个变动路径']
    if data.get("footprint"):
        lines.append(data["footprint"])
    if data["removed"]:
        lines.append(f'**其中 {data["removed"]} 条旧路径移除**。重命名计入移除和新增两侧，请确认引用仍有效。')
    if data["source_change"]:
        if data["asset_change"]:
            lines.append("**同时改动建模源与引擎资产。** 请按地块核对导出版本和来源，确认两边对应。")
        else:
            lines.append("**本次改了建模源，未检测到引擎地图资产改动。** 入口或地形检查只覆盖当前装配版，新增模型仍需回装验证。")
    if data["source_change"] or data["asset_change"]:
        lines.append("在引擎目录按本次基线生成试装清单。先核对旧址、新址与相邻接缝，试烘焙后附地面和通行证据。")
        lines.append(f"\n    node --import tsx scripts/inspection/library/impact.mjs local/impact --base={base}")
    lines.append("\n### 人工复核")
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
    if any(path.lower().endswith(ART_SUFFIXES) for _, path in entries):
        data["footprint"] = art_impact(base, head)
    note = brief(data, base, head)
    checks = ["源码"] + [name for key, name in (
        ("rules", "检查器自测"), ("districts", "分区"), ("web", "引擎构建与入口"),
        ("ground_inputs", "地形输入与回装工具"), ("terrain", "已装配地形与通行"), ("art", "美术来源与离线图册"),
        ("arena", "场馆内景与步行（arena）")
    ) if data[key]]
    print("## 五山共建 · 复核计划\n\n" + note + "\n\n计划检查 " + "、".join(checks) + "。尚未执行。")
    if args.actions:
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as out:
            for key in ("web", "arena", "districts", "all_districts", "rules", "terrain", "ground_inputs", "art"):
                print(f"{key}={json.dumps(data[key])}", file=out)
            print(f"base={base}", file=out)
            print(f"note<<END_NOTE\n{note}\nEND_NOTE", file=out)


if __name__ == "__main__":
    main()
