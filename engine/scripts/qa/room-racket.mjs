// SPDX-License-Identifier: MIT
// A real local doubles simulation, touch events and HUD. No world assets,
// sockets, deployed room service, or simulated contact results are required.
import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {build} from 'esbuild'
import {launch} from '../chrome.mjs'

const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
import {buildDom} from './src/online/shell'
import {MatchHUD} from './src/online/match'
import {MatchControls} from './src/online/input'
import {ShuttleMatch} from './src/online/shuttles'
import {PadState,button} from './src/app/gamepad'
const root=buildDom(),touch=matchMedia('(pointer:coarse)').matches
root.classList.toggle('touch',touch)
let tick,events,shots,match,me,now=0
performance.now=()=>now
const controls=new MatchControls(document.querySelector('#wl-move'),document.querySelector('#wl-shots'),
  ()=>hud.inPrompt?undefined:me,cmd=>{if(cmd.key)shots.push(cmd);match.play(me.id,cmd)})
const hud=new MatchHUD(root,controls,touch)
for(const kind of ['keydown','keyup'])addEventListener(kind,e=>{e.preventDefault();controls.key(e)})
root.addEventListener('click',e=>{
  if(['quit','resume'].includes(e.target.closest('[data-wl]')?.dataset.wl))hud.confirm()
})
let previous
window.face=name=>{
  const buttons=Array.from({length:16},(_,i)=>({pressed:i===button[name],value:0}))
  previous=new PadState({axes:[0,0,0,0],buttons},previous)
  hud.padMenu(previous,()=>{})
}
function step(frames=0,pad=false){
  for(let i=0;i<frames;i++){tick++;match.step()}
  const {game,actors}=match
  hud.draw({tick,game,actors,events},game,me,false,pad)
  hud.update(now)
  return {shots,hits:game.hits,owner:game.owner,hint:document.querySelector('#wl-cue').textContent}
}
window.start=(seat='a')=>{
  shots=[];events=[];tick=0
  match=new ShuttleMatch(['a','b','c','d'].map(id=>({id,name:id})),(kind,text,by,actor)=>{
    events.push({kind,text,by,actor,at:tick,id:events.length+1})
  },true)
  me=match.actors.find(a=>a.id===seat)
  hud.show(true,false,match.game)
  return step()
}
window.serve=(key='primary',pad=false)=>{
  match.play('a',{op:'play',x:0,z:0,fast:false,key})
  for(let i=0;i<150;i++){
    const frame=step(1,pad)
    if(document.querySelector('#wl-cue.strike'))return frame
  }
  throw Error('No contact prompt')
}
window.step=step
window.advance=(ms)=>{now+=ms;hud.update(now)}
`},bundle:true,write:false})
const css=['src/app/style.css','src/ui/football.css','src/online/rooms.css'].map(n=>readFileSync(n,'utf8')).join('\n')
const browser=await launch(),errors=[]
const sizes=[[1440,900],[720,450],[770,354],[568,320],[390,844],[320,568]]
try{
  for(const [width,height] of sizes){
    const touch=width!==1440&&width!==720
    const p=await browser.newPage({viewport:{width,height},hasTouch:touch,isMobile:touch})
    p.on('pageerror',e=>errors.push(e.message))
    p.setDefaultTimeout(2200)
    await p.route('**/*',r=>r.abort())
    await p.setContent('<!DOCTYPE html><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'</style><canvas id="view"></canvas>')
    await p.addScriptTag({content:bundle.outputFiles[0].text})
    const step=(n=0)=>p.evaluate(n=>window.step(n),n)
    const primary=p.locator('[data-stroke=primary]'),meter=p.locator('#wl-timing')
    await p.evaluate(()=>window.start())
    if(touch)await primary.tap()
    else await p.keyboard.down('j')
    assert.equal((await step(1)).hits,1,'press serves immediately')
    if(!touch)await p.keyboard.up('j')
    assert.match((await step()).hint,/击中/)
    await step(20)
    if(touch)await p.locator('[data-stroke=power]').tap()
    else await p.mouse.click(width/2,height/2,{button:'right'})
    const miss=await step(1)
    assert.equal(miss.hits,1)
    assert.equal(miss.hint,'挥空','old contact in the event queue must not mask an air swing')
    await p.evaluate(()=>window.start('c'))
    const point=async(sel,id)=>{
      const r=await p.locator(sel).boundingBox()
      assert.ok(r)
      return {id,x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}
    }
    const cdp=await p.context().newCDPSession(p)
    const input=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints})
    let finger,stick
    if(touch){
      stick=await point('#wl-move',1)
      finger=await point('[data-stroke=primary]',2)
      await input('touchStart',stick)
      await input('touchStart',stick,finger)
    }else{
      await p.mouse.move(width/2,height/2)
      await p.mouse.down()
    }
    for(const [delta,label] of [[60,'小挑球'],[150,'深挑'],[140,'高远球'],[500,'极限高远']]){
      await p.evaluate(ms=>window.advance(ms),delta)
      assert.equal(await meter.isVisible(),true)
      assert.equal(await meter.getAttribute('aria-valuetext'),label+' · 松开挥拍')
    }
    const faults=await p.evaluate(()=>{
      const meter=document.querySelector('#wl-timing').getBoundingClientRect()
      return [...document.querySelectorAll('#wl-help span,#wl-shots button,#wl-cue,#wl-move')].filter(el=>{
        const r=el.getBoundingClientRect()
        return r.width&&(r.left<0||r.right>innerWidth||r.top<0||r.bottom>innerHeight||
          r.right>meter.left&&r.left<meter.right&&r.bottom>meter.top-32&&r.top<meter.bottom)
      }).map(el=>el.id||el.textContent)
    })
    assert.deepEqual(faults,[],'meter and actions fit at '+width)
    const coming=await p.evaluate(()=>window.serve())
    assert.match(coming.hint,/松开/)
    assert.equal(coming.shots.length,0,'holding past full charge does not fire early')
    if(touch){
      finger.x-=90
      await input('touchMove',stick,finger)
      await input('touchEnd',finger)
      assert.ok(await p.locator('#wl-move.pressed').count())
      await input('touchEnd')
    }else await p.mouse.up()
    const after=await step(16)
    assert.equal(after.shots.length,1)
    assert.equal(after.shots[0].power,1)
    assert.equal(after.hits,2)
    assert.match(after.hint,/极限高远/)
    assert.equal(await meter.isVisible(),false)
    await p.evaluate(()=>window.start('b'))
    if(touch){
      await input('touchStart',await point('[data-stroke=primary]',1))
      await input('touchCancel')
      await p.touchscreen.tap(width/2,height/2)
    }else{
      await p.keyboard.down('Space')
      await p.locator('[data-wl=quit]').click()
      await p.mouse.click(width/2,height/2)
      await p.locator('[data-wl=resume]').click()
      await p.keyboard.up('Space')
    }
    assert.equal((await step()).shots.length,0,'cancelled gestures and clicks outside play must not fire')
    assert.equal(await meter.isVisible(),false)
    await p.evaluate(()=>document.body.appendChild(document.createElement('input')).focus())
    await p.keyboard.press('j')
    if(touch)await primary.tap()
    else await p.mouse.click(width/2,height/2)
    assert.equal((await step()).shots.length,0,'text entry and dismissing the keyboard must not swing')
    await p.evaluate(()=>document.body.lastElementChild.remove())
    const pad=await p.evaluate(()=>{
      face('b');face()
      const warm=step(1,true)
      start('c');serve('primary',true)
      face('b');face()
      const smash=step(16,true)
      start('c');serve('short',true)
      face('a');advance(60);step(0,true)
      const line=document.querySelector('#wl-say'),help=document.querySelector('#wl-help')
      const guide=[...help.children].map(el=>el.getBoundingClientRect())
      const fits=guide.every(r=>r.width&&r.left>=0&&r.right<=innerWidth)
      line.hidden=false;line.textContent='小宁　后场我来，你看网前！'
      const a=line.getBoundingClientRect(),b=document.querySelector('#wl-timing').getBoundingClientRect()
      const clear=!help.getClientRects().length&&(a.bottom<=b.top-31||a.top>=b.bottom)
      face()
      return {warm,smash,fits,clear,tap:step(16,true)}
    })
    assert.equal(pad.warm.hint,'挥空')
    assert.equal(pad.warm.owner,'a')
    assert.match(pad.smash.hint,/扣杀/)
    assert.match(pad.tap.hint,/小挑球/)
    assert.ok(pad.fits&&pad.clear,'gamepad guide, teammate line and power meter at '+width)
    await cdp.detach()
    await p.close()
    console.log(width+'×'+height,touch?'two contacts':'mouse + keyboard','+ pad, service, miss, meter, return, cancel OK')
  }
  assert.deepEqual(errors,[])
}finally{await browser.close()}
