// SPDX-License-Identifier: MIT
import {dt,Vehicle,cars,clamp} from './vehicle.mjs'
import {positionTrolley,driveTrolley} from './sled.mjs'
import {scene} from './boundary.mjs'
import {outline,manifold} from './manifold.mjs'
import {coupledStep} from './pair.mjs'
import {wheelShapes} from './contact.mjs'
import {loseBalance} from './tumble.mjs'
import {islandContacts} from './islands.mjs'
const {abs,max,min,hypot}=Math

function bounds(car){
  const {p}=car
  const r=hypot(max(p.nose-car.cg,p.tail+car.cg),p.width)+.12
  return {car,min:car.x-r,max:car.x+r,r}
}

// Sweep and prune. Deformed outlines are built on demand only for nearby
// vehicles. A sleeping vehicle stays in the broad phase and can be struck.
function candidates(vehicles,asleep,near){
  const list=vehicles.map(bounds).sort((a,b)=>a.min-b.min)
  const pairs=[]
  for(let i=0;i<list.length;i++){
    const A=list[i],a=A.car
    for(let j=i+1;j<list.length&&list[j].min<A.max+.45;j++){
      const B=list[j],b=B.car
      if(asleep.has(a)&&asleep.has(b))continue
      if(abs(a.s-b.s)>A.r+B.r+.45||(a.x-b.x)**2+(a.s-b.s)**2>(A.r+B.r+.45)**2)continue
      const sa=A.shape??=outline(a),sb=B.shape??=outline(b)
      near.push({a,b})
      a.nearby.push(sb);b.nearby.push(sa)
      const hit=manifold(a,b,sa,sb)
      if(hit)pairs.push(hit)
    }
  }
  return pairs
}

// Only correct the remaining geometric overlap after elastic recovery.
// An inverse-mass split leaves the pair centre unchanged and never adds
// separation velocity. Iterate for chains of more than two vehicles.
function separate(pairs){
  const shift=(car,nx,ns,d)=>{
    car.x+=nx*d;car.s+=ns*d
    if(car.fall){car.fall.x+=nx*d;car.fall.z-=ns*d}
    // Separation follows the component step. A cracked windscreen
    // is still bonded to the frame, although its pieces have world
    // transforms. Leave loose glass and detached parts in free flight.
    for(const joint of car.joints)if(joint.pieces&&joint.spec.material==='laminate'){
      for(const p of joint.pieces){p.x+=nx*d;p.z-=ns*d}
    }
  }
  for(let i=0;i<(pairs.length>1?6:1);i++){
    let moved=false
    for(const {a,b} of pairs){
      const hit=manifold(a,b)
      if(!hit||hit.depth<.0005)continue
      const {nx,ns,depth}=hit
      const f=b.p.mass/(a.p.mass+b.p.mass)
      shift(a,nx,ns,depth*f)
      shift(b,nx,ns,-depth*(1-f))
      moved=true
    }
    if(!moved)return
  }
}

// Renderer-independent world. All vehicles share the same fixed clock,
// terrain, static boundaries and coupled contact solve. No course required.
export class CollisionWorld{
  constructor({walls=[],height}={}){
    this.environment=scene(walls,height)
    this.vehicles=[]
    this.asleep=new Set()
    this.contacts=[]
    this.steps=0
  }
  add(car,{sleep=false}={}){
    if(!(car instanceof Vehicle)||this.vehicles.includes(car))throw Error('载具无效或已加入')
    this.vehicles.push(car)
    car.walls=this.environment.walls
    if(sleep&&car.speed<1e-6)this.asleep.add(car)
    return car
  }
  remove(car){
    const i=this.vehicles.indexOf(car)
    if(i<0)return false
    this.vehicles.splice(i,1)
    this.asleep.delete(car)
    this.contacts=this.contacts.filter(h=>h.a!==car&&h.b!==car)
    return true
  }
  step(inputs=[]){
    const env=this.environment
    for(let i=0;i<this.vehicles.length;i++){
      const car=this.vehicles[i]
      car.nearby=[]
      const input=driveTrolley(car,inputs instanceof Map?inputs.get(car):inputs[i],dt)
      if(input||car.speed>.001)this.asleep.delete(car)
      if(!this.asleep.has(car))car.move(input??{},env)
    }
    const near=[]
    const pairs=candidates(this.vehicles,this.asleep,near)
    const bodies=pairs.length?coupledStep(pairs,env.walls,dt):null
    // Take one common snapshot for fragments. Both vehicles can run
    // over a part, including after their chassis leave the broad phase.
    env.wheels=this.vehicles.length>1&&this.vehicles.some(c=>c.events.length)?
      this.vehicles.flatMap(c=>wheelShapes(c,true)):null
    this.contacts=[]
    for(const {a,b,x,s,y,nx,ns,speed,impulse,drag,depth} of pairs){
      if(impulse>1e-7)this.contacts.push({a,b,x,s,y,nx,ns,speed,impulse,drag,depth})
    }
    for(const car of this.vehicles){
      if(bodies?.has(car)){
        this.asleep.delete(car)
        if(!car.fall)loseBalance(car,env.walls)
        car.endStep(env)
      }else if(!this.asleep.has(car))car.finish(env)
    }
    if(near.length){
      // Rebuild after free spring motion as well as after impulse. An
      // unloaded rail can rebound into a neighbour within the last substep.
      separate(near)
      const shapes=new Map()
      for(const {a,b} of near)for(const c of [a,b])if(!shapes.has(c)){
        c.nearby=[]
        const shape=outline(c)
        // Contact the other car's loose solids even after the bumpers have
        // separated. The road footprint alone omits the crushed overhang.
        shape.fittings=c.joints
        shapes.set(c,shape)
      }
      for(const {a,b} of near){
        a.nearby.push(shapes.get(b))
        b.nearby.push(shapes.get(a))
      }
    }
    if(this.vehicles.some(c=>!c.lite&&(c.partsMoving||c.debris.items.length)))islandContacts(this.vehicles,env,dt)
    this.steps++
    return this.contacts
  }
}

// Reproducible test fixtures. Overlap is the fraction of the narrower
// vehicle's width. Targets start stationary except for the opposed
// condition, in which both cars roll at the specified speed.
export function pairStart(environment,model,target,kmh,mode='rear',overlap=.5,massKg,targetMassKg){
  const p=cars[model],q=cars[target]
  if(!p||!q||!['rear','head','cross','opposed'].includes(mode))throw Error('无效对撞工况')
  const world=new CollisionWorld(environment)
  const shift=p.width+q.width-2*min(p.width,q.width)*clamp(overlap,.01,1)
  const car=world.add(new Vehicle(model,-11,42,massKg))
  const other=world.add(new Vehicle(target,-11+(mode==='cross'?0:shift),62,targetMassKg))
  if(q.trolley){
    positionTrolley(car,other,kmh)
    return {world,car,other}
  }
  other.yaw=mode==='cross'?Math.PI/2:mode==='rear'?0:Math.PI
  if(mode==='opposed')other.setSpeed(kmh/3.6)
  car.setSpeed(kmh/3.6)
  return {world,car,other}
}
