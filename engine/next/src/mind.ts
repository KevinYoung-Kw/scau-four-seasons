// SPDX-License-Identifier: MIT
// Decision layer only. No scene, wall-clock, animation or physics writes.
// Ideas studied, no third-party source included:
// https://github.com/OpenMW/openmw/blob/master/apps/openmw/mwmechanics/aisequence.cpp
//   Keep a destination while a higher-priority task interrupts the walk.
// https://github.com/recastnavigation/recastnavigation/blob/main/DetourCrowd/Source/DetourCrowd.cpp
//   Separate route choice from short-horizon velocity selection.
// +Z forward, +X left. Metres, seconds and absolute yaw in radians.
import {ShortPath,walkHeight} from './paths'
export type Point={x:number,z:number}
export type Seen=Point & {id:number,y:number,yaw:number,vx:number,vz:number,wave:number,sit:number,carry:number}
export type Sense={
  time:number,dt:number,me:Seen,others:Seen[],player:Seen,playerBusy?:boolean,
  scanFloor?:(p:Point,nearY:number)=>number,
  path?:(start:Point & {y:number},end:Point)=>Point[],
  car:Point & {yaw:number,speed:number,horn:boolean,mount?:{width:number,length:number}},
  ball:Point & {y:number,vx:number,vz:number,held:boolean},
  seats:(Point & {id:number,yaw:number,free:boolean})[],
  waypoints:Point[],clear:(from:Point,to:Point)=>boolean
}
export type Intent={vx:number,vz:number,yaw?:number,look?:number,act?:'sit'|'stand'|'wave'|'kick'|'jump'|'crouch',seat?:number,reason:string,
  priority?:'hazard'|'sport'|'social'|'travel',availableForRide?:boolean}

type Goal={kind:'walk',to:Point}|{kind:'visit',id:number,last:Point}|{kind:'rest',id:number}|{kind:'pause'}
type Profile={pace:number,sport:number,social:number,tired:number}
const profiles:Profile[]=[
  {pace:1.57,sport:1,   social:.46,tired:.08},
  {pace:1.45,sport:.94, social:.53,tired:.14},
  {pace:1.06,sport:.05, social:.43,tired:.96},
  {pace:1.21,sport:.23, social:.97,tired:.22},
  {pace:1.29,sport:.24, social:.86,tired:.16},
  {pace:1.91,sport:.47, social:.17,tired:.25},
  {pace:1.28,sport:.19, social:.39,tired:.41},
  {pace:1.65,sport:.42, social:.29,tired:.52},
]
const profile=(id:number)=>profiles[Math.abs(id-1)%profiles.length]
const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(b,v))
const dist=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.z-b.z)
const yaw=(from:Point,to:Point)=>Math.atan2(to.x-from.x,to.z-from.z)
const ahead=(p:Point,a:number,d:number)=>({x:p.x+d*Math.sin(a),z:p.z+d*Math.cos(a)})
const stop=(reason:string,look?:number):Intent=>({vx:0,vz:0,look,reason})
const facing=(a:Seen,b:Point)=>Math.cos(yaw(a,b)-a.yaw)
const sameLevel=(a:Seen,b:Seen)=>Math.abs(a.y-b.y)<1.3
const bends=[0,-.38,.38,-.83,.83,-1.38,1.38,-1.87,1.87]
const reach=1.55

/** Penalise the predicted closest approach, including two people walking
 * towards one another. At this cohort size a short scan beats a second grid. */
function personalSpace(me:Seen,other:Seen,vx:number,vz:number){
  const dx=other.x-me.x,dz=other.z-me.z
  if(dx*dx+dz*dz>16||!sameLevel(me,other))return 0
  const rx=vx-other.vx,rz=vz-other.vz,dot=dx*rx+dz*rz
  if(dot<=0)return 0
  const t=Math.min(.95,dot/(rx*rx+rz*rz+.001))
  const x=dx-t*rx,z=dz-t*rz
  return Math.max(0,1.05-x*x-z*z)*(2.4-t)
}

/** Sample footprint clearance in vehicle-local space. Includes parked cars,
 * so walking towards a friend never implies walking through a bonnet. */
function carCost(f:number,l:number,df:number,dl:number,body?:{width:number,length:number}){
  const z=(body?.length??5)/2,x=(body?.width??2)/2
  let penalty=0
  const current=Math.max(Math.abs(f)-z,Math.abs(l)-x)
  for(let j=1;j<=4;j++){
    const margin=Math.max(Math.abs(f+df*j*.24)-z,Math.abs(l+dl*j*.24)-x)
    if(margin<current)penalty=Math.max(penalty,(.72-margin)*5)
  }
  return penalty
}

export class Mind {
  private readonly traits:Profile
  private readonly route=new ShortPath()
  private seed:number
  private tired:number
  private goal:Goal={kind:'pause'}
  private until=-1
  private nextVisit=0
  private nextWave=0
  private greetUntil=-1
  private greetId=-1
  private standAt=-1
  private nextSeat=0
  private nextKick=0
  private playerPlayUntil=-1
  private supportUntil=-1
  private pursuitUntil=-1
  private supportMove=false
  private breakUntil=-1
  private followBallUntil=-1
  private shotUntil=-1
  private lastAim=0
  private yieldUntil=-1
  private heardUntil=-1
  private side=0
  private stuck=0
  private previous?:Point
  private requested=false
  private bend=0
  constructor(private readonly id:number){
    this.traits=profile(id)
    this.tired=this.traits.tired
    this.seed=Math.imul(id+127,0x9e3779b1)>>>0
  }
  private random(){
    this.seed=(Math.imul(this.seed,1664525)+1013904223)>>>0
    return this.seed/4294967296
  }
  private choose(s:Sense){
    const {me,time,seats,others,waypoints,clear}=s
    this.until=time+16+this.random()*9
    if(this.tired>.72&&time>=this.nextSeat){
      let best=15,seat,detour
      for(const p of seats){
        const d=dist(me,p)
        if(!p.free||d>=best)continue
        if(clear(me,ahead(p,p.yaw,.66))){best=d;seat=p}
        else if(!detour||d<dist(me,detour))detour=p
      }
      seat??=detour
      if(seat){this.goal={kind:'rest',id:seat.id};return}
    }
    if(time>=this.nextVisit&&this.random()<this.traits.social){
      let best=13,friend
      for(const p of others){
        const d=dist(me,p)
        if(!sameLevel(me,p)||d<1.1||d>12||p.sit>.1||Math.hypot(p.vx,p.vz)>2)continue
        const cost=d+(1-profile(p.id).social)*3
        if(cost<best&&clear(me,p)){best=cost;friend=p}
      }
      if(friend){
        this.goal={kind:'visit',id:friend.id,last:{x:friend.x,z:friend.z}}
        this.nextVisit=time+17+this.random()*8
        this.until=time+9
        return
      }
    }
    const n=waypoints.length,start=Math.floor(this.random()*n)
    let best=Infinity,to:Point|undefined,via:Point|undefined
    for(let j=0;j<Math.min(6,n);j++){
      const p=waypoints[(start+j)%n],d=dist(me,p)
      if(d<1.7)continue
      const cost=Math.abs(d-11)+this.random()*9
      if(cost<best&&(s.path||clear(me,p))){best=cost;to=p}
      else if(!via||d<dist(me,via))via=p
    }
    // A known campus destination can be around the corner.
    to??=via
    if(to){this.goal={kind:'walk',to};this.until=time+6+dist(me,to)/this.traits.pace;return}
    this.goal={kind:'pause'}
    this.until=time+1+this.random()*1.7
  }

  private walk(s:Sense,target:Point,speed:number,reason:string,look?:number):Intent{
    const {me,others,player,car}=s
    const step=this.route.next(s,target)
    if(!step.via){
      this.requested=true
      return stop('道路暂时封闭',look)
    }
    target=step.via
    const d=dist(me,target),aim=yaw(me,target)
    speed=Math.min(speed,d*3.4)
    if(speed<.07)return stop(reason,look)
    const sn=Math.sin(car.yaw),cs=Math.cos(car.yaw)
    const dx=me.x-car.x,dz=me.z-car.z
    const f=dx*sn+dz*cs,l=dx*cs-dz*sn
    const nearby=Math.abs(f)<7+Math.abs(car.speed)&&Math.abs(l)<6
    // Check only the most promising static rays. The body solver has final
    // authority on every physics step, including between decisions.
    let best=Infinity,out:Intent|undefined,bestBend=0,rays=0
    for(const angle of bends){
      const dir=aim+angle,vx=Math.sin(dir)*speed,vz=Math.cos(dir)*speed
      let cost=Math.abs(angle)*.46+Math.abs(angle-this.bend)*.12
      if(cost>=best)continue
      if(nearby)cost+=carCost(f,l,vx*sn+vz*cs-car.speed,vx*cs-vz*sn,car.mount)
      if(!s.playerBusy)cost+=personalSpace(me,player,vx,vz)
      for(const p of others)cost+=personalSpace(me,p,vx,vz)
      if(cost>=best)continue
      const aheadBy=Math.min(d,.55+speed*.42)
      // The straight segment is already verified by ShortPath; a proposed
      // sidestep must have its own swept clearance and walkable support.
      if((angle||step.state==='local')&&!Number.isFinite(walkHeight(s,me,me.y,ahead(me,dir,aheadBy)))){
        if(++rays>=5)break
        continue
      }
      best=cost;bestBend=angle;out={vx,vz,yaw:dir,look,reason}
      if(cost<.025)break
    }
    this.bend=bestBend
    if(!out||best>2.75){this.requested=true;return stop('等路让开',look??aim)}
    this.requested=true
    return out
  }

  /** Project the front or rear bumper onto the pedestrian's future path.
   * Save side choice until the whole vehicle has passed, not just its nose. */
  private traffic(s:Sense):Intent|undefined{
    const {me,car,time}=s
    const sn=Math.sin(car.yaw),cs=Math.cos(car.yaw)
    const dx=me.x-car.x,dz=me.z-car.z
    const f=(dx*sn+dz*cs)*(car.speed<0?-1:1),l=dx*cs-dz*sn
    const speed=Math.abs(car.speed)
    const reach=(car.mount?.width??2)/2+.55
    const eta=Math.max(0,f-(car.mount?.length??5)/2)/Math.max(.1,speed)
    const closing=speed>.45&&f>-2.98&&eta<1.65
    const warning=car.horn&&Math.abs(f)<10
    if(warning&&Math.abs(l)<7&&s.clear(me,car))this.heardUntil=time+.48
    if(this.side&&speed>.45&&f>-2.99&&f<6&&Math.abs(l)<3.4)this.yieldUntil=time+.16
    if((closing||warning)&&Math.abs(l)<4){
      const future=l+(me.vx*cs-me.vz*sn)*Math.min(eta,.85)
      const inLane=Math.abs(l)<(this.side?2.1:reach)||Math.abs(future)<reach||future*l<0
      const near={x:me.x-sn*(dx*sn+dz*cs)*.72,z:me.z-cs*(dx*sn+dz*cs)*.72}
      if(inLane&&s.clear(me,near)){
        if(!this.side){
          this.side=Math.abs(l)>.15?Math.sign(l):this.id%2?1:-1
          const test={x:me.x+cs*this.side*1.2,z:me.z-sn*this.side*1.2}
          if(!s.clear(me,test))this.side*=-1
        }
        this.yieldUntil=time+.58
        this.greetUntil=-1;this.shotUntil=-1
      }
    }
    if(time>=this.yieldUntil){this.side=0;return}
    const look=yaw(me,car)
    if(me.sit>.01)return {...stop('起身避车',look),act:'stand'}
    if(l*this.side>2.08||f< -3)return stop('等车经过',look)
    const shift=this.side*2.35-l
    const to={x:me.x+cs*shift,z:me.z-sn*shift}
    const pace=closing?clamp(Math.abs(shift)/Math.max(.25,eta)+.9,1.7,4.3):1.9
    // Highest priority. A predicted collision at this instant should not
    // make the walker freeze in the lane instead of stepping out of it.
    if(Number.isFinite(walkHeight(s,me,me.y,ahead(me,yaw(me,to),Math.min(1,Math.abs(shift)))))){
      return {vx:cs*this.side*pace,vz:-sn*this.side*pace,yaw:yaw(me,to),look,reason:'避让来车'}
    }
    return stop('观察车道',look)
  }

  private greet(s:Sense):Intent|undefined{
    const {me,player,others,time}=s
    if(this.greetUntil>time){
      const friend=this.greetId===0?(s.playerBusy?undefined:player):others.find(p=>p.id===this.greetId)
      if(friend&&sameLevel(me,friend)&&s.clear(me,friend)){
        const look=yaw(me,friend)
        return {...stop('打招呼',look),yaw:look}
      }
      this.greetUntil=-1
    }
    if(s.playerBusy||time<this.nextWave||me.wave>.01||me.carry>.01||!sameLevel(me,player))return
    const d=dist(me,player),reply=player.wave>.16+(this.id%5)*.028&&player.wave<.99
    if(player.wave>0&&!reply)return
    if(d>(reply?7:3.6)||d<.7||facing(me,player)<(reply?-.18:.38))return
    if(!reply&&(this.traits.social<.6||player.sit>.1||facing(player,me)<.35))return
    if(!s.clear(me,player))return
    let closer=0
    for(const p of others){
      if(sameLevel(p,player)&&dist(p,player)<d&&facing(p,player)>-.18&&s.clear(p,player))closer++
    }
    if(closer>=(reply?2:1))return
    return this.hello(s,player,reply?'回应招手':'招手问好')
  }

  private hello(s:Sense,p:Seen,reason:string):Intent{
    const look=yaw(s.me,p)
    this.greetId=p.id
    this.nextWave=s.time+10+this.random()*6
    this.greetUntil=s.time+.95+this.random()*.65
    return {...stop(reason,look),yaw:look,act:'wave'}
  }

  private pass(s:Sense,aim:number,reason:string):Intent{
    this.nextKick=s.time+1.85
    this.shotUntil=s.time+.68
    this.lastAim=aim
    this.pursuitUntil=-1
    return {...stop(reason,aim),yaw:aim,act:'kick'}
  }

  private football(s:Sense):Intent|undefined{
    const {me,player,others,ball,time,clear}=s
    if(time<this.shotUntil)return {...stop('收脚',this.lastAim),yaw:this.lastAim}
    // Remember who brought the ball. The player can drop it, step back,
    // or call a pass with a wave. Losing line of sight still blocks a pass.
    if(!s.playerBusy&&(ball.held||player.wave>.18||dist(player,ball)<.9)&&
       dist(me,ball)<11&&dist(me,player)<12&&sameLevel(me,player)&&clear(me,player)){
      this.playerPlayUntil=time+8
    }
    if(ball.held||me.carry>.05||Math.abs(ball.y-me.y)>1.15)return
    const d=dist(me,ball),sport=this.traits.sport
    if(d>3+sport*9||sport<.3||time<this.breakUntil)return
    if(d>1.5&&time>this.followBallUntil&&facing(me,ball)<-.25&&Math.hypot(ball.vx,ball.vz)<1)return
    if(!clear(me,ball))return
    // One receiver, one passer. A loose ball does not recruit the crowd.
    const playerD=s.playerBusy?Infinity:dist(ball,player)
    let to:Seen|undefined,best=Infinity
    if(playerD>1.8&&playerD<11&&sameLevel(me,player)&&player.sit<.05&&clear(ball,player)){
      to=player;best=playerD*(time<this.playerPlayUntil?.158:.44)
    }
    let otherCloser=playerD<1.05&&sameLevel(player,me)&&clear(me,player)
    for(const p of others){
      const pd=dist(ball,p),interest=profile(p.id).sport
      if(interest<.3||!sameLevel(p,me)||p.sit>.05||pd>12||!clear(ball,p))continue
      if(pd>1.5&&facing(p,ball)<-.25&&Math.hypot(ball.vx,ball.vz)<1)continue
      const score=pd/(.6+interest)
      if(score<d/(.6+sport)-.05||Math.abs(score-d/(.6+sport))<=.05&&p.id<me.id)otherCloser=true
      if(pd>2.1&&score<best){best=score;to=p}
    }
    if(!to&&playerD>1.25&&playerD<11&&sameLevel(me,player)&&player.sit<.05&&clear(ball,player))to=player
    // Read the incoming ball before the other passer finishes their stroke.
    // Start a volley at the predicted right boot. The controller still checks
    // actual contact on the forward stroke and can reject a missed pass.
    const speed=Math.hypot(ball.vx,ball.vz)
    if(sport>.78&&speed>.75&&time>=this.nextKick&&d<speed*.67+1){
      const sn= -ball.vx/speed,cs= -ball.vz/speed
      const forward=(ball.x-me.x)*sn+(ball.z-me.z)*cs
      const left=(ball.x-me.x)*cs-(ball.z-me.z)*sn
      if(forward>.2&&Math.abs(left)<.64){
        const aim=Math.atan2(sn,cs)
        const travel=speed*.236
        const err=forward-travel-.46
        if(Math.abs(err)<.29&&Math.hypot(err,left+.105)<.32&&
           Math.cos(aim-me.yaw)>.95&&ball.y<me.y+.38&&clear(me,ball)){
          return this.pass(s,aim,'迎球回传')
        }
        if(err>-.28){
          const shuffle=clamp((left+.105)*4,-1.3,1.3)
          return {vx:cs*shuffle,vz:-sn*shuffle,look:aim,yaw:aim,reason:'准备接球'}
        }
      }
    }
    if(otherCloser||time<this.nextKick){
      this.pursuitUntil=-1
      if(sport>.8&&d<9){
        if(this.supportUntil<0)this.supportUntil=time+5+this.random()*3
        if(time>this.supportUntil){
          this.breakUntil=time+3
          this.supportUntil=-1
          return
        }
        const look=yaw(me,ball)
        this.followBallUntil=time+1.5
        this.supportMove=d<2.8||d>6.5||(this.supportMove&&Math.abs(d-4.2)>.5)
        if(this.supportMove){
          const open=ahead(ball,look+Math.PI,4.2)
          if(clear(me,open))return this.walk(s,open,this.traits.pace,'拉开接球距离',look)
        }
        return {...stop('等队友传球',look),yaw:look}
      }
      return
    }
    this.supportUntil=-1
    if(!to)return
    if(this.pursuitUntil<0)this.pursuitUntil=time+4.5+d/1.65
    if(time>this.pursuitUntil){
      this.breakUntil=time+5;this.pursuitUntil=-1
      return
    }
    this.followBallUntil=time+2.3
    const lead=Math.min(.48,dist(ball,to)*.075)
    const landing={x:to.x+to.vx*lead,z:to.z+to.vz*lead}
    const aim=yaw(ball,clear(ball,landing)?landing:to)
    const sn=Math.sin(aim),cs=Math.cos(aim)
    const forward=(ball.x-me.x)*sn+(ball.z-me.z)*cs
    const left=(ball.x-me.x)*cs-(ball.z-me.z)*sn
    const prep=Math.min(.51,Math.max(0,(d-.47)/3.4))
    const target={x:ball.x+ball.vx*prep-.49*sn+.09*cs,z:ball.z+ball.vz*prep-.49*cs-.09*sn}
    if(forward<.19&&d<1.4){
      const side=left>0?-1:1
      target.x+=cs*side*.49;target.z-=sn*side*.49
    }
    if(dist(me,target)>.14||forward<.2||Math.abs(left)>.27){
      return this.walk(s,target,Math.min(3.8,.67+d*.8),'接近足球',yaw(me,ball))
    }
    const ready={...stop('瞄准传球',aim),yaw:aim}
    if(d>.68||Math.cos(me.yaw-aim)<.96||ball.y>me.y+.38||Math.hypot(me.vx,me.vz)>.95)return ready
    return this.pass(s,aim,to.id?'传给队友':'回传给玩家')
  }

  private routine(s:Sense):Intent{
    const {time,me,others,seats,player}=s
    if(time>=this.until)this.choose(s)
    const goal=this.goal
    if(goal.kind==='rest'){
      const seat=seats.find(p=>p.id===goal.id)
      if(!seat?.free){
        this.until=-1;this.nextSeat=time+2
        return stop('座位已占用')
      }
      if(this.nextSeat>time)return stop('准备落座')
      const front=(me.x-seat.x)*Math.sin(seat.yaw)+(me.z-seat.z)*Math.cos(seat.yaw)
      // The centre of a seat touches its own backrest at body width. Sweep to
      // the approach point, then let Game.sit check the actual transfer.
      const approach=ahead(seat,seat.yaw,.62)
      if(dist(me,seat)<.93&&front>.17&&s.clear(me,approach)){
        this.nextSeat=time+1.25
        return {...stop('坐下休息'),seat:seat.id,yaw:seat.yaw,act:'sit'}
      }
      return this.walk(s,approach,this.traits.pace,'去长凳')
    }
    if(goal.kind==='visit'){
      const p=others.find(a=>a.id===goal.id)
      if(!p||!sameLevel(me,p)||p.sit>.05||!s.clear(me,p)){
        // Search the last visible position, never track through walls.
        if(dist(me,goal.last)>.5)return this.walk(s,goal.last,this.traits.pace,'寻找同伴')
        this.until=-1
        return stop('寻找同伴')
      }
      goal.last={x:p.x,z:p.z}
      const a=yaw(me,p),d=dist(me,p)
      if(d>1.78)return this.walk(s,ahead(p,a,-1.35),this.traits.pace+.16,'去找同伴',a)
      this.until=Math.min(this.until,time+2.8)
      if(time>=this.nextWave&&me.wave<.01)return this.hello(s,p,'招呼同伴')
      return {...stop('和同伴停留',a),yaw:a}
    }
    if(goal.kind==='walk'){
      if(dist(me,goal.to)>.38){
        const glance=!s.playerBusy&&dist(me,player)<4&&sameLevel(me,player)&&facing(me,player)>.33&&s.clear(me,player)
        return this.walk(s,goal.to,this.traits.pace,'散步',glance?yaw(me,player):undefined)
      }
      this.goal={kind:'pause'};this.until=time+.5+this.random()*2.2
    }
    return stop('驻足',me.yaw+.58*Math.sin(time*1.6+this.id))
  }

  think(s:Sense):Intent{
    const {me,time,dt}=s
    if(this.requested&&this.previous&&dist(me,this.previous)<.23*dt)this.stuck+=dt
    else this.stuck=0
    this.requested=false
    this.previous={x:me.x,z:me.z}
    if(this.stuck>1.25){
      this.until=-1;this.nextSeat=time+3;this.stuck=0;this.bend=0
      this.breakUntil=time+3;this.pursuitUntil=-1;this.route.reset()
    }
    this.tired=clamp(this.tired+dt*(me.sit>.5?-.15:.006+Math.hypot(me.vx,me.vz)*.008),0,1)
    const dodge=this.traffic(s)
    if(dodge){this.until+=dt;return {...dodge,priority:'hazard',availableForRide:false}}
    if(me.sit>.01){
      if(this.standAt<0)this.standAt=time+5+this.random()*6
      if(time>=this.standAt){
        this.until=-1;this.nextSeat=time+12
        return {...stop('休息结束'),act:'stand',priority:'travel',availableForRide:false}
      }
      return {...stop('休息',me.yaw+.35*Math.sin(time*.91+me.id)),priority:'travel',availableForRide:false}
    }
    this.standAt=-1
    const greeting=this.greet(s)
    const task=greeting??this.football(s)
    if(task){
      this.until+=dt
      return {...task,priority:greeting?'social':'sport',availableForRide:!!greeting}
    }
    const regular=this.routine(s)
    if(time<this.heardUntil&&!regular.act)regular.look=yaw(me,s.car)
    regular.priority=this.goal.kind==='visit'?'social':'travel'
    regular.availableForRide=!regular.act&&!me.carry
    return regular
  }
}
