// SPDX-License-Identifier: MIT
// Test the real standalone page. No debug placement, no warp into a vehicle.
// Pin the sunlight and aim the camera with the print API. All walking, riding,
// braking, mounting and dismounting go through desktop or touch controls.
import {strict as assert} from 'node:assert'
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {launch,enterWorld,settleCapture,wakeControls,cleanShot} from '../../chrome.mjs'

const [file,out,mode='keys']=process.argv.slice(2)
assert(file&&out&&['keys','touch'].includes(mode),'play.mjs <html> <new directory> [keys|touch]')
const mobile=mode==='touch'
const model=JSON.parse(readFileSync('content/vehicles/depot.json','utf8')).units.find(u=>u.key==='canopy')
const {id,approach}=model
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[2]-b[2])
const angle=(a,b)=>Math.atan2(a[0]-b[0],a[2]-b[2])
const url=pathToFileURL(resolve(file))
url.searchParams.set('capture','')
url.hash='huashan.grade'
mkdirSync(out)
const b=await launch()
const errors=[],shots=[],frames=[]
try{
  const p=await b.newPage({viewport:mobile?{width:932,height:430}:{width:1632,height:1020},
    offline:true,serviceWorkers:'block',isMobile:mobile,hasTouch:mobile,deviceScaleFactor:mobile?2:1,locale:'zh-CN'})
  p.setDefaultTimeout(120000)
  p.on('pageerror',e=>errors.push(e.message))
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url())})
  p.on('console',m=>{if(/可选资源未加载|GL_INVALID|feedback loop|THREE.WebGLProgram|WebGL.*(?:error|lost)/i.test(m.text()))errors.push(m.text().slice(0,160))})
  await p.goto(url.href)
  await enterWorld(p,mobile)
  await p.mouse.move(-12,-12)
  await settleCapture(p)
  await p.evaluate(()=>{
    wushan.command({type:'cycle',pace:'paused'})
    wushan.command({type:'time',hour:15.25})
    wushan.renderSteps(18)
  })
  const cdp=mobile&&await p.context().newCDPSession(p)
  async function tick(n){
    const row=await p.evaluate(({n,id})=>{
      const q=wushan.renderSteps(n)
      const {actor:a,vehicles}=wushan.data().state,v=vehicles[id]
      return {tick:q.tick,ride:a.riding,p:q.fixed,yaw:a.yaw,transition:a.transition?.kind,
        grounded:a.grounded,speed:v.speed,odometer:v.odometer,view:wushan.actor().camera.view,
        crown:q.joints.crown,hands:[q.joints.handL,q.joints.handR],feet:[q.joints.footL,q.joints.footR],
        camera:q.camera,errors:q.metrics.campus?.errors}
    },{n,id})
    assert(!row.errors?.length)
    frames.push(row)
    return row
  }
  const act=async(selector,key)=>{
    if(!mobile)return p.keyboard.press(key)
    await wakeControls(p,true)
    await p.locator(selector+':visible').first().tap({timeout:5000})
  }
  const use=()=>act('#touch-buttons [data-action="use"]','e')
  const view=()=>act('#quick [data-action="camera"]','c')
  const send=(type,touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints})
  async function hold(on,brake=false){
    if(!mobile)return p.keyboard[on?'down':'up'](brake?'Space':'w')
    if(!on)return send('touchEnd',[])
    await wakeControls(p,true)
    const q=await p.locator((brake?'#touch-buttons [data-hold="brake"]':'#stick')+':visible').first().boundingBox()
    assert(q)
    const pt={x:q.x+q.width/2,y:q.y+q.height/2,id:1}
    await send('touchStart',[pt])
    if(!brake)await send('touchMove',[{...pt,y:pt.y-q.width*.325}])
  }
  const aim=async(a,target,pitch)=>p.evaluate(({yaw,pitch})=>{
    wushan.command({type:'look',yaw,pitch})
    wushan.renderSteps(2)
  },{yaw:angle(a.p,target),pitch})
  async function shot(tag){
    await settleCapture(p)
    const row=await tick(0)
    await cleanShot(p,join(out,tag+'.png'))
    console.log(tag,row.p.map(x=>+x.toFixed(2)),row.ride,row.view,row.speed.toFixed(2))
    shots.push({tag,...row})
    return row
  }
  let a=await tick(8)
  assert(distance(a.p,approach)<6&&distance(a.p,approach)>4)
  await aim(a,approach,-.18)
  await hold(true)
  for(let j=0;j<74;j++){
    a=await tick(4)
    if(distance(a.p,approach)<(mobile?.68:.19))break
  }
  await hold(false)
  a=await tick(16)
  assert(distance(a.p,approach)<.34,JSON.stringify(a.p))
  await aim(a,model.p,-.30)
  await tick(14)
  await shot('01-approach')
  await use()
  for(let j=0;j<56;j++){
    a=await tick(5)
    if(!a.transition)break
  }
  assert.equal(a.ride,id)
  await tick(20)
  await shot('02-mounted')
  await view()
  await tick(25)
  assert.equal((await shot('03-first')).view,'first')
  await hold(true)
  for(let k=0;k<15;k++)a=await tick(6)
  assert(a.speed>.8)
  await hold(false)
  await view()
  await tick(9)
  assert.equal((await shot('04-depart')).view,'third')
  await hold(true,true)
  for(let j=0;j<12;j++)a=await tick(9)
  await hold(false,true)
  assert(Math.abs(a.speed)<.01)
  await tick(12)
  await use()
  for(let j=0;j<65;j++){
    a=await tick(5)
    if(!a.transition&&!a.ride)break
  }
  a=await shot('05-left')
  assert(!a.ride&&!a.transition&&a.grounded&&a.odometer>1.5)
  assert.deepEqual(errors,[])
  // Crown samples from the articulated rig are already in the vehicle
  // frame. Reserve 30 mm for both hoops and the chord between roof ribs.
  for(const phase of ['mount','dismount',undefined]){
    const probes=frames.filter(r=>r.crown&&r.transition===phase).map(r=>r.crown)
      .filter(([x,,z])=>Math.abs(x)<.554&&z>=-.78375&&z<=.60525)
    const gap=Math.min(...probes.map(([x,y])=>2.065-.121*(x/.554)**2-.03-y))
    assert(probes.length&&gap>.04,'crown clearance '+phase+' '+gap)
    console.log(phase??'seat',probes.length,'crown samples, minimum gap (m)',gap.toFixed(4))
  }
  // A full-length chase arm beyond the top of the stairs looks through
  // the brick return. Both aspect ratios should stop in front of it.
  for(const shot of [shots[1],shots[3]])assert(shot.camera.eye[2]>-300.47,shot.tag+' blocked by gable')
}finally{
  writeFileSync(join(out,'report.json'),JSON.stringify({mode,shots,frames,errors})+'\n',{flag:'wx'})
  await b.close()
}
