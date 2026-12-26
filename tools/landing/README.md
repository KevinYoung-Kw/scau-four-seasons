# 游历五山 · SCAU Wushan 网站

[首页、四季影集和建模手记](cover/) · [出发点和缩略图](atlas/) · [游戏源码](../../engine/) · [玩法包](../../game/) · [旧版存档](../../docs/archive/letters.md)

## 从这次提交构建整站

在仓库根目录，使用 Node.js 22 或 24、Python 3.10+。以下命令读取同一分支的引擎、首页和 `game/packs/`，不依赖已部署网站或私仓。

```sh
npm --prefix engine ci
python3 -I tools/gamekit/build.py --source --out _site --serve 4287
```

打开[本地首页](http://127.0.0.1:4287/)。`_site` 必须为空或还未创建。只临时试玩可省略 `--out _site`。只构建可省略 `--serve 4287`。若需引入全部演示，再加 `--example --duet --errand --props`。维护者更新纯基础版的步骤见[发布说明](../../docs/MAINTAINERS.md#更新游历五山的共建内容)。

## 只改封面或地图目录

```sh
python3 -I tools/landing/build.py --out .wushan-parts/landing
python3 -m http.server 4881 --bind 127.0.0.1 --directory .wushan-parts/landing
```

[本地封面](http://127.0.0.1:4881/)含四季短片、影集、建模手记、仓库和玩法入口。[选点页](http://127.0.0.1:4881/explore.html)使用 [stops.json](atlas/stops.json) 中的地点 ID 和两种尺寸的预览图。构建器按内容摘要检查图片和内联脚本。此命令不生成 `play.html`，进游戏请用整站构建。

## 搜索到具体入口

出发点目录按 ID 读取 [校园地点](../../engine/content/campus/locations.json) 的名称和别名，以及[校园内容包](../../engine/content/packs/)中可旅行实体的 `anchor.aliases`。例如搜「东门」去入校侧，搜「东门停车场」去车位间的通道。搜「顺丰」去蓝棚，搜「蓝色厢式轻卡」到驾驶位。两种桥名「紫荆桥东」「紫金桥东」都能到东岸。

新增入口时，把专属搜索词放在实体上，保持地点 ID 稳定。共用的品牌或片区词保留在 `stops.json` 的地点简介和 `alias` 中。目录只给已登记且有预览图的出发点做快捷定位。手动选择的入口和分享链接优先。构建时读取同一次提交的引擎数据，选点时无需下载游戏。

## 分享与检索

首页、项目指南、出发点和游戏入口由同一次构建生成，浏览器标题、摘要、社交预览、规范地址与站点地图在 [discovery.py](discovery.py) 维护。文字介绍和作者列表无需加载地图或启用 JavaScript。游戏内容仍在打开 `play.html` 后才会下载。

默认使用 GitHub Pages 的项目地址。GitHub Actions 中按 `GITHUB_REPOSITORY` 推导 Fork 的发布路径。自建站可在构建前设置 `WUSHAN_PUBLIC_URL=https://example.org/campus/` 指向自己的 HTTPS 目录。不要把临时预览地址写进主仓。发布时检查 `sitemap.xml` 中的 4 个地址、各页的规范地址和 `wushan.jpg` 是否在同一目录。

## 更新贡献者

[仓库首页](../../README.md#contributors)和网站的项目介绍共用 [credits.json](credits.json)。合入时用 GitHub 的[贡献记录](https://github.com/KevinYoung-Kw/scau-wushan/graphs/contributors)、已合并 PR 和原提交交叉核对，尤其注意压缩合并、共同作者和账号改名。

给 `profiles` 添加 GitHub 用户名、公开数字 ID 和一到几项代表作。每项用简短标题配已合并的 PR 编号或完整提交哈希。持续维护职责可以写进可选的 `role` 字段。若贡献者提供了影像、地形等资料，没有对应的 PR 或提交，按本人确认的措辞填写 `role`，将 `work` 设为 `[]`。无需公开原始资料。

多人共同提供一份资料时，分别登记账号并使用相同的 `role`。生成器将 `work` 为空且说明相同的账号用顿号合在一行，保留每个人的主页链接。另有作品链接的账号仍单独列出。

相同账号的其他公开提交名放在 `aliases`，无法确认账号的提交署名单列到 `signatures`。按用户名排序，不记录邮箱。即使网页换版也保留原作记录。

```sh
python3 -I tools/landing/credits.py --write
python3 -I tools/landing/credits.py --history
```

第一条只更新 README 两个名单标记之间的内容。第二条比对完整的本地 Git 历史。浅克隆可省去 `--history`，只检查名单格式和 README 一致性。署名遗漏时，请附原始提交或 PR 链接，直接改这份名单即可。

## 浏览器复测

保持整站服务运行，另开终端执行 `node tools/landing/check.mjs http://127.0.0.1:4287/`。需要 Chromium。可用 `CHROME_PATH` 指向已安装的 Chrome。通过 `WUSHAN_LANDING_SHOTS` 指定本机截图目录。

- 默认从体育馆广场出发。切换季节再进入时，核对地点和季节。选「全景地图」应打开独立游戏地图。
- 打开影集并翻页，核对手记里的源码、玩法和历史存档链接。首页浏览不应提前下载引擎、模型和分区。
- 选「清晰」，进入出发点目录，搜索足球，分别预览草场、东看台、器材室。搜索「档案馆」应出现中心区和燕山两处。逐个切换天河区馆的紫薇路、查阅大厅、二楼展厅。用「华山十二栋」「华山13栋」进入各自的六人间预览，用「西湖步桥」找星湖石拱桥。用「紫荆桥」或「紫金桥」查找两岸入口，试切换「华山下院」的楼梯上下端、「华山快递站」的货架与轻卡、「清运」的车位与无人车展位，用「华山9栋」「华山十一栋」「华山15栋」「新学活」「华山运动场」分别验证两处门厅、架空层、南广场与西看台。再搜索游泳场、切换起点并进入。画质选项与地点应一并保留。返回首页后再测试小屏布局。
- 保留 `#album`、`#gate` 和带点号的地点链接。静态站点须支持相对路径，预压的 `.gz` 交给引擎解码。保留 [字体许可](cover/OFL-Iansui.txt)、[代码许可](cover/LICENSE-MIT)和[素材说明](../../engine/LICENSING.md)。
