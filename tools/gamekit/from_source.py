# SPDX-License-Identifier: MIT
"""Build the checked-out engine and HTML shell without a hosted site or deploy credentials."""
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile

from runtime import ROOT, Release, regular


def output_dir(target):
    if target.is_symlink() or (target.exists() and (not target.is_dir() or any(target.iterdir()))):
        raise ValueError("请使用新的或空的输出目录")
    dest = target.resolve()
    if any(dest.is_relative_to(ROOT / part) for part in ("engine", "game", ".git", "tools")):
        raise ValueError("请把预览输出放在源码目录外，例如 _site")
    return dest


def compile_site(target, sources, *, baseline=False, track=False):
    dest = output_dir(target)
    engine = ROOT / "engine"
    if not (engine / "node_modules/esbuild").is_dir():
        raise ValueError("需要同仓 engine/ 与 tools/landing/，请先在仓库根目录运行 npm --prefix engine ci")
    # Game Check and pinned previews run in a sparse checkout without the landing tools.
    sys.path.insert(0, str(ROOT / "tools/landing"))
    from discovery import describe_player

    examples = ["--example-pack=" + p for p in sources if p.startswith("game/examples/")]
    if baseline and sources:
        raise ValueError("纯基础版不应包含共建包")
    include = [] if baseline else ["--community", *examples]
    subprocess.run(["node", "scripts/build.mjs", "--map=campus", "--contact-wire", *include],
                   cwd=engine, check=True)
    result = subprocess.run(["node", "scripts/site.mjs"], cwd=engine, check=True, stdout=subprocess.PIPE)
    meta = json.loads(result.stdout)
    if not re.fullmatch("[a-f0-9]{16}", meta["build"]):
        raise ValueError("本地构建标识无效")
    source = engine / "local/site" / meta["build"]
    if Path(meta["out"]).resolve() != source or source.resolve() != source:
        raise ValueError("构建输出目录不一致")
    dest.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
        shell = Path(tmp) / "shell"
        subprocess.run([sys.executable, "-I", "-B", str(ROOT / "tools/landing/build.py"), "--out", str(shell)],
                       check=True)
        # Assemble a temporary input tree. Release.verify copies only files
        # addressed by this build, never node_modules, unlisted files or logs.
        for f in source.rglob("*"):
            if f.is_symlink():
                raise ValueError("运行目录中不能有链接")
            if f.is_file():
                name = f.relative_to(source)
                other = shell / name
                other.parent.mkdir(parents=True, exist_ok=True)
                if other.exists() and (name.as_posix() != "site.webmanifest" or other.read_bytes() != f.read_bytes()):
                    raise ValueError(f"发布文件重名 {name}")
                shutil.copyfile(f, other)
        release = Release(shell)
        if release.game != meta["game"] or release.script != meta["script"]:
            raise ValueError("引擎脚本和运行入口不是当前构建")
        # Verify the original player first, then sign the web-specific metadata
        # together with its static guide in the final release inventory.
        describe_player(shell / "play.html")
        release = Release(shell)
        installed = {p["id"] for p in sources.values()}
        if installed - set(release.world["packs"]):
            raise ValueError("有玩法包未进入新地图")
        # The engine now authors all Huashan layers. World files, contacts and
        # checkpoint upgrades must be copied from the same compile.
        staged = Path(tmp) / "ready"
        report = release.verify(target=staged)
        for name in ("play.html", release.path):
            to = staged / name
            to.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(regular(shell, name), to)
        checked = Release(staged)
        checked.verify(report)
        if track:
            from track import install
            install(checked)
        if dest.exists():
            dest.rmdir()
        staged.rename(dest)
    print(f'已从源码生成 {dest} · {report["world"][:12]} · {report["files"]} 个文件', flush=True)
