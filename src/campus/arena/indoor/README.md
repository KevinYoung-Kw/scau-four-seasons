# 南区 · 综合体育馆内景

三馆内景、门洞、连廊和楼梯的生成脚本，外景沿用 [gym.py](../gym.py)。同一份定义既生成 Blender 网格（`Gym.blend`），也生成网页用的内景数据。在五山来信网页里骑到北门前下车，步行到门前继续向前就入馆，在门厅、竞赛馆、东侧训练区和西侧泳馆间走动；馆内导览栏可以选目的地自动步行并标出路线，点「全部运动」开始练习，走回北门继续向前就出馆。

**这里的"北门"指竞赛馆北立面、朝校内草坪的一层入口**，门后是北侧门厅。校园坐标 x≈146.5、y≈−516，门洞宽 3.5 m，位置见 [circulation.py](circulation.py) 里 `OPENINGS["lobby"]` 的第一项。它不是学校北门，不是西侧台阶上去的二层平台观众入口，也不是东侧车行道到南侧的贵宾和运动员入口。网页里由校园引擎在门洞处切开校园立面（宽 3.5 m、高 2.8 m），校园步行器穿过门洞进入北侧门厅，出馆时落在门洞北侧、朝北。

![北侧门厅和通往竞赛馆的步行箭头](../../../../docs/arena/lobby.png)

![在竞赛馆定点投篮](../../../../docs/arena/basketball.png)

## 复建

在仓库根目录运行。模型摘要只需要 Python 3.13；Blender 工程和外壳另需 Blender 5.2 和一种中文字体。

```sh
python3 src/campus/arena/indoor/model.py --web
blender --factory-startup -b -P src/campus/arena/indoor/blender_build.py -- --output Gym.blend
blender -b Gym.blend -P src/campus/arena/indoor/export_shell.py -- --out shell
blender -b Gym.blend -P src/campus/arena/indoor/render_campus.py -- --out renders --indoor
```

找不到默认中文字体时给 `blender_build.py` 加 `--font 字体路径`。`Gym.blend`、外壳和渲染图都留在本地，不进 Git。`blender_build.py` 加 `--campus` 可在 R74 整校底本里装配，并挖出负一层的池体。

模型有两个版本。`--web` 是网页版，省略 `fine=True` 的小构件（座位五金、柜门通风槽、灯吊杆、门踢脚板、栏杆柱帽等），圆杆用 6 边；不带 `--web` 是 HD 版，座位壳体用完整轮廓，圆杆用 12 边，Blender 工程和渲染图用的就是它。两个版本的通行数据（平台、楼梯、入口）完全相同。网页的练习客户端用 HD 版，校园引擎图层用网页版。

当前游戏沿用[体育馆定义](../../../../engine/content/venues/arena.json)、[导入器](../../../../engine/src/adapters/arenaSource.ts)和[场馆渲染](../../../../engine/src/view/arena/)。下文的旧客户端脚本仅供[历史快照](../../../../docs/archive/letters.md)复建。

旧网页数据包由 [pack_arena.py](https://github.com/KevinYoung-Kw/scau-wushan/blob/wushan-letters-archive-20261220/web/source/web/pack_arena.py) 生成，客户端打包和实测见 [tools/arena](https://github.com/KevinYoung-Kw/scau-wushan/blob/wushan-letters-archive-20261220/tools/arena/USAGE.md)。

## 构件约定

1. 在 [model.py](model.py) 登记空间。使用米制，X 向东、Y 向北、Z 向上。`origin` 依次为东、北、高和绕 Z 轴的角度。`world` 包含相对地面高差，东馆仅叠加一次。保留 `note` 说明依据与估算。
2. 在 [kit.py](kit.py) 定义重复构件和材质，通过 `Parts.use` 引用。墙面放在 `building`，门套和导视放在 `access`，器械按独立图层组织。小构件设 `fine=True` 可在网页版省略。不要省略通行边界、场线或指引。
3. 在 [circulation.py](circulation.py) 定义门洞、平台和楼梯。`walk` 是人物中心允许到达的范围，`target` 必须在可走地面上。楼梯按坡度连续改变高度。器材占地在网页侧 [walk.mjs](https://github.com/KevinYoung-Kw/scau-wushan/blob/wushan-letters-archive-20261220/web/source/web/src/arena/walk.mjs) 里按房间描述，改场地数量或尺寸时两边要一起改，改完运行 `node tools/arena/walk-check.mjs` 确认各处仍然走得通。
4. 比赛从房间内启动，不改步行坐标。放置新器材时同时维护移动范围与比赛布场。

## 哪些有资料，哪些待核实

| 部位 | 依据 | 限制 |
| --- | --- | --- |
| 三馆与广场 | [gym.py](../gym.py) 及楼栋清单 NQ-016 至 NQ-018 | 外景不在本目录维护 |
| 容量与看台 | [学校启用公告](https://www.scau.edu.cn/2024/0704/c1300a379886/page.htm)给出 7,570 席；设计说明和施工方报道的三边台、东端电动升降舞台、周边活动座椅 | 座次、排距 0.81 m、升高 0.469 m、20 排为推定；看台收放和计分显示为推定 |
| 檐口 | 实景照片里是 LED 环屏，比赛日显示联赛口号 | 只写馆名，不写校训 |
| 篮球训练馆 | 一层平面图画有两片全场；任务书表 2.5.1 写“篮球训练场 2” | 17.19 × 67.9 m 按图估计；本次独立量图约 15.5 × 66 m（±1.5 m） |
| 羽毛球训练馆 | 四层平面图画有 7 片球场，位于篮球训练馆正上方 | 间距 8.11 m、净高 9.52 m 为推定；运营方页面写净空 9 m |
| 网球场 | 负一层、二层各两片，三、四层平面标注网球场上空；任务书写“室内网球场 4” | 44.06 × 38.51 m 按图估计；本次独立量图约 40 × 38 m（±2 m） |
| 50 米标准池 | 负一层平面；实景照片可见 1–10 号出发台 | 水深 2.06 m 待实测 |
| 25 米训练池 | 负一层平面画有 6 条泳道，池宽约为标准池的三分之二 | 取 25 × 12.5 m、每道约 2.08 m；水深 1.55 m 待实测 |
| 入口与流线 | 设计说明的双首层：校内由北侧一层进，校外经西侧台阶上二层平台 | 门洞、转角、标高、导视和碰撞范围为游戏近似，不能作现场导航 |
| 东馆标高 | R74 地形比主馆高 2.09 m | 公开剖面图显示两层接近同高，数值待核 |
| 攀岩、健身、球台、教学室 | 设计说明提到攀岩场、健身房和咖啡休闲吧；平面图只标“训练馆” | 位置、房号和器材为游戏布场 |
| 树伞广场 | 设计说明的 20 组树伞和滑板池；一层平面“室外滑板广场” | 弧面、铺色和花池为估建 |
| 室内灯光 | 网页引擎按房间可走范围排顶灯，高大厅馆挂在屋架以下 | 位置、间距和强度为游戏近似，不对应实际灯具 |

### 资料来源

- 学校启用公告：<https://www.scau.edu.cn/2024/0704/c1300a379886/page.htm>
- 设计团队图纸及实景（谷德）：<https://www.gooood.cn/south-china-agricultural-university-gym-by-scut.htm>
- 设计说明与各层平面图（有方）：<https://www.archiposition.com/items/9628ce9147>
- 早期设计任务书（招标公告 PDF，第 8–9 页）：<https://gf.gzggzy.cn/gz1/M00/0C/A1/CsUnsV_PJw-AHmMEAA0zunMcmpU815.pdf>
- 施工方与媒体报道：<https://www.xkb.com.cn/detail?id=324441>、<http://gd.news.cn/20240705/b953181387224d748f22d7f773c19bb3/c.html>
- 广东省体育局：<https://tyj.gd.gov.cn/tyxw_qyh/content/post_4452061.html>

平面图是 1080 像素的缩略图，比例条与图面不一致，量出的尺寸只有 ±1–2 m，不能用来改排距、层高这类细部。

### 合入时按资料改了什么

- 羽毛球训练馆由 8 片改为 7 片，间距不变（四层平面图）。
- 25 米训练池由 4 道 10 m 改为 6 道 12.5 m，房间和侧岸随之收窄（负一层平面图）。
- 檐口去掉校训字样，只留馆名；门厅的“看台 · 暂未开放”改为“看台 · 二层平台”（实景照片）。
- 网页侧的器材占地同步了羽毛球片数和训练池宽度。
- 步行地图的寻路改为要求路线两侧各留 0.1 m 余量，修复了人在连廊内拐角处停住的问题；新增 [walk-check.mjs](https://github.com/KevinYoung-Kw/scau-wushan/blob/wushan-letters-archive-20261220/tools/arena/walk-check.mjs) 检查全部房间之间的通行。

建筑资料仅作参考，未打包原图。模型脚本采用各文件的 SPDX 声明，详见 [GPLv3](../../../../LICENSE)。
