// SPDX-License-Identifier: MIT
import {Quaternion,Vector3} from 'three'
import {clamp,wave} from '../kernel/math'
import {EYE} from '../kernel/protocol'
import type {Person} from '../systems/community/state'
import {Pedestrian} from './pedestrian'
import {sampleAim,type Aim} from './avatar/aim'
import {anatomy as size,type BodyRig} from './avatar/identity'
import type {outfit} from './avatar/outfit'

// Distinct silhouettes and rhythms, on the campus body's original bind pose.
export const builds={
  court:{width:1.063,height:1.036,step:-.032,stance:.141,phase:1.3},
  varsity:{width:.986,height:.942,step:.059,stance:.114,phase:8.2},
  trail:{width:.931,height:.992,step:-.049,stance:.119,phase:4.6}
}
const ease=(x:number)=>{const t=clamp(x);return t*t*(3-2*t)}
const down=new Vector3(0,-1,0)

// Limb sockets belong to the skeleton even when a pooled actor changes
// identity or clothing. Resolve their names once, in left-to-right order.
export function limbJoints(rig:BodyRig){
  return ([-1,1] as const).map((side,i)=>{
    const k=side<0?'L':'R'
    return {side,i,thigh:rig[`thigh${k}`],knee:rig[`knee${k}`],shin:rig[`shin${k}`],foot:rig[`foot${k}`],
      shoulder:rig[`shoulder${k}`],arm:rig[`arm${k}`],elbow:rig[`elbow${k}`],sleeve:rig[`sleeve${k}`],
      wrist:rig[`wrist${k}`],hand:rig[`hand${k}`],fingers:rig[`fingers${k}`],tips:rig[`tips${k}`]}
  })
}

/** The campus rig uses independent mesh-local joints. Rebuild each chain
 * from its socket so a repeated frame never rotates a previously posed arm. */
export type ResidentMotion=Pick<Person,'p'|'v'|'yaw'>&Partial<Pick<Person,'intent'|'headYaw'|'seen'|'pitch'|'stride'|'wave'|'appearance'>>
export function standing(rig:BodyRig,cloth:ReturnType<typeof outfit>,style:keyof typeof builds,face?:(x:number,y:number,b:number)=>void){
  const build=builds[style],axis=new Vector3(),curl=new Quaternion()
  const sides=limbJoints(rig)
  let gaze:Aim|undefined,steps:Pedestrian|undefined
  const ankle=new Vector3(),bend=new Vector3(),upper=new Vector3(),forearm=new Vector3()
  return (x:number,y:number,z:number,yaw:number,time:number,dt:number,reply:number,reset:boolean,fitted?:number,
    person?:ResidentMotion,width?:number)=>{
    const motion=person?(steps??=new Pedestrian()).sample(person.p,person.v,yaw,width??fitted??build.width,time,dt,reset,0,0,false,person.stride):undefined
    const move=motion?ease(motion.gait.walk/.77):0
    const t=time+build.phase,breath=Math.sin(1.9*t+.23*Math.sin(.91*t))
    const shift=Math.sin(.79*t+.57*Math.sin(.42*t))
    const distance=Math.hypot(x,z),bearing=wave(Math.atan2(-x,-z)-yaw)
    // Let a passer-by leave the field of view behind either shoulder.
    // Blending out before the rear meridian avoids an abrupt 180 degree turn.
    // A real resident responds to a perceived target, not the position of
    // the camera through a wall. Preview rigs have no perception state.
    const attention=person?Number(person.intent==='greet'):
      ease((6.1-distance)/2.8)*ease((2.53-Math.abs(bearing))/.82)*ease(distance/.41)*ease((2.4-Math.abs(y))/1.1)
    const glance=.106*Math.sin(t*.82)+.079*Math.sin(t*1.24)
    const pitch=Math.atan2(y+EYE-1.629*(fitted??build.height),distance)
    gaze=sampleAim({time:t,dt,yaw,support:'free',looking:person?.headYaw??(glance+(bearing-glance)*attention),
      pitch:clamp(pitch,-.48,.55)*attention+(person?.pitch||-.036)*(1-attention)},reset?undefined:gaze)
    const greeting=style==='court',age=reply*(style==='trail'?.84:1)
    const nod=(greeting?.105:.243)*(ease((age-.055)/.232)-ease((age-.287)/.34))
      +(!greeting?.104:0)*(ease((age-.57)/.205)-ease((age-.775)/.288))
    const {hip,spine,thorax,neck,head}=rig
    hip.position.set(.015*shift,size.hip,.023)
    hip.rotation.set(0,0,.024*shift,'YXZ')
    if(motion&&move>0){
      const {gait,stride}=motion
      hip.position.x+=(gait.hipX-hip.position.x)*move
      hip.position.y-=gait.bounce*move
      hip.rotation.y=(gait.hipYaw*.58+stride.hips*.42)*move
      hip.rotation.z+=(gait.hipRoll-hip.rotation.z)*move
    }
    spine.position.copy(hip.position);spine.position.y+=.0041*breath
    spine.rotation.set(-.017,.35*gaze.shoulders,-.026*shift,'YXZ')
    thorax.position.set(0,size.thorax,0).applyQuaternion(spine.quaternion).add(spine.position)
    thorax.rotation.set(-.025+.012*breath-.2*nod,gaze.shoulders,-.023*shift,'YXZ')
    head.rotation.set(gaze.pitch-nod+.009*breath,gaze.head,.014*shift-.042*gaze.head,'YXZ')
    neck.position.set(0,size.neck-size.thorax,.001).applyQuaternion(thorax.quaternion).add(thorax.position)
    neck.quaternion.slerpQuaternions(thorax.quaternion,head.quaternion,.414)
    head.position.set(0,size.head-size.neck,-.013).applyQuaternion(neck.quaternion).add(neck.position)
    cloth.setEyes(gaze.eyeX,gaze.eyeY+.53*nod,gaze.blink)
    face?.(gaze.eyeX,gaze.eyeY+.53*nod,gaze.blink)
    for(const limb of sides){
      const {side:s,thigh,knee,shin,foot}=limb
      // A stationary greeter keeps the familiar stance. When stepping aside
      // match the heel/toe path to the actual side, forward or reverse step.
      foot.position.set(s*build.stance,size.ankle,.067+s*build.step)
      foot.rotation.set(0,-s*.26,0,'YXZ')
      if(motion){
        const {gait}=motion
        const roll=gait.foot(s,ankle,size.ankle)
        foot.position.lerp(ankle,move)
        foot.rotation.x=roll*move
        foot.rotation.y+=(gait.bearing(s)-foot.rotation.y)*move
      }
      thigh.position.set(s*.098,-.008,0).applyQuaternion(hip.quaternion).add(hip.position)
      knee.position.lerpVectors(thigh.position,foot.position,.513)
      knee.position.z-=.052+.014*s*shift
      if(motion&&move>0){
        axis.subVectors(foot.position,thigh.position)
        const d=Math.max(.001,axis.length())
        axis.multiplyScalar(1/d)
        const reach=(d*d+size.thigh**2-size.shin**2)/(2*d)
        bend.set(s*.1,0,-1).applyAxisAngle(ankle.set(0,1,0),motion.gait.bearing(s))
        bend.projectOnPlane(axis).normalize().multiplyScalar(Math.sqrt(Math.max(.0002,size.thigh**2-reach**2)))
        bend.add(thigh.position).addScaledVector(axis,reach)
        knee.position.lerp(bend,move)
      }
      shin.position.copy(knee.position)
      axis.subVectors(knee.position,thigh.position)
      thigh.scale.y=axis.length()/size.thigh
      thigh.quaternion.setFromUnitVectors(down,axis.normalize())
      axis.subVectors(foot.position,knee.position)
      shin.scale.y=axis.length()/size.shin
      shin.quaternion.setFromUnitVectors(down,axis.normalize())
      knee.quaternion.slerpQuaternions(thigh.quaternion,shin.quaternion,.5)

      const {shoulder,arm,elbow,sleeve:lower,wrist,hand,fingers,tips}=limb
      // The walker rests a hand across the diagonal satchel strap.
      // Keep it in the same chest frame during a glance or a nod.
      const strap=!fitted&&style==='trail'&&s<0
      arm.position.set(s*size.shoulder,size.spine-size.thorax,size.shoulderZ)
        .applyQuaternion(thorax.quaternion).add(thorax.position)
      if(strap)arm.rotation.set(.06,-.58,-.28,'ZXY')
      else arm.rotation.set(-.14+.057*s*shift,0,s*(.174+.019*breath),'ZXY')
      const swingWeight=motion&&!strap?move:0
      if(motion&&swingWeight){
        motion.stride.arm(s,motion.gait,upper,forearm)
        arm.quaternion.slerp(curl.setFromUnitVectors(down,upper.normalize()),swingWeight)
      }
      arm.quaternion.premultiply(thorax.quaternion)
      shoulder.position.copy(arm.position)
      shoulder.quaternion.slerpQuaternions(thorax.quaternion,arm.quaternion,.5)
      lower.position.set(0,-size.arm,0).applyQuaternion(arm.quaternion).add(arm.position)
      if(strap)lower.rotation.set(.754,-1.06,2.245,'ZXY')
      else lower.rotation.set(.29+.047*breath,0,s*.056,'ZXY')
      if(swingWeight)lower.quaternion.slerp(curl.setFromUnitVectors(down,forearm.normalize()),swingWeight)
      lower.quaternion.premultiply(thorax.quaternion)
      elbow.position.copy(lower.position)
      elbow.quaternion.slerpQuaternions(arm.quaternion,lower.quaternion,.5)
      hand.position.set(0,-size.sleeve,0).applyQuaternion(lower.quaternion).add(lower.position)
      wrist.position.copy(hand.position)
      if(strap)wrist.rotation.set(.754,-1.39,2.245,'ZXY')
      else wrist.rotation.set(.29+.047*breath,-s*.107,s*.056,'ZXY')
      wrist.quaternion.premultiply(thorax.quaternion)
      if(strap)hand.rotation.set(.09,-1.52,2.07,'ZXY')
      else hand.rotation.set(.322+.047*breath,-s*.16,s*.052,'ZXY')
      hand.quaternion.premultiply(thorax.quaternion)
      if(swingWeight){
        hand.quaternion.slerp(lower.quaternion,swingWeight*.91)
        wrist.quaternion.slerp(lower.quaternion,swingWeight*.95)
      }
      fingers.position.set(0,-.081,0).applyQuaternion(hand.quaternion).add(hand.position)
      curl.setFromAxisAngle(axis.set(0,0,1),strap?.26:-s*.142)
      fingers.quaternion.multiplyQuaternions(hand.quaternion,curl)
      tips.position.set(0,-.033,0).applyQuaternion(fingers.quaternion).add(fingers.position)
      tips.quaternion.multiplyQuaternions(fingers.quaternion,curl)
    }
    cloth.strain.sample(hip.quaternion,thorax.quaternion,rig.armL.quaternion,rig.armR.quaternion,breath)
  }
}
