# 校园载具试玩

正式版已把这 11 款车分散停放在校园中，使用游戏内名称。普通构建沿用正式版。本文的 `--rides` 选项供作者试验模型和握点，它只在本地预览里把同一组车辆换成下列配置，集中放到体育馆西北广场，保留实体 ID，并使用独立存档。缺少原生车队的旧版本才会新增 11 个实体。

进入预览的体育馆西北广场后，面向校道就能看到新车。走到驾驶位侧面，按 **E** 上车。**W** 起步、**A / D** 转向、**S** 减速，停稳后再按 **E** 下车。按 **C** 切换驾驶位视角。

也可以按 **P**，在「紫荆出行」点开 **全部车辆**，选择车型后点 **召到身边**。两轮页的快捷按钮只列出部分车辆，完整列表里可以找到这 11 款。

<p>
  <img src="../guide/rides-scooter.jpg" width="49%" alt="在西北广场骑九号 MAX G2，站立骑行">
  <img src="../guide/rides-tractor.jpg" width="49%" alt="从侧面踏上拖拉机">
  <img src="../guide/rides-entry.jpg" width="49%" alt="跨过五山 26 的座舱边缘">
  <img src="../guide/rides-wheel.jpg" width="49%" alt="五山 26 第一人称视角，显示实时档位和车速">
  <img src="../guide/rides-helmet.jpg" width="49%" alt="上车前双手托起头盔的动作">
</p>

## 构建

使用完整检出，或在[玩法入门](../README.md)的稀疏检出上再执行 `git sparse-checkout add src/campus/addons`。在仓库根目录运行下列命令。第一条只检查数据，不启动 Blender。第二条需要安装 Blender，实测版本为 5.3.1。

```sh
python3 -I tools/gamekit/build.py --rides --check
python3 -I tools/gamekit/build.py --rides --serve
```

如果 Blender 不在 PATH，追加 `--blender "/path/to/blender"` 或设置环境变量 `BLENDER`。Windows 可将 `python3` 换为 `py -3`。首次构建使用 [Game Preview](../README.md) 的公开运行版缓存。看到地址后打开 [本机试玩](http://127.0.0.1:4187/play.html)。加上 `--out` 和一个新的目录名可以保留静态站点。只在构建时需要 Blender。

该选项仅影响本次生成的站点，使用独立存档。普通 JSON 玩法、默认构建、已上线版本都保持原样。维护者复建并发布后，官网才会出现新车。

## 车型与动作

| 车型 | 上车和驾驶表现 |
| --- | --- |
| 九号 MAX G2、E2 Plus | 踩上踏板后站立，分别按高低车把定位双手和脚底 |
| 九号 B110S、E125S，小牛 NQi Sport、UQi GT，深远 T90 外卖版 | 按座高和脚踏位置跨坐，保留深远的后置配送箱 |
| 电动敞斗三轮车、电动快递三轮车 | 从侧面登车，敞斗一步，厢式分两步 |
| F1 · 五山 26 | 经过侧箱、座舱边缘和座舱内侧三个落脚点，落入低驾驶位。方向盘转动，原生仪表显示档位、车速和时间 |
| 试验田电动拖拉机 | 外侧踏板向外下方伸出，经踏板、平台外缘和内侧三个落脚点登上驾驶台 |

[车辆清单](vehicles.json)中，`spot` 是地面车位，`speed` 是游戏限速（米/秒）。局部坐标以米计，向右为 +X、向上为 +Y、车头向 −Z。`seat`、`foot`、`grip` 为角色约束点。滑板车的 `seat` 用作站立时的髋部参考。`cabin.entry` 记录左右入口半宽和纵向位置，构建时展开为两侧探测点。`steps` 按登车顺序排列。引擎用这些数据驱动现有骨骼动作，急转时手指可能短暂离开握把。

[转换器](../../tools/gamekit/bake_rides.py)在独立的 Blender 进程里复用[车队生成器](../../src/campus/addons/build_fleet.py)，从各轮轴、前叉和转向机构读取枢轴。按运动部件合批，以顶点色和粗糙度、金属度保留材质。游戏版省略细小零件与可选外部贴图。五山 26 为校园原创涂装，车身约 5.20 × 1.90 × 1.06 米，轴距 3.40 米，碰撞盒以轴心为基准向两端对称包围车身。

[装配器](../../tools/gamekit/rides.py)在临时站点中写入车型、资源摘要和来源索引，保留其他车辆、玩法包和引擎脚本。带原生车队的预览沿用三轮车前叉和单前轮接触、车斗及踏板配置，支持分轴轮径的车辆分别读取前后轮半径。旧版没有原生车队时，三轮车沿用汽车四接地点，前后轮共用较小半径。

五山 26 的 Halo 两侧向前上扬，在中柱汇合。座舱下围保留腿部空间，方向盘握点与转轴等高。详见[车坊复建与指纹核对](../../engine/docs/campus-fleet76.md#离线复核)。

## 五山试车场

[物理引擎入口](../../engine/docs/physics.md)汇总了校内碰撞、车损、维修事件和试车场的开发接口。

这是五山物理引擎的可选实验模块。在同一批校园载具上对比压坎、连续转向、干湿路面制动和碰撞。实验只在 `/track/` 页面内运行，普通校园构建不会生成这个目录，也不会加载试验模型或改动驾驶与存档。

在仓库根目录安装引擎依赖，启动带试车场的本机预览。

```sh
npm --prefix engine ci
python3 -I tools/gamekit/build.py --source --track --serve 8765
```

打开 [五山 26 常速偏撞](http://127.0.0.1:8765/track/?car=formula&crash=110&mode=offset&overlap=50&demo&realtime)。按 **P** 接管，按 **R** 复位，按 **J** 回放。手机浏览器可在已装配的站点打开 `/track/?realtime`，横屏点「试验」展开切换车型与工况，使用左右转向和油门、制动触控键。选择「校园漫游」返回 `/play.html`，或关闭试车场页面。预览服务器只绑定本机回环地址。

在固定运行版预览中也可加 `--track`，或配合 `--rides` 测试自行烘焙的车型。默认无需 Blender、外部模型或额外编译器。离线预览用 `--out` 保存整个站点，通过本地 HTTP 服务打开，保留 `track/` 与 `models/` 的相对位置。去掉 `--track` 后另建一个输出目录即可得到普通校园版。

**接入一款车**　试车场从本次构建的校园中读取所有可骑乘实体，沿用 ID 和质量，缺失质量时使用估算值。同车型共用一份档案。选车时通过校园资源加载器校验并解压近景模型，碰撞外形与显示使用同一份网格。两处背景模型也直接引用校园文件。可用 `?car=hsparcel42` 选择轻卡，`?car=collectionBike` 查看青柠。

新增已有 GLB 的车型时，先按上方规范登记车架和轮组。在 `track/models.json` 里检查 `ids` 对应的试验档案、`models` 的站内路径和 `files` 的摘要。程序生成车型可参考[青柠适配](../../engine/scripts/inspection/physics-track.mjs)和[轮心校验](../../tools/gamekit/vehicle_catalog.py)。青柠在构建时从同一份车架导出一份未挂桶网格。增加新的程序车型由维护者提交适配代码，玩法包与网址参数都不能指定构建脚本。

**粗粮酥7** 使用 `car=su7`，默认复用同仓 [So七的原创车身](../../engine/docs/electric-series.md) 和灯组，调整车漆、轮组与前后悬。试车场另设 2,050 kg 的后驱动力学和碰撞参数，原生 `fleet.so7` 仍可单独选择。可在本地使用自备高模替换试验车外观，仓库不附外部模型。

**常速驾驶** 可以直接打开 `/track/?car=formula&realtime&perf`。默认使用精细模式。加 `lite` 启用轻量模式，简化碎片和松脱零件之间的碰撞。加 `realtime` 启用实时模式，沿用轻量物理，按实际经过的时间推进，忽略 `slow` 参数和 G 键，J 键以常速回看。固定演示会在起步前预计算一段，手动接管后根据当前输入继续。设备负载高时画面可能跳帧。

- **五山 26 · 110 km/h 右前 50% 偏撞** `/track/?car=formula&crash=110&mode=offset&overlap=50&demo&slow` 可以逐步看翼尖、主翼支座和鼻锥的先后失效。
- **粗粮酥7 · 80 km/h 右前 50% 偏撞** `/track/?car=su7&crash=80&mode=offset&overlap=50&demo`。用 B 对照前舱、座舱和尾部的运动。
- **粗粮酥7 · 同车质量试验** `/track/?car=su7&crash=64&mass=2430&mode=left&overlap=40&gate&barrier=deformable&demo&slow`。切到基准 2,050 kg 比较同一车身的压缩量。两次用同一个 64 km/h 接触速度。
- **移动台车侧碰** `/track/?car=su7&crash=50&target=mdb-2017&mode=cross&demo&slow`。主车静止，左侧台车接近。选择另一代台车时会切换到它的标称速度。
- **带载两轮车** `/track/?car=delivery&crash=40&mode=full&gate&rider&demo&slow`。观察前叉、假人和外卖箱。
- **两辆五山 26 · 各 56 km/h 迎面碰撞** `/track/?car=formula&target=formula&crash=56&mode=opposed&overlap=100&demo` 使用相互独立的车辆状态。

| 操作 | 功能 |
| --- | --- |
| 1 / 2 / 3 / 4 | 压坎、转向、制动、碰撞 |
| P、W / S、A / D、空格 | 演示或接管、前进 / 制动至倒车、左右转向、制动 |
| Q、T、R | 干湿、切换本车、复位并清除损伤 |
| V | 起步速度 15、25、40、45、50、56、60、64、80、110 km/h |
| X | 固定壁障可选右前、正面、左前、24° 斜撞、右侧窄面碰撞。双车可选正撞静止车、追尾、横撞、迎面对驶 |
| 碰撞页的质量菜单 | 调节主车和对车的试验质量，保留梁、材料和轮组。台车质量固定 |
| I | 偏撞时切换刚性壁障和分区压溃壁障 |
| Y | 坐式电动两轮车可添加或移除独立的 75 kg 关节假人 |
| O | 适用工况下切换默认重叠率、25%、40%、50%、75%、100%。双车按较窄一车计算 |
| B | 结构透视、胎面和车头 / 座舱 / 车尾位移曲线 |
| L | 在精细、轻量和实时之间切换，重置当前试验 |
| J、G、K | 接触前 0.1 秒起回看、十分之一速度（实时模式禁用）、暂停 / 继续 |
| 逗号 / 句点 | 暂停后向后 / 向前推进一个物理步，每步 1/360 秒。向后与时间轴拖动用于碰撞演示 |
| M、C、拖动、H | 合成音效开关、切换机位、环视、隐藏按钮 |

地址中的 `mass`、`targetMass` 为主车、对车的试验质量（kg）。`crash` 为起步速度，支持 10 到 140 km/h 内的小数。固定正面和左右偏撞可加 `gate`，保持直线牵引直到首次接触。碰前面板显示接触前一个物理步的地面动量大小和水平平移动能。壁障的 `mode` 可填 `offset`、`left`、`full`、`angle` 或 `side`。有 `target` 时用 `head`、`rear`、`cross`、`opposed`。网页的 `overlap=50` 表示 50%。`demo` 自动起步，`beams` 打开结构显示，`slow` 以慢速播放。演示可以回看前八秒内已经发生的过程。向后跳转时按初始条件重新积分。手动接管或更换路面会结束这次回看。

### 可选依赖和测试

默认复用 `engine/` 锁定的 three@0.187.0。兼容旧预览时可将 `WUSHAN_TRACK_THREE` 指向本地 three@0.180.0 的包根目录。可选的 [WebAssembly 空间梁与编译说明](../../tools/gamekit/softbody/README.md) 包含经校验的 Rigs of Rods 普通梁本构、项目的空间结构积分以及网格约束。设置 `WUSHAN_ROR_SOURCE` 和可选的 `WUSHAN_ZIG` 后构建。已安装的网页可用 `?solver=standard` 切回 JavaScript。未配置该模块时沿用 JavaScript。

若要替换粗粮酥7的外观，请用有权使用的 2024 版源文件在本地执行转换，将 `WUSHAN_TRACK_SU7` 指向新生成的文件。输出文件名须未被占用。源文件、模型和纹理的发布授权需另行确认。

```sh
blender --background --factory-startup --disable-autoexec --offline-mode --python-exit-code 1 Xiaomi_SU7_2024.blend -P tools/gamekit/bake_su7.py -- su7.glb
```

从仓库根目录运行回归测试。把后两条命令中的 `path/to/track` 换成构建产物里的试车场目录。

```sh
node --test tools/gamekit/test_track.mjs tools/gamekit/test_softbody.mjs tools/gamekit/test_bonds.mjs tools/gamekit/test_contacts.mjs tools/gamekit/test_trial.mjs
WUSHAN_TEST_TRACK=path/to/track node --test tools/gamekit/test_track_site.mjs
node tools/gamekit/impact_sweep.mjs path/to/track
```

测试时将 `WUSHAN_TEST_TRACK` 指向包含 `models.json` 的已装配目录，可测试装配后的车队。若构建时生成了空间梁模块，还可设置 `WUSHAN_TEST_SOLVER=truss` 测试该后端。[通用碰撞接口、试验方法与资料](../../engine/src/physics/track/VALIDATION.md) 给出了无需美术模型的新增车型示例和各读数的含义。

试车场使用估算参数，未做实车标定。测试读数只适合比较仿真版本和工况，不能用于车辆评价或事故重建。

## 验证

```sh
python3 -I tools/gamekit/test_build.py
node tools/gamekit/walk_rides.cjs 4187
```

浏览器测试需要已启动的 `--rides` 站点，以及 Node.js 能加载的 Playwright 和 Chromium。也可设 `WUSHAN_BROWSER=msedge`。测试把行人定位到每辆车旁，通过键盘触发上下车、起步、转向和减速，检查实际位移、里程和朝向，再打开手机检查全部车型并召来 MAX G2。
