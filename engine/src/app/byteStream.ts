// SPDX-License-Identifier: MIT
const maxBuffer=32*1024*1024
class OverlongStream extends Error{}

// The trusted directory supplies the limit. Never size buffers from network
// headers or let an overlong decoder stream materialise a larger file.
export async function exactStream(stream:ReadableStream<Uint8Array>,length:number){
  if(!Number.isSafeInteger(length)||length<=0||length>maxBuffer)throw Error('Invalid stream budget')
  const reader=stream.getReader(),out=new Uint8Array(length)
  let offset=0
  try{
    for(;;){
      const step=await reader.read()
      if(step.done)break
      if(offset+step.value.length>length)throw new OverlongStream('Overlong stream')
      out.set(step.value,offset)
      offset+=step.value.length
    }
    if(offset!==length)throw Error('Incomplete stream')
    return out
  }catch(error){
    void reader.cancel().catch(()=>{})
    throw error
  }finally{reader.releaseLock()}
}

// Inline reads and gzip streams share one time budget per loader. A microtask or a
// high-priority scheduler continuation can still starve paint during a burst.
export function byteReader(){
  const sliced=typeof window!=='undefined'&&typeof MessageChannel!=='undefined'
  let deadline=0
  let pause:Promise<void>|undefined
  function yieldForPaint(){
    return new Promise<void>(resolve=>{
      const channel=new MessageChannel()
      channel.port1.onmessage=()=>{
        channel.port1.close();channel.port2.close()
        pause=undefined
        resolve()
      }
      channel.port2.postMessage(0)
    })
  }
  function turn(signal:AbortSignal){
    signal.throwIfAborted()
    if(!sliced)return
    const now=performance.now()
    if(!pause){
      deadline=now+4
      pause=yieldForPaint()
    }
    if(now>=deadline)return pause
  }
  // Only accept bytes already verified against the page's directory.
  async function inflate(data:ArrayBuffer,signal:AbortSignal){
    function expand(){
      let offset=0
      const input=new ReadableStream<Uint8Array<ArrayBuffer>>({
        async pull(controller){
          for(let wait=turn(signal);wait;wait=turn(signal))await wait
          const count=Math.min(32768,data.byteLength-offset)
          controller.enqueue(new Uint8Array(data,offset,count))
          offset+=count
          if(offset===data.byteLength)controller.close()
        }
      },{highWaterMark:0})
      return input.pipeThrough(new DecompressionStream('gzip'),{signal})
    }
    // ISIZE is a hint, never a substitute for reading through EOF (CRC).
    // Native decoders that accept concatenated members may exceed the
    // last member's size. Keep their original path, also for large files.
    const size=data.byteLength>=18?new DataView(data).getUint32(data.byteLength-4,true):0
    if(size>0&&size<=maxBuffer){
      try{return (await exactStream(expand(),size)).buffer}
      catch(error){
        if(!(error instanceof OverlongStream))throw error
        signal.throwIfAborted()
      }
    }
    return new Response(expand()).arrayBuffer()
  }
  return {turn,inflate}
}
