# SPDX-License-Identifier: MIT
"""Package only signed .3 inputs and the numerical modules of PR 40."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent/'huashan'))
from stage import checked,geometry

PINS = json.loads((HERE/'pins.json').read_bytes())


def original(name,version=None):
    return subprocess.check_output(['git','show',(version or PINS['base'])+':engine/'+name])


def prepare(dest):
    dest.mkdir(parents=True,exist_ok=False)
    for d in ('tmp','home','output','inputs','audited'):
        (dest/d).mkdir()
    for name,digest in PINS['files'].items():
        # Replay the signed submission, even when a later survey has
        # changed the generator or bridge in the current checkout.
        data = subprocess.check_output(['git', 'show', PINS['revision'] + ':' + name])
        (dest/'audited'/Path(name).name).write_bytes(checked(data, digest))
    atlas = json.loads(original('content/campus/atlas.json'))
    inp = dest/'inputs'
    (inp/'scene.wsp').write_bytes(geometry(atlas))
    (inp/'atlas.json').write_text(json.dumps(atlas))
    for ref in [atlas['contact'],atlas['navigation'],*atlas['layers']]:
        blob = checked(original('public/'+ref['path']),ref['sha256'])
        (inp/Path(ref['path']).name).write_bytes(blob)
    for key in ('hsyard','hsnorth','hssouth','hscourts','hslane','hsporch','hsactivity','hstrack','hslake'):
        f = 'models/'+key+'.glb.gz'
        (inp/Path(f).name).write_bytes(original('public/'+f))
    for f in ('models/hsyard.glb.gz','campus/hsreal.bin.gz','campus/sitefit.bin.gz'):
        (inp/('prior-'+Path(f).name)).write_bytes(original('public/'+f,'4fd2b85'))
    for name in ('campus/plots','packs/campus.hsroads'):
        (inp/(Path(name).name+'.json')).write_bytes(original('content/'+name+'.json'))
    shutil.copyfile(HERE/'generate.py',dest/'generate.py')
    d = json.dumps(str(dest.resolve()))
    rules = ['(version 1)', '(allow default)', '(deny network*)',
             '(deny file-read* (subpath "/Users") (subpath "/Volumes") (subpath "/private/var/folders") (subpath "/private/tmp"))',
             '(allow file-read* (subpath '+d+'))','(deny file-write*)',
             '(allow file-write* (subpath '+json.dumps(str(dest.resolve()/'output'))+') (literal "/dev/null"))']
    for folder in dest.resolve().parents:
        rules.append('(allow file-read-metadata (literal '+json.dumps(str(folder))+'))')
    (dest/'policy.sb').write_text('\n'.join(rules)+'\n')


if __name__=='__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('dest',type=Path)
    prepare(p.parse_args().dest)
