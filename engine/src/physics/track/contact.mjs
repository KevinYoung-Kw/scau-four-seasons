// SPDX-License-Identifier: MIT
// Local contact planes for the frame, body skins and released parts.
// Coordinates inside this module are mesh XYZ (forward is -Z). The normal
// rows in each transform are orthonormal, so metres are preserved.
import {sample} from './panels.mjs'
const {min,max,abs,sign,cos,sin,sqrt}=Math
const sat=x=>min(1,max(0,x))

// Keep the enclosing plane only when every convex piece has that
// normal. Crushed pads may have different depths. A point outside the
// shallowest plane in the group cannot touch an individual pad.
function supportPlane(solids){
  if(!solids||solids.length<3)return
  const first=solids[0].edges
  const f=first.find(e=>e.wall.load)??first[0]
  if(!f)return
  const {a,b,c}=f
  let gap=f.gap
  for(let i=1;i<solids.length;i++){
    const edges=solids[i].edges
    let k=0
    for(;k<edges.length;k++){
      const e=edges[k]
      if(e.a===a&&e.b===b&&e.c===c)break
    }
    if(k===edges.length)return
    gap=min(gap,edges[k].gap)
  }
  return {a,b,c,gap}
}

// Reject a face if its plane is behind the vehicle. At the end of a
// finite wall choose the shallowest escape direction, including the short
// end face. This keeps a sliding fold on its original side of the block.
// Finite convex envelopes of peers are for sheet thickness and loose
// parts. Only the coupled solver may transfer loads between the chassis.
export function planesAt(walls,x,y,s,u,v,w,range,peers){
  const faces=[],boxes=new Map()
  let pads
  for(const wall of walls){
    if(wall.absorber){
      if(wall.load&&(range===Infinity||abs(x-wall.x)<range+1&&abs(s-wall.s)<range+1)){
        pads??=[]
        pads.push(...wall.load.skins)
      }
      continue
    }
    const {nx,ns,half}=wall
    const dx=x-wall.x,ds=s-wall.s
    const gap=dx*nx+ds*ns,off=dx*ns-ds*nx
    const finite=!!wall.solid
    if((!finite&&gap<0&&range!==Infinity)||gap>range||abs(off)>half+range)continue
    const a=u[0]*nx+w[0]*ns,b=u[1]*nx+w[1]*ns,c=u[2]*nx+w[2]*ns
    const i=u[0]*ns-w[0]*nx,j=u[1]*ns-w[1]*nx,k=u[2]*ns-w[2]*nx
    const face={a,b,c,gap,i,j,k,off,half,wall}
    if(finite){
      if(!boxes.has(wall.solid))boxes.set(wall.solid,[])
      boxes.get(wall.solid).push(face)
    }else faces.push(face)
  }
  const count=faces.length
  for(const block of boxes.values())if(block.length===4)faces.push(...block)
  let solids
  if(pads)peers=peers?.length?[...peers,...pads]:pads
  if(peers?.length){
    solids=peers.map(({points,top,bottom,cell})=>{
      const edges=[]
      let prev=points.at(-1)
      for(const p of points){
        const dx=p.s-prev.s,ds=prev.x-p.x,len=Math.hypot(dx,ds)
        prev=p
        if(len<1e-6)continue
        const nx=dx/len,ns=ds/len
        const gap=(x-p.x)*nx+(s-p.s)*ns
        edges.push({gap,a:u[0]*nx+w[0]*ns,b:u[1]*nx+w[1]*ns,c:u[2]*nx+w[2]*ns,
          wall:cell?{nx,ns,load:ns<-.99?cell:null}:{nx,ns,peer:true}})
      }
      if(range!==Infinity)edges.sort((a,b)=>b.gap-a.gap)
      return {edges,bottom,top}
    })
  }
  return {faces,count,y,i:v[0],j:v[1],k:v[2],solids,cover:supportPlane(solids)}
}
export function bodyPlanes(car,walls,peers){
  const c=cos(car.yaw),d=sin(car.yaw),r=cos(car.roll),t=sin(car.roll)
  const p=cos(car.pitch),q=sin(car.pitch)
  const [x,s]=car.point(0,0)
  if(car.fall){
    const a=car.fall.r
    return planesAt(walls,x,car.y-car.cg*car.pitch,s,
      a.slice(0,3),a.slice(3,6),[-a[6],-a[7],-a[8]],car.p.range,peers)
  }
  return planesAt(walls,x,car.y-car.cg*car.pitch,s,
    [c*r,-c*t*p-d*q,c*t*q-d*p],[t,r*p,-r*q],
    [-d*r,d*t*p-c*q, -d*t*q-c*p],car.p.range??3.45,peers)
}

export function contactAt(plane,x,y,z,margin,out){
  const {faces,count,clear}=plane
  // A point well inside an axis-aligned circuit and outside its single
  // test block cannot contact a wall. Keep all edge and corner ties in
  // the ordered face solver, including rotated and deformable fixtures.
  if(clear&&x>clear.left+margin&&x<clear.right-margin&&z>clear.back+margin&&z<clear.front-margin&&
    (x<clear.x0-margin||x>clear.x1+margin||z<clear.z0-margin||z>clear.z1+margin))return 0
  let smallest=Infinity,best=null
  const height=plane.y+plane.i*x+plane.j*y+plane.k*z
  for(let i=0;i<count;i++){
    const face=faces[i]
    const depth=margin-face.gap-face.a*x-face.b*y-face.c*z
    if(depth<=0||depth>=smallest||height>face.wall.top+margin)continue
    const offset=face.off+face.i*x+face.j*y+face.k*z
    if(abs(offset)>face.half+margin)continue
    smallest=depth
    best=face
  }
  block:for(let j=count;j<faces.length;j+=4){
    if(height>faces[j].wall.top+margin)continue
    let minGap=smallest,nearest=null
    for(let k=j;k<j+4;k++){
      const face=faces[k]
      const depth=margin-face.gap-face.a*x-face.b*y-face.c*z
      if(depth<=0)continue block
      if(depth<minGap){nearest=face;minGap=depth}
    }
    if(nearest){
      const top=faces[j].wall.top+margin-height
      if(top<minGap){
        best={a:plane.i,b:plane.j,c:plane.k,wall:nearest.wall,above:true}
        smallest=top
      }else{best=nearest;smallest=minGap}
    }
  }
  const g=plane.cover
  if(plane.solids&&(!g||margin-g.gap-x*g.a-y*g.b-z*g.c>0)){
    peer:for(const {edges,bottom,top} of plane.solids){
      if(height<bottom-margin||height>top+margin)continue
      let depth=smallest,edge=null
      for(const face of edges){
        const d=margin-face.gap-x*face.a-y*face.b-z*face.c
        if(d<=0)continue peer
        if(d<depth){depth=d;edge=face}
      }
      if(!edge)continue
      if(height-bottom+margin<depth&&bottom>.014){
        edge={a:-plane.i,b:-plane.j,c:-plane.k,wall:edge.wall}
        depth=height-bottom+margin
      }
      if(top-height+margin<depth){
        edge={a:plane.i,b:plane.j,c:plane.k,wall:edge.wall}
        depth=top-height+margin
      }
      best=edge;smallest=depth
    }
  }
  if(!best)return 0
  out.a=best.a;out.b=best.b;out.c=best.c;out.wall=best.wall;out.above=best.above
  return smallest
}

// Additional contact strips at the bumper lips, wheel arch shoulders,
// side sills and extremities of the nose. The coarse plastic rails move
// first; these samples catch edge loading between rails and panel buckling
// back into the obstacle, feeding the reaction into the spatial frame.
function strip(zone,open){
  const side=zone.side,front=zone.dir>0
  const span=side?zone.span:open&&front?.095:zone.span
  const count=side?25:open&&front?5:21
  const y0=zone.compact?min(...zone.rails.map(q=>q.low)):side?(open?.12:.28):open?(front?.17:.21):.31
  const y1=zone.compact?max(...zone.rails.map(q=>q.high)):side?(open?.5:.92):open?(front?.255:.73):.695
  const nodes=[]
  for(let i=0;i<count;i++){
    const f=2*i/(count-1)-1,across=zone.center+span*f,q=abs(f)
    for(const y of [y0,y1]){
      let end
      if(zone.compact){
        const a=(f+1)*(zone.count-1)/2,j=min(zone.count-2,Math.floor(a))
        end=zone.rails[j].reach*(1-a+j)+zone.rails[j+1].reach*(a-j)
      }else if(side){
        if(open)end=.766-.33*sat((q-.45)*2.3)
        else end=.941+.028*min(1,q*1.6)-(y===y1?.014:0)
      }else if(open)end=front?2.735-.048*q*q:2.37-.306*q*q
      else end=front?2.435-.18*q*q-.25*q**8:2.548-.082*q*q-.33*q**8
      const x=side?zone.dir*end:across,z=-(side?across:zone.dir*end)
      nodes.push({x,y,z,dx:0,dz:0,tx:0,tz:0})
    }
  }
  return {side,span,center:zone.center,y0,y1,count,nodes,depth:zone.depth,active:false}
}

export class PanelContact{
  constructor(zones,open){
    this.strips=zones.map(z=>strip(z,open))
    this.work=0
    this.peak=0
    this.touch=0
  }
  step(car,walls,dt){
    const {frame,zones}=car.structure
    this.touch=0
    if(!car.damage)return
    const plane=bodyPlanes(car,walls)
    if(!plane.faces.length)return
    const shape={},contact={},offset={}
    const open=!!car.wing
    const mass=car.p.mass
    let fx=0,fs=0,moment=0
    for(let index=0;index<4;index++){
      const z=zones[index],strip=this.strips[index]
      if(!z.rails.some(r=>r.plastic>.008))continue
      const {nodes,side}=strip
      const nose=open&&index===0
      if(nose&&z.surviving&&strip.end!==z.surviving){
        // The next rib starts unloaded. Never copy the plastic offset of
        // a sheared panel to the section exposed behind it.
        strip.end=z.surviving
        strip.shear=0
        for(const n of nodes){
          n.z=-strip.end+.048*(n.x/strip.span)**2
          n.dx=n.dz=0
        }
      }
      let changed=false
      for(const n of nodes){
        const {x,y}=n,s=-n.z
        const coord=side?s:x
        sample(z,coord,side?abs(x):abs(s),y,shape)
        frame.sample(x,y,s,offset)
        frame.shell.apply(x,y,s,offset)
        const lower=sat((1.43-y)/.64)
        const bend=shape.fold*lower*(side?.27:open?.43:.89)
        const px=x+offset.dx+n.dx+(side?-z.dir*shape.q:shape.cross)*lower
        const py=y+offset.dy+bend+shape.lift*lower
        const pz=-s-offset.ds+n.dz+(side?-shape.cross:z.dir*shape.q)*lower
        const depth=contactAt(plane,px,py,pz,0,contact)
        n.tx=n.tz=0
        if(depth<=.002)continue
        const {a,c}=contact
        this.touch++
        const lever=a*(s-car.cg)+c*x
        const velocity=max(0,-(car.u*a-car.v*c+car.rate*lever))
        const yieldDistance=open?.014:.009
        const crush=max(0,depth-yieldDistance)
        n.tx=crush*a
        n.tz=crush*c
        const pulse=min(velocity*.005,dt*(depth*18+velocity*.029))*mass
        if(pulse>0){
          contact.wall?.load?.push(pulse,velocity)
          frame.load(x,y,s,a*pulse/dt,0,-c*pulse/dt,true)
          fx+=a*pulse
          fs-=c*pulse
          moment+=lever*pulse
          this.work+=pulse*velocity*.5
        }
        changed=changed||crush>0
      }
      if(!changed)continue
      // Adjacent samples share the plastic stroke, including upper/lower
      // pairs. Never feed elastic motion or the render rate into rest set.
      for(let i=0;i<nodes.length;i++){
        const n=nodes[i],l=nodes[i-2]||n,r=nodes[i+2]||n,b=nodes[i^1]
        const dx=.62*n.tx+.13*(l.tx+r.tx)+.12*b.tx
        const dz=.62*n.tz+.13*(l.tz+r.tz)+.12*b.tz
        n.dx+=dx;n.dz+=dz
        // The skin can crush or shear over the local gauge length.
        // It cannot grow outward as a glancing face slides past a corner.
        const crossLimit=nose?.085:min(.166,z.depth*.21)
        const axialLimit=nose?.142:min(.258,z.limit*.43)
        let slide=side?n.dz:n.dx
        let crush=(side?-n.dx:n.dz)*z.dir
        if(nose)strip.shear=max(strip.shear??0,abs(slide))
        slide=max(-crossLimit,min(crossLimit,slide))
        crush=min(axialLimit,max(0,crush))
        n.dx=side?-z.dir*crush:slide
        n.dz=side?slide:z.dir*crush
        this.peak=max(this.peak,sqrt(n.dx*n.dx+n.dz*n.dz))
      }
      strip.active=true
      car.version++
    }
    car.u+=fx/mass
    car.v+=fs/mass
    car.rate+=moment/car.p.yawI
  }
  adjust(index,x,y,z,out){
    const strip=this.strips[index]
    if(!strip.active)return
    const {side,span,count,nodes}=strip
    const f=sat(.5+.5*((side?-z:x)-strip.center)/span)*(count-1),i=min(count-2,Math.floor(f))
    const u=f-i,t=sat((y-strip.y0)/(strip.y1-strip.y0))
    const a=nodes[2*i],b=nodes[2*i+1],c=nodes[2*i+2],d=nodes[2*i+3]
    const distance=side?abs(x-a.x):abs(z-a.z)
    const k=sat(1-distance/(strip.depth*.78))*sat((1.4-y)*3)
    out.dx+=k*((a.dx*(1-u)+c.dx*u)*(1-t)+(b.dx*(1-u)+d.dx*u)*t)
    out.ds-=k*((a.dz*(1-u)+c.dz*u)*(1-t)+(b.dz*(1-u)+d.dz*u)*t)
  }
}

// Cylinder axes for the current steered, cambered hubs. Both the flexible
// wing in world space and the body mesh in its rest frame use this shape.
export function wheelShapes(car,world=false){
  if(car.fall){
    const {hubs,r,x,y,z}=car.fall
    if(!world)return hubs
    return hubs.map(h=>{
      const i=h.x,j=h.y-car.p.h,k=h.z+car.cg
      return {x:x+r[0]*i+r[1]*j+r[2]*k,y:y+r[3]*i+r[4]*j+r[5]*k,z:z+r[6]*i+r[7]*j+r[8]*k,
        a:r[0]*h.a+r[1]*h.b+r[2]*h.c,b:r[3]*h.a+r[4]*h.b+r[5]*h.c,
        c:r[6]*h.a+r[7]*h.b+r[8]*h.c,half:h.half,radius:h.radius,w:h.w}
    })
  }
  const {yaw,pitch,roll}=car
  const c=cos(yaw),d=sin(yaw),p=cos(pitch),q=sin(pitch),r=cos(roll),t=sin(roll)
  const [cx,cs]=car.point(0,0)
  return car.wheels.map(w=>{
    if(w.free){
      const f=w.free,rim=f.r,half=w.half??.141,radius=w.radius
      const X=rim[0],Y=rim[3],Z=rim[6]
      if(world)return {x:f.x,y:f.y,z:f.z,vx:f.vx,vz:f.vz,a:X,b:Y,c:Z,half,radius,w}
      const i=c*(f.x-cx)+d*(f.z+cs),h=f.y-car.y+car.cg*car.pitch,k=c*(f.z+cs)-d*(f.x-cx)
      const a=c*X+d*Z,g=c*Z-d*X
      return {x:r*i+t*h,y:p*(r*h-t*i)+q*k,z:p*k-q*(r*h-t*i),
        a:r*a+t*Y,b:p*(r*Y-t*a)+q*g,c:p*g-q*(r*Y-t*a),half,radius,restZ:-w.f-car.cg,w}
    }
    const a=cos(w.steer)*cos(w.camber),b=-sin(w.camber),g=sin(w.steer)*cos(w.camber)
    const x=w.x,y=w.radius+w.y,z=w.setback-w.f-car.cg
    const half=w.half??(car.wing?(w.front?.145:.195):.141)
    if(world)return {x:cx+c*x-d*z,y,z:-cs+d*x+c*z,
      a:c*a-d*g,b,c:d*a+c*g,half,radius:w.radius,bed:w.bed+.003,w,
      belt:w.belt,ca:cos(yaw+w.steer),sa:sin(yaw+w.steer),cb:cos(w.camber),
      vx:c*(car.u+car.rate*(w.f-w.setback))+d*(car.v-x*car.rate),
      vz:d*(car.u+car.rate*(w.f-w.setback))-c*(car.v-x*car.rate)}
    const h=y-car.y+car.cg*car.pitch
    return {x:r*x+t*h,y:p*(r*h-t*x)+q*z,z:p*z-q*(r*h-t*x),
      a:r*a+t*b,b:p*(r*b-t*a)+q*g,c:p*g-q*(r*b-t*a),half,radius:w.radius,restZ:-w.f-car.cg,w}
  })
}

// Signed distance to the nearer of the tread and sidewall. The small skin
// offset is also the thickness of the collision surface. Pass the hub and
// unspun axis, never the rolling mesh.
export function tyreDepth(w,x,y,z,margin,out,wrap=false){
  const dx=x-w.x,dy=y-w.y,dz=z-w.z
  let r=w.radius+margin
  if(abs(dx)>r+.065||abs(dy)>r+.065||abs(dz)>r+.065)return 0
  const axial=w.a*dx+w.b*dy+w.c*dz
  const push=w.half+margin-abs(axial)
  if(push<=0)return 0
  const x0=dx-w.a*axial,y0=dy-w.b*axial,z0=dz-w.c*axial
  const d2=x0*x0+y0*y0+z0*z0
  if(d2>=r*r)return 0
  if(w.belt&&w.bed!==undefined){
    const along=dx*w.sa-dz*w.ca,down=w.b*(dx*w.ca+dz*w.sa)-dy*w.cb
    r-=w.belt.indentation(axial,down,along)
    if(d2>=r*r)return 0
  }
  // A loaded tyre has a flat patch on asphalt or on trapped material.
  if(w.bed!==undefined){
    const low=y-w.bed+margin
    if(low<=0)return 0
    if(low<push&&d2<(r-low)**2){out.a=out.c=0;out.b=-1;return low}
  }
  // When a thin part wraps around a shoulder, the sidewall and the
  // tread both support it. An abrupt choice of one of the two pushes
  // adjacent material points apart. Continue towards their common edge.
  if(wrap&&d2>1e-7){
    const d=sqrt(d2),s=axial<0?-1:1
    const radial=r-d,m=min(push,radial)
    if(m<=1e-8)return 0
    const u=s*(push===m?1:sat(1-.65*(push-m)/m)*sat(abs(axial)/.061))
    const v=(radial===m?1:sat(1-.65*(radial-m)/m)*sat(d/.081))/d
    out.a=w.a*u+x0*v;out.b=w.b*u+y0*v;out.c=w.c*u+z0*v
    return m
  }
  if(d2<(r-push)**2){
    const side=axial>=0?1:-1
    out.a=w.a*side;out.b=w.b*side;out.c=w.c*side
    return push
  }
  const len=sqrt(d2)
  out.a=x0/len;out.b=y0/len;out.c=z0/len
  return r-len
}

export function worldPlanes(walls,peers){
  const plane=planesAt(walls,0,0,0,[1,0,0],[0,1,0],[0,0,-1],Infinity,peers)
  const {faces,count}=plane
  if(plane.solids||faces.length!==count+4)return plane
  const clear={left:-Infinity,right:Infinity,back:-Infinity,front:Infinity,
    x0:-Infinity,x1:Infinity,z0:-Infinity,z1:Infinity}
  for(let k=0;k<faces.length;k++){
    const {a,c,gap}=faces[k],block=k>=count
    if(a===1&&!c){
      if(block)clear.x1=-gap
      else clear.left=max(clear.left,-gap)
    }else if(a===-1&&!c){
      if(block)clear.x0=gap
      else clear.right=min(clear.right,gap)
    }else if(c===1&&!a){
      if(block)clear.z1=-gap
      else clear.back=max(clear.back,-gap)
    }else if(c===-1&&!a){
      if(block)clear.z0=gap
      else clear.front=min(clear.front,gap)
    }else return plane
  }
  plane.clear=clear
  return plane
}

// Near a finite corner the two perpendicular contact faces meet at an
// edge. Send a narrow band onto that edge instead of alternating between
// opposite faces as the nearest normal switches.
function carryCorner(plane,x,y,z,margin,hit,depth){
  const normal=hit.wall
  let other,depth2=Infinity
  for(const f of plane.faces){
    if(f.wall.solid!==normal.solid||abs(f.wall.nx*normal.nx+f.wall.ns*normal.ns)>1e-6)continue
    const d=margin-f.gap-f.a*x-f.b*y-f.c*z
    if(d<depth2){other=f;depth2=d}
  }
  if(!other||depth2<=0)return
  const band=min(.18,.085+depth*.48)
  const q=sat(2-(depth2-depth)/band)*sat(depth/.038)
  hit.a+=other.a*q*depth2/depth
  hit.b+=other.b*q*depth2/depth
  hit.c+=other.c*q*depth2/depth
}

// The spatial frame and contact strips carry impulse and permanent set.
// Resolve only the remaining local thickness of the tessellated skin here,
// never feeding frame-rate dependent graphics back into the simulation.
export class Clearance{
  constructor(plane,tyres){
    this.plane=plane
    this.tyres=tyres
    this.hit={}
  }
  // The undeformed arch defines which side of the tread a panel belongs
  // to. Enforce a supporting plane between sidewall and tread, using
  // a smooth blend of the rest clearances through the shoulder. A
  // nearest-face switch here would scatter neighbours on a bent arch.
  arch(hub,x,y,z,rx,ry,rz){
    const w=this.tyres[hub]
    if(!w||w.restZ===undefined)return false
    const dx=x-w.x,dy=y-w.y,dz=z-w.z
    const ax=w.a*dx+w.b*dy+w.c*dz
    const slack=w.half+.009-abs(ax)
    if(slack<-.128)return false
    const rad2=max(0,dx*dx+dy*dy+dz*dz-ax*ax)
    const gap=w.radius+.009-sqrt(rad2)
    if(gap<-.128)return false
    if(w.w?.free){
      // A released wheel can turn its outside face under the sill. For
      // an upright wheel leaving the arch keep the connected skirt on
      // its inboard side, smoothly returning to tread support at the lip.
      const side=w.x*w.a<0?1:-1
      const u=sat((abs(w.a)-.46)/.30)*sat((abs(w.x)-abs(w.w.restX)+.012)/.12)
      const v=sat((gap+.062)/.112)*sat(1+slack/.092)
      const f=u*v
      const d=w.half+.009-side*ax
      if(d<=0||f<=0)return false
      const step=side*d*f*f*(3-2*f)
      this.x=x+w.a*step;this.y=y+w.b*step;this.z=z+w.c*step
      return true
    }
    const ay=ry-w.radius,az=rz-w.restZ,face=rx-w.w.restX
    const side=face<0?-1:1
    const r=sqrt(ay*ay+az*az)
    const wa=abs(face)-w.half,wr=r-w.radius
    const balance=sat(.5+(wr-wa)/.13)
    const u=balance*balance*(3-2*balance),v=(1-u)*side
    const dot=w.b*ay+w.c*az
    const k=u/sqrt(max(.0001,r*r-dot*dot))
    const a=(v-dot*k)*w.a,b=(v-dot*k)*w.b+ay*k,c=(v-dot*k)*w.c+az*k
    const d=u*(w.radius+.009)+abs(v)*(w.half+.009)-a*dx-b*dy-c*dz
    if(d<=0)return false
    const f=sat(1+min(gap,slack)/.128)
    const push=d*f*f*(3-2*f)/(u*u+v*v)
    this.x=x+a*push;this.y=y+b*push;this.z=z+c*push
    const h=this.plane
    const lift=.005-(h.y+h.i*this.x+h.j*this.y+h.k*this.z)
    if(lift>0&&abs(c)>.16){
      this.z-=lift*b/c
      this.y+=lift
    }
    return true
  }
  fit(x,y,z,hub,margin=.006,wrap=false){
    const {plane,hit}=this
    let changed=false
    const wheel=this.tyres[hub]
    for(let i=0;i<5;i++){
      let moved=false
      if(wheel){
        const depth=tyreDepth(wheel,x,y,z,margin,hit,wrap)
        if(depth>0){
          x+=depth*hit.a;y+=depth*hit.b;z+=depth*hit.c
          moved=true
        }
      }
      const floor=.002-plane.y-plane.i*x-plane.j*y-plane.k*z
      if(floor>1e-7){
        x+=floor*plane.i;y+=floor*plane.j;z+=floor*plane.k
        moved=true
      }
      if(plane.faces.length||plane.solids){
        const depth=contactAt(plane,x,y,z,margin,hit)
        if(depth>1e-7){
          if(hit.wall.solid&&!hit.above)carryCorner(plane,x,y,z,margin,hit,depth)
          x+=depth*hit.a;y+=depth*hit.b;z+=depth*hit.c
          moved=true
        }
      }
      changed=changed||moved
      if(!moved||!wheel)break
    }
    this.x=x;this.y=y;this.z=z
    return changed
  }
}
