// SPDX-License-Identifier: MIT
import type {Portrait} from '../../content/portrait'
import type {Cage} from './cage'
import type {NeckRing} from './join'
import {unpackHead,type HeadParts,type HeadWire} from './shapesWire'
declare const __PORTRAIT_WORKER__:string
const builtin=typeof __PORTRAIT_WORKER__==='string'?__PORTRAIT_WORKER__:''

export type PortraitRequest={done:boolean;parts?:HeadParts;cancel:()=>void}
type Job=PortraitRequest&{portrait:Portrait;fine:boolean;cancelled:boolean;ring?:NeckRing}

/** At most one preparation in flight. Leave fitting, material/shader setup
 * and skeleton binding on the render thread. A missing or failed worker
 * falls back to the exact same synchronous sculptor even in an offline file. */
export class ShapeQueue{
  private worker?:Worker
  private current?:Job
  private pending:Job[]=[]
  private timeout?:ReturnType<typeof setTimeout>
  private stopped=false
  constructor(private cage?:Cage,private script=builtin){}
  private start(){
    if(!this.cage||!this.script||typeof Worker==='undefined'||typeof URL.createObjectURL!=='function')return
    const url=URL.createObjectURL(new Blob([this.script],{type:'text/javascript'}))
    try{
      const worker=this.worker=new Worker(url)
      worker.onmessage=({data}:MessageEvent<HeadWire>)=>{
        const job=this.current
        if(!job||this.stopped)return
        clearTimeout(this.timeout)
        try{
          if(!job.cancelled)job.parts=unpackHead(data)
          job.done=true
          this.current=undefined
          this.next()
        }catch{this.dispose()}
      }
      worker.onerror=event=>{event.preventDefault();this.dispose()}
      worker.onmessageerror=()=>this.dispose()
      // The albedo atlas is only used by the material on the main thread.
      worker.postMessage({cage:{...this.cage,brush:undefined}})
      return worker
    }finally{URL.revokeObjectURL(url)}
  }
  private next(){
    if(this.current||!this.worker||this.stopped)return
    const job=this.current=this.pending.shift()
    if(!job)return
    this.timeout=setTimeout(()=>this.dispose(),3500)
    this.worker.postMessage({portrait:job.portrait,fine:job.fine,ring:job.ring})
  }
  request(portrait:Portrait,fine:boolean,ring?:NeckRing):PortraitRequest|undefined{
    if(this.stopped)return
    try{
      if(!this.worker&&!this.start())return
      const job:Job={portrait,fine,ring,done:false,cancelled:false,cancel:()=>{
        job.cancelled=job.done=true
        job.parts=undefined
        const index=this.pending.indexOf(job)
        if(index>=0)this.pending.splice(index,1)
      }}
      this.pending.push(job)
      this.next()
      return job
    }catch{this.dispose();return}
  }
  dispose(){
    if(this.stopped)return
    this.stopped=true
    clearTimeout(this.timeout)
    this.worker?.terminate();this.worker=undefined
    if(this.current)this.current.done=true
    this.current=undefined
    for(const job of this.pending)job.done=true
    this.pending.length=0
  }
}
