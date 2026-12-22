# 五山引擎的代码和素材

可以在自己的 Fork 修改和构建，遵守相应许可证后也可以分发。包清单中的 `private: true` 用于防止误发到 npm，GitHub 上的源码可以直接克隆。

## 程序

- 项目原创的运行时、客户端、编译器、工具和测试代码默认为 [MIT](LICENSE-MIT)。带有文件级 SPDX 或独立声明的部分沿用原许可。
- 由校园建模脚本改编的部分导入器、检查器和场景组件标明 [GPL-3.0-only](content/campus/LICENSE)。分发这些部分时保留原许可、作者记录和相应源码。根目录的建模脚本见[仓库授权说明](../REFERENCE.md#使用与商用)。
- Three.js、Rapier、Lucide、uqr 等依赖版本见 [package-lock.json](package-lock.json)。构建时汇入各依赖声明，网页目录提供 `NOTICE.txt`，单文件版内嵌同一份说明。

## 资源

| 范围 | 来源与使用边界 |
| --- | --- |
| 模型、地图、路网、校徽和标识 | [校园来源](content/campus/CREDITS.md) · [原始文件摘要](content/campus/upstream.json) · [地形](../src/campus/terrain74/CREDITS.md)。保留原数据许可及署名。校徽、名称和标识归各自权利人。 |
| 车辆 | [购物车](art/vehicles/campus-cart.json)和[小巴](art/vehicles/zijing-shuttle.json)保留作者与 GPL-3.0-only。其他车辆按各自记录，详见[车坊来源](art/NOTICE.md)。 |
| 人物、动作与衣装 | [基础拓扑和 CC0 记录](art/atelier/NOTICE.md) · [角色和动捕](art/NOTICE.md) · [动作来源](docs/clip-import.md)。原始网格、动捕数据和生成式服务输出遵循各自声明。 |
| 声音、过场与生成美术 | [音效切片](content/audio/index.json)、加载动画图层和角色原画为游戏内容。与角色、衣装及其他服务输出一样，程序的 MIT 许可不授予独立素材包、训练数据或标志的再许可。 |
| 星湖回响音游机 | [机台图集与录音署名](art/ripple/NOTICE.md)。三段 BarkTunes 录音按 CC BY 4.0 授权，保留作者、曲名、来源、许可和剪辑说明。 |
| 字体 | 见 [字体声明](content/authoring/districts/licenses/)。 |

编译和运行无需第三方生成服务凭据。可选的美术重制工具需要作者自己的素材及相应服务权限。生成服务的账户信息、未发表的素材原件和项目外个人资料不随仓库提供。
