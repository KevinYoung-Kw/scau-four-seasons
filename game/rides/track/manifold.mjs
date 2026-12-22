// SPDX-License-Identifier: MIT
// Ground vehicles collide along a common normal in plan view. Compare
// actual station outlines, not the uncrushed length of the whole vehicle.
// s points forward. The contact tangent is (ns, -nx).
import {missingWing} from './wing.mjs'
import {noseTrim} from './nose.mjs'
const {abs,sin,cos,hypot,max,min,floor}=Math
const clamp=(x,l,h)=>min(h,max(l,x))
const project=(p,x,s)=>p.x*x+p.s*s
const cross=(a,b,c)=>(b.x-a.x)*(c.s-a.s)-(c.x-a.x)*(b.s-a.s)

function hull(points){
  const out=[]
  points.sort((a,b)=>a.x-b.x||a.s-b.s)
  function append(p,k){
    while(out.length>=k+2&&cross(out[out.length-2],out.at(-1),p)<=1e-10)out.pop()
    out.push(p)
  }
  for(const p of points)append(p,0)
  const k=out.length-1
  for(let i=points.length-2;i>=0;i--)append(points[i],k)
  out.pop()
  return out
}

function crush(zone,value){
  const u=clamp(.5+.5*(value-zone.center)/zone.span,0,1)*(zone.count-1)
  const i=min(zone.count-2,floor(u))
  return zone.rails[i].bend*(i+1-u)+zone.rails[i+1].bend*(u-i)
}

export function outline(car){
  const f=car.fall,points=[]
  if(f){
    let top=0
    for(const p of f.points){
      top=max(top,f.y+p.j)
      points.push({x:f.x+p.i,s:-f.z-p.k})
    }
    return {points:hull(points),top,bottom:0}
  }
  const {zones,frame}=car.structure,{p}=car
  const c=cos(car.yaw),d=sin(car.yaw)
  function add(x,s){
    s-=car.cg
    points.push({x:car.x+c*x+d*s,s:car.s+c*s-d*x})
  }
  const offset={}
  const front=zones[0],rear=zones[2]
  for(const z of zones){
    for(const r of z.rails){
      if(r.reach<=0)continue
      if(car.wing&&z===front&&missingWing(car,r.x))continue
      frame.sample(r.x,(r.low+r.high)*.5,r.s,offset)
      let x=r.x+offset.dx,s=r.s+offset.ds
      if(z.side){
        // End stations belong to the same corners as the lead rails.
        // Trim mirrors and other isolated projections out of the load path.
        x=z.dir*(min(p.width,r.reach)-r.bend)+offset.dx
        const cap=s>0?front:rear
        const setback=crush(cap,r.x)
        const u=clamp(1-((s>0?p.nose:p.tail)-abs(s))/cap.depth,0,1)
        s-=cap.dir*u*setback
        if(car.wing)x*=.81
      }else{
        s-=z.dir*r.bend+noseTrim(car.wing,z,r)
        const side=x>0?zones[1]:zones[3]
        x-=side.dir*crush(side,r.s)*clamp(1-(p.width-abs(x))/side.depth,0,1)
        if(car.wing&&z===rear)x*=.64
      }
      add(x,s)
    }
  }
  // A wheel becomes load bearing once the rail folds behind it.
  for(const w of car.wheels){
    if(w.free)continue
    const half=w.half??(car.wing?(w.front?.145:.195):.141)
    const a=cos(w.steer),b=sin(w.steer)
    const radius=w.radius,side=half*abs(cos(w.camber)),camber=radius*abs(sin(w.camber))
    // Project the shoulder of a cambered cylinder onto the road.
    // The widest sidewall and foremost tread are different points.
    for(const k of [-1,1])for(const j of [-1,1]){
      for(let t=0;t<3;t++){
        const x=k*(side+camber*(t===0?1:t===1?.71:.12))
        const s=j*radius*(t===0?0:t===1?.74:1)
        add(w.x+x*a+s*b,w.f+car.cg-w.setback+s*a-x*b)
      }
    }
  }
  return {points:hull(points),top:car.y+(p.height??(car.wing?.96:1.44)),
    bottom:car.y+(p.floor??(car.wing?.034:.12))}
}

function axis(A,B,nx,ns,best,penalty=0){
  let lo=Infinity,hi=-Infinity,left=Infinity,right=-Infinity
  for(const p of A){
    const x=project(p,nx,ns)
    lo=min(lo,x);hi=max(hi,x)
  }
  for(const p of B){
    const x=project(p,nx,ns)
    left=min(left,x);right=max(right,x)
  }
  if(lo>=right||left>=hi)return false
  const depth=min(right-lo,hi-left)
  // Prefer the stable vehicle axes over a nearly parallel facet of
  // buckling sheet metal. Separation is always tested without the bias.
  if(depth+penalty<best.cost-1e-8){
    best.cost=depth+penalty
    const direction=right-lo<=hi-left?1:-1
    best.nx=direction*nx;best.ns=direction*ns
    best.depth=depth
  }
  return true
}

function ranges(points,nx,ns){
  let lo=Infinity,hi=-Infinity
  const poly=[]
  for(const p of points){
    const u=project(p,ns,-nx)
    lo=min(lo,u);hi=max(hi,u)
    poly.push({u,v:project(p,nx,ns)})
  }
  return {poly,lo,hi}
}

function edge(poly,t,sign){
  let result=-Infinity
  let p=poly.at(-1)
  for(const q of poly){
    if(t>=min(p.u,q.u)-1e-7&&t<=max(p.u,q.u)+1e-7){
      const u=abs(p.u-q.u)<1e-8?+(q.v*sign>p.v*sign):clamp((t-p.u)/(q.u-p.u),0,1)
      result=max(result,sign*(p.v+u*(q.v-p.v)))
    }
    p=q
  }
  return sign*result
}

// Clip both deformed hulls along a common tangent. Contact samples include
// the vertices of both profiles, so an edge hit between bays is not lost.
export function manifold(a,b,sa=outline(a),sb=outline(b)){
  if(sa.top<sb.bottom||sb.top<sa.bottom)return null
  const A=sa.points,B=sb.points,best={cost:Infinity}
  if(A.length<3||B.length<3)return null
  for(const car of [a,b]){
    const c=cos(car.yaw),d=sin(car.yaw)
    if(!axis(A,B,c,-d,best)||!axis(A,B,d,c,best))return null
  }
  for(const points of [A,B]){
    let q=points.at(-1)
    for(const p of points){
      const x=p.s-q.s,s=q.x-p.x,l=hypot(x,s)
      if(l>1e-6&&!axis(A,B,x/l,s/l,best,.014))return null
      q=p
    }
  }
  const {nx,ns}=best
  const left=ranges(A,nx,ns),right=ranges(B,nx,ns)
  const low=max(left.lo,right.lo),high=min(left.hi,right.hi)
  if(high-low<1e-6)return null
  const offsets=[low,high]
  for(const p of [...left.poly,...right.poly])if(p.u>low&&p.u<high)offsets.push(p.u)
  offsets.sort((a,b)=>a-b)
  const samples=[]
  let prev=-Infinity
  for(let i=0;i<offsets.length;i++){
    const x=offsets[i],next=offsets[i+1]??x
    const parts=max(1,Math.ceil((next-x)/.22))
    for(let j=0;j<parts;j++){
      const t=x+(next-x)*j/parts
      if(t-prev<.00005)continue
      const pa=edge(left.poly,t,-1),pb=edge(right.poly,t,1)
      if(pb<=pa)continue
      prev=t
      const n=(pa+pb)*.5
      samples.push({x:n*nx+t*ns,s:n*ns-t*nx,depth:pb-pa})
    }
  }
  if(!samples.length)return null
  return {a,b,nx,ns,depth:best.depth,samples}
}
