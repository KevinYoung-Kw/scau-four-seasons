// SPDX-License-Identifier: MIT
import {launch} from './browser.mjs'
import {mkdirSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const b=await launch(),base=process.env.BASE||'http://127.0.0.1:46153/worlds/campus/',mode=process.argv[2]||'desktop'
const out=(process.env.OUTPUT||'local/v15/on-campus/')+mode+'/'
mkdirSync(out,{recursive:true})
const mobile=mode==='touch'||mode==='portrait'
const page=await b.newPage({viewport:mobile?mode==='touch'?{width:874,height:402}:{width:402,height:874}:{width:1440,height:880},hasTouch:mobile,isMobile:mobile,deviceScaleFactor:mobile?2:1})
const errors=[],screens=[],log={errors,screens}
page.on('pageerror',e=>{errors.push(e.message);console.error(e.stack?.slice(0,480))})
page.on('response',r=>{if(r.status()>=400)errors.push(r.url()+' '+r.status())})
page.on('console',e=>{if(e.type()==='error'){errors.push(e.text().slice(0,280));console.error(errors.at(-1))}})
const shot=async name=>{
 await page.mouse.move(-2,-2)
 await page.waitForTimeout(390)
 await page.screenshot({path:out+name+'.jpg',quality:95})
 screens.push(name)
}
const wait=async f=>page.waitForFunction(f,null,{timeout:14000})
const press=k=>page.keyboard.press(k)
const measure=()=>page.evaluate(()=>{
 const n=window.wushanNext?.game(),w=wushan.data().state?.actor??wushan.data().actor
 const times=window.times.slice().sort((a,b)=>a-b)
 const xyz=n&&[n.p.x,n.p.y,n.p.z]
 return {xyz,real:w?.p,seat:n?.seatIndex,ride:n?.ride,car:n?.car.speed,errors:n?.events.filter(x=>x.name.includes('recover')),label:n?.hint(),overlay:wushan.overlay(),frames:times.length,p50:times[times.length>>1],p95:times[Math.floor(times.length*.95)],max:times.at(-1)}
})
try{
 await page.goto(base+(mode==='baseline'?'?capture':'?movement=1&qa'+(process.env.VEHICLE?'&vehicle='+process.env.VEHICLE:'')))
 await page.mouse.move(-2,-2)
 await wait(()=>!!window.wushan)
 log.ready=await page.evaluate(()=>Math.round(performance.now()))
 console.log('ready',log.ready)
 await page.evaluate(()=>{
  let last=0;window.times=[]
  function frame(t){if(last)times.push(+(t-last).toFixed(1));last=t;requestAnimationFrame(frame)}
  requestAnimationFrame(frame)
 })
 await page.waitForTimeout(1080)
 await shot('entry')
 if(mode==='baseline'){assert.equal(await page.evaluate(()=>!!window.wushanNext),false)}
 else {
   log.residents=await page.evaluate(()=>{
     const s=wushanNext.game()
     return {added:s.others.length,testSeats:s.seats.length,practice:s.practice,original:Object.keys(wushan.data().state.social?.people??{}).length}
   })
   assert(!log.residents.added&&!log.residents.testSeats&&!log.residents.practice)
   log.start=await measure()
   console.log('start',log.start)
   if(mobile){
     await page.locator('[data-action="movement:use"]').tap()
     await wait(()=>wushanNext.game().ride)
     await shot('driver')
     await page.locator('[data-action="movement:use"]').tap()
     await wait(()=>!wushanNext.game().onBoard)
   }else if(mode==='rear'){
     await press('f');await wait(()=>wushanNext.game().ride);await shot('rear')
     assert(await page.evaluate(()=>wushanNext.game().rear))
     await press('c');await shot('interior')
     await press('c');await press('e')
     await wait(()=>!wushanNext.game().onBoard)
     await shot('leave')
   }else{
     await press('e');await wait(()=>wushanNext.game().ride)
     await shot('driver')
     await press('c');await page.waitForTimeout(850);await shot('interior')
     await press('c');await page.keyboard.down('w');await page.waitForTimeout(2300)
     await page.keyboard.up('w');await shot('drive')
     await page.keyboard.down('Space');await page.waitForTimeout(1650);await page.keyboard.up('Space')
     await press('e');await wait(()=>!wushanNext.game().onBoard)
     await shot('exit')
     await press('m');await wait(()=>wushan.overlay()==='map');await shot('map')
     await press('Escape');await page.waitForTimeout(580)
     await press('p');await page.waitForTimeout(620);await shot('phone')
     await press('Escape')
   }
   log.finish=await measure();console.log('finish',log.finish)
   assert.ok(log.finish.real&&Math.hypot(...log.finish.xyz.map((v,i)=>v-log.finish.real[i]))<.04)
 }
 assert.deepEqual(errors,[])
}catch(e){
 await shot('issue')
 console.log(await page.evaluate(()=>document.body.innerText.slice(0,280)))
 throw e
}finally{writeFileSync(out+'report.json',JSON.stringify(log,null,2));await b.close()}
