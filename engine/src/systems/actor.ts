// SPDX-License-Identifier: MIT
// Body permissions are independent of content availability. An allowed
// request still goes through target resolution and the live spatial checks.
import type {Activity,Vec} from '../content/schema'
import {HZ,rest,specs,type Cmd,type TravelState} from '../kernel/protocol'
import {clamp,delta,dot,forward,mul,right,wave} from '../kernel/math'
import {actorHeight,actorEye,crouchDepth} from './stance'
import {turnSample,validFacing} from './facing'
import {reachPhase} from './reach'
import {entering,seated,transferSample} from './transfer'

type Intent=Cmd['type']
type PublicIntent=Exclude<Intent,`debug.${string}`>
const commands=(Object.keys(specs) as Intent[]).filter((k):k is PublicIntent=>!k.startsWith('debug.'))
type Mode='swim'|'ground'|'air'|'transfer'|'seated'|'ride'
type Requirement='reach'|'landing'|'activity'|'target'|'parking'
export type ActorDecision={
  ok:boolean
  effect:'apply'|'buffer'|'ignore'|'reverse'|'deny'
  reason?:string
  recover?:string
  requires?:Requirement
  retryAt?:number
}
export type ActorContext={
  /** Omitted = not resolved yet. Null = the caller already checked. */
  action?:Activity|null
  active?:Activity|null
  canLoad?:boolean
  holdingFootball?:boolean
  passenger?:string
  focus?:'right'|'ride'|'grab'|'sit'|'panel'|'talk'|'rhythm'|null
  /** Observational only: these can never grant or deny a world command. */
  velocity?:Vec
  phone?:boolean
  pushing?:string
  view?:'first'|'third'
}

const modeOf=(s:TravelState):Mode=>{
  const a=s.actor
  return a.transition?'transfer':a.seated?'seated':a.riding?'ride':a.water?.swimming?'swim':a.grounded?'ground':'air'
}
const allow=(requires?:Requirement):ActorDecision=>requires?
  {ok:true,effect:'apply',requires}:{ok:true,effect:'apply'}
const deny=(reason:string,recover:string):ActorDecision=>({ok:false,effect:'deny',reason,recover})
const wait=(reason:string,retryAt:number):ActorDecision=>({...deny(reason,'wait'),retryAt})
const whileSeated=new Set<Intent>(['stand','stow','use','look','move','time','cycle','weather','season','mark','pin','unmark','cancel','debug.gate','debug.place'])

/** Called after protocol validation. Buffer means record the input as usual;
 * the transition owns the body until it completes. A look event while the
 * camera is being positioned is consumed without changing the trajectory. */
export function actorDecision(s:TravelState,intent:Intent|Cmd,ctx:ActorContext={}):ActorDecision{
  const type=typeof intent==='string'?intent:intent.type
  const a=s.actor,t=a.transition
  if(!Object.hasOwn(specs,type))return deny('unknown-command','inspect')
  if(ctx.passenger){
    if(type==='move'||type==='crouch')return {ok:true,effect:'ignore'}
    if(!['look','mark','unmark','track','untrack','pin','appearance','time','season','cycle','weather'].includes(type))
      return deny('dismount-first','alight')
  }
  if(a.loading){
    if(type==='cancel')return allow()
    if(!['move','look','drop','time','weather','mark','unmark'].includes(type))return deny('in-transition','cancel')
  }
  if(type==='appearance'||typeof intent!=='string'&&intent.type==='parcel'&&intent.op==='cancel')return allow()
  if(type==='portrait'||type==='track')return allow('target')
  if(type==='untrack')return allow()
  if(typeof intent!=='string'&&intent.type==='tether'&&intent.op==='release')
    return a.tether?allow():{ok:true,effect:'ignore',reason:'line-free'}
  if(typeof intent!=='string'&&intent.type==='bell'&&intent.id){
    const id=intent.id
    if(!Object.hasOwn(s.vehicles,id))return deny('not-a-vehicle','inspect')
    const bell=s.vehicles[id].lastBell
    return s.tick-bell<25?wait('cooldown',bell+25):allow()
  }
  if(type==='cycle'||type==='time'||type==='weather'||type==='season')return allow()
  if(s.collection?.lifting&&type!=='move'&&type!=='look')return deny('in-transition','wait')
  if(a.righting){
    if(type==='cancel')return allow()
    if(type==='move')return {ok:true,effect:'buffer'}
    if(type==='look')return {ok:true,effect:'ignore',reason:'camera-locked',recover:'wait'}
    return deny('in-transition','cancel')
  }
  if(type==='invoke')return allow('target')
  if(t){
    if(type==='cancel')return {ok:true,effect:t.reversing?'ignore':'reverse'}
    if(type==='move')return {ok:true,effect:'buffer'}
    if(type==='look'&&t.rolling!==undefined)return allow()
    if(type==='look')return {ok:true,effect:'ignore',reason:'camera-locked',recover:'wait'}
    return deny('in-transition',t.reversing?'wait':'cancel')
  }
  if(a.seated&&!whileSeated.has(type))return deny('stand-first','stand')
  const v=a.riding?s.vehicles[a.riding]:null
  const busy=()=>deny('actor-busy',v?'dismount':'drop')
  switch(type){
    case 'move':return a.seated?{ok:true,effect:'buffer',reason:'seated',recover:'stand'}:allow()
    case 'crouch':return v?deny('dismount-first','dismount'):allow()
    case 'tether':
      if(!s.appearance?.reel)return deny('no-reel','appearance')
      if(v||a.held)return busy()
      if(a.tether&&typeof intent!=='string'&&intent.type==='tether'){
        const t=a.tether
        if(t.next)return {ok:true,effect:'ignore',reason:'connecting'}
        if(t.other)return {ok:true,effect:'ignore',reason:'both-cast'}
        // Unaddressed casts stay idempotent for older clients. One hand
        // can deliberately add a second constraint while the other holds.
        if(intent.op==='cast'&&!intent.hand||intent.hand===(t.hand??'right'))
          return {ok:true,effect:'ignore',reason:'already-cast'}
      }
      return allow('target')
    case 'jump':return (!a.grounded&&!a.water?.swimming)||a.riding?deny('not-grounded',v?'dismount':'land'):allow()
    case 'dribble':
      if(a.held&&!a.dribble)return deny('not-dribblable','drop')
      return a.held?allow():deny('empty-hands',v?'dismount':'grab')
    case 'order':case 'parcel':case 'equip':
      if(v||a.held&&!a.device&&!(typeof intent!=='string'&&intent.type==='equip'&&intent.id===a.held))return busy()
      return allow('target')
    case 'swap':return a.device&&!a.device.offhand?allow('target'):busy()
    case 'aim':case 'activate':case 'zoom':case 'reload':{
      const d=a.device
      if(!d)return deny('no-device','equip')
      if(type==='zoom'&&d.kind!=='camera'||type==='reload'&&d.kind!=='blaster')return deny('unsupported-device','equip')
      if((d.pending||d.pass)&&(type==='activate'||type==='reload')||d.feed&&type==='reload')return deny('device-busy','wait')
      const u=s.devices?.[d.id]
      if(type==='activate'&&!d.offhand&&u?.last!==undefined&&s.tick-u.last<(d.kind==='camera'?24:14))
        return wait('cooldown',u.last+(d.kind==='camera'?24:14))
      return allow()
    }
    case 'charge':case 'turn':if(a.device)return deny('hand-operated','activate')
      return a.held?allow():deny('empty-hands',v?'dismount':'grab')
    case 'drop':case 'throw':
      return a.held?allow():deny('empty-hands',v?'dismount':'grab')
    case 'talk':case 'panel':return v?busy():allow('reach')
    case 'summon':return v?busy():allow('parking')
    case 'recoverRide':
      return v&&(typeof intent==='string'||intent.type==='recoverRide'&&intent.id===a.riding)
        ?allow('parking'):deny('not-riding','ride')
    case 'grab':if(a.device)return allow('reach')
      return a.held||a.riding?busy():allow('reach')
    case 'load':
      return a.held&&!a.riding?allow('reach'):deny('empty-hands','grab')
    case 'right':case 'ride':case 'sit':
      if(a.held&&!(type==='ride'&&ctx.canLoad)||a.riding)return busy()
      if((type==='ride'||type==='right')&&!a.grounded)return deny('not-grounded','land')
      if(type==='sit'&&!a.grounded)return deny('seat-blocked','land')
      return allow('reach')
    case 'rhythm':return a.held||a.riding||a.water?.swimming?busy():allow('reach')
    case 'use':
      if(a.seated)return actorDecision(s,'stand')
      if(a.riding)return actorDecision(s,'dismount')
      if(a.held)return actorDecision(s,'drop')
      if(ctx.focus===null)return deny('nothing-in-reach','approach')
      return ctx.focus?actorDecision(s,ctx.focus):allow('reach')
    case 'stand':return a.seated?allow('landing'):deny('not-seated','sit')
    case 'dismount':return v?allow('landing'):deny('not-riding','ride')
    case 'stow':return v?deny('dismount-first','dismount'):a.helmet?allow():{ok:true,effect:'ignore',reason:'nothing-equipped'}
    case 'toggleTow':return v&&s.collection?allow():deny('not-riding','ride')
    case 'unhook':return v&&s.collection?.train.length?allow():deny('no-trailer','ride')
    case 'bell':
      if(!v)return deny('not-riding','ride')
      return s.tick-v.lastBell<25?wait('cooldown',v.lastBell+25):allow()
    case 'visit':case 'travel':case 'back':case 'recover':
      if(type==='back'&&!a.returnPoint)return deny('not-a-destination','travel')
      if(v)return deny('dismount-first','dismount')
      return allow('landing')
    case 'serve':{
      const g=ctx.active
      if(!s.challenge||g===null||g&&(!g.item||g.id!==s.challenge.id||g.zone&&!s.inside.includes('player/'+g.zone)))
        return deny('not-playing','action')
      if(s.returnAt>s.tick)return wait('return-pending',s.returnAt)
      if(v||g&&a.held&&a.held!==g.item)return busy()
      return allow(g?'reach':'activity')
    }
    case 'action':{
      const g=ctx.action
      if(g===undefined)return allow('activity')
      if(!g||typeof intent!=='string'&&intent.type==='action'&&g.id!==intent.id)return deny('unknown-action','inspect')
      if(g.zone&&!s.inside.includes('player/'+g.zone))return deny('outside-zone','approach')
      if(v&&(!g.steps?.length||g.at||g.item))return deny('dismount-first','dismount')
      // An activity cannot silently replace an object in the player's hands.
      if(g.item&&a.held&&g.item!==a.held)return busy()
      return allow('activity')
    }
    case 'football':
      if(typeof intent!=='string'&&intent.type==='football'&&intent.op==='leave')return allow()
      return v||a.held&&!ctx.holdingFootball||a.tether?busy():allow('activity')
    case 'badminton':
      if(typeof intent!=='string'&&intent.type==='badminton'&&intent.op==='end')return allow()
      return v||a.held&&!a.racket?busy():allow('activity')
    case 'swing':
      if(s.badminton)return allow()
      if(!a.racket)return deny('not-playing','badminton')
      if(a.reach&&a.reach.age<a.reach.contact+15)return wait('racket-busy',s.tick+a.reach.contact+15-a.reach.age)
      return a.racket.stroke&&s.tick<a.racket.stroke.at+14?wait('racket-busy',a.racket.stroke.at+14):allow()
    case 'cancel':return s.social?.intro||s.social?.reply||s.social?.coaching||s.social?.errands?.focus||a.tether||s.challenge||s.badminton||s.football||s.training||a.device?.pending||a.device?.raised||a.device?.feed?allow():{ok:true,effect:'ignore',reason:'nothing-active'}
    case 'mark':case 'pin':case 'debug.place':case 'debug.gate':return allow('target')
    case 'debug.pose':return a.riding||a.held?busy():allow('target')
    case 'unmark':case 'look':return allow()
  }
}

/** A read-only, render-independent pose sample. Reconstruct an approach from
 * fixed simulation ticks, including a cancelled approach walking backwards.
 * A renderer with real collision-resolved displacement may supply velocity. */
export function actorSample(s:TravelState,ctx:ActorContext={}){
  const a=s.actor,t=a.transition,pose=t?transferSample(t):null
  const vehicleId=a.riding??(t&&!seated(t)?t.host:null)
  const seatId=a.seated?.slot??(t&&seated(t)?t.id:null)
  const v=vehicleId?s.vehicles[vehicleId]:null
  const engage=!pose||pose.stage>0||(!t?.equipped&&pose.gear>0)
  const ride=!!v&&engage,sit=!!seatId&&engage
  const bodyYaw=pose?.body??v?.yaw??a.seated?.yaw??a.facing?.yaw??a.yaw
  let velocity=ctx.velocity??a.v
  if(!ctx.velocity&&t&&pose&&!engage&&!t.blocked){
    const index=clamp(t.index+(t.reversing?1:-1),0,t.duration)
    velocity=mul(delta(pose.p,transferSample({...t,index}).p),HZ)
  }
  const action=ride?'ride':sit?'sit':a.held?'carry':ctx.phone&&!t?'phone':'free'
  const still=v?.support??1
  return {
    mode:modeOf(s),action,vehicleId,seatId,bodyYaw,pose,engage,
    ...(a.reach?{pickup:reachPhase(a)}:{}),
    ...turnSample(t||a.riding||a.seated?undefined:a.facing),
    contact:pose?.dock??1,stage:pose?.stage??1,gear:pose?.gear??1,
    speed:ride?v.speed:sit?0:clamp(dot(velocity,forward(bodyYaw)),-6,6),
    strafe:ride||sit?0:clamp(dot(velocity,right(bodyYaw)),-6,6),
    vertical:a.v[1],grounded:a.grounded,pitch:a.pitch,looking:!t&&!a.riding&&!a.seated&&a.facing?.course?a.facing.course.look:wave(a.yaw-bodyYaw),
    side:t?.side??v?.side??1,still:still*still*(3-2*still),steer:v?.steer??0,
    charge:a.charge,release:clamp(1-(s.tick-a.lastThrow)/(HZ*.42)),
    rain:s.weather.covered?0:s.weather.rain
  } as const
}

/** A serializable observation, with no reference to mutable actor/host data.
 * Asking for a view never performs a focus cast, invokes physics or edits a
 * queue. The caller may add already-known target facts through context. */
export function actorState(s:TravelState,ctx:ActorContext={}){
  const a=s.actor,t=a.transition,sample=actorSample(s,ctx)
  const {action}=sample
  const mode=ctx.passenger?'seated':sample.mode
  const permissions={} as Record<PublicIntent,ActorDecision>
  for(const type of commands)permissions[type]=actorDecision(s,type,ctx)
  const control=t?'transfer':a.riding?'vehicle':a.seated||ctx.passenger?'seat':'body'
  const seatedCart=sample.vehicleId?s.vehicles[sample.vehicleId]?.cartSeat:undefined
  const hands=ctx.passenger?'lap':a.tether?'line':seatedCart?'basket':action==='ride'?sample.gear<1?'helmet':'handlebar':action==='sit'?'lap':a.device?a.device.kind:
    a.held?a.charge>0?'charging':'carrying':t?'reserved':action==='phone'?'phone':sample.release>0?'releasing':'free'
  const feet=t?sample.engage?'transferring':'approaching':a.seated||ctx.passenger?'seated':
    seatedCart?'kick':ctx.pushing?'ground':a.riding?sample.still>.5?'planted':'deck':a.grounded?'ground':a.water?.swimming?'water':'air'
  const interruption=t?{
    kind:t.kind,host:t.host,target:t.id,progress:t.index/t.duration,blocked:t.blocked??null,
    reversing:t.reversing,cancellable:!t.reversing,
    remaining:t.blocked?null:t.reversing?t.index:t.duration-t.index
  }:null
  return {mode,control,hands,feet,...s.mission&&{mission:s.mission},...seatedCart&&{cartSeat:{...seatedCart}},...ctx.pushing&&{pushing:ctx.pushing},stance:{depth:crouchDepth(a),low:!!a.stance?.low,blocked:a.stance?.blocked??null,
      ...(!a.riding&&!a.transition&&!a.seated&&!ctx.passenger?{height:actorHeight(a),eye:actorEye(a)}:{})},held:a.held,helmet:a.helmet??null,interruption,
    ...(ctx.passenger?{passenger:ctx.passenger,p:[...a.p]}:{}),
    ...(a.flight?{flight:{...structuredClone(a.flight),drop:Math.max(0,a.flight.peak-a.p[1]),vertical:a.v[1],
      phase:a.v[1]>1?'rise':a.v[1]<-1?'fall':'float'}}:{}),
    ...(a.tether?{tether:{...structuredClone(a.tether),
      hand:a.tether.hand??'right',
      phase:s.tick-a.tether.start<a.tether.travel?'travel':a.tether.tension>.05?'taut':'slack'}}:{}),
    ...(a.device?{device:structuredClone(a.device)}:{}),
    ...(a.righting?{righting:structuredClone(a.righting)}:{}),
    ...(a.racket?{racket:structuredClone(a.racket)}:{}),
    ...(a.dribble?{dribble:{mode:a.dribble.mode,side:a.dribble.side,
      hand:a.dribble.cycle?.side??a.dribble.side,phase:a.dribble.cycle?.phase??null,
      releasing:!!a.dribble.pending}}:{}),
    ...(a.water?{water:{...a.water,vertical:a.motion.vertical??0}}:{}),
    camera:{view:ctx.view??'third',owner:control,look:!t||t.rolling!==undefined,switchable:true},
    permissions,sample} as const
}

/** A neutral command must also supersede an input still in the queue. Avoid
 * a synthetic throw on blur. A vehicle needs a brake, not only zero throttle. */
export function releaseInputs(s:TravelState):Cmd[]{
  const a=s.actor,brake=!!a.riding||a.transition?.kind==='mount'
  const result:Cmd[]=[{type:'move',...rest(),brake,...(a.motion.orient?{orient:a.motion.orient}:{})}]
  if(a.tether)result.push({type:'tether',op:'release'})
  if(a.device)result.push({type:'aim',raised:false})
  else if(a.held)result.push({type:'charge',value:0})
  return result
}

/** Cross-field invariants after the shape checks in restore. Content links,
 * slot dimensions, collision clearance and vehicle transforms belong to the
 * world validator. Older snapshots may omit the separate hip frame. */
export function actorIssue(s:TravelState):string|undefined{
  const a=s?.actor,t=a?.transition
  if(!a||!s.vehicles||!Number.isSafeInteger(s.tick)||s.tick<0)return 'invalid-actor'
  if(a.tether!==undefined&&(a.held||a.riding||a.seated||t||!s.appearance?.reel))return 'invalid-tether'
  if(a.stance!==undefined){
    const f=a.stance
    if(!f||a.seated||a.riding||a.transition||!Number.isFinite(f.phase)||f.phase<0||f.phase>1||typeof f.low!=='boolean'||
      (f.blocked!==undefined&&(f.low||typeof f.blocked!=='string'||!f.blocked||f.blocked.length>256)))return 'invalid-stance'
  }
  if(a.facing!==undefined&&!validFacing(a.facing))return 'invalid-facing'
  if(!Number.isFinite(a.yaw)||!Number.isFinite(a.pitch)||Math.abs(a.pitch)>1.6)return 'invalid-look'
  const finite=(n:number)=>Number.isFinite(n)&&Math.abs(n)<=1
  if(typeof a.grounded!=='boolean'||!Array.isArray(a.v)||a.v.length!==3||!Array.from(a.v).every(Number.isFinite)||
    !a.motion||!finite(a.motion.forward)||!finite(a.motion.right)||
    (a.motion.orient!==undefined&&a.motion.orient!=='view'&&a.motion.orient!=='travel')||
    (a.motion.vertical!==undefined&&(!finite(a.motion.vertical)||Math.abs(a.motion.vertical)>1))||
    typeof a.motion.sprint!=='boolean'||typeof a.motion.brake!=='boolean')return 'invalid-actor'
  if([a.held,a.riding,a.seated].filter(Boolean).length>1)return 'invalid-link'
  if(!a.held&&(a.turn!==0||a.charge!==0)||!Number.isFinite(a.turn)||Math.abs(a.turn)>Math.PI||
    !Number.isFinite(a.charge)||a.charge<0||a.charge>1)return 'invalid-grip'
  if(!Number.isSafeInteger(a.lastThrow)||a.lastThrow>s.tick)return 'invalid-throw'
  if((a.seated||t||a.riding)&&!a.grounded)return 'invalid-support'
  if((a.seated||t)&&a.v.some(x=>x!==0))return 'invalid-support'
  if(a.helmet!==undefined&&!Object.hasOwn(s.vehicles,a.helmet))return 'invalid-equipment'
  if(a.riding&&!Object.hasOwn(s.vehicles,a.riding))return 'invalid-rider'
  for(const [id,v] of Object.entries(s.vehicles)){
    if(!v||!Number.isFinite(v.speed)||!Number.isSafeInteger(v.lastBell)||v.lastBell>s.tick||
      (v.coast!==undefined?(!v.coast||id===a.riding||v.speed===0&&v.axles?.air!==3&&!v.coast.slide||!Number.isSafeInteger(v.coast.cause)||v.coast.cause<=0):
        id!==a.riding&&!v.service&&v.speed!==0))return 'invalid-vehicle'
  }
  if(!t)return
  if(!['mount','dismount','sit','stand'].includes(t.kind)||a.held||!t.host||!t.id||
    !Number.isSafeInteger(t.index)||!Number.isSafeInteger(t.duration)||t.index<0||t.index>=t.duration||
    typeof t.reversing!=='boolean'||t.blocked!==undefined&&(!t.reversing||typeof t.blocked!=='string'||!t.blocked)||
    (entering(t)?!!a.riding||!!a.seated:seated(t)?a.seated?.slot!==t.id||a.seated?.host!==t.host:a.riding!==t.host))
    return 'invalid-transfer'
  if(t.rolling!==undefined&&(t.kind!=='dismount'||!Number.isFinite(t.rolling)))return 'invalid-transfer'
  if(t.personal!==undefined&&(t.personal!==true||seated(t)||!t.equipped))return 'invalid-transfer'
  if(t.equipped!==undefined&&(t.equipped!==true||!t.personal&&(t.kind!=='mount'||!a.helmet)))return 'invalid-transfer'
  if(!seated(t)&&(t.id!==t.host||!Object.hasOwn(s.vehicles,t.host)||t.rolling===undefined&&Math.abs(s.vehicles[t.host].speed)>.04))
    return 'invalid-transfer'
}
