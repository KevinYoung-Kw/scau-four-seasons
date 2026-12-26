# 游历五山 · 内部试玩动作来源

这份清单记录两套可复核的动作输入。游戏用到的片段以实际构建为准，原库的全部动作不计入试玩功能。两套数据均采用 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)，可修改、重定向和分发，署名为自愿保留。见[许可全文](CC0-1.0.txt)。这项许可只涉及下列动作资产，小宁的网格、服饰、原片和校园内容仍按各自的来源记录使用。

## Quaternius · Universal Animation Library 1 Standard

[作者介绍](https://quaternius.com/packs/universalanimationlibrary.html) · [作者下载页](https://quaternius.itch.io/universal-animation-library) · [原包镜像和文件摘要](https://github.com/WaviestSun/atelier-packs/releases/tag/characters-1) · [随包许可](Quaternius-UAL1.txt)

核验对象是免费 Standard 版的 Unreal-Godot 目录。GLB 有 66 根骨骼、43 个片段，含参考 T 姿势。两个版本骨架一致。原地版适合由游戏控制水平位移，带根运动的版本适合量步幅。两者均可用 Three.js 的 GLTFLoader 与 AnimationMixer 读取。

### 从原始动作里量步幅

对带根运动版本的每个循环设置单次播放，取首尾帧 root 的世界坐标差。沿前进方向的位移和周期如下，数值按原骨架计。

| 片段 | 一周期位移 | 周期 |
| --- | ---: | ---: |
| Walk_Loop | 1.30 m | 1.333 s |
| Crouch_Fwd_Loop | 1.50 m | 2.000 s |
| Jog_Fwd_Loop | 5.00 m | 0.933 s |
| Sprint_Loop | 5.50 m | 0.667 s |

重定向时先统一两副骨架的手臂基准姿势。按目标腿长缩放步幅，再用移动距离推进步态相位。落脚位置还要根据目标地形复核。原地版也包含骨盆在蹲起、坐下和跳跃时的局部移动，叠加游戏位移前需检查是否重复。

## KinemIQ · Free Game Animations v1.0

[作者仓库](https://github.com/Kinemiq/free-game-animations) · [固定版本下载页](https://github.com/Kinemiq/free-game-animations/releases/tag/v1.0) · [随包 README 的许可段落](KinemIQ-v1.txt)

KinemIQ 将 Quaternius 的动作重新定向、清理后导出。35 个单片段 GLB 中有大量与上表同源的内容。补充参考为 Move_climb_up_1_m，时长约 0.633 秒。单片段文件有节点和动画，各自默认姿势取自动作首帧。重定向时要另取统一参考姿势，保留骨盆在攀爬过程中的相对轨迹。

## 在独立目录复验

从 engine 目录执行以下命令。下载限制在 local/v15/library 下的新目录，原有文件保持不变。下方校验覆盖两份压缩包和重点原件，未包含本项目重定向后的数据。

```sh
set -eu
mkdir -p local/v15/library
cd "$(mktemp -d local/v15/library/check.XXXXXXXX)"
curl -fLSs -O https://github.com/WaviestSun/atelier-packs/releases/download/characters-1/Universal-Animation-Library-Standard.zip
curl -fLSs -O https://github.com/Kinemiq/free-game-animations/releases/download/v1.0/KinemIQ_Free_Animations_CC0_GLB.zip
shasum -a 256 -c - <<'SUMS'
cc73fc4e495b82958207316596317a3f40b9fa38065bde1027937452da537724  Universal-Animation-Library-Standard.zip
64ca5ab4a92c9da079c5e88ca509391b0a58a24ccf2a1307b16e2f0fc6b23ffc  KinemIQ_Free_Animations_CC0_GLB.zip
SUMS
unzip -j Universal-Animation-Library-Standard.zip '*/Unreal-Godot/*.glb' '*/License.txt' '*/README.txt'
unzip KinemIQ_Free_Animations_CC0_GLB.zip -d KinemIQ
shasum -a 256 -c - <<'SUMS'
69591853d817488edaa8fd9bf8fc1d821eaeaf789f8627b3cd23b41c4ed67997  UAL1_Standard.glb
be684571ed655a1b892c2c07e6e2aeca053b606c442d34004adaf1d944090d01  UAL1_Standard_RM.glb
80ac0c8d4f513e4ba2ec0b3713232f2357bdd5bb23b92c69a82bdb961b404d9c  KinemIQ/GLB/Move_climb_up_1_m.glb
SUMS
```
