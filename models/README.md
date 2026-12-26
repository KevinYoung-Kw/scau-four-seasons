# 五山载具模型

[返回首页](../README.md) · [骑小蓝](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#gate) · [五山作品展](../docs/showcase/)

## 五山车库

![五山 26、五辆电动两轮车、两辆电动滑板车和三辆校园作业车，按同一比例布置](../docs/ride/fleet.jpg)

11 款原创网格均采用米制，车头朝局部 +X。每款模型有单独的集合、整车移动控制点、前轮转向和轮轴。这批车已分散停放在《游历五山》的校园里。可以用[载具试玩](../game/rides/)把它们集中到广场，或到[试车场](../engine/docs/physics.md#可选试车场)复测碰撞。

```sh
python3 src/campus/build_models.py fleet --preview --glb
```

需要 Blender 和随附的 glTF 导出器，无需整校底本或外部字体。赛车车鼻和发动机盖两侧的校徽使用[校方提供的方形透明 PNG](https://www.scau.edu.cn/_upload/article/images/bd/a2/8af36d4e4d6f951e93a3f972b652/9bb0435c-3be6-4ac9-9a3f-38df2bcd7260.png)。复建带校徽的涂装时，在上面的命令后加 `--emblem 校徽文件路径.png`，或将文件放在 `src/campus/addons/fleet/scau.png`。车队合影展示带校徽的版本。仓库不收录原始校徽 PNG。缺少该输入时，赛车改用英文缩写，其他网格仍能离线构建。在 Blender 5.3.1 上复建过。Blender 不在 PATH 中时可用 `--blender` 指向可执行文件。默认输出到 `Wushan-parts/`，同名文件已存在时请用 `--out` 指定新目录。省略 `--preview` 可跳过合影，省略 `--glb` 可只保存工程及所选预览。加 `--classic` 可单独生成 MAX G2、深远 T90、两款三轮车和拖拉机，沿用同一套网格与材质。

打开 `Wushan-Fleet.blend` 编辑整套车，或从「文件 → 追加 → Collection」选一辆车。选中对应的「整车移动」空物体后按 `Alt+G`、`Alt+R`，可将单车从合影位置移回原点并恢复朝向。独立 GLB 在合影前导出，包含漆面清漆层、金属度和粗糙度等材质参数。[材质脚本](../src/campus/addons/fleet/surfaces.py)按米制生成轮胎、皮革、编织布、注塑件及碳纤维的法线贴图并嵌入两种格式。Blender 工程还提供车漆微纹理。实时渲染效果取决于查看器和光照。

### 尺寸与来源

下表列出已导出的模型默认外廓，单位毫米，按长 × 宽 × 高取整。带附件的两款另列裸车外廓。除明确列出的厂商或第三方标称值，车身曲面、颜色、灯具、后视镜和支架等细节均据公开资料及外观图估算。车身细节没有经过实车扫描或原厂 CAD 核对。

| 车型与源码 | 独立文件 | 默认外廓（毫米） | 三角面 | 参考值和造型细节 |
| --- | --- | --- | ---: | --- |
| [F1 · 五山 26](../src/campus/addons/fleet/formula.py) | `formula.glb` | 5200 × 1900 × 1060 | 363,649 | 3400 轴距，含顶部摄像机。车长和车高为设计值 |
| [深远 T90 动力版](../src/campus/addons/fleet/shenyuan.py) | `delivery.glb` | 1896 × 732 × 1253 | 174,136 | [裸车参数](https://detail.zol.com.cn/2113/2112436/param.shtml) 1680 × 725 × 1066，装有软质保温箱、加固织带、拉链、后视镜及手机架 |
| [九号 B110S](../src/campus/addons/fleet/segway.py) | `b110s.glb` | 1620 × 725 × 1256 | 204,530 | [标称外廓](https://se-en.segway.com/escooter/products/b110s.html) 1620 × 725 × 1060 按不含选装镜处理，轴距 1125，雾瓷白短座车身、环形灯和尾架 |
| [九号 E125S](../src/campus/addons/fleet/segway.py) | `e125s.glb` | 1866 × 675 × 1175 | 213,998 | [厂商参数](https://eu-en.segway.com/escooter/products/e125s.html)，轴距 1356，座高约 770，石榴红车漆、分层灯组、缝线鞍座 |
| [小牛 NQi Sport MY26](../src/campus/addons/fleet/niu.py) | `nqi.glb` | 1900 × 774 × 1224 | 171,064 | [厂商参数](https://global.niu.com/product/NQi-Sport)，轴距 1335，钛银灰侧围、双人鞍座、环形灯 |
| [小牛 UQi GT](../src/campus/addons/fleet/niu.py) | `uqi.glb` | 1910 × 740 × 1128 | 178,252 | [厂商参数](https://global.niu.com/product/uqi-gt)，轴距 1300，酒红色外露管架、分体座 |
| [九号 MAX G2](../src/campus/addons/fleet/nine_kick.py) | `scooter.glb` | 1210 × 570 × 1264 | 122,596 | [051501U](https://support.segway.com/support_product.php?segcatid=80) 展开，10 英寸轮、前液压和后双弹簧 |
| [九号 E2 Plus](../src/campus/addons/fleet/nine_kick.py) | `e2-plus.glb` | 1070 × 445 × 1140 | 101,008 | [051402U](https://support.segway.com/support_product.php?segcatid=87) 展开，8.1 英寸轮、前轮电机 |
| [试验田电动拖拉机](../src/campus/addons/fleet/tractor.py) | `tractor.glb` | 2740 × 1384 × 2289 | 138,808 | 车长和 1550 轴距参考 [Solectrac e25G](https://calsave.org/wp-content/uploads/2024/03/e25G-Brochure.pdf)，另设计轮距、顶篷、警灯和三点悬挂 |
| [电动敞斗三轮车](../src/campus/addons/fleet/tricycle.py) | `tricycle.glb` | 3065 × 1185 × 1400 | 114,524 | 外廓参考[金彭 HK160](https://www.jinpeng-global.com/Electric-Cargo-Tricycle-HK160-pd501919758.html)，轴距 2095、轮距 950、货斗 1600 × 1100 × 320，后板可下翻 |
| [电动快递三轮车](../src/campus/addons/fleet/courier.py) | `courier.glb` | 2841 × 1233 × 1942 | 184,960 | 参考[金彭企业标准表 1](https://www.jpddc.com/uploads/media/1029.pdf)，计入后视镜和雨篷，轴距 1914，双开厢门、弧形风挡和后桥 |

深远使用第三方参数和项目中 [garage.py](../src/campus/addons/garage.py) 的轴距、座高估计。九号 E125S 及两辆小牛将后视镜计入标称高度，配件实际位置仍需实车复核。滑板车折叠机构和避震为静态造型。

五山 26 参考 [2026 赛季 SF-26 公开造型](https://www.formula1.com/it-IT/latest/article/gallery-check-out-every-angle-of-ferraris-2026-f1-car.7HdOPtJJwN5VHJ8XAWVtuS) 和 [FIA 新规](https://www.fia.com/news/new-era-competition-fia-showcases-future-focused-formula-1-regulations-2026-and-beyond) 的尺寸及主动空气动力学设计。[轮组](../src/campus/addons/fleet/formula_wheels.py)使用 18 英寸轮辋、前后不同胎宽和黄色中性胎标记，参考 [Pirelli 2026](https://press.pirelli.com/pirelli-reveals-2026-f1-tyres-a-fresh-logo-design-and-new-compounds/)。[前后翼](../src/campus/addons/fleet/formula_wings.py)各有两片联动襟翼。车漆和圆形校徽使用[华农官网](https://www.scau.edu.cn/xxbs_17923/list.htm)公布的标准绿 `#007A49` 和校徽原图。[贴花](../src/campus/addons/fleet/formula_graphics.py)贴合车身曲率，深绿、金线、白色编号和校徽位置是本项目的概念涂装，并非校方发布的赛车设计。校徽归华南农业大学所有，脚本的开源许可不覆盖该标识。[座舱](../src/campus/addons/fleet/formula_cockpit.py)包含 Halo、座椅、安全带和方向盘，仪表保持静态空挡。该模型仅作外观展示，翼片调节角为演示值，未经气动或赛规认证。

### 控制点与检查

GLB 保留分组及 `kind` 自定义属性。深远的 `cargo` 组控制货箱和托盘，`accessory` 组控制镜子和手机架。九号 B110S 的 `accessory` 组控制后视镜。隐藏对应组可查看裸车。下表采用局部旋转，模型没有烘焙动画。

| 对象 | Blender（+Z 向上） | glTF（+Y 向上） |
| --- | --- | --- |
| 车轮 `wheel` 向前滚动 | +Y | −Z |
| 前轮转向 `steer` 向左 | +Z | +Y |
| 方向盘 `steering_wheel` 向左转，保留初始倾角 | 局部 −X | 局部 −X |
| 前、后襟翼 `aero_front`、`aero_rear` 调平 | Y −16°、−28° | Z +16°、+28° |
| 保温箱盖打开 | Y +90° | Z −90° |
| 翻转后挡板放平 | Y −90° | Z +90° |
| 左厢门、右厢门向外打开 | Z −90°、+90° | Y −90°、+90° |

[构建脚本](../src/campus/addons/build_fleet.py)会重新打开工程，检查集合层级、材质、顶点、轮轴和所有 28 个静止车轮的接地情况。轮胎最低点容差为 0.1 毫米，指定裸车外廓的建模容差为 2 毫米，仅用于防止复建偏差。轮胎网格转动时可能出现毫米级间隙。批量放车前仍需简化网格并另行验证碰撞。

## 小蓝和小黄

![用两份独立 Blender 工程渲染的紫荆出行小黄与哈啰出行小蓝](../docs/ride/bikes.jpg)

| 独立 Blender 模型 | 车身特征 | 文件 |
| --- | --- | --- |
| [小黄 · 紫荆出行](xiaohuang/) | 黄色前泥瓦、黑色车筐、双脚撑 | [下载小黄](https://github.com/KevinYoung-Kw/scau-four-seasons/raw/refs/heads/main/models/xiaohuang/yellow.blend) |
| [小蓝 · 哈啰出行](xiaolan/) | 蓝色车身、车筐里的头盔、侧撑 | [下载小蓝](https://github.com/KevinYoung-Kw/scau-four-seasons/releases/download/ride-v1.0.0/blue.blend) |

两份 R57 工程都可以直接用 Blender 打开，也可以通过「文件 → 追加 → Collection」把整辆车带入自己的场景。单位为米，车头朝 +X，+Z 向上。网页第一人称使用[小蓝的 R69 骑行网格](xiaolan/README.md#网页骑行模型--r69)。游戏里的小蓝和小黄都能骑，按 **P** 打开「紫荆出行」可找车。

车型称呼和运营方对应关系参考[南方网刊载的华农校方回应](https://news.southcn.com/node_54a44f01a2/83c41ff7e7.shtml)。外观按校园照片近似复原，尺寸为建模估计，品牌及校名标识归原权利人。
