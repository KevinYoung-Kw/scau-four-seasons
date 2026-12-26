# 五山模型对照

游戏使用自己的空间包。建模工作版按整校装配记录核对，更新这张索引不会替换运行时网格、接触面或存档。地图查询约定坐标为米制东、上、南，Blender 点 (x, y, z) 转为 (x, z − 6.13, −y)。每条结果都保留两边的版本。

| 查什么 | 输入给 `npm run -s agent -- campus models` |
| --- | --- |
| 当前 39 组模型记录、32 条地点编号关联，分区与绑定总数 | `{"schema":1,"limit":100}` |
| 原调查表的主体，含已绑定实体、旧标签、补记和未匹配原因 | `{"schema":1,"layer":"survey","query":"东区实验楼"}` |
| 附属设施、别名或非独立主体 | `{"schema":1,"layer":"additional","id":"ZX-024"}` |
| R79 巡看机位回到同一处 | `{"schema":1,"frame":268}` |
| 按原件名称反查已安装模型及定位点 | `{"schema":1,"source":"档案楼"}` |
| 引擎中的建筑、别名、同址多个楼号和入口 | `{"schema":1,"layer":"plots","id":"205381523"}` |
| 足迹范围，包括独立楼翼、内院和洞 | `{"schema":1,"layer":"plots","around":{"center":"center-archives","radius":25}}` |

本版 39 组均已装入游戏，含 109 个定位点和 29,228 个构件。这个数字仅统计对照索引中的专题模型。核查后续尚未装配的原件可用 `{"schema":1,"gap":"not-exported"}`。编号可能共用，部分新模型也没有独立编号。核查时用 `installed`、`owner` 和 `glbSHA256` 确认实际版本。

`id` 精确匹配，对模型允许工作版标识、源键、地块地址或调查编号。每次最多 100 项，下一页原样回填 `next` 到 `cursor`。以地块查询距离时算到实际平面范围，其他层算到锚点。泰山 18 栋模型可用 `taishan-maker18` 定位。历史调查编号 TS-012 仍有 18/28 栋冲突，可用 `{"schema":1,"layer":"survey","id":"TS-012"}` 查证。该编号不能作为定位中心。

同一地块可以包含几种来源。先用 `models` 核实地块，向 `geometry` 传 `{"schema":1,"xz":[715.863,521.727]}` 或拾取到的 `hit` 查实际网格与支撑。用 `ground` 定位植栽、道路、水域，用 `parts` 查询场馆座椅、可搬物、门扇和未绑定原因，用 `context` 核实实体归属和能写入的包。进入哪一层要靠实机行走验证。对地块的 `modelFaces`、`contactFaces` 来自编译期普查，楼面数、入口数量及可达性都不能从中推算。

## 重建与信用

```sh
python3 scripts/inspection/reconstruction.py "$SCAU_REPO" "$R79/R79 装配记录.json" --check
node --import tsx --test tests/map-models.test.ts
```

测试直接读取 20 份压缩 GLB 和配套原件页，校验 54 个锚点、3,285 个源对象与 1,309,448 个三角面。每组另从固定世界坐标向下投射一条射线，检查命中高度和部件类型。命中只说明模型确实在该处，玩家可达性需要独立测试。

去掉 `--check` 重新生成。脚本从本地 Git 对象读取固定提交，核验装配记录、原调查表、机位与旧对象清单，源码仅解析常量。索引在 `content/authoring`，不会加入浏览器包。新批次应先确认原始调查 ID、坐标系、旧对象隐退、新旧机位与入口再更新。没有校园资料的独立世界仍可编译。

来源为 [KevinYoung-Kw / scau-wushan · R79](https://github.com/KevinYoung-Kw/scau-wushan/tree/5aaecd112ef3d753dd4d32399678cfb34f0198be/docs/progress/r79)，保留原工程中 Qiongkura、yc5991 等作者的署名与材料说明。部分地名及轮廓 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)，ODbL 1.0。见 [校园署名](../content/campus/CREDITS.md)。

## 查室内构件

`npm run -s agent -- campus components` 的输入为 JSON。按站点或源地址命中只解压对应的对象页，并校验长度和 SHA-256。位置为世界米制包围盒，距离为到包围盒的下界。地块邻近和对象名称不足以证明可以交互。下列输入均可直接使用。

```json
{"schema":1,"site":"TS-006","role":"seat","limit":48}
{"schema":1,"id":"taishan-eastlab.4a765c240e6dfd850ac0"}
{"schema":1,"role":"window","site":"center-archives"}
{"schema":1,"around":{"center":[780.669,14.3874,536.976],"radius":0.08}}
```

试装地图在 glTF node extras 的 `sourceIds` 存放按原始实例顺序排列的稳定 ID。将游戏 `wushan.pick(u,v).hits[0]` 原样放到 `hit` 可交叉定位。此处接受异版本的试装命中，用源 ID 与位置二次核对，不能据此修改实体。模型面不能提升权限。查询结果的 `source.packet` 和 `first` 指向原始 Blender 三角包，`template` 指向可复用母件。局部样片不会混入空间搜索。没有实际绑定的返回 `source-only`，绑定的座位仍需游戏控制器复测进出。场馆、车辆与其他模型继续用 `parts`。

## 找到可重新装配的房间

`models` 增加 `rooms` 层。给 `npm run -s agent -- campus models` 输入以下任一行。

```json
{"schema":1,"layer":"rooms","query":"423"}
{"schema":1,"layer":"rooms","id":"TS-025"}
{"schema":1,"layer":"rooms","query":"537 机房"}
{"schema":1,"layer":"plots","query":"西亚兴安"}
```

`rooms` 保存编辑原稿、对照机位、依赖和路线。机位使用原项目 XYZ，Z 向上。若资产记录提供专用 `frame`，按该记录转坐标。空间检索使用已确认的游戏地块轮廓，未定位的片段保留名称检索。图书馆、教四、东实等可按同一调查编号回到原文件。校内旧版图层中 `exterior-model` 仅表示已装外观。`plots` 在有结构图层时提供建筑构件、当前采样点的支撑高度和来源说明，查看具体入口仍须在入口附近测试。

`components` 可查 16 页共 12,289 条源对象记录，其中 1,398 件来自西亚兴安超市内装，另有中、英文门头两组字形。用 `{"schema":1,"id":"ts-shop-13.entrance.zh.3"}` 可定位「口」字的源面段及空间范围。12 个文字合批保留 [79 个原始标识](eastlab-signs.md)，查询 `{"schema":1,"site":"TS-006","role":"sign","query":"计算机室"}` 可以看到楼层导向和廊侧门牌。给它传 `{"schema":1,"site":"TS-025","role":"seat"}` 可查座位原件。对于合批后的超市，查询会先核验导出 GLB 的 SHA-256，再按原始实例号或原始面序和包围盒定位，拒收其他导出版本。试装的 `previewHost` 只在该预览模型安装后有效。独立地图不会自动加载创作目录。
