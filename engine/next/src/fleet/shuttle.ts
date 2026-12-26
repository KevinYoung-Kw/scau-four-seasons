// SPDX-License-Identifier: MIT
// Each transfer is a reversible clock in the vehicle frame. The same
// footprints drive the actor root and both IK goals, including on stairs.
import {Euler,Quaternion,Vector3} from 'three'
import type {Motor} from '../drive'
import type {Person} from '../sim'
import {ankleY,seatHipY,type PoseFrame} from '../pose'
import {clamp,delta,dist,local,type P} from '../ground'
import {seated} from './contact'
import type {Mount,Vec} from './schema'

type Pair=[Vec,Vec]
type Stop={p:Vec,at:number,yaw:number,feet:Pair}
type Plan={stops:Stop[],prepare:number,board:number,finish:number,perch:boolean,push:boolean}
const routes=new WeakMap<Mount,Map<number,Plan>>()
const phase=new WeakMap<Person,{t:number,index:number,clock:number,c:Motor}>()
const pi=Math.PI
const signs=[1,-1]
const mix=(a:number,b:number,f:number)=>a+f*(b-a)
const angle=(a:number,b:number,f:number)=>a+delta(b-a)*f
function ease(x:number,a=0,b=1){
 const u=clamp((x-a)/(b-a))
 return u*u*(3-2*u)
}
function between(a:Vec,b:Vec,f:number):Vec{
 return [mix(a[0],b[0],f),mix(a[1],b[1],f),mix(a[2],b[2],f)]
}
const toward=(a:Vec,b:Vec)=>Math.atan2(b[0]-a[0],b[2]-a[2])
const rising=(a:Vec,b:Vec)=>Math.abs(b[1]-a[1])>.125
const pair=(fn:(s:number,i:number)=>Vec):Pair=>[fn(1,0),fn(-1,1)]
function standing(p:Vec,yaw:number,s:number):Vec{
 return [p[0]+s*.084*Math.cos(yaw),p[1],p[2]-s*.084*Math.sin(yaw)]
}
function plan(m:Mount,index:number){
 let table=routes.get(m)
 if(!table){table=new Map();routes.set(m,table)}
 const cached=table.get(index)
 if(cached)return cached
 const seat=m.seats[index]
 const coach=m.id==='coach',cart=m.kind==='cart',push=cart&&!index
 const perch=m.id==='s76zijing'&&index<2
 const prepare=coach?.91:cart?(push?.29:.69):.34
 const goals=seat.approach??(push?[[0,0,seat.hip[2]] as Vec]:[[0,0,seat.feet[0][2]+.17] as Vec])
 const stops:Stop[]=[]
 let time=prepare
 const add=(p:Vec)=>stops.push({p,at:time,yaw:0,feet:[p,p]})
 add(seat.exit)
 for(const to of goals){
   const from=stops[stops.length-1].p
   const distance=Math.hypot(to[0]-from[0],to[2]-from[2])
   const count=Math.max(1,Math.ceil(distance/.445)),step=distance/count
   const span=rising(from,to)?.636:Math.max(.235,step/(distance>1.4?1.39:1.04))
   for(let n=1;n<=count;n++){time+=span;add(between(from,to,n/count))}
 }
 const last=stops.length-1
 for(let k=0;k<=last;k++){
   const here=stops[k],before=stops[k-1],after=stops[k+1]
   const incoming=k?toward(before.p,here.p):toward(here.p,after.p)
   const outgoing=after?toward(here.p,after.p):perch?Math.sign(here.p[0])*pi/2:seat.yaw??0
   // A bench gap is narrow. Shuffle across the last few centimetres
   // facing forward instead of swinging a heel into the seat back.
   here.yaw=k===last?outgoing:angle(incoming,outgoing,k===last-1?.19:.5)
   if(k===0)here.yaw=perch?0:incoming
 }
 for(let i=0;i<last;i++){
   const p=stops[i],q=stops[i+1]
   p.feet=pair(s=>standing(p.p,p.yaw,s))
   if(i===last-1)q.feet=pair(s=>standing(q.p,q.yaw,s))
 }
 // A planted foot occupies the exact same point at both ends of a stride.
 // Tall risers use a separate leading/trailing pair instead.
 for(let i=0;i<last;i++){
   const p=stops[i],q=stops[i+1]
   if(rising(p.p,q.p)||perch||cart&&!push)continue
   const j=i%2
   const keep=standing(between(p.p,q.p,.5),angle(p.yaw,q.yaw,.5),signs[j])
   if(i===0||i>0&&rising(stops[i-1].p,p.p))p.feet[j]=standing(p.p,p.yaw,signs[j])
   else p.feet[j]=keep
   q.feet[j]=p.feet[j]
 }
 const board=time
 const finish=board+(push?.46:perch?1.58:cart?1.07:coach&&!index?1.07:.82)
 const result={stops,prepare,board,finish,perch,push}
 table.set(index,result)
 return result
}
/** Seconds after reaching the outside landing. */
export function journey(m:Mount,index:number){return plan(m,index).finish}

// Undo Motor.at, including bank, so a displaced landing remains an exact
// endpoint when the vehicle is parked on a slope or a curb.
function chassis(c:Motor,p:P):Vec{
 const q=local(c,c.yaw,p),y=p.y-c.y
 const b=y*Math.cos(c.pitch)+q.z*Math.sin(c.pitch)
 return [q.x*Math.cos(c.roll)+b*Math.sin(c.roll),b*Math.cos(c.roll)-q.x*Math.sin(c.roll),
   q.z*Math.cos(c.pitch)-y*Math.sin(c.pitch)]
}
function leg(a:Vec,b:Vec,t:number,riser=false){
 const up=Math.max(0,b[1]-a[1]),down=Math.max(0,a[1]-b[1])
 const reach=Math.hypot(b[2]-a[2],b[0]-a[0])
 const f=ease(t,riser&&up?.18:0,riser&&down?.75:1)
 const p=between(a,b,f)
 p[1]=a[1]+up*ease(t,0,riser?.61:1)-down*ease(t,riser?.41:0,1)+
   (riser?.077:Math.min(.073,reach*.16))*Math.sin(pi*t)**2
 return p
}
function sample(c:Motor,index:number,time:number,landing:P){
 const m=c.mount!,seat=m.seats[index],route=plan(m,index)
 const {stops,prepare,board,finish,push,perch}=route
 const entry=chassis(c,landing)
 const offset=[entry[0]-seat.exit[0],entry[1]-seat.exit[1],entry[2]-seat.exit[2]]
 const shift=(p:Vec):Vec=>[p[0]+offset[0],p[1]+offset[1],p[2]+offset[2]]
 let k=0
 while(k<stops.length-2&&time>stops[k+1].at)k++
 const a=stops[k],b=stops[k+1]
 const u=clamp((time-a.at)/(b.at-a.at))
 const climb=rising(a.p,b.p)
 const pivot=perch||m.kind==='cart'&&!push
 const start=k===0?entry:a.p
 const amount=climb?ease(u,.11,.93):mix(u,ease(u),.37)
 let root=between(start,b.p,amount)
 if(climb)root[1]=mix(start[1],b.p[1],ease(u,.31,.84))-.034*Math.sin(pi*u)**2
 let yaw=angle(a.yaw,b.yaw,ease(u)),sit=0
 let feet=pair((_,i)=>{
   const src=k===0?shift(a.feet[i]):a.feet[i]
   const dst=k===0&&a.feet[i]===b.feet[i]?shift(b.feet[i]):b.feet[i]
   const f=climb||pivot?(k%2===i?clamp(u/.47):clamp((u-.455)/.54)):u
   return leg(src,dst,f,climb)
 })
 const coach=m.id==='coach',cart=m.kind==='cart'
 const door=coach?ease(time,.361,prepare)*(1-ease(time,stops[2].at+.05,stops[2].at+.79)):
   cart&&!push?ease(time,.12,prepare):0
 const seatedRoot:Vec=[seat.hip[0],seat.hip[1]-seatHipY,seat.hip[2]]
 const v=clamp((time-board)/(finish-board))
 if(time>=board){
   const last=stops[stops.length-1]
   const face=seat.yaw??0
   const side=Math.sign(last.p[0])||1
   feet=pair((_,i)=>leg(last.feet[i],seat.feet[i],ease(v,i?.14:0,i?.93:.76)))
   if(perch){
     // Both front arches are 736 mm high. Sit on the outer edge first,
     // transfer weight to the cushion, then draw the shoes across the wing.
     const edge:Vec=[side*.595,seatedRoot[1],seat.hip[2]+.096]
     root=between(between(last.p,edge,ease(v,0,.433)),seatedRoot,ease(v,.475,.96))
     root[1]-=.041*Math.sin(pi*ease(v,0,.44))
     yaw=angle(last.yaw,face,ease(v,.308,.932))
     sit=ease(v,.044,.56)
     feet=pair((s,i)=>{
       const f=clamp((v-(s===side?.21:.097))/.758)
       const ledge:Vec=[side*.596,.756,seat.feet[i][2]-.025]
       const shoe=between(between(last.feet[i],ledge,ease(f,.204,.48)),seat.feet[i],ease(f,.47,.816))
       shoe[1]=mix(mix(last.feet[i][1],ledge[1],ease(f,0,.4)),seat.feet[i][1],ease(f,.79,1))
       return shoe
     })
   }else{
     const settle=ease(v,.045,.887)
     root=between(last.p,seatedRoot,settle)
     if(!push){
       sit=ease(v,.015,.865)
       root[1]=mix(last.p[1],seatedRoot[1],ease(v,.136,.836))
       root[2]+=(seat.yaw?-.055:.055)*Math.sin(pi*settle)
       if(cart)root[1]+=.054*Math.sin(pi*settle)
     }
     yaw=angle(last.yaw,face,ease(v,0,.75))
   }
 }
 const pace=climb?.65:Math.hypot(b.p[0]-a.p[0],b.p[2]-a.p[2])/(b.at-a.at)
 const speed=pace*ease(time,prepare,prepare+.15)*(1-ease(time,board-.165,board))
 const duck=m.id==='s76zijing'?perch?.123:.35:coach?.213:cart&&!push?.236:0
 const arch=coach&&climb&&k>1?.195*Math.sin(pi*u)**2:0
 const crouch=(duck+arch)*ease(time,prepare-.08,prepare+.248)*(1-ease(v,0,.59))
 return {root,yaw,sit,speed,feet,door,crouch,v}
}

export function shuttle(c:Motor,a:Person,t:number,index:number,start:P,landing:P,arrivalAngle:number,reverse:boolean):void{
 const m=c.mount!,r=plan(m,index)
 const walk=reverse?0:dist(start,landing)/1.65
 const clock=t*(walk+r.finish)-walk
 phase.set(a,{t,index,clock,c})
 const state=sample(c,index,clock,landing)
 c.door=state.door
 const walkTime=walk>0?clamp((clock+walk)/walk):1
 const progress=mix(walkTime,ease(walkTime),.39)
 const q=clock<0?{x:mix(start.x,landing.x,progress),y:mix(start.y,landing.y,progress),z:mix(start.z,landing.z,progress)}:
   c.at(...state.root)
 const heading=toward([start.x,start.y,start.z],[landing.x,landing.y,landing.z])
 const face=walk>.65?angle(arrivalAngle,heading,ease(clock+walk,0,Math.min(.44,walk*.53))):arrivalAngle
 const turn=reverse?1:ease(clock,walk>.65?-Math.min(.46,walk*.46):-walk,Math.min(.32,r.prepare))
 a.yaw=angle(face,c.yaw+state.yaw,turn)
 a.crouch=state.crouch
 a.sit=state.sit
 a.speed=clock<0?1.65*(1-ease(walkTime,.815,1)):state.speed
 if(a.speed>.01)a.travel+=Math.min(.082,dist(q,a))
 a.place(q)
}

export function shuttleSupports(a:Person,c:Motor,index:number,t:number,landing:P):Partial<PoseFrame>{
 const m=c.mount!,r=plan(m,index),prev=phase.get(a)
 const clock=prev&&prev.c===c&&prev.index===index&&prev.t===t?prev.clock:t*r.finish
 const f=sample(c,index,clock,landing)
 // Inverse of the actor bank in main.ts. Off-camber kerbs must not
 // displace an ankle sideways while it bears weight on the moving step.
 const bank=ease(t,.48,.81)
 const inverse=new Quaternion().setFromEuler(new Euler(c.pitch*bank,a.yaw,c.roll*bank,'YXZ')).invert()
 const rel=(v:Vec):Vec=>{
   const p=c.at(...v)
   return new Vector3(p.x-a.x,p.y-a.y,p.z-a.z).applyQuaternion(inverse).toArray()
 }
 const seat=seated(c,index)
 const plant=ease(clock,-.18,.12)
 const out:Partial<PoseFrame>={transfer:plant,speed:a.speed,crouch:f.crouch,passenger:index!==0,side:Math.sign(m.seats[index].exit[0])||1,
   mountFeet:pair((_,i)=>{
     const p=f.feet[i]
     return between(rel([p[0],p[1]+ankleY,p[2]]),seat.mountFeet![i],ease(f.v,.72,1))
   }),mountPlant:plant}
 const side=out.side!
 const weight=(a:number,b:number,d:number,e:number)=>ease(clock,a,b)*(1-ease(clock,d,e))
 const reach=(hand:number,p:Vec,w:number)=>{
   if(w<=0)return
   const q=rel(p)
   // Wrist centre is proximal to the palm contact patch.
   const door=m.id==='coach',release=door&&clock<r.prepare-.1
   out.reach=[q[0],q[1]+(release?.02:.042),q[2]-(release?.009:door?.032:.046)]
   out.reachWeight=w;out.reachYaw=delta(c.yaw-a.yaw);out.side=-hand
 }
 if(m.id==='coach'){
   const d=m.doors[m.seats[index].door!]
   const h=d.handle,s=d.slide!,rail=d.rail!
   // Touch the release before the powered panel clears its gasket.
   // Change hands at the fixed jamb and slide up as each foot loads.
   reach(-side,[h[0]+s[0]*clamp(f.door/.22),h[1],h[2]+s[2]*clamp((f.door-.18)/.82)],
     weight(.082,.34,.46,.564))
   reach(side,[rail[0],rail[1]+.427*ease(clock,r.prepare+.14,r.stops[2].at),rail[2]],
     weight(r.prepare+.012,r.prepare+.486,r.stops[1].at+.036,r.stops[2].at-.105))
 }else if(r.perch){
   // The vertical roof support immediately behind each front opening.
   reach(-side,[side*.724,1.26,1.55],weight(r.board-.12,r.board+.22,r.board+.525,r.board+.741))
 }else if(m.id==='s76zijing'&&!m.seats[index].yaw){
   const ringZ=[1.258,.409,-.434,-1.281][Math.floor((index-2)/3)]
   const hand=ringZ>m.seats[index].exit[2]?-1:1
   reach(hand,[-.757,1.036,ringZ],weight(.12,r.prepare+.035,r.prepare+.34,r.prepare+.635))
 }else if(m.kind==='cart'&&index){
   // After the basket opens, sit back over the mesh with both hands
   // bearing on the open side rails. Keep wrists out of the wire.
   const open=m.doors.slice(1)
   out.mountHands=pair((_,i)=>{
     const d=open[i],p=d.hinge
     const u=.207
     return rel([p[0]+Math.sin(d.angle)*u,p[1]+.125,p[2]+Math.cos(d.angle)*u])
   })
   out.mountHold=ease(f.v,.25,.596)*(1-ease(f.v,.742,.991))
 }
 if(!index&&f.v>0){
   out.mountHands=seat.mountHands
   out.mountHold=ease(f.v,r.push?0:.497,.951)
 }
 return out
}

type CartStride={c:Motor,road:number,phase:number,foot:Array<P|undefined>}
// Read-only pose state. Steering, physical displacement and rider position
// remain owned by the motor. Each rear wheel measures its own turning arc.
const pushing=new WeakMap<Person,CartStride>()
export function cartPush(c:Motor,a:Person):Partial<PoseFrame>{
 const m=c.mount!,seat=m.seats[0],base=seated(c,0)
 const rear=c.axles.patches.slice(-2)
 const road=(rear[0].rotation*rear[0].radius+rear[1].rotation*rear[1].radius)*.5
 let state=pushing.get(a)
 if(!state||state.c!==c||Math.abs(road-state.road)>.7){
   state={c,road,phase:0,foot:[undefined,undefined]}
   pushing.set(a,state)
 }
 const speed=Math.abs(c.speed)
 const length=clamp(.334+.192*speed,.388,.874)
 const duty=clamp(.244/length,.248,.558)
 state.phase=(state.phase+(road-state.road)/(2*length))%1
 state.road=road
 const active=ease(speed,.016,.39)
 const run=ease(speed,1.74,3.35)
 const drift=clamp((c.side+c.omega*seat.hip[2])/(c.speed||1),-.34,.34)
 const feet=pair((_,i)=>{
   const p=(state.phase+i*.5+duty*.5+2)%1
   const swing=p>duty,u=clamp((p-duty)/(1-duty))
   const span=length*duty
   const z=clamp(swing?
     mix(-span,span,ease(u))-2*length*(1-duty)*u*(1-u)*(1-2*u):
     span-2*length*p,-.298,.249)
   const y=(.081+.108*run)*Math.sin(pi*u)**2
   const target=seat.feet[i]
   const sole:Vec=[target[0]+drift*z,target[1]+y,target[2]+z]
   // Fix each planted ankle to the road during contact, including the
   // outside of a turn. Blend back into the flight arc before toe-off.
   if(!swing&&active>.985){
     const stamp=state.foot[i]??=c.at(...sole)
     const held=chassis(c,stamp)
     const fade=ease(p,0,.067)*(1-ease(p,duty-.067,duty))
     sole[0]+=clamp(held[0]-sole[0],-.061,.061)*fade
     sole[2]+=clamp(held[2]-sole[2],-.041,.041)*fade
   }else state.foot[i]=undefined
   const neutral=base.mountFeet![i]
   return [neutral[0]+active*(sole[0]-target[0]),neutral[1]+active*y,neutral[2]+active*(sole[2]-target[2])]
 })
 return {...base,mountFeet:feet,transfer:1,bars:true,steer:0,
   speed,crouch:.178*active,turn:c.omega,
   gait:{phase:state.phase,length,duty,speed}}
}
