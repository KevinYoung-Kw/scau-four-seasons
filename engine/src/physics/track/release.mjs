// SPDX-License-Identifier: MIT
import {shellContact,floorContact} from './envelope.mjs'
import {pinStress} from './mounts.mjs'
import {payloadStep} from './payload.mjs'
import {Bonds} from './bonds.mjs'
import {Cohesion,inertiaOf} from './cohesion.mjs'
import {RigidContact} from './tumble.mjs'
import {wheelShapes,worldPlanes} from './contact.mjs'
import {apron,socket,parentSurface,returnContact,againstWheel,inside,fixedFitting} from './owner.mjs'
import {sample} from './panels.mjs'

const {min,max,sqrt,abs,cos,sin,sign}=Math
const clamp=(v,a,b)=>min(b,max(a,v))
const sat=v=>clamp(v,0,1)

// Mounting ears have parallel load paths to the frame. When one
// tears, surviving tabs take a larger fraction of the next pulse.
// Separating the carrier does not implicitly destroy every lens cell.
export function joint(spec){
  const optical=isLight(spec)
  const cells=optical&&spec.cells?Array.from(spec.cells.keys()):[]
  const graph=new Bonds(['frame','part',...cells])
  const limit=optical?1.96:spec.flexible?1.68:1.01
  const count=spec.anchors?.length??2
  const tabs=Array.from({length:count},()=>graph.join('frame','part',limit,.009,1.35))
  const clips=cells.map(i=>graph.join('part',i))
  return {spec,graph,tabs,clips,pins:tabs.map(()=>0),forces:tabs.map(()=>0),state:0,failed:false,loose:false,body:null,
    step:-1,deflect:0,dx:0,dy:0,dz:0,rock:0}
}
function tear(graph,tabs,step){
  for(const tab of tabs)graph.cut(tab,step)
}
function supports(car,j,dt){
  const {graph,tabs,forces}=j
  const live=tabs.reduce((n,e)=>n+!e.off,0)
  if(!live)return false
  const share=1+.18*(tabs.length/live-1)
  for(let k=0;k<tabs.length;k++)graph.load(tabs[k],forces[k]*share,dt,car.steps)
  return graph.owner('part')==='frame'
}

function local(car,x,y,z,out){
  const {frame,zones,panels}=car.structure
  const a=z<0?0:2,b=x>0?1:3
  frame.sample(x,y,-z,out)
  frame.shell.apply(x,y,-z,out)
  if(panels.peak){
    panels.adjust(a,x,y,z,out)
    panels.adjust(b,x,y,z,out)
  }
  const f={},s={}
  sample(zones[a],x,abs(z),y,f)
  sample(zones[b],-z,abs(x),y,s)
  out.dx+=f.cross-sign(x)*s.q
  out.dy+=f.lift+s.lift+.65*f.fold+.27*s.fold
  out.ds+=s.cross+sign(z)*f.q
}

function product(a,b){
  const m=[]
  for(let i=0;i<9;i+=3)for(let j=0;j<3;j++)
    m.push(a[i]*b[j]+a[i+1]*b[j+3]+a[i+2]*b[j+6])
  return m
}
function basis(yaw,pitch,roll){
  const u=cos(yaw),v=sin(yaw),a=cos(roll),b=sin(roll),c=cos(pitch),d=sin(pitch)
  return [u*a,-u*b*c-v*d,u*b*d-v*c,b,a*c,-a*d,v*a,-v*b*c+u*d,v*b*d+u*c]
}
function project(out,anchor,[x,y,z]){
  const {r}=anchor
  out.x=anchor.x+r[0]*x+r[1]*y+r[2]*z
  out.y=anchor.y+r[3]*x+r[4]*y+r[5]*z
  out.z=anchor.z+r[6]*x+r[7]*y+r[8]*z
  return out
}
// A bolted lamp is rigid until its fasteners break. Never send glass,
// brackets or a cargo box through the hood's continuous folding field.
export function attachedPose(car,j){
  const {p}=car,{spec}=j
  const [x,y,z]=spec.center,t={}
  local(car,x,y,z,t)
  const pane=spec.material==='laminate'||spec.material==='glass'
  const h=pane?.17:1
  let a=x+t.dx+h*j.dx,f=-z+t.ds-h*j.dz
  const turn=spec.steer?car.wheels[0].steer:0
  if(turn&&p.pivot){
    const x=a-p.pivot[0],s=f+p.pivot[2]
    a=p.pivot[0]+x*cos(turn)+s*sin(turn)
    f=-p.pivot[2]+s*cos(turn)-x*sin(turn)
  }
  const post=car.fall?.column
  const b=post?.angle&&y>post.y&&z<post.z+.235
  const u={y:y+t.dy+h*j.dy,z:-f}
  if(b)post.place(u,u.y,u.z)
  return {x:a+(j.cx||0),y:u.y+(j.cy||0),z:u.z+(j.cz||0),
    r:basis(turn+(j.aim||0),(j.dip||0)+(b?post.angle:0),h*j.rock)}
}
function position(car,j){
  const q=attachedPose(car,j)
  const [x,s]=car.point(0,0),h=cos(car.yaw),g=sin(car.yaw)
  const body={x,y:car.y-car.cg*car.pitch,z:-s,r:car.fall?.r??basis(car.yaw,car.pitch,car.roll)}
  const pos=project({},body,[q.x,q.y,q.z])
  const a=q.x,f=-q.z-car.cg
  const vx=car.u+car.rate*f,vs=car.v-car.rate*a
  return {...pos,r:product(body.r,q.r),vx:h*vx+g*vs,vz:g*vx-h*vs,vy:car.dy+car.dp*f+car.dr*a}
}
function strain(car,spec,i){
  const [x,cy,z]=spec.center,[w,,d]=spec.size
  const sx=spec.anchors?.[i][0]??x+(i?1:-1)*.338*w
  const y=spec.anchors?.[i][1]??cy
  const sz=spec.anchors?.[i][2]??z+(i?1:-1)*.317*d
  const {zones,frame}=car.structure
  let value=0
  const front=spec.anchors?sz:z,right=spec.anchors?sx:x
  for(const idx of [front<0?0:2,right<0?3:1]){
    const zone=zones[idx],cross=zone.side?-sz:sx,along=abs(zone.side?sx:sz)
    const u=sat(.5+.5*(cross-zone.center)/zone.span)*(zone.count-1)
    const k=min(zone.count-2,Math.floor(u))
    const a=zone.rails[k],b=zone.rails[k+1],t=u-k
    const gap=max(0,a.reach+(b.reach-a.reach)*t-along)
    const stroke=a.plastic+(b.plastic-a.plastic)*t
    const length=zone.depth
    const weight=sat(1-(gap-.055-.33*stroke)/(length*.91))
    const support=sat(1-(y-max(a.high,b.high)-.17)/.94)
    const peel=abs(a.bend-b.bend)*min(.88,zone.count*(zone.side?d:w)/(zone.span*3))
    value=max(value,(stroke+.43*peel)*weight*(.6+.4*support))
  }
  const q={}
  frame.sample(sx,y,-sz,q)
  return value+min(.125,Math.hypot(q.dx,q.dy,q.ds)*.47)
}

// Evaluate motion at a mount, in world space. A contact can stop a
// bracket while the chassis still travels at speed. When the last
// fastener tears, inherit that bracket motion including spin. A jump in
// a displaced support must not catapult a loose part through the car.
function carried(car,pos,j,dt){
  const h=cos(car.yaw),g=sin(car.yaw)
  pos.wx=h*car.dp-g*car.dr;pos.wy=-car.rate;pos.wz=g*car.dp+h*car.dr
  const last=j.previous
  if(!last||last.tick!==car.steps-1)return
  const {r}=pos,s=last.r
  const speed=max(Math.hypot(pos.vx,pos.vy,pos.vz),Math.hypot(last.vx,last.vy,last.vz))
  const x=pos.x-last.x,y=pos.y-last.y,z=pos.z-last.z
  const scale=min(1/dt,speed/max(1e-9,Math.hypot(x,y,z)))
  pos.vx=x*scale;pos.vy=y*scale;pos.vz=z*scale
  const dot=(a,b)=>r[a]*s[b]+r[a+1]*s[b+1]+r[a+2]*s[b+2]
  const u=dot(6,3)-dot(3,6),v=dot(0,6)-dot(6,0),w=dot(3,0)-dot(0,3)
  const rim=max(.12,...j.spec.size)
  const turn=min(.5/dt,speed/(rim*max(.000001,Math.hypot(u,v,w))))
  pos.wx=u*turn;pos.wy=v*turn;pos.wz=w*turn
  pos.limit=speed
}
function partMotion(f,p){
  const x=f.x-p.x,y=f.y-p.y,z=f.z-p.z
  f.vx=p.vx+p.wy*z-p.wz*y
  f.vy=p.vy+p.wz*x-p.wx*z
  f.vz=p.vz+p.wx*y-p.wy*x
  f.wx=p.wx;f.wy=p.wy;f.wz=p.wz
  if(p.limit===undefined)return
  const [a,b,c]=f.shape.size
  const speed2=f.vx*f.vx+f.vy*f.vy+f.vz*f.vz
  const spin2=((b*b+c*c)*f.wx**2+(a*a+c*c)*f.wy**2+(a*a+b*b)*f.wz**2)/12
  const q=min(1,p.limit/sqrt(max(1e-9,speed2+spin2)))
  f.vx*=q;f.vy*=q;f.vz*=q
  f.wx*=q;f.wy*=q;f.wz*=q
}

function loosePiece(car,pos,spec,cell,walls){
  const [a,b,c]=cell.size,m=spec.kg*(cell.fraction??1)
  const inertia=[b*b+c*c,a*a+c*c,a*a+b*b].map(n=>max(.00005,n)*m/12)
  const f=new RigidContact(m,inertia,cell.points,pos.r.slice(),walls)
  const origin=cell===spec?[0,0,0]:cell.center
  project(f,pos,origin)
  if(spec.flexible&&cell!==spec){
    // A bumper tab leaves the local, already displaced strip, not the
    // centre of an undeformed part.
    const [x,y,z]=spec.center.map((v,i)=>v+cell.center[i])
    const shift={}
    local(car,x,y,z,shift)
    const [cx,cs]=car.point(0,0)
    const body={x:cx,y:car.y-car.cg*car.pitch,z:-cs,r:car.fall?.r??basis(car.yaw,car.pitch,car.roll)}
    project(f,body,[x+shift.dx,y+shift.dy,z-shift.ds])
  }
  f.fragment=cell!==spec
  f.shape=cell
  if(!isLight(spec))partMotion(f,pos)
  return f
}

// The PVB layer holds the cracked glass in the frame. Individual hard
// islands turn slightly under load, opening real seams and exposed edges.
function laminate(car,j,pos,dt){
  const elapsed=(car.steps-j.step)*dt
  const open=sat(elapsed*25+.13)
  j.crack.front=min(j.crack.length,.012+elapsed*41)
  for(const f of j.pieces){
    const [x,y,z]=f.offset
    const d=f.shift*open
    project(f,pos,[x,y-d*.68,z+d])
    f.r=product(pos.r,basis(f.tilt*open,-f.shift*1.15*open,0))
  }
}
function detach(car,j,hit,speed,walls,dt){
  const {spec}=j
  const pos=position(car,j)
  carried(car,pos,j,dt)
  pos.nx=hit.nx;pos.nz=-hit.ns
  pos.rim=spec.side
  pos.span=min(.27,.4*max(...spec.size))
  j.failed=true
  j.step=car.steps
  car.version++
  const held=spec.material==='laminate'
  j.event={key:spec.key,material:spec.material,step:car.steps,speed,
    fragments:held?0:spec.cells?.length??1,held}
  car.failures.push(j.event)
  if(!held)tear(j.graph,j.tabs,car.steps)
  if(held&&!spec.cells)return
  if(held){
    const x=(hit.x-pos.x)*pos.r[0]-(hit.s+pos.z)*pos.r[6]
    // A remote load enters the screen through the lower bond. The
    // interlayer keeps neighbouring islands together as the crack grows.
    const [width,height,depth]=spec.size
    const focus=clamp(x,-.338*width,.338*width)
    const severity=sat((max(...j.pins)-.91)*.61+speed*.013)
    j.crack={focus,length:Math.hypot(height,depth)*(.28+.91*severity),front:0}
    j.pieces=spec.cells.map(({center})=>{
      const q=(center[0]-focus)**2+(center[1]+.34*height)**2
      const stress=Math.exp(-q*9.8)*severity
      return {offset:center,shift:stress*(.0008+.00042*car.debris.rng()),
        tilt:(car.debris.rng()-.5)*stress*.002}
    })
    return
  }
  car.debris.onPart(pos,spec.material,spec.flexible?.49*speed:speed,spec.kg)
  if(spec.seams?.length){
    const net=j.cohesion=new Cohesion(spec)
    const point=j.focus??[0,0,sign(spec.center[2])*.5*spec.size[2]]
    // Fastener motion can release the part as a unit. Only a direct
    // contact or a failed crush section drives the internal seam front.
    const share=spec.nose?.24:j.focus?.15:0
    net.damage(0,point,.5*spec.kg*speed*speed*share,car.steps)
    if(spec.flexible&&!spec.nose){
      // Distortion already stored across the skin at the moment the last
      // clip fails. An unstrained corner can still leave in one piece.
      const shift=spec.cells.map(cell=>{
        const [x,y,z]=cell.center.map((n,i)=>n+spec.center[i]),v={}
        local(car,x,y,z,v)
        return v
      })
      const energy=.5*spec.kg*speed*speed
      net.shear(shift,max(0,energy-net.work),car.steps)
    }
    net.release(shape=>loosePiece(car,pos,spec,shape,walls))
    j.pieces=net.pose
    j.event.fragments=net.bodies.length
  }else if(spec.cells)j.pieces=spec.cells.map(c=>loosePiece(car,pos,spec,c,walls))
  else j.body=loosePiece(car,pos,spec,spec,walls)
}

function rackDamage(car,j){
  const {spec}=j
  const [x,,z]=spec.center
  const {zones}=car.structure
  const end=z<0?0:2,side=x<0?3:1
  const windshield=spec.key==='windscreen'
  if(windshield||spec.key==='backlight'){
    // A crushed lower cowl racks the frame before the glass is in
    // direct contact with the obstacle. A rear hit loads the other pane.
    const station=zones[end]
    const peak=max(...station.rails.slice(1,-1).map(r=>r.plastic))
    const racking=station.limit*(car.p.kind==='heavy'?.54:.64)
    return peak/max(.125,racking)*.79
  }
  if(spec.material==='glass'){
    const zone=zones[side]
    const at=(-z-zone.center)/zone.span
    let depth=0
    for(const r of zone.rails){
      const proximity=sat(1-abs((r.s-zone.center)/zone.span-at)*2.65)
      depth=max(depth,r.plastic*proximity)
    }
    return depth/.19
  }
  return 0
}
// Outer lens, carrier and mounting tabs have different failure modes.
// A remote acceleration can pull the connector or unseat a mount. Only
// *direct* loading advances the crack front through the cover.
function isLight(spec){
  return spec.material==='lamp'||spec.material==='lens'
}
function aimLamp(car,j){
  const {center:[x,y,z],size:[w,,d],side}=j.spec
  const u=.39*w,v=-sign(z)*side*.39*d
  const a={},b={}
  local(car,x-u,y,z-v,a)
  local(car,x+u,y,z+v,b)
  const dx=2*u+b.dx-a.dx,dz=2*v-b.ds+a.ds
  const turn=Math.atan2(dz*u-dx*v,dx*u+dz*v)
  const angle=clamp(turn,-.68,.68)
  const rate=sat(Math.hypot(u,v)/.12)
  j.aim=(j.aim??0)+.34*(angle*rate-(j.aim??0))
  const roll=Math.atan2(b.dy-a.dy,Math.hypot(dx,dz))
  j.rock=clamp(roll,-.25,.25)*.62+j.rock*.24
  // A broken inner tab transfers the weight to the outer ear. Inset
  // follows the shortening of the actual strip underneath the lamp.
  const slip=max(0,2*Math.hypot(u,v)-Math.hypot(dx,dz))
  j.dip=1.8*j.deflect+min(.22,slip*1.15+(j.press??0)*.42)
  j.dz=-sign(z)*min(.068,.12*slip+.62*j.deflect)
  j.dy-=min(.04,slip*.34)
}
function contactPatch(j,pos,hit,push){
  const r=pos.r,{i,k}=hit,y=hit.j
  j.focus=[r[0]*i+r[3]*y+r[6]*k,r[1]*i+r[4]*y+r[7]*k,r[2]*i+r[5]*y+r[8]*k]
  j.press=push
  j.normal={nx:hit.a,ns:-hit.c}
}
function lampEvent(car,j,hit,speed){
  const {spec}=j
  j.failed=j.unplugged=true
  j.step=car.steps
  j.event={key:spec.key,material:spec.material,step:car.steps,speed,held:true,
    fragments:0,cover:0,optics:0,carrier:false}
  car.failures.push(j.event)
  car.version++
  if(!spec.cells)return
  const [x,y,z]=j.focus??[0,0,0]
  const span=max(.073,...spec.size)
  const split=spec.cells.filter(c=>c.housing).length>1
  const distances=spec.cells.map(c=>c.housing&&!split?Infinity:Math.hypot(
    c.center[0]-x,c.center[1]-y,c.center[2]-z))
  const near=min(...distances)
  j.pieces=spec.cells.map((cell,i)=>{
    const offset=cell.center
    const d=(distances[i]-near)/span
    return {held:true,offset,d,opening:0,local:offset,
      // Alternate within the thickness of bonded edges, never eject a
      // whole shell because all of its cells shared one trigger.
      seam:((i*17+3)%13)/13,turn:sign(offset[0]-x)||1}
  })
}
function locateLamp(f,root){
  project(f,root,f.local)
  f.r=f.hinge?product(root.r,f.hinge):root.r
}
// A part leaves the bracket with the measured velocity of that bracket,
// not an outward kick scaled with the launch speed of the whole car.
function releaseLamp(car,j,root,cell,held,env,dt){
  const {spec}=j
  const f=loosePiece(car,root,spec,cell,env.walls)
  const from=held??j.previous
  if(held){f.x=held.x;f.y=held.y;f.z=held.z;f.r=held.r.slice()}
  const v=held?.last??(from&&cell!==spec?project({},from,cell.center):from)
  let x=root.vx,y=root.vy,z=root.vz
  if(v){
    x=(f.x-v.x)/dt;y=(f.y-v.y)/dt;z=(f.z-v.z)/dt
  }
  // Socket position correction is not free kinetic energy. Normal speed
  // can fall to zero at the barrier, while the transverse launch is
  // limited to the elastic remainder of the bracket impulse.
  const event=car.events.at(-1)
  if(event&&j.press&&root!==j.body){
    const nx=event.nx,nz=-event.ns
    const dx=x-root.vx,dy=y-root.vy,dz=z-root.vz
    const vn=nx*dx+nz*dz
    const tx=dx-vn*nx,tz=dz-vn*nz
    const energy=max(0,event.speed**2-2*(j.paid||0)/spec.kg)
    const lateral=min(1,Math.sqrt(.031*energy+.12)/max(1e-7,Math.hypot(tx,dy,tz)))
    x=root.vx+vn*nx+tx*lateral
    y=root.vy+dy*lateral
    z=root.vz+vn*nz+tz*lateral
  }
  // The mounting transform is already at the end of this step.
  if(root!==j.body)f.born=car.steps
  f.seated=true
  const limit=max(1,Math.hypot(root.vx,root.vy,root.vz)+min(2.7,car.crashDv*.16))
  const scale=min(1,limit/max(.001,Math.hypot(x,y,z)))
  f.vx=x*scale;f.vy=y*scale;f.vz=z*scale
  const tilt=held?.opening??0
  f.wx=car.dp+tilt*3;f.wy=-car.rate+(held?.turn||0)*tilt*6;f.wz=car.dr+tilt*2
  if(held){
    if(root===j.body)inheritLamp(f,root)
    if(cell.optic===5)j.event.guide=(j.event.guide??0)+1
    else if(cell.optic)j.event.optics++
    else if(cell.housing)j.event.housing=(j.event.housing??0)+1
    else j.event.cover++
    // Small edge splinters, not a second spray the size of the lamp.
    if(!cell.optic&&!cell.housing&&j.event.cover<=4&&j.normal){
      const org={...j.normal,nz:-j.normal.ns,x:f.x,y:f.y,z:f.z,
        vx:f.vx,vy:f.vy,vz:f.vz,rim:spec.side}
      car.debris.burst(org,min(4,car.crashDv),[['lens',2]],.021,.014)
    }
  }
  j.event.fragments++
  car.version++
  return f
}
// Only the material still on a carrier participates in its next strike.
// Use the surviving cells' actual hinge poses. Coordinates in the render
// hierarchy are relative to the new centre of mass after this point.
export function carrierShape(j){
  if(!j.pieces)return j.spec
  const center=[0,0,0],size=[0,0,0],points=[],cloud=[]
  let fraction=0
  for(const [i,f] of j.pieces.entries()){
    if(!f.held)continue
    const cell=j.spec.cells[i]
    for(let k=0;k<3;k++)center[k]+=cell.fraction*f.local[k]
    fraction+=cell.fraction
  }
  if(fraction<1e-6)return null
  for(let k=0;k<3;k++)center[k]/=fraction
  for(const [i,f] of j.pieces.entries()){
    if(!f.held)continue
    const cell=j.spec.cells[i]
    // local can still alias the shared material-space cell centre.
    f.local=f.local.map((v,k)=>v-center[k])
    const pose={x:f.local[0],y:f.local[1],z:f.local[2],r:f.hinge??basis(0,0,0)}
    const q={}
    for(const p of cell.points){
      project(q,pose,p)
      points.push([q.x,q.y,q.z])
    }
    const source=cell.cloud??cell.points.flat(),r=pose.r
    for(let n=0;n<source.length;n+=3){
      for(let k=0;k<3;k++){
        const m=3*k
        const value=f.local[k]+r[m]*source[n]+r[m+1]*source[n+1]+r[m+2]*source[n+2]
        cloud.push(value)
        size[k]=max(size[k],abs(value)*2)
      }
    }
  }
  return {center,size,cloud,points,fraction}
}
// Fracture work belongs to a load increment, never to an arbitrary
// number of frames at the same crush depth. Distribute it over the
// remaining material near the loaded clip. Values are game tuning in J/kg.
function loadLamp(j,point,joules){
  if(!point||joules<=0||!j.pieces)return
  let total=0
  const span=max(.06,...j.spec.size)
  for(const [i,p] of j.pieces.entries()){
    if(!p.held)continue
    const c=j.spec.cells[i],u=p.local
    const d=((point[0]-u[0])**2+(point[1]-u[1])**2+(point[2]-u[2])**2)/(span*span)
    p.share=c.fraction/(.124+d)
    total+=p.share
  }
  if(!total)return
  for(const [i,p] of j.pieces.entries()){
    if(!p.held)continue
    const c=j.spec.cells[i]
    const cost=(c.housing?31:c.optic===5?13:c.optic?28:7)*(.79+.38*p.seam)
    p.work=(p.work||0)+joules*p.share/total
    p.load=p.work/(j.spec.kg*c.fraction*cost)
  }
  j.event.seamWork=(j.event.seamWork||0)+joules
}

// Keep the material velocity at the new centre of mass on either side
// of a split. A change of origin is not a kick or a hinge opening.
function inheritLamp(child,root){
  const x=child.x-root.x,y=child.y-root.y,z=child.z-root.z
  child.vx=root.vx+root.wy*z-root.wz*y
  child.vy=root.vy+root.wz*x-root.wx*z
  child.vz=root.vz+root.wx*y-root.wy*x
  child.wx=root.wx;child.wy=root.wy;child.wz=root.wz
  child.seated=root.seated
  child.recess=root.recess
}

function carryRemaining(car,j,root,env,dt,first){
  const shape=carrierShape(j)
  if(!shape){
    if(j.body)j.event.fragments--
    j.body=null
    j.event.carrier=false
    j.spent=true
    return
  }
  const f=first?releaseLamp(car,j,root,shape,null,env,dt):
    loosePiece(car,root,j.spec,shape,env.walls)
  if(!first)inheritLamp(f,root)
  // A surviving optical barrel and a side of the backing shell need not
  // have their centre of mass at the centre of the original bounding box.
  if(j.pieces){
    const cells=[]
    for(const [i,p] of j.pieces.entries())if(p.held){
      const c=j.spec.cells[i]
      cells.push({center:p.local,size:c.size,fraction:c.fraction})
    }
    if(cells.length)f.setInertia(inertiaOf({cells,kg:j.spec.kg},cells.keys(),[0,0,0]))
    f.lamp=cells.length>1
  }
  j.body=f
  j.event.carrier=true
}
function lampStep(car,j,plane,env,contact,dt,hit,speed,active,wheels){
  const {spec}=j
  if(j.spent)return
  const mounted=!j.body
  const push=mounted?retain(car,j,plane,env,contact,wheels,dt):0
  const root=j.body??position(car,j)
  const span=max(...spec.size),unit=clamp(span/.43,.39,1.22)
  const pressed=active&&j.focus&&push>.021*unit
  // Two tabs can tear under an oblique load without any lens fracture.
  const both=min(...j.pins)
  const clip=sat((both-.87)/1.04)
  const loadPeak=(j.press??0)/unit
  // Closing of the two mounting ears continues to load an already
  // indented cover after its face loses contact with the obstacle.
  const trapped=active&&mounted&&loadPeak>.016&&clip>0
  const overload=active&&((both>1.07&&push>.172*unit)||both>2.28||
    (trapped&&both>1.91&&loadPeak>.024)||
    (car.p.single&&both>1.34)||push>.268*unit)
  if(overload)tear(j.graph,j.tabs,car.steps)
  const torn=mounted&&active&&!supports(car,j,dt)
  if(!j.failed&&(torn||pressed&&spec.cells))lampEvent(car,j,hit,speed)
  if(!j.failed){
    j.previous=root
    return
  }
  let split=0
  if(j.pieces){
    if(mounted&&active&&j.focus&&loadPeak>.014){
      // Bracket strain and contact are separate paths. A torn mounting
      // ear on its own should not shatter a dry, uncompressed light.
      const stroke=max(loadPeak,.68*push/unit)
      const rate=min(abs(hit.speed),max(0,stroke-.019)*76)
      const work=.5*spec.kg*rate*rate
      if(work>(j.paid||0)){
        loadLamp(j,j.focus,work-(j.paid||0))
        j.paid=work
      }
    }else if(root.lamp&&root.contactWork>0){
      loadLamp(j,root.localHit,root.contactWork)
    }
    for(let i=0;i<j.pieces.length;i++){
      const f=j.pieces[i]
      if(!f.held)continue
      if(f.r)f.last={x:f.x,y:f.y,z:f.z}
      const cell=spec.cells[i]
      if(mounted&&(pressed||trapped)&&Number.isFinite(f.d)){
        const optics=cell.optic
        const pressure=max(push/unit,loadPeak*clip*.77)
        const strain=pressure+.086*clip-.018
        const drive=cell.housing?(strain-.099-f.d*.139)/.077:optics?
          (strain-(optics===5?.059:.073)-f.d*.033)/.028:
          (strain-f.d*.087)/(.042+.019*f.seam)
        // Delamination spreads from the contact patch. Keep a finite
        // travel time even when all the latches are crushed in one tick.
        f.opening+=min(dt*(cell.housing?64:optics?53:92)/(1+1.6*f.d),max(0,sat(drive)-f.opening))
        if(f.opening>0){
          const q=f.opening
          const [x,y,z]=f.offset
          const droop=optics?.017:.009
          f.local=[x+f.turn*q*.003,y-q*q*droop,z-sign(spec.center[2])*q*.006]
          f.hinge=basis(f.turn*(optics?.155:.048)*q,(f.seam-.7)*.18*q,-f.turn*droop*q*6)
        }
      }
      // Fracture propagation can outlast the tab. A second contact on
      // the road or a wheel also loads the remaining internal clips.
      if(f.load>=1&&split<2){
        const rate=cell.housing?39:cell.optic?52:73
        f.opening+=dt*rate*min(1.9,Math.sqrt(f.load))/(1+f.d)
      }
      locateLamp(f,root)
      if(f.opening>.96&&(mounted||f.load>=1)&&split<2)j.graph.cut(j.clips[i],car.steps)
      if(j.graph.owner(i)!==j.graph.owner('part')){
        j.pieces[i]=releaseLamp(car,j,root,cell,f,env,dt)
        split++
      }
    }
  }
  if(torn&&mounted){
    j.event.held=false
    j.event.releaseStep=car.steps
    carryRemaining(car,j,root,env,dt,true)
  }else if(!mounted&&split)carryRemaining(car,j,root,env,dt,false)
  j.previous=root
}
function seatLampCells(j,plane,env,contact){
  if(!j.pieces)return
  for(const [i,f] of j.pieces.entries()){
    if(!f.held)continue
    if(j.body){locateLamp(f,j.body);continue}
    const shape=j.spec.cells[i]
    const d=shellContact(f,shape,plane,.004,contact)
    if(d>0){f.x+=d*contact.a;f.y+=d*contact.b;f.z+=d*contact.c}
    f.y+=max(0,floorContact(f,shape,env.height,contact))
  }
}
function retain(car,j,plane,env,hit,wheels,dt=0){
  const {spec}=j
  // Start the contact search from the previous bracket deflection.
  // At a wheel / barrier corner there are two possible exits. Resetting
  // the housing to the undeformed socket each step can alternate between
  // the two and jump across the wing. Let the bracket unload at finite
  // speed and measure compression relative to the moving socket.
  const light=isLight(spec)
  const cx=j.cx||0,cy=j.cy||0,cz=j.cz||0
  j.cx=j.cy=j.cz=0
  const pose=position(car,j)
  const body=car.fall?.r??basis(car.yaw,car.pitch,car.roll)
  const length=light?Math.hypot(cx,cy,cz):0
  const keep=length?max(0,1-dt*4.4/length):0
  let x=keep*(body[0]*cx+body[1]*cy+body[2]*cz)
  let y=keep*(body[3]*cx+body[4]*cy+body[5]*cz)
  let z=keep*(body[6]*cx+body[7]*cy+body[8]*cz)
  pose.x+=x;pose.y+=y;pose.z+=z
  const pressure=d=>{
    const t=d+max(0,hit.a*x+hit.b*y+hit.c*z)
    if(light&&t>(j.press||0))contactPatch(j,pose,hit,t)
  }
  for(let k=0;k<4;k++){
    if(wheels){
      const depth=againstWheel(pose,spec,wheels,light&&car.structure.lid?.026:.007,hit)
      if(depth>0){
        pressure(depth)
        x+=depth*hit.a;y+=depth*hit.b;z+=depth*hit.c
        pose.x+=depth*hit.a;pose.y+=depth*hit.b;pose.z+=depth*hit.c
      }
    }
    const push=shellContact(pose,spec,plane,.006,hit)
    if(push>0){
      if(light)pressure(push)
      else if(spec.seams&&push>(j.press||0))contactPatch(j,pose,hit,push)
      x+=push*hit.a;y+=push*hit.b;z+=push*hit.c
      pose.x+=push*hit.a;pose.y+=push*hit.b;pose.z+=push*hit.c
    }
    const up=floorContact(pose,spec,env.height,hit)
    if(up>0){pose.y+=up;y+=up}
    if(push<.00001&&up<.00001)break
  }
  j.cx=body[0]*x+body[3]*y+body[6]*z
  j.cy=body[1]*x+body[4]*y+body[7]*z
  j.cz=body[2]*x+body[5]*y+body[8]*z
  return Math.hypot(x,y,z)
}

// A compound can be pinched even at zero centre speed. Load the seams
// by the differential displacement that neighbours would need to clear
// the same support. A single rigid translation does not load a seam.
// Only the unused share of work from this tear can drive these cuts.
function pinch(j,car,dt,wheels){
  const net=j.cohesion
  if(!j.spec.flexible||j.spec.nose||car.steps-j.step>Math.ceil(.13/dt))return false
  const remaining=.5*j.spec.kg*j.event.speed**2-net.work
  if(remaining<1e-5)return false
  const old=net.bonds.cuts,offset=[]
  const owner=parentSurface(car),hit={}
  for(const f of net.bodies){
    if(f.cells.length<2)continue
    const d=inside(owner,f,f.shape,.003,hit)
    if(d<.024&&againstWheel(f,f.shape,wheels,.006,hit)<.018)continue
    for(const i of f.cells){
      const p=net.pose[i],cell=j.spec.cells[i]
      const depth=inside(owner,p,cell,.003,hit)
      let a=0,b=0,c=0
      if(depth>0){a=hit.a*depth;b=hit.b*depth;c=hit.c*depth}
      const rim=againstWheel(p,cell,wheels,.006,hit)
      if(rim>0){a+=hit.a*rim;b+=hit.b*rim;c+=hit.c*rim}
      const trial={x:p.x+a,y:p.y+b,z:p.z+c,r:p.r}
      const other=shellContact(trial,cell,f.plane,.006,hit)
      if(other>0){a+=hit.a*other;b+=hit.b*other;c+=hit.c*other}
      offset[i]={dx:a,dy:b,ds:-c}
    }
  }
  if(offset.length)net.shear(offset,remaining,car.steps)
  return old!==net.bonds.cuts
}

export function partsStep(car,dt,env){
  const hit=car.events.at(-1)
  if(!car.joints.length)return
  const age=hit?(car.steps-hit.step)*dt:Infinity
  const impact=hit?hit.speed*(hit.share??1):0
  // A short acceleration pulse rocks accessories even outside the
  // contacted bay. Body strain dominates where the mount itself buckles.
  const speed=min(impact*1.14,car.crashDv)
  const fraction=sat((speed-.65)/max(impact,.1))
  const plane=worldPlanes(env.walls,car.nearby),contact={}
  let wheels=null
  const released=[]
  car.partsMoving=false
  for(const j of car.joints){
    if(j.load||hit&&j.spec.material==='cargo'&&j.spec.anchors?.length){
      payloadStep(car,j,env,plane,dt)
      continue
    }
    const optic=isLight(j.spec)
    const active=hit&&!car.fall&&age<=.32
    if(j.spec.nose&&!j.failed){
      // Separation follows the physical section failure. An unrelated
      // rear strike must not make the nose shed from acceleration alone.
      if(car.wing.nose[j.spec.key]<0){
        if(active)j.previous={...position(car,j),tick:car.steps}
        continue
      }
      const event=hit??{nx:-sin(car.yaw),ns:-cos(car.yaw)}
      detach(car,j,event,max(speed,car.peakImpact*.42),env.walls,dt)
    }
    if((!j.failed||optic&&!j.body&&!j.spent)&&active){
      const {spec}=j
      const rack=rackDamage(car,j)
      for(let i=0;i<j.pins.length;i++){
        const stroke=strain(car,spec,i)
        const t=spec.anchors?sat(.5+(spec.anchors[i][0]-spec.center[0])/max(.01,spec.size[0])):
          i/(j.pins.length-1)
        const stress=optic?
          .71*stroke/spec.stroke+min(.23,speed/spec.shock*.23)*(.91+.13*t):
          max(rack,stroke/spec.stroke)+(.94+.12*t)*speed/spec.shock*(.21+.48*fraction)
        // Use the instantaneous load for fatigue. A past spike may have
        // left a bent bracket, but cannot keep adding work indefinitely.
        j.forces[i]=stress
        j.pins[i]=max(j.pins[i],stress)
      }
      const [cx,cy,cz]=spec.center,half=.5*spec.size[0]
      const a=spec.anchors?pinStress(j,cx-half,cy,cz):j.pins[0]
      const b=spec.anchors?pinStress(j,cx+half,cy,cz):j.pins[1]
      j.state=max(...j.pins)
      const gap=sat((j.state-.42)/.69)
      const side=spec.side||1
      const target=gap*min(optic?.052:.082,spec.size[1]*.31+.013)
      j.deflect+=(target-j.deflect)*(1-Math.exp(-dt*75))
      j.dy=-j.deflect
      j.dx=j.deflect*.35*side
      j.dz=j.deflect*-.18
      j.rock=clamp((a-b)*.31+side*gap*.076,-.25,.25)
      if(j.state>.55||j.tabs.some(t=>t.off))j.loose=true
      if(optic){
        if(j.state>1.06)j.unplugged=true
        aimLamp(car,j)
      }
    }
    if(optic){
      if(hit&&!car.fall)wheels??=env.wheels??wheelShapes(car,true)
      lampStep(car,j,plane,env,contact,dt,hit,speed,active,wheels)
    }else if(!j.failed){
      const {spec,pins}=j
      const push=retain(car,j,plane,env,contact)
      // Surface covers bend with both attachment sites. The remaining
      // tab carries the load when only one side has yielded.
      const supported=!active||spec.material==='laminate'||supports(car,j,dt)
      if(spec.flexible){
        // The cover deforms against its support even after a single
        // tab gives way. A second clip needs a sustained peel load.
        const low=min(...pins),high=max(...pins)
        const peel=low>.89&&high>1.51&&(push>.057||high>2.27)
        const tear=peel||push>.195&&low>.65||low>1.84&&high>2.14
        if(active&&(tear||!supported))detach(car,j,hit,max(speed,min(impact*.73,push/dt)),env.walls,dt)
      }
      const travel=spec.material==='glass'?.015:
        spec.material==='trim'?.053:spec.material==='carbon'?.048:.078
      const overload=!spec.anchors&&(min(...pins)>1||max(...pins)>1.52)
      const snag=!!car.fall&&spec.material==='mirror'&&push>.016
      if(!spec.flexible&&!j.failed&&(snag||active&&(!supported||overload||push>travel))){
        detach(car,j,hit,max(speed,min(impact*.81,push/dt)),env.walls,dt)
      }
    }
    if(!j.failed){
      if(active&&!optic)j.previous={...position(car,j),tick:car.steps}
      continue
    }
    if(j.spec.material==='laminate'){
      if(!j.pieces)continue
      retain(car,j,plane,env,contact)
      laminate(car,j,position(car,j),dt)
      for(let i=0;i<j.pieces.length;i++){
        const f=j.pieces[i]
        const d=shellContact(f,j.spec.cells[i],plane,.006,contact)
        if(d>0){f.x+=d*contact.a;f.y+=d*contact.b;f.z+=d*contact.c}
      }
      continue
    }
    released.push(j)
  }
  if(!released.length&&(!hit||!car.debris.items.length))return
  // Finish every attachment before resolving loose islands, so this
  // step sees the same housing poses regardless of the GLB draw order.
  const owner=parentSurface(car)
  owner.fixed=[]
  for(const j of car.joints){
    const {spec}=j
    // The PVB interlayer still supports loads after the glass has
    // cracked. Keep the windshield in the contact set during rebound.
    if(j.failed&&spec.material!=='laminate'||j.load||spec.flexible||!spec.points?.length)continue
    owner.fixed.push(fixedFitting(position(car,j),spec))
  }
  wheels??=env.wheels??wheelShapes(car,true)
  for(const j of released){
    const loose=j.cohesion?.bodies??(j.body&&j.pieces?[j.body,...j.pieces]:j.pieces??[j.body])
    for(const f of loose){
      if(!f||f.held)continue
      f.plane=plane
      f.passes=car.realtime?2:4
      if(isLight(j.spec)&&owner.lid&&j.spec.center[2]<0){
        if(f.recess===undefined){
          const {size,center}=j.spec
          f.recess={top:center[1]+size[1]*.5+.012,sill:center[1]-size[1]*.5-.104,
            side:sign(center[0]),width:abs(center[0])+size[0]*.5,
            inner:max(0,abs(center[0])-size[0]*.5-.067),depth:size[2]}
        }
        f.slot=socket(owner,f)
        f.lipGap=.004+dt*min(10,Math.hypot(f.vx,f.vy,f.vz)+car.speed)
      }else if(owner.lid&&(j.spec.key==='skin'||j.spec.key.startsWith('skin-'))){
        f.slot=apron(owner,f)
        f.lipGap=.004+dt*min(10,Math.hypot(f.vx,f.vy,f.vz)+car.speed)
      }
      // No second dt on the frame of release. The joint already carried
      // the cell through the complete step before its last clip failed.
      if(f.born===car.steps){
        const d=shellContact(f,f.shape,plane,.004,f.hit)
        if(d>0){f.x+=d*f.hit.a;f.y+=d*f.hit.b;f.z+=d*f.hit.c}
        f.y+=max(0,floorContact(f,f.shape,env.height,f.hit))
        car.partsMoving=true
        continue
      }
      // One position recovery budget per fixed step, shared by all passes.
      // Otherwise a trapped part moves once per iteration with no momentum.
      f.recovery=.002+dt*min(18,max(car.speed,Math.hypot(f.vx,f.vy,f.vz)))
      f.peerGap=.008+1.19*f.recovery
      // The material pose of a newly torn clip may already be inside
      // a wheel well. Match the visible lip on release only. Do not
      // use this allowance between two independently moving vehicles.
      const fit=f.seated===undefined&&!plane.solids?.length
      f.rollingGap=fit?min(.15,2.8*f.peerGap):f.peerGap
      f.fixedGap=f.recovery
      f.supported=false
      f.floorY=env.height(f.x,-f.z)+.002
      const awake=!f.rest
      f.step(dt,env.height,.53,null,()=>returnContact(owner,f,dt,wheels))
      if(awake||!f.rest)car.partsMoving=true
      if(f.impact>1.45&&car.steps-j.step>9&&car.steps-(f.clink??-30)>24){
        const knocks=car.knocks??=[]
        const level=min(.24,.047*f.impact/sqrt(f.im))
        if(level>.014&&knocks.length<192){
          const hz=j.spec.material==='steel'?728:j.spec.material==='lamp'||j.spec.material==='glass'?3230:1310
          knocks.push({step:car.steps,level,hz})
          f.clink=car.steps
        }
      }
    }
    if(j.cohesion){
      const net=j.cohesion
      net.draw()
      const split=pinch(j,car,dt,wheels)
      if(net.afterImpact(env.walls,car.steps,split)){
        j.event.fragments=net.bodies.length
        car.version++
      }
      j.event.seamWork=net.work
    }
    if(isLight(j.spec))seatLampCells(j,plane,env,contact)
  }
}
