// SPDX-License-Identifier: MIT
import type {World} from '../kernel/world'
import {HZ} from '../kernel/protocol'
import {ambience,click,portraitShutter,type Cue} from '../systems/acoustics'
import {soundBatch} from '../systems/soundBatch'
import {SoundLibrary} from './audio/library'
import {Mixer} from './audio/mixer'
import {musicFrame} from './audio/rhythm'
import {Hearing} from '../systems/hearing'
import {Pocket} from './audio/pocket'
import {maxSeconds,mixTake,type Take} from './audio/take'

/** Only an input gesture unlocks playback. The fixed simulation owns
 * contact timing, so leaning on a wall, teleporting, or changing display
 * frame rate cannot introduce phantom steps. */
export class AudioBus{
  enabled=true
  private ctx?:AudioContext
  private prepared?:AudioContext
  private mixer?:Mixer
  private take?:Take
  private muted=false
  readonly library=new SoundLibrary()
  prepare(...args:Parameters<SoundLibrary['prepare']>){
    const ready=this.library.prepare(...args)
    // Opening the output device can synchronously block the first input.
    // Do this during the loading screen, with no connected sources. Keep
    // gesture-only platforms on the original path if preparation fails.
    if(!this.ctx&&!this.prepared&&this.enabled&&!document.hidden&&typeof AudioContext!=='undefined'){
      try{
        const ctx=new AudioContext({latencyHint:'interactive'})
        this.prepared=ctx
        if(ctx.state==='running')void ctx.suspend().catch(()=>{})
      }catch{/* Some browsers require the initial gesture even to construct a context. */}
    }
    return ready
  }
  private readonly hearing=new Hearing()
  private readonly pocket=new Pocket()
  private heard?:ReturnType<Hearing['read']>
  private sample(){
    this.heard=this.hearing.read(this.w)
    return ambience(this.w,this.heard)
  }
  private readonly activate=()=>{
    if(!this.enabled||typeof AudioContext==='undefined'||this.muted)return
    const staged=this.prepared
    if(!this.ctx){
      this.prepared=undefined
      this.ctx=staged&&staged.state!=='closed'?staged:new AudioContext({latencyHint:'interactive'})
      this.mixer=new Mixer(this.ctx,this.library)
      this.mixer.bed(this.sample(),false)
    }
    // A key can arrive before the asynchronous suspend finishes. Queue
    // resume behind it while this gesture still has user activation.
    if(staged||this.ctx.state==='suspended')void this.ctx.resume().catch(()=>{})
  }
  constructor(private w:World){
    document.addEventListener('pointerdown',this.activate,true)
    document.addEventListener('keydown',this.activate,true)
    document.addEventListener('visibilitychange',()=>{
      this.muted=document.hidden
      this.mixer?.mute(this.muted||!this.enabled)
    })
    w.events.subscribe(events=>{
      if((!this.mixer||this.muted||!this.enabled)&&!this.take)return
      for(const sound of soundBatch(w,events))this.play(sound)
    })
  }
  remote(sound:Cue){this.play(sound)}
  private play(sound:Cue){
    if(this.take){
      if(this.take.events.length>=3072)this.take.overrun=true
      else this.take.events.push(sound)
    }
    if(this.enabled&&!this.muted)this.mixer?.play(sound)
  }
  handset(progress:number){
    const sound=this.pocket.move(progress,this.w.state.tick)
    if(sound)this.play(sound)
  }
  // A dry enamel tap with progressively wider overtones for scarce finds.
  // One existing mixer voice, never a new AudioContext or simulation sound.
  award(rank:'normal'|'rare'|'legendary'){
    if(!this.enabled||this.muted||!this.mixer)return
    const cue=click()
    cue.parts[0].level=.035
    const notes=rank==='normal'?[783.99,1174.66]:rank==='rare'?[659.26,987.77,1318.51]:[587.33,880,1174.66,1479.98]
    notes.forEach((hz,i)=>cue.parts.push({kind:'tone',hz,end:hz*.999,level:i===notes.length-1?.045:.031,
      duration:i===notes.length-1?.52:.24,attack:.007,delay:.03+i*.082}))
    this.mixer.play(cue)
  }
  // A cabinet consumes keystrokes before the document listener. This also
  // unlocks audio when an Agent opened the deck without a user gesture.
  gesture(){if(!this.ctx||this.ctx.state==='suspended')this.activate()}
  shutter(){if(this.enabled&&!this.muted)this.mixer?.play(portraitShutter())}
  click(){if(this.enabled&&!this.muted)this.mixer?.play(click())}
  toggle(){
    this.enabled=!this.enabled
    if(this.enabled)this.activate()
    this.mixer?.mute(!this.enabled||this.muted)
  }
  update(paused:boolean){
    if((!this.mixer||this.muted||!this.enabled)&&!this.take)return
    const b=this.sample()
    const music=musicFrame(paused?undefined:this.w.rhythm.active,b.tick)
    if(music)this.library.records.cue(music.song)
    else this.library.records.releaseSoon()
    const take=this.take
    if(take){
      if(b.tick-take.start>HZ*maxSeconds||take.beds.length>=2701)take.overrun=true
      else if(b.tick-take.beds.at(-1)!.tick>=3)take.beds.push(music?{...b,music:structuredClone(music)}:b)
    }
    if(this.enabled&&!this.muted&&this.mixer){
      this.mixer.bed(b,paused||!!music)
      this.mixer.band.update(music,b.tick)
    }
  }
  inspect(){
    const mix=this.mixer
    return {enabled:this.enabled,status:this.ctx?.state??'locked',played:mix?.played??0,
      peakVoices:mix?.peak??0,skipped:mix?.skipped??0,library:this.library.inspect(),records:this.library.records.status(),music:this.mixer?.band.inspect(),samples:{...mix?.samples.counts},bed:ambience(this.w,this.heard),probes:this.hearing.probes}
  }
  begin(){
    const b=this.sample()
    const music=musicFrame(this.w.rhythm.active,b.tick)
    this.take={start:b.tick,epoch:this.w.events.epoch,beds:[music?{...b,music:structuredClone(music)}:b],events:[]}
  }
  finish(){
    if(!this.take)throw Error('no-sound-take')
    const take=this.take
    this.take=undefined
    return mixTake(take,this.w.state.tick,this.w.events.epoch,this.library)
  }
}
