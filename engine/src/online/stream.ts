// SPDX-License-Identifier: MIT
import type {RoomFrame, RoomActor, RoomVehicle, VehiclePose,BinSample} from './types'

/** Ordered WebSocket stream. Indexes address the roster from the last keyframe.
 * Only visual coordinates are rounded. Authority and scores stay in the simulator. */
// Optional WebSocket subprotocol for busy courts. Older servers can still
// answer with v2 frames. It never changes the rules or the welcome handshake.
export const courtProtocol = 'wushan.court.v1'
const gestures = new Set(['kick','wave','smash','drop','clear'])
// Append only. Indices 0..6 are also used by the original v2 readers.
export const fields = ['lobby','offer','host','parcel','missing','events','game','vehicles','bins'] as const
const bounded = (n:unknown):n is number => Number.isSafeInteger(n) && Math.abs(n as number) < 1e8
const unmm = (value:number) => value / 1000
type Vec = [number,number,number]
export function motion(a:Pick<RoomActor,'p'|'yaw'|'speed'>) {
  return [Math.round(a.p[0]*1000), Math.round(a.p[1]*1000), Math.round(a.p[2]*1000),
    Math.round(a.yaw*1000),Math.round(a.speed*100)]
}

// A level step fits in ten base-36 digits: slot, dx, dz, yaw and speed
// (1+2+2+3+2). Slots 16..31 mark a longer step with one extra digit per
// axis. Preserve the existing millimetre/milliradian grid, including
// after a full-precision keyframe. A 'y' prefix includes a height delta
// and a third speed digit for driving. Teleports keep a normal row.
const half = 36**3/2,short = 36**2/2
const signed = (n:number,width=3) => (n+36**width/2).toString(36).padStart(width,'0')
const read = (s:string,k:number,width=3) => parseInt(s.slice(k,k+width),36)-36**width/2
export function packMotion(poses:number[][],previous:number[][]) {
  const rows:(string|number[])[]=[]
  let run=''
  for(const row of poses){
    const [i,x,y,z,yaw,speed]=row,old=previous[i],dx=x-old[0],dy=y-old[1],dz=z-old[2]
    if(Math.max(Math.abs(dx),Math.abs(dy),Math.abs(dz),Math.abs(yaw))>=half||speed<0||speed>30000){
      if(run){rows.push(run);run=''}
      rows.push(row)
    }else if(dy||speed>=36**2){
      run+='y'+i.toString(36)+signed(dx)+signed(dy)+signed(dz)+signed(yaw)+speed.toString(36).padStart(3,'0')
    }else{
      const digits=Math.max(Math.abs(dx),Math.abs(dz))<short?2:3
      run+=(digits===2?i:i+16).toString(36)+signed(dx,digits)+signed(dz,digits)+signed(yaw)+speed.toString(36).padStart(2,'0')
    }
  }
  if(run)rows.push(run)
  return rows
}
function unpackMotion(actors:RoomActor[],rows:unknown[]){
  const poses:unknown[]=[]
  for(const row of rows){
    if(typeof row!=='string'){poses.push(row);continue}
    if(!row.length||row.length>17*actors.length||/[^0-9a-z]/.test(row))return
    for(let k=0;k<row.length;){
      const high=row[k]==='y'
      if(high)k++
      const slot=parseInt(row[k++],36),i=slot%16,a=actors[i],digits=high||slot>=16?3:2
      const end=k+digits*2+(high?9:5)
      if(slot>=(high?16:32)||!a||end>row.length||poses.length>=actors.length)return
      const dx=read(row,k,digits),dy=high?read(row,k+3):0
      const dz=read(row,k+digits+(high?3:0),digits),yawAt=end-(high?6:5)
      poses.push([i,Math.round(a.p[0]*1000)+dx,Math.round(a.p[1]*1000)+dy,Math.round(a.p[2]*1000)+dz,
        read(row,yawAt),parseInt(row.slice(yawAt+3,end),36)])
      k=end
    }
  }
  return poses
}

/** A short relative row for the ball or a moving chassis. If a component
 * wraps, teleports or changes shape, the caller keeps the absolute row. */
export function packOffsets(row:number[],previous:number[]){
  if(row.length!==previous.length)return
  let out=''
  for(let i=0;i<row.length;i++){
    const delta=row[i]-previous[i]
    if(Math.abs(delta)>=half)return
    out+=signed(delta)
  }
  return out
}
function unpackOffsets(previous:number[],code:unknown){
  if(typeof code!=='string'||code.length!==previous.length*3||/[^0-9a-z]/.test(code))return
  return previous.map((n,i)=>n+read(code,i*3))
}

const mm=(n:number)=>Math.round(n*1000)
export function vehicleMotion(v:VehiclePose) {
  return [...v.p.map(mm),mm(v.yaw),mm(v.pitch),mm(v.roll),Math.round(v.speed*100),
    mm(v.steer),mm(v.travel),...(v.crank===undefined?[]:[mm(v.crank)])]
}

// Same motion row in both directions. The caller supplies the established
// identity: upstream this is only the vehicle id and optional cart flag.
export function withVehicleMotion<T extends Pick<VehiclePose,'id'|'cart'>>(base:T,row:unknown){
  if(!Array.isArray(row)||(row.length!==9&&row.length!==10)||!row.every(Number.isSafeInteger))return
  const [x,y,z,yaw,pitch,roll,speed,steer,travel,crank]=row
  if(Math.max(Math.abs(x),Math.abs(y),Math.abs(z))>5000000||
    Math.max(Math.abs(yaw),Math.abs(pitch),Math.abs(roll),Math.abs(crank??0))>3143||
    Math.abs(speed)>30000||Math.abs(steer)>2000||Math.abs(travel)>10000000)return
  const v:T&VehiclePose={...base,p:[unmm(x),unmm(y),unmm(z)] as Vec,yaw:unmm(yaw),
    pitch:unmm(pitch),roll:unmm(roll),speed:speed/100,steer:unmm(steer),travel:unmm(travel)}
  if(crank===undefined)delete v.crank
  else v.crank=unmm(crank)
  return v
}
function vehicleChanges(base:RoomVehicle[]|undefined,rows:unknown[]):RoomVehicle[]|undefined {
  // Changes of driver, vehicle or seat layout replace this small roster.
  // validFrame verifies complete rows together with the actor list.
  if(!rows.length||!Array.isArray(rows[0]))return rows as RoomVehicle[]
  if(!base||rows.length>base.length)return
  const vehicles=base.slice()
  let last=-1
  for(const row of rows){
    if(!Array.isArray(row))return
    const i=row[0]
    if(!Number.isInteger(i)||i<=last||i>=vehicles.length)return
    const state=row.length===2?unpackOffsets(vehicleMotion(base[i]),row[1]):row.slice(1)
    const v=withVehicleMotion(base[i],state)
    if(!v)return
    last=i
    vehicles[i]=v
  }
  return vehicles
}

/** Caller still validates the complete result with validFrame. Do not patch
 * incoming field names or mutate frames retained by the interpolator. */
export function expandDelta(base:RoomFrame|undefined, msg:unknown):RoomFrame|undefined {
  if (!base || !Array.isArray(msg)) return
  const packed = msg[0] === 'm'
  const court = packed || msg[0] === 'a'
  if ((court ? msg.length !== 6 : msg.length !== 5 || msg[0] !== 'd') ||
      msg[1] !== base.tick || !Number.isSafeInteger(msg[2]) || msg[2] <= base.tick) return
  const [,,tick, rows, changes] = msg
  if (!Array.isArray(rows) || rows.length > base.actors.length ||
      !Array.isArray(changes) || changes.length > fields.length) return
  const poses=packed?unpackMotion(base.actors,rows):rows
  if(!poses)return
  const actors = base.actors.slice()
  let last = -1
  for (const row of poses) {
    if (!Array.isArray(row) || row.length !== 6 || !row.every(Number.isSafeInteger)) return
    const [i,x,y,z,yaw,speed] = row
    if (i <= last || i >= actors.length || ![x,y,z].every(bounded) || Math.abs(yaw)>1e9 || speed < 0 || speed>30000) return
    last = i
    actors[i] = {...actors[i], p:[unmm(x),unmm(y),unmm(z)], yaw:unmm(yaw), speed:speed/100}
  }
  if (court) {
    const gesturesInFrame = msg[5]
    if (!Array.isArray(gesturesInFrame) || gesturesInFrame.length > actors.length) return
    last = -1
    for (const row of gesturesInFrame) {
      if (!Array.isArray(row) || row.length !== 3) return
      const [i,action,id] = row
      if (!Number.isInteger(i) || i <= last || i >= actors.length ||
          (action !== null && !gestures.has(action)) ||
          (id !== null && (!Number.isSafeInteger(id) || id < 0))) return
      last = i
      const a = actors[i] = {...actors[i]}
      if (action === null) delete a.action
      else a.action = action
      if (id === null) delete a.actionId
      else a.actionId = id
    }
  }
  const frame = {...base, tick, actors}
  last = -1
  for (const row of changes) {
    if (!Array.isArray(row) || row.length !== 2 || !Number.isInteger(row[0])) return
    const [i,v] = row
    if (i <= last || i >= fields.length) return
    last = i
    const k = fields[i]
    if((k==='vehicles'||k==='bins')&&!packed)return
    if (court && k === 'events') {
      // The same ordered baseline as the poses. Retain a suffix of the old
      // event queue and append only events created since the last publish.
      if (!Array.isArray(v) || !Number.isInteger(v[0]) || v[0] < 0 || v[0] > base.events.length ||
          base.events.length - v[0] + v.length - 1 > 12) return
      frame.events = base.events.slice(v[0]).concat(v.slice(1))
    } else if (k === 'game' && Array.isArray(v)) {
      if (!base.game||!Number.isFinite(v[0]))return
      const state=packed&&v.length===2
        ?unpackOffsets([...base.game.ball,...base.game.velocity].map(mm),v[1]):v.slice(1)
      if(!state||state.length!==6||!state.every(bounded))return
      frame.game = {...base.game, time:v[0], ball:state.slice(0,3).map(unmm) as Vec, velocity:state.slice(3).map(unmm) as Vec}
    } else if (k==='bins'&&Array.isArray(v)){
      if(!Array.isArray(v[0]))frame.bins=v
      else{
        if(!base.bins||v.length>base.bins.length)return
        frame.bins=base.bins.slice()
        let prior=-1
        for(const change of v){
          if(!Array.isArray(change)||change.length!==2)return
          const [n,code]=change
          if(!Number.isInteger(n)||n<=prior||n>=base.bins.length)return
          const b=base.bins[n],pose=unpackOffsets(b.pose,code)
          if(!pose||pose[0]!==b.pose[0]||pose[8]!==b.pose[8])return
          frame.bins[n]={...b,pose:pose as BinSample};prior=n
        }
      }
    } else if (k==='vehicles'&&Array.isArray(v)){
      const vehicles=vehicleChanges(base.vehicles,v)
      if(!vehicles)return
      frame.vehicles=vehicles
    } else if (v === null) {
      if (k === 'events') return
      delete frame[k]
    } else {
      if (k==='vehicles'||k==='bins'||(k === 'host' ? typeof v !== 'string' : k === 'events' || k === 'missing' ?
          !Array.isArray(v) : typeof v !== 'object' || Array.isArray(v))) return
      Object.assign(frame,{[k]:v})
    }
  }
  return frame
}
