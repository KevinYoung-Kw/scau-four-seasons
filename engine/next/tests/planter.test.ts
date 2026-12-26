// SPDX-License-Identifier: MIT
// node --import tsx --test next/tests/planter.test.ts
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import test from 'node:test'
import {Vector3} from 'three'
import {fixture} from './fixture'
import {testSkin} from './skin'
import {Person} from '../src/sim'
import {local} from '../src/ground'
import {detect,stepTraverse} from '../src/traversal'
import {contactFrame} from '../src/scramble'
import {decodeClips,performer} from '../src/performance'

test('Zijing bridge · step up the planter end, stride across its sides and clear the low rail',async()=>{
 const g=await fixture()
 const bank=decodeClips(JSON.parse(gunzipSync(readFileSync('next/data/motions.bin')).toString()))
 const {scene,anchor,body,pose,joint,soles,hands}=await testSkin('player',model=>performer(model,bank))
 const sole=soles(.035).flat(),palms=hands().flat(),v=new Vector3(),mm=(n:number)=>Math.round(1000*n)
 try{
   for(const [x,z,yaw,width,speed] of [
     [559.4,475.04,-Math.PI/2,3,1.45], [559.94,475.04,-Math.PI/2,3,3.83],
     [557,475.54,Math.PI,.52,1.45], [557,476.214,Math.PI,.52,3.83],
     [554,474.4,0,.52,3.83], [554,477.94,Math.PI,.06,3.83]
   ]){
     g.focus([{x,z}])
     const a=new Person(0,x,z,yaw)
     a.y=g.floor(x,z,4.1)
     a.speed=speed;a.vx=speed*Math.sin(yaw);a.vz=speed*Math.cos(yaw)
     const t=detect(g,a,true)
     assert(t,'missing lip at '+[x,z])
     assert.equal(t.kind,width>1?'mount':'vault')
     a.climb=t
     let minHand=2,clear=2,knee=-1,arm=-1,frame=-1
     const support:Vector3[]=[],recovery:Vector3[]=[]
     for(let j=0;j<t.ticks;j++){
       const status=stepTraverse(g,a,false,false)
       if(status==='done')break
       assert.equal(status,'active')
       anchor.position.set(a.x,a.y,a.z);anchor.rotation.y=a.yaw
       pose({time:j/60,dt:1/60,hold:contactFrame(a),grounded:false,speed:0,travel:0,turn:0,crouch:0,air:0,vy:0,vault:a.vault,sit:0,driving:false,steer:0,kick:0,carry:0,wave:0,look:0,feet:[0,0]})
       const travel=(p:Vector3)=>local(t.edge,t.angle,p).z
       const l=joint('leftHand'),r=joint('rightHand')
       for(const i of palms){
         body.getVertexPosition(i,v).applyMatrix4(body.matrixWorld)
         minHand=Math.min(minHand,v.y-t.edge.y)
       }
       if(a.vault>.435&&a.vault<.787)support.push(joint('leftFoot'))
       if(a.vault>.912)recovery.push(joint('rightFoot'))
       if(a.vault>.2&&a.vault<.42){
         knee=Math.max(knee,scene.getObjectByName('leftLowerLeg')!.getWorldPosition(v).y-t.edge.y)
         arm=Math.max(arm,travel(r)-travel(l))
       }
       for(const i of sole){
         body.getVertexPosition(i,v).applyMatrix4(body.matrixWorld)
         const d=travel(v)
         if(d>.003&&d<width-.003&&v.y-t.edge.y<clear){clear=v.y-t.edge.y;frame=j}
       }
     }
     assert(a.grounded&&!a.climb)
     const drift=(path:Vector3[])=>Math.max(...path.map(q=>q.distanceTo(path[0])))
     console.info({x,z,ticks:t.ticks,hand:mm(minHand),sole:mm(clear),knee:mm(knee),arm:mm(arm),settle:mm(drift(recovery))})
     assert(minHand>.065,'hand dipped to shelf on a foot-led crossing')
     assert(arm>.19&&knee>.29,'missing opposite arm swing or leading knee')
     assert(clear>-.009&&clear<1,'shoe clipped or missed lip at frame '+frame)
     if(t.kind==='mount'){
       assert(clear<.036,'leading foot missed top')
       assert(drift(support)<.014,'foot slid while supporting step up')
     }
     assert(recovery.length>=3&&drift(recovery)<.02,'trailing shoe slid back at handoff')
   }
 }finally{g.world.free()}
})
