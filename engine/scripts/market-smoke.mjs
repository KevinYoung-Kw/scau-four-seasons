// SPDX-License-Identifier: MIT
// Verify the market shell with either an empty catalog or published apps.
import assert from 'node:assert/strict'
import {launch,enterWorld} from './chrome.mjs'

const url=new URL(process.argv[2]??'http://127.0.0.1:4187/')
url.hash='arena'
const browser=await launch()
try{
  const page=await browser.newPage({viewport:{width:1366,height:850},reducedMotion:'reduce'})
  const requests=[],errors=[]
  page.on('request',request=>{
    const path=new URL(request.url()).pathname
    if(path.includes('/market/')||path.endsWith('.wspack'))requests.push(path)
  })
  page.on('pageerror',error=>errors.push(error.message))
  await page.goto(url.href,{waitUntil:'domcontentloaded',timeout:120000})
  await page.waitForFunction(()=>window.wushan?.market?.()?.ready&&!document.querySelector('#boot'),null,{timeout:150000})
  await enterWorld(page,false)
  const tap=key=>page.locator('[data-action="'+key+'"]:visible').first().click()
  await page.keyboard.press('p')
  await page.locator('[data-action="market"]:visible').first().waitFor()
  assert.deepEqual(requests,[])
  await tap('market')
  await page.waitForFunction(()=>!wushan.market().loading)
  const state=await page.evaluate(()=>wushan.market())
  assert.deepEqual(state.installed,[])
  assert.equal(state.message,'')
  assert.ok(requests.some(path=>path.endsWith('/catalog.json')))
  assert.equal(requests.filter(path=>path.endsWith('.wspack')).length,0)
  await tap('market-installed')
  await page.locator('.store-empty').waitFor()
  const file=page.locator('#market-file')
  await file.setInputFiles({name:'test.wspack',mimeType:'application/octet-stream',buffer:Buffer.from('{}')})
  await page.locator('.store-flash.warning').waitFor()
  assert.deepEqual(await page.evaluate(()=>wushan.market().installed),[])
  await page.keyboard.press('p')
  await page.keyboard.press('b')
  await page.locator('[data-bag="tab:extras"]:visible').click()
  await page.locator('.market-app').waitFor()
  await page.keyboard.press('p')
  assert.equal(await page.evaluate(()=>wushan.backpack().visible),false)
  // B still retrieves the loose football before any training session exists.
  await page.evaluate(()=>wushan.command({type:'travel',id:'liuyi.kickoff'}))
  await page.waitForFunction(()=>wushan.football()?.context?.zone)
  const football=()=>page.evaluate(()=>wushan.football().context)
  assert.equal((await football()).training,false)
  await page.keyboard.press('b')
  assert.equal(await page.evaluate(()=>wushan.backpack().visible),false,'B must return the ball on the pitch')
  await page.waitForFunction(()=>wushan.football()?.context?.training)
  assert.equal((await football()).field,'liuyi.pitch')
  assert.deepEqual(errors,[])
  console.log('Campus, phone and backpack work without preinstalling anything. Catalog entries:',state.apps.length)
}finally{await browser.close()}
