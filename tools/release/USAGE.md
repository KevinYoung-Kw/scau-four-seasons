# 给自己的校园版本发一个 Release

改了一座楼、一张地图或一款小游戏，可以在自己的 Fork 发布。把源码、所需底本和复现步骤绑到一个版本，其他人就能在同一起点继续做。想让更多人看到，可以带着 Release 链接、署名和画面来[五山作品展投稿](https://github.com/KevinYoung-Kw/scau-wushan/issues/new?template=showcase.yml)。

## 先决定发什么

| 你的改动 | 仓库里保留 | Release 里提供 |
| --- | --- | --- |
| 新建筑、车辆、材质 | 生成脚本、输入说明和一个最小例子 | 指向固定版本的源码和运行命令。能从零生成时，无需再传同一份大工程 |
| 在现有底本上补了一条路 | 脚本、底本版本、下载地址和校验值 | 写明沿用的底本，注明能看到变化的场景和帧号 |
| 在 Blender 里手工雕过、画过贴图 | 导入和检查脚本、授权信息 | 如果脚本无法还原这些修改，发布包含修改的底本与校验清单 |
| 基于校园开发新游戏 | 玩法源码、工具版本和构建命令 | 离线试玩或静态包、源码、依赖与署名。只发布有权分发的素材 |

一个公开版本应当能从新目录复建。**第一次发布前，先换个文件夹试一次。** 把下载所需的路径写全，避免只在自己的工作机上能运行。

## 手工做过的 .blend 怎样打底

1. 在 Blender 中另存副本，使用「文件 → 外部数据 → 报告丢失文件」检查外部引用。对允许分发的资源执行「打包资源」并保存。另行检查链接库、字体、视频和缓存。在新目录打开副本，复查贴图和场景。清理私人路径、账号资料及不可再分发的素材。
2. 以 `Campus-R1.blend` 为例，在仓库根目录执行下列命令。小工程可直接附单文件和 SHA-256。大工程可使用分卷工具，默认每卷 96 MiB。脚本只处理文件，不会启动 Blender 或上传。

```sh
python3 tools/release/blend_parts.py split Campus-R1.blend --out parts-R1
python3 tools/release/blend_parts.py join parts-R1 --out check-R1
```

3. 两次显示的 SHA-256 应一致。再打开 `check-R1/Campus-R1.blend`，确认关键镜头、材质、可编辑集合。分卷保证文件完整，无法补齐原本就缺失的素材。
4. 在自己的 Fork 提交生成脚本和用法。进入 **Releases → Draft a new release**，选择已测试的提交和新标签，例如 `campus-v1.0.0`。将 `parts-R1/` 里的 `base.json` 和全部分卷作为附件。写明 SHA-256 和下方下载方法后发布。用未登录的浏览器下载到全新目录，再次验证。

下载者可以从 Release 页面保存全部分卷及清单到同一目录，再执行上面的 `join`。已安装 GitHub CLI 的读者也可将以下示例的 OWNER、REPO、标签换成实际值。

```sh
gh release download campus-v1.0.0 --repo OWNER/REPO --pattern 'Campus-R1.blend.*' --pattern 'base.json' --dir parts-R1
python3 tools/release/blend_parts.py join parts-R1 --out check-R1
```

分卷清单的结构与五山底本相同。新底本要有自己的标签、文件名和校验值。五山现有生成器会核对 R60.1 底本及其内部对象，换底本时还需要适配提取脚本、坐标和回归测试。

## 维护一个稳定入口

- 分享当前版本用 [Releases/latest](https://github.com/KevinYoung-Kw/scau-wushan/releases/latest)。程序依赖指向具体标签和 SHA-256。历史版本被其他项目引用时，保留文件和固定链接，并在旧版说明顶部指向当前版。
- 在 Release 说明里列出版本、依赖与许可、命令、预计空间、输出位置、验证方法和已知差异。更新前先在草稿中检查附件，再发布并设为当前正式版。五山把旧版标记为归档，使用 GitHub 的 Pre-release 标记让它们退出正式版列表。
- 修改 Fork 时执行 `python3 wushan.py examples --checkout .`。直接运行原版启动器会取回五山固定的源码快照。要发布自己的一键启动器，先推送已验证的源码提交，再把 `wushan.py` 的仓库、快照提交、归档目录名、树摘要以及网页来源改为你的版本。完整下载还需检查 `src/campus/terrain74/download.py` 的底本来源。不要把上游启动器当成你的新版发布。
- 维护本仓库时运行 `python3 tools/release/build_assets.py --out release-files`。它从指定文件生成启动器副本、独立示例包、游戏工具包和 SHA-256 清单。只在本地写文件，不会推送、创建标签或改变站点。发布前解压两个包，实测两个 HTML、独立建模与全套校验。详见[五山复建指南](../../docs/REBUILD.md)。
