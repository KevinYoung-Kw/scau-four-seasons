// Shared access planner. All clearance checks use the same Rapier world as walking.
import type {Entity,Vec} from '../content/schema'
import type {Physics} from '../kernel/physics'
import {doorRange} from './doorSweep'
import {chairPath,chairSample,deskRest,sideChair,sideLanding,sideTicks} from './chairStep'
import {pilot,cabinEntries} from './cabin'
import {toVehicle} from './riding'
import type {Vehicle} from '../kernel/protocol'
import {swimDraft} from './fluid'
import {rotateBy} from './handPose'
import type {Pose} from '../kernel/protocol'
import {columnTicks,cabinTicks,HEIGHT,RADIUS,type Position,type Transition,type Actor} from '../kernel/protocol'
import {clamp,delta,dist,dot,euler,forward,look,mul,norm,plane,right,vadd,wave,xyz} from '../kernel/math'

export type TransferSpace=Pick<Physics,'cast'|'support'|'canStand'|'traceWalk'|'object'|'blocked'>&{
  previewSegment?:Physics['clearStandingSegment']
  contactBox?:Physics['contactBox']
  standBlocker?:Physics['standBlocker']
}

/** HUD and inspectors may read the player's resident contacts, but a
 * possible boarding path must never start streaming a neighbouring tile.
 * Executing the command always replans against the authoritative world. */
export function residentTransfers(p:Physics):TransferSpace{
  return {
    cast:p.cast.bind(p),support:p.support.bind(p),traceWalk:p.traceWalk.bind(p),
    object:p.object.bind(p),blocked:p.blocked.bind(p),previewSegment:p.clearStandingSegment.bind(p),
    contactBox:p.contactBox.bind(p),standBlocker:p.standBlocker.bind(p),
    canStand:(q,id,sole=0)=>!p.outside(q)&&!p.standBlocker(q,['player',id??''],sole)
  }
}

type Slot=NonNullable<Entity['seat']>['slots'][number]
type Entry={e:Entity;slot:Slot;key:string}
export type SeatLocation={host:string;slot:string;p:Vec;yaw:number;height:number;depth:number;name:string;stable:boolean;entry?:Vec}
const key=(p:Vec)=>Math.floor(p[0]/4)+':'+Math.floor(p[2]/4)
const smooth=(t:number)=>clamp(t)**2*(3-2*clamp(t))

/** A parked vehicle can pitch and roll. Transform both the passenger's
 * contact point and the ground approach from its actual rigid frame.
 * The seated figure remains upright about the cushion contact. */
export function passengerFrame(slot:Slot,pose:Pose){
  const at=(pt:Vec)=>vadd(pose.p,rotateBy(pt,pose.q))
  const p=at(slot.at),front=rotateBy(forward(slot.yaw??0),pose.q)
  p[1]-=slot.height
  return {p,entry:at(slot.entry!),yaw:Math.atan2(-front[0],-front[2])}
}
export class SeatIndex{
  readonly byKey=new Map<string,Entry>()
  private spatial=new Map<string,Entry[]>()
  private moving:Entry[]=[]
  private cabins=new Map<string,{reach:number;rows:Entry[]}>()
  constructor(entities:Entity[],private physics:Physics){
    for(const e of entities)for(const slot of e.seat?.slots??[]){
      const entry={e,slot,key:e.id+'.'+slot.id}
      this.byKey.set(entry.key,entry)
      if(slot.entry){
        const cabin=this.cabins.get(e.id)??{reach:0,rows:[] as Entry[]}
        cabin.reach=Math.max(cabin.reach,norm(slot.at))
        cabin.rows.push(entry);this.cabins.set(e.id,cabin)
        continue
      }
      if(e.body?.mode==='dynamic'){this.moving.push(entry);continue}
      const k=key(this.location(entry).p)
      if(!this.spatial.has(k))this.spatial.set(k,[])
      this.spatial.get(k)!.push(entry)
    }
  }
  private location({e,slot,key}:Entry,body?:Pose):SeatLocation{
    let o=e.p,yaw=e.yaw??0,stable=true
    if(slot.entry){
      const pose=body??this.physics.pose(e.id)
      return {host:e.id,slot:key,...passengerFrame(slot,pose),height:slot.height,depth:slot.depth,
        name:e.name+' · '+slot.id.slice(1)+' 号座',stable:norm(pose.v)<.105&&norm(pose.spin)<.165}
    }
    if(e.body?.mode==='fixed'&&e.body.rotation){
      // Rotate the contact and local gaze through the same XYZ frame as
      // Rapier. The foot reference drops in world gravity, not local Y.
      const [a,b,c,d]=euler(e.body.rotation)
      const spin=([x,y,z]:Vec):Vec=>{
        const u=2*(b*z-c*y),v=2*(c*x-a*z),t=2*(a*y-b*x)
        return [x+d*u+b*t-c*v,y+d*v+c*u-a*t,z+d*t+a*v-b*u]
      }
      const front=spin(forward(slot.yaw??0))
      const p=vadd(vadd(o,spin(slot.at)),[0,-slot.height,0])
      return {host:e.id,slot:key,p,yaw:Math.atan2(-front[0],-front[2]),height:slot.height,depth:slot.depth,name:e.name,stable}
    }
    if(e.body?.mode==='dynamic'){
      const pose=this.physics.pose(e.id)
      const [x,y,z,w]=pose.q
      o=pose.p;yaw=Math.atan2(2*(x*z+w*y),1-2*(x*x+y*y))
      stable=x*x+z*z<.0016&&norm(pose.v)<.105&&norm(pose.spin)<.165
    }
    const [x,y,z]=slot.at
    const p=vadd(vadd(vadd(o,right(yaw),x),forward(yaw),-z),[0,y-slot.height,0])
    return {host:e.id,slot:key,p,yaw:wave(yaw+(slot.yaw??0)),height:slot.height,depth:slot.depth,name:e.name,stable}
  }
  resolve(key:string){
    const item=this.byKey.get(key)
    return item?this.location(item):null
  }
  near(p:Vec,radius=2.2,yaw?:number){
    const candidates:Entry[]=[...this.moving],r=Math.ceil(radius/4)
    for(let x=-r;x<=r;x++)for(let z=-r;z<=r;z++){
      const list=this.spatial.get(key(vadd(p,[x*4,0,z*4])))
      if(list)candidates.push(...list)
    }
    // View yaw is independent from feet and torso yaw. In a narrow aisle
    // prefer the bench being looked at, without imposing a facing rule.
    const view=yaw===undefined?undefined:forward(yaw)
    const cost=(a:SeatLocation)=>{
      if(a.entry)return dist(a.entry,p)+.14*dist(a.p,p)
      if(!view)return dist(a.p,p)
      const rel=delta(a.p,p),aim=dot(rel,view)/Math.max(.01,plane(a.p,p))
      // In a double-sided row, looking straight at one station takes
      // priority over the next chair's slightly closer back.
      const side=aim>.72&&dot(rel,forward(a.yaw))>0&&a.depth<.53
      return dist(a.p,p)-.105*aim-(side?.335*smooth((aim-.72)/.255):0)
    }
    const nearby=candidates.map(row=>this.location(row))
    for(const [host,cabin] of this.cabins){
      if(plane(p,this.physics.p(host))>radius+cabin.reach+1)continue
      const body=this.physics.pose(host)
      for(const row of cabin.rows)nearby.push(this.location(row,body))
    }
    return nearby.filter(row=>dist(row.entry??row.p,p)<=radius)
      .sort((a,b)=>cost(a)-cost(b)||a.slot.localeCompare(b.slot))
  }
}

// A wide aisle gives the actor room for a full step and turn. Between
// opposing seats, centre the landing in the actual gap. A short access
// distance is a candidate only. The normal sole, head and swept capsule
// checks still decide whether entry or exit can proceed.
export function seatApproach(p:Pick<Physics,'cast'|'support'>,host:string,dock:Vec,yaw:number){
  const start=vadd(dock,[0,RADIUS+.055,0])
  const dir=forward(yaw),skip=['player',host]
  const hit=p.cast(start,vadd(start,dir,1.22),RADIUS,skip)
  if(!hit){
    // At a terrace the next step may be *down*, invisible to a horizontal
    // sweep. Centre both soles on the actual tread, clear of the seat lip.
    // Keep the long turning stride on ordinary flat aisles.
    const level=(d:number)=>{
      const f=p.support(vadd(dock,dir,d),.24,.25,skip)
      return !!f&&Math.abs(f.y-dock[1])<=.21
    }
    if(!level(1.22)){
      for(const d of [.79,.69,.59,.51]){
        if(level(d)&&level(d-.15)&&level(d+.15))return d
      }
    }
    return 1.22
  }
  if(hit.distance<.54){
    const at=vadd(start,forward(yaw),.49)
    // A post at one shoulder can still be served from the normal landing
    // via the existing side-step. Never pick a point inside that post.
    if(p.cast(at,vadd(at,[0,1.1,0]),RADIUS,['player']))return 1.22
  }
  // Keep a margin at both ends for steering. Wider seats, overhangs and
  // floor edges are checked separately at the proposed landing.
  return Math.max(.49,Math.min(hit.distance-.045,(hit.distance+RADIUS+.15)*.5))
}

// A shallow perch needs less turning room than a deep chair. Set the
// waypoint close enough to select the intended seat at a corner.
export function seatReach(p:Pick<Physics,'cast'|'support'>,seat:SeatLocation){
  return Math.min(seat.depth<.30 ? .86 : 1.22,seatApproach(p,seat.host,seat.p,seat.yaw))
}

export function seatEntries(dock:Vec,yaw:number,approach:number,exit=false,side=1){
  const f=forward(yaw),r=right(yaw),reach=exit?1.06:.91
  const distances=approach<reach?[approach,reach]:[reach]
  const options:Vec[]=[]
  for(const d of distances)for(const x of [0,.36,-.36,.67,-.67])options.push(vadd(vadd(dock,f,d),r,x*side))
  return options
}

export const seated=(t:Transition)=>t.kind==='sit'||t.kind==='stand'
export const entering=(t:Transition)=>t.kind==='mount'||t.kind==='sit'
export function phase(t:Transition){
  const f=t.index/t.duration
  return entering(t)?f:1-f
}
// Reverse the very same choreography when cancelling. Looking at the
// vehicle is a body action; it must not whip the player's camera sideways.
const gearTicks=84
export const approachSpan=(t:Pick<Transition,'walk'|'via'|'corner'|'flank'|'cart'|'inCart'>&{dock?:Vec})=>{
  const start=t.corner??t.walk,end=t.flank??t.via
  return dist(t.walk,start)+dist(start,end)+dist(end,t.via)+(t.cart&&!t.inCart&&t.dock?dist(t.via,t.dock):0)
}
function approachPoint(t:Transition,alpha:number){
  if(!t.corner)return vadd(t.walk,delta(t.via,t.walk),alpha)
  const span=approachSpan(t),at=alpha*span,first=dist(t.walk,t.corner)
  return at<first?vadd(t.walk,delta(t.corner,t.walk),at/first):
    vadd(t.corner,delta(t.via,t.corner),(at-first)/Math.max(1e-8,span-first))
}
const graspTicks=22,cartSeatTicks=90,passengerTicks=127
export type GearState=Pick<Transition,'column'|'cart'|'inCart'|'cabin'|'rolling'|'equipped'|'personal'|'passenger'>
export function transferDuration(kind:Transition['kind'],span:number,turn:number,bodyTurn=turn,gear:GearState={},aisle=false){
  if(gear.passenger)return passengerTicks+(kind==='stand'?Math.ceil(span*58):Math.max(18,Math.ceil(span*43),Math.ceil(Math.abs(wave(bodyTurn))*24)))
  if(gear.inCart&&kind==='dismount')return gear.rolling===undefined?cartSeatTicks:Math.round(68-16*clamp(Math.abs(gear.rolling)/5))
  if(gear.cart)return (gear.inCart?cartSeatTicks:graspTicks)+Math.max(8,Math.ceil(span*47),Math.ceil(Math.max(Math.abs(wave(turn)),Math.abs(wave(bodyTurn)))*19))
  if(gear.cabin)return kind==='mount'?cabinTicks+(gear.column?columnTicks:0)+Math.ceil(span*43):gear.rolling!==undefined?Math.round(104-35*clamp(Math.abs(gear.rolling)/9)):148
  if(kind==='dismount'&&gear.rolling!==undefined)return Math.round(62-18*clamp(Math.abs(gear.rolling)/6))
  if(kind==='dismount')return (gear.equipped?0:gearTicks)+83
  if(kind==='stand')return aisle?sideTicks:70
  const approach=Math.max(16,Math.ceil(span*43+10),Math.ceil(Math.max(Math.abs(wave(turn)),Math.abs(wave(bodyTurn)))*27))
  return approach+(kind==='sit'?(aisle?sideTicks:73):(gear.equipped?0:gearTicks)+87)
}
// Rise before crossing the lip of a real low step. Use the same curve
// backwards to leave it. A flat floor or vehicle keeps its original path.
function seatPoint(from:Vec,to:Vec,progress:number){
  const pos=vadd(from,delta(to,from),progress)
  const rise=to[1]-from[1]
  if(rise>.045&&rise<=.235){
    const portion=Math.max(.25,plane(from,to))
    pos[1]=from[1]+rise*smooth(clamp(progress*portion/.25))
  }
  return pos
}
export function seatPassage(p:Pick<Physics,'cast'>,via:Vec,dock:Vec,host:string){
  const rise=dock[1]-via[1]
  if(rise<=.045||rise>.235)return passage(p,via,dock,host)
  let prev=via
  for(const t of [.08,.16,.24,.32,.48,1]){
    const q=seatPoint(via,dock,t)
    const hit=passage(p,prev,q,host)
    if(hit)return hit
    prev=q
  }
  return null
}
function passengerRow(via:Vec,dock:Vec,yaw:number){
  const side=right(yaw)
  // Enter through the footwell, then step back toward the cushion
  // before turning. Tall front windows lean inward above the dashboard.
  const p=vadd(via,side,dot(delta(dock,via),side)),front=forward(yaw)
  const gap=dot(delta(p,dock),front)
  if(gap>.276){
    p[0]-=(gap-.276)*front[0];p[2]-=(gap-.276)*front[2]
  }
  p[1]=dock[1]
  return p
}
export function transferSample(t:Transition,progress=phase(t)){
  const sit=seated(t),inside=!entering(t),q=clamp(progress),tick=q*t.duration
  if(t.passenger){
    const walk=t.duration-passengerTicks,align=walk?smooth(tick/walk):1
    const stage=clamp((tick-walk)/passengerTicks),dock=smooth((stage-.58)/.42)
    const row=passengerRow(t.via,t.dock,t.yaw)
    const lateral=smooth((stage-.035)/.595),front=forward(t.yaw)
    const p=stage?vadd(t.via,delta(row,t.via),lateral):approachPoint(t,align)
    if(stage){
      const step=dot(delta(row,t.via),front)*(smooth((stage-.028)/.327)-lateral)
      p[0]+=front[0]*step;p[2]+=front[2]*step
      p[1]=t.via[1]+(row[1]-t.via[1])*smooth(stage/.315)
    }
    if(dock)for(let i=0;i<3;i++)p[i]+=(t.dock[i]-row[i])*dock
    const initial=t.initialBody??t.initialYaw,face=wave(t.yaw+t.side*Math.PI/2)
    const body=wave(initial+wave(face-initial)*align+wave(t.yaw-face)*smooth((stage-.37)/.37))
    const turn=inside?smooth(1-stage):smooth(q)
    const yaw=wave(t.initialYaw+wave(t.yaw-t.initialYaw)*turn)
    const pitch=t.initialPitch+(-.065-t.initialPitch)*turn
    return {p,yaw,pitch,body,dock,align,stage,gear:0}
  }
  if(t.cart){
    const settle=t.inCart?cartSeatTicks:graspTicks,walk=t.duration-settle
    const align=inside||!walk?1:smooth(tick/walk),stage=inside?q:clamp((tick-walk)/settle)
    const span=approachSpan(t),at=align*span,corner=t.corner??t.walk,elbow=t.flank??t.via
    const first=dist(t.walk,corner),second=dist(corner,elbow)
    const dock=t.inCart?smooth((stage-.29)/.71):smooth(stage)
    const end=t.inCart?t.via:t.dock
    // The passenger clears the opening before taking a step to the
    // side, out of the path of a cart that is still rolling forward.
    const p=inside&&t.inCart?vadd(vadd(t.via,delta(t.dock,t.via),dock),delta(t.walk,t.via),smooth(1-stage/.48)):
      stage&&t.inCart?vadd(t.via,delta(t.dock,t.via),dock):
      at<first?vadd(t.walk,delta(corner,t.walk),at/first):
      at<first+second?vadd(corner,delta(elbow,corner),(at-first)/second):
      vadd(elbow,delta(end,elbow),clamp((at-first-second)/Math.max(1e-8,dist(elbow,end))))
    const initial=t.initialBody??t.initialYaw,turn=inside?smooth(1-q):align
    const body=wave(initial+wave(t.yaw-initial)*turn),yaw=wave(t.initialYaw+wave(t.yaw-t.initialYaw)*turn)
    return {p,yaw,pitch:t.initialPitch+(-.105-t.initialPitch)*turn,body,dock,align,stage,gear:1}
  }
  if(t.cabin){
    const travel=t.kind==='mount'?(t.duration-cabinTicks)/t.duration:0
    const walk=travel-(t.column?columnTicks/t.duration:0)
    const f=clamp((q-travel)/(1-travel))
    const align=walk>1e-8?smooth(q/walk):1
    const via=approachPoint(t,align)
    const stage=clamp((f-.19)/.65),dock=smooth(stage)
    const p=vadd(via,delta(t.dock,via),dock)
    const lookTime=smooth((inside?1-q:q)*1.65)
    const yaw=wave(t.initialYaw+wave(t.yaw-t.initialYaw)*lookTime)
    const pitch=t.initialPitch+((inside?-.12:-.248)-t.initialPitch)*lookTime
    const initial=inside?t.yaw:t.initialBody??t.initialYaw
    const turn=smooth((inside?1-f:f+.14)/.42)*(1-smooth((f-.54)/.38))
    const body=wave(initial+wave(t.yaw-initial)*lookTime+t.side*Math.PI*.5*turn)
    return {p,yaw,pitch,body,dock,align,stage,gear:0}
  }
  const release=t.rolling!==undefined
  const sideStep=sit&&sideLanding(t)
  const steps=sideStep?sideTicks:sit?(inside?70:73):(inside?release?t.duration:83:87)
  const walk=inside?0:t.duration-steps-(sit||t.equipped?0:gearTicks)
  const align=walk?smooth(tick/walk):1
  const gear=sit?0:release||t.equipped?1:clamp((tick-walk)/gearTicks)
  const stage=clamp((tick-(t.duration-steps))/steps)
  const chair=sideStep&&stage>0?chairSample(t,stage):undefined
  const dock=chair?.contact??smooth(stage)
  const via=approachPoint(t,align)
  const p=chair?chair.p:sit?seatPoint(via,t.dock,dock):vadd(via,delta(t.dock,via),dock)
  const turnTime=Math.max(41,Math.abs(wave(t.initialYaw-t.yaw))*25,walk)
  const view=smooth((inside?1-q:q)*t.duration/Math.min(t.duration,turnTime))
  const yaw=wave(t.initialYaw+wave(t.yaw-t.initialYaw)*view)
  const pitch=t.initialPitch+((inside?-.085:sit?-.065:-.105)-t.initialPitch)*view
  const initial=t.initialBody??t.initialYaw
  let body=inside?t.yaw:wave(initial+wave(t.yaw-initial)*align)
  if(!sit&&!release&&!t.equipped){
    const bar=look(t.via,vadd(t.dock,forward(t.yaw),-.234))
    const turn=smooth((tick-walk+Math.min(walk,24))/(walk?39:22))*(1-smooth((gear-.55)/.45))
    body=wave(body+wave(bar-body)*turn)
  }
  return {p,yaw,pitch,body,dock,align,stage,gear}
}

/** Follow a moving support in its local frame. Keep the outgoing path
 * continuous while steering unwinds. Reaching down to a landing is useful;
 * snapping the rider to a floor a drop below the axles is not. */
export function movedTransfer(p:Physics,t:Transition,dock:Vec,yaw:number,index:number){
  const rel=delta(t.inCart?t.walk:t.via,t.dock)
  const side=dot(rel,right(t.yaw)),ahead=dot(rel,forward(t.yaw))
  const q=vadd(vadd(dock,right(yaw),side),forward(yaw),ahead)
  // A vertical ray is the wrong footprint at a sloping bank. The uphill
  // side of a shoe would already be embedded before reaching that point.
  // Sweep the same rounded foot used by the standing controller. A high
  // wall remains a wall, and a drop is left to gravity.
  const up:Vec=[0,1,0]
  const terrain=p.cast(vadd(q,up,RADIUS+.316),vadd(q,up,RADIUS-.105),RADIUS,['player',t.host],true)
  if(terrain&&terrain.distance>.01)q[1]+=.33-terrain.distance
  // While separating in deep water the body rises relative to a sinking
  // vehicle, never requiring a dry place to stand.
  const wet=p.waterAt(q)
  if(wet&&wet.depth>swimDraft)q[1]=Math.min(dock[1]+.52,q[1]+wet.depth-swimDraft)
  const via=t.inCart?vadd(q,right(yaw),-.69*t.side):q
  return {...t,index,walk:q,via,dock,yaw}
}

const bands=[[.194,.159,1],[.48,.26,.56],[.92,.289,0],[1.31,.278,0],[1.54,.218,0]] as const
/** Sweep shins, hips, chest and head. A waist ray by itself crosses low rails.
 * The support is excluded only along the final short approach from its free side. */
export function passage(p:Pick<Physics,'cast'>,a:Vec,b:Vec,host?:string,sole=0,toSole=sole){
  const ignore=['player',host??'']
  for(const [h,r,k] of bands){
    const hit=p.cast(vadd(a,[0,h+sole*k,0]),vadd(b,[0,h+toSole*k,0]),r,ignore)
    if(hit)return hit.id
  }
  return null
}

// The helmet rises above standing height just before it seats. Only the
// side handling it needs this extra clearance, not the entire walk-up.
export function helmetClearance(p:TransferSpace,via:Vec,dock:Vec,host:string){
  const a=vadd(via,[0,1.746,0]),b=vadd(a,delta(dock,via),.55)
  return p.cast(a,b,.267,['player',host])?.id
}
export function footSpace(p:Pick<TransferSpace,'support'|'canStand'>,q:Vec,limit=.225,lift=0){
  const support=p.support(q,.32,.37)
  if(!support||Math.abs(support.y-q[1])>limit)return
  const point:Vec=[q[0],support.y+.014+lift,q[2]]
  if(!p.canStand(point))return
  for(const d of [[.145,0],[-.145,0],[0,.145],[0,-.145]]){
    const h=p.support(vadd(point,[d[0],0,d[1]]),.18,.18)
    if(!h||Math.abs(h.y-support.y)>.095)return
  }
  return point
}

const wheelSkin=.019
// A wheel brushing a stationary player can leave the capsule just inside
// the parked hull. Resolve only that contact along its outward normal.
// Cancellation must end on this same clear point, never back in the hull.
function mountStart(p:TransferSpace,a:Vec,host:string){
  if(p.canStand(a))return a
  if(!p.canStand(a,host)){
    // A planted capsule can be a few centimetres under the local road
    // triangle on a cross slope. Re-seat both soles on that triangle,
    // without moving sideways, ignoring the vehicle or lifting over a prop.
    const ground=p.support(a,.047,.004,['player',host])
    if(!ground?.id.startsWith('surface.')||ground.y<a[1]||ground.y-a[1]>.045)return
    if(!ground.id.startsWith('surface.ground.')){
      // A paved road can be a surveyed contact mesh above bare terrain.
      // Only its own underfoot contact may be corrected. Check a full
      // stance on that level before allowing the ordinary transfer sweep.
      if(p.standBlocker?.(a,['player',host])!==ground.id)return
      const feet=footSpace(p,a,.045)
      if(!feet||Math.abs(feet[1]-(ground.y+.014))>.003)return
    }
    const start:Vec=[a[0],ground.y+.014,a[2]]
    if(p.canStand(start)&&!passage(p,a,start,host,ground.y-a[1],0))return start
    return
  }
  const player=p.object('player').collider(0)
  const hit=p.object(host).collider(0).contactShape(player.shape,xyz(vadd(a,[0,HEIGHT*.5,0])),player.rotation(),.001)
  if(!hit)return
  const {x,z}=hit.normal1,len=Math.hypot(x,z)
  if(len<.9)return
  const push=(.003-hit.distance)/len
  if(push<=0||push>wheelSkin)return
  const q=vadd(a,[x,0,z],push/len)
  if(!p.canStand(q)||p.traceWalk(a,q,['player',host])||passage(p,a,q,host))return
  const floor=p.support(q,.19,.19)
  if(floor&&Math.abs(floor.y-q[1])<=.105)return q
}

function walkable(p:TransferSpace,a:Vec,b:Vec,rounding?:string,full=false){
  const hit=passage(p,a,b)
  if(hit){
    // A shoe can already touch the outside of a wheel. Only while moving
    // out to the corner, tolerate start contact inside the skin of the
    // standing capsule. Every following point and every other body is solid.
    if(!rounding||hit!==rounding||!p.canStand(a)||passage(p,a,b,rounding))return false
    const nudge=vadd(a,delta(b,a),wheelSkin/Math.max(wheelSkin,dist(a,b)))
    if(passage(p,nudge,b))return false
  }
  const span=dist(a,b)
  const stride=full?.08:.16
  for(let i=stride;i<span;i+=stride){
    const pt=vadd(a,delta(b,a),i/span)
    // A tight turn around a cart can pass the shin sweeps yet catch
    // the broader standing capsule on a wheel, curb or railing.
    if(full&&!p.canStand(pt))return false
    const s=p.support(pt,.19,.19)
    if(!s||Math.abs(s.y-pt[1])>.105)return false
  }
  return true
}

/** Use each row's physical opening. The approach remains outside the
 * parked hull until the passenger steps onto that row's floor. */
export function passengerTransfer(p:TransferSpace,actor:Position&Pick<Actor,'facing'>,seat:SeatLocation,
  exiting:boolean,cause?:number){
  if(!seat.entry||!seat.stable||!exiting&&dist(actor.p,seat.entry)>3.2)return
  const via=footSpace(p,seat.entry,.395)
  if(!via)return
  const {host,p:dock,yaw}=seat
  let walk=exiting?via:actor.p
  if(!exiting&&!walkable(p,walk,via))return
  const row=passengerRow(via,dock,yaw)
  if(!p.canStand(dock,host)||!p.canStand(row,host)||passage(p,via,row,host)||passage(p,row,dock,host))return
  const side=dot(delta(via,dock),right(yaw))<0?-1:1
  // The opening is a waypoint. Take one more step clear of the vehicle
  // before handing motion back to the character controller.
  if(exiting)for(const span of [.68,.42]){
    const out=footSpace(p,vadd(via,right(yaw),side*span),.16)
    if(out&&walkable(p,via,out,undefined,true)){walk=out;break}
  }
  const kind=exiting?'stand':'sit',initialBody=exiting?yaw:actor.facing?.yaw??actor.yaw
  const t:Transition={kind,host,id:seat.slot,passenger:true,walk:[...walk],via,dock,side,yaw,initialBody,
    initialYaw:actor.yaw,initialPitch:actor.pitch,index:0,reversing:false,cause,
    duration:transferDuration(kind,dist(walk,via),actor.yaw-yaw,initialBody-yaw,{passenger:true})}
  return t
}

/** Lazy so navigation, view hints and an actual sit share the same
 * possible landings without streaming a tile or reserving a seat. */
export function* deskLandings(p:Pick<TransferSpace,'cast'|'support'|'contactBox'|'canStand'>,
  host:string,dock:Vec,yaw:number,side:number){
  const chair=sideChair(p,host,dock)
  if(!chair||!deskRest(p,host,dock,yaw,chair))return
  const f=forward(yaw),r=right(yaw)
  for(const margin of [.21,.178,.25])for(const flank of [side,-side]){
    const offset=vadd(dock,r,flank*(chair.width+margin))
    for(const back of [.505,.447,.552,.373]){
      const via=footSpace(p,vadd(offset,f,-chair.depth-back),.07)
      if(via)yield {via,flank}
    }
  }
  // At the end of a row the back can face a wall. Start beside the
  // open flank if the full walk and the subsequent step both fit.
  for(const flank of [side,-side])for(const width of [.618,.718,.84]){
    const offset=vadd(dock,r,flank*width)
    for(const back of [.08,-.028,.176]){
      const via=footSpace(p,vadd(offset,f,-back),.07)
      if(via)yield {via,flank}
    }
  }
}

/** A table can obstruct a normal turn while leaving an open knee bay.
 * The walking controller must reach a real standing landing in the aisle,
 * clear of the back, before either foot comes in. */
function deskTransfer(p:TransferSpace,actor:Position&Pick<Actor,'facing'>,inside:boolean,
  host:string,id:string,dock:Vec,yaw:number,side:number,cause?:number){
  const kind=inside?'stand':'sit',initialBody=actor.facing?.yaw??actor.yaw
  for(const {via,flank} of deskLandings(p,host,dock,yaw,side)){
    const walk=inside?via:actor.p
    if(!inside&&(p.traceWalk(walk,via,['player'])||!walkable(p,walk,via)))continue
    if(chairPath(p,{host,dock,yaw,via}))continue
    const duration=transferDuration(kind,dist(walk,via),actor.yaw-yaw,initialBody-yaw,{},true)
    return {host,id,kind,side:flank,walk:[...walk],via,dock:[...dock],
      yaw,initialYaw:actor.yaw,initialBody,initialPitch:actor.pitch,index:0,duration,reversing:false,cause} satisfies Transition
  }
}

export function planTransfer(p:TransferSpace,actor:Position&Pick<Actor,'facing'>,kind:Transition['kind'],host:string,id:string,
                             dock:Vec,yaw:number,preferred=1,cause?:number,hull?:Vec,gear:GearState={},rest:number|((side:number)=>number)=0,
                             openPath?:(candidate:Transition)=>boolean,stepping=false):Transition|undefined{
  const isSeat=kind==='sit'||kind==='stand',inside=kind==='stand'||kind==='dismount'
  const f=forward(yaw),r=right(yaw),rel=delta(actor.p,dock)
  if(!inside&&(plane(dock,actor.p)>(isSeat?2.08:2.82)||Math.abs(rel[1])>.29))return
  const walk=kind==='mount'?mountStart(p,actor.p,host):actor.p
  if(!walk)return
  const side=inside?preferred:dot(r,rel)<0?-1:1
  const options:Vec[]=[]
  if(isSeat){
    if(inside||dot(rel,f)>=.27)options.push(...seatEntries(dock,yaw,seatApproach(p,host,dock,yaw),inside,side))
  }else{
    for(const sign of [side,-side]){
      if(!inside&&dot(rel,r)*sign<-.34&&(!hull||Math.abs(dot(rel,f))<hull[2]*.5+.24))continue
      for(const t of [0,-.28,.24])options.push(vadd(vadd(dock,r,sign*(inside?.804:.727)),f,t))
    }
    // A short diagonal sidestep can fit between staggered handlebars.
    // Prefer ordinary lateral exits on either side before considering it.
    if(kind==='dismount'&&gear.rolling&&openPath){
      for(const sign of [side,-side])for(const z of [-.63,.63])
        options.push(vadd(vadd(dock,r,sign*.707),f,z))
    }
  }
  let fallback:Transition|undefined,passing:Transition|undefined
  for(const q of options){
    // A moving rider can step out into free space. Only a solid collision
    // can block the separation. Gravity, immersion and terrain determine
    // when the feet will land, even if the landing isn't on this storey.
    const inMotion=kind==='dismount'&&!!gear.rolling&&!!openPath
    const via=footSpace(p,q)??(kind==='dismount'&&gear.rolling!==undefined&&(inMotion||p.canStand(q))?q:undefined)
    const flank=dot(delta(q,dock),r)<0?-1:1
    const restHeight=typeof rest==='function'?rest(flank):rest
    if(!via||!p.canStand(dock,host,restHeight))continue
    // A bike to the side can be behind the rider by the time the foot
    // comes down. Test the moving path before rejecting a blocked
    // stationary exit. Never use a blocked static exit as a fallback.
    const obstructed=isSeat?seatPassage(p,via,dock,host):passage(p,via,dock,host,
      gear.rolling===undefined?0:restHeight,restHeight)
    if(obstructed&&!inMotion)continue
    if(!isSeat&&gear.rolling===undefined&&!gear.equipped&&helmetClearance(p,via,dock,host))continue
    // An approach from a wheel needs a step around that end of the
    // actual chassis. Check both legs against the unfiltered colliders.
    let corner:Vec|undefined
    if(!inside&&!walkable(p,walk,via)){
      if(kind!=='mount'||!hull)continue
      const sign=dot(delta(q,dock),r)<0?-1:1
      const end=dot(rel,f)<0?-1:1
      for(const margin of [.36,.51]){
        const edge=vadd(vadd(dock,f,(hull[2]*.5+margin)*end),r,(hull[0]*.5+margin)*sign)
        const step=footSpace(p,edge)
        if(step&&walkable(p,walk,step,host)&&walkable(p,step,via)){corner=step;break}
      }
      if(!corner)continue
    }
    const span=approachSpan({walk,via,corner})
    if(!inside&&span>3.45)continue
    const initialBody=actor.facing?.yaw??actor.yaw
    const candidate:Transition={...gear,id,host,kind,walk:inside?via:[...walk],...(corner?{corner}:{}),via,dock:[...dock],side:flank,
      yaw,initialYaw:actor.yaw,initialBody,initialPitch:actor.pitch,index:0,
      duration:transferDuration(kind,span,actor.yaw-yaw,initialBody-yaw,gear),
      reversing:false,cause}
    // Low curbs and the lips of ramps can clear every discrete sweep above
    // and still touch the bottom of the capsule halfway through a transfer.
    // Validate the same trajectory and capsule used at runtime. The helmet
    // phase stands at via for 84 ticks, so there is no need to repeat it.
    if(inMotion&&openPath!(candidate)){
      // A rider leaning towards a gap can take it as soon as it passes.
      // Without steering, favour a side clear throughout, including if
      // the bike were stopped by another contact before the first step.
      if(stepping&&candidate.side===side||!obstructed&&p.canStand(via))return candidate
      passing??=candidate
      continue
    }
    if(obstructed||inMotion&&!p.canStand(via))continue
    // Only the stationary bike mount is piecewise linear at full height.
    // All approach, foothold, helmet and support checks above still apply.
    // Execution never takes this read-only shortcut.
    if(kind==='mount'&&p.previewSegment){
      const free=(a:Vec,b:Vec)=>p.previewSegment!(a,b,['player',host])
      if(free(via,dock)&&(corner?free(walk,corner)&&free(corner,via):free(walk,via)))return candidate
    }
    let valid=true
    for(let i=1;i<candidate.duration;i++){
      const {p:point,gear,dock:weight}=transferSample(candidate,i/candidate.duration)
      if(gear>0&&gear<1)continue
      if(!p.canStand(point,host,restHeight*weight)){valid=false;break}
    }
    if(valid){
      if(!inMotion)return candidate
      fallback??=candidate
    }
  }
  return isSeat?deskTransfer(p,actor,inside,host,id,dock,yaw,side,cause):passing??fallback
}

/** A visitor standing alongside a long chassis can walk to the forward
 * door. Only extend the final walking segment along a flank. The usual
 * sweep, ground checks, door arc and transfer duration still apply. */
export const maxCabinApproach=3.45
export function cabinApproach(e:Entity,foot:Vec,yaw:number,visitor:Vec){
  if(!e.ride?.cabin||e.body?.shape!=='box')return 2.7
  const [width,,length]=e.body.size,d=delta(visitor,foot)
  const gap=Math.abs(dot(d,right(yaw)))-width*.5
  if(gap>=0&&gap<=1&&Math.abs(dot(d,forward(yaw)))<=length*.5)return maxCabinApproach
  return 2.7
}

/** Walk to the actual crossbar. From the nose, take the clear side
 * around both corners. The parked cart stays solid for the entire walk. */
export function cartTransfer(p:TransferSpace,actor:Position&Pick<Actor,'facing'>,e:Entity,v:Vehicle,foot:Vec,cause?:number){
  if(e.body?.shape!=='box'||!e.ride?.cart)return
  const s=e.ride,walk=mountStart(p,actor.p,e.id),dock=pilot(foot,s,v)
  const lift=RADIUS*(1/(Math.cos(v.pitch)*Math.cos(v.roll))-1)
  if(!walk||!footSpace(p,dock,.145,lift)||!p.canStand(dock))return
  const yaw=v.yaw,initialBody=actor.facing?.yaw??actor.yaw
  const flank=dot(delta(walk,foot),right(yaw))<0?-1:1
  const plan=(side:number,via:Vec,corner?:Vec):Transition|undefined=>{
    const path={cart:true as const,walk:[...walk] as Vec,via,dock,...corner&&{corner}}
    const span=approachSpan(path)
    if(span>3.45)return
    return {...path,id:e.id,host:e.id,kind:'mount',side,yaw,initialBody,initialYaw:actor.yaw,
      initialPitch:actor.pitch,index:0,reversing:false,cause,
      duration:transferDuration('mount',span,actor.yaw-yaw,initialBody-yaw,path)}
  }
  const clear=(a:Vec,b:Vec,rounding?:string)=>walkable(p,a,b,rounding,true)
  if(clear(walk,dock,e.id))return plan(flank,dock)
  const [width,,length]=e.body.size
  for(const side of [flank,-flank]){
    const offset=side*(.5*width+.36)
    const via=footSpace(p,vadd(dock,right(yaw),offset))
    if(!via||!clear(via,dock))continue
    if(clear(walk,via,e.id))return plan(side,via)
    const corner=footSpace(p,vadd(vadd(foot,right(yaw),offset),forward(yaw),length*.5-s.offset[2]+.36))
    if(corner&&clear(walk,corner,e.id)&&clear(corner,via))return plan(side,via,corner)
  }
}

// Once seated, the feet project ahead of the axle rather than bearing
// directly below the hips. The same 6 cm lower leg clearance is used by
// the occupied hull. Keep full ground clearance checks until sitting.
export const seatedSole=(s:NonNullable<Entity['ride']>)=>s.cart?.06:s.foot[1]

// After rolling down a camber, the point under the shoe may be free
// while the uphill rim of the standing capsule intersects the road.
function cartLanding(p:TransferSpace,q:Vec,host:string){
  const top=vadd(q,[0,RADIUS+.22,0]),bottom=vadd(q,[0,RADIUS-.13,0])
  const hit=p.cast(top,bottom,RADIUS,['player',host],true)
  if(!hit||hit.distance<.03)return
  const point=vadd(q,[0,.234-hit.distance,0])
  const floor=p.support(point,.065,.15)
  if(floor&&p.canStand(point))return point
}

/** Approach from the front. The gate opens while the player stands
 * clear; only then does the body pass over the lip and into the basket.
 * An exit validates the same sweep in reverse with a fresh landing. */
export function cartSeatTransfer(p:TransferSpace,actor:Position&Pick<Actor,'facing'>,e:Entity,v:Vehicle,
  foot:Vec,exiting:boolean,cause?:number,open?:(t:Transition)=>boolean,preferred=v.side){
  if(!e.ride?.cart||e.body?.shape!=='box'||!v.cartSeat)return
  const s=e.ride,yaw=v.yaw,dock=pilot(foot,s,v)
  const [width,height,length]=e.body.size
  const front=vadd(dock,toVehicle([0,0,-.666],yaw,v.pitch,v.roll))
  const rolling=exiting&&!!(v.speed||v.axles?.air)
  // On a downhill the top of the basket leans into an upright person's
  // shoulders. Clear both leading corners before closing the front gate.
  const approach=()=>{
    const point=(sign:number)=>toVehicle([sign*width*.5,s.offset[1]+height*.5,s.offset[2]-length*.5],yaw,v.pitch,v.roll)
    const dir=forward(yaw),reach=Math.max(dot(point(-1),dir),dot(point(1),dir))+RADIUS+.028
    const extra=reach-dot(delta(front,foot),dir)
    if(extra<=0||extra>RADIUS)return
    const at=vadd(front,toVehicle([0,0,-extra/Math.cos(v.pitch)],yaw,v.pitch,v.roll))
    return footSpace(p,at,.13)??(exiting?cartLanding(p,at,e.id):undefined)
  }
  // A rider can step down onto a nearby patch, or leave in the air
  // and fall under gravity. Never pull a wheel or a foot up to a ledge.
  const landing=()=>{
    if(!exiting)return
    const near=vadd(front,forward(yaw),-.166)
    return cartLanding(p,front,e.id)??footSpace(p,near,.13)??cartLanding(p,near,e.id)??
      (rolling&&p.canStand(front,e.id)?front:undefined)
  }
  if(!p.canStand(dock,e.id,seatedSole(s)))return
  const clearGate=(at?:Vec)=>at&&!passage(p,at,dock,e.id,0,seatedSole(s))?at:undefined
  // If a wall blocks a straight exit, step diagonally through the
  // open front. Keep the first step short of the rails and reserve the
  // whole standing capsule at the far end, with the cart solid again.
  const cornerExit=()=>{
    if(!exiting)return
    for(const [back,across] of [[0,.12],[0,.25],[.11,.27],[.215,.39],[.25,.50]]){
      for(const side of [preferred,-preferred]){
        const at=vadd(front,toVehicle([side*across,0,back],yaw,v.pitch,v.roll))
        const step=clearGate(footSpace(p,at,.13)??cartLanding(p,at,e.id))
        if(step&&!p.traceWalk(dock,step,['player',e.id]))return step
      }
    }
  }
  const via=clearGate(footSpace(p,front,.13))??clearGate(approach())??clearGate(landing())??cornerExit()
  if(!via)return
  const walk=exiting?via:mountStart(p,actor.p,e.id)
  if(!walk)return
  const initialBody=exiting?yaw:actor.facing?.yaw??actor.yaw,kind=exiting?'dismount':'mount'
  const plan=(side:number,flank?:Vec,corner?:Vec):Transition|undefined=>{
    const path={cart:true as const,inCart:true as const,walk:[...walk] as Vec,via,dock,...flank&&{flank},...corner&&{corner}}
    const span=approachSpan(path)
    if(span>3.45)return
    return {...path,id:e.id,host:e.id,kind,side,yaw,initialBody,initialYaw:actor.yaw,
      initialPitch:actor.pitch,index:0,reversing:false,cause,
      duration:transferDuration(kind,span,actor.yaw-yaw,initialBody-yaw,path)}
  }
  const near=dot(delta(walk,foot),right(yaw))<0?-1:1
  if(rolling){
    let backup:Transition|undefined
    for(const side of [preferred,-preferred]){
      const candidate=plan(side)!
      candidate.walk=vadd(via,right(yaw),.69*side)
      candidate.rolling=v.speed
      candidate.duration=transferDuration(kind,approachSpan(candidate),0,0,candidate)
      // Prefer a verified route. The live sweep still handles changing
      // obstacles and can reverse the transfer before releasing the rider.
      if(open?.(candidate))return candidate
      if(p.canStand(candidate.walk)&&!passage(p,via,candidate.walk,e.id))backup??=candidate
    }
    return backup
  }
  const clear=(a:Vec,b:Vec,rounding?:string)=>walkable(p,a,b,rounding,true)
  if(exiting||clear(walk,via,e.id))return plan(exiting?v.side:near)
  for(const side of [near,-near]){
    const offset=side*(.5*width+.36)
    const flank=footSpace(p,vadd(via,right(yaw),offset))
    if(!flank||!clear(flank,via))continue
    if(clear(walk,flank,e.id))return plan(side,flank)
    const corner=footSpace(p,vadd(vadd(foot,right(yaw),offset),forward(yaw),-length*.5-s.offset[2]-.36))
    if(corner&&clear(walk,corner,e.id)&&clear(corner,flank))return plan(side,flank,corner)
  }
}

/** Enclosed vehicles have reachable doors, not a generic circle around
 * the centre. Validate the same step and swept body used by the player. */
export function cabinTransfer(p:TransferSpace,actor:Position&Pick<Actor,'facing'>,e:Entity,v:Vehicle,
  foot:Vec,exiting:boolean,side:number,cause?:number,open?:(t:Transition)=>boolean){
  const s=e.ride!,dock=pilot(foot,s,v)
  const gear:GearState={cabin:true,...!exiting&&s.cabin?.yoke&&{column:true},...exiting&&!!(v.speed||v.axles?.air)&&{rolling:v.speed}}
  const entries=cabinEntries(foot,s,v)
  const start=exiting?actor.p:mountStart(p,actor.p,e.id)
  if(!start)return
  const sign=(q:Vec)=>dot(delta(q,foot),right(v.yaw))<0?-1:1
  const rank=(q:Vec)=>exiting?(sign(q)===side?0:1):dist(q,actor.p)
  let backup:Transition|undefined
  const arcs=new Map<number,number>()
  entries.sort((a,b)=>rank(a)-rank(b))
  // A kerb may split the nominal foot mark. Try flat patches within
  // the same opening. Never relax the standing, limb or door tests.
  const along=forward(v.yaw),across=right(v.yaw)
  const samples=gear.rolling===undefined?[[0,0],[.18,0],[-.18,0],[0,.135],[.22,.115],[-.22,.115]]:[[0,0]]
  for(const [dz,dx] of samples)for(const entry of entries){
    const q=vadd(vadd(entry,along,dz),across,dx*sign(entry))
    const via=footSpace(p,q,.395)??(gear.rolling!==undefined&&p.canStand(q,e.id)?q:undefined)
    if(!via||!p.canStand(via,e.id))continue
    const walk=exiting?via:start
    let span=dist(walk,via),corner:Vec|undefined
    if(!exiting){
      if(span>cabinApproach(e,foot,v.yaw,walk))continue
      if(!walkable(p,walk,via,e.id)){
        if(e.body?.shape!=='box'||dx||dz)continue
        // Walking up to an open cab from its nose needs a turn around
        // the front wheel, rather than a straight line through it.
        const d=delta(walk,foot),end=Math.sign(dot(d,along))
        if(Math.abs(dot(d,along))<e.body.size[2]/2-.02)continue
        corner=footSpace(p,vadd(vadd(foot,along,end*(e.body.size[2]/2+.345)),across,sign(q)*(e.body.size[0]/2+.35)),.365)
        if(!corner||!walkable(p,walk,corner,e.id,true)||!walkable(p,corner,via,undefined,true))continue
        span=dist(walk,corner)+dist(corner,via)
        if(span>maxCabinApproach)continue
      }
    }
    const sole=s.foot[1]
    if(passage(p,via,dock,e.id,sole))continue
    const side=sign(q)
    if(!arcs.has(side))arcs.set(side,doorRange(p,e,foot,v,side))
    const swing=arcs.get(side)!
    if(!swing)continue
    const yaw=v.yaw,initialBody=actor.facing?.yaw??actor.yaw
    const kind=exiting?'dismount':'mount'
    const t:Transition={...gear,id:e.id,host:e.id,kind,walk:[...walk],...corner&&{corner},via,dock:[...dock],side,...swing<1&&{swing},
      yaw,initialBody,initialYaw:actor.yaw,initialPitch:actor.pitch,index:0,reversing:false,cause,
      duration:transferDuration(kind,span,actor.yaw-yaw,initialBody-yaw,gear)}
    if(open&&!open(t)){backup??=t;continue}
    return t
  }
  return backup
}
