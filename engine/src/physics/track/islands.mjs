// SPDX-License-Identifier: MIT
// Mutual contact of free assemblies. All cars use the same clock. Build
// one set of candidate pairs after every car has advanced, so a released
// fitting never receives the same impulse twice from two scene owners.
import {fragmentAPI} from './truss.mjs'
import {scatter} from './scatter.mjs'
import {gap,floorContact,shellContact,supports,rigidIndex,extent} from './envelope.mjs'
import {inside,againstWheel,roofDepth,fixedContacts} from './owner.mjs'
import {velocity,support} from './loads.mjs'
import {wheelShapes,worldPlanes} from './contact.mjs'
const {min,max,abs,hypot}=Math

// Shape axes rotate with their material. Their offsets from the centre
// remain constant during the contact pass (split position correction).
function axes(f){
  const r=f.r
  return supports(f.shape).map(({x,y,z,h})=>({
    x:r[0]*x+r[1]*y+r[2]*z,y:r[3]*x+r[4]*y+r[5]*z,z:r[6]*x+r[7]*y+r[8]*z,h
  }))
}
// One isolated collision workspace per solver thread. Each shape owns
// a stable local support grid. Only its pose changes during a step.
// Retire cached geometry between steps when a user cycles through cars.
function contactBatch(api){
  const start=(api.scratch()+7)&~7,base=start+848
  const cap=384,bytes=984,first=base+cap*bytes,limit=first+16*1024*1024
  let index=new WeakMap(),offset=first,count=0,data,word,out
  function grow(end){
    const memory=api.memory
    if(memory.buffer.byteLength<end){
      try{memory.grow(Math.ceil((end-memory.buffer.byteLength)/65536))}
      catch(e){if(e instanceof RangeError)return false;throw e}
    }
    data=new Float64Array(memory.buffer)
    word=new Uint32Array(memory.buffer)
    out=new Float64Array(memory.buffer,start,59)
    return true
  }
  if(!grow(first))return null
  function hull(s,tree){
    const cached=index.get(tree)
    if(cached)return cached
    const {xyz,side,starts,ids}=tree
    const addr=offset,vertices=addr+848,lut=vertices+xyz.length*8
    const points=lut+starts.byteLength,end=(points+ids.byteLength+7)&~7
    if(end>limit||end>data.byteLength&&!grow(end))return 0
    word[addr/4]=vertices;word[addr/4+1]=lut
    word[addr/4+2]=points;word[addr/4+3]=side
    let j=addr/8+2
    for(const n of supports(s)){
      data[j++]=n.x;data[j++]=n.y;data[j++]=n.z;data[j++]=n.h
    }
    data.set(xyz,vertices/8)
    word.set(starts,lut/4);word.set(ids,points/4)
    index.set(tree,addr)
    offset=end
    return addr
  }
  // A single chip can visit several housings on one fixed step. Its
  // shape and rotation need packing only once. The chip pass starts
  // after the last pair contact, so they share the output workspace.
  let previous
  function clip(ptr,p,dx,dy,dz,u,t,w,radius,pad,floor){
    const {cloud}=p.shape
    if(p!==previous){
      previous=p
      for(let j=0;j<9;j++)data[start/8+1+j]=p.r[j]
      // Deinterleave the fixed chip cloud just once. Its point set is
      // immutable even when its support orientation changes every step.
      if(!p.supportRows){
        const row=p.supportRows=new Float64Array(96)
        for(let i=0,k=0;i<cloud.length;i+=3,k++){
          row[k]=cloud[i];row[k+32]=cloud[i+1];row[k+64]=cloud[i+2]
        }
      }
      data.set(p.supportRows,start/8+10)
    }
    const face=api.fragmentClip(ptr,start,cloud.length/3,p.x,p.y,p.z,dx,dy,dz,u,t,w,radius,pad,floor)
    clip.depth=out[0]
    return face
  }
  return {
    clip:api.fragmentClip&&clip,
    begin(){
      previous=null
      count=0
      if(offset>limit-1024*1024){offset=first;index=new WeakMap()}
    },
    pose(f,tree){
      if(count>=cap)return 0
      const ptr=hull(f.shape,tree)
      if(!ptr)return 0
      const addr=base+bytes*count++,j=addr/8
      data[j]=f.x;data[j+1]=f.y;data[j+2]=f.z
      for(let i=0;i<9;i++)data[j+3+i]=f.r[i]
      api.fragmentPose(addr,ptr)
      return addr
    },
    bound(addr,i){return data[addr/8+117+i]},
    pair(a,b,values,margin){
      const key=a.mount||a.f,other=b.mount||b.f
      let map=separators.get(key)
      const last=map?.get(other)??0
      const sep=api.fragmentPair(a.ptr,b.ptr,last,start,margin)
      if(sep){
        if(last!==sep){
          if(!map)separators.set(key,map=new WeakMap())
          map.set(other,sep)
        }
        return null
      }
      if(values)for(let i=0;i<52;i++)values[i]=out[i+7]
      return {a,b,x:out[0],y:out[1],z:out[2],depth:out[3],
        pt:{x:out[4],y:out[5],z:out[6]},values}
    }
  }
}
let batch,lastApi
function entry(f,car,joint,dt,plane){
  const s=f.shape,r=s.radius??=.5*hypot(...s.size)
  const span=2*r
  // Support of the actual rotated cloud on each of the world axes.
  const index=rigidIndex(s)
  const ptr=index&&batch?batch.pose(f,index):0
  let axis=0
  function end(a,b,c){
    const base=-a*f.x-b*f.y-c*f.z-span
    // The negative offset guarantees that the box cannot reject. Query
    // the same material support without repeating the cloud lookup.
    if(index)return f.x*a+f.y*b+f.z*c+base+(ptr?batch.bound(ptr,axis++):extent(index,f.r,a,b,c))+span
    return gap(f,s,a,b,c,base)+span
  }
  return {f,car,joint,plane,index,ptr,x:f.x,y:f.y,z:f.z,
    x0:f.x+end(1,0,0),x1:f.x-end(-1,0,0),
    y0:f.y+end(0,1,0),y1:f.y-end(0,-1,0),
    z0:f.z+end(0,0,1),z1:f.z-end(0,0,-1),
    left:.004+dt*min(10,hypot(f.vx,f.vy,f.vz)+car.speed),sweep:dt*min(14,hypot(f.vx,f.vy,f.vz)),moved:false}
}

// Disjoint fittings tend to remain separated by the same plane for
// many steps. Cache the face number only. Re-evaluate its current axis,
// support and distance, and visit every original plane if it no longer
// separates. No impulse, point, orientation or contact order is cached.
const separators=new WeakMap()
function separated(a,b,pad){
  const side=separators.get(a.mount||a.f)?.get(b.mount||b.f)
  if(!side)return false
  const u=side<0?b:a,v=side<0?a:b
  const f=u.f,p=v.f,n=(v.axes??=axes(p))[abs(side)-1]
  if(!n)return false
  const d=-n.x*p.x-n.y*p.y-n.z*p.z-n.h-pad
  if(!u.index)return gap(f,f.shape,n.x,n.y,n.z,d)>=0
  return f.x*n.x+f.y*n.y+f.z*n.z+d+extent(u.index,f.r,n.x,n.y,n.z)>=0
}

// A separating plane must clear the whole cloud. Test both sets of
// material normals. A point from each side gives the common impulse
// location, including for a long strip meeting a short one off-centre.
export function islandPair(a,b,pad=.0015,values){
  if(separated(a,b,pad))return null
  let slot=0
  let best=-Infinity,x=0,y=0,z=0
  for(let side=0;side<2;side++){
    const u=side?b:a,v=side?a:b
    const f=u.f,p=v.f
    const normals=v.axes??=axes(p)
    for(let k=0;k<normals.length;k++){
      const n=normals[k]
      const d=-n.x*p.x-n.y*p.y-n.z*p.z-n.h-pad
      let depth
      if(u.index){
        const low=extent(u.index,f.r,n.x,n.y,n.z)
        if(values)values[slot++]=low
        depth=f.x*n.x+f.y*n.y+f.z*n.z+d+low
      }else depth=gap(f,f.shape,n.x,n.y,n.z,d)
      if(depth>=0){
        const key=a.mount||a.f
        let set=separators.get(key)
        if(!set)separators.set(key,set=new WeakMap())
        set.set(b.mount||b.f,side?-k-1:k+1)
        return null
      }
      if(depth<=best)continue
      best=depth
      x=side?-n.x:n.x;y=side?-n.y:n.y;z=side?-n.z:n.z
    }
  }
  const A=a.f,B=b.f,i={},j={}
  gap(A,A.shape,x,y,z,-x*A.x-y*A.y-z*A.z-1,i)
  gap(B,B.shape,-x,-y,-z,x*B.x+y*B.y+z*B.z-1,j)
  const pt={x:(A.x+B.x+i.i+j.i)*.5,y:(A.y+B.y+i.j+j.j)*.5,z:(A.z+B.z+i.k+j.k)*.5}
  return {a,b,x,y,z,pt,depth:-best,values}
}

// Contact geometry of a deformable panel is regenerated from its live
// material nodes. Only a nearby rigid part needs this second pass.
// The flexible solver owns positions and welds. Distribute the opposite
// impulse to the contacted nodes for its next integration.
const identity=[1,0,0,0,1,0,0,0,1]
function panel(g,car,dt,env){
  const nodes=g.nodes
  let x=0,y=0,z=0
  for(const n of nodes){x+=n.x;y+=n.y;z+=n.z}
  x/=nodes.length;y/=nodes.length;z/=nodes.length
  const cloud=[],size=[0,0,0]
  for(const n of nodes){
    const a=n.x-x,b=n.y-y,c=n.z-z
    cloud.push(a,b,c)
    size[0]=max(size[0],2*abs(a));size[1]=max(size[1],2*abs(b));size[2]=max(size[2],2*abs(c))
  }
  const f={x,y,z,vx:0,vy:0,vz:0,r:identity,shape:{cloud,size,transient:true}}
  const item=entry(f,car,g,dt,null)
  item.left=0
  item.low=0
  item.flex=g
  return item
}
function nodesAt(g,p){
  const patch={vx:0,vy:0,vz:0,im:0}
  let sum=0
  for(const n of g.nodes){
    const d=(n.x-p.x)**2+(n.y-p.y)**2+(n.z-p.z)**2
    n.share=1/(.0036+d)**2
    sum+=n.share
  }
  for(const n of g.nodes){
    const w=n.share/=sum
    patch.vx+=w*n.vx;patch.vy+=w*n.vy;patch.vz+=w*n.vz
    patch.im+=w*w/n.mass
  }
  return patch
}
function applyPatch(g,p,v){
  if(!g.hit)return
  const x=(p.vx-v.x)/p.im,y=(p.vy-v.y)/p.im,z=(p.vz-v.z)/p.im
  if(hypot(x,y,z)<.00001)return
  g.hit.rest=false;g.hit.quiet=0
  for(const n of g.nodes){
    const q=n.share/n.mass
    n.vx+=q*x;n.vy+=q*y;n.vz+=q*z
  }
}

// A cracked lens with its brackets intact is still carried. Include only
// surviving cells at their actual hinge angles. Opposing brackets may
// compress together even when neither carrier has broken free yet.
function mounted(cars,dt,list,wheels){
  const cases=[]
  for(const car of cars){
    for(const j of car.joints){
      if(j.body||!j.pieces||!j.previous||!j.pieces.some(p=>p.held))continue
      const {vx,vy,vz}=j.previous,parts=[]
      for(const [i,p] of j.pieces.entries()){
        if(!p.held)continue
        const f={x:p.x,y:p.y,z:p.z,r:p.r,shape:j.spec.cells[i],im:0,
          vx,vy,vz,wx:0,wy:0,wz:0}
        const e=entry(f,car,j,dt,null)
        e.left=e.low=0
        e.mount=p
        parts.push(e)
        list.push(e)
      }
      cases.push({car,parts})
    }
  }
  for(let k=0;k<cases.length;k++)for(let l=0;l<k;l++){
    const a=cases[k],b=cases[l]
    if(a.car===b.car)continue
    const dx=a.car.x-b.car.x,dz=b.car.s-a.car.s,len=hypot(dx,dz)
    if(len<.0001)continue
    const x=dx/len,z=dz/len
    let compression=0
    for(const p of a.parts)for(const q of b.parts){
      if(p.x0>q.x1+.003||p.x1<q.x0-.003||p.z0>q.z1+.003||p.z1<q.z0-.003||
         p.y0>q.y1+.003||p.y1<q.y0-.003||!islandPair(p,q,.003))continue
      const d=gap(p.f,p.f.shape,x,0,z,-p.f.x*x-p.f.z*z-1)+1
      const t=gap(q.f,q.f.shape,-x,0,-z,q.f.x*x+q.f.z*z-1)+1
      compression=max(compression,.003-d-t-(p.f.x-q.f.x)*x-(p.f.z-q.f.z)*z)
    }
    if(compression<=0)continue
    const push=min(.045,compression*.5)
    for(const c of [a,b]){
      const m=c===a?push:-push
      // The lamp is immediately over the wheel arch. Slide the retained
      // assembly up the tread tangent when its rear socket bottoms out.
      let lift=0
      const hit={}
      for(const e of c.parts){
        const p={x:e.f.x+x*m,y:e.f.y,z:e.f.z+z*m,r:e.f.r}
        const d=againstWheel(p,e.f.shape,wheels,.013,hit)
        if(d>0&&hit.b>.18)lift=max(lift,min(.041,d/hit.b))
      }
      for(const e of c.parts){
        e.mount.y=e.f.y=e.y+=lift
        e.y0+=lift;e.y1+=lift
        e.mount.x=e.f.x=e.x+=x*m;e.mount.z=e.f.z=e.z+=z*m
        e.x0+=x*m;e.x1+=x*m;e.z0+=z*m;e.z1+=z*m
      }
    }
  }
}

function participant(e,pt){
  if(e.flex)return nodesAt(e.flex,pt)
  if(e.mount){
    const {vx,vy,vz}=e.f
    return {vx,vy,vz,im:0}
  }
  return e.f
}

function impulse({a,b,x,y,z,pt},dt){
  const A=participant(a,pt),B=participant(b,pt)
  const u=velocity(A,pt),v=velocity(B,pt)
  const closing=(v.x-u.x)*x+(v.y-u.y)*y+(v.z-u.z)*z
  if(closing<=.004)return
  // No spring term for an initial interpenetration: a pressured seam
  // must not explode on release. Use a single dissipative exchange.
  const j=support(A,B,pt,x,y,z,0,dt,0,1e6,.28,Infinity)
  if(j>.00001){
    if(a.flex)applyPatch(a.flex,A,u)
    if(b.flex)applyPatch(b.flex,B,v)
    A.rest=B.rest=false
    if(closing>.17)A.quiet=B.quiet=0
  }
}

function shift(e,x,y,z,q){
  if(q<=1e-6)return
  e.left-=q
  e.f.x+=x*q;e.f.y+=y*q;e.f.z+=z*q
  e.moved=true
}
function separate({a,b,x,y,z,depth}){
  const A=a.f,B=b.f
  const advance=(A.x-a.x-B.x+b.x)*x+(A.y-a.y-B.y+b.y)*y+(A.z-a.z-B.z+b.z)*z
  const d=depth-advance
  if(d<.0002)return
  const left=y<0?min(a.left,max(0,(A.y-a.y+a.low)/-y)):a.left
  const right=y>0?min(b.left,max(0,(B.y-b.y+b.low)/y)):b.left
  const part=a.flex?0:b.flex?min(d,left):min(left,max(d-right,d*A.im/(A.im+B.im)))
  shift(a,x,y,z,part)
  shift(b,-x,-y,-z,min(right,d-part))
}

// Accumulated corrections may slide along a wall, tyre or socket.
// Remove only the increment into a support. An already squeezed recess
// keeps the same recovery budget as in its individual rigid-body solve.
function constrain(e,wheels,height){
  const {f,plane}=e,hit=f.hit,s=f.shape,owner=e.car.returnSurface
  const trim=depth=>{
    if(!(depth>0))return
    const {a,b,c}=hit
    const d=min(depth,(e.x-f.x)*a+(e.y-f.y)*b+(e.z-f.z)*c)
    if(d>0){f.x+=a*d;f.y+=b*d;f.z+=c*d}
  }
  for(let k=0;k<2;k++){
    const {x,y,z}=f
    if(owner){
      trim(inside(f.slot?.bay??owner,f,s,.002,hit))
      trim(roofDepth(f,.002,hit))
      if(owner.fixed)fixedContacts(owner,f,s,.002,hit,trim)
    }
    trim(againstWheel(f,s,wheels,f.slot?.024:.006,hit))
    trim(shellContact(f,s,plane,.005,hit))
    f.y+=max(0,floorContact(f,s,height,hit))
    // This pass only projects positions against fixed surfaces.
    // An identical endpoint is a fixed point of every subsequent pass
    // until shift() moves this part again during stack resolution.
    if(f.x===x&&f.y===y&&f.z===z){e.moved=false;break}
  }
  const d=hypot(f.x-e.x,f.y-e.y,f.z-e.z)
  if(d>.00018){
    f.rest=false;f.quiet=0
    e.car.partsMoving=true
  }
}


// In a loaded stack the shallowest separating axis can point straight
// into a wall. Resolve against the available part of each tangent plane.
// The road, mounted bulkhead and wall take precedence over a free part.
// Split correction only. This work must not be converted to kinetic energy.
function stops(e,wheels){
  if(e.stops)return e.stops
  const {f,plane}=e,s=f.shape,h=f.hit,body=e.car.returnSurface
  const normals=e.stops=[]
  const add=d=>{if(d>0)normals.push([h.a,h.b,h.c])}
  if(e.low+f.y-e.y<.002)normals.push([0,1,0])
  if(body){
    add(inside(f.slot?.bay??body,f,s,.005,h))
    add(roofDepth(f,.005,h))
    if(body.fixed)fixedContacts(body,f,s,.005,h,add)
  }
  add(againstWheel(f,s,wheels,f.slot?.026:.008,h))
  add(shellContact(f,s,plane,.008,h))
  return normals
}
function mobility(constraints,x,y,z){
  let i=x,j=y,k=z
  for(let t=0;t<2;t++)for(const [a,b,c] of constraints){
    const d=min(0,a*i+b*j+c*k)
    i-=a*d;j-=b*d;k-=c*d
  }
  const gain=i*x+j*y+k*z
  return {i,j,k,gain:max(0,gain)}
}

function settle(q,wheels){
  const {a,b}=q,A=a.f,B=b.f
  if(a.flex||b.flex||a.mount||b.mount)return
  // A newly separated pair has no sustained contact yet. Solve its
  // initial collision before searching for a way out of a loaded stack.
  if(min(a.car.steps-a.joint.step,b.car.steps-b.joint.step)<9)return
  const advance=(A.x-a.x-B.x+b.x)*q.x+(A.y-a.y-B.y+b.y)*q.y+(A.z-a.z-B.z+b.z)*q.z
  const depth=q.depth-advance
  if(depth<.00045)return
  const left=stops(a,wheels),right=stops(b,wheels)
  const cap=e=>max(0,.0075+(e.sweep??0)-hypot(e.f.x-e.x,e.f.y-e.y,e.f.z-e.z))
  const lo=cap(a),hi=cap(b)
  if(lo+hi<.00004)return
  let best=Infinity,first,second,d
  function axis(x,y,z,amount){
    if(amount>best*2)return
    const u=mobility(left,x,y,z),v=mobility(right,-x,-y,-z)
    const speed=u.gain+v.gain
    if(speed<.05||amount>=best*speed)return
    best=amount/speed;first=u;second=v;d=amount
  }
  axis(q.x,q.y,q.z,depth)
  if(best>depth*.91&&depth>.002){
    let slot=0
    for(let side=0;side<2;side++){
      const p=side?b:a,r=side?a:b
      for(const n of (r.axes??=axes(r.f))){
        const f=p.f,d=-n.x*r.f.x-n.y*r.f.y-n.z*r.f.z-n.h-.0015
        const dist=q.values?-(f.x*n.x+f.y*n.y+f.z*n.z+d+q.values[slot++]):
          -gap(f,f.shape,n.x,n.y,n.z,d)
        if(dist<=0)return
        axis(side?-n.x:n.x,side?-n.y:n.y,side?-n.z:n.z,dist)
      }
    }
  }
  if(!first)return
  const u=first.gain,v=second.gain,inv=A.im*u+B.im*v
  const p=u>1e-5?min(lo,max(d*A.im/inv,(d-hi*v)/u)):0
  shift(a,first.i,first.j,first.k,p)
  if(v>1e-5)shift(b,second.i,second.j,second.k,min(hi,(d-u*p)/v))
}

// New groups retain their own inertia after a seam breaks. Do not also
// collide the display poses of their constituent cells as extra bodies.
// The 26 support directions of each rigid part rotate only on the next
// integration step. Retain both sets of projections for this contact pass.
// Recompute the actual signed gaps after each slide. The scratch arrays
// never leave islandContacts, or belong to the returned vehicle state.
const pairExtents=[]
export function islandContacts(cars,env,dt){
  let used=0
  const api=fragmentAPI()
  if(api!==lastApi){batch=api&&contactBatch(api);lastApi=api}
  batch?.begin()
  const list=[]
  for(const car of cars){
    let plane
    for(const joint of car.joints){
      if(!joint.failed||joint.spec.material==='laminate')continue
      const add=f=>{
        if(!f?.shape||f.held||!f.im)return
        plane??=worldPlanes(env.walls,car.nearby)
        const e=entry(f,car,joint,dt,plane)
        if(f.born===car.steps-1)e.left=0
        e.low=max(0,e.y0-env.height(f.x,-f.z)-.002)
        list.push(e)
      }
      if(joint.cohesion){
        for(const f of joint.cohesion.bodies)add(f)
      }else{
        if(joint.body)add(joint.body)
        if(joint.pieces)for(const f of joint.pieces)add(f)
      }
    }
  }
  for(const car of cars)if(car.foil&&(list.length||car.debris?.items.length)){
    for(const g of car.foil.spans)list.push(panel(g,car,dt,env))
  }
  if(!list.length&&!cars.some(c=>c.debris?.items.length))return
  const wheels=env.wheels??cars.flatMap(car=>wheelShapes(car,true))
  mounted(cars,dt,list,wheels)
  if(!list.length)return
  list.sort((a,b)=>a.x0-b.x0)
  const pairs=[],skin=.014,pad=.0015
  for(let i=0;i<list.length;i++){
    const a=list[i]
    for(let j=i+1;j<list.length;j++){
      const b=list[j]
      if(b.x0>a.x1+skin)break
      const margin=(a.flex||b.flex)?skin:pad
      if(b.x0>a.x1+margin)continue
      if((a.flex||a.mount)&&(b.flex||b.mount))continue
      if(b.y0>a.y1+margin||b.y1<a.y0-margin||b.z0>a.z1+margin||b.z1<a.z0-margin||
         a.f.rest&&b.f.rest)continue
      const values=a.index&&b.index&&!a.mount&&!b.mount&&
        min(a.car.steps-a.joint.step,b.car.steps-b.joint.step)>=9?
        (pairExtents[used]??=new Float64Array(52)):null
      const q=a.ptr&&b.ptr&&margin===pad?batch.pair(a,b,values,margin):islandPair(a,b,margin,values)
      if(q){
        if(values)used++
        // The node surface is displaced before the rigid assemblies are
        // solved. Include one incoming step of normal travel in the clearance.
        if(b.flex&&!a.mount)a.left=max(a.left,.01+a.sweep)
        if(a.flex&&!b.mount)b.left=max(b.left,.01+b.sweep)
        pairs.push(q)
      }
    }
  }
  if(!pairs.length)return scatter(cars,list,env,wheels,dt,axes,batch?.clip)
  for(const q of pairs)impulse(q,dt)
  for(const q of pairs)separate(q)
  for(let k=pairs.length-1;k>=0;k--)separate(pairs[k])
  for(const e of list)if(e.moved)constrain(e,wheels,env.height)
  for(let n=0;n<3;n++){
    for(let i=0;i<pairs.length;i++)settle(pairs[n&1?i:pairs.length-i-1],wheels)
  }
  for(const e of list)if(e.stops&&e.moved)constrain(e,wheels,env.height)
  scatter(cars,list,env,wheels,dt,axes,batch?.clip)
  for(const car of cars)for(const j of car.joints){
    if(j.cohesion)j.cohesion.draw()
    else if(j.body&&j.pieces)for(const f of j.pieces)if(f.held){
      const {r,x,y,z}=j.body,[a,b,c]=f.local
      f.x=x+r[0]*a+r[1]*b+r[2]*c
      f.y=y+r[3]*a+r[4]*b+r[5]*c
      f.z=z+r[6]*a+r[7]*b+r[8]*c
    }
  }
}
