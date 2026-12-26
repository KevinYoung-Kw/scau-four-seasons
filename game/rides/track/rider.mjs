// SPDX-License-Identifier: MIT
// Articulated test ballast for a seated two-wheeler. Masses, dimensions,
// grip limits and padding are estimates for visual prototyping. No injury
// criteria, biomechanical scores or prerecorded crash poses.
import {settleLoad} from './payload.mjs'
import {at,base,chassis,applyLoad,local,exchange,support,response} from './loads.mjs'
import {contactAt,worldPlanes,wheelShapes,tyreDepth} from './contact.mjs'
const {min,max,sqrt,hypot,abs,sin,cos}=Math
const clamp=(a,l,h)=>min(h,max(l,a))
const distance=(p,q)=>hypot(p.x-q.x,p.y-q.y,p.z-q.z)
const signs=[-1,1]

// Intersect two spheres in the plane indicated by the bend direction.
function bend(p,q,l1,l2,x,y,z){
  const length=distance(p,q),u=(q.x-p.x)/length,v=(q.y-p.y)/length,w=(q.z-p.z)/length
  const d=clamp(.5*(length+(l1*l1-l2*l2)/length),.01,length-.01)
  const g=x*u+y*v+z*w
  x-=g*u;y-=g*v;z-=g*w
  const r=sqrt(max(.002,l1*l1-d*d))/max(.0001,hypot(x,y,z))
  return [p.x+u*d+x*r,p.y+v*d+y*r,p.z+w*d+z*r]
}

// Project a rigid length or a range of lengths. The accumulated correction
// in the soft constraints resets once per time step, not once per iteration.
function project(b){
  const {p,q,lo,hi,compliance}=b
  const x=q.x-p.x,y=q.y-p.y,z=q.z-p.z,l=sqrt(x*x+y*y+z*z)
  if(l<1e-6||l>=lo&&l<=hi)return
  const c=(l-(l<lo?lo:hi)-b.lambda*compliance)/(p.im+q.im+compliance)
  b.lambda+=c
  const a=c*p.im/l,d=c*q.im/l
  p.x+=a*x;p.y+=a*y;p.z+=a*z
  q.x-=d*x;q.y-=d*y;q.z-=d*z
}
// The bend has a sign in the transverse frame. A distance limit alone
// cannot distinguish an elbow folding forward from one bending backwards.
function hinge(p,q,t,span,sign,minimum){
  let x=span[1].x-span[0].x,y=span[1].y-span[0].y,z=span[1].z-span[0].z
  const gain=sign/max(.001,hypot(x,y,z))
  x*=gain;y*=gain;z*=gain
  const a=q.x-p.x,b=q.y-p.y,c=q.z-p.z,u=t.x-q.x,v=t.y-q.y,w=t.z-q.z
  const ex=y*c-z*b,ey=z*a-x*c,ez=x*b-y*a
  const error=minimum-ex*u-ey*v-ez*w
  if(error<=0)return
  const ax=y*w-z*v,ay=z*u-x*w,az=x*v-y*u
  const mx=-ax-ex,my=-ay-ey,mz=-az-ez
  const sum=(ax*ax+ay*ay+az*az)*p.im+(ex*ex+ey*ey+ez*ez)*t.im+
    (mx*mx+my*my+mz*mz)*q.im
  const k=min(.035,error/max(.00001,sum))
  p.x+=ax*k*p.im;p.y+=ay*k*p.im;p.z+=az*k*p.im
  q.x+=mx*k*q.im;q.y+=my*k*q.im;q.z+=mz*k*q.im
  t.x+=ex*k*t.im;t.y+=ey*k*t.im;t.z+=ez*k*t.im
}

function pad(p,b,f,x,y,z,depth,dt,mu=.42,k=172000){
  const r=f.r
  return support(p,b,p,r[0]*x+r[1]*y+r[2]*z,r[3]*x+r[4]*y+r[5]*z,
    r[6]*x+r[7]*y+r[8]*z,depth,dt,k,1.65*sqrt(k/p.im),mu,dt*k*.096)
}
function rectangle(p,b,f,a,x0,x1,y0,y1,z0,z1,dt,radius=p.radius){
  function resolve(x,y,z,depth){
    if(dt)return pad(p,b,f,x,y,z,depth,dt)
    // Velocity contacts are evaluated before the joint solve. Enforce
    // the finite padding stop again as the limbs fold against the load.
    const padding=b?.correct ? .001 : .003
    if(depth<=padding)return
    const r=f.r,u=r[0]*x+r[1]*y+r[2]*z,v=r[3]*x+r[4]*y+r[5]*z
    const w=r[6]*x+r[7]*y+r[8]*z
    const q=b?.correct?response(b,p,u,v,w):null
    const d=(depth-padding)*.82/(p.im+(q?.im??0))
    p.x+=d*p.im*u;p.y+=d*p.im*v;p.z+=d*p.im*w
    if(q)b.correct(q,u,v,w,-d)
  }
  const x=a.x-clamp(a.x,x0,x1),y=a.y-clamp(a.y,y0,y1),z=a.z-clamp(a.z,z0,z1)
  const r=hypot(x,y,z)
  if(r<1e-7){
    const d=[a.x-x0,x1-a.x,a.y-y0,y1-a.y,a.z-z0,z1-a.z]
    const i=d.indexOf(min(...d)),s=i%2?1:-1
    resolve(i<2?s:0,i===2||i===3?s:0,i>=4?s:0,radius+d[i])
  }else if(r<radius)resolve(x/r,y/r,z/r,radius-r)
}
function ball(p,b,f,a,x,y,z,r,dt){
  const u=a.x-x,v=a.y-y,w=a.z-z,d=hypot(u,v,w)
  if(d>0&&d<p.radius+r)pad(p,b,f,u/d,v/d,w/d,p.radius+r-d,dt,.34)
}
function hold(p,b,f,a,x,y,z,dt){
  const r=f.r
  const gap=hypot(a.x-x,a.y-y,a.z-z)
  if(gap>.079){p.held=false;return}
  const j=dt*360
  exchange(p,b,p,r[0],r[3],r[6],a.x-x,9300,86,dt,-j,j)
  exchange(p,b,p,r[1],r[4],r[7],a.y-y,9300,86,dt,-j,j)
  exchange(p,b,p,r[2],r[5],r[8],a.z-z,9300,86,dt,-j,j)
}

// Split penetration recovery from physical velocity. A joint or a wall
// can redirect the momentum already supplied by gravity and the contact
// impulses. Correcting an initial overlap must not launch the dummy. Keep
// losses from friction, and distribute only the energy available to the
// nodes whose kinetic energy grew in the projection.
function kinetic(p){return (p.vx*p.vx+p.vy*p.vy+p.vz*p.vz)/p.im}
function splitImpulse(nodes){
  let lost=0,gain=0
  for(const p of nodes){
    const d=kinetic(p)-p.predicted
    if(d>0)gain+=d
    else lost-=d
  }
  if(gain<=lost+1e-9)return
  const fraction=lost/gain
  for(const p of nodes){
    const ke=kinetic(p)
    if(ke<=p.predicted)continue
    const s=sqrt(fraction+(1-fraction)*p.predicted/ke)
    p.vx*=s;p.vy*=s;p.vz*=s
  }
}

export class Rider{
  constructor(car){
    const {seat:[,h,z],grip,foot}=this.fit=car.p.rider
    this.nodes=[]
    this.links=[]
    this.hips=[];this.shoulders=[];this.arms=[];this.legs=[]
    const node=(kg,radius,x,y,z)=>{
      const p={x,y,z,rest:[x,y,z],im:1/kg,radius,vx:0,vy:0,vz:0}
      this.nodes.push(p)
      return p
    }
    const link=(p,q,lo=distance(p,q),hi=lo,compliance=0)=>{
      this.links.push({p,q,lo,hi,compliance,lambda:0})
    }
    // Rotate the torso forward to put distant or low handlebars within
    // the reach of a bent arm without stretching it on the first step.
    const hipY=h+.109
    let lean=clamp((z-grip[2]-.51)*.7+.06,.06,.24)
    const rise=()=>sqrt(.492**2-lean**2)
    while(lean<.345&&hypot(grip[0]-.181,hipY+rise()-grip[1],z-lean-grip[2])>.594)lean+=.004
    const shoulderY=hipY+rise()
    const chest=this.chest=node(11,.136,0,hipY+rise()*.76,z-lean*.76)
    const pelvis=this.pelvis=node(8,.109,0,hipY,z)
    const head=this.head=node(6,.161,0,shoulderY+.185,z-lean-.048)
    head.extent=.205
    chest.extent=.173
    pelvis.extent=.134
    for(const s of signs){
      const hip=node(7,.097,.105*s,hipY,z)
      const shoulder=node(5.5,.079,.181*s,shoulderY,z-lean)
      this.hips.push(hip);this.shoulders.push(shoulder)
      const hand=node(1,.062,s*grip[0],grip[1],grip[2])
      hand.held=true
      const elbow=node(2.5,.065,...bend(shoulder,hand,.306,.318,s*.36,-1,.26))
      const ankle=node(2,.085,s*max(foot[0],.108),foot[1]+.086,foot[2]+.054)
      const toe=node(.5,.055,ankle.x,ankle.y-.03,ankle.z-.128)
      const knee=node(6.5,.086,...bend(hip,ankle,.422,.411,.18*s,0,-1))
      this.arms.push({s,shoulder,elbow,hand})
      this.legs.push({s,hip,knee,ankle,toe})
      link(ankle,toe);link(knee,toe,.352,.514)
      link(hip,toe,.208,.896,.02)
      link(hip,knee);link(knee,ankle);link(hip,ankle,.185,.822)
      link(shoulder,elbow);link(elbow,hand);link(shoulder,hand,.174,.62)
      link(knee,shoulder,.257,.811,.028)
      link(ankle,pelvis,.286,.732,.041)
      link(knee,pelvis,.35,.488)
      link(elbow,chest,.228,.51);link(elbow,hip,.14,.766)
      link(pelvis,hip);link(chest,hip);link(shoulder,hip)
      link(shoulder,chest);link(shoulder,pelvis)
      link(shoulder,head,.257,.308,.016)
      link(hip,head,.555,.715,.064)
    }
    link(pelvis,chest)
    link(chest,head,.253,.315,.001)
    link(pelvis,head,.525,.699,.006)
    const [left,right]=this.legs
    link(left.hip,right.hip);link(left.knee,right.knee,.195,.686,.016)
    link(left.ankle,right.ankle,.156,.52,.025)
    link(left.toe,right.toe,.154,.598,.017)
    const [A,B]=this.arms
    link(A.shoulder,B.shoulder)
    link(A.elbow,B.elbow,.24,.878)
    link(A.shoulder,right.hip);link(B.shoulder,left.hip)
    this.mount(car)
  }
  mount(car){
    const frame=base(car)
    for(const p of this.nodes)Object.assign(p,at(frame,...p.rest))
  }
  step(car,dt,env){
    if(!this.active){
      this.mount(car)
      if(!car.events.some(e=>e.speed>=1.8))return
      this.active=true
      const c=cos(car.yaw),s=sin(car.yaw)
      for(const p of this.nodes){
        p.vx=c*car.u0+s*car.v0;p.vy=car.dy;p.vz=s*car.u0-c*car.v0
        p.x-=dt*p.vx;p.y-=dt*p.vy;p.z-=dt*p.vz
      }
    }
    const f=base(car),b=chassis(car,f),plane=worldPlanes(env.walls,car.nearby)
    const {seat:[,h,z],grip:[w,bar,yoke],foot:[,deck,shoe]}=this.fit
    const wheels=wheelShapes(car,true),patch={}
    const cargo=car.joints.find(j=>j.load),box=cargo?.load
    let x0=box?.x,y0=box?.y,z0=box?.z
    const grip=car.fall?.column?.place({},bar,yoke)??{y:bar,z:yoke}
    const stem=grip.z
    for(const p of this.nodes){
      p.vy-=9.81*dt
      p.x0=p.x;p.y0=p.y;p.z0=p.z
      p.target={x:p.x+dt*p.vx,y:p.y+dt*p.vy,z:p.z+dt*p.vz}
      const a=local(f,p.target)
      // The front edge of a stepped saddle is radiused. Once the hips
      // clear its crown they can slide into the footwell.
      if(abs(a.x)<.198&&a.z>z-.318&&a.z<z+.32&&a.y>h-.21&&a.y<h+p.radius+.001){
        const edge=z-.054
        const dy=max(.018,a.y-h+.158),dz=min(0,a.z-edge)
        const l=hypot(dy,dz)
        if(l<.158+p.radius)pad(p,b,f,0,dy/l,dz/l,.158+p.radius-l,dt,.31,110000)
      }
      if(abs(a.x)<.196&&a.z>shoe-.212&&a.z<z+.065&&a.y>=deck-.025&&a.y<deck+p.radius)
        pad(p,b,f,0,1,0,deck+p.radius-a.y,dt,.56)
      if(!p.held)ball(p,b,f,a,clamp(a.x,-w,w),grip.y,stem,.025,dt)
      const rise=clamp((a.y-deck)/max(.17,grip.y-deck),0,1)
      const front=yoke-.113+rise*(stem-yoke)
      rectangle(p,b,f,a,-.138,.138,deck,grip.y-.038,front-.05,front+.124,dt)
      if(box){
        const [u,v,w]=box.shape.size
        rectangle(p,box,box,local(box,p.target),-.5*u,.5*u,-.5*v,.5*v,-.5*w,.5*w,dt,p.extent??p.radius)
      }
      for(const wheel of wheels){
        const {x,y,z}=p.target
        const depth=tyreDepth(wheel,x,y,z,p.radius,patch)
        if(depth>0)support(p,b,p,patch.a,patch.b,patch.c,depth,dt,96000,1150,.52,dt*5300)
      }
    }
    for(const {hand,s} of this.arms)if(hand.held)hold(hand,b,f,local(f,hand.target),s*w,grip.y,stem,dt)
    applyLoad(car,b)
    for(const p of this.nodes){
      p.predicted=kinetic(p)
      p.x+=dt*p.vx;p.y+=dt*p.vy;p.z+=dt*p.vz
      p.floor=env.height(p.x,-p.z)+(p.extent??p.radius)
      p.push=p.ground=0
    }
    const hit={}
    for(const l of this.links)l.lambda=0
    for(let i=0;i<12;i++){
      for(let k=0;k<this.links.length;k++)project(this.links[i&1?k:this.links.length-1-k])
      for(const {shoulder,elbow,hand} of this.arms)hinge(shoulder,elbow,hand,this.shoulders,1,.012)
      for(const {hip,knee,ankle,toe} of this.legs){
        hinge(hip,knee,ankle,this.hips,-1,.014)
        hinge(knee,ankle,toe,this.hips,1,.03)
      }
      for(const p of this.nodes){
        const a=local(f,p)
        const rise=clamp((a.y-deck)/max(.17,grip.y-deck),0,1)
        const front=yoke-.113+rise*(stem-yoke)
        rectangle(p,null,f,a,-.123,.123,deck,grip.y-.091,front-.04,front+.078,0)
        rectangle(p,null,f,a,-.179,.179,deck-.067,deck,shoe-.158,z,0)
        rectangle(p,null,f,a,-.137,.137,h-.138,h,z-.18,z+.162,0)
        for(const wheel of wheels){
          const depth=tyreDepth(wheel,p.x,p.y,p.z,p.radius,patch)
          if(depth<=.001)continue
          const d=(depth-.001)*.86
          p.x+=d*patch.a;p.y+=d*patch.b;p.z+=d*patch.c
        }
        if(box&&abs(box.y-p.y)<.62){
          const [u,v,w]=box.shape.size
          rectangle(p,cargo.failed?box:null,box,local(box,p),-.5*u,.5*u,-.5*v,.5*v,-.5*w,.5*w,0,p.extent??p.radius)
        }
        if(p.y<p.floor){p.ground+=p.floor-p.y;p.y=p.floor}
        const d=contactAt(plane,p.x,p.y,p.z,p.extent??p.radius,hit)
        if(!d)continue
        p.x+=d*hit.a;p.y+=d*hit.b;p.z+=d*hit.c
        p.push+=d;p.nx=hit.a;p.ny=hit.b;p.nz=hit.c
      }
      if((i&1)&&cargo?.failed&&(box.x!==x0||box.y!==y0||box.z!==z0)){
        settleLoad(car,cargo,env,dt)
        x0=box.x;y0=box.y;z0=box.z
      }
    }
    for(const p of this.nodes){
      p.vx=(p.x-p.x0)/dt;p.vy=(p.y-p.y0)/dt;p.vz=(p.z-p.z0)/dt
      if(p.ground){
        const q=max(0,1-.52*p.ground/(dt*max(.0001,hypot(p.vx,p.vz))))
        p.vx*=q;p.vz*=q
      }
      if(p.push){
        const d=p.nx*p.vx+p.ny*p.vy+p.nz*p.vz
        const a=p.vx-p.nx*d,b=p.vy-p.ny*d,c=p.vz-p.nz*d
        const k=min(1,.28*p.push/(dt*max(.0001,hypot(a,b,c))))
        p.vx-=k*a;p.vy-=k*b;p.vz-=k*c
      }
    }
    splitImpulse(this.nodes)
  }
}
