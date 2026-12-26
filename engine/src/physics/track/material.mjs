// SPDX-License-Identifier: MIT
// Dimensionless modifiers of each rail's linear, shear and inertial terms.
// A light crush box yields first. Closely packed material stiffens later,
// once the outer and inner members have already consumed part of the stroke.
// These are family estimates, not measured properties of a named model.
const steel={rate:.41,shear:.69,mass:.68,stroke:1.36,knee:.53,packing:3.8}
const rear={rate:.46,shear:.69,mass:.72,stroke:1.32,knee:.47,packing:3.2}
const flank={rate:.69,shear:.84,mass:.82,stroke:1.13,knee:.56,packing:2.2}
const carbon={rate:.68,shear:.82,mass:.79,stroke:1.22,knee:.52,packing:1.8}
const heavy={rate:.39,shear:.8,mass:.74,stroke:1.19,knee:.55,packing:2.8}
const fork={rate:.71,shear:.64,mass:.68,stroke:1.05,knee:.56,packing:1.58}
const cart={rate:.49,shear:.6,mass:.62,stroke:1.18,knee:.61,packing:1.6}
export function response(p,index){
  const side=index%2===1
  let preset=side?flank:index===2?rear:steel
  if(p.kind==='cart')preset=cart
  else if(p.single||p.kind==='trike')preset=fork
  else if(!side&&p.construction==='composite')preset=carbon
  else if(!side&&p.kind==='heavy')preset=heavy
  const input=p.crash?.[side?'side':index===2?'rear':'front']
  if(!input)return preset
  for(const key of Object.keys(input)){
    const value=input[key]
    if(!Object.hasOwn(preset,key)||!Number.isFinite(value)||value<=0||
        value>(key==='packing'?8:key==='knee'?.9:1.8)||
        (key!=='packing'&&value<.15))throw Error('无效碰撞参数 '+key)
  }
  return {...preset,...input}
}

export function mountTravel(p){
  return p.generic?p.base*(p.single?.158:.132):
    p.construction==='composite'?.245:.369
}
