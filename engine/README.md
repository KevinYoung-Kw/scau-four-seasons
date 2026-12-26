# 五山引擎 · Wushan Engine

《游历五山》用这套 TypeScript 引擎运行校园。Three.js 负责画面，Rapier 负责物理。人物、车辆、建筑和玩法共享同一个世界。

[共建首页](../README.md) · [游玩指南](../docs/play/) · [源代码](src/) · [扩展玩法](../game/) · [测试](tests/) · [许可与资产](LICENSING.md)

## 本地运行

安装 Node.js 22 或 24 后，在 `engine/` 目录执行以下命令。下文的 `npm` 命令均从这里运行。

```sh
npm ci
npm run dev
```

打开 [校园](http://127.0.0.1:4187/) 或 [工坊世界](http://127.0.0.1:4187/?map=workshop) 测试同一个引擎。修改源码后等终端重编完再刷新。生成发布文件用 `npm run build`，默认同时输出 Web 目录和 `dist/五山引擎.html`。只做上层活动可从[玩法包](../game/)开始。

开发服务器、`npm run build` 和命令行 Agent 默认读取同仓 [game/packs/](../game/packs/)。[加载器](src/content/community.ts) 会保留文件路径和可追溯的 JSON 指针。示例只在明确选择时加入。要从本分支构建带封面、选点和游戏的完整站点，回仓库根目录运行 `python3 -I tools/gamekit/build.py --source --serve`。详见[整站构建](../tools/landing/README.md)。

车辆碰撞、车损、维修和独立试车场归入[物理引擎](docs/physics.md)。在这里执行 `npm run test:physics` 可复测碰撞和不同车型的损伤。普通校园无需启动试车场。

包清单中的 `private: true` 防止误发 npm。这个目录的 TypeScript 源码、工具和测试可以直接从公开仓库克隆。各类文件的使用条件见[代码与素材许可](LICENSING.md)。

## 从哪里改

先在[共用能力清单](../docs/REUSE.md)找相近玩法。要追踪一次交互，可以从[命令和事件](src/kernel/catalog.ts)查到[世界状态](src/kernel/world.ts)，再看[玩法逻辑](src/systems/)、[画面](src/view/)和[界面](src/ui/)。

| 想改的内容 | 示例和接口 |
| --- | --- |
| 地图与光影 | [校园美术库](docs/campus-art.md) · [地表装配](docs/map-assembly.md) · [灯具](docs/practical-lighting.md) · [同机位验收](docs/visual-fieldwork.md) |
| 物理与交通 | [碰撞与试车场](docs/physics.md) · [货斗与车顶](docs/baskets.md) · [紫荆小巴](docs/zijing-loop.md) |
| 角色与活动 | [人物工坊](../game/README.md#调整校园人物) · [五人制足球](docs/football.md) · [羽毛球](docs/badminton-singles.md) · [星湖回响](docs/ripple.md) |
| 成就与留影 | [添加成就](../game/FOOTPRINTS.md) · [内置条件](content/packs/campus.footprints.json) · [进度](src/systems/milestones.ts) · [留影](src/view/keepsakes.ts) · [浏览器验收](scripts/qa/footprints.mjs) |
| 局域网联机 | [开房速查](docs/room-quickstart.md) · [多人玩法](docs/multiplayer.md) · [服务协议](docs/room-server.md) |
| Agent 编辑 | [创作接口](src/authoring/) · [查来源、试改和撤销](../game/README.md#让-agent-查来源试改撤销) |

## 西北广场载具

[华农 HN-001 无人车](docs/hn001.md)停在西北广场边，可通过 `#hn001.start` 近看。

[西北广场清运队](docs/collection.md)支持骑车收桶、行驶中按 **Y** 松开队尾和急转翻桶。可从[本地清运点](http://127.0.0.1:4187/#clean.start)开始。

## 手柄操作

进入游戏后按一下按键并松开，让浏览器识别手柄。支持浏览器映射为 `standard` 的手柄。下表按 Xbox 键位标注，PlayStation 的 ×、○、□、△ 分别对应 A、B、X、Y。首次进入照相馆可按菜单键或 B 直接进校。手柄无需锁定鼠标。

| 场景 | 操作 |
| --- | --- |
| 漫游 | 左摇杆移动，轻推慢走，按住 A 跑。X 跳跃，按左摇杆蹲下或起身。水里按住 X 上浮、按住左摇杆下潜 |
| 镜头 | 右摇杆环顾，按住右摇杆回看，视图键切换第一、第三人称 |
| 交互 | Y 互动、上下车或坐下起身，B 取消。方向键 → 用于乘客座位等其他操作，↓ 搬起或放下。对话中用方向键或左摇杆选回答，A 确认，B 婉拒 |
| 驾驶 | 左摇杆转向，RT 加速，LT 减速，停稳后继续按住倒车。RB 刹停，按左摇杆鸣笛。→ 自动驾驶，← 电影跟拍 |
| 手机 | ↑ 打开，方向键或左摇杆选按钮，A 确认，B 返回。右摇杆上下滚动。可在「紫荆出行」里召车 |
| 手机相机 | 右摇杆取景，A 或 RT 拍照，X 切换前后镜头，LB / RB 变焦，Y 打开相册，B 退出 |
| 地图 | 菜单键开关，右摇杆平移，LB / RB 缩放，A 选中地图中心，X 开关地点列表，B 返回 |
| 物品 | 持物时按住 RT 蓄力，松开投出，LB / RB 旋转。使用设备时 LT 瞄准、RT 使用。空手佩戴飞索时 LT 和 RT 分控左右手。 |
| 足球 | 球旁按 ← 单练，或找队长按 Y 约球。A 短传或向队友要球，X 高传，Y 直塞。按住 B 蓄力，左摇杆选角，松开射门。对手控球时按 B 近身抢断。LT 慢带或跟防，LB 看球，↓ 离场 |
| 足球练习 | ← 回球或重摆，→ 进入点球练习，再按 → 在点球和任意球之间切换。单练时靠近队长按 RB 约球 |
| 篮球 | 按住 X 蓄力，绿区松手投篮。按住 LT 抱稳，松开恢复运球。右摇杆左右拨到底换手，轻推调镜头。↓ 放下，挑战中 A 回球、B 结束 |
| 羽毛球 | 球友身边按 Y 约球，手里已有球拍时按 → 约球。左摇杆跑位和选方向，A 长发球，Y 高远，B 短发球或吊球，X 扣杀，RB 跳跃，↓ 结束单打或放下球拍 |

以上三项运动都用 RT 冲刺。仅经过场地时仍按漫游键位操作。进入足球练习或比赛、持篮球或参加投篮挑战、拿起球拍或参加单打时自动切换。

打开界面、切回窗口或重连时，先松开按键、让摇杆和扳机回中，再继续操作。文字搜索、角色精细编辑和文件选择用键鼠或触屏。焦点在搜索框时，按 B 先退回列表。手柄断连会取消手柄发起的蓄力，驾驶时车辆会刹停。键鼠或触屏发起的蓄力仍由原设备松开。

从仓库根目录运行 `python3 -I tools/gamekit/build.py --source --serve 4287` 后，在另一个终端的 `engine/` 下复测。浏览器脚本只替换手柄采样，通过主游戏的实际画面循环、菜单和角色命令操作。实体手柄的键位映射、摇杆手感和蓝牙重连仍需真机检查。

```sh
node --import tsx --test tests/gamepad.test.ts
WUSHAN_URL=http://127.0.0.1:4287/play.html node scripts/qa/gamepad.mjs
# 完整跑一场五人制友谊赛，等待自然终场
WUSHAN_URL=http://127.0.0.1:4287/play.html node scripts/qa/gamepad.mjs match
```

## 给引擎加一种能力

[先查已有实现](../docs/REUSE.md)，优先使用同一组件、命令和事件。用新旧两个调用方检查改动。缺少可复用接口时，请[提特性 Issue](https://github.com/KevinYoung-Kw/scau-four-seasons/issues/new?template=engine.yml)。

| 改动 | 源码 | 验证 |
| --- | --- | --- |
| 物品、组件、规则定义 | [schema](src/content/schema.ts) · [编译器](src/content/compiler.ts) | 加载一个最小的包，检查错误位置和来源索引 |
| 输入、动作和世界状态 | [命令](src/kernel/protocol.ts) · [模拟](src/kernel/world.ts) · [物理](src/kernel/physics.ts) | 用同一输入跑[无画面回放](src/kernel/replay.ts) |
| 区域、接触与计分 | [事件](src/kernel/catalog.ts) · [规则](src/kernel/rules.ts) · [活动](src/systems/) | 覆盖重复事件、暂停恢复、命中和未命中 |
| 新角色、载具、场景 | [适配器](src/adapters/) · [画面](src/view/) · [界面](src/ui/) | 键鼠和触屏各走一遍，检查帧率与存档 |
| 给 JSON 开放能力 | [玩法包校验器](../tools/gamekit/packs.py) · [文档](../tools/gamekit/PACKS.md) | 补充有效包、错误主体、缺少依赖的用例 |

新增物理交互时，先用几何和接触结果产生事件，再让玩法订阅。每个包分配独立 ID，保持普通漫游不接任务时也能工作。修改后运行 `npm run typecheck`，按改动选择测试，完整回归用 `npm test`。

## 引擎和第一张地图

五山引擎面向建模者、玩法作者与 AI Agent 共同创作三维物理世界。以 3A 游戏的综合品质为目标。先读[长期目标与验收](docs/MISSION.md) 和[系统边界](docs/ENGINE.md)。华南农业大学五山校区是第一张大型地图。当前版本可从西北广场走进南区综合体育馆，召车、骑行、搬运和打球。独立的工坊用于验证另一位作者的内容能否复用同一内核。

[接手与复测](docs/CONTINUE.md) · [设计背景](docs/CLOUD_HANDOFF.md)。全校模型按空间分块，十区共享同一世界。楼栋调查共 372 条，来源绑定与室内可进入范围分别统计。跨区实走、门厅座椅、车辆和手机操作有独立回归。

[在线游玩](https://kevinyoung-kw.github.io/scau-four-seasons/play.html) · [选起点](https://kevinyoung-kw.github.io/scau-four-seasons/explore.html) · [公开玩法包](https://github.com/KevinYoung-Kw/scau-four-seasons/tree/main/game)

第一次接手引擎，先用[两柱小世界](docs/examples/dual-reels/README.md)验一遍人物、碰撞、双手输入、事件和成绩，再到校园换成真实楼檐。普通玩家在手机「活动」选双腕试飞即可。见[双腕飞索](docs/tether.md)。

## 人物和衣橱

执行 `npm run art:room -- local/fitting-01.html`，用浏览器打开生成的文件。在同一骨架上暂停、转到侧面、切换服装。主游戏按 P 进入「设置 → 人物模型」。[制作、试穿与导回](docs/art-workshop.md) · [人物协作技能](.agents/skills/wushan-character/SKILL.md) · [美术与声音盘点](docs/art-inventory.md)。

## 完整构建与回归

使用 Node 22 或 24、npm 和现代 WebGL 2 浏览器。运行时只需要静态文件。新目录从头验证可执行以下命令。

```sh
npm ci
npm run typecheck
npm test
npm run build
python3 scripts/campus_index.py --check
npm start
```

浏览器打开 http://127.0.0.1:4187/ 。添加 #north 或 #court 可指定出生地点，?map=workshop 打开独立的工坊世界。直接打开 dist/五山引擎.html 也可离线玩，网络版将 dist/ 中的 index.html 和对应脚本、地图与资源放在同一目录。注意 .glb.gz 和 .bin.gz 交给前端解压，静态服务器不要再给它们附 Content-Encoding。npm run dev 监听修改，手动刷新浏览器。已有 Chromium 时设置 CHROME_PATH 运行 npm run smoke，否则先运行 npx playwright-core install chromium。

点击游戏画面后，直接移动鼠标环顾。按 L 释放鼠标，再点画面或再按 L 恢复。WASD 移动或驾驶，方向键也能环顾。步行时 T 切换慢走与小跑，驾驶时 T 开关自动接桶，Y 松开最后一只桶，按住 S 倒车可推桶，Shift 冲刺，空格跳跃或刹车，E 交互，Q 和 R 转动物件，C 切换视角，P 打开手机，M 看地图，F3 检查碰撞。入馆后手机选择打篮球，按住鼠标左键到绿区松开，B 回球。工坊可试着转动长凳穿过窄门。手机触屏用左侧摇杆、右侧滑动和情境按钮。

[车辆与创作接口](docs/mobility.md) · [动捕与动作校验](docs/motion-capture.md) · [腕索](docs/tether.md) · [华农牌坊与通行](docs/gate-fit.md) · [地面标线核验](docs/mark-inventory.md)

网络版会先[准备落地点的地面和近景](src/view/landingPages.ts)。跳过镜头或开启「减少动态效果」也会等待这一步。关键地块下载失败或 12 秒内仍未就绪时，玩家留在原地，可以重新选点。构建后可用[浏览器回归脚本](scripts/inspection/sitefit/flight-web.mjs)分别模拟慢网和缺页。

```sh
LANDING_DELAY=6200 node scripts/inspection/sitefit/flight-web.mjs dist local/slow-landing
LANDING_FAIL=1 node scripts/inspection/sitefit/flight-web.mjs dist local/missing-landing
```

## 内容和工具

- [校区清单](content/campus/README.md) 与 [上游项目](https://github.com/KevinYoung-Kw/scau-four-seasons)。旧客户端见[归档](../docs/archive/letters.md)。用 python3 scripts/campus_index.py --query NQ-017 核查场馆。
- [工坊与 Blender 面板](docs/workshop.md)、[场馆外部](docs/grounds.md)、[主角动作](docs/avatar.md)。运行模型随 [public/models](public/models/) 一起提供。在浏览器和无画面测试中无需安装 Blender。
- src/content 和 src/adapters 负责编译模型、玩法、来源。src/kernel、src/systems 管理固定步模拟、事件、规则与命令。src/view 和 src/ui 是表现层。content/packs 中的 JSON 是独立玩法或地图。content/examples 下的道路样例目前未挂载到应用。
- 浏览器控制台 window.wushan 支持 data()、nearby(6)、inspect('sport.ball')、route('arena.point.court')、events(0)、command({type:'jump'})、metrics()。事件在固定步结束时发出。命令进入队列，检查 command.accepted 或 command.rejected。桌面无画面调用示例见下。
- 在自己的开发分支上修改，保留其他作者的工作和来源。不要把存档、缓存、个人配置、认证资料、未获授权的素材提交到仓库。按 [验证说明](docs/CLOUD_HANDOFF.md) 报告实走、设备和未测项。

```sh
npm run -s agent -- campus inspect fleet.blue
npm run -s agent -- campus route arena.point.court
echo '{"steps":[{"cmd":{"type":"travel","id":"arena.point.lobby"}},{"cmd":{"type":"action","id":"sport.practice"},"ticks":60},{"cmd":{"type":"throw","charge":0.57},"ticks":170}]}' | npm run -s agent -- campus run
```

## 一起开发

想给广场加一张能坐的长椅，先看[共建玩法指南](../game/)。想加动作或事件，用[已有测试](tests/contributions.test.ts)做一个小世界验证后再接入校园。两条路径都在本仓库提 PR。在自己的 Fork 用 Game Preview 可从当前分支构建，选择性部署到自己的 Pages。

开发可换手的物品和可移植玩法，先看[持物 Skill](.agents/skills/wushan-item/SKILL.md) 和[手、物件与事件](docs/hand-equipment.md)。在广场按 P 打开「装备」，可选双手长款、两件短款双持、相机或羽毛球拍。按 M 另开地图，按 Z 切换小地图。

## 来源

校园模型、车辆和场馆源自 KevinYoung-Kw/scau-four-seasons 及其贡献者，沿用原仓各自的许可和署名，包括 [GPL 原文](content/campus/LICENSE)。原地理数据见 [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)。旧版基础人物的来源和 CC0 记录见 [基础角色](docs/avatar.md)，新角色和动作的单独说明见 [美术来源](art/NOTICE.md)。第三方依赖保留各自许可证，版本固定在 package-lock.json。
