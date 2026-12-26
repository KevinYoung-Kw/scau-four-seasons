// SPDX-License-Identifier: MIT
// Contact ownership lives in fixed simulation steps. A skipped draw cannot
// move a planted shoe or lose a step sound.
import {approach,clamp,delta,local,off,type Ground} from './ground'
import {cadence} from '../../src/systems/stride'
import {campusScale,gaitAt,takes} from './locomotion'
import type {Person} from './sim'
const dt=1/60
const smooth=(x:number)=>clamp(x)**2*(3-2*clamp(x))
type Pin={x:number,z:number,y:number,yaw:number,locked:boolean,valid:boolean,duty:number,prepared:boolean}
const free=():Pin=>({x:0,z:0,y:0,yaw:0,locked:false,valid:false,duty:.54,prepared:false})
export type FootPlan={
  x:number,z:number,height:number,yaw:number,locked:boolean,
  pitch:number,guide:number,clearance:number,load:number
}
export class Stride{
  jog=0;sprint=0;launch=0;braking=0;pivot=0;direction=0
  phase=.217;speed=0;previousYaw=NaN;length=.42;duty=.57;turn=0
  mode:'idle'|'walk'|'run'|'pivot'|'stop'|'crouch'|'air'='idle'
  feet=[free(),free()]
  // Collisions change floor on the step boundary in one tick. Carry the
  // old pelvis height into the new stance and release it through the knees
  // while the feet continue to use the real support planes.
  supportLag=0
  private previousY=NaN
  private shift=.034
  get contactShift(){return this.shift}
  private run=0
  private spread=.078
  private centre=-.129
  private progress=0
  private stop=0
  private next=1
  reset(){this.previousY=NaN;this.supportLag=0;for(const p of this.feet)p.locked=p.valid=p.prepared=false;this.speed=0;this.turn=0;this.progress=this.stop=this.launch=this.braking=this.pivot=this.direction=0}
  advance(a:Person,g:Ground,walked:number,strike:(foot:number)=>void){
    const turn=isFinite(this.previousYaw)?delta(a.yaw-this.previousYaw):0
    this.previousYaw=a.yaw
    if(!a.grounded||a.seat||a.climb||a.kick||a.sit){
      this.reset();this.mode='air';return
    }
    const dy=this.previousY-a.y
    this.previousY=a.y
    if(Math.abs(dy)>.036&&Math.abs(dy)<.304)this.supportLag=clamp(this.supportLag+dy,-.237,.131)
    this.supportLag=approach(this.supportLag,0,dt*1.20)
    const speed=walked/dt
    const scale=a.scale*(a.dimensions?.strideScale??1)
    this.turn=approach(this.turn,Math.min(1,Math.abs(turn)*7),dt*8)
    const pivot=this.turn>.19&&speed<1.1
    this.mode=pivot?'pivot':speed<.08?this.progress>0?'stop':'idle':
      a.crouch>.43?'crouch':speed>3.4?'run':'walk'
    if(this.progress===0&&a.runout)this.speed=speed
    const old=this.speed
    this.speed=approach(this.speed,Math.min(5.6,Math.max(speed,this.turn*.53)),dt*14)
    if(speed>old+.06&&old<.11)this.launch=.0001
    if(this.launch)this.launch=this.launch>.99?0:this.launch+dt/.59
    if(speed<old-.08&&old>2.1&&!this.braking)this.braking=.0001
    if(this.braking)this.braking=this.braking>.99||speed>old+.09?0:this.braking+dt/.65
    this.pivot=approach(this.pivot,pivot?1:0,dt*6.4)
    if(pivot)this.direction=Math.sign(turn)
    const moving=speed>.08||pivot
    if(!moving){
      if(this.progress>0){
        if(!this.stop){
          const [l,r]=this.feet
          this.next=l.locked!==r.locked?+l.locked:+((this.phase+this.shift)%1<.5)
          this.feet[this.next].locked=false
        }
        this.stop+=dt
        // Transfer support as each recovery step actually lands.
        if(this.stop>=.22){
          this.feet[this.next].locked=true
          this.feet[1-this.next].locked=false
        }
        if(this.stop>=.44){this.phase=.217;this.reset()}
      }
      return
    }
    const first=this.progress===0
    this.stop=0
    this.progress=approach(this.progress,1,dt*3.91)
    const blend=gaitAt(this.speed/scale)
    const jog=this.jog=blend.jog,run=this.run=this.sprint=blend.run
    // Keep the sound event, the loaded heel and the campus capture on
    // the same fixed clock, including through a walk-to-run acceleration.
    const side=speed>.28?Math.abs((Math.cos(a.yaw)*a.vx-Math.sin(a.yaw)*a.vz)/speed):0
    const stride=speed/(2*cadence(speed/campusScale,side))
    const step=blend.step+(stride-blend.step)*smooth((speed-.36)/.67)*(1-a.crouch)
    this.length=(step+(takes.low.step-step)*a.crouch)*(1-.19*this.turn)*scale
    this.duty=.54-.202*jog-.105*run+.063*a.crouch
    const lastShift=this.shift
    this.shift=.033*(1-run)
    this.phase+=lastShift-this.shift
    this.spread=(.078+.034*a.crouch-.021*run)*scale
    this.centre=(-.129-.007*a.crouch+.021*run)*scale
    if(first&&a.runout){
      // The captured running leap leads with the right knee. Its heel
      // takes this contact. Do not replay a both-feet-at-rest launch.
      this.phase=.484-this.shift
    }else if(first){
      // Start with one real support. The other shoe departs from its idle
      // placement instead of teleporting into the middle of a swing.
      this.phase=.25-this.shift
      for(const [i,p] of this.feet.entries()){
        const q=off(a,a.yaw,(i?-.081:.081)*scale,(i?-.076:-.14)*scale-walked)
        Object.assign(p,q,{locked:i===0,valid:true,y:a.y,yaw:a.yaw,duty:this.duty})
      }
    }
    this.phase=(this.phase+Math.min(.16,(walked+Math.abs(turn)*.106)/(2*this.length)))%1
    for(let i=0;i<2;i++){
      const pin=this.feet[i],u=(this.phase+i*.5+this.shift)%1
      // Commit the approaching heel a little before touchdown. Acceleration
      // or a speed-dependent stride change must not move that landing.
      if(pin.locked)pin.duty=Math.min(pin.duty,this.duty)
      if(u>pin.duty)pin.locked=false
      const imminent=2*this.length*(1-u)<.052
      const landing=u<.17&&!pin.locked
      if((imminent||landing)&&!pin.prepared){
        const z=this.centre+this.length*(this.duty-2*(imminent?u-1:u))
        const q=off(a,a.yaw,(i?-1:1)*this.spread,z)
        const ground=g.floor(q.x,q.z,a.y+.243,.565)
        if(!isFinite(ground))continue
        Object.assign(pin,q,{y:ground,yaw:a.yaw,valid:true,prepared:true})
      }
      if(landing){
        pin.prepared=false;pin.locked=true;pin.duty=this.duty
        if(speed>.34)strike(i)
      }
    }
  }
  solve(a:Person,g:Ground,i:number,x:number,z:number,scale:number):FootPlan{
    const p=this.feet[i],sign=i?-1:1
    const u=(this.phase+i*.5+this.shift)%1
    const t=clamp(u/p.duty),flight=clamp((u-p.duty)/(1-p.duty))
    const approachNext=flight>.5
    const toHeel=2*this.length*(1-u)
    const ankleZ=this.centre+this.length*this.duty+toHeel*Math.exp(-((Math.max(0,toHeel-.049)/.099)**2))
    const saved=p.valid&&(!approachNext||p.prepared)
    const point=saved?local(a,a.yaw,p):{x:sign*this.spread,z:ankleZ}
    if(saved&&!p.locked&&!p.prepared){
      const extra=2*this.length*(u-p.duty)
      point.z+=extra*(1-Math.exp(-((Math.max(0,extra-.038)/.123)**2)))
      // The previous anchor can be much farther behind after braking.
      // Shed it progressively as the heel lifts.
      point.z+=((-.46+.138*a.crouch)*scale-point.z)*smooth((flight-.067)/.236)
    }
    const relativeYaw=saved?delta(p.yaw-a.yaw):0
    // Blend back into the captured swing only after lifting off, then
    // pre-position the heel on approach. Never fade out a standing foot
    // because its captured location diverged from a planted point.
    const free=smooth((flight-.066)/.255)*(1-smooth((flight-.52)/.386))
    const heading=smooth((1.09-Math.abs(relativeYaw))/.48)
    const start=smooth((this.progress-.205)/.795)
    let guide=(1-free)*heading
    let yaw=relativeYaw+sign*(.054+.062*a.crouch)
    const heel=-(.155-.078*this.run-.086*a.crouch)
    const toe=.564-.086*this.run+.041*a.crouch
    let pitch=approachNext?heel:heel*(1-smooth(t/.245))+toe*smooth((t-.62)/.38)
    const lift=Math.sin(Math.PI*flight)
    let clearance=lift*(.092+.106*this.run-.035*a.crouch)
    x+=(point.x/scale-x)*guide
    z+=(point.z/scale-z)*guide
    const homeX=sign*.081, homeZ=i?-.076:-.14
    if(!this.progress){
      x=homeX;z=homeZ;pitch=0;yaw=sign*.054;clearance=0;guide=1
    }else if(start<1&&i===1&&p.valid&&!p.locked){
      const origin=local(a,a.yaw,p)
      const take=start
      x=origin.x/scale+(x-origin.x/scale)*take
      z=origin.z/scale+(z-origin.z/scale)*take
      pitch=take*pitch;guide=1-(1-guide)*take
      clearance=clearance*smooth(this.progress/.43)
    }
    if(this.stop){
      // Return the two shoes in succession. A support changes its rest
      // placement only after the other foot has received the load.
      const step=clamp((this.stop-(this.next===i?0:.22))/.22)
      const weight=smooth((step-.14)/.72)
      const distance=Math.hypot(homeX-x,homeZ-z)
      x+=(homeX-x)*weight;z+=(homeZ-z)*weight
      guide+=(1-guide)*weight
      clearance=clearance*(1-step)+Math.min(.072,Math.max(.046,distance*.25))*Math.sin(Math.PI*step)
      pitch*=1-weight;yaw+=(sign*.054-yaw)*weight
    }
    const q=off(a,a.yaw,x*scale,z*scale)
    let ground=p.locked&&!this.stop?p.y:-Infinity
    for(const s of [-.05,.055,.155]){
      const toe=off(q,a.yaw+yaw,0,s*scale)
      const y=g.floor(toe.x,toe.z,a.y+.225,.53)
      if(y>ground)ground=y
    }
    // A swinging foot is already clear of its previous patch. Let it
    // follow the rising pelvis before its toe reaches the vertical face
    // instead of inheriting the entire change in floor on a single tick.
    if(!p.locked&&!this.stop&&ground<a.y&&isFinite(ground)){
      const sweep=smooth(flight/.29)*(1-smooth((flight-.68)/.29))
      ground+=Math.max(0,a.y+Math.min(0,this.supportLag)-ground)*sweep
    }
    return {x,z,yaw,locked:p.locked,pitch,guide,clearance,load:heading,
      height:isFinite(ground)?clamp((ground-a.y)/scale,-.17,.2):0}
  }
}
