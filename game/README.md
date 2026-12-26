# 给《游历五山》加一个玩法

先看[引擎能力和复用示例](../docs/REUSE.md)。沿用已有实体 ID，跨包声明依赖。需要的能力还没开放给 JSON 时，查重后[提接口 Issue](https://github.com/KevinYoung-Kw/scau-four-seasons/issues/new?template=engine.yml)，写清要接哪个现有功能。

**[修改引擎源码](../engine/README.md)** · [生成一个活动](#写自己的包) · [运行示例](#先跑一次) · [添加成就](FOOTPRINTS.md) · [字段与事件](../tools/gamekit/PACKS.md) · [我的包](packs/)

已支持的动作可以直接组合。需要新动作、物理、模型导入或事件时，在同仓 [engine/src](../engine/src/) 写 TypeScript，附上 [测试](../engine/tests/)，和玩法包一样向 `main` 提 PR。

游戏包含[华山路网和建筑重建，可查看落位图与实拍](roads/README.md)。含有 `campus.hsroads` 的基础版已内置整片区域，构建时自动沿用原生地形和碰撞。`--original-roads` 始终保留锁定的基础版，只在旧版上能看到重建前的对照。

想在西北广场试骑滑板车或驾驶方程式赛车？[校园载具试玩](rides/README.md)可用 `--rides` 从 Blender 源码装配 11 款车，沿用手机「出行」和原有驾驶操作。

要在独立场地试驾、碰撞或回看车辆动作，使用 [五山试车场](rides/README.md#五山试车场) 的 `--source --track --serve`。

[进游戏](https://kevinyoung-kw.github.io/scau-four-seasons/play.html) · [Fork 仓库](https://github.com/KevinYoung-Kw/scau-four-seasons/fork) · [示例 JSON](examples/plaza-rest.json) · [字段与事件](../tools/gamekit/PACKS.md) · [给 Agent 的 Skill](../.agents/skills/wushan-game-pack/SKILL.md)

**只改一个 JSON，就能在官网同款引擎里给广场加一把能坐的长椅。** 玩家打开手机，沿导航走到椅子前，坐下、起身，完成你写的活动。你可以把试玩版挂在自己的 GitHub Pages，也可以向本仓库提 PR，合入并经维护者复测后一起上官网。

<p>
  <img src="guide/phone.png" alt="玩家手机里的广场小憩应用，可启动活动或只标记位置。" width="30%">
  <img src="guide/near.png" alt="沿导航抵达长椅，右下出现坐下按钮。" width="30%">
  <img src="guide/sat.png" alt="坐下后活动目标变成起身，继续散步。" width="30%">
</p>

**第一次游玩**　普通入口首次会打开五山照相馆。选好自己的形象，拍照后选择出发点，或点「直接进校」。进校后点击画面，直接移动鼠标环顾。按 `L` 释放鼠标，再点画面或再按 `L` 恢复。触屏用右手滑动。`M` 打开地图，搜「西南门」或「五山站 A 口」可以直接前往。`P` 打开手机，出行里可以召车，靠近后按 `E` 上车，`C` 切换到驾驶位视角。

## 调整校园人物

**捏自己的角色**　打开[五山照相馆](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#admission)，或在游戏手机的「设置 → 我的学生证」重拍。在「微调 → 嘴唇」选一个唇形后，拖动照片查看侧面，下滑参数表调整唇峰、唇线和前突。「头发」选发型和发色，「微调 → 发束」调弯度、碎发、发根和渐染。照片确认后形象才写入本机浏览器。下载的学生证是游戏纪念图片。

**编辑 NPC**

[直接打开人物工坊](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#atelier)，选一位同学，进入「五官 → 嘴唇」选择唇形。下滑可调唇线、唇峰间距、上下唇厚度比例和唇色。切到侧面和交谈动作检查轮廓。发型页提供弯度和碎发，发色页可以调发根和渐染。要比较同一张脸的不同方案，先锁定发型、身形、肤色与衣装。

右上角「⋯」可导入或导出造型 JSON。跨设备复用时保留完整造型。使用外部模型的同学还需另存并分享有权分发的模型文件。角色模型库支持 GLB、VRM 和带配套文件的 FBX、OBJ、PMX、PMD。请同时选择主文件、材质和贴图，查看导入结果里的关节数。OBJ 只做整体跟随。内置脸部滑杆仅作用于工坊头模。

在游戏加载完成后，Agent 可以先查看当前形象和可选配方。下面只预览，不修改存档。

```js
const desk = window.wushan.portraits
const current = desk('town.lin')[0].appearance
const shapes = desk.features().shapes.嘴唇
const draft = desk.preview('town.lin', {
  ...shapes.find(([name]) => name === '浅弓')[1],
  lipSpan: 0.21, lipEdge: -0.15, hairWave: 0.26
})
```

确认后使用 `desk.apply('town.lin', draft.overlay)` 应用。需要还原时先检查 `desk.canUndo('town.lin')`，再调用 `desk.undo('town.lin')`。这些操作只影响当前玩家的记录。

## 先跑一次

已装 Git 和 Python 3.10+ 的同学，在仓库根目录运行下面一条命令。Windows 可以将 `python3` 换成 `py -3`。无需 Blender、Node.js、私仓账号或访问令牌。

```sh
python3 -I tools/gamekit/build.py --example --serve
```

打开 [本机试玩](http://127.0.0.1:4187/play.html)。首次从[本站发布分支](https://github.com/KevinYoung-Kw/scau-four-seasons/tree/gh-pages)拉取公开游戏资源，随后复用 `.wushan-parts/gamekit-atlas/` 中的缓存。端口被占用时用 `--serve 4287`，访问终端打印的地址。

1. 在默认的体育馆西北广场，按 **P** 或点屏幕上的手机，打开底部的 **广场小憩 → 找长椅坐下**。
2. 顺着小地图往南走约 5 米，靠近长椅，按 **E** 或点 **坐下**。坐稳后再按 **E** 或点 **起身**。**M** 打开大地图，**Z** 隐藏或显示小地图。
3. 试试只标记地点，或从另一个方向抵达。长椅即使不接活动也可以坐。

还没有仓库，可以先 Fork，然后把下方的 `YOUR-NAME` 换成自己的 GitHub 用户名。只做玩法时可以只取两个目录。

```sh
git clone --depth=1 --filter=blob:none --sparse https://github.com/YOUR-NAME/scau-four-seasons.git
cd scau-four-seasons
git sparse-checkout set game tools/gamekit .agents/skills/wushan-game-pack
git switch -c game/my-walk
```

## 两个人一起做一项运动

一位作者写[左腕传感器](examples/wrist-left.json)。另一位在[飞索接力](examples/air-duet.json)里订阅左手挂稳的信号，让两根索都挂稳后的一次着陆成为比赛成绩。删除第一个包，构建器会指出第二个包缺哪条依赖。普通玩家默认不会安装这两个示例。

```sh
python3 -I tools/gamekit/build.py --duet --serve
```

打开[启林南 40 栋](http://127.0.0.1:4187/play.html#district.qilin40.entry)。手机设置里给当前人物佩戴腕部飞索，再点手机的「飞索接力」→「双索合拍」。仰视两侧楼檐，分别按住鼠标左、右键或触屏的左索、右索，等两根索都挂住后松手。落地时看到本次上升高度，手机「场地活动」里能看个人纪录。详见[字段和跨包事件](../tools/gamekit/PACKS.md)。

<img src="guide/duet.png" width="580" alt="启林南 40 栋前，两只手各挂着一根索，触屏的左索和右索分别亮起。">

## 用游戏里已经有的东西

[顺路带球](examples/carry-home.json)复用了北门球场的热身球、小蓝和车筐，没有加新模型。它等玩家自己完成动作。把球颠出筐不会误算成取回，空车上车也不会过关。可以在任意地点下车，仍然有同一颗球才能继续。

```sh
python3 -I tools/gamekit/build.py --errand --serve
```

手机「球友会」→「顺路带球」。去体育馆北门，从看台前沿拿起热身球，按 `R` 抱稳。手机出行召小蓝，走到前轮旁低头看车筐，按 `E` 放入，等球落稳再骑。下车后站在筐边，面向球按 `G` 取回。中途把球弄掉了，可以捡起重新装筐。

<img src="guide/cargo.png" width="580" alt="球已经放进小蓝的车筐。顺路带球的下一步是带着球上车。">

## 做一件能拿走的新道具

[道具作者](examples/courier.json)在广场放了青柠软球和蓝木箱。[玩法作者](examples/observer.json)只订阅抛球信号，加上「广场试投」应用。两人都可以单独改自己的 JSON。球入筐、木箱放下和抛球次数各自有记录。

```sh
python3 -I tools/gamekit/build.py --props --serve
```

在初始广场打开手机，点「广场试投 → 软球试投」。球在左前方，箱子在右边。按 `G` 或点「拿起」，按住鼠标左键或「投出」蓄力，松手抛出。球可以弹很多次，一次出手只计一次。想改外观、质量或弹性，先看[道具字段和落点检查](../tools/gamekit/PACKS.md)。

## 给现有玩法加成就

[五山足迹共建指南](FOOTPRINTS.md)提供一个能直接使用的林风亭落座示例。给现有包添加 `milestones`，也可以单独写一个只监听事件的包。[树梢来信](examples/footprints.json)会在玩家两次成功接索并落地后解锁。

在仓库根目录执行以下命令。第一条离线检查全部七个示例包，第二条在官网同版的 17 枚内置成就上额外加载「树梢来信」。

```sh
python3 -I tools/gamekit/build.py --example --duet --errand --props --footprints --check
python3 -I tools/gamekit/build.py --footprints --serve
```

## 写自己的包

在仓库根目录查找地点和座位。下面的例子创建「亭边小坐」，让玩家用手机开始活动，先走进亭子，再找座位坐下。

```sh
python3 -I tools/gamekit/new.py --list garden
python3 -I tools/gamekit/new.py --id my.walk --title 亭边小坐 --place garden.zone.pavilion --place garden.seat.1 --preview
python3 -I tools/gamekit/new.py --id my.walk --title 亭边小坐 --place garden.zone.pavilion --place garden.seat.1
python3 -I tools/gamekit/build.py --check
python3 -I tools/gamekit/build.py --serve
```

[`new.py`](../tools/gamekit/new.py) 生成 `game/packs/my.walk.json`。带 `--preview` 只打印草稿，去掉后才写文件，遇到同名不会覆盖。用你自己的 ID 和标题替换示例。打开 JSON 就能改步骤、完成条件和手机入口。用固定运行版试玩时，修改后按 Ctrl+C 再启动。

也可复制 [plaza-rest.json](examples/plaza-rest.json) 到 `game/packs/`，换成本包独有的 ID 前缀，调整坐标、支撑面和交互。去掉 `--example` 再测试，避免两把椅子重叠。

### 连同引擎和首页一起改

```sh
npm --prefix engine ci
python3 -I tools/gamekit/build.py --source --out _site --serve 4287
```

这条路径用当前分支的 [TypeScript 引擎](../engine/) 编译地图和玩法，生成[首页与选点](../tools/landing/)，不用下载已发布的站点。打开 [http://127.0.0.1:4287/](http://127.0.0.1:4287/)。`_site/` 必须为空或尚未创建。若之前用了上面的稀疏克隆，先执行 `git sparse-checkout add engine tools/landing`。只改引擎或玩法时也可运行 `npm --prefix engine run dev`。服务会监听保存，编译完成后刷新页面。


| 你要做的事 | 从哪里开始 |
| --- | --- |
| 加新座位、地点、感应区 | [实体和坐标](../tools/gamekit/PACKS.md)。椅子有碰撞和多个坐点，进出区域也能触发事件。 |
| 做一段校园路线或手机程序 | 用 `apps` 放入口，`actions` 定义步骤，`rules` 听事件、计数或发送信号。可组合多个包，通过 `requires` 引用别人的地点。 |
| 给现有动作或活动加成就 | 用 [`milestones`](FOOTPRINTS.md) 监听一次落座、完整活动或多次符合条件的落地。 |
| 追到是谁写的、改了哪里 | 按实体 ID 查来源文件、JSON 指针和引用。用浏览器里的 Agent 接口预演改动。 |
| 改楼、地形和模型 | 按[建模流程](../tools/site_patch/README.md)从同版底本取件、回装、登记[偏差](../docs/model-deviations/)。模型经编译和通行检查后再随新版底图上线。 |

例如球类活动可以用 `zone.entered`、`zone.exited` 监听一个指定物品，用 `zone.settled` 检查它已经放稳。需要按方向判断完整过线时，请扩展 [传感器](../engine/src/kernel/world.ts) 和 [事件类型](../engine/src/kernel/catalog.ts)。[《五山来信》](../docs/archive/letters.md)已归档。

## 试玩、投稿与上线

| 目的 | 操作 | 谁能发布 |
| --- | --- | --- |
| 自己检查 | 本机 `--check` 或向 Fork 推送包，查看 **Game Check**。离线检查不下载全校。 | 不发布 |
| 给别人看 | 在自己 Fork 的 **Actions → Game Preview → Run workflow** 选择分支。保留 `publish` 未勾选，完成后下载 **game-preview**，保留 3 天。 | 只生成压缩包 |
| 发到自己的站 | 在 Fork 的 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。把要发布的修改合入自己 Fork 的默认分支，选这个分支运行 **Game Preview** 并勾选 `publish`。 | 仅部署到你的 Fork，成功后打开部署任务给出的地址 |
| 发到校园官网 | 从你的分支向本仓库 `main` 发 PR，附能走到该地点的路线、操作、预期结果、截图或试玩链接。 | 合入后由[维护者](../docs/MAINTAINERS.md#更新游历五山的共建内容)复测，再单独发布到官网 |

首次使用 Fork 可在 **Actions** 页面启用工作流。看不到按钮时，先同步上游默认分支，确保已经包含 [Game Preview](../.github/workflows/game-preview.yml)。默认勾选 `source`，使用当前分支的引擎和首页。固定运行版已支持所用字段时，可取消勾选，直接叠加 JSON 包。预览足迹建议保留 `source`。`example` 和 `publish` 默认都关闭。只想看示例时勾选 `example`。发布会更新自己仓库原有的 Pages 站点，已有其他网站时请先用下载包预览。

**贡献者不需要官方 Actions 写权限。** 普通 PR 只读检查，没有官网部署步骤。即使在上游运行 Game Preview 也只生成预览包。自己的 Fork 用自己的 Pages 权限，不需要提交令牌、复制密钥或找维护者代跑。参考 GitHub 的[手动运行工作流](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)与[部署 Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)说明。

要部署到自己的其他静态站，用 `python3 -I tools/gamekit/build.py --source --out _site` 生成完整站点。也可以解压 Actions 下载包，在包含 `index.html` 的目录运行以下命令。通过 HTTP 打开，别直接双击 `play.html`。保留署名与[素材许可](../README.md#使用与商用)。

```sh
python3 -m http.server 4287 --bind 127.0.0.1
```

## 让 Agent 查来源、试改、撤销

如果已经生成上面的「亭边小坐」并安装了 `engine/` 依赖，在仓库根目录直接查这个任务。

```sh
npm --prefix engine run -s agent -- campus inspect my.walk.visit
```

在返回值中，`data.source.file` 是 `game/packs/my.walk.json`，`data.source.pointer` 是 `/actions/0`，`data.references` 指向手机入口和完成规则。`source-owned` 表示要改源文件。修改 JSON 后重新校验、构建即可。

若要复查内置的「广场小憩」，使用 `python3 -I tools/gamekit/build.py --example --serve` 启动示例页，进校后打开浏览器开发者工具。以下查询只读当前浏览器中的游戏。

```js
const game = window.wushan
game.inspect('plaza.rest.bench')   // source.file、source.pointer、references
game.author.seats(8)               // 身边 8 米内的座位和占用情况
game.catalog()                     // 引擎已登记的事件
game.events().events.filter(e => e.type === 'custom.plaza.rest.checked')
game.data().state.flags['plaza.rest.visits']
```

按 **P** 打开手机，点「进度」，确认 `window.wushan.author.status().paused` 为 `true` 后再执行以下示例。步行时，停在手机首页仍会推进游戏时间。可先单独执行到 `plan`，检查 `plan.changes`、`plan.history` 和事件断言结果。提交只作用于当前会话，在继续游戏或提交其他命令前可以撤销。

```js
const editor = window.wushan.author
const plan = editor.preview({
  schema: 1, id: 'demo.light', author: 'editor', base: editor.status().base,
  steps: [
    {cmd: {type: 'time', hour: 17}, ticks: 3},
    {cmd: {type: 'weather', mode: 'rain', seconds: 0}, ticks: 4}
  ],
  expect: [{type: 'time.changed', where: {hour: 17}},
           {type: 'weather.changed', where: {mode: 'rain'}}]
})
const receipt = editor.commit(plan)
editor.rollback(receipt)
```

世界已经继续运行时，先重新读取状态并预演。要让其他人也获得修改，请把玩法写回独立 JSON 并提 PR。载入旧档时游戏会检查兼容性。单独增删足迹不改变存档兼容键，[足迹记录](FOOTPRINTS.md#旧档和足迹记录)在存档之外保留。不同版本可用不同端口隔离本机记录。
