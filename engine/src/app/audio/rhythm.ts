// SPDX-License-Identifier: MIT
import {HZ} from '../../kernel/protocol'
import {seconds,type Deck} from '../../systems/rhythm/session'
import {tunes,type Song} from '../../systems/rhythm/songs'
import type {Records} from './records'

// Capture just the transport and recent responses. Live audio and camera
// takes play the same mastered stereo recording, never synthesized melody.
export function musicFrame(d:Deck|undefined,tick:number){
  if(!d)return
  const r=d.round
  return {opened:d.opened,round:r?.cause,song:d.songs[d.index],elapsed:r?seconds(r,tick):0,
    phase:r?r.paused?'paused':r.finished?'result':'live':'preview',
    full:r?.misses===0,recent:r?.recent,attacks:r?.attacks}
}
export type MusicFrame=ReturnType<typeof musicFrame>

type FX='rim'|'strike'|'stars'|'flip'
// Short, dry shell attack, and a diffused high-frequency tail. No melodic
// layer on top of the licensed track. Mono return, panned per hand.
function strike(ctx:BaseAudioContext,type:FX){
  const extent=type==='stars'?.42:type==='flip'?.16:.106,rate=44100
  const b=ctx.createBuffer(1,Math.round(extent*rate),rate),p=b.getChannelData(0)
  let seed=324938,prev=0,lp=0
  const s=Math.sin,decay=Math.exp
  for(let i=0;i<p.length;i++){
    seed=(Math.imul(1664525,seed)+1013904223)>>>0
    const t=i/rate,cycle=t*Math.PI*2,u=seed/2147483648-1,high=u-prev
    lp+=.3*(u-lp);prev=u
    let sample=0
    if(type==='stars'){
      const ring=[1921,2892,3863,5789]
      for(let k=0;k<4;k++){
        const a=t-k*.035
        if(a>=0)sample+=.21*s(2*Math.PI*a*ring[k])*decay(-a*13)*Math.min(1,a*450)
      }
    }else if(type==='flip'){
      sample=.46*(u-lp)*Math.sin(Math.PI*t/extent)**3*decay(-t*6)
        +.17*s(cycle*(1180-2600*t))*decay(-t*46)
    }else{
      const snap=.23*high*decay(-t*230)+.47*(u-lp)*decay(-t*64)
      const pop=.32*s(cycle*(710+300*decay(-t*190)))*decay(-t*128)+.24*s(cycle*1713)*decay(-t*143)
      const tail=.17*s(cycle*3280)*decay(-t*75)+.09*s(cycle*4166)*decay(-t*62)
      sample=type==='rim'?pop+snap*.3:snap+pop+tail
    }
    p[i]=sample*Math.min(1,i/12,(p.length-i)*.006)
  }
  return b
}

export class RhythmBand{
  private bank=new Map<FX,AudioBuffer>()
  private mix?:GainNode
  private source?:AudioBufferSourceNode
  private playing?:number
  private deck?:number
  private song?:Song
  private phase=''
  private epoch=0
  private last=-1
  private lastKey=-1
  private resets=0
  private drift=0
  constructor(private c:BaseAudioContext,private output:AudioNode,private records:Records){}
  inspect(){
    return {song:this.song,phase:this.phase,attached:!!this.source,realignments:this.resets,
      deviationMs:Math.round(1000*this.drift)}
  }
  private fade(now:number){
    if(this.mix){
      this.mix.gain.cancelScheduledValues(now)
      this.mix.gain.setTargetAtTime(0,now,.008)
    }
    this.source?.stop(now+.05)
    this.mix=undefined;this.source=undefined
  }
  stop(now=this.c.currentTime){
    this.fade(now)
    this.phase='';this.deck=undefined;this.playing=undefined;this.last=-1;this.lastKey=-1
    this.song=undefined
  }
  private fx(type:FX,time:number,level:number,pan=0,rate=1){
    if(!this.mix)return
    const c=this.c
    let buffer=this.bank.get(type)
    if(!buffer){buffer=strike(c,type);this.bank.set(type,buffer)}
    const src=c.createBufferSource(),g=c.createGain()
    src.buffer=buffer;src.playbackRate.value=rate;g.gain.value=level
    src.connect(g)
    if(pan){
      const p=c.createStereoPanner();p.pan.value=pan
      g.connect(p).connect(this.mix)
    }else g.connect(this.mix)
    src.start(time)
  }
  update(frame:MusicFrame,tick:number,now=this.c.currentTime){
    if(!frame){if(this.deck!==undefined)this.stop(now);return}
    const {opened,round,song,phase,elapsed,recent,attacks}=frame,chart=tunes[song]
    const changed=opened!==this.deck||song!==this.song||round!==this.playing||phase!==this.phase
    const live=phase==='live',preview=phase==='preview'
    this.drift=!changed&&live&&this.source?now-this.epoch-elapsed:0
    const jump=Math.abs(this.drift)>.098
    if(changed||jump){
      this.fade(now)
      this.phase=phase;this.deck=opened;this.song=song;this.playing=round
      this.last=recent?.at(-1)?.tick??-1
      this.lastKey=attacks?.at(-1)?.tick??-1
      if(changed)this.resets=0
      if(jump)this.resets++
      if(phase==='paused')return
      this.mix=this.c.createGain()
      this.mix.connect(this.output)
      if(jump)this.mix.gain.setValueAtTime(0,now).linearRampToValueAtTime(1,now+.021)
      if(phase==='result'){
        if(frame.full)this.fx('stars',now,.47)
        return
      }
      if(preview)this.fx('flip',now,.23)
    }
    if(!(preview||live)||!this.mix)return
    const buffer=this.records.get(song)
    if(buffer&&!this.source){
      const src=this.source=this.c.createBufferSource()
      src.buffer=buffer
      const fader=this.c.createGain()
      src.connect(fader).connect(this.mix)
      if(preview){
        const loop=chart.preview,period=chart.beat*32
        src.loopStart=loop;src.loopEnd=loop+period;src.loop=true
        fader.gain.setValueAtTime(0,now).linearRampToValueAtTime(.48,now+.24)
        src.start(now,loop)
      }else{
        this.epoch=now-elapsed
        fader.gain.setValueAtTime(0,now).linearRampToValueAtTime(.99,now+.009)
        const at=elapsed+this.records.offset/1000
        src.start(now+Math.max(0,-at),Math.min(buffer.duration,Math.max(0,at)))
        if(elapsed<.1)for(let i=0;i<4;i++)this.fx('rim',now+chart.beat*i,.20,0,i===3?1.16:.9)
      }
    }
    if(attacks?.length&&this.lastKey<attacks.at(-1)!.tick){
      for(const key of attacks){
        if(key.tick<=this.lastKey||tick-key.tick>HZ*.12)continue
        const side=key.lane<4?1:-1
        this.fx(key.hit?'strike':'rim',now,key.hit?.3:.103,side*.34,1+side*.055)
      }
      this.lastKey=attacks.at(-1)!.tick
    }
    if(!recent?.length||this.last>=recent.at(-1)!.tick)return
    for(const h of recent){
      if(h.tick<=this.last||h.grade==='miss'||tick-h.tick>HZ*.12)continue
      if(h.combo>0&&h.combo%50===0)this.fx('stars',now+.022,.27)
    }
    this.last=recent.at(-1)!.tick
  }
}
