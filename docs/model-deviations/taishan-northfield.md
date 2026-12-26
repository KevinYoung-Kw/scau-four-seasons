# 泰山 · 东区运动场北侧装配与偏差

[Fnw-quqi 的投稿 #59](https://github.com/KevinYoung-Kw/scau-four-seasons/pull/59) 提供 [TS-013 独立 Blender 源码](../../src/districts/taishan/northfield/README.md) 和 [共享场地层](../../src/campus/fields.py)。投稿说明列出了 7 张照片和 169 秒步行视频。下面的尺寸以作者模型及游戏实装为准，缺少现场测绘的部分沿用投稿的估算。场地、跑道和外围墙采用仓库内 [地理底图](../../src/campus/terrain74/inputs/geo/base.json) 中的 865195423、865195424 和 865195428 至 865195430。© [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)（ODbL 1.0）。

从[东区运动场北侧地图包](../../engine/content/packs/campus.northfield.json)的「健身带」出发，向北穿过西南网门即到北篮球场。另有「大屏」入口。场地沿用同一校园和角色。大屏处于息屏状态，管理牌保留投稿的留白条。器械、篮架提供接触和遮挡，未另设动作、比赛或计分。

## 装配取舍

- **坐标与接缝**　保留米制和原始比例。Blender 的 (X, Y, Z) 转为游戏 (X, Z − 6.095, −Y)，模型局部原点对应游戏 (618, 0, 265)。按原跑道顶面 6.475 m 和当前游戏完成面 0.38 m 对齐。北侧旧球场基底局部过高，仅下降 469 个地面采样点，并将混凝土垫层延至围网底。原有北坡继续为围墙、树根提供高程。
- **避免叠面**　撤下旧球场及设施 2,306 个可见三角面、旧六座篮架的 150 个碰撞面。旧跑道灰圈 592 面中已有 172 面由西看台 TS-008 接管，本层只接管余下的 420 面。灰蓝外圈外半径仍为 47.50 m，内沿向红跑道下方多搭接 20 cm 到 46.06 m，覆盖旧底图的网格取整和弦线误差。精模未加载时保留原背景。
- **表面与通行**　沿用 352 个永久设施网格，加上共享球场、篮架、灯杆与外圈，共 361 条物件记录、84,363 个三角面，按材质合为 10 组。保留线性颜色、不同粗糙度和程序化纹理。7 片围网用原米制 UV 表现 68 mm 菱格和 5.5 mm 金属丝。网门按原开度留出通道，排水沟使用连续承重面，避免车轮卡进细缝。四根大屏支柱分别碰撞，柱间可通行。
- **远景稳定性**　蓝色底胶、红色禁区和白线以原轮廓裁成单层，同在 0.363 m，三场共用连续支撑面。门区砖地、健身带与斜排水沟按边界扣除覆盖处。只有 `northfield_track` 标为 `keepSurface`，在视锥内保留 5,978 个三角面，避免按面积删掉细标线后露出底土。检查时垂直俯视 (632.5, 112.6, 249.4) 和 (616, 99.3, 271)，每帧将镜头抬高 5 mm，以 74 m 和 61 m 固定画宽观察罚球弧、西南门和排水沟。
- **植栽**　作者标注的 224 个树木代理网格只用于审阅。运行时以原 28 个位置接入四季树，按树池、泥地和坡面取根高，刷白 1.15 m。按中距离阔叶树包围盒换算，基础冠幅约 4.69 m、高约 5.56 m，沿用原有 0.88 到 1.09 倍变体。地图树木通道填冠半径，近远景叶片的边界会随细节级别略变。
- **来源**　[分区目录](../../engine/content/authoring/districts/index.json) 中的 `taishan-northfield` 指向对象、面段和源文件摘要。可按 `northfield` 查找「运动场大屏支柱」「银色顶横档」等具体节点。模型和接触层分别为 `public/models/northfield.glb.gz`、`public/campus/northfield.bin.gz`。

## 增量复建与核验

从 `engine/` 执行。复建环境使用 Blender 5.2.2 LTS、Python 3.13、NumPy 2.5.5、SciPy 1.18.1、Shapely 2.2.0、Pillow 13.0.0。Blender 进程读取本仓库的源码。首次接入其他投稿前请单独审阅源码。

~~~sh
d=scripts/inspection/northfield
out=$(mktemp -d)
node --import tsx "$d/survey.ts" "$out/survey.json"
blender --factory-startup -b --disable-autoexec -t 4 --python-exit-code 1 \
  -P "$d/extract.py" -- "$out/survey.json" "$out/mesh.json.gz"
python3 -B "$d/install.py" "$out/survey.json" "$out/mesh.json.gz"
node --import tsx --test tests/map-northfield.test.ts tests/district-paths.test.ts tests/roots.test.ts
python3 -B scripts/inspection/sitefit/trial.py "$out/region" --asset northfield
~~~

`install.py` 默认逐字节对照本次复建和现有文件。确认源文件改动后，加 `--install` 写入本场地和公共索引中的对应条目，复跑不带参数的命令做对照。底图、道路或作者源码变化后需重新采样和导出。区域试烘仅用于检查，整合其他区域后再统一更新全校航拍、分区索引与正式发布包。
