import {entityLayout,selectedLayout,type Layout,type LayoutFlags} from '../systems/layout'
import {residentAxis,residentHalf,residentHeight,residentRadius} from '../systems/community/stature'
import {bodywork} from './vehicleShell'
import {BasketContacts} from './basketContacts'
import {parcelSize} from '../content/basket'
import {VehicleIndex} from '../systems/fleet'
import {vehicleQ} from '../systems/riding'
import {capacity,roundSeat,roundId,practiceKit} from '../content/loads'
import {rotateBy} from '../systems/handPose'
import {bikeHull} from '../systems/balance'
import {response} from '../content/materials'
import {WaterField} from '../content/water'
import {surfaceFor} from '../content/surface'
import {humpMesh,speedHumpsFor,type SpeedHump} from '../content/speedHumps'
import {latheBounds,latheMesh,envelope} from '../content/lathe'
import {ContactStream} from './stream'
import {stairs} from './stairs'
import R from '@dimforge/rapier3d-compat'
import type {Entity,Vec,Quat,WorldDef} from '../content/schema'
import {xyz,vec,euler,rot,quat,yawQ,vadd,delta,norm,zero,dot,clamp,mul} from './math'
import {DT,G,HEIGHT,RADIUS,type Pose} from './protocol'
let initialization:Promise<void>|undefined
export const ready=()=>initialization??=R.init()
const groups=(belongs:number,allows:number)=>(belongs<<16)|allows
export const ITEM=4
const PERSON=2,HELD=16
const shell=.0005,stepRise=.235
// Cheap separation for the common two-box test against a reserved chassis.
// Each half-diagonal covers every rotation. Keep near and unknown pairs exact.
function separateBoxes(p:Vec,a:R.Shape,next:R.Vector,b:R.Shape){
  if(!(a instanceof R.Cuboid&&b instanceof R.Cuboid))return false
  const u=a.halfExtents,v=b.halfExtents
  const r=Math.hypot(u.x,u.y,u.z)+Math.hypot(v.x,v.y,v.z)+.025
  return Math.abs(Math.fround(p[0])-next.x)>r||Math.abs(Math.fround(p[2])-next.z)>r
}
const level:Vec=[0,1,0]
// Kilograms. The fallback 46 kg chassis plus its rider reproduces the
// existing 102 kg drive controller. Authored vehicle mass excludes the rider.
export const personMass=56
export function chassisMass(e:Entity,occupied:boolean){
  // Dry mass is an author override. Defaults are class estimates, in kg.
  const s=e.ride
  const dry=e.body?.mass??(s?.cabin?(s.wheelbase>4?5650:1390):s?.pedals?18:46)
  return dry+(occupied?personMass:0)
}
export class Physics{
  readonly stream?:ContactStream
  readonly water:WaterField
  private elapsed=0
  private loose=new Map<string,{body:R.RigidBody;radius:number;half:number;round:boolean;held:boolean;foam:boolean;parcel?:Vec}>()
  readonly fleet=new VehicleIndex()
  readonly looseFrames=new Set<string>()
  readonly frameHits=new Map<string,{target:string;impulse:number;at?:Vec}>()
  readonly leaning=new Map<string,ReturnType<typeof bikeHull>>()
  private driving=new Map<string,R.RigidBody>()
  private kinematic:R.RigidBody[]=[]
  private pedestrians=new Map<string,number|undefined>()
  // Actors in an ongoing activity can be far beyond the camera's tile.
  // Keep precisely their support pages alive until they leave the field.
  private tracked=new Set<string>()
  watchChassis(id:string){this.driving.set(id,this.object(id))}
  /** Lose the axle constraint on the same Rapier body. The freed frame
   * is still a vehicle; it never joins the grippable-item solver. */
  balance(e:Entity,mode:'upright'|'loose'|'down',steer=0){
    if(e.body?.shape!=='box'||!e.ride||e.ride.cabin)throw Error('invalid-balance-host')
    const id=e.id,o=this.object(id),c=o.collider(0),free=mode==='loose'
    this.baskets.remove(id)
    this.driving.delete(id)
    if(mode==='upright'){
      const [x,y,z]=e.body.size
      c.setShape(new R.Cuboid(x/2,y/2,z/2))
      this.leaning.delete(id)
    }else{
      const hull=bikeHull(e,steer)
      this.leaning.set(id,hull);c.setShape(hull.shape)
    }
    const material=response(e.body)
    // Two millimetres of tyre and foam compression in transit. The
    // resting and riding hulls use the exact authored dimensions.
    c.setContactSkin(free?.002:0)
    c.setFriction(mode==='upright'?material.friction:.67)
    c.setRestitution(mode==='upright'?material.restitution:.104)
    c.setMass(chassisMass(e,false))
    c.setActiveEvents(free?R.ActiveEvents.COLLISION_EVENTS:R.ActiveEvents.NONE)
    o.setBodyType(free?R.RigidBodyType.Dynamic:R.RigidBodyType.KinematicPositionBased,true)
    o.recomputeMassPropertiesFromColliders()
    o.enableCcd(free)
    if(free){
      this.looseFrames.add(id)
      o.setLinearDamping(.22);o.setAngularDamping(.84)
      o.setAdditionalSolverIterations(4)
    }else{
      this.looseFrames.delete(id)
      o.setAdditionalSolverIterations(0)
      o.setLinvel(xyz(zero()),true);o.setAngvel(xyz(zero()),true)
      o.setNextKinematicTranslation(o.translation());o.setNextKinematicRotation(o.rotation())
    }
    this.fleet.update(id,vec(o.translation()),quat(o.rotation()))
  }
  readonly world=new R.World({x:0,y:-G,z:0})
  private names=new Map<number,string>()
  private bodies=new Map<string,R.RigidBody>()
  private shapes=new Map<string,R.Collider>()
  readonly baskets=new BasketContacts(this,this.names,this.kinematic,ITEM|HELD)
  private steps=new Set<string>()
  private ramps=new Set<string>()
  private fixedTops:Vec[]=[]
  private layouts:{layout:Layout;collider:R.Collider}[]=[]
  applyLayouts(flags:LayoutFlags){
    for(const {layout,collider} of this.layouts){
      const on=selectedLayout(layout,flags)
      if(collider.isEnabled()!==on)collider.setEnabled(on)
    }
  }
  // A warp changes the body now. Rapier rebuilds its broad phase on the next
  // physical step, so queries in a batch also need the newly reserved volume.
  private moved=new Set<string>()
  private panels=new Map<string,R.Collider[]>()
  sections(id:string){return this.panels.get(id)}
  moveTail(id:string,shape:R.Shape){
    const hinge=this.panels.get(id)?.at(-1)
    if(!hinge||hinge.shape===shape)return
    hinge.setShape(shape)
    this.moved.add(id)
  }
  readonly dynamic:string[]=[]
  /** Loaded children have identities and world-space poses, but no active
   * solver shape or sensor presence. Reinsert in original entity order. */
  readonly stored=new Map<string,{carrier:string;offset:Vec}>()
  moveRounds(host:Entity,advance:number,offset:Vec=zero()){
    for(let i=0;i<capacity(host);i++){
      const slot=this.stored.get(roundId(host.id,i))
      if(slot)slot.offset=vadd(roundSeat(host,i,advance),offset)
    }
  }
  loadRounds(host:Entity,spent=0){
    let changed=false
    for(let i=0;i<capacity(host);i++){
      const id=roundId(host.id,i),loaded=i>=spent
      if(loaded===this.stored.has(id))continue
      const o=this.object(id)
      if(loaded){
        this.stored.set(id,{carrier:host.id,offset:roundSeat(host,i)})
        o.sleep();this.moved.delete(id)
      }else this.stored.delete(id)
      this.shapes.get(id)!.setEnabled(!loaded)
      o.setEnabled(!loaded)
      changed=true
    }
    this.moveRounds(host,spent)
    if(changed){
      this.dynamic.length=0
      for(const key of this.loose.keys())if(!this.stored.has(key))this.dynamic.push(key)
    }
  }
  readonly wheelieBins=new Set<string>()
  // A mirrored train keeps its real colliders, but only its driver can
  // advance or reattach those bodies. Loose bins remain pushable.
  readonly remoteBins=new Set<string>()
  readonly movedBins=new Set<string>()
  occupiedBin?:string
  readonly mutable:string[]=[]
  private queue=new R.EventQueue(true)
  private walk=this.world.createCharacterController(.012)
  private drive=this.world.createCharacterController(.012)
  private person=new R.Capsule(HEIGHT/2-RADIUS,RADIUS)
  readonly offset:Vec=[0,HEIGHT/2,0]
  constructor(def:WorldDef,spawn:Vec,readonly speedHumps:readonly SpeedHump[]=speedHumpsFor(def)){
    this.world.timestep=DT
    this.world.maxCcdSubsteps=4
    this.world.numSolverIterations=6
    this.walk.enableAutostep(stepRise,.11,false)
    this.walk.setMaxSlopeClimbAngle(.87)
    this.walk.enableSnapToGround(.285)
    this.walk.setApplyImpulsesToDynamicBodies(true)
    this.walk.setCharacterMass(personMass)
    this.drive.enableSnapToGround(.105)
    this.drive.enableAutostep(.088,.32,false)
    this.drive.setApplyImpulsesToDynamicBodies(true)
    this.drive.setCharacterMass(102)
    for(const e of def.entities)this.add(e)
    const kit=new Map(def.entities.filter(e=>capacity(e)).map(e=>[e.id,e]))
    for(const e of def.entities){
      const loan=e.resident?.kit?practiceKit(e,kit.get(e.resident.kit)):undefined
      if(loan)this.loadRounds(loan)
      else if(capacity(e))this.loadRounds(e)
    }
    for(const r of stairs(def.entities)){
      const shape=R.ColliderDesc.cuboid(r.size[0]/2,r.size[1]/2,r.size[2]/2)
        .setRotation(rot(euler(r.angle))).setTranslation(...r.p).setCollisionGroups(groups(32,PERSON))
      this.register(r.id,this.world.createCollider(shape))
      this.ramps.add(r.id);r.steps.forEach(id=>this.steps.add(id))
    }
    const p=this.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased())
    p.setTranslation(xyz(vadd(spawn,this.offset)),false)
    this.kinematic.push(p)
    this.bodies.set('player',p)
    this.register('player',this.world.createCollider(new R.ColliderDesc(this.person).setCollisionGroups(groups(PERSON,65535^HELD)),p))
    const surface=surfaceFor(def)
    this.water=WaterField.for(def,surface)
    // The wheel sweeps, suspension and pedestrians share one walkable skin.
    // Weld the colour seams so a tyre never catches a painted triangle edge.
    for(const hump of speedHumps){
      const {vertices,indices}=humpMesh(hump)
      const shape=R.ColliderDesc.trimesh(vertices,indices,R.TriMeshFlags.FIX_INTERNAL_EDGES)
        .setFriction(.74).setRestitution(.036)
      this.register(hump.id,this.world.createCollider(shape))
    }
    if(surface){
      this.stream=new ContactStream(surface,(id,shape)=>{
        const c=this.world.createCollider(shape)
        this.register(id,c);return c
      },(id,c)=>{
        this.names.delete(c.handle);this.shapes.delete(id);this.world.removeCollider(c,false)
      },this.water.floor)
      this.refresh(spawn)
    }
    // Prime scene queries before the first command.
    this.world.step()
    this.stream?.pending.clear()
  }
  /** Only on loading a validated checkpoint, before its bodies are restored.
   * A freshly mounted page is visible to direct casts but not to Rapier’s
   * character controller until a broad-phase update. Run it with no elapsed
   * time and no event queue on the discarded state. Even a zero-time solve
   * can change contact impulses, so never do this on the incoming state. */
  primeRestore(p:Vec,objects:Record<string,Pose>){
    const stream=this.stream
    if(!stream)return
    stream.ensure(p)
    for(const id of this.dynamic)stream.ensure(objects[id].p)
    if(!stream.pending.size)return
    const dt=this.world.timestep
    try{
      this.world.timestep=0
      this.world.step()
      stream.pending.clear()
    }finally{this.world.timestep=dt}
  }
  refresh(p:Vec){
    if(this.stream)this.stream.update([p,...this.dynamic.map(id=>this.p(id)),...Array.from(this.looseFrames,id=>this.p(id)),...Array.from(this.tracked,id=>this.p(id))])
  }
  ensure(p:Vec){this.stream?.ensure(p)}
  outside(p:Vec){
    const s=this.stream?.data
    if(!s)return null
    if(!s.inBounds(p[0],p[2],.54))return 'edge.map'
    return null
  }
  /** Routing and suggested parking favour dry ground. This is never used
   * for physical movement, boarding, exits or manually carried cargo. */
  dryEdge(p:Vec){
    const edge=this.outside(p)
    if(edge)return edge
    const s=this.stream?.data,[x,y,z]=p
    if(s?.isWet(x,z)&&y<s.height(x,z)+.68)return 'edge.water'
    if(this.water.at(x,z,y-.008))return 'edge.water'
    return null
  }
  waterAt(p:Vec){
    const [x,y,z]=p,q=this.water.at(x,z,y)
    return q?{id:q.body.id,level:q.level,depth:q.level-y}:undefined
  }
  /** Probe only resident contacts. A read-only query never pages in a new
   * tile or changes the set of bodies used by the next physics step. */
  probe(p:Vec){
    const ray=new R.Ray(xyz(vadd(p,[0,.23,0])),{x:0,y:-1,z:0})
    const hit=this.world.castRayAndGetNormal(ray,3,false,undefined,undefined,undefined,undefined,
      c=>!this.bodies.has(this.id(c)))
    const normal=hit?vec(hit.normal):undefined
    const surface=this.stream?.data
    return {
      support:hit?{id:this.id(hit.collider),y:p[1]+.23-hit.timeOfImpact,normal,
        slope:Math.acos(Math.min(1,Math.abs(hit.normal.y)))*180/Math.PI}:null,
      roof:this.roof(p),boundary:this.outside(p),water:this.waterAt(p),pedestrian:!!surface?.roads?.footOnly(p[0],p[2]),
      bridge:!!surface?.roads?.bridge(p[0],p[2]),terrain:surface?.height(p[0],p[2],this.water.floor)
    }
  }
  roof(p:Vec){
    const up=new R.Ray(xyz(vadd(p,[0,1.66,0])),{x:0,y:1,z:0})
    const h=this.world.castRay(up,40,true,undefined,undefined,undefined,undefined,
      c=>!this.bodies.has(this.id(c)))
    const top=this.stream?.data.cover?.cast(vadd(p,[0,1.66,0]),vadd(p,[0,41.66,0]),true)
    if(top&&(!h||top.distance<h.timeOfImpact))return {id:top.id,height:top.distance+1.66}
    return h?{id:this.id(h.collider),height:h.timeOfImpact+1.66}:null
  }
  private readonly decks=new Map<string,number|{origin:Vec;normal:Vec;across:Vec;along:Vec;size:Vec}>()
  private registerDeck(id:string,p:Vec,size:Vec,[x,y,z,w]:Quat){
    if(x===0&&z===0){this.decks.set(id,p[1]+size[1]*.5);return}
    const normal:Vec=[2*(x*y-w*z),1-2*(x*x+z*z),2*(y*z+w*x)]
    if(normal[1]<=0)return
    const across:Vec=[1-2*(y*y+z*z),2*(x*y+w*z),2*(x*z-w*y)]
    const along:Vec=[2*(x*z+w*y),2*(y*z-w*x),1-2*(x*x+y*y)]
    this.decks.set(id,{origin:vadd(p,normal,size[1]*.5),normal,across,along,size})
  }
  /** Rounded casts on a wide slab can drift by centimetres. Use only
   * an analytically confirmed top face. Near an inclined edge the cast
   * can touch a corner instead, so require the entire projected footprint. */
  deckNormal(id:string,patch:Vec,y:number,radius:number){
    const top=this.decks.get(id)
    if(top===undefined)return
    if(typeof top==='number')return Math.abs(y-top)<.001?level:undefined
    const {origin,normal,across,along,size}=top
    const d:Vec=[patch[0]-origin[0],y-origin[1],patch[2]-origin[2]]
    const margin=radius/normal[1]
    if(Math.abs(dot(d,normal))<.001&&Math.abs(dot(d,across))+margin<size[0]*.5&&
      Math.abs(dot(d,along))+margin<size[2]*.5)return normal
  }
  private register(id:string,c:R.Collider){this.names.set(c.handle,id);this.shapes.set(id,c)}
  // Removing the shape also removes it from overlap queries immediately.
  // A disabled Rapier collider can still be returned by scene queries.
  projectResident(id:string,on:boolean,height?:number,trackGround=false){
    if(on&&trackGround)this.tracked.add(id)
    else this.tracked.delete(id)
    this.pedestrians.set(id,height)
    const body=this.object(id),c=this.shapes.get(id)
    if(on){
      body.setEnabled(true)
      if(!c){
        const half=residentHalf(height)
        const shape=R.ColliderDesc.capsule(half,residentRadius).setTranslation(0,residentAxis+half,0)
          .setFriction(.49).setCollisionGroups(groups(PERSON,65535))
        this.register(id,this.world.createCollider(shape,body))
      }
    }else{
      if(c){this.names.delete(c.handle);this.shapes.delete(id);this.world.removeCollider(c,false)}
      this.moved.delete(id)
      body.setEnabled(false)
    }
  }
  /** The broad phase is rebuilt on the next tick. A live edit is a
   * discontinuous change, unlike an ordinary crouch, so immediately put
   * the resized capsule in the same query set as a newly placed actor. */
  resizeResident(id:string,height:number|undefined,drop:number){
    const c=this.shapes.get(id)
    if(!c)return
    const changed=this.pedestrians.get(id)!==height
    if(changed){this.pedestrians.set(id,height);this.moved.add(id)}
    const half=residentHalf(height,drop)
    if(Math.abs(c.halfHeight()-half)<1e-6)return
    c.setHalfHeight(half)
    c.clearShapeCache()
    c.setTranslationWrtParent({x:0,y:residentAxis+half,z:0})
    if(changed||height!==undefined)c.setTranslation(this.queryCentre(id,c))
  }
  /** Check just the new headroom. A floor, a step under a heel, or an
   * existing contact below the shoulders cannot veto an appearance edit. */
  residentOverhead(id:string,foot:Vec,height?:number,fromHalf?:number){
    const c=this.shapes.get(id)
    if(!c)return null
    const half=fromHalf??c.halfHeight(),rise=residentHalf(height)-half
    if(rise<=1e-6)return null
    const at:Vec=[foot[0],foot[1]+residentAxis+2*half+rise,foot[2]]
    return this.blocked(at,new R.Capsule(rise,residentRadius+.002),[id],yawQ(0),false,true)
  }
  // Kinematic residents are anchored at the feet. Their unindexed
  // collider is centred on the upright axis above the new body pose.
  private queryCentre(id:string,c:R.Collider){
    const at=this.object(id).translation()
    if(this.pedestrians.has(id))at.y+=residentAxis+c.halfHeight()
    return at
  }
  private add(e:Entity){
    if(e.resident||e.footballer){
      // The state at the foot is the single source of truth. This capsule
      // is a projection of that pose, not another independently saved body.
      const b=this.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased()
        .setTranslation(...e.p).setRotation(rot(yawQ(e.yaw??0))))
      this.kinematic.push(b);this.bodies.set(e.id,b)
      this.projectResident(e.id,!!e.resident&&!e.resident.kit,e.resident?residentHeight(e):undefined)
      return
    }
    if(e.ring){
      const {radius:r,tube}=e.ring
      for(let i=0;i<24;i++){
        const a=(i+.5)*Math.PI/12,m=r*Math.cos(Math.PI/24)
        const c=R.ColliderDesc.capsule(r*Math.sin(Math.PI/24),tube)
          .setTranslation(e.p[0]+m*Math.cos(a),e.p[1],e.p[2]+m*Math.sin(a))
          .setRotation({x:Math.cos(a)*Math.SQRT1_2,y:0,z:Math.sin(a)*Math.SQRT1_2,w:Math.SQRT1_2})
          .setRestitution(.60).setFriction(.37)
        this.register(e.id,this.world.createCollider(c))
      }
    }
    const b=e.body
    if(!b)return
    const q=e.ride?.parkPitch!==undefined?vehicleQ(e.yaw??0,e.ride.parkPitch):b.rotation?euler(b.rotation):yawQ(e.yaw??0)
    const mesh=b.shape==='lathe'?latheMesh(b):undefined
    const parts=bodywork(e)
    const c=parts?parts[0]:b.shape==='ball'?R.ColliderDesc.ball(b.radius):b.shape==='lathe'?
      R.ColliderDesc.trimesh(mesh!.vertices,mesh!.indices,R.TriMeshFlags.FIX_INTERNAL_EDGES):
      R.ColliderDesc.cuboid(b.size[0]/2,b.size[1]/2,b.size[2]/2)
    const contact=response(b)
    c.setFriction(contact.friction).setRestitution(contact.restitution)
    if(b.mode==='fixed'){
      if(e.tags?.includes('goal.net'))c.setRestitutionCombineRule(R.CoefficientCombineRule.Min)
      if(e.tags?.includes('goal.frame'))c.setRestitutionCombineRule(R.CoefficientCombineRule.Max)
      const height=b.shape==='ball'?b.radius:b.shape==='lathe'?latheBounds(b).max:b.size[1]*.5
      if(b.shape==='box')this.registerDeck(e.id,e.p,b.size,q)
      if(!b.rotation&&height>.12)this.fixedTops.push(vadd(e.p,[0,height*.948,0]))
      c.setTranslation(...e.p).setRotation(rot(q))
      const layout=entityLayout(e.tags)
      const collider=this.world.createCollider(layout?c.setEnabled(selectedLayout(layout)):c)
      if(layout)this.layouts.push({layout,collider})
      this.register(e.id,collider);return
    }
    this.mutable.push(e.id)
    if(e.view?.kind==='wheelieBin')this.wheelieBins.add(e.id)
    const dyn=b.mode==='dynamic'
    const desc=dyn?R.RigidBodyDesc.dynamic():R.RigidBodyDesc.kinematicPositionBased()
    desc.setTranslation(...e.p).setRotation(rot(q))
    if(dyn){
      desc.setCcdEnabled(true).setLinearDamping(b.shape==='ball'?.058:.13).setAngularDamping(b.shape==='ball'?.63:.35)
      this.dynamic.push(e.id)
      c.setMass(b.mass!).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS)
        .setCollisionGroups(groups(ITEM,65535)).setRestitutionCombineRule(e.tags?.includes('football')?
          R.CoefficientCombineRule.Average:R.CoefficientCombineRule.Max)
    }
    const obj=this.world.createRigidBody(desc)
    if(dyn)this.loose.set(e.id,{body:obj,held:false,round:b.shape==='ball',parcel:parcelSize(e),foam:b.shape==='ball'&&!!e.tags?.includes('softRound'),
      radius:b.shape==='ball'?b.radius:norm(b.size)*.5,half:b.shape==='ball'?b.radius:Math.min(...b.size)*.5})
    else if(e.ride){this.fleet.register(e,vec(obj.translation()));this.baskets.register(e)}
    else this.kinematic.push(obj)
    this.bodies.set(e.id,obj)
    if(parts){
      const sections=parts.map(piece=>{
        const collider=this.world.createCollider(piece.setFriction(Math.max(contact.friction,.72))
          .setRestitution(e.ride?.basket?.08:contact.restitution),obj)
        this.names.set(collider.handle,e.id)
        return collider
      })
      this.panels.set(e.id,sections)
      this.shapes.set(e.id,sections[0])
    }else this.register(e.id,this.world.createCollider(c,obj))
  }
  /** Narrow poles and trees can fall entirely between two look rays.
   * These are proposals only. Gameplay must cast to the first actual hit. */
  elevated(from:Vec,d:number,minRise:number,offer:(p:Vec)=>void){
    const [x,y,z]=from
    for(const t of this.fixedTops)if(t[1]>y+minRise&&Math.abs(t[0]-x)<d&&Math.abs(t[2]-z)<d)offer(t)
    const data=this.stream?.data
    if(!data)return
    const size=data.shape.tile,t=data.trees
    for(let i=Math.floor((x-d)/size);i<=Math.floor((x+d)/size);i++)
      for(let j=Math.floor((z-d)/size);j<=Math.floor((z+d)/size);j++){
        const trees=data.forest.get(i*65536+j)
        if(!trees)continue
        for(const row of trees){
          const top=t[row+1]+t[row+4]*.63
          if(top>y+minRise)offer([t[row],top,t[row+2]])
        }
      }
  }
  /** Also supports fixed assemblies sharing an entity ID, e.g. the rim.
   * Static artwork, vehicle kinematics and nearby unrelated shapes never
   * legitimise a checkpoint whose hook was saved in empty air. */
  fixedContact(id:string,point:Vec,skin:number){
    if(this.bodies.has(id))return false
    const at=xyz(point)
    const meets=(c:R.Collider)=>{
      const hit=c.projectPoint(at,false)
      return !!hit&&norm(delta(point,vec(hit.point)))<=skin
    }
    const c=this.shapes.get(id)
    if(c){
      if(meets(c))return true
      let found=false
      this.world.collidersWithAabbIntersectingAabb(at,{x:skin,y:skin,z:skin},other=>{
        found=this.id(other)===id&&other!==c&&meets(other)
        return !found
      })
      return found
    }
    return !!this.stream?.touches(id,point,skin)
  }
  object(id:string){return this.bodies.get(id)!}
  /** Resident collider dimensions, including fixed fixtures which have no
   * rigid body. Never wake, relocate or stream an object for a preview. */
  contactBox(id:string){
    const collider=this.shapes.get(id)
    if(!collider||!(collider.shape instanceof R.Cuboid))return
    return {p:vec(collider.translation()),half:vec(collider.halfExtents())}
  }
  private colliderName(handle:number){return this.names.get(handle)??'world'}
  id(c:R.Collider){return this.colliderName(c.handle)}
  p(id:string){
    const slot=this.stored.get(id)
    if(slot){
      const base=this.object(slot.carrier)
      return vadd(vec(base.translation()),rotateBy(slot.offset,quat(base.rotation())))
    }
    return vec(this.object(id).translation())
  }
  q(id:string){return quat(this.object(this.stored.get(id)?.carrier??id).rotation())}
  foot(){return vadd(this.p('player'),this.offset,-1)}
  velocity(id:string){return this.stored.has(id)?zero():vec(this.object(id).linvel())}
  hold(id:string,active:boolean){
    this.shapes.get(id)!.setCollisionGroups(active?groups(HELD,65535^PERSON):groups(ITEM,65535))
    const body=this.object(id)
    this.loose.get(id)!.held=active
    body.setGravityScale(active?0:1,true)
  }
  pose(id:string):Pose{
    const body=this.object(id)
    if(this.stored.has(id))return {p:this.p(id),q:this.q(id),v:zero(),spin:zero(),sleep:true}
    return {p:this.p(id),q:this.q(id),v:this.velocity(id),spin:vec(body.angvel()),sleep:body.isSleeping()}
  }
  warp(id:string,p:Vec,q:Quat=yawQ(0),v:Vec=zero(),spin:Vec=zero(),sleep=false){
    const o=this.object(id)
    this.baskets.remove(id)
    this.moved.add(id)
    o.setTranslation(xyz(p),true);o.setRotation(rot(q),true)
    if(o.isKinematic()){
      o.setNextKinematicTranslation(xyz(p));o.setNextKinematicRotation(rot(q))
      if(this.fleet.has(id))this.fleet.update(id,vec(o.translation()),quat(o.rotation()))
    }
    else{o.setLinvel(xyz(v),true);o.setAngvel(xyz(spin),true);if(sleep)o.sleep()}
  }
  // A capsule grows up from the feet. Do not include the change of
  // centre in velocity or pass it through the dynamic body solver.
  overhead(foot:Vec,to:number,ignore?:string){
    if(to<=this.height)return null
    const rise=(to-this.height)/2
    const at:Vec=[foot[0],foot[1]+this.height-RADIUS+rise,foot[2]]
    return this.blocked(at,new R.Capsule(rise,RADIUS+.002),['player',ignore??''],yawQ(0),false,true)
  }
  resizeActor(foot:Vec,height:number){
    if(Math.abs(height-this.height)<=.00001)return
    this.setRiding(false,height)
    this.place(foot)
    this.world.propagateModifiedBodyPositionsToColliders()
  }
  private height=HEIGHT
  private supported=false
  private centre(p:Vec):Vec{return [p[0],p[1]+this.height*.5,p[2]]}
  place(p:Vec){this.ensure(p);this.warp('player',this.centre(p))}
  follow(p:Vec){this.object('player').setNextKinematicTranslation(xyz(this.centre(p)))}
  // The passenger still catches thrown objects. Only movement authority
  // transfers to the seat or vehicle. Keep an actual capsule at the torso.
  setRiding(riding:boolean,height=HEIGHT){
    const c=this.shapes.get('player')!
    if(riding!==this.supported){
      this.supported=riding
      c.setCollisionGroups(groups(PERSON,riding?ITEM:65535^HELD))
    }
    if(Math.abs(height-this.height)>.00001){
      this.height=height
      this.offset[1]=height*.5
      this.person=new R.Capsule(height*.5-RADIUS,RADIUS)
      c.setHalfHeight(height*.5-RADIUS)
    }
  }
  // Query the same Rapier broad phase by handle, avoiding an extra collider
  // lookup per candidate. A temporarily pinned prop still belongs to bodies.
  private readonly staticHandle=(handle:number)=>!this.bodies.has(this.colliderName(handle))
  private vertical(foot:Vec,above:number,below:number,ignore:string[],movable=false){
    // A small sphere against a very large slab drifts by a centimetre as the
    // GJK witness changes. Use its exact vertical ray first, then bridge only
    // sub-tyre cracks between two independently quantized tiles.
    const ray=new R.Ray({x:foot[0],y:foot[1]+above,z:foot[2]},{x:0,y:-1,z:0})
    const w=this.world
    const h=w.broadPhase.castRay(w.narrowPhase,w.bodies,w.colliders,ray,above+below,false,
      undefined,undefined,undefined,undefined,
      !movable&&!ignore.length?this.staticHandle:handle=>{
        const id=this.colliderName(handle)
        return (movable||!this.bodies.has(id))&&!ignore.includes(id)
      })
    let d=h?.timeOfImpact??Infinity,id=h?this.id(h.collider):''
    if(this.stream?.pending.size)for(const c of this.stream.pending.near(foot)){
      if(ignore.includes(this.id(c)))continue
      const t=c.castRay(ray,above+below,false)
      if(t>=0&&t<d){d=t;id=this.id(c)}
    }
    if(id)return {id,y:foot[1]+above-d}
  }
  /** Only the top face directly under the shoe provides transport.
   * Road probes deliberately stay static: a tyre never drives up its
   * own shell. A person can nevertheless walk, stop and jump on it. */
  platform(foot:Vec,reach=.065){
    if(this.supported)return
    const hit=this.vertical(foot,.022,reach,['player'],true)
    if(hit&&this.fleet.has(hit.id)&&!this.leaning.has(hit.id))return hit.id
  }
  platformVelocity(foot:Vec){
    const id=this.platform(foot)
    return id?vec(this.object(id).velocityAtPoint(xyz(foot))):undefined
  }
  carryPlatform(foot:Vec,walk:Vec,held:string|null,desired:Vec){
    if(!this.driving.size)return
    const id=this.platform(foot)
    if(!id)return
    const o=this.driving.get(id)
    if(!o)return
    // Some solver iterations already transfer part of the previous
    // platform velocity at a contact. Keep the resolved relative walk
    // bounded by the motor stroke; apply the new platform transform once.
    const step=Math.hypot(walk[0],walk[2]),intent=Math.hypot(desired[0],desired[2])
    if(step>intent+.00001){
      const f=intent/step
      walk[0]*=f;walk[2]*=f
    }
    const start=vadd(foot,walk)
    const [x,y,z,w]=quat(o.rotation())
    // Map the new foot contact from the old chassis into the next one.
    // This includes the tangential travel of a shoe away from the pivot.
    const local=rotateBy(delta(start,vec(o.translation())),[-x,-y,-z,w])
    const end=vadd(vec(o.nextTranslation()),rotateBy(local,quat(o.nextRotation())))
    const shift=delta(end,start)
    if(norm(shift)<1e-6)return
    const ignore=['player',id,held??'']
    const hit=this.sweep(this.centre(start),this.centre(end),this.person,ignore,false,undefined,undefined,true)
    const applied=hit?mul(shift,clamp((hit.distance-.004)/norm(shift))):shift
    this.follow(vadd(start,applied))
    return applied
  }
  // Acoustic contact also includes movable boxes and deployed panels.
  // This must not change which surfaces can support a vehicle or a seat.
  footprint(foot:Vec,held?:string|null){
    const ignore=held?['player',held]:['player']
    return this.vertical(foot,.18,.24,ignore,true)??this.support(foot,.18,.24,ignore)
  }
  support(foot:Vec,above=.38,below=.43,ignore:string[]=[]){
    const direct=this.vertical(foot,above,below,ignore)
    if(direct)return direct
    // Only bridge a sub-centimetre crack if BOTH edges carry weight.
    // A sphere sliding down one lip used to lower a stationary front wheel
    // below the slab, trapping the rider on a perfectly clear dismount side.
    for(const axis of [0,2]){
      const a:Vec=[...foot],b:Vec=[...foot]
      a[axis]-=.008;b[axis]+=.008
      const l=this.vertical(a,above,below,ignore)
      if(!l)continue
      const r=this.vertical(b,above,below,ignore)
      if(r&&Math.abs(l.y-r.y)<.024)return {id:l.id,y:(l.y+r.y)*.5}
    }
  }
  /** On an incline the capsule bears on its uphill side, so the ground
   * below its centre may be more than two skins away. Confirm the same
   * static face underfoot and within reach of the rounded sole. Never
   * extend the controller's jump, ledge or vehicle snap distances. */
  onIncline(foot:Vec){
    const skin=this.walk.offset()*2,minY=Math.cos(this.walk.maxSlopeClimbAngle())
    const ray=new R.Ray(xyz(foot),{x:0,y:-1,z:0})
    const h=this.world.castRayAndGetNormal(ray,(RADIUS+skin)/minY-RADIUS,false,undefined,undefined,undefined,undefined,
      c=>!this.bodies.has(this.id(c))&&!this.steps.has(this.id(c)))
    if(!h||h.normal.y<minY||h.normal.y>=.9999||(RADIUS+h.timeOfImpact)*h.normal.y>RADIUS+skin)return false
    const near=h.collider.contactShape(this.person,xyz(this.centre(foot)),this.object('player').rotation(),skin)
    return !!near&&near.normal1.y>=minY
  }
  reserve(id:string,reserved:boolean){
    if(!this.dynamic.includes(id))return
    // Stay at the exact transform that settled on the floor. Never respawn a bench.
    const body=this.object(id)
    if(reserved){body.setLinvel(xyz(zero()),true);body.setAngvel(xyz(zero()),true)}
    body.setBodyType(reserved?R.RigidBodyType.Fixed:R.RigidBodyType.Dynamic,true)
  }
  canPlaceHeld(id:string,from:Vec,to:Vec,q:Quat,other?:string){
    const shape=this.shapes.get(id)?.shape
    if(!shape||this.outside(to))return false
    const skip=['player',id,...other?[other]:[]]
    return !this.blocked(to,shape,skip,q)&&!this.cast(from,to,.085,skip)
  }
  // Only free dynamic bodies can yield to an advancing kinematic vehicle.
  // A reserved seat, a parked vehicle or a wall is always a solid obstacle.
  looseBounds(id:string){return this.loose.get(id)!}
  pushables(){return this.dynamic.filter(id=>this.object(id).isDynamic())}
  canStand(p:Vec,ignore?:string,sole=0,others:string[]=[]){
    if(this.outside(p))return false
    this.ensure(p)
    return !this.standBlocker(p,['player',ignore??'',...others],sole)
  }
  private headLift(p:Vec,ignore:string[]){
    const floor=this.vertical(p,.02,.024,ignore)
    return floor?clamp(floor.y+this.walk.offset()-p[1],0,this.walk.offset()):0
  }
  /** Pure for resident-space queries. Tagged stairs use their walk surface,
   * exactly as in the movement filter. Keep sole tolerance at the feet
   * without shrinking the shoulders or the head on a narrow landing. */
  standBlocker(p:Vec,ignore:string[],sole=0,padding=0,height=HEIGHT){
    const lift=clamp(sole,0,height-2*RADIUS-.015)
    const lo=RADIUS+.015+lift,hi=height-RADIUS+this.headLift(p,ignore)
    const center:Vec=[p[0],p[1]+(hi+lo)*.5,p[2]]
    return this.blocked(center,new R.Capsule((hi-lo)*.5,RADIUS+shell+padding),ignore,yawQ(0),false,true)
  }
  /** Straight-line walking clearance excludes only the step-height sole
   * band. Support is checked by the caller along the entire segment. */
  traceWalk(from:Vec,to:Vec,ignore:string[],height=HEIGHT){
    const lo=RADIUS+stepRise,hi=height-RADIUS+Math.max(this.headLift(from,ignore),this.headLift(to,ignore))
    const offset:Vec=[0,(hi+lo)*.5,0]
    return this.sweep(vadd(from,offset),vadd(to,offset),new R.Capsule((hi-lo)*.5,RADIUS+shell),ignore,false,undefined,undefined,true)
  }
  /** Conservative clearance proof for a *straight* segment of a standing
   * transfer. Enclose every standBlocker capsule, including the maximum
   * head lift, full sole and a 2 mm margin. A hit is inconclusive. The
   * caller still checks support, and samples the real path on any doubt. */
  clearStandingSegment(from:Vec,to:Vec,ignore:string[],height=HEIGHT){
    if(this.outside(from)||this.outside(to))return false
    const lo=RADIUS+.015,hi=height-RADIUS+this.walk.offset()
    const shape=new R.Capsule((hi-lo)*.5,RADIUS+shell+.002)
    const off:Vec=[0,(hi+lo)*.5,0],a=vadd(from,off),b=vadd(to,off)
    return !this.blocked(a,shape,ignore,yawQ(0),false,true)&&!this.blocked(b,shape,ignore,yawQ(0),false,true)&&
      !this.sweep(a,b,shape,ignore,false,undefined,undefined,true)
  }
  /** A grazing cast over a wide slab can return a diagonal GJK witness
   * several millimetres off an exactly flat face. Test the actual capsule
   * across the requested path, only when one box supports both endpoints. */
  private slabStep(desired:Vec,ignore?:string|null,ceiling?:Vec){
    const at=this.foot(),to=vadd(at,desired)
    const skipped=['player',ignore??'']
    const support=this.vertical(at,.02,.03,skipped)
    if(!support)return
    const floor=this.shapes.get(support.id)
    if(!floor||floor.shapeType()!==R.ShapeType.Cuboid||this.ramps.has(support.id)||this.steps.has(support.id))return
    const rot=floor.rotation()
    if(Math.abs(rot.x)+Math.abs(rot.z)>.00001)return
    const end=this.vertical(to,.023,.034,skipped)
    if(end?.id!==support.id||Math.abs(end.y-support.y)>.0001)return
    const step:Vec=[desired[0],end.y+this.walk.offset()-at[1],desired[2]]
    const player=this.object('player')
    const start=player.translation()
    start.y+=step[1]
    const sweep=(margin:number)=>this.world.castShape(start,player.rotation(),{x:step[0],y:0,z:step[2]},this.person,
      margin,1,false,undefined,undefined,undefined,player,c=>{
        const key=this.id(c)
        return key!==support.id&&key!==ignore&&!this.steps.has(key)
      })
    // A floor correction may not consume the character controller's skin.
    // Approaching a flank with less than that clearance can make the next
    // sweep alternate between two zero-time contacts for the entire tick.
    if(!ceiling){
      const hit=sweep(this.walk.offset())
      if(hit&&hit.collider.shapeType()===R.ShapeType.Cuboid&&!hit.collider.parent()?.isDynamic()){
        // At a near-zero TOI the cast's last separating axis can vary
        // sharply. Use the closest points before the sweep instead.
        const near=hit.collider.contactShape(this.person,start,player.rotation(),this.walk.offset()+Math.hypot(step[0],step[2]))
        const q=hit.collider.rotation(),dx=1-2*(q.y*q.y+q.z*q.z),dz=2*(q.x*q.z-q.w*q.y)
        const normal=near?.normal1
        // Outside corners and the rounded crown under a lintel do not
        // define a lateral plane. Keep the exact capsule test for those,
        // and preserve the solver's impulse against a loose body.
        const flank=normal&&Math.max(Math.abs(dx*normal.x+dz*normal.z),Math.abs(dx*normal.z-dz*normal.x))
        if(near&&normal&&flank&&flank>.999&&Math.abs(normal.y)<.04&&
           Math.abs(normal.x*step[2]-normal.z*step[0])>.08*Math.hypot(step[0],step[2])){
          // Preserve travel up to the lateral contact, then keep only its
          // tangent. Re-sweep the whole chord against every shape, including
          // the original contact. A second wall is never skipped at a corner.
          const {x,z}=near.normal1
          const inward=Math.min(0,x*step[0]+z*step[2])/(x*x+z*z)
          // Recover pre-existing sub-skin contacts out of the stopped
          // component, never by increasing the requested speed.
          const push=clamp(this.walk.offset()-near.distance,inward,-inward)-inward
          step[0]+=x*push;step[2]+=z*push
          if(!sweep(shell)&&!this.standBlocker(vadd(at,step),skipped))return {step,hit:this.id(hit.collider)}
          return
        }
      }
    }
    const hit=sweep(shell)
    const obstruction=hit?this.id(hit.collider):this.standBlocker(vadd(at,step),skipped)
    if(obstruction){
      // A low lintel redirects the ordinary slide into the floor. Only
      // the common horizontal tangent of those two surfaces is available.
      if(!ceiling&&hit&&hit.normal1.y<-.38)ceiling=vec(hit.normal1)
      if(!ceiling)return
      const [x,,z]=ceiling,len=x*x+z*z
      const free=hit?Math.max(0,hit.time_of_impact-shell/Math.max(shell,Math.hypot(step[0],step[2]))):0
      const push=len>.00001?(1-free)*Math.min(0,(x*step[0]+z*step[2])/len):0
      step[0]-=x*push;step[2]-=z*push
      if(len<=.00001)step[0]=step[2]=0
      if(sweep(shell)||this.standBlocker(vadd(at,step),skipped))step[0]=step[2]=0
      return {step,hit:obstruction}
    }
    return {step}
  }
  /** Keep a continuous push one contact across the controller skin. This
   * only affects diagnostics. Release on separation, rest or reversal. */
  pressing(id:string,velocity:Vec){
    const c=this.shapes.get(id)
    if(!c)return false
    const player=this.object('player')
    const near=c.contactShape(this.person,player.translation(),player.rotation(),this.walk.offset()*2)
    return near&&dot(vec(near.normal1),velocity)<-.01
  }
  /** Sweep the actual character shape, not the camera. */
  move(id:string,desired:Vec,ignore?:string|null,previous?:string|null){
    const k=id==='player'?this.walk:this.drive
    const obj=this.object(id)
    // The controller applies impulses inside computeColliderMovement,
    // before world.step. Observe only bodies admitted by the sweep.
    const before=new Map<string,Vec>()
    if(this.loose.size&&id==='player'){
      const nearby=new R.Capsule(this.height*.5-RADIUS,RADIUS+norm(desired)+k.offset()+.008)
      const ids:string[]=[]
      this.world.intersectionsWithShape(obj.translation(),obj.rotation(),nearby,c=>{
        const name=this.id(c)
        if(name!==ignore&&this.loose.get(name)?.held===false)ids.push(name)
        return true
      },R.QueryFilterFlags.ONLY_DYNAMIC)
      for(const key of ids)before.set(key,this.velocity(key))
    }
    // A sweep grazing the floor can report only that floor while also
    // approaching a nearby face. Check those broad-phase candidates on
    // a flat slab, without an extra query in ordinary free movement.
    let first:string|undefined,multiple=false
    // Rapier can inherit a moving platform's motion. Only ignore a
    // pedestrian at the player's side if they are *already* stepping
    // away and the player has planted their feet. Read the two body
    // poses before Rapier borrows the body set for the sweep callback.
    let parting:string[]|undefined
    if(id==='player'&&this.pedestrians.size&&Math.abs(desired[0])+Math.abs(desired[2])<.0001&&Math.abs(desired[1])<.003){
      const at=obj.translation()
      for(const key of this.pedestrians.keys()){
        const peer=this.object(key)
        if(!peer.isEnabled())continue
        const from=peer.translation()
        if(Math.abs(at.x-from.x)>.63||Math.abs(at.z-from.z)>.63||Math.abs(at.y-from.y-this.height/2)>=1.22)continue
        const d=Math.hypot(from.x-at.x,from.z-at.z),to=peer.nextTranslation()
        if(d<2*RADIUS+.05&&Math.hypot(to.x-at.x,to.z-at.z)>d+.00001)(parting??=[]).push(key)
      }
    }
    k.computeColliderMovement(this.shapes.get(id)!,xyz(desired),undefined,undefined,c=>{
      const key=this.id(c)
      if(id==='player'?this.steps.has(key):this.ramps.has(key))return false
      if(key===id||key===ignore||(id==='player'?this.loose.get(key)?.held:key==='player'))return false
      if(parting?.includes(key))return false
      if(!this.loose.has(key)){
        first??=key
        if(key!==first)multiple=true
      }
      return true
    })
    let d=vec(k.computedMovement()),grounded=k.computedGrounded()
    let hit:string|undefined,ceiling:Vec|undefined
    const impacts:{id:string;normal:Vec;at:Vec;impulse:number;relative:Vec}[]=[]
    for(let i=0;i<k.numComputedCollisions();i++){
      const c=k.computedCollision(i)
      if(!c?.collider)continue
      const key=this.id(c.collider)
      if(c.normal1.y<.56&&(!hit||key===previous))hit=key
      if(c.normal1.y<-.38&&!ceiling)ceiling=vec(c.normal1)
      const prior=before.get(key)
      if(prior){
        const normal=mul(vec(c.normal1),-1),change=dot(delta(this.velocity(key),prior),normal)
        const relative=delta(prior,mul(desired,1/DT))
        if(change>.0001&&dot(relative,normal)<-.66)
          impacts.push({id:key,normal,at:vec(c.witness1),impulse:this.object(key).mass()*change,relative})
        before.delete(key)
      }
      if(hit&&(!previous||hit===previous)&&!before.size)break
    }
    if(id==='player'&&desired[1]<0&&desired[1]>=-.002&&(!hit||!this.loose.has(hit))&&
       (hit||ceiling||previous||multiple&&Math.hypot(desired[0],desired[2])>shell||
        Math.abs(d[1])>.005||Math.abs(d[0]-desired[0])+Math.abs(d[2]-desired[2])>.001)){
      const straight=this.slabStep(desired,ignore,ceiling)
      if(straight){d=straight.step;grounded=true;hit=straight.hit}
    }
    obj.setNextKinematicTranslation(xyz(vadd(this.p(id),d)))
    return {d,grounded,hit,impacts}
  }
  blocked(p:Vec,shape:R.Shape,ignore:string[]=[],q:Quat=yawQ(0),mobileOnly=false,walking=false){
    let result:string|null=null
    // Other chassis may have completed a sweep in the same simulation step.
    // Query the reserved pose, not the old broad-phase proxy trailing it.
    if(this.driving.size)for(const [id,body] of this.driving){
      if(ignore.includes(id))continue
      const sections=this.panels.get(id),at=body.nextTranslation()
      if(sections){
        const angle=body.nextRotation()
        for(const part of sections)if(shape.intersectsShape(xyz(p),rot(q),part.shape,at,angle))return id
      }else{
        const hull=body.collider(0).shape
        if(!separateBoxes(p,shape,at,hull)&&shape.intersectsShape(xyz(p),rot(q),hull,at,body.nextRotation()))return id
      }
    }
    for(const key of this.moved){
      if(this.driving.has(key))continue
      const c=this.shapes.get(key)!
      if(ignore.includes(key)||!c.isEnabled())continue
      const parts=this.panels.get(key)
      if(parts){
        for(const part of parts)if(shape.intersectsShape(xyz(p),rot(q),part.shape,this.queryCentre(key,part),this.object(key).rotation()))return key
      }else if(shape.intersectsShape(xyz(p),rot(q),c.shape,this.queryCentre(key,c),this.object(key).rotation()))return key
    }
    if(!mobileOnly&&this.stream?.pending.size)for(const c of this.stream.pending.near(p,shape)){
      const key=this.id(c)
      if(!ignore.includes(key)&&c.intersectsShape(shape,xyz(p),rot(q)))return key
    }
    // Rapier can discard both ignored colliders before narrow-phase work.
    // Only exclude the whole driver when it owns a single collider. Panels,
    // baskets and other ignored IDs are still checked individually below.
    const driver=ignore[0]==='player'&&ignore[1]?this.object('player'):undefined
    const solo=driver?.numColliders()===1
    const w=this.world,skip=this.shapes.get(ignore[solo?1:0])
    w.broadPhase.intersectionsWithShape(w.narrowPhase,w.bodies,w.colliders,xyz(p),rot(q),shape,handle=>{
      const key=this.colliderName(handle)
      if((!walking||!this.steps.has(key))&&!this.moved.has(key)&&!this.driving.has(key)&&!ignore.includes(key)&&(!mobileOnly||this.bodies.has(key))){
        result=key;return false
      }
      return true
    },undefined,undefined,skip?.handle,solo?driver.handle:undefined)
    return result as string|null
  }
  /** World-space contact on static geometry. Query on demand after a hit
   * so clear driving never pays for a contact manifold. */
  staticContact(id:string,centre:Vec,size:Vec,rotation:Quat){
    return this.staticShapeContact(id,centre,new R.Cuboid(size[0]/2,size[1]/2,size[2]/2),rotation)
  }
  staticShapeContact(id:string,centre:Vec,shape:R.Shape,rotation:Quat,refine=false){
    const c=this.shapes.get(id)
    if(!c||!c.isEnabled()||this.bodies.has(id))return
    const hit=c.contactShape(shape,xyz(centre),rot(rotation),.002)
    if(!hit)return
    const at=vec(hit.point1),normal=vec(hit.normal1)
    // A separating vector at the last bisection can be microns long.
    // Reacquire the normal on the same face from the shape centre.
    // Never replace the witness with a nearer face in a compound mesh.
    if(refine&&hit.distance>-.001){
      const dir=delta(at,centre),d=norm(dir)
      const face=d>.01&&c.castRayAndGetNormal(new R.Ray(xyz(centre),xyz(dir)),1.01,true)
      if(face&&Math.abs(face.timeOfImpact-1)*d<.001)return {distance:hit.distance,at,normal:vec(face.normal)}
    }
    return {distance:hit.distance,at,normal}
  }
  /** World-axis half extents of the actor's real held or released shape. */
  extent(item:Entity):Vec{
    const body=item.body!
    if(body.shape==='ball')return [body.radius,body.radius,body.radius]
    if(body.shape==='lathe')return mul(envelope(body),.5)
    const [x,y,z,t]=this.q(item.id)
    const m=[
      [1-2*y*y-2*z*z,2*x*y-2*z*t,2*x*z+2*t*y],
      [2*x*y+2*z*t,1-2*x*x-2*z*z,2*y*z-2*t*x],
      [2*x*z-2*t*y,2*y*z+2*t*x,1-2*x*x-2*y*y]]
    return m.map(r=>r.reduce((n,v,i)=>n+Math.abs(v*body.size[i]*.5),0)) as Vec
  }
  resting(id:string,previous=false){
    const body=this.object(id),velocity=body.linvel()
    // The first step after a checkpoint can integrate gravity before a
    // contact pair is rebuilt. Allow at most that vertical increment for a
    // previously supported prop, still requiring actual support below it.
    if(Math.hypot(velocity.x,velocity.z)>=.09||Math.abs(velocity.y)>(previous?G*DT+.001:.09)||
      norm(vec(body.angvel()))>=.13)return false
    if(body.isFixed())return true // an occupied bench is pinned at its supported pose
    const shape=this.shapes.get(id)!
    let supported=false
    this.world.contactPairsWith(shape,other=>{
      if(supported||this.id(other)==='player')return
      this.world.contactPair(shape,other,(contact,flipped)=>{
        if(contact.normal().y*(flipped?1:-1)<.17)return
        for(let i=0;i<contact.numContacts();i++)if(contact.contactDist(i)<=.002){supported=true;break}
      })
    })
    if(!supported&&(previous||body.isSleeping())){
      // A loaded sleeping body may keep no solver contacts until it wakes.
      // Check its actual support geometry, without waking or moving it.
      const at=body.translation(),r=body.rotation()
      this.world.intersectionsWithShape({x:at.x,y:at.y-.003,z:at.z},r,shape.shape,c=>{
        if(c.handle===shape.handle||this.id(c)==='player')return true
        const contact=c.contactShape(shape.shape,at,r,.002)
        if(contact&&contact.normal1.y>.17){supported=true;return false}
        return true
      })
    }
    return supported
  }
  personAtPanel(p:Vec,[x,y,z]:Vec,yaw:number){
    // The controller follows nearby moving kinematics before the capsule
    // overlaps them. Reserve a hand-width at the sides of an active leaf.
    const body=this.object('player')
    return this.shapes.get('player')!.shape.intersectsShape(body.translation(),body.rotation(),
      new R.Cuboid(x*.5+.086,y*.5+.012,z*.5+.086),xyz(p),rot(yawQ(yaw)))
  }
  box(p:Vec,size:Vec,ignore:string[]=[],yaw=0,mobileOnly=false,pad=0){
    return this.blocked(p,new R.Cuboid(...size.map(s=>Math.max(.005,s*.5+pad)) as Vec),ignore,yawQ(yaw),mobileOnly)
  }
  cast(from:Vec,to:Vec,r:number,ignore:string[]=[],fixed=false,witness?:Vec,refine=false){
    return this.sweep(from,to,new R.Ball(r),ignore,fixed,witness,refine?r:undefined)
  }
  /** A crossing pedestrian is handled by the view's sightline pass. Let
   * the camera keep its distance while still stopping at solid scenery. */
  castCamera(from:Vec,to:Vec,r:number,ignore:string[]=[],refine=false){
    return this.sweep(from,to,new R.Ball(r),ignore,false,undefined,refine?r:undefined,false,yawQ(0),'camera')
  }
  /** A solid that the hands cannot displace, including a closed door,
   * a parked vehicle or a reserved seat. Ignore the player's step-only
   * helpers and other people, exactly as for the held rigid body. */
  castGrip(from:Vec,to:Vec,r:number){
    return this.sweep(from,to,new R.Ball(r),[],false,undefined,undefined,false,yawQ(0),'grip')
  }
  castFixedShape(from:Vec,to:Vec,shape:R.Shape,q:Quat,witness?:Vec){
    return this.sweep(from,to,shape,[],true,witness,undefined,false,q)
  }
  private sweep(from:Vec,to:Vec,shape:R.Shape,ignore:string[],fixed:boolean,witness?:Vec,refine?:number,walking=false,q=yawQ(0),filter?:'grip'|'camera'){
    const holding=filter==='grip'
    const diff=delta(to,from),d=norm(diff)
    if(d<.00001)return null
    const w=this.world
    const h=w.broadPhase.castShape(w.narrowPhase,w.bodies,w.colliders,xyz(from),rot(q),xyz(diff),shape,
      0,1,true,undefined,holding?groups(HELD,65535^PERSON):undefined,undefined,undefined,
      fixed&&!ignore.length&&!walking&&!filter&&!this.moved.size?this.staticHandle:handle=>{
        const k=this.colliderName(handle)
        return !this.moved.has(k)&&!ignore.includes(k)&&(filter!=='camera'||!this.pedestrians.has(k))&&
          (!fixed||!this.bodies.has(k))&&(!walking||!this.steps.has(k))&&
          (!holding||!this.loose.get(k)?.body.isDynamic())
      })
    let best=h?{id:this.id(h.collider),distance:d*h.time_of_impact}:null
    if(h&&best&&refine&&best.distance>.06){
      // On long thin slabs GJK can vary by centimetres as the arm turns a
      // fraction of a pixel. Refit the contact to the nearest face locally.
      // Never advance through the boom's 55 mm skin or correct a grazing hit.
      const raw=best.distance
      for(let i=0;i<2;i++){
        const centre=vadd(from,diff,best.distance/d)
        const hit=h.collider.projectPoint(xyz(centre),true)
        if(!hit||hit.isInside)break
        const offset=delta(centre,vec(hit.point)),depth=norm(offset)
        const approach=-dot(diff,offset)/(d*depth)
        if(!(approach>.08))break
        const adjustment=(depth-refine)/approach
        best.distance=clamp(best.distance+adjustment,raw-.042,Math.min(d,raw+.042))
        if(Math.abs(adjustment)<.0001)break
      }
    }
    // The fixed witness is the rim touching a moving tyre. A point ray
    // misses vertical lips and cannot tell a kerb from a solid wall.
    let point=witness&&h?h.witness1:undefined
    if(this.stream?.pending.size)for(const c of this.stream.pending.near(from,shape,to)){
      const key=this.id(c)
      if(ignore.includes(key))continue
      const hit=c.castShape(xyz(zero()),shape,xyz(from),rot(q),xyz(diff),0,1,true)
      if(hit&&(!best||best.distance>hit.time_of_impact*d)){
        best={id:key,distance:hit.time_of_impact*d}
        if(witness)point=hit.witness1
      }
    }
    if(!fixed)for(const key of this.moved){
      const c=this.shapes.get(key)!,obj=this.object(key)
      if(!c.isEnabled()||ignore.includes(key)||holding&&(!(c.collisionGroups()&HELD)||obj.isDynamic()))continue
      for(const part of this.panels.get(key)??[c]){
        const hit=shape.castShape(xyz(from),rot(q),xyz(diff),part.shape,this.queryCentre(key,part),obj.rotation(),xyz(zero()),0,1,true)
        if(hit&&(!best||best.distance>hit.time_of_impact*d))best={id:key,distance:hit.time_of_impact*d}
      }
    }
    if(fixed&&witness&&point){witness[0]=point.x;witness[1]=point.y;witness[2]=point.z}
    return best
  }
  /** Query only reported strikes. A contact pair may include several
   * manifolds (e.g. the corner between two faces of a mesh). Preserve the
   * strongest contact and the total normal impulse in newton seconds. */
  private strike(a:number,b:number){
    let normal:Vec|undefined,at:Vec|undefined,impulse=0,strongest=-1
    this.world.narrowPhase.contactPair(a,b,(m,flipped)=>{
      let power=0
      for(let i=0;i<m.numContacts();i++)power+=m.contactImpulse(i)
      impulse+=power
      if(power<=strongest)return
      strongest=power
      const n=m.normal(),s=flipped?1:-1
      normal=[n.x*s,n.y*s,n.z*s]
      at=m.numSolverContacts()?vec(m.solverContactPoint(0)):undefined
    })
    return {normal,at,impulse}
  }
  /** The twelve-tick residency refresh is enough for ordinary footsteps.
   * A fast release, a warp or a spinning beam may reach beyond that padding
   * before the next refresh. Pin only the tiles touched by the swept bounds.
   * This never replaces a missing terrain sample with artificial support. */
  private sweepContacts(){
    const stream=this.stream!
    const bounds=stream.data.shape
    for(const {body,radius} of this.loose.values()){
      if(!body.isEnabled()||body.isSleeping()&&radius<=9)continue
      const {x,y,z}=body.translation(),v=body.linvel()
      const dx=v.x*DT,dz=v.z*DT,d=Math.max(Math.abs(dx),Math.abs(dz))
      if(!Number.isFinite(d))continue
      let start=0,end=1
      // Clip extraordinary velocities to the archive bounds before
      // enumerating tiles. The rigid body's trajectory is left untouched.
      if(d>bounds.tile){
        for(const [a,u,min,size] of [[x,dx,bounds.x,bounds.width],[z,dz,bounds.z,bounds.height]]){
          if(!u)continue
          const l=(min-radius-a)/u,r=(min+size+radius-a)/u
          start=Math.max(start,Math.min(l,r));end=Math.min(end,Math.max(l,r))
        }
        if(end<start)continue
      }
      const length=(end-start)*d,slices=Math.max(1,Math.ceil(length/bounds.tile))
      for(let i=0;i<slices;i++){
        const t=start+(end-start)*(i+.5)/slices
        stream.ensure([x+dx*t,y,z+dz*t],radius+.02+length/(2*slices))
      }
    }
  }
  private refinement=1
  // Transient for this 90 Hz step only. No change to body lifetime, sleep,
  // contacts, filters or the CCD configuration stored in a checkpoint.
  private readonly sweptRounds:R.RigidBody[]=[]
  private lastSlices=1
  get contactSteps(){return this.lastSlices}
  /** A solver slice targets at most 19 mm of normal approach, reduced
   * for thin objects. CCD remains enabled beyond the 20-slice cost bound. */
  refineContact(travel:number,half:number){
    const stride=clamp(.35*half,.005,.019)
    this.refinement=Math.max(this.refinement,Math.min(20,Math.ceil(travel/stride)))
  }
  // A distant moving vehicle must not switch every soft round on campus
  // to 20 global solver steps. Enclose each chassis (including local panels)
  // for its whole translation AND any rotation about its origin. If the
  // bounds overlap, keep the original refinement and CCD, even for a near miss.
  private sweptVehicles:{x:number;y:number;z:number;r:number}[]=[]
  private shapeBound=new WeakMap<R.Shape,number>()
  private vehicleSweep(body:R.RigidBody){
    const a=body.translation(),b=body.nextTranslation()
    let radius=0
    for(let i=0;i<body.numColliders();i++){
      const collider=body.collider(i),shape=collider.shape
      let r=this.shapeBound.get(shape)
      if(r===undefined){
        if(shape instanceof R.Cuboid)r=norm(vec(shape.halfExtents))
        else if(shape instanceof R.ConvexPolyhedron){
          r=0
          const pts=shape.vertices
          for(let j=0;j<pts.length;j+=3)r=Math.max(r,Math.hypot(pts[j],pts[j+1],pts[j+2]))
        }else return false
        if(!(r>0&&Number.isFinite(r)))return false
        this.shapeBound.set(shape,r)
      }
      const t=collider.translationWrtParent()
      radius=Math.max(radius,r+(t?norm(vec(t)):0)+collider.contactSkin())
    }
    this.sweptVehicles.push({x:(a.x+b.x)*.5,y:(a.y+b.y)*.5,z:(a.z+b.z)*.5,
      r:radius+Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z)*.5+.01})
    return true
  }
  /** Maximum approach of another shape during this control tick. New
   * broad-phase entries and rotating articulated assemblies keep the
   * original solver budget. Turning upright capsules sweep no extra space. */
  private closingDistance(){
    this.sweptVehicles.length=0
    if(this.stream?.pending.size||this.looseFrames.size)return Infinity
    for(const body of this.driving.values())if(!this.vehicleSweep(body))return Infinity
    for(const key of this.moved)if(!this.loose.get(key)?.foam)return Infinity
    let reach=0
    for(const b of this.kinematic){
      if(!b.isEnabled())continue
      const x=b.translation(),y=b.nextTranslation(),q=b.rotation(),u=b.nextRotation()
      reach=Math.max(reach,Math.hypot(x.x-y.x,x.y-y.y,x.z-y.z))
      if((q.x!==u.x||q.y!==u.y||q.z!==u.z||q.w!==u.w)&&
        (q.x||q.z||u.x||u.z||b.numColliders()!==1||b.collider(0).shapeType()!==R.ShapeType.Capsule))return Infinity
    }
    for(const {body,radius,round} of this.loose.values()){
      if(!body.isEnabled()||!body.isDynamic()||body.isSleeping())continue
      const v=body.linvel(),w=round?undefined:body.angvel()
      reach=Math.max(reach,DT*(Math.hypot(v.x,v.y,v.z)+(w?radius*Math.hypot(w.x,w.y,w.z):0)
        +G*DT*Math.abs(body.gravityScale())))
    }
    // Include a second body closing from the opposite direction and the
    // rise of a crouched capsule between broad-phase updates.
    return 2*reach+.018
  }
  /** Test a foam sphere's swept bounds, then ask how quickly it closes
   * on the actual surface. Speed along the pavement is not an impact.
   * A confirmed obstacle retains the normal high-speed contact budget.
   * Zero means the complete swept volume has cleared features requiring
   * a time-of-impact pass. A glancing support is still solved normally. */
  private foamSweep(body:R.RigidBody,v:R.Vector,radius:number,travel:number,closing:number){
    if(!(closing<.6))return travel
    const a=body.translation(),q=body.rotation(),shape=body.collider(0).shape
    const dx=v.x*DT,dy=v.y*DT,dz=v.z*DT
    const mid={x:a.x+dx*.5,y:a.y+dy*.5,z:a.z+dz*.5}
    const pad=DT*DT*G*Math.abs(body.gravityScale())+.005
    const radiusAtRest=radius+travel*.5+pad
    for(const box of this.sweptVehicles){
      const r=box.r+radiusAtRest+closing
      if((mid.x-box.x)**2+(mid.y-box.y)**2+(mid.z-box.z)**2<=r*r)return travel
    }
    let meet=0
    const acceleration={x:dx,y:dy-DT*DT*G*body.gravityScale(),z:dz}
    this.world.intersectionsWithShape(mid,q,new R.Ball(radiusAtRest),other=>{
      const hit=other.contactShape(shape,a,q,travel+pad)
      if(!hit)return true
      const n=hit.normal1,approach=-(n.x*dx+n.y*dy+n.z*dz)
      // A deeply compressed resting contact needs a second solve even
      // when its velocity is tangential. Do not scale it with spin.
      if(n.y>=.65&&hit.distance<-.006)meet=Math.max(meet,Math.min(travel,radius*.39))
      // A single mesh can contain a wall at the end of a floor. A
      // supporting plane proves separation only for a convex collider.
      if(n.y<.65&&hit.distance<=approach+pad){meet=travel;return false}
      if(other.shapeType()===R.ShapeType.TriMesh){
        // Cast the tangent sweep just clear of the supporting triangle.
        // Otherwise a resting contact at t=0 can hide a second face.
        const resting=n.y>=.65&&hit.distance<=pad
        const lift=resting?clamp(pad-hit.distance,0,radius*.45):0
        const start=lift?{x:a.x+n.x*lift,y:a.y+n.y*lift,z:a.z+n.z*lift}:a
        const step=resting&&approach>=0?{x:dx+n.x*approach,y:dy+n.y*approach,z:dz+n.z*approach}:acceleration
        const face=other.castShape({x:0,y:0,z:0},shape,start,q,step,0,1,true)
        if(face&&face.normal1.y<.65){meet=travel;return false}
      }
      if(hit.distance<=approach+pad&&approach>.012)meet=Math.max(meet,Math.min(travel,approach))
      return true
    },R.QueryFilterFlags.ONLY_FIXED)
    if(meet===travel)return meet
    // Newly released children enter Rapier's query tree on the next
    // step. Compare their real swept paths explicitly for this step.
    for(const id of this.moved){
      const peer=this.loose.get(id)!
      if(peer.body===body||!peer.body.isEnabled())continue
      const p=peer.body.translation(),u=peer.body.linvel()
      const x=p.x-a.x,y=p.y-a.y,z=p.z-a.z
      const i=dx-u.x*DT,j=dy-u.y*DT,k=dz-u.z*DT
      const time=clamp((x*i+y*j+z*k)/(i*i+j*j+k*k||1))
      if(Math.hypot(x-time*i,y-time*j,z-time*k)<=radius+peer.radius+pad)return travel
    }
    this.world.intersectionsWithShape(mid,q,new R.Ball(radiusAtRest+closing),other=>{
      const host=other.parent()
      if(!host)return true
      const moving=host.isKinematic(),p=host.translation(),u=moving?host.nextTranslation():host.linvel()
      const x=moving?u.x-p.x:u.x*DT,y=moving?u.y-p.y:u.y*DT,z=moving?u.z-p.z:u.z*DT
      const movingBox=!moving&&other.shapeType()!==R.ShapeType.Ball&&!host.isSleeping()
      const spin=movingBox?DT*norm(vec(host.angvel()))*(this.loose.get(this.id(other))?.radius??1):0
      const length=Math.hypot(dx-x,dy-y,dz-z)
      const contact=other.contactShape(shape,a,q,length+pad+spin)
      if(!contact)return true
      const n=contact.normal1
      if(contact.distance>n.x*(x-dx)+n.y*(y-dy)+n.z*(z-dz)+pad+spin)return true
      meet=travel
      return false
    },R.QueryFilterFlags.EXCLUDE_FIXED,undefined,undefined,body)
    return meet
  }
  private anticipate(){
    let closing:number|undefined
    this.sweptRounds.length=0
    for(const {body,radius,half,round,held,foam} of this.loose.values()){
      // The hand spring is already integrated once per control tick. Its
      // opposed pull against a shelf is not a free impact.
      // A live dribble retains possession while gravity and ground
      // impacts take over from the freely suspended hand spring.
      if(!body.isEnabled()||(held&&body.gravityScale()===0)||body.isSleeping()||!body.isDynamic())continue
      const v=body.linvel(),w=round?undefined:body.angvel()
      const spin=w?radius*Math.hypot(w.x,w.y,w.z):0
      const travel=DT*(Math.hypot(v.x,v.y,v.z)+spin)
      if(travel<.015)continue
      if(travel>Math.min(.177,half)){
        if(foam&&!held&&body.isCcdEnabled()){
          closing??=this.closingDistance()
          const meet=this.foamSweep(body,v,radius,travel,closing)
          if(meet>0)this.refineContact(meet,half)
          else this.sweptRounds.push(body)
          continue
        }
        this.refineContact(travel,half)
        continue
      }
      const at=body.translation(),r=body.rotation(),b=body.collider(0)
      // The faster of two converging bodies sees their combined sweep.
      // Tangential motion across a flat floor need not split a frame.
      this.world.intersectionsWithShape(at,r,new R.Ball(radius+2*travel+.004),other=>{
        const contact=other.contactShape(b.shape,at,r,2*travel+.003)
        if(!contact)return true
        const n=contact.normal1,u=other.parent()?.linvel()
        const approach=DT*(spin+n.x*((u?.x??0)-v.x)+n.y*((u?.y??0)-v.y)+n.z*((u?.z??0)-v.z))
        if(approach>.014&&contact.distance<=approach+.002)this.refineContact(approach,half)
        return true
      },undefined,b.collisionGroups(),b,body)
    }
  }
  step(hit:(a:string,b:string,strike:()=>ReturnType<Physics['strike']>)=>void){
    if(this.stream)this.sweepContacts()
    this.anticipate()
    const n=this.lastSlices=this.refinement
    this.refinement=1
    this.frameHits.clear()
    const solve=()=>{
      this.world.step(this.queue)
      // A grip may strike the same road on which the tyres are already
      // rolling. A collision-start callback alone will miss that sound.
      for(const id of this.looseFrames){
        const c=this.object(id).collider(0)
        this.world.contactPairsWith(c,other=>{
          const target=this.id(other)
          if(target===id||target==='player')return
          const {impulse,at}=this.strike(c.handle,other.handle)
          if(impulse>(this.frameHits.get(id)?.impulse??0))this.frameHits.set(id,{target,impulse,at})
        })
      }
      // Drain before another substep can retire the contact manifold.
      this.queue.drainCollisionEvents((a,b,start)=>{
        if(start)hit(this.names.get(a)??'world',this.names.get(b)??'world',()=>this.strike(a,b))
      })
    }
    // The conservative sweep already included the fixed mesh, newly
    // released neighbours, moving targets, gravity and tolerances. Avoid
    // running Rapier's global TOI search again for each clear pellet.
    // All uncertain paths keep full refinement AND continuous detection.
    // Suspend only during the actual solve, never during broadphase checks.
    const clear=this.sweptRounds
    try{
      for(const body of clear)body.enableCcd(false)
      if(n===1)solve()
      else this.substep(n,solve)
    }finally{
      for(const body of clear)body.enableCcd(true)
      clear.length=0
    }
    for(const id of this.looseFrames)this.fleet.update(id,this.p(id),this.q(id))
    for(const [id,o] of this.driving)this.fleet.update(id,vec(o.translation()),quat(o.rotation()))
    this.driving.clear()
    this.moved.clear()
    if(this.stream){
      this.stream.pending.clear()
      if(++this.elapsed%12===0)this.refresh(this.foot())
    }
  }
  private substep(n:number,solve:()=>void){
    // Keep controls at 90 Hz. During refinement, moving doors, the
    // player and every other kinematic body must advance together.
    const paths=[...this.kinematic,...this.driving.values()].map(b=>({
      b,x:b.translation(),q:b.rotation(),y:b.nextTranslation(),r:b.nextRotation()
    })).filter(({x,y,q,r})=>x.x!==y.x||x.y!==y.y||x.z!==y.z||q.x!==r.x||q.y!==r.y||q.z!==r.z||q.w!==r.w)
    this.world.timestep=DT/n
    try{
      for(let i=1;i<=n;i++){
        const f=i/n,g=1-f
        for(const {b,x,q,y,r} of paths){
          const t=q.x*r.x+q.y*r.y+q.z*r.z+q.w*r.w<0?-f:f
          b.setNextKinematicTranslation({x:g*x.x+f*y.x,y:g*x.y+f*y.y,z:g*x.z+f*y.z})
          const a=g*q.x+t*r.x,c=g*q.y+t*r.y,d=g*q.z+t*r.z,e=g*q.w+t*r.w
          const scale=1/Math.hypot(a,c,d,e)
          b.setNextKinematicRotation(i===n?r:{x:a*scale,y:c*scale,z:d*scale,w:e*scale})
        }
        solve()
      }
    }finally{this.world.timestep=DT}
  }
  dispose(){this.queue.free();this.world.free()}
}
