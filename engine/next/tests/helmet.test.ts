// SPDX-License-Identifier: MIT
// node --import tsx --test next/tests/helmet.test.ts
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import test from 'node:test'
import R from '@dimforge/rapier3d-compat'
import {Group,Mesh,Quaternion,Vector3} from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {Motor} from '../src/drive'
import {Person} from '../src/sim'
import {decodeClips,performer} from '../src/performance'
import {inBasket,mountHelmet} from '../src/fleet/helmet'
import {attachments,rider,seconds} from '../src/fleet/rider'
import type {Mount} from '../src/fleet/schema'
import {testSkin} from './skin'

const bank=decodeClips(JSON.parse(gunzipSync(readFileSync('next/data/motions.bin')).toString()))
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
 const g=fork.geometry
 return R.ColliderDesc.trimesh(new Float32Array(g.attributes.position.array),new Uint32Array(g.index.array))
}
test('Blue and yellow · original saddle, hand carry, real fork and helmet hulls, full steering lock and retrieval',async t=>{
 await R.init()
 for(const id of ['blue','yellow']){
   const m:Mount=JSON.parse(file(id+'.json').toString())
   const root=new Group(),move=mountHelmet(root,m)
   const hat=root.getObjectByName('SaddleHelmet')
   assert(hat instanceof Mesh)
   const p=hat.geometry.attributes.position
   const hull:number[]=[],v=new Vector3()
   for(let i=0;i<p.count;i++)hull.push(...v.fromBufferAttribute(p,i).multiply(hat.scale).toArray())
   const world=new R.World({x:0,y:0,z:0})
   try{
     const fork=world.createCollider(await forkGeometry(id))
     const cap=world.createCollider(R.ColliderDesc.convexHull(new Float32Array(hull))!)
     world.step()
     const rest=hat.position.clone()
     const parked=new Vector3(0,id==='blue'?.789824:.727671,id==='blue'?-.1892845:-.1821715)
     assert(parked.distanceTo(rest)<.0001)
     let maxGap=0,maxOverlap=0,clearance=1,contact=0,air=0
     for(const side of [1,-1]){
       const c=new Motor(0,0,0,0,m),a=new Person(0,0,0,0)
       const end=c.at(side*m.seats[0].exit[0],0,m.seats[0].exit[2])
       const start=c.at(side,0,end.z-.28)
       a.place(start)
       const {anchor,pose,body,hands,joint}=await testSkin('player',model=>performer(model,bank))
       const inner=hands()[side>0?1:0],held=new Set(inner)
       const ticks=Math.ceil(60*seconds(m,0,start,end))
       for(let k=0;k<=ticks+40;k++){
         const u=Math.min(1,k/ticks)
         c.steer=k>ticks?.65*Math.sin(Math.PI*(k-ticks)/20):0
         rider(c,a,u,0,start,end,-side*.97,false)
         const f=attachments(a,c,0,u,end)
         anchor.position.copy(a);anchor.rotation.set(0,a.yaw,0,'YXZ')
         pose({time:k/60,dt:1/60,shape:0,grounded:true,speed:0,travel:a.travel,turn:0,crouch:0,
          landing:0,air:0,vy:0,vault:0,sit:a.sit,driving:true,steer:c.steer,kick:0,
          carry:0,wave:0,look:0,feet:[0,0],...f})
         move(u,c.steer)
         const turn=new Quaternion().setFromAxisAngle(new Vector3(...m.steering.axis).normalize(),c.steer)
         const pivot=new Vector3(...m.steering.pivot)
         fork.setRotation(turn);fork.setTranslation(pivot.clone().sub(pivot.applyQuaternion(turn)))
         cap.setTranslation(hat.position);cap.setRotation(hat.quaternion)
         const hit=cap.contactCollider(fork,.004)
         if(hit)clearance=Math.min(clearance,hit.distance)
         if(u>.535)assert(hit&&hit.distance>-.0013&&hit.distance<.004,'helmet left the basket')
         if(u>=.16&&u<=.625&&Math.min(joint('leftFoot').y,joint('rightFoot').y)>.113)air++
         if(u>=.228&&u<=.535){
           let gap=Infinity
           for(const j of inner){
             body.getVertexPosition(j,v).applyMatrix4(body.matrixWorld)
             const q=cap.projectPoint(v,false)
             assert(q)
             gap=Math.min(gap,(q.isInside?-1:1)*v.distanceTo(q.point))
           }
           maxGap=Math.max(maxGap,gap);maxOverlap=Math.max(maxOverlap,-gap);contact++
         }
         // Probe real rendered body vertices, excluding the gripping fingers
         // only while handling the shell. Resample a different band each tick.
         if(k%4===0)for(let j=k%11;j<body.geometry.attributes.position.count;j+=11){
           if(u<.6&&held.has(j))continue
           body.getVertexPosition(j,v).applyMatrix4(body.matrixWorld)
           if(v.distanceToSquared(hat.position)<.24**2)assert(!cap.containsPoint(v),'helmet clipped the rider')
         }
       }
       assert.equal(a.sit,1)
       for(let k=0;k<=ticks;k++){
         const u=1-k/ticks
         rider(c,a,u,0,end,end,c.yaw,true)
         move(u,0)
       }
       assert.equal(a.sit,0);assert(rest.distanceTo(hat.position)<.0001)
       c.speed=5;rider(c,a,.981,0,end,end,0,true)
       assert(inBasket.has(c))
       c.speed=0;rider(c,a,.32,0,end,end,0,true)
       assert(inBasket.has(c))
       rider(c,a,1,0,end,end,0,false)
       assert(!inBasket.has(c))
     }
     t.diagnostic(JSON.stringify({id,contact,air,gapMM:Math.round(maxGap*1000),overlapMM:Math.round(maxOverlap*1000),forkMM:Math.round(clearance*1000)}))
     assert(maxGap<.012&&maxOverlap<.01&&contact>150)
     assert(air===0&&clearance>-.0013)
   }finally{world.free()}
 }
})
