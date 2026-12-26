// SPDX-License-Identifier: MIT
// From engine/: node --import tsx --test next/tests/door-path.test.ts
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {Vector3} from 'three'
import {aperture,board,boardingStep,closer,doorStation,supports} from '../src/boarding'
import {attachments,rider} from '../src/fleet/rider'
import type {Mount} from '../src/fleet/schema'
import {Motor} from '../src/drive'
import {rig} from '../src/hardpoints'
import {Person} from '../src/sim'
import {delta,dist,off} from '../src/ground'

test('27 car places · latch-free approach, reversible open-door exit and manual close around the measured hinge',()=>{
  let places=0
  for(const id of ['so7','cove','wagon','sedan','hatch','fastback','hsparcel42']){
    const m:Mount|undefined=id==='so7'?undefined:JSON.parse(readFileSync('local/v15/rebind/fleet/'+id+'.json','utf8'))
    const c=new Motor(-17,3.6,27,-2.25,m)
    c.pitch=-.038;c.roll=.022
    for(const [i,seat] of (m??rig).seats.entries()){
      const d=m?m.doors[m.seats[i].door!]:rig.doors[i]
      const side=Math.sign(d.hinge[0])
      const end=c.at(seat.exit[0],seat.exit[1],seat.exit[2]),start=c.at(seat.exit[0]+side*.69,0,seat.exit[2]-.71)
      const a=new Person(0,start.x,start.z,1.49)
      a.place(start)
      places++
      for(const reverse of [false,true]){
        const yaw=reverse?c.yaw:1.49
        let u=reverse?1:0
        let ticks=0,braced=0,pulled=0
        while(ticks++<420){
          const last=u
          u=boardingStep(c,i,last,start,end,yaw,reverse,!reverse,1/60,true)
          const open=aperture(u,true)
          if(u<.78)assert.equal(open,1)
          if(u>.955)assert.equal(open,0)
          if(u>0&&u<1){
            const undo=boardingStep(c,i,u,start,end,yaw,reverse,reverse,1/60,true)
            assert(Math.abs(undo-last)<1e-7)
          }
          if(m)rider(c,a,u,i,start,end,yaw,reverse,true)
          else board(c,a,u,side,start,end,yaw,reverse,i>=2,true)
          const f=m?attachments(a,c,i,u,end,reverse,true):supports(a,c,side,u,end,i>=2,reverse,true)
          if(u<.49){
            assert.equal(f.reachWeight,0)
            assert.equal(f.closeWeight,0)
            if(u>.20&&u<.433){
              assert(dist(a,doorStation(c,i))<1e-5)
              assert(Math.abs(a.y-end.y)<1e-5)
            }
          }
          if(u>.56&&f.reachWeight!>.93)braced++
          if(u>.72&&f.closeWeight!>.95)pulled++
          if(u===0||u===1)break
        }
        assert(ticks<420&&braced>3&&pulled>10)
        assert.equal(u,reverse?0:1)
        assert.equal(a.sit,reverse?0:1)
      }
      // Compose the actor-space wrist back into the car's pitched, banked
      // world frame. Its offset must rotate with the panel, not the torso.
      a.place(start);a.yaw=1.49
      for(const open of [0,.19,.5,.89,1]){
        const {reach,reachYaw}=closer(c,i,open,a)
        const hand=off(a,a.yaw,reach[0],reach[2])
        const hinge=new Vector3(...d.hinge),axis=new Vector3(...d.axis).normalize()
        const angle=('angle' in d?d.angle:-side*rig.limits.doorAngle)*open
        const target=new Vector3(...d.handle).add(new Vector3(side*.086,.073,-.004))
        target.sub(hinge).applyAxisAngle(axis,angle).add(hinge)
        const world=c.at(target.x,target.y,target.z)
        assert(dist(hand,world)<1e-6&&Math.abs(a.y+reach[1]-world.y)<1e-6)
        assert(Math.abs(delta(a.yaw+reachYaw-c.yaw-angle))<1e-6)
      }
    }
  }
  assert.equal(places,27)
})
