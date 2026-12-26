# 启林南 37 栋首层社区空间

从 `#district.qilin37.studio` 沿南侧石坡进门，正前方可绕过展岛，左转能到维修登记台。计算机维修工作室和科创展厅之间有两处相通的门洞。`#district.qilin37.gallery` 可直达展厅。最后一段导航限步行，骑行导航也会指向这条步行线。

## 原作与游戏版的差别

感谢 **endneverend** 在 [scau-wushan 的 PR #22](https://github.com/KevinYoung-Kw/scau-wushan/pull/22) 中贡献数学与信息学院、软件学院的首层社区空间。这里采用 [45a8cbe 的 R3.5 分件模型和印刷图集](https://github.com/KevinYoung-Kw/scau-wushan/tree/45a8cbecb489ef84a6ef76cdf3997adaf8854dcb/src/campus/addons/zhanguan)。[原作建模记录](https://github.com/KevinYoung-Kw/scau-wushan/blob/45a8cbecb489ef84a6ef76cdf3997adaf8854dcb/docs/progress/zhanguan-studio.md) 说明了图面、参考素材及后续版本。原建模脚本标注 GPL-3.0-only。校名、校徽、标识和图面保留原权属。游戏中的展板小字为示意。

原作提供局部米制空间。游戏依据建筑开间与旧南侧入口 154 选定首层三跨，具体位置、标高和门前通道均为游戏推定，未做现场测绘。原作局部点 `[x,y,z]` 映射为世界点 `[844.83+x,-8.30+z,-263.85-y]`。室内净平面约 9 × 8.8 米。双扇玻璃门沿原铰链各打开至约 87 度，顶板下表面仍高 3.25 米，藏在二楼楼板内的顶面截到 3.27 米。门外 2.95 × 1.56 米、升高 20 厘米的石坡为游戏补建。

- 仅裁切 37 栋旧模型首层的相交部分，保留原构件编号并重建面段。52 个展厅构件共 167,026 个三角面，接坡另计 156 个。图集合入原 GLB，近距接触阴影离线烘焙，无独立场景或灯光通道。
- 旧灰阶台阶原先已撤下部分顶面。本次另移除对应位置的 82 个渲染面及 24 个接触面，保留北侧入口 155 和旁边路缘。地板、台面、玻璃、墙梁和座椅等使用简化接触形状，仍放在原有 `floor` 和 `shell` 两个接触页。小摆件、灯绳等无独立碰撞。
- `content/authoring/districts/index.json` 的 `qilin-south-37.annex` 记录作者、版本、原始 Blender 文件摘要及原宿舍楼资产摘要。查构件时，展厅物件返回各自的 Blender 来源，接坡返回装配脚本，旧楼仍返回原建筑来源。

## 离线重建

先准备原作者版本复建所得的独立、内嵌图集的 `Wushan-Zhanguan-Studio.blend`。使用干净的工作树，保留原文件。脚本从已审核的静态场景读网格，不运行场景内脚本。以下命令从 `engine/` 目录执行，按本机路径设置 `STUDIO_BLEND`。本次使用 Blender 5.2、Python 3.13、NumPy 2.5 和 Pillow 13。

```sh
mkdir -p local/zhanguan/base
git archive c25a94b -- public/models/qilin37.glb.gz public/campus/qilin.bin.gz \
  content/authoring/districts/qilin-south-37.json.gz | tar -xf - -C local/zhanguan/base
blender -b --factory-startup --disable-autoexec "${STUDIO_BLEND:?}" -t 1 --python-exit-code 1 \
  -P scripts/inspection/zhanguan/extract.py -- local/zhanguan/extracted
python3 -B scripts/inspection/zhanguan/install.py local/zhanguan/base local/zhanguan/extracted
```

`install.py` 只接受指定原宿舍楼版本。它会覆盖当前 37 栋模型、来源页和启林接触包，并同步更新地区索引、图层及饰面绑定。若启林图层还有后续修改，先在独立工作树重建，再合并相应页，避免覆盖新内容。不同 Blender 保存记录或压缩库版本可能改变摘要，需核对输出差异。

## 验收

```sh
node --import tsx --test --test-concurrency=1 tests/map-zhanguan.test.ts tests/map-models.test.ts tests/map-district-catalog.test.ts
node --import tsx scripts/qa/foam-load.ts 37-trio --rounds=24 --strafe --follow-exit --json
node scripts/build.mjs --dev
node scripts/serve.mjs
```

本地服务启动后，在另一个终端逐项运行。可用 `WUSHAN_URL` 指定其他本机端口，`QA_OUT` 指定独立输出目录。每次走查记录 17 个机位的实景、脚底触地、中心拾取与 WebGL 错误。移动项为 Chromium 横屏触屏模拟。

```sh
node scripts/inspection/zhanguan/check.mjs
MOBILE=1 node scripts/inspection/zhanguan/check.mjs
TRIO=1 node scripts/qa/community.mjs
```
