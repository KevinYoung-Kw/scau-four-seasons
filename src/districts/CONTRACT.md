# 五山分区协作接口

精修已有 Blender 建筑可按[局部取件和回装](../../tools/site_patch/README.md)操作。对象锚点、楼层基面、可站立碰撞面各自记录。保留底本高程，回装已经定位的构件时不再叠加站点平移。[实测偏差和成因](../../docs/model-deviations/)随模型改动一起提交。

按[校园的十个片区](../../docs/progress/districts/README.md)找目录。例如泰山 7 栋在 [taishan/model.py](taishan/model.py)，同区超市有单独的 [shop.py](taishan/shop.py)。沿用现有的生成脚本、进度、参考资料和测试。新站点需要单独登记、试装和导出。

先读校方图、现有网格、地图，确认盯的是同一栋楼同一侧。参考不足处保留缺口。不得靠生图、文字假牌楼或猜整层楼补空。新构件为真实立体面，避免整楼叠加、贴面共面和堵路。优先补沿路在 1.6 米视野里可读的形体。数据来自公开地图、实拍或有来源的设计推定。不得拷入网络照片，链接及页码写在 evidence.md。

## model.py

只需实现 build(m)。运行 Python 3.13，标准库最稳妥。m 为共用收集器。所有几何坐标使用五山局部米制，X 东 Y 北 Z 上。每个站点开头调用一次 m.site，必须给出一处真实可寻的平面点，后续所有几何的 X、Y 是全校坐标，Z 相对该站点的同一水平基面。装配时只整体平移，各站点可独立调整。来自 terrain74/blocks.json 的编号字符串可用于锚定被加强的建筑。取不到有效地坪时保留地表估计。不要改变道路、地面或全校资产。

```python
def build(m):
    m.site('unique-id','中文站点名',(x,y),pad='614119192') # pad=None 时按 (x,y) 地表。每个站点唯一 ID
    m.box('构件',(x,y,z),(长度,宽度,高度),'stone',yaw=0) # 中心坐标，绕 Z 弧度
    m.beam('构件',(x1,y1,z1),(x2,y2,z2),横向宽度,纵面厚度,'steel') # 任意方向
    m.cylinder('构件',(x1,y1,z1),(x2,y2,z2),半径,'steel',sides=12)
    m.mesh('构件',[(x,y,z),...],[(0,1,2),...],'brick') # 带顺序、外法线、三角或简单凸多边形
```

材质键 stone, granite, concrete, plaster, cream, brick, red, tile, green, steel, dark, brass, glass, wood, white, blue, rubber, asphalt, leaf, earth, paint。也可使用 #RRGGBB。每个构件名可重复，按同一用途归组。早期轻量分区以 6 万三角面为参考，已有局部测试的预算请保留。精细模型请说明主要开销及网页简化方式。每区可有多个站点。每区的 model.py 可以在 .py 同级读取 JSON。在仓库根目录运行 `python3 -B src/districts/scene.py taishan` 可检查泰山主入口的网格。该命令会执行指定分区的代码，单独的超市、芷园等还需跑各自测试，见 [R78 复查](facade78/README.md#复查)。

## status.json

每次阶段推进更新，使用 UTF-8。stage 可选 unstarted / checking / building / built / integrated / checked，后两者由总装登记。links 是参考网址或当前校内依据的短路径。view 是方便现场巡看的 XY 及朝向的 XY，不带高度。需要时可加字段。

```json
{"id":"huashan","name":"华山","owner":"huashan","stage":"checking","focus":"教一与教二","sites":[{"id":"unique-id","name":"站点名","xy":[0,0],"ids":["614119192"],"view":[0,0,1,1],"done":["..."],"todo":["..."],"estimate":["..."],"links":["..."]}],"gaps":["..."]}
```

区域进度只记有依据的完成项。仓库内有[校园地图](../campus/terrain74/inputs/geo/base.json)、[建筑轮廓](../campus/terrain74/inputs/terrain74/blocks.json)和 [R78 局部装配数据](facade78/fit.json)。坐标转换 X=(经度-113.353)*102400，Y=(纬度-23.160)*110750。
