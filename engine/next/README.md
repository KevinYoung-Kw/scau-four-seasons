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
| 障碍物前 | 朝低台持续前进可迈上或跨过。按空格起跳或撑翻。抓住高沿后，按住前进可连续攀上，松开方向则悬挂，再按空格上去或按 N 松手 |
| 车旁 | E 进入驾驶位，F 选乘客位。默认轿车从左右两侧各上对应后座，当前多排车辆可按 Y 选座 |
| 车内 | WASD 驾驶，空格急刹，C 切换视角，B 鸣笛，G 开灯，E 离车 |
| 留门 | 停稳后按 E 下车，同时按住方向键或推摇杆。车门留在原位。靠近后按 X 或点关门，也可从开门一侧再上车。轻按 E 则按常规关门 |
| 其他 | M 地图，P 手机，V 声音，L 释放鼠标，X 中断动作 |

## 在校园里试跳

每次从新标签页打开。触屏沿用左侧摇杆和右侧跳跃，悬挂时用原位置的攀上或松手。

| 地点 | 操作与预期 |
| --- | --- |
| [体育馆西侧低段](http://127.0.0.1:4187/worlds/campus/?movement=1#here_1212_-5028_180_0_600) | 按一次空格。手撑斜扶手，越过后落在楼梯上。 |
| [同段楼梯高处](http://127.0.0.1:4187/worlds/campus/?movement=1#here_1225_-5028_180_0_600) | 按空格悬挂，两手随斜度一高一低。再按一次撑过，落脚避开台阶接缝。 |
| [东区石墙前](http://127.0.0.1:4187/worlds/campus/?movement=1#here_7015_-4891_180_0_600) | 按空格抓住，按 N 松手。落地后按住 W 再跳，连续上到墙顶。 |
| [东区助跑](http://127.0.0.1:4187/worlds/campus/?movement=1#here_7015_-4858_180_0_600) | Shift + W 起跑约两步再按空格。起跳时尚未够到墙，在空中抓沿，继续按住 W 拉起。 |
| [华山围栏](http://127.0.0.1:4187/worlds/campus/?movement=1#here_-13341_3152_275_0_600) | 空格抓横杆，继续前推或再按空格，越过窄顶后下落。 |

[路线判定](src/traversal.ts) 在起跳时和飞行途中分别测前方阻挡、接触角、两侧支撑、越顶净空和落点。能顺利飞过的跳跃保留原抛物线。接近最高点时若只差小腿的净空，会收腿通过。高墙要能抓到且有脚能蹬的面，狭窄墙顶要有可达的另一侧。够不到、顶上有雨棚、是单根立柱或对面没有落脚面，都可能只跳不抓。

[几何读取](tools/clearance.ts) 使用仓库现有 GLB、WSP 和实体接触数据，在构建时提取扶手、护栏柱帽、指示牌、顶棚和场内柜台。沿用原素材授权。模型变动后重新运行 `npm run prepare:movement`。给新人物接动作时可复用[肢体尺寸](src/locomotion.ts)、[接触坐标](src/scramble.ts)和[骨架映射](src/body.ts)，应为新蒙皮重测手掌和鞋底。

## 遇到校园居民

从[体育馆旁](http://127.0.0.1:4187/worlds/campus/?movement=1#here_995_-4686_123_0_600)进入，面向阿禾按 B 或点招手。沿用校园居民的注视、回礼、避让和返程动作。回礼要求双方看得见，居民没在忙。同一次抬手只回应一次，不触发任务或对话。车经过时居民根据实际车身宽度、速度和方向做出避让，离开后接着原来的行程。车辆占用时的后座由玩家乘坐。

## 姿势与支撑

- 蹲走的落脚跟随步幅，手臂给膝盖留出空间。低梁下按起身，走出后才会站直。再按一次可以取消。招手沿用原动作轨迹，降低连续摆腕频率。
- 较宽的高墙顶可以搭膝。先用手掌稳定上身，再移到膝盖，另一脚站稳后才收回支撑腿。对侧有落点的窄栏走撑越分支。接触位置按目标骨架和当前墙沿求解。
- [姿势测试](tests/posture.test.ts)检查原人物蒙皮的手指、膝和鞋底。[校园路径测试](tests/campus-crossings.test.ts)检查东区墙沿的承重手、膝支点和髋踝间距。[物理与素材来源](docs/sources.md)列出 Jolt 的使用范围与对照实现。

## 桥口复测

沿用游戏的地点分享链接。下列三个起点只按住 W 即可试走。松开前进键时，角色在已经选好的落点停步。

- [紫荆桥东端上台](http://127.0.0.1:4187/worlds/campus/?movement=1#here_5620_-4751_270_0_600)
- [从车道侧走向球场](http://127.0.0.1:4187/worlds/campus/?movement=1#here_5570_-4769_0_0_600)
- [从人行道走回车道](http://127.0.0.1:4187/worlds/campus/?movement=1#here_5570_-4742_180_0_600)

探测障碍正面、顶部宽度、身体通过空间及落脚面。约 46 厘米以内可自动抬脚，通过角度、移动意图和落点检查后起步。57 厘米以下使用腿部支撑，更高的障碍逐渐加入手撑。窄栏和高台需要主动跳跃，空中可接近可抓握的高沿。矮台背后是深落差时保留普通跳跃，不自动把人带到桥下。

## 同场对照

用[校道](http://127.0.0.1:4187/worlds/campus/?movement=1#here_7450_-5560_0_0_600)侧看走跑，或到[体育馆小蓝](http://127.0.0.1:4187/worlds/campus/?movement=1#here_1012_-4661_270_0_600)、[东区小黄](http://127.0.0.1:4187/worlds/campus/?movement=1#here_7917_-5663_263_0_600)、[轿车旁](http://127.0.0.1:4187/worlds/campus/?movement=1#here_1466_-4759_12_0_600)。删去查询参数 `?movement=1` 可比较同一地点的普通校园控制器。保持同一人物、同一方向输入并观察停步、松键与反向。

[动作衔接](src/campusMotion.ts) 在同一具骨架上调用原校园步跑和头盔踏板车动作。收步后回到安静的站姿。下蹲、攀越、招手、轿车和其他座位沿用接触动作。切换时保持手脚目标，按上下肢长度重算关节，最后再让工坊按身材拟合衣袖。跑跳落地前若仍向前输入且前方够迈一步，前脚落地后顺势换步。松开方向、落到窄台或从高处掉落时保留双脚缓冲。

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
node next/tools/touch-crossings.mjs
node next/tools/cadence.mjs --check bridge walk run eyes drive cabin
node --import tsx next/tools/obstacle-audit.ts
node --import tsx next/tools/obstacle-audit.ts --jump
node next/tools/idle.mjs --check
node next/tools/bridge.mjs
node next/tools/approach.mjs
node next/tools/parked.mjs all
node next/tools/campus.mjs rear
node next/tools/anatomy.mjs taishan release rail step
node next/tools/record.mjs idle bridge planter drive rear ground rail taishan drop
node next/tools/record.mjs runAgain sideEast runThrough runCourt stairs stairsSide terraces
```

[显示采样](src/presentation.ts) 在 90 Hz 世界时钟和 60 Hz 动作时钟之间保留两个快照，按显示时刻插值。[连续性检查](tools/cadence.mjs) 单独记录上车和起步期间的最长帧，然后检查稳定移动时人物、镜头的位移和帧间隔。用全新浏览器会话分别跑 `drive` 和 `cabin`，留意泳池首次入镜、经过成排小蓝小黄、教四站乘客淡出这三个时刻。若出现长帧，可用报告里的 `approach.where` 或 `slowestDraw` 复现，结合原始记录中的 `programs` 核对是否刚编译了新材质。

地图扫描只统计被实体挡住且有站位的采样点，六种接近方式分别计数。未选中路线的点包括不可攀登的物体。需要核查的是有合理支点却没有选中，或选中后没有安全到达的路线。
