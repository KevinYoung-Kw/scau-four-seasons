// SPDX-License-Identifier: MIT
import R from '@dimforge/rapier3d-compat'
import type {Entity} from '../content/schema'

export const gateTicks=48
const leaves=new WeakMap<Entity,Map<number,R.Shape>>()
export function tailShape(e:Entity,step:number){
  let cache=leaves.get(e)
  if(!cache){cache=new Map();leaves.set(e,cache)}
  const saved=cache.get(step)
  if(saved)return saved
  const spec=e.ride!,b=spec.basket!,angle=step/gateTicks*Math.PI/2,c=Math.cos(angle),s=Math.sin(angle)
  const [x,y,z]=b.floor,[cx,cy,cz]=spec.offset,[width,length]=b.base
  const points:number[]=[]
  for(const side of [-.5,.5])for(const h of [-.006,b.height])for(const d of [0,.042]){
    points.push(x+width*side-cx,y-cy+h*c-d*s,z+length/2-cz+h*s+d*c)
  }
  const shape=R.ColliderDesc.convexHull(Float32Array.from(points))!.shape
  cache.set(step,shape)
  return shape
}

/** A rigid body's pivot stays at its original chassis centre. All pieces
 * share the same local frame, including in speculative sweeps. Construct
 * the shapes once: animation, warps and park/drive reuse their handles. */
export function bodywork(e:Entity){
  if(e.view?.kind==='wheelieBin'){
    // Five convex panels, all about the axle body's original centre. Keep
    // the outside towing envelope while leaving the mouth and well open.
    const base:number[]=[]
    for(const y of [-.535,-.455])for(const x of [-.32,.32])for(const z of [-.32,.32])base.push(x,y,z)
    const panels=[R.ColliderDesc.convexHull(Float32Array.from(base))!]
    for(const side of [-1,1])for(const across of [false,true]){
      const points:number[]=[]
      for(const y of [-.455,.535])for(const edge of [.32,y<0?.259:.277])for(const z of [-.32,.32]){
        const x=side*edge
        points.push(across?z:x,y,across?x:z)
      }
      panels.push(R.ColliderDesc.convexHull(Float32Array.from(points))!)
    }
    return panels
  }
  const s=e.ride
  if(!s?.cabin||e.body?.shape!=='box'||!s.basket&&!s.cabin.deck)return
  const [w,h,l]=e.body.size,[cx,cy,cz]=s.offset
  const out:R.ColliderDesc[]=[]
  const hull=(xyz:number[])=>{
    const part=R.ColliderDesc.convexHull(Float32Array.from(xyz))
    if(!part)throw Error('Invalid vehicle section '+e.id)
    out.push(part)
  }
  const strip=(left:number,right:number,front:number,rear:number,base:number,a:number,b=a)=>{
    const xyz:number[]=[]
    for(const x of [left-cx,right-cx])for(const [z,y] of [[front,a],[rear,b]]){
      xyz.push(x,base-cy,z-cz,x,y-cy,z-cz)
    }
    hull(xyz)
  }
  if(s.basket){
    const {floor:[x,y,z],base:[width,length],height}=s.basket
    const left=x-width*.5,right=x+width*.5,front=z-length*.5,rear=z+length*.5
    // The driver cab ends at the headboard. A real floor, two rails and
    // two end boards leave the entire top open to people and objects.
    strip(cx-w/2,cx+w/2,cz-l/2,cz+l/2,cy-h/2,y)
    // The mirror tips define the published maximum, not a solid roof
    // above the open saddle. Keep the handlebar and seat independent.
    const lip=front-.012
    const bar=Math.min(lip-.04,Math.max(cz-l/2+.04,s.grip[2]+.2))
    const head=Math.min(cy+h/2,Math.max(y+.025,s.grip[1]+.045))
    strip(cx-w/2,cx+w/2,cz-l/2,bar,y-.02,head)
    strip(cx-w/2,cx+w/2,bar,lip,y-.02,Math.min(cy+h/2,Math.max(y+.035,s.seat[1]+.045)))
    const edge=.012
    for(const pos of [left-edge,right])strip(pos,pos+edge,front-edge,rear+edge,y-.018,y+height)
    strip(left,right,front-edge,front,y-.018,Math.min(cy+h/2,Math.max(y+height,s.grip[1]+.05)))
    // A skin over the cab must stop the follow camera and loose objects
    // without filling in the saddle or the rear of the bed. Keep the
    // articulated tail panel last, as expected by Physics.moveTail.
    if(s.cabin.canopy){
      const {front,rear,profile,skin}=s.cabin.canopy
      for(let i=1;i<profile.length;i++){
        const points:number[]=[]
        for(const [x,y] of [profile[i-1],profile[i]])for(const z of [front,rear]){
          points.push(x-cx,y-cy-skin,z-cz,x-cx,y-cy,z-cz)
        }
        hull(points)
      }
    }
    if(s.basket.tailgate)out.push(new R.ColliderDesc(tailShape(e,0)))
    else strip(left,right,rear,rear+edge,y-.018,y+height)
  }else{
    const profile=s.cabin.deck!
    for(let i=1;i<profile.length;i++){
      const [u,a]=profile[i-1],[v,b]=profile[i]
      strip(cx-w/2,cx+w/2,cz+u*l/2,cz+v*l/2,cy-h/2,a,b)
    }
  }
  return out
}
