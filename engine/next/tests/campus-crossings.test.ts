// SPDX-License-Identifier: MIT
// Reproduce on the assembled campus (including the sports grounds, street
// props and original bridge), with the same player motor as the web page.
import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {PerspectiveCamera,Vector3} from 'three'
import {gunzipSync} from 'node:zlib'
import {testSkin} from './skin'
import {contactFrame} from '../src/scramble'
import {MotionPresentation} from '../src/presentation'
import {decodeClips,performer} from '../src/performance'
import {initJoints} from '../src/jolt'
import R from '@dimforge/rapier3d-compat'
import {compile} from '../../src/content/compiler'
import {loadSources} from '../../src/content/load'
import {surfaceFor} from '../../src/content/surface'
import {Ground,delta,dist,off,local,clamp,type Box} from '../src/ground'
import {Game,blank} from '../src/sim'
import {detect} from '../src/traversal'
import type {Controls} from '../src/controls'
import {createLens} from '../src/lens'

await R.init()
const def=compile(loadSources('campus'),'campus'),boxes:Box[]=[]
for(const e of def.entities){
 const b=e.body
 if(b?.mode==='fixed'&&b.shape==='box')boxes.push([e.id,...e.p,...b.size,b.rotation??e.yaw??0])
}
const data=surfaceFor(def)!
const get=(name:string)=>JSON.parse(readFileSync('local/v15/web/'+name+'.json','utf8'))
const trim=get('clearance') as {boxes:Box[],panels:number[][]}
const g=new Ground(data,boxes,get('apron'),false,trim)
after(()=>g.world.free())
const pi=Math.PI
type Start=[number,number,number,number]
const parapet:Start=[554.5,3.505,474,pi]
const deep:Start=[538,4.03,474.3,pi]
const court:Start=[113.7071,.125,497.0071,pi]
const narrow:Start=[-1334.08212,-6.38,-315.22988,-1.664925]
const ledge:Start=[701.5,-.10,489.06999,0]
function arrive([x,y,z,yaw]:Start){
 const s=new Game(g,undefined,undefined,false),p=s.p
 p.x=x;p.z=z;p.yaw=yaw;s.refresh()
 p.y=g.floor(x,z,y+.079,1);p.last=p.point()
 assert(Math.abs(p.y-y)<.015,'unsupported start '+[x,y,z,p.y])
 return s
}
const events=(s:Game)=>s.events.filter(e=>!e.who).map(e=>e.name)
const settled=(s:Game)=>{
 const p=s.p
 assert(!p.climb&&p.grounded&&g.safe(p,1.55))
 assert(Math.abs(p.y-g.floor(p.x,p.z,p.y+.08))<.012)
 assert(!events(s).includes('support.recover'))
}

test('A rail over a stair seam transfers to one tread without sliding across the riser',()=>{
 const stairs:Start[]=[
   [121.18937,.1,502.775,0],[121.84812,.1,502.775,0],[122.50687,.1,502.775,0],
   [121.18937,.1,509.665,pi],[195.02187,.1,502.55,pi],[195.02187,.1,495.81,0],
   [195.94063,.1,502.55,pi],[195.94063,.1,495.81,0],[161.7,.1,507.933,-pi/2],
 ]
 for(const at of stairs){
   const s=arrive(at),p=s.p
   s.step({...blank(),actions:['jump']})
   const t=p.climb
   assert(t?.landing&&t.lateral&&Math.abs(t.lateral)<=.225,'no supported exit '+at)
   const landing=t.landing
   if(at[0]!==161.7){
     assert(t.handline&&Math.abs(t.handline.grade)>.33&&Math.abs(t.handline.grade)<.5)
     assert(Math.abs(t.handline.forward-.125)<.01)
   }
   for(let i=0;i<t.ticks+80&&(p.climb||!p.grounded);i++){
     s.step({...blank(),yaw:t.angle+.9,move:p.descent?1:0,actions:p.climb?.phase==='hang'?['jump']:[]})
     if(p.descent)assert(g.safe(p,1.58))
   }
   settled(s)
   assert(Math.abs(local(landing,t.angle,p).x)<.02&&Math.abs(p.y-landing.y)<.025,'slipped off '+at)
   assert(events(s).includes('vault.clear')&&events(s).includes('land'))
 }
})

test('Zijing north, explicit standing / walking / sprinting jumps pass the lip, release and fall to real ground',()=>{
 for(const where of [parapet,deep])for(const speed of [0,1.49,5.8]){
   const s=arrive(where),p=s.p
   p.vz=-speed;p.speed=speed
   const i={...blank(),move:Number(speed>0),run:speed>2,yaw:pi}
   assert(!detect(g,p,true),'no automatic leap off a bridge')
   s.step({...i,actions:['jump']})
   const t=p.climb
   assert(t?.landing&&t.kind==='vault'&&t.cap&&t.landing.y<t.from.y-1)
   let fall=0
   for(let j=1;j<=t.ticks+100;j++){
     const z=p.z,y=p.y,v=p.vy,wasAir=!p.climb&&!p.grounded
     s.step(blank())
     if(wasAir&&!p.grounded){
       assert(Math.abs(p.vy-v+15.3/60)<1e-6&&p.y<y);fall++
     }
     if(j>t.ticks*.67)assert(p.z<z+.0005,'rewind on release')
   }
   assert(fall>12&&p.z<t.to.z-.18&&p.y<t.edge.y-2)
   assert.deepEqual(events(s),['vault.begin','vault.clear','land'])
   settled(s)
 }
})

test('Actual cap and post colliders leave the gaps usable, but an overhead sign or pillar cannot be traversed',()=>{
 assert.equal(trim.boxes.filter(b=>b[0].includes('.Cap.')).length,208)
 assert.equal(trim.boxes.filter(b=>b[0].includes('.Post.')).length,208)
 for(const [x,y,z] of [[551,3.56,474.09],[555.5,3.475,474.03],[520,5.12,474.45]]){
   const s=arrive([x,y,z,pi])
   assert(!detect(g,s.p,true,'jump'),'blocked at '+x)
 }
 const s=arrive(parapet)
 assert(detect(g,s.p,true,'jump'))
})

test('A canopy above the parcel shop and the east facade leaves no route through the ceiling',()=>{
 for(const at of [[1028.51281,-10.90,496.23812,1.574671],[1029.11549,-10.9,505.44385,-3.137718],[-1017.92,1.85921,-277.96,-pi/2],[687.84213,2.04,584.14882,-.823635]] as Start[]){
   const s=arrive(at),p=s.p
   assert(!detect(g,p,false,'jump'))
   const y=p.y
   s.step({...blank(),actions:['jump']})
   for(let n=0;n<95;n++){
     s.step(blank())
     assert(!p.climb&&p.y-y<(at[0]>1000?.97:.48))
   }
   settled(s)
 }
})

test('Venue geometry resolves the tabletop and display separately, with no broad false top on a sign',()=>{
 const at=(x:number)=>arrive([x,.10,538.73,pi]).p
 const desk=detect(g,at(155),true,'jump')
 assert(desk?.kind==='mount'&&Math.abs(desk.to.y-.9376)<.006)
 assert.equal(detect(g,at(156.19),true,'jump'),undefined)
 const board=arrive([157.42,.10,523.455,-pi/2]).p
 assert.equal(detect(g,board,true,'jump'),undefined)
 assert(Math.abs(g.floor(156.68,523.454,2.6)-2.1854)<.002)
 assert(Math.abs(g.floor(156.84,523.454,2.6)-.9668)<.002)
})

test('Huashan high fence and East approach stone wall distinguish pull-over from standing on top',()=>{
 for(const over of [true,false]){
   const s=arrive(over?narrow:ledge),p=s.p,yaw=p.yaw
   const held={...blank(),move:1,yaw}
   s.step({...held,actions:['jump']})
   const t=p.climb
   assert(t?.kind==='ledge'&&!!t.over===over)
   if(over){
     assert(t.handline&&Math.abs(t.handline.up+.2285)<.001)
     assert(t.handline.forward>.16&&t.handline.forward<.208)
   }else assert(!t.handline)
   for(let i=0;i<t.gripTicks+8;i++)s.step(held)
   assert.equal(t.phase,'hang')
   s.step(held)
   assert.equal(t.phase,'pull')
   for(let i=0;i<t.ticks+60;i++)s.step(blank())
   settled(s)
   assert.deepEqual(events(s),over?['ledge.begin','ledge.hang','vault.clear','land']:['ledge.begin','ledge.hang','ledge.done'])
   if(over)assert(p.x<t.edge.x-.9&&p.y<t.edge.y-1.65)
   else assert(Math.abs(p.y-t.to.y)<.006&&Math.abs(t.to.y-t.edge.y)<.11)
 }
})

test('Letting go preserves a hang. A buffered second jump pulls, while cancel drops on the near side',()=>{
 for(const action of ['cancel','jump','early']){
   const s=arrive(narrow),p=s.p
   s.step({...blank(),actions:['jump']})
   const t=p.climb!
   assert(t.over)
   for(let i=0;i<t.gripTicks;i++)s.step({...blank(),actions:i===t.gripTicks-4&&action==='early'?['jump']:[]})
   const held=p.point()
   if(action!=='early'){
     for(let i=0;i<115;i++)s.step(blank())
     assert.equal(t.phase,'hang')
     assert.deepEqual(p.point(),held)
     s.step({...blank(),actions:[action]})
   }
   for(let i=0;i<190;i++)s.step(blank())
   settled(s)
   assert(events(s).includes(action==='cancel'?'ledge.drop':'vault.clear'))
   if(action==='cancel')assert(dist(p,t.from)<.25&&p.x>t.edge.x)
 }
})

test('The tight East Lab ramp, a thin triangle wall and downhill exit complete without reversing',()=>{
 const points:Start[]=[[776.39055,2.04,548.72015,-3.135648],[28.74493,3.89,-121.402,-1.587462],[554.5,3.505,488,0]]
 for(const point of points){
   const s=arrive(point),p=s.p,i={...blank(),yaw:point[3],move:1,run:true}
   s.step({...i,actions:['jump']})
   const t=p.climb
   assert(t?.kind==='vault',String(point))
   for(let j=0;j<t.ticks;j++){s.step(i);assert(!t.reversing)}
   settled(s);assert(events(s).includes('vault.done'))
 }
})

test('Continuous upward movement clears three rows of the West Stand without a new jump command',()=>{
 const s=arrive([560.22899,6.29,323.21307,-1.565323])
 const leads:number[]=[]
 for(let n=0;n<255&&events(s).filter(e=>e==='mount.done').length<3;n++){
   s.step({...blank(),move:1,yaw:-pi/2})
   if(s.p.climb?.frame===0)leads.push(s.p.climb.lead!)
 }
 assert.deepEqual(leads,[0,1,0])
 settled(s)
 assert.equal(events(s).filter(e=>e==='mount.done').length,3)
 assert(Math.abs(s.p.y-7.37)<.02)
})


test('Seats work from both directions. The higher backrest is the handhold, not a second wall',()=>{
 for(const [fromSeat,start] of [[true,[84.123,.10,536.10059,-1.5716]],[false,[82.6443,.10,536.09946,1.57]]] as [boolean,Start][]){
   const s=arrive(start)
   s.step({...blank(),yaw:s.p.yaw,actions:['jump']})
   const t=s.p.climb
   assert(t?.kind==='vault'&&Math.abs(t.edge.y-.94)<.01)
   assert.equal(t.seatFront!==undefined,fromSeat)
   for(let j=0;j<158&&s.p.climb;j++)s.step(blank())
   assert(fromSeat?s.p.x<82.86:s.p.x>83.91)
   assert(events(s).includes('vault.done'))
   settled(s)
 }
 const s=arrive([-1146.79152,7.16,-451.31775,-1.4832])
 s.step({...blank(),move:1,yaw:s.p.yaw,actions:['jump']})
 assert(s.p.climb?.narrow&&s.p.climb.kind==='mount')
 for(let j=0;j<130&&s.p.climb;j++)s.step(blank())
 assert(Math.abs(s.p.y-7.615)<.01)
 settled(s)
})

test('Drops above the garage steps and gallery rails have a clear descent even with the stick held',()=>{
 for(const start of [[159.6,.1,510.55,pi],[192.7866,5.22,504.005,pi]] as Start[]){
   const s=arrive(start),i={...blank(),move:1,yaw:pi,run:true}
   s.step({...i,actions:['jump']})
   const t=s.p.climb
   assert(t?.landing&&t.to.y-t.landing.y>4)
   for(let j=0;j<195&&(!s.p.grounded||s.p.climb);j++){
     s.step(i)
     if(s.p.descent!==undefined)assert(g.safe(s.p,1.58),'fall crossed a rail')
   }
   assert(events(s).includes('land')&&Math.abs(s.p.y-t.landing.y)<.02)
   settled(s)
 }
})

test('A bevel remains usable along the full approach. Side views avoid trees and return control without a jump cut',t=>{
 let worst=0,closest=10
 for(const x of [701.5,700.5,699.5,701,698.5,686.5,664.5,642.5,632.5,588.27]){
   g.focus([{x,z:485.75}])
   const y=g.floor(x,485.75,4.41,8)
   for(const yaw of [0,-1.57,1.57]){
     const s=arrive([x,y,485.75,0]),p=s.p
     const input={first:false,distance:3.1,yaw,pitch:.184,lastLook:-10,closet:false} as Controls
     const camera=new PerspectiveCamera(50,16/9),update=createLens(camera,input)
     let jumped=false,attached=false
     for(let j=-22;j<292;j++){
       const old=camera.position.clone()
       const jump=!jumped&&p.z>487.46
       if(jump)jumped=true
       if(p.climb)attached=true
       const move=Number(j>=0&&(!attached||p.climb?.phase==='hang'))
       s.step({...blank(),move,run:true,actions:jump?['jump']:[]})
       update(s,1/60);camera.updateMatrixWorld()
       if(j<0)continue
       const shift=camera.position.distanceTo(old)
       worst=Math.max(worst,shift)
       assert(shift<.32,'camera jump '+[x,yaw,j,shift])
       const center=old.set(p.x,p.y+.892,p.z)
       closest=Math.min(closest,camera.position.distanceTo(center))
       center.project(camera)
       assert(Math.abs(center.x)<.88&&Math.abs(center.y)<.88&&Math.abs(center.z)<1)
       if(move)assert(Math.abs(delta(input.yaw-yaw))<.001,'changed held movement')
     }
     assert(events(s).includes('ledge.done'),String(x))
     assert(Math.abs(delta(camera.rotation.y-input.yaw-pi))<.01,'hidden steering offset')
     settled(s)
   }
 }
 assert(closest>1.7)
 t.diagnostic(JSON.stringify({worst,closest}))
})

test('Web run-ups catch a stone wall, hurdle, low rail or iron fence and stay in frame beside trees and lamps',t=>{
 const lanes:[Start,number,string][]=[
   [[701.5,-.255,485.75,0],-pi/2,'ledge.done'],
   [[84.38,.6882,452.83,pi],-pi/2,'vault.clear'],
   [[90.3922,.13,497.555,0],-pi/2,'vault.clear'],
   [[155,.1,542.0935,pi],-pi/2,'mount.done'],
   [[-1414.5,-6.38,-191.09,pi],-pi/2,'vault.clear'],
   [[712.16799,10.1,514.8947,1.57674],0,'vault.clear']
 ]
 for(const [at,offset,expected] of lanes){
   const s=arrive(at),p=s.p,from=p.point(),yaw=at[3]
   const input={first:false,distance:3.1,yaw:yaw+offset,pitch:.184,lastLook:-10,closet:false} as Controls
   const camera=new PerspectiveCamera(50,16/9),update=createLens(camera,input)
   let max=0,least=10,jump=false,route
   for(let j=-22;j<295;j++){
     const old=camera.position.clone()
     const now=!jump&&dist(p,from)>1.71
     if(now)jump=true
     const keys=j>=0&&(!route||p.climb?.phase==='hang')
     s.step({...blank(),yaw,move:+keys,run:true,actions:now?['jump']:[]})
     if(p.climb)route=p.climb
     update(s,1/60);camera.updateMatrixWorld()
     if(j<0)continue
     max=Math.max(max,old.distanceTo(camera.position))
     least=Math.min(least,camera.position.distanceTo(old.set(p.x,p.y+.892,p.z)))
     old.project(camera)
     assert(Math.abs(old.x)<.87&&Math.abs(old.y)<.87&&Math.abs(old.z)<1,'lost the actor at '+at+' frame '+j)
   }
   assert(route?.airStart&&events(s).includes(expected)&&events(s)[0]==='jump',String(at))
   if(expected==='ledge.done')assert(route.edge.y-route.from.y>1.17&&Math.abs(p.y-route.to.y)<.015)
   if(at[0]===84.38||at[0]===155)assert(route.tuck)
   if(at[0]===155)assert(Math.abs(p.y-.938)<.004&&!route.landing)
   if(expected==='vault.clear')assert(route.landing&&events(s).includes('land'))
   if(at[0]<0)assert(route.over&&route.handline&&Math.abs(route.handline.up+.2185)<.003)
   t.diagnostic(JSON.stringify({at,max,least}))
   assert(max<.31&&least>1.70)
   settled(s)
 }
})


test('Public player skin keeps continuous wrists, hips and shoes across the air, contact and landing clocks',async t=>{
 t.mock.method(globalThis,'fetch',async()=>new Response(new Uint8Array(readFileSync('next/data/joints.wasm'))))
 await initJoints()
 const bank=decodeClips(JSON.parse(gunzipSync(readFileSync('next/data/motions.bin')).toString()))
 const routes:[Start,number][]=[
   [[701.5,-.255,485.75,0],1.71],
   [[-1414.5,-6.38,-191.09,pi],1.71],
   [[90.3922,.13,497.555,0],1.71],
   [[84.38,.6882,452.83,pi],1.71],
   [[155,.10,542.0935,pi],1.71],
   [[122.5,.1,502.8,0],0],[[195,.1,495.8,0],0],
   [narrow,0],[parapet,0],[[155,.938,537.915,pi],Infinity]
 ]
 const max=[0,0,0,0,0]
 let grasps=0,count=0,reach=Infinity,palmGap=0
 for(const [start,distance] of routes)for(const phase of [.03,.93]){
   const s=arrive(start),from=s.p.point(),view=new MotionPresentation()
   const {scene,body,anchor,pose,joint,hands}=await testSkin('player',m=>performer(m,bank))
   const hip=scene.getObjectByName('hips')!,v=new Vector3(),palms=hands()
   let jumped=false,caught=false,grip=false,prev:Vector3[]=[]
   for(let j=-12;j<242;j++){
     const jump=!jumped&&j>=0&&dist(from,s.p)>=distance
     if(jump)jumped=true
     const move=j>=0&&j<180&&(distance>0&&!caught||s.p.climb?.phase==='hang')
     view.remember(s)
     s.step({...blank(),move:Number(move),yaw:start[3],run:true,actions:jump?['jump']:[]})
     if(s.p.climb)caught=true
     const o=view.at(s,phase),p=o.p
     const gait=p.grounded&&!p.climb?p.stride:undefined
     const feet:[number,number]=[0,0]
     if(gait)for(const i of [0,1]){
       const q=off(p,p.yaw,i?-.096:.096,.06)
       feet[i]=clamp(g.floor(q.x,q.z,p.y+.22,1)-p.y,-.15,.17)
     }
     anchor.position.set(p.x,p.y,p.z);anchor.rotation.y=p.yaw
     pose({...p,time:o.time,hold:contactFrame(p),dt:1/60,driving:false,steer:0,gait,feet,
       sole:gait?(i,x,z)=>gait.solve(p,g,i,x,z,1):undefined})
     const now=[hip.getWorldPosition(new Vector3()),joint('leftFoot'),joint('rightFoot'),joint('leftHand'),joint('rightHand')]
     for(let i=0;i<prev.length;i++){
       const d=now[i].distanceTo(prev[i])
       max[i]=Math.max(max[i],d)
       assert(d<(i?.227:.174),'joint pop '+JSON.stringify({start,phase,j,i,d}))
     }
     prev=now
     if(start[0]===701.5&&p.climb?.kind==='ledge'&&p.vault>=.31){
       const edge=p.climb.edge
       const joint=(name:string)=>body.skeleton.bones.find(b=>b.name===name)!.getWorldPosition(new Vector3())
       const knee=joint('shinL'),thigh=joint('thighL')
       const span=thigh.distanceTo(now[1])
       reach=Math.min(reach,span)
       assert(span>.278,'heel folded against hip '+span)
       if(p.vault>.638&&p.vault<.785){
         assert(knee.y-edge.y>.058&&knee.y-edge.y<.124,'unloaded knee')
         assert(knee.distanceTo(joint('armL'))>.25,'knee inside sleeve')
         assert(knee.distanceTo(joint('handL'))>.145,'hand inside knee')
         const z=local(edge,p.climb.angle,knee).z
         assert(z>.065&&z<.137,'unstable knee on lip')
         count++
       }
       if(p.vault>.318&&p.vault<.622){
         let height=Infinity
         for(const id of palms[1]){
           body.getVertexPosition(id,v).applyMatrix4(body.matrixWorld)
           if(local(edge,p.climb.angle,v).z>=0)height=Math.min(height,v.y-edge.y)
         }
         palmGap=Math.max(palmGap,Math.abs(height))
         assert(Math.abs(height)<.018,'unloaded hand '+height)
       }
     }
     if(!grip&&p.climb?.phase==='hang'){
       const r=p.climb
       grip=true;grasps++
       for(const hand of palms){
         let nearest=Infinity
         for(const i of hand){
           body.getVertexPosition(i,v).applyMatrix4(body.matrixWorld)
           const q=local(r.edge,r.angle,v)
           const z=(r.handline?.forward??0)+(r.handline?.slope??0)*q.x
           const depth=r.handline?.radius??(r.cap||1)
           const y=r.edge.y+(r.handline?.up??0)+(r.handline?.grade??0)*q.x
           nearest=Math.min(nearest,Math.hypot(Math.max(0,z-q.z-(r.handline?.radius??0),q.z-z-depth),v.y-y))
         }
         assert(nearest<(r.handline?.grade ? .012 : .041),'floating hand '+[start,phase,nearest])
       }
     }
   }
   if(distance===Infinity)assert(events(s).includes('land')&&!jumped)
   else assert(caught)
   settled(s)
 }
 assert.equal(grasps,10)
 assert(count>=30)
 t.diagnostic(JSON.stringify({max,grasps,count,reach,palmGap}))
})

test('An angled look across the entrance stair follows both the rising rail and the descending gallery',t=>{
 const stairs:Start[]=[
   [122.5,.1,502.8,0],[195,.1,495.8,0],[121.2,.1,502.8,0],[195.02,.1,502.55,pi]
 ]
 const target=new Vector3(),old=new Vector3()
 let worst=0,angular=0,closest=Infinity,views=0
 for(const start of stairs)for(const offset of [-1.57,-1.12,-.7511,-.55,0,.2146,.5365,.9657,1.12,1.57]){
   const s=arrive(start),p=s.p
   const input={first:false,distance:3.1,yaw:p.yaw+offset,pitch:.196,lastLook:-10,closet:false} as Controls
   const camera=new PerspectiveCamera(50,16/9),update=createLens(camera,input)
   for(let i=-22;i<198;i++){
     const pitch=camera.rotation.x
     old.copy(camera.position)
     s.step({...blank(),yaw:start[3],move:Number(p.climb?.phase==='hang'),actions:i===0?['jump']:[]})
     update(s,1/60)
     if(i<0)continue
     camera.updateMatrixWorld()
     target.set(p.x,p.y+.892,p.z)
     worst=Math.max(worst,old.distanceTo(camera.position))
     closest=Math.min(closest,camera.position.distanceTo(target))
     angular=Math.max(angular,Math.abs(pitch-camera.rotation.x))
     target.project(camera)
     assert(Math.abs(target.x)<.87&&Math.abs(target.y)<.87&&Math.abs(target.z)<=1)
   }
   views++
   settled(s)
   assert(events(s).includes('vault.clear'))
 }
 t.diagnostic(JSON.stringify({views,worst,angular,closest}))
 assert(worst<.29&&angular<.1&&closest>1.28)
})

test('Back and oblique cameras keep the player in frame through release and landing',t=>{
 for(const [where,offset] of [[parapet,0],[parapet,-.93],[deep,0],[deep,.002],[court,0],[narrow,0]] as [Start,number][]){
   const s=arrive(where),p=s.p,yaw=p.yaw+offset
   const input={first:false,distance:3.1,yaw,pitch:offset?.15:.196,lastLook:-10,closet:false} as Controls
   const camera=new PerspectiveCamera(50,16/9),update=createLens(camera,input)
   let max=0,spin=0,least=10
   for(let i=-10;i<195;i++){
     const old=camera.position.clone(),pitch=camera.rotation.x
     s.step({...blank(),yaw:p.yaw,move:Number(p.climb?.phase==='hang'),actions:i===0?['jump']:[]})
     if(offset===.002&&i>72&&i<108){input.yaw+=.018;input.pitch-=.002;input.lastLook=s.time}
     update(s,1/60)
     if(i>0){
       max=Math.max(max,old.distanceTo(camera.position))
       spin=Math.max(spin,Math.abs(pitch-camera.rotation.x))
       least=Math.min(least,camera.position.distanceTo(old.set(p.x,p.y+.92,p.z)))
       assert(Math.abs(delta(camera.rotation.y-input.yaw-pi))<.0001)
     }
   }
   t.diagnostic(JSON.stringify({where,offset,max,spin,least}))
   assert(max<.29&&spin<.14&&least>1.75)
   settled(s)
 }
})
