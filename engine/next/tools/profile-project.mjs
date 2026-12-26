// SPDX-License-Identifier: MIT
// From engine/: node next/tools/profile-project.mjs [drive | doors] [cpu | plain | gl]
// Real keyboard input, no screenshots or simulation overrides. Compare plain
// (browser timing only) with cpu (sampled V8 stacks) or gl (plus WebGL timings).
import {launch} from './browser.mjs'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import assert from 'node:assert/strict'

const route=process.argv[2]??'drive',mode=process.argv[3]??'cpu'
assert(['drive','doors'].includes(route)&&['cpu','plain','gl'].includes(mode))
const url=new URL(process.env.BASE||'http://127.0.0.1:46153/worlds/campus/')
url.searchParams.set('movement','1')
const output=process.env.OUTPUT||'local/v15/on-campus/profile'
mkdirSync(output,{recursive:true})
const run=join(output,route+'-'+mode+'-'+Date.now())
const browser=await launch()
const page=await browser.newPage({viewport:{width:1440,height:880}})
const client=await page.context().newCDPSession(page)
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
page.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url())})
const delay=t=>page.waitForTimeout(t)
const until=f=>page.waitForFunction(f,null,{timeout:15000})
const press=k=>page.keyboard.press(k)
const save=(suffix,obj)=>writeFileSync(run+suffix,JSON.stringify(obj,null,2))

function recordInput(){
  // Observe before the application's capture listener consumes movement keys.
  window.profileKeys=[]
  for(const type of ['keydown','keyup'])window.addEventListener(type,e=>{
    const at=performance.now()
    window.profileKeys.push({key:e.code,type,at,lag:at-e.timeStamp,trusted:e.isTrusted})
  },true)
}
function recorder(gl){
  const data={frames:[],keys:window.profileKeys,long:[],calls:[],ready:performance.now()}
  const now=()=>performance.now()
  window.monitor=data
  let last=0,before=0
  function frame(t){
    const at=now(),s=window.wushanNext.snapshot()
    if(last)data.frames.push({at,dt:t-last,wall:at-before,ride:s.ride,door:s.trip,first:s.first,speed:s.car.speed})
    last=t;before=at
    requestAnimationFrame(frame)
  }
  for(const type of ['longtask','long-animation-frame']){
    if(!PerformanceObserver.supportedEntryTypes.includes(type))continue
    new PerformanceObserver(list=>{
      for(const item of list.getEntries())if(item.startTime>=data.ready)data.long.push(item.toJSON())
    }).observe({type,buffered:false})
  }
  if(gl){
    // Optional intrusive diagnostics. Check with a plain run before inferring causality.
    const proto=WebGL2RenderingContext.prototype
    const shaders=new WeakMap(),programs=new WeakMap()
    const {shaderSource,attachShader}=proto
    proto.shaderSource=function(shader,source){
      const tag=source.match(/^#define SHADER_NAME (.+)$/m)?.[1]||source.match(/^#define SHADER_TYPE (.+)$/m)?.[1]||'custom'
      shaders.set(shader,tag+'('+source.length+')')
      return shaderSource.call(this,shader,source)
    }
    proto.attachShader=function(program,shader){
      programs.set(program,[...programs.get(program)??[],shaders.get(shader)])
      return attachShader.call(this,program,shader)
    }
    for(const name of ['compileShader','linkProgram','getProgramParameter','getShaderParameter',
      'getProgramInfoLog','getActiveUniform','getUniformLocation','drawElements','drawArrays',
      'drawElementsInstanced','readPixels','bufferData','texImage2D','texSubImage2D','useProgram']){
      const fn=proto[name]
      proto[name]=function(...args){
        const at=now(),result=fn.apply(this,args),ms=now()-at
        if(ms>=5||name==='linkProgram')data.calls.push({at,name,ms,program:programs.get(args[0]),stack:ms>=12?new Error().stack:undefined})
        return result
      }
    }
  }
  requestAnimationFrame(frame)
}

const round=x=>Math.round(x*10)/10
function summarize(data,profile,origin){
  const phase=t=>data.marks.filter(m=>m.at<=t).at(-1)?.name??'start'
  const byPhase=Object.groupBy(data.frames,f=>phase(f.at-f.wall*.5))
  const summary={}
  for(const [key,frames] of Object.entries(byPhase)){
    const t=frames.map(f=>f.dt).sort((a,b)=>a-b)
    summary[key]={frames:t.length,p50:round(t[t.length>>1]),p95:round(t[Math.ceil(t.length*.95)-1]),max:round(t.at(-1)),wall:round(Math.max(...frames.map(f=>f.wall))),over50:t.filter(v=>v>50).length}
  }
  const samples=[]
  if(profile){
    const nodes=new Map(profile.nodes.map(x=>[x.id,x]))
    const parent=new Map()
    for(const p of profile.nodes)for(const id of p.children??[])parent.set(id,p.id)
    let at=profile.startTime/1000-origin
    for(const [i,id] of profile.samples.entries()){
      const ms=profile.timeDeltas[i]/1000
      at+=ms
      samples.push({at,id,ms})
    }
    const format=id=>{
      const f=nodes.get(id).callFrame
      return (f.functionName||'<anonymous>')+(f.lineNumber>=0?'@'+f.url.split('/').at(-1)+':'+(f.lineNumber+1):'')
    }
    data.cpuRange=[round(samples[0]?.at),round(samples.at(-1)?.at)]
    data.stalls=data.frames.filter(f=>f.wall>48).sort((a,b)=>b.wall-a.wall).slice(0,10).map(f=>{
      const histogram=new Map()
      for(const s of samples)if(s.at>f.at-f.wall&&s.at<=f.at)histogram.set(s.id,(histogram.get(s.id)||0)+s.ms)
      const top=[...histogram].sort((a,b)=>b[1]-a[1]).slice(0,6).map(([id,time])=>{
        const stack=[]
        for(let node=id;node&&stack.length<14;node=parent.get(node))stack.push(format(node))
        return {ms:round(time),stack}
      })
      return {at:round(f.at),phase:phase(f.at-.5*f.wall),wall:round(f.wall),top}
    })
  }
  return summary
}

try{
  await page.addInitScript(recordInput)
  await page.goto(url.href)
  await page.mouse.move(-2,-2)
  await until(()=>!!window.wushan&&!!window.wushanNext)
  await client.send('Performance.enable')
  let origin
  if(mode!=='plain'){
    await client.send('Profiler.enable')
    await client.send('Profiler.setSamplingInterval',{interval:1000})
    await client.send('Profiler.start')
    const {metrics}=await client.send('Performance.getMetrics')
    origin=1000*metrics.find(m=>m.name==='NavigationStart').value
  }
  await page.evaluate(recorder,mode==='gl')
  const marks=[]
  const mark=async name=>{
    const at=await page.evaluate(()=>performance.now())
    marks.push({name,at})
  }
  const enter=async n=>{
    await mark('enter'+n);await press('e')
    await until(()=>wushanNext.snapshot().ride)
    await mark('seated'+n);await delay(420)
  }
  const exit=async n=>{
    await mark('exit'+n);await press('e')
    await until(()=>{const s=wushanNext.snapshot();return !s.ride&&s.trip===undefined})
    await mark('back'+n);await delay(450)
  }
  await delay(1480)
  await enter(1)
  if(route==='drive'){
    await mark('interior');await press('v');await delay(1240)
    await mark('drive');await press('v');await page.keyboard.down('w')
    await delay(2300);await page.keyboard.up('w');await delay(390)
    await mark('brake');await page.keyboard.down('Space');await delay(1650);await page.keyboard.up('Space')
  }
  await exit(1)
  if(route==='drive'){
    await mark('map');await press('m');await until(()=>wushan.overlay()==='map');await delay(420)
    await mark('closeMap');await press('Escape');await delay(580)
    await mark('phone');await press('p');await delay(1010)
    await mark('closePhone');await press('Escape');await delay(550)
  }else{
    await enter(2);await exit(2)
  }
  const data=await page.evaluate(()=>({...window.monitor,resource:performance.getEntriesByType('resource')
    .filter(r=>r.responseEnd>=monitor.ready).map(r=>[r.name.split('/').at(-1),r.startTime,r.responseEnd,r.transferSize])}))
  Object.assign(data,{marks,errors,url:url.href,route,mode,chrome:browser.version()})
  let profile
  if(mode!=='plain'){
    profile=(await client.send('Profiler.stop')).profile
    writeFileSync(run+'.cpuprofile',JSON.stringify(profile))
  }
  data.summary=summarize(data,profile,origin)
  save('.json',data)
  console.log(run,'ready',round(data.ready),'CPU',data.cpuRange??'off')
  console.table(data.summary)
  for(const h of data.stalls?.slice(0,4)??[])console.log(h.phase,h.at,h.wall,h.top.slice(0,3).map(e=>e.ms+' '+e.stack.slice(0,4).join(' ← ')))
  if(mode==='gl')console.log('slow GL calls',data.calls.sort((a,b)=>b.ms-a.ms).slice(0,5).map(e=>[e.name,round(e.at),round(e.ms),e.program]))
  assert(data.keys.every(e=>e.trusted))
  assert.equal(data.keys.filter(e=>e.type==='keydown'&&e.key==='KeyE').length,route==='drive'?2:4)
  assert.deepEqual(errors,[])
}finally{
  await browser.close()
}
