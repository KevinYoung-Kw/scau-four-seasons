# 东门与华山西门

东门沿用汇景北门的三个旅行点，新增[林下停车场](../../docs/model-deviations/east-gate.md)。输入「东门」「东校门」或「汇景北门」可抵达原来的校外侧。西门可以前往校外、花池或校内。两个校门都可以步行、召车和驶入开放车道。东门值班室可隔窗看见桌椅、灯具和电脑，门扇关闭。室内取景使用自由镜头。

## 作者与资料

校门来自 FeiYi-od 的 [scau-four-seasons #27](https://github.com/KevinYoung-Kw/scau-four-seasons/pull/27)，采用 [ca5112f 的模型与说明](https://github.com/KevinYoung-Kw/scau-four-seasons/tree/ca5112f3d17bb58d0e5253da77e0744d63143694/models/wushan_gates)。东门广场沿用原有 taishan-huijinggate 工程，保留原物件身份和来源摘要。脚本、原件、底本的 SHA-256 记录在 [pins.json](../scripts/inspection/gates/pins.json)。

上游生成脚本采用 GPL-3.0-only。标识和参考资料权利归原权利人。地图数据 © [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)，ODbL 1.0。照片和卫星图仅供上游建模参考。尺寸为外观推估，门禁、室内布置及灯具不代表实际设施。复建使用 Blender 5.2.2、关闭自动执行和本机思源黑体，保留原作文字及字形网格。竖排「华南农业大学」约高 4.44 米，花池「西门」约宽 1.23 米、高 0.59 米。原工程、原导出、字库和参考图均留在本地。引擎使用经坐标校正、重组、合批和接地的派生网格。

## 落点与碰撞

按原作 JSON 取入口车道中心，局部 +Y 入校，+X 向右。水平面旋转后将北向换为引擎的负 Z。维持实际校园的道路、地形、路灯和邻近建筑。没有导入独立样片中的道路、远景体块、车辆或灯光。

| 入口 | 引擎 X、Z（米） | 原作绕 Z 旋转 | 地面处理 |
| --- | --- | --- | --- |
| 东门 | 955.423, 699.962 | −1.327406° | 值班室基准 −7.715 米，台基顶 −7.584 米。雨棚和门禁跟随 4.2% 至 4.6% 纵坡和局部 2.9% 横坡。 |
| 西门 | −1258.885, −664.865 | −150.356732° | 校名柱基准 −1.545 米，花池 −1.855 米。侧墙按 6.5% 纵坡抬升，31.8 米范围高差约 2.07 米。 |

**东门**与旧 TS-011 汇景北门的校道、广场和门卫位置重合。保留原站点、地砖、树池、路牌和红砂岩景墙碑等 56 件，撤下旧门岗和门禁等 90 件。按原物件范围回查碰撞三角形，在厘米量化允许的 5.1 毫米误差内逐面匹配，保留 2,784 面并移除旧设施的 1,519 面。新岗亭窄于原预留孔，沿铺地原边圈和原顶点补齐 63.27 平方米缺口，同步补碰撞。两扇关闭的侧门原本高出坡面约 32 至 55 厘米，就地补两级及三级踏步。

当前东门使用 FeiYi-od 的 [#57](https://github.com/KevinYoung-Kw/scau-four-seasons/pull/57)，在 [#32](https://github.com/KevinYoung-Kw/scau-four-seasons/pull/32) 基础上更新门区、非机动车抬杆、取餐点和林下停车位。入口保留原广场与树池。当前核心 148,614 面，合并后 347,044 面、9 批绘制，压缩后 4,276,975 字节。[来源与底本摘要](../scripts/inspection/gates/arrival.json)

保留 53 个原始枢轴、9 个控制值和控制件到部件的索引。构建时在原坐标系中打开人行及单车闸翼，双向车杆绕原轴抬升 88.5°。伸缩门按导出轴心校验并折叠，门房关闭。碰撞体按这套固定姿态生成，游玩时暂无开关动画。为避开旧行车线，中间道闸岛和杆件整体向右平移 1.68 米，固定接收柱留在原处。

**西门**距旧校道 871201136 的导航端点约 65 米。地表、沥青和沿道路灯实际延伸到原作落点。沿现有坡面采样，从端点串到门外约 77 米，只补可行走路径。HS-073 指值班室，维持原登记。新增西门独立站点、接触层及三个旅行点。折线砖屏使用实孔碰撞，铁栏、树池和校名柱按各自轮廓阻挡。

保留西门核心 202,936 面。另取西门近景树木、竹园和地被，提取 480 个实例，细叶使用内嵌透明裁剪纹理。西门共 253,939 个独立面，展开 320,995 面，16 批，压缩后 2,809,362 字节。两处沿用既有分区按需加载。GLB、物件页与接触页随同一版引擎交付，避免同时挂载旧东门。

## 离线复核

当前东门请使用 [#57 复核步骤](../../docs/model-deviations/east-gate.md#复核)，包括停车区、场景接缝、材质与灯光。西门和东门共七个旅行点。

## 旧版底本复建

以下记录用于回看 #27 和 #32 当时的装配，在对应历史版本中执行。

先安装华山路网与树根修正。准备一份校门接入前的纯底本，另备经审查、隔离复建且摘要匹配的本地导出目录。转换器不执行上游脚本。Python 需 NumPy、SciPy、Shapely 2.1 及 Pillow。脚本从 `engine/` 目录运行。

```sh
mkdir -p local/gates/base
git archive d4d00cb7^ -- public/campus/taishan.bin.gz public/models/huijinggate.glb.gz \
  content/authoring/districts/taishan-huijinggate.json.gz | tar -xf - -C local/gates/base
python3 -B scripts/inspection/gates/install.py "$GATE_EXPORTS" local/gates/base --check
node --import tsx --test tests/map-gates.test.ts tests/map-models.test.ts tests/map-district-catalog.test.ts
QA_OUT=local/gates/paths node --import tsx scripts/qa/district-paths.ts huijinggate westgate
```

去掉 `--check` 可重建派生件。校门测试覆盖原字样、接触、闸道实走、六个位置旅行、召车和实际驾驶。参考回放东门 80.72 米，西门 247.41 米，两条路线均全程着地。

合并含其他地区的分支时，保留目标分支的 `content/campus/atlas.json` 和 `content/authoring/districts/index.json`。在校门资源和脚本已落盘后执行下列命令。它只替换东门相关行并新增西门，检查底图、路基及派生件摘要，遇到独立地区修订会停止。其他分区不需要重新烘焙。

```sh
python3 -B scripts/inspection/gates/merge.py "$GATE_COMMIT"
python3 -B scripts/inspection/gates/merge.py "$GATE_COMMIT" --check
```

合并分区回归计数时，站点加 1、地区旅行点加 3、物件加 691、实例加 480、独立面加 303,156、展开面加 370,212。保留目标分支已有分区、锚点和取样。
