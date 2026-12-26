// SPDX-License-Identifier: MIT
// Material chips can return to a door, a loose lamp or a moving foil.
// Resolve these after the larger parts, once per fixed step. The particles
// sample the current surface velocity but do not add a second impact load
// to parts whose fracture work has already paid for this spray.
import {chipFoot,chipPose} from './chip.mjs'
import {particlePlanes,particleContact} from './debris.mjs'
import {againstWheel,returnChip,treadSpeed} from './owner.mjs'
import {velocity} from './loads.mjs'
const {min,max,abs}=Math

function flow(e,p){
  if(!e.flex)return velocity(e.f,p)
  // The independent flaps have local velocity gradients. Do not use
  // the car speed for a panel that has already struck the barrier.
  let a=0,b=0,c=0,s=0
  for(const n of e.flex.nodes){
    const d=(n.x-p.x)**2+(n.y-p.y)**2+(n.z-p.z)**2
    const q=1/(.0016+d)**2
    a+=n.vx*q;b+=n.vy*q;c+=n.vz*q;s+=q
  }
  return {x:a/s,y:b/s,z:c/s}
}

function deflect(p,a,b,c,speed,mu){
  const dv=speed-p.vx*a-p.vy*b-p.vz*c
  if(dv<=.0001)return
  const k=dv*(1+(dv>.42?p.bounce*.54:0))
  p.vx+=k*a;p.vy+=k*b;p.vz+=k*c
  p.spin*=mu
  if(dv>.18)p.contacts++
  if(p.vy>.12)p.grounded=false
}

// Small particle solids always have a dense cloud with a known radius.
// The deliberately negative offset in the swept test puts the whole
// support box behind the probe. No tree, wheel or contact point needed.
// supports() enumerates (-1,-1,-1) through (1,1,1), omitting zero.
// Axis 25-j is the negative of axis j even after the part rotates.
// Save the matching maximum during each minimum scan. This scratch is
// local to one synchronous contact, in the original half-space order.
const opposite=new Float64Array(13)
// Flexible spans are expressed in world coordinates. During a single
// scatter call a chip can move but cannot turn. Store both extrema on
// each common axis, but recompute centre and swept time after a slide.
const lowFlex=new Float64Array(13),highFlex=new Float64Array(13)
let flexMask=0
function chipDistance(s,x,y,z,radius,j,flex){
  const center=s.x*x+s.y*y+s.z*z
  const g=center+(-center-2*radius)
  if(j>=13)return g-(flex?highFlex:opposite)[25-j]
  if(flex&&flexMask&(1<<j))return g+lowFlex[j]
  const r=s.r,xyz=s.shape.cloud
  const a=r[0]*x+r[3]*y+r[6]*z,b=r[1]*x+r[4]*y+r[7]*z,c=r[2]*x+r[5]*y+r[8]*z
  let best=Infinity,high=-Infinity
  for(let i=0;i<xyz.length;i+=3){
    const dot=a*xyz[i]+b*xyz[i+1]+c*xyz[i+2]
    best=min(best,dot)
    high=max(high,dot)
  }
  if(flex){
    flexMask|=1<<j
    lowFlex[j]=best;highFlex[j]=high
  }else opposite[j]=high
  return g+best
}

// Clip the relative path, including the material support of the rotated
// chip, to all the half-spaces of the part. An incoming chip can cross
// both faces of a thin blade in one step. Use the entry face in that case.
function contact(e,p,plane,ground,dt,sweep,clip){
  const b=e.f
  const v=sweep?flow(e,p):null
  const dx=p.x-b.x,dy=p.y-b.y,dz=p.z-b.z
  const u=sweep&&p.ox!==undefined?p.ox-p.x+dt*v.x:0
  const w=sweep&&p.oz!==undefined?p.oz-p.z+dt*v.z:0
  const t=sweep&&p.oy!==undefined?p.oy-p.y+dt*v.y:0
  const radius=p.radius,pad=e.flex?.012:.0017
  // A rejected chip doesn't need any exact vertex projections. Test
  // the inexpensive swept sphere against all material planes first.
  // Retain each original support and entry time for surviving paths.
  // The 26 material axes come in opposite pairs. Both supports use
  // the same centre projection, but an asymmetric part has two offsets.
  const normals=e.axes
  for(let j=0;j<13;j++){
    const {x,y,z,h}=normals[j]
    const delta=u*x+t*y+w*z,s=x*dx+y*dy+z*dz
    if(s-h-pad+min(0,delta)>radius||-s-normals[25-j].h-pad+min(0,-delta)>radius)return false
  }
  const s=chipPose(p,plane)
  let floor
  let enter=-1,exit=1,best=Infinity,depth=0,side,incoming,travel=0
  if(clip&&e.ptr&&!e.flex&&s.shape.cloud.length<=96){
    floor=p.grounded?ground+chipFoot(p)+.0005:(s.floor??=ground+chipFoot(p)+.0005)
    const id=clip(e.ptr,s,dx,dy,dz,u,t,w,radius,pad,floor)
    if(!id)return false
    side=normals[abs(id)-1]
    depth=clip.depth
    if(id<0){incoming=side;travel=depth}
  }else for(let j=0;j<normals.length;j++){
    const n=normals[j]
    const {x,y,z,h}=n
    const delta=u*x+t*y+w*z
    const bound=x*dx+y*dy+z*dz-h-pad
    // Do not use the positive early-out box bound to time a crossing.
    const d=-chipDistance(s,x,y,z,radius,j,!!e.flex)-2*radius-bound
    if(d<=0){
      if(delta>=d)return false
      exit=min(exit,1-d/delta)
    }else{
      if(delta>=d){
        const time=1-d/delta
        if(time>enter){enter=time;incoming=n;travel=d}
      }
      // A chip under a panel may escape along the road. Do not press it
      // into the ground or give it the speed of the whole falling panel.
      floor??=p.grounded?ground+chipFoot(p)+.0005:(s.floor??=ground+chipFoot(p)+.0005)
      const lower=max(0,floor-p.y-y*d)
      const cost=d+lower*6
      if(cost<best){best=cost;depth=d;side=n}
    }
    if(exit<enter)return false
  }
  if(incoming){side=incoming;depth=travel}
  if(!side||depth<.00003)return false
  const {x,y,z}=side
  const speedAt=v??flow(e,p)
  const normal=x*speedAt.x+y*speedAt.y+z*speedAt.z
  // Limit the initial release from a crushed pocket. Incoming steps
  // still get the full swept correction. Do not count separation as speed.
  const advance=incoming?depth:min(depth,.007+dt*min(25,abs(normal)))
  p.x+=x*advance;p.y=max(floor,p.y+y*advance);p.z+=z*advance
  const speed=!incoming&&depth>radius?min(0,normal):normal
  deflect(p,x,y,z,speed,.82)
  p.asleep=false
  return true
}

function supports(p,ground,car,plane,wheels,dt,hit){
  const r=p.radius+.001
  if(car.returnSurface)returnChip(car.returnSurface,p,r,hit,dt)
  for(const w of wheels){
    if(abs(w.x-p.x)>w.radius+.2||abs(w.z-p.z)>w.radius+.2)continue
    const f=chipPose(p,plane)
    const d=againstWheel(f,f.shape,[w],.0021,hit,ground+.0005)
    if(!d)continue
    p.x+=hit.a*d;p.y+=hit.b*d;p.z+=hit.c*d
    deflect(p,hit.a,hit.b,hit.c,treadSpeed(w,hit,dt),.83)
  }
  const d=particleContact(plane,p.x,p.y,p.z,r,hit)
  if(d>0){
    p.x+=hit.a*d;p.y+=hit.b*d;p.z+=hit.c*d
    deflect(p,hit.a,hit.b,hit.c,0,.84)
  }
  const h=ground+chipFoot(p)+.0005
  if(p.y<h){p.y=h;p.vy=max(p.vy,0)}
}

// A one-dimensional occupancy mask per axis. A hash collision in any
// of the three 8 m periods can only add candidates. Keep original
// material order, including when the first contact moves a chip into
// another fitting. Wide sweeps fall back to the full conservative test.
const reach=.086
// Particle sweeps are synchronous. Reuse the occupancy words between
// fixed steps, including the idle tail after a large shatter.
let grid=new Uint32Array(0),bounds=new Float64Array(0)
function indexParts(list){
  const words=Math.ceil(list.length/32)
  if(grid.length<words*384){
    grid=new Uint32Array(words*384)
    bounds=new Float64Array(words*32*6)
  }else grid.fill(0,0,words*384)
  function span(axis,lo,hi,k){
    const first=Math.floor(lo*16),last=Math.floor(hi*16)
    const mask=1<<(k&31),offset=axis*128*words+(k>>>5)
    for(let b=first;b<=last&&b<first+128;b++)grid[offset+(b&127)*words]|=mask
  }
  for(let i=0;i<list.length;i++){
    const e=list[i],f=e.f,k=6*i
    const x=f.x-e.x,y=f.y-e.y,z=f.z-e.z
    const a=reach+e.sweep+.000001
    const x0=bounds[k]=e.x0+x,x1=bounds[k+1]=e.x1+x
    const y0=bounds[k+2]=e.y0+y,y1=bounds[k+3]=e.y1+y
    const z0=bounds[k+4]=e.z0+z,z1=bounds[k+5]=e.z1+z
    span(0,x0-a,x1+a,i)
    span(1,y0-a,y1+a,i)
    span(2,z0-a,z1+a,i)
  }
  return words
}

export function scatter(cars,list,env,wheels,dt,axes,clip){
  if(!cars.some(c=>c.debris?.items.length))return
  const words=indexParts(list)
  for(const car of cars){
    if(!car.debris?.items.length)continue
    let plane
    const hit={}
    for(const p of car.debris.items){
      if(p.hot||p.dust)continue
      // Deflection can change grounded state, but not the orientation
      // of an airborne chip until the next integration step.
      flexMask=0
      if(p.solid)p.solid.floor=undefined
      const ground=env.height(p.x,-p.z)
      for(let k=0;k<3;k++){
        let touched=false
        const x=k?p.x:p.ox??p.x,y=k?p.y:p.oy??p.y,z=k?p.z:p.oz??p.z
        const r=p.radius+.015
        // Index the midpoint so both ends include the entire chip.
        // A correction can move the second end. Recompute after
        // every hit and use the full list for wider sweeps.
        let ox=(Math.floor((x+p.x)*8)&127)*words
        let oy=((Math.floor((y+p.y)*8)&127)+128)*words
        let oz=((Math.floor((z+p.z)*8)&127)+256)*words
        let wide=r+.5*max(abs(x-p.x),abs(y-p.y),abs(z-p.z))>reach
        for(let word=0;word<words;word++){
          let mask=wide?-1:grid[ox+word]&grid[oy+word]&grid[oz+word]
          while(mask){
            const bit=31-Math.clz32(mask&-mask),id=word*32+bit
            mask&=mask-1
            if(id>=list.length)break
            const e=list[id],j=6*id
            const band=k?r:r+e.sweep
            if(bounds[j]>max(x,p.x)+band||bounds[j+1]<min(x,p.x)-band||
               bounds[j+2]>max(y,p.y)+band||bounds[j+3]<min(y,p.y)-band||
               bounds[j+4]>max(z,p.z)+band||bounds[j+5]<min(z,p.z)-band||
               p.asleep&&e.f.rest)continue
            e.axes??=axes(e.f)
            plane??=particlePlanes(env.walls,car.nearby)
            if(!contact(e,p,plane,ground,dt,!k,clip))continue
            touched=true
            ox=(Math.floor((x+p.x)*8)&127)*words
            oy=((Math.floor((y+p.y)*8)&127)+128)*words
            oz=((Math.floor((z+p.z)*8)&127)+256)*words
            wide=r+.5*max(abs(x-p.x),abs(y-p.y),abs(z-p.z))>reach
            mask=bit===31?0:(-1<<(bit+1))&(wide?-1:grid[ox+word]&grid[oy+word]&grid[oz+word])
          }
        }
        if(!touched)break
        supports(p,ground,car,plane,wheels,dt,hit)
      }
    }
  }
}
