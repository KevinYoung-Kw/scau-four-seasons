// SPDX-License-Identifier: MIT
// WUSHAN_URL=http://127.0.0.1:4815/play.html node scripts/qa/rhythm.mjs
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {launch,cleanShot} from '../chrome.mjs'
import {register} from 'tsx/esm/api'
register()
const {chart}=await import('../../src/systems/rhythm/songs.ts')

const url=new URL(process.env.WUSHAN_URL||'http://127.0.0.1:4815/')
url.searchParams.set('capture','')
url.searchParams.set('quality','clear')
url.hash='campus.arcade'
const out=process.env.QA_OUT||'local/rhythm',reports=[]
mkdirSync(out,{recursive:true})
const b=await launch()
try{
  for(const [name,width,height] of [['desktop',1440,900],['portrait',390,844],['landscape',852,393]]){
    const touch=name!=='desktop'
    const p=await b.newPage({viewport:{width,height},locale:'zh-CN',isMobile:touch,hasTouch:touch,deviceScaleFactor:1})
    p.setDefaultTimeout(60000)
    const errors=[]
    p.on('pageerror',e=>errors.push(e.message))
    p.on('response',r=>{if(r.status()>=400)errors.push(r.url())})
    const step=(n=1)=>p.evaluate(count=>{const w=window.wushan;w.renderSteps(count);return w.rhythm()},n)
    const frames=async(n=11)=>{for(let i=0;i<n;i++)await step(8)}
    const shot=id=>cleanShot(p,out+'/'+name+'-'+id+'.png')
    const position=()=>p.evaluate(()=>window.wushan.data().state.actor.p)
    const press=key=>p.keyboard.press(key)
    const button=op=>p.locator('#rhythm [data-rhythm-op='+op+']')
    const unit=height/Math.max(1.14,1.092*height/width)
    const at=(x,y)=>({x:width*.5+unit*x,y:height*.5+unit*y})
    const tap=async(x,y)=>{
      const z=at(x,y)
      if(touch)await p.touchscreen.tap(z.x,z.y)
      else await p.mouse.click(z.x,z.y)
    }
    await p.goto(url.href)
    await p.waitForFunction(()=>window.wushan?.renderSteps&&!document.querySelector('#boot'))
    await p.evaluate(async()=>{const w=window.wushan;w.renderSteps(12);await w.warm();w.renderSteps(63);await w.warm()})
    assert(!(await step()).near)
    await p.keyboard.down('w')
    for(let i=0;i<22;i++)if((await step(6)).near)break
    await p.keyboard.up('w')
    assert.equal((await step(24)).near?.side,1)
    const entry=p.locator((touch?'#touch-buttons':'#interaction')+' [data-action=use]')
    assert(await entry.isVisible())
    const before=await position()
    await shot('approach')
    if(touch)await entry.tap()
    else await press('e')
    await frames()
    const choice=(await step()).session
    assert.equal(choice.phase,'select')
    assert.equal(choice.song,'lagoon')
    assert(!await p.locator('#hud').isVisible())
    const prepared=()=>p.waitForFunction(()=>window.wushan.audio.inspect().records.ready.includes(window.wushan.rhythm().session.song))
    await prepared()
    await step(5)
    await shot('choose')
    await button('options').click()
    await button('early').click()
    await button('faster').click()
    const prefs=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('wushan.ripple.tune')))
    assert.deepEqual(await prefs(),{speed:2,delay:10})
    await shot('settings')
    await button('reset').click()
    assert.deepEqual(await prefs(),{speed:1,delay:0})
    await button('options').last().click()
    if(touch)await tap(0,.122)
    else await press('ArrowUp')
    assert.equal((await step()).session.mode,1)
    if(touch)await tap(0,.122)
    else await press('ArrowDown')
    assert.equal((await step()).session.mode,0)
    if(touch)await tap(.29,.026)
    else await press('ArrowRight')
    assert.equal((await step()).session.song,'soda')
    await tap(-.29,.026)
    assert.equal((await step()).session.song,'lagoon')
    await prepared()
    if(touch)await tap(0,.225)
    else await press('Space')
    assert.equal((await step()).session.phase,'playing')
    const session=await p.context().newCDPSession(p)
    const send=async(type,points=[])=>{
      // Chromium can defer pointermove to the next animation frame.
      // In capture mode hundreds of game ticks may elapse before that
      // frame. Wait for DOM delivery, never for a particular judgement.
      if(type==='touchMove')await p.evaluate(()=>{
        window.arcadeMove=null
        window.addEventListener('pointermove',e=>{window.arcadeMove=[e.clientX,e.clientY]},{capture:true,once:true})
      })
      await session.send('Input.dispatchTouchEvent',{type,touchPoints:points})
      if(type==='touchMove')await p.waitForFunction(({x,y})=>window.arcadeMove&&
        Math.hypot(window.arcadeMove[0]-x,window.arcadeMove[1]-y)<2,points[0],{timeout:2500})
    }
    const point=i=>{
      const a=(i+.5)*Math.PI/4-Math.PI/2
      return {...at(.431*Math.cos(a),.431*Math.sin(a)),id:i+1}
    }
    // Every actuator, read back before release. D and A must not leak
    // into walking. The song is still in its four-beat lead-in.
    const keys=['j','k','l',';','a','s','d','f']
    for(let i=0;i<8;i++){
      if(touch)await send('touchStart',[point(i)])
      else await p.keyboard.down(keys[i])
      const r=(await step()).session.round
      assert.equal(r.pressed.filter(Boolean).length,1)
      assert(r.pressed[i],name+' pad '+i)
      if(touch)await send('touchEnd')
      else await p.keyboard.up(keys[i])
      assert(!(await step()).session.round.pressed.some(Boolean))
    }
    if(touch){
      await send('touchStart',[point(7),point(0)])
      assert.equal((await step()).session.round.pressed.filter(Boolean).length,2)
      await send('touchCancel')
      assert(!(await step()).session.round.pressed.some(Boolean))
    }
    const until=async ticks=>{
      const prev=Math.round((await step(0)).session.time*90)
      for(let left=ticks-prev;left>0;left-=720)await step(Math.min(left,720))
    }
    const initial=(await step(0)).session
    const first=initial.next[0]
    assert.equal(first.lane,7)
    await until(Math.round(first.at*90)-1)
    if(touch)await tap(-.165,-.398)
    else await press('f')
    assert.equal((await step()).session.round.perfect,1)
    await step(5)
    await shot('perfect')
    if(touch)await button('play').tap()
    else await press('Space')
    const pause=(await step()).session
    assert.equal(pause.phase,'paused')
    assert.equal((await step(180)).session.time,pause.time)
    await tap(0,.09)
    assert.equal((await step()).session.phase,'playing')
    await button('sound').click()
    assert.equal(await button('sound').getAttribute('aria-pressed'),'false')
    await button('sound').click()
    assert.equal(await button('sound').getAttribute('aria-pressed'),'true')
    let result
    for(let i=0;i<12;i++){
      result=(await step(729)).session
      if(result.phase==='result')break
    }
    assert.equal(result.phase,'result')
    assert.equal(result.round.hits,1)
    assert.equal(result.score,Math.round(100000/result.round.judged.length))
    assert.equal(await p.evaluate(()=>localStorage.getItem('wushan.ripple.2.lagoon.0')),String(result.score))
    await shot('result')
    await tap(0,.24)
    assert.equal((await step()).session.round.hits,0)
    let sweep=0
    if(touch){
      // One pointer must cross four switches. Do not award the next
      // checkpoint early as the finger first crosses a sector boundary.
      await press('Backspace')
      await step()
      await tap(0,.122)
      assert.equal((await step()).session.mode,1)
      await tap(0,.225)
      assert.equal((await step()).session.phase,'playing')
      const notes=chart('lagoon',1).notes
      const first=notes.findIndex(n=>n.next!==undefined)
      assert(first>=0)
      await until(Math.round((notes[first].at-.42)*90))
      await shot('sweep')
      for(let j=first;j<=first+3;j++){
        const n=notes[j],tick=Math.round(n.at*90)
        if(j!==first){
          await until(tick-9)
          const a=(n.lane+.04)*Math.PI/4-Math.PI/2
          await send('touchMove',[{...at(.431*Math.cos(a),.431*Math.sin(a)),id:15}])
          assert.equal((await step()).session.round.judged[j],null)
        }
        await until(tick-1)
        await send(j===first?'touchStart':'touchMove',[{...point(n.lane),id:15}])
        assert.equal((await step()).session.round.judged[j],'perfect')
        sweep++
      }
      await send('touchEnd')
      assert(!(await step()).session.round.pressed.some(Boolean))
      await button('exit').tap()
    }else await press('Escape')
    await frames()
    assert(!(await step()).session)
    assert(await p.locator('#hud').isVisible())
    const drift=Math.hypot(...(await position()).map((v,i)=>v-before[i]))
    assert(drift<.018,'unexpected displacement '+drift)
    if(!touch){
      // Approach the other player station from the first-person camera.
      await p.evaluate(()=>window.wushan.command({type:'look',yaw:0,pitch:-.1}))
      await step()
      await p.keyboard.down('w')
      for(let i=0;i<18;i++)if((await step(6)).near?.side===0)break
      await p.keyboard.up('w')
      assert.equal((await step(12)).near?.side,0)
      await press('c')
      await frames()
      await press('e')
      await frames()
      assert.equal((await step()).session.side,0)
      await shot('left')
      await press('e')
      await frames()
      assert(!(await step()).session)
      await p.keyboard.down('s')
      await step(35)
      await p.keyboard.up('s')
      assert((await position())[2]>before[2]-.9)
    }
    assert.deepEqual(errors,[])
    reports.push({name,pads:8,twoFinger:touch,sweep,settings:true,score:result.score,drift,errors})
    console.log(reports.at(-1))
    await p.close()
  }
  writeFileSync(out+'/report.json',JSON.stringify(reports,null,2)+'\n')
}finally{await b.close()}
