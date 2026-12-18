# 五山校区共建指南

先读 [贡献指南](CONTRIBUTING.md) 和要改的模块说明。每次只处理一个地点或一项功能，保留其他人的修改。

## 帮维护者审查投稿

维护者的 AI Agent 先读可信主分支的 [五山共建审查 Skill](.agents/skills/wushan-maintain/SKILL.md) 和[维护手册](docs/MAINTAINERS.md)。作者自查也可以复用。找改进点时先给一份本地建议，未经相应授权不要推送、开 PR、发评论、合并或发布。把同一问题的多份意见整理到一份可读的结论中。

## 定位

- 标题建议用「片区 · 地点 · 改动」，如「泰山 · 7 栋 · 调整西入口台阶」。整校或跨区用「五山」。直接提 PR 即可，无需创建或认领 Issue。
- 先查[十区地图](docs/progress/districts/README.md)和[楼栋清单](docs/progress/districts/buildings.csv)，用楼名、轮廓号和朝向核对。沿用现有目录、站点 ID 和生成脚本。楼栋编号、地图轮廓号与站点 ID 各有用途。
- 分区改动遵循[接口约定](src/districts/CONTRACT.md)。不要凭空补牌匾、层数和尺寸。把实拍、地图依据、估算和待核项分开记录。局部试装不自动计入[整校进度](REFERENCE.md#建模进度)。

## 修改与交付

- 优先交可复建的 Python 和必要输入。路径相对项目或脚本，随机变化可复现。保留各文件的 SPDX 声明和第三方署名。
- 工程、渲染缓存、打包产物、密钥和私人资料不进 Git。手工模型按[发布教程](tools/release/USAGE.md)说明版本、来源、许可、校验值和导入方式。发布 Release 或部署站点须有维护者授权。
- [复建手册](docs/REBUILD.md#按模块共建)说明各模块入口。检查本地修改时运行本地脚本，使用启动器时留意固定版本和 `--checkout .`。网页源码就在仓库的 `web/`：改完运行 `python3 web/pack.py`，或用 `python3 wushan.py web --checkout . --out 输出目录` 在输出目录构建；已发布 tag 的旧启动器固定取旧快照，不能构建移动后的 `web/`。在线版的 `wushan-source.zip` 由仓库 `web/` 构建。不要用原版已导出的网格证明新改动生效。

网页改动先读 [Web 共建指南](web/CONTRIBUTING.md)。改动脚本与素材时核对页面组装、源码打包和离线行为。记录实际测过的设备与场景。

## 验证

- 在仓库根目录按改动范围选用下表命令。先审阅陌生代码和外部资源，再在隔离环境中复测。普通 PR 无需下载整校或启动批量渲染。
- 模型用相同机位比较前后，再换角度检查接地、遮挡和重复面。道路和桥另测双向通行。报告实际命令、版本、结果、未测范围和待核问题，尚待协作时开草稿 PR。

| 范围 | 最小检查 |
| --- | --- |
| 已暂存文件 | `git diff --cached --check` 和 `python3 -I tools/ci/check_contributions.py` |
| 网页与复建工具 | `python3 web/pack.py`，再按[网页复测](web/README.md#复测)运行对应检查 |
| 综合体育馆内景 | `python3 src/campus/arena/indoor/model.py --web`；改了内景或外壳再跑 `python3 web/source/web/pack_arena.py`，改了客户端再跑 `node tools/arena/bundle.mjs` 和 `node tools/arena/walk-check.mjs`，实测见 [tools/arena](tools/arena/USAGE.md) |
| 分区主模型，以泰山为例 | `python3 -B src/districts/scene.py taishan` 和 `python3 -B src/districts/taishan/test_model.py`，另跑所改模块的独立测试 |
| 嵌套单楼/Blender 贡献 | 按各 README 本机复建/校验；纯 Blender 项（教三、华山 12/13 栋、泰山 `shop_super62` 精装）在 `tools/ci/check_districts.py` 的 `NESTED_MANUAL` 登记（自动检查会标“需人工”），纯 Python 测试接入 `EXTRA_TESTS`（嵌套路径 `zone/nested/test.py` 自动覆盖该嵌套目录），已知被区内入口覆盖的嵌套目录可列入 `NESTED_COVERED` |
| R78 试装 | `python3 -B src/districts/facade78/package.py`，装配时按[副本复核步骤](src/districts/facade78/README.md) |
| 单体地标，以博物馆为例 | `blender --factory-startup -b --python-exit-code 1 -P tools/preview_landmark.py -- exhibit` |
| 共建检查器 | `python3 -I tools/ci/test_contributions.py -v` |
