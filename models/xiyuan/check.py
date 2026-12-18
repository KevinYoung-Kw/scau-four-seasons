# SPDX-License-Identifier: MIT
"""Check scaled control lines and vertical clearances along each flight."""
import json,math,sys
from pathlib import Path
import numpy as np
root=Path(__file__).parent
src=root/'cache'
v11='--v11' in sys.argv
if v11:
    from v11_export import fixture_triangles
    src=src/'v11'
    fixtures,pads=fixture_triangles(src)
elif '--detail' in sys.argv:src=src/'detail'
plan=json.loads((src/'plan.json').read_text('utf8'))
S=plan['survey']
for i,j,goal in [('A','B',91),('E','D',73),('A','C',29)]:
    distance=math.dist(S[i],S[j])
    print(i+j,round(distance,4))
    assert abs(distance-goal)<.001
mesh=np.concatenate([np.fromfile(src/(f+'.bin'),np.float32).reshape(-1,3,10)[:,:,:3] for f in ['building','floor']])
xmin,ymin,_=mesh.min(axis=1).T.copy()
xmax,ymax,_=mesh.max(axis=1).T.copy()
# Use the exact same triangle filter on a lazily cached subset of x extents.
from functools import lru_cache
@lru_cache(maxsize=192)
def stripe(x):
    return np.flatnonzero((xmin<=x+1)&(xmax>=x))
def hits(x,y):
    x,y=float(x),float(y)
    ix=stripe(math.floor(x))
    inside=ix[(xmin[ix]<=x)&(xmax[ix]>=x)&(ymin[ix]<=y)&(ymax[ix]>=y)]
    selected=mesh[inside]
    if v11:selected=np.concatenate([selected,*fixtures(x,y)])
    a,b,c=selected.transpose(1,0,2)
    dx,dy=x-a[:,0],y-a[:,1]
    b=b-a;c=c-a
    det=b[:,0]*c[:,1]-b[:,1]*c[:,0]
    det[np.abs(det)<1.e-10]=np.nan
    u,v=(dx*c[:,1]-dy*c[:,0])/det,(dy*b[:,0]-dx*b[:,1])/det
    z=a[:,2]+u*b[:,2]+v*c[:,2]
    return sorted(set(np.round(z[(u>=-1.e-4)&(v>=-1.e-4)&(u+v<=1.0001)],3).tolist()))
# Check the wide curve up to the join at C and the lower inset glazing.
rim,glazing=np.asarray(plan['bend'])
assert abs(rim[18,0]-S['C'][0])<1e-6 and 1.<rim[18,1]<1.65 and np.allclose(rim[0],[3.9,8.2])
assert np.allclose(np.linalg.norm(glazing-rim,axis=1),3)
for arc in [rim,glazing]:
    dx,dy=np.diff(arc,axis=0).T
    turns=np.diff(np.unwrap(np.arctan2(dy,dx)))
    assert np.max(np.abs(turns))<math.radians(7)
vertices=mesh.reshape(-1,3)
for z,path in [(-5.03,rim),(-.09,rim),(5.,rim),(-4.7,glazing)]:
    xy=vertices[np.isclose(vertices[:,2],z,atol=.0002),:2]
    for p in path[:19]:
        assert np.any((np.abs(xy-p)<.0002).all(axis=1)),(p,z)
print('Lake return: 4 edges through 19 stations each')
flights=plan['stair']
road=np.subtract(S['E'],S['D'])/73
for p,q in flights:assert abs(abs(road@np.subtract(p,q))/3-1)<1e-6
points=[]
for i,(p,q) in enumerate(flights):
    u=np.subtract(q,p)/3
    right=np.array([u[1],-u[0]])
    if i<2:assert right@np.subtract(flights[i+1][0],q)>2
    for j in range(10):
        for t in [-.72,0,.72]:
            points.append((np.array(p)+u*(.15+j*.30)+t*right,(i*10+j+1)/6))
    if i<2:
        for t in np.linspace(0,2.18,7):points.append((q+u*.92+t*right,(i+1)*10/6+.03))
for f in plan['tower']:
    for j in range(15):points.append(([f['x'],f['y']+f['dir']*(j+.5)*f['run']/15], 5+f['lo']+(j+1)*(f['hi']-f['lo'])/15))
fail=[]
for p,h in points:
    z=hits(*p)
    if not any(abs(d-h)<.08 for d in z) or any(.1<d-h<1.99 for d in z):
        fail.append((list(map(float,np.round(p,2))),round(h,3),[round(d,2) for d in z if h-.25<d<h+2.1]))
print(len(points),'stair samples;',len(fail),'off tolerance')
for q in fail[:10]:print(q)
assert not fail

# Photo-fit checks. Rows are recorded in the 2F local plan (metres).
metrics=plan['metrics']
for b,y in zip(plan['wash'],[10.98,12.56]):
    assert abs(b['right']-y)<.001 and abs(b['center']+b['length']/2-y)<.001
end=metrics['endWall']
assert metrics['stallSigns'][0]['name']=='潮汕自助炒粉王'
assert abs(metrics['line'][0][0]-end['wall'])<.3
assert len(metrics['roundTables'])==1 and metrics['roundTables'][0][1]<end['beds'][1][1]
for x,y,w,d in end['endTables']:
    assert any(abs(z-.827)<.003 for z in hits(*(np.array(metrics['origin'])+[x,y])))
for x,y,w,d in end['beds']:
    assert any(abs(z-.958)<.004 for z in hits(*(np.array(metrics['origin'])+[x,y])))
assert len(metrics['windowPoints'])==metrics['windowSeats']
assert len(metrics['stallSigns'])==18 and sum(m['size'] for m in metrics['stallSigns'])==46
for m in metrics['stallSigns']:assert 1.04<m['bay']<1.55
for x,y in metrics['roundTables']:
    x,y=np.array([x,y])+metrics['origin']
    for t in np.arange(12)*math.pi/6:
        z=hits(x+.71*math.cos(t),y+.71*math.sin(t))
        assert any(.8<h<.84 for h in z) and not any(.9<h<2.2 for h in z),(x,y,z)
fit=metrics['fit']
rows=metrics['seatingRows']
print(len(rows),'rows,',sum(r['count'] for r in rows),'modules and',metrics['windowSeats'],'individual counter seats')
for i,r in enumerate(rows):
    x,y=r['x'],r['y']
    assert abs(r['length']-fit['module']*r['count'])<.001
    assert abs(y-fit['main'])-r['length']/2>=fit['aisle']/2-.001, r
    assert abs(x-fit['cross'])-.9>=fit['crossWidth']/2-.001,r
    for a,b in fit['piers']:
        assert math.hypot(max(0,abs(x-a)-.9),max(0,abs(y-b)-r['length']/2))>.373,r
    for other in rows[:i]:
        assert abs(x-other['x'])>1.82 or abs(y-other['y'])>(r['length']+other['length'])/2, (other,r)
# Ray-test the exported room and building, including actual jambs and posts.
offset=np.array(metrics['origin'])
def clearance(name,a,b,level,half,local=True):
    start=np.array(a)+(offset if local else 0)
    end=np.array(b)+(offset if local else 0)
    length=np.linalg.norm(end-start)
    d=(end-start)/length
    side=np.array([d[1],-d[0]])
    tests=[]
    for u in np.linspace(0,length,math.ceil(length/.45)+1):
        for v in [-half,0,half]:
            p=start+d*u+side*v
            zs=hits(*p)
            if not any(abs(z-level)<.064 for z in zs) or any(.10<z-level<2.04 for z in zs):
                tests.append((np.round(p,2).tolist(),[round(z,2) for z in zs if -.2<z-level<2.1]))
    print(name,'samples',3*(math.ceil(length/.45)+1),'issues',len(tests),tests[:5])
    fail.extend(tests)
main,cross=fit['main'],fit['cross']
# Hall axis meets the first doorway at a bend. Test both legs up to and through the turn.
approach=np.array(plan['facade']['entrance']['lanes'][0][0])-offset
clearance('door to gallery',(-26.8,main),(approach[0]-.7,main),.063,1.47)
clearance('turn at glass',(approach[0]-.7,main),approach,.063,1.41)
clearance('end planter to serving aisle',(-26.1,19.99),(-26.1,29.41),.063,.692)
clearance('end window to counters',(-31.04,27.45),(-22.04,27.45),.063,.742)
clearance('counter to windows',(cross,30.83),(cross,5.16),.063,1.49)
clearance('gallery gate',(-23.98,main),(-23.98,14.43),.063,.68)
door=metrics['sideDoor']
a,b=np.asarray(door['path'])[:,:2]
v=np.subtract(door['corner'],door['sideEnd'])[:2]
assert abs(v@(b-a))<1e-6
assert 20<door['angle']<33
assert abs(np.linalg.norm(v)-door['span'])<1e-5
assert np.linalg.norm(v/np.linalg.norm(v)-(rim[1]-rim[0])/np.linalg.norm(rim[1]-rim[0]))<.025
clearance('oblique side entry',a,b,.063,.8,False)
clearance('across gallery',(-1,10.38),(3.69,10.38),.063,.45,False)
# Sample across the former facade and both sides of the step seam.
assert abs(plan['wash'][0]['right']-rim[0,1]-2.78)<.001
clearance('recessed lake entrance',(-5,8.54),(-5,12.28),-4.7,.68,False)
radial=(glazing[0]-rim[0])/3
for t in np.linspace(.23,2.79,19):
    for side in [-.028,.028]:
        spot=rim[0]+radial*t+side*np.array([-radial[1],radial[0]])
        levels=hits(*spot)
        assert any(abs(z+4.7)<.015 for z in levels),(spot,levels)
        assert not any(-4.59<z<-2.61 for z in levels),(spot,levels)
clearance('right entry',glazing[36],(glazing[36,0],14.22),-4.7,.6,False)
shop=plan['facade']['lakeShop']
assert np.allclose(shop['jamb'][:2],glazing[38])
assert .27<math.dist(shop['jamb'],shop['corner'])<.34
assert all(q[0]>glazing[36,0] for q in shop['outline'])
rack=shop['rack']
a,b=np.array(rack['line'])[:,:2]
for t in np.linspace(.01,.99,19):
    levels=hits(*(a+(b-a)*t))
    for i in range(rack['tiers']+1):
        assert any(abs(h+4.7-.158-i*.32)<.003 for h in levels), (t,i,levels)
clearance('rack aisle',*[p[:2] for p in rack['aisle']],-4.7,.42,False)
assert shop['threshold'][0]>glazing[36,0]
clearance('right turn',glazing[36]+[0,.25],shop['approach'][:2],-4.7,.58,False)
clearance('shop',shop['approach'][:2],shop['inside'][:2],-4.7,.39,False)
for i,ad in enumerate(plan['facade']['posterRows']):
    assert (i<3)==(ad['c']<0)
    assert .20<abs(ad['c'])<.92
    if i%3:
        prev=plan['facade']['posterRows'][i-1]
        assert .85<math.hypot(ad['x']-prev['x'],ad['y']-prev['y'])<.9
clearance('lower lake door',(-5,11.44),(-5,17.54),-4.68,.74,False)
clearance('lower side opening',(-5.5,14.24),(47,14.24),-4.68,.58,False)
for Z,bay in zip([-4.7,0],plan['wash']):
    y=bay['right']
    if Z==0:
        clearance('upper wash to WC',(-15.59,y-.89),(-15.59,y+1.16),Z,.45,False)
    else:
        X,T,Y,R=[bay[k] for k in ('face','turn','pass','split')]
        assert T<X and y<Y<R
        clearance('basin to passage',(X+1.48,y-1.68),(X+1.48,Y),Z,.43,False)
        clearance('common WC entrance',(X+1.48,Y),(T,Y),Z,.49,False)
        for label,delta in [('left',-2.11),('right',2.11)]:
            clearance('WC '+label,(T,Y),(T,Y+delta),Z,.43,False)
        assert all(any(abs(z-Z-2.31)<.005 for z in hits(T,v)) for v in (y,R))
    for t in np.linspace(bay['left']+.04,y-.04,16):
        z=hits(bay.get("face",-16.79)+.60,t)
        assert any(.79<h-Z<.84 for h in z) and not any(.91<h-Z<2 for h in z),(Z,t,z)
assert not fail


# The glazing stays on its track. The projecting parapet has variable curvature.
facade=plan['facade']
center=np.asarray(facade['center'])
bow=rim[round(facade['circle']*80):math.floor(facade['joint']*80)+1]
assert np.allclose(np.linalg.norm(bow-center,axis=1),facade['radius'],atol=.0001)
entry=facade['entrance']
center=np.array(entry['center'])
left,right=np.asarray(entry['stair'])
assert np.allclose(right,S['D']) and abs(math.dist(left,right)-5.15)<1e-5
assert np.allclose(entry['meeting'],(left+entry['heel'])/2)
axis=np.array([math.cos(entry['bearing']),math.sin(entry['bearing'])])
doorCenter=np.array([entry['X'],entry['mid']])
bend=np.array(metrics['line'][13])+offset
assert np.allclose(entry['turn'],bend)
assert np.allclose((doorCenter-bend)/np.linalg.norm(doorCenter-bend),axis)
print('Door axis through counter bend',bend,'eave at tower midpoint',entry['meeting'])
normal=np.array([road[1],-road[0]])
assert np.allclose((right-left)/5.15,road)
for xy in (left,right,*plan['headOutline'][2:]):
    assert abs(np.subtract(xy,S['D'])@normal)<1e-6
portal=np.array(entry['portal'])
assert np.allclose(portal[0],entry['heel']) and np.allclose(portal[1],left)
assert np.allclose(portal.mean(axis=0),entry['meeting'])
assert abs((left-portal[0])@road)<1e-7
lateral=np.array([-axis[1],axis[0]])
# User's markings on the 698 px wide front elevation. Test in the
# original camera so moving the viewpoint cannot stand in for geometry.
def front_x(p,z):
    dx,dy=p-[98.87,7.85]
    a,b=np.radians([-71.9,-3.32])
    d=(dx*np.sin(a)+dy*np.cos(a))*np.cos(b)-(z-1.51)*np.sin(b)
    return 349+698*44.55/36*(dx*np.cos(a)-dy*np.sin(a))/d
letters=[front_x(np.array(p),4.65) for p in entry['letters']]
assert np.allclose(letters,[307,417],atol=3),letters
for z,ends in [(2.465,portal),(3.84,(left,right))]:
    layer=vertices[np.isclose(vertices[:,2],z,atol=.0001),:2]
    for xy in ends:
        assert np.linalg.norm(layer-xy,axis=1).min()<.0001,(z,xy)
print('Door and lintel under the fascia joint. Fixed return follows D-E.')
assert np.allclose(entry['rim'][-1],entry['meeting'])
edge=np.asarray(facade['edge'])
assert np.allclose(edge[480],entry['rim'][12])
segments=np.diff(edge,axis=0)
length=np.linalg.norm(segments,axis=1)
turn=np.diff(np.unwrap(np.arctan2(segments[:,1],segments[:,0])))
k=2*turn/(length[1:]+length[:-1])
assert np.all(length>.06) and np.all(turn>0)
assert np.max(np.degrees(turn))<1 and np.max(np.abs(np.diff(k)))<.004
assert k[108:].max()<1/20 and np.max(abs(np.diff(k[108:])))<.001
# The actual deck vertices and fascia toe must follow every station.
for z in [5.,4.11]:
    layer=vertices[np.isclose(vertices[:,2],z,atol=.0001),:2]
    for p in edge[18:]:
        assert np.any((np.abs(layer-p)<.0001).all(axis=1)),(z,p)
print('Lake to tower:',len(edge),'stations, min radius after C',round(1/k[108:].max(),2),'m, max turn',round(np.max(np.degrees(turn)),3),'deg')
for a,b in entry['walk']:
    assert np.allclose((np.array(b)-a)/22.8,axis)
curve=np.array(facade['glass'])
assert np.allclose(np.linalg.norm(curve-center,axis=1),entry['R'],atol=.0001)
directions=np.diff(curve,axis=0)
angles=np.unwrap(np.arctan2(directions[:,1],directions[:,0]))
assert np.allclose(np.diff(angles),.57/entry['R'],atol=.0001)
first=round((entry['l']+9.12)/.57)
leaves=curve[first:first+15]
jambs=[front_x(p,1.3) for p in leaves[[0,-1]]]
assert np.allclose(jambs,[267,444],atol=9),jambs
print('Front elevation, sign and door',letters,jambs)
if v11:
    # Lake-side bronze letters are relief geometry. Keep the tiled band
    # above the two recessed tea restaurant boards free of decal lettering.
    decals=np.fromfile(src/'signs.bin',np.float32).reshape(-1,6,10)[:,:,:3].mean(axis=1)
    on_band=(decals[:,2]>-1.1)&(decals[:,2]<-.09)
    duplicates=decals[on_band & (np.linalg.norm(decals[:,:2]-rim[36],axis=1)<3.5)]
    assert not len(duplicates),('Extra lake sign decals',duplicates)
assert abs(entry['aisleY']-main-offset[1])<.0001
for xy in leaves[[0,7,14]]:
    assert any(abs(z-3.252)<.002 for z in hits(*xy)),xy
for start,end in entry['lanes']:
    clearance('curved entrance',start,end,.063,1.41,False)
# The letter centres define the true elevation even on a curved eave.
W,E=np.asarray(entry['letters'])
T=(E-W)/np.linalg.norm(E-W)
L,P=np.asarray(entry['pillars'])
half=(P-(W+E)/2)@T
assert half>0 and np.linalg.norm(P-2*half*T-L)<.001
assert abs((front_x(L,2)+front_x(P,2))/2-np.mean(letters))<1
print('Column offsets from sign centre (m)', (np.array([L,P])-(W+E)/2)@T)
# Clear both tiled columns. On the right, the three boards run from
# the red border diagonally towards the plaza, inside the stair-side post.
radial=(P-center)/np.linalg.norm(P-center)
along=np.array([-radial[1],radial[0]])
right_feet=[]
for i,ad in enumerate(facade['posterRows']):
    at=np.array([ad['x'],ad['y']])
    along_board=np.array([ad['c'],ad['s']])
    across_board=np.array([-ad['s'],ad['c']])
    delta=(L if i<3 else P)-at
    u,v=delta@along_board,delta@across_board
    assert np.hypot(max(0,abs(u)-.45),max(0,abs(v)-.37))>.426
    if i>=3:
        assert delta@along>0 and along_board@radial>.8 and along_board@along>.4
        for dx in [-.39,.39]:
            for dy in [-.312,.312]:
                right_feet.append(at+dx*along_board+dy*across_board)
depths=np.linalg.norm(right_feet-center,axis=1)-entry['R']
assert 3.016<min(depths)<3.12 and max(depths)>entry['post'][1]
assert min((right_feet-doorCenter)@lateral)>3.58
print('Right poster feet clear of threshold and entrance lanes:',len(right_feet))
for i,p in enumerate(entry['pillars']):
    h=4.03
    d=np.array(p)-edge[:-1]
    fraction=np.clip((d*segments).sum(axis=1)/length**2,0,1)
    lip=np.linalg.norm(d-segments*fraction[:,None],axis=1).min()
    assert .03<lip-.426<.085,(p,lip)
    print('Door post',i+1,'outer ring to edge',round(lip-.426,3))
    for a in np.arange(24)*np.pi/12:
        spot=p+.384*np.array([np.cos(a),np.sin(a)])
        assert any(abs(v-h)<.0011 for v in hits(*spot)),(i,spot,hits(*spot))
    assert not np.any((np.linalg.norm(vertices[:,:2]-p,axis=1)<.39)&(vertices[:,2]>h+.002)&(vertices[:,2]<4.12))
assert not fail
# Check that the awning never folds through the glazing at either bend.
awning=np.array(facade['awning'])
for (a,b),(c,d) in zip(awning,awning[1:]):
    edge=c-a
    for x,y in [(a,b),(c,d)]:
        delta=y-x
        assert (delta[0]*edge[1]-delta[1]*edge[0])/np.linalg.norm(edge)>3.65
    for u in np.linspace(.01,.99,11):
        inner=a+u*(c-a)
        outer=b+u*(d-b)
        for t in [.12,.5,.96]:
            xy=inner+t*(outer-inner)
            arch=np.interp(t,np.linspace(0,1,9),.245*np.sin(np.linspace(0,math.pi,9)))
            assert any(abs(z-(8.57-.38*t+arch))<.004 for z in hits(*xy)),(xy,hits(*xy))
for u in [.002,.998]:
    xy=awning[2,0]*(1-u)+awning[2,1]*u
    assert any(8.17<z<8.61 for z in hits(*xy))
# At the skew wall the final rib is slightly longer than the normal width.
glassRun=awning[-1,0]-awning[-2,0]
normal=np.array([glassRun[1],-glassRun[0]])/np.linalg.norm(glassRun)
assert math.isclose((awning[-1,1]-awning[-1,0])@normal,3.99)
deck=facade['returns']['deck']
a,b,c,d=np.array(deck['outline'])
assert np.allclose(a,awning[-1,1]) and np.allclose(b,plan['upper'][4])
lead=awning[-2,1]-a
assert np.allclose((d-a)/math.dist(d,a),lead/np.linalg.norm(lead))
for t in [.04,.26,.54,.82,.96]:
    for x in [.02,.32,.71,.96]:
        f=a+t*(d-a)
        g=b+t*(c-b)
        levels=hits(*(f+x*(g-f)))
        assert any(abs(z-8.15)<.003 for z in levels)
        assert any(abs(z-5.04)<.003 for z in levels),(t,x,levels)
p,q=np.array(deck['bench'])
assert abs((p-q)@(b-a))<.001
for t,z0 in [(.20,5.909),(.55,6.259),(.83,6.259)]:
    levels=hits(*(p+t*(q-p)))
    assert any(abs(v-z0)<.003 for v in levels),(t,levels)
print('Flat return roof meets the glass canopy and tower, tray line faces the door')
start,end=np.array(entry['walk']).mean(axis=0)
clearance('arrival from plaza',start,end,.038,3.17,False)
assert not fail
head=np.array(plan['headOutline'])
along=head[1]-head[0]
assert abs(along@road/np.linalg.norm(along)-1)<1e-6
assert np.allclose(head[0]-head[1],head[3]-head[2])
# Walk in under the fascia joint and bear left towards the first run.
midway=portal.mean(axis=0)
# The two projecting hoods are on the short, plaza-facing return.
# Cast vertical probes across both half-ellipses, including near the tips.
acrossTower=(portal[1]-portal[0])/np.linalg.norm(portal[1]-portal[0])
for u in np.linspace(-1.08,1.08,11):
    reach=.71*math.sqrt(1.18**2-u**2)
    for d in [.22*reach,.94*reach]:
        zs=hits(*(midway+acrossTower*u-road*d))
        for h in (11.82,12.125,13.89,14.195):
            assert any(abs(z-h)<.002 for z in zs),(u,d,zs)
    assert not any(11.3<z<14.3 for z in hits(*(midway+acrossTower*u-road*(reach+.14))))
assert not any(11.3<z<14.3 for z in hits(*((left+right)/2+normal*.53)))
print('Twin projecting hoods on the plaza return verified')
# Dark post behind the menu stand, extending to the underside of the sign.
for u in [1.82,2.17,2.46]:
    assert any(abs(v-2.465)<.001 for v in hits(*(midway+acrossTower*u+.27*road)))
access=[midway-2*road,midway,midway+2.57*road,.5*(head[0]+head[3]),flights[0][0]+np.array([.35,-.35])]
for p,q in zip(access,access[1:]):clearance('stair portal',p,q,.047,.49,False)
assert not fail
assert np.allclose(head[3],right) and abs(along@(head[3]-head[0]))<1e-6
for p in [*head,head.mean(axis=0)]:
    assert max(hits(*p))>14.3
assert max(hits(46.2,41.92))<11
# The cutout only affects level three. Check the actual roof faces, including
# the former vent position and the smaller step at the tip of the west wing.
upper=np.asarray(plan['upper'])
assert np.allclose(upper[-1],S['B'])
for xy in [(14,55),(17.92,58),(20,74),(25,63),(28,55),(31,56),(34,59),(15,81),(0,88.4)]:
    levels=hits(*xy)
    assert abs(max(levels)-5.011)<.004,(xy,levels)
for xy in [(3,79),(10,56),(20,50),(32,48),(-7.5,89)]:
    assert any(abs(z-10.13)<.003 for z in hits(*xy)),(xy,hits(*xy))
# Exclude the surrounding walls/parapets by a margin on each side.
vx,vy,vz=vertices.T
stray=(vy>53)&(vz>5.95)&(vx>14)&(vx<30)&(vx+vy<98.2)
# Tree crowns can overhang the street edge. Only ignore their named meshes.
tags=json.loads((src/'parts.json').read_text('utf8'))['building']
for (start,name),(stop,_) in zip(tags,tags[1:]):
    if name.startswith('乔木'):
        stray[3*start:3*stop]=False
assert not np.any(stray),vertices[stray][:10]
print('Roof notch and retained third floor: 14 heights checked, clear above lower roof')
# Three routes from the final flight. Widths below are half-widths.
def walk(name,points,half=.45):
 for a,b in zip(points,points[1:]):clearance(name,a,b,5.042,half,False)
route=facade['hallRoute']
walk('top',[[54.42,40.77],[51.92,38.22],route['approach'],route['threshold']])
walk('hall entry and bend',route['walk'],.76)
F=np.subtract(route['threshold'],route['approach'])
F=F/np.linalg.norm(F)
R=np.array([F[1],-F[0]])
assert min((np.array(route['tea'])-route['threshold'])@R)>3
cross=np.array([route['corner'],route['end']])-route['threshold']
assert min(cross@R)<0<max(cross@R) and min(cross@F)>9
walk('five counters',[route['threshold'],route['threshold']+9.6*F])
shops=route['shops']
assert [v[2] for v in shops]==['粉面','黑金卤肉饭','炊班主蒸菜','第9味大骨汤馄饨','悦轻荷自选轻餐']
tangent=cross[1]-cross[0]
assert shops[0][0]==0 and np.isclose(shops[-1][1],np.linalg.norm(tangent))
tangent/=np.linalg.norm(tangent)
for i,(l,r,label,kind) in enumerate(shops):
    assert r-l>2 and (not i or l==shops[i-1][1])
    mid=np.array(route['corner'])+(l+r)/2*tangent
    assert any(abs(h-5.987)<.003 for h in hits(*mid)),label
# Round the closed short return and approach between the belt and register.
walk('order counter',[route['walk'][1],route['threshold']+2*R+5.56*F,route['queue']],.39)
assert any(abs(h-6.052)<.003 for h in hits(*route['order']))
if v11:
    fittings=json.loads((src/'instances.json').read_text('utf8'))
    desks=[(p,a) for k,p,a,*_ in fittings if k=='third']
    assert all(np.isclose(a,np.pi/2) for p,a in desks)
    assert len(desks)==33 and sum(p[0]>40 for p,a in desks)==5
    # Include loose chairs in the round seat's envelope. Compute distance
    # in the facing booth's local axes so the turn does not shrink the gap.
    def seat_gap(p,q,a):
        x,y=p[0]-q[0],p[1]-q[1]
        c,s=math.cos(a),math.sin(a)
        dx=max(0,abs(x*c+y*s)-1.082)
        dy=max(0,abs(y*c-x*s)-.733)
        return math.hypot(dx,dy)-1.34
    booths=[(p,a) for k,p,a,*_ in fittings if k=='booth' and p[2]<-4]
    gaps=[min(seat_gap(p,q,b) for q,b in booths) for k,p,*_ in fittings if k=='arc']
    assert len(gaps)==3 and min(gaps)>1.4,gaps
    assert any(k=='till' and math.dist(p[:2],route['order']+.482*R)<.03 for k,p,*_ in fittings)
print('3F: order counter on left face of tea island, five stalls across entrance')
# The aisle now continues straight into the recess behind the roast fascia.
bay=facade['returns']['inside']
a,b,c,bevel,jamb,d=np.array(bay['outline'])
assert c[1]==bevel[1]>jamb[1]>d[1] and c[1]-d[1]>1.4
assert c[0]<bevel[0]<jamb[0]==d[0]==a[0] and d[1]==route['corner'][1]
for X,Y in (c+[1,0],d+[1,0]):
    assert any(abs(z-5.987)<.006 for z in hits(X,Y))
p,q=np.array(bay['bench'])
assert b[0]<a[0]-4.5 and np.isclose(a[0],bay['roast'][0])
assert q[0]<p[0]<a[0] and abs(q[0]-b[0])<.002 and np.isclose(q[1],p[1])
assert 0<p[1]-a[1]<.68 and p[1]<bay['door'][1]<d[1]
for t in np.linspace(.05,.96,18):
    assert any(abs(z-5.949)<.004 for z in hits(*(p+t*(q-p))))
assert not any(6.03<z<6.39 for z in hits(*q))
walk('aisle',[[39.58,39.34],[39.18,39.61],[-3.86,39.61],[-11.9,39.61]],.88)
walk('washroom door',[[-11.9,39.61],[-12.17,40.39],bay['door'],[-13.84,40.39]],.36)
walk('tray deck',[deck['exit'],[50.49,36.71],[51.33,35.32],[53.42,33.27]],.57)
walk('terrace',[[49.67,34.38],[50.22,33.92],[47,30.095],[44.04,28.16],[24.33,26.95],[10.98,26.11],[6.89,26.94],[6.89,38.77]])
walk('westExit',[[-5,39.71],[-5,26.89],[-8.97,26.8],[-12.67,26.81],[-12.92,12.68],[-13.58,9.5],[-13.51,6.45]])
walk('cross',[[-8.96,26.8],[5.46,26.8]])
assert not fail
# Distinct bowl bottoms in the final landing, with light entering through the wall.
for basin in facade['basins']:
    assert any(abs(h-5.747)<.002 for h in hits(*basin)),basin
assert len(facade['basins'])==5
# A real passage through each basin gallery, including the common wall line.
for i,(Z,bay) in enumerate(zip([-4.7,0],plan['wash'])):
    y=bay['right']
    jamb=-8.415 if i else -6.571
    if i:assert any(abs(z-Z-2.311)<.003 for z in hits(-15.81,y))
    assert any(abs(z-Z-.83)<.002 for z in hits(bay.get("face",-16.79)+.60,y-.001))
    assert not any(abs(z-Z-.83)<.002 for z in hits(bay.get("face",-16.79)+.60,y+.03))
    assert any(2.35<z-Z<3 for z in hits(jamb,y))
for p in metrics['windowPoints']:
    assert min(math.dist(p,c) for c in metrics['piers'])>.66
    for row in metrics['seatingRows']:
        assert math.hypot(max(0,abs(p[0]-row['x'])-.91),max(0,abs(p[1]-row['y'])-row['length']/2))>.45
# Cabinet clears the jamb. Verify the flue against the facade and the actual cabinet.
grill=metrics['barbecue']
x,y,angle,width,depth=grill['freezer']
normal=np.array([math.cos(angle),math.sin(angle)])
tangent=np.array([-normal[1],normal[0]])
assert (np.array([x,y])-grill['jamb'])@tangent>width/2+.2
for edge in [-1,1]:
    back=np.array([x,y])+offset+normal*depth/2+edge*tangent*width/2
    assert .065<entry['R']-math.dist(center,back)<.15
vent,tip=np.asarray([grill['port'],grill['tip']])+offset
assert abs(math.dist(vent,center)-entry['R'])<.001 and math.dist(tip,vent)>.4
pipe=np.array(grill['pipe'])
assert np.allclose(pipe[-1,:2]+offset,tip)
store=np.asarray(metrics['store'])
for (a,b),angle in zip([(store[0],store[-1]),metrics['lockers']],metrics['angles']):
    assert abs(math.degrees(math.atan2(a[1]-b[1],b[0]-a[0]))-angle)<.001
v=store[1]-store[0]
assert max((pipe[:,:2]-store[0])@v/np.linalg.norm(v))<-.16
assert max(h for h in hits(x+offset[0],y+offset[1]) if h<2.18)<2.12
for q in [pipe[12],pipe[19],pipe[25]]:
    h=hits(*(q[:2]+offset))
    assert any(abs(z-2.494)<.003 for z in h)
# Sample the flared flights and intermediate landings at each side
# and in the centre. Section data runs downhill from the upper plaza.
sections=np.array(facade['site']['sections'])[:,:,:2]
widths=np.linalg.norm(sections[:,1]-sections[:,0],axis=1)
assert 7.2<widths[0]<7.4 and 17.7<widths[-1]<18.5 and np.all(np.diff(widths)>0)
origin=np.array(facade['site']['origin'])[:2]
across=np.array(facade['site']['across'])[:2]-origin
down=np.array([across[1],-across[0]])
skew=np.arctan2((sections[:,1]-sections[:,0])@down,(sections[:,1]-sections[:,0])@across)
assert 7<np.degrees(skew[0])<8 and 10<np.degrees(skew[-1])<12
assert np.all(np.diff(skew)>-1.e-4)
move=np.array(facade['site']['move'])
assert abs(np.linalg.norm(move)-5)<.00001 and move[1]<0
direction=sections[-1].mean(0)-sections[0].mean(0)
translation=across*move[0]-down*move[1]
assert np.allclose(translation,direction/np.linalg.norm(direction)*5,atol=.0001)
original=[[[64.362918,7.704294],[70.89604,4.514532]],[[53.973638,-1.345619],[69.7054,-10.251621]]]
assert np.allclose(sections[[0,-1]]-translation-across*facade["site"]["acrossShift"],original,atol=.00002)
assert -3.2<facade['site']['acrossShift']<-2
print('Fan translation: downhill',translation,'across',facade['site']['acrossShift'])
# The plaza is flush all the way to the stair, with no risers in the
# extension. Test both the threshold and the first drop below it.
for t in np.linspace(.07,.93,9):
    stair_edge=sections[0,0]*(1-t)+sections[0,1]*t
    for retreat in [.01,.35,1.1,2.2,3.4,4.5,5.6,6.7]:
        zs=hits(*(stair_edge-down*retreat))
        assert any(abs(z)<.008 for z in zs) and not any(.05<z<2 for z in zs),(t,retreat,zs)
assert np.all(np.diff(sections@down,axis=0)>0)
print('Fan widths',np.round(widths[[0,-1]],2),'final skew',round(np.degrees(skew[-1]),2))
def stair_row(v,h):
    i=(v/-14.89)*(len(sections)-1)
    j=min(len(sections)-2,int(i))
    a,b=sections[j]+(sections[j+1]-sections[j])*(i-j)
    for t in [.057,.25,.5,.75,.943]:
        point=a+(b-a)*t
        heights=hits(*point)
        assert any(abs(z-h)<.008 for z in heights) and not any(.08<z-h<2 for z in heights),(point,h,heights)
for flight in range(3):
    for j in range(11):
        stair_row(-14.89+flight*5.63+(j+.5)*.33,-5+(flight*11+j+1)*5/33)
    if flight<2:
        for d in (.08,.5,1,1.5,1.92):
            stair_row(-11.26+flight*5.63+d,-5+5*(flight+1)/3)
# The former entrance must have full-height glazing. Match the actual
# two-triangle panes rather than testing for furniture at arbitrary offsets.
for j in range(16,24,2):
    a,b=(rim+(glazing-rim)*(2.984/3))[[j,j+2]]
    tri=mesh[stripe(math.floor((a[0]+b[0])/2))]
    corners=np.array([[*p,z] for p in (a,b) for z in (-3.65,-1.86)])
    near=np.linalg.norm(tri[:,:,None,:]-corners,axis=-1)<.0001
    panes=near[near.any(axis=2).all(axis=1)]
    assert len(panes)==2 and panes.any(axis=(0,1)).all(),j
for t in [.092,.222,.267]:
    tableTrack=rim+(glazing-rim)*4.415/3
    p=[np.interp(t*80,np.arange(81),col) for col in tableTrack.T]
    assert any(abs(z+(3.934 if v11 else 3.932))<.002 for z in hits(*p)),p
# Follow the worktop across both elbows to the last centimetre by the glass.
gx,gy=glazing[facade['serviceBay']]
assert gx>48 and 6<gy<8
service=[[-6.4,27.55],[35.72,27.55],[gx-.72,15.75],[gx,14.03],[gx,gy+.01]]
for p,q in zip(service,service[1:]):
    for pos in np.linspace(p,q,math.ceil(math.dist(p,q)/.28)+1):
        assert any(abs(z+3.754)<.002 for z in hits(*pos)),pos
# The upper window table sits on the dining slab, away from the return bins.
for x in [50.53,51.39]:
    for y in [7.63,8.19]:
        zs=hits(x,y)
        assert all(any(abs(z-h)<.002 for z in zs) for h in (.063,.825)),(x,y,zs)
        assert not any(.85<z<1.7 for z in zs),(x,y,zs)
for i in [18]:
    point=glazing[i*2]
    tangent=glazing[i*2+1]-glazing[i*2-1]
    normal=np.array([-tangent[1],tangent[0]])/np.linalg.norm(tangent)
    clearance('shop side entry',point-2.84*normal,point+2.1*normal,-4.7,.81,False)
assert not fail
for name in ('leftAisle','rightAisle'):
    path=metrics[name]
    for p,q in zip(path,path[1:]):clearance(name,p,q,.063,.525,False)
assert not fail
print('215 exterior stair and landing points sampled. Door, cabinet, flue, wash returns, main radius and stair head verified')

# The street trough sits crosswise between the downspout and the window.
sink=facade['sink']
s,t=np.array(sink['ends'])
axis=(t-s)/sink['len']
assert sink['len']/sink['taps']>.35
assert abs(np.linalg.norm(axis)-1)<1e-6
assert abs(axis@np.diff(sink['tangent'],axis=0)[0])<1e-7
assert abs(math.dist(t,sink['anchor'])-.156)<.002
assert np.allclose(sink['column'],entry['pillars'][0])
assert 1.16<math.dist(t,sink['jamb'])<1.22
for part,radius in [('column',.423),('pipe',.065)]:
    delta=np.array(sink[part])-s
    lateral_offset=abs(delta@np.array([-axis[1],axis[0]]))
    if part=='column':
        assert abs(delta@axis+.484)<.002 and .28<lateral_offset<.30
    # The downpipe is now opposite the end plate, not the long side.
    assert math.hypot(max(0,-delta@axis),max(0,lateral_offset-.30))>radius
assert math.dist(sink['pipe'],sink['column'])>.49
assert np.min(np.linalg.norm(np.array(sink['outline'])-center,axis=1))>entry['R']+.064
print("Street basin end to jamb",round(math.dist(t,sink['jamb']),3))
for r in np.linspace(.01,.99,10):
    p=s+(t-s)*r
    z=hits(*p)
    assert any(abs(h-.673)<.001 for h in z),(p,z)
clearance('street basin standing room',*sink['access'],0,.295,False)
assert not fail

# Sample the sloped carriageway, the diagonal stone steps and both of
# their landings against the exported triangles, including foliage.
site=facade['site']
o=np.array(site['origin'])[:2]
wide=np.array(site['across'])[:2]-o
up=np.array(site['along'])[:2]-o
def station(x,v):return o+x*wide+v*up
def sample(p,h,tol=.024,head=2.08):
    heights=hits(*p)
    if not any(abs(z-h)<tol for z in heights) or any(h+.062<z<h+head for z in heights):
        fail.append((np.round(p,3).tolist(),round(h,3),[round(z,3) for z in heights if z>h-.8]))
base,crest=np.array(site['steps'])
for j in range(site['n']):
    for t in (.08,.51,.92):
        p=base+(crest-base)*(j+t)/site['n']
        for d in [-.74,0,.74]:
            sample(p[:2]+d*(.6*wide+.8*up),base[2]+(j+1)*site['rise'])
for d in [-.64,0,.64]:
    for t in np.linspace(.025,.975,8):
        sample((crest[:2]+d*(.6*wide+.8*up))*(1-t)+station(10.32+site["shift"]+d*1.22,0)*t,0)
for j in range(24):
    sample(station(10.32+site["shift"]-j*.42,1.1),0)
lane=np.array(site['lanes'])
# Register the sloping strip to the centreline, then probe the actual mesh
# either side of it. The flight threshold must stay at the same station.
stations=(lane[:,:2]-o)@up
assert np.allclose(lane[[0,-1],2],[-5,0])
assert np.allclose(lane[2,:2],station(15.37+site["shift"]+site['width']/2,-4.3))
for y in np.linspace(stations[0]+.2,stations[-1]-.2,65):
    x=site["curb0"]+site["slope"]*y
    grade=np.interp(y,stations,lane[:,2])
    for d in [.55,site['width']/2,site['width']-.55]:
        sample(station(x+d,y),grade,head=2.65)
for t in np.linspace(.04,1,11):
    sample(station(14.54+site["shift"]+.83*t,-4.3),base[2],tol=.041)
for t in np.linspace(0,1,17):
    sample(station(8.5-7*t,13.2),0)
    for v in [4.51,4.86,5.33,5.94,6.7]:
        sample(station(-5+18*t,v),0)
print('Hillside: 108 step points, 195 road points, 76 landing and apron points.',len(fail),'issues',fail[:10])
assert not fail

net=site['network']
# Follow the five cross-steps out of the forecourt, then travel along
# the two edges of the pedestrian strip between the trees and the kerb.
street=net['streetAccess']
def streetXY(t,d):
    return np.array(S['roadStart'])+t*road+d*np.array([road[1],-road[0]])
assert np.isclose(street['inner']+street['count']*street['run'],street['landing'])
assert street['far']<street['near']<street['front'] and street['landing']<street['outer']
# The menu board is at the outer door leaf. Keep the forecourt flush
# right up to the foot of the flight and the parked vehicles off the wall.
assert street['inner']<.5 and street['near']<street['front']-1.75
assert 1.3<street['parking']<street['treeRow']<street['walk']<street['outer']
for t in np.linspace(street['front']+.4,68.7,112):
    sample(streetXY(t,1.12),street['level'])
for t in np.linspace(street['far']+.2,street['near']-.2,9):
    sample(streetXY(t,street['inner']-.28),0)
    for j in range(street['count']):
        sample(streetXY(t,street['inner']+(j+.5)*street['run']),street['level']*(j+1)/street['count'])
    sample(streetXY(t,street['landing']+.12),street['level'])
for t in np.linspace(street['far'],68,125):
    for d in [4.5,5.43]:sample(streetXY(t,d),street['level'],tol=.035)
print('Street steps and sidewalk:',9*(street['count']+2)+250+112,'samples,',len(fail),'issues',fail[:5])
assert not fail
# No breaks at the forks, all endpoints joined except for the four
# streets that run off the edge of the photographed site.
from collections import Counter
routes=[np.array(p) for p in net['paths']]
ends=Counter(tuple(np.round(p,5)) for path in routes for p in path[[0,-1]])
assert sorted(ends.values()).count(1)==5
assert [ends[tuple(np.round(p,5))] for p in net['nodes']]==[4,3,3,3]
n=0
for i,path in enumerate(routes):
    for a,b in zip(path,path[1:]):
        d=b-a
        unit=d[:2]/np.linalg.norm(d[:2])
        # Ramp cross sections are skew relative to the crest.
        side=wide if i==9 else np.array([-unit[1],unit[0]])
        half=.78 if i==7 or 10<=i<len(routes)-1 else 2.35
        for t in np.linspace(.002,.998,2+int(np.linalg.norm(d)/.85)):
            p=a+t*d
            for shift in [-half,0,half]:
                sample(p[:2]+shift*side,p[2],tol=.044,head=2.65)
                n+=1
for t in np.linspace(0,1,42):
    a,b=np.array(net['apron'])
    for f in [.08,.5,.92]:
        p,q=(1-f)*a+f*b
        sample(((1-t)*p+t*q)[:2],0,tol=.06)
        n+=1
print('Roads and plaza:',n,'samples,',len(fail),'issues',fail[:8])
assert not fail

# Check the geometry itself against hand-picked landmarks in the 910 x 682
# interior reference. These are residuals from a single fitted view, not
# ground-truth distances or an independent estimate of the module size.
import re
script=(root/'render.py').read_text('utf8')
raw=re.search(r"'match':\(\*shift\(\((.*?)\)\),(.*?)\)",script)
cx,cy,cz,yaw,down,focal=map(float,(','.join(raw.groups())).split(','))
az,el=np.deg2rad([yaw,down])
s,c=np.sin(az),np.cos(az)
projection=np.array([[c,-s,0],[-s*np.sin(el),-c*np.sin(el),-np.cos(el)],[s*np.cos(el),c*np.cos(el),-np.sin(el)]])
feet=np.array([[26,514],[157,502],[212,493],[315,482],[362,476],[444,466],[476,462],[544,455],[576,453],[634,447]])
# Take the centroids of the actual rubber pads on the floor.
tri=pads if v11 else np.fromfile(src/'floor.bin',np.float32).reshape(-1,10)
sel=(abs(tri[:,2]-(.064 if v11 else .066))<.0002)&(np.abs(tri[:,0]-offset[0]-3.625)<.05)&(tri[:,1]-offset[1]>13.86)&(tri[:,1]-offset[1]<20.3)
centers=np.unique(np.round(tri[sel,:3],4),axis=0)-[*offset,.063]
centers=centers[np.argsort(-centers[:,1])]
groups=np.split(centers,np.flatnonzero(np.diff(centers[:,1])<-.1)+1)
assert len(groups)==10,len(groups)
v=(np.array([g.mean(axis=0) for g in groups])-[cx,cy,cz])@projection.T
proj=v[:,:2]/v[:,2:]*focal*910/36+[455,341]
error=np.linalg.norm(proj-feet,axis=1)
print('10 feet, mean/max fitted pixel residual',round(error.mean(),2),round(error.max(),2))
assert error.max()<9
