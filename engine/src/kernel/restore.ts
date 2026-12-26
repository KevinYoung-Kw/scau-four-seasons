import {validDamage} from '../physics/vehicleDamage'
import {validTraffic,reliefSlot} from '../systems/shuttleFoot'
import {validService} from '../systems/shuttleService'
import {gateTicks} from './vehicleShell'
import type {World} from './world'
import {matches} from './events'
import {consequenceDepth,ruleLimit,ruleLimits} from './rules'
import {HZ,REST_TICKS,type Save,type Position} from './protocol'
import {immersion} from '../systems/fluid'
import {rotorRPM} from '../systems/powertrain'
import {isPlayerPortrait,playerKit} from '../systems/playerPortrait'
import {duration as flightDuration,orderable} from '../systems/delivery'
import {validPersona} from '../systems/persona'
import {benchDuration,entryMotion,liftTicks} from '../systems/benchReturn'
import {validBadminton} from '../systems/badminton'
import {activeMission} from '../systems/mission'
import {validRacket} from '../systems/racketPractice'
import {canDribble,createDribble,validDribble} from '../systems/dribble'
import {actorIssue} from '../systems/actor'
import {validDevices} from '../systems/handheld'
import {validFootball} from '../systems/football/restore'
import {validCommunity} from '../systems/community/restore'
import {basketPair} from '../content/basket'
import {validRighting} from '../systems/rightBike'
import {arrivalActive} from '../systems/focus'
import {validCycle} from '../systems/clock'
import {fairWeather,validWeather} from '../systems/weather'
import {panelPose} from '../systems/panels'
import {dist,norm,wave,yawQ,right,vadd,plane} from './math'
import {pilot} from '../systems/cabin'
import {cartCoastLimit} from '../systems/cart'
import {validLine,validFlight} from '../systems/tether'
import {validReach} from '../systems/reach'
import {openingFits} from '../systems/doorSweep'
import {maxSteerRate,vehicleFoot,vehicleQ} from '../systems/riding'
import {columnTicks} from './protocol'
import {entering,seated,transferSample,transferDuration,approachSpan,passengerFrame} from '../systems/transfer'
import {sideLanding,validSideLanding} from '../systems/chairStep'

const num=(v:number,max=1e5)=>Number.isFinite(v)&&Math.abs(v)<=max
const tick=(v:number)=>Number.isSafeInteger(v)&&v>=0&&v<Number.MAX_SAFE_INTEGER-1e7
const vec=(v:number[],n=3)=>Array.isArray(v)&&v.length===n&&Array.from(v).every(x=>num(x))
const pose=(p:Position)=>p&&vec(p.p)&&num(p.yaw)&&num(p.pitch)
const bool=(v:unknown)=>typeof v==='boolean'
const exact=(table:object,keys:string[])=>table&&typeof table==='object'&&!Array.isArray(table)&&
  Object.keys(table).length===keys.length&&keys.every(k=>Object.hasOwn(table,k))
const token=(s:string)=>typeof s==='string'&&/^[a-z][a-zA-Z0-9._-]{0,99}$/.test(s)&&
  !s.split('.').some(x=>['prototype','constructor','__proto__'].includes(x))
function requireValid(ok:unknown,message='invalid-save'):asserts ok{
  if(!ok)throw Error(message)
}

/** Read-only preflight. No collider, journal, queued intent or rule changes until all
 * links have been checked. Timers can only refer to effects in this compilation. */
export function validateSave(w:World,input:Save){
  const data=structuredClone(input)
  requireValid(data?.format===1&&data.version===w.def.version&&data.map===w.def.id,'incompatible-save')
  const cause=(v:number|undefined)=>v===undefined||tick(v)&&v>0&&v<=data.seq
  const s=data.state,a=s?.actor
  requireValid(s&&a&&tick(s.tick)&&tick(data.seq)&&num(s.hour,24)&&s.hour>=0&&tick(s.returnAt))
  const tow=s.collection,initial=w.state.collection
  requireValid(!!tow===!!initial,'invalid-tow')
  if(tow&&initial){
    const keys=Object.keys(initial.bins)
    requireValid(exact(tow.bins,keys)&&Array.isArray(tow.train)&&Array.isArray(tow.pending)&&
      Array.isArray(tow.duty)&&tow.duty.join('|')===initial.duty.join('|')&&
      (tow.enabled===undefined||typeof tow.enabled==='boolean')&&
      (!tow.owner||!!w.defs.get(tow.owner)?.ride)&&(tow.parked===undefined?
        !tow.train.length||tow.owner===a.riding:
        tow.parked===true&&!!tow.owner&&!a.riding&&tow.train.length>0&&!tow.pending.length)&&
      num(tow.phase,Math.PI*2)&&num(tow.distance,1e9)&&num(tow.lastYaw)&&num(tow.load,17)&&tick(tow.cooldown)&&
      (!tow.notice||typeof tow.notice.text==='string'&&tow.notice.text.length<80&&tick(tow.notice.until)),'invalid-tow')
    if(tow.lifting)requireValid(!a.riding&&!a.seated&&!a.transition&&keys.includes(tow.lifting.id)&&
      !tow.duty.includes(tow.lifting.id)&&tick(tow.lifting.start)&&tow.lifting.start<=s.tick,'invalid-tow')
    if(tow.spill)requireValid(tow.train.length>0&&tick(tow.spill.start)&&tow.spill.start<=s.tick&&
      tick(tow.spill.count)&&tow.spill.count>=tow.train.length&&tow.spill.count<=keys.length&&
      Math.abs(tow.spill.side)===1,'invalid-tow')
    const links=[...tow.train,...tow.pending,...tow.duty]
    requireValid(links.every(id=>keys.includes(id))&&new Set(links).size===links.length&&
      Object.values(tow.bins).every(b=>b&&num(b.yaw)&&num(b.roll,1.58)&&num(b.pitch,.8)&&
        [-1,0,1].includes(b.down)&&num(b.floor)),'invalid-tow')
  }
  if(s.weather===undefined)s.weather=fairWeather()
  if(s.pin===undefined)s.pin=null
  requireValid(validWeather(s.weather,data.seq,HZ),'invalid-weather')
  requireValid(validCycle(s.weather.cycle,w.def.sky?.cycle,HZ),'invalid-cycle')
  requireValid(s.pin===null||vec(s.pin)&&w.containsPin(s.pin),'invalid-pin')
  requireValid(pose(a)&&pose(s.lastSafe)&&(a.returnPoint===null||pose(a.returnPoint))&&vec(a.v)&&
    bool(a.grounded)&&num(a.charge,1)&&a.charge>=0&&num(a.turn)&&Number.isSafeInteger(a.lastThrow)&&
    num(a.motion?.forward,1)&&num(a.motion.right,1)&&(a.motion.vertical===undefined||num(a.motion.vertical,1))&&bool(a.motion.brake)&&bool(a.motion.sprint))
  requireValid((a.preferred===undefined||w.defs.get(a.preferred)?.ride)&&(a.held===null||w.defs.get(a.held)?.grip)&&(a.riding===null||w.defs.get(a.riding)?.ride)&&
    (a.destination===null||w.defs.has(a.destination)||w.seats.resolve(a.destination)||a.destination==='navigation.pin'&&s.pin!==null)&&(s.lastHeld===null||w.defs.get(s.lastHeld)?.grip)&&
    [a.held,a.riding,a.seated].filter(Boolean).length<=1&&(!a.held?!a.charge:true),'invalid-link')
  const aim=a.arrivalAim
  if(aim!==undefined)requireValid(pose(aim)&&w.defs.get(aim.id)?.ride&&tick(aim.tick)&&aim.tick<=s.tick&&
    arrivalActive(a,s.tick),'invalid-arrival-aim')
  requireValid(a.stride===undefined||num(a.stride,1)&&a.stride>=0&&a.stride<1,'invalid-stride')
  if(a.reach!==undefined)requireValid(a.held&&validReach(a,w.defs.get(a.held),s.tick),'invalid-reach')
  if(a.loading!==undefined){
    const f=a.loading
    requireValid(f&&bool(f.board)&&tick(f.at)&&f.at<=s.tick&&s.tick-f.at<=270&&f.cause&&cause(f.cause)&&
      !!basketPair(w.defs.get(f.host),w.defs.get(f.item))&&['lift','over','wait'].includes(f.phase)&&
      (f.phase==='wait'?a.held===null:a.held===f.item)&&!a.transition&&!a.riding&&!a.seated&&!a.righting,'invalid-loading')
  }
  if(a.righting!==undefined)requireValid(!!a.righting&&!!s.vehicles&&validRighting(a,s.vehicles[a.righting.id],data.seq),'invalid-righting')
  requireValid(validDevices(w.defs,data),'invalid-device')
  requireValid(validCommunity(w,data),'invalid-community')
  requireValid(validFootball(w,data),'invalid-football')
  const racket=!!a.held&&w.defs.get(a.held)?.grip?.tool==='racket'
  requireValid(racket?a.racket?.id===a.held&&validRacket(a.racket,s.tick,data.seq,!!s.badminton):
    a.racket===undefined,'invalid-racket')
  if(a.flight!==undefined)requireValid(validFlight(a.flight,a,s.tick),'invalid-flight')
  if(a.tether!==undefined){
    const t=a.tether
    requireValid(validLine(t,a,s.tick,data.seq)&&!w.physics.outside(t.point)&&
      w.physics.fixedContact(t.host,t.point,.082)&&(!t.next||!w.physics.outside(t.next.point)&&
      w.physics.fixedContact(t.next.host,t.next.point,.082))&&(!t.other||!w.physics.outside(t.other.point)&&
      w.physics.fixedContact(t.other.host,t.other.point,.082)),'invalid-tether')
  }
  if(a.dribble!==undefined)
    requireValid(a.held&&canDribble(w.defs.get(a.held))&&validDribble(a.dribble,s.tick,data.seq),'invalid-dribble')
  else if(a.held&&canDribble(w.defs.get(a.held))){
    // Saves from before the component keep their original two-hand carry.
    a.dribble={...createDribble(s.tick),mode:'hold'}
  }
  const wet=immersion(w.physics,a)
  requireValid(wet?!!a.water&&a.water.id===wet.id&&a.water.swimming===wet.swimming&&a.water.submerged===wet.submerged&&
    num(a.water.level)&&num(a.water.depth)&&Math.abs(wet.level-a.water.level)<.0001&&
    Math.abs(wet.depth-a.water.depth)<.0001:a.water===undefined,'invalid-immersion')
  requireValid(exact(data.objects,w.physics.mutable),'invalid-pose')
  for(const k of w.physics.mutable){
    const v=data.objects[k]
    requireValid(v&&vec(v.p)&&vec(v.v)&&vec(v.spin)&&vec(v.q,4)&&bool(v.sleep)&&
      Math.abs(Math.hypot(...v.q)-1)<.003,'invalid-pose')
  }
  requireValid(exact(s.vehicles,w.rides.map(e=>e.id))&&exact(s.gates,w.doors.map(e=>e.id)),'invalid-mapping')
  for(const e of w.rides){
    const id=e.id,v=s.vehicles[id],spec=e.ride!,obj=data.objects[id]
    requireValid(v&&num(v.yaw)&&num(v.pitch,v.fall?Math.PI/2:.85)&&num(v.speed,spec.cart&&(v.coast||v.cartSeat)?cartCoastLimit:Math.max(2.55,spec.maxSpeed)+.01)&&num(v.steer,.62)&&num(v.steerRate,maxSteerRate)&&num(v.roll,v.fall?Math.PI:.22)&&
      num(v.support,1)&&v.support>=0&&num(v.frontTravel,1.24*v.odometer+.01)&&
      num(v.odometer,1e9)&&v.odometer>=0&&num(v.wheelTravel,v.odometer+.01)&&[1,-1].includes(v.side)&&
      Number.isSafeInteger(v.lastBell)&&(v.coast!==undefined?!!v.coast&&cause(v.coast.cause)&&a.riding!==id:a.riding===id||!!v.service||v.speed===0),'invalid-vehicle')
    if(v.damage!==undefined)requireValid(validDamage(v.damage),'invalid-vehicle-damage')
    if(v.curb!==undefined)requireValid(validTraffic(id,v.curb,s.tick),'invalid-platform-traffic')
    if(v.curb?.relief){
      const r=v.curb.relief,player=a.seated?.host===id?a.seated.slot:a.transition?.host===id?a.transition.id:undefined
      requireValid(!v.service&&!!spec.cabin&&e.seat?.slots.some(k=>k.entry&&k.id===r.seat)&&
        e.seat.slots.some(k=>k.entry&&k.id===reliefSlot)&&player!==id+'.'+reliefSlot&&
        (!r.guest||player!==id+'.'+r.seat),'invalid-platform-traffic')
    }
    if(v.service!==undefined)requireValid(a.riding!==id&&validService(id,v,s.tick,a.seated?.host===id?a.seated.slot:undefined)&&
      !!spec.cabin&&e.seat?.slots.some(slot=>slot.entry&&slot.id===v.service!.seat)&&
      cause(v.service.cause)&&(a.transition?.host!==id||!v.speed),'invalid-service')
    if(v.tail!==undefined){
      const t=v.tail
      requireValid(spec.basket?.tailgate&&t&&bool(t.open)&&Number.isInteger(t.step)&&t.step>=0&&t.step<=gateTicks&&
        !!t.cause&&cause(t.cause)&&(t.blocked===undefined||typeof t.blocked==='string'&&t.blocked.length<256),'invalid-tailgate')
    }
    if(v.cartSeat!==undefined){
      const k=v.cartSeat
      requireValid(spec.cart&&k&&!v.fall&&!v.coast&&
        (a.riding===id||a.transition?.host===id&&a.transition.inCart===true)&&
        (k.reverse===undefined||k.reverse===true)&&exact(k,['phase','side','power','drag','brake',...k.reverse?['reverse']:[]])&&[1,-1].includes(k.side)&&
        num(k.phase,1)&&k.phase>=0&&k.phase<1&&num(k.power,1)&&k.power>=0&&
        num(k.drag,1)&&num(k.brake,1)&&k.brake>=0&&(!k.phase||k.power>0),'invalid-cart-seat')
    }
    if(v.fall!==undefined){
      const f=v.fall
      requireValid(!spec.cabin&&!spec.cart&&f&&exact(f,['phase','since','cause','quiet'])&&
        (f.phase==='loose'||f.phase==='down')&&tick(f.since)&&f.since<=s.tick&&Number.isSafeInteger(f.cause)&&cause(f.cause)&&
        tick(f.quiet)&&f.quiet<=36&&!v.coast&&!v.axles&&!v.engine&&a.riding!==id&&a.transition?.host!==id&&
        norm(obj.v)<110&&norm(obj.spin)<140,'invalid-vehicle')
    }
    if(v.coast?.slide!==undefined){
      const t=v.coast.slide
      requireValid(t&&exact(t,['x','z','spin','source'])&&num(t.x,65)&&num(t.z,65)&&Math.hypot(t.x,t.z)<=65.000001&&num(t.spin,35)&&(Math.hypot(t.x,t.z,t.spin)>0||v.axles?.air===3)&&
        typeof t.source==='string'&&t.source!==id&&Object.hasOwn(s.vehicles,t.source),'invalid-vehicle')
    }
    if(v.engine!==undefined){
      const k=v.engine
      const reduction=spec.cabin?.electricReduction
      requireValid(spec.cabin&&k&&exact(k,['rpm','gear','shift','load'])&&Number.isInteger(k.gear)&&k.gear>=-1&&
        num(k.load,1)&&k.load>=0&&(reduction?
          num(k.rpm,rotorRPM(spec.wheelRadius,reduction,Math.max(2.55,spec.maxSpeed)+.01))&&k.rpm>=0&&k.gear<=1&&k.shift===0:
          num(k.rpm,5300)&&k.rpm>=500&&k.gear<=5&&num(k.shift,.25)&&k.shift>=0),'invalid-vehicle')
    }
    requireValid(v.springs===undefined||!!(spec.cabin||spec.cart)&&Array.isArray(v.springs)&&v.springs.length===4&&
      Array.from(v.springs).every(x=>num(x,spec.cart?.022:spec.cabin?.springTravel??.19)),'invalid-vehicle')
    requireValid(v.casters===undefined||!!spec.cart&&Array.isArray(v.casters)&&v.casters.length===2&&
      Array.from(v.casters).every(x=>num(x,Math.PI)),'invalid-vehicle')
    requireValid(v.corners===undefined||!!(spec.cabin||spec.cart)&&Array.isArray(v.corners)&&v.corners.length===4&&
      Array.from(v.corners).every(x=>num(x,v.odometer*1.72+.01)),'invalid-vehicle')
    requireValid(spec.pedals?v.crank!==undefined&&num(v.crank,v.odometer/(spec.wheelRadius*spec.pedals.ratio)+.01):v.crank===undefined,'invalid-vehicle')
    requireValid(v.lastUsed===undefined||tick(v.lastUsed)&&v.lastUsed<=s.tick,'invalid-vehicle')
    requireValid(v.lastScrape===undefined||tick(v.lastScrape)&&v.lastScrape<=s.tick,'invalid-vehicle')
    const wheels=v.axles
    if(wheels!==undefined)requireValid(wheels&&exact(wheels,wheels.falling===undefined?
      ['front','rear','air']:['front','rear','air','falling'])&&
      (wheels.falling===undefined||!!(spec.cabin||spec.cart)&&!!v.springs&&Array.isArray(wheels.falling)&&wheels.falling.length===4&&
        Array.from(wheels.falling).every(x=>num(x,22)&&x<=0)&&wheels.falling.some(x=>x<0))&&
      (a.riding===id||!!v.coast||!!v.service)&&Number.isInteger(wheels.air)&&wheels.air>=0&&wheels.air<=3&&
      [wheels.front,wheels.rear].every(speed=>num(speed,22)&&speed<=4.71),'invalid-vehicle')
    requireValid(Math.abs(vehicleQ(v.yaw,v.pitch,v.roll).reduce((n,x,i)=>n+x*obj.q[i],0))>.999,'invalid-vehicle')
    if(a.riding===id&&!a.transition)requireValid(dist(a.p,pilot(vehicleFoot(obj.p,spec,v.yaw,v.pitch,v.roll),spec,v))<.025,'invalid-rider')
  }
  for(const e of w.doors){
    const g=s.gates[e.id]
    requireValid(g&&['auto','open','closed'].includes(g.mode)&&num(g.fraction,1)&&g.fraction>=0&&
      [-1,0,1].includes(g.dir)&&Number.isSafeInteger(g.until)&&cause(g.cause)&&
      (g.blocked===null||typeof g.blocked==='string'),'invalid-gate')
    const target=panelPose(e,g.fraction),pose=data.objects[e.id]
    requireValid(dist(target.p,pose.p)<.005&&Math.abs(yawQ(target.yaw).reduce((n,x,i)=>n+x*pose.q[i],0))>.99999,'invalid-gate-pose')
  }
  function seatAt(key:string,host:string){
    const item=w.seats.byKey.get(key)
    requireValid(item&&item.e.id===host,'invalid-seat')
    const {e,slot}=item,body=data.objects[e.id]
    if(slot.entry){
      const v=s.vehicles[host]
      requireValid(body&&v&&!v.coast&&(v.service||!v.speed&&!v.axles?.air&&norm(body.v)<.11),'unstable-seat')
      return {...passengerFrame(slot,body),slot}
    }
    const base=body?.p??e.p
    let yaw=e.yaw??0
    if(body){
      const [x,y,z,r]=body.q
      requireValid(x*x+z*z<.0016&&norm(body.v)<.11,'unstable-seat')
      yaw=Math.atan2(2*(x*z+r*y),1-2*(x*x+y*y))
    }
    const [x,y,z]=slot.at
    return {yaw:wave(yaw+(slot.yaw??0)),p:[base[0]+x*Math.cos(yaw)+z*Math.sin(yaw),base[1]+y-slot.height,base[2]-x*Math.sin(yaw)+z*Math.cos(yaw)] as [number,number,number],slot}
  }
  const t=a.transition
  if(a.seated!==null){
    const c=a.seated,b=seatAt(c.slot,c.host)
    requireValid(Math.abs(wave(b.yaw-c.yaw))<.01&&c.depth===b.slot.depth&&c.height===b.slot.height&&
      dist(t?.dock??a.p,b.p)<.03,'invalid-seat')
  }
  if(t!==null){
    requireValid(t&&['mount','dismount','sit','stand'].includes(t.kind)&&tick(t.index)&&tick(t.duration)&&t.duration>=1&&t.duration<=330+(t.column?columnTicks:0)&&
      (t.column===undefined||t.column===true&&t.kind==='mount'&&t.cabin&&w.defs.get(t.host)?.ride?.cabin?.yoke)&&
      t.index<t.duration&&cause(t.cause)&&bool(t.reversing)&&vec(t.walk)&&vec(t.via)&&vec(t.dock)&&num(t.yaw)&&num(t.initialYaw)&&(t.initialBody===undefined||num(t.initialBody,Math.PI))&&num(t.initialPitch,1.6)&&
      (t.flank===undefined||t.inCart===true&&t.kind==='mount'&&vec(t.flank))&&
      (t.inCart===undefined||t.inCart===true&&t.cart===true&&
        (t.kind==='mount'||t.kind==='dismount'&&Math.abs(dist(t.walk,t.via)-(t.rolling===undefined?0:.69))<.002))&&
      (t.corner===undefined||t.kind==='mount'&&vec(t.corner))&&[1,-1].includes(t.side)&&!a.held&&approachSpan(t)<=3.45&&dist(t.via,t.dock)<(t.cabin?4:t.passenger?2.55:1.45)&&
      (t.passenger===undefined||t.passenger===true&&seated(t)&&t.rolling===undefined&&!t.equipped)&&
      (t.cart===undefined||t.cart===true&&(t.kind==='mount'||!!t.inCart)&&!t.equipped&&!t.cabin&&(t.rolling===undefined||!!t.inCart))&&
      (t.cabin===undefined||t.cabin===true&&!seated(t))&&
      (t.swing===undefined||t.cabin===true&&num(t.swing,1)&&t.swing>0)&&
      (entering(t)?!a.riding&&!a.seated:seated(t)?a.seated?.slot===t.id:a.riding===t.id),'invalid-transfer')
    if(seated(t)){
      const chair=seatAt(t.id,t.host)
      requireValid(dist(chair.p,t.dock)<.03&&Math.abs(wave(chair.yaw-t.yaw))<.01,'invalid-seat')
      requireValid(!!chair.slot.entry===!!t.passenger,'invalid-transfer')
      if(t.passenger){
        const entry=passengerFrame(chair.slot,data.objects[t.host]).entry
        requireValid(Math.hypot(entry[0]-t.via[0],entry[2]-t.via[2])<.003&&
          Math.abs(entry[1]-t.via[1])<.415&&(t.kind==='sit'||dist(t.walk,t.via)<.001||
            Math.abs(t.walk[1]-t.via[1])<.18&&[.68,.42].some(span=>
              plane(t.walk,vadd(t.via,right(t.yaw),span*t.side))<.001))&&
          t.side===Math.sign((entry[0]-t.dock[0])*Math.cos(t.yaw)-(entry[2]-t.dock[2])*Math.sin(t.yaw)),'invalid-transfer')
      }else if(sideLanding(t))requireValid(validSideLanding(t),'invalid-transfer')
    }else{
      const v=s.vehicles[t.host],r=w.defs.get(t.host)?.ride
      requireValid(v&&r&&t.host===t.id&&(t.rolling===undefined||num(t.rolling,t.inCart?cartCoastLimit:Math.max(2.55,r.maxSpeed)+.01))&&Math.abs(wave(t.yaw-v.yaw))<.01&&
        (t.swing===undefined||r.cabin?.door&&openingFits(r.cabin.door,t.swing))&&
        !!t.cabin===!!r.cabin&&!!t.cart===!!r.cart&&!!t.inCart===!!v.cartSeat&&dist(t.dock,pilot(vehicleFoot(data.objects[t.host].p,r,v.yaw,v.pitch,v.roll),r,v))<.04,'invalid-transfer')
    }
    requireValid(t.duration===transferDuration(t.kind,approachSpan(t),t.initialYaw-t.yaw,(t.initialBody??t.initialYaw)-t.yaw,t,
      seated(t)&&sideLanding(t)),'invalid-transfer')
    requireValid(dist(transferSample(t).p,a.p)<.02,'invalid-transfer')
  }
  requireValid([s.inside,s.settled].every(list=>Array.isArray(list)&&list.length<30000&&list.every(k=>{
    if(typeof k!=='string')return false
    const [id,zone,...extra]=k.split('/')
    return !extra.length&&(id==='player'||w.physics.mutable.includes(id))&&w.defs.get(zone)?.zone
  })))
  if(s.settling!==undefined){
    const inside=new Set(s.inside),done=new Set(s.settled)
    requireValid(s.settling&&typeof s.settling==='object'&&!Array.isArray(s.settling)&&
      Object.entries(s.settling).every(([key,n])=>inside.has(key)&&!done.has(key)&&
        !!w.defs.get(key.split('/')[0])?.grip&&Number.isInteger(n)&&n>0&&n<REST_TICKS),'invalid-settling')
  }
  requireValid(s.flags&&s.cooldowns&&s.points&&[s.flags,s.cooldowns,s.points].every(o=>!Array.isArray(o)&&typeof o==='object'&&Object.keys(o).every(token))&&
    Object.values(s.flags).every(x=>bool(x)||Number.isFinite(x))&&Object.values(s.cooldowns).every(tick)&&
    Object.entries(s.points).every(([id,x])=>w.defs.get(id)?.ring&&tick(x)))
  if(s.parcel!==undefined){
    const q=s.parcel
    requireValid(q&&typeof q==='object'&&typeof q.id==='string'&&
      (q.partner===undefined||typeof q.partner==='string'&&!!q.partner)&&orderable(w.defs,q.id,q.partner)&&
      tick(q.at)&&q.at<=s.tick&&q.cause&&cause(q.cause)&&vec(q.p)&&!w.physics.outside(q.p)&&
      num(q.yaw)&&num(q.height)&&q.height>=.41&&q.height<=7&&q.arrival===q.at+flightDuration(q.height),'invalid-parcel')
  }
  if(s.appearance!==undefined)requireValid(validPersona(s.appearance),'invalid-appearance')
  // Portraits saved before individual torso controls have neutral values
  // for these four fields. All other identity checks still apply.
  if(s.playerPortrait&&typeof s.playerPortrait==='object'){
    for(const key of ['strength','waist','posture','chestDepth'] as const)
      if(!Object.hasOwn(s.playerPortrait,key))s.playerPortrait[key]=0
  }
  if(s.playerPortrait!==undefined)requireValid(isPlayerPortrait(s.playerPortrait)&&
    s.playerPortrait.attire===playerKit(s.appearance),'invalid-player-portrait')
  if(s.benchReturn!==undefined){
    const r=s.benchReturn,seat=w.singlesSeat,center=w.singlesHost?.court?.center
    requireValid(r&&!s.badminton&&seat&&center&&seat.slot===r.seat&&a.seated?.slot!==r.seat&&
      (r.yaw===undefined||Number.isFinite(r.yaw)&&Math.abs(r.yaw)<=Math.PI)&&
      (r.stride===undefined||Number.isFinite(r.stride)&&r.stride>=0&&r.stride<1)&&
      (r.rise===undefined||!r.declined&&Number.isSafeInteger(r.rise)&&r.rise>=0&&r.rise<liftTicks)&&
      typeof r.declined==='boolean'&&Number.isSafeInteger(r.since)&&r.since>=0&&r.since<=s.tick&&cause(r.cause)&&
      Array.isArray(r.from)&&r.from.length===3&&r.from.every(Number.isFinite)&&
      (r.declined?dist(r.from,seat.p)<.001:Math.abs(r.from[1]-center[1])<.18&&
        r.from[0]>=center[0]&&r.from[0]<=center[0]+8.6&&Math.abs(r.from[2]-center[2])<4.1)&&
      s.tick-r.since<benchDuration(r,seat),'invalid-bench-return')
  }
  if(s.badminton!==undefined){
    const b=s.badminton,venue=w.defs.get(b?.venue)
    requireValid(!s.challenge&&!a.seated&&(!a.held||racket)&&!a.riding&&!a.transition&&venue?.court&&validBadminton(b)&&
      b.cause!==undefined&&cause(b.cause)&&b.since<=s.tick&&b.since>=0&&dist(b.center,venue.court.center)<.001&&
      dist(a.p,b.center)<=13,'invalid-badminton')
    if(b.entry){
      const start=b.entry.rematch,seat=w.singlesSeat
      requireValid(seat&&w.singlesHost?.id===venue?.id&&b.server==='player'&&!b.last&&
        (!start||start[0]>=b.center[0]&&start[0]<=b.center[0]+8.6&&
          Math.abs(start[2]-b.center[2])<4.1&&Math.abs(start[1]-b.center[1])<.18)&&
        dist(b.opponent.p,entryMotion(b.entry,seat,b.center,s.tick-b.since).p)<.001,'invalid-court-entry')
    }
  }
  if(s.mission!==undefined)requireValid(activeMission(w,s,s.mission)&&(!s.social?.errands?.route||s.social.errands.route.job===s.mission),'invalid-mission')
  if(s.challenge!==null){
    const c=s.challenge,game=w.def.actions.find(g=>g.id===c.id)
    requireValid(game&&!game.errand&&tick(c.start)&&c.start<=s.tick&&tick(c.count)&&tick(c.stage)&&cause(c.cause)&&c.stage<(game.steps?.length??game.route?.length??1))
    // A terminal activity cannot be tracked between ticks, even if an
    // older challenge object was spliced back into a later checkpoint.
    if(s.mission===c.id)requireValid((!game.timeLimit||s.tick-c.start<game.timeLimit*HZ)&&
      (!game.progress||c.count<(game.goal??1)),'invalid-mission')
  }
  requireValid(Array.isArray(s.timers)&&s.timers.length<=ruleLimits.timers&&s.timers.every(job=>
    tick(job.at)&&job.at>s.tick&&tick(job.depth)&&job.depth>=1&&job.depth<=ruleLimits.depth&&job.cause!==undefined&&cause(job.cause)&&
    (job.effect?.op==='measure'?Number.isFinite(job.sample):!Object.hasOwn(job,'sample'))&&
    w.def.rules.find(r=>r.id===job.rule)?.do.some(op=>JSON.stringify(op)===JSON.stringify(job.effect))),'invalid-timer')
  requireValid(cause(a.stance?.cause),'invalid-stance')
  const problem=actorIssue(s)
  requireValid(!problem,problem)
  const k=data.transient
  if(k?.parents!==undefined){
    const log=k.parents
    requireValid(Array.isArray(log)&&log.length<=256&&log.every((e,i)=>e&&tick(e.id)&&e.id>0&&e.id<=data.seq&&
      (!i||e.id>log[i-1].id)&&tick(e.tick)&&e.tick<=s.tick&&token(e.type)&&typeof e.subject==='string'&&
      (e.target===undefined||typeof e.target==='string')&&['player','agent','rule','physics','system','debug'].includes(e.origin)&&
      cause(e.cause)&&(e.cause===undefined||e.cause<e.id)&&
      (e.data===undefined||e.data&&typeof e.data==='object'&&!Array.isArray(e.data)))&&
      JSON.stringify(log).length<2e6,'invalid-ancestors')
    const parents=new Map(log.map(e=>[e.id,e]))
    for(const task of s.timers)if(task.effect.op==='measure'){
      const parent=parents.get(task.cause)
      const rule=w.def.rules.find(r=>r.id===task.rule)!
      if(parent)requireValid(matches(parent,rule.on)&&parent.data?.[task.effect.field]===task.sample,'invalid-measurement')
    }
  }
  if(k?.causes){
    const {items,navigation,jump,stroke,dive}=k.causes
    requireValid(items&&typeof items==='object'&&!Array.isArray(items)&&cause(navigation)&&cause(jump)&&cause(stroke)&&cause(dive)&&
      Object.entries(items).every(([id,v])=>w.defs.get(id)?.grip&&v!==undefined&&cause(v)),'invalid-cause')
    // Older snapshots store only the pending rule ID. When evidence is
    // present it must name a current, matching fact and the actual limit.
    const limit=k.causes.rule
    if(limit!==undefined){
      const rule=w.def.rules.find(r=>r.id===k.ruleFault)
      const event=k.parents?.find(e=>e.id===limit?.event)
      const depth=event&&consequenceDepth(event)
      requireValid(limit&&(limit.reason==='depth'||limit.reason==='timers')&&rule&&event&&
        event.tick===s.tick&&matches(event,rule.on)&&depth&&tick(depth)&&depth<=ruleLimits.depth+1&&
        ruleLimit(s,rule,depth)===limit.reason,'invalid-rule-cause')
    }
  }
  if(k)requireValid(tick(k.jam)&&k.impacts&&Object.values(k.impacts).every(tick)&&
    (k.blocked===null||typeof k.blocked==='string')&&(k.ruleFault===null||w.def.rules.some(r=>r.id===k.ruleFault)))
  return data
}
