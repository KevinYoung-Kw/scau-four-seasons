// SPDX-License-Identifier: MIT
import {missingWing} from './wing.mjs'
import {mountTravel} from './material.mjs'
import {subdivisions} from './structure.mjs'
// Simultaneous planar contact between two crush structures. The two
// velocities are evaluated at the same point. Each impulse is applied
// once to each chassis with opposite sign, including friction. An end in
// the crush lattice also receives its work-conjugate inward component.
const {abs,min,max,sin,cos,floor}=Math
const clamp=(x,l,h)=>min(h,max(l,x))

function body(car){
  return {car,c:cos(car.yaw),d:sin(car.yaw),u:car.u,v:car.v,rate:car.rate,
    dp:car.dp,dr:car.dr,du:0,dv:0,da:0,pitch:0,roll:0}
}
function connect(b,x,s,nx,ns){
  const {car,c,d}=b,p=car.p
  const dx=x-car.x,ds=s-car.s
  const rx=c*nx-d*ns,rs=c*ns+d*nx
  const lat=c*dx-d*ds,fwd=c*ds+d*dx
  const arm=rx*fwd-rs*lat,tangent=rx*lat+rs*fwd
  const port={b,rx,rs,lat,fwd,arm,tangent,sites:[],pitch:0,roll:0,
    bottom:0,top:max(.025,car.fall?.y??p.h),
    normal:1/p.mass+arm*arm/p.yawI,drag:1/p.mass+tangent*tangent/p.yawI}
  if(car.fall)return port
  const side=abs(rx)>abs(rs)
  const axis=side?rx:rs
  const z=car.structure.zones[(side?1:0)+(axis>0?2:0)]
  const cross=side?fwd+car.cg:lat
  const u=clamp(.5+.5*(cross-z.center)/z.span,0,1)*(z.count-1)
  const i=min(z.count-2,floor(u))
  port.zone=z
  z.awake=max(z.awake,90)
  const freeWing=car.wing&&!side&&axis<0
  const motion=car.y+fwd*car.pitch+lat*car.roll
  let weight=0,low=0,high=0
  for(const j of [i,i+1]){
    const q=z.rails[j]
    const w=1-abs(u-j)
    if(w<1e-6||q.reach<=0)continue
    if(freeWing&&missingWing(car,q.x))continue
    let y0=motion+q.low+(q.grid[0][0].lift??0)
    let y1=motion+q.high+(q.grid[1][0].lift??0)
    if(y1<y0+.03)y1=y0+.03
    weight+=w
    low+=y0*w;high+=y1*w
    for(const row of q.grid){
      const n=row[0]
      port.sites.push({q,n,w:w*abs(axis),rest:n.q,stop:z.limit+.035,y0,y1})
    }
  }
  // A detached wing no longer carries load. The wheel or upright
  // behind the break still has a vertical contact interval.
  port.bottom=weight?low/weight:motion
  port.top=weight?high/weight:motion+2*p.tyre[0]
  return port
}

// Couple the impact at the common vertical band. Where upper and lower
// rails separate, load the closest pair of edges. A low nose crushing
// a tall side panel should not apply half its force to the belt line.
function pressure(port,y){
  const {car:c}=port.b
  if(c.fall)return
  const m=c.p
  const height=y-c.y
  const brace=m.generic?min(.067*m.base,.48*min(...m.tyre)):.26
  const arm=clamp(m.h-height,-brace,brace)
  port.pitch=arm*port.rs
  port.roll=arm*port.rx
  port.normal+=port.pitch**2/m.pitchI+port.roll**2/m.rollI
  port.drag+=arm**2*(port.rx**2/m.pitchI+port.rs**2/m.rollI)
  for(const s of port.sites){
    const high=clamp((y-s.y0)/(s.y1-s.y0),0,1)
    s.w*=s.n===s.q.grid[1][0]?high:1-high
    s.inv=s.w/port.zone.mass
  }
}

const velocity=p=>{
  const c=p.b.car
  return c.u*p.rx+c.v*p.rs+c.rate*p.arm+c.dp*p.pitch+c.dr*p.roll
}
const slip=p=>{
  const c=p.b.car
  return c.u*p.rs-c.v*p.rx+c.rate*p.tangent+c.dr*p.pitch-c.dp*p.roll
}
function displacement(p){
  const b=p.b
  let dq=b.du*p.rx+b.dv*p.rs+b.da*p.arm+b.pitch*p.pitch+b.roll*p.roll,k=p.normal
  for(const {n,w,rest,inv,stop} of p.sites){
    dq+=w*(n.q-rest)
    if(n.q<stop-1e-6)k+=w*inv
  }
  p.inv=k
  return dq
}
function push(p,impulse,drag,h){
  const {b,rx,rs,arm,tangent}=p,c=b.car,m=c.p
  const u=(rx*impulse+rs*drag)/m.mass,v=(rs*impulse-rx*drag)/m.mass
  const yaw=(impulse*arm+drag*tangent)/m.yawI
  c.u+=u;c.v+=v;c.rate+=yaw
  b.du+=h*u;b.dv+=h*v;b.da+=h*yaw
  if(!c.fall){
    const pitch=(p.pitch*impulse-p.roll*drag)/m.pitchI
    const roll=(p.roll*impulse+p.pitch*drag)/m.rollI
    c.dp+=pitch;c.dr+=roll
    b.pitch+=h*pitch;b.roll+=h*roll
  }
  if(!impulse)return
  for(const site of p.sites){
    const {n,inv,stop}=site
    if(n.q>=stop&&impulse>0)continue
    const dv=inv*impulse
    n.v+=dv
    n.q+=dv*h
    if(n.q>=stop){n.q=stop;n.v=min(n.v,0)}
  }
}
function bind(pair,bodies){
  const {a,b,nx,ns,samples}=pair
  pair.impulse=pair.drag=pair.speed=0
  for(const m of samples){
    m.a=connect(bodies.get(a),m.x,m.s,nx,ns)
    m.b=connect(bodies.get(b),m.x,m.s,-nx,-ns)
    m.y=max(0,.5*(max(m.a.bottom,m.b.bottom)+min(m.a.top,m.b.top)))
    pressure(m.a,m.y)
    pressure(m.b,m.y)
    m.closing=-velocity(m.a)-velocity(m.b)
    m.total=0
    // Stored strain can keep pushing after the rigid velocities match.
    // Only a fraction of the incident speed survives plastic work.
    const peak=c=>c.events.length&&c.steps-c.events.at(-1).step<68?c.events.at(-1).speed:0
    m.returnSpeed=min(2.25,.13*max(m.closing,peak(a),peak(b),0))
    pair.speed=max(pair.speed,m.closing)
  }
}

// Back out the untravelled fraction of the predicted overlap. re-evaluate
// the gap after each constraint since neighbouring stations share nodes.
function project(m,h){
  const {a,b}=m
  const gap=m.goal-displacement(a)-displacement(b)
  if(gap<1e-8&&!m.lambda)return
  const closing=-velocity(a)-velocity(b)
  // Only a small elastic return is possible after both rails bottom.
  const limit=max(0,closing+m.returnSpeed)/(a.normal+b.normal)
  const demand=min(gap/h,max(0,m.closing)+max(.5,m.returnSpeed))
  const change=clamp(.86*demand/(a.inv+b.inv),-m.lambda,limit)
  if(abs(change)<1e-8)return
  m.lambda+=change
  push(a,change,0,h)
  push(b,change,0,h)
}
function support(p,m,nx,ns,share,dt){
  const car=p.b.car
  if(car.fall)return
  const zone=p.zone
  const cap=(zone.side?538:320)*car.structure.frame.mass*share
  const force=min(m.total*(zone.side?.52:.38)/dt,cap)
  const height=m.y-car.y
  const scaled=(car.structure.truss?.driven?.21:1)*force/(p.sites.length?abs(zone.side?p.rx:p.rs):1)
  for(const {q,w,n} of p.sites){
    q.peer={nx,ns,speed:m.closing}
    car.structure.frame.load(q.x,n.y,q.s,p.rx*scaled*w,0,p.rs*scaled*w,true)
  }
  if(!p.sites.length||zone.side)car.structure.frame.load(p.lat,height,p.fwd+car.cg,
    p.rx*force*.46,0,p.rs*force*.46)
  // The same hub stops that limit static-wall travel also bound the
  // motion when a folding rail brings a tyre into the moving contact.
  for(const w of car.wheels){
    if(w.free)continue
    const f=w.f-w.setback
    const half=w.half??(car.wing?(w.front?.145:.195):.141)
    const dx=w.x-p.lat,ds=f-p.fwd
    const along=dx*p.rx+ds*p.rs,across=abs(dx*p.rs-ds*p.rx)
    if(m.y>2*w.radius+w.y+.045||along<0||across>half*abs(p.rs)+w.radius*abs(p.rx)+.049)continue
    const depth=w.radius*abs(p.rs)+half*abs(p.rx)-along
    if(depth<=0)continue
    const {base,width,generic}=car.p
    if(p.rs*(w.front?1:-1)<-.63){
      const k=clamp(depth,0,mountTravel(car.p)-w.mount)
      w.mount+=k;w.belt?.pinch(w,p.rx,p.rs,w.mount)
      w.setback+=w.front?k:-k;w.wear=min(1,w.wear+k*3.7)
    }else if(abs(p.rx)>.63&&p.rx*w.x<=0){
      const k=clamp(depth,0,(generic?width*.213:.116)-w.inset)
      w.inset+=k;w.belt?.pinch(w,p.rx,p.rs,w.inset)
      w.x+=Math.sign(p.rx)*k
      if(!w.side)w.lateral+=Math.sign(p.rx)*k
      w.wear=min(1,w.wear+k*4.2)
    }
  }
}

function deliver(p,other,hit,nx,ns,dt){
  const car=p.b.car,{impulse,drag,speed,x,s}=hit
  car.peakImpact=max(car.peakImpact,speed)
  if(speed>1.3&&(!car.events.length||car.steps-car.events.at(-1).step>75)){
    car.events.push({step:car.steps,speed,x,s,nx,ns,other:other.model,
      y:hit.y,share:other.p.mass/(car.p.mass+other.p.mass)})
    if(car.events.length>16)car.events.shift()
  }
  if(car.fall)return
  car.structure.frame.load(p.lat,hit.y-car.y,p.fwd+car.cg,
    p.rs*drag*.36/dt,0,-p.rx*drag*.36/dt)
}

function resolve(pair,bodies,dt){
  const {a,b,nx,ns}=pair
  if(pair.impulse<1e-7)return
  let x=0,s=0,y=0
  for(const m of pair.samples){
    if(m.total<=0)continue
    const share=m.total/pair.impulse
    x+=share*m.x;s+=share*m.s;y+=share*m.y
    support(m.a,m,nx,ns,share,dt)
    support(m.b,m,-nx,-ns,share,dt)
  }
  pair.x=x;pair.s=s;pair.y=y
  const A=connect(bodies.get(a),x,s,nx,ns),B=connect(bodies.get(b),x,s,-nx,-ns)
  pressure(A,y);pressure(B,y)
  const friction=.34*pair.impulse
  const drag=pair.drag=clamp(-(slip(A)+slip(B))/(A.drag+B.drag),-friction,friction)
  push(A,0,drag,0);push(B,0,drag,0)
  deliver(A,b,pair,nx,ns,dt)
  deliver(B,a,pair,-nx,-ns,dt)
}

export function coupledStep(pairs,walls,dt){
  const bodies=new Map()
  for(const {a,b} of pairs)for(const car of [a,b]){
    if(bodies.has(car))continue
    bodies.set(car,body(car))
    if(!car.fall)for(const z of car.structure.zones)car.structure.begin(car,walls,z,dt)
  }
  for(const pair of pairs)bind(pair,bodies)
  for(const {car} of bodies.values())if(!car.fall)car.structure.truss?.begin()
  const h=dt/subdivisions
  const work=pairs.flatMap(pair=>pair.samples)
  for(let pass=0;pass<subdivisions;pass++){
    for(const b of bodies.values()){
      const {car}=b
      if(!car.fall){
        const s=car.structure
        if(s.truss)s.truss.step(h,subdivisions-pass-1)
        else for(const z of s.zones)if(z.awake)s.integrate(z,h,pass)
      }
      if(pass){
        b.du+=(car.u-b.u)*h
        b.dv+=(car.v-b.v)*h
        b.da+=(car.rate-b.rate)*h
        b.pitch+=(car.dp-b.dp)*h
        b.roll+=(car.dr-b.dr)*h
      }
    }
    for(const m of work){
      m.lambda=0
      m.goal=m.depth-m.closing*h*(subdivisions-1-pass)
    }
    for(let k=0;k<8;k++){
      for(let j=0;j<work.length;j++)project(work[(k+pass)%2?work.length-j-1:j],h)
    }
    for(const pair of pairs)for(const m of pair.samples){
      m.total+=m.lambda
      pair.impulse+=m.lambda
    }
  }
  for(const {car} of bodies.values())if(!car.fall)car.structure.truss?.sync()
  for(const pair of pairs)resolve(pair,bodies,dt)
  for(const b of bodies.values()){
    const {car,c,d}=b,structure=car.structure
    car.x+=c*b.du+d*b.dv;car.s+=c*b.dv-d*b.du
    if(car.fall){
      const f=car.fall
      f.x+=c*b.du+d*b.dv;f.z-=c*b.dv-d*b.du
      f.vx=c*car.u+d*car.v;f.vz=d*car.u-c*car.v
      f.wy=-car.rate
      if(car.speed>.04||abs(car.rate)>.05){f.rest=false;f.quiet=0}
      continue
    }
    // Keep linear momentum in world coordinates when correcting yaw.
    const u=car.u,v=car.v
    car.u=u*cos(b.da)-v*sin(b.da)
    car.v=v*cos(b.da)+u*sin(b.da)
    car.yaw+=b.da
    car.pitch+=b.pitch;car.roll+=b.roll
    for(const z of structure.zones)if(z.awake)structure.resolve(car,z,dt)
    structure.finish(car,walls,dt)
  }
  return bodies
}
