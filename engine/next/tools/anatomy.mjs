// SPDX-License-Identifier: MIT
// Read the live integrated build without replacing scripts, injecting assets,
// moving characters or setting any bone transforms. Each tick goes through
// Game.step with the normal input schema, then through the browser's draw()
// and the exact player / NPC skeletons rendered by the game.
import {strict as assert} from 'node:assert'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {launch} from './browser.mjs'

// node next/tools/anatomy.mjs taishan release rail step ground doors rear
// Standalone course only: ledge vault mount drop, NPC=1,3,4,8
// BASE=http://127.0.0.1:46153/worlds/campus/ OUTPUT=local/v15/qa node next/tools/anatomy.mjs
// LIVE=1 observes the regular rAF loop after real keypresses and camera drags.
// INPUT=script.json accepts [{label,frames,move,left,yaw,run,brake,actions}]
// Actions apply only to a segment's first tick. Angles are in radians.
const url=new URL(process.env.BASE||'http://127.0.0.1:46153/worlds/campus/')
url.searchParams.set('movement','1')
url.searchParams.set('qa','')
if(process.env.VEHICLE)url.searchParams.set('vehicle',process.env.VEHICLE)
const live=process.env.LIVE==='1'
const script=process.env.INPUT?JSON.parse(readFileSync(process.env.INPUT,'utf8')):null
if(script)assert(Array.isArray(script)&&script.every(r=>Number.isInteger(r.frames)&&r.frames>0&&r.frames<2401))
assert(!(script&&live),'Custom sequences use simulation input. Omit LIVE=1.')
const args=process.argv.slice(2)
const routes=script?['custom']:args.length?args:['taishan','release','rail','step','ground','doors','rear']
const ids=[...new Set([0,...(process.env.NPC||'').split(',').filter(Boolean).map(Number)])]
const root=process.env.OUTPUT||'local/v15/anatomy'
const out=join(root,new Date().toISOString().replaceAll(':','-'))
mkdirSync(out,{recursive:true})
const errors=[]

// Runs synchronously inside the page, so host requestAnimationFrame cannot
// insert an extra tick between the physics step and the sampled skeleton.
function run({route,ids,script,live=false}){
 const w=window.wushanNext,s=w.game(),a=s.p
 const north=Math.PI,west=-north/2
 const degrees=180/Math.PI
 const clamp=n=>Math.max(-1,Math.min(n,1))
 const rad=x=>Math.atan2(Math.sin(x),Math.cos(x))
 const rnd=(x,n=2)=>Number(x.toFixed(n))
 const cm=n=>rnd(100*n)
 const vec=v=>v.toArray().map(x=>rnd(x,5))
 const frames=[]
 const previous=new Map(),actors=new Map()
 for(const id of ids){
  const anchor=w.actors[id]?.anchor
  if(!anchor)throw Error('Missing actor '+id)
  const joints={}
  anchor.traverse(obj=>{
   if(obj.isBone&&/^(hips|spine|chest|upperChest|head|neck|(left|right)(Shoulder|UpperArm|LowerArm|Hand|UpperLeg|LowerLeg|Foot))$/.test(obj.name))joints[obj.name]=obj
  })
  const actor=id?s.others.find(n=>n.id===id):a
  if(!actor||!joints.hips||!joints.rightHand)throw Error('Missing animated rig '+id)
  actors.set(id,{anchor,joints,actor})
 }
 const V=(x=0,y=0,z=0)=>w.camera.position.clone().set(x,y,z)
 const flex=(a,b,c)=>{
  const u=b.clone().sub(a).normalize(),v=c.clone().sub(b).normalize()
  return rnd(Math.acos(clamp(u.dot(v)))*degrees)
 }
 function measure(label,id){
  const {anchor,joints,actor}=actors.get(id)
  if(!anchor.visible){previous.delete(id);return}
  anchor.updateWorldMatrix(true,true)
  const root=V().setFromMatrixPosition(anchor.matrixWorld)
  const orientation=anchor.getWorldQuaternion(anchor.quaternion.clone()),inverse=orientation.clone().invert()
  const q={},p={},world={}
  for(const [name,bone] of Object.entries(joints)){
   world[name]=V().setFromMatrixPosition(bone.matrixWorld)
   p[name]=world[name].clone().sub(root).applyQuaternion(inverse)
   q[name]=bone.quaternion.clone()
  }
  const old=previous.get(id)
  const gap=name=>cm(p['left'+name].distanceTo(p['right'+name]))
  const width=name=>cm(p['left'+name].x-p['right'+name].x)
  const diff=name=>old?cm(world[name].distanceTo(old.world[name])):null
  const record={id,tick:s.tick,deltaTicks:old?s.tick-old.tick:0,label,phase:id?actor.intent?.reason:actor.climb?
    actor.climb.kind+'.'+actor.climb.phase:s.trip?(s.trip.enter?'boarding':'exit'):s.ride?'riding':
    actor.seat?'seated':actor.prepare?'prepare':!actor.grounded?'air':actor.landing?'land':label,
   progress:rnd(actor.climb?actor.vault:s.trip?.progress??0,4),scale:rnd(anchor.scale.x,4),
   speed:rnd(actor.speed),wave:rnd(actor.wave,4),kick:rnd(actor.kick,4),grounded:actor.grounded,crouch:rnd(actor.crouch),position:vec(root),hips:vec(world.hips),
   knees:gap('LowerLeg'),feet:gap('Foot'),hands:gap('Hand'),elbows:gap('LowerArm'),
   kneeWidth:width('LowerLeg'),footWidth:width('Foot'),handWidth:width('Hand'),
   hipWidth:width('UpperLeg'),shoulderWidth:width('UpperArm'),
   lean:rnd(degrees*Math.atan2(p.upperChest.z-p.hips.z,p.upperChest.y-p.hips.y)),
   rootTurn:old?rnd(orientation.angleTo(old.orientation)*degrees):null,
   step:diff('hips'),rotation:0,joint:null,changes:{},legs:[]}
  if(old){
   for(const [name,t] of Object.entries(q)){
    const angle=rnd(degrees*t.angleTo(old.q[name]))
    if(angle>25)record.changes[name]=angle
    if(angle>record.rotation){record.rotation=angle;record.joint=name}
   }
  }
  for(const [i,side] of ['left','right'].entries()){
   const sign=i?-1:1
   const hip=p[side+'UpperLeg'],knee=p[side+'LowerLeg'],foot=p[side+'Foot']
   const shoulder=p[side+'UpperArm'],elbow=p[side+'LowerArm'],hand=p[side+'Hand']
   const thigh=knee.clone().sub(hip),chord=foot.clone().sub(hip).normalize()
   const pole=thigh.clone().addScaledVector(chord,-thigh.dot(chord))
   // Local +X is anatomical left. Positive angles on either leg indicate
   // outward rotation. At full extension the knee direction is undefined.
   const kneeFlex=flex(hip,knee,foot)
   const bearing=kneeFlex>=12&&Math.hypot(pole.x,pole.z)>.022?rnd(sign*Math.atan2(pole.x,pole.z)*degrees):null
   const last=old?.legs[i].bearing
   const forward=V(0,0,1).applyQuaternion(joints[side+'Foot'].getWorldQuaternion(orientation.clone())).applyQuaternion(inverse)
   const anklePitch=rnd(Math.atan2(forward.y,Math.hypot(forward.z,forward.x))*degrees)
   record.legs.push({side,kneeFlex,bearing,abduction:rnd(sign*Math.atan2(thigh.x,Math.hypot(thigh.y,thigh.z))*degrees),
    anklePitch,footYaw:Math.abs(forward.y)<.94?rnd(sign*Math.atan2(forward.x,forward.z)*degrees):null,
    bendStep:last==null||bearing==null?null:rnd(Math.abs(rad((bearing-last)/degrees))*degrees),
    elbowFlex:flex(shoulder,elbow,hand),handStep:diff(side+'Hand'),footStep:diff(side+'Foot'),
    knee:vec(knee),ankle:vec(foot),hand:vec(hand)})
  }
  previous.set(id,{tick:s.tick,orientation,world,q,legs:record.legs})
  frames.push(record)
 }
 function tick(label,move=0,yaw=west,run=false,actions=[],left=0,brake=false){
  s.step({move,left,yaw,run,actions,brake})
  if(label){
   w.draw(1/60)
   for(const id of ids)measure(label,id)
  }
 }
 const block=(label,count,move=0,yaw=west,run=false,actions=[],left=0,brake=false)=>{
  for(let i=0;i<count;i++)tick(label,move,yaw,run,i?[]:actions,left,brake)
 }
 const start=s.tick
 const collect=()=>({route,live,start,end:s.tick,practice:s.practice!==false,events:s.events.filter(e=>e.who===0&&e.tick>=start),
  url:location.href,modules:performance.getEntriesByType('resource').map(r=>new URL(r.name).pathname)
   .filter(p=>/movement|\.m?js$/.test(p)).slice(-20),frames})
 if(live){
  let last=0,raf=0
  const reader={label:'idle',end:()=>{cancelAnimationFrame(raf);return collect()}}
  window.anatomySample=reader
  const sample=()=>{
   if(s.tick!==last){
    for(const id of ids)measure(reader.label,id)
    last=s.tick
   }
   raf=requestAnimationFrame(sample)
  }
  sample()
  return start
 }
 const until=(label,condition,move=0,yaw=west,run=false,limit=300)=>{
  for(let i=0;!condition();i++){
   if(i>=limit)throw Error(route+'/'+label+' stalled at tick '+s.tick+' '+JSON.stringify(a.point())+' '+(a.climb?.phase||''))
   tick(label,move,yaw,run)
  }
 }
 if(['rail','ledge','drop','vault','mount','taishan','release','step'].includes(route)){
  const ridge=route==='taishan'||route==='release'
  const tall=ridge||route==='ledge'||route==='drop'
  const drop=route==='drop'||route==='release'
  const stand=route==='step'||route==='mount'
  const yaw=ridge?4.687678:route==='step'?3.147538:north
  // Start turning before the obstacle to account for sideways momentum.
  if(ridge){
   until('approach',()=>a.x<=952.52,1,yaw)
   block('approach',10,1,yaw)
  }else if(route==='step'){
   block('approach',15,0,yaw)
  }else if(route==='rail'){
   until('',()=>a.x>=777.42,1,-west,true,450)
   until('',()=>a.z<=549.51,1,north,false,620)
  }else{
   until('',()=>a.x<=(tall?765.14:761.79),1,west,true,450)
   until('',()=>a.z<=(tall?552.55:552.32),1,north,false,620)
  }
  if(!ridge&&route!=='step')block('approach',18,1,north)
  if(stand){
   until('stop',()=>a.speed<.025,0,yaw)
   block('stop',22,0,yaw)
  }
  tick('launch',stand?0:1,yaw,false,['jump'])
  until('launch',()=>a.climb,0,yaw,false,60)
  if(tall){
   until('reach',()=>a.climb?.phase==='hang',0,yaw)
   block('hang',44,0,yaw)
   tick(drop?'drop':'pull',0,yaw,false,[drop?'low':'jump'])
  }
  until(route,()=>!a.climb&&a.grounded&&!a.landing,0,yaw)
  block('settle',24,0,yaw)
 }else if(route==='ground'){
  block('idle',18)
  const walk=a.x-2.6
  until('walk',()=>a.x<=walk,1)
  const runTo=a.x-6.5
  until('run',()=>a.x<=runTo,1,west,true)
  until('brake',()=>a.speed<.025)
  block('brake',12)
  tick('crouch',0,west,false,['low'])
  until('crouch',()=>a.low&&a.crouch>=.995)
  const sneak=a.x-1.42
  until('sneak',()=>a.x<=sneak,1)
  until('sneak',()=>a.speed<.025)
  tick('stand',0,west,false,['low'])
  until('stand',()=>!a.low&&a.crouch<=.005)
  block('stand',12)
  tick('jump',0,west,false,['jump'])
  until('jump',()=>!a.grounded)
  until('jump',()=>a.grounded&&!a.landing)
  for(const action of (s.practice===false?['wave']:['wave','kick'])){
   block('settle',12)
   tick(action,0,west,false,[action])
   until(action,()=>a[action]>0)
   until(action,()=>!a[action])
  }
  block('settle',12)
 }else if(route==='doors'||route==='rear'){
  block('wait',13)
  tick('entry',0,west,false,[route==='rear'?'rear':'use'])
  until('entry',()=>s.ride&&!s.trip,0,west,false,560)
  block('sit',30)
  tick('exit',0,west,false,['use'])
  until('exit',()=>!s.onBoard,0,west,false,560)
  block('settle',24)
 }else if(route==='custom'){
  for(const r of script)block(r.label||'custom',r.frames,r.move,r.yaw,r.run,r.actions,r.left,r.brake)
 }else throw Error('Unknown route '+route)
 return collect()
}

// Host-rendered counterpart. Observe rAF without calling game.step(), draw()
// or advancing the QA clock. Use keyboard events and real canvas drags only.
async function browserRun(page,route){
 const begin=await page.evaluate(run,{route,ids,script:null,live:true})
 const wait=(test,limit=12)=>page.waitForFunction(test,null,{timeout:limit*1000})
 const ticks=async n=>page.waitForFunction(t=>wushanNext.game().tick>=t,
  await page.evaluate(()=>wushanNext.game().tick)+n,{timeout:12000})
 const west=async metres=>page.waitForFunction(x=>wushanNext.game().p.x<=x,
  await page.evaluate(()=>wushanNext.game().p.x)-metres,{timeout:15000})
 const label=value=>page.evaluate(value=>window.anatomySample.label=value,value)
 const heading=async angle=>{
  const current=await page.evaluate(()=>wushanNext.input.yaw)
  const dx=Math.atan2(Math.sin(current-angle),Math.cos(current-angle))/.0051
  await page.mouse.move(480,257)
  await page.mouse.down()
  await page.mouse.move(480+dx,257)
  await page.mouse.up()
  await page.mouse.move(-2,-2)
  const yaw=await page.evaluate(()=>wushanNext.input.yaw)
  assert(Math.abs(Math.atan2(Math.sin(yaw-angle),Math.cos(yaw-angle)))<.08,'Camera drag did not take effect')
 }
 const k=page.keyboard
 await ticks(9)
 if(['rail','ledge','drop','vault','mount','taishan','release','step'].includes(route)){
  const ridge=route==='taishan'||route==='release'
  const tall=ridge||route==='ledge'||route==='drop'
  const drop=route==='drop'||route==='release'
  const rail=route==='rail'
  await label('approach')
  if(ridge){
   await k.down('w')
   await wait(()=>wushanNext.game().p.x<=952.52)
   await ticks(10)
  }else if(route==='step')await ticks(15)
  else{
   await heading(rail?Math.PI/2:-Math.PI/2)
   await k.down('Shift')
   await k.down('w')
   if(rail)await wait(()=>wushanNext.game().p.x>=777.42)
   else await page.waitForFunction(x=>wushanNext.game().p.x<=x,tall?765.37:762.02,{timeout:16500})
   await k.up('Shift')
   await heading(Math.PI)
   await page.waitForFunction(z=>wushanNext.game().p.z<=z,rail?549.06:tall?552.55:552.32,{timeout:21500})
   if(!rail)await ticks(16)
   if(route==='mount'){await k.up('w');await wait(()=>wushanNext.game().p.speed<.025);await ticks(22)}
  }
  await label('launch')
  await k.press('Space')
  await wait(()=>!!wushanNext.game().p.climb,3)
  await k.up('w')
  if(tall){
   await wait(()=>wushanNext.game().p.climb?.phase==='hang',3)
   await ticks(44)
   await label(drop?'drop':'pull')
   await k.press(drop?'c':'Space')
  }
  await wait(()=>{const a=wushanNext.game().p;return !a.climb&&a.grounded&&!a.landing})
  await ticks(24)
 }else if(['doors','rear'].includes(route)){
  await label('entry')
  await k.press(route==='rear'?'f':'e')
  await wait(()=>{const s=wushanNext.game();return s.ride&&!s.trip})
  await ticks(30)
  await label('exit')
  await k.press('e')
  await wait(()=>!wushanNext.game().onBoard)
  await ticks(12)
 }else if(route==='ground'){
  await heading(-Math.PI/2)
  await label('walk');await k.down('w');await west(2.6)
  await label('run');await k.down('Shift');await west(6.5)
  await label('brake');await k.up('w');await k.up('Shift')
  await wait(()=>wushanNext.game().p.speed<.025)
  await ticks(12)
  await label('crouch');await k.press('c')
  await wait(()=>wushanNext.game().p.crouch>=.995)
  await label('sneak');await k.down('w');await west(1.42)
  await k.up('w');await wait(()=>wushanNext.game().p.speed<.025)
  await label('stand');await k.press('c')
  await wait(()=>wushanNext.game().p.crouch<=.005)
  await ticks(12)
  await label('jump');await k.press('Space')
  await wait(()=>!wushanNext.game().p.grounded)
  await wait(()=>{const a=wushanNext.game().p;return a.grounded&&!a.landing})
  const gestures=[['wave','h']]
  if(await page.evaluate(()=>wushanNext.game().practice!==false))gestures.push(['kick','q'])
  for(const [labelName,key] of gestures){
   await label('settle');await ticks(12)
   await label(labelName);await k.press(key)
   await page.waitForFunction(m=>wushanNext.game().p[m]>0,labelName,{timeout:5500})
   await page.waitForFunction(m=>!wushanNext.game().p[m],labelName,{timeout:8500})
  }
  await label('settle');await ticks(12)
 }else throw Error('Unsupported live route '+route)
 const data=await page.evaluate(()=>window.anatomySample.end())
 assert.equal(data.start,begin)
 return data
}

const round=x=>Number(x.toFixed(2))
const extent=(rows,k)=>{
 const v=rows.map(r=>r[k]).filter(Number.isFinite)
 if(!v.length)return null
 let mean=v.reduce((a,b)=>a+b,0)/v.length
 if(k==='bearing'||k==='footYaw'){
  const angleSum=f=>v.reduce((sum,x)=>sum+f(x*Math.PI/180),0)
  mean=Math.atan2(angleSum(Math.sin),angleSum(Math.cos))*180/Math.PI
 }
 return [Math.min(...v),round(mean),Math.max(...v)]
}
function summarize(data){
 const results=[],flags=[]
 const unique=(rows,key)=>[...new Set(rows.map(f=>f[key]))]
 for(const id of unique(data.frames,'id')){
  const frames=data.frames.filter(f=>f.id===id)
  for(const phase of unique(frames,'phase')){
   const rows=frames.filter(f=>f.phase===phase)
   const peak=rows.reduce((a,b)=>a.rotation>b.rotation?a:b)
   const adjacent=rows.filter(r=>r.deltaTicks===1)
   const one=adjacent.reduce((a,b)=>a&&a.rotation>b.rotation?a:b,null)
   const ratio=rows.map(r=>({kneeToHip:r.kneeWidth/r.hipWidth,kneeToFeet:r.footWidth>2?r.kneeWidth/r.footWidth:null}))
   const side=i=>rows.map(r=>r.legs[i])
   const grouped=k=>[extent(side(0),k),extent(side(1),k)]
   const overview={id,phase,samples:rows.length,from:rows[0].tick,to:rows.at(-1).tick,scale:peak.scale,
    kneeWidth:extent(rows,'kneeWidth'),footWidth:extent(rows,'footWidth'),handWidth:extent(rows,'handWidth'),
    knees:extent(rows,'knees'),feet:extent(rows,'feet'),hands:extent(rows,'hands'),
    hipWidth:extent(rows,'hipWidth'),shoulderWidth:extent(rows,'shoulderWidth'),
    kneeFlex:grouped('kneeFlex'),kneeBearing:grouped('bearing'),thighOut:grouped('abduction'),
    footYaw:grouped('footYaw'),anklePitch:grouped('anklePitch'),elbowFlex:grouped('elbowFlex'),
    lateralRatios:{kneeToHip:extent(ratio,'kneeToHip'),kneeToFeet:extent(ratio,'kneeToFeet')},
    handTravel:grouped('handStep'),footTravel:grouped('footStep'),pelvisTravel:extent(rows,'step'),
    adjacentCount:adjacent.length,singleTickPeak:one?{tick:one.tick,angle:one.rotation,bone:one.joint}:null,
    rootTurn:extent(rows,'rootTurn'),peak:{tick:peak.tick,ticks:peak.deltaTicks,angle:peak.rotation,bone:peak.joint}}
   results.push(overview)
   if(!id)console.log(phase,rows.length,'width cm',...['kneeWidth','footWidth','handWidth'].map(k=>overview[k][1]),
    'flex',...overview.kneeFlex.map(v=>v?.[1]??'-'),'bearing',...overview.kneeBearing.map(v=>v?.[1]??'-'),
    'peak',peak.rotation,peak.joint,peak.tick)
  }
  for(const f of frames){
   const mark=[]
   // These are review cues, not biological limits. The kick and step-over
   // intentionally have larger angular excursions than walking.
   if(f.deltaTicks>1&&f.rotation>40)mark.push('spans '+f.deltaTicks+' simulation ticks')
   if(f.rotation>40)mark.push(f.joint+' '+f.rotation+'°')
   if(f.deltaTicks===1&&f.legs.some(l=>l.handStep>28||l.footStep>29))mark.push('limb jump')
   if(f.rootTurn>35)mark.push('anchor '+f.rootTurn+'°')
   if(f.phase==='ledge.hang'&&f.kneeWidth>2*f.footWidth&&f.kneeWidth>3*f.hipWidth)mark.push('wide hang')
   for(const limb of f.legs)if(limb.bendStep>45)mark.push(limb.side+' bend '+limb.bendStep+'°')
   if(mark.length)flags.push({id,tick:f.tick,ticks:f.deltaTicks,phase:f.phase,mark})
  }
 }
 const rows=data.frames.filter(f=>!f.id)
 const cadence={samples:rows.length,adjacent:rows.filter(f=>f.deltaTicks===1).length,
  largestGap:Math.max(0,...rows.map(f=>f.deltaTicks)),simulationTicks:data.end-data.start}
 return {route:data.route,practice:data.practice,modules:data.modules,events:data.events,cadence,results,flags}
}

const b=await launch()
const report={live,url:url.href,chrome:b.version(),script,units:'Centimetres except position triples (m), speed (m/s), rotation (degrees). Left then right. Each range is min / mean / max, circular for knee bearing and foot yaw. Positive knee bearing is outward. Undefined near extension. Simulation 60 Hz. LIVE counts changed simulation ticks visible to requestAnimationFrame. Multiple ticks can pass between samples.',routes:[],errors}
console.log(out)
try{
 for(const route of routes){
  const page=await b.newPage({viewport:{width:960,height:540}})
  try{
   page.on('pageerror',e=>errors.push(e.message))
   page.on('response',r=>{if(r.status()>=400)errors.push(r.url()+' '+r.status())})
   await page.goto(url.href)
   await page.mouse.move(-2,-2)
   await page.waitForFunction(()=>!!window.wushanNext?.actors?.length,null,{timeout:26000})
   // These fixtures are public shared positions on unmodified campus
   // geometry. Relocate before sampling, then walk and jump normally.
   const start={
    taishan:[953.76946,-7.56,701.3875,4.687678],
    release:[953.76946,-7.56,701.3875,4.687678],
    step:[794.41225,1.94633,546.43892,3.147538],
   }[route]
   if(start){
    await page.waitForFunction(()=>!!window.wushan?.command)
    await page.evaluate(([x,y,z,yaw])=>wushan.command({type:'visit',p:[x,y,z],yaw:yaw-Math.PI}),start)
    await page.waitForFunction(x=>Math.abs(wushanNext.game().p.x-x)<.06&&wushanNext.game().tick>8,start[0])
   }
   const data=live?await browserRun(page,route):await page.evaluate(run,{route,ids,script})
   writeFileSync(join(out,route+'.json'),JSON.stringify(data))
   const summary=summarize(data)
   report.routes.push(summary)
   const module=data.modules.find(p=>/\/engine\.[a-f0-9]+\.m?js$/.test(p))
   console.log(route,module,data.events.map(e=>e.name),summary.flags.length,'flags')
   if(module&&report.module&&report.module!==module)errors.push('Build changed during '+route+' '+module)
   if(module)report.module??=module
   const expected={taishan:'ledge.done',release:'ledge.drop',step:'mount.done',rail:'vault.done',ledge:'ledge.done',vault:'vault.done',mount:'mount.done',drop:'ledge.drop'}[route]
   if(expected&&!data.events.some(e=>e.name===expected))errors.push('Failed to reach '+expected)
   if(['doors','rear'].includes(route)&&!summary.results.some(r=>r.phase==='riding'&&!r.id))errors.push('Not seated on '+route)
   if(['doors','rear'].includes(route)&&!data.events.some(e=>e.name==='car.leave'))errors.push(route+': missing car.leave')
   if(route==='rear'&&!data.events.some(e=>e.name==='rear.enter'))errors.push(route+': missing rear.enter')
   if(route==='ground'){
    for(const e of ['jump','land'])if(!data.events.some(row=>row.name===e))errors.push(route+': missing '+e)
    const player=data.frames.filter(f=>!f.id)
    for(const prop of (data.practice?['crouch','kick','wave']:['crouch','wave']))if(!player.some(f=>f[prop]>.6))errors.push(route+': missing '+prop)
   }
   for(const id of ids)if(!summary.results.some(r=>r.id===id))errors.push(route+': no samples for actor '+id)
  }catch(err){
   const state=await page.evaluate(()=>{
    const s=window.wushanNext?.game(),a=s?.p
    return {where:a?.point(),tick:s?.tick,phase:a?.climb?.phase,events:s?.events.filter(e=>e.who===0).slice(-5)}
   }).catch(()=>null)
   if(live){
    const partial=await page.evaluate(()=>window.anatomySample?.end()).catch(()=>null)
    if(partial)writeFileSync(join(out,route+'-partial.json'),JSON.stringify(partial))
   }
   const failure=route+' '+err.message.split('\n')[0]+' '+JSON.stringify(state)
   console.error(failure)
   errors.push(failure)
  }finally{await page.close()}
 }
 assert.deepEqual(errors,[])
}finally{
 writeFileSync(join(out,'summary.json'),JSON.stringify(report,null,2))
 await b.close()
}
