// SPDX-License-Identifier: MIT
import {Vector3,type PerspectiveCamera} from 'three'
import R from '@dimforge/rapier3d-compat'
import type {Controls} from './controls'
import type {Game} from './sim'
import type {Mount} from './fleet/schema'
import {clamp,delta,rot} from './ground'

const mix=(a:number,b:number,t:number)=>a+(b-a)*t
const ease=(x:number,l=0,h=1)=>{const t=clamp((x-l)/(h-l));return t*t*(3-2*t)}
const rate=(dt:number,hz:number)=>-Math.expm1(-Math.max(0,dt)*hz)
const still=rot(0)
const original={pitch:.266,fov:82},low={pitch:.155,fov:82},mid={pitch:.29,fov:87},high={pitch:.43,fov:98}
// Use the actual angle down to the grip, including short handlebars. Seat
// labels and wheel counts don't tell us which controls fall below the frame.
function dash(m?:Mount){
  if(!m)return original
  if(!m.seats.length)return low
  const h=m.steering.grips[0],e=m.seats[0].eye
  const slope=Math.atan2(e[1]-h[1],h[2]-e[2])
  return slope>1.04?high:slope>.84?mid:low
}
// Recentring is separate from body motion. Dragging always wins. Walking
// directions remain relative to the user's view, not to the actor's pelvis.
export function followInput(input:Controls,s:Game,dt:number){
  if(!s.onBoard||s.time-input.lastLook<.97)return
  const c=s.car
  if(input.first){
    // Keep a passenger's chosen angle relative to the cabin as it turns.
    // Do not aim the passenger towards the dashboard or change their pitch.
    if(s.ride&&!s.trip)input.yaw+=c.omega*Math.min(dt,.06)
    if(s.rear)return
    const seated=ease(s.trip?.progress??1,.34,.94)
    input.yaw+=delta(c.yaw+s.riderYaw-input.yaw)*rate(dt,14*seated)
    input.pitch+=rate(dt,8.5*seated)*(dash(s.mount).pitch-input.pitch)
    return
  }
  // Boarding shifts the pivot and boom only. A parked driver, every
  // passenger and both directions of a cancelled trip retain the orbit.
  if(!s.ride||s.trip||s.rear)return
  const moving=ease(Math.abs(c.speed),.36,2.35)
  if(!moving)return
  const turn=Math.min(1,Math.abs(c.omega))
  const strength=moving*ease(s.time-input.lastLook,.97,1.42)
  const step=Math.min(.1,Math.max(0,dt))*strength
  // Limit the initial sweep even when looking back along the entire car.
  // Once aligned, share its angular motion to avoid lag on tight corners.
  const error=delta(c.yaw-input.yaw)
  const carried=c.omega*step*(1-ease(Math.abs(error),.08,.74))
  const correction=delta(error-carried)*rate(step,2.55+1.85*turn)
  const limit=step*(1.72+1.28*turn)
  input.yaw+=clamp(carried+correction,-limit,limit)
  input.pitch+=rate(step,2.35)*(.229-input.pitch)
}

// Closed form critically damped scalar. No overshoot at 30 Hz, no extra
// integration ticks on a slow frame. Manual orbit does not go through it.
class Spring{
  value=0
  private speed=0
  set(x:number){this.value=x;this.speed=0;return x}
  to(x:number,dt:number,k:number){
    const d=this.value-x,b=this.speed+k*d,e=Math.exp(-dt*k)
    this.speed=(this.speed-k*b*dt)*e
    return this.value=x+(d+b*dt)*e
  }
}
export function createLens(camera:PerspectiveCamera,input:Controls):(s:Game,dt:number)=>void{
  const shoulder=new Spring(),height=new Spring(),zoom=new Spring(),boom=new Spring()
  const trackX=new Spring(),trackZ=new Spring()
  const lead=new Spring(),horizon=new Spring(),bank=new Spring(),tilt=new Spring(),glance=new Spring()
  const point=new Vector3(),arm=new Vector3(),pivot=new Vector3(),wish=new Vector3()
  const sphere=new R.Ball(.137),small=new R.Ball(.057)
  const parked=new Vector3(),zero=new Vector3(),escape=new Vector3()
  const limitOf=(s:Game,from:Vector3,v:Vector3,parking:boolean)=>{
    const hit=s.g.world.castShape(from,still,v,sphere,.018,1,false)
    let t=hit?clamp(hit.time_of_impact):1
    // The driven vehicle is swept manually by the motor, so it is absent
    // from world.castShape. While on foot it is still a camera obstacle.
    const c=s.car
    if(parking&&Math.abs(c.x-from.x)+Math.abs(c.z-from.z)<v.length()*1.42+c.dims.length+1){
      parked.set(c.x,c.y+c.centre,c.z)
      const h=sphere.castShape(from,still,v,c.shape,parked,rot(c.yaw),zero,.018,t,false)
      if(h)t=clamp(h.time_of_impact,0,t)
    }
    return t
  }
  let previous:Game|undefined,wasFirst=false,closet=false,lastAspect=0,free=0
  let lastX=0,lastY=0,lastZ=0
  return (s,seconds)=>{
    const dt=clamp(seconds,0,2),p=s.p,c=s.car,m=s.mount,d=c.dims
    const close=input.closet&&!s.onBoard,first=input.first&&!close
    const progress=s.trip?.progress??Number(s.ride)
    const attach=ease(progress,.42,.96)
    const reset=s!==previous||close!==closet||Math.hypot(p.x-lastX,p.y-lastY,p.z-lastZ)>4
    const switched=first!==wasFirst&&!reset
    const recent=s.time-input.lastLook<.97
    const wide=ease(camera.aspect,.67,1.46)
    let yaw=input.yaw,pitch=input.pitch
    // Keep the same sight line during a V cut. Cross a cabin wall only by
    // switching mounts. The short dolly on the outside never enters a hull.
    if(switched){
      const oldPitch=-camera.rotation.x
      tilt.set(oldPitch-pitch)
    }
    if(reset)tilt.set(0)
    pitch+=tilt.to(0,dt,24)
    const fov=close?50:first?mix(70,s.rear?82:dash(m).fov,attach):mix(50,65,attach)
    // The three cargo trikes have unusually wide bars. On phones the
    // horizontal field would crop both hands. Keep vertical FOV bounded.
    const narrow=first&&!s.rear&&m?.kind==='trike'?1-ease(camera.aspect,.47,.65):0
    const controls=narrow>0?dash(m):undefined
    const goal=mix(Math.min(100,fov+(camera.aspect<1?10:0)),controls===mid?108:112,narrow*attach)
    pitch+=(controls===high?.118:controls===low?-.015:.018)*narrow*attach
    const angle=reset?zoom.set(goal):zoom.to(goal,dt,switched?29:23)
    if(Math.abs(camera.fov-angle)>.008||lastAspect!==camera.aspect){
      camera.fov=angle;camera.updateProjectionMatrix();lastAspect=camera.aspect
    }
    let near=.045
    const ledge=p.climb?.kind==='ledge',moving=ease(p.speed,.09,5.6)
    if(first){
      // Smooth the height of the eye above steps and curbs, without head
      // bob or a periodic roll. Preserve horizontal control one-to-one.
      // Looking straight ahead while hanging would point into a wall.
      // Use the lip the hands are actually holding, and give manual look
      // priority. Glance down to the ball when carrying it in both hands.
      const climb=p.climb
      const hands=ledge&&climb?ease(Math.cos(yaw-climb.angle),.32,.94)*(1-ease(p.vault,.36,.57)):0
      const head=p.y+1.444-.318*p.crouch-.052*p.prepare+.031*hands-.045*p.carry
      const grip=climb&&hands?clamp(Math.atan2(head-climb.edge.y,Math.hypot(p.x-climb.edge.x,p.z-climb.edge.z)),-.48,.05):0
      const look=recent||s.onBoard?0:hands*(grip-pitch)+p.carry*clamp(.464-pitch,0,.404)
      if(switched||reset)glance.set(0)
      // Pick up an automatic downward glance where the player grabbed it.
      // Letting the spring unwind while dragging would fight the gesture.
      if(recent&&glance.value){
        const locked=clamp(input.pitch+glance.value,-.6,1.14)
        pitch+=locked-input.pitch
        input.pitch=locked
        glance.set(0)
      }
      pitch+=glance.to(look,dt,12)
      let y=reset||switched?height.set(head):height.to(head,dt,p.grounded&&!p.climb?31:23)
      y=clamp(y,head-.142,head+.129)
      pivot.set(p.x,y,p.z)
      const reach=.125-.105*hands-.121*p.carry
      arm.set(Math.sin(yaw)*reach,0,Math.cos(yaw)*reach)
      const hit=s.g.world.castShape(pivot,still,arm,small,.006,1,false)
      point.copy(pivot).addScaledVector(arm,hit?clamp(hit.time_of_impact):1)
      let roll=0,nod=0
      if(s.onBoard){
        const [x,ey,z]=s.ridingSeat.eye
        const race=m?.kind==='race'
        // With a single camera the 26's safety post sat exactly over
        // the road centreline. Look past it from the driver's left eye.
        const eye=race?c.at(x+(m.id==='f76Arrow26'?.034:0),ey+.012,z+.105):
          c.at(x,ey+(controls===high?.076:.015)*narrow,z+(controls===high?.012:controls===low?.086:.025)*narrow)
        // Follow the person to the seat (also through a long bus aisle),
        // not the centre of the vehicle. Interrupted transfers reverse in place.
        const seated=ease(progress,m?.kind==='bus'?.81:.56,.965)
        point.lerp(wish.set(eye.x,eye.y,eye.z),seated)
        yaw=p.yaw+clamp(delta(yaw-p.yaw),-1.67,1.67)*seated+delta(yaw-p.yaw)*(1-seated)
        const bicycle=m?.kind==='bike'||m?.kind==='board'
        roll=seated*clamp(c.roll*(bicycle?.29:.65),-.121,.121)
        nod=seated*clamp(c.pitch*Math.cos(s.riderYaw),-.32,.32)
      }
      if(reset||switched){bank.set(roll);horizon.set(nod)}
      camera.position.copy(point)
      camera.rotation.set(-pitch-horizon.to(nod,dt,21),yaw+Math.PI,bank.to(roll,dt,15),'YXZ')
    }else{
      if(close){yaw=p.yaw+Math.PI;pitch=.053}
      const sx=Math.sin(yaw),cz=Math.cos(yaw)
      const climb=Number(!!p.climb)
      const sideSpeed=clamp((p.vx*cz-p.vz*sx)/5.82,-1,1)
      const kick=p.kick?Math.sin(Math.PI*clamp(p.kick)):0
      const footY=.988-.249*p.crouch+.053*moving+.084*p.sit+.145*climb-.068*kick
      const vehicleY=1.085+.46*Math.max(0,d.height-1.72)
      const aimY=close?p.y+1.38:mix(p.y+footY,c.y+vehicleY,attach)
      const aimX=mix(p.x,c.x,attach),aimZ=mix(p.z,c.z,attach)
      const speed=Math.abs(c.speed),motion=ease(speed,1.1,15)
      const orient=Math.sin(yaw-c.yaw)**2
      const long=ease(d.length,5.5,8.1)
      // Less distance for a broadside look at a long vehicle: the camera
      // can otherwise end up on a low roof across the narrow campus street.
      const tail=Math.max(3.38,d.length*1.15+.13,1.72*d.height)
      const chase=tail*(1-.268*orient*long*wide)+.46*motion
      const onFoot=clamp(input.distance-.14+.21*moving+.22*climb+.125*kick,1.26,7)
      const distance=close?1.14:mix(onFoot,chase,attach)
      const offset=close?(camera.aspect>1.2?.2:0):wide*mix(-.157+.153*sideSpeed-.074*climb,
        recent?0:clamp(c.omega*c.speed*.021,-.28,.28),attach)
      const ahead=close?0:mix(.078*moving+.127*kick,clamp(c.speed*.027,-.24,.58),attach)
      if(reset||switched){
        height.set(aimY);lead.set(ahead);shoulder.set(offset)
        trackX.set(aimX);trackZ.set(aimZ)
        const start=switched?mix(1.38,Math.max(2.06,.64*d.length+.37),attach):distance
        boom.set(Math.min(distance,start));free=boom.value
      }
      // Arms and feet stay in view on a ledge. Smooth root motion here,
      // before the collision query, never after a wall has been hit.
      const y=clamp(height.to(aimY,dt,ledge?15:20),aimY-.34,aimY+.28)
      const radius=boom.to(distance,dt,switched?17:15)
      const side=shoulder.to(offset,dt,16),forward=lead.to(ahead,dt,17)
      pivot.set(aimX,y,aimZ)
      const length=radius*Math.cos(pitch)
      // Only the camera end of the arm lags the runner. The sweep must
      // start from today's clear body position, even after a sharp turn.
      const lagX=clamp(trackX.to(aimX,dt,34)-aimX,-.174,.174)*(1-attach)
      const lagZ=clamp(trackZ.to(aimZ,dt,34)-aimZ,-.174,.174)*(1-attach)
      arm.set(cz*side+sx*(forward-length)+lagX,radius*Math.sin(pitch),-sx*side+cz*(forward-length)+lagZ)
      const norm=arm.length()
      const parking=!s.onBoard&&!close
      const limit=norm*limitOf(s,pivot,arm,parking)
      // Retract at once, ease back out when a wall ends. A fixed-size
      // near-plane probe avoids popping around posts and tight doorways.
      free=limit<free||reset?limit:mix(free,limit,rate(dt,12))
      camera.position.copy(pivot).addScaledVector(arm,Math.max(.018,free)/norm)
      if(!close&&free<1.92&&attach<.45){
        // A wall immediately behind the player used to put the lens inside
        // their back. Rise to shoulder height and move off the spine using a
        // second sweep. Keep the sight line stable as the arm opens again.
        const amount=(1-ease(free,.47,1.92))*(1-ease(attach,0,.45))
        const shift=(.286+.108*wide)*amount
        const raise=Math.max(.08,p.y+1.516-.32*p.crouch-camera.position.y)*amount
        escape.set(-cz*shift,raise,sx*shift)
        let t=limitOf(s,camera.position,escape,parking)
        if(t<.47&&free<.6){
          wish.set(-escape.x,escape.y,-escape.z)
          const available=limitOf(s,camera.position,wish,parking)
          if(available>t+.28){t=available;escape.copy(wish)}
        }
        camera.position.addScaledVector(escape,t)
        if(free<.68)near+=.28*(1-ease(free,.18,.68))
      }
      if(close)camera.lookAt(p.x+(camera.aspect>1.2?-.18*Math.cos(p.yaw):0),y,p.z+(camera.aspect>1.2?.18*Math.sin(p.yaw):0))
      else camera.rotation.set(-pitch,yaw+Math.PI,0,'YXZ')
    }
    if(Math.abs(camera.near-near)>.001){camera.near=near;camera.updateProjectionMatrix()}
    previous=s;wasFirst=first;closet=close
    lastX=p.x;lastY=p.y;lastZ=p.z
  }
}
