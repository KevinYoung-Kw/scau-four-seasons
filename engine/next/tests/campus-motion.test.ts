// SPDX-License-Identifier: MIT
// Test the rendered school uniform, through both pose owners and the
// hand-off between them. A controller can be correct while its skin jumps.
import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {Vector3} from 'three'
import {testSkin} from './skin'
import {fixture} from './fixture'
import {Game,blank} from '../src/sim'
import {Ground} from '../src/ground'
import {initJoints} from '../src/jolt'
import {performer,decodeClips} from '../src/performance'
import {campusMotion} from '../src/campusMotion'

const campus=await fixture()
const g=new Ground(campus.data,[['floor',0,74.94,0,48,.12,104,0]],[])
after(()=>{g.world.free();campus.world.free()})

test('The same body walks, runs, lands, crouches, waves and stops without restarting a sprint',async t=>{
 t.mock.method(globalThis,'fetch',async()=>new Response(new Uint8Array(readFileSync('next/data/joints.wasm'))))
 await initJoints()
 const bank=decodeClips(JSON.parse(gunzipSync(readFileSync('next/data/motions.bin')).toString()))
 const {skin,anchor,body,pose,soles}=await testSkin('player',m=>performer(m,bank))
 assert(skin)
 const s=new Game(g,undefined,undefined,false),p=s.p
 p.place({x:0,y:75,z:-20});p.yaw=0;p.last=p.point();s.refresh()
 const motion=campusMotion(anchor,skin,g)
 const {hip,head,handL,handR,footL,footR}=skin.human.rig
 const bones=[hip,head,handL,handR,footL,footR]
 const prev=bones.map(()=>new Vector3()),point=new Vector3(),shoes=soles(.028)
 const trace:number[]=[],support:number[]=[],forearm:number[]=[]
 const maxima=bones.map(()=>0),when=maxima.slice()
 const steps:{[k:string]:number[]}={walk:[],run:[],rest:[],low:[]}
 let walked=false,ran=false,low=false,air=false,waved=false,changes=0,last=false,peakIdle=0
 for(let j=0;j<816;j++){
   const actions=j===218?['jump']:j===348||j===467?['low']:j===517?['wave']:[]
   s.step({...blank(),actions,move:j>=30&&j<483?1:0,run:j>=143&&j<312})
   anchor.position.copy(p);anchor.rotation.y=p.yaw
   const gait=p.grounded?p.stride:undefined
   const native=motion.draw(s,1/60,()=>pose({...p,time:s.time,dt:1/60,driving:false,steer:0,gait,feet:[0,0],
     sole:gait?(i,x,z)=>gait.solve(p,g,i,x,z,1):undefined}))
   anchor.updateMatrixWorld(true)
   if(j&&native!==last)changes++
   last=native
   if(native&&Math.abs(p.speed-1.46)<.01)walked=true
   if(native&&p.speed>5.42)ran=true
   if(!native&&p.crouch>.93)low=true
   if(!native&&!p.grounded)air=true
   if(!native&&p.wave>.24)waved=true
   bones.forEach((b,i)=>{
     b.getWorldPosition(point)
     const step=prev[i].distanceTo(point)
     if(j&&step>maxima[i]){maxima[i]=step;when[i]=j}
     if(j>693)peakIdle=Math.max(peakIdle,step)
     prev[i].copy(point)
   })
   const contact=p.runout&&p.grounded&&trace.length<5
   if(contact){
     trace.push(prev[5].z)
     forearm.push(skin.human.rig.elbowR.getWorldPosition(point).distanceTo(prev[3]))
   }
   const phase=j>=72&&j<141?'walk':j>=176&&j<216?'run':j>=399&&j<459?'low':j>698?'rest':undefined
   if(phase||contact){
     let min=Infinity
     for(const shoe of shoes)for(const i of shoe){
       body.getVertexPosition(i,point).applyMatrix4(body.matrixWorld)
       min=Math.min(min,point.y-p.y)
     }
     if(phase)steps[phase].push(min)
     if(contact)support.push(min)
   }
 }
 const mm=(n:number)=>Math.round(n*1000)
 const ranges=Object.fromEntries(Object.entries(steps).map(([name,row])=>[name,[mm(Math.min(...row)),mm(Math.max(...row))]]))
 const drift=Math.max(...trace)-Math.min(...trace)
 t.diagnostic(JSON.stringify({drift:mm(drift),support:support.map(mm),forearm:forearm.map(mm),walked,ran,low,air,waved,changes,maxima:maxima.map(mm),when,peakIdle:mm(peakIdle),ranges}))
 assert(walked&&ran&&low&&air&&waved&&changes>=4&&!last&&p.stride.mode==='idle')
 assert.equal(trace.length,5)
 assert(drift<.018&&support.every(y=>y>-.009&&y<.012),'lead foot slid or missed the road')
 assert(Math.min(...forearm)>.188,'arm collapsed at the change of controller')
 assert(maxima[0]<.145&&maxima[1]<.15&&Math.max(...maxima.slice(2))<.213)
 assert(steps.walk.every(y=>y>-.009&&y<.013)&&steps.low.every(y=>y>-.009&&y<.013))
 assert(steps.run.some(y=>y>.075)&&steps.run.some(y=>y<.008))
 assert(peakIdle<.0006&&steps.rest.every(y=>Math.abs(y)<.008))
})
