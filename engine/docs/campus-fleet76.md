# 五山车坊

本组载具的[建模投稿](https://github.com/KevinYoung-Kw/scau-four-seasons/pull/31)来自 Qiongkura。固定修订 3a70d7d46b01bb1e0be152913b00b12a4523b9a6，许可见 [MIT 原文](../content/campus/LICENSE-MIT)。原版中可选的外部校徽图片未引入。校园内名称、动力、停放点由本项目设定，不代表实际品牌或实车参数。

| 车名 | 原作者源文件代号 | 游戏位置附近 |
|---|---|---|
| 白瓷 | b110s | 田家炳体育馆南广场 |
| 木棉红 | e125s | 泰山九栋紫荆路 |
| 枫叶快送 | delivery | 芷园食堂 |
| 云钛 | nqi | 教六圆厅 |
| 绛梅 | uqi | 华农酸奶文化馆 |
| 南风 | scooter | 启林南 32 栋东 |
| 微澜 | e2-plus | 南区游泳馆北侧 |
| 五山 26 方程式 | formula | 南区训练馆北侧 |
| 青禾 | tractor | 绿榕园南侧 |
| 青穗 | tricycle | 泰山紫荆路 |
| 木棉驿 | courier | 华山 12、13 栋东门 |

紫荆小巴的站点、乘车操作及本批车辆的让路调整见[紫荆 04 校园环线](zijing-loop.md)。

## 数据与改编

- 原作品用米制建模。导入时把车头从 +X 转到引擎的 −Z。按车架、转向、轮胎、脚撑、灯与透明件重组可动部件，保留顶点颜色、法线和表面参数。去掉原厂型号贴字和预烘焙车速。仪表读当前速度，原有外框与灯仍在。
- 两档网格共用部件树、轴心和挂点。常规网格先可驾驶，近处只换几何，驾驶状态和活动仪表留在原节点上。远离后按缓存上限释放。车轮保留轮廓极值，前后不同半径分别用于接地、转速与转向。
- 滑板车踏板较窄。前后脚错开，停车时一脚落地，起步时再伸膝抬身。高把车按外侧手到握把的距离增加前倾，避免满舵时手掌离把。
- 五山 26 采用仓库内的[车身](../../src/campus/addons/fleet/formula.py)、[轮组](../../src/campus/addons/fleet/formula_wheels.py)和[座舱](../../src/campus/addons/fleet/formula_cockpit.py)，继承上表的建模来源。用 tools/gamekit/bake_rides.py 导出的 formula.glb 已经使用引擎坐标。转换器识别 SCAU fleet / gamekit 标识，直接保留七组网格及其枢轴，避免重复调整方向盘。前后轮中心距分别为 1.61 米和 1.51 米。座位距地面 18 厘米，经侧梁跨入座舱。源文件指纹和两档实装指纹见 [f76Arrow.json](../content/vehicles/f76Arrow.json)。拖拉机保留前后不同直径的车轮，按各自胎面测量悬挂位移。
- 青穗和木棉驿按一只前轮、两只后轮取地面接触。前叉斜轴穿过轮毂，车把、车轮和仪表绕同一根轴转动。后轮各按实际弧长转动。沿用四槽存档格式，前两槽写同一前轮的值，采样与碰撞只算一次。
- 车库单列「特种车」，两轮车每组四款并保留上一组和下一组。查询协议继续使用既有分类。整合存档时可用 fleet76 标签识别新增的 11 辆车，已存在的车型仍按各自存档保留。
- 车位、动力、握把与上车点在 content/packs/campus.fleet76.json。各车 content/vehicles/f76*.json 内有轴心、轮胎包围盒、来源版本及原始 GLB、双档压缩件的 SHA-256。五山 26 使用车坊试玩版导出，其余车型的原始 GLB 指纹对应原版 Blender 5.2.2 隔离导出。

轮距按同一车轴两轮的中心间距测量。车舱的 `track` 指前轴，`rearTrack` 可单独指定后轴，省略时两轴共用前轮距。换轮组后复核轮胎宽度、转向包络、悬挂和减速带接触。

## 离线复核

复核五山 26 时，从当前仓库根目录运行以下命令，输出目录须为新建的空目录。Blender 5.3.1 生成的 `formula.glb` 有 318750 个三角面，可与上方 `f76Arrow.json` 的 `source.sha256` 核对。

```sh
mkdir fleet-check
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python tools/gamekit/bake_rides.py -- fleet-check
sha256sum fleet-check/formula.glb
```

其余车型复核正式版时，从上述固定版本检查 src/campus/addons/build_fleet.py 和同目录 fleet 源码，在隔离的 Blender 中导出独立无外链 GLB，文件名采用表中源文件代号。转换器仅读本地静态 GLB，不执行 Blender 脚本，不覆盖已有输出。把核对过的文件放入 `engine/local/reviewed-glb`，切换到 `engine/` 运行下例。

```sh
node scripts/art/fleet76.mjs local/reviewed-glb local/converted formula b110s
node --import tsx --test tests/fleet76.test.ts tests/trike.test.ts tests/vehicle-proximity.test.ts
QA_OUT=local/fleet76-rim node --import tsx scripts/qa/steering-rig.ts f76Arrow f76Furrow
```

若改了几何，先核对输出报告与轮轴、脚踏、握点，再将报告放入各车元数据的 source 字段，压缩件置于 public/models。专项测试比较两档实际几何、接地和文件指纹，并在校园出生点逐车召唤、上车、转向和读档。
