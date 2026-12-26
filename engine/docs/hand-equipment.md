# 手、物件与事件

## 进游戏试一遍

按 P 打开手机，在「装备」里选漩涡 08。右手握后把，左手托住前端。按住 Q 或右键举起，左键或 Enter 使用，按 R 装填，G 放下。C 切换视角。瞄准点来自当前手中软球的实际出发位置，按重力预测最多 0.35 秒，遇墙截短。不会自动追踪物体。

试试短款下的「双持」。两件物体各有六颗软球。交替按左键由两只手轮流使用，R 依次补充两件。打开装备页能选择只放下其中一只，单持时 Y 或装备页里的换手按钮会把物品从一只手递给另一只。触屏用游戏中的瞄准、发射和装填。相机的 R 键切换变焦，照片可从装备页下载。

## 新手持物怎样接进来

先跑[双拍节奏棒示例](../.agents/skills/wushan-item/SKILL.md)。它用独立物件包、玩法和绑定文件，在另一张地图验证拾取、配对、交替使用、计数与撤销。公开校园仓库的轻量包目前只接收[已开放字段](https://github.com/KevinYoung-Kw/scau-wushan/blob/main/tools/gamekit/PACKS.md)。以下是引擎源码接口。

- 实体在地图包里登记。声明动态箱体、质量、摩擦、外观、手可及距离和 `grip.tool`。普通手持用 `prop`。装配者能查询 `tool.prop`、`tool.camera`、`tool.blaster` 和 `tool.racket`。可以配对的两件物品还可通过 `pair.prop` 或 `pair.blaster` 精确绑定，必须是不同实体。普通 `grip` 只保证可以抓取。
- `grip.sockets` 记录手掌的位置、接触面和手指方向。单手物体以右手为模板，左右换手由姿势求解器镜像。双手支撑用 `handling.stance = "long"` 和两组握点。独立双持用两件声明了 `handling.paired` 的同类单手物品。模型、交互与碰撞均以米为单位。
- `grip.feed` 记录玩具的装填点、方向、时长、排布和软球属性。编译时附属球有自己的 ID，留在供球器里的球停用散落碰撞，发出后启用真实的物理体。装填回扣到位前仍可以在地上找到原先的球。手空闲时能取下供球芯，双持时由握把中的短滑轨承托它。
- 手机上的装备列表、缩略图、搭配和操作从实体读取。游戏事件只报告已经发生的事，应用、声音、反馈分别使用这些事件。`window.wushan.equipment()` 返回持有人、左右手、搭档、剩余数量、装填进度与子物件。`inspect(id)` 可以定位宿主和来源文件。生产游戏里不能执行来自内容包的任意脚本。

## 开发检查

在 `engine/` 目录运行。先启动构建好的本地网页，然后另开终端跑实机检查。可用 `WUSHAN_URL` 指定游戏入口，`QA_OUT` 指定证据目录，`MOBILE=1` 改用触屏布局。

```sh
node --import tsx --test tests/author-item.test.ts tests/item-hands.test.ts tests/item-sound.test.ts tests/avatar-dual.test.ts
npm run -s agent -- workshop integrate < .agents/skills/wushan-item/assets/duet.json
npm run test:paired
node scripts/qa/equipment.mjs
```

`paired.mjs` 按实际控件操作，用固定时钟查看换手和供球盘关键帧。审片机位只供检查，不改变玩家位置。`equipment.mjs` 使用正常运行时验证软球发射、拍照、相册、下载与重新打开。
