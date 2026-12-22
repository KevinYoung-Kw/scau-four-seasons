// SPDX-License-Identifier: MIT
// Two independent rendered clients and four light WebSocket peers. The
// real server owns every seat. Only standard inputs and public UI are used.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {WebSocket} from 'ws'
import {wakeControls} from '../chrome.mjs'

export function virtualPad(){
  const buttons=Array.from({length:17},()=>({pressed:false,value:0,touched:false}))
  const pad=window.qaPad={index:0,mapping:'standard',connected:true,axes:[0,0,0,0],buttons}
  Object.defineProperty(navigator,'getGamepads',{value:()=>pad.connected?[pad]:[]})
}
async function sample(page,key=-1,axes=[0,0,0,0]){
  await page.evaluate(({key,axes})=>{
    const p=window.qaPad
    p.axes=axes
    p.buttons.forEach((b,i)=>{b.pressed=i===key;b.value=+b.pressed})
    return new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())))
  },{key,axes})
}
async function peer(url,world,invite,i){
  const ws=new WebSocket(url.replace('http:','ws:')+'room',{origin:new URL(url).origin})
  await once(ws,'open')
  const next=once(ws,'message')
  ws.send(JSON.stringify({type:'hello',v:1,world,invite}))
  const hello=JSON.parse((await next)[0].toString())
  assert.equal(hello.type,'welcome')
  ws.send(JSON.stringify({type:'input',seq:1,input:{op:'pose',mode:'foot',p:[103+i,.1,466+i],yaw:0,speed:0}}))
  return ws
}
async function screen(page,size){
  const [width,height]=size.split('x').map(Number)
  await page.setViewportSize({width,height})
  await page.waitForTimeout(440)
}
async function visibleControls(p){
  const hidden=await p.evaluate(()=>[...document.querySelectorAll('#wl-panel button:enabled')].filter(el=>{
    const r=el.getBoundingClientRect()
    if(!r.width||!r.height)return false
    return r.left<-.5||r.right>innerWidth+.5||r.top<-.5||r.bottom>innerHeight+.5||
      !el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))
  }).map(b=>b.dataset.wl))
  assert.deepEqual(hidden,[],'all room actions must fit without scrolling')
}
export async function journey({a,url,openPage,openRoom,click,shot,snap,wait,state,quitMatch,leave,log}){
  const focus=key=>a.waitForFunction(k=>document.activeElement?.dataset.wl===k,key,{timeout:4000})
  const tap=async k=>{await sample(a,k);await sample(a)}
  const peers=[]
  let world
  a.on('websocket',socket=>socket.on('framesent',({payload})=>{
    if(typeof payload==='string'&&payload.startsWith('{"type":"hello"'))world=JSON.parse(payload).world
  }))
  await click(a,'back');await openRoom(a)
  await focus('create')
  await a.keyboard.press('ArrowDown');await focus('enter')
  await a.keyboard.press('Enter');await a.locator('#wl-code').fill('incomplete')
  await a.keyboard.press('Enter');assert.equal((await state(a)).state,'offline')
  assert.match(await a.locator('#wl-error').innerText(),/完整/)
  await a.keyboard.press('Escape');await focus('enter')
  await tap(12);await focus('create')
  await tap(0);await wait(a,'x.state==="online"&&f?.actors.length===1')
  await click(a,'share');await click(a,'copy')
  await a.waitForFunction(()=>document.getElementById('wl-error').innerText.includes('复制'))
  const link=await a.evaluate(()=>navigator.clipboard.readText())
  assert.ok(link.startsWith(url+'#room='))
  await click(a,'back')
  const b=await openPage(true,link)
  await wait(b,'x.visible')
  await click(b,'join')
  await wait(b,'f?.actors.length===2')
  await wait(a,'f?.actors.length===2')
  assert.equal(await b.evaluate(()=>location.hash),'')
  assert.ok(world)
  try{
    for(let i=0;i<4;i++)peers.push(await peer(url,world,new URL(link).hash.slice(6),i))
    await wait(a,'f?.actors.length===6')
    await wait(b,'f?.actors.length===6')
    await a.waitForSelector('[data-wl=share]:disabled')
    await visibleControls(a)
    await snap(a,'six-seats');await shot(a,'26-six')
    for(const size of ['932x430','844x390','740x360','568x320','320x568','390x844']){
      await screen(b,size);await visibleControls(b)
      await shot(b,'27-six-'+size)
    }
    log('six seats visible, all actions within viewport')
  }finally{
    for(const ws of peers){
      ws.send(JSON.stringify({type:'bye'}));ws.close()
    }
  }
  await wait(a,'f?.actors.length===2')
  await wait(b,'f?.actors.length===2')
  await click(b,'back');await wakeControls(b,true)
  const menu=b.locator('#quick [data-action=room]')
  await menu.tap({timeout:4500})
  await wait(b,'x.visible')
  await click(b,'back');await wakeControls(b,true)
  await b.locator('#quick [data-action=orientation]').tap()
  await b.waitForTimeout(800)
  await wakeControls(b,true)
  await menu.tap();await wait(b,'x.visible');await visibleControls(b)
  await click(b,'back')
  await click(a,'bird');await wait(b,'f?.offer?.sport==="badminton"')
  await click(b,'accept')
  await wait(a,'x.match&&g?.phase==="ready"',45000);await wait(b,'x.match&&g?.phase==="ready"',45000)
  await b.waitForTimeout(1150)
  const me=(await state(b)).id
  await b.context().setOffline(true)
  await wait(b,'x.state==="retry"');await wait(a,'f?.missing?.length===1')
  await shot(a,'28-hold');await a.keyboard.press('j')
  assert.equal((await state(a)).frame.game.hits,0)
  await b.context().setOffline(false)
  await wait(b,'x.id==="'+me+'"&&x.state==="online"&&x.match',8500)
  await wait(a,'!f?.missing&&x.match')
  await snap(b,'resumed')
  await a.bringToFront()
  const start=(await state(b)).frame.actors.find(x=>x.id===me).p
  const pad=await b.locator('#wl-move').boundingBox()
  assert.ok(pad.width>72)
  // The server holds fixed service positions until the first hit.
  await sample(a);await tap(0)
  await wait(b,'g?.hits>0',4000)
  // In the rotated phone, physical down is screen right along the baseline.
  await b.mouse.move(pad.x+pad.width*.5,pad.y+pad.height*.5);await b.mouse.down()
  await b.mouse.move(pad.x+pad.width*.5,pad.y+pad.height*.8)
  await b.waitForTimeout(370);await b.mouse.up()
  await wait(b,'f.actors.some(a=>a.id===x.id&&Math.abs(a.p[2]-'+start[2]+')>.23)',3400)
  const end=(await state(b)).frame.actors.find(x=>x.id===me).p
  assert.ok(Math.abs(end[2]-start[2])>Math.abs(end[0]-start[0]),'rotated move points down the expected axis')
  log('pad serve and rotated joystick passed after recovery')
  for(let i=0;i<12;i++){
    await wait(a,'g?.phase==="over"||g?.phase==="ready"',12000)
    const g=(await state(a)).frame.game
    if(g.phase==='over')break
    const server=g.owner===me?b:a
    const old=g.score[0]+g.score[1]
    await server.keyboard.press('j')
    await wait(a,'g?.score[0]+g?.score[1]>'+old,8500)
  }
  await wait(b,'g?.phase==="over"')
  await wait(a,'g?.phase==="over"')
  await shot(a,'29-results');await snap(a,'final')
  await click(a,'again');await click(b,'again')
  await wait(a,'g?.phase==="ready"&&g.score[0]+g.score[1]===0')
  await wait(b,'g?.phase==="ready"&&g.score[0]+g.score[1]===0')
  await snap(b,'rematch')
  await quitMatch(b);await wait(a,'!g')
  await openRoom(a);await click(a,'leave');await a.keyboard.press('Escape')
  assert.equal((await state(a)).state,'online')
  await leave(a)
  await wait(b,'f?.lobby?.owner===x.id')
  await openRoom(b);await leave(b)
  assert.equal(await b.locator('#quick [data-action=room]').count(),0)
}

async function checkAnswers(p){
  const bad=await p.evaluate(()=>[...document.querySelectorAll('.exchange.passing button[data-action]')].filter(button=>{
    const r=button.getBoundingClientRect()
    const overlap=[...document.querySelectorAll('#touch-buttons button,#stick')].some(c=>{
      const b=c.getBoundingClientRect()
      return b.width&&!(r.left>=b.right||r.right<=b.left||r.bottom<=b.top||r.top>=b.bottom)
    })
    return overlap||r.height<43||r.width<43||r.left<0||r.right>innerWidth||r.top<0||r.bottom>innerHeight||
      !button.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))
  }).map(el=>el.dataset.action))
  assert.deepEqual(bad,[])
  assert.equal(await p.locator('.exchange.passing:visible').count(),1)
  assert.equal(await p.locator('#wl-invite,#wl-context,#wl-say:visible').count(),0)
}

// Two physical contacts. A second finger must be able to answer while the
// first is still walking, even when the browser never synthesizes a click.
async function movingDecline(p){
  const session=await p.context().newCDPSession(p)
  const point=async(selector,id)=>{
    const r=await p.locator(selector).boundingBox()
    assert.ok(r)
    return {id,x:Math.round(r.x+r.width*.5),y:Math.round(r.y+r.height*.5)}
  }
  const touch=(type,...touchPoints)=>session.send('Input.dispatchTouchEvent',{type,touchPoints})
  const stick=await point('#stick',1),choice=await point('[data-action="room-answer:decline"]',2)
  try{
    await touch('touchStart',stick);stick.y-=18;await touch('touchMove',stick)
    await p.waitForSelector('#stick.pressed',{timeout:1600})
    await touch('touchStart',stick,choice)
    // With active contacts CDP takes the identifiers of the released fingers.
    await touch('touchEnd',choice)
    assert.equal(await p.locator('#stick.pressed').count(),1,'the primary contact is still steering')
    await p.locator('.exchange.passing').waitFor({state:'hidden',timeout:1800})
  }finally{await touch('touchEnd');await session.detach()}
}
export async function conversation({a,url,openPage,openRoom,click,shot,wait,state,quitMatch,leave,log}){
  await click(a,'create');await wait(a,'x.state==="online"&&f?.actors.length===1')
  await click(a,'share');await click(a,'copy')
  await a.waitForFunction(()=>document.getElementById('wl-error').innerText.includes('复制'))
  const link=await a.evaluate(()=>navigator.clipboard.readText())
  assert.ok(link.startsWith(url+'#room='))
  await click(a,'back')
  const b=await openPage(true,link)
  await wait(b,'x.visible');await click(b,'join')
  await wait(b,'f?.actors.length===2');await wait(a,'f?.actors.length===2')
  await click(b,'back')
  await screen(b,'770x354')
  const line=p=>p.locator('.exchange.passing [data-action="room-answer:accept"]')
  await click(a,'bird');await line(b).waitFor({timeout:4000})
  await wakeControls(b,true)
  await checkAnswers(b)
  assert.match(await b.innerText('.exchange.passing p'),/羽毛球/)
  await shot(b,'30-offer-770x354')
  await movingDecline(b)
  await wait(b,'!!f?.offer&&!g&&!x.visible')
  await b.waitForSelector('#quick .waiting-invite',{state:'attached',timeout:3000})
  await openRoom(b)
  const answer=await b.waitForSelector('#wl-session [data-wl=accept]')
  const seconds=await b.locator('#wl-session time').innerText()
  await b.waitForFunction(previous=>document.querySelector('#wl-session time')?.textContent!==previous,seconds,{timeout:3000})
  assert.ok(await answer.evaluate(el=>el.isConnected),'seconds cannot remount a current action')
  await shot(b,'31-in-room')
  await openRoom(a);await click(a,'cancel')
  await wait(b,'!f?.offer');await wait(a,'!f?.offer')
  await click(a,'back')
  // While looking at a phone, the invitation must wait its turn. Leave it
  // open longer than the entire transient lifetime, then answer normally.
  await a.keyboard.press('p')
  await a.waitForFunction(()=>document.getElementById('modal').style.getPropertyValue('--lift')==='1.0000')
  await click(b,'pair')
  await wait(a,'f?.offer?.sport==="football"')
  await a.waitForSelector('#quick .waiting-invite',{state:'attached',timeout:3000})
  for(const ms of [350,9900]){
    await a.waitForTimeout(ms)
    assert.equal(await a.locator('.exchange.passing:visible,#wl-say:visible').count(),0)
    assert.equal(await a.locator('#modal').isVisible(),true)
  }
  await a.keyboard.press('p')
  await a.locator('#modal').waitFor({state:'hidden',timeout:3500})
  await line(a).waitFor({timeout:5000})
  assert.match(await a.innerText('.exchange.passing p'),/五人制.*一队/)
  await a.waitForTimeout(520)
  await shot(a,'32-football-offer')
  await a.keyboard.press('Backspace')
  await line(a).waitFor({state:'hidden',timeout:2500})
  await openRoom(b);await click(b,'cancel')
  await wait(b,'!f?.offer');await wait(a,'!f?.offer')
  await click(b,'back');await openRoom(a)
  await click(a,'doubles');await line(b).waitFor({timeout:4000})
  for(const size of ['568x320','390x844','320x568','932x430']){
    await screen(b,size)
    await wakeControls(b,true)
    await checkAnswers(b)
    await shot(b,'33-offer-'+size)
  }
  await line(b).waitFor({state:'hidden',timeout:11500})
  await wait(b,'!!f?.offer&&!g&&!x.visible')
  await wakeControls(b,true)
  const menu=b.locator('#quick [data-action=room].waiting-invite')
  await menu.waitFor({state:'visible',timeout:1800})
  await shot(b,'34-timeout')
  await menu.tap();await wait(b,'x.visible')
  await click(b,'accept')
  await wait(a,'x.match&&g?.phase==="ready"',32000)
  await wait(b,'x.match&&g?.phase==="ready"',32000)
  assert.equal((await state(a)).frame.game.doubles,true)
  await quitMatch(b);await wait(b,'!x.match')
  await quitMatch(a);await wait(a,'!g')
  await openRoom(b);await leave(b)
  await openRoom(a);await leave(a)
  log('one exchange, secondary touch, dismissal, timer, desktop, mobile and deferred RSVP passed')
}
