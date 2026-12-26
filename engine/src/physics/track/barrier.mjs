// SPDX-License-Identifier: MIT
// Reduced-order offset deformable face. Nominal dimensions and plateau
// stresses follow the IIHS moderate-overlap protocol and 49 CFR 587.
// This is an energy absorber for gameplay, not a certified test device.
import {box} from './boundary.mjs'
const {min,max,abs}=Math
export const strips=8
const width=1/strips
const bumper=.09,core=.45,back=94+bumper+core
const maxCore=.8*core,maxBumper=.78*bumper
const cap=maxCore+maxBumper
function slab(x0,x1,front,back,bottom,top,cell){
  return {points:[{x:x0,s:front},{x:x1,s:front},{x:x1,s:back},{x:x0,s:back}],top,bottom,cell}
}
// A tyre can straddle several strips. Intersect its horizontal projection
// with each strip, including the two curved shoulders. A plane of slope
// u bounds the leading tread by h(u,1)-u*x. Test both outer edges and
// the normals around the axle. All strips share ONE hub impulse.
const slopes=[.025,.05,.10,.18,.27,.39,.55,.75,1,1.35,1.8,2.6,4,7,15,32]
export function treadPatch(faces,x,s,a,b,half,radius){
  const r=min(.017,half*.25,radius*.13)
  const support=(u,v)=>{
    const dot=u*a+v*b,len=u*u+v*v
    return abs(dot)*(half-r)+Math.sqrt(max(0,len-dot*dot))*(radius-r)+Math.sqrt(len)*(r+.014)
  }
  const extent=support(1,0),nose=support(0,1)
  const cells=[]
  let depth=0,total=0
  for(const f of faces){
    const lo=max(-extent,f.x-f.half-x),hi=min(extent,f.x+f.half-x)
    if(lo>=hi||s+nose<=f.s)continue
    let reach=nose
    // The support changes shoulder when the direction is perpendicular
    // to the axle. Include that discontinuity explicitly, even at zero toe.
    if(abs(a)>.0001){
      const u=-b/a
      reach=min(reach,support(u,1)-u*(u>0?lo:hi))
    }
    for(const u of slopes)reach=min(reach,support(u,1)-u*lo,support(-u,1)+u*hi)
    const overlap=reach+s-f.s
    if(overlap<=0)continue
    const weight=(hi-lo)*overlap
    cells.push({cell:f.load,weight})
    total+=weight
    depth=max(depth,overlap)
  }
  if(!depth)return null
  return {depth,push(j,v){
    for(const {cell,weight} of cells)cell.push(j*(weight/total),v)
  }}
}

class Slice{
  constructor(x,index){
    const x0=x-width*.5,x1=x+width*.5
    this.x=x;this.index=index
    this.skins=[slab(x0,x1,94,back,.2,.53,this),slab(x0,x1,94+bumper,back,.53,.85,this)]
    const faces=box(x,(94+back)*.5,width,back-94,0,.85)
    for(const wall of faces)wall.absorber=this
    // Internal boundaries transfer shear through the cladding. Do not
    // collide with the hidden sides or give each strip two new kerbs.
    faces[0].load=this
    faces[0].ends=index===0||index===strips-1
    faces[0].edge=index===0?-1:1
    faces[1].ends=false
    this.faces=[faces[0]]
    if(index===0)this.faces.push(faces[2])
    if(index===strips-1)this.faces.push(faces[3])
    this.impulse=this.speed=this.stroke=this.work=0
  }
  push(j,v){
    if(!(j>0&&v>0))return
    this.impulse+=j
    this.speed=max(this.speed,v)
  }
  move(stroke){
    this.stroke=stroke
    const front=this.faces[0].s=94+stroke
    for(const wall of this.faces.slice(1)){
      wall.s=(front+back)*.5
      wall.half=(back-front)*.5
    }
    for(let i=0;i<2;i++){
      const s=i?back-core+min(maxCore,stroke):front
      const {points}=this.skins[i]
      points[0].s=points[1].s=s
    }
  }
  next(dt,j,v){
    if(!(j>0&&v>0)||this.stroke>=cap)return this.stroke
    // Core and narrower, denser bumper in series. The last portion
    // of the core progressively stiffens before the bumper gives way.
    const u=this.stroke,transition=min(1,max(0,(u-.72*maxCore)/(.28*maxCore)))
    const base=.65*345000*width,end=.33*1723000*width
    const yieldForce=base+(end-base)*transition*transition
    const load=j/dt
    if(load<=yieldForce)return u
    // Compliant resistance in parallel with the crush plateau. A face
    // cannot advance farther than the closing motion or spend more
    // plastic work than the incident impulse can supply.
    const advance=min(cap-u,.94*v*dt,dt*(load-yieldForce)/(width*21200))
    this.work+=advance*yieldForce
    return u+advance
  }
}

export class CrushFace{
  constructor(course,left=true){
    this.x=left?28.5:15.5
    this.height=course.height
    this.cells=Array.from({length:strips},(_,i)=>new Slice(this.x-.5+(i+.5)*width,i))
    const support=box(this.x,back+.5,1,1,0,1.3)
    this.walls=[...course.walls.slice(0,4),...this.cells.flatMap(c=>c.faces),...support]
    this.work=this.peak=0
  }
  step(dt){
    const cells=this.cells
    if(!cells.some(c=>c.impulse))return
    const next=[]
    // Symmetric, conservative force spreading represents a continuous
    // facing sheet. The uniform-pressure case stays exactly uniform.
    for(let i=0;i<cells.length;i++){
      const a=cells[i],b=cells[i-1]??a,c=cells[i+1]??a
      const j=.42*a.impulse+.29*(b.impulse+c.impulse)
      next.push(a.next(dt,j,max(a.speed,b.speed,c.speed)))
    }
    this.work=0
    for(let i=0;i<cells.length;i++){
      const c=cells[i]
      c.impulse=c.speed=0
      c.move(next[i])
      this.peak=max(this.peak,c.stroke)
      this.work+=c.work
    }
  }
}
