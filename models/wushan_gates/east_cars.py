# SPDX-License-Identifier: GPL-3.0-only
"""Static parking display from the engine's original passenger car meshes.

The six local GLBs store paint, trim and tyre finish in COLOR_0 + _WS_PBR.
Blender's generic importer drops the latter. Expand their constant-per-face
values into native, editable PBR slots once per model, retaining split normals.
"""

import gzip
import json
import struct
from math import cos, sin
from pathlib import Path

import bpy
import numpy as np

from materials import color as linear_color

LIBRARY = Path(__file__).resolve().parents[2] / "engine/public/models"
MODELS = ("hatch", "sedan", "wagon", "fastback", "so7", "cove")
GROUND = 0.005


def _parts(kind):
    """Read only the fleet's flat translation-only GLBs (no external files)."""
    if kind not in MODELS:
        raise ValueError(kind)
    blob = gzip.decompress((LIBRARY / (kind + ".glb.gz")).read_bytes())
    magic, version, size, length, chunk = struct.unpack_from("<4sIII4s", blob)
    if (magic, version, size, chunk) != (b"glTF", 2, len(blob), b"JSON"):
        raise ValueError("Unexpected GLB format for " + kind)
    doc = json.loads(blob[20 : 20 + length])

    def read(index, width, component=5123):
        a = doc["accessors"][index]
        view = doc["bufferViews"][a["bufferView"]]
        if a["componentType"] != component or "byteStride" in view or "sparse" in a:
            raise ValueError((kind, index, "Review changed vehicle attribute layout"))
        offset = length + 28 + view.get("byteOffset", 0) + a.get("byteOffset", 0)
        dtype = "<u2" if component == 5123 else "<f4"
        return np.frombuffer(blob, dtype, width * a["count"], offset).reshape(-1, width)

    for node in doc["nodes"]:
        if {"matrix", "scale", "rotation", "children"}.intersection(node):
            raise ValueError((kind, node["name"], "Expected a parked mesh in rest pose"))
        (part,) = doc["meshes"][node["mesh"]]["primitives"]
        attrs = part["attributes"]
        xyz = read(attrs["POSITION"], 3, 5126) + node["translation"]
        normals = read(attrs["NORMAL"], 3, 5126)
        faces = read(part["indices"], 1).reshape(-1, 3).astype(np.int32)
        # Quantised door/body seams in the upstream library include a few
        # collapsed or duplicate faces. Filter before assigning material slots.
        a, b, c = xyz[faces].transpose(1, 0, 2)
        faces = faces[np.any(np.cross(b - a, c - a) != 0, axis=1)]
        _, unique = np.unique(np.sort(faces, axis=1), axis=0, return_index=True)
        faces = faces[np.sort(unique)]
        rgba = read(attrs["COLOR_0"], 4).copy()
        pbr = doc["materials"][part["material"]]["pbrMetallicRoughness"]
        rgba[:, 3] = np.rint(rgba[:, 3] * pbr.get("baseColorFactor", [1] * 4)[3])
        finish = np.column_stack((rgba, read(attrs["_WS_PBR"], 2)))
        if not np.all(finish[faces] == finish[faces[:, :1]]):
            raise ValueError((kind, node["name"], "Per-corner paint needs a vertex layer"))
        yield node["name"], xyz, normals, faces, finish[faces[:, 0]]


def _material(palette, key):
    if key not in palette:
        r, g, b, alpha, roughness, metallic = np.asarray(key) / 65535
        mat = bpy.data.materials.new("Park.Finish.%02d" % len(palette))
        mat.use_nodes = True
        mat.diffuse_color = (r, g, b, alpha)
        inputs = mat.node_tree.nodes["Principled BSDF"].inputs
        inputs["Base Color"].default_value = (r, g, b, 1)
        inputs["Alpha"].default_value = alpha
        inputs["Roughness"].default_value = roughness
        inputs["Metallic"].default_value = metallic
        palette[key] = mat
    return palette[key]


def _template(kind, palette):
    points, normals, triangles, keys = [], [], [], []
    ranges, tyres = {}, []
    offset = 0
    for name, xyz, normal, faces, finish in _parts(kind):
        if name == "body":
            # The dominant exterior finish also appears on both doors.
            paints, counts = np.unique(finish, axis=0, return_counts=True)
            paint = paints[counts.argmax()]
        if name.startswith("wheel"):
            tyres.append(xyz[:, 1].min())
        points.append(xyz)
        normals.append(normal)
        triangles.append(faces + offset)
        keys.append(finish)
        ranges[name] = range(offset, offset + len(xyz))
        offset += len(xyz)
    # glTF forward −Z, right +X, up +Y -> local forward +X, left +Y, up +Z.
    xyz = np.vstack(points)[:, [2, 0, 1]] * [-1, -1, 1]
    if len(tyres) != 4 or np.max(np.abs(tyres - xyz[:, 2].min())) > 0.0001:
        raise ValueError((kind, "Check wheel contact", tyres))
    xyz[:, :2] -= (xyz[:, :2].min(axis=0) + xyz[:, :2].max(axis=0)) * 0.5
    xyz[:, 2] -= xyz[:, 2].min()
    mesh = bpy.data.meshes.new("Park." + kind)
    mesh.from_pydata(xyz.tolist(), [], np.vstack(triangles).tolist(), shade_flat=False)
    mesh.update()
    if mesh.validate():
        raise ValueError((kind, "Invalid source mesh"))
    mesh.normals_split_custom_set_from_vertices(
        (np.vstack(normals)[:, [2, 0, 1]] * [-1, -1, 1]).tolist()
    )
    values, inverse = np.unique(np.vstack(keys), axis=0, return_inverse=True)
    for key in values:
        mesh.materials.append(_material(palette, tuple(key)))
    mesh.polygons.foreach_set("material_index", inverse.astype(np.int32).ravel())
    paint_index = np.flatnonzero((values == paint).all(axis=1)).item()
    return mesh, xyz, ranges, paint_index


def place(group, root, parking):
    """(x, y, heading in radians, model, optional #RRGGBB), all lengths in metres."""
    templates, palette, paints = {}, {}, {}
    records, outlines = [], []
    for slot, (x, y, heading, kind, tint) in enumerate(parking):
        first = kind not in templates
        if first:
            templates[kind] = _template(kind, palette)
        mesh, xyz, ranges, paint_index = templates[kind]
        c, s = cos(heading), sin(heading)
        axes = np.array([[c, s], [-s, c]])
        xy = xyz[:, :2] @ axes + [x, y]
        size = np.ptp(xyz, axis=0)
        corners = np.array([[-1, -1], [-1, 1], [1, 1], [1, -1]]) * size[:2] / 2 @ axes + [x, y]
        for other, (box, basis) in enumerate(outlines):
            # Separating axes use full widths including mirrors even on angled stalls.
            projected = np.vstack((axes, basis)).T
            a, b = corners @ projected, box @ projected
            if not np.any((a.min(0) > b.max(0)) | (b.min(0) > a.max(0))):
                raise ValueError(("Overlapping parking spaces", other, slot))
        outlines.append((corners, axes))
        mount = bpy.data.objects.new("Parked.%02d" % (slot + 1), None)
        group.objects.link(mount)
        mount.parent = root
        mount.location = (x, y, GROUND)
        mount.rotation_euler.z = heading
        mount["slot"] = slot
        mount["model"] = kind
        car = bpy.data.objects.new(mount.name + "." + kind, mesh)
        group.objects.link(car)
        car.parent = mount
        if first:
            for name, indices in ranges.items():
                car.vertex_groups.new(name=name).add(list(indices), 1.0, "REPLACE")
        if tint:
            # Object overrides leave the shared mesh and all other cars unchanged.
            source = mesh.materials[paint_index]
            if (source, tint) not in paints:
                mat = source.copy()
                mat.name = "Park.Paint." + tint
                mat.diffuse_color = linear_color(tint)
                inputs = mat.node_tree.nodes["Principled BSDF"].inputs
                inputs["Base Color"].default_value = mat.diffuse_color
                paints[source, tint] = mat
            car.material_slots[paint_index].link = "OBJECT"
            car.material_slots[paint_index].material = paints[source, tint]
        records.append({
            "slot": slot, "kind": kind, "color": tint, "size_m": size.tolist(),
            "bounds_m": [[*xy.min(0), GROUND], [*xy.max(0), GROUND + size[2]]],
            "triangles": len(mesh.polygons),
        })
    return records
