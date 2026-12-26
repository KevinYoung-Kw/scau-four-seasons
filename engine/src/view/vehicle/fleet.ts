// SPDX-License-Identifier: MIT
import * as T from 'three'
import type {World} from '../../kernel/world'
import type {Entity,Vec} from '../../content/schema'
import type {TravelState} from '../../kernel/protocol'
import {dist} from '../../kernel/math'
import {envelope} from '../../content/lathe'
import {detailDriver} from '../detail'
import {attachStand} from '../vehicle'
import {assignVehicle} from '../vehicleLighting'
import {parkedDamage} from './damage'
import {chassis} from './models'
import {prepareCommuter} from './commuter'

// Author-exported parking marks have no WSP body to hide. Only the
// two-wheel templates with rigid rest parts can use the parked batch.
// Cabs, cargo beds and swappable close-up models keep their own bindings.
export function parkedBikes(w:World,stock=new Set(w.def.atlas?.stock?.units.map(row=>row[0]))){
  const bays=new Map<string,Entity>()
  for(const e of w.rides)if(e.tags?.includes('depot.parked')&&!stock.has(e.id)&&e.view?.asset&&e.body&&
    !e.view.detailAsset&&!e.ride?.cabin&&!e.ride?.cart&&!e.ride?.deck)bays.set(e.id,e)
  return bays
}
type Accessory=(e:Entity,mesh:T.Object3D)=>void
type Binding={e:Entity;mesh:T.Object3D;shadow?:T.Object3D;rig?:unknown}
type Ready<T>=Map<string,T>
type Batch={local:T.Matrix4;instance:T.InstancedMesh;buffers:T.InstancedBufferAttribute[]}
type Row={root:T.Group;parts:Batch[];ids:string[];count:number}
const scale=new T.Vector3(1,1,1)
const offset=new T.Vector3(),world=new T.Matrix4(),transform=new T.Matrix4()
const position=new T.Vector3(),rotation=new T.Quaternion()

/** A displaced idle unit can never re-appear in the original baked row.
 * Four instanced rigid parts per model cover the space beyond the working
 * area. No new draw call, dashboard, controller or texture per parking bay. */
class ParkedViews{
  private rows=new Map<string,Row>()
  constructor(private scene:T.Scene,private w:World,
    private source:Map<string,T.Object3D>,private details:Record<string,Uint8Array>,
    private accessory?:Accessory){}
  private create(key:string,e:Entity,level:number){
    const asset=e.view!.asset!
    const mesh=chassis(this.source.get(asset)!)
    if(level&&e.tags?.includes('commuter'))prepareCommuter(mesh)
    // Distance indices were built after splitting the movable stand.
    // Keep it deployed on unattended far models.
    if(e.ride!.stand)attachStand(mesh,e.ride!.stand)
    // Dynamic rigs bind damage to vehicle parts only. Helmets and tyre shadows
    // are added afterwards and may share geometry with the rider or other bays.
    let bodyParts:Set<T.Object3D>|undefined
    if(level&&this.accessory){
      const parts=new Set<T.Object3D>()
      mesh.traverse(n=>{if(n instanceof T.Mesh)parts.add(n)})
      bodyParts=parts
      this.accessory(e,mesh)
    }
    const bytes=this.details[asset]
    if(bytes)detailDriver(mesh,bytes,this.w.def.models[asset].sha256,true,true)(level===1?7:Infinity)
    const capacity=this.w.rides.filter(e=>e.view?.asset===asset).length
    const row:Row={root:new T.Group(),parts:[],count:0,ids:[]}
    row.root.name='Parked.'+key
    this.rows.set(key,row)
    mesh.updateMatrixWorld(true)
    mesh.traverseVisible(node=>{
      if(!(node instanceof T.Mesh))return
      const {material,buffers}=!bodyParts||bodyParts.has(node)?parkedDamage(e,node,capacity):
        {material:node.material,buffers:[]}
      const instance=new T.InstancedMesh(node.geometry,material,capacity)
      // The parked helmet has one folded-strap morph target. The object
      // transforms and ID table change, the resting pose is constant.
      if(node.morphTargetInfluences?.length){
        for(let i=0;i<capacity;i++)instance.setMorphAt(i,node)
        instance.morphTexture!.needsUpdate=true
      }
      instance.count=0
      instance.name='Parked.'+node.name;instance.frustumCulled=!!level
      instance.instanceMatrix.setUsage(T.DynamicDrawUsage)
      instance.userData.vehicles=row.ids
      instance.receiveShadow=true
      row.parts.push({local:node.matrixWorld.clone(),instance,buffers})
      row.root.add(instance)
    })
    this.scene.add(row.root)
    return row
  }
  begin(){
    for(const r of this.rows.values()){r.count=0;r.ids.length=0}
  }
  put(e:Entity,p:Vec,level=0){
    const asset=e.view!.asset!
    const key=level?'bay.'+level+'.'+asset:asset,row=this.rows.get(key)??this.create(key,e,level)
    const index=row.count++
    row.ids.push(e.id)
    rotation.fromArray(this.w.physics.q(e.id))
    position.fromArray(p)
    if(e.view?.offset)position.add(offset.fromArray(e.view.offset).applyQuaternion(rotation))
    world.compose(position,rotation,scale)
    const d=this.w.state.vehicles[e.id].damage
    for(const part of row.parts){
      part.instance.setMatrixAt(index,transform.multiplyMatrices(world,part.local))
      for(let i=0;i<part.buffers.length;i++){
        const array=part.buffers[i].array
        for(let j=0;j<3;j++)array[3*index+j]=d?.[3*i+j]??0
      }
    }
  }
  end(){
    for(const r of this.rows.values()){
      r.root.visible=r.count>0
      for(const {instance,buffers} of r.parts){
        instance.count=r.count
        if(!r.count)continue
        for(const attr of buffers)attr.needsUpdate=true
        if(instance.frustumCulled)instance.boundingSphere=null
        const buffer=instance.instanceMatrix
        buffer.clearUpdateRanges();buffer.addUpdateRange(0,r.count*16);buffer.needsUpdate=true
      }
    }
  }
}

// The bounding sphere of a row of bikes spans the whole street. Cull
// each complete bike before grouping its parts. Keep the displayed IDs
// and instance matrices together through turns, even with a still player.
class RestingBikes{
  private clip=new T.Matrix4()
  private frustum=new T.Frustum()
  private slots:{e:Entity;bounds:T.Sphere;level:number;damage?:number[]}[]=[]
  private visible=0
  readonly idle=new Set<string>()
  constructor(private batch:ParkedViews,bays:Map<string,Entity>,
    private details:Record<string,Uint8Array>,private band:number){
    for(const e of bays.values()){
      // Include the saddle helmet and the entire soft tyre shadow.
      const bounds=new T.Sphere(new T.Vector3(...e.p),.91*Math.hypot(...envelope(e.body!)))
      this.slots.push({e,bounds,level:0})
    }
  }
  project(cam:T.PerspectiveCamera,vehicles:TravelState['vehicles']){
    if(!this.idle.size&&!this.visible)return
    this.frustum.setFromProjectionMatrix(this.clip.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse))
    let dirty=false
    for(const slot of this.slots){
      const {e,bounds,level}=slot
      let next=0
      if(this.idle.has(e.id)&&this.frustum.intersectsSphere(bounds)){
        const reach=this.band*(level===2?.94:1.08)
        next=!this.details[e.view!.asset!]||cam.position.distanceToSquared(bounds.center)<reach*reach?1:2
      }
      // A restore or a hit can change the dent record without changing
      // this slot's identity, level or projection. Refresh its GPU bytes.
      const damage=next?vehicles[e.id].damage:undefined
      if(next!==level||damage!==slot.damage){slot.level=next;slot.damage=damage;dirty=true}
    }
    if(!dirty)return
    this.visible=0
    this.batch.begin()
    for(const {e,level} of this.slots)if(level){
      this.batch.put(e,e.p,level)
      this.visible++
    }
    this.batch.end()
  }
  get shown(){return this.visible}
}

/** Use the signed static mesh for untouched units, full articulated models
 * within reach, and a shared far batch wherever a rider left the vehicle.
 * All three representations share a single kinematic identity and pose. */
export class FleetViews<T extends Binding>{
  private all=new Set<string>()
  private active=new Map<string,T>()
  private pools=new Map<string,T[]>()
  private hidden=new Set<string>()
  private batch:ParkedViews
  private resting?:RestingBikes
  private lastPosition:Vec=[Infinity,Infinity,Infinity]
  private lastEye:Vec=[Infinity,Infinity,Infinity]
  private lastRevision=-1
  private lastEpoch=-1
  private lastRider?:string|null
  private lastHelmet?:string|null
  private lastBell=0
  private lastHint?:string
  private far:number=0
  constructor(private w:World,private bindings:Ready<T>,scene:T.Scene,
    source:Map<string,T.Object3D>,details:Record<string,Uint8Array>,private limit:number,
    private suppress:(id:string,hidden:boolean)=>boolean,private mount:(e:Entity)=>T,
    private bays=new Map<string,Entity>(),accessory?:Accessory,private reach=102){
    for(const [id] of w.def.atlas?.stock?.units??[])this.all.add(id)
    this.batch=new ParkedViews(scene,w,source,details)
    if(bays.size)this.resting=new RestingBikes(new ParkedViews(scene,w,source,details,accessory),
      bays,details,limit<=4?14:21)
  }
  private attach(e:Entity){
    const asset=e.view!.asset!,pool=this.pools.get(asset)
    const b=pool?.pop()??this.mount(e)
    b.e=e
    assignVehicle(b.mesh,e.id)
    this.active.set(e.id,b);this.bindings.set(e.id,b)
  }
  private release(id:string,b:T){
    this.bindings.delete(id)
    if(b.rig&&typeof b.rig==='function'&&'release' in b.rig&&typeof b.rig.release==='function')b.rig.release()
    b.mesh.visible=false
    if(b.shadow)b.shadow.visible=false
    const asset=b.e.view!.asset!
    if(!this.pools.has(asset))this.pools.set(asset,[])
    this.pools.get(asset)!.push(b)
    this.active.delete(id)
  }
  update(s:TravelState,eye:Vec=s.actor.p){
    const {w}=this,a=s.actor,p=w.physics
    const rider=w.movement?.vehicle?.()??a.riding??a.transition?.host??a.righting?.id
    const hint=a.preferred??a.helmet
    // The same body, same stream and no spatial change need no work. Still
    // react to a restore, a summoned unit or a locator ping while idle.
    const ping=p.fleet.near(a.p,12).find(e=>s.tick-s.vehicles[e.id].lastBell<52)
    const bell=ping?s.vehicles[ping.id].lastBell:0
    if(this.lastEpoch===w.events.epoch&&this.lastRider===rider&&this.lastHint===hint&&this.lastHelmet===a.helmet&&
       this.lastRevision===p.fleet.revision&&bell===this.lastBell&&dist(a.p,this.lastPosition)<.28&&
       (!this.resting||!this.resting.idle.size&&!this.resting.shown&&!this.active.size||dist(eye,this.lastEye)<.6))return
    this.lastEye=[...eye];this.lastHelmet=a.helmet
    this.lastPosition=[...a.p];this.lastHint=hint
    this.lastRevision=p.fleet.revision;this.lastEpoch=w.events.epoch;this.lastRider=rider;this.lastBell=bell
    const chosen=new Set<string>(),near=this.limit<=4?6.5:9
    if(rider&&this.all.has(rider))chosen.add(rider)
    if(ping&&this.all.has(ping.id))chosen.add(ping.id)
    if(hint&&this.all.has(hint)&&dist(a.p,w.position(hint))<13)chosen.add(hint)
    const rows=p.fleet.near(a.p,near+9.8).filter(e=>this.all.has(e.id)).map(e=>{
      const id=e.id
      return {id,score:dist(a.p,w.position(id))-(e.ride?.cabin?8:0)-(this.active.has(id)?.64:0)-(s.vehicles[id].coast||s.vehicles[id].fall?7:0)}
    }).filter(r=>r.score<near).sort((x,y)=>x.score-y.score)
    for(const {id} of rows)if(chosen.size<this.limit)chosen.add(id)
    const suppress=new Set(chosen)
    this.batch.begin();this.far=0
    // Pinned vehicles can be damaged without leaving the original bay.
    const displaced=new Set(p.fleet.displaced)
    for(const id of p.fleet.damaged)displaced.add(id)
    for(const id of displaced){
      if(!this.all.has(id)||chosen.has(id))continue
      suppress.add(id)
      const q=w.position(id)
      if(dist(a.p,q)>(this.limit<=4?58:103))continue
      this.batch.put(w.defs.get(id)!,q);this.far++
    }
    // No geometry here is part of a static map page. Include stationary
    // units from the first frame, without a parked shell or a second collider.
    // Exclude a moving, borrowed or selected unit from the batch on the same
    // frame as promotion. The distance band prevents thrashing at a stand.
    this.resting?.idle.clear()
    for(const [id,e] of this.bays){
      const moved=p.fleet.displaced.has(id),q=moved?w.position(id):e.p,v=s.vehicles[id]
      if(id===rider){chosen.add(id);continue}
      const d=dist(q,a.p)
      if(d>=this.reach||p.stored.has(id))continue
      const near=(this.limit<=4?3.6:5.5)+(this.active.has(id)?1:0)
      if(id===hint||id===a.helmet||id===ping?.id||v.coast||v.fall||moved||Math.min(d,dist(q,eye))<near){
        chosen.add(id)
      }else{
        this.resting!.idle.add(id);this.far++
      }
    }
    for(const [id,b] of this.active)if(!chosen.has(id))this.release(id,b)
    for(const id of chosen)if(!this.active.has(id))this.attach(w.defs.get(id)!)
    this.batch.end()
    for(const id of this.hidden)if(!suppress.has(id))this.suppress(id,false)
    for(const id of suppress)if(!this.hidden.has(id)&&!this.suppress(id,true))throw Error('Unknown baked vehicle '+id)
    this.hidden=suppress
  }
  project(cam:T.PerspectiveCamera){this.resting?.project(cam,this.w.state.vehicles)}
  get metrics(){
    return {total:this.all.size,bays:this.bays.size,visibleBays:this.resting?.shown??0,active:[...this.active.keys()],hidden:[...this.hidden],parked:this.far,
      allocated:this.active.size+[...this.pools.values()].reduce((n,p)=>n+p.length,0)}
  }
}
