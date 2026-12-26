# 西园桌椅为什么只剩椅腿

可以先打开离线对照页，拖动三套模型一起旋转。中间一列保留的是旧站实收面，右侧是独立试验。没有替换地图、注册座椅或修改支撑和碰撞。

## 源头定位

上游固定在 d6991615。西园几何取自 Qiongkura 贡献的模型。曲背四人桌的椅壳在 `models/xiyuan/xiyuan_furniture.py` 第 163 行附近生成。上游 `tools/site-geometry/layers.py` 第 150–181 行按单面面积和边界跨度筛选。曲面细分越密，每一片越小。即使椅壳本身足够大，组成它的单个三角面也容易低于筛选阈值。椅腿的面较长，大部分因此保留下来。

检查了三个网格的所有 173 个实例，每套四把。覆盖的是 692 把建模椅子，与游戏中已注册的 445 个座位属于两套统计。没检查的桌椅不能由此类推。

| 共享网格 | 套数 | 单把椅壳原面数 | 旧站和游戏包实收 | 每套当前 / 中景 / 近景面数 | 当前 / 中景 / 近景平均轮廓重合率 |
| --- | ---: | ---: | ---: | --- | --- |
| 曲背四人桌 168 | 33 | 3,221 | 2 | 784 / 784 / 4,064 | 69.1% / 96.4% / 99.7% |
| 浅蓝连体桌 89 | 104 | 2,877 | 2 | 660 / 656 / 3,601 | 75.3% / 96.4% / 99.6% |
| 橙色连体桌 90 | 36 | 2,877 | 2 | 596 / 594 / 3,572 | 75.2% / 95.8% / 99.6% |

整套桌椅从 2,713,844 面到 115,968 面。沿用 Blender 物件变换矩阵和站点坐标，以原顶点顺序、量化坐标、平涂色与材质逐面匹配站点包，再按游戏实际二次量化进入 scene.wsp。三个网格保留的面全部在运行时几何包里找到了。单靠实测不能证明画面里每一帧都加载、绘制了这些面。

其中椅壳含靠背一共 2,036,292 面，保留 1,384 面，表面积从约 365.62 平方米降至 2.04 平方米。剩余比例 0.557% 按三角面面积计算，含卷边和双层曲面。对照页另列正上方椅壳投影重合率和整套家具十二机位平均轮廓重合率。三种指标的分母不同。

## 试验怎样做

先按网格和材质分组，再按共享顶点拆出连通部件。同色却不连通的四个椅壳各有独立预算。近景对各件运行 meshoptimizer 边折叠。中景允许椅壳表面的小幅移动，规整细管按配对圆环重建，用更少的纵向边保住支点，省略过小的装饰件。把结果控制在同一套当前模型的面数内。模板只做一次处理，各实例共用。三个中景样件按原实例数展开合计 115,480 面。

以 320 × 320 正交投影测量十二个方向的整体轮廓，以 460 × 460 顶视投影比较椅壳。统计投影相交像素与合并像素之比。网页预览沿用原始顶点与匹配的保留面号，便于观察删面，未叠加第二次量化位移。可下载 JSON 中的 support 和 p95mm 是水平椅壳近似高度带的覆盖率和有交集像素的高度绝对差第 95 百分位，不能用作角色落座、碰撞安全或流畅度的验收。

后续接入应先给座面、靠背、支撑、脚垫和锚点赋予明确语义，在编译器里保护坐面和接触位置，再为不同观察距离选择模型。实际渲染还需测实例批次、显存、切换距离、跳变和材质。近景单套比当前版本更重，不能把全校一律切到近景。栏杆、轮胎、把手和洞口要按用途设置各自的检查。这里针对三种桌椅的几何识别规则仅供复核，不能充当通用自动打标。

## 从同一修订重跑

使用已安装项目依赖的引擎目录。准备固定修订的上游仓库、对应西园 Blender 文件、Blender 5.2、Python 3.13 与 NumPy。下列变量指向本机源文件。所有新输出进入独立目录。使用原站点提取命令生成 xy.json 和 xy.npz。若已有同版提取结果，可跳过 Blender 步骤。

```sh
export UP=../scau-wushan
export MODEL=../models/xy.blend
export OUT=local/fidelity/run01
mkdir -p "$OUT/source"
blender --factory-startup -b --disable-autoexec "$MODEL" --python-exit-code 1 -P "$UP/tools/site-geometry/extract.py" -- xy "$OUT/source"
node scripts/campus/decode.mjs "$UP" --audit-pair "$OUT/pair"
python -m unittest scripts.inspection.fidelity.test_lineage
python -m scripts.inspection.fidelity.lineage --source "$OUT/source" --pair "$OUT/pair" --layout "$UP/tools/site-geometry/layouts/xy.json" --out "$OUT/audit"
node scripts/inspection/fidelity/lods.mjs "$OUT/audit" "$OUT/compare"
node scripts/inspection/fidelity/export.mjs "$OUT/compare"
node scripts/inspection/fidelity/check.mjs "$OUT/compare"
```

最终页为 `compare/comparison.html`，需 WebGL 2。检验脚本断网打开实际文件，在桌面、平板和手机视口测试界面切换、旋转、复位、线框与数据下载。核对实例见 `audit/instances.csv`，完整配对和输入摘要见 `audit/lineage.json`。上游版本或模型改变后应新建检查，不能复用旧证据。

## 在同一游戏相机下复核

这份离线试验让桌椅回到真实的西园饮品店和食堂里。页面打开进入西园，顶部可切换「现版」「同预算」「近景增强」，桌面用 J 轮换。可沿用 WASD、鼠标或触屏摇杆移动，按 P 打开游戏内手机。要核对食堂可从手机地图进入西园餐厅，或在打开的地址末尾换成 `#campus.xy.dining` 并重新载入。可通过手机离开西园，也可以回来对照。室内阴影沿用原编译结果，试验只改变绘制列表，不添加交互、碰撞或遮挡源。新椅子不能据此认定可坐。试验页的拾取、来源和交互请以正式构建中的原场景为准。

上面的追溯和减面命令会输出 `audit/addresses.json` 与三种共享模板。先生成正式版和试验版，写入不同目录。导出会比对几何 SHA-256、正式程序和离线文件哈希，拒绝旧缓存、片段冲突和重复声明。

```sh
npm run build
node --test scripts/inspection/fidelity/selection.test.mjs
node scripts/inspection/fidelity/field.mjs "$OUT/audit" "$OUT/compare" "$OUT/field.html"
node scripts/inspection/fidelity/field-check.mjs "$OUT/field.html" "$OUT/paired"
node scripts/inspection/fidelity/field-play.mjs "$OUT/field.html" "$OUT/ordinary"
```

- 对 42 个几何段验证全部 115,968 个原三角面。仅在复核版为这些段生成临时索引，跳过属于相应实例的面。顶点数组和正式资产保持不变。切回原版恢复顺序绘制。一个面若匹配到多个实例或段内多个位置，追溯会失败。
- 三套模板的实例矩阵从 Blender 局部坐标直接转换到世界坐标。使用与现场相同的材质、室内光、反射与天气。只在原始物体至少一部分进入当前绘制队列时提交，另用各实例的包围球剔除。近景增强档在镜头距中心小于 6.5 米时进入近景，退出距离为 8 米。两档按模板批量绘制，最多增加 6 个实例批次。未采用交叉淡入，跨界仍可能看出轮廓变化。
- 「同预算」指 173 套家具的合计三角面从 115,968 降至 115,480，不代表每帧的三角面、显存或绘制调用相等。复核文件同时保留原资源与备选模型，不是删掉旧模型后重新打包的体积。近景档有意使用更高预算。未正式替换地图。
- `field-check` 在断网浏览器校验两种视口，依次到饮品店、食堂、篮球馆、再返回饮品店。每站三档切换后恢复原档，比对玩家位置、模拟时刻、相机和同次运行的 JPEG 哈希。计时含 GPU 读回，只可比较这批静态取景。`field-play` 在普通离线入口用真实键盘或模拟触屏测试移动、切换、打开手机和工具条避让。
