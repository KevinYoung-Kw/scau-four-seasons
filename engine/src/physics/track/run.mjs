// SPDX-License-Identifier: MIT
// Shared by the interactive worker, offline frame capture and the
// single-thread fallback. Inputs and measurements are sampled per step.
import {Vehicle,dt} from './vehicle.mjs'
import {trial,approach} from './trial.mjs'
import {incoming} from './mass.mjs'
import {SectionHistory} from './signal.mjs'

// Shared start grid for the lab controls, worker, replay and headless
// regression runs. Speeds are measured roll-in conditions, in m/s.
export function courseStart(test){
  switch(test){
    case 0:return {x:0,s:0,speed:12}
    case 1:return {x:-19,s:44,speed:21}
    case 2:return {x:-17.5,s:-5,speed:80/3.6}
    case 3:return {} // trial() places each model relative to the barrier.
    default:throw Error('未知试车工况 '+test)
  }
}

export class Run{
  constructor(config){
    const {test,model,kmh,wet,auto,x,s,speed}=this.config=config
    if(test===3){
      const {car,world,other}=trial(model,kmh,config)
      this.car=car;this.world=world;this.other=other
      if(!auto){
        car.u=0;car.setSpeed(0);other?.setSpeed(0)
        if(other?.tow)other.tow=null
      }
    }else{
      const car=this.car=new Vehicle(model,x,s)
      car.wet=wet
      if(auto)car.setSpeed(speed)
    }
    if(config.lite||config.realtime)for(const car of [this.car,this.other]){
      if(!car)continue
      car.lite=car.debris.lite=true
      car.realtime=!!config.realtime
    }
    this.history=new SectionHistory()
    this.stats={peak:0,dist:0,impulse:0,incident:null,firstHit:null}
    this.hitTime=null;this.brakeStart=null
  }
  step(controls){
    const {car,world,other,stats,hitTime}=this,{test,mode}=this.config
    const t=car.steps*dt,auto=controls.auto
    let {brake,drive,steer}=controls
    if(auto){
      drive=0
      steer=test===1&&t>.35&&t<3.45?.86*Math.sin((t-.35)*2*Math.PI/3.1):0
      brake=+(test===2&&car.s>=5 || test===0&&t>4.25 || test===1&&t>3.65 || test===3&&!other?.p.trolley&&hitTime!=null&&t-hitTime>.44)
      approach(car)
    }
    if(brake&&this.brakeStart==null)this.brakeStart=car.s
    const input={brake,steer,drive}
    const before=test===3&&!stats.incident?incoming(car,other):null
    if(world){
      const brakes=auto&&mode==='opposed'&&hitTime!=null&&t-hitTime>.56
      for(const hit of world.step([input,brakes?{brake:1}:undefined]))stats.impulse+=hit.impulse
    }else car.step(input)
    if(before&&(car.peakImpact>.2||world?.contacts.length))stats.incident=before
    this.history.record(car.structure.frame.shell)
    if(hitTime==null&&car.peakImpact>.2){
      this.hitTime=t
      stats.firstHit=car.steps
    }
    if(this.brakeStart!=null&&car.speed>.08)stats.dist=Math.max(stats.dist,car.s-this.brakeStart)
    for(const w of car.wheels)stats.peak=Math.max(stats.peak,w.travel)
  }
}
