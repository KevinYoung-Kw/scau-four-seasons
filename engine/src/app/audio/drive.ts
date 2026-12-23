// SPDX-License-Identifier: MIT
import {clamp} from '../../kernel/math'
import type {Bed} from '../../systems/acoustics'
import {breathe,type Layer} from './landscape'
import type {Smooth} from './room'
import {Combustion} from './engine'
import {PedalTrain} from './pedals'
import type {Sampler,SoundLoop} from './library'

/** Rolling, slip, electrical load and the air at the listener's ears
 * are separate signals. A released scooter carries only its own sounds. */
export class Drive{
  private motor?:{low:OscillatorNode;top:OscillatorNode;load:GainNode;tone:GainNode}
  private transmission?:PedalTrain
  private engine?:Combustion
  private sources:AudioScheduledSourceNode[]
  private wheels
  private tread
  private brakes
  private left
  private right
  private bike:StereoPannerNode
  private barrier:BiquadFilterNode
  private surface?:SoundLoop
  private grit?:SoundLoop
  private stream?:SoundLoop
  constructor(private c:BaseAudioContext,private out:AudioNode,room:AudioNode,private layer:Layer,private set:Smooth,private samples?:Sampler){
    const bike=this.bike=c.createStereoPanner()
    const low=this.barrier=c.createBiquadFilter()
    low.type='lowpass';low.frequency.value=17800;low.Q.value=-1.5
    bike.connect(low).connect(out)
    const spill=c.createGain()
    spill.gain.value=.31
    low.connect(spill).connect(room)
    this.wheels=layer('bandpass',606,.946,.129,0,bike)
    this.tread=layer('bandpass',1820,1.232,.714,.048,bike)
    this.brakes=layer('bandpass',1670,.811,.978,0,bike)
    const gust=c.createGain()
    this.left=layer('lowpass',296,.517,.129,-.64,gust)
    this.right=layer('lowpass',321,.468,.581,.64,gust)
    gust.connect(out)
    this.sources=[this.left.src,this.right.src,this.wheels.src,this.tread.src,this.brakes.src,
      breathe(c,gust.gain,.843,.13),breathe(c,gust.gain,2.139,.048)]
  }
  private electric(t:number){
    const c=this.c,low=c.createOscillator(),top=c.createOscillator(),tone=c.createGain(),load=c.createGain()
    tone.gain.value=0;load.gain.value=0
    // A few weak upper partials keep the rotating hum audible on a phone.
    low.setPeriodicWave(c.createPeriodicWave(new Float32Array(5),new Float32Array([0,1,.28,.14,.054])))
    // One oscillator cycle per wheel revolution. The chosen harmonic
    // orders shape a synthetic winding tone, not a model-specific pole
    // count. Sidebands share the same phase even during abrupt braking.
    const orders=new Float32Array(145)
    orders[36]=.085;orders[54]=.13;orders[72]=1
    orders[71]=orders[73]=.088
    orders[108]=.21;orders[144]=.10
    top.setPeriodicWave(c.createPeriodicWave(new Float32Array(orders.length),orders))
    low.connect(tone).connect(this.bike)
    top.connect(load).connect(this.bike)
    low.start(t);top.start(t)
    this.sources.push(low,top)
    this.motor={low,top,load,tone}
  }
  stop(t:number){
    for(const source of this.sources)source.stop(t+.85)
    for(const loop of [this.surface,this.grit,this.stream])loop?.src.stop(t+.85)
    this.transmission?.stop(t)
    this.engine?.stop(t)
  }
  bed(b:Bed,paused:boolean,t:number){
    const k=b.rolling,set=this.set,speed=b.speed
    const moving=clamp(speed/.82),dry=b.under?.1:1
    const velocity=Math.min(21,k?.turns??speed/.38/Math.PI)
    const f=paused?0:b.vehicle*dry
    const load=k?.load??b.rpm,throttle=k?.coast?0:load
    const electric=k?.shaft?.electric?k.shaft:undefined,combustion=electric?undefined:k?.shaft
    const cycle=!!k?.pedals,active=cycle||k?.cart||combustion?0:f*moving*(k?.coast?.14:1)
    const traction=b.field?.rolling??1
    // Keep the sustained hub and road bed below the short bell and
    // movement cues. Attenuate the source before the room send.
    const tyres=f*b.tyre*(k?.shaft?.7:.34),wind=paused?0:dry*Math.max(k?.wind??0,b.flight??0),wet=k?.wet??0
    if(cycle&&!this.transmission)this.transmission=new PedalTrain(this.c,this.bike,this.layer,set,t)
    if(!cycle&&!k?.cart&&!this.motor&&!combustion&&(k||speed))this.electric(t)
    if(combustion&&!this.engine)this.engine=new Combustion(this.c,this.bike,this.layer,set,t)
    this.engine?.bed(combustion,f,t)
    this.transmission?.bed(b,cycle?f:0,t)
    if(this.motor){
      const {low,top,tone,load:drive}=this.motor
      const drag=k?.retard??0
      // The same two sources can follow either the scooter hub or a
      // geared rotor. The cabin tone has two pulses per shaft turn and
      // the winding harmonic has eight, with less treble behind the glass.
      const shaftHz=electric?electric.rpm/60:0
      set(low.frequency,electric?2*shaftHz:43+18.4*velocity,t,.043)
      set(top.frequency,electric?shaftHz/9:velocity,t,.037)
      set(tone.gain,active*(electric?.68:.22)*(electric?.004+.014*electric.load+.005*b.rpm:
        .0015+.004*b.rpm+.008*throttle+.002*drag),t,.05)
      set(drive.gain,active*(electric?.68:.24)*(electric?(.0017+.007*electric.load)*(electric.inside?.73:1):
        .0001+.009*throttle+.005*drag+.0003*b.rpm),t,.048)
    }
    set(this.bike.pan,b.pan,t)
    set(this.barrier.frequency,k?.cutoff??17800,t,.052)
    const rough=clamp((1-traction)/.52)
    if(tyres>.003){
      this.surface??=this.samples?.loop('rolling',t,this.bike)
      if(rough)this.grit??=this.samples?.loop('grit',t,this.bike)
    }
    const rollRate=clamp(.748+speed*.039,.72,1.39)
    for(const loop of [this.surface,this.grit]){
      if(!loop)continue
      const mix=loop===this.grit?rough:1-.76*rough
      set(loop.src.playbackRate,rollRate,t,.092)
      set(loop.level.gain,tyres*mix*(cycle?.092:k?.shaft?(k.shaft.inside?.098:.155):.116),t,.083)
    }
    const flow=paused?0:dry*(b.flight??0)
    if(flow>.002)this.stream??=this.samples?.loop('breeze',t,this.out)
    if(this.stream){
      set(this.stream.src.playbackRate,.832+flow*.39,t,.118)
      set(this.stream.level.gain,flow*.245,t,.098)
    }
    set(this.wheels.filter.frequency,(k?.cart?668+18*k.turns:cycle?451+519*b.tyre:352+338*b.tyre)*traction,t,.082)
    set(this.wheels.level.gain,tyres*((this.surface?.24:1)*(cycle?.064:k?.shaft?.inside?.076:.097)+.021*wet),t,.052)
    set(this.tread.level.gain,tyres*traction*((this.surface?.36:1)*(cycle?.014:.022)+.05*wet),t,.084)
    set(this.brakes.level.gain,f*b.skid*(cycle?.038:.047),t,.055)
    set(this.brakes.filter.frequency,845+1190*b.tyre,t,.064)
    const air=flow&&this.stream?wind*.42:wind*(k&&!k.shaft?.21:1)
    set(this.left.level.gain,air*.196,t,.139)
    set(this.right.level.gain,air*.187,t,.139)
  }
}
