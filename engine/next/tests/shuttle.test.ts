// SPDX-License-Identifier: MIT
// node next/tools/fleet/shuttle.mjs && node --import tsx --test next/tests/shuttle.test.ts
import test from 'node:test'
import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {Person} from '../src/sim'
import {Motor} from '../src/drive'
import {delta,dist,type P} from '../src/ground'
import {seatHipY} from '../src/pose'
import type {Mount,Vec} from '../src/fleet/schema'
import {cartPush,journey,shuttle,shuttleSupports} from '../src/fleet/shuttle'
import {seated} from '../src/fleet/contact'

const len=(p:P,q:P)=>Math.hypot(dist(p,q),p.y-q.y)
const point=(v:Vec):P=>({x:v[0],y:v[1],z:v[2]})
const get=(id:string):Mount=>JSON.parse(readFileSync('local/v15/rebind/fleet/'+id+'.json','utf8'))
for(const id of ['coach','s76zijing','cart']){
 test(id+' roundtrip clears landing, holds a stance, reverses at every frame',()=>{
   const m=get(id)
   const a=new Person(0,0,0,0),c=new Motor(-42,.125,57,2.31,m)
   let maxStep=0,maxTurn=0,maxFoot=0,maxStop=0,longest=0
   for(const [i,s] of m.seats.entries()){
     const duration=journey(m,i)
     longest=Math.max(longest,duration)
     c.pitch=.068;c.roll=-.041
     const q=c.at(...s.exit)
     q.y+=.021
     const start={x:q.x+.19,y:q.y+.01,z:q.z-.3}
     const total=duration+dist(start,q)/1.65
     const n=Math.ceil(60*total)
     const snapshots=[]
     let previous:P|undefined,yaw=0,feet:P[]=[]
     const world=(v:Vec)=>({x:a.x+v[0]*Math.cos(a.yaw)+v[2]*Math.sin(a.yaw),y:a.y+v[1],
       z:a.z+v[2]*Math.cos(a.yaw)-v[0]*Math.sin(a.yaw)})
     for(let j=0;j<=n;j++){
       const t=j/n
       shuttle(c,a,t,i,start,q,1.52,false)
       const f=shuttleSupports(a,c,i,t,q)
       snapshots.push([a.x,a.y,a.z,a.yaw,a.sit,c.door])
       assert(snapshots[j].every(Number.isFinite)&&f.mountFeet!.flat().every(Number.isFinite))
       assert(c.door>=0&&c.door<=1)
       if(j===0)assert(len(a,start)<1e-7)
       const legs=f.mountFeet!.map(world)
       if(previous){
         maxStep=Math.max(maxStep,len(a,previous))
         maxTurn=Math.max(maxTurn,Math.abs(delta(a.yaw-yaw)))
         if((f.mountPlant??0)>.995){
           const moves=legs.map((p,k)=>len(p,feet[k]))
           maxFoot=Math.max(maxFoot,...moves)
           if(a.sit===0&&a.speed>.1&&id!=='cart')maxStop=Math.max(maxStop,Math.min(...moves))
         }
       }
       previous=a.point();yaw=a.yaw;feet=legs
       if(j===n){
         assert(len(a,c.at(s.hip[0],s.hip[1]-seatHipY,s.hip[2]))<1e-6)
         assert(Math.abs(delta(a.yaw-c.yaw-(s.yaw??0)))<1e-6)
         assert.equal(a.sit,id==='cart'&&!i?0:1)
         const final=seated(c,i)
         assert(f.mountFeet!.every((v,k)=>len(point(v),point(final.mountFeet![k]))<1e-6))
       }
     }
     for(let j=n;j>=0;j--){
       shuttle(c,a,j/n,i,start,q,1.52,false)
       assert.deepEqual([a.x,a.y,a.z,a.yaw,a.sit,c.door],snapshots[j])
     }
     shuttle(c,a,0,i,q,q,c.yaw,true)
     assert(len(a,q)<1e-6&&a.sit===0&&c.door===0)
   }
   console.log(id,{maxStep,maxTurn,maxFoot,maxStop,longest})
   assert(maxStep<.04&&maxTurn<.23&&maxFoot<.086&&maxStop<.008)
 })
}

// The production path includes terrain, Rapier, availability and interruption.
test('Campus simulation accepts a real use, cancel, retry and exit on a driver and a rear place',async()=>{
 const {fixture}=await import('./fixture')
 const {additions}=await import('../src/court')
 const {Game,blank}=await import('../src/sim')
 const ground=await fixture(additions)
 try{
   for(const id of ['coach','s76zijing','cart']){
     const m=get(id)
     for(const index of [0,m.seats.length-1]){
       const game=new Game(ground,()=>{},m)
       const actor=game.p
       const press=(key:string)=>game.step({...blank(),actions:[key]})
       const advance=(n:number)=>{for(let i=0;i<n;i++)game.step(blank())}
       const finish=()=>{for(let k=0;k<810&&game.trip;k++)game.step(blank());assert(!game.trip)}
       if(index){
         const q=game.exit(-1,true,index)
         assert(q,'No passenger landing '+id+' '+index)
         actor.place(q);actor.last=actor.point()
         game.preferred=index
       }
       const start=actor.point()
       press('use')
       assert(game.trip&&game.seatIndex===index,'Cannot board '+id+' '+index)
       advance(Math.ceil(journey(m,index)*24))
       press('cancel');finish()
       assert(!game.onBoard&&len(actor,start)<.11,'Failed to interrupt '+id+' '+index)
       press('use');finish()
       assert(game.ride&&game.seatIndex===index&&len(game.seatPoint,actor)<.002,'Cannot resume '+id+' '+index)
       press('use');finish()
       assert(!game.onBoard&&actor.grounded&&ground.safe(actor),'Dismount failed '+id+' '+index)
       const events=game.events.filter(e=>!e.who&&['transfer.cancel','support.recover','car.enter','car.leave'].includes(e.name))
       assert.deepEqual(events.map(e=>e.name),['transfer.cancel','car.enter','car.leave'])
     }
   }
   const m=get('cart'),push=new Game(ground,()=>{},m)
   push.step({...blank(),actions:['use']})
   for(let j=0;j<140&&!push.ride;j++)push.step(blank())
   assert(push.ride&&!push.chosen)
   const initial=push.car.z
   const travel=[0,0],swing=[0,0]
   for(let j=0;j<350;j++){
     const move=j<112?1:j>=198&&j<309?-1:0
     push.step({...blank(),move,left:j>50&&j<85?.37:0,brake:move===0})
     const c=push.car,a=push.p,f=cartPush(c,a)
     assert.equal(a.sit,0)
     assert.equal(f.mountHold,1)
     assert.deepEqual(f.mountHands,seated(c,0).mountHands)
     const k=move<0?1:0
     travel[k]=Math.max(travel[k],move*c.speed)
     const h=f.mountFeet!.map(v=>v[1])
     swing[0]=Math.max(swing[0],h[0]-h[1]);swing[1]=Math.max(swing[1],h[1]-h[0])
   }
   assert(Number.isFinite(push.car.z-initial))
   assert(travel.every(q=>q>.4)&&swing.every(q=>q>.045),JSON.stringify({travel,swing}))
 }finally{ground.world.free()}
})
