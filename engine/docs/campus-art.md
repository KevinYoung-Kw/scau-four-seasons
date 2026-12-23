<!-- SPDX-License-Identifier: MIT -->
# 五山校园美术库

[复用校园树木](trees.md) · 共用树种、树根和独立庭树换版

[给 Blender 建筑接上灯光](practical-lighting.md) · 灯具来源、编译和分区卸载

拿到一个楼名、一块铺装、一个落脚碰撞编号或一个文件 ID，都可以从这里开始。图册、命令行和原型提取共用已装配的地图和来源记录。所有命令从引擎根目录执行。先用 `npm ci` 安装锁定依赖。

[在线查找](https://kevinyoung-kw.github.io/scau-four-seasons/art/) · [华山东片原件](https://kevinyoung-kw.github.io/scau-four-seasons/art/#project.huashan.precinct) · [星湖桥装配](https://kevinyoung-kw.github.io/scau-four-seasons/art/#model.hsarch)

[构件图册与局部试烘焙](campus-components.md) 提供单件 GLB、Blender 集合、旧包复用和按差异重建的制作流程。先从下方查地点，再按构件键或原件 SHA 定位。工程登记数和可拖入的构件数分别统计。

## 先找已有资源

~~~sh
printf '%s\n' '{"schema":1,"asset":"qilin37"}' | node --import tsx scripts/agent.ts campus art
printf '%s\n' '{"schema":1,"query":"林风亭"}' | node --import tsx scripts/agent.ts campus art
printf '%s\n' '{"schema":1,"query":"surface.sitefit-qnsouth-floor.23.-15"}' | node --import tsx scripts/agent.ts campus art
printf '%s\n' '{"schema":1,"kind":"cover","shared":true}' | node --import tsx scripts/agent.ts campus art
printf '%s\n' '{"schema":1,"id":"path.stone","audit":true}' | node --import tsx scripts/agent.ts campus art
node scripts/art/inventory.mjs --with-sources --query south-linfeng
~~~

- `id` 精确选一项，例如 `model.linfeng`、`path.stone`。`asset` 查模型及与它关联的地面。`host` 查场景实体。`query` 在记录内容中查楼名、文件名、碰撞编号、文件 ID 和指纹。`shared` 按是否有多个使用记录筛选，同处摆放多次可能仍只有一条。
- `kind` 支持 `model`、`tree`、`cover`、`finish`、`apron`、`road`、`atlas`、`flight`。`limit` 默认 16，最大 128。续页保留之前的参数，把 `data.next` 作为 `cursor`。地图或条件变化时重新查第一页。
- `data.version` 是此次编译的世界版本。`audit:true` 校验整个校园的依赖与实际文件，`data.issues` 也覆盖筛选结果以外的条目。流程接入时检查 `ok`、`data.audited` 和 `data.issues`，不能只看进程退出码。核验通过仍需在变更位置检查形状、贴图、通行和来源。
- 例如查六一东看台用 `asset: "liuyi"`，查器材室用 `asset: "liuyistore"`，查共用的传送分区用 `kind: "flight"`、`host: "liuyi.kickoff"`。旧入口 `campus.liuyi` 仍可查到同一个分区。要找一把椅子或一扇窗，再用[静态模型共享库](../scripts/inspection/library/README.md)按资产加载网格，查实例和原型。要查地面高度、楼层和桥下空间，见[地物查询](map-ground.md)及[模型对照](map-models.md)。

## 导出离线图册

用本机 Chrome 或 Chromium。可通过 `CHROME_PATH` 指定可执行文件。使用全新的导出和检查目录，缓存目录可复用。图册无需联网，游戏也不会下载它。

~~~sh
out=local/campus-art-01
node --import tsx scripts/inspection/library/shelf.mjs "$out" local/campus-art-cache
node scripts/inspection/library/shelf-check.mjs "$out" "$out/proof"
~~~

图册有未登记、过期或缺失依赖时先从 `campus art` 的 `audit` 结果查原因，导出会在生成预览前中止。检查脚本逐条核对 HTML 内嵌索引、两份 JSON 和应有预览，三者应随同一版本更新。

打开 `五山校园美术库.html`。按 `/` 搜索，点素材查看来源、宿主、文件与指纹。可从启林南 37 栋进入门前地面，继续查看它与华山、西园共享的庭院石。详情里的「复制 Agent 查询」可直接作为 `campus art` 的标准输入。支持导出当前筛选或完整 JSON。

| 输出 | 收录内容 | 适用场景 |
| --- | --- | --- |
| 五山校园美术库.html | 真实模型、植物原型、地面组合、材质样片和传送图的离线预览，数据层保留文字记录 | 浏览选材与查来源 |
| 美术资源索引.json | 校园语义记录、制作配方、实际用途、文件引用、核验结果和版本 | 地图作者和 Agent 查询 |
| 全项目文件表.json | [文件盘点](art-inventory.md)加登记的创作资料，涵盖音频、角色、载具等运行资源 | 路径、署名线索与内容查重 |

三份输出是同一版的不同视图。校园关联文件已经包含在项目文件表中。语义 ID 可以跨多个文件，例如惠泽亭含近景细模。一个文件也可以被多个素材共用。模板和配方可能直接生成几何。图册中的棚拍预览只用于辨认，贴地、天气、投影和阴影以游戏为准。原始 `.blend` 保留在上游，目录只登记能确认的来源、导出记录和装配文件。

## 共建工程与装配版本

在共建仓 Git 副本的 `engine/` 中，可同时导出上游分区目录。独立引擎可把 `..` 换成共建仓根目录的绝对路径。单独导出运行图册时省略这两个选项。

~~~sh
out=local/campus-art-with-sources-01
node --test scripts/inspection/library/upstream.test.mjs
node --import tsx scripts/inspection/library/shelf.mjs "$out" local/campus-art-cache --districts=.. --web
node scripts/inspection/library/shelf-check.mjs "$out" "$out/proof" --districts
~~~

如果手边有上次的在线图册，在 `shelf.mjs` 命令末尾加 `--reuse-web=../../scau-pages/art`。只需复制其中的 `preview/` 目录，保留 `inputs.json`。工具对渲染程序和每个样品的实际输入一起计算指纹，再核对素材编号与图片 SHA-256。命中时沿用同一张图，减少不同显卡重复出图。任一输入改变、图片缺失或不匹配时，回到本机缓存和渲染流程。需要查看本机的独立出图时省略选项，指定新的缓存目录。

加上 `--web` 后，输出目录另有独立的 `web/`。整目录放到同一站点的 `art/` 即可，预览图按需读取，游戏启动不请求图册。给 Agent 核对版本和来源可直接读取[装配清单](https://kevinyoung-kw.github.io/scau-four-seasons/art/campus.json)、[工程索引](https://kevinyoung-kw.github.io/scau-four-seasons/art/projects.json)、[文件表](https://kevinyoung-kw.github.io/scau-four-seasons/art/files.json)。离线 HTML 内嵌图片，仍可单文件打开。

“共建工程”从指定仓库 `src/districts/` 下受 Git 跟踪的文件读取当前工作副本。只读脚本、数据、说明和参考图的指纹与登记信息，附图只选明确的本地渲染。跳过链接、隐藏、私有及待审目录。不会执行上游脚本、下载模型或把工程加入游戏。暂未跟踪的文件不会出现在目录里。分区和子工程分别计数，文件归入一个目录。

`共建工程索引.json` 记录稳定的相对路径、文件 ID、字节数、SHA-256、站点和关联依据。Agent 可读取 `projects[].matches`，通过 `id` 跳转到校园索引。按 `version` 核对运行图册，按 `fingerprint` 识别独立的工程更版。

| `via` | 可以确定 | 仍需核对 |
| --- | --- | --- |
| `sha256` | 来源页所记字节与文件一致 | 其余建模输入、导出姿态和实际显示 |
| `export` | 已登记的源模块、导出器与导出文件指纹相符 | 工程中其他原件各自是否装配、各自版本 |
| `site` | 站点编号相同 | 模型和绘制的具体版本 |
| `revision` | 明确路径的源文件与登记指纹不同 | 是否需要重新导出与装配 |
| 无关联 | 工程已收录 | 保留原件，核对来源后再关联 |

例如，广州市天河区国家档案馆的独立工程与华南农业大学档案馆分开。仅凭同名、缩略图或相近坐标无法判定两者相同。

## 铺装和草地怎样共用一张边界

华山东片的门厅、广场、桥面、西看台和湖岸使用[同一份面清单](../src/adapters/commonsDecks.json)。用[导出脚本](../scripts/inspection/sitefit/commons.py)从实际交付的模型取三角面。保留作者的拼花、砖缝、标线和底色，按面分类添加近处表面纹理，植被也用这些面筛去硬铺装内的草。新增建筑必须同时核对看得见的表面与脚下的碰撞，贴面本身不提供支撑。

在美术库查询条目的 `detail.surfaceFaces` 可查看各材质的三角面数，`detail.definition` 指向定义文件。模型换序后先重做清单，再检查门槛两侧、拼花边界、透水铺装和相邻草坪，勿把一整块包围盒都标成禁草区。复建与偏差见[华山东片](../../docs/model-deviations/huashan-east.md)。

## 一次修改沿哪些路径传递

| 修改 | 统一入口 | 派生数据 |
| --- | --- | --- |
| 建筑和室内 | 分区装配包、`content/authoring/<分区>/index.json` 和实际 GLB | 来源页、楼板表、近景细节、碰撞、航拍 |
| 乔木、地被、铺装 | [共用定义](../src/content/landscape-kit.json)，[造型](../src/view/botany/)，[贴面](../src/view/sitePaint.ts) | 尺寸、色板、近远几何、铺装纹理 |
| 楼前空地、花池和道路 | [道路与场地](map-roadbed.md)，`content/authoring/roads/` | 原有三角面、接触页、导航、种植位置 |
| 传送与远景 | [地图重建顺序](map-assembly.md)，`scripts/inspection/sitefit/` | 全景、近景分区和依赖清单 |

1. 从现有原型、来源页或制作脚本开始。复用树形时保留原树的身份和空间位置记录。相邻分区共享几何，按实际覆盖范围加载，最后一个使用方卸载才释放。材质间距以米为单位。
2. 保留源键、站点、许可、位置和指纹。相同站点、相同上游指纹的 Blender 调查页可以关联装配页。原始绘制索引仍由装配页提供。出现 `revision` 或 `unassigned` 需核对版本或补登记。不得从同名、近似位置或外观推断原件。
3. 相邻分区共用边界高度。道路覆盖限定到原块和面，保留其它楼层。脚下支撑、可见面和导航分别核验。增加接触层时，将来源、宿主和可查的接触页一起导出。教五外廊是保留多个高度的例子。
4. 基于实际装配版生成预览并审查 `issues`。图层或模型变化后重新计算覆盖范围和传送图依赖。等价文件复用已有内容。附上相关位置的同机位对照，写清补建和实测的区别。
5. 清理时先查文件引用、载入清单、旧存档、来源和既有分享链接。相同字节可以有不同用途。过期试跑目录移入有逐项校验的可恢复归档。新加入、待审、只有来源记录、尚未装配等状态都不能单独作为删除依据。

图册和查询是只读的。作者的修改仍从各自源目录进入版本控制，保留上游许可和贡献者信息。不要把生成的离线 HTML、缓存、账号文件或本机路径加入提交。
