# 五山校园模型检查

**先修重复生产错误的环节。** 一栋楼的外观、导出的站点、挖剪后的地面和运行时的碰撞是四份不同证据。一个人在画面里消失，可能是地面被裁穿，也可能是走过了碰撞清单里漏掉的墙。单独重建整校网格的代价高，而且不能纠正后者。

这轮冻结 `content/` 和 `public/`。完整校图作为待测对象。所有检查工具都向独立输出目录写文件。八处取景可以在离线 HTML 中回放、搜索、定位及导出 JSON。影片使用 9457b26 的键盘输入，取景接口和独立检查工具来自后续开发提交。曾在 9457b26 与 ff5015d 两次跑完整校图输入，超差路径、地点和样本数相同。

## 已核对的上游问题

| 实景 | 可复现的证据 | 建议处理位置 |
| --- | --- | --- |
| 西园三楼入口 | 键盘直行穿过 2.165 × 3.09 米的端墙，随后越出本层支撑区，落差约 4.74 米 | 上游 `models/xiyuan/architecture.js` 第 960 行有墙，`tools/site-geometry/layouts/xy.json` 的墙带缺这一段。让结构墙和可碰撞墙共享源对象及开口。保留回程梯上下空间。 |
| 岳洲路、田家炳体育馆西 | 第 140 个模拟步，脚位置约 [−122.22, 1.46, 247.54]。同色草坡在精细地形接入后，两侧共边相差最高 86.87 厘米。游戏包为 86.90 厘米 | `web/source/web/src/detail744.js` 与 `relief.js`。将粗网和局部精网约束到同一条三维边界。游戏包面地址为 0/−1/1、段 7、面 3 与 1608。 |
| 华山西南角、西园湖侧 | 有单体原件支持的台阶或铺装在整合时被裁去。若外地低于底板，向上生成的挡墙会退化 | `tools/site-geometry/layers.py` 第 141–149 行、`retire.py` 第 44 行。按实际外地形求交，对需要封边、保留架空、通行、排水的边逐类处理。 |
| 西园湖侧入口 | 同一机位命中 1/−19/−7 段 15 面 396 与 400，颜色不同但距离完全一致。底料与饰层同顶面，共约 0.51 平方米 | `models/xiyuan/architecture.js` 第 1585–1586 行。底料应止于饰层下表面。这一处不能解释全部露白。 |
| 泰山七栋、工程学院侧阶 | 实测通行与画面分层，存在上下面或陡坡，需要核实哪一层应该承重 | 先核对雨棚、门槛、路沿和坡脚。不要把相邻的高面直接合并成一层。 |

上游固定为 `d6991615be2ba2b407329827e34f15ae2f6de513`。在可用的三栋单体上重新导出，三个模型的 JSON 和 NPZ 与整合输入逐字节一致。再次组装出的六项网页产物与固定版本相同。完整 Blender 总装的 39,219 个对象中按包围盒筛选网格，复核三处建筑的 26 个代表断面。25 个横向断面保持开口，15 个从观察点穿过目标后仍能沿视线向内延伸水平距离 3 米。未以此推断未查楼栋。

## 数量如何读

- 62 个锚点、八个方向、步行和小蓝共 992 条输入。44,349 个可比较脚轮样本里有 347 个超过 25 厘米，涉及 22 个出发点、61 条输入。偏差取垂直静态支撑与渲染面之差。它们并非 347 处穿地。见 [行程检查](support-audit.md)。
- 1,587,200 个格点中只有 437,072 个单层点满足比较条件。926 个高差超过 25 厘米，按四邻接归为 551 组，十区都有候选。水岸、陡坡、分层、无对应地表等另计。该筛查无法证明任一楼层完全可走。
- 对上游网页原始导出、细分、标高、精细地形、旧站装配及游戏几何包分别检查。最终 2,737,920 条配对边中有 776 条端点高差严格超过 3 厘米。689 条与旧站相同平面端点、同色且同类。余下 87 条还需判别重分段、桥面、接触修正或量化。阈值按表中 0.01 毫米精度判定，恰好 30 毫米不计。仅比较两侧各一面、非竖直、端点按毫米对齐的边。色差、T 形边、跨材质和部分覆盖不在统计范围。
- 同一导出分组或运行时段内，对整数顶点完全相同、同绕向、同类单色不透明材质的三角面做循环等价匹配。9 组出现异色，2 组面积至少 0.005 平方米且有通道色差不小于 16。未查跨段、近似共面、仅局部相交。渲染器会作深度偏移，重面不保证肉眼闪烁。
- 沿三栋建筑的挖剪边，以不大于 12.5 厘米的间距测双向射线。符合可见下缘开口条件的估算长度为西园 36.85 米，华山 13.30 米。教三有 66.78 米缺足够证据，单独列作未观测。见 [周界核查](../scripts/inspection/perimeter/README.md)。
- 三种统计单位分别是输入路径、采样组和网格边。不可相加或据此推算建模完成度。

## 如何重跑

Node 22，Python 3.13，NumPy、Shapely，已执行 `npm ci`。命令均在 `engine/` 目录运行。全量追溯需要本地有上述固定修订的可信上游副本。仅核对脚轮、运行时面和截图不依赖上游仓库。新建输出目录以避免覆盖已有结果。

```sh
export OUT=local/inspection/run01
mkdir -p "$OUT"
node scripts/campus/decode.mjs ../scau-wushan --audit-pair "$OUT/pair"
python scripts/inspection/test_geometry.py
python scripts/inspection/shells.py "$OUT/pair" "$OUT/mesh"
python scripts/inspection/joins.py "$OUT/pair" "$OUT/mesh"
python -m unittest scripts.inspection.perimeter.test_perimeter
python -m scripts.inspection.perimeter --survey "$OUT/pair" --out "$OUT/perimeter"
QA_OUT="$OUT/tracks" node_modules/.bin/tsx scripts/qa/support-tracks.ts
QA_OUT="$OUT/tracks" node_modules/.bin/tsx scripts/qa/support-audit.ts
```

若已有完整的 Blender 总装，以下命令只读对象、材质和射线结果。

```sh
blender --background --factory-startup --disable-autoexec Full.blend --python-exit-code 1 --python scripts/inspection/confirm_blend.py -- "$OUT/perimeter/perimeter.json" "$OUT/assembly.json"
```

启动游戏服务后，用相同机位核对。默认访问本地 4187 端口，可设 `WUSHAN_URL`。加 `--clip 路径` 可以嵌入已经复核的原始键盘录像。

```sh
QA_OUT="$OUT/shots" node scripts/qa/witness.mjs
python scripts/inspection/atlas.py --survey "$OUT/pair" --geometry "$OUT/mesh" --joints "$OUT/mesh" --tracks "$OUT/tracks" --witness "$OUT/shots" --out "$OUT/output"
node scripts/qa/inspection.mjs "$OUT/output"
```

`scripts/inspection/review.json` 记录人工复核位置、预期角色位置、几何版本和来源。改版后应先查重现条件和来源再更新实例。若地图哈希改变，不可继续给新地图套用旧结论。工作台中的筛选或阈值只用于作者检查，不控制玩家。地图与图元索引沿用原许可及 OpenStreetMap 署名。

## 后续建模顺序

1. 建立统一的米制坐标和竖向基准。逐楼记录控制点、门槛、室外路面和首层相对地坪。约定每段交界由谁维护。高度来源分为实测、由几何推得和待确认。
2. 先在独立场景验证地形、道路、交叉口与一个多层入口。大地形负责连续坡地。路沿、梯级、回程梯、桥面、架空层、挡墙独立成实体。道路与建筑从同一条三维边界取点，任意精细层级必须保留这些点。
3. 让作者在 Blender 或同一份可编辑定义里标记结构面、可移动门、开口、装饰、地面层级和实体锚点。编译时生成显示面、简化碰撞、楼层连通和来源对照。可通行图供寻路参考，不能成为玩家和车的空气墙。
4. 合包按前后差异复检。全程脚轮支撑、穿面、相邻楼栋、分区边界、远近层级和反向通行都要重放。先修能同时影响多个站点的生成逻辑，最后处理单体细节。不用统一抬高地面或加隐藏挡板遮住异常。
