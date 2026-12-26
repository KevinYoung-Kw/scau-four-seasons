# 十四号楼与燕山研宿 8 栋

两栋楼在同一张校园地图中按距离独立加载。用游戏手机搜索楼名，或将下表的到达点附在 `play.html#` 后。两份原作都描绘外立面，游戏开放门廊、小院和北侧车棚。宿舍、商铺和十四号楼内部保持关闭。

| 到达点 | 位置 | 引擎坐标，单位为米 |
|---|---|---|
| `district.house14.arrival` | 十四号楼西门 | −654.65，−2.07，92.30 |
| `district.house14.east` | 十四号楼东门 | −594.5，−1.3，93.75 |
| `district.ys8.arrival` | 研 8 南街，面向超市 | −103，6.74，−591.7 |
| `district.ys8.cafe` | 西北小院入口 | −119.9，6.46，−610 |
| `district.ys8.shed` | 车棚北侧街面 | −85，5.46，−625.1 |

## LS-012 十四号楼

采用 FeiYi-od 的 [#30](https://github.com/KevinYoung-Kw/scau-wushan/pull/30)。[原始取件记录](../../models/house14/receipt.json)和 [R74.4 坐标矩阵](../../models/house14/assembly.json)对应地块 383469182。原整校 Blender 文件保持原状。

[场地版](../../models/house14/README.md)保留四层红砖外墙、东西门廊、花窗、遮阳板和独立楼号。导出的 `candidate.glb` 为局部坐标。装配时先应用作者的世界矩阵，再把东、北、高换成游戏的东、高减 6.13、负北。门槛基点约为 (−629.34271, −1.08292, 91.55984)。保留原朝向，两端不再单独缩放。西侧和东侧三条独立测线的最大踏步分别为 0.164 米和 0.157 米。照片研究稿的东入口低 3.32 米，无法接入当前道路，故只保留其重建脚本和证据。

[撤换脚本](../../engine/scripts/inspection/exteriors/plots.py)按原地块、门阶表第 172、173 行及对应材质匹配旧楼。退役 916 个显示三角面、282 个显式碰撞三角面和旧屋面。门扇与外墙保留阻挡。209 个源节点按八组材质绘制，共 90,100 个三角面。

## YS-006 燕山区研究生宿舍 8 栋

采用 long45343 的 [#43](https://github.com/KevinYoung-Kw/scau-wushan/pull/43)。[原作说明](../../src/districts/yanshan/dorm8.md)区分了实拍依据和推定细节。地块 613936877 对应的原始高程为 11.034209 米，[校正表](../../src/campus/terrain74/inputs/terrain74/survey_pad.json)为 12.79016058 米。沿用原平面位置，安装基准为 (−84.12748, 6.66, −607.34882)，与现场校正值相差不到 1 毫米。这是坐标换算精度，实际建筑标高仍待实测。

- 退役原六层体量、屋面小件和第 570、571 行对应的两处旧楼梯与扶手。撤掉 7,743 个显示三角面、2,095 个显式碰撞三角面及旧屋面，另按校正地面下调车棚底下 1,657 个草地与散水顶点，保留路缘和原始地形网格。
- 九层楼体和店招保持竖直。车棚沿北侧地形分段接坡，停车线、立柱、钢梁与地坪共用坡度。外檐收进约 0.62 米避开路灯。外排首车西移 0.30 米，解决按原间距只能排下 13 辆的问题。内排 18 辆、外排 14 辆各自按轴间地坪倾斜，小院还保留 4 辆。车辆均为固定陈设。
- 七棵旧树中三棵移至原作树位，四棵移至北侧绿化带。复用原有树种、树影和碰撞。西侧补接坡，北侧补五级台阶，车棚通道宽约 1.35 米，两头均可步行接入。
- 四把餐椅向外各移 0.15 米，给坐下和起身留出空间。八角树凳的八段木板均可坐，座位落在板面中心向外 0.06 米。招牌轮廓沿用投稿。玻璃收边、吧台木饰条、台面、绿篱细叶和接坡由引擎补绘，尺寸和饰面属于视觉估计。
- [引擎模型](../../engine/public/models/ys8.glb.gz)合并为九组材质，共 120,000 个三角面。上层保留可见阳台和栏杆的物理边界。整面门窗与栏杆按连续面计算碰撞，避免给每根小竖杆生成独立挡墙。

## 继续修改这两栋楼

从仓库根目录按[源码启动说明](../../README.md#从源码启动)安装依赖。进入 `engine/` 后可直接查已装配的版本，无需 Blender。前两行分别返回原件、地块和旅行点，后三行定位门牌、院内家具和车棚通道。

```sh
printf '%s\n' '{"schema":1,"id":"LS-012"}' | node --import tsx scripts/agent.ts campus models
printf '%s\n' '{"schema":1,"id":"YS-006"}' | node --import tsx scripts/agent.ts campus models
printf '%s\n' '{"schema":1,"layer":"sources","asset":"house14","role":"sign","limit":2}' | node --import tsx scripts/agent.ts campus library
printf '%s\n' '{"schema":1,"layer":"sources","asset":"ys8","role":"seat"}' | node --import tsx scripts/agent.ts campus library
printf '%s\n' '{"schema":1,"xz":[-85,-619.7]}' | node --import tsx scripts/agent.ts campus geometry
```

模型和构件查询在 `data.items` 返回来源 ID。车棚查询的 `data.levels` 同时列出约 5.78 米的地面和约 5.96 米的铺装，角色应站在 `exteriors-ys8-shed` 上。

小院的 13 条座椅构件记录含一组凳腿，可坐的 12 个位置由[实体包](../../engine/content/packs/campus.exteriors.json)的 `seat.slots` 绑定。到 `district.ys8.cafe` 面向座面按 **E**，坐下后保存，读档再按 **E** 起身。触屏可用交互按钮。

| 想改什么 | 修改位置 | 复核重点 |
|---|---|---|
| 十四号楼的花窗、门牌或门阶 | [单楼建模](../../models/house14/house14.py)与[材质和接触面分类](../../engine/scripts/inspection/exteriors/history.py) | 导出 `candidate.glb`，保留原始坐标矩阵。从东西两边走上门廊再原路返回，确认关门处有阻挡。 |
| 燕山 8 栋的招牌、阳台或车棚 | [原始分区模型](../../src/districts/yanshan/dorm8.py)、[离线字形](../../src/districts/yanshan/dorm8_letters.json)与[接坡和座位](../../engine/scripts/inspection/exteriors/yanshan.py) | 用同一套地面高程双向穿过车棚，检查轮胎、立柱与路缘。改椅面后复测坐下、读档和起身。 |
| 旅行点、旧楼或树木 | [到达点和实体](../../engine/scripts/inspection/exteriors/build.py)的 `STOPS`、`locations` 与[地块核对](../../engine/scripts/inspection/exteriors/plots.py) | 保留已有旅行点 ID。检查旧门阶、屋面与树干附近的旧档，复核地面支撑和站立净空。 |

装配器校验原作和导出件的 SHA-256。修改原件后先查阅差异、重建并核对同机位画面，再同步对应适配脚本中的来源摘要。提交时注明依据、估计部分和作者，附原件与游戏运行版的差异、复建命令和测试结果。参考[模型投稿步骤](../../CONTRIBUTING.md#修改模型)。

## 复建与复测

在仓库根目录启动 Blender 5.2.2 LTS。使用新的输出目录。Python 端在 3.13、NumPy 2.5.5、SciPy 1.18.1、Shapely 2.2.0、Pillow 13.0 上复核。前两行只生成游戏所需的场地版，研究稿按作者说明另建。

```sh
blender --factory-startup -b --disable-autoexec --python-exit-code 1 -P models/house14/build.py -- .wushan-parts/house14 --glb
blender --factory-startup -b --disable-autoexec --python-exit-code 1 -P models/house14/verify.py -- .wushan-parts/house14
python3 -E -S -B src/districts/yanshan/dorm8_test.py
cd engine
python3 -B scripts/inspection/exteriors/build.py ../.wushan-parts/house14/candidate.glb
node --import tsx --test tests/exteriors.test.ts tests/map-models.test.ts tests/map-district-catalog.test.ts
```

[装配器](../../engine/scripts/inspection/exteriors/build.py)默认在临时目录生成文件并逐字节比对。确认来源和地形后才用 `--install` 写入，随后核对[存档兼容](../../engine/content/campus/checkpoints.json)，按[局部贴面和传送](../../engine/docs/map-assembly.md#局部贴面和传送)更新航拍图和分区图。两个独立模型共用一个 `campus/exteriors.bin.gz` 地形层。[来源索引](../../engine/content/authoring/districts/index.json)将每个构件的三角面范围映射回作者脚本。

在 `engine/` 检查航拍。每个查询应返回对应的分块。检查 `data.audited` 为 `true` 且 `data.issues` 为空，随后跨区旅行一次，确认落地时楼体和旧门阶没有重影。

```sh
printf '%s\n' '{"schema":1,"kind":"flight","host":"district.house14.east","audit":true}' | node --import tsx scripts/agent.ts campus art
printf '%s\n' '{"schema":1,"kind":"flight","host":"district.ys8.cafe","audit":true}' | node --import tsx scripts/agent.ts campus art
```

另开终端，在仓库根目录运行 `python3 -I tools/gamekit/build.py --source --serve 43832`。回到 `engine/` 运行[浏览器复核](../../engine/scripts/inspection/exteriors/check.mjs)。脚本在广场检查初始请求，依次取景两栋楼再回广场，保存无光标图像与加载记录。触控视口使用浏览器模拟。

```sh
WUSHAN_URL=http://127.0.0.1:43832/play.html node scripts/inspection/exteriors/check.mjs
MOBILE=1 WUSHAN_URL=http://127.0.0.1:43832/play.html node scripts/inspection/exteriors/check.mjs
```
