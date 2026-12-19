# 启林 37 · 办公椅编辑版

[回到工作室记录](zhanguan-studio.md) · [重建脚本](../../src/campus/addons/zhanguan/chairs.py) · 2026 年 12 月 19 日

从展厅灯箱版复建并另存至 `Wushan-parts/zhanguan_chairs_editable/Wushan-Zhanguan-Chairs.blend`。本轮以适度提升网格细度并改善材质写实感为目标，单独改造办公椅与测试工位转椅；图书、沙发等后续改动以各自脚本与工程为准。

## 查看与编辑

| 帧 | 画面 | 对照图规格 |
| --- | --- | --- |
| 37，默认 | 东排弓形椅的肩角、网面、扶手和座布 | 3840 × 2160，最多 64 采样 |
| 38、40 | 测试工位全椅、头枕托叉与横向腰托 | 2880 × 1620，最多 48 采样 |
| 39、41、4 | 接待区双椅、弯管与防滑脚垫、工作岛全景 | 2304 × 1296，最多 32 采样 |
| 12 | 工作岛左前景 | 4K 左下局部 1300 × 1040，最多 64 采样 |

- 工程内 6 把工作椅、2 把接待椅、1 把测试工位转椅，数量沿用原场景。将接待椅 01 沿世界 X 正方向推入桌下 10.5 cm，消除原座壳、左扶手和网背与沙发右扶手的相交。其他椅子保留原位置和朝向。
- 选「工作椅」「接待台」「测试工位」集合中的椅子主体移动整把。网背带动编织面、压条、腰托和白椅头枕，坐垫带动滚边，底架带动脚垫或各个脚轮。部件网格和材质互相独立，网布共用一张内置的周期纹理。编辑「网布 · 织距」UV 可局部缩放纹路。
- 黑椅先用东排 01 试做，再复用到其余七把。原版每把 1,436 面，细化后每把 26,838 面、13 个网格。白椅从 1,500 面调到 31,076 面、21 个网格。背框内外轮廓分别用曲线放样，坐垫有前沿下卷、侧翼和浅凹。网布的孔隙、起伏和纱线明暗来自程序生成的 512 × 512 无缝小样，横向每八孔重复一次。网布保留开放边界，未逐根建丝。
- 现场依据为本地 219 视频第 3060、3126、4415、4482、4540 帧的黑椅及第 2742、4598 帧的白椅。上缘紧固件、弧形网背下缘、腰部横槽、白椅托叉和腰带按可见外观处理。八把黑椅沿用同款弓形结构，实拍中还有椅架不同的座椅，未逐把对应。管径、织距、材料、轮组与遮挡处为估计，未确认产品型号。
- 弓形架和软座分层参考 [Milani FRAME 规格](https://www.sm-milani.com/download-file-free?file=en%2Fpublic%2Fframe%2FSEM_DTEC_FRAME+Mesh+Cantilever.pdf) 和 [Rhuba](https://waveoffice.co.uk/product/rhuba-mesh-back-cantilever-visitor-chair/)，白椅的分件参考 [HBADA P2 Max](https://hbada.com/products/hbada-p2-max-ergonomic-office-chair)。表面按 [Blender Principled BSDF](https://docs.blender.org/manual/en/latest/render/shader_nodes/shader/principled.html) 分别调整粗糙度、织物光泽和微凹凸。未导入外部模型或纹理。

## 复建与检查

从仓库根目录运行，使用 Blender 5.2.2 LTS 和随附的 NumPy，输出位置如有同名工程请换新目录。

```powershell
$src = "Wushan-parts/zhanguan_lightboxes_editable/Wushan-Zhanguan-Lightboxes.blend"
$script = "src/campus/addons/zhanguan/chairs.py"
blender --factory-startup -b -Y $src --python-exit-code 1 -P $script -- --out Wushan-parts/zhanguan_chairs_rebuild
```

- 回读 125 个椅子网格、265 份单用户材质和全场 16 张打包图。原有 36 个机位保留，新增 37–41。第 4 帧核对其余 1,097 个原有对象的变换和层级，对网格另比对顶点、面数及材质名，均一致。37 次父级移动检查通过。
- 脚垫和五组脚轮均接地。用基础网格的包围盒和三角面相交检查椅间、椅子与其他场景物件，未发现穿插。连接处使用相接或嵌合的独立零件，未做承重、转动或软体仿真。
- 用 Cycles OptiX 单独渲染上述对照。原工程设置保留 3840 × 2160、最多 128 采样、曝光 −0.53。未逐一渲染全场 41 个视角。
