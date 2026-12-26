# 紫荆桥东引道

[Fnw-quqi 的 Blender 源场景](../../../../src/districts/taishan/zijing_east/README.md)对应 [#60](https://github.com/KevinYoung-Kw/scau-four-seasons/pull/60)。组装入口只读取独立集合。它依赖已安装的紫荆桥、原道路标高和分区补植接口，不导入参考沥青、天空、全校地形或相邻场馆。原稿保留在校园建模目录，字形来源和许可见 [OFL-Noto.txt](../../../../src/districts/taishan/zijing_east/OFL-Noto.txt)。

- 游戏内可传送到 `district.eastapproach.gantry`（测速架）和 `district.eastapproach.crossing`（芷园南侧斑马线）。运行模型 `eastapproach`、碰撞层和物件来源表共用摘要。每一批三角形都保留源对象与面段索引。新增树的源对象名与 `saplings` 按行对应。
- 坐标转换为 `[X,Z-6.13,-Y]` 米。旧桥精修截至 x=559，路沿与标线在此接缝裁切。沿用现行道路纵坡，铺装在横断面上接坡，标线贴合渲染网格。瓷砖周期沿用景观库 `path.clay`。只去掉 206 个旧标线面、708 个旧灯具及灯座面和 128 个旧灯杆碰撞面。地形网格和桥体不改。
- 路面共五组黄色标记。x=628 和 746.8 两组为实体减速丘，轮廓含两侧直坡与平顶。另三组保留标线，不增加物理起伏。小巴过桥和回程路径各调整了引道内的控制点，绕开新花箱，车站和停靠顺序不变。
- 台阶保留 15 级外观，步行支撑沿连续踏鼻高度插值。原有 25 棵树落在坡地表面，其中 14717 号原在梯段内，改到上平台西侧。新植 197 株，包括 42 棵刷白行道树，另 18 处副景植株因与通道、楼梯或原树重叠而略去。共享树用厘米制冠半径，测速架旁收窄树冠以免挡牌，保留原树位。树池按树根位置重新排布。
- 作者登记的桥侧设施相对位置和现场绝对位置尚未逐项核准。约 5–10 米的定位不确定性不能作为整段平移量。本次沿用原稿的 x、z 控制点，芷园字牌按现有立面外移 15 厘米，桥口“减速慢行”移至花箱和虚线之间。LED 文案、挡墙局部高度、台阶级数和花箱尺寸等仍以原稿的估算说明为准。树冠、石墙和反光条采用引擎材质近似，不能用于实地测量。

游泳场西南入口沿用原有坐标。装配时缩短靠近入口的挡墙返边及草坡，让已有的下行台阶和进场路径保持畅通。测速架落点通过 `walk.district.eastapproach.gantry` 接入原有路网。

## 地表防闪烁

在接触层装配完成后，`overprint.py` 仅处理渲染网格。减速丘保留实测外廓和可见顶面，去掉内部共面隔墙和穿过坡脚的封底。井盖、黄线和白线依次扣除已占用的投影部分，标线随现行路面贴合。复建时自动检查标线叠印以及边中点、重心与沥青的净距。挡墙和坡地交界处仅剪去重合的侧封面。

测速架与路牌的字形单独成批，避免远景精简时删掉笔画。只有三批标线和一批连续坡地使用 `keepSurface`，其余灯具和护栏继续正常分级。可在 x=562.825 的桥头白线、x=628 与 746.8 的减速丘、x=673 的北侧墙角以及 x=753.2 的斑马线井盖处复查。

## 从源码复建

在 `engine/` 内执行，使用空的本地工作目录。已验证 Blender 5.2.2 LTS、Python 3.13（NumPy 2.5.5、SciPy 1.18.1、Pillow 13.0.0、Shapely 2.2.0），Node 依赖由本目录锁文件安装。Blender、Python 可分别指定为本机可执行文件路径。

```sh
B=${BLENDER:-blender}
P=${PYTHON:-python3}
W=local/east
D=scripts/inspection/zijingeast
A=../src/districts/taishan/zijing_east
mkdir -p "$W"
"$B" -b --factory-startup --disable-autoexec --python-exit-code 1 -P "$A/build.py" -- "$W/standalone"
"$B" -b --factory-startup --disable-autoexec --python-exit-code 1 "$W/standalone/taishan-zijing-east.blend" -P "$D/export.py" -- "$W/east.npz"
node --import tsx "$D/survey.ts" "$W/survey.json"
"$P" "$D/install.py" "$W/east.npz" "$W/survey.json" --install
node --import tsx "$D/survey.ts" "$W/survey.json"
"$P" "$D/install.py" "$W/east.npz" "$W/survey.json"
```

末行不写文件，逐字节比较产物。与其他分区合并时，保留目标支线的 `content/authoring/districts/index.json` 和 `content/campus/atlas.json`，在可正常编译的目标地图上先导出测量文件，再运行带 `--install` 的增量装配。全校传送图与旧存档兼容表在所有区完成后统一更新。

## 验收

```sh
node --import tsx --test tests/eastapproach.test.ts tests/roots.test.ts
node --import tsx "$D/routes.ts" "$W/routes"
node --import tsx scripts/inspection/sitefit/drive.ts "$W/routes" "$W/driven" "$W/routes/routes.json"
node --import tsx scripts/qa/shuttle-loop.ts
```

复建参考值为 299 个 Blender 网格对象、零退化面，源模型测速架最小净空 4.1896 米。运行版保留 84 个命名批次，213,398 个三角面，合为 26 个渲染网格，另用共用树实例。验收同时检查实际转场、钢架和花箱碰撞、墙体、两组物理减速丘及 16 盏路灯。

南北人行道分别走 x=554 至 783 的双向路线，再上下南侧台阶。机动车东行 x=548 至 795，西行由 x=775 进入桥面至 548。非机动车东行从 x=560 至 795，西行从 x=795 至 548。试车起点选择可上车的位置，未覆盖所有坡地泊车点或任意行驶方式。另跑小巴全线，检查停靠、上下客、读档、折返和再次发车。
