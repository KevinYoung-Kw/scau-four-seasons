// SPDX-License-Identifier: MIT
import type {RoomEvent} from './types'
import {click,type Cue} from '../systems/acoustics'
import {clamp} from '../kernel/math'

/** One familiar UI tap. A second, soft note marks an actual arrival or
 * invitation, never a roster refresh, timer tick or repeated network frame. */
export function roomCue(kind:'arrival'|'invite',tick:number):Cue{
  const cue=click(),invite=kind==='invite'
  cue.tick=tick;cue.label='room.'+kind;cue.gain=.7
  cue.parts[0].level=.028
  const notes=invite?[659.26,987.77]:[493.88,659.26]
  notes.forEach((hz,i)=>cue.parts.push({kind:'tone',hz,end:hz*.998,
    attack:.007,level:i?.032:.026,delay:.018+i*.074,duration:i?.24:.13}))
  return cue
}

// Reuse the game's sample bank, mixer, recording and mute path. A remote hit
// is a presentation cue only: never inject a fabricated fact into solo play.
export function matchCue(event:RoomEvent,tick:number,distance:number,pan:number):Cue|undefined{
  const kick=event.kind==='kick',bird=event.kind==='swing'
  const whistle=event.kind==='whistle'
  if(!kick&&!bird&&!whistle&&event.kind!=='goal')return
  const speed=event.text==='轻吊'||event.text==='吊球'?.89:event.text==='扣杀'?1.13:1
  const cue:Cue={label:'room.'+event.kind,id:event.id,tick,pan:clamp(pan,-.82,.82),distance,
    gain:(whistle?.45:.8)/(1+distance*.044),occluded:false,cutoff:12000,parts:[]}
  if(kick||bird)cue.samples=[{group:bird?'shuttle':'bounce',gain:bird?.64:.32,speed:bird?speed:.82},
    {group:'cloth',gain:.06,speed:1.25,delay:.01}]
  else if(whistle)cue.parts=[{kind:'tone',hz:2150,end:2030,level:.055,duration:.159,delay:0,attack:.012},
    {kind:'tone',hz:2240,end:2090,level:.037,duration:.166,delay:0,attack:.009}]
  else cue.samples=[{group:'cloth',gain:.28,speed:.91}]
  return cue
}
