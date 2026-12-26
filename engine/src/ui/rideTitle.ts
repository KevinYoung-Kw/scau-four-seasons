// SPDX-License-Identifier: MIT
import type {Entity} from '../content/schema'
import {HZ,type Vehicle} from '../kernel/protocol'
import {damageLevel,peakDamage} from '../physics/vehicleDamage'

const condition={minor:'轻损',moderate:'受损',heavy:'重损'}
export function damageCaption(v:Pick<Vehicle,'damage'>){
  const peak=peakDamage(v)
  return peak?condition[damageLevel(peak)]:''
}

/** A vehicle's model is stable across all of its assigned parking bays.
 * Keep access, number and geographic labels for the phone and search. */
export function vehicleTitle(e:Entity){
  const strap=e.view?.badge
  if(strap)return strap
  return {name:e.name,category:e.ride?.cabin?'汽车':e.ride?.pedals?'自行车':'电动车'}
}
export function titleFrame(start:number,now:number){
  const seconds=(now-start)/HZ
  if(seconds<0||seconds>=4.2)return
  const fade=Math.min(1,seconds/.22,(4.2-seconds)/.75)
  return {opacity:fade*fade*(3-2*fade),slide:7*(1-Math.min(1,seconds/.35))**3}
}
