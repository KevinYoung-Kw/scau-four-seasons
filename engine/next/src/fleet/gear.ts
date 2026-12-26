// SPDX-License-Identifier: MIT
import {Axles,Patch} from '../tyres'
import {Ground,clamp,off,approach} from '../ground'
import type {Motor} from '../drive'
import type {Mount} from './schema'

// Mass including occupant (kg), tractive force (N), governor (m/s),
// maximum rack angle (rad), centre of mass height (m). Tuning for play,
// never advertised as measurements from the mesh.
const profiles={
 car:[1550,9970,24,.67,.48],bus:[7240,19100,14,.68,.84],
 bike:[118,445,10,.65,.69],board:[87,277,7.6,.61,.77],
 trike:[365,1420,11,.62,.49],cart:[88,190,3.8,.84,.54],
 tractor:[1930,6450,9,.69,.59],race:[791,9080,37,.51,.28]
}
function tune(m:Mount){
 if(m.id==='hsparcel42')return [3640,12300,17,.64,.79]
 if(m.id==='s76zijing')return [2650,9600,12,.63,.72]
 if(m.pedals)return [82,219,8.4,.66,.71]
 return profiles[m.kind]
}
const releasePressure=.46,brakeForce=10.8
// Level-road estimate until the rider's foot reaches the ground. The
// solver still measures surface friction and grade at both tyre patches.
export const releaseDeceleration=releasePressure*brakeForce+.31

export class RunningGear extends Axles {
 readonly config;readonly base;readonly track;readonly shares:number[]
 readonly single;readonly radius2;readonly width;readonly length
 constructor(readonly vehicle:Mount){
   super()
   this.width=vehicle.width;this.length=vehicle.length
   this.config=tune(vehicle)
   this.patches=vehicle.wheels.map(w=>new Patch(w.hub[0],w.hub[2],w.radius))
   const z=this.patches.map(p=>p.z),front=Math.max(...z),back=Math.min(...z)
   this.base=front-back
   this.track=Math.max(...this.patches.map(p=>2*Math.abs(p.x)))
   this.single=this.patches.length===2
   this.radius2=Math.max(.18,(vehicle.width**2+vehicle.length**2)/12)
   const frontN=z.filter(k=>k>0).length
   this.shares=z.map(k=>k>0?-back/this.base/frontN:front/this.base/(z.length-frontN))
 }
 rack(left:number,v:number){
   const k=this.base/(this.base/Math.tan(this.config[3])+this.track/2)
   const atSpeed=this.base*(this.single?5.4:this.vehicle.kind==='race'?13:9.8)
   return left*Math.atan(k/Math.sqrt(1+(k*v*v/atSpeed)**2))
 }
 override constrain(g:Ground,c:Motor){
   let lift=0,n=0
   for(const p of this.patches)if(p.contact){
     n++;lift=Math.max(lift,p.bottom-c.y-c.roll*p.x+c.pitch*p.z-.086)
   }
   if(n<this.patches.length){
     for(const z of [-this.base*.4,0,this.base*.4]){
       const q=off(c,c.yaw,0,z),y=c.y-c.pitch*z
       lift=Math.max(lift,g.floor(q.x,q.z,y+.32,.83)-y-.108)
     }
   }
   if(lift>0){
     c.y+=lift;c.vy=Math.max(0,c.vy)
     for(const p of this.patches)p.project(c)
   }
 }
 override solve(c:Motor,gas:number,brake:boolean,rack:number,occupied:boolean,dt:number){
   const [m,power,max,,cg]=this.config,v=c.speed,u=c.side,w=c.omega
   const curvature=Math.tan(rack)/this.base,abs=Math.abs(v)
   const pressure=brake?1:!occupied?releasePressure:gas*v<-.12?Math.abs(gas):0
   const limit=gas<0?Math.min(max*.41,6.8):max
   const drive=pressure?0:gas*power*clamp((limit-abs)/(limit*.29))
   let down=0,bank=0,tip=0,torque=0,fx=0,fz=0,grade=0,traction=0
   const rate=this.single||this.vehicle.kind==='cart'?16:10
   for(let i=0;i<this.patches.length;i++){
     const t=this.patches[i],fraction=this.shares[i],front=this.vehicle.wheels[i].steer
     t.angle=front?Math.atan2(this.base*curvature,1-curvature*t.x):0
     if(!t.contact){t.load=t.slip=0;continue}
     const compress=t.bottom-c.y-t.x*c.roll+t.z*c.pitch
     const velocity=c.vy+this.rollRate*t.x-this.pitchRate*t.z-t.roadSpeed
     const f=t.load=m*fraction*clamp(9.81+rate*rate*compress-rate*1.59*velocity+Math.max(0,compress-.049)*291,0,45)
     down+=f;bank+=f*t.x;tip-=f*t.z
     grade+=(t.bottom-c.y)*t.z*fraction
     traction+=fraction
     const sn=Math.sin(t.angle),cs=Math.cos(t.angle)
     const left=u+w*t.z,forward=v-w*t.x,along=forward*cs+left*sn
     t.rotation+=along*dt/t.radius
     const cap=t.mu*f*(this.vehicle.kind==='race'?1.26:1)
     if(cap<.001)continue
     t.slip=Math.atan2(left*cs-forward*sn,Math.max(3.8,Math.abs(along)))
     const lateral=-cap*Math.tanh(m*fraction*(front?149:190)*t.slip/cap)
     const stop=(pressure*brakeForce+t.resistance+(!gas?(this.vehicle.pedals?.12:.31):0))*fraction*m
     const longitudinal=fraction*drive-clamp(.73*m*fraction*along/dt,-stop,stop)
     const limit=Math.max(1,Math.hypot(longitudinal,lateral)/cap)
     const dx=(lateral*cs+longitudinal*sn)/limit,dz=(longitudinal*cs-lateral*sn)/limit
     fx+=dx;fz+=dz;torque+=t.z*dx-t.x*dz
   }
   const slope=traction>.999?clamp(grade/(this.base*this.base*.25),-.48,.48):0
   this.longitudinal=fz/m;this.lateral=fx/m
   c.speed+=dt*(fz/m-.0049*v*abs-9.81*slope+w*u)
   c.side+=dt*(fx/m-w*v)
   c.omega+=dt*(torque/(m*this.radius2)-.39*w*traction)
   if(!drive&&Math.abs(c.speed)<.032&&traction>.48)c.speed=0
   if(!c.speed&&Math.abs(c.side)<.032&&Math.abs(c.omega)<.03)c.side=c.omega=0
   c.vy+=dt*(down/m-9.81);c.y+=dt*c.vy
   const pitchInertia=Math.max(.24,this.radius2)
   this.pitchRate+=dt*((tip-cg*fz*(this.single?.14:.68))/(m*pitchInertia)-3.6*this.pitchRate)
   if(this.single){
     const lean=clamp(-Math.atan2(w*v,9.81),-.39,.39)
     this.rollRate=approach(this.rollRate,(lean-c.roll)*8,dt*9)
   }else this.rollRate+=dt*((bank+cg*fx*.57)/(m*Math.max(.16,this.track*this.track*.25))-3.6*this.rollRate)
   c.roll=clamp(c.roll+dt*this.rollRate,-.51,.51)
   c.pitch=clamp(c.pitch+dt*this.pitchRate,-.52,.52)
 }
}
