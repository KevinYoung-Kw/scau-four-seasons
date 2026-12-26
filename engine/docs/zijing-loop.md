# 紫荆 04 校园环线

从[泰山九栋站](https://kevinyoung-kw.github.io/scau-wushan/play.html#shuttle.taishan9)出发。路边面向驶近的小巴按 **E** 或点「招手拦车」。隔着墙、站在楼上或已经错过车时，可以按 **P**，打开「呼叫小八」，选上车站并按「去候车点」导航。司机在前排左侧，站在路边也能看见小巴发车。乘客侧按 **F** 或点 **乘坐**，按 **C** 切换视角。上车后打开小巴页面，选目的站并点「到站下车」，可以改站或取消。站内按 **E** 下车，行驶时按 **E** 请求停车。司机停稳后，角色沿踏步走到车外。要亲自驾驶，可在车停稳后到驾驶位按 **E** 接管。

五个站依次为 **泰山九栋 → 教四 → 经管学院 → 教六 → 西南门 → 泰山九栋**。西南门有树，司机分前进、倒车、驶出三步掉头。局部往返共用道路。这是按游戏路网布设的环线，站名沿用作者站牌，不用作现实出行指引。

## 玩法与来源

- FeiYi-od 贡献了[车站与初版小巴](https://github.com/KevinYoung-Kw/scau-wushan/pull/29)以及[座位及驾驶台修订](https://github.com/KevinYoung-Kw/scau-wushan/pull/35)。车身、座号、灯具、安全带、手咪与挂点沿用[引擎原有改编和 GPL-3.0-only 记录](../art/vehicles/zijing-shuttle.json)。共 16 个乘客位，最后三席朝后。
- 作者的[独立试驾](https://github.com/FeiYi-od/scau-four-seasons/tree/d0e111d98074cf6e7cd0c2c076763bfbd0afdff8/docs/asset-studies/test-track)展示了司机和乘车体验。两次 PR 的差异未包含这套预览程序。本次在校园引擎内独立实现，沿用主游戏的车辆、角色、动作、碰撞和输入，没有复制外部试驾代码。
- 车辆停在沿线站点并朝向线路时，系统派驻司机。首站默认等 20 秒，乘客提前上车可缩短等待。沿途停 6 秒，下车的乘客从车门走到路肩，再沿人行方向离开。接班的乘客走到踏步后才上车。首位乘客上车前选择空位，乘客上下车期间车辆等待。玩家下车后班次继续，手动接管会暂停运营。
- 手机可选沿线五个上车站。人到站附近，班车会来接人并等 20 秒。调车只选择视野外、有足够直行距离和净空的原线来车路段。车身载物、玩家乘坐、有人上下车或没有合适路段时保留正常行驶。临停招手不会增加永久站点。可查看[调车](../src/systems/shuttleCall.ts)、[候车与步行](../src/systems/shuttleFoot.ts)和[回归测试](../tests/shuttle-call.test.ts)。普通载具仍用原来的召车逻辑。司机、同乘者和安全带共享同一份座位记录。到站时手咪亮接收灯。未接入手动对讲、语音、收款和全员逐座查带。车内演员只随班次活动。

## 引擎接入

[线路表](../src/systems/shuttleLines.ts)按车辆实体 ID 注册。每个站记录车身中心、通往下一站的道路控制点和可选掉头朝向。新增线路需实测转弯半径、车顶净空、上下车踏步和实际接地。控制点只引导车轴方向，高度始终取自物理世界。

[调度器](../src/systems/shuttleService.ts)复用驾驶系统的转向和碰撞预判，输出油门、制动和方向。遇持续阻挡会停车，允许玩家退出，障碍移开后重新检查通行。座位随车身姿态更新，司机和乘客用[既有角色与握点](../src/view/vehicle/shuttleCrew.ts)驱动。浏览器中可检查 `window.wushan.fleet({kind:'bus'}).items.find(v=>v.id==='fleet.zijing')` 的 service 和 passengers。用原有 sit、stand 命令操作。事件包括 shuttle.boarding、driver、boarded、departed、arrived、alighted、requested、pickup 和 blocked，均带 shuttle. 前缀。

车身、座位、乘客和乘车镜头使用同一渲染时间。每帧只在相邻物理步之间插值，座位朝向走最短圆弧。座椅附近检测到持续的几厘米级相对位移时，先复测 `tests/shuttle-service.test.ts` 的中间帧，再判断是否为掉帧。

## 地面和车位

[断面修正](../src/content/roadProfile.ts)同步修正地表高度和对应渲染顶点。单位为米，坐标顺序为 X、Z。原始建筑、树木、护栏和桥面不改。未重新导出 Blender。底图更新时核对采样指纹，条件不符会跳过整组修正，需要重跑通行测试。

| 范围 | 原因 | 网格节点最大改变量 |
| --- | --- | --- |
| 鄱阳路 X −370 至 −300，Z 298 至 306 | 岸线两个单元切入车道，桥头纵坡突变 | 59 厘米 |
| 泰山 X 814 至 822，Z 544 至 556 | 横跨车道的路缘 | 25 厘米 |
| 泰山 X 814 至 822，Z 616 至 628 | 横跨车道的路缘 | 26 厘米 |

按 2 米间距修正中间三列，保留外缘。鄱阳路测试段每米最大高差由约 23 厘米降至 10 厘米。木棉红、青穗、青禾、紫荆方程式和广场北侧的粟米悠七调整初始车位。旧存档通过 bay-history 和 checkpoints 迁移未使用的原位车辆，保留玩家已经移动的车辆。

## 验收

在 engine 目录执行下列命令。长测使用默认校园碰撞与真实驾驶输入，运行期间不改车辆坐标。

```sh
npm run typecheck
node --import tsx --test tests/shuttle-service.test.ts tests/shuttle76.test.ts tests/fleet.test.ts tests/garden-bays.test.ts
node --import tsx scripts/qa/shuttle-loop.ts
node --import tsx scripts/qa/shuttle-unattended.ts
```

本轮从泰山九栋出发，教四 344 米，经管学院 1,253 米，教六 1,519 米，西南门 2,185 米，返回起点 4,930 米。车上模拟时间约 12 分 42 秒。每站从存档单独验证下车和站立，恢复后继续原行程。西南门倒车时额外执行一次存取，末站还要再次发车。测试拒绝跳站、碰撞、擦碰、卡停及角色自动救回。桌面浏览器复测至教四，模拟触屏检查乘坐和途中请求下车。

第二个脚本让玩家留在原站，在小巴离站 530 米后请求接车。全程检查司机、乘客、到站顺序、玩家位置和朝向、留站等待与再次发车。含首次等候的第一圈游戏时间约 12 分 58 秒。
