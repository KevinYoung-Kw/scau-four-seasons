# SPDX-License-Identifier: GPL-3.0-only
"""启林 37 编辑版。按实物收集几何，组装跨批次的零件，保持原场景坐标。"""

import bpy
from mathutils import Matrix, Vector
from kit import forms as f

ENABLED = False
PATH = "部件路径"

GUIDE = """启林 37 · R3.5 编辑版

打开时位于第 2 帧，可自由旋转查看室内。切到第 1 帧恢复顶棚，数字键盘 0 切换相机。
第 2、20 帧自动隐藏顶棚。若要修改顶棚，先切到其他帧。
第 1–26 帧的标记绑定走查相机，切帧或渲染可能切回原机位，第 0 帧也不例外。
第 22–26 帧依次检查工作室隔墙、双柱、门头、挂钟和展柱灯箱。
自建相机渲染时请先另存副本，在时间线中选中目标帧的标记，选中自建相机，
鼠标移回时间线，使用“标记 → 绑定相机到标记”(Ctrl+B)，再按 F12。

在大纲视图搜索名称，例如“西排弓形椅 01”“笔记本电脑 01”“奖杯 04”。
选主体按 G 或 R，所附零件和图面随动。展开主体，点具体零件，按 Tab 编辑网格。
要单独查看整件，右击主体，选 Select Hierarchy，再将鼠标移到 3D 视图按数字键盘 /。
再次按 / 返回全景。没有小键盘时，可用 F3 搜索 Local View 或“局部视图”。

桌面物品、独立线缆和灯光单独放置。移动整组时请在大纲视图中一起选中所需物件。
移除父级并保持原位，可选中子件，按 Alt+P 并选择保持变换的选项。
网格和材质独立。印刷图面使用同一张打包图集，换图时只替换当前材质中的图像节点。
手动修改请另存工作副本。脚本只重新生成初始模型，不会读回手动编辑。
"""


class Batch:
    """紧凑版仍用一个 G。编辑版用 区域/主体[/零件] 路径划分独立网格。"""

    def __init__(self, col, tag, transform=None):
        self.col, self.tag, self.transform = col, tag, transform
        self.part_path = ""
        self.groups = {}
        self.origins = {}
        self.active = f.G(col, tag, transform)

    def part(self, path, origin=None, yaw=0):
        if not ENABLED:
            return
        self.part_path = path
        if path not in self.groups:
            self.groups[path] = f.G(self.col, path.split("/")[-1], self.transform)
        self.active = self.groups[path]
        if origin is not None:
            self.origins[path] = (origin, yaw)

    def __getattr__(self, name):
        if ENABLED and not self.part_path:
            raise ValueError(f"几何未分组: {self.tag} / {name}")
        return getattr(self.active, name)

    def commit(self, *args, **kwargs):
        if not ENABLED:
            return self.active.commit(*args, **kwargs)
        first = None
        for path, group in self.groups.items():
            obj = group.commit(*args, **kwargs)
            if obj is None:  # 仅为印刷面指定父级，实体可能来自别的批次
                continue
            obj[PATH] = path
            if path in self.origins:
                origin, yaw = self.origins[path]
                obj["pivot"] = list(origin)
                obj["yaw"] = yaw
            if first is None:
                first = obj
        return first


def _material(source, obj, local):
    """各零件材质单用户。将新局部坐标映射回原建模坐标，保留木纹、网布等相位。"""
    mat = source.copy()
    mat.name = source.name.removeprefix("R60 / ") + " · " + obj.name
    tree = mat.node_tree
    if tree and not local.is_identity:
        for node in list(tree.nodes):
            if node.type != "TEX_COORD" or node.object:
                continue
            socket = node.outputs["Object"]
            destinations = [link.to_socket for link in socket.links]
            if destinations:
                remap = tree.nodes.new("ShaderNodeMapping")
                remap.label = "原建模坐标"
                remap.location = node.location.copy()
                node.location.x -= 230
                remap.inputs["Location"].default_value = local.translation
                remap.inputs["Rotation"].default_value = local.to_euler()
                tree.links.new(socket, remap.inputs[0])
                for dest in destinations:
                    tree.links.new(remap.outputs[0], dest)
    return mat


def organize(scene):
    """按路径深度建立父级，保留世界坐标，缩放为 1。"""
    bpy.context.view_layer.update()
    meshes = [o for o in scene.objects if o.type == "MESH"]
    by_path = {}
    for obj in meshes:
        path = obj[PATH]
        if path in by_path:
            raise ValueError(f"部件重复: {path}")
        by_path[path] = obj
    zones = {}
    world = {o: o.matrix_world.copy() for o in scene.objects if o.type == "EMPTY"}
    for path in sorted(by_path, key=lambda p: (p.count("/"), p)):
        obj = by_path[path]
        zone, name = path.split("/", 1)
        parent = by_path[path.rsplit("/", 1)[0]] if "/" in name else obj.parent
        source = obj.users_collection[0]
        if zone not in zones:
            zones[zone] = f.group(source, zone)
            zones[zone].color_tag = source.color_tag
        group = zones[zone]
        group.objects.link(obj)
        source.objects.unlink(obj)
        if parent and parent.type == "EMPTY":
            group.objects.link(parent)
            source.objects.unlink(parent)
        obj.name = name.replace("/", " · ")
        obj.data.name = obj.name

        old = obj.matrix_world.copy()
        corners = [Vector(p) for p in obj.bound_box]
        center = sum(corners, Vector()) / 8
        if "pivot" in obj:
            center = Vector(obj.pop("pivot"))
            local = f.matrix(center, obj.pop("yaw"))
        else:
            if not parent:
                center.z = min(p.z for p in corners)
            local = Matrix.Translation(center)
            if parent:
                # 子件默认沿用主体的局部轴，便于沿桌边、椅背等移动。
                local = local @ (old.inverted() @ world[parent]).to_3x3().to_4x4()
        obj.data.transform(local.inverted())
        world[obj] = old @ local
        obj.parent = parent
        obj.matrix_parent_inverse.identity()
        if parent:
            obj.matrix_basis = world[parent].inverted() @ world[obj]
        else:
            obj.matrix_basis = world[obj]
        for i, mat in enumerate(obj.data.materials):
            obj.data.materials[i] = _material(mat, obj, local)
        assert obj.data.users == 1 and all(m.users == 1 for m in obj.data.materials)

    studio = next(c for c in scene.collection.children if c.name.startswith("08"))
    for kind, title in [("CAMERA", "走查相机"), ("LIGHT", "场景光源")]:
        group = f.group(studio, title)
        group.color_tag = studio.color_tag
        for obj in list(studio.objects):
            if obj.type == kind:
                group.objects.link(obj)
                studio.objects.unlink(obj)
    note = bpy.data.texts.new("启林37 · 编辑说明.txt")
    note.write(GUIDE)
    note.cursor_set(0)
    bpy.context.view_layer.update()
    for path, obj in by_path.items():
        assert (obj.matrix_world.translation - world[obj].translation).length < 1e-5, path
        assert all(abs(axis - 1) < 1e-5 for axis in obj.scale), path
        assert obj.users_collection[0] == zones[path.split("/")[0]]
    return {
        "zones": len(zones),
        "assets": sum(p.count("/") == 1 for p in by_path),
        "parts": {p: obj.name for p, obj in sorted(by_path.items())},
    }
