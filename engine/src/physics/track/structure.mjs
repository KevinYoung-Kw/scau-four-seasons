// SPDX-License-Identifier: MIT
import {response,mountTravel} from './material.mjs'
import {envelope} from './fleet.mjs'
import {treadPatch} from './barrier.mjs'
import {Fascia,Crossmember} from './fascia.mjs'
import {noseTrim} from './nose.mjs'
import {stepWing,missingWing} from './wing.mjs'
import {PanelContact,bodyPlanes,contactAt} from './contact.mjs'
import {createTruss} from './truss.mjs'
import {Frame} from './frame.mjs'
// Reduced-order crush model. Nodes slide along the local crush axis of each
// zone. Axial springs in series feed the cell, shear links couple rows and
// neighbouring bays. q and set are metres inward, v in m/s and k in N/m.
const {abs,min,max,sign,hypot,cos,sin}=Math
const clamp=(v,a,b)=>max(a,min(b,v))
export const subdivisions=6

function zone(car,side,dir) {
  const {p}=car, race=car.model==='formula', front=dir===1
  const idx=(side?1:0)+(front?0:2),compact=p.generic
  const count=side?11:9,span=side?(compact?(p.nose+p.tail)*.5:p.base*5/9):p.width*(race&&front?.97:1)
  const center=side&&compact?(p.nose-p.tail)*.5:0
  const material=response(p,idx)
  const length=compact?p.limit[idx]:side?.285:race?(front?.76:.39):(front?.73:.57)
  const limit=length*material.stroke
  const depth=max(limit*1.11,compact?length*1.68:side?.54:length*1.54)
  const scale=p.depthScale??1
  const rails=[],nodes=[],beams=[]
  const mass=p.mass*.0032*material.mass
  function link(a,b,k,yieldAt,fracture=0,stroke=0) {
    k*=fracture?material.shear:material.rate
    const beam={a,b,k,c:.48*Math.sqrt(mass*k),yieldAt,fracture,stroke,
      set:0,peak:0,broken:false,strain:0}
    beams.push(beam)
    return beam
  }
  for(let j=0;j<count;j++){
    const t=2*j/(count-1)-1, outer=race&&!side&&front&&abs(t)>.48
    const shape=compact?envelope(p,idx,t):null
    const reach=compact?shape[0]:side?p.width:(front?p.nose:p.tail)-
      (race?(front?.23:.18):.34)*t*t-(race&&!front&&abs(t)>.75?.175:0)
    const x=side?dir*reach:t*span
    const s=side?center+t*span:dir*reach
    const low=compact?max(.025,shape[1]-.022):race?.065:.195
    const high=compact?max(low+.07,shape[2]):race?(side?.56:front?(outer?.215:.415):.71):(side?1.02:.74)
    const q={x,s,dir,side,limit,reach,low,high,grid:[],plastic:0,bend:0,
      wall:null,impulse:0,need:0,impact:0,lever:0}
    for(let row=0;row<2;row++){
      const line=[]
      for(let layer=0;layer<3;layer++){
        const f=dir*layer*depth*.5
        const n={x:x-(side?f:0),s:s-(side?0:f),y:row?high:low,
          q:0,v:0,force:0,fixed:layer===2}
        nodes.push(n)
        line.push(n)
        if(layer<2) {
          if(j)link(n,rails[j-1].grid[row][layer],p.mass*(layer?425:285),.024*scale,
            compact?(side?.143:.22)*scale:side?.143:race&&front&&abs(t-1/(count-1))>.48?.125:.219)
          if(row)link(n,q.grid[0][layer],p.mass*397,.019*scale,.184*scale)
        }
      }
      // Reserve part of the road car's frontal stiffness for the cross
      // member now carrying the eccentric load between the two crash boxes.
      // A door skin and its intrusion beam have a softer initial path
      // than the wheelhouse. Preserve sill stiffness near both axles.
      const bay=side&&(p.kind==='car'||!compact&&!race)
      const door=bay?clamp((.48*p.base-abs(s-car.cg)) / (.22*p.base),0,1):0
      const rate=side?3000*(1-door*(row?.45:.28)):!race&&front?1970:2290
      const k=p.mass*rate*(row?.83:1.17)*(outer?.7:1)*(p.reserve??1)
      // The softer outer stage bottoms out before the inner member.
      line.outer=link(line[0],line[1],k,.009*scale,0,limit*.53)
      line.inner=link(line[1],line[2],k*1.1,.014*scale,0,limit*.47)
      line.outer.line=line.inner.line=line
      q.grid.push(line)
    }
    rails.push(q)
  }
  return {rails,nodes,beams,side,dir,span,center,depth,count,limit,mass,material,compact,awake:0}
}

export class Structure {
  constructor(car) {
    this.frame=new Frame(car)
    this.zones=[zone(car,false,1),zone(car,true,1),zone(car,false,-1),zone(car,true,-1)]
    this.fascia=car.model==='su7'?new Fascia(this.zones[0]):null
    this.member=this.fascia?.member??(car.p.crossbar?new Crossmember(this.zones[0]):null)
    this.panels=new PanelContact(this.zones,car.model==='formula')
    this.rails=this.zones.flatMap(z=>z.rails)
    this.broken=0
    this.yielded=0
    this.plasticWork=0
    this.truss=createTruss(this)
  }
  step(car,walls,dt) {
    const h=dt/subdivisions
    if(this.truss){
      for(const z of this.zones)this.begin(car,walls,z,dt)
      // After the pulse, a folded panel can keep a residual preload
      // indefinitely. On the real-time path put only the unloaded crush
      // cells to rest. The sprung frame keeps all six substeps, and a
      // second wall or a vehicle contact wakes the entire truss.
      const hit=car.realtime&&car.events.at(-1)
      const unloaded=hit&&car.steps-hit.step>60&&
        !this.rails.some(q=>q.wall&&q.overlap>-.006)&&
        !this.zones.some(z=>z.nodes.some(n=>abs(n.v)>.15))
      this.truss.begin(unloaded)
      for(let i=0;i<subdivisions;i++)this.truss.step(h,subdivisions-i-1)
      this.truss.sync()
      for(const z of this.zones)if(z.awake)this.resolve(car,z,dt)
    }else for(const z of this.zones){
      this.begin(car,walls,z,dt)
      if(!z.awake)continue
      for(let i=0;i<subdivisions;i++)this.integrate(z,h,i)
      this.resolve(car,z,dt)
    }
    this.finish(car,walls,dt)
  }

  // World uses these same phases, synchronised at each substep, to solve
  // constraints with two yielding ends instead of an immovable stop.
  begin(car,walls,z,dt){
    const c=cos(car.yaw),d=sin(car.yaw),{p}=car,frame=this.frame
    z.racking=false
    for(const q of z.rails){
      q.previous=q.wall;q.peer=null;q.wall=null;q.impulse=q.highImpulse=0
      q.overlap=q.crush=q.brace=0
    }
    // Transform wall normals once per zone. Only the most restrictive
    // plane may constrain a given node on this step.
    for(const wall of walls){
      const {nx,ns}=wall, dx=car.x-wall.x, ds=car.s-wall.s
      const gap=dx*nx+ds*ns, tangent=dx*ns-ds*nx
      if(gap<0||gap>(p.range??3.4)||abs(tangent)>wall.half+(p.range??3.4))continue
      const rx=nx*c-ns*d,rs=ns*c+nx*d
      const incidence=-z.dir*(z.side?rx:rs)
      if(incidence<.35)continue
      for(const q of z.rails){
        if(q.reach<=0||q.low+car.y>wall.top)continue
        if(car.wing&&!z.side&&z.dir>0&&missingWing(car,q.x))continue
        frame.sample(q.x,(q.low+q.high)*.5,q.s,q)
        const x=q.x+q.dx-(z.side?z.dir*q.bend:0)
        q.trim=noseTrim(car.wing,z,q)
        const f=q.s+q.ds-q.trim-car.cg-(z.side?0:z.dir*q.bend)
        const lever=rx*f-rs*x
        const cross=z.spatial?(q.grid[0][0].cross+q.grid[1][0].cross)*.5:0
        const rib=car.wing&&!z.side&&z.dir>0&&abs(q.x)<.001?.084:0
        const margin=wall.half+rib-abs(tangent-lever-cross*(z.side?rx:-rs))+(p.single?.006:0)
        // At exactly 25% overlap a centreline can be tangent to the
        // outer edge. Opposite ends of the same box round to different
        // sides of zero. Require positive coverage on an exposed edge
        // only. Adjacent strips must still meet at their interior seams.
        if(margin<(wall.solid&&!wall.absorber?1e-9:0))continue
        // The cone presents a finite width at a corner. A lost
        // section can no longer hold the chassis away from the obstacle.
        const need=-(gap+rx*(q.x+q.dx)+rs*(q.s+q.ds-car.cg-q.trim))/incidence
        const crush=need-cross*(z.side?rs:rx)/incidence
        const overlap=(crush-q.bend)*incidence
        if(need<-.03)continue
        if(q.wall){
          const common=wall.solid&&q.wall.solid===wall.solid
          if(common?overlap>=q.overlap:need<q.need)continue
        }
        // Keep the entry face through rebound, including when a bent
        // mount moves further than the CG in one step. For a new corner
        // contact use the nearer edge rather than snapping across a wall.
        const approach=-(rx*car.u+rs*car.v+lever*car.rate)
        // Sliding past an end cap on the way out can bring a folded
        // bay into the *span* of a new face without an inward velocity.
        // It cannot supply an impact or plastic work on that face.
        if(q.previous!==wall&&approach<-.001)continue
        if(q.previous!==wall&&margin+.002+max(0,approach)*dt<overlap)continue
        q.wall=wall
        q.lever=lever
        q.need=need
        q.crush=crush
        q.overlap=overlap
        q.impact=approach
        q.incidence=incidence
        q.rx=rx
        q.rs=rs
        if(need>q.bend+.00001||need>=q.bend-.001&&approach>.001)z.awake=90
      }
    }
  }
  integrate(z,h,pass){
    const invMass=1/z.mass
    const member=z===this.zones[0]&&this.member
    for(const n of z.nodes)n.force=0
    for(const b of z.beams){
      if(b.broken)continue
      const a=b.a, end=b.b, delta=a.q-end.q
      // Return to the yield surface, with strain hardening in compression.
      // Shear can reverse and fracture. Axial crush is irreversible.
      const shear=b.fracture>0
      let yieldAt=b.yieldAt
      if(!shear){
        const {outer,inner}=b.line
        const {knee,packing}=z.material
        const crush=(outer.set+inner.set)/z.limit
        const fill=max(0,(crush-knee)/(1-knee))
        yieldAt*=1+1.52*b.set/b.stroke+packing*fill*fill*2.4
      }
      if(shear&&abs(delta)>b.fracture) {
        b.broken=true
        this.broken++
        continue
      }
      const change=shear?sign(delta-b.set)*max(0,abs(delta-b.set)-yieldAt):
        clamp(delta-b.set-yieldAt,0,b.stroke-b.set)
      if(change){
        if(!b.peak)this.yielded++
        b.set+=change
        b.peak=max(b.peak,abs(b.set))
        this.plasticWork+=abs(change)*yieldAt*b.k
      }
      b.strain=(delta-b.set)/yieldAt
      const force=b.k*(delta-b.set)+b.c*(a.v-end.v)
      a.force-=force
      end.force+=force
    }
    if(member&&member.solve(this,h))z.racking=true
    for(const q of z.rails){
      const end=q.wall?q.need-(subdivisions-pass-1)*h*q.impact/q.incidence:-Infinity
      for(const row of q.grid){
        for(let k=0;k<2;k++){
          const n=row[k]
          n.v+=h*invMass*n.force
          if(!k && n.q+h*n.v<end) {
            // The contact constraint supplies the missing impulse. Its
            // conjugate normal component drives the chassis and yaw.
            const v=min((min(z.limit+.035,end)-n.q)/h,max(0,q.impact/q.incidence)+2)
            const impulse=max(0,v-n.v)*z.mass
            q.impulse+=impulse/q.incidence
            if(row===q.grid[1])q.highImpulse+=impulse/q.incidence
            n.v+=impulse*invMass
          }
          n.q+=n.v*h
          if(n.q>z.limit+.035) {n.q=z.limit+.035;n.v=min(0,n.v)}
        }
      }
    }
  }
  resolve(car,z,dt){
    const c=cos(car.yaw),d=sin(car.yaw),{p}=car,frame=this.frame
    z.awake--
    // Accumulate at the centre of pressure on each wall before applying
    // friction. This keeps a centred impact symmetric even at full stroke.
    let moveX=0,moveS=0
    const contacts=new Map()
    // The bulkhead is shared by all rails that load the same face.
    // Project any remaining geometric overlap but spread the normal
    // reaction over the compression of the last braced section.
    const stops=new Map()
    for(const q of z.rails) {
      if(!q.wall)continue
      const {rx,rs,lever,incidence}=q
      const approach=-(rx*car.u+rs*car.v+lever*car.rate)
      // A glancing blow shares the edge with the adjacent zone. Fade
      // the grazing reaction in over the projected contact area.
      const coverage=clamp((incidence-.35)/.37,0,1)
      const factor=coverage*coverage*(3-2*coverage)
      q.impulse*=factor;q.highImpulse*=factor
      const onset=.59
      const depth=clamp((q.crush/(z.limit+.035)-onset)/(1-onset),0,1)
      if(approach<=0||!depth||q.overlap<-.002||!factor)continue
      const inv=1/p.mass+lever*lever/p.yawI
      // Implicit normal damper, 16 Hz at full stroke (estimated).
      const k=2*Math.PI*16*dt*depth*depth
      const load=factor*approach*k/((1+k)*inv)
      if(!stops.has(q.wall))stops.set(q.wall,{sum:0,peak:0})
      const face=stops.get(q.wall)
      q.brace=load
      face.sum+=load
      face.peak=max(face.peak,load)
    }
    for(const q of z.rails) {
      const [a,b]=q.grid
      q.bend=(a[0].q+b[0].q)*.5
      const plastic=max(a.outer.set+a.inner.set,b.outer.set+b.inner.set)
      if(plastic>q.plastic)this.damage(car,q,plastic)
      if(!q.wall)continue
      const {rx,rs,wall,incidence}=q
      const x=q.x+q.dx-(z.side?z.dir*q.bend:0)
      const f=q.s+q.ds-q.trim-car.cg-(z.side?0:z.dir*q.bend)
      if(q.brace){
        const face=stops.get(wall)
        const load=q.brace*face.peak/face.sum
        q.impulse+=load
        q.highImpulse+=load*.5
      }
      // A different face can become active as a bent rail rotates
      // past a corner. Never teleport the CG by the full depth of a
      // newly exposed face. Correct inward advance plus limited drift.
      const excess=max(0,q.crush-z.limit-.035)*incidence
      const hard=min(excess,dt*(max(0,q.impact)+min(1.5,excess*54)))
      const shift=hard-wall.nx*moveX-wall.ns*moveS
      if(hard>0&&shift>0){
        moveX+=wall.nx*shift
        moveS+=wall.ns*shift
      }
      if(!q.impulse)continue
      if(!contacts.has(wall))contacts.set(wall,{rx,rs,total:0,x:0,f:0,y:0,impact:0,rails:[]})
      const hit=contacts.get(wall)
      hit.total+=q.impulse
      hit.rails.push(q)
      // Transmit each row at the height at which it carries load.
      // The hard stop reacts through the lower longitudinal structure.
      const high=q.highImpulse/q.impulse
      q.pressureY=q.low+(q.high-q.low)*high
      hit.y+=q.impulse*q.pressureY
      hit.x+=q.impulse*x
      hit.f+=q.impulse*f
      hit.impact=max(hit.impact,q.impact)
    }
    for(const [wall,hit] of contacts){
      const {rx,rs,total,impact}=hit
      const x=hit.x/total, f=hit.f/total,centerY=hit.y/total
      const lever=rx*f-rs*x
      // A tall, flexible column and a short wheelbase can produce a
      // pitch impulse much larger than the energy available at contact.
      // Account for angular motion in the effective mass. The unsupported
      // part beyond the last braced rail yields, limiting the couple.
      const armY=p.h-(z.side?clamp(centerY,.75*p.h,1.12*p.h):centerY)
      const brace=min(.056*p.base,.41*min(...p.tyre))
      const momentArm=p.generic&&!p.single?clamp(armY,-brace,brace):armY
      const pitchArm=p.generic?momentArm*rs:0,rollArm=p.generic?momentArm*rx:0
      const approach=-(rx*car.u+rs*car.v+lever*car.rate+pitchArm*car.dp+rollArm*car.dr)
      // Resolve work at the moving face separately from the vehicle rails.
      const inv=1/p.mass+lever*lever/p.yawI+pitchArm**2/p.pitchI+rollArm**2/p.rollI
      const impulse=min(total,max(0,approach+min(1.45,impact*.1+.38))/inv)
      if(!impulse)continue
      wall.load?.push(impulse,approach)
      const arm=rs*f+rx*x
      const slip=rs*car.u-rx*car.v+arm*car.rate
      // With the transverse plane gone only the sliding tip of the nose
      // remains. It cannot pin the chassis sideways to the barrier.
      const friction=car.wing?.drop&&!z.side&&z.dir>0?.015:.39
      const drag=clamp(-slip/(1/p.mass+arm*arm/p.yawI),-friction*impulse,friction*impulse)
      const ix=impulse*rx+drag*rs,is=impulse*rs-drag*rx
      // Resolve the portion carried by the inner rails at the centre of
      // pressure. Limit the pulse seen by the frame at the rigid stop.
      const transfer=min(z.side?.51:.34,frame.mass*dt*(z.side?538:295)/impulse)/dt*
        (this.truss?.driven?.21:1)
      const pillar=z.side?.65:0
      if(pillar)frame.load(x,p.h,f+car.cg,ix*transfer*pillar,0,is*transfer*pillar)
      for(const q of hit.rails){
        const weight=(1-pillar)*transfer*q.impulse/total
        frame.load(q.x,q.pressureY,q.s,ix*weight,0,is*weight,true)
      }
      car.u+=ix/p.mass
      car.v+=is/p.mass
      car.rate+=(ix*f-is*x)/p.yawI
      car.dp+=is*momentArm/p.pitchI
      car.dr+=ix*momentArm/p.rollI
      car.peakImpact=max(car.peakImpact,impact)
      if(impact>3&&(!car.events.length||car.steps-car.events.at(-1).step>75)){
        car.events.push({step:car.steps,speed:impact,x:car.x+x*c+f*d,
          s:car.s+f*c-x*d,y:centerY,nx:wall.nx,ns:wall.ns})
        if(car.events.length>16)car.events.shift()
      }
    }
    car.x+=moveX
    car.s+=moveS
    const moving=z.racking||z.nodes.some(n=>abs(n.v)>.003)
    if(moving)z.awake=max(z.awake,3)
    if(moving||!z.awake||z.awake<4)car.version++
  }
  finish(car,walls,dt){
    const c=cos(car.yaw),d=sin(car.yaw),frame=this.frame
    tyreContact(car,walls,c,d,dt)
    tyreCorners(car,walls,c,d,dt)
    if(car.wing&&car.damage)scoops(car,walls,dt)
    if(car.wing&&car.damage)car.wing.nose.step(car,walls,dt)
    this.panels.step(car,walls,dt)
    if(this.truss?this.changed:frame.step(dt))car.version++
    this.changed=false
    car.work=this.plasticWork+frame.work+frame.shell.work+this.panels.work+(car.wing?.nose.work??0)
    this.fascia?.step(car,dt)
    stepWing(car,walls,dt)
  }
  damage(car,q,plastic) {
    const stroke=plastic-q.plastic
    q.plastic=plastic
    car.damage=max(car.damage,plastic)
    if(!q.side&&q.dir>0) {
      car.noseLoss=max(car.noseLoss,plastic/q.limit)
    }
    for(const w of car.wheels){
      if(w.free)continue
      const dist=hypot(q.x-w.x,q.s-car.cg-w.f)
      const slack=(q.side?.035:.12)*(car.p.depthScale??1)
      const yieldStep=clamp(plastic-slack,0,stroke)
      const alignment=q.side?1:clamp(1-abs(q.x-w.x)/(car.p.generic?max(.19,.87*car.p.width):.83),0,1)
      w.wear=min(1,w.wear+yieldStep*alignment*clamp((1.64*(car.p.scale??1)-dist)*1.8,0,1)*(q.side?2.6:1.37))
    }
  }
}

// A leading tyre or a fork on the edge of a wall can be the first
// load path into a bicycle. Leave a physical impulse and a record even
// if no rail has crossed the wall yet.
function wheelStrike(car,w,x,s,nx,ns,speed){
  if(!car.p.generic||speed<=3||car.events.length&&car.steps-car.events.at(-1).step<76)return
  car.peakImpact=max(car.peakImpact,speed)
  car.events.push({step:car.steps,speed,x,s,y:w.y+w.radius,nx,ns})
  if(car.events.length>16)car.events.shift()
}

// A step can touch both the plane and its corner. Use the same
// yielding hub on each path. A caster or centre fork has no left/right
// mate, but can still fold back or bend laterally.
// A wheel strikes below the mass centre. The longitudinal reaction
// also pitches the body. Include the same Jacobian in the normal speed,
// effective mass and angular impulse, including a rim grazing a corner.
function hubArm(car,w,rs){
  if(!car.p.single)return 0
  return rs*(car.p.h+car.y-w.y-w.radius)
}

function hubResponse(car,w,rx,rs,depth,approach,inv,dt){
  const p=car.p,limit=mountTravel(p)
  // Clearance before the hub bottoms out scales with the wheel and track.
  const lateralTravel=p.generic?p.width*.213:min(.4*w.radius,.2*abs(w.restX))
  const axial=rs*(w.front?-1:1)
  let fraction=0
  if(axial>.65){
    const bend=clamp((depth-.001)/axial,0,limit-w.mount)
    w.mount+=bend
    w.belt?.pinch(w,rx,rs,w.mount)
    w.setback+=w.front?bend:-bend
    depth-=bend*axial
    w.wear=min(1,w.wear+bend*3.9)
    fraction=w.mount/limit
  }
  if(w.side?rx*w.x<-(p.generic?.4*abs(w.restX):.48):abs(rx)>.6){
    const inset=clamp((depth-.005)/abs(rx),0,lateralTravel-w.inset)
    w.inset+=inset
    w.belt?.pinch(w,rx,rs,w.inset)
    w.x+=sign(rx)*inset
    if(!w.side)w.lateral+=sign(rx)*inset
    depth-=inset*abs(rx)
    w.wear=min(1,w.wear+inset*5.6)
    fraction=max(fraction,w.inset/lateralTravel)
  }
  // Implicit Kelvin–Voigt response per unit effective mass. A folded
  // mount damps harder as the tyre runs out of clearance.
  const c=8+78*max(fraction*fraction,clamp((depth-.006)/.023,0,1))
  const dv=max(0,dt*(3250*depth+c*max(0,approach))/(1+dt*(c+dt*3250)))
  return {depth,impulse:min(max(0,approach+.14),dv)/inv}
}

// Project a rolling cylinder on the barrier normal. Under severe crush the
// tyre can reach the wall before the remaining sheet metal. Fold the mount
// back, then use a hard stop. Tangential scrapes cannot push a tyre through.
function tyreContact(car,walls,c,d,dt) {
  const {p}=car
  let pads
  for(const wall of walls) {
    if(wall.load){
      if(pads)continue
      pads=walls.filter(f=>f.load)
    }
    const {nx,ns}=wall
    const dx=car.x-wall.x,ds=car.s-wall.s
    const gap=dx*nx+ds*ns,tangent=dx*ns-ds*nx
    if(abs(gap)>(p.range??2.65)||!wall.load&&abs(tangent)>wall.half+(p.range??2.65))continue
    const rx=c*nx-d*ns, rs=d*nx+c*ns
    let contact=0,moment=0,pitch=0,projection=0
    for(const w of car.wheels) {
      if(w.free)continue
      const f=w.f-w.setback,lever=rx*f-rs*w.x
      const half=w.half??(car.wing?(w.front?.145:.195):.141)
      // On an end face the CG can be past the plane while a single
      // wheel is still outside. Cull back faces per hub, not per chassis.
      const distance=gap+rx*w.x+rs*f
      const crossed=distance<0&&(w.prevX-wall.x)*nx+(w.prevS-wall.s)*ns>=0
      if(w.y>wall.top||!wall.load&&(distance<0&&!crossed||abs(tangent-lever)>wall.half+max(.44,w.radius+.075)))continue
      const a=cos(w.steer),b=sin(w.steer)
      const axis=(rx*a-rs*b)*cos(w.camber)
      // Rounded shoulder. Test the tangent coordinate at the actual
      // support point, which can be ahead of a hub outside the span.
      // At an end cap a nearly parallel tyre has a whole sidewall of
      // possible support points. A tiny yaw must not switch a centre fork
      // from the impact face to a lateral push ahead of the cap. Resolve
      // that finite corner in tyre coordinates below.
      if(!w.side&&wall.solid&&!wall.load&&abs(axis)>.95&&abs(tangent-lever)>wall.half)continue
      const radial=Math.sqrt(max(0,1-axis*axis)),round=p.kind==='cart'?0:min(.029,half*.57,w.radius*.2)
      const tau=(rs*a+rx*b)*cos(w.camber)
      const contactOffset=tau*(axis*(w.radius-round)/max(.00001,radial)-sign(axis)*(half-round))
      let patch
      if(wall.load){
        const x=car.x+c*w.x+d*f,s=car.s-d*w.x+c*f
        if(s>wall.s+w.radius||w.radius*2+w.y<.2)continue
        patch=treadPatch(pads,x,s,(c*a-d*b)*cos(w.camber),-axis,half,w.radius)
        if(!patch)continue
      }else if(abs(tangent-lever+contactOffset)>wall.half+.003)continue
      // Slightly flatter outer tread blocks on the road tyre.
      const support=(w.radius-round)*radial+(half-round)*abs(axis)+round+.005+(p.generic?(p.kind==='cart'?.005:.0025):car.wing?0:.009*radial*radial)
      let depth=patch?patch.depth:support-distance
      const lift=hubArm(car,w,rs)
      const approach=-(car.u*rx+car.v*rs+lever*car.rate+lift*car.dp)
      // A detached span can still bridge wall and tyre. Only transmit load
      // when the deformable skin actually touched both on the last step.
      // A fragment beside the wheel or in flight cannot brake the car.
      const jam=car.foil?.pinch.get(w)
      if(jam===wall&&approach>.05&&depth<0){
        const squeeze=clamp(depth+.53,0,.14)
        const impulse=min(approach*.12,dt*(squeeze*1630+approach*4))*p.mass
        contact+=impulse
        moment+=lever*impulse
        // This impulse passed through yielding carbon, not a hard stop
        // at the rim. Only the transmitted component loads the sidewall.
        w.wear=min(1,w.wear+impulse/p.mass*.066)
        car.structure.frame.load(w.x,w.radius,f+car.cg,rx*impulse/dt,0,rs*impulse/dt)
      }
      if(depth<=0)continue
      wheelStrike(car,w,car.x+c*w.x+d*f-nx*distance,car.s-d*w.x+c*f-ns*distance,nx,ns,approach)
      const inv=1/p.mass+lever*lever/p.yawI+lift*lift/p.pitchI
      const {depth:residual,impulse}=hubResponse(car,w,rx,rs,depth,approach,inv,dt)
      patch?.push(impulse,approach)
      const transfer=min(.4*impulse/dt,195*car.structure.frame.mass)
      car.structure.frame.load(w.x,w.radius,f+car.cg,rx*transfer,0,rs*transfer)
      contact+=impulse
      moment+=lever*impulse
      pitch+=lift*impulse
      projection=max(projection,residual-.005)
    }
    // Resolve both tyres from the same pre-contact velocity and gap.
    // Projecting or turning the vehicle between wheels biases a square hit.
    car.u+=rx*contact/p.mass
    car.v+=rs*contact/p.mass
    car.rate+=moment/p.yawI
    car.dp+=pitch/p.pitchI
    car.x+=nx*projection
    car.s+=ns*projection
  }
}

// The finite block can enter the side of a turned tyre even with the hub
// outside both face spans. Resolve the exposed corner in the tyre frame.
// The support across a cambered sidewall shrinks towards the tread ends.
function tyreCorners(car,walls,c,d,dt){
  const {p}=car
  for(const wall of walls){
    if(!wall.ends)continue
    for(const side of [-1,1]){
      if(wall.edge&&wall.edge!==side)continue
      const tx=-wall.ns*side,ts=wall.nx*side
      const dx=wall.x+tx*wall.half-car.x,ds=wall.s+ts*wall.half-car.s
      if(abs(dx)>(p.range??3.4)||abs(ds)>(p.range??3.4))continue
      for(const w of car.wheels){
        if(w.free)continue
        const f=w.f-w.setback,x=dx*c-ds*d-w.x,s=ds*c+dx*d-f
        if(w.y>wall.top||abs(x)>w.radius+.23||abs(s)>w.radius+.23)continue
        const a=cos(w.steer),b=sin(w.steer)
        const lat=x*a-s*b,along=x*b+s*a,r=w.radius
        const radial=r+.004-abs(along)
        if(radial<=0)continue
        const width=(w.half??(car.wing?(w.front?.145:.195):.141))*cos(w.camber)
          +abs(sin(w.camber))*Math.sqrt(max(0,r*r-along*along))
        const across=width+.004-abs(lat)
        if(across<=0)continue
        const moveSide=across<radial
        const rx=moveSide?-sign(lat)*a:-sign(along)*b
        const rs=moveSide?sign(lat)*b:-sign(along)*a
        const nx=c*rx+d*rs,ns=c*rs-d*rx
        if(nx*(tx+wall.nx)+ns*(ts+wall.ns)<0)continue
        const lever=rx*f-rs*w.x
        const lift=hubArm(car,w,rs)
        const approach=max(0,-(rx*car.u+rs*car.v+lever*car.rate+lift*car.dp))
        const depth=min(across,radial)
        wheelStrike(car,w,car.x+dx,car.s+ds,nx,ns,approach)
        const inv=1/p.mass+lever*lever/p.yawI+lift*lift/p.pitchI
        const {depth:residual,impulse}=hubResponse(car,w,rx,rs,depth,approach,inv,dt)
        wall.load?.push(impulse*max(0,-ns),approach)
        car.x+=nx*residual
        car.s+=ns*residual
        car.u+=rx*impulse/p.mass
        car.v+=rs*impulse/p.mass
        car.rate+=lever*impulse/p.yawI
        car.dp+=lift*impulse/p.pitchI
        const force=min(.38*impulse/dt,car.structure.frame.mass*180)
        car.structure.frame.load(w.x,r,f+car.cg,rx*force,0,rs*force)
      }
    }
  }
}

// Inboard cooling scoops on the F1 can reach the short end face even when
// the tread misses it. Their weaker lip yields towards the upright. Carry
// the pulse through the pickup instead of displacing the entire tyre.
const frontScoop=[[.244,.06,-.185],[.244,.125,-.189],[.236,.153,-.181],[.254,.11,0],[.254,-.12,.04]]
const rearScoop=[[.29,.125,-.159],[.29,.063,-.189],[.301,0,-.198],[.297,-.04,.192],[.28,-.13,.145]]
function scoops(car,walls,dt){
  const plane=bodyPlanes(car,walls)
  if(!plane.faces.length)return
  const hit={}
  const {pitch,roll}=car,r=cos(roll),t=sin(roll),p=cos(pitch),q=sin(pitch)
  for(const w of car.wheels){
    if(w.free)continue
    const a=cos(w.steer),b=sin(w.steer),u=cos(w.camber),v=sin(w.camber)
    const side=-sign(w.restX)
    let stroke=0
    for(const [half,y,z] of w.front?frontScoop:rearScoop){
      const f=side*(half-w.duct)
      const x=w.x+a*(u*f+v*y)-b*z
      const h=w.y+w.radius-car.y+car.cg*pitch+u*y-v*f
      const s=w.setback-w.f-car.cg+b*(u*f+v*y)+a*z
      const gap=contactAt(plane,r*x+t*h,p*(r*h-t*x)+q*s,p*s-q*(r*h-t*x),.005,hit)
      if(gap<=0)continue
      const x0=r*hit.a-t*(p*hit.b-q*hit.c),z0=q*hit.b+p*hit.c
      const incidence=-side*(x0*a+z0*b)*u
      if(incidence<.24)continue
      stroke=max(stroke,min(.063-w.duct,gap/incidence))
    }
    if(!stroke)continue
    w.duct+=stroke
    const impulse=car.p.mass*min(car.speed*.004,stroke*3)
    const fx=-side*impulse*a,fs=side*impulse*b
    car.u+=fx/car.p.mass
    car.v+=fs/car.p.mass
    car.rate+=(fx*(w.f-w.setback)-fs*w.x)/car.p.yawI
    car.structure.frame.load(w.x,w.radius,w.f+car.cg,fx/dt,0,fs/dt)
  }
}
