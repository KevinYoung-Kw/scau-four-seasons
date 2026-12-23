# SPDX-License-Identifier: MIT
"""Compile named views from pinned upstream spawn points and road projections."""
from common import *
source='web/source/web/'
districts=dict(center='hall library ningyin library-north bamboo tjb',history='no5 red lake',south='gate zijing sixth pool training yogurt faculty',huashan='teach1 teach2 engineering',taishan='ts7 ts13 cafe east-bank avenue',songshan='market dining',qilin_north='daxiang north-block rice north-link east-link',qilin_south='q34 south-link west-link',yanshan='liuyi',chashan='chashan')
places=[]
def put(key,name,area,p,t,kind,origin):
    places.append(dict(id='campus.'+key,name=name,area=area,p=p,target=t,kind=kind,origin=origin))
def road(key,name,x,z,yaw,origin):
    district=next(k for k,v in districts.items() if key in v.split())
    # Once the structural walkways are mounted, finish these ground heights
    # with scripts/inspection/entries/landmarks.ts before publishing.
    y=round(float(sample(x,z)),4)
    a=math.radians(yaw)
    put(key,name,district,[x,y,z],[round(x+math.sin(a)*12,4),round(y+1.14,4),round(z-math.cos(a)*12,4)],'outdoor',origin)
for i,r in enumerate(load('customize')['landmarks']):
    key=r['id']
    if key in ('arena','arena-north','jiaosan','huashan','xiyuan'):continue
    x,n,yaw=r['position']
    # TS-007: the old view now sits in the East Pool racing lanes. Face the
    # middle of the west stair (z=428.202..432.438) from its dry approach.
    if key=='cafe':x,n,yaw=740,-430.32,90
    # The #41 side goal post crosses the old straight approach. Preserve its ID.
    if key=='liuyi':n=604.6
    road(key,r['name'],x,-n,yaw,source+'customize.json#/landmarks/'+str(i))

# Projections on surveyed road centre lines, independent of building entrances.
for key,name,x,z,yaw,ref in [
    ('market','嵩山 · 三角市南',-334.42,99.60,22,852603764),
    ('dining','绿榕园南侧',-352.35,159.49,-4,865561498),
    ('north-block','启林北 · 宿舍路',1199.93,-465.56,0,694564814),
    ('daxiang','稻香四街 · 综合训练馆北',1313.74,-371.81,180,969710190),
    ('south-link','启林南 · 桥西',1012.951,-468.616,51.65,896046315),
    ('north-link','启林北 · 桥东',1047.101,-495.628,231.65,896046315),
    # Stand back one vehicle length. The west bank continues onto steps
    # 693383715. A vehicle aimed at the endpoint would overhang the stairs.
    ('west-link','启林南 · 小桥西',1028.773,-373.659,65.64,694564812),
    ('east-link','启林北 · 小桥东',1048.463,-382.575,245.64,694564812),
    ('tjb','岳洲路 · 田家炳体育馆西',-129.82,247.63,89,852603761),
    ('training','南区训练馆北侧',262.05,501.47,180,1492101772),
    ('pool','南区游泳馆北侧',-9.65,501.67,180,1492101754),
    ('east-bank','紫荆桥东',610,483.81,-89,852603757),
    ('avenue','泰山 · 紫荆路',838,483.85,90,931675663)]:
    road(key,name,x,z,yaw,'src/campus/terrain74/inputs/geo/base.json#roads/way/'+str(ref))
road('rice','稻香园南广场',1237.4,-620.32,math.degrees(math.atan2(1224.24-1237.4,643.94-620.32)),'src/campus/route.py#L107')
for i,s in enumerate(load('walk')['sites']):
    if s.get('existing'):continue
    for j,r in enumerate(s['spawns']):
        name=r['label']
        prefix={'hs':'华山','js':'教三','xy':'西园'}[s['id']]
        if j and not name.startswith(prefix):
            name=prefix+' · '+name
        put(s['id']+'.'+r['id'],name,'history' if s['id']=='js' else 'huashan',world(s,r['at']),world(s,r['target']),
            'entry' if j==0 else 'interior',source+'site-nav.gz#/sites/'+str(i)+'/spawns/'+str(j))
# Keep the original rows stable. NQ-020 sits on the paved forecourt 12 m
# in front of the two stone leaves; the A exit is a separate model.
put('southwest-gate','西南门','south',[-682.06,-5.6,499.48],[-683.794,-2.95,487.591],
    'outdoor','src/campus/entrance.py#L331')
places[-1]['aliases']=['华农西南门','西南校门','五山站A口','五山站A出口','五山地铁站A口','五山地铁站A出口','粤汉路','NQ-020']
# Plan offsets use the model's X and negated Blender Y. Keep them separate
# from the walk path, which has neither the widths nor the gate leaves.
def southwest_plan():
    blocks=[]
    def box(kind,left,right,back,front):
        blocks.append([kind,round((left+right)/2,5),round((back+front)/2,5),
                       round(right-left,5),round(front-back,5)])
    # avenue24.py:75 and the two cut-outs in underfoot24.py:37-66, bounded
    # by the outer edges of the removed paving rows, not the tree centres.
    box('plaza',-18.76,18.76,8.17,24.88)
    box('bed',-17.565,-13.98,14.7087,17.6148)
    box('bed',5.14,9.32,15.4352,19.0678)
    # entrance.py:163-202. The extra eastern strip faces the separate metro
    # structure. The central road stops at the kerb, before the forecourt.
    box('walk',16.42,23.05,-.55,7.85)
    for side in (-1,1):
        for kind,a,b,north,south in [('walk',4.89,16.48,-17.64,8.17),
                                     ('bed',7.67,15.81,4.36,6.67),
                                     ('bed',9.72,15.98,.61,4.25)]:
            box(kind,*sorted((a*side,b*side)),north,south)
    # Way 914308010 is 7.2 m wide. Continue its painted centre line only
    # as far as the forecourt, retaining stone margins out to both kerbs.
    end=math.hypot(-685.93+683.794,472.96-487.591)
    box('walk',-4.89,4.89,-end,8.17)
    box('road',-3.6,3.6,-end,8.17)
    box('building',-10.46,-6.09,-7.22,-1.54)
    # entrance.py:97-117,136-151. Follow the actual facets of all four
    # curved masonry leaves, including the narrower return on each side.
    leaves=[]
    for x,width,reverse in [(-8.5,5.05,False),(-10.59,4.82,True),
                            (8.63,5.37,False),(10.89,4.74,True)]:
        n=7 if reverse else 8
        a=[(j/n-.5)*width/7 for j in range(n+1)]
        rim=[[round(x+7*math.sin(t),4),round((-1.36 if reverse else 0)+
              (-7 if reverse else 7)*(1-math.cos(t)),4)] for t in a]
        leaves.append(rim+[[u,round(v-(.498 if reverse else .591),4)] for u,v in reversed(rim)])
    return dict(origin=[-683.794,487.591],yaw=round(math.atan2(1.734,11.889),8),
                blocks=blocks,walls=leaves)
places[-1]['plan']=southwest_plan()
sourceinfo=load('inputs')
for name in ['signs','facade']:
    sourceinfo['sources'][source+'site-'+name+'.webp']=hashlib.sha256((SURVEY/(name+'.webp')).read_bytes()).hexdigest()
# Use the same arrival IDs for both spellings used by campus visitors.
bridge_aliases={
    'campus.zijing':['紫荆桥','紫金桥','紫金桥西','紫荆桥西岸','紫金桥西岸','紫荆大桥','紫金大桥','西侧减速带'],
    'campus.east-bank':['紫金桥东','紫荆桥东岸','紫金桥东岸'],
}
for place in places:
    if place['id'] in bridge_aliases:place['aliases']=bridge_aliases[place['id']]

meta=load('scene-info')
info=dict(schema=1,source=sourceinfo['rev'],**{k:meta[k] for k in ['geometry','textures','totals']},**load('surface-info'))
nav=SURVEY/'nav-info.json'
if nav.exists():info.update(json.loads(nav.read_bytes()))
cover=SURVEY/'cover-info.json'
if cover.exists():info.update(json.loads(cover.read_bytes()))
for f,data in [('locations',places),('atlas',info),('upstream',sourceinfo)]:
    (SOURCE/(f+'.json')).write_text(json.dumps(data,ensure_ascii=False,indent=2,sort_keys=True)+'\n',encoding='utf-8')
print(len(places),'reference positions',len(set(v['area'] for v in places)),'districts')
