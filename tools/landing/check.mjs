// SPDX-License-Identifier: MIT
// Use the built site's real relative paths. No API keys, account or remote assets.
import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {cleanShot,launch} from '../../engine/scripts/chrome.mjs'

const home=new URL(process.argv[2]||'http://127.0.0.1:4187/')
const shots=process.env.WUSHAN_LANDING_SHOTS
if(shots)await mkdir(shots,{recursive:true})
const browser=await launch()
try{
  for(const touch of [false,true]){
    const label=touch?'touch':'desktop'
    const page=await browser.newPage({viewport:touch?{width:390,height:844}:{width:1440,height:860},
      hasTouch:touch,isMobile:touch,reducedMotion:'reduce'})
    const errors=[],requests=[]
    page.setDefaultTimeout(30000)
    page.on('pageerror',error=>{errors.push(String(error));console.error(String(error))})
    page.on('response',response=>{if(response.status()>=400)errors.push(response.status()+' '+response.url())})
    // A connection reset has no HTTP status. Ignore navigations cancelling old
    // preloads, but never let an interrupted map page or thumbnail pass silently.
    page.on('requestfailed',request=>{
      const reason=request.failure()?.errorText
      if(reason==='net::ERR_ABORTED'||page.isClosed())return
      const message=reason+' '+request.url()
      errors.push(message)
      console.error(label,message)
    })
    page.on('request',request=>requests.push(request.url()))
    const press=async selector=>touch?page.locator(selector).tap():page.locator(selector).click()
    async function frame(name){
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name+' horizontal overflow')
      if(shots)await cleanShot(page,join(shots,label+'-'+name+'.png'))
    }
    await page.goto(home.href)
    await page.waitForFunction(()=>document.querySelector('#letterTitle img')?.naturalWidth>0)
    assert.equal(await page.locator('#repository').getAttribute('href'),'https://github.com/KevinYoung-Kw/scau-wushan')
    assert.match(await page.locator('#startPlace').textContent(),/体育馆广场/)
    assert.equal(await page.title(),'游历华南农业大学')
    assert.equal(new URL(await page.locator('#go').getAttribute('href'),home).pathname,new URL('play.html',home).pathname)
    await frame('cover')
    await press('#gameGuide')
    await page.waitForSelector('#contributors dt')
    assert(await page.locator('#contributors dt').count()>0)
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await frame('guide')
    await page.goBack()
    await page.locator('#readJournal').waitFor()
    await press('#readJournal')
    await page.locator('#journal[open]').waitFor()
    assert.match(await page.locator('#engineGuide').getAttribute('href'),/\/tree\/main\/engine$/)
    await frame('journal')
    await press('#closeJournal')
    await press('#viewAlbum')
    await page.locator('#fullPhoto[open]').waitFor()
    await press('#printNext')
    await frame('album')
    await press('#closePhoto')
    await press('[data-place=lake]')
    assert.match(await page.locator('#startPlace').textContent(),/洪泽湖/)
    await press('#openOptions')
    await press('#qualityHigh')
    await page.keyboard.press('Escape')
    await press('#explore')
    await page.waitForURL(/explore\.html\?quality=clear/)
    await page.waitForFunction(()=>document.querySelector('#photo')?.naturalWidth>0)
    assert((await page.locator('#places button').count())>=39)
    assert(await page.evaluate(()=>{
      const tabs=document.querySelector('#tabs')
      return tabs.scrollWidth<=tabs.clientWidth+1&&[...tabs.children].every((t,i,all)=>
        !i||t.getBoundingClientRect().left>=all[i-1].getBoundingClientRect().right-.5)
    }),'area tabs overlap or clip')
    await page.waitForFunction(()=>{
      const list=document.querySelector('#places').getBoundingClientRect()
      const images=Array.from(document.querySelectorAll('#places img')).filter(i=>i.getBoundingClientRect().top<list.bottom)
      return images.length>0&&images.every(i=>i.complete&&i.naturalWidth>0)
    })
    await frame('atlas')
    await page.fill('#find','足球')
    await page.waitForFunction(()=>document.querySelector('#title')?.textContent.includes('六一'))
    assert.equal(new URL(await page.locator('#play').getAttribute('href'),home).hash,'#liuyi.kickoff')
    for(const id of ['district.liuyi.arrival','district.liuyistore.arrival','district.liuyiprops.arrival','liuyi.kickoff']){
      await press('#choices [data-id="'+id+'"]')
      await page.waitForFunction(id=>{
        const image=document.querySelector('#photo')
        return image?.dataset.id===id&&image.naturalWidth>0
      },id)
      const point=new URL(await page.locator('#play').getAttribute('href'),home)
      assert.equal(point.hash,'#'+id)
      assert.equal(point.searchParams.get('quality'),'clear')
    }
    await frame('football')
    await page.fill('#find','档案馆')
    assert.equal(await page.locator('#places button').count(),2)
    for(const [term,title,points,shot] of [
      ['华农档案馆','华农档案馆',['district.archives.entry'],''],
      ['天河档案馆','天河区国家档案馆',['district.tianhe.arrival','district.tianhe.gallery','district.tianhe.lobby'],'archives'],
      ['华山十二栋','华山 12 栋',['district.hs17.open'],''],
      ['华山13栋','华山 13 栋',['district.hs17.mixed'],'room'],
      ['西湖步桥','星湖石拱桥',['huashan.bridge'],'bridge'],
      ['紫荆桥','紫荆桥',['campus.zijing','campus.east-bank'],'east'],
      ['紫金桥','紫荆桥',['campus.zijing'],'zijing'],
      ['清运','西北广场清运点',['clean.start','hn001.start'],'clean'],
      ['华山下院','华山下院',['huashan.shedwalk','huashan.shedtop'],'lower'],
      ['蓝色厢式轻卡','华山快递站',['huashan.shelves','huashan.driver'],'van'],
      ['华山9栋快递站','华山快递站',['huashan.shelves'],''],
      ['华山9栋','华山 8、9 栋',['campus.hs.d08-09.lobby'],''],
      ['华山十一栋','华山 10、11 栋',['campus.hs.d10-11.lobby'],''],
      ['华山15栋','华山 15 栋',['campus.hs.d15.court'],'yard'],
      ['新学活','新学活',['huashan.activity'],''],
      ['东区运动场北侧','东区运动场北侧',['district.northfield.fitness','district.northfield.court','district.northfield.board'],'northfield'],
      ['紫金桥东引道','紫荆桥东引道',['district.eastapproach.gantry'],''],
      ['测速龙门架','紫荆桥东引道',['district.eastapproach.gantry'],''],
      ['紫荆桥东引道','紫荆桥东引道',['district.eastapproach.gantry','district.eastapproach.crossing'],'eastramp'],
      ['华山运动场','华山田径场',['huashan.stands'],'track']
    ]){
      await page.fill('#find',term)
      assert.equal(await page.locator('#title').textContent(),title)
      for(const id of points){
        await press('#choices [data-id="'+id+'"]')
        await page.waitForFunction(id=>{
          const photo=document.querySelector('#photo')
          return photo?.dataset.id===id&&photo.naturalWidth>0
        },id)
        const point=new URL(await page.locator('#play').getAttribute('href'),home)
        assert.equal(point.hash,'#'+id)
        assert.equal(point.searchParams.get('quality'),'clear')
      }
      if(shot)await frame(shot)
    }
    // Choosing the right building alone is insufficient: check the actual
    // play target before any manual click on a door, vehicle or bridge bank.
    for(const [query,id] of [
      ['东区篮球场','district.northfield.court'],['单杠','district.northfield.fitness'],['东区记分牌','district.northfield.board'],
      ['东门','district.huijinggate.entry'],['东门停车场','district.huijinggate.parking'],
      ['东校门停车场','district.huijinggate.parking'],['汇景北门','district.huijinggate.entry'],
      ['林下停车场','district.huijinggate.parking'],['东广场','district.huijinggate.square'],
      ['蓝色厢式轻卡','huashan.driver'],['华山9栋快递站','huashan.shelves'],
      ['清运车','clean.start'],['HN-001','hn001.start'],['无人车','hn001.start'],
      ['泰山快递站','district.tsexpress.hall'],['取件柜','district.tsexpress.aisle'],
      ['顺丰','district.tsexpress.canopy'],['紫金桥','campus.zijing'],
      ['紫金桥东','campus.east-bank'],['紫荆桥西','campus.zijing'],['紫荆桥东','campus.east-bank']
    ]){
      await page.fill('#find',query)
      assert.equal(new URL(await page.locator('#play').getAttribute('href'),home).hash,'#'+id,query)
      assert.equal(await page.locator('#choices [aria-pressed=true]').getAttribute('data-id'),id)
    }
    // An explicit choice in the same search must survive history restore.
    await press('#choices [data-id="campus.zijing"]')
    await page.goBack()
    await page.waitForFunction(()=>location.hash==='#campus.east-bank')
    assert.equal(await page.locator('#choices [aria-pressed=true]').getAttribute('data-id'),'campus.east-bank')
    await page.goForward()
    await page.waitForFunction(()=>location.hash==='#campus.zijing')
    assert.equal(await page.locator('#choices [aria-pressed=true]').getAttribute('data-id'),'campus.zijing')
    await page.fill('#find','游泳场')
    await page.waitForFunction(()=>document.querySelector('#title')?.textContent.includes('游泳'))
    await page.locator('#choices button').last().click()
    const link=new URL(await page.locator('#play').getAttribute('href'),home)
    assert.equal(link.pathname,new URL('play.html',home).pathname)
    assert.equal(link.searchParams.get('quality'),'clear')
    assert.match(link.hash,/^#[a-z][a-z0-9_.-]+$/)
    assert(!requests.some(url=>/\/engine\.[a-f0-9]+\.js|\/play\.html/.test(url)), 'home unexpectedly downloaded the game')
    await press('#play')
    await page.waitForURL(link.href,{waitUntil:'domcontentloaded'})
    await page.waitForFunction(()=>!!window.wushan?.actor&&!document.querySelector('#boot'),null,{timeout:120000})
    assert.deepEqual(errors,[])
    console.log(label,'home, journal, album, atlas, live player',link.hash)
    await page.close()
  }
}finally{await browser.close()}
