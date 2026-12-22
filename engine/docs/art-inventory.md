<!-- SPDX-License-Identifier: MIT -->
# 美术与声音资源盘点

在 `engine/` 目录运行，结果以 JSON 写到标准输出。只读盘点无需构建或联网。

~~~sh
node scripts/art/inventory.mjs
node scripts/art/inventory.mjs --kind vehicle --query so7
node scripts/art/inventory.mjs --query campus.world
node scripts/art/inventory.mjs --query campus.carry
node scripts/art/inventory.mjs --query optional.breakout
node scripts/art/inventory.mjs --with-sources --kind source
node --import tsx --test tests/art-inventory.test.ts
~~~

校园资源按地点、宿主、材质或接触面查找，见[校园美术库](campus-art.md)。默认清点运行文件。`--with-sources` 会另收录装配清单中的调查和制作来源，类型为 `source`。遇到同指纹的条目先核实使用方、许可和版本，重复项不能直接作为删除依据。

脚本导出异步函数 `inventory(root, {withSources: true})`（第二个参数可省略），传入引擎根目录绝对路径。返回 schema 1，包含按仓库相对路径排序的 assets、相同字节的 duplicates、按类型统计的 totals 和来源文件列表 notices。--kind 精确匹配类型，--query 无视大小写检索路径、ID、SHA-256 和引用字段。统计与重复项仅计算命中的文件。

- id 取路径 SHA-256 的前 24 位十六进制字符，加 art. 前缀。同路径替换文件保留 ID，重命名产生新 ID。
- bytes 和 sha256 针对磁盘原始字节，压缩文件不解包。地图分卷分别计量。refs 中的 source 指向使用它的清单或脚本，已知时附带包名、键、JSON 指针或分卷编号。
- 覆盖 public 的正式地图、材质图、场景、载具及角色，另含 content/audio 的音频、src/app/arrival 的加载图。类型为 map、texture、model、vehicle、character、audio、arrival。
- 背包和飞机共用 [构建清单](../scripts/art/gear.mjs)。`campus.carry` 对应主包的 [随身物品](../art/carry/NOTICE.md)，`optional.breakout` 对应独立选装包的 [飞机与金属材质](../optional/art/NOTICE.md)。两者出现在图册的全项目文件表中，运行时分别装载。
- 只读取明确的目录和清单。不跟随符号链接，跳过隐藏、私有、凭据及待审目录。模型和二进制数据须已有正式引用。新增格式或来源应同时补充登记规则和测试。

署名沿用 [项目来源与署名](../content/campus/CREDITS.md) 和 [上游记录](../content/campus/upstream.json)。工具代码采用 MIT。每项素材仍遵循各自原始条款，索引不推断许可。
