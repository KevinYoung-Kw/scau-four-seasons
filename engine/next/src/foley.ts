// SPDX-License-Identifier: MIT
// Sounds are driven by simulation contacts. No audio clock advances gameplay.
// Original PCM provenance is preserved in content/audio/index.json.
import {Combustion} from '../../src/app/audio/engine'
import {PedalTrain} from '../../src/app/audio/pedals'
import type {Layer as FilterLayer} from '../../src/app/audio/landscape'

interface ListenerFrame {
  x:number; y:number; z:number; yaw:number
  transferring?:boolean;index?:number;sit?:number;speed?:number
  car:{
    x:number;y?:number;z:number;yaw?:number;pitch?:number;roll?:number;speed:number;side:number;brake:boolean;steer:number;kind:string
    grounded?:number;spin?:number;crank?:number;door?:number;vy?:number
    mount?:{id:string;kind:string;wheels:{radius:number}[];pedals?:unknown
      seats?:{door?:number;approach?:number[][]}[];doors?:{sill?:number[]}[]}
  }
  inside:boolean
  indoor:boolean
}
const counts:Record<string,number>={
  pavement:10,run:4,grass:6,earth:6,land:3,chair:1,close:2,unlatch:2,cloth:3,
  bounce:8,gymball:5,palm:5,pivot:4,canopy:4,stand:3,boards:5,bell:2
}
// Pipeline and runtime share the complete set, including the three beds.
export const foleyPCM=Object.freeze([
  'breeze-0','rolling-0','grit-0',
  ...Object.keys(counts).flatMap(group=>Array.from({length:counts[group]},(_,i)=>group+'-'+i))
])
// A source group is not an action. In this PCM bank stand is the bicycle
// kickstand and pull is a swimming stroke. Neither belongs on a park bench.
type Cut=[sample:string,level:number,pitch:number,delay?:number,seconds?:number,lowpass?:number]
const cues:Record<string,Cut[]>={
  pavement:[['pavement',.51,1]],
  run:[['run',.65,.99]],
  grass:[['grass',.43,1.03]],
  earth:[['earth',.45,.99]],
  crouch:[['pavement',.29,.91,0,.145,2750]],
  pivot:[['pivot',.21,.9,0,.14,5250]],
  boards:[['boards',.4,.95]],
  stair:[['boards',.376,.827,0,.178,3450],['stand',.073,.845,.009,.119,2150]],
  aisle:[['pavement',.344,.928,0,.164,2600]],
  jump:[['pavement',.33,1.13,0,.11],['cloth',.13,1.14,.025,.163,5200]],
  land:[['land',.666,.91],['cloth',.105,.9,.031,.212,4200]],
  palm:[['palm',.407,.93,0,.14,4900]],
  pull:[['cloth',.227,.91,0,.24,5500],['earth',.165,.84,.075,.13,3150]],
  cloth:[['cloth',.21,1.03,0,.275,5400]],
  chair:[['chair',.38,.91,0,.296,4200],['land',.155,.74,0,.144,920]],
  stand:[['cloth',.247,1.08,0,.209,5300]],
  mount:[['chair',.273,.97,0,.225,4050],['cloth',.113,1.08,.018,.202,3800]],
  saddle:[['stand',.254,1.04,0,.249,7550],['cloth',.124,1.08,.054,.182,5750]],
  release:[['stand',.198,.96,0,.248,7100]],
  bounce:[['bounce',.46,.978]],
  kick:[['gymball',.5,.84],['palm',.13,.883,0,.133]],
  throw:[['palm',.264,1.044,0,.13],['cloth',.084,1.2,0,.15]],
  unlatch:[['unlatch',.512,1.043,0,.345]],
  close:[['close',.651,.987]],
  crash:[['close',.67,.695],['land',.493,.617],['earth',.32,.86,.053,.168]],
  bump:[['land',.25,.79,0,.142,1250]],
  canopy:[['canopy',.157,.983]],
  bell:[['bell',.55,1]]
}
const foot=new Set(['pavement','run','grass','earth','crouch','pivot','boards','stair','aisle'])
const sat=(n:number)=>Math.max(0,Math.min(1,n))
const rand=(a:number,b:number)=>a+Math.random()*(b-a)
const aim=(p:AudioParam,v:number,t:number,k=.055)=>{p.setTargetAtTime(v,t,k)}
const tau=2*Math.PI

// Blend the last portion of a recorded bed back into the head. The circular
// splice lets independent tyre and wind playback rates change continuously.
function circular(c:AudioContext,clip:AudioBuffer){
  const s=clip.getChannelData(0)
  const blend=Math.min(Math.floor(clip.sampleRate*.31),s.length>>2)
  const n=s.length-blend
  const out=c.createBuffer(1,n,clip.sampleRate),a=out.getChannelData(0)
  a.set(s.subarray(0,n))
  for(let i=0;i<blend;i++){
    const theta=Math.PI*.5*i/(blend-1)
    a[i]=Math.cos(theta)*s[n+i]+Math.sin(theta)*s[i]
  }
  return out
}
type Sample={pcm:AudioBuffer;start:number}
// Some door releases have 130 ms of pre-roll. Detect the transient in
// decoded PCM and retain 6 ms for its attack. Never clip an ambient bed.
function sample(pcm:AudioBuffer,name:string):Sample{
  if(/^(canopy|rolling|breeze|grit)-/.test(name))return {pcm,start:0}
  const values=pcm.getChannelData(0)
  let peak=0
  for(let i=0;i<values.length;i++)peak=Math.max(peak,Math.abs(values[i]))
  const onset=values.findIndex(x=>Math.abs(x)>peak*.14)
  return {pcm,start:Math.max(0,onset/pcm.sampleRate-.006)}
}

function makeMix(c:AudioContext){
  function gain(dest:AudioNode,level=0){
    const g=c.createGain();g.gain.value=level;g.connect(dest)
    return g
  }
  function filter(dest:AudioNode,hz:number,type:BiquadFilterType='lowpass'){
    const f=c.createBiquadFilter()
    f.type=type;f.frequency.value=hz;f.Q.value=.48;f.connect(dest)
    return f
  }
  const output=gain(c.destination)
  const limit=c.createDynamicsCompressor()
  limit.threshold.value=-7;limit.ratio.value=5;limit.knee.value=8
  limit.attack.value=.004;limit.release.value=.18;limit.connect(output)
  const bus=filter(limit,16300),room=gain(limit)
  for(const [seconds,side,g] of [[.021,-.6,.53],[.036,.52,.408],[.067,.18,.266]]){
    const delay=c.createDelay(.08),pan=c.createStereoPanner()
    delay.delayTime.value=seconds;pan.pan.value=side
    bus.connect(delay).connect(pan).connect(filter(gain(room,g),3400))
  }
  const air=gain(bus),gust=gain(filter(bus,770,'highpass'))
  const car=c.createStereoPanner()
  car.connect(bus)
  const road=gain(filter(car,4700)),tread=gain(filter(car,825,'bandpass'))
  const grit=gain(filter(car,3300)),brakes=gain(filter(car,1590,'bandpass'))
  const electric=gain(car)
  // Retain the quiet electric traction tone. Mechanical shafts and the
  // bicycle use the project's dedicated motor and freewheel components.
  const motor=[[1,.593],[2.012,.24],[5.034,.072]].map(([ratio,level])=>{
    const osc=c.createOscillator()
    osc.frequency.value=60*ratio
    osc.connect(gain(electric,level));osc.start()
    return {osc,ratio}
  })
  return {output,bus,room,air,car,road,tread,grit,brakes,electric,motor,gust,gain,filter}
}
type Mix=ReturnType<typeof makeMix>
// The existing drive components accept a source factory. Excite their
// resonances with filtered road PCM instead of another ambient generator.
function texture(c:AudioContext,m:Mix,bed:AudioBuffer):FilterLayer{
  return (type,hz,rate,offset,pan,out=m.car)=>{
    const src=c.createBufferSource(),side=c.createStereoPanner()
    const level=m.gain(out),filter=m.filter(side,hz,type)
    src.buffer=bed;src.loop=true;src.playbackRate.value=rate
    side.pan.value=pan;side.connect(level)
    src.connect(m.gain(filter,3.8))
    src.start(c.currentTime,offset*bed.duration)
    return {level,filter,side,src}
  }
}

export class Foley {
  private ctx?:AudioContext
  private mix?:Mix
  private frame?:ListenerFrame
  private muted=false
  private bank=new Map<string,Promise<Sample|undefined>>()
  private ready=new Map<string,Sample>()
  private previous=new Map<string,number>()
  private hits=new Map<string,{t:number;x:number;z:number}>()
  private voices=0
  private air?:AudioBufferSourceNode
  private road?:AudioBufferSourceNode
  private grit?:AudioBufferSourceNode
  private material?:FilterLayer
  private engine?:Combustion
  private chain?:PedalTrain
  private at=-1
  private leaves=0
  private speed=0
  private crank=0
  private spin=0
  private grounded=0
  private airborne=0
  private changing=-1
  private gear=0
  private cartPhase=0
  private generation=0
  private lastCabin?:{x:number;z:number;y:number;index:number}
  private stride=0

  private volume(){
    const c=this.ctx
    if(c&&this.mix)aim(this.mix.output.gain,this.muted||document.hidden?0:.9,c.currentTime,.017)
  }
  mute(v:boolean){
    this.muted=v
    this.generation++
    this.volume()
  }
  unlock(){
    if(typeof AudioContext==='undefined')return
    if(!this.ctx){
      const c=this.ctx=new AudioContext({latencyHint:'interactive'})
      this.mix=makeMix(c)
      this.leaves=c.currentTime+rand(1.81,4.35)
      document.addEventListener('visibilitychange',()=>{this.generation++;this.volume()})
      this.volume()
      void this.prepare()
    }
    if(this.ctx.state!=='running')void this.ctx.resume().catch(()=>{})
  }
  private async prepare(){
    const c=this.ctx!,m=this.mix!
    const loop=async(name:string)=>{
      const decoded=await this.clip(name+'-0')
      if(!decoded)return
      const src=c.createBufferSource()
      src.buffer=circular(c,decoded.pcm);src.loop=true
      if(name==='breeze'){
        this.air=src;src.connect(m.air);src.connect(m.gust)
      }else if(name==='rolling'){
        this.road=src;src.connect(m.road);src.connect(m.tread);src.connect(m.brakes)
        this.material=texture(c,m,src.buffer)
      }else{
        this.grit=src;src.connect(m.grit)
      }
      src.start()
    }
    // Decode one working variation per immediate action before more takes.
    // A cold load should not turn the very first jump into late footsteps.
    const warm=['pavement','run','land','cloth','unlatch','close','palm','chair','grass','earth']
    await Promise.all([loop('breeze'),loop('rolling'),...warm.map(k=>this.clip(k+'-0'))])
    const rest=foleyPCM.slice(3)
    let cursor=0
    const worker=async()=>{while(cursor<rest.length)await this.clip(rest[cursor++])}
    await Promise.all([loop('grit'),worker(),worker(),worker()])
  }
  private clip(name:string){
    let task=this.bank.get(name)
    if(!task){
      const c=this.ctx!
      task=fetch('./fx/'+name+'.wav').then(async r=>{
        if(!r.ok)throw Error(String(r.status))
        const s=sample(await c.decodeAudioData(await r.arrayBuffer()),name)
        this.ready.set(name,s)
        return s
      }).catch(err=>{console.warn('Audio clip unavailable',name,err);return undefined})
      this.bank.set(name,task)
    }
    return task
  }
  private locate(x:number,z:number,reach:number){
    const f=this.frame
    if(!f)return {gain:1,pan:0,d:0}
    const dx=x-f.x,dz=z-f.z,d=Math.hypot(dx,dz)
    const pan=(Math.sin(f.yaw)*dz-Math.cos(f.yaw)*dx)/Math.max(1.4,d)
    const range=Math.max(0,d-.83)/reach
    return {gain:1/(1+range*range),pan:.87*pan,d}
  }
  private async hit(layer:Cut,level:number,pan:number,t:number,near:boolean){
    const c=this.ctx!,m=this.mix!,epoch=this.generation
    const [id,base,rate,delay=0,span=Infinity,tone=18000]=layer
    const n=counts[id]
    let i=Math.floor(Math.random()*n)
    if(n>1&&i===this.previous.get(id))i=(i+1)%n
    this.previous.set(id,i)
    const name=id+'-'+i
    const s=this.ready.get(name)??this.ready.get(id+'-0')??await this.clip(name)
    const late=c.currentTime-t-delay
    if(!s||late>.077||this.voices>=(near?22:13)||this.muted||document.hidden||epoch!==this.generation)return
    const src=c.createBufferSource(),g=c.createGain(),p=c.createStereoPanner()
    const pitch=rate*rand(.966,1.038)
    const start=Math.max(c.currentTime,t+delay)
    const offset=s.start+Math.max(0,late-.015)*pitch
    const duration=Math.min(span,(s.pcm.duration-offset)/pitch)
    if(duration<.018)return
    src.buffer=s.pcm;src.playbackRate.value=pitch
    const fade=Math.min(.036,duration*.26)
    const volume=base*level*rand(.945,1.048)
    g.gain.setValueAtTime(0,start)
    g.gain.linearRampToValueAtTime(volume,start+.002)
    g.gain.setValueAtTime(volume,start+duration-fade)
    g.gain.linearRampToValueAtTime(0,start+duration)
    p.pan.value=pan
    const filter=tone<16000||!near?m.filter(m.bus,near?tone:Math.min(5400,tone)):undefined
    src.connect(g).connect(p).connect(filter??m.bus)
    this.voices++
    src.onended=()=>{this.voices--;src.disconnect();g.disconnect();p.disconnect();filter?.disconnect()}
    src.start(start,offset)
    src.stop(start+duration+.002)
  }
  private horn(level:number,pan:number,t:number){
    const c=this.ctx!,p=c.createStereoPanner(),g=c.createGain()
    p.pan.value=pan
    const filter=this.mix!.filter(p,1570)
    g.connect(filter);p.connect(this.mix!.bus)
    g.gain.setValueAtTime(0,t)
    g.gain.linearRampToValueAtTime(.086*level,t+.018)
    g.gain.setTargetAtTime(.064*level,t+.021,.045)
    g.gain.setTargetAtTime(0,t+.238,.024)
    let active=2
    const heavy=this.frame?.car.mount?.kind==='bus'
    for(const hz of heavy?[281,358]:[392,483]){
      const reed=c.createOscillator()
      reed.type='sawtooth'
      reed.frequency.setValueAtTime(hz*1.021,t)
      reed.frequency.exponentialRampToValueAtTime(hz*.988,t+.236)
      reed.connect(g);reed.start(t);reed.stop(t+.425)
      reed.onended=()=>{reed.disconnect();if(!--active){g.disconnect();filter.disconnect();p.disconnect()}}
    }
  }
  play(kind:string,x:number,z:number,gain=1){
    const c=this.ctx
    if(!c||this.muted||document.hidden||gain<=0)return
    const f=this.frame,mount=f?.car.mount
    const bike=mount?.kind==='bike'||mount?.kind==='board'
    if(kind==='horn'&&bike)kind='bell'
    if(kind==='mount'&&bike)kind='saddle'
    if(kind==='stand'&&bike&&gain>=.9)kind='release'
    if(kind==='pavement'&&f?.indoor)kind='boards'
    const shoe=foot.has(kind),t=c.currentTime
    const {gain:distance,pan,d}=this.locate(x,z,shoe?1.76:kind==='horn'?19:kind==='bell'?12:
      kind==='crash'?10:kind==='canopy'?8:kind==='chair'||kind==='stand'?2.72:4)
    const near=d<1.1
    const level=distance*Math.min(1.5,gain)*(shoe&&!near?.67:1)
    if(level<.032)return
    // Do not suppress a local step because another person happens to step
    // nearby. A real landing owns the contact, replacing the heel strike.
    const contact=shoe||kind==='land'||kind==='jump'
    const label=contact?'foot':kind
    const key=near?'local/'+label:label+'/'+((Math.round(x)*149+Math.round(z)*47)&63)
    const last=this.hits.get(key)
    const gap=kind==='horn'?.3:kind==='bell'?.39:kind==='crash'?.26:shoe?.119:kind==='bounce'?.088:.054
    if(last&&t-last.t<gap&&Math.hypot(last.x-x,last.z-z)<(near?1.24:.86))return
    if(!near&&shoe){
      const tail=this.hits.get('crowd')
      if(tail&&t-tail.t<.058)return
      this.hits.set('crowd',{t,x,z})
    }
    this.hits.set(key,{t,x,z})
    if(kind==='horn')this.horn(level,pan,t)
    else for(const cut of cues[kind]??[])void this.hit(cut,level,pan,t,near)
  }
  private boarding(f:ListenerFrame){
    const c=f.car,m=c.mount,index=f.index??0
    const seat=m?.seats?.[index]
    if(!f.transferring||m?.kind!=='bus'||!seat?.approach?.length||
      (f.sit??0)>.055||Math.abs(c.speed)>.84){
      this.lastCabin=undefined;this.stride=0
      return
    }
    // Undo the moving chassis's yaw, bank and pitch first. Engine vibration
    // and a passenger turning on the spot should never count as distance.
    const dx=f.x-c.x,dz=f.z-c.z,dy=f.y-(c.y??0)
    const h=c.yaw??0,p=c.pitch??0,r=c.roll??0
    const right=dx*Math.cos(h)-dz*Math.sin(h),forward=dx*Math.sin(h)+dz*Math.cos(h)
    const height=dy*Math.cos(p)+forward*Math.sin(p)
    const y=height*Math.cos(r)-right*Math.sin(r)
    const x=right*Math.cos(r)+height*Math.sin(r),z=forward*Math.cos(p)-dy*Math.sin(p)
    const last=this.lastCabin
    this.lastCabin={x,y,z,index}
    if(!last||last.index!==index)return
    const moved=Math.hypot(last.x-x,last.z-z)
    if(moved>.263||moved<.001)return
    const path=seat.approach
    const sill=seat.door===undefined?undefined:m.doors?.[seat.door]?.sill
    const cabin=sill?path[1]:path[0]
    if(!cabin||!cabin[1])return
    const stair=sill?Math.abs(x)>Math.abs(cabin[0])-.06&&Math.abs(z-sill[2])<.52:y<cabin[1]-.01
    if(stair){
      // At a stair the leading foot takes weight before the upward root
      // motion completes. The same crossing releases the heel on reversal.
      let base=0
      for(const top of sill?[sill[1],cabin[1]]:[cabin[1]]){
        const strike=base+(top-base)*.107
        if((last.y<strike&&y>=strike)||(last.y>=strike&&y<strike))this.play('stair',f.x,f.z,.88)
        base=top
      }
      this.stride=0
    }else if(y>=cabin[1]-.036&&(f.speed??0)>.18){
      this.stride+=moved
      if(this.stride>.39){
        this.stride-=.39
        this.play('aisle',f.x,f.z,.768)
      }
    }
  }
  update(f:ListenerFrame){
    const switched=this.frame?.car!==f.car
    this.frame=f
    const c=this.ctx,m=this.mix
    if(!c||!m||c.state!=='running')return
    if(switched){this.generation++;this.hits.clear();this.lastCabin=undefined;this.stride=0}
    const t=c.currentTime,dt=t-this.at
    if(dt<.019&&!switched)return
    this.at=t
    this.boarding(f)
    const car=f.car,mount=car.mount,v=Math.abs(car.speed),kind=mount?.kind??'car'
    const cycle=!!mount?.pedals,cart=kind==='cart',small=kind==='bike'||kind==='board'||kind==='trike'
    const coach=mount?.id==='coach',heavy=coach||kind==='tractor'||mount?.id==='hsparcel42'
    const combustion=heavy||kind==='race'||['wagon','sedan','hatch','fastback'].includes(mount?.id??'')
    const inside=f.inside&&mount?.id!=='s76zijing'
    const seal=inside?1-(car.door??0):0
    const pos=this.locate(car.x,car.z,7.8),near=f.inside?1:pos.gain
    const support=sat((car.grounded??4)/(mount?.wheels.length??4))
    const touch=sat(v/(small?2.1:cart?1.4:4.8))*support
    const rough=car.kind==='grass'?.51:car.kind==='water'?.71:car.kind==='earth'?.83:0
    const skid=sat(Math.max(0,Math.abs(car.side)-.28)*.53+Math.abs(car.steer)*v*.063)
    const spin=car.spin??0,crank=car.crank??0
    if(switched||dt>.29||dt<=0){
      this.grounded=support;this.speed=v;this.crank=crank;this.spin=spin;this.airborne=0
      this.cartPhase=0;this.gear=0
    }
    const delta=Math.max(.001,dt)
    const load=sat((v-this.speed)/(5.1*delta)),brake=car.brake?sat((this.speed-v)/(5.3*delta)):0
    const turns=Math.min(24,Math.abs(spin-this.spin)/delta/tau)
    const pedalRate=(crank-this.crank)/delta/tau
    if(!support)this.airborne+=delta
    else{
      if(!this.grounded&&this.airborne>.109)this.play('bump',car.x,car.z,sat(this.airborne*2+.36))
      this.airborne=0
    }
    if(cart&&support&&v>.35){
      const before=this.cartPhase
      this.cartPhase+=Math.abs(spin-this.spin)*(mount?.wheels[0].radius??.038)/Math.min(.874,.334+.192*v)
      if(Math.floor(before)!==Math.floor(this.cartPhase))this.play(rough?'grass':'pavement',car.x,car.z,.4)
    }
    this.grounded=support;this.speed=v;this.spin=spin;this.crank=crank
    aim(m.bus.frequency,(f.indoor?10200:16800)*(1-.709*seal),t,.112)
    aim(m.room.gain,f.indoor?(inside?.065:.19):.013,t,.122)
    aim(m.air.gain,(inside?.021:f.indoor?.033:.076)*(1+.12*Math.sin(.52*t)),t,.55)
    aim(m.gust.gain,near*sat(v/16)*(inside?.053:.162),t,.164)
    if(this.air)aim(this.air.playbackRate,.817+.071*Math.sin(.43*t),t,.58)
    if(t>this.leaves&&!f.inside&&!f.indoor){
      this.leaves=t+rand(6.7,13.1)
      this.play('canopy',f.x+rand(-7,7),f.z+rand(-7,7))
    }
    aim(m.car.pan,f.inside?0:pos.pan,t)
    const weight=cart?.41:cycle?.49:small?.64:heavy?1.15:1
    const tyre=near*touch*weight*(1-.28*seal)
    if(this.road)aim(this.road.playbackRate,.649+Math.min(1.11,v*.034+turns*.012),t,.084)
    if(this.grit)aim(this.grit.playbackRate,.736+Math.min(.88,v*.044),t,.122)
    aim(m.road.gain,tyre*(.112+.008*v)*(1-.39*rough),t,.083)
    aim(m.tread.gain,tyre*(.62*skid+.177*rough),t,.056)
    aim(m.grit.gain,tyre*(.51*rough+(cart?.22:.022)),t,.083)
    aim(m.brakes.gain,tyre*(.49*brake+.071*skid),t,.039)
    // The archived drivetrain components are driven by measured wheel and
    // crank motion. A stationary crank on a spinning bicycle runs the hub.
    if(this.material&&cycle&&!this.chain)this.chain=new PedalTrain(c,m.car,this.material,aim,t)
    if(this.chain)this.chain.bed({
      tick:0,inside:false,under:false,wind:0,rain:0,current:0,rpm:0,speed:v,tyre:touch,skid,pan:pos.pan,vehicle:near,
      rolling:cycle?{turns,load,wind:v,wet:rough,coast:false,
        pedals:{crank:pedalRate,hub:Math.abs(pedalRate)<.015?turns:0,rear:true,ground:!!support}}:undefined
    },cycle?near:0,t)
    if(this.material&&combustion&&!this.engine)this.engine=new Combustion(c,m.car,this.material,aim,t)
    const scale=heavy?3.84:kind==='race'?8.4:6.8
    if(v>(this.gear+1)*scale&&this.gear<5){this.gear++;this.changing=t}
    else if(v<this.gear*scale-.84&&this.gear>0)this.gear--
    const rpm=(heavy?654:785)+(heavy?1510:kind==='race'?6250:3470)*sat(v/scale/(1+this.gear*.74))
    this.engine?.bed(combustion?{rpm,gear:this.gear+1,load:t-this.changing<.14?.035:load,heavy,inside}:undefined,
      near*(inside||v>.09?1:0),t)
    const electric=!cycle&&!cart&&!combustion
    aim(m.electric.gain,electric?near*sat(v/.98)*(.009+.018*load+.007*sat(v/14)):0,t,.064)
    for(const {osc,ratio} of m.motor)
      aim(osc.frequency,(small?96+turns*18:54+turns*27)*ratio,t,.055)
  }
}
