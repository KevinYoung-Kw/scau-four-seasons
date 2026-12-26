// SPDX-License-Identifier: MIT
import R from '@dimforge/rapier3d-compat'
import type {Entity,Vec} from '../content/schema'
import type {Physics} from '../kernel/physics'
import {DT,HZ,type TravelState} from '../kernel/protocol'
import {approach,clamp,delta,dot,forward,look,plane,rot,vadd,vec,wave,xyz} from '../kernel/math'
import {toVehicle,vehicleBody,vehicleQ} from './riding'

export const bike='clean.mint',patrol='clean.patrol'
type Bin={yaw:number;pitch:number;roll:number;down:number;floor:number}
export type Collection={
  enabled?:boolean;owner?:string;parked?:boolean;bins:Record<string,Bin>;train:string[];pending:string[];duty:string[]
  phase:number;distance:number;lastYaw:number;load:number;cooldown:number
  lifting?:{id:string;start:number}
  spill?:{start:number;side:number;count:number}
  notice?:{text:string;until:number}
}
type Emit=(type:string,subject:string,target:string,data:Record<string,unknown>)=>void
export function startCollection(entities:Entity[]):Collection{
  const bins:Record<string,Bin>={},duty:string[]=[]
  const staffed=entities.some(e=>e.id===patrol)
  for(const e of entities)if(e.view?.kind==='wheelieBin'){
    bins[e.id]={yaw:e.yaw??0,pitch:0,roll:0,down:0,floor:e.p[1]-.535}
    if(staffed&&e.id.startsWith('clean.duty'))duty.push(e.id)
  }
  return {bins,duty,train:[],pending:[],phase:0,distance:0,lastYaw:0,load:0,cooldown:0}
}
function notice(s:TravelState,text:string){
  s.collection!.notice={text,until:s.tick+HZ*2}
}
function release(s:TravelState,from:number,reason:string,emit:Emit){
  const c=s.collection!
  c.pending=[]
  c.cooldown=s.tick+(reason==='manual'?45:HZ)
  const loose=c.train.splice(from)
  if(!c.train.length)delete c.spill
  if(!loose.length)return
  emit('tow.released',c.owner!,loose[0],{count:loose.length,reason})
  notice(s,reason==='obstacle'?'拖绳受阻，后段已脱钩':'已解开 '+loose.length+' 个桶')
}
export function toggleTow(s:TravelState){
  const c=s.collection!
  c.enabled=!c.enabled
  c.pending=[]
  notice(s,c.enabled?'自动接桶已开启':c.train.length?'停止接桶，已挂的桶仍保留':'自动接桶已关闭')
}
// A towing bridle is external to the load bay. Never drag a convoy
// through scenery when its tractor is lifted onto a different surface.
// Call only after the destination and the driver's exit have been reserved.
export function detachForRecovery(s:TravelState,id:string,yaw:number,emit:Emit){
  const c=s.collection
  if(!c||c.owner!==id)return
  if(c.train.length||c.pending.length)release(s,0,'recovery',emit)
  c.load=0
  c.lastYaw=yaw
  delete c.parked
}
export function unload(s:TravelState,emit:Emit){
  const c=s.collection!
  if(c.train.length)release(s,c.train.length-1,'manual',emit)
}

// Parameterise the plaza oval by arc length. Both the driver and the
// player use the same trailing constraints; the bins never sample the oval.
function route(t:number):Vec{return [123-12*Math.cos(t),.65,483-6.2*Math.sin(t)]}
function pose(p:Physics,id:string,at:Vec,yaw:number,pitch=0,roll=0){
  const body=p.object(id)
  body.setNextKinematicTranslation(xyz(at))
  body.setNextKinematicRotation(rot(vehicleQ(yaw,pitch,roll)))
}
// Reserve the entire rotated box, including the outer wheel faces.
const binBox=new R.Cuboid(.321,.5355,.321)
const halfTurn=Math.PI/2
// The two branches of the bridle run from the rear eye to the handle.
// Solve the taut line from the outboard side of the rope binding,
// 933 mm above and 95 mm ahead of the upright axle. Moving the palm
// support inside the binding must not change the train's clearance.
export const eyeHeight=1.015
export const leadReach=.69
function slingPitch(eye:number){
  const drop=Math.sqrt(.324**2-.13**2-.105**2)
  return clamp(Math.atan2(.095,.933)-Math.acos(clamp((eye-drop-.101)/Math.hypot(.933,.095),-1,1)),-.79,-.64)
}
const towPitch=slingPitch(eyeHeight)
export function binHeight(pitch:number,roll:number){
  return (.536*Math.cos(roll)+.322*Math.abs(Math.sin(roll)))*Math.cos(pitch)-.322*Math.sin(pitch)
}
function moveBin(p:Physics,id:string,b:Bin,lead:Vec|undefined,lean:number,previous?:string,firstLength=1,angle=towPitch){
  const from=p.p(id)
  if(!lead&&b.pitch===0&&b.roll===b.down*halfTurn)return from
  const gap=lead?plane(from,lead):0
  // At cruise the two parallel 64 cm boxes need 64 / cos(pitch) cm
  // between axles. Leave 6 mm normal clearance, more on a bend.
  const length=previous ? .646/Math.cos(angle) : firstLength
  const distance=lead?clamp(gap-length,0,25*DT):0
  const direction=lead?look(from,lead):b.yaw
  const yaw=lead&&gap>.55?wave(b.yaw+clamp(wave(direction-b.yaw),-7*DT,7*DT)):b.yaw
  const pitch=approach(b.pitch,lead&&!b.down&&Math.abs(b.roll)<.36?angle:0,DT*3.8)
  const roll=approach(b.roll,b.down?b.down*halfTurn:lead?lean:0,DT*(b.down?4.4:3.8))
  const q=vehicleQ(yaw,pitch,roll),turn=rot(q)
  const peer=previous?p.object(previous):undefined
  const ignore=previous?[id,previous]:[id]
  // The passenger moves with the bin as it settles after a release.
  if(p.occupiedBin===id)ignore.push('player')
  const height=binHeight(pitch,roll)
  const axis=forward(direction)
  // The preceding body has already reserved its next pose. Test against
  // that exact orientation, not the old broad-phase proxy one tick behind.
  function candidate(step:number){
    const at=vadd(from,axis,step)
    const floor=step?p.support([at[0],b.floor,at[2]],.19,.26,[id]):{y:b.floor}
    if(!floor)return
    at[1]=floor.y+height
    if(peer&&binBox.intersectsShape(xyz(at),turn,binBox,peer.nextTranslation(),peer.nextRotation()))return
    if(p.blocked(at,binBox,ignore,q))return
    return at
  }
  let at=candidate(distance)
  // Unhooking at rest rotates the lower lip towards the bin in front.
  // Let the free wheels roll back a few millimetres if the arc is blocked.
  if(!at&&!lead&&!b.down&&b.pitch<0)at=candidate(-.012)??candidate(-.026)
  if(!at&&distance&&peer){
    // Only pull as far as the outside corners and changing pitch allow.
    let lo=0,hi=distance
    for(let i=0;i<7;i++){
      const mid=(lo+hi)/2,fit=candidate(mid)
      if(fit){at=fit;lo=mid}else hi=mid
    }
  }
  if(!at)return
  pose(p,id,at,yaw,pitch,roll)
  Object.assign(b,{yaw,pitch,roll,floor:at[1]-height})
  return at
}
export function hitch(e:Entity):Vec{
  const body=e.body!
  if(body.shape!=='box')throw Error('Expected vehicle box')
  // The cart operator walks behind the handle. Route the lead round
  // the outside of the pusher, keeping the first bin clear of their feet.
  if(e.ride?.cart)return [0,.21,e.ride.seat[2]-e.ride.offset[2]+.44]
  if(e.view?.kind==='collectionBike')return [0,eyeHeight-.55,.824]
  const [,height,length]=body.size
  return [0,Math.min(.54,height*.68)-height/2,length*.5+.015]
}
// When backing, the touching bins move as one supported pack. Reserve the
// full step before the chassis advances: an obstruction at the tail stops
// the driver too. Use the current relative poses, including slack at a bend.
export function reverseTrain(c:Collection,p:Physics,e:Entity,origin:Vec,startYaw:number){
  const moving=c.train.slice()
  const ignore=[e.id,'player',...moving]
  const spec=e.ride!
  const body=p.object(e.id)
  const initial=new Map<string,number>()
  // Extend only this step's contact set. A bumper never ties a rope or
  // takes ownership of a bin. Patrol equipment stays with its operator.
  function push(id:string){
    if(!Object.hasOwn(c.bins,id)||c.duty.includes(id)||ignore.includes(id)||p.remoteBins.has(id))return false
    moving.push(id);ignore.push(id)
    return true
  }
  return {ids:c.train,push,reserve:(foot:Vec,yaw:number,pitch:number,roll:number)=>{
    const turn=wave(yaw-startYaw)
    const centre=vehicleBody(foot,spec,yaw,pitch,roll)
    const hull=rot(vehicleQ(yaw,pitch,roll))
    const steps:{id:string;at:Vec;angle:number;floor:number;rotation:ReturnType<typeof rot>}[]=[]
    for(const id of moving){
      const b=c.bins[id],from=p.p(id)
      if(!initial.has(id))initial.set(id,b.yaw)
      const at=vadd(foot,toVehicle(delta(from,origin),turn,0))
      at[0]=Math.fround(at[0]);at[2]=Math.fround(at[2])
      const ground=p.support([at[0],b.floor,at[2]],.19,.26,ignore)
      if(!ground||p.outside(at))return 'road.edge'
      // Spawned bins rest at y=.535, half a millimetre inside our
      // conservative shell. Reserve the same floor clearance as moveBin.
      const height=binHeight(b.pitch,b.roll)
      at[1]=Math.fround(ground.y+height)
      const angle=wave(initial.get(id)!+turn),q=vehicleQ(angle,b.pitch,b.roll),rotation=rot(q)
      let hit=p.blocked(at,binBox,ignore,q)
      while(hit&&push(hit))hit=p.blocked(at,binBox,ignore,q)
      if(hit)return hit
      for(let i=0;i<body.numColliders();i++){
        if(binBox.intersectsShape(xyz(at),rotation,body.collider(i).shape,xyz(centre),hull))return id
      }
      for(const other of steps){
        if(plane(at,other.at)<1.9&&binBox.intersectsShape(xyz(at),rotation,binBox,xyz(other.at),other.rotation))return id
      }
      steps.push({id,at,angle,floor:ground.y,rotation})
    }
    for(const {id,at,angle,floor} of steps){
      const b=c.bins[id]
      b.yaw=angle;b.floor=floor
      if(!c.train.includes(id))p.movedBins.add(id)
      pose(p,id,at,angle,b.pitch,b.roll)
    }
    return null
  }}
}

function follow(s:TravelState,p:Physics,ids:string[],head:Vec,yaw:number,load:number,emit:Emit,owner:string){
  const c=s.collection!
  // First link starts behind the saddle. Each following link pivots at
  // the previous bin, so a turn propagates from the front to the tail.
  // Leave room for the rear corner swept by a steering bike. Pay out
  // at most 12 cm, recovering it as soon as the bars straighten.
  const arc=owner===bike?Math.min(.12,Math.abs(s.vehicles[owner].steer)*.88):0
  const firstLength=owner===bike||owner===patrol ? leadReach+arc : 1
  const angle=ids.length&&(owner===bike||owner===patrol)?slingPitch(head[1]-c.bins[ids[0]].floor):towPitch
  let lead=head
  for(let i=0;i<ids.length;i++){
    const id=ids[i],b=c.bins[id]
    const at=p.p(id),gap=plane(at,lead)
    const prev=i?ids[i-1]:owner
    if(ids===c.train&&!c.spill&&(gap>2.8||p.cast(lead,at,.035,[prev,id,'player'])||
        (!i&&dot(delta(head,at),forward(yaw))<.3))){
      release(s,i,'obstacle',emit)
      break
    }
    // While reeling in from the side, keep the entire turned rim
    // behind the bumper until the axle has lined up with the bike.
    const bearing=i?0:wave(look(at,head)-yaw)
    const reach=i?0:(firstLength+.27*Math.abs(Math.sin(bearing)))/Math.max(.4,Math.cos(bearing))
    const next=moveBin(p,id,b,lead,clamp(-load*(1+Math.min(i,7)*.36)*.013,-.30,.30),i?prev:undefined,reach,angle)
    if(!next&&gap>1.75){
      if(ids===c.train&&!c.spill)release(s,i,'obstacle',emit)
      break
    }
    lead=next??p.p(id)
  }
}
// Lifting requires an empty hand, a stable footing and a clear reach to
// one fallen bin. A released bin cannot be righted by driving past it.
export function fallenInReach(s:TravelState,p:Physics){
  const c=s.collection,a=s.actor
  if(!c||c.lifting||a.riding||a.seated||a.held||a.transition||a.righting||!a.grounded||a.water?.swimming)return
  const hand=vadd(a.p,[0,.86,0])
  let nearest:string|undefined,range=1.42
  for(const [id,b] of Object.entries(c.bins)){
    if(!b.down||c.duty.includes(id)||p.remoteBins.has(id))continue
    if(c.train.includes(id)&&(!c.owner||Math.abs(s.vehicles[c.owner].speed)>.15||
      c.spill&&s.tick-c.spill.start<c.spill.count*8+42))continue
    const at=p.p(id),gap=plane(a.p,at)
    if(gap>range||Math.abs(b.floor-a.p[1])>.58||p.cast(hand,at,.035,['player',id]))continue
    nearest=id;range=gap
  }
  return nearest
}
// A rotating bin sweeps up to 70 cm from its centre. Reserve that arc
// plus the player's capsule before the hands take the load.
export const liftReachTicks=18,liftTicks=72
export function tooClose(s:TravelState,p:Physics,id:string){
  const c=s.collection!
  return (c.train.includes(id)?c.train:[id]).some(key=>plane(s.actor.p,p.p(key))<1.01)
}
export function liftBins(s:TravelState,p:Physics){
  const id=fallenInReach(s,p)
  if(!id)return false
  const c=s.collection!
  if(tooClose(s,p,id)){
    notice(s,'退半步，给桶留出扶正空间')
    return true
  }
  c.lifting={id,start:s.tick}
  s.actor.v=[0,0,0]
  return true
}
function advanceLift(s:TravelState,p:Physics,emit:Emit){
  const c=s.collection!,lift=c.lifting!
  const age=s.tick-lift.start
  if(age>=liftTicks)delete c.lifting
  if(age!==liftReachTicks)return
  const id=lift.id,linked=c.train.includes(id)
  for(const key of linked?c.train:[id]){
    c.bins[key].down=0
    p.movedBins.add(key)
    emit('tow.righted','player',key,{})
  }
  if(linked){
    delete c.spill
    c.cooldown=s.tick+HZ
    c.load=0
  }
  notice(s,linked?'整队扶正，回车旁继续牵引':'垃圾桶已扶正')
}
function collect(s:TravelState,p:Physics,head:Vec,yaw:number,emit:Emit,width:number){
  const c=s.collection!,ahead=forward(yaw),host=c.owner!
  for(const [id,b] of Object.entries(c.bins)){
    if(c.duty.includes(id)||c.train.includes(id)||p.remoteBins.has(id))continue
    const point=p.p(id)
    if(Math.abs(head[1]-point[1])>.85||plane(head,point)>width/2+1.65||p.cast(head,point,.04,[host,id,'player']))continue
    if(b.down||Math.abs(b.roll)>.05)continue
    if(!c.pending.includes(id))c.pending.push(id)
  }
  // Reserve on passing the bike, couple only when the last hitch arrives.
  // No rope across the whole train and no teleporting through a wall.
  const last=c.train.at(-1),tail=last?p.p(last):head
  const axis=last?forward(c.bins[last].yaw):ahead
  c.pending=c.pending.filter(id=>!p.remoteBins.has(id)&&plane(head,p.p(id))<c.train.length*1.6+4)
  const index=c.pending.findIndex(id=>{
    const point=p.p(id)
    return dot(delta(tail,point),axis)>(last ? .3 : .95)&&plane(tail,point)<(last?2.2:2.45)&&
      Math.abs(tail[1]-point[1])<.85&&!p.cast(tail,point,.04,[last??host,id,'player'])
  })
  if(index<0)return
  const [id]=c.pending.splice(index,1)
  c.train.push(id)
  emit('tow.attached',host,id,{count:c.train.length})
}
// A longer train sways more, but the tail cannot multiply a gentle
// correction without limit. At eight bins the threshold is still 5.94 m/s².
export const tipLimit=(count:number)=>6.9/(1+.032*clamp(count-3,0,5))
export function advanceCollection(s:TravelState,p:Physics,emit:Emit,vehicle?:Entity){
  const c=s.collection!,v=vehicle&&s.vehicles[vehicle.id]
  if(c.lifting)advanceLift(s,p,emit)
  if(!vehicle||c.owner&&vehicle.id!==c.owner)delete c.enabled
  if(!c.enabled&&c.pending.length)c.pending=[]
  // Keep the bridle on the parked vehicle through the whole recovery,
  // even when the rider steps away or saves before remounting.
  if(!vehicle&&c.train.length&&(c.spill||c.parked)){
    c.parked=true
    c.pending=[]
    c.load=0
    for(const id of c.train)moveBin(p,id,c.bins[id],undefined,0)
  }else if(c.owner!==vehicle?.id){
    if(c.train.length||c.pending.length)release(s,0,'park',emit)
    c.owner=vehicle?.id
    c.load=0
    c.lastYaw=v?.yaw??0
  }
  if(vehicle||!c.train.length)delete c.parked
  if(vehicle&&v&&vehicle.body?.shape==='box'){
    // The driver has scheduled this tick’s movement. Pull from its end pose
    // so the first rope does not stretch by speed / HZ during acceleration.
    const head=vadd(vec(p.object(vehicle.id).nextTranslation()),toVehicle(hitch(vehicle),v.yaw,v.pitch,v.roll))
    if(c.enabled&&!c.spill&&v.speed>.2&&s.tick>=c.cooldown)collect(s,p,head,v.yaw,emit,vehicle.body.size[0])
    // Keyboard steering goes straight to full deflection. Build roll over
    // a sustained turn, then unload quickly when straightening or braking.
    const lateral=clamp(v.speed*wave(v.yaw-c.lastYaw)*HZ,-10,10)
    const easing=c.load*lateral<0||Math.abs(lateral)<Math.abs(c.load)
    c.load+=(lateral-c.load)*(easing?.1:.024)
    const count=c.train.length
    if(!c.spill&&count>=3&&Math.abs(v.speed)>4.4&&Math.abs(c.load)>tipLimit(count)&&s.tick>=c.cooldown){
      c.spill={start:s.tick,side:-Math.sign(c.load),count}
      c.pending=[]
      notice(s,'连环翻桶！下车后靠近倒桶扶正')
    }
    // Each taut link passes the overturning moment toward the driver.
    // Retain the original indices if a player manually drops the tail.
    if(c.spill){
      const {start,side,count:initial}=c.spill
      const elapsed=s.tick-start
      for(let i=count-1;i>=0;i--){
        const id=c.train[i],b=c.bins[id]
        if(!b.down&&elapsed>=(initial-1-i)*8){
          b.down=side
          emit('tow.tipped',vehicle.id,id,{speed:Math.abs(v.speed),count})
        }
      }
    }
    if(v.speed<0&&!c.spill)c.pending=[]
    else follow(s,p,c.train,head,v.yaw,c.load,emit,vehicle.id)
    c.lastYaw=v.yaw
  }
  for(const [id,b] of Object.entries(c.bins)){
    if(c.train.includes(id)||c.duty.includes(id)||p.remoteBins.has(id))continue
    // A pushed loose bin already owns this tick's translation. Resume
    // settling once the bumper moves away.
    if(v&&v.speed<0&&plane(p.p(id),vec(p.object(id).nextTranslation()))>.00001)continue
    moveBin(p,id,b,undefined,0)
  }
  if(!c.duty.length||plane(s.actor.p,[123,.1,483])>95)return
  const at=route(c.phase),next=c.phase+2.45*DT/Math.hypot(12*Math.sin(c.phase),6.2*Math.cos(c.phase))
  const to=route(next),yaw=look(at,to)
  const convoy=[patrol,...c.duty]
  if(!c.duty.some(id=>{
    const b=c.bins[id],pos=p.p(id)
    return p.box(vadd(pos,forward(b.yaw),.18),[.77,1.01,1.08],convoy,b.yaw)
  })&&!p.box(vadd(to,forward(yaw),.4),[.78,1.03,2.25],[patrol],yaw)&&
     !c.duty.some(id=>plane(s.actor.p,p.p(id))<.85)){
    c.phase=next%(Math.PI*2)
    c.distance+=plane(at,to)
    pose(p,patrol,to,yaw)
    const rear=vadd(to,forward(yaw),-.824)
    rear[1]+=eyeHeight-.55
    follow(s,p,c.duty,rear,yaw,0,emit,patrol)
  }
}
