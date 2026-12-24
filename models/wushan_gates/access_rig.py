# SPDX-License-Identifier: GPL-3.0-only
"""One physical origin per rigid part. Controls on East-Gate.01, glTF extras in metres and degrees."""

from math import acos, radians, isclose
import bpy
from access_drive import P0, P1, L, scissor_fraction

LABELS = {
    "walk1": "人行一 · 出口玻璃摆翼",
    "walk2": "人行二 · 入口玻璃摆翼",
    "cycle1": "非机动车一 · 靠门房抬杆",
    "cycle2": "非机动车二 · 靠减速带抬杆",
    "driveL": "机动车 · 西侧抬杆",
    "driveR": "机动车 · 东侧抬杆",
    "fold": "伸缩门 · 1 为收起",
    "boothW": "值班室 · 西门",
    "boothE": "值班室 · 东门",
}


ROTATION_INDEX = {"X": 0, "Y": 1, "Z": 2, "Scissor": 1, "Wheel": 1}


def drive(obj, field, index, root, key, expression):
    f = obj.driver_add(field, index)
    d = f.driver
    d.type = "SCRIPTED"
    var = d.variables.new()
    var.type = "SINGLE_PROP"
    var.name = "t"
    var.targets[0].id = root
    var.targets[0].data_path = '["' + key + '"]'
    d.expression = expression


def bind(g, root, group, stats):
    nodes = {}
    for part, spec in g.joints.items():
        pivot, axis, travel, channel, home = spec[:5]
        control = channel
        if channel == "booth":
            control = "booth" + part[4]
        slide = spec[5] if len(spec) == 6 else travel if axis == "Xslide" else 0.0
        if control not in root:
            root[control] = float(home)
            root.id_properties_ui(control).update(
                min=0.0,
                max=1.0,
                precision=3,
                default=float(home),
                description=LABELS[control] + " · 0 关闭 / 1 打开",
            )
        obj = bpy.data.objects.new("J_" + part, None)
        obj.empty_display_type = "PLAIN_AXES"
        obj.empty_display_size = 0.067
        obj.parent = root
        obj.location = pivot
        group.objects.link(obj)
        nodes[part] = obj
        obj["axis"] = axis
        obj["control"] = control
        obj["channel"] = channel
        obj["home"] = float(home)
        obj["travel"] = float(travel)
        obj["slide"] = float(slide)
        obj["pivot_x"] = float(pivot[0])
        prog = "t"
        if slide:
            drive(obj, "location", 0, root, control, f"{pivot[0]}+({slide})*t")
        if axis == "Scissor":
            obj["pitch0"] = P0
            obj["pitch1"] = P1
            obj["bar"] = L
            lo = acos(P0 / L)
            prog = f"((acos(({P0}+({P1 - P0})*t)/{L})-{lo})/{acos(P1 / L) - lo})"
        if axis != "Xslide":
            drive(
                obj,
                "rotation_euler",
                ROTATION_INDEX[axis],
                root,
                control,
                f"{radians(travel)}*{prog}",
            )
    stats["joints"] = len(nodes)
    stats["control_defaults"] = {k: root[k] for k in LABELS}
    return nodes


def check(scene, stats):
    root = scene.objects["East-Gate.01"]
    pivots = [o for o in root.children if o.name.startswith("J_")]
    assert len(pivots) == stats["joints"] and all(p.children for p in pivots)
    for phase in [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1, None]:
        for key in LABELS:
            root[key] = float(phase) if phase is not None else float(stats["control_defaults"][key])
        root.update_tag()
        bpy.context.view_layer.update()
        for p in pivots:
            t = root[p["control"]]
            assert all(
                d.driver.is_valid and d.driver.is_simple_expression for d in p.animation_data.drivers
            )
            assert isclose(p.location.x, p["pivot_x"] + p["slide"] * t, abs_tol=0.000005), p.name
            axis = p["axis"]
            if axis != "Xslide":
                rot = radians(p["travel"]) * (scissor_fraction(t) if axis == "Scissor" else t)
                assert isclose(p.rotation_euler[ROTATION_INDEX[axis]], rot, abs_tol=0.00002), p.name
    print("RIG OK", len(pivots), "pivots", len(LABELS), "channels", flush=True)
