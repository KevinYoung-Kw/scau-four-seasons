// SPDX-License-Identifier: MIT
import {surfaceFor} from '../../src/content/surface'
import type {Vec} from '../../src/content/schema'
import type {World} from '../../src/kernel/world'
import {wave} from '../../src/kernel/math'
import {encounters,traffic} from './encounters'
import {MotionClock} from './presentation'
import type {View} from '../../src/view/scene'
import type {HUD} from '../../src/ui/hud'
import {face} from '../../src/systems/facing'
import type {Controls} from '../../src/app/input'
import type {CampusBody} from './body'
import type {Person} from './sim'
import {createMovement} from './main'
import {h,site} from './court'
import type {Box} from './ground'

export function startAtCourtyard(w:World){
 const [x,z,yaw]=site.start,a=w.actor
 a.p=[x,h,z];a.yaw=wave(yaw+Math.PI);a.facing=face(a.yaw)
 w.physics.place(a.p)
 w.state.lastSafe=w.view
}

export async function connect(w:World,view:View,student:CampusBody,atLink=false){
 const boxes:Box[]=[]
 for(const e of w.def.entities){
   const b=e.body
   if(b?.mode==='fixed'&&b.shape==='box')boxes.push([e.id,...e.p,...b.size,b.rotation??e.yaw??0])
 }
 const runtime=await createMovement({w,scene:view.scene,renderer:view.renderer,data:surfaceFor(w.def)!,boxes,student})
 // Query only existing residents. Their identity, itinerary and renderer
 // stay with World.society and View.neighbours.
 const neighbours=()=>Object.values(w.state.social?.people??{}).map(a=>({
   x:a.p[0],y:a.p[1],z:a.p[2],crouch:0
 } as Person))
 const input=runtime.input
 const clock=new MotionClock(),respond=encounters(w)
 let ui:HUD|undefined
 const blocked=()=>!!(ui?.paused||ui?.editing||ui?.phone.open&&!ui.walkingPhone||ui?.worldMap.open||view.transit?.active)
 function write(initial:boolean):Vec{
   const a=w.actor,s=runtime.game(),p=s.p
   const q:Vec=[p.x,p.y,p.z]
   const delta:Vec=[p.x-a.p[0],p.y-a.p[1],p.z-a.p[2]]
   a.p=q;a.yaw=wave(input.yaw+Math.PI);a.pitch=-input.pitch
   if(initial||!a.facing)a.facing=face(p.yaw+Math.PI)
   else {a.facing.yaw=wave(p.yaw+Math.PI);a.facing.rate=p.turn}
   a.grounded=p.grounded
   a.helmet=p.helmet
   a.v=s.ride?[Math.sin(s.car.yaw)*s.car.speed,0,Math.cos(s.car.yaw)*s.car.speed]:[p.vx,p.vy,p.vz]
   if(initial||Math.hypot(...delta)>2)w.physics.place(q)
   else{w.physics.ensure(q);w.physics.follow(q)}
   return delta
 }
 function arrive(){
   const a=w.actor,s=runtime.game(),p=s.p
   p.place({x:a.p[0],y:a.p[1],z:a.p[2]});p.last=p.point()
   input.yaw=p.yaw=wave(a.yaw+Math.PI)
   view.first=input.first=false;input.pitch=.196;s.refresh()
 }
 if(atLink)arrive()
 write(true)
 w.movement={traffic:()=>traffic(runtime.game()),vehicle:()=>runtime.game().vehicleId,riding:()=>{
   const s=runtime.game()
   return {phase:s.trip?'transfer':s.ride?'riding':Math.abs(s.car.speed)>.1?'coasting':'parked',speed:s.car.speed}
 },tick:(travelled)=>{
   if(travelled){runtime.restart();arrive();clock.reset()}
   if(blocked())runtime.settle()
   else{
     runtime.game().residents=neighbours
     clock.advance(runtime.step)
   }
   const step=write(false)
   if(!blocked())respond(runtime.game())
   return step
 }}
 view.movement=(dt,fraction)=>{
   runtime.frame(dt,clock.phase(fraction))
   view.camera.copy(runtime.camera)
   view.camera.updateProjectionMatrix()
   view.camera.updateMatrixWorld()
   view.landscape?.focus(w.actor.p,0)
 }
 return {
   attach(hud:HUD,native:Controls){
     ui=hud
     input.bind(native,hud,view,runtime.game,blocked)
   },
   overlays(){if(blocked())input.clear()}
 }
}
