# 五山来信 · 网页版

[在线版](https://wushan.kw-aigc.cn/) · [离线版](https://kevinyoung-kw.github.io/scau-four-seasons/wushan-ride.zip) · [参与 Web 共建](CONTRIBUTING.md) · [复建与复测](复建.md) · [共建手册](../REFERENCE.md) · [回到首页](../README.md)

从全景地图找一栋熟悉的楼，或骑小蓝、小黄去上课。想把自己的路线加进来？[从改一个起点开始](#加一个骑行起点)。

## 在同一张地图里到达新楼

打开「全景地图」点击地标，或在骑行和步行时打开右上角「目录」。窄屏和相邻地标会避让，目录始终列出四个地点。骑车时会带着同一辆车到达，里程不增加，路线从新位置重新画。步行时直接站在门外，保留当前时间和季节。按 F 或点「下车」后继续往前走。

| 地标 | 到达后 | 直达起点 |
| --- | --- | --- |
| 西园饭堂 | 从正门进入二楼餐厅，沿楼梯去湖侧或三楼 | [西园](https://wushan.kw-aigc.cn/#xiyuan) |
| 第三教学楼 | 从北广场上台阶，沿走廊去树庭和楼梯间 | [教三](https://wushan.kw-aigc.cn/#jiaosan) |
| 华山 12、13 栋 | 从圆塔东门进入连廊、公共楼道和内院 | [华山](https://wushan.kw-aigc.cn/#huashan) |
| 综合体育馆 | 从北门穿过门厅，按需打开「场馆导览」或「全部运动」 | [北门](https://wushan.kw-aigc.cn/#arena-north) · [原西北广场](https://wushan.kw-aigc.cn/#arena) |

直达链接会选中骑行起点，在封面点「骑行漫游」进入。游玩时无需重新经过封面。三栋建筑使用共建单楼的轻量网格，位置、高差、开放房间和门洞按模型适配，不能用于实地导航。华山开放公共区域，宿舍房间和管理用房保持关闭。

这一版作为《五山来信》的网页存档。继续投稿单楼模型时保留单体的局部坐标、来源与授权。网页整合使用的[配准数据和通行复测](../tools/site-geometry/README.md)可供复建或独立开发参考。

[小黄和小蓝的 Blender 模型](../models/) · [五山作品展](../docs/showcase/) · [早期骑行版截图与车漆示例（历史存档）](https://github.com/KevinYoung-Kw/scau-four-seasons/blob/682de5a17459370aff497fbf0fa5370776f1a1f8/web/README.md)

## 先玩一下

下载离线包后解压，用支持 WebGL 2 的新版 Chrome、Edge 或 Safari 打开 `wushan-ride.html`，地图、模型和配乐都在文件里，可断网游玩。也可以直接访问在线版。完整操作说明在页面内的「关于作品」。

| 想做什么 | 操作 |
| --- | --- |
| 开始与移动 | 封面选季节和探索方式。W 加速，S 倒车，A / D 转向，空格刹车。手机左手用摇杆，右手按油门或刹车 |
| 环顾四周 | 拖动画面，或按住 Q / E 向左或向右看 |
| 上下车、换车 | F 下车，走近车座再按 F 上车。G 召唤选中的小蓝或小黄。骑行时按 4 或点小地图选车和起点 |
| 步行与飞行 | 1 环绕、2 步行、3 飞行、4 骑车。步行按空格跳跃 |
| 响铃与复位 | B 响铃，R 回到起点或起身复位 |
| 季节与日照 | 右侧换季，点时钟输入 07:30 至 23:00 或拖动太阳 |
| 分享此刻 | 骑行时点里程旁的分享按钮。离线版隐藏此按钮 |
| 进综合体育馆 | 北门指综合体育馆竞赛馆北立面、骑楼下的一层入口，不是学校北门。骑到北门前按 F 下车，步行走到门前继续向前就入馆，在竞赛馆、训练馆和游泳馆之间步行。馆内点「全部运动」开始练习，Esc 暂停，「返回校园」回到入馆前的位置；走回北门继续向前就出馆 |
| 隐藏界面 | H 或轻点画面 |

## 目录

- [`source/web/src/`](source/web/src/) 包含客户端脚本、页面模板、图标与影集。起点配置在上一级的 [`customize.json`](source/web/customize.json)。
- [`source/web/assets/`](source/web/assets/) 包含固定版本的基础素材。地形、路面和分区另有预先生成的 `.gz` 网格，由同级的 `pack_*.py` 导出。
- [`pack.py`](pack.py) 调用 [`build_online.py`](source/web/build_online.py) 构建四种页面。网页复测和模型导出见[复建手册](复建.md)。
- [`source/web/src/arena/`](source/web/src/arena/) 是综合体育馆的客户端源码，与 three.js 一起打包成 [`source/web/arena-client.js`](source/web/arena-client.js)。内景（HD 版）和外景数据是同级的 `arena-indoor.gz` 和 `arena-shell.bin.gz`，由 [`pack_arena.py`](source/web/pack_arena.py) 从[建模脚本](../src/campus/arena/indoor/README.md)生成。

## 构建

**修改当前仓库**用 Python 3.9+ 即可。仓库已含基础素材，在仓库根目录运行下面的命令可离线构建，无需安装 Blender。

```sh
python3 web/pack.py
```

**只下载了 `wushan-source.zip`** 的话，拿到的是发布时的网页快照。压缩包省略了基础素材，先按[复建步骤](复建.md#准备源码和素材)补齐，再运行 `python3 pack.py`。

| 输出 | 内容 |
| --- | --- |
| `web/publish/` | GitHub Pages 发布目录：`index.html`、`data/`、图标、`credits.txt`、`wushan-ride.zip`、`wushan-source.zip` |
| `web/delivery/` | 单文件离线版 `五山来信 · 双车离线版.html`、在线试玩 `五山来信 · 在线试玩.html`、EdgeOne / Cloudflare 压缩包、`构建与复测.zip` |
| `web/source/web/dist/{github,static,portable,offline}/` | 四种模式的中间产物；浏览器复测读取其中的 `static` 等目录 |

生成的目录都留在本地。重新构建成功后，仅清理上次清单中已过期且内容未变的哈希资源。单独导出的车模等文件会保留。只有维护者发布时才把 `web/publish/` 的内容同步到 `gh-pages`，并保留已有的 `archive/` 和 `wushan-fleet.zip`。不要把 `source/` 当作站点根目录。

**本地预览**可以直接打开 `web/delivery/五山来信 · 双车离线版.html`，也可以运行下面的命令，访问 [localhost:8000](http://localhost:8000/)。

```sh
python3 -m http.server 8000 --bind 127.0.0.1 -d web/source/web/dist/static
```

**在单独目录构建**时，用当前仓库的启动器把工作区里的网页源码复制到新的输出目录后再构建。产物在 `Wushan-web/web/publish/` 和 `Wushan-web/web/delivery/`。

```sh
python3 wushan.py web --checkout . --out Wushan-web
```

输出目录要放在仓库的 `web/` 之外。重复运行会核对输入和产物。改过源码、切换过构建方式或使用旧记录时，请换一个新的 `--out` 目录。频繁调试可直接用 `python3 web/pack.py`。正式发布前从干净目录构建，避免把旧的 `data/` 文件一并发出去。

省略 `--checkout .` 时，启动器构建它锁定的发布快照。用 `--web-zip` 可提供与该快照校验值匹配的本地压缩包。`blender-v1.2.7` 的旧启动器仍按 `web/assets` 查找素材，不能用来构建当前工作区。

<details>
<summary>改动基础素材后，怎样检查线上加载？</summary>

GitHub Pages 版从 GitHub Raw（`2d285f9d`）和 jsDelivr（`535e1c7`）的固定提交读取 `web/assets/` 与 `web/src/profile.js` 中的数据，校验失败时回退到同源 `data/`。修改 `source/web/assets/` 或 `source/web/src/profile.js` 后，发布前请复核 [`build_online.py`](source/web/build_online.py) 的提交号、镜像、文件路径和内容安全策略。仅在离线版里看到改动，还无法确认线上能命中外部资源。

</details>

**首载与回退（`github` 模式）。** `github` 清单为 `localFirst:false`、`hedgeMs:3000`：默认先取 raw / jsDelivr，保持健康路径的 CDN 分流；若 3 秒内没有响应头、收到响应头后 1.8 秒内正文不足 64 KB，或正文静默 3 秒，就并行启动同源 `data/<sha>.bin` 包。先通过大小与 SHA-256 校验的一方生效，另一方中止且不写缓存；外部源快速失败时仍按原顺序回退。连续两次观察到停滞后，后续数据包直接并行取同源包。`source/web` 里的 6 个重包、`yellow`、3 个场馆包与 7 个站点包（`districts`、`detail744`、`grade`、`pavement`、`fleet`、`grip`、`yellow`、`arenaIndoor`、`arenaShell`、`arenaLayer`、`site.base`、`site.nav`、`site.hs`、`site.js`、`site.xy`、`site.signs`、`site.facade`）的外部仓库副本不存在，只从同源 `data/` 读取（场馆内景与外壳首次进馆时读取，`site.hs/js/xy` 走近细节时读取，`site.signs/facade` 为西园图集），缺失即报错。`static` 模式保持 `localFirst:true`、全程同源；`portable` / `offline` 不启用对冲。健康外部下载不触发同源包；外部被黑洞或限速时，最多多等约 3 秒后由同源包接管；若同源包本身缺失/损坏且两个外部源同时卡死，错误态约 19 秒出现（原外部优先实现约 92 秒）。所有候选都必须通过大小和 SHA-256 校验才会被采用或写入缓存。当前未注册 Service Worker，已安装的 PWA 在断网后不能重新打开页面；离线请用 `wushan-ride.zip` 或 `dist/static`。细节与已知边界见 [`复建.md`](复建.md) 的「首载与回退」。

## 自己动手

| 想改什么 | 改哪里 |
| --- | --- |
| 默认起点、季节、光照和分享域名 | [customize.json](source/web/customize.json) |
| 封面、影集、说明 | [direct.html](source/web/src/direct.html) · [folio.html](source/web/src/folio.html) · [scene.html](source/web/src/scene.html) |
| 骑行和镜头 | [骑行控制](source/web/src/ride.js) · [车身运动](source/web/src/bicycle.js) · [视角与日照](source/web/src/navigation.js) |
| 地形和渲染 | [地形采样](source/web/src/profile.js) · [路面](source/web/src/pavement.js) · [WebGL](source/web/src/gl.js) |
| 新楼起点与入口 | [地标](source/web/customize.json) · [步行接触](source/web/src/site-walk.js) · [单楼布局](../tools/site-geometry/layouts/) |
| 地图地标、彩蛋车 | [places.json](source/web/src/places.json) · [finds.json](source/web/src/finds.json) |

从早期骑行版迁移时，请把 `web/build.py` 换成 `web/pack.py`，把起点配置移到 `web/source/web/customize.json`。旧版 `paints` 已移除。新版 `bikes` 里的颜色用于界面标记，修改车身外观要[重新导出对应模型](复建.md#骑行动作与车辆)。

### 加一个骑行起点

**骑到你想推荐的位置，在里程旁点「分享此刻」。** 用[本地预览](CONTRIBUTING.md#第一次改网页)试骑，离线 HTML 会隐藏分享按钮。想邀人一起看一段路，把链接里从 `#here_` 开始的部分贴在 PR 或相关 Issue 里就够了。切勿粘贴带有账号或访问参数的完整网址。

以图书馆前为例，打开[本地示例](http://127.0.0.1:8000/#here_-4900_-510_355_0_555)。片段 `#here_-4900_-510_355_0_555` 里的五个数字对应下面这些值。

| 分享片段 | 写进 [customize.json](source/web/customize.json) 的值 |
| --- | --- |
| `-4900_-510_355` | `"position": [-490, -51, 355]`。前两项除以 10 得到东向、北向米数，第三项为从正北顺时针量的角度。355° 和原配置的 −5° 是同一朝向 |
| `0_555` | `"season": 0, "minutes": 555`，即春季上午 9 点 15 分。0 至 3 代表春夏秋冬。入库时间取 450 到 1380 之间最接近的 5 的倍数 |

图书馆已在列表中。要加自己的地点，按下面三步操作。

1. 在 `landmarks` 末尾复制一条相邻起点，换成自己的坐标、季节和时间。填好显示名 `name` 和唯一的 `id`，可用小写字母、数字和连字符。保留已有 ID，`album` 留给四季影集。
2. `station` 取[地图地点](source/web/src/places.json)的 **id 减一**。图书馆的 id 是 7，填 6。`tilt` 控制初始俯仰角，先沿用相邻地点的值再试骑。
3. 重新运行 `python3 web/pack.py`，用 `http://127.0.0.1:8000/#新id` 测试起步、转向、刹车和复位。再打开一个旧链接，确认还能到原处。PR 附入口和截图，保留项目默认出发地。

修改 Blender 文件后，需要[重新导出网页网格](复建.md)才能看到变化。想单独维护玩法，也可以[参加作品展](../docs/showcase/README.md)。

### 分享此刻

在骑行中点分享，朋友打开链接、选择「骑行漫游」，就能从相同的校园位置、朝向、季节与时间出发。若落点被挡住，页面会尝试附近可骑的位置，必要时回到邻近地标。

链接以 `#here_` 开头，记录虚拟坐标、方向、季节和分钟，不包含真实定位、所骑车辆或彩蛋进度。按 R 回到分享落点。切换封面季节时，地址栏会改为对应的地标。无效分享链接回到默认出发地。

**部署自己的 Fork** 时，分享默认留在你自己的站点。主项目的 GitHub Pages 才会自动用五山短域名。想使用其他域名，请修改 [shareBase](source/web/customize.json)，填写能保留网址片段的 HTTPS 目录地址。留空使用当前目录。

在仓库根目录运行 `node web/source/web/tools/share_check.cjs` 可测链接解析和回退。若已安装 Node Playwright 和 Chromium，构建后运行 `node web/source/web/tools/share_landing_probe.cjs` 复测封面入口。

## 复测

`pack.py` 只负责构建，并校验清单里 74 份数据包、影片和影集文件的路径与 SHA-256，不运行浏览器或几何复测。`source/web/dist/static` 等目录要先由 `python3 web/pack.py` 生成。按改动范围选择下表中的检查。完整参数和数据核对步骤见 [复建.md](复建.md)，桥与上下车见 [test47/qa/README.md](test47/qa/README.md)，GPU 测试见 [gpu-tests/回归脚本.md](gpu-tests/回归脚本.md)。

| 范围 | 入口 | 需要 |
| --- | --- | --- |
| 分享解析与故障诊断 | 仓库根目录运行 `node web/source/web/tools/share_check.cjs` 和 `node web/qa/failure/helpers.test.cjs` | Node 22，无需装包 |
| 分享入口与失败重试 | 构建后运行 `node web/source/web/tools/share_landing_probe.cjs`、`node web/qa/failure/failure_ui.cjs` | Node Playwright、Chromium，后者还需 axe-core |
| 显存释放后重新进入 | 按[共建指南](CONTRIBUTING.md#第一次改网页)启动本地服务，另开终端运行 `python3 web/qa/failure/context_loss_b450m.py --url http://127.0.0.1:8000/` | Python Playwright、WebGL 2 Chromium |
| 门前铺地、湖桥、碰撞 | 在 `web/source/web` 下运行 `node tools/check_ground.cjs`、`node tools/check_bridges.cjs`、`node tools/check_contacts.cjs` | Node 18+ |
| 校道贴地、紫荆桥 | 在 `web/source/web` 下运行 `node tools/check_ride_surface.cjs --compare`、`node tools/check_zijing.cjs` | Node 18+ |
| 分区网格、立面、门前铺地 | 在 `web/source/web` 下运行 `node tools/check_districts.cjs`、`node tools/check_facade.cjs`、`node tools/check_aprons.cjs`；`python3 pack_districts.py <本地仓库>/src/districts --check`（命令会运行你指定的本地代码，请确认来源可信；需 Python 3.13） | Node 18+ |
| 细部高程、刚性楼栋 | 在 `web/source/web` 下运行 `node tools/check_detail.cjs tools/probes744.json.gz`；`check_rigid.cjs` 先按 [复建.md](复建.md) 下载上一版高程 | Node 18+ |
| 封面、深链接、触屏、碰撞、上下车 | 在仓库根目录运行 `python3 web/cover_qa.py`、`python3 web/routes_qa.py`、`python3 web/screen_qa.py`（加 `offline` 参数测离线资源）、`python3 web/collision_qa.py checks`、`python3 web/test47/qa/boarding.py` | Python Playwright、WebGL 2 Chromium，并设置 `TEST_BROWSER` |
| 日照、灯光、动作、彩蛋车 | 在仓库根目录运行 `python3 web/solar-tests/check_daylight.py --map`、`python3 web/gpu-tests/regression.py`、`python3 web/gpu-tests/motion-regression.py`；`cd web && python3 testfleet.py landscape`、`python3 secret_qa.py mini` | 同上；后两条按 `复建.md` 准备 |
| 界面与移动端 | 在仓库根目录运行 `python3 web/ui_qa.py static library`、`python3 web/ui_qa.py landscape`、`python3 web/ui_qa.py mini`、`python3 web/ui_qa.py mobile` | 同上 |
| 综合体育馆入馆路线 | 改到 arena 文件时 CI 另跑 `walk-campus-check.mjs`、`check-arena-layer.mjs` 和打包一致性检查；本机复测运行 `node tools/arena/walk-campus-check.mjs`（只需 Node）、`node tools/arena/walk-check.mjs` 和 `node tools/arena/test-arena.mjs` | 后两条需 Node Playwright、Chromium，见 [tools/arena](../tools/arena/USAGE.md) |
| 站点几何与步行（西园、教三、华山、北馆） | 网页检查的 `web-static` 总会运行 `node tools/site-geometry/check.cjs`（55 条路线）和 `node tools/site-geometry/portal.cjs`（北门/门洞）；改到 `tools/site-geometry/**`（文档除外）、`web/source/web/site-*`、`web/source/web/src/site-walk.js`、`web/source/web/tools/check_contacts.cjs` 会确保触发；只改单楼来源（如 `models/xiyuan/**`）不触发，替换 `site-*` 后再复测；本机可单独运行它们 | 真实 WebGL 旅程用 `python3 tools/site-geometry/browser.py --trace`（Python Playwright、WebGL 2 Chromium）；布局重算需 Blender/NumPy/Shapely，见 [tools/site-geometry/README.md](../tools/site-geometry/README.md) |
| 首载、回退与缓存 | 在 `web/` 下运行 `python3 load_qa.py`（快速门禁：github 健康/卡顿/失败/本地损坏/缓存、static、portable、offline、tune/缩略图/yellow/场馆包/站点懒包）；加 `--full` 测本地与双 CDN 同时卡死的错误路径，加 `--live` 加测真实网络。4 核软件渲染下列表默认约 2–3 分钟、`--full` 约 3–8 分钟，超时建议 ≥600 s | Python Playwright、WebGL 2 Chromium；先运行 `python3 pack.py` |

提交前可在仓库根目录运行 `python3 web/qa/check_build.py` 检查构建产物（含离线单文件 ≤ 100,000,000 字节的体积预算；旧 `arena/build.py` 的 100 MB 上限随合入收回，当前约 87.5 MB）。Python 浏览器脚本需要 Python Playwright 与支持 WebGL 2 的 Chromium。入口页的测试优先使用 `TEST_BROWSER`，其次使用 Playwright 安装的 Chromium，最后查找系统浏览器。`QA_OUT` 可指定截图与日志目录。

Node 的浏览器测试单独安装依赖。下面的命令在仓库根目录运行，用临时目录存依赖，适用于 macOS 和 Linux。

```sh
qa_dir="$(mktemp -d)"
npm install --prefix "$qa_dir" --no-save --ignore-scripts playwright@1.65.2 axe-core@4.11.0
"$qa_dir/node_modules/.bin/playwright" install chromium
export NODE_PATH="$qa_dir/node_modules"
node web/source/web/tools/share_landing_probe.cjs
node web/qa/failure/failure_ui.cjs
```

[Web QA](../.github/workflows/web-qa.yml) 会在网页、分区和相关工具变动时，检查四种页面的打包结果、网格、碰撞和入口页。真实设备的帧率、触控手感和近景观感仍需人工复核。

## 资料与署名

本目录的网页客户端、构建与复测脚本采用 [MIT](LICENSE-MIT)，生成的 HTML 内嵌版权声明。仓库内的建模脚本请按[各自许可](../README.md#使用与商用)使用。模型、配乐、标识与第三方素材另行署名。

中文标题使用 Iansui 字体（[SIL Open Font License 1.1](source/web/OFL-Iansui.txt)）。配乐《过湖的风》为本地合成器乐。项目由社区独立重建，校名题字权利归原权利人。

综合体育馆模块使用 [three.js](https://threejs.org/)（MIT，许可文本见 [`source/web/three-LICENSE.txt`](source/web/three-LICENSE.txt)）。模块内各文件沿用原有的 SPDX 标识，其中部分文件为 GPL-3.0-only，生成的 HTML 内嵌相应的许可文本。

- 地图数据 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)，[ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/)。补充建筑数据来自 Shi 等的 East Asian Buildings（[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）和 [Overture Maps](https://overturemaps.org/)。网页对数据做了局部坐标转换与简化。
- 地形参考 Copernicus DEM 和校道资料，结合 [GEDTM30 v1.1](https://zenodo.org/records/15689805)（Yufeng Ho、Tom Hengl，OpenGeoHub，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）重采样并修正。高差是模型估计，2 米网格不表示测绘精度，不能用于现场导航。
- Produced using Copernicus WorldDEM-30 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018 provided under COPERNICUS by the European Union and ESA. All rights reserved.
- 天空与材质取自 [Poly Haven](https://polyhaven.com/license)（CC0，含 grass_ground、asphalt_02、Chinese Hackberry Bark、Kloofendal 38d、Qwantani Late Afternoon）；环境人物参考 [Mint](https://mint.gg/free-3d-models/collection/casual-people)（CC0）。
- 其余模型与素材署名见[车模来源](../models/README.md)、[地形数据来源](../src/campus/terrain74/CREDITS.md)和[复建指南](../docs/REBUILD.md)。第三方素材沿用各自许可，再分发前请分别核对来源。
