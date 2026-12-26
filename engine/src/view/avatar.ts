// SPDX-License-Identifier: MIT
import { Bone, Euler, Matrix4, Quaternion, Vector3 } from 'three'
import { makeHuman } from './avatar/human'
import { Gait } from './avatar/gait'
import { crouchLift, roomToRise } from './avatar/crouch'
import { FootBalance, SoleMotion, type FootSurface } from './avatar/ground'
import { UpperMotion } from './avatar/upper'
import { StridePose } from './avatar/stridePose'
import { PalmClearance } from './avatar/clearance'
import {socialGestures} from './avatar/socialGestures'
import { RiderBalance } from './avatar/rider'
import { BinBalance } from './vehicle/binBalance'
import { binFloorDepth,binHandle } from '../systems/binGeometry'
import { forearmTrim,frameWeight } from './atelier/figure'
import {BasketMotion,type BasketSeat} from './avatar/cartSeat'
import {CartPush,type CartContact} from './avatar/cartPush'
import {LegFrame} from './avatar/legFrame'
import { Boarding,type Doorway } from './avatar/boarding'
import { SideEntry } from './avatar/sideEntry'
import { rimWrist,type Rim } from './avatar/rim'
import type { BarShape } from './avatar/bars'
import { Departure } from './avatar/departure'
import { Handset } from './avatar/handset'
import { ScreenTap } from './avatar/screenTap'
import type { HandsetTap } from './handsetTouch'
import { Handling } from './avatar/handling'
import type {Acquisition} from './equipmentDraw'
import { WaterMotion } from './avatar/water'
import { sampleAim, type Aim } from './avatar/aim'
import {badmintonArm,type BadmintonPose} from './avatar/badminton'
import {palm as racketPalm,racketGripRadius} from '../systems/racket'
import {palmSockets,type PalmTool} from '../systems/palmSockets'
import {chairFoot,clearBack,kneeOffset,sideTurn,type Desk} from '../systems/chairStep'
import {HandoffPalm,palmOffset,SupplyPalm,ToolPalm} from './avatar/palms'
import type {Righting} from './avatar/righting'
import {RightingMotion} from './avatar/rightingMotion'
import type { Side } from './avatar/model'
import {LinePose,type LineTarget,type AirMotion} from './avatar/linePose'
import type { Point } from './avatar/geometry'
import { HEIGHT,type Immersion } from '../kernel/protocol'
import {lowHeight} from '../systems/stance'
export type { AvatarOutfit } from './avatar/outfit'

/** All targets are local to the soles, or to the vehicle root when riding.
 * Forward is -Z. Grips already include steering. Rests mark sole centres. */
import {counterArm,stepBall,shiftWeight,type FootMotion} from './strikePose'

export interface AvatarFrame {
  strike?:FootMotion
  kickoff?:number
  callForPass?:number
  cart?:CartContact
  basketSeat?:BasketSeat
  righting?:Righting
  tool?:PalmTool
  acquisition?:Acquisition
  badminton?:BadmintonPose
  /** Grip a light prop during locomotion without enabling its swing pose. */
  propGrip?:{left?:number;right?:number;clearance?:number}
  line?:LineTarget
  flight?:AirMotion
  /** The simulation tick is held by an overlay, including a full-screen map. */
  suspended?:boolean
  dt:number
  time:number
  speed:number
  strafe:number
  grounded:boolean
  vertical:number
  /** One cycle per pair of real support contacts. */
  stridePhase?:number
  hailAge?:number
  action:'free'|'carry'|'phone'|'ride'|'sit'
  /** Reversible pocket-to-reading phase, independent of the physical action. */
  handset?:number
  /** Display space from top left. Phase is independent of the paused world clock. */
  handsetTap?:HandsetTap
  sitting?:{height:number;depth:number;yaw:number;desk?:Desk;passengerTurn?:number;sip?:number;grip?:number;water?:number}
  contact?:number
  side?:number
  /** Contact for a shared seat. Other riders and regular chairs keep their own grips. */
  passengerHands?:'waist'|'lap'
  inBin?:{id:string;center:Point;yaw:number;pitch:number;roll:number}
  still?:number
  /** Absolute support points transformed into the current actor frame. */
  transfer?:{via:Point;dock:Point;stage:number;gear?:number;rolling?:number;equipped?:boolean}
  acceleration?:number
  looking?:number
  /** Body heading in world space. Used for pivot steps, independent of camera look. */
  yaw?:number
  /** Shared turning motion. Phase advances by pi per actual foot change. */
  turnRate?:number
  turnPhase?:number
  pivotWeight?:number
  /** Actual capsule compression, including blocked attempts to stand. */
  crouch?:number
  /** Overhead clearance, 0 under a beam to 1 in the open. Independent of the stance clock. */
  crouchRoom?:number
  /** 0..1 from taking control of a nearby object to closing the palms. */
  pickup?:number
  /** 0 at the downward stroke. The ball itself remains a physics body. */
  dribble?:{side:-1|1;phase:number}
  rain?:number
  water?:Immersion
  ground?:FootSurface
  charge:number
  release:number
  steer:number
  pitch:number
  carry:Point|null
  ride:{
    seat:Point
    deck?:{parkHeight:number}
    cabin?:{steps:Point[];door?:Doorway;rim?:Rim;trike?:boolean;lowSeat?:boolean;yoke?:boolean}
    brake?:boolean
    bar?:BarShape
    stroke?:{up:number;aft:number;left:number;right:number;powered:boolean}
    air?:number
    hat?:{p:Point;q:[number,number,number,number]}
    leftGrip:Point
    rightGrip:Point
    leftRest:Point
    rightRest:Point
  }|null
  held:{round:boolean;takeaway?:boolean;id?:string;mass?:number;halfWidth:number;halfHeight?:number;halfDepth?:number;turn?:number}|null
}

const clamp=(n:number,a=0,b=1)=>Math.min(b,Math.max(a,n))
const ease=(n:number)=>clamp(n)**2*(3-2*clamp(n))
// The headroom forecast and the eventual rib pose share the same hinge.
const lowLean=(lean:number,low:number)=>lean-low*(.415+.08*(1-low)+.58*(lean+.027))
// A short reach needs finite acceleration without the high mid-stroke
// speed of smoothstep. Ease over the first and last sixth of its duration.
const reachCurve=(x:number)=>{
  const t=clamp(x),u=Math.min(t,1-t)
  const f=1.2*(u<1/6?3*u*u:u-1/12)
  return t<.5?f:1-f
}
// Ease into the edge of a broad top face. The palm can still rest on
// the top while the closest point moves from the side to the end.
function edgeContact(x:number,half:number){
  const margin=Math.min(half,.17)
  const u=clamp((Math.abs(x)-half+margin)/(2*margin))
  return u===0?x:Math.sign(x)*(half-margin*(1-u)**2)
}
const TAU=2*Math.PI
const sides=[-1,1] as const
const sideKey=(s:number):Side=>s<0?'L':'R'

export function createAvatar(playerData:ArrayBuffer){
  const toolHands=[new ToolPalm(),new ToolPalm()]
  const supply=new SupplyPalm()
  const passing=new HandoffPalm()
  const righting=new RightingMotion()
  const legFrame=new LegFrame()
  const {root,rig,foldStrap,saddleHelmet,firstPerson,fitEye,dispose:releaseHuman,sizes,mountModel:mount,setModel:changeModel,personalHelmet,setPortrait:fitPortrait,posePortrait,setOutfit,setComplexion,setLine,setMask,setEyes,setWet,setPocket,strain,grip:shapeGrip,ready}=makeHuman(playerData)
  // The lap support follows the fitted trouser thickness. A queued torso
  // is still offstage, so retain the previous support until it is worn.
  let lapHeight=.131,frameFit=0
  const setPortrait:typeof fitPortrait=(source,p,fine,stage)=>{
    fitPortrait(source,p,fine,stage)
    if(stage!=='torso'){
      frameFit=source&&p?frameWeight(p.bodyFrame):0
      lapHeight=source&&p ? .131+.11*(p.build-1)-.016*frameFit : .131
    }
  }
  const matrix=new Matrix4(),angles=new Euler()
  // Pose scratch space belongs to this actor. There are no shared animation clocks.
  const points:Vector3[]=[],rotations:Quaternion[]=[]
  let pi=0,qi=0
  function v(x=0,y=0,z=0){
    const p=points[pi]??(points[pi]=new Vector3())
    pi++;return p.set(x,y,z)
  }
  function q(x=0,y=0,z=0){
    const p=rotations[qi]??(rotations[qi]=new Quaternion())
    qi++;return p.setFromEuler(angles.set(x,y,z,'YXZ'))
  }
  function pointAt(direction:Vector3,right:Vector3){
    const Y=v().copy(direction).normalize().negate()
    if(Y.lengthSq()<1e-7)Y.set(0,1,0)
    const Z=v().crossVectors(right,Y)
    if(Z.lengthSq()<1e-7)Z.crossVectors(v(0,0,1),Y)
    if(Z.lengthSq()<1e-7)Z.set(0,0,1)
    Z.normalize()
    return q().setFromRotationMatrix(matrix.makeBasis(v().crossVectors(Y,Z),Y,Z))
  }
  function pose(b:Bone,p:Vector3,rotation:Quaternion){
    b.position.copy(p);b.quaternion.copy(rotation)
  }
  // Transport a direction in the plane normal to 'axis'. When a moving
  // grip passes through an aligned position, the projected pole vanishes.
  // Keep the previous bend and roll until their directions are usable again.
  function steerBasis(axis:Vector3,goal:Vector3,previous?:Vector3,dt=0){
    goal.normalize().addScaledVector(axis,-goal.dot(axis))
    const strength=goal.length()
    if(strength<1e-5)goal.crossVectors(axis,Math.abs(axis.x)<.95?v(1,0,0):v(0,0,1))
    goal.normalize()
    if(previous){
      previous.addScaledVector(axis,-previous.dot(axis))
      if(previous.lengthSq()>1e-6){
        previous.normalize()
        const angle=Math.atan2(axis.dot(v().crossVectors(previous,goal)),previous.dot(goal))
        const limit=dt*15*ease(strength/.34)
        if(Math.abs(angle)>limit)goal.copy(previous).applyAxisAngle(axis,clamp(angle,-limit,limit))
      }
    }
    return goal
  }
  function linkPose(link:Bone,from:Vector3,to:Vector3,steer:boolean,dt:number,yaw:number){
    const direction=v().subVectors(to,from).normalize()
    const right=v(Math.cos(yaw),0,-Math.sin(yaw))
    if(steer)steerBasis(direction,right,v(1,0,0).applyQuaternion(link.quaternion),dt)
    pose(link,from,pointAt(direction,right))
  }
  /** Analytic two-link IK with a pole vector. Feet stay at their contact points
   * through the stance phase, including on hosts with different seat heights. */
  function chain(a:Bone,mid:Bone,b:Bone,base:Vector3,target:Vector3,pole:Vector3,lenA:number,lenB:number,guide?:Vector3,dt=0,topYaw=0,lowerYaw=0,shoe?:Quaternion){
    const axis=v().subVectors(target,base)
    if(axis.lengthSq()<1e-8)axis.set(0,-.0001,0)
    const dist=axis.length()
    axis.multiplyScalar(1/dist)
    // Allow a little sleeve stretch at full reach. Don't hyperextend the elbow.
    const scale=clamp(dist/(lenA+lenB-.002),1,1.085)
    const la=lenA*scale, lb=lenB*scale, d=clamp(dist,Math.abs(la-lb)+.0001,la+lb-.0001)
    const along=(d*d+la*la-lb*lb)/(2*d)
    const across=Math.sqrt(Math.max(0,la*la-along*along))
    const steer=!!guide&&guide.lengthSq()>0
    steerBasis(axis,pole,guide,dt)
    guide?.copy(pole)
    const hinge=v().copy(base).addScaledVector(axis,along).addScaledVector(pole,across)
    target.copy(base).addScaledVector(axis,d)
    if(shoe){
      const right=legFrame.lateral(axis,pole,across,shoe)
      pose(a,base,pointAt(v().subVectors(hinge,base),right))
      pose(b,hinge,pointAt(v().subVectors(target,hinge),right))
    }else{
      linkPose(a,base,hinge,steer,dt,topYaw)
      linkPose(b,hinge,target,steer,dt,lowerYaw)
    }
    mid.position.copy(hinge)
    mid.quaternion.slerpQuaternions(a.quaternion,b.quaternion,.5)
    mid.scale.y=a.scale.y=b.scale.y=scale
  }

  const gait=new Gait(),trunk=new UpperMotion(),reference=new StridePose()
  const palms=new PalmClearance()
  const balance=new FootBalance()
  const soles=[new SoleMotion(),new SoleMotion()] as const
  let hail:ReturnType<typeof socialGestures>|undefined
  const rider=new RiderBalance(),push=new CartPush(),basketPose=new BasketMotion()
  let binBalance:BinBalance|undefined
  const water=new WaterMotion()
  const exit=new Departure()
  let focus:Aim|undefined
  const handset=new Handset(rig.phone)
  const tap=new ScreenTap(rig.phone)
  let calibrated=false,custom=false
  function mountModel(body:Parameters<typeof mount>[0]){
    calibrated=body?.appearance?.part==='body'&&body.appearance.fit==='campus-a1'
    mount(body)
  }
  function setModel(model:Parameters<typeof changeModel>[0]){
    custom=model==='custom'
    tap.enabled=!custom||calibrated
    changeModel(model)
  }
  const handling=new Handling()
  const line=new LinePose()
  let charge=0,dip=0
  let last:AvatarFrame['action']|undefined
  const ankles=[new Vector3(),new Vector3()],freeInstep=[0,0]
  const armOrigin=[new Vector3(),new Vector3()]
  const protraction=[new Vector3(),new Vector3()]
  const bend=[new Vector3(),new Vector3()]
  const start=[new Vector3(),new Vector3()],startPose=[new Quaternion(),new Quaternion()]
  // The access planner can take control in mid-stride. Preserve the last
  // animated pose while the first step settles, including during a reversal.
  const entry=[rig.hip,rig.spine,rig.head,rig.footL,rig.footR,rig.elbowL,rig.elbowR]
    .map(bone=>({bone,p:new Vector3(),q:new Quaternion()}))
  let fade=1,enter=false,leavingCabin=false
  let overlayTick:number|undefined,flightTime:number|undefined
  function update(f:AvatarFrame){
    // The phone UI can open on a frozen physics tick. Keep the same
    // wrist contacts while it is up, even if the view keeps redrawing.
    // Do not reach for a pocket while closing it during a descent.
    const inFlight=!!(f.line||f.flight),reading=f.action==='phone'
    const overlay=f.suspended||reading||!!f.handset||!!f.handsetTap
    if(inFlight&&overlay&&(f.suspended||overlayTick===undefined))overlayTick=f.time
    // Going from the phone to the world map retracts the screen without
    // resuming the simulation. Keep the frozen tick through that handoff.
    if(inFlight&&overlayTick===f.time&&flightTime===f.time)return
    const relocated=overlayTick!==undefined&&!inFlight&&flightTime!==undefined&&
      (f.suspended||flightTime===f.time||f.ground?.motion?.reset)
    if(!overlay)overlayTick=undefined
    if(overlayTick!==undefined){
      f={...f,action:reading?'free':f.action,handset:0,handsetTap:undefined}
    }
    flightTime=inFlight?f.time:undefined
    pi=qi=0
    const dt=clamp(f.dt,0,.08),ride=f.action==='ride'?f.ride:null
    const bin=f.inBin
    if(!bin)binBalance=undefined
    const binSway=bin?(binBalance??=new BinBalance()).sample(bin.id,bin.center,bin.yaw,f.suspended?0:f.dt):undefined
    const seat=f.sitting,weight=f.contact??1,transfer=f.transfer,stage=transfer?.stage??1
    const basket=f.basketSeat?basketPose:undefined
    const door=ride?.cabin?.door
    const car=door?.opening&&transfer&&ride?.cabin?new SideEntry(door,ride.cabin.steps,transfer,f.side??1,door.opening):null
    const boarding=car??(door&&transfer&&ride?.cabin?new Boarding(door,ride.cabin.steps,transfer,f.side??1):null)
    push.advance(f,dt)
    rider.advance(f,dt,root.rotation.x,root.rotation.z)
    exit.advance(f,dt,root)
    const rolling=!ride?.cabin&&exit.active,brace=exit.balance*exit.energy
    const stowed=!!ride?.hat&&transfer&&transfer.rolling===undefined&&!transfer.equipped
    const gear=stowed?transfer.gear??1:1
    const bow=reachCurve(gear/.247)*(1-ease((gear-.251)/.266))
    const holding=stowed?reachCurve(gear/.234)*(1-ease((gear-.776+stage)/.382)):0
    const passenger=seat?.passengerTurn!==undefined
    const aisle=seat&&transfer&&!passenger&&transfer.via[2]-transfer.dock[2]>-.27
    const settle=aisle||passenger?weight:ease((stage-.42)/.58)
    const duck=passenger?ease((stage-.035)/.216)*(1-settle):0
    const bat=f.badminton?.tool
    const tool:PalmTool|undefined=f.action==='carry'?f.tool??(bat?{kind:'racket',...bat,...palmSockets('racket',[.22,bat.height,.032])}:undefined):undefined
    const phone=handset.sample(f),grasp=f.action==='carry'&&f.held?f.carry:null,round=f.held?.round??false
    // Fit the palm and four distal pads to a sphere. The CC0 hand's width
    // along its own Z is asymmetric about the wrist. These offsets come
    // from the six contact regions on each posed hand (see avatar-hands).
    // Limit the fit to a two-handed span, never the actual prop radius.
    const radius=clamp(f.held?.halfWidth??.122,.045,.24)
    const curvature=.1/radius
    const palm=.03586-curvature*(.0022+.00291*curvature)
    const pad=Math.min(.0002,.0063-.128*radius)
    const takeaway=f.held?.takeaway&&!round&&!tool?f.held:null
    const gripCurl=round?.0445+curvature*(.0927-.00797*curvature):takeaway?.08:-.105
    const mount=f.action!==last&&(last==='ride'||!!ride)
    const blend=last===undefined||mount?1:1-Math.exp(-dt*15)
    const t=f.time
    const entering=stowed?gear:stage
    handling.advance(f,dt,last===undefined)
    const action=f.action==='phone'?'free':f.action
    if(action!==last||handling.changed){
      enter=last!==undefined&&!!transfer&&entering<.24
      if(enter)for(const {bone,p,q} of entry){p.copy(bone.position);q.copy(bone.quaternion)}
      fade=bin||last===undefined||mount&&!enter&&!leavingCabin?1:0
      for(const s of sides){
        const hand=rig[`hand${sideKey(s)}`]
        armOrigin[s<0?0:1].copy(rig[`elbow${sideKey(s)}`].position)
        start[s<0?0:1].copy(hand.position)
        startPose[s<0?0:1].copy(hand.quaternion)
      }
    }
    if(!transfer||entering>=.181)enter=false
    const landing=enter?1-ease(entering/(boarding?.079:.181)):0
    fade=clamp(fade+dt*(f.release>0?10:6.5))
    water.advance(f,dt,last===undefined)
    setWet(f.water?.depth??-.15,water.wetHeight,f.rain??0)
    const swim=water.swim
    line.advance(f.line,dt,!relocated&&!ride&&!seat&&!grasp&&!tool&&!f.badminton&&!phone&&!f.righting&&swim<.35,
      f.grounded,f.vertical,f.flight)
    gait.advance(f,dt,!relocated&&!ride&&!seat,f.yaw??root.rotation.y,Math.max(exit.balance,swim))
    const {phase,walk,run,vx,vz,air,cushion,breath,shift,rain,pivot}=gait
    const attention=seat||ride&&!rolling?settle:1
    const onFoot=f.grounded&&!swim&&!f.badminton&&!line.weight&&!f.release&&!f.righting
    focus=sampleAim({yaw:f.yaw??root.rotation.y,looking:(seat?.yaw??f.looking??0)*attention,onFoot,
      pitch:f.pitch,time:t,dt,support:action},focus)
    const active=focus.motion?.attention??ease(Math.abs(focus.target)/.24)
    const low=ride||seat?0:clamp(f.crouch??0)*(1-swim)
    // The handset takes over only its own arm downstream. In particular,
    // the free arm and knees must not reset when opening a paused phone.
    const recover=!ride&&!seat&&!grasp&&!phone?f.righting:undefined
    righting.advance(recover,root)
    reference.advance(gait,low,!ride&&!seat&&!grasp&&!f.release&&!f.badminton&&!recover,dt,last===undefined)
    const natural=ride||seat?0:reference.weight*(1-swim)*(1-brace)*(1-righting.weight)
    const support=ride||seat?0:reference.support*(1-swim)*(1-brace)
    const {carrying,crouch:stoop,overhead,lift,width:launchWidth}=handling
    const crouch=Math.max(stoop*(1-.57*low),righting.squat)
    charge+=((grasp?clamp(f.charge):0)-charge)*blend
    const glance=handset.glance
    const release=handling.toss?clamp(f.release):0
    const receiving=!!grasp&&handling.reach<1
    const opening=handling.recovery<1&&(!handling.toss||overhead<.42)
    dip+=((round?.053*Math.sin(Math.PI*ease(charge/.52)):0)-dip)*blend
    const extend=release>.36?Math.sin(Math.PI*ease((1-release)/.64))*overhead*(1-air)*(1-walk)*(1-low):0
    const turn=ride?clamp(f.steer,-.7,.7)*(rolling?weight:1):0
    const drive=ride?clamp(f.speed*f.speed*Math.tan(turn)/5.6,-1,1):0
    const squint=.139*run*walk+.146*rain+.078*charge+.071*Math.abs(drive)+.055*brace
    let eyeX=(focus.eyeX+gait.glanceX*(1-active))*(1-glance)
    let eyeY=(focus.eyeY+gait.glanceY*(1-active))*(1-glance)-.114*glance
    const sway=gait.hipX+.031*gait.rest
    const absorption=line.impact*cushion
    // Sample the trunk before the knees so an aimed grip can keep the
    // same clearance as an unloaded spine when walking under a beam.
    trunk.advance(gait,dt,!ride&&!seat,last===undefined)
    const walkingLean=-.027+trunk.lean+handling.lean+handling.push*(.152*overhead-.082)
      -.744*crouch-.193*cushion-.083*air-.103*rain-.042*gait.glanceDown
    const hipHinge=low*(1-.92*handling.fold)*(1-.62*handling.extension)*(1-.85*glance)
    // A reach or reading pose already sets part of the forward bend.
    // The optical centre is a physical socket. Settle the eye back at
    // the viewfinder as the camera is raised, without moving the lens.
    const sight=tool?.kind==='camera'?ease(tool.progress??0):0
    const room=low?roomToRise(f.crouchRoom)*(1-sight):0
    const duckStep=hipHinge*natural*reference.lowWalk
    const referenceLean=clamp(reference.lean,-.52,-.027)-.059*Math.max(0,gait.push)
    // The captured low stride bends sharply for a lintel. In open space
    // unroll the trunk at the same time as the pelvis rises over stance.
    const lowFold=hipHinge*(.124-.042*carrying+.042*walk)+(.237-.16*room)*duckStep
    // Rise into the step at the hips. Let the ribs open above the waist.
    const freeHinge=hipHinge*natural*(1-line.weight)
    const guard=tool?.kind==='blaster'?hipHinge*(1-natural)*handling.reach:0
    const guardStep=guard*reference.lowWalk
    // Retain the measured rib motion that the low clearance clamp
    // filtered out. A small opposite movement at the waist absorbs it.
    const recoil=reference.ribMotion*(duckStep+.67*guardStep)
    const foldWaist=.027*freeHinge+.071*guard+.022*duckStep+.145*guardStep+recoil
    const openChest=.13*freeHinge+.117*guard+.064*duckStep-.048*guardStep+recoil
    const pelvis=v(sway,sizes.hip+breath*.0026-gait.bounce-.042*charge-dip-handling.yielding+.022*extend-.56*crouch-.101*cushion
      -.009*Math.abs(gait.rest)-.021*pivot-.018*rain-.062*exit.cushion*exit.energy,-.019*gait.push-.073*handling.extension+handling.counter)
    pelvis.y-=.087*absorption
    pelvis.z+=.042*absorption
    pelvis.y+=support*((.017+.006*Math.abs(gait.rest))*(1-walk)+.017*walk*(1-run))*(1-low)
    if(low){
      // The thigh folds back under the trunk; compress the existing bounce
      // and catch instead of stacking two independent full-height squats.
      pelvis.y+=low*(.65*(sizes.hip-pelvis.y)-.537-.036*(1-low))
      pelvis.z+=low*(.192+.021*walk-.119*handling.fold-.155*handling.supporting)
      pelvis.x+=low*(.46*gait.hipX-.015*shift)
      pelvis.y+=support*.033*low+hipHinge*(.044+.016*carrying+.019*walk)
      pelvis.z+=hipHinge*(.046-.044*walk+.025*carrying*walk)
      // In open space the resting hips are already up. Absorb the
      // difference from the deep walk, leaving the loaded sole planted.
      const lift=crouchLift*low*room
      pelvis.y+=(.104-.068*room)*duckStep+.034*guardStep
      pelvis.y+=lift*(1-.92*handling.fold)*(1-handling.supporting)
      pelvis.z-=room*low*(.03+.026*walk)*(1-carrying*(1-guard))
      // The captured spine can still be upright when the capsule starts
      // to drop. Reserve the neck and crown before solving either leg.
      const crown=sizes.head-sizes.neck+.216-.019*low-.007*duckStep+.005*guard
      const heldLean=lowLean(walkingLean,low)
      const bend=referenceLean+(heldLean-referenceLean)*guard-lowFold
      const top=pelvis.y+.0037*breath+sizes.thorax*Math.cos(bend-foldWaist)
        +(sizes.neck-sizes.thorax)*Math.cos(bend+openChest)+crown
      pelvis.y-=(natural+guard)*ease(low/.12)*Math.max(0,top-HEIGHT+(HEIGHT-lowHeight)*low-lift)
      // As weight passes over the foot, bring the hips forward. A
      // sighted tool limits the lift so the hands stay at both sockets.
      pelvis.z+=(.018-.48*gait.compression)*(duckStep+guardStep)-.017*(freeHinge+guard)
    }
    if(ride){
      pelvis.lerp(v(...ride.seat).add(v(0,.108,-.008)),settle)
      // A stopped scooter is straddled with the support sole on the
      // road. Straighten the legs as that shoe comes up onto the deck.
      if(ride.deck)pelvis.y+=settle*(ride.deck.parkHeight-ride.seat[1])*(f.still??0)
      // Fold at knees and waist, bring the shoulders over the saddle
      // first. Do not stretch a straight arm all the way across the bike.
      pelvis.y+=rider.lift-.151*bow
      pelvis.z+=rider.shift-.142*bow
      // Unweight the saddle and shift the hip over the planted leg first.
      pelvis.x+=rider.sway+.041*(f.side??1)*(f.still??0)*weight-.022*drive
      pelvis.z+=.0028*(f.acceleration??0)*weight
    }
    // On a tall seat move towards the front and rest on the balls of the
    // feet. Keeping the heels flat would pull the thighs through the planks.
    const perch=seat?clamp((seat.height-.389)/.131):0
    if(f.basketSeat)basketPose.sample(f.basketSeat,stage,pelvis)
    else if(bin)pelvis.set(0,.563,.079)
    else if(seat)pelvis.lerp(v(0,seat.height+.101+.026*perch,.012-.085*perch),settle)
    pelvis.y-=.211*duck
    if(aisle&&seat?.desk?.brace)pelvis.z-=clearBack(stage)
    // An open corner calls for a sideways step before taking weight
    // on the cushion. Dropping to seat height while still over the
    // outside shoe would bend the trailing knee all the way to the floor.
    const roundPost=aisle&&seat?.desk?.post?ease((stage-.365)/.168)*(1-ease((stage-.805)/.181)):0
    if(roundPost&&seat?.desk?.post){
      const ledge=Math.min(.012,seat.desk.post.z+.307)
      pelvis.z+=(ledge+transfer!.dock[2]-pelvis.z)*roundPost
      const advance=ease((stage-.583)/.354)
      const clearance=.022*clamp((.314-seat.desk.reach)/.07)
      pelvis.y+=(seat.height+.224-.103*advance-clearance*(1-advance)-pelvis.y)*roundPost
    }
    const shiftUp=Math.sin(Math.PI*weight)
    if(rolling){
      pelvis.y+=.049*shiftUp
      pelvis.x+=.029*exit.side*shiftUp
      pelvis.z+=.052*shiftUp
    }else if(boarding){
      boarding.spine(pelvis,sizes.hip-.062*exit.cushion*exit.energy*(1-ease(stage/.33)))
    }else if(ride?.cabin){
      // Rise onto the sill before lowering into the seat. The hips don't
      // cross a saddle, and never lean into a turn like a two-wheeler.
      pelvis.y+=.224*Math.sin(Math.PI*ease((stage-.06)/.86))
    }else if(ride){
      // Move over the supporting leg while the other foot clears the deck.
      const crossing=Math.sin(Math.PI*ease((stage-.048)/.78))
      pelvis.y+=.008*shiftUp
      pelvis.x+=.086*(f.side??1)*crossing
      // Leave clearance for the handlebar and the approaching forearm.
      // A shorter cockpit needs more room behind the stem during handoff.
      const stem=(ride.leftGrip[2]+ride.rightGrip[2])*.5-(transfer?.dock[2]??0)
      pelvis.z+=clamp(.408+stem,.08,.248)*crossing
    }

    // A staggered stance clears the near arm from the ball without
    // shifting the capsule into the path of a diagonal first pass.
    const kickoff=f.kickoff??0
    pelvis.x-=sizes.shoulder*kickoff
    pelvis.y-=.028*kickoff
    if(f.strike)shiftWeight(f.strike,pelvis)
    if(recover)righting.pelvis(recover,pelvis)
    if(swim)water.pelvis(pelvis)
    if(landing)pelvis.lerp(entry[0].p,landing)
    const ground=ride||seat||exit.balance||swim>.03||!f.grounded?undefined:f.ground
    for(const s of sides){
      freeInstep[s<0?0:1]=0
      const ankle=ankles[s===-1?0:1],b=rig[`foot${sideKey(s)}`]
      const sole=soles[s<0?0:1]
      if(ride||seat){
        sole.clear()
        if(basket){
          const pitch=basket.foot(s,ankle,sizes.ankle,sole.contact)
          b.quaternion.copy(q(pitch,-s*.063,0))
          continue
        }
        const nearFoot=s===f.side
        // Keep a planted foot fixed in the world while the root translates.
        // The free leg arcs through the open step-through, clear of the saddle.
        const via=transfer?v(...transfer.via):v()
        const dock=transfer?v(...transfer.dock):v()
        const standing=v(.104*s,sizes.ankle,.023*s).add(via)
        ankle.copy(standing)
        let lift=0,roll=0,bearing=-s*.044
        if(ride){
          const stroke=ride.stroke
          roll=stroke?(s<0?stroke.left:stroke.right):0
          const heel=v(0,sizes.ankle+.003,sizes.heel)
          if(stroke)heel.applyQuaternion(q(roll,-s*.044,0))
          else if(car&&door)heel.applyQuaternion(door.rotation)
          const rest=v(...(s<0?ride.leftRest:ride.rightRest)).add(heel)
          const ground=v((ride.deck?.213:ride.seat[1]>.824?.29:.325)*s,sizes.ankle,.134).add(dock)
          if(ride.deck)bearing+=.156*settle
          if(boarding){
            const step=boarding.foot(s,rest,sizes.ankle)
            ankle.copy(step.p)
            if(exit.active)exit.tread(s,ankle,root)
            roll=step.pitch
            bearing=step.yaw-s*.044
            if(car)freeInstep[s<0?0:1]=car.swing(s)
          }else if(ride.cabin){
            const steps=ride.cabin.steps
            const land=(at:number)=>ease((stage-at)/.242)
            const first=nearFoot?1:0,last=steps.length-1
            if(transfer&&steps[first]){
              const tread=v(...steps[first]).add(v(0,sizes.ankle+.006,0))
              const up=land(nearFoot?.225:0)
              ankle.lerp(tread,up);lift+=.104*Math.sin(Math.PI*up)
              if(!nearFoot&&last>first){
                const on=land(.397)
                const deck=v(...steps[last]).add(v(0,sizes.ankle+.004,0))
                ankle.lerp(deck,on);lift+=.13*Math.sin(Math.PI*on)
              }
            }
            const close=land(nearFoot?.713:.621)
            ankle.lerp(rest,close);lift+=.085*Math.sin(Math.PI*close)
            if(ride.cabin.lowSeat){
              ankle.y+=.061
              ankle.z+=.021
              roll=-.304
            }
          }else if(rolling){
            lift=exit.swing(s,ankle,rest,ground,f,root)
          }else if(nearFoot){
            const step=ease((stage-.532)/.377)
            ankle.lerp(ground,step)
            lift=Math.sin(step*Math.PI)*.078
            const rise=1-(f.still??0)
            ankle.lerp(rest,rise)
            // Bring the toe forward before moving across the side of the deck.
            ankle.z-=Math.sin(rise*Math.PI)*.057
            lift+=Math.sin(rise*Math.PI)*.242
          }else{
            const step=ease((stage-.008)/.526)
            const arc=Math.sin(step*Math.PI)
            ankle.lerp(rest,step)
            if(transfer){
              // Cross over the tunnel with the hip, not ahead of it. A
              // lifted sole may bank, but the heel must settle flat again.
              ankle.x=standing.x+(rest.x-standing.x)*ease((stage-.042)/.492)
              freeInstep[s<0?0:1]=arc*arc
            }
            ankle.z+=(rest.z-ankle.z)*ease(step*1.83)
            lift=arc*(stroke||rest.z-dock.z>.105?.209:.258)
            ankle.z-=arc*.094
          }
          // Lift one heel at a time during the pivot from helmet to bar.
          const pivot=ease((gear-(nearFoot?.56:.771))/.201)
          lift+=Math.sin(pivot*Math.PI)*.047
        }else if(passenger&&seat){
          // Step onto the tread and cross the open row before turning.
          // Keep each shoe planted until the other has cleared the sill.
          const a=seat.passengerTurn!,side=f.side??1
          const axis=v(-side*Math.cos(a),0,side*Math.sin(a))
          const span=Math.max(0,dock.clone().sub(via).dot(axis))
          const first=ease((stage-(nearFoot?.203:0))/.213)
          const last=ease((stage-(nearFoot?.582:.396))/.226)
          const landing=Math.min(span*.9,nearFoot?Math.max(.53,span*.69):.493)
          const tread=via.clone().addScaledVector(axis,landing)
          const ahead=v(-Math.sin(a),0,-Math.cos(a))
          tread.addScaledVector(ahead,-Math.max(0,via.clone().sub(dock).dot(ahead)-.423))
          tread.x+=axis.z*s*.08;tread.z-=axis.x*s*.08;tread.y=dock.y+sizes.ankle
          ankle.lerp(tread,first)
          roll=-.28*clamp((seat.height-.423)/.10)*last
          const toe=sizes.ankle*Math.cos(roll)-.216*Math.sin(roll)
          const point=chairFoot(0,0,1,s,seat.height,seat.depth)
          const heel=v(point.x,toe,point.z).applyQuaternion(q(0,a,0)).add(dock)
          ankle.lerp(heel,last)
          lift=.114*Math.sin(first*Math.PI)+.059*Math.sin(last*Math.PI)
          bearing+=a*last
        }else if(aisle&&seat){
          const point=chairFoot(via.x-dock.x,via.z-dock.z,stage,s,seat.height,seat.depth,seat.desk)
          roll=seat.desk?.brace?0:-.28*clamp((seat.height-.423)/.10)*point.plant
          const toe=sizes.ankle*Math.cos(roll)-.216*Math.sin(roll)
          ankle.set(point.x+dock.x,toe+via.y*(1-point.plant)+dock.y*point.plant,point.z+dock.z)
          lift=point.lift
        }else if(f.inBin){
          // Fold both shins back under the hips, rather than extending
          // the feet forward to the normal passenger footwell.
          ankle.set(.099*s,sizes.ankle+.007,.195)
          bearing=-s*.10
        }else if(seat){
          const step=ease((stage-(nearFoot?.437:.022))/(nearFoot?.407:.396))
          roll=seat.desk?.brace?0:-.28*clamp((seat.height-.423)/.10)*step
          const toe=sizes.ankle*Math.cos(roll)-.216*Math.sin(roll)
          const point=chairFoot(0,0,1,s,seat.height,seat.depth,seat.desk)
          const heel=v(point.x,toe+point.lift,point.z).add(dock)
          ankle.lerp(heel,step)
          lift=Math.sin(step*Math.PI)*.076
        }
        ankle.y+=lift
        const from=entry[s<0?3:4]
        if(landing)ankle.lerp(from.p,landing)
        const horizontal=(ankle.x-pelvis.x-.089*s)**2+(ankle.z-pelvis.z)**2
        pelvis.y=Math.min(pelvis.y,ankle.y+Math.sqrt(Math.max(.155,((sizes.thigh+sizes.shin)*1.06)**2-horizontal)))
        b.quaternion.copy(q(roll+.084*Math.min(1,lift*7),bearing,0))
        if(landing)b.quaternion.slerp(from.q,landing)
        continue
      }
      let pitch=gait.foot(s,ankle,sizes.ankle)
      if(extend>0){
        const roll=.179*extend
        pitch-=roll
        ankle.y+=Math.sin(roll)*.205
      }
      let heading=gait.bearing(s)
      if(recover)({pitch,heading}=righting.foot(recover,s,ankle,sizes.ankle,pitch,heading))
      if(exit.balance)({pitch,heading}=exit.land(s,ankle,pitch,heading,sizes.ankle))
      if(swim||water.wade)({pitch,heading}=water.leg(s,ankle,pelvis,pitch,heading,sizes.ankle))
      pitch=line.leg(s,ankle,pelvis,pitch)
      if(push.weight)push.clearFoot(s,ankle,heading,pitch,phase,dt)
      ankle.x-=(s<0?.204:.046)*kickoff
      ankle.z+=(s<0?-.09:.093)*kickoff
      if(f.strike)({pitch,heading}=stepBall(f.strike,s,ankle,sizes.ankle,pitch,heading))
      const correction=sole.foot(ground,dt,ankle,s,sizes.ankle,heading,pitch)
      b.quaternion.copy(q(correction.pitch,heading,correction.roll))
      const dx=ankle.x-pelvis.x-.09*s
      const maxY=Math.sqrt(Math.max(.01,((sizes.thigh+sizes.shin)*1.03)**2-dx*dx-(ankle.z-pelvis.z)**2))
      balance.span[s<0?0:1]=maxY
      if(!sole.contact.valid)pelvis.y=Math.min(pelvis.y,ankle.y+maxY)
    }
    balance.solve(ground,dt,pelvis,ankles,soles)
    // One contact phase drives the leg solver and the axial reference.
    // A shuffle still needs the planted feet's crossing angle. Forward
    // running needs the pelvis timing of the run, not an inverted walk.
    // Reading redirects the gaze and holding arm. Both legs and the free
    // arm keep their original stride, even on the first step out of idle.
    const rhythm=natural*walk*(1-low)*(1-line.weight)*(1-carrying)
    const freeStride=rhythm*Math.max(0,-vz)
    // A crossing step needs a sustained heading *and* the measured hip
    // recoil over each support. Keep the mean heading from the foot tracks.
    const hipYaw=boarding?boarding.body():gait.hipYaw
      +(.52*natural+.423*freeStride)*(1-Math.abs(vx))*(reference.hips-gait.hipYaw)
      +.73*rhythm*vx*vx*reference.hips
    const turnIn=aisle?-(f.side??1)*sideTurn(stage):0
    const hipTurn=hipYaw-.142*gait.turn+.74*turnIn+line.hipTurn
    const hips=q(ride?-.06*weight:water.lean*swim*(.64+.25*water.diving)-.218*low-.09*duckStep-.068*guardStep+line.hipPitch,hipTurn,
      gait.hipRoll+.046*gait.rest+rider.hipRoll+.66*rhythm*(reference.hipRoll-gait.hipRoll)+line.hipRoll)
    if(landing)hips.slerp(entry[0].q,landing)
    // Both ankles were sampled against the live surface. Resolve the
    // supporting knee first, then fold the free limb beneath those hips.
    if(rhythm){
      let shift=0
      for(const s of sides){
        const i=s<0?0:1
        shift+=gait.legs[i].support(s,pelvis,hips,ankles[i])
      }
      pelvis.y+=shift*rhythm
      for(const s of sides){
        const i=s<0?0:1
        gait.legs[i].lift(s,pelvis,hips,ankles[i],soles[i],rhythm)
      }
    }
    pose(rig.hip,pelvis,hips)
    // Give a passing knee room when a change of direction brings one
    // ankle in under the opposite hip. Keep both shoe anchors intact.
    const pass=natural*(1-low)*ease((.19-ankles[1].x+ankles[0].x)/.13)
    for(const s of sides){
      const k=sideKey(s),foot=ankles[s<0?0:1],joint=v(.089*s,0,0).applyQuaternion(hips).add(pelvis)
      const base=v().copy(foot)
      // Narrow the knees through both strides of a low dribble. Bringing
      // only the active side in on contact would twitch at every bounce.
      const stance=.146*low*(1-.44*walk-.24*duckStep)*(1-.75*handling.bounce.weight)
      const pole=v(s*(ride?.22-.128*(rolling?1-weight:landing):.092+.044*natural*(1-low)+.34*crouch+.07*charge+stance),0,-1)
      if(f.inBin)pole.x=s*.225
      if(seat?.desk?.post)pole.x+=2.5*kneeOffset(seat.desk.post)*settle
      if(boarding instanceof SideEntry)boarding.knee(s,pole)
      else if(boarding)pole.applyQuaternion(q(0,boarding.knee(s),0))
      else if(ride?.cabin?.yoke)pole.set(s*.028,.917,-.52)
      else if(ride?.cabin?.lowSeat)pole.set(s*.368,.864,-.813)
      else if(gait.steps.active)pole.applyQuaternion(q(0,.58*gait.steps.angle(s),0))
      else if(!seat&&!ride)pole.applyQuaternion(q(0,(.92-.54*low)*gait.bearing(s)*walk,0))
      pole.x+=.157*s*pass
      // A straight run tracks under the hips. Return the knee to the
      // outside of its foot as soon as a turn needs lateral support.
      pole.x-=s*freeStride*(.072+.119*run)*(1-ease(Math.abs(gait.turn)/.72))
      if(swim)water.knee(s,pole)
      if(low){
        // A low stance can put the heel behind the hip. Limit the knee's
        // drop on its true two-link hinge circle, moving outwards instead
        // of shortening the shin or raising a planted foot.
        const axis=v().subVectors(base,joint),length=axis.length()
        if(length>.025&&length<sizes.thigh+sizes.shin){
          axis.divideScalar(length)
          const along=(sizes.thigh**2-sizes.shin**2+length**2)/(2*length)
          const radius=Math.sqrt(Math.max(0,sizes.thigh**2-along**2))
          const up=v(0,1,0).addScaledVector(axis,-axis.y)
          const plane=up.length()
          const hingeHeight=joint.y+axis.y*along
          const minimum=(Math.min(0,base.y-sizes.ankle)+.126-hingeHeight)/Math.max(.0001,radius*plane)
          if(plane>.001&&minimum> -1){
            up.divideScalar(plane)
            const tangent=v().crossVectors(axis,up)
            if(tangent.x*s<0)tangent.negate()
            const h=clamp(minimum,-1,1)
            const projected=v().copy(pole).projectOnPlane(axis).normalize()
            if(projected.dot(up)<h){
              pole.copy(up).multiplyScalar(h).addScaledVector(tangent,Math.sqrt(1-h*h))
            }
          }
        }
      }
      // Carry the hip's rotation through the trouser leg. Keeping the bind
      // frame while the foot turns would twist the fabric around the knee.
      const footTurn=gait.bearing(s)*walk
      const shoe=rig[`foot${k}`].quaternion
      chain(rig[`thigh${k}`],rig[`knee${k}`],rig[`shin${k}`],joint,base,pole,sizes.thigh,sizes.shin,
        undefined,0,.63*gait.hipYaw+.29*footTurn,.24*gait.hipYaw+.68*footTurn,ride||seat||line.freeLeg>.001?shoe:undefined)
      legFrame.trail(rig[`shin${k}`].quaternion,shoe,ride||seat?freeInstep[s<0?0:1]:line.freeLeg)
      rig[`foot${k}`].position.copy(base)
    }

    const landLean=-.158*brace-.12*duck+(seat?-.147*weight-(seat.desk?.228:.366)*shiftUp+.186*roundPost:car?car.lean:boarding?
      -.045-.211*ease(stage/.2)+.034*boarding.settle:ride?
      ((ride.deck?-.095:-.222)-.016*Math.min(6,Math.abs(f.speed))+.009*(f.acceleration??0))*weight-(rolling?.143:ride.deck?.033:.303)*shiftUp
      +rider.lean-.702*bow-(rolling?.027*(1-weight):0):
      walkingLean)
    const baseLean=lowLean(landLean,low)+(water.lean-landLean)*swim-lowFold
    // Swap only the locomotion layer. Reaching, unloading, landing and
    // emerging from water may still be settling beneath the live stride.
    const landReference=lowLean(-.027+trunk.lean,low)
    // The measured jog folds further forward than a full sprint on
    // this shorter rig. Keep the cycle and remove only its extra bias.
    const relaxedJog=clamp(run/.4)*(1-clamp((run-.4)/.6))
    let lean=(baseLean+.089*freeStride*relaxedJog+natural*(referenceLean-landReference)+line.lean-.157*absorption-.46*handling.fold*low-.49*handling.extension)
      *(1-righting.weight)+righting.lean*righting.weight
    // Recline into the bucket and keep both forearms above the sill.
    if(ride?.cabin?.yoke)lean+=(.129+.008*clamp(Math.abs(f.speed))-.048*rider.brace-lean)*ease((stage-.58)/.42)
    lean=basket?basket.lean:push.bend(lean,pelvis)
    const spontaneous=gait.look*(1-active)*(1-swim)*(1-push.weight)
    // Stagger the shoulders when a forward support is well ahead of the
    // primary grip. Follow more of the gaze with the ribcage, keeping
    // the support elbow slightly bent on a turn to the other side.
    const primary=tool?.primarySide==='left'?-1:1
    const split=tool?.left&&!tool.offhand?clamp((tool.right.p[2]-tool.left.p[2]-.11)/.11)*handling.reach:0
    const reachYaw=focus.shoulders*(1-glance)*attention+split*(-.24*primary+clamp(f.looking??0,-.58,.58)*.57)
    const measuredYaw=reference.yaw-vx*gait.trackFacing*(.148*walk*(1-low)+.289*reference.crossing)
      +(focus.motion?0:.055*gait.turn)
    const twist=(boarding?hipYaw+turn*.57*boarding.settle:ride?rider.shoulder+turn*.57+.27*shiftUp*(f.side??1):(trunk.twist+natural*(measuredYaw-trunk.twist))*(1-.76*carrying)
      +handling.yaw+.23*spontaneous+.024*gait.rest+water.yaw)+reachYaw+line.turn+righting.twist*righting.weight+.413*turnIn
    const bank=rhythm*gait.bank,leading=rhythm*reference.lead
    // Counter the loaded hip in the frontal plane without changing
    // the recorded lumbar and chest rotations around the vertical.
    const lateral=car?car.roll:ride?rider.counter+turn*.058+.061*drive-.135*shiftUp*(f.side??1):
      trunk.roll*(1-.58*natural)+.68*reference.roll*natural-.221*freeStride*reference.hipRoll-.038*gait.rest+water.roll+line.roll+bank+.026*leading+righting.roll*righting.weight
    // Share the non-cyclic turn between the pelvis and chest. Preserve the
    // lumbar motion recorded between them, including its own timing.
    const chest=q(lean+openChest+(f.strike?.lean??0),twist*(1-.58*push.weight)+(f.strike?.twist??0),
      lateral*(1-.47*push.weight)+(basket?.tilt??0)+(f.strike?.roll??0)+.115*kickoff)
    const lumbar=reference.lumbarYaw-reference.yaw
      +.52*((hipTurn-reference.hips)-(twist-reachYaw-reference.yaw))
    const lowerSpine=q(lean-foldWaist-.029*hipHinge+rhythm*(reference.lumbarPitch-reference.pitchCycle),
      twist-.68*reachYaw+rhythm*lumbar,lateral+rhythm*(reference.lumbarRoll-.68*reference.roll))
    if(bin&&binSway){
      // The hips stay inside the taper. Most of the counter-rotation and
      // weight transfer belongs above the lip, where the shoulders are free.
      const {back,side}=binSway,tilt=clamp(-bin.pitch,0,.8)
      lowerSpine.copy(q(-.13-.091*tilt+.016*back,0,-.022*side))
      chest.copy(q(.025+.26*tilt+(.133+.12*tilt)*back,.029*side,-.175*side-.16*clamp(bin.roll,-.27,.27)))
    }
    if(landing){
      chest.slerp(entry[1].q,landing)
      lowerSpine.slerp(entry[1].q,landing)
    }
    const spine=v(0,.0037*breath,.002).add(pelvis)
    pose(rig.spine,spine,lowerSpine)
    const thorax=v(0,sizes.thorax,0).applyQuaternion(lowerSpine).add(spine)
    pose(rig.thorax,thorax,chest)
    const torsoPoint=(x:number,y:number,z:number)=>v(x,y-sizes.thorax,z).applyQuaternion(chest).add(thorax)
    const headBias=focus.motion ? .18*(twist-reachYaw)*(1-active) : .12*gait.turn+.18*(twist-reachYaw)
    const headTurn=focus.head*attention+(ride?turn*.46+.114*drive:spontaneous+headBias)
    // Keep gaze on the selected world bearing. The neck follows the
    // captured oscillation at low amplitude and the eyes counter-rotate.
    // A deliberate look, a phone or an aimed action owns the full range.
    const loose=natural*(1-active)*(1-glance)*(1-ease((Math.abs(f.pitch)-.115)/.47))
    const glanceYaw=loose*(.70*reference.headYaw-.18*reference.yaw)
    const nod=loose*(.82*reference.headPitch-.064*walk-.035*low)
    eyeX-=(glanceYaw+(focus.motion?headBias:0))*.81;eyeY-=nod*.82
    const gaze=q(water.gaze(focus.pitch)+rider.gaze+line.gaze+.16*charge+.09*release+nod
        -.159*gait.glanceDown*(1-active)-.14*rain-.054*cushion-.227*handling.attention
        -.41*handling.fold*clamp(1+f.pitch*.57),
      twist+clamp(headTurn+glanceYaw-twist,-1.09,1.09)+.012*Math.sin(t*1.23),
      rider.roll+.011*breath-.032*gait.rest-.106*drive-.032*focus.head+.64*loose*reference.headRoll)
    if(car)gaze.slerp(q(-.63,hipYaw,car.roll*.88),car.bow)
    else if(ride)gaze.slerp(q(-.458,.282*(f.side??1),0),shiftUp*(rolling?.34:1))
    gaze.slerp(q(-.66,.01,0),bow)
    if(recover)gaze.slerp(q(righting.look,-.159*recover.barSide,0),righting.weight)
    if(landing)gaze.slerp(entry[2].q,landing)
    if(bin&&binSway){
      // Undo roll then pitch in bin space, so the eyes track the road.
      // A small nod and bank remain when braking or cornering.
      gaze.copy(q(0,0,-clamp(bin.roll,-.29,.29)))
        .multiply(q(-bin.pitch))
        .multiply(q(-.036+.105*binSway.back+.009*breath,(seat?.yaw??0)*.72,-.09*binSway.side))
    }
    const neck=torsoPoint(0,sizes.neck,.001)
    const cervical=q().slerpQuaternions(chest,gaze,.414)
    // Add only the neck's measured departure from the interpolated
    // thorax/head pose. The actual head and gaze target stay independent.
    if(rhythm){
      const neckMotion=rhythm*(1-active)
      cervical.multiply(q(
        neckMotion*(reference.cervicalPitch-.586*reference.pitchCycle-.414*.82*reference.headPitch),
        neckMotion*(reference.cervicalYaw-.586*reference.yaw-.414*.70*reference.headYaw),
        neckMotion*(reference.cervicalRoll-.586*.68*reference.roll-.414*.64*reference.headRoll)))
    }
    pose(rig.neck,neck,cervical)
    const head=v(0,sizes.head-sizes.neck,-.013).applyQuaternion(cervical).add(neck)
    pose(rig.head,head,gaze)
    if(phone&&handset.attention){
      // A saddle, a low stance or a wide load can displace the display by
      // an entire forearm. Track that target in the actor's local frame,
      // letting the eyes finish the turn rather than craning the neck.
      const at=handset.path(f,pelvis,hips,chest,rig.head)
      const tracking=handset.attention
      const start=q().copy(gaze)
      const sight=v(),look=v()
      // Refine for the displacement of the eyes as the neck turns.
      // All samples depend only on this frame, even while paused.
      for(let i=0;i<3;i++){
        sight.set(0,.079,-.097).applyQuaternion(i===0?chest:gaze).add(head)
        look.subVectors(at,sight)
        const yaw=Math.atan2(-look.x,-look.z)
        const pitch=Math.atan2(look.y,Math.hypot(look.x,look.z))
        const turn=clamp(.88*yaw+.12*twist,twist-1.065,twist+1.065)
        const bend=clamp(.82*pitch+.18*lean,Math.max(-1.16,lean-.85),.46)
        gaze.slerpQuaternions(start,q(bend,turn,-.039*turn),i===2?tracking:1)
        cervical.slerpQuaternions(chest,gaze,.414)
        head.set(0,sizes.head-sizes.neck,-.013).applyQuaternion(cervical).add(neck)
      }
      pose(rig.neck,neck,cervical)
      pose(rig.head,head,gaze)
      sight.set(0,.079,-.097).applyQuaternion(gaze).add(head)
      look.subVectors(at,sight).applyQuaternion(q().copy(gaze).invert())
      eyeX+=tracking*(clamp(Math.atan2(-look.x,-look.z),-.26,.26)-eyeX)
      eyeY+=tracking*(clamp(Math.atan2(look.y,Math.hypot(look.x,look.z)),-.208,.16)-eyeY)
    }
    setEyes(eyeX,eyeY,focus.blink+(1-focus.blink)*squint)
    const helmet=v().copy(head),hatQ=q().copy(gaze)
    if(ride?.hat&&gear<1){
      // Lift out in front, clear the forehead, then settle onto the hair.
      // At u=0 this is the exact stowed transform, also on a pitched road.
      const u=ease((gear-.238)/.542)
      const saddle=v(...ride.hat.p)
      const up=ease(u/.802),toward=ease((u-.28)/.72)
      helmet.copy(saddle)
      helmet.z+=(Math.max(saddle.z,-.395)-saddle.z)*ease(u/.49)
      helmet.z+=(head.z-helmet.z)*toward
      helmet.x+=(head.x-helmet.x)*u
      helmet.y+=(head.y+.183-helmet.y)*up-.183*ease((u-.78)/.22)
      hatQ.fromArray(ride.hat.q).slerp(gaze,ease(u/.8))
    }
    pose(rig.helmet,helmet,hatQ)
    rig.helmet.visible=!!ride&&!ride.cabin
    rig.helmet.userData.inHand=gear<.558
    foldStrap(1-ease((gear-.257)/.204))

    setPocket(handset.opening)
    if(phone)handset.path(f,pelvis,hips,chest,rig.head)
    const restingCurl=.052+(.061*natural+(grasp?-.036:.078)*low)*(1-run)+.48*run*walk+.087*rain+.154*air-.168*handling.open
      +freeStride*(.085+.157*ease(run/.4)-.118*run)
    let leftLoad=0,rightLoad=0
    const handoff=tool?.handoff&&!tool.offhand&&!tool.left&&!tool.reload
    for(const s of sides){
      const k=sideKey(s),handIndex=s<0?0:1,slide=protraction[handIndex]
      const other=s!==primary?tool?.offhand:undefined
      const socketFit=other?.socket??(handoff||s===primary?tool?.right:tool?.left),socketHand=toolHands[handIndex]
      const upper=rig[`arm${k}`],lower=rig[`sleeve${k}`],hand=rig[`hand${k}`]
      const shoulder=torsoPoint(sizes.shoulder*s,sizes.spine+.042*lift+.014*handling.push+.018*rain+.012*gait.lift-.006*gait.rest*s,
        sizes.shoulderZ-.028*lift-.024*handling.push-.023*carrying-(ride?.023*(rolling?weight:1):0))
      // Let the scapula follow a moving humerus. Aim and contact stay
      // downstream, so neither a handlebar nor the phone drifts at rest.
      const glide=natural*reference.shoulder(s)
      shoulder.z+=.019*glide+.0016*natural*breath
      // The shoulder blade follows an arm beyond the side seam.
      shoulder.z-=s*freeStride*(.011+.009*run)*Math.cos(phase*TAU+.182*run)
      shoulder.y+=natural*(.0028*breath-.0051)+.0074*glide*glide+.0088*s*leading
      if(!grasp){
        slide.multiplyScalar(ride||seat?0:Math.exp(-dt*15))
        shoulder.add(slide)
      }
      const cycle=Math.cos(TAU*(phase+(s===1?.5:0)))
      const sw=-s*trunk.swing
      const lead=s*gait.lead
      const armSwing=sw*(1-brace)+.072+trunk.reach+(.936*lead-.104)*gait.lift
        +.378*brace*s*exit.side*exit.direction
        -.27*cushion+.18*(gait.steps.active?s*gait.steps.sway:cycle*pivot)-.092*gait.rest*s-.08*rain
      const lowerAngle=armSwing-.23-trunk.elbow-.224*Math.max(0,-sw)-air*(.593-.238*lead)-.249*rain-.369*brace
      const wrist=v(s*(.055+trunk.spread+air*.089+.011*breath+.087*brace)+trunk.counter,
        -.974*sizes.arm*Math.cos(armSwing)-.97*sizes.sleeve*Math.cos(lowerAngle),
        .974*sizes.arm*Math.sin(armSwing)+.97*sizes.sleeve*Math.sin(lowerAngle)).add(shoulder)
      let gripWeight=0,skew=0,rimContact=0,unhook:Vector3|undefined
      let aim=v(0,-Math.cos(lowerAngle),Math.sin(lowerAngle)).normalize()
      const relaxed=Math.atan2(shoulder.z-wrist.z,shoulder.y-wrist.y)
      let right=v(1,0,0),pole=v(s*.35,-Math.sin(relaxed),Math.cos(relaxed))
      const armFrame=reachYaw+trunk.twist*.72
      if(!seat&&(!ride||rolling)&&!grasp&&!release&&armFrame){
        // A relaxed arm hangs from the turned shoulder. Keep the wrist
        // and elbow pole in that frame so the upper arm clears the ribs.
        const rotate=q(0,armFrame,0)
        wrist.sub(shoulder).applyQuaternion(rotate).add(shoulder)
        pole.applyQuaternion(rotate)
        right.applyQuaternion(rotate)
        aim.applyQuaternion(rotate)
      }
      if(water.arms&&!ride&&!seat&&!grasp)water.hand(s,shoulder,wrist,aim,right,pole)
      // A one-handed grip leaves the other arm free to balance above
      // the thigh. A handoff starts and ends at that same relaxed pose.
      const spare=tool&&tool.kind!=='racket'&&(!socketFit||handoff)?low:0
      const freeArm=grasp?spare:natural
      if(freeArm&&!ride&&!seat&&!release){
        // Retarget the captured headings to this body's actual bone lengths,
        // then pass the elbow plane to the same solver used by held objects.
        const humerus=v(),forearm=v()
        reference.arm(s,gait,humerus,forearm,!grasp)
        // A relaxed arm swings towards the outside of a bend as the
        // supporting shoulder leans in. Keep the elbow plane with it.
        const frame=q(0,twist-.18*reachYaw,.79*bank)
        const palmAxis=reference.palm(s,forearm,v()).applyQuaternion(frame)
        const pronate=.24*s*(1-run)*(.88-.53*low)
        const radial=v(1-.174*low,s*low*(.315+.086*walk),pronate).applyQuaternion(frame)
        if(low){
          palmAxis.y-=low*(.156-.031*walk)
          palmAxis.normalize()
        }
        humerus.applyQuaternion(frame)
        forearm.applyQuaternion(frame)
        const goal=v().copy(shoulder).addScaledVector(humerus,sizes.arm).addScaledVector(forearm,sizes.sleeve)
        // The cuff takes over gradually from the upper thigh as the
        // knees separate. Complementary weights avoid a gap mid-squat.
        const sideLane=low*ease((low-.19)/.48)
        // A bent, empty hand turns in at the hem. Clear the puffed
        // jacket as the wrist rises, then release for the low swing.
        const waist=grasp?0:natural*walk*(1-low)*ease((goal.y-pelvis.y+.095)/.125)
        const shell=calibrated&&custom?.016+.024*waist:0
        if(low<1){
          // Share clearance from the passing thigh between the upper arm,
          // forearm and relaxed wrist. Their lengths remain unchanged.
          const away=v(s,0,0).applyQuaternion(q(0,.58*twist+.42*hipYaw,0))
          for(let i=0;i<2;i++){
            const d=(1-(shell&&!grasp?sideLane:low))*palms.distance(s,goal,pointAt(palmAxis,radial),restingCurl,away,
              rig[`thigh${k}`].position,rig[`knee${k}`].position,pelvis,thorax,shell)
            if(d<=.0001)break
            humerus.addScaledVector(away,.65*d).normalize()
            forearm.addScaledVector(away,2.12*d).normalize()
            palmAxis.addScaledVector(away,2.42*d).normalize()
            goal.copy(shoulder).addScaledVector(humerus,sizes.arm).addScaledVector(forearm,sizes.sleeve)
          }
        }
        const guide=v().subVectors(humerus,forearm).normalize()
        if(low){
          // The deep squat puts the leading knee above the shallower
          // captured gait. Roll that forearm up as the knee approaches.
          const knee=rig[`knee${k}`].position
          const gap=Math.hypot(knee.x-goal.x,knee.z-goal.z)
          if(!grasp){
            // Offer a lane outside the moving thigh rather than always
            // pulling both wrists upwards into a two-handed grip.
            const outside=Math.max(0,.15-s*(goal.x-knee.x),.105-s*(goal.x-shoulder.x))
            // Relax the free hands at different heights. Leave the longer
            // counter-swing intact once the weight is moving foot to foot.
            const easy=room*sideLane*(1-.8*walk)
            goal.x+=s*(outside*sideLane-.046*easy)
            goal.y-=easy*(.058+.018*s)
            goal.z+=easy*(.011-.019*s)
            palmAxis.y-=easy*(.15+.057*s)
            palmAxis.normalize()
            // Keep the elbows over the moving knee lane as the hips shift.
            const lane=rig.kneeL.position.x+rig.kneeR.position.x-2*pelvis.x
            guide.x+=(lane-2.5*pelvis.x-s*(.13+.16*Math.abs(gait.vx)))*sideLane
            palmAxis.x+=s*(.105+1.22*Math.max(0,s*(rig[`foot${k}`].position.x-knee.x)))*sideLane
          }else if(guard){
            // On a retreating diagonal the spare elbow and rising knee
            // share a lane. Roll out before the forearm reaches the leg.
            const separation=Math.hypot(shoulder.z-knee.z,shoulder.y-sizes.arm-knee.y)
            const clear=guard*ease((.202-separation)/.133)
            guide.x+=s*.366*clear
            goal.x+=s*.036*clear
          }
          goal.y+=low*(grasp?1:.11)*ease((.343-gap)/.191)*Math.max(0,knee.y+.121+.027*walk-goal.y)
        }
        wrist.lerp(goal,freeArm)
        pole.lerp(guide,freeArm)
        aim.lerp(palmAxis,freeArm).normalize()
        right.lerp(radial,freeArm).normalize()
      }
      if(ride&&f.passengerHands==='waist'){
        // Cup the driver's side seams with open fingers and thumbs up.
        // Contact is measured at the pads of the palm and fingers.
        aim.set(-s*.074,-.06,-1).normalize()
        right.set(1,s*.18,0)
        wrist.set(...(s<0?ride.leftGrip:ride.rightGrip)).addScaledVector(aim,-.075)
        wrist.x+=s*.053
        pole.set(s*.35,-1,.55)
      }else if(ride){
        const grip=s<0?ride.leftGrip:ride.rightGrip
        const near=s===f.side
        const post=boarding?.hand(s,shoulder,wrist,aim,right,pole)??0
        // On a cross-cabin entry the hand nearest the wheel takes it
        // first. The far hand waits until its own shoulder has followed.
        const acrossCabin=car&&car.width>.5
        const reachAt=acrossCabin?(near?.675:.766):(near?.69:.584)+.063*(boarding?.width??0)
        const travel=ride.cabin?ease((stage-reachAt)/.227):rolling?1-ease((exit.progress-(near?.287:.046))/(near?.422:.459)):
          ease((stage-(near?.201:.01))/(near?.338:.241))
        const reach=ride.cabin?.rim?ease(travel/.789):travel
        gripWeight=reach+.83*post*(1-reach)
        const across=v(...ride.rightGrip).sub(v(...ride.leftGrip)).normalize()
        if(across.lengthSq()<.5||Math.abs(across.y)>.99)across.set(Math.cos(turn),0,-Math.sin(turn))
        // Transport the complete fork plane. A pitched steering tube
        // also tilts both levers out of the horizontal during a turn.
        const front=v(0,0,-1).applyQuaternion(q().setFromUnitVectors(v(1,0,0),across))
        const up=v().crossVectors(across,front)
        const bar=ride.bar
        const girth=clamp(((bar?.radius??.019)-.019)/.003)
        const out=v().copy(across).multiplyScalar(s).addScaledVector(front,-(bar?.sweep??0))
          .addScaledVector(up,bar?.rise??0).normalize()
        const forward=v().copy(front).addScaledVector(across,s*(bar?.sweep??0)).normalize()
        const normal=v().crossVectors(out,forward).multiplyScalar(s)
        const handle=v().copy(forward).addScaledVector(normal,-.22+.076*girth).normalize()
        const dorsal=v().copy(normal).addScaledVector(out,.124+.045*girth).multiplyScalar(s)
        dorsal.addScaledVector(handle,-dorsal.dot(handle)).normalize()
        // A swept grip runs diagonally across the inside palm in a turn.
        // Transport the wrist around the contact, keeping the two rows
        // of fingertips normal to the rubber rather than folding the wrist.
        const tuck=clamp(s*forward.x)
        if(bar){
          const x=clamp((tuck-.14)/.89)
          skew=(.22+.67*x)*x
          handle.applyAxisAngle(dorsal,skew)
        }
        const target=v(...grip)
        if(!near&&transfer&&!rolling&&!boarding){
          // Support the first step with the inside hand at the near bar,
          // passing it over to the outer hand before crossing the stem.
          const cross=ease((stage-.49)/.34)
          gripWeight*=1-.78*Math.sin(cross*Math.PI)
          target.lerp(v(...(s<0?ride.rightGrip:ride.leftGrip)),1-cross)
          target.y+=.122*Math.sin(cross*Math.PI)
          target.z+=.068*Math.sin(cross*Math.PI)
        }
        const rim=ride.cabin?.rim
        if(rim){
          rimContact=reach
          const hold=rimWrist(rim,s,target,handle,dorsal,1-ease((travel-.789)/.211))
          if(reach)skew=hold.skew
          if(hold.release>0)unhook=v().copy(rim.normal).multiplyScalar(.044*ease(hold.release/.238)*reach)
          gripWeight*=1-.728*hold.release*reach
        }else{
          target.addScaledVector(handle,-.071)
          if(bar){
            target.addScaledVector(up,bar.y).addScaledVector(front,-bar.z)
              .addScaledVector(normal,bar.radius+.0084).addScaledVector(forward,.0038+.0012*girth)
          }else target.y+=.039
        }
        wrist.lerp(target,reach)
        wrist.y+=.096*Math.sin(reach*Math.PI)
        if(car)car.reach(wrist,reach)
        if(near&&!boarding){
          wrist.x+=s*.099*Math.sin(reach*Math.PI)
          wrist.z-=.14*Math.sin(reach*Math.PI)
        }
        aim.lerp(handle,reach).normalize()
        right.lerp(dorsal,reach)
        const open=near&&!rolling&&!boarding?ease((stage-.16)/.162)*(1-ease((stage-.633)/.245)):0
        pole.lerp(ride.cabin?.yoke?v(.156*s,-1,.21):rim?v(.487*s,-1,.357):v(((ride.deck?.81:.43)-1.03*tuck+.94*open)*s,-1+.4*open,.55-1.65*open),rolling||boarding?reach:1)
        if(holding>0){
          const rising=ease((gear-.306)/.271)
          const gripAxis=v(0,-.085+.94*rising,-1+.5*rising).normalize()
          const rim=v(s*.131,.086,-.012).add(helmet)
          wrist.lerp(rim.addScaledVector(gripAxis,-.073),holding)
          wrist.x+=s*Math.sin(Math.PI*holding)*.127
          wrist.z-=Math.sin(Math.PI*holding)*.123*ease((gear-.701)/.139)
          aim.lerp(gripAxis,holding).normalize()
          right.lerp(v(0,s,0),holding)
          pole=v(s*.89,-1,.62-.47*rising)
        }
      }else if(seat?.desk){
        // Raise the hands before passing the backs, then lower the palms
        // onto the desktop. A thigh target would intersect the desk edge.
        const table=seat.desk
        const stagger=s===f.side?.064:0
        const lay=ease(stage/.146)
        const reach=table.brace||table.post?ease((stage-.43-stagger)/.498):ease((stage-.47)/.52)
        // A chair pulled away from the desk still needs the raised hands
        // in the gap. Lower them onto the lap if the edge is out of reach.
        const far=ease((table.reach-(table.brace?.565:.482))/.073)
        const goal=v(s*.173,table.height+.068,-Math.min(.439,table.reach))
        if(far)goal.lerp(v(s*.124,pelvis.y+.116,-.25),far)
        const touch=v(s*.167,pelvis.y+.178,-.246).lerp(goal,reach)
        if(table.brace||table.post){
          const rest=ease((stage-.726-stagger)/.208)
          const clearance=table.height+.137-.077*rest-.18*far*reach
          touch.y=Math.max(touch.y-.009*reach,clearance)
          touch.x-=.022*s*(1-reach)
        }
        wrist.lerp(touch,lay)
        aim.lerp(v(-s*.233,-.045-.103*reach,-1),lay).normalize()
        right.lerp(v(.034,s,-.118),lay)
        pole=v(.448*s,-1,.42)
      }else if(basket){
        basket.hand(s,wrist,aim,right,pole,pelvis,rig[`knee${k}`].position)
      }else if(bin){
        // Brace on the front crossbar between its two rope bindings.
        // Curl the four fingers over the tube while the thumb stays
        // behind it, clear of the narrow space above the front lip.
        const rise=Math.sin(.6),reach=Math.cos(.6)
        aim.set(-s*.22,rise,-reach).normalize()
        right.set(-.25,s*reach,s*rise)
        wrist.set(s*.101,binHandle.y+binFloorDepth-.001+.004*frameFit,binHandle.z+.086-.008*frameFit)
        gripWeight=.76-.01*frameFit
        unhook=v(0,0,.012+.009*frameFit)
        // Pivot the shoulder around a tucked elbow. This keeps the wrist
        // in line with the forearm while the chest pitches and banks.
        shoulder.x=s*clamp(s*shoulder.x,.184,.197)
        const trim=forearmTrim*frameFit,span=sizes.sleeve-trim
        const dx=s*.21-wrist.x,dz=-.038-wrist.z
        const elbow=v(dx,-Math.sqrt(Math.max(0,span*span-dx*dx-dz*dz)),dz).add(wrist)
        const arm=v().subVectors(shoulder,elbow).normalize()
        shoulder.copy(elbow).addScaledVector(arm,sizes.arm)
        // The IK solver uses the base lengths. Undo the frame's wrist
        // inset here so the final fit lands on the bar at natural scale.
        wrist.lerp(elbow,-trim/span)
        pole.subVectors(elbow,shoulder)
      }else if(seat&&f.passengerHands==='lap'){
        // In low cabins the knees sit well above the hips. Rest the hands
        // along each solved thigh, even when looking out a side window.
        const hip=rig[`thigh${k}`].position,knee=rig[`knee${k}`].position
        aim.subVectors(knee,hip).normalize()
        right.set(0,-aim.z,aim.y).normalize()
        wrist.copy(hip).lerp(knee,.67).addScaledVector(right,lapHeight)
        wrist.x+=s*.021
        aim.x-=s*.245;aim.y-=.062;aim.normalize()
        right.multiplyScalar(s);right.x+=.13
        pole.set(s*.065,-1,.49)
      }else if(seat){
        // Reach for each thigh as the hips fold. Keep the palms supported
        // after sitting and press against the same surfaces when standing.
        const knee=rig[`knee${k}`].position
        const rest=v().copy(pelvis).add(v(.089*s,0,0)).lerp(knee,.563)
        const lay=ease((stage-.18)/.655)
        rest.y+=.131
        rest.x+=s*.021
        wrist.lerp(rest,lay)
        aim.lerp(v(-s*.134,-.132,-1),lay).normalize()
        right.lerp(v(.034,s,-.128),lay)
        pole=v(.63*s,-1,.49)
        if(s>0&&seat.grip){
          // Reach just past the thigh before the prop leaves the bench.
          // Release at the same hand contact when sitting back down.
          const t=seat.sip??0,reach=seat.grip,lift=seat.water??0
          const target=v(.352,seat.height+.112,seat.water===undefined?-.176:.038)
          target.lerp(v(.211,.765,-.371),lift)
          target.y+=.095*Math.sin(lift*Math.PI)
          target.lerp(v(head.x+.069,head.y-.032,head.z-.224),t)
          target.y+=.077*Math.sin(t*Math.PI)
          wrist.lerp(target,reach)
          aim.lerp(v(-.58,.04,-.81),reach).normalize()
          right.lerp(v(.04,1,-.04).lerp(v(.18,.37,-.92),t),reach).normalize()
          pole=v(.56,-.8,.24)
        }
      }else if(grasp&&!tool){
        const half=f.held?.halfWidth??.122
        if(round){
          // Tangent plane through each palm. Follow the actual body transform
          // rather than the spring target, including glancing a wall.
          right=v(1,-s*.18*(1-lift),s*(.13+(s<0?.16:.5)*lift)).normalize()
          aim=v(0,.075+lift*1.14,-1+lift*.52).projectOnPlane(right).normalize()
          const support=handling.supporting*(1-lift)
          if(support>.001){
            // Wrap the hand frame around the actual sphere. The forearm
            // crosses the body when the player looks past a shoulder.
            const cup=handling.cup
            const turn=clamp(Math.atan2(-grasp[0],-grasp[2])*1.21+s*(.251*cup+.513*low),-.983,.983)
            const sn=Math.sin(turn),c=Math.cos(turn)
            aim.lerp(v(-sn,-.588+.451*cup+low*(.81-.422*cup),-c),support).normalize()
            right.lerp(v(c,s*(.23+.68*cup),-sn),support).projectOnPlane(aim).normalize()
          }
          if(low){
            // Rotate the full contact frame about the ball, preserving
            // fingertip tangency as the far forearm crosses the body.
            const waist=ease((grasp[1]-.29)/.18)*(1-ease((grasp[1]-.78)/.22))
            const wrap=low*(1-support)*(1-handling.bounce.weight)*waist
            const across=clamp(-s*grasp[0]/.17)
            const rotate=q(-.282*wrap,s*(.134+.452*across)*wrap,0)
            right.applyQuaternion(rotate)
            aim.applyQuaternion(rotate)
          }
          wrist.set(...grasp)
          handling.bounce.palm(s,wrist,aim,right)
          wrist.addScaledVector(right,s*(half+palm))
            .addScaledVector(aim,-.096)
            .addScaledVector(v().crossVectors(aim,right),pad)
          handling.restPalm(f,shoulder,wrist,aim,right)
        }else if(takeaway){
          const yaw=takeaway.turn??0,depth=takeaway.halfDepth??half
          const c=Math.cos(yaw),sn=Math.sin(yaw)
          const u=v(c,0,-sn),normal=v(sn,0,c)
          // Grip the real paper, inside the physics box. Slide from the
          // pleated side to the broad panel around the same corner. Both
          // thumbs and finger pads stay on the outside during a turn.
          const phi=Math.atan2(Math.abs(sn),Math.abs(c))
          u.multiplyScalar(c<0?-1:1)
          normal.multiplyScalar(sn<0?-1:1)
          const edge=ease((phi-.39)/(Math.PI/2-.78))
          right=u.clone().lerp(normal,edge).normalize()
          const facing=v(-right.z,0,right.x)
          const corner=u.multiplyScalar(half*97/98).addScaledVector(normal,depth*65/70)
          const slide=4*edge*(1-edge)*corner.dot(facing)
          aim=v(right.z,-.59,-right.x).normalize()
          wrist.set(...grasp).addScaledVector(right,s*(corner.dot(right)+.0438+.0016*edge))
            .addScaledVector(facing,.116+s*slide)
          wrist.y+=.039
        }else{
          // Work in the held object's own horizontal axes. Boxes fit between
          // palms, wide props rest against the closest edge of the upper face.
          const yaw=f.held?.turn??0,depth=f.held?.halfDepth??half
          const h=f.held?.halfHeight??half,c=Math.cos(yaw),sn=Math.sin(yaw)
          const u=v(c,0,-sn),normal=v(sn,0,c)
          const width=Math.max(half,depth)
          const broad=handling.broad
          // Closest point on an oriented rectangle. Specifying a probe outside
          // each side keeps the contact continuous across 45 and 90 degrees.
          // A long edge can briefly sweep behind the shoulder while the
          // spring turns it. Slide along the top, never fold the elbow
          // under that edge to chase its closest point to the ribcage.
          const probe=Math.min(-.433,shoulder.z-.297)
          const offset=broad?v(.22*s-grasp[0],0,probe-grasp[2]):v((width+.215)*s,0,width-.043)
          const tx=broad?edgeContact(offset.dot(u),half):clamp(offset.dot(u),-half,half)
          const tz=broad?edgeContact(offset.dot(normal),depth):clamp(offset.dot(normal),-depth,depth)
          const corner=v().addScaledVector(u,tx).addScaledVector(normal,tz)
          if(broad)offset.z=-.12-grasp[2]
          const outward=offset.sub(corner).normalize()
          if(!broad){
            right=outward.multiplyScalar(s)
            aim=v(0,.018+.378*Math.abs(right.z),-1).projectOnPlane(right).normalize()
            wrist.set(...grasp).add(corner).addScaledVector(right,.038*s).addScaledVector(aim,-.083)
            wrist.y+=.09*Math.abs(right.z)
          }else{
            right=v(0,s,0)
            aim=v(-s*.16,-.088,-1).addScaledVector(outward,-.68).normalize()
            wrist.set(...grasp).add(corner).addScaledVector(aim,-.091)
            wrist.y+=h+.034
          }
        }
        // The clavicle travels a few centimetres before the arm reaches
        // full extension. A fixed shoulder leaves daylight under low grips.
        pole=takeaway?v(.42*s,-1,1.05-1.4*lift):v(.68*s,-1,.66-1.4*lift)
        handling.bounce.free(s,shoulder,wrist,aim,right,pole)
        const reach=v().subVectors(wrist,shoulder)
        const stretch=reach.length()-(sizes.arm+sizes.sleeve)*1.016
        slide.lerp(reach.normalize().multiplyScalar(.052*ease(stretch/.09)*handling.reach),
          last===undefined?1:1-Math.exp(-dt*25))
        shoulder.add(slide)
        if(s<0&&round&&water.freeArm>.001)water.hand(s,shoulder,wrist,aim,right,pole,water.freeArm)
      }else if(opening){
        // Open around a falling load. A low pass pushes forward from the
        // actual grasp, and never winds up as an overhead throw.
        const u=handling.recovery,fan=handling.open
        wrist.lerp(start[handIndex],1-u)
        wrist.x+=s*(.054+.015*handling.load)*fan
        wrist.y+=(.043+.013*handling.load)*handling.push-.025*fan
        wrist.z+=.052*fan-.136*handling.push
      }else if(release>.001){
        const progress=1-release
        // Lower the hand along an arc. A straight lerp from overhead passes
        // through the shoulder, folding the elbow back on itself mid-throw.
        const down=ease((progress-(s<0?.04:.17))/(s<0?.96:.83))
        const angle=(1-down)*(1.492+.952*overhead)+down*relaxed
        const rest=v().subVectors(wrist,shoulder)
        const length=.553*(1-down)+Math.hypot(rest.y,rest.z)*down-.079*Math.sin(Math.PI*down)
        const dx=(s*launchWidth-shoulder.x)*(1-down)+rest.x*down
        wrist.copy(shoulder).add(v(dx,-length*Math.cos(angle),-length*Math.sin(angle)))
        // The guide hand relaxes first. Only the dominant wrist snaps.
        const snap=s>0?overhead*Math.exp(-((progress-.26)**2)/.017):0
        const fingers=angle-.126-.92*snap+.35*Math.sin(Math.PI*down)
        aim.lerp(v(0,-Math.cos(fingers),-Math.sin(fingers)),1-down).normalize()
        pole=v(.35*s,-Math.sin(angle),Math.cos(angle))
      }
      if(socketFit&&tool){
        if(handoff)passing.remember(wrist,pointAt(aim,right),pole)
        socketHand.solve(other??tool,socketFit,s,dt,shoulder,lower.position,wrist,aim,right,pole,
          other||handoff?s<0:primary<0)
      }else{
        socketHand.reset()
        if(f.badminton&&(action==='free'||tool))badmintonArm(f.badminton,s,shoulder,wrist,aim,right,pole)
      }
      if(s>0&&f.callForPass&&f.callForPass<.79&&!tool&&!ride&&!seat){
        const t=f.callForPass,u=ease(t/.19)*ease((.79-t)/.24)
        // Bend out from the elbow before the wrist clears the shoulder.
        // Keep the hand out of the head for all supported arm lengths.
        const reach=sizes.arm+sizes.sleeve
        wrist.lerp(shoulder.clone().add(v(.52+.06*Math.sin(t*16),.84,-.19).multiplyScalar(reach)),u)
        aim.lerp(v(.1,1,-.24),u).normalize()
        pole.lerp(v(.96,-.35,.15),u)
      }
      if(f.strike)counterArm(f.strike,s,wrist)
      if(push.weight)gripWeight=push.arm(s,shoulder,wrist,aim,right,pole)
      const lifting=recover?righting.hand(recover,s,shoulder,wrist,aim,right,pole):0
      const heldLight=clamp((s>0?f.propGrip?.right:f.propGrip?.left)??0)
      if(heldLight&&action==='free'&&f.propGrip?.clearance){
        // Distribute lateral clearance across elbow and wrist. The hoop
        // swings alongside the knee without freezing the walking arm.
        const gap=s*heldLight*clamp(f.propGrip.clearance,0,.16)
        wrist.x+=gap*.33
        aim.x+=gap*1.52
      }
      const handPose=pointAt(aim,right)
      // The shot solver targets the handle centre. Move only the wrist
      // outward so the strings still meet the cork on the contact frame.
      if(s>0&&f.badminton&&!f.badminton.tool&&action==='free')
        wrist.sub(palmOffset(racketGripRadius,1,'wrap',v()).add(v(0,racketPalm,0)).applyQuaternion(handPose))
      if(handoff)passing.follow(tool,s,wrist,handPose,pole,pointAt)
      const refill=tool?.reload&&s!==primary?supply.follow(tool,s,wrist,handPose,pole,pointAt):0
      const blendHand=receiving?handling.reach:opening?handling.recovery:ease(fade)
      if(blendHand<1){
        // Clamp the goal *before* blending. Otherwise a prop still several
        // metres away reaches full extension halfway through a small reach.
        if(receiving){
          const direction=v().subVectors(wrist,shoulder)
          const limit=(sizes.arm+sizes.sleeve)*1.08
          const distance=direction.length(),excess=distance-limit
          const reach=limit+.5*(excess-Math.hypot(excess,.212*Math.sqrt(1-blendHand)))
          if(distance>.001)wrist.copy(shoulder).addScaledVector(direction,Math.max(0,reach)/distance)
        }
        if(!opening)wrist.lerp(start[handIndex],1-blendHand)
        if(receiving){
          const spread=Math.sin(Math.PI*blendHand)
          if(f.acquisition?.from==='person'){
            wrist.x+=s*.062*spread
            wrist.y-=.064*spread
            wrist.z+=.048*spread
          }else if(handling.broad)wrist.y+=.113*spread
          else if(handling.overhand&&f.pickup!==undefined){
            const high=clamp((grasp![1]-.34)/.384)
            wrist.y+=spread*high*(.154+.184*low)
            wrist.z+=spread*high*.081
            wrist.x+=s*.052*spread
          }
          else wrist.x+=s*(takeaway?.057:.043)*spread
        }
        handPose.slerp(startPose[handIndex],1-blendHand)
        if(receiving||opening)pole.lerp(v().subVectors(armOrigin[handIndex],shoulder).normalize(),1-blendHand)
      }
      if(grasp&&last!==undefined&&!(phone&&s<0)&&(!socketFit||receiving)){
        // A box's closest face changes at a corner. Turn the palm through
        // that change over several frames instead of snapping the wrist.
        const angle=handPose.angleTo(hand.quaternion)
        if(angle>dt*18)handPose.slerp(hand.quaternion,1-dt*18/angle)
        if(round&&f.dribble?.side===s&&f.dribble.phase<.06&&!receiving){
          // During a crossover the wrist may have reached the ball before
          // the fingers have finished turning. Keep the actual palm plane
          // tangent instead of driving the thumb through the cover.
          const contact=v(s*(f.held!.halfWidth+palm),.096,pad).applyQuaternion(handPose).add(v(...grasp))
          wrist.lerp(contact,1-ease((wrist.distanceTo(contact)-.05)/.066))
        }
      }
      if(landing)pole.lerp(v().subVectors(entry[s<0?5:6].p,shoulder).normalize(),landing)
      // The bars stay in the hands on a descent. Glide each shoulder blade
      // toward its own grip before the elbow approaches full extension.
      if((ride||push.weight)&&gripWeight>.01||socketFit||lifting||refill){
        const reach=v().subVectors(wrist,shoulder)
        const length=reach.length(),excess=length-(sizes.arm+sizes.sleeve)*.959
        const glide=Math.min(.055,(excess+Math.hypot(excess,.014))*.5)
        const load=socketFit?handling.reach*(handoff?passing.reach:1):refill||lifting||gripWeight
        if(length>.01)shoulder.addScaledVector(reach,glide*load/length)
      }
      const cast=line.arm(s,shoulder,wrist,pole,sizes.arm+sizes.sleeve,head)
      const device=phone&&s<0
      if(device)handset.arm(f,shoulder,wrist,pole,handPose)
      const pointing=phone&&s>0&&f.handsetTap?tap.reach(f,handset.reading,shoulder,wrist,pole,handPose,sizes.arm+sizes.sleeve):0
      if(low&&grasp&&!device&&!f.badminton){
        const free=spare*(1-(handoff?passing.reach:refill))
        const space=low*low*(1-.91*lift)*(1-.78*release)*(1-free)
        pole.lerp(v(s*.958,.171,.458),space)
      }
      // When pointing down, bring the elbow up behind the wrist.
      if(split&&s===primary)pole.y+=split*1.12*clamp(-aim.y)
      const guide=bend[handIndex]
      if(!(grasp||release||opening||rolling||exit.balance||cast||f.flight||water.arms>.01||car||lifting))guide.set(0,0,0)
      chain(upper,rig[`elbow${k}`],lower,shoulder,wrist,pole,sizes.arm,sizes.sleeve,guide,dt,cast?.yaw,cast?.yaw)
      if(cast){
        // The reel is secured to the lower arm. Match palm roll to that
        // solved frame, leaving just a small, independent wrist flick.
        const grip=q().copy(lower.quaternion).multiply(q(cast.bend,cast.twist,cast.tilt))
        handPose.slerp(grip,cast.influence)
      }
      const approachingRail=push.weight&&gripWeight<1?1-ease(gripWeight):0
      if(car&&rimContact<1||cast||approachingRail){
        // The elbow changes direction as the other foot crosses the
        // sill. Follow that solved forearm until the fingers take load.
        const palmAxis=v(0,-1,0).applyQuaternion(handPose)
        const axis=v().subVectors(wrist,lower.position).normalize()
        const bend=axis.angleTo(palmAxis)
        if(bend>.476){
          const soft=.476+.161*Math.tanh((bend-.476)/.161)
          handPose.premultiply(q().slerp(q().setFromUnitVectors(palmAxis,axis),
            (1-soft/bend)*(cast?.influence??(approachingRail||1-ease((rimContact-.58)/.42)))))
        }
      }
      if(device)handset.attach(wrist,pelvis,lower.position,handPose)
      const socket=rig[`shoulder${k}`]
      socket.position.copy(shoulder)
      socket.quaternion.slerpQuaternions(chest,upper.quaternion,.5)
      if(cast){
        // A raised humerus can pass through the antipode of the chest
        // rotation. Guide the collar up and out through the armpit instead
        // of letting an ambiguous quaternion midpoint invert the seam.
        const local=v(0,-1,0).applyQuaternion(upper.quaternion).applyQuaternion(q().copy(chest).invert())
        const lift=ease((local.y+.93)/1.9)
        const roll=q(-.43*local.z+.218*lift,.082*s*local.z,.37*local.x+.62*s*lift)
        socket.quaternion.slerp(q().copy(chest).multiply(roll),cast.influence)
      }
      // Let the distal forearm take most of a palm turn. A rigid elbow-to-
      // wrist twist makes the lower arm collapse at high pronation angles.
      const forearm=rig[`wrist${k}`]
      const axis=v(0,-1,0).applyQuaternion(lower.quaternion)
      const rotated=pointAt(axis,v(1,0,0).applyQuaternion(handPose))
      forearm.position.copy(wrist)
      if(push.weight){
        // Pronation starts at the elbow. Share the roll over the sleeve,
        // wrist and knuckles so a narrow bar doesn't pinch the forearm.
        lower.quaternion.slerp(rotated,.29*push.weight)
      }
      forearm.quaternion.slerpQuaternions(lower.quaternion,rotated,.74)
      forearm.scale.copy(lower.scale)
      pose(hand,wrist,handPose)
      let curl=f.badminton&&(action==='free'||f.badminton.tool)?(s>0?.87*handling.reach:.19):ride?.052+.728*gripWeight+holding*.105:
        grasp?gripCurl*handling.reach-.152*Math.sin(Math.PI*handling.reach):restingCurl
      if(tool)curl=socketFit?.shape==='support'?.24:socketFit?.84*handling.reach:f.badminton?.serving?.17:restingCurl
      if(seat&&(f.passengerHands==='lap'||bin))curl=-.04
      if(heldLight)curl+=(.89-curl)*heldLight
      if(handoff)curl=passing.fingers(restingCurl,curl)
      if(refill)curl+=(supply.curl-curl)*refill
      if(!tool&&!device&&!pointing&&(seat?.desk?.brace||seat?.desk?.post))curl+=(-.209-curl)*ease((stage-.084)/.223)
      if(basket)curl+=(.143-curl)*basket.load
      if(recover)curl+=(.284-curl)*lifting
      curl=line.curl(s,curl)
      if(device)curl=handset.curl(curl)
      if(pointing)curl+=(tap.curl-curl)*pointing
      const fingers=rig[`fingers${k}`],tips=rig[`tips${k}`]
      const clasp=f.acquisition?.from==='hip'?1:handling.reach
      const wrap=socketFit&&socketFit.shape!=='support'?clasp*(handoff?passing.wrap:1-refill):0
      const touch=wrap||(recover?.barSide===s?lifting:0)||gripWeight*(1-holding)*(device?handset.free:1)
      // A thicker rim moves the palm out along its inclined dorsal axis.
      // The far pads must also clear the extra radius. At a 42 mm lever,
      // the .124 rad finger range gives 5.2 mm of travel, enough for
      // (1 + sin(.407)) * 3.75 mm behind the narrowest 15 mm rim.
      const rim=ride?.cabin?.rim
      const girth=rim?clamp((rim.tube-.015)/.00375):
        clamp(((socketFit?.radius??ride?.bar?.radius??.019)-.019)/.003)
      const thin=clamp((.019-(socketFit?.radius??(push.weight?push.radius:.019)))/.005)
      const a=.951*curl,b=1.176*curl
      const gripQ=skew?q().multiplyQuaternions(hand.quaternion,q(-skew*(rimContact||touch),0,0)):hand.quaternion
      const from=skew?v(0,-.071,0).applyQuaternion(hand.quaternion).add(wrist).add(v(0,.071,0).applyQuaternion(gripQ)):wrist
      if(skew)hand.position.addScaledVector(v(s,0,0).applyQuaternion(gripQ),.013*skew*skew*touch)
      fingers.position.copy(v(0,-.081,0).applyQuaternion(gripQ).add(from))
      fingers.quaternion.multiplyQuaternions(gripQ,q(0,0,-s*(a+touch*(.81-.124*girth+.08*thin-a))))
      tips.position.copy(v(0,-.033,0).applyQuaternion(fingers.quaternion).add(fingers.position))
      if(touch)tips.position.addScaledVector(v(-s*.0018,-.0024,0).applyQuaternion(gripQ),touch)
      tips.quaternion.multiplyQuaternions(fingers.quaternion,q(0,0,-s*(b+touch*(1.02-.03*girth+.13*thin-b))))
      // Keep a fitted body's hand anchored while the arm narrows.
      const load=bin?0:Math.max(f.passengerHands?1:0,gripWeight,rimContact,lifting,holding,heldLight,basket?.load??0,
        cast?.influence??0,pointing,device?1-handset.free:0,1-handling.recovery,
        grasp||socketFit||f.badminton&&(s>0||f.badminton.serving)?clasp:0)
      if(s<0)leftLoad=load
      else rightLoad=load
      const relax=action==='free'&&!f.badminton&&!device&&!ride&&!seat&&!recover&&!tool&&!grasp?
        (1-ease(load))*(1-ease(walk*2.8))*(1-air)*(1-swim)*(1-handling.open):0
      shapeGrip[handIndex](rimContact||touch||heldLight,!!ride?.brake,dt,from,gripQ,ride?.bar,unhook,pointing,socketHand.button,thin,relax)
    }
    if(f.hailAge!==undefined&&f.hailAge<2.4&&action==='free'&&!f.handset&&!grasp){
      hail??=socialGestures(rig,'arms')
      hail('invite',f.hailAge*1.36)
      // The articulated fingertips are independent skin joints. The gesture
      // moves the wrists after IK, so resample both hands in that same frame.
      shapeGrip[0](0,false,0,rig.handL.position,rig.handL.quaternion)
      shapeGrip[1](0,false,0,rig.handR.position,rig.handR.quaternion)
    }else if(hail){hail();hail=undefined}
    strain.sample(hips,chest,rig.armL.quaternion,rig.armR.quaternion,breath)
    posePortrait(t,leftLoad,rightLoad,gear)
    leavingCabin=!!boarding&&stage<.21
    last=action
  }
  function dispose(){handset.dispose();releaseHuman()}
  return {root,ready,update,saddleHelmet,mountModel,setModel,personalHelmet,setPortrait,setOutfit,setComplexion,setLine,setMask,firstPerson,fitEye,rig,dispose,
    display:handset.display,soles:[soles[0].contact,soles[1].contact] as const,get swimming(){return water.swim},get diving(){return water.diving}}
}
