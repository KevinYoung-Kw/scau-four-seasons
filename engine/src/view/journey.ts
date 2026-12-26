// SPDX-License-Identifier: MIT
import type {Vec} from '../content/schema'
import {dist} from '../kernel/math'

/** Retain the last complete image during a discontinuous move. The
 * destination owns the promise, so a slow, abandoned trip cannot uncover
 * a newer one. Normal walking, driving and swinging never wait for this. */
export class Journey{
  private previous?:Vec
  private current?:{done:boolean;started:number;cover:AbortController}
  private state={waits:0,completed:0,timeouts:0,failures:0,abandoned:0,lastMs:0}
  constructor(private now=()=>performance.now(),private timeout=2500){}
  get waiting(){return !!this.current&&!this.current.done&&this.now()-this.current.started<this.timeout}
  get pending(){return !!this.current}
  get metrics(){return {...this.state,pending:this.pending}}
  sample(point:Vec,prepare:(p:Vec,cover:AbortSignal)=>Promise<unknown>|undefined){
    if(!this.previous){this.previous=[...point];return false}
    const moved=dist(this.previous,point)>16||Math.abs(this.previous[1]-point[1])>5.5
    for(let axis=0;axis<3;axis++)this.previous[axis]=point[axis]
    if(moved){
      if(this.current){this.current.cover.abort();this.state.abandoned++;this.current=undefined}
      const cover=new AbortController()
      const job=prepare(point,cover.signal)
      if(job){
        const entry=this.current={done:false as boolean,started:this.now(),cover}
        this.state.waits++
        job.then(()=>{entry.done=true},()=>{
          if(this.current===entry)this.state.failures++
          entry.done=true
        })
      }
    }
    if(this.waiting)return true
    if(this.current){
      if(this.current.done)this.state.completed++
      else{this.current.cover.abort();this.state.timeouts++}
      this.state.lastMs=this.now()-this.current.started
      this.current=undefined
    }
    return false
  }
}
