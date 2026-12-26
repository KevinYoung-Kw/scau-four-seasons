# 游历五山

**在浏览器里游历华南农业大学。** 骑小蓝穿过牌坊，到六一运动场踢球，或者约朋友去体育馆打羽毛球。游戏、[五山引擎](engine/)和 [Blender 校园模型](docs/REBUILD.md) 都在这里开源共建。

**[进入游戏](https://wushan.kw-aigc.cn/play.html)** · [选点](https://wushan.kw-aigc.cn/explore.html) · [指南](docs/play/) · [美术库](https://kevinyoung-kw.github.io/scau-wushan/art/) · [共建](CONTRIBUTING.md) · [贡献者](#contributors)

<a id="校园漫游"></a><a id="骑小蓝或小黄"></a><a id="成果展示"></a>

<a href="https://wushan.kw-aigc.cn/">
  <img src="docs/play/wushan.jpg" width="100%" alt="游历五山 · SCAU 开源 3D 校园游戏与建筑模型共建计划，骑小蓝驶向华南农业大学牌坊">
</a>

*Explore South China Agricultural University (SCAU) in Guangzhou. Play [in your browser](https://kevinyoung-kw.github.io/scau-wushan/play.html), build with [Wushan Engine](engine/) or reuse the [campus models](docs/REBUILD.md).*

## 从牌坊出发

<a href="docs/play/scenes/">
  <picture>
    <source media="(prefers-reduced-motion: no-preference)" type="image/avif" srcset="docs/play/scenes/ride.avif">
    <img src="docs/play/scenes/gate.webp" width="100%" alt="网页实机短片，骑小蓝穿过华农牌坊，途经西园、惠泽亭和紫荆桥东">
  </picture>
</a>

[下载实机短片 · 21 秒 / 60 fps](https://github.com/KevinYoung-Kw/scau-wushan/raw/refs/heads/main/docs/play/scenes/wushan.mp4)　[看西园、宿舍和载具近景](docs/play/scenes/)　[从牌坊开始玩](https://kevinyoung-kw.github.io/scau-wushan/play.html#campus.gate)

<a id="用模型做点好玩的"></a><a id="五号楼"></a><a id="五山作品展"></a>

## 用五山的模型做地图

欢迎用这里的校园模型制作 **Counter-Strike 2（CS2）** 地图或 **《求生之路 2》（L4D2）** 合作关卡。

可以先下载 [五号楼](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/Demo-five-layers.blend) 或 [综合体育馆](https://github.com/KevinYoung-Kw/scau-wushan/releases/download/blender-v1.0.0/Demo-arena.blend) 的 Blender 工程，也可以[按地点找模型](docs/REBUILD.md)。发布时在创意工坊简介或制作名单里注明出处，可直接复制下面的署名。

```text
校园模型来自《游历五山》
https://github.com/KevinYoung-Kw/scau-wushan#contributors
```

请把使用的楼栋和原作者写进制作名单，按[原件许可](REFERENCE.md#使用与商用)保留署名、许可和所需源码。欢迎把地图链接贴到[五山作品展](docs/showcase/)。

<a id="选一件想做的事"></a><a id="自己写第一个玩法"></a><a id="成就系统--五山足迹"></a><a id="完善校园模型"></a><a id="建模进度"></a>

## 参考与共建

- **补资料**　[发照片或线索](https://github.com/KevinYoung-Kw/scau-wushan/issues/new?template=campus.yml)，写清地点、年份和朝向。
- **改模型**　[在十区地图找楼](docs/progress/districts/)，[单独取出再放回](tools/site_patch/)，核对接地和通行。
- **写玩法**　跟着[长椅示例](game/README.md#先跑一次)写第一个 JSON 玩法，再加[成就](game/FOOTPRINTS.md)。
- **改引擎**　先查[现有能力](docs/REUSE.md)，再改[物理](engine/src/kernel/physics.ts)、[交互](engine/src/systems/)或[渲染](engine/src/view/)。

按[贡献指南](CONTRIBUTING.md)向 `main` 提交 PR。[共建手册](REFERENCE.md)里有模型拆解、来源和复建步骤。使用 AI 协作时，先读 [AGENTS.md](AGENTS.md)。

<a id="复刻自己的校园"></a><a id="预览自己的完整网站"></a>

## 从源码启动

安装 Node.js 22 或 24。运行游戏无需安装 Blender。

```sh
git clone --depth 1 https://github.com/KevinYoung-Kw/scau-wushan.git
cd scau-wushan/engine
npm ci
npm run dev
```

打开 [本地游戏](http://127.0.0.1:4187/)。[五山引擎](engine/)使用 TypeScript、Three.js 和 Rapier。要同时预览首页和校园地图，请按[整站构建指南](tools/landing/)运行。

## Contributors

按 GitHub 用户名排序。点击作品可以看到原始投稿或提交。

<!-- contributors:start -->

| Contributor | 参与的部分 |
| --- | --- |
| <img src="https://avatars.githubusercontent.com/u/125789320?s=56" width="26" height="26" align="absmiddle" alt=""> [endneverend](https://github.com/endneverend) | [启林南 37 栋科创展厅与计维工作室](https://github.com/KevinYoung-Kw/scau-wushan/pull/22) |
| <img src="https://avatars.githubusercontent.com/u/139564133?s=56" width="26" height="26" align="absmiddle" alt=""> [FeiYi-od](https://github.com/FeiYi-od) | [紫荆小巴](https://github.com/KevinYoung-Kw/scau-wushan/pull/29) · [紫荆桥](https://github.com/KevinYoung-Kw/scau-wushan/pull/51) · [泰山快递服务中心](https://github.com/KevinYoung-Kw/scau-wushan/pull/56) · [东门](https://github.com/KevinYoung-Kw/scau-wushan/pull/57) |
| <img src="https://avatars.githubusercontent.com/u/249662962?s=56" width="26" height="26" align="absmiddle" alt=""> [Fnw-quqi](https://github.com/Fnw-quqi) | [东区运动场北侧](https://github.com/KevinYoung-Kw/scau-wushan/pull/59) · [紫荆桥东引道](https://github.com/KevinYoung-Kw/scau-wushan/pull/60) |
| <img src="https://avatars.githubusercontent.com/u/149243485?s=56" width="26" height="26" align="absmiddle" alt=""> [KevinYoung-Kw](https://github.com/KevinYoung-Kw) | [五山引擎](https://github.com/KevinYoung-Kw/scau-wushan/commit/4fd2b85da3f48a63d1e4739a81e3482b7a62d739) · [分区共建](https://github.com/KevinYoung-Kw/scau-wushan/pull/1) · [同行大厅与联机运动](https://github.com/KevinYoung-Kw/scau-wushan/pull/47)<br>项目发起与维护，负责全仓 PR 的审阅、合并与版本发布。 |
| <img src="https://avatars.githubusercontent.com/u/51872789?s=56" width="26" height="26" align="absmiddle" alt=""> [long45343](https://github.com/long45343) | [六一运动场与看台](https://github.com/KevinYoung-Kw/scau-wushan/pull/36) · [实景校准](https://github.com/KevinYoung-Kw/scau-wushan/pull/41) · [研究生宿舍 8 栋](https://github.com/KevinYoung-Kw/scau-wushan/pull/43) |
| <img src="https://avatars.githubusercontent.com/u/242418147?s=56" width="26" height="26" align="absmiddle" alt=""> [Qiongkura](https://github.com/Qiongkura) | [西园饭堂](https://github.com/KevinYoung-Kw/scau-wushan/pull/15) · [校园载具](https://github.com/KevinYoung-Kw/scau-wushan/pull/31) · [天河区国家档案馆](https://github.com/KevinYoung-Kw/scau-wushan/pull/38) · [手柄操作](https://github.com/KevinYoung-Kw/scau-wushan/pull/42) · [华山下院与快递站](https://github.com/KevinYoung-Kw/scau-wushan/pull/48) |
| <img src="https://avatars.githubusercontent.com/u/196904574?s=56" width="26" height="26" align="absmiddle" alt=""> [stlin256](https://github.com/stlin256) | [网页构建与自动检查](https://github.com/KevinYoung-Kw/scau-wushan/pull/3) · [分享此刻](https://github.com/KevinYoung-Kw/scau-wushan/pull/4) · [首载回退](https://github.com/KevinYoung-Kw/scau-wushan/pull/6) · [场馆实测](https://github.com/KevinYoung-Kw/scau-wushan/pull/12) |
| <img src="https://avatars.githubusercontent.com/u/40488320?s=56" width="26" height="26" align="absmiddle" alt=""> [xnbx2012](https://github.com/xnbx2012) | 提供华南农业大学参考视频影像与地形数据 |
| <img src="https://avatars.githubusercontent.com/u/306079825?s=56" width="26" height="26" align="absmiddle" alt=""> [yc5991](https://github.com/yc5991) | [综合体育馆](https://github.com/KevinYoung-Kw/scau-wushan/pull/7) · [地下车库](https://github.com/KevinYoung-Kw/scau-wushan/pull/44) · [五山足迹成就系统](https://github.com/KevinYoung-Kw/scau-wushan/pull/45) |
| <img src="https://avatars.githubusercontent.com/u/157211340?s=56" width="26" height="26" align="absmiddle" alt=""> [ZixiangZhouSCAU](https://github.com/ZixiangZhouSCAU) | 提供华南农业大学参考视频影像与地形数据 |

另有未关联 GitHub 账号的提交署名 [lead](https://github.com/KevinYoung-Kw/scau-wushan/commit/94b1f56923de55fc96d70dc0c30555470913b2cb)、[Map Studio](https://github.com/KevinYoung-Kw/scau-wushan/commit/26e27885b1197b76983f35fa9c10636d6cf568a0)、[product](https://github.com/KevinYoung-Kw/scau-wushan/commit/45154d633704eeb2563ad3333ce51fd6a5793bc2)、[qa-ci](https://github.com/KevinYoung-Kw/scau-wushan/commit/3ffe25514362dac55c3551fe77c1261ff0dc6cc0)。

<!-- contributors:end -->

[全部提交](https://github.com/KevinYoung-Kw/scau-wushan/commits/main/) · [GitHub 贡献记录](https://github.com/KevinYoung-Kw/scau-wushan/graphs/contributors) · [补充或更正署名](tools/landing/README.md#更新贡献者)

<a id="使用与商用"></a>

---

社区共建，非学校官方项目。 [代码与模型许可](REFERENCE.md#使用与商用) · [素材署名](engine/content/campus/CREDITS.md) · [问题反馈](CONTRIBUTING.md#遇到问题)
