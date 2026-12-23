# SPDX-License-Identifier: GPL-3.0-only
"""Turn original field labels into triangle meshes, including the moving decals."""
from pathlib import Path
import os


def labels(g, skyline=False):
    import bpy
    from access_lanes import signs, moving_signs
    candidates = [os.environ.get("WUSHAN_LABEL_FONT"), "C:/Windows/Fonts/simhei.ttf",
                  "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
                  "/System/Library/Fonts/PingFang.ttc"]
    path = next((p for p in candidates if p and Path(p).is_file()), None)
    if not path:
        raise FileNotFoundError("Set WUSHAN_LABEL_FONT to a Chinese font")
    font = bpy.data.fonts.load(path)
    def draw(part, text, center, normal, width, height, vertical, ink=None):
        cu = bpy.data.curves.new("Sign", "FONT")
        cu.font = font
        cu.body = "\n".join(text) if vertical else text
        cu.align_x = "CENTER"
        cu.align_y = "CENTER"
        cu.resolution_u = 4
        cu.space_line = .96
        tmp = bpy.data.objects.new("Sign", cu)
        bpy.context.collection.objects.link(tmp)
        evaluated = tmp.evaluated_get(bpy.context.evaluated_depsgraph_get())
        mesh = evaluated.to_mesh()
        v = [tuple(vertex.co) for vertex in mesh.vertices]
        if not v:
            raise ValueError(text)
        x,y,z = center
        nx,ny = normal
        (l,r),(b,t) = [(min(col),max(col)) for col in list(zip(*v))[:2]]
        def project(a,h,_):
            d = (a-(l+r)*.5)*width/(r-l)
            return x-ny*d, y+nx*d, z+(h-(b+t)*.5)*height/(t-b)
        faces = [tuple(tri.vertices) for tri in mesh.loop_triangles if tri.area > 1e-7]
        g.mesh(part, ink or ("e_sash" if part.startswith("Cycle") else "e_white_steel"),
               [project(*p) for p in v],faces)
        evaluated.to_mesh_clear()
        bpy.data.objects.remove(tmp,do_unlink=True)
        bpy.data.curves.remove(cu)
    if skyline:
        # SW corner and west facade tangent of the TS-012 local reference.
        red = g.material("glow_biomass", "#da1836", .41)
        for i, ch in enumerate("生物质学院"):
            v = 25.82-5.55*i
            x,y = 99.72-.03533*v, 16.97+.99938*v
            draw("TS012Lettering",ch,(x-.076,y,18.63),(-.99938,-.03533),1.59,1.99,False,red)
            for off in (-.32,.32):
                g.box("TS012Mount","e_sash",(x+.07,y+off,18.24),(.09,.075,1.76))
            g.beam("TS012Mount","e_sash",(x+.11,y,18.76),(x+1.41,y,15.99),.072)
    else:
        for record in signs():
            draw("ExitSign", *record)
        for record in moving_signs():
            draw(*record)
    bpy.data.fonts.remove(font)


def campus_view(parent, angle, origin):
    """Reuse the original TS-012 instead of a second orange building."""
    import sys, importlib
    import bpy
    from mathutils import Matrix
    from math import radians
    folder = Path(__file__).resolve().parents[2] / "src/districts/taishan/maker18"
    group = bpy.data.collections.new("TS-012 · 原库远景参照")
    parent.users_collection[0].children.link(group)
    names = ("materials","geom","config","shell","signage")
    saved = {name:sys.modules.pop(name,None) for name in names}
    sys.path.insert(0,str(folder))
    try:
        mats,geom,config,shell,signage = (importlib.import_module(name) for name in names)
        builder = geom.Builder(group,mats.build_palette())
        shell.build_architecture(builder)
        signage.build_signage_and_props(builder)
        objects = builder.finalize()
        world = Matrix.Rotation(-radians(angle),4,'Z') @ Matrix.Translation(
            (-origin[0],-origin[1],.098-config.Z_BASE))
        for ob in objects:
            if ob.name.startswith(("TS18 · 屋顶立字", "TS18 · 屋顶字金属支架")):
                bpy.data.objects.remove(ob,do_unlink=True)
                continue
            ob.parent = parent
            ob.matrix_local = world @ ob.matrix_world
        return len(group.all_objects)
    finally:
        sys.path.pop(0)
        for name,old in saved.items():
            sys.modules.pop(name,None)
            if old is not None:
                sys.modules[name]=old
