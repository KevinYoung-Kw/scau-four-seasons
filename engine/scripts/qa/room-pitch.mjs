// SPDX-License-Identifier: MIT
// QA_GAME points to a delivered LAN pack. Use the game's real scene,
// server, 5-a-side formation and controls without injecting a world state.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdirSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {launch,enterWorld,cleanShot,wakeControls} from '../chrome.mjs'

const base=resolve(process.env.QA_GAME||'local/playable'),touch=process.env.QA_TOUCH==='1'
const out=resolve(process.env.QA_OUT||resolve(process.env.WUSHAN_SCRATCH||'local','pitch-qa'))
const port=process.env.QA_PORT||'14921',host='127.0.0.1',url='http://'+host+':'+port+'/'
const rounds=Number(process.env.QA_ROUNDS??2)
assert.ok(Number.isInteger(rounds)&&rounds>=2&&rounds<=20)
mkdirSync(out,{recursive:true})
const server=spawn(process.execPath,[base+'/wushan-room.mjs','--game'],{
  env:{...process.env,ROOM_HOST:host,ROOM_PORT:port},stdio:['ignore','pipe','pipe']})
let browser
const errors=[],results={}
try{
  const [message]=await Promise.race([once(server.stdout,'data'),once(server.stderr,'data'),once(server,'exit')])
  assert.ok(String(message).includes(url),'local server must be ready')
  console.log('Local room PID',server.pid)
  browser=await launch()
  const page=await browser.newPage({viewport:touch?{width:932,height:430}:{width:1440,height:810},
    deviceScaleFactor:1,isMobile:touch,hasTouch:touch})
  page.setDefaultTimeout(50000)
  page.on('pageerror',e=>errors.push(e.message))
  const press=async selector=>{
    const el=page.locator(selector+':visible').first()
    if(touch)await el.tap({timeout:8500})
    else await el.click({timeout:8500})
  }
  const click=id=>press('[data-wl="'+id+'"]')
  await page.goto(url,{waitUntil:'domcontentloaded',timeout:120000})
  await enterWorld(page,touch)
  const renderer=await page.evaluate(()=>{
    const canvas=document.getElementById('view'),gl=canvas.getContext('webgl2')
    const info=gl.getExtension('WEBGL_debug_renderer_info')
    return {gpu:info&&gl.getParameter(info.UNMASKED_RENDERER_WEBGL),software:window.wushan.metrics().software,
      width:canvas.width,height:canvas.height}
  })
  console.log('Renderer',renderer)
  const open=async()=>{
    if(touch){
      await wakeControls(page,true)
      // The shortcut appears only after joining a room. A new arrival
      // creates one in the phone, just as they would on a real handset.
      if(!await page.locator('#quick [data-action=room]').isVisible())await press('#quick [data-action=phone]')
      await press('[data-action=room]')
    }
    else await page.keyboard.press('F2')
    await page.waitForFunction(()=>window.wushan.room().visible)
  }
  const measure=async(name,perform)=>{
    await page.evaluate(()=>{
      const times=[],long=[],rows=[],start=performance.now()
      const obs=new PerformanceObserver(list=>long.push(...list.getEntries().map(e=>e.duration)))
      obs.observe({type:'longtask'})
      let prev=start
      const tick=()=>{
        const t=performance.now(),m=window.wushan.metrics()
        times.push(t-prev);prev=t
        rows.push([m.frame,m.timing.submittedMs,m.draws,m.triangles])
        handle=requestAnimationFrame(tick)
      }
      let handle=requestAnimationFrame(tick)
      window.endPitchSample=()=>{
        cancelAnimationFrame(handle);obs.disconnect()
        times.shift()
        const quantiles=values=>{
          values.sort((a,b)=>a-b)
          return [.5,.95,.99,1].map(f=>+values[Math.floor((values.length-1)*f)].toFixed(2))
        }
        const m=window.wushan.metrics(),r=window.wushan.room()
        return {ms:Math.round(performance.now()-start),frames:rows.at(-1)[0]-rows[0][0],
          interval:quantiles(times),submitted:quantiles(rows.map(x=>x[1])),
          over25:times.filter(t=>t>25).length,over50:times.filter(t=>t>50).length,
          tasks:long.length,longest:Math.max(0,...long),draws:quantiles(rows.map(x=>x[2])),
          triangles:quantiles(rows.map(x=>x[3])),geometries:m.geometries,textures:m.textures,
          seats:r.frame?.actors.length,hits:r.frame?.game?.hits,scale:m.scale}
      }
    })
    await perform()
    const row=results[name]=await page.evaluate(()=>window.endPitchSample())
    console.log(name,JSON.stringify(row))
    assert.ok(row.frames>0,'the game must submit actual frames')
    assert.equal(row.seats,10)
    return row
  }
  await open();await click('create')
  await page.waitForFunction(()=>window.wushan.room().frame?.actors.length===1)
  await page.waitForTimeout(1500)
  const cdp=await page.context().newCDPSession(page)
  const directions={w:[0,-1],a:[-1,0],s:[0,1],d:[1,0]}
  const run=async()=>{
    if(touch)await press('[data-stroke=primary]')
    else await page.keyboard.press('j')
    const box=touch&&await page.locator('#wl-move').boundingBox()
    const input=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints})
    const stick=(x=0,y=0)=>({id:1,x:Math.round(box.x+box.width*(.5+.46*x)),y:Math.round(box.y+box.height*(.5+.46*y))})
    if(touch){assert.ok(box);await input('touchStart',stick())}
    else await page.keyboard.down('ShiftLeft')
    let peak=0
    for(const key of 'wdawsdaswdas'){
      if(touch)await input('touchMove',stick(...directions[key]))
      else await page.keyboard.down(key)
      await page.waitForTimeout(550)
      const speed=await page.evaluate(()=>{
        const r=window.wushan.room()
        return r.frame.actors.find(a=>a.id===r.id)?.speed??0
      })
      peak=Math.max(peak,speed)
      if(!touch)await page.keyboard.up(key)
    }
    if(touch)await input('touchEnd')
    else await page.keyboard.up('ShiftLeft')
    assert.ok(peak>2,'real movement input should reach the room')
  }
  for(let index=0;index<rounds;index++){
    const round=index===0?'first':index===1?'repeat':'repeat-'+(index+1)
    if(index>0)await open()
    await measure(round+'-entry',async()=>{
      await click('drill')
      await page.waitForFunction(()=>{
        const r=window.wushan.room()
        return r.match&&r.frame?.game?.sport==='football'&&!document.querySelector('#view[aria-busy=true]')
      })
      await page.waitForTimeout(3500)
    })
    if(round==='first'){
      if(process.env.QA_CAPTURE!=='0')await cleanShot(page,out+'/kickoff.png')
      await measure('kickoff',()=>page.waitForTimeout(3000))
      assert.ok((await measure('play',run)).hits>0)
      if(process.env.QA_CAPTURE!=='0')await cleanShot(page,out+'/play.png')
    }
    await click('quit');await click('quit-now')
    await page.waitForFunction(()=>!window.wushan.room().frame.game&&!window.wushan.room().match)
    await page.waitForTimeout(900)
  }
  // The first trip also loads the district. Compare full teams only once
  // that work has settled, allowing room for a different label or trim.
  if(rounds>=4){
    const first=results['repeat-entry'],last=results['repeat-'+rounds+'-entry']
    assert.ok(last.geometries<=first.geometries+8,'repeated entry must release old rigs')
    assert.ok(last.textures<=first.textures+4,'repeated entry must release old portraits')
  }
  assert.deepEqual(errors,[])
  writeFileSync(out+'/cadence.json',JSON.stringify({touch,renderer,quantiles:[.5,.95,.99,1],results},null,2))
}finally{
  try{await browser?.close()}finally{
    if(server.exitCode===null&&server.signalCode===null){
      const closed=once(server,'close');server.kill('SIGTERM');await closed
    }
  }
}
