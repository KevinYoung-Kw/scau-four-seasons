// SPDX-License-Identifier: MIT
// Enter from a public map anchor, walk to a parked bike and follow the
// displaced vehicle to its NEW position. No debug commands or fixed ride.
import {controls,distance,look} from './controls.mjs'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const cars=JSON.parse(readFileSync('content/vehicles/stock.json','utf8')).units
const owner=cars.find(v=>v.key==='039'),id=owner.id,target='fleet.stock.054'
const c=await controls('street-impact',{place:'campus.js.north',vehicles:[id,target]})
const {turn,walk,hold,up,step,action,shot}=c
const transfer=async()=>{
  await action('e','use');await step(3)
  for(let i=0;i<56&&c.row.change;i++)await step(6)
  await step(21)
}
try{
  await shot('01-north')
  const first=c.row.objects[target].p
  // Allow the seven-metre approach at normal keyboard walking pace.
  await walk([-687.6,0,-115.76],.18,540)
  await walk(owner.approach)
  await turn(look(c.row.p,owner.p),-.31)
  await step(51)
  await shot('02-stand')
  await c.start();await step(24)
  await transfer()
  assert.equal(c.row.riding,id)
  await turn(owner.yaw,-.265)
  await step(54);await shot('03-drive')
  await hold('w',1.08)
  for(let i=0;i<75&&!c.row.objects[target].fall;i++)await step(3)
  assert.equal(c.row.objects[target].fall,'loose')
  await up();await hold('Space')
  await step(39);await shot('04-contact')
  await step(162);await up('Space')
  for(let s=0;s<37&&c.row.objects[target].fall==='loose';s++)await step(9)
  await step(27);await shot('05-park')
  const displaced=c.row.objects[target]
  assert.equal(displaced.fall,'down')
  assert.ok(Math.abs(displaced.roll)>1&&distance(first,displaced.p)>.9,JSON.stringify(displaced))
  if(process.env.FILM!=='1'){
    const tap=async name=>{
      const button=c.p.locator('#modal button[data-action="'+name+'"]:visible').first()
      if(process.env.MOBILE==='1')await button.tap()
      else await button.click()
    }
    const damage=key=>c.p.evaluate(k=>wushan.data().state.vehicles[k].damage,key)
    assert.ok(await damage(id))
    const other=await damage(target)
    await action('p','phone','#play')
    await c.p.waitForFunction(()=>document.querySelector('#modal').style.getPropertyValue('--lift')==='1.0000')
    await tap('garage');await shot('05a-conditions')
    await tap('ride-reset');await shot('05b-service')
    assert.ok(await c.p.evaluate(()=>{
      const b=document.querySelector('#modal .phone-body')
      return b&&b.scrollWidth<=b.clientWidth+1
    }))
    await tap('ride-repair:'+id)
    await step(12)
    assert.equal(await damage(id),undefined)
    assert.deepEqual(await damage(target),other)
    assert.equal(c.row.riding,id)
    await shot('05c-repaired')
  }
  await transfer();assert.ok(!c.row.riding)
  await shot('06-off')
  const z=displaced.p[2]
  await walk([c.row.p[0]+.09,0,z+1.09])
  await turn(look(c.row.p,displaced.p),-.49)
  await step(54);await shot('07-new')
  assert.equal(c.row.focus,target)
  await action('e','use');await step(6)
  assert.equal(c.row.righting,target)
  let grip=false,raised=false
  for(let i=0;i<92&&c.row.righting;i++){
    await step(6)
    const roll=Math.abs(c.row.objects[target].roll)
    assert.ok(distance(c.row.camera.eye,c.row.p)>1.69,'boom was occluded by the lifted frame')
    if(!grip&&roll<1.19){grip=true;await shot('07b-grip')}
    if(!raised&&roll<.5){raised=true;await shot('07c-lift')}
  }
  assert.ok(grip&&raised&&!c.row.objects[target].fall)
  await step(39);await shot('07d-up')
  assert.equal(c.row.focus,target)
  await transfer()
  assert.equal(c.row.riding,target)
  await shot('08-reboard')
  const events=await c.finish()
  const hit=events.find(e=>e.type==='vehicle.displaced'&&e.target===id&&e.subject===target)
  assert.ok(hit)
  const tip=events.find(e=>e.type==='vehicle.tipping'&&e.cause===hit.id)
  const down=events.find(e=>e.type==='vehicle.fallen'&&e.cause===tip?.id)
  const lift=events.find(e=>e.type==='vehicle.righting'&&e.target===target)
  assert.ok(down&&lift&&events.some(e=>e.type==='vehicle.parked'&&e.cause===down.id))
  assert.ok(events.some(e=>e.type==='vehicle.righted'&&e.cause===lift.id))
  assert.equal(events.filter(e=>e.type==='vehicle.mounted').length,2)
  console.log('PASS',id,target,distance(first,displaced.p),hit.data)
}catch(e){await c.fail(e)}finally{await c.browser.close()}
