// SPDX-License-Identifier: MIT
import {Records} from './records'
import {audioPacks,readClips,type AudioPack,type Clip,type Sample,type SoundDirectory} from '../../content/audioBank'

/** The decoded PCM belongs to the page. A playback context and an
 * offline mix can each borrow it without another network request or a
 * microphone. Only clips that play are expanded to float buffers. */
export class SoundLibrary{
  readonly records=new Records()
  private collections=new Map<string,Clip[]>()
  private loaded=new Set<AudioPack>()
  private failed=new Set<AudioPack>()
  private runs=new Map<AudioPack,Promise<void>>()
  private buffers=new WeakMap<BaseAudioContext,Map<string,AudioBuffer>>()
  private total=0
  async prepare(directory:SoundDirectory={},read:(key:string)=>Promise<ArrayBuffer>){
    const load=(bank:AudioPack)=>{
      const key=directory[bank]
      if(!key||this.loaded.has(bank))return
      if(this.runs.has(bank))return this.runs.get(bank)
      const run=Promise.resolve().then(()=>read(key)).then(data=>{
        const clips=readClips(data)
        if(clips.some(clip=>this.collections.has(clip.group)))throw Error('mixed-foley-family')
        const map=new Map<string,Clip[]>()
        for(const clip of clips){
          const group=map.get(clip.group)??[]
          group.push(clip);map.set(clip.group,group)
        }
        for(const [id,group] of map)this.collections.set(id,group)
        this.total+=clips.length
        this.loaded.add(bank);this.failed.delete(bank)
      }).catch(()=>{this.failed.add(bank)}).finally(()=>{this.runs.delete(bank)})
      this.runs.set(bank,run)
      return run
    }
    // The first pair covers walking, getting in a car, and outdoor air.
    // No one blocked or corrupt bank can hold the other banks hostage.
    await Promise.all(audioPacks.map(load))
    return this.inspect()
  }
  inspect(){
    return {clips:this.total,ready:audioPacks.filter(k=>this.loaded.has(k)),
      failed:audioPacks.filter(k=>this.failed.has(k)),pending:audioPacks.filter(k=>this.runs.has(k))}
  }
  group(name:string){return this.collections.get(name)}
  buffer(context:BaseAudioContext,clip:Clip){
    let buffers=this.buffers.get(context)
    if(!buffers)this.buffers.set(context,buffers=new Map())
    const cached=buffers.get(clip.id)
    if(cached)return cached
    const buffer=context.createBuffer(1,clip.pcm.length,clip.rate),channel=buffer.getChannelData(0)
    for(let i=0;i<channel.length;i++)channel[i]=clip.pcm[i]/32768
    buffers.set(clip.id,buffer)
    return buffer
  }
}

export class Sampler{
  private previous=new Map<string,number[]>()
  readonly counts:Record<string,number>=Object.create(null)
  constructor(private ctx:BaseAudioContext,readonly library:SoundLibrary){}
  read(sample:Sample,seed=0){
    const name=sample.group,group=this.library.group(name)
    if(!group)return
    let index=Math.abs(sample.index??0)%group.length
    if(sample.index===undefined&&group.length>1){
      // Equal-spaced events make the low bits of a tick highly periodic.
      // Mix both halves, then sample without the last two variants.
      let n=Math.imul(seed^(seed>>>16),0x7feb352d)
      n=Math.imul(n^(n>>>15),0x846ca68b)
      const held=this.previous.get(name)??[]
      let pick=((n^(n>>>16))>>>0)%(group.length-held.length)
      for(let i=0;i<group.length;i++)if(!held.includes(i)&&pick--===0){index=i;break}
      held.push(index)
      if(held.length>Math.min(group.length-1,2))held.shift()
      this.previous.set(name,held)
    }
    this.counts[name]=(this.counts[name]??0)+1
    return this.library.buffer(this.ctx,group[index])
  }
  /** Loop sources own their release and are never restarted by a
   * material or speed change. A missing bank can become ready mid-ride. */
  loop(name:string,time:number,out:AudioNode){
    const buffer=this.read({group:name,gain:1})
    if(!buffer)return
    const src=this.ctx.createBufferSource(),level=this.ctx.createGain()
    level.gain.setValueAtTime(0,time)
    src.buffer=buffer;src.loop=true
    src.connect(level).connect(out)
    src.start(time)
    return {src,level}
  }
}
export type SoundLoop=NonNullable<ReturnType<Sampler['loop']>>
