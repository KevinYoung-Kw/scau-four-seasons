---
name: wushan-terrain
description: 在五山校园源工程和已装配引擎间定位、修复地形接缝、路面覆盖、门槛、桥面、岸线、树根和传送落脚异常，按 Blender 更新定位受影响的相邻地块，试烘焙并复查共享构件、装配来源和过期图册。用于查清可见模型、碰撞与导航的版本和空间关系。单体 Blender 取件回装请用 wushan-site-edit。
---

# 五山地形与通行

先确认改的是建模源、装配产物还是共用渲染和碰撞代码。查看本次差异和[分区约定](../../../src/districts/CONTRACT.md)。从可信的仓库根目录运行 `python3 -I tools/ci/review.py --staged` 看暂存区，或传 `--base 基线 --head 目标`。未暂存文件另查。工作流绿灯只说明对应步骤通过。

## 先统一建模高程和道路

拿到旧地形图、多版总图或独立 Blender 时，按[共用地形工作台](../../../tools/terrain_survey/README.md)先查来源、坐标和相邻地块。地图上的工作区沿用十区，路段只有一个主责。用 `impact.py` 同时检查腾出的旧址和新址，用 `job.py` 取附近的地表、道路和宿主。原图、含路径的清单和模型留在授权的本地目录。入库前用 `capacity.py` 计算新增内容量，重用前核对来源和外链。

整栋只做刚性落位，在入口、路肩、转角放锚点。同一平面坐标有多层时明确宿主。用 `site_studio.py check` 查参考面和锚点，用 `section.py` 量高差。重算道路先更新装配来源，运行 `refresh.py`，检查路幅、跨区边界位置和法线，再对照相同机位的贴地画面。历史插值保留为独立图层，缺测处保留原高程。桥和地库开口需分层复查，不可用填土消除报警。

## 换版先看受影响的邻域

在共建仓 `engine/` 中设 `BASE_REV` 为合入前提交，`JOB` 为绝对路径下的新任务目录。对来源不明的补丁，先在隔离副本核实代码和输入。用已安装依赖的可信版本执行。

~~~sh
mkdir -p "$JOB"
node --import tsx scripts/inspection/library/impact.mjs "$JOB/plan" --base="$BASE_REV"
~~~

读 `plan/README.md` 和 `impact.json`。它们列出关联模型、拼接面、邻居、传送分区和需人工确认的路径。核对未跟踪文件。只有源文件改变时先更新模型和装配，记录所用底本与导出器。模型移位或移除时用 `--previous=旧图册目录`，检查新旧位置。收到同一底本的新版本可加 `--reuse=复用目录/reuse.json`。参见[构件与试烘焙](../../../engine/docs/campus-components.md)。

在装配副本运行报告内与改动有关的 `trial.py` 命令。已有旧试烘焙时追加 `--against 旧试烘焙目录`。打开 `index.html` 查看覆盖范围与局部高差，读取 `trial.json` 核对模型、锚点和分区。仅有旧清单时没有旧像素可比较。小区域可以手选，例如华山 19 栋三条支路。

~~~sh
python3 scripts/inspection/sitefit/trial.py "$JOB/grade" --box -1324 -391 -1250 -381 --border 5
~~~

试烘焙不写入正式地图。合入候选再重算受影响的道路、草根范围、接触与航拍，保留可还原的旧版，核查相邻分区、落脚和旧档。避免先统一改高程或凭一张航拍判断地面。

## 先复现一条异常路线

记录版本、起点、方向和问题坐标。游戏米制坐标依次为东、上、南。独立楼体先校准锚点，坐标轴和高程转换见[模型对照](../../../engine/docs/map-models.md)。拿到运行版世界坐标后不再做一次转换。

安装过依赖后在 `engine/` 调用只读查询。下例分别查看华山路口的垂直剖面、西园落点、单个树干接触记录和启林南 37 栋的美术依赖。

~~~sh
printf '%s\n' '{"schema":1,"xz":[-1012,-404]}' | node --import tsx scripts/agent.ts campus geometry
printf '%s\n' '{"schema":1,"kind":"ground","around":{"center":"campus.xy.terrace","radius":8}}' | node --import tsx scripts/agent.ts campus ground
printf '%s\n' '{"schema":1,"id":"surface.trunk.-17.3","point":[-522.35,-0.3832,96.95]}' | node --import tsx scripts/agent.ts campus ground
printf '%s\n' '{"schema":1,"asset":"qilin37","audit":true}' | node --import tsx scripts/agent.ts campus art
~~~

- 保留 `atlas.source`、几何和接触版本、分区、原始面号或实体 ID。用 [geometry](../../../engine/docs/map-geometry.md) 查 WSP 和被替换的面，GLB 另查 `parts`、`models` 及 `content/authoring/` 中的来源。用 [ground](../../../engine/docs/map-ground.md) 区分可站立面、原始地表、桥、树和水。一个 XZ 上可能有屋顶、楼层和下穿路，沿接近方向跟踪同一层。
- 上游道路见 [terrain74](../../../src/campus/terrain74/README.md)。单栋精修用[局部建模流程](../wushan-site-edit/SKILL.md)。新模型与旧模型相压时，确定要退役的是哪组可见面和对应接触，保留相邻铺地和入口。按宿主刚性落位，在场地、坡道和踏步消化高差。
- 接缝处对照左右边线、中心和标线，在转折和分区边界两侧加密。沿同一断面比较可见面、脚下支撑和导航，查明是否存在缺口、悬空、重复面、错误碰撞或道路穿过楼体。修生成器或带来源的装配数据，记录变换和未改对象。保留旧档锚点，复验邻接区冷加载。
- 在游戏里步行并按路线双向试骑，比较同机位和贴地斜视画面。保留失败的坐标与所属面。预检盒碰到树或地面要再看角色能否落稳并正常离开。游戏内传送到达不能代替从路上连续通过。

## 复用与清理

先在[校园美术库](../../../engine/docs/campus-art.md)按宿主、文件或来源查询。核对 `data.version`、`data.audited` 和 `data.issues`，再用 `node scripts/art/inventory.mjs --with-sources` 对照文件 ID。共建仓从 `engine/` 按图册文档加 `--districts=..` 生成工程索引。`sha256` 代表该份来源指纹吻合，`site` 只证明站点相同，`revision` 需核对重导。相同字节可以用于多个地点。调查页、未装配模型和原始 Blender 保留来源。清理旧预览前先查存档和已有的链接，只归档能确认归属且可恢复的副本。

涉及多个地块时按[装配次序](../../../engine/docs/map-assembly.md)区分采样底图、宿主、候选和传送分区。叠加后的路面不能反过来当原始调查。复查原路和新路、楼梯下方、连廊上下两层的交界。

## 按改动验证

从仓库根目录运行适用的命令。`inputs` 只读地形输入并测锚点工具。`world` 使用已装配版本，跑接缝、路面、建筑切口等测试，核对传送、离开路线、过桥、坡岸回放和双向驾驶。首次运行后者前用 `npm --prefix engine ci --ignore-scripts` 安装锁定依赖。

~~~sh
python3 -I tools/ci/terrain.py inputs
python3 -I tools/ci/terrain.py world
~~~

只做局部诊断可在 `engine/` 运行 `node --import tsx --test tests/site-fit.test.ts tests/map-huashan.test.ts`，并按实际地点补一条能复现原问题的断言。检查网页要从源码构建，见[维护手册](../../../docs/MAINTAINERS.md)。交接注明源文件、装配到游戏的版本、路线、最大偏差与未测项。若只改了源模型，写明还差哪一步导出和回装。
