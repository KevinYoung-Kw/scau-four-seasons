// SPDX-License-Identifier: MIT
// node --import tsx next/tools/hold-check.mjs
import {strict as assert} from 'node:assert'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {gunzipSync} from 'node:zlib'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {fixture} from '../tests/fixture.ts'
import {additions,site,h} from '../src/court.ts'
import {initJoints} from '../src/jolt.ts'
import {Person,Game,blank} from '../src/sim.ts'
import {detect,stepTraverse} from '../src/traversal.ts'
import {decodeClips,performer} from '../src/performance.ts'
import {contactFrame} from '../src/scramble.ts'
const out=(process.env.OUTPUT||'local/v15/hold2')+'/'
mkdirSync(out,{recursive:true})
const read=f=>readFileSync('local/v15/rebind/'+f)
globalThis.self=globalThis
globalThis.createImageBitmap=async()=>({width:1,height:1,data:new Uint8ClampedArray(4),close(){}})
const nativeFetch=globalThis.fetch
globalThis.fetch=async url=>url==='./joints.wasm'?new Response(read('joints.wasm')):nativeFetch(url)
try{await initJoints()}finally{globalThis.fetch=nativeFetch}
const bank=decodeClips(JSON.parse(gunzipSync(read('motions.bin')))),g=await fixture(additions)
const b=read('ning.glb')
const scene=(await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.length),'')).scene
const get=k=>scene.getObjectByName(k)
const pose=performer(scene,bank),v=new T.Vector3(),meshes=[],bones=[]
scene.traverse(o=>{if(o.isSkinnedMesh)meshes.push(o);if(o.isBone)bones.push(o)})
const fields=JSON.parse(read('bind/ning.parts.json')),hands=[[],[]],shoes=[[],[]],skin=[]
for(const o of meshes){
 if(!['Body','Jacket','Pants','Face','Hair'].includes(o.name))continue
 const a=o.geometry.attributes.position,r=fields[o.name]
 let panel=0
 for(let i=0;i<a.count;i++){
   if(r[panel+1]?.start===i)panel++
   const name=r[panel].name
   if(name.startsWith('Hand.'))hands[name.endsWith('L')?0:1].push(i)
   if(name.startsWith('Trainer'))shoes[a.getX(i)>0?0:1].push(i)
   skin.push([o,i,name])
 }
}
const body=get('Body'),mm=x=>Math.round(x*1000)
const base={time:0,dt:1/60,speed:0,travel:0,turn:0,crouch:0,air:0,vy:0,vault:0,sit:0,driving:false,steer:0,kick:0,carry:0,wave:0,look:0,feet:[0,0]}
const axis=new T.Vector3(0,1,0),matrix=process.argv.includes('--matrix')
const checks=[[.239,0,0],...(matrix?[[.228,0,0],[.403,.31,1.1],[.617,-.48,2.1],[.732,.24,4.7],[.239,.45,5.2]]:[])]
const samples=[]
for(const [distance,skew,offset] of checks){
const logs={}
for(const course of ['ledge','mount','vault','run']){
 const running=course==='run',kind=running?'vault':course
 const [x,z,,depth]=kind==='ledge'?site.ledge:site.vault
 g.focus([{x,z}])
 const a=new Person(0,x,z+depth/2+distance,Math.PI+skew)
 a.y=g.floor(x,a.z,h+.25)
 if(running){a.intent.vz=a.vz=-3.83;a.speed=3.83}
 const t=detect(g,a,kind!=='mount')
 if(!t||t.kind!==kind)throw Error('unreachable '+kind)
 const trace=[]
 a.climb=t
 const last=bones.map(()=>new T.Quaternion())
 for(let j=0;j<12;j++)pose({...base,grounded:true})
 for(let step=1;step<=t.ticks;step++){
   const state=stepTraverse(g,a,false,t.phase==='hang',running)
   const f=contactFrame(a)
   if(state==='done'&&a.speed>0)a.stride.advance(a,g,a.speed/60,()=>{})
   const gait=a.grounded?a.stride:undefined
   pose({...base,gait,sole:gait?(i,x,z)=>a.stride.solve(a,g,i,x,z,1):undefined,speed:a.speed,travel:a.travel,grounded:a.grounded,time:step/60+offset,hold:f,vault:a.vault})
   scene.updateMatrixWorld(true)
   for(const m of meshes)m.skeleton.update()
   const rel=p=>p.applyAxisAngle(axis,a.yaw-t.angle).set(p.x,p.y+a.y-t.edge.y,p.z+t.edge.z-a.z)
   const pt=(o,i)=>rel(o.getVertexPosition(i,v))
   const nearest=hands.map((ids,j)=>{
     const hand=new T.Vector3((j?-1:1)*(kind==='ledge'?.138:.195),0,.063)
     let best=Infinity
     for(const i of ids)best=Math.min(best,pt(body,i).distanceToSquared(hand))
     return mm(Math.sqrt(best))
   })
   const feet=shoes.map(ids=>{
     let low=Infinity,fore=-10,rear=10
     for(const i of ids){const p=pt(body,i);low=Math.min(low,p.y);fore=Math.max(fore,p.z);rear=Math.min(rear,p.z)}
     return [mm(low),mm(fore),mm(rear)]
   })
   const joints=['UpperArm','LowerArm','Hand','UpperLeg','LowerLeg','Foot']
   const points=['left','right'].map(s=>Object.fromEntries(joints.map(j=>[j,rel(get(s+j).getWorldPosition(new T.Vector3()))])))
   const gap=n=>mm(Math.abs(points[0][n].x-points[1][n].x))
   const elbow=points.map(p=>Math.round(p.UpperArm.clone().sub(p.LowerArm).angleTo(p.Hand.clone().sub(p.LowerArm))*180/Math.PI))
   const spread=gap('LowerLeg')
   const measure=state==='hang'?{face:Infinity,chest:Infinity,knee:Infinity}:undefined
   let penetration=0,worst,tilt=0,bone
   for(const [o,i,n] of skin){
     const p=pt(o,i)
     if(measure){
       if(n==='Face')measure.face=Math.min(measure.face,mm(-p.z))
       else if(n.startsWith('Sweatshirt')&&p.y<-.3&&Math.abs(p.x)<.132)measure.chest=Math.min(measure.chest,mm(-p.z))
       else if(n==='Denim')measure.knee=Math.min(measure.knee,mm(-p.z))
     }
     const d=Math.min(p.z,-p.y,depth-p.z)
     if(d>penetration){penetration=d;worst=n}
   }
   for(const [i,b] of bones.entries()){
     const d=last[i].angleTo(b.quaternion)*180/Math.PI
     if(step>1&&d>tilt){tilt=d;bone=b.name}
     last[i].copy(b.quaternion)
   }
   trace.push({step,state,progress:+a.vault.toFixed(4),measure,spread,ankles:gap('Foot'),elbow,hips:rel(get('hips').getWorldPosition(v)).toArray().map(mm),nearest,feet,
     intrusionMm:mm(penetration),worst,peakDeg:+tilt.toFixed(1),bone})
 }
 const worst=key=>trace.reduce((a,b)=>a[key]>b[key]?a:b)
 logs[course]={height:mm(t.edge.y-t.from.y),width:mm(depth),frames:trace.length,deepest:worst('intrusionMm'),fastest:worst('peakDeg'),trace}
 const {deepest:d,fastest:f}=logs[course]
 const intervals={ledge:[.275,.66],mount:[.184,.388],vault:[.178,.304]}
 const [lo,hi]=intervals[kind]
 const load=trace.filter(f=>f.progress>=lo&&f.progress<=hi)
 const handError=Math.max(...load.flatMap(f=>f.nearest))
 const floorY=mm(t.to.y-t.edge.y)
 const floorError=Math.abs(Math.min(...trace.at(-1).feet.map(c=>c[0]-floorY)))
 const brace=trace.find(f=>f.state==='hang')
 const shoeGap=brace&&Math.abs(brace.feet[0][1])
 samples.push({distance,skew,offset,course,kind,measure:brace?.measure,hangKnees:brace?.spread,hangArm:brace?.elbow,meanKnee:mm(load.reduce((n,t)=>n+t.spread,0)/load.length/1000),maxKnee:worst('spread').spread,frames:trace.length,contactFrames:load.length,handError,shoeGap,floorError,intrusion:d.intrusionMm,panel:d.worst,peak:f.peakDeg,bone:f.bone})
 console.log(distance,skew,offset,course,d.intrusionMm,d.step,d.worst,f.peakDeg,f.bone,f.step)
}
if(!skew&&!offset&&distance===.239)writeFileSync(out+'hold-check.json',JSON.stringify(logs,null,2))
}
// Replay an actual cancel input, including the transition to ordinary
// falling and the first grounded frames. Use world-space displacement,
 // never a distance between two differently placed animation roots.
const game=new Game(g),a=game.p,[x]=site.ledge,drop=[]
for(let i=0;i<220&&a.x>x+.78;i++)game.step({...blank(),move:1,yaw:-Math.PI/2,run:true})
for(let i=0;i<315;i++)game.step({...blank(),move:1,yaw:Math.PI})
game.step({...blank(),actions:['jump']})
assert.equal(a.climb?.kind,'ledge')
let old
const grip=a.climb.gripTicks,releaseTick=grip+36
for(let tick=1;tick<releaseTick+39;tick++){
 game.step({...blank(),actions:tick===releaseTick?['low']:[]})
 pose({...base,grounded:a.grounded,air:a.air,vy:a.vy,landing:a.landing,time:game.time,hold:contactFrame(a),vault:a.vault})
 scene.updateMatrixWorld(true)
 const data=['left','right'].map(s=>{
   const o=get(s+'Hand').getWorldPosition(new T.Vector3()).applyAxisAngle(axis,a.yaw).add(a)
   return {o,q:get(s+'UpperArm').quaternion.clone(),w:get(s+'Hand').quaternion.clone()}
 })
 if(tick>=releaseTick-4){
   const wrist=data.map((v,i)=>mm(v.o.distanceTo(old[i].o)))
   const arm=data.map((v,i)=>Math.round(v.q.angleTo(old[i].q)*180/Math.PI))
   const turn=data.map((v,i)=>Math.round(v.w.angleTo(old[i].w)*180/Math.PI))
   drop.push({turn,frame:tick-releaseTick,phase:a.climb?.phase??(a.grounded?'landed':'fall'),wrist,arm})
 }
 old=data
}
const dW=Math.max(...drop.flatMap(s=>s.wrist)),dA=Math.max(...drop.flatMap(s=>s.arm))
const dT=Math.max(...drop.flatMap(s=>s.turn))
console.log('voluntary-release',dW+'mm',dA+'deg',dT+'deg')
writeFileSync(out+'release-test.json',JSON.stringify({dW,dA,dT,drop},null,2))
assert(a.grounded&&drop.some(s=>s.phase==='fall')&&drop.some(s=>s.phase==='release'))
assert(dW<140&&dA<23&&dT<28)
g.world.free()
writeFileSync(out+(matrix?'hold-matrix':'hold-results')+'.json',JSON.stringify(samples,null,2))
for(const s of samples){
 assert(s.contactFrames>0&&s.handError<=12&&s.floorError<=8&&s.intrusion<=5&&s.peak<70,JSON.stringify(s))
 assert(s.maxKnee<=480&&s.meanKnee<=350,JSON.stringify(s))
 if(s.kind==='ledge'){
   assert(s.shoeGap<=4&&s.hangKnees<290&&Math.min(...s.hangArm)>119)
   assert(s.measure.face>57&&s.measure.chest>65&&s.measure.knee>5,JSON.stringify(s))
 }
}
