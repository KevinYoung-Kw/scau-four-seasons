// SPDX-License-Identifier: MIT
import type {Song} from '../../systems/rhythm/songs'

/** The campus can be hundreds of MB. Only the selected record is decoded.
 * The decoder resamples once to the 44.1 kHz used by the physical master
 * and by camera takes. It does not touch the user's output device. */
export class Records{
  offset=0
  private directory?:Record<string,string>
  private read?:(path:string)=>Promise<ArrayBuffer>
  private loaded=new Map<Song,AudioBuffer>()
  private running=new Map<Song,Promise<void>>()
  private failed=new Set<Song>()
  private current?:Song
  private generation=0
  private release?:ReturnType<typeof setTimeout>
  attach(directory:Record<string,string>,read:(path:string)=>Promise<ArrayBuffer>){
    this.directory=directory;this.read=read
  }
  status(){
    return {selected:this.current,ready:[...this.loaded.keys()],pending:[...this.running.keys()],failed:[...this.failed]}
  }
  get(song:Song){return this.loaded.get(song)}
  state(song:Song){
    return !this.directory?'absent':this.failed.has(song)?'failed':this.loaded.has(song)?'ready':'loading'
  }
  load(song:Song){
    if(!this.read||this.loaded.has(song))return Promise.resolve()
    const pending=this.running.get(song)
    if(pending)return pending
    this.failed.delete(song)
    const path=this.directory?.[song],read=this.read
    const job=Promise.resolve().then(async()=>{
      if(!path)throw Error('missing record')
      const encoded=await read(path)
      // decodeAudioData takes ownership. Resource bytes may still be
      // shared by an in-flight verifier or a concurrent recording.
      const decoder=new OfflineAudioContext(2,1,44100)
      const sound=await decoder.decodeAudioData(encoded.slice(0))
      if(!Number.isFinite(sound.duration)||sound.duration<1||sound.numberOfChannels!==2)
        throw Error('damaged stereo recording')
      this.loaded.set(song,sound)
    }).catch(()=>{this.failed.add(song)}).finally(()=>{this.running.delete(song)})
    this.running.set(song,job)
    return job
  }
  cue(song:Song,retry=false){
    if(!this.read||song===this.current&&!retry)return
    if(this.release){clearTimeout(this.release);this.release=undefined}
    this.current=song
    const generation=++this.generation
    // Defer long enough to scroll past records without decompressing them.
    const choose=()=>{
      if(this.generation!==generation)return
      void this.load(song).then(()=>{
        if(this.current!==song)this.loaded.delete(song)
        else for(const id of this.loaded.keys())if(id!==song)this.loaded.delete(id)
      })
    }
    if(retry)choose()
    else setTimeout(choose,95)
  }
  releaseSoon(){
    if(!this.current||this.release)return
    this.current=undefined
    this.generation++
    this.release=setTimeout(()=>{this.loaded.clear();this.release=undefined},12000)
  }
}
