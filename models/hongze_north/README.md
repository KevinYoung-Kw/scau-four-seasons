# 华农五山 · 洪泽湖北岸

两栋楼是可单独导出的外观模型，未写入整校工程。复建后打开 rebuild/Hongze-North.blend，在时间轴点选 1 至 9 帧切换相机。两栋楼、场地和相机分别位于 LS-011、LS-010、SITE 和 CAM 集合。工程自带程序材质和网格，使用 Blender 5.2.2 LTS 制作，无需联网、贴图、外部字体或插件。保存时使用 CPU，打开工程不会自动启动渲染。

| 帧 | 机位 | 帧 | 机位 | 帧 | 机位 |
|---|---|---|---|---|---|
| 1 | 13 号楼临湖正面 | 2 | 12 号楼临湖正面 | 3 | 两栋楼同框 |
| 4 | 13 号楼门廊 | 5 | 13 号楼东南侧 | 6 | 12 号楼西南侧 |
| 7 | 13 号楼照片参考位 | 8 | 垂直俯视 | 9 | 湖岸全景 |

单楼 GLB 以各自平面轮廓中心为原点，正面朝 Blender 本地 −Y。整片 GLB 保留两楼相对位置和周边配景。GLB 使用基础色、粗糙度和金属度，省略 Blender 特有的程序砖纹、毛石、倒角修改器、机位和光照。相近树冠复用枝叶网格。整片场景面数较高，网页接入前建议分层加载、简化植被。

正面保留可见砖缝和毛石基座。瓦面、玻璃、长椅木纹与水面采用程序材质。路缘收口、长椅螺钉、落叶和岸边草叶属于场景布置，使用固定随机种子生成。

## 比例和证据

按[项目底图](https://github.com/KevinYoung-Kw/scau-wushan/blob/6c6653cef66d13349e39ab5c79fb42221149d3ab/src/campus/terrain74/inputs/geo/base.json)的米制平面坐标布置。整片局部坐标加 (−655.928, −158.550) 米得到项目东、北向坐标。13 号楼局部 (0, 0)，12 号楼 (−49.224, −1.883)，经旋转近似对齐南边线。门前地坪统一暂设为 0。接入整校前须在约定版本测量原点和高差、替换旧楼体、检查台阶及门口通行。

- LS-011 校友之家使用 [OSM 857432476](https://www.openstreetmap.org/way/857432476) 约 26.65 × 10.06 米的轮廓作为尺度参考。依照[华农官网临湖照](https://scau.edu.cn/2025/0220/c18772a399727/page.htm)和[校友会今昔照片、屋顶说明](https://scauxyh.scau.edu.cn/14987/list.htm)建模。保留二层退进、宽窗、左侧凹口、前廊、梯步、石基、花台和绿色庑殿瓦顶。屋脊高度约 10.63 米，属于推估。脊饰简化，铭文留空。
- 机位 7 参考 [Jukcyun 于 2020 年拍摄的 13 号楼照片](https://commons.wikimedia.org/wiki/File:华南农业大学13号楼.jpg) 的定位与等效 26 mm 焦距。按楼心以南约 22.5 米初设，拍摄高度与俯仰为估值，未做像素级配准。需要与原照比对时选 4∶3 画幅。
- LS-010 体育教研部使用 [OSM 383469184](https://www.openstreetmap.org/way/383469184) 约 22.9 × 11.25 米的轮廓。[校方同页正面照](https://scau.edu.cn/2025/0220/c18772a399727/page.htm)可见三排窗，按三层表现，保留两端门洞、窗棂、雨篷、雨水管和花台。屋脊约 13.64 米。项目原通用楼体暂估两层，层数和内部标高待核。[2017 年照片](https://commons.wikimedia.org/wiki/File:South_China_Agricultural_University_Building_No._12.jpg)可补充核对。
- 侧墙、背面、屋面坡度、层高、门内可见楼梯、台阶数量和尺寸均为近似。未建完整室内或校内碰撞。13 号楼门旁无可确认的题字，保留空白饰板。
- 洪泽路及局部岸线参考项目内道路与水面。植被、长椅、路面细部和灯光为效果展示布置。没有建周围全部楼栋。校图见[华农校园地图](https://www.scau.edu.cn/17991/list.htm)。[卫星影像](https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/18/113729/213608)用于核对环境，树冠遮挡部分建筑。
- 数据署名 © [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)，ODbL 1.0。参考资料沿用各自署名和许可，工程未打包参考照片和卫星影像。Python 生成脚本按 GPL-3.0-only 提供。

## 本地复建和检查

从本目录打开 PowerShell。生成脚本需要全新的后台进程。若输出已存在，请换一个空的输出目录。以下命令仅复建、检查或做 CPU 小图预览。

~~~powershell
$bl = (Get-Command blender).Source
& $bl --factory-startup -b --disable-autoexec --python-exit-code 1 -P build.py -- rebuild --glb
& $bl --factory-startup -b --disable-autoexec rebuild\Hongze-North.blend --python-exit-code 1 -P verify.py
& $bl --factory-startup -b --disable-autoexec rebuild\Hongze-North.blend --python-exit-code 1 -P preview.py -- small 8 1024 01 02 09
~~~


## 出图与接入范围

在当前目录运行上面的命令，输出到新的空目录。小图用于快速检查构图。正式样张使用 Blender 5.2.2 LTS、Cycles 和 OptiX，长边 4096 像素，16 位 RGB PNG。自适应采样设为 32 至 4096 次，噪声阈值 0.009，最多反弹 12 次，使用 OpenImageDenoise。

本目录提供单独复建的模型，未覆盖校园母工程、地面、碰撞或线上站点。导入整校前仍需在同版本副本中复核位置、高差、遮挡与通行。请将生成的工程和导出文件留在本地。
