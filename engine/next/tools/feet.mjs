// SPDX-License-Identifier: MIT
// Run in engine/: node --import tsx next/tools/feet.mjs [idle walk sprint crouch] [--json | --frames]
// Tick 1 is the first input. --frames includes transitions and every measured contact.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {Group,Vector3} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {fixture} from '../tests/fixture.ts'
import {additions} from '../src/court.ts'
import {Game,blank} from '../src/sim.ts'
import {off,clamp} from '../src/ground.ts'
import {step as dt} from '../src/drive.ts'
import {decodeClips,performer} from '../src/performance.ts'

const args=process.argv.slice(2),all=['idle','walk','sprint','crouch']
const modes=args.filter(a=>all.includes(a))
for(const a of args)assert(all.includes(a)||['--json','--frames'].includes(a),'unknown option '+a)
const frames=240,settle=30,contact=12,patch=4
const sides=['L','R']
const round=(x,n=1)=>+x.toFixed(n)
const high=(a,f)=>a.reduce((p,x)=>!p||f(x)>f(p)?x:p,null)
const stats=(a,precision=1)=>{
  const sorted=a.slice().sort((x,y)=>x-y)
  return sorted.length?Object.fromEntries([['min',0],['median',.5],['p95',.95],['max',1]]
    .map(([k,p])=>[k,round(sorted[Math.max(0,Math.ceil(p*sorted.length)-1)],precision)])):null
}
// Node only needs the rig and geometry. Leave skinning and morph targets intact.
globalThis.self=globalThis
globalThis.createImageBitmap=async()=>({width:1,height:1,data:new Uint8ClampedArray(4),close(){}})
const load=name=>readFileSync('local/v15/rebind/'+name)
const glb=load('ning.glb')
const bank=decodeClips(JSON.parse(gunzipSync(load('motions.bin'))))

// Rest-pose +X is anatomical left. Use the entire boot down from the ankle
// collar, not the animation's virtual contact points. The rear and front
// thirds are diagnostic bands. The midsole also counts for contact.
function shoe(body,side){
  const pos=body.geometry.attributes.position,ids=[]
  for(let i=0;i<pos.count;i++)if(pos.getY(i)<.13&&pos.getX(i)*(side?-1:1)>0)ids.push(i)
  assert(ids.length>100,'shoe missing')
  const z=ids.map(i=>pos.getZ(i)),lo=Math.min(...z),hi=Math.max(...z)
  const band=z.map(v=>v<lo+(hi-lo)/3?'heel':v>hi-(hi-lo)/3?'toe':'mid')
  const point=new Vector3()
  let prev=new Float64Array(ids.length*3),now=prev.slice(),last=Infinity
  return {count:ids.length,read(g,a){
    let heel=Infinity,toe=Infinity,min=Infinity
    for(let i=0;i<ids.length;i++){
      body.getVertexPosition(ids[i],point).applyMatrix4(body.matrixWorld)
      const {x,y,z}=point,gap=1000*(y-g.floor(x,z,a.y+.22,1))
      now[i*3]=x;now[i*3+1]=gap;now[i*3+2]=z
      min=Math.min(gap,min)
      if(band[i]==='heel')heel=Math.min(gap,heel)
      if(band[i]==='toe')toe=Math.min(gap,toe)
    }
    assert([min,heel,toe].every(Number.isFinite),'no floor below shoe')
    // Use the same material points in BOTH frames. A heel lifting off and
    // a toe taking over can move the minimum by 20 cm with zero slip.
    let dx=0,dz=0,count=0
    if(min<=contact&&last<=contact){
      for(let k=0;k<now.length;k+=3){
        if(now[k+1]>Math.min(contact,min+patch)||prev[k+1]>Math.min(contact,last+patch))continue
        dx+=now[k]-prev[k];dz+=now[k+2]-prev[k+2];count++
      }
    }
    const tmp=prev;prev=now;now=tmp;last=min
    const slip=count?{dx:dx*1000/count,dz:dz*1000/count,length:Math.hypot(dx,dz)*1000/count,count}:null
    return {min,heel,toe,pin:a.stride.feet[side].locked,slip}
  }}
}

async function sample(mode){
  const {scene}=await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset,glb.byteOffset+glb.byteLength),'')
  const pose=performer(scene,bank),anchor=new Group()
  anchor.add(scene)
  const body=scene.getObjectByName('Body')
  assert(body?.isSkinnedMesh)
  const shoes=[shoe(body,0),shoe(body,1)]
  const g=await fixture(additions)
  try{
    const s=new Game(g),a=s.p
    a.yaw=-Math.PI/2
    const input={...blank(),yaw:a.yaw,move:+(mode!=='idle'),run:mode==='sprint'}
    const rows=[]
    for(let t=1;t<=frames;t++){
      input.actions=mode==='crouch'&&t===1?['low']:[]
      s.step(input)
      assert(a.grounded&&!a.seat&&!s.onBoard&&!a.climb&&!a.kick,'route interrupted at '+s.tick)
      // Match main.updateActor for an unseated, grounded player. Passing
      // stride AND its sole callback is essential for the runtime stance IK.
      anchor.position.set(a.x,a.y,a.z)
      anchor.rotation.set(0,a.yaw,0,'YXZ')
      const feet=[.096,-.096].map(x=>{
        const q=off(a,a.yaw,x,.06)
        return clamp(g.floor(q.x,q.z,a.y+.22,1)-a.y,-.15,.17)
      })
      pose({time:s.time,dt,shape:a.id,grounded:a.grounded,prepare:a.prepare,
        speed:a.speed,travel:a.travel,turn:a.turn,crouch:a.crouch,landing:a.landing,
        air:a.air,vy:a.vy,vault:a.vault,sit:a.sit,driving:false,passenger:false,rear:false,
        side:s.side,steer:s.car.steer,kick:a.kick,carry:a.carry,wave:a.wave,look:a.look,
        feet,gait:a.stride,sole:(i,x,z)=>a.stride.solve(a,g,i,x,z,anchor.scale.x),tail:1})
      anchor.updateMatrixWorld(true)
      const [L,R]=shoes.map(b=>b.read(g,a))
      rows.push({tick:s.tick,x:a.x,y:a.y,z:a.z,speed:a.speed,phase:a.stride.phase,
        L,R,gap:Math.min(L.min,R.min),flight:mode==='sprint'&&!L.pin&&!R.pin})
    }
    return {mode,vertices:shoes.map(b=>b.count),rows}
  }finally{g.world.free()}
}

function evidence(row){
  if(!row)return null
  const f=foot=>({pin:foot.pin,min:round(foot.min),heel:round(foot.heel),toe:round(foot.toe),
    step:foot.slip?round(foot.slip.length):null,patch:foot.slip?.count??0,
    ...(foot.slip?{dx:round(foot.slip.dx),dz:round(foot.slip.dz)}:{})})
  return {tick:row.tick,phase:round(row.phase,4),x:round(row.x,3),y:round(row.y,3),z:round(row.z,3),
    speed:round(row.speed,3),flight:row.flight,gap:round(row.gap),L:f(row.L),R:f(row.R)}
}
// One interval per contiguous contact on one side. Never join two separate
// patches across a missing sample. A single-frame touch has no velocity.
function bouts(rows,side,pinned=false){
  const result=[]
  let active,dx,dz
  for(const r of rows){
    const foot=r[side]
    if(pinned?!foot.pin:foot.min>contact){active=null;continue}
    if(!active){
      dx=dz=0
      active={side,start:r.tick,end:r.tick,pairs:0,clearFrames:0,path:0,net:0,peak:0,peakTick:null}
      result.push(active)
    }else if(foot.slip){
      const p=foot.slip
      active.pairs++
      dx+=p.dx;dz+=p.dz
      active.path+=p.length
      active.net=Math.hypot(dx,dz)
      if(p.length>active.peak){active.peak=p.length;active.peakTick=r.tick}
    }
    if(foot.min>contact)active.clearFrames++
    active.end=r.tick
  }
  return result.map(b=>({...b,path:round(b.path),net:round(b.net),peak:round(b.peak)}))
}
function summarize({mode,vertices,rows}){
  const steady=rows.slice(settle)
  const stance=steady.filter(r=>!r.flight)
  const pins=steady.flatMap(r=>sides.filter(side=>r[side].pin).map(side=>({r,side,gap:r[side].min})))
  const slip=steady.slice(1).flatMap((r,i)=>sides.filter(side=>r[side].slip)
    .map(side=>({r,side,pinned:r[side].pin&&steady[i][side].pin,d:r[side].slip.length})))
  const worstPin=high(pins,v=>v.gap)
  const worstStep=high(slip,v=>v.d)
  const worstPinned=high(slip.filter(p=>p.pinned),v=>v.d)
  const byTime=(a,b)=>a.start-b.start
  const cycles=sides.flatMap(side=>bouts(steady,side)).sort(byTime)
  const locked=sides.flatMap(side=>bouts(steady,side,true)).sort(byTime)
  const whole=c=>c.start>steady[0].tick&&c.end<frames&&c.pairs
  const complete=cycles.filter(whole)
  const worstCycle=high(complete.length?complete:cycles,c=>c.path)
  const support=Object.fromEntries(sides.map(side=>{
    const foot=steady.filter(r=>mode==='idle'||r[side].pin)
    return [side,{samples:foot.length,above12:foot.filter(r=>r[side].min>contact).length,
      ...Object.fromEntries(['min','heel','toe'].map(k=>[k,stats(foot.map(r=>r[side][k]))])),
      worst:evidence(high(foot,r=>r[side].min))}]
  }))
  return {mode,vertices,speed:stats(steady.map(r=>r.speed),3),stanceFrames:stance.length,support,
    flightFrames:steady.length-stance.length,lowestSole:stats(stance.map(r=>r.gap)),
    bothAbove12:stance.filter(r=>r.gap>contact).length,bothAbove30:stance.filter(r=>r.gap>30).length,
    pinnedAbove12:pins.filter(p=>p.gap>contact).length,pinnedTotal:pins.length,
    slidePerTick:stats(slip.map(p=>p.d)),pinnedSlidePerTick:stats(slip.filter(p=>p.pinned).map(p=>p.d)),
    completeCyclePath:stats(complete.map(c=>c.path)),worstCycle,cycles,
    lockedCyclePath:stats(locked.filter(whole).map(c=>c.path)),locked,
    worst:{hover:evidence(high(stance,r=>r.gap)),penetration:evidence(high(steady,r=>-r.gap)),
      flight:evidence(high(steady.filter(r=>r.flight),r=>r.gap)),
      start:evidence(high(rows.slice(0,settle),r=>r.gap)),
      pin:worstPin&&{side:worstPin.side,...evidence(worstPin.r)},
      slide:worstStep&&{side:worstStep.side,...evidence(worstStep.r)},
      pinnedSlide:worstPinned&&{side:worstPinned.side,...evidence(worstPinned.r)}},
    ...(args.includes('--frames')?{frames:rows.map(evidence)}:{})}
}
const runs=[]
for(const mode of modes.length?modes:all)runs.push(summarize(await sample(mode)))
if(args.includes('--frames')||args.includes('--json')){
  console.log(JSON.stringify({units:'mm for clearances and slide, m for XYZ, m/s for speed',
    dt,frames,settle,contact,patch,runs}))
}else{
  console.log('60 Hz, ticks '+(settle+1)+'–'+frames+' steady. Gaps/slip in mm. Feet = min/heel/toe, * = stride pinned.')
  for(const r of runs){
    const c=r.worstCycle
    console.log('\n'+r.mode+' '+r.speed.median+' m/s, lowest sole min/p95/max '+[r.lowestSole.min,r.lowestSole.p95,r.lowestSole.max].join('/')+
      ', both >12/30 '+r.bothAbove12+'/'+r.bothAbove30+' of '+r.stanceFrames+' support frames, sprint flight '+r.flightFrames+
      ', pins >12 '+r.pinnedAbove12+'/'+r.pinnedTotal)
    console.log('slide p95/tick '+r.slidePerTick?.p95+', pinned '+(r.pinnedSlidePerTick?.p95??'-')+
      ', median per complete contact '+(r.completeCyclePath?.median??'-')+', pinned '+(r.lockedCyclePath?.median??'-')+
      (c?', worst '+c.side+' '+c.start+'–'+c.end+' path '+c.path+', net '+c.net+', peak '+c.peak+' at '+c.peakTick:''))
    for(const side of sides){
      const foot=r.support[side]
      if(foot.samples)console.log('  '+side+' support >12 '+foot.above12+'/'+foot.samples+', worst '+foot.min.max+' at #'+foot.worst.tick+
        ', median min/heel/toe '+[foot.min.median,foot.heel.median,foot.toe.median].join('/'))
    }
    for(const [key,v] of Object.entries(r.worst)){
      if(!v)continue
      const shoe=side=>side+(v[side].pin?'*':' ')+[v[side].min,v[side].heel,v[side].toe].join('/')
      console.log('  '+key+' #'+v.tick+' phase '+v.phase+' '+shoe('L')+' '+shoe('R')+
        (v.side?' '+v.side:'')+(/slide/i.test(key)?' moved '+v[v.side].step+' ('+v[v.side].patch+' vertices)':''))
    }
  }
}
