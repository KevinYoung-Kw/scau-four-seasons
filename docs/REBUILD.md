# 怎样拿到五山校园，接着做自己的版本

[引擎源码](../engine/) · [运行游戏](https://wushan.kw-aigc.cn/) · [整站构建](../tools/landing/) · [建模启动器](../wushan.py) · [Blender 发布文件](https://github.com/KevinYoung-Kw/scau-four-seasons/releases) · [共建步骤](../CONTRIBUTING.md)

**想改游戏，先用 [engine/](../engine/README.md)。** 完整克隆仓库后，在根目录执行 `npm --prefix engine ci` 和 `npm --prefix engine run dev`。浏览器访问 [127.0.0.1:4187](http://127.0.0.1:4187/)。已有地图包含运行所需资源，试玩不必下载整校 Blender 底本。

**要编辑校园几何，按建模版本选择底本。** 整校底本是 R74.4，四区立面更新到 R78。 先用下面的启动器生成整校。要把试装构件加进 Blender，接着按 [R78 装配说明](../src/districts/facade78/README.md) 另存副本。游戏里可见的版本以实际编译和来源索引为准。GitHub 的「Download ZIP」提供仓库文件，几 GB 的整校底本和骑行镜头单独保存在 Releases。下面的脚本能按需下载、校验和组装。

| 我手里有什么 | 能做什么 | 还需要什么 |
| --- | --- | --- |
| Blender | 用来建模、编辑和渲染的软件 | 打开一份 `.blend` 工程，或让脚本创建它 |
| 一份 `.blend` | 直接改这份工程里的模型、材质、灯光和镜头 | 其他分场、建模程序、网页玩法要单独取 |
| Python 脚本 `.py` | 按规则生成几何、安放物体、组装场景和检查结果 | 生成模型要安装 Blender。整校还要已有的地形输入、四季模型和素材 |
| 引擎或离线游戏 | 在 `engine/` 中执行 `npm run build`，打开 `dist/五山引擎.html` | 开发需要 Node.js 22 或 24。做含首页的网站另读[整站构建](../tools/landing/) |

## 从哪里开始

**做自己的校园活动**　用 [JSON 玩法](../game/README.md)实现一个能走到、能互动的目标。也可以[从代码增加新动作、物理或事件](../engine/README.md#给引擎加一种能力)。

**想用最少文件试建模**　[下载独立建模示例](https://github.com/KevinYoung-Kw/scau-four-seasons/releases/download/blender-v1.2.7/Wushan-Examples.zip)。解压后在含启动脚本的文件夹运行 `python3 wushan.py examples --checkout .`。安装好 Python 和 Blender 后可断网生成 13 份工程，包括单车模型和双车组合。此包只提供示例。

**直接看或改一个模型**　装好 [Blender](https://www.blender.org/download/)，下载[五号楼分层模型](https://github.com/KevinYoung-Kw/scau-four-seasons/releases/download/blender-v1.0.0/Demo-five-layers.blend)、[综合体育馆](https://github.com/KevinYoung-Kw/scau-four-seasons/releases/download/blender-v1.0.0/Demo-arena.blend)或[小蓝与小黄](../models/)。单体示例与整校近景的范围不同。

**建模启动器**　使用本仓库的 [wushan.py](../wushan.py)。首次运行需联网。测试环境为 Python 3.13 和 Blender 5.2.2 LTS。Windows 可用 `py -3.13` 代替 `python3`。找不到 Blender 时在命令末尾加 `--blender "可执行文件的完整路径"`。Releases 中的旧启动器保留当时的行为。

| 我想做什么 | 命令 | 去哪里找结果 |
| --- | --- | --- |
| 先从零生成几辆车、桥和建筑示例 | `python3 wushan.py examples` | `examples/` 和 `Wushan-parts/`，不用下载整校底本 |
| 编辑最新整校和 19 处地标 | `python3 wushan.py campus --install` | `Wushan/Wushan-R74.4.blend` 和 `Wushan-parts/Wushan-Landmarks.blend` |
| 取回已有的 18 份独立工程 | `python3 wushan.py download` | `base/`、`R69/`、`models/`，不启动 Blender |
| 检查上述工程是否少件或损坏 | `python3 wushan.py check` | 逐件列出校验结果，离线可用 |
| 一次取齐模型、样例和已登记底本 | `python3 wushan.py all --install` | 在新的输出目录运行。游戏和首页独立构建 |
| 在本地复查整套结果 | `python3 wushan.py verify` | 对照下载清单、构建时记录的文件摘要及 193 份参考数据 |

默认输出到当前文件夹的 `Wushan-kit/`。新开一版可以加 `--out 五山第二版`。整校建议预留 16 GB，全套建议 20 GB。首次下载会校验锁定版本的仓库快照。保留分卷可续传。`--install` 只在输出目录创建虚拟环境并安装[地形计算依赖](../src/campus/terrain74/requirements.txt)。已有公开底本可在 `campus` 或 `all` 命令后加 `--base "文件路径"`。后者将校验底本并复制到输出目录。

**断线后怎么接着做**　重跑同一条命令，已通过校验的分卷和已记录的完整步骤会被复用。中途退出可能留下未完成的工作目录。提示已有文件时请先保留原件，选一个新 `--out`，用 `--base` 指向原来下载好的底本。校验时使用原始输出目录，已手改的内容会被报告为变化。

**已下载 Source code (zip)**　先解压，在根目录执行建模命令并加 `--checkout .`。只有固定提交的原始快照可传给 `--source-zip`。大体积底本和分场按需下载。

## 最新整校和已有工程的关系

- **R60.1 是底本。** 约 3.23 GB，含四季、人物、室内外和打包素材。Python 从这份工程提取信息，结合[已有地理输入](../src/campus/terrain74/inputs)重算校道、湖床与坡地。只有 Python 文件时，缺少的原始网格和贴图不会自动出现。
- **R74.4 是整校复建结果。** 在 Blender 的「00 · R74.4 五山地形巡看」场景切换第 1 至 110 帧。第 64 帧看燕山路，88 至 99 帧看教四东坪和泰山一路，100 至 110 帧看楼梯、坡脚和转向平台。季节从场景列表切换。地形含估算，不能用于测绘。老镜头没有逐条重新剪辑。
- **19 处地标从整校提取。** 要改综合体育馆或行政楼，可打开地标工程，按场景选择。用 Blender 的「文件 → 追加 → Collection」把需要的集合加入自己的工程。导出保留校园坐标，重复追加会出现重叠。
- **R69 是三个独立骑行镜头。** 过减速带、取盔和扣盔分别成档。另有 14 份已发布的模型，包括 R66 车手、三角市、教五与自修室。它们沿用各自的版本。与整校底本合计 18 份，[逐件清单和校验入口](../src/fetch_projects.py)。
- **整校和游戏的区别。** 游戏按空间分块，轻量网格、物理接触面和来源索引随 [engine/](../engine/) 一同提供。查现场问题时记录地点、朝向、来源和实际地图版本。整校 Blender 编辑完成后，还要导入引擎、编译并验证通行。
- **旧网页。** R74.4 的《五山来信》、旧版渲染和复建步骤都在[封存快照](archive/letters.md)。在独立目录打开，避免把旧工具当作当前入口。

原场景制作时用到的部分上游素材、个人工作目录、全部历史试验、成片和配乐不在这套复建流程中。用 `all` 可以得到本页列出的公开工程和构建结果，无法从空白场景重新创作每一个底本物件。

## 按模块共建

在自己的 Fork 根目录工作。**改完代码后，使用本地脚本或给启动脚本加 `--checkout .`**。默认启动脚本会获取发布时的固定版本，避免新版覆盖你的修改。

下表中的建模命令在仓库根目录执行。引擎测试命令在 `engine/` 执行，先安装依赖。

| 想改的部分 | 入口 | 最小验证 |
| --- | --- | --- |
| 小蓝、小黄 | [小蓝](../src/campus/addons/build_blue.py) · [小黄](../src/campus/addons/build_yellow.py) · [贴字](../src/campus/addons/bike_signs.py) | `python3 src/campus/build_models.py vehicles --preview` 从零生成车身后装配。默认用手绘笔画，原字体与笔画版贴字有别。加 `--originals` 可直接装配仓库原车 |
| 五山车库 · 11 款载具 | [建模脚本](../src/campus/addons/fleet/) · [车库与控制点](../models/README.md#五山车库) | `python3 src/campus/build_models.py fleet --preview --glb` 生成可编辑车库、合影和 11 份独立 GLB。校徽输入通过 `--emblem` 指定 |
| 紫荆桥、彩蛋车 | [桥面与桥墩](../src/campus/addons/build_zijing.py) · [车库](../src/campus/addons/garage.py) | 分别运行 `python3 src/campus/build_models.py bridge --preview` 和 `python3 src/campus/build_models.py garage`。独立桥保留原版桥面作为复建对照 |
| 华山下院、快递站与蓝色厢式轻卡 | [院坪、楼梯与车辆复建](../engine/docs/huashan.md#从合入基线复建-48) | 在 `engine/` 分别校验 `hs48/install.py` 的场地、导航、碰撞及 `parcel42.py` 的车模和可驾驶实体 |
| 泰山快递服务中心 | [建模工程](../src/districts/taishan/express/README.md) | [定位和装配步骤](model-deviations/taishan-express.md)包括两翼接地、楼梯与原件偏差 |
| 东门和林下停车场 | [东门步行实拍修订](../models/wushan_gates/README.md) | [正式地图接入](model-deviations/east-gate.md)保留 TS-011 广场，使用无展示车辆的导出 |
| 紫荆桥实拍精修 | [独立桥与通行核对](../src/campus/addons/zijing_detail/README.md) | `python3 src/campus/build_models.py bridge-detail --glb --preview`。[主游戏装配及实驾](model-deviations/zijing-bridge.md#主游戏装配)另含精修桥、路网、廊柱碰撞和旧存档迁移 |
| 历史地标单体 | [九处地标](../src/campus/landmarks/landmarks.py) · [单体预览](../tools/preview_landmark.py) | `blender --factory-startup -P tools/preview_landmark.py -- exhibit` 从工作区源码单独生成博物馆。把 `exhibit` 换成 `--help` 查看其他地标。追加 `--out examples/exhibit.blend` 另存新文件，需目标磁盘支持硬链接。 |
| 建筑、植物和材质 | [建筑构件](../src/campus/addons/kit/) · [钟盘](../src/campus/addons/clock.py) · [积雪](../src/campus/addons/snow.py) | 在 `python3 src/campus/build_models.py kit` 中换用 `clock` 或 `snow`。钟盘不含整座塔，积雪是独立的虚构示例 |
| 整校高差 | [地形求解](../src/campus/terrain743/) · [坡脚与入口](../src/campus/terrain744/) | 在已安装地形依赖的环境运行 `python3 src/campus/build_models.py campus --download`，再运行 `python3 src/campus/build_models.py landmarks` |
| 角色、物理和事件 | [角色](../engine/src/systems/actor.ts) · [物理](../engine/src/kernel/physics.ts) · [事件](../engine/src/kernel/events.ts) | `node --import tsx --test tests/contributions.test.ts tests/interaction.test.ts` |
| 校园、地面和进出馆 | [地图导入](../engine/src/adapters/) · [场馆](../engine/src/view/arena/) | `npm run test:terrain`，从两个方向实测目标路线 |
| 方向、骑行与载具 | [车辆](../engine/src/systems/vehicleDirectory.ts) · [显示](../engine/src/view/vehicle.ts) | `npm run test:ride`，再在第一和第三人称实走 |
| 画面、时间和天气 | [光照](../engine/src/view/sky.ts) · [时间](../engine/src/systems/clock.ts) · [天气](../engine/src/systems/weather.ts) | 同一地点和时间比较，另测高低画质与触屏 |
| 手机、任务和导航 | [界面](../engine/src/ui/) · [玩法](../game/) · [浏览器操作](../engine/scripts/smoke.mjs) | `npm run build` 后执行 `npm run smoke` |
| 首页与地图起点 | [四季影集](../tools/landing/cover/) · [选点](../tools/landing/atlas/) | 依照[首页检查](../tools/landing/README.md)联调两种屏幕和地点链接 |

修改车模后，先在 Blender 检查材质、车把和控制点，再单独导出网页网格、构建和试骑。改 Blender 文件不会自动更新线上游戏。

## 怎样分享自己的版本

能从脚本生成的模型，先分享代码和命令。手工修过、无法从代码恢复的网格和贴图要随底本一起发布。在自己的 Fork 创建 Release，把所需底本版本、输入来源、SHA-256、复建步骤和示例机位写在同一页。见[打底、分卷和发布教程](../tools/release/USAGE.md)。历史下载地址保留给依赖它们的工程，首次下载只需看[当前正式版](https://github.com/KevinYoung-Kw/scau-four-seasons/releases/latest)。

## 如何确认拿对了版本

在仓库根目录，用对应版本的脚本运行以下命令。单独用建模命令生成时，把最后一个路径改成实际输出目录，例如 `Wushan`。

```sh
python3 src/campus/terrain744/compare.py Wushan-kit/Wushan
```

这一步读取生成时的 Blender 回读报告，再检查 193 份派生数据，包括地面、路网、台阶、植被与车辆。参考构建通过了 13 个场景、110 个机位与 140 组网格检查。不同系统的浮点库可能造成字节差别。工具会列出差别文件，便于排查。它不检查你随后手工编辑的场景。

提交共建时，请注明修改的模块、基线版本、运行命令、一个可比较的机位和必要的输入来源。新模块尽量独立运行，避免依赖个人绝对路径。可再生模型优先交生成脚本。原始素材如需单独下载，附来源、许可、版本和校验值。详见[共建手册](../REFERENCE.md)和[数据署名](../src/campus/terrain74/CREDITS.md)。
