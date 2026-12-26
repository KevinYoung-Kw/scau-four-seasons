// SPDX-License-Identifier: MIT
// Two real, isolated desktop clients and a third touch client for the only rear seat.
// QA_BOUNDARIES=1 tests contested steering, independent camera, save imports and driver exit.
// QA_ANGLES=1 pairs five bike and sedan first-person views with a third observer.
// QA_MOVING=1 tests both rider exits while the bike is rolling.
// QA_SEDAN=1 uses the front and rear doors of the teaching district sedan.
// Set QA_GAME to a local package, QA_PORT to a free port, and QA_OUT to a fresh
// output directory. QA_BASELINE=1 verifies the missing-bike regression in an old package.
// Only the normal Agent visit, look and summon commands stage the test.
// Boarding, steering and leaving the vehicle always use player controls.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {launch,enterWorld,cleanShot,wakeControls} from '../chrome.mjs'

const root=resolve(process.env.QA_GAME||'local/playable')
const out=resolve(process.env.QA_OUT||join(process.env.WUSHAN_SCRATCH||'local','room-ride'))
const port=process.env.QA_PORT||'14941'
const host='127.0.0.1',url='http://'+host+':'+port+'/'
const baseline=process.env.QA_BASELINE==='1'
const sedan=process.env.QA_SEDAN==='1'
const moving=process.env.QA_MOVING==='1'
const angles=process.env.QA_ANGLES==='1'
const boundaries=process.env.QA_BOUNDARIES==='1'
assert.ok([baseline,sedan,moving,angles,boundaries].filter(Boolean).length<2,'use one room ride mode per run')
const sedanId='fleet.street.teaching-sedan'
let vehicleId=sedan?sedanId:'fleet.blue'
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[2]-b[2])
const errors=[],metrics={}
const safeError=e=>String(e.message).replace(/[A-Za-z0-9_-]{32,}/g,'[redacted]').slice(0,380)
const start=Date.now()
const log=(...args)=>console.log(((Date.now()-start)/1000).toFixed(1),...args)
mkdirSync(out,{recursive:true})
const server=spawn(process.execPath,[join(root,'wushan-room.mjs'),'--game'],{
  env:{...process.env,ROOM_HOST:host,ROOM_PORT:port},stdio:['ignore','pipe','pipe']})
let browser,invite,a,b,c
const room=p=>p.evaluate(()=>window.wushan.room())
const click=(p,key)=>{
  const el=p.locator('[data-wl="'+key+'"]:visible').first()
  return p===c&&!angles?el.tap({timeout:8000}):el.click({timeout:8000})
}
const shot=(p,name)=>cleanShot(p,join(out,name+'.png'))
async function openPage(link,touch=false){
  const viewport=touch?{width:932,height:430}:{width:1440,height:810}
  const context=await browser.newContext({viewport,locale:'zh-CN',hasTouch:touch,isMobile:touch,deviceScaleFactor:1})
  const p=await context.newPage()
  p.setDefaultTimeout(120000)
  await context.route(u=>/^https?:$/.test(u.protocol)&&u.origin!==new URL(url).origin,r=>r.abort())
  await context.routeWebSocket(u=>u.href!=='ws://'+host+':'+port+'/room',ws=>ws.close())
  p.on('pageerror',e=>errors.push(safeError(e)))
  p.on('websocket',socket=>{
    if(socket.url()!=='ws://'+host+':'+port+'/room')errors.push('Unexpected socket endpoint')
    socket.on('framereceived',({payload})=>{
      if(!invite&&typeof payload==='string'){
        const msg=JSON.parse(payload)
        if(msg.type==='welcome')invite=msg.invite
      }
    })
  })
  await p.goto(link,{waitUntil:'domcontentloaded',timeout:120000})
  await enterWorld(p,touch)
  await p.waitForFunction(()=>!!window.wushan.room()&&!document.querySelector('.admission'))
  p.setDefaultTimeout(10000)
  return p
}
async function setup(){
  const [ready]=await Promise.race([once(server.stdout,'data'),once(server.stderr,'data'),once(server,'exit')])
  assert.ok(String(ready).includes(url),'local room server must be ready')
  log('Local room',server.pid,url)
  browser=await launch()
  metrics.browser=browser.version()
  a=await openPage(url)
  await a.keyboard.press('F2')
  await click(a,'create')
  await a.waitForFunction(()=>window.wushan.room().frame?.actors.length===1)
  assert.ok(invite)
  await click(a,'back')
  log('Driver ready')
  b=await openPage(url+'#room='+invite)
  await click(b,'join')
  await Promise.all([a,b].map(p=>p.waitForFunction(()=>window.wushan.room().frame?.actors.length===2)))
  await click(b,'back')
  for(const p of [a,b]){
    await p.waitForFunction(()=>!window.wushan.room().visible)
    await p.mouse.move(-10,-10)
    await p.evaluate(()=>document.activeElement?.blur())
  }
  const [driver,guest]=await Promise.all([room(a),room(b)])
  assert.notEqual(driver.id,guest.id)
  if(!baseline)assert.ok(driver.sharedVehicles&&guest.sharedVehicles,'room did not negotiate shared vehicles')
  log('Two players ready')
}
const command=(p,cmd)=>p.evaluate(c=>window.wushan.command(c),cmd)
async function snapshot(p){
  return p.evaluate(id=>{
    const w=window.wushan,r=w.room(),live=w.actor(),s=w.data(),actor=s.state.actor,v=s.state.vehicles[id]
    return {self:r.id,online:r.state,tick:r.frame?.tick,actors:r.frame?.actors?.map(({id,p,yaw,mode,speed})=>({id,p,yaw,mode,speed})),
      vehicles:r.frame?.vehicles,renderedVehicles:r.renderedVehicles,passenger:r.passenger,missing:r.frame?.missing,
      savedActor:{p:actor.p},
      actor:{p:live.p??actor.p,yaw:actor.yaw,pitch:actor.pitch,riding:actor.riding,seated:actor.seated,
        transition:actor.transition?.kind,camera:live.camera.view,focus:live.focus,control:live.control,passenger:live.passenger},
      liveVehicle:w.nearby(7).find(e=>e.id===id),
      savedVehicle:{p:s.objects[id].p,yaw:v.yaw,speed:v.speed,odometer:v.odometer},
      recent:w.events(0).events.filter(e=>/vehicle\.|command.rejected|actor.travelled/.test(e.type)).slice(-3)}
  },vehicleId)
}
async function record(name){
  const [driver,guest,touch]=await Promise.all([snapshot(a),snapshot(b),c&&snapshot(c)])
  metrics[name]=angles?{driver,guest,observer:touch}:{driver,guest,touch}
  log(name,'metres',driver.savedVehicle.odometer.toFixed(2),'seats',guest.vehicles?.[0]?.passengers??[])
  for(const s of [driver,guest,touch])if(s?.passenger){
    const {id,p,eye}=s.passenger
    assert.equal(s.actor.control,'seat')
    assert.equal(s.actor.passenger,id)
    assert.deepEqual(s.actor.p,p,'Agent and local rider agree')
    assert.ok(eye?.every(Number.isFinite)&&eye[1]-p[1]>.8&&eye[1]-p[1]<1.85,'eye is above the passenger seat')
  }
  return metrics[name]
}
async function bluePixels(page,file){
  // Below the helmet, crop out the map, clothing of passers-by and parked
  // bikes. Count the painted panel in the actual, unaltered browser frame.
  return page.evaluate(async data=>{
    const png=Uint8Array.from(atob(data),c=>c.charCodeAt(0))
    const frame=await createImageBitmap(new Blob([png],{type:'image/png'}))
    const canvas=document.createElement('canvas')
    canvas.width=328;canvas.height=174
    const g=canvas.getContext('2d')
    g.drawImage(frame,-556,-402);frame.close()
    const rgb=g.getImageData(0,0,328,174).data
    let blue=0
    for(let i=0;i<rgb.length;i+=4){
      const b=rgb[i+2]
      if(b>60&&b>rgb[i]+44&&b>rgb[i+1]+22)blue++
    }
    return blue
  },readFileSync(file).toString('base64'))
}
async function positionBy(driver,side,back=0,page=b){
  const {p,yaw}=driver.vehicles?.[0]??driver.actor??driver
  const at=[p[0]+Math.cos(yaw)*side+Math.sin(yaw)*back,p[1]+.06,
    p[2]-Math.sin(yaw)*side+Math.cos(yaw)*back]
  const look=Math.atan2(at[0]-p[0],at[2]-p[2])
  const id=(await room(page)).id
  await command(page,{type:'visit',p:at,yaw:look,pitch:side>2?-.21:-.34})
  await a.waitForFunction(({at,id})=>{
    const r=window.wushan.room(),other=r.frame.actors.find(i=>i.id===id)
    return other&&Math.hypot(other.p[0]-at[0],other.p[2]-at[2])<.14
  },{at,id},{timeout:7000})
}
async function witness(driver,suffix){
  await positionBy(driver,3.05,1.0)
  if((await b.evaluate(()=>window.wushan.actor().camera.view))!=='first')await b.keyboard.press('c')
  await b.waitForFunction(()=>window.wushan.actor().camera.view==='first')
  await b.waitForTimeout(950)
  const pair=await record('side-'+suffix)
  const guest=pair.guest,rider=guest.actors.find(i=>i.id===pair.driver.self)
  assert.equal(rider.mode,'ride')
  assert.ok(dist(rider.p,pair.driver.savedVehicle.p)<.18,'rider remains at the actual bike position')
  assert.ok(Math.abs(dist(guest.actor.p,rider.p)-3.2)<.18,'observer is beside the bike')
  if(baseline){
    assert.equal(guest.vehicles,undefined,'baseline must predate vehicle replication')
    assert.ok(dist(guest.savedVehicle.p,rider.p)>2.4,'no local bike under the other rider')
  }else{
    assert.equal(guest.vehicles.length,1)
    const v=guest.vehicles[0]
    assert.equal(v.id,vehicleId)
    assert.equal(v.driver,pair.driver.self)
    assert.deepEqual(v.passengers,[])
    assert.ok(dist(v.p,pair.driver.savedVehicle.p)<.08,'reported bike is at the physical bike')
    const shown=guest.renderedVehicles.filter(x=>x.visible&&x.id===vehicleId&&x.driver===v.driver)
    assert.equal(shown.length,1,'one visible remote bike')
    assert.ok(dist(shown[0].p,v.p)<.08,'remote mesh follows the bike after settling')
    assert.ok(dist(guest.liveVehicle.p,v.p)<.08,'physical chassis follows the received pose')
  }
  await Promise.all([shot(a,'driver-'+suffix),shot(b,'witness-'+suffix)])
  for(const [who,page] of [['driver',a],['witness',b]]){
    const blue=await bluePixels(page,join(out,who+'-'+suffix+'.png'))
    metrics['side-'+suffix][who+'BluePixels']=blue
    if(who==='witness'&&baseline)assert.ok(blue<60,'expected unpainted space under the remote rider')
    else assert.ok(blue>100,who+' is missing visible blue bodywork: '+blue)
  }
  return pair
}
async function drive(length,withPassenger=false){
  const before=await snapshot(a)
  if(withPassenger)await a.keyboard.down('d')
  await a.keyboard.down('w')
  try{
    if(withPassenger)await follow(before,length)
    else await b.waitForFunction(({p,id,m})=>{
      const other=window.wushan.room().frame.actors.find(i=>i.id===id)
      return other?.mode==='ride'&&Math.hypot(other.p[0]-p[0],other.p[2]-p[2])>=m
    },{p:before.actor.p,id:before.self,m:length},{timeout:10500})
  }finally{
    await a.keyboard.up('w')
    if(withPassenger)await a.keyboard.up('d')
  }
  await brake()
  const after=await snapshot(a)
  assert.ok(after.savedVehicle.odometer-before.savedVehicle.odometer>=length-.15,'real wheel travel')
  assert.ok(Math.abs(after.savedVehicle.speed)<.15,'brake must stop the driver')
  return after
}
async function brake(){
  await a.keyboard.down('Space')
  try{
    await a.waitForFunction(()=>{
      const r=window.wushan.room()
      return r.frame.actors.some(i=>i.id===r.id&&i.mode==='ride'&&Math.abs(i.speed)<.04)
    },null,{timeout:6400})
  }finally{await a.keyboard.up('Space')}
}
async function summonAndMount(){
  await command(a,{type:'summon',id:vehicleId})
  await a.waitForFunction(id=>window.wushan.actor().focus?.id===id,vehicleId,{timeout:8000})
  await record('summoned')
  await a.keyboard.press('f')
  await a.waitForFunction(()=>window.wushan.actor().control==='vehicle',null,{timeout:8000})
  await b.waitForFunction(()=>window.wushan.room().frame.actors.some(i=>i.mode==='ride'),null,{timeout:6000})
  const driver=await snapshot(a)
  assert.equal(driver.actor.riding,vehicleId)
  return driver
}
async function stage(){
  await command(a,{type:'look',yaw:-Math.PI,pitch:-.115})
  const driver=await summonAndMount()
  await witness(driver,'start')
  const stopped=await drive(4.8)
  await witness(stopped,'stop')
  return stopped
}
async function follow(before,length){
  const trace=metrics.follow=[]
  const end=Date.now()+12000
  let moved=0,turned=false
  while(moved<length){
    assert.ok(Date.now()<end,'driver and passenger must move together')
    const r=await room(b),v=r.frame.vehicles?.[0]
    assert.equal(v?.id,vehicleId)
    assert.equal(v.driver,before.self)
    assert.deepEqual(v.passengers,[r.id])
    assert.equal(r.passenger?.driver,v.driver)
    const me=r.frame.actors.find(i=>i.id===r.id),mesh=r.renderedVehicles.find(i=>i.id===vehicleId&&i.visible)
    assert.equal(me.mode,'ride')
    assert.ok(mesh,'bike stayed visible to the moving passenger')
    const gap=dist(me.p,v.p),localGap=dist(r.passenger.p,mesh.p)
    assert.ok(localGap>.42&&localGap<.9,'the local passenger stays on the rendered bike')
    assert.ok(gap>.42&&gap<.9,'pillions stay over the back wheel')
    const back=(me.p[0]-v.p[0])*Math.sin(v.yaw)+(me.p[2]-v.p[2])*Math.cos(v.yaw)
    assert.ok(back>.42,'rear rider stays behind the driver')
    moved=dist(v.p,before.actor.p)
    if(!turned&&Math.abs(v.steer)>.07&&moved>.13){
      await a.keyboard.up('d')
      turned=true
    }
    if(trace.at(-1)?.tick!==r.frame.tick)trace.push({tick:r.frame.tick,bike:v.p,passenger:me.p,
      local:r.passenger.p,localGap,mesh:mesh.p,speed:v.speed,gap,travel:v.travel,yaw:v.yaw,steer:v.steer})
    if(moved<length)await b.waitForTimeout(62)
  }
  assert.ok(turned,'passenger received the steering input')
  assert.ok(trace.length>=3,'received multiple independent movement samples')
  assert.ok(dist(trace[0].passenger,trace.at(-1).passenger)>length-.55)
  assert.ok(trace.some(t=>t.speed>1.2&&t.travel>trace[0].travel+.7))
}

// Every player must receive the same seat owner. A join in progress can
// send the actor before its corresponding vehicle, so sample settled frames.
async function seats(who){
  const expected=Array.isArray(who)?who:who?[who]:[]
  await Promise.all([a,b,c].filter(Boolean).map(p=>p.waitForFunction(({vehicleId,expected})=>{
    const r=window.wushan.room(),v=r.frame?.vehicles?.find(v=>v.id===vehicleId)
    if(!v||v.passengers.length!==expected.length||expected.some((id,i)=>id!==v.passengers[i]))return false
    const slot=expected.indexOf(r.id)
    if(slot>=0)return r.passenger?.driver===v.driver&&r.passenger.id===vehicleId&&r.passenger.slot===slot
    return !r.passenger
  },{vehicleId,expected})))
}
async function approach(driver,page=b,side=1){
  await positionBy(driver,side*.97,.48,page)
  await page.waitForFunction(id=>window.wushan.room().renderedVehicles.some(v=>v.id===id&&v.visible),vehicleId)
}
async function released(page){
  await page.waitForFunction(()=>{
    const w=window.wushan,r=w.room()
    return !r.passenger&&w.actor().control==='body'&&r.frame.actors.find(i=>i.id===r.id)?.mode==='foot'
  })
}
async function dismount(page){
  await page.keyboard.press('f')
  await seats('')
  await released(page)
}
async function rideHint(label){
  const key=b.locator('#interaction [data-action="room-ride"]:visible')
  await key.filter({hasText:label}).waitFor()
  assert.equal(await key.locator('kbd').innerText(),'F','keyboard ride hint')
}
async function asPassenger(driver){
  const id=(await room(b)).id
  // Move the live camera with an actual wheel event before entering a seat.
  if((await b.evaluate(()=>window.wushan.actor().camera.view))==='first')await b.keyboard.press('c')
  await b.mouse.move(710,350)
  await b.mouse.wheel(0,90)
  await b.mouse.move(-10,-10)
  // Walk from the side camera into boarding range using the normal collider.
  await b.keyboard.down('w')
  try{
    await b.waitForFunction(id=>window.wushan.nearby(1.86).some(x=>x.id===id),vehicleId)
  }finally{await b.keyboard.up('w')}
  await rideHint(/坐后座|乘坐/)
  await shot(b,'approach')
  await b.keyboard.press('f')
  await seats(id)
  await rideHint(/下车/)
  await record('boarded')
  await Promise.all([shot(a,'two-driver'),shot(b,'two-passenger')])
  await b.keyboard.press('c')
  await b.waitForFunction(()=>window.wushan.actor().camera.view==='first')
  await shot(b,'passenger-first')
  await b.keyboard.press('c')
  await b.waitForFunction(()=>window.wushan.actor().camera.view==='third')
  const stopped=await drive(3.2,true)
  await b.waitForFunction(({id,p})=>{
    const r=window.wushan.room(),shown=r.renderedVehicles.find(v=>v.id===id&&v.visible)
    return shown&&Math.hypot(shown.p[0]-p[0],shown.p[2]-p[2])<.12
  },{id:vehicleId,p:stopped.actor.p})
  await seats(id)
  const {guest}=await record('arrived')
  // The other player's private copy of this vehicle never acquired a driver.
  assert.ok(!guest.actor.riding&&guest.savedVehicle.odometer===0)
  assert.ok(guest.liveVehicle?.distance<1.3,'physical passenger moved with the bike')
  assert.ok(dist(guest.savedVehicle.p,guest.liveVehicle.p)>5,'the original vehicle in the save is unchanged')
  assert.ok(dist(guest.savedActor.p,metrics.boarded.guest.savedActor.p)<.02,'solo spawn stays at the boarding point')
  assert.ok(dist(guest.actor.p,guest.savedActor.p)>2,'network seat moved away from the solo spawn')
  await shot(b,'arrived')
  await dismount(b)
  const feet=await snapshot(b)
  assert.ok(dist(stopped.actor.p,feet.actor.p)<3,'passenger exits beside the current stop')
  assert.ok(dist(driver.actor.p,feet.actor.p)>2,'passenger cannot rubber-band to the pickup')
  const from=feet.actor.p
  await b.keyboard.down('s')
  try{
    await a.waitForFunction(({id,from})=>{
      const who=window.wushan.room().frame.actors.find(x=>x.id===id)
      return who?.mode==='foot'&&Math.hypot(who.p[0]-from[0],who.p[2]-from[2])>.56
    },{id,from},{timeout:4500})
  }finally{await b.keyboard.up('s')}
  await record('guest-off')
  return stopped
}

async function leave(page){
  await page.keyboard.press('F2')
  await click(page,'leave')
  await click(page,'exit-room')
  await page.waitForFunction(()=>window.wushan.room().state==='offline')
}
async function tapRide(){
  await wakeControls(c,true)
  const key=c.locator('[data-action="room-ride"]:visible').first()
  await key.waitFor()
  const ok=await key.evaluate(el=>{
    const r=el.getBoundingClientRect()
    return r.width>=40&&r.height>=40&&r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&
      el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
  })
  assert.ok(ok,'the touch ride control is reachable')
  await key.tap()
}
async function joinThird(){
  c=await openPage(url+'#room='+invite,!angles)
  await click(c,'join')
  await Promise.all([a,b,c].map(p=>p.waitForFunction(()=>window.wushan.room().frame?.actors.length===3)))
  await click(c,'back')
  await c.waitForFunction(()=>!window.wushan.room().visible)
  await c.mouse.move(-10,-10)
  await c.evaluate(()=>document.activeElement?.blur())
}
async function contest(driver){
  // Late arrivals must also see the vehicle and be able to contest its last seat.
  await joinThird()
  const guest=(await room(b)).id,touch=(await room(c)).id
  assert.notEqual(guest,touch)
  await Promise.all([approach(driver),approach(driver,c,-1)])
  await seats('')
  await Promise.all([b.keyboard.press('f'),c.keyboard.press('f')])
  await a.waitForFunction(()=>window.wushan.room().frame.vehicles?.[0]?.passengers.length===1)
  const owner=(await room(a)).frame.vehicles[0].passengers[0]
  assert.ok(owner===guest||owner===touch)
  const [winner,other]=owner===guest?[b,c]:[c,b]
  await seats(owner)
  await other.keyboard.press('f')
  await other.locator('#wl-say:visible').filter({hasText:'座位已满'}).waitFor()
  await other.waitForTimeout(650)
  await seats(owner)
  await released(other)
  await record('contested')
  await dismount(winner)
  // The client that lost the race can claim the free seat straight away.
  await other.keyboard.press('f')
  await seats(owner===guest?touch:guest)
  assert.equal(await other.locator('#wl-say:visible').filter({hasText:'座位已满'}).count(),0,
    'the new seat acknowledgement clears the previous race warning')
  await dismount(other)
  await approach(driver,c,-1)
  await tapRide()
  await seats(touch)
  // Step back and frame the whole pair through the independent desktop
  // camera. The passenger need not be visible in the driver's own view.
  await positionBy(driver,3.05,1)
  await b.keyboard.press('c')
  await b.waitForFunction(()=>window.wushan.actor().camera.view==='first')
  await b.locator('#wl-say:visible').filter({hasText:'座位已满'}).waitFor({state:'hidden'})
  await b.waitForTimeout(700)
  await Promise.all([shot(b,'pair-side'),shot(c,'touch-passenger')])
  await b.keyboard.press('c')
  await tapRide()
  await seats('')
  await released(c)
  await approach(driver,c,-1)
  await tapRide()
  await seats(touch)
  const personal=await snapshot(c)
  await leave(c)
  const left=await snapshot(c)
  assert.ok(!left.passenger&&!left.renderedVehicles.length&&left.actor.control==='body')
  assert.ok(dist(left.savedVehicle.p,personal.savedVehicle.p)<.05,'leaving restores the personal bike')
  await b.waitForFunction(()=>window.wushan.room().frame.actors.length===2)
  await c.context().close()
  c=undefined
  await seats('')
  await record('touch-left')
}

async function riderLost(id){
  await a.context().setOffline(true)
  await a.waitForFunction(()=>window.wushan.room().state==='retry')
  await b.waitForFunction(id=>window.wushan.room().frame.missing?.includes(id),id)
  const r=await room(b),v=r.frame.vehicles?.[0]
  assert.equal(v?.driver,id)
  assert.equal(v.speed,0,'offline driver brakes')
  assert.deepEqual(v.passengers,[r.id],'hold the seat during reconnect')
  assert.equal(r.passenger?.driver,id)
  return v.p
}
async function resume(page,other,id){
  await page.context().setOffline(false)
  await page.waitForFunction(id=>{
    const r=window.wushan.room()
    return r.id===id&&r.state==='online'&&r.frame&&!r.frame.missing
  },id)
  await other.waitForFunction(()=>!window.wushan.room().frame.missing)
}
async function noSharedVehicle(){
  await b.waitForFunction(id=>{
    const r=window.wushan.room()
    return !r.passenger&&!r.frame.vehicles?.some(v=>v.id===id)&&!r.renderedVehicles?.some(v=>v.id===id)
  },vehicleId)
  await released(b)
}
async function disconnect(driver){
  const id=(await room(b)).id
  const board=async()=>{
    await approach(driver)
    await b.keyboard.press('f')
    await seats(id)
  }
  await board()
  // A driver stepping off removes the shared copy and frees the pillion.
  await a.keyboard.press('f')
  await released(a)
  await noSharedVehicle()
  await record('driver-off')
  await a.waitForFunction(id=>window.wushan.actor().focus?.id===id,vehicleId)
  await a.keyboard.press('f')
  await a.waitForFunction(()=>window.wushan.actor().control==='vehicle')
  await seats('')
  driver=await snapshot(a)
  await board()
  await riderLost(driver.self)
  await record('driver-missing')
  // The reconnect must not silently replace either person.
  await resume(a,b,driver.self)
  await seats(id)
  await record('resumed')
  // A passenger's brief dropout also reserves the same person and seat.
  await b.context().setOffline(true)
  await b.waitForFunction(()=>window.wushan.room().state==='retry')
  await a.waitForFunction(id=>window.wushan.room().frame.missing?.includes(id),id)
  const hold=(await room(a)).frame.vehicles[0]
  assert.deepEqual(hold.passengers,[id])
  await resume(b,a,id)
  await seats(id)
  await record('passenger-resumed')
  // A missing driver must never trap a connected passenger. Stepping off
  // releases the held seat before the driver reconnects.
  await riderLost(driver.self)
  await b.keyboard.press('f')
  await released(b)
  await b.waitForFunction(()=>window.wushan.room().frame.vehicles[0]?.passengers.length===0)
  await resume(a,b,driver.self)
  await seats('')
  await record('passenger-walked')
  await board()
  // Drop the driver in motion, while the other player remains connected.
  // The server must stop the chassis, release it on expiry, and return
  // the passenger to the last stop even without a final client position.
  await a.keyboard.down('w')
  let stop
  try{
    await b.waitForFunction(()=>window.wushan.room().frame.vehicles?.[0]?.speed>1.2)
    stop=await riderLost(driver.self)
  }finally{await a.keyboard.up('w')}
  const began=Date.now()
  await b.waitForFunction(id=>!window.wushan.room().frame.actors.some(x=>x.id===id),driver.self,{timeout:39000})
  metrics.reservationMs=Date.now()-began
  assert.ok(metrics.reservationMs>26000,'reserve the place until timeout')
  await noSharedVehicle()
  const last=await snapshot(b)
  assert.ok(dist(stop,last.actor.p)<3,'expiry lands the passenger at the last stop')
  await record('expired')
  await leave(b)
}
// A sedan uses authored doors and independent slot numbers. Leaving the
// front passenger seat must not move a back passenger into it.
async function sedanStreet(){
  await command(a,{type:'visit',p:[98.302,.153,482.2],yaw:-Math.PI/2,pitch:-.1})
  await a.waitForFunction(()=>{
    const r=window.wushan.room()
    return r.frame.actors.some(x=>x.id===r.id&&Math.abs(x.p[2]-482.2)<.15)
  })
}
async function sedanCase(){
  await sedanStreet()
  await summonAndMount()
  await seats('')
  const initial=(await room(b)).frame.vehicles[0]
  const front=(await room(b)).id
  await positionBy(initial,1.54,.54)
  await rideHint(/乘坐|上车/)
  await b.keyboard.press('f')
  await seats(front)
  await joinThird()
  const back=(await room(c)).id
  await positionBy(initial,1.54,.94,c)
  await tapRide()
  await seats([front,back])
  await record('sedan-departure')
  const stopped=await drive(2.6)
  await b.waitForFunction(p=>{
    const r=window.wushan.room(),v=r.frame.vehicles?.[0]
    return v&&Math.abs(v.speed)<.04&&Math.hypot(v.p[0]-p[0],v.p[2]-p[2])<.7
  },stopped.actor.p)
  await seats([front,back])
  const {guest,touch}=await record('sedan-arrival')
  for(const rider of [guest,touch]){
    const car=rider.vehicles[0],me=rider.actors.find(a=>a.id===rider.self)
    assert.ok(dist(car.p,initial.p)>2.5&&dist(car.p,me.p)<1.5)
    assert.ok(rider.liveVehicle?.distance<1.65,'passenger is physically in the new position')
    assert.ok(dist(rider.savedVehicle.p,rider.liveVehicle.p)>20,'personal save keeps the original sedan')
  }
  await b.keyboard.press('f')
  await released(b)
  await seats(['',back])
  await record('sedan-rear-only')
  await positionBy(guest.vehicles[0],5,1.15)
  await b.keyboard.press('c')
  await b.waitForFunction(()=>window.wushan.actor().camera.view==='first')
  await b.waitForTimeout(600)
  await Promise.all([shot(b,'sedan-side'),shot(c,'sedan-rear')])
  await a.keyboard.press('f')
  await released(a)
  await noSharedVehicle()
  await released(c)
  await record('sedan-parked')
  await leave(c)
  await leave(b)
  await leave(a)
}

// Two passengers' sight lines, each paired with a real third player's view.
// Keep the room open between cars: the previous vehicle must be gone from
// the room frame and the previous passenger must have regained control.
async function cameraAngles(){
  await joinThird()
  const guest=(await room(b)).id
  const axes=[['ahead',0,0],['left',Math.PI/2,0],['right',-Math.PI/2,0],
    ['behind',Math.PI,0],['down',0,-.88]]
  for(const kind of ['blue','sedan']){
    const car=kind==='sedan'
    if(car){
      vehicleId=sedanId
      await sedanStreet()
    }else await command(a,{type:'look',yaw:-Math.PI,pitch:-.115})
    await summonAndMount()
    await seats('')
    const v=(await room(b)).frame.vehicles[0]
    await positionBy(v,car?1.54:.97,car ? .54 : .48)
    await rideHint(car?/乘坐|上车/:/坐后座|乘坐/)
    await b.keyboard.press('f')
    await seats(guest)
    await positionBy(v,car?2.45:3.05,car?-4.7:1,c)
    for(const p of [b,c]){
      if((await p.evaluate(()=>window.wushan.actor().camera.view))!=='first')await p.keyboard.press('c')
      await p.waitForFunction(()=>window.wushan.actor().camera.view==='first')
    }
    await c.waitForFunction(id=>window.wushan.room().renderedVehicles.some(x=>x.id===id&&x.visible),vehicleId)
    for(const [name,offset,pitch] of axes){
      const yaw=v.yaw+offset,label=kind+'-'+name
      await command(b,{type:'look',yaw,pitch})
      await b.waitForFunction(({yaw,pitch})=>{
        const a=window.wushan.data().state.actor
        return Math.cos(a.yaw-yaw)>.99999&&Math.abs(a.pitch-pitch)<.001
      },{yaw,pitch})
      await seats(guest)
      await b.waitForTimeout(380)
      const result=await record(label)
      assert.equal(result.guest.actor.camera,'first')
      assert.equal(result.guest.passenger.slot,0)
      assert.ok(result.guest.liveVehicle?.distance<1.3)
      const shown=result.observer.renderedVehicles.filter(e=>e.visible&&e.id===v.id)
      assert.equal(shown.length,1)
      assert.ok(dist(v.p,shown[0].p)<.08)
      await Promise.all([shot(b,label),shot(c,label+'-observer')])
    }
    await dismount(b)
    await a.keyboard.press('f')
    await released(a)
    await noSharedVehicle()
  }
  await leave(c)
  await leave(b)
  await leave(a)
}

// Claim the identical campus entity at two different locations. Resolve a
// real F/F race, then exercise the winner and loser in their resulting roles.
async function boundariesCase(){
  await command(a,{type:'look',yaw:-Math.PI,pitch:-.115})
  await command(b,{type:'visit',p:[98.302,.153,482.2],yaw:-Math.PI/2,pitch:-.1})
  await b.waitForFunction(()=>Math.abs(window.wushan.data().state.actor.p[2]-482.2)<.15)
  const saves=new Map()
  await Promise.all([a,b].map(async p=>{
    saves.set(p,await p.evaluate(()=>JSON.stringify(window.wushan.data())))
    await command(p,{type:'summon',id:vehicleId})
    await p.waitForFunction(id=>window.wushan.actor().focus?.id===id,vehicleId)
  }))
  const initial=await record('two-claims')
  assert.ok(dist(initial.driver.savedVehicle.p,initial.guest.savedVehicle.p)>8)
  await Promise.all([a.keyboard.press('f'),b.keyboard.press('f')])
  await Promise.all([a,b].map(p=>p.waitForFunction(()=>window.wushan.events(0).events
    .some(e=>e.type==='transfer.started'&&e.data?.kind==='mount'))))
  await seats('')
  const owner=(await room(a)).frame.vehicles[0].driver
  assert.ok(owner===initial.driver.self||owner===initial.guest.self)
  if(owner===initial.guest.self)[a,b]=[b,a]
  await released(b)
  await b.waitForTimeout(550)
  const {driver,guest}=await record('one-driver')
  for(const s of [driver,guest]){
    assert.equal(s.vehicles.length,1)
    assert.equal(s.vehicles[0].driver,driver.self)
    assert.deepEqual(s.actors.filter(x=>x.mode==='ride').map(x=>x.id),[driver.self])
    assert.equal(s.renderedVehicles.filter(x=>x.visible&&x.id===vehicleId).length,1)
  }
  const board=async()=>{
    await approach(driver)
    await rideHint(/坐后座|乘坐/)
    await b.keyboard.press('f')
    await seats(guest.self)
  }
  await board()
  const before=await record('before-look')
  await b.keyboard.press('c')
  const look=async turn=>{
    const yaw=driver.vehicles[0].yaw+turn
    await command(b,{type:'look',yaw,pitch:.17})
    await a.waitForFunction(({id,yaw})=>{
      const peer=window.wushan.room().frame.actors.find(x=>x.id===id)
      return peer&&Math.cos(peer.yaw-yaw)>.998
    },{id:guest.self,yaw})
    return yaw
  }
  await look(-1.12)
  await record('passenger-right')
  const yaw=await look(1.12)
  await b.keyboard.down('w')
  await b.keyboard.down('d')
  try{
    await b.waitForTimeout(650)
    const after=await record('passenger-look')
    assert.equal(after.guest.actor.camera,'first')
    assert.ok(Math.cos(after.guest.actor.yaw-yaw)>.999)
    assert.ok(Math.cos(after.driver.actors.find(x=>x.id===guest.self).yaw-yaw)>.998,'the driver sees the passenger turn')
    assert.equal(after.driver.actor.camera,before.driver.actor.camera)
    assert.ok(Math.cos(after.driver.actor.yaw-before.driver.actor.yaw)>.999)
    for(const s of [after.driver,after.guest]){
      const v=s.vehicles[0]
      assert.ok(dist(v.p,driver.vehicles[0].p)<.03&&Math.abs(v.speed)<.02)
      assert.ok(Math.cos(v.yaw-driver.vehicles[0].yaw)>.99999&&Math.abs(v.steer)<.01)
    }
  }finally{await b.keyboard.up('w');await b.keyboard.up('d')}
  await b.keyboard.press('c')
  // Import a genuine checkpoint through the phone, without triggering
  // page reload, changing the room socket or writing into the live world.
  const restore=async p=>{
    const button=name=>p.locator('button[data-action="'+name+'"]:visible').first()
    await p.keyboard.press('p')
    await button('saves').click()
    const [chooser]=await Promise.all([p.waitForEvent('filechooser'),button('import').click()])
    const raw=saves.get(p)
    await chooser.setFiles({name:'campus.json',mimeType:'application/json',buffer:Buffer.from(raw)})
    await p.waitForFunction(()=>document.querySelector('#modal').hidden)
    await p.waitForTimeout(700)
    const s=await snapshot(p),saved=JSON.parse(raw)
    metrics[p===b?'passenger-checkpoint':'driver-checkpoint']={id:s.self,p:saved.state.actor.p,bike:saved.objects[vehicleId].p}
    assert.equal(s.online,'online')
    assert.ok(dist(s.actor.p,saved.state.actor.p)<.14,'restored player stays at the saved location')
    assert.ok(dist(s.savedVehicle.p,saved.objects[vehicleId].p)<.05,'restored personal vehicle')
  }
  await shot(b,'before-load')
  await restore(b)
  await released(b)
  await seats('')
  await record('passenger-loaded')
  await shot(b,'after-load')
  await board()
  await restore(a)
  await released(a)
  await noSharedVehicle()
  const parked=await record('driver-loaded')
  assert.ok(dist(parked.guest.actor.p,driver.vehicles[0].p)<3)
  await summonAndMount()
  await seats('')
  await approach(await snapshot(a))
  await b.keyboard.press('f')
  await seats(guest.self)
  const trip=await record('before-driver-leaves')
  await leave(a)
  await noSharedVehicle()
  const done=await record('driver-left')
  assert.ok(!done.driver.renderedVehicles.length&&!done.driver.passenger)
  assert.equal(done.driver.actor.riding,vehicleId)
  assert.ok(dist(done.guest.actor.p,trip.driver.vehicles[0].p)<3)
  await leave(b)
}

async function movingExit(){
  await command(a,{type:'look',yaw:-Math.PI,pitch:-.115})
  let driver=await summonAndMount()
  const id=(await room(b)).id
  for(const who of ['passenger','driver']){
    await approach(driver)
    await b.keyboard.press('f')
    await seats(id)
    await a.keyboard.down('w')
    let moving
    try{
      await b.waitForFunction(()=>window.wushan.room().frame.vehicles?.[0]?.speed>2.7)
      moving=await record(who+'-rolling')
      const car=moving.guest.vehicles[0]
      assert.ok(car.speed>2.7&&moving.guest.passenger?.driver===driver.self,'boarded and moving before F')
      if(who==='driver')await a.keyboard.press('f')
      else{
        await dismount(b)
        // The passenger has stepped off. The driver must keep control.
        await b.waitForFunction(p=>{
          const v=window.wushan.room().frame.vehicles?.[0]
          return v?.speed>2.7&&Math.hypot(v.p[0]-p[0],v.p[2]-p[2])>1
        },car.p)
      }
    }finally{await a.keyboard.up('w')}
    if(who==='driver'){
      await released(a)
      await noSharedVehicle()
    }else{
      await brake()
      await seats('')
    }
    const result=await record(who+'-rolling-off')
    const exit=dist(result.guest.actor.p,moving.guest.vehicles[0].p)
    assert.ok(exit<3,'the passenger lands beside the moving bike')
    assert.ok(!result.guest.actor.transition&&!result.guest.passenger,'the passenger regains control')
    if(who==='passenger'){
      assert.equal(result.driver.actor.riding,vehicleId)
      assert.ok(dist(result.driver.actor.p,result.guest.actor.p)>1,'passenger stayed behind')
      await shot(b,'moving-exit')
      driver=result.driver
    }else assert.ok(!result.driver.actor.riding,'the driver also regained control')
  }
  await leave(b)
  await leave(a)
}

async function rideTogether(driver){
  const next=await asPassenger(driver)
  await contest(next)
  await disconnect(next)
}
try{
  await setup()
  if(boundaries)await boundariesCase()
  else if(angles)await cameraAngles()
  else if(sedan)await sedanCase()
  else if(moving)await movingExit()
  else{
    const driver=await stage()
    if(!baseline)await rideTogether(driver)
  }
  assert.deepEqual(errors,[])
  log('PASS')
}catch(e){
  process.exitCode=1
  const reason=safeError(e)
  log('FAIL',reason,e.stack?.split('\n').find(s=>s.includes('room-ride.mjs'))?.split('/').pop())
  errors.push(reason)
  for(const [page,side] of [[a,'driver'],[b,'guest'],[c,angles?'observer':'touch']])if(page&&!page.isClosed()){
    try{
      const s=await snapshot(page)
      metrics['failed-'+side]=s
      log(side,JSON.stringify(s).slice(0,1800))
      await shot(page,'failed-'+side)
    }catch{}
  }
}finally{
  try{
    await browser?.close()
  }finally{
    if(server.exitCode===null&&server.signalCode===null){
      const exit=once(server,'exit')
      server.kill('SIGTERM')
      await exit
    }
  }
  writeFileSync(join(out,'results.json'),JSON.stringify({ok:!process.exitCode,baseline,moving,angles,boundaries,vehicleId:angles?['fleet.blue',sedanId]:vehicleId,node:process.version,errors,metrics},null,2))
}
