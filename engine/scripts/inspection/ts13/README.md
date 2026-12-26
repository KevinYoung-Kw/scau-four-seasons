# 泰山 13 栋超市复原实验

校内地标 `campus.ts13` 对应 `campus.plot.205502524`、`ts-shop-13` 和「西亚兴安校园超市西门」。上游 `scau-four-seasons` 的 R78 提交 `c85e3ec` 引入独立装配，R79 提交 `5aaecd1` 仍保留。模型采用 2022 年公开照片可见范围。商品、数量和后场为原作者推定，不能当成改造后实况。

对照过 PR 13–15、`docs/progress/districts/sites.csv`、泰山与启林南证据、三角市草稿和西园源码。华山 12、13 栋与教三无此超市。西园包含「老西安油泼面」档。三角市弧口确有商铺，启林南 34、35 栋有历史线索，但都没有这套已装配的超市内装。

## 丢失位置

- `web/source/web/pack_districts.py` 只消费站点网格。`districts.json` 的商店记录只有 30,344 三角。完整装配在 `src/districts/facade78/assemble.py` 调用 `taishan/shop_interior.py`，需独立载入 S62.3 货架和陈列。
- `facade78/terrain.py` 的局部下切需要和内装同步。当前接触包在店内 X=1024 的主通道高 -9.65 米，WSP 地面高 -9.68 米，室内完成面高 -10.90 米。门前还残留旧宿舍台阶、栏杆和墙。实验只处理新建的内存接触副本和截取的可视几何，不改原归档。
- 源自 GPL-3.0-only 上游 Blender 组件。保留原目录的许可证、生成脚本与字体声明。此处只提交转换和验证工具，不把预览资源装入正式地图或默认包。

## 离线复现

从 `engine/` 目录运行。需要 Blender 5.2.2、Python 3 和 NumPy。把 `REPO` 设为已含上述提交的上游 Git 仓。脚本从指定提交提取并执行超市构建代码，无需切换上游工作树。每次创建全新输出目录。

```sh
mkdir -p local/map-integration/flora
D=$(mktemp -d "$PWD/local/map-integration/flora/ts13.XXXXXXXX")
blender -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 \
  --python scripts/inspection/ts13/extract.py -- "$REPO" "$D/raw"
python3 -B scripts/inspection/ts13/pack.py "$D/raw" "$D/preview"
node --import tsx scripts/inspection/ts13/check.ts "$D/preview" "$D/studio" > "$D/report.json"
```

`preview/source.json` 提供 1,398 个网格物件的世界姿态、来源网格、标签和实例或三角面范围。可依 `draw` 回查。9 个手提篮保留摆位，暂为静态道具。内装原有 442 个共享网格、1,568 个对象、3,481,359 个原型三角和 8,694 件示例商品。预览采用顶点色、玻璃与简化发光材质，保留共享实例，未另加 32 盏局部灯。商品使用货架占地碰撞，未给每件商品单独创建刚体。

`preview` 只供实验挂载，直接放到正式校园仍会被旧地面覆盖。`studio` 的三个文件可在隔离构建中按原目录挂载并选择地图 `ts13`，从原超市门前地标出发。独立版截取附近建筑与街景，只为门前道路近似铺设支撑。离开该片区域没有可用场地。正式接入仍需将旧楼梯替换、重新切土、路网、净空、周围碰撞和材质一起编译。

检查器在校园独立接触副本和单独场景中运行同一条从路面进店再返回的 8 点路线。入口至主通道还检查 65 个垂直截面。两种配置各有 43 个座位槽，逐一试探起身和入座路径。当前 9 张高脚座通过起坐动作，32 张钢椅和余下 2 张高脚座受净空限制。报告逐个列出，未移动原座椅或取消碰撞。

## 追溯网格与实例

```sh
python3 -B scripts/inspection/ts13/parts.py "$D/raw" "$D/preview" content/authoring/shop
node --import tsx --test tests/map-shop.test.ts
```

`parts.py` 联合读取原始点、材质和 Blender 世界矩阵，生成每个对象的世界包围盒，用原始名称的 SHA-256 前 20 位构成稳定键。它检查 1,398 个网格对象、442 个共享原型、956 个实例引用。页中 `start` 和 `triangles` 指向按首次出现顺序排列的原始三角面。样例商品按货组和散件核数，`units` 合计 8,694。标签、灯、店内分区和成组货架保留其真实粒度。

`draw` 列出精简 GLB 中的真实节点及零基实例编号，或半开三角面区间 `[firstFace, firstFace+faces)`。同一对象可被材质拆成多段。`shopReader()` 以模型压缩文件 SHA、节点、实例编号或面序号核对地址。清单中的 `sha256` 指向 `preview/source.json`，`glbSHA256` 指向模型，`digest` 则覆盖整张压缩对象页。脚本会对照真实 GLB 的 accessors 验证每个实例、面序号恰好出现一次。

座位报告中的 `diagnostics` 列出无法完成起坐的实际阶段、支撑面及高度差、身体碰撞、座心到最近桌边距离、各候选落脚点的阻挡物。诊断保留已安装的接触扩展层。查询页只提供来源与预览宿主地址，不改变校园实体、存档或刚体数量。

## 门面与地形替换范围

```sh
node --import tsx scripts/inspection/ts13/mask.ts content/authoring/shop/cut.json.gz
node --import tsx --test tests/map-shop-mask.test.ts
```

指定文件存在时按原始校园归档重算并校验，缺失时创建。清单校验来源提交、WSP、接触包和自身内容。应用前同时核对原始面数与顶点旧值。清单单独使用会露出缺口，需与对应内装、楼梯及支撑一起启用。

- `grid` 对应 140 个网格高程调整，按顶点号、原值、新值排列，以厘米计。
- `physical` 仅涉及旧入口所在的一个墙页，497 个三角中退役 413 个，保留相邻道路等 84 个。
- `render` 记录 12 个块，退役旧楼梯、栏杆等 862 个三角，沿 R78 地形剖面下切 3,833 个顶点。每块的 `fragment` 是同页先前各块的总面数，`faces` 是本块原始面数。两类 `drop` 均为本块或本页从零开始的首面号和数量。每个 `lower` 为本块顶点号、原始局部量化 Y 和新值。原地退役面应保持原始面号可追溯。

### 西门灯箱字

在保留上面 raw 目录的情况下运行下列命令。脚本核对原目录取出的 shop.py 和 shop_letters.json，校验 12 个字形的轮廓、前后面与侧面是否闭合，在原 WSP 寻找需要隐藏的 34 个残片。只使用新增的中英文灯箱字，不重复绘制原来的灯箱和绿色竖线。

```sh
python3 -B scripts/inspection/ts13/banner.py "$D/raw" "$D/banner"
node --import tsx scripts/inspection/ts13/banner.ts "$D/banner"
diff -r content/authoring/banner "$D/banner/authoring"
```

把 banner 传给 eastlab/stage.ts 的 --banner 参数即可试装。authoring 子目录供 Agent 复核源标识、每个字符的面范围以及宿主。只有同版模型挂入后才返回 ts13sign.letters 的实体绑定。

## 外摆区的实物碰撞

最初的预览包把桌子和伞座近似成实心长方体。正式装配在导出后执行一次家具编译，保留每个原始模型、变换、名称和宿主 ID。以已安装的校园为输入也可以复算。命令在 `engine/` 目录运行，目标目录需要是新路径。

```sh
python3 -B scripts/inspection/ts13/furniture.py "$D/cafe"
diff -r "$D/cafe/content/authoring/shop" content/authoring/shop
cmp "$D/cafe/content/packs/ts13.json" content/packs/ts13.json
node --import tsx --test tests/map-shop*.test.ts
```

如有 R79 仓库，还可追加 `--upstream /path/to/scau-wushan` 核对构件脚本散列。脚本只写新目录中的家具包、来源页和 `proof.json`。来源页的 `contacts` 供 Agent 通过几何拾取、构件编号或名称查询。首次装入时请同时带上三个 `content` 文件。原 GLB、WSP、地形、导航和相邻建筑不变。

- 上游 `src/districts/taishan/shop_cafe.py` 的 table() 和 seating() 给出八组桌的几何与朝向。两层桌面合为离地 0.711–0.758 米的一片，保留四条横梁。每只斜腿在 0.512 米高处按原截面变化分段。透明十字屏按 1.7 毫米包边半径取厚度。桌面下方可容纳膝盖，球和脚会撞到斜腿。
- umbrellas() 的两把伞各有高 0.068 米的底盘和宽 0.086 米的主杆。原区域高度曾把整个底盘延伸到伞顶。现在单独处理底盘、上座、杆、摇柄与伞臂。布面和小螺栓没有独立刚体。
- 回归直接从签名 GLB 解码各源面范围，并用 Rapier 扫掠膝位、斜脚、桌屏和伞杆。桌面与支架的渲染顶点到最近接触体的外部误差上限为 12.1 毫米，离地 1.93 米以下的伞刚件为 16.1 毫米。这项单向误差衡量几何覆盖，不能代替坐下、起身或全身动作验收。
- `shop_service.py` 与 `shop_space.py` 还原两侧共 11 把高脚座、8 段木吧台、16 根圆柱及其脚盘和斜撑、14 片透明隔板。高脚座由座面、四脚、四道脚踏、两根靠背支杆和三段弧背组成。原高 0.739 米的受力面、座位 ID 和朝向保留。原型横杆中心离地 0.241 米，脚可踩到 0.251 米高的上沿。
- 测试按原 GLB 的实例矩阵分别核查 11 把凳子的 9,944 个顶点，外部误差上限为 9 毫米。窗面及吧台组合上限为 24 毫米，透明隔板与卡脚上限为 21 毫米。玻璃和脚盘使用实际材质。每个接触件都必须在原网格上找到 3 毫米内的顶点。

正式启用须配合带高凳上下座和侧身绕腿动作的引擎。合入 `chair-tour.ts` 后，可直接运行下面的无画面实走与按键回放，覆盖从门厅出发的全部座位。

```sh
QA_OUT=local/shop-tours node_modules/.bin/tsx scripts/qa/chair-tour.ts . campus ts13.entry ts13. 43
```
