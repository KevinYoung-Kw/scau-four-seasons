# 车筐、开放货斗与车顶

## 提着餐袋上车

朝向小蓝、单车或青穗的驾驶位按 E。人物会提起手上的餐袋，越过栏板，等货物落稳再上车。站在青穗车斗旁按 E 只装货。装载过程中按 X 可以取消，松手前餐袋还在手里。想直接放下用 G。靠近货物后，低头对准它按 G 取回。

到青穗车尾按 F 放平或收起尾板。人或物品挡住时，尾板会停下来，移开后继续。尾板打开时开车，货物可能从车尾滑出去。触屏在相同位置有对应按钮。

轿车与 SUV 可以从前方先跳上引擎盖，再跳上车顶。车顶也能放东西。车顶靠接触和摩擦承载，急转、急停有可能滑落。站在移动的车上起跳会继承脚下的速度。

### 内容与接口

- 沿用 `ride.basket`。有驾驶舱的车使用随车架运动的开放货斗。底板、前挡、侧板、尾板各有实体碰撞。带前叉的车筐仍随前叉转动。
- 货斗加 `tailgate: true` 后，模型提供 `ws_part: tailgate` 节点，原点放在底边的横轴上，局部 +Z 指向车尾。青穗的两档原始模型共用一块车架网格，加载时按尾板边界拆出三角形，保留原颜色、法线与源文件。
- 乘用车 `ride.cabin.deck` 是沿车长的截面。每点第一项从车头 −1 到车尾 1，第二项是相对车轮落地基面的米数。六款车的参数取自车身射线截面，车镜、天线和轮拱不作落脚面。
- 持物时 `{"type":"load","id":"fleet.orchard"}` 只装货，`{"type":"ride","id":"fleet.orchard"}` 装好再上车。车尾使用 `{"type":"panel","id":"fleet.orchard","open":true}`，关闭时将 `open` 设为 `false`。
- 订阅 `cargo.loading`、`cargo.interrupted`、`basket.entered`、`basket.left` 以及 `gate.*` 事件。用 `cargo` 和 `state.vehicles[id].tail` 分别读取装载与尾板状态。新车的物品位置与速度直接来自物理世界。
- 在引擎目录运行 `node --import tsx --test tests/freight.test.ts tests/basket.test.ts` 验证操作、受阻、装卸、存档和移动支撑。

## 在场内试一趟

从地图进北门大厅，在手机的活动里开始打球。抱球时打开出行，可以把小蓝或小黄叫到身边。走到车头侧面，距筐口半步左右，低头面向筐口。看见角色把球举到筐口上方，按 E 松手，等球落稳，按 E 骑走。停车离车后从筐旁看向球，按 G 取回。触屏用放入、骑上、下车、取球。车筐有物品时，出行应用会写出名称。

骑行和停车保持同一个模拟。车筐仅提供接触面。球没有绑定在车上，急转、翻越和撞击有机会使球滚落。重新召唤有球的车辆会先检查车位和球的落点，合格才一同搬到新位置。

## 让第三方作者发现真实的配对

命令行 `context` 接受 `fitsBasket`。传入可手持的球返回筐口尺寸合适的车辆，传入有车筐的车返回能容纳的球。可以叠加 `pack`、`around` 与 `limit`，用 `next` 翻页。每条记录都带稳定 ID、来源文件、所在包、单位为米的球直径与筐口尺寸。

```sh
echo '{"schema":1,"fitsBasket":"sport.entryball","around":{"center":"player","radius":250},"limit":6}' | npm run -s agent -- campus context
echo '{"schema":1,"fitsBasket":"fleet.blue","pack":"campus.sport"}' | npm run -s agent -- campus context
```

模板的端口可用 `ride.basket` 和 `cargo.ball`。换一张图时，只改绑定与依赖。筐口尺寸通过后，仍应确认取物路径、接近方向与物体当前所在。浏览器中的只读查询可看本次游戏动态状态。

```js
wushan.cargo('fleet.blue')                    // 本筐的 contents、rim 和倒地状态
wushan.cargo('sport.entryball','fleet.blue')  // fits 表示能否容纳，loaded 表示目前在该筐内
wushan.cargo('kit.sun.soft.1')                // 尚未发出时 state 为 stored，carrier 为装它的实体
```

状态 `loose` 表示自由刚体，`held` 在玩家任一手中，`stored` 仍在设备内，`loaded` 在车筐中。物件即便未处于可拿状态，也可能符合筐口尺寸。读取不会加载远处的碰撞或改变运动。

## 组合活动与验收

活动步骤里的 `holding` 和 `inBasket` 只在收到对应事件时检查该步结束时的关系。空车也能骑，球也可能弹出。要分清拿回与弹出，只在 `basket.left` 时手里正拿着同一颗球才通过。

```json
[
  {"label":"带球上车","on":{"type":"vehicle.mounted","target":"fleet.blue"},"inBasket":{"vehicle":"fleet.blue","item":"sport.entryball"}},
  {"label":"从筐里拿回球","on":{"type":"basket.left","subject":"fleet.blue","target":"sport.entryball"},"holding":"sport.entryball"}
]
```

[顺路带球](https://github.com/KevinYoung-Kw/scau-wushan/blob/main/game/examples/carry-home.json)是可选的完整示例。用 `ERRAND=1 WUSHAN_URL=http://127.0.0.1:4187/play.html node scripts/qa/campus-errand.mjs` 复核，网页需先安装该示例。普通校园版去掉 `ERRAND` 仍能从广场一路完成同样的操作。
验收时用 `{"kind":"inBasket","vehicle":"fleet.blue","item":"sport.entryball","equals":true}` 查询最终物理关系。它不依赖本次是否恰巧看见一次进筐事件。读档后仍有效，不能用不存在的物体加 `false` 制造假通过。

## 复用到自己的模型

在已有的两轮车 `ride` 中增加以下对象。校园蓝车和黄车在 `content/vehicles/parking.json` 各声明一次，由装配器传给对应车型的所有实例。

```json
{
  "basket": {
    "floor": [0, 0.486, -0.555],
    "base": [0.238, 0.218],
    "rim": [0.302, 0.299],
    "height": 0.137
  }
}
```

单位为米。把转向角归零，用与车把相同的原点和轴向，Y 朝上，前进方向为负 Z。`floor` 是内底中心到原点的向量，`base` 与 `rim` 依次给出底部和开口的净宽、净深。前叉轴和枢轴取自车型。编译器会拒绝倒锥、大于车身包围盒或缺少转向枢轴的配置。

动力学在可移动物件靠近时创建敞口斜壁和底板，替换这类物件看见的整块车身碰撞盒。远离后回收。玩家、建筑与轮胎沿用原来的碰撞。当前手部对准、载物读数、取物及召车随行支持尺寸合适的球状刚体，长凳和箱子不会自动收纳。若应用需要可装卸箱子的后架，应另建有对应形状的实体。

## 观察和扩展

- 浏览器的 `wushan.actor()` 提供 `storage` 和 `retrieve`。前者给出能触及的筐或架，`inside` 表示放手时是否已对准。后者给出可取物件 ID。实际内容通过 `wushan.fleet().items` 中的 `basket` ID 数组或对应的实体查询读取。
- 继续使用世界的 `grab`、`drop`、`use` 与 `ride` 指令。读数从运动和相交位置推导，手持和失去接触会结束占用。存档和回放复用刚体与车辆状态。不要另存一份背包清单。
- `basket.entered` 与 `basket.left` 都来自物理步。主体是车辆 ID，目标是物件 ID，数据包含三维位置 `at` 及车速 `speed`。球从筐中弹起又落回时会产生第二次进入。一次性任务应把自己的完成条件放进任务规则。

```json
{
  "id": "delivery",
  "on": {"type": "basket.entered", "subject": "street.scooter", "target": "parcel"},
  "do": [{"op": "increment", "key": "loads", "amount": 1}]
}
```

可执行的第三方世界在 `tests/basket.test.ts`。它使用上面的新 ID，检验不同方向、转弯、冲击、遮挡、回放、载物召车和收回碰撞面。浏览器实走在 `scripts/qa/basket-court.mjs`。设置 `WUSHAN_URL` 指向本地游戏，`QA_OUT` 指定输出目录，`MOBILE=1` 使用触摸方式，`FILM=1` 输出视频和音频。录制按 90 Hz 步进，每 3 步采集一帧，不能据此判断实时帧率。
