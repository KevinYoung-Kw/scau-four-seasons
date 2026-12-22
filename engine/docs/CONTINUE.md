# 继续开发五山引擎

在[公开主仓](https://github.com/KevinYoung-Kw/scau-four-seasons)的 `engine/` 下开发。已带运行所需的模型、地图和声音。日常编译无需下载其他项目或安装 Blender。

```sh
git clone --depth 1 https://github.com/KevinYoung-Kw/scau-four-seasons.git
cd scau-four-seasons/engine
npm ci
npm run dev
```

[运行与提交指南](../README.md) · [玩法包](../../game/) · [来源与许可](../LICENSING.md)

下面保留早期各子系统的操作记录。人物和地图以当前源码和测试为准。原始校区素材在不同历史提交，离线重烘焙请核对 `content/campus/upstream.json` 的版本与摘要。

## 交互与回归记录

- [五山同行](multiplayer.md) 进校后按 F2 或从游戏手机进入。入房后，快捷栏的双人键和换视角、手机共用 HUD。改动多人菜单或单机操作时，先查既有按钮、输入、比分和声效组件，再跑联机回归，尤其是横竖屏、重连、观战与离场。分发联机包前执行 `npm run rooms:pack`，交付目录里有[开房速查](room-quickstart.md)。

- 四区选点页列出 25 个地点的 80 个视角，覆盖南区、中心区、泰山和启林南。它们是全校 157 个可旅行锚点的一部分。页面只选出生点，进游戏后仍在同一个世界。直接访问 `#district.qilin40.entry` 可试 40 栋。教四、芷园、教五仍用原版。
- 导航使用 41 段实走支路。启林南新增的 13 段负责楼梯、通廊和屋顶。骑行可继续到接触面允许的位置，建议停靠点不会自动刹车。重新测绘见 `scripts/campus/district-paths.ts`，回归见 `tests/qilin-paths.test.ts`。
- 跨区先保留完整画面，只等附近已知的地面和楼体。普通行驶与摆荡不等待。阴影、树木和地面按同一段实机路线复核，见 [远雾](range-fog.md) 和 `scripts/qa/region-shadows.mjs`。
- 运行时与包作者共用 `flight.landed` 和 `measure`。可从[两柱试验场](examples/dual-reels/README.md)开始，换成 [校园版本](../content/packs/campus.air.json)，再看[跨包例子](https://github.com/KevinYoung-Kw/scau-four-seasons/tree/main/game/examples)。新活动不要把地点、衣服、手别或计分写进物理循环。
- 存档边界由 `content/campus/checkpoints.json` 明确列出。旧车辆位置存在冲突时先预演，只经玩家确认后重新停车。不要为通过加载测试改存档里的模拟指纹。验证用 `scripts/qa/checkpoints.ts` 与保留的跨版本样本，另跑未启用恢复时的拒绝路径。

## 当前试玩与复测

先读 [目标与验收](MISSION.md)、[路边车与步行接驳](mobility.md)、[骨骼动作](motion-capture.md) 和 [环境声音](foley.md)。默认每个游戏小时用时 60 秒。Z 切换小地图。Ctrl 或 N 蹲下。P 打开手机可选衣橱、活动、出行和设置。进入设置可切换或导入人物。

- 试一条组合玩法。进北门大厅，手机里打开打篮球。手里有球也能叫车，走到小蓝或小黄前轮旁，低头看向车筐，按 E 松手。等球落稳后骑走，离车后靠近筐口按 G 取回。触屏使用放入和取球。见[车筐与物理事件](baskets.md)。取放沿用普通刚体，碰到筐沿会回弹，也可能掉出。手持前的探身、伸手和中途放弃会随输入回放。
- 按 P 进入出行，点车型右边的列表按钮。可按车号、车型、地点或使用记录寻找车辆。在 M 的地点面板选择「车辆」也可独立搜索。地图给出道路距离，手机列表给出直线距离。查找已移动的车时看实时位置。
- 在手机的设置中选人物模型，使用原创角色飞梭，或为自选角色启用腕索。鼠标左右键分别挂索，松一侧可保留另一侧。按住 Q 转向后按空格接索。触屏可两指按住左右索。见[腕索与接入](tether.md)。
- 校巴和汽车已接入同一个世界。用 M 搜“校巴”“教二”或“稻香园”，选车后点导航。也可直接按 P，在「出行」选两轮、汽车或校巴，转动预览，点「召到身边」。宽车遇到狭窄空间会停靠可步行到达的路边。靠近一侧车门按 E，进入驾驶座后 C 切换视角，B 鸣笛，行驶中也可按 E 下车。教二的掀背和三厢车头朝内，按 S 倒车出位。
- 桌面首次点击画面或按 WASD 即可直接移动鼠标环顾，L 释放或恢复，Esc 也可释放。打开手机或地图暂时释放，关掉后恢复之前的选择。触屏仍用右侧滑动。
- 西北广场按 P 打开手机，出行召车，E 靠近、戴盔、上车。W 前进，A/D 转向，S 减速或低速倒车，空格刹车，E 直接下车，车辆按惯性滑行。X 撤销未完成的上下车或落座。C 切换视角。手机可双指同时操纵转向和环顾。车身、座位、把手和脚踏共用模型局部锚点。
- M 打开独立地图，搜「西南门」「五山站 A 口」或「NQ-020」可直接前往西南门。支持区名、车辆编号、模型名称和调查编号。北门步行入馆，门厅座椅、室外座位、工坊移动长凳与可达看台使用同一套座位规划。看台只对已选通道侧实例开放。坐好后仍可环顾，E 安全起身。在馆内打开活动，蓄力投篮，B 回球。小蓝、小黄保留独立位置和里程。
- 在同一地图内，沿南区东侧经坡道到启林再返回北门，停车步行进馆、落座、起身、出门找回原车。两辆车各自走完约 994 米。测试脚本用普通意图，未使用调试传送。节点坐标、输入序列和里程写入 local/runs/。
- `npm run test:ride` 跑两车完整路线。`npm run test:land`、`npm run test:routes` 覆盖 62 个可旅行位置，`npm run test:bridges` 覆盖两车双向桥面，`npm run test:floors` 覆盖华山、西园、教三 21 条步行检查。用 `python3 scripts/campus_index.py --check` 核查清单。
- 启动服务后另开终端，运行 `npm run smoke` 检查真实帧循环。`npm run test:phone` 检查手机横竖屏与桌面。安装系统 Chrome 或设置 CHROME_PATH。设置 WUSHAN_URL 可指定端口。`npm run test:drive -- mobile` 和 `npm run test:drive -- desktop` 录制真实触摸或键鼠输入。两者和 `npm run test:tour -- fleet.blue` 需要 ffmpeg。后者需要先跑 test:ride。视频在 local/film/，固定步渲染时钟与真实绘制耗时分开保存，长路段加速。用 `npm run test:offline` 在单一 HTML 导航后断网检查。
- 复核引擎改动时，先跑 `node --import tsx scripts/qa/road-shoulder.ts` 与 `node --import tsx scripts/qa/pathing.ts --all`。前者覆盖[湖西道路与退役台阶](road-support.md)，后者在实际碰撞面跟随导航。用 `node scripts/qa/cabin-return.mjs` 检查从车门走近到开回原车位。另见[跨层表面](surface-layers.md)与[轮系接触](bike-contact.md)。报告不要把无画面步进速度、录制帧率与真实浏览器帧率混为一谈。
- 窗口命令、无画面入口见 README。事件分页用 `wushan.events(游标, {type:'vehicle.parked'}, 20)`，检查 epoch、truncated、more 后续读。用 `wushan.trace(事件编号)` 查看尚在保留范围内的原因。读档会改变 epoch。调试命令和普通录制分开，回放载入可选的基准存档后，输入步从 1 起计。
- 玩法、规则与稳定键写在 content/packs，核查引用与预算见 src/content/compiler.ts。主角行为在 src/systems，视图与输入分开。多人开发请按包和片区分支协作，改模型同时提交来源、接触测试与预算。不要重用已发布 ID。

## 校园来源与边界

校园作者、数据许可及历史来源见 [署名](../content/campus/CREDITS.md)。上游沿用 d6991615be2ba2b407329827e34f15ae2f6de513。局部米制东、北、上变为东、上减 6.13 米、负北。地形与原有固定站点共同决定接触面。运行时读取 4,210 个页面构成的模型包、分区接触面与导航网格。逻辑资产 scene.wsp 在 public/campus 中按 8 MiB 分卷，构建时合并校验 SHA-256，再拆成可缓存的小页。全部分卷随 Git 到达，无需 Git LFS。原有 NQ-017 场馆模型和角色、车辆模型仍在 public/models 中。

重建校园时，先将可信的上游固定到上述版本。使用 Python 3.12、NumPy、SciPy、Pillow、Shapely 2.1。以下命令会重建派生资产，请在单独开发分支运行并审阅差异。

```sh
node scripts/campus/decode.mjs ../scau-four-seasons
python3 scripts/campus/mesh.py
python3 scripts/campus/surface.py
python3 scripts/campus/navigation.py
python3 scripts/campus/locations.py
python3 scripts/campus/indoors.py
python3 scripts/campus/plots.py
python3 scripts/campus_index.py
```

### 尚待复核

十区共 372 条调查记录。225 条已有来源映射，其中 220 条对应楼外、2 条对应模型走廊、2 条对应室内、1 条对应可玩片段。另 24 条待对号，123 条尚无对应轮廓。NQ-016、NQ-018、ZX-005 仅绑定外部轮廓与外部落点。NQ-017 保留可连续进入的场馆片段。不能用已经加载的地形、可见建筑或 62 个落点来代替逐楼验收。还需逐区核对门窗、室内楼层和空气墙，核实启林两段桥面估计宽度与局部铺面重合，扩大可用看台座位。第三方编辑、冲突与撤销的接口见 [逆操作](inverse.md) 和 [事件编写](event-author.md)。触屏回归使用浏览器设备模拟，实体手机性能须另测。
