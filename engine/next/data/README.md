<!-- SPDX-License-Identifier: MIT -->
# 动作与关节输入

- controls.json 只含骨名、父索引和相对平移，单位为米，Y 向上，+Z 向前。运行时按此表生成控制骨架，网格和绑定来自校园工程。调整关节层次需同步重采样动作。
- motions.bin 是经 gzip 压缩的 27 段动画轨道。motions.json 是摘要。来源、选帧、条款分别见 [CMU](../licenses/CMU-Mocap.txt)、[Quaternius 与 KinemIQ](../licenses/animation-assets.md)。CMU 禁止销售动作数据本身。重定向工具见 [mocap.py](../tools/mocap.py) 和 [retarget.mjs](../tools/retarget.mjs)。
- traversal.json 是翻越、攀上和悬挂的采样。改动与署名见 [traversal-NOTICE](../licenses/traversal-NOTICE.txt)，使用时一并保留。轨道是否播放取决于动作与支撑条件。
- joints.wasm 是可复建的独立 Jolt 关节限位模块，4,927 字节，SHA-256 为 `7e9c1552877eea442bc3f6fc2d2012138e1b1e040bfaa25b2e6275f856e47e66`。原生 C++、构建步骤及对照测试见 [关节模块](../tools/jolt/README.md)，[MIT 许可](../licenses/Jolt.txt)。重新构建后先核验，再将输出更新到这里。

角色网格、音效和原校园资源沿用 [五山许可](../../LICENSING.md)。旧人物工坊的单独检查仅供持有相应原始文件的美术作者使用。
