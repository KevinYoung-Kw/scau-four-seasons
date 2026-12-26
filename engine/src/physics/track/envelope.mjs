// SPDX-License-Identifier: MIT
// Common support plane for an entire hard part. Testing only 26 axial
// extrema misses a curved lens after it rotates. Testing individual points
// can put the ends of one triangle on opposite sides of a wall corner.
// Use the actual unique surface vertices in the local coordinates of each
// part, before and after the joint gives way.
const {min,max,abs}=Math
// Both the fixed-step solver and the renderer query the same material
// supports. Cache in part space only. A second car or replay can supply
// its own transform without changing the measured hull.
const patches=new WeakMap()
export function supports(cell){
  if(patches.has(cell))return patches.get(cell)
  const xyz=cell.cloud??cell.points.flat()
  const planes=[]
  for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++)for(let z=-1;z<=1;z++){
    if(!x&&!y&&!z)continue
    const s=1/Math.sqrt(x*x+y*y+z*z)
    let h=-Infinity
    for(let i=0;i<xyz.length;i+=3)h=max(h,x*xyz[i]+y*xyz[i+1]+z*xyz[i+2])
    planes.push({x:x*s,y:y*s,z:z*s,h:h*s})
  }
  patches.set(cell,planes)
  return planes
}

export function cloud(vertices,center){
  const seen=new Set(),out=[]
  for(const p of vertices){
    // Round for deduplication only. Maximum possible loss < 0.18 mm.
    const key=Math.round(p[0]*1e4)+','+Math.round(p[1]*1e4)+','+Math.round(p[2]*1e4)
    if(seen.has(key))continue
    seen.add(key)
    out.push(p[0]-center[0],p[1]-center[1],p[2]-center[2])
  }
  const xyz=Float64Array.from(out)
  prepare(xyz)
  return xyz
}

// A support query only needs the vertices that can win in its direction.
// Map the dominant component to one of six cube faces. Within a square
// the difference of two support values is affine. If a vertex loses to
// the centre winner at all four corners, it cannot win anywhere inside.
// Keep ties, in original order, and evaluate the exact unquantized dot.
// This index is immutable, shared between poses, and owned by the cloud.
const trees=new WeakMap()
// Shape construction is synchronous. Reuse one bounded staging buffer
// per worker, never a live hull or a transferable simulation array.
let workspace=new Uint32Array(0)
function prepare(xyz){
  const n=xyz.length/3
  if(n<80)return
  const side=n>2048?32:n>160?16:8
  const starts=new Uint32Array(6*side*side+1)
  const offsets=new Uint32Array(starts.length-1),all=new Uint32Array(n)
  let staged=workspace
  if(staged.length<offsets.length*4)staged=new Uint32Array(offsets.length*4)
  for(let i=0;i<n;i++)all[i]=i*3
  const pool=Array.from({length:Math.log2(side)+1},()=>new Uint32Array(n))
  let size=0
  function split(face,x,y,w,ids,count,depth){
    const a=face>>1,b=a===0?1:0,c=a===2?1:2
    const dir=face&1?-1:1,s=(2*x+w)/side-1,t=(2*y+w)/side-1,r=w/side
    let best=Infinity,j=0
    for(let k=0;k<count;k++){
      const i=ids[k]
      const d=dir*xyz[i+a]+s*xyz[i+b]+t*xyz[i+c]
      if(d<best){best=d;j=i}
    }
    const next=pool[depth]
    let m=0
    for(let k=0;k<count;k++){
      const i=ids[k],u=xyz[i+b]-xyz[j+b],v=xyz[i+c]-xyz[j+c]
      if(dir*(xyz[i+a]-xyz[j+a])+s*u+t*v<=r*(abs(u)+abs(v))+1e-10)next[m++]=i
    }
    if(w===1){
      const cell=(face*side+y)*side+x
      // The split visits cells in quadtree order. Stage their exact
      // candidate lists without allocating a typed array per leaf.
      offsets[cell]=size
      starts[cell+1]=m
      if(size+m>staged.length){
        const grown=new Uint32Array(max(size+m,staged.length*2))
        grown.set(staged)
        staged=grown
      }
      for(let i=0;i<m;i++)staged[size++]=next[i]
    }else{
      const h=w>>1
      split(face,x,y,h,next,m,depth+1)
      split(face,x+h,y,h,next,m,depth+1)
      split(face,x,y+h,h,next,m,depth+1)
      split(face,x+h,y+h,h,next,m,depth+1)
    }
  }
  for(let face=0;face<6;face++)split(face,0,0,side,all,n,0)
  const ids=new Uint32Array(size)
  for(let k=0,j=0;k<offsets.length;k++){
    const offset=offsets[k],count=starts[k+1]
    for(let i=0;i<count;i++)ids[j++]=staged[offset+i]
    starts[k+1]=j
  }
  if(staged.length<=262144)workspace=staged
  // Only the winning vertex is cached. Recompute the distance with
  // the current translation and plane offset on every call.
  const tree={xyz,starts,ids,side,box:[],memo:new Float64Array(4*128)}
  trees.set(xyz,tree)
  return tree
}

// Structured cloning preserves material samples, but the per-thread
// support index lives in a WeakMap. Populate it before the clock starts.
export function warmSupports(parts){
  for(const part of parts??[]){
    if(part.cloud&&!trees.has(part.cloud))prepare(part.cloud)
    for(const cell of part.cells??[]){
      if(cell.cloud&&!trees.has(cell.cloud))prepare(cell.cloud)
      if(cell.cloud||cell.points)supports(cell)
    }
  }
}

// Very flat panels can still have thousands of candidates in one
// direction bin. Bound runs of the original material vertices. The
// minimizing corner gives a lower bound in exactly the same arithmetic
// as a vertex dot product. Visit in source order, preserving every tie.
const stride=16
function blocks(ids,start,end,v){
  const box=new Float64Array(6*Math.ceil((end-start)/stride))
  for(let i=start,j=0;i<end;i+=stride,j+=6){
    const last=min(end,i+stride),a=ids[i]
    let x=v[a],y=v[a+1],z=v[a+2],u=x,w=y,t=z
    for(let k=i+1;k<last;k++){
      const q=ids[k]
      x=min(x,v[q]);y=min(y,v[q+1]);z=min(z,v[q+2])
      u=max(u,v[q]);w=max(w,v[q+1]);t=max(t,v[q+2])
    }
    box[j]=x;box[j+1]=y;box[j+2]=z
    box[j+3]=u;box[j+4]=w;box[j+5]=t
  }
  return box
}
function large(tree,cell,a,u,v,w,start,end){
  const {ids}=tree
  const box=tree.box[cell]??=blocks(ids,start,end,a)
  const x=u<0?3:0,y=v<0?4:1,z=w<0?5:2
  let best=Infinity,id=ids[start]
  for(let j=0,k=start;k<end;j+=6,k+=stride){
    if(u*box[j+x]+v*box[j+y]+w*box[j+z]>=best)continue
    const last=min(end,k+stride)
    for(let p=k;p<last;p++){
      const i=ids[p],d=u*a[i]+v*a[i+1]+w*a[i+2]
      if(d<best){best=d;id=i}
    }
  }
  return id
}

function support(tree,a,u,v,w){
  const {side}=tree
  const x=abs(u),y=abs(v),z=abs(w)
  let face,s,t,r
  if(x>=y&&x>=z){face=u<0?1:0;s=v;t=w;r=x}
  else if(y>=z){face=v<0?3:2;s=u;t=w;r=y}
  else{face=w<0?5:4;s=u;t=v;r=z}
  if(!r)return 0
  const k=.5*side/r
  const cell=(face*side+min(side-1,(t*k+side*.5)|0))*side+min(side-1,(s*k+side*.5)|0)
  const j=tree.starts[cell]
  if(j+1===tree.starts[cell+1])return tree.ids[j]
  return refine(tree,a,u,v,w,cell,j)
}
function refine(tree,a,u,v,w,cell,j){
  const {ids,memo}=tree,jump=(cell&127)*4
  const end=tree.starts[cell+1]
  let id=ids[j]
  if(memo[jump]===u&&memo[jump+1]===v&&memo[jump+2]===w)return memo[jump+3]
  if(end-j>=192)id=large(tree,cell,a,u,v,w,j,end)
  else{
    let best=u*a[id]+v*a[id+1]+w*a[id+2]
    while(++j<end){
      const i=ids[j],d=u*a[i]+v*a[i+1]+w*a[i+2]
      if(d<best){best=d;id=i}
    }
  }
  memo[jump]=u;memo[jump+1]=v;memo[jump+2]=w;memo[jump+3]=id
  return id
}

// For a rigid patch the local support depends on orientation only.
// Its centre can still move during the positional contact iterations.
export function rigidIndex(shape){
  const v=shape.cloud
  if(!shape.hub&&!shape.transient&&v?.length>=240)return trees.get(v)??prepare(v)
}
export function extent(tree,r,a,b,c){
  const u=r[0]*a+r[3]*b+r[6]*c,v=r[1]*a+r[4]*b+r[7]*c,w=r[2]*a+r[5]*b+r[8]*c
  const p=tree.xyz,i=support(tree,p,u,v,w)
  return u*p[i]+v*p[i+1]+w*p[i+2]
}

export function gap(p,shape,a,b,c,d,point){
  const r=p.r
  const u=r[0]*a+r[3]*b+r[6]*c,v=r[1]*a+r[4]*b+r[7]*c,w=r[2]*a+r[5]*b+r[8]*c
  const g=p.x*a+p.y*b+p.z*c+d
  if(g>0){
    const s=shape.size,box=g-.5*(abs(u)*s[0]+abs(v)*s[1]+abs(w)*s[2])
    if(box>0)return box
  }
  if(shape.hub){
    // The envelope of a spinning wheel is a set of coaxial rings.
    // Resolve the shoulder against the *corner*, even between spokes.
    const {hub:h,section}=shape
    const axial=h.a*u+h.b*v+h.c*w
    const dx=u-axial*h.a,dy=v-axial*h.b,dz=w-axial*h.c
    const len=Math.sqrt(dx*dx+dy*dy+dz*dz)
    let dist=Infinity,at=0,radius=0
    for(let n=0;n<section.length;n++){
      const k=section[n]
      const q=axial*k[0]-len*k[1]
      if(q<dist){dist=q;at=k[0];radius=k[1]}
    }
    if(point){
      const s=len>1e-9?radius/len:0
      const x=h.x+at*h.a-s*dx,y=h.y+at*h.b-s*dy,z=h.z+at*h.c-s*dz
      point.i=r[0]*x+r[1]*y+r[2]*z
      point.j=r[3]*x+r[4]*y+r[5]*z
      point.k=r[6]*x+r[7]*y+r[8]*z
    }
    return g+dist+h.x*u+h.y*v+h.z*w
  }
  const xyz=shape.cloud
  let value=Infinity,i=0
  if(xyz){
    const tree=xyz.length>=240&&!shape.transient&&(trees.get(xyz)??prepare(xyz))
    if(tree){
      i=support(tree,xyz,u,v,w)
      value=u*xyz[i]+v*xyz[i+1]+w*xyz[i+2]
    }else for(let j=0;j<xyz.length;j+=3){
      const t=u*xyz[j]+v*xyz[j+1]+w*xyz[j+2]
      if(t<value){value=t;i=j}
    }
  }else{
    for(let j=0;j<shape.points.length;j++){
      const q=shape.points[j],t=u*q[0]+v*q[1]+w*q[2]
      if(t<value){value=t;i=j}
    }
  }
  if(point&&value<Infinity){
    const x=xyz?xyz[i]:shape.points[i][0],y=xyz?xyz[i+1]:shape.points[i][1],z=xyz?xyz[i+2]:shape.points[i][2]
    point.i=r[0]*x+r[1]*y+r[2]*z
    point.j=r[3]*x+r[4]*y+r[5]*z
    point.k=r[6]*x+r[7]*y+r[8]*z
  }
  return g+value
}

// Compute minimum rigid translation to a shared separating plane. The two
// end faces are just as important as the broad face in an offset test.
// Diagonal planes let a glancing piece slide around the open end rather
// than popping back onto a face when it is already outside the corner.
export function shellContact(p,shape,plane,pad,out){
  const {faces,count}=plane
  const radius=shape.radius??(shape.radius=.5*Math.hypot(...shape.size))
  let peak=0
  function consider(a,b,c,d,peer=false){
    const q=-gap(p,shape,a,b,c,d-pad,out)
    if(q<=peak)return
    peak=q
    out.peer=peer
    out.a=a;out.b=b;out.c=c
    out.u=out.i;out.v=out.j;out.w=out.k
  }
  for(let i=0;i<count;i++){
    const {a,b,c,gap:d,off,half,i:u,j:v,k:w,wall}=faces[i]
    if(a*p.x+b*p.y+c*p.z+d>pad+radius||abs(off+u*p.x+v*p.y+w*p.z)>half+radius||
      p.y>wall.top+radius)continue
    consider(a,b,c,d)
  }
  block:for(let i=count;i<faces.length;i+=4){
    let best=-Infinity,first=-1,second=-1,next=-Infinity
    const top=faces[i].wall.top
    if(p.y-radius>top+pad)continue
    for(let j=i;j<i+4;j++){
      const f=faces[j]
      if(f.a*p.x+f.c*p.z+f.gap>pad+radius)continue block
    }
    for(let j=i;j<i+4;j++){
      const {a,b,c,gap:d}=faces[j]
      const dist=gap(p,shape,a,b,c,d-pad)
      if(dist>=0)continue block
      if(dist>best){second=first;next=best;best=dist;first=j}
      else if(dist>next){second=j;next=dist}
    }
    let {a,b,c,gap:d}=faces[first]
    if(Number.isFinite(top)){
      const above=gap(p,shape,0,1,0,-top-pad)
      if(above>=0)continue
      if(above>best){consider(0,1,0,-top);continue}
    }
    const edge=faces[second]
    if(abs(edge.a*a+edge.c*c)<.001&&next> -2*radius-pad){
      const u=a,v=c,w=d
      for(const [x,y] of [[.70710678,.70710678],[.92387953,.38268343],[.38268343,.92387953]]){
        const A=x*u+y*edge.a,C=x*v+y*edge.c,D=x*w+y*edge.gap
        const dist=gap(p,shape,A,0,C,D-pad)
        if(dist>=0)continue block
        if(dist>best){best=dist;a=A;c=C;d=D}
      }
    }
    consider(a,b,c,d)
  }
  // A common pad normal bounds the whole array. Query the actual
  // rotated cloud once and retain every individual test on contact.
  const cover=plane.cover
  if(plane.solids&&(!cover||gap(p,shape,cover.a,cover.b,cover.c,cover.gap-pad)<0)){
    solid:for(const {edges,bottom,top} of plane.solids){
      if(!edges.length||p.y+radius<bottom-pad||p.y-radius>top+pad)continue
      // Reject the part against all faces before traversing any
      // individual cloud. Most fixtures are far from the contacting bay.
      // The closest edge frequently separates the entire solid. Its
      // supporting vertex bounds the other gaps, also after translation.
      let lead=0,highest=-Infinity
      for(let i=0;i<edges.length;i++){
        const f=edges[i],v=f.a*p.x+f.b*p.y+f.c*p.z+f.gap
        if(v>radius+pad)continue solid
        if(v>highest){highest=v;lead=i}
      }
      let side=edges[lead],index=lead
      let best=gap(p,shape,side.a,side.b,side.c,side.gap-pad,out)
      if(best>=0)continue solid
      const x=out.i,y=out.j,z=out.k
      for(let i=0;i<edges.length;i++){
        if(i===lead)continue
        const f=edges[i]
        const v=p.x*f.a+p.y*f.b+p.z*f.c+(f.gap-pad)
        if(v<=0&&v+f.a*x+f.b*y+f.c*z<best-1e-10)continue
        const dist=gap(p,shape,f.a,f.b,f.c,f.gap-pad)
        if(dist>=0)continue solid
        if(dist>best||dist===best&&i<index){best=dist;side=f;index=i}
      }
      const above=gap(p,shape,0,1,0,-top-pad)
      // A broad grille can fit below a sill even with a plan-view
      // radius several times the opening. Use its actual swept thickness.
      let below=gap(p,shape,0,-1,0,bottom-pad)
      if(below>=0)continue
      if(bottom<=2*radius+.01&&below>best&&below>above){
        const low=gap(p,shape,0,1,0,-p.y-2*radius)+p.y+2*radius
        if(low+below<.002&&!(edges[0].wall.peer&&p.y<bottom))below=-Infinity
      }
      if(max(above,below)>=0)continue
      const peer=!!edges[0].wall.peer
      if(above>best&&above>=below)consider(0,1,0,-top,peer)
      else if(below>best)consider(0,-1,0,bottom,peer)
      else consider(side.a,side.b,side.c,side.gap,peer)
    }
  }
  if(peak){out.i=out.u;out.j=out.v;out.k=out.w}
  return peak
}

export function floorContact(p,shape,height,out){
  const road=height(p.x,-p.z)
  return -gap(p,shape,0,1,0,-road-.002,out)
}
