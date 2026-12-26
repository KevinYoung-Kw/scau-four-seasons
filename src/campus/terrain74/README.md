# 在 Blender 里重建华南农业大学

[项目首页](../../../README.md) · [共建手册](../../../REFERENCE.md) · [小蓝骑行分场](../ride69/)

想改一处窗框，先试下面的单体示例。想从宁荫湖一路走上坡，再切到教学楼里，用整校构建。

## 先选你想改的部分

| 类别 | 直接下载 .blend |
| --- | --- |
| 单体示例 | [五号楼](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/Demo-five.blend) · [五号楼分层](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/Demo-five-layers.blend) · [综合体育馆](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/Demo-arena.blend) · [教四钟楼与圆厅](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/Demo-landmark.blend) · [宁荫湖单株荷花](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/Demo-lotus.blend) |
| 建筑和构件 | [五号楼构件拆解](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/Five-Hall-assembly.blend) · [洪泽湖惠泽亭](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/Huize-Pavilion.blend) · [教五前院与北廊桥](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/R62-Teaching-5.blend) · [教五 A702 自修室](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/R63-A702.blend) |
| 局部空间 | [三角市超市内装](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/R62-Market.blend) · [华宏局部](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/R63-h01.blend) · [A03 独立开间](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/R63-A03.blend) |
| 车辆 | [小蓝与骑手装配](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/R66-Bike-Rider.blend) · [小蓝与小黄转向](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/Bikes-Steering.blend) |

小文件下载后直接用 Blender 打开，建议使用 5.2.2 LTS。五号楼和第五教学楼是两处建筑。独立模型保留各自的编辑视角，部分场景需要通过集合追加到其他工程中。

## 只用代码打开第一个模型

安装 [Blender](https://www.blender.org/download/) 和 Python 3，在仓库根目录运行下面的命令。五份文件会保存在新建的 `examples/` 目录。

~~~sh
python3 src/export_examples.py
~~~

| 打开哪个文件 | 能改什么 |
| --- | --- |
| `five.blend` | 五号楼整楼 |
| `five-layers.blend` | 分层查看五号楼的构件 |
| `arena.blend` | 综合体育馆的游泳馆、竞赛馆、训练馆与树伞广场 |
| `landmark.blend` | 教四钟楼与圆厅 |
| `lotus.blend` | 宁荫湖单株荷花 |

只导出一份可以加 `--only five`。导出和构建命令都支持用 `--blender` 指定 Blender 可执行文件，用 `--out` 选择新的输出目录。

## 只建地形、校道和桥隧

![按 R74 同一套地形计算生成的五山地面研究模型](ground.png)

只想修一处坡度或桥头，就不用下载整校底本。使用 Python 3.13 和 Blender 5.2.2 LTS，在仓库根目录运行。以下命令采用 macOS 或 Linux 终端语法。

~~~sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r src/campus/terrain74/requirements.txt
python src/campus/terrain74/rebuild.py --ground-only
~~~

打开 **Wushan-ground/Wushan-ground.blend**。地形、校道、桥隧、水面分成四组，用颜色区分。入口沿用整校版的高程、道路和桥面计算。仓库中另含从底本提取的步行铺地、路灯、河段和门口数据。此模式不含建筑、树木、远山、表演和正式材质。

## 重建整校 R74

**当前快照为 R74 地形开发版，基准 J。** 这一版直接在可编辑的 R60.1 整校工程上重建地形和道路，再把建筑、树木、湖岸和镜头放回相应高度。底本里有四季、建筑内外、人物、动画和打包的贴图，Python 源码无法单独还原这些资产。

[查看 Release 和校验清单](https://github.com/KevinYoung-Kw/scau-wushan/releases/tag/blender-v1.0.0)。只想直接打开底本或骑行分场，也可以单独[下载 Blender 工程小工具](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/Download-Blender.zip)。

以下命令在仓库根目录执行。验证环境为 macOS、Blender 5.2.2 LTS、Python 3.13。建议预留 16 GB 磁盘空间，供分卷、底本、构建缓存和成品使用。

~~~sh
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r src/campus/terrain74/requirements.txt
python src/campus/terrain74/download.py
python src/campus/terrain74/rebuild.py
python src/campus/terrain74/compare.py Wushan-R74
~~~

1. 下载工具会把 33 卷合并为 **SCAU-Student-Day-R60.1.blend**，约 3.23 GB。它会逐卷核对 [SHA-256](base.json)，再校验完整文件。中断后重跑会复用已校验的分卷。已有分卷可加 `--parts 分卷目录` 离线合并。只想看四季和室内场景，到这里就可以直接打开底本。
2. 构建工具在新目录内提取底本的网格和定位数据，计算场地与道路，保存为 **Wushan-R74/Wushan-R74.blend**，随后重开检查。底本不会被覆盖。默认读取当前目录的底本，也可以用 `--base 路径` 指定通过校验的副本。
3. 在 Blender 右上角选择「00 · R74 五山地形巡看」，用左右方向键逐帧切换机位。想换季节，选择「春 · 五山」等场景。旧镜头和表演时间线保留，地形改动后尚未逐镜重剪。

## 单独打开骑行镜头

R69 的动作分场独立于整校文件。按需运行其中一行，不用先合并整校底本。

~~~sh
python3 src/campus/terrain74/download.py --model bump
python3 src/campus/terrain74/download.py --model pickup
python3 src/campus/terrain74/download.py --model buckle
~~~

三行分别对应教二西侧过减速带、启林北从车筐取盔、扣好安全盔。每行得到一份可编辑的 .blend。打开时可禁用自动执行脚本。详见[分卷校验值](rides.json)和[骑行动作说明](../ride69/README.md)。

## 怎么确认建对了

[重建脚本](rebuild.py)用独立的 Blender 进程重开输出文件，检查对象丢失、外链、相机切换、地形和道路的坐标误差。报告在 `Wushan-R74/terrain74/checked/reopen.json`。

[比对脚本](compare.py)会进一步检查[基准指纹](reference.json)。本次同环境复建对齐了 13 个场景、49 个巡看机位、地形高度、98 组网格的顶点与三角面及材质索引、12 项水面记录、近景与远山接缝，还有物体位移、树木和动画轨迹。跨平台浮点运算可能产生差异，脚本会列出变动项。这里没有逐像素比对所有镜头。

## 从哪里改起

| 想改的地方 | 入口 |
| --- | --- |
| 山岗走势、湖面标高和控制点 | [trend.py](trend.py) · [earth.py](earth.py) |
| 校道坡度、路口与桥面 | [design.py](design.py) · [roads74.py](roads74.py) · [decks.py](decks.py) |
| 综合体育馆和楼前台阶 | [sport74.py](sport74.py) · [footings.py](footings.py) |
| 树根、建筑落位和巡看机位 | [rooted.py](rooted.py) · [place.py](place.py) · [shots.py](shots.py) |
| 导入 Blender 和回读验收 | [apply74.py](apply74.py) · [readback.py](readback.py) |

[输入数据](inputs/)固定了本轮采用的路网、建筑轮廓、地形采样、校道平面调整和西侧场地拟合。单位为米。局部原点是东经 113.353°、北纬 23.160°。道路坡度、桥面、台地与水岸含拟合和建模估计，不能作为测绘成果。

旧版 [recreate.sh](../recreate.sh) 和 [四季试景脚本](../../seasons/build.sh)保留各自的制作过程，依赖另外的中间文件和素材目录。R74 的复建不需要运行这两条命令。独立骑行、雪景试片和网页各有自己的场景与程序，不会在这次整校构建中生成。

[数据、模型与字体署名](CREDITS.md)
