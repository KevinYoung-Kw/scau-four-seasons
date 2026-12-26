# 在没有校园的世界里验证双腕飞索

这里的地面、两根柱子和人物起点只有四个实体。场地作者只维护 [stage.json](content/packs/stage.json)。活动作者只维护 [lines.json](content/packs/lines.json)，引用起点，给原角色戴上飞索，订阅挂稳后的落地事件。运行只需仓库的 Node 依赖，没有校园数据、浏览器或图形上下文。

在 `engine/` 目录执行 `npm ci`，然后切换到这个目录。命令行的地图名是 `lab`。

```sh
cd docs/examples/dual-reels
node --import tsx ../../../scripts/agent.ts lab validate
node --import tsx ../../../scripts/agent.ts lab verify < check.json
node --import tsx ../../../scripts/agent.ts lab verify < solo.json
```

- [两手](check.json)把左右发射命令放在同一组 `cmds` 内，按数组顺序进入同一物理步。两根索应在第 21 步接触不同的柱子，落地恰好完成 1 次活动。升幅的写入必须由这次着陆触发，最多相隔 1 步。
- [单手](solo.json)保留同一条左手命令，仍然能正常起飞、着陆。应收到 1 条 `paired:false`，活动完成数和纪录更新数都是 0。不能用阻止玩家单手飞行来让测试通过。

返回的 `data.assertions` 给出命中事件和来源，`data.proof` 用于核对重放。试着把第二个目标的横坐标从 4 改为 9，双挂断言应失败。不要给柱子补一个专门的飞索标签。查 `tether.missed`，先看射线打到哪里，再改场地或输入。

网页的另一组示例演示发布者与订阅者分开维护。见[公开共建指南](https://github.com/KevinYoung-Kw/scau-wushan/tree/main/game)。
