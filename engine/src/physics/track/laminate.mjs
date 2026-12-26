// SPDX-License-Identifier: MIT
// PVB retains the two glass plies. A crack front advances away from the
// loaded cowl, splitting into thinner, shorter branches. Bind the exposed
// fracture edges to barycentric points of the original curved pane. No
// camera-facing decals, world-space sprites or collision-sized flat planes.
import * as T from 'three'
const {sin,cos,min,max,floor,abs,hypot,PI}=Math

// Parameterise the screen along the rake of the glass. A bin may cover
// both surfaces, so keep the first intersection from outside the vehicle.
function surface(cells,spec){
  const [w,h,d]=spec.size,L=hypot(h,d)
  const c=h/L,s=d/L
  const row=v=>floor((v/L+.5)*24),col=x=>floor((x/w+.5)*32)
  const at=p=>p[1]*c+p[2]*s
  const bins=new Map()
  for(const [id,cell] of cells.entries()){
    for(const {a,b,c:p} of cell.faces){
      const y=at(a),b0=at(b),p0=at(p)
      const u=b[0]-a[0],v=b0-y,m=p[0]-a[0],n=p0-y,k=u*n-m*v
      if(abs(k)<1e-11)continue
      const f={id,a,b,p,y,u,v,m,n,k}
      const x0=col(min(a[0],b[0],p[0])),x1=col(max(a[0],b[0],p[0]))
      const y0=row(min(y,b0,p0)),y1=row(max(y,b0,p0))
      for(let j=y0;j<=y1;j++)for(let i=x0;i<=x1;i++){
        const z=i+64*j
        if(!bins.has(z))bins.set(z,[])
        bins.get(z).push(f)
      }
    }
  }
  function map(x,y){
    let best=-Infinity,hit
    const bucket=bins.get(col(x)+row(y)*64)
    if(!bucket)return
    for(const f of bucket){
      const {a,b,p,id}=f,t=x-a[0],q=y-f.y
      const l=(t*f.n-q*f.m)/f.k,r=(q*f.u-t*f.v)/f.k
      if(l<-.000001||r<-.000001||l+r>1.000001)continue
      const Y=a[1]+l*(b[1]-a[1])+r*(p[1]-a[1]),Z=a[2]+l*(b[2]-a[2])+r*(p[2]-a[2])
      const depth=Y*s-Z*c
      if(depth<=best)continue
      best=depth
      const o=spec.cells[id].center
      hit={id,x:x-o[0],y:Y-o[1]+.0011*s,z:Z-o[2]-.0011*c}
    }
    return hit
  }
  return {map,L,w}
}

// Yield between complete segments. Recursive rays keep their own
// travel and RNG order, independent of how often the display updates.
function* spread(pane,state){
  const {map,L,w}=pane
  let seed=91273^Math.round(state.focus*1000)
  const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
  const segments=[]
  function* ray(x,y,dir,len,width,start,order){
    const ds=min(.018,L*.022)
    let angle=dir,travel=0
    while(travel<len){
      const h=min(ds*(.51+.92*rand()),len-travel)
      if(h<.00001)break
      angle+=.28*(dir-angle)+.41*(rand()-.5)
      const a=cos(angle),b=sin(angle)
      const x1=x+a*h,y1=y+b*h
      const r=width*(.43+.79*rand())*(1-.69*travel/len)
      const v=[map(x-b*r,y+a*r),map(x+b*r,y-a*r),
        map(x1-b*r,y1+a*r),map(x1+b*r,y1-a*r)]
      if(!v.every(Boolean))break
      segments.push({v,at:start+travel,light:(order?.47:.7)*(.5+rand()*.58)})
      if(segments.length%72===0)yield
      if(order<2&&travel>len*.15&&rand()<(order?.064:.13)){
        const delta=(rand()<.5?-1:1)*(.37+rand()*.78)
        yield* ray(x,y,angle+delta,(len-travel)*(.17+rand()*.48),width*.63,start+travel,order+1)
      }
      x=x1;y=y1;travel+=h
    }
  }
  const x=state.focus,y=-.342*L
  for(let i=0;i<14;i++){
    const angle=(i+.66*rand())*2*PI/14
    yield* ray(x,y,angle,L*(.24+.91*rand()),.00078+.00093*rand(),.016*rand(),0)
  }
  // Short secondary cracks start at clips along the stressed lower edge.
  for(let i=0;i<5;i++){
    const x1=max(-.36*w,min(.36*w,x+(rand()-.5)*w*.85))
    yield* ray(x1,-.409*L,.36+rand()*2.28,L*(.13+.4*rand()),.00089,.073+abs(x1-x)*.47,0)
  }
  return segments.sort((a,b)=>a.at-b.at)
}

export function crackEdges(group,cells,spec){
  // Build the curved pane index and compile the translucent material
  // during loading. The impact still supplies the actual origin, seed
  // and crack propagation. Replays reuse the same branch geometry.
  const pane=surface(cells,spec)
  const mat=new T.MeshBasicMaterial({vertexColors:true,transparent:true,opacity:.86,
    depthWrite:false,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1})
  const mesh=new T.Mesh(new T.BufferGeometry(),mat)
  mesh.name='laminated edge'
  mesh.frustumCulled=false
  mesh.renderOrder=3
  mesh.visible=false
  mesh.geometry.setAttribute('position',new T.Float32BufferAttribute([0,0,0],3))
  mesh.geometry.setAttribute('color',new T.Float32BufferAttribute([1,1,1],3))
  mesh.geometry.setDrawRange(0,0)
  group.add(mesh)
  let origin,branches,points,pending
  function prepare(state,immediate=false){
    if(state.focus===origin&&branches)return
    if(!pending||pending.focus!==state.focus)pending={focus:state.focus,job:spread(pane,state)}
    let result=pending.job.next()
    if(immediate)while(!result.done)result=pending.job.next()
    if(!result.done)return
    pending=null
    origin=state.focus
    const runs=branches=result.value
    const g=new T.BufferGeometry(),colours=new Float32Array(runs.length*12)
    const indices=runs.length*4<65535?new Uint16Array(runs.length*6):new Uint32Array(runs.length*6)
    points=new T.BufferAttribute(new Float32Array(runs.length*12),3)
    points.setUsage(T.DynamicDrawUsage)
    for(let i=0,b=0,c=0;i<runs.length;i++){
      const k=4*i,q=runs[i].light
      indices[b++]=k;indices[b++]=k+1;indices[b++]=k+2
      indices[b++]=k+1;indices[b++]=k+3;indices[b++]=k+2
      for(let j=0;j<4;j++){
        const t=j%2?q*.35:q
        colours[c++]=t*.79;colours[c++]=t*.93;colours[c++]=t
      }
    }
    g.setIndex(new T.BufferAttribute(indices,1))
    g.setAttribute('position',points)
    g.setAttribute('color',new T.BufferAttribute(colours,3))
    mesh.geometry.dispose()
    mesh.geometry=g
  }
  function display(bodies,state){
    mesh.visible=!!state
    if(!state)return
    // A seek, single-step, or synchronous capture may have no lead.
    // Always finish the exact pattern before its first visible frame.
    prepare(state,true)
    let k=0
    for(const {at,v} of branches){
      if(at>state.front)break
      for(const p of v){
        const q=bodies[p.id],m=q.r
        points.setXYZ(k++,q.x+m[0]*p.x+m[1]*p.y+m[2]*p.z,
          q.y+m[3]*p.x+m[4]*p.y+m[5]*p.z,
          q.z+m[6]*p.x+m[7]*p.y+m[8]*p.z)
      }
    }
    mesh.geometry.setDrawRange(0,k/4*6)
    points.clearUpdateRanges()
    if(k){
      points.addUpdateRange(0,k*3)
      points.needsUpdate=true
    }
  }
  display.prepare=prepare
  return display
}
