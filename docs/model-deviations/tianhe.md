# 燕山 · 天河区国家档案馆

采用 Qiongkura 的 [#38 投稿](https://github.com/KevinYoung-Kw/scau-wushan/pull/38)。[建模依据与原始取舍](../../src/districts/yanshan/tianhe_archives/README.md)和[原始修订记录](../../src/districts/yanshan/tianhe_archives/review.md)随源码保留。引擎的[实体与路线](../../engine/content/packs/campus.tianhe.json)以 `district.tianhe` 为前缀。紫薇路和查阅大厅仍用 `arrival`、`lobby`。二楼史实展保留 `gallery`，红棉美术展与家风展分别用 `kapok` 和 `family`。校史馆与华农档案馆的原有绑定保持不变。

## 定位与不确定性

[天河区档案馆联系方式](https://www.thnet.gov.cn/gzjg/qw/dag/lxfs/)列出华农紫薇路 1 号。[规划验收公示](https://ghzyj.gz.gov.cn/ywpd/cxgh/ghxkgsgb/phgbnew/gbt/content/post_8536961.html)对应建设项目。方向和比例来自作者对该总图的[道路描线](../../src/districts/yanshan/tianhe_archives/roads.py)。底图采用[燕山轮廓表](../progress/districts/footprints.csv)中标作「配套用房」的 YS-019，轮廓号 1147537340。YS-019 是原图的轮廓编号。原调查的未配名记录保留。

- [定位脚本](../../engine/scripts/inspection/tianhe/lot.py)用两条长边平均方向和后墙中点配准。旧轮廓约 58.46 × 27.07 米，投稿中心体约 41 × 26.45 米，连两翼主体约 56.55 米宽。正门朝南。坐标原点距旧地块中心约 7 毫米，这是计算差值，不代表测绘精度。
- 在[原始路网](../../src/campus/terrain74/inputs/geo/base.json)核对建筑南侧道路 188246618 和西侧弯道 613986258。模型原点距南路中心线约 57.47 米，距西路约 43.8 米。作者底图上南路中心约在第 1082 像素行，按比例距原点约 63.35 米，两版约差 5.9 米。采用校园现有道路，把差值留在院前接坡。两套底图的西侧弯道也有出入。没有用独立场景的道路、背景楼或植栽覆盖全校。
- 高程按游戏中南侧地形适配。旧地块基面约为 −5.66 米，安装基面抬高约 2.24 米，首层脚下为 −2.805 米，二层为 2.70 米，院门为 −1.47 米。后墙和翼楼下方补挡土石墙。按下式将投稿局部坐标（东、北、上）换算为引擎坐标，单位均为米。

```text
X = −522.91928 + 0.99948715 u + 0.03202245 v
Y = −3.42000 + h
Z = −580.16928 + 0.03202245 u − 0.99948715 v
```

## 游戏中的取舍

| 部位 | 处理与复核 |
| --- | --- |
| 旧地块 | 按归属撤掉主体、屋面及对应碰撞。[门阶脚本](../../engine/scripts/inspection/tianhe/entrances.py)另核入口表第 617 到 620 行，匹配整块台阶和支座各顶点，并逐三角形核对地面碰撞。共撤 1,717 个显示三角面、300 个显式接触面及旧屋面组件。 |
| 院门和台阶 | 保留岗亭和主门，收拢伸缩门、推开内层茶色门扇。院前地砖顺坡衔接紫薇路，避开接坡与外墙的 10 株原树移至邻近草地，分别核对树根。四级台阶和两侧坡道可步行。 |
| 一、二楼 | 保留读者终端、书架和 33 级楼梯。二楼沿用投稿的同一展厅。首次步行进馆默认看到粤港抗战史实展。在地图选择另一个展览的旅行点，会同时切换展墙、文字和碰撞，选择随存档保留。家风展的实际厅号未经核实。 |
| 九楼 | 报告厅、座排、舞台和铭字只保留在作者源工程，游戏不加载相关网格、碰撞和旅行点。此前在报告厅内保存的步行进度重新载入时会落在一楼查阅大厅。 |
| 座位 | 24 张查阅椅按原坐垫顶点提取。西侧 8 张等候椅原前后净距约 0.19 米，原位各转 90°，面向中间过道。等候座接触点前移约 10 厘米留出靠背空间。两个工作人员座位不开放。 |
| 铺地 | [补充材质脚本](../../engine/scripts/inspection/tianhe/tilework.py)按投稿网格生成一米见方的大理石和灰地砖、80 × 60 厘米的院砖及楼梯石纹。保留每块砖的面序，将室内 4 毫米、院内 3 毫米的砖缝移入纹理，远景用多级纹理过滤。石纹按踏面与立面分别投影。接坡向人行道补 26 毫米高差的斜边，原路面和碰撞高度不变。纹理和接坡均为游戏适配。 |
| 加载 | 原始 GLB 为 49,411,352 字节。游戏保留内嵌砖纹和颗粒纹理，模型共 38 批、601,588 个三角面，压缩后 8,512,739 字节。三套展陈分批，运行时只显示当前一套。展厅按相机距离剔除。仅外墙馆名批次标注 `siteZone=sign` 和 `keepGlyphs=true`，远处仍保留细笔画。 |

## 展陈切换与复核

原稿的 [打包脚本](../../src/districts/yanshan/tianhe_archives/pack_scene.py) 把 EX26 和 EXF 的父节点缩放设为零，以便默认只看 EX25。原引擎导入器也跳过了这两组和九楼。现在导入器先核验 GLB 指纹，再在内存中恢复两组缩放，保留原文件与节点来源。

`layout.tianhe.0`、`.1`、`.2` 依次对应史实、红棉、家风。给旅行点与固定碰撞实体相同的标签，并在相应 glTF 节点的 `extras.layout` 中写入完整标签。共享楼板、柱子和楼梯不带标签。复用这套机制时，旅行落点应在所有布展中都留出站立空间。检查换展、读档和返回旧展后非活动墙体是否消失。

## 独立复建与验证

在仓库根目录执行，使用空的临时目录。复核环境为 Blender 5.2.2 LTS、Python 3.14、NumPy 2.5、SciPy 1.18、Shapely 2.2、Pillow 12.3 和 Node.js 22。字体只在本机用于生成几何。换字体或导出器可能改变面序，需核对输入后再更新脚本中的原始 GLB 指纹。补充纹理由固定种子生成，JPEG 编码器版本不同可能造成成品的字节差异。

```sh
mkdir -p engine/local
job="$(mktemp -d "$PWD/engine/local/tianhe.XXXXXXXX")"
cp -R src/districts/yanshan/tianhe_archives "$job/build"
SCAU_CJK_FONT='/System/Library/Fonts/STHeiti Medium.ttc' blender -b --factory-startup --disable-autoexec -t 8 --python-exit-code 1 -P "$job/build/build.py"
python3 -B "$job/build/check.py"
cd engine
python3 -I -B scripts/inspection/tianhe/build.py "$job/build/Tianhe.glb"
npm run typecheck
node --import tsx --test tests/tianhe.test.ts tests/transfers.test.ts tests/partitions.test.ts tests/map-models.test.ts tests/map-district-catalog.test.ts tests/roots.test.ts
```

导入默认只比较产物。核实新输入和坐标后可加 `--install` 重新生成。运行 `npm run dev` 后在另一个终端进入 `engine`，依次执行以下命令。脚本只访问本地预览，在 `local/` 保存玩家相机截图、触屏界面、坐席事件及坐标。可用 `WUSHAN_URL` 指定本地端口。

```sh
node scripts/inspection/tianhe/visit.mjs
MOBILE=1 node scripts/inspection/tianhe/visit.mjs
```
