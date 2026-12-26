<!-- SPDX-License-Identifier: MIT -->
# 车辆关节和实体仪表

[运行绑定](../src/fleet/render.ts) 使用 [Mount](../src/fleet/schema.ts) 及同名静态 GLB。网络加载用 `await loadMount(m)`，默认资源地址为 `fleet/<id>.glb`。已解码的独占场景可交给 `bindMount(m,scene)`。它接管原场景的节点并移动到新根组，保留米制车身坐标。静态节点须平铺、唯一、无变换，且不能同时分配给多个关节。引擎负责摆放返回的 `root`，每帧调用 `update(frame)`。释放流程见 [view.ts](../src/fleet/view.ts)。模型沿用数据里各自的许可和来源，绑定代码按 MIT 许可分发。

## 输入及挂点

车辆局部 +X 向左、+Y 向上、+Z 向前。角度一律用弧度，索引从零开始。所有动作以输入的当前值直接求解，换视角、暂停和反向播放都可以从任意一帧恢复。

| 输入 | 运动与挂点 |
|---|---|
| `wheels[i]` | `Strut{i}` 接收车身局部 Y 向行程 `travel`，单位米。转向节 `Knuckle{i}` 接收独立轮角 `angle`。卡钳和万向轮座留在转向节，`Axle{i}` 另绕 +X 自转 `rotation`。购物车按实测 `casterPivot` 绕偏心销回转。离地时 `contact=false` 关闭该轮 `Contact{i}` 近地阴影。|
| `steer` | `Column` 连带两个 `Grip{j}` 旋转。把式转向随前叉倾斜轴等角旋转。圆盘转向按轴朝向取正负，转角为转向输入的 1.15 倍。人体接触代码共用 `steeringAngle(m,steer)`。|
| `doors[i]` | 0 关、1 开。门板、窗、`Handle{i}` 和可选内把手 `Inner{i}` 共用 `Hinge{i}` 和带符号全开角。`Rail{i}` 固定。滑门先外移，再后滑。校车 `Step{i}` 在 25% 至 80% 开度间伸出，`Sill{i}` 跟随踏板，完全展开时到达数据中的 `sill`。|
| `crank` | `CrankAxis` 旋转，两只 `PedalAxis{j}` 绕实测脚踏中心反转，保持平台平行。鞋底参考点 `Foot0_{j}` 随平台公转。|
| 座位 | `Hip{i}`、`Eye{i}`、`Exit{i}`、`Approach{i}_{j}`、`Foot{i}_{j}`。双手和双脚均按演员左、右排列。|
| `lights`、`brake`、`speed` | 根据已有网格分别点亮头灯、尾灯、制动灯和倒车灯，速度单位 m/s，负值表示倒行。头灯中心前方提供 `Beam` 挂点。场景聚光灯由主循环统一管理。|
| `first` | 降低玻璃不透明度并启用驾驶仪表。根据已有面板的顶点色、朝向和尺寸识别实体屏面。在匹配的轿车上显示 km/h、按车速方向推断的 D/R、制动变色和灯光提示。数字或状态变化时才刷新纹理。四款教二车原有的右侧橙色表针按 0 至 120 km/h 旋转。未提供发动机转速，左表保留原状。|

## 独立验证

在 `engine/` 运行以下命令。先按车型导出脚本生成 `local/v15/rebind/fleet/` 下的同名 GLB 和 JSON。脚本通过 Playwright 内存路由读取本机模型并在 WebGL 中绘制，不启动服务。预览模式将 JPEG 编码到标准输出，适合由工具内联查看。

```sh
node next/tools/fleet/render-test.mjs
node next/tools/fleet/render-test.mjs --preview=open coach cycle cart
node next/tools/fleet/render-test.mjs --preview=cabin sedan cove
node next/tools/fleet/render-test.mjs --preview=first hsparcel42
```

M6 的 Chromium 通过 ANGLE Metal 测试了 28 款、85 个轮组、28 个门或翻板、96 个座位、2 块伸缩踏板、43 个前灯及尾灯等发光节点、6 块屏幕、4 个活动表针。每款取 25 个转动相位，校验静置无偏移、转向握点、开合把手、脚踏反转、触地切换、透光、灯光及仪表响应。采样中实际胎底顶点与该帧预期平面高度最大绝对差为 4.57 mm，出现在 HN-001。上限检查为 8 mm。未见 WebGL 错误。

上述结果只覆盖水平展台和输入驱动的局部关节。仪表图使用指定座位眼点，cove 的副屏在部分角度会被方向盘上缘挡住，中央主屏可读。实际场景相机、全车碰撞、角色触达和坡坎悬架需在游戏内另验。
