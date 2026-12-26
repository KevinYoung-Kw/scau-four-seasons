# 游历五山 · SCAU Wushan 共建手册

[项目首页](README.md) · [游玩指南](docs/play/) · [提交改动](CONTRIBUTING.md) · [复用与署名](#使用与商用)

## 先找一个熟悉的地方

在[校园美术库](https://kevinyoung-kw.github.io/scau-four-seasons/art/)搜地名。比方说，想把星湖桥放进自己的地图，可以对照[游戏用的桥](https://kevinyoung-kw.github.io/scau-four-seasons/art/#model.hsarch)和[华山东片的建模原件](https://kevinyoung-kw.github.io/scau-four-seasons/art/#project.huashan.precinct)。前者用来看实际装配，后者能查到源文件、作者和复建方法。

| 需要什么 | 从这里取 |
| --- | --- |
| 一栋能打开的楼 | [五号楼分层示例](#五号楼) · [综合体育馆工程](https://github.com/KevinYoung-Kw/scau-four-seasons/releases/download/blender-v1.0.0/Demo-arena.blend) |
| 一辆车、一扇门或一棵树 | [小蓝与小黄](models/) · [导出独立构件](engine/docs/campus-components.md#提取和更新构件) · [树木](engine/docs/trees.md) |
| 一段路或整座校园 | [地形、校道与桥隧](src/campus/terrain74/README.md#只建地形校道和桥隧) · [下载底本并复建](docs/REBUILD.md) |
| 给共建者核对细节 | [发校园线索](https://github.com/KevinYoung-Kw/scau-four-seasons/issues/new?template=campus.yml) · [登记建模偏差](docs/model-deviations/) |

## 用模型做点好玩的

做 [Counter-Strike 2 地图](https://steamcommunity.com/workshop/about/?appid=730)或[《求生之路 2》合作关卡](https://steamcommunity.com/workshop/about/?appid=550)，可以先拿一小块场地试跑。例如把五号楼的门廊和台阶放进测试地图，先看角色能否顺利穿门、上楼，再铺周围的路。

1. 用 Blender 打开工程，只选需要的建筑、地面和道具。保留一份原件，在副本里适配目标游戏的比例、朝向、材质和碰撞。
2. 在创意工坊简介、地图制作名单或随附的 `CREDITS.txt` 中写明[项目出处](README.md#用五山的模型做地图)。从[贡献者名单](README.md#contributors)和所用楼栋的提交记录核对作者，再按[原件许可](#使用与商用)补齐署名与所需文件。
3. 想让大家一起玩，欢迎在[五山作品展](docs/showcase/)贴上地图链接或一张实景截图。独立作品无需提交 PR。

这里提供建模素材。地图的玩法、出生点和打包发布由作者在目标游戏的工具中完成。

## 完善校园模型

### 在地图上找一栋楼

打开[十区地图](docs/progress/districts/)，按楼名查[校舍索引](docs/progress/districts/catalog.csv)或[宿舍表](docs/progress/districts/dormitories.csv)。例如启林南图上的 **009** 对应 **QN-009**，即学生宿舍 33 栋。楼栋编号、[地图轮廓号](docs/progress/districts/footprints.csv)和游戏出发点 ID 各有用途。

[启林南楼栋图](docs/progress/districts/audit/qilin_south.md) · [嵩山楼栋图](docs/progress/districts/audit/songshan.md) · [校道清单](docs/progress/districts/roads.csv) · [五山基地](docs/progress/districts/README.md#五山基地)

### 从取件到回装

从同版底本[单独取出目标](tools/site_patch/README.md)，锁定底座、道路和邻楼做参照。精修后按原编号放回副本，检查门槛、台阶、接缝和双向通行。发现偏差请[写明位置、差值、单位和成因](docs/model-deviations/)，附上同机位对照。可参考[十四号楼与燕山研宿 8 栋](docs/model-deviations/exteriors.md)。

[按模块找脚本](docs/REBUILD.md#按模块共建) · [原件与运行版](engine/docs/campus-art.md#共建工程与装配版本) · [地表装配](engine/docs/map-assembly.md) · [闪烁复测](engine/scripts/inspection/northEast/) · [提交模型](CONTRIBUTING.md#修改模型)

### 建模进度

[整校独立外模清单](docs/progress/districts/exteriors.csv)、[四区对照](docs/progress/r79/)与[游戏出发点](https://kevinyoung-kw.github.io/scau-four-seasons/explore.html)分别记录楼栋外形、底本装配和实际能去的地方。单间内景、通用楼体和试装图单列，进入游戏后还要核实可达楼层与出入口。

维护整校统计时，在[整校检查脚本](src/districts/integration79/check.py)登记已核实的编号和对象，运行 `python3 -B src/districts/integration79/check.py --write`。按[统计方法](docs/progress/districts/README.md#怎么算)更新片区记录和日期，附房与待确认的别名[另列](docs/progress/districts/additional.csv)。

## 五号楼

[下载分层模型 .blend](https://github.com/KevinYoung-Kw/scau-four-seasons/releases/download/blender-v1.0.0/Demo-five-layers.blend) · [建模源码](src/campus/landmarks/landmarks.py) · [更多单体](src/campus/terrain74/README.md#先选你想改的部分)

![五号楼的屋面、楼体、门窗和台基，右侧是门廊一跨](docs/five.jpg)

左侧是五号楼校史馆的分层模型。右侧门廊由 Nano Banana 3 参照渲染图绘制，仅供理解结构。

<details>
<summary>用 Blender 从源码打开五号楼</summary>

安装 [Blender](https://www.blender.org/download/)，在仓库根目录任选一条命令。第一条打开完整建筑，第二条把四层结构拉开，便于分别编辑 12 个部件。

```sh
blender --factory-startup -P src/campus/demo_five.py
blender --factory-startup -P src/campus/demo_five.py -- --explode
```

按 **F12** 渲染。把[示例脚本](src/campus/demo_five.py)里的 `ANGLE` 改为 `0` 可看正面。示例省略门楣题字。找不到 `blender` 时请换成可执行文件的完整路径。

</details>

<details>
<summary>用行政楼实拍校准机位</summary>

[校准脚本](src/seasons/research/architecture/photocal/fit.py)用 52 个特征点拟合机位，另留 13 个点复核，估出的焦距约为 27.5 mm。在独立的 Python 3.13 环境中运行。

```sh
python3 -m pip install numpy scipy
python3 src/seasons/research/architecture/photocal/fit.py
```

</details>

## 复刻自己的校园

把下面的地名和路线换成你的，再按需要参考[华农完整提示词](PROMPT.md)。

> 我想用 Blender 重建【哪一年的哪所学校】，沿着【从哪里到哪里】走一遍。我最想看见的是【一个拐角、一间教室，或记得的某个细节】。请先写一份三维重建方案。
>
> 用同期地图、航拍、街景和校友照片核对楼距、坡度和树种，分开列出证据与估算。先挑四处地标，用 Python 按真实尺度搭建可编辑模型。把相机放回拍照的位置，对齐门窗、屋檐和地面，再走到背面检查。
>
> 按当地花期、树荫和日照安排四季。沿整条路试走，检查树叶闪烁、路面倾斜和穿模，保留同机位对照、参考资料、工程和脚本。

## 使用与商用

个人、公益和商业项目都可以按各自许可使用下列代码和提示词。具体文件以文件头的 SPDX 标识、独立许可及作者说明为准。

| 使用内容 | 分发时请保留 |
| --- | --- |
| Blender 建模脚本和配套模块 | [GPL-3.0-only](LICENSE) 的版权与许可声明，按 GPLv3 提供相应源码。 |
| 五山引擎原创程序、独立工具和网页客户端代码 | [MIT](LICENSE-MIT) 的版权和许可声明。引擎中的例外见[分项说明](engine/LICENSING.md)。 |
| 原版提示词和模板 | 署名 KevinYoung-Kw，附[原文](PROMPT.md)和 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.zh-hans) 链接，标明改动。 |

**模型与美术素材**按原件逐项核对。项目署名见[首页示例](README.md#用五山的模型做地图)。如果素材注明了其他作者、许可、修改说明或源码提供要求，请随作品保留或提供相应内容。校徽、题字和品牌标识归各自权利人。

[校园模型与作者](engine/content/campus/CREDITS.md) · [载具与角色](engine/art/NOTICE.md) · [地形、影像与字体](src/campus/terrain74/CREDITS.md) · [声音及其他素材](engine/LICENSING.md#资源)

地图数据 © [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)，采用 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)。补充建筑轮廓来自 [East Asian Buildings](https://doi.org/10.5281/zenodo.8174931)，采用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。原四季封面（[浅色](docs/cover.jpg)、[深色](docs/cover-dark.jpg)）与五号楼拆解图分别使用[思源宋体](https://github.com/adobe-fonts/source-han-serif/blob/release/LICENSE.txt)和[思源黑体](https://github.com/adobe-fonts/source-han-sans/blob/release/LICENSE.txt)。
