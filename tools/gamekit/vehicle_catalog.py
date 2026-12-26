# SPDX-License-Identifier: MIT
"""Extract the track's collision profiles from the installed campus, in metres.

The runtime receives a compact description, not a dependency on the campus scene
or Blender. Rides sharing one asset use the same model and mechanical profile.
"""
from __future__ import annotations

import gzip
import json
import re
import struct
from math import ceil, floor, hypot

from runtime import regular

# Approximate unladen masses for native assets without body.mass. The two
# demonstration vehicles keep their independently tuned track profiles.
MASS_KG = {
    "cycle": 18, "blue": 72, "yellow": 63, "moped": 48, "coach": 7200,
    "wagon": 1770, "sedan": 1610, "hatch": 1420, "fastback": 1550,
    "cove": 2350, "so7": 2020,
}
WHEEL_GROUPS = (("FrontWheel", "RearWheel"), ("front", "wheelRL", "wheelRR"),
                ("FrontWheel", "wheelRL", "wheelRR"),
                ("wheelFL", "wheelFR", "wheelRL", "wheelRR"))


def glb(raw):
    if raw[:8] != b"glTF\x02\0\0\0":
        raise ValueError("需要自包含的 glTF 2.0 二进制载具")
    offset = 20 + struct.unpack_from("<I", raw, 12)[0]
    doc = json.loads(raw[20:offset])
    if any("uri" in part for k in ("images", "buffers") for part in doc.get(k, [])):
        raise ValueError("试车场模型不可使用外部资源")
    return doc, memoryview(raw)[offset + 8:]


def primitives(doc, binary):
    """Yield group, world origin and vertex positions in the parked rig."""
    def visit(index, parent):
        node = doc["nodes"][index]
        name = node.get("name", "")
        if name == "SideStand" or name.endswith("Open"):
            return
        origin = tuple(a+b for a, b in zip(node.get("translation", (0, 0, 0)), parent))
        if "mesh" in node:
            for part in doc["meshes"][node["mesh"]]["primitives"]:
                attr = doc["accessors"][part["attributes"]["POSITION"]]
                view = doc["bufferViews"][attr["bufferView"]]
                if attr["type"] != "VEC3" or attr["componentType"] != 5126:
                    raise ValueError(f"不支持的位置数据 {name}")
                start = view.get("byteOffset", 0) + attr.get("byteOffset", 0)
                stride = view.get("byteStride", 12)
                end = start + attr["count"] * stride
                # Belt/door submeshes may have a quaternion. Use the same
                # scale-rotate-translate order as THREE.Object3D.
                x, y, z = origin
                q = node.get("rotation")
                scale = node.get("scale")
                def points():
                    for j in range(start, end, stride):
                        a, b, c = struct.unpack_from("<3f", binary, j)
                        if scale:
                            a, b, c = a*scale[0], b*scale[1], c*scale[2]
                        if q:
                            u, v, w, r = q
                            i, k, l = 2*(v*c-w*b), 2*(w*a-u*c), 2*(u*b-v*a)
                            a, b, c = a+r*i+v*l-w*k, b+r*k+w*i-u*l, c+r*l+u*k-v*i
                        yield x+a, y+b, z+c
                yield name, origin, points(), part
        for i in node.get("children", []):
            yield from visit(i, origin)
    for i in doc["scenes"][doc.get("scene", 0)]["nodes"]:
        yield from visit(i, (0, 0, 0))


def meshes(doc, binary):
    for name, origin, positions, _ in primitives(doc, binary):
        yield name, origin, positions


def panel_geometry(doc, binary, shells, screen, nose, half):
    """Sample the closed bonnet from above on a 15 by 11 structural grid.

    Use the lower windscreen edge to locate the hinge. A van with no
    exposed deck or an open/incomplete shell retains its normal rail cage.
    No vehicle IDs or material names enter the height test.
    """
    if not shells or not screen:
        return None
    back = round(max(-p[2] for p in screen)+.018, 5)
    front, width = round(nose - .105, 5), round(.765*half, 5)
    if not .31*nose < back < front-.62 or not .42 < width < 1.28:
        return None
    rows, cols = 11, 15
    surface = [0.] * (rows*cols)
    for vertices, part in shells:
        if part.get("mode", 4) != 4:
            continue
        if "indices" in part:
            attr = doc["accessors"][part["indices"]]
            view = doc["bufferViews"][attr["bufferView"]]
            offset = view.get("byteOffset", 0) + attr.get("byteOffset", 0)
            code = {5121:"B", 5123:"H", 5125:"I"}[attr["componentType"]]
            indices = struct.unpack_from(f"<{attr['count']}{code}", binary, offset)
        else:
            indices = range(len(vertices))
        for i in range(0, len(indices), 3):
            x, y, z = vertices[indices[i]]
            a, b, c = vertices[indices[i+1]]
            u, v, w = vertices[indices[i+2]]
            if -min(z,c,w) < back or -max(z,c,w) > front or max(y,b,v) < .32:
                continue
            lo = max(0, ceil((1+min(x,a,u)/width)*7-1e-6))
            hi = min(cols-1, floor((1+max(x,a,u)/width)*7+1e-6))
            if lo > hi:
                continue
            ax, az, bx, bz = a-x, c-z, u-x, w-z
            det = ax*bz-bx*az
            if abs(det) < 1e-10:
                continue
            for col in range(lo, hi+1):
                r = col/7-1
                dx = width*r-x
                step = (front-back-.148*r*r)/(rows-1)
                start = max(0, ceil((-max(z,c,w)-back)/step-1e-6))
                end = min(rows-1, floor((-min(z,c,w)-back)/step+1e-6))
                for row in range(start, end+1):
                    dz = -back-row*step-z
                    l, m = (dx*bz-dz*bx)/det, (dz*ax-dx*az)/det
                    if min(l,m,1-l-m) >= -1e-5:
                        j = row*cols+col
                        surface[j] = max(surface[j], y+l*(b-y)+m*(v-y))
    if min(surface) < .32:
        return None
    # Effective mass per surface area is an estimate. Exclude steps
    # and discontinuities rather than welding distant surfaces together.
    for i, h in enumerate(surface):
        if i % cols and abs(h-surface[i-1]) > .145:
            return None
        if i >= cols and abs(h-surface[i-cols]) > .145:
            return None
    mass = min(28., max(11., 2*width*(front-back-.148/3)*9.8))
    return {"width": width, "back": back, "front": front, "sweep": .148,
            "kg": round(mass, 3), "heights": [round(h, 5) for h in surface]}


def envelope(points, half, nose, tail, height, side, direction):
    # Two adjacent stations see each sample. Do not fabricate a full-width
    # bumper in the empty space beside a front fork. Tyres are tested separately.
    count = 11 if side else 9
    span = (nose+tail)/2 if side else half
    center = (nose-tail)/2 if side else 0
    reach = [0.] * count
    lower = [height] * count
    upper = [0.] * count
    # Build the envelope first. Optimised GLBs reorder vertices. Accumulating
    # heights while the leading point is still moving lets recessed parts
    # change the contact moment according to their export order.
    def samples():
        for x, y, z in points:
            if not .025 <= y <= 1.25:
                continue
            distance = direction*(x if side else -z)
            if distance <= 0:
                continue
            t = max(0., min(1., .5+.5*((-z if side else x)-center)/span))*(count-1)
            yield floor(t), ceil(t), distance, y

    for a, b, distance, _ in samples():
        reach[a] = max(reach[a], distance)
        reach[b] = max(reach[b], distance)
    for a, b, distance, y in samples():
        for k in (a, b):
            if distance >= reach[k] - .095:
                lower[k] = min(lower[k], y)
                upper[k] = max(upper[k], y)
    return [[round(r, 5), round(min(lo, hi), 5), round(hi, 5)]
            for r, lo, hi in zip(reach, lower, upper)]


def supports(points, nose, tail):
    """Support polygons for a fallen vehicle. Sample each longitudinal slice
    in the original model space. Wheel support is computed about moving hubs.
    """
    from math import cos, pi, sin

    cells = [[] for _ in range(9)]
    for x, y, z in points:
        k = min(8, max(0, int(9*(z+nose)/(nose+tail))))
        cells[k].append((x, y, z))
    directions = [(cos(i*pi/12), sin(i*pi/12)) for i in range(24)]
    selected = set()
    for cell in cells:
        if cell:
            for u, v in directions:
                selected.add(max(cell, key=lambda pt: pt[0]*u+pt[1]*v))
            selected.add(min(cell, key=lambda pt: pt[2]))
            selected.add(max(cell, key=lambda pt: pt[2]))
    return [list(map(lambda n: round(n, 5), p)) for p in sorted(selected)]


def wheel_section(samples):
    """Upper convex hull of the spinning wheel in (axial, radial) space.

    Round radii out, remove duplicate spokes and keep the rim and shoulder
    profiles. A protruding axle should not make the entire tyre wider.
    """
    levels = {}
    for x, radius in samples:
        x = round(x, 4)
        levels[x] = max(levels.get(x, 0), ceil(radius*10000)/10000)
    hull = []
    for x, r in sorted(levels.items()):
        while len(hull) >= 2:
            (a, b), (c, d) = hull[-2:]
            if (d-b)*(x-c) > (r-d)*(c-a):
                break
            hull.pop()
        hull.append((x, r))
    return hull


def describe(entity, key, raw):
    ride = entity["ride"]
    view = entity["view"]
    asset = view.get("asset") or (view["kind"] if raw is not None else None)
    label = view.get("badge", {})
    name = label.get("short") or label.get("name") or entity["name"]
    body = entity["body"]
    width, height, length = body["size"]
    points = []
    shells, screen = [], []
    deck = None
    if asset:
        doc, binary = glb(raw)
        names = {n.get("name") for n in doc["nodes"]}
        groups = next((g for g in WHEEL_GROUPS if set(g) <= names), None)
        if not groups:
            raise ValueError(f"{asset} 缺少可识别的轮组")
        wheel = {}
        sections = {g: [] for g in groups}
        for group, origin, vertices, part in primitives(doc, binary):
            if group in groups:
                if len(groups) == 2:
                    a, b, c = origin
                    sections[group].extend((x-a, hypot(y-b, z-c)) for x, y, z in vertices)
                    ext = max(abs(x) for x, _ in sections[group])
                else:
                    ext = max(abs(x-origin[0]) for x, _, _ in vertices)
                wheel[group] = [group, *origin, max(ext, wheel.get(group, [0])[-1])]
            elif not group.startswith("caliper"):
                if group == "body" and len(groups) == 4:
                    vertices = list(vertices)
                    shells.append((vertices, part))
                elif group == "glassFront":
                    vertices = list(vertices)
                    screen.extend(vertices)
                points.extend(vertices)
        wheels = [wheel[g] for g in groups]
        nose, tail = -min(p[2] for p in points), max(p[2] for p in points)
        # Preserve the complete wheel envelope for launch and camera placement.
        for _, x, r, z, hw in wheels:
            nose, tail = max(nose, -z+r), max(tail, z+r)
            width = max(width, 2*(abs(x)+hw))
        kind = {2: "single", 3: "trike", 4: "car"}[len(groups)]
        if kind == "car" and height >= 2:
            kind = "heavy"
        if kind == "car":
            deck = panel_geometry(doc, binary, shells, screen, nose, width/2)
    else:
        kind = "cart"
        nose, tail = .382, .428
        wheels = []
        for axle, hub, track in (("F", ride["frontHub"], "track"),
                                 ("R", ride["rearHub"], "rearTrack")):
            for flag, sign in (("L", -1), ("R", 1)):
                wheels.append(["wheel"+axle+flag, sign*ride["cart"][track]/2, *hub[1:], .013])
        for i in range(11):
            for sign in (-1, 1):
                points.append((sign*.147, .67, -nose+(nose+tail)*i/10))
                points.append((sign*.201, .16, -.28+.587*i/10))
                points.append(((i-5)*.0277, .75, -.336 if sign < 0 else .153))
    # Some older two-wheel rigs include a deployed centre stand in the
    # frame primitive. Retract it for the test, in both hull and graphics.
    stand = kind == "single" and any(y < .013 and .04 < z < .25 for x, y, z in points)
    if stand:
        points = [(x, .118-.15*(z-.14), .14+(.118-y)) if y < .118 and .04 < z < .25
                  else (x, y, z) for x, y, z in points]
    mass = body.get("mass", MASS_KG.get(asset, 75 if kind == "single" else 1500))
    if not all(min(hw, r) > 0 for _, _, r, _, hw in wheels):
        raise ValueError(f"{key} 轮组尺寸错误")
    return {
        "id": key, "name": name, "kind": kind, "asset": asset,
        "category": label.get("category", "校内载具"),
        "width": round(width/2, 5), "height": round(height, 5),
        "nose": round(nose, 5), "tail": round(tail, 5), "mass": mass,
        "estimatedMass": "mass" not in body, "speed": ride["maxSpeed"],
        "wheels": [[n, *(round(c, 6) for c in coords)] for n, *coords in wheels],
        "wheelSections": [wheel_section(sections[g]) for g in groups] if kind == "single" else [],
        **({"deck": deck} if deck else {}),
        "pivot": ride.get("steeringPivot"), "stand": stand,
        "support": supports(points, nose, tail) if kind in {"cart", "single", "trike", "heavy"} else [],
        "hull": [envelope(points, width/2, nose, tail, height, *zone)
                 for zone in ((False, 1), (True, 1), (False, -1), (True, -1))],
    }


def catalog(site, world, aliases, generated=None):
    """Bind each ride to a profile, and each mesh to one verified site file."""
    rows, ids, models, seen = [], {}, {}, {}
    paths = site.manifest["maps"]["campus"]["paths"]
    for entity in world["entities"]:
        if not entity.get("ride"):
            continue
        view = entity["view"]
        asset = view.get("asset")
        handle = asset or view["kind"]
        key = aliases.get(handle, handle)
        if not all(re.fullmatch(r"[a-zA-Z0-9_-]+", value) for value in (handle, key)):
            raise ValueError(f"非法载具标识 {key}")
        source = (paths[view.get("detailAsset") or asset] if asset
                  else (generated or {}).get(handle))
        ids[entity["id"]] = key
        if key in seen:
            if seen[key] != (handle, source):
                raise ValueError(f"车型 {key} 绑定了不同的模型")
            continue
        seen[key] = (handle, source)
        if source:
            # Use the exact same near mesh for the physical envelope and
            # for drawing. Only the CPU inspection needs decoded bytes here.
            raw = gzip.decompress(regular(site.root, source).read_bytes())
            name = "wsformula" if key == "formula" else handle
            models[name] = source
        elif handle == "cart":
            raw = None
        else:
            raise ValueError(f"缺少载具资源 {key}")
        if key == "formula":
            doc, _ = glb(raw)
            names = {node.get("name") for node in doc["nodes"]}
            if not names.intersection({"Frame", "body"}) or not set(WHEEL_GROUPS[-1]) <= names:
                raise ValueError("五山 26 缺少车身或轮组")
        else:
            row = describe(entity, key, raw)
            if handle == "collectionBike":
                ride = entity["ride"]
                for wheel, hub in zip(row["wheels"], ("frontHub", "rearHub"), strict=True):
                    if any(abs(a-b) > 1e-5 for a,b in zip(wheel[1:4], ride[hub], strict=True)):
                        raise ValueError(f"{handle} 的轮心与校园车架不符")
                row["rider"] = {k: ride[k] for k in ("seat", "grip", "foot")}
            rows.append(row)
    return rows, ids, models
