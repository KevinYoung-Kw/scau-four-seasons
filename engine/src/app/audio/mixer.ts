// SPDX-License-Identifier: MIT
import {RhythmBand} from './rhythm'
import {SoleBank} from './soles'
import {WaterBank} from './water'
import {Drive} from './drive'
import {Sampler,SoundLibrary} from './library'
import {Landscape,type Layer} from './landscape'
import {Reflections} from './room'
import {Voice} from './voices'
import {clamp} from '../../kernel/math'
import type {Cue,Bed,Pulse} from '../../systems/acoustics'

const maxVoices=20
const noiseFor=(ctx:BaseAudioContext)=>{
  const buffer=ctx.createBuffer(1,ctx.sampleRate*3,ctx.sampleRate)
  let seed=0x57a938
  const channel=buffer.getChannelData(0)
  for(let i=0;i<channel.length;i++){
    seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5
    channel[i]=(seed>>>0)/2147483648-1
  }
  return buffer
}

/** The mixer takes explicit times so a silent deterministic take can be
 * mixed at simulation time independently of frame capture wall time. */
export class Mixer{
  readonly band:RhythmBand
  private master:GainNode
  private soles:SoleBank
  private water:WaterBank
  private environment:BiquadFilterNode
  private room:Reflections
  private landscape:Landscape
  private drive?:Drive
  private texture:Layer
  private white:AudioBuffer
  private targets=new WeakMap<AudioParam,number>()
  private busy:number[]=[]
  private voices:Voice[]=[]
  private sweep=0
  readonly samples:Sampler
  private last=-1
  private paused=false
  played=0
  skipped=0
  peak=0
  constructor(private c:BaseAudioContext,library=new SoundLibrary(),private reuse=!('startRendering' in c)){
    this.samples=new Sampler(c,library)
    this.white=noiseFor(c)
    this.soles=new SoleBank(c)
    this.water=new WaterBank(c)
    const gain=(level:number)=>{
      const g=c.createGain();g.gain.value=level;return g
    }
    this.master=gain(.73)
    this.band=new RhythmBand(c,this.master,library.records)
    const safety=c.createDynamicsCompressor()
    safety.threshold.value=-11;safety.knee.value=9;safety.ratio.value=5.2
    safety.attack.value=.003;safety.release.value=.118
    // Leave normal listening levels untouched. Catch the first transient
    // of a large pile-up before the compressor finishes its attack.
    const protect=c.createWaveShaper(),curve=new Float32Array(4097)
    for(let i=0;i<curve.length;i++){
      const x=i/2048-1,u=Math.abs(x)
      curve[i]=u<=.64?x:Math.sign(x)*(.64+.3*Math.tanh((u-.64)/.3))
    }
    protect.curve=curve
    this.master.connect(safety).connect(protect).connect(c.destination)
    const low=this.environment=c.createBiquadFilter()
    low.type='lowpass';low.frequency.value=17800;low.Q.value=-2
    low.connect(this.master)
    const smooth=this.set.bind(this)
    this.room=new Reflections(c,low,smooth)
    const texture:Layer=(type,f,rate,offset,pan,out=low)=>{
      const src=c.createBufferSource(),level=gain(0),filter=c.createBiquadFilter(),side=c.createStereoPanner()
      filter.type=type;filter.frequency.value=f;filter.Q.value=.54
      src.buffer=this.white;src.loop=true;src.playbackRate.value=rate
      side.pan.value=pan;src.connect(filter).connect(side).connect(level).connect(out)
      src.start(0,offset)
      return {level,filter,side,src}
    }
    this.landscape=new Landscape(c,low,texture,smooth,this.samples)
    this.texture=texture
  }
  private set(param:AudioParam,value:number,t:number,rate=.066){
    const prev=this.targets.get(param)
    if(prev!==undefined&&Math.abs(prev-value)<1e-5)return
    this.targets.set(param,value)
    if(prev===undefined)param.setValueAtTime(value,t)
    else param.setTargetAtTime(value,t,rate)
  }
  mute(silent:boolean,t=this.c.currentTime){
    if(silent)this.band.stop()
    this.master.gain.setTargetAtTime(silent?0:.73,t,.012)
  }
  bed(b:Bed,paused:boolean,t=this.c.currentTime){
    if(this.voices.length&&t>=this.sweep){
      this.sweep=t+2
      this.voices=this.voices.filter(v=>{
        if(v.available+3>t)return true
        v.disconnect();return false
      })
    }
    if(this.last===b.tick&&this.paused===paused)return
    this.last=b.tick;this.paused=paused
    this.set(this.environment.frequency,b.under?684:17800,t,b.under?.067:.04)
    this.room.bed(b,t)
    this.landscape.bed(b,paused?.084:b.rolling?.shaft?.inside?.48:1,t)
    // Keep the idle graph small on foot. Defer stopping a source until
    // its smooth release has finished, including scheduled offline takes.
    const vehicle=!!b.rolling||b.rpm>0||b.tyre>0||(b.flight??0)>0
    if(vehicle&&!this.drive)this.drive=new Drive(this.c,this.environment,this.room.input,this.texture,this.set.bind(this),this.samples)
    if(this.drive){
      this.drive.bed(b,paused,t)
      if(!vehicle){this.drive.stop(t);this.drive=undefined}
    }
  }
  play(cue:Cue,time=this.c.currentTime){
    const t=time+(cue.label==='ui'?0:Math.min(.102,cue.distance/343))
    // A single simulation tick can report dozens of simultaneous contacts.
    // Count in simulation time also when offline scheduling runs ahead.
    this.busy=this.busy.filter(end=>end>time)
    const local=cue.distance<1.84||cue.label==='ui'
    if(this.busy.length>=(local?maxVoices:maxVoices-4)){this.skipped++;return}
    this.landscape.react(cue,t)
    const c=this.c,ui=cue.label==='ui'
    // Keep stereo water, UI and unusually large chords off the shared
    // mono paths. A full cache never causes a sound to be skipped.
    const pool=this.reuse&&!ui&&!cue.liquid&&cue.parts.length<=8
    let voice=pool?this.voices.find(v=>v.available<=time):undefined
    if(!voice){
      voice=ui?new Voice(c,this.master):new Voice(c,this.environment,this.room.input)
      if(pool&&this.voices.length<maxVoices)this.voices.push(voice)
    }
    voice.position(clamp(cue.pan,-1,1),cue.cutoff,cue.gain,t)
    let end=t,recorded=false
    for(const take of cue.samples??[]){
      const buffer=this.samples.read(take,cue.id^(cue.tick*47))
      if(!buffer)continue
      recorded=true
      const src=c.createBufferSource(),level=voice.layer().gain
      const start=t+(take.delay??0),duration=buffer.duration/(take.speed??1)
      src.buffer=buffer;src.playbackRate.value=take.speed??1
      level.gain.setValueAtTime(take.gain,start)
      src.connect(level)
      src.start(start)
      end=Math.max(end,start+duration)
    }
    // Sampled events replace the fallback. A court bounce must never
    // include the procedural bounce as a second impact.
    if(!recorded&&cue.sole){
      const src=c.createBufferSource(),level=voice.layer().gain
      src.buffer=this.soles.read(cue.sole)
      src.playbackRate.value=cue.sole.speed
      if(pool)level.gain.setValueAtTime(cue.sole.gain,t)
      else level.gain.value=cue.sole.gain
      src.connect(level)
      src.start(t)
      end=t+src.buffer.duration/cue.sole.speed
    }
    if(!recorded&&cue.liquid){
      const src=c.createBufferSource(),level=voice.layer().gain
      src.buffer=this.water.read(cue.liquid)
      level.gain.value=cue.liquid.gain
      src.connect(level)
      src.start(t)
      end=Math.max(end,t+src.buffer.duration)
    }
    if(!recorded)for(const [i,part] of cue.parts.entries()){
      this.pulse(part,voice,t,((Math.imul(cue.id+1,19329)+i*809)>>>0)%1847/1000)
      end=Math.max(end,t+part.delay+part.duration)
    }
    // Leave the 5ms source release and filter tails intact. Never move
    // the panner of a far event which has not reached the listener yet.
    voice.available=end+.045
    // A silent impulse may still excite or suppress the ambient layer.
    if(end===t){if(!cue.samples?.length)this.played++;return}
    this.played++;this.busy.push(end)
    this.peak=Math.max(this.busy.length,this.peak)
  }
  private pulse(part:Pulse,voice:Voice,time:number,offset:number){
    const c=this.c,t=time+part.delay,end=t+part.duration
    const noise=part.kind==='noise'
    const layer=voice.layer(),env=layer.gain
    const attack=part.attack??(noise?.009:.0037)
    env.gain.setValueAtTime(0,t)
    env.gain.linearRampToValueAtTime(Math.max(.0001,part.level),t+attack)
    if(part.hold)env.gain.setValueAtTime(Math.max(.0001,part.level),t+attack+part.hold)
    env.gain.exponentialRampToValueAtTime(.00004,end)
    env.gain.linearRampToValueAtTime(0,end+.003)
    let frequency:AudioParam
    if(noise){
      const source=c.createBufferSource(),band=voice.noise(layer,part.q??.72,t)
      frequency=band.frequency
      source.buffer=this.white
      source.connect(band)
      source.start(t,offset);source.stop(end+.005)
    }else{
      const osc=c.createOscillator()
      frequency=osc.frequency;osc.connect(env);osc.start(t);osc.stop(end+.005)
    }
    frequency.setValueAtTime(part.hz,t)
    frequency.exponentialRampToValueAtTime(part.end,end)
  }
}
