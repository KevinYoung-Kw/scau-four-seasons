<!-- SPDX-License-Identifier: MIT -->
# 校园树木怎么复用

从 [校园美术库](campus-art.md) 查建筑来源，再选 [五类校园树](../src/content/landscape-kit.json)。树种和形态可以不同，风、四季、雨后颜色和光照共用校园参数。树干刷白单独按当地做法保留。所有命令在 `engine` 目录运行，使用项目锁定的依赖。

## 一次换版

```sh
mkdir -p local
node --import tsx scripts/inspection/library/tree-check.ts public/models/hsparcel.glb.gz local/parcel-trees.json
node --import tsx scripts/inspection/library/tree-check.ts public/models local/all-trees.json
node --import tsx scripts/inspection/library/tree-profile.ts --check
node --import tsx --test tests/tree-finishes.test.ts
```

可把第一项换成自己的静态 GLB 或 GLB.GZ。报告按新文件名保存。同一目录只读一层文件。先看 `review` 的树干截面和周围立体叶团，再核对 `identified` 的来源、对象和面号。坐标是该 GLB 场景中的米制坐标，回到校园还要乘建筑的放置矩阵。`skipped` 标出动画或骨骼模型，`textured` 记录未参加颜色判别的底色贴图面。树干、叶片形态或材质不在识别范围的模型仍需看图。不得按绿色、名字或报告分数批量删除。屋脊、廊柱、雨棚和宣传牌都能符合部分条件。

## 普通行道树

按树冠选择阔叶、展冠榕、花树、窄冠常绿或羽叶棕榈，优先复用原有树木实例，保留该索引的阴影、拾取和树干碰撞。取树根世界坐标、胸径、树高、冠幅和刷白上缘，附上站点、构件、源文件摘要及坐标轴。核实这一层是地面、平台还是花池。场地更换后用新支撑高程，别拿园林坐标直接覆盖游戏 Y。带底座的人工花池仍跟宿主移动。

华山 9 栋的例子见 [原场地装配](../scripts/inspection/hs48/ground.py) 和 [树木绑定](../src/view/botany/treeProfiles.json)。原稿两株树分别复用 542、604，原来遮蔽在地下的实例移到树根。两株刷白高 1.337 米。只有站点摘要、实例、位置和尺寸都相符时才着色。原始 GLB 和接触面同时去掉这两株占位树，保留坡上的灌木与草坪。下一个场地必须重新测量，不能照搬这两个 ID。

## 手工庭树与建筑合批时

竹园的庭棕按原作保留树干、叶痕、叶轴和复叶。把树干和叶片作为可追溯的独立对象导出，与墙体分离顶点。`treeProfiles.json` 中的 `page` 是创作页，`node` 是合批节点，`stem`、`frond` 是各自的完整对象名列表。先换版创作页及 GLB，再从源面号重算。

```sh
node --import tsx scripts/inspection/library/tree-profile.ts zhuyuan local/palm-next.json
```

检查候选对象、合并面段和 GLB 摘要后，再替换 `authored` 中对应记录。换过对象名要先核对母版。页面和 GLB 版本不一致、对象漏失、面段重叠都会报错。运行时摘要不符或共享了墙体顶点时保留原材质。每个受影响的混合网格只加一个按顶点计的字节通道，随分区加载。复用现有底噪纹理，保持原有三角形编号，树干不随叶片弯曲。

## 交图

站在树下、退到对街、在分区边界往返。对照同机位晴天、雨天、逆光和远景，检查树根、树影、树种轮廓、刷白、冠幅，确认外墙和牌匾静止。树侧走过一次，确认只有一套碰撞。将前后图、模型摘要、候选报告与实际验证的机型放在交接目录，原始 Blender 和临时烘焙放在本地。只交可重复的制作步骤、小型绑定和更新后的正式资源。
