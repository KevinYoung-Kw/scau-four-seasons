// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {gzipSync} from 'node:zlib'
import {createResources,ResourceError} from '../src/app/resources'

const page='campus/pages/test.gz',site='models/site.glb.gz'
const raw=Uint8Array.from({length:257113},(_,i)=>Math.imul(i,i^4373)>>>10)
const gzip=gzipSync(raw,{level:0})
const fp=(b:Uint8Array)=>({bytes:b.byteLength,sha256:createHash('sha256').update(b).digest('hex')})
const ref=fp(gzip)

test('A truncated HTTP body survives one reload and remains eligible for region recovery',async()=>{
  const caches:unknown[]=[],completed:string[]=[]
  const r=createResources({[page]:ref},{
    request:async(_,options)=>{
      caches.push(options?.cache)
      return new Response(Uint8Array.from(caches.length<=2?gzip.subarray(0,-9):gzip))
    },
    complete:path=>completed.push(path)
  })
  const first=r.read(page)
  assert.equal(first,r.read(page))
  await assert.rejects(first,e=>e instanceof ResourceError&&!e.permanent&&e.path===page&&e.message.includes('已重试一次'))
  assert.equal(r.metrics.verifiedBytes+r.metrics.compressedInUse+r.metrics.active,0)
  assert.deepEqual(completed,[])
  assert.deepEqual(new Uint8Array(await r.read(page)),raw)
  assert.deepEqual(caches,['default','reload','default'])
  assert.deepEqual(completed,[page])
  assert.equal(r.metrics.retries,1)
  assert.equal(r.metrics.verifiedBytes,gzip.length)
  assert.equal(r.metrics.decodedBytes,raw.length)
})

test('Damaged packed data and full-sized mismatches stay blocked without reaching a site decoder',async()=>{
  const corrupt=Buffer.from(gzip)
  corrupt[100]^=1
  let calls=0,network=0
  for(const [data,offline] of [[gzip.subarray(0,-1),true],[corrupt,false],[Buffer.concat([gzip,Buffer.of(0)]),false]] as const){
    const r=createResources({[site]:ref},{
      packed:offline?{[site]:data.toString('base64')}:undefined,
      request:async()=>{network++;return new Response(Uint8Array.from(data))},
      inflateSite:()=>{calls++;return undefined}
    })
    await assert.rejects(r.read(site),e=>e instanceof ResourceError&&e.permanent&&e.message.includes('校验失败'))
    assert.equal(r.metrics.attempts,offline?1:2)
    assert.equal(r.metrics.active+r.metrics.verifiedBytes+r.metrics.compressedInUse,0)
  }
  assert.equal(calls,0)
  assert.equal(network,4)
})

test('Failed HTTP bodies are abandoned before retry, including permanent misses',async()=>{
  for(const status of [404,410,503]){
    let cancelled=0
    const r=createResources({[page]:ref},{request:async()=>new Response(new ReadableStream({
      cancel(){cancelled++}
    }),{status})})
    await assert.rejects(r.read(page),e=>e instanceof ResourceError&&e.permanent===(status!==503))
    assert.equal(cancelled,2)
    assert.equal(r.metrics.attempts,2)
  }
})

test('Only designated buildings enter a worker. A declined worker and a packed page both keep the original bytes',async()=>{
  const visited:string[]=[]
  const r=createResources({[page]:ref,[site]:ref},{
    packed:{[page]:'#entry',[site]:'#entry'},payload:id=>id==='entry'?gzip.toString('base64'):null,
    sitePaths:new Set([site]),
    inflateSite:async(path,blob)=>{
      visited.push(path)
      assert.deepEqual(Buffer.from(await blob.arrayBuffer()),gzip)
      return undefined
    }
  })
  const result=await Promise.all([r.read(page),r.read(site)])
  for(const decoded of result)assert.deepEqual(new Uint8Array(decoded),raw)
  assert.deepEqual(visited,[site])
  assert.equal(r.metrics.compressedInUse+r.metrics.active,0)
  assert.equal(r.metrics.completed,2)
})

test('Gzip sizing never bypasses CRC, empty payloads or native handling of concatenated members',async()=>{
  const read=(b:Buffer)=>createResources({[page]:fp(b)},{packed:{[page]:b.toString('base64')}}).read(page)
  assert.equal((await read(gzipSync(''))).byteLength,0)
  const corrupt=Buffer.from(gzip)
  corrupt[corrupt.length-8]^=1
  await assert.rejects(read(corrupt),e=>e instanceof ResourceError&&e.permanent)
  const members=Buffer.concat([gzipSync('first'),gzipSync('second')])
  const native=await new Response(new Blob([Uint8Array.from(members)]).stream()
    .pipeThrough(new DecompressionStream('gzip'))).arrayBuffer().catch(()=>undefined)
  if(native)assert.deepEqual(await read(members),native)
  else await assert.rejects(read(members))
})

test('A teleport can cancel a queued packed read before base64 work and reacquire it immediately',async t=>{
  const saved=Object.getOwnPropertyDescriptor(globalThis,'window')
  Object.defineProperty(globalThis,'window',{configurable:true,value:{}})
  let clock=0
  t.mock.method(performance,'now',()=>clock)
  try{
    const payloads:string[]=[]
    const r=createResources({[page]:ref,[site]:ref},{packed:{[page]:'#page',[site]:'#site'},
      payload:id=>{payloads.push(id);return gzip.toString('base64')}})
    const required=r.read(page)
    clock=10
    const stop=new AbortController(),old=r.read(site,stop.signal)
    assert.deepEqual(payloads,['page'])
    stop.abort()
    const fresh=r.read(site)
    await assert.rejects(old,{name:'AbortError'})
    const out=await Promise.all([required,fresh])
    for(const bytes of out)assert.deepEqual(new Uint8Array(bytes),raw)
    assert.deepEqual(payloads,['page','site'])
    assert.equal(r.metrics.cancelled,1)
    assert.equal(r.metrics.completed,2)
    assert.equal(r.metrics.active+r.metrics.compressedInUse+r.metrics.failed+r.metrics.retries,0)
  }finally{
    if(saved)Object.defineProperty(globalThis,'window',saved)
    else Reflect.deleteProperty(globalThis,'window')
  }
})
