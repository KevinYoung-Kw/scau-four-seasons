# 游历五山资产索引

按上游 [KevinYoung-Kw/scau-wushan 的固定版本](https://github.com/KevinYoung-Kw/scau-wushan/tree/d6991615be2ba2b407329827e34f15ae2f6de513) 保存 [楼栋清单](https://github.com/KevinYoung-Kw/scau-wushan/blob/d6991615be2ba2b407329827e34f15ae2f6de513/docs/progress/districts/buildings.csv) 与 [分区约定](https://github.com/KevinYoung-Kw/scau-wushan/blob/d6991615be2ba2b407329827e34f15ae2f6de513/src/districts/CONTRACT.md) 原文，遵循源仓署名及许可。UPSTREAM-CONTRACT.md 中的相对链接在源仓打开。楼栋名、编号、分组和调查状态以清单为准。清单是特定时期的调查记录，后续提交中的新模型需另核。地图数据归 OpenStreetMap 贡献者，见 https://www.openstreetmap.org/copyright 。

在 links.json 追加现有编号到引擎对象的映射。显式记录场景、入口、验证范围和证据。执行 python3 scripts/campus_index.py 生成 index.json，使用 --check 检查是否同步，--query NQ-017、--query 华山 或 --query 体育馆 查阅记录。新片区改造时按最新来源更新 ref 并核对增删、重复实体和来源，保留历史键。不得把规划中的玩法写成已验收。

引擎启动不下载这个清单。此处的 index.json 服务于创作和核对，编译后真正加载哪些实体请查世界定义。上游街区坐标为东、北、上，引擎为东、上、南。站点基面高度与原点偏移须以来源控制点校准。

[按片区核对报告](../../docs/places.md) 区分完整调查记录、受限绑定、共用轮廓和底图标注。生成索引时还会写入 places.json。这里记录可检索别名与证据来源，供编译阶段读取。原调查中的 372 条记录有 225 条已绑定，其中 2 条仅对应模型具名走廊。另有 147 条未定，逐条原因见 index.json 的 pending 字段。
