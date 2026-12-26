// SPDX-License-Identifier: MIT
import type {RoomFrame} from '../../src/online/types'
import {fields,motion} from '../../src/online/stream'

const mm = (v:number) => Math.round(v * 1000)
const signature = (frame:RoomFrame) => {
  const {tick, actors, game} = frame
  const match = game && (({ball,velocity,time,...other}) => JSON.stringify(other))(game)
  return {
    tick, match,
    ball:game && [game.time, ...game.ball.map(mm), ...game.velocity.map(mm)],
    roster:JSON.stringify(actors.map(({p, yaw, speed, action, actionId, ...other}) => other)),
    gestures:actors.map(a => [a.action ?? null, a.actionId ?? null] as const),
    events:frame.events.map(e => JSON.stringify(e)),
    poses:actors.map(motion),
    meta:fields.map(k => k === 'game' ? match : JSON.stringify(frame[k]))
  }
}
type Sign = ReturnType<typeof signature>
const moved = (row:number[], old:number[]) => row.some((n,i) => n !== old[i])
export class RoomStream {
  private sent?: Sign
  private keyAt = -1
  /** Build one delta for all listeners. A skipped publish must not advance the
   * baseline. No mutable actor, match or event is retained across ticks. */
  prepare(frame:RoomFrame, force=false) {
    const prev = this.sent, next = signature(frame), {tick} = next
    const key = !prev || next.roster !== prev.roster || tick - this.keyAt >= 900
    let delta:string|undefined, court:string|undefined
    if (prev && !key) {
      const changes:[number,unknown][] = [], poses:number[][] = []
      next.poses.forEach((p,i) => {if (moved(p,prev.poses[i])) poses.push([i,...p])})
      fields.forEach((k,i) => {
        if (next.meta[i] !== prev.meta[i]) changes.push([i,frame[k] ?? null])
        else if (k === 'game' && next.ball && prev.ball && moved(next.ball,prev.ball))
          changes.push([i,next.ball])
      })
      const actions:unknown[] = []
      next.gestures.forEach(([action,id],i) => {
        const before = prev.gestures[i]
        if (action !== before[0] || id !== before[1]) actions.push([i,action,id])
      })
      if (!force && !poses.length && !changes.length && !actions.length && tick - prev.tick < 24) return
      // A legacy reader needs a keyframe for gestures. This must not force
      // every current reader to download the whole roster on every kick.
      if (!actions.length) delta = JSON.stringify(['d',prev.tick,tick,poses,changes])
      const events = fields.indexOf('events')
      if (actions.length || next.meta[events] !== prev.meta[events]) {
        let drop = Math.max(0,prev.events.length-next.events.length)
        while (drop < prev.events.length && !prev.events.slice(drop).every((v,i) => v === next.events[i])) drop++
        const append = frame.events.slice(prev.events.length-drop)
        const patches = changes.map(row => row[0] === events ? [events,[drop,...append]] : row)
        court = JSON.stringify(['a',prev.tick,tick,poses,patches,actions])
      }
    }
    return {tick, base:prev?.tick, delta, court, commit:() => {
      this.sent = next
      if (key) this.keyAt = tick
    }}
  }
}
