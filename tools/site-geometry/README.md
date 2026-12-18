# 五山来信 · 建筑接入与通行复测

日常网页构建直接使用 `web/source/web/site-*`。只调整骑行起点时，改 [customize.json](../../web/source/web/customize.json) 并复测即可。以下流程用于复查楼体替换、重算接地和验证室内外行走。

## 一处地点改哪些文件

| 地点 | 网页链接 | 步行与配准 | 独立来源 |
| --- | --- | --- | --- |
| 西园饭堂 | `#xiyuan` | [xy.json](layouts/xy.json) | [Qiongkura · #15](../../models/xiyuan/) |
| 第三教学楼 | `#jiaosan` | [js.json](layouts/js.json) | [Qiongkura · #14](../../src/districts/history/jiaosan/) |
| 华山 12、13 栋 | `#huashan` | [hs.json](layouts/hs.json) | [Qiongkura · #13](../../src/districts/huashan/dorm_12_13/) |
| 综合体育馆 | `#arena-north`，原西北广场 `#arena` | [arena-outside.json](layouts/arena-outside.json) | [yc5991 · #7](../../src/campus/arena/indoor/) |

- 地图和目录使用同一份地标。`site` 对应建筑 ID，`position` 为车轮落点的校内 x、y 和以北为零的顺时针角度。`pin` 和 `overview` 可选，分别指定地图锚点与空中镜头。`replacesVisit` 复用旧目录的道路编号，例如教三保留原 9 号道路起点。
- 布局以单体局部米制坐标编写，`placement` 先缩放平面，再绕 Z 轴旋转指定弧度，最后平移。标高只加平移量。`spawns[0].at` 是步行脚底，`target` 是视线目标。切换目的地保留时间和季节，骑行时保留当前车辆、里程与灯光。
- `mask` 控制旧楼和植栽替换范围，`terrain` 是需要切开原地面的多边形。`floors` 保存楼板及洞口，`ramps` 表示楼梯支撑面，`walls` 用线段、厚度及上下界表达碰撞。`routes` 按局部坐标记录复测路径。手调数据一条一行，保留原 ID 可减少多人同时编辑的冲突。
- `retire.py` 在 R78 接地和门前铺装修正后按面号处理旧网格。教三避开 33,383 个车辆三角面，运行时保留三角面编号。西园东端向原地形接坡，华山东门在 34 厘米高差之间加一道踏步。体育馆保留原外景和室内包，`openArenaGallery` 调整外廊。北门开口和外廊通行属于游玩适配。
- 修改单楼时先核对脚下支撑、门洞、法线、树干和楼梯再导出。地理轮廓、配准误差和待核尺寸见各布局的 `notes` 与原单体说明。门、可进入范围与房间用途不能用作实地导航。

## 在仓库根目录复测

```sh
node tools/site-geometry/check.cjs
node tools/site-geometry/portal.cjs
node web/source/web/tools/check_contacts.cjs
python3 web/source/web/build_online.py --mode static
python3 tools/site-geometry/browser.py --trace
python3 tools/site-geometry/browser.py --map --trace --size 394 852
python3 tools/site-geometry/browser.py --trace --block
```

浏览器复测需要 Python Playwright 和支持 WebGL 2 的 Chromium，可用 `TEST_BROWSER` 指定程序。附加 `--out ../inspection` 保存截图和 JSON（示例写到仓库外的同级目录；要留在仓库内可改为 `--out inspection`，勿提交截图）。`--trace` 只在本机测试副本中接入真实的移动函数。`--block` 在本地模拟西园精细网格加载失败。实际站点可用 `--url https://wushan.kw-aigc.cn/ --map` 检查，自动关闭注入和资源模拟。

`check.cjs` 用两种步幅双向检查 55 条路线。`portal.cjs` 检查北门直进直出、斜向退出、两侧门框、门廊、外墙和上层通道。两者只依赖 Node 标准库，已由网页检查的 `web-static` 自动运行（只要触发网页检查就执行；改到本目录非文档、`site-*`、`site-walk.js` 或 `check_contacts.cjs` 会确保触发）。只改单楼来源（如 `models/xiyuan/**`、教三/华山脚本）本身不会触发网页检查，生成/替换 `site-*` 后再复测。浏览器再用实际的步行逻辑往返门口和楼内，包括中断跳跃、切换场馆、手动车辆下车和路线投影前的状态。运动客户端复测参见[场馆说明](../arena/USAGE.md)。

## 从单体模型重新生成网页数据

网页复建压缩包含已生成的建筑网格和两张 2048 像素的西园招牌图集。重算建筑数据使用完整仓库、三个独立 Blender 工程与固定版本的校园基础素材。按上表的独立来源分别生成华山、教三日光版和西园。每个输入保持单体原有坐标、集合、命名、材质和可见性。在新的工作目录中生成中间文件，不提交 `.blend`、`.npz`、测量缓存或渲染图。

本次使用 Blender 5.2.2 LTS、Node.js 22、Python 3.13、NumPy 2.3.4、Shapely 2.1.2。将 `../models` 换成独立模型实际目录。导出时保留材质和路径的大小写。

> **Blender 版本注意**：三个单楼来源（[西园](../../models/xiyuan/README.md)、[教三](../../src/districts/history/jiaosan/README.md)、[华山 12、13 栋](../../src/districts/huashan/dorm_12_13/README.md)）的 README 要求 **Blender 5.3.1** 复建/打开，而本目录 12-18 的导出/整合记录为 **5.2.2 LTS**。跨版本打开 5.3.1 工程后的网格、接地与 `site-*` 结果未做专门的版本一致性验证；重算前先确认 `.blend` 的来源/保存版本，按对应 README 准备 Blender，并在导出后核对 `check.cjs`/`portal.cjs` 与 `site-*` 摘要。

```sh
mkdir -p ../geometry/survey ../geometry/meshes ../geometry/out
node tools/site-geometry/survey.cjs ../geometry/survey
blender --factory-startup -b --disable-autoexec ../models/huashan-12-13.blend --python-exit-code 1 -P tools/site-geometry/extract.py -- hs ../geometry/meshes
blender --factory-startup -b --disable-autoexec ../models/jiaosan3-v16-day.blend --python-exit-code 1 -P tools/site-geometry/extract.py -- js ../geometry/meshes
blender --factory-startup -b --disable-autoexec ../models/Xiyuan-v11.blend --python-exit-code 1 -P tools/site-geometry/extract.py -- xy ../geometry/meshes
python3 tools/site-geometry/pack.py ../geometry/meshes ../geometry/survey --out ../geometry/out
```

`survey.cjs` 采集切换楼体之前的校内网格。`extract.py` 导出共享网格和实例矩阵，省略倒角，保留文字与招牌 UV。`layers.py` 生成 DS01 基础网格和近景网格。`frontage.py` 让西园前广场接上校道，`greenery.py` 从 [planting.json](planting.json) 重建植栽。`pack.py` 生成五个 `site-*.gz` 和 `site-assets.json`，两张 WebP 使用仓库中的固定版本。若更换图集，先核对新图集的 UV 和来源再重算摘要。

确认基准网格一致后，把生成的六个文件一起更新到 `web/source/web/` 并重跑复测。`build_online.py` 核对源网格与导出摘要，发现不一致会停止构建。工程保存顺序、字体、Blender 与压缩库版本可能改变二进制内容，应另行比较比例、楼层、门洞与进出路线。

代码许可见各文件头。三处单楼与综合体育馆保留原稿署名和资料说明。地图轮廓来自 © OpenStreetMap contributors，见 [ODbL](https://www.openstreetmap.org/copyright)。店招与灯箱涉及的权利和近似还原说明见[西园 NOTICE](../../models/xiyuan/NOTICE.txt)。
