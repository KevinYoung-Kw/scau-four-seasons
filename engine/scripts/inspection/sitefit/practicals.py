# SPDX-License-Identifier: MIT
"""Build optional lighting profiles from the original Blender object cards.
Run from the engine checkout. Never infer emitters from a whole mesh colour.
"""
from argparse import ArgumentParser
from pathlib import Path
from hashlib import sha256
from fixed import read, require, write

profiles={
    'maker18':('#ffe0b3',.39,.14,{
        'TS18 · 门厅吊顶灯带':('down',1.18,5.3,'ffe9c2'),
        'TS18 · 门廊吊顶筒灯':('down',1.31,5.4,None),
        'TS18 · 门厅迎宾接待台':('down',.16,1.15,'ffe9c2'),
        'TS18 · 首层室内地坪':('tile',None,None,None)}),
    'eastpool':('#ffe9c6',.30,.15,{
        'TS10 · 门厅顶棚灯带':('down',1.38,5.5,None),
        'TS10 · 门厅地面与洗脚槽':('tile',None,None,'6c675b')}),
    'poyang':('#ffda9e',0,.17,{
        '大台阶庭院灯 · 磨砂灯罩':('globe',1.25,5.6,None)}),
    'huijinggate':('#ffe1ab',0,.14,{
        'HJ · 西侧门柱乳白球灯':('globe',2.1,6.4,None),
        '林下双排路灯 · E02.BlueLights.glow_lamp':('down',2.2,8.2,None)})
}
for n in [31,32,35,36,37,40]:
    profiles['qilin'+str(n)]=('#ffebc7',.035,.32,{})

def profile(key,row,data):
    tint,day,pitch,parts=profiles[key]
    selections=[]
    count={}
    tubes=set()
    for o in data['objects']:
        source=o['name']
        setting=parts.get(source)
        if key.startswith('qilin'):
            # Closed tubes, aluminium housings and an unrelated R60 assembly
            # remain dark. The lit fixtures are separate instance groups.
            if source in ('防潮灯罩','北廊灯罩','东连廊顶灯罩','廊灯罩','南廊灯罩','连廊顶灯罩'):
                setting=('down',.96,4.4,None)
            if any('室内日光管' in data['materials'][i] for i in o.get('materials',[])):
                for r in o['draw']:
                    require('instance' in r,key+' linked tube')
                    tubes.add(r['node'])
                    count[r['node']]=count.get(r['node'],0)+1
        if not setting:continue
        kind,power,reach,ink=setting
        for r in o['draw']:
            require('firstFace' in r,source)
            part=dict(node=r['node'],first=r['firstFace'],faces=r['faces'],source=o['id'],kind=kind)
            if power:part.update(power=power,reach=reach)
            if ink:part['ink']='#'+ink
            selections.append(part)
    for name in sorted(tubes):
        selections.append(dict(node=name,copies=count[name],kind='down',power=1.22,reach=4.2,ink='#dbd5ac'))
    require(len(selections)>=len(parts) and (not key.startswith('qilin') or len(tubes)==1),key+' fixtures')
    return dict(schema=1,sha256=row['glbSHA256'],tint=tint,day=day,pitch=pitch,parts=selections)

if __name__=='__main__':
    p=ArgumentParser()
    p.add_argument('--out',type=Path,required=True)
    args=p.parse_args()
    folder=Path('content/authoring/districts')
    index={r['asset']:r for r in read(folder/'index.json')['sites'] if 'asset' in r}
    args.out.mkdir(parents=True,exist_ok=True)
    for key in profiles:
        row=index[key]
        path=folder/(row['id']+'.json.gz')
        require(sha256(path.read_bytes()).hexdigest()==row['digest'],'Source changed '+key)
        schedule=profile(key,row,read(path))
        write(args.out/(key+'.json'),schedule,True)
        print(key,len(schedule['parts']),'circuits')
