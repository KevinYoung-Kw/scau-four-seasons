# 一起建华农

**想改哪儿就从哪儿开始。** 可以直接提 Pull Request（PR），无需提前登记。只做完一侧立面也欢迎发草稿。

[按片区找楼和投稿](docs/progress/districts/README.md#各片区还缺什么) · [找建模脚本](docs/REBUILD.md#按模块共建) · [给编程助手的说明](AGENTS.md) · [五山作品展](#五山作品展)

**用 AI 一起改？** 请先亲自看过最后的差异，写下别人怎样看到效果、测了什么、还有哪些不确定。只让 Agent 找改进点时，先保留为本地建议。维护者可用[共建审查 Skill 和 CI 指南](docs/MAINTAINERS.md)复核。

改动附带说明时，把玩家操作放进[游玩指南](docs/play/)，把模型来源和复建步骤放进[共建手册](REFERENCE.md)或对应模块。项目首页保留常用入口。

## 改五山引擎

先对照[共用能力清单](docs/REUSE.md)，找一个相近的成功例子。优先改数据或扩展现有接口，尽量让不同活动共用对话、输入、碰撞和事件。缺少共用能力时，先搜已有讨论，再[提交特性 Issue](https://github.com/KevinYoung-Kw/scau-wushan/issues/new?template=engine.yml)，附上场景、卡点和验收办法。能直接复用的改动照常提 PR。

从 [engine/](engine/README.md) 对应模块开始。给新能力提交最小复现、测试和来源说明，改动玩家操作时附键鼠和触屏结果。引擎和建模使用同一个仓库，同样向 `main` 发 PR。无需先要求维护者开放接口。

## 给《游历五山》写玩法

用 [玩法生成器](tools/gamekit/new.py) 查地点并写入自己的 `game/packs/*.json`。[第一个活动](game/README.md#写自己的包)包含手机入口、连续步骤和完成计数。运行 `python3 -I tools/gamekit/build.py --check`。只改 JSON 可用 `--serve`，一起改引擎或首页时先运行 `npm --prefix engine ci`，再用 `--source --serve`。

在自己的 Fork 用 **Game Preview** 生成下载包或发布到自己的 Pages。给主仓提 PR 时附上如何到达、怎样触发、离开后有什么变化以及实测范围。合入后由维护者复测，再单独发布到官网。无需官网 Actions 写权限，别把生成站点、缓存或令牌提交上来。

## 玩法声明

**凡是新增或改变玩法，都要在 PR 正文声明。** 只提交模型，但希望一并接入它的 NPC、载具行为或场景互动，也请填写[模板](.github/PULL_REQUEST_TEMPLATE.md)里的「玩法声明」。纯外观或文档改动可略过。

用玩家的视角写清谁在什么地方做什么、世界怎么回应、如何结束。按行为注明本次提交的文件、外部原型的固定提交与路径，或希望引擎补齐的部分。外部素材和代码写明来源、许可和署名。只供展示或留待以后做的内容请单列。不需要先学会引擎内部的接口。

> **示例 · 紫荆小巴**　泰山九栋，玩家选后排乘车。NPC 司机发车，下一站停稳后玩家能下车继续走。车模随本 PR 提交，司机和停站逻辑见所附 Fork 固定提交，校园线路待接入。练习环线仅供展示。

负责合入的维护者或 Agent 按[共建审查与接入流程](.agents/skills/wushan-maintain/SKILL.md#逐项接入声明的玩法)把声明的行为接回主游戏，并逐项给出复现结果。资产入库、玩法可玩和官网发布分别记录。

## 完善校园模型

### 补一条校园线索

记得三角市两家店的左右顺序，或知道宿舍哪一侧有坡道？[发一条线索](https://github.com/KevinYoung-Kw/scau-wushan/issues/new?template=campus.yml)，写清地点、大概年份和观察方向。没照片也行。有照片请去掉定位，遮住人脸、车牌和学号。想找人一起核对，也可以在 Issue 里讨论。

### 修改模型

用 Blender 精修现有楼栋，先[单独取出这一块](tools/site_patch/README.md)，把周围道路、底座和邻楼留作锁定参照。编辑后放回同版底本的副本，复开核对改动范围。发现偏差请[写进项目](docs/model-deviations/)，标清哪处、偏了多少、为什么、怎么核实。可让 Agent 使用 [wushan-site-edit](.agents/skills/wushan-site-edit/SKILL.md)。用脚本建模的同学仍沿用原来的分区入口。

1. **用大家熟悉的地名。** 标题建议写「片区 · 地点 · 改动」，例如 **泰山 · 7 栋 · 调整西入口台阶**。十区地图按标题里的片区名查找投稿。楼号拿不准就写地标，跨区改动用「五山」，例如「五山 · 骑行 · 调整过桥时的镜头」。
2. **在自己的分支上改。** [Fork 仓库](https://github.com/KevinYoung-Kw/scau-wushan/fork)，从最新的 `main` 建分支，一次集中改一个地点或功能。先看所在片区的地图和现有代码，别在原楼上再叠一栋。
3. **把分支推到自己的 Fork，向本仓库的 `main` [提 PR](https://github.com/KevinYoung-Kw/scau-wushan/compare)。** 还在做就选 **Create draft pull request**，写下希望大家帮忙看的地方。继续推同一分支就能更新。准备好后点 **Ready for review**，由维护者复核、合并。

<details>
<summary>第一次用 Git？以泰山 7 栋为例</summary>

先在 GitHub 上 Fork。把第一行的 YOUR_NAME 换成自己的 GitHub 用户名。分支名可以自取。

```sh
git clone https://github.com/YOUR_NAME/scau-wushan.git
cd scau-wushan
git switch -c taishan/dorm-07
```

主仓已更名为 [`scau-wushan`](https://github.com/KevinYoung-Kw/scau-wushan)。已有 Fork 可以保留原名，克隆时使用自己仓库的实际地址。已有本地副本先用 `git remote -v` 确认哪一项指向主仓，按需更新该项，保留指向自己 Fork 的远端。分享游戏请使用 [wushan.kw-aigc.cn](https://wushan.kw-aigc.cn/)。

[泰山 7 栋](docs/progress/districts/audit/taishan.md)在逐栋清单里是 `TS-019`，在[泰山分区](src/districts/taishan/)里是 `ts-dorm-07`。改完后，在仓库根目录用 Python 3.13 跑下面两条命令。它们检查局部网格和泰山区的测试，无需 Blender。

```sh
python3 -B src/districts/scene.py taishan
python3 -B src/districts/taishan/test_model.py
```

只添加自己改过的文件。下面假设改了模型和参考记录。

```sh
git add src/districts/taishan/model.py src/districts/taishan/evidence.md
git diff --cached --stat
python3 -I tools/ci/check_contributions.py
git commit -m "泰山 · 7 栋 · 调整西入口台阶"
git push -u origin taishan/dorm-07
```

回到自己的 Fork，点 **Compare & pull request**，确认左侧是 `KevinYoung-Kw/scau-wushan` 的 `main`。想让 GitHub 正确显示你的[代码贡献](https://docs.github.com/en/repositories/viewing-activity-and-data-for-your-repository/viewing-a-projects-contributors)，提交前确认 Git 使用了关联该账号的邮箱或 GitHub 提供的 noreply 地址。

</details>

### 交 Python 还是 Blender 工程

| 你手里的东西 | 怎么交 |
| --- | --- |
| Python 能完整生成的模型 | PR 里放生成脚本、必要输入和复现命令。生成的 `.blend` 留在本地。 |
| 在 Blender 里手工改过，脚本还原不了 | 把工程和有权分发的贴图放到[自己 Fork 的 Release](tools/release/USAGE.md)。在 PR 里交接入说明或导入脚本，附固定版本链接、所需底本、SHA-256、来源与许可。 |
| 只有效果图、视频或独立玩法 | 可以直接参加[五山作品展](#五山作品展)，无需合并代码。 |

**只看一栋楼**也能开始。在仓库根目录用 Blender 5.2.2 LTS 运行下方命令，直接从当前[地标脚本](src/campus/landmarks/landmarks.py)生成华南农业博物馆。换成 `geo` 看五号楼，`aud` 看红满堂。无需整校底本。

```sh
blender --factory-startup -P tools/preview_landmark.py -- exhibit
```

[单楼工具](tools/preview_landmark.py)保留校园平面坐标，地坪设为 0 米。接地和周边通行还要在整校副本里看。其他建筑和道路请查[分区接口](src/districts/CONTRACT.md)与[复建手册](docs/REBUILD.md)。

### 怎么验收

- **让别人看得出变化。** 写上参考来源和估算部分，附同机位前后图，新建模型可用参考链接和预览图。再换个角度看门窗、接缝和遮挡。改到路面时，从两个方向走或骑一次。
- **让别人跑得出来。** 写上版本、命令、机位和测试结果。还没测的地方直接列出来。三角面数用来说明性能开销，画面和通行效果要单独看。
- **少传一份重复模型。** 先查[校园美术库](engine/docs/campus-art.md)。重复使用的树、灯和桌椅尽量共用网格和贴图，实例各自保留位置和身份。直接在浏览器打开仓库里的 `tools/release/model_budget.html` 就能给本地 GLB 试压。用维护者提供的[带快照版本](docs/MAINTAINERS.md#官网容量与旧资源)可与已发布模型查重。共建检查会提示相同文件副本和素材净增量。只交了源件就注明待装配。
- **合并与发布分开。** [共建检查](.github/workflows/contributions.yml)检查提交里的 Python、JSON、分区、来源及常见误传文件。[引擎检查](.github/workflows/engine-qa.yml)从源码构建，验证类型、交互、事件、网页和触屏入口。维护者再核对[素材许可](REFERENCE.md#使用与商用)和实际效果。普通 PR 不部署官网。
- **分区与单楼。** 在 [分区检查脚本](tools/ci/check_districts.py) 登记新入口。纯 Python 测试写入 `EXTRA_TESTS`，需要 Blender 的模型写入 `NESTED_MANUAL`，现有入口已经覆盖的子目录写入 `NESTED_COVERED`。见[分区结果说明](docs/MAINTAINERS.md#分区结果怎么看)。
- **体育馆与地面。** 改到场馆时，[引擎检查](.github/workflows/engine-qa.yml)会加跑座椅、计分与场景测试。还要在游戏里步行进出，核对球场、座椅和门前坡道。改变地面、通路或碰撞后，试走和试骑同一路段，观察接缝与台阶。

## 用模型做点好玩的

[五号楼](REFERENCE.md#五号楼)能独立运行，小黄和小蓝可[追加到自己的 Blender 场景](models/)。要在现有校园里加入玩法，直接修改[引擎代码](engine/)或[玩法包](game/packs/)。独立页面也可以使用[网页渲染工具](tools/wushan-render/USAGE.md)。

### 试着加一段自己的上课路

在仓库根目录运行 `python3 -I tools/gamekit/new.py --list`，挑一个区域和一个座位。按[写自己的包](game/README.md#写自己的包)生成手机活动，把地点换成上课路上的一间教室或一张长凳。检查玩家能否从任意方向走到、坐下、离开，再走回来。想改选点页，先看[首页和选点源码](tools/landing/)。

### 五山作品展

希望保留独立玩法或单独维护 Fork，可以[直接参展](https://github.com/KevinYoung-Kw/scau-wushan/issues/new?template=showcase.yml)。贴一张图或一个链接，说说你做了什么。后续在同一条 Issue 里更新，浏览者就能看到作品的变化。

## 贡献者署名

[贡献者名单](README.md#contributors)列出作者和代表作。首次投稿或补登时，可在 PR 里给出希望使用的公开署名和作品链接。维护者在合入后[同步名单](tools/landing/README.md#更新贡献者)，无需提供私人邮箱。

## 遇到问题

《游历五山》遇到问题时，请写明地点、怎么到达、视角和出错时的操作，附浏览器版本和截图，提交到[网页问题反馈表单](https://github.com/KevinYoung-Kw/scau-wushan/issues/new?template=bug.yml)。

官网、Fork 预览和本地构建可能使用不同版本。请注明打开方式、浏览器、地点、操作和已试过的步骤。能复现时附上改动前后对比。贴日志前删掉个人路径、存档和密钥。旧《五山来信》的资料见[归档](docs/archive/letters.md)。

校园模型、建筑和店面的纠错请用[校园纠错表单](https://github.com/KevinYoung-Kw/scau-wushan/issues/new?template=campus.yml)，不要混在网页故障里。
