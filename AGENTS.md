# 五山校区共建指南

先读 [贡献指南](CONTRIBUTING.md) 和要改的模块说明。每次只处理一个地点或一项功能，保留其他人的修改。

## 投稿、审查与合入

新增或改变玩法的 PR 必须填写[玩法声明](CONTRIBUTING.md#玩法声明)。所有审查或合入投稿的 Agent 都要从可信主分支读取[共建审查与接入 Skill](.agents/skills/wushan-maintain/SKILL.md) 和[维护手册](docs/MAINTAINERS.md)，不支持 Skill 的工具直接读文件。合入负责人逐项把声明的行为接进五山引擎并验证，包括模型附带或只在 Fork 演示的玩法。未接入项必须明确列出，不能只合模型就报玩法完成。

作者自查也可以复用。找改进点时先给一份本地建议，未经相应授权不要推送、开 PR、发评论、合并或发布。把同一问题的多份意见整理到一份可读的结论中。

## 在五山引擎里开发

先查[复用清单](docs/REUSE.md)，从相近玩法追到实体、命令、事件、界面和测试。尽量复用现有实现，把共用改进放回原系统。接口缺失时查重，按[引擎特性模板](.github/ISSUE_TEMPLATE/engine.yml)记录需求，有发帖授权再提交 Issue。

新游戏的完整源码在同仓 [engine/](engine/README.md)。先从 [运行时](engine/src/kernel/)、[系统](engine/src/systems/)、[渲染](engine/src/view/) 选择改动层。新增机制、事件、输入和模型导入都可以直接提源码 PR。在 `engine/` 运行 `npm ci`、`npm run typecheck` 和对应测试。需要游戏试玩时用 `npm run dev`。制作人物或道具时另读 [角色](engine/.agents/skills/wushan-character/SKILL.md) 或 [物品](engine/.agents/skills/wushan-item/SKILL.md)。

## 在新引擎里开发玩法

先读[玩法开发](game/README.md)和[玩法包 Skill](.agents/skills/wushan-game-pack/SKILL.md)。用 `python3 -I tools/gamekit/new.py --list` 查地点，用 `--preview` 看草稿。为每个包分配独立 ID。先跑 `python3 -I tools/gamekit/build.py --check`。只测 JSON 用 `--serve`，涉及新引擎或首页用 `--source --serve`。发布自己 Fork 和发到官网分别走[两条路径](game/README.md#试玩投稿与上线)。

## 定位

- 标题建议用「片区 · 地点 · 改动」，如「泰山 · 7 栋 · 调整西入口台阶」。整校或跨区用「五山」。复用现有能力可以直接提 PR，无需认领 Issue。
- 先查[十区地图](docs/progress/districts/README.md)和[楼栋清单](docs/progress/districts/buildings.csv)，用楼名、轮廓号和朝向核对。沿用现有目录、站点 ID 和生成脚本。楼栋编号、地图轮廓号与站点 ID 各有用途。
- 分区改动遵循[接口约定](src/districts/CONTRACT.md)。不要凭空补牌匾、层数和尺寸。把实拍、地图依据、估算和待核项分开记录。局部试装不自动计入[整校进度](REFERENCE.md#建模进度)。

## 地形拼接、共享美术与道路通行

先按地点或文件查询[校园美术库](engine/docs/campus-art.md)，核对引用与来源。[地表装配](engine/docs/map-assembly.md)记录了宿主、源调查、贴面与传送底图的顺序。

看[地形与通行 Skill](.agents/skills/wushan-terrain/SKILL.md)。接缝、门槛、平台压路、地面塌陷和传送落点先按坐标查原模型、可见面、支撑与导航。报告分开写源文件修改、已装配版本和实测路线。只有建模源改动时，网页入口通过也无法证明新模型已装入游戏。

## 从 Blender 底本精修一处建筑

先读 [局部建模 Skill](.agents/skills/wushan-site-edit/SKILL.md)。从同版母工程只取目标，锁定底座和邻域作参照。另存精修，按稳定 ID 审计并回装到新副本。核对原点、铺地、可站立点和非目标对象。若有偏差，在[项目内登记](docs/model-deviations/)，写明位置、差值、单位、成因、证据和处理结果。原因不明就标待查。检查记录不能代替复验。

## 修改与交付

- 优先交可复建的 Python 和必要输入。路径相对项目或脚本，随机变化可复现。保留各文件的 SPDX 声明和第三方署名。
- 工程、渲染缓存、打包产物、密钥和私人资料不进 Git。手工模型按[发布教程](tools/release/USAGE.md)说明版本、来源、许可、校验值和导入方式。发布 Release 或部署站点须有维护者授权。
- [复建手册](docs/REBUILD.md#按模块共建)说明各模块入口。`wushan.py` 用于模型。检查本地改动用本地脚本，留意启动器的固定版本和 `--checkout .`。不要用之前导出的网格证明新改动生效。
- 首页、影集和选点见 [tools/landing/](tools/landing/README.md)。在仓库根目录使用 `npm --prefix engine ci` 和 `python3 -I tools/gamekit/build.py --source --serve` 联调。改了玩法或引擎时同时检查游戏内手机、普通漫游和相关旧存档。
- 《五山来信》网页及旧开发入口仅在[归档快照](docs/archive/letters.md)内复建。维护现版请从 `main` 开始。不要改写历史标签、手改压缩发布脚本或混入本机产物。

## 验证

- 在仓库根目录按改动范围选用下表命令。先审阅陌生代码和外部资源，再在隔离环境中复测。普通 PR 无需下载整校或启动批量渲染。
- 模型用相同机位比较前后，再换角度检查接地、遮挡和重复面。道路和桥另测双向通行。报告实际命令、版本、结果、未测范围和待核问题，尚待协作时开草稿 PR。

| 范围 | 最小检查 |
| --- | --- |
| 已暂存文件 | `git diff --cached --check` 和 `python3 -I tools/ci/check_contributions.py` |
| 引擎 | `npm --prefix engine run typecheck` 和相应的 [无画面测试](engine/tests/)，说明实走和触屏范围；本次新增或修改的 `engine/tests/*.test.ts` 会由网页检查自动运行，测试应可独立执行 |
| 首页、选点与部署 | [整站构建和浏览器检查](tools/landing/README.md) |
| 综合体育馆内景 | 在 `engine/` 执行 `node --import tsx --test tests/arena-*.test.ts`。从西北广场入馆，复查落座、带球与进出 |
| 分区主模型，以泰山为例 | `python3 -B src/districts/scene.py taishan` 和 `python3 -B src/districts/taishan/test_model.py`，另跑所改模块的独立测试 |
| 嵌套单楼/Blender 贡献 | 按各 README 本机复建/校验；纯 Blender 项（教三、华山 12/13 栋、泰山 `shop_super62` 精装）在 `tools/ci/check_districts.py` 的 `NESTED_MANUAL` 登记（自动检查会标“需人工”），纯 Python 测试接入 `EXTRA_TESTS`（嵌套路径 `zone/nested/test.py` 自动覆盖该嵌套目录），已知被区内入口覆盖的嵌套目录可列入 `NESTED_COVERED` |
| R78 试装 | `python3 -B src/districts/facade78/package.py`，装配时按[副本复核步骤](src/districts/facade78/README.md) |
| 单体地标，以博物馆为例 | `blender --factory-startup -b --python-exit-code 1 -P tools/preview_landmark.py -- exhibit` |
| 地形输入与回装工具 | `python3 -I tools/ci/terrain.py inputs`，建模工程仍按对应分区说明复建 |
| 校园美术与图册 | 按[导出和检查命令](engine/docs/campus-art.md)核对模型、材质、来源、文件表和两种视口 |
| 装配版地形和通行 | 安装引擎依赖后运行 `python3 -I tools/ci/terrain.py world`，在变更点补双向和贴地实测 |
| 共建检查器 | `python3 -I tools/ci/test_contributions.py -v` |
