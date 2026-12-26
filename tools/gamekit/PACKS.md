# 用 JSON 给世界加内容

## 一张可以坐的长椅

在仓库根目录试跑[广场小憩](../../game/examples/plaza-rest.json)。第一条离线检查，第二条启动本机试玩站。

```sh
python3 -I tools/gamekit/build.py --check --example
python3 -I tools/gamekit/build.py --serve --example
```

进入西北广场，打开手机的「应用 → 广场小憩 → 找长椅坐下」。沿导航往南走约 5 米，靠近木长椅，在任一位置坐下再起身。每次坐下都会让 `plaza.rest.visits` 加一并发出 `custom.plaza.rest.checked`，起身完成活动。只想找地方休息时，点「只标记长椅」即可。

## 两位作者一起做飞索接力

[左手挂点](../../game/examples/wrist-left.json)只在玩家左手的索真正挂稳时发出 `custom.wrist.left.ready`，不弹消息。[飞索接力](../../game/examples/air-duet.json)通过 `"requires": ["wrist.left"]` 订阅信号，给手机增加两个可选活动。在仓库根目录用以下命令临时装入这两个示例。加上 `--example` 可以同时试广场小憩。

```sh
python3 -I tools/gamekit/build.py --duet --check
python3 -I tools/gamekit/build.py --duet --serve
```

可用 [启林南 40 栋](http://127.0.0.1:4187/play.html#district.qilin40.entry) 试飞。在手机「应用 → 能力装备」戴上腕部飞索，返回「应用」，打开「飞索接力」。选「左手试飞」，左手挂住高处，离地再松开落地。选「双索合拍」，让两根索同时挂稳后再松开落地。只交替换索不会通过双索判定。每次完成双索任务给 `air.duet.pairs` 加一，日常使用飞索不计次。任何一次双挂后落地都会更新个人最高升幅。想改示例时，把两个 JSON 复制到 `game/packs/`，再去掉 `--duet`，避免重复安装。

## 复用车筐和手里原来的球

[顺路带球](../../game/examples/carry-home.json)只有事件、步骤和手机入口。运行 `python3 -I tools/gamekit/build.py --errand --serve`，在手机「应用 → 球友会」启动。示例使用 `fleet.blue` 和 `sport.entryball`，依赖包是 `fleet` 和 `campus.sport`。

发生一次事件后，步骤可以同时读取这一步物理更新完的关系。条件不成立时只保留当前目标，玩家仍然能移动、放下或重新取物。下列两个步骤分别避免空车计入和掉球误领。

```json
[
  {
    "label": "带球骑上小蓝",
    "on": {"type": "vehicle.mounted", "subject": "player", "target": "fleet.blue"},
    "inBasket": {"vehicle": "fleet.blue", "item": "sport.entryball"}
  },
  {
    "label": "从车筐取回",
    "on": {"type": "basket.left", "subject": "fleet.blue", "target": "sport.entryball"},
    "holding": "sport.entryball"
  }
]
```

- `holding` 检查任一手，`inBasket` 检查指定车筐中的实际物体。`inside` 检查地点区域，`riding` 取布尔值。一个物体在同一步不能既由人持握又作为散装物留在筐里。使用 `guide` 可标记现有的车辆或物品。
- `grip.taken`、`grip.released`、`grip.lost` 由玩家指向可手持物。上车、下车、扶正用 `vehicle.mounted`、`vehicle.dismounted`、`vehicle.righted`，由玩家指向车。召车和停稳用 `vehicle.summoned`、`vehicle.parked`，由车指向玩家。
- `basket.entered` 和 `basket.left` 由车指向筐中物，按实际接触位置产生。用 `game/base.json` 的 `gamekit.names` 查 `carrier` 和 `ball`，构建器会核对实测筐口与球半径。修改事件、标记和条件里的 ID 时一起检查依赖。改例子时将 JSON 移入自己的包目录并去掉对应的示例参数。

## 放一颗能拿起、抛出和装筐的球

[广场练习道具](../../game/examples/courier.json)提供青柠软球、蓝木箱和一个投出信号，单独装入就能玩。[广场试投](../../game/examples/observer.json)订阅信号，增加可选活动和两个寻物按钮。两个文件一起试用以下命令。

```sh
python3 -I tools/gamekit/build.py --props --check
python3 -I tools/gamekit/build.py --props --serve
```

1. 在体育馆西北广场打开手机「应用 → 广场试投 → 软球试投」。看向左前方的青柠软球，按 **G** 或点「搬动」。朝空处按住鼠标左键或「投出」，松开抛球。手机的「累计抛球」加一。平时直接抛球也计数。
2. 丢了球就用「找青柠软球」。拿起后走近小蓝车筐，看到「放入」再按 **G** 或点按钮。成功入筐会让 `observer.loaded` 加一，可以再取回。软球没有篮球的运球和进球判定。
3. 选「找蓝木箱」，靠近后拿起再放下，`observer.releases` 加一。抛箱子和放下箱子是两个事件。木箱不进车筐。

想自己摆一颗球时，把下面的完整文件保存为 `game/packs/lime.json`，去掉 `--props`，避免两个球重叠。示例以米为单位，球心高度为地面 0.10 加半径 0.12。

```json
{
  "schema": 1, "map": "campus", "id": "lime", "title": "我的软球",
  "requires": ["arena"],
  "entities": [{
    "id": "lime.ball", "name": "青柠软球", "p": [98.10, 0.22, 467.44],
    "body": {"mode": "dynamic", "shape": "ball", "radius": 0.12, "mass": 0.55, "surface": "rubber"},
    "view": {"kind": "sphere", "color": "#77B94E"},
    "grip": {"reach": 0.46}
  }]
}
```

| 形状 | 必填尺寸 | 外观 | `grip.reach` 持握前伸距离 |
| --- | --- | --- | --- |
| `ball` | `radius` 0.07–0.16 | `sphere` | 0.38–0.60 |
| `box` | `size` 全宽 0.18–0.48、高 0.18–0.40、深 0.18–0.42 | `box` 或 `crate`，木箱至少宽 0.25 | 0.45–0.65 |

两种道具都用 `body.mode: "dynamic"`，`mass` 为 0.15–3 千克。可选 `body.surface` 为 `rubber` 或 `wood`，影响表面、碰撞声和物理响应。可单独指定摩擦 `friction` 0.1–2 和回弹 `restitution` 0–0.85。可选 `view.color` 用 `#rrggbb`。箱子可加 `yaw`，范围为负 π 到 π。拿取时仍需走近并避开遮挡。

全部扩展合计最多新增 16 件可拿道具。`--check` 核对包依赖、底面四角、支撑高度（误差不超过 2 毫米）、新道具之间及与新增长椅和前方落脚区的重叠。球按外接方形留位。建站时会读取完整地图，另查出生点、旅行点和底图已有碰撞体的包围范围。斜放物件会多留空间。地形网格、狭窄通路和抛出后的滚动要进游戏复测。

### 查一次抛球的来源

拿起、放下或失手使用 `grip.taken`、`grip.released`、`grip.lost`，填 `subject: "player"` 和物品 `target`。下面两类事件把**物品**写在 `subject`，不填 `target`。

```json
{"type": "grip.thrown", "subject": "courier.lime", "where": {"charge": {"gte": 0.4}}}
```

- `grip.thrown` 只在抛出时触发。省略 `where` 可接收任意蓄力，`charge` 范围为 0–1。
- `body.impact` 可筛选 `speed`、`normalSpeed`、`energy`、`impulse`，使用非负数或含端点的区间。同一球落地回弹会产生多次撞击，两个运动物体相撞时另一个物体也可能是事件主体。统计抛球次数应监听投出事件。

在浏览器控制台用 `window.wushan.events().events` 看最近事件。从 `state.changed` 的 `data.key` 找到 `observer.throws`，沿 `cause` 匹配上一个事件的 `id`，依次回到 `custom.courier.thrown` 和 `grip.thrown`。用 `window.wushan.inspect("courier.throw")` 查发布规则的文件和订阅者。若只关心主动参加活动的次数，可另用规则监听 `observer.toss` 的 `activity.completed`。

七个示例可用 `python3 -I tools/gamekit/build.py --example --duet --errand --props --footprints --check` 一起检查。按[源码构建步骤](../../game/README.md#连同引擎和首页一起改)安装依赖后，将 `--check` 换成 `--source --serve` 即可同场试玩。

## 做自己的包

复制长椅示例到 `game/packs/my-rest.json`，全文把 `plaza.rest` 换成自己的前缀，改标题、位置和提示。之后**去掉 `--example`**，避免两张椅子重叠。用 `--check` 自查，`--serve` 试玩，`--out my-site` 导出完整站点到空目录。部署步骤见[开发指南](../../game/README.md)。

- 每包使用 `schema: 1`、`map: "campus"`、唯一的 `id`、`title` 和 `entities` 数组。新增内容的 ID 用 `包名.名称`，每个座位和手机按钮只写局部名。ID 以小写英文字母开头，可用英文字母、数字、短横线、下划线和分段点号，拼接后不超过 100 位。
- 跨包引用须将来源包加入 `requires`。可在 [base.json](../../game/base.json) 的 `gamekit.names` 按包名和能力查地点。每包不超过 256 KiB，合计至多 32 个。路径用英数字、点、短横线、下划线和目录斜杠。文案限 80 字普通文本，不接收网址、脚本、HTML、外部文件或任意命令。
- `p` 是米制中心坐标，X 向东，Y 向上，Z 向南。`body.size` 为全宽、高、深。示例地面来自 `arena.floor`，高 0.10 米。椅高 0.48 米，所以中心 Y 为 0.34，椅面相对中心的 Y 为 0.24。`yaw` 用弧度，默认朝北。

## 可组合的内容

| 字段 | 支持范围 |
| --- | --- |
| `entities` | 每项填 `id/name/p`。可选带 `anchor.target` 的定位点、带 `zone.size` 的感应区、固定长椅或带 `body/view/grip` 的球与箱子。 |
| `seat.slots` | 椅宽 0.75–4 米，高 0.35–0.55 米，深 0.32–0.70 米。坐点位于椅面中线，距端头至少 22 厘米，间距至少 46 厘米。`height/depth` 与碰撞体相同。 |
| `actions[].steps` | 每步填 `label` 和 `on`，可用 `guide` 标记导航目标。座位事件用 `seat.occupied`、`seat.vacated` 和 `where.host`。进出感应区用 `zone.entered`、`zone.exited`，主体可以是玩家、物品或车辆。物品放稳用 `zone.settled`。 |
| `rules` | 监听上述事件，或用 `activity.completed` 和 `subject` 指定完成的活动。`do` 可提示、增加本包计数、记录实测数值或发出 `custom.包名.事件`。计数器和信号各自只有一个写入处，信号供外部订阅。 |
| `milestones` | 每包最多 32 枚成就。按 `on` 匹配事件，达到 `goal` 次后解锁。[完整示例](../../game/FOOTPRINTS.md) |
| `apps[].entries[].cmd` | `action` 启动活动，`mark` 标记地点、区域、长椅、车辆或道具，`travel` 仅限底图已开放的旅行点。应用可用 `zone` 限定出现的区域。 |

`--check` 会检查长椅和前方 1.22 米是否在同一已知水平支撑面上。支撑面见 `gamekit.tops`，每行依次为 ID、中心 X、顶面 Y、中心 Z、半宽、半深、朝向。地形网格、行人净空和通路仍须试玩，至少试过迎面碰撞、绕行、每个位置的坐下与起身。

合成只改地图副本。`index` 按 ID 记录来源文件和 JSON 指针，`refs` 从目标反查使用者。底图版本、包的相对路径或内容改变都会生成新版本。只增删足迹包或只修改已有包的 `milestones` 不改变存档兼容键。另见[旧档和足迹记录](../../game/FOOTPRINTS.md#旧档和足迹记录)。

## 成就字段

在包的顶层写 `milestones` 数组。只加成就也要保留 `"entities": []`。每项必填 `id`、`title`、`group`、`hint` 和 `on`。文本长度按 UTF-16 代码单元计算。

| 字段 | 用法 |
| --- | --- |
| `id` | 用本包前缀和稳定名称，例如 `shade.rest`。不能与已有 ID 重名。 |
| `title`、`group`、`hint` | 标题最多 24 字，分组最多 12 字，达成方法最多 80 字。 |
| `on` | 与 `rules[].on` 共用事件及过滤条件，包括 `activity.completed` 和其他包发布的信号。每次匹配计一次。 |
| `goal` | 1 至 10000 的整数，默认 1。统计事件次数，不累加事件里的距离、分数等数值。 |
| `secret` | 最多 80 字的解锁前线索。省略时公开标题、达成方法和进度。 |
| `guide` | 导航点 ID，在 `gamekit.names` 里查 `anchor` 或 `travel`。座椅、区域和车辆不能直接用作足迹导航点。 |
| `rarity` | `normal`（默认）、`rare` 或 `legendary`。 |
| `icon`、`art` | `icon` 默认 `medal`，可选值见[校验器](packs.py)的 `_STAMP_ICONS`。`art` 可选 `badminton`、`lake`、`pavilion`、`golden`、`goal` 或 `pass`。 |

跨包引用活动、实体、导航点或信号时，把对应包直接列进 `requires`。统计从林风亭美人靠 1 起身的次数，用 `{"type":"seat.vacated","where":{"host":"garden.seat.1"}}`。只统计[亭边小坐](../../game/README.md#写自己的包)的完成次数，用 `{"type":"activity.completed","subject":"my.walk.visit"}`，不加 `target`。

共建包按[公开事件校验器](packs.py)选择字段。`milestones` 不接受 `do`、`on.origin` 或引擎专用的 `proof`。例如普通 `zone.entered` 只能说明进入区域，判定步行入场还要检查落地、乘车和传送状态。需要这类额外条件时，参考[内置足迹](../../engine/content/packs/campus.footprints.json)和[引擎判定](../../engine/src/adapters/campusMilestones.ts)。

## 监听物品和车辆

区域是无碰撞的长方体。`p` 是中心，`zone.size` 是东、西向宽度、高度、南北向深度，单位米。进出事件检查主体参考点，车辆用车体位置，物品用物体中心，玩家用脚底上方约 0.83 米。把下面这条选择器放进 `steps[].on` 或 `rules[].on`。

```json
{"type":"zone.entered","subject":"courier.lime","target":"myclub.drop"}
```

这里的球来自 [courier](../../game/examples/courier.json)，请在 `requires` 声明 `courier`，并在自己的包里定义 `myclub.drop` 区域。退出监听用 `zone.exited`。将主体换为 `fleet.blue` 并声明 `fleet`，可监听小蓝进出。

- 物品在手里经过、刚好弹过，也能触发进入。若需要确认已经放下，监听 `zone.settled`，要求物品离手、整体在区域内且稳定受支撑。玩家或车辆不能触发放稳。
- 重新进入会再发一次事件。需要单次结算时用任务步骤，或在规则中保存上次状态。
- 薄平面的高速穿越、正反方向、整球过线属于几何判断。当前按模拟步采样的进区事件无法保证这些条件。可从 [传感器](../../engine/src/kernel/world.ts) 和 [事件目录](../../engine/src/kernel/catalog.ts) 扩展，并为擦边、反向、重复进出写测试。

## 跨包信号与玩家事件

`actions[].steps[].on`、`rules[].on` 和 `milestones[].on` 共用以下写法。每个步骤只等待当前事件，规则随包生效。若只想在玩家接任务后奖励，参照 `air.duet.finish` 监听指定活动的 `activity.completed`。

```json
{"type": "custom.wrist.left.ready", "subject": "player", "where": {"rule": "wrist.left.catch"}}
```

- 信号来自同一次构建中另一个包的 `rules[].do[]`，须明确写有 `{"op":"signal","type":"custom.包名.事件","subject":"player"}`。订阅方在 `requires` 直接列出发布包。构建时先登记发布者，再解析订阅，文件顺序不限。
- 信号只能有一个发布处。禁止冒用其他包的前缀、订阅本包或仅有间接依赖的信号。多个包名有共同前缀时，`wrist.left.*` 属于 `wrist.left`，父包 `wrist` 无权写入。
- 可省略信号的 `where`。若填写，只允许写真实发布规则的 `rule`。可从 `refs["wrist.left.catch"]` 反查订阅者，从 `index["wrist.left.catch"]` 找到发布文件和规则。挂点的 `hand` 要在发布前筛选，信号不复制原事件数据。

玩家事件均指定 `"subject": "player"`。省略 `where` 可监听该类全部事件。填写时，各字段须同时满足，字符串和布尔值精确匹配，数字可用等值或含端点的 `gte`、`lte` 区间。

```json
{"type": "flight.landed", "subject": "player", "where": {"paired": true, "distance": {"gte": 4}}}
```

| 事件 | 可筛选字段 |
| --- | --- |
| `tether.fired` | `hand`、`distance`（米）、`ticks`（整数） |
| `tether.attached` | `hand`、`length`（米） |
| `tether.transferred` | `hand`、`speed`（米每秒） |
| `tether.released` | `hand`、`speed`、`tension`、`reason`（主动松开为 `release`） |
| `tether.missed` | `hand`、`reason`（如 `no-surface`） |
| `actor.apex` | `height`（世界高度，可为负）、`speed` |
| `actor.landed` | `speed`、`surface`（如 `stone`、`grass`），只在落地冲击足够大时触发 |
| `flight.landed` | 飞索离地后着陆。水平米数 `distance`、相对最高米数 `rise`、用时 `seconds`、空中换索次数 `relays`、是否出现双索同时挂稳 `paired` |

`hand` 只接受 `left` 或 `right`。这些事件不开放 `target`、`origin`、碰撞体来源 `from`、坐标数组 `at` 或自定义表达式。运行 `python3 -I tools/gamekit/test_packs.py` 可检查这两个示例、跨包订阅与非法输入。

## 记录真实运动数据

例如[双索合拍](../../game/examples/air-duet.json)监听 `flight.landed` 并且限定 `paired` 为 `true`。在这个规则的 `do` 里加入以下效果。

```json
{"op": "measure", "key": "air.duet.height", "field": "rise", "keep": "max"}
```

只读取事件实际携带的数字。缺字段时保留原值，记录相同时不重复发出变化事件。`max` 保留最大值，`min` 保留最小值，`last` 记录最近一次。规则先采样，下一步才写入 `state.flags`，方便用事件的 `cause` 追查来源。每个键有唯一写入处。活动可以用 `result` 指向本包或已直接声明依赖的记录。

```json
{"key": "air.duet.height", "label": "双索最高", "unit": "m"}
```

`distance`、`length`、`height` 和 `rise` 使用 `m`，`seconds` 使用 `s`，`relays` 和 `ticks` 使用 `count`。用 `increment` 累加的值可选 `count` 或 `points`。每个事件的可用字段见上表。布尔值、坐标数组和字符串不能作为成绩。若偏向最短时间，把 `field` 改为 `seconds`，`keep` 选 `min`，成绩的 `unit` 改为 `s`，同时用距离、接力数等条件限定有效完赛。
