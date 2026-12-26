// SPDX-License-Identifier: MIT
import type {Entity,Vec} from '../content/schema'
import type {World} from '../kernel/world'
import {latheBounds} from '../content/lathe'
import {playerInZone,zoneDestination} from '../kernel/zones'
import {cabinEntries,pilot} from './cabin'
import {vehicleFoot} from './riding'
import {RoadPlanner} from './roadPlanner'
import {deskLandings,seatPassage,seatApproach,seatEntries,seatReach} from './transfer'
import {chairPath} from './chairStep'
import {aisle} from './aisles'
import {dist,plane,vadd,delta,clamp,dot,inBox,right,forward,look,wave} from '../kernel/math'

// Keep write-capable methods (ensure, canStand, step, request) outside the
// navigation port. Neither a map preview nor an Agent should page in physics.
export type NavigationSource=Readonly<Pick<World,'def'|'defs'|'actor'|'state'|'position'|'anchors'|'doors'|'zones'|'rides'>> & {
  readonly seats:Pick<World['seats'],'resolve'>
  readonly physics:Readonly<Pick<World['physics'],'mutable'|'cast'|'support'|'outside'|'dryEdge'|'waterAt'|'standBlocker'|'contactBox'|'traceWalk'>> & {
    readonly stream?:Readonly<Pick<NonNullable<World['physics']['stream']>,'data'|'active'>>
  }
}
export type RouteMode='walk'|'ride'
type Path=World['def']['paths'][number]
export type Itinerary={
  points:Vec[];distance:number;reachable:boolean;via:string[];blocked?:string;alternative?:string;parking?:Vec;approach?:boolean
  transfer?:{entrance:string;label:string;destination:string}
  advisory?:{code:string;at:Vec}
  boarding?:{id:string;yaw:number}
  interaction?:{kind:'sit';host:string;slot:string;yaw:number}
}
const length=(pts:Vec[])=>pts.reduce((total,p,i)=>total+(i?dist(pts[i-1],p):0),0)
function finish(raw:Vec[],via:string[],extra:Partial<Itinerary>={}):Itinerary{
  const points:Vec[]=[]
  for(const q of raw)if(!points.length||dist(points.at(-1)!,q)>.06)points.push(q)
  return {points,via,distance:length(points),reachable:true,...extra}
}
function foot(a:Vec,b:Vec,q:Vec){
  const step=delta(b,a)
  return vadd(a,step,clamp(dot(delta(q,a),step)/(dot(step,step)||1)))
}
// A commanded lock invalidates the whole doorway immediately. A cast
// against the current leaf alone would direct walkers into a closing gap.
export function gateIntersection(a:Vec,b:Vec,door:Entity){
  if(door.body?.shape!=='box')return
  const yaw=door.yaw??0,c=door.p,size=door.body.size
  const rel=delta(a,c),run=delta(b,a)
  let enter=0,exit=1
  const ray=(offset:number,d:number,r:number)=>{
    if(Math.abs(d)<1e-8)return Math.abs(offset)<=r
    const u=(-r-offset)/d,v=(r-offset)/d
    enter=Math.max(enter,Math.min(u,v));exit=Math.min(exit,Math.max(u,v))
    return enter<=exit
  }
  const x=right(yaw),z=forward(yaw)
  return ray(rel[1]+.89,run[1],size[1]*.5+.84)&&ray(dot(rel,x),dot(run,x),size[0]*.5+.29)&&
    ray(dot(rel,z),dot(run,z),size[2]*.5+.29)?enter:undefined
}
/** Line-of-sight graph. The author supplies the important bends and landings.
 * Recheck both endpoints against the live physics world. Avoid shortcuts
 * through glass or across floors even when those points are close on a map. */
export class Navigation{
  readonly nodes:Vec[]=[]
  readonly edges=new Map<number,number[]>()
  readonly outdoor?:RoadPlanner
  readonly corridors=new Map<string,Path>()
  private ignore:string[]
  private names:string[]=[]
  private vehicleNodes=new Set<number>()
  private localStops=new Set<string>()
  private meeting=new Map<string,Entity[]>()
  private zoneStops=new Map<string,Entity[]>()
  private built=false
  private ignoredAtRuntime:string[]=[]
  private fittings:{centre:Vec;radius:number}[]=[]
  private fittingMasks=new Map<number,Set<number>>()
  private checkRuntime=false
  constructor(private w:NavigationSource){
    this.ignore=['player',...w.physics.mutable]
    const add=(p:Vec,id:string,rideOnly=false)=>{
      const i=this.nodes.findIndex(v=>dist(v,p)<.08)
      if(i<0){
        if(rideOnly)this.vehicleNodes.add(this.nodes.length)
        this.nodes.push(p);this.names.push(id)
      }else if(!rideOnly)this.vehicleNodes.delete(i)
    }
    const surface=w.physics.stream?.data
    if(surface?.roads){
      const roads=this.outdoor=new RoadPlanner(surface,w.def.entities)
      for(const e of w.def.entities){
        const b=e.body
        if(b?.shape!=='lathe'||b.rotation)continue
        const {r,min,max}=latheBounds(b),[x,y,z]=e.p,floor=roads.surfaceAt(x,z)
        if(y+min>floor+1.72||y+max<floor+.12)continue
        this.fittings.push({centre:e.p,radius:r})
      }
    }
    for(const p of w.def.paths){
      if(p.destination)this.corridors.set(p.destination,p)
      else for(const v of p.points)add(v,p.id,p.rideOnly)
    }
    // Atlas landmarks use the outdoor graph. A local stop belongs to an
    // authored room/path, regardless of the name of its content package.
    // When a person is on duty, use the public side of a counter,
    // not the collider occupied by the person behind it. Reuse the
    // authored walk so a mark on an upper floor includes its stairs.
    const meeting=(id:string,stop?:string)=>{
      const e=stop&&w.defs.get(stop)
      if(!e||!e.anchor)return
      const list=this.meeting.get(id)??[]
      if(!list.includes(e))list.push(e)
      this.meeting.set(id,list)
    }
    for(const a of w.def.actions){
      if(a.errand){
        meeting(a.errand.host,a.at)
        if(a.errand.kind==='deliver')meeting(a.errand.recipient,a.errand.stop)
      }
      if(a.story&&!a.story.topic){
        for(const r of a.story.cast)meeting(r.id,r.at)
        if(a.story.walk)meeting(a.story.cast[0].id,a.story.walk.arrival)
      }
    }
    const authored=this.nodes.slice()
    for(const e of w.anchors){
      if(e.anchor?.meet)meeting(e.anchor.meet,e.id)
      if(this.outdoor&&!e.tags?.includes('route.entry')&&
        (this.corridors.has(e.id)||!authored.some(v=>dist(e.p,v)<16)))continue
      this.localStops.add(e.id)
      add(e.p,e.id)
    }
  }
  clear(a:Vec,b:Vec){
    const p=this.w.physics
    const span=plane(a,b)
    if(p.dryEdge(a)||p.dryEdge(b)||Math.abs(a[1]-b[1])>span*.65+.22)return false
    if(this.checkRuntime&&this.w.doors.some(e=>this.w.state.gates[e.id].mode==='closed'&&gateIntersection(a,b,e)!==undefined))return false
    if(span<.12)return true
    // Two separated spheres miss a handlebar at waist height. Sweep
    // the same continuous shoulder-to-shin capsule as a walking transfer.
    if(p.traceWalk(a,b,this.checkRuntime?this.ignoredAtRuntime:this.ignore))return false
    if(this.checkRuntime&&span>1.5){
      // A turn can start a fraction of a stride before the waypoint.
      // Leave that margin around a parked vehicle along the next leg.
      const side=p.cast(vadd(a,[0,.71,0]),vadd(b,[0,.71,0]),.46,this.ignoredAtRuntime)
      if(side&&side.distance>.02&&side.distance<span-.15&&this.w.defs.get(side.id)?.ride)return false
    }
    const parts=Math.ceil(span/.9)
    for(let i=1;i<parts;i++){
      const q=vadd(a,delta(b,a),i/parts),ray=vadd(q,[0,.37,0])
      const h=p.cast(ray,vadd(q,[0,-.35,0]),.045,this.ignore)
      if(p.dryEdge(q)||!h||Math.abs(h.distance-.325)>.28)return false
    }
    return true
  }
  private build(){
    for(let i=0;i<this.nodes.length;i++)this.edges.set(i,[])
    for(let i=0;i<this.nodes.length;i++){
      for(let j=i+1;j<this.nodes.length;j++){
        const a=this.nodes[i],b=this.nodes[j]
        if(dist(a,b)>59||!this.clear(a,b))continue
        this.edges.get(i)!.push(j);this.edges.get(j)!.push(i)
      }
    }
    this.built=true
  }
  private prepare(id?:string){
    this.ignoredAtRuntime=this.ignore.filter(k=>k==='player'||k===id||k===this.w.actor.held||k===this.w.actor.riding||
      (this.w.state.gates[k]?this.w.state.gates[k].mode!=='closed'&&!this.w.state.gates[k].blocked:this.w.defs.get(k)?.body?.shape==='ball'))
    this.checkRuntime=true
  }
  get mode():RouteMode{return this.w.actor.riding?'ride':'walk'}
  to(id:string,start=this.w.actor.p,mode=this.mode):Itinerary{
    if(id==='navigation.pin'){
      const pin=this.w.state.pin
      if(pin)return this.toPoint(pin,start,mode)
    }
    const slot=this.w.seats.resolve(id)
    const e=this.w.defs.get(slot?.host??id)
    if(!e)throw Error('unknown-id')
    const link=e.anchor?.transfer
    if(link){
      const room=this.w.defs.get(link.room)!
      if(!playerInZone(start,room)){
        const leg=this.to(link.entrance,start,mode)
        return leg.reachable?{...leg,transfer:{entrance:link.entrance,label:link.label,destination:id}}:leg
      }
      this.prepare(id)
      if(this.clear(start,e.p))return finish([start,e.p],[])
      let best:Itinerary|undefined
      for(const lane of link.lanes??[]){
        const points=[start,...lane,e.p]
        if(points.slice(1).some((p,i)=>!this.clear(points[i],p)))continue
        const leg=finish(points,[])
        if(!best||leg.distance<best.distance)best=leg
      }
      return best??this.failure(start,e.p,'route.indoor')
    }
    if(e.seat)return this.seat(e,start,mode,slot?.slot)
    if(e.ride&&mode==='walk')return this.vehicle(e,start)
    // A trigger's midpoint may sit in a table, above a deck or between
    // floors. Prefer a surveyed walk ending inside the actual sensor.
    if(zoneDestination(e)){
      if(playerInZone(start,e))return finish([start],[])
      let stops=this.zoneStops.get(id)
      if(!stops){
        stops=this.w.anchors.filter(a=>this.corridors.has(a.id)&&playerInZone(a.p,e))
        this.zoneStops.set(id,stops)
      }
      // Cache membership only. Doors, vehicles and the approach change.
      for(const stop of stops.slice().sort((a,b)=>dist(start,a.p)-dist(start,b.p))){
        this.prepare(stop.id)
        const plan=this.plan(start,stop.p,mode,stop)
        if(plan.reachable&&playerInZone(plan.points.at(-1)!,e))return plan
      }
    }
    const goal:Vec=[...this.w.position(id)]
    const stops=this.meeting.get(id)
    if(stops){
      let best:Entity|undefined,range=Infinity
      for(const v of stops){
        const gap=dist(v.p,goal)
        if(gap<range&&Math.abs(v.p[1]-goal[1])<1.1&&
          (gap<=2.7||gap<=6.8&&dist(v.p,e.p)<2.7&&dist(goal,e.p)<=5.1)){
          best=v;range=gap
        }
      }
      if(best){
        this.prepare(id)
        return this.plan(start,best.p,mode,best)
      }
    }
    if(!e.anchor){
      const h=this.w.physics.cast(vadd(goal,[0,.14,0]),vadd(goal,[0,-6,0]),.03,this.ignore)
      if(h)goal[1]+=.11-h.distance
    }
    this.prepare(id)
    return this.plan(start,goal,mode,e)
  }
  /** A route to a rideable ends beside its saddle. An authored access pair
   * belongs to a stationary bay, never to the vehicle after it moves. Map
   * previews only read resident contacts and the immutable street graph. */
  private parked(e:Entity){
    const v=this.w.state.vehicles[e.id]
    return !v.coast&&this.w.actor.riding!==e.id&&dist(this.w.position(e.id),e.p)<.09&&
      Math.abs(wave(v.yaw-(e.yaw??0)))<.08
  }
  private vehicle(e:Entity,start:Vec):Itinerary{
    const {physics:p}=this.w
    const r=e.ride!,v=this.w.state.vehicles[e.id],pos=this.w.position(e.id)
    const center=vehicleFoot(pos,r,v.yaw,v.pitch,v.roll),bay=this.parked(e)?r.access:undefined
    this.prepare()
    const ready=(route:Itinerary,stand:Vec):Itinerary=>({
      ...route,boarding:{id:e.id,yaw:look(stand,pilot(center,r,v))}
    })
    const width=e.body?.shape==='box'?e.body.size[0]*.5:.31
    const live=(q:Vec)=>!p.stream||p.stream.active.has('surface.ground.'+
      Math.floor(q[0]/p.stream.data.shape.tile)+'.'+Math.floor(q[2]/p.stream.data.shape.tile))
    const free=(q:Vec)=>!p.cast(vadd(q,[0,.39,0]),vadd(q,[0,1.42,0]),.269,this.ignoredAtRuntime)
    if(bay&&(!live(bay.stand)||free(bay.stand))){
      const {stand,entry}=bay
      const local=dist(stand,start)<4.6
      if(local&&(this.clear(start,stand)||dist(start,entry)<.16&&!live(entry)))
        return ready(finish([start,stand],[]),stand)
      const path=this.corridors.get(e.id)
      const trail=path?[stand]:[...bay.trail??[entry],stand]
      // Join a surveyed aisle from the closest visible point. A replan two
      // steps from a handlebar must not send the player back to the street.
      for(let i=trail.length-2;i>=0;i--){
        if(dist(start,trail[i])<4.5&&this.clear(start,trail[i])&&
          trail.slice(i+1).every((q,j)=>this.clear(trail[i+j],q)))
          return ready(finish([start,...trail.slice(i)],[]),stand)
      }
      const plan=this.plan(start,trail[0],'walk',e)
      if(plan.reachable&&!plan.approach){
        if(path)return ready(plan,stand)
        if(trail.slice(1).every((q,i)=>!live(q)||!live(trail[i])||this.clear(trail[i],q))){
          const end=finish([...plan.points,...trail.slice(1)],plan.via)
          return ready({...plan,...end},stand)
        }
      }else if(!local||!live(stand))return plan
    }
    // Moved/summoned vehicle. Prefer the closer reachable side of the
    // current chassis. Exterior previews without physics retain its height.
    const points:Vec[]=[]
    const candidates=r.cart?[vadd(pilot(center,r,v),forward(v.yaw),-.22)]:r.cabin?cabinEntries(center,r,v):[-1,1].map(side=>vadd(center,right(v.yaw),side*(width+.46)))
    for(const q of candidates){
      if(live(q)){
        const floor=p.support(q,.33,.48,this.ignore)
        if(!floor)continue
        q[1]=floor.y+.013
        if(!free(q))continue
      }
      points.push(q)
    }
    let fallback:Itinerary|undefined
    for(const q of points.sort((a,b)=>dist(a,start)-dist(b,start))){
      const route=this.plan(start,q,'walk',e)
      if(route.reachable&&!route.approach){
        // The street planner excludes the destination chassis from its
        // coarse obstacle mask so that it can reach a door. Test the
        // actual final approach against that moved chassis in 3D. The
        // closest door as the crow flies can be across a solid cabin.
        if(r.cabin){
          const body={...e,p:pos,yaw:v.yaw}
          if(route.points.some((a,i)=>i>0&&gateIntersection(route.points[i-1],a,body)!==undefined))continue
        }
        return ready(route,q)
      }
      if(!fallback||route.reachable)fallback=route
    }
    return fallback??this.failure(start,center,'boarding-blocked')
  }
  /** Check a short, level, archived aisle against currently live blockers.
   * Higher and lower floors are never joined by this connector. */
  private levelLink(from:Vec,goal:Vec){
    const p=this.w.physics
    const line=aisle(this.w.def,p.stream?.data,from,goal)
    if(!line||p.dryEdge(from))return
    for(let i=1;i<line.length;i++){
      const a=line[i-1],b=line[i]
      const steps=Math.ceil(plane(a,b)/.45)
      for(let j=1;j<=steps;j++)if(p.dryEdge(vadd(a,delta(b,a),j/steps)))return
      if(this.w.doors.some(e=>this.w.state.gates[e.id].mode==='closed'&&gateIntersection(a,b,e)!==undefined))return
      for(const h of [.34,.89,1.43]){
        if(p.cast(vadd(a,[0,h,0]),vadd(b,[0,h,0]),.29,this.ignoredAtRuntime))return
      }
    }
    return line
  }
  private aisle(start:Vec,goal:Vec,mode:RouteMode){
    const direct=this.levelLink(start,goal)
    if(direct)return finish(direct,[])
    if(!this.outdoor)return
    // Only join a verified approach to the same floor. Reuse the authored
    // corridor (including its staircase) to reach that approach from afar.
    const entries=[...this.corridors.keys()].map(id=>this.w.defs.get(id)!)
      .filter(e=>Math.abs(e.p[1]-goal[1])<.064&&plane(e.p,goal)<78&&plane(start,e.p)>.55)
      .sort((a,b)=>plane(a.p,goal)-plane(b.p,goal))
    for(const e of entries.slice(0,3)){
      const tail=this.levelLink(e.p,goal)
      if(!tail)continue
      const route=this.plan(start,e.p,mode,e)
      if(route.reachable&&!route.approach)return finish([...route.points,...tail],route.via,
        {parking:route.parking,advisory:route.advisory})
    }
  }
  /** Use the seat transform after any move/rotation. Prefer a front approach.
   * Ignore the seat itself only on the final docking sweep.
   * The actual sit command still authorizes the complete transition. */
  private seat(e:Entity,start:Vec,mode:RouteMode,slot?:string){
    this.prepare()
    const w=this.w,p=w.physics,slots=e.seat!.slots
      .filter(s=>!slot||e.id+'.'+s.id===slot)
      .sort((a,b)=>Math.abs(a.at[0])-Math.abs(b.at[0]))
    let stable=false
    for(const s of slots){
      const seat=w.seats.resolve(e.id+'.'+s.id)
      if(!seat?.stable)continue
      stable=true
      const dir=forward(seat.yaw),q=vadd(seat.p,dir,seatReach(p,seat))
      const support=(at:Vec)=>p.support(at,.28,.34)??p.stream?.data.levels(at[0],at[2]).find(s=>Math.abs(s.y-at[1])<.21)
      const floor=support(q)
      if(!floor||Math.abs(floor.y-seat.p[1])>.21||p.dryEdge(q))continue
      q[1]=floor.y
      if(p.cast(vadd(q,[0,.34,0]),vadd(q,[0,1.44,0]),.29,this.ignoredAtRuntime))continue
      const approach=seatApproach(p,seat.host,seat.p,seat.yaw)
      if(!seatEntries(seat.p,seat.yaw,approach).some(via=>{
        const step=support(via)
        if(!step||Math.abs(step.y-floor.y)>.105)return false
        via[1]=step.y
        return this.clear(q,via)&&!seatPassage(p,via,seat.p,seat.host)
      }))continue
      let route=this.plan(start,q,mode)
      // The end of a seat row can be hidden behind a bench or basket base.
      // Try a short, supported link from the aisle. Do not move the dock
      // into the neighbouring seat or route through the furniture.
      if(!route.reachable&&plane(start,q)<64){
        for(const offset of [0,.58,-.58,1.16,-1.16]){
          const at=vadd(vadd(q,dir,.82),right(seat.yaw),offset)
          const base=p.support(at,.18,.18)
          if(!base)continue
          at[1]=base.y
          if(!this.supported(at)||!this.clear(at,q))continue
          const aisle=this.plan(start,at,mode)
          if(!aisle.reachable||aisle.approach)continue
          route=finish([...aisle.points,q],aisle.via,{parking:aisle.parking,advisory:aisle.advisory})
          break
        }
      }
      if(!route.reachable||route.approach)route=this.aisle(start,q,mode)??route
      if(!route.reachable||route.approach)continue
      route.interaction={kind:'sit',slot:seat.slot,host:seat.host,yaw:seat.yaw}
      return route
    }
    // A desk chair has a narrow access path beside its back. Route to the
    // open end of that path, never to the seat itself or inside a tabletop.
    const room={cast:p.cast.bind(p),support:p.support.bind(p),contactBox:p.contactBox.bind(p),
      canStand:(q:Vec)=>!p.outside(q)&&!p.standBlocker(q,['player'])}
    for(const s of slots){
      const seat=w.seats.resolve(e.id+'.'+s.id)
      if(!seat?.stable)continue
      const {host,p:dock,yaw}=seat
      const side=dot(delta(start,dock),right(yaw))<0?-1:1
      const tried=new Set<number>()
      for(const {via,flank} of deskLandings(room,host,dock,yaw,side)){
        if(tried.has(flank)||p.dryEdge(via)||chairPath(p,{host,dock,yaw,via}))continue
        // Fixed-tick arrival checks do not need a full room flood fill
        // for the last standing stride. A void still cannot be crossed.
        const close=dist(start,via)<.85&&Math.abs(start[1]-via[1])<.07&&this.clear(start,via)&&
          !p.traceWalk(start,via,['player'])&&[.25,.5,.75].every(f=>{
            const q=vadd(start,delta(via,start),f)
            return !p.dryEdge(q)&&!!p.support(q,.067,.067)
          })
        const route=close?finish([start,via],[]):this.aisle(start,via,mode)??this.plan(start,via,mode)
        if(route.reachable&&!route.approach){
          route.interaction={kind:'sit',slot:seat.slot,host,yaw}
          return route
        }
        tried.add(flank)
        if(tried.size===2)break
      }
    }
    return this.failure(start,w.position(e.id),stable?'seat.blocked':'seat.unstable')
  }
  /** A map marker is never a collider or a travel target. Keep its XYZ
   * position distinct from the nearest verified point on the route. */
  toPoint(point:Vec,start=this.w.actor.p,mode=this.mode):Itinerary{
    this.prepare()
    if(!point.every(Number.isFinite))return this.failure(start,start,'road.bounds')
    const goal:Vec=[...point],road=this.outdoor
    if(road&&!road.data.inBounds(goal[0],goal[2],.54))return this.failure(start,goal,'road.bounds')
    // An exact 3D landmark includes its own approach (stairs, gallery etc.).
    const anchor=this.w.anchors.find(e=>dist(e.p,goal)<.08)
    if(anchor)return this.to(anchor.id,start,mode)
    if(mode==='walk'&&road&&plane(start,goal)<24&&this.supported(goal)){
      const steps=this.walkProfile(start,goal)
      if(steps)return finish(steps,[])
    }
    return this.plan(start,goal,mode)
  }
  /** A pin on a nearby porch need not share the street's elevation or
   * its one-metre mask. Follow successive resident supports, one tread
   * at a time. Never activate a tile or jump between stacked floors. */
  private walkProfile(start:Vec,goal:Vec){
    const p=this.w.physics,span=plane(start,goal)
    if(!span||Math.abs(goal[1]-start[1])>span*.65+.2||p.dryEdge(start))return
    if(this.w.doors.some(e=>this.w.state.gates[e.id].mode==='closed'&&gateIntersection(start,goal,e)!==undefined))return
    const steps=Math.ceil(span/.19),points:Vec[]=[start],run=delta(goal,start)
    let prior=start
    for(let i=1;i<=steps;i++){
      const q=vadd(start,run,i/steps)
      q[1]=prior[1]
      const base=p.support(q,.235,.235,this.ignoredAtRuntime)
      if(!base||p.dryEdge(q))return
      q[1]=base.y
      points.push(q)
      prior=q
    }
    if(Math.abs(prior[1]-goal[1])>.085)return
    points[steps]=goal
    for(let i=1;i<=steps;i++){
      const a=points[i-1],b=points[i]
      const hit=p.traceWalk(a,b,this.ignoredAtRuntime)
      if(!hit)continue
      // On a close run of steps the front of the capsule reaches the
      // next riser before its centre. Allow only that verified tread and
      // sweep again at its standing height, including full headroom.
      const next=points[Math.min(i+1,steps)],prev=points[Math.max(i-2,0)]
      const tread=next[1]>prev[1]?next:prev
      const lift=tread[1]-Math.max(a[1],b[1])
      if(lift<.01||p.support(tread,.045,.045,this.ignoredAtRuntime)?.id!==hit.id||
         p.traceWalk(vadd(a,[0,lift,0]),vadd(b,[0,lift,0]),this.ignoredAtRuntime))return
    }
    const line=[start]
    const profile=(i:number,j:number)=>{
      let peak=.055,k=-1
      for(let t=i+1;t<j;t++){
        const gap=Math.abs(points[t][1]-points[i][1]-(points[j][1]-points[i][1])*(t-i)/(j-i))
        if(gap>peak){peak=gap;k=t}
      }
      if(k<0){line.push(points[j]);return}
      profile(i,k);profile(k,j)
    }
    profile(0,steps)
    return line
  }
  private plan(start:Vec,goal:Vec,mode:RouteMode,e?:Entity){
    if(!this.outdoor||(!e?.plot&&(!e?.anchor||this.localStops.has(e.id))&&this.home(start)&&this.home(goal))){
      const known=e||this.supported(goal)
      if(known){
        const local=this.local(start,goal,mode==='ride')
        if(local.reachable||!this.outdoor||this.inside(start)||this.inside(goal)){
          if(local.reachable&&mode==='ride')local.parking=this.suggestParking(local.points,this.steepAt(local.points))
          return local
        }
      }else if(!this.outdoor||this.inside(goal))return this.failure(start,goal,'road.support')
    }
    return this.longTrip(start,goal,mode,e)
  }
  private home(p:Vec){return this.nodes.some(point=>plane(p,point)<58)}
  private gallery(p:Vec){
    return this.home(p)&&!!this.outdoor&&Math.abs(this.outdoor.surfaceAt(p[0],p[2])-p[1])>.45&&this.supported(p)
  }
  private supported(p:Vec){
    const physics=this.w.physics
    return !physics.dryEdge(p)&&!!physics.support(p,.19,.19)&&
      !physics.cast(vadd(p,[0,.43,0]),vadd(p,[0,1.41,0]),.28,this.ignoredAtRuntime)
  }
  /** A rider may dismount or a walker may turn around halfway down a
   * vehicle ramp. Only the occupied incline is eligible for an escape.
   * A route between ordinary floors still uses the pedestrian stairs. */
  private occupiedLane(at:Vec){
    for(const path of this.w.def.paths){
      if(!path.rideOnly)continue
      for(let j=1;j<path.points.length;j++){
        const a=path.points[j-1],b=path.points[j]
        if(Math.abs(a[1]-b[1])<.05)continue
        const q=foot(a,b,at)
        if(plane(q,at)<3.5&&Math.abs(at[1]-q[1])<.1&&this.clear(at,q))return path.id
      }
    }
  }
  private local(start:Vec,goal:Vec,riding=false,escape?:string):Itinerary{
    // A vehicle ramp and a staircase may connect the same floors. Search
    // drivable grades first. If none exists, retain the walk and park hint.
    const preferLane=riding&&this.vehicleNodes.size>0
    const canUse=(i:number)=>riding||!this.vehicleNodes.has(i)||this.names[i]===escape
    const clear=(a:Vec,b:Vec)=>(!preferLane||!this.steep(a,b))&&this.clear(a,b)
    const direct=dist(start,goal)
    if(clear(start,goal))return {points:[start,goal],distance:direct,via:[],reachable:true}
    if(!this.built){
      this.checkRuntime=false;this.build();this.checkRuntime=true
    }
    const n=this.nodes.length
    const scores=this.nodes.map((v,i)=>canUse(i)&&dist(start,v)<64&&clear(start,v)?dist(start,v):Infinity)
    const visit=new Set<number>()
    const dest=this.nodes.map((v,i)=>canUse(i)&&dist(v,goal)<64&&clear(v,goal)?dist(v,goal):Infinity)
    const prev=new Array<number>(n).fill(-1)
    let best=Infinity,end=-1
    for(let step=0;step<n;step++){
      let i=-1
      for(let j=0;j<n;j++)if(!visit.has(j)&&Number.isFinite(scores[j])&&(i<0||scores[j]<scores[i]))i=j
      if(i<0||scores[i]>best)break
      visit.add(i)
      if(scores[i]+dest[i]<best){end=i;best=scores[i]+dest[i]}
      for(const j of this.edges.get(i)!){
        const cost=scores[i]+dist(this.nodes[i],this.nodes[j])
        if(cost<scores[j]&&canUse(j)&&clear(this.nodes[i],this.nodes[j])){scores[j]=cost;prev[j]=i}
      }
    }
    const points:Vec[]=[],via:string[]=[]
    if(end<0){
      if(preferLane)return this.local(start,goal)
      if(!escape&&!riding&&this.vehicleNodes.size){
        const lane=this.occupiedLane(start)??this.occupiedLane(goal)
        if(lane)return this.local(start,goal,false,lane)
      }
      return this.failure(start,goal)
    }
    for(let i=end;i>=0;i=prev[i]){points.unshift(this.nodes[i]);via.unshift(this.names[i])}
    return {points:[start,...points,goal],distance:best,via,reachable:true}
  }
  private inside(p:Vec){
    return this.w.zones.some(e=>e.tags?.includes('interior')&&inBox(p,e.p,e.zone!.size))
  }
  private failure(start:Vec,goal:Vec,reason?:string):Itinerary{
    const w=this.w
    const obstacle=w.physics.cast(vadd(start,[0,.64,0]),vadd(goal,[0,.64,0]),.255,this.ignoredAtRuntime)
    const closed=w.doors.find(d=>(w.state.gates[d.id].mode==='closed'||w.state.gates[d.id].blocked)&&
      gateIntersection(start,goal,d)!==undefined)
    const fallback=w.anchors.filter(e=>e.anchor?.travel&&dist(goal,e.p)>1&&!this.inside(e.p))
      .sort((a,b)=>dist(a.p,goal)-dist(b.p,goal))[0]
    return {points:[start],distance:dist(start,goal),via:[],reachable:false,
      blocked:reason??closed?.id??obstacle?.id??'unverified',alternative:fallback?.id}
  }
  private steep(a:Vec,b:Vec){
    const rise=Math.abs(b[1]-a[1])
    return rise>.095&&rise>plane(a,b)*.31
  }
  /** A grade warning is informational. It never shortens the route, changes
   * the arrival test or requires a rider to get off at a building or zone. */
  private steepAt(points:Vec[]){
    let run=0
    for(let i=1;i<points.length;i++){
      const a=points[i-1],b=points[i]
      if(this.steep(a,b))return run
      run+=dist(a,b)
    }
    return Infinity
  }
  private suggestParking(points:Vec[],limit:number){
    if(!Number.isFinite(limit))return
    const road=this.outdoor
    let run=0,last=points[0],good:Vec|undefined
    for(let i=1;i<points.length&&run<limit-4.5;i++){
      const a=points[i-1],b=points[i],d=dist(a,b)
      for(let j=Math.min(d,limit-4.5-run);j>=0;j-=.5){
        const p=vadd(a,delta(b,a),j/d)
        if(!road||road.parking(p)){good=p;break}
      }
      last=vadd(a,delta(b,a),Math.min(1,(limit-4.5-run)/d))
      run+=d
    }
    return good??last
  }
  /** The outdoor end of the access path on this floor, if known. */
  streetExit(start:Vec):Vec|undefined{
    const road=this.outdoor
    if(!road)return
    this.prepare()
    const path=this.departure(start)
    if(path)return [...path.points.at(-1)!]
    if(Math.abs(start[1]-road.surfaceAt(start[0],start[2]))<.48)return [...start]
  }
  /** Attach only to the matching 3D corridor, never the level above.
   * Locations at a shared stair landing can follow the same prefix. */
  private departure(a:Vec,preferred?:Path){
    let best=4.2,result:{points:Vec[];path:Path;index:number}|undefined
    const road=this.outdoor!
    const levelGap=(v:Vec)=>Math.abs(v[1]-road.surfaceAt(v[0],v[2]))
    for(const path of this.corridors.values()){
      if(plane(a,path.points[0])>205)continue
      for(let j=1;j<path.points.length;j++){
        const p=foot(path.points[j-1],path.points[j],a)
        const gap=dist(p,a)+(path===preferred?-.045:0)
        if(gap>=best||Math.abs(p[1]-a[1])>.46)continue
        if(gap>.34){
          // A nearby ramp may have headroom and still be a separate floor.
          // Do not pull a street departure sideways onto its raised edge.
          if(Math.abs(p[1]-a[1])>.19&&levelGap(a)<.1&&levelGap(p)>.19&&
            road.allowed(road.roads.cell(a[0],a[2])))continue
          if(!this.clear(a,p))continue
        }
        result={points:[a,p,...path.points.slice(0,j).reverse()],path,index:j}
        best=gap
      }
    }
    return result
  }
  private portal(at:Vec,other:Vec,reverse:boolean,riding:boolean){
    const options:Itinerary[]=[]
    for(const e of this.w.anchors){
      if(!e.tags?.includes('route.entry'))continue
      const route=reverse?this.local(e.p,at,riding):this.local(at,e.p,riding)
      if(route.reachable)options.push({...route,via:[...route.via,e.id]})
    }
    const cost=(o:Itinerary)=>o.distance+plane(other,reverse?o.points[0]:o.points.at(-1)!)
    return options.sort((a,b)=>cost(a)-cost(b))[0]
  }
  // The driver's seat need not be on the centreline. Use chassis width
  // for corridor planning. This never constrains the driving controls.
  private halfWidth(riding:boolean){
    if(!riding)return .308
    const id=this.w.actor.riding
    const b=id&&this.w.defs.get(id)?.body
    return b&&b.shape==='box'?Math.max(.364,b.size[0]/2+.014):.364
  }
  private fittingMask(width:number){
    const key=Math.max(.364,width)
    const prior=this.fittingMasks.get(key)
    if(prior)return prior
    const grid=this.outdoor!.roads,mask=new Set<number>()
    // The coarse 1 m grid needs extra space to steer between cells.
    // Endpoints may still connect through narrower exact gaps.
    for(const {centre:[x,,z],radius} of this.fittings){
      const reach=radius+key+.446,steps=Math.ceil(reach)
      for(let i=-steps;i<=steps;i++)for(let j=-steps;j<=steps;j++){
        const k=grid.cell(x+i,z+j)
        if(k>=0&&Math.hypot(x-grid.x(k),z-grid.z(k))<reach)mask.add(k)
      }
    }
    this.fittingMasks.set(key,mask)
    return mask
  }
  private fits(a:Vec,b:Vec,width:number){
    for(const f of this.fittings){
      if(plane(f.centre,foot(a,b,f.centre))<f.radius+width)return false
    }
    return true
  }
  /** Also used by the offline walk-to-bay compiler. The returned mask is local to the query. */
  avoid(id?:string,width=.364){
    const mask=this.obstacles(id,width)
    return mask.size?mask:undefined
  }
  private obstacles(id:string|undefined,width:number,loose?:Set<number>){
    const w=this.w,g=this.outdoor!.roads,mask=new Set<number>(width?this.fittingMask(width):undefined)
    for(const key of w.physics.mutable){
      if(key===id||key===w.actor.riding||key===w.actor.held||w.state.gates[key])continue
      const e=w.defs.get(key)!,q=w.position(key)
      if(e.body?.shape!=='box')continue
      if(Math.abs(q[1]-this.outdoor!.surfaceAt(q[0],q[2]))>2.2)continue
      const r=Math.hypot(e.body.size[0],e.body.size[2])*.5+.45
      // The moving patrol and towable bins are transient just like cargo.
      // Keep them in the live collision mask but out of the long-range
      // route search, so passing a bin does not change a distant approach.
      const transient=e.body.mode==='dynamic'||e.view?.kind==='wheelieBin'||e.view?.kind==='collectionBike'
      const cells=loose&&transient?loose:mask
      for(let i=-Math.ceil(r);i<=r;i++)for(let j=-Math.ceil(r);j<=r;j++){
        const k=g.cell(q[0]+i,q[2]+j)
        if(Math.hypot(q[0]-g.x(k),q[2]-g.z(k))<r)cells.add(k)
      }
    }
    return mask
  }
  /** The 1 m street grid cannot represent every gap between bollards.
   * Join an endpoint inside the conservative mask through a verified
   * short segment. Prefer an attachment on the incoming side to a
   * closer cell behind the gate. This is guidance only. */
  private connector(p:Vec,toward:Vec,avoid:Set<number>|undefined,riding:boolean,id?:string){
    const road=this.outdoor!,grid=road.roads
    const width=this.halfWidth(riding)
    if(!this.fittingMask(width).has(grid.cell(p[0],p[2])))return
    const direction=look(p,toward),dynamic=this.avoid(id,0)
    let best:Vec|undefined,score=Infinity
    for(let i=-3;i<=3;i++)for(let j=-3;j<=3;j++){
      const cell=grid.cell(p[0]+i,p[2]+j)
      if(cell<0||!road.allowed(cell,{avoid,riding,walkClearance:!riding}))continue
      const q=road.point(cell),d=plane(p,q)
      const cost=d*(1-.63*Math.cos(look(p,q)-direction))
      if(cost>=score||d>3.2||Math.abs(q[1]-p[1])>.26)continue
      if(!road.clear(p,q,{avoid:dynamic,riding,walkClearance:!riding})&&!this.clear(p,q))continue
      if(!this.fits(p,q,width))continue
      best=q;score=cost
    }
    return best
  }
  /** A pin on a known landing may use its authored corridor. Avoid projecting
   * a point on the floor below onto an outdoor street or overhead deck. */
  private corridorAt(goal:Vec){
    const arrival=this.departure(goal)
    if(!arrival||dist(goal,arrival.points[1])>.08)return
    return {...arrival.path,points:arrival.points.reverse().slice(0,-1)}
  }
  /** A one metre road mask can close a whole footway when a scooter
   * stops on the last waypoint. Test the four corners of that live vehicle
   * before sending the walker to a distant gap in the railing. */
  private aroundVehicle(start:Vec,goal:Vec){
    const p=this.w.physics,ignore=this.ignoredAtRuntime
    const hit=p.traceWalk(start,goal,ignore)
    if(!hit)return
    const v=this.w.state.vehicles[hit.id]
    if(!v||v.coast||Math.abs(v.speed)>.1)return
    const box=p.contactBox(hit.id)
    if(!box)return
    const occupied=p.standBlocker(goal,ignore)===hit.id
    const corners:Vec[]=[]
    for(const i of [-1,1])for(const j of [-1,1]){
      const q=vadd(vadd(box.p,right(v.yaw),i*(box.half[0]+.49)),forward(v.yaw),j*(box.half[2]+.49))
      q[1]=start[1]
      const floor=p.support(q,.23,.23,ignore)
      if(!floor||floor.id===hit.id)continue
      q[1]=floor.y
      if(!p.dryEdge(q)&&!p.standBlocker(q,ignore))corners.push(q)
    }
    const open=(a:Vec,b:Vec)=>this.fits(a,b,this.halfWidth(false))&&this.clear(a,b)&&!!this.walkProfile(a,b)
    const exits=corners.filter(q=>occupied?
      dist(q,goal)<1.15&&[.5,1.35].every(y=>!p.cast(vadd(q,[0,y,0]),vadd(goal,[0,y,0]),.13,ignore)):
      open(q,goal))
    let best:Itinerary|undefined
    for(const a of corners){
      if(!open(start,a))continue
      for(const b of exits){
        if(a!==b&&!open(a,b))continue
        const trial=occupied?finish([start,a,b],[],{approach:true}):finish([start,a,b,goal],[])
        if(!best||trial.distance<best.distance)best=trial
      }
    }
    return best
  }
  private longTrip(start:Vec,goal:Vec,mode:RouteMode,e?:Entity):Itinerary{
    const w=this.w,road=this.outdoor!
    if(e?.plot?.entries.length){
      const best=e.plot.entries.map(k=>w.defs.get(k)!).filter(o=>!o.tags?.includes('interior'))
        .sort((a,b)=>plane(start,a.p)-plane(start,b.p))[0]
      if(best)return {...this.to(best.id,start,mode),approach:true}
    }
    const endPath=e?(!e.ride||this.parked(e)?this.corridors.get(e.id):undefined):this.corridorAt(goal)
    const riding=mode==='ride'
    const departure=this.departure(start,endPath)
    const ground=Math.abs(road.surfaceAt(goal[0],goal[2])-goal[1])<.45
    const needsEntry=this.inside(goal)||!ground&&this.gallery(goal)
    if(!e&&!endPath&&!ground&&!needsEntry)
      return this.failure(start,goal,'road.level')
    const width=this.halfWidth(riding)
    if(!e?.plot&&dist(start,goal)<10&&this.clear(start,goal)&&this.fits(start,goal,width)&&
      (e||this.supported(goal)))
      return finish([start,goal],[])
    if(!riding&&e?.anchor&&!e.plot&&dist(start,goal)<6){
      const nearby=this.aroundVehicle(start,goal)
      if(nearby)return nearby
    }
    if(endPath&&departure&&departure.path.site===endPath.site){
      const a=departure.path.points,b=endPath.points,j=departure.index
      let i=0
      while(i<j&&i<b.length&&dist(a[i],b[i])<.06)i++
      const route=i===j&&j<b.length&&dist(a[j],b[j])<.1?
        finish([start,departure.points[1],...b.slice(j),goal],[endPath.id]):
        finish([start,departure.points[1],...a.slice(Math.max(0,i-1),j).reverse(),...b.slice(i),goal],[departure.path.id,endPath.id])
      // Branches sharing an upper entrance can lead upstairs and back
      // down. Check that entrance too during mid-walk replans. Pedestrian
      // clearance is insufficient evidence for a vehicle's turning radius.
      if(!riding&&route.distance>dist(start,goal)+.6&&
        (Math.abs(b[0][1]-goal[1])>.5||route.points.some(q=>Math.abs(q[1]-goal[1])>.5))){
        const link=this.levelLink(start,goal)
        if(link&&length(link)<route.distance)return finish(link,[])
      }
      return route
    }
    // A player already following the connector can be several metres off
    // both original branches when a phone or an Agent asks for a new plan.
    if(!riding&&endPath&&!departure){
      const link=this.levelLink(start,goal)
      if(link)return finish(link,[])
    }
    const exit=departure?finish(departure.points,[departure.path.id]):(this.inside(start)||this.gallery(start))?this.portal(start,goal,false,riding):finish([start],[])
    const entry=endPath?finish([...endPath.points,goal],[endPath.id]):needsEntry?this.portal(goal,start,true,riding):finish([goal],[])
    if(!entry||!exit)return this.failure(start,goal)
    const from=exit.points.at(-1)!,to=entry.points[0]
    // The exit may already be on the requested threshold. Snapping back
    // to a street cell underneath that deck creates a false vertical turn.
    // Join only the final walk step, with sole support and a clear capsule.
    if(departure&&!riding&&!endPath&&!e?.plot&&entry.points.length===1&&
      dist(from,to)<.45&&Math.abs(from[1]-to[1])<.08&&this.clear(from,to)&&this.fits(from,to,width)&&
      [0,.5,1].every(t=>this.supported(vadd(from,delta(to,from),t)))&&
      !this.w.physics.traceWalk(from,to,this.ignoredAtRuntime))
      return finish([...exit.points,to],exit.via)
    const loose=new Set<number>(),stable=this.obstacles(e?.id,width,loose)
    const avoid=loose.size?new Set(stable):stable,radius=e?.plot?110:e?4.25:48
    for(const cell of loose)avoid.add(cell)
    // Starting beside a parked scooter or a locked door can put the player
    // in a conservatively masked cell. Validate the connector against live
    // geometry, not just the distance to the nearest node across that wall.
    const connects=(p:Vec,q:Vec)=>Math.abs(p[1]-q[1])<.55&&this.fits(p,q,width)&&(
      road.clear(p,q,{avoid,riding,walkClearance:!riding})||this.clear(p,q))
    const leave=this.connector(from,to,avoid,riding,e?.id)
    const arrive=e?.plot?undefined:this.connector(to,from,avoid,riding,e?.id)
    // A turn sweeps a corner beyond a straight vehicle's half-width.
    // Prefer cells clear of that arc, but keep narrow straight aisles and
    // tight destinations reachable. No control or throttle is affected.
    const chassis=riding&&w.actor.riding&&w.defs.get(w.actor.riding)?.body
    const sweep=chassis&&chassis.shape==='box'&&this.fittings.length?
      this.fittingMask(Math.hypot(chassis.size[0],chassis.size[2])*.5):undefined
    const wide=riding&&width>.5
    const options={avoid,sweep,riding,wide,walkClearance:!riding,radius,outline:!!e?.plot,startRadius:4.25,acceptStart:(q:Vec)=>connects(leave??from,q)}
    const external=road.route(leave??from,arrive??to,options,loose.size?stable:undefined)
    if(!external)return this.failure(start,goal,'road.gap')
    const end=external.points.at(-1)!,driveEnd=length(exit.points)+(leave?dist(from,leave):0)+external.startGap+external.distance
    const approach=!!e?.plot||!(arrive&&plane(end,arrive)<.01)&&(plane(end,to)>1.25||!connects(end,to))
    // A raised entrance can cover the final street node. If the sole
    // already rests on that landing, do not guide the walker to a point
    // buried beneath the slab and then vertically up at the same XZ.
    if(!riding){
      const align=(q:Vec,p:Vec)=>{
        if(plane(q,p)>.24||Math.abs(q[1]-p[1])<.09)return
        const top=w.physics.support(q,.48,.12,this.ignore)
        if(top&&Math.abs(top.y-p[1])<.065)q[1]=top.y
      }
      align(external.points[0],from)
      if(!approach)align(end,to)
    }
    const via=[...exit.via,w.def.id+'.roads',...(approach?[]:entry.via)]
    const route=finish([...exit.points,...external.points,...(approach?[]:entry.points)],via,{approach})
    if(riding){
      const setback=road.steepFinish(external.points)
      const grade=this.steepAt(route.points)
      const limit=setback?Math.max(0,driveEnd-setback):Math.min(grade,
        endPath&&Number.isFinite(grade)?driveEnd:Infinity)
      // A signed footway may turn straight over a kerb from a level
      // road. End the driving leg at the approach if the destination
      // cannot fit a car. Keep the entire path for walking or manual use.
      const footway=wide&&endPath?.walkOnly&&!approach&&!road.parking(goal)
      const risk=footway||(approach&&!this.fits(end,to,width))?
        {code:'route.clearance',at:end,run:external.distance}:e?.plot&&road.approachWarning(external.points)
      const before=risk&&driveEnd-external.distance+risk.run
      if(risk&&before!==undefined&&before<limit){
        route.parking=this.suggestParking(route.points,before)
        route.advisory={code:risk.code,at:risk.at}
      }else route.parking=this.suggestParking(route.points,limit)
    }
    return route
  }
}
