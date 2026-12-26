# 泰山 · 紫荆桥东引道沿街精修（X=556..784 m）

[泰山分区核对表](../../../../docs/progress/districts/audit/taishan.md) · [泰山实拍与几何记录](../evidence.md) · [整校装配入口](../../integration79/taishan79.py)

本目录为泰山片区**紫荆桥东引道沿街段**的独立可编辑 Blender 程序化重建包。实拍校验走廊全长约 **183 m**（东起芷园南门 / 东区实验楼北侧路口 `X ≈ 777.6 m`，西至紫荆桥东桥头前 `X ≈ 594.5 m`），几何与接地范围覆盖 **`X = 556..784 m`**，西端平顺对接至紫荆桥东桥头桩位（`X = 555.58 m`）。支持两种运行模式：

1. **独立空场景重建**：纯程序化确定性生成全段硬景落差、道路标线与交安设施、42 棵刷白行道树及两侧林荫，并附带基础日光环境与参考路面，零外部图片或母工程依赖；
2. **本地分区上下文装配（`--context`）**：隐藏旧版 R74 误盖遮棚的通用泳池对象（`泰山 · 泳池 205495148`、`泰山 · 泳池 205495155`、`泰山 · 泳池铺装`），仅按精确 XY 框局部裁除东引道范围内的旧合并灰直杆路灯（17 根）、旧白色双横管落差护栏（104 段）与旧白色中心虚线（65 分量），默认自动联动同级既有模块 `eastpool` 与 `weststand`（绝不重复造轮子），且严格不触碰 `紫荆桥 · 实拍精修`（`ZJ.*`）本体与主路地形。

模块对外暴露 `install_geometry(parent=None)`，兼容 `integration79/taishan79.py` 的隔离导入约定。下列单体复建、上下文试装与校验和整站发布分开进行。

---

## 一、诚实证据分级：实测确认项、地形适配记录与估算待核项

本模块未向仓库拷入任何外部照片、实拍视频帧或第三方贴图，全部 **41 款** PBR 材质由 Blender 节点程序化生成，路牌、地面大字与立面立体字轮廓源自内置 [glyphs.json](glyphs.json)（79 字）。

| 类别 | 明细 |
| --- | --- |
| **① 实拍与点云实测确认项** | · **道路与两侧真实高差**：内嵌逐 2 m 射线剖面（`X = 550..790 m`），北侧运动场毛石台基自东端 `X = 684 m`（高于北侧人行道 **`1.42 m`**）向西随道路爬坡平滑递减至 `X = 618 m` 持平（`0.02 m`）；南侧连续收分毛石挡土墙（`X = 558..728 m`）及桥前嵌入式 15 级带双侧不锈钢弯头斜扶手上坡台阶（高差 **`2.36 m`**，含侧向平滑混凝土护帮墙）；东区实验楼北侧（`X = 728..784 m`）低矮花坛连续灌木带。<br>· **道路景物与交安设施**：单悬臂限速 30 测速龙门架（`X = 588.64 m`、北立柱南悬空、横梁最低净空 **`4.19 m`**、正向 `+X` 朝向，配「30」限速圆牌、绿字双行 LED 屏与 5 组抓拍补光单元）；桥前南北对称 7 对 + 斑马线东侧 2 只共 **16 只**红棕木条反光花箱与 380 片碎叶蓬松灌木；**16 杆**白色弯臂高杆 LED 路灯（100% 替换 17 根旧灰直杆灯且残留为 0）；**10 面**正向可读交通标志牌（含桥前「紫荆桥 / 东实↑」绿指路牌）；机非白色拱形隔离护栏与水滴形反光防撞柱（北蓝南红）；全段贴地路面标线体系（黄实/虚线、白方块虚线、3 处主路斑马线、5 组黄灰减速丘/跨路宽黄减速标线、「测速识别区」黄框大字与「减速慢行」、导向箭头及 12 处平贴哑光铸铁检查井盖）。<br>· **绿化与邻域衔接**：全线 **42 棵**（南 22 / 北 20）0..1.15 m 石灰刷白行道树（含 `X = 579.5 m` 桥头标志性微斜粗干修剪大树）、南坡 31 棵乔木 + 80 丛灌木、北侧围墙后 20 棵背景乔木 + 42 丛灌木；北侧红砖矮墙 + 双层石帽方柱 + 深绿竖条金属栅栏及桥前北侧深绿护栏（`X = 558.47..613.53 m`）；芷园前拉丝不锈钢护栏、浅粉砖过渡带、浅米黄盲道与南立面竖排金色立体字「芷 / 园」；与既有 `eastpool`、`weststand` 及 `紫荆桥 · 实拍精修` 零穿模平顺衔接。 |
| **② R74.4 地形适配与试验坡度核查记录** | · **标准地形零改动**：严格保留既有 `五山地貌` 与 `校园车行道` 主路 Z 高程，不修改公共地形网格。针对底本坡顶（`X = 588..616 m`）局部网格略高于插值剖面 `+7..+20.4 mm` 与路面 `2.2..3.9 cm` 拱冠隆起，跨路宽标线与减速丘统一按 `y_segs = 8` 贴合拱冠细分，平贴标线取 `dz = 0.025 m` 并关闭阴影投射（`visible_shadow = False`），兼顾全幅无沉地与日光下零浮空暗影；南侧挡土墙基脚统一深埋至地表以下至少 `0.506 m`（全段零悬空）；东泳池段北人行道严格限位 `Y ≤ -471.25 m`（留足 `eastpool` 南墙净距）。<br>· **为何停用 `--slope-exp` 试验副本**：针对 R74.4 桥东引道接近桥口处相对实拍略陡的纵坡，曾制作仅限本地试验的 `--slope-exp` 参数（对 `X < 562 m` 做 C1 平滑垂向压低）并执行三帧 A/B 对照与 `verify_slope_exp.json` 核验。实测证实：① 虽衔接平滑无台阶/裂缝，但对桥顶天际线的拉平幅度极微；② 引入两个明确副作用——未同步降高的桥西外部域建筑反而多露出约 `0.75 m`，且局部点位变形破坏了邻近桥头林木的共享网格实例化（`uniqueMeshes` 由 `95` 增至 `112`），并越界改动了 `紫荆桥 · 实拍精修` 与 `校园车行道`。因此**正式方案默认停用 `--slope-exp`，坚持零改动标准地形**；桥西纵坡调整留待后续跨模块地形协作另议。 |
| **③ 比例估算与待现场补拍复核项** | ① **龙门架 LED 屏两行绿字确切文案**：实拍画面受行驶模糊与阴天反光影响未能逐字辨清，暂按校内测速路段通例采用「测速路段 / 减速慢行」占位；<br>② **南侧毛石挡墙被树冠遮挡段的局部顶高与泄水孔间距**：树冠茂密段依据两侧可见段与地形剖面顺滑插值；<br>③ **桥前南侧上坡台阶精确级数与尺寸**：当前按实测 `2.36 m` 总高差与可见坡度建为 15 级，待现场近拍数级复核；<br>④ **北侧红砖围墙方柱间距、红木花箱尺寸（当前 `1.30 × 0.52 × 0.68 m`）及白拱护栏单片宽/拱高**：据多视角透视比例拟合；<br>⑤ **沿线局部临时施工点撤场后的路缘石、雨水口与铺装收口细部**：实拍时偶有临时围挡/锥桶，待无施工新素材补拍核实；<br>⑥ **桥西外部域（`X < 550 m`）远景建筑与桥面纵坡**：属邻域模块范围，本模块仅做桥东侧高大屏树柔化边界，绝不越界修改外部域对象。 |

---

## 二、在仓库根目录复现

已在 **Windows + Blender 5.2.2 LTS + NVIDIA RTX 3080（Cycles OPTIX 降噪）** 实测通过。建模、装配与校验仅依赖 Blender 内置 Python（`render.py --compose-only` 拼图与视频合成模式另需系统 Python `Pillow` 与 `ffmpeg`）。

### 1. 独立空场景复建、校验与晴天预览

```sh
blender --factory-startup -b --python-exit-code 1 -P src/districts/taishan/zijing_east/build.py -- review/zijing_east/standalone --overwrite
blender --factory-startup -b review/zijing_east/standalone/taishan-zijing-east.blend --python-exit-code 1 -P src/districts/taishan/zijing_east/verify.py -- review/zijing_east/standalone/verify_standalone.json
blender --factory-startup -b review/zijing_east/standalone/taishan-zijing-east.blend --python-exit-code 1 -P src/districts/taishan/zijing_east/render.py -- --mode daylight --out review/zijing_east/standalone/daylight --views overview_se,gantry_planters_hero --res 1280x720 --samples 32
```

### 2. 本地分区上下文装配、校验与双光影渲染

以下命令供已有本地裁切底本（`local_scene.blend`）的维护者复测。仓库不分发母工程底本，独立复建无需该文件。

```sh
blender --factory-startup -b --python-exit-code 1 -P src/districts/taishan/zijing_east/build.py -- --context review/zijing_east/local_scene.blend --out review/zijing_east/final/zijing_east_context.blend --overwrite --verify-out review/zijing_east/final/verify_context.json
blender --factory-startup -b review/zijing_east/final/zijing_east_context.blend --python-exit-code 1 -P src/districts/taishan/zijing_east/verify.py -- review/zijing_east/final/verify_context.json
blender --factory-startup -b review/zijing_east/final/zijing_east_context.blend --python-exit-code 1 -P src/districts/taishan/zijing_east/render.py -- --mode daylight --out review/zijing_east/final/daylight --views all --res 1920x1080 --samples 48
blender --factory-startup -b review/zijing_east/final/zijing_east_context.blend --python-exit-code 1 -P src/districts/taishan/zijing_east/render.py -- --mode overcast --out review/zijing_east/final/overcast --all-frames --res 960x540 --samples 32
```

如需在不重新装入 `eastpool` / `weststand` 时单独验证本段，可附加 `--no-neighbors`。

---

## 三、脚本分工、三轮视觉迭代与最终实测指标

### 1. 目录文件与模块分工

- `__init__.py`：对外暴露 `install_geometry(parent=None)` 装配入口。
- `config.py`：内嵌逐 2 m 道路与南北地表剖面表（`X = 550..790 m`）、41 键材质清单、龙门架/花箱/路灯/标志牌/标线坐标、支路与邻域边界、`PRUNE_BOXES` 局部裁面框、8 组晴天验收机位与 46 帧校准外参。
- `geom.py`：纯 Blender BMesh 局部米制几何库（闭合长方体、沿坡变宽带 `add_ribbon` 横向细分、贴地多边形、平滑渐细管与 `glyphs.json` 立体/平面文字生成）。
- `materials.py`：严格锁定的 **41 款**纯程序化 PBR 材质库（硬景铺装 11、护栏与市政家具 13、路面标线与交通标识 12、刷白树干与透光阔叶绿化 5）。
- `hardscape.py`：双侧立缘石与雨水口、红砖/浅粉人行道与盲道、南侧收分毛石挡土墙、桥前 15 级带扶手上坡台阶、北侧顺坡递减毛石台基与红砖柱金属栅栏围墙、桥前深绿护栏、芷园不锈钢护栏与竖排金字「芷 / 园」。
- `street_furniture.py`：限速 30 测速龙门架、16 只红棕木条花箱与 380 片碎叶灌木、机非白拱护栏与水滴防撞柱、全段贴地标线/斑马线/减速带/测速识别区/12 处平贴井盖、16 杆白弯臂路灯、10 面交安牌与市政小品。
- `foliage.py`：基于 `random.Random(20261226)` 的确定性林木实例化体系——5 种刷白行道树原型 + 1 棵桥头微斜粗干修剪特征树（共 42 棵）+ 3 种山坡/背景乔木原型（51 棵）+ 2 种灌木原型（122 丛），严守车行道与龙门架视线净空。
- `build.py`：独立空场景与 `--context` 上下文装配总控（旧对象隐藏、局部 XY 裁面、`eastpool`/`weststand` 隔离导入、内置自检与 `.blend` 保存）。
- `verify.py`：零退化面、必选构件齐全度、车行道与龙门架净空、南北高差与墙脚埋深、东泳池边界限位及上下文裁面零残留自动断言。
- `render.py`：强制启用 Cycles GPU（OPTIX/CUDA + 降噪）的晴天 Nishita 8 视角与阴天同机位批量渲染，以及可选的双拼/三拼图与 H.264 MP4 合成脚本。
- `glyphs.json` & `OFL-Noto.txt`：内置 **79 字**中文/数字/箭头矢量轮廓及 SIL OFL 1.1 许可全文。

### 2. 三轮视觉检视迭代摘要

- **Round 1（6.4 / 10）**：全段骨架、两侧落差与邻域接口达标，但逐帧严苛盲审暴露 8 项 P0 缺陷——大尺寸折纸状叶卡与零厚度 SSS 橙红伪影、花箱球体绿篱、检查井盖平滑法线鼓包、跨路宽黄减速标线沉入路面拱冠、测速识别区偏大贴线带浮空暗影且「减速慢行」撞白虚线、2 处验收机位穿模/遮挡、阴天整体欠曝死黑、东实前低花坛裸绿斜坡；同期完成 `--slope-exp` 试验评估并决定停用。
- **Round 2（8.3 / 10，核心视觉维度较 Round 1 跃升 +2.3 分）**：彻底根治 7/8 项 P0（叶卡缩至 `0.14..0.28 m` 并改用 `Translucent` 透光、花箱升级为 18 细茎 + 380 片碎叶真灌木、井盖平贴哑光、跨路宽标线 `y_segs = 8` 全幅贯通、救活 2 处验收机位、阴天提亮通透对齐实拍、东实前补满低矮灌木；同步修正竖排「芷 / 园」金字与「紫荆桥 / 东实↑」绿指路牌）。
- **Round 3（终版收口）**：消除最后 5 处细节瑕疵——将「测速识别区」西移至 `X = 597.8..611.6 m` 实现 `t = 40 s` 全部 5 字完整入画；统一花箱周边与晴天黄漆色相并关闭平贴标线投射阴影彻底去色差去暗影；西调 `cw_zhiyuan_west` 与 `sb_pool_east` 对齐 `t = 05 s` 构图并断开减速丘上的重叠黄实线；将北侧 `X = 578` 路灯西移至 `574.8 m` 消除与桥头斜树的视线重合且舒展截桩萌枝；桥前补全至 7 对共 16 只花箱纵深节奏，并微调树冠密度与晴天蔚蓝天空。

### 3. 最终实测校验指标（`verify_context.json`）

| 检查维度 | 实测结果 |
| --- | --- |
| 校验状态 | `ok = true`，`failures = []`，`zeroAreaFaces = 0` |
| 网格规模 | `299` 个网格对象、`95` 个唯一网格（唯一网格 `305,477` 顶点 / `197,261` 面 / `310,620` 三角面；含枝叶实例化总计 `2,265,107` 顶点 / `1,209,627` 面 / `1,400,552` 三角面；后续面向网页轻量版可通过收减单枝叶簇分段快速压面） |
| 空间包围盒 | `X ∈ [549.779, 784.000] m`，`Y ∈ [-510.523, -464.600] m`，`Z ∈ [1.387, 23.766] m` |
| 设施与绿化数量 | `planters = 16`，`streetLamps = 16`，`trafficSigns = 10`，`stairsRiseM = 2.36 m`，`streetTreesTotal = 42`（南 22 / 北 20），`hillTreesSouth = 31`，`hillShrubsSouth = 80`，`bgTreesNorth = 20`，`bgShrubsNorth = 42`，`bridgeNorthFenceX = [558.468, 613.532]` |
| 高差与接地安全 | 北侧毛石台基高差：`X = 684 m` 为 **`+1.42 m`**，`X = 618 m` 递减至 **`+0.0209 m`**；南侧挡墙基脚最浅埋深 **`-0.5057 m`**（全段零悬空） |
| 净空与邻域兼容 | `corridorBlockedCount = 0`；龙门架横梁最低净空 **`4.1896 m`**；东泳池段北人行道限位 `Y = -471.25 ≤ -471.20 m`；`eastpoolInstalled = true`、`weststandInstalled = true`、`zijingBridgePreserved = true`；局部裁面旧网格残留全部为 `0`（`行道路灯: 0`、`R74 · 落差保护 · 临边立柱及双道栏: 0`、`中心虚线: 0`），`retiredVisible = []` |

独立空场景校验（`verify_standalone.json`）在全部几何、净空与高差指标上与上述完全一致（`ok = true`，`failures = []`）。

---

## 四、许可与第三方署名

- 本目录全部 Python 脚本（10 个 `.py` 文件）采用 `GPL-3.0-only`（见各文件头 SPDX 声明）。
- [glyphs.json](glyphs.json)（79 字矢量轮廓）提取自 Blender 5.2 内置 Noto Sans CJK Regular，遵循 [SIL Open Font License 1.1](OFL-Noto.txt)。
- 道路与邻域基准轮廓源自校园底本与 [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)，采用 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)。
- 本模块未向仓库拷入任何外部照片、实拍素材或私人路径记录。
