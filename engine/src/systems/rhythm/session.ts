// SPDX-License-Identifier: MIT
import type {Entity,Vec} from '../../content/schema'
import type {World} from '../../kernel/world'
import {HZ,type Cmd} from '../../kernel/protocol'
import {delta,dot,right,vadd} from '../../kernel/math'
import {twin,cabinetScale} from './dimensions'
import {attractIndex,keys,chart,type Mode,type Song} from './songs'

type Emit=(type:string,id:string,data:Record<string,unknown>,cause?:number)=>number
export type Deck={id:string;side:0|1;index:number;mode:Mode;songs:Song[];opened:number;round?:Round}
export type Judgement='perfect'|'good'|'late'|'miss'
export type Stroke={tick:number;lane:number;grade:Judgement;error:number;index:number;combo:number}
export type Round={
  song:Song;mode:Mode;start:number;cause:number;paused?:number;resumeBy?:number;finished?:number
  pressed:number[];judged:(Judgement|'hold'|null)[];offset:number[]
  combo:number;peak:number;points:number;hits:number;perfect:number;misses:number
  recent:Stroke[];attacks:{tick:number;lane:number;hit:boolean}[]
}
export const seconds=(r:Round,tick:number)=>((r.finished??r.paused??tick)-r.start)/HZ
export const windowSec=.165
export function grade(error:number):Judgement{
  const d=Math.abs(error)
  return d<=.066?'perfect':d<=.115?'good':d<=windowSec?'late':'miss'
}
const worth={perfect:100,good:75,late:45,miss:0}
export const trackOf=(r:Round)=>chart(r.song,r.mode)
export const total=(r:Round)=>Math.round(1000*r.points/trackOf(r).notes.length)
export const rank=(r:Round)=>total(r)>=97000?'S':total(r)>=88000?'A':total(r)>=74000?'B':total(r)>=54000?'C':'D'
type RhythmCmd=Extract<Cmd,{type:'rhythm'}>

/** Transient like a camera shot. Save files never re-open a half-played song.
 * The simulation owns the clock, chart, hold state and scoring, in ticks.
 * Every physical, touch or Agent input follows this same command path. */
export class Rhythm{
  readonly cabinets:Entity[]
  active?:Deck
  constructor(entities:Entity[],private emit:Emit){
    this.cabinets=entities.filter(e=>e.rhythm)
  }
  focus(w:World){
    const a=w.actor,s=w.state
    if(!this.cabinets.length||a.riding||a.seated||a.transition||a.held||a.loading||a.righting||
       a.tether||a.flight||a.water?.swimming||!a.grounded||s.badminton||s.football||s.training||s.social?.intro)return
    let best:{e:Entity;side:0|1;distance:number}|undefined
    for(const e of this.cabinets){
      const d=delta(a.p,e.p),cfg=e.rhythm!
      const scale=cabinetScale(e),base=twin.size[1]*scale/2
      if(Math.abs(d[1]+base)>.32)continue
      const yaw=e.yaw??0,u=right(yaw),normal:Vec=[Math.sin(yaw),0,Math.cos(yaw)]
      const front=twin.size[2]*scale/2
      const x=dot(d,u),z=dot(d,normal)-front,side=x<0?0:1
      if(z<0||Math.abs(x)>twin.size[0]*scale/2+.245)continue
      const pad=(side?1:-1)*twin.halfSpacing*scale,distance=Math.hypot(x-pad,z)
      if(distance>cfg.reach||best&&distance>=best.distance)continue
      const target=vadd(vadd(e.p,u,pad),normal,front+.08)
      target[1]+=twin.hub*scale-base
      if(w.physics.cast(vadd(a.p,[0,1.24,0]),target,.028,['player',e.id]))continue
      best={e,side,distance}
    }
    return best
  }
  open(w:World){
    const f=this.focus(w)
    if(!f||this.active)return false
    const id=f.e.id,side=f.side
    this.active={id,side,mode:0,index:attractIndex(side,f.e.rhythm!.songs.length),opened:w.state.tick,songs:f.e.rhythm!.songs.slice()}
    this.emit('rhythm.opened',id,{side})
    return true
  }
  close(reason:string){
    const d=this.active
    if(!d)return
    this.active=undefined
    this.emit('rhythm.closed',d.id,{reason,side:d.side,song:d.songs[d.index]},d.round?.cause)
  }
  command(c:RhythmCmd,tick:number){
    const d=this.active
    if(!d)return 'not-at-cabinet'
    const r=d.round
    switch(c.op){
      case 'exit':this.close('exit');return
      case 'level':case 'previous':case 'next':
        if(r&&!r.finished&&!r.paused)return 'song-playing'
        if(r?.paused)this.emit('rhythm.stopped',d.id,{song:r.song,side:d.side},r.cause)
        if(c.op==='level')d.mode=d.mode?0:1
        else d.index=(d.index+d.songs.length+(c.op==='next'?1:-1))%d.songs.length
        delete d.round
        this.emit('rhythm.selected',d.id,{song:d.songs[d.index],side:d.side,mode:d.mode})
        return
      case 'menu':
        if(r&&!r.finished)this.emit('rhythm.stopped',d.id,{song:r.song,side:d.side},r.cause)
        delete d.round
        return
      case 'play':{
        if(r&&!r.finished)return 'song-playing'
        const song=d.songs[d.index],t=chart(song,d.mode),size=t.notes.length
        const cause=this.emit('rhythm.started',d.id,{song,side:d.side,mode:d.mode,bpm:t.bpm,count:size})
        d.round={song,mode:d.mode,cause,start:tick,pressed:Array(8).fill(0),judged:Array(size).fill(null),
          offset:Array(size).fill(0),combo:0,peak:0,points:0,hits:0,perfect:0,misses:0,recent:[],attacks:[]}
        return
      }
      case 'pause':
        if(!r||r.paused||r.finished)return 'song-inactive'
        const pausedTrack=trackOf(r)
        for(let i=0;i<r.judged.length;i++){
          const n=pausedTrack.notes[i]
          if(r.judged[i]==='hold'&&r.pressed[n.lane]&&seconds(r,tick)>=n.at+n.length-.104)
            this.finishNote(d,r,i,tick,grade(r.offset[i]))
        }
        r.paused=tick
        r.pressed.fill(0);r.attacks.length=0
        this.emit('rhythm.paused',d.id,{song:r.song},r.cause)
        return
      case 'resume':
        if(!r?.paused)return 'song-inactive'
        // Resume at exactly the same beat. Allow fingers to return to a
        // sustain after a lost pointer, but do not award its tail for free.
        if(r.judged.includes('hold'))r.resumeBy=tick+Math.round(.155*HZ)
        r.start+=tick-r.paused
        for(const h of r.recent)h.tick+=tick-r.paused
        delete r.paused
        this.emit('rhythm.resumed',d.id,{song:r.song},r.cause)
        return
    }
    if(!r||r.finished||r.paused)return 'song-inactive'
    const lane=c.lane!,notes=trackOf(r).notes,time=seconds(r,tick)
    if(c.op==='up'){
      if(!r.pressed[lane])return
      r.pressed[lane]=0
      const i=notes.findIndex((n,j)=>n.lane===lane&&r.judged[j]==='hold')
      if(i>=0)this.finishNote(d,r,i,tick,time<notes[i].at+notes[i].length-.104?'miss':grade(r.offset[i]))
      return
    }
    if(r.pressed[lane])return
    r.pressed[lane]=tick
    if(notes.some((n,j)=>n.lane===lane&&r.judged[j]==='hold'))return
    let i=-1,smallest=windowSec
    for(let j=0;j<notes.length;j++){
      const n=notes[j],diff=Math.abs(n.at-time)
      if(n.lane!==lane||r.judged[j]||diff>smallest)continue
      i=j;smallest=diff
    }
    // A physical switch makes contact at the head of a sustain too.
    // Keep its short audio return separate from the eventual judgement.
    r.attacks.push({tick,lane,hit:i>=0})
    if(r.attacks.length>8)r.attacks.shift()
    if(i<0)return
    const n=notes[i]
    r.offset[i]=time-n.at
    if(n.length){
      r.judged[i]='hold'
      this.emit('rhythm.held',d.id,{song:r.song,lane,index:i},r.cause)
    }else this.finishNote(d,r,i,tick,grade(r.offset[i]))
  }
  private finishNote(d:Deck,r:Round,i:number,tick:number,mark:Judgement){
    const lane=trackOf(r).notes[i].lane
    const error=Math.round(r.offset[i]*1000)
    r.judged[i]=mark
    if(mark==='miss'){r.combo=0;r.misses++}
    else{r.hits++;r.combo++;r.points+=worth[mark];if(mark==='perfect')r.perfect++}
    r.peak=Math.max(r.combo,r.peak)
    r.recent.push({tick,lane,grade:mark,error,index:i,combo:r.combo})
    if(r.recent.length>8)r.recent.shift()
    this.emit('rhythm.note',d.id,{song:r.song,lane,index:i,grade:mark,error,combo:r.combo,score:total(r)},r.cause)
  }
  step(w:World){
    const d=this.active
    if(!d)return
    const tick=w.state.tick
    // Retain the chosen side until exit. A slide across the centre line
    // or a physics contact cannot silently send a song to the other side.
    if(this.focus(w)?.e.id!==d.id){this.close('away');return}
    const r=d.round
    if(!r||r.paused||r.finished)return
    const t=seconds(r,tick),track=trackOf(r)
    for(let i=0;i<track.notes.length;i++){
      const n=track.notes[i]
      if(n.at>t)break
      if(r.judged[i]==='hold'){
        const end=n.at+n.length
        if(!r.pressed[n.lane]&&r.resumeBy!==undefined&&(tick>=r.resumeBy||t>=end))
          this.finishNote(d,r,i,tick,'miss')
        else if(t>=end)this.finishNote(d,r,i,tick,grade(r.offset[i]))
      }
      if(!r.judged[i]&&t>n.at+windowSec){
        r.offset[i]=t-n.at
        this.finishNote(d,r,i,tick,'miss')
      }
    }
    if(t>=track.duration){
      r.finished=tick
      r.pressed.fill(0)
      this.emit('rhythm.finished',d.id,{song:r.song,side:d.side,mode:r.mode,score:total(r),combo:r.peak,hits:r.hits,
        perfect:r.perfect,misses:r.misses,rank:rank(r),seconds:track.duration},r.cause)
    }
  }
  inspect(w:World){
    const focus=this.focus(w),d=this.active,r=d?.round
    const playlist=focus?.e.rhythm?.songs.map(song=>{
      const {title,bpm,duration,level,notes,lanes}=chart(song,d?.mode??0)
      return {song,title,bpm,duration,level,count:notes.length,keys:lanes.map(l=>keys[l]),
        artist:'BarkTunes',charts:([0,1] as const).map(mode=>{
          const c=chart(song,mode)
          return {mode,level:c.level,count:c.notes.length,pads:c.lanes.length}
        })}
    })
    const next=r&&!r.finished?trackOf(r).notes.filter((_,i)=>!r.judged[i]).slice(0,4):[]
    return {near:focus?{id:focus.e.id,side:focus.side,distance:focus.distance,playlist}:null,
      session:d?structuredClone({...d,song:d.songs[d.index],score:r?total(r):0,
        time:r?seconds(r,w.state.tick):0,next,phase:r?r.finished?'result':r.paused?'paused':'playing':'select'}):null}
  }
}
