# 华山 9 栋快递站 · 道路与可用车位

## 玩法声明

在「华山 9 栋 · 门前上坡」`huashan.grade` 出发。向左看，蓝色货斗、绿色篷顶的三轮车在马路对面楼梯脚的砖地上。走到车旁按 **E** 上车。出车位后绕过减速带驶上坡道，到华山路可向两边行驶。**C** 切视角，**E** 下车。原有厢式轻卡仍是 `fleet.parcel42`。

- 手机 **P** → 出行 → 全部车辆，搜「蓝篷」或 `H9029`，点「找车」。独立地图 **M** 显示通向车边的路线。车辆位置随行驶变化。手机与地图共用车辆目录。
- `H9001` 至 `H9029` 是车号。`H90 单车` 有 7 辆，`H90 电瓶车` 有 21 辆，`H9029` 是 `fleet.depot.canopy`。这些号码只用于游戏。车架、转向、座位、脚撑和车轮由现有载具系统处理。三轮车复用电动三轮底盘，配独立车篷碰撞、货斗和尾板。未增加快递任务。
- `content/vehicles/depot.json` 保存原车位、停放姿态和步行接近点。`content/vehicles/hsCanopyTrike.json` 给出三轮车几何、轮心和关节。作者可用 `wushan.fleet({text:'H90'})` 读车况，`wushan.route('fleet.depot.canopy')` 查路线，使用既有命令和事件操控实体。

## 来源与边界

基线 `f95618f01bcd53fdd6eea5b169de0c740aaf7a26`。沿用 Qiongkura [投稿 #48 的固定输入](https://github.com/KevinYoung-Kw/scau-four-seasons/tree/349aa44bca3724ecc5faab02b5aea9ed04a2c77b)、#40 原路、引擎共享车模和原许可。三轮车从投稿的雨篷车原型重新拆轴，细节和操控空间按游戏调整。没有导入新外部模型或把整份旧预览盖回新地图。

[坐标与偏差记录](../../docs/model-deviations/huashan-depot.md)列出接缝位置与可复验边界。改动从 `tools/gamekit/huashan_*.py` 的源几何开始，旧预览仍可独立生成。`hsdepot/bake.py` 只在有车位清单的游戏装配中去掉静态车壳与原来的占位碰撞。路口采用一条公共截线，向两侧输出可见面、路床和行走支撑。保留星湖桥、东西门、泰山站、其他分区、车位之外的导航数据与树号。

## 复建

在含完整历史的 `engine/` 下执行。没有 #40、#48 的历史对象时，先在有完整历史的开发副本中复建。已用 Node 24、Python 3.12、NumPy 2.5.5、Shapely 2.2.0 验证。用自己的新目录，避免把两次采样拼在一起。

```sh
npm ci
export OPENBLAS_NUM_THREADS=1
PY=python3
sc=scripts/inspection/sitefit
hs=scripts/inspection/hsdepot
OUT="$(mktemp -d)"
"$PY" -IB "$hs/bake.py" "$OUT/geometry" --verify
"$PY" -IB "$hs/carrier.py"
"$PY" -IB scripts/inspection/parcel42.py
node --import tsx "$hs/park.ts" "$OUT/geometry/output/ride-bays.json"
node --import tsx "$hs/checkpoints.ts"
```

`bake.py` 默认把拟装配文件写入工作目录的 `candidate/`。`--verify` 重建并逐字节比较 35 个文件。`--reuse` 只用于自己已校验的工作目录。`--write` 写回当前检出，装配前校验现有来源和签名，发现其他作者更新就停下重新定基线。`carrier.py` 和 `park.ts` 单独验证车模与姿态，`--write` 只在明确重建本模块时用。

1. 车位清单只接收 29 个带来源的标记。三轮车低模和近景包分开。对新模型的改动先检查脚位、灯、轴距和开合，保留旧轻卡的产物签名。
2. 每次切路面，重新按节点、上向法线、颜色和索引选取 `commonsDecks.json` 中的沥青面。仅换摘要会把旧的面号写到新位置。两棵涂白的树先查 `treeSockets`、测量尺寸、坐标及宿主，再重签 `treeProfiles.json`。其余路面材质不变。
3. 换完接触层后，重新采可见铺装与草根遮罩。`roadbed` 改动会更新引用它的层头，不能手改摘要跳过签名检查。`central`、`taishan`、`districts`、`northbank`、`sitefit` 和 `tsexpress` 的几何负载未替换。
4. 合装后按[地表装配](map-assembly.md)在同一个世界重算航拍和草根。这里的路口涉及三张近景分区，其他 45 张复用。不要拿这三张覆盖又有新投稿的主线。
5. 存档规则只在有签名的区域内修正车轮高度，先看原支撑是否还在。新增车与旧人或旧车重叠时，优先在同一片可达的停车地面移开新车。若有上游新规则，按新世界合成 `checkpoints.json`，勿覆盖其他提交的迁移。

```sh
mkdir -p "$OUT/roots" "$OUT/sky"
node --import tsx "$sc/survey.ts" "$OUT/roots/fixed.json"
node --import tsx "$sc/capture.ts" "$OUT/roots/scene" -1070 -393 -900 -202 .5 --authoring
"$PY" -B "$sc/path_roots.py" "$OUT/roots"
cp "$OUT/roots/fixed.json" "$OUT/sky/fixed.json"
node --import tsx "$sc/capture.ts" "$OUT/sky/scene" -1600 -1152 1600 832 8
"$PY" -B "$sc/overflight.py" "$OUT/sky"
"$PY" -B "$sc/flight_detail.py" "$OUT/sky" "$OUT/hi"
"$PY" -B "$sc/flight_tiles.py" "$OUT/sky" "$OUT/hi" "$OUT/near" --reuse-unchanged
```

需要重签草根时在 `path_roots.py` 后加 `--out "$OUT/pathRoots.json"`，比较后更新 `src/view/botany/pathRoots.json`。对照 `overflight.json` 与近景清单后，可在集成副本运行 `"$PY" -B "$sc/install_flight.py" "$OUT/sky" "$OUT/near" .`。本节是集成操作，普通试玩用已提交的内容直接构建。

## 分层验证

```sh
npm run typecheck
npm run build
node --import tsx --test tests/map-huashan-depot.test.ts tests/tree-finishes.test.ts tests/surface-decks.test.ts tests/map-art.test.ts
node --import tsx scripts/inspection/hs48/traverse.ts "$OUT/visits.json"
node --import tsx "$hs/crossings.ts" "$OUT/crossings.json"
node --import tsx "$hs/ride.ts" "$OUT/ride.json"
node --import tsx "$hs/ride.ts" "$OUT/from-grade.json" --from-grade
node --import tsx "$hs/circuit.ts" "$OUT/loop.json" "$OUT/commands.json"
node --import tsx "$sc/network.ts" "$OUT/net" 0.4 --hull --wide --walks 1062376768.0 693383719.0 865860595.0 613986269.0
node --import tsx "$sc/drive.ts" "$OUT/net" "$OUT/drive" "$hs/drives.json"
HTML=dist/五山引擎.html
node "$hs/flicker.mjs" "$HTML" "$OUT/pixels"
node "$hs/canopy.mjs" "$HTML" "$OUT/roof"
for mode in keys touch
do
  node "$hs/play.mjs" "$HTML" "$OUT/play-$mode" "$mode"
  node "$hs/directory.mjs" "$HTML" "$OUT/find-$mode" "$mode"
  node "$hs/batches.mjs" "$HTML" "$OUT/batches-$mode" "$mode"
done
```

- `crossings.ts` 独立设置每条线路的测试起点，后来全程用步行输入。114 条中有一条跨过人行道后伸入绿地，末端接触实树 603。检查其具体位置并保留树碰撞。`ride.ts --from-grade` 从相同的站前落点逐车寻路、上车、驶离、制动和下车。
- `circuit.ts` 只在开头选择一次地点。主角从地面走到三轮车，转弯上坡，进主路调头，回到快递站下车。`commands.json` 是可在同版 `?capture` 页面用 `wushan.review` 和 `wushan.renderSteps` 复放的完整输入。脚本还检查其他停放车辆没有被挪走。
- `flicker.mjs` 在同一分辨率和同一时刻沿视线每次移 1 毫米，记录 9 帧。`ratings[2]` 是亮度差超过 30/255 且方向至少交替 3 次的像素数。静止对照应为零。头盔、车架、细杆、枝叶边缘也能触发此诊断，要用同机位和拾取记录区分来源。
- `canopy.mjs` 单独瞄准篷顶。10 块篷布在静态源中各带一对绕序相反的四边形。车模材质已双面渲染，导出时只保留一层，按原拱度计算连续法线。近、远景各用 20 个三角面。脚本在 6 个机位冻结时间，画面中心取样 21 帧，检查沿视线没有重复交点，统计亮度差超过 6/255 且至少交替 4 次的像素。旧版对照用 `--measure` 保存读数。
- `batches.mjs` 检查停车区。只对带 `depot.parked` 标记、没有 WSP 车身和可切换近模的普通两轮车合批。先按整车判断是否入镜，再用相同的变换和编号表画各零件。靠近、借出、发生位移的车由原来的独立模型处理。三轮车始终独立。脚本对四种车反复拉近、拉远，正面射线应一直读到同一辆车。再用真控件骑走，检查旧位置的射线不再命中该车。若新增车位，应验证车号、原始来源、脚位、轮胎与可达性，不能只打标记。
- `play.mjs` 驱动实际键盘与触控控件，`directory.mjs` 通过手机和独立地图定位同一辆车。触控使用浏览器模拟。检查旧车、三轮车和移动版后，再运行 `npm test`。
