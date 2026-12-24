# 泰山快递服务中心的定位、装配与核验

[投稿 #56](https://github.com/KevinYoung-Kw/scau-four-seasons/pull/56) 来自 FeiYi-od。保留了[独立场景和视频对照说明](../../src/districts/taishan/express/README.md)，游戏复用主厅、取件柜、分拣钢架和寄件蓝棚。现场参照用的临时路面、草坡和树木随独立工程保存。校园沿用真实地图中的道路、树木和 18 栋。

## 哪部分有资料支持

- [华农生物质学院通知](https://cfb.scau.edu.cn/2026/1113/c19631a451303/page.htm)直接使用“泰山区创客空间快递站”。[学校管理文件第二条](https://xngk.scau.edu.cn/_upload/article/files/29/3a/6c0118e1473f874c8d4edcd4c6a5/4c5f3884-a227-43fc-94e9-f123136382c6.pdf#page=2)把教师创客空间列在泰山区 18 栋三楼。文件指的是创客空间，不能据此把快递柜放到三楼。
- 广州市邮政管理局 2025 年[六月附件第 1506 项](https://gd.spb.gov.cn/gdsyzglj/c106014/c106019/202507/520e5a10079841b5bf7ebf8b45ab10e8.shtml)和[九月第 1113 至 1121 项](https://gd.spb.gov.cn/gdsyzglj/c106014/c106019/202510/ad946e4bb0294de091d12a9256b8c51c.shtml)共记录创客空间的 1 至 10 号快件箱。另见[泰山 18 栋相关营业部备案](https://gd.spb.gov.cn/gdsyzglj/c106014/c106019/202402/b8ced1d5fc6d4094aed34ecc1897a2ff.shtml)。[16 栋的丰巢柜](https://gd.spb.gov.cn/gdsyzglj/c106014/c106019/202401/05ab8223b1844ef7a29eb528613fc370.shtml)也有备案。两个点不能相互替代。
- 结合实拍开头的泰山一路路牌、[学校地图](https://www.scau.edu.cn/17991/list.htm)、[创客空间 TS-012](../../src/districts/taishan/maker18/README.md)与[校道表](../progress/districts/roads.csv)的 853584755 段，游戏选取 18 栋北侧面向泰山一路的这一段。公开资料支持楼栋附近的定位。**具体门面、两部分的间距、朝向和各级高度为游戏装配推定，未取得实测坐标。** 后续有校方点位或实测图，以实测为准。原楼栋沿用现有图形和调查映射，快递站独立登记，避免重复占用 TS-012。

## 为什么不直接叠加

独立模型按米制制作。校园道路向西下降，原蓝棚转角是镜头拼接推定。整体平移会把货架压到现存的 18 栋楼梯，抬高整站又会令西端离地。游戏把两翼分置楼梯两侧，保留原阶和扶手。用现坡高程补台阶、无级坡道和背面排水沟。原楼梯只剩竖向碰撞，沿原接触边补回 23 个踏面，保留中间休息平台。入口实体和旅行点在 [campus.tsexpress.json](../../engine/content/packs/campus.tsexpress.json)。

| 区域 | 作者平面坐标 (u, v) 变换为游戏 (x, z) | 游戏完成面高度 |
| --- | --- | --- |
| 主厅 | (1136.20 − u, 643.30 + v) | −2.65 m |
| 蓝棚 | 还原独立工程的临时转角后取 (1091.50 − u, 643.50 + v) | −4.96 m |

保留主场景四组 876,344 个三角面。修正树池一个零向量产生的越界顶点，给布料压边补充 UV。两张贴图、涂层法线和织物光泽随材质保存。按来源和材质合批为 19 次绘制。门面与工程新增衔接件共 223 条反查记录，见 [分区目录](../../engine/content/authoring/districts/index.json)。移栽 7 株原树，保留 ID，两株落在原件预留树穴。场地属于可步行场景。柜机保持投稿的空柜展示状态，不提供取件业务。

从泰山一路到自提长廊的步行线沿入口坡面进入柜区，出站时可沿原路返回。导航数据在 [快递站场景包](../../engine/content/packs/campus.tsexpress.json) 的 `walk.district.tsexpress.aisle`。若移动门面，需要一并核对路缘、坡脚、门槛和柜前的四个支撑点。

## 复核

参考环境为 Blender 5.2.2 LTS 和 STHeiti Medium。先按投稿说明设置 WUSHAN_LABEL_FONT，使用仓库的地形工具依赖，从仓库根目录运行以下命令。字体和 Blender 导出器版本会影响二进制结果。

```sh
set -eu
out=$(mktemp -d)
src=src/districts/taishan/express
blender --factory-startup -b --disable-autoexec --python-exit-code 1 -P "$src/build.py" -- --out "$out" --glb --context
blender --factory-startup -b --disable-autoexec "$out/station.blend" --python-exit-code 1 -P "$src/verify.py"
cd engine
node --import tsx scripts/inspection/tsexpress/survey.ts "$out/front.json"
python3 -B scripts/inspection/tsexpress/install.py "$out/station.glb" "$out/front.json"
node --import tsx --test tests/taishan-express.test.ts tests/roots.test.ts tests/map-district-catalog.test.ts
QA_OUT="$out/routes" npm run test:routes
```

最后的装配脚本默认只比对。仅在确认改动后加 `--install`，再按地图工具流程刷新俯视分区和存档兼容记录。修改地面前，核查原道路签名、草地页、树木 ID、物理支撑与 18 栋楼梯。保留原地形及旧站可用的横向坐标，存档落进新货架时就近移到同一侧的门口。上游建模脚本沿用 GPL-3.0-only。地图数据 © [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)。
