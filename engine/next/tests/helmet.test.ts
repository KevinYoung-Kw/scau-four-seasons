// SPDX-License-Identifier: MIT
// Exercise the same carrier, body and timing used by the campus client.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test,{after} from 'node:test'
import R from '@dimforge/rapier3d-compat'
import {Group,Mesh,PerspectiveCamera,Quaternion,Vector3} from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {Game,blank} from '../src/sim'
import {campusMotion} from '../src/campusMotion'
import {mountHelmet,scooterSample} from '../src/fleet/helmet'
import {createLens} from '../src/lens'
import type {Controls} from '../src/controls'
import type {Mount} from '../src/fleet/schema'
import {testSkin} from './skin'
import {fixture} from './fixture'
import {Ground} from '../src/ground'

const campus=await fixture()
const g=new Ground(campus.data,[['floor',0,74.94,0,40,.12,60,0]],[])
after(()=>{g.world.free();campus.world.free()})
const file=(name:string)=>readFileSync('local/v15/rebind/fleet/'+name)
async function forkGeometry(id:string){
 const bytes=file(id+'.glb')
 const header=bytes.subarray(20,20+bytes.readUInt32LE(12)),doc=JSON.parse(header.toString())
 delete doc.materials;delete doc.textures;delete doc.images
 for(const mesh of doc.meshes)for(const primitive of mesh.primitives)delete primitive.material
 header.fill(32);Buffer.from(JSON.stringify(doc)).copy(header)
 const {scene}=await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer,'')
 const fork=scene.getObjectByName('Steering')
 assert(fork instanceof Mesh)
 return fork
}
function student(m:Mount,side:number){
 const s=new Game(g,undefined,m,false),a=s.p,c=s.car
 Object.assign(c,{x:0,y:75,z:0,yaw:0})
 a.place(c.at(side*.86,0,.075));a.yaw=-side*Math.PI/2
 a.last=a.point();s.lastCar={x:0,y:75,z:0,yaw:0};s.refresh()
 return s
}
for(const id of ['blue','yellow'])test(id+' · take helmet from saddle, ride, stop and return it from either side',async t=>{
 const m:Mount=JSON.parse(file(id+'.json').toString())
 const fork=await forkGeometry(id),geo=fork.geometry
 const world=new R.World({x:0,y:0,z:0})
 try{
   const root=new Group(),park=mountHelmet(root,m)
   const hat=root.getObjectByName('SaddleHelmet')
   assert(hat instanceof Mesh)
   const rest=hat.position.clone(),v=new Vector3()
   const forkHull=world.createCollider(R.ColliderDesc.trimesh(new Float32Array(geo.attributes.position.array),new Uint32Array(geo.index.array)))
   const hull:number[]=[],vertices=hat.geometry.attributes.position
   for(let i=0;i<vertices.count;i++)hull.push(...v.fromBufferAttribute(vertices,i).multiply(hat.scale).toArray())
   const cap=world.createCollider(R.ColliderDesc.convexHull(new Float32Array(hull))!)
   world.step()
   for(const side of [1,-1]){
     const s=student(m,side),c=s.car,a=s.p
     const {skin,body,anchor,hands,soles,pose:groundPose}=await testSkin('player')
     assert(skin)
     const motion=campusMotion(anchor,skin,g)
     const rig=skin.human.rig,shell=rig.helmet.children[0],pads=hands(),shoes=soles(.028)
     const controls={first:false,distance:4.5,yaw:a.yaw,pitch:.196,lastLook:-10,closet:false} as Controls
     const camera=new PerspectiveCamera(52,16/9),lens=createLens(camera,controls)
     const turn=new Quaternion(),axis=new Vector3(...m.steering.axis).normalize(),pivot=new Vector3(...m.steering.pivot)
     const pos=new Vector3(),rot=new Quaternion(),last=new Vector3(),eye=new Vector3()
     const eff=[rig.footL,rig.footR,rig.handL,rig.handR,rig.hip,rig.head]
     const points=eff.map(()=>new Vector3()),peaks=eff.map(()=>0)
     const mm=(n:number)=>Math.round(1000*n)
     let maxGap=0,overlap=0,contact=0,step=0,pan=0,air=0,road=0,grip=0
     for(let j=-24;j<=364;j++){
       if(j===0||j===223)s.interact()
       if(j===0||j===223)assert(s.trip)
       if(j>144&&j<=213){
         c.steer=.63*Math.sin(Math.PI*(j-144)*2/69)
         a.support=Math.min(1,Math.max(0,Math.abs(j-178)/15-1))
       }
       if(s.trip)s.transfer()
       s.tick++;s.time=s.tick/60
       const pose=s.trip?scooterSample(s):undefined
       const engaged=pose?pose.engaged:s.ride
       anchor.position.copy(a)
       anchor.rotation.set(0,a.yaw,0,'YXZ')
       motion.draw(s,1/60,()=>{
         assert(!s.onBoard)
         groundPose({...a,time:s.time,dt:1/60,driving:false,steer:0,feet:[0,0]})
       })
       anchor.updateMatrixWorld(true)
       park(s)
       lens(s,1/60)
       if(j>-24)pan=Math.max(pan,camera.position.distanceTo(eye))
       eye.copy(camera.position)
       assert.equal(hat.visible,!rig.helmet.visible)
       assert.equal(engaged,rig.helmet.visible)
       for(let i=0;i<eff.length;i++){
         eff[i].getWorldPosition(v)
         if(j>-24)peaks[i]=Math.max(peaks[i],points[i].distanceTo(v))
         points[i].copy(v)
       }
       if(engaged){
         shell.getWorldPosition(pos).sub(c);shell.getWorldQuaternion(rot)
       }else{pos.copy(rest);rot.copy(hat.quaternion)}
       if(j>-24)step=Math.max(step,last.distanceTo(pos))
       last.copy(pos)
       turn.setFromAxisAngle(axis,c.steer)
       forkHull.setRotation(turn);forkHull.setTranslation(v.copy(pivot).applyQuaternion(turn).sub(pivot).negate())
       cap.setTranslation(pos);cap.setRotation(rot)
       const hit=cap.contactCollider(forkHull,.06)
       assert(!hit||hit.distance>0,'helmet crossed the steering column')
       let sole=Infinity
       if(a.support===1){
         for(const n of shoes.flat()){
           body.getVertexPosition(n,v).applyMatrix4(body.matrixWorld)
           const h=v.y-c.y
           sole=Math.min(sole,h>=.18&&Math.abs(v.x)<.136&&v.z>-.108&&v.z<.252?h-m.seats[0].feet[0][1]:h)
         }
         air=Math.max(air,sole);road=Math.min(road,sole)
       }
       if(s.ride&&!s.trip&&j%5===0){
         for(let i=0;i<2;i++){
           const point=new Vector3(...m.steering.grips[i]).sub(pivot).applyQuaternion(turn).add(pivot)
           let gap=Infinity
           for(const n of pads[i]){
             body.getVertexPosition(n,v).applyMatrix4(body.matrixWorld).sub(c)
             gap=Math.min(gap,v.distanceTo(point))
           }
           grip=Math.max(grip,gap)
         }
       }
       if(pose&&pose.gear>.235&&pose.gear<.774){
         for(const hand of pads){
           let d=Infinity
           for(const n of hand){
             body.getVertexPosition(n,v).applyMatrix4(body.matrixWorld).sub(c)
             const q=cap.projectPoint(v,false)
             assert(q)
             d=Math.min(d,(q.isInside?-1:1)*v.distanceTo(q.point))
           }
           maxGap=Math.max(maxGap,d);overlap=Math.min(overlap,d);contact++
         }
       }
       if(j===158)assert(s.ride&&!s.trip)
     }
     assert(!s.onBoard&&hat.visible&&rest.distanceTo(hat.position)<1e-6)
     t.diagnostic(JSON.stringify({id,side,contact,gap:mm(maxGap),overlap:mm(overlap),step:mm(step),camera:mm(pan),sole:[mm(road),mm(air)],bar:mm(grip),peaks:peaks.map(mm)}))
     assert(maxGap<.008&&overlap>-.009&&contact>=120,'helmet hand-off')
     assert(step<.108&&peaks.every(v=>v<.121),'transfer discontinuity')
     assert(air<.008&&road>-.008,'must have support on the road or footboard')
     assert(grip<.015,'the rubber grip must meet the fingers even at full lock')
     assert(pan<.12,'parked rider volume hit the camera')
   }
 }finally{world.free()}
})


test('A scooter picks the clear pavement before stepping out, including coasting distance',async()=>{
 const m:Mount=JSON.parse(file('blue.json').toString())
 for(const side of [1,-1]){
   const s=student(m,side),a=s.p,c=s.car
   const {skin,anchor,pose}=await testSkin('player')
   assert(skin)
   const motion=campusMotion(anchor,skin,g)
   const feet=[skin.human.rig.footL,skin.human.rig.footR]
   const last=feet.map(()=>new Vector3())
   const frame=(use=false)=>{
     s.step({...blank(),actions:use?['use']:[]})
     anchor.position.copy(a);anchor.rotation.set(c.pitch*a.sit,a.yaw,c.roll*a.sit,'YXZ')
     motion.draw(s,1/60,()=>pose({...a,time:s.time,dt:1/60,driving:false,steer:0,feet:[0,0]}))
     anchor.updateMatrixWorld(true)
     return Math.max(...feet.map((b,i)=>{
       const p=b.getWorldPosition(new Vector3()),step=p.distanceTo(last[i])
       last[i].copy(p)
       return step
     }))
   }
   frame(true)
   for(let i=0;i<180&&!s.ride;i++)frame()
   assert(s.ride&&s.side===side)
   const near=s.exit(side,false,0)!,far=s.exit(-side,false,0)!
   const transfer=()=>s.trip?.scooter
   const crowd=[{...a,...near},{...a,...far}]
   s.residents=()=>crowd as typeof a[]
   frame(true)
   assert(s.ride&&!s.trip&&s.events.at(-1)?.name==='exit.blocked')
   crowd.pop()
   frame(true)
   assert(s.side===-side&&transfer()?.swap)
   let peak=0
   for(let i=0;i<17;i++)peak=Math.max(peak,frame())
   frame(true)
   for(let i=0;i<30&&s.trip;i++)peak=Math.max(peak,frame())
   assert(s.ride&&!s.trip&&s.side===side)
   frame(true)
   for(let i=0;i<160&&s.trip;i++)peak=Math.max(peak,frame())
   assert(!s.onBoard&&Math.hypot(a.x-far.x,a.z-far.z)<.02)
   assert(peak<.119,'discontinuous support shoe '+peak)
   crowd.length=0
   frame(true)
   for(let i=0;i<180&&!s.ride;i++)frame()
   assert(s.ride&&s.side===-side)
   c.speed=3.8
   crowd.push({...a,...far,z:far.z+1.42})
   frame(true)
   assert(s.side===side&&transfer()?.rolling)
   for(let i=0;i<60&&s.trip;i++)frame()
   assert(!s.onBoard&&a.helmet)
   assert(Math.hypot(a.x-far.x,a.z-crowd[0].z)>1.05)
 }
})

test('A second press reverses either phase. Rolling departure keeps the same helmet until reboarding.',async()=>{
 for(const id of ['blue','yellow']){
   const m:Mount=JSON.parse(file(id+'.json').toString())
   const s=student(m,-1),a=s.p,c=s.car,home=a.point()
   const {skin,anchor,pose}=await testSkin('player')
   assert(skin)
   const motion=campusMotion(anchor,skin,g),root=new Group()
   const park=mountHelmet(root,m),hat=root.getObjectByName('SaddleHelmet')!
   const frame=(command=false,gas=0)=>{
     s.step({...blank(),actions:command?['use']:[],move:gas,yaw:0})
     anchor.position.copy(s.p)
     anchor.rotation.set(c.pitch*a.sit,a.yaw,c.roll*a.sit,'YXZ')
     park(s)
     motion.draw(s,1/60,()=>pose({...a,time:s.time,dt:1/60,driving:false,steer:0,feet:[0,0]}))
     assert.equal(+hat.visible+ +skin.human.rig.helmet.visible,1,'helmet ownership')
   }
   const until=(fn:()=>boolean,max=240)=>{
     for(let i=0;i<max&&!fn();i++)frame()
     assert(fn(),JSON.stringify(s.events.slice(-4)))
   }
   for(let i=0;i<8;i++)frame()
   for(const stop of [.10,.39,.85]){
     frame(true)
     until(()=>!!s.trip&&s.trip.progress>=stop)
     const before=a.point()
     frame(true)
     assert(Math.hypot(a.x-before.x,a.y-before.y,a.z-before.z)<.042)
     until(()=>!s.trip)
     assert(!s.ride&&hat.visible&&Math.hypot(a.x-home.x,a.z-home.z)<.03)
   }
   frame(true);until(()=>s.ride)
   assert(!hat.visible&&a.sit===1)
   frame(true);until(()=>!!s.trip&&s.trip.progress<.31)
   frame(true);until(()=>!s.trip)
   assert(s.ride&&!hat.visible&&a.sit===1)
   for(let i=0;i<130&&c.speed<3.7;i++)frame(false,1)
   assert(c.speed>3.1)
   frame(true)
   assert(s.trip?.scooter?.rolling&&s.trip.scooter.rolling>3)
   until(()=>!s.onBoard,64)
   assert(a.helmet===id&&!hat.visible)
   until(()=>a.grounded)
   const q=c.at(-.84,0,0)
   c.speed=c.side=c.omega=0
   a.place({...q,y:75});a.vx=a.vz=0
   frame(true)
   assert(s.trip?.scooter?.equipped)
   until(()=>s.ride)
   assert(!hat.visible)
   frame(true);until(()=>!s.onBoard)
   assert(!a.helmet&&hat.visible)
 }
})
