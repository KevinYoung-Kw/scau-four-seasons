// SPDX-License-Identifier: MIT
import {testProfile} from './mass.mjs'
import {hubStep,yieldArches} from './hub.mjs'
import {TyreBelt} from './belt.mjs'
import {Debris} from './debris.mjs'
import {joint,partsStep} from './release.mjs'
import {islandContacts} from './islands.mjs'
import {box,barrier} from './boundary.mjs'
import {wingState,missingWing} from './wing.mjs'
import {loseBalance,tumble} from './tumble.mjs'
import {profile} from './fleet.mjs'
import {Structure} from './structure.mjs'
// SI units. x right, s forward (-Z in Three), yaw positive clockwise.
// Rates and tyre coefficients are prototype estimates, not telemetry.
export const dt = 1 / 360
export const clamp = (n, a, b) => Math.max(a, Math.min(b, n))
const {sin, cos, abs, atan, sign, hypot, max, min} = Math
const g = 9.81
export const cars = {
  formula: {
    name:'五山 26', construction:'composite', mass:802, front:.455, h:.29, base:3.4, reverseLimit:6.2, track:[1.61,1.51],
    // Inboard brake envelope [axial reach, radial reach] in hub space.
    hubGuard:[[.254,.251],[.301,.251]],
    tyre:[.3525,.355], wheelMass:22, inertia:1.45, yawI:1110, pitchI:1040, rollI:229,
    spring:126000, damper:4850, bar:31500, rubber:290000, travel:.039, droop:.044,
    mu:1.73, peak:.113, angle:.102, torque:4500, power:610000, brake:2.38,
    lift:2.32, drag:.67, nose:2.80, tail:2.40, width:.95, steering:.435
  },
  su7: {
    name:'粗粮酥7', mass:2050, front:.495, h:.515, base:3, track:[1.644,1.651],
    tyre:[.375,.375], wheelMass:46, inertia:2.18, yawI:3280, pitchI:3300, rollI:830,
    spring:39300, damper:3220, bar:11900, rubber:273000, travel:.094, droop:.103,
    mu:1.035, peak:.12, angle:.134, torque:3980, power:220000, brake:1.36,
    lift:.024, drag:.305, nose:2.438, tail:2.559, width:.977, steering:.56
  }
}
// Compile the entire batch before publishing it. A malformed rig cannot
// leave a partially installed fleet in a running page.
export function registerFleet(specs){
  const list=specs.map(profile)
  if(new Set(list.map(p=>p.id)).size!==list.length||
    list.some(p=>['formula','su7','mdb-side','mdb-2017','__proto__','constructor','prototype'].includes(p.id)))
    throw Error('载具 ID 重复或保留')
  for(const p of list)cars[p.id]=p
  return list
}

// Physical boundaries are also used to build the visible barrier faces.
export const walls = [
  barrier(-36,74,1,0,224),barrier(36,74,-1,0,224),
  barrier(0,186,0,-1,72),barrier(0,-38,0,1,72),
  ...box(22,94.5,14,1,0,1.25)
]
export const strips = [13,19,24,30,36,42].map((s,i) => ({
  s, x:[-.82,.82,-.82,-.82,.82,0][i], w:i===5?2.9:1.14,
  h:[.046,.05,.041,.052,.049,.043][i], length:1.42
}))
export function bump(b, x, s) {
  const u = (s-b.s)/b.length
  if (abs(u)>.5) return 0
  return b.h * cos(Math.PI*u)**2 * clamp((b.w/2-abs(x-b.x))/.12,0,1)
}
export function height(x,s) {
  if (abs(x)<1.6 && s>12 && s<43) {
    for (const b of strips) if (abs(s-b.s)<.72) return bump(b,x,s)
  }
  return 0
}
export const testCourse={walls,height}
// The seated dummy needs the wall to extend above helmet height.
const tallCourse={walls:[...walls.slice(0,4),...box(22,94.5,14,1,0,2.25)],height}
// Normalized longitudinal/lateral slip is projected onto a shared friction
// ellipse. Load sensitivity and the post-peak falloff affect actual forces.
function grip(slip) {
  const q=1.34*slip
  return sin(1.78*atan(q-.28*(q-atan(q))))
}
const approach = (x, y, d) => x+clamp(y-x,-d,d)
function corner(p,i) {
  const front=i<(p.frontCount??2)
  const a=+!front, count=(front?p.frontCount:p.rearCount)??2
  const side=count===1?0:(i===(front?0:p.frontCount??2)?-1:1)
  const load=p.mass*g*(a?1-p.front:p.front)/count
  const x=p.wheels?.[i][1]??side*p.track[a]*.5
  const radius=p.tyre[a]
  const inertia=p.inertia??p.wheelMass*radius**2*.69
  return {
    key:(front?'F':'R')+(side?(side<0?'L':'R'):''),x,side,count,inertia,
    guard:p.hubGuard?.[a],pair:count===1?i:i-side,half:p.wheels?.[i][4],lateral:0, f:p.base*(1-p.front-a),
    radius,front, load, rest:load, y:0, dy:0, spin:0, omega:0,
    restX:x, anchor:{dx:0,dy:0,ds:0}, tower:{dx:0,dy:0,ds:0}, camber:side*.028,camberRate:0,
    rod:0, broken:false, toe:0, upright:0, toeRate:0, alignment:0,
    pressure:1, leak:0, debris:0, bed:0, duct:0, radiusNow:p.tyre[a], setback:0, mount:0, inset:0, travel:0, steer:0, slip:0, angle:0, use:0, wear:0, fx:0, fs:0
  }
}

export class Vehicle {
  constructor(model='formula',x=0,s=0,massKg) {
    this.model=model
    if(!Object.hasOwn(cars,model))throw Error('未知载具 '+model)
    this.p=cars[model]
    const profile=testProfile(this.p,massKg)
    this.cg=this.p.origin??this.p.base*(this.p.front-.5)
    this.x=x
    this.s=s+this.cg
    this.wheels=Array.from({length:this.p.count??4},(_,i)=>corner(profile,i))
    // Compile the structural design once at its reference mass.
    this.structure=new Structure(this)
    this.p=profile
    this.rails=this.structure.rails
    if(this.structure.truss&&this.p.kind!=='cart')
      for(const w of this.wheels)w.belt=new TyreBelt(this.p,w)
    this.wet=false
    this.events=[]
    this.marks=[]
    this.joints=(this.p.fittings||[]).map(joint)
    this.failures=[]
    this.crashDv=0
    this.debris=new Debris(model)
    this.breaks={}
    this.wing=model==='formula'?wingState():null
    this.steps=0
    this.version=0
    for (const k of ['u','v','yaw','rate','y','dy','pitch','dp','roll','dr','steer','ax','as',
      'peakImpact','damage','work','braking','noseLoss','throttle']) this[k]=0
  }
  get speed() {return hypot(this.u,this.v)}
  // Centred model origin, distinct from centre of mass.
  point(x,s) {
    const c=cos(this.yaw), d=sin(this.yaw), f=s-this.cg
    return [this.x+c*x+d*f,this.s+c*f-d*x]
  }
  setSpeed(v) {
    this.v=v
    for (const w of this.wheels) w.omega=v/w.radiusNow
  }
  step(input={},environment=this.fixture??(this.rider?tallCourse:testCourse)) {
    this.move(input,environment)
    this.finish(environment)
    if(!this.lite&&(this.partsMoving||this.debris.items.length))islandContacts([this],environment,dt)
    this.fixture?.step(dt)
  }
  finish(environment){
    if(!this.fall){
      const {walls}=environment
      this.structure.step(this,walls,dt)
      loseBalance(this,walls)
    }
    this.endStep(environment)
  }
  endStep(environment){
    const event=this.events.at(-1)
    if(event){
      if(this.steps===event.step)this.crashDv=0
      if(this.steps-event.step<63)this.crashDv+=hypot(this.u-(this.u0??0),this.v-(this.v0??0))
    }
    if(event)hubStep(this,dt,environment)
    // Lightweight runs keep the chassis, tyres and barrier on the full
    // clock. Socket loads and released accessories use a separate clock.
    if(this.joints.length){
      const cadence=this.realtime&&event&&this.steps-event.step>12?6:4
      if(!this.lite)partsStep(this,dt,environment)
      else if(this.partTick==null||!event||event.step===this.steps||this.steps-this.partTick>=cadence){
        const ticks=this.steps-(this.partTick??(this.steps-1))
        this.partTick=this.steps
        partsStep(this,dt*ticks,environment)
      }
    }
    if(event)yieldArches(this)
    this.rider?.step(this,dt,environment)
    if(event)this.debris.step(this,dt,environment)
    this.steps++
  }
  move(input,environment){
    this.u0=this.u;this.v0=this.v
    const {height,walls}=environment
    this.walls=walls
    if(this.fall){tumble(this,dt,height);return}
    const p=this.p, wheels=this.wheels, c=cos(this.yaw), d=sin(this.yaw)
    const drive=clamp(input.drive||0,-1,1)
    const reverse=drive<0 && this.v<.2
    const stop=(this.v>.2&&drive<0)||(this.v<-.2&&drive>0)
    const brake=clamp(max(input.brake||0,stop?abs(drive):0),0,1)
    this.braking=brake
    this.throttle=approach(this.throttle,stop||brake?0:drive,dt*6)
    const speed=abs(this.v)
    const target=clamp(input.steer||0,-1,1)*p.steering/(1+.00155*speed*speed)
    this.steer=approach(this.steer,target,dt*(1.52-.64*min(1,speed/20)))
    const aero=p.lift*speed*speed
    const downF=aero*.45*(1-.82*this.noseLoss), downR=aero*.55
    let side=0, forward=-p.drag*this.v*speed, yaw=0
    let vertical=-downF-downR, pitch=(downR*p.front-downF*(1-p.front))*p.base, roll=0
    const sprung=p.mass-wheels.reduce((m,w)=>m+(w.free?0:p.wheelMass),0)
    for (const w of wheels) {
      if(w.free)continue
      // The first contact of a caster may cross an entire sidewall in
      // one tick. Preserve the prior side of each barrier for the sweep.
      w.prevX=this.x+c*w.x+d*(w.f-w.setback)
      w.prevS=this.s+c*(w.f-w.setback)-d*w.x
      // A bent hub shifts the contact patch. A leaking tyre loses loaded
      // radius, spring rate and grip progressively rather than in one frame.
      // Distortion can reach the opposite rail without piercing that
      // tyre. On an enclosed car a leak also needs a pinched sidewall.
      const pinch=p.construction==='composite'||p.single?
        w.wear+min(.17,w.inset+w.mount+abs(w.rod)*1.9):
        .46*w.wear+min(1.2,(w.inset+w.mount)*4.5+abs(w.rod)*1.85)
      if(pinch>.57)w.leak=max(w.leak,(pinch-.57)*2.75)
      w.pressure=max(0,w.pressure-dt*w.leak)
      w.radiusNow=w.radius-(1-w.pressure)*(p.generic?w.radius*.156:this.wing?.077:.053)
      const hub=this.structure.frame.sample(w.restX,w.radius,w.f+this.cg,w.anchor)
      this.structure.frame.sample(w.restX,w.radius+.28,w.f+this.cg,w.tower)
      w.x=w.restX-w.side*w.inset+w.lateral+hub.dx
      w.setback=(w.front?1:-1)*(w.wear*(p.generic?.088*p.scale:.088)+w.mount)-hub.ds
      if(w.front&&p.frontCount===1&&p.pivot){
        // The rotating fork moves the axle around the head tube.
        const trail=p.pivot[2]-p.wheels[0][3]
        w.x+=trail*sin(w.steer)
        w.setback+=trail*(1-cos(w.steer))
      }
      if(!p.single){
        // A hub moves on the sprung chassis' local axis. Holding world X
        // fixed would drive the outside tyre through the bonnet in roll.
        const angle=clamp(this.roll,-.46,.46),sn=sin(angle),cs=cos(angle)
        const dz=w.radius+w.y-this.y+this.cg*this.pitch
        w.x=(w.x-sn*dz)/cs
        w.travel=cs*dz-sn*w.x-this.pitch*(w.f-w.setback+this.cg)-w.radius-hub.dy
      }else w.travel=w.y-(this.y+this.pitch*(w.f-w.setback)+this.roll*w.x+hub.dy)
    }
    for(const w of wheels){
      if(w.free){
        // Reaction of the lost preloaded spring on the sprung mass.
        const loss=w.rest-p.wheelMass*g
        vertical-=loss;roll-=loss*w.restX;pitch-=loss*w.f
        continue
      }
      const {x,radiusNow:r}=w, f=w.f-w.setback
      const hubX=this.x+c*x+d*f,hubS=this.s+c*f-d*x
      const road=height(hubX,hubS)+w.debris
      w.bed=road
      // Preloaded springs and tyres are at equilibrium on a flat plane at y=0.
      const vel=w.dy-this.dy-this.dp*f-this.dr*x-w.anchor.vy
      const bumpStop=clamp(w.travel,-p.droop,p.travel)
      const spring=p.spring*(1-.34*w.upright)*w.travel +
        p.damper*(1-.72*w.upright)*(vel>0?.82:1.15)*vel +
        (w.travel-bumpStop)*p.spring*(w.travel>p.travel&&(p.kind==='car'||this.model==='su7')?18:5) + (wheels[w.pair].free?0:p.bar*(w.travel-wheels[w.pair].travel))
      const compression=road-w.y+r-w.radius
      const carcass=p.rubber*(.51+.49*w.pressure)
      const rim=max(0,compression-min(.014+.049*w.pressure,w.radius*(.047+.19*w.pressure)))
      w.load=w.belt?w.belt.react(w,hubX,hubS,this.yaw+w.steer,height,dt):
        max(0,w.rest+carcass*compression+rim*p.rubber*2-(p.contactDamping??480)*w.dy)
      w.dy+=dt*(w.load-w.rest-spring)/p.wheelMass
      w.y+=w.dy*dt
      // Strut towers see the wheel's vertical spring reaction, including
      // asymmetric bump loading, in the same frame that carries impact loads.
      this.structure.frame.load(w.restX,w.radius+.12,w.f+this.cg,0,spring,0)
      vertical+=spring
      roll+=spring*x
      pitch+=spring*f

      // The upper and lower pickups no longer move as a rigid pair. Once
      // the tie rod fractures the upright is steered by trail and its stops.
      const sideSign=w.side||sign(w.lateral)
      const rack=Math.tan(this.steer)
      const demand=w.front?atan(rack/(1-x*rack/p.base)):0
      const offset=sideSign*(w.tower.dx-w.anchor.dx)
      const setback=(w.front?1:-1)*(w.tower.ds-w.anchor.ds)
      const shift=w.mount*.58+w.inset*.36+.34*offset+.22*setback
      // A wheelhouse crushed from the far side also wears the tyre. It
      // is not another longitudinal displacement of the steering arm.
      const bend=p.single||p.construction==='composite'?shift+w.wear*.029:
        (shift<0?-1:1)*hypot(shift,w.wear*.029)
      if(abs(bend)>abs(w.rod))w.rod=bend
      w.upright=max(w.upright,clamp((abs(w.rod)-.014)*11+w.inset*3,0,1))
      if(w.front&&abs(w.rod)>(p.failure??(this.wing?.035:.054)))w.broken=true
      // An upright has rotational inertia. Let the ball joints deflect
      // before camber catches up to a bent strut. An instantaneous angle
      // jump at the barrier would push the whole car back in one tick.
      const lean=clamp(sideSign*(.028+.16*w.wear+.24*w.upright)+
        atan((w.tower.dx-w.anchor.dx)/.28)-this.roll,-.61,.61)
      w.camberRate+=dt*(8400*(lean-w.camber)-138*w.camberRate)
      w.camber+=dt*w.camberRate
      const residual=sideSign*clamp(atan(w.rod/.164),-.39,.39)
      if(w.broken) {
        const aligning=-w.fx*.041*clamp(this.v/1.8,-1,1)
        const torque=clamp(aligning,-115,115)+68*(residual-w.toe)-13*w.toeRate
        w.toeRate+=torque*dt/.84
        w.toe=clamp(w.toe+dt*w.toeRate,-.72,.72)
        if(abs(w.toe)>=.72)w.toeRate=0
      }else w.toe=demand+residual
      w.steer=w.toe
      w.alignment=w.steer-demand
      const a=cos(w.steer), b=sin(w.steer)
      const localX=this.u+f*this.rate, localS=this.v-x*this.rate
      const vx=localX*a-localS*b, vs=localS*a+localX*b
      const denom=max(2.6,abs(vs))
      const slip=(w.omega*r-vs)/denom
      const ratio=(w.load>1?w.load/w.rest:1)
      const mu=p.mu*(this.wet?(this.model==='formula'?.49:.66):1) *
        clamp(1-.105*(ratio-1),.73,1.12)*(1-.39*w.wear)*(.46+.54*w.pressure)*max(.38,1-1.6*w.camber*w.camber)
      const cap=mu*w.load
      const k=slip/p.peak, alpha=atan(vx/denom)/p.angle
      const beta=w.belt?w.belt.slip(alpha,vs,dt):alpha
      const norm=hypot(k,beta)
      // Semi-implicit wheel torque at walking speed prevents alternating sign
      // at standstill. Above peak slip the wheel can freely spin or lock.
      const direction=reverse?-1:1
      const tc=clamp(1-(slip*direction-p.peak)*5.4,.08,1)
      const governor=p.driveLimit?clamp((p.driveLimit-speed)/max(.74,p.driveLimit*.12),0,1):1
      const motor=w.front?0:this.throttle*min(p.torque,p.power*r/max(2,speed))/w.count*tc*governor*
        (reverse?clamp(((p.reverseLimit??11)+this.v)/2,0,p.reverseLimit?.41:.62):1)
      const bias=w.front?.575:.425
      const absFactor=clamp(1-(-slip*sign(vs)-p.peak)*6,.06,1)
      const brakes=brake*p.mass*g*p.brake/w.count*bias*r*(speed>2?absFactor:1)
      const free=approach(w.omega+motor*dt/w.inertia,0,brakes*dt/w.inertia)
      const req=(free*r-vs)/(denom*p.peak)
      const gain=cap*(norm<.0001?2.385:grip(norm)/norm)
      const implicit=1+gain*r*r*dt/(denom*p.peak*w.inertia)
      let fs=gain*req/implicit, fx=-gain*beta
      const limit=min(1,cap/max(.001,hypot(fs,fx)))
      fs*=limit
      fx*=limit
      w.omega=approach(w.omega+(motor-fs*r)*dt/w.inertia,0,brakes*dt/w.inertia)
      w.spin=(w.spin+w.omega*dt)%(2*Math.PI)
      w.slip=slip
      w.angle=beta*p.angle
      w.use=hypot(fx,fs)/max(1,cap)
      fs-=w.load*(.012+.036*w.wear+.12*(1-w.pressure))*clamp(vs*1.8,-1,1)
      w.belt?.shear(w,fx,dt)
      w.fx=fx*a+fs*b
      w.fs=fs*a-fx*b
      if(this.steps%6===0) {
        const skid=hypot(vx,w.omega*r-vs)
        const heat=clamp((skid-.9)*w.load/(w.rest*8),0,1)
        if(heat>.025&&road<.01&&hypot(vx,vs)>.5){
          const pos={x:this.x+c*x+d*f,s:this.s+c*f-d*x}
          const last=w.prev
          if(last){
            this.marks.push({a:last,b:pos,heat,width:w.half?w.half*1.57:w.front?.22:.26})
            if(this.marks.length>1200)this.marks.splice(0,240)
          }
          w.prev=pos
        }else w.prev=null
      }
      side+=w.fx
      forward+=w.fs
      yaw+=w.fx*f-w.fs*x
    }
    // Low floor and front splitter can bottom out on a kerb. A unilateral
    // spring prevents the nose and undertray passing through the asphalt.
    const race=this.model==='formula'
    if(p.single){
      // Closed-course balancing aid. The mass follows the turn with a
      // damped lean and rolls back upright as lateral load subsides.
      const lean=-clamp(atan(this.ax/g),-.62,.62)
      roll+=p.rollI*(81*(lean-this.roll)-13*this.dr)-side*p.h
    }
    const pads=p.generic?[-p.tail*.77,p.nose*.77]:race?[-1.15,0,1.15,2.48]:[-1.85,1.85]
    const skid=p.generic?p.bodyWidth:.68
    for(const f of pads){
      for(const x of [-skid,skid]) {
        // Once the wing is gone its endplates cannot prop up the nose.
        if(race&&f>2&&missingWing(this,x))continue
        const cp=f-this.cg, gap=p.generic?p.floor:race?(f>2?.044:.029):.151
        const y=this.y+cp*this.pitch+x*this.roll+gap
        const road=height(this.x+c*x+d*cp,this.s+c*cp-d*x)
        if(y>=road) continue
        const support=max(0,(road-y)*370000-4100*(this.dy+cp*this.dp+x*this.dr))*
          (p.generic?min(2.5,p.mass/1120):1)
        vertical+=support
        pitch+=cp*support
        roll+=x*support
        forward-=.27*support*clamp(this.v,-1,1)
      }
    }
    this.ax=side/p.mass
    this.as=forward/p.mass
    this.dy+=vertical*dt/sprung
    this.dp+=(pitch+forward*p.h)*dt/p.pitchI
    this.dr+=(roll+side*p.h)*dt/p.rollI
    this.pitch+=this.dp*dt
    this.roll+=this.dr*dt
    this.y+=this.dy*dt
    this.rate+=yaw*dt/p.yawI
    const u=this.u+this.ax*dt, v=this.v+this.as*dt
    const da=this.rate*dt
    this.u=u*cos(da)-v*sin(da)
    this.v=v*cos(da)+u*sin(da)
    this.yaw+=da
    this.x+=dt*(this.u*cos(this.yaw)+this.v*sin(this.yaw))
    this.s+=dt*(this.v*cos(this.yaw)-this.u*sin(this.yaw))
  }
}

// Constant initial conditions for driving, capture and deterministic review.
// The side fixture is the short end of the same barrier, between the axles.
export const impacts=[
  ['offset','右前偏撞',15.42,74],['full','正面碰撞',22,74],['left','左前偏撞',28.58,74],
  ['angle','24° 斜撞',22-20*Math.tan(24*Math.PI/180),74],['side','右侧窄面碰撞',10.7,94.5]
]
export function startOffset(model,lane,overlap){
  const [key,,x]=impacts[lane],p=cars[model]
  if(key==='side'||key==='angle'||key==='full')return x
  if(overlap==null&&!p.generic)return x
  const ratio=clamp(overlap??.71,.01,1),sign=key==='left'?-1:1
  return 22-sign*(7-(2*ratio-1)*p.width)
}

export function crashStart(model,lane,kmh,overlap,massKg){
  const [key,,,s]=impacts[lane],p=cars[model]
  let x=startOffset(model,lane,overlap)
  if(key==='side'&&kmh<=15)x=15-p.width-.27
  const car=new Vehicle(model,x,s,massKg)
  if(key==='angle')car.yaw=24*Math.PI/180
  if(key==='side')car.u=kmh/3.6
  else car.setSpeed(kmh/3.6)
  return car
}
