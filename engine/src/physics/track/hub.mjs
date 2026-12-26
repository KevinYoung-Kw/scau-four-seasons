// SPDX-License-Identifier: MIT
// A broken track rod only removes steering authority. The lower arm and
// top pickup still hold the unsprung assembly until BOTH load paths fail.
import {Bonds} from './bonds.mjs'
import {RigidContact} from './tumble.mjs'
import {gap} from './envelope.mjs'
import {setArch} from './panels.mjs'
import {Clearance,bodyPlanes,wheelShapes,worldPlanes} from './contact.mjs'
import {base,local,chassis,support,applyLoad} from './loads.mjs'
const {sin,cos,abs,min,max,hypot,sqrt}=Math

function links(){
  const graph=new Bonds(['body','wheel'])
  return {graph,arm:graph.join('body','wheel',.36,.013,1.34),
    top:graph.join('body','wheel',.49,.018,1.29),last:0}
}
function broken(w,car,dt){
  if(w.mount+w.inset<.05||w.front&&!w.broken)return false
  const net=w.links??=links()
  const offset=hypot(w.mount,1.14*w.inset)/w.radius
  const stress=offset+.40*hypot(w.tower.dx-w.anchor.dx,w.tower.ds-w.anchor.ds)/w.radius
  if(stress<=net.last)return false
  // New distortion contributes to failure. An already stationary dent
  // does not continue to accumulate material damage during replay.
  net.last=stress
  net.graph.load(net.arm,stress,dt,car.steps)
  net.graph.load(net.top,stress*(net.arm.off?1.08:.78),dt,car.steps)
  return net.graph.owner('wheel')==='wheel'
}
function release(w,index,car,walls){
  const {p,yaw}=car,m=p.wheelMass
  const a=yaw+w.steer,c=cos(a),s=sin(a),u=cos(w.camber),v=sin(w.camber)
  const r=[c*u,c*v,-s, -v,u,0, s*u,s*v,c]
  const radius=w.radius,half=w.half??.141
  const inertia=m*(.39*radius*radius+half*half/3)
  const b=new RigidContact(m,[w.inertia,inertia,inertia],[],r,walls)
  // A measured tyre profile can include rounded shoulders. Without
  // one the outside of the swept cylinder is the conservative bound.
  const section=p.wheelSections?.[index]??[[-half,radius],[half,radius]]
  b.shape={hub:{x:0,y:0,z:0,a:1,b:0,c:0},section,size:[2*half,2*radius,2*radius]}
  b.radius2=radius*radius+half*half
  const f=w.f-w.setback
  const x=cos(yaw),z=sin(yaw)
  b.x=car.x+x*w.x+z*f;b.y=radius+w.y;b.z=-car.s+z*w.x-x*f
  const lateral=car.u+car.rate*f,longitudinal=car.v-car.rate*w.x
  b.vx=x*lateral+z*longitudinal;b.vz=z*lateral-x*longitudinal;b.vy=w.dy
  b.wx=-w.omega*r[0];b.wy=-car.rate-w.omega*r[3];b.wz=-w.omega*r[6]
  w.free=b;w.fx=w.fs=w.load=w.use=w.travel=0
  car.p={...p,mass:p.mass-m}
  car.failures.push({key:'wheel-'+w.key,material:'wheel',fragments:1,step:car.steps,
    speed:car.peakImpact})
  car.version++
  return b
}
function bodyContact(car,b,w,dt){
  const f=base(car),a=local(f,b),r=f.r
  const half=w.half??.141
  const dot=abs(r[0]*b.r[0]+r[3]*b.r[3]+r[6]*b.r[6])
  const side=a.x>0?1:-1
  const reach=half*dot+w.radius*sqrt(max(0,1-dot*dot))
  const core=abs(w.restX)-half-w.radius*.365
  if(a.y>w.radius+car.p.h+.29||abs(a.x)>core+reach)return
  const nose=car.p.nose-min(car.damage,w.radius*1.5)
  if(a.z< -nose-w.radius*.36||a.z>car.p.tail+w.radius*.36)return
  const body=chassis(car,f),depth=core+reach-abs(a.x)
  const p={x:b.x-side*reach*r[0],y:b.y-side*reach*r[3],z:b.z-side*reach*r[6]}
  const mass=1/b.im
  support(b,body,p,side*r[0],side*r[3],side*r[6],depth,dt,
    mass*5400,mass*86,.24,mass*dt*390)
  applyLoad(car,body)
}
// A loose wheel can be trapped between the ground and the top of
// its wheelhouse. Resolve the contact on the actual tilted tyre, in
// the rolling body frame. Past the shoulder the lip slopes outwards
// so the wheel can leave the well instead of climbing into the cowl.
function wheelhouse(car,w,b,dt){
  const f=base(car),a=local(f,b),r=f.r,{p}=car
  const rad=w.radius,half=w.half??.141,side=a.x<0?-1:1
  const extent=sqrt(rad*rad+half*half)
  if(abs(a.x)>p.width+extent||a.z< -p.nose-extent||a.z>p.tail+extent||
    a.y>(p.height??1.44)+extent)return
  const current=w.front?p.nose-min(car.damage,rad*1.5):p.tail
  const axial=w.front?-a.z:a.z
  if(axial>current+extent)return
  // The footwell and the rear of the arch form a sloping stop. If
  // the hub has lost its links it can now slip OUT of the wheelhouse.
  // Give the shell the equal and opposite impulse at the inner rim.
  const end=w.front?-1:1
  const well=abs(w.f+car.cg)
  const intrusion=well-axial
  if(intrusion>0&&intrusion<well*1.65&&a.y<2.4*rad){
    const nx=.8*side,nz=.6*end
    const x=nx*r[0]+nz*r[2],y=nx*r[3]+nz*r[5],z=nx*r[6]+nz*r[8]
    const wall=abs(w.restX)-half
    const stop=well-rad-min(.11,rad*.28)
    const h=.8*(abs(a.x)-wall)+.6*(axial-stop)
    const pt=b.hit
    const d=-gap(b,b.shape,x,y,z,h-x*b.x-y*b.y-z*b.z,pt)
    if(d>0){
      const point={x:b.x+pt.i,y:b.y+pt.j,z:b.z+pt.k}
      const body=chassis(car,f),m=1/b.im
      support(b,body,point,x,y,z,min(d,.022),dt,m*68000,m*440,.18,m*dt*920)
      applyLoad(car,body)
      const shift=min(.014,d*.63)
      b.x+=x*shift;b.y+=y*shift;b.z+=z*shift
      a.x+=nx*shift;a.z+=nz*shift
    }
  }
  const reach=abs(a.x)-abs(w.restX)
  const lip=max(0,reach-.32*half)
  const slope=.24+.67*min(1,lip/half)
  const height=2*rad+min(.21*rad,p.travel*.82)+.24*reach+.335*min(lip,half)**2/half+.67*max(0,lip-half)
  const c=1/sqrt(1+slope*slope),s=side*slope*c
  const x=s*r[0]-c*r[1],y=s*r[3]-c*r[4],z=s*r[6]-c*r[7]
  const hit=b.hit
  const free=gap(b,b.shape,x,y,z,-x*b.x-y*b.y-z*b.z+(height-a.y)*c,hit)
  // A separating box may exit gap() before a support point is written.
  if(free>=0){
    if(abs(a.x)<=p.width&&a.y<height)b.liftLeft=min(b.liftLeft,free/max(.35,-y))
    return
  }
  // Only the inside face of the well can support a tyre. Outside,
  // re-entry is governed by the flank, not by an infinite ceiling.
  const tx=a.x+r[0]*hit.i+r[3]*hit.j+r[6]*hit.k
  const tz=a.z+r[2]*hit.i+r[5]*hit.j+r[8]*hit.k
  if(abs(tx)>p.width+.016||tz< -p.nose+min(car.damage,rad*1.5)-.018||tz>p.tail+.018||
    a.y>height+.16)return
  b.liftLeft=0
  const point={x:b.x+hit.i,y:b.y+hit.j,z:b.z+hit.k}
  const body=chassis(car,f),m=1/b.im
  const d=min(.055,-free)
  support(b,body,point,x,y,z,d,dt,m*145000,m*630,.16,m*dt*980)
  applyLoad(car,body)
  // Bound positional recovery. RigidContact still owns the final
  // non-penetration pass against the ground and the obstacle.
  const shift=min(.012,d*.64)
  b.x+=x*shift;b.y+=y*shift;b.z+=z*shift
}

// Sample after the assemblies have moved. A held dent has no restoring
// spring of its own and new contact can deepen it on a second impact.
export function yieldArches(car){
  if(car.model!=='su7'||car.damage<.01)return
  // Avoid revisiting an unloaded opening at rest.
  if(!car.structure.zones[0].awake&&!car.wheels.some(w=>w.front&&(w.free?!w.free.rest:w.broken)))return
  const tyres=wheelShapes(car)
  const fit=new Clearance(bodyPlanes(car,[]),tyres)
  for(let i=0;i<2;i++){
    const w=car.wheels[i],t=tyres[i]
    if(w.free&&Math.abs(t.x-w.restX)>.76&&w.archSet)continue
    if(setArch(w,t,car.structure.zones[0],fit,i))car.version++
  }
}

export function hubStep(car,dt,env){
  // Open-wheel tethers and a single fork have different retention paths.
  if(car.wing||car.wheels.length!==4||car.p.generic&&car.p.kind!=='car')return
  for(const [i,w] of car.wheels.entries()){
    if(!w.free&&!broken(w,car,dt))continue
    const b=w.free??release(w,i,car,env.walls)
    bodyContact(car,b,w,dt)
    // All fragments under this tyre share one climb allowance.
    b.liftLeft=dt*min(9,1.6+abs(b.vy)+.31*hypot(b.vx,b.vz))
    wheelhouse(car,w,b,dt)
    b.plane=worldPlanes(env.walls,car.nearby)
    b.step(dt,env.height,car.wet?.32:.6)
    // Keep the exposed hub coordinates in sync with the free body.
    // Otherwise consumers using car.point() see a fictitious attached
    // tyre travel with the car after the last pickup tears.
    const c=cos(car.yaw),s=sin(car.yaw),x=b.x-car.x,z=b.z+car.s
    w.x=c*x+s*z;w.y=b.y-w.radius
    w.setback=w.f+c*z-s*x
    w.steer=Math.atan2(c*b.r[6]-s*b.r[0],c*b.r[0]+s*b.r[6])
    w.camber=Math.asin(max(-1,min(1,-b.r[3])))
    w.omega=-(b.wx*b.r[0]+b.wy*b.r[3]+b.wz*b.r[6])
    w.pressure=max(0,w.pressure-dt*w.leak)
    w.dy=b.vy
    if(!b.rest)car.version++
  }
}
