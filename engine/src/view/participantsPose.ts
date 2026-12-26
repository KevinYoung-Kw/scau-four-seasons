// SPDX-License-Identifier: MIT
import {Matrix4,Quaternion,Vector3,type Bone} from 'three'
import type {Vec} from '../content/schema'
import {clamp,wave} from '../kernel/math'
import {EYE} from '../kernel/protocol'
import type {HandStory} from './handStories'
import {courtPose} from './courtPose'
import {Pedestrian} from './pedestrian'
import {dialogue} from './residentsDialogue'
import {limbJoints} from './residentsPose'
import {sampleAim,type Aim} from './avatar/aim'
import {crouchLift,roomToRise} from './avatar/crouch'
import type {fitHands} from './avatar/grip'
import {soleHeight,SoleMotion} from './avatar/ground'
import {anatomy as size,type BodyRig} from './avatar/identity'
import type {outfit} from './avatar/outfit'
import {palmOffset,SupplyPalm,ToolPalm} from './avatar/palms'
import {stepBall,counterArm,shiftWeight} from './strikePose'
import type {Participant} from './participants'
import {ease,pickupAt,releaseAt,returnBallPoint,rising,serving} from '../systems/returnBallPath'
import type {heldToy} from './participantsToy'
import {lacing} from './participantsLace'
import {offerPalm} from './equipmentOffer'

const down=new Vector3(0,-1,0),along=new Vector3(0,0,1)
const mix=(a:number,b:number,u:number)=>a+(b-a)*u

/** The gait and measured stride take are shared with the player. All
 * scratch vectors, pivot history, eyes and palm contacts are per body. */
export function participantPose(rig:BodyRig,cloth:ReturnType<typeof outfit>,
  hands:ReturnType<typeof fitHands>['grip'],toolPose:ReturnType<typeof heldToy>,face?:(x:number,y:number,b:number)=>void){
  let gaze:Aim|undefined
  const feet=new Pedestrian(),sides=limbJoints(rig)
  let soles:SoleMotion[]|undefined,previousY=0
  const contacts:[number,number]=[0,0]
  const grips=[new ToolPalm(),new ToolPalm()],supply=new SupplyPalm(),metres=new Vector3()
  const basis=new Matrix4(),x=new Vector3(),y=new Vector3(),z=new Vector3(),rot=new Quaternion()
  function orient(aim:Vector3,right:Vector3){
    y.copy(aim).normalize().negate()
    z.crossVectors(right,y)
    if(z.lengthSq()<1e-6)z.crossVectors(along,y)
    z.normalize()
    return rot.setFromRotationMatrix(basis.makeBasis(x.crossVectors(y,z),y,z))
  }
  const axis=new Vector3(),shaft=new Vector3(),pole=new Vector3(),horizontal=new Vector3(1,0,0)
  function link(a:Bone,b:Bone,mid:Bone,end:Vector3,first:number,last:number){
    const delta=axis.subVectors(end,a.position)
    const distance=Math.max(.001,delta.length())
    delta.multiplyScalar(1/distance)
    const k=Math.max(1,distance/(first+last-.002))
    const d=Math.max(distance,Math.abs(first-last)+.0001)
    const forward=(d*d+k*k*(first*first-last*last))/(2*d)
    const across=Math.sqrt(Math.max(0,(first*k)**2-forward*forward))
    pole.projectOnPlane(delta)
    if(pole.lengthSq()<1e-6)pole.copy(horizontal).projectOnPlane(delta)
    b.position.copy(a.position).addScaledVector(delta,forward).addScaledVector(pole.normalize(),across)
    a.quaternion.copy(orient(shaft.subVectors(b.position,a.position),horizontal))
    b.quaternion.copy(orient(shaft.subVectors(end,b.position),horizontal))
    mid.position.copy(b.position)
    mid.quaternion.slerpQuaternions(a.quaternion,b.quaternion,.5)
    a.scale.y=mid.scale.y=b.scale.y=k
  }
  const palm=new Vector3(),right=new Vector3(),upper=new Vector3(),lower=new Vector3()
  const turn=new Quaternion(),crease=new Quaternion()
  const speech=dialogue(rig),wraps=[false,false],present=offerPalm()
  const reach=new Vector3(),goal=new Vector3(),elbow=new Vector3()
  const pad=new Vector3(),caseRotation=new Quaternion()
  let coach:ReturnType<typeof courtPose>|undefined,lace:ReturnType<typeof lacing>|undefined
  let started=false,liftArm=0,signal=0,raiseRate=4.25,prepared=false,drive=0
  return (row:Participant,observer:Readonly<Vec>,time:number,dt:number,near:boolean,reset:boolean,
    yaw:number,width:number,height:number,up=0,palmWidth=1,story?:HandStory)=>{
    if(reset&&started){
      gaze=undefined
      for(const grip of grips)grip.reset()
    }
    started=true
    const {p}=row
    const pass=row.toy?undefined:row.returnBall,t=clamp(pass??0)
    const lesson=row.coach&&!row.toy&&!row.offer&&pass===undefined?row.coach:undefined
    if(!lesson)coach=undefined
    const dip=lesson?(coach??=courtPose(rig)).begin(lesson,dt,reset):0
    const knot=!lesson&&!row.toy&&!row.offer&&!row.bound&&pass===undefined&&row.lace&&row.lace.depth>0
      ?row.lace:undefined
    const tie=knot?lace??=lacing(rig):undefined
    const busy=knot?ease(knot.depth/.58):0
    const cue=!story&&!coach&&row.wave!==undefined&&!row.toy&&!row.offer&&pass===undefined?row.gesture??'invite':undefined
    speech.begin(cue,row.wave??0,dt,reset)
    const lift=rising(t),push=serving(t),take=ease(t/pickupAt)*(1-lift)
    const bag=t>0?row.receiving:undefined
    const reachBag=bag?ease((t-.55)/.09)*(1-ease((t-releaseAt)/(1-releaseAt))):0
    const tip=bag?reachBag*clamp((1.37+p[1]-bag[1])/.51):0
    // Reserve the half-squat for cover. Pickups and the jump wind-up
    // have their own foot offsets and different weight transfers.
    const depth=clamp(row.crouch??0)
    const duck=Math.max(.23*tip,.16*(row.bound?.squat??0),depth)
    const low=Math.max(take,duck),cover=depth*(1-take)
    const sit=ease(cover),reachStep=low-cover
    // Only sight an observed target. Give the two hands time to raise
    // the toy, keep it through the return spring, then lower it again.
    const firing=(row.fire??10)<.18
    if(up===1&&!prepared)raiseRate=4.25*(1-liftArm)
    prepared=up===1
    liftArm=reset||firing?up:liftArm+clamp(up-liftArm,-3.2*dt,(prepared?raiseRate:2.2)*dt)
    const long=row.toy==='kit.wave',support=row.toy==='kit.toy',runner=row.toy==='kit.sun'
    const struck=1-ease((row.tag??10)/.38)
    const {gait,stride}=feet.sample(p,row.velocity,yaw,width,time,dt,reset,low,row.pitch,!!row.toy,row.stride)
    const {hip,spine,thorax,neck,head}=rig
    const {walk,run,breath,rest}=gait
    const ox=observer[0]-p[0],oz=observer[2]-p[2],oy=observer[1]-p[1],dist=Math.hypot(ox,oz)
    const bearing=wave(Math.atan2(-ox,-oz)-yaw)
    // The teammate acknowledges the player with the spare hand. A real
    // sighting, refill or interrupted greeting takes priority at any time.
    const age=row.wave??10
    const salute=support&&row.team==='jade'&&up<.9&&!row.reload&&!struck
      ?ease((age-.045)/.294)*(1-ease((age-.65)/.345)):0
    signal=reset?salute:Math.max(salute,signal-dt*4.6)
    const hello=signal*ease((1.73-Math.abs(bearing))/.53)
    const attend=row.toy?hello:row.observing===false?0:ease((5-dist)/2.6)*ease((2.43-Math.abs(bearing))/.9)
      *ease(dist/.46)*ease((2.4-Math.abs(oy))/1.4)*(1-.82*walk)*(1-take)
    const glance=row.toy?0:.071*Math.sin(time*.84)+.045*Math.sin(time*1.43)
    // The sensed head angle uses simulation yaw. Bearing is already relative
    // to the eased render yaw, so transform only the sensed angle.
    const look=mix(wave(row.yaw-yaw)+(row.headYaw??glance),bearing,attend)
    const forwardReach=row.offer?(1-row.offer.rear)*row.offer.front:0
    const nod=.185*hello*ease((age-.29)/.20)*(1-ease((age-.49)/.23))
    // An explicit vertical cue (e.g. the photograph being shown) can draw
    // attention away from the listener's face without losing the turn.
    const eyeContact=row.observing&&!row.toy?attend*(1-ease(Math.abs(row.pitch)/.16)):attend
    const seated=story?.anchor(row,width,height,yaw,dt,reset)??0
    const eyeHeight=mix(1.629,1.24,seated)
    const pitch=mix(row.pitch,Math.atan2(oy+EYE-eyeHeight*height,dist),eyeContact)-take*.55-.327*forwardReach-nod-.43*tip
    story?.sample(row,time,dt,reset,look,pitch,yaw,walk)
    gaze=sampleAim({yaw,time,dt,support:row.toy?'carry':'free',looking:story?.angle??look,
      pitch:story?.pitch??pitch,walking:walk>.12},gaze)
    const eyeX=gaze.eyeX*(1-busy),eyeY=mix(gaze.eyeY,-.08,busy),blink=Math.max(gaze.blink,.85*struck)
    cloth.setEyes(eyeX,eyeY,blink)
    face?.(eyeX,eyeY,blink)
    hip.position.set(gait.hipX+.023*rest,.908+.0026*breath-gait.bounce*(1-.6*low)
      -.505*low+.216*duck-.063*take-.016*struck,.019-.019*gait.push+.127*low-.078*duck-.076*take)
    if(cover){
      // Move the seat back over the heels. On a single support the belt
      // follows the loaded leg, while the ribs counter the pelvic roll.
      hip.position.z+=sit*(.102-.024*walk-.48*gait.compression)
      hip.position.x+=cover*(.62*gait.hipX-.009*gait.shift)
      // Cover already starts high enough for the kit's physical sight.
      // Rise just through the supporting stride, then yield the same
      // clearance as the player if an overhead limit is supplied.
      const room=roomToRise(row.crouchRoom)
      hip.position.y+=sit*(.014*walk*room-.021-crouchLift*(1-room))
    }
    if(row.sport?.leg)shiftWeight(row.sport.leg,hip.position)
    hip.position.y-=dip;hip.position.z+=.39*dip
    hip.rotation.set(-.19*sit,gait.hipYaw*.58+stride.hips*.42,gait.hipRoll+.037*rest,'YXZ')
    if(knot)tie?.begin(knot)
    // The approaching host straddles a sloping verge. Probe in each
    // shoe's actual frame, including the body scale and eased turn.
    const floor=seated<1&&(near||row.toy&&dist<24)&&row.floor
    const c=Math.cos(yaw)*width,s=Math.sin(yaw)*width
    const surface=floor?{rise:(p[1]-previousY)/height,height:(x:number,z:number)=>{
      const y=floor([p[0]+c*x+s*z,p[1],p[2]-s*x+c*z])
      return y===undefined?undefined:(y-p[1])/height
    }}:undefined
    if(surface&&!row.toy){
      soles??=[new SoleMotion(),new SoleMotion()]
      previousY=p[1]
    }
    if(reset||!surface||row.toy)soles?.forEach(sole=>sole.clear())
    if(seated<1)for(const {side,foot} of sides){
      const a=foot.position
      // The gait already rolled and planted each crouching shoe. Only a
      // reach for an object needs the extra short, wide stance here.
      const roll=gait.foot(side,a,size.ankle),angle=roll*(1-.48*reachStep)
      const sole=soleHeight(size.ankle,angle)
      a.y=sole+Math.max(0,a.y-(angle===roll?sole:soleHeight(size.ankle,roll)))*(1-.33*reachStep)
      a.z-=.076*reachStep*walk;a.x+=side*.032*reachStep
      if(row.toy){
        const brace=(1-walk)*(.47+.53*liftArm)
        a.x+=side*(long?.043:.028)*brace
        a.z+=side*(runner?-.074:long?.076:.052)*brace
      }
      let heading=gait.bearing(side),pitch=angle+(tie?.step(side,foot)??0)
      if(row.sport?.leg)({pitch,heading}=stepBall(row.sport.leg,side,a,size.ankle,pitch,heading))
      // On the sloped approaches one probe per nearby athlete's shoe
      // suffices. Reserve full toe, edge and bank solving for the donor.
      if(surface&&row.toy){
        const toe=angle<-.04?-.184:angle>.04?.027:-.052
        const h=surface.height(a.x+Math.sin(heading)*toe,a.z+Math.cos(heading)*toe)
        if(h!==undefined){
          const step=clamp(h+.003+(row.bound?.height??0),-.145,.385)
          const clearance=a.y-sole
          a.y+=step-Math.min(.67*clearance,.47*Math.max(0,step-.085))
        }
      }
      const tilt=surface&&!row.toy?soles?.[side<0?0:1].foot(surface,dt,a,side,size.ankle,heading,pitch):undefined
      foot.rotation.set(tilt?.pitch??pitch,heading,tilt?.roll??0,'YXZ')
      if(row.bound){
        const {lead,tuck}=row.bound
        // Measure the tuck at the sole. Pitching the rear shoe down
        // consumes more than its ankle lift on a standing dodge.
        const floor=soleHeight(size.ankle,foot.rotation.x)
        foot.rotation.x+=tuck*(side===lead?.08:-.39)
        a.y+=soleHeight(size.ankle,foot.rotation.x)-floor+(side===lead?.096:.064)*tuck
        a.z=mix(a.z,side===lead?-.215:.174,tuck)
      }
      if(row.toy){
        // On a sharp cut a planted trailing foot may still point down
        // the preceding lane. Shorten that step before it drags the
        // pelvis down and snaps the head back up on the next contact.
        const x=hip.position.x+side*.089,z=hip.position.z
        const vertical=hip.position.y-.025-a.y
        const span=Math.sqrt(Math.max(.0025,((size.thigh+size.shin)*1.011)**2-vertical*vertical))
        const d=Math.hypot(a.x-x,a.z-z)
        if(d>span){
          a.x=x+(a.x-x)*span/d
          a.z=z+(a.z-z)*span/d
        }
      }
      const span=((size.thigh+size.shin)*1.03)**2-(a.x-hip.position.x-side*.089)**2-(a.z-hip.position.z)**2
      hip.position.y=Math.min(hip.position.y,a.y+Math.sqrt(Math.max(.01,span)))
    }
    if(seated)story!.sit(seated)
    // The donor shifts the ribcage forward over the planted feet as the
    // recipient takes the weight. Let the right shoulder lead the drop.
    const extend=forwardReach*(row.offer?.reach??0)
    // Send the supporting shoulder forward on the long kit. The short
    // kits lead with different feet for a braced or one-handed stance.
    // Settle the carried load after a cut instead of copying a single
    // tick of braking into the chest, prop and both wrists.
    const pace=row.toy?walk*ease((gait.speed-.67)/1.75):0
    drive=reset||!row.toy?pace:drive+clamp(pace-drive,-4.8*dt,4.8*dt)
    const travel=drive*(1-ease(liftArm))
    const brace=long?.178+.033*liftArm:support?.036+.115*liftArm:runner?.045+.052*liftArm:0
    const lean=(story?.lean??0)+mix(clamp(stride.lean,-.39,-.025)-brace*(1-.59*walk),-.66+.20*duck,low)
      -.51*take+.011*breath+(long?.049:.091)*struck-.116*forwardReach-.094*extend-1.13*dip-.17*tip-.092*travel*Math.max(0,-gait.vz)
    const stance=long?-.152:support?-.12*liftArm:runner?.165*liftArm:0
    let twist=gaze.shoulders*(long?.28:1)+stride.yaw*(row.toy?.29:1)-.06*gait.turn+.073*extend+stance
      +travel*(.21*clamp(wave(row.yaw-yaw),-.89,.89)+.27*stride.yaw)
    const sport=row.sport
    const roll=(story?.roll??0)+.7*stride.roll+gait.bank-.027*rest-.63*cover*gait.hipRoll+(sport?.leg?.roll??0)-.69*(sport?.lunge??0)
    if(sport?.leg)twist+=sport.leg.twist
    const recoil=sit*walk*stride.ribMotion
    const waist=lean-sit*(.063+.062*walk)-recoil
    const ribs=lean+sit*(.197-.025*walk)+recoil+(sport?.leg?.lean??0)
    spine.rotation.set(waist,mix(hip.rotation.y,twist,.57),roll,'YXZ')
    thorax.rotation.set(ribs,twist,roll,'YXZ')
    if(row.offer){
      const {bend,twist:lead,shift}=present.plan(row.offer,row.p,yaw,width,height,palmWidth,
        hip.position,spine.quaternion,thorax.quaternion,orient)
      hip.position.add(shift)
      twist+=lead
      spine.rotation.set(waist-bend,mix(hip.rotation.y,twist,.57),roll,'YXZ')
      thorax.rotation.set(ribs-bend,twist,roll,'YXZ')
    }
    // Follow the toe as it passes under the belt. Keeping the wide
    // pickup pole through a running step bows the knees away from it.
    const track=mix(.123+.49*low-.32*duck-(.064+.07*walk)*sit,.021,seated)
    for(const {side,thigh,foot,shin,knee} of sides){
      thigh.position.set(side*.089,0,0).applyQuaternion(hip.quaternion).add(hip.position)
      pole.set(side*track,0,-1).applyAxisAngle(y.set(0,1,0),gait.bearing(side)*walk)
      tie?.knee(side,pole)
      link(thigh,shin,knee,foot.position,size.thigh,size.shin)
    }
    spine.position.copy(hip.position)
    head.rotation.set(gaze.pitch+.025*breath-.54*take-.11*struck,gaze.head+.135*twist,
      .5*roll-.036*gaze.head+(story?.tilt??0),'YXZ')
    tie?.bend()
    thorax.position.set(0,size.thorax,0).applyQuaternion(spine.quaternion).add(spine.position)
    neck.position.set(0,size.neck-size.thorax,.001).applyQuaternion(thorax.quaternion).add(thorax.position)
    neck.quaternion.slerpQuaternions(thorax.quaternion,head.quaternion,.414)
    head.position.set(0,size.head-size.neck,-.013).applyQuaternion(neck.quaternion).add(neck.position)
    story?.place()
    const swing=drive?clamp(1.3*(stride.shoulder(-1)-stride.shoulder(1)),-1,1):0
    const tool=toolPose(row,near,liftArm,gait.bounce,drive,swing)
    const scaled=tool&&(width!==1||height!==1)
    if(scaled)metres.set(width,height,width)
    const gather=ease((t-.022)/.222)*(1-ease((t-releaseAt)/(1-releaseAt)))
    const centre=gather?returnBallPoint(t):undefined
    // The box is carried at the waist, lower than a chest pass. During
    // the reach, track the live item through contact and withdrawal.
    if(centre&&bag){
      const dx=bag[0]-p[0],dz=bag[2]-p[2]
      centre[0]=dx*Math.cos(yaw)-dz*Math.sin(yaw)
      centre[1]=bag[1]-p[1]
      centre[2]=dx*Math.sin(yaw)+dz*Math.cos(yaw)
    }
    turn.setFromAxisAngle(y.set(0,1,0),twist)
    for(const {side,i,arm,sleeve:b,elbow:mid,shoulder:socket,hand,wrist,fingers,tips} of sides){
      const shoulder=arm.position,target=hand.position,pose=hand.quaternion
      shoulder.set(side*size.shoulder,size.spine-size.thorax+.013*stride.shoulder(side)+(story?.shrug??0),size.shoulderZ)
        .applyQuaternion(thorax.quaternion).add(thorax.position)
      stride.arm(side,gait,upper,lower)
      stride.palm(side,lower,palm).applyQuaternion(turn)
      right.set(1,0,side*.19*(1-run)).applyQuaternion(turn)
      upper.applyQuaternion(turn);lower.applyQuaternion(turn)
      target.copy(shoulder).addScaledVector(upper,size.arm).addScaledVector(lower,size.sleeve)
      if(!tie&&side*target.x<.253&&target.y<1.06&&target.z>-.217)target.x=side*.253
      if(sport?.leg)counterArm(sport.leg,side,target)
      if(sport?.brace)target.lerp(goal.set(-side*.072,shoulder.y-(side<0?.22:.34),-.282),sport.brace)
      if(sport?.keeper){
        target.x+=side*.176*sport.low
        target.z-=.19*sport.low
        target.y+=.069*sport.low
        const dive=sport.lunge
        if(dive)target.lerp(goal.set(shoulder.x+Math.sign(dive)*.51,shoulder.y+(side*dive>0?.01:.22),-.29),Math.abs(dive))
      }
      if(sport?.celebrate)target.lerp(goal.set(side*.674,shoulder.y+.185+.104*Math.sin(time*6),-.18),.81)
      pole.copy(upper).sub(lower)
      pose.copy(orient(palm,right))
      let curl=.165+.09*run
      const socketFit=side<0?tool?.left:tool?.right,grip=grips[i]
      if(tool&&socketFit){
        grip.solve(tool,socketFit,side,dt,shoulder,b.position,target,palm,right,pole)
        if(scaled){
          // Convert the contact, not the wrist: the palm pad still belongs
          // to the scaled rig. The actual button stays on the rigid case.
          const offset=palmOffset(socketFit.radius??.019,side,socketFit.shape,pad)
          goal.copy(palm).multiplyScalar(offset.y).addScaledVector(right,-offset.x)
          target.sub(goal).divide(metres).add(goal)
          grip.button?.p.divide(metres)
        }
        pose.copy(orient(palm,right))
        if(side>0&&!long)pole.lerp(elbow.set(.32,-1,.05),.66*(1-liftArm))
        curl=socketFit.shape==='support'?.24:.84
      }else grip.reset()
      if(side<0&&tool&&!socketFit){
        // A short kit leaves the other arm free to balance a run. Keep
        // it folded while cutting across cover, clear of the muzzle.
        const guard=runner?.83-.39*walk+.17*liftArm:.65-.41*walk
        target.lerp(goal.set(runner?-.142:-.198,1.106-.30*duck+.058*liftArm,-.251-.112*duck),guard)
        pose.slerp(orient(palm.set(.56,.52,-.58),right.set(.72,-.01,.67)),guard)
        pole.lerp(elbow.set(-.82,-1,.65),guard)
        curl=mix(curl,.40,guard)
        if(support&&(liftArm||signal)){
          // The heel of the grip sits on the support palm until the
          // player-facing cue or a reload lifts the fingers clear.
          const hold=liftArm
          caseRotation.fromArray(tool.q)
          const hand=orient(palm.set(.81,.02,-.59).applyQuaternion(caseRotation),right.set(0,1,0).applyQuaternion(caseRotation))
          goal.set(-.022,-.132,.065).applyQuaternion(caseRotation).add(pad.fromArray(tool.p))
          if(scaled)goal.divide(metres)
          goal.sub(palmOffset(.02,-1,'support',pad).applyQuaternion(hand))
          target.lerp(goal,hold);pose.slerp(hand,hold)
          pole.lerp(elbow.set(-.83,-.96,.32),hold)
          curl=mix(curl,.23,hold)
          if(signal){
            const beat=Math.sin(2*Math.PI*clamp((age-.308)/.524))
            target.lerp(goal.set(-.345-.032*beat,1.496-.29*duck,-.287),signal)
            target.x-=.27*signal*(1-signal)
            pose.slerp(orient(palm.set(-.15-.32*beat,1,.038),right.set(-.16,.03,-1)),signal)
            pole.lerp(elbow.set(-.78,-1,.37),signal)
            curl=mix(curl,.051,signal)
          }
        }
      }
      let refill=0
      if(tool?.reload&&side<0){
        if(scaled)target.multiply(metres)
        refill=supply.follow(tool,side,target,pose,pole,orient)
        if(scaled)target.divide(metres)
        if(refill)curl=mix(curl,supply.curl,refill)
      }
      if(centre){
        // Cup the outside of the actual 122 mm ball. The wrist rolls from
        // a downward pickup into a chest pass, opening on the follow-through.
        const forward=.61+.86*lift+.12*push
        palm.set(-side*(.17+.08*push),-Math.cos(forward),-Math.sin(forward)).normalize()
        right.set(1,0,-side*.28)
        goal.fromArray(centre)
        goal.x=(centre[0]+side*((bag?.114:.145)+.034*ease((t-releaseAt)/.12)))/width
        goal.y/=height;goal.z/=width
        goal.addScaledVector(palm,-.078)
        target.lerp(goal,gather);pose.slerp(orient(palm,right),gather)
        pole.lerp(elbow.set(.91*side,-.74,.67),gather)
        curl=mix(curl,.272-.169*push,gather)
      }
      if(tie)curl=tie.wrist(side,shoulder,target,pose,pole,curl)
      const offer=row.offer?present.place(side,shoulder,target,pose,pole):0
      if(offer)curl=mix(curl,side>0?.333:.235,offer)
      const contact=story?.palm(side,target,pose,pole)
      if(contact!==undefined)curl=contact
      if(contact!==undefined||socketFit||refill||gather||offer||support&&side<0){
        reach.subVectors(target,shoulder)
        const excess=reach.length()-(size.arm+size.sleeve-.021)
        shoulder.addScaledVector(reach.normalize(),Math.min(.068,.5*(excess+Math.hypot(excess,.014))))
      }
      link(arm,b,mid,target,size.arm,size.sleeve)
      socket.position.copy(shoulder);socket.quaternion.slerpQuaternions(thorax.quaternion,arm.quaternion,.5)
      wrist.position.copy(target);wrist.scale.copy(b.scale)
      wrist.quaternion.slerpQuaternions(b.quaternion,
        orient(shaft.subVectors(target,b.position),right.set(1,0,0).applyQuaternion(pose)),.74)
      const wrap=socketFit?.shape==='trigger'
      fingers.position.set(0,-.081,0).applyQuaternion(pose).add(target)
      fingers.quaternion.multiplyQuaternions(pose,crease.setFromAxisAngle(along,-side*(wrap?.686:.951*curl)))
      tips.position.set(0,-.033,0).applyQuaternion(fingers.quaternion).add(fingers.position)
      tips.quaternion.multiplyQuaternions(fingers.quaternion,crease.setFromAxisAngle(along,-side*(wrap?.99:1.176*curl)))
      wraps[i]=wrap
      contacts[i]=Math.max(contact!==undefined||socketFit?1:0,refill,gather,offer,side<0&&support?liftArm*(1-signal):0,tie?busy:0)
    }
    const heading=row.guideYaw===undefined?undefined:wave(row.guideYaw-yaw)
    speech.pose(heading,reset,1-busy)
    coach?.finish()
    // Update the separate finger bones on the fallback skin only after
    // the final wrist placement. Otherwise the digits stay at the hip.
    for(const {i,hand} of sides){
      hands[i](wraps[i]?1:0,false,dt,hand.position,hand.quaternion,undefined,undefined,0,grips[i].button)
      story?.thumb(i)
    }
    cloth.strain.sample(hip.quaternion,thorax.quaternion,rig.armL.quaternion,rig.armR.quaternion,breath)
    return contacts
  }
}
