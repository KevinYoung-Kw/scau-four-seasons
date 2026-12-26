// SPDX-License-Identifier: MIT
// A released fitting no longer shares a rigid transform with its parent.
// It can hit the remaining structure again. Use the *current* shortened
// rails and a separate upper cabin. The wheel wells stay open to the road.
import {railLid} from './fold.mjs'
import {gap,shellContact,supports} from './envelope.mjs'
import {base,chassis,local,support} from './loads.mjs'
const {min,max,sqrt,abs,cos,sin,PI}=Math
const directions=Array.from({length:24},(_,k)=>[cos(k*PI/12),sin(k*PI/12)])

// Planes are generated in the material frame, then brought to world XYZ.
// Clearance is positive outside. The lower shell has a floor, unlike an
// infinite vertical wall: fragments can be overrun and left under the car.
function build(car,f){
  const {p,structure}=car,{zones}=structure
  const {r}=f
  const width=p.width,roof=p.height??(car.wing?.96:1.44)
  const length=p.nose+p.tail
  const floor=p.floor??(car.wing?.048:.143)
  const single=p.single||p.kind==='cart'
  const saloon=p.kind==='car'||car.model==='su7'
  const front=zones[0],rear=zones[2]
  const planes=[]
  const face=(x,y,z,h,shell=0)=>{
    const scale=1/sqrt(x*x+y*y+z*z)
    const a=(r[0]*x+r[1]*y+r[2]*z)*scale
    const b=(r[3]*x+r[4]*y+r[5]*z)*scale
    const c=(r[6]*x+r[7]*y+r[8]*z)*scale
    planes.push({a,b,c,d:-scale*h-a*f.x-b*f.y-c*f.z,shell})
  }
  const points=[]
  const flank=[1,3].map(k=>max(...zones[k].rails.map(q=>
    min(q.reach,width)-q.bend+q.dir*(q.dx||0))))
  const sides=single?.46:car.wing?.68:1
  for(const [k,z] of [front,rear].entries()){
    for(const q of z.rails){
      if(q.reach<=0)continue
      const s=q.reach-q.bend-q.dir*(q.trim||0)+z.dir*(q.ds||0)
      const x=q.x+(q.dx||0)
      if(car.wing&&(!k&&abs(x)>.23||k&&abs(x)>.53))continue
      const setback=saloon?k?.128:.149:.065
      const px=max(-flank[1]*sides,min(flank[0]*sides,x))
      points.push([px,-z.dir*max(.01,s-setback)])
    }
  }
  for(const k of [1,3])for(const q of zones[k].rails){
    if(abs(q.s)>length*(car.wing?.21:.277))continue
    points.push([q.dir*(min(q.reach,width)*sides-q.bend)+(q.dx||0),-q.s-(q.ds||0)])
  }
  const cut=min(.048,width*.099)
  face(0,-1,0,-floor)
  if(saloon){
    // Include sloping glazing, roof rails and the outer edges of the
    // front compartment. A fragment can slide up the cowl or off a sill.
    face(0,1,0,roof*.998,.024)
    for(const d of [-1,1]){
      face(d,.28*width/roof,0,1.156*width,.052)
      face(d,1.18*width/roof,0,1.851*width,.065)
    }
    face(0,1,-.98*roof/p.nose,roof*1.09,.31)
    face(0,1,-.34*roof/p.nose,roof*.832,.291)
    face(0,1,.78*roof/p.tail,roof*1.23,.08)
  }else face(0,1,0,roof*(car.wing?.58:single?.58:.87))
  for(const [x,z] of directions){
    let h=0
    for(const v of points)h=max(h,x*v[0]+z*v[1])
    // Small fragments see the outer trim. Mounts use the load-bearing
    // structure behind it, leaving room for brackets on the mounting face.
    face(x,0,z,max(.025,h-cut),saloon?.067+.154*abs(z):cut+.044)
  }
  return planes
}

export function parentSurface(car){
  const old=car.returnSurface
  if(old&&old.step===car.steps)return old
  const f=base(car),body=chassis(car,f)
  const planes=build(car,f)
  const {lid,fascia,zones}=car.structure
  const o={body,planes,frame:f,lid:lid??(fascia&&railLid(zones[0],fascia)),step:car.steps,previous:old?.planes,
    radius:Math.hypot(max(car.p.nose,car.p.tail),car.p.width,car.p.height||1.5)+.2}
  car.returnSurface=o
  return o
}

// Bolted parts do not share the continuous folding field. A grille can
// catch on a lamp that is still mounted, even behind the outer sheet.
export function fixedFitting(pose,cell){
  const r=pose.r
  const planes=[]
  for(const {x,y,z,h} of supports(cell)){
    const a=r[0]*x+r[1]*y+r[2]*z
    const b=r[3]*x+r[4]*y+r[5]*z
    const c=r[6]*x+r[7]*y+r[8]*z
    planes.push({a,b,c,d:-h-a*pose.x-b*pose.y-c*pose.z,shell:0})
  }
  return {body:pose,planes,radius:.5*Math.hypot(...cell.size)+.01}
}

// Fixed poses last one integration step. Keep a conservative 3-axis
// mask for the small parts and chips that visit them repeatedly. Each
// bit has exactly the same order as the full fixture list. Wrapping can
// add candidates, never remove a possible contact. A large part or a
// vehicle with a longer fixture list still takes the exhaustive path.
const windowRadius=.24
function fixedBins(list,pad){
  const bins=new Int32Array(96)
  function axis(base,x,r,bit){
    const first=Math.floor((x-r)*4),last=min(first+31,Math.floor((x+r)*4))
    for(let k=first;k<=last;k++)bins[base+(k&31)]|=bit
  }
  for(let i=0;i<list.length;i++){
    const {body,radius}=list[i],d=radius+pad+1e-7
    axis(0,body.x,d,1<<i)
    axis(32,body.z,d,1<<i)
    axis(64,body.y,d,1<<i)
  }
  return bins
}
function nearby(bins,p){
  return bins[Math.floor(p.x*4)&31]&bins[32+(Math.floor(p.z*4)&31)]&bins[64+(Math.floor(p.y*4)&31)]
}
export function fixedContacts(owner,p,shape,pad,hit,resolve){
  const list=owner.fixed
  if(!list?.length)return
  if(list.length<5||list.length>32||shape&&(shape.radius??=.5*Math.hypot(...shape.size))>windowRadius){
    for(const q of list){
      const d=inside(q,p,shape,pad,hit)
      if(d>0&&resolve(d,q.body)===false)return
    }
    return
  }
  const bins=shape?(owner.partBins??=fixedBins(list,windowRadius)):(owner.chipBins??=fixedBins(list,0))
  let mask=nearby(bins,p)
  while(mask){
    const i=31-Math.clz32(mask&-mask),q=list[i]
    mask&=mask-1
    const d=inside(q,p,shape,pad,hit)
    if(!d)continue
    const {x,y,z}=p
    if(resolve(d,q.body)===false||i===31)return
    // A projection can carry the centre into another fixture's cells.
    if(p.x!==x||p.y!==y||p.z!==z)mask=nearby(bins,p)&(-1<<(i+1))
  }
}

// Return the separating plane with the shortest correction. Reject using
// the bounding sphere before asking for exact supports of large assemblies.
export function inside(owner,p,shape,pad,out,hint){
  const {planes,body}=owner
  const r=shape?(shape.radius??=.5*Math.hypot(...shape.size)):0
  const span=owner.radius+r
  if(abs(p.x-body.x)>span||abs(p.z-body.z)>span||abs(p.y-body.y)>span)return 0
  let best=Infinity,index=-1
  if(shape){
    let furthest=-Infinity,lead=0
    for(let k=0;k<planes.length;k++){
      const {a,b,c,d}=planes[k],v=a*p.x+b*p.y+c*p.z+d
      if(v>pad+r)return 0
      if(v>furthest){furthest=v;lead=k}
    }
    if(!planes.length)return 0
    const f=planes[lead]
    best=-gap(p,shape,f.a,f.b,f.c,f.d-pad,out)
    if(best<=0)return 0
    index=lead
    // An actual material point bounds the minimum projection on every
    // remaining face. Only skip a face that cannot separate the whole
    // part or win even a tie, allowing for a different summation order.
    const x=out.i,y=out.j,z=out.k
    for(let k=0;k<planes.length;k++){
      if(k===lead)continue
      const {a,b,c,d}=planes[k]
      const v=p.x*a+p.y*b+p.z*c+(d-pad)
      if(v<=0&&v+a*x+b*y+c*z< -best-1e-10)continue
      const depth=-gap(p,shape,a,b,c,d-pad)
      if(depth<=0)return 0
      if(depth<best||depth===best&&k<index){best=depth;index=k}
    }
    if(index!==lead){
      const {a,b,c,d}=planes[index]
      gap(p,shape,a,b,c,d-pad,out)
    }
  }else{
    // A chip often stays beyond the same face for many ticks. Only
    // short-circuit on separation using this step's plane and padding.
    // The full walk preserves the contact order and all ties at seams.
    const {x,y,z}=p,f=hint&&planes[hint.lastFace]
    if(f&&pad+f.shell-f.d-f.a*x-f.b*y-f.c*z<=0)return 0
    for(let k=0;k<planes.length;k++){
      const {a,b,c,d,shell}=planes[k]
      const depth=pad+shell-d-a*x-b*y-c*z
      if(depth<=0){
        if(hint)hint.lastFace=k
        return 0
      }
      if(depth<best){best=depth;index=k}
    }
    if(index<0)return 0
    if(hint)hint.lastFace=index
    out.i=out.j=out.k=0
  }
  const {a,b,c}=planes[index]
  out.a=a;out.b=b;out.c=c;out.face=index
  return best
}

// Relative velocity at the actual support point, including body rotation.
// During crush the panel can recede faster than the vehicle centre. A
// bracket wedged against a fixed wall should not get a fresh launch impulse
// from the original collision at every step.
function approach(owner,f,hit,dt){
  const b=owner.body
  const x=f.x+hit.i,y=f.y+hit.j,z=f.z+hit.k
  const i=x-b.x,j=y-b.y,k=z-b.z
  const u=b.vx+j*-b.wz+b.wy*k,v=b.vy+b.wz*i-b.wx*k,w=b.vz+b.wx*j-b.wy*i
  const speed=hit.a*u+hit.b*v+hit.c*w
  const prev=owner.previous?.[hit.face],now=owner.planes[hit.face]
  if(!prev)return speed
  const change=((prev.a-now.a)*x+(prev.b-now.b)*y+(prev.c-now.c)*z+prev.d-now.d)/dt
  return min(speed+.32,max(-34,change))
}


// Once the normal clearance is known, search the tangent plane for a
// position that is also above the road and outside adjacent obstacles.
// The normal clearance is kept throughout. In a tight corner this lets
// a part slide toward the open end rather than oscillating between faces.
function escape(p,shape,ground,a,b,c,d,limit,result){
  let x=a*d,y=b*d,z=c*d
  const plane=p.plane
  const surfaces=p.slot?.faces
  const caps=surfaces?.map(n=>max(0,gap(p,shape,n.a,n.b,n.c,n.d-.003)))
  const test=plane&&(plane.faces.length||plane.solids?.length)
  const trial={r:p.r},hit={}
  let error=0
  for(let pass=0;pass<4;pass++){
    if(surfaces)for(let k=0;k<surfaces.length;k++){
      const top=surfaces[k]
      const over=-caps[k]-top.a*x-top.b*y-top.c*z
      if(over>0){
        const q=top.a*a+top.b*b+top.c*c
        const t=1-q*q
        if(t<1e-6)return Infinity
        x+=(top.a-q*a)*over/t;y+=(top.b-q*b)*over/t;z+=(top.c-q*c)*over/t
      }
    }
    if(y<ground){
      const l=a*a+c*c
      if(l<1e-7)return Infinity
      const k=b*(y-ground)/l
      x+=a*k;z+=c*k;y=ground
    }
    if(x*x+y*y+z*z>=limit*limit)return Infinity
    if(!test)break
    trial.x=p.x+x;trial.y=p.y+y;trial.z=p.z+z
    error=shellContact(trial,shape,plane,.006,hit)
    if(error<.00002)break
    const q=a*hit.a+b*hit.b+c*hit.c
    // Sliding on the road leaves only the tangent common to both
    // surfaces. Project on it if the next correction would dig in.
    if(y<=ground+.00002&&hit.b<b*q){
      const m=c*hit.a-a*hit.c
      if(abs(m)<.00001)return Infinity
      x+=c*error/m;z-=a*error/m
    }else if(q>=0){
      x+=hit.a*error;y+=hit.b*error;z+=hit.c*error
    }else{
      const l=1-q*q
      if(l<1e-7)return Infinity
      x+=(hit.a-q*a)*error/l
      y+=(hit.b-q*b)*error/l
      z+=(hit.c-q*c)*error/l
    }
  }
  const cost=sqrt(x*x+y*y+z*z)
  if(error>.0001||cost>=limit||y<ground-.00002)return Infinity
  if(surfaces?.some((n,i)=>n.a*x+n.b*y+n.c*z< -caps[i]-.001))return Infinity
  result.x=x/cost;result.y=y/cost;result.z=z/cost
  return cost
}

// A few rim samples on the fragment can all be clear while a long edge
// slices the tread. Compare the support of the actual cloud to a common
// tangent of the finite wheel, including both ends and shoulder normals.
export function againstWheel(p,shape,wheels,pad,out,floor=-Infinity){
  const span=shape.radius??=.5*Math.hypot(...shape.size)
  let depth=0,clearance
  const path={}
  for(const w of wheels){
    const x=p.x-w.x,y=p.y-w.y,z=p.z-w.z
    const r=w.radius,half=w.half+pad
    // The brake housing turns and leans with the hub, but does not
    // spin with the tread. Its inboard projection recedes as the lip folds.
    const guard=w.w?.guard
    const reachIn=guard?max(half,guard[0]-(w.w.duct||0)+pad):half
    const reach=span+sqrt(reachIn*reachIn+r*r)+pad
    if(x*x+y*y+z*z>reach*reach)continue
    const {a,b,c}=w
    const ax=x*a+y*b+z*c
    if(abs(ax)>span+reachIn)continue
    const d=x-a*ax,e=y-b*ax,h=z-c*ax
    const length=sqrt(d*d+e*e+h*h)
    if(length>r+pad+span)continue
    let best=-Infinity,nx,ny,nz,off,tx,ty,tz,fallback=0
    function axis(i,j,k,radius){
      const g=-i*w.x-j*w.y-k*w.z-radius
      const q=gap(p,shape,i,j,k,g)
      if(q>=0){best=q;return true}
      if(q<=best)return false
      if(floor===-Infinity){
        best=q;nx=tx=i;ny=ty=j;nz=tz=k;off=g
        return false
      }
      clearance??=floor-(gap(p,shape,0,1,0,-p.y-2*span)+p.y+2*span)
      const cost=escape(p,shape,clearance,i,j,k,-q,-best,path)
      if(cost<-best){
        best=-cost;nx=i;ny=j;nz=k;off=g
        tx=path.x;ty=path.y;tz=path.z
      }else if(best===-Infinity&&(!fallback||q>fallback)){
        fallback=q;nx=tx=i;ny=ty=j;nz=tz=k;off=g
      }
      return false
    }
    const sign=ax<0?-1:1
    const side=guard?-w.w.side:0
    if(axis(a*sign,b*sign,c*sign,sign===side?reachIn:half))continue
    if(axis(-a*sign,-b*sign,-c*sign,-sign===side?reachIn:half))continue
    let u,v,t
    if(length>1e-7){
      u=d/length;v=e/length;t=h/length
    }else{
      // The contact is on the axis. Any unit tangent is valid, but
      // world up is not one when a loose wheel falls onto its side.
      const s=abs(a)>.64?1/sqrt(a*a+c*c):1/sqrt(b*b+c*c)
      if(abs(a)>.64){u=-c*s;v=0;t=a*s}
      else {u=0;v=-c*s;t=b*s}
    }
    // Common tangent from the shoulder to the smaller duct rim keeps
    // clearance at the tread, instead of widening the tyre to the ground.
    const dh=reachIn-half,dr=guard?r-guard[1]:0
    const inv=dh>0&&dr>0?1/sqrt(dh*dh+dr*dr):0
    const radial=(x,y,z)=>axis(x,y,z,r+pad)||!!inv&&axis(
      (dh*x+dr*a*side)*inv,(dh*y+dr*b*side)*inv,(dh*z+dr*c*side)*inv,
      (dh*(r+pad)+dr*half)*inv)
    if(radial(u,v,t))continue
    // Rotate away from the centroid toward a long housing's nearest edge.
    const l=b*t-c*v,m=c*u-a*t,n=a*v-b*u
    for(let k=1;k<7;k++){
      const i=directions[k][0],j=directions[k][1]
      if(radial(u*i+l*j,v*i+m*j,t*i+n*j)||
        radial(u*i-l*j,v*i-m*j,t*i-n*j))break
    }
    if(best===-Infinity)best=fallback
    if(best>=0||-best<=depth)continue
    gap(p,shape,nx,ny,nz,off,out)
    out.a=tx;out.b=ty;out.c=tz;out.wheel=w
    depth=-best
  }
  return depth
}

// A folding strut can stop at a wall before the sprung mass. Use the
// actual hub sweep, bounded by its incoming speed, rather than launching
// a loose part at the speed of a chassis still moving behind the wheel.
export function treadSpeed(h,n,dt){
  const {w}=h
  const speed=(h.vx||0)*n.a+(w.dy||0)*n.b+(h.vz||0)*n.c
  if(w.free||w.prevX===undefined||h.bed===undefined)return speed
  const travel=((h.x-w.prevX)*n.a+(h.z+w.prevS)*n.c)/dt+(w.dy||0)*n.b
  return min(speed+.32,max(-34,travel))
}
function movePart(f,depth,hit,relative,limit,body=null){
  const {i,j,k,a,b,c}=hit
  const dv=relative-
    a*(f.vx+f.wy*k-f.wz*j)-b*(f.vy+f.wz*i-f.wx*k)-c*(f.vz+f.wx*j-f.wy*i)
  if(dv>0){
    // Apply sliding friction in the moving socket's frame. Friction
    // against the road frame would brake a carried part a second time.
    let seat=null
    if(body&&f.slot){
      const x=f.x+i-body.x,y=f.y+j-body.y,z=f.z+k-body.z
      seat={u:body.vx+body.wy*z-body.wz*y,v:body.vy+body.wz*x-body.wx*z,
        w:body.vz+body.wx*y-body.wy*x}
    }
    f.impulse(hit,a,b,c,seat?.34:0,1.03*dv,Infinity,seat,.03)
    f.impact=max(f.impact,dv)
  }
  if(depth>.0002){
    f.rest=false;f.quiet=0
    const t=min(depth,limit)
    f.x+=a*t;f.y+=b*t;f.z+=c*t
  }
}
// A detached wheel can fall onto a plate that is already on the road.
// Check the actual unconstrained contact first. If the reaction would
// push the plate through the road, transfer the load to the road through
// the plate. This can tip the wheel over its edge. Do not slide a whole
// plate across half a tyre in one frame to clear a descending sidewall.
function bearWeight(f,wheels,dt){
  const {shape,hit}=f
  const d=againstWheel(f,shape,wheels,.006,hit)
  if(!d||hit.b>-.35)return false
  const h=hit.wheel,b=h.w.free
  if(!b?.r)return false
  const low=gap(f,shape,0,1,0,-f.floorY)
  if(low>.004||low+hit.b*d>.0005)return false
  const lift=(d+min(0,-low))/-hit.b
  if(lift<=0)return false
  // Multiple independently simulated shards can support one tyre.
  // They must not each raise it by the entire gap on the same tick.
  if(b.liftLeft<=0)return false
  const dz=min(lift,f.rollingGap,b.liftLeft??Infinity)
  if(!dz)return true
  if(b.liftLeft!=null)b.liftLeft-=dz
  const point={x:f.x+hit.i,y:f.y+hit.j,z:f.z+hit.k}
  const ground={im:0,vx:0,vy:0,vz:0,wx:0,wy:0,wz:0}
  const mass=1/b.im
  if(!f.supported){
    support(b,ground,point,-hit.a,-hit.b,-hit.c,min(.004,d),dt,
      mass*7300,mass*355,.26,mass*min(1.6,-min(0,b.vy)+.28))
    f.supported=true
  }
  b.y+=dz;h.y=b.y
  h.w.y=b.y-h.w.radius;h.w.dy=b.vy
  h.vx=b.vx;h.vz=b.vz
  f.rollingGap-=dz
  if(dz>.0005){b.rest=false;b.quiet=0}
  return true
}

// The lighting recess sits between the radiator crossmember and the
// underside of the live lid. The convex exterior alone would project
// a severed projector straight up through the sheet. Keep the opening
// clear at the front and to the side until the whole piece has exited.
export function socket(owner,f){
  if(!f.recess||!owner.lid?.cols)return null
  const {frame,lid}=owner
  const {nodes,cols}=lid
  const p=local(frame,f),r=frame.r
  const wide=max(abs(nodes[0].x),abs(nodes[cols-1].x))
  const radius=f.shape.radius??=.5*Math.hypot(...f.shape.size)
  // Use the nearer pair on the moving leading seam rather than a
  // clearance based on the undeformed front of the car.
  const k=max(0,min(cols-1,(.5+.5*p.x/wide)*(cols-1)))
  const i=min(cols-2,Math.floor(k))
  const a=nodes[nodes.length-cols+i],b=nodes[nodes.length-cols+i+1]
  const t=k-i
  const rim=(a.s+a.ds)*(1-t)+(b.s+b.ds)*t
  const h=(a.y+a.dy)*(1-t)+(b.y+b.dy)*t
  if(abs(p.x)>wide+.12+radius||-p.z>rim+.12+radius||p.z>-.35*rim||p.y+radius<f.recess.sill-.07){
    f.recess=null
    return null
  }
  // Leave room for local yielding of the lip as the mounting ears bend.
  const low=f.recess.sill,high=max(f.recess.top,h-.031)
  const u=r[1],v=r[4],w=r[7],q=u*frame.x+v*frame.y+w*frame.z
  const stop={a:u,b:v,c:w,d:-q-low,shell:0}
  const roof={a:-u,b:-v,c:-w,d:q+high}
  const bay={planes:[...owner.planes,stop],body:owner.body,radius:owner.radius,
    frame,previous:owner.previous}
  const faces=[roof]
  const {side,inner,depth}=f.recess
  if(side&&inner>0){
    // Tapered radiator bracket inside the lamp bay. It opens towards
    // the nose, so a part can cross the car only in front of the frame.
    const inv=.70710678,lip=inner+rim-.64*depth
    const a=(r[0]*side-r[2])*inv,b=(r[3]*side-r[5])*inv,c=(r[6]*side-r[8])*inv
    faces.push({a,b,c,d:-lip*inv-a*frame.x-b*frame.y-c*frame.z})
    // Return flange between the back of the lamp and the wheel liner.
    const wall=rim-max(.18,.86*depth)
    faces.push({a:-r[2],b:-r[5],c:-r[8],d:r[2]*frame.x+r[5]*frame.y+r[8]*frame.z-wall})
  }
  if(side&&p.y+radius>low+.034){
    // The shoulder returns around the outer corner of the light. Slide
    // along the lip toward the open front before rolling off the side.
    const tip=nodes[nodes.length-(side>0?1:cols)]
    const edge=tip.s+tip.ds,lip=f.recess.width
    // Once the centre has passed the outboard edge of the flange,
    // the lip can no longer draw a loose piece back across the tread.
    if(side*p.x<lip&&-p.z-radius<edge+.018){
      const scale=.70710678
      const a=(-r[0]*side-r[2])*scale,b=(-r[3]*side-r[5])*scale,c=(-r[6]*side-r[8])*scale
      faces.push({a,b,c,d:(lip-edge)*scale-a*frame.x-b*frame.y-c*frame.z})
    }
  }
  return {bay,faces}
}

// A bumper skin unclips below the folded leading edge. Preserve its
// route under the hem while the barrier is still pinching it. A closed
// convex body instead ejects the cover through the lid or windscreen.
export function apron(owner,f){
  if(f.cleared)return null
  const {lid,frame}=owner
  const {nodes,cols}=lid,r=frame.r,p=local(frame,f)
  const wide=nodes[cols-1].x
  const radius=f.shape.radius??=.5*Math.hypot(...f.shape.size)
  const u=max(0,min(1,.5+.5*p.x/wide))*(cols-1)
  const i=min(cols-2,Math.floor(u)),t=u-i
  const a=nodes[nodes.length-cols+i],b=nodes[nodes.length-cols+i+1]
  const edge=(a.s+a.ds)*(1-t)+(b.s+b.ds)*t
  const height=(a.y+a.dy)*(1-t)+(b.y+b.dy)*t
  if(abs(p.x)>wide+.035+radius||-p.z>edge+.075+radius||
    p.z>-.43*edge||p.y>height+.059+radius){
    f.cleared=true
    return null
  }
  const barrier=max(nodes[i].s+.05,edge-min(.38,.5*radius+.15))
  const high=height-.056
  const stop={a:-r[2],b:-r[5],c:-r[8],d:r[2]*frame.x+r[5]*frame.y+r[8]*frame.z-barrier}
  const roof={a:-r[1],b:-r[4],c:-r[7],d:r[1]*frame.x+r[4]*frame.y+r[7]*frame.z+high}
  const bay={planes:[...owner.planes,stop],body:owner.body,frame,previous:owner.previous,radius:owner.radius}
  return {bay,faces:[roof]}
}

export function roofDepth(f,pad,hit){
  if(!f.slot)return 0
  let best=0,face
  for(const n of f.slot.faces){
    const d=-gap(f,f.shape,n.a,n.b,n.c,n.d-pad)
    if(d>best){best=d;face=n}
  }
  if(face){
    const {a,b,c,d}=face
    gap(f,f.shape,a,b,c,d-pad,hit)
    hit.a=a;hit.b=b;hit.c=c
  }
  return best
}

function canopy(owner,f,dt){
  const hit=f.hit,d=roofDepth(f,.003,hit)
  if(d<=0)return
  const body=owner.body
  const i=f.x+hit.i-body.x,j=f.y+hit.j-body.y,k=f.z+hit.k-body.z
  const u=body.vx+body.wy*k-body.wz*j
  const v=body.vy+body.wz*i-body.wx*k
  const w=body.vz+body.wx*j-body.wy*i
  const normal=u*hit.a+v*hit.b+w*hit.c
  movePart(f,d,hit,normal,f.lipGap,body)
  f.lipGap=max(0,f.lipGap-d)
}

export function returnContact(owner,f,dt,wheels){
  const {hit,shape}=f
  if(owner.fixed&&f.fixedGap>0)fixedContacts(owner,f,shape,.003,hit,(d,b)=>{
    const speed=hit.a*b.vx+hit.b*b.vy+hit.c*b.vz
    movePart(f,d,hit,f.seated||d>.013?min(speed,0):speed,f.fixedGap)
    f.fixedGap=max(0,f.fixedGap-d)
    return f.fixedGap>0
  })
  const shell=f.slot?.bay??owner
  const depth=inside(shell,f,shape,.003,hit)
  // At the instant a clip tears the mating surfaces can still overlap.
  // They have already exchanged their impulse while the part was carried.
  // Allow slip out of this recess without a second launch off an inclined
  // support. A later return from free flight sees the full relative speed.
  if(f.seated===undefined)f.seated=depth>.008
  if(!depth)f.seated=false
  if(depth&&f.recovery>0){
    const normal=approach(shell,f,hit,dt)
    movePart(f,depth,hit,f.seated?min(0,normal):normal,f.recovery,shell.body)
    f.recovery=max(0,f.recovery-depth)
  }
  if(wheels.some(h=>h.w.free)&&bearWeight(f,wheels,dt))return
  // Inside the headlamp aperture there is an arch liner between the
  // tyre and the housing. A part outside the aperture can touch rubber.
  let tread=againstWheel(f,shape,wheels,f.slot?.026:.009,hit,f.floorY)
  if(f.slot&&tread>f.rollingGap+.001){
    // The flange can give under a pinching tyre. If its preferred
    // tangent demands a larger correction than this step can supply,
    // allow the liner to fold around the piece instead of feeding the
    // piece through the wheel. The barrier and road remain hard limits.
    const trial={...f,slot:null},short={}
    const d=againstWheel(trial,shape,wheels,.026,short,f.floorY)
    if(d>0&&d+.001<tread){
      tread=d
      Object.assign(hit,short)
      f.lipGap=0
    }
  }
  if(tread){
    const w=hit.wheel
    movePart(f,tread,hit,treadSpeed(w,hit,dt),f.rollingGap)
    f.rollingGap=max(0,f.rollingGap-tread)
  }
  if(f.slot&&f.lipGap>0){
    const x=f.x,y=f.y,z=f.z
    canopy(owner,f,dt)
    if(x===f.x&&y===f.y&&z===f.z)return
    // A yielding panel must not close a hard clearance that was
    // satisfied immediately before the panel correction.
    const limit=(d)=>{
      const n=(x-f.x)*hit.a+(y-f.y)*hit.b+(z-f.z)*hit.c
      if(d>0&&n>0){
        const t=min(1,d/n)
        f.x+=(x-f.x)*t;f.y+=(y-f.y)*t;f.z+=(z-f.z)*t
      }
    }
    limit(againstWheel(f,shape,wheels,.020,hit))
    if(f.plane)limit(shellContact(f,shape,f.plane,.004,hit))
  }
}

// A return surface lasts for one integration step. Bin its CURRENT
// bonnet quads in local X and Z. Wrapping may add a candidate but cannot
// exclude one. Query and resolve the exact triangles in row order.
function lidIndex({nodes,cols}){
  const count=nodes.length-cols,words=Math.ceil(count/32)
  const bins=new Uint32Array(64*words)
  function mark(j,axis,lo,hi){
    const begin=Math.floor(lo*8),end=min(begin+31,Math.floor(hi*8))
    for(let k=begin;k<=end;k++)bins[(axis+(k&31))*words+(j>>>5)]|=1<<(j&31)
  }
  for(let i=0;i<count;i++){
    if((i+1)%cols===0)continue
    const a=nodes[i],b=nodes[i+1],c=nodes[i+cols],d=nodes[i+cols+1]
    const ax=a.x+a.dx,bx=b.x+b.dx,cx=c.x+c.dx,dx=d.x+d.dx
    const az=-a.s-a.ds,bz=-b.s-b.ds,cz=-c.s-c.ds,dz=-d.s-d.ds
    mark(i,0,min(ax,bx,cx,dx),max(ax,bx,cx,dx))
    mark(i,32,min(az,bz,cz,dz),max(az,bz,cz,dz))
  }
  return {words,bins}
}

// Narrow phase for small fragments glancing off the live bonnet. The
// coarse load-bearing hull does not include the fold above a lamp. Sample
// the CURRENT node triangles (they may have shifted in all three axes).
// Keep the underside open below the thin contact band.
function lidContact(owner,p,pad,hit){
  const {frame,lid}=owner
  const {x,y,z}=local(frame,p)
  if(y<.24||z>=0)return 0
  const {nodes,cols}=lid
  let best=0,u,v
  const {words,bins}=owner.lidIndex??=lidIndex(lid)
  const sx=(Math.floor(x*8)&31)*words,sz=((Math.floor(z*8)&31)+32)*words
  let word=0,mask=0
  while(word<words||mask){
    if(!mask){
      mask=bins[sx+word]&bins[sz+word]
      word++
      if(!mask)continue
    }
    const i=word*32-1-Math.clz32(mask&-mask)
    mask&=mask-1
    const a=nodes[i],b=nodes[i+1],c=nodes[i+cols],d=nodes[i+cols+1]
    const ax=a.x+a.dx,bx=b.x+b.dx,cx=c.x+c.dx,dx=d.x+d.dx
    if(x<min(ax,bx,cx,dx)||x>max(ax,bx,cx,dx))continue
    const az=-a.s-a.ds,bz=-b.s-b.ds,cz=-c.s-c.ds,dz=-d.s-d.ds
    if(z<min(az,bz,cz,dz)||z>max(az,bz,cz,dz))continue
    for(let j=0;j<2;j++){
      const f=j?d:a,px=j?dx:ax,pz=j?dz:az
      const m=bx-px,n=bz-pz,q=cx-px,r=cz-pz
      const det=m*r-n*q
      if(abs(det)<1e-7)continue
      const s=((x-px)*r-(z-pz)*q)/det,t=((z-pz)*m-(x-px)*n)/det
      if(s<0||t<0||s+t>1)continue
      const h=f.y+f.dy,g=b.y+b.dy-h,k=c.y+c.dy-h
      const gap=h+g*s+k*t-y
      if(gap>pad+.058||gap< -pad*3)continue
      const l=(k*n-g*r)/det,w=(g*q-k*m)/det
      const scale=1/sqrt(1+l*l+w*w)
      if(scale<.32)continue
      const depth=pad+gap*scale
      if(depth<=best)continue
      best=depth;u=l;v=w
    }
  }
  if(!best)return 0
  const r=frame.r,k=1/sqrt(1+u*u+v*v)
  hit.a=(u*r[0]+r[1]+v*r[2])*k
  hit.b=(u*r[3]+r[4]+v*r[5])*k
  hit.c=(u*r[6]+r[7]+v*r[8])*k
  hit.i=hit.j=hit.k=0
  hit.face=-1
  return best
}

// A chip may graze a protruding fitting without ever crossing the hull.
function chipImpact(p,depth,hit,speed){
  const {a,b,c}=hit
  const dv=speed-p.vx*a-p.vy*b-p.vz*c
  if(dv>0){
    const j=(1+p.bounce*.58)*dv
    p.vx+=a*j;p.vy+=b*j;p.vz+=c*j
    p.spin*=.81
  }
  p.x+=a*depth;p.y+=b*depth;p.z+=c*depth
  if(p.asleep){p.asleep=p.grounded=false;p.contacts=0}
}
export function returnChip(owner,p,pad,hit,dt){
  const depth=inside(owner,p,null,pad,hit,p)
  let changed=false
  if(depth>1e-6){
    if(p.inSocket===undefined)p.inSocket=p.age<=dt&&depth>pad*.4
    // A chip seated between loaded surfaces already has a launch velocity.
    const v=approach(owner,p,hit,dt)
    chipImpact(p,depth,hit,p.inSocket?min(0,v):v)
    changed=true
  }else p.inSocket=false
  // Allow the thickness of the adjoining body seam above a housing.
  if(owner.fixed)fixedContacts(owner,p,null,pad+.004,hit,(d,b)=>{
    if(d<=1e-6)return
    const v=hit.a*b.vx+hit.b*b.vy+hit.c*b.vz
    chipImpact(p,d,hit,p.age<=dt||d>pad?min(0,v):v)
    changed=true
  })
  if(owner.lid?.cols){
    // Account for the outer skin and the thickness above the node layer.
    const d=lidContact(owner,p,pad+.012,hit)
    if(d>1e-6){
      const v=approach(owner,p,hit,dt)
      chipImpact(p,d,hit,p.age<=dt||d>pad?min(0,v):v)
      changed=true
    }
  }
  return changed
}
