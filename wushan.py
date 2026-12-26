# SPDX-License-Identifier: GPL-3.0-only
"""游历五山 | Blender 模型复建与校验

第一次联网运行会从 GitHub 下载指定版本的公开源码及输入，校验后再运行。
准备 Python 3.13、Blender 5.2.2 LTS。也可用 --blender 指定可执行文件。

  python3 wushan.py examples          五个示例、桥、双车、车库、钟盘、雪和构件
  python3 wushan.py campus --install  复建 R74.4 整校，再导出 19 处地标
  python3 wushan.py models --install  上述两组建模任务
  python3 wushan.py download          下载已有的 18 份工程，不运行 Blender
  python3 wushan.py check             核验上述 18 份工程，列出缺项
  python3 wushan.py all --install     下载已发布工程，复建整校、地标与示例
  python3 wushan.py verify            复核 all 的下载、生成文件及整校数据
  python3 wushan.py rides             下载已有的 R69 骑行分场，约 1.25 GB
  python3 wushan.py sources           只取源码与随仓资料，不运行建模

默认校验并使用固定的建模源码快照。修改模型后，加 --checkout . 使用当前工作副本。
开发《游历五山》请在仓库根目录运行 npm --prefix engine run dev。

整校使用已公开的 3.23 GB R60.1 底本，含四季、人物和贴图。整校建议
预留 16 GB，完整构建建议预留 20 GB。分卷保存在输出目录，重试时自动校验复用。已有底本可用 --base。
--install 仅为整校构建创建隔离环境，安装锁定版本的地理库，不改全局 Python。
要修改代码，可在 sources 生成的目录直接运行 src/campus/build_models.py。
历史渲染、录音、音乐和未授权素材不在本工具范围内。
"""
import argparse
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
import venv
import zipfile

# Pinned release snapshot for runs without --checkout. Bump these only when
# publishing a new release; every released tag keeps its own pins and behaviour.
REPO = 'KevinYoung-Kw/scau-wushan'
COMMIT = '2ea62ca32a1460809871892084d919d7891e5914'
TREE = '556757c0d98a9fd4166de6f950e3dc9f6b5cb36f0ada0c45d4481454bfc02549'
ARCHIVED = (
    '《五山来信》网页已归档，请查看 '
    f'https://github.com/{REPO}/tree/wushan-letters-archive-20261220\n'
    f'要复建 12 月 18 日网页版，请使用配套的归档启动器，见 https://github.com/{REPO}/blob/main/docs/archive/letters.md\n'
    '开发《游历五山》请在仓库根目录运行 npm --prefix engine run dev'
)


def fingerprint(root):
    """Hash file names and contents. GitHub may recompress a source archive."""
    h = hashlib.sha256()
    for f in sorted(root.rglob('*'), key=lambda p: p.relative_to(root).as_posix()):
        if f.is_symlink():
            raise ValueError(f'源码目录存在链接 {f}')
        if f.name in ('.DS_Store', 'Thumbs.db', 'desktop.ini') or not f.is_file():
            continue
        if '__pycache__' in f.relative_to(root).parts:
            raise ValueError('缓存可能干扰复建，请移出后重试 ' + str(f))
        h.update(f.relative_to(root).as_posix().encode('utf-8') + b'\0')
        with f.open('rb') as stream:
            h.update(hashlib.file_digest(stream, 'sha256').digest())
    return h.hexdigest()


def obtain(url, dest, *, tree, local=None):
    if dest.exists():
        if fingerprint(dest) == tree:
            return dest
        raise FileExistsError(f'保留已有文件，请使用另一 --out 目录。{dest}')
    with tempfile.TemporaryDirectory(dir=dest.parent) as name:
        archive = Path(name)/'source.zip'
        root = Path(name)/'files'
        if local:
            archive = local
        else:
            print('正在下载', url, flush=True)
            for attempt in range(3):
                try:
                    with urllib.request.urlopen(url, timeout=90) as response, archive.open('wb') as stream:
                        shutil.copyfileobj(response, stream)
                    break
                except OSError:
                    if attempt == 2:
                        raise
                    time.sleep(2 ** attempt)
        with zipfile.ZipFile(archive) as z:
            if sum(i.file_size for i in z.infolist()) > 200_000_000:
                raise ValueError('源码包体积异常')
            # Keep signed local archives from before the repository rename usable.
            prefixes = {name + '-' + COMMIT for name in (REPO.split('/')[-1], 'scau-four-seasons')}
            for item in z.infolist():
                p = PurePosixPath(item.filename)
                if p.is_absolute() or '..' in p.parts or '\\' in item.filename or ':' in item.filename:
                    raise ValueError('不安全的文件路径')
                if not p.parts or p.parts[0] not in prefixes:
                    raise ValueError('整校源码版本不符，请使用此脚本指定的提交。')
                if item.is_dir():
                    continue
                path = root.joinpath(*p.parts[1:])
                path.parent.mkdir(parents=True, exist_ok=True)
                with z.open(item) as src, path.open('xb') as dst:
                    shutil.copyfileobj(src, dst)
        if fingerprint(root) != tree:
            raise ValueError('源码校验失败，停止运行')
        root.rename(dest)
    return dest


def run(argv, cwd):
    subprocess.run(argv, cwd=cwd, check=True,
                   env={**os.environ, 'PYTHONDONTWRITEBYTECODE': '1', 'PYTHONUTF8': '1'})


PARTS = ('bridge','garage','vehicles','clock','snow','kit')
EXPECTED = {
    'campus': ['Wushan/Wushan-R74.4.blend'],
    'landmarks': ['Wushan-parts/Wushan-Landmarks.blend','Wushan-parts/Wushan-Landmarks.json'],
    'examples': ['examples/'+key+'.blend' for key in ('five','five-layers','arena','landmark','lotus')],
    'bridge': ['Wushan-parts/zijing.blend'],
    'garage': ['Wushan-parts/Wushan-Garage.blend'],
    'vehicles': ['Wushan-parts/Wushan-Vehicles.blend','Wushan-parts/bikes/xiaolan/blue.blend',
                 'Wushan-parts/bikes/xiaohuang/yellow.blend'],
    'clock': ['Wushan-parts/Wushan-Clock.blend'],
    'snow': ['Wushan-parts/Wushan-Snow.blend'],
    'kit': ['Wushan-parts/Wushan-Kit.blend'],
}


def record(out, key, *, save=False):
    """Only resume steps we successfully completed in this version."""
    path = out/('.wushan-'+key+'.json')
    if not save and not path.exists():
        return False
    previous = None if save else json.loads(path.read_text(encoding='utf-8'))
    files = {}
    for rel in EXPECTED[key]:
        with (out/rel).open('rb') as stream:
            files[rel] = hashlib.file_digest(stream, 'sha256').hexdigest()
    info = dict(source=COMMIT, files=files)
    if save:
        with path.open('x', encoding='utf-8') as file:
            json.dump(info, file, indent=2, ensure_ascii=False)
    elif info != previous:
        raise ValueError(f'{key} 的版本或内容有变化，保留现有文件，请改用新 --out。')
    else:
        print('已核验', key, len(files), flush=True)
    return True


def action_name(name):
    if name == 'web':
        raise argparse.ArgumentTypeError(ARCHIVED)
    return name


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('action', type=action_name,
                        choices=['sources','examples','campus','models','download','check','verify','all','rides'])
    parser.add_argument('--out', default=Path('Wushan-kit'), type=Path)
    parser.add_argument('--base', type=Path, help='已校验的 R60.1 底本')
    source = parser.add_mutually_exclusive_group()
    source.add_argument('--source-zip', type=Path, help='已下载的固定提交 GitHub 源码包')
    source.add_argument('--checkout', type=Path, help='使用自己信任的本地工作副本，允许修改源码')
    # Old scripts passed this to all and verify. Fail before touching --out.
    parser.add_argument('--web-zip', nargs='?', const=True, help=argparse.SUPPRESS)
    parser.add_argument('--install', action='store_true', help='创建隔离环境并安装整校地形依赖')
    parser.add_argument('--blender', default=os.getenv('BLENDER') or shutil.which('blender')
                        or '/Applications/Blender.app/Contents/MacOS/Blender')
    args = parser.parse_args()
    task = args.action
    if args.web_zip is not None:
        parser.error(ARCHIVED)
    if sys.version_info < (3, 12):
        parser.error('请用 Python 3.12 以上版本，推荐 3.13。')
    if (args.base or args.install) and task not in ('all','campus','models'):
        parser.error('--base 与 --install 用于 campus、models 或 all')
    if task in ('examples','campus','all','models'):
        blender = shutil.which(str(Path(args.blender).expanduser()))
        if not blender:
            parser.error('请加 --blender 指向 Blender 可执行文件。')
    out = args.out.expanduser().resolve()
    if args.checkout and task in ('all','verify') and out == args.checkout.expanduser().resolve():
        parser.error('--out 不能是工作副本根目录，请另选输出目录。')
    out.mkdir(exist_ok=True, parents=True)
    saved = out/('source-'+COMMIT[:7])
    if task in ('check','verify') and not saved.is_dir() and not args.source_zip and not args.checkout:
        parser.error('请先执行 download 或使用已有的 --out 路径。')
    if args.checkout:
        code = args.checkout.expanduser().resolve()
        if not (code/'src/campus/build_models.py').is_file():
            parser.error('--checkout 应指向本项目根目录。')
        print('使用本地工作副本', code, flush=True)
    else:
        code = obtain(f'https://codeload.github.com/{REPO}/zip/{COMMIT}',saved,
                      tree=TREE,local=args.source_zip)
        print('已校验源码',code,flush=True)
    py = sys.executable
    prev = code/'src/campus/terrain74'
    build = code/'src/campus/build_models.py'
    if task == 'sources':
        return
    if task in ('download','check','verify','rides','all'):
        cmd = [py,code/'src/fetch_projects.py','--out',out]
        if task == 'rides':
            cmd.extend(['--only','rides'])
        elif task in ('check','verify'):
            cmd.append('--check')
        elif args.base:
            cmd.extend(['--base',args.base.expanduser().resolve()])
        run(cmd,out)
        if task == 'verify':
            for key in EXPECTED:
                if not record(out, key):
                    parser.error(f'没有 {key} 完成记录。请用 all --install 补齐此版本。')
            run([py,code/'src/campus/terrain744/compare.py',out/'Wushan'], out)
            print('整套校验完成')
        if task != 'all':
            return
    if task in ('campus','all','models'):
        if not record(out,'campus'):
            if args.install:
                env = out/'.venv'
                if not env.exists():
                    venv.create(env, with_pip=True)
                py = env/('Scripts/python.exe' if os.name=='nt' else 'bin/python')
                run([py,'-m','pip','install','-r',prev/'requirements.txt'],out)
            if task == 'all' or not args.base:
                if task != 'all':
                    run([py,code/'src/fetch_projects.py','--only','campus','--out',out],out)
                args.base = out/'base/SCAU-Student-Day-R60.1.blend'
            run([py,build,'campus','--blender',blender,'--gis','--base',args.base.expanduser().resolve()],out)
            record(out,'campus',save=True)
        if not record(out,'landmarks'):
            run([py,build,'landmarks','--blender',blender],out)
            record(out,'landmarks',save=True)
    if task in ('examples','all','models'):
        if not record(out,'examples'):
            run([py,code/'src/export_examples.py','--blender',blender],out)
            record(out,'examples',save=True)
        for key in PARTS:
            if not record(out,key):
                run([py,build,key,'--blender',blender],out)
                record(out,key,save=True)
    print('输出目录',out)


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, zipfile.BadZipFile, subprocess.CalledProcessError) as exc:
        raise SystemExit(str(exc)) from exc
