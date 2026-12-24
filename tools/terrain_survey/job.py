# SPDX-License-Identifier: GPL-3.0-only
"""Map selection -> local Blender workspace, using the checked-out world. No HTTP or mutation."""

import argparse
from pathlib import Path
import math
import subprocess
from tempfile import TemporaryDirectory
from types import SimpleNamespace

from extract import regional, window, site
from ground import ROOT, write, read, Snapshot, sha

HERE = Path(__file__).resolve().parent


def node(script, *params):
    subprocess.run(
        ["node", "--import", "tsx", "scripts/inspection/sitefit/" + script + ".ts", *map(str, params)],
        check=True,
        cwd=ROOT / "engine",
    )


def build(args, temp):
    root = args.pack.resolve()
    out = args.out.resolve()
    if out.exists():
        raise FileExistsError("use a new work directory")
    base = root / "分区数据"
    layout = base / "layout.json"
    report = root / "检查记录" / "second-pass.json"
    data = read(layout)
    review = read(report)
    src = temp / "live"
    bodies = temp / "bodies.json"
    node("terrainSnapshot", src)
    live = Snapshot(src)
    if (
        live.source() != review["compatibility"]["current"]
        or data["runtime"] != review["compatibility"]["previous"]
        or not review["compatibility"]["reusable"]
    ):
        raise ValueError("wrong checkout or stale map, regenerate terrain and review")
    selected = read(args.selection)
    margin = args.margin if args.margin is not None else float(selected.get("margin", 20.0))
    rect, _ = regional(window(selected, data, live), margin, data)
    node("siteBodies", bodies)
    capture = temp / "capture"
    w, s, e, n = rect
    node("capture", capture, math.floor(w), math.floor(-n), math.ceil(e), math.ceil(-s), 2, "--authoring")
    site(
        SimpleNamespace(
            grid=base / "elevation.npz",
            layout=layout,
            live=src,
            bodies=bodies,
            proof=report,
            out=out,
            selection=args.selection,
            margin=margin,
            roads=args.roads,
            capture=capture,
        )
    )
    attach_registry(root, out)
    write(out / "selection.json", dict(selected, margin=margin))
    render(args, out)


def attach_registry(root, out):
    """Attach spatial candidates only. Never copy game binaries."""
    packet = read(out / "site.json")
    tiles = packet["edges"]
    w, s, e, n = packet["bounds"]
    index = root / "模型索引" / "sources.json"
    if index.is_file():
        db = read(index)
        if db["grid"] != packet["lattice"]:
            raise ValueError("re-create model index")
        applicable = [
            a
            for a in db["assets"]
            if a["bounds"]
            and not (a["bounds"][0] > e or a["bounds"][1] > n or a["bounds"][2] < w or a["bounds"][3] < s)
        ]
        for q in applicable:
            path = (ROOT / "engine/public" / q["path"]).resolve()
            if not path.is_relative_to((ROOT / "engine/public").resolve()) or sha(path) != q["sha256"]:
                raise ValueError("different installed model " + q["asset"])
        write(
            out / "models.json",
            dict(
                world=packet["world"],
                sources=db["current"],
                assets=applicable,
                candidates=[
                    a
                    for a in db["groups"]
                    if 0 < len(a["tiles"]) <= 16 and set(tiles).intersection(a["tiles"])
                ],
                excluded=[q["asset"] for q in db["assets"] if not q["bounds"]],
                note="空间外框候选，不代表物件已经完整装入 F 层。另查没有区域外框的全局模型。",
            ),
        )


def render(a, out):
    subprocess.run(
        [
            a.blender,
            "-b",
            "--factory-startup",
            "--offline-mode",
            "--disable-autoexec",
            "--python-exit-code",
            "1",
            "-P",
            str(HERE / "site_studio.py"),
            "--",
            "create",
            str(out),
            str(out / "site.blend"),
            str(out / "receipt.json"),
        ],
        check=True,
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("selection", type=Path)
    p.add_argument("--pack", type=Path, required=True)
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--blender", default="blender")
    p.add_argument("--margin", type=float, help="override saved window margin in metres, default 20")
    p.add_argument(
        "--roads", type=Path, help="temporary pieces.py buffer to see R74 authored roads separately"
    )
    a = p.parse_args()
    with TemporaryDirectory(prefix="wushan-site-") as tmp:
        build(a, Path(tmp))
