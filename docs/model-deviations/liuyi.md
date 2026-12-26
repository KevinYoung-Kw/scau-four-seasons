# 六一运动场 · 东看台、器材室与球场接地

[现场进球门](https://kevinyoung-kw.github.io/scau-wushan/play.html#liuyi.kickoff) · [看台下](https://kevinyoung-kw.github.io/scau-wushan/play.html#district.liuyi.arrival) · [东南角器材室](https://kevinyoung-kw.github.io/scau-wushan/play.html#district.liuyistore.arrival)

采用 long45343 的 [#36 更新](https://github.com/KevinYoung-Kw/scau-wushan/pull/36)、[#41 实地校准](https://github.com/KevinYoung-Kw/scau-wushan/pull/41)及仓内已有的[燕山分区源码](../../src/districts/yanshan/model.py)。建筑细节的依据见[现场记录](../../src/districts/yanshan/evidence.md)。这一页记录分区进入游戏时的处理，尺寸均以米为单位。

[北弯小球门](https://kevinyoung-kw.github.io/scau-wushan/play.html#district.liuyiprops.arrival)与[器材清单](liuyi-props.md)对应同一组实体。四座侧门立柱外移到主场边线外 0.45 米，避免在界内碰柱。计分只使用原有的两个主场球门。

新版把旧篮球牌、沙坑和灯架的 1,052 个可见面及 92 个碰撞面从旧底图中撤下。[撤除脚本](../../engine/scripts/inspection/liuyi/withdraw.ts)按几何与碰撞指纹复核。远处卸载新模型时也保持撤除，避免旧物件突然出现。主场保留深浅交替的草带、白色主场线和两块半场的黄线，航拍和地面共用[场地轮廓](../../engine/src/view/grounds/pitchFit.ts)。

## 坐标和高度

六一局部地坪在整校 Blender 里高 3.10。运行时将整校高度减去 6.13，因此局部地坪是 −3.03。局部看台坐标为 x 向东、y 向北、h 向上。用以下换算核对踏步与看台实体。

```text
θ = atan2(−0.563, 202.762)
c = cos(θ)       s = sin(θ)
X = −234.20  + c·x − s·y
Y = −3.03    + h
Z = −626.657 − s·x − c·y
```

[整校采集器](../../src/districts/scene.py)给出的顶点已带水平位置和方向。此时只换轴、换地坪，避免第二次旋转。模型导出时移到局部中心以保持精度，在[实体表](../../engine/content/packs/campus.liuyi.json)用相同中心放回。

| 位置 | 现象和原因 | 处理与复查 |
| --- | --- | --- |
| 旧看台、器材室与球门 | 新分区、基础地形与旧建筑层在同一空间里各有几何或碰撞 | [替换索引](../../engine/scripts/inspection/liuyi/replaced.json)按三个源文件指纹撤下对应旧片。更换底图后先复查来源，保留已有入口。球门由场地参数生成，场地转向时也随之转动。 |
| 跑道弯道、球门后 | 南北弯有原始草坡穿过塑胶和混凝土。仅限制草面贴地仍会露出三角形。 | [草坡处理](../../engine/src/view/botany/trackBed.ts)沿外缘分割相交的地形面，只降低铺装下的顶点。沿[原有内外边](../../engine/scripts/inspection/liuyi/curb.ts)接回 203 段侧壁，保留相邻草坡与沙坑。 |
| 跑道、缓冲带与路缘 | 原地形网格间距为 2 米，窄路缘会让轮胎经过斜向边界时反复起落。 | [局部校准](../../engine/scripts/inspection/liuyi/grade.ts)按原模型区分跑道 −2.87、红色缓冲带 −2.94、混凝土 −2.97。718 个网格点保存修改前后高度，边缘连续过渡，保留球场及门框下的原支撑。 |
| 高处俯视 | 细长的实心铺装被归到细节层，白线投影不足一像素时会断开。 | 让 61 个含有原铺装的图块随地面显示。[线漆覆盖](../../engine/src/view/grounds/lanes.ts)仅用于六一对应批次。近处保留实测线漆，高处按原稿轮廓和打包后的涂漆面积计算像素覆盖。 |
| 看台下沿 | 跑道到原基座存在高差。第四条梯道靠着跳远区，整段加宽会遮住沙坑边和起跳板。 | 平台在局部 y −36 至 36 之间，通常从 x −3.05 到 −2.18，高 0.27。y 14.30 至 36 段外沿收到 x −2.4378，高度由 0.29 过渡到与首排基座齐平的 0.34。第四条梯道前沿单独放缓到 0.18 至 0.27，两侧各用 0.20 接回。显示和支撑共用几何。 |
| 北梯斜梁 | 原斜梁上缘露出首级踏面，角色在梯脚被拦。 | 仅在运行时转换时将斜梁上缘两端降到 2.24 和 −0.14。保留底面原有的 1.88 至 −0.18 斜度和梯下空间，十级踏面中心高度不变。 |
| 南北楼梯、看台梯道和顶层走道 | 支撑网格以厘米存储，板缝量化后可能漏空。楼梯单级最高约 0.24。 | 支撑面在接缝处共用边线，踏面前 0.06 范围做高差 0.04 的碰撞倒角。保留可见分缝和每级踏面中心高度。按 20 段扶手的轴线生成挡面。 |
| 器材室 | 旧入口在东北，实地校准后为东南角蓝框绿墙铁皮房。 | 保留 `district.liuyistore.arrival`，移到局部 (−2.2, −49.2, −0.047)，朝向北面入口。东北原建筑和碰撞一同撤下。 |
| 器材室台基 | 东侧旧草坡穿过混凝土地坪和门前散水。 | 在 [草坡处理](../../engine/src/view/botany/trackBed.ts) 中沿 x −231.75 切开同一页的 8 个草面，保持坡顶，增加 16 个三角形。只调整建筑东侧 x −232、z −576 至 −568 的 5 个底层网格点。台面高 −2.99，脚下由模型自身的混凝土地坪支撑。 |
| 入口和座位 | 混凝土长凳没有单个座位编号，平台上方直接落点的净空有限 | 入口放第三条梯道下的跑道边。按五排坐面高度从低到高编号，四条 1.44 米通道留空。席距按 0.69 米估算，生成 460 个可坐位置。这是游戏交互点的数量，不能推算实际场馆容量。 |
| 电子屏与场地 | 原模型提供屏体。活动需要时钟、队名、比分和球网 | 复用同一块屏体。常态显示校园时间，开赛时显示比分。器材室保留建筑外观和实体碰撞，未添加室内玩法。 |

## 复建与验收

在仓库根目录，使用已安装 Python 建模依赖及 Node.js 依赖的环境运行。默认只核对产物。确认构件、入口和底图来源后，给第一条命令加 `--install` 才会写回引擎。

```sh
python3 -I -B engine/scripts/inspection/liuyi/stadium.py
cd engine
node --import tsx scripts/inspection/liuyi/grade.ts
node --import tsx scripts/inspection/liuyi/curb.ts
node --import tsx scripts/campus/paving.ts
node --import tsx scripts/inspection/liuyi/ride.ts
node --import tsx --test tests/liuyi-track.test.ts tests/paving.test.ts tests/map-models.test.ts tests/map-district-catalog.test.ts tests/transfers.test.ts tests/football.test.ts
```

构件按分区里的名字选取，增加装饰件不会让墙错用下一个网格。改名、座面排数或高度变化时，检查 [stadium.py](../../engine/scripts/inspection/liuyi/stadium.py) 的来源选择和实际踏面。实机要从跑道沿四条梯道走上顶排，在不同分段坐下再起身，确认人和球不会被旧门框挡住。

[通行检查](../../engine/scripts/inspection/liuyi/ride.ts)覆盖步行、蓝车和自行车。南北弯各走一次内道和外道，并双向越过两侧路缘，合计 24 条路线。按八道中心各 700 点抽查支撑，外道中心最大误差约 5.53 厘米。混凝土边的视觉台阶在受力网格中按坡面过渡。

完成校园构建后，在 `engine` 目录运行以下命令。取景脚本使用本地 Chromium，输出竖屏触摸视口和桌面截图、帧时、图块加载取消计数及俯拍线漆对比。每组沿中圈、中线、禁区线和禁区弧采样 614 处，与线两侧一米的草地亮度比较。触摸视口用于复核屏幕比例和取景，性能数字来自运行 Chromium 的设备。

```sh
node scripts/inspection/liuyi/track.mjs dist/worlds/campus local/liuyi-check --interrupt --proof
```
