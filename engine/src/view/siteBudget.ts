// SPDX-License-Identifier: MIT
import * as T from 'three'
import type {WorkQueue} from '../app/work'

type Geometry=T.BufferGeometry
type Batch={geometry:Geometry;attributes:Geometry['attributes'];bytes:number}

// Three uploads the attributes of an in-frustum mesh before it selects
// visible materials. Never sort using a partially populated position buffer.
class Upload extends T.Mesh{
  readonly boundingSphere=new T.Sphere()
  override frustumCulled=false
  override raycast(){}
}

// Work with the actual attributes so that Three's regular geometry cache,
// context restore and disposal paths own every buffer. An interleaved view
// is indivisible, even if several shader inputs refer to the same storage.
function batches(root:T.Group,eye:T.PerspectiveCamera,limit:number){
  const seen=new Set<unknown>(),rows:Batch[]=[]
  const frustum=new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(
    eye.projectionMatrix,eye.matrixWorldInverse))
  root.traverseVisible(o=>{
    if(!(o instanceof T.Mesh)||o instanceof T.SkinnedMesh)return
    const geometry:Geometry=o.geometry
    if(o.frustumCulled&&geometry.boundingSphere&&!frustum.intersectsObject(o))return
    let batch:Batch|undefined
    for(const [name,a] of Object.entries(geometry.attributes)){
      const source=a instanceof T.InterleavedBufferAttribute?a.data:a
      if(seen.has(source))continue
      seen.add(source)
      const bytes=source.array.byteLength
      if(!batch||batch.bytes+bytes>limit){
        batch={geometry,attributes:{},bytes:0}
        rows.push(batch)
      }
      batch.attributes[name]=a
      batch.bytes+=bytes
    }
  })
  return rows
}

// A single SiteStream parses one building at a time. A scheduler.yield()
// alone may run all its CPU slices before another animation frame. Resume
// optional work only after a displayed frame, keeping the fallback intact.
export class SiteBudget{
  private eye?:T.PerspectiveCamera
  private release?:()=>void
  private draining=0
  private available=0
  private readonly hidden=new T.MeshBasicMaterial({visible:false})
  private slices=0
  private peak=0
  private uploads=0
  private largest=0
  private bytes=0
  private programFrames=0
  constructor(private scene:T.Scene,private jobs:WorkQueue,private limit:number,
    private prime?:(root:T.Group)=>Promise<unknown>){}
  private resume=()=>{
    const waiting=this.release
    this.release=undefined
    waiting?.()
  }
  frame(eye:T.PerspectiveCamera,used:number){
    this.eye=eye
    this.available=this.limit-used
    this.resume()
  }
  // Explicit drains (initial placement, captures and travel) must also
  // complete when there is no rendering loop to advance the frame gate.
  drain<T>(task:Promise<T>,cover?:AbortSignal){
    if(cover?.aborted)return task
    // The cover can close before a slow request returns. Restore the live
    // upload limit immediately, without discarding a still useful download.
    let active=true
    const restore=()=>{
      if(!active)return
      active=false
      this.draining--
      cover?.removeEventListener('abort',restore)
    }
    cover?.addEventListener('abort',restore)
    this.draining++
    this.resume()
    return task.finally(restore)
  }
  private wait(){return new Promise<void>(resolve=>{this.release=resolve})}
  async prepare(root:T.Group,work:Generator<void,void>,signal:AbortSignal){
    if(!this.eye||this.draining)return this.jobs.run(work,signal)
    signal.throwIfAborted()
    // GL programs can be linked while the CPU partitions the mesh and
    // Three uploads its attributes. Keep the previous building drawn
    // through this interval. No queries or readbacks on the hot path.
    const started=performance.now()
    let linked=!this.prime
    if(this.prime){
      const done=()=>{linked=true}
      try{this.prime(root).then(done,done)}catch{done()}
    }
    signal.addEventListener('abort',this.resume)
    try{
      for(;;){
        signal.throwIfAborted()
        if(this.draining)return this.jobs.run(work,signal)
        const start=performance.now()
        let done
        do{done=work.next().done}while(!done&&performance.now()-start<this.jobs.ms)
        this.peak=Math.max(this.peak,performance.now()-start)
        this.slices++
        if(done)break
        await this.wait()
      }
      const rows=batches(root,this.eye,this.limit)
      for(let i=0;i<rows.length;){
        signal.throwIfAborted()
        if(this.draining)return
        if(this.available<=0){await this.wait();continue}
        const group=new T.Group(),saved=new Map<Geometry,Geometry['attributes']>()
        let bytes=0
        try{
          while(i<rows.length){
            const row=rows[i]
            if(bytes&&bytes+row.bytes>this.available)break
            // Keep the geometry's own disposal listener. The private source
            // is not in the scene until every attribute has been restored.
            const g=row.geometry
            saved.set(g,g.attributes)
            g.attributes=row.attributes
            group.add(new Upload(g,this.hidden))
            bytes+=row.bytes;i++
          }
          this.uploads++
          this.bytes+=bytes
          this.largest=Math.max(this.largest,bytes)
          this.scene.add(group)
          await this.wait()
        }finally{
          group.removeFromParent()
          for(const [g,attributes] of saved)g.attributes=attributes
        }
      }
      // A lost context or a driver that never signals must not hold the
      // stream indefinitely. Explicit arrival/capture drains never wait.
      while(!linked&&!this.draining&&!signal.aborted&&performance.now()-started<1200){
        this.programFrames++
        await this.wait()
      }
      signal.throwIfAborted()
    }finally{
      signal.removeEventListener('abort',this.resume)
      if(signal.aborted)work.return()
    }
  }
  get metrics(){return {slices:this.slices,programFrames:this.programFrames,peakMs:this.peak,uploads:this.uploads,
    bytes:this.bytes,peakBytes:this.largest,limit:this.limit}}
}
