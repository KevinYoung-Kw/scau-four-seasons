# 成就系统 · 五山足迹

[进入游戏](https://kevinyoung-kw.github.io/scau-wushan/play.html)，按 **P** 或点手机图标，打开「五山足迹」。试试从「紫荆出行」叫来小蓝，靠近按 **E** 上车。首次骑上电动车会解锁「拧动电门」。在「已获得」里点开它，可以查看你当时的留影。

<p align="center">
  <img src="../docs/play/footprints-first-ride.jpg" width="74%" alt="首次骑上小蓝，屏幕上方解锁「拧动电门」">
  <img src="../docs/play/footprints-touch-list.jpg" width="20%" alt="竖屏手机展示五山足迹的已收集数量和分类">
</p>

<details>
<summary>查看一枚隐藏成就的解锁效果（含剧透）</summary>

![稀有成就在解锁时会显示真实名称和专属图标](../docs/play/footprints-west-swim.jpg)

</details>

## 给已有玩法加一枚五山足迹

先找玩家完成动作时游戏发出的事件。坐下就算一次，用 `seat.occupied`。只有走完一整条路线才算，就监听那项活动的 `activity.completed`。足迹只读事件，按匹配次数解锁，不需要另做手机应用或计数器。

## 试跑「树梢来信」

在仓库根目录运行下面两条命令。第一次启动需要联网获取[锁定运行版](runtime.lock.json)。

```sh
python3 -I tools/gamekit/build.py --footprints --check
python3 -I tools/gamekit/build.py --footprints --serve
```

`--footprints` 只额外加载[树梢来信](examples/footprints.json)。当前固定运行版和源码版都自带 [17 枚校园足迹](../engine/content/packs/campus.footprints.json)。想测试改过的引擎，请[安装源码依赖](README.md#连同引擎和首页一起改)，在第二条命令中加上 `--source`。

打开[启林南 37 栋](http://127.0.0.1:4187/play.html#district.qilin37.yard)，从衣橱戴上[腕部飞索](../engine/docs/tether.md)。按住 **Q** 挂向楼檐，离地后瞄准另一面楼，按空格接索。等新索挂稳再松开 **Q** 落地。触屏可按住一侧飞索，转向后点「接索」。

这枚隐藏足迹需要**两次**符合条件的 `flight.landed`。每次落地都要有 `relays >= 1`。同一次飞行换索三次也只计一次。只同时挂住双索、没有换索时，`paired` 可以为真，`relays` 仍为零。

## 做一枚林风亭足迹

如果示例服务还在运行，按 Ctrl+C 停止。把下列内容保存为 `game/packs/shade.json`。它复用 `campus.garden` 的座椅和导航点，玩家自由漫游时也能获得。

```json
{
  "schema": 1,
  "map": "campus",
  "id": "shade",
  "title": "亭中歇脚",
  "requires": ["campus.garden"],
  "entities": [],
  "milestones": [{
    "id": "shade.rest",
    "group": "树木园",
    "title": "亭中歇脚",
    "hint": "在林风亭的美人靠 1 坐下。",
    "guide": "garden.hall",
    "on": {"type": "seat.occupied", "where": {"host": "garden.seat.1"}}
  }]
}
```

用 `python3 -I tools/gamekit/new.py --list garden` 查座椅与所属包。座位事件的 `where.host` 填整张椅子的 ID，任一坐点都算。`guide` 只负责导航，走到亭心不会得奖。换成自己的玩法时，按[字段和事件](../tools/gamekit/PACKS.md#成就字段)选择条件。

```sh
python3 -I tools/gamekit/build.py --check
python3 -I tools/gamekit/build.py --source --serve
```

## 验收解锁条件

打开[林风亭](http://127.0.0.1:4187/play.html#garden.hall)。先坐在亭心东北侧的美人靠 2，确认「亭中歇脚」未解锁。起身，坐到东南侧的美人靠 1，查看手机「五山足迹」。起身再坐，首次获得时间应保持不变。

用键盘、手柄或触屏验证获奖。Agent 命令、调试命令及其可追溯结果不计入，回放也不发奖。在浏览器控制台逐行运行，依次查定义来源、足迹进度和最近一次落座的事件链。

```js
window.wushan.inspect('shade.rest').source
window.wushan.footprints().find(row => row.id === 'shade.rest')
const seat = window.wushan.events(0, {type: 'seat.occupied'}).events.at(-1)
if (seat) window.wushan.trace(seat.id).path
```

落座事件的 `origin` 可能是 `physics`。沿 `cause` 往回查，玩家落座时应能看到 `player` 发起的 `command.requested`，随后是 `transfer.started` 和 `seat.occupied`。

`secret` 填给玩家的线索。解锁前，`footprints()` 对这一项只返回分组、稀有度、隐藏标记和线索，按 ID 查不到。源文件中的条件仍然公开。调试累计次数时可先在测试副本里去掉 `secret`。

## 旧档和足迹记录

增删仅含足迹的包或只改 `milestones`，地图版本会变，存档兼容键保持不变。其他玩法、地形或实体一起改变时，另查兼容性。载入行驶中的存档后，重新给出方向输入。乘客可以重新选站或上车，让游戏确认由玩家接管。

浏览器按站点、地图和成就 ID 保存次数及首次获得时间，导出游戏存档不会带走它们。在同一浏览器和地址刷新或读档，检查进度仍在。想从零复测，可用另一个端口或新的浏览器配置。禁用存储、使用 `?debug` 或 `?capture` 时，足迹只在当前会话中可见。

移除可选包时，它的记录退出当前统计，装回相同 ID 可继续使用。修正文案沿用原 ID，换成另一项挑战时建议换新 ID，避免继承旧记录。

## 玩家看到什么

在游戏手机里点「五山足迹」。手柄用方向键 ↑ 打开手机，A 确认，B 返回。提醒可选「全部提醒」「仅稀有与隐藏」「静默收藏」。切换提醒不会清空记录。对话和比赛结算优先显示，排队的足迹恢复时只播剩余时间。

开启「解锁时留影」后，首次获得时尝试保存一帧游戏画面。图片只取自 3D 画布，不含手机和字幕，不读取设备摄像头，不上传。每张地图在本浏览器的 IndexedDB 中最多保留最近 32 张，每张 JPEG 至多 256 KiB，独立于手机相册。切换网址或浏览器时图片不会随存档迁移。

在「已获得」点开足迹，可以单独删除留影。再按一次确认后恢复场景封面，首次获得时间和进度不变。关闭留影只影响之后的解锁。浏览器禁止写入、图像编码失败或载入旧记录时，同样显示场景封面。

共建包用 [图标字段](../tools/gamekit/PACKS.md) 选择现有图案。图集缺失时会切回引擎的符号，记录仍然可用。美术来源、尺寸和换图方法见[足迹美术说明](../engine/art/footprints/README.md)。

## 预览和发布

确认自己的 JSON 在 `game/packs/`，去掉示例开关再运行 `python3 -I tools/gamekit/build.py --check`。用 `python3 -I tools/gamekit/build.py --source --out _site` 导出到空目录或新目录，或按[试玩、投稿与上线](README.md#试玩投稿与上线)在自己的 Fork 用源码构建。发布前复测正式包的触发条件和旧档。官网由维护者另行发布。

[返回玩法开发](README.md) · [字段与事件](../tools/gamekit/PACKS.md) · [检查成就来源](../engine/src/systems/milestoneInput.ts)
