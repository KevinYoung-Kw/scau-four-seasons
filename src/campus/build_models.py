# SPDX-License-Identifier: GPL-3.0-only
"""五山来信 · 生成可编辑的 Blender 工程

在仓库根目录运行。使用 Python 3.13 与 Blender 5.2.2 LTS。
Blender 不在 PATH 时，可加 --blender 指向可执行文件。

    python3 src/campus/build_models.py bridge --preview
    python3 src/campus/build_models.py bridge-detail --preview --glb
    python3 src/campus/build_models.py garage
    python3 src/campus/build_models.py fleet --preview --glb
    python3 src/campus/build_models.py vehicles --preview
    python3 src/campus/build_models.py clock
    python3 src/campus/build_models.py snow
    python3 src/campus/build_models.py kit
    python3 src/campus/build_models.py zhanguan --preview

紫荆桥与彩蛋车库只需对应的 Python 脚本和 Blender。
小蓝与小黄默认从零建模，再合成一间车库。默认文字使用笔画，传 --originals
可装配仓库中已有的带原版贴字的车模。单体默认写到 Wushan-parts 目录。

    python3 -m pip install -r src/campus/terrain74/requirements.txt
    python3 src/campus/build_models.py campus --download
    python3 src/campus/build_models.py landmarks

整校需使用公开 R60.1 底本和仓库原有地理输入。--download 会下载并
校验约 3.23 GB 分卷，保留分卷以便续传。已有底本则改用 --base 文件名。
打开 Wushan/Wushan-R74.4.blend，在巡看场景切到第 1 至 110 帧。
landmarks 从生成的校园导出独立地标工程，可用 --campus 指定其他副本。
网页试玩 https://kevinyoung-kw.github.io/scau-four-seasons/
"""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys

HERE = Path(__file__).resolve().parent
BLENDER = os.environ.get('BLENDER') or shutil.which('blender') or '/Applications/Blender.app/Contents/MacOS/Blender'
ADDONS = {'bridge': 'build_zijing', 'bridge-detail': 'zijing_detail/build', 'garage': 'garage', 'vehicles': 'vehicles', 'landmarks': 'landmarks',
          'blue': 'build_blue', 'yellow': 'build_yellow', 'clock': 'clock', 'snow': 'snow', 'kit': 'kit/example',
          'zhanguan': 'zhanguan_studio', 'fleet': 'build_fleet'}


def addon(blender, key, out):
    script = HERE/'addons'/(ADDONS[key]+'.py')
    return [blender, '-b', '--factory-startup', '--disable-autoexec', '--python-exit-code', '1',
            '-P', script, '--', '--out', out]



def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('model', choices=['campus', *ADDONS])
    parser.add_argument('--blender', default=BLENDER)
    parser.add_argument('--out', type=Path, help='输出目录，整校需使用新目录')
    base = parser.add_mutually_exclusive_group()
    base.add_argument('--download', action='store_true', help='整校需要的公开底本，下载到当前目录')
    base.add_argument('--base', type=Path, help='本地公开底本')
    parser.add_argument('--gis', action='store_true', help='另存整校地形、校道与机位的地理数据')
    parser.add_argument('--preview', action='store_true', help='渲染紫荆桥、双车、车库、钟盘、积雪、构件示例或展馆的预览图')
    parser.add_argument('--editable', action='store_true', help='按实物拆分启林 37 栋展馆精细版')
    parser.add_argument('--glb', action='store_true', help='另存 fleet 各载具或紫荆桥精修版 GLB')
    parser.add_argument('--classic', action='store_true', help='为 fleet 生成五车精简版，沿用完整车库的模型')
    parser.add_argument('--emblem', type=Path, help='为 fleet 的赛车指定方形透明底校徽 PNG')
    parser.add_argument('--originals', action='store_true', help='双车场景直接使用仓库的原版车模')
    parser.add_argument('--campus', type=Path, help='导出地标所用的校园 .blend')
    args = parser.parse_args()
    blender = shutil.which(str(Path(args.blender).expanduser()))
    if not blender:
        parser.error('没有找到 Blender，请添加 --blender 可执行文件路径。')
    if args.model != 'campus' and (args.base or args.download or args.gis):
        parser.error('--base、--download、--gis 仅适用于 campus')
    if args.model != 'landmarks' and args.campus:
        parser.error('--campus 仅适用于 landmarks')
    if args.editable and args.model != 'zhanguan':
        parser.error('--editable 只适用于 zhanguan')
    if args.originals and args.model != 'vehicles':
        parser.error('--originals 只适用于 vehicles')
    if args.glb and args.model not in ('bridge-detail', 'fleet'):
        parser.error('--glb 适用于 fleet 和 bridge-detail')
    if args.classic and args.model != 'fleet':
        parser.error('--classic 只适用于 fleet')
    if args.emblem and (args.model != 'fleet' or args.classic):
        parser.error('--emblem 只适用于包含赛车的 fleet')
    if args.preview and args.model not in ('bridge', 'bridge-detail', 'vehicles', 'snow', 'clock', 'kit', 'zhanguan', 'fleet'):
        parser.error('--preview 适用于 bridge、bridge-detail、vehicles、clock、kit、snow、zhanguan 和 fleet')
    default = 'Wushan' if args.model == 'campus' else 'Wushan-parts'
    out = (args.out or Path(default)).expanduser().resolve()
    if args.model == 'campus':
        cmd = [sys.executable, HERE/'terrain744/rebuild.py', '--blender', blender, '--out', out]
        if args.download:
            cmd.append('--download')
        elif args.base:
            cmd.extend(['--base', args.base])
        if args.gis:
            cmd.append('--gis')
    else:
        cmd = addon(blender, args.model, out)
        if args.model == 'vehicles' and not args.originals:
            parts = out/'bikes'
            if parts.exists() or (out/'Wushan-Vehicles.blend').exists() or (args.preview and (out/'Wushan-Vehicles.png').exists()):
                parser.error('目标目录中已有车模，请用 --out 选择新目录。')
            for key, folder in [('blue', 'xiaolan'), ('yellow', 'xiaohuang')]:
                subprocess.run(addon(blender, key, parts/folder), check=True)
            cmd.extend(['--models', parts])
        if args.editable:
            cmd.append('--editable')
        if args.preview:
            cmd.append('--preview')
        if args.glb:
            cmd.append('--glb')
        if args.classic:
            cmd.append('--classic')
        if args.emblem:
            cmd.extend(['--emblem', args.emblem.expanduser().resolve()])
        if args.model == 'landmarks':
            campus = args.campus or Path('Wushan/Wushan-R74.4.blend')
            if not campus.expanduser().is_file():
                parser.error('请先生成整校或用 --campus 指向已生成的校园工程。')
            cmd.extend(['--campus', campus.expanduser().resolve()])
    return subprocess.call(cmd)


if __name__ == '__main__':
    sys.exit(main())
