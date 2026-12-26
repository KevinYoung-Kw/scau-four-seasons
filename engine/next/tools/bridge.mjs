// SPDX-License-Identifier: MIT
// BASE=http://127.0.0.1:46154/worlds/campus/ OUTPUT=local/v15/bridge node next/tools/bridge.mjs [neck west north run jump]
// A fresh game visit places the player on the road. Everything after that
// uses the live browser clock, pointer drag, wheel and real keyboard events.
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {launch} from '../../scripts/chrome.mjs'

const base=new URL(process.env.BASE||'http://127.0.0.1:46154/worlds/campus/')
base.searchParams.set('movement','1')
base.searchParams.set('qa','')
base.searchParams.delete('vehicle')
const west=-1.55879265359
// East end of surface.zijing-bed.17.14: x=559, z=474.78..475.30.
// The road and walkway slope along X. Check landing against the real floor.
// For northbound runs keep clear of the posts at x=555.50 and x=552.52.
const cases={
 neck:{p:[562,3.1495,475.1],yaw:1.5828},
 west:{p:[561.8,3.15,475.04],yaw:west,axis:'x',takeoff:559.74,stop:558.64},
 north:{p:[557.25,3.28,477.38],yaw:-Math.PI+.012,axis:'z',takeoff:476.07,stop:474.56},
 run:{p:[558.97,3.26,478.61],yaw:-Math.PI+.42,axis:'z',takeoff:476.19,stop:474.71,run:true},
 jump:{p:[565.8,3.22,479.1],yaw:west,axis:'x',takeoff:564.27,stop:562.85}
}
const names=process.argv.slice(2)
if(!names.length||names.includes('all'))names.splice(0,names.length,...Object.keys(cases))
for(const name of names)assert(Object.hasOwn(cases,name),'Unknown case '+name)
const out=join(process.env.OUTPUT||'local/v15/bridge',new Date().toISOString().replaceAll(':','-'))
mkdirSync(out,{recursive:true})
console.log(out)
const browser=await launch()
const viewport={width:1280,height:720}
const page=await browser.newPage({viewport})
const results=[],errors=[]
const summary={url:base.href,chrome:browser.version(),viewport,errors,results}
const wait=(fn,arg,timeout=5200)=>page.waitForFunction(fn,arg,{timeout})
const save=(name,o)=>writeFileSync(join(out,name+'.json'),JSON.stringify(o,null,2)+'\n')
page.on('pageerror',e=>errors.push(e.message))

// Camera changes use the same controls as an orbit on the canvas. Read the
// current yaw first because a visit and the previous case can change it.
async function orbit(yaw,pitch,distance){
 const v=await page.evaluate(()=>{const {yaw,pitch,distance,held}=wushanNext.input;return {yaw,pitch,distance,native:!held}})
 if(v.native)distance=Math.max(1.7,distance)
 const dx=Math.atan2(Math.sin(v.yaw-yaw),Math.cos(v.yaw-yaw))/(v.native?.00345:.0051)
 const dy=(pitch-v.pitch)/(v.native?.0026:.004)
 const x=dx<0?1080:200,y=345
 await page.mouse.move(x,y)
 if(Math.abs(v.distance-distance)>.005)await page.mouse.wheel(0,(distance-v.distance)/.004)
 await page.mouse.down({button:'middle'})
 await page.mouse.move(x+dx,y+dy,{steps:6})
 await page.mouse.up({button:'middle'})
 await page.mouse.move(-4,-4)
 await page.evaluate(()=>document.activeElement?.blur())
 await wait(([yaw,pitch,distance])=>{
   const v=wushanNext.input
   return Math.cos(v.yaw-yaw)>.9998&&Math.abs(pitch-v.pitch)<.016&&Math.abs(v.distance-distance)<.04
 },[yaw,pitch,distance])
 await page.waitForTimeout(720)
}

// Read one record per displayed simulation tick. No paused render, world
// write, synthetic timestep, bone transform or hidden UI is used.
function observe(){
 const w=window.wushanNext,s=w.game(),p=s.p
 const frames=[],keys=[],start=s.tick
 const round=n=>Math.round(n*100000)/100000
 const read=()=>({tick:s.tick,xyz:[p.x,p.y,p.z].map(round),yaw:round(p.yaw),speed:round(p.speed),
   grounded:p.grounded,vy:round(p.vy),route:p.climb?.kind??null,phase:p.climb?.phase??null,
   progress:round(p.vault),preparing:round(p.prepare)})
 const record=ev=>{if(!ev.repeat)keys.push({key:ev.code,event:ev.type,...read()})}
 let timer
 const sample=()=>{
   if(frames.at(-1)?.tick!==s.tick)frames.push(read())
   timer=requestAnimationFrame(sample)
 }
 sample()
 window.__bridge={
   read,record,
   still:()=>{
     const camera=w.camera,anchor=w.actors?.[0]?.anchor,rig={}
     for(const name of ['head','neck','thorax','shoulderL','shoulderR']){
       const node=anchor?.getObjectByName(name)
       if(node)rig[name]=node.getWorldPosition(camera.position.clone()).toArray().map(round)
     }
     return {...read(),camera:{xyz:camera.position.toArray().map(round),yaw:round(w.input.yaw),
       pitch:round(w.input.pitch),distance:w.input.distance,far:camera.far,fov:round(camera.fov)},rig}
   },
   finish:()=>{
     cancelAnimationFrame(timer)
     delete window.__bridge
     const floor=s.g.floor(p.x,p.z,p.y+.08,1.2)
     return {frames,keys,events:s.events.filter(e=>!e.who&&e.tick>=start),final:read(),
       floor:Number.isFinite(floor)?round(floor):null}
   }
 }
}

async function check(name){
 const route=cases[name],k=page.keyboard
 const visit={type:'visit',p:route.p,yaw:Math.atan2(-Math.sin(route.yaw),-Math.cos(route.yaw))}
 const shots=[],run={name,visit,shots,errors:[]}
 let watching=false
 async function shot(stage){
   const file=name+'-'+stage+'.jpg'
   const before=await page.evaluate(()=>window.__bridge.still())
   await page.screenshot({path:join(out,file),type:'jpeg',quality:94})
   const after=await page.evaluate(()=>window.__bridge.read())
   shots.push({file,before,after})
 }
 try{
   // The first movement key in the campus requests Pointer Lock. Exit it
   // before orbiting for the next visit, or relative motion rotates twice.
   if(await page.evaluate(()=>!!document.pointerLockElement)){
     await k.press('Escape')
     await wait(()=>!document.pointerLockElement)
   }
   await page.evaluate(v=>{wushan.command(v)},visit)
   await wait(([x,y,z])=>{
     const p=wushanNext.game().p
     return p.grounded&&Math.hypot(p.x-x,p.z-z,p.y-y)<.15
   },visit.p,10000)
   await page.waitForTimeout(430)
   await orbit(name==='neck'?west:route.yaw,name==='neck'?.03:.26,3.1)
   await page.evaluate(observe);watching=true
   await shot('start')
   if(name==='neck'){
     await orbit(west,-.184,1.5)
     await shot('close')
   }else{
     const {axis,takeoff,stop}=route
     if(route.run)await k.down('ShiftLeft')
     await k.down('w')
     await wait(([a,limit])=>wushanNext.game().p[a]<=limit,[axis,takeoff])
     await k.press('Space')
     // Capture the rise without holding movement until the JPEG completes.
     // Keep W through the approach and let go over the far edge, before
     // the runner could walk off the narrow pavement on the other side.
     const release=async()=>{
       try{
         await wait(([a,limit])=>{
           const p=wushanNext.game().p
           return p[a]<=limit||p.climb?.phase==='hang'
         },[axis,stop],2400)
       }catch{run.errors.push('Did not reach release point')}
       finally{await k.up('w');if(route.run)await k.up('ShiftLeft')}
     }
     const during=async()=>{
       await wait(y=>{
         const p=wushanNext.game().p
         return p.climb?p.vault>.435:p.y>y+.55
       },shots[0].before.xyz[1],2000)
       await shot('cross')
     }
     const [keyResult,photoResult]=await Promise.allSettled([release(),during()])
     for(const result of [keyResult,photoResult])if(result.status==='rejected')throw result.reason
     await wait(()=>{const p=wushanNext.game().p;return p.grounded&&!p.climb&&!p.prepare&&p.speed<.12},null,3600)
     await page.waitForTimeout(320)
     await shot('land')
   }
 }catch(e){
   run.errors.push(e.message.split('\n')[0])
   if(watching)await shot('failed').catch(()=>{})
 }finally{
   if(watching)Object.assign(run,await page.evaluate(()=>window.__bridge.finish()))
   if(run.errors.length){await k.up('w');await k.up('ShiftLeft')}
 }
 const f=run.final,frames=run.frames??[]
 const modes=[...new Set(frames.map(t=>t.route).filter(Boolean))]
 const jump=run.events?.some(e=>e.name==='jump')
 const mode=modes.join('+')||(jump?'jump':'idle')
 const lift=frames.length?Math.max(...frames.map(t=>t.xyz[1]))-frames[0].xyz[1]:null
 if(f){
   const [x,y,z]=f.xyz
   if(!f.grounded||run.floor===null||Math.abs(y-run.floor)>.025)run.errors.push('Unsettled landing')
   if(run.events.some(e=>e.name.includes('recover')))run.errors.push('Recovery during case')
   if(name==='neck'){
     if(Math.cos(f.yaw-west)>-.98)run.errors.push('Player is not facing the lens')
   }else{
     if(!frames.some(t=>!t.grounded)||lift<.29)run.errors.push('No airborne movement')
     if(name==='jump'&&(!jump||modes.length))run.errors.push('Clear road did not produce a regular jump')
     if(name==='west'&&!(x<558.92&&y>3.46&&z>474.77&&z<475.40))run.errors.push('Did not stand on planter')
     if(['north','run'].includes(name)&&!(z<474.78&&z>473.13&&x<559&&y>3.08))run.errors.push('Did not reach sidewalk')
   }
 }
 const result={name,mode,lift,final:f,errors:run.errors,files:shots.map(t=>t.file)}
 results.push(result)
 save(name,{...run,mode,lift})
 console.log(name,mode,f?.xyz,run.errors.length?run.errors:'ok')
}
try{
 // Observe actual keydown before the legacy overlay consumes the event.
 await page.addInitScript(()=>{
   for(const event of ['keydown','keyup'])window.addEventListener(event,e=>window.__bridge?.record(e),true)
 })
 await page.goto(base.href)
 await wait(()=>!!window.wushan?.command&&!!window.wushanNext?.game,null,40000)
 summary.engine=await page.evaluate(()=>performance.getEntriesByType('resource').map(r=>new URL(r.name).pathname).find(k=>/\/engine\.[0-9a-f]+\.js$/.test(k)))
 await page.mouse.move(-4,-4)
 for(const name of names)await check(name)
}finally{
 await browser.close()
 save('summary',summary)
}
if(errors.length||results.some(r=>r.errors.length))process.exitCode=1
