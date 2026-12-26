// SPDX-License-Identifier: MIT
// A released skin travels as one compound until a loaded seam actually
// fails. Every surviving island keeps its mass, spin and collision volume.
// Recipes may specify local fracture work per metre of common edge.
// Defaults below are game parameters, not measured fracture toughness.
import {Bonds} from './bonds.mjs'
import {RigidContact} from './tumble.mjs'
const {min,max}=Math
const shapes=new WeakMap()

// Material-space cache only. No velocities, transforms, bonds or damage
// are shared between two copies of a car or a rewind.
export function compound(spec,ids){
  const {cells}=spec
  if(ids.length===1)return cells[ids[0]]
  let cache=shapes.get(spec)
  if(!cache)shapes.set(spec,cache=new Map())
  const key=ids.join(',')
  if(cache.has(key))return cache.get(key)
  let fraction=0
  const center=[0,0,0],size=[0,0,0],points=[],cloud=[]
  for(const id of ids){
    const c=cells[id]
    fraction+=c.fraction
    for(let k=0;k<3;k++)center[k]+=c.fraction*c.center[k]
  }
  for(let k=0;k<3;k++)center[k]/=fraction
  for(const id of ids){
    const c=cells[id]
    const [x,y,z]=c.center.map((s,k)=>s-center[k])
    for(const p of c.points)points.push([p[0]+x,p[1]+y,p[2]+z])
    for(let i=0;i<c.cloud.length;i+=3)cloud.push(c.cloud[i]+x,c.cloud[i+1]+y,c.cloud[i+2]+z)
    // shellContact rejects against a box centred at the mass centre.
    for(let k=0;k<3;k++)size[k]=max(size[k],c.size[k]+2*Math.abs(c.center[k]-center[k]))
  }
  const shape={center,size,points,cloud,fraction}
  cache.set(key,shape)
  return shape
}

// Parallel-axis theorem about the component's mass centre.
export function inertiaOf(spec,ids,center){
  const out=[0,0,0,0,0,0]
  for(const id of ids){
    const c=spec.cells[id],m=c.fraction*spec.kg
    const x=c.center[0]-center[0],y=c.center[1]-center[1],z=c.center[2]-center[2]
    out[3]-=m*x*y;out[4]-=m*x*z;out[5]-=m*y*z
    for(let j=0;j<3;j++){
      const span=m*(max(.001,c.size[j])**2/12+(c.center[j]-center[j])**2)
      out[(j+1)%3]+=span;out[(j+2)%3]+=span
    }
  }
  return out
}

function place(p,f,center){
  const [a,b,c]=f.shape.center,r=f.r
  const x=center[0]-a,y=center[1]-b,z=center[2]-c
  p.x=f.x+r[0]*x+r[1]*y+r[2]*z
  p.y=f.y+r[3]*x+r[4]*y+r[5]*z
  p.z=f.z+r[6]*x+r[7]*y+r[8]*z
}

// v_child = v_parent + omega x (x_child - x_parent). Separation must
// not add a second launch impulse, even when a wheel hits the part again.
function inherit(f,spec,ids,walls){
  const s=compound(spec,ids)
  const p=new RigidContact(spec.kg*s.fraction,inertiaOf(spec,ids,s.center),s.points,f.r.slice(),walls)
  place(p,f,s.center)
  const x=p.x-f.x,y=p.y-f.y,z=p.z-f.z
  p.vx=f.vx+f.wy*z-f.wz*y
  p.vy=f.vy+f.wz*x-f.wx*z
  p.vz=f.vz+f.wx*y-f.wy*x
  p.wx=f.wx;p.wy=f.wy;p.wz=f.wz
  p.shape=s;p.cells=ids;p.fragment=true;p.clink=f.clink;p.seated=f.seated
  return p
}

export class Cohesion{
  constructor(spec){
    this.spec=spec
    this.pose=spec.cells.map(()=>({}))
    this.bonds=new Bonds(spec.cells.keys())
    this.work=0
    const density=spec.seamJPerM??(spec.material==='carbon'?47:spec.flexible&&spec.material==='trim'?22:84)
    for(const {a,b,span,point} of spec.seams){
      const e=this.bonds.join(a,b,density*max(.012,span))
      e.point=point
    }
  }
  // Split a finite energy budget among nearby welds exactly once.
  // A new strike on a fragment cannot damage a different, free island.
  damage(root,point,joules,step){
    if(!(joules>0))return false
    const {bonds,spec}=this
    const area=(.19*max(...spec.size)+.018)**2
    const edges=[]
    let sum=0
    const owner=bonds.owner(root)
    for(const e of bonds.edges){
      if(e.off||bonds.owner(e.i)!==owner)continue
      const p=e.point
      const d=(p[0]-point[0])**2+(p[1]-point[1])**2+(p[2]-point[2])**2
      e.share=1/(area+d)**1.5
      sum+=e.share
      edges.push(e)
    }
    let cut=false
    for(const e of edges){
      const used=min((1-e.damage)*e.strength,joules*(e.share/sum))
      e.damage+=used/e.strength
      this.work+=used
      if(e.damage>=1-1e-10)cut=bonds.cut(e,step)||cut
    }
    return cut
  }
  // Differential motion of adjacent mounting regions loads a clamped
  // skin in shear. A whole-panel translation cannot tear a seam. Spend
  // the finite work on the most highly strained connections first, so
  // unstrained bridges survive even under a large remote impulse.
  shear(offset,available,step){
    if(!(available>0))return
    const active=[]
    for(const e of this.bonds.edges){
      if(e.off)continue
      const a=offset[e.i],b=offset[e.j]
      if(!a||!b)continue
      const d=Math.hypot(a.dx-b.dx,a.dy-b.dy,a.ds-b.ds)
      const l=Math.hypot(...this.spec.cells[e.i].center.map((n,i)=>n-this.spec.cells[e.j].center[i]))
      const ratio=d/(.012+.176*l)
      if(ratio>.51)active.push({e,ratio})
    }
    active.sort((a,b)=>b.ratio-a.ratio)
    for(const {e,ratio} of active){
      const goal=min(1,((ratio-.51)/.49)**2)
      const work=min(available,max(0,goal-e.damage)*e.strength)
      available-=work
      e.damage+=work/e.strength
      this.work+=work
      if(e.damage>=1-1e-10)this.bonds.cut(e,step)
      if(available<=0)break
    }
  }
  release(make){
    this.bodies=[]
    for(const ids of this.bonds.islands().values()){
      const shape=compound(this.spec,ids)
      const f=make(shape)
      f.im=1/(this.spec.kg*shape.fraction)
      f.setInertia(inertiaOf(this.spec,ids,shape.center))
      f.cells=ids
      this.bodies.push(f)
    }
    this.draw()
  }
  afterImpact(walls,step,changed=false){
    for(const f of this.bodies){
      if(f.cells.length<2||!f.contactWork||f.impact<2)continue
      const point=f.shape.center.map((x,i)=>x+f.localHit[i])
      changed=this.damage(f.cells[0],point,.64*f.contactWork,step)||changed
      f.contactWork=0
    }
    if(changed){
      const groups=this.bonds.islands(),old=this.bodies
      const next=[]
      for(const f of old){
        for(const ids of groups.values()){
          if(!f.cells.includes(ids[0]))continue
          next.push(ids.length===f.cells.length?f:inherit(f,this.spec,ids,walls))
        }
      }
      this.bodies=next
    }
    this.draw()
    return changed
  }
  draw(){
    for(const f of this.bodies)for(const i of f.cells){
      place(this.pose[i],f,this.spec.cells[i].center)
      this.pose[i].r=f.r
    }
  }
}
