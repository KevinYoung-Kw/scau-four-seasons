// SPDX-License-Identifier: MIT
// Absolute joint rotations are sampled and blended on a flat reference
// skeleton. Contact constraints are applied once to the final pose, then
// transferred to local joint rotations, including all the crease helpers.
import * as T from 'three'
import type {FootPlan} from './stride'
import {dimensions,gaitAt,pace} from './locomotion'
import {joints as constraints} from './anatomy'
import {bytes,clamp} from './ground'
import {overTime} from './traversal'
import {posture} from './posture'
import {makeHold} from './scramble'
import {makePose,type PoseFrame} from './pose'
const V=(...a:[number,number,number]|[])=>new T.Vector3(...a)
const Q=()=>new T.Quaternion()
const smooth=(a:number,b:number,x:number)=>{const u=clamp((x-a)/(b-a));return u*u*(3-2*u)}
const sides=['left','right']
type Cooked=Record<string,{duration:number,tracks:{name:string,values:number[]}[]}>
// The captured rest loop reverses at peak speed halfway through. Fit its
// slow periodic components once at load time. Equal phase and tangent at
// the seam keep a weight shift smooth even on a skipped simulation tick.
function settle(clip:T.AnimationClip,period:number){
 const n=clip.tracks[0].times.length-1
 if(n<5)return
 const c=Float64Array.from({length:n},(_,i)=>Math.cos(2*Math.PI*i/n))
 const s=Float64Array.from({length:n},(_,i)=>Math.sin(2*Math.PI*i/n))
 const q=Q()
 for(const track of clip.tracks){
   const a=track.values,size=track.getValueSize()
   if(size===4){
     const base=Q().fromArray(a)
     for(let i=4;i<n*4;i+=4)if(q.fromArray(a,i).dot(base)<0)
       for(let j=i;j<i+4;j++)a[j]=-a[j]
   }
   // Retain the measured centre and the two slowest harmonics. Reduce
   // horizontal hip sway without suppressing chest and hand movement.
   const gain=size===3?.59:.86
   for(let j=0;j<size;j++){
     let mean=0,x=0,y=0,u=0,v=0
     for(let i=0;i<n;i++){
       const p=a[i*size+j]
       mean+=p;x+=p*c[i];y+=p*s[i];u+=p*c[2*i%n];v+=p*s[2*i%n]
     }
     for(let i=0;i<=n;i++)a[i*size+j]=(mean+2*gain*(x*c[i%n]+y*s[i%n]+.42*(u*c[2*i%n]+v*s[2*i%n])))/n
   }
   for(let i=0;i<=n;i++){
     track.times[i]=i*period/n
     if(size===4)q.fromArray(a,i*4).normalize().toArray(a,i*4)
   }
 }
 clip.duration=period
}
export function decodeClips(cooked:Cooked){
 const bank:Record<string,T.AnimationClip>={}
 for(const [name,{duration,tracks}] of Object.entries(cooked)){
   const frames=tracks[0].values.length/3
   const times=Float32Array.from({length:frames},(_,i)=>i*duration/(frames-1))
   bank[name]=new T.AnimationClip(name,duration,tracks.map(({name,values},i)=>
    i?new T.QuaternionKeyframeTrack(name,times,values):new T.VectorKeyframeTrack(name,times,values)))
   if(name==='rest'||name==='idle')settle(bank[name],name==='rest'?4.15:5.64)
 }
 return bank
}
export async function fetchMotions(){
 return decodeClips(JSON.parse(new TextDecoder().decode(await bytes('motions.bin'))))
}
type Bank=ReturnType<typeof decodeClips>
type State=PoseFrame&{prepare?:number,transfer?:number,grounded?:boolean,shape?:number}
function player(bank:Bank){
 const body=new T.Group(),mixer=new T.AnimationMixer(body)
 const nodes:Record<string,T.Object3D>={}
 for(const track of bank.walk.tracks){
   const n=track.name.split('.')[0]
   if(nodes[n])continue
   const joint=nodes[n]=new T.Object3D()
   joint.name=n;body.add(joint)
 }
 const actions:Record<string,T.AnimationAction>={}
 let prev:T.AnimationAction[]=[],active:T.AnimationAction[]=[]
 function cue(name:string,phase:number,w:number){
   if(w<.00001)return
   let a=actions[name]
   if(!a){
     a=actions[name]=mixer.clipAction(bank[name]);a.play();a.paused=true
   }
   a.enabled=true;a.setEffectiveWeight(w);a.time=clamp(phase)*bank[name].duration
   active.push(a)
 }
 function sample(){
   for(const a of prev)if(!active.includes(a))a.enabled=false
   mixer.update(0)
   const all=prev;prev=active;active=all;active.length=0
 }
 return {nodes,cue,sample}
}
export function performer(model:T.Group,bank:Bank){
 const base=makePose(model)
 const {nodes,cue,sample}=player(bank)
 const gesture=player({walk:bank.walk,wave:bank.wave})
 const bones:Record<string,T.Bone>={},turn:Record<string,T.Quaternion>={}
 model.traverse(o=>{if(o instanceof T.Bone){bones[o.name]=o;turn[o.name]=Q()}})
 const contact=makeHold(bones,turn)
 const balance=posture(bones,turn,bank.wave)
 const anatomy=constraints(bones,dimensions(model))
 model.userData.joints=anatomy.stats
 const root=bones.hips
 const dir=V(),target=V(),start=V(),knee=V(),foot=V(),pole=V(),v=V(),u=V()
 const rot=Q(),twist=Q(),corr=Q()
 const joints=Object.keys(nodes)
 const selected=Object.keys(bones).filter(n=>nodes[n]||n.endsWith('Fold'))
 const relay=(name:string,a:string,b:string)=>turn[name].copy(turn[a]).slerp(turn[b],.5)
 // Support hull of the two C02 trainer outsoles, relative to the ankle.
 const solePoints=[V(0,-.09575,-.060),V(0,-.09575,.119),V(0,-.0955,.138),V(0,-.0912,.170)]
 const roll=new T.Euler(0,0,0,'YXZ')
 function sole(q:T.Quaternion){
   let y=Infinity
   for(const p of solePoints)y=Math.min(y,v.copy(p).applyQuaternion(q).y)
   return y
 }
 function fk(side:string){
   start.copy(bones[side+'UpperLeg'].position).applyQuaternion(turn.hips).add(nodes.hips.position)
   knee.copy(bones[side+'LowerLeg'].position).applyQuaternion(turn[side+'UpperLeg']).add(start)
   foot.copy(bones[side+'Foot'].position).applyQuaternion(turn[side+'LowerLeg']).add(knee)
 }
 function solve(side:string,low=0){
   const upper=turn[side+'UpperLeg'],lower=turn[side+'LowerLeg']
   const a=start.distanceTo(knee),b=foot.distanceTo(knee)
   dir.subVectors(target,start)
   const d=clamp(dir.length(),Math.abs(a-b)+.001,a+b-.0003)
   dir.normalize()
   const l=(a*a+d*d-b*b)/(2*d)
   pole.subVectors(knee,start)
   pole.addScaledVector(dir,-pole.dot(dir))
   const unstable=smooth(0,.06,pole.length())
   u.set((side==='left'?1:-1)*(.075+.111*low),0,1);u.addScaledVector(dir,-u.dot(dir)).normalize()
   pole.normalize().lerp(u,1-.28*unstable).normalize()
   pole.multiplyScalar(Math.sqrt(Math.max(0,a*a-l*l))).addScaledVector(dir,l).add(start)
   corr.setFromUnitVectors(v.subVectors(knee,start).normalize(),u.subVectors(pole,start).normalize())
   upper.premultiply(corr)
   corr.setFromUnitVectors(v.subVectors(foot,knee).normalize(),u.subVectors(target,pole).normalize())
   lower.premultiply(corr)
 }
 const goals=[V(),V()],ground=[0,0],followHip=[0,0]
 const overlay=player(bank)
 let look=0,turnTime=0,sign=1
 // Only the discontinuous part of a new action needs to be carried
 // forward. Leave the captured rhythm and planted limbs alone.
 const memory=Object.keys(bones).filter(k=>/Arm|Chest|^spine|^head|^neck|Shoulder/.test(k)&&!k.endsWith('Fold')).map(k=>({bone:bones[k],last:Q(),error:Q()}))
 let sampled=false
 const identity=Q()
 function continuous(dt:number,locked:boolean,reach=false){
   for(const {bone,last,error} of memory){
     const q=bone.quaternion
     if(!sampled||locked||!dt||dt>.09){error.identity();last.copy(q);continue}
     error.slerp(identity,1-Math.exp(-dt*18))
     rot.copy(error).multiply(q)
     const angle=last.angleTo(rot)
     const budget=dt*(bone.name.includes('Arm')?(reach?18:13):8)
     if(angle>budget+.018){
       rot.slerp(last,1-budget/angle)
       error.copy(rot).multiply(corr.copy(q).invert())
     }
     q.copy(rot);last.copy(q)
   }
   sampled=true
 }

 // A climb drops the stride planner immediately. Carry its last solved
 // leg pose through the gather, before the first shoe leaves the ground.
 const takeIn=joints.filter(n=>n==='hips'||/Leg|Foot|Toes/.test(n)).map(n=>({q:turn[n],saved:Q()}))
 const gatherArms=joints.filter(n=>/Arm|Hand|Shoulder|spine|chest|Chest|neck|head/.test(n)).map(n=>({q:turn[n],saved:Q()}))
 const gatherHip=V()
 let gathered=false,airborneApproach=false
 function gather(f:State){
   if(!f.hold){
     if(f.departure&&f.grounded===false&&gathered){
       // Leaving a kerb is a continuation of the last stride. There is
       // no leap impulse, even when the surface falls away very quickly.
       const k=1-smooth(0,.182,f.departure)
       nodes.hips.position.lerp(gatherHip,k)
       for(const j of takeIn)j.q.slerp(j.saved,k)
       for(const j of gatherArms)j.q.slerp(j.saved,k)
       if(k>0)return
     }
     airborneApproach=f.grounded===false&&!f.driving&&!f.sit
     gathered=airborneApproach||!!f.gait&&f.grounded!==false&&!f.driving&&!f.sit
     if(gathered){
       gatherHip.copy(nodes.hips.position)
       for(const j of takeIn)j.saved.copy(j.q)
       for(const j of gatherArms)j.saved.copy(j.q)
     }
     return
   }
   if(!gathered)return
   if(airborneApproach){
     if(!f.hold.airStart||f.hold.tuck){gathered=false;return}
     // Inherit the jump in local hip space, then give the shoulders
     // to the grip solver before the elbows start carrying weight.
     const end=f.hold.kind==='ledge'?.213:.134
     const legs=1-smooth(0,end,f.vault),arms=1-smooth(0,end*(f.hold.kind==='ledge'?.58:.87),f.vault)
     nodes.hips.position.lerp(gatherHip,legs)
     for(const j of takeIn)j.q.slerp(j.saved,legs)
     for(const j of gatherArms)j.q.slerp(j.saved,arms)
     gathered=legs>0
     return
   }
   const duration=f.hold.kind==='mount'?.14:f.hold.kind==='vault'?.076:.109
   const gatherStep=f.hold.kind==='ledge'?0:1-smooth(.57,.77,f.hold.height)
   const k=1-smooth(0,duration+(.163-duration)*gatherStep,f.vault)
   if(!k){gathered=false;return}
   nodes.hips.position.lerp(gatherHip,k)
   for(const j of takeIn)j.q.slerp(j.saved,k)
 }
 return (f:State)=>{
   const dt=Math.min(.1,f.dt)
   const locked=Math.max(f.shutting??0,f.driving?f.carDoor?smooth(.235,.30,f.transfer??1):smooth(.055,.264,f.transfer??1):smooth(.055,.81,f.sit))
   const kick=smooth(0,.15,f.kick)*(1-smooth(.86,1,f.kick))
   const replace=(1-locked)*(1-kick)
   // The authored seat / object reaches, secondary hair simulation and face
   // morphs have separate authority from the blended skeleton.
   base(f)
   if(replace<.001){gathered=false;continuous(dt,true);return}
   const speed=f.gait?.speed??Math.min(5.7,f.speed)
   const phase=f.gait?.phase??(f.travel/1.41)%1
   const move=smooth(.04,.91,speed),gait=f.gait
   const fast=gait?.jog??gaitAt(speed).jog,sprint=gait?.sprint??gaitAt(speed).run
   const airborne=smooth(.01,.86,f.air)
   const crossing=f.hold?.over?overTime(f.vault):f.vault
   const tuck=f.hold?.tuck
   const active=(!f.hold||!!tuck||f.hold.release>0||f.hold.fall&&crossing>.58)&&f.grounded===false
   const prepare=f.prepare??0
   const vault=tuck?0:smooth(.001,.115,f.vault)*(1-smooth(f.hold?.fall?.672:.82,1,crossing))*(1-smooth(.04,1,f.hold?.release??0))
   const land=1-clamp((f.landing??0)/pace.land)
   const recovering=(1-smooth(.28,1,land))*(1-vault)
   const takeoff=(active?1:smooth(0,.56,prepare))*(1-vault)*(1-recovering)
   const weight=1-vault-takeoff-recovering
   const low=clamp(f.crouch)
   const falling=f.hold?.fall?smooth(.62,1,crossing):0
   const rise=tuck?clamp((5.48-tuck.vy*(1-smooth(0,tuck.entry,crossing))+
      (f.hold?.fall?3.1:5.48)*smooth(tuck.entry,1,crossing))/10.96):
      Math.max(f.departure?.79:0,clamp((5.48-f.vy+2.95*falling)/10.96),f.touch??0)
   const tired=(f.shape??0)%3===1?.39:0
   const descending=bank.lower&&low>0
   const lowerBlend=descending?smooth(0,.28,low)*(1-smooth(.63,1,low)*move):0
   const upright=weight*(1-low)*(1-lowerBlend)
   const atRest=upright*(1-move)
   cue('rest',f.time/bank.rest.duration%1,atRest*.81)
   cue('idle',f.time/bank.idle.duration%1,atRest*.19)
   cue('formal',phase,upright*move*(1-fast)*tired)
   cue('walk',phase,upright*move*(1-fast)*(1-tired))
   cue('jog',phase,upright*move*fast*(1-sprint))
   cue('run',phase,upright*move*fast*sprint)
   if(descending)cue('lower',Math.min(.9999,low),weight*lowerBlend)
   cue('low',phase,weight*low*(1-lowerBlend))
   const hang=smooth(.22,.49,rise)
   const touch=smooth(.61,.995,rise)
   const frame=active?80+31*rise:prepare?58+22*prepare:111+30*land
   const jumpMotion=takeoff+recovering
   // Land with both feet when stopping or stepping onto a shelf. When
   // running on, hold the last reaching frame until the lead heel loads.
   const through=active&&f.runout&&!f.hold?smooth(2.46,4.35,f.speed):0
   const travel=takeoff*smooth(1,3.6,f.speed)*(active?1-(1-.78*through)*smooth(.528,.99,rise):1)
   const jumpScale=jumpMotion>0?1-travel/jumpMotion:1
   const leapFrame=active?rise<.5?22+rise*24:34+(rise-.5)*(32-8*through):prepare?12+10*prepare:50+9*land
   cue('leap',leapFrame/59,travel)
   const artistWeight=.215
   cue('capture-jump',frame/165,jumpScale*jumpMotion*(1-artistWeight))
   cue('jump',active?.068+rise*.405:prepare*.062,jumpScale*takeoff*(1-hang)*artistWeight)
   cue('air',clamp(rise-.2),jumpScale*takeoff*(hang-touch)*artistWeight)
   cue('land',land*.57,jumpScale*(recovering+takeoff*touch)*artistWeight)
   const scale=f.hold?.kind==='ledge'?clamp((f.vault-.28)/.72):f.vault
   cue('vault',scale,vault)
   sample()
   for(const j of joints)turn[j].copy(nodes[j].quaternion)
   const savedX=nodes.hips.position.x,savedY=nodes.hips.position.y,savedZ=nodes.hips.position.z
   const launching=gait?.launch??0,braking=gait?.braking??0
   const turning=(gait?.pivot??0)
   if(turning<.015)turnTime=0
   else{
     sign=gait?.direction||sign
     turnTime=Math.min(.99,turnTime+dt*(.87+Math.abs(f.turn)*.285))
   }
   const gestureName=turning>.08?(sign>0?'pivotL':'pivotR'):braking?'halt':'launch'
   const part=turning>.08?turnTime:braking||launching
   const accent=part&&bank[gestureName]?smooth(0,.24,part)*(1-smooth(.66,1,part))*upright*(turning>.08?turning:braking?.61:.52*(.21+.79*fast)):0
   if(accent){
     overlay.cue(gestureName,part,1);overlay.sample()
     for(const name of joints){
       if(/Leg|Foot|Toe/.test(name))continue
       turn[name].slerp(overlay.nodes[name].quaternion,accent)
     }
     nodes.hips.position.x+=overlay.nodes.hips.position.x*accent*.56
   }
   const recoverArms=through*smooth(.16,.97,f.touch??0)
   if(recoverArms>0){
     // Draw the open arms back into the running swing during descent.
     overlay.cue('run',.43+.052*recoverArms,1);overlay.sample()
     for(const name of joints)if(/Arm|Shoulder|Hand/.test(name))turn[name].slerp(overlay.nodes[name].quaternion,.69*recoverArms)
   }
   const wave=smooth(0,.163,f.wave)*(1-smooth(.82,1,f.wave))*(1-f.carry)*(1-vault)
   if(wave>0){
     gesture.cue('wave',f.wave,1);gesture.sample()
     for(const name of ['rightShoulder','rightUpperArm','rightLowerArm','rightHand','chest','upperChest','neck','head','hips','spine','leftUpperArm','leftLowerArm','leftHand']){
       const amount=name==='rightShoulder'?.57:name.startsWith('right')?.12:name.startsWith('left')?.41*(1-move):.67-.32*move
       turn[name].slerp(gesture.nodes[name].quaternion,wave*amount)
     }
     nodes.hips.position.x+=wave*(1-move)*gesture.nodes.hips.position.x
     nodes.hips.position.z+=.018*wave*(1-move)
   }
   balance(nodes.hips.position,f,weight,move,phase)
   look+=(f.look-look)*(1-Math.exp(-dt*9))
   turn.head.premultiply(twist.setFromAxisAngle(v.set(0,1,0),look*.79))
   turn.neck.premultiply(twist.setFromAxisAngle(v,look*.42))
   // Project support at the actual ankle. A material point on the outsole
   // stays still while the heel or toe rolls around it.
   const drop=f.hold?.fall?smooth(tuck?.63:.445,tuck?.925:.703,crossing):f.falling??0
   if(drop){
     const ready=f.touch??0
     const reach=drop*(1-ready)
     const brace=drop*(f.grounded?1-land:smooth(.43,1,ready))
     // Counterbalance the split stride with opposing arms. Keep momentum
     // through the lip. Release each leg into the captured landing before
     // the springs and grounded sole constraints take the load again.
     const guide=(name:string,x:number,y:number,z:number,w:number)=>
       turn[name].slerp(rot.setFromEuler(roll.set(x,y,z,'YXZ')),w)
     for(const [i,s] of sides.entries()){
       const sign=i?-1:1
       guide(s+'UpperLeg',i?-.39:-1.09,0,sign*.056,reach*.91)
       guide(s+'LowerLeg',i?.94:.40,0,sign*.035,reach*.92)
       guide(s+'Foot',i?.61:.23,0,0,reach)
       guide(s+'Toes',i?.61:.23,0,0,reach)
       guide(s+'UpperArm',i?.01:.48,-sign*.14,sign*(.44+.236*reach),drop*.88)
       guide(s+'LowerArm',i?-.73:-.18,0,sign*.59,drop*.86)
       guide(s+'Hand',i?-.53:.22,0,sign*.4,drop*.88)
     }
     guide('spine',.24+.15*ready,.09,0,drop*.88)
     guide('chest',.26+.17*ready,.12,0,drop*.86)
     guide('upperChest',.288+.17*ready,.12,0,drop*.89)
     guide('neck',.273+.046*ready,0,0,drop*.85)
     guide('head',.254-.13*ready,0,0,drop*.85)
     nodes.hips.position.y-=.177*reach+.046*brace
   }
   const stance=f.grounded&&drop?1:1-Math.max(airborne,active?1:0,vault)
   if(stance>0){
     const support=(gait?.supportLag??0)*stance
     nodes.hips.position.y+=support
     let room=Infinity
     for(const [i,s] of sides.entries()){
       fk(s)
       const shoe=turn[s+'Foot']
       const plan=f.sole?.(i,foot.x,foot.z) as FootPlan|undefined
       const goal=goals[i].copy(foot)
       const load=(plan?.load??0)*stance*(1-jumpMotion)
       const guide=(plan?.guide??0)*stance*(1-jumpMotion)
       if(plan&&guide>0){
         const p=plan.pitch
         // The contact patch migrates from the midsole to the raised toe.
         const edge=Math.min(p,.135)
         const shift=.09575*Math.sin(edge)+(edge<0?-.060:.138)*(1-Math.cos(edge))+
           .0912*(Math.sin(p)-Math.sin(edge))+.170*(Math.cos(edge)-Math.cos(p))
         goal.x+=(plan.x-foot.x+(plan.guide??0)*shift*Math.sin(plan.yaw))*stance*(1-jumpMotion)
         goal.z+=(plan.z-foot.z+(plan.guide??0)*shift*Math.cos(plan.yaw))*stance*(1-jumpMotion)
         shoe.slerp(twist.setFromEuler(roll.set(p,plan.yaw,0,'YXZ')),guide)
       }
       const floor=plan?.height??f.feet[i]
       const floorY=floor-sole(shoe)
       const rest=1-smooth(.01,.72,speed)
       const rise=(plan?.clearance??0)*load
       ground[i]=floorY+rise
       const free=(1-guide)*(1-rest)*(1-(plan?.locked?load:0))
       followHip[i]=free
       goal.y=floorY+rise+Math.max(0,foot.y+floor-floorY-rise)*free
       if(jumpMotion)goal.y+=(Math.max(floorY,foot.y+floor)-goal.y)*jumpMotion
       if(f.grounded&&drop){
         goal.y+=(floorY-goal.y)*smooth(.0,.32,drop)
         followHip[i]=0
       }
       if((plan?.locked||rest>0||f.grounded&&drop)&&rise<.004){
         const span=start.distanceTo(knee)+knee.distanceTo(foot)-.002
         const horizontal=(start.x-goal.x)**2+(start.z-goal.z)**2
         const reach=Math.sqrt(Math.max(0,span*span-horizontal))
         const limit=goal.y+reach-start.y
         room=Math.min(room,limit+.16*(1-Math.max(guide,rest)))
       }
     }
     // Anticipate the change of support so the pelvis is already low
     // enough to reach the incoming heel. A swinging ankle never pulls it down.
     const beat=.5+.5*Math.cos(4*Math.PI*(phase+.022-.081*sprint))
     const ceiling=.804+.035*sprint-(.054+.038*sprint)*beat
     const load=move*(1-low)*(1-jumpMotion)
     const lift=clamp(Math.min(room,(ceiling+support-nodes.hips.position.y)*load),-.146,.05)*stance
     nodes.hips.position.y+=lift
     for(const [i,s] of sides.entries()){
       fk(s)
       const goal=goals[i]
       goal.y=Math.max(goal.y+lift*followHip[i],ground[i])
       target.copy(foot).lerp(goal,stance)
       if(target.distanceToSquared(foot)>.0000000001)solve(s,low)
     }
   }
   if(f.hold&&gathered&&!airborneApproach&&f.vault<.069){
     const k=1-smooth(0,.069,f.vault)
     for(const j of gatherArms)j.q.slerp(j.saved,k)
   }
   if(tuck&&f.hold){
     // Retain the original airborne take and flex at the hips. The
     // conservative capsule rises with the shoes, not the actor's head.
     const u=f.vault,entry=tuck.entry,exit=tuck.exit
     const settle=f.hold.fall?exit-.11:Math.min(.63,exit-.11)
     const crop=smooth(0,entry+.045,u)*(1-smooth(settle,1,u))
     const lead=Math.max(.16,entry)
     const bend=smooth(0,lead,u)*(1-smooth(settle-.03,1,u))
     nodes.hips.position.y-=.198*crop
     for(const part of ['spine','chest','upperChest','neck','head']){
       const gain=part==='head'?.055:part==='neck'?.152:.228
       turn[part].premultiply(rot.setFromAxisAngle(v.set(1,0,0),gain*bend))
     }
     for(const [i,s] of sides.entries()){
       const shoe=turn[s+'Foot']
       const k=smooth(i?.073:0,entry+(i?.12:0),u)*(1-smooth(f.hold.fall?exit-(i?.01:.15):i?.648:.552,1,u))
       const swing=rot.setFromEuler(roll.set(i?.48:.11,0,i?-.035:.035,'YXZ'))
       shoe.slerp(swing,k)
       turn[s+'Toes'].slerp(swing,k)
       fk(s)
       target.set(i?-.09:.09,(i?.138:.109)-sole(shoe),i?-.255:.092)
       target.lerp(foot,1-k)
       solve(s)
     }
   }else if(f.hold)contact(nodes.hips.position,f.hold,f.vault,f.time)
   gather(f)
   if(!f.driving&&!f.sit)anatomy.guide(turn,f.hold?.phase==='hang',!!f.hold)
   for(const s of sides){
     relay(s+'HipFold','hips',s+'UpperLeg')
     relay(s+'KneeFold',s+'UpperLeg',s+'LowerLeg')
     relay(s+'ShoulderFold',s+'Shoulder',s+'UpperArm')
     relay(s+'ElbowFold',s+'UpperArm',s+'LowerArm')
     relay(s+'WristFold',s+'LowerArm',s+'Hand')
   }
   root.position.lerp(nodes.hips.position,replace)
   nodes.hips.position.x=savedX;nodes.hips.position.z=savedZ
   nodes.hips.position.y=savedY
   for(const [i,s] of sides.entries()){
     const close=(.07+.61*fast*move)*replace*(1-f.carry)*(1-(i?wave:0))
     if(!f.driving)for(const [k,finger] of ['Index','Middle','Ring','Little'].entries())
       for(const part of ['Proximal','Intermediate','Distal']){
         const j=bones[s+finger+part]
         if(j)j.quaternion.setFromEuler(new T.Euler(0,0,(i?1:-1)*close*(.66+.09*k)))
       }
   }
   for(const n of selected){
     const j=bones[n]
     const parent=turn[j.parent!.name]
     if(parent)rot.copy(parent).invert().multiply(turn[n])
     else rot.copy(turn[n])
     const preserve=f.carry&&/Arm|Hand|Shoulder|Elbow|Wrist/.test(n)?f.carry:0
     j.quaternion.slerp(rot,replace*(1-preserve))
   }
   continuous(dt,!!f.hold&&!tuck&&f.vault>(f.hold.kind==='ledge'?.30:.19)&&!f.hold.release||f.driving&&locked>.97,f.hold?.kind==='ledge'&&f.hold.phase==='approach')
 }
}
