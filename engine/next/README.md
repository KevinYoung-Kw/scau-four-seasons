<!-- SPDX-License-Identifier: MIT -->
# 游历五山 · 主角动作与驾驶

这条分支用原校园、现有人物工坊和车型，在浏览器里并行调试新的主角控制和驾驶。美术同学可以继续做模型。普通校园保留原有居民与日程，不放练习人群、训练墙、试车棚或测试足球。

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
| 步行 | WASD 移动，Shift 跑，C 蹲走，空格跳，H 招手，拖动环顾，滚轮调整距离 |
| 障碍物前 | 迎向低沿按空格翻越，站定按空格登台。面对高沿按空格抓住，再按空格撑上去，C 松手 |
| 车旁 | E 进入驾驶位，F 选乘客位。默认轿车从左右两侧各上对应后座，多排车辆可按 Z 选座 |
| 车内 | WASD 驾驶，空格急刹，V 切换视角，H 鸣笛，L 开灯，E 离车 |
| 留门 | 停稳后按 E 下车，同时按住方向键或推摇杆。车门留在原位。靠近后按 X 或点关门，也可从开门一侧再上车。轻按 E 则按常规关门 |
| 其他 | J 选车并回南院，T 换装，M 地图，P 手机，U 静音，Esc 中断，R 重置 |

## 分工与验证

- [主角接口](src/body.ts) 将米制、朝 +Z 的动画控制骨架映射到仓库中朝 −Z 的 [BodyRig](../src/view/avatar/identity.ts)。现有 [makeHuman](../src/view/avatar/human.ts) 管网格、材质与蒙皮。调整肩宽、臂长、鞋底、服装时先校准映射，复测相同接触点。换新外形不应重写驾驶代码。
- [动作混合](src/performance.ts)、[落脚](src/stride.ts) 和 [攀越](src/traversal.ts) 共用同一角色位置。原校园可试东区南楼入口坡道护栏、泰山入口高沿。[查找原生点位](tools/campus-edges.ts) 只读原地图的碰撞面。
- [车体](src/drive.ts) 每秒 60 次更新，每次分两步算悬挂和轮胎。[车型结构](src/fleet/schema.ts) 声明座位、铰链、轮心、驾驶视点和握点。车门由[独立碰撞查询](src/doors.ts)管理，乘员离开后仍保留。见[默认车](docs/car.md)、[轿车](docs/cars.md)、[两轮车](docs/bikes.md)、[班车](docs/shuttle.md)、[其他车辆](docs/work.md)。
- 普通校园使用 [World](../src/kernel/world.ts) 的时钟、居民、地图与场景。新动作接管玩家移动，试用车辆从 J 选取，29 项中有 28 项可操作，HN-001 为展品。本版尚未接管地图上全部原有停车位、小游戏和联机同步。普通构建与在线服务不切换控制器。测试里的临时人群和障碍物只用于隔离的回归场景。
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
node next/tools/campus.mjs touch
node next/tools/campus.mjs portrait
node next/tools/campus.mjs rear
node next/tools/anatomy.mjs taishan release rail step
node next/tools/record.mjs drive rear ground rail taishan
```
