// SPDX-License-Identifier: MIT
import type {Vec} from '../content/schema'
import {clamp} from '../kernel/math'
import {G} from '../kernel/protocol'
import {RATE} from './types'

/** Retain the fast LAN path. A slow or uneven stream can borrow at most
 * 60 ms more for interpolation. Never advance a peer beyond a received pose. */
export const roomDelayMs=90

type BallSample={t:number;p:Vec;v:Vec}
/** Vertical correction to a straight segment, only between two confirmed
 * free-flight states. Infer physical time from gravity, not arrival times.
 * Soccer updates velocity before position, hence the half-step in dy. */
export function footballArc(l:BallSample,r:BallSample,s:number){
  const dt=(l.v[1]-r.v[1])/G
  if(dt<=0||dt>.21||s<=0||s>=1||Math.abs(r.t-l.t-dt*1000)>dt*120)return 0
  const dy=(l.v[1]+r.v[1]-G/RATE)*dt*.5
  if(Math.abs(r.p[1]-l.p[1]-dy)>.005)return 0
  return G*dt*dt*s*(1-s)*.5
}

/** Project server ticks onto performance.now() for one room. The first
 * packet defines the epoch. A late packet should not stretch just one stride
 * and compress the next. All actors, the camera anchor and the ball share
 * this clock. Input, UI, scores and the authoritative room are unaffected. */
export class RoomTimeline{
  private tick=-1
  private arrival=0
  private phase=0
  private stamp=0
  private spacing=0
  private jitter=0
  private late=0

  push(tick:number,arrival:number){
    const span=(tick-this.tick)*1000/RATE
    const gap=arrival-this.arrival
    const predicted=this.phase+span
    if(this.tick<0||span<0||gap<0||gap>500||span>500||Math.abs(arrival-predicted)>220){
      // First packet, new room or a suspended tab. Do not slowly pay back
      // seconds of missed simulation. Ignore long gaps in the jitter estimate.
      this.tick=tick
      this.spacing=this.jitter=this.late=0
      this.phase=this.stamp=this.arrival=arrival
      return arrival
    }
    if(!span)return this.stamp
    this.tick=tick
    this.arrival=arrival
    // Ignore idle heartbeats when predicting the cadence of moving peers.
    if(span<=200){
      this.spacing=Math.max(Math.min(100,span),this.spacing*.96)
      this.jitter+=.14*(Math.min(60,Math.abs(gap-span))-this.jitter)
      // A missed publish followed by an on-time packet is easily hidden
      // by mean jitter. Remember the late edge of each burst briefly, then
      // release 10 ms/s rather than speeding up the next stride.
      this.late=clamp(Math.max(this.late-span*.01,arrival-this.phase+8),0,roomDelayMs+60)
    }
    this.phase=predicted+clamp((arrival-predicted)*.065,-2,2)
    const cushion=clamp(Math.max(this.spacing+13+this.jitter*1.4,this.late)-roomDelayMs,0,60)
    const next=this.stamp+span
    this.stamp=next+clamp(this.phase+cushion-next,-.04*span,.055*span)
    return this.stamp
  }
}
