// SPDX-License-Identifier: MIT
// A student can accept a lift request, walk to the front door and drive
// the service bay loop. The rear axle follows a surveyed lane. Only the
// ordinary Motor controller applies forces to the car.
import R from '@dimforge/rapier3d-compat'
import {rider,seconds} from './fleet/rider'
import {RunningGear} from './fleet/gear'
import {boardingStep,aperture,board} from './boarding'
import {site} from './court'
import {spec,step as dt} from './drive'
import {clamp,delta,dist,local,off,rot,type P,type XZ} from './ground'
import {rig} from './hardpoints'
import {ShortPath} from './paths'
import type {Game,Person} from './sim'

type Controls={move:number,left:number,brake:boolean}
type Lane=XZ&{limit:number}
const hold:Controls={move:0,left:0,brake:true}
const half=spec.base/2
const rack=spec.base/(spec.base/Math.tan(rig.limits.lock)+spec.track/2)
const shell=new R.RoundCuboid(spec.width/2-.13,.368,spec.length/2-.14,.12)
const [depot,road]=site.depot

// The apron west of the bay widens around the planting island. The
// outside arc and short counter-turn use the paved side of that island.
function serviceLane(){
  const points:Lane[]=[]
  const line=(x:number,z:number,u:number,v:number,limit:number)=>{
    const n=Math.ceil(Math.hypot(x-u,z-v)/.25)
    for(let i=0;i<n;i++)points.push({x:x+(u-x)*i/n,z:z+(v-z)*i/n,limit})
  }
  const r=4.8,u=675.4,v=road+.8
  line(site.car[0]+9,road,depot-12,road,8.4)
  line(depot-12,road,u+9.6,v,7.7)
  line(u+9.6,v,u,v,3.35)
  for(let i=0;i<96;i++){
    const a=i*Math.PI/64
    points.push({x:u-r*Math.sin(a),z:v+r*(1-Math.cos(a)),limit:3.35})
  }
  for(let i=0;i<32;i++){
    const a=i*Math.PI/64
    points.push({x:u+r*(2-Math.cos(a)),z:v+r*(1-Math.sin(a)),limit:3.35})
  }
  line(u+2*r,v,depot-9,road,7)
  line(depot-9,road,site.car[0]+9,road,8.4)
  return points
}
const lane=serviceLane()

export class Chauffeur{
  driver?:Person
  phase:'approach'|'enter'|'seated'|'leave'='approach'
  progress=0
  door=0
  from?:P
  private arrival=0
  private start?:P
  private deadline=0
  private walk=new ShortPath()
  private nextStep=0
  private cursor=0
  private parked=false
  private requested=false
  private aborted=false
  private parking?:{point:XZ,start:number,offset:number}
  private delay=0
  private hornAt=0
  private obstruction=0
  private passed=0
  private waiting=false
  private turn=4
  private get turnaround(){
    const c=this.s.car
    return c.x>762.5&&c.x<770.5&&Math.abs(c.z-road)<.32&&Math.abs(delta(c.yaw-Math.PI/2))<.12
  }
  private get ready(){
    const s=this.s,c=s.car
    return (!s.mount||s.mount.length<5.6&&s.mount.kind!=='cart')&&s.rear&&s.ride&&!s.trip&&Math.abs(c.speed)<.18&&
      !s.guest.guest&&c.x>depot+9&&c.x<site.car[0]+5&&Math.abs(c.z-road)<1.5&&
      (Math.abs(delta(c.yaw+Math.PI/2))<.54||this.turnaround)
  }
  constructor(private s:Game){}
  get occupied(){return !!this.driver&&this.phase!=='approach'}
  get label(){
    if(!this.driver)return this.ready&&this.s.exit(1)&&this.candidates().length?'请同学开车':''
    if(this.phase==='approach'||this.phase==='enter'&&!this.parked)return '取消邀请'
    if(this.phase==='leave')return '司机下车'
    if(this.parked)return '已停车'
    if(this.requested)return '靠边停车中'
    return '靠边停车'
  }
  private candidates(){
    const s=this.s
    return s.others.filter(a=>a.grounded&&!a.seat&&!a.climb&&!a.kick&&!a.sit&&
      a.intent.availableForRide&&a!==s.guest.guest&&dist(a,s.car)<19&&Math.abs(a.y-s.car.y)<.42)
      .sort((a,b)=>dist(a,s.car)-dist(b,s.car))
  }
  private route(a:Person,door:P){
    const s=this.s
    return this.walk.next({me:a,time:s.time,car:s.car,path:s.g.nav?.path,
      clear:(p,q)=>s.g.clear({...p,y:a.y+.73},{...q,y:a.y+.73},.233),
      scanFloor:(p,y)=>s.g.floor(p.x,p.z,y+.28,1.1)
    },door)
  }
  toggle(){
    const s=this.s,c=s.car
    if(!this.driver){
      if(!this.ready)return
      const door=s.exit(1)
      if(!door)return
      for(const a of this.candidates()){
        this.walk.reset()
        const route=this.route(a,door)
        if(!route.via||route.state==='local')continue
        this.driver=a;this.phase='approach';this.deadline=s.time+14
        this.nextStep=this.cursor=this.passed=this.delay=this.obstruction=this.hornAt=0
        this.parked=this.requested=this.aborted=this.waiting=false
        this.turn=this.turnaround?0:4
        this.parking=undefined
        a.wave=.001;a.low=false;a.request=0
        s.event('driver.invite',a.id)
        return
      }
      return
    }
    if(this.phase==='approach')this.release(true)
    else if(this.phase==='enter'&&!this.parked){this.aborted=true;this.phase='leave'}
    else if(this.phase==='seated'&&!this.requested&&!this.parked){
      this.requested=true
      s.event('driver.stop',this.driver.id)
      // Ease toward the shoulder where a straight stretch leaves space
      // for the driver and rear passenger to open their doors.
      if(c.speed>1.2&&!s.trip&&this.turn===4){
        const distance=Math.max(5.5,c.speed*c.speed/7+2.6)
        const point=off(c,c.yaw,0,distance)
        const straight=Math.abs(Math.cos(c.yaw))<.07&&point.x>depot+9
        if(Math.abs(Math.cos(c.yaw))<.1)this.parking={point,start:distance,offset:0}
        if(straight){
          for(const offset of [-.86,.76,0]){
            const q=off(point,c.yaw,offset,0)
            const safe=[-1,1].every(side=>{
              const t=off(q,c.yaw,side*1.54,-.69)
              const y=s.g.floor(t.x,t.z,c.y+.28,1)
              return Number.isFinite(y)&&Math.abs(y-c.y)<.13&&s.g.safe({...t,y},1.59,.46)
            })
            if(!safe)continue
            this.parking={point:q,start:distance,offset};break
          }
        }
      }
    }
  }
  private release(cancelled:boolean){
    const a=this.driver!
    this.s.event(cancelled?'driver.cancel':'driver.leave',a.id)
    a.sit=a.vx=a.vz=a.speed=a.look=a.wave=0
    a.intent={vx:0,vz:0,reason:'返回校园'}
    a.stride.reset()
    this.driver=undefined;this.from=this.start=undefined
    this.door=this.progress=0;this.phase='approach';this.walk.reset()
  }
  // Measure the free corridor ahead of the front bumper. A pedestrian
  // crossing the lane can occupy it by the time the bumper arrives.
  private clearance(direction=1){
    const s=this.s,c=s.car,v=Math.abs(c.speed)
    const range=1.2+v*.22+v*v/8
    const vector=off({x:0,z:0},c.yaw,0,range*direction)
    const hit=s.g.world.castShape({x:c.x,y:c.y+(s.mount?c.centre:.85),z:c.z},rot(c.yaw),{...vector,y:0},s.mount?c.shape:shell,.02,1,false)
    let gap=hit?hit.time_of_impact*range:Infinity
    const check=(a:Person)=>{
      if(a===this.driver||a===s.guest.guest&&s.guest.occupied||Math.abs(c.y-a.y)>1.35)return
      const q=local(c,c.yaw,a)
      q.z*=direction
      if(q.z<0||q.z>range+5)return
      const vel=local({x:0,z:0},c.yaw,{x:a.vx,z:a.vz})
      vel.z*=direction
      const ahead=q.z-c.dims.length*.5-.3
      const t=clamp(ahead/Math.max(.5,v-vel.z),0,1.38)
      const predicted=q.x+(vel.x-c.side)*t
      if(Math.abs(q.x)>1.45&&Math.abs(predicted)>1.45&&predicted*q.x>0)return
      gap=Math.min(gap,Math.max(0,ahead+Math.min(0,vel.z*t)))
      if(ahead<Math.max(4.8,range-.6)&&s.time>this.hornAt&&Math.abs(q.x)<1.82){
        this.hornAt=s.time+3.5;s.horn=.42;s.fx('horn',c.x,c.z)
      }
    }
    for(const a of s.others)check(a)
    if(!s.onBoard)check(s.p)
    return gap
  }
  // When a second ride starts at the east-facing drop-off, back into
  // the open area and perform a three-point turn. Each gear change waits
  // for the wheels to stop. Directional clearance applies in reverse too.
  private depart():Controls{
    const s=this.s,c=s.car,k=this.turn,v=Math.abs(c.speed)
    const sign=k%2?1:-1
    const gap=this.clearance(sign)
    const heading=delta(c.yaw)
    const left=k===0?clamp((heading-Math.PI/2)*2,-1,1):-sign
    const aligned=k===0?c.x<=763.58:heading<=[0,.69,-.42,-1.49][k]
    if(aligned){
      if(v<.04){this.turn++;this.obstruction=0}
      return hold
    }
    if(gap<.65+v*v/12){
      this.obstruction+=dt
      if(!this.waiting){this.waiting=true;s.event('driver.yield',this.driver!.id)}
      if(this.obstruction>4)this.requested=true
      return hold
    }
    this.obstruction=0;this.waiting=false
    const move=sign*clamp(.62*((k===0?2.3:2)-v)+.08,.01,.72)
    return {move,left,brake:false}
  }
  controls():Controls|undefined{
    if(!this.driver)return
    if(this.phase!=='seated'||this.parked)return hold
    const s=this.s,c=s.car,a=this.driver
    if(!s.ride||s.trip||!s.rear){this.requested=true;this.parking=undefined}
    if(this.turn<4&&!this.requested)return this.depart()
    const gear=c.axles instanceof RunningGear?c.axles:null
    const rear=c.at(0,0,gear?-gear.base/2:-half)
    while(this.cursor+1<lane.length&&dist(rear,lane[this.cursor+1])<=dist(rear,lane[this.cursor]))this.cursor++
    const i=this.cursor
    const returning=i>lane.length/2
    if((!returning&&this.passed===0&&c.x<depot)||(returning&&this.passed===1&&c.x>depot)){
      s.event(++this.passed===1?'driver.bay':'driver.return',a.id)
    }
    const goal=this.parking
    const remaining=this.requested?goal?local(c,c.yaw,goal.point).z:0:
      returning?site.car[0]-c.x:Infinity
    const gap=this.clearance()
    if(gap<1&&c.speed<.18)this.obstruction+=dt
    else this.obstruction=0
    if(this.obstruction>4||c.impact>1.4){this.requested=true;this.parking=undefined}
    if(remaining<.27||this.requested&&!this.parking){
      if(Math.abs(c.speed)<.06){
        this.parked=true;this.delay=s.time+.56
        s.event('driver.park',a.id)
      }
      return hold
    }
    const k=clamp(1.95+.39*c.speed,2.4,5.9)
    let j=i,limit=lane[i].limit
    while(j+1<lane.length&&dist(rear,lane[j])<k)j++
    for(let n=i+4;n<Math.min(lane.length,i+70);n+=4){
      const q=lane[n]
      if(q.limit<limit)limit=Math.min(limit,Math.sqrt(q.limit*q.limit+7*dist(rear,q)))
    }
    const target=lane[j]
    const point=goal?off(target,c.yaw,goal.offset*clamp((goal.start-remaining+k-1.4)/goal.start),0):target
    const q=local(rear,c.yaw,point)
    const curvature=2*q.x/(q.x*q.x+q.z*q.z+.001)
    const max=gear?gear.rack(1,c.speed):Math.atan(rack/Math.sqrt(1+(c.speed*c.speed/41)**2))
    const left=clamp(Math.atan((gear?.base??spec.base)*curvature)/max,-1,1)
    const safe=Math.sqrt(8*Math.max(0,gap-.85))
    if(!this.waiting&&safe<Math.min(c.speed-.15,limit)){
      this.waiting=true;s.event('driver.yield',a.id)
    }
    if(this.waiting&&safe>=limit)this.waiting=false
    limit=Math.min(limit,safe,Math.sqrt(6*Math.max(0,remaining-.13)))
    const error=limit-c.speed
    const brake=limit<.1||gap<.6+c.speed*c.speed/16
    const move=brake?0:clamp(error*.62+.12,c.speed>.7?-.72:0,.91)
    return {move,left,brake}
  }
  update(){
    const a=this.driver
    if(!a)return
    const s=this.s,c=s.car
    if(this.phase==='seated'){
      if(s.mount)rider(c,a,1,0,this.start!,this.from!,this.arrival,false)
      else board(c,a,1,1,this.start!,this.from!,this.arrival)
      a.look=c.speed<-.15?-.82:clamp(c.steer*.62,-.48,.48)
      a.intent={vx:0,vz:0,reason:this.parked?'停稳':this.waiting?'等待通行':this.requested?'靠边停车':this.turn<4?'掉头':this.passed?'返回校园':'开往服务站'}
      if(!this.parked||s.time<this.delay||s.trip||Math.abs(c.speed)>.08)return
      const door=s.exit(1)
      if(!door||!s.onBoard&&dist(s.p,door)<.56)return
      this.from=door;this.start=door
      this.arrival=c.yaw;this.phase='leave'
    }
    const door=s.exit(1)
    if(this.phase==='approach'){
      if(!door||!this.ready||s.time>this.deadline){this.release(true);return}
      if(dist(door,a)>.1||Math.abs(c.speed)>.06){
        if(s.tick>=this.nextStep){
          this.nextStep=s.tick+4
          const next=this.route(a,door).via
          const k=next?Math.min(2.25/(dist(a,next)+.001),6.8):0
          a.intent={vx:next?(next.x-a.x)*k:0,vz:next?(next.z-a.z)*k:0,reason:'走向驾驶座'}
        }
        return
      }
      a.speed=a.vx=a.vz=a.wave=a.turn=0;a.stride.reset()
      this.phase='enter';this.start=a.point();this.from=door;this.arrival=a.yaw

    }
    if(this.phase==='enter'&&!this.parked&&(!s.rear||!s.ride||s.trip||!door)){
      this.aborted=true;this.phase='leave'
    }
    if(this.phase==='leave'&&!this.aborted&&!door){
      this.phase='enter';this.delay=s.time+.6
    }
    const out=this.phase==='leave'
    const before=a.point(),old=this.door
    const sedan=!s.mount||s.mount.kind==='car'
    this.progress=sedan?boardingStep(c,0,this.progress,this.start!,this.from!,this.arrival,out&&!this.aborted,!out,dt):
      clamp(this.progress+(out?-1:1)*dt/seconds(s.mount!,0,this.start!,this.from!))
    this.door=aperture(this.progress)
    if(s.mount)rider(c,a,this.progress,0,this.start!,this.from!,this.arrival,out&&!this.aborted)
    else board(c,a,this.progress,1,this.start!,this.from!,this.arrival,out&&!this.aborted)
    if(sedan&&this.progress<=.30)s.approachCar(a,before,this.progress)
    if(!s.mount||s.mount.seats[0].door!==undefined)s.doorSound(old,this.door,a)
    a.look=0;a.intent={vx:0,vz:0,reason:out?'司机下车':'坐进驾驶座'}
    if(this.progress===1){
      this.phase='seated'
      if(!this.parked)s.event('driver.enter',a.id)
    }else if(this.progress===0){

      this.release(this.aborted)
    }
  }
}
