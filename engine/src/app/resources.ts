// SPDX-License-Identifier: MIT
// A resource is identified by the content advertised by this page. The HTTP
// cache owns completed requests. Only in-flight decoding is shared here.
import {WorkQueue} from './work'
import {decodeBase64} from './base64'
import {eligible,type ContactTransfer,type Decode} from './contactTransport'
import {exactStream,byteReader} from './byteStream'

export type Fingerprint={bytes:number;sha256:string}
type Host={
  packed?:Record<string,unknown>
  payload?:(id:string)=>string|null
  complete?:(path:string)=>void
  request?:typeof fetch
  transfers?:ContactTransfer
  available?:Promise<boolean>
  decodeTransfer?:Decode
  sitePaths?:ReadonlySet<string>
  inflateSite?:(path:string,payload:Blob,signal:AbortSignal)=>Promise<ArrayBuffer|undefined>|undefined
}
const hex=(n:number)=>n.toString(16).padStart(2,'0')

// WebCrypto is unavailable when a phone opens an HTTP LAN preview. Keep the
// same SHA-256 contract there, processing full blocks without cloning the file.
const round=new Uint32Array([
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
])
const rotr=(v:number,r:number)=>(v>>>r)|(v<<(32-r))
function* digest(input:ArrayBuffer){
  const h=new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19])
  const w=new Uint32Array(64)
  function block(data:DataView,pos:number){
    for(let i=0;i<16;i++)w[i]=data.getUint32(pos+4*i)
    for(let i=16;i<64;i++){
      const u=w[i-15],v=w[i-2]
      w[i]=w[i-16]+(rotr(u,7)^rotr(u,18)^u>>>3)+w[i-7]+(rotr(v,17)^rotr(v,19)^v>>>10)
    }
    let a=h[0],b=h[1],c=h[2],d=h[3],e=h[4],f=h[5],g=h[6],last=h[7]
    for(let i=0;i<64;i++){
      const one=last+(rotr(e,6)^rotr(e,11)^rotr(e,25))+((e&f)^(~e&g))+round[i]+w[i]
      const two=(rotr(a,2)^rotr(a,13)^rotr(a,22))+((a&b)^(a&c)^(b&c))
      last=g;g=f;f=e;e=d+one|0;d=c;c=b;b=a;a=one+two|0
    }
    h[0]+=a;h[1]+=b;h[2]+=c;h[3]+=d;h[4]+=e;h[5]+=f;h[6]+=g;h[7]+=last
  }
  const data=new DataView(input),n=input.byteLength,r=n%64
  for(let i=0;i<n-r;i+=64){
    block(data,i)
    if((i&65535)===65472)yield
  }
  const tail=new Uint8Array(r<56?64:128),view=new DataView(tail.buffer)
  tail.set(new Uint8Array(input,n-r));tail[r]=128
  view.setUint32(tail.length-8,Math.floor(n/0x20000000))
  view.setUint32(tail.length-4,n*8)
  for(let i=0;i<tail.length;i+=64)block(view,i)
  return Array.from(h,v=>v.toString(16).padStart(8,'0')).join('')
}
export function portableSHA256(input:ArrayBuffer){
  const hash=digest(input)
  for(;;){
    const step=hash.next()
    if(step.done)return step.value
  }
}
export async function checksum(bytes:ArrayBuffer,jobs:WorkQueue,signal:AbortSignal){
  const subtle=globalThis.crypto?.subtle
  if(!subtle)return jobs.run(digest(bytes),signal)
  return Array.from(new Uint8Array(await subtle.digest('SHA-256',bytes)),hex).join('')
}

type Load={controller:AbortController;result:Promise<ArrayBuffer>;readers:number;shared:boolean}
export class ResourceError extends Error{
  constructor(message:string,readonly path:string,readonly permanent=false,readonly status?:number){super(message)}
}
export function createResources(files:Record<string,Fingerprint>,host:Host={}){
  const inventory=new Map<string,Fingerprint>()
  const active=new Map<string,Load>()
  const jobs=new WorkQueue(2),{turn,inflate}=byteReader()
  const stats={started:0,completed:0,joined:0,cancelled:0,failed:0,retries:0,attempts:0,peakActive:0,
    alternate:0,alternateFallbacks:0,avoidedBytes:0,
    readBytes:0,verifiedBytes:0,decodedBytes:0,compressedInUse:0,peakCompressed:0,
    readMs:0,verifyMs:0,inflateMs:0}
  let lastFailure:{path:string;message:string}|undefined
  function declare(path:string,value:Fingerprint){
    const existing=inventory.get(path)
    if(!/^[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*$/.test(path)||path.split('/').some(s=>s==='.'||s==='..')||
      !value||!Number.isSafeInteger(value.bytes)||value.bytes<1||!/^([a-f0-9]{16}|[a-f0-9]{64})$/.test(value.sha256)||
      existing&&(existing.sha256!==value.sha256||existing.bytes!==value.bytes))throw Error('资源目录不一致 · '+path)
    inventory.set(path,{bytes:value.bytes,sha256:value.sha256})
  }
  for(const [path,ref] of Object.entries(files))declare(path,ref)
  function local(path:string){
    const value=host.packed![path]
    if(value&&typeof value==='object')return new TextEncoder().encode(JSON.stringify(value)).buffer
    const text=typeof value==='string'&&value.startsWith('#')?host.payload?.(value.slice(1)):value
    if(typeof text!=='string'||!text.length)throw Error('单文件缺少资源')
    return decodeBase64(text).buffer
  }
  async function network(path:string,retry:boolean,signal:AbortSignal,limit?:number){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),30000)
    const stop=()=>controller.abort()
    signal.addEventListener('abort',stop,{once:true})
    try{
      const response=await (host.request??fetch)('./'+path,{cache:retry?'reload':'default',signal:controller.signal})
      if(!response.ok){
        void response.body?.cancel().catch(()=>{})
        throw new ResourceError('下载失败 HTTP '+response.status,path,response.status===404||response.status===410,response.status)
      }
      if(limit!==undefined){
        if(!response.body)throw Error('Missing payload')
        return (await exactStream(response.body,limit)).buffer
      }
      return await response.arrayBuffer()
    }finally{
      signal.removeEventListener('abort',stop)
      clearTimeout(timer)
    }
  }
  async function load(path:string,signal:AbortSignal){
    const ref=inventory.get(path)
    if(!ref)throw new ResourceError('资源未登记 · '+path,path,true)
    // Try a smaller physical representation ahead of the canonical
    // download, without spending its retry. Shared reads, cancellation
    // and completion remain keyed by the original logical path.
    const candidate=!host.packed&&host.decodeTransfer&&host.transfers?.[path]
    const usable=candidate&&eligible(ref,candidate,inventory.get(candidate.path))&&
      (!host.available||await host.available.catch(()=>false))
    for(let attempt=usable?-1:0;;attempt++){
      const transfer=attempt<0&&candidate
      const key=transfer?transfer.path:path
      const selected=transfer?inventory.get(key)!:ref
      let retained=0
      try{
        if(host.packed){
          for(let wait=turn(signal);wait;wait=turn(signal))await wait
        }else signal.throwIfAborted()
        stats.attempts++
        const start=performance.now()
        const data=host.packed?local(path):await network(key,attempt===1,signal,transfer?selected.bytes:undefined)
        const fetched=performance.now()
        stats.readMs+=fetched-start
        retained=data.byteLength
        stats.readBytes+=retained
        stats.compressedInUse+=retained
        stats.peakCompressed=Math.max(stats.peakCompressed,stats.compressedInUse)
        signal.throwIfAborted()
        const valid=data.byteLength===selected.bytes&&(await checksum(data,jobs,signal)).startsWith(selected.sha256)
        const checked=performance.now()
        stats.verifyMs+=checked-fetched
        signal.throwIfAborted()
        if(!valid){
          // Two short responses must not blacklist a region after reconnect.
          const partial=!host.packed&&data.byteLength<selected.bytes
          throw new ResourceError(partial?'资源下载不完整':'资源校验失败',path,!partial)
        }
        stats.verifiedBytes+=data.byteLength
        if(transfer){
          const raw=await host.decodeTransfer!(data,transfer,signal)
          const decoded=performance.now()
          stats.inflateMs+=decoded-checked
          signal.throwIfAborted()
          if(raw.byteLength!==transfer.raw.bytes||await checksum(raw,jobs,signal)!==transfer.raw.sha256)
            throw new ResourceError('还原数据与原件不符',path,true)
          stats.verifyMs+=performance.now()-decoded
          signal.throwIfAborted()
          stats.alternate++
          stats.avoidedBytes+=ref.bytes-selected.bytes
          return raw
        }
        if(!path.endsWith('.gz'))return data
        const background=host.inflateSite&&(!host.sitePaths||host.sitePaths.has(path))?
          host.inflateSite(path,new Blob([data]),signal):undefined
        const site=background&&await background
        signal.throwIfAborted()
        const out=site??await inflate(data,signal)
        stats.inflateMs+=performance.now()-checked
        signal.throwIfAborted()
        return out
      }catch(error){
        if(signal.aborted)throw signal.reason
        if(transfer){stats.alternateFallbacks++;continue}
        if(host.packed||attempt===1){
          const reason=error instanceof Error?error.message:'资源不可读'
          throw new ResourceError(reason+' · '+path+(host.packed?'':' · 已重试一次'),path,
            !!host.packed||error instanceof ResourceError&&error.permanent,
            !host.packed&&error instanceof ResourceError?error.status:undefined)
        }
        stats.retries++
      }finally{stats.compressedInUse-=retained}
    }
  }
  /** Abandon only this reader. Cancellation reaches the fetch/decompressor
   * only when the last consumer has left. A shared read without a signal
   * keeps its Promise identity and survives every optional reader leaving. */
  function read(path:string,signal?:AbortSignal){
    if(signal?.aborted)return Promise.reject<ArrayBuffer>(signal.reason)
    let job=active.get(path)
    if(!job){
      stats.started++
      const controller=new AbortController()
      const result=load(path,controller.signal).then(data=>{
        stats.decodedBytes+=data.byteLength;stats.completed++
        host.complete?.(path)
        return data
      },e=>{
        if(controller.signal.aborted)stats.cancelled++
        else{stats.failed++;lastFailure={path,message:String(e)}}
        throw e
      }).finally(()=>{
        if(active.get(path)?.controller===controller)active.delete(path)
      })
      job={controller,result,readers:0,shared:false}
      active.set(path,job)
      stats.peakActive=Math.max(stats.peakActive,active.size)
    }else stats.joined++
    if(!signal){job.shared=true;return job.result}
    const owned=job
    owned.readers++
    return new Promise<ArrayBuffer>((resolve,reject)=>{
      const stop=()=>{
        if(--owned.readers===0&&!owned.shared&&active.get(path)===owned){
          active.delete(path)
          owned.controller.abort()
        }
        reject(signal.reason)
      }
      signal.addEventListener('abort',stop,{once:true})
      owned.result.then(value=>{
        signal.removeEventListener('abort',stop)
        resolve(value)
      },e=>{
        signal.removeEventListener('abort',stop)
        reject(e)
      })
    })
  }
  return {read,declare,get metrics(){
    return {...stats,declared:inventory.size,active:active.size,packed:!!host.packed,
      lastFailure:lastFailure&&{...lastFailure},fallback:jobs.metrics}
  }}
}
