# 东区运动场北侧与紫荆桥东引道合版

这两个区域分别保留 [TS-013 装配说明](../../../../docs/model-deviations/taishan-northfield.md)和[桥东引道装配说明](../zijingeast/README.md)。单独复建模型时用各自的安装器写入对应条目。按顺序装配两区后，在同一份游戏数据上重建航拍底图、分区贴图和来源索引，避免用一条支线的整张地图覆盖另一条。

## 检查能否走进去

从仓库的 `engine/` 执行。存档校验脚本需要本次合版前的 Git 基线 `1e58a39`，只用于复核这次迁移。浅克隆可直接运行测试。

```sh
node --import tsx scripts/inspection/northEast/checkpoints.ts
node --import tsx --test tests/{partitions,map-northfield,eastapproach,map-models,pathing,fleet}.test.ts
python3 -IB ../tools/ci/terrain.py world
```

旧存档继续使用原实体和原锚点。前一版运动场、包含引道的预览以及合版前的正式地图都需要按两区的接触面重新判定落脚状态。车辆没有搬家的情形，不应重新排车。

## 找出闪烁的位置

先按仓库首页说明将本地构建服务开在 8765 端口。在 `engine/` 执行以下命令。第二个参数也可换成本地单文件 HTML 的路径。每次比较使用同一浏览器、相同视口和同一批机位。

```sh
node scripts/inspection/flicker.mjs scripts/inspection/northEast/views.json http://127.0.0.1:8765/play.html local/frames --sources
node scripts/inspection/flicker.mjs scripts/inspection/northEast/views.json http://127.0.0.1:8765/play.html local/touch --touch
```

[机位表](views.json)每行依次为名称、传送点、眼睛坐标、目标坐标、垂直视角和游戏时间。命令末尾加 `junction motor pool stair-wall` 可单测路口、花箱、游泳场西南入口、地库步梯。触屏参数模拟浏览器视口与输入方式。

读 `wobble.json` 时先确认 `stillChanged` 为 0。脚本固定世界时钟和角色，沿视线每次移动 1 毫米，取 9 帧。各像素亮度变化超过 30/255 且方向交替才累计。数组 `ratings[2]` 记录至少跳变三次的像素数。`--sources` 会对高频区域取样，按屏幕坐标列出命中的几何层。透明纹理、细杆、树叶边缘也可能出现跳变，判断共面需要复核材质、世界坐标和相机距离。

## 建模时优先消除重叠

1. 运动场色块、标线、排水沟等处先扣掉被遮挡的底面。地表有坡度时，让标线跟随三角网格。对同一面，保留一个可见材质。
2. 连续的路面或标线若被切成细三角，在对应 glTF 节点的 `extras` 写入 `{"keepSurface": true}`。这个标记保留分区内的完整三角面，仍按镜头剔除整个分区。多材质节点可以给子网格显式写入 `false`。门牌文字沿用 `siteZone: "sign"` 和 `keepGlyphs: true`。避免把整座楼、所有灯杆或整批栏杆标记为连续面。
3. 对照原始模型、装配偏差、碰撞、导航和游戏实机图。改变接触层后要检查附近已有的门口和路径。调整纯渲染饰件时，复核原有的碰撞与行走支撑保持不变。
