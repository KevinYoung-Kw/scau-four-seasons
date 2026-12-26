// SPDX-License-Identifier: MIT
import type {Vec} from '../../content/schema'
import {clamp,wave} from '../../kernel/math'
import {Spring} from '../avatar/spring'

type Point={time:number;x:number;z:number;yaw:number}
// Nine physics ticks, and an exact number of frames at 30, 60 and 90 Hz.
// Differencing over a fixed interval avoids amplifying alternating tick counts.
const span=.1
function at(a:Point,b:Point,time:number){
  const t=clamp((time-a.time)/(b.time-a.time))
  return {x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t,yaw:a.yaw+wave(b.yaw-a.yaw)*t}
}
function lean(a:number,scale:number){
  return Math.sign(a)*clamp((Math.abs(a)-.18)/scale)
}

export class BinBalance{
  private id=''
  private path:Point[]=[]
  private drive=new Spring()
  private lateral=new Spring()
  private back=0
  private side=0
  reset(){
    this.id=''
    this.path.length=0
    this.drive.move(0,20,0,true)
    this.lateral.move(0,20,0,true)
    this.back=this.side=0
  }
  sample(id:string,center:Vec,yaw:number,dt:number){
    const path=this.path,last=path.at(-1),[x,,z]=center
    if(!last||id!==this.id||!Number.isFinite(dt)||dt>.25||Math.hypot(x-last.x,z-last.z)>Math.max(2,32*dt)){
      this.reset()
      this.id=id
      path.push({x,z,yaw,time:0})
    }else if(dt>0){
      const time=last.time+dt,start=time-2*span,mid=time-span
      path.push({x,z,yaw,time})
      while(path.length>2&&path[1].time<=start)path.shift()
      if(path[0].time<=start+1e-8){
        let i=1
        while(path[i].time<mid)i++
        const a=at(path[0],path[1],start),b=at(path[i-1],path[i],mid)
        // Differentiate in world space first. Constant-speed turns have
        // real lateral acceleration even when local speed never changes.
        const ax=(x-2*b.x+a.x)/(span*span),az=(z-2*b.z+a.z)/(span*span)
        const c=Math.cos(b.yaw),s=Math.sin(b.yaw),ease=1-Math.exp(-24*dt)
        // Filter before saturation so a late physics tick and its catch-up
        // cancel, even with different throttle and brake responses.
        this.drive.move(-ax*s-az*c,20,dt)
        this.lateral.move(-ax*c+az*s,20,dt)
        this.back+=(lean(this.drive.x,this.drive.x>0?5.5:8)-this.back)*ease
        this.side+=(lean(this.lateral.x,6.6)-this.side)*ease
      }
    }
    return {back:this.back,side:this.side}
  }
}
