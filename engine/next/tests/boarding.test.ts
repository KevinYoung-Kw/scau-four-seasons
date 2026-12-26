// SPDX-License-Identifier: MIT
// From engine/: node --import tsx --test next/tests/boarding.test.ts
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import test from 'node:test'
import {Quaternion,Vector3} from 'three'
import {skinCases,testSkin} from './skin'
import {Game} from '../src/sim'
import {clamp,dist,off} from '../src/ground'
import {additions} from '../src/court'
import {rig} from '../src/hardpoints'
import {boardingStep,doorStation,smooth,supports} from '../src/boarding'
import {attachments} from '../src/fleet/rider'
import type {Mount} from '../src/fleet/schema'
import {decodeClips,performer} from '../src/performance'
import {fixture} from './fixture'

const dt=1/60,source=(name:string)=>readFileSync('local/v15/rebind/'+name)
const mount=(id:string):Mount|undefined=>id==='so7'?undefined:JSON.parse(source('fleet/'+id+'.json').toString())
const modes:[string,number][]=[['so7',0],['so7',3],['wagon',1],['sedan',2],['hsparcel42',0]]

for(const file of skinCases('ning'))test(file+' · 60 Hz approach · real stride, stop before latch and plant the leading heel before folding in',async t=>{
  const bank=decodeClips(JSON.parse(gunzipSync(readFileSync('next/data/motions.bin')).toString()))
  const g=await fixture(additions)
  try{
    for(const [id,i] of modes)for(const reverse of [false,true]){
      const m=mount(id),seat=(m??rig).seats[i],side=Math.sign(seat.exit[0])
      const {scene,anchor,body,pose,soles}=await testSkin(file,model=>performer(model,bank))
      const joints=['leftUpperLeg','rightUpperLeg','leftLowerLeg','rightLowerLeg','leftFoot','rightFoot',
        'leftUpperArm','rightUpperArm','leftLowerArm','rightLowerArm','leftHand','rightHand'].map(name=>scene.getObjectByName(name)!)
      const prior=new Map<string,Quaternion>()
      const shoes=soles(.026)
      const v=new Vector3()
      const s=new Game(g,undefined,m),c=s.car,a=s.p
      // Exercise a 1.7 m approach, including a turn at each end of the walk.
      const start=c.at(seat.exit[0]+side*.96,0,seat.exit[2]-1.11)
      a.place(start);a.yaw=c.yaw-side*.17;s.preferred=i
      s.interact(i!==0)
      assert(s.trip&&s.seatIndex===i,id+' entrance unavailable')
      if(reverse){
        for(let k=0;k<420&&s.trip;k++)s.transfer()
        assert(s.ride&&!s.trip)
        s.interact()
      }
      const station=doorStation(c,i)
      let tick=0,walk=0,stop=0,opening=0,leading=0,trailing=0,bothUp=0,flight=0
      let gap=-Infinity,highLeg=0,highArm=0,legAt=0,armAt=0,step=0
      const pins=[0,0],slip:number[]=[],still:number[]=[]
      const trail=shoes.map(ids=>ids.map(()=>new Vector3(0,Infinity,0)))
      const lastLow=[Infinity,Infinity]
      let transferDeg=0,spread=Infinity
      while(s.trip&&tick<600){
        const trip=s.trip
        const prev=a.point()
        s.transfer()
        tick++
        const phase=trip.progress
        const approach=phase<=.30
        const leg=m?attachments(a,c,i,phase,trip.end,reverse):supports(a,c,side,phase,trip.end,i>=2,reverse)
        const bank=m?smooth((phase-.48)/.33):a.sit
        anchor.position.copy(a)
        anchor.rotation.set(c.pitch*bank,a.yaw,c.roll*bank,'YXZ')
        const feet:[number,number]=[0,0]
        if(approach)for(const k of [0,1]){
          const q=off(a,a.yaw,k?-.096:.096,.06)
          feet[k]=clamp(g.floor(q.x,q.z,a.y+.22,1)-a.y,-.15,.17)
        }
        pose({time:tick*dt,dt,shape:0,grounded:a.grounded,carDoor:true,transfer:phase,speed:approach?a.speed:0,travel:a.travel,
          turn:a.turn,crouch:a.crouch,landing:a.landing,air:a.air,vy:a.vy,vault:a.vault,sit:a.sit,
          driving:true,passenger:i!==0,rear:i>=2,side,steer:c.steer,kick:0,carry:0,wave:0,look:0,
          feet,gait:approach?a.stride:undefined,sole:approach?(j,x,z)=>a.stride.solve(a,g,j,x,z,1):undefined,...leg})
        const sole=shoes.map((indices,k)=>{
          let low=Infinity,dx=0,dz=0,n=0
          const prev=trail[k],now=indices.map((j)=>{
            body.getVertexPosition(j,v).applyMatrix4(body.matrixWorld)
            low=Math.min(low,v.y)
            return v.clone()
          })
          // Compare the same vertices touching the ground in both frames.
          // Heel-to-toe roll changes which vertex is lowest without sliding.
          if(phase<.455&&Math.max(low,lastLow[k])<trip.end.y+.012){
            for(let j=0;j<now.length;j++){
              if(now[j].y-low>.004||prev[j].y-lastLow[k]>.004)continue
              dx+=now[j].x-prev[j].x;dz+=now[j].z-prev[j].z;n++
            }
            if(n){
              const mm=Math.hypot(dx,dz)*1000/n
              if(a.speed>.18)slip.push(mm)
              else if(phase>.235&&phase<.334)still.push(mm)
            }
          }
          lastLow[k]=low;trail[k]=now
          return low-trip.end.y
        })
        const outside=side>0?0:1,inside=1-outside
        const lowest=Math.min(...sole)
        if(reverse&&phase<.20){
          const x=(k:number)=>anchor.worldToLocal(joints[k].getWorldPosition(new Vector3())).x
          spread=Math.min(spread,x(4)-x(5))
        }
        if(phase<=.20){
          if(a.speed>.18){
            walk++
            for(let k=0;k<2;k++)if(sole[k]<.015&&sole[1-k]>.028)pins[k]++
          }
          if(lowest>.02)flight++
          assert(a.speed<1.96)
        }
        if(phase>=.20&&phase<=.235){
          stop++
          assert(dist(a,station)<.002)
          assert.equal(a.sit,0)
        }
        if(!opening&&c.door>.005)opening=tick
        if(phase>=.225&&phase<.455){
          gap=Math.max(gap,lowest)
          assert(!a.sit)
        }
        if(phase>=.455&&phase<=.633&&c.mount?.id!=='hsparcel42'){
          if(sole[inside]>.12&&sole[outside]<.015)leading++
          if(lowest>.02)bothUp++
        }
        if(phase>.638&&phase<.75&&sole[outside]>.12&&Math.abs(sole[inside]-seat.feet[inside][1])<.019)trailing++
        step=Math.max(step,Math.hypot(a.x-prev.x,a.y-prev.y,a.z-prev.z))
        for(const j of joints){
          const before=prior.get(j.name)
          if(before){
            const deg=before.angleTo(j.quaternion)*180/Math.PI
            if(/Leg|Foot/.test(j.name)){
              if(phase>.235)transferDeg=Math.max(transferDeg,deg)
              if(deg>highLeg){highLeg=deg;legAt=phase}
            }else if(deg>highArm){highArm=deg;armAt=phase}
          }
          prior.set(j.name,j.quaternion.clone())
        }
      }
      slip.sort((a,b)=>a-b)
      const p95=slip[Math.floor(.95*slip.length)],stillPeak=Math.max(...still)
      t.diagnostic(JSON.stringify({id,i,reverse,tick,walk,pins,stop,opening,flight,leading,trailing,bothUp,
        slipP95MM:+p95.toFixed(2),slipMaxMM:+slip.at(-1)!.toFixed(2),stillPeakMM:+stillPeak.toFixed(2),transferDeg:Math.ceil(transferDeg),
        supportMM:Math.round(gap*1000),rootMM:Math.round(step*1000),peakLeg:[Math.round(highLeg),+legAt.toFixed(3)],peakArm:[Math.round(highArm),+armAt.toFixed(3)]}))
      assert(s.ride!==reverse&&!s.trip)
      if(reverse){
        assert(walk>20&&opening>0&&stop>=12)
        assert(spread>.09,'exiting shoes crossed or collided')
      }else assert(walk>42&&opening>walk+stop&&stop>=25)
      assert(slip.length>15&&p95<2.5&&slip.at(-1)!<6&&stillPeak<4,'planted shoes slipped')
      assert(transferDeg<32,'swinging knee came too close to the hip')
      assert(pins.every(n=>n>=6),'both legs must take actual steps')
      assert(flight<=3&&gap<.017)
      if(id!=='hsparcel42')assert(leading>10&&trailing>4&&bothUp===0,'the outside foot left too soon')
      assert(step<.095&&highLeg<50&&highArm<60)
      // A reversed clock must sample the exact same approach and settle times.
      for(const phase of [.025,.081,.19,.244,.445,.573,.75,.93]){
        const u=boardingStep(c,i,phase,start,station,c.yaw,reverse,true,dt)
        const old=boardingStep(c,i,u,start,station,c.yaw,reverse,false,dt)
        assert(Math.abs(old-phase)<1e-8)
      }
    }
  }finally{g.world.free()}
})
