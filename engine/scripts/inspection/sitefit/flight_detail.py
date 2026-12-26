# SPDX-License-Identifier: MIT
"""High-resolution, signed relief around transfer endpoints. Thin runtime tiles."""
from flight_inputs import capture_inputs, intermediate, raster_code
from overflight import *

def signature(base,root):
    assets=read(base/'fixed.json')
    meta=read(base/'scene'/'capture.json')
    atlas=read(root/'content/campus/atlas.json')
    for key in ('source','geometry','contact'):
        require(assets[key]==meta[key] and meta[key]==(atlas[key]['sha256'] if key!='source' else atlas[key]),'Stale '+key)
    require(meta['layers']==atlas['layers'],'Changed support or render layers')
    require(meta.get('projection'),'Capture the complete, rendered campus')
    return dict(schema=1,projection=meta['projection'],geometry=meta['geometry'],contact=meta['contact'],source=meta['source'],
        box=meta['rect'],scale=8,layers={r['path']:r['sha256'] for r in meta['layers']},
        models={r['asset']:r['sha256'] for r in assets['files']},code=raster_code(),inputs=capture_inputs(base))

def raster(base,job,root):
    card=signature(base,root)
    require(not (job/'world.field').exists(),'Write a new staging folder')
    job.mkdir(exist_ok=True,parents=True)
    plate=Plate(base/'scene',job,card['scale'],True)
    print('Survey',plate.total,flush=True)
    for row in read(base/'fixed.json')['files']:
        plate.include(Model(row,root))
    plate.lib.canopies(*plate.spec,len(plate.trees),pointer(plate.trees))
    plate.buf.flush()
    print('Field',plate.total,plate.buf.nbytes,flush=True)
    card['intermediate'] = intermediate(job,detail=True)
    (job/'signature.json').write_text(json.dumps(card,indent=2,sort_keys=True)+'\n')

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('base',type=Path)
    p.add_argument('job',type=Path)
    p.add_argument('--root',type=Path,default=Path('.'))
    args=p.parse_args()
    raster(args.base,args.job,args.root)
