// SPDX-License-Identifier: MIT
// Real campus and real admission flow. Never open a room, save a network
// identity, or use a screenshot as the input to the student pass.
import {strict as assert} from 'node:assert'
import {launch,cleanShot,wakeControls} from '../chrome.mjs'
import {mkdirSync,writeFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'

const base=process.env.QA_HOME||pathToFileURL(resolve('dist/worlds/campus/五山引擎.html')).href
const out=resolve(process.env.QA_OUT||'local/qa/room-portrait')
mkdirSync(out,{recursive:true})
const errors=[],report={}
const browser=await launch()
try{
  const p=await browser.newPage({viewport:{width:1460,height:898},locale:'zh-CN'})
  p.setDefaultTimeout(30000)
  p.on('pageerror',e=>errors.push(e.message))
  p.on('websocket',()=>errors.push('student pass contacted a room'))
  const shot=async name=>cleanShot(p,join(out,name+'.png'))
  const source=async hash=>{
    await p.goto(base+hash,{waitUntil:'domcontentloaded',timeout:100000})
    await p.waitForFunction(()=>!!window.wushan?.actor&&!document.querySelector('#boot'),null,{timeout:125000})
  }
  const photo=async(selector,whole=false)=>{
    const data=await p.locator(selector).evaluate((e,all)=>{
      const c=e.getContext('2d'),area=all?[0,0,864,1140]:[205,303,454,568]
      const el=document.createElement('canvas')
      el.width=area[2];el.height=area[3]
      const pix=c.getImageData(...area)
      el.getContext('2d').putImageData(pix,0,0)
      let dark=0
      for(let i=0;i<pix.data.length;i+=4)if(pix.data[i]+pix.data[i+1]+pix.data[i+2]<300)dark++
      return [el.toDataURL(),dark]
    },whole)
    if(!whole)assert.ok(data[1]>1000,'portrait must contain a real subject')
    return createHash('sha256').update(data[0]).digest('hex')
  }
  const by=id=>p.locator('.admission [data-id="'+id+'"]:visible').first().click()
  const btn=id=>p.locator('#wl-panel [data-wl="'+id+'"]:visible').first().click()
  const open=async()=>{
    await p.waitForFunction(()=>!document.querySelector('.admission'))
    await p.waitForTimeout(750)
    await wakeControls(p,false)
    await p.keyboard.press('F2')
    await p.waitForSelector('#wl-glass:visible')
    await p.waitForTimeout(560)
    await btn('student')
    await p.waitForSelector('#wl-print:visible')
    await p.waitForTimeout(410)
  }
  await source('#admission')
  await p.waitForSelector('.ad-ready')
  const opening=await p.locator('#ad-nick').inputValue()
  assert.ok(opening.includes('的'))
  await by('alias')
  assert.notEqual(await p.locator('#ad-nick').inputValue(),opening)
  await p.locator('#ad-nick').fill('阿榕')
  await by('male');await by('face-oak');await by('mode-2');await by('cut-ivy');await by('dye-darkTea')
  await by('mode-3');await by('kit-varsity');await by('shoot')
  await p.waitForSelector('.ad-check:visible')
  const first=await photo('.ad-print')
  const original=await photo('.ad-print',true)
  await shot('01-admission')
  await by('confirm')
  await open()
  const before=await p.locator('#wl-nick').inputValue()
  assert.equal(before,'阿榕')
  assert.equal(await p.locator('#wl-id-name').textContent(),before)
  const saved=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('wushan.student.1')))
  const initial=await saved()
  assert.equal(initial.alias,before)
  assert.equal(await photo('#wl-print'),first)
  assert.equal(await photo('#wl-print',true),original,'same printer, name, folio, original exposure')
  report.sameOriginal=true
  await shot('02-same')
  await btn('roll')
  await p.locator('#wl-nick').fill('早八的逃课小橘猫')
  assert.equal(await photo('#wl-print'),first)
  await shot('03-reroll')
  assert.deepEqual(await saved(),initial)
  await btn('save-nick')
  assert.deepEqual(await saved(),{...initial,alias:'早八的逃课小橘猫'})
  assert.equal(await p.evaluate(()=>localStorage.getItem('wushan.rooms.nickname.1')),null)
  await p.keyboard.press('Escape')
  await p.reload({waitUntil:'domcontentloaded',timeout:100000})
  await p.waitForFunction(()=>!!window.wushan?.actor&&!document.querySelector('#boot'),null,{timeout:125000})
  await open()
  assert.equal(await p.locator('#wl-nick').inputValue(),'早八的逃课小橘猫')
  const restored=await photo('#wl-print')
  assert.equal(restored,first,'the original face must survive a reload')
  report.savedName=true
  await shot('04-reopen')
  await p.setViewportSize({width:932,height:430})
  await p.waitForTimeout(460)
  await shot('05-mobile')
  await p.setViewportSize({width:390,height:844})
  await p.waitForTimeout(420)
  await shot('06-narrow')
  await p.keyboard.press('Escape')
  await btn('student')
  await p.waitForSelector('#wl-print:visible')
  assert.equal(await photo('#wl-print'),restored)
  report.cached=true
  await p.setViewportSize({width:1360,height:768})
  // A player who already had a face before we retained the developed sheet.
  const number=await p.evaluate(()=>JSON.parse(localStorage.getItem('wushan.student.1')).folio)
  assert.ok(number)
  await p.evaluate(()=>new Promise((ok,bad)=>{
    const req=indexedDB.deleteDatabase('wushan.student.print.1')
    req.onsuccess=()=>ok(true)
    req.onblocked=req.onerror=()=>bad(Error('Print storage busy'))
  }))
  await p.evaluate(()=>{location.hash='admission'})
  await p.reload({waitUntil:'domcontentloaded',timeout:100000})
  await p.waitForSelector('.ad-ready',{timeout:125000})
  assert.equal(await p.locator('#ad-nick').inputValue(),'早八的逃课小橘猫')
  await by('skip')
  await open()
  assert.equal(await p.locator('#wl-nick').inputValue(),'早八的逃课小橘猫')
  report.sharedNickname=true
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage.getItem('wushan.student.1')).folio),number)
  const legacy=await photo('#wl-print')
  await shot('07-legacy')
  await btn('roll')
  assert.equal(await photo('#wl-print'),legacy)
  report.legacy=true
  await p.evaluate(()=>localStorage.clear())
  await p.reload({waitUntil:'domcontentloaded',timeout:100000})
  await p.waitForFunction(()=>!!window.wushan?.actor&&!document.querySelector('#boot'),null,{timeout:125000})
  if(await p.locator('.admission').count())await by('skip')
  await open()
  const fresh=await photo('#wl-print')
  report.native=fresh!==first&&fresh!==legacy
  assert.ok(report.native)
  await shot('08-native')
  assert.deepEqual(errors,[])
  console.log(report)
  writeFileSync(join(out,'pass.json'),JSON.stringify({...report,errors},null,2))
} finally{await browser.close()}
