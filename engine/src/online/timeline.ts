// SPDX-License-Identifier: MIT
import {clamp} from '../kernel/math'
import {RATE} from './types'

/** Retain the fast LAN path. A slow or uneven stream can borrow at most
 * 60 ms more for interpolation. Never advance a peer beyond a received pose. */
export const roomDelayMs=90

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

  push(tick:number,arrival:number){
    const span=(tick-this.tick)*1000/RATE
    const gap=arrival-this.arrival
    const predicted=this.phase+span
    if(this.tick<0||span<0||gap<0||gap>500||span>500||Math.abs(arrival-predicted)>220){
      // First packet, new room or a suspended tab. Do not slowly pay back
      // seconds of missed simulation. Ignore long gaps in the jitter estimate.
      this.tick=tick
      this.spacing=this.jitter=0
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
    }
    this.phase=predicted+clamp((arrival-predicted)*.065,-2,2)
    const cushion=clamp(this.spacing+13+this.jitter*1.4-roomDelayMs,0,60)
    const next=this.stamp+span
    this.stamp=next+clamp(this.phase+cushion-next,-.04*span,.055*span)
    return this.stamp
  }
}
