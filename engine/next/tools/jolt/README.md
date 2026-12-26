# Jolt 关节限位

从 `engine/` 运行以下命令。

```sh
bash next/tools/jolt/build.sh --check
node next/tools/jolt/browser.mjs
```

第一条命令把独立 WASM 放到 `local/v15/rebind/joints.wasm`，随后用系统 C++ 编译器运行原生对照。只需要 WASM 时省略 `--check`。第二条命令用本机 Chrome 和临时回环端口检查 TS 加载、并发调用和实际限位。测试页面模拟校园的相对 URL，不依赖正在运行的游戏。

构建读取 [JoltPhysics 的固定版本](https://github.com/jrouwe/JoltPhysics/tree/cf16769bb0ede9c45d57d06068ff0689e9702f5c) 和 emsdk 7.0.5 的 clang、wasm-ld 及 sysroot。默认路径分别是 `../../tools15/JoltPhysics` 和 `../../tools15/emsdk`。可用环境变量 `JOLT_ROOT` 和 `EMSDK_ROOT` 指向其他本地路径。WASM 无外部导入，固定使用一页 64 KiB 线性内存。

`next/src/jolt.ts` 的 `initJoints()` 从页面相对路径 `./joints.wasm` 加载。失败时 Promise 会拒绝，再次调用可重试。初始化前或未触限时 `limit` 保留四元数的原始分量并返回 0。调用者须先把骨骼相对旋转转入约束坐标系，得到结果后再转回来。角度为弧度，X 为扭转轴，Y 和 Z 参数为椭圆锥正向半角。返回 Jolt 原始掩码，锥面触限会同时设置全部四个摆角位。

此模块只投影相对旋转。碰撞、重力、接触求解和关节驱动力仍由宿主负责。分发时随附 [Jolt 的 MIT 原许可](../../licenses/Jolt.txt)。
