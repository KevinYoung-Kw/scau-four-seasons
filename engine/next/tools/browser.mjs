// SPDX-License-Identifier: MIT
// Chrome on the development host. No remote services or production pages.
import {chromium} from 'playwright-core'
import {strict as assert} from 'node:assert'
import {writeFileSync,mkdirSync} from 'node:fs'
export const dir=process.env.OUTPUT||'local/v15/review/'
mkdirSync(dir,{recursive:true})
export const url=process.env.URL||'http://127.0.0.1:46152/?qa'
export const launch=()=>chromium.launch({channel:'chrome',headless:true,args:['--enable-gpu','--use-angle=metal','--ignore-gpu-blocklist','--disable-background-timer-throttling','--disable-renderer-backgrounding']})
export async function open(b,mode,setup){
 const mobile=['touch','portrait'].includes(mode)
 const viewport=mobile?mode==='touch'?{width:844,height:390}:{width:390,height:844}:{width:1280,height:720}
 const p=await b.newPage({viewport,isMobile:mobile,hasTouch:mobile,deviceScaleFactor:mobile?2:1})
 const log=p.log={mode,viewport,chrome:b.version(),errors:[],requests:0,clips:[]}
 p.on('pageerror',e=>log.errors.push(e.message))
 p.on('response',r=>{log.requests++;if(!r.ok()&&r.status()!==304)log.errors.push(r.url()+' '+r.status());if(r.url().includes('/fx/'))log.clips.push(r.url().split('/').at(-1))})
 p.on('console',e=>{if(e.type()==='error'||e.text().startsWith('Audio clip'))log.errors.push(e.text().slice(0,270))})
 if(setup)await setup(p)
 await p.goto(url)
 await p.mouse.move(-2,-2)
 await p.waitForFunction(()=>!!window.wushanNext,null,{timeout:30000})
 Object.assign(log,await p.evaluate(()=>{
   const gl=wushanNext.renderer.getContext()
   return {gpu:gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),
     pixels:[gl.drawingBufferWidth,gl.drawingBufferHeight],navigationToControlMs:Math.round(performance.now()),engineReadyMs:Math.round(wushanNext.stats().ready)}
 }))
 return p
}
export const read=p=>p.evaluate(()=>{const s=wushanNext.snapshot();return {time:s.time,who:s.guest,phase:s.guestState,first:s.first,ride:s.ride,x:s.car.x,z:s.car.z,speed:s.car.speed,position:s.p,events:s.events}})
export const shot=async(p,n)=>{await p.mouse.move(-2,-2);await p.screenshot({path:dir+n+'.jpg',quality:94})}
export const wait=(p,s)=>p.waitForFunction(s,null,{timeout:11000})
export async function collect(p){
 const stats=await p.evaluate(()=>{
   const {timing,cpu,errors,frames,tri,calls,bad}=window.wushanNext.stats()
   function profile(a){
    const sorted=a.slice().sort((a,b)=>a-b)
    const get=n=>+sorted[Math.floor(n*(sorted.length-1))]?.toFixed(2)
    return {samples:a.length,p50:get(.5),p95:get(.95),p99:get(.99),max:get(1),above34:a.filter(v=>v>34).length,above100:a.filter(v=>v>100).length}
   }
   return {intervalMs:profile(timing),mainThreadMs:profile(cpu),frames,tri,calls,bad,pageErrors:errors,queries:wushanNext.game().g.nav.queries}
 })
 const log=Object.assign(p.log,stats,{final:await read(p)})
 writeFileSync(dir+log.mode+'.json',JSON.stringify(log,null,2))
 console.log(log.mode,log.navigationToControlMs,stats.intervalMs,'errors',log.errors,stats.pageErrors)
 assert.deepEqual(log.errors.concat(stats.pageErrors),[])
}
async function desktop(b){
 const p=await open(b,'desktop'),k=p.keyboard,delay=n=>p.waitForTimeout(n)
 await delay(700)
 await k.press('e');await wait(p,()=>wushanNext.snapshot().ride)
 await k.press('g');await wait(p,()=>wushanNext.snapshot().guestState==='seated')
 await k.press('h');await k.down('w')
 await delay(1280);await k.press('v')
 await delay(1900);await k.press('l')
 await delay(1460);await k.up('w')
 await k.press('v');await k.down('Space')
 await wait(p,()=>Math.abs(wushanNext.snapshot().car.speed)<.1)
 await k.up('Space');await k.press('g')
 await wait(p,()=>!wushanNext.snapshot().guest)
 await k.press('e');await wait(p,()=>!wushanNext.snapshot().ride)
 await delay(650)
 await collect(p)
 const {events,x}=await read(p)
 assert.ok(x<706&&events.some(e=>e.name==='guest.leave'))
 await p.close()
}
async function touch(b,mode){
 const p=await open(b,mode),cdp=await p.context().newCDPSession(p)
 const tap=sel=>p.locator(sel).tap()
 const point=async(sel,id)=>{
  const r=await p.locator(sel).boundingBox();return {id,x:r.x+r.width/2,y:r.y+r.height/2}
 }
 const send=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints})
 const stick=await point('#stick',1),jump=await point('[data-control=jump]',2)
 const drive={...stick,y:stick.y-49}
 await p.waitForTimeout(630)
 await shot(p,mode+'-start')
 await tap('[data-control=use]');await wait(p,()=>wushanNext.snapshot().ride)
 await tap('#view')
 await send('touchStart',stick);await send('touchMove',drive)
 await p.waitForTimeout(1130)
 p.log.acceleration=await read(p)
 await send('touchStart',drive,jump)
 await p.waitForTimeout(210)
 await send('touchEnd');await tap('#view')
 await p.waitForTimeout(320)
 await shot(p,mode+'-drive')
 await tap('[data-control=use]')
 await wait(p,()=>!wushanNext.snapshot().ride)
 await p.waitForTimeout(650)
 await send('touchStart',stick);await send('touchMove',drive)
 await send('touchStart',drive,jump)
 await p.waitForTimeout(290)
 await send('touchEnd');await p.waitForTimeout(620)
 await collect(p)
 assert.ok(p.log.acceleration.speed>3&&p.log.acceleration.first)
 assert.ok(p.log.final.events.some(e=>e.name==='jump'))
 await p.close()
}
async function slow(b){
 let delay=true
 const p=await open(b,'delayed',async p=>{
   await p.route('**/east.bin',async route=>{
     await p.waitForTimeout(1400)
     assert.equal(await p.evaluate(()=>!!window.wushanNext),false)
     await route.continue()
   })
   await p.route('**/pages/*.bin',async route=>{
     if(!delay)await p.waitForTimeout(350)
     await route.continue()
   })
 })
 delay=false
 await p.keyboard.press('e');await wait(p,()=>wushanNext.snapshot().ride)
 await p.keyboard.down('w'); await p.waitForTimeout(6100);await p.keyboard.up('w')
 await collect(p)
 assert.ok(p.log.final.x<705&&!p.log.final.events.some(e=>e.name.includes('recover')))
 await p.close()
}
if(process.argv[1]?.endsWith('/browser.mjs')){
 const b=await launch()
 try{
   for(const mode of process.argv.length>2?process.argv.slice(2):['desktop','touch','portrait','delayed']){
    if(mode==='desktop')await desktop(b)
    else if(mode==='delayed')await slow(b)
    else await touch(b,mode)
   }
 }finally{await b.close()}
}
