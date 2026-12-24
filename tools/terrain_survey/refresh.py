# SPDX-License-Identifier: GPL-3.0-only
"""Recalculate a desk against a checkout. Large masters are read only when requested.
Input contract and independent source preparation are described in README.md.
"""

import argparse
from pathlib import Path
import shutil
import subprocess
import sys
from tempfile import TemporaryDirectory

from ground import AUTHOR, read, sha, write
from job import HERE, node
from probe import Master
from validate import verify_grid, verify_library


def sources(base):
    shared = base / "共用底本"
    native = shared / "library.json"
    other = base / "检查记录/R80-library.json"
    extra = shared / "单体/districts.json"
    primary = {q["id"]: q["sha256"] for q in read(AUTHOR / "blender/index.json")["sites"]}
    more = {
        q["id"]: q["sha256"] for q in read(AUTHOR / "districts/index.json")["sites"] if q["id"] not in primary
    }
    if {q["id"]: q["source"] for q in read(native)["sites"]} != primary or {
        q["id"]: q["sha256"] for q in read(extra)
    } != more:
        raise ValueError("the authoring library changed, extract current collections first")
    if any(not q.get("matches") for q in read(native)["sites"]):
        raise ValueError("check the exported collections")
    return native, other, extra


def run(args, tmp):
    base, bed, out = args.sources.resolve(), args.terrain74.resolve(), args.output.resolve()
    if out.exists():
        raise FileExistsError("choose a fresh result directory")
    native, audit, extra = sources(base)
    old = base / "旧图判读"
    plan = old / "plan.json"
    drawing = old / "survey.json"
    if not drawing.is_file() or not (bed / "model/ground-verified.json").is_file():
        raise FileNotFoundError("prepare the survey and verified R74 ground first")

    def python(task, *params):
        subprocess.run([sys.executable, "-B", str(HERE / (task + ".py")), *map(str, params)], check=True)

    def blender(task, *params):
        subprocess.run(
            [
                args.blender,
                "-b",
                "-t",
                "6",
                "--factory-startup",
                "--offline-mode",
                "--disable-autoexec",
                "--python-exit-code",
                "1",
                "-P",
                str(HERE / (task + ".py")),
                "--",
                *map(str, params),
            ],
            check=True,
        )

    out.mkdir(parents=True)
    live = tmp / "surface"
    mesh = tmp / "bodies.json"
    proof = tmp / "physics.json"
    grid = out / "分区数据"
    layout = grid / "layout.json"
    checks = out / "检查记录"
    reviewed = checks / "second-pass.json"
    node("terrainSnapshot", live)
    node("siteBodies", mesh)
    node("supportReview", live / "snapshot.json", proof)
    python("ground", drawing, bed, live, grid)
    python("layout", grid, live, native, audit, tmp / "book", "--extra", extra)
    for file in (tmp / "book").iterdir():
        shutil.move(file, grid / file.name)
    python("compare", live, live, grid, mesh, proof, checks)
    python("corridors", live, grid, reviewed, checks / "width")
    python("fieldwork", "collect", live, layout, reviewed, mesh, out / "现场核对")
    python(
        "desk",
        "collect",
        grid,
        layout,
        live,
        drawing,
        tmp / "cache.json",
        "--secondary",
        reviewed,
        *(["--plan", plan] if plan.is_file() else []),
    )
    python("desk", "html", tmp / "cache.json", out / "五山地形与分区.html")
    for file in ["tree-contact.csv", "physics.csv"]:
        (checks / file).rename(grid / file)
    master = Master(grid)
    result = verify_grid(master)
    if args.blender:
        shared = out / "共用底本"
        shared.mkdir()
        base_mesh = native.with_name("campus.blend")
        shutil.copyfile(base_mesh, shared / "campus.blend")
        shutil.copyfile(native, shared / "library.json")
        shutil.copyfile(audit, checks / audit.name)
        others = shared / "单体"
        others.mkdir()
        shutil.copyfile(extra, others / "districts.json")
        for site in read(extra):
            if site["status"] not in ("source-reference", "source-aligned"):
                continue
            key = site["file"]
            if (
                Path(key).name != key
                or not key.endswith(".blend")
                or sha(extra.parent / key) != site["digest"]
            ):
                raise ValueError("check native file " + key)
            shutil.copyfile(extra.parent / key, others / key)
        model = shared / "relief.blend"
        studios = out / "分区工作台"
        python("pieces", layout, bed, live, tmp / "pieces")
        blender("studio", "master", grid / "elevation.npz", layout, tmp / "pieces", model)
        blender(
            "studio",
            "studios",
            layout,
            model,
            studios,
            "--native",
            shared / "campus.blend",
            "--extra",
            others,
        )
        blender("verify_studio", layout, grid / "elevation.npz", model, studios, checks / "Blender回读.json")
        result.update(verify_library(out, master.layout))
    result.update(
        world=master.layout["runtime"]["world"],
        grid=master.layout["lattice"],
        survey=sha(drawing),
        plan=sha(plan) if plan.is_file() else None,
        version=1,
    )
    write(out / "refresh.json", result)
    print(result)


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    for k in ["sources", "terrain74", "output"]:
        cli.add_argument(k, type=Path)
    cli.add_argument("--blender", help="also re-export the linked workbenches")
    a = cli.parse_args()
    with TemporaryDirectory(prefix="campus-survey-") as jobdir:
        run(a, Path(jobdir))
