# 五山地点核对记录

手机地图「建筑」和 Agent 的 `context` 共用同一套匹配。输入 `华山十二栋` 或 `HS012`，会同时找到模型里的首层走廊和共用楼外轮廓。输入 `教五B`，只提供组团外的定位。输入 `创客空间`，可找到底图点位所在的建筑，楼号仍待核。没有可靠对应关系的调查编号不会替换成最近建筑。

## 统计口径

核对基于 [上游 d6991615](https://github.com/KevinYoung-Kw/scau-wushan/tree/d6991615be2ba2b407329827e34f15ae2f6de513)。原调查清单的 372 条、27 项专项、196 项通用、26 项待对号及 123 项未匹配均原样保留。下表统计引擎有证据的绑定范围，不代表现实门牌或完整室内已验收。

| 片区 | 清单 | 有绑定 | 未定 | 原「待对号」中仍未定的编号 |
| --- | ---: | ---: | ---: | --- |
| 中心区 | 24 | 6 | 18 | ZX-025、027–029 |
| 南区 | 19 | 12 | 7 | NQ-007 |
| 历史建筑区 | 26 | 15 | 11 | — |
| 华山 | 83 | 53 | 30 | HS-008–011、014–018、038 |
| 嵩山 | 73 | 65 | 8 | SS-032–034、063 |
| 泰山 | 27 | 25 | 2 | TS-012 |
| 启林北 | 25 | 21 | 4 | — |
| 燕山 | 56 | 16 | 40 | — |
| 启林南 | 16 | 12 | 4 | QN-002–005 |
| 茶山 | 23 | 0 | 23 | — |
| 合计 | 372 | 225 | 147 | 24 条 |

- **225 条绑定对应 224 个不同轮廓**。220 条仅有外观，2 条有室内模型，1 条为竞赛馆可玩片段，新增的 2 条仅覆盖模型中明确命名的华山 12、13 栋首层走廊。走廊共享轮廓 `613986275`。上游 `site-nav.gz` 的 `sites/0/spawns/2` 和 `/3` 指向两个独立位置，`locations.json` 与 `corridors.json` 都有相应入口和路径。轮廓内检测到 96,163 个华山专项模型面和 4,324 个室内接触面。以上证据不能推断两栋房间或全部楼层可达。
- **可检索轮廓从 223 增至 242**。除上述 224 个外，18 个可由来源明确的工程部件、底图名、图内点位或组团名称检索。别名记录共 99 条，其中标签 67、候选组团名 12、部件 8、地标 8、底图点 2、具名走廊 2。复用了现有模型。余下 332 个轮廓只有泛称，保留其几何与来源，未加入地点列表。
- **147 条未定记录**。123 条没有对应轮廓。竹园餐厅及 A/B/C 栋 4 条缺少分栋证据，轮廓台账中的 ZX-022–024 只指工程分区。黑山 12 幢和真维斯学生活动中心 2 条只有候选。另有 12 条只能到华山或教五组团。HS-038 的学院办公楼与底图农业工程实验楼用途不一致。4 条嵩山住宅记录及 TS-012 的栋号有冲突。底图的创客空间和创新创业学院两点均落于轮廓 `205502513`，不能据此认定是 18 栋或 28 栋。茶山的教工住宅来自专项模型名，23 条调查门牌均未确认。
- 手机地图仅对原有 `anchor.travel` 落点提供直接到达。楼外终点、分栋待核或单独部件均显示范围和可到附近的距离。路线指向可通行区域，不代表门口经现场查验。

## 重现与续核

```sh
python3 scripts/campus_index.py --check
python3 scripts/campus_index.py --query HS-012
python3 scripts/campus_index.py --query TS-012
printf '%s\n' '{"schema":1,"query":"教五B"}' | npm run -s agent -- campus context
printf '%s\n' '{"schema":1,"query":"HS012"}' | npm run -s agent -- campus context
./node_modules/.bin/tsx --test tests/places.test.ts
WUSHAN_URL=http://127.0.0.1:4187/ node scripts/qa/map-places.mjs
```

运行浏览器测试前先启动同版本网页。脚本会用桌面和触屏检查检索、选择、证据文案、可执行的导航与直达按钮，截图和查询记录保存在 `local/map-places/`，可用 `QA_OUT` 指定目录。

只需随仓文件即可核对记录数、调查表 SHA、绑定与候选唯一性、已命名轮廓的模型和碰撞命中、分支引用及生成结果。若已有同版本的上游离线解码目录，可运行 `python3 scripts/campus_index.py --check --survey local/survey` 核验 `footprints.csv`、`base.json`、`districts.json` 的完整 SHA 和具体标签，同时对照 `site-assets.json` 内记录的压缩包哈希与 `walk.json` 的解码标签。此命令不重烘地形或下载资料。

`content/campus/index.json` 的每条未定记录均有 `pending.reason` 和清单行号。具备候选轮廓的另列 `candidate`。查询得到的 `place.scope` 区分已绑定轮廓、共用组团、走廊、部件、地标或底图点，`place.match.source` 指向命中的名称来源。存档中的实体 ID 不用改名。新增别名须在 `scripts/campus/place_names.py` 写明同轮廓或直接来源并重新运行 `python3 scripts/campus_index.py` 生成索引。通用匹配器只读编译后的可选 `plot.aliases`，不依赖校区文件。

## 西南门与五山站 A 口

输入 `campus.southwest-gate` 可导航或直接到达西南门外的铺装广场。`content/authoring/r79.json` 清单 NQ-020 记录西南校门和门卫室。学校的[华山运动场交通说明](https://xg.scau.edu.cn/2023/0322/c11459a354659/page.htm)将西南门与地铁三号线五山站 A 出口联系起来，[校园交通管控通知](https://bwc.scau.edu.cn/2026/0828/c786a442337/page.htm)还单列了南门（茶山牌坊门）。因此地铁 A 口可用于寻找西南门，原来的南门 `campus.gate` 仍是另一个目的地。

[原校门模型](https://github.com/KevinYoung-Kw/scau-wushan/blob/d6991615be2ba2b407329827e34f15ae2f6de513/src/campus/entrance.py#L325-L332)给出门轴和独立的地铁口。转换到游戏坐标后，门轴的 x、z 为 `[-683.794,487.591]`。近景页 `0a59eb1b7d8a6df2` 中两侧石页的中心缝与轴线相距 8.50、8.63 米。落点 `[-682.06,-5.6,499.48]` 在门外约 12 米，默认朝向门内。导航沿粤汉路进入，经门轴和斑马线抵达同一落点。

运行 `node --import tsx --test tests/southwest-gate.test.ts` 验证石页位置、干地和直接向前穿门。下列两组独立操作分别覆盖门外传送后原路折返与从广场步行、骑车导航到门外。

```sh
node --import tsx scripts/qa/district-paths.ts campus.southwest-gate
QA_OUT=local/gate-trips node --import tsx scripts/qa/pathing.ts --record \
  arena.point.plaza:campus.southwest-gate arena.point.plaza:campus.southwest-gate:blue
```

## 芷园食堂西阶

泰山片区加入东区游泳场后，`campus.cafe` 的旧坐标 `[730,-3.3,454]` 落在主池泳道内，传送会被拒绝。保留原地标 ID、名称和 `customize.json#/landmarks/22` 的来源记录。`scripts/campus/locations.py` 将落点移至西阶正前方的干地 `[740,-2.782,430.32]`，向东看。相对旧点，向东 10 米、向北 23.68 米，高 0.518 米。

位置依据是 TS-007 的轮廓 `205495147` 与游戏实际显示的西阶前缘。一级近景页 `a33217810ff89a31` 中阶沿 x 约 742.96 米，z 从 428.202 延伸至 432.438 米，中心为 430.32 米。传送后向东步行约 2.43 米即可到阶前，再原路走回。此项验证覆盖建筑外部，未开放食堂内部。运行 `node --import tsx --test tests/district-paths.test.ts` 可从渲染网格重新读取阶沿并验证这段通行。

## 路线抽验

从西北广场起步。外观轮廓优先用已有入口，其余在楼外最近的候选点之外再检查 8 米，优先选择邻近 8 格可通行、前后左右 1 米内落差不超过 14 厘米的位置。找不到时保留原可达点。相同的投影用于抵达判断。遇到横坡、急弯附近有障碍格等情况，手机显示停靠建议。Agent 可从 `advisory.at` 和 `reasons` 区分风险点与建议停靠点 `parking`。路程仍计算到目标，玩家可以自行继续骑行。

| 复测 | 范围 | 结果 |
| --- | --- | --- |
| 静态投影 | 242 个可搜索轮廓，各步行、骑行一次 | 484 个点均落在地图可行范围。6 个目标不符合平坦停车检查。此项未运行车辆 |
| 物理输入 | 新增的 18 个楼外地点及 2 条首层走廊，各步行及小蓝出发一次 | 40 条到达，共 904,859 帧，47.22 公里。骑行中 12 条直接骑到，8 条测试驾驶员选择停靠后步行 |
| 受阻复测 | 原失败的 5 条和后续抽检发现的 2 条骑行 | 7 条到达，其中 5 条使用停靠建议，2 条骑到楼外 |

初测华瑞亭、农业工程实验楼在离原终点不到 1 米处擦到地面或墙角，改用净空更好的楼外终点。惠泽亭在离终点约 3 米处急转碰到低墙。竹园宾馆南排、东区运动场西看台、十七号楼和图书馆信息楼在斜坡或坡折处车身触地。后五条已验证可先停再步行通过，未证实能全程骑行。初始受阻录像可用改动前的同一版路线和命令重现。其余轮廓仍需实际通行检验。

```sh
./node_modules/.bin/tsx scripts/qa/approaches.ts
QA_OUT=local/places ./node_modules/.bin/tsx scripts/qa/pathing.ts --places
QA_OUT=local/retry ./node_modules/.bin/tsx scripts/qa/pathing.ts --record \
  arena.point.plaza:plot.986109451:blue arena.point.plaza:plot.693383712:blue \
  arena.point.plaza:plot.693481413:blue arena.point.plaza:plot.875393862:blue \
  arena.point.plaza:plot.205495150:blue arena.point.plaza:plot.875393865:blue \
  arena.point.plaza:plot.614119185:blue
```

`approaches.json` 记录每个目标的到达点、落差检查、停车建议和风险来源。实走报告 `pathing.json` 记录路线、碰撞事件、实际停靠点、步行接续及到达状态。成功要求触发导航到达事件、人物实际落地、当前位置与末端目标距离步行不超过 0.28 米或骑行不超过 1.6 米。无需修改世界或临时增加入口。若需扩展物理覆盖，使用 `pathing.ts --outlines --walk` 或 `--outlines --ride`，两个结果目录分开指定。
