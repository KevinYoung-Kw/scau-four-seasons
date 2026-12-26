// SPDX-License-Identifier: MIT
import {existsSync,readFileSync,renameSync,writeFileSync} from 'node:fs'
import {isAbsolute} from 'node:path'

export type Limits = {
  seatsPerRoom?:number
  kbps?:number
  dailyMiB?:number
  budgetFile?:string
  compactOnly?:boolean
}
function limit(value:string|undefined, label:string, max:number, min=1) {
  if (value === undefined) return
  if (!/^\d+$/.test(value) || Number(value) > max || Number(value) < min) throw Error('Invalid ' + label)
  return Number(value)
}
export function serviceLimits(env:NodeJS.ProcessEnv) {
  const maxRooms=limit(env.ROOM_MAX_ROOMS,'ROOM_MAX_ROOMS',128)
  const seatsPerRoom=limit(env.ROOM_SEATS,'ROOM_SEATS',6,2)
  const kbps=limit(env.ROOM_KBPS,'ROOM_KBPS',100000,128)
  const dailyMiB=limit(env.ROOM_DAILY_MIB,'ROOM_DAILY_MIB',1024*1024)
  const budgetFile=env.ROOM_BUDGET_FILE
  if (budgetFile !== undefined && (!isAbsolute(budgetFile) || !dailyMiB)) throw Error('Invalid ROOM_BUDGET_FILE')
  if (env.ROOM_COMPACT_ONLY !== undefined && !['0','1'].includes(env.ROOM_COMPACT_ONLY)) throw Error('Invalid ROOM_COMPACT_ONLY')
  return {...(maxRooms && {maxRooms}), ...(seatsPerRoom && {seatsPerRoom}), ...(kbps && {kbps}), ...(dailyMiB && {dailyMiB}),
    ...(budgetFile && {budgetFile}), ...(env.ROOM_COMPACT_ONLY === '1' && {compactOnly:true})}
}

/** Account application traffic only. Reserve 1 MiB before use, so even a
 * crash or repeated restart cannot reset the allowance. No user identifiers. */
export class Traffic {
  private rate:number
  private credit:number
  private capacity:number
  private ceiling:number
  private spent=0
  private reserved=0
  private today:number
  private last:number
  private file?:string
  private faulty=false
  constructor(limits:Limits, now=performance.now(), day=Date.now()) {
    this.rate=limits.kbps ? limits.kbps/8 : Infinity // bytes/ms
    this.credit=this.capacity=Math.max(32*1024,this.rate*250)
    this.ceiling=limits.dailyMiB ? limits.dailyMiB*1048576 : Infinity
    this.file=limits.budgetFile
    this.today=Math.floor(day/86400000)
    this.last=now
    if(this.file && existsSync(this.file)){
      const data=JSON.parse(readFileSync(this.file,'utf8'))
      if(!Number.isSafeInteger(data?.day)||!Number.isSafeInteger(data?.bytes)||data.bytes<0)
        throw Error('Invalid traffic checkpoint')
      if(data.day>=this.today){
        this.today=data.day
        this.spent=this.reserved=data.bytes
      }
    }
  }
  exhausted(day=Date.now()){
    const current=Math.floor(day/86400000)
    if(current>this.today){ this.today=current;this.spent=this.reserved=0 }
    return this.faulty || this.spent>=this.ceiling
  }
  take(bytes:number,now=performance.now(),day=Date.now()){
    if(this.exhausted(day))return false
    if(bytes>this.ceiling-this.spent){this.spent=this.ceiling;return false}
    if (this.rate !== Infinity) this.credit=Math.min(this.capacity,this.credit+Math.max(0,now-this.last)*this.rate)
    this.last=now
    // A complete six-player keyframe can exceed one bucket. Let one
    // through only at full credit and charge the debt before further sends.
    if(bytes>this.credit&&this.credit<this.capacity)return false
    if(this.file && this.spent+bytes>this.reserved){
      this.reserved=Math.min(this.ceiling,Math.ceil((this.spent+bytes)/1048576)*1048576)
      try{
        writeFileSync(this.file+'.new',JSON.stringify({day:this.today,bytes:this.reserved}),{mode:0o600,flush:true})
        renameSync(this.file+'.new',this.file)
      }catch{
        this.faulty=true
        console.error('Room traffic accounting unavailable')
        return false
      }
    }
    this.credit-=bytes
    this.spent+=bytes
    return true
  }
  // Leave room for welcomes, discovery and handoffs. Pace large rooms by
  // actual fan-out rather than penalizing everyone with a fixed low tick rate.
  interval(bytes:number,rooms:number){ return bytes*rooms/(this.rate*0.86) }
}
export const charge = (text:string) => Buffer.byteLength(text)+48
