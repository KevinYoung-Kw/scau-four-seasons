# 五山联机房间服务

客户端各自在本地读取场景和模型。默认这个进程只提供 `GET /healthz` 和 `/room` WebSocket。它在内存中按邀请分隔房间，每间房创建一个 `RoomGame`，处理输入和比分。不存账号，重启后房间消失。选择 `--game` 可额外从单一网址播放自带的完整离线游戏。自建服务默认每间 6 个席位，最多 64 间。官网试运行限 2 间房，每间 4 人。

另见[开房与操作速查](room-quickstart.md)和[比赛、共享任务与接入测试](multiplayer.md)。

## 下载后开一局

把 `wushan-room.mjs` 与同一版本的 `wushan.html` 放在一起，主机安装 Node.js 22 或 24。普通玩家只需浏览器。仅玩单机可以直接打开离线 HTML。

| 在文件夹里执行 | 谁能加入 |
| --- | --- |
| `node wushan-room.mjs --menu` | 交互式选择。直接回车默认本机 |
| `node wushan-room.mjs --files --lan` | 所有人各自打开离线 HTML，只传联机数据。仅限可信局域网，服务只允许不透明来源 `null` |
| `node wushan-room.mjs --game` | 仅本机。打开打印的 `http://127.0.0.1:4188/`，可以用两个窗口互测 |
| `node wushan-room.mjs --game --lan` | 同一个可信局域网能连通主机的设备。把启动时打印的网址发给朋友，再在游戏里分享同一房间的邀请 |
| `node wushan-room.mjs` | 只运行联机服务，网页另行启动，默认回环 |

局域网模式只选择本机一张 RFC1918 IPv4 网卡，不会监听通配地址。存在多张私网网卡时必须明确选择，例如 macOS 或 Linux 下执行 `ROOM_HOST=192.168.1.30 node wushan-room.mjs --game --lan`，Windows PowerShell 先设 `$env:ROOM_HOST='192.168.1.30'`。例子中的 IP 要替换成主机实际私网地址。客户端要填主机地址，不能填自己的 `localhost`。若无线接入点启用了客户端隔离，可能无法互相访问。

`--game` 只接受当前页面地址作为 WebSocket 的 Origin，HTTP Host 和端口也须一致，忽略 `ROOM_ORIGINS`。只允许 `GET /` 及 `HEAD /` 读取服务端程序旁边的普通文件 `wushan.html`，没有目录索引，不能指定其他路径或软链接。换文件后重启服务。网页会按需分块从主机发给每台设备，首次打开需传完整包。之后只有房间数据走 WebSocket。根网址只用于打开游戏，房间邀请由玩家在游戏里创建。

局域网模式使用明文 HTTP 和 WS，请只在可信内网短时运行，不要映射到公网。停止时按 Ctrl+C。公网使用下面的独立服务模式。

## 源码启动与自测

在 `engine/` 使用 Node.js 22 或 24，首次安装需要包含开发依赖。

```sh
npm ci
node --import tsx scripts/rooms/main.ts
```

打开两个独立客户端，服务器均设为 `ws://127.0.0.1:4188/room`。第一个创建房间，第二个用前者的邀请加入。移动、招手，确认双方能看到彼此。再单独开第三个房间，检查它看不到前两人。只在同一台电脑测试时才用这个回环地址。Ctrl+C 关闭。

```sh
curl -fsS http://127.0.0.1:4188/healthz
node --import tsx --test tests/room-server*.test.ts
```

测试会在回环地址申请临时端口。协议测试使用可观测的小型游戏对象，单文件测试用两个 WebSocket 客户端在实际 RoomGame 里核对双向移动和退出，并校验网页与来源限制。局域网参数只用模拟网卡，不开放真实网口。

## 交付单文件服务端

在 `engine/` 运行 `npm run rooms:pack` 可生成 `local/playable/`。分发其内的 `Mac.command`、`Windows.cmd`、`wushan-room.mjs`、`wushan.html`、`NOTICE.txt` 与 `游玩说明.txt`。无需 Node.js 以外的服务端依赖。

在已安装依赖的 `engine/` 运行 `npm run rooms:bundle`，产物位于 `local/wushan-room.mjs`。指定其他目标可以执行 `node scripts/rooms/bundle.mjs local/other.mjs`。运行该文件需要 Node.js 22 或 24，免装 npm 依赖。

程序内嵌房间模拟代码、ws 和许可声明。编译脚本只允许 Node 内置模块作为运行时外部依赖。分发网页时还需保留客户端自己的许可与素材来源，见 [引擎许可说明](../LICENSING.md)。

## 独立房间服务的网络设置

| 环境变量 | 默认 | 用途 |
| --- | --- | --- |
| ROOM_HOST | 127.0.0.1 | 默认只有本机可连，非回环地址须同时指定来源 |
| ROOM_PORT | 4188 | 传 0 可以自动选端口 |
| ROOM_MAX_ROOMS | 64 | 可选 1 到 128。公网用 2，保留席位的房间也计入 |
| ROOM_SEATS | 6 | 每间 2 到 6 位真人。公网用 4，观战和断线保留同样占位 |
| ROOM_COMPACT_ONLY | 0 | 设 1 后仅接受 v2。公网开启 |
| ROOM_KBPS | 未限制 | 整个进程的计费消息发送速率，公网设 384 |
| ROOM_DAILY_MIB | 未限制 | 按 UTC 日累计计费消息，公网设 512 |
| ROOM_BUDGET_FILE | 未设置 | 每次提前预留 1 MiB 并写入绝对路径，避免重启清零。文件只含日期与保留字节数 |
| ROOM_ORIGINS | 本地测试规则 | 逗号分隔的精确来源列表，含协议和非默认端口，不能含路径或通配符。设置后替换默认规则 |

- 本地默认规则只接受来自回环地址的连接，允许本机 HTTP/HTTPS 页面（localhost、127.0.0.1、[::1]）、`Origin: null` 的离线 HTML 和本机无 Origin 的 CLI 测试器。
- 可信局域网可指定主机的私网 IP 和真实客户端来源。两端都填写主机的私网地址。来自 HTTPS 网页的连接优先用 WSS，浏览器可能要求用户批准本地网络访问。
- 公网使用有效 TLS 证书的反向代理，例如 `wss://rooms.example.org/room`，保留 `Upgrade`、`Connection` 和 `Origin`，代理到回环的 `/room`。**代理场景必须显式设置 ROOM_ORIGINS**，如 `https://play.example.org,http://127.0.0.1:4187`。代理空闲超时要大于心跳间隔，建议至少 60 秒。对新连接、来源 IP 和并发量另行限流，关闭请求正文与消息记录。
- `null` 只表明来源不透明，沙箱页面也能产生这个值。外部服务若必须支持双击 HTML，应了解显式允许 `null` 的风险，优先选择来源固定的本地启动器。Origin 不能当作玩家身份。邀请相当于入场凭证，拿到它的人在有空位时都能加入。此版任何获准连接的客户端都能开房，仅适合受控小组试用。
- 同一间房的玩家必须连到同一进程。[GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) 仅托管静态客户端和邀请入口。不要把本机路径、服务器票据或重连票写进可分享的网页资源。

配额仅应用于无参数的数据服务。首次加入、查询大厅、广播按实际接收人数计费，每份消息在 UTF-8 长度上加 48 字节。速率允许短时突发，额度用尽则返回 `quota`。每个 UTC 日零点更新，即北京时间早上 8 点。握手、心跳、错误、TCP 重传和 TLS 开销独立，云厂商流量账单以监控为准。服务只允许固定网页来源，反向代理单独限制连接数量和新建频率。用 `npm run test:rooms:traffic` 比较六席旧协议、同场景差量协议和公网两间满房。测试在本机回环完成。

## 协议 v2

`hello` 与 `list` 传 `"v":2` 以及 [mods 数组](room-packs.md)，没有共建包时传空数组。首次完整位姿包含服饰，后续可传 `["p",序号,x毫米,y毫米,z毫米,朝向毫弧度,速度厘米每秒,动作模式]`。只在外观改变或定时校正时重发完整位姿。所有输入复用同一服务端校验。

刚加入先收完整 `frame`。后续 `["d",基准步,当前步,位姿变化,其他变化]` 仅引用上一个成功发送的状态。成员外观或名单变化、慢连接恢复、约 15 秒定时校正会重发全量。静止时约 400 毫秒同步一次。运动和球赛按实际字节数、人数与在线房数分配发送频率，服务端模拟步长保持一致。解码器按固定下标更新副本，拒绝乱序或越界数据。

## v1 和共用消息

局域网纯净版允许 v1 和 v2 同房。公网只接受 v2。下表给出 v1 的握手和共用指令。

只收 UTF-8 JSON 文本。下面的尖括号代表运行时值。房间邀请和重连票均由服务端独立生成，各 32 个 base64url 字符。邀请可分享，重连票只归当前连接，不能发给朋友，不能放在 WebSocket URL 或日志里。

| 方向 | 消息 |
| --- | --- |
| 只查大厅 | `{"type":"list","v":1,"world":"campus.1"}`，只读，返回一次 `{"type":"list","rooms":[...]}` 后断开 |
| 创建公开房 | 在首次开房消息上加 `"make":"football"`，也支持 `walk`、`badminton` 和 `parcel` |
| 加入公开房 | 在首次开房消息上加 `"listing":"<16 位公开 ID>"`，与 `make`、`invite`、`resume` 互斥 |
| 客户端首次开房 | `{"type":"hello","v":1,"world":"campus.1"}` |
| 客户端加入 | 同上加 `"invite":"<房间邀请>"` |
| 客户端断线重入 | 同时提供 `"invite":"<房间邀请>"` 和 `"resume":"<个人重连票>"` |
| 服务端确认 | `{"type":"welcome","id":"p1","invite":"<房间邀请>","resume":"<个人重连票>"}` |
| 客户端输入 | `{"type":"input","seq":1,"input":{"op":"wave"}}` |
| 全房快照 | `{"type":"frame","frame":{...}}` |
| 主动退出 | `{"type":"bye"}`，释放席位，票立即作废 |
| 错误 | `{"type":"error","code":"world"}`，随后关闭连接 |

`world` 是客户端约定的世界兼容版本，取 1–100 个英数字或 `._:-`。首个客户端确定，后续必须一致。它只做兼容检查，不校验本地包的真实性。输入见 [RoomInput](../src/online/types.ts)。每条连接的 seq 使用单调递增的正安全整数，重复及过期输入直接忽略。服务端分配玩家 ID。

### 大厅、可见范围和管理权

只查大厅不用占位。服务端只回传同世界、同联机包、主动公开且有人在线的房间。公开字段限制在 `id,title,topic,seats,online,activity,locked` 和可选的 `capacity`。缺省容量为 6。在线人数不含掉线保留位，判断是否已满用 `seats`。公开 ID 和私邀是不同的随机值。标题由服务在限定的地名和编号内分配。列表是时间切片，实际加入仍须经服务验证，`gone` 表示入口失效，`locked` 表示暂停接纳。

每个房内快照的 `lobby` 包含 `title,topic,open,owner,locked` 和可选的 `capacity`。客户端可按下面的格式发送指令。只有当前房主的指令生效，其他人不能替房主操作。

```json
{"type":"input","seq":4,"input":{"op":"lobby","kind":"publish","topic":"badminton"}}
```

- `publish` 上架或修改主题。`hide` 撤下公开入口，再次上架分配新 ID。已经分享过的私邀继续有效。
- `lock` 暂停新成员加入，包括持邀请的访客。已断线者仍可凭重连票回来。`unlock` 恢复。
- 离开或保留期满后优先由最早仍在线者接任。若没有在线者，首个合法恢复者接任。断线期间保留原管理权。房主拥有大厅设置权，比赛模拟始终由服务端运行。
- 无帐号、无自由文字聊天，无跨进程匹配或持久化。服务器重启后所有邀请及房间失效。部署面向陌生人的长期公网服前还需接入身份、封禁、举报、来源限流与监控。

### 短暂掉线与主动退出

网络中断或心跳超时后，服务器为该玩家保留 30 秒席位。用原房间邀请和个人重连票重入，沿用原 ID、换发新票，输入序号可以从 1 重新开始。旧连接还在线时会返回 `active`。发送 `bye`、违反协议被移出或超过保留时间都会释放席位，对应票随即失效。最后一个席位释放时销毁房间，原邀请失效。

支持断线保留的游戏在 `RoomSimulation` 同时实现 `suspend(id)` 和 `resume(id)`。服务端在保留期间调用前者，玩家及时回来时调用后者，避免把短时掉线当成退赛。保留期内若仍有其他玩家在线，房间继续运转，具体比赛暂停逻辑由游戏决定。全员断线时房间停止模拟，超时计时独立运行，过期仍调用 `remove(id)`。只实现其中一个方法或都没有的旧游戏继续按掉线 `remove`、重连 `add` 运行，只保留席位和玩家 ID。

服务器使用单调时钟推进 60 Hz 模拟，每 3 步检查一次待发送状态。拥塞时发送队列超过 64 KiB 的客户端跳过当次快照。单次调度最多追赶 5 个模拟步，跳过过旧帧，只发送最新快照。无人在线的房间暂停模拟。握手后 5 秒内发送 hello 或一次 list。每 10 秒心跳一次，下一次检查未回应会断开。每连接每秒补充 40 个消息额度，上限 50，包含 ping/pong。单包上限 2 KiB，最多 16 个分片。

错误码按恢复操作分组。协议或输入错误收到 `invalid`、`input` 或 `version`，检查客户端。世界不符收到 `world`。房间失效收到 `invite`，请求新邀请。重连票失效收到 `resume`，可以用邀请重新加入。旧连接仍在收到 `active`，等待回收。满员、达到房间上限、超速、握手超时和游戏内部异常分别是 `full`、`busy`、`rate`、`timeout`、`internal`。路径和来源不符在升级前返回 403。超长帧、无效 UTF-8 或网络故障可能直接关闭，客户端不能依赖一定会收到 JSON。

参考 [ws 服务端 API](https://github.com/websockets/ws/blob/master/doc/ws.md)、[RFC 6455 §10.2](https://www.rfc-editor.org/rfc/rfc6455#section-10.2) 和 [OWASP WebSocket 安全指南](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html)。
