// SPDX-License-Identifier: MIT
import type {RoomFrame} from '../../src/online/types'
import {fields,motion,packMotion,packOffsets,vehicleMotion} from '../../src/online/stream'

const mm = (v:number) => Math.round(v * 1000)
const signature = (frame:RoomFrame) => {
  const {tick, actors, game,vehicles} = frame
  const match = game && (({ball,velocity,time,...other}) => JSON.stringify(other))(game)
  const fleet = vehicles?.map(({p,yaw,pitch,roll,speed,steer,travel,crank,...identity})=>identity)
  return {
    tick, match,
    ball:game && [game.time, ...game.ball.map(mm), ...game.velocity.map(mm)],
    roster:JSON.stringify(actors.map(({p, yaw, speed, action, actionId, ...other}) => other)),
    gestures:actors.map(a => [a.action ?? null, a.actionId ?? null] as const),
    events:frame.events.map(e => JSON.stringify(e)),
    poses:actors.map(motion),
    vehicles:vehicles?.map(vehicleMotion),
    bins:frame.bins?.map(b=>b.pose.slice()),
    meta:fields.map(k => k === 'game' ? match : JSON.stringify(k==='vehicles'?fleet:
      k==='bins'?frame.bins?.map(b=>[b.pose[0],b.pose[8],b.driver,b.rider,b.parked]):frame[k]))
  }
}
type Sign = ReturnType<typeof signature>
const moved = (row:number[], old:number[]) => row.length!==old.length||row.some((n,i) => n !== old[i])

/** Publish is polled every 50 ms. Scheduling from "now" each time rounds
 * a 51 ms budget to 100 ms forever. Carry the fractional deadline forward,
 * never more than one poll, and spread a costly keyframe across a second.
 * Traffic.take still charges every byte and may refuse the whole publish. */
export function paceStream(room:{nextSend:number;pace?:number},now:number,interval:number) {
  room.pace=((room.pace??Math.min(interval,50))*19+interval)/20
  room.nextSend=Math.max(now-50,room.nextSend)+room.pace
}

export class RoomStream {
  private sent?: Sign
  private keyAt = -1
  /** Build one delta for all listeners. A skipped publish must not advance the
   * baseline. No mutable actor, match or event is retained across ticks. */
  prepare(frame:RoomFrame, force=false) {
    const prev = this.sent, next = signature(frame), {tick} = next
    const key = !prev || next.roster !== prev.roster || tick - this.keyAt >= 900
    let delta:string|undefined, court:string|undefined,packed:string|undefined,withBins:string|undefined
    if (prev && !key) {
      const changes:[number,unknown][] = [], poses:number[][] = []
      let vehicles:unknown,bins:unknown
      next.poses.forEach((p,i) => {if (moved(p,prev.poses[i])) poses.push([i,...p])})
      fields.forEach((k,i) => {
        if(k==='bins'){
          if(next.meta[i]!==prev.meta[i])bins=frame.bins??null
          else if(next.bins&&prev.bins){
            const changed:[number,string][]=[]
            for(const [j,row] of next.bins.entries()){
              const prior=prev.bins[j]
              if(!moved(row,prior))continue
              const code=packOffsets(row,prior)
              if(!code){bins=frame.bins;break}
              changed.push([j,code])
            }
            if(!bins&&changed.length)bins=changed
          }
        }else if (k==='vehicles'){
          if(next.meta[i]!==prev.meta[i])vehicles=frame.vehicles??null
          else if(next.vehicles&&prev.vehicles){
            const changed:(number|string)[][]=[]
            next.vehicles.forEach((row,j)=>{
              const prior=prev.vehicles![j]
              if(!moved(row,prior))return
              const delta=packOffsets(row,prior)
              changed.push(delta?[j,delta]:[j,...row])
            })
            if(changed.length)vehicles=changed
          }
        } else if (next.meta[i] !== prev.meta[i]) changes.push([i,frame[k] ?? null])
        else if (k === 'game' && next.ball && prev.ball && moved(next.ball,prev.ball))
          changes.push([i,next.ball])
      })
      const actions:unknown[] = []
      next.gestures.forEach(([action,id],i) => {
        const before = prev.gestures[i]
        if (action !== before[0] || id !== before[1]) actions.push([i,action,id])
      })
      if (!force && !poses.length && !changes.length && !actions.length && vehicles===undefined && bins===undefined && tick - prev.tick < 24) return
      // A legacy reader needs a keyframe for gestures. This must not force
      // every current reader to download the whole roster on every kick.
      if (!actions.length) delta = JSON.stringify(['d',prev.tick,tick,poses,changes])
      const events = fields.indexOf('events')
      let patches=changes
      if (actions.length || next.meta[events] !== prev.meta[events]) {
        let drop = Math.max(0,prev.events.length-next.events.length)
        while (drop < prev.events.length && !prev.events.slice(drop).every((v,i) => v === next.events[i])) drop++
        const append = frame.events.slice(prev.events.length-drop)
        patches = changes.map(row => row[0] === events ? [events,[drop,...append]] : row)
        court = JSON.stringify(['a',prev.tick,tick,poses,patches,actions])
      }
      const game=patches.find(row=>fields[row[0]]==='game')
      if(game&&Array.isArray(game[1])&&prev.ball){
        const delta=packOffsets(game[1].slice(1),prev.ball.slice(1))
        if(delta)game[1]=[game[1][0],delta]
      }
      if(vehicles!==undefined)patches.push([fields.indexOf('vehicles'),vehicles])
      const packet=['m',prev.tick,tick,packMotion(poses,prev.poses),patches,actions]
      packed=JSON.stringify(packet)
      if(bins!==undefined){
        patches.push([fields.indexOf('bins'),bins])
        withBins=JSON.stringify(packet)
      }
    }
    return {tick, base:prev?.tick, delta, court, packed, withBins:withBins??packed, commit:() => {
      this.sent = next
      if (key) this.keyAt = tick
    }}
  }
}
