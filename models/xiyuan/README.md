# 华山 · 西园餐厅 V11

[前往 Release](https://github.com/Qiongkura/scau-four-seasons/releases/tag/xiyuan-v11.0) · [下载离线交互版](https://github.com/Qiongkura/scau-four-seasons/releases/download/xiyuan-v11.0/Xiyuan-v11.html) · [高清宣传图](https://github.com/Qiongkura/scau-four-seasons/releases/download/xiyuan-v11.0/Xiyuan-v11-collage.jpg)

西园饭堂位于华南农业大学西湖北岸，在校园清单中编号为 HS-052，地图轮廓号为 317102401。V11 以独立模型发布。另有[游戏里的西园入口](https://wushan.kw-aigc.cn/#xiyuan)，[旧版配准与接地](https://github.com/KevinYoung-Kw/scau-wushan/blob/wushan-letters-archive-20261220/tools/site-geometry/README.md)由网页整合层处理。

![西园餐厅三维模型渲染，正门、餐区、湖侧与露台](../../docs/xiyuan/preview.jpg)

## 选择文件

| 下载 | 用途 |
| --- | --- |
| [完整 Blender 工程](https://github.com/Qiongkura/scau-four-seasons/releases/download/xiyuan-v11.0/Xiyuan-v11.blend) | 内嵌 35 张贴图。用 Blender 5.3.1 打开，按数字小键盘 0 查看相机，切换第 1 至 19 帧选择机位。 |
| [离线 HTML](https://github.com/Qiongkura/scau-four-seasons/releases/download/xiyuan-v11.0/Xiyuan-v11.html) | 保存到电脑后用 Edge 或 Chrome 打开，可剖切、测距和切换机位。 |
| [GLB 模型](https://github.com/Qiongkura/scau-four-seasons/releases/download/xiyuan-v11.0/Xiyuan-v11.glb) | 需支持 EXT_mesh_gpu_instancing 的查看器。单位为米，Y 轴向上。 |
| [19 张 4K 渲染图](https://github.com/Qiongkura/scau-four-seasons/releases/download/xiyuan-v11.0/Xiyuan-v11-gallery.zip) | 解压后打开 Xiyuan-v11-final.html，用左右键切换。原图在 v11-final 目录。 |
| [分享 JPG](https://github.com/Qiongkura/scau-four-seasons/releases/download/xiyuan-v11.0/Xiyuan-v11-collage.jpg) · [无损 PNG](https://github.com/Qiongkura/scau-four-seasons/releases/download/xiyuan-v11.0/Xiyuan-v11-collage.png) · [单页 PDF](https://github.com/Qiongkura/scau-four-seasons/releases/download/xiyuan-v11.0/Xiyuan-v11-collage.pdf) | 八机位宣传拼图，位图为 3840 × 5400 像素，PDF 未加出血。 |
| [复建输入包](https://github.com/Qiongkura/scau-four-seasons/releases/download/xiyuan-v11.0/Xiyuan-v11-inputs.zip) · [SHA-256 清单](https://github.com/Qiongkura/scau-four-seasons/releases/download/xiyuan-v11.0/SHA256SUMS.txt) | 从源码生成主模型时使用。浏览成品无需输入包。 |

## 场景与精度

一楼有湖侧卡座、连续窗口和从洗手台右侧进入的卫生间通道。二楼包含临街正门、花槽卡座、炒粉窗口及三楼梯口。三楼包含迎面五档、蜜雪冰城、内凹回收区和露天餐区。建议查看第 1 帧正门、第 9 帧二楼尽头和第 19 帧三楼窗口。

| 统计范围 | 多边形 | 三角面 |
| --- | ---: | ---: |
| 完整 Blender 场景，含远景与展示底板 | 48,380,090 | 61,940,181 |
| 主体与场地 | 34,865,299 | 46,511,179 |
| 共享网格各计一次 | 1,501,688 | 1,704,028 |

前两行按实例展开计数。GLB 与网页保留主体、场地、36 棵现场乔木、73 辆电动车和 68 台空调外机，省去展示底板与示意远景树列。网页使用简化灯光和材质。高精度场景建议在桌面设备查看。

## 从源码复建

在本目录放入下载的 `Xiyuan-v11-inputs.zip`。准备 Node.js、Python 3.10 或更新版本、Blender 5.3.1。可在独立 Python 环境下运行下列命令。

```sh
npm ci
python -m pip install numpy Pillow
python build.py --blender blender
```

若 Blender 不在 PATH 中，把第二个 blender 换为可执行文件完整路径。脚本先核验输入包，再解压到 cache/v11，重新生成几何、家具、Blender 工程、GLB 和交互页面，覆盖 output 下的同名文件。最后执行通行、实例、贴图和机位检查。可单独从打包工程渲染三个角度。

```sh
blender --factory-startup -b output/Xiyuan-v11.blend --python-exit-code 1 -P render_v11_views.py -- entrance dining frontStalls
```

在 Windows 独立目录复建通过，GLB 的 SHA-256 与发布原件一致。已检查模型内的通道和楼梯采样，未做整校接地与双向试骑。Blender 文件的二进制内容可能因版本、保存路径和打包顺序变化。

## 依据与使用范围

外轮廓参考地图量距和现场照片，三条控制边为 91、73、29 米。Blender 用 Z 轴向上，二楼广场为基准，一楼与三楼地坪约为 −4.70 米和 +5.00 米。曲线、层高、座位数量、遮挡处和设备尺寸按实拍估算，仅供场景展示。

材质输入包提供预烘焙图集与华山宿舍 V11 中复用的场景构件，包含乔木、空调和经合并改色的 BlenderKit Scooter 电动车。项目代码的授权见 [LICENSE-MIT](LICENSE-MIT) 和 [NOTICE](NOTICE.txt)，第三方素材、品牌及店招保留各自权利。原位置数据含 © [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)。

图集使用 Cycles 渲染，部分人物为拍摄轮廓贴片，光照、植被和陈设针对指定机位调整。公开复建流程生成 V11 主模型。含完整实拍照片的静帧工程和原片留在本地，复建主工程不会逐像素重现宣传图。
