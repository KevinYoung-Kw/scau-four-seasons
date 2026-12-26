// SPDX-License-Identifier: MIT
// Built-in worker code only. A verified gzip Blob crosses the boundary by
// reference. Transfer its result back once, without a second expanded copy.
const script=`
self.onmessage=async event=>{
  try{
    const stream=event.data.stream().pipeThrough(new DecompressionStream('gzip'))
    const bytes=await new Response(stream).arrayBuffer()
    self.postMessage(bytes,[bytes])
  }catch{self.postMessage(null)}
}
`

// Check before allocating a Blob for small regional models.
export function canInflateSite(bytes:number){
  return bytes>=1048576&&typeof Worker!=='undefined'&&typeof URL.createObjectURL==='function'
}

/** Browser policies and file:// hosts may forbid workers. Keep the verified
 * compressed source available for the normal path, including on timeout. */
export function siteInflate(payload:Blob,signal:AbortSignal){
  if(!canInflateSite(payload.size))return
  return new Promise<ArrayBuffer|undefined>((resolve,reject)=>{
    signal.throwIfAborted()
    let worker:Worker|undefined,url:string|undefined
    const done=(value?:ArrayBuffer)=>{
      clearTimeout(timer)
      signal.removeEventListener('abort',abort)
      worker?.terminate()
      if(url)URL.revokeObjectURL(url)
      if(signal.aborted)reject(signal.reason)
      else resolve(value)
    }
    const abort=()=>done()
    const timer=setTimeout(abort,8000)
    signal.addEventListener('abort',abort,{once:true})
    try{
      url=URL.createObjectURL(new Blob([script],{type:'text/javascript'}))
      worker=new Worker(url,{name:'wushan-building'})
      worker.onmessage=({data})=>done(data instanceof ArrayBuffer?data:undefined)
      worker.onerror=event=>{event.preventDefault();done()}
      worker.onmessageerror=abort
      worker.postMessage(payload)
    }catch{done()}
  })
}
