// SPDX-License-Identifier: MIT
import {launch,cleanShot} from '../chrome.mjs'
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
const url=process.env.WUSHAN_URL||'http://127.0.0.1:4841/scau-wushan/'
const b=await launch(),out=process.env.QA_OUT||'local/front',checks=[]
mkdirSync(out,{recursive:true})
try {
for(const [name,width,height] of [['desktop',1440,840],['touch',390,844],['short',812,375]]){
  const touch=name!=='desktop'
  const p=await b.newPage({viewport:{width,height},locale:'zh-CN',deviceScaleFactor:1,reducedMotion:'reduce',hasTouch:touch,isMobile:touch})
  const errors=[],req=[]
  p.on('request',r=>req.push(r.url()))
  p.on('response',r=>{if(r.status()>=400)errors.push([r.url(),r.status()])})
  p.on('pageerror',e=>errors.push(e.message))
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,213))})
  const click=id=>touch?p.locator(id).tap():p.locator(id).click()
  p.setDefaultTimeout(65000)
  await p.goto(url,{waitUntil:'domcontentloaded',timeout:60000})
  await p.waitForFunction(()=>document.querySelector('#landing .printed')?.naturalWidth>400)
  assert.equal(await p.locator('#repository').getAttribute('href'),'https://github.com/KevinYoung-Kw/scau-wushan')
  const guide='https://github.com/KevinYoung-Kw/scau-wushan/tree/main/game'
  assert.equal(await p.locator('#gameGuide').getAttribute('href'),'./about.html')
  for(const id of ['#journalGameGuide']){
    assert.equal(await p.locator(id).getAttribute('href'),guide)
    assert.equal(await p.locator(id).getAttribute('target'),'_blank')
  }
  for(const id of ['#go','#goMap','#repository','#viewAlbum','#gameGuide']){
    const r=await p.locator(id).boundingBox()
    assert(r&&r.y+r.height<=height+.1&&r.x>=0&&r.x+r.width<=width+.1,JSON.stringify([id,r]))
  }
  await cleanShot(p,out+'/'+name+'-home.png')
  await click('#viewAlbum')
  await p.waitForFunction(()=>document.querySelector('#fullPhoto[open]')&&[...document.querySelectorAll('.snap48 img')].every(i=>i.naturalWidth>0))
  await click('#printNext')
  await p.waitForFunction(()=>document.querySelector('#printTitle')?.textContent.includes('宁荫湖'))
  await cleanShot(p,out+'/'+name+'-album.png')
  await click('#closePhoto')
  await click('#readJournal')
  await p.locator('#journal[open]').waitFor()
  await cleanShot(p,out+'/'+name+'-journal.png')
  await p.locator('#journalGameGuide').scrollIntoViewIfNeeded()
  await cleanShot(p,out+'/'+name+'-contribute.png')
  await click('#closeJournal')
  if(name==='short'){
    await click('#filmControl')
    await p.waitForFunction(()=>document.querySelector('#campusShot')?.currentTime>.15,null,{timeout:15000})
    await click('#filmControl')
  }
  if(name==='touch')await click('[data-film="autumn"]')
  if(name==='short'){await click('#openOptions');await click('#qualityHigh');await click('#openOptions')}
  assert(!req.some(u=>/engine\.|\/campus\/|\.gz(\?|$)/.test(u)))
  const count=req.length
  await click(name==='touch'?'#goMap':'#go')
  await p.waitForFunction(()=>window.wushan?.equipment&&!document.getElementById('boot'),null,{timeout:142000})
  const snapshot=await p.evaluate(()=>({at:wushan.data().state.actor.p,weather:wushan.data().state.weather.season,overlay:wushan.overlay()}))
  assert(p.url().includes('/play.html'))
  if(name==='touch'){
    assert.equal(snapshot.overlay,'map');assert.equal(snapshot.weather,'autumn')
  }else assert(Math.abs(snapshot.at[0]-97)<1.5)
  await cleanShot(p,out+'/'+name+'-play.png')
  console.log(name,count,p.url(),snapshot.overlay,errors)
  checks.push({name,count,url:p.url(),...snapshot,errors})
  writeFileSync(out+'/front.json',JSON.stringify(checks,null,2))
  assert.deepEqual(errors,[])
  await p.close()
}
}finally{await b.close()}
