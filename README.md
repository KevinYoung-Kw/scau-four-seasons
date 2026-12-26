# 五山 · Wushan

《游历五山》是一款社区共建的开源网页游戏。我们用 Blender 重建华南农业大学五山校区，用[五山引擎](engine/)把骑车、踢球和联机约赛带进校园。

**[进入游戏](https://kevinyoung-kw.github.io/scau-four-seasons/play.html)** · [地图选点](https://kevinyoung-kw.github.io/scau-four-seasons/explore.html) · [指南](docs/play/) · [美术库](https://kevinyoung-kw.github.io/scau-four-seasons/art/) · [共建](CONTRIBUTING.md)

<a id="校园漫游"></a><a id="骑小蓝或小黄"></a><a id="成果展示"></a>

[![《游历五山》游戏实景，骑小蓝穿过华农牌坊](docs/play/gate.webp)](https://kevinyoung-kw.github.io/scau-four-seasons/play.html#campus.gate)

<a id="用模型做点好玩的"></a><a id="五号楼"></a><a id="五山作品展"></a>

## 用五山的模型做地图

欢迎用这里的校园模型制作 **Counter-Strike 2（CS2）** 地图或 **《求生之路 2》（L4D2）** 合作关卡。

可以先下载 [五号楼](https://github.com/KevinYoung-Kw/scau-four-seasons/releases/download/blender-v1.0.0/Demo-five-layers.blend) 或 [综合体育馆](https://github.com/KevinYoung-Kw/scau-four-seasons/releases/download/blender-v1.0.0/Demo-arena.blend) 的 Blender 工程，也可以[按地点找模型](docs/REBUILD.md)。发布时在创意工坊简介或制作名单里注明出处，可直接复制下面的署名。

```text
校园模型来自开源项目「五山 · Wushan」
由 KevinYoung-Kw 和社区贡献者制作
https://github.com/KevinYoung-Kw/scau-four-seasons
```

有单独署名或许可要求的素材，请一并遵守[原件说明](REFERENCE.md#使用与商用)。欢迎把地图链接贴到[五山作品展](docs/showcase/)。

<a id="选一件想做的事"></a><a id="自己写第一个玩法"></a><a id="成就系统--五山足迹"></a><a id="完善校园模型"></a><a id="建模进度"></a>

## 参考与共建

- **补资料**　[发照片或线索](https://github.com/KevinYoung-Kw/scau-four-seasons/issues/new?template=campus.yml)，写清地点、年份和朝向。
- **改模型**　[在十区地图找楼](docs/progress/districts/)，[单独取出再放回](tools/site_patch/)，核对接地和通行。
- **写玩法**　跟着[长椅示例](game/README.md#先跑一次)写第一个 JSON 玩法，再加[成就](game/FOOTPRINTS.md)。
- **改引擎**　先查[现有能力](docs/REUSE.md)，再改[物理](engine/docs/physics.md)、[交互](engine/src/systems/)或[渲染](engine/src/view/)。

按[贡献指南](CONTRIBUTING.md)向 `main` 提交 PR。[共建手册](REFERENCE.md)里有模型拆解、来源和复建步骤。使用 AI 协作时，先读 [AGENTS.md](AGENTS.md)。

<a id="复刻自己的校园"></a><a id="预览自己的完整网站"></a>

## 从源码启动

安装 Node.js 22 或 24。运行游戏无需安装 Blender。

```sh
git clone --depth 1 https://github.com/KevinYoung-Kw/scau-four-seasons.git
cd scau-four-seasons/engine
npm ci
npm run dev
```

打开 [本地游戏](http://127.0.0.1:4187/)。[五山引擎](engine/)使用 TypeScript、Three.js 和 Rapier。[整站构建](tools/landing/)和[独立试车场](engine/docs/physics.md#可选试车场)可按需运行。

<a id="使用与商用"></a>

---

社区共建，非学校官方项目。 [代码与模型许可](REFERENCE.md#使用与商用) · [素材署名](engine/content/campus/CREDITS.md) · [问题反馈](CONTRIBUTING.md#遇到问题)
