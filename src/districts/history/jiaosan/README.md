# 第三教学楼 · 西入口、双庭与东圆厅

[历史建筑区 LS-026](../../../../docs/progress/districts/audit/history.md) · [取材与待核尺寸](../evidence.md)

从空场景独立复建教三，使用局部米制坐标，X 向东，Y 向北，北门平台为零标高。整校已有 [R41 教三](../../../campus/r41/teaching.py)，本目录只供单楼复核。不要把两份楼体叠放。

[游戏里的教三](https://wushan.kw-aigc.cn/#jiaosan)。旧版通过[整合层](https://github.com/KevinYoung-Kw/scau-wushan/blob/wushan-letters-archive-20261220/tools/site-geometry/README.md)移除覆盖区内的旧 R41 楼体，保留原共享车位。

## 西入口

左列是本单楼校准前的 V15，右列是 V16。两列使用相同的正交相机。立面图朝东看，左边为北。俯视图上方为北，左侧为西。

| V15 | V16 |
| --- | --- |
| ![西立面原比例](west-v15.jpg) | ![西立面校准后](west-v16.jpg) |
| ![西入口俯视原比例](west-plan-v15.jpg) | ![西入口俯视校准后](west-plan-v16.jpg) |

两侧挑廊相向的边缘在 Y 13.50 和 31.50 米，卫生间外墙在 Y 15.50 和 29.50 米。18 米开口中间占 14 米，南北各留 2 米挑空。外墙基准面从西端退入 3 米。横廊从两侧接入卫生间，饮水机靠天井一侧。门前净宽 2.05 米，横廊净宽 4.10 米。沿门前平台下五级回到主走廊。

| 从西口看南边挑廊与售货机 | 从树庭看饮水区背面与架空层 |
| --- | --- |
| ![P15 门侧平台](P15.jpg) | ![P01 树庭](P01.jpg) |

## 在仓库根目录复建

使用 Blender 5.3.1 自带的 Python，选一个新的本地输出目录。生成器会清空当前场景，请按下列后台命令单独启动。工程同名时停止。Windows 默认使用系统等线字体，在其他环境可设置环境变量 `JIAOSAN_FONT` 指向本地中文字体文件。找不到字体时使用内置字体，中文可能缺字。

```sh
blender --factory-startup -b --python-exit-code 1 -P src/districts/history/jiaosan/build.py -- ../js16
blender --factory-startup -b ../js16/jiaosan3-v16.blend --python-exit-code 1 -P src/districts/history/jiaosan/verify.py
blender --factory-startup -b ../js16/jiaosan3-v16.blend --python-exit-code 1 -P src/districts/history/jiaosan/render.py -- west west-plan P14 P15 P01 P23 P29 --save --jpeg --res 900x1200 --samples 20
blender --factory-startup -b ../js16/jiaosan3-v16-day.blend --python-exit-code 1 -P src/districts/history/jiaosan/verify.py
```

- `build.py` 载入同目录模块。西端平台、教室和西立面见 `_b2.py`，卫生间和饮水区见 `_courts.py`，架空层和高差见 `_levels.py`。
- `render.py` 从纯模型生成日景机位，默认相机为 P14。可从 P01 至 P29 点选。再次出图时去掉 `--save`。图片保存在输出目录的 `renders/`，低于 650 像素宽的预览保存在 `preview/`。
- `verify.py` 从工程网格读取标高和间距。通过后在工程旁写入 `model-levels.json`。两份工程各通过 21,836 次射线检查，另有尺寸断言。检查覆盖二至六层的门槛、挑空、踏步、横廊、卫生间入口和饮水机前通道。射线只覆盖取样点。
- V16 共 1,157 个网格对象，按对象累计约 1,115 万个三角面，未展开修改器。绿植、栏杆、室内设备和课桌椅适合近景。网页接入前应制作简化外壳，重复构件改用实例，室内按楼层加载。本次未改网页、分区主入口或整校装配。
