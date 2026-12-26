// SPDX-License-Identifier: MIT
// Two independent browser contexts exercise the delivered node CLI and HTML.
// No kernel/game writes, direct score patches, debug teleport or fake frames.
import {launch,enterWorld,wakeControls} from '../chrome.mjs'
import {spawn} from 'node:child_process'
import {journey,virtualPad,conversation} from './room-journey.mjs'
import {mkdirSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {once} from 'node:events'

const fieldMode=process.env.QA_MODE||'full'
const files=fieldMode==='files',port=process.env.QA_PORT||'14368'
const dir=resolve(process.env.QA_GAME||'local/playable')
const out=resolve(process.env.QA_OUT||'local/shared-qa')
mkdirSync(out,{recursive:true})
const server=spawn(process.execPath,[dir+'/wushan-room.mjs',files?'--files':'--game'],{env:{...process.env,ROOM_HOST:'127.0.0.1',ROOM_PORT:port},stdio:['ignore','pipe','pipe']})
const stamp=Date.now()
const log=(...a)=>console.log(Math.round((Date.now()-stamp)/100)/10,...a)
const metrics={},failures=[]
let browser,a,b
const button=(p,s)=>p.locator('[data-wl="'+s+'"]:visible,.exchange.passing [data-action="room-answer:'+s+'"]:visible').first()
const click=async(p,s)=>{const element=button(p,s);if(p===b)await element.tap({timeout:6500});else await element.click({timeout:6500})}
async function leave(p){
 if(await button(p,'leave').count()===0)await click(p,'back')
 await click(p,'leave')
 assert.equal((await state(p)).state,'online','leaving asks before releasing the seat')
 await click(p,'exit-room')
 await wait(p,'x.state==="offline"&&!x.visible')
}
async function quitMatch(p){
 if(p===b)await click(p,'quit');else await p.keyboard.press('x')
 await click(p,'quit-now')
}
async function shot(p,name){
 await p.mouse.move(-8,-8)
 await p.evaluate(()=>document.activeElement?.blur())
 await p.waitForTimeout(355)
 await p.screenshot({path:out+'/'+name+'.jpg',quality:91,animations:'disabled',timeout:11000})
}
async function visibleCourt(p,label){
 const data=await p.screenshot({type:'jpeg',quality:66})
 const fraction=await p.evaluate(async b64=>{
  const raw=Uint8Array.from(atob(b64),c=>c.charCodeAt(0))
  const pic=await createImageBitmap(new Blob([raw],{type:'image/jpeg'}))
  const c=document.createElement('canvas');c.width=144;c.height=82
  const g=c.getContext('2d');g.drawImage(pic,0,0,c.width,c.height);pic.close()
  const rgb=g.getImageData(0,0,c.width,c.height).data
  let green=0
  for(let i=0;i<rgb.length;i+=4)if(rgb[i+1]>rgb[i]+26&&rgb[i+2]>rgb[i]+8&&rgb[i+1]>45)green++
  return green*4/rgb.length
 },data.toString('base64'))
 metrics[label+'-green']=fraction
 assert.ok(fraction>.16,label+' gym floor should be in view: '+fraction)
}
const state=p=>p.evaluate(()=>window.wushan.room())
const snap=async(p,label)=>{
 let r=await state(p),f=r.frame
 const m=await p.evaluate(()=>({vis:document.visibilityState,stats:window.wushan.metrics().timing,overlay:window.wushan.overlay(),pos:window.wushan.data().actor?.p,menu:document.getElementById('wl-error').textContent,cue:document.querySelector('#wl-say')?.innerText,active:document.body.className}))
 const row={id:r.id,room:r.state,panel:r.visible,match:r.match,tick:f?.tick,actors:f?.actors?.map(i=>[i.name,i.mode,...i.p.map(n=>+n.toFixed(1))]),event:f?.events.at(-1),offer:f?.offer,game:f?.game,parcel:f?.parcel,...m}
 metrics[label]=row
 log(label,JSON.stringify(row).slice(0,690))
}
const wait=async(p,expr,ms=16000)=>p.waitForFunction('(()=>{const x=window.wushan?.room(),f=x?.frame,g=f?.game;return !!('+expr+')})()',null,{timeout:ms})
async function openPage(touch,url){
 const c=await browser.newContext({hasTouch:touch,viewport:touch?(process.env.QA_NARROW?{width:770,height:354}:{width:932,height:430}):{width:1380,height:812},isMobile:touch,deviceScaleFactor:1,permissions:touch?[]:['clipboard-write','clipboard-read']})
 const p=await c.newPage()
 if(fieldMode==='journey'&&!touch)await p.addInitScript(virtualPad)
 if(touch)b=p;else a=p
 p.setDefaultTimeout(50000)
 p.on('pageerror',e=>{const error=e.message.slice(0,300);failures.push(error);log('PAGEERROR',error)})
 p.on('console',m=>{if(m.type()==='error')log('browser error',m.text().slice(0,200))})
 await p.goto(url,{waitUntil:'domcontentloaded',timeout:120000})
 await enterWorld(p,touch)
 log('world ready',touch,await p.evaluate(()=>({vis:document.visibilityState,room:!!window.wushan.room,app:!!document.getElementById('wl-glass')})))
 return p
}
const openRoom=async p=>{if(!(await state(p)).visible)await p.keyboard.press('F2');await wait(p,'x.visible',4000)}

try{
 const url=await new Promise((win,lose)=>{
  server.stdout.once('data',buf=>{if(files&&String(buf).includes('ws://127.0.0.1:'+port+'/room'))return win(pathToFileURL(dir+'/wushan.html').href);const s=String(buf).match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0];if(!s)lose(Error('Missing address'));else win(s)})
  server.stderr.once('data',b=>lose(Error(String(b).slice(0,200))))
  server.once('error',lose)
 })
 log('loopback active',url)
 browser=await launch()
 a=await openPage(false,url)
 await a.waitForTimeout(950)
 await a.keyboard.press('p')
 const tile=a.locator('[data-action=room]:visible').first()
 await tile.waitFor({timeout:6500})
 await a.waitForTimeout(920)
 await shot(a,'00-phone')
 await tile.click({timeout:4000})
 await wait(a,'x.visible',3000)
 await shot(a,'01-invite')
 if(fieldMode==='conversation'){
  await conversation({a,url,openPage,openRoom,click,shot,wait,state,quitMatch,leave,log})
 }else if(fieldMode==='journey'){
  await journey({a,url,openPage,openRoom,click,shot,snap,wait,state,quitMatch,leave,log})
 }else if(fieldMode==='stand'){
  await click(a,'public')
  await a.waitForFunction(()=>document.querySelector('[data-wl=refresh]').getAttribute('aria-busy')==='false')
  await click(a,'filter-badminton')
  await click(a,'create-public')
  await wait(a,'f?.lobby?.open&&f.actors.length===1')
  await click(a,'spar')
  await wait(a,'x.match&&g?.phase==="ready"',32000)
  b=await openPage(true,url);await openRoom(b)
  await click(b,'public')
  await b.waitForFunction(()=>!!document.querySelector('button.wl-post'))
  await shot(b,'23-live-board')
  await b.locator('button.wl-post').first().tap()
  await wait(b,'f?.actors.length===3&&g?.players.length===1')
  await click(b,'watch')
  await wait(b,'x.watching&&!x.match',29000);await b.waitForTimeout(2450)
  assert.equal(await b.locator('[data-stroke]:visible').count(),0)
  await b.keyboard.press('j')
  await b.waitForTimeout(290)
  assert.equal((await state(a)).frame.game.hits,0)
  await shot(b,'24-stand');await visibleCourt(b,'stand')
  await a.keyboard.press('j')
  await wait(b,'g?.hits>=2',4500);await snap(b,'spectator')
  await click(b,'quit');await wait(b,'!x.watching&&!!g')
  assert.equal((await state(a)).match,true)
  await quitMatch(a);await wait(b,'!g')
  await openRoom(a);await click(a,'drill')
  await wait(a,'x.match&&g?.sport==="football"',39000)
  await openRoom(b);await click(b,'watch')
  await wait(b,'x.watching&&!x.match',39000)
  await b.waitForTimeout(3200)
  await a.keyboard.press('j');await wait(b,'g?.hits>0',3000)
  await shot(b,'25-stand-pitch')
  await quitMatch(a);await wait(b,'!x.watching&&!g')
  await openRoom(b);await leave(b)
  await openRoom(a);await leave(a)
 }else if(fieldMode==='hall'||fieldMode==='files'){
  const refresh=async p=>{
   await p.waitForFunction(()=>document.querySelector('[data-wl=refresh]').getAttribute('aria-busy')==='false')
   await click(p,'refresh')
   await p.waitForFunction(()=>document.querySelector('[data-wl=refresh]').getAttribute('aria-busy')==='false')
  }
  const remote='ws://127.0.0.1:'+port+'/room'
  const configure=async p=>{
   assert.equal((await state(p)).state,'offline')
   await click(p,'settings')
   await p.locator('#wl-address').fill(remote)
   await click(p,'save-address')
  }
  if(files)await configure(a)
  await click(a,'create')
  await wait(a,'x.id===f?.lobby?.owner&&!f.lobby.open')
  await snap(a,'private')
  b=await openPage(true,url);await openRoom(b)
  if(files)await configure(b)
  await click(b,'public')
  await b.waitForFunction(()=>document.querySelector('#wl-total').innerText.includes('共 0 间'))
  assert.equal(await b.locator('.wl-post').count(),0)
  await click(a,'manage');await click(a,'publish-badminton')
  await wait(a,'f?.lobby?.open&&f.lobby.topic==="badminton"')
  await shot(a,'17-open')
  await refresh(b)
  assert.equal(await b.locator('.wl-post').count(),1)
  await click(b,'filter-football')
  assert.equal(await b.locator('.wl-post').count(),0)
  await click(b,'filter-badminton');await shot(b,'18-browse')
  await click(a,'lock');await wait(a,'f?.lobby?.locked')
  // A stale listing cannot bypass a lock acquired after discovery.
  await click(b,'quick');await wait(b,'x.state==="failed"')
  await wait(a,'f?.actors.length===1')
  await b.waitForFunction(()=>!!document.querySelector('button.wl-post:disabled'))
  await shot(b,'19-locked')
  await click(a,'unlock');await wait(a,'!f?.lobby?.locked')
  await refresh(b);await click(b,'quick')
  await wait(b,'x.state==="online"&&f?.actors.length===2')
  await wait(a,'f?.actors.length===2')
  await snap(b,'joined');assert.equal(await b.locator('[data-wl=manage]').count(),0)
  await leave(a)
  await wait(b,'f?.lobby?.owner===x.id&&f.actors.length===1')
  await snap(b,'owner');await shot(b,'20-host')
  await click(b,'manage');await click(b,'hide')
  await wait(b,'!f?.lobby?.open')
  await openRoom(a);await click(a,'public');await a.waitForFunction(()=>document.querySelector('#wl-total').innerText.includes('共 0 间'))
  await click(a,'filter-football');await click(a,'create-public')
  await wait(a,'f?.lobby?.owner===x.id&&f.lobby.open&&f.lobby.topic==="football"')
  await leave(b)
  await openRoom(b);await click(b,'public')
  await b.waitForFunction(()=>document.querySelector('[data-wl=refresh]').getAttribute('aria-busy')==='false')
  await click(b,'filter-all')
  await b.setViewportSize({width:393,height:852});await b.waitForTimeout(760)
  await shot(b,'21-portrait')
  await b.locator('button.wl-post').first().tap({timeout:4400})
  await wait(b,'f?.actors.length===2&&f?.lobby?.topic==="football"')
  await shot(b,'22-team-portrait');await snap(b,'return')
  await leave(b);await leave(a)
  assert.equal((await state(a)).state,'offline')
 }else{
 await click(a,'create')
 await wait(a,'x.state==="online"&&f?.actors.length===1')
 await click(a,'back')
 await wakeControls(a,false)
 const shortcut=a.locator('#quick [data-action=room]')
 assert.equal(await shortcut.innerText(),'','room population is not a second widget over the game')
 assert.equal(await shortcut.locator('svg').count(),1)
 const seatLabel=await shortcut.getAttribute('aria-label')
 assert.match(seatLabel??'',/1 \/ 6 · F2$/)
 assert.equal(await shortcut.getAttribute('title'),seatLabel)
 await shot(a,'01b-one')
 await shortcut.click()
 await wait(a,'x.visible')
 await click(a,'share')
 await shot(a,'02-share')
 assert.equal(await a.locator('#wl-qr:visible').count(),0,'loopback URLs cannot be used on another device')
 await click(a,'copy')
 await a.waitForTimeout(250)
 const link=await a.evaluate(async()=>document.querySelector('#wl-copy').value||await navigator.clipboard.readText())
 assert.ok(link.startsWith(url+'#room=')&&link.length===url.length+38,'copy invitation')
 await click(a,'back')
 assert.ok(await a.evaluate(()=>!document.querySelector('#wl-copy').value&&!document.querySelector('#wl-qr').children.length),'dismissed invite cleared')
 b=await openPage(true,link)
 await wait(b,'x.visible',6000)
 await shot(b,'02b-join');assert.equal((await state(b)).state,'offline','reading an invitation does not join it')
 await click(b,'join')
 await wait(a,'f?.actors.length===2')
 await wait(b,'f?.actors.length===2')
 assert.notEqual((await state(a)).id,(await state(b)).id)
 await a.waitForTimeout(720)
 await snap(a,'two')
 const slots=(await state(a)).frame.actors
 assert.ok(Math.hypot(slots[0].p[0]-slots[1].p[0],slots[0].p[2]-slots[1].p[2])>.78,'safe spawn')
 await shot(a,'03-lobby');await shot(b,'04-lobby-touch')
 await click(b,'wave');await wait(a,'f?.events.some(e=>e.kind==="wave")')
 await click(a,'back');await a.waitForTimeout(280)
 await b.bringToFront()
 await b.waitForTimeout(150)
 await a.bringToFront()
 await a.keyboard.down('w');await a.waitForTimeout(1350);await a.keyboard.up('w')
 await wakeControls(b,true)
 await shot(b,'05-together')
 await b.locator('#quick [data-action=room]').tap({timeout:4500})
 await wait(b,'x.visible')
 await click(b,'back')
 await snap(b,'roam')
 if(['bird','full'].includes(fieldMode)){
  await openRoom(a);await click(a,'bird')
  await wait(b,'f?.offer?.sport==="badminton"')
  const accept=await b.waitForSelector('.exchange.passing [data-action="room-answer:accept"]')
  await b.waitForTimeout(1120)
  assert.ok(await accept.evaluate(el=>el.isConnected&&!el.closest('[hidden]')),'the invitation must not remount during its countdown')
  assert.equal(await b.locator('.exchange:visible').count(),1)
  assert.equal(await b.locator('#wl-invite,#wl-context,#wl-say:visible').count(),0)
  await shot(a,'06a-host')
  await shot(b,'06-offer')
  await click(b,'accept')
  await wait(a,'x.match&&g?.phase==="ready"',45000)
  await wait(b,'x.match&&g?.phase==="ready"',45000)
  await a.waitForTimeout(3200)
  await snap(a,'bird');await shot(a,'07-bird');await shot(b,'08-bird-touch')
  await visibleCourt(a,'bird');await visibleCourt(b,'birdTouch')
  await a.keyboard.press('j')
  await wait(b,'g?.hits>=1',3200)
  const reply=b.locator('[data-stroke=primary]')
  for(let n=0;n<18;n++){
   await reply.tap({timeout:1300})
   const g=(await state(a)).frame?.game
   if(!g||g.hits>=2||g.phase!=='live')break
   await b.waitForTimeout(45)
  }
  await snap(a,'rally')
  assert.ok((await state(a)).frame.game.hits>=2,'touch player returns the serve')
  await shot(a,'09-rally')
  await wait(a,'g?.score[0]+g?.score[1]>0',5200)
  await wait(b,'g?.score[0]+g?.score[1]>0',3500)
  assert.deepEqual((await state(a)).frame.game.score,(await state(b)).frame.game.score)
  await snap(b,'bird-score')
  await a.keyboard.press('Escape');await shot(a,'09-exit');await click(a,'resume')
  assert.equal((await state(a)).match,true,'dismiss exit and stay in the match')
  await quitMatch(a);await wait(b,'!g');await wait(a,'!g')
 }
 if(['doubles','full'].includes(fieldMode)){
  await openRoom(a);await click(a,'doubles')
  await wait(b,'f?.offer?.format==="doubles"')
  await click(b,'accept')
  await wait(a,'g?.doubles&&g?.phase==="ready"',34000)
  await wait(b,'x.match&&g?.doubles',34000)
  await b.waitForTimeout(1350)
  await shot(a,'09a-doubles');await snap(b,'doubles')
  await visibleCourt(a,'doubles');await visibleCourt(b,'doublesTouch')
  await a.keyboard.press('j')
  await wait(b,'g?.hits>=2',5200)
  await shot(b,'09b-doubles-touch')
  const rally=(await state(b)).frame
  assert.equal(rally.actors.filter(i=>i.bot).length,2)
  await quitMatch(a)
  await wait(b,'g?.players.length===1&&f.actors.filter(a=>a.bot).length===3')
  await quitMatch(b);await wait(b,'!g');await wait(a,'!g')
 }
 if(['football','full'].includes(fieldMode)){
  await openRoom(a);await click(a,'pair')
  await wait(b,'f?.offer?.sport==="football"');await click(b,'accept')
  await wait(a,'x.match&&g?.phase==="live"',48000)
  await wait(b,'x.match&&g?.phase==="live"',48000)
  await a.waitForTimeout(3050)
  await snap(a,'soccer')
  await shot(a,'10-football');await shot(b,'11-football-touch')
  const before=(await state(a)).frame
  assert.equal(before.actors.filter(x=>x.bot).length,8)
  assert.equal(before.actors.filter(x=>x.team===0).length,5)
  await a.keyboard.down('d');await a.keyboard.press('j');await a.keyboard.up('d')
  await wait(b,'f?.events?.some(e=>e.kind==="kick")',4000)
  const receiver=JSON.stringify((await state(b)).id)
  await Promise.all([wait(a,'g?.owner==='+receiver,4400),wait(b,'g?.owner===x.id',4400)])
  await shot(b,'12-pass');await snap(b,'pass')
  assert.equal((await state(a)).frame.game.owner,(await state(b)).id,'teammate controls the pass')
  await b.locator('[data-stroke=primary]').tap()
  await b.waitForTimeout(740)
  await a.keyboard.down('ShiftLeft');await a.keyboard.down('w');await a.waitForTimeout(1150)
  await a.keyboard.down('k');await a.waitForTimeout(450);await a.keyboard.up('k');await a.keyboard.up('w');await a.keyboard.up('ShiftLeft')
  await shot(a,'13-run');await snap(a,'soccer-end')
  await quitMatch(b)
  await wait(a,'g?.players.length===1&&f.actors.filter(a=>a.bot).length===9')
  await quitMatch(a);await wait(a,'!g');await wait(b,'!g')
 }
 if(['relay','full'].includes(fieldMode)){
  await openRoom(a);await click(a,'west')
  await openRoom(b);await click(b,'west')
  await wait(a,'f?.actors.every(p=>p.p[0]<-1139)',34000)
  await a.waitForTimeout(1600);await shot(a,'14-canteen')
  await click(a,'take');await wait(b,'f?.parcel')
  await click(a,'offer');await wait(b,'f?.parcel?.offerUntil')
  await b.waitForTimeout(580)
  await shot(a,'14a-give')
  await shot(b,'15-handover')
  await click(b,'receive');await wait(a,'f?.parcel?.accepted');await a.waitForTimeout(620);await shot(a,'15a-accepted')
  await openRoom(b);await click(b,'steps')
  await wait(b,'f?.actors.some(p=>p.id===x.id&&p.p[0]>97)',34000)
  await b.waitForTimeout(1550);await click(b,'deliver');await wait(a,'f?.parcel?.delivered')
  await snap(a,'errand');await shot(b,'16-received')
 }
 await openRoom(b);await leave(b)
 await wait(a,'f?.actors.length===1&&!g')
 await openRoom(a);await leave(a)
 assert.equal((await state(a)).state,'offline')
 }
 assert.deepEqual(failures,[])
 log('PASS')
}catch(err){
 log('FAIL',err.message.slice(0,580));process.exitCode=1
 for(const [p,label] of [[a,'host'],[b,'guest']])if(p)try{await snap(p,'failure-'+label);await shot(p,'failure-'+label)}catch{}
}finally{
 writeFileSync(out+'/results.json',JSON.stringify({ok:process.exitCode!==1,failures,metrics},null,2))
 await browser?.close()
 if(server.exitCode===null){server.kill('SIGTERM');await once(server,'exit')}
}
