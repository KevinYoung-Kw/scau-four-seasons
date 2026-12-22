// SPDX-License-Identifier: MIT
// Install from a staged release. Use the actual drop, walking controls, pickup
// range and transfer animations, without warping or editing the player's save.
import assert from 'node:assert/strict'
import {mkdirSync} from 'node:fs'
import {launch} from '../chrome.mjs'

const url=new URL(process.argv[2]??'http://127.0.0.1:4187/')
url.search='?capture=1&flight=1'
url.hash='market'
const browser=await launch()
const page=await browser.newPage({viewport:{width:1366,height:850},deviceScaleFactor:1})
const folder='local/outing/ride-checks/'
mkdirSync(folder,{recursive:true})
const errors=[]
page.on('pageerror',e=>{errors.push(e.message);console.error(e.stack)})
page.setDefaultTimeout(35000)
const snap=name=>page.screenshot({path:folder+name+'.jpg',quality:90,timeout:60000})
const key=k=>page.keyboard.press(k)
const click=k=>page.locator('button[data-bag="'+k+'"]:visible').first().click()
const task=k=>page.locator('[data-action="market-'+k+':wushan.breakout"]:visible').first().click()
const read=()=>page.evaluate(()=>wushan.backpack().session)
async function step(n,warm=false){
  const info=await page.evaluate(async([n,warm])=>{
    while(n>0){const ticks=Math.min(n,720);wushan.renderSteps(ticks);n-=ticks}
    if(warm)await wushan.warm()
    wushan.renderSteps(0,true)
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))
    return wushan.backpack().session.match
  },[n,warm])
  console.log(info.phase,info.clock.toFixed(2),info.player.p.map(x=>x.toFixed(1)).join(','),info.armed?'armed':'unarmed',info.prompt?.op,info.vehicle)
  return info
}
try{
  await page.goto(url.href,{waitUntil:'domcontentloaded',timeout:90000})
  await page.waitForFunction(()=>window.wushan?.market?.()?.ready&&!document.querySelector('#boot'),null,{timeout:150000})
  await task('get')
  await task('open')
  await click('brief')
  await click('drop:south')
  await click('back')
  await page.evaluate(()=>{
    const next=crypto.getRandomValues.bind(crypto)
    crypto.getRandomValues=x=>x instanceof Uint32Array&&x.length===1?(x[0]=2748282824,x):next(x)
  })
  await click('start')
  const match=(await read()).match
  const landed=await step(Math.round((match.line.release+20.8)*90),true)
  assert.ok(landed.phase==='play'&&landed.armed)
  await snap('landed')
  await key('g')
  const stored=await step(145)
  assert.ok(!stored.armed&&stored.holstered)
  await snap('holstered')
  await key('f')
  const pin=(await read()).destination
  console.log('vehicle target',pin)
  assert.equal(pin,'fleet.cloud')
  await key('m')
  await click('near')
  await snap('vehicle-map')
  await key('m')
  const target=[-249.42421,404.74585]
  let m=stored
  for(let i=0;i<27&&!m.prompt?.ride;i++){
    const [x,,z]=m.player.p
    await page.evaluate(yaw=>wushan.command({type:'look',yaw,pitch:-.16}),Math.atan2(x-target[0],z-target[1]))
    await page.keyboard.down('w')
    m=await step(15)
  }
  await page.keyboard.up('w')
  m=await step(16)
  assert.equal(m.prompt?.ride,pin)
  await snap('ready')
  await key('e')
  m=await step(340,true)
  assert.equal(m.vehicle?.id,pin)
  assert.equal((await read()).destination,undefined)
  const origin=m.player.p
  await page.keyboard.down('w')
  m=await step(175)
  await page.keyboard.up('w')
  assert.ok(m.vehicle.speedKmh>0&&Math.hypot(origin[0]-m.player.p[0],origin[2]-m.player.p[2])>1)
  await snap('driving')
  await page.keyboard.down('Space')
  m=await step(240)
  await page.keyboard.up('Space')
  assert.equal(m.vehicle.speedKmh,0)
  await key('e')
  m=await step(365)
  assert.ok(!m.vehicle&&!m.armed&&m.holstered)
  await key('g')
  m=await step(110)
  assert.ok(m.armed&&!m.holstered)
  assert.equal(m.clip,landed.clip)
  await snap('drawn')
  assert.deepEqual(errors,[])
  console.log('OK: south drop, sling, find, ride, drive, brake, dismount and draw')
}catch(e){
  await snap('failure').catch(()=>{})
  throw e
}finally{await browser.close()}
