// SPDX-License-Identifier: MIT
// A read-only display replica. Never clone the solver, its cyclic graphs,
// or the vertex clouds per frame. The two ends create the same reference
// topology once. Only the moving degrees of freedom cross the thread.
import {compound} from './cohesion.mjs'
import {Column} from './column.mjs'
import {Foil} from './foil.mjs'
import {walls,dt} from './vehicle.mjs'

const fields=s=>s.split(' ')
const vehicle=fields('x y s steps version u v dy yaw rate pitch dp roll dr ax as steer throttle braking crashDv peakImpact damage work noseLoss')
const wheel=fields('x y spin steer camber setback omega pressure wear angle slip load travel rod debris bed duct radiusNow upright use')
const belt=fields('side bias length rim rimLoad patchCount')
const node=fields('dx dy ds')
const rail=fields('plastic bend')
// A broken nose exposes a new rib. Its material z changes even when
// both offsets are zero, so it has to travel with the paint pose.
const panel=fields('x z dx dz')
const zone=fields('q')
const spatial=fields('q cross lift')
const sheet=fields('dx dy ds heat')
const face=fields('stroke shell lens apron crease')
const joint=fields('dx dy dz rock cx cy cz aim dip')
const beam=fields('strain peak broken')
const xyz=fields('x y z')
const chip=fields('x y z size h breadth age life variant pitch yaw roll tint vx vy vz serial')
const materials=fields('dust spark steel paint glass lens trim rubber carbon')

// One layout for both directions. Use the original Float64 values so that
// adjacent sheets still choose the same separating plane on a tight seam.
function channels(c,tape,read,inspect){
  const s=c.structure,f=s.frame,h=f.shell
  let k=0
  function take(o,keys){
    if(read)for(let j=0;j<keys.length;j++)o[keys[j]]=tape[k++]
    else for(let j=0;j<keys.length;j++)tape[k++]=o[keys[j]]??0
  }
  function rows(items,keys){
    for(let i=0;i<items.length;i++)take(items[i],keys)
  }
  function buffer(a){
    if(read)for(let i=0;i<a.length;i++)a[i]=tape[k+i]
    else tape.set(a,k)
    k+=a.length
  }
  take(c,vehicle)
  for(const w of c.wheels){
    take(w,wheel)
    take(w.anchor,node)
    if(w.belt){
      take(w.belt,belt)
      buffer(w.belt.draw)
      if(inspect)for(const a of [w.belt.inward,w.belt.dent,w.belt.patch])buffer(a)
    }
  }
  for(const z of s.zones){
    rows(z.nodes,z.spatial?spatial:zone)
    rows(z.rails,rail)
  }
  if(c.rider)rows(c.rider.nodes,xyz)
  rows(f.nodes,node)
  rows(h.nodes,node)
  for(const q of h.nodes){if(read){q.ux=tape[k++];q.uy=tape[k++];q.us=tape[k++]}
    else{tape[k++]=q.ux;tape[k++]=q.uy;tape[k++]=q.us}}
  for(const a of s.panels.strips){
    if(read)a.active=!!tape[k++]
    else tape[k++]=+a.active
    rows(a.nodes,panel)
  }
  if(s.cooler)rows(s.cooler.nodes,node)
  if(s.lid)rows(s.lid.nodes,sheet)
  if(s.member)for(const a of s.member.nodes){
    if(read){a.dx=tape[k++];a.q=tape[k++]}
    else{tape[k++]=a.dx;tape[k++]=a.q}
    if(inspect)for(const v of [a.chord,a.bend,a.mount]){
      if(read)v.peak=tape[k++]
      else tape[k++]=+v.peak
    }
  }
  if(s.fascia)for(const a of s.fascia.sides){
    take(a,face)
    for(const v of [a.bracket,a.lip,a.lid,a.twist,a.rim]){
      if(read)v.x=tape[k++]
      else tape[k++]=v.x
    }
  }
  if(inspect)for(const section of [...s.zones,f,h,s.cooler,s.lid]){
    if(section)rows(section.beams,beam)
  }
  for(const j of c.joints){
    take(j,joint)
    if(j.pins)buffer(j.pins)
  }
  if(c.foil)for(const g of c.foil.spans){
    rows(g.nodes,xyz)
    if(inspect){
      for(const n of g.nodes){
        if(read)n.contact=tape[k++]
        else tape[k++]=n.contact??0
      }
      for(const b of g.beams){
        if(read)b.peak=tape[k++]
        else tape[k++]=b.peak??0
      }
    }
  }
  for(const p of c.debris.items){
    if(read){
      // Most of the display tape during a two-car impact is fragments.
      // Keep the write layout above, but avoid thousands of dynamic
      // property lookups when restoring these identical records.
      p.x=tape[k++];p.y=tape[k++];p.z=tape[k++]
      p.size=tape[k++];p.h=tape[k++];p.breadth=tape[k++]
      p.age=tape[k++];p.life=tape[k++];p.variant=tape[k++]
      p.pitch=tape[k++];p.yaw=tape[k++];p.roll=tape[k++]
      p.tint=tape[k++];p.vx=tape[k++];p.vy=tape[k++];p.vz=tape[k++]
      p.serial=tape[k++]
      p.key=materials[tape[k++]]
      p.dust=p.key==='dust';p.hot=p.key==='spark'
    }else{
      take(p,chip)
      tape[k++]=materials.indexOf(p.key)
    }
  }
  return k
}

function pose(f){
  return f&&{x:f.x,y:f.y,z:f.z,r:f.r,held:f.held,rest:f.rest}
}
function geometry(j){
  // Send the membership list. The renderer shares the exact compound
  // builder and caches immutable geometry by this topology.
  const net=j.cohesion
  if(!net)return
  return net.bodies.map(f=>({...pose(f),cells:f.cells}))
}
function part(j){
  const {failed,loose,unplugged,step,crack}=j
  return {failed,loose,unplugged,step,crack:crack&&{focus:crack.focus,front:crack.front},
    body:pose(j.body),load:pose(j.load),pieces:j.pieces?.map(pose),clusters:geometry(j)}
}
function landing(p){return p&&{side:p.side,landed:p.landed,grounded:p.grounded,rest:p.rest}}
function wingState(c){
  const w=c.wing
  if(!w)return
  const {mounts,x,y,s,roll,severed,nose}=w
  const hits=new Map()
  return {mounts,x,y,s,roll,severed,nose:{cone:nose.cone,tip:nose.tip,end:nose.end},
    flaps:w.flaps.map(landing),events:{length:w.events.length},splits:{length:w.splits.length},drop:landing(w.drop),
    hits:c.foil?.spans.map(g=>{
      if(!hits.has(g.hit))hits.set(g.hit,landing(g.hit))
      return hits.get(g.hit)
    })}
}

// Each snapshot owns only its occupied prefix. The larger packing
// workspace stays in the solver, never in a transfer list.
let tape=new Float64Array(0)
export function snapshot(c,inspect=false){
  const s=c.structure,f=s.frame,h=f.shell,w=c.fall
  const size=8192+(inspect?24000:0)+c.debris.items.length*(chip.length+1)
  if(tape.length<size)tape=new Float64Array(Math.ceil(size/4096)*4096)
  const data=tape
  const n=channels(c,data,false,inspect)
  if(n>size)throw Error('载具显示数据超出容量')
  return {data:data.slice(0,n),inspect,partsMoving:c.partsMoving,
    wheels:c.wheels.map(w=>({broken:w.broken,free:pose(w.free),archSet:w.archSet?.slice()})),
    broken:s.broken,yielded:s.yielded,frame:{flex:f.flex,peak:f.peak,broken:f.broken,yielded:f.yielded},
    shell:{motion:h.motion,peak:h.peak,broken:h.broken,yielded:h.yielded},fascia:s.fascia?.broken,panels:s.panels.peak,
    joints:c.joints.map(part),wing:wingState(c),breaks:{'-1':landing(c.breaks[-1]),1:landing(c.breaks[1])},
    fall:w&&{...pose(w),column:w.column&&{x:w.column.x,y:w.column.y,z:w.column.z,angle:w.column.angle,c:w.column.c,s:w.column.s},
      hubs:w.hubs.map(({x,y,z,a,b,c,half,radius,restZ})=>({x,y,z,a,b,c,half,radius,restZ}))},
    items:c.debris.items.length,marks:c.marks,events:c.events.map(({step,speed})=>({step,speed})),
    failures:c.failures.map(({material,step,speed,fragments,cover})=>({material,step,speed,fragments,cover})),
    knocks:c.knocks,fixture:c.fixture&&{work:c.fixture.work,peak:c.fixture.peak,stroke:c.fixture.cells.map(v=>v.stroke)},
    walls:c.rider&&!c.fixture?c.walls:undefined,
    nearby:c.nearby?.map(({top,bottom,points})=>({top,bottom,points:points.map(({x,s})=>({x,s}))}))}
}

// Tyre strips are append-only until their oldest block rolls off. The
// solver sends poses over a single ordered channel. Restore the prefix
// there, before any slow panel jobs can finish out of order. Each packet
// keeps an immutable view of its own trail for as long as it is in flight.
export function newMarks(p,tail){
  const rows=p.marks
  const keep=tail?rows.lastIndexOf(tail)+1:0
  if(keep){
    p.keep=keep
    p.marks=rows.slice(keep)
  }
  return rows.at(-1)
}

export function joinMarks(p,previous){
  if(p.keep){
    const rows=p.keep===previous.length?previous:previous.slice(-p.keep)
    p.marks=p.marks.length?rows.concat(p.marks):rows
  }
  return p.marks
}

// A parked vehicle settles on its springs before the first input. Keep
// the simulation clock stopped only when two samples 1/4 s apart agree
// on the entire pose, including wheel loads and the deformed tread.
// Never apply this to a rolling trial, detached material or a replay.
const clock=vehicle.indexOf('steps')
export function parked(run,input){
  const c=run.car
  if(input.auto||input.drive||input.steer||input.brake||input.paused||run.other||
     c.speed||c.steer||c.throttle||c.rider||c.fall||c.events.length||c.partsMoving||
     c.damage||c.version||c.debris.items.length){
    run.restPose=null
    run.resting=false
    return false
  }
  if(run.resting)return true
  if(!c.steps||c.steps%90)return false
  const before=run.restPose,now=run.restPose=snapshot(c).data
  if(!before||before.length!==now.length)return false
  for(let i=0;i<now.length;i++){
    if(i!==clock&&!(Math.abs(before[i]-now[i])<1e-8))return false
  }
  run.resting=true
  return true
}

// Material workers need the bodies and their constraints, including
// the opponent, but draw neither skid marks nor loose particles. Strip
// only the trailing chip channels once, before fan-out. A subarray would
// still serialize the entire backing buffer to each worker.
export function surfacePose(p){
  const end=p.data.length-p.items*(chip.length+1)
  return {...p,items:0,data:p.items?p.data.slice(0,end):p.data,
    marks:[],events:[],failures:[],knocks:[]}
}

export function present(c,p,other){
  const s=c.structure
  if(c.fixture){
    c.fixture.work=p.fixture.work;c.fixture.peak=p.fixture.peak
    c.fixture.cells.forEach((q,i)=>q.move(p.fixture.stroke[i]))
  }
  c.walls=c.fixture?.walls??p.walls??walls
  c.partsMoving=p.partsMoving
  c.nearby=p.nearby?.map(q=>({...q,fittings:other?.joints}))
  c.events=p.events;c.failures=p.failures;c.marks=p.marks;c.knocks=p.knocks
  if(c.wing){
    c.wing=p.wing
    c.breaks={}
    for(const v of [-1,1])if(p.breaks[v])c.breaks[v]=p.breaks[v]
    if(p.wing.hits){
      c.foil??=new Foil(c,c.walls)
      c.foil.spans.forEach((g,i)=>g.hit=p.wing.hits[i])
    }else c.foil=null
  }
  if(p.fall?.column)Object.setPrototypeOf(p.fall.column,Column.prototype)
  c.fall=p.fall
  c.wheels.forEach((w,i)=>{
    Object.assign(w,p.wheels[i])
    if(c.fall)c.fall.hubs[i].w=w
  })
  s.broken=p.broken;s.yielded=p.yielded
  Object.assign(s.frame,p.frame)
  Object.assign(s.frame.shell,p.shell)
  s.panels.peak=p.panels
  if(s.fascia)s.fascia.broken=p.fascia
  c.joints.forEach((j,i)=>{
    const a=p.joints[i]
    j.failed=a.failed;j.loose=a.loose;j.unplugged=a.unplugged;j.step=a.step
    j.load=a.load;j.body=a.body;j.pieces=a.pieces
    if(a.crack&&j.crack)Object.assign(j.crack,a.crack)
    else j.crack=a.crack&&{...a.crack}
    if(a.clusters)for(const f of a.clusters)f.shape=compound(j.spec,f.cells)
    j.cohesion=a.clusters&&{bodies:a.clusters}
  })
  const list=c.debris.items
  while(list.length<p.items)list.push({})
  list.length=p.items
  const k=channels(c,p.data,true,p.inspect)
  if(k!==p.data.length)throw Error('载具显示数据长度不匹配')
}

// Display only. Neither endpoint belongs to the front-end vehicle. Never
// feed a fractional step back to the solver, replay or damage history.
function tween(a,b,t){return a===b?a:a+(b-a)*t}
function track(a,b,t,keys){
  if(!a||!b)return a
  const out={...a}
  for(const k of keys)out[k]=tween(a[k],b[k],t)
  return out
}

// Interpolate rotation on SO(3). For small rotations normalized linear
// interpolation of the quaternion avoids acos on hundreds of shards.
function quaternion(r){
  const tr=r[0]+r[4]+r[8]
  if(tr>0){
    const s=2*Math.sqrt(1+tr)
    return [(r[7]-r[5])/s,(r[2]-r[6])/s,(r[3]-r[1])/s,.25*s]
  }
  let i=r[0]>r[4]?0:1
  if(r[8]>r[i*4])i=2
  const j=(i+1)%3,k=(i+2)%3,s=2*Math.sqrt(1+r[i*4]-r[j*4]-r[k*4])
  const q=[]
  q[i]=.25*s;q[j]=(r[3*i+j]+r[3*j+i])/s;q[k]=(r[3*i+k]+r[3*k+i])/s
  q[3]=(r[3*k+j]-r[3*j+k])/s
  return q
}
function rotate(a,b,t){
  const p=quaternion(a),q=quaternion(b)
  const d=p[0]*q[0]+p[1]*q[1]+p[2]*q[2]+p[3]*q[3]
  let l=1-t,r=t
  if(Math.abs(d)<.995){
    const angle=Math.acos(Math.abs(d))
    l=Math.sin(l*angle);r=Math.sin(r*angle)
  }
  if(d<0)r=-r
  const x=l*p[0]+r*q[0],y=l*p[1]+r*q[1],z=l*p[2]+r*q[2],w=l*p[3]+r*q[3]
  const s=2/(x*x+y*y+z*z+w*w)
  return [1-s*(y*y+z*z),s*(x*y-z*w),s*(x*z+y*w),
    s*(x*y+z*w),1-s*(x*x+z*z),s*(y*z-x*w),
    s*(x*z-y*w),s*(y*z+x*w),1-s*(x*x+y*y)]
}
function rigid(a,b,t){
  if(!a||!b||a.rest&&b.rest||a.held!==b.held)return a
  const out=track(a,b,t,xyz)
  if(a.r&&b.r)out.r=rotate(a.r,b.r,t)
  return out
}
function jointAt(a,b,t){
  if(a.failed!==b.failed)return a
  const q={...a}
  if(a.body)q.body=rigid(a.body,b.body,t)
  if(a.load)q.load=rigid(a.load,b.load,t)
  if(a.pieces&&b.pieces)q.pieces=a.pieces.map((p,i)=>rigid(p,b.pieces[i],t))
  // A newly split cluster must never be connected to its neighbour by
  // array position. Its cell membership is its identity.
  if(a.clusters&&b.clusters)q.clusters=a.clusters.map((p,i)=>{
    const v=b.clusters[i]
    return v&&p.cells.length===v.cells.length&&p.cells.every((n,j)=>v.cells[j]===n)?rigid(p,v,t):p
  })
  return q
}
const wingMotion=fields('x y s roll'),hubMotion=fields('x y z a b c')
const spinIndex=wheel.indexOf('spin'),omegaIndex=wheel.indexOf('omega'),tau=2*Math.PI
const stride=chip.length+1,serial=chip.indexOf('serial')
export function between(c,a,b,t,storage){
  if(t<=0)return a
  if(t>=1)return b
  const x=a.data,y=b.data,size=x.length
  const left=size-stride*a.items,right=y.length-stride*b.items
  // A released nose appends a foil block after all fixed channels.
  const end=Math.min(left,right)
  if(!storage.tape||storage.tape.length<size)storage.tape=new Float64Array(size+1024)
  const data=storage.tape.subarray(0,size)
  for(let k=0;k<end;k++)data[k]=tween(x[k],y[k],t)
  data.set(x.subarray(end),end)
  const elapsed=(y[clock]-x[clock])*dt
  data[clock]=x[clock]
  data[clock+1]=x[clock+1]
  const out={...a,data}
  let k=vehicle.length
  out.wheels=a.wheels.map((p,i)=>{
    const w=c.wheels[i],s=k+spinIndex,v=k+omegaIndex
    const expected=elapsed*.5*(x[v]+y[v])
    // Wheel travel can exceed half a turn between actual poses.
    data[s]+=tau*t*Math.round((expected-(y[s]-x[s]))/tau)
    k+=wheel.length+node.length+(w.belt?belt.length+w.belt.draw.length:0)
    if(!p.free)return p
    return {...p,free:rigid(p.free,b.wheels[i].free,t)}
  })
  // Removal and birth change indices every few steps. Serial numbers
  // increase in insertion order, so this is a linear merge with no map.
  for(let i=left,j=right;i<size;i+=stride){
    const id=x[i+serial]
    while(j<y.length&&y[j+serial]<id)j+=stride
    if(!id||j>=y.length||y[j+serial]!==id)continue
    for(let h=0;h<serial;h++)if(x[i+h]!==y[j+h])data[i+h]=tween(x[i+h],y[j+h],t)
    j+=stride
  }
  out.joints=a.joints.map((q,i)=>jointAt(q,b.joints[i],t))
  if(a.wing)out.wing=track(a.wing,b.wing,t,wingMotion)
  if(a.fall&&b.fall){
    out.fall={...rigid(a.fall,b.fall,t),hubs:a.fall.hubs.map((p,i)=>track(p,b.fall.hubs[i],t,hubMotion))}
  }
  if(a.fixture)out.fixture={...a.fixture,stroke:a.fixture.stroke.map((p,i)=>tween(p,b.fixture.stroke[i],t))}
  return out
}
