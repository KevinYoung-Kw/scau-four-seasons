# SPDX-License-Identifier: MIT
"""Local bake provenance. Encoded tiles are reusable by content, never by filename."""

import hashlib
from pathlib import Path

# Both plates use Plate.include. Moving the vertex edits to grade_models
# must not silently turn the old elevation into a valid cached input.
RASTER = (
    "flight_inputs.py",
    "flight_detail.py",
    "overflight.cpp",
    "overflight.py",
    "grade_models.py",
    "section.py",
    "fixed.py",
)
SAMPLES = (
    "fixed.json",
    "scene/capture.json",
    "scene/survey.i16",
    "scene/water.u8",
    "scene/visible.bin",
    "scene/fronts.bin",
    "scene/plantings.f32",
    "scene/forest.f32",
)


def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as src:
        for block in iter(lambda: src.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def raster_code():
    directory = Path(__file__).parent
    return {name: digest(directory / name) for name in RASTER}


def capture_inputs(base):
    return {name: digest(base / name) for name in SAMPLES}


def intermediate(job, *, detail):
    # These digests stay in the staging directory. In particular the native
    # raster library is host-dependent and must never enter the game package.
    names = ("world.field", "raster.so") if detail else ("aerial.png", "height.png")
    return {name: digest(job / name) for name in names}


def check_bake(actual, expected, job, *, detail):
    """Read the owner and its local outputs before mapping any cached pixels."""
    inputs = {k: v for k, v in actual.items() if k != "intermediate"}
    if inputs != expected:
        raise ValueError("Changed survey or rasterizer. Rebuild the aerial cache.")
    if actual.get("intermediate") != intermediate(job, detail=detail):
        raise ValueError("Changed cached aerial output. Rebuild the aerial cache.")
