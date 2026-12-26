// SPDX-License-Identifier: MIT
// Two generations of the moving barrier. SI units, with the reference
// mass, CG, inertia, face dimensions and brake delay of each protocol.
// Wheelbase, frame layout and material response are approximations.
import {profile} from './fleet.mjs'

export const trolleyId='mdb-side'
export const originalId='mdb-2017'
export const trolleyIds=[originalId,trolleyId]
const configs=[
  {id:originalId,name:'侧碰台车 · 1,500 kg',nominal:50,delay:.5,mass:1500,axle:.99,
    h:.566,rollI:542,pitchI:2471,yawI:2757,floor:.379,width:.838,top:1.138,depth:.483},
  {id:trolleyId,name:'侧碰台车 · 1,900 kg',nominal:60,delay:.2,mass:1900,axle:1.236,
    h:.651,rollI:581,pitchI:3688,yawI:4049,floor:.35,width:.85,top:.95,depth:.54}
]

// A chamfered shoulder on the original assembly keeps the full-depth
// flat centre strip between the axles. Share the section with the mesh.
export function trolleyDepth(id,x){
  return id===originalId?.483-.302*Math.max(0,(Math.abs(x)-.4)/.438):.54
}
export function installTrolley(cars){
  for(const {id,name,nominal,delay,mass,axle,h,rollI,pitchI,yawI,floor,width,top,depth} of configs){
    if(cars[id]?.trolley)continue
    if(Object.hasOwn(cars,id))throw Error('台车 ID 已占用')
    const wheels=[]
    for(const [end,z] of [['F',-axle],['R',1.5]])for(const s of [-1,1])
      wheels.push(['wheel'+end+(s<0?'L':'R'),s*.716,.323,z,.101])
    const flat=(n,x,lo,hi)=>Array.from({length:n},()=>[x,lo,hi])
    const side=flat(11,.817,.18,.6)
    side[10]=side[9]=[width,floor,top]
    const nose=1.89+depth
    const front=Array.from({length:9},(_,i)=>[1.89+trolleyDepth(id,(i/4-1)*width),floor,top])
    const p=profile({
      id,name,kind:'heavy',mass,speed:32,
      width,height:1.29,nose,tail:1.92,wheels,
      hull:[front,side,flat(9,1.92,.18,.52),side],
      crash:{front:{rate:.64,shear:.51,knee:.48,stroke:1,packing:3.3}}
    })
    p.limit[0]=.438*depth/.54
    Object.assign(p,{trolley:true,nominal,delay,floor,height:top,h,front:1.5/p.base,origin:0,
      rollI,pitchI,yawI,torque:0,power:0,lift:0})
    cars[id]=p
  }
}

export function positionTrolley(car,other,kmh){
  // Reference distance is measured aft of the struck vehicle's front axle.
  const f=car.p.base*(1-car.p.front)
  const reference=Math.min(1.648,Math.max(1.448,.5*car.p.base+.198))
  other.x=car.x-car.p.width-other.p.nose-3.25
  other.s=car.s+f-Math.min(reference,.58*car.p.base)
  other.yaw=Math.PI/2
  other.tow={speed:kmh/3.6,release:other.x+3,step:null}
  other.setSpeed(kmh/3.6)
}

export function driveTrolley(other,input,dt){
  const tow=other.tow
  if(!tow)return input
  if(tow.step===null){
    if(other.x>=tow.release||other.peakImpact>.01)tow.step=other.steps
    else other.setSpeed(tow.speed)
  }
  return tow.step!==null&&(other.steps-tow.step)*dt>=other.p.delay?{brake:1}:undefined
}
