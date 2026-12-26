// SPDX-License-Identifier: MIT
// Measure submitted actor and camera travel, not just RAF or physics ticks.
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {launch} from './browser.mjs'
const url=new URL(process.env.BASE||'http://127.0.0.1:4187/worlds/campus/')
url.search='?movement=1&qa'
const out=join(process.env.OUTPUT??'local/v15/cadence',new Date().toISOString().replaceAll(':','-'))
mkdirSync(out,{recursive:true})
const b=await launch(),errors=[],results=[]
console.log(out)
const cases=process.argv.slice(2).filter(k=>!k.startsWith('--'))
if(!cases.length)cases.push('walk','run','drive','bridge')
try{
 for(const name of cases){
   const bridge=name==='bridge',drive=name==='drive'||name==='cabin'
   url.hash=bridge?'#here_5540_-4742_270_0_600':drive?'':'#here_7450_-5560_270_0_600'
   const page=await b.newPage({viewport:{width:1280,height:720}})
   page.on('pageerror',e=>errors.push(String(e)))
   await page.goto(url.href)
   await page.waitForFunction(()=>window.wushanNext?.game&&window.wushan?.metrics&&!document.querySelector('#boot'))
   await page.waitForTimeout(920)
   // Include boarding and the first metre. These precede the steady-state
   // sample, but a camera cut can reveal an unprepared material right here.
   const opening=await page.evaluateHandle(()=>{
     const n=wushanNext,s=n.game()
     let last=performance.now(),worst=0,where,frame
     function poll(){
       const now=performance.now(),ms=now-last
       if(ms>worst){worst=ms;where=s.p.point()}
       last=now
       frame=requestAnimationFrame(poll)
     }
     poll()
     return ()=>{cancelAnimationFrame(frame);return {ms:+worst.toFixed(1),where}}
   })
   if(drive){
     await page.keyboard.press('e')
     await page.waitForFunction(()=>wushanNext.game().ride)
   }
   if(name==='cabin'||name==='eyes')await page.keyboard.press('c')
   if(name==='run'||bridge)await page.keyboard.down('Shift')
   await page.keyboard.down('w')
   await page.waitForTimeout(960)
   const approach=await opening.evaluate(stop=>stop())
   await opening.dispose()
   const data=await page.evaluate(()=>new Promise(resolve=>{
     const n=wushanNext,rows=[],s=n.game(),anchor=n.actors[0].anchor
     const start=performance.now(),root=anchor.getObjectByName('hip'),v=n.camera.position.clone()
     function sample(t){
       const a=s.p,c=n.camera,m=wushan.metrics(),stamp=m.frame
       const p=anchor.position
       const hip=root.getWorldPosition(v)
       rows.push({t,now:performance.now(),stamp,sim:s.tick,dt:m.timing.submittedMs,programs:n.renderer.info.programs?.length,
         actor:[p.x,p.y,p.z],hip:hip.toArray(),cam:c.position.toArray(),
         raw:[a.x,a.y,a.z],speed:s.ride?s.car.speed:a.speed,ground:a.grounded})
       if(t-start<4400)requestAnimationFrame(sample)
       else resolve({rows,events:s.events,stats:m.timing,module:performance.getEntriesByType('resource').find(f=>f.name.includes('/engine.'))?.name})
     }
     requestAnimationFrame(sample)
   }))
   await page.keyboard.up('w')
   const rows=data.rows
   const intervals=rows.slice(1).map((b,i)=>{
     const a=rows[i],ms=b.t-a.t
     const travel=k=>Math.hypot(...a[k].map((v,j)=>b[k][j]-v))
     const wanted=Math.max(.00001,(a.speed+b.speed)*ms/2000)
     return {ms,body:travel('actor')/wanted,cam:travel('cam')/wanted,sim:b.sim-a.sim,speed:b.speed,dt:b.dt}
   })
   const active=intervals.filter(a=>a.speed>1.1)
   const stat=(rows,k)=>{const vs=rows.map(i=>i[k]).sort((a,b)=>a-b);return [.05,.5,.95,.99,1].map(q=>+vs[Math.floor((vs.length-1)*q)].toFixed(3))}
   const slow=rows.reduce((a,b)=>a.dt>=b.dt?a:b)
   const hist={name,approach,slowestDraw:slow.raw,samples:rows.length,active:active.length,ms:stat(intervals,'ms'),cost:stat(intervals,'dt'),
      travel:stat(active,'body'),camera:stat(active,'cam'),repeat:active.filter(i=>i.body<.05).length,
      twice:active.filter(i=>i.body>1.7).length,skips:active.filter(i=>i.sim===0).length,
      start:rows[0].raw,end:rows.at(-1).raw,errors:errors.slice()}
   console.log(JSON.stringify(hist))
   results.push(hist)
   writeFileSync(join(out,name+'.json'),JSON.stringify({...data,hist},null,1))
   await page.close()
 }
 assert.deepEqual(errors,[])
 if(process.argv.includes('--check'))for(const h of results){
   assert(h.active>=100&&h.active>h.samples*.75,h.name+' interrupted')
   // A single blocking shader link can leave both median cadence and
   // distance ratios looking healthy. Check the longest frame as well.
   assert(h.approach.ms<150,h.name+' approach '+JSON.stringify(h.approach))
   assert(Math.max(h.ms[4],h.cost[4])<150,h.name+' long frame '+JSON.stringify(h))
   assert(h.repeat+h.twice<h.active*.045,h.name+' uneven spacing')
   assert(h.travel[0]>.72&&h.travel[2]<1.28,h.name+' actor velocity')
 }
}finally{
 writeFileSync(join(out,'summary.json'),JSON.stringify({url,results,errors},null,2))
 await b.close()
}
