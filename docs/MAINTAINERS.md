# 五山共建，怎样看一份投稿

[给维护者的 AI Skill](../.agents/skills/wushan-maintain/SKILL.md) · [贡献指南](../CONTRIBUTING.md) · [Web 共建](../web/CONTRIBUTING.md) · [分区接口](../src/districts/CONTRACT.md) · [发布办法](../tools/release/USAGE.md)

**能说清改了什么、怎样看见、哪里还没测，就可以开始审。** 想改一栋楼、一段校道或一个玩法，都可以直接准备 PR。无需先认领，也不用先开 Issue。独立游戏和个人改编可以留在 Fork，欢迎到[五山作品展](showcase/README.md)分享。

## 给其他维护者的 AI Agent

仓库自带 [`$wushan-maintain`](../.agents/skills/wushan-maintain/SKILL.md)。在可信的仓库副本中使用。能发现仓库 Skill 的工具可直接调用，其他 Agent 可从 [AGENTS.md](../AGENTS.md) 读同一文件。无需作者的电脑、聊天记录或模型账号。

> 用 $wushan-maintain 只审我指定的投稿。先说值不值得合，再给出复现方法、证据和还缺什么。给我一页说明，先别动远端。

| 谁 | 交给下一位的内容 |
| --- | --- |
| 作者和自己的 Agent | 作者看过最后的差异，保留解决同一个问题的改动。写明目的、复现步骤、实测和待核项。可以先交草稿 |
| CI | 按文件范围跑可复现的检查，区分已测、未涉及和失败 |
| 维护者和自己的 Agent | 对着最新提交看证据，必要时自己复现，给出建议合入、需要修改或暂缓的理由 |
| 有权限的维护者 | 决定是否合入。发包、部署和整校渲染分别安排 |

请 Agent 找改进点，它就先交一份本地建议。多人或多个 Agent 讨论同一个问题，归到一份说明里。**没有得到相应授权时，Agent 不替人推送、开 PR、发评论、批准、合并或发布。** 要更新已有投稿，优先在原分支补改，先确认作者没有推来更新。

## 先看这四件事

1. **用户得到什么**　用一句话说清变化。标题可以写「泰山 · 7 栋 · 调整西入口台阶」或「五山 · 骑行 · 修正分享时刻」。
2. **从哪里复现**　写机位、地点、操作路线或最短命令。关联前一个 PR 时注明依赖，说明这次新增哪部分。
3. **证据够不够**　对照同一底本的前后差异，写明实测环境。没有跑过的项目标待测，截图和日志先去除隐私。
4. **有什么代价**　检查旧入口、其他片区、加载体积、依赖和许可。影响不清楚时，先缩小改动或请作者补证据。

**一份可读的审查示例**（虚构场景）

> **需要修改**。新入口从宿舍向外骑能通过，反向进门时前轮卡在台阶。
>
> 从西侧校道沿门廊中线慢骑进楼，比较修改前后的同一视角。分区生成通过，手机端未测。请补入口坡口和双向试骑结果，保留现有站点 ID。

## 自动检查管到哪里

在 PR 的 **Checks** 查看具体作业，进入本次 **Actions → 五山共建 → Summary** 看摘要。先核对投稿提交号。作者更新或目标分支变化后，旧结果只能作为对照。

| 触发场景 | 自动做什么 | 人再确认什么 |
| --- | --- | --- |
| 草稿 | 比较合并预览，只做静态检查 | 还缺哪些证据。转为待审会重跑 |
| 分区建模 | 按受影响的已登记入口生成模型并跑对应测试；Blender-only 嵌套贡献（教三、华山 12、13 栋、泰山 13 栋精装）标为“需人工”，未登记/未覆盖入口标为异常；核对网页网格 | 参考来源、估算、地坪、遮挡、同机位前后图和第二个角度 |
| Web、网页工具 | 四种页面构建、源码包复建、几何和碰撞样例、离线单文件 ≤100 MB 体积校验、Chromium 入口与错误状态 | 真实骑行、触屏手感、旧链接、断网和恢复后流量 |
| 综合体育馆（arena） | 改到 `tools/arena/**`、`src/campus/arena/**`、`web/source/web/src/arena*`、`arena-client.js`、`arena-*.gz`、`arena-*.json` 或 `pack_arena*.py` 时，随 Web 复测追加：客户端打包可复建且与提交一致、内景图层与灯光校验、校园侧步行路线 | 内景建模与 HD 外壳（Blender）、馆内浏览器实测、导览与练习效果 |
| 站点几何与步行（site-geometry） | 改到 `tools/site-geometry/**`（文档除外）、`web/source/web/site-*`、`web/source/web/src/site-walk.js` 或 `web/source/web/tools/check_contacts.cjs` 时，网页检查（`web-static`）运行 55 条站点路线与北门/门洞检查（该步骤对所有触发网页检查的改动都会运行） | 布局与生成器的 Blender/NumPy/Shapely 重算、`browser.py` 真实 WebGL 旅程、配准与素材许可 |
| 共建规则和工作流 | 规则自测，工作流变动按影响追加复测 | 权限有没有扩大，测试能否识别错误样例 |
| 合入 main | 对实际推送范围重新检查 | 记录合并提交和结果，决定何时发布 |

[五山共建](../.github/workflows/contributions.yml)也支持手动复测，文件差异对比第一父提交，完整测试覆盖共建规则、已登记的分区入口和 [Web QA](../.github/workflows/web-qa.yml)（含 arena 打包、图层灯光与校园步行检查，以及 site 路线与门洞检查；手动/合入 main 的完整复测也会运行；`walk-check.mjs`/`test-arena.mjs` 仍需本机浏览器，仍手工）。自动检查不会启动整校 Blender 渲染。素材许可、视觉质量、缺少测试入口的区域和未验证的设备仍要人看。出现合并冲突、等待 Fork 运行授权或没有本次结果时，按待核处理。

纯 Blender 的嵌套单楼（当前为 `history/jiaosan` 教三、`huashan/dorm_12_13` 华山 12、13 栋、`taishan/shop_super62` 泰山 13 栋精装——只被 Blender 的 `shop_verify.py`/`facade78/assemble.py` 读取，`shop_test.py` 不读它）无法在无 Blender 的 CI 中自动复建/校验，在 [`check_districts.py`](../tools/ci/check_districts.py) 的 `NESTED_MANUAL` 显式登记；摘要显示“需人工”，不会写成通过。纯 Python 嵌套测试登记为 `EXTRA_TESTS` 的 `zone/nested/test.py` 会自动覆盖该嵌套目录（从 `NESTED_MANUAL` 移除后生效）；`NESTED_COVERED` 用于显式列出由区内已登记入口覆盖的嵌套目录（当前为空）。新增嵌套目录若未登记（也未列入 `NESTED_COVERED` 或 `EXTRA_TESTS` 嵌套路径），或改了未登记分区，摘要显示“未登记/未覆盖”并标为“请处理检查异常”，需先补登记或按模块复建。仅改 `status.json` 这类没有模型/测试入口的元数据时，`ran=0` 且无 manual/uncovered 会显示“未运行（无已运行入口）”并标异常（fail-closed）；若某类元数据不应触发复测，需在 `review.py` 调整触发范围。

## 本地怎样复核

在仓库根目录用 Python 3.13。先看范围，这两条命令只读取暂存区。

```sh
python3 -I tools/ci/review.py --staged
python3 -I tools/ci/check_contributions.py
```

检查已经提交的分支，先确认本地 `origin/main` 是要比较的版本。合并预览则使用它的第一父提交作为基线。下面的 `--list` 只列出分区计划。

```sh
base=$(git merge-base origin/main HEAD)
python3 -I tools/ci/review.py --base "$base" --head HEAD
python3 -I tools/ci/check_contributions.py --base "$base" --head HEAD
python3 -I tools/ci/check_districts.py --base "$base" --head HEAD --list
```

实际生成模型会运行投稿代码。先读差异，在无凭据的隔离环境检出待审提交，再去掉 `--list`。本地全量检查用 `python3 -I tools/ci/check_districts.py --all`。独立地标、手工模型或没有入口的分区，按[模块复建](REBUILD.md#按模块共建)验证。

改到综合体育馆时，CI 会在 Web 复测中追加 `node tools/arena/check-arena-layer.mjs`、`node tools/arena/walk-campus-check.mjs` 和打包一致性检查；本机可单独运行它们。需要 Blender 外壳或馆内浏览器实测时按 [tools/arena/USAGE.md](../tools/arena/USAGE.md) 准备；`walk-check.mjs`、`test-arena.mjs` 不在自动检查内。

网页检查的 `web-static` 会运行 `node tools/site-geometry/check.cjs` 与 `node tools/site-geometry/portal.cjs`（只要触发网页检查就执行；改到 `tools/site-geometry/**` 非文档、`web/source/web/site-*`、`web/source/web/src/site-walk.js`、`web/source/web/tools/check_contacts.cjs` 会确保触发）。只改单楼来源（如 `models/xiyuan/**`、教三/华山脚本）本身不会触发网页检查；生成并替换 `site-*` 后再复测。布局/生成器的 Blender、NumPy、Shapely 重算和 `browser.py` 的真实 WebGL 旅程仍按 [tools/site-geometry/README.md](../tools/site-geometry/README.md) 在本机执行。

## 从源码到上线

- **模型**　Python 是生成步骤，`.blend` 是可编辑工程。脚本还需要对应输入和底本。可重建部分交脚本及必要数据。手工内容另附有权分发的工程、固定 Release、校验值和导入办法。片区试装与整校验收分开登记。
- **网页**　用当前代码运行 `python3 web/pack.py` 或 `python3 wushan.py web --checkout . --out 新目录`。改 Blender 后按[网格导出说明](../web/复建.md)更新相应网页数据。重新打包旧网格无法验证新模型。
- **交付**　在 Actions 的「五山共建」选择主分支手动运行，按需勾选「离线候选包」。检查通过后，可在该次运行的 Artifacts 下载离线网页、提交号和 SHA-256 清单，保留 3 天。发布要记录来源提交、校验值和上个可用版本。对外分别说明已合入、已发包和已上线，保留可回退的版本。CI 不持有部署密钥，不会自动修改站点。
