# 五山地形与分区共建

这套工具读取旧测绘标注、R74 地形、原生模型及已装配的游戏，输出独立的 Blender 工作台和离线地图。先在副本中定位、量高差、查两侧路肩。通过项目的[试烘焙与回装](../../.agents/skills/wushan-terrain/SKILL.md)后再改正式装配。工具不修改模型原件、线上版本或存档。

## 从哪里开始

| 手头的工作 | 最短路径 |
| --- | --- |
| 看哪片缺资料 | 浏览器直接打开交付的 `五山地形与分区.html`，切到旧图依据。选地块或量剖面，导出 JSON |
| 补一处建筑 | 先看单点工作包的 A、F 层和 `models.json`，另存 `.blend`，只在「00 · 本区编辑」里做新增内容。替换原生集合沿用[局部取件](../../.agents/skills/wushan-site-edit/SKILL.md) |
| 查道路或门槛 | 用 `section.py` 对照多层高程，用 `probe.py` 查试算改了多少土。两者坐标均以米计 |
| 审查新版本 | 用 `impact.py` 查新旧址和附近道路。重做来源清单后用 `refresh.py` 重算。优先看 `corridors.csv`、`physics.csv` 和 `tree-contact.csv` |
| 查来源和容量 | 用 `catalog.py` 登记指定目录，`capacity.py` 对比新文件。跨账户只传来源键和授权的局部包 |

`PACK` 指授权的完整本地交付目录。`JOB` 是仓库外新建的绝对路径。`T` 指本目录。`BLENDER` 指 Blender 可执行文件。示例在共建仓根目录运行，输入均需自行持有使用权限，所有输出使用新路径。

~~~sh
T="$PWD/tools/terrain_survey"
JOB="$(mktemp -d)"
BLENDER="$(command -v blender)"
# 仅查交付数据需要 Python 3.12 和 NumPy。完整复建还需要以下依赖。
python3.12 -m venv "$JOB/venv"
PY="$JOB/venv/bin/python"
"$PY" -m pip install -r src/campus/terrain74/requirements.txt contourpy==1.4.0
npm --prefix engine ci
~~~

使用 Node 24 和 Blender 5.2 LTS 验证。旧 PDF 解析额外使用 PyMuPDF 2.3。DWG 使用 LibreDWG 0.15 的 `dwgread`。单点与总图脚本总是关闭 Blender 自动脚本，输入仍须来自可信的建模工程。

## 选点、查高差和交接

~~~sh
"$PY" "$T/validate.py" "$PACK"
"$PY" "$T/probe.py" "$PACK/分区数据" --at 433.35 -485.57
"$PY" "$T/probe.py" "$PACK/分区数据" --game --line 433 485 438 485 --spacing 0.5
"$PY" "$T/register.py" find "$PACK/模型索引" --at 99 -450.4 --limit 4
"$PY" "$T/job.py" "$SELECTION" --pack "$PACK" --out "$JOB/spot" --blender "$BLENDER"
~~~

`validate.py` 面向未编辑过的完整交付，重算网格与法线指纹，对照以前的 Blender 回读。`probe.py` 默认输入 Blender 东、北坐标。`--game` 接受游戏 X、Z。`SELECTION` 是地图导出的点、路段、地块、建筑、剖面或树木 JSON。`job.py` 对照正在使用的源码和装配版，按需取 WSP 可见面、局部支撑、道路、岸线、实体接触和来源索引。切片默认外扩 20 米。超过 600 米的长线可分段或直接用分区工作台。`--roads` 可选，指向 `pieces.py` 生成的临时目录，额外带入 R74 路桥图层。

打开 `site.blend`，在编辑集合的门口和路缘各放一个空物体。自定义字符串 `wushan.anchor` 填部位名称，`wushan.host` 可填支撑层 ID。保留原世界坐标，另存到新路径 `EDIT`。在多层位置先查支撑列，再指定宿主。

~~~sh
SITE="$PACK/单点工作包/紫荆桥"
"$PY" "$T/section.py" "$SITE" --at 433.35 -485.57
"$PY" "$T/section.py" "$SITE" --at 433.35 -485.57 15.68 --host surface.deck.13.15
"$BLENDER" -b --factory-startup --offline-mode --disable-autoexec --python-exit-code 1 \
  -P "$T/site_studio.py" -- check "$SITE" "$EDIT" "$JOB/anchors.json"
"$PY" "$T/section.py" "$SITE" --file "$JOB/anchors.json"
"$PY" "$T/section.py" "$PACK/单点工作包/接边试验北" \
  --compare "$PACK/单点工作包/接边试验南" X+01Y-02 X+01Y-03
~~~

`dzM` 是标记 Z 减指定支撑面 Z。正数悬高，负数下穿。`select-host` 表示多层未选，`select-level` 表示同一宿主有多个等距面。`no-support` 只说明现有包未提供可靠支撑面。`section.py` 做三角形垂线相交，车辆净空、碰撞规则和连续走法仍要进引擎检查。`site_studio.py check` 会比对原面、法线、变换、顶点色和来源编号，另列编辑对象外框。记录不等于已经合入。

## 换底本和重算

`refresh.py` 读取当前检出的共建仓。重建原地表后，给它准备好的本地参考资料，先获得约十几 MB 的网格、离线地图、路网归属、现场表和检查结果。需要分发 Blender 工作台时，在同一命令末尾加 `--blender "$BLENDER"`。大网格、装配快照和中间缓冲只在临时目录使用。输出中的 `refresh.json` 标志完整跑完。已交付的总图索引、单点包和手工验收资料不会自动沿用。

~~~sh
"$PY" src/campus/terrain74/rebuild.py --ground-only --blender "$BLENDER" --out "$JOB/ground"
"$PY" "$T/refresh.py" "$PACK" "$JOB/ground/terrain74" "$JOB/recalculated"
~~~

若本次修改了原生建筑的来源版本，先按下一节更新参考库。重算流程对照主集合和单体 SHA-256。收到新的 DWG 时核对图层、单位、坐标基准和配准残差后重新解析。地形底本、装配快照和选区必须属于同一份标定。不同世界版本只有在原始接触、所有分层字段、路网和样点都相同时，才能使用 `compare.py` 的兼容记录。画面、实体和水下开挖仍应重查。

### 从本机资料准备一个新的参考库

`DWG` 是已核对图层的地形图，`DWGREAD` 是命令的绝对路径。`OLD` 指作者索引登记的母工程，`NEW` 指用于对比的下一版。`MODELS` 指用户主目录下明确定义的源模型目录，可追加多个目录。需要旧平面图叠加时，另装 PyMuPDF，将 `PLAN` 指向这次已核对的旧平面图。不同 PDF 有不同图框和手绘笔迹，需重新选控制点。

~~~sh
REF="$JOB/source"
mkdir -p "$REF/检查记录"
"$PY" "$T/survey.py" "$DWG" "$REF/旧图判读" --dwgread "$DWGREAD"
# 仅有匹配的旧平面图时运行下一行
"$PY" "$T/plan.py" "$PLAN" "$REF/旧图判读/plan.json"
"$PY" "$T/catalog.py" scan "$JOB/library" "$MODELS"
"$PY" "$T/capacity.py" "$JOB/library/inventory.json" "$NEW" --gb 400 --reserve-gb 100
run_survey_blender() {
  "$BLENDER" -b --factory-startup --offline-mode --disable-autoexec --python-exit-code 1 -P "$@"
}
run_survey_blender "$T/library.py" -- "$OLD" "$REF/共用底本"
run_survey_blender "$T/library.py" -- "$NEW" "$JOB/second" --audit-other
cp "$JOB/second/library.json" "$REF/检查记录/R80-library.json"
run_survey_blender "$T/district_library.py" -- "$JOB/library/inventory.json" "$REF/共用底本/单体"
"$PY" "$T/refresh.py" "$REF" "$JOB/ground/terrain74" "$JOB/rebuilt" --blender "$BLENDER"
~~~

`R80-library.json` 是这版交接格式中对照清单的固定文件名。实际版本以清单内的整文件散列为准。`catalog.py scan` 可加 `--reuse 上次的inventory.json`，按文件号、长度和修改时间复用扫描记录。`resolve` 和容量检查在确认可用时会读文件重新计算。`capacity.py` 默认只模拟清单内的逻辑字节，可用 `--extra-bytes` 预留贴图、其他内容和试烘焙空间，`--volume` 单独查询所在卷的实际余量。脚本没有删除、硬链接或归档命令。关联材质、库覆盖和相对路径仍需核对。
## 谁受一次换楼影响

~~~sh
# 先在仓库根目录设置 T、PY、JOB、BLENDER 和 run_survey_blender
run_survey_blender "$T/legacy_blend.py" -- "$OLD" "$JOB/old.json.gz"
run_survey_blender "$T/legacy_blend.py" -- "$NEW" "$JOB/new.json.gz"
(
  cd engine
  node --import tsx scripts/inspection/sitefit/terrainSnapshot.ts "$JOB/current"
  node --import tsx scripts/inspection/sitefit/survey.ts "$JOB/models.json"
)
LAYOUT="$PACK/分区数据/layout.json"
REVIEW="$PACK/检查记录/second-pass.json"
"$PY" "$T/register.py" join "$JOB/old.json.gz" "$JOB/new.json.gz" "$JOB/models.json" "$LAYOUT" "$JOB/index"
"$PY" "$T/impact.py" "$JOB/old.json.gz" "$JOB/new.json.gz" "$LAYOUT" "$JOB/current" "$JOB/effect" \
  --review "$REVIEW" --contains 竹园宾馆
"$PY" "$T/pieces.py" "$LAYOUT" "$JOB/ground/terrain74" "$JOB/current" "$JOB/buffers" --review "$REVIEW"
~~~

只核对同名原始网格、世界变换、显示和集合归属。更名会得到一对新增和消失的名称。动画、材质、UV、修改器求值和实际构造另核。`changed.csv` 的 `before` 和 `after` 都进入空间分析。`impact.json` 区分旧址、新址、含 4 米复查范围的区块、直接邻块和相交路段。默认范围可调，只用于派工。`job.py --roads "$JOB/buffers"` 复用这批原模型缓冲。大项目无需给每位作者一份总图。

## 高程依据和验收边界

- 使用 [R74 地形](../../src/campus/terrain74/README.md)的 Blender 坐标，X 东 Y 北 Z 上。游戏坐标为 `(X, Z - 6.13, -Y)`。旧图数值 H 暂按 `H - 30` 放进对比图层。这个零点沿用旧建模约定，未取得水准基点。
- 历史 DWG 解析器按特定图层、点符号和标注方向工作。若文件版本、编码或图层定义变化，先查 `survey.json` 的来源统计和 `alignment.csv` 的独立留出行。不能把二维多段线的默认高程当测点，也不能靠线条颜色推算缺字标高。
- `elevation.npz` 的 `bed` 是原始土面，`prior` 是场地设计参考面，`delta` 为试算修正毫米，`history` 是带空白的历史 H，`xyz / ids / kind / faces` 保留三角网的点位、来源和有效面。2 米格，列向东，行向南。样点坐标 `(2c - 1779, 1269 - 2r)`。△Z 分别加到原土层和游戏源格网上。游戏原点不同，须对角线重采样并取整到厘米。`compare.py` 只测试导出差值。
- `zone` 为按 `report.json.zoneOrder` 从 1 起的归属。`protection` 按位或。1 道路与跨越面包络，2 基座，4 水域，8 运动场和广场，16 既有接口，32 校外，64 装配支撑、湿区或开口。保护只约束本次离线试算。多层处保留宿主，禁止按最高交点覆盖下穿空间。
- 三角网只保留干地内的短边和合理坡度，最近依据须小于 62 米，三角形最长边不超过 105 米。修正按距离衰减，限制在 ±3 米。附加修正的相邻差上限为每 2 米约 14.5 厘米。这些是试算参数，不能当测绘精度或真实地物坡度。
- 128 米地块对齐四个游戏页宽，从原三角形切出，保留原对角线。在公共边界按 1 米分割，用母网格外圈计算法线。先查 `corridors.csv` 确认名义路幅是否受影响，再查 `physics.csv` 的净空、洞口和岸线。原先存在的白边、贴图接缝、碰撞和导航要分别取证。
- 现场回传保留 `field.csv` 表头。设 `FIELD` 为填好的副本，用 `"$PY" "$T/fieldwork.py" intake "$PACK/现场核对/requests.json" "$FIELD" "$JOB/observations.json"`。同一任务测多个部位时复制行，分开写任务号、部位、真实坐标、绝对高程、基准、日期和证据编号。空行不计，混用基准会失败。接收结果保留为待核观测，人工核对基准、点位、时间和宿主后再定曲面。

## 游戏地形试烘焙

从同一底本按[地形包复建说明](RELIEF.md)生成可逆候选。复建在临时目录读取现行地图，自动排除旧试验层，分别核对地面、物体、树木、水域和来源。换版时不要跨分支覆盖清单。

## 本地测试

~~~sh
"$PY" -B -m unittest discover -s "$T" -p 'test_*.py'
"$PY" -I tools/ci/terrain.py inputs
npm --prefix engine run typecheck
(
  cd engine
  node --import tsx --test tests/survey-road-support.test.ts
  node scripts/inspection/sitefit/terrainDesk.mjs "$PACK/五山地形与分区.html" "$JOB/desk-test.json"
)
"$PY" -I tools/ci/terrain.py world
~~~

地图页仅在本地加载。输入图纸、交付包、来源清单和未授权的测绘标注请保留在本地。来源和许可见[整校资料与署名](../../src/campus/terrain74/CREDITS.md)。脚本许可不覆盖模型或第三方数据。

## 按需分发

用完整交付目录中的 `复建工具/share.py` 预估每次传输。按实际 Blender 回读表追踪链接，同一地形或共用原生库传一份。只选单点会带上该地点的全部参考与回读数据，再附必要检查工具。不会附上用户路径清单、旧图纸或全校登记表。已经核实接收目录时可加 `--have 目标目录`，内容不同的同名文件会阻止生成增量包。命令只生成本地文件，不会向其他人发送。

~~~sh
"$PY" "$T/share.py" "$PACK" --district 泰山 --district 启林南
"$PY" "$T/share.py" "$PACK" --site 临水步道 --site 地库开口 --zip "$JOB/临水和地库.zip"
~~~

打包前在交付根目录的 `复建工具` 放入本目录的[分发说明](分发说明.md)、`section.py`、`site_studio.py`、`lattice.py`、`studio.py` 和仓库的 `LICENSE`。封装后读取整个 ZIP 校验所有发送字节。
