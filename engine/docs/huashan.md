# 华山路网与校舍

## 华山下院与快递站

**当前游戏装配**请接着看[快递站道路与可用车位](huashan-depot.md)。复建原投稿后，需要保留新增的道路共边、车位、材质和实体步骤。下方 #48 流程仅复原当时的输入。

游戏内可搜索「华山 9 栋」「自助取件区」「华山 12 栋」或定位 `huashan.parcel`、`huashan.shelves`、`huashan.shedtop`。快递站从走廊进玻璃门，下院沿东侧 49 级楼梯通往车棚。[到 9 栋开轻卡](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#huashan.driver) · [进自助取件区](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#huashan.shelves) · [走下院步道](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#huashan.shedwalk)

装卸区的 `huashan.driver` 是车门旁的固定落点。`fleet.parcel42` 是会开走的蓝色厢式轻卡，保留独立车况和停放位置。默认从车道靠近驾驶侧，按 **E** 上车，出车位往右打方向绕开挡墙。导航沿 `huashan.bay` 接到踏板旁，11 栋转角仅供引路。车棚内的跟车镜头根据驾驶室、货厢和顶棚净空选择机位。

### 与投稿底本的差异

- 轻卡复用投稿的 19 个部件、46,008 个三角面。前后轮距和门位按模型校准，货台高度按车厢底板估算为 0.99 米。车位跟随本次合装的院坪。旧存档若落入新墙、车辆或已替换的路面，会按原位置和原驾驶关系校验落脚点。
- 西园湖侧广场的旧出发方向穿过本次接入的花池护栏。保留护栏、树位与路面，把 `campus.xy.fan` 的落点向西平移 1.05 米，X 从 −1120.6039 调至 −1121.6539，Z 和朝向不变。

[投稿 #48](https://github.com/KevinYoung-Kw/scau-four-seasons/pull/48) 采用 [349aa44](https://github.com/KevinYoung-Kw/scau-four-seasons/tree/349aa44bca3724ecc5faab02b5aea9ed04a2c77b) 的几何和道路。将前后两次计算的差量按来源合到 `e2149aa5`，保留 #40 星湖桥、步道、#17 宿舍楼板与车位。12 栋以实装地下层外墙两角重定车棚、树池和墙面。坡脚按现有路床和院坪重采样，行人另外走台阶、坡道和连廊接触面。快递站保留草和灌木，两个树位回用树库 542、604。原型的高度和干径决定树冠尺寸与碰撞，地面决定根高，不再叠加原型盒和有色树冠。

### 从合入基线复建 #48

在含历史提交与依赖的 `engine/` 下操作。Python 需安装 NumPy。两个阶段从固定提交读取并检验作者模块摘要。复核本批次时在同一提交上执行，后续修改过共享层时用 `--stage "$WORK/candidate"` 单独出件，保留新的层和源指纹。

```sh
WORK="$PWD/local/hs48-build"
python3 -I -B scripts/inspection/hs48/prepare.py "$WORK"
python3 -I -B scripts/inspection/hs48/install.py "$WORK"
python3 -I -B scripts/inspection/parcel42.py
node --import tsx scripts/inspection/sitefit/survey.ts "$WORK/fixed.json"
node --import tsx scripts/inspection/sitefit/capture.ts "$WORK/scene" -1600 -1152 1600 832 2 --authoring
python3 -B scripts/inspection/sitefit/path_roots.py "$WORK" --out "$WORK/pathRoots.json"
cmp "$WORK/pathRoots.json" src/view/botany/pathRoots.json
node --import tsx scripts/inspection/hs48/traverse.ts "$WORK/tracks.json"
node --import tsx scripts/inspection/huashan/walk.ts
```

工作目录与轨迹文件需使用新路径。安装脚本默认比较 42 个文件，`--install` 仅接受基线原件或本次已生成的结果。轻卡脚本默认比对车辆模型和实体包，主动重建时另加 `--install`。随后按上面的步骤单独重算路径植被。通行验证从每条路线的两端分别起步，检查实际着地、涉水、强制位移和终点偏移。树位、楼梯和墙体反例见 `tests/map-huashan.test.ts`。合并多个地块后统一重算航拍索引和存档兼容指纹。

## 华山既有地标

在游戏中搜索「农林化学馆」「农学馆」「西湖步桥」「竹铭书屋」「华山宿舍内院」「华山田径场」或「华山泳场」。对应的旅行点依次为 `huashan.chem`、`huashan.agro`、`huashan.bridge`、`huashan.porch`、`huashan.yard`、`huashan.track`、`huashan.pool`。二号楼正梯分两段，三号楼有三列踏步。二者可走到门廊，室内没有开放。搜索「星湖石拱桥」和「星湖桥」也能定位到同一个北口。桥面和两岸接坡已更新，原有旅行点 ID 保留。

[Qiongkura 的投稿 #28](https://github.com/KevinYoung-Kw/scau-four-seasons/pull/28) 固定于 [ec95852](https://github.com/KevinYoung-Kw/scau-four-seasons/tree/ec95852990e756f26d5b4e0ae22c8ebac97be58c)。沿用原作的道路、宿舍、教学楼、工程楼、田径场、泳场和院落。详见[逐栋记录](https://github.com/KevinYoung-Kw/scau-four-seasons/blob/ec95852990e756f26d5b4e0ae22c8ebac97be58c/game/roads/huashan-audit.md)和[二、三号楼参考图纸与推定范围](https://github.com/KevinYoung-Kw/scau-four-seasons/blob/ec95852990e756f26d5b4e0ae22c8ebac97be58c/game/roads/huashan-colleges.md)。背立面、门位、台阶尺寸、树位和灯位包含游戏推定。旧有华山 12、13 栋与西园的作者和实体保持原样。

独立生成工具依各源文件 SPDX 采用 [MIT，© 2026 KevinYoung-Kw](https://github.com/KevinYoung-Kw/scau-four-seasons/blob/ec95852990e756f26d5b4e0ae22c8ebac97be58c/LICENSE-MIT)。游戏随附该许可全文。底图、路网与轮廓 © [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)，适用 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)。投稿参考照片、卫星影像未打包。几何、标识、来源数据保留各自权利。

## 华山路口与门前接地

以石拱桥阶段 `ed2cb2e4` 为基线。游泳场、工程楼弯道共用折角断面，西园至 15 栋路口及湖边坡路撤去侵入车道的旧路缘和草皮尖角。西园平台、平台支撑、原有楼梯和室内路线沿用原件。温氏楼与建筑系 37 号楼按现有雨棚和台阶中线校准门框、门扇及把手。土木工程实验中心南面和机械工程楼北面按既有门槛接到步道。四处铺装按游戏坐标估建，未新增楼梯。缺少实景依据的背面开口不据此推定为入口。

在 `engine/` 运行以下检查。生成器使用 NumPy，路面采样另需 Shapely 2。将 `$SCENE` 设为新的外部输出目录。先前的桥体校验针对上一阶段的共享图层，当前版本使用 `approaches.py` 复核更新后的 12 份文件。核对图层时会检查原始地形、导航、路基和两层改动，保留其他分区和场馆铺装。只有在基线工作树内首次应用时才需 `--install`。

```sh
python3 -B scripts/inspection/hs40/approaches.py
node --import tsx scripts/inspection/sitefit/capture.ts "$SCENE" -1600 -1152 1600 832 8
python3 -B scripts/inspection/hs40/check_streets.py "$SCENE"
node --import tsx scripts/inspection/huashan/walk.ts --live
```

每个沥青三角面取重心及靠近三个顶点的内点，检查草皮、旧铺装高于路面 3 毫米至 1.8 米的交叠。采样不能证明所有细缝均已消除。通行检查另含 50 处宿舍门阶、双向连接、西园至 15 栋的往返寻路及门前铺装实走。

## 引擎调整

- `campus.hsroads` 直接绑定原生图集和 `hsreal` 接触层。不要在含此包的运行版再运行公开预览的整图改写器。旧版生成器所需的纯净导航与路基独立保存在 `content/authoring/huashan/base/`。
- 保留 1,030,790 个原作三角面，另接回 16 个地表面。22 个分区分批读取，坐标与颜色保留原始精度，法线使用带符号 8 位归一化。每幢楼的替换和原楼的显示开关属于同一分区。校道上的新增地物允许独立流送。旧模型只在新模型就绪后隐藏。
- 原圆池的基层在新庭院北沿露出灰边。这里按底本的 16 个原三角形重新铺草，让周边 7 个连接点共用实测游戏地面高度 −0.74 米，修复低视角透水。底本 WSP 未改。已按原投稿及接缝处理撤下 262,848 个旧渲染面和 14,653 个旧接触面。218 个固定障碍按原角度和尺寸转成 32 米分片的厘米级接触面。
- 保留 114 条原路的编号，补入 28 条步道、19 条入口线和一条拼接线。树位以原作者固定版本 JSON 的 302 条记录为准，水平位移均小于 10 米，保留树种和数量。另有 18 棵原位树的路基变高或变低，按落点的三角坡面重新测高，逐厘米记录在 `root-grades.json`，水平位置未改。车辆步行连接只更新导航摘要。基线已有的 245 条连接不变。
- 新旧屋面高度有差异。按 24 个地块的屋面归属整体退役 10,850 个旧顶板和檐口接触面，从新网格提取 7,776 个承面和 3,326 个边缘面。保留原楼梯、阳台、校道及投稿已单独处理的 20、21、24 栋与两座学院。以 22 栋同一竖线为例，原测绘面高度 19.378 米，旧碰撞面 23.02 米，新模型与新接触面均为 23.53 米。可用 `mapGeometry` 按旧页码找回退役记录，查询实际高度则读 `levels` 内的 `hsreal-roof`。
- 每段渲染几何可在 `mapLibrary` 依资产、来源或分块查找。例为 `{"schema":1,"layer":"sources","asset":"hschem","site":"HS-025","role":"building"}`。抽查 `content/authoring/huashan/index.json` 及同目录各来源页可追溯到固定的脚本和图件。

## 合并另一份含新分区的图集

普通合并后运行以下检查。新分区若仍引用纯底本路基，先不加 `--check` 执行一次。该工具只替换旧路基摘要，保留图层顺序和原接触面字节。遇未知路基、未登记字节或共用改动格点时停止。

```sh
python3 -B scripts/inspection/huashan/rebase.py --check
python3 -B tests/test_huashan_rebase.py
```

摘取华山提交时若发生图集冲突，保留目标分支的图集作为工作副本。若已有独立改动的分区文件也冲突，保留与该清单同版的文件。华山新增的导航、路基和 `hsreal` 文件由本提交提供。以 `HS` 指向要摘取的华山提交，运行以下命令产生合并后的图集。

```sh
mkdir -p local
git show "$HS:content/campus/atlas.json" > local/huashan-incoming.json
python3 -B scripts/inspection/huashan/rebase.py --merge local/huashan-incoming.json
python3 -B scripts/inspection/huashan/rebase.py --check
```

若另有车辆更新，保留最新车辆名册，重新验证步行连接。合并后对最终版本运行下列实测。

## 离线复建

从 `engine/` 目录执行。将 `PR28` 指向上述提交的只读检出目录。原作只需 9 个源文件和 3 份 JSON。脚本先逐项核实摘要，跳过公共构建器、预览服务器和游戏安装脚本。生成环境不联网。下例使用 macOS，生成端实测 Homebrew Python 3.14.7，安装端实测 Python 3.13.15 与 NumPy 2.5.5。压缩器版本差异可改变文件摘要。用 `PY_NUMPY` 指向安装端 Python，`WORK` 必须是新的绝对路径。

```sh
WORK="$PWD/local/huashan-build"
GEN=/opt/homebrew/bin/python3
"$GEN" -I -S scripts/inspection/huashan/stage.py "$PR28" "$WORK"
(
  cd "$WORK"
  /usr/bin/env -i LANG=en_US.UTF-8 HOME="$WORK/home" USER=builder PATH=/usr/bin:/bin TMPDIR="$WORK/tmp" \
    /usr/bin/sandbox-exec -f "$WORK/policy.sb" "$GEN" -I -S -B "$WORK/generate.py"
)
"$PY_NUMPY" -B scripts/inspection/huashan/install.py "$WORK/output" --check
```

去掉最后的 `--check` 会写入本版图集、分区、图件来源和旅行点。若是从纯净路基初次安装，还需用 `scripts/campus/boarding-paths.ts --write` 绑定导航摘要。

## 实测

```sh
node --import tsx --test tests/map-huashan.test.ts
node --import tsx scripts/inspection/huashan/walk.ts
QA_OUT=local/huashan-boarding node --import tsx scripts/campus/boarding-paths.ts --verify
node scripts/build.mjs --map=campus
PORT=4187 node scripts/serve.mjs
```

另开终端，默认入口为本机 `/worlds/campus/`。可将 `WUSHAN_URL` 改为其他本机端口。浏览器脚本截取画布，检查首屏、分区流送、来源摘要、庭院地面和离开后再进入。可用 `BASELINE=1` 对同机原始地图取景。触屏视口的实测结果只代表当前机器。

```sh
QA_OUT=local/huashan-shots node scripts/inspection/huashan/check.mjs
MOBILE=1 SAMPLE_FRAMES=80 QA_OUT=local/huashan-touch \
  node scripts/inspection/huashan/check.mjs chem court bridge lane track yard
```

全量步行检查覆盖 162 条双向路线、46,644 个分段方向、1,670 个加载碰撞后的短步方向、51 处入口 235 级保留踏步及 418 次踏步和入口过渡。另以实际角色指令上下 10 组梯道、双向走桥，每帧检查着地和异常位移事件。旅行回归包含新 7 处和华山、西园原有 15 处。

## 华山 12、13 栋六人间

手机搜索「六人间」可选两栋首层的开放宿舍。也能从华山东门进圆塔，沿两侧走廊找开着的房门。从 12 栋东梯向上走，经连廊可达两翼的三层开放房和四、五层西退台。从 13 栋东梯下行到地下庭院和西出口。主屋面仍是封板。

[Qiongkura 的 #37 投稿](https://github.com/KevinYoung-Kw/scau-four-seasons/pull/37)采用[34a9ed1 的六人间版本](https://github.com/KevinYoung-Kw/scau-four-seasons/tree/34a9ed124517b793d2508817ed0824616b53c71b/src/districts/huashan/dorm_12_13)。源脚本及衍生模型使用 GPL-3.0-only。两翼共 152 间、912 个床位，保留 79 间开放式、64 间包厢式、9 间混合式布置。开放参观的六间以及与原圆塔的装配偏移见[接缝记录](../../docs/model-deviations/huashan-12-13.md)。运行时使用作者基础网格和实例变换，细部的倒角修改器、Cycles 材质与灯光改用浏览器可绘制的材质和日照。

新模型以 `hs17` 在接近时加载，并在加载完成后接管旧楼的渲染面。碰撞、避雨和相机传感器沿用校园世界坐标。实例共享 34 种同形栏杆与连接件。复用前逐顶点检查位置与三角形绕序，最大顶点差为 0.012 毫米。共用后存储 1,460,491 个三角面，展开后为 17,221,081 面。室内陈设按相机与房间的相对位置选择细节层级。每件家具均可按房间与原始实例序号查询，例如 `mapLibrary` 输入 `{"schema":1,"layer":"sources","asset":"hs17","room":"12/1F/14","role":"bed"}`。接入后仍能从 `mapGeometry` 反查旧接触页的撤下记录。

### 复建与回归

先按[来源说明](../../src/districts/huashan/dorm_12_13/README.md)生成原始及六人间两个 Blender 文件，放在同一目录。下面从 `engine/` 运行，`WORK` 使用新的临时目录。需要 Blender、装有 NumPy、SciPy 与 Pillow 的 Python、工程的 Node 依赖，以及含历史校园测绘提交 `d699161` 和遮挡底稿 `eb01ec1` 的本地仓库。安装脚本默认逐文件核对，在审阅后的工作树里加 `--install` 才会写入。

```sh
WORK=local/check-hs17
mkdir -p "$WORK"
D=scripts/inspection/hs17
blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P "$D/extract.py" -- "$BLENDS" "$WORK/raw"
python3 -B "$D/retire.py" "$WORK/raw"
python3 -B "$D/model.py" "$WORK/raw/after" "$WORK/model"
python3 -B "$D/shelter.py" "$WORK"
node --import tsx scripts/inspection/ascent/build.ts "$WORK/ascent"
python3 -B "$D/install.py" "$WORK"
node --import tsx scripts/inspection/hs17/walk.ts "$WORK/walk"
node --import tsx --test tests/map-hs17.test.ts tests/map-ascent.test.ts tests/map-models.test.ts
```

`walk.ts` 在原东门外生成角色，逐帧执行转向和移动，核对每次落脚与支撑，进房走到最后一个床位后折返。另起本地试玩服务后设置 `WUSHAN_URL` 为含 `127.0.0.1` 的校园入口，用 `SAMPLE_FRAMES=60 QA_OUT="$WORK/desktop" node "$D/check.mjs"` 保存实机画面和渲染计数。设置 `MOBILE=1` 并更换输出目录可复测触屏布局。加上 `SWEEP=1` 会在固定光照下平移相机，分别读取室内、外廊、红砖、地下出口及车棚五个小区域的连续 17 帧。结果写入 `motion.json`，报告抵消画面位移后的亮度差、亮度超过 247 的比例和帧间变化超过 24 的比例。

### 与广场、道路装配合测

在合并后的独立工作树保留道路版本的 `garden`、`hsreal`、`sitefit`，从本次装配接入 `ascent`、`hs17` 和 `cover`。各目录索引按资产 ID 增量合并。同一处接触页先撤旧楼，再按广场调查拆面。渲染页保留原面号和加载新楼前的远景底色。

```sh
python3 -B scripts/inspection/hs17/sitefit.py --install
python3 -B scripts/inspection/hs17/sitefit.py
node --import tsx --test tests/map-{huashan,hs17,parkway,junctions}.test.ts
```

这一步只在 `sitefit` 包含华山广场细分时改写文件。按原始九个整数坐标核对存留面，若改动只涉及接触面数或面号，就同步 `atlas` 及原来指向同一版本的道路依赖。若已发生其他改动则终止，需按新调查重新核对。当前装配里 `surface.floor.-33.-13` 由 203 面减至 123 面，第 21 号面的坐标和编号均未变。

## 华山东门、西园与星湖石拱桥

[Qiongkura 的投稿 #40](https://github.com/KevinYoung-Kw/scau-four-seasons/pull/40) 固定在 `9825629`。可搜索「华山 8、9 栋圆廊门厅」「华山 10、11 栋圆廊门厅」「华山 15 栋架空层」「新学活南广场」「华山田径场西看台」和「星湖」。两处圆廊落脚在红地垫外端，第三人称视角在门楣外。15 栋的落点在门前水平板内 60 厘米。

### 与既有地图衔接

- 以 `0e15c77` 的原生校园为底本。从 `4fd2b85` 取出三份历史文件比对，确认既有院落的三角形索引及编辑地址一致。保留 #37 的 12、13 栋、车棚和 `hscross` 坡面。西门将最后 1.41 米斜坡接回 1.18 米平台，按现有护坡和踏步轮廓补齐退役楼体留下的外露面。16 个车位只更新公共入口的步行分段。
- 保留现场校准层的原始道路输入，在 `sitefit.lanes[].after` 安装四条新曲线。读取实际路网时应先应用该层。华山前门连接线与 `1062376768.0` 的第 11 个折点相交。另四个分区在确认网格不重叠后只更新路基引用。
- 华山 14 至 16 栋旧 3 号门阶随架空层撤下。其余六处入口沿用原平台。6 号门的门框、短檐和连廊按上坡侧楼层对齐，统一校准六个门框的过梁。重新从两座新楼的可见几何生成屋顶和边缘接触面。五棵树按实际安装后的坡面落根。
- 星湖石拱桥拆成 `hsarch` 和 `hslinks` 两个分区模型，含两岸铺装共 146,288 个面。旧桥的 488 个面等桥身加载后撤下。校舍原始来源保留在 `content/authoring/huashan/` 中，按模型、对象、绘制批次和输入摘要查询。原生新增的西门护坡另列来源。
- 活动中心小蓝车 `fleet.stock.139` 与华山邮政车 `fleet.post` 移至改造后的可用位置，实体标识保持不变。投稿的网页注入工具不参与游戏安装。

### 星湖石拱桥与两岸步道

步道 `613986242` 的中心线长约 31.03 米。两端采用各自岸边的路面高程，北侧约 −5.169 米，南侧约 −4.803 米。两侧分别平伸约 8 米才起拱，中间 15 米升至 −3.04 米。湖面沿用 −6.33 米，桥孔正中净高约 2.40 米。桥面铺石宽 2.70 米，扣除两侧各 0.198 米的压顶，平坦通行部分宽 2.304 米。桥孔与桥面尺寸按夜景照片和使用者反馈估计，绝对高程取自游戏坐标。

`tools/gamekit/huashan_bridge.py` 共用一条纵断面曲线。接岸铺装按沿湖路边缘顶点收口，并与两侧人行道相连。碰撞面沿 66 排桥面石板和两岸铺装生成，另建栏柱与双道垂链的碰撞。只改桥面和桥头的干地区域高程，保留水面、原始导航图和室内路线。

在石拱桥阶段 `ed2cb2e4` 的工作树中进入 `engine/`，运行 `python3 -B scripts/inspection/hs40/bridge.py` 可用 NumPy 复核两份模型、碰撞层和依赖摘要。加 `--install` 仅写入仍与该基线相同的文件。若修改几何，需先依照 [Blender 导出说明](../../game/roads/huashan-east.md) 更新桥体 PLY，再重新生成 `commons.py` 的材质记录与受影响的航拍图。用 `node --import tsx scripts/inspection/huashan/walk.ts` 检查 198 条道路、桥上五条纵向采样线和两岸之间的往返步行。试玩本次源码时使用仓库根目录的 `python3 tools/gamekit/build.py --source --out <新目录>`，固定版运行包仍对应先前发布。

存档迁移先检查原站位。旧桥面失效时，只允许在原水平坐标投影到唯一的 `hsreal-bridge-deck` 行走面，最大高差 1.4 米。温氏楼移树涉及的旧站位仅允许退到两米内指定地面。迁移范围和适用的源版本见 [checkpoints.json](../content/campus/checkpoints.json)。

### 从 #40 原稿复建

以下步骤用于还原历史版本，当前桥面与碰撞另按上节复核。

从含上述 Git 提交的仓库进入 `engine/` 目录。第一阶段只使用已核对摘要的作者几何模块与地图原件，在独立的无网络环境执行。下列命令适用于 macOS。安装阶段使用已安装 NumPy 的 Python，先仅比较文件。项目工作区内的生成结果归入 `local/`。

```sh
WORK="$PWD/local/hs40-build"
GEN=/opt/homebrew/bin/python3
"$GEN" -I -S -B scripts/inspection/hs40/prepare.py "$WORK"
(
  cd "$WORK"
  /usr/bin/env -i LANG=en_US.UTF-8 HOME="$WORK/home" USER=builder PATH=/usr/bin:/bin TMPDIR="$WORK/tmp" \
    /usr/bin/sandbox-exec -f "$WORK/policy.sb" "$GEN" -I -S -B "$WORK/generate.py"
)
python3 -B scripts/inspection/hs40/install.py "$WORK/output"
node --import tsx scripts/inspection/fleet-entry.ts "$WORK/boarding.json"
node --import tsx scripts/inspection/huashan/walk.ts
node --import tsx --test tests/map-{huashan,hs17,junctions}.test.ts tests/parking-support.test.ts
```

`install.py` 默认逐字节核验。使用 `--stage "$WORK/candidate"` 可单独输出，便于核对其他地块的后续修改。从基线首次安装时用 `--install`，如遇变更会在首次写入前中止。首次安装后再用 `fleet-entry.ts "$WORK/boarding.json" --install` 生成并逐辆实走车棚路径。不同验证运行需使用各自的报告文件名。
