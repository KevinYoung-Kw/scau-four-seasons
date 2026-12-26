// SPDX-License-Identifier: MIT
import {availability,approachSeat,seatName,stepOffSpace} from './fleet/access'
import {HZ} from '../../src/kernel/protocol'
import {helmetBike,scooterClock,placeScooter} from './fleet/helmet'
import {rider,seconds} from './fleet/rider'
import type {Mount} from './fleet/schema'
import {rig} from './hardpoints'
import {Doors} from './doors'
import {DoorPush} from './handle'
import {Motor,step as dt} from './drive'
import {controlDescent,detect,stepTraverse,type Traverse} from './traversal'
import {Ground,off,local,dist,clamp,delta,approach,type P,type XZ} from './ground'
import {site,h,seats as furniture,waypoints} from './court'
import {pace,steer,ease,type Dimensions} from './locomotion'
import {Stride} from './stride'
import {canStepOff,boardingStep,board,aperture,stancePoint} from './boarding'
import {Chauffeur} from './chauffeur'
import {Passenger} from './passenger'
import {Mind,type Intent} from './mind'
import {kickToe,seatHipY} from './pose'
import R from '@dimforge/rapier3d-compat'

const pi=Math.PI
const blend=(a:number,b:number,t:number)=>a+(b-a)*t
const smooth=(v:number)=>clamp(v)**2*(3-2*clamp(v))
const direction=(a:XZ,b:XZ)=>Math.atan2(b.x-a.x,b.z-a.z)
const mix=(a:P,b:P,t:number)=>({x:blend(a.x,b.x,t),y:blend(a.y,b.y,t),z:blend(a.z,b.z,t)})
type Trip={scooter?:ReturnType<typeof scooterClock>,initial?:number,keepOpen?:boolean,bail?:boolean,blocked?:number,start:P,end:P,progress:number,enter:boolean,angle:number}
type Seat=typeof furniture[number]
export type Input={move:number,left:number,yaw:number,run:boolean,brake:boolean,actions:string[]}
export const blank=():Input=>({move:0,left:0,yaw:0,run:false,brake:false,actions:[]})
export class Person{
 dimensions?:Dimensions
 get scale(){return this.id?1-.033+(this.id*7%11)*.012:1}
 support=1;helmet?:string
 y=h;vx=0;vz=0;vy=0;speed=0;travel=0;turn=0;look=0
 crouch=0;low=false;standPending=false;grounded=true;air=0;wave=0;kick=0;carry=0;vault=0;sit=0
 crouchPhase=0;windup=0
 pressing=0;falling=0;touch=0;departure=0;nextFoot=0
 takeoff?:number;runout=false
 descent?:{floor:number,treadAxis?:number}
 canCatch=false
 stride=new Stride();pause=0;landing=0;prepare=0;edge=0;clock=0;request=0
 seat?:Seat;chairFrom?:P;up=false
 climb?:Traverse
 pull=false;drop=false
 mind?:Mind;intent:Intent={vx:0,vz:0,reason:'观察'}
 last:P
 constructor(readonly id:number,public x:number,public z:number,public yaw:number){
  this.last=this.point()
  if(id)this.mind=new Mind(id)
 }
 point(){return {x:this.x,y:this.y,z:this.z}}
 place(p:P){this.x=p.x;this.y=p.y;this.z=p.z}
}
type Sound=(kind:string,x:number,z:number,gain?:number)=>void
export class Game{
 p=new Person(0,site.start[0],site.start[1],site.start[2])
 car=new Motor(site.car[0],h,site.car[1],site.car[2])
 ball={x:site.ball[0],z:site.ball[1],y:h+.12,vx:0,vy:0,vz:0,held:false,rotation:0}
 others:Person[]
 seats:Seat[]
 guest=new Passenger(this)
 chauffeur=new Chauffeur(this)
 doors:Doors
 shutting?:DoorPush
 residents:()=>Person[]=()=>[]
 walkers(){
   return this.practice?this.others.filter(a=>!(a===this.chauffeur.driver&&this.chauffeur.occupied||a===this.guest.guest&&this.guest.occupied)):this.residents()
 }
 vehicleId?:string
 parked?:{id:string,label:string,rear:boolean,driver:boolean}
 get mount(){return this.car.mount}
 select(car:Motor,doors:Doors,id?:string){
   this.car=car;this.doors=doors;this.vehicleId=id
   this.side=1;this.rear=false;this.chosen=0;this.preferred=-1
   this.lastCar={x:car.x,y:car.y,z:car.z,yaw:car.yaw}
 }
 get hinged(){return !this.mount||this.mount.kind==='car'}
 get nearDoor(){
   return this.onBoard||this.p.seat||this.p.climb||!this.p.grounded||this.shutting||this.ball.held||Math.abs(this.car.speed)>.25?undefined:this.doors.nearest(this.p)
 }
 chosen=0
 preferred=-1
 rear=false
 fx(k:string,x:number,z:number){this.sound(k,x,z)}
 tick=0;time=0;ride=false;trip?:Trip;side=1;horn=0;buffer=0
 events:{tick:number,name:string,who:number}[]=[]
 lastCar={x:this.car.x,z:this.car.z,y:h,yaw:this.car.yaw}
 constructor(public g:Ground,private sound:Sound=()=>{},mount?:Mount,readonly practice=true){
   this.others=practice?site.pupils.map(([x,z,a],i)=>new Person(i+1,x,z,a)):[]
   this.seats=practice?furniture.map(s=>({...s})):[]
   if(mount){
     const c=this.car=new Motor(site.car[0],h,site.car[1]+(mount.width>2.8?.98:0),site.car[2],mount)
     this.lastCar={x:c.x,z:c.z,y:h,yaw:c.yaw}
     const exit=mount.seats[0]?.exit??[mount.width/2+.64,0,0]
     const start=c.at(exit[0]+Math.sign(exit[0])*.53,0,exit[2]-.67)
     this.p.place(start)
     this.p.yaw=direction(start,c)
   }
   this.doors=new Doors(this.car)
   this.refresh()
   for(const a of [this.p,...this.others]){
     a.y=this.g.floor(a.x,a.z,h+.25)
     a.last=a.point()
   }
 }
 refresh(){this.g.focus(this.practice?[this.car,this.p,this.ball,...this.others]:[this.car,this.p]);this.g.nav?.update(this.car)}
 event(name:string,who=0){
   this.events.push({tick:this.tick,name,who})
   if(this.events.length>100)this.events.shift()
 }
 get onBoard(){return !!this.trip||this.ride}
 get seatIndex(){return this.mount?this.chosen:(this.rear?2:0)+(this.side<0?1:0)}
 get seatPoint(){
   if(helmetBike(this.mount))return this.car.at(0,0,0)
   const [x,y,z]=(this.mount??rig).seats[this.seatIndex].hip
   return this.car.at(x,y-seatHipY,z)
 }
 get ridingSeat(){return (this.mount??rig).seats[this.seatIndex]}
 get riderYaw(){return this.mount?.seats[this.seatIndex]?.yaw??0}
 get label(){return this.mount?seatName(this.mount,this.seatIndex):this.rear?this.side===1?'左后座':'右后座':'驾驶'}
 get companion(){return this.practice&&(!this.mount||this.mount.seats.length>1)}
 exit(side:number,rear=false,exact?:number){
   if(this.mount)return availability(this.g,this.car,exact??(rear?this.chosen:side<0?1:0),side)
   const index=(rear?2:0)+(side<0?1:0)
   const door=rig.doors[index]
   const q=this.car.at(...(door.exit as readonly [number,number,number]))
   q.y=this.g.floor(q.x,q.z,q.y+.44,2.4)
   if(!isFinite(q.y)||!this.g.safe(q))return
   const stance=stancePoint(this.car,side,rear)
   stance.y=this.g.floor(stance.x,stance.z,stance.y+.43,2.4)
   if(!Number.isFinite(stance.y)||Math.abs(q.y-stance.y)>.18||!this.g.safe(stance))return
   // Check the arc traced by the outer edge and the area swept by the panel.
   // Door height varies with the car body. Keep walls out of the knee space.
   const x=Math.abs(door.hinge[0]),z=door.hinge[2]
   const depth=z-door.latch[2]
   for(let i=0;i<=6;i++){
     const t=rig.limits.doorAngle*i/6
     const end=this.car.at(side*(x+depth*Math.sin(t)),.58,z-depth*Math.cos(t))
     if(!this.g.clear(this.car.at(side*x,.58,z),end,.143))return
   }
   return q
 }
 choices(a:Person){
   if(!this.mount||this.guest.guest||this.chauffeur.driver)return []
   const m=this.mount,c=this.car
   const candidates:number[]=[]
   const found=new Map<string,P|undefined>()
   for(let i=1;i<m.seats.length;i++){
     const key=m.seats[i].exit.join(',')
     if(!found.has(key))found.set(key,approachSeat(this.g,c,a,i))
     if(found.get(key))candidates.push(i)
   }
   const score=(i:number)=>dist(a,c.at(...m.seats[i].exit))-(i>=2&&m.seats.length===4?.96:0)
   return candidates.sort((a,b)=>score(a)-score(b))
 }
 passengerIndex(a:Person){
   const list=this.choices(a)
   return list.includes(this.preferred)?this.preferred:list[0]
 }
 canEnter(a:Person,rear=false){
   if(this.mount){
     if(this.guest.guest||this.chauffeur.driver)return
     const index=rear?this.passengerIndex(a):0
     if(index===undefined)return
     return approachSeat(this.g,this.car,a,index)
   }
   const d=local(this.car,this.car.yaw,a)
   if(this.chauffeur.driver||this.guest.guest||Math.abs(d.z)>3.65||Math.abs(d.x)>4.18||Math.abs(d.x)<.92||!rear&&d.x<0)return
   const door=this.exit(Math.sign(d.x),rear)
   if(!door||dist(a,door)>2.62||Math.abs(a.y-door.y)>.56||Math.abs(this.car.speed)>2)return
   if(!this.g.clear({...a,y:a.y+.68},{...door,y:door.y+.68},.19))return
   return door
 }
 nearbySeat(a:Person){
   return this.seats.find(s=>s.free&&dist(a,s)<1.33&&Math.abs(a.y-h)<.31&&local(s,s.yaw,a).z>.09)
 }
 private dismount(){
   const side=this.side,end=this.exit(side,this.rear,this.chosen)
   if(!helmetBike(this.mount))return end&&{side,end}
   const people=this.walkers()
   if(end&&stepOffSpace(this.g,this.car,end,side,people))return {side,end}
   const other=this.exit(-side,this.rear,this.chosen)
   if(other&&stepOffSpace(this.g,this.car,other,-side,people))return {side:-side,end:other}
 }
 hint(){
   const p=this.p
   if(this.shutting)return '取消'
   if(p.climb)return p.climb.phase==='hang'?'攀上':'取消'
   if(this.trip)return '取消'
   if(this.ride)return this.dismount()?'下车':'门受阻'
   if(p.seat)return '起身'
   if(this.ball.held)return '放球'
   if(this.parked)return this.parked.label
   if(this.canEnter(p))return this.mount?seatName(this.mount,0):'驾驶'
   if(this.canEnter(p,true))return this.mount?seatName(this.mount,this.passengerIndex(p)):'后排'
   if(this.nearbySeat(p))return '坐下'
   if(this.reachable(p))return '抱球'
   return '招手'
 }
 interact(rear=false){
   const a=this.p
   if(this.shutting){this.shutting=undefined;return}
   if(a.climb){if(a.climb.phase==='hang')a.pull=true;else a.drop=true;return}
   if(this.trip){
     this.trip.enter=!this.trip.enter
     this.event('transfer.interrupt');return
   }
   if(this.ride){
     const spot=this.dismount()
     if(!spot){this.event('exit.blocked');return}
     const {side,end}=spot
     const swap=side!==this.side
     this.side=side
     this.trip={start:end,end,progress:1,enter:false,angle:this.car.yaw,bail:Math.abs(this.car.speed)>3}
     if(helmetBike(this.mount))this.trip.scooter=scooterClock(this,swap)
     return
   }
   if(a.seat){a.up=true;return}
   if(this.ball.held){this.release(false);return}
   if(!a.grounded||a.climb||a.kick||a.prepare)return
   if(!rear&&!this.canEnter(a)&&this.canEnter(a,true))rear=true
   const door=this.canEnter(a,rear)
   if(door){
     this.rear=rear;this.side=rear?Math.sign(local(this.car,this.car.yaw,a).x):1
     if(this.mount){
       this.chosen=rear?this.passengerIndex(a):0
       this.side=Math.sign(local(this.car,this.car.yaw,door).x)||1
     }
     this.trip={start:a.point(),end:door,progress:0,enter:true,angle:a.yaw,initial:this.doors.angle(this.seatIndex),keepOpen:this.doors.angle(this.seatIndex)>.001}
     if(helmetBike(this.mount))this.trip.scooter=scooterClock(this)
     this.car.door=this.doors.angle(this.seatIndex)
     a.low=a.standPending=false;a.kick=0;a.wave=0;a.vx=a.vz=0
     return
   }
   if(rear)return
   const seat=this.nearbySeat(a)
   if(seat){this.sit(a,seat);return}
   if(this.reachable(a)){
     this.ball.held=true;a.kick=0;a.wave=0
     this.event('ball.take')
   }else a.wave=.001
 }
 transfer(walking=false){
   const f=this.trip!,a=this.p,c=this.car
   const duration=f.scooter?f.scooter.duration/HZ:this.mount?seconds(this.mount,this.chosen,f.start,f.end):this.ride?(Math.abs(c.speed)>3?.56:1.03):1.16+dist(f.start,f.end)*.185
   const before=a.point(),oldDoor=c.door,oldSit=a.sit
   const salon=!this.mount||this.mount.kind==='car'
   const bail=this.ride&&!!f.bail
   const seat=this.seatIndex,previous=f.progress
   if(salon&&!f.enter&&!bail&&walking&&previous>=.515)f.keepOpen=true
   f.progress=salon&&!bail?boardingStep(c,this.seatIndex,f.progress,f.start,f.end,f.angle,this.ride,f.enter,dt,f.keepOpen):
     clamp(f.progress+(f.enter?1:-1)*dt/(bail&&!f.scooter ? .89:duration))
   let t=f.progress
   const exit=this.exit(this.side,this.rear,this.chosen)
   const check=f.scooter&&this.ride&&!f.enter&&(!bail||previous>.68)
   const crowded=check&&exit&&!stepOffSpace(this.g,c,exit,this.side,this.walkers(),previous*duration)
   if(!f.enter&&this.ride&&(!exit&&(!bail||check)||crowded)){
     f.enter=true;f.progress=previous;this.event('exit.recheck');return
   }
   if(exit)f.end=exit
   // Resume a partly completed manual push by opening the remaining arc
   // during the approach. A reversed approach retraces that same arc.
   const target=f.keepOpen&&f.initial!==undefined&&t<.515?
     blend(f.initial,1,smooth((t-.235)/.28)):aperture(t,f.keepOpen)
   // A changing seat cannot reset another door. Sweep against pedestrians
   // as well as the static opening already checked by exit().
   if(salon&&!bail&&Math.abs(target-oldDoor)>.00001&&!this.doors.clear(seat,oldDoor,target,this.g,this.walkers(),f.enter===this.ride)){
     f.progress=previous
     f.blocked=(f.blocked??0)+dt
     if(f.blocked>.42){
       this.event('door.blocked')
       f.enter=this.ride
       f.blocked=0
     }
     return
   }
   f.blocked=0
   c.door=target
   this.doors.set(seat,target)
   if(f.scooter)placeScooter(this)
   else if(this.mount)rider(c,a,t,this.chosen,f.start,f.end,f.angle,this.ride,f.keepOpen)
   else board(c,a,t,this.side,f.start,f.end,f.angle,this.ride,this.rear,f.keepOpen)
   if(salon&&t<=.30)this.approachCar(a,before,t)
   if(!this.mount||this.mount.seats[this.chosen].door!==undefined)this.doorSound(oldDoor,c.door,a)
   else if(oldSit<.65&&a.sit>=.65||oldSit>.65&&a.sit<=.65)this.sound(a.sit>oldSit?'mount':'stand',a.x,a.z)
   if(this.mount?.kind!=='bus')a.crouch=approach(a.crouch,0,.065)
   if(salon&&this.ride&&!f.enter&&!bail&&f.keepOpen&&canStepOff(this.g,c,a,t))t=0
   if(t===0||t===1){
     this.trip=undefined;c.door=0
     if(f.keepOpen&&t===0)this.event('door.leftOpen')
     const moving=this.ride&&t===0
     const cancelled=this.ride===(t===1)
     if(f.scooter?.swap&&cancelled)this.side=-this.side
     if(f.scooter&&!cancelled)a.helmet=t===0&&f.scooter.rolling!==undefined?this.vehicleId??this.mount!.id:undefined
     this.ride=t===1
     if(moving){
       const [x,,z]=this.ridingSeat.exit
       const v=off({x:0,z:0},c.yaw,this.side*1.5+c.omega*z,c.speed-c.omega*x)
       a.vx=Math.abs(c.speed)>.4?v.x:0;a.vz=Math.abs(c.speed)>.4?v.z:0
       if(Math.abs(c.speed)>3){a.vy=1.6;a.grounded=false;a.y+=.08}
     }
     a.speed=0
     if(!moving)a.vx=a.vz=0
     if(this.rear&&!cancelled)this.event(this.ride?'rear.enter':'rear.leave')
     if(!this.ride){this.rear=false;this.side=1;this.chosen=0;a.sit=0}
     this.event(cancelled?'transfer.cancel':this.ride?'car.enter':'car.leave')
     a.crouchPhase=a.crouch=0;a.stride.reset()
   }
 }
 // When leaving a passenger door open and later driving away, close
 // it progressively. Brake while another person stands in the sweep.
 secure(){
   let waiting=false
   const n=(this.mount??rig).seats.length
   for(let i=0;i<n;i++){
     const u=this.doors.angle(i)
     if(!u)continue
     waiting=true
     const v=Math.max(0,u-dt*1.69)
     if(!this.doors.clear(i,u,v,this.g,this.walkers()))continue
     this.doors.set(i,v)
     this.doorSound(u,v,this.p)
   }
   return waiting
 }
 doorSound(prev:number,value:number,a:Person){
   if(prev<.03&&value>=.03)this.sound('unlatch',a.x,a.z)
   if(prev>.07&&value<=.07)this.sound('close',a.x,a.z)
 }
 approachCar(a:Person,before:P,t:number){
   const ground=this.g.floor(a.x,a.z,a.y+.23,1.24)
   if(t<=.235&&isFinite(ground))a.y=ground
   const d=dist(a,before)
   a.speed=d/dt
   a.vx=(a.x-before.x)/dt;a.vz=(a.z-before.z)/dt
   a.stride.advance(a,this.g,d,i=>this.footstep(a,i))
 }
 onFootfall?:(a:Person,i:number)=>void
 footstep(a:Person,i:number){
   if(a.landing>.22)return
   this.onFootfall?.(a,i)
   const k=this.g.kind(a)
   this.sound(a.crouch>.44?'crouch':a.stride.mode==='pivot'?'pivot':k==='grass'?'grass':a.speed>2.55?'run':'pavement',a.x,a.z,a.id?.25:.66)
 }
 sit(a:Person,s:Seat){
   if(!s.free||dist(a,s)>1.35||Math.abs(a.y-h)>.3||local(s,s.yaw,a).z<.06)return
   const q={...off(s,s.yaw,0,.66),y:h}
   if(!this.g.safe(q)||!this.g.clear({...a,y:a.y+.87},{...q,y:h+.87}))return
   s.free=false;a.seat=s;a.up=false;a.chairFrom=a.point();a.low=a.standPending=false;a.kick=0
   this.event('seat.take',a.id)
 }
 chair(a:Person){
   const s=a.seat!
   const previous=a.sit
   a.sit=approach(a.sit,a.up?0:1,dt/(a.up?pace.stand:pace.sit))
   if(previous<.78&&a.sit>=.78)this.sound('chair',a.x,a.z,.46)
   if(previous>.68&&a.sit<=.68)this.sound('stand',a.x,a.z,.44)
   a.yaw+=clamp(delta(s.yaw-a.yaw),-.2,.2)
   const t=smooth(a.sit),to={x:s.x,y:h+.434+.09-seatHipY,z:s.z}
   a.place(mix(a.chairFrom!,to,t))
   a.speed=a.vx=a.vz=0
   if(a.up&&a.sit===0){s.free=true;a.seat=undefined;this.event('seat.leave',a.id)}
 }
 reachable(a:Person){
   return this.practice&&!this.ball.held&&dist(a,this.ball)<1.07&&Math.abs(a.y+.57-this.ball.y)<.84&&
      this.g.clear({...a,y:a.y+.85},this.ball,.055)
 }
 release(throwing:boolean){
   const b=this.ball,p=this.p
   const u=off(p,p.yaw,0,.47)
   if(!this.g.clear({...p,y:p.y+1},{...u,y:p.y+1},.126))return
   b.held=false;b.x=u.x;b.y=p.y+1;b.z=u.z
   const v=throwing?9:.8
   b.vx=p.vx+Math.sin(p.yaw)*v;b.vz=p.vz+Math.cos(p.yaw)*v;b.vy=throwing?4.2:0
   this.event(throwing?'ball.throw':'ball.drop');this.sound('throw',b.x,b.z)
 }
 strike(a:Person){
   const b=this.ball
   const [x,y,z]=kickToe(a.kick),foot=off(a,a.yaw,x,z)
   if(b.held||Math.hypot(dist(b,foot),b.y-a.y-y)>.205||
     !this.g.clear({...a,y:a.y+.29},b,.06))return
   const v=a.id?6.3:5.7+Math.hypot(a.intent.vx,a.intent.vz)*.77
   b.vx=Math.sin(a.yaw)*v;b.vz=Math.cos(a.yaw)*v;b.vy=a.id?1:.94+Math.hypot(a.intent.vx,a.intent.vz)*.23
   a.clock=1;this.sound('kick',b.x,b.z);this.event('ball.kick',a.id)
 }
 football(){
   const b=this.ball,c=this.car,p=this.p
   if(b.held){
     const grip={...off(p,p.yaw,0,.34),y:p.y+1.045-.22*p.crouch}
     Object.assign(b,mix(b,grip,clamp(dt*17+p.carry*.72)),{vx:0,vy:0,vz:0});return
   }
   const prev={x:b.x,z:b.z},floor=this.g.floor(b.x,b.z,b.y+.08,2)
   b.vy-=9.81*dt
   const d={x:b.vx*dt,y:0,z:b.vz*dt}
   if(Math.abs(d.x)+Math.abs(d.z)>.00001){
     const hit=this.g.world.castShape({x:b.x,y:b.y+.035,z:b.z},{x:0,y:0,z:0,w:1},d,new R.Ball(.113),.001,1,false)
     if(hit){
       const n=hit.normal1,m=1.65*(n.x*b.vx+n.z*b.vz)
       b.vx-=m*n.x;b.vz-=m*n.z;this.sound('bounce',b.x,b.z,.35)
     }else{b.x+=d.x;b.z+=d.z}
   }
   b.y+=b.vy*dt
   if(b.y<floor+.12){
     if(b.vy<-.88)this.sound('bounce',b.x,b.z,clamp(-b.vy*.18))
     b.y=floor+.12;b.vy=b.vy<-.5?-b.vy*.58:0
     const v=Math.hypot(b.vx,b.vz),f=clamp(1-dt*(.65+.65/(v+.01)))
     b.vx*=f;b.vz*=f
   }
   const q=local(c,c.yaw,b)
   const width=this.mount?this.mount.width/2+.12:1.09,length=this.mount?this.mount.length/2+.12:2.62
   if(b.y>c.y-.05&&b.y<c.y+(this.mount?.height??1.45)&&Math.abs(q.x)<width&&Math.abs(q.z)<length){
     const sx=(width-Math.abs(q.x))<(length-Math.abs(q.z))
     if(sx)q.x=(width+.01)*Math.sign(q.x||1);else q.z=(length+.01)*Math.sign(q.z||1)
     Object.assign(b,off(c,c.yaw,q.x,q.z))
     const v=off({x:0,z:0},c.yaw,sx?3*Math.sign(q.x):0,sx?0:Math.sign(q.z)*(2+Math.abs(c.speed)))
     b.vx=v.x;b.vz=v.z;b.vy=1.4;this.event('car.ball')
   }
   b.rotation+=dist(prev,b)/.12
   if(b.y<-30)Object.assign(b,{x:site.ball[0],y:h+.12,z:site.ball[1],vx:0,vy:0,vz:0})
 }
 think(a:Person){
   const clear=(p:XZ,q:XZ)=>this.g.clear({...p,y:a.y+.69},{...q,y:a.y+.69},.233)
   const b=a.mind!.think({time:this.time,dt:.1,me:a,others:this.others.filter(o=>o!==a),player:this.p,
    car:this.car,ball:this.ball,seats:this.seats,waypoints,clear,path:this.g.nav?.path,playerBusy:this.onBoard,scanFloor:(p:XZ,y:number)=>this.g.floor(p.x,p.z,y+.27,1.1)})
   a.intent=b
   if(b.priority==='hazard'){
     if(a.kick>0||a.wave>0)this.event('intent.interrupt',a.id)
     a.wave=a.kick=a.clock=a.request=0
   }
   if(b.act==='sit'&&b.seat!==undefined&&!a.seat)this.sit(a,this.seats[b.seat])
   if(b.act==='stand')a.up=true
   if(b.act==='wave'&&!a.wave)a.wave=.001
   if(b.act==='kick'&&!a.kick&&!a.seat)a.kick=.001
   if(b.act==='jump'&&a.grounded)a.request=.12
   a.low=b.act==='crouch'
 }
 jump(a:Person){
   const route=a.grounded&&!a.carry?detect(this.g,a,Math.hypot(a.intent.vx,a.intent.vz)>.25,'jump'):undefined
   if(route)this.startTraverse(a,route)
   else if(a.grounded){a.windup=a.speed>1?pace.leap:pace.jump;a.prepare=.001}
   else this.liftOff(a)
   a.low=a.standPending=false;a.request=0
 }
 private startTraverse(a:Person,route:Traverse){
   a.pressing=0;a.canCatch=false;a.prepare=a.windup=a.request=a.edge=0
   a.touch=a.falling=a.departure=0;a.descent=undefined
   a.climb=route;a.vault=.001;a.vy=0;a.wave=0;a.landing=0;a.drop=a.pull=false
   if(a.grounded&&route.edge.y-route.from.y>.57)this.sound('jump',a.x,a.z,.58)
   this.event(route.kind==='mount'?'vault':route.kind+'.begin',a.id)
 }
 liftOff(a:Person){
   a.takeoff=a.y;a.canCatch=true
   a.touch=a.falling=a.departure=a.landing=0
   a.prepare=0;a.vy=5.48;a.grounded=false;a.edge=0
   this.sound('jump',a.x,a.z,a.id?.38:.72)
   this.event('jump',a.id)
 }
 pushCar(a:Person){
   this.doors.push(a,this.g)
   const c=this.car
   const width=this.mount?this.mount.width/2+.209:1.222,length=this.mount?this.mount.length/2+.217:2.73
   if(a.y>c.y+(this.mount?.height??1.33)||a.y<c.y-1.48)return
   const q=local(c,c.yaw,a)
   if(Math.abs(q.x)>=width||Math.abs(q.z)>=length)return
   const k=width-Math.abs(q.x)<length-Math.abs(q.z)?'x':'z'
   q[k]=Math.sign(q[k]||1)*(k==='x'?width+.004:length+.006)
   const p=off(c,c.yaw,q.x,q.z)
   this.g.slide(a,p.x-a.x,p.z-a.z,1.53,true)
   if(Math.abs(c.speed)>1.4&&k==='z'){
     a.vx+=Math.sin(c.yaw)*c.speed*.37;a.vz+=Math.cos(c.yaw)*c.speed*.37
     c.speed*=.74;a.pause=.3;this.event('car.contact',a.id)
   }
 }
 walk(a:Person,b:Intent){
   const g=this.g
   a.wave=a.wave>0&&a.wave<1?a.wave+dt/pace.wave:0
   if(a.seat){this.chair(a);return}
   // Keep the low shape while a beam obstructs the full capsule.
   // Only an explicit stand request retries. A buffered jump expires.
   if(a.crouch>.01&&(!a.low||a.standPending)){
     a.low=a.standPending=!g.safe(a,1.59)
   }else if(!a.crouch)a.standPending=false
   a.crouchPhase=approach(a.crouchPhase,a.low?1:0,dt/(a.low?pace.lower:pace.rise))
   a.crouch=ease(a.crouchPhase)
   const height=1.57-a.crouch*.32
   if(a.climb){
     const {kind,phase,edge,from,landing,tuck,lead:first}=a.climb
     const last=a.vault
     const step=!tuck&&edge.y-from.y<=.57
     const state=stepTraverse(g,a,a.drop,a.pull,Math.hypot(b.vx,b.vz)>.25)
     if(step&&!landing&&a.climb){
       const lead=kind==='mount'?.412:.761,follow=kind==='mount'?.854:.903
       if(last<lead&&a.vault>=lead)this.footstep(a,first??0)
       if(last<follow&&a.vault>=follow)this.footstep(a,first?0:1)
     }
     if(!step&&!tuck&&phase==='approach'&&a.climb?.phase==='pull')this.sound('palm',a.x,a.z,.57)
     if(state==='airborne'){this.event('vault.clear',a.id);this.sound('cloth',a.x,a.z,.38)}
     if(phase==='hang'&&a.climb?.phase==='pull')this.sound('pull',a.x,a.z,.55)
     if(state==='done'&&first!==undefined)a.nextFoot=1-first
     if(state==='done'&&tuck){a.landing=pace.land;a.canCatch=false;a.takeoff=undefined}
     if(state==='done'&&a.speed>.1)a.stride.advance(a,g,a.speed*dt,()=>{})
     a.drop=a.pull=false
     if(state==='hang'&&phase!=='hang'||state==='drop'||state==='done'){
       this.event(kind+'.'+state,a.id)
       if(!step||state!=='done')this.sound(state==='hang'?'palm':state==='drop'?'cloth':'land',a.x,a.z,.54)
     }
     return
   }
   const early=a.grounded||a.edge>0
   if(a.prepare){
     a.prepare=Math.min(1,a.prepare+dt/a.windup)
     if(a.prepare===1||!a.grounded)this.liftOff(a)
   }
   if(!a.prepare&&a.request>0&&early&&!a.kick&&(!a.low||g.safe(a,1.58)))this.jump(a)
   if(a.climb)return
   if(a.canCatch&&!a.grounded&&!a.carry&&!a.kick&&!a.low&&a.vy> -3.4&&this.tick%3===0){
     const edge=detect(g,a,true,'jump')
     if(edge){this.startTraverse(a,edge);return}
   }
   a.request-=dt;a.edge-=dt;a.pause-=dt
   steer(a,b,dt)
   if(a.descent!==undefined)controlDescent(g,a)
   if(a.kick>0){
     if(a.kick<.12)a.clock=0
     a.kick+=dt/pace.kick
     if(a.kick>.33&&a.kick<.57&&!a.clock)this.strike(a)
     if(a.kick>1){a.kick=0;a.clock=0}
   }
   const x=a.x,z=a.z
   g.slide(a,a.vx*dt,a.vz*dt,height,a.grounded)
   this.pushCar(a)
   for(const o of this.others.concat(this.p)){
     if(o===a||o===this.chauffeur.driver&&this.chauffeur.occupied||o===this.guest.guest&&this.guest.occupied||o===this.p&&this.onBoard||Math.abs(o.y-a.y)>1.42)continue
     const d=dist(o,a)
     if(d<.5&&d>.0001){
       const k=(.5-d)/d*(o.seat?1:.55)
       g.slide(a,(a.x-o.x)*k,(a.z-o.z)*k,height,a.grounded)
     }
   }
   const d=Math.hypot(x-a.x,z-a.z)
   // Probe ahead of the lead foot, before the walking capsule stops.
   // A low riser must intersect the intended path, with a clear landing
   // beyond it. A glancing blow, a crouch or a released stick won't commit.
   const effort=Math.hypot(b.vx,b.vz)
   const forward=effort>1&&(b.vx*Math.sin(a.yaw)+b.vz*Math.cos(a.yaw))>effort*.87
   if(!a.id&&forward&&a.grounded&&!a.kick&&!a.low&&!a.prepare&&!a.carry&&!a.landing){
     const n=++a.pressing
     if(n>=5&&n%3===2){
       const look=.39+.036*Math.min(4,effort)
       const dir={x:b.vx/effort,y:0,z:b.vz/effort}
       const ray=new R.Ray({x:a.x,y:a.y+.273,z:a.z},dir)
       if(g.world.castRay(ray,look,false)){
         const step=detect(g,a,true)
         if(step&&step.edge.y-a.y<=.46&&step.front<look+.02&&Math.abs(delta(step.angle-a.yaw))<.59){
           this.startTraverse(a,step)
           return
         }
       }
     }
   }else a.pressing=0
   a.speed=d/dt;a.travel+=d
   if(a.vy>0){
     const ceiling=g.world.castRay(new R.Ray({x:a.x,y:a.y+height-.08,z:a.z},{x:0,y:1,z:0}),a.vy*dt+.1,false)
     if(ceiling)a.vy=0
   }
   const floor=g.floor(a.x,a.z,a.y+(a.grounded?.292:.06),4)
   const prev=a.grounded
   a.vy-=dt*15.3
   const y=a.y+dt*a.vy
   if(!a.landing){
     // The near side of a small shelf needs a two-foot landing. Keep the
     // lead knee only if the runner has input and a level stride ahead.
     a.runout=false
     if(!a.grounded&&a.canCatch&&a.vy<0&&a.speed>2.46&&!a.falling&&
       Math.abs(floor-(a.takeoff??floor))<.32&&a.vx*a.intent.vx+a.vz*a.intent.vz>a.speed*.64){
       const d=.54/a.speed,x=a.x+a.vx*d,z=a.z+a.vz*d
       const top=g.floor(x,z,floor+.25,.55)
       a.runout=Number.isFinite(top)&&Math.abs(top-floor)<.19&&g.safe({x,y:top,z})
     }
   }
   if(a.vy<=0&&(y<=floor||prev&&y<floor+.225)){
     if(!prev&&(a.vy< -2.5||a.canCatch&&a.vy<-.4)){
       this.sound('land',a.x,a.z,.6);a.landing=pace.land;this.event('land',a.id)
     }
     a.y=floor;a.vy=0;a.grounded=true;a.canCatch=false;a.takeoff=undefined;a.departure=0;a.descent=undefined
     if(this.tick%15===0&&g.safe(a,height))a.last=a.point()
   }else{
     if(prev&&a.vy<0){
       a.edge=.095;a.departure=dt;a.touch=a.landing=0
     }else if(a.departure)a.departure+=dt
     if(a.departure)a.falling=smooth(a.departure/.18)
     a.y=y;a.grounded=false
   }
   a.stride.advance(a,g,d,i=>this.footstep(a,i))
   if(!a.grounded&&a.vy< -5.5)a.falling=Math.max(a.falling,smooth((-a.vy-5.5)/1.92))
   if(a.falling||a.canCatch){
     // Anticipate contact from actual time-to-ground, not the length of
     // an animation. A long drop keeps the knees free until the last step.
     const distance=Math.max(0,a.y-floor)
     const until=(Math.sqrt(a.vy*a.vy+30.6*distance)+a.vy)/15.3
     a.touch=a.grounded?1:1-smooth(until/.218)
     if(a.grounded)a.falling=Math.max(0,a.falling-dt*3.72)
   }else a.touch=0
   a.landing=Math.max(0,a.landing-dt)
   a.air=approach(a.air,+!a.grounded,dt*10)
   if(a.y<a.last.y-9&&!isFinite(floor)||!Number.isFinite(a.y)){
     a.place(a.last);a.vx=a.vz=a.vy=0;this.event('support.recover',a.id)
   }
 }
 step(i:Input){
   this.tick++;this.time=this.tick*dt
   const p=this.p,c=this.car
   if(this.tick%10===1)this.refresh()
   for(const k of i.actions){
     if(k==='close'){
       const seat=this.nearDoor
       if(seat!==undefined&&!p.low&&!p.kick){
         this.shutting=new DoorPush(seat,this);p.wave=0
       }
       continue
     }
     if(k==='use')this.interact()
     if(k==='rear'&&!this.onBoard&&!p.seat&&!this.ball.held)this.interact(true)
     if(k==='invite'&&this.ride&&!this.trip&&this.companion)(this.rear?this.chauffeur:this.guest).toggle()
     if(k==='lights')c.lights=!c.lights
     if(k==='cancel'){
       if(this.shutting)this.shutting=undefined
       else if(this.trip)this.trip.enter=this.ride
       else if(this.chauffeur.driver&&this.chauffeur.phase!=='seated')this.chauffeur.toggle()
       else if(this.guest.guest&&this.guest.phase!=='seated')this.guest.toggle()
       else if(p.seat)p.up=true
       else if(this.ball.held)this.release(false)
       else if(p.climb){p.drop=true;p.request=0;this.event(p.climb.kind==='ledge'?'ledge.cancel':'vault.cancel')}
       p.prepare=p.wave=p.kick=0
     }
     if(k==='wave'){
       if(this.ride&&!this.rear){this.horn=.7;this.sound('horn',c.x,c.z)}
       else if(!p.carry)p.wave=.001
     }
     if(this.onBoard)continue
     if(p.climb){
       if(k==='jump')p.pull=true
       if(k==='low')p.drop=true
       continue
     }
     if(k==='low'){
       if(p.standPending)p.standPending=false
       else p.low=!p.low
     }
     if(k==='jump'){if(p.seat)p.up=true;else p.request=.16}
     if(k==='kick'&&this.practice){
       if(this.ball.held)this.release(true)
       else if(!p.kick&&!p.seat&&!p.climb&&p.grounded){p.low=false;p.wave=0;p.kick=.001}
     }
   }
   this.horn-=dt;c.horn=this.horn>0
   const auto=this.chauffeur.controls()
   const control=this.ride&&!this.rear&&!this.trip&&(!this.guest.occupied||this.guest.phase==='seated')
   const wait=this.hinged&&!this.trip&&(control&&Math.abs(i.move)>.1||auto&&Math.abs(auto.move)>.1)&&this.secure()
   if(wait)c.drive(this.g,0,0,true,true)
   else if(auto)c.drive(this.g,auto.move,auto.left,auto.brake,true)
   else c.drive(this.g,control?i.move:0,control?i.left:0,control&&i.brake,control,
     this.onBoard||this.shutting||this.guest.guest||this.chauffeur.driver?undefined:p)
   if(c.impact>2){this.sound('crash',c.x,c.z);this.event('car.hit')}
   if(c.grounded===c.wheels.length&&this.tick%24===0)this.lastCar={x:c.x,y:c.y,z:c.z,yaw:c.yaw}
   if(c.y<this.lastCar.y-10&&c.grounded===0){
     Object.assign(c,this.lastCar,{speed:0,vy:0,side:0});this.event('car.recover')
   }
   p.carry=approach(p.carry,+this.ball.held,dt*5)
   if(helmetBike(this.mount))p.support=approach(p.support,clamp((1.26-Math.abs(c.speed))/1.1),dt*3.8)
   const walking=Math.hypot(i.move,i.left)>.22
   if(this.shutting&&!this.shutting.advance(walking||!!p.kick||p.low||p.request>0))this.shutting=undefined
   if(this.trip)this.transfer(walking)
   else if(this.ride){p.place(this.seatPoint);p.yaw=c.yaw+this.riderYaw;p.sit=this.mount?.kind==='board'||this.mount?.kind==='cart'&&!this.rear?0:1;p.wave=0}
   else if(!this.shutting){
     const v=(p.low?pace.low:i.run?pace.run:pace.walk)/Math.max(1,Math.hypot(i.left,i.move))
     const vel=off({x:0,z:0},i.yaw,i.left*v,i.move*v)
     if(p.seat&&Math.hypot(i.left,i.move)>.25)p.up=true
     const face=p.kick&&this.reachable(p)&&Math.abs(delta(direction(p,this.ball)-p.yaw))<1.05?direction(p,this.ball):undefined
     p.intent={vx:vel.x,vz:vel.z,reason:'玩家',yaw:face};this.walk(p,p.intent)
   }
   this.guest.update()
   this.chauffeur.update()
   for(const a of this.others){
     if(this.chauffeur.driver===a&&this.chauffeur.occupied||this.guest.guest===a&&this.guest.occupied)continue
     if(this.chauffeur.driver!==a&&this.guest.guest!==a&&(this.tick+a.id)%6===0)this.think(a)
     this.walk(a,a.intent)
   }
   if(this.practice)this.football()
 }
}
