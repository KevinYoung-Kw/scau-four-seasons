// SPDX-License-Identifier: MIT
// Real cold start + install, offline restart, uninstall in an isolated profile.
// Run against npm run market:serve or pass a local web preview as argv[2].
import assert from 'node:assert/strict'
import {launch,enterWorld} from '../chrome.mjs'
import {mkdirSync} from 'node:fs'
const root=new URL(process.argv[2]??'http://127.0.0.1:4187/')
root.hash='arena'
const browser=await launch()
const ctx=await browser.newContext({viewport:{width:1366,height:850},reducedMotion:'reduce'})
const page=await ctx.newPage()
const errors=[],requests=[]
const folder='local/outing/market-checks/'
mkdirSync(folder,{recursive:true})
page.setDefaultTimeout(35000)
page.on('pageerror',error=>{errors.push(error.message);console.error('Browser:',error.message)})
page.on('request',r=>{
  const path=new URL(r.url()).pathname
  if(path.includes('/market/')||path.endsWith('.wspack'))requests.push(path)
})
const cold=async()=>{
  await page.goto(root.href,{waitUntil:'domcontentloaded',timeout:120000})
  await page.waitForFunction(()=>window.wushan?.market?.()?.ready&&!document.querySelector('#boot'),null,{timeout:150000})
  await enterWorld(page,false)
}
const count=()=>requests.filter(s=>s.endsWith('.wspack')).length
const action=key=>page.locator('[data-action="'+key+'"]:visible').first()
const tap=async key=>action(key).click()
const installed=()=>page.evaluate(()=>wushan.market().installed.map(x=>x.id))
const snap=async name=>{
  await page.mouse.move(5,5)
  await page.locator('#handset').screenshot({path:folder+name+'.png',animations:'disabled'})
}
const id='wushan.breakout'
const path='**/market/v1/*.wspack'
const openApp=async key=>{
  await tap(key)
  await page.locator('.wo-lobby').waitFor()
  assert.equal(await page.evaluate(()=>wushan.backpack().session?.screen),'lobby')
}
const exit=async()=>{
  await page.locator('button[data-bag=campus]:visible').first().click()
  await page.waitForFunction(()=>wushan.backpack().session===null&&!wushan.overlay())
}
try{
  await cold()
  assert.deepEqual(await installed(),[])
  await page.keyboard.press('p')
  await action('market').waitFor()
  await snap('01-home')
  assert.deepEqual(requests,[])
  console.log('Fresh campus and home have zero market requests')
  await tap('market')
  await page.locator('.store-cover img').waitFor()
  await action('market-get:'+id).waitFor()
  assert.equal(count(),0)
  assert.equal(requests.filter(s=>s.endsWith('/catalog.json')).length,1)
  await snap('02-store')
  const first=await action('market-get:'+id).evaluate(el=>{
    const box=el.getBoundingClientRect(),screen=el.closest('.phone-body').getBoundingClientRect()
    return box.bottom<=screen.bottom+1&&box.top>=screen.top-1
  })
  assert.ok(first,'install must be visible on the first desktop screen')
  await page.setViewportSize({width:866,height:475})
  await snap('03-small')
  await page.setViewportSize({width:1366,height:850})
  console.log('Discovery reads only catalog and cover')
  let release
  const hold=new Promise(resolve=>{release=resolve})
  await page.route(path,async route=>{await hold;await route.abort().catch(()=>{})},{times:1})
  const request=page.waitForRequest(path)
  await tap('market-get:'+id)
  await request
  await tap('market-cancel')
  release()
  await page.waitForFunction(()=>wushan.market().message.includes('取消'))
  assert.deepEqual(await installed(),[])
  await page.route(path,route=>route.fulfill({status:200,body:'invalid'}),{times:1})
  await tap('market-get:'+id)
  await page.waitForFunction(()=>wushan.market().message.includes('不完整'))
  assert.deepEqual(await installed(),[])
  console.log('Cancellation and interruption kept the base installation intact')
  const received=page.waitForResponse(path)
  await tap('market-get:'+id)
  const response=await received
  assert.equal(response.status(),200)
  await action('market-open:'+id).waitFor()
  assert.deepEqual(await installed(),[id])
  assert.equal(count(),3)
  const encoded=Number(response.headers()['content-length'])
  const bytes=await page.evaluate(()=>wushan.market().installed[0].bytes)
  console.log('Installed',bytes,'bytes, transmitted',encoded,'bytes',response.headers()['content-encoding'])
  await snap('04-installed')
  await openApp('market-open:'+id)
  await page.screenshot({path:folder+'05-lobby.jpg',quality:85})
  await exit()
  const seen=requests.length
  await page.route('**/market/**',route=>route.abort())
  await page.reload({waitUntil:'domcontentloaded',timeout:120000})
  await page.waitForFunction(()=>window.wushan?.market?.()?.ready&&!document.querySelector('#boot'),null,{timeout:150000})
  await enterWorld(page,false)
  await page.keyboard.press('p')
  await action('launch:'+id).waitFor()
  await snap('06-home-installed')
  await openApp('launch:'+id)
  await exit()
  assert.equal(requests.length,seen,'reopen needs no network market or package request')
  console.log('Desktop icon survived reload and opened with the market blocked')
  await page.keyboard.press('p')
  await tap('market')
  await tap('market-installed')
  await tap('market-remove:'+id)
  await action('market-keep').waitFor()
  await snap('07-confirm')
  await tap('market-remove:'+id)
  await page.waitForFunction(()=>!wushan.market().installed.length&&!wushan.market().job)
  await tap('home')
  assert.equal(await action('launch:'+id).count(),0)
  assert.equal(count(),3)
  assert.deepEqual(errors,[])
  console.log('Uninstall required confirmation and removed the shortcut. No script errors.')
}catch(e){
  console.error('Last requests:',requests.slice(-5))
  console.error('Game:',await page.evaluate(()=>({overlay:window.wushan?.overlay?.(),market:window.wushan?.market?.(),
    text:document.querySelector('#handset')?.textContent?.slice(-320),boot:document.querySelector('#boot')?.textContent?.slice(-90)})).catch(()=>null))
  await page.screenshot({path:folder+'error.jpg',quality:72,timeout:8000}).catch(()=>{})
  throw e
}finally{await browser.close()}
