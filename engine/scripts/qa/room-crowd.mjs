// SPDX-License-Identifier: MIT
// Exercise the *delivered* room server and actual campus renderer. Five
// regular WebSocket clients walk in front of the player, leave the field
// of view and return. No shared hosts, save edits or injected game frames.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdirSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {WebSocket} from 'ws'
import {enterWorld,launch} from '../chrome.mjs'

const root=resolve(process.env.QA_GAME||'local/playable')
const out=resolve(process.env.QA_OUT||'local/room-crowd')
const port=process.env.QA_PORT||'14538'
const touch=process.env.QA_TOUCH==='1'
const host='127.0.0.1'
mkdirSync(out,{recursive:true})
const server=spawn(process.execPath,[root+'/wushan-room.mjs','--game'],{
  env:{...process.env,ROOM_HOST:host,ROOM_PORT:port},stdio:['ignore','pipe','pipe']})
const peers=[],errors=[],results={}
let browser,loop
try{
  const url='http://'+host+':'+port+'/'
  const [ready]=await Promise.race([once(server.stdout,'data'),once(server.stderr,'data'),once(server,'exit')])
  assert.ok(String(ready).includes(url),'local server must be ready')
  browser=await launch()
  const page=await browser.newPage({viewport:touch?{width:932,height:430}:{width:1440,height:810},
    deviceScaleFactor:1,hasTouch:touch,isMobile:touch})
  page.on('pageerror',e=>errors.push(e.message.slice(0,120)))
  let hello,invite,workers=0
  page.on('worker',()=>workers++)
  page.on('websocket',s=>{
    assert.equal(new URL(s.url()).hostname,host)
    s.on('framesent',({payload})=>{
      const msg=JSON.parse(String(payload))
      if(msg.type==='hello')hello={v:msg.v,mods:msg.mods,world:msg.world}
    })
    s.on('framereceived',({payload})=>{
      const msg=JSON.parse(String(payload))
      if(msg.type==='welcome')invite=msg.invite
    })
  })
  await page.goto(url,{waitUntil:'domcontentloaded',timeout:120000})
  await enterWorld(page,touch)
  await page.keyboard.press('F2')
  const click=async id=>{
    const element=page.locator('[data-wl="'+id+'"]:visible').first()
    if(touch)await element.tap({timeout:8500})
    else await element.click({timeout:8500})
  }
  await click('create')
  await page.waitForFunction(()=>window.wushan.room()?.frame?.actors.length===1)
  await click('back')
  await page.mouse.move(-80,-80)
  await page.waitForFunction(()=>!window.wushan.room().visible)
  assert.ok(invite&&hello)
  const anchor=await page.evaluate(()=>window.wushan.room().frame.actors[0])
  const {yaw,p}=anchor
  let side=1,frame=0
  const poses=[['jun','part','pine'],['ning','tail','varsity'],['lin','bob','sprig'],['qiao','fringe','mist'],['jun','sweep','relay']]
  function move(){
    for(const [i,ws] of peers.entries()){
      if(ws.readyState!==WebSocket.OPEN)continue
      const [look,hair,attire]=poses[i]
      const depth=side*(6.8+Math.sin(.105*frame+i)),lateral=(i-2)*1.85
      const at=[p[0]-Math.sin(yaw)*depth+Math.cos(yaw)*lateral,p[1],p[2]-Math.cos(yaw)*depth-Math.sin(yaw)*lateral]
      ws.send(JSON.stringify({type:'input',seq:frame+1,input:{op:'pose',p:at,yaw:yaw+Math.PI,
        look,hair,attire,height:165+i*4,speed:1.25,mode:'foot'}}))
    }
    frame++
  }
  const profile=async(name,ms,begin)=>{
    const measuring=page.evaluate(async duration=>{
      const times=[],long=[],start=performance.now()
      let prev=start
      const obs=new PerformanceObserver(list=>long.push(...list.getEntries().map(x=>x.duration)))
      obs.observe({type:'longtask'})
      await new Promise(done=>requestAnimationFrame(function tick(){
        const t=performance.now()
        times.push(t-prev)
        prev=t
        if(t-start>=duration)done()
        else requestAnimationFrame(tick)
      }))
      obs.disconnect()
      times.shift();times.sort((a,b)=>a-b)
      const q=p=>+times[Math.floor((times.length-1)*p)].toFixed(2)
      return {n:times.length,ms:[q(.5),q(.95),q(.99),q(1)],late:times.filter(x=>x>25).length,over50:times.filter(x=>x>50).length,
        tasks:long.length,longest:Math.max(0,...long),seats:window.wushan.room().frame?.actors.length}
    },ms)
    const [sample]=await Promise.all([measuring,begin?.()])
    results[name]=sample
    console.log(name,JSON.stringify(results[name]))
    assert.equal(results[name].seats,name==='solo'?1:6)
    if(['near','back','return'].includes(name))await page.screenshot({path:out+'/'+name+'.jpg',quality:93})
  }
  await profile('solo',2500)
  await profile('join',2700,async()=>{
    for(let n=0;n<5;n++){
      const ws=new WebSocket('ws://'+host+':'+port+'/room',{origin:new URL(url).origin,handshakeTimeout:3000})
      await once(ws,'open')
      const greeting=once(ws,'message')
      ws.send(JSON.stringify({type:'hello',...hello,invite}))
      const result=JSON.parse(String((await greeting)[0]))
      assert.equal(result.type,'welcome','seat '+(n+2)+' / '+(result.error??result.code??result.type))
      peers.push(ws)
    }
    move();loop=setInterval(move,84)
  })
  await profile('near',4000)
  side=-1
  await profile('back',3200)
  side=1
  await profile('return',3200)
  clearInterval(loop)
  for(const ws of peers)ws.close()
  assert.deepEqual(errors,[])
  writeFileSync(out+'/cadence.json',JSON.stringify({touch,workers,...results},null,2))
}finally{
  clearInterval(loop)
  for(const ws of peers)ws.terminate()
  await browser?.close()
  if(server.exitCode===null&&server.signalCode===null){
    const closed=once(server,'close')
    server.kill('SIGTERM')
    await closed
  }
}
