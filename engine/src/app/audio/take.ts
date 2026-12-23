// SPDX-License-Identifier: MIT
// Record synthesis instructions only. No microphone, media tracks or system
// sound. Player captures can be remixed on the same 90 Hz timeline.
import {HZ} from '../../kernel/protocol'
import type {Bed,Cue} from '../../systems/acoustics'
import {Mixer} from './mixer'
import type {MusicFrame} from './rhythm'
import type {SoundLibrary} from './library'

export type Take={start:number;epoch:number;events:Cue[];beds:(Bed&{music?:MusicFrame})[];overrun?:boolean}
export const maxSeconds=90
export async function mixTake(take:Take,until:number,epoch:number,library?:SoundLibrary){
  if(take.overrun||until-take.start>maxSeconds*HZ)throw Error('sound-take-limit')
  if(epoch!==take.epoch||until<=take.start)throw Error('sound-take-timeline')
  const rate=44100
  const frames=Math.ceil((until-take.start)*rate/HZ)
  const offline=new OfflineAudioContext(2,frames,rate)
  const mixer=new Mixer(offline,library)
  // A take can visit more than one song, even if RAM was reclaimed
  // between them. Retain only the recordings that the take references.
  const used=new Set(take.beds.flatMap(b=>b.music?[b.music.song]:[]))
  await Promise.all([...used].map(song=>library?.records.load(song)))
  for(const sound of take.beds){
    const time=(sound.tick-take.start)/HZ
    mixer.bed(sound,!!sound.music,time)
    mixer.band.update(sound.music,sound.tick,time)
  }
  for(const event of take.events)mixer.play(event,(event.tick-take.start)/HZ)
  const rendered=await offline.startRendering()
  const channel=[rendered.getChannelData(0),rendered.getChannelData(1)]
  let peak=0
  const sum=[0,0],wave=new DataView(new ArrayBuffer(44+4*frames))
  const text=(offset:number,s:string)=>{for(let i=0;i<s.length;i++)wave.setUint8(offset+i,s.charCodeAt(i))}
  const number=(offset:number,value:number)=>wave.setUint32(offset,value,true)
  const short=(offset:number,value:number)=>wave.setUint16(offset,value,true)
  text(0,'RIFF');number(4,36+frames*4);text(8,'WAVEfmt ');number(16,16)
  short(20,1);short(22,2);number(24,rate);number(28,rate*4);short(32,4);short(34,16)
  text(36,'data');number(40,frames*4)
  for(let i=0;i<frames;i++)for(let c=0;c<2;c++){
    const sample=channel[c][i]
    if(!Number.isFinite(sample))throw Error('invalid-audio')
    peak=Math.max(peak,Math.abs(sample));sum[c]+=sample*sample
    wave.setInt16(44+4*i+2*c,Math.round(Math.max(-1,Math.min(1,sample))*32767),true)
  }
  const wav=await new Promise<string>((resolve,reject)=>{
    const reader=new FileReader()
    reader.onerror=()=>reject(reader.error)
    reader.onload=()=>resolve(String(reader.result).split(',')[1])
    reader.readAsDataURL(new Blob([wave.buffer],{type:'audio/wav'}))
  })
  return {rate,frames,peak,rms:sum.map(n=>Math.sqrt(n/frames)),skipped:mixer.skipped,
    played:mixer.played,voices:mixer.peak,samples:mixer.samples.counts,events:take.events,wav}
}
