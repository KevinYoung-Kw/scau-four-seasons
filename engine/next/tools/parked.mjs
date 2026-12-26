// SPDX-License-Identifier: MIT
// BASE=http://127.0.0.1:46154/worlds/campus/ node next/tools/parked.mjs [yellow|blue|plum|plumRear|so7|rear|all]
// PROBE=1 only checks the original parking locations. No vehicle selector,
// debug pose, scene edits, synthetic simulation ticks or time controls.
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {launch} from './browser.mjs'

const base=new URL(process.env.BASE||'http://127.0.0.1:46154/worlds/campus/')
base.searchParams.set('movement','1')
base.searchParams.set('qa','')
base.searchParams.delete('vehicle')
const probe=process.env.PROBE==='1'
const out=join(process.env.OUTPUT||'local/v15/parked',new Date().toISOString().replaceAll(':','-'))
mkdirSync(out,{recursive:true})
console.log(out)
// Stock 088 is at the open end of the row, with >7 m of approach in
// either direction. Offsets in metres: left (+), forward (+).
const cases={
 yellow:['fleet.stock.088','yellow',1.22,-.19],
 blue:['fleet.stock.036','blue',-1.22,-.22],
 plum:['fleet.plum','f76Plum',1.22,-.16],
 plumRear:['fleet.plum','f76Plum',-1.22,-.54,true],
 so7:['fleet.so7','so7',1.84,.22],
 rear:['fleet.so7','so7',1.84,-1.06,true]
}
const names=process.argv.slice(2)
if(!names.length)names.push('yellow')
const runs=names.includes('all')?Object.keys(cases):names
for(const name of runs)assert(Object.hasOwn(cases,name),'Unknown scenario '+name)
const browser=await launch()
const results=[]
async function check(name){
 const [id,asset,left,forward,rear=false]=cases[name]
 const page=await browser.newPage({viewport:{width:1280,height:720}})
 const k=page.keyboard,errors=[],states=[]
 const run={name,id,asset,rear,probe,url:base.href,chrome:browser.version(),states,errors}
 results.push(run)
 page.on('pageerror',e=>errors.push(e.message))
 const wait=(fn,arg,timeout=15000)=>page.waitForFunction(fn,arg,{timeout})
 async function capture(stage){
  const state=await page.evaluate(({stage,id})=>{
   const s=wushanNext.game(),c=s.car,p=s.p,row=wushan.fleet({limit:500}).items.find(o=>o.id===id)
   return {stage,tick:s.tick,at:p.point(),hint:s.hint(),grounded:p.grounded,
    candidate:s.parked?.id??null,vehicleId:s.vehicleId??null,mount:s.mount?.id??null,ride:s.ride,rear:s.rear,
    seat:s.seatIndex,trip:s.trip?.progress??null,speed:c.speed,car:[c.x,c.y,c.z],yaw:c.yaw,
    original:row&&{position:row.position,state:row.state},events:s.events.filter(e=>!e.who).slice(-8)}
  },{stage,id})
  states.push(state)
  await page.mouse.move(-3,-3)
  await page.screenshot({path:join(out,name+'-'+stage+'.jpg'),type:'jpeg',quality:92})
  return state
 }
 try{
  await page.goto(base.href)
  await wait(()=>!!window.wushan?.fleet&&!!window.wushanNext?.game,null,35000)
  await page.mouse.move(-3,-3)
  run.start=await page.evaluate(({id,asset,left,forward})=>{
   const rows=wushan.fleet({limit:500}).items,car=rows.find(v=>v.id===id)
   if(!car||car.asset!==asset||car.state!=='parked')throw Error('Original parked '+id+' not found')
   const e=wushan.inspect(id).definition,[x,y,z]=car.position
   // Campus forward is -Z. Read the entity bearing, never a test vehicle.
   const yaw=e.yaw??0,cos=Math.cos(yaw),sin=Math.sin(yaw)
   const px=x-left*cos-forward*sin,pz=z+left*sin-forward*cos
   const guess=y-e.body.size[1]/2
   const floor=wushanNext.game().g.floor(px,pz,guess+.55,1.1)
   const p=[px,Number.isFinite(floor)?floor:guess,pz]
   const byDistance=rows.map(v=>({id:v.id,distance:Math.hypot(v.position[0]-px,v.position[2]-pz)}))
    .sort((a,b)=>a.distance-b.distance).slice(0,3)
   const engine=performance.getEntriesByType('resource').map(r=>new URL(r.name).pathname).find(n=>/\/engine\.[0-9a-f]+\.js$/.test(n))
   const visit={type:'visit',p,yaw:Math.atan2(px-x,pz-z)}
   wushan.command(visit)
   return {engine,visit,position:car.position,yaw,byDistance}
  },{id,asset,left,forward})
  await wait(([x,y,z])=>{
   const a=wushanNext.game().p
   return a.grounded&&Math.hypot(a.x-x,a.y-y,a.z-z)<.33
  },run.start.visit.p,7000)
  await page.waitForTimeout(560)
  const before=await capture('near')
  assert.equal(run.start.byDistance[0].id,id,'A different vehicle is closer to the chosen approach')
  console.log(name,run.start.engine,before.hint,before.vehicleId,run.start.visit.p.map(n=>+n.toFixed(3)))
  if(probe)return
  assert.equal(before.candidate,id,'Wrong or missing prompt for parked vehicle')
  await k.press(rear?'f':'e')
  await wait(()=>{const s=wushanNext.game();return !!s.trip||s.ride},null,3000)
  await wait(()=>{const s=wushanNext.game();return s.ride&&!s.trip})
  const seat=await capture('seated')
  assert.equal(seat.vehicleId,id,'Mounted the wrong campus vehicle')
  if(asset!=='so7')assert.equal(seat.mount,asset)
  assert.equal(seat.rear,rear)
  assert(rear?seat.seat>0:seat.seat===0,'Wrong seat')
  assert(Math.hypot(seat.car[0]-run.start.position[0],seat.car[2]-run.start.position[2])<.75,'Car jumped on boarding')
  if(!rear){
   await k.down('w')
   try{
    const distance=asset==='so7'?5.3:asset==='blue'?1.1:2.25
    await wait(([x,z,d])=>Math.hypot(wushanNext.game().car.x-x,wushanNext.game().car.z-z)>d,
      [seat.car[0],seat.car[2],distance],5200)
   }finally{await k.up('w')}
   await k.down('Space')
   try{await wait(()=>Math.abs(wushanNext.game().car.speed)<.15,null,4500)}
   finally{await k.up('Space')}
   const stopped=await capture('stopped')
   assert(stopped.ride&&stopped.vehicleId===id)
   run.travel=Math.hypot(stopped.car[0]-seat.car[0],stopped.car[2]-seat.car[2])
  }
  await k.press('e')
  await wait(()=>{const s=wushanNext.game();return !s.ride&&!s.trip&&s.p.grounded})
  await page.waitForTimeout(460)
  const off=await capture('off')
  assert(!off.ride&&off.grounded)
  // A wide side view after dismount keeps the previous bay in view.
  // The only camera inputs are a mouse drag and wheel scroll.
  const view=await page.evaluate(()=>({yaw:wushanNext.input.yaw,pitch:wushanNext.input.pitch}))
  const yaw=seat.yaw-Math.sign(left)*Math.PI*(rear?.48:.69)
  const dx=Math.atan2(Math.sin(view.yaw-yaw),Math.cos(view.yaw-yaw))/.0051
  await page.mouse.move(640,350)
  await page.mouse.wheel(0,asset==='so7'?1000:470)
  await page.mouse.down()
  await page.mouse.move(640+dx,350+(.54-view.pitch)/.004,{steps:5})
  await page.mouse.up()
  await page.mouse.move(-3,-3)
  await page.waitForTimeout(630)
  const after=await capture('bay')
  const [x,,z]=after.original.position
  const delta=Math.hypot(x-run.start.position[0],z-run.start.position[2])
  run.stockTravel=delta
  assert(Math.hypot(x-off.car[0],z-off.car[2])<.18,'Original entity lost its renderer or driver position')
  assert(rear?delta<.2:delta>1,'Stock location did not follow the seat')
  console.log(name,'seat',seat.seat,'travel',run.travel?.toFixed(2)??'-','off',off.hint)
 }catch(e){
  errors.push(e.message.split('\n')[0])
  await capture('failed').catch(()=>{})
  console.error(name,errors.join(', '),states.at(-1)?.hint,states.at(-1)?.vehicleId)
 }finally{
  await page.close()
  writeFileSync(join(out,name+'.json'),JSON.stringify(run,null,2))
 }
}
try{for(const name of runs)await check(name)}
finally{
 await browser.close()
 writeFileSync(join(out,'summary.json'),JSON.stringify(results,null,2))
}
if(results.some(r=>r.errors.length))process.exitCode=1
