// SPDX-License-Identifier: MIT
// Rotate in place, look down on each type from afar and approach it.
// Test the actual raycast ID as well as the shape on the floor. Then
// borrow one bike with the usual summon, use and acceleration controls.
import {strict as assert} from 'node:assert'
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {launch,enterWorld,settleCapture,wakeControls,cleanShot} from '../../chrome.mjs'
const [file,out,mode='keys']=process.argv.slice(2)
assert(file&&out&&['keys','touch'].includes(mode),'batches.mjs <html> <new directory> [keys|touch]')
const mobile=mode==='touch',u=pathToFileURL(resolve(file))
u.searchParams.set('capture','');u.hash='huashan.grade'
const units=JSON.parse(readFileSync('content/vehicles/depot.json','utf8')).units
const selected=['blue','cycle','yellow','moped'].map(asset=>units.find(e=>e.asset===asset))
const {id}=selected[mobile?1:0]
const report={id,mode,errors:[],views:[]}
mkdirSync(out)
const b=await launch()
try{
  const p=await b.newPage({viewport:mobile?{width:932,height:430}:{width:1440,height:900},
    offline:true,serviceWorkers:'block',isMobile:mobile,hasTouch:mobile,deviceScaleFactor:mobile?2:1,locale:'zh-CN'})
  p.setDefaultTimeout(120000)
  p.on('pageerror',e=>report.errors.push(e.message))
  p.on('request',r=>{if(/^https?:/.test(r.url()))report.errors.push(r.url())})
  p.on('console',m=>{if(/可选资源未加载|GL_INVALID|feedback loop|THREE.WebGLProgram|WebGL.*(?:error|lost)/i.test(m.text()))report.errors.push(m.text().slice(0,160))})
  await p.goto(u.href)
  await enterWorld(p,mobile)
  await p.mouse.move(-20,-20)
  await settleCapture(p)
  await p.evaluate(()=>{
    wushan.command({type:'cycle',pace:'paused'})
    wushan.command({type:'time',hour:14.5})
    wushan.renderSteps(22)
  })
  async function view(unit,distance,departed=false){
    const result=await p.evaluate(async({unit,distance})=>{
      const [x,y,z]=unit.p,eye=[x,y+distance*.52,z-distance*.81]
      wushan.frameFrom({eye,target:[x,y+.66,z],fov:44})
      wushan.renderSteps(0)
      await wushan.warm()
      const {fleet,campus}=wushan.renderSteps(0).metrics
      const hits=[]
      for(const offset of [0,.16,-.16,.32,-.32]){
        wushan.frameFrom({eye,target:[x,y+.66,z+offset],fov:44})
        wushan.renderSteps(0)
        const hit=wushan.pick(.5,.5).hits[0]
        if(hit)hits.push({entity:hit.entity,path:hit.path,distance:hit.distance})
        if(hit?.entity===unit.id)break
      }
      return {id:unit.id,distance,active:fleet.active.includes(unit.id),shown:fleet.visibleBays,
        idle:fleet.parked,hits,errors:campus.errors}
    },{unit,distance})
    console.log(unit.key,distance,result.active,result.shown,result.hits.at(-1))
    report.views.push(result)
    assert.deepEqual(result.errors,[])
    const hit=result.hits.at(-1)
    if(departed){
      assert(result.active&&result.hits.length&&!result.hits.some(h=>h.entity===unit.id),'stale parked vehicle')
      return
    }
    assert.equal(result.active,distance<5)
    assert.equal(hit?.entity,unit.id)
    assert.equal(hit.path.some(s=>s.startsWith('Parked.')),distance>=5)
  }
  const turned=await p.evaluate(()=>{
    wushan.frameFrom({eye:[-1001,35,-291],target:[-1001,47,-290],fov:44})
    return wushan.renderSteps(0).metrics.fleet.visibleBays
  })
  assert.equal(turned,0)
  for(const unit of selected){
    await view(unit,8.8)
    await view(unit,2.45)
    await view(unit,8.8)
  }
  await p.evaluate(()=>{wushan.frameFrom(null);wushan.renderSteps(3)})
  const step=async n=>p.evaluate(({n,id})=>{
    const f=wushan.renderSteps(n)
    const {actor,vehicles}=wushan.data().state
    return {id:actor.riding,host:actor.transition?.host,active:f.metrics.fleet.active.includes(id),
      odometer:vehicles[id].odometer,speed:vehicles[id].speed,errors:f.metrics.campus.errors}
  },{n,id})
  await p.evaluate(id=>wushan.command({type:'summon',id}),id)
  assert((await step(25)).active)
  if(mobile){
    await wakeControls(p,true)
    await p.locator('#touch-buttons [data-action="use"]:visible').first().tap()
  }else await p.keyboard.press('e')
  const start=await step(4)
  assert.equal(start.host,id)
  for(let j=0;j<60;j++){
    const frame=await step(6)
    assert(frame.active&&!frame.errors.length)
    if(!frame.host){report.ride=frame;break}
  }
  assert.equal(report.ride?.id,id)
  const cdp=mobile&&await p.context().newCDPSession(p)
  const touch=(type,touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints})
  if(mobile){
    await wakeControls(p,true)
    const r=await p.locator('#stick:visible').first().boundingBox()
    const pt={x:r.x+r.width/2,y:r.y+r.height/2,id:1}
    await touch('touchStart',[pt])
    await touch('touchMove',[{...pt,y:pt.y-r.width*.33}])
  }else await p.keyboard.down('w')
  for(let j=0;j<8;j++)report.drive=await step(10)
  if(mobile)await touch('touchEnd',[])
  else await p.keyboard.up('w')
  assert(report.drive.id===id&&report.drive.speed>.4&&report.drive.active)
  await cleanShot(p,join(out,'rider.png'))
  await view(selected[mobile?1:0],8.8,true)
  assert.deepEqual(report.errors,[])
}finally{
  writeFileSync(join(out,'report.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'})
  await b.close()
}
