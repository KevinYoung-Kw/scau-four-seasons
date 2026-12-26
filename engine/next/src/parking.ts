// SPDX-License-Identifier: MIT
// Borrow a resident vehicle by entity id. Never move the character to a
// parking bay. The original fleet retains its index and its return pose.
import R from '@dimforge/rapier3d-compat'
import type {World} from '../../src/kernel/world'
import type {Entity,Vec} from '../../src/content/schema'
import {vehicleBody,vehicleFoot,toVehicle,vehicleQ} from '../../src/systems/riding'
import {wave,vadd} from '../../src/kernel/math'
import {Motor} from './drive'
import {Doors} from './doors'
import {dist,local,type Ground} from './ground'
import {vehicleView,disposeVehicle} from './fleet/view'
import {seatName} from './fleet/access'
import type {Mount} from './fleet/schema'
import {rig} from './hardpoints'
import type {Game,Input} from './sim'

type Model=Awaited<ReturnType<typeof vehicleView>>
type Unit={id:string,motor:Motor,doors:Doors,entity?:Entity,dz:number}
type Candidate={unit:Unit,driver:boolean,rear:boolean,score:number}
const own='@courtyard'
export function stockName(e:Entity){
 return e.id==='fleet.cart'?'cart':e.id==='clean.mint'?'clean.mint':e.view?.asset
}
// Original art is -Z forward and the movement scene is +Z forward.
// The bounding box centre is not necessarily halfway between the axles.
export function rebase(e:Entity,m?:Mount){
 const a=e.ride!.frontHub,b=e.ride!.rearHub
 if(!a||!b||!m)return 0
 const zs=m.wheels.map(w=>w.hub[2])
 return (a[2]+b[2]+Math.min(...zs)+Math.max(...zs))/2
}
export function fromCampus(e:Entity,p:Vec,yaw:number,pitch:number,roll:number,dz:number){
 return vadd(vehicleFoot(p,e.ride!,yaw,pitch,roll),toVehicle([0,0,dz],yaw,pitch,roll))
}
export function toCampus(e:Entity,c:Motor,dz:number){
 const yaw=wave(c.yaw+Math.PI),pitch=-c.pitch,roll=-c.roll
 const root=vadd([c.x,c.y,c.z],toVehicle([0,0,dz],yaw,pitch,roll),-1)
 return {yaw,pitch,roll,p:vehicleBody(root,e.ride!,yaw,pitch,roll),q:vehicleQ(yaw,pitch,roll)}
}

export class Parking{
 private units=new Map<string,Unit>()
 private boxes=new Map<string,R.Collider>()
 private byName:Map<string,Mount>
 private active:Unit
 private candidate?:Candidate
 private pending?:{unit:Unit,key:string}
 private previous?:Model
 constructor(private w:World,private g:Ground,catalog:Mount[],s:Game,private home:Model,private show:(m:Model)=>void){
   this.byName=new Map(catalog.map(m=>[m.id,m]))
   this.active={id:own,motor:s.car,doors:s.doors,dz:0}
   this.units.set(own,this.active)
   this.scan(s)
 }
 private unbox(id:string){
   const box=this.boxes.get(id)
   if(!box)return
   this.g.names.delete(box.handle)
   this.g.world.removeCollider(box,false)
   this.boxes.delete(id)
 }
 reset(){
   this.pending=undefined
   for(const id of this.boxes.keys())this.unbox(id)
   if(this.previous)disposeVehicle(this.previous.root)
   this.previous=undefined
 }
 dispose(){
   this.reset()
   disposeVehicle(this.home.root)
 }
 private read(e:Entity){
   const m=this.byName.get(stockName(e)??'')
   if(m?.id==='hn001'||!m&&stockName(e)!=='so7')return
   const v=this.w.state.vehicles[e.id]
   if(!v||v.coast||v.service||v.fall||Math.abs(v.speed)>.1||this.w.physics.stored.has(e.id))return
   const known=this.units.get(e.id)
   if(known)return known
   const dz=rebase(e,m)
   const [x,y,z]=fromCampus(e,this.w.physics.p(e.id),v.yaw,v.pitch,v.roll,dz)
   const motor=new Motor(x,y,z,wave(v.yaw+Math.PI),m)
   motor.pitch=-v.pitch;motor.roll=-v.roll
   const unit:Unit={id:e.id,entity:e,motor,doors:new Doors(motor),dz}
   this.units.set(e.id,unit)
   return unit
 }
 private put(unit:Unit){
   const {id,motor:c}=unit
   if(this.boxes.has(id))return
   const {width,height,length}=c.dims
   const hx=width*.48,hz=length*.48,hy=height*.455
   const q=vehicleQ(c.yaw,c.pitch,c.roll)
   const box=this.g.world.createCollider(R.ColliderDesc.roundCuboid(hx-.055,hy-.055,hz-.055,.055)
    .setTranslation(c.x,c.y+height*.53,c.z).setRotation({x:q[0],y:q[1],z:q[2],w:q[3]}))
   this.g.names.set(box.handle,'parked.'+id);this.boxes.set(id,box)
 }
 private scan(s:Game){
   const {p}=s
   const units=[this.units.get(own)!]
   for(const e of this.w.physics.fleet.near([p.x,p.y,p.z],26)){
     if(e.id===this.active.id)continue
     const unit=this.read(e)
     if(unit)units.push(unit)
   }
   const keep=new Set<string>()
   this.candidate=undefined
   const select=!s.onBoard&&p.grounded&&!p.seat&&!p.climb&&!s.shutting&&!this.pending&&
     !p.kick&&!p.prepare&&Math.abs(s.car.speed)<.3&&!s.canEnter(p)&&!s.canEnter(p,true)
   for(const unit of units){
     if(unit===this.active||dist(unit.motor,p)>27)continue
     keep.add(unit.id);this.put(unit)
     if(!select)continue
     const c=unit.motor,m=c.mount
     if(dist(c,p)>c.dims.length/2+2.2||Math.abs(c.y-p.y)>1)continue
     const q=local(c,c.yaw,p),bike=m?.kind==='bike'||m?.kind==='board'
     let driver=false,rear=false,score=Infinity
     for(const [index,seat] of (m??rig).seats.entries()){
       if(!m&&index===1)continue
       const [x,,z]=seat.exit
       if(!bike&&(Math.abs(x)>.1?q.x*x<0:q.z*z<0))continue
       const d=Math.hypot(q.x-(bike?Math.sign(q.x)*Math.abs(x):x),q.z-z)
       if(d>(bike?1.55:2.25))continue
       if(index)rear=true
       else driver=true
       score=Math.min(score,d)
     }
     if((driver||rear)&&score<(this.candidate?.score??Infinity))this.candidate={unit,score,driver,rear}
   }
   for(const id of this.boxes.keys())if(!keep.has(id))this.unbox(id)
   const a=this.candidate,m=a?.unit.motor.mount
   s.parked=a?{id:a.unit.id,label:a.driver?(m?seatName(m,0):'驾驶'):'乘车',rear:a.rear,driver:a.driver}:undefined
 }
 private async take(s:Game,unit:Unit,key:string){
   const job=this.pending={unit,key}
   let model:Model|undefined
   try{
     model=unit.id===own?this.home:await vehicleView(unit.motor.mount)
     if(this.pending!==job||s.onBoard||s.shutting||!s.p.grounded||s.p.climb||s.p.seat)return
     const old=this.active
     // Swap colliders before the clearance query. Only the approached
     // vehicle may leave the set of resting obstacles.
     this.unbox(unit.id);this.put(old);this.g.world.step()
     s.select(unit.motor,unit.doors,unit.entity?.id)
     const rear=key==='rear'||!s.canEnter(s.p)
     if(!s.canEnter(s.p,rear)){
       s.select(old.motor,old.doors,old.entity?.id)
       this.unbox(old.id);this.put(unit);this.g.world.step()
       s.event('boarding.blocked');return
     }
     this.active=unit;this.candidate=undefined;s.parked=undefined
     if(this.previous)disposeVehicle(this.previous.root)
     this.previous=unit.id===own?undefined:model
     this.show(model)
     model=undefined
     s.interact(rear)
     if(unit.entity&&s.trip)this.w.state.vehicles[unit.id].lastUsed=this.w.state.tick
   }catch(e){
     s.event('vehicle.loadError')
     console.error(e)
   }finally{
     if(model&&model!==this.home)disposeVehicle(model.root)
     if(this.pending===job)this.pending=undefined
   }
 }
 input(s:Game,i:Input){
   if(i.actions.includes('cancel')){
     this.pending=undefined
     return
   }
   const key=i.actions.find(k=>k==='use'||k==='rear')
   if(this.pending&&key){
     this.pending=undefined;i.actions=i.actions.filter(k=>k!==key)
     return
   }
   if(s.tick%6===0||key)this.scan(s)
   if(key&&this.candidate&&!this.pending){
     const {unit,driver,rear}=this.candidate
     if(key==='rear'&&!rear)return
     void this.take(s,unit,driver?key:'rear')
     i.actions=i.actions.filter(k=>k!==key)
   }
 }
 sync(){
   const {entity:e,motor:c,dz}=this.active
   if(!e)return
   const v=this.w.state.vehicles[e.id],q=toCampus(e,c,dz),p=this.w.physics.p(e.id)
   if(Math.hypot(q.p[0]-p[0],q.p[1]-p[1],q.p[2]-p[2])<.0001&&Math.abs(v.yaw-q.yaw)<.0001&&
      Math.abs(v.roll-q.roll)<.0002&&Math.abs(v.pitch-q.pitch)<.0002)return
   v.yaw=q.yaw;v.pitch=q.pitch;v.roll=q.roll;v.steer=c.steer
   v.wheelTravel+=c.speed/60;v.odometer+=Math.abs(c.speed/60)
   this.w.physics.warp(e.id,q.p,q.q)
 }
}
