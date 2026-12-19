# SPDX-License-Identifier: GPL-3.0-only
"""启林 37 · 校验贴图。仅在用 Python 单独运行此文件时从 Poly Haven 下载。"""

import hashlib
from pathlib import Path
import re


def maps(folder, *, download=False):
    manifest = Path(__file__).with_suffix(".sha256")
    for line in manifest.read_text(encoding="ascii").splitlines():
        checksum, name = line.split()
        asset, channel, size = name.rsplit("_", 2)
        if not re.fullmatch(r"[a-z0-9_]+_(diff|rough|disp)_2k\.jpg", name):
            raise ValueError(name)
        path = folder / name
        if download and not path.exists():
            from urllib.request import Request, urlopen

            url = f"https://dl.polyhaven.org/file/ph-assets/Textures/jpg/2k/{asset}/{name}"
            with urlopen(Request(url, headers={"User-Agent": "QilinMaterialStudy/1.0"}), timeout=60) as r:
                data = r.read(8 * 1024 * 1024)
            if hashlib.sha256(data).hexdigest() != checksum:
                raise ValueError(f"下载内容不符，未写入 {name}")
            with path.open("xb") as f:
                f.write(data)
        if hashlib.sha256(path.read_bytes()).hexdigest() != checksum:
            raise ValueError(f"贴图校验失败 {path}")
        yield asset, channel, path


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    root = parser.parse_args().folder
    root.mkdir(exist_ok=True, parents=True)
    for _, _, file in maps(root, download=True):
        print(f"OK  {file}")
