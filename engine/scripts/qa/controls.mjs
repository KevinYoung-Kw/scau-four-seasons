// SPDX-License-Identifier: MIT
// Player controls with a manually advanced clock. Read-only observations
// and offline audio are capture-only. No debug pose or command injection.
import {launch,cleanShot,wakeControls} from '../chrome.mjs'
import {mkdirSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
export const distance=(a,b)=>Math.hypot(a[0]-b[0],a[2]-b[2])
export const look=(a,b)=>Math.atan2(a[0]-b[0],a[2]-b[2])
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a))
const clip=(v,d)=>Math.max(-d,Math.min(d,v))

export async function controls(name,{place,vehicles=[],mobile=process.env.MOBILE==='1',film=process.env.FILM==='1'}={}){
  const dir=(process.env.QA_OUT||'local')+'/'+name+(mobile?'-touch':'-desktop')
  mkdirSync(dir,{recursive:true})
  const url=new URL(process.env.WUSHAN_URL||'http://127.0.0.1:4187/')
  url.searchParams.set('capture','')
  if(place)url.hash=place
  const browser=await launch()
  const viewport=mobile?{width:390,height:844}:{width:1366,height:768}
  const p=await browser.newPage({viewport,isMobile:mobile,hasTouch:mobile,locale:'zh-CN'})
  p.setDefaultTimeout(11000)
  const cdp=mobile?await p.context().newCDPSession(p):null
  const touch=(type,pt)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:pt?[{id:1,...pt}]:[]})
  const errors=[],trace=[]
  let row,frame=0,rolling=false
  p.on('pageerror',e=>errors.push(e.message))
  p.on('console',m=>{if(m.type()==='error'||/INVALID_OPERATION|shader error/i.test(m.text()))errors.push(m.text().slice(0,190))})
  const clean=async()=>{
    if(!await p.evaluate(()=>!!document.pointerLockElement))await p.mouse.move(-12,-12)
    await p.evaluate(()=>document.activeElement?.blur())
  }
  const shot=async label=>{
    await clean();await cleanShot(p,dir+'/'+label+'.png')
    console.log(label,row?.t,row?.p.map(v=>+v.toFixed(3)),row?.riding??row?.held??'',row?.focus??'')
  }
  const read=async n=>{
    row=await p.evaluate(({n,vehicles})=>{
      const w=wushan,f=w.renderSteps(n),s=w.data(),a=s.state.actor
      return {t:f.tick,p:a.p,yaw:a.yaw,pitch:a.pitch,held:a.held,riding:a.riding,change:a.transition?.kind,righting:a.righting?.id,
        camera:f.camera,focus:w.actor().focus?.id,objects:Object.fromEntries(vehicles.map(id=>{
          const v=s.state.vehicles[id]
          return [id,{p:s.objects[id].p,yaw:v?.yaw,speed:v?.speed,odometer:v?.odometer,slide:v?.coast?.slide,pitch:v?.pitch,roll:v?.roll,fall:v?.fall?.phase}]
        })),errors:f.metrics.campus?.errors??[]}
    },{n,vehicles})
    trace.push(row)
    return row
  }
  const step=async n=>{
    const chunk=rolling?3:9
    for(let j=0;j<n;j+=chunk){
      await read(Math.min(chunk,n-j))
      if(rolling)await p.screenshot({quality:93,path:dir+'/'+String(frame++).padStart(5,'0')+'.jpg'})
    }
    return row
  }
  const turn=async(yaw,pitch=row.pitch)=>{
    // WASD may have enabled relative look. Release it like a player before
    // dragging with absolute pointer coordinates, or recentring turns twice.
    if(!mobile&&await p.evaluate(()=>!!document.pointerLockElement)){
      await p.keyboard.press('l')
      await p.waitForFunction(()=>!document.pointerLockElement)
    }
    for(let i=0;i<48;i++){
      const u=wrap(yaw-row.yaw),v=pitch-row.pitch
      if(Math.abs(u)<.009&&Math.abs(v)<.009)return
      const x=viewport.width*.5,y=viewport.height*.48
      const dx=-clip(u,rolling?.111:mobile?.85:1.52)/(mobile?.0063:.00345),dy=-clip(v,rolling?.062:.55)/(mobile?.0038:.0026)
      if(mobile){
        await touch('touchStart',{x,y});await touch('touchMove',{x:x+dx,y:y+dy});await touch('touchEnd')
      }else{
        await p.mouse.move(x,y);await p.mouse.down({button:'right'});await p.mouse.move(x+dx,y+dy)
        await p.mouse.up({button:'right'});await clean()
      }
      await step(3)
    }
    throw Error('Unfinished turn '+JSON.stringify({yaw,pitch,row}))
  }
  const hold=async(key='w',amount=1/1.24)=>{
    if(!mobile)return p.keyboard.down(key)
    const brake=key==='Space'
    const {x,y,width,height}=await p.locator(brake?'[data-hold="brake"]:visible':'#stick').boundingBox()
    await touch('touchStart',{x:x+width*.5,y:y+height*(brake?.5:.5-(key==='s'?-1:1)*.34*amount)})
  }
  const up=async(key='w')=>mobile?touch('touchEnd'):p.keyboard.up(key)
  const walk=async(to,radius=.18,limit=390)=>{
    const yaw=look(row.p,to)
    await turn(yaw,-.29)
    await hold()
    for(let j=0;j<limit&&distance(row.p,to)>radius;j+=3){
      await step(3)
      if(Math.abs(wrap(look(row.p,to)-yaw))>.95)break
    }
    await up()
    await step(30)
    if(distance(row.p,to)>.55)throw Error('Off course '+JSON.stringify({to,at:row.p,yaw}))
  }
  const action=async(key,id,within='#touch-buttons')=>{
    // Keyboard controls work with a resting HUD, including under pointer lock.
    if(mobile)await wakeControls(p,true)
    if(mobile)await p.locator(within+' [data-action="'+id+'"]:visible').first().tap()
    else if(key==='click')await p.mouse.click(viewport.width*.5,viewport.height*.5)
    else await p.keyboard.press(key)
    await clean()
  }
  const start=async()=>{
    if(!film)return
    await p.evaluate(()=>wushan.audio.begin())
    rolling=true
  }
  const finish=async()=>{
    const {record,events}=await p.evaluate(()=>({record:wushan.record(),events:wushan.events(0).events}))
    writeFileSync(dir+'/record.json',JSON.stringify(record))
    writeFileSync(dir+'/trace.json',JSON.stringify({errors,trace,events,frame}))
    if(rolling){
      const {wav}=await p.evaluate(()=>wushan.audio.finish())
      writeFileSync(dir+'/direct.wav',Buffer.from(wav,'base64'))
      execFileSync('ffmpeg',['-loglevel','error','-y','-framerate','30','-i',dir+'/%05d.jpg',
        '-i',dir+'/direct.wav','-frames:v',String(frame),'-c:v','libx264','-threads','3','-preset','fast','-crf','17',
        '-pix_fmt','yuv420p','-c:a','aac','-b:a','192k','-movflags','+faststart',dir+'/play.mp4'])
    }
    assert.deepEqual(errors,[])
    assert.ok(record.steps.every(x=>x.origin==='player'&&!x.cmd.type.startsWith('debug')))
    assert.ok(!trace.some(t=>t.errors.length))
    assert.deepEqual(events.filter(e=>e.type==='command.rejected'),[])
    return events
  }
  const fail=async err=>{
    console.error(err,errors)
    writeFileSync(dir+'/failed.json',JSON.stringify({errors,trace,events:await p.evaluate(()=>wushan.events(0))}))
    await shot('failed');throw err
  }
  try{
    await p.goto(url.href)
    await p.waitForFunction(()=>window.wushan?.renderSteps,null,{timeout:90000})
    await p.evaluate(()=>wushan.warm())
    await wakeControls(p,mobile);await clean();await step(72)
    return {p,dir,browser,clean,step,shot,action,turn,hold,up,walk,start,finish,fail,get row(){return row}}
  }catch(error){await browser.close();throw error}
}
