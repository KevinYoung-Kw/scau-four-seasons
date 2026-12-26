// SPDX-License-Identifier: MIT
// A trip reserves one specific person. Until their feet cross the sill
// they still walk with the usual controller and can abandon the approach.
import {rider,seconds} from './fleet/rider'
import {boardingStep,board,aperture} from './boarding'
import type {Game,Person} from './sim'
import {delta,dist,local,clamp,type P} from './ground'
import {step as dt,spec} from './drive'

export class Passenger{
 guest?:Person
 phase:'approach'|'enter'|'seated'|'leave'='approach'
 timeout=0
 progress=0
 door=0
 from?:P
 private arrival=0
 constructor(private s:Game){}
 private candidates(door:P){
   const s=this.s
   return s.others.filter(a=>a.grounded&&!a.seat&&!a.climb&&!a.kick&&a.sit===0&&
    (s.mount?.kind==='cart'||local(s.car,s.car.yaw,a).x<(s.mount?-s.mount.width*.44:-.9))&&dist(a,door)<10&&Math.abs(a.y-door.y)<.38&&
    a.intent.availableForRide===true&&
    s.g.clear({...a,y:a.y+.73},{...door,y:door.y+.73},.239))
   .sort((a,b)=>dist(a,door)-dist(b,door))
 }
 get occupied(){return !!this.guest&&this.phase!=='approach'}
 get label(){
   if(this.guest)return this.phase!=='seated'?'取消':Math.abs(this.s.car.speed)<.48&&!this.s.trip&&this.s.exit(-1)?'请下车':''
   if(!this.s.ride||Math.abs(this.s.car.speed)>.4||this.s.trip)return ''
   const door=this.s.exit(-1)
   return door&&this.candidates(door).length?'邀同学上车':''
 }
 private forget(){
   const a=this.guest!
   a.sit=a.speed=a.vx=a.vz=0;a.intent={vx:0,vz:0,reason:'返回校园'}
   this.s.event(this.phase==='leave'?'guest.leave':'guest.cancel',a.id)
   this.door=0;this.guest=undefined;this.progress=0;this.from=undefined
 }
 toggle(){
   const s=this.s
   if(!this.guest){
     if(!s.companion||!s.ride||s.trip||Math.abs(s.car.speed)>.4)return
     const door=s.exit(-1)
     if(!door)return
     const a=this.candidates(door)[0]
     if(!a)return
     this.guest=a;this.phase='approach';this.timeout=s.time+7.5
     a.wave=.001;s.event('guest.invite',a.id)
   }else if(this.phase==='approach')this.forget()
   else if(this.phase==='leave')this.phase='enter'
   else if(Math.abs(s.car.speed)<.65&&s.exit(-1)&&!s.trip){
     this.phase='leave'
   }
 }
 update(){
   const a=this.guest
   if(!a)return
   const s=this.s,c=s.car
   const door=s.exit(-1)
   if(this.phase==='approach'){
     if(!door||!s.ride||s.trip||s.time>this.timeout||Math.abs(c.speed)>.68){this.forget();return}
     const d=dist(door,a),k=Math.min(1.96/(d+.001),5)
     a.intent={vx:(door.x-a.x)*k,vz:(door.z-a.z)*k,reason:'走向副驾'}
     if(d>.13||Math.abs(c.speed)>.3)return
     a.speed=a.vx=a.vz=a.wave=0
     this.phase='enter';this.from=a.point();this.arrival=a.yaw

   }
   if(this.phase==='leave'&&(!door||Math.abs(c.speed)>.48))this.phase='enter'
   const start=this.from!
   if(door)Object.assign(start,door)
   const last=this.progress
   const before=a.point(),old=this.door,enter=this.phase!=='leave'
   const sedan=!s.mount||s.mount.kind==='car'
   this.progress=sedan?boardingStep(c,1,last,start,start,this.arrival,!enter,enter,dt):
      clamp(last+(enter?1:-1)*dt/seconds(s.mount!,1,start,start))
   const t=this.progress
   this.door=aperture(t)
   if(s.mount)rider(c,a,t,1,start,start,this.arrival,this.phase==='leave')
   else board(c,a,t,-1,start,start,this.arrival,this.phase==='leave')
   if(sedan&&t<=.3)s.approachCar(a,before,t)
   if(!s.mount||s.mount.seats[1].door!==undefined)s.doorSound(old,this.door,a)
   a.intent={vx:0,vz:0,reason:t===1?'同乘':this.phase==='leave'?'下车':'上车'}
   a.look=t===1?.34*Math.sin(s.time*.91):0
   if(t===1&&last<1){s.event('guest.enter',a.id);this.phase='seated'}
   if(t===0){this.forget()}
   else if(this.phase==='seated'&&!s.onBoard&&Math.abs(c.speed)<.25&&door)this.toggle()
 }
}
