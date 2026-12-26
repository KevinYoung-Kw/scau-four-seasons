// SPDX-License-Identifier: MIT
import type {World} from '../kernel/world'
import type {Fact} from '../kernel/events'
import {cueFor,type Cue} from './acoustics'

/** Choose voices for one simulation step. Retain all original physics
 * facts, including a rider and both wheels entering the same volume.
 * Only the mix coalesces them. Unrelated bodies still make a splash. */
export function soundBatch(w:World,events:readonly Fact[]){
  const riding=w.actor.riding
  const travel=events.some(e=>e.type==='actor.travelled'||e.type==='actor.recovered')
  const local:Cue[]=[],other:Cue[]=[]
  for(const e of events){
    const transition=e.type==='water.entered'||e.type==='water.exited'
    if(e.subject==='player'){
      // The movement solver already plays the shoe at its contact. Keep
      // the event for rules, history and observers without a second voice.
      if(w.movement&&e.type==='actor.footstep')continue
      if(travel&&(transition||e.type.startsWith('swim.')||e.type.startsWith('dive.')||e.type==='actor.landed'))continue
      if(transition&&riding&&events.some(v=>v.subject===riding&&v.type===e.type&&v.target===e.target&&v.tick===e.tick))continue
    }
    const sound=cueFor(w,e)
    if(!sound)continue
    if(e.subject==='player'||e.target==='player'||sound.distance<1.84)local.push(sound)
    else other.push(sound)
  }
  // Keep command-order ties stable. A burst of distant impacts should
  // never consume the listener's reserved channels before the mix.
  if(other.length+local.length>16)other.sort((a,b)=>b.gain-a.gain||a.id-b.id)
  return local.concat(other).slice(0,24)
}
