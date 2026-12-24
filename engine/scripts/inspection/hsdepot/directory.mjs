// SPDX-License-Identifier: MIT
// Search the real phone and the separate world map. Exercise their controls
// without changing a rider, the set of vehicles or any parking position.
import {strict as assert} from 'node:assert'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {launch,enterWorld,settleCapture,wakeControls,cleanShot} from '../../chrome.mjs'

const [file,out,mode='keys']=process.argv.slice(2)
assert(file&&out&&['keys','touch'].includes(mode),'directory.mjs <html> <new directory> [keys|touch]')
const mobile=mode==='touch',id='fleet.depot.canopy'
const u=pathToFileURL(resolve(file))
u.searchParams.set('capture','');u.hash='huashan.grade'
mkdirSync(out)
const b=await launch(),errors=[],report={mode,errors,queries:{}}
try{
  const p=await b.newPage({viewport:mobile?{width:430,height:932}:{width:1512,height:926},
    offline:true,serviceWorkers:'block',isMobile:mobile,hasTouch:mobile,deviceScaleFactor:mobile?2:1,locale:'zh-CN'})
  p.setDefaultTimeout(120000)
  p.on('pageerror',e=>errors.push(e.message))
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())})
  p.on('console',m=>{if(/可选资源未加载|GL_INVALID|feedback loop|THREE.WebGLProgram|WebGL.*(?:error|lost)/i.test(m.text()))errors.push(m.text().slice(0,160))})
  const tick=n=>p.evaluate(n=>{
    while(n>0){wushan.renderSteps(Math.min(9,n));n-=9}
    return wushan.data().state.actor.destination
  },n)
  const action=async(key,root='#modal')=>{
    const button=p.locator(root+' [data-action="'+key+'"]:visible').first()
    if(mobile)await button.tap()
    else await button.click()
  }
  await p.goto(u.href)
  await enterWorld(p,mobile)
  await settleCapture(p)
  p.setDefaultTimeout(8500)
  await tick(45)
  const query=text=>p.evaluate(text=>wushan.fleet({text,limit:500}),text)
  const initial=await query('H90')
  report.version=initial.version
  assert.equal(initial.matched,29)
  console.log(initial.total,initial.items[0].name,initial.items[0].address)
  await wakeControls(p,mobile)
  if(mobile)await action('phone','#quick')
  else await p.keyboard.press('p')
  await p.waitForFunction(()=>document.querySelector('#modal').style.getPropertyValue('--lift')==='1.0000')
  await action('garage')
  await action('rides')
  for(const [text,count] of [['H90',29],['H90 单车',7],['H90 电瓶车',21],['蓝篷',1],['三轮车 Ｈ９０２９',1]]){
    await p.locator('#ride-search').fill(text)
    await p.waitForFunction(c=>document.querySelector('.fleet-summary span:last-child')?.textContent===c+' 辆',count)
    const found=await query(text)
    assert.equal(found.matched,count,text)
    const shown=await p.locator('.fleet-result').evaluateAll(es=>es.map(e=>e.dataset.action.slice(5)))
    assert.deepEqual(shown,found.items.slice(0,shown.length).map(v=>v.id))
    assert(shown.length)
    report.queries[text]=count
    if(count===1)assert.equal(shown[0],id)
  }
  await p.waitForSelector('.fleet-result canvas[data-ready]')
  await cleanShot(p,join(out,'01-search.png'))
  await action('unit:'+id)
  report.detail=await p.locator('#handset .bike-where b').innerText()
  assert.match(report.detail,/蓝篷.*H9029/)
  await tick(26)
  await cleanShot(p,join(out,'02-detail.png'))
  await action('mark:'+id)
  await p.waitForFunction(()=>document.querySelector('#modal').hidden)
  report.marked=await tick(22)
  assert.equal(report.marked,id)
  await wakeControls(p,mobile)
  if(mobile)await p.locator('#radar').tap()
  else await p.keyboard.press('m')
  await action('directory','#world-map')
  await action('district:rides','#world-map')
  await p.locator('#place-search').fill('蓝篷')
  const rows=p.locator('#place-list button')
  assert.equal(await rows.count(),1)
  await action('select:'+id,'#world-map')
  report.place=await p.locator('.map-choice').textContent()
  assert.match(report.place,/蓝篷.*H9029/)
  await cleanShot(p,join(out,'03-map.png'))
  await action('dismiss','#world-map')
  await tick(8)
  assert.deepEqual((await query('H90')).items.map(v=>[v.id,v.position]),initial.items.map(v=>[v.id,v.position]))
  assert.deepEqual(errors,[])
  console.log(report)
}finally{
  writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2)+'\n')
  await b.close()
}
