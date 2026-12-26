# 五山物理引擎 · 载具

校内开车与试车场使用同一批车型、实体编号和模型。校内运行实时碰撞与车损，试车场按可重放的条件开展独立试验。打开试车场不读取玩家的校园存档，实验的车损也不会带回校园。

| 想改什么 | 从哪里开始 | 用什么验证 |
| --- | --- | --- |
| 车辆质量、车轮与接触 | [Rapier 刚体](../src/kernel/physics.ts)、[底盘](../src/systems/chassis.ts)、[行驶](../src/systems/riding.ts) | 同车正向、倒车、坡道、两轮倒地和再次扶起 |
| 车辆相撞、空车连撞 | [碰撞与冲量](../src/physics/vehicleImpact.ts) | 前后、偏心、逆向、横向和连续碰撞的[车流测试](../scripts/qa/traffic.ts) |
| 分区车损、动力变化、维修 | [车损模型](../src/physics/vehicleDamage.ts)、[面板变形](../src/view/vehicle/damage.ts)、[存档校验](../src/kernel/restore.ts) | [全车型测试](../scripts/qa/campusDamage.ts)、[维修后换乘](../scripts/qa/street-impact.mjs) |
| 特定速度与角度的碰撞试验 | [试车场](../src/physics/track/)、[车型装配](../../tools/gamekit/track.py) | [批量试验](../../tools/gamekit/impact_sweep.mjs)、[试验说明与假设](../src/physics/track/VALIDATION.md) |

## 校园内验证

在 `engine/` 安装依赖后执行 `npm run test:physics` 和 `npm run test:ride`。进入教三北门，骑一辆停放的小蓝碰到另一辆车，在手机「紫荆出行」查看受损车辆。试一次原地维修，再换乘对方的车。两辆车的状态应当各自保留。车辆脱困沿用原入口，移车和修车各自独立。

用 `wushan.fleet()` 查看同一个实体在碰撞前后的损伤。车损使用 12 个面板采样值，旧存档没有该字段时按完好处理。事件 `vehicle.damaged` 和 `vehicle.repaired` 可用于活动目标。地图内容只需引用车辆实体。动力、维修和持久化逻辑在引擎处理，避免给某个车型或手机页面再写一套。详细字段见[碰撞与维修](vehicle-impulse.md)。

## 可选试车场

从仓库根目录构建，输出到一个新的目录。下例使用本机端口 8765。

```sh
python3 -I tools/gamekit/build.py --source --track --out ./local-physics --serve 8765
```

访问[试车场](http://127.0.0.1:8765/track/)或[校园](http://127.0.0.1:8765/play.html)。试车场按需读取校园里的载具模型，可选择车型、制动和碰撞条件，做回放和自由驾驶。省略 `--track` 时不会生成试车场页面。试验使用独立时钟及可选的空间梁求解器，实验参数和形变程度不能用来推断现实车辆安全性能。

另开终端在仓库根目录运行下列校验。可选后端需要按[构建说明](../../tools/gamekit/softbody/README.md)准备，未指定时保留可移植后端。

```sh
WUSHAN_TEST_TRACK="$PWD/local-physics/track" node --test tools/gamekit/test_bonds.mjs tools/gamekit/test_contacts.mjs tools/gamekit/test_track.mjs tools/gamekit/test_softbody.mjs tools/gamekit/test_trial.mjs tools/gamekit/test_track_site.mjs
node tools/gamekit/impact_sweep.mjs ./local-physics/track
```

## 新增车型

先复用[现有车型定义](../../game/rides/README.md)。将可驾驶实体加入校园后，检查试车场生成的 `models.json` 中能否通过实体 ID 找回车型。共享车型复用同一个模型，特殊车架在装配阶段补充适配。通过碰撞与读档测试之后再添加表现层。若需要新的通用动力或接触能力，请在仓库提 Issue，附复现车型、位置、期望行为与现有约束。
