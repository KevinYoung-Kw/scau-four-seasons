// SPDX-License-Identifier: MIT
// One contact per wheel. World Y is up. Axle X is left and Z is forward.
// The driver asks for torque and rack angle. Only contact forces can steer
// the chassis. No per-frame yaw target or direct write to travelled distance.
import R from '@dimforge/rapier3d-compat'
import {Ground,off,rot,clamp,approach} from './ground'
import {rig} from './hardpoints'
import {spec} from './carview'

type Chassis={x:number,y:number,z:number,yaw:number,speed:number,side:number,omega:number,pitch:number,roll:number,vy:number}
const gravity=9.81
export const tune={
  kg:1720, inertia:2970, cg:.49, maxDrive:11600, regen:485, cutoff:23.5,
  spring:39100,damper:4760,drop:rig.limits.droop,bump:rig.limits.bump,tyreStiffness:69500
}
const id=rot(0),down={x:0,y:-1,z:0}
export class Patch{
  contact=false;bottom=0;load=0;travel=0;slip=0;angle=0;rotation=0;mu=1;resistance=0
  roadSpeed=0
  private ball:R.Ball
  constructor(readonly x:number,readonly z:number,readonly radius:number=spec.radius){this.ball=new R.Ball(radius)}
  project(ch:Chassis){
    const hub=ch.y+this.x*ch.roll-this.z*ch.pitch
    this.travel=clamp(this.bottom-hub,-tune.drop,tune.bump)
    this.contact=this.bottom>=hub-tune.drop&&this.bottom<hub+.295
  }
  cast(g:Ground,ch:Chassis){
    const q=off(ch,ch.yaw,this.x,this.z)
    const hub=ch.y+this.x*ch.roll-this.z*ch.pitch
    const top=hub+.30+this.radius
    const sweep=g.world.castShape({...q,y:top},id,down,this.ball,.0001,1.4,false)
    // At an internal triangle edge a coarse sweep can report a false
    // normal. Cross-check the centre at the same surface before rejection.
    const ray=g.world.castRayAndGetNormal(new R.Ray({...q,y:hub+.29},down),1.6,false)
    const axis=ray?hub+.29-ray.timeOfImpact:-Infinity
    const profile=sweep&&sweep.normal1.y>.46?top-sweep.time_of_impact-this.radius:-Infinity
    this.bottom=profile>axis+.0017?profile:axis
    // The damper measures relative motion along the contact normal.
    // Rolling along a ramp does not extend the suspension. Accept the
    // local tangent only if the spherical tread and centre ray agree on
    // the same plane. A separate kerb or a steep side wall is a bump.
    this.roadSpeed=0
    if(ray&&ray.normal.y>.81&&ray.normal.y<.9999999){
      const n=ray.normal
      const plane=axis+this.radius*(1/n.y-1)
      if(Math.abs(profile-plane)<.008){
        // Exact standoff on a plane avoids millimetre jitter from the
        // sweep tolerance on successive triangles of the same ramp.
        this.bottom=plane
        const x=ch.side+ch.omega*this.z,z=ch.speed-ch.omega*this.x
        const cs=Math.cos(ch.yaw),sn=Math.sin(ch.yaw)
        this.roadSpeed=-((cs*x+sn*z)*n.x+(cs*z-sn*x)*n.z)/n.y
      }
    }
    this.project(ch)
    const k=g.kind(q)
    this.mu=k==='grass'?.56:k==='water'?.31:1.06
    this.resistance=k==='grass'?3.08:k==='water'?5.8:.12
  }
}
export class Axles{
  patches=rig.wheels.map(wheel=>new Patch(wheel.hub[0],wheel.hub[2]))
  pitchRate=0;rollRate=0;longitudinal=0;lateral=0
  constrain(g:Ground,ch:Chassis){
    // Bump stops cap upwards travel. If a wheel clears an edge the
    // belly, rather than an imaginary extension of that wheel, may rest
    // against the lip. A drop under all supports remains a genuine fall.
    let lift=0,contacts=0
    for(const p of this.patches)if(p.contact){
      contacts++
      lift=Math.max(lift,p.bottom-ch.y-p.x*ch.roll+p.z*ch.pitch-tune.bump)
    }
    if(contacts<4){
      for(const x of [-.58,0,.58]){
        for(const z of [-1.16,0,1.16]){
          const q=off(ch,ch.yaw,x,z)
          const y=ch.y+x*ch.roll-z*ch.pitch
          const floor=g.floor(q.x,q.z,y+.42,.82)
          lift=Math.max(lift,floor-y-.129)
        }
      }
      if(contacts===2){
        this.rollRate*=.89;this.pitchRate*=.93
      }
    }
    if(lift>0){
      ch.y+=lift;ch.vy=Math.max(0,ch.vy)
      // Only the body height changed. Reuse the same support measurement.
      for(const t of this.patches)t.project(ch)
    }
  }
  solve(ch:Chassis,gas:number,brake:boolean,rack:number,occupied:boolean,dt:number){
    const m=tune.kg,v=ch.speed,u=ch.side,w=ch.omega
    let fx=0,fz=0,torque=0,sum=0,tip=0,lean=0,count=0
    const abs=Math.abs(v),pressure=brake?1:!occupied?.29:gas*v<-.18?Math.abs(gas):0
    const motor=pressure?0:gas*tune.maxDrive*(gas<0?.66:1)*clamp((gas<0?7.5:24)-abs,0,4)/4
    const curvature=Math.tan(rack)/spec.base
    for(const t of this.patches){
      const front=t.z>0
      t.angle=front?Math.atan2(spec.base*curvature,1-t.x*curvature):0
      if(!t.contact){t.load=t.slip=0;continue}
      count++
      const suspensionSpeed=ch.vy+this.rollRate*t.x-this.pitchRate*t.z-t.roadSpeed
      const compression=t.bottom-(ch.y+t.x*ch.roll-t.z*ch.pitch)
      const f=clamp(m*gravity*.25+tune.spring*compression-tune.damper*suspensionSpeed+
          Math.max(0,compression-.052)*145000,0,m*gravity*.92)
      t.load=f;sum+=f;lean+=t.x*f;tip-=t.z*f
      const sn=Math.sin(t.angle),cs=Math.cos(t.angle)
      const localLeft=u+w*t.z,localForward=v-w*t.x
      const across=localLeft*cs-localForward*sn,along=localForward*cs+localLeft*sn
      // Regularised slip angle near rest. Bound impulses so a braked
      // wheel cannot accelerate backwards across the zero-speed point.
      t.slip=Math.atan2(across,Math.max(3.2,Math.abs(along)))
      const cap=t.mu*f
      if(cap<1)continue
      const lateral=-cap*Math.tanh((front?1:1.13)*tune.tyreStiffness*t.slip/cap)
      const bias=front?.54:.46
      const brakeForce=pressure*m*11.9*bias*.5+t.resistance*m*.25+(!gas?tune.regen*.25:0)
      const induced=clamp(along*m*.17/dt,-brakeForce,brakeForce)
      const longitudinal=motor*(front?.24:.26)-induced
      const ratio=Math.max(1,Math.hypot(longitudinal,lateral)/cap)
      const x=(cs*lateral+sn*longitudinal)/ratio,z=(cs*longitudinal-sn*lateral)/ratio
      fx+=x;fz+=z;torque+=t.z*x-t.x*z
      t.rotation+=along*dt/spec.radius
    }
    const traction=count/4
    // Grade comes from road contacts, never from acceleration squat.
    const [fl,fr,rl,rr]=this.patches
    const slope=count===4?clamp((fl.bottom+fr.bottom-rl.bottom-rr.bottom)/(2*spec.base),-.55,.55):0
    const accel=fz/m-.0098*v*abs
    this.longitudinal=accel;this.lateral=fx/m
    ch.speed+=dt*(accel-gravity*slope+w*u)
    ch.side+=dt*(fx/m-w*v)
    ch.omega+=dt*(torque/tune.inertia-.32*w*traction)
    if(pressure&&Math.abs(ch.speed)<.036&&traction>.5)ch.speed=0
    if(!gas&&Math.abs(ch.speed)<.014&&Math.abs(slope)<.06)ch.speed=0
    if(!ch.speed&&Math.abs(ch.side)<.032&&Math.abs(ch.omega)<.03)ch.side=ch.omega=0
    ch.vy+=dt*(sum/m-gravity);ch.y+=dt*ch.vy
    this.pitchRate+=dt*((tip-tune.cg*fz)/3150-1.7*this.pitchRate)
    this.rollRate+=dt*((lean+tune.cg*fx)/1050-1.7*this.rollRate)
    ch.pitch=clamp(ch.pitch+dt*this.pitchRate,-.62,.62)
    ch.roll=clamp(ch.roll+dt*this.rollRate,-.49,.49)
    if(Math.abs(ch.roll)>.48)this.rollRate=approach(this.rollRate,0,.25)
  }
}
