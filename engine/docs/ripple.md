# 星湖回响 2.1 · 泰山 18 栋创客空间

按 M 搜索「星湖回响」「音游」或「舞萌」。从创客空间门厅绕过接待台和隔断，后厅靠墙有一台双圆屏音游机。普通网页保留原出生点，在 `play.html` 后加 `#campus.arcade` 可直达。机台试玩用的离线 HTML 从圆屏斜前方起步。

## 第一局

向前走到右屏前，按 E 或点演奏键。视角从肩侧推到玻璃前，选曲后按空格。第一首《Stargazer》从 F 开始。等音符抵达白色判定圈再按对应键，先用 D、F、J、K 熟悉四键。右侧默认《Stargazer》，左侧默认《Toothache Volt》。两侧都能选全部曲目，目前一次一人。

| 动作 | 键盘 | 触屏与鼠标 |
| --- | --- | --- |
| 选曲 | 左右方向键 | 曲封两侧的箭头 |
| 四键标准和八键进阶 | 上下方向键 | 点曲名下的难度条 |
| 开始、重试 | 空格或回车 | 点开始演奏或再来一次 |
| 击打 | 左手 A S D F，右手 J K L 和分号 | 圆屏外圈或对应发光键 |
| 暂停与继续 | 空格 | 右上角暂停，再点继续 |
| 回到选曲 | 退格键 | 暂停或结算时点选曲 |
| 离开 | E 或 Esc | 左上角返回 |
| 声音 | V | 右上角扬声器 |

长条按住直到尾端经过白圈。金色星标同时按。绿色箭头沿外圈连续滑，键盘依次扫过对应键。失焦时自动暂停。选曲或暂停时打开设置，音符流速可在 0.75 到 1.75 倍间调整，音乐保持原速。耳机出声偏晚时逐次增加 10 毫秒音乐提前量，上下限为 ±250 毫秒。

每局满分 100,000。最高分按曲目和难度在当前浏览器独立保存。第二版的曲目和谱面已更换，保留旧记录但分开计分。游戏存档保存校园位置，读档时退出演奏。

| 曲目 | BPM | 时长 | 标准 | 进阶 | 谱面重点 |
| --- | ---: | ---: | ---: | ---: | --- |
| Stargazer | 148 | 84 秒 | Lv. 3 · 166 音 | Lv. 9 · 247 音 | 人声问答、长音、间奏扫键 |
| Toothache Volt | 192 | 76 秒 | Lv. 5 · 212 音 | Lv. 10 · 296 音 | 半速段、双押和连续切分 |
| Aces | 174 | 81 秒 | Lv. 6 · 200 音 | Lv. 11 · 295 音 | 鼓组重音、换手与环形滑奏 |

三首录音均由 BarkTunes 创作，采用 CC BY 4.0 授权。保留原速，按小节节选、调节增益并淡入淡出。音游谱面、插画和机台交互独立制作。参阅[曲目出处和素材说明](../art/ripple/NOTICE.md)，再分发时保留署名。

## 在其他地方放置机台

1. 参照 [campus.ripple.json](../content/packs/campus.ripple.json) 新建独立实体，指定唯一 ID、中心位置、朝向、交互距离和曲目顺序。`view.kind` 设为 `rhythm`，`rhythm.songs` 至少选一首。示例机台位置为 `[1064.34, 0.06, 667.36]`，朝向为 `-1.55865` 弧度。
2. 机台正面朝局部 +Z。[原始比例](../src/systems/rhythm/dimensions.ts)的固定机身宽 2.03 米，高 2.20 米，深 0.84 米。按角色与第三人称视角的同框效果，校园将三轴统一乘以 1.10。当前碰撞盒为 `[2.233, 2.420, 0.924]`，中心高出地面 1.21 米，圆屏中心高 1.366 米。地垫可踩，机身连垫总深 1.485 米。左右屏各有八颗独立按键。
   - 安装到其他室内时，三个尺寸用同一倍率，中心坐标 Y 取实测地面高度加上机身高度的一半。编译器会拒绝单独拉高或压扁。无需再手调画面、按键或射线位置。走近的交互距离以机壳正面为起点，单位为米。
   - 贴墙前检查机壳净空和两侧能否正常站立。进机对焦使用圆屏的实际世界尺寸，触控用当前相机投射到玻璃局部坐标。演奏时常用键仍位于相同的屏幕比例位置。
3. 游戏从机台组件生成网格和动态屏幕。独立 GLB 可供离线查看和再编辑，同一位置只放一个机台实体。进入 32 米内创建机台，距离超过 48 米释放机台资源。曲封共用一张 WebP。网页选曲后才加载对应录音，切换时释放上一首解码缓存，退出后延迟清空。没有机台的地图不打包这些媒体。
4. 新增地图入口时另建地点和实走路径，同步[航拍索引与装配](map-assembly.md)和存档迁移。本例沿用门厅航拍分区。旧档保留原来的落脚点。只在普通步行站位与机壳发生冲突时，才检查同侧的备选站位。读取旧档时不改车辆归属或车位。

## 编写和校验谱面

在 [songs.ts](../src/systems/rhythm/songs.ts) 声明曲名、速度、小节数、试听段和难度。在 [sheets.ts](../src/systems/rhythm/sheets.ts) 分别编写四键和八键谱面。起始四拍预备，每个单词一个小节，每格为八分音符。

- 数字 0 到 7 对应从一点钟方向起顺时针排布的 J、K、L、分号、A、S、D、F。四键只用 6、7、0、1。
- 点号留空。A 到 H 在相应位置按住一拍，小写 a 到 h 按住两拍。后续空格数按实际时值在谱内用点号留出。
- `+`、`*`、`^`、`=` 分别同时击打 7 与 0、6 与 1、5 与 2、4 与 3。括号内至少三个相邻方向组成连续划键，如 `(6701)`。括号不占时值。
- 运行时统一按 90 Hz 结算。按下长条即发声，尾段才计分。暂停时释放输入，继续时允许重新接住长条。单测同时检查节拍、时长、判定窗口、全连和重放。

要复现现有录音剪辑，可从[作者页面](https://barktunes.jp/index.php?lang=en)获取原始 MP3 并分别命名为 `Stargazer.mp3`、`Toothache_Volt.mp3`、`Aces.mp3`。安装 FFmpeg 后在引擎目录执行 `node scripts/audio/press-ripple.mjs /原曲目录 /空的输出目录`。脚本核对原曲摘要，在采样点上裁切并保留署名。现有构建已包含剪辑成品，无需下载原曲。

## Agent 和事件

在引擎目录执行以下命令可检查实体和位置来源。

```sh
npm run -s agent -- campus inspect ripple.cabinet
npm run -s agent -- campus inspect campus.arcade
```

浏览器里 `window.wushan.rhythm()` 返回附近机台、可选曲目、两档音符数、所选机位、时间、接下来四个音符和计分状态。以下示例分步调用，每次等下一模拟步后读回。演奏时依据 `session.next` 与 `session.time` 决定输入时刻。

```js
const w = window.wushan
w.rhythm()
w.command({type:'use'})
// 选曲时，可选切换八键
w.command({type:'rhythm', op:'level'})
w.command({type:'rhythm', op:'play'})
// 右机 Stargazer 的第一拍约为 1.622 秒，7 对应 F
w.command({type:'rhythm', op:'down', lane:7})
w.command({type:'rhythm', op:'up', lane:7})
w.command({type:'rhythm', op:'exit'})
```

还可以用 `previous`、`next`、`pause`、`resume`、`menu`。用 `rhythm.started` 关联 `rhythm.held`、`rhythm.note` 和 `rhythm.finished`。结算事件含曲目、难度、机位、分数、最高连击、命中、精准、漏击与等级。中止和离开由 `rhythm.stopped`、`rhythm.closed` 区分。见[事件目录](../src/kernel/catalog.ts)。

## 本机验证与资产导出

在 `engine/` 下用 Node.js 22 或 24 执行。导出模型用 Chrome 或 Chromium，保存可编辑工程用 Blender 5.2。为每次导出选择未占用的文件名。

```sh
npm ci
npm run typecheck
node --import tsx --test tests/rhythm*.test.ts
node scripts/build.mjs --map=campus --community --offline-location=campus.arcade
node scripts/art/export-ripple.mjs local/ripple/cabinet.glb
blender --background --factory-startup --disable-autoexec --python-exit-code 3 --python scripts/art/ripple-blend.py -- local/ripple/cabinet.glb local/ripple/cabinet.blend local/ripple/preview.png
```

离线文件为 `dist/worlds/campus/五山引擎.html`。在仓库根目录执行 `python3 -I tools/gamekit/build.py --source --out /新的网站目录` 可验证网页包。构建会检查地图实际引用的录音与图集、摘要、媒体类型及授权说明。浏览器回归时把 `WUSHAN_URL` 指向网站的 `play.html`，在引擎目录执行 `node scripts/qa/rhythm.mjs`，覆盖两侧入场、八键、音画设置、双指、单指四连滑、暂停、结算、重试和退出。

GLB 和 Blender 保存待机画面。游戏代码、判定及音乐在引擎内运行。模型根节点 `Ripple.Centre`，左右屏 `Ripple.L.Screen` 和 `Ripple.R.Screen`。Blender 的第四个集合单独存放预览布光，移植时只用前三个集合。
