// SPDX-License-Identifier: MIT
// Two independent Chromium processes. The only signalling is the two strings
// explicitly carried across by the test. Never print candidates or credentials.
import {launch} from '../chrome.mjs'
import {buildSync} from 'esbuild'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync,mkdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {gzipSync} from 'node:zlib'

const code=buildSync({entryPoints:['src/app/peer.ts'],bundle:true,format:'iife',globalName:'Pair',
  minify:true,write:false,platform:'browser',target:'es2022'}).outputFiles[0].text
const html='<!doctype html><meta charset=utf-8><link rel=icon href="data:,"><title>Pair</title><script>'+code+'</script>'
const dir=mkdtempSync(join(tmpdir(),'wushan-pair-')),file=join(dir,'pair.html')
writeFileSync(file,html)
const browsers=[],issues=[],runs=[],pids=[]
const check=async p=>p.evaluate(()=>({states,online:navigator.onLine,secure:isSecureContext,
  calls:peers.length,iceServers:peers.flatMap(pc=>pc.getConfiguration().iceServers).length,
  media:peers.reduce((n,p)=>n+p.getTransceivers().length,0)}))
async function fixture(packed){
  const b=await launch()
  browsers.push(b)
  const dev=await b.newBrowserCDPSession()
  const info=await dev.send('SystemInfo.getProcessInfo')
  pids.push(info.processInfo.find(x=>x.type==='browser').id)
  await dev.detach()
  const ctx=await b.newContext({serviceWorkers:'block',locale:'zh-CN'})
  const url=packed?pathToFileURL(file).href:'https://127.0.0.1/scau-wushan/play.html'
  const p=await ctx.newPage()
  p.setDefaultTimeout(16000)
  p.on('pageerror',e=>issues.push(e.name))
  p.on('websocket',()=>issues.push('WebSocket'))
  await ctx.route('**/*',r=>{
    if(r.request().isNavigationRequest()&&r.request().url()===url){
      if(packed)return r.continue()
      return r.fulfill({status:200,contentType:'text/html',body:html})
    }
    issues.push('unexpected request')
    return r.abort()
  })
  // The packed file must load with no network at all. A peer still needs
  // local UDP, so lift Chromium's full packet drop before the handshake.
  if(packed)await ctx.setOffline(true)
  await p.goto(url)
  if(packed){
    assert(await p.evaluate(()=>!navigator.onLine&&typeof Pair.PairLink==='function'))
    await ctx.setOffline(false)
  }
  await p.evaluate(()=>{
    // Observe the real objects to check the selected ICE path. Neither
    // connection methods nor RTCDataChannel delivery are replaced.
    window.peers=[];window.channels=[];window.states=[];window.rx=[]
    const Native=RTCPeerConnection
    window.RTCPeerConnection=class extends Native{
      constructor(config){
        super(config);peers.push(this)
        this.addEventListener('datachannel',e=>channels.push(e.channel))
      }
      createDataChannel(...args){const c=super.createDataChannel(...args);channels.push(c);return c}
    }
    window.link=new Pair.PairLink(x=>rx.push(x),s=>states.push(s))
  })
  assert.equal((await check(p)).calls,0)
  assert.equal(await p.evaluate(()=>link.send({test:true})),false)
  return p
}
const state=(p,want)=>p.waitForFunction(s=>states.at(-1)===s,want)
const count=(p,n)=>p.waitForFunction(n=>rx.length>=n,n)
const reject=async(p,op,token)=>{
  const result=await p.evaluate(async([op,token])=>{
    try{await link[op](token);return false}catch(e){return e.message.startsWith('pair-')}
  },[op,token])
  assert(result,op+' must reject invalid or stale code')
}
const amend=(token,change)=>{
  const t=JSON.parse(Buffer.from(token.slice(6),'base64url').toString())
  change(t)
  return token.slice(0,6)+Buffer.from(JSON.stringify(t)).toString('base64url')
}
async function path(p){
  const stats=await p.evaluate(async()=>{
    const pc=peers.at(-1),ch=channels.at(-1),report=await pc.getStats()
    const transport=[...report.values()].find(e=>e.type==='transport')
    const selected=report.get(transport.selectedCandidatePairId)
    const loc=report.get(selected.localCandidateId),remote=report.get(selected.remoteCandidateId)
    return {transport:pc.connectionState,channel:ch.readyState,ordered:ch.ordered,ice:pc.iceConnectionState,
      type:loc.candidateType,remote:remote.candidateType,protocol:loc.protocol,selected:selected.state}
  })
  assert.equal(stats.transport,'connected');assert.equal(stats.channel,'open')
  assert.equal(stats.type,'host');assert.equal(stats.protocol,'udp')
  assert.equal(stats.selected,'succeeded');assert.equal(stats.ordered,true)
  return stats
}
async function connect(a,b,previous){
  const start=Date.now()
  const offer=await a.evaluate(()=>link.invite())
  assert(offer.startsWith('WS1-I-')&&offer.length<8192)
  if(previous)await reject(a,'accept',previous)
  await reject(a,'answer',offer)
  await reject(b,'answer','bad')
  await reject(b,'answer','W'.repeat(9000))
  await reject(b,'answer',amend(offer,t=>{t.hosts[0][2]='192.0.2.1'}))
  await reject(b,'answer',amend(offer,t=>{t.mid='0\r\nm=audio'}))
  await reject(b,'answer',amend(offer,t=>{t.hosts=[]}))
  assert.equal((await check(b)).calls,previous?1:0)
  const reply=await b.evaluate(o=>link.answer(' '+o+'\n'),offer)
  assert(reply.startsWith('WS1-A-')&&reply.length<8192)
  await reject(a,'accept',offer)
  await reject(a,'accept',amend(reply,t=>{t.room=t.room.replace(/^./,v=>v==='0'?'1':'0')}))
  assert.equal(await a.evaluate(()=>link.send('not yet')),false)
  const copyDelayMs=previous?0:Number(process.env.PEER_COPY_MS||0)
  if(copyDelayMs)await a.waitForTimeout(copyDelayMs)
  await a.evaluate(r=>link.accept(r),reply)
  try{await Promise.all([state(a,'open'),state(b,'open')])}catch(e){
    for(const p of [a,b])console.log('connection timeout',await p.evaluate(async()=>{
      const pc=peers.at(-1),stats=await pc.getStats()
      return {states,online:navigator.onLine,ice:pc.iceConnectionState,network:pc.connectionState,
        candidates:[...stats.values()].filter(x=>x.type==='candidate-pair').map(c=>[c.state,c.requestsSent,c.responsesReceived])}
    }))
    throw e
  }
  await reject(a,'accept',reply)
  const routes=await Promise.all([path(a),path(b)])
  runs.push({offer:offer.length,reply:reply.length,copyDelayMs,ms:Date.now()-start,routes})
  console.log('connected',runs.at(-1))
  return reply
}
const close=async(a,b)=>{
  await a.evaluate(()=>{link.close();link.close()})
  try{await Promise.all([state(a,'closed'),state(b,'closed')])}catch(e){
    for(const p of [a,b])console.log('close timeout',await p.evaluate(()=>({states,pc:peers.at(-1).connectionState,ch:channels.at(-1).readyState})))
    throw e
  }
  assert.equal(await b.evaluate(()=>link.send('late')),false)
}
try{
  const a=await fixture(false),b=await fixture(true)
  assert.notEqual(pids[0],pids[1])
  const reply=await connect(a,b)
  const payload={id:17,text:'五山 🚲',a:[true,false,null,1.5]}
  assert(await a.evaluate(x=>link.send(x),payload))
  assert(await b.evaluate(()=>link.send({reply:'到达'})))
  await Promise.all([count(a,1),count(b,1)])
  assert.deepEqual(await a.evaluate(()=>rx.shift()),{reply:'到达'})
  assert.deepEqual(await b.evaluate(()=>rx.shift()),payload)
  const accepted=await a.evaluate(()=>{
    const circular={};circular.self=circular
    return [undefined,Number.NaN,Infinity,3n,circular,'猫'.repeat(10923),'猫'.repeat(10922)].map(x=>link.send(x))
  })
  assert.deepEqual(accepted,[false,false,false,false,false,false,true])
  await count(b,1)
  assert(await b.evaluate(()=>rx.shift()==='猫'.repeat(10922)))
  await a.evaluate(()=>{
    const c=channels.at(-1)
    c.send('bad json');c.send('1e999');c.send(new Uint8Array([42]))
    link.send('ok')
  })
  await count(b,1)
  assert.deepEqual(await b.evaluate(()=>rx.splice(0)),['ok'])
  const queue=await a.evaluate(()=>{
    const ch=channels.at(-1)
    let sent=0
    while(sent<100&&link.send('x'.repeat(32766)))sent++
    return {sent,buffered:ch.bufferedAmount}
  })
  assert(queue.sent>0&&queue.sent<100&&queue.buffered<=131072)
  await count(b,queue.sent)
  assert.equal(await b.evaluate(()=>rx.splice(0).length),queue.sent)
  await a.waitForFunction(()=>channels.at(-1).bufferedAmount===0)
  await close(a,b)
  // Swap hosts on the very same objects, reject the prior room's reply,
  // then deliver a stale queued callback on the now retired data channel.
  await connect(b,a,reply)
  for(const p of [a,b]){
    assert(await p.evaluate(()=>{
      channels[0].dispatchEvent(new MessageEvent('message',{data:'"stale"'}))
      channels[0].dispatchEvent(new Event('close'))
      channels[0].dispatchEvent(new Event('open'))
      return link.send('second session')
    }))
  }
  await Promise.all([count(a,1),count(b,1)])
  for(const p of [a,b])assert.deepEqual(await p.evaluate(()=>rx.splice(0)),['second session'])
  await close(b,a)
  const checks=await Promise.all([check(a),check(b)])
  for(const c of checks){
    assert.deepEqual(c.states,['opening','open','closed','opening','open','closed'])
    assert.equal(c.iceServers,0);assert.equal(c.media,0)
  }
  const cancellation=await a.evaluate(async()=>{
    const invite=link.invite().then(()=>false,e=>e.message)
    link.close();link.close()
    return Promise.race([invite,new Promise(r=>setTimeout(()=>r('hung'),2000))])
  })
  assert.equal(cancellation,'pair-closed')
  await a.clock.install()
  await a.evaluate(async()=>{await link.invite()})
  await a.clock.fastForward(180001)
  await state(a,'failed')
  assert.equal(await a.evaluate(()=>link.send('expired')),false)
  await reject(a,'accept',reply)
  const unavailable=await b.evaluate(async()=>{
    window.RTCPeerConnection=undefined
    return link.invite().then(()=>false,e=>e.message)
  })
  assert.equal(unavailable,'pair-unavailable')
  assert.equal(await b.evaluate(()=>states.at(-1)),'failed')
  assert.deepEqual(issues,[])
  const report={versions:browsers.map(b=>b.version()),independentProcesses:pids[0]!==pids[1],
    staticAndFile:checks,fileLoadedOffline:true,unavailable,runs,issues,queue,cancellation,handshakeExpiry:true,
    minifiedBytes:Buffer.byteLength(code),gzipBytes:gzipSync(code).length}
  console.log(JSON.stringify(report,null,2))
  if(process.env.QA_OUT){
    mkdirSync(process.env.QA_OUT,{recursive:true})
    writeFileSync(join(process.env.QA_OUT,'peer.json'),JSON.stringify(report,null,2)+'\n')
  }
}finally{
  for(const b of browsers)await b.close()
  rmSync(dir,{recursive:true,force:true})
}
