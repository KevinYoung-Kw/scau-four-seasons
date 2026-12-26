# 小蓝车库

[对照两款车模](../README.md) · [回到五山](../../README.md) · [在浏览器里骑](https://kevinyoung-kw.github.io/scau-wushan/play.html#gate) · [展示改装作品](../../docs/showcase/)

## 独立车模 · R57

[下载蓝贴款 .blend](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/ride-v1.0.0/blue.blend) · [下载绿贴款 .blend](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/ride-v1.0.0/green.blend)

用 Blender 打开 [blue.blend](blue.blend) 或 [green.blend](green.blend)，也可以把「小蓝 · 哈啰」集合追加到自己的场景。蓝贴款保留车把上的小立牌，绿贴款没有立牌。两款均为独立的可编辑网格，无外部文件依赖。

车头朝 +X，+Z 向上。按米建模，轴距 1.04 米，原点位于两轮轴心中点正下方。尺寸根据同类车估算。外观参考[华农校园报道中的照片](https://www.sohu.com/na/732359148_161795)，图案为示意，校名及品牌标识归原权利人。

## 网页骑行模型 · R69

![从网页几何导出的 R69 小蓝，隐藏骑手手臂后在 Blender 中渲染](../../docs/ride/bike.jpg)

[下载骑行模型 .glb](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/ride-v1.0.0/xiaolan.glb) · [骑行建模记录](../../src/campus/ride69/README.md)

这张图用的是网页骑行模型。导入 glTF 后可分别选中车架、前后轮、车把、车篮、前叉和仪表。只想看车就隐藏 Hands、Sleeves 和 Watch。材质名以 Enamel 开头的四项对应不同深浅的车漆。

GLB 是第一人称轻量网格的静态快照，底盘等部位已简化。转把、车轮和车表的动态由网页实现。重建这份历史网格时，在[旧版快照](../../docs/archive/letters.md)根目录运行 `node web/source/web/tools/export-bike.cjs`，输出在 `web/source/web/dist/xiaolan.glb`。
