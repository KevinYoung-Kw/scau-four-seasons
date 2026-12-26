// SPDX-License-Identifier: MIT
// The world advances at 90 Hz, movement at 60 Hz and the screen may be
// running at neither rate. Preserve both fixed clocks. Present one motion
// tick behind wall time, never predict through a collision or a seat.
import {HZ} from '../../src/kernel/protocol'
import {clamp,delta} from './ground'
import {pace} from './locomotion'
import type {Game} from './sim'
import type {Motor} from './drive'
import {inBasket} from './fleet/helmet'

export const motionHz=60
const half=HZ/2
export class MotionClock{
 private carry=half
 reset(){this.carry=half}
 advance(step:()=>void){
   this.carry+=motionHz
   while(this.carry>=HZ){
     this.carry-=HZ
     step()
   }
 }
 // Signed fraction after previous. Just before the second world tick
 // the desired sample is still between older and previous. Do not clamp
 // that interval to a held image, even on a 120 or 144 Hz display.
 phase(fraction:number){
   return (this.carry-half+clamp(fraction)*motionHz)/HZ
 }
}

const mix=(x:number,y:number,t:number)=>x+(y-x)*t
const angle=(x:number,y:number,t:number)=>x+delta(y-x)*t
const cycle=(x:number,y:number,t:number)=>(x+((y-x+1.5)%1-.5)*t+1)%1
const same=(x:number,y:number,t:number)=>Math.abs(y-x)>.6?y:mix(x,y,t)
function clone<T extends object>(from:T):T{
 return Object.assign(Object.create(Object.getPrototypeOf(from)),from)
}
function makeCar(c:Motor){
 const axles=Object.assign(clone(c.axles),{patches:c.axles.patches.map(p=>clone(p))})
 return Object.assign(clone(c),{axles,wheels:c.wheels.slice()})
}
function makeFrame(s:Game){
 const p=clone(s.p)
 p.stride=clone(s.p.stride)
 p.stride.feet=s.p.stride.feet.map(f=>({...f}))
 const holder=Object.create(s) as Game
 const car=makeCar(s.car)
 const leaves=Array<number>(s.mount?.seats.length??4).fill(0)
 holder.p=p;holder.car=car
 holder.doors=Object.create(s.doors)
 holder.doors.angle=(n:number)=>leaves[n]??0
 return {state:holder,leaves}
}
type Frame=ReturnType<typeof makeFrame>
function capture(f:Frame,s:Game){
 const o=f.state,a=s.p,p=o.p,c=s.car,b=o.car
 o.time=s.time;o.tick=s.tick
 o.trip=s.trip&&{...s.trip}
 o.ride=s.ride;o.rear=s.rear;o.side=s.side;o.chosen=s.chosen
 const stride=p.stride,feet=stride.feet
 Object.assign(p,a);p.stride=stride
 Object.assign(stride,a.stride);stride.feet=feet
 for(let i=0;i<2;i++)Object.assign(feet[i],a.stride.feet[i])
 p.climb=a.climb&&{...a.climb}
 const {axles,wheels}=b
 Object.assign(b,c,{axles,wheels})
 for(let i=0;i<wheels.length;i++){
   wheels[i]=c.wheels[i]
   Object.assign(axles.patches[i],c.axles.patches[i])
 }
 for(let i=0;i<f.leaves.length;i++)f.leaves[i]=s.doors.angle(i)
 if(inBasket.has(c))inBasket.add(b)
 else inBasket.delete(b)
}
function sample(out:Frame,from:Frame,to:Game,t:number){
 // Reuse the same presentation objects; the camera resets its springs
 // only on a real visit, never on a new snapshot. Read-only references
 // (statics and contact queries) are shared with the world.
 const a=from.state,b=to,o=out.state
 capture(out,b)
 o.time=mix(a.time,b.time,t)
 const x=a.p,y=b.p,p=o.p
 for(const k of ['x','y','z','vx','vy','vz','turn','air','falling','touch','departure','speed','travel','look','crouch','carry','sit'] as const)
   p[k]=mix(x[k],y[k],t)
 p.yaw=angle(x.yaw,y.yaw,t)
 for(const k of ['prepare','wave','kick','vault'] as const)p[k]=same(x[k],y[k],t)
 // Velocity jumps at the launch impulse. Landing is a countdown whose
 // first valid sample is its maximum, never a ramp backwards from zero.
 if(x.grounded&&!y.grounded&&y.vy>0&&!y.climb)p.vy=y.vy+(1-t)*15.3/motionHz
 p.landing=mix(y.landing>x.landing?pace.land:x.landing,y.landing,t)
 // The support clip already reaches the drop pose before releasing.
 // Interpolating its state bit from zero would insert a free jump
 // between that last tucked frame and the continuing fall.
 if(y.grounded)p.departure=0
 else if(y.departure>0&&x.grounded){p.departure=Math.max(.0001,p.departure);p.landing=0}
 if(x.climb?.landing&&!y.climb&&!y.grounded&&y.falling===1){
   p.falling=1;p.air=y.air;p.vy=y.vy
 }
 if(x.climb&&p.climb){
   p.climb.release=mix(x.climb.release,p.climb.release,t)
   p.climb.travel=mix(x.climb.travel,p.climb.travel,t)
 }
 if(a.trip&&o.trip)o.trip.progress=mix(a.trip.progress,o.trip.progress,t)
 const f=x.stride,g=y.stride,r=p.stride
 r.phase=cycle(f.phase,g.phase,t)
 for(const k of ['supportLag','length','speed','turn','duty','jog','sprint','pivot','launch','braking'] as const)r[k]=same(f[k],g[k],t)
 const v=a.car,c=o.car
 for(const k of ['x','y','z','pitch','roll','steer','side','omega','spin','speed','crank','door'] as const)
   c[k]=mix(v[k],c[k],t)
 c.yaw=angle(v.yaw,c.yaw,t)
 for(let i=0;i<c.wheels.length;i++){
   c.wheels[i]=mix(v.wheels[i],c.wheels[i],t)
   const l=v.axles.patches[i],h=c.axles.patches[i]
   h.travel=mix(l.travel,h.travel,t)
   h.rotation=mix(l.rotation,h.rotation,t)
   h.angle=mix(l.angle,h.angle,t)
 }
 for(let i=0;i<out.leaves.length;i++)out.leaves[i]=mix(from.leaves[i],out.leaves[i],t)
 return o
}
export class MotionPresentation{
 private state?:Game
 private car?:Motor
 private prior?:Frame
 private older?:Frame
 private out?:Frame
 private count=0
 reset(){this.count=0}
 remember(s:Game){
   if(this.state!==s||this.car!==s.car){
     this.state=s;this.car=s.car
     this.prior=makeFrame(s);this.older=makeFrame(s);this.out=makeFrame(s)
     this.count=0
   }
   const swap=this.older!
   this.older=this.prior;this.prior=swap
   capture(swap,s)
   this.count++
 }
 at(s:Game,phase:number){
   const p=this.prior?.state
   if(!p||!this.count||s!==this.state||s.car!==this.car||p.tick+1!==s.tick||
      Math.hypot(s.p.x-p.p.x,s.p.y-p.p.y,s.p.z-p.p.z)>2){
     this.reset();return s
   }
   if(phase<0&&this.count>=2)return sample(this.out!,this.older!,p,clamp(1+phase))
   return sample(this.out!,this.prior!,s,clamp(phase))
 }
}
