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

## 在游戏和 Agent 里查同一棵树

从已经装配的地图导出，选一个新文件名。

```sh
node --import tsx scripts/inspection/library/tree-roots.ts local/tree-roots.json
```

`rows` 中每个 `id` 都可以原样交给 `map.ground`。移栽树保留已经发布的编号。场地改造的主编号指向现址，沿街移栽的主编号指向原址。`alias` 是另一地址。二次移栽还可能有 `earlier`，表示首次改造前的地址。三者均可直接查询同一株树。用 `addresses.before` 和 `addresses.current` 区分两者，两者相同的树省略 `alias`。显示坐标 `p` 已取整，在分米边界附近重新取整可能相差一格。直接使用导出的地址。`contact` 标出树干碰撞所在的页或宿主。`row` 只用于这个版本的森林表，不能跨版本作为实体编号。`crowns` 单列已保留原树干的树冠，不会重复统计成整树。

`p` 是实际实例的根点，`residual` 是它和最近通行面的有符号高差。先核对 `basis`。普通坡地用 `forest`，场馆树木用 `box` 的底面，独立树池用 `site` 的原作高度。`boundary` 表示恰好落在半开地形网格的末边。教三树池比走道高，不能根据走道高度把树埋进花池。判断悬空还要对照实际可见三角面和近、中、远三档树干的最下圈。

## 离线查树

从仓库根执行。安装引擎锁定依赖后，这个生成器只需要系统 Python 3.10+ 与 Node 环境。已更新的场地、碰撞清单与航拍必须来自同一装配。树木索引依据当前游戏生成，旧版报告不能套用。

```sh
python3 -I -B tools/terrain_survey/tree_map.py engine/local/trees/index.html
```

用树号、现址、历史地址、地名或 `X, Z` 搜索。华山湖岸的 #15976 可以用 `ground.tree.-11033.-3850`、`ground.tree.-11033.-3800` 和 `ground.tree.-11021.-3812` 检索，同一株只记一次。可把 `#tree/ground.tree.11246.6435` 加在文件名后打开泰山快递站附近的移栽树。点「记录 JSON」导出一株的归属、位置和接触面。把文件里的 `query` 对象直接传给 `map.ground`，跨版本引用用 `id`。旧的显示坐标不作为驾驶、传送或种植的目标。

- 默认单个 HTML 嵌入整校航拍。加 `--detail` 直接抽取现有分区的 WebP 颜色层，近看才读取。多个版本放在同一个导出目录可共用 `tree-map-pages`，本地文件按原色图内容命名。分发高清版时带上该子目录，缺少分区时仍能看整校图。没有真实材质和图层签名的输入会被拒绝。
- 加 `--game` 可指定同目录的离线游戏 HTML。生成时会核对游戏内嵌的校园版本，工具不复制游戏。导出时用游戏的物理世界查落脚点，按游戏链接的分米精度取整后再测脚下、四周高差、干地和树干视线。能直接看到树时显示「去树旁」。树木在可用边界外或临近陡坡时显示「去附近」，注明附近干地或场地入口和水平距离。两种入口都不会挪动树、删除碰撞或改变玩家的行走规则。
- 同时安装地形工具后可读入试烘焙结果，步骤见 `tools/terrain_survey/RELIEF.md` 的「留样复核」。`--contacts` 为 `root-contacts.json`，`--context` 为 `root_neighborhood.py` 的输出，`--walk` 可重复传入 `reliefWalk.ts` 的轨迹。只有提供树根证据后才展示可见面高差。两个方向分别保留，未通过的轨迹不进入地图。
- 给其他作者交付时，可在 `--game` 之后加 `--verify-arrivals` 逐条用游戏入口回放，核对 18 帧后的落地、涉水与坐标。生成的单树 JSON 里，`approach.location` 为游戏用的坐标链接，`approach.anchor` 为就近的命名地点，`distance` 以米计。`prior` 说明原方向不适合落脚的原因。导出不用游戏链接的轻量图册时不创建物理世界。
- 索引只读。编辑仍走对应 Blender、场地或沿街清单，先试装再更新游戏资源。输出目录留在本机，不提交生成的 HTML 和高清分区副本。
