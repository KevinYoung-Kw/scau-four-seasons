# 五山共建，怎样看一份投稿

[给维护者的 AI Skill](../.agents/skills/wushan-maintain/SKILL.md) · [贡献指南](../CONTRIBUTING.md) · [引擎](../engine/) · [玩法开发](../game/) · [分区接口](../src/districts/CONTRACT.md) · [发布办法](../tools/release/USAGE.md)

**能说清改了什么、怎样看见、哪里还没测，就可以开始审。** 想改一栋楼、一段校道或一个玩法，都可以直接准备 PR。无需先认领，也不用先开 Issue。独立游戏和个人改编可以留在 Fork，欢迎到[五山作品展](showcase/README.md)分享。

涉及引擎、玩法和工具时，按[复用清单](REUSE.md)检查有无现成入口。共用能力缺失请[提特性 Issue](https://github.com/KevinYoung-Kw/scau-four-seasons/issues/new?template=engine.yml)或关联已有讨论，复测新旧调用方。现有能力够用时直接评审 PR。

## 给其他维护者的 AI Agent

仓库自带 [`$wushan-maintain`](../.agents/skills/wushan-maintain/SKILL.md)。在可信的仓库副本中使用。能发现仓库 Skill 的工具可直接调用，其他 Agent 可从 [AGENTS.md](../AGENTS.md) 读同一文件。无需作者的电脑、聊天记录或模型账号。

每次合入前核对[玩法声明](../CONTRIBUTING.md#玩法声明)，包括模型投稿附带的演示。由负责合入的 Agent 按[统一流程](../.agents/skills/wushan-maintain/SKILL.md#逐项接入声明的玩法)接入并复测。可以分开列出已入库的资产、主游戏可玩的行为和待发布的内容。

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
| 引擎、玩法和首页 | [Engine QA](../.github/workflows/engine-qa.yml) 做类型检查、指定无画面测试、本次新增或修改的引擎测试（`engine/tests/*.test.ts`）、整站编译和完整性检查。浏览器实测桌面与模拟触屏的首页、影集、手记、地点搜索和游戏启动，记录资源连接中断 | 真实设备、首屏性能、地图细节及存档兼容性 |
| 共建包 | [Game Check](../.github/workflows/game-check.yml) 校验数据、依赖、作者工具、预览、反例和华山道路/快递站脚本（`test_huashan.py`） | 核对新包的实际操作、跨包触发和回退 |
| 地形输入、分区建模源和回装工具 | 检查底图道路长度、包围范围、对齐线、街道数据完整性、锚点工具及离线组装测试 | Blender 独立副本、导出版本、真实入口标高和相邻构件 |
| 游戏内地图、地面、碰撞或装配代码 | 在 Engine QA 复用引擎依赖，测接缝、楼体刚性、地面切口、桥岸、屋顶、树根，逐个传送、步行离开易碰撞落点，实跑过桥、坡岸和道路双向通行 | 新改位置的连续步行、骑行、门槛，贴地与远景同机位，检查近距碰撞 |
| 校园美术、装配文件和图册 | 从源码生成离线图册，核对真实预览、装配和文件索引、来源、桌面与触屏操作 | 造型、材质尺度、许可、分区边界和已分享文件的兼容性 |
| 体育馆 | 涉及场馆时追加 `engine/tests/arena-*.test.ts` | 入馆与离馆、座椅和场内交互 |
| 共建规则和工作流 | 规则自测，工作流变动按影响追加复测 | 权限有没有扩大，测试能否识别错误样例 |
| 合入 main | 对实际推送范围重新检查 | 记录合并提交和结果，决定何时发布 |

[五山共建](../.github/workflows/contributions.yml)支持手动复测。按第一父提交比较文件差异，全量检查已登记分区、共建规则和引擎入口。草稿 PR 会跳过高成本检查，转为待审后再看结果。自动流程不渲染整校 Blender 工程。复测未完成、合并冲突和等待授权要单列。

#### 分区结果怎么看

- 教三 `history/jiaosan`、华山 12、13 栋 `huashan/dorm_12_13`、泰山 13 栋精装 `taishan/shop_super62` 已在 [分区检查脚本](../tools/ci/check_districts.py) 的 `NESTED_MANUAL` 中登记。CI 没有 Blender，摘要会把这些模块列为「需人工」。例如，`shop_test.py` 没有读取泰山 13 栋的精装模型，仍需用 Blender 运行 `shop_verify.py` 或 `facade78/assemble.py`。
- 新增嵌套测试时，在 `EXTRA_TESTS` 中登记相对分区的路径，如 `nested/test.py`。测试文件存在且已从 `NESTED_MANUAL` 移除后，自动检查才会计入。若原有入口已覆盖整个子目录，可在 `NESTED_COVERED` 中登记并注明依据。
- 工作流用 `--all --base "$BASE"` 同时复核完整清单与本次变更。独立运行 `--all` 只查工作区，无法识别本次新改的进度记录。未登记的分区、未覆盖的嵌套模块、没有可运行入口或检查记录缺失都要处理。同区 Blender 投稿附带的 `status.json` 随该投稿人工复核。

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

涉及引擎、首页或玩法时，在仓库根目录运行下列命令。首次使用需要 Node.js 22 或 24，浏览器检查使用 Chromium。

```sh
npm --prefix engine ci
npm --prefix engine run typecheck
python3 -I tools/gamekit/build.py --check
python3 -I tools/gamekit/build.py --source --serve 4287
```

另开终端运行 `node tools/landing/check.mjs http://127.0.0.1:4287/`。完整无画面回归用 `npm --prefix engine test`。浏览器脚本会遍历主入口，具体玩法需另做实际操作。只改某个动作，可在 `engine/` 里用 `node --import tsx --test tests/interaction.test.ts` 等单项复测。

## 从源码到上线

- **模型**　Python 是生成步骤，`.blend` 是可编辑工程。脚本还需要对应输入和底本。可重建部分交脚本及必要数据。手工内容另附有权分发的工程、固定 Release、校验值和导入办法。片区试装与整校验收分开登记。
- **网页**　在根目录执行 `npm --prefix engine ci` 和 `python3 -I tools/gamekit/build.py --source --out _site`。只发布校验过的静态文件。保留旧入口、历史资源和下载链接，避免移动仍在缓存中的分区。谁改了首页、署名、引擎和地图，要能在记录中区分。
- **离线交付**　在「五山共建」选择主分支手动运行，按需勾选「离线候选包」。检查通过后，在 Artifacts 下载含 `五山引擎.html`、`COMMIT` 和 `SHA256SUMS` 的压缩包，保留 3 天。与 Fork 的多文件 Game Preview 分开验收。

## 发布在线美术库

按[图册说明](../engine/docs/campus-art.md)从同一份源码使用 `--districts=.. --web` 导出。把生成的 `web/` 作为独立的 `art/` 目录发布。核对 `campus.json`、`projects.json` 的 `version` 与本次运行地图版本，抽查工程、文件与装配跳转。图片随内容指纹命名，旧网页缓存仍可能引用历史文件。不要把图册塞进游戏启动包。

## 地形与模型换版

[地形与通行 Skill](../.agents/skills/wushan-terrain/SKILL.md)给出地点查询和复现步骤。源文件改动、运行版数据变动、在场景中看到新版是三件事。摘要根据路径提示前两项，第三项要对照来源 ID、游戏版本和实际画面。只提交了分区源模型时，入口检查仍然针对已经安装的地图。摘要里的人工复核项不能省略。

在仓库根目录选择对应检查。输入检查只需 Python。装配版检查需先安装 `engine/` 的锁定依赖，沿用无画面的物理和回放，运行产生的轨迹放在临时目录。

~~~sh
python3 -I tools/ci/terrain.py inputs
python3 -I tools/ci/terrain.py world
~~~

装配版检查要求全部指定测试通过。落点取自当前装配的地图，步行离开和实驾路线分别读取 [departures.json](../engine/scripts/inspection/sitefit/departures.json) 和 [drives.json](../engine/scripts/inspection/sitefit/drives.json)。版本必须一致，路线证据缺失或跳过均会报错。两车分别在两条桥上双向通过并落地，坡道和岸线按输入重放。传送落点缺支撑、落地失败或偏移超过原测试限值会报错。预检盒的触碰单独列出，结合实际行走判断。回归只能覆盖既有路线，修新问题时补上相关地点和退化样例。

新增或替换模型时，查[校园美术库](../engine/docs/campus-art.md)与[地表装配](../engine/docs/map-assembly.md)。修改分区模型、装配数据、美术定义或图册代码时会重建图册。共建工程目录从 Git 副本生成，源文件指纹变化会提示复核，站点编号相同不能证明已换版。只改图册界面时不额外跑道路物理。原始建模工程、离线图册和运行版之间通过来源与内容指纹对应。归档试跑产物时保留可恢复的清单。

网页复核使用 `python3 -I tools/gamekit/serve_site.py "$SITE" --port 4187` 预览已生成的整站目录，再运行 `node tools/landing/check.mjs http://127.0.0.1:4187/`。它沿用项目预览服务的连接队列和资源类型。除主动取消的请求外，连接重置和 HTTP 错误都要检查。

## 官网容量与旧资源

**投稿时先区分两种增长。** `python3 -I tools/ci/review.py --staged` 或共建摘要按 Git 中的模型和媒体文件统计净变化，同一内容改名不算新增副本。复制件先查[美术库](../engine/docs/campus-art.md)，核实来源、许可、依赖和实例变换后再共用。手工母件与新增离线包优先放在[固定版本的 Release](../tools/release/USAGE.md)，留下校验值和导入说明。官网保留仍在使用的下载地址。

**试装后看整站。** 引擎检查只取官网文件表，把候选目录和本次生成的美术库按网址覆盖，未覆盖的旧文件继续占空间。改了内容指纹，新旧地址会同时计入。只更新了源模型、未装入引擎时，网站增量可能为零。文件表取不到或被截断时只显示候选大小。站点发布体积、Git 历史、玩家首屏流量分别核算。

**复用上次的预览。** 编译时对新生成的 gzip 统一系统标记，保留已签名源件原文。图册任务从公共分支仅取 `art/preview/`，核对输入与图片的指纹后复用。发布图册时加上[沿用旧预览的选项](../engine/docs/campus-art.md#共建工程与装配版本)。含共用构件的版本仍要保留构件入口及文件。普通引擎检查只试算本次给出的候选，不代表已更新官网。

按 [GitHub Pages 上限](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits)将整站预算设为 10 亿字节，余量低于 10% 时提示复核。以下从仓库根目录执行，`_site` 是本次构建结果，`../scau-pages` 是独立的官网副本。第一条预估合入成本，附带图册时追加 `--art 路径/web`。第二条在实际装配后运行，超预算会失败。`stage.py` 准备玩法更新时也在写入前核算。报告另存到发布目录外的新路径。

~~~sh
python3 -I tools/gamekit/capacity.py --site _site --pages ../scau-pages --report ../estimate.json
python3 -I tools/gamekit/capacity.py --site ../scau-pages --check
~~~

要给作者一份可离线试算的模型清单，在干净的官网副本上运行 `python3 -I tools/release/model_budget.py --pages ../scau-pages --out ../模型入库试算.html`。把生成的单文件发给共建者即可，包含本次容量和静态件指纹。选入本地 `.glb` 或 `.glb.gz` 后，页面按原始 GLB 核对重复，分别显示全部另存和共用相同文件的开销。模型不会上传。统计只覆盖美术库的静态模型，完全相同才能按整件复用。真实接入还要考虑材质、权限、衍生数据和场景身份。网页快照随发布刷新，生成物不放进仓库或官网。

**旧资源单独复核。** 从最新、干净且历史完整的 `gh-pages` 副本开始。工具按游戏、出发点和两种图册入口分别保留当前与上一组不同资源、被替换未满 24 小时的版本及 `game/runtime.lock.json` 固定版。如需保留更早的回退点，两次命令都加 `--keep 完整提交号`。仅列出曾被清单声明、指纹仍匹配且未发现其他在用引用的受管文件。固定下载、历史存档、来源不明的文件另行人工复核。

~~~sh
python3 -I tools/gamekit/retire.py --pages ../scau-pages --plan ../expiry.json
~~~

核对 `remove` 内的路径、大小、最近来源和 SHA-256，检查站外引用及长时间打开的客户端。需要再等或有疑问就保留。确认后才执行下面的本地暂存。若基线或计划变化则重新核对。工具不提交、不推送。

~~~sh
python3 -I tools/gamekit/retire.py --pages ../scau-pages --stage ../expiry.json
git -C ../scau-pages diff --cached --stat
python3 -I tools/gamekit/capacity.py --site ../scau-pages --check
~~~

核对当前及保留入口、至少一个跨区场景、图册与历史下载，记录清理前提交。单独提交清理，正常发布并核验后再同步运行锁。回补时按记录从清理前提交恢复所需路径并复测，保留 Git 历史。共建预览只取锁定版本所需文件。仅官网存档变化且运行清单完全相同，可以沿用已有缓存。

## 更新游历五山的共建内容

[玩法指南](../game/README.md)中有投稿者和 Fork 的操作。普通 PR 只读检查，Game Preview 只提供下载和个人 Fork 部署。官网仍由维护者核对后从 `gh-pages` 发布，无需给投稿者仓库写权限或部署令牌。

1. 在可信的 `main` 版本审查新包及依赖。检查站点、署名、信息与隐私，对照 [Game Check](../.github/workflows/game-check.yml) 的结果。工作流或工具本身有变化时单独复核，避免把 PR 的脚本交给有发布权限的环境。合入后用最新干净 `main`，运行 `python3 -I tools/gamekit/build.py --check` 和 `python3 -I tools/gamekit/build.py --serve`。不加 `--example`。
2. 用独立的干净目录检出最新 `gh-pages`。在 `main` 根目录运行 `python3 -I tools/gamekit/stage.py --pages ../scau-pages`，把末尾路径换成该目录。工具核对两端公开分支、运行版清单和来源，始终从基准图重建所有已合入的共建包。只准备 `play.html` 和一个新版本地图文件，不会自动暂存、提交或推送。重复版本或基础引擎变化会停下提示。
3. 在该 Pages 目录启动本机 HTTP，检查首页、进入游戏、来源、路线、交互、手机与旧存档兼容性。换包会产生独立存档版本，需要先说明兼容结果。检查 `git status --short`，只暂存入口和工具列出的地图，保留旧资源。记录 `main` 版本与上一个 Pages 提交，确认授权后一并提交，正常推送 `gh-pages`。有并发变更时基于最新分支重新准备。核对部署结果及[公网入口](https://kevinyoung-kw.github.io/scau-four-seasons/play.html)。若需回退，复核并还原该次入口改动，保留已被浏览器引用的资源。
4. 更新引擎、首页或整校底图时，先在可信的干净主分支执行 `python3 -I tools/gamekit/build.py --source --base-only --out _site`，生成不含 `game/packs` 和演示包的基础站。审核差异、浏览器实测，按前述步骤保留旧资源并发布。用已发布的干净页面副本运行 `python3 -I tools/gamekit/pin.py --source ../scau-pages` 生成 `game/runtime.lock.json` 和 `game/base.json`。再以固定运行版和源码分别验证现有包。复核这两个文件再合入，随后按上面步骤叠加已合入的共建包。避免在索引里重复收录同一包。
