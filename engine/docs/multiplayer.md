# 五山同行

先读[开房速查](room-quickstart.md)。进校后按 F2，或从游戏手机的快捷栏与应用列表打开「同行」。浏览公共大厅需要房间服务，普通单机不会自动联网找人。

## 本地复现

在仓库的 `engine/` 目录使用 Node.js 22 或 24。

```sh
npm ci
npm run rooms:pack
node local/playable/wushan-room.mjs --menu
```

选择 1，在两个浏览器窗口打开打印的网址。第一名玩家创建好友房，第二名打开分享链接并点加入。也可以由房主点「管理」选一个主题公开，再用另一个窗口的「公共大厅」筛选进入。选择 2 可在同一可信局域网内分享页面，选择 3 供已下载完整游戏的人只同步数据。

发给朋友时只需分发 `local/playable/` 内的启动器、游戏、房间服务、说明和许可。没有公共服务器时，静态站和本地 HTML 仍能单机使用。[官网](https://kevinyoung-kw.github.io/scau-wushan/play.html) 已配置 WSS，公网试运行共两间四人房。其他静态站要联机须指定可用的 WSS 地址。不要在公开网页、脚本和截图里保存私人邀请或重连票。[服务器网络设置和消息格式](room-server.md)

## 一间房里可以做什么

| 玩法 | 人员与场地 | 状态和中断 |
| --- | --- | --- |
| 漫游 | 局域网最多 6 名玩家，房内可看同伴形象、距离和招手 | 个人存档、单机任务、货物和道具留在本地 |
| 同乘 | 走到同伴正在驾驶的车旁按 F，触屏点「乘坐」或「坐后座」。按 C 切视角，F 下车 | 房间分配座位，同一个座位同时只给一人。司机暂时断线时车辆停止，乘客仍能下车 |
| [清运队](collection.md) | 空手靠近停稳的分类桶，按 E 进出，触屏点「钻进垃圾桶」或「钻出垃圾桶」。司机按 T 开启接桶，按 Y 松开尾桶 | 每桶一人，可先蹲进桶再让同伴拖走。松绳后乘客留在原桶。房主和参与者都需使用支持清运桶同步的版本 |
| 羽毛球 | 综合体育馆四楼 `sport.bird.4`。单打 1 对 1，双打前两名真人同队，对面可由另外两人或 NPC 上场。也可单人陪练 | 按对角区发接，判断落点、触网和出界，先到 5 分。双打中途退出可由 NPC 补位，单打真人退赛则结束 |
| 足球 | 六一运动场 `liuyi.kickoff`。选同队或对阵，1–6 名真人加 NPC 组成两支五人队 | 传球、直塞、叫球、铲抢、蓄力射门和出界重开。沿用校园球场的 3 分钟、3 球赛制。人走后由同位置 NPC 接手 |
| 西园接力 | 小宁 `town.ning` 和阿禾 `town.he`。一位玩家在西园领饭，另一位靠近接过，送到体育馆门口 | 只有一个持有者。交接窗口 12 秒，限距 3 米，先确认者接到。可以退回，长时间未送达会收回 |
| 中途观战 | 比赛中进房，点「观战」 | 羽毛球固定全场，足球跟球。观众占房间席位，不占球员位置，也不能发球。结束观战不影响比赛 |

游戏里每个房间同时进行一场正式比赛。有人约球，其他人可以应约，也可以留在原处。多于两人时，双打及足球会短暂等候余下报名者。参赛者抵达同一高度的场地后才开局。未报名者不随队传送。场内按 X 或 Esc 可确认离场，继续留在房间。回到校园后，原快捷栏多一个双人图标。打开同行，再确认退出才会释放座位。

网络中断时保留 30 秒的席位。仅当场上真人离线，暂停相应比赛，普通观众掉线不暂停。重连恢复原角色并轮换票据。房主主动退出或保留期满后，服务把管理权交给最早仍在线的人。最后一人离开后回收房间。进程不保存世界数据库或跨场历史。

## 同乘与场上配合

同一辆校园车沿用原有实体 ID、模型和 Rapier 碰撞体。[座位表](../src/online/vehicleSeats.ts)记录车身局部坐标、乘客锚点和车门。添加车型时用车辆底面为原点，检查贴地、坐垫、膝部与车门净空，再运行座位和姿态测试。没有乘客位的车仍能被同行看见。

[房间](../src/online/vehicleBook.ts)分配司机与乘客，不接受客户端指定座位。乘客可以环顾和独立下车，不能控制司机的油门、转向或镜头。驾驶端负责行驶，其他端用同一份插值结果更新车体、人物和视角。司机下车、退房或跨区读档会释放座位。乘客读档也会主动离座。正常下车先检查车门、墙体、落脚面和同行位置。

在浏览器控制台用 `window.wushan.room()` 读取 `sharedVehicles`、`frame.vehicles`、自己的 `passenger` 和 `renderedVehicles`。后两项可核对车、座位与实际渲染位置。借用的车和座位不会写进个人存档。服务版本协商见[房间协议](room-server.md#球场与载具的紧凑同步)。

双打按 J 高发、R 短发。回合中 J 轻点小挑，按住后松开打深挑、高远或极限高远，R 吊球，K 按触球高度切换扣杀、平抽或挡网。空挥只播挥拍，主接提示不限制队友补位。击球时机与选球参考任天堂的轻吊与扣杀说明及 Pure Badminton 的站位设计。[Nintendo Switch Sports](https://play.nintendo.com/news-tips/tips-tricks/tips-tricks-nintendo-switch-sports/) · [Pure Badminton](https://store.steampowered.com/app/2591310/Pure_Badminton/)

## 设计依据

- [Steam 大厅与匹配](https://partner.steamgames.com/doc/features/multiplayer/matchmaking?language=english) 和 [Unity 会话数据](https://docs.unity.com/en-us/mps-sdk/update-session-data) 将发现房间和参加游戏分开。大厅只列玩法与人数等必要字段，按当前实际运动筛选。锁房或满员时按钮禁用，入场前服务再核对一次，避免两人抢到同一个位置。
- [PlayFab 房主交接](https://learn.microsoft.com/en-us/xbox/playfab/multiplayer/lobby/ownership-changes) 给出了管理权转移的常见策略。五山独立运行比赛模拟，所以房主离开时无需把整个物理世界从一台电脑复制到另一台。
- [Nakama 服务端权威模型](https://heroiclabs.com/docs/nakama/concepts/multiplayer/authoritative/) 和 [快照插值](https://gafferongames.com/post/snapshot_interpolation/) 对应服务端 60 Hz 模拟、20 Hz 广播及客户端约 90 ms 的插值。得分、球权、NPC 和任务物权只由服务判定。每次广播只序列化一份帧供同房共用。遇到[发送队列积压](https://developer.mozilla.org/en-US/docs/Web/API/WebSocket/bufferedAmount)，跳过过时快照。
- 羽球的接发和换区参考 [BWF 双打规则第 11 条](https://system.bwfbadminton.com/documents/folder_1_81/Regulations/Laws/Part%20II%20Section%201A%20-%20Laws%20of%20Badminton%20-%20June%202016%20Revised%202.pdf#page=7)。真人能先截击，机器人按球路反应、轮转和补防。足球防守分工参考 [CMUnited](https://www.cs.cmu.edu/~robosoccer/simulator/CMUnited98-sim.html)，进球需[整球越线](https://www.theifab.com/laws/latest/determining-the-outcome-of-a-match/)。两个玩法都采用校园短局，不覆盖正式赛事的全部规则。
- NPC 在收到交接、招手、叫球或掉线事件时调整动作，思路参考 [Epic 事件驱动行为树](https://dev.epicgames.com/documentation/unreal-engine/behavior-tree-in-unreal-engine-overview)。决策与表现分开，服务端无画面也能跑完一局。

## 接入新活动

涉及自定义包时先读[联机兼容检查](room-packs.md)。仅在本机打开的单人活动无需其他玩家安装。

1. 地点、模型、角色继续从现有内容包找。把稳定实体 ID 和到场点登记到 [venues.ts](../src/online/venues.ts)，补一个用实际包核对锚点的测试。局部发生的动作不应搬动无关玩家或重设个人存档。
2. 定义玩家能提出的意图，扩展 [RoomInput 和 RoomFrame](../src/online/types.ts)。在 [RoomGame](../src/online/room.ts) 验证成员、位置、距离、阶段、限频与物权。网络身份取自连接。拒绝客户端自报角色 ID、分数或任意内核命令。
3. 球类实现 `MatchEngine` 的 `play` 和 `step`，需要替补则实现 `substitute`。参考 [双打](../src/online/shuttles.ts) 和 [足球](../src/online/soccer.ts)。退出补位应保留比分、正在飞行的球和发接关系，同时删除旧玩家的残留按键。输赢、重开和重连均用无画面测试验证。
4. 在 [link.ts](../src/online/link.ts) 增加消息校验，接上 [镜头与表现](../src/online/stage.ts)、[触控与按键](../src/online/input.ts)、[同行面板](../src/online/panel.ts) 和[会话生命周期](../src/online/client.ts)。确保临时隐藏的单机模型在离场、加载失败或断线后恢复。协议不兼容时更换双方使用的 world 版本前缀。
5. 浏览器中调用 `window.wushan.room()` 获取只读快照副本。包含活动、席位、球、任务和最近事件，不提供邀请或重连票。公开 JSON 玩法包沿用 [gamekit 白名单](../../tools/gamekit/PACKS.md)。房间逻辑需要审查过的 TypeScript 代码，上传 JSON 不会在房主的电脑上执行脚本。

## 共用界面与交互

- [校园快捷栏](../src/ui/hud.ts) 用 `roomShortcut` 挂载一个原生按钮。人数只在房间与无障碍名称中更新，重连沿用该按钮。手机首页、应用列表和快捷栏共用 [friends 图标](../src/ui/icons.ts)。同伴加入时不要重建正在触摸的整排控件。
- [房间层](../src/online/panel.ts) 管理返回、隐私、公开范围、重试与退出。[入口](../src/online/shell.ts) 引用现有开场素材。[邀请](../src/online/share.ts) 在本地生成二维码，离开分享页即清除。只有同源的可玩网址能生成链接，回环地址不显示扫码，独立服务只分享邀请码。不要把邀请放进日志、公开截图或 Agent 状态。
- [场地邀请](../src/online/dialogue.ts) 和送餐交接复用校园的[共用对白](../src/ui/exchange.ts)。两处都从同一帧读取主办人和报名状态。让手机、剧情、操作反馈优先，玩家可以边走边回复。约球对白显示十秒后收起，保留快捷栏的提示点，直到场地招满或邀约结束。[房内详情](../src/online/layout.ts) 局部更新秒数，保持点击目标和焦点稳定。
- 比赛复用 [scoreLine](../src/ui/sportHud.ts)、[触控外观](../src/app/style.css)、[强制横屏坐标与摇杆](../src/app/display.ts) 和声音总线。运动方向在 [MatchControls](../src/online/input.ts) 中换算为球场坐标，得分以房主服务为准。

## 验证

```sh
npm run typecheck
npm run test:rooms
npm run rooms:pack
node scripts/qa/room-ride.mjs
QA_BOUNDARIES=1 node scripts/qa/room-ride.mjs
QA_SEDAN=1 node scripts/qa/room-ride.mjs
QA_MOVING=1 node scripts/qa/room-ride.mjs
QA_ANGLES=1 node scripts/qa/room-ride.mjs
node scripts/qa/room-racket.mjs
node scripts/qa/room-doubles.mjs
node scripts/qa/room-pitch.mjs
QA_TOUCH=1 node scripts/qa/room-pitch.mjs
node --import tsx scripts/qa/room-wire.mjs
npm run test:rooms:browser
QA_MODE=hall npm run test:rooms:browser
QA_MODE=files npm run test:rooms:browser
QA_MODE=stand npm run test:rooms:browser
QA_MODE=journey npm run test:rooms:browser
QA_MODE=conversation npm run test:rooms:browser
QA_NARROW=1 npm run test:rooms:browser
node scripts/qa/room-share.mjs
node scripts/qa/room-student.mjs
npm run test:rooms:crowd
QA_TOUCH=1 npm run test:rooms:crowd
```

常规用例验证私邀、手机入口、角色避让、双方击球、同一比分、双打、五人制传球、NPC 补位和接力。hall、files 和 stand 分别覆盖大厅管理、离线文件模式、比赛中加入与观战。journey 使用两个浏览器客户端和四个只占座位的协议客户端，检查满房、横竖屏、手柄、断线重连、终场与重赛。conversation 验证手机占用时延后邀请、双指边走边回答、横竖屏按钮边界、稍后回应和超时后从房间赴约。QA_NARROW 将常规触屏窗口改为 770 × 354。room-share 使用拦截的静态页面和虚拟邀请，不访问外部服务，检查二维码布局、手动复制和清理。浏览器用例在本机回环端口启动临时进程，依赖本机 Chrome 和 WebGL，产物默认写到 `local/shared-qa/`。可用 `QA_GAME` 指定解压后的目录，`QA_OUT` 分开保留测试，`QA_PORT` 避免端口冲突。

### 复测多人入场和走动

先用 `npm run rooms:pack` 生成待测包。上面的 crowd 测试在回环地址启动该包，一台浏览器观察五名协议客户端同时进房、跑到镜头外再返回。用 `QA_GAME` 指向另一版包，`QA_OUT` 分开保存结果。每次运行关闭其他高负载页面，保持视口和硬件一致。

查看 `cadence.json` 的 `join`、`near`、`back` 和 `return`。各阶段的 `ms` 依次记录中位数、第 95 和第 99 百分位以及最长帧间隔。`over50` 记录超过 50 毫秒的帧数。触屏选项使用相同浏览器模拟手机视口，真机性能仍需单测。

如果浏览器帧间隔平稳，同伴走路却一顿一顿，用 `ROOM_TRACE=1 node --import tsx --test tests/room-timeline.test.ts` 分开检查到包抖动和其他玩家触发的重复坐标。球和球员共用房间时钟，漫游时只在已收到的位置之间平滑步幅。输入、比分和任务均以房间的消息为准。

## 当前边界

自由漫游的位姿由受信客户端上报。房间同步车辆运动与乘员关系，未统一求解跨端碰撞、无人滑行或车上货物。旧网页或旧服务只有人物位姿。同伴外观使用内置衣服与发型，部分捏脸参数、外部模型和普通路人仍在本机。报名的 NPC 与送餐任务共享决策或交接结果，其他单机剧情各自推进。公开大厅只发现当前进程里的房间。
