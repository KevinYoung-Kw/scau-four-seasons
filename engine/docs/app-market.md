# 手机应用市场与选装玩法包 v1

首个接入示例为 [五山突围](../optional/README.md)，可从 [清单](../optional/breakout/manifest.json) 和 [构建脚本](../scripts/outing/package.mjs) 查看完整用法。主仓原有的 [社区 JSON 包](../../tools/gamekit/PACKS.md) 仍由构建工具校验和编译。两套入口可以共存。市场不执行社区 JSON 中的脚本，也不从存档或链接安装代码。

## 玩家会看到什么

第一次进校园可以直接漫游、打开背包、拾取物品和使用储物柜。手机桌面只读取本机的安装清单。此时目录、封面、选装代码和模型的请求数都应为零。

按 **P** 打开手机，点 **应用市场**。打开「发现」时读取目录和封面，点「安装」才下载选中的包。安装结束点「打开」进入玩法。手机桌面预留一个玩法快捷位，所有已安装玩法都能从「应用」和市场的「已安装」找到。背包也有应用市场入口。网页可用 `#market` 直达，兼容旧链接 `#extensions`。

卸载需要确认，删除安装记录和本体，玩法仓库、校园背包和校园存档各自保留。浏览器清理站点数据会一并清除本地记录。不同来源、端口和浏览器配置不共用安装。离线 HTML 不访问市场服务器，在市场里选择同版 `.wspack` 即可。旧版手动安装的文件需要重新安装，可在市场清理旧文件。

## 构建和部署

在 `engine/` 按引擎说明准备依赖和校园美术资源。以下命令只写入本机。

| 命令 | 结果 |
| --- | --- |
| `npm run market:build` | 烘焙地图路线，生成选装文件、目录和基础版认可的摘要，再构建校园并检查分包 |
| `npm run market:serve` | 在 `http://127.0.0.1:4187/` 预览。环境变量 `PORT` 可改端口 |
| `npm run market:smoke` | 对运行中的预览做浏览器检查，支持在 `--` 后传预览地址 |
| `npm run market:stage` | 分别验证并输出基础站点与本次市场目录的绝对路径，不上传文件 |
| `npm run outing:smoke` | 用离线 HTML 检查文件导入、跳伞、回到校园和卸载 |
| `npm run outing:ride` | 在运行中的市场预览检查收枪、找车、驾驶和下车 |

沿用站点发布流程放置第一份输出中的 `play.html` 和静态依赖。将第二份输出里的 `market/` 作为独立目录放在 `play.html` 旁，支持子路径部署。先放有摘要的文件，再更新目录与对应的客户端。请不要把 `market/` 加入首页预载、离线 HTML、整站预缓存或基础包下载清单。缺少市场服务时，基础校园和已安装的兼容玩法仍可使用。

使用 HTTPS 或本机地址。目录和包建议设置 `Cache-Control: no-store`，通过 IndexedDB 管理安装和卸载。没有预压缩支持的静态服务器直接返回原始文件即可。提供 gzip 时，响应原始文件名，附上 `Content-Encoding: gzip` 和 `Vary: Accept-Encoding`。包按 `application/octet-stream` 传输。使用内容安全策略时，审阅过的模块需要允许 Blob 模块、内联样式和 data 图片。目录不接受下载地址或重定向。

## 格式和边界

规范以 [marketSpec.ts](../src/app/marketSpec.ts) 和 [校验代码](../src/app/extraInstall.ts) 为准。所有路径都相对当前游戏页面，均由客户端构造。

| 路径 | 内容与限制 |
| --- | --- |
| `market/v1/catalog.json` | UTF-8 JSON，格式 `wushan.market.1`。最多 96 KiB，`apps` 最多 32 项，每项 ID 唯一 |
| `market/v1/<id>.<cover>.svg` | 可选封面。最多 64 KiB，校验摘要后仅在图片元素使用 |
| `market/v1/<id>.<hash>.wspack` | UTF-8 JSON，格式 `wushan.activity.1`。解压后最多 64 MiB，随包携带 `info`、`module`、`style` 和 `notice` |

每项包含稳定的点分小写 `id`、三段数字 `version`、地图版本 `world`、短名 `name`、完整名 `title`、简介 `summary`、最多三个特点 `features` 和操作说明 `controls`。构建时补齐原始文件长度 `bytes`、SHA-256 摘要 `hash` 和可选的封面摘要 `cover`。`world` 对应当前校园的 `WorldDef.version`。

v1 仅允许随基础版审阅的第一方模块。模块在页面上下文执行，拥有页面能力。构建工具把每个包的身份、版本、地图、长度和目录项摘要写进 [knownExtras.ts](../src/app/knownExtras.ts)。目录项摘要按原字段顺序对 `JSON.stringify(item)` 的 UTF-8 字节计算。服务端可调整条目顺序、下架或恢复已认可的版本。新增可执行代码、变更介绍或封面后，须重新生成摘要并发布匹配的基础客户端。服务器单独替换文件无法授予执行权限。

安装时逐块限制解压后字节数，校验长度、地图和摘要。启动时重新校验本地原始字节，才加载模块。市场在 `wushan.market.1` 数据库中分别保存 `apps` 和 `packages`，同一事务更新两者，并检查旧版本以防跨窗口互相覆盖。下载中断、校验失败和写入失败均不替换原文件。旧版本若已不兼容，须更新后才能运行。

## 接入一种玩法

以下示例只说明构建接口。空市场只需调用 `publishLocalCatalog([])`。接入玩法的分支应先生成经过审阅的完整目录，再用 `node scripts/build.mjs --map=campus --community --contact-wire` 构建对应客户端。目录与认可表由同一次打包生成，部署时以这次输出为准。

```js
import {publishLocalCatalog} from './scripts/market.mjs'
publishLocalCatalog([{
  manifest: 'optional/demo/manifest.json',
  world: campus.version,
  module: bundledScript,
  style: bundledCss,
  notice: licenseText
}])
```

1. 在 `optional/` 下建立独立模块目录，准备清单、封面、许可说明和入口。入口导出 `activate(host)`，按 [ExtraHost 和 Extension](../src/app/extraApi.ts) 实现生命周期。按需使用主包场景、背包、输入和结算接口。退出时注销监听、释放临时场景，恢复校园状态。
2. 将自包含的单文件模块和样式打包，准备 `manifest` 路径、地图版本 `world`、脚本字符串 `module`、样式字符串 `style` 和许可字符串 `notice`。可另传 `cover` 路径和本地文件导出路径 `copy`。把全部已审阅条目一次传给 [publishLocalCatalog](../scripts/market.mjs)。不得把选装入口静态导入主客户端。按稳定 ID 隔离个人进度。
3. 在干净浏览器验证校园和手机首页零市场请求、发现仅加载介绍、取消或损坏时无残留、刷新后本地启动、卸载保留进度。检查 `npm run typecheck`、`node --import tsx --test tests/market.test.ts` 和玩法本身的结算。
