// SPDX-License-Identifier: MIT
// Material fragments in world XYZ. All randomness lives on the fixed
// simulation clock, so rewinding to a particular tick reproduces a spray.
import {chipSolid,chipFoot,chipBounds,chipPose,variants} from './chip.mjs'
import {parentSurface,returnChip,treadSpeed,againstWheel} from './owner.mjs'
import {worldPlanes,contactAt,tyreDepth,wheelShapes} from './contact.mjs'
const {sin,cos,sqrt,min,max,abs,hypot}=Math
const clamp=(t,a,b)=>min(b,max(a,t))
const sat=x=>clamp(x,0,1)
const limit=540
// Nominal half-length, thickness, density, restitution, ground friction,
// drag. Aero drag is higher for a thin paint flake than a steel fastener.
const matter={
  glass: [.016,.0021,2490,.23,.57,.43],
  lens:  [.019,.0022,1260,.29,.51,.48],
  trim:  [.029,.0028,1060,.22,.65,.54],
  paint: [.012,.00075,1360,.12,.74,1.17],
  steel: [.014,.0025,7450,.32,.55,.16],
  carbon:[.037,.0015,1520,.21,.62,.82],
  rubber:[.014,.0047,1190,.41,.86,.49],
  spark: [.008,.0006,7090,.36,.48,.65],
  dust:  [.073,.001,65,0,0,2]
}
const sample=(p,q)=>p.rng()*q
function shape(key,rng){
  const [length,thickness,rho,bounce,friction,drag]=matter[key]
  const size=length*(.245+1.66*rng()**2.68)
  const breadth=size*(key==='carbon'?.073+rng()*.21:key==='trim'?.156+rng()*.44:.29+rng()*.54)
  const h=min(breadth*.73,thickness*(.64+rng()*.61))
  return {key,size,breadth,h,bounce,friction,drag,density:rho,
    mass:max(.000002,size*breadth*h*rho*3.2)}
}

function impactSide(car,hit){
  const x=hit.x-car.x,s=hit.s-car.s
  const d=sin(car.yaw),c=cos(car.yaw)
  const lat=x*c-s*d,f=x*d+s*c
  const side=abs(hit.nx*c-hit.ns*d)>.7
  return {lat,f,side,index:side?(lat>0?1:3):(f>0?0:2)}
}
function reference(car,hit){
  const c=cos(car.yaw),d=sin(car.yaw)
  const {lat,f,side}=impactSide(car,hit)
  const y=hit.y??car.p.h*.91
  return {rim:side?Math.sign(f):Math.sign(lat),x:hit.x,y:max(.035,y),z:-hit.s,nx:hit.nx,nz:-hit.ns,
    vx:c*(car.u+f*car.rate)+d*(car.v-lat*car.rate),
    vy:car.dy+car.dp*f+car.dr*lat,
    vz:d*(car.u+f*car.rate)-c*(car.v-lat*car.rate)}
}

// The two layers of each crush strip form a continuous face. The
// interior boundaries are not exposed edges. A sphere between adjoining
// cells must clear the union, not bounce between their two hidden sides.
// Keep references to the live supports: each stroke moves the front.
export function particlePlanes(walls,peers){
  if(!walls.some(w=>w.absorber))return worldPlanes(walls,peers)
  const plane=worldPlanes(walls.filter(w=>!w.absorber),peers)
  let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity
  const pads=[]
  for(const {load} of walls)if(load?.skins)for(const q of load.skins){
    left=min(left,q.points[0].x);right=max(right,q.points[1].x)
    bottom=min(bottom,q.bottom);top=max(top,q.top)
    pads.push(q)
  }
  plane.bank={pads,left,right,bottom,top}
  return plane
}
export function particleContact(plane,x,y,z,r,hit){
  let d=contactAt(plane,x,y,z,r,hit)
  const bank=plane.bank
  if(!bank||x<bank.left-r||x>bank.right+r||y<bank.bottom-r||y>bank.top+r)return d
  let delta=0
  for(const {points:p,bottom,top} of bank.pads){
    if(x<p[0].x-r||x>p[1].x+r||y<bottom-r||y>top+r||z< -p[2].s-r)continue
    delta=max(delta,r-p[0].s-z)
  }
  if(!delta)return d
  let a=0,b=0,c=1
  if(x-bank.left+r<delta){delta=x-bank.left+r;a=-1;c=0}
  if(bank.right+r-x<delta){delta=bank.right+r-x;a=1;c=0}
  if(y-bank.bottom+r<delta){delta=y-bank.bottom+r;b=-1;a=c=0}
  if(bank.top+r-y<delta){delta=bank.top+r-y;b=1;a=c=0}
  if(delta>d){hit.a=a;hit.b=b;hit.c=c;return delta}
  return d
}

export class Debris{
  constructor(id){
    let seed=21371
    for(const ch of id)seed=Math.imul(seed,31)+ch.charCodeAt(0)|0
    this.rng=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
    this.items=[]
    this.counts={}
    this.emitted=0
    this.dissipation=0
    this.wheelHits=0
    this.hit={}
    this.pending=[]
    this.stepId=0
  }
  burst(org,speed,mix,energy,span=.18){
    // Large broken components are still driven by their own mounts.
    // The lightweight preset keeps just short-lived sparks and dust.
    if(this.lite){
      if(this.items.length>=28)return
      mix=mix.filter(([key])=>key==='spark'||key==='dust')
        .map(([key,n])=>[key,min(6,n)])
      if(!mix.length)return
    }
    const {rng}=this
    let spent=0
    const created=[]
    for(const [key,n] of mix){
      for(let i=0;i<Math.round(n);i++){
        const hot=key==='spark',dust=key==='dust'
        const chip=shape(key,rng)
        const slide=sample(this,2)-1,side=slide*span
        // Chips escape along the shearing edge of the joint. A glancing
        // hit throws them mainly tangentially, fine dust leaves more slowly.
        const hard=key==='steel'||key==='rubber'
        const scale=min(speed,35)*(hot?.8:dust?.146:hard?.265:key==='trim'?.34:.435)
        const sideBias=org.rim||Math.sign(side)
        const across=(rng()<(sideBias===1?.72:.28)?1:-1)
        const tangential=across*(.17+1.15*rng())*scale
        const launch=(.05+.38*rng())*scale
        const up=(rng()-.31)*scale*(hot?.58:dust?.97:.93)
        const x=org.x+org.nx*.022-org.nz*side,z=org.z+org.nz*.022+org.nx*side
        const y=max(.018,org.y+min(span,.16)*(rng()-.5))
        const dx=launch*org.nx-tangential*org.nz
        const dz=launch*org.nz+tangential*org.nx
        const spin=min(86,scale/(chip.size+.013))*(rng()-.5)*2
        const pick=rng()*variants
        chip.variant=Math.floor(pick)
        chip.tint=.59+.72*(pick-chip.variant)
        if(!hot&&!dust){
          if(key==='steel'&&chipSolid(key,chip.variant).bolt){
            chip.size=clamp(chip.size,.0035,.009)
            chip.breadth=chip.size
            chip.h=.86*chip.size
          }
          chipBounds(chip)
          chip.drag*=clamp(.016/chip.size,.62,2.7)
        }
        spent+=.5*chip.mass*(dx*dx+up*up+dz*dz)
        created.push(Object.assign(chip,{x,y,z,dx,dy:up,dz,spin,
          yaw:rng()*6.283,roll:rng()*3.1416,pitch:rng()*6.283,
          life:hot?.028+rng()*.139:dust?.27+rng()*.59:Infinity,
          age:0,asleep:false,grounded:false,contacts:0,hot,dust}))
      }
    }
    if(!created.length)return
    const ratio=min(1,sqrt(max(energy,0)/max(1e-7,spent)))
    this.dissipation+=spent*ratio*ratio
    for(const p of created){
      const inherit=p.dust?.31:p.key==='paint'?.45:.65
      p.vx=org.vx*inherit+p.dx*ratio
      p.vz=org.vz*inherit+p.dz*ratio
      p.vy=org.vy*inherit+p.dy*ratio
      p.serial=this.emitted+1
      p.lastFace=-1
      this.items.push(p)
      this.counts[p.key]=(this.counts[p.key]||0)+1
      this.emitted++
    }
    if(this.items.length>limit)this.items.splice(0,this.items.length-limit)
  }
  onPart(origin,material,speed,mass){
    const type=material==='mirror'||material==='laminate'?'glass':material==='lamp'?'lens':material
    const weight=min(1,sqrt(mass)*.76)*sat((speed-1.5)/12)
    const mix=type==='glass'||type==='lens'?
      [[type,12+weight*(material==='glass'?105:39)],['trim',4+weight*5],['dust',weight*6]]:
      type==='carbon'?[['carbon',9+weight*13],['dust',weight*4]]:
      type==='cargo'?[['trim',2+weight*3],['steel',2]]:
      [[type,3+weight*12],['paint',weight*9],['steel',2]]
    this.burst(origin,speed,mix,.085*mass*speed**2,origin.span??.103)
  }
  onImpact(car,event){
    const {p}=car,{index}=impactSide(car,event)
    // A bicycle knocking into a large truck cannot shatter the whole
    // front of the truck. Weight the burst by energy assigned to this end.
    const dv=event.other?event.speed*event.share:event.speed
    if(dv<2.15)return
    const jet=max(dv,min(1.83*dv,event.speed*.87))
    const amount=sat((dv-2)/17)*clamp((p.mass/950)**.25,.35,1.3)
    const count=1+Math.round(amount*9)
    const organic=car.wing?'carbon':p.kind==='cart'?'steel':'paint'
    const base=reference(car,event)
    this.burst(base,jet,[[organic,count],['trim',p.kind==='cart'?0:3*amount],
      ['dust',2+13*amount]],p.mass*dv*dv*.00036,min(p.width*.54,.33))
    this.pending.push({index,event,dv,jet,amount,stage:0})
  }
  tearing(car){
    for(const item of this.pending){
      const {index,event,dv,jet,amount}=item
      const zone=car.structure.zones[index]
      const peak=max(...zone.rails.map(q=>q.plastic))
      const steps=car.steps-event.step
      if(steps>91||item.stage>=4)continue
      // Different rivet lines let go at different local shortening.
      const threshold=[.025,.107,.239,.42][item.stage]*min(1,zone.limit/.64)
      if(peak<threshold)continue
      const stage=item.stage++
      let total=0
      for(const q of zone.rails)total+=q.plastic
      let choice=this.rng()*total
      const q=zone.rails.find(q=>(choice-=q.plastic)<=0)??zone.rails[4]
      const lx=q.x-(q.side?q.dir*q.bend:0),lf=q.s-(q.side?0:q.dir*q.bend)
      const [x,s]=car.point(lx,lf)
      const y=min(1.5,q.low+(q.high-q.low)*(.24+this.rng()*.56))
      const origin=reference(car,{...event,x,s,y})
      const scale=amount*(stage===0?.76:1)
      const exposed=stage>0||car.p.kind==='cart'||car.p.single
      const mix=[['dust',(11+2*stage)*scale],['paint',11*scale],
        [car.wing?'carbon':car.p.kind==='cart'?'steel':'trim',(16+5*stage)*scale]]
      if(exposed){
        mix.push(['steel',4*scale])
        if(dv>10)mix.push(['spark',min(22,scale*(stage===1?19:7))])
      }
      if(stage>1&&car.wheels.some(w=>w.broken||w.leak))mix.push(['rubber',9*scale])
      this.burst(origin,jet,mix,car.p.mass*dv*dv*.00062,min(car.p.width*.32,.24))
    }
    this.pending=this.pending.filter(item=>car.steps-item.event.step<92&&item.stage<4)
  }
  step(car,dt,environment){
    const e=car.events.at(-1)
    if(e&&this.last!==e){
      this.onImpact(car,e)
      this.last=e
    }
    if(this.pending.length)this.tearing(car)
    const items=this.items
    if(!items.length)return
    const {height,walls}=environment
    if(walls!==this.walls){this.plane=null;this.walls=walls}
    const plane=car.nearby?.length?particlePlanes(walls,car.nearby):(this.plane??=particlePlanes(walls))
    const wheels=environment.wheels??wheelShapes(car,true),hit=this.hit
    const owner=parentSurface(car)
    this.stepId++
    let j=0
    for(const p of items){
      p.ox=p.x;p.oy=p.y;p.oz=p.z
      p.age+=dt
      if(p.age>p.life)continue
      items[j++]=p
      // Keep dormant debris cheap, but wake it when a second car
      // actually rolls over it (including well after the first impact).
      if(p.asleep){
        if(this.stepId%3)continue
        let disturbed=false
        for(const w of wheels){
          if(abs(p.x-w.x)>w.radius+.17||abs(p.z-w.z)>w.radius+.17)continue
          const rolling=abs(w.w.omega)*w.radius
          if(!w.w.free&&rolling<.3&&abs(w.vx||0)+abs(w.vz||0)<.45)continue
          const y=max(p.y,(w.bed||0)+.001)
          if(tyreDepth(w,p.x,y,p.z,p.radius+.004,hit)>0){
            if(w.w.free){
              const f=chipPose(p,plane)
              if(!againstWheel(f,f.shape,[w],.0017,hit))continue
              p.asleep=false;disturbed=true
              break
            }
            const s=clamp((p.x-w.x)*w.a+(p.z-w.z)*w.c,-.01,.01)
            const kick=(s<0?-1:1)*min(3,(rolling+.7)*.41)
            p.asleep=p.grounded=false;p.contacts=0
            p.vx=.12*(w.vx||0)+kick*w.a
            p.vy=min(2,abs(kick)*.37)
            p.vz=.12*(w.vz||0)+kick*w.c
            p.spin=kick*7
            this.wheelHits++;disturbed=true
            break
          }
        }
        if(!disturbed){
          returnChip(owner,p,p.radius+.001,hit,dt)
          if(p.asleep)continue
        }
      }
      const air=1/(1+dt*(p.drag+(p.dust?2.8:.073*hypot(p.vx,p.vz))))
      p.vx*=air;p.vz*=air
      p.vy=p.vy*air+dt*(p.dust?.735:-9.81)
      p.x+=dt*p.vx;p.y+=dt*p.vy;p.z+=dt*p.vz
      if(!p.dust){
        p.yaw+=dt*p.spin*.36
        if(!p.grounded){
          p.roll+=dt*p.spin
          p.pitch-=dt*p.spin*.6
        }
      }
      // Recheck the whole chip against a moving wheel throughout its
      // life. A separating contact must not give it another kick.
      const bound=p.hot?min(.052,.002*hypot(p.vx,p.vy,p.vz))+.002:p.dust?p.size:p.radius+.001
      for(let step=0;step<3;step++){
        if(!p.dust)returnChip(owner,p,bound,hit,dt)
        let moved=false
        if(!p.dust)for(const w of wheels){
          if(abs(p.x-w.x)>w.radius+.2||abs(p.z-w.z)>w.radius+.2)continue
          let overlap=tyreDepth(w,p.x,p.y,p.z,bound+.006,hit)
          if(!overlap&&!w.w.guard)continue
          if(!p.hot&&(w.w.free||w.w.guard)){
            const f=chipPose(p,plane)
            overlap=againstWheel(f,f.shape,[w],.0021,hit,height(p.x,-p.z)+.0005)
            if(!overlap)continue
            if(w.w.free)overlap=min(overlap,.009)
          }
          if(!overlap)continue
          const d=p.vx*hit.a+p.vy*hit.b+p.vz*hit.c-treadSpeed(w,hit,dt)
          p.x+=hit.a*overlap;p.y+=hit.b*overlap;p.z+=hit.c*overlap
          const kick=min(7.2,max(0,-d)*(1+(step?0:p.bounce)))
          p.vx+=kick*hit.a;p.vy+=kick*hit.b;p.vz+=kick*hit.c
          if(!step&&d<-.03){p.contacts++;this.wheelHits++}
          if(kick>.09){p.spin*=.69;p.grounded=false}
          moved=true
        }
        const depth=particleContact(plane,p.x,p.y,p.z,bound,hit)
        if(depth>1e-7){
          const vn=min(0,p.vx*hit.a+p.vy*hit.b+p.vz*hit.c)*(1+(step?0:p.bounce))
          p.x+=depth*hit.a;p.y+=depth*hit.b;p.z+=depth*hit.c
          p.vx-=vn*hit.a;p.vy-=vn*hit.b;p.vz-=vn*hit.c
          p.spin*=.8
          moved=true
        }
        if(!moved||p.dust)break
      }
      const ground=height(p.x,-p.z)
      if(p.y>ground+bound+.001||p.dust)continue
      const foot=p.hot?min(.052,.002*abs(p.vy))+.0015:chipFoot(p)
      if(p.y>ground+foot+.00065)continue
      p.y=ground+foot+.00051
      if(p.vy>=.02)continue
      const rebound=-p.vy*p.bounce
      p.grounded=rebound<.17
      const speed=hypot(p.vx,p.vz)
      const loss=p.friction*(abs(p.vy)*(1+p.bounce)+9.81*dt*.66)
      const drag=max(0,1-loss/max(speed,.001))
      p.vx*=drag;p.vz*=drag
      p.vy=p.grounded?0:rebound
      p.spin*=p.grounded?.63:.72
      if(p.grounded&&!p.hot){
        // Settle on the closer broad face, keeping the in-plane heading.
        if(cos(p.pitch)<0)p.yaw+=Math.PI
        p.roll=cos(p.pitch)*cos(p.roll)>0?0:Math.PI
        p.pitch=0
        p.y=ground+chipFoot(p)+.00052
        if(speed<.041){p.asleep=true;p.vx=p.vz=p.spin=0}
      }
    }
    items.length=j
  }
}
