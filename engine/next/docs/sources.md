<!-- SPDX-License-Identifier: MIT -->
# 动作与车辆复用记录

## 直接使用

| 组件 | 在本项目中的职责 | 对照入口 |
| --- | --- | --- |
| 原校园人物与车库 | 人物工坊、身体蒙皮、服饰、原车几何和声音素材。车辆重新测量轴心、轮胎、座位与门把 | [人物映射](../src/body.ts)、[车辆烘焙](../tools/bake.mjs)、[音效清单](../tools/foley.mjs) |
| Three.js | 动画轨道采样、混合、骨骼和渲染 | [performance.ts](../src/performance.ts) |
| Rapier 3D | 流式地面、角色胶囊、车身扫掠与车门查询 | [ground.ts](../src/ground.ts)、[doors.ts](../src/doors.ts) |
| [Jolt Physics](https://github.com/jrouwe/JoltPhysics/blob/cf16769bb0ede9c45d57d06068ff0689e9702f5c/Jolt/Physics/Constraints/ConstraintPart/SwingTwistConstraintPart.h) | 将摆动与扭转限位编译成 WASM。在膝部方向和颈部做约束，保留已确认的足端位置 | [C++ 调用](../tools/jolt/joints.cpp)、[TS 应用](../src/anatomy.ts)、[原生对照](../tools/jolt/native.cpp) |
| 动作数据 | 从 CMU 获取步态、转身、起停、蹲跳等节奏，CC0 动作用于混合，攀越按真实接触面重新定时 | [数据和授权](../data/README.md) |
| Recast Navigation / Detour | 仅供隔离的人群避障回归。校园实际居民继续走原引擎社会系统 | [导航](../src/navigation.ts)、[测试](../tests/navigation.test.ts) |

## 设计对照

- [O3DE 足部 IK](https://github.com/o3de/o3de/blob/development/Gems/EMotionFX/Code/EMotionFX/Source/BlendTreeFootIKNode.cpp) 与 [Game Animation Sample](https://dev.epicgames.com/documentation/en-us/unreal-engine/game-animation-sample-project-in-unreal-engine) 用于对照脚底接触、动作过渡和根运动。这里按真实移动距离驱动步幅，接触点随脚底从脚跟向脚尖转移。
- Jolt 的 [CharacterVirtualTest](https://github.com/jrouwe/JoltPhysics/blob/cf16769bb0ede9c45d57d06068ff0689e9702f5c/Samples/Tests/Character/CharacterVirtualTest.cpp#L181) 在变更角色形状前验证空间。[校园控制器](../src/sim.ts) 用 Rapier 测试站立胶囊。碰到低梁时保留下蹲，只重试明确的起身请求。再次按蹲取消，跳跃请求独立过期。
- 检查 [VehicleCollisionTester](https://github.com/jrouwe/JoltPhysics/blob/cf16769bb0ede9c45d57d06068ff0689e9702f5c/Jolt/Physics/Vehicle/VehicleCollisionTester.cpp) 和 [VehicleConstraint](https://github.com/jrouwe/JoltPhysics/blob/cf16769bb0ede9c45d57d06068ff0689e9702f5c/Jolt/Physics/Vehicle/VehicleConstraint.cpp#L508) 的扫掠与法线。五山[轮胎](../src/tyres.ts)采用竖向悬挂，用轮心射线和胎面扫掠核对同一斜面，再把沿坡的高度变化从阻尼速度扣除。不同面交界仍保留路坎冲击。轿车和[其他载具](../src/fleet/gear.ts)共用接触计算。[上下坡测试](../tests/driving.test.ts)覆盖直行、斜行、反向和横坡。
- [Jolt CharacterVirtual](https://github.com/jrouwe/JoltPhysics/blob/cf16769bb0ede9c45d57d06068ff0689e9702f5c/Jolt/Physics/Character/CharacterVirtual.cpp) 用于对照上台阶、支撑面和离地状态。[Jolt 车辆约束](https://github.com/jrouwe/JoltPhysics/blob/cf16769bb0ede9c45d57d06068ff0689e9702f5c/Jolt/Physics/Vehicle/VehicleConstraint.cpp) 用于对照轮胎接触。网页车辆的受力、悬挂和转向由本项目求解。
- [Sketchbook](https://github.com/swift502/Sketchbook/blob/master/src/ts/characters/character_states/vehicles/ExitingStateBase.ts) 用于对照上下车状态，[SuperTuxKart](https://github.com/supertuxkart/stk-code/blob/master/src/karts/kart_model.cpp) 用于对照车体和独立轮组。这里手脚接触跟随当前车门、方向盘、车座与脚踏，撤销时沿相同轨迹返回。
- [OpenMW](https://github.com/OpenMW/openmw/blob/master/apps/openmw/mwmechanics/aisequence.cpp) 用于研究动作中断和恢复。未引入逆向游戏的代码、人物、动画或声音。

各车型与原作者的许可边界见 [LICENSE 说明](../../LICENSING.md) 及构建输出的 fleet/licenses。MIT 的接入代码不改变其他资源原有的许可。
