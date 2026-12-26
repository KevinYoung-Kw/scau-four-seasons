# 五山 · Wushan

**[引擎源码](engine/)** · [进入《游历五山》](https://kevinyoung-kw.github.io/scau-four-seasons/play.html) · [选出发点](https://kevinyoung-kw.github.io/scau-four-seasons/explore.html) · [成就系统](game/FOOTPRINTS.md) · [自己做玩法](game/) · [建模与下载](docs/REBUILD.md) · [参与共建](CONTRIBUTING.md)

**五山是用 TypeScript、Three.js 和 Rapier 编写的开源三维游戏引擎。** 《游历五山》是它的第一部作品。你可以骑小蓝进体育馆，带着篮球穿过校区，也可以在自己的分支上改掉球的弹性、替角色加一个动作，或者把熟悉的宿舍楼带进来。

<p align="center">
  <a href="https://kevinyoung-kw.github.io/scau-four-seasons/"><img src="docs/play/home.jpg" width="49%" alt="游历五山首页，进入游戏或打开地图"></a>
  <a href="https://kevinyoung-kw.github.io/scau-four-seasons/play.html#admission"><img src="docs/play/portrait.jpg" width="49%" alt="五山照相馆，在自己的纪念学生证上选择形象和穿着"></a>
</p>

引擎、玩法和校园建模都在本仓库的 **[`main`](https://github.com/KevinYoung-Kw/scau-four-seasons/tree/main)** 分支。请从这里 Fork，向同一个仓库提交 PR。[`gh-pages`](https://github.com/KevinYoung-Kw/scau-four-seasons/tree/gh-pages) 存放网页发布文件。本项目由社区制作，非学校官方产品。

## 源码试玩 · 紫荆桥东引道、东区运动场和载具物理

在仓库根目录安装依赖，构建到一个新目录。

```sh
npm --prefix engine ci
python3 -I tools/gamekit/build.py --source --track --out ./local-physics --serve 8765
```

- [紫荆桥东引道](http://127.0.0.1:8765/play.html#district.eastapproach.gantry)从测速架起步，往芷园方向经过分隔花箱、两处减速丘，到[南侧斑马线](http://127.0.0.1:8765/play.html#district.eastapproach.crossing)。桥身沿用已有精修版。[查看装配与偏差](docs/model-deviations/zijing-bridge.md#东引道与芷园路口)。
- [运动场北侧](http://127.0.0.1:8765/explore.html#district.northfield.fitness)可选健身带、北篮球场和大屏。穿过球场西南角的网门就能走回跑道。
- [校园驾驶](http://127.0.0.1:8765/play.html#campus.js.north)中，每辆车分别记录碰撞和损伤。按 **P** 打开「紫荆出行」查看车况、维修当前车辆。
- [载具试车场](http://127.0.0.1:8765/track/)可以切换车型、试驾、回看碰撞。只玩校园时可省略 `--track`。新增车型或调整碰撞行为，请看[载具物理指南](engine/docs/physics.md)。

## 成就系统 · 五山足迹

[进入游戏](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#arena-garage)，按 **P** 或点手机图标，打开 **五山足迹**。校园里有 17 枚成就，其中 4 枚隐藏。想拿第一枚，去「紫荆出行」叫一辆小蓝，靠近按 **E** 上车，就能解锁「拧动电门」。

<p align="center">
  <a href="docs/play/footprints-first-ride.jpg"><img src="docs/play/footprints-first-ride.jpg" width="49%" alt="骑上小蓝时，画面上方解锁成就「拧动电门」"></a>
  <a href="game/FOOTPRINTS.md"><img src="docs/play/footprints-west-award.jpg" width="49%" alt="打开游戏手机，五山足迹显示已收集 2 枚，共 17 枚"></a>
</p>

在「已获得」里能回看解锁时的照片。喜欢安静漫游，可以关掉留影，或把提醒调成「静默收藏」。

[成就清单](engine/content/packs/campus.footprints.json) · [给自己的玩法加成就](game/FOOTPRINTS.md) · [解锁逻辑](engine/src/systems/milestones.ts)

## 校园漫游

**[走过精修紫荆桥](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#campus.zijing)**　从西侧蓝牌上桥，沿藤架外的人行道步行。骑小蓝走花槽内侧的非机动车道，开车可从西接路感受减速带。[桥面、物理与路测](docs/model-deviations/zijing-bridge.md#主游戏装配)

**[去华山快递站开轻卡](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#huashan.driver)**　到蓝色厢式轻卡车门旁按 **E** 上车。驾驶中可以在手机「紫荆出行」里选择「重置车辆」。也可以走进[取件区](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#huashan.shelves)，或去[华山下院](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#huashan.shedwalk)沿 49 级楼梯上到校道。

**[去泰山快递站取件区](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#district.tsexpress.hall)**　从 18 栋旁的主厅沿原楼梯走到[蓝棚寄件区](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#district.tsexpress.canopy)。[点位依据及实景偏差](docs/model-deviations/taishan-express.md)

**[从东门入校](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#district.huijinggate.entry)**　沿闸机步行进东广场，或召车过抬杆，然后向左转进[林下停车场](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#district.huijinggate.parking)。两排车位都可以开进去。[东门装配记录](docs/model-deviations/east-gate.md)

**[西北广场自由清运](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#clean.start)**　按 **E** 骑上青柠清运车，按 **T** 开启接桶，再从分类桶旁经过。按 **Y** 逐个松开尾桶。原地巡回的示范车已移到[可选示例](engine/docs/collection.md)。

**[开进体育馆地库](engine/docs/grounds.md#体育馆地下车库)**　沿北广场东侧的坡道开下去，试着停进 D57，步行从楼梯上到球场。地库里也有 14 辆共享车。用[手柄](engine/README.md#手柄操作)时，**Y** 上下车，方向键 **↑** 打开手机，**A** 确认，**B** 返回。

**[去创客空间看夜景](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#district.maker18.door)**　按 **P** 点手机顶部的天气卡片，选「夜晚」，再按 **C** 走进展厅。也可以沿着[启林南连廊](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#district.qilin36.gallery)散步，或去[华山中庭](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#campus.hs.yard)看树影。[拖动对比 16 处新旧画面](https://kevinyoung-kw.github.io/scau-four-seasons/studies/) · [给模型接灯光](engine/docs/practical-lighting.md)

**[去四楼约阿澄打球](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#sport.bird.4)**　到场边长凳旁按 **E**，按 **1 / 2 / 3** 选练习、友谊或挑战。等阿澄起身、双方走到发接球区，按 **J** 发长球、**R** 发短球，高点按 **K** 扣杀。先得五分。按 **X** 可以提前结束。[单打操作与接入](engine/docs/badminton-singles.md)

**[坐紫荆小巴](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#shuttle.taishan9)**　站在路边面向驶近的小巴，按 **E** 招手。也可按 **P** 打开「呼叫小八」，选站候车。到右侧踏步旁按 **F** 上车，再在手机里选「到站下车」。[五站环线与乘车](engine/docs/zijing-loop.md)

**[去六一踢球](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#liuyi.kickoff)**　球旁按 **1** 自己踢，接着按 **2** 练点球、**3** 练任意球。按 **X**、**Esc** 或点记分条旁的「退出练习」可随时离开定位球练习。走到门边，按 **E** 找阿潘约五人制。用方向键移动，**S** 传球、**D** 蓄力射门，**T** 切换键位。[操作与开放接口](engine/docs/football.md) · [看台与场地](docs/model-deviations/liuyi.md) · [提袋上车与车顶载物](engine/docs/baskets.md)

**坐车看校园**　坐上驾驶位，按 **M** 标记目的地，回到游戏后按 **I** 沿导航行驶，按 **O** 开关电影跟拍。手动转向、给油或刹车都能接管。手机在「紫荆出行」里操作。遇到走不通的路，车辆会先停下来。[驾驶控制](engine/src/systems/autodrive.ts) · [跟拍镜头](engine/src/view/travelShot.ts)

**查模型和素材**　从[在线美术库](https://kevinyoung-kw.github.io/scau-four-seasons/art/)查运行版和共建原件。可以直接打开[星湖桥模型](https://kevinyoung-kw.github.io/scau-four-seasons/art/#model.hsarch)、[华山东片源文件](https://kevinyoung-kw.github.io/scau-four-seasons/art/#project.huashan.precinct)，或到[北弯小球门](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#district.liuyiprops.arrival)看本次接入的场地器材。

**华山新路**　从[星湖石拱桥](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#huashan.bridge)走向西园，沿途可去[新学活](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#huashan.activity)、[华山田径场西看台](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#huashan.stands)。两座圆廊门厅分别在[华山 8、9 栋](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#campus.hs.d08-09.lobby)与[华山 10、11 栋](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#campus.hs.d10-11.lobby)。[15 栋](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#campus.hs.d15.court)从架空层前出发。[接入与实景偏差](docs/model-deviations/huashan-east.md)

**宿舍与档案馆**　[华山 12 栋](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#district.hs17.open) · [华山 13 栋](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#district.hs17.mixed) · [天河区国家档案馆](https://kevinyoung-kw.github.io/scau-four-seasons/explore.html#district.tianhe.arrival)。去中心区的[华农档案馆](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#district.archives.atrium)请选「门厅」。[查投稿与运行模型的对应关系](engine/docs/campus-art.md)

**本次发布**　[校园光影、树冠与展陈 · 2026-12-21](https://github.com/KevinYoung-Kw/scau-four-seasons/tree/wushan-engine-20261221.3/engine) · [整仓源码 ZIP](https://github.com/KevinYoung-Kw/scau-four-seasons/archive/refs/tags/wushan-engine-20261221.3.zip) · [网页版本与校验值](game/runtime.lock.json) · [同机位对照与验收](engine/docs/visual-fieldwork.md) · [本版改动](https://github.com/KevinYoung-Kw/scau-four-seasons/compare/wushan-engine-20261221.2...wushan-engine-20261221.3)

**上一版**　[四楼羽毛球、紫荆小巴与手机更新 · 2026-12-21](https://github.com/KevinYoung-Kw/scau-four-seasons/tree/wushan-engine-20261221.2/engine) · [整仓源码 ZIP](https://github.com/KevinYoung-Kw/scau-four-seasons/archive/refs/tags/wushan-engine-20261221.2.zip) · [当时的网页版本](https://github.com/KevinYoung-Kw/scau-four-seasons/blob/wushan-engine-20261221.2/game/runtime.lock.json) · [握拍和脚步修订](https://github.com/KevinYoung-Kw/scau-four-seasons/compare/wushan-engine-20261221.1...wushan-engine-20261221.2)

**版本存档**　[六一球场、自动驾驶与电影跟拍 · 2026-12-20](https://github.com/KevinYoung-Kw/scau-four-seasons/tree/wushan-engine-20261220.5/engine) · [整仓源码 ZIP](https://github.com/KevinYoung-Kw/scau-four-seasons/archive/refs/tags/wushan-engine-20261220.5.zip) · [对应的网页构建](https://github.com/KevinYoung-Kw/scau-four-seasons/tree/5417e6b3c423a7a7aa2531429e7c2996af0d3350)

**版本存档**　[华山新路与五人制跟拍 · 2026-12-20](https://github.com/KevinYoung-Kw/scau-four-seasons/tree/wushan-engine-20261220.4/engine) · [整仓源码 ZIP](https://github.com/KevinYoung-Kw/scau-four-seasons/archive/refs/tags/wushan-engine-20261220.4.zip) · [对应的网页构建](https://github.com/KevinYoung-Kw/scau-four-seasons/tree/3695e930266fda3b65f0efa6b550f50982c011f6)

**版本存档**　[定位球、华山宿舍与天河区馆 · 2026-12-20](https://github.com/KevinYoung-Kw/scau-four-seasons/tree/wushan-engine-20261220.3/engine) · [整仓源码 ZIP](https://github.com/KevinYoung-Kw/scau-four-seasons/archive/refs/tags/wushan-engine-20261220.3.zip) · [对应的网页构建](https://github.com/KevinYoung-Kw/scau-four-seasons/tree/2bd9d9cf0d01e1b922c8fb7d5d8e775a4f2071c0)

**版本存档**　[六一足球与校园载运 · 2026-12-20](https://github.com/KevinYoung-Kw/scau-four-seasons/tree/wushan-engine-20261220.2/engine) · [整仓源码 ZIP](https://github.com/KevinYoung-Kw/scau-four-seasons/archive/refs/tags/wushan-engine-20261220.2.zip) · [对应的网页构建](https://github.com/KevinYoung-Kw/scau-four-seasons/tree/29d20d2b2f4a82e987e95c659dc99cf56b336f2d)

**版本存档**　[高清传送与人物工坊 06 · 2026-12-20](https://github.com/KevinYoung-Kw/scau-four-seasons/tree/wushan-engine-20261220.1/engine) · [整仓源码 ZIP，含校园素材](https://github.com/KevinYoung-Kw/scau-four-seasons/archive/refs/tags/wushan-engine-20261220.1.zip) · [对应的网页构建](https://github.com/KevinYoung-Kw/scau-four-seasons/tree/5ca682312eb32dbcde957ea7e5d83b1e31c541ac) · [旧作《五山来信》及当时的 README](docs/archive/letters.md)

**试一次跨区传送**　从[西园湖侧广场](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#campus.xy.fan)出发，按 **M** 打开地图，搜索「四柱半圆门廊」，选启林南 37 栋的「直接到达」。镜头会拉远俯瞰校园，再推近到门廊。点击画面或按 **Esc** 可跳过镜头，游戏会等地面加载好再落地。想回西园，按 **P** 打开手机，选「回到上次位置」。

## 选一件想做的事

先查[可复用的引擎能力和示例](docs/REUSE.md)。尽量沿用已有实体、组件和事件，后续一次改进就能惠及多个玩法。有缺口请[提引擎特性 Issue](https://github.com/KevinYoung-Kw/scau-four-seasons/issues/new?template=engine.yml)。

| 想做什么 | 入口 | 在哪里验证 |
| --- | --- | --- |
| 给玩法添加成就、累计进度或隐藏线索 | [五山足迹](game/FOOTPRINTS.md) · [示例包](game/examples/footprints.json) | 在玩法包声明 `milestones`，复用收藏册、提示和留影 |
| 写活动、手机应用、任务或区域触发 | [玩法包指南](game/README.md) · [七个可拆用示例](game/examples/) | [game/packs](game/packs/) · Fork 里的 Game Preview |
| 加动作、物理、计分或新的事件 | [引擎开发](engine/README.md) · [运行时](engine/src/kernel/) · [交互系统](engine/src/systems/) | [无画面测试](engine/tests/) 和浏览器 |
| 改人物、镜头、声音和界面 | [画面](engine/src/view/) · [界面](engine/src/ui/) · [客户端](engine/src/app/) | 桌面与触屏、第一和第三人称 |
| 改楼、路面、场馆或载具 | [建模源码](src/) · [模型](models/) · [十区进度](#建模进度) · [十四号楼与燕山研宿 8 栋接入示例](docs/model-deviations/exteriors.md) | [提取局部再回装](tools/site_patch/README.md) · [登记偏差](docs/model-deviations/) |
| 让 Agent 接手 | [仓库说明](AGENTS.md) · [创作接口](engine/src/authoring/) · [事件](engine/docs/event-author.md) | 预演变更、检查来源、模拟与撤销 |
| 改首页、四季影集或出发点 | [首页源码](tools/landing/) · [地点和预览图](tools/landing/atlas/) | [整站构建与入口检查](tools/landing/README.md) |

### 从源码启动

使用 Node.js 22 或 24。以下命令只取当前版本，日常运行无需 Blender、私仓权限或 API Key。

```sh
git clone --depth 1 https://github.com/KevinYoung-Kw/scau-four-seasons.git
cd scau-four-seasons/engine
npm ci
npm run dev
```

打开 [本地游戏](http://127.0.0.1:4187/)。首访可以自己捏脸、拍一张纪念学生证，也可直接进校。按 **P** 打开手机，**M** 看地图，**Z** 切换小地图，**C** 切换视角，**L** 释放鼠标。

### 自己写第一个玩法

在仓库根目录使用 Python 3.10+。下面三条命令会生成一个[可以继续改的 JSON 包](game/packs/)，检查它，再用公开运行版试玩。首次预览需要 Git 下载游戏资源。

```sh
python3 -I tools/gamekit/new.py --id my.walk --title 亭边小坐 --place garden.zone.pavilion --place garden.seat.1
python3 -I tools/gamekit/build.py --check
python3 -I tools/gamekit/build.py --serve
```

打开 [试玩页](http://127.0.0.1:4187/play.html)，按 **P** 选择「亭边小坐」。想换地点，用 `python3 -I tools/gamekit/new.py --list garden` 查询可用 ID。只想先看内容，在生成命令末尾加 `--preview`。已有同名包时工具会保留原文件。

**要改底层规则也可以。** 例如[这个测试](engine/tests/contributions.test.ts)让玩家站在原地，球进入区域、停稳、离开，各产生一次事件。要加入脚部动作、触球冲量或判断球是否完整越过门线，直接改[物理世界](engine/src/kernel/world.ts)、[输入与命令](engine/src/kernel/protocol.ts)和[事件目录](engine/src/kernel/catalog.ts)，带着复现步骤和测试提 PR。

### 预览自己的完整网站

在仓库根目录安装依赖并构建。成品包含首页、影集、选点、引擎、校园和你的玩法，放在空的 `_site/` 目录里。

```sh
npm --prefix engine ci
python3 -I tools/gamekit/build.py --source --out _site --serve 4287
```

打开[本地首页](http://127.0.0.1:4287/)。也可在自己 Fork 的 **Actions → Game Preview** 构建下载包，或[部署到自己的 GitHub Pages](game/README.md#试玩投稿与上线)。普通 PR 只运行检查，官网由维护者复测后发布。

[首页与四季影集](https://wushan.kw-aigc.cn/) · [五山作品展](#五山作品展) · [旧作《五山来信》归档](docs/archive/letters.md)

<details>
<summary><strong>代码、建模与素材许可</strong> · 分发与商用条件</summary>

#### 使用与商用

个人、公益和商业项目都可以按下表使用代码和提示词，无需另行申请。也欢迎你[介绍你的项目](https://github.com/KevinYoung-Kw/scau-four-seasons/issues/new?title=%E5%95%86%E7%94%A8%E4%BA%A4%E6%B5%81)。

| 你要使用的内容 | 许可 | 使用要求 |
| --- | --- | --- |
| Blender 脚本和配套模块 | [GPL-3.0-only](LICENSE) | 分发时保留声明，按 GPLv3 提供相应源码。 |
| [五山引擎](engine/LICENSING.md)原创程序、独立工具和网页客户端代码 | [MIT](LICENSE-MIT) | 分发时保留版权和许可声明。 |
| 原版提示词和模板 | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.zh-hans) | 署名 KevinYoung-Kw，附上原文和许可链接，注明改动。 |

各脚本以文件开头的许可标识（SPDX）为准。模型、地图、配乐和品牌标识请分别核对来源。第三方素材沿用各自许可。

[车模来源](models/README.md) · [引擎与素材许可](engine/LICENSING.md) · [地形数据来源](src/campus/terrain74/CREDITS.md)

「建模进度」的四张图来自项目渲染。SCAU 字标由几何线条绘成，中文标题用[思源宋体](https://github.com/adobe-fonts/source-han-serif/blob/release/LICENSE.txt)，五号楼拆解图用[思源黑体](https://github.com/adobe-fonts/source-han-sans/blob/release/LICENSE.txt)。

地图数据 © [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)（[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)）。补充轮廓来自 [East Asian Buildings](https://doi.org/10.5281/zenodo.8174931)（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）。

</details>

## 建模进度

<p align="center">
  <picture id="华农四季数字校园">
    <source media="(prefers-color-scheme: dark)" srcset="docs/cover-dark.jpg">
    <img src="docs/cover.jpg" width="100%" alt="SCAU 华南农业大学四季数字校园。四张渲染图从左到右是行政楼、五号楼、牌坊门和惠泽亭。">
  </picture>
</p>

以下统计按 Blender 整校工程的**独立外模**计算。游戏里能否进入、是否有碰撞，以及调查记录是否关联了来源，分别核对。选点页含南区、中心区、泰山、启林南、燕山和华山的 [35 处地点、95 个起点](https://kevinyoung-kw.github.io/scau-four-seasons/explore.html)。进游戏后可以在地图里搜索 200 个开放旅行点。

**12 月 19 日 · 全校登记的 372 栋楼里，41 栋有独立外模，占 11.02%。** [按楼名或编号查进度](docs/progress/districts/exteriors.csv)

其余 **331 栋**里，182 栋已有通用楼体，26 栋还在核对楼号或位置，123 栋暂时没在整校工程里找到对应模型。这个比例只看楼栋外形。楼里能走到哪一层、门前的台阶有没有接上坡道，还要另外核验。

南区、中心区、泰山和启林南共 86 栋，已有 28 栋独立外模。比如启林南 **32 至 36 栋**已经连同外廊放进整校，**31、37、40 栋**还在单独试装。竹园宾馆在 R80 工作副本里校正了南门朝向，A、B、C 栋的门牌仍待确认。

[四区近况与缺项](docs/progress/README.md#四区近况) · [十区进度](docs/progress/districts/README.md) · [R79 同机位对照](docs/progress/r79/README.md) · [整校装配脚本](src/districts/integration79/README.md) · [统计方法](docs/progress/districts/README.md#怎么算)

### 在地图上找一栋楼

点开地图就能查看对应片区的清单。地图颜色保留 R74.4 核查时的分类，数字是清单编号的末三位。比如启林南图上的 **009** 对应 **QN-009**，也就是学生宿舍 **33 栋**。

<p align="center">
  <a href="docs/progress/districts/audit/qilin_south.md"><img width="382" src="docs/progress/districts/audit/qilin_south.svg" alt="启林南楼栋图，教五在左，右侧是真维斯候选位置、荷园和宿舍区"></a>
  <a href="docs/progress/districts/audit/songshan.md"><img width="382" src="docs/progress/districts/audit/songshan.svg" alt="嵩山楼栋图，左下角的 001 和 002 分别是三角市和绿榕园"></a>
</p>

[十区总表](docs/progress/districts/README.md) · [宿舍楼号](docs/progress/districts/dormitories.csv) · [五山基地](docs/progress/districts/README.md#五山基地) · [校道清单](docs/progress/districts/roads.csv)

<details>
<summary>按片区打开地图和楼栋清单</summary>

[中心区](docs/progress/districts/audit/center.md) · [南区](docs/progress/districts/audit/south.md) · [历史建筑区](docs/progress/districts/audit/history.md) · [华山](docs/progress/districts/audit/huashan.md) · [嵩山](docs/progress/districts/audit/songshan.md)

[泰山](docs/progress/districts/audit/taishan.md) · [启林北](docs/progress/districts/audit/qilin_north.md) · [燕山](docs/progress/districts/audit/yanshan.md) · [启林南](docs/progress/districts/audit/qilin_south.md) · [茶山](docs/progress/districts/audit/chashan.md)

</details>

<a id="参与贡献"></a><a id="两种共建方式"></a>

## 完善校园模型

[已登记的 92 栋学生宿舍](docs/progress/districts/README.md#宿舍)都可以按片区查找。想补一处细节，先看[独立外模清单](docs/progress/districts/exteriors.csv)、当前引擎和开放中的 PR，欢迎从你住过的那栋楼开始。

- 记得宿舍入口朝哪边、三角市哪两家店挨着，可以[补充照片或线索](https://github.com/KevinYoung-Kw/scau-four-seasons/issues/new?template=campus.yml)。写清地点、大概年份和观察方向就行。附图请去掉定位，遮住人脸、车牌和学号。
- 想补一段走廊或一排阳台，可以[按片区找模型和投稿](docs/progress/districts/README.md#各片区还缺什么)，直接[提 PR](CONTRIBUTING.md#修改模型)。标题像 **泰山 · 7 栋 · 调整西入口台阶** 这样写就行。还在做？先发草稿，邀请大家一起看。

## 成果展示

### 五号楼

![五号楼的屋面、楼体、门窗和台基分层展示，右侧是门廊的一跨](docs/five.jpg)

左图是[五号楼校史馆](src/campus/landmarks/landmarks.py#L325)的分层模型，从上到下能看到屋面、楼体、门窗和台基。右图画的是门廊两根柱子之间的结构，由 Nano Banana 3 参照渲染图绘制。

[下载五号楼分层模型](https://github.com/KevinYoung-Kw/scau-four-seasons/releases/download/blender-v1.0.0/Demo-five-layers.blend) · [其他单体模型](src/campus/terrain74/README.md#先选你想改的部分) · [地形和校道](src/campus/terrain74/README.md#只建地形校道和桥隧)

<details>
<summary>用脚本生成五号楼，分别编辑 12 个部件</summary>

安装 [Blender](https://www.blender.org/download/) 后，在终端运行下面三行命令。示例在 Blender 5.2.2 LTS 上测试过，无需另外下载素材。

```sh
git clone https://github.com/KevinYoung-Kw/scau-four-seasons.git
cd scau-four-seasons
blender --factory-startup -P src/campus/demo_five.py
```

按 **F12** 渲染。想从正面看，把[示例脚本](src/campus/demo_five.py)里的 `ANGLE` 改为 `0` 后重新运行。示例省略了封面里的门楣题字。

要看上图的四层拆解，在仓库根目录运行下面的命令。

```sh
blender --factory-startup -P src/campus/demo_five.py -- --explode
```

没有 Git，可以[下载源码 ZIP](https://github.com/KevinYoung-Kw/scau-four-seasons/archive/refs/heads/main.zip)，解压后进入项目目录，直接运行以 `blender` 开头的命令。如果终端找不到 `blender`，把它换成 Blender 可执行文件的完整路径。

</details>

<details>
<summary>用行政楼的实拍照片校准机位</summary>

[校准脚本](src/seasons/research/architecture/photocal/fit.py)用 52 个特征点拟合相机参数，另留 13 个点复核，估出的焦距约为 27.5 mm。在独立的 Python 3.13 环境中运行下面两行命令。

```sh
python3 -m pip install numpy scipy
python3 src/seasons/research/architecture/photocal/fit.py
```

</details>

<a id="骑小蓝"></a>

### 骑小蓝或小黄

| [小黄和小蓝的 Blender 模型](models/) | [从牌坊出发，在线骑一圈](https://wushan.kw-aigc.cn/#gate) |
| :---: | :---: |
| [![小黄和小蓝并排停放的模型渲染](docs/ride/bikes.jpg)](models/) | [![骑小蓝穿过华农牌坊，在花坛边遇到校巴](docs/ride/through.webp)](https://wushan.kw-aigc.cn/#gate) |

[小黄](models/xiaohuang/)和[小蓝](models/xiaolan/)都能在 Blender 里编辑。打开手机选车或找车。走近座位按 **E** 上车，按 **W** 加速、**B** 打铃，再按 **E** 下车。

[车辆与物理](engine/docs/mobility.md) · [Blender 骑行镜头](src/campus/ride69/README.md) · [旧版操作与离线存档](docs/archive/letters.md)

<a id="用模型做点好玩的"></a>

做[早八游泳课](docs/progress/README.md#早上的游泳课)这段动画时，我们把镜头放在教二西侧的减速带旁。前轮先颠一下，过了将近半秒，后轮才跟上。想在现在的校园里做自己的路线，可以[编写一个带导航的活动](game/README.md)。

### 五山作品展

[看看大家的作品](https://github.com/KevinYoung-Kw/scau-four-seasons/issues?q=is%3Aissue%20label%3Ashowcase%20sort%3Acreated-desc) · [分享截图、视频或项目链接](https://github.com/KevinYoung-Kw/scau-four-seasons/issues/new?template=showcase.yml) · [投稿说明](docs/showcase/)

<details>
<summary>用这份提示词重建自己的学校</summary>

#### 复刻自己的校园

把【】里的内容换成你记得的地点和路线，再把这段话发给模型。也可以直接用[华农项目的完整提示词](PROMPT.md)。

> 我想用 Blender 重建【哪一年的哪所学校】，沿着【从哪里到哪里】再走一遍。我最想看见的是【一个拐角、一间教室，或你记得的某个细节】。请先帮我写一份可以照着做的三维重建提示词。
>
> 找同期地图、航拍、街景和校友照片，核对沿途楼距、坡度和树种。写清楚哪些有证据，哪些还得估。挑四处最容易认出学校的地方，按真实尺度用 Python 搭建可编辑的模型。把相机放在当年拍照的位置，对齐门窗、屋檐和地面，再走到背面检查。
>
> 按当地花期、树荫和日照安排四季。沿整条路连续试拍，检查树叶闪烁、路面倾斜和穿模。把修改前后的同机位画面、参考资料、工程和脚本一起保留。

</details>
