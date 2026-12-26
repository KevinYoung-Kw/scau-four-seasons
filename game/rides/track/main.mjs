// SPDX-License-Identifier: MIT
import {dt,clamp,impacts,cars,registerFleet} from './vehicle.mjs'
import {installTrolley,trolleyIds} from './sled.mjs'
import {incoming,testProfile} from './mass.mjs'
import {Run} from './run.mjs'
import {parked} from './pose.mjs'
import {stream} from './stream.mjs'
import {createView} from './view.mjs'
import {SectionHistory,oscilloscope} from './signal.mjs'
import {useTruss} from './truss.mjs'
import {sound} from './sound.mjs'
const audio=sound()
const $=s=>document.querySelector(s)
const trace=oscilloscope($('#pulse'))
let sectionHistory=new SectionHistory()
const params=new URLSearchParams(location.search)
const capture=params.has('capture')
let realtime=params.has('realtime'),lite=realtime||params.has('lite')
let refresh=()=>{}
const hold=new Set(),pressed=new Map()
const touch=matchMedia('(pointer: coarse)')
const caption=(key,label)=>touch.matches?label:key+' '+label
function tools(open){
  const panel=$('#tools')
  panel.classList.toggle('open',open)
  $('#expand').setAttribute('aria-expanded',String(open))
  $('#expand').textContent=open?'收起':'试验'
  if(!open)panel.scrollTop=0
}
function readings(open){
  document.body.classList.toggle('readings',open)
  $('#numbers').setAttribute('aria-pressed',String(open))
}
function clearInput(){
  press=null
  hold.clear()
  pressed.clear()
  for(const b of document.querySelectorAll('[data-down]'))b.removeAttribute('data-down')
  driver?.control(controls())
}
let meters=[]
function suspension(wheels){
  $('#susp').replaceChildren()
  meters=wheels.map(w=>{
    const el=document.createElement('div')
    el.innerHTML='<i><u></u></i>'
    el.append(w.key)
    $('#susp').append(el)
    return el.querySelector('u')
  })
}
const tests=[
  ['单侧压坎','左右轮交替受力，最后双轮同时过坎',0,0,12],
  ['连续转向','前轮建立侧向力，车身向弯外侧倾',-19,44,21],
  ['紧急制动','80 km/h 滚动起步，过标线开始制动',-17.5,-5,80/3.6],
  ['偏置碰撞','右前侧撞击，保留撞后的永久变形',15.42,74,23]
]
const cameras=[
  {offset:[0,2.8,-7.65],target:[0,.63,2.6],fov:50},
  {offset:[4.1,1.14,6.1],target:[0,.57,.19],fov:32},
  {offset:[-5,.66,1.35],target:[0,.43,1.15],fov:34},
  {offset:[0,13,-.5],target:[0,0,0],fov:40}
]
let car,show,test=0,wet=false,model='formula',auto=false,camera=0,orbit=null,press
let suspended=false
let dist,peak,available,driver,run,solver,seekGoal=null
const speeds=[15,25,40,45,50,56,60,64,80,110], labels=impacts.map(row=>row[1])
let furthest=0,firstHit=null,reviewable=false
let speedIndex=speeds.indexOf(80),lane=0,beams=false,slow=false,paused=false
let replaySlow=false
// J can temporarily slow the replay. Returning to the driver's seat
// should retain an explicit G setting, never the replay's own 0.1x.
function leaveReplay(){
  if(replaySlow)slow=false
  replaySlow=false
}
const ratios=[null,.25,.4,.5,.75,1]
const matches=[['head','正撞静止车'],['rear','追尾碰撞'],['cross','横向撞击'],['opposed','双车迎面']]
const peerSelector=$('#peer')
const gate=params.has('gate')
let massKg,targetMassKg,incident
const weight=$('#mass'),targetWeight=$('#targetMass')
function readWeight(id,param){
  if(!id||!params.has(param))return
  const kg=Number(params.get(param))
  testProfile(cars[id],kg)
  return kg
}
function listWeights(input,id,selected){
  const p=cars[id]
  input.hidden=!p||!!p.trolley
  if(input.hidden)return
  const key=id+'/'+selected
  if(input.dataset.options===key)return
  input.dataset.options=key
  const base=p.mass
  const options=new Map([[base,'基准']])
  if(id==='su7'){
    for(const [kg,label] of [[1980,'整备'],[2130,'整备 +150'],[2180,'整备 +200'],[2430,'设计上限'],[3000,'超限假设']])
      options.set(kg,label)
  }else{
    for(const percent of [-10,10,20,40])
      options.set(Math.round(base*(1+percent/100)),(percent>0?'+':'')+percent+'% 假设')
  }
  if(selected&&!options.has(selected))options.set(selected,id==='su7'&&selected>2430?'超限假设':'假设')
  input.replaceChildren()
  for(const [kg,desc] of options){
    const prefix=input===weight?'主车 ':'对车 '
    input.add(new Option(prefix+kg+' kg · '+desc,kg))
  }
  input.value=selected??base
}
let ballast=params.has('rider'),crushable=params.get('barrier')==='deformable'
let peer='',match=0,other,impulse=0
let overlap=null,selection=0
const selector=$('#fleet')
const labelsByType={single:'两轮',trike:'三轮',car:'乘用车',heavy:'大型载具',cart:'手推车'}
function listFleet(data){
  registerFleet(data.vehicles||[])
  const groups=new Map()
  for(const [id,p] of Object.entries(cars)){
    if(id==='su7'&&!data.su7)continue
    const label=labelsByType[p.kind]||'专项试验'
    if(!groups.has(label)){
      const section=document.createElement('optgroup')
      section.label=label
      selector.append(section)
      groups.set(label,section)
    }
    const option=document.createElement('option')
    option.value=id
    option.textContent=p.name
    groups.get(label).append(option)
  }
  installTrolley(cars)
  for(const id of trolleyIds)peerSelector.add(new Option(cars[id].name,id))
  for(const group of selector.children)peerSelector.append(group.cloneNode(true))
}
async function selectModel(id,otherId=peer){
  if(!Object.hasOwn(cars,id)||id==='su7'&&!available)return
  const k=++selection
  selector.value=id
  const run=auto
  try{
    const fresh=!show.ready(id)||otherId&&!show.ready(otherId,id===otherId)
    if(fresh)$('#desc').textContent='装配中　'+cars[id].name
    await show.prepare(id,otherId)
    if(k!==selection)return
    if(fresh&&!capture)await show.prime(()=>k===selection)
    if(k!==selection)return
    if(cars[otherId]?.trolley&&peer!==otherId)speedIndex=speeds.indexOf(cars[otherId].nominal)
    if(id!==model)massKg=undefined
    if(peer!==otherId)targetMassKg=undefined
    peerSelector.value=peer=otherId
    model=id
    clearInput()
    reset(test,run)
  }catch(error){
    console.error(error)
    if(k!==selection)return
    selector.value=model
    peerSelector.value=peer
    $('#desc').textContent='装配失败　'+error.message
  }
}
function options(){
  const mode=$('[data-key="KeyL"]')
  mode.classList.toggle('active',lite)
  mode.setAttribute('aria-pressed',String(lite))
  mode.textContent=caption('L',realtime?'实时':lite?'轻量':'精细')
  $('[data-key="KeyG"]').disabled=realtime
  $('#impact').hidden=test!==3
  listWeights(weight,model,massKg)
  listWeights(targetWeight,peer,targetMassKg)
  const dummy=$('[data-key="KeyY"]')
  const nose=$('[data-key="KeyI"]')
  nose.hidden=!!peer||lane!==0&&lane!==2
  nose.classList.toggle('active',crushable)
  nose.textContent=caption('I',crushable?'可变形壁障':'刚性壁障')
  dummy.hidden=!cars[model].rider
  dummy.classList.toggle('active',ballast)
  dummy.textContent=caption('Y',ballast?'假人 75 kg':'空车')
  const button=$('[data-key="KeyO"]')
  button.hidden=peer?trolleyIds.includes(peer)||match===2:lane!==0&&lane!==2
  const width=cars[model].width
  const ratio=overlap??(peer?.5:cars[model].generic?.71:.5+.21/width)
  button.textContent=caption('O','重叠 '+Math.round(100*ratio)+'%')
  $('[data-key="KeyB"]').classList.toggle('active',beams)
  $('[data-key="KeyG"]').classList.toggle('active',slow)
  const pause=$('[data-key="KeyK"]')
  pause.classList.toggle('active',paused)
  pause.textContent=caption('K',paused?'继续':'暂停')
  $('[data-key="KeyV"]').textContent=caption('V','起步 '+Number(speeds[speedIndex].toFixed(2))+' km/h')
  $('[data-key="KeyX"]').hidden=trolleyIds.includes(peer)
  $('[data-key="KeyX"]').textContent=caption('X',peer?matches[match][1]:labels[lane])
}
function controls(){
  return {auto,wet,beams,slow,paused:paused||document.hidden||suspended,
    drive:+hold.has('KeyW')-hold.has('KeyS'),steer:+hold.has('KeyD')-hold.has('KeyA'),brake:+hold.has('Space')}
}
function spawn(){
  seekGoal=null
  const [,,x,s,speed]=tests[test]
  const config={test,x,s,speed,auto,model,lite,realtime,kmh:speeds[speedIndex],lane,overlap,target:peer,
    mode:matches[match][0],rider:ballast,gate,deformable:crushable,wet,massKg,targetMassKg}
  run=new Run(config)
  car=run.car;other=run.other
  readStats(run.stats,run.history)
  driver?.reset(config,controls())
  show.retain(model,peer)
}
function reset(t=test,run=false){
  leaveReplay()
  refresh()
  test=t
  auto=run
  const row=tests[test]
  paused=false
  options()
  spawn()
  selector.value=model
  suspension(car.wheels)
  firstHit=null
  furthest=0
  reviewable=auto&&test===3
  $('#name').textContent=(realtime?'实时 · ':lite?'轻量 · ':'')+car.p.name+'　/　'+(car.p.generic?labelsByType[car.p.kind]:model==='formula'?'方程式':'后驱版')
  const title=trolleyIds.includes(peer)?'移动台车侧碰':other?matches[match][1]:labels[lane]
  $('#title').textContent='0'+(test+1)+'　'+(test===3?title:row[0])
  const how=other?.p.trolley?'台车 ':other&&matches[match][0]==='opposed'?'双方各 ':''
  const speed=how+Number(speeds[speedIndex].toFixed(2))+' km/h 起步'
  const manual=touch.matches?'自由驾驶':'自由驾驶　·　按 P 开始试验'
  $('#desc').textContent=!auto?manual:test!==3?row[1]:speed+(touch.matches?'':'　·　WASD 随时接管')
  $('#channel').textContent=test===1?'横向加速度':test===3?'碰撞法向速度':'纵向加速度'
  $('#measure').textContent=['悬挂压缩峰值','车身侧倾角','制动距离','最大永久变形'][test]
  $('#unit').textContent=['mm','°','m','mm'][test]
  document.querySelectorAll('nav button').forEach(button=>{
    const k=button.dataset.key
    if(!k||k==='KeyM')return
    button.classList.toggle('active',k==='Digit'+(test+1)||k==='KeyP'&&auto||k==='KeyQ'&&car.wet||k==='KeyL'&&lite||k==='KeyB'&&beams||k==='KeyG'&&slow)
    if(k==='KeyP')button.textContent=caption('P',auto?'接管':'演示')
  })
}
function gauge(id,amount){
  const el=$(id)
  el.style.transform='scaleX('+clamp(amount,0,1)+')'
  el.style.background=amount>.91?'#ffb755':'#68fbc0'
}
function fragments(c){
  return c.failures.reduce((n,e)=>n+e.fragments,0)+(c.wing?.events.length||0)+(c.wing?.flaps.length||0)+(c.wing?.splits.length||0)
}
// Avoid replacing dozens of identical text nodes on every frame.
// Even unchanged readouts can invalidate layout on a touch browser.
function readout(node,value){
  const str=String(value)
  if(node.textContent!==str)node.textContent=str
}
function hide(node,hidden){
  if(node.hidden!==hidden)node.hidden=hidden
}
function paint(shot,subtitle){
  audio.update(car,paused,slow)
  const replay=$('[data-key="KeyJ"]'),blocked=!reviewable||firstHit==null
  if(replay.disabled!==blocked)replay.disabled=blocked
  const lat=test===1
  const acc=Math.abs(lat?car.ax:car.as)/9.81
  const grip=Math.max(...car.wheels.map(w=>w.use))
  const measurement=[peak*1000,Math.abs(car.roll)*180/Math.PI,dist,car.damage*1000][test]
  readout($('#surface span'),(wet?'湿地':'干地')+(auto?'　·　滚动测试':'　·　手动'))
  if(car.fall&&!subtitle){
    readout($('#desc'),car.fall.rest?(touch.matches?'载具倒地':'载具倒地　R 复位　J 回看'):'失去平衡　自由滑行')
  }
  readout($('#gear'),car.speed<.2?'N':car.v<0?'R':'D')
  readout($('#speed'),Math.round(car.speed*3.6))
  readout($('#grip'),Math.round(grip*100))
  readout($('#g'),test===3?(car.peakImpact*3.6).toFixed(1):acc.toFixed(2))
  readout($('#g+em'),test===3?'km/h':'g')
  readout($('#value'),measurement.toFixed([0,2,1,0][test]))
  gauge('#amount',measurement/[car.p.travel*1000,4,40,750][test])
  gauge('#force',test===3?car.peakImpact/25:acc/2)
  gauge('#use',grip)
  for(let i=0;i<meters.length;i++){
    const up=clamp(car.wheels[i].travel/car.p.travel,-1,1)*50
    meters[i].style.bottom=50+Math.min(0,up)+'%'
    meters[i].style.height=Math.max(3,Math.abs(up))+'%'
    meters[i].style.background=up<0?'#67eecb':'#ffbd56'
  }
  if(subtitle)readout($('#desc'),subtitle)
  const overlay=shot?.beams??(beams&&(!driver||!car.steps||car.inspected))
  trace(overlay?sectionHistory:null)
  const {yielded,broken}=car.structure
  hide($('#launch'),test!==3)
  if(test===3){
    const shot=incident??incoming(car,other)
    const a=other?.p.trolley?shot.b:shot.a
    const prefix=incident?'碰前 ':'当前 '
    const units=n=>Number(n.toFixed(1))+' kg'
    readout($('#testMass'),other?.p.trolley?'主车 '+units(shot.a.massKg)+' · 台车 '+units(a.massKg):
      (car.rider?'含假人 ':'主车 ')+units(a.massKg)+(shot.b?' · 对车 '+units(shot.b.massKg):''))
    readout($('#readout'),prefix+(other?.p.trolley?'台车 ':other?'主车 ':'')+
      a.momentumKNs.toFixed(a.momentumKNs<10?2:1)+' kN·s  /  '+a.energyKJ.toFixed(1)+' kJ')
    hide($('#pairEnergy'),!shot.b)
    if(shot.b)readout($('#pairEnergy'),'相对平动能 '+shot.relativeKJ.toFixed(1)+' kJ')
  }
  hide($('#opponent'),!other)
  if(other){
    readout($('#peerLabel'),'目标车　'+other.p.name)
    readout($('#peerSpeed'),(other.speed*3.6).toFixed(1))
    readout($('#peerCrush'),Math.round(other.damage*1000))
    readout($('#transfer'),Math.round(impulse))
    readout($('#otherParts'),fragments(other))
  }
  hide($('#damage'),!overlay&&test!==3&&!car.damage)
  hide($('#numbers'),$('#damage').hidden)
  hide($('#legend'),!overlay)
  const frame=car.structure.frame
  const truss=car.structure.truss
  hide($('#network'),!truss||!overlay)
  if(truss&&overlay)readout($('#network'),truss.points.length+' 节点　'+truss.members.length+' 梁')
  const footprint=$('#footprint')
  hide(footprint,!overlay||!car.wheels[0]?.belt||!!car.fall)
  if(!footprint.hidden){
    const peak=car.wheels.reduce((a,w)=>w.load>a.load?w:a)
    readout(footprint,'接地最重 '+peak.key+'　'+(peak.load/1000).toFixed(2)+' kN')
    footprint.title='黄色为受压的胎面节点，红色为轮辋残余变形。'+
      car.wheels.map(w=>w.key+' 接地长度约 '+Math.round(w.belt.length*1000)+' mm').join('，')
  }
  readout($('#yield'),yielded+frame.yielded+frame.shell.yielded)
  readout($('#parts'),fragments(car))
  hide($('#fixture'),!car.fixture)
  if(car.fixture){
    readout($('#stroke'),Math.round(car.fixture.peak*1000))
    readout($('#absorbed'),(car.fixture.work*.001).toFixed(1))
  }
  readout($('#chips'),car.debris.items.length)
  readout($('#flex'),(frame.peak*1000).toFixed(0))
  const damaged=car.wheels.filter(w=>w.broken)
  const wing=$('#wing')
  hide(wing.parentElement,!car.wing)
  if(car.wing){
    const {drop,mounts}=car.wing
    const count=car.wing.flaps.length
    let label=drop?(drop.grounded?'主翼已落地':'主翼脱离'):
      !mounts[-1]||!mounts[1]?'单侧支撑':car.breaks[-1]||car.breaks[1]?'翼尖脱离':'连接正常'
    if(car.wing.splits.length)label+=' · 翼梁断裂'
    if(count)label+=' · 襟翼脱落 '+count
    if(car.wing.nose.cone>=0)label+=' · 鼻锥断裂'
    else if(car.wing.nose.tip>=0)label+=' · 前帽脱落'
    readout(wing,label)
    wing.style.color=drop?'#ff776a':label==='连接正常'?'':'#ffbf55'
  }
  const loose=car.wheels.filter(w=>w.free)
  hide($('#uprights'),!loose.length)
  readout($('#axle'),loose.map(w=>w.key).join(' / ')+' 脱落')
  const rod=$('#rod')
  readout(rod,damaged.length?damaged.map(w=>w.key).join(' / ')+' 断开':
    car.wheels.some(w=>w.front&&Math.abs(w.rod)>.012)?'弯曲':'正常')
  rod.style.color=damaged.length?'#ff776a':rod.textContent==='弯曲'?'#ffbf55':''
  hide($('#review'),!reviewable||!paused||!furthest)
  if(!$('#review').hidden){
    $('#seek').max=furthest
    $('#seek').value=car.steps
    readout($('#stamp'),(car.steps*dt).toFixed(3)+' s')
  }
  const joints=car.wing?Object.keys(car.breaks).length+car.wing.splits.length+Object.values(car.wing.mounts).filter(ok=>!ok).length:0
  readout($('#fail'),car.failures.length+broken+frame.broken+frame.shell.broken+joints+(car.structure.fascia?.broken||0))
  readout($('#energy'),(car.work*.001).toFixed(1))
  const wheel=car.wheels.reduce((a,b)=>a.pressure<=b.pressure?a:b)
  readout($('#pressure'),(wheel.pressure<1?wheel.key+' ':'')+Math.round(wheel.pressure*100)+'%')
  $('#pressure').style.color=wheel.pressure<.65?'#ffc260':''
  readout($('#time'),paused?'暂停':slow?'慢放 × 0.1':'')
  drawScene(shot,overlay,false)
}
function drawScene(shot,overlay,cameraOnly){
  const impactCam=test===3&&camera===2?other?pairCamera():{
    offset:lane===4?[-2.72,6.73,-4.31]:[lane===2||lane===3?-6.69:6.69,2.02,-1.27],
    followYaw:lane===3?0:null,
    target:lane===4?[.4,.32,0]:[0,.49,.68],fov:34
  }:null
  const pov=shot||orbit||impactCam||cameras[camera]
  if(!shot&&car.p.generic&&!pov.fixed){
    const p=car.p,h=p.height*.46
    const size=Math.max(.38,(p.nose+p.tail)/5,p.height/2.2)
    const [x,y,s]=pov.offset,[a,b,d]=pov.target||[0,.51,0]
    show(car,{...pov,offset:[x*size,h+(y-.51)*size,s*size],
      target:[a*size,h+(b-.51)*size,d*size],beams:overlay},other,cameraOnly)
  }else show(car,{...pov,beams:overlay},other,cameraOnly)
}
function pairCamera(){
  const [x,s]=car.point(0,0),[u,v]=other.point(0,0)
  const length=c=>c.p.nose+c.p.tail
  if(other.p.trolley)return {offset:[x-8,2.11,s+8.35],target:[x-.8,.72,s],fov:29,fixed:true}
  const factor=clamp(Math.hypot(x-u,s-v)*.174+(length(car)+length(other))*.061,.63,3.1)
  const h=Math.max(car.p.height??1.3,other.p.height??1.3)*.45
  const a=(x+u)*.5,b=(s+v)*.5
  return {offset:[a-8.55*factor,h+4.18*factor,b-3.51*factor],
    target:[a,h,b],fov:38,fixed:true}
}
function readStats(stats,history){
  sectionHistory=history
  impulse=stats.impulse;incident=stats.incident
  dist=stats.dist;peak=stats.peak
  if(reviewable){
    if(stats.firstHit!=null)firstHit=stats.firstHit
    furthest=Math.max(furthest,Math.min(car.steps,8/dt))
  }
}
function advance(n,now) {
  if(driver){
    const packet=driver.read(car,other,controls(),now)
    if(packet){
      readStats(packet.stats,packet.history)
      return true
    }
    return
  }
  const input=controls()
  // A browser without module workers must still yield for touch and
  // keyboard events, even when a seek spans several thousand steps.
  // Offline capture always advances the exact requested count at once.
  const until=!capture&&n>1?performance.now()+(realtime?16:7):Infinity
  for(let i=0;i<n;i++){
    if(!capture&&parked(run,input))break
    run.step(input)
    if(!capture&&i+1<n&&performance.now()>=until)break
  }
  readStats(run.stats,run.history)
}
// Re-simulate the fixed input test from its initial state when seeking back.
// Advancing from an earlier step retains the actual deformation and wheel
// velocities. Manual control or a surface change ends this replay.
function seek(step){
  if(!reviewable||!furthest)return
  const target=clamp(Math.round(step),0,furthest)
  paused=true
  if(driver)driver.seek(target,controls())
  else{
    if(target<car.steps)spawn()
    seekGoal=target
  }
  options()
  refresh()
}
function choose(key) {
  refresh()
  if(/^Digit[1-4]$/.test(key)) {
    if(key==='Digit4'&&test!==3&&!orbit)camera=2
    reset(Number(key.at(-1))-1)
  }
  if(key==='KeyQ'){reviewable=false;wet=!wet;car.wet=wet;if(other)other.wet=wet;$('[data-key="KeyQ"]').classList.toggle('active',wet)}
  if(key==='KeyT'){
    const options=selector.options
    selectModel(options[(selector.selectedIndex+1)%options.length].value)
  }
  if(test===3&&!trolleyIds.includes(peer)&&key==='KeyO'&&(peer?match!==2:lane===0||lane===2)){
    overlap=ratios[(ratios.indexOf(overlap)+1)%ratios.length]
    reset(test,auto)
  }
  if(key==='KeyR')reset()
  if(key==='KeyM'){
    const on=audio.toggle()
    const btn=$('[data-key="KeyM"]')
    btn.classList.toggle('active',on)
    btn.textContent=caption('M',on?'静音':'声音')
  }
  if(key==='KeyB'){beams=!beams;options()}
  if(key==='KeyL'){
    realtime=lite&&!realtime
    lite=!lite||realtime
    if(realtime)slow=replaySlow=false
    reset(test,auto)
  }
  if(key==='KeyG'&&!realtime){replaySlow=false;slow=!slow;options()}
  if(key==='KeyK'){paused=!paused;options()}
  if(key==='Period'&&paused){
    if(driver)driver.control(controls(),true)
    else if(seekGoal!=null)seekGoal++
    else advance(1)
  }
  if(key==='Comma'&&paused&&reviewable)seek((seekGoal??car.steps)-1)
  if(key==='KeyJ'&&reviewable&&firstHit!=null){
    seek(firstHit-36)
    paused=false
    replaySlow=!realtime&&(replaySlow||!slow)
    slow=!realtime
    options()
  }
  if(test===3&&key==='KeyI'&&!peer&&(lane===0||lane===2)){
    crushable=!crushable
    reset(test,auto)
  }
  if(test===3&&key==='KeyY'&&cars[model].rider){ballast=!ballast;reset(test,auto)}
  if(test===3&&key==='KeyV'){speedIndex=(speedIndex+1)%speeds.length;reset(test,auto)}
  if(test===3&&key==='KeyX'){
    if(trolleyIds.includes(peer))return
    if(peer)match=(match+1)%matches.length
    else lane=(lane+1)%impacts.length
    reset(test,auto)
  }
  if(key==='KeyP'){
    if(auto){
      leaveReplay()
      seekGoal=null;reviewable=false;auto=false;paused=false;options()
      $('#desc').textContent='自由驾驶'
      const demo=$('[data-key="KeyP"]')
      demo.classList.remove('active')
      demo.textContent=caption('P','演示')
    }
    else reset(test,true)
  }
  if(key==='KeyC'){orbit=null;camera=(camera+1)%cameras.length}
  if(key==='KeyH')document.body.classList.toggle('clean')
  driver?.control(controls())
}
function down(key,id=key) {
  if(car?.fall||pressed.has(id))return
  pressed.set(id,key)
  if(auto)choose('KeyP')
  hold.add(key)
  driver?.control(controls())
  refresh()
}
async function start() {
  const catalog=await (await fetch('./models.json')).json()
  if(catalog.truss&&params.get('solver')!=='standard'){
    // Some mobile WebViews lack SIMD or reject the enhanced module.
    // Retain the scalar build of the very same solver and topology.
    async function compile(file){
      const wasm=await fetch(file)
      if(!wasm.ok)throw Error('未能载入空间梁求解器')
      return WebAssembly.compile(await wasm.arrayBuffer())
    }
    const scalar=params.get('solver')==='scalar'
    const builds=catalog.simd&&!scalar?['./space-simd.wasm','./space.wasm']:['./space.wasm']
    let failure
    for(const file of builds){
      try{
        const module=await compile(file)
        useTruss(module)
        solver=module
        break
      }catch(error){failure=error}
    }
    if(solver)$('#solverSource').hidden=false
    else{
      // An explicit comparison or offline capture must never silently
      // switch solver. Restricted WebViews can still drive in JS.
      if(scalar||capture)throw failure
      console.warn('当前浏览器无法加载空间梁，已切换至 JavaScript 求解器',failure)
      const fallback=document.createElement('span')
      fallback.textContent='　/　JS'
      fallback.title='当前浏览器无法加载空间梁，使用 JavaScript 求解器'
      $('#solverSource').after(fallback)
    }
  }
  available=catalog.su7
  listFleet(catalog)
  const requested=params.get('car')
  if([...selector.options].some(o=>o.value===requested))model=requested
  selector.onchange=()=>{selectModel(selector.value,peerSelector.value);selector.blur()}
  const target=params.get('target')
  if([...peerSelector.options].some(o=>o.value===target))peer=target
  peerSelector.value=peer
  peerSelector.onchange=()=>{selectModel(selector.value,peerSelector.value);peerSelector.blur()}
  massKg=readWeight(model,'mass')
  targetMassKg=readWeight(peer,'targetMass')
  weight.onchange=()=>{massKg=Number(weight.value);weight.blur();reset(test,auto)}
  targetWeight.onchange=()=>{targetMassKg=Number(targetWeight.value);targetWeight.blur();reset(test,auto)}
  match=Math.max(0,matches.findIndex(m=>m[0]===params.get('mode')))
  const ratio=Number(params.get('overlap'))*.01
  if(ratio>0&&ratio<=1)overlap=ratio
  slow=!realtime&&params.has('slow')
  const canvas=$('#view')
  $('#seek').oninput=e=>seek(+e.target.value)
  $('#seek').onchange=e=>e.target.blur()
  const connection=!capture&&params.get('thread')!=='main'&&stream(solver,id=>show.describe(id),error=>{
    console.error('后台物理线程异常，已恢复单线程试验',error)
    driver=null
    reset(test,auto)
  },()=>refresh())
  show=await createView(canvas,!!connection,catalog.su7Base)
  driver=await connection||null
  await show.prepare(model,peer)
  if(params.has('crash')){
    const requestedKmh=Number(params.get('crash'))
    if(requestedKmh>=10&&requestedKmh<=140&&!speeds.includes(requestedKmh)){
      speeds.push(requestedKmh)
      speeds.sort((a,b)=>a-b)
    }
    const speed=speeds.indexOf(requestedKmh)
    if(speed!==-1)speedIndex=speed
    else if(cars[peer]?.trolley)speedIndex=speeds.indexOf(cars[peer].nominal)
    lane=Math.max(0,impacts.findIndex(row=>row[0]===params.get('mode')))
    beams=params.has('beams')
    camera=2
    reset(3,params.has('demo'))
  }else reset()
  if(!capture)await Promise.all([show.prime(),driver?.ready(),driver?.prime()])
  paint()
  $('#load').remove()
  $('#expand').onclick=()=>tools(!$('#tools').classList.contains('open'))
  $('#numbers').onclick=()=>{
    tools(false)
    readings(!document.body.classList.contains('readings'))
  }
  document.querySelectorAll('[data-key]').forEach(btn=>btn.onclick=()=>{
    const key=btn.dataset.key
    choose(key)
    btn.blur()
    if($('#tools').classList.contains('open')&&['KeyP','KeyH','KeyB','KeyL','KeyJ','KeyR','KeyK'].includes(key))tools(false)
  })
  const driveKeys=['KeyW','KeyS','KeyD','KeyA','Space']
  window.addEventListener('keydown',e=>{
    if(e.altKey||e.metaKey||e.ctrlKey||e.repeat||e.target instanceof HTMLSelectElement)return
    if(driveKeys.includes(e.code)){e.preventDefault();down(e.code)}
    else choose(e.code)
  })
  function release(id,btn){
    const key=pressed.get(id)
    if(!pressed.delete(id) || [...pressed.values()].includes(key))return
    const button=btn??document.querySelector(`[data-hold="${key}"]`)
    button?.removeAttribute('data-down')
    hold.delete(key)
    driver?.control(controls())
  }
  window.addEventListener('keyup',e=>release(e.code))
  window.addEventListener('blur',clearInput)
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)clearInput()
    else{driver?.control(controls());refresh()}
  })
  document.querySelectorAll('[data-hold]').forEach(btn=>{
    btn.onpointerdown=e=>{
      if(car.fall)return
      btn.setPointerCapture(e.pointerId)
      btn.setAttribute('data-down','')
      down(btn.dataset.hold,e.pointerId)
    }
    btn.onpointerup=btn.onpointercancel=btn.onlostpointercapture=e=>release(e.pointerId,btn)
  })
  let alpha=2.6, elevation=.21
  canvas.onpointerdown=e=>{
    if(press)return
    if($('#tools').classList.contains('open'))tools(false)
    press=[e.clientX,e.clientY,alpha,elevation,e.pointerId]
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointerup=e=>{
    if(e.pointerType==='touch'&&press?.[4]===e.pointerId&&Math.hypot(e.clientX-press[0],e.clientY-press[1])<6){
      document.body.classList.remove('clean')
    }
  }
  canvas.onpointercancel=canvas.onlostpointercapture=e=>{if(press?.[4]===e.pointerId)press=null}
  canvas.onpointermove=e=>{
    if(press?.[4]!==e.pointerId)return
    alpha=press[2]+(e.clientX-press[0])*.009
    elevation=clamp(press[3]+(e.clientY-press[1])*.007,-.035,1.52)
    const r=7.9*Math.cos(elevation)
    orbit={offset:[r*Math.sin(alpha),.56+7.9*Math.sin(elevation),r*Math.cos(alpha)],fov:33}
    refresh()
  }
  if(capture){
    document.body.classList.add('clean')
    // Drive the real fixed-step simulation in lockstep with a frame encoder.
    window.trackCapture={
      async begin(id,n,rain=false,kmh=80,side=0,ratio=null,rival='',how=0,kg,peerKg) {
        await show.prepare(id,rival)
        massKg=kg??(model===id?massKg:undefined)
        targetMassKg=peerKg??(peer===rival?targetMassKg:undefined)
        peerSelector.value=peer=rival
        match=how
        overlap=ratio
        speedIndex=speeds.indexOf(kmh)
        if(speedIndex<0)throw Error('Unknown launch speed')
        lane=side
        model=id
        wet=rain
        reset(n,true)
      },
      frame(n,shot,subtitle) {
        advance(n)
        paint(shot,subtitle)
        const {x,s,yaw,steps,speed,ax,as,damage,events,roll,pitch}=car
        const skeleton=car.structure.frame
        return {model,lane,overlap,incident,bodyKg:car.p.mass,fixture:car.fixture&&{stroke:car.fixture.cells.map(c=>c.stroke),work:car.fixture.work},solver:car.structure.truss&&{ticks:car.structure.truss.ticks,nodes:car.structure.truss.points.length,beams:car.structure.truss.members.length},impulse,knocks:car.knocks,detached:car.failures,particles:car.debris.counts,other:other&&{model:peer,x:other.x,s:other.s,yaw:other.yaw,speed:other.speed,damage:other.damage,work:other.work,detached:other.failures,particles:other.debris.counts},wing:car.wing,wingGroups:car.foil&&Array.from(car.foil.bonds.islands().values()),pieces:car.breaks,throttle:car.throttle,x,s,yaw,steps,speed,ax,as,damage,events,roll,pitch,dist,peak,work:car.work,broken:car.structure.broken+skeleton.broken+skeleton.shell.broken,
          trim:car.structure.fascia?.events,sections:sectionHistory.peaks.slice(),debris:car.wheels.map(w=>w.debris),
          yielded:car.structure.yielded+skeleton.yielded+skeleton.shell.yielded,framePeak:skeleton.peak,flex:skeleton.flex,
          looseWheels:car.wheels.filter(w=>w.free).map(w=>[w.key,w.free.x,w.free.y,w.free.z]),
          rods:car.wheels.map(w=>[w.rod,w.broken,w.camber,w.steer]),
          pressure:car.wheels.map(w=>w.pressure),
          tread:car.wheels.map(w=>w.belt&&[w.belt.length,w.belt.bias,w.belt.side,w.belt.rim,w.belt.rimLoad,w.belt.patchCount]),
          wheels:car.wheels.map(w=>[w.travel,w.use,w.slip,w.load,w.omega,w.wear,w.angle])}
      }
    }
    return
  }
  // Optional on-device measurement. Count distinct 3D presentations
  // only. Pauses, camera-only draws and replay jumps are not samples.
  const meter=params.has('perf')||params.has('realtime')?$('#cadence'):null
  const samples=[]
  let measured,report=0
  if(meter)document.addEventListener('visibilitychange',()=>{measured=null;meter.hidden=true})
  function measure(){
    const time=performance.now(),step=car.poseTime??car.steps
    if(measured!==car||paused||document.hidden||step<samples.at(-1)?.step){
      measured=car
      samples.length=0
      meter.hidden=true
      report=0
    }
    if(paused||document.hidden||!step||samples.at(-1)?.step===step)return
    samples.push({time,step})
    while(samples.length>2&&samples[1].time<=time-1000)samples.shift()
    const span=time-samples[0].time
    if(span<450||time-report<240)return
    let longest=0
    for(let i=1;i<samples.length;i++)longest=Math.max(longest,samples[i].time-samples[i-1].time)
    const hz=1000*(samples.length-1)/span,rate=1000*dt*(step-samples[0].step)/span
    meter.hidden=false
    meter.toggleAttribute('data-busy',hz<30)
    const stats=Math.round(hz)+' FPS',ms=Math.round(longest),speed=rate.toFixed(2)+'×'
    meter.textContent=innerWidth<=600?stats+' · '+ms+'ms · '+speed:
      stats+'　最长 '+ms+' ms　仿真 '+speed
    report=time
  }
  let rendered,stamp,angle,dirty=true,resized=false
  window.addEventListener('resize',()=>{resized=true;refresh()})
  function paintChanges(){
    // A new orbit or control selection can redraw the last finished
    // pose immediately. Do not submit the same million triangles at
    // every refresh while physics or a background projection is busy.
    const now=[car.poseTime??car.steps,auto,wet,slow,paused,beams,camera,reviewable].join('/')
    if(rendered===car&&stamp===now&&!dirty){
      if(angle!==orbit||resized){
        resized=false;angle=orbit
        drawScene(null,beams&&(!driver||!car.steps||car.inspected),true)
      }
      return
    }
    dirty=resized=false;rendered=car;angle=orbit;stamp=now
    paint()
    if(meter)measure()
  }
  let then=performance.now(),remaining=0
  // A suspended mobile tab can lose the entire drawing buffer. The
  // restored WebGL context needs the last pose even when K is paused.
  canvas.addEventListener('webglcontextlost',()=>{
    suspended=true
    clearInput()
  })
  canvas.addEventListener('webglcontextrestored',()=>{
    suspended=false
    dirty=true
    then=performance.now()
    remaining=0
    driver?.control(controls())
    refresh()
  })
  // Each completed worker pose or UI change requests one paint. Leave
  // the page asleep while parked, paused or waiting for a longer solve.
  let queued=false,idle=false,lastScene=-Infinity
  refresh=()=>{
    if(queued||suspended||document.hidden)return
    if(idle){then=performance.now();remaining=0;idle=false}
    queued=true
    requestAnimationFrame(loop)
  }
  function loop(now) {
    queued=false
    if(suspended||document.hidden){idle=true;return}
    const seeking=seekGoal!=null
    // At high refresh rates leave CPU time for the 360 Hz contact loop.
    // A 60 Hz display can still draw on every refresh. Never hold back
    // input, a camera move, a replay step or a newly selected vehicle.
    if(driver&&car===rendered&&!paused&&!seeking&&!dirty&&angle===orbit&&!resized&&
       (car.projected||car.approachSkin||test===3)&&now-lastScene<13){
      refresh()
      return
    }
    lastScene=now
    if(!driver&&!paused&&!seeking){
      const elapsed=Math.max(0,(now-then)*.001)
      remaining=realtime?remaining+elapsed:Math.min(.1,remaining+elapsed*(slow?.1:1))
    }else remaining=0
    then=Math.max(now,then)
    const before=car.steps,n=seeking?seekGoal-before:Math.floor(remaining/dt)
    if(advance(n,now))dirty=true
    if(seeking){
      if(car.steps<seekGoal){refresh();return}
      seekGoal=null
      dirty=true
    }else if(!driver){
      remaining=run.resting?0:Math.max(0,remaining-(car.steps-before)*dt)
    }
    paintChanges()
    if(!driver){
      if(!paused&&(!run.resting||hold.size))refresh()
      else idle=true
    }
  }
  refresh()
}
start().catch(error=>{
  $('#load').textContent='试车场载入失败　'+error.message
  console.error(error)
})
