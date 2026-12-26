# 华山 12、13 栋与内院

[HS-012、HS-013 分区核对表](../../../../docs/progress/districts/audit/huashan.md) · [依据和待核项](../evidence.md#华山-1213-栋与内院)

本目录从空场景复建两栋楼、圆形连廊、架空层和院子。可单独检查阳台、通道和高差。两栋楼暂按一组处理，不改整校底图、分区入口或网页。

[游戏里的华山东门](https://wushan.kw-aigc.cn/#huashan)。旧版使用单独的[整合层](https://github.com/KevinYoung-Kw/scau-wushan/blob/wushan-letters-archive-20261220/tools/site-geometry/README.md)。踏步、接地和植栽只在整合时调整。

## 在仓库根目录运行

用 Blender 5.3.1 测试，脚本只依赖 Blender 自带的 Python 模块。把最后一个参数换成新的本地输出目录。为保护已有工程，生成器遇到同名文件会退出。

```sh
blender --factory-startup -b --python-exit-code 1 -P src/districts/huashan/dorm_12_13/build.py -- ../hs1213
blender --factory-startup -b ../hs1213/huashan-12-13.blend --python-exit-code 1 -P src/districts/huashan/dorm_12_13/check.py
blender --factory-startup -b ../hs1213/huashan-12-13.blend --python-exit-code 1 -P src/districts/huashan/dorm_12_13/preview.py
```

第一条命令在保存前检查网格。第二条可对保存的文件复测。第三条在工程旁生成或覆盖 `383.jpg` 和 `388.jpg`。默认用 Cycles，支持 OptiX 的机器可在最后一条末尾加 `-- --cycles-device OPTIX`。

## 核对视角

下图直接从本目录生成的场景渲染，使用程序材质与日光。新建独立模型没有对应的同机位旧图。

**C_383**　从外廊望向分户阳台。按两间一组观察边梁和栏杆的浅弧，检查分户墙、空调外机与晾晒杆的关系。

![从外廊望向阳台](383.jpg)

**C_388**　从上层俯看内院。检查圆弧转角、树冠遮挡、红砖路与下沉庭院的衔接。

![俯看华山宿舍中庭](388.jpg)

工程还保留 `C_b1`（底廊）、`C_384`（楼梯）、`C_b6`（外廊）。机位按现场观察方向近似拟合。

## 脚本分工与开销

- `architecture.py` 按楼栋、楼层及用途组织网格，生成主体、门窗、洗台、楼梯、铺地和陈设。
- `trees.py` 用固定种子重建四株主要乔木，叶簇共享网格。`balconies.py` 细分阳台前缘，调整浅弧和外侧固定件。
- `check.py` 检查阳台门从关闭到外开 90° 的运动包络、洗台配对、左侧平通与右侧梯段、浅弧采样和底廊净空。通过表示模型内部一致，不能验证真实尺寸。
- 本次生成 14,350 个网格对象，按实例展开约 4,823 万三角面。枝叶、栏杆及生活陈设开销较大。网页接入前建议保留树干与主枝，将叶簇换成简化树冠，减少栏杆分段并剔除远处小件。尚未做网页导出。

脚本按仓库 Blender 脚本的 GPL-3.0-only 许可提交。没有打包相册原图、照片贴图、另行下载的车辆、外部字体或 UE 工程。

## 可选的标准六人间

运行上述 `build.py` 后，在仓库根目录执行以下命令。第二步复开副本，最后两步按相同机位渲染，预览图保存在工程旁。需要加速时可按上文选择 Cycles 设备。

```sh
DORM=src/districts/huashan/dorm_12_13
blender --factory-startup --disable-autoexec -b ../hs1213/huashan-12-13.blend --python-exit-code 1 -P "$DORM/six.py"
blender --factory-startup --disable-autoexec -b ../hs1213/huashan-12-13-six.blend --python-exit-code 1 -P "$DORM/six_check.py"
blender --factory-startup --disable-autoexec -b ../hs1213/huashan-12-13.blend --python-exit-code 1 -P "$DORM/six_preview.py"
blender --factory-startup --disable-autoexec -b ../hs1213/huashan-12-13-six.blend --python-exit-code 1 -P "$DORM/six_preview.py"
```

`six.py` 只接受后台加载的独立楼栋，另存为 `huashan-12-13-six.blend`，已有同名文件时退出。原版检查仍用 `check.py`，其中的采样点属于原轴网。新版使用 `six_check.py`。

| 原版三楼 | 调整轴网并加入六人间 |
| --- | --- |
| ![原版第三层](six-before.jpg) | ![六人间第三层](six-after.jpg) |

两图均截于三层室内地面上方 1.676 米，切去上铺便于查看桌柜。机位固定，楼梯间随轴网移动。下图换至正上方，13 栋在上，12 栋在下，右端可见 13 栋的四间反向户型。预览隐藏树木、其他楼层和部分阳台陈设，未改写工程。

![两栋三层共 34 间宿舍和 4 处楼梯](six-plan.jpg)

### 门距和地砖

关上两扇门后，从入户门内侧门板量到阳台门内侧门板，沿过道为 17.5 × 0.50 = **8.75 米**。模型保留 8.45 米的墙内布置段，将入户门扇和五金在门框内向室内移动 28.5 毫米。两端各有 70 毫米、230 毫米位于门洞内，分配比例来自模型。宿舍地砖沿入户门起排，卫浴和阳台另铺。

复测时在过道中线、地面上方 450 毫米处向两端投射射线，命中门芯。阳台门用合页关闭角计算，不改场景中门扇的开合状态。

### 布置与复测

- `six_shell.py` 从原楼栋的门洞和开间调整楼板、分户墙、侧窗、楼梯平台与端部收口。保留圆形连廊位置和楼梯间宽度。各尺寸的来源见[现场记录](../evidence.md#华山-1213-栋与内院)。
- `six_furniture.py` 生成一套家具及卫浴。站在过道面向床，每床右侧一把斜梯。蚊帐架顶帽高 2.90 米，与天花间隙暂取 50 毫米，可在 `six_furniture.py` 中调整 `CANOPY_GAP`。桌、椅、柜各是独立对象，可单独移动。包厢式里桌柜转向，分占床下两端，柜门朝内。改顶点前请先将共享网格转为单用户。
- `six.py` 以种子 121306 和楼栋、楼层、开间序号分别抽样。开放、包厢、混合的权重依次为 45、45、10。各床可独立换向。此次生成 79 间全开放、64 间全包厢、9 间混合。布置可以重复，序号仅供模型定位。
- 在 Blender 文本编辑器查看 `HS17 rooms.json`。编码依进门后的左排、右排各从近门排到阳台。1、2 代表包厢，3、4 代表开放。面向该床时奇数为桌在左，偶数为桌在右。相机集合 `HS17 | Camera bookmarks` 中可选室内视角。
- 在 Blender 5.3.1 复开检查 152 间、912 张床的尺寸和变换，复测 152 组关闭门板间距、2,128 处踢脚线净距、8,512 处墙面净宽和 124 对相邻开间。靠阳台处遇到突出的门框时继续测至墙面。逐床检查蚊帐架顶帽与天花的间隙，并核对床架与灯具、空调及管线是否相交。检查家具和原楼体网格相交时排除地板表面的接触。未覆盖家具内部所有零件、开门全过程和游戏碰撞。
- 新增的 30 个共享网格合计 25,832 个三角面，按全部实例展开约 608 万个三角面。共享网格节省几何存储，渲染和导出仍有开销。