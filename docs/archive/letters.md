# 《五山来信》历史存档

2026 年 12 月 20 日封存。新游戏、引擎和玩法在 [main](https://github.com/KevinYoung-Kw/scau-wushan) 同仓开发。[进入《游历五山》](https://kevinyoung-kw.github.io/scau-wushan/play.html) · [读引擎代码](../../engine/) · [写玩法](../../game/)

- [旧网页源码、开发指南和复测工具](https://github.com/KevinYoung-Kw/scau-wushan/tree/wushan-letters-archive-20261220/web)
- [完整快照](https://github.com/KevinYoung-Kw/scau-wushan/tree/wushan-letters-archive-20261220) · [下载快照 ZIP](https://github.com/KevinYoung-Kw/scau-wushan/archive/refs/tags/wushan-letters-archive-20261220.zip)
- [旧作离线版](https://kevinyoung-kw.github.io/scau-wushan/wushan-ride.zip) · [旧版署名](https://github.com/KevinYoung-Kw/scau-wushan/blob/wushan-letters-archive-20261220/web/README.md#资料与署名)

归档标签 `wushan-letters-archive-20261220` 指向 `00b1688074f056768bd9d0c9e4ae43ab14434a61`，保留当时的 WebGL 客户端、旧启动器、网页测试、模型和装配脚本。旧离线包有独立版本，构建结果可能不同。

## 单独复建旧网页

```sh
git clone --depth 1 --branch wushan-letters-archive-20261220 https://github.com/KevinYoung-Kw/scau-wushan.git wushan-letters
cd wushan-letters
git rev-parse HEAD
python3 web/pack.py
```

只在该快照里按旧版说明操作。现行首页仍可观看四季影集和短片，进入游戏指向五山引擎。部分地形导入器核对更早的网格签名，重做烘焙时请按 [上游清单](../../engine/content/campus/upstream.json) 取得对应提交的独立副本。日常编译直接使用随引擎提供的运行输入。

## 复建 12 月 18 日的四区夜骑版

复查该版网格、素材或打包差异时，用 [#21 的配套启动器](https://github.com/KevinYoung-Kw/scau-wushan/blob/7f229f5afcd8435738f91e2f8d394bc05c936d0c/wushan.py)。它校验建模源码 `d699161` 和历史网页包 `51e52de`，避免把其他版本的分区网格交给旧校验器。下载约 165 MB。请在含完整历史的仓库根目录执行，使用新的输出目录和 Python 3.13。

```sh
out=$(mktemp -d)
git show 7f229f5afcd8435738f91e2f8d394bc05c936d0c:wushan.py > "$out/letters.py"
python3.13 -IB "$out/letters.py" web --out "$out/kit"
```

已有这两份输入时，可在最后一行加 `--source-zip <建模源码包> --web-zip <历史网页源码包>`。后者也可从[历史目录](https://kevinyoung-kw.github.io/scau-wushan/archive/d6991615be2b/wushan-source.zip)取得。前者按文件名和内容计算整树指纹，压缩方式不影响验证。

| 复核对象 | SHA-256 |
| --- | --- |
| 建模源码树 `d6991615be2ba2b407329827e34f15ae2f6de513` | `16c86b9e19146c8654f8a03e1b6c867d5cdbb7fbc2831f46751e8d6a301aa9e1` |
| `51e52ded28ac8fa983b1c1b254c7ff45a4c955b3` 的 `wushan-source.zip` | `fbd32b725063cbe400857b4c72096d00ffe659aac3885997216e7b68dd379619` |
| `kit/web/publish/index.html` | `28f41893ba3b648882f52020f11dbf5a1465f1810ecb826ed88a89f35b4010e8` |
| `kit/web/publish/wushan-ride.zip` | `92464b09dd3757a171c4b8812cd1c6caf47a2af21f741dabd9cec676a04e1a30` |

主分支的 `wushan.py` 继续专用于 Blender 复建，沿用现有模型缓存和验收记录。以上两份快照只用于重现旧网页。
