# 五山人物与服装

「初夏」的人物为项目设计的虚拟角色。岑阳、林澈、乔一的原画和替换装使用 ImageGen 辅助设计。角色网格、材质与原始绑定来自腾讯混元 HY 3D 和 HY Rigging 的项目生成任务。五山引擎将原始表面与权重重新配准，裁出可复用的头部、双手、下身和外衣。眼睑、视线与手部动作在运行时驱动。

试衣间的环顾和招手使用项目通过 HY Motion 生成并重定向的动作。指路、谈话和部分校园手势使用 CMU 的人体动作数据。步行和蹲起由五山动作控制器合成。具体动作、原始 SHA-256 和署名见 art/takes、src/systems/clips/samples 和 docs/clip-import.md。

The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.

原版学生基础网格使用 Mint 的 Young Man in White T-Shirt，来源与 CC0 记录见 docs/avatar.md。该记录仅对应原有基础资源。引擎代码许可不授予其他美术文件或动作的转载、转售与再许可权。使用这些资产时请保留来源和各自的生成、授权记录。

## 校园购物车

黑色钢丝网购物车由 FeiYi-od 设计，来源为 [校园购物车投稿 #26](https://github.com/KevinYoung-Kw/scau-wushan/pull/26) 的 [建模源码](https://github.com/FeiYi-od/scau-four-seasons/blob/a917ce32c5ed279934b68af8b37f69671c7b819b/models/campus_cart/cart.py)。五山引擎于 2026 年 12 月 20 日将结构尺寸、弯管、网篮、脚轮剖面和材质整理为可编辑的 art/vehicles/campus-cart.json，按 GPL-3.0-only 提供，许可全文见同目录 GPL-3.0-only.txt。网页与离线版的来源说明收录许可全文及可编辑的 Campus-Cart JSON。场景和参考照片未随车体引入。

前网下翻、侧栏张开和坐入车筐的演示机构为五山引擎在原作基础上的游戏交互改编。

## 五山车坊

由 Qiongkura 投稿的 [校园载具 #31](https://github.com/KevinYoung-Kw/scau-wushan/pull/31) 提供造型与原始建模代码，版本 [3a70d7d](https://github.com/KevinYoung-Kw/scau-wushan/tree/3a70d7d46b01bb1e0be152913b00b12a4523b9a6/src/campus/addons/fleet)，按 MIT 提供，许可及版权声明见 [LICENSE-MIT](../content/campus/LICENSE-MIT)。五山引擎为驾驶适配了部件转轴、座舱、仪表与网格精度，使用校园虚构车名。改编范围与来源指纹见 [五山车坊导入记录](../docs/campus-fleet76.md) 和各车 content/vehicles/f76*.json。

## 校园小巴

紫荆 04 与泰山 9 来自 FeiYi-od 的[投稿 #29](https://github.com/KevinYoung-Kw/scau-wushan/pull/29)。保留车辆与站牌，补入转向、轮轴和座位。可编辑来源、改编与作者记录见 [zijing-shuttle.json](vehicles/zijing-shuttle.json)，按 GPL-3.0-only 提供。

## 环境与动作声音

[音效索引](../content/audio/index.json)记录使用豆包音频模型生成的原片摘要与游戏切片。随游戏提供处理后的音效、切片脚本及音库构建工具。生成素材不适用程序的 MIT 许可。

## 手机与衣柜

[手机图集](handset/README.md)使用 Gemini Nano Banana 3 辅助生成并由本项目排版处理，保留独立美术来源，程序的 MIT 许可不覆盖该生成图集。GitHub 标志来自 Octicons，出处与 MIT 声明见 [appMarks.ts](../src/ui/appMarks.ts)。壁纸、手机外壳、帽子与发饰为引擎程序绘制和建模，玩家拍摄的自选壁纸只保存在本地。

## 五山足迹

[足迹图集](footprints/README.md)中的图标使用 Gemini Nano Banana 3 辅助生成，由本项目分离透明通道、裁切和排版。封面为《游历五山》中的实景取景，保留各场景原有的素材与作者署名。程序的 MIT 许可不覆盖生成图集或校园美术。
