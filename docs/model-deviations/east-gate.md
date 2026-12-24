# 东门与林下停车场

[从东门入校](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#district.huijinggate.entry) · [直达停车场](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#district.huijinggate.parking)

## 来源与位置

采用 FeiYi-od 的 [#57 步行实拍修订](https://github.com/KevinYoung-Kw/scau-four-seasons/pull/57)，保留 [#32](https://github.com/KevinYoung-Kw/scau-four-seasons/pull/32) 和更早的 TS-011 的既有对象身份。地图上的东门也叫汇景北门。搜索“东门”仍到校外，搜索“东门停车场”到车位间的通道。

局部原点在引擎 X 955.423 米、Z 699.962 米，转角 −1.327406°。局部 +Y 入校，+X 向右。车位尺寸、数量与室内陈设为视频推估，不能作为现场测绘或实际停车指引。原始约束、材质、展示车辆和机位都在[作者工程](../../models/wushan_gates/README.md)。[来源摘要](../../engine/scripts/inspection/gates/arrival.json)包括代码、导出件和游戏底本。

## 进入游戏的部分

| 部位 | 处理与原因 |
| --- | --- |
| 门房、闸机、取餐架 | 导入核心 148,614 个三角面。保留 53 个关节及 9 个控制值。核对伸缩门当前轴心和实际滑移量，再计算全开姿态，防止把未折叠的模型横摆在可通车的道路上。两扇门房门保持关闭。门禁按固定姿态接入。 |
| 广场和出入口 | 沿用 TS-011 拼花地面、树池和石碑。重复覆盖平场会掩埋原人行道。新取餐柜、雨篷、花架和黄线按真实高差贴地。取餐架和提示牌向局部 −X 平移 1 米，避开树池。黄线在花岗岩框前截断。 |
| 行车线 | 中央道闸岛沿用已有 1.68 米平移。路中三组花槽随植株移到停车场尽端，保留 [#50](https://github.com/KevinYoung-Kw/scau-four-seasons/pull/50) 的双减速带。入口两根石桩连同刻槽从局部 Y 16.37、20.38 米移至 14.10、22.60 米，留下转弯空间。 |
| 林下停车场 | 两排各 13 格，单格约 2.95 × 5.65 米，入口宽 7.5 米。停车板、标线和 52 个轮挡共用坡度采样。保留 6 盏路灯，复用校园的照明系统。移栽的树沿用编号 3263、3264、15083。12 辆展示车保留在原稿选项中，游戏车位留给可驾驶载具。 |
| 旧进度 | 旧脚下没有障碍时保留平面位置。仅在已登记的东门固定碰撞体阻挡旧步行位置时，按固定顺序在半径 1.6 米内检查落脚、净空和手持物。新树沿用各自的邻近落脚点。正常移动不调用这套迁移逻辑。 |

完整东门分区含 399 个来源记录、347,044 个三角面、9 批绘制。GLB 压缩后 4,276,975 字节。停车场接入同一分区，进入附近才加载。东门首版有 47 组存档升级规则。后续补齐泰山快递站的步行导航时，增加了保留东门原有位置和状态的兼容规则。楼栋、树木和路网按现有校园版本接续，独立样片的背景、平面路网及示意建筑不重复装配。

## 复核

从项目根目录开始。参考环境为 Blender 5.2.2 LTS、STHeiti Medium、Node 22 和项目地形工具所用的 NumPy、SciPy、Shapely 2.1 及以上版本。使用本机有权使用的中文字体，设置 `WUSHAN_LABEL_FONT`。字体或导出器版本变化会改变二进制摘要。底本用公开历史，复建不需要私人工作目录。

```sh
set -eu
out=$(mktemp -d)
src=models/wushan_gates
base=d9937aa0c984b3df797febce46a13918d7d2dd5d
mkdir -p "$out/base"
git archive "$base" engine/content/authoring/districts/taishan-huijinggate.json.gz \
  engine/public/models/huijinggate.glb.gz engine/public/campus/taishan.bin.gz | tar -xf - -C "$out/base"
blender --factory-startup -b --disable-autoexec --python-exit-code 1 -P "$src/build.py" -- East "$out/view" --glb
blender --factory-startup -b --disable-autoexec --python-exit-code 1 -P "$src/verify.py" -- "$out/view" East
blender --factory-startup -b --disable-autoexec --python-exit-code 1 -P "$src/east_lot_test.py"
cd engine
g=scripts/inspection/gates
node --import tsx "$g/arrival.ts" "$out/grades.json"
python3 -B -I "$g/arrival.py" "$out/view" "$out/base/engine" "$out/grades.json"
python3 -B -I "$g/finishing.py"
node --import tsx --test tests/map-gates.test.ts tests/map-models.test.ts tests/map-district-catalog.test.ts tests/roots.test.ts tests/botany.test.ts
QA_OUT="$out/paths" node --import tsx scripts/qa/district-paths.ts huijinggate westgate
```

两步 Python 工具默认仅校验现有成品。重新装配时才依次传入 `--install`。如泰山区其他项目已更新，工具会中止覆写。此时需先对新底本核对保留区域的碰撞页、片区摘要和旧广场，随后复核旧进度、重建航拍与站点图。文档里的固定面数和字节数对应本次合入。
