// SPDX-License-Identifier: MIT
// A load can rock about the remaining row of fasteners. Once released it
// continues with the velocity of its centre of mass and its angular rate.
import {wheelShapes} from './contact.mjs'
import {RigidContact} from './tumble.mjs'
import {at,local,base,chassis,applyLoad,velocity,exchange,support,response} from './loads.mjs'
const {max,min,abs,hypot,cos,sin,sqrt}=Math

function cargoBody(car,j,frame,env,dt){
  const {kg,size:[a,b,c],center,points}=j.spec
  const inertia=[b*b+c*c,a*a+c*c,a*a+b*b].map(x=>max(.001,x)*kg/12)
  const f=new RigidContact(kg,inertia,points,frame.r.slice(),env.walls)
  Object.assign(f,at(frame,...center))
  const u=cos(car.yaw),v=sin(car.yaw)
  f.shape=j.spec
  f.vx=u*car.u0+v*car.v0;f.vz=v*car.u0-u*car.v0;f.vy=car.dy
  f.wx=car.dp*u-car.dr*v;f.wz=car.dp*v+car.dr*u;f.wy=-car.rate
  f.x-=dt*f.vx;f.y-=dt*f.vy;f.z-=dt*f.vz
  j.load=f
  j.pads=j.spec.anchors.map(a=>a.map((v,i)=>v-center[i]))
  return f
}

// The whole rack can sweep into a loose box, long after the original
// four fasteners have lost contact. Use the already folded body points
// against the six faces of the enclosure. The reaction loads the chassis.
function rackContact(car,j,f,b,frame,dt){
  const [u,v,w]=j.spec.size,axis=f.r
  const far=u*u+v*v+w*w
  const contacts=[]
  const probe=p=>{
    const dx=p.x-f.x,dy=p.y-f.y,dz=p.z-f.z
    if(dx*dx+dy*dy+dz*dz>far*.32)return
    const a=local(f,p)
    const x=.5*u-abs(a.x),y=.5*v-abs(a.y),z=.5*w-abs(a.z)
    const d=min(x,y,z)+.002
    if(d<=0)return
    const k=x<=y&&x<=z?0:y<=z?1:2
    const s=(k===0?a.x:k===1?a.y:a.z)>0?1:-1
    const h=k+(s>0?3:0)
    if(contacts[h]?.d>=d)return
    contacts[h]={p,d,x:s*axis[k],y:s*axis[k+3],z:s*axis[k+6]}
  }
  if(car.fall){
    for(const p of b.points)probe(at(b,p.x,p.y,p.z))
  }else{
    const [a,h,c]=j.spec.center
    for(const [x,y,z] of car.p.support??[]){
      if(abs(x-a)<u*.5+.006&&abs(y-h)<v*.5+.006&&abs(z-c)<w*.5+.006)continue
      probe(at(frame,x,y,z))
    }
  }
  // The fasteners have pulled out. Only the rack remains as a support.
  // Its upper surface is at the base of the load, below the bolt heads.
  for(const [x,,z] of j.spec.anchors)probe(at(frame,x,j.spec.center[1]-.5*v,z))
  for(const q of contacts){
    if(!q)continue
    const {p,x,y,z,d}=q
    const c=min(max(0,d-.002),.045)
    if(c>1e-6){
      const q=response(f,p,x,y,z)
      f.correct(q,x,y,z,-c/q.im)
    }
    support(b,f,p,x,y,z,min(.012,d),dt,122000,2400,.41,dt*3800)
  }
}

// The articulated rider can trap the loose load against another surface.
// Recheck solid contact after solving the joint and padding constraints.
export function settleLoad(car,j,env,dt){
  const frame=base(car),b=chassis(car,frame),f=j.load
  f.constrain(env.height,.55,env.wheels??wheelShapes(car,true),
    ()=>rackContact(car,j,f,b,frame,dt))
  applyLoad(car,b)
}

export function payloadStep(car,j,env,plane,dt){
  const frame=base(car),b=chassis(car,frame)
  const f=j.load??cargoBody(car,j,frame,env,dt)
  const {spec,graph,tabs}=j
  const r=frame.r,m=spec.kg,count=tabs.length
  const [cx,,cz]=spec.center,[width,,length]=spec.size
  const scale=m/count
  // The short straps resist shear and peel. Their support plate only
  // pushes upward and still touches the bottom after both straps break.
  const strength=scale*spec.shock/.042
  const release=spec.stroke*.27
  const angular=sqrt(max(0,2*(1-min(1,r[1]*f.r[1]+r[4]*f.r[4]+r[7]*f.r[7]))))
  const baseY=spec.anchors.reduce((s,a)=>s+a[1],0)/count
  for(let i=0;i<count;i++){
    const pin=tabs[i],p=at(f,...j.pads[i])
    const v=velocity(f,p)
    const a=local(frame,{x:p.x+dt*v.x,y:p.y+dt*v.y,z:p.z+dt*v.z}),t=spec.anchors[i]
    const x=a.x-t[0],y=a.y-t[1],z=a.z-t[2]
    if(!j.failed&&a.y<baseY+.003&&a.y>baseY-.135&&abs(a.x-cx)<width*.54&&abs(a.z-cz)<length*.54){
      support(f,b,p,r[1],r[4],r[7],max(0,baseY-a.y),dt,
        12100*scale,140*scale,.34,dt*800*scale)
    }
    if(pin.off)continue
    const shear=hypot(x,z),pull=max(0,y)
    const k=1.7*strength/release,c=2*Math.sqrt(k*scale)*.38
    const jx=exchange(f,b,p,r[0],r[3],r[6],x,k,c,dt)
    const jz=exchange(f,b,p,r[2],r[5],r[8],z,k,c,dt)
    const jy=exchange(f,b,p,r[1],r[4],r[7],pull,k*.48,c,dt,-Infinity,0)
    // Pulling a fastener out is easier than shearing across the plate.
    const stress=max(.5*angular*length/(release*1.28),hypot(shear/1.3,pull/.306)/release,hypot(jx/1.3,jz/1.3,jy/.337)/(strength*dt))
    j.pins[i]=max(j.pins[i],stress)
    graph.load(pin,stress,dt,car.steps)
  }
  if(!j.failed&&graph.owner('part')==='part'){
    j.step=car.steps;j.failed=true;j.body=f
    j.event={key:spec.key,material:spec.material,step:car.steps,speed:car.crashDv,fragments:1}
    car.failures.push(j.event)
  }
  f.plane=plane
  const wheels=j.failed?(env.wheels??wheelShapes(car,true)):undefined
  const recontact=j.failed?()=>rackContact(car,j,f,b,frame,dt):undefined
  f.step(dt,env.height,.55,wheels,recontact)
  applyLoad(car,b)
}
