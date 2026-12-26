# 校道家具与接触面

以校园源模型 `d6991615be2ba2b407329827e34f15ae2f6de513` 为依据。下表描述游戏中的已知布置，未经现实校园测绘核验。每张长椅有两个独立坐点。玩家在正常抵达后按交互键坐下，再按一次离座。

| 来源 | 布置 | 已接入 | 检查结果 |
| --- | --- | --- | --- |
| `src/seasons/street.py` 第 190、318 行 | 行政楼花径两侧 | 8 张，16 个坐点 | 原简化模型。脚下是有坡度的石边 |
| 同文件第 336 行 | 惠泽亭一侧 | 1 张，2 个坐点 | 旧底架埋入地面约 32 厘米。保持水平坐标，按两对钢脚处地面修正整件 |
| `src/campus/finish.py` 第 61 行 | 东侧庭院 | 3 张，6 个坐点 | 沿用三组原位置 |
| 同文件第 61 行 | 场馆原址 | 1 张，2 个坐点 | 西侧平台边裁掉了部分椅子及相邻分类箱。整组向平台内移 30 厘米。另一张旧椅与新馆广场钢柱重叠，保留缺口记录 |

## 怎样核对

`scripts/campus/street.ts` 扫描交付包的全部渲染页。两个木饰面只用来生成候选，最后要逐条对照 6 条座板、靠背截面、宽度、朝向、坡度、两个坐点的支撑和双脚的落地高度。发现未归属的长板、重复面、裁缺、阻挡柱变化或新的姿态异常都会中断生成。检查范围限于这一类原型，不能据此推断其他家具都能用。

`src/content/slats.ts` 可接入其他地图的三角面和支撑查询。物理形状用薄坐垫体和倾斜的靠背包围盒近似，不逐个模拟螺钉与板缝，保留椅底空间。固定物的局部点随物理旋转，脚点沿世界重力方向下落。分类箱使用原外框的实体包围盒，箱盖向外多出约 3 厘米，未加入开合交互。其它同型分类箱已有原始接触，未重复加盒。

`street_ground.py` 从原始网格恢复两组各 1,316 个三角面的整椅和 474 个三角面的西侧分类箱。校核颜色、原始拓扑计数和位置，不新增叠放的可见副本。花径石边沿用 `src/seasons/places.py` 第 48 行约 23 厘米宽、18 厘米高的截面及原有端点。按地形网格与对角线分段，石边顶面高出地面 16.5 厘米，顶部与侧面共同进入接触表。坐下与离座按同一条抬脚路径反向执行。仅在有低台差时分段扫掠，仍按原胶囊半径检查真实阻挡。导航同时采样细长护栏的多个高度，以免用整条栏杆的中点高度决定通行。

在正常检出中可直接复核生成结果与 Agent 索引。

```sh
./node_modules/.bin/tsx scripts/campus/street.ts --check
./node_modules/.bin/tsx scripts/campus/fixtures.ts --check
./node_modules/.bin/tsx --test tests/street.test.ts tests/volumes.test.ts tests/transfers.test.ts
printf '%s\n' '{"schema":1,"pack":"campus.street","kind":"seat"}' | npm run -s agent -- campus parts
printf '%s\n' '{"schema":1,"pack":"campus.street","state":"gap"}' | npm run -s agent -- campus parts
```

`street.apron.2` 的 `slats.missing-surface` 表示当前包中已经没有这件旧物。原占位穿过 `surface.shell.2.15` 中高约 11.23 米的广场钢柱，未生成碰撞或坐点。倾斜座椅的宿主旋转由 `host.rotation` 四元数表示，坐点分别有自己的世界朝向。

## 实走与浏览器

```sh
QA_OUT=local/seating ./node_modules/.bin/tsx scripts/qa/seating.ts street. --record
QA_OUT=local/seating-all ./node_modules/.bin/tsx scripts/qa/seating.ts
QA_OUT=local/floors ./node_modules/.bin/tsx scripts/qa/floors.ts
QA_OUT=local/routes ./node_modules/.bin/tsx scripts/qa/pathing.ts --all
```

首条命令从行政楼、湖区、东岸或体育馆西廊的既有入口出发，逐个跟随导航，检查抵达、普通交互目标、坐下事件、离座事件和站立净空。26 个新坐点均走通，合计 48,104 个输入步，约 2,069 米。连同看台、场馆和西园，首轮 445 个目标共 597,021 个输入步。该数字统计已知来源的坐点，不含其他地图与尚未确认的网格。双脚的地面探针离支撑面小于 2.5 厘米，不能代替逐帧鞋面网格检查。

用同一份编译结果启动开发服务，另开终端运行以下命令。端口按开发服务修改。脚本复放 5 个代表点的真实输入，各保留进场、跨步、侧面、落座、起身 5 帧，核对时间、占位、离座位置与 WebGL 错误。第二轮为浏览器触屏模拟。

```sh
WUSHAN_URL=http://127.0.0.1:4271/ QA_OUT=local/street node scripts/qa/street.mjs
MOBILE=1 WUSHAN_URL=http://127.0.0.1:4271/ QA_OUT=local/street-touch node scripts/qa/street.mjs
```

## 由上游整包重建

重建请使用独立工作树及固定的上游版本，参见 [接续说明](CONTINUE.md)。从空目录完整重建时去掉 `--reuse-pages`，分卷将直接保存完整的逻辑包。已有上游分卷时可使用下列命令。

```sh
node scripts/campus/decode.mjs ../scau-wushan
python3 scripts/campus/mesh.py --reuse-pages
python3 scripts/campus/surface.py
python3 scripts/campus/navigation.py
python3 scripts/campus/cover.py
python3 scripts/campus/locations.py
python3 scripts/campus/indoors.py
python3 scripts/campus/plots.py
python3 scripts/campus_index.py
./node_modules/.bin/tsx scripts/campus/fixtures.ts --write
./node_modules/.bin/tsx scripts/campus/street.ts --write
QA_OUT=local/check-trees ./node_modules/.bin/tsx scripts/qa/tree-ground.ts
npm run build -- --map=campus
```

`--reuse-pages` 同样从源生成所有页面。工具只复用与原分卷逐字节一致的内容，写出一个独立的差异卷及组装表。下一轮仍与原分卷比对，替换同一个差异卷，不能链接上一轮差异卷。若差异超过 8 MiB 或分片过多，去掉该选项整包重建，审查并更新完整卷集。每次提交应同时包含 `atlas.json`、它引用的所有变更卷、接触包、导航包和重新验证过的家具清单。构建时先校验两份物理源、范围及逻辑包 SHA-256，再按页验证散列。浏览器仍按页读取，地图版本仅依赖逻辑包。

首轮 4,210 页复用 4,196 页，14 页与头目录共占 2,828,496 字节。相对岸线基线 `4d57a7f` 仅 12 个花径接触页不同。原地形、湿区、挖空掩码和 16,537 株树的二进制记录一致，树根审计统计保持不变。局部来源页散列更新在 [树根记录](audits/tree-ground.csv) 中。不同 Python、压缩库与原始数据会影响归档散列，重建后应复跑核验。
