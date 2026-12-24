# SPDX-License-Identifier: MIT
"""Run the two signed numeric surveys against identical .3 inputs."""

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "hs40"))
from prepare import prepare as setup
from stage import checked

PINS = json.loads((HERE / "pins.json").read_bytes())


def stages(dest):
    setup(dest)
    old = dest / "output"
    cmd = [sys.executable, "-B", "-I", str(dest / "generate.py")]
    subprocess.run(cmd, check=True)
    old.rename(dest / "before")
    old.mkdir()
    for key, sha in PINS["files"].items():
        b = subprocess.check_output(["git", "show", PINS["revision"] + ":" + key])
        (dest / "audited" / Path(key).name).write_bytes(checked(b, sha))
    shutil.copyfile(HERE / "generate.py", dest / "generate.py")
    subprocess.run(cmd, check=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("destination", type=Path)
    stages(p.parse_args().destination.resolve())
