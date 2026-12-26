// SPDX-License-Identifier: MIT
// node next/tools/record.mjs [ground] [follow] [rail] [taishan] [drop] [drive] [rear]
// BASE=http://127.0.0.1:46153/worlds/campus/ OUTPUT=local/v15/record
// Single-take live WebGL recordings, no game state writes, edits or clock control.
// Keep the camera out of the wall by using ordinary horizontal mouse drags.
import {strict as assert} from 'node:assert'
import {execFileSync} from 'node:child_process'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {launch} from './browser.mjs'

const dest=join(process.env.OUTPUT||'local/v15/record',new Date().toISOString().replaceAll(':','-'))
mkdirSync(dest,{recursive:true})
console.log(dest)
const base=new URL(process.env.BASE||'http://127.0.0.1:46153/worlds/campus/')
base.searchParams.set('movement','1')
base.searchParams.set('qa','')
const routes=process.argv.slice(2)
if(!routes.length)routes.push('ground','follow')
const browser=await launch()
let version
async function capture(route){
 const onFoot=route==='ground'||route==='follow',rail=route==='rail'
 const bridge=route==='bridge'||route==='planter'||route==='idle'
 const link=new URL(base)
 if(bridge)link.hash=route==='idle'?'here_5620_-4751_90_0_600':route==='planter'?'here_5570_-4769_0_0_600':'here_5620_-4751_270_0_600'
 const drive=route==='drive'||route==='rear'
 const ridge=route==='taishan'||route==='drop'
 assert(onFoot||rail||ridge||drive||bridge)
 const tall=ridge||route==='ledge',page=await browser.newPage({viewport:{width:1280,height:720},deviceScaleFactor:1})
 const output=join(dest,route)
 const errors=[],inputs=[]
 page.on('pageerror',e=>errors.push(e.message))
 const k=page.keyboard,m=page.mouse
 const wait=(fn,arg)=>page.waitForFunction(fn,arg,{timeout:20000})
 const stamp=async key=>inputs.push(await page.evaluate(key=>{
  const s=wushanNext.game()
  return {key,ms:Math.round(performance.now()),tick:s.tick,at:s.p.point()}
 },key))
 const heading=async (angle,steps=1,ms=0,dy=0)=>{
  if(await page.evaluate(()=>!!document.pointerLockElement)){
    await k.press('Escape');await wait(()=>!document.pointerLockElement)
  }
  const yaw=await page.evaluate(()=>wushanNext.input.yaw)
  const dx=Math.atan2(Math.sin(yaw-angle),Math.cos(yaw-angle))/.00345
  const origin=dx<0?1080:200
  await m.move(origin,348);await m.down({button:'middle'})
  for(let i=1;i<=steps;i++){
   const x=(1-Math.cos(i*Math.PI/steps))*.5
   await m.move(origin+x*dx,348+x*dy)
   if(ms)await page.waitForTimeout(ms/steps)
  }
  await m.up({button:'middle'});await m.move(-3,-3)
  await page.waitForTimeout(95);const actual=await page.evaluate(()=>wushanNext.input.yaw)
  assert(Math.abs(Math.atan2(Math.sin(actual-angle),Math.cos(actual-angle)))<.09,'Camera drag failed')
  await stamp('yaw '+angle.toFixed(2))
 }
 try{
  await page.goto(link.href)
  await wait(()=>!!window.wushanNext?.actors?.length)
  await m.move(-3,-3)
  await page.waitForTimeout(550)
  if(bridge){
   if(route==='idle'){
     await heading(-Math.PI/2,16,0,-63)
     await m.move(629,355);await m.wheel(0,-360);await m.move(-3,-3)
   }
   await page.waitForTimeout(550)
  }else if(ridge){
   // Use the existing shared-position command once, before capture.
   // The host validates the point on the original Taishan entry shell.
   await wait(()=>!!window.wushan?.command)
   await page.evaluate(()=>wushan.command({type:'visit',p:[953.76946,-7.56,701.3875],yaw:4.687678-Math.PI}))
   await wait(()=>Math.abs(wushanNext.game().p.x-953.76946)<.06)
   await stamp('visit Taishan entry')
   await page.waitForTimeout(1140)
  }else if(drive){
   await heading(-2.81)
   await m.move(635,355);await m.wheel(0,180);await m.move(-3,-3)
   await page.waitForTimeout(640)
  }else if(onFoot){
   // North-facing camera + A is a profile view of the westbound walk.
   // W from the west-facing camera records the same lane from behind.
   await heading(route==='ground'?Math.PI:-Math.PI/2)
   await page.waitForTimeout(500)
  }else{
   // Walk from the regular campus spawn to the start. Even the approach
   // uses keys, so a newly placed obstacle will fail the test.
   await heading(rail?Math.PI/2:-Math.PI/2)
   await k.down('Shift');await k.down('w');await stamp('Shift+W')
   if(rail)await wait(()=>wushanNext.game().p.x>=777.42)
   else await wait(x=>wushanNext.game().p.x<=x,tall?765.37:762.02)
   await k.up('Shift');await stamp('Shift up')
   await heading(Math.PI,1,0,rail?18:0)
   if(rail){
    await m.move(638,351);await m.wheel(0,172);await m.move(-3,-3)
    await stamp('wheel +172')
   }
   await wait(z=>wushanNext.game().p.z<z,rail?552.8:556.7)
  }
  const start=await page.evaluate(()=>{
   const w=wushanNext,s=w.game(),canvas=w.renderer.domElement
   const stream=canvas.captureStream(30)
   const mimeType=['video/webm;codecs=vp8','video/webm;codecs=vp9','video/webm'].find(t=>MediaRecorder.isTypeSupported(t))
   if(!mimeType)throw Error('No supported WebM recorder')
   const r=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:10500000})
   const chunks=[],phases=[],deltas=[]
   let raf=0,prev=0,phase=''
   const sample=t=>{
    if(prev)deltas.push(+(t-prev).toFixed(2))
    prev=t
    const a=s.p,next=a.climb?a.climb.kind+'.'+a.climb.phase:a.grounded?'ground':'air'
    if(next!==phase){
     phases.push({phase:next,at:a.point(),ms:Math.round(performance.now()),tick:s.tick})
     phase=next
    }
    raf=requestAnimationFrame(sample)
   }
   const done=new Promise((resolve,reject)=>{
    r.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)}
    r.onerror=e=>reject(String(e.error))
    r.onstop=()=>{
     const reader=new FileReader()
     reader.onerror=()=>reject(String(reader.error))
     reader.onloadend=()=>resolve(String(reader.result).split(',')[1])
     reader.readAsDataURL(new Blob(chunks,{type:mimeType}))
    }
   })
   r.start()
   raf=requestAnimationFrame(sample)
   window.stopCampusRecording=async()=>{
    const state={tick:s.tick,ms:Math.round(performance.now()),at:s.p.point(),events:s.events.filter(e=>e.who===0),phases,deltas}
    cancelAnimationFrame(raf)
    r.stop()
    const data=await done
    for(const track of stream.getTracks())track.stop()
    return {...state,data}
   }
   return {ms:Math.round(performance.now()),tick:s.tick,at:s.p.point(),mimeType,width:canvas.width,height:canvas.height,
    engine:performance.getEntriesByType('resource').map(r=>new URL(r.name).pathname).find(p=>/\/engine\.[0-9a-f]+\.js$/.test(p))}
  })
  if(bridge){
   if(route==='idle'){
     await page.waitForTimeout(3400)
     await k.press('b');await stamp('B');await page.waitForTimeout(3600)
   }else{
     await page.waitForTimeout(520)
     await k.down('w');await stamp('W down')
     await wait(()=>wushanNext.game().p.vault>.24)
     await k.up('w');await stamp('W up')
     await wait(()=>!wushanNext.game().p.climb)
     await page.waitForTimeout(800)
   }
  }else if(drive){
   const press=async key=>{await k.press(key);await stamp(key)}
   const rear=route==='rear'
   await press(rear?'f':'e')
   await wait(()=>wushanNext.game().ride)
   await page.waitForTimeout(430)
   if(!rear){
     await heading(-Math.PI/2,24,520)
     await k.down('w');await stamp('W down')
     await wait(()=>wushanNext.game().car.speed>5)
     await press('c')
     await page.waitForTimeout(1300)
     await k.up('w')
     await k.down('Space');await stamp('Brake')
     await wait(()=>Math.abs(wushanNext.game().car.speed)<.08)
     await k.up('Space')
     await press('c')
     await heading(-2.72,26,650)
   }
   await press('e')
   await wait(()=>wushanNext.game().trip?.progress<.86)
   await k.down('s');await stamp('S down')
   await wait(()=>!wushanNext.game().onBoard)
   await k.up('s');await stamp('S up')
   await page.waitForTimeout(820)
   await wait(()=>wushanNext.game().nearDoor!==undefined)
   await press('x')
   await wait(()=>wushanNext.game().events.some(e=>e.name==='door.close'))
  }else if(onFoot){
   const side=route==='ground'?'a':'w'
   const along=async metres=>wait(x=>wushanNext.game().p.x<=x,await page.evaluate(()=>wushanNext.game().p.x)-metres)
   const stop=async()=>{
    await k.up(side);await k.up('Shift');await stamp('walk/run keys up')
    await wait(()=>wushanNext.game().p.speed<.025)
   }
   await page.waitForTimeout(420)
   await k.down(side);await stamp(side+' down')
   await along(2.65)
   await k.down('Shift');await stamp('Shift down')
   await along(4.25)
   await k.press('Space');await stamp('Space')
   await wait(()=>!wushanNext.game().p.grounded)
   await wait(()=>wushanNext.game().p.grounded)
   await stop()
   await wait(()=>!wushanNext.game().p.landing)
   await page.waitForTimeout(220)
   await k.press('n');await stamp('N')
   await wait(()=>wushanNext.game().p.crouch>=.995)
   await k.down(side);await stamp(side+' down')
   await along(1.35)
   await stop()
   await page.waitForTimeout(250)
   await k.press('n');await stamp('N')
   await wait(()=>wushanNext.game().p.crouch<=.005)
   await page.waitForTimeout(230)
   await k.press('b');await stamp('B')
   await wait(()=>wushanNext.game().p.wave>.05)
   await wait(()=>!wushanNext.game().p.wave)
  }else{
   if(ridge){
    await page.waitForTimeout(360)
    await k.down('w');await stamp('W down')
    await wait(()=>wushanNext.game().p.x<952.52)
   }else await wait(z=>wushanNext.game().p.z<=z,rail?549.06:tall?552.55:552.32)
   if(!rail)await page.waitForTimeout(150)
   await k.press('Space');await stamp('Space')
   await wait(()=>!!wushanNext.game().p.climb)
   await k.up('w');await stamp('W up')
   if(tall){
    await wait(()=>wushanNext.game().p.climb?.phase==='hang')
    await heading(ridge?4.687678+.94:Math.PI+.68,26,720)
    await page.waitForTimeout(335)
    if(route==='drop'){await k.press('n');await stamp('N')}
    else{await k.press('Space');await stamp('Space')}
   }else await heading(Math.PI+(rail?.96:-.51),24,640)
   await wait(()=>{const p=wushanNext.game().p;return !p.climb&&p.grounded&&!p.landing})
  }
  await page.waitForTimeout(onFoot?620:1050)
  const {data,...end}=await page.evaluate(()=>window.stopCampusRecording())
  writeFileSync(output+'.webm',Buffer.from(data,'base64'))
  const events=end.events.map(e=>e.name)
  const duration=(end.ms-start.ms)/1000
  const log={route,url:link.href,browser:browser.version(),start,end,inputs,errors,duration}
  writeFileSync(output+'.json',JSON.stringify(log,null,2))
  console.log(route,start.engine,start.width,start.height,events,duration)
  assert.deepEqual(errors,[])
  if(bridge){
    if(route!=='idle')assert(events.includes(route==='bridge'?'mount.done':'vault.done'))
  }else if(drive)assert(['car.enter','car.leave','door.leftOpen','door.close'].every(k=>events.includes(k)))
  else if(onFoot)assert(events.includes('jump')&&events.includes('land'))
  // On a 1.55 m ledge, release ends only a few centimetres above the
  // floor. This does not fire a high-impact landing event.
  else if(route==='drop')assert(events.includes('ledge.drop')&&end.phases.some(f=>f.phase==='ledge.release')&&end.phases.at(-1)?.phase==='ground')
  else assert(events.includes((rail?'vault':ridge?'ledge':route)+'.done'))
  if(tall)assert(events.includes('ledge.hang'))
  assert(!version||version===start.engine,'Engine version changed while recording')
  version=start.engine
  return log
 }finally{await page.close()}
}
function encode(log){
 const stem=join(dest,log.route)
 execFileSync('ffmpeg',['-nostdin','-hide_banner','-loglevel','error','-i',stem+'.webm','-an',
  '-c:v','libx264','-threads','3','-preset','veryfast','-crf','16','-pix_fmt','yuv420p','-fps_mode','vfr','-movflags','+faststart',stem+'.mp4'])
 const info=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries',
  'stream=codec_name,width,height,nb_frames,avg_frame_rate,duration','-of','json',stem+'.mp4'],{encoding:'utf8'})).streams[0]
 assert(info.nb_frames>50&&Math.abs(Number(info.duration)-log.duration)<.55,'Incomplete capture '+JSON.stringify(info))
 const deltas=log.end.deltas.slice().sort((a,b)=>a-b)
 const meta={...log,video:info,p50:deltas[Math.floor(deltas.length*.5)],p95:deltas[Math.floor(deltas.length*.95)]}
 console.log(log.route,info.nb_frames,'frames,',info.duration,'s, p50/p95',meta.p50,meta.p95,'ms')
 writeFileSync(stem+'.json',JSON.stringify(meta,null,2))
}
const logs=[]
try{for(const route of routes)logs.push(await capture(route))}
finally{await browser.close();for(const log of logs)encode(log)}
