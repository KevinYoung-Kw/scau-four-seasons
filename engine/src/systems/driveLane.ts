// SPDX-License-Identifier: MIT
import R from '@dimforge/rapier3d-compat'
import type {Entity,Vec} from '../content/schema'
import type {World} from '../kernel/world'
import {clamp,delta,forward,look,plane,right,vadd,wave} from '../kernel/math'
import {cycleLock,toVehicle,vehicleFoot,vehicleQ} from './riding'
import {steeringDemand} from './steering'
import {HZ} from '../kernel/protocol'

type Spec=NonNullable<Entity['ride']>
type Position={i:number;p:Vec}
type Trial={curve:number;err:number;gap:number;shift:number;block?:string}

// Sweep the whole bumper and the roof rather than a single centre ray.
// The chassis is pitched with the road. Keep the lower face above the
// tyre patch and include the lateral swing over the braking horizon.
export function clearance(w:World,id:string,reverse:boolean,curve:number,speed:number){
  const e=w.defs.get(id)!,s=e.ride!,v=w.state.vehicles[id],p=w.physics
  if(e.body?.shape!=='box')return 0
  const [width,height,length]=e.body.size,sign=reverse?-1:1
  const foot=vehicleFoot(p.p(id),s,v.yaw,v.pitch,v.roll)
  const reach=.95+speed*.24+speed*speed/8.6
  const skip=v.service&&w.actor.seated?.host!==id?[id]:['player',id,...(w.actor.held?[w.actor.held]:[])]
  const q=vehicleQ(v.yaw,v.pitch)
  const base=s.cabin?Math.min(.43,s.wheelRadius*.82):.15,top=s.cabin?height:1.75
  function occupied(d:number){
    const turn=Math.min(.48,Math.abs(curve)*d*(length*.48+d*.42))
    const shape=new R.Cuboid(width*.5+.046+turn,(top-base)*.5,d*.5+.025)
    const at=toVehicle([0,(base+top)*.5,-sign*(length+d)*.5],v.yaw,v.pitch)
    return p.blocked(vadd(foot,at),shape,skip,q)
  }
  if(!occupied(reach))return Infinity
  let low=0,high=reach
  for(let i=0;i<5;i++){
    const m=(low+high)*.5
    if(occupied(m))high=m
    else low=m
  }
  return low
}

export function steerCurve(spec:Spec,speed:number,curve:number){
  return clamp(spec.cabin?-curve*spec.wheelbase/Math.tan(steeringDemand(spec,1,speed)):
    -Math.atan(curve*spec.wheelbase)/cycleLock(spec,speed),-1,1)
}
export function pursuitCurve(err:number,distance:number){
  return 2*Math.sin(clamp(err,-1.55,1.55))/Math.max(1,distance)
}

function nearest(a:Vec,b:Vec,p:Vec){
  const x=b[0]-a[0],z=b[2]-a[2]
  const t=clamp(((p[0]-a[0])*x+(p[2]-a[2])*z)/(x*x+z*z||1))
  return {q:vadd(a,delta(b,a),t),t}
}

/** Sample by arc length, then relax the line inside a narrow band.
 * The grid has no turning radius. A driver needs a gradual approach to
 * bends and clearance for the rear half as the nose clears a tree.
 * The map polyline and the arrival point stay untouched. */
export function driveGuide(w:World,path:Vec[],id:string){
  const e=w.defs.get(id)!,road=w.space.navigation.outdoor
  if(!road||path.length<2)return path
  const s=road.data,trees=s.trees
  const width=e.body?.shape==='box'?e.body.size[0]:.75
  const space=width*.5+(e.ride?.cabin?1.05:.78)
  const spacing=e.ride?.cabin?1.6:1.25
  const base:Vec[]=[path[0]]
  let reach=spacing
  for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i],d=plane(a,b)
    while(reach<d){
      base.push(vadd(a,delta(b,a),reach/d));reach+=spacing
    }
    reach-=d
  }
  const dest=path.at(-1)!
  if(base.length>1&&plane(base.at(-1)!,dest)<spacing*.6)base.pop()
  base.push(dest)
  const nearby=base.map(([x,,z])=>{
    const indices:number[]=[],tile=s.shape.tile
    for(let i=Math.floor((x-5)/tile);i<=Math.floor((x+5)/tile);i++)
      for(let j=Math.floor((z-5)/tile);j<=Math.floor((z+5)/tile);j++){
        const group=s.forest.get(i*65536+j)
        if(group)for(const k of group)if(Math.abs(x-trees[k])<5&&Math.abs(z-trees[k+2])<5)indices.push(k)
      }
    return indices
  })
  const line=base.map(q=>[...q] as Vec)
  for(let pass=0;pass<12;pass++)for(let j=1;j<line.length-1;j++){
    const i=pass%2?line.length-1-j:j
    const a=line[i-1],b=line[i+1],p=base[i],q=line[i]
    let x=(a[0]+b[0])*.44+p[0]*.12,z=(a[2]+b[2])*.44+p[2]*.12
    for(const k of nearby[i]){
      const dx=x-trees[k],dz=z-trees[k+2],d=Math.hypot(dx,dz)
      const limit=space+Math.min(.32,Math.max(.067,trees[k+3]*.045))
      if(d<limit&&d>.001){x+=dx*(limit-d)/d;z+=dz*(limit-d)/d}
    }
    if(Math.hypot(x-p[0],z-p[2])>2.55||Math.abs(q[0]-x)+Math.abs(q[2]-z)<.001)continue
    if(road.allowed(road.roads.cell(x,z),{riding:true})){q[0]=x;q[2]=z}
  }
  return line
}

// Use a local, monotone projection. A switchback must not skip to a later
// parallel street just because it is a little closer in plan view.
export function progress(path:Vec[],i:number,p:Vec,wheel:number):Position{
  let here=nearest(path[i],path[i+1],p)
  while(i<path.length-2){
    const next=nearest(path[i+1],path[i+2],p)
    if(here.t<.999&&plane(p,path[i+1])>Math.max(.52,wheel*.33)&&
      !(next.t>0&&plane(p,next.q)+.1<plane(p,here.q)&&plane(here.q,path[i+1])<wheel+1))break
    i++;here=next
  }
  return {i,p:here.q}
}
function target(path:Vec[],at:Position,reach:number,offset:number){
  let p=at.p
  for(let i=at.i+1;i<path.length;i++){
    const q=path[i],d=plane(p,q)
    if(d>=reach){
      const aim=vadd(p,delta(q,p),reach/(d||1))
      return offset?vadd(aim,right(look(at.p,aim)),offset):aim
    }
    reach-=d;p=q
  }
  return p
}

function pursuit(path:Vec[],at:Position,p:Vec,yaw:number,reach:number,shift:number){
  const aim=target(path,at,reach,shift)
  const err=wave(look(p,aim)-yaw)
  return {curve:pursuitCurve(err,plane(p,aim)),err}
}

// A car may have less than one full steering sample between two walls.
// Try quarter-width corrections first without shrinking its safety hull.
const normalSteps=[1,2,3,4,5,6]
const fineSteps=[.25,.5,.75,...normalSteps]
/** Short-horizon steering on top of the campus route. A trial is a series
 * of poses, never a change to the world. Test the outside front corner and
 * the inside rear wheel along the bend, with a fresh road plane per pose. */
export class DriveLane{
  offset=0
  private clearSince?:number
  private horizon=0
  private readonly spec:Spec
  private readonly half:number
  private readonly rear:number
  private readonly height:number
  private readonly hull:R.Cuboid
  constructor(private w:World,private id:string,private route:Vec[]){
    const e=w.defs.get(id)!
    this.spec=e.ride!
    const [width,h,length]=e.body?.shape==='box'?e.body.size:[.75,1.75,this.spec.wheelbase*1.5]
    this.rear=this.spec.rearHub?.[2]??this.spec.wheelbase*.5
    this.half=length*.5
    const top=this.spec.cabin?h:Math.max(h,1.74),bottom=this.spec.cabin?Math.min(.43,this.spec.wheelRadius*.82):.175
    this.height=(top+bottom)*.5
    this.hull=new R.Cuboid(width*.5+(this.spec.cabin?.185:.18),(top-bottom)*.5,this.half+.24)
  }
  private check(p:Vec,yaw:number,skip:string[]){
    const ph=this.w.physics,road=this.w.space.navigation.outdoor
    const axis=forward(yaw),half=this.spec.wheelbase*.5
    if(ph.outside(p)||road?.data.isWet(p[0],p[2]))return 'road.edge'
    const ground=(s:number,cross=0)=>{
      const at=vadd(vadd(p,axis,s),right(yaw),cross)
      const base=road?.surfaceAt(at[0],at[2])??p[1]
      // A door apron or a bridge can cover the terrain. Pick the supporting
      // layer near the current track, not a roof on the floor above.
      const y=Math.abs(base-p[1])>1.2?p[1]:base
      return ph.support([at[0],y,at[2]],.4,.48,skip)?.y??base
    }
    const front=ground(half),back=ground(-half)
    const pitch=Math.atan2(front-back,2*half)
    const y=(front+back)*.5
    if(Math.abs(pitch)>.395||Math.abs(y-p[1])>1.1)return 'road.grade'
    p[1]=y
    const at=vadd(p,toVehicle([0,this.height,0],yaw,pitch))
    const block=ph.blocked(at,this.hull,skip,vehicleQ(yaw,pitch))
    // A long overhang can meet the inside of a cambered bend in the
    // level approximation. Test again on all four tyre contacts.
    const cabin=this.spec.cabin
    if(!block||!cabin||!block.startsWith('surface.ground.'))return block
    const r=cabin.track*.5,rear=(cabin.rearTrack??cabin.track)*.5
    const fl=ground(half,-r),fr=ground(half,r),rl=ground(-half,-rear),rr=ground(-half,rear)
    const slope=Math.atan2(fl+fr-rl-rr,half*4)
    const bank=clamp(Math.atan2(fr+rr-fl-rl,(r+rear)*2),-.215,.215)
    p[1]=(fl+fr+rl+rr)*.25+.01
    const center=vadd(p,toVehicle([0,this.height,0],yaw,slope,bank))
    return ph.blocked(center,this.hull,skip,vehicleQ(yaw,slope,bank))
  }
  private environment(){
    const w=this.w,s=this.spec,v=w.state.vehicles[this.id]
    const foot=vehicleFoot(w.physics.p(this.id),s,v.yaw,v.pitch,v.roll)
    const skip=['player',this.id,...(w.actor.held?[w.actor.held]:[])]
    const speed=Math.abs(v.speed)
    const limit=Math.tan(s.cabin?steeringDemand(s,1,speed):cycleLock(s,speed))/s.wheelbase
    return {foot,skip,speed,limit,v}
  }
  turning(back:boolean,steer:number){
    const {foot,skip,v,limit,speed}=this.environment()
    let yaw=v.yaw,p=vadd(foot,forward(yaw),-this.rear)
    const dir=back?-1:1
    for(let d=.15;d<1.65+speed*speed/8;d+=.15){
      const da=dir*.15*steer*limit
      p=vadd(p,forward(yaw+da*.5),dir*.15);yaw+=da
      const pos=vadd(p,forward(yaw),this.rear)
      if(this.check(pos,yaw,skip))return d
      p[1]=pos[1]
    }
    return Infinity
  }
  private preview(at:Position,p:Vec,yaw:number,reach:number,horizon:number,shift:number,limit:number,skip:string[]):Trial{
    const wheel=this.spec.wheelbase,path=this.route
    const stride=wheel>2?.88:.58
    let pos=p,cursor=at
    const plan=pursuit(path,at,p,yaw,reach,shift)
    let curve=plan.curve
    for(let run=0;run<horizon-.01;){
      const ds=Math.min(stride,horizon-run)
      const da=clamp(curve,-limit,limit)*ds
      pos=vadd(pos,forward(yaw+da*.5),ds);yaw+=da
      const q=vadd(pos,forward(yaw),this.rear)
      const block=this.check(q,yaw,skip)
      if(block)return {...plan,shift,gap:run,block}
      pos[1]=q[1]
      run+=ds
      if(run>=horizon-.01)break
      cursor=progress(path,cursor.i,pos,wheel)
      curve=pursuit(path,cursor,pos,yaw,reach,shift).curve
    }
    return {...plan,shift,gap:Infinity}
  }
  /** A hairpin may need a second approach. Only back up after a full stop,
   * and only if the checked reverse arc leads to a clear forward escape. */
  rejoin(at:Position,p:Vec){
    const {v,skip,limit}=this.environment()
    const wheel=this.spec.wheelbase
    const stride=.25,horizon=Math.max(7,2.75*wheel)
    let best:{right:number;distance:number;cost:number}|undefined
    for(const steer of [0,-1,1]){
      let q=p,yaw=v.yaw
      for(let d=stride;d<=Math.min(4.5,wheel*1.5);d+=stride){
        const da=stride*limit*steer
        q=vadd(q,forward(yaw+da*.5),-stride);yaw+=da
        const foot=vadd(q,forward(yaw),this.rear)
        if(this.check(foot,yaw,skip))break
        q[1]=foot[1]
        if(d<1||d%.5!==0)continue
        const cursor=progress(this.route,at.i,q,wheel)
        const lateral=plane(q,cursor.p)
        if(lateral>Math.max(4.6,wheel*1.8))continue
        const future=this.preview(cursor,q,yaw,1.35+wheel*.6,horizon,0,limit*.94,skip)
        if(future.block||Math.abs(future.err)>1.45)continue
        const cost=d+lateral*.5+Math.abs(future.err)
        if(!best||cost<best.cost)best={right:steer,distance:d,cost}
        break
      }
    }
    return best
  }
  choose(at:Position,p:Vec,remaining:number){
    const {v,skip,speed,limit}=this.environment()
    const wheel=this.spec.wheelbase
    const reach=clamp(1.35+wheel*.6+speed*.36,1.85,7)
    // Braking shortens the stopping distance. Remember the original
    // sightline through the manoeuvre so a gate cannot blink in and out
    // of range and command repeated left-right corrections.
    const horizon=Math.min(remaining,Math.max(this.offset?this.horizon:0,wheel*2.5,5.5,speed*.55+speed*speed/8+1.2))
    const trial=(shift:number)=>this.preview(at,p,v.yaw,reach,horizon,shift,limit,skip)
    const direct=trial(0)
    const tick=this.w.state.tick
    if(direct.block)this.clearSince=undefined
    else this.clearSince??=tick
    if(!direct.block&&(!this.offset||tick-this.clearSince!>=HZ*.72)){
      this.offset=0
      return direct
    }
    this.horizon=horizon
    let best=this.offset?trial(this.offset):direct
    if(!direct.block&&best.block){this.offset=0;return direct}
    if(!best.block)return best
    const sign=this.offset<0?-1:1
    const step=this.spec.cabin?.62:.47
    const steps=this.spec.cabin&&direct.block?.startsWith('surface.wall-')?fineSteps:normalSteps
    for(const i of steps)for(const direction of [sign,-sign]){
      const shift=step*i*direction
      if(shift===this.offset)continue
      const option=trial(shift)
      if(option.gap>best.gap)best=option
      if(!option.block){
        this.offset=shift
        return option
      }
    }
    this.offset=best.shift
    return best
  }
}
