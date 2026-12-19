# 启林 37 · 图书编辑版

[返回室内工程](zhanguan-studio.md) · [上一个版本](zhanguan-chairs.md) · 2026 年 12 月 19 日

从办公椅编辑版另存，工程及内嵌预览的对比页在 `Wushan-parts/zhanguan_books_editable/`。本轮统一处理封面和纸张，沿用室内灯光和曝光。实际书目未核对。

| 本地文件 | 用途 |
| --- | --- |
| `Wushan-Zhanguan-Books.blend` | 完整可编辑场景，默认第 42 帧。按 Z 选材质预览或渲染，F12 输出。 |
| `compare.html`（仅本地） | 局部开发时生成的离线对比页（未入库）：42 看接待角书脊，43 看书架顶封面，45 看纸页，44 看锦旗后的书，15 看接待区全景。 |
| `Wushan-Zhanguan-Books.glb` | 仅含 65 本书及内嵌贴图，保留室内坐标和每本书的父子层级，不含灯具和相机。 |
| `maps/` | 展开图、纸页底色和两套切线空间法线、粗糙度与金属度贴图。 |

## 改动范围

- 沿用原场景的 28 本前排立书、12 本后排立书、6 堆共 24 本平摞书及 1 本维修手册。参考 219 视频关键帧 13、15 的疏密、倾斜与配色。开本、罩色、书名和馆藏签均为陈设示意。维修手册沿用项目图集的旧图，缩小到桌沿和表单之间。散页、登记表和相框保持原状。
- 装帧结构参考 [BookGen](https://www.oweissbarth.de/software/bookgen/) 的书芯退让、封板厚度和压槽参数。另参考 [Modeling Clutter Assets](https://www.youtube.com/watch?v=bUvuKS1BIYI) 中书脊与书页内缩的做法。几何与贴图由本项目脚本生成，未引入外部模型或材质包。
- 书封用细砂哑膜、折槽和包边，书脊标签已并入印刷图。纸芯三面略缩入封板，书口中段微凹，按厚度铺设纸页和纸帖纹理。每本 480 个三角面，合计 31,200 个，整组共用 2 份材质。没有逐页建模或烘入灯光。

## 修改与导入

选书封移动单册，子物体为书芯。选书堆父级移动整摞。单册原点在书脊底端中央，局部 +X 指向书口，+Y 指向天头，+Z 指向封面。

`jackets.png` 为 4096 × 4096，按 4 列 6 行排版，格号从 1 开始。每格宽 1024、高 680 像素，从左至右为封底、书脊和封面。改一个格子会影响所有使用该格的书。只换某一本时可单独复制材质与贴图或移动该本的「印刷展开」UV。

导入游戏时，书封的印刷用 `TEXCOORD_0`，法线及粗糙度用 `TEXCOORD_1`，保留第二套 UV，避免自动重新展开时覆盖。纸芯只用 `TEXCOORD_0`。底色使用 sRGB，法线和材质通道读取线性值。`*_mr.png` 的 G 通道为粗糙度，B 通道为金属度，`*_n.png` 为 +Y 法线。GLB 导出时解除书堆分组，每册为一个根节点。

## 本地复建

从仓库根目录使用 Blender 5.2.2、系统 Python、NumPy、Pillow 和 [fonts.py](../../src/campus/addons/zhanguan/fonts.py) 探测的中文字体（可通过 `ZHANGUAN_FONT` 覆盖）。需要已生成的办公椅版及同目录的原印刷图集与坐标文件。选择新输出目录。

```powershell
$q = "src/campus/addons/zhanguan"
$src = "Wushan-parts/zhanguan_chairs_editable/Wushan-Zhanguan-Chairs.blend"
$out = "Wushan-parts/zhanguan_books_rebuild"
python -B "$q/book_maps.py" "$out/maps"
blender --factory-startup -b -Y $src --python-exit-code 1 -P "$q/books.py" -- --out $out
```

[贴图脚本](../../src/campus/addons/zhanguan/book_maps.py)使用固定随机种子。[装配脚本](../../src/campus/addons/zhanguan/books.py)输出工程和 GLB。对照图及网页为本地检查材料，单独生成。

## 本轮验证

- Blender 5.2.2 LTS 回读 45 个机位标记和 22 张打包图像，原 41 个标记、74 盏灯的变换和功率、曝光保持一致。正式工程仍为 3840 × 2160、最高 128 采样。检查 130 个书封及纸芯网格的封闭性、面朝向、与邻物的交叠、书架和书堆的支承高度，抽查层级联动。
- Cycles OptiX 同机位渲染。第 42、43、45、44、15 帧分别用原尺寸的 64%、70%、74%、40%、50%，最高采样依次为 36、40、44、24、24。预览后同步了办公椅底稿更新，复建前后图书 GLB 逐字节一致。
- 解析 GLB 检查三角面、两套材质、UV、法线、切线和贴图，6 张嵌入图与生成图像素一致。导出器提示材质通道共用采样设置。导入空白 Blender 场景后保留 65 组书封和书芯，世界包围盒角点最大偏差小于 0.001 毫米。未在目标游戏引擎测试材质、光照或帧率。
