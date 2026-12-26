// SPDX-License-Identifier: MIT
// Independent, renderer-free profile compiler. Distances are metres. The
// centre of mass is measured from the GLB origin along forward (-Z). Body
// mass is for a complete, unoccupied test article. Rates are estimates.
import {attachments,proxies} from './mounts.mjs'
import {response} from './material.mjs'
const {min,max,abs}=Math
const clamp=(v,l,h)=>min(h,max(l,v))
const families={
  single:{front:.45,traction:.93,accel:3.2,brake:.92,ride:2.2,steer:.57},
  trike:{front:.35,traction:.86,accel:1.9,brake:.81,ride:1.85,steer:.54},
  car:{front:.52,traction:1.02,accel:5.9,brake:1.16,ride:1.5,steer:.55},
  heavy:{front:.41,traction:.85,accel:2.3,brake:.87,ride:1.58,steer:.53},
  cart:{front:.48,traction:.56,accel:1.8,brake:.68,ride:3.3,steer:.64}
}
function check(p){
  const fail=()=>{throw Error('无效载具结构 '+p?.id)}
  if(!p||!Object.hasOwn(families,p.kind)||typeof p.id!=='string'||!/^[a-z0-9_-]+$/i.test(p.id)||typeof p.name!=='string'||!p.name)fail()
  if(![p.width,p.height,p.nose,p.tail,p.speed,p.mass].every(n=>Number.isFinite(n)&&n>0))fail()
  if(!Array.isArray(p.wheels)||p.wheels.length<2||p.wheels.length>4)fail()
  if(p.pivot&&(!Array.isArray(p.pivot)||p.pivot.length!==3||!p.pivot.every(Number.isFinite)))fail()
  if(p.rider!=null&&(p.wheels.length!==2||['seat','grip','foot'].some(key=>{
    const a=p.rider[key]
    return !Array.isArray(a)||a.length!==3||!a.every(Number.isFinite)
  })||p.rider.seat[1]<=p.rider.foot[1]||p.rider.grip[0]<=0||
    p.rider.grip[2]>=p.rider.seat[2]))fail()
  if(p.crossbar!=null&&typeof p.crossbar!=='boolean')fail()
  if(p.wheelSections?.length&&(!Array.isArray(p.wheelSections)||p.wheelSections.length!==p.wheels.length||
     !p.wheelSections.every(section=>Array.isArray(section)&&section.length&&section.every(q=>
       Array.isArray(q)&&q.length===2&&q.every(Number.isFinite)&&q[1]>=0))))fail()
  if(p.deck!==undefined){
    const d=p.deck
    if(!d||p.kind!=='car'||![d.width,d.front,d.back,d.sweep,d.kg].every(Number.isFinite)||
       d.width<.42||d.width>p.width||d.back<=0||d.front>p.nose||d.sweep<0||
       d.front-d.sweep-d.back<.41||d.kg<9||d.kg>32||
       !Array.isArray(d.heights)||d.heights.length!==165||
       d.heights.some(h=>!Number.isFinite(h)||h<.32||h>p.height))fail()
  }
  const names=new Set()
  for(const w of p.wheels){
    if(!Array.isArray(w)||w.length!==5||!w[0]||names.has(w[0])||
        !w.slice(1).every(Number.isFinite)||w[2]<=0||w[4]<=0)fail()
    names.add(w[0])
  }
  if(p.hull&&(!Array.isArray(p.hull)||p.hull.length!==4||!p.hull.every((z,i)=>
    Array.isArray(z)&&z.length===(i%2?11:9)&&z.every(r=>Array.isArray(r)&&r.length===3&&
      r.every(t=>Number.isFinite(t)&&t>=0)&&r[1]<=r[2]))))fail()
}

export function profile(spec){
  check(spec)
  const rules=attachments(spec)
  const {kind,mass,width,height,nose,tail,wheels,speed}=spec
  const count=wheels.length
  const config=families[kind]
  const single=count===2
  if(spec.crash)for(let j=0;j<3;j++)response({...spec,single},j)
  const frontCount=count===4?2:1,rearCount=count-frontCount
  const forward=-wheels[0][3],aft=-wheels.at(-1)[3],base=forward-aft
  if(base<.32||wheels.some((w,i)=>abs(-w[3]-(i<frontCount?forward:aft))>.008))
    throw Error('轮组必须按前后两轴排序 '+spec.id)
  const tyre=[wheels[0][2],wheels.at(-1)[2]]
  const track=[2*abs(wheels[0][1]),2*abs(wheels.at(-1)[1])]
  const length=nose+tail
  const scale=clamp(base/2.85,.22,1.6)
  const cart=kind==='cart'
  const h=clamp(height*(single?.339:cart?.45:.371),.154,.92)
  const front=config.front
  const wheelMass=mass*(cart?.039:single?.066:count===3?.042:.029)
  const weight=(mass/count-wheelMass)
  const spring=(2*Math.PI*config.ride)**2*weight
  const rubber=spring*(cart?7:single?8:9.2)
  const area=width*2*height
  const limitF=clamp(length*(single?.244:count===3?.175:.145),.125,.965)
  return {
    ...spec, attachments:rules, fittings:proxies(rules),
    generic:true, single, count, frontCount, rearCount, crossbar:spec.crossbar??kind==='car',
    base,front,track,tyre,scale,h,origin:forward-base*(1-front),
    wheelMass,spring,damper:.79*Math.sqrt(spring*weight),bar:single?0:spring*.39,rubber,
    contactDamping:.37*Math.sqrt(rubber*wheelMass),
    yawI:mass*(length*length+4*width*width)*.057,
    pitchI:mass*(length*length+height*height)*.065,
    rollI:mass*(4*width*width+height*height)*(single?.136:.075),
    travel:min(.155,.287*min(...tyre)),droop:min(.125,.19*min(...tyre)),
    mu:config.traction,peak:.124,angle:.149,steering:config.steer,
    torque:config.accel*mass*tyre[1],power:mass*config.accel*speed*.56,
    driveLimit:speed,brake:config.brake,drag:area*(count<4?.30:.146),lift:0,
    range:max(3.45,Math.hypot(width,max(nose,tail))+abs(forward-base*(1-front))+.34),
    floor:min(.24,min(...tyre)*(single?.42:cart?1:.51)),
    bodyWidth:width*(single?.43:.83),roof:height*.94,
    limit:[limitF,min(width*.41,.38),.83*limitF,min(width*.41,.38)],
    // Retain a large enough yield stroke on a short lightweight frame.
    depthScale:clamp(length/4.3,.39,1.25),
    failure:single?.019:count===3?.034:cart?.012:.051,
    // Treat handles and lamp stacks as light terminal structures.
    reserve:single||cart?.71:count===3?.88:1
  }
}

// Approximate body shape for a new vehicle without a scanned mesh. The
// declared wheel positions and bounds are sufficient to run it headlessly.
export function envelope(p,index,t){
  const side=!!(index&1)
  if(p.hull)return p.hull[index][Math.round((t+1)*(side?5:4))]
  const end=side?p.width:index===0?p.nose:p.tail
  return [end*(1-(side?.15:.092)*t*t),p.floor,min(p.height*.73,1.15)]
}

// Select the actual wheel for a patch, even on single-track vehicles
// or the central fork of a trike.
export function hubIndex(p,x,z){
  if(!p.generic)return 2*(z>0)+(x>0)
  const rear=z>p.base*(p.front-.5)-p.origin
  const start=rear?p.frontCount:0,n=rear?p.rearCount:p.frontCount
  return start+Number(n>1&&x>0)
}
