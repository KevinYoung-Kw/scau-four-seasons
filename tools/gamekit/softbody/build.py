# SPDX-License-Identifier: MIT
"""Build the optional local RoR normal-beam backend from a pinned checkout.

No network, downloads or global SDK setup. An unconfigured --track build
keeps the JS implementation. All compiler cache files go to the build tree.
"""
from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile

REVISION = "5df1a5d2d2cf29844816be5ba79ad2726dbc95ce"
BEAM = "02bac8a44dc2d55f2bae6f76ff98f9cfd47c8a73da681bd1aecc61946be4f6ec"
HERE = Path(__file__).resolve().parent
PROJECT = HERE.parents[2]


def install(dest, source, zig=None):
    """Install the solver and matching code and attribution for this build."""
    source = Path(source).resolve()
    dest = Path(dest).resolve()
    dest.mkdir(exist_ok=True, parents=True)
    compiler = shutil.which(zig or "zig")
    if not compiler:
        raise ValueError("空间梁试车场需要 Zig 0.14.1，可用 WUSHAN_ZIG 指定可执行文件")
    header = source / "physics/beam.hpp"
    digest = hashlib.sha256(header.read_bytes().replace(b"\r\n", b"\n")).hexdigest()
    if digest != BEAM:
        raise ValueError("请使用 rigs-of-rods-web 源码版本 " + REVISION)
    with tempfile.TemporaryDirectory(dir=dest.parent) as td:
        tmp = Path(td)
        env = dict(os.environ, TEMP=td, TMP=td, TMPDIR=td,
                   ZIG_LOCAL_CACHE_DIR=str(tmp/"local"), ZIG_GLOBAL_CACHE_DIR=str(tmp/"global"))

        def run(*cmd):
            subprocess.run([compiler, *cmd], check=True, cwd=tmp, env=env)

        hashes = {}
        for name, flags in (("space.wasm", ()), ("space-simd.wasm", ("-msimd128", "-mbulk-memory", "-mnontrapping-fptoint"))):
            run("c++", "-target", "wasm32-wasi", "-std=c++17", "-O3", "-fno-exceptions",
                "-fno-rtti", *flags, "-I" + str(header.parent), "-c", str(HERE/"space.cpp"), "-o", "space.o")
            run("wasm-ld", "--no-entry", "--export=__wasm_call_ctors", "--export-memory",
                "--strip-all", "space.o", "-o", name)
            binary = (tmp/name).read_bytes()
            if binary[:8] != b"\0asm\x01\0\0\0":
                raise RuntimeError("无效的 WebAssembly 构建结果")
            hashes[name] = hashlib.sha256(binary).hexdigest()
        with zipfile.ZipFile(tmp/"solver-source.zip", "w", zipfile.ZIP_DEFLATED) as out:
            for name in ("LICENSE", "THIRD_PARTY_NOTICES.md", "physics/beam.hpp",
                         "upstream/README.md", "upstream/AUTHORS.md", "upstream/ActorForcesEuler.cpp"):
                out.write(source/name, "ror/"+name)
            for name in ("space.cpp", "strain.hpp", "build.py", "README.md"):
                out.write(HERE/name, "tools/gamekit/softbody/"+name)
            for file in sorted((PROJECT/"engine/src/physics/track").iterdir()):
                if file.suffix in (".html", ".mjs", ".md", ".json"):
                    out.write(file, "engine/src/physics/track/"+file.name)
            for name in ("LICENSE", "LICENSE-MIT", "tools/gamekit/track.py",
                         "engine/package.json", "engine/package-lock.json",
                         "engine/scripts/inspection/physics-track.mjs",
                         "engine/src/app/resources.ts", "engine/src/app/work.ts",
                         "engine/src/app/byteStream.ts", "engine/src/app/contactTransport.ts",
                         "tools/gamekit/vehicle_catalog.py", "tools/gamekit/test_track.mjs",
                         "tools/gamekit/test_softbody.mjs", "tools/gamekit/test_bonds.mjs",
                         "tools/gamekit/test_trial.mjs", "tools/gamekit/test_contacts.mjs",
                         "tools/gamekit/test_track_site.mjs",
                         "tools/gamekit/impact_sweep.mjs"):
                out.write(PROJECT/name, name)
            out.writestr("build.json", json.dumps({
                "upstream": "https://github.com/kareemn/rigs-of-rods-web", "revision": REVISION,
                "beam_sha256": BEAM, "wasm_sha256": hashes["space.wasm"],
                "simd_sha256": hashes["space-simd.wasm"],
            }, indent=2))
        for name in ("solver-source.zip", *hashes):
            shutil.copyfile(tmp/name, dest/name)


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("dest", type=Path)
    parser.add_argument("--zig")
    options = parser.parse_args()
    install(options.dest, options.source, options.zig)
