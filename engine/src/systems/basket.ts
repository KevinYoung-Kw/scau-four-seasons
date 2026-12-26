// SPDX-License-Identifier: MIT
import type {Entity,Quat,Vec} from '../content/schema'
import {fitsBasket,fitsParcel,parcelSize} from '../content/basket'
import type {Vehicle} from '../kernel/protocol'
import {delta,dot,forward,norm,plane,vadd} from '../kernel/math'
import type {Physics} from '../kernel/physics'
import type {World} from '../kernel/world'
import {forkPoint,toVehicle,vehicleQ} from './riding'
import {composeQ} from './handPose'

type Ride=NonNullable<Entity['ride']>
export type Basket=NonNullable<Ride['basket']>
type Attitude=Pick<Vehicle,'yaw'|'pitch'|'roll'|'steer'>
/** Coordinates are the same unsteered, floor-relative metres as the
 * handlebar, not an offset copied from a particular instance or view. */
export function basketPoint(s:Ride,v:Attitude,centre:Vec,lift=0):Vec{
  const at=forkPoint(s,vadd(s.basket!.floor,[0,lift,0]),s.cart||s.cabin?0:v.steer)
  return vadd(centre,toVehicle(delta(at,s.offset),v.yaw,v.pitch,v.roll))
}
export function basketRotation(s:Ride,v:Attitude):Quat{
  if(s.cart||s.cabin)return vehicleQ(v.yaw,v.pitch,v.roll)
  const [a,b,c,d]=vehicleQ(v.yaw,v.pitch,v.roll),axis=s.steeringAxis
  const k=Math.sin(v.steer/2)/norm(axis),[x,y,z]=axis,w=Math.cos(v.steer/2)
  return [a*w+k*(d*x+b*z-c*y),b*w+k*(d*y+c*x-a*z),
    c*w+k*(d*z+a*y-b*x),d*w-k*(a*x+b*y+c*z)]
}
/** The base and four flared panels are open above. Dimensions describe
 * the clear aperture. Panel thickness grows away from the interior. */
export function basketPlates({base:[w,l],rim:[width,length],height:h}:Basket){
  const half=.006,dx=(width-w)*.5,dz=(length-l)*.5
  const plate=(size:Vec,p:Vec,angle:Vec=[0,0,0])=>({size,p,angle})
  const list=[plate([w+.022,2*half,l+.022],[0,-half,0])]
  for(const side of [-1,1]){
    list.push(plate([2*half,Math.hypot(h,dx),length+.023],[side*((width+w)*.25+half),h*.5,0],
        [0,0,-side*Math.atan2(dx,h)]),
      plate([width+.023,Math.hypot(h,dz),2*half],[0,h*.5,side*((length+l)*.25+half)],
        [side*Math.atan2(dz,h),0,0]))
  }
  return list
}


function frame(s:Ride,v:Attitude){
  const steer=s.cart||s.cabin?0:v.steer,base=s.basket!.floor,start=forkPoint(s,base,steer)
  const axis=(direction:Vec)=>toVehicle(delta(forkPoint(s,vadd(base,direction),steer),start),v.yaw,v.pitch,v.roll)
  return [axis([1,0,0]),axis([0,1,0]),axis([0,0,1])]
}

/** A geometric observation, not a reservation. A falling item can leave
 * the basket without asking a rule, an animation, or an inventory to let go. */
export function basketLoad(p:Physics,e:Entity,v:Attitude):string[]{
  const s=e.ride!,b=s.basket
  if(!b||p.leaning.has(e.id))return []
  const floor=basketPoint(s,v,p.p(e.id)),keys:string[]=[]
  const span=Math.max(b.rim[0],b.rim[1],b.height)
  let axes:Vec[]|undefined
  for(const id of p.dynamic){
    const {round,radius,half,body,held,parcel}=p.looseBounds(id)
    if(held||!(parcel?fitsParcel(b,parcel):round&&fitsBasket(b,radius))||!body.isDynamic())continue
    // Twice the longest side safely encloses the diagonal. Keep the exact
    // norm and frame-space tests for every nearby item, in insertion order.
    const pos=p.p(id),reach=2*(span+radius)
    if(Math.abs(pos[0]-floor[0])>reach||Math.abs(pos[2]-floor[2])>reach)continue
    const dr=delta(pos,floor)
    if(norm(dr)>Math.hypot(b.rim[0],b.rim[1],b.height+radius))continue
    const [across,up,along]=axes??=frame(s,v)
    // Sense the inscribed sphere. During a turn the top corners can
    // legitimately lean outside the opening while the base is seated.
    // Rapier still resolves contact against the complete oriented box.
    const height=dot(dr,up)
    if(height>=half-.011&&height<=b.height+half+.005&&
       Math.abs(dot(dr,across))<b.rim[0]/2-.005&&Math.abs(dot(dr,along))<b.rim[1]/2-.005)keys.push(id)
  }
  return keys
}

type Approach={host:Entity;target:Vec;score:number;withdraw?:boolean}
/** Pack along the long axis. The loose objects keep their real pose:
 * guide the next item only into a gap they actually leave available. */
function cartSlot(w:World,host:Entity,item:Entity,along:Vec,floor:Vec){
  const b=host.ride!.basket!,box=parcelSize(item)
  const half=box?box[2]*.5:item.body?.shape==='ball'?item.body.radius:0
  const reach=b.base[1]*.5-half-.008
  if(reach<0)return
  const slots=box?[reach,-reach,0]:[-reach,reach,0]
  for(const id of basketLoad(w.physics,host,w.state.vehicles[host.id])){
    if(id===item.id)continue
    const held=w.defs.get(id)!,parcel=parcelSize(held)
    const z=dot(delta(w.position(id),floor),along)
    let depth=held.body?.shape==='ball'?held.body.radius:0
    if(parcel){
      // Project the real oriented box, not a world-aligned bounding
      // box that would make a diagonal cart seem almost twice as full.
      const [a,b,c,d]=basketRotation(host.ride!,w.state.vehicles[host.id])
      const [x,y,r,t]=composeQ([-a,-b,-c,d],w.physics.q(id))
      depth=parcel[0]*Math.abs(x*r-y*t)+parcel[1]*Math.abs(y*r+x*t)+parcel[2]*Math.abs(.5-x*x-y*y)
    }
    for(let i=slots.length-1;i>=0;i--)if(Math.abs(z-slots[i])<depth+half+.005)slots.splice(i,1)
  }
  return slots[0]
}
function aperture(w:World,host:Entity,item:Entity,reach:number,pickup=false):Approach|undefined{
  const a=w.actor,s=host.ride!,b=s.basket
  if(!b)return
  const id=item.id,parcel=parcelSize(item)
  const r=parcel?parcel[1]*.5:item.body?.shape==='ball'?item.body.radius:0
  if(!r||!(parcel?fitsParcel(b,parcel):fitsBasket(b,r)))return
  const v=w.state.vehicles[host.id],body=w.position(host.id)
  let target=basketPoint(s,v,body,b.height+r+.052)
  if(s.cart||s.cabin){
    if(plane(a.p,target)>reach+b.rim[1]*.5+.16)return
    const floor=basketPoint(s,v,body),[,up,along]=frame(s,v)
    if(pickup){
      const d=delta(w.position(id),floor)
      target=vadd(w.position(id),up,b.height+r+.052-dot(d,up))
    }else{
      const slot=cartSlot(w,host,item,along,floor)
      if(slot===undefined)return
      target=vadd(target,along,slot)
    }
    // Loading from behind reaches over a higher crossbar.
    if(dot(delta(a.p,floor),along)>.43)reach+=.144
  }
  const d=plane(a.p,target),height=target[1]-a.p[1]
  if(d>reach||d<.2||height<.39||height>1.54)return
  const dir=delta(target,a.p),bearing=dot(forward(a.yaw),dir)/d
  if(bearing<.77||a.pitch>.26)return
  // Keep the near arm on the basket side of the saddle. A steering
  // column is not a portal for a hand reaching over the rider's seat.
  if(!s.cart&&!s.cabin&&plane(a.p,body)<d-.034)return
  if(w.physics.cast(vadd(a.p,[0,1.22,0]),target,.038,['player',id,host.id]))return
  return {host,target,score:Math.abs(d-.59)+.86*(1-bearing)}
}

// Looking away or standing farther back can end the placement guide
// before a retrieved box has cleared the rim. Lift first, then carry it
// horizontally above the lip. Do not attract an item lying beside a bike.
function withdraw(w:World,host:Entity,item:Entity,size:Vec,point:Vec):Approach|undefined{
  const s=host.ride!,b=s.basket
  if(!b||!fitsParcel(b,size)||w.state.vehicles[host.id].fall)return
  const v=w.state.vehicles[host.id],base=w.position(host.id)
  const floor=basketPoint(s,v,base),d=delta(point,floor)
  if(norm(d)>(s.cabin?Math.hypot(b.rim[0]/2,b.rim[1]/2,b.height+size[1])+.16:.72))return
  const [across,up,along]=frame(s,v)
  const x=Math.abs(dot(d,across)),z=Math.abs(dot(d,along)),height=dot(d,up)
  const clearance=b.height+size[1]*.5+.052
  const radius=Math.hypot(size[0],size[2])*.5
  if(height<size[1]*.25||height>clearance+.12||x>b.rim[0]/2+radius||z>b.rim[1]/2+radius)return
  const target=w.carryPoint(item,w.actor,null)
  const low=height<clearance-.027
  if(low&&x<b.rim[0]/2&&z<b.rim[1]/2){
    target[0]=point[0];target[2]=point[2]
  }
  target[1]=Math.max(target[1],floor[1]+clearance)
  return {host,target,score:norm(d),withdraw:true}
}

/** Holding looks for a reachable rim, then guides only the spring
 * endpoint. The ball clears the lip before it travels horizontally.
 * Neither releasing it nor taking it back ever sets a body pose. */
export function basketGrip(w:World,item:Entity){
  const a=w.actor,body=item.body
  if(a.held!==item.id||a.charge||a.water?.swimming)return
  const parcel=parcelSize(item)
  if(body?.shape!=='ball'&&!parcel)return
  const p=w.physics,id=item.id
  let best:Approach|undefined,lift:Approach|undefined
  for(const e of p.fleet.near(a.p,2.28)){
    const proposal=aperture(w,e,item,.895)
    if(parcel&&!proposal){
      const out=withdraw(w,e,item,parcel,p.p(id))
      if(out&&(!lift||lift.score>out.score))lift=out
    }
    if(!proposal||best&&proposal.score>=best.score||!e.ride?.cart&&!e.ride?.cabin&&basketLoad(p,e,w.state.vehicles[e.id]).length)continue
    best=proposal
  }
  best??=lift
  if(!best)return
  const {target,host}=best,point=p.p(id)
  const spec=host.ride!
  if(spec.cart&&plane(point,target)>.065){
    const v=w.state.vehicles[host.id],base=w.position(host.id)
    const [,up,along]=frame(spec,v)
    if(dot(delta(point,base),along)>.19){
      const bar=vadd(base,toVehicle(delta(spec.grip,spec.offset),v.yaw,v.pitch,v.roll))
      const lift=(parcel?parcel[1]*.5:body!.shape==='ball'?body!.radius:0)+.035-dot(delta(target,bar),up)
      if(lift>0)for(let axis=0;axis<3;axis++)target[axis]+=up[axis]*lift
    }
  }
  const offset=plane(point,target),low=point[1]<target[1]-.034
  if(!best.withdraw&&low&&offset>.065&&plane(point,a.p)<.91){
    target[0]=point[0];target[2]=point[2]
  }
  // A moving load that merely passed over the opening is not 'ready'.
  const speed=p.velocity(id)
  if(parcel){
    // Choose the nearest of two equivalent poses; the hands should
    // never spin a parcel through a half turn to line up with the rim.
    const rack=basketRotation(host.ride!,w.state.vehicles[host.id])
    const [x,y,z,d]=p.q(id)
    const [,dY,,dW]=composeQ([-x,-y,-z,d],rack)
    const q=Math.abs(dW)>=Math.abs(dY)?rack:composeQ(rack,[0,1,0,0])
    const inside=offset<.012&&Math.abs(point[1]-target[1])<.032&&
      Math.max(Math.abs(dW),Math.abs(dY))>.9996&&norm(speed)<.085
    return {target,host,inside,q,withdraw:best.withdraw}
  }
  const inside=offset<(spec.cart||spec.cabin?.012:.04)&&Math.abs(point[1]-target[1])<.07&&Math.hypot(speed[0],speed[2])<.32
  return {target,host,inside}
}

export function basketPickup(w:World,loads:ReadonlyMap<string,string>,id?:string){
  const a=w.actor
  if(a.held||a.riding||a.transition||a.seated)return
  let target:Entity|undefined,best=Infinity
  for(const [key,vehicle] of loads){
    if(id&&key!==id)continue
    const item=w.defs.get(key)!,host=w.defs.get(vehicle)!
    if(!item.grip)continue
    const proposal=aperture(w,host,item,1.14,true)
    if(!proposal||proposal.score>=best)continue
    if(w.physics.cast(proposal.target,w.position(key),.025,['player',key,vehicle]))continue
    best=proposal.score;target=item
  }
  return target
}

/** When fast travel explicitly calls a parked vehicle to a new bay,
 * test the whole load there before moving anything. Parking cancels
 * its old velocity. No such constraint is applied during a ride. */
export function relocateBasket(p:Physics,e:Entity,prev:Attitude,base:Vec,next:Attitude){
  const s=e.ride!
  const items:{key:string;point:Vec;q:Quat}[]=[]
  if(!s.basket)return items
  const ids=basketLoad(p,e,prev)
  if(!ids.length)return items
  const before=basketPoint(s,prev,p.p(e.id)),after=basketPoint(s,next,base)
  const axes=frame(s,prev),newAxes=frame(s,next)
  for(const key of ids){
    const d=delta(p.p(key),before)
    let point=after
    for(let i=0;i<3;i++)point=vadd(point,newAxes[i],dot(d,axes[i]))
    let q=p.q(key)
    if(p.looseBounds(key).parcel){
      const [x,y,z,d]=basketRotation(s,prev)
      q=composeQ(basketRotation(s,next),composeQ([-x,-y,-z,d],q))
    }
    if(p.outside(point)||p.blocked(point,p.object(key).collider(0).shape,[e.id,...ids],q))return
    items.push({key,point,q})
  }
  return items
}
