// SPDX-License-Identifier: MIT
import type {ExtraHost} from '../../src/app/extraApi'
import type {Burst} from './match'
import type {Pulse} from '../../src/systems/acoustics'
import {atHeight} from './rules'
import {dist} from '../../src/kernel/math'

const chime=(hz:number,end:number,level:number,duration:number,delay=0,grain=false):Pulse=>
  ({kind:grain?'noise':'tone',hz,end,level,duration,delay})

const effects:Record<Burst['kind'],Pulse[]>={
  hit:[chime(725,390,.15,.08),chime(2320,740,.23,.118,.014,true)],
  shot:[chime(467,88,.36,.126),chime(2040,414,.58,.118,.012,true)],
  tag:[chime(652,704,.14,.11),chime(934,986,.16,.145,.085)],
  loot:[chime(618,468,.09,.064),chime(855,870,.09,.081,.05)],
  aid:[chime(464,639,.11,.135),chime(811,873,.13,.126,.104)],
  land:[chime(625,286,.19,.35,0,true),chime(195,94,.15,.18)],
  start:[chime(688,776,.092,.15),chime(305,217,.08,.34,0,true)],
  extract:[chime(712,710,.16,.11),chime(944,944,.13,.11,.15)],
  empty:[chime(311,136,.11,.081)],
  zone:[chime(584,369,.112,.25),chime(584,369,.097,.25,.32)]
}
export function soundEffects(h:ExtraHost){
  const w=h.world,bus=h.sound
  let id=0
  return (event:Burst)=>{
    if(!bus.enabled||event.kind==='shot'&&!event.id)return
    const local=event.kind!=='shot',ear=atHeight(w.actor.p,1.48),from=local?ear:event.p
    if(!local&&dist(ear,from)>37)return
    const muffled=!local&&!!w.physics.cast(ear,from,.04,['player','kit.wave'])
    const mix=h.placement(ear,w.actor.yaw,from,muffled)
    const parts=event.kind==='hit'&&event.id?[chime(1196,949,.11,.076),chime(721,892,.089,.076,.058)]:effects[event.kind]
    bus.remote({tick:w.state.tick,id:++id,label:'field.'+event.kind,parts,...mix})
  }
}
