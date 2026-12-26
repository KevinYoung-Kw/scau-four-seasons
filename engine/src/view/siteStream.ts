// SPDX-License-Identifier: MIT
// Site assets are optional presentation. The same World, collision layers,
// entity identities and recorded interactions remain resident throughout.
import * as T from 'three'
import {ResourceError} from '../app/resources'
import type {PlacedModel} from '../content/modelRegions'
import type {Entity} from '../content/schema'
import type {SiteCut} from '../content/siteCuts'
import {siteFinish} from './sitePigments'
import {distantSite,type DistantSites} from './siteSilhouettes'

export type RegionalSource={entries:PlacedModel[];load:(key:string,signal:AbortSignal)=>Promise<T.Group>}
type Frame=(camera:T.PerspectiveCamera)=>void
type Stage=(e:Entity,model:T.Group,signal:AbortSignal)=>Promise<Frame>
type Slot={record:PlacedModel;shell:ReturnType<typeof distantSite>;visible?:{root:T.Group;frame:Frame};masks:Set<RenderMask>
  distance:number;failures:number;retry:number;error?:string;verified?:true;retryOnReturn?:number}
type MaskRow=SiteCut['render'][number]
type Buffer=T.BufferAttribute['array']

/** A decoded legacy page remains a complete low-detail stand-in until the
 * replacement is verified and ready. Mutate only its private position
 * attribute. Hold just the displaced corners and release them on restore. */
export class RenderMask{
  private saved?:Buffer
  readonly ranges:[number,number][]
  readonly count:number
  constructor(private attr:T.BufferAttribute,row:MaskRow,parents?:Uint32Array){
    if(attr.itemSize!==3||attr.count!==3*(row.faces+2*(parents?.length??0)))throw Error('Invalid fallback geometry')
    this.ranges=row.drop.map(([start,n])=>[start,n])
    if(parents?.length){
      const masked=new Uint8Array(row.faces)
      for(const [i,n] of row.drop)masked.fill(1,i,i+n)
      parents.forEach((p,k)=>{
        if(p>=row.faces)throw Error('Invalid fallback parent')
        if(masked[p])this.ranges.push([row.faces+2*k,2])
      })
    }
    this.count=this.ranges.reduce((n,r)=>n+r[1],0)
  }
  get bytes(){return this.saved?.byteLength??0}
  set(hidden:boolean){
    if(!!this.saved===hidden)return
    const a=this.attr.array
    // Save exactly the two displaced corners. Large sites touch hundreds
    // of thousands of faces in a single frame, so avoid copying a prefix
    // we overwrite and two separate typed-array moves per face.
    if(hidden)this.saved=new (a.constructor as T.TypedArrayConstructor)(this.count*6)
    const s=this.saved!
    let k=0
    for(const [start,n] of this.ranges){
      for(let p=start*9;p<(start+n)*9;p+=9){
        if(hidden){
          for(let j=0;j<6;j++)s[k+j]=a[p+3+j]
          a[p+3]=a[p+6]=a[p]
          a[p+4]=a[p+7]=a[p+1]
          a[p+5]=a[p+8]=a[p+2]
        }else for(let j=0;j<6;j++)a[p+3+j]=s[k+j]
        k+=6
      }
    }
    if(!hidden)this.saved=undefined
    this.attr.needsUpdate=true
  }
}

// Three copies even a solid surface's colour map into a shared shadow
// material. Its sampler can outlive the site and try to upload a closed
// ImageBitmap when the next caster has no map. Exclude colour-only inputs
// before the shared shader is selected, without changing the visible mesh.
const solidShadow:T.Object3D['onBeforeShadow']=function(this:T.Object3D,_renderer,_scene,_camera,_light,_geometry,depth){
  if(depth===this.customDepthMaterial||depth===this.customDistanceMaterial)return
  if(!(depth instanceof T.MeshDepthMaterial||depth instanceof T.MeshDistanceMaterial))return
  if(depth.alphaTest>0||depth.alphaHash||depth.alphaToCoverage)return
  depth.map=null
  depth.alphaMap=null
}
function textured(m:T.Material){
  return ('map' in m&&m.map instanceof T.Texture)||('alphaMap' in m&&m.alphaMap instanceof T.Texture)
}
function regionalShadow(o:T.Object3D){
  if(!(o instanceof T.Mesh))return
  if(!(Array.isArray(o.material)?o.material.some(textured):textured(o.material)))return
  const before=o.onBeforeShadow
  o.onBeforeShadow=before===T.Object3D.prototype.onBeforeShadow?solidShadow:function(this:T.Object3D,...args){
    before.apply(this,args)
    solidShadow.apply(this,args)
  }
}

// GPU allocations are local to one fresh glTF parse. Never dispose anything
// owned by the terrain, a vehicle or a permanent scene node.
function release(root:T.Group){
  root.removeFromParent()
  const geometries=new Set<T.BufferGeometry>(),materials=new Set<T.Material>(),textures=new Set<T.Texture>()
  root.traverse(o=>{
    if(!(o instanceof T.Mesh))return
    if(o instanceof T.InstancedMesh)o.dispose()
    geometries.add(o.geometry)
    for(const m of Array.isArray(o.material)?o.material:[o.material])materials.add(m)
  })
  for(const m of materials){
    for(const v of Object.values(m))if(v instanceof T.Texture)textures.add(v)
    m.dispose()
  }
  for(const t of textures){
    t.dispose()
    if(typeof ImageBitmap!=='undefined'&&t.image instanceof ImageBitmap)t.image.close()
  }
  for(const g of geometries)g.dispose()
}

export class SiteStream{
  private readonly slots:Slot[]=[]
  private readonly pages=new Map<string,Map<number,{slot:Slot;row:MaskRow}[]>>()
  private readonly links=new Map<string,{slot:Slot;mask:RenderMask}[]>()
  private pending?:{slot:Slot;controller:AbortController;job:Promise<void>}
  private loads=0
  private cancelled=0
  private evicted=0
  private peak=0
  private failed=0
  private readonly enter:number
  private readonly leave:number
  constructor(private source:RegionalSource,private scene:T.Scene,private stage:Stage,
    compact:boolean,private changed:()=>void,distant?:DistantSites){
    this.enter=compact?54:78
    this.leave=this.enter+38
    for(const record of source.entries){
      const slot:Slot={record,shell:distantSite(record,distant),masks:new Set(),distance:Infinity,retry:0,failures:0}
      this.slots.push(slot)
      // A superseded building on a different site cannot act as a distant proxy.
      if('fallback' in record.source&&record.source.fallback===false)continue
      for(const row of record.source.render){
        if(!row.drop.length)continue
        const owners=this.pages.get(row.page)??new Map()
        const shared=owners.get(row.chunk)??[]
        // Face spans have been checked by SiteCuts. Keep each mask separate
        // so an adjacent landmark can be evicted without restoring its neighbour.
        for(const other of shared)if(other.slot===slot)throw Error('Conflicting model fallback')
        shared.push({slot,row})
        owners.set(row.chunk,shared)
        this.pages.set(row.page,owners)
      }
    }
  }
  retains(page:string,chunk:number){return this.pages.get(page)?.has(chunk)===true}
  attach(page:string,chunks:{mesh:T.Mesh}[]){
    const rows=this.pages.get(page)
    if(!rows)return
    if(this.links.has(page))throw Error('Duplicate model fallback page')
    const links=[]
    for(const [n,shared] of rows)for(const {slot,row} of shared){
      const mesh=chunks[n]?.mesh
      if(!mesh)throw Error('Missing model fallback fragment')
      const attr=mesh.geometry.getAttribute('position') as T.BufferAttribute
      const mask=new RenderMask(attr,row,mesh.userData.parents)
      siteFinish(slot.record,row,mesh)
      links.push({slot,mask})
    }
    for(const {slot,mask} of links){
      mask.set(!!slot.visible||!!slot.shell?.visible)
      slot.masks.add(mask)
    }
    this.links.set(page,links)
  }
  detach(page:string){
    for(const {slot,mask} of this.links.get(page)??[])slot.masks.delete(mask)
    this.links.delete(page)
  }
  private show(slot:Slot,visible?:Slot['visible']){
    // Swap the whole site between frames, never reveal an empty cutout.
    // A reviewed outline can own the same cuts as the detailed model.
    // Switching between the two keeps their shared survey masks in place.
    slot.shell?.update(slot.distance,!!visible)
    for(const m of slot.masks)m.set(!!visible||!!slot.shell?.visible)
    if(visible)this.scene.add(visible.root)
    else if(slot.visible)release(slot.visible.root)
    slot.visible=visible
    this.changed()
  }
  focus(x:number,z:number){
    for(const slot of this.slots){
      const [l,t,r,b]=slot.record.bounds
      slot.distance=Math.hypot(Math.max(0,l-x,x-r),Math.max(0,t-z,z-b))
      if(slot.shell&&!slot.visible){
        const before=slot.shell.visible
        slot.shell.update(slot.distance,false)
        if(before!==slot.shell.visible&&slot.masks.size){
          for(const m of slot.masks)m.set(slot.shell.visible)
          this.changed()
        }
      }
      if(slot.distance<=this.leave)continue
      if(slot.retryOnReturn!==undefined){
        slot.retry=slot.retryOnReturn
        slot.retryOnReturn=undefined
      }
      if(slot.visible){this.show(slot);this.evicted++}
      if(this.pending?.slot===slot)this.pending.controller.abort()
    }
    this.issue()
  }
  private issue(){
    if(this.pending)return
    const now=performance.now()
    let next:Slot|undefined
    for(const slot of this.slots){
      if(slot.visible||slot.retry>now||slot.distance>this.enter)continue
      if(!next||slot.distance<next.distance)next=slot
    }
    if(!next)return
    const slot=next,controller=new AbortController()
    const job=this.read(slot,controller.signal).finally(()=>{
      this.pending=undefined
      this.issue()
    })
    this.pending={slot,controller,job}
  }
  private async read(slot:Slot,signal:AbortSignal){
    let root:T.Group|undefined
    try{
      root=await this.source.load(slot.record.asset,signal)
      signal.throwIfAborted()
      const frame=await this.stage(slot.record.owner,root,signal)
      signal.throwIfAborted()
      root.traverse(regionalShadow)
      this.show(slot,{root,frame})
      root=undefined
      slot.verified=true;slot.failures=0;slot.retry=0;slot.error=undefined
      this.loads++
      this.peak=Math.max(this.peak,this.residentBytes())
    }catch(e){
      if(root)release(root)
      if(signal.aborted){this.cancelled++;return}
      slot.error=String(e)
      this.failed++
      slot.failures++
      slot.retry=(e as {permanent?:boolean})?.permanent?Infinity:
        performance.now()+Math.min(60000,2000*2**Math.min(slot.failures-1,5))
      // A previously displayed remote asset may be briefly unavailable
      // on a later visit. Require both a fresh approach and a cooldown.
      // Never reopen an unknown path, a packed file or a failed checksum.
      if(!root&&slot.verified&&e instanceof ResourceError&&e.permanent&&(e.status===404||e.status===410))
        slot.retryOnReturn=performance.now()+60000
    }
  }
  update(camera:T.PerspectiveCamera){
    this.focus(camera.position.x,camera.position.z)
    for(const slot of this.slots)slot.visible?.frame(camera)
  }
  // focus() already selects the nearest eligible building first. A covered
  // view may finish its neighbourhood without pulling in any new region.
  async settle(cover?:AbortSignal){
    while(this.pending&&!cover?.aborted)await this.pending.job
  }
  get waiting(){return this.pending?1:0}
  private residentBytes(){return this.slots.reduce((n,s)=>n+(s.visible?s.record.bytes:0),0)}
  get metrics(){
    const ready=[],errors=[],bytes=this.residentBytes()
    let masked=0,held=0
    for(const s of this.slots){
      if(s.visible)ready.push(s.record.asset)
      if(s.error)errors.push({asset:s.record.asset,message:s.error})
      for(const m of s.masks){if(m.bytes)masked+=m.count;held+=m.bytes}
    }
    return {ready,errors,loading:this.pending?.slot.record.asset,loads:this.loads,evicted:this.evicted,
      failed:this.failed,cancelled:this.cancelled,masked,maskBytes:held,residentSourceBytes:bytes,
      peakSourceBytes:this.peak,allSourceBytes:this.slots.reduce((n,s)=>n+s.record.bytes,0)}
  }
}
