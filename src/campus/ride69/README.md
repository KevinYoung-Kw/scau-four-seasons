# 早八游泳课 · 教二西侧与启林北

[返回建模记录](../../../docs/progress/README.md#早上的游泳课) · [直接骑小蓝](https://kevinyoung-kw.github.io/scau-wushan/play.html#gate) · [独立车模](../../../models/xiaolan/)

从启林北取盔、扣好插扣，再切到教二西侧。过减速带时，前轮已经爬到坡顶，后轮还在平路上。让两轮分别接触路面，车身和骑手就有了不同步的起伏。六个机位共用一次骑行动作。

## 先试两条命令

在仓库根目录运行，只需 Python 3.9 或更高版本的标准库。

```sh
python3 src/campus/ride69/road/profile67.py
python3 src/campus/ride69/quality/read_contact.py
```

第一条用轮径、轴距和速度计算理想剖面，前后轮的最高点相隔 12 帧。第二条读取从 Blender 网格导出的 [649 个接触样本](quality/contact.csv)，按每秒 24 帧、每帧 8 个间隔复算。以两轮各自首次抬升到 5 毫米为准，实算相差约 0.498 秒。两条命令的计时起点不同。

| 检查项 | 前轮 | 后轮 |
| --- | ---: | ---: |
| 上坡时抬升 5 至 55 毫米 | 约 0.121 秒 | 约 0.113 秒 |
| 最大竖向间隙或穿入量的绝对值 | 0.295 毫米 | 0.259 毫米 |

数值描述模型接触。负间隙表示穿入。实际尺寸尚未测量。[实拍约 12 分 11 秒](https://www.bilibili.com/video/BV18EcFzPEE3/?t=731)可辨地物和漆面，过带前已切镜。[扬子江路的地图节点](https://www.openstreetmap.org/node/6508613048)用于辅助定位。当前用 1.76 米长、6 厘米高的估算剖面，漆面宽度另算。资料尚不足以确定这段路的真实坡度。

## 对照源码

| 位置 | 入口 | 如何核对 |
| --- | --- | --- |
| 教二西侧 | [过带](road/hump67.py) · [近处路肩](road/site69.py) · [远端道路](road/depth69.py) | 第 34–70 帧看前后轮的接触顺序。 |
| 骑手与相机 | [坐姿](road/body66.py) · [跟拍](road/angles67.py) · [双轮同框](road/rail68.py) · [胸前视角](road/mount69.py) | A 眼位、B 侧面、C 轮胎、D 反向、E 贴地、F 胸前。 |
| 启林北 | [取盔](helm/grasp67.py) · [分带与插扣](helm/clasp68.py) | 取盔看第 14–34 帧，扣盔看第 14 帧。弯肘内侧仍有局部衣料重合。 |
| 几何检查 | [三角面求交](quality/contact68.cpp) · [轮胎接触](quality/audit68.py) · [相机与外链](quality/verify69.py) | 在工程副本上检查。接触精度不能说明连播清晰度。 |

## 工程结构

- `road/` 为教二分场的建模代码。需要 R66 分区、车辆、骨架、姿态缓存与材质等原始资产。文件名中的数字保留模块最初的版本号。当前剖面由 `profile67.py` 提供，`profile66.py` 为早期试算。
- `helm/` 只收录取盔与扣盔有差异的模块。用单独的工作副本复制 `road/`，再以 `helm/` 的同名文件替换。两套姿态缓存分别与对应骨架匹配。不要混用。
- `quality/` 保留核验代码。原工程使用 Blender 5.2.2 LTS，网格工具可在 macOS 用 `sh quality/build.sh` 编译。核验时使用工作副本，避免覆盖上一次的输出。
- [下载三个可编辑的 R69 分场](../terrain74/README.md#单独打开骑行镜头)。本目录的源码不含整校底本、独立人物库、姿态缓存、原片及字体。字体加载器改为读取自备的 `fonts/campus.otf` 与 `fonts/sign.ttf`。两条独立命令不依赖这些文件。仅凭这个目录无法重新渲染原片。

脚本许可见文件头和仓库根目录。地图数据 © [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)，ODbL 1.0。
