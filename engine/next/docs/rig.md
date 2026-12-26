<!-- SPDX-License-Identifier: MIT -->
# 小宁的骨架、蒙皮和上下车检查

## 在 engine 目录复现

先按仓库锁文件装好 Node 依赖。构建机还需 ffmpeg 和带 NumPy、SciPy 的 Python 3。实测环境为 Node 24、Python 3.9、NumPy 2.0.2、SciPy 1.13.1。检查人车接触要先按 [车体说明](car.md) 生成同一版本的车。

```sh
export NING_CAPTURE=../../campus/engine/local/capture12
node next/tools/car.mjs --test
node next/tools/ning.mjs
node --import tsx next/tools/ning.mjs --check > local/v15/rebind/contacts.json
node --import tsx next/tools/rig-check.mjs
node --import tsx next/tools/rig-view.mjs
```

前两份美术输入位于 `$NING_CAPTURE/atelier/source07/ning.glb` 和 `$NING_CAPTURE/varsity/locked-campus_pants/ning.glb`。构建时同时校验相邻 `recast11/reference12/01 逐人原片/C02 小宁` 的 A 条原片、三视图与抽帧记录。项目原件只供内部试玩，交付代码不包含这些私有输入。素材索引和摘要见 `local/v15/rebind/ning-source.json`。两套衣服各有高低细节版本，均为同一个人。

## 从静态顶点重新绑定

1. `rig.py` 先核对两份原件的 SHA-256，拒绝带蒙皮、动画、关节属性或节点变换的输入。根据牛仔裤、脚踝、袖筒、耳朵和领口截面计算关节中心。指甲的独立连通片给出指尖，沿手部表面计算到掌根的距离。新层级有 69 个节点，包含手指、发束及十个弯折辅助关节。每个逆绑定矩阵都从新关节静止世界矩阵求逆。
2. 同材质的衣身和袖片按连通片分开。腋下与肩部共享渐变区，口袋跟随躯干。鞋底刚性跟脚。重合的衣缝共享权重，按网格邻接平滑后保留每点最大的四个影响并归一化。`bind/rig.json` 列出测点依据、层级、逆矩阵和分片统计。
3. `ning.mjs` 合批、减面、转换贴图，保留 11 个面部形变通道，并把发圈与马尾分开。`pose.ts` 以米为单位，+X 为人物左侧、+Y 向上、+Z 朝前。肘、肩、腕的辅助关节按有向半角转动。右鞋前缘在四个输出网格上按动作进度每 0.025 采样，`toe-samples.json` 的 `meanXYZ` 展平后对应 `pose.ts` 的 `toeXYZ`。改踢球动作后须重采并检查误差。

## 怎样看检查结果

- `contacts.json` 覆盖步行、蹲走、球、方向盘、椅子和起跳落地。这里的 `maxEntryJointDeg` 是简化坐下测试。实际车门过程见各 `check-*.json` 的 `boarding`，主副驾和两个后座各按 60 等分正反向采样。记录全骨架最大相邻旋转、支撑脚、鞋底跨门槛、后排膝盖及握点。仅在支撑权重达到 0.9999 时统计握点，`surface` 分别量手部到活动门把、掌面到车顶框三角面的最近距离。方向反转会沿同一路径回放。
- `garment` 记录接缝差、每组衣片的最短和最长边长比、最大伸长量、位置和姿势。忽略原长不足 2.5 mm 的边。比值低于 0.5 或高于 1.5 记为离群。极端抬臂仍有少量袖片边长超过原长三倍。接缝重合与最近距离不能排除局部挤压、穿插或整段动作中的短时碰撞。
- `section-front.png` 和 `section-rear.png` 是工程投影，上排显示车体，下排只保留座舱与方向盘，列对应进度 22、36、40、43、46、60 / 60。它们只用于检查关节和遮挡。实际动画节奏、材质、相机、行驶中上下车仍要在网页里复看。

## 设计参考与许可

[VRM 1.0 人形骨骼规范](https://github.com/vrm-c/vrm-specification/blob/master/specification/VRMC_vrm-1.0/humanoid.md) 用于关节命名。[three-vrm 的人形层级实现](https://github.com/pixiv/three-vrm/blob/dev/packages/three-vrm-core/src/humanoid/VRMHumanoidRig.ts) 用于比较静止姿态与局部旋转，[Khronos 蒙皮教程](https://github.com/KhronosGroup/glTF-Tutorials/blob/main/gltfTutorial/gltfTutorial_020_Skins.md) 用于复核逆绑定矩阵。仅参考原理，没有拷贝外部代码、模型、动作或插图。three-vrm 采用 [MIT](https://github.com/pixiv/three-vrm)，教程仓库标注 [CC BY 4.0](https://github.com/KhronosGroup/glTF-Tutorials)。构建和运行实际使用的 meshoptimizer 1.0.1、Three.js 0.187.0 均为 MIT。输出采用通用 glTF 蒙皮，未声明 VRM 格式兼容。
