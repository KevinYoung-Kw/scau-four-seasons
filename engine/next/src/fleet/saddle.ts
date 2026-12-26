// SPDX-License-Identifier: MIT
// Reversible transfers for low decks, stand-up scooters and saddles. One
// normalized clock drives both the root and the moving contact points.
import {Vector3} from 'three'
import {clamp,delta,dist,local,type P} from '../ground'
import {ankleY,seatHipY,type PoseFrame} from '../pose'
import type {Motor} from '../drive'
import type {Person} from '../sim'
import type {Vec} from './schema'

const blend=(a:number,b:number,u:number)=>a+(b-a)*u
const step=(a:number,b:number,x:number)=>{
 const u=clamp((x-a)/(b-a))
 return u*u*(3-2*u)
}
const lerp=(a:P,b:P,u:number):P=>({x:blend(a.x,b.x,u),y:blend(a.y,b.y,u),z:blend(a.z,b.z,u)})
const arch=(u:number)=>4*u*(1-u)
const side=(i:number)=>i===0?1:-1
const pair=<T>(f:(i:number)=>T):[T,T]=>[f(0),f(1)]
export const saddleBank=(t:number)=>step(.48,.81,t)

function setup(c:Motor,index:number,landing:P){
 const m=c.mount!,seat=m.seats[index],hip=seat.hip
 const board=m.kind==='board',passenger=index>0,swing=!!m.pedals||passenger
 const approach=local(c,c.yaw,landing)
 // On a moving dismount the driver's landing may be updated each tick.
 // Select the mounting side in vehicle space, never by world direction.
 const sign=Math.sign(Math.abs(approach.x)>.08?approach.x:seat.exit[0])||1
 const walkX=board?.225:swing?.347:.305
 const walkZ=hip[2]+(board?0:swing?.028:.154)
 return {m,seat,hip,board,passenger,swing,sign,walkX,walkZ}
}

export function saddle(c:Motor,a:Person,t:number,index:number,start:P,landing:P,arrivalAngle:number,reverse:boolean):void{
 const {seat,hip,board,swing,sign,walkX,walkZ}=setup(c,index,landing)
 const on=step(0,.295,t)
 const beside=c.at(sign*walkX,0,walkZ)
 beside.y=landing.y
 // An interrupted approach walks back to its exact starting point. An
 // ordinary dismount ends at the continuously rechecked landing instead.
 const source=reverse?landing:start
 let root=lerp(source,beside,on)
 const cross=step(swing?.472:.383,swing?.793:.761,t)
 const rise=step(swing?.424:.495,board?.77:.748,t)
 const settle=step(.675,.925,t)
 const seated=c.at(hip[0],hip[1]-seatHipY,hip[2])
 const shift=step(.275,.409,t)*(1-cross)
 const forward=swing?.042:board?-.05*sign:.074
 const clearance=swing?.105:board?0:.059
 const lift=step(.432,.685,t)*(1-settle)
 // Unload the stepping leg, raise the pelvis over the cushion, and move
 // back only after the inner shoe is on the deck. A board has no sit phase.
 const intermediate=c.at(hip[0]+sign*(walkX*(1-cross)+.023*shift),
   hip[1]-seatHipY,blend(walkZ,hip[2],swing?cross:settle)+forward*lift)
 const bend=(board?.045:.054)*step(.215,.368,t)*(1-rise)
 let y=blend(landing.y,intermediate.y,rise)-bend+clearance*lift
 if(swing&&t>=.424&&t<.928){
  // Even a pedal parked at bottom dead centre must carry the rider.
  // Limit lift using the measured 348 + 384 mm leg, not the seat height.
  const ankle=foot(c,index,sign===1?0:1)
  const hipPoint={x:intermediate.x+sign*.079*Math.cos(c.yaw),z:intermediate.z-sign*.079*Math.sin(c.yaw)}
  const limit=ankle.y-seatHipY+Math.sqrt(Math.max(0,.726**2-dist(hipPoint,ankle)**2))
  y=Math.min(y,limit)
 }
 const move=step(.206,.35,t)
 root=lerp(root,{...intermediate,y},move)
 root=lerp(root,seated,settle)
 // No more than half a turn on the approach, even across the +/-pi seam.
 const direction=Math.atan2(beside.x-source.x,beside.z-source.z)
 const walk=arrivalAngle+(!reverse&&dist(source,beside)>.22?delta(direction-arrivalAngle)*step(0,.128,t):0)
 const aim=c.yaw+(seat.yaw??0)
 const turn=step(.085,.334,t)
 const brace=step(.155,.362,t)*(1-step(.47,.792,t))
 a.yaw=walk+delta(aim-walk)*turn-sign*(swing?.62:board?.21:.35)*brace
 a.sit=board?0:step(.481,.911,t)
 a.speed=t<.305?Math.min(4.25,dist(a,root)*60):0
 a.travel+=a.speed/60
 a.place(root)
}

// Wheel and crank angles are the live simulation angles. The two pedal
// tops have equal thickness. Their mean height relative to the measured
// crank pin gives the offset preserved by the anti-rotating platforms.
function foot(c:Motor,index:number,i:number):P{
 const m=c.mount!,feet=m.seats[index].feet
 const sole=new Vector3(...feet[i])
 if(!index&&m.pedals){
  const {pivot,axis}=m.pedals
  const mid=new Vector3(...pivot)
  mid.y=(feet[0][1]+feet[1][1])*.5
  sole.sub(mid).applyAxisAngle(new Vector3(...axis).normalize(),c.crank).add(mid)
 }
 return c.at(sole.x,sole.y+ankleY,sole.z)
}

export function saddleSupports(a:Person,c:Motor,index:number,t:number,landing:P):Partial<PoseFrame>{
 const {m,hip,board,swing,passenger,sign,walkX,walkZ}=setup(c,index,landing)
 const bank=saddleBank(t)
 const rel=(p:P):Vec=>{
  const v=new Vector3(p.x-a.x,p.y-a.y,p.z-a.z)
  // Inverse of the actor's yaw/pitch/bank transform. When fully aboard,
  // this reduces exactly to position relative to the unbanked saddle.
  v.applyAxisAngle(new Vector3(0,1,0),-a.yaw)
  v.applyAxisAngle(new Vector3(1,0,0),-c.pitch*bank)
  v.applyAxisAngle(new Vector3(0,0,1),-c.roll*bank)
  return [v.x,v.y,v.z]
 }
 const feet=pair(i=>{
  const s=side(i),near=s===sign
  const end=foot(c,index,i)
  if(t>=.94)return rel(end)
  // On a bike, step onto the near peg before swinging the far leg over
  // the rear of the saddle. On a low deck the inside foot leads instead.
  const lead=near===swing
  const ground=c.at(sign*walkX+s*.085,0,walkZ+(swing?(near?.112:-.142):board?s*.093:near?-.051:.046))
  ground.y=landing.y+ankleY
  if(swing&&!near){
   const arc=step(.417,.875,t),over=step(.434,.668,t)*(1-step(.694,.891,t))
   const span=passenger?.315:.393
   const apex=c.at(sign*.312*Math.cos(Math.PI*arc),hip[1]+.13,hip[2]-span*Math.sin(Math.PI*arc))
   const path=lerp(ground,end,arc)
   const mix=step(.433,.59,t)*(1-step(.787,.891,t))
   path.x=blend(path.x,apex.x,mix)
   path.z=blend(path.z,apex.z,mix)
   path.y=blend(path.y,apex.y,over)
   return rel(path)
  }
  const u=lead?step(.275,swing?.430:.529,t):step(.548,.827,t)
  const p=lerp(ground,end,u)
  // Lift the shoe vertically before crossing the battery lip. The same
  // clearance applies to the reverse motion, including an interrupted ride.
  const up=lead?step(.265,swing?.402:.437,t):step(.527,.704,t)
  p.y=blend(ground.y,end.y,up)+(board?.047:swing?.073:.089)*arch(u)
  if(!swing&&!board){
   const ahead=.059*arch(u)
   p.x+=ahead*Math.sin(c.yaw)
   p.z+=ahead*Math.cos(c.yaw)
  }
  return rel(p)
 })
 const hands=pair(i=>{
  const s=side(i),near=s===sign
  if(passenger){
   // The inside hand braces on the front edge of the pillion. Keep
   // the other arm outside the body. Both hands settle on the rider's
   // thighs after the far shoe has cleared the pillion.
   const rail=rel(c.at(sign*.137,hip[1]-.027,hip[2]+.127))
   const touch=near?0:step(.155,.33,t)*(1-step(.381,.606,t))
   const bal=step(.295,.592,t)*(1-step(.689,.907,t))
   const rest=step(.703,.929,t)
   return [blend(s*blend(.235+.079*bal,.146,rest),rail[0],touch),
    blend(blend(.883+.134*bal,.897,rest),rail[1],touch),
    blend(blend(.085+.107*bal,.181,rest),rail[2],touch)] as Vec
  }
  const steering=m.steering
  const pin=new Vector3(...steering.pivot)
  const axis=new Vector3(...steering.axis).normalize()
  const grip=new Vector3(...steering.grips[i]).sub(pin).applyAxisAngle(axis,c.steer).add(pin)
  // The outer palm rolls toward the inner end of the sleeve as the bars
  // turn. The measured offset is from the centreline to the wrist joint.
  const outer=step(.18,.65,-s*c.steer)
  const strain=step(.54,.652,steering.grips[i][2]-hip[2])
  const slide=s*(.013-.052*outer*strain),palm=.042
  const cs=Math.cos(c.steer),sn=Math.sin(c.steer)
  const goal=c.at(grip.x+slide*cs-palm*sn,grip.y+.057+.005*outer,grip.z-slide*sn-palm*cs)
  const p=rel(goal)
  const reach=near?step(.14,board?.385:swing?.402:.451,t):step(board?.316:.446,board?.554:.739,t)
  const around=arch(reach)
  return [blend(s*.217,p[0],reach)+s*.044*around,
    blend(.862,p[1],reach)+.061*around,blend(.093,p[2],reach)+.036*around] as Vec
 })
 return {bars:true,openMount:true,mountHands:hands,mountHold:step(.112,.259,t),mountFeet:feet,mountPlant:step(.158,.27,t),transfer:t}
}
