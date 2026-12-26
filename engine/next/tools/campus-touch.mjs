// SPDX-License-Identifier: MIT
// Real campus HUD and Chrome touch input. No synthetic game state, teleports or fixed-step shortcuts.
// node next/tools/campus-touch.mjs [portrait]
import {launch} from './browser.mjs'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'

const portrait=process.argv[2]==='portrait',mode=portrait?'portrait':'touch'
const dir=process.env.OUTPUT&&join(process.env.OUTPUT,mode)
if(dir)mkdirSync(dir,{recursive:true})
const browser=await launch()
const viewport=portrait?{width:402,height:874}:{width:874,height:402}
const p=await browser.newPage({viewport,hasTouch:true,isMobile:true,deviceScaleFactor:2})
const client=await p.context().newCDPSession(p)
const log={mode,viewport,errors:[],checks:[]}
p.on('pageerror',error=>log.errors.push(error.message))
p.on('response',r=>{if(r.status()>=400)log.errors.push(r.status()+' '+r.url())})
const wait=f=>p.waitForFunction(f,null,{timeout:17000})
const tap=selector=>p.locator(selector).tap({timeout:3500})
const use='[data-action="movement:use"]'
const check=async(name,capture=false)=>{
 const state=await p.evaluate(()=>{
   const g=wushanNext.game(),pad=document.querySelector('#touch-buttons')
   return {time:+g.time.toFixed(2),ride:g.ride,seat:g.seatIndex,speed:+g.car.speed.toFixed(3),brake:wushanNext.input.brake,
     hint:g.hint(),overlay:wushan.overlay(),visible:getComputedStyle(pad).opacity,buttons:[...pad.children].map(el=>el.textContent)}
 })
 log.checks.push({name,...state})
 console.log(name,state.hint,state.speed,state.overlay,state.visible,state.buttons.join('/'))
 if(dir&&capture){
   await p.mouse.move(-2,-2)
   await p.waitForTimeout(380)
   await p.screenshot({path:join(dir,name+'.jpg'),quality:95})
 }
 return state
}
const point=async(selector,id)=>{
 const r=await p.locator(selector).boundingBox()
 assert.ok(r,selector)
 return {id,x:r.x+r.width/2,y:r.y+r.height/2}
}
const send=(type,...touchPoints)=>client.send('Input.dispatchTouchEvent',{type,touchPoints})
const phone=async walking=>{
 await tap('#quick [data-action="phone"]')
 await wait(()=>wushan.overlay()==='home'&&Number(document.querySelector('#modal').style.getPropertyValue('--lift'))>=.999)
 assert.equal(await p.evaluate(()=>document.body.classList.contains('phone-walk')),walking)
 assert.equal(await p.locator('#stick').evaluate(e=>!!e.offsetWidth&&!e.closest('[inert]')),walking)
}
const stow=async()=>{
 await tap('#handset .phone-sleep')
 await wait(()=>!wushan.overlay()&&document.querySelector('#modal').hidden)
}
try{
 const url=new URL(process.env.BASE||'http://127.0.0.1:46153/worlds/campus/')
 url.searchParams.set('movement','1')
 url.searchParams.set('qa','1')
 await p.goto(url.href)
 await p.mouse.move(-2,-2)
 await wait(()=>!!window.wushan&&!!window.wushanNext?.game)
 log.version=await p.evaluate(()=>[...document.scripts].map(s=>s.src.split('/').at(-1)).find(s=>s?.startsWith('engine.')))
 await p.locator(use).waitFor({state:'visible'})
 await check('entry',true)
 // A swipe pans the scene. The existing camera button changes perspective.
 const yaw=await p.evaluate(()=>wushanNext.input.yaw)
 const look={id:1,x:viewport.width*.46,y:viewport.height*.45}
 await send('touchStart',look)
 await send('touchMove',{...look,x:look.x+66})
 await send('touchEnd')
 await wait(()=>wushanNext.input.lastLook>=0)
 assert(Math.abs(await p.evaluate(()=>wushanNext.input.yaw)-yaw)>.04)
 // Reverse a partial entry, then wait for the actual driver's action to return.
 await tap(use)
 await wait(()=>wushanNext.game().trip?.progress>.18)
 await phone(false)
 assert(await p.evaluate(()=>!!wushanNext.game().trip))
 await stow()
 await tap(use)
 await wait(()=>!wushanNext.game().onBoard&&document.querySelector('[data-action="movement:rear"]'))
 await check('interrupted')
 await tap(use)
 await wait(()=>wushanNext.game().ride)
 // Presence hides idle controls after 3050 ms. The driver still needs them.
 await p.waitForTimeout(3480)
 const driver=await check('driver',true)
 assert.equal(driver.visible,'1')
 assert.equal(driver.buttons[0],'刹车')
 assert.equal(driver.buttons[1],'下车')
 await phone(false)
 assert(await p.evaluate(()=>wushanNext.game().ride&&!wushanNext.game().trip))
 await stow()
 await tap('#quick [data-action="camera"]')
 await wait(()=>wushanNext.input.first)
 await check('interior',true)
 await tap('#quick [data-action="camera"]')
 await wait(()=>!wushanNext.input.first)
 const stick=await point('#stick',1),gas={...stick,y:stick.y-50}
 const brake=await point('.primary[data-hold="movement:brake"]',2)
 await send('touchStart',stick)
 await send('touchMove',gas)
 await wait(()=>wushanNext.game().car.speed>2.5)
 const moving=await check('moving')
 await send('touchStart',gas,brake)
 await wait(()=>wushanNext.input.brake&&wushanNext.game().car.brake)
 await send('touchMove',stick,brake)
 await wait(()=>Math.abs(wushanNext.game().car.speed)<.1)
 const stopped=await check('braked',true)
 assert(stopped.brake&&stopped.ride&&moving.speed>stopped.speed)
 await send('touchEnd')
 await wait(()=>!wushanNext.input.brake)
 await send('touchStart',brake)
 await wait(()=>wushanNext.input.brake)
 await send('touchCancel')
 await wait(()=>!wushanNext.input.brake)
 await tap(use)
 await wait(()=>!wushanNext.game().onBoard)
 await wait(()=>!!document.querySelector('[data-action="movement:jump"]'))
 await check('exit',true)
 await tap('#radar')
 await wait(()=>wushan.overlay()==='map')
 await check('map',true)
 await tap('#world-map [data-action="dismiss"]')
 await wait(()=>!wushan.overlay())
 await phone(true)
 await check('phone',true)
 await stow()
 await tap('[data-action="movement:jump"]')
 await wait(()=>!wushanNext.game().p.grounded)
 await wait(()=>wushanNext.game().p.grounded)
 await check('landed')
 await tap('[data-action="movement:rear"]')
 await wait(()=>wushanNext.game().ride&&wushanNext.game().rear&&!wushanNext.game().trip)
 await wait(()=>document.querySelector('[data-action="movement:use"]')?.textContent==='下车')
 const passenger=await check('rear',true)
 assert(!passenger.buttons.includes('刹车'))
 await tap(use)
 await wait(()=>!wushanNext.game().onBoard)
 await wait(()=>!!document.querySelector('[data-action="movement:jump"]'))
 await check('alighted')
 await phone(true)
 const origin=await p.evaluate(()=>wushanNext.game().p.point())
 const thumb=await point('#stick',1)
 await send('touchStart',thumb)
 await send('touchMove',{...thumb,y:thumb.y-39})
 await p.waitForFunction(({x,z})=>{
   const a=wushanNext.game().p
   return Math.hypot(a.x-x,a.z-z)>.3
 },origin,{timeout:3500})
 await send('touchEnd')
 assert.equal(await p.evaluate(()=>wushan.overlay()),'home')
 await check('phoneWalk')
 await stow()
 assert.deepEqual(log.errors,[])
 console.log(mode,log.version,'PASS')
}catch(error){
 log.errors.push(error.message)
 await check('issue',true).catch(()=>{})
 throw error
}finally{
 if(dir)writeFileSync(join(dir,'report.json'),JSON.stringify(log,null,2))
 await browser.close()
}
