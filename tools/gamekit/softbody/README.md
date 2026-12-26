# 可选的空间梁后端

本地试验版本使用 [kareemn/rigs-of-rods-web](https://github.com/kareemn/rigs-of-rods-web/tree/5df1a5d2d2cf29844816be5ba79ad2726dbc95ce) 的 `physics/beam.hpp`。它从 Rigs of Rods 提取了普通梁的本构关系。这个项目的车身离散、动力学耦合、接触、外观与测试场地由试车场提供，未导入其他游戏的车辆或关卡。上游版权、修改记录和许可见源码包内的 `ror/`。

## 本地构建

需要 Python 3.10 及以上、Zig 0.14.1 和本地的上游源码。先用下列命令准备指定版本的头文件与署名。不要把该目录或编译产物提交到本仓库。

```sh
git clone --depth 1 --branch v0.1.0 https://github.com/kareemn/rigs-of-rods-web.git ror
git -C ror rev-parse HEAD
python -I tools/gamekit/softbody/build.py ror out
```

打开已经装配好的本地试车场时，设置 `WUSHAN_ROR_SOURCE` 指向上述上游目录后，重新构建 `--source --track` 试玩站。可用 `WUSHAN_ZIG` 指定编译器。独立构建命令仅生成求解器和配套源码包。编译器不在 PATH 时可在独立构建命令后加 `--zig /path/to/zig`。

输出目录的 `space.wasm` 与 `space-simd.wasm` 都无宿主模块依赖。每辆车持有独立实例，空间梁固定步长为 1/2160 秒。`strain.hpp` 在独立的临时内存上约束蒙皮接缝、边长和壁障接触，扩大绘制缓冲区不会改变车辆的节点数组。加载页面时只读取本地文件。试车场优先编译支持 SIMD 的版本，浏览器不支持时自动切换到标量版本。未构建这两个文件时仍可使用 JavaScript 求解器。

### 华山快递站厢式轻卡

底包中已有 `hsparcel42` 时直接读取。单独导入时，先在[华山快递站轻卡分支](https://github.com/KevinYoung-Kw/scau-four-seasons/pull/48)运行 `python -B tools/gamekit/truck_ride.py <新目录>`，再将本次构建进程的 `WUSHAN_PARCEL42` 设为该目录。加载其中同版的 GLB 和 JSON。试车场可用 `?car=hsparcel42&crash=64&mode=offset&overlap=50&demo` 或 `?car=su7&target=hsparcel42&crash=50&mode=opposed&overlap=50&demo`。导出文件缺少质量数据时按 3000 kg 空载试算。后双胎按同侧共用一组轮轴处理。

## 实时试车与复测

在试车场 URL 中可组合以下查询参数。

- `solver=scalar` 强制使用标量版空间梁。`solver=standard` 改用原有 JavaScript 求解器。普通互动页面若无法编译两种 WebAssembly 模块，会在左上角标出 `JS` 并进入兼容模式。指定标量模块或录制时，模块载入失败会直接报错。
- `thread=main` 在页面线程运行，方便对照排查。没有 Web Worker 的浏览器也走这条路径。
- `capture` 保留按指定步数出帧的接口，录制与自动化验证不受屏幕刷新率影响。

交互模式下，`runner.mjs` 计算车辆运动，`painter.mjs` 可在另一条 Worker 中计算变形网格。页面根据可用核心、内存提示和触控方式限制并发数，切车和重置会丢弃旧的绘制结果。所有计算都在本机完成。

按 `L` 切换精细、轻量、实时。轻量模式简化松脱件与碎片接触。实时模式用相同的轻量物理，按实际经过时间推进，固定演示会先预计算，手动接管后按输入继续。可直接打开 `/track/?car=formula&realtime&perf` 同时观察呈现帧率、最长帧间隔和仿真时间比。负载高时可能跳帧，切换到后台或暂停时不追赶离开的时间。

手机横屏可同时按住转向和油门，也可在画面中滑动环视。碰撞试验暂停后可拖动回放进度。精细与轻量模式下 `J` 临时慢放，手动接管、复位或换车后恢复之前的速度。实时模式下 `J` 按常速回看，`G` 和 `slow` 无效。

## SU7 前舱和车轮复测

前轮开口在车体材料坐标中保留受载超过屈服余量的塑性位移，随物理步更新。用 110 km/h 右前 50% 偏撞观察轮胎脱离后的折痕，再回看第一次接触前的车身。前轮离开、切换视角与更改绘制帧率均不应抹去折痕。

有 SU7 本地模型时，可在试车场路径后加上以下参数。按 `K` 暂停，用逗号和句号前后逐帧核对，再按 `J` 比较回放。

| 工况 | 查询参数 | 观察部位 |
| --- | --- | --- |
| 右前偏撞 | `?car=su7&crash=110&mode=offset&overlap=50&demo` | 右前轮脱开后，轮眉和内衬应留在轮毂内侧 |
| 小重叠 | `?car=su7&crash=100&mode=offset&overlap=25&demo` | 盖板前缘绕过墙角时，后缘沿前挡风玻璃抬起 |
| 双车对撞 | `?car=su7&target=su7&mass=1980&targetMass=2430&crash=80&mode=opposed&overlap=50&demo` | 回弹时，开裂的夹层玻璃仍随窗框运动 |

前盖外板、卷边和内衬共用由铰链和前锁扣控制的材料坐标。引擎先限制纵向压缩，再按横向相邻位置分摊弯曲。折弯时还要为轮胎、脱落零件和倾斜的玻璃留出空间。空间梁模式读取节点位移，JS 兼容模式按纵梁形变估算。两者使用相同的接触和绘制规则，碰撞轨迹可能不同。

脱轮后，轮罩根据轮胎的实际位置和倾角施加反力。同一时间步内，垫在轮下的碎件共用剩余抬升量。这里的轮罩是简化的接触面，前盖也只对指定的钣金区域施加顺序约束。新增车型需要核对网格分区和轮罩尺寸。

## 来源与适用范围

`space.cpp` 与使用上游普通梁编译的模块按 GPL-3.0-only 提供。构建时一并生成 `solver-source.zip`，含原始梁代码、出处、许可、编译脚本、试车场客户端代码、回归测试与 `tools/gamekit/impact_sweep.mjs`。解压后可执行 `python -I tools/gamekit/softbody/build.py ror out`，将 `out/space.wasm` 和 `out/space-simd.wasm` 的 SHA-256 分别与 `build.json` 中的 `wasm_sha256`、`simd_sha256` 对照。项目中原有的 MIT 源码保留原声明。源码包不含小米 SU7、校园网格或编译器。额外模型仅用于本地测试，如需分发请按各自授权核对。

试车场使用弯折和压溃的近似方程，材料与失效阈值为估计值。车体总体运动和悬架由网页在 360 Hz 驱动，局部空间梁每步迭代六次。外部接触通过离散轮廓、轮胎及各吊点传递载荷。未实现任意多边形之间的全量自碰撞。结果仅供游戏开发比较，不适合事故重建、车辆性能评级或安全判断。
