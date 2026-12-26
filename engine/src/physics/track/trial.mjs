// SPDX-License-Identifier: MIT
// One constructor for interactive runs, deterministic replays and batch
// sweeps. Every restart creates fresh supports, ballast and crush history.
import {crashStart,testCourse} from './vehicle.mjs'
import {pairStart} from './world.mjs'
import {CrushFace} from './barrier.mjs'
import {Rider} from './rider.mjs'

export function trial(id,kmh,{lane=0,overlap=null,target,mode,rider,gate,deformable,wet=false,massKg,targetMassKg}={}){
  if(!target&&targetMassKg!=null)throw Error('固定壁障没有目标车质量')
  const setup=target?pairStart(testCourse,id,target,kmh,mode,overlap??.5,massKg,targetMassKg):
    {car:crashStart(id,lane,kmh,overlap,massKg)}
  const {car,other}=setup
  car.wet=wet
  if(other)other.wet=wet
  if(gate&&!other&&lane>=0&&lane<3){
    car.s=94-car.p.nose+car.cg-1.18
    car.towSpeed=kmh/3.6
  }
  if(deformable&&!other&&(lane===0||lane===2))car.fixture=new CrushFace(testCourse,lane===2)
  if(rider&&car.p.rider)car.rider=new Rider(car)
  return setup
}

// Tow only up to contact. A manual takeover can cancel the tow beforehand.
export function approach(car){
  if(car.towSpeed&&car.peakImpact<=.2)car.setSpeed(car.towSpeed)
}
