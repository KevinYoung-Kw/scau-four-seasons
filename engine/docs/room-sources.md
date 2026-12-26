# 找到可编辑的室内模型、机位和路线

从 `engine/` 目录查询。例如，从东实的调查编号找到四层 423 机房、到门口的分场和电梯上行镜头。

```sh
echo '{"schema":1,"layer":"rooms","id":"TS-006"}' | npm run -s agent -- campus models
echo '{"schema":1,"layer":"rooms","query":"536"}' | npm run -s agent -- campus models
echo '{"schema":1,"layer":"rooms","id":"TS-025"}' | npm run -s agent -- campus models
```

[共享目录](../content/authoring/rooms.json)收录 13 组来源、56 份 Blender 工程和 1 个脚本项目。其中 1 份旧工程已退回，仅留核对记录。175 个带位置和朝向的机位、30 条路线或动作检查均按来源版本分开计数。跨版本的同一段路可能重复出现。游戏中的实际安装、碰撞和通行另见[模型对照](map-models.md)。

## 复用顺序

1. 先按 `sites[].id` 选地点，查看 `rooms`、`coverage`、`extensions` 与 `gaps`。当前通过调查表中 9 个不同编号关联到 9 个地块。教四东圆厅、南翼共用 TS-001，205495146 是宿主范围，东圆厅的原始轮廓另为 205495143。缺少锚点的模型保留空关联。
2. `source` 指向首选编辑源，`assets` 依次列出可用源键。按键取根表 `assets[key]`。同一 `r60-master` 可由多个地点引用。按 `variantGroup` 选一种版本，按 `replaces` 替换前一版。检查 `priorObjects` 中的历史隐退记录，再决定当前底本要保留哪些对象。跳过 `excluded` 和 `status=rejected`。
3. 按 `views[].asset` 和 `index` 或 `field` 还原源机位。`eye` 与 `at` 用原工程 XYZ 米制，Z 向上，`lens` 单位为毫米。R60.1 的 `frame` 指旧总装巡看帧。早期机位早于地形高程修订，迁移时与所在房间一起对齐。局部模型先确认基准。泰山 13 栋脚本在 `frame` 中单列世界坐标换算。
4. 路线根据 `asset`、`field` 和 `evidence` 回查原始点列或验收记录。以东实为例，`cut-08` 为一镜上楼分场，`ride` 出自 R60.1 的 `接触记录/Rev.json`，第 1097 帧四楼平层，第 1899 帧到 21 号机。移入游戏前在目标版本复测地面、门槛、净空和碰撞。

## 版本与缺口

| 记录 | 适用范围 |
| --- | --- |
| R60.1 的 8 组 `assembled` | 只表示参加过该版本总装。由各分件 `meta.json`、`parts.json`、总装索引和走查记录交叉核对 126 个机位、12 段共 644.2584 米的路径。 |
| 数信 HS-028 | R61 五层扩展独立存在。536 和 537 为推定室号。两室各自编号 1 到 48，查询工位需包含机房组。 |
| 教五 QN-001 | R63C 接替 R62，A702 有 88 座、两条上楼路线和 8 条横穿检查。记录保留 3 处受阻间隙。 |
| 三角市 A03、华宏 H01 | `local` 仅有局部坐标。A03 在 SS-001 下的开间位置待核。H01 缺校园定位。三角市 R62 商业陈列已退回。 |
| 泰山 TS-025 | `standalone` 为原仓独立脚本。先由 `shop.build(m)` 装外壳，再用 `shop_interior.build(parent, source_dir)` 装西端约 11.2 米内景。复用同仓 S62.3 货架等组件，保留原署名和字形许可。历史装配说明记录 R74.4 的状态。R79 构件可按 `ts-shop-13` 回查。店面依据 2022 年资料，改造后外观待核。 |
| 启林北至华山 | `reference` 保留 R64 路线候选 31 段共 3101.44 米，起点相距 86.4 米。R66 有七处沿线标记与车辆，R69 有独立动作。未找到 R64 可编辑整段模型。 |

## 重建与核对

`CAMPUS_MODELS` 指向含 34、35、36 三个目录的建模资料根目录。`SCAU_REPO` 指向本地原仓，需含 [5aaecd1](https://github.com/KevinYoung-Kw/scau-wushan/tree/5aaecd112ef3d753dd4d32399678cfb34f0198be)。脚本只用 Python 标准库与 Git，省略 `--check` 可重新生成。仅做目录回归时只需第二条命令。

```sh
python3 scripts/inspection/room_sources.py --library "$CAMPUS_MODELS" --upstream "$SCAU_REPO" --check
python3 tests/room_sources_test.py -v
```

`files` 保存 49 份建模清单与验收记录的相对路径及 SHA-256。`upstreamFiles` 保存 25 个固定提交中的源文件校验值。脚本只读取小文件和 Blender 文件大小，不运行上游代码。来源为 `root=upstream` 的路径从原仓解析，其余从建模资料目录解析。11 个 `published` 别名仅供查找，发布清单中的大小全部与本地编辑源不同。不要拿发布清单的摘要校验本地工程。`reportedSha256` 来自上游验收记录。

部分地块、路线和节点 © [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)，按 ODbL 1.0 授权。见[校园署名](../content/campus/CREDITS.md)。
