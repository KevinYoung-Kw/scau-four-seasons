// SPDX-License-Identifier: MIT
import type {Shape,BinTable} from './triangleBins'
declare const __PARTITION_WORKER__:string

const builtin=typeof __PARTITION_WORKER__==='string'?__PARTITION_WORKER__:''
const chunkBytes=3*1024*1024

// At most one batch of transient vertex/index copies in flight. Only copy
// the attribute ranges, never detach a resident GLB or its shared buffers.
// A blocked or unsupported worker just leaves the work to Partitions.stage.
export function backgroundBins<T>(items:T[],shape:(mesh:T)=>Shape,signal:AbortSignal,script=builtin){
  signal.throwIfAborted()
  if(!items.length||!script||typeof Worker==='undefined'||typeof URL.createObjectURL!=='function')return
  return new Promise<Map<T,BinTable>|undefined>((resolve,reject)=>{
    const result=new Map<T,BinTable>()
    let worker:Worker|undefined,url:string|undefined,first=0,end=0,closed=false
    const stop=()=>{
      if(closed)return
      closed=true
      clearTimeout(timer)
      signal.removeEventListener('abort',stop)
      worker?.terminate()
      if(url)URL.revokeObjectURL(url)
      if(signal.aborted)reject(signal.reason)
      else resolve(result.size?result:undefined)
    }
    const timer=setTimeout(stop,5000)
    function next(){
      const batch:Shape[]=[]
      let bytes=0
      while(end<items.length&&bytes<chunkBytes){
        const input=shape(items[end++])
        const positions=input.positions.slice(),index=input.index.slice()
        bytes+=positions.byteLength+index.byteLength
        batch.push({...input,positions,index})
      }
      worker!.postMessage(batch,batch.flatMap(({positions,index})=>[positions.buffer,index.buffer]))
    }
    try{
      signal.addEventListener('abort',stop,{once:true})
      url=URL.createObjectURL(new Blob([script],{type:'text/javascript'}))
      worker=new Worker(url,{name:'wushan-partitions'})
      worker.onerror=event=>{event.preventDefault();stop()}
      worker.onmessageerror=stop
      worker.onmessage=({data}:MessageEvent<BinTable[]>)=>{
        if(closed)return
        if(!Array.isArray(data)||data.length!==end-first)return stop()
        for(const table of data)result.set(items[first++],table)
        if(first===items.length)stop()
        else try{next()}catch{stop()}
      }
      next()
    }catch{stop()}
  })
}
