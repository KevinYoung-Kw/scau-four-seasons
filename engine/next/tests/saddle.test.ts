// SPDX-License-Identifier: MIT
// node next/tools/fleet/bikes.mjs && node --import tsx --test next/tests/saddle.test.ts
import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {Bone,Mesh,Quaternion,Triangle,Vector3} from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {skinCases,testSkin} from './skin'
import {Motor} from '../src/drive'
import {Person} from '../src/sim'
import {ankleY,seatHipY} from '../src/pose'
import {delta,dist,type P} from '../src/ground'
import {saddle,saddleSupports} from '../src/fleet/saddle'
import {bindMount} from '../src/fleet/render'
import type {Mount,Vec} from '../src/fleet/schema'

const root='local/v15/rebind/'
const ids=['blue','yellow','cycle','moped','clean.mint','f76Gale','f76Breeze','f76Pearl','f76Ruby','f76Cloud','f76Plum','f76Maple']
const mounts:Mount[]=ids.map(id=>JSON.parse(readFileSync(root+'fleet/'+id+'.json','utf8')))
const length=(p:P,q:P)=>Math.hypot(dist(p,q),p.y-q.y)
const point=(v:Vec)=>new Vector3(...v)
async function geometry(name:string){
 const b=readFileSync(root+name+'.glb')
 // Ignore embedded images in the headless test. Retain exactly the original
 // geometry, weights, morph targets, hierarchy and inverse bind matrices.
 const end=20+b.readUInt32LE(12)
 const doc=JSON.parse(b.toString('utf8',20,end))
 if(doc.images){
  delete doc.images
  delete doc.textures
  doc.materials=doc.materials.map(()=>({}))
  const json=Buffer.from(JSON.stringify(doc))
  assert(json.length<=end-20)
  b.fill(32,20,end);json.copy(b,20)
 }
 const result=await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),'')
 return result.scene
}

test('12 two-wheelers, 15 seats, both sides and reversible transfers on a slope',()=>{
 assert.equal(mounts.reduce((n,m)=>n+m.seats.length,0),15)
 let peakStep=0,turn=0
 for(const m of mounts)for(const [index,seat] of m.seats.entries())for(const side of [1,-1]){
  const a=new Person(0,0,0,0),c=new Motor(44,2.1,-213,3.085,m)
  c.pitch=.054;c.roll=-.072
  const landing=c.at(side*Math.abs(seat.exit[0]),0,seat.exit[2])
  const start=c.at(side*.92,0,seat.exit[2]-.18)
  const samples=[]
  const sample=(j:number,reverse=false)=>{
   const t=j/84
   saddle(c,a,t,index,start,landing,-3.12,reverse)
   const f=saddleSupports(a,c,index,t,landing)
   assert(f.mountFeet&&f.mountHands&&f.openMount&&f.bars)
   const state=[a.x,a.y,a.z,a.yaw,a.sit,...f.mountFeet.flat(),...f.mountHands.flat()]
   assert(state.every(Number.isFinite))
   return state
  }
  for(let j=0;j<=84;j++){
   const old=a.point(),yaw=a.yaw
   samples.push(sample(j))
   if(j===0)assert(length(a,start)<1e-6)
   else{
    peakStep=Math.max(peakStep,length(a,old))
    turn=Math.max(turn,Math.abs(delta(a.yaw-yaw)))
   }
  }
  assert(length(a,c.at(seat.hip[0],seat.hip[1]-seatHipY,seat.hip[2]))<1e-7)
  assert.equal(a.sit,m.kind==='board'?0:1)
  assert(Math.abs(delta(a.yaw-c.yaw))<1e-6)
  for(let j=84;j>=0;j--)assert.deepEqual(sample(j),samples[j])
  sample(0,true)
  assert(length(a,landing)<1e-7)
 }
 assert(peakStep<.075&&turn<.32,[peakStep,turn].join())
})

// Actual rigid rubber triangles within 48 mm of each measured grip centre.
// Compare the deformed skin vertices, not just the abstract wrist targets.
function gripSurface(mesh:Mesh,grip:Vector3){
 const out:Triangle[]=[],p=mesh.geometry.attributes.position,ix=mesh.geometry.index!
 const q=new Vector3()
 for(let n=0;n<ix.count;n+=3){
  const tri=new Triangle().setFromAttributeAndIndices(p,ix.getX(n),ix.getX(n+1),ix.getX(n+2))
  if(tri.closestPointToPoint(grip,q).distanceToSquared(grip)<.048**2)out.push(tri)
 }
 assert(out.length>0)
 return out
}

for(const file of skinCases('ning-low','ning','ning-varsity-low','ning-varsity'))
test(file+' · rendered grips and pedals agree with the physical skeleton at rest and at steering lock',async()=>{
 let angle=0,wrist=0,ankle=0,skin=0,slip=0,step=0,bone='',worst=''
 for(const m of mounts){
  const vehicle=bindMount(m,await geometry('fleet/'+m.id))
  const mesh=vehicle.root.getObjectByName('Steering') as Mesh
  const surfaces=m.steering.grips.map(v=>gripSurface(mesh,point(v)))
  for(const [index,seat] of m.seats.entries()){
   const {scene:rig,pose,joint,hands,body}=await testSkin(file)
   const bands=hands()
   const bones:Bone[]=[]
   rig.traverse(n=>{if(n instanceof Bone)bones.push(n)})
   const last=bones.map(()=>new Quaternion())
   const c=new Motor(0,0,0,0,m),a=new Person(0,0,0,0)
   const end=c.at(...seat.exit)
   a.place(end)
   for(let j=0;j<=152;j++){
    const t=Math.min(1,j/76)
    c.crank=Math.max(0,j-76)/76*2*Math.PI
    c.steer=(m.kind==='board'?.61:m.pedals?.66:.65)*Math.sin(c.crank)
    saddle(c,a,t,index,end,end,0,false)
    const f=saddleSupports(a,c,index,t,end)
    pose({...f,time:j/60,dt:1/60,speed:a.speed,travel:a.travel,turn:0,crouch:0,air:0,vy:0,vault:0,sit:a.sit,
     driving:true,steer:c.steer,kick:0,carry:0,wave:0,look:0,feet:[0,0],passenger:index===1,side:Math.sign(seat.exit[0])})
    bones.forEach((b,i)=>{
     const q=last[i]
     if(j&&q.angleTo(b.quaternion)>angle){
      angle=q.angleTo(b.quaternion);bone=m.id+' '+index+' '+b.name+' '+j
     }
     q.copy(b.quaternion)
    })
    if(t===1){
     vehicle.update({steer:c.steer,crank:c.crank,speed:0,first:false,lights:false,brake:false,doors:[],wheels:[]})
     vehicle.root.updateMatrixWorld(true)
    }
    for(const [i,k] of ['left','right'].entries()){
     const hand=joint(k+'Hand'),foot=joint(k+'Foot')
     if(t>.28)step=Math.max(step,foot.distanceTo(point(f.mountFeet![i])))
     if(t!==1)continue
     wrist=Math.max(wrist,hand.distanceTo(point(f.mountHands![i])))
     ankle=Math.max(ankle,foot.distanceTo(point(f.mountFeet![i])))
     const offset=new Vector3(a.x,a.y,a.z)
     const pad=vehicle.root.getObjectByName('Foot'+index+'_'+i)!.getWorldPosition(new Vector3())
     pad.y+=ankleY
     slip=Math.max(slip,foot.add(offset).distanceTo(pad))
     if(index||![76,95,133].includes(j))continue
     const p=new Vector3(),q=new Vector3()
     body.skeleton.update()
     const local=mesh.matrixWorld.clone().invert()
     let nearest=Infinity
     for(const n of bands[i]){
      body.getVertexPosition(n,p).applyMatrix4(body.matrixWorld).add(offset).applyMatrix4(local)
      for(const tri of surfaces[i])nearest=Math.min(nearest,tri.closestPointToPoint(p,q).distanceToSquared(p))
     }
     if(Math.sqrt(nearest)>skin){skin=Math.sqrt(nearest);worst=m.id+' '+k+' '+j}
    }
   }
  }
 }
 const mm=(f:number)=>+(f*1000).toFixed(2)
 console.log({file,peakDegrees:+(angle*180/Math.PI).toFixed(1),bone,ankle:mm(ankle),wrist:mm(wrist),
  pedalAndDeck:mm(slip),stepAnkle:mm(step),skinToGrip:mm(skin),worst})
 assert(angle<.56,bone)
 assert(ankle<.002&&slip<.002&&step<.012)
 assert(wrist<.016)
 assert(skin<.008,worst)
})
