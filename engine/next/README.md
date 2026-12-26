<!-- SPDX-License-Identifier: MIT -->
# 游历五山 · 主角动作与驾驶

在五山原地图里使用现有人物工坊、车辆、居民、日程和操作界面。主角控制和行驶物理由独立的构建开关启用，建模工作可以并行进行。普通构建继续使用原控制器。

## 在本机运行

使用 Node 24。在仓库根目录执行以下命令。

```sh
cd engine
npm ci
npm run build:movement
npm run preview:movement
```

打开 [本机校园](http://127.0.0.1:4187/worlds/campus/?movement=1)。默认出生在东区实验楼南院的粟米 So7 旁。可以直接打开[绛梅](http://127.0.0.1:4187/worlds/campus/?movement=1&vehicle=f76Plum)。构建读取本仓库的资源和 next/data，不需要人物工坊私有原片、旧开发树、完整 Git 历史或本机 C++ 工具链。关掉服务按 Ctrl+C。

| 位置 | 操作 |
| --- | --- |
| 步行 | WASD 移动，Shift 跑，N 或 Ctrl 蹲走，空格跳，B 招手，拖动环顾，滚轮调整距离 |
| 障碍物前 | 持续朝低矮台沿前进可迈上或跨过。迎向护栏按空格撑翻，面对高沿按空格抓住，再按空格撑上去，N 松手 |
| 车旁 | E 进入驾驶位，F 选乘客位。默认轿车从左右两侧各上对应后座，当前多排车辆可按 Y 选座 |
| 车内 | WASD 驾驶，空格急刹，C 切换视角，B 鸣笛，G 开灯，E 离车 |
| 留门 | 停稳后按 E 下车，同时按住方向键或推摇杆。车门留在原位。靠近后按 X 或点关门，也可从开门一侧再上车。轻按 E 则按常规关门 |
| 其他 | M 地图，P 手机，V 声音，L 释放鼠标，X 中断动作 |

## 桥口复测

沿用游戏的地点分享链接。下列三个起点只按住 W 即可试走。松开前进键时，角色在已经选好的落点停步。

- [紫荆桥东端上台](http://127.0.0.1:4187/worlds/campus/?movement=1#here_5620_-4751_270_0_600)
- [从车道侧走向球场](http://127.0.0.1:4187/worlds/campus/?movement=1#here_5570_-4769_0_0_600)
- [从人行道走回车道](http://127.0.0.1:4187/worlds/campus/?movement=1#here_5570_-4742_180_0_600)

探测障碍正面、顶部宽度、身体通过空间及落脚面。约 46 厘米以内可自动抬脚，通过角度、移动意图和落点检查后起步。57 厘米以下使用腿部支撑，更高的障碍逐渐加入手撑。窄栏和高台需要主动跳跃，空中可接近可抓握的高沿。矮台背后是深落差时保留普通跳跃，不自动把人带到桥下。

## 分工与验证

- [主角接口](src/body.ts) 将米制、朝 +Z 的动画控制骨架映射到仓库中朝 −Z 的 [BodyRig](../src/view/avatar/identity.ts)。现有 [makeHuman](../src/view/avatar/human.ts) 管网格、材质与蒙皮。调整肩宽、臂长、鞋底、服装时先校准映射，复测相同接触点。换新外形不应重写驾驶代码。
- [动作混合](src/performance.ts)、[落脚](src/stride.ts) 和 [攀越](src/traversal.ts) 共用同一角色位置。原校园可试东区南楼入口坡道护栏、泰山入口高沿。[查找原生点位](tools/campus-edges.ts) 只读原地图的碰撞面。
- [车体](src/drive.ts) 每秒 60 次更新，每次分两步算悬挂和轮胎。[车型结构](src/fleet/schema.ts) 声明座位、铰链、轮心、驾驶视点和握点。车门由[独立碰撞查询](src/doors.ts)管理，乘员离开后仍保留。见[默认车](docs/car.md)、[轿车](docs/cars.md)、[两轮车](docs/bikes.md)、[班车](docs/shuttle.md)、[其他车辆](docs/work.md)。
- [路边停车](src/parking.ts) 从原校园车队近邻索引找车。上车时按原实体 ID 接管，驾驶时反写坐标、姿态和里程。可从近旁进入空车，原车位不会补刷车辆。运行中的班车、倒地车辆、存放中的车辆和静态展品不在此列。可选车型共 29 项，含静态展品 HN-001。原地图没有单独车位的车型仍可通过 vehicle 参数联调。
- [五山接入](src/project.ts) 使用 [World](../src/kernel/world.ts) 的时钟、居民、地图与场景，以及原 [输入](../src/app/input.ts) 和 [HUD](../src/ui/hud.ts)。不增加练习人群、专用墙或选车面板。自动化回归另有隔离场景。此入口用于单人角色与驾驶，尚未接入联机动作同步、完整存档回放、小游戏、外部 GLB 换人和所有道具手势。
- 资源与许可见 [数据说明](data/README.md) 和 [复用记录](docs/sources.md)。使用原角色做接触回归即可验证公开版本。

构建后在 engine 目录运行以下检查。

```sh
npm run typecheck
npm run test:movement
npm test
```

浏览器复测需 Chrome。设置 BASE 指向刚启动的服务，额外的录屏需要 ffmpeg 及 ffprobe。触控为浏览器模拟。录制按网页真实时间进行，泰山用项目的分享位置命令设起点。

```sh
export BASE=http://127.0.0.1:4187/worlds/campus/
node next/tools/campus.mjs desktop
node next/tools/campus-touch.mjs
node next/tools/campus-touch.mjs portrait
node next/tools/idle.mjs --check
node next/tools/bridge.mjs
node next/tools/approach.mjs
node next/tools/parked.mjs all
node next/tools/campus.mjs rear
node next/tools/anatomy.mjs taishan release rail step
node next/tools/record.mjs idle bridge planter drive rear ground rail taishan drop
```
