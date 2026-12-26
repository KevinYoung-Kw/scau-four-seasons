// SPDX-License-Identifier: MIT
// A clear vertex does not imply a clear triangle. At a block corner the
// three vertices may have escaped on different faces. Project the least
// costly shared supporting plane, keeping the other material in its bay.
import {hubIndex} from './fleet.mjs'
const {abs,max,min,sqrt}=Math
const depth=(f,p,j,gap)=>gap-f.a*p[j]-f.b*p[j+1]-f.c*p[j+2]

const unbound=new WeakMap()

export class Creases{
  constructor(position,indices,template){
    if(indices.length%3)throw Error('无效的三角网格')
    this.index=indices
    this.mask=new Uint8Array(position.count)
    // A second instance of the same GLB has the same seam topology
    // and length limits. Scratch arrays must still belong to this car.
    if(template){
      this.next=template.next
      this.ply=template.ply
      this.arch=template.arch
      this.contacts=new Float32Array(3*position.count)
      return
    }
    this.next=new Int32Array(position.count)
    const map=new Map()
    for(let i=0;i<position.count;i++){
      const x=Math.round(position.getX(i)*1e5),y=Math.round(position.getY(i)*1e5),z=Math.round(position.getZ(i)*1e5)
      const key=(x*400009+y)*700001+z
      const j=map.get(key)??i
      this.next[i]=i===j?i:this.next[j]
      this.next[j]=i
      map.set(key,i)
    }
  }
  move(p,i,x,y,z){
    let k=i
    do{
      p[3*k]+=x;p[3*k+1]+=y;p[3*k+2]+=z
      if(this.collect){
        const inv=1/sqrt(x*x+y*y+z*z+1e-20)
        this.contacts[3*k]=x*inv;this.contacts[3*k+1]=y*inv;this.contacts[3*k+2]=z*inv
      }
      k=this.next[k]
    }while(k!==i)
  }
  // Unilateral edge constraints for a body panel or wing. Work on welded
  // material vertices, including UV and normal seams, so an edge that is
  // being pinched by the tread can buckle but cannot turn into a long spike.
  bindPly(rest,scale=1.042,slack=.00036){
    const root=new Int32Array(this.next.length).fill(-1)
    for(let v=0;v<root.length;v++){
      if(root[v]>=0)continue
      let k=v
      do{root[k]=v;k=this.next[k]}while(k!==v)
    }
    // Store two integer vertex IDs and one Float32 limit in the same
    // three words consumed by the solver. The temporary hash table holds
    // offsets, never boxed edges. Preserve first appearance and winding.
    const id=this.index,edges=new Uint32Array(id.length*3)
    const limits=new Float32Array(edges.buffer)
    let size=8,used=0
    while(size<id.length*1.5)size*=2
    const slots=new Uint32Array(size),mask=size-1
    scan:for(let i=0;i<id.length;i++){
      const a=root[id[i]],b=root[id[i+(i%3===2?-2:1)]]
      if(a===undefined||b===undefined)throw Error('网格顶点越界')
      if(a===b)continue
      const hash=Math.imul(min(a,b),0x9e3779b1)^Math.imul(max(a,b),0x85ebca77)
      let slot=(hash^hash>>>16)&mask
      while(slots[slot]){
        const j=slots[slot]-1
        if(edges[j]===a&&edges[j+1]===b||edges[j]===b&&edges[j+1]===a)continue scan
        slot=(slot+1)&mask
      }
      slots[slot]=used+1
      const j=a*3,k=b*3
      const len=Math.hypot(rest[j]-rest[k],rest[j+1]-rest[k+1],rest[j+2]-rest[k+2])
      // Clearance for the skin's section approximation and bevels.
      const limit=scale*len+slack
      edges[used++]=a
      edges[used++]=b
      limits[used++]=limit*limit
    }
    this.ply=used===edges.length?edges:edges.slice(0,used)
    this.limits=null
    this.contacts=new Float32Array(rest.length)
  }
  // bonnet() appends isolated sheet components after the fixed shell.
  // Its ordered strips own these faces during crush. Keep the full
  // triangles for the render normals, but do not feed the same sheet
  // to a second, unconstrained nearest-face projection.
  shell(mask){
    const cached=unbound.get(this)
    if(cached)return cached
    const prefix=data=>{
      let tail=data.length
      while(tail&&mask[data[tail-3]])tail-=3
      return data.subarray(0,tail)
    }
    const body=Object.create(this)
    body.index=prefix(this.index)
    body.ply=prefix(this.ply)
    body.arch=this.arch.map(prefix)
    body.allFaces=this.index
    body.limits=null
    unbound.set(this,body)
    return body
  }
  laminate(p,reverse){
    const e=this.ply,c=this.contacts
    const limits=this.limits??=new Float32Array(e.buffer,e.byteOffset,e.length)
    let worst=0
    for(let j=0;j<e.length;j+=3){
      const i=reverse?e.length-j-3:j
      const a=3*e[i],b=3*e[i+1]
      const x=p[a]-p[b],y=p[a+1]-p[b+1],z=p[a+2]-p[b+2]
      const len2=x*x+y*y+z*z
      if(len2<=limits[i+2]+1e-9)continue
      // Slide on active contact planes. With one end pinned, the
      // opposite end has to supply the missing shortening.
      const u=max(0,c[a]*x+c[a+1]*y+c[a+2]*z)
      const v=min(0,c[b]*x+c[b+1]*y+c[b+2]*z)
      const gap=1-sqrt(limits[i+2]/len2)
      // Sweep in opposite orders on consecutive passes. Limit the
      // correction if both endpoints are pressed into different faces.
      const w=1.18*gap/max(1.55,2-(u*u+v*v)/len2)
      this.move(p,a/3,(c[a]*u-x)*w,(c[a+1]*u-y)*w,(c[a+2]*u-z)*w)
      this.move(p,b/3,(x-c[b]*v)*w,(y-c[b+1]*v)*w,(z-c[b+2]*v)*w)
      worst=max(worst,len2*gap*gap*.25)
    }
    return worst
  }
  wall(p,plane,x=0,y=0,z=0){
    const fs=plane.faces
    for(let j=0;j<plane.count;j++){
      const s=fs[j]
      if((x||y||z)&&s.gap+s.a*x+s.b*y+s.c*z>=1.5)continue
      const left={a:s.i,b:s.j,c:s.k,gap:s.off-s.half}
      const right={a:-s.i,b:-s.j,c:-s.k,gap:-s.off-s.half}
      this.poly(p,plane,{edges:[s,left,right],bottom:-Infinity,top:s.wall.top},x,y,z)
    }
    for(let j=plane.count;j<fs.length;j+=4)this.box(p,plane,x,y,z,j)
    if(plane.solids)for(const solid of plane.solids)this.poly(p,plane,solid,x,y,z)
  }
  // A wing sliding below the bumper must stay on the same side of it
  // along an entire triangle, even when its vertices are on different
  // sides of the bumper's lower edge.
  poly(p,plane,solid,x,y,z){
    const {i,j,k}=plane
    const fs=solid.edges.concat(
      {a:-i,b:-j,c:-k,gap:solid.bottom-plane.y},
      {a:i,b:j,c:k,gap:plane.y-solid.top})
    const gaps=fs.map(f=>.002-f.gap-x*f.a-y*f.b-z*f.c)
    const idx=this.index
    const count=fs.length
    let recent=0
    // Most facets are entirely separated by the last successful plane.
    face:for(let t=0;t<idx.length;t+=3){
      const a=idx[t]*3,b=idx[t+1]*3,c=idx[t+2]*3
      let cost=Infinity,best=-1
      for(let m=0;m<count;m++){
        const f=(recent+m)%count,edge=fs[f],gap=gaps[f]
        const u=max(0,depth(edge,p,a,gap)),v=max(0,depth(edge,p,b,gap)),w=max(0,depth(edge,p,c,gap))
        const e=u*u+v*v+w*w
        if(e<1e-12){recent=f;continue face}
        if(e<cost){cost=e;best=f}
      }
      if(best<0)continue
      recent=best
      const f=fs[best]
      for(let r=t;r<t+3;r++){
        const id=idx[r],d=depth(f,p,3*id,gaps[best])
        if(d>0)this.move(p,id,f.a*d,f.b*d,f.c*d)
      }
    }
  }
  box(p,plane,x,y,z,j0){
    const fs=plane.faces
    const a=fs[j0],b=fs[j0+1],c=fs[j0+2],d=fs[j0+3]
    const {index,mask}=this
    const gap=f=>.002-(f.gap+x*f.a+y*f.b+z*f.c)
    const A=gap(a),B=gap(b),C=gap(c),D=gap(d)
    const top={a:plane.i,b:plane.j,c:plane.k,gap:plane.y-a.wall.top}
    const H=gap(top)
    let common=31
    for(let j=0;j<p.length;j+=3){
      const dx=depth(a,p,j,A),dy=depth(c,p,j,C)
      const code=+(dx<=0)|2*(dx>=A+B)|4*(dy<=0)|8*(dy>=C+D)|
        16*(depth(top,p,j,H)<=0)
      mask[j/3]=code
      common&=code
    }
    if(common)return
    for(let i=0;i<index.length;i+=3){
      const u=index[i],v=index[i+1],w=index[i+2]
      if(mask[u]&mask[v]&mask[w])continue
      const lift=i=>max(0,depth(top,p,3*i,H))
      let best=top,cost=lift(u)**2+lift(v)**2+lift(w)**2,h=H
      for(let k=j0;k<j0+4;k++){
        const face=fs[k],g=gap(face)
        const m=max(0,depth(face,p,3*u,g))
        const n=max(0,depth(face,p,3*v,g))
        const r=max(0,depth(face,p,3*w,g))
        const value=m*m+n*n+r*r
        if(value<cost){cost=value;best=face;h=g}
      }
      if(!cost||!best)continue
      for(let k=i;k<i+3;k++){
        const id=index[k],push=depth(best,p,3*id,h)
        if(push>0)this.move(p,id,best.a*push,best.b*push,best.c*push)
      }
    }
  }
  // A convex tread has two side planes, a curved shoulder and a flat
  // contact patch. Three points on different sides of it can be clear
  // while the middle of the panel cuts the rubber. Find a separating
  // plane for the complete triangle, then move its shared edges together.
  // Enforce both half spaces at a tyre/ground pinch. Raising a
  // projected point vertically drives it straight back into the tread.
  tread(p,g,index,d,x,y,z){
    if(!d)return
    if(g){
      const k=g.i*x+g.j*y+g.k*z
      if(k<0){
        const low=.002-g.y-g.i*p[index]-g.j*p[index+1]-g.k*p[index+2]
        const gap=min(0,low)-k*d
        if(gap>0&&k>-.999){
          const lift=gap/(1-k*k)
          this.move(p,index/3,x*d+(g.i-k*x)*lift,y*d+(g.j-k*y)*lift,z*d+(g.k-k*z)*lift)
          return
        }
      }
    }
    this.move(p,index/3,d*x,d*y,d*z)
  }
  tyres(p,tyres,origin,arches=false,ground=null){
    let count=0
    for(let i=0;i<tyres.length;i++){
      const w=tyres[i],x=w.x-(origin?.x||0),y=w.y-(origin?.y||0),z=w.z-(origin?.z||0)
      if(origin&&(abs(x)>1.34||abs(z)>1.34||abs(y)>1.34))continue
      const a=w.a,b=w.b,c=w.c,r=w.radius+.003,h=w.half+.002
      const id=arches?this.arch[i]:this.index
      const flat=origin?w.bed-origin.y-.00045:-Infinity
      for(let n=0;n<id.length;n+=3){
        const A=id[n]*3,B=id[n+1]*3,C=id[n+2]*3
        const ax=p[A]-x,ay=p[A+1]-y,az=p[A+2]-z
        const bx=p[B]-x,by=p[B+1]-y,bz=p[B+2]-z
        const cx=p[C]-x,cy=p[C+1]-y,cz=p[C+2]-z
        const u=ax*a+ay*b+az*c,v=bx*a+by*b+bz*c,t=cx*a+cy*b+cz*c
        const low=min(u,v,t),high=max(u,v,t)
        if(low>h-.00001||high<.00001-h||max(ay,by,cy)+y<=flat+.00001)continue
        const sum=u+v+t
        let i=ax+bx+cx-a*sum,j=ay+by+cy-b*sum,k=az+bz+cz-c*sum
        const d=sqrt(i*i+j*j+k*k)
        if(d>1e-6){i/=d;j/=d;k/=d}
        const R=ax*i+ay*j+az*k,S=bx*i+by*j+bz*k,T=cx*i+cy*j+cz*k
        if(min(R,S,T)>r-.00001)continue
        let nx,ny,nz,du=0,dv=0,dw=0,cost=Infinity
        // Two vertices on opposite shoulders may keep swapping sides
        // forever. A single tangent moves the whole facet round the tread.
        const straddles=arches&&d>.006&&low<-.45*h&&high>.45*h&&
          (!ground||i*ground.i+j*ground.j+k*ground.k>-.998)
        for(let f=straddles?2:0;f<(origin?4:3);f++){
          const m=f===0?a:f===1?-a:f===2?i:0
          const l=f===0?b:f===1?-b:f===2?j:-1
          const s=f===0?c:f===1?-c:f===2?k:0
          const goal=f<2?h:f===2?r:y-flat
          if(f===2&&d<=1e-6)continue
          const U=max(0,goal-m*ax-l*ay-s*az)
          const V=max(0,goal-m*bx-l*by-s*bz)
          const W=max(0,goal-m*cx-l*cy-s*cz)
          let q=U*U+V*V+W*W
          if(ground){
            const slope=m*ground.i+l*ground.j+s*ground.k
            if(slope<0){
              const rise=(k,t)=>max(0,min(0,.002-ground.y-p[k]*ground.i-p[k+1]*ground.j-p[k+2]*ground.k)-slope*t)
              const r=rise(A,U),g=rise(B,V),b=rise(C,W)
              if(slope<=-.999&&(r||g||b))continue
              q+=(r*r+g*g+b*b)/max(1e-5,1-slope*slope)
            }
          }
          if(origin&&l<0){
            const floor=.002-origin.y
            const rest=min(p[A+1]+l*U,p[B+1]+l*V,p[C+1]+l*W)-floor
            if(rest<-.00001)q+=8*rest*rest
          }
          if(q<cost){
            nx=m;ny=l;nz=s;du=U;dv=V;dw=W;cost=q
          }
        }
        if(cost<1e-10)continue
        this.tread(p,ground,A,du,nx,ny,nz)
        this.tread(p,ground,B,dv,nx,ny,nz)
        this.tread(p,ground,C,dw,nx,ny,nz)
        count++
      }
    }
    return count
  }
  bindArches(rest,p={},mount){
    const a=[[],[],[],[]],id=this.index
    for(let i=0;i<id.length;i+=3){
      const j=3*id[i],k=3*id[i+1],l=3*id[i+2]
      if(mount&&(mount[id[i]]||mount[id[i+1]]||mount[id[i+2]]))continue
      if(min(rest[j+1],rest[k+1],rest[l+1])>max(.98,(p.tyre?.[1]||0)*2.5))continue
      const x=(rest[j]+rest[k]+rest[l])/3,z=(rest[j+2]+rest[k+2]+rest[l+2])/3
      if(!p.generic&&(abs(x)<.32||abs(z)<.55))continue
      a[hubIndex(p,x,z)].push(id[i],id[i+1],id[i+2])
    }
    this.arch=a.map(ids=>Uint32Array.from(ids))
  }
}
