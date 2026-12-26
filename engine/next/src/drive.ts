// SPDX-License-Identifier: MIT
import R from '@dimforge/rapier3d-compat'
import {Ground,rot,off,clamp,approach,type XZ} from './ground'
import {rig} from './hardpoints'
import {RunningGear} from './fleet/gear'
import type {Mount} from './fleet/schema'
import {Axles} from './tyres'
import {Parked,still} from './parked'
import {spec} from './carview'
export {spec}
export const step=1/60
const shell=new R.RoundCuboid(spec.width/2-.15,.431,spec.length/2-.19,.13)
export class Motor{
  speed=0;side=0;steer=0;omega=0;pitch=0;roll=0;spin=0;door=0;brake=false;horn=false;lights=false
  wheels=[0,0,0,0];contact=[0,0,0,0];impact=0;grounded=4;vy=0;kind='paved'
  readonly axles:Axles
  readonly shape:R.RoundCuboid
  readonly centre:number
  crank=0
  private restTicks=0
  private parked?:Parked
  get sleeping(){return !!this.parked}
  get dims(){return this.mount??spec}
  constructor(public x:number,public y:number,public z:number,public yaw:number,readonly mount?:Mount){
    this.axles=mount?new RunningGear(mount):new Axles()
    this.grounded=this.axles.patches.length
    this.wheels=Array(this.grounded).fill(0);this.contact=this.wheels.slice()
    const low=mount?Math.min(.31,mount.height*.26):.293
    const high=mount?Math.max(mount.height,mount.kind==='bike'||mount.kind==='board'?1.68:0):1.415
    this.centre=(high+low)/2
    const r=mount?Math.min(.11,mount.width*.23):0
    this.shape=mount?new R.RoundCuboid(mount.width/2-r,(high-low)/2-r,mount.length/2-r,r):shell
  }
  at(x:number,y:number,z:number){
    if(this.mount){
      const a=x*Math.cos(this.roll)-y*Math.sin(this.roll),b=x*Math.sin(this.roll)+y*Math.cos(this.roll)
      return {...off(this,this.yaw,a,b*Math.sin(this.pitch)+z*Math.cos(this.pitch)),y:this.y+b*Math.cos(this.pitch)-z*Math.sin(this.pitch)}
    }
    return {...off(this,this.yaw,x,z),y:this.y+y+this.roll*x-this.pitch*z}
  }
  private integrate(g:Ground,dt:number){
    const yaw=this.yaw+dt*this.omega
    const q=off(this,yaw,this.side*dt,this.speed*dt)
    const from={x:this.x,y:this.y+this.centre,z:this.z},v={x:q.x-this.x,y:0,z:q.z-this.z}
    const hit=g.world.castShape(from,rot(this.yaw),v,this.shape,.002,1,false)
    if(hit){
      const n=hit.normal1
      const t=clamp(hit.time_of_impact-.012)
      const into=Math.min(0,n.x*v.x+n.z*v.z)
      v.x-=n.x*into*(1-t);v.z-=n.z*into*(1-t)
      this.impact=Math.max(this.impact,-into/dt)
      const lateral=Math.cos(yaw)*n.x-Math.sin(yaw)*n.z,forward=Math.sin(yaw)*n.x+Math.cos(yaw)*n.z
      this.side=(this.side-lateral*into/dt)*.58
      this.speed=(this.speed-forward*into/dt)*.79
      this.omega*=.56
    }
    const to={x:this.x+v.x,y:from.y,z:this.z+v.z}
    if(!g.world.intersectionWithShape(to,rot(yaw),this.shape)){
      this.yaw=yaw;this.x=to.x;this.z=to.z
    }else{
      if(!g.world.intersectionWithShape(to,rot(this.yaw),this.shape)){this.x=to.x;this.z=to.z}
      else{this.impact=Math.max(this.impact,Math.abs(this.speed));this.speed=this.side=0}
      this.omega=0
    }
  }
  drive(g:Ground,gas:number,left:number,brake:boolean,occupied:boolean,viewer?:XZ){
    // No viewer means the caller needs a live car, including every boarding
    // and interruption frame. The two radii prevent boundary chatter.
    const idle=viewer&&!occupied&&!gas&&!left&&!brake&&!this.horn&&!this.door&&
      (viewer.x-this.x)**2+(viewer.z-this.z)**2>(this.parked?18:24)**2
    if(this.parked){
      if(idle&&this.parked.unchanged(g,this))return
      this.parked=undefined
    }
    this.impact=0;this.kind=g.kind(this)
    this.brake=brake||gas*this.speed<-.18||!occupied&&Math.abs(this.speed)>.2
    const lock=rig.limits.lock, geometry=spec.base/(spec.base/Math.tan(lock)+spec.track/2)
    const angle=this.axles instanceof RunningGear?this.axles.rack(left,this.speed):left*Math.atan(geometry/Math.sqrt(1+(this.speed**2/41)**2))
    this.steer=approach(this.steer,angle,(this.steer*angle<=0?5.9:4.95)*step)
    for(let i=0;i<2;i++){
      for(const t of this.axles.patches)t.cast(g,this)
      this.axles.constrain(g,this)
      this.axles.solve(this,gas,brake,this.steer,occupied,step/2)
      this.integrate(g,step/2)
    }
    for(const t of this.axles.patches)t.cast(g,this)
    this.axles.constrain(g,this)
    this.grounded=0;this.spin=0
    this.axles.patches.forEach((t,i)=>{
      this.contact[i]=t.bottom
      this.grounded+=Number(t.contact)
      this.wheels[i]=t.travel
      this.spin+=t.rotation/this.wheels.length
    })
    if(idle&&still(this)){
      if(++this.restTicks>=30){
        this.parked=Parked.capture(g,this)
        this.restTicks=0
      }
    }else this.restTicks=0
    if(this.mount?.pedals&&occupied&&gas>0&&this.speed>0)this.crank+=Math.min(9,this.speed*1.58)*step
  }
}
