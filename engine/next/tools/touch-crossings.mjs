// SPDX-License-Identifier: MIT
// Drive the existing mobile HUD with Chrome pointer events. Each visit
// places us at an ordinary campus start. No pose, time or body writes.
import {strict as assert} from 'node:assert'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {launch} from './browser.mjs'
const out=join(process.env.OUTPUT??'local/v15/touch-walk',new Date().toISOString().replaceAll(':','-'))
mkdirSync(out,{recursive:true})
const browser=await launch()
console.log(out)
async function run(portrait){
 const viewport=portrait?{width:402,height:874}:{width:874,height:402}
 const mode=portrait?'portrait':'landscape'
 const page=await browser.newPage({viewport,hasTouch:true,isMobile:true,deviceScaleFactor:2})
 const c=await page.context().newCDPSession(page)
 const trace={mode,viewport,browser:browser.version(),checks:[],errors:[]}
 page.on('pageerror',e=>trace.errors.push(e.message))
 page.on('response',r=>{if(r.status()>=400)trace.errors.push([r.status(),r.url()])})
 const send=(type,...touchPoints)=>c.send('Input.dispatchTouchEvent',{type,touchPoints})
 const point=async(selector,id)=>{
   const box=await page.locator(selector).boundingBox()
   assert(box,selector+' is not available')
   return {id,x:box.x+box.width/2,y:box.y+box.height/2}
 }
 const wait=(f,arg)=>page.waitForFunction(f,arg,{timeout:9400})
 const action=id=>'[data-action="movement:'+id+'"]'
 const tap=id=>page.locator(action(id)).tap({timeout:2100})
 const check=async(name,picture=false)=>{
   const status=await page.evaluate(()=>{
     const next=wushanNext,s=next.game(),p=s.p
     return {t:s.tick,at:p.point(),yaw:p.yaw,phase:p.climb?.phase,ground:p.grounded,view:next.input.yaw,
       events:s.events.filter(e=>e.who===0).slice(-14).map(e=>e.name)}
   })
   trace.checks.push({name,...status})
   console.log(mode,name,status.t,status.phase??'free',status.events.join('/'))
   if(picture){
     await page.mouse.move(-3,-3)
     await page.screenshot({path:join(out,mode+'-'+name+'.jpg'),quality:93})
   }
   return status
 }
 const visit=async([x,y,z,yaw])=>{
   await page.evaluate(({p,yaw})=>wushan.command({type:'visit',p,yaw}),{p:[x,y+.06,z],yaw:yaw+Math.PI})
   await wait(([x,y,z])=>{const p=wushanNext.game().p;return p.grounded&&Math.hypot(p.x-x,p.y-y,p.z-z)<.098},[x,y,z])
   // A visit can set the coordinates before the district and its controls
   // are ready. Wait for simulation at the destination, even on a cold load.
   const arrived=await page.evaluate(()=>wushanNext.game().tick)
   await wait(tick=>{
     const {journey,transit}=wushan.metrics()
     const stick=document.querySelector('#stick'),box=stick?.getBoundingClientRect()
     return wushanNext.game().tick>tick&&!journey.pending&&!transit?.active&&box&&
       stick.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2))
   },arrived)
 }
 const stick=async()=>{
   const base=await point('#stick',1),run={...base,y:base.y-52}
   await send('touchStart',base);await send('touchMove',run)
   return run
 }
 try{
   const url=new URL(process.env.BASE||'http://127.0.0.1:4187/worlds/campus/')
   url.searchParams.set('movement','1');url.searchParams.set('qa','1')
   await page.goto(url.href)
   await page.mouse.move(-2,-2)
   // Initial campus compilation is not a movement deadline.
   await page.waitForFunction(()=>!!window.wushan?.command&&!!window.wushanNext?.game&&
     !document.querySelector('#boot'),null,{timeout:60000})
   await page.locator(action('use')).waitFor({state:'visible'})
   trace.build=await page.evaluate(()=>performance.getEntriesByType('resource').map(r=>new URL(r.name).pathname).find(p=>/\/engine\.[0-9a-f]+\.js$/.test(p)))
   await visit([701.5,-.255,485.75,0])
   await check('approach')
   const thumb=await stick()
   await wait(()=>wushanNext.game().p.z>487.46)
   await send('touchStart',thumb,await point(action('jump'),2))
   await page.waitForTimeout(55)
   await send('touchEnd')
   await stick()
   await wait(()=>wushanNext.game().p.climb?.airStart)
   await send('touchEnd')
   await wait(()=>wushanNext.game().p.climb?.phase==='hang')
   await page.waitForTimeout(330)
   const held=await check('hold',true)
   assert.deepEqual(await page.locator('#touch-buttons button').evaluateAll(a=>a.map(b=>b.getAttribute('aria-label'))),['攀上','松手'])
   const hand={id:3,x:viewport.width*.493,y:viewport.height*.351}
   await send('touchStart',hand)
   for(let i=1;i<=8;i++)await send('touchMove',{...hand,x:hand.x-10*i})
   await send('touchEnd')
   await wait(y=>Math.abs(wushanNext.input.yaw-y)>.06,held.view)
   const orbit=await check('orbit')
   assert(orbit.phase==='hang'&&Math.abs(held.at.y-orbit.at.y)<.003)
   await tap('low')
   await wait(()=>{const a=wushanNext.game().p;return a.grounded&&!a.climb&&!a.landing})
   const drop=await check('release',true)
   assert(drop.events.includes('ledge.drop')&&drop.at.z<489.55&&drop.at.y<.2)
   await tap('jump')
   await wait(()=>wushanNext.game().p.climb?.phase==='hang')
   await tap('jump')
   await wait(()=>wushanNext.game().events.some(e=>e.name==='ledge.done'))
   await page.waitForTimeout(320)
   const top=await check('on-top',true)
   assert(top.ground&&top.at.y>2.19&&top.at.z>489.55)
   await visit([84.38,.6882,452.83,Math.PI])
   const ahead=await stick()
   await wait(()=>wushanNext.game().p.z<451.12)
   await send('touchStart',ahead,await point(action('jump'),2))
   await page.waitForTimeout(55)
   await send('touchEnd')
   await stick()
   await wait(()=>wushanNext.game().p.climb?.kind==='vault')
   await send('touchEnd')
   await wait(()=>{const p=wushanNext.game().p;return p.grounded&&!p.climb&&!p.landing})
   const rail=await check('rail',true)
   assert(rail.events.includes('vault.clear')&&rail.events.includes('land')&&rail.at.z<448.48)
   assert(!trace.checks.some(s=>s.events.includes('support.recover')))
   assert.deepEqual(trace.errors,[])
   console.log(mode,'PASS')
 }catch(err){
   trace.errors.push(String(err))
   await check('issue',true).catch(()=>{})
   throw err
 }finally{
   writeFileSync(join(out,mode+'.json'),JSON.stringify(trace,null,2))
   await page.close()
 }
}
try{await run(false);await run(true)}finally{await browser.close()}
