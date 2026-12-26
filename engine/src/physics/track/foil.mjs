// SPDX-License-Identifier: MIT
// Deformable front wing in world XYZ. Stations follow the measured leading
// edge, mainplane and upper flaps of wsformula.glb. The duplicated end
// stations are welded to the centre until the corresponding spar fails.
import {bindFoil} from './truss.mjs'
import {sheetDrag} from './aero.mjs'
import {Bonds} from './bonds.mjs'
import {Cluster,freeFlight} from './cluster.mjs'
import {Nose} from './nose.mjs'
import {wheelShapes,tyreDepth,contactAt,worldPlanes} from './contact.mjs'
const {cos,sin,sqrt,abs,sign,min,max}=Math
const clamp=(x,a,b)=>max(a,min(b,x))
export const sparStation=.103
const centre=[-.435,-.328,-.216,-.103,0,.103,.216,.328,.435]
const tips=[.435,.554,.678,.789,.852,.925]
const rows=4
const stride=2*rows
const ground=.002
// Millimetres in the wing frame. Chord extents and the upper/lower
// envelopes at the leading edge, 1/3, 2/3 and the trailing edge. The
// centre under the nose has no high rear flap. Capturing this cutout
// avoids projecting a fictitious solid through the nose on first contact.
const sectionsMM=[
  [-333,285,-104,-115,-63, 24, -43,-10,-11, 76],
  [-332,298,-109,-111,-26, 48, -46,  3, 63,126],
  [-317,285,-110,-118,-11, 85, -50,-38, 89,151],
  [-300,299,-110,-121, -7, 90, -50,-37, 94,146],
  [-270,308,-106,-109,  7, 91, -46,-22,104,143],
  [-248,313, -92,-119, -7, 95, -35,-14,111,140],
  [-220,315, -89,-101,-27, 58, -36,-20,101,126],
  [-204,326, -99,-120,-116,-94, -43,-18,71,105],
  [-198,335,-109,-118,-116,-102, -19,59,121,123],
  [-184,327,-103,-110,-105,-81, -60,-33,21,37]
]
function profile(x){
  const col=centre.indexOf(abs(x))-4
  const data=sectionsMM[col>=0?col:4+tips.indexOf(abs(x))]
  const [front,back,...ys]=data.map(n=>n*.001)
  return {front,back,low:ys.slice(0,rows),high:ys.slice(rows)}
}
// Independent upper and lower flaps. Intersections through the actual
// aerofoil, measured from wsformula.glb in millimetres. Each station
// stores |x|, leading/trailing z, then y pairs at four chord fractions.
const upper=[
  [145,-2366,-2224,220,224,217,242,239,255,272,276],
  [214,-2361,-2203,227,232,224,250,248,265,284,288],
  [292,-2353,-2184,234,239,229,255,252,269,289,293],
  [377,-2343,-2171,240,244,234,258,255,271,290,294],
  [435,-2339,-2167,245,250,238,262,257,273,289,293],
  [538,-2334,-2162,253,257,245,268,260,275,287,290],
  [624,-2326,-2158,246,250,236,259,250,265,277,281],
  [703,-2312,-2158,221,225,215,236,230,244,257,261],
  [773,-2299,-2157,200,204,197,217,215,228,242,245],
  [827,-2292,-2155,191,195,191,210,209,222,235,238]
]
const lower=[
  [145,-2518,-2332,141,147,136,169,161,183,201,202],
  [214,-2500,-2324,139,145,138,170,166,187,209,210],
  [292,-2486,-2315,141,147,141,173,171,192,216,217],
  [377,-2477,-2305,150,156,149,180,177,198,221,222],
  [435,-2470,-2301,157,163,155,187,183,204,226,227],
  [538,-2458,-2294,166,172,165,195,192,212,233,234],
  [624,-2448,-2287,164,170,163,191,188,207,226,227],
  [703,-2435,-2275,151,157,148,175,168,186,201,201],
  [773,-2424,-2264,135,140,131,157,149,166,179,179],
  [827,-2416,-2256,125,130,121,146,140,156,170,170]
]
function blade(row){
  const [,front,back,...y]=row
  const low=[],high=[]
  for(let i=0;i<y.length;i+=2){
    // Retain enough thickness for a non-degenerate torsion cell at
    // the knife edge. The binding still reproduces every skin point.
    low.push((y[i]-162)*.001)
    high.push((y[i+1]-152)*.001)
  }
  return {front:(front+2470)*.001,back:(back+2470)*.001,low,high}
}
function layout(side,mesh){
  const columns=mesh?mesh.map(a=>sign(side)*a[0]*.001):
    !side?centre.slice(3,6):abs(side)===4?centre.slice(5).map(x=>sign(side)*x):tips.map(x=>side*x)
  const strips=mesh?mesh.map(blade):columns.map(profile)
  const nodes=[]
  for(let i=0;i<columns.length;i++){
    const {front,back,low,high}=strips[i]
    for(let j=0;j<rows;j++){
      const z=front+(back-front)*j/(rows-1)
      for(const y of [low[j],high[j]])nodes.push({x:columns[i],y,z})
    }
  }
  return {columns,strips,nodes}
}
const sections={0:layout(0),1:layout(1),'-1':layout(-1),4:layout(4),'-4':layout(-4)}
const blades=[-2,2,-3,3]
for(const side of blades)sections[side]=layout(side,abs(side)===2?upper:lower)

// Pre-bind once in undamaged, wing-centred mesh space. Continue weights
// across the seam of a triangle cut at a slightly different span station.
export function foilBinding(side,x,y,z,out){
  const {columns,strips}=sections[side]
  let i=0
  while(i<columns.length-2&&(x-columns[i+1])*(sign(side)||1)>0)i++
  const u=(x-columns[i])/(columns[i+1]-columns[i])
  const l=strips[i],r=strips[i+1]
  const mix=(a,b)=>a+u*(b-a)
  const start=mix(l.front,r.front),end=mix(l.back,r.back)
  const f=(z-start)*(rows-1)/(end-start),j=clamp(Math.floor(f),0,rows-2),t=f-j
  const layer=key=>mix(l[key][j],r[key][j])*(1-t)+mix(l[key][j+1],r[key][j+1])*t
  const lo=layer('low')
  out.base=i*stride+2*j
  out.u=u;out.t=t;out.r=(y-lo)/(layer('high')-lo)
}
export function foilPoint(nodes,base,u,t,r,out){
  let x=0,y=0,z=0
  for(let j=0;j<8;j++){
    const n=nodes[base+(j&3)+(j&4?stride:0)]
    const w=(j&4?u:1-u)*(j&2?t:1-t)*(j&1?r:1-r)
    x+=w*n.x;y+=w*n.y;z+=w*n.z
  }
  out.x=x;out.y=y;out.z=z
}
function span(side){
  const nodes=sections[side].nodes.map(({x,y,z})=>({
    rx:x,ry:y,rz:z,x:0,y:0,z:0,ox:0,oy:0,oz:0,vx:0,vy:0,vz:0,
    side,weight:1,contact:0,bx:0,by:0,bz:0,inverse:0
  }))
  const beams=[]
  const join=(a,b,k,hard=false)=>{
    const length=Math.hypot(a.rx-b.rx,a.ry-b.ry,a.rz-b.rz)
    beams.push({a,b,length,rest:length,k,hard,peak:0,strain:0})
  }
  for(let i=0;i<nodes.length;i++){
    const n=nodes[i],j=i%stride
    if(j&1)join(n,nodes[i-1],.91,true)
    if(j>=2){
      join(n,nodes[i-2],.81)
      join(n,nodes[(i-2)^1],.53)
    }
    if(j>=4)join(n,nodes[i-4],.27)
    if(i>=stride){
      join(n,nodes[i-stride],.85)
      join(n,nodes[(i-stride)^1],.58)
      if(j>=2)join(n,nodes[i-stride-2],.39)
      if(j<stride-2)join(n,nodes[i-stride+2],.39)
    }
    if(i>=2*stride)join(n,nodes[i-2*stride],.37)
  }
  for(const {a,b,k} of beams){a.inverse+=k;b.inverse+=k}
  const relax=1.53/max(...nodes.map(n=>n.inverse))
  for(const n of nodes)n.inverse=relax
  return {nodes,beams,side,gap:0,mass:(abs(side)===4?1.7:side===0?2.1:abs(side)===1?2.2:.73)/nodes.length}
}

// Each flap spans both spars. A tip coming loose first peels the outer
// fasteners. Only a flap with no surviving fastener is a free fragment.
// The attachment maps distribute the opposite reaction to the same
// supporting nodes, including while the assembly is sliding on the road.
function fasteners(g,groups,bonds){
  g.pins=[]
  const side=sign(g.side)
  // The four rivet rows sit at |x|=145, 377, 624 and 827 mm.
  for(const station of [0,3,6,9]){
    const parent=groups[station>=6?side:4*side]
    const links=[]
    for(const k of station===0||station===9?[0,3,6]:[0,2]){
      const a=g.nodes[station*stride+k],m={}
      foilBinding(parent.side,a.rx,a.ry,a.rz,m)
      const target=[]
      let mass=1
      for(let j=0;j<8;j++){
        const b=parent.nodes[m.base+(j&3)+(j&4?stride:0)]
        const f=(j&4?m.u:1-m.u)*(j&2?m.t:1-m.t)*(j&1?m.r:1-m.r)
        if(abs(f)<1e-7)continue
        target.push({b,f})
        mass+=.044*f*f
      }
      links.push({a,target,k:.87/mass})
    }
    const edge=station===0||station===9
    const travel=edge?.034:.027
    const pin=bonds.join(g.side,parent.side,travel*.63,.021)
    g.pins.push(Object.assign(pin,{parent,links,pull:0,travel}))
  }
}
function hold(g,pass){
  for(const pin of g.pins){
    if(pin.off)continue
    for(const {a,target,k} of pin.links){
      let x=-a.x,y=-a.y,z=-a.z
      for(const {b,f} of target){x+=f*b.x;y+=f*b.y;z+=f*b.z}
      const d=sqrt(x*x+y*y+z*z)
      if(pass>=3)pin.pull=max(pin.pull,d)
      const scale=k*min(1,pin.travel*2.7/max(1e-8,d))*(1-.38*pin.damage)
      a.weight=.127
      x*=scale;y*=scale;z*=scale
      a.x+=x;a.y+=y;a.z+=z
      if(!pin.parent.hit?.rest)for(const {b,f} of target){
        const q=f*.044*b.weight
        b.x-=x*q;b.y-=y*q;b.z-=z*q
      }
    }
  }
}
function peel(car,g,bonds,dt){
  for(const pin of g.pins){
    bonds.load(pin,pin.pull,dt,car.steps)
    pin.pull=0
  }
  if(bonds.owner(g.side)!==g.side)return
  const last=g.pins.reduce((a,b)=>a.step>b.step?a:b).links[0].a
  const f=g.split={side:g.side,step:car.steps,fold:0,rest:false,grounded:false}
  car.wing.flaps.push(f)
  const speed=min(28,Math.hypot(last.vx,last.vy,last.vz))
  if(speed>3)car.debris.onPart({x:last.x,y:last.y,z:last.z,nx:sign(g.side),nz:0,
    vx:last.vx,vy:last.vy,vz:last.vz,rim:sign(g.side)},'carbon',speed,.27)
}

function basis(car){
  const w=car.wing
  const c=cos(car.yaw),d=sin(car.yaw),r=cos(car.roll),t=sin(car.roll)
  const p=cos(car.pitch),q=sin(car.pitch),g=cos(w.roll),h=sin(w.roll)
  const [x,s]=car.point(0,0)
  return n=>{
    const a=w.x+g*n.rx-h*n.ry,b=w.y+h*n.rx+g*n.ry,j=n.rz-w.s
    const X=r*a-t*(p*b-q*j),Z=q*b+p*j
    n.tx=x+c*X-d*Z
    n.ty=car.y-car.cg*car.pitch+t*a+r*(p*b-q*j)
    n.tz=-s+d*X+c*Z
  }
}
function constrain(beam,plastic){
  const {a,b}=beam,dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z
  const len=sqrt(dx*dx+dy*dy+dz*dz)
  const weight=a.weight+b.weight
  if(len<1e-7||!weight)return
  // Permanent shortening along the chord and diagonals. The transverse
  // thickness stays load bearing when a fold is pressed against the wall.
  const dl=len-beam.rest
  if(plastic&&!beam.hard){
    const crush=max(0,-dl-.034*beam.length)
    beam.rest=max(beam.rest-.18*crush,beam.length*.964)
    beam.peak=max(beam.peak,abs(beam.rest-beam.length))
  }
  beam.strain=dl/beam.length
  const f=(len-beam.rest)*beam.k/(len*weight)
  const u=f*a.weight,v=f*b.weight
  // The centre lattice has neighbours on both sides. Gather them
  // before moving any node so a square impact carries no solver-order yaw.
  if(!a.side){
    a.bx+=u*dx;a.by+=u*dy;a.bz+=u*dz
    b.bx-=v*dx;b.by-=v*dy;b.bz-=v*dz
    return
  }
  a.x+=u*dx;a.y+=u*dy;a.z+=u*dz
  b.x-=v*dx;b.y-=v*dy;b.z-=v*dz
}
function weld(a,b){
  a.x=b.x=(a.x+b.x)*.5
  a.y=b.y=(a.y+b.y)*.5
  a.z=b.z=(a.z+b.z)*.5
}

// The inner hardpoints and the two spar joints occupy different
// stations. Measure the opening before welding each pair. The damage
// front is independent of the two pylons and of the outer end plates.
function splice(g,root,side){
  const first=side<0?0:root.nodes.length-stride
  let gap=0
  for(let j=0;j<stride;j++){
    const a=root.nodes[first+j],b=g.nodes[j]
    const dx=a.x-b.x,dy=a.y-b.y,dz=a.z-b.z
    gap+=dx*dx+dy*dy+dz*dz
    weld(a,b)
  }
  return sqrt(gap/stride)
}

function delaminate(car,g,bonds,dt){
  const wing=car.wing
  if(g.split)return
  const atWall=g.nodes.some(n=>n.wall)
  // A wall corner can trap an inboard web before the nose has even
  // touched. Release it in shear without waiting for the pylons.
  const load=wing.drop?g.gap*(atWall?1:.54):
    atWall&&car.breaks[sign(g.side)]?max(0,g.gap-.015,1.1*(sqrt(g.error)-.028)):0
  if(!bonds.load(g.joint,load,dt,car.steps))return
  const n=g.nodes[1]
  const speed=min(34,Math.hypot(n.vx,n.vy,n.vz)+g.gap*180)
  g.split={side:g.side,step:car.steps,fold:0,rest:false,grounded:false,
    vx:n.vx,vy:n.vy,vs:-n.vz}
  wing.splits.push(g.split)
  wing.severed[sign(g.side)]=true
  car.debris.onPart({x:n.x,y:n.y,z:n.z,nx:sign(g.side),nz:0,
      vx:n.vx,vy:n.vy,vz:n.vz,rim:sign(g.side)},'carbon',speed,.48)
}

// Resolve solid boundaries, then feed tangential contact back into the
// motion of the loose part. No graphics data is read by the solver.
function collide(n,plane,wheels,hit){
  for(let j=0;j<wheels.length;j++){
    const w=wheels[j],span=w.radius+.009+.065
    if(abs(n.x-w.x)>span||abs(n.z-w.z)>span)continue
    const depth=tyreDepth(w,n.x,n.y,n.z,.009,hit,true)
    if(depth<=0)continue
    n.x+=depth*hit.a;n.y+=depth*hit.b;n.z+=depth*hit.c
    n.contact+=depth
    n.wheel=w
  }
  const depth=contactAt(plane,n.x,n.y,n.z,.004,hit)
  if(depth>0){
    n.x+=depth*hit.a;n.y+=depth*hit.b;n.z+=depth*hit.c
    n.contact+=depth
    n.wall=hit.wall
  }
  if(n.y<ground){
    const compression=ground-n.y
    const dx=n.x-n.ox,dz=n.z-n.oz
    const friction=min(1,.77*compression/max(1e-8,sqrt(dx*dx+dz*dz)))
    n.x-=friction*dx;n.z-=friction*dz
    n.contact+=compression
    n.y=ground
  }
}
function integrate(n,dt,attached,wing){
  n.ox=n.x;n.oy=n.y;n.oz=n.z
  n.flight=false;n.contact=0;n.wheel=null;n.wall=false
  n.vy-=9.81*dt
  n.predicted=n.vx**2+n.vy**2+n.vz**2
  n.x+=n.vx*dt;n.y+=n.vy*dt;n.z+=n.vz*dt
  n.weight=1
  if(!attached)return
  // The bonded pads occupy only a short part of the chord at the nose.
  // The outer span can twist about them before its end connection shears.
  if(abs(n.rx)>=.116||n.rz>=.025)return
  if(n.rx&&!wing.mounts[sign(n.rx)])return
  // Limit pylon travel. When one ear tears its old target can move
  // behind a barrier as the load shifts to the opposite rail.
  const x=n.tx-n.x,y=n.ty-n.y,z=n.tz-n.z
  const k=min(.94,.028/max(.00001,sqrt(x*x+y*y+z*z)))
  n.x+=x*k;n.y+=y*k;n.z+=z*k
  n.weight=.016
}
function update(n,dt,free){
  const x=n.x-n.ox,y=n.y-n.oy,z=n.z-n.oz
  // Decay numerical vibration without damping free flight. A projection
  // out of a corner must not create a faster fragment than the impact.
  const ratio=n.flight&&!n.contact?1:min(1,(sqrt(n.vx*n.vx+n.vy*n.vy+n.vz*n.vz)+3.8)*dt/
    max(1e-9,sqrt(x*x+y*y+z*z)))
  const groundDrag=n.y<=ground+.0001?max(0,1-min(.91,.76*n.contact/max(1e-7,sqrt(x*x+z*z)))):1
  const k=ratio*groundDrag*(n.wall?.89:free?1:.9994)
  n.vx=x*k/dt;n.vy=y*ratio*(free?1:.995)/dt;n.vz=z*k/dt
}
// Ground contact is insufficient for sleep if the vertical projection
// of the centre lies outside the support polygon. Check the angular gaps
// around the centre and allow for a small but finite contact footprint.
function supported(part,groups){
  const feet=[]
  for(const g of groups)if(g.hit===part){
    for(const n of g.nodes)if(n.y<=.006||n.wall||n.wheel)feet.push(n)
  }
  const margin=.012
  let outside=false
  for(const n of feet){
    const x=n.x-part.x,z=n.z+part.s
    if(x*x+z*z<margin*margin)return true
    let left=true
    for(const b of feet){
      if(b===n)continue
      const u=b.x-n.x,v=b.z-n.z
      const t=clamp(-(x*u+z*v)/max(1e-12,u*u+v*v),0,1)
      if((x+t*u)**2+(z+t*v)**2<margin*margin)return true
      if(x*v-z*u<0)left=false
    }
    if(left)outside=true
  }
  return feet.length>=3&&!outside
}
function report(part,groups,car,dt){
  let energy=0,limit=0,braced=false
  let x=0,z=0,vx=0,vy=0,vz=0,low=Infinity,high=-Infinity,peak=0,hit=0,count=0,damaged=0,crush=0
  for(const g of groups){
    if(g.hit!==part)continue
    for(const b of g.beams)if(b.peak>.0008){
      damaged++
      crush+=b.peak/b.length
    }
    for(const n of g.nodes){
      count+=g.mass
      x+=g.mass*n.x;z+=g.mass*n.z
      vx+=g.mass*n.vx;vy+=g.mass*n.vy;vz+=g.mass*n.vz
      energy+=g.mass*(n.vx**2+n.vy**2+n.vz**2)
      limit+=g.mass*n.predicted
      if(n.wheel){
        braced=true
        limit+=g.mass*(n.wheel.vx**2+n.wheel.vz**2)
      }
      low=min(low,n.y);high=max(high,n.y)
      peak=max(peak,n.vx*n.vx+n.vy*n.vy+n.vz*n.vz)
      if(n.y<=ground+.00012)hit++
    }
  }
  // Internal correction of a bent joint cannot accelerate an island.
  // Keep the velocity imparted by gravity, release and moving tyres.
  if(energy>limit){
    const k=sqrt(limit/energy)
    vx*=k;vy*=k;vz*=k
    for(const g of groups)if(g.hit===part)for(const n of g.nodes){
      n.vx*=k;n.vy*=k;n.vz*=k
    }
  }
  const d=1/count
  // The reference height is the centre of the deformed support
  // interval. Its lower face rotates with the wing, even upside down.
  part.x=x*d;part.y=(high+low)*.5;part.s=-z*d
  part.support=(high-low)*.5+ground
  part.vx=vx*d;part.vy=vy*d;part.vs=-vz*d
  part.fold=max(part.fold,min(.66,crush/max(1,damaged)))
  if(hit&&!part.landed)part.landed=car.steps
  part.grounded=!!hit
  const slow=vx*vx+vy*vy+vz*vz<(.047*count)**2
  part.quiet=hit>=2&&slow&&peak<.37**2?(part.quiet||0)+1:0
  if(part.quiet&&part.quiet%Math.ceil(.038/dt)===0&&supported(part,groups)){
    if(braced)part.brace=[car.x,car.s,car.yaw,car.steer]
    part.rest=true
    part.vx=part.vy=part.vs=0
    for(const g of groups)if(g.hit===part)for(const n of g.nodes)n.vx=n.vy=n.vz=0
  }
}

export class Foil{
  constructor(car,walls){
    this.plane=worldPlanes(walls)
    const pose=basis(car)
    const c=cos(car.yaw),d=sin(car.yaw)
    this.spans=[0,-4,4,-1,1,...blades].map(span)
    this.groups=Object.fromEntries(this.spans.map(g=>[g.side,g]))
    const bonds=this.bonds=new Bonds(['hull',...this.spans.map(g=>g.side)])
    this.mounts={}
    for(const side of [-1,1]){
      this.mounts[side]=bonds.join('hull',0)
      this.groups[side].joint=bonds.join(4*side,side)
      this.groups[4*side].joint=bonds.join(0,4*side,.019,.011)
    }
    for(const side of blades){
      const g=this.groups[side]
      fasteners(g,this.groups,bonds)
      // The beam stiffness is fixed in material space. Keep the same
      // order for nose / flap contacts in each of the seven passes.
      g.ribs=g.beams.filter(b=>b.k>.75)
    }
    this.hit={}
    this.peak=0
    this.nose=new Nose()
    this.pinch=new Map()
    for(const g of this.spans)for(const n of g.nodes){
      n.mass=g.mass
      pose(n)
      n.x=n.tx;n.y=n.ty;n.z=n.tz
      const vx=car.u+car.rate*(2.47-n.rz-car.cg),vs=car.v-car.rate*n.rx
      n.vx=c*vx+d*vs;n.vz=d*vx-c*vs
      n.vy=car.dy+car.dp*(2.47-n.rz-car.cg)+car.dr*n.rx
    }
    const datum=this.groups[0].nodes[0]
    for(const g of this.spans)g.cluster=new Cluster(g.nodes,datum)
    bindFoil(this.spans)
    this.spars=this.spans.filter(g=>!g.pins).map(g=>[g.side,g])
    this.bondRevision=-1
  }
  // The rivets on the outboard flange fail with that flange. The other
  // rivets may still carry the flap as part of an intact, *loose* span.
  supports(car){
    const {bonds,groups}=this
    for(const side of [-1,1]){
      if(!car.wing.mounts[side])bonds.cut(this.mounts[side],car.steps)
      if(!car.breaks[side]||groups[side].joint.off)continue
      bonds.cut(groups[side].joint,car.steps)
      for(const k of [2,3])for(const pin of groups[k*side].pins)
        if(pin.parent===groups[side])bonds.cut(pin,car.steps)
    }
  }
  components(car){
    for(const g of this.spans){
      const root=this.bonds.owner(g.side)
      const f=root==='hull'?null:root===0?car.wing.drop:
        car.breaks[root]||this.groups[root].split
      g.release=f&&g.hit!==f
      g.hit=f
    }
    if(this.bondRevision!==this.bonds.cuts){
      this.bondRevision=this.bonds.cuts
      this.sparShapes=Cluster.connected(this.bonds,this.spars)
      const free=new Map()
      for(const {nodes,hit} of this.spans)if(hit){
        if(!free.has(hit))free.set(hit,[])
        free.get(hit).push(...nodes)
      }
      this.loose=free
    }
  }
  wake(car,g,wheels){
    const f=g.hit
    if(!f?.rest)return
    const b=f.brace
    let touched=b&&(abs(b[0]-car.x)+abs(b[1]-car.s)+abs(b[2]-car.yaw)+abs(b[3]-car.steer)>.002)
    if(this.plane.solids)for(const n of g.nodes){
      if(contactAt(this.plane,n.x,n.y,n.z,.002,this.hit)>0&&this.hit.wall.peer){touched=true;break}
    }
    if(!touched&&(car.speed<.25||abs(car.s-f.s)>4||abs(car.x-f.x)>4))return
    for(const w of wheels){
      for(const n of g.nodes){
        if(tyreDepth(w,n.x,n.y,n.z,.001,this.hit)>.002){touched=true;break}
      }
      if(touched)break
    }
    if(touched){f.rest=false;f.brace=null;f.quiet=0}
  }
  step(car,dt){
    if(car.nearby?.length||this.plane.solids)this.plane=worldPlanes(car.walls,car.nearby)
    const pose=basis(car),wheels=wheelShapes(car,true)
    const parts=[],moving=[]
    this.supports(car)
    this.components(car)
    this.nose.sample(car)
    // Measure the compressed thickness under each tyre before projecting
    // the strip against the flat patch. The resulting road input acts on
    // unsprung mass, spring, damper and anti-roll bar on the next tick.
    for(const w of wheels){
      let pad=0
      const bed=w.bed
      w.bed=undefined
      for(const g of this.spans){
        if(!g.hit)continue
        for(const n of g.nodes){
          if(n.y>.072||abs(n.x-w.x)>.35||abs(n.z-w.z)>.35)continue
          if(tyreDepth(w,n.x,n.y,n.z,.012,this.hit)>0)pad=max(pad,min(.052,n.y+.012))
        }
      }
      w.w.debris+=clamp(pad-w.w.debris,-.0035,.006)
      w.bed=bed
    }
    // Wake the entire connected component if one patch is touched.
    for(const g of this.spans)this.wake(car,g,wheels)
    const cuts=this.bonds.cuts
    for(const g of this.spans){
      const f=g.hit,release=g.release
      g.gap=0
      if(f?.rest)continue
      moving.push(g)
      if(f)sheetDrag(g.nodes,stride,g.mass,dt)
      for(const n of g.nodes){
        if(!f&&!g.pins)pose(n)
        if(release&&abs(f.side)<=1){
          // Unloading of the broken spar. Inherit the nodal velocity,
          // including angular motion, instead of restarting the trajectory.
          const gain=g.side===f.side&&g.side?.43:.15
          n.vx+=(f.vx-n.vx)*gain
          n.vy+=(f.vy-n.vy)*gain
          n.vz+=(-f.vs-n.vz)*gain
        }
        integrate(n,dt,!f&&!g.pins,car.wing)
      }
    }
    this.pinch.clear()
    if(!moving.length)return
    const centre=this.groups[0]
    for(let pass=0;pass<7;pass++){
      for(const group of moving){
        const {beams,side,nodes}=group
        const strength=group.pins?.68:.87
        if(group.sweep)group.error=group.sweep(pass,strength)
        else{
          if(pass&1)for(let i=beams.length-1;i>=0;i--)constrain(beams[i],false)
          else for(const b of beams)constrain(b,pass===0)
          if(!side)for(const n of nodes){
            n.x+=n.bx*n.inverse;n.y+=n.by*n.inverse;n.z+=n.bz*n.inverse
            n.bx=n.by=n.bz=0
          }
          group.error=group.cluster.match(strength)
        }
        if(group.pins){
          if(!group.split)hold(group,pass)
          if(pass===1||pass===4||pass===6)
            for(const b of group.ribs)this.nose.edge(b.a,b.b)
        }else if(abs(side)===4&&!group.split){
          const gap=splice(group,centre,side)
          if(pass>=2)group.gap=max(group.gap,gap)
        }else if(abs(side)===1&&!car.breaks[side]){
          splice(group,this.groups[4*side],1)
        }
      }
      if(!(pass&1))for(const {parent,shape} of this.sparShapes){
        if(!parent.hit?.rest)shape.match(.104)
      }
      if(pass===6)for(const [part,nodes] of this.loose){
        if(!part.rest)freeFlight(nodes,dt)
      }
      for(const group of moving)for(const n of group.nodes){
        const pad=!group.hit&&abs(n.rx)<.116&&n.rz<.05
        n.contact+=this.nose.resolve(n,pad)
        collide(n,this.plane,wheels,this.hit)
      }
    }
    for(const group of moving){
      if(abs(group.side)===4)delaminate(car,group,this.bonds,dt)
      if(group.pins&&!group.split)peel(car,group,this.bonds,dt)
      let face=null,loss=0,landing=0
      for(const n of group.nodes){
        if(n.wall)face=n.wall
        // A near miss can be within the sleep tolerance. Only a real
        // contact can transfer a landing impulse to the span.
        if(n.contact&&n.y<=ground+.0001&&n.oy>ground+.0001)landing=max(landing,-n.vy)
        loss+=n.contact
        update(n,dt,group.hit)
      }
      // Dissipation depends on the actual contact displacement. Constant
      // drag on the entire span can hold an unstable piece upright.
      // Dissipate the impact of a *new* support touching down, without
      // applying a constant brake to airborne nodes of a tipping part.
      const damping=group.hit?1-min(.22,loss*.18)-min(.57,landing*.55):1
      for(const n of group.nodes){
        if(n.wheel&&face&&group.hit)this.pinch.set(n.wheel.w,face)
        n.vx*=damping;n.vy*=damping;n.vz*=damping
      }
      for(const b of group.beams){
        this.peak=max(this.peak,b.peak)
      }
    }
    if(cuts!==this.bonds.cuts)this.components(car)
    for(const {hit} of moving)if(hit&&!parts.includes(hit))parts.push(hit)
    for(const f of parts)report(f,this.spans,car,dt)
  }
}
