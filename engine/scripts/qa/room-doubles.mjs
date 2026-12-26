// SPDX-License-Identifier: MIT
// QA_GAME=<LAN package> QA_PORT=14944 QA_OUT=<fresh directory> node scripts/qa/room-doubles.mjs
// Two independent campus clients play on opposite sides. Each has one v2
// WebSocket partner. No clock, game state, score, or flight is injected.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {tsImport} from 'tsx/esm/api'
import {WebSocket} from 'ws'
import {launch,enterWorld} from '../chrome.mjs'

const {expandDelta}=await tsImport('../../src/online/stream.ts',import.meta.url)
const {court,venues}=await tsImport('../../src/online/venues.ts',import.meta.url)
const {corkRadius,netHeight}=await tsImport('../../src/systems/badmintonFlight.ts',import.meta.url)
const [X,Y,Z]=court
const root=resolve(process.env.QA_GAME||'local/playable')
const out=resolve(process.env.QA_OUT||join(process.env.WUSHAN_SCRATCH||'local','room-doubles'))
const port=process.env.QA_PORT||'14944',host='127.0.0.1'
const url='http://'+host+':'+port+'/',endpoint='ws://'+host+':'+port+'/room'
const started=Date.now(),failures=[],metrics={rounds:[]}
const log=(...args)=>console.log(((Date.now()-started)/1000).toFixed(1),...args)
const safe=e=>String(e.message??e).replace(/[A-Za-z0-9_-]{32,}/g,'[redacted]').slice(0,400)
const record=e=>failures.push(safe(e))
const actor=(frame,seat)=>frame.actors.find(a=>a.id===seat.id)
const cleanPage=async p=>{await p.mouse.move(-20,-20);await p.evaluate(()=>document.activeElement?.blur())}
const seat=name=>({name,frames:[],keys:[],deltas:0})
const desktop=seat('desktop'),touch=seat('touch'),near=seat('near'),far=seat('far')
const seats=[desktop,touch,near,far]
let browser,hello,invite,cdp,buttons={}
mkdirSync(out,{recursive:true})
const server=spawn(process.execPath,[join(root,'wushan-room.mjs'),'--game'],{
  env:{...process.env,ROOM_HOST:host,ROOM_PORT:port},stdio:['ignore','pipe','pipe']})

// Decode the same ordered stream as the LAN game. Keep invitation and
// recovery details out of all recorded evidence and assertion messages.
function receive(player,raw){
  try{
    const msg=JSON.parse(String(raw))
    if(msg.type==='welcome'){
      player.id=msg.id
      if(player===desktop)invite=msg.invite
      return
    }
    if(msg.type==='error')throw Error(player.name+' rejected: '+msg.code)
    const f=msg.type==='frame'?msg.frame:expandDelta(player.frame,msg)
    assert.ok(f&&(!player.frame||f.tick>player.frame.tick),player.name+' lost frame order')
    player.frame=f
    if(f.game){
      player.frames.push(f)
      if(msg[0]==='m')player.deltas++
    }
  }catch(e){record(e)}
}
async function until(what,test,timeout=6000){
  const end=Date.now()+timeout
  while(!test()){
    if(failures.length)throw Error(failures[0])
    if(Date.now()>=end)throw Error('Timed out: '+what)
    await delay(8)
  }
}
async function open(player,link){
  const mobile=player===touch,viewport=mobile?{width:932,height:430}:{width:1440,height:810}
  const ctx=await browser.newContext({viewport,locale:'zh-CN',isMobile:mobile,hasTouch:mobile,deviceScaleFactor:1})
  await ctx.route(u=>/^https?:$/.test(u.protocol)&&u.origin!==new URL(url).origin,r=>r.abort())
  await ctx.routeWebSocket(u=>u.href!==endpoint,ws=>ws.close())
  const page=player.page=await ctx.newPage()
  page.on('pageerror',record)
  page.on('websocket',s=>{
    if(s.url()!==endpoint)return record('unexpected socket')
    s.on('framesent',({payload})=>{
      const m=JSON.parse(String(payload))
      if(player===desktop&&m.type==='hello')hello={world:m.world,v:m.v,mods:m.mods}
      if(m.input?.op==='play'&&m.input.key)player.keys.push({tick:player.frame.tick,key:m.input.key,power:m.input.power})
    })
    s.on('framereceived',({payload})=>receive(player,payload))
  })
  page.setDefaultTimeout(120000)
  await page.goto(link,{waitUntil:'domcontentloaded'})
  await enterWorld(page,mobile)
  page.setDefaultTimeout(10000)
  await cleanPage(page)
  player.click=key=>{
    const b=page.locator('[data-wl="'+key+'"]:visible,.exchange.passing [data-action="room-answer:'+key+'"]:visible').first()
    return mobile?b.tap():b.click()
  }
}
async function connect(player,offset){
  const ws=player.ws=new WebSocket(endpoint,{origin:new URL(url).origin,handshakeTimeout:4000})
  ws.on('error',record)
  ws.on('message',raw=>receive(player,raw))
  await once(ws,'open')
  const greeted=once(ws,'message')
  ws.send(JSON.stringify({type:'hello',...hello,invite}))
  const ack=JSON.parse(String((await greeted)[0]))
  assert.equal(ack.type,'welcome','peer handshake')
  assert.equal(ack.stream,2)
  ws.send(JSON.stringify({type:'stream',v:2}))
  let seq=0
  player.send=input=>ws.send(JSON.stringify({type:'input',seq:++seq,input}))
  const p=[...venues.badminton.point]
  p[2]+=offset
  player.send({op:'pose',p,yaw:0,speed:0,mode:'foot'})
}
async function setup(){
  const [ready]=await Promise.race([once(server.stdout,'data'),once(server.stderr,'data'),once(server,'exit')])
  assert.ok(String(ready).includes(url),'local server must be ready')
  log('Local doubles room',server.pid,url)
  browser=await launch()
  metrics.browser=browser.version()
  await open(desktop,url)
  await desktop.page.keyboard.press('F2')
  await desktop.click('create')
  await until('host',()=>desktop.frame?.actors.length===1)
  assert.ok(invite&&hello?.v===2)
  log('Desktop host ready')
  await open(touch,url+'#room='+invite)
  await touch.click('join')
  await connect(near,1.4);await connect(far,-1.4)
  await until('four seats',()=>seats.every(p=>p.frame?.actors.length===4))
  assert.equal(new Set(seats.map(p=>p.id)).size,4)
  await desktop.click('doubles')
  await until('offer',()=>near.frame.offer?.format==='doubles')
  // Order of acceptance chooses the team and diagonal service box.
  near.send({op:'accept'});near.send({op:'ready'})
  await until('first pair',()=>touch.frame.offer?.guest===near.id)
  await touch.click('accept')
  await until('touch accepted',()=>far.frame.offer?.extra[0]===touch.id)
  far.send({op:'accept'});far.send({op:'ready'})
  await until('four arrivals',()=>seats.every(p=>p.frame.game?.phase==='ready'),46000)
  for(const p of seats){
    const f=p.frame
    assert.ok(f.game.doubles&&f.game.players.length===4&&!f.actors.some(a=>a.bot))
    assert.deepEqual(seats.map(s=>actor(f,s).team),[0,1,0,1])
  }
  for(const {page} of [desktop,touch]){
    await page.waitForFunction(()=>window.wushan.room().match&&!window.wushan.room().visible)
    await cleanPage(page)
  }
  await touch.page.locator('[data-stroke=primary]').waitFor({state:'visible'})
  for(const key of ['primary','power']){
    const r=await touch.page.locator('[data-stroke='+key+']').boundingBox()
    assert.ok(r&&r.width>=44)
    buttons[key]={id:1,x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}
  }
  cdp=await touch.page.context().newCDPSession(touch.page)
  metrics.seats=Object.fromEntries(seats.map(p=>[p.name,p.id]))
  log('Four distinct players',metrics.seats)
}
const tap=key=>touch.page.touchscreen.tap(buttons[key].x,buttons[key].y)
const finger=type=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchStart'?[buttons.primary]:[]})
const play=(peer,key,power,z=0)=>peer.send({op:'play',key,power,x:0,z,fast:false})
async function warmup(){
  const before=far.frame.game
  await tap('power')
  await until('air swing replicated',()=>seats.every(p=>actor(p.frame,touch).action==='smash'))
  await touch.page.waitForFunction(()=>document.querySelector('#wl-cue')?.textContent==='挥空')
  for(const p of seats){
    const f=p.frame
    assert.deepEqual(f.game.ball,before.ball)
    assert.equal(f.game.owner,desktop.id)
    assert.equal(f.game.hits,0)
    assert.ok(!f.events.some(e=>e.kind==='swing'))
  }
  metrics.warmup={actionId:actor(far.frame,touch).actionId,owner:before.owner,hits:0}
  log('Warmup swing replicated without touching the shuttle')
}

// Observe real descending trajectories. The browser clients have enough
// lead time to release a held lift without repeatedly tapping the racket.
function incoming(receiver,hits){
  const f=far.frame,g=f.game
  if(g.phase!=='live'||g.hits!==hits||g.receiver!==receiver.id||g.velocity[1]>=0)return false
  const [x,y,z]=g.ball,p=actor(f,receiver).p
  return hits===1?y-Y<3.38:y-Y<2.48&&Math.hypot(p[0]-x,p[2]-z)<1.5
}
async function serve(owner){
  if(!owner.page)return play(owner,'primary')
  await owner.page.waitForFunction(()=>document.querySelector('#wl-cue').textContent.includes('你发球'))
  if(owner===touch)await tap('primary')
  else await desktop.page.keyboard.press('j')
}
async function smashShot(player,n){
  const page=player.page
  await page.waitForFunction(()=>/扣杀/.test(document.querySelector('#wl-cue').textContent),null,{timeout:1500})
  await cleanPage(page)
  await page.waitForTimeout(70)
  const g=await page.evaluate(()=>window.wushan.room().frame.game)
  assert.ok(g.phase==='live'&&g.hits===2&&g.hint==='扣杀','capture actual smash while airborne')
  await page.screenshot({path:join(out,'smash-'+n+'.png'),animations:'disabled'})
}
function inspectPoint(begin,n,expected,order){
  const sample=far.frames.filter(f=>f.tick>=begin)
  const end=sample.at(-1),last=end.game
  const label=p=>p.name
  const team=n%2,sign=team===1?1:-1
  const score=[Math.floor(n/2),Math.ceil(n/2)]
  const flights=sample.filter(f=>f.game.hits===order.length&&f.game.phase==='live')
  const landing=last.ball,depth=sign*(landing[0]-X)
  assert.deepEqual(last.score,score,'returner wins by landing')
  assert.match(last.hint,/落地/)
  assert.equal(last.hits,order.length)
  assert.ok(depth>0&&depth<=6.7&&Math.abs(landing[2]-Z)<=3.05&&Math.abs(landing[1]-Y-corkRadius)<.002)
  // Each client independently saw every stroke, in order. Do not depend
  // on the length of the rolling event queue at the end of a long rally.
  const seen=(player)=>[...new Map(player.frames.filter(f=>f.tick>=begin).flatMap(f=>f.events)
    .filter(e=>e.kind==='swing'&&e.at>=begin).map(e=>[e.id,e])).values()]
  const contacts=seen(far)
  assert.deepEqual(contacts.map(e=>e.actor),order.map(p=>p.id))
  assert.equal(contacts.at(-1).text,expected)
  for(const player of seats){
    assert.deepEqual(seen(player),contacts,player.name+' contacts')
    assert.deepEqual(player.frame.game.score,score)
    assert.ok(Math.hypot(...player.frame.game.ball.map((v,i)=>v-landing[i]))<.003)
  }
  const crossing=flights.findIndex(f=>sign*(f.game.ball[0]-X)>0)
  assert.ok(crossing>0,'tracked both halves of the net')
  const a=flights[crossing-1].game.ball,b=flights[crossing].game.ball
  const t=(X-a[0])/(b[0]-a[0])
  const gap=a[1]+t*(b[1]-a[1])-Y-netHeight(a[2]+t*(b[2]-a[2])-Z)-corkRadius
  assert.ok(gap>0,'the cork cleared the actual net')
  const reader=flights.find(f=>f.game.receiver)?.game.receiver
  assert.ok(reader&&actor(end,{id:reader}).team!==team,'the defending pair chose a receiver')
  return {point:n,order:order.map(label),strokes:contacts.map(e=>e.text),score,flightSamples:flights.length,
    receiver:reader,netGapEstimate:gap,landing,depth,peak:Math.max(...flights.map(f=>f.game.ball[1]-Y))}
}
async function rally(n,owner,receiver,kind,expected){
  await until('ready for point '+n,()=>seats.every(p=>p.frame.game?.phase==='ready'))
  const {game,tick}=far.frame
  assert.equal(game.owner,owner.id,'server rotation')
  assert.equal(game.receiver,receiver.id,'opposite diagonal')
  const before=receiver.keys.length
  await serve(owner)
  await until('serve in flight',()=>far.frame.game.hits===1)
  if(kind==='hold'){
    await finger('touchStart')
    await touch.page.waitForFunction(()=>document.querySelector('#wl-timing:not([hidden])')?.getAttribute('aria-valuenow')==='100')
    assert.equal(touch.keys.length,before,'no automatic return on full charge')
    metrics.meter=await touch.page.locator('#wl-timing').getAttribute('aria-valuetext')
    assert.match(metrics.meter,/极限高远/)
  }
  await until('descending into '+receiver.name+' zone',()=>incoming(receiver,1))
  if(kind==='hold')await finger('touchEnd')
  else if(receiver===desktop)await desktop.page.keyboard.press(kind==='smash'?'k':'Space')
  else if(receiver===touch)await tap(kind==='smash'?'power':'primary')
  else if(kind==='drop')play(receiver,'short')
  else play(receiver,'primary',kind==='deep'?.50:.80,kind==='deep'?.50:-.50)
  await until('first return',()=>far.frame.game.hits===2)
  const order=[owner,receiver]
  if(kind==='smash')await smashShot(receiver,n)
  if(kind==='relay'){
    // Short touch return brings up the front partner, whose crosscourt
    // clear sends the fourth player into the rally. Take no second chances.
    for(const partner of [near,far]){
      await until(partner.name+' covers',()=>incoming(partner,order.length))
      play(partner,'primary',.76,partner===near?-.6:0)
      play(partner,undefined)
      order.push(partner)
      await until('partner contact '+partner.name,()=>far.frame.game.hits===order.length)
    }
  }
  await until('settled point '+n,()=>seats.every(p=>['point','over'].includes(p.frame.game.phase)))
  const row=inspectPoint(tick,n,expected,order)
  if(receiver.page){
    assert.equal(receiver.keys.length,before+1,'one gesture per shot')
    row.input=receiver.keys.at(-1)
    if(kind==='hold')assert.equal(row.input.power,1)
    if(kind==='tap'||kind==='relay')assert.ok(row.input.power>0&&row.input.power<.25)
  }
  await Promise.all([desktop,touch].map(({page})=>page.waitForFunction(score=>{
    const r=window.wushan.room()
    return r.match&&r.state==='online'&&r.frame.game.score.join()===score
  },row.score.join())))
  metrics.rounds.push(row)
  log('Point',n,row.order.join(' → '),row.strokes.join(' / '),'net +'+row.netGapEstimate.toFixed(3),'depth',row.depth.toFixed(2),row.score.join(':'))
}
async function match(){
  await warmup()
  await rally(1,desktop,touch,'hold','极限高远')
  await rally(2,far,near,'deep','深挑')
  await rally(3,near,far,'long','高远球')
  await rally(4,touch,desktop,'tap','小挑球')
  const [max,deep,long,tap]=metrics.rounds
  assert.ok(max.depth>long.depth+.4&&long.depth>deep.depth+.4&&deep.depth>tap.depth+.4,'distinct landing depths')
  assert.ok(max.peak>long.peak&&long.peak>deep.peak&&deep.peak>tap.peak,'distinct lift heights')
  await rally(5,desktop,touch,'smash','扣杀')
  await rally(6,far,near,'drop','吊球')
  await rally(7,near,far,'long','高远球')
  await rally(8,touch,desktop,'smash','扣杀')
  await rally(9,desktop,touch,'relay','高远球')
  assert.equal(metrics.rounds[8].strokes[1],'小挑球')
  assert.ok(seats.every(p=>p.frame.game.phase==='over'&&p.deltas>0))
  metrics.deltas=Object.fromEntries(seats.map(p=>[p.name,p.deltas]))
  await Promise.all([desktop,touch].map(p=>p.page.locator('#wl-result:visible').waitFor()))
  await desktop.click('quit')
  await until('back on campus',()=>seats.every(p=>!p.frame.game))
}
try{
  await setup()
  await match()
  assert.deepEqual(failures,[])
  log('PASS')
}catch(e){
  process.exitCode=1
  record(e)
  log('FAIL',safe(e),e.stack?.split('\n').find(s=>s.includes('room-doubles.mjs'))?.split('/').pop())
  metrics.last=seats.map(({name,frame,keys})=>({name,tick:frame?.tick,game:frame?.game,keys:keys.slice(-2)}))
  for(const {page,name} of [desktop,touch])if(page&&!page.isClosed()){
    try{
      await cleanPage(page)
      await page.screenshot({path:join(out,'failure-'+name+'.png'),animations:'disabled',timeout:6000})
    }catch{}
  }
}finally{
  for(const {ws} of [near,far]){
    if(ws?.readyState===WebSocket.OPEN){ws.send(JSON.stringify({type:'bye'}));ws.close()}
    else ws?.terminate()
  }
  try{await browser?.close()}finally{
    if(server.exitCode===null&&server.signalCode===null){
      const closed=once(server,'exit')
      server.kill('SIGTERM')
      await closed
    }
  }
  if(failures.length)process.exitCode=1
  writeFileSync(join(out,'results.json'),JSON.stringify({ok:!process.exitCode,failures,metrics},null,2))
}
