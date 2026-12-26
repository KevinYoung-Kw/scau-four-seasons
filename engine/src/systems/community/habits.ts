// SPDX-License-Identifier: MIT
import {residentPoint} from './stature'
import type {World} from '../../kernel/world'
import {DT,HZ} from '../../kernel/protocol'
import {approach,clamp,dist,forward,look,plane,vadd,wave,zero} from '../../kernel/math'
import {ball,letGo} from './rebound'
import {advance,decide,face,shoulder,visible} from './motion'
import {teach} from '../courtMentor/cue'
import type {Lesson} from '../courtMentor/lesson'
import {course,passing,walkingPace} from './passing'
import type {Person,Resident,Emit} from './state'

export {passTicks,passEndTicks,letGo} from './rebound'

/** A short glance never owns the legs. Keep the first point of an
 * encounter until the passer leaves, so an idle neighbour doesn't
 * follow a stationary player forever. Never track through a wall. */
function glance(w:World,id:string,m:Person,d:number){
  const a=w.actor,t=w.state.tick
  const s=w.state.social!
  const cue=s.journal?.cue
  const talking=s.reply?.id===id||s.errands?.note?.who===id&&d<=3.6||
    cue?.who===id&&t-cue.tick<3.2*HZ&&d<5
  if(!talking&&d>3.85&&!m.headYaw&&!m.seen&&!m.heard)return false
  const bearing=wave(look(m.p,a.p)-m.yaw)
  const sight=(talking||d<3.85&&Math.abs(bearing)<(m.seen?1.48:1.31))
    &&Math.abs(a.p[1]-m.p[1])<1.34&&visible(w,residentPoint(w,id,m.p,1.53),w.eye,[id,'player',a.held??'',a.device?.offhand?.id??''])
  if(!sight)delete m.seen
  else m.seen??={id:'player',tick:t,at:[...a.p]}
  const watch=!!m.seen&&(talking||t-m.seen.tick<78)
  const target=watch?bearing:m.heard&&t-m.heard.tick<80?wave(look(m.p,m.heard.at)-m.yaw):0
  m.headYaw=approach(m.headYaw??0,clamp(target,-.72,.72),3.2*DT)
  return watch
}

/** Keep the same acceleration and ground checks when yielding. */
function brake(w:World,id:string,m:Person){
  if(m.v[0]||m.v[2])advance(w,id,m,vadd(m.p,m.v),0,{face:false})
}

/** The higher branches interrupt a stroll without advancing its route.
 * All deadlines use simulation ticks, never the accelerated campus clock. */
export function routine(w:World,e:Resident,m:Person,emit:Emit,receive?:(id:string)=>string|undefined,coach?:Lesson){
  const {id,resident:r}=e,a=w.actor,s=w.state,t=s.tick
  const distance=dist(a.p,m.p)
  if(distance>48){
    if(m.handling||m.approach)letGo(w,id,m,emit,'left')
    delete m.seen;delete m.headYaw
    m.v=zero()
    return
  }
  if(r.returnItem&&(m.approach||m.handling)&&ball(w,id,m,emit,receive,coach)){
    m.headYaw=approach(m.headYaw??0,0,3.2*DT);delete m.seen
    return
  }
  // Leave the entrance walk to off-duty periods. During a loose-ball
  // request, do not turn away from the court between two bounces.
  const meeting=r.offer&&w.society.errands.offers.has(r.offer)&&plane(e.p,a.p)<5.7
  const onDuty=meeting||r.courtMentor&&(coach?.host===id||m.approach||plane(e.p,a.p)<r.courtMentor.range)
  if(onDuty)m.step=0
  if(r.courtMentor||m.pitch)m.pitch=approach(m.pitch,0,1.12*DT)
  const watching=glance(w,id,m,distance)
  const n=s.social!.errands?.note
  const cue=s.social!.journal?.cue
  const reply=s.social!.reply?.id===id?s.social!.reply:
    n?.who===id&&distance<=3.6&&!s.social!.reply?n:
    cue?.who===id&&t-cue.tick<3.2*HZ&&distance<5&&!s.social!.reply?cue:undefined
  const route=onDuty?[]:r.walk??[],target=m.step===0?e.p:route[m.step-1]
  if(m.retreat&&(t>=m.retreat.until||(m.reason==='waiting'?reply:plane(m.p,m.retreat.p)<.027))){
    if(m.reason!=='waiting')m.restUntil=Math.max(m.restUntil,t+(m.reason==='crossing'?64:27))
    delete m.retreat
  }
  const d=plane(m.p,target),walk=t>=m.restUntil&&d>(route.length ? .115 : .03)&&!reply
  if(!m.retreat&&(t%6===0||walk&&m.intent!=='stroll')){
    const traffic=a.riding?undefined:w.movement?.traffic?.()
    const ride=a.riding??traffic?.id,away=ride&&shoulder(w,id,m,traffic)
    if(away){
      m.retreat={p:away,until:t+91}
      decide(m,id,t,'yield','crossing',emit,ride)
    }else if(distance<9&&(!traffic||w.movement?.riding().phase!=='riding')){
      const move=passing(w,e,m,walk?target:undefined)
      if(move){
        m.retreat={p:move.p,until:t+(move.wait?36:91)}
        decide(m,id,t,'yield',move.wait?'waiting':'passing',emit,'player')
      }
    }
  }
  if(m.retreat){
    if(m.reason==='waiting')brake(w,id,m)
    else{
      const speed=Math.min(m.reason==='crossing'?2.65:2.02,7.8*plane(m.p,m.retreat.p),.178*(m.retreat.until-t))
      advance(w,id,m,m.retreat.p,speed,{face:false,slide:true})
    }
    return
  }
  if(reply){
    decide(m,id,t,'greet','reply',emit,'player',reply.cause)
    brake(w,id,m)
    if(watching){
      face(m,a.p,2.65)
      // A returned photograph draws a glance down towards the print.
      const note=n?.who===id?n:undefined
      const job=note?s.social!.errands?.jobs[note.job]:undefined
      if(job?.photo&&job.finished!==undefined&&t-job.finished<2.15*HZ)m.pitch=approach(m.pitch,-.25,1.42*DT)
    }
    return
  }
  if(m.heard&&t-m.heard.tick<98){
    decide(m,id,t,'check','sound',emit,undefined,m.heard.cause)
    brake(w,id,m);face(m,m.heard.at,1.68);return
  }
  if(m.heard)delete m.heard
  if(r.courtMentor&&teach(w,e,m,emit))return
  if(walk){
    decide(m,id,t,'stroll',m.step?'scheduled':'return',emit)
    // A host can take a step back into place without a full about-face.
    const sidestep=!route.length&&d<1.55
    const heading=sidestep?vadd(m.p,forward(e.yaw??0)):target
    face(m,heading,sidestep?1.57:2.68)
    const alignment=sidestep?1:Math.cos(look(m.p,target)-m.yaw)
    if(alignment<.16){brake(w,id,m);return}
    const move=course(w,id,m,target,Math.min(walkingPace,d*3.5)*clamp(alignment+.1))
    if(!move.speed){brake(w,id,m);return}
    if(!advance(w,id,m,move.target,move.speed,{face:false,slide:true})){
      m.restUntil=t+42
    }
    return
  }
  if(t>=m.restUntil&&route.length){
    m.step=(m.step+1)%(route.length+1)
    m.restUntil=t+Math.round(HZ*(3+(t%313)/83))
  }
  if(watching)decide(m,id,t,'watch','nearby',emit,'player')
  else decide(m,id,t,'rest','home',emit)
  brake(w,id,m)
  if(!route.length)face(m,vadd(m.p,forward(e.yaw??0)),1.57)
}
