---
name: wushan-site-edit
description: 在 scau-four-seasons 五山校园项目中，按现有底本单独取出 Blender 楼栋、地块或构件，保留底座和邻域，审计改动并按稳定 ID 放回原位。用于局部精修、接地、比例尺或坐标偏差、旧单体接入和共建投稿自检，含跨底本复用筛选、换版差异和项目内偏差登记。单纯网页、车辆玩法和整校重建不要走这条流程。
---

# 五山建筑局部建模与回装

先按[复用指南](../../../docs/REUSE.md)核对已有实体、坐标和来源 ID。已进游戏的模型可先从[校园美术库](../../../engine/docs/campus-art.md)按地点查装配页、原件和共用材质。导入或碰撞流程缺通用能力时，查找或提交引擎特性 Issue。

从仓库根目录工作，先读 [共建指南](../../../AGENTS.md)、[取件工具](../../../tools/site_patch/README.md) 和所改分区的说明。查看当前修改，使用受信任版本的工具。第三方工程先隔离复测，Blender 关闭自动执行。只处理这次指定的范围。

## 定位和取件

1. 从[逐栋清单](../../../docs/progress/districts/)查楼名、分区、轮廓、站点、入口方向和维护脚本。登记编号、地图轮廓号、建模站点 ID、对象 ID 分开记录。已有脚本优先在上游改，以免下次生成覆盖。手工精修先从团队使用的同一份底本提取。
2. 核实母工程的版本和 SHA-256。保留原件。只在新的 `.wushan-parts/任务名/` 下制作副本。按[工具示例](../../../tools/site_patch/README.md#取出)设置 `BASE`、`JOB`、`BLENDER` 和 `site_patch_cli`。
3. 先 `list` 查集合和对象全名，再用 `extract` 选一栋或紧密相关的一组。保留底座、入口、相邻路、挡土墙和邻楼作锁定参照。其余区域留在母工程。需要对齐细节或看材质时用 `--reference` 取完整参照。默认邻域只供定位。不要一并拆掉树群、挪整图或为缩小文件给目标减面。
4. 原样审计一次。记录编辑对象数、参照数和依赖。核对场景、米制、轴向、世界矩阵、父级、材质、网格、已有修改器和入口接地。把原样的 `site.blend` 和 `manifest.json` 留好，另存 `edited.blend` 编辑。保留稳定 ID。避免通过共享数据改变邻楼。

## 新模型里的树木

取件前读[校园树木复用](../../../engine/docs/trees.md)。在 `engine` 下用 `node --import tsx scripts/inspection/library/tree-check.ts <静态模型> <新报告.json>` 先查占位树，再按原作、坐标和实体核对。普通树复用公共树种，专门雕刻的庭树保留轮廓。地面与冠干的旧碰撞分别核对。上游重导后按对象重算面段并跑 `tree-profile.ts --check`。不要按颜色批量删改。

## 选件与底本换版

需要复用时先查[校园构件图册与制作说明](../../../engine/docs/campus-components.md)。有第二份独立工程时用 `--peer` 比较重复几何。同一份工程的新版用 `--updated`，这两项均可省略。沿用上面的取件工具和变量。

~~~sh
site_patch_cli reuse --base "$BASE" --peer "$OTHER" --updated "$NEW_BASE" --out "$JOB/reuse"
~~~

读 `reuse.json` 的 `candidates`，逐项核查材质、依赖、米制、轴心和作者许可。保留每个实例的宿主、身份与变换。核查 `revision.changes` 中的旧址、新址、材质和几何变化，单位变化时重核整组。底本更新后重新取件、导出并接回引擎，再按[地形与通行](../wushan-terrain/SKILL.md)做邻域试烘焙。不要沿用旧清单硬套新底本，也不要把 Blender 局部包围盒直接传给游戏。

对同形但不同外观的静态件，先核对 UV、面材质序号、支点和依赖。可以用[同形构件工具](../../../tools/site_patch/README.md#同形构件)建立共享网格。分别保留有差别的对象材质，在空工程同时追加两款集合、保存并重开，验证单改一边时另一边不变。楼体、交互和原始记录按各自来源维护。

## 分清三处位置

- **模型定位点**沿用原件锚点。全校为 X 东、Y 北、Z 上。独立母件可能有自己的原点。使用相同的未改构件验证旋转、平移、比例及残差。缺少可靠对应就保留待查。禁止用包围盒中心重定位。
- **地坪和台阶**按真实入口和铺地取样。按[分区约定](../../../src/districts/CONTRACT.md)核实 Z 是站点相对高程还是母工程世界高程。只计入一次地势，建筑保持刚性，坡道和台阶单独衔接。不要随地形逐顶点拉弯建筑。
- **可站立点**取碰撞表面，检查门扇、头顶净空、双向行走和轮车。回装 Blender 时保留 Blender 坐标。转到游戏前核对目标地图的基准面。五山现版整校世界点 `[X, Y, Z]` 对应 `[X, Z − 6.13, −Y]` 米，独立件先在 Blender 定位。局部方向向量只换轴，不能减基准面。不要对已转换的 GLB 再变换。参考[惠泽亭实测](../../../docs/model-deviations/huize.md)。

若有独立件和整校件两份未改清单，先运行 [anchor.py](../../../tools/site_patch/anchor.py) 核对。`--expect X Y Z` 只填有独立依据的坐标。校核结果不授权混用底本。

~~~sh
python3 -B tools/site_patch/anchor.py --local "$JOB/standalone/manifest.json" \
  --world "$JOB/take/manifest.json" --out "$JOB/anchor"
~~~

## 编辑、登记与交还

试烘焙后用 `git add` 只暂存本次投稿的文件，运行 `python3 -I tools/ci/review.py --staged` 查看模型和媒体的净增量。同一贴图或构件重复入库时，先查图册和现有引用，保留各自的实例 ID 和许可。已装配的改动再对照[网站编译后的增量](../../../docs/MAINTAINERS.md#官网容量与旧资源)。手工母件按版本交接，避免把备份、烘焙缓存或整套图册打进分区。

~~~sh
site_patch_cli audit --manifest "$JOB/take/manifest.json" --edited "$JOB/edited.blend" --out "$JOB/review"
~~~

- 读完整 `audit.json`。有偏差就在[项目偏差目录](../../../docs/model-deviations/)登记，写明具体位置、底本、前后实测和单位、原因、复现依据及处置。用随附的 [record.py](scripts/record.py) 从原报告生成 Markdown 和 JSON。自动检测到缩放不等于查明了单位错误。未查清时填待查并列出下一步测量。没有偏差无需创建空记录。
- 阻断项先修复再复测。只有经核实的有意调整才带说明继续。原件更新要重新提取。新增或删除独立对象、材质、依赖、动画等超出本工具范围的改动，走[源工程共建](../../../CONTRIBUTING.md#交-python-还是-blender-工程)，在建模脚本登记新构件及被替换旧件。不得给新物套一个旧 ID 绕过审计。
- 回装只产出新候选。核对 `verification.json`、变更 ID 和未改集合指纹。新旧版本用同机位和侧面比较，再测地坪、门洞、屋顶、内外碰撞和远近重复面。涉及校道、桥、岸或楼前平台时，按[地形与通行](../wushan-terrain/SKILL.md)核对安装版的落脚层、渲染边界和双向通行。尚未导入游戏就标注待装配。做性能优化前留同机位全精度基准和加载、帧时间数据。

~~~sh
site_patch_cli apply --base "$BASE" --manifest "$JOB/take/manifest.json" \
  --edited "$JOB/edited.blend" --out "$JOB/installed"
~~~

交付可复建的小范围差异、必要的偏差记录、受影响的文件、预览与测试、未测项。工程和缓存留在本地，手工件用版本固定的发布包交接。普通建模不自动更新完成率、推送、合入或上线。
