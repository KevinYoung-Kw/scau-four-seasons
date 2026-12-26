// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {Vector3} from 'three'
import {testSkin} from './skin'
import {decodeClips,performer} from '../src/performance'
import {initJoints} from '../src/jolt'
import {Person} from '../src/sim'
import {pace} from '../src/locomotion'

test('Public skin keeps the shoes down, wrists above the knees and palm upright through the greeting',async t=>{
 t.mock.method(globalThis,'fetch',async()=>new Response(new Uint8Array(readFileSync('next/data/joints.wasm'))))
 await initJoints()
 const bank=decodeClips(JSON.parse(gunzipSync(readFileSync('next/data/motions.bin')).toString()))
 const {pose,body,hands,soles}=await testSkin('player',m=>performer(m,bank))
 const v=new Vector3(),a=new Person(0,0,0,0)
 const palms=hands(),shoes=soles(.035)
 const joint=(name:string)=>body.skeleton.bones.find(b=>b.name===name)!.getWorldPosition(new Vector3())
 const sole=(i:number)=>({x:i?-.081:.081,z:i?-.076:-.14,yaw:i?-.054:.054,
   height:0,locked:true,load:1,clearance:0,pitch:0,guide:1})
 let travel=0,left=Infinity,right=-Infinity,clearance=1,prev:Vector3|undefined
 let last=0,reversals=0,dir=0,peak=0,rest=0
 for(let j=-30;j<=245;j++){
   const u=Math.max(0,Math.min(1,j/(pace.lower*60),(103-j)/(pace.rise*60)))
   const wave=Math.min(1,Math.max(0,(j-110)/(pace.wave*60)))
   pose({...a,crouch:u*u*(3-2*u),time:(j+31)/60,wave,dt:1/60,driving:false,steer:0,feet:[0,0],sole})
   const tips=joint('tipsR'),hip=joint('hip'),head=joint('head')
   if(j===0){
     rest=hip.y
     const shoulder=joint('armR')
     assert(head.y-shoulder.y>.123&&head.y-shoulder.y<.19)
     assert(Math.abs(shoulder.y-joint('armL').y)<.022)
   }
   if(u===1){
     assert(rest-hip.y>.265&&rest-hip.y<.368)
     assert(head.z-hip.z<.286&&head.y-hip.y>.505)
     for(const i of [0,1]){
       const knee=joint(i?'shinR':'shinL')
       for(const id of palms[i])clearance=Math.min(clearance,
         body.getVertexPosition(id,v).applyMatrix4(body.matrixWorld).distanceTo(knee))
       let floor=1
       for(const id of shoes[i])floor=Math.min(floor,body.getVertexPosition(id,v).applyMatrix4(body.matrixWorld).y)
       assert(Math.abs(floor)<.018,'shoe height '+floor)
     }
   }
   if(wave>.237&&wave<.693){
     const wrist=joint('handR')
     assert(tips.y-wrist.y>.061&&wrist.y>head.y-.158,'drooping wrist')
     const x=tips.x-joint('armR').x
     if(last&&Math.abs(x-last)>.003){
       const d=Math.sign(x-last)
       if(dir&&dir!==d)reversals++
       dir=d
     }
     last=x;left=Math.min(left,x);right=Math.max(right,x)
   }
   if(prev){
     const step=tips.distanceTo(prev)
     if(wave)peak=Math.max(peak,step)
     else travel=Math.max(travel,step)
   }
   prev=tips
 }
 const sweep=right-left
 t.diagnostic(JSON.stringify({clearance,travel,peak,reversals,sweep}))
 assert(clearance>.10,'fingertips through knee')
 assert(travel<.044&&peak<.066,'abrupt hand motion')
 assert(reversals>=2&&reversals<=5&&sweep>.103,'wrist cadence')
})
