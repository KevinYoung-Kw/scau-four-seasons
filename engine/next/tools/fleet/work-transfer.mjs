// SPDX-License-Identifier: MIT
// Diagnostic driver shared by WebGL and skin/mesh regression. Match the
// frame used by main.ts and use the actual shipped three-wheeler binder.
import * as T from 'three'
import {Motor} from '../../src/drive.ts'
import {Person} from '../../src/sim.ts'
import {makePose} from '../../src/pose.ts'
import {attachments,rider,seconds} from '../../src/fleet/rider.ts'
import {bindMount} from '../../src/fleet/render.ts'

export function transfer(m,model,vehicle){
  const c=new Motor(0,0,0,0,m),seat=m.seats[0]
  const view=bindMount(m,vehicle)
  const start=c.at(seat.exit[0]+.53,0,seat.exit[2]-.67),landing=c.at(...seat.exit)
  const arrival=Math.atan2(-start.x,-start.z),a=new Person(0,start.x,start.z,arrival)
  const anchor=new T.Group()
  anchor.add(model)
  const pose=makePose(model),count=60*seconds(m,0,start,landing)
  const exitCount=60*seconds(m,0,landing,landing),lock=c.axles.rack(1,0)
  let elapsed=0
  function step(t,steer=0,reverse=false){
    c.steer=steer
    rider(c,a,t,0,reverse?landing:start,landing,reverse?c.yaw:arrival,reverse)
    const q=attachments(a,c,0,t,landing)
    anchor.position.set(a.x,a.y,a.z)
    anchor.rotation.set(0,a.yaw,0,'YXZ')
    pose({dt:1/60,time:elapsed/60,travel:a.travel,speed:a.speed,turn:a.turn,crouch:0,air:0,vy:0,shape:0,
      vault:0,sit:a.sit,driving:true,openMount:true,bars:true,side:1,steer,transfer:t,passenger:false,
      kick:0,carry:0,wave:0,look:0,feet:[0,0],...q})
    elapsed++
    view.update({steer,speed:0,first:false,brake:false,lights:false,doors:[],wheels:[],crank:0})
    anchor.updateMatrixWorld(true)
    view.root.updateMatrixWorld(true)
    return q
  }
  return {step,count,exitCount,lock,anchor,root:view.root}
}
