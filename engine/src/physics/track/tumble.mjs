// SPDX-License-Identifier: MIT
// Free rigid motion after a narrow vehicle loses its balancing support.
// Translation, angular velocity, contact points and impulses are in world
// XYZ (forward = -Z). A 3x3 basis avoids Euler singularities on the side.
import {Column} from './column.mjs'
import {boxDrag} from './aero.mjs'
import {contactAt,bodyPlanes,worldPlanes,wheelShapes,tyreDepth} from './contact.mjs'
import {shellContact,floorContact} from './envelope.mjs'
import {sample} from './panels.mjs'
const {max,min,sin,cos,abs,sqrt,atan2}=Math
const clamp=(x,l,h)=>max(l,min(h,x))

function rotate(r,x,y,z){
  const a=sqrt(x*x+y*y+z*z)
  if(a<1e-12)return
  const s=sin(a)/a,c=(1-cos(a))/(a*a)
  for(let j=0;j<3;j++){
    const u=r[j],v=r[j+3],w=r[j+6]
    const i=y*w-z*v,k=z*u-x*w,l=x*v-y*u
    r[j]+=s*i+c*(y*l-z*k)
    r[j+3]+=s*k+c*(z*i-x*l)
    r[j+6]+=s*l+c*(x*k-y*i)
  }
}

// The chassis is already permanently bent when it leaves the two-patch
// balance model. Build a support cloud in that shape, not the pristine box.
function shellPoints(car,walls){
  const points=[],{frame,zones,panels}=car.structure
  const offset={},front={},flank={}
  // Do not balance a wreck on a missing mirror or a broken basket.
  const missing=car.joints.filter(j=>j.failed||j.load||j.spec.material==='mirror'||j.spec.material==='trim').map(j=>j.spec)
  for(const [x,y,z] of car.p.support||[]){
    if(missing.some(({center:c,size:d})=>abs(x-c[0])<=.5*d[0]+.003&&
      abs(y-c[1])<=.5*d[1]+.003&&abs(z-c[2])<=.5*d[2]+.003))continue
    if(car.p.rider&&y>car.p.rider.grip[1]+.046&&z<0)continue
    const a=z<0?0:2,b=x>0?1:3
    frame.sample(x,y,-z,offset)
    frame.shell.apply(x,y,-z,offset)
    panels.adjust(a,x,y,z,offset);panels.adjust(b,x,y,z,offset)
    sample(zones[a],x,abs(z),y,front)
    sample(zones[b],-z,abs(x),y,flank)
    points.push([x+offset.dx+front.cross-Math.sign(x)*flank.q,
      y+offset.dy+front.lift+flank.lift+.89*front.fold+.27*flank.fold,
      z-offset.ds-flank.cross-Math.sign(z)*front.q])
  }
  if(!points.length)for(const sign of [-1,1])for(const s of [-car.p.nose,car.p.tail])
    points.push([sign*car.p.width,car.p.height*.74,s])
  // Freeze the surface after projecting it onto the same barriers as
  // the live skin. Otherwise the new rigid envelope inherits support
  // points inside a wall and ejects the whole frame on the first step.
  const plane=bodyPlanes(car,walls),hit={}
  if(plane.faces.length)for(const q of points){
    const d=contactAt(plane,q[0],q[1],q[2],.004,hit)
    if(!d)continue
    q[0]+=hit.a*d;q[1]+=hit.b*d;q[2]+=hit.c*d
  }
  return points
}

export class RigidContact{
  constructor(mass,inertia,points,basis,walls){
    this.im=1/mass
    this.setInertia(inertia)
    this.points=points.map(([x,y,z])=>({x,y,z}))
    this.radius2=points.reduce((peak,[x,y,z])=>max(peak,x*x+y*y+z*z),.0004)
    this.r=basis
    this.plane=worldPlanes(walls)
    this.hit={}
    this.x=this.y=this.z=this.vx=this.vy=this.vz=this.wx=this.wy=this.wz=0
    this.quiet=0
    this.rest=false
    this.impact=this.contactWork=0
  }
  setInertia(inertia){
    // Compact symmetric tensor in material axes. Products of inertia are
    // nonzero on a compound with an off-axis mass centre.
    if(inertia.length===3){this.inverse=inertia.map(x=>1/x);return}
    const [a,b,c,d,e,f]=inertia
    const A=b*c-f*f,D=e*f-d*c,E=d*f-e*b,det=a*A+d*D+e*E
    if(!(det>0))throw Error('Singular inertia')
    this.inverse=[A,a*c-e*e,a*b-d*d,D,E,d*e-a*f].map(q=>q/det)
  }
  impulse(pt,a,b,c,normal,speed,cap,surface=null,restitution=0){
    const {r,inverse}=this
    const x=pt.j*c-pt.k*b,y=pt.k*a-pt.i*c,z=pt.i*b-pt.j*a
    const i0=x*r[0]+y*r[3]+z*r[6],i1=x*r[1]+y*r[4]+z*r[7],i2=x*r[2]+y*r[5]+z*r[8]
    let dx=i0*inverse[0],dy=i1*inverse[1],dz=i2*inverse[2]
    if(inverse.length===6){
      dx+=inverse[3]*i1+inverse[4]*i2
      dy+=inverse[3]*i0+inverse[5]*i2
      dz+=inverse[4]*i0+inverse[5]*i1
    }
    const u=r[0]*dx+r[1]*dy+r[2]*dz
    const v=r[3]*dx+r[4]*dy+r[5]*dz
    const w=r[6]*dx+r[7]*dy+r[8]*dz
    const impulse=min(cap,speed/(this.im+x*u+y*v+z*w))
    this.vx+=this.im*impulse*a;this.vy+=this.im*impulse*b;this.vz+=this.im*impulse*c
    this.wx+=impulse*u;this.wy+=impulse*v;this.wz+=impulse*w
    if(normal!==false&&(this.cells?.length>1||this.lamp)){
      // The normal and tangential losses are distinct. Store only the
      // strongest normal contact. The speed argument includes rebound.
      const lost=.5*impulse*speed*(1-restitution)/(1+restitution)
      if(lost>this.contactWork){
        this.contactWork=lost
        this.localHit=[0,1,2].map(l=>r[l]*pt.i+r[l+3]*pt.j+r[l+6]*pt.k)
      }
    }
    if(!normal)return
    const A=this.vx+this.wy*pt.k-this.wz*pt.j-(surface?.u??0)
    const B=this.vy+this.wz*pt.i-this.wx*pt.k-(surface?.v??0)
    const C=this.vz+this.wx*pt.j-this.wy*pt.i-(surface?.w??0)
    const vn=A*a+B*b+C*c,i=A-a*vn,j=B-b*vn,k=C-c*vn
    const len=sqrt(i*i+j*j+k*k)
    if(len>1e-6)this.impulse(pt,-i/len,-j/len,-k/len,false,len,normal*impulse)
  }
  strike(pt,a,b,c,mu){
    const speed=a*(this.vx+this.wy*pt.k-this.wz*pt.j)+
      b*(this.vy+this.wz*pt.i-this.wx*pt.k)+c*(this.vz+this.wx*pt.j-this.wy*pt.i)
    if(speed>=0)return
    this.impact=max(this.impact,-speed)
    const bounce=speed<-.74?.12:0
    this.impulse(pt,a,b,c,mu,-speed*(1+bounce),Infinity,null,bounce)
  }
  step(dt,height,friction,wheels,recontact){
    this.impact=this.contactWork=0
    if(this.rest&&recontact)recontact()
    // A vehicle can roll slowly into an already resting part without any
    // wheel touching it. Wake on the first substep, before the overlap has
    // time to grow into a visible jump. Includes a moving crush barrier.
    if(this.rest&&this.shape&&this.plane.solids?.length&&
        shellContact(this,this.shape,this.plane,.006,this.hit)>.0002){
      this.rest=false;this.quiet=0
    }
    if(this.rest&&wheels){
      for(const w of wheels){
        if(abs(w.x-this.x)>1.34||abs(w.z-this.z)>1.34||
          abs(w.vx||0)+abs(w.vz||0)+abs(w.w.omega)*w.radius<.16)continue
        if(this.points.some(p=>tyreDepth(w,this.x+p.i,this.y+p.j,this.z+p.k,.003,this.hit)>.001)){
          this.rest=false;this.quiet=0;break
        }
      }
    }
    if(this.rest)return
    const {r}=this
    if(this.shape)boxDrag(this,dt)
    this.vy-=9.81*dt
    this.x+=this.vx*dt;this.y+=this.vy*dt;this.z+=this.vz*dt
    rotate(r,this.wx*dt,this.wy*dt,this.wz*dt)
    this.column?.bend(this,dt)
    this.updatePoints()
    const grounded=this.constrain(height,friction,wheels,recontact)
    // Decay rotation with surface speed. A tiny splinter at a few
    // radians per second can be almost still at the contact patch.
    const spin2=this.wx**2+this.wy**2+this.wz**2
    const drag=this.fragment?1/(1+dt*((grounded?8:.48)+.034*sqrt(spin2))):grounded?.996:1
    this.wx*=drag;this.wy*=drag;this.wz*=drag
    const motion=this.vx**2+this.vy**2+this.vz**2+min(.2,this.radius2)*spin2
    this.quiet=grounded&&motion<(this.fragment?.0075:.005)?this.quiet+dt:0
    if(this.quiet>.16){
      this.rest=true
      this.vx=this.vy=this.vz=this.wx=this.wy=this.wz=0
    }
  }
  updatePoints(){
    const {points,r}=this
    for(const p of points){
      p.i=r[0]*p.x+r[1]*p.y+r[2]*p.z
      p.j=r[3]*p.x+r[4]*p.y+r[5]*p.z
      p.k=r[6]*p.x+r[7]*p.y+r[8]*p.z
    }
  }
  correct(q,x,y,z,amount){
    this.x+=amount*this.im*x;this.y+=amount*this.im*y;this.z+=amount*this.im*z
    rotate(this.r,q.wx*amount,q.wy*amount,q.wz*amount)
    this.rest=false;this.quiet=0
  }
  constrain(height,friction,wheels,recontact){
    const {points,plane,hit}=this
    let grounded=false
    for(let pass=0;pass<(this.passes??4);pass++){
      if(recontact){
        recontact()
        // Free fragments receive translation and velocity impulses here.
        // Only articulated payloads can change the basis mid-pass.
        if(wheels||!this.shape)this.updatePoints()
      }
      let wallHit=false
      let lift=0
      for(let j=0;j<points.length;j++){
        const p=points[pass%2?points.length-j-1:j]
        const x=this.x+p.i,y=this.y+p.j,z=this.z+p.k
        const gap=y-height(x,-z)-.003
        if(gap<.00085){
          lift=max(lift,-gap)
          this.strike(p,0,1,0,friction)
          grounded=true
        }
        if(wheels)for(const w of wheels){
          if(abs(x-w.x)>w.radius+.135||abs(z-w.z)>w.radius+.135)continue
          const k=tyreDepth(w,x,y,z,.003,hit)
          if(k<=0)continue
          this.strike(p,hit.a,hit.b,hit.c,.49)
          this.x+=hit.a*k;this.y+=hit.b*k;this.z+=hit.c*k
        }
        if(this.shape)continue
        const depth=contactAt(plane,x,y,z,.004,hit)
        if(!depth)continue
        this.strike(p,hit.a,hit.b,hit.c,.34)
        this.x+=depth*hit.a;this.y+=depth*hit.b;this.z+=depth*hit.c
      }
      this.y+=lift
      if(this.wheelSurfaces)for(const shape of this.wheelSurfaces){
        const depth=shellContact(this,shape,plane,.004,hit)
        if(depth>0){
          this.strike(hit,hit.a,hit.b,hit.c,.44)
          this.x+=depth*hit.a;this.y+=depth*hit.b;this.z+=depth*hit.c
        }
        const raise=floorContact(this,shape,height,hit)
        if(raise>0){
          this.strike(hit,0,1,0,friction)
          this.y+=raise
          grounded=true
        }
      }
      if(this.shape){
        // Do not let a rotating face slide through a corner just because
        // none of its sampled support points was inside the obstacle.
        const depth=shellContact(this,this.shape,plane,.006,hit)
        if(depth>0){
          this.strike(hit,hit.a,hit.b,hit.c,.34)
          let correction=depth
          if(hit.peer&&this.peerGap!==undefined){
            correction=min(correction,this.peerGap)
            this.peerGap-=correction
          }
          this.x+=correction*hit.a;this.y+=correction*hit.b;this.z+=correction*hit.c
          wallHit=true
        }
        const raise=floorContact(this,this.shape,height,hit)
        if(raise>0){
          this.strike(hit,0,1,0,friction)
          this.y+=raise
          grounded=true
        }
        if(!wallHit&&!grounded&&!wheels?.length)break
      }
    }
    return grounded
  }
}

function release(car,walls){
  const p=car.p,h=p.h,g=car.cg
  const u=cos(car.yaw),v=sin(car.yaw),a=cos(car.roll),b=sin(car.roll)
  const c=cos(car.pitch),d=sin(car.pitch)
  const r=[u*a,-u*b*c-v*d,u*b*d-v*c,b,a*c,-a*d,v*a,-v*b*c+u*d,v*b*d+u*c]
  const points=shellPoints(car,walls),hubs=wheelShapes(car)
  const shellCount=points.length
  const wheelSurfaces=[]
  for(const [index,w] of hubs.entries()){
    w.y=w.radius+clamp(w.y-w.radius,-1.65*p.droop,1.55*p.travel)
    if(p.wheelSections?.[index]){
      const section=p.wheelSections[index]
      const hub={x:w.x,y:w.y-h,z:w.z+g,a:w.a,b:w.b,c:w.c}
      const radius=max(...section.map(([x,r])=>Math.hypot(x,r)))
      const size=[hub.x,hub.y,hub.z].map(t=>2*(abs(t)+radius))
      wheelSurfaces.push({section,hub,size})
      continue
    }
    const angle=atan2(w.c,w.a),tilt=Math.asin(clamp(w.b,-1,1))
    const ca=cos(angle),sa=sin(angle),ct=cos(tilt),st=sin(tilt)
    // A road tyre leans onto its rounded shoulder, it cannot balance on
    // a rectangular contact patch. Hub bosses may be wider than the tread.
    for(const side of [-1,0,1])for(let k=0;k<20;k++){
      const t=k*Math.PI/10
      const radius=w.radius-(side?min(.42*w.radius,.86*w.half):0)
      const dx=w.half*side,dy=radius*cos(t),dz=radius*sin(t)
      points.push([w.x+ca*ct*dx-ca*st*dy-sa*dz,w.y+st*dx+ct*dy,w.z+sa*ct*dx-sa*st*dy+ca*dz])
    }
  }
  const rigid=new RigidContact(p.mass,[p.pitchI,p.yawI,p.rollI],
    points.map(([x,y,z])=>[x,y-h,z+g]),r,walls)
  const [x,s]=car.point(0,0)
  rigid.x=x+h*r[1]-g*r[2];rigid.y=car.y-g*car.pitch+h*r[4]-g*r[5]
  rigid.z=-s+h*r[7]-g*r[8]
  rigid.vx=u*car.u+v*car.v;rigid.vy=car.dy;rigid.vz=v*car.u-u*car.v
  // Keep the angular velocity at loss of support. Translating the test
  // course must never reverse the lean of a two-wheeler.
  const spin=car.dr
  rigid.wx=u*car.dp-v*spin;rigid.wy=-car.rate;rigid.wz=v*car.dp+u*spin
  if(p.pivot&&p.rider)rigid.column=new Column(car,rigid,shellCount)
  rigid.hubs=hubs
  rigid.wheelSurfaces=wheelSurfaces
  rigid.start=car.steps
  return rigid
}

export function loseBalance(car,walls){
  const p=car.p
  if(!p.single||!car.events.length)return
  // A nudge does not topple the rig. Loss of a pickup or a rapid loss
  // of speed takes the controller out of the loop once the fork has folded.
  const event=car.events.at(-1)
  if(event.speed<3.65)return
  // Follow the sprung fork until its reaction unloads the rear wheel.
  // Freeze the crushed shape when unsupported, before the end stop can
  // bounce the entire chassis straight up.
  const over=car.wheels[1].load<.05*car.wheels[1].rest&&car.dp<-.25
  if(car.steps-event.step<39&&(!over||car.speed>event.speed*.15))return
  if(!car.wheels.some(w=>w.broken||w.inset>.016||w.mount>.032)&&
    car.damage<min(.071,.071*p.base)&&abs(car.roll)<.47)return
  car.fall=release(car,walls)
  car.version++
}

export function tumble(car,dt,height){
  const r=car.fall.r,f=car.fall
  if(f.rest)return
  f.step(dt,height,car.wet?.33:.57)
  const yaw=atan2(-r[2],r[8]),c=cos(yaw),s=sin(yaw),h=car.p.h,g=car.cg
  car.yaw+=atan2(sin(yaw-car.yaw),cos(yaw-car.yaw))
  car.pitch=Math.asin(clamp(-r[5],-1,1))
  car.roll=atan2(r[3],r[4])
  car.x=f.x-h*r[1]+g*r[2]+s*g
  car.s=-f.z+h*r[7]-g*r[8]+c*g
  car.y=f.y-h*r[4]+g*r[5]+g*car.pitch
  car.u=c*f.vx+s*f.vz;car.v=s*f.vx-c*f.vz;car.dy=f.vy
  car.throttle=car.ax=car.as=0
  car.rate=-f.wy;car.dp=f.wx*c+f.wz*s;car.dr=f.wz*c-f.wx*s
  for(const w of car.wheels){
    w.omega*=f.rest?0:.989
    w.spin+=w.omega*dt
    w.load=w.fx=w.fs=w.use=0
  }
  car.version++
}
