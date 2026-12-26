# 五山物理引擎 · 试车场碰撞模块

先用 [试玩页说明](../../../../game/rides/README.md#五山试车场) 复现碰撞。这里只记录怎样把同一个物理解算器接到另一台车、独立场地或批量试验中。数值来自游戏模型，所有材料、固定点、失效阈值和气动系数都需要用对应车型的数据标定。

试车场使用独立模拟世界。固定试验可以让不同车型按同一速度进入测量区，便于横向比较。滚动起步速度不代表车辆在校园里能自行加速到该速度。用 `WUSHAN_TEST_TRACK=path/to/track node --test tools/gamekit/test_track_site.mjs` 可检查已装配站点的模型指纹、可导入模块和每款车的五种工况。与浏览器共用 [courseStart 与 Run](run.mjs)，覆盖压坎、转向、干地制动、湿地制动及偏置碰撞。

## 独立运行

[vehicle.mjs](vehicle.mjs) 提供单车与固定时钟，[world.mjs](world.mjs) 管理多车与成对接触。两个模块都不需要 Three.js、DOM、摄像机或校园。下例在试车场目录中作为 ES 模块运行。构建后的 `models.json` 与 `space.wasm` 由调用端加载。若未设置空间梁模块则使用 JavaScript。

```js
import {Vehicle, dt, registerFleet} from './vehicle.mjs'
import {CollisionWorld} from './world.mjs'
import {box} from './boundary.mjs'
import {useTruss} from './truss.mjs'

const data = await (await fetch('./models.json')).json()
if (data.truss) {
  const bytes = await (await fetch('./space.wasm')).arrayBuffer()
  useTruss(await WebAssembly.compile(bytes))
}
registerFleet(data.vehicles)
const world = new CollisionWorld({
  height: (x, s) => 0,
  walls: box(0, 20, 10, 1, 0, 1.25)
})
const a = world.add(new Vehicle('formula', 0, 0))
const b = world.add(new Vehicle('formula', 0, 11), {sleep: true})
a.setSpeed(56 / 3.6)
for (let step = 0; step < Math.round(2 / dt); step++) {
  const contacts = world.step()
  if (contacts.length) console.log(step, contacts[0].impulse)
}
console.log(a.damage, b.damage)
```

- 位置、质量、时间分别用米、千克、秒。车辆局部网格以 X 向右、Y 向上、Z 向后，场地以前进方向 `s = -Z` 表示纵向位置。角速度和角度使用弧度制。
- `world.step()` 推进 1/360 秒。实时渲染时累积帧间时长再取整步，不要把渲染帧间时长传给求解器。多车共用一个世界，每步统一结算。启动时给 `useTruss` 一个编译模块，每辆车获得独立内存。
- `box(x, s, width, depth, yaw, top)` 接收完整宽度和深度，返回同一实体的四个面。可用 `barrier` 构造单面墙。轮胎和车身接触使用相同世界坐标。

## 同车变质量与实拍对照

[trial.mjs](trial.mjs) 为网页、回看和命令行构造相同的初态。调用 `installTrolley(cars)` 后可用两代侧碰台车。单车按每个物理步先调用 `approach(car)`，再调用 `car.step()`。双车改用 `world.step()`，台车自由释放和延迟制动由世界处理。下面的数组可以直接保存为工况文件，模型需包含 SU7 和外卖车。

```json
[
  {"car":"su7","massKg":2050,"kmh":64,"mode":"left","overlap":0.4,"gate":true,"barrier":"deformable"},
  {"car":"su7","massKg":2430,"kmh":64,"mode":"left","overlap":0.4,"gate":true,"barrier":"deformable"},
  {"car":"su7","massKg":2430,"kmh":53.991769547325106,"mode":"left","overlap":0.4,"gate":true,"barrier":"deformable"},
  {"car":"su7","massKg":2430,"kmh":58.78327356509509,"mode":"left","overlap":0.4,"gate":true,"barrier":"deformable"},
  {"car":"su7","massKg":2430,"target":"su7","targetMassKg":1980,"kmh":50,"mode":"opposed","overlap":1},
  {"car":"su7","massKg":2180,"target":"mdb-2017","mode":"cross","kmh":50},
  {"car":"su7","massKg":2180,"target":"mdb-side","mode":"cross","kmh":60},
  {"car":"delivery","rider":true,"gate":true,"mode":"full","kmh":40}
]
```

- 车型设计质量 `mass` 用来估计梁、节点、弹簧和轮组。批量工况的 `massKg`、`targetMassKg` 与页面的 `mass`、`targetMass` 只修改单个试验实例的总惯性、三轴转动惯量和车轮静载。两端均保持原有轴荷比例、质心位置和回转半径，初始悬挂在水平路面重新预载。配重的位置、偏心装载和静态下沉需要额外模型。可扫基准的 65% 到 160%，此区间只是求解器的输入范围。
- SU7 后驱版的游戏基准为 2,050 kg。[工信部 BJ7000MBEVR2 标识](https://yhgscx.miit.gov.cn/fuel-consumption-web/oilDetail?applyId=54983a55c5344c23a3ffe01143cc7295&type=3) 给出的整备质量为 1,980 kg，最大设计总质量为 2,430 kg。3,000 kg 属于超限假设。游戏基准没有对应的实车过磅记录。
- 对照固定壁障时，保持同一车身结构、壁障、重叠率和速度，先只变质量。再分别按 `v₂ = v₁ m₁/m₂` 和 `v₂ = v₁ √(m₁/m₂)` 匹配动量和动能。质量不同时，一般无法通过改动一个速度同时匹配两者。动量按矢量相加，正碰两车的总动量可以接近零，动能仍然很大。
- `gate` 只用于固定壁障的正面和左右偏撞，牵引从车头距接触区约 1.18 m 开始。实拍有剪辑或慢放时，以第一次接触、车轮受力、回弹等事件对齐。型号、重叠率和试验仪器的质量需要分别核对。没有实车称重和时间标尺时无法用像素或视频帧直接标定损伤值。
- `barrier: "deformable"` 为左右偏撞添加 8 个联动压溃单元，各自记录不可逆行程和吸能。碰到刚性墙角时，恰好相切的梁中心线需要有正的覆盖宽度才承载，内部相邻压溃块的接缝仍可承载。
- `mdb-2017` 采用 1,500 kg 台车和 50 km/h 标称速度，`mdb-side` 采用 1,900 kg 台车和 60 km/h 标称速度。靶车由静止开始，台车先解除牵引，再延迟制动。两侧都能发生形变。输入的 `kmh` 是台车起步速度。车轮布局、局部抗力和蜂窝响应采用简化参数。
- `rider` 给五款坐式两轮车添加一个独立的 75 kg、17 节点假人。前叉、双手、屈膝、后轮抬升和货架固定件分开计算。箱子稳定前可能单边翻起。外壳、关节和固定点均为游戏近似，假人不提供伤害指标。
- 乘用车的拉杆断开后仍可能由上下支点支承。两条悬挂连接均失效时轮组脱离，单独求解并从主车质量中扣除。质心和惯量没有按每块碎片重新积分，粒子不提供完整的质量守恒核算。

## 无模型的新车

用下面的内容新建 `cases.json`。这里的货运三轮只用于说明字段。命令行会先编译附加车型，再让它与目录里的现有车共用碰撞世界。示例第三项要求构建时已加入 SU7。

```json
{
  "vehicles": [{
    "id": "cargo-prototype", "name": "试验用货运三轮", "kind": "trike",
    "mass": 275, "width": 0.57, "height": 1.32, "nose": 1.12, "tail": 1.42, "speed": 12,
    "wheels": [["F",0,0.24,-0.82,0.05],["RL",-0.46,0.26,0.83,0.07],["RR",0.46,0.26,0.83,0.07]],
    "crash": {"front":{"stroke":1.22}},
    "attachments": [{
      "key":"rack", "material":"steel", "bounds":[[-0.51,0.53,1.18],[0.51,0.86,1.4]],
      "anchors":[[-0.39,0.56,1.19],[0.39,0.56,1.19]], "kg":5.2, "stroke":0.12, "shock":16
    }]
  }],
  "cases": [
    {"car":"cargo-prototype","kmh":45,"mode":"full"},
    {"car":"formula","kmh":110,"mode":"offset","overlap":0.5},
    {"car":"su7","kmh":45,"mode":"rear","target":"cargo-prototype","overlap":0.6}
  ]
}
```

```sh
node tools/gamekit/impact_sweep.mjs path/to/track cases.json
node tools/gamekit/impact_sweep.mjs path/to/track cases.json --standard
node tools/gamekit/impact_sweep.mjs path/to/track
```

[批量工具](../../../../tools/gamekit/impact_sweep.mjs) 读取目录中的车型与可选二进制，运行当前源码树中的 JS，向标准输出写 JSON。只用已安装车型时可以直接给一个工况数组。命令行的 `overlap` 是 0.01 到 1 的小数，省略时偏撞和纵向双车默认为 0.5。正面、侧向、斜向和横向靶车由几何决定接触，省略重叠率。湿地用 `"wet":true`。不提供输入文件时，各车依次测试 50% 右偏、正面、24° 斜撞和 25% 右偏。两轮与小车 45 km/h，三轮与重型车 64 km/h，乘用车 80 km/h，方程式 110 km/h。

### 描述车身

- [fleet.mjs](fleet.mjs) 支持两轴、前后各一轮的 `single`、前一后二的 `trike`，以及 `car`、`heavy`、`cart`。目前不能自动推导铰接或多轴底盘。车辆 `width` 是**半宽**，`nose` 和 `tail` 为网格原点到两端的正距离。车型的 `speed` 用 m/s，工况的 `kmh` 用 km/h。
- 轮位按前轴、后轴排列，同轴左右轮按左、右排列。每一项依次是名称、横向位置、半径、纵向 Z、胎面半宽。方向约定是车头在负 Z。导入时检查轴距、同轴误差、轮数和配置。相同批次有一项不合法，整批不会注册。
- [material.mjs](material.mjs) 允许通过 `crash.front`、`rear`、`side` 分区调整刚度、剪切、参与质量、可压溃行程和密实化。这里的 `stroke` 是倍率。前轮受到壁障正面或棱角冲击时，接触会传递到轮架、前叉和车架。
- [vehicle_catalog.py](../../../../tools/gamekit/vehicle_catalog.py) 从可用的本地车模提取车身轮廓、轮位和支撑点。能可靠采样机盖的轿车会得到 15 × 11 个高度样本，参与上层结构传力。未识别出独立上盖的车型仍保留框架与外层结构。缺少质量等信息时使用估值。

### 固定点、断裂与脱落

[固定点配置](mounts.json) 按车型 ID 加载。[mounts.mjs](mounts.mjs) 用 `mesh`、`surface` 和 `bounds` 筛选连通片，提供多个条件时需要同时匹配。边界按局部米制的最小、最大角点书写。左右对称件只写右侧，`paired` 会镜像固定点和边界。每件可设 2 到 8 个 `anchors`。部件的 `stroke` 是局部位移阈值（米），`shock` 是短窗速度变化阈值（m/s）。`trim` 和 `carbon` 可设置 `seamJPerM` 估算每米接缝断裂功。

[Bonds](bonds.mjs) 允许平行连接和备用路径。每步只计一次峰值损伤。断掉最后一条承载路径后，仍然相连的区域共同运动。再次受撞后，[Cohesion](cohesion.mjs) 只检查受力子组，分离时传递质量、姿态、质心速度和角速度。灯罩、灯内件和灯架分别处理。无模型工具只能用显式边界提供的代理件，缺少 GLB 的连通片、真实轮廓与局部固定点，所以不能用它断言灯罩是否可见、碎片数量或画面是否穿墙。

[五山 26](foil.mjs) 在两个支座、翼段接缝和襟翼铆接点之间建立连接。九段翼面有 504 个材料点。局部形状约束限制各段拉伸，跨段约束只在连通的翼梁之间传递弯曲。鼻锥沿前帽和根部两个截面分开。脱离后各组按剩余质量和转动惯量结算。自由飞行时修正内部投影产生的整体漂移，最后再做外部接触检查。[空气阻力](aero.mjs) 以当前朝向和速度估计投影面积，薄片按变形后的中面分摊阻力，实体件用随体包围盒。没有翼型升力极曲线、尾流或风洞数据。

### 脱落后的接触和灯组破坏

解算时钟为每秒 360 步。[owner.mjs](owner.mjs) 根据受损纵梁、车轮和机盖前缘重建车内外的接触面。灯座支架可以让位，轮胎、路面和壁障优先保持间隙。卡扣断开当步保留安装点已经走过的位移，后续计算会考虑接触处的相对速度。车灯仍在凹槽内时，摩擦跟随槽壁运动。

[fracture.mjs](fracture.mjs) 对有相应网格的前灯单独切分外罩、长导光条和底壳，投射模组保留原来的刚性形状。[release.mjs](release.mjs) 分别记录车身安装耳和内部接缝的断裂。外罩从受压处开始分离，载荷传递需要时间。脱落后再次撞击仍能继续破坏内部连接。剩下的部分重新计算质量、重心和惯量，拆开的各部分继承原位置的速度。轻微碰擦、安装耳失效和整灯粉碎是不同的结果。材料强度与断裂功为游戏估值。

[islands.mjs](islands.mjs) 统一处理散件之间的接触，[scatter.mjs](scatter.mjs) 检查小碎片与运动部件之间的相对扫掠。[interlock.mjs](interlock.mjs) 处理仍在车身上的薄板，机盖的内外两层共用变形后的对应点。凸支撑面、有限次迭代和轮拱内衬的局部折叠都属于近似，尖角和多零件夹挤仍可能有短时交叠。细小碎片也没有逐对解算所有相互碰撞。

在仓库根目录运行 `node --test tools/gamekit/test_contacts.mjs` 可检查脱落、二次撞击、质量守恒和接触间隙。用完整网格复查时，另看 64 km/h、40% 可变形壁障及 25% 固定壁障的左前灯、轮拱内侧和机盖边缘。回放和正放应使用同一物理步编号核对。

## 检验与读数

每组从首次接触算起记录 120 步，约 0.333 秒。八秒内没接触的工况返回 `contactStep: null`，不冒充零损伤的成功试验。单车按接触法向峰值超过 0.2 m/s 开始，双车按第一次两车间解出正冲量开始。未使用牵引时，碰撞前会产生滚阻等损失。命令行使用部件代理，网页加载真实网格后会修改部分安装点。带货架的两轮车对这个差别较为敏感。

| 字段 | 读法 |
| --- | --- |
| `massKg`、`targetMassKg` | 主车、对车的初始质量（kg），不含独立的关节假人 |
| `incident.a`、`incident.b` | 主车、对车接触前一个物理步的车身质量、含假人质量、车速、场地 X 与 s 动量分量、动量大小（kN·s）和水平平移动能（kJ） |
| `incident.netKNs`、`energyKJ`、`relativeKJ` | 双车总动量的大小、平移动能之和、扣除质心平移后的动能。单车面对固定壁障时使用地面参考系。均未计车轮自转等旋转动能 |
| `normalImpulseNs`、`dxM`、`dsM`、`yawDeg` | 双车累积法向冲量的标量和（N·s）、车身质心位移分量（m）、偏航角变化（度）。不把累积法向冲量当成整车动量变化 |
| `approachKmh`、`normalPeakKmh` | 主动车辆接触前地速与采样窗内接触法向峰速。侧碰取台车接触前速度。双车相向时后者可能超过单车地速 |
| `fixture`、`rearLiftMm`、`separatedWheels` | 可变形壁障最大压缩、吸能和各单元行程，两轮车后轮离地峰值，脱离轮组编号 |
| `maxStepSpeedLossFraction` | 一步内最大地速降幅除以接触前地速，用于检查瞬间刹停 |
| `crushMm`、`workKJ` | 外层最大永久压缩、结构永久变形功。未包括所有摩擦、阻尼和脱落损失 |
| `framePeakMm`、`mountMm` | 车架节点最大相对位移、采样末尾轮架最大退让 |
| `sectionPeakMm` | 按车头、中段、车尾排列的采样截面节点位移峰值，已去除整车刚体运动 |
| `proxyFailures`、`wingGroups` | 代理部件的失效记录数、翼段连接分组。`hull` 是车身，0 是主翼中心，正号在右 |

在五山 26 的 110 km/h、50% 右偏撞中，核对右翼尖脱离、支座失效和其余翼段运动。再用 45 km/h 斜撞确认局部损坏时主翼仍有支承。用左右镜像、不同重叠率、同车和异车对撞复测。角点检查要覆盖三角形内部，三个顶点各自都在墙外也可能穿过拐角。打开 B 查看结构，K 暂停后逐步查看，J 回看时应复现同样的断裂顺序。

## 方法来源

- 动量、动能和碰撞的参照系见 OpenStax 的[线动量](https://openstax.org/books/university-physics-volume-1/pages/9-1-linear-momentum)、[动能](https://openstax.org/books/university-physics-volume-1/pages/7-2-kinetic-energy)与[碰撞类型](https://openstax.org/books/university-physics-volume-1/pages/9-4-types-of-collisions)。
- 参照 IIHS [40% 偏置正碰](https://www.iihs.org/ratings/about-our-tests/moderate-overlap-front)、[25% 小重叠正碰](https://www.iihs.org/ratings/about-our-tests/small-overlap-front)和 [49 CFR 587 的可变形壁障](https://www.govinfo.gov/content/pkg/CFR-2025-title49-vol7/xhtml/CFR-2025-title49-vol7-part587-subpartC.html) 设置试验几何。试验质量包含按规程装载的设备与假人，详见 [2.0 正碰规程](https://www.iihs.org/media/0e3c2eb2-f3ef-4340-9f1f-e8b041526d8b/9U5siw/Ratings/Protocols/current/Moderate_overlap_2.0_test_protocol.pdf#page=7)。
- 两代台车数据分别取自 [IIHS 旧侧碰规程](https://www.iihs.org/media/ebc9bd1f-2ca4-4fb9-b96e-f4165f331943/BIlNxw/Ratings/Protocols/current/test_protocol_side.pdf#page=2) 和 [侧碰 2.0 规程](https://www.iihs.org/media/0027a26d-8dd2-4de4-affc-0eb98338c6ba/U2c89A/Ratings/Protocols/archive/test_protocol_side-2.0.pdf#page=5)。两轮车与假人分开建模的相关研究见 [ESV 27 两轮车碰撞研究](https://www-nrd.nhtsa.dot.gov/pdf/ESV/Proceedings/27/27ESV-000132.pdf)。

- 直接编译的部分为 [Rigs of Rods Web 的普通梁本构](https://github.com/kareemn/rigs-of-rods-web/tree/5df1a5d2d2cf29844816be5ba79ad2726dbc95ce)。固定版本、许可证、编译和源码包见 [后端说明](../../../../tools/gamekit/softbody/README.md)。
- 节点、弹塑性连接、接触面、显示网格和胎面分层参考了 BeamNG 公开的 [梁](https://documentation.beamng.com/modding/vehicle/sections/beams/)、[三角面](https://documentation.beamng.com/modding/vehicle/sections/triangles/)、[可变形网格](https://documentation.beamng.com/modding/vehicle/sections/flexbodies/) 与 [车轮](https://documentation.beamng.com/modding/vehicle/sections/wheels/) 文档。本站没有载入其游戏程序或车模。
- 连接图和受力后分组参考 [NVIDIA Blast 的支撑块与连接](https://docs.omniverse.nvidia.com/kit/docs/blast-sdk/latest/docs/api/introduction.html) 和 [应力求解说明](https://nvidia-omniverse.github.io/PhysX/blast/docs/api/extensions/ext_stress.html)。没有引入 Blast SDK。
- 翼段保形和旋转拟合参考 [Meshless Deformations Based on Shape Matching](https://doi.org/10.1145/1073204.1073216) 与 [RWTH 的旋转提取方法](https://vci.rwth-aachen.de/publication/0548/)。[XPBD](https://mmacklin.com/xpbd.pdf) 讨论了约束随步长和迭代次数变化的问题。本实现只对固定步长作回归检验。
- 翼面加载位置参考 [FIA 2026 技术规则 C3.18.2，2026-04-28 版](https://www.fia.com/system/files/documents/fia_2026_f1_regulations_-_section_c_technical_-_iss_17_-_2026-04-28.pdf#page=54)。在相同测点检查两侧与单侧加载和卸载回弹，只检验趋势。阻力模型依据 [NASA Glenn 阻力方程](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/drag-equation/)。
- 现实中既有[整片前翼脱落](https://www.formula1.com/en/latest/article/watch-dramatic-start-to-the-f1-sprint-at-monza-as-gasly-crashes-out-on-lap-1.6oxZGqMZimi3K5yB0Aq63J)，也有[局部翼端损坏](https://www.formula1.com/es-ES/latest/article/front-wing-damage-cost-hamilton-0-6s-per-lap-until-imola-red-flag-mercedes.4YdB5ZdPJaoMCfjnx5Nk3u)。灯体与安装脚分开的建模取意于 [Thatcham 的灯具维修指南](https://www.thatcham.org/wp-content/uploads/2023/05/Vehicle-Headlamp-Repair-Guide_June_1_2023.pdf#page=4)。

这些方法没有给出本车队的材料标定。车身整体、局部梁网、面板、轮胎和分离件采取分层近似，未实现任意三角面间的连续自碰撞、每层复合材料的剥离传播或全部车型的三维翻滚。不要把位移读数解读为座舱侵入量或乘员伤害指标。
