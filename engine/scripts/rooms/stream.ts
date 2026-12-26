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
    roster:JSON.stringify(actors.map(({p, yaw, speed, ...other}) => other)),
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
    let delta:string|undefined
    if (prev && !key) {
      const changes:unknown[] = [], poses:number[][] = []
      next.poses.forEach((p,i) => {if (moved(p,prev.poses[i])) poses.push([i,...p])})
      fields.forEach((k,i) => {
        if (next.meta[i] !== prev.meta[i]) changes.push([i,frame[k] ?? null])
        else if (k === 'game' && next.ball && prev.ball && moved(next.ball,prev.ball))
          changes.push([i,next.ball])
      })
      if (!force && !poses.length && !changes.length && tick - prev.tick < 24) return
      delta = JSON.stringify(['d',prev.tick,tick,poses,changes])
    }
    return {tick, base:prev?.tick, delta, commit:() => {
      this.sent = next
      if (key) this.keyAt = tick
    }}
  }
}
