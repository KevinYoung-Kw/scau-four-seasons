// SPDX-License-Identifier: MIT
// Smoke check against the packaged file, offline on both a desktop and a touch viewport.
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {readFileSync,writeFileSync} from 'node:fs'
import {launch} from '../../chrome.mjs'

const [, ,input,output]=process.argv
if(!input||!output)throw Error('terrainDesk.mjs <survey.html> <new-report.json>')
const browser=await launch()
const report=[]
try{
  for(const [width,height,touch]of[[1360,840,false],[390,844,true]]){
    const issues=[]
    const pg=await browser.newPage({viewport:{width,height},hasTouch:touch,isMobile:touch,
      deviceScaleFactor:touch?2:1,offline:true,acceptDownloads:true})
    pg.setDefaultTimeout(6000)
    pg.on('request',r=>{if(/^https?:/.test(r.url()))issues.push(r.url())})
    pg.on('pageerror',e=>issues.push(e.message))
    pg.on('console',e=>{if(e.type()==='error')issues.push(e.text())})
    await pg.goto(pathToFileURL(resolve(input)).href)
    const loc=s=>pg.locator(s).first()
    const go=s=>touch?loc(s).tap():loc(s).click()
    await loc('#loading').waitFor({state:'hidden'})
    const overview=await loc('#info h1').innerText()
    assert.equal(overview,'全校分区')
    for(const m of ['survey','diff','relief'])await go('[data-mode="'+m+'"]')
    await go('#layerToggle')
    for(const key of ['grid','plan','models','issues','candidates','guards','trees']){
      const q='[data-layer="'+key+'"]'
      if(!await loc(q).isVisible())continue
      await go(q);assert(await loc(q).isChecked());await go(q)
    }
    await go('#layerToggle')
    const search=async v=>{
      await loc('#search').fill(v)
      await loc('#results').waitFor({state:'visible'})
      assert(await loc('#results button').count(),'No results for '+v)
      if(touch)await go('#results button')
      else await pg.keyboard.press('Enter')
      return loc('#info h1').innerText()
    }
    const save=async()=>{
      const wait=pg.waitForEvent('download')
      await go('#save')
      const download=await wait
      const record=JSON.parse(readFileSync(await download.path(),'utf8'))
      await download.delete()
      assert.equal(record.state,'local-study')
      assert.match(record.world,/^[0-9a-f]{64}$/)
      return record
    }
    const queries={}
    for(const v of ['林风亭','启林南37','紫荆桥','华山','X+03Y-04']){
      queries[v]=await search(v)
      assert.notEqual(queries[v],overview)
    }
    await search('159.13，-501.27')
    const pt=await save()
    assert.equal(pt.sample.x,159.13)
    assert.equal(pt.sample.y,-501.27)
    assert.equal(pt.sample.zone,'south')
    await search('1492124755.0')
    const road=await save()
    assert.equal(road.road.id,'1492124755.0')
    assert(road.samples.length>10)
    if(road.checkedWorld)assert(road.road.issues.some(q=>q.test==='核对岸线'))
    await go('#home')
    await go('details.links summary')
    if(await loc('[data-id="bridge-detail"]').count()){
      await go('[data-id="bridge-detail"]')
      assert.equal((await save()).candidate.id,'bridge-detail')
    }
    await go('#home')
    await go('[data-id="188244779.0"]')
    assert(await loc('#section').isVisible())
    const bridge=await save()
    assert(bridge.samples.some(a=>a.extra!==null&&a.old!==null&&a.extra-a.old>3))
    await go('#measure')
    const box=await loc('#map').boundingBox()
    for(const s of [.41,.59]){
      const x=box.x+box.width*s,y=box.y+box.height*.50
      if(touch)await pg.touchscreen.tap(x,y)
      else await pg.mouse.click(x,y)
    }
    const section=await save()
    assert.equal(section.selection.type,'section')
    assert(section.samples.length>20)
    const coverage=await pg.evaluate(()=>({
      horizontal:document.documentElement.scrollWidth-innerWidth,
      vertical:document.documentElement.scrollHeight-innerHeight,
      pane:document.querySelector('aside').scrollWidth-document.querySelector('aside').clientWidth
    }))
    assert(Math.max(...Object.values(coverage))<=1,JSON.stringify(coverage))
    assert.deepEqual(issues,[])
    report.push({width,height,touch,queries,sample:pt.sample.tile,bridge:bridge.samples.length,
      section:section.samples.length,coverage,issues})
    await pg.close()
    console.log(width,'ok')
  }
}finally{await browser.close()}
writeFileSync(output,JSON.stringify(report,null,2),{flag:'wx'})
