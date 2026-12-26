// SPDX-License-Identifier: MIT
import type {RoomFrame, RoomActor} from './types'

/** Ordered WebSocket stream. Indexes address the roster from the last keyframe.
 * Only visual coordinates are rounded. Authority and scores stay in the simulator. */
export const fields = ['lobby','offer','host','parcel','missing','events','game'] as const
const bounded = (n:unknown):n is number => Number.isSafeInteger(n) && Math.abs(n as number) < 1e8
const unmm = (value:number) => value / 1000
type Vec = [number,number,number]
export function motion(a:Pick<RoomActor,'p'|'yaw'|'speed'>) {
  return [Math.round(a.p[0]*1000), Math.round(a.p[1]*1000), Math.round(a.p[2]*1000),
    Math.round(a.yaw*1000),Math.round(a.speed*100)]
}

/** Caller still validates the complete result with validFrame. Do not patch
 * incoming field names or mutate frames retained by the interpolator. */
export function expandDelta(base:RoomFrame|undefined, msg:unknown):RoomFrame|undefined {
  if (!base || !Array.isArray(msg) || msg.length !== 5 || msg[0] !== 'd' ||
      msg[1] !== base.tick || !Number.isSafeInteger(msg[2]) || msg[2] <= base.tick) return
  const [,,tick, poses, changes] = msg
  if (!Array.isArray(poses) || poses.length > base.actors.length ||
      !Array.isArray(changes) || changes.length > fields.length) return
  const actors = base.actors.slice()
  let last = -1
  for (const row of poses) {
    if (!Array.isArray(row) || row.length !== 6 || !row.every(Number.isSafeInteger)) return
    const [i,x,y,z,yaw,speed] = row
    if (i <= last || i >= actors.length || ![x,y,z].every(bounded) || Math.abs(yaw)>1e9 || speed < 0 || speed>30000) return
    last = i
    actors[i] = {...actors[i], p:[unmm(x),unmm(y),unmm(z)], yaw:unmm(yaw), speed:speed/100}
  }
  const frame = {...base, tick, actors}
  last = -1
  for (const row of changes) {
    if (!Array.isArray(row) || row.length !== 2 || !Number.isInteger(row[0])) return
    const [i,v] = row
    if (i <= last || i >= fields.length) return
    last = i
    const k = fields[i]
    if (k === 'game' && Array.isArray(v)) {
      if (!base.game || v.length !== 7 || !Number.isFinite(v[0]) || !v.slice(1).every(bounded)) return
      frame.game = {...base.game, time:v[0], ball:v.slice(1,4).map(unmm) as Vec, velocity:v.slice(4,7).map(unmm) as Vec}
    } else if (v === null) {
      if (k === 'events') return
      delete frame[k]
    } else {
      if (k === 'host' ? typeof v !== 'string' : k === 'events' || k === 'missing' ?
          !Array.isArray(v) : typeof v !== 'object' || Array.isArray(v)) return
      Object.assign(frame,{[k]:v})
    }
  }
  return frame
}
