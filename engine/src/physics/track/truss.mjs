// SPDX-License-Identifier: MIT
import {su7Back,su7Front,su7Height,lidGrid} from './fold.mjs'
import {cooler,coolerBox} from './cooler.mjs'
// Optional local WebAssembly backend. A profile owns the node/beam layout,
// the backend owns its integrated state. No global vehicle or clock.
const {min,max,abs,hypot,sqrt}=Math
let backend,contactAPI
export function useTruss(module){
  if(module && (!(module instanceof WebAssembly.Module)||new WebAssembly.Instance(module).exports.abi?.()!==1))
    throw Error('空间梁求解器版本不匹配')
  backend=module;cloth=null;contactAPI=null
}
export function fragmentAPI(){
  if(backend&&contactAPI==null){
    const api=new WebAssembly.Instance(backend).exports
    contactAPI=api.fragmentPair&&api.fragmentPose?api:false
  }
  return contactAPI||null
}
export function createTruss(structure){
  return backend?new Truss(structure,backend):null
}

const stride=12
const linkLength=(a,b)=>hypot(a.x-b.x,a.y-b.y,a.s-b.s)
// Off-axis load paths from rails to neighbours and from the upper panel
// to the lower crash box. Diagonal braces can shear off independently.
function braces(z,p){
  const {rails}=z
  function link(a,b,ratio){
    const k=p.mass*ratio*z.material.shear
    const length=linkLength(a,b)
    if(length<.012)return
    z.beams.push({a,b,k,c:.23*sqrt(k*z.mass),yieldAt:.049*length,fracture:.39*length,
      stroke:0,peak:0,set:0,strain:0,broken:false,brace:true})
  }
  for(let i=0;i<rails.length;i++){
    const {grid,reach}=rails[i]
    if(!reach)continue
    for(let r=0;r<2;r++){
      for(const j of [i-1,i+1]){
        if(!rails[j]?.reach)continue
        link(grid[r][0],rails[j].grid[r][1],z.side?63:96)
      }
      link(grid[r][0],grid[1-r][1],z.side?85:121)
    }
  }
}

// A thin sheet supported by a stiff rear hem and two lighter front tabs.
// Coordinates are sampled from the uncrashed SU7 skin. The trailing edge
// follows the cowl. The leading seam is driven by the upper crash boxes.
// Longitudinal overhang decreases toward the wings.
const cols=15,rows=11
const clamp01=t=>min(1,max(0,t))
function makeLid(z,put,add,api,ids,deck){
  const nodes=[],beams=[]
  const width=deck?.width??.835
  const minS=deck?()=>deck.back:su7Back
  const maxS=deck?x=>deck.front-deck.sweep*(x/width)**2:su7Front
  const mass=deck?deck.kg/(cols*rows):.118
  function tie(a,b,k,elastic,soft=false){
    const l=linkLength(a,b)
    const b0={a,b,k,c:(soft?.106:.143)*sqrt(mass*k),yieldAt:elastic*l,
      peak:0,set:0,strain:0,broken:false}
    add(b0,6,b0.yieldAt,0,0,0,soft?.43:.14)
    beams.push(b0)
  }
  for(let i=0;i<rows;i++){
    const u=i/(rows-1)
    for(let j=0;j<cols;j++){
      const r=j/(cols-1)*2-1,x=width*r
      const s=minS(x)+(maxS(x)-minS(x))*u
      const h=clamp01((s-1.08)/1.21)
      const y=deck?deck.heights[i*cols+j]:su7Height(x,h,r)
      const n={x,y,s,dx:0,dy:0,ds:0,heat:0}
      const id=nodes.length
      nodes.push(n)
      const front=i===rows-1,hinge=i===0
      const seam=i===1||i===rows-2
      const support=front?62300:hinge?78900:seam?970:54
      const uid=put(n,mass,6,0,0,1.26,support,.82*sqrt(support*mass),u)
      if(!hinge){
        const v=clamp01(.5+.5*x/z.span)*(z.count-1)
        const m=min(z.count-2,Math.floor(v))
        const reach=deck?clamp01((u-.18)/.84):clamp01((s-1.33)/.97)
        for(const k of [m,m+1]){
          const rail=z.rails[k],w=1-abs(k-v)
          const key=ids.get(rail.grid[1][0])
          if(api.mount(uid,key,w*(front?reach:reach*u))<0)throw Error('前盖接点无效')
        }
      }
      if(j)tie(n,nodes[id-1],hinge||front?73500:50500,.082)
      if(i)tie(n,nodes[id-cols],72600,.081)
      if(i&&j)tie(n,nodes[id-cols-1],26000,.102)
      if(i&&j<cols-1)tie(n,nodes[id-cols+1],26000,.102)
      const rib=(step,k,yieldAt)=>{
        const a=ids.get(nodes[id-step*2]),b=ids.get(nodes[id-step])
        if(api.rib(a,b,uid,k,.33*sqrt(k*mass),yieldAt)<0)throw Error('盖板折边无效')
      }
      if(i>1){
        const stamped=i===6+Math.round(1.16*r*r)||i===9-Math.round(abs(r)*.69)
        rib(cols,stamped?21300:52300,stamped?.017:.035)
      }
      if(j>1){
        const edge=(j===3||j===cols-2)
        rib(1,edge?18200:33800,edge?.016:.027)
      }
      // Bending compliance between second neighbours. The embossed ribs
      // support the sides more strongly than the unreinforced bay.
      if(i>1)tie(n,nodes[id-2*cols],j===2||j===cols-3?14000:6230,.024,true)
      if(j>1)tie(n,nodes[id-2],seam?8700:4870,.023,true)
    }
  }
  return lidGrid(nodes,beams,cols,rows,width,minS,maxS)
}

class Truss {
  constructor(structure,module){
    const {frame,zones}=structure,shell=frame.shell,p=frame.spec
    this.structure=structure
    this.api=new WebAssembly.Instance(module).exports
    const api=this.api
    api.__wasm_call_ctors()
    const points=this.points=[],members=this.members=[]
    const ids=new Map()
    function put(n,m,group,axis,dir,limit,k,c,radius=0,anchor=-1){
      const j=api.point(n.x,n.y,n.s,m,group,axis,dir,limit,k,c,radius,anchor)
      if(j!==points.length)throw Error('节点数量或质量超出范围')
      ids.set(n,j)
      points.push(n)
      return j
    }
    const add=(b,group,yieldAt,stroke,fracture,hard,plastic)=>{
      const strength=fracture? b.k*max(yieldAt*2.75,fracture*(group<2?.81:.57)):1e17
      const j=api.member(ids.get(b.a),ids.get(b.b),b.k,b.c,yieldAt,stroke,fracture,hard,strength,plastic,group)
      if(j!==members.length)throw Error('杆件长度或参数无效 '+members.length)
      members.push(b)
    }
    for(const n of frame.nodes)
      put(n,frame.nodeMass,0,0,0,frame.bound,p.mass*(n.y===frame.floor?106:58),p.mass*.92)
    for(const n of shell.nodes)
      put(n,n.m,1,0,0,min(.34,p.base*.135),n.k,n.c,0,ids.get(n.anchor))
    for(const b of frame.beams)add(b,0,b.elastic*b.length,0,isFinite(b.limit)?b.length*b.limit:0,0,.09)
    for(const b of shell.beams)add(b,1,b.elastic*b.rest,0,isFinite(b.limit)?b.limit*b.rest:0,0,.11)
    this.core=points.length
    this.patches=[]
    for(const [index,z] of zones.entries()){
      z.spatial=true
      braces(z,p)
      const group=index+2,axis=z.side?1:3
      const k=z.mass*(z.side?63800:58200)
      const limit=min(z.depth*.132,p.width*.24)
      for(const q of z.rails){
        for(let r=0;r<2;r++)for(let i=0;i<3;i++){
          const n=q.grid[r][i]
          n.cross=0;n.lift=0
          const point=put(n,n.fixed?0:z.mass,group,axis,-z.dir,z.limit+.035,
            k,.77*sqrt(z.mass*k),limit)
          if(!n.fixed){
            this.patches.push({z,q,n,row:r,end:i===0,at:point*stride,axis:axis-1})
            continue
          }
          const {start,u,t,r:w}=frame.bind(n.x,n.y,n.s,{})
          for(let j=0;j<8;j++){
            const id=start+(j&3)+(j&4?frame.levels*2:0)
            const weight=(j&4?u:1-u)*(j&2?t:1-t)*(j&1?w:1-w)
            if(weight>0&&api.mount(point,id,weight)<0)throw Error('车架连接点无效')
          }
        }
      }
      for(const b of z.beams){
        if(b.stroke&&!z.side){
          b.k*=p.construction==='composite'?.82:.71
          b.c*=.83
        }
        // The outer carbon flank is a thin fairing. It can fail in
        // front of the stiffer load paths around the survival cell.
        if(z.side&&p.construction==='composite'&&b.stroke&&b===b.line.outer){
          b.k*=.76
          b.c*=.87
          b.yieldAt*=.82
        }
        add(b,group,b.yieldAt,b.stroke,b.fracture,z.material.packing*2.4,b.stroke?.055:b.brace?.17:.12)
      }
    }
    this.frontAt=points.length
    const bounds=coolerBox(p,structure.fascia?'su7':p.id)
    if(bounds)structure.cooler=cooler(zones[0],bounds,put,add,api,ids)
    this.plateAt=points.length
    if(structure.fascia||p.deck){
      structure.lid=makeLid(zones[0],put,add,api,ids,p.deck)
      if(structure.fascia)structure.fascia.lid=structure.lid
    }
    const buf=api.memory.buffer
    this.data=new Float32Array(buf,api.data(),points.length*stride)
    this.readings=new Float32Array(buf,api.states(),members.length*4)
    this.work=new Float32Array(buf,api.work(),8)
    this.partitions=[frame,shell,...zones]
    this.ticks=0
    if(structure.cooler)this.partitions.push(structure.cooler)
    if(structure.lid)this.partitions.push(structure.lid)
    this.driven=false
    this.frameOnly=!!api.advanceCore
  }
  begin(unloaded=false){
    const {data,points,core,structure:s}=this
    const {frame,zones}=s
    // Keep ticking while a loaded panel is unloading or a wheel pickup
    // is moving. Fully inactive cars do no WebAssembly work.
    const contact=zones.some(z=>z.awake)
    if(unloaded&&this.api.advanceCore)this.frameOnly=true
    else if(contact)this.frameOnly=false
    this.driven=frame.pending>0||contact
    for(let i=0;i<core;i++){
      const n=points[i],j=stride*i
      data[j+6]=n.tx;data[j+7]=n.ty;data[j+8]=n.ts
      n.tx=n.ty=n.ts=0
    }
    frame.fx=frame.fy=frame.fs=0
    if(frame.pending)frame.pending--
    if(!this.driven||this.frameOnly)return
    for(const z of zones)for(const n of z.nodes)n.force=0
  }
  step(h,left){
    if(!this.driven)return
    if(this.frameOnly){
      this.api.advanceCore(h)
      this.ticks++
      return
    }
    const {data:d,structure:s}=this
    // A plastic bend leaves the crossmember under preload. Its ends
    // must still react against the rails while another part is awake.
    // Dropping this term at zone sleep repeatedly re-excites a parked car.
    if(s.member){
      for(const n of s.zones[0].nodes)n.force=0
      if(s.member.solve(s,h))s.zones[0].racking=true
    }
    for(const {z,q,n,at:j,end,axis} of this.patches){
      const k=j+axis
      d[k]=-z.dir*n.q
      d[k+3]=-z.dir*n.v
      d[k+6]=-z.dir*n.force
      if(!end)continue
      if(q.wall){
        // Advance the obstacle through this substep in the local frame.
        const shear=d[j+2-axis]*(z.side?q.rs:q.rx)
        d[j+9]=q.need-(left*h*q.impact+shear)/q.incidence
        d[j+10]=q.impact/q.incidence
      }else d[j+9]=-1e3
    }
    this.api.advance(h)
    this.ticks++
    for(const {z,q,n,row,at:j,axis} of this.patches){
      n.q=-z.dir*d[j+axis];n.v=-z.dir*d[j+axis+3]
      n.lift=d[j+1];n.cross=d[j+2-axis]
      if(q.wall&&d[j+11]>0){
        const impulse=d[j+11]/q.incidence
        q.impulse+=impulse
        if(row)q.highImpulse+=impulse
      }
    }
  }
  sync(){
    if(!this.driven)return
    const {readings:r,work,structure:s,points,core,data:d}=this
    const f=s.frame
    let dirty=false,flex=0,k=0
    for(const [id,part] of this.partitions.entries()){
      if(this.frameOnly&&id>=2)break
      const group=part.group??(part===s.lid?6:id)
      const book=id<2?part:s
      for(const b of part.beams){
        b.set=r[k];b.strain=r[k+1]
        if(r[k+2]&&!b.peak){
          book.yielded++
          if(book!==part&&part.yielded!==undefined)part.yielded++
        }
        b.peak=r[k+2]
        if(r[k+3]&&!b.broken){
          b.broken=true;book.broken++
          if(book!==part&&part.broken!==undefined)part.broken++
        }
        k+=4
      }
      if(id<2)part.work=work[id]
      else{
        s.plasticWork+=work[group]-(part.work??0)
        part.work=work[group]
        if(id<6&&!part.awake&&(part.racking||part.nodes.some(n=>abs(n.v)>.003)))part.awake=4
      }
    }
    for(let i=0;i<core;i++){
      const n=points[i],j=i*stride
      if(abs(n.dx-d[j])+abs(n.dy-d[j+1])+abs(n.ds-d[j+2])>.00028)dirty=true
      n.dx=d[j];n.dy=d[j+1];n.ds=d[j+2]
      n.vx=d[j+3];n.vy=d[j+4];n.vs=d[j+5]
      if(i<f.nodes.length)flex=max(flex,n.dx*n.dx+n.dy*n.dy+n.ds*n.ds)
      if(abs(n.vx)+abs(n.vy)+abs(n.vs)>.006)f.pending=max(f.pending,4)
    }
    const lid=s.lid
    if(!this.frameOnly){
      for(let i=this.frontAt;i<points.length;i++){
        const n=points[i],j=i*stride
        if(abs(n.dx-d[j])+abs(n.dy-d[j+1])+abs(n.ds-d[j+2])>.00019)dirty=true
        n.dx=d[j];n.dy=d[j+1];n.ds=d[j+2]
        if(abs(d[j+3])+abs(d[j+4])+abs(d[j+5])>.009)f.pending=max(f.pending,4)
      }
      if(lid)for(const b of lid.beams){
        const scar=clamp01(b.peak/(b.yieldAt*5))
        b.a.heat=max(b.a.heat,scar);b.b.heat=max(b.b.heat,scar)
      }
    }
    f.flex=sqrt(flex)
    f.peak=max(f.peak,f.flex)
    if(f.shell.resolve()||dirty)s.changed=true
  }
}

// Each vehicle owns its integrating truss. Only the display projection
// uses this interchangeable scratch buffer. A growth cannot invalidate
// any views of a live truss or change the order of physical updates.
let cloth
// Each run of 64 welded edges references a short list of vertex pages.
// Cache this immutable topology once per binding, never per pose. The
// solver uses it only to skip runs with no possible change to the band.
const runsByEdges=new WeakMap(),runsByFaces=new WeakMap()
export function surfaceRuns(edges,n){
  let runs=runsByEdges.get(edges)
  if(runs)return runs
  const m=edges.length/3,count=Math.ceil(m/64),ids=new Array(count+1)
  const seen=new Uint32Array(Math.ceil(n/64))
  for(let i=0;i<count;i++){
    const end=3*min(m,(i+1)*64)
    ids[i]=ids.length
    for(let j=3*i*64;j<end;j+=3){
      const a=edges[j]>>>6,b=edges[j+1]>>>6
      if(seen[a]!==i+1){seen[a]=i+1;ids.push(a)}
      if(seen[b]!==i+1){seen[b]=i+1;ids.push(b)}
    }
  }
  ids[count]=ids.length
  runs=new Uint32Array(ids)
  runsByEdges.set(edges,runs)
  return runs
}
// Three 96-index wall blocks occupy the same span as two 144-index
// fitting blocks. Keep the page IDs relative to this second table.
function faceRuns(tri,n){
  let runs=runsByFaces.get(tri)
  if(runs)return runs
  const count=Math.ceil(tri.length/288),ids=new Array(count+1)
  const seen=new Uint32Array(Math.ceil(n/64))
  for(let i=0;i<count;i++){
    const end=min(tri.length,(i+1)*288)
    ids[i]=ids.length
    for(let j=i*288;j<end;j++){
      const a=tri[j]>>>6
      if(seen[a]!==i+1){seen[a]=i+1;ids.push(a)}
    }
  }
  ids[count]=ids.length
  runs=new Uint32Array(ids)
  runsByFaces.set(tri,runs)
  return runs
}
export function hasPanelNormals(){return !!cloth?.panelNormals}

// Pack the body-local support planes once per pose. Every exterior
// panel sees the same immutable contact set. Flaps have different
// origins, so they still pass their own material planes.
export function contactWords(pieces){
  if(!backend||!pieces?.length)return
  let size=0
  for(const q of pieces)size+=7+4*q.planes.length
  const u=new Uint32Array(size),f=new Float32Array(u.buffer)
  let j=0
  for(const q of pieces){
    u[j++]=q.planes.length
    f[j++]=q.x0;f[j++]=q.y0;f[j++]=q.z0
    f[j++]=q.x1;f[j++]=q.y1;f[j++]=q.z1
    for(const v of q.planes){
      f[j++]=v.a;f[j++]=v.b;f[j++]=v.c;f[j++]=v.h
    }
  }
  return u
}

export function membrane(p,mesh,plane,tyres,loaded,origin,pieces,normals,restore,words,quick=false){
  if(!backend)return false
  if(!cloth)cloth=new WebAssembly.Instance(backend).exports
  if(!cloth.surface)return false
  const {memory}=cloth,base=cloth.scratch()
  const n=p.length/3,m=mesh.ply.length/3,count=mesh.index.length
  const x0=origin?.x??0,y0=origin?.y??0,z0=origin?.z??0
  if(origin)tyres=tyres.filter(w=>abs(w.x-x0)<=1.34&&abs(w.y-y0)<=1.34&&abs(w.z-z0)<=1.34)
  const nw=tyres?.length||0,{faces,solids}=plane
  const near=wall=>!origin||wall.gap+wall.a*x0+wall.b*y0+wall.c*z0<1.5
  let blocks=0,blockWords=0,tyreWords=0
  for(let i=0;i<plane.count;i++)if(near(faces[i])){blocks++;blockWords+=17}
  for(let i=0;i<nw;i++)tyreWords+=10+(origin?count:mesh.arch[i].length)
  for(let i=plane.count;i<faces.length;i+=4){blocks++;blockWords+=21}
  if(solids)for(const s of solids){blocks++;blockWords+=1+4*(s.edges.length+2)}
  const cells=pieces?.length??0
  if(cells&&!cloth.surfaceContacts)return false
  words??=contactWords(pieces)
  const cellWords=words?.length??0
  const runs=cloth.surfaceRuns&&m>=128&&(cells||origin||loaded)?surfaceRuns(mesh.ply,n):null
  const pages=runs&&count?faceRuns(mesh.index,n):null
  const size=base+4*(8*n+6*m+(mesh.allFaces?.length??count)+4+tyreWords+blockWords+cellWords+
    (runs?.length??0)+(pages?.length??0))
  if(size>memory.buffer.byteLength){
    try{memory.grow(Math.ceil((size-memory.buffer.byteLength)/65536))}
    catch(e){if(e instanceof RangeError)return false;throw e}
  }
  const f=new Float32Array(memory.buffer,base),u=new Uint32Array(memory.buffer,base)
  f.set(p);f.set(mesh.contacts,n*3)
  u.set(mesh.next,6*n)
  const packed=mesh.ply instanceof Uint32Array
  if(packed){
    u.set(mesh.ply,7*n)
    // A cached solver can precede the JS bundle. Only convert the two
    // endpoint words, retaining every length bit in the third word.
    if(!cloth.surfacePairs)for(let k=7*n;k<7*n+3*m;k+=3){
      f[k]=u[k];f[k+1]=u[k+1]
    }
  }else f.set(mesh.ply,7*n)
  u.set(mesh.index,7*n+3*m)
  let j=7*n+3*m+count
  function face(a,b,c,gap){
    f[j++]=a;f[j++]=b;f[j++]=c;f[j++]=.002-gap-a*x0-b*y0-c*z0
  }
  const {i:a,j:b,k:c,y}=plane
  face(a,b,c,y)
  for(let i=0;i<nw;i++){
    const w=tyres[i],list=origin?mesh.index:mesh.arch[i]
    f[j++]=w.x-x0;f[j++]=w.y-y0;f[j++]=w.z-z0
    f[j++]=w.a;f[j++]=w.b;f[j++]=w.c
    f[j++]=w.half+.002;f[j++]=w.radius+.003
    f[j++]=origin&&Number.isFinite(w.bed)?w.bed-y0-.00045:-Infinity
    u[j++]=list.length
    u.set(list,j);j+=list.length
  }
  for(let i=0;i<plane.count;i++){
    const s=faces[i]
    if(!near(s))continue
    u[j++]=4
    face(s.a,s.b,s.c,s.gap)
    face(s.i,s.j,s.k,s.off-s.half)
    face(-s.i,-s.j,-s.k,-s.off-s.half)
    face(a,b,c,y-s.wall.top)
  }
  for(let i=plane.count;i<faces.length;i+=4){
    u[j++]=5
    for(let h=i;h<i+4;h++){
      const s=faces[h]
      face(s.a,s.b,s.c,s.gap)
    }
    face(a,b,c,y-faces[i].wall.top)
  }
  if(solids)for(const s of solids){
    u[j++]=s.edges.length+2
    for(const e of s.edges)face(e.a,e.b,e.c,e.gap)
    face(-a,-b,-c,s.bottom-y)
    face(a,b,c,y-s.top)
  }
  // Detached laminates are small and can be pinched under a tyre.
  // Resolve them more tightly than large bodywork.
  const sweeps=origin?29:loaded?17:0
  if(words){u.set(words,j);j+=cellWords}
  if(runs)u.set(runs,j+n+3*m)
  if(pages)u.set(pages,j+n+3*m+runs.length)
  const surface=packed&&cloth.surfacePairs?cloth.surfacePairs:
    runs?cloth.surfaceRuns:cells?cloth.surfaceContacts:cloth.surface
  // Reduce elastic relaxation only. Even a short solve includes the
  // collision sweeps against fittings, tyres, the ground and walls.
  const iterations=cells?9:sweeps
  const passes=cells?5:origin?8:3
  const ok=surface(n,m,count,nw,blocks,tyreWords,blockWords,quick?min(3,iterations):iterations,quick?1:passes,
    cells,cellWords,cells?mesh.backing||0:0,runs?1:0)
  if(!ok)return false
  // Restore the rolled skin directly in solver memory so even the
  // largest bonded panel can use the existing WASM normal pass.
  const solved=f.subarray(0,n*3)
  if(restore)restore(solved)
  p.set(solved)
  // Older modules take the identical JS path via rebuildNormals.
  if(normals&&cloth.panelNormals){
    // The solver's scratch space now belongs to the normal pass.
    // Append any fitted material strips without copying the body again.
    if(mesh.allFaces)u.set(mesh.allFaces.subarray(count),7*n+3*m+count)
    cloth.panelNormals(n,m,mesh.allFaces?.length??count)
    normals.array.set(f.subarray(n*3,n*6))
    normals.needsUpdate=true
  }
  return true
}

// The optional span accelerator shares a module with the chassis but
// owns separate memory. Binding fixes the material topology, not the
// state. Node positions and weights still change between each sweep.
export function bindFoil(spans){
  if(!backend)return
  const api=new WebAssembly.Instance(backend).exports
  if(!api.foilSweep)return
  const start=(api.scratch()+7)&~7
  const match=api.foilShape
  const words=spans.reduce((sum,g)=>sum+8*(g.nodes.length+g.beams.length)+(match?3*g.nodes.length+4:0),0)
  const grow=start+8*words-api.memory.buffer.byteLength
  if(grow>0)api.memory.grow(Math.ceil(grow/65536))
  const data=new Float64Array(api.memory.buffer,start,words)
  let next=0
  for(const group of spans){
    const {nodes,beams,side}=group,offset=next
    const ids=new Map()
    for(let j=0;j<nodes.length;j++){
      ids.set(nodes[j],j)
      data[next+4]=nodes[j].inverse
      next+=8
    }
    const first=next
    for(const b of beams){
      data.set([ids.get(b.a),ids.get(b.b),b.length,b.rest,b.k,+b.hard,b.peak,b.strain],next)
      next+=8
    }
    const q=group.cluster
    if(match)for(const n of nodes){
      data[next++]=n.cx;data[next++]=n.cy;data[next++]=n.cz
    }
    const frame=next
    if(match){
      data[frame+3]=1
      next+=4
    }
    group.sweep=(pass,strength)=>{
      for(let j=0,i=offset;j<nodes.length;j++,i+=8){
        const n=nodes[j]
        data[i]=n.x;data[i+1]=n.y;data[i+2]=n.z;data[i+3]=n.weight
      }
      let error
      if(match){
        error=match(start+offset*8,nodes.length,beams.length,pass,+!side,strength)
        q.i=data[frame];q.j=data[frame+1];q.k=data[frame+2];q.r=data[frame+3]
      }else api.foilSweep(start+offset*8,nodes.length,beams.length,pass,+!side)
      for(let j=0,i=offset;j<nodes.length;j++,i+=8){
        const n=nodes[j]
        n.x=data[i];n.y=data[i+1];n.z=data[i+2]
      }
      if(!pass||pass===6)for(let j=0,i=first;j<beams.length;j++,i+=8){
        const b=beams[j]
        if(!pass){b.rest=data[i+3];b.peak=data[i+6]}
        else b.strain=data[i+7]
      }
      return match?error:q.match(strength)
    }
  }
}
