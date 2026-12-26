// SPDX-License-Identifier: MIT
import {Vector3} from 'three'
import {closer} from './boarding'
import {clamp,delta,dist,local,off,type XZ} from './ground'
import {step} from './drive'
import type {Game} from './sim'
import type {PoseFrame} from './pose'
const smooth=(t:number)=>clamp(t)**2*(3-2*clamp(t))

// Circle the free edge of the door, then approach its OUTSIDE face. A
// straight line to the handle can wedge the actor between panel and car.
export class DoorPush{
 private hand=1
 private weight=0
 private start:number
 private time=0
 private elapsed=0
 private released=false
 private blocked=0
 private route:XZ[]=[]
 private face=0
 constructor(readonly seat:number,private game:Game){
   const {p,doors}=game
   this.start=doors.angle(seat)
   const panel=doors.panel(seat)
   if(!panel){this.released=true;return}
   const {turn,side,at,pull,width}=panel
   const forward=new Vector3(0,0,1).applyQuaternion(turn)
   const yaw=Math.atan2(forward.x,forward.z)
   this.face=yaw-side*Math.PI/2
   this.hand=-side
   const from=local(at,yaw,p),grip=local(at,yaw,pull),tip=-width/2
   const point=(x:number,z:number)=>off(at,yaw,x*side,z)
   if(side*from.x<.255){
     if(from.z>tip-.31)this.route.push(point(-.19,tip-.418))
     this.route.push(point(.283,tip-.325))
   }
   this.route.push(point(.354,grip.z-.191))
 }
 pose():Partial<PoseFrame>{
   const {car,p,doors}=this.game
   return {...closer(car,this.seat,doors.angle(this.seat),p),reachWeight:this.weight,side:this.hand,shutting:this.weight}
 }
 advance(interrupt:boolean){
   const s=this.game,{p,doors}=s
   const old=doors.angle(this.seat)
   this.elapsed+=step
   if(!this.released&&(interrupt||this.elapsed>4.8)){
     this.released=true;s.event('door.release')
   }
   if(this.released){
     this.weight=clamp(this.weight-step*6)
     return this.weight>0
   }
   if(!this.time){
     const target=this.route[0],d=dist(target,p)
     const last=this.route.length===1
     const dir=Math.atan2(target.x-p.x,target.z-p.z)
     const yaw=last&&d<.19?this.face:dir
     const speed=last&&d<.015?0:Math.min(1.52,d*(last?9:15))
     const v=off({x:0,z:0},dir,0,speed)
     s.walk(p,{vx:v.x,vz:v.z,yaw,reason:'走向车门'})
     if(!last){
       if(d<.106)this.route.shift()
       return true
     }
     if(d>.024||p.speed>.08||Math.abs(delta(this.face-p.yaw))>.075)return true
     if(!doors.clear(this.seat,old,0,s.g,[p])){s.event('door.blocked');return false}
   }else{
     p.speed=p.vx=p.vz=0
     p.stride.advance(p,s.g,0,()=>{})
   }
   const t=this.time+step
   // Settle the last walking step before the hand takes the panel. Let
   // go once the moving sheet has acquired momentum beyond arm's reach.
   this.weight=smooth((t-.2)/.35)*(1-smooth((t-.63)/.185))
   const next=this.start*(1-smooth((t-.57)/.51))
   if(next<old&&!doors.clear(this.seat,old,next,s.g,[p,...s.walkers()])){
     this.blocked+=step
     if(this.blocked>.25){this.released=true;s.event('door.blocked')}
     return true
   }
   this.time=t
   doors.set(this.seat,next)
   s.doorSound(old,next,p)
   if(t<1.1)return true
   s.event('door.close')
   return false
 }
}
