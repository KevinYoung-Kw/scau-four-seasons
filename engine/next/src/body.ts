// SPDX-License-Identifier: MIT
// The motion graph works in a +Z-forward space with relative bone offsets.
// Wushan BodyRig expects absolute transforms in a -Z-forward rig. Convert
// at the skin boundary for actions that use the contact rig.
import {Bone,Group,Quaternion,Vector3,type SkinnedMesh} from 'three'
import {makeHuman} from '../../src/view/avatar/human'
import type {BodyRig} from '../../src/view/avatar/identity'
import type {Cage} from '../../src/view/atelier/cage'
import {basePortrait,type Portrait} from '../../src/content/portrait'
import type {TravelState} from '../../src/kernel/protocol'
import {playerHeight} from '../../src/systems/playerPortrait'
import {campusScale as size} from './locomotion'
import {masked} from '../../src/systems/persona'
import type {PoseFrame} from './pose'
import {rig} from './hardpoints'
import {greeting} from './posture'
import controls from '../data/controls.json'

export type CampusBody={body:ArrayBuffer,atelier?:Cage}
export function makeControls(){
 const group=new Group(),links:Bone[]=[]
 for(const [name,parent,x,y,z] of controls as [string,number,number,number,number][]){
   const link=new Bone()
   link.name=name
   link.position.set(x,y,z)
   ;(links[parent]??group).add(link)
   links.push(link)
 }
 return group
}
const looks:Portrait['look'][]=['ning','jun','qiao','lin','ning','lin','qiao','jun','ning']
const styles:Portrait['style'][]=['tail','crop','bob','wave','knot','part','lob','sweep','braid']
const kits=['mist','pine','kapok','relay','scholar','court','varsity','sprig','trail'] as const
const frame=new Quaternion(0,1,0,0)
const down=new Vector3(0,-1,0)
// So7 column axis and wheel plane in the receiving (-Z forward) frame.
const column=new Vector3(...rig.controls.axis).applyQuaternion(frame).normalize()
const ratio=rig.limits.handwheelRatio
const handles=rig.controls.grips.map(p=>new Vector3(...p).sub(new Vector3(...rig.controls.center)).applyQuaternion(frame))
const wheelPlane=new Quaternion().setFromAxisAngle(new Vector3(1,0,0),Math.atan2(column.z,column.y))
export function campusSkin(model:Group,data:CampusBody,id:number){
 const fitting:{before?:()=>void}={}
 const human=makeHuman(data.body,()=>fitting.before?.())
 const rig:BodyRig=human.rig
 const base=basePortrait(looks[id%looks.length])
 // A resident's 164 cm preset lowers the face by ~90 mm on the player
 // skeleton, but the collar can follow by only 18 mm. Use the same body
 // pattern as the fitting room. Actor scale is already applied to the root.
 if(!id){
   base.height=playerHeight
   base.shoulderSlope=-.32
   base.shoulders=.13
   base.posture=.20
 }
 base.style=styles[id%styles.length]
 human.root.scale.setScalar(size)
 human.root.quaternion.copy(frame)
 rig.helmet.visible=rig.phone.visible=false
 const driven=new Map<string,Bone>()
 model.traverse(j=>{if(j instanceof Bone)driven.set(j.name,j)})
 const source=(s:string)=>driven.get(s)!
 // In the project skin all links are siblings. Compute the tree transform
 // without camera, seat tilt, NPC scale or the actor's world yaw.
 const origin=source('origin')
 const links=Array.from(driven.values())
 const direction=new Vector3(),axes=new Vector3(),turn=new Quaternion(),q=new Quaternion()
 const write=(name:keyof BodyRig,j:Bone)=>{
   const bone=rig[name]
   bone.position.setFromMatrixPosition(j.matrixWorld).applyQuaternion(frame).divideScalar(size)
   bone.quaternion.setFromRotationMatrix(j.matrixWorld).premultiply(frame).multiply(frame)
   return bone
 }
 const align=(a:Bone,b:Bone,len:number)=>{
   axes.subVectors(b.position,a.position)
   a.scale.y=axes.length()/len
   axes.normalize()
   turn.setFromUnitVectors(direction.copy(down).applyQuaternion(a.quaternion),axes)
   a.quaternion.premultiply(turn)
 }
 const spine=source('spine'),hips=source('hips'),chest=source('chest'),upperChest=source('upperChest'),head=source('head'),neck=source('neck')
 const sides=(['L','R'] as const).map((k,i)=>{
   const prefix=i?'right':'left'
   const get=(key:string)=>source(prefix+key)
   const hip=get('UpperLeg'),shin=get('LowerLeg'),foot=get('Foot')
   const arm=get('UpperArm'),lower=get('LowerArm'),hand=get('Hand')
   const bridge=(link:Bone,a:Bone,b:Bone,at:Bone)=>{
     link.position.copy(at.position)
     link.quaternion.slerpQuaternions(a.quaternion,b.quaternion,.5)
     link.scale.y=(a.scale.y+b.scale.y)/2
   }
   const curl=new Vector3(0,0,i?-1:1)
   const delta=new Vector3(),sign=i?1:-1
   // Mint's thumb faces the hub. Bias the heel of the hand to follow
   // the curved tube, so the little finger can close behind the rim.
   const rest=wheelPlane.clone().multiply(q.setFromAxisAngle(curl,.036))
     .multiply(q.setFromAxisAngle(delta.set(1,0,0),.143))
     .multiply(q.setFromAxisAngle(delta.set(0,sign,0),.122))
   const roll=new Quaternion(),wrap=new Quaternion()
   const lateral=new Vector3(0,0,sign),sleeve=new Quaternion()
   // Fit the Mint heel (-39 mm) and toe (+213 mm) to the contact hull
   // of the gait. Shift the skin in bind space, leaving both the ankle
   // and its tracked target fixed for pedals, seats and handoffs.
   const shoe=rig[`foot${k}`],skeleton=(shoe.parent as SkinnedMesh).skeleton
   const slot=skeleton.bones.indexOf(shoe)
   const inverse=skeleton.boneInverses[slot].clone()
   for(let j=2;j<16;j+=4)inverse.elements[j]*=.912
   inverse.elements[14]+=.0245/size
   skeleton.boneInverses[slot]=inverse
   return (f:PoseFrame)=>{
     const thigh=write(`thigh${k}`,hip),calf=write(`shin${k}`,shin),shoe=write(`foot${k}`,foot)
     align(thigh,calf,human.sizes.thigh);align(calf,shoe,human.sizes.shin)
     bridge(rig[`knee${k}`],thigh,calf,calf)
     const upper=write(`arm${k}`,arm),fore=write(`sleeve${k}`,lower),palm=write(`hand${k}`,hand)
     // Rebuild the collar in the receiving bind frame. Preserve moving
     // clavicles and the original wrist endpoint at grips and ledges.
     const load=Math.min(1,Math.max(f.carry,f.sit,f.reachWeight??0,f.closeWeight??0,
       f.driving?(f.transfer??1)*7:0,Math.min(f.vault,1-f.vault)*8))
     // Use the receiving bind's actual acromion (1.365 - 1.154 m).
     // Do not bake a lowered shoulder into every atelier portrait.
     const narrow=1-fitted.bodyFrame
     const hello=i?greeting(f.wave)*(1-load):0
     delta.set(sign*(.192+.003*narrow),.211+.004*narrow+.015*hello,.029-.022*hello).applyQuaternion(rig.thorax.quaternion)
       .add(rig.thorax.position).sub(upper.position)
     upper.position.addScaledVector(delta,1-.20*load)
     fore.position.addScaledVector(delta,.74-.38*load)
     palm.position.addScaledVector(delta,.44*(1-load))
     // The steering control drives a wrist, while the skin closes around
     // a grip between the thumb pad and middle finger. Fit that centre
     // to the rim in column space, including the twist of the wheel.
     let touch=0
     if(f.driving&&!f.passenger&&!f.rear&&!f.openMount&&!f.mountHands&&f.wheel){
       const t=Math.min(1,Math.max(0,((f.transfer??1)-.80)/.17))
       const door=-sign===(f.side??1)?f.closeWeight:f.reachWeight
       touch=t*t*(3-2*t)*f.sit*(1-(door??0))
       roll.setFromAxisAngle(column,f.steer*ratio)
       wrap.multiplyQuaternions(roll,rest)
       axes.copy(handles[i]).applyQuaternion(roll)
         .add(delta.fromArray(f.wheel).applyQuaternion(frame)).divideScalar(size)
       axes.sub(delta.set(-sign*.0364,-.0655,0).applyQuaternion(wrap))
       palm.position.lerp(axes,touch)
       palm.quaternion.slerp(wrap,touch)
     }
     align(upper,fore,human.sizes.arm);align(fore,palm,human.sizes.sleeve)
     // A half-way slerp flips at overhead reach. Sweep the sleeve seam
     // around the outside of the chest, leaving the arm twist in the arm.
     const socket=rig[`shoulder${k}`]
     socket.position.copy(upper.position)
     direction.copy(down).applyQuaternion(upper.quaternion)
       .applyQuaternion(q.copy(rig.thorax.quaternion).invert())
     const lift=Math.max(0,(direction.y+.92)/1.92)
     const flex=Math.acos(Math.max(-1,Math.min(1,-direction.y)))
     sleeve.setFromAxisAngle(lateral,flex)
     axes.copy(down).applyQuaternion(sleeve)
     turn.setFromUnitVectors(axes,direction)
     sleeve.premultiply(turn).premultiply(rig.thorax.quaternion)
     const up=Math.min(1,lift*1.5)
     upper.quaternion.slerp(sleeve,up*up*(3-2*up))
     socket.quaternion.slerpQuaternions(rig.thorax.quaternion,upper.quaternion,.46)
     socket.quaternion.slerp(q.setFromAxisAngle(lateral,.24+flex*.52).premultiply(rig.thorax.quaternion),up)
     const raised=Math.max(0,direction.y)
     if(raised>0){
       axes.subVectors(palm.position,fore.position).normalize()
       turn.setFromUnitVectors(direction.copy(down).applyQuaternion(upper.quaternion),axes)
       fore.quaternion.slerp(turn.multiply(upper.quaternion),raised*raised*(3-2*raised))
     }
     bridge(rig[`elbow${k}`],upper,fore,fore)
     bridge(rig[`wrist${k}`],fore,palm,palm)
     // Extend the pads on broad masonry. Preserve a hooked grip on
     // thin rails, where the fingers have room below the top surface.
     const flat=f.hold?.kind==='ledge'&&!f.hold.over?
       Math.min(1,f.vault*5,Math.max(0,(.779-f.vault)*10))*(1-f.hold.release):0
     const grip=Math.min(1,Math.max(f.carry,f.passenger?0:f.driving?f.sit:0,f.vault>0?.36*(1-flat):0))
     const finger=rig[`fingers${k}`],tips=rig[`tips${k}`]
     finger.position.set(0,-.081,0).applyQuaternion(palm.quaternion).add(palm.position)
     const open=.12-.211*hello-.252*flat
     finger.quaternion.copy(palm.quaternion).multiply(q.setFromAxisAngle(curl,open+.68*grip-.139*touch))
     tips.position.set(0,-.033,0).applyQuaternion(finger.quaternion).add(finger.position)
     tips.quaternion.copy(finger.quaternion).multiply(q.setFromAxisAngle(curl,open+.87*grip-.008*touch))
     const thumb=touch?delta.set(-sign*.0017,.0047,0).multiplyScalar(touch).applyQuaternion(palm.quaternion):undefined
     human.grip[i](grip,false,f.dt,palm.position,palm.quaternion,undefined,thumb,0,undefined,0,(1-load)*(1-.74*hello))
     return touch
   }
 })
 // Fit after calibrating the feet. The atelier may swap between a
 // narrow and a broad frame, each with its own inverse-bind array.
 const home=kits[id%kits.length]
 human.setPortrait(data.atelier,base,!id)
 rig.helmet.visible=false
 human.setOutfit(home)
 let kit=0,first=false,shape=''
 type Student=Pick<TravelState,'playerPortrait'|'appearance'>
 let fitted:Portrait=base,worn:Student['appearance']
 let suit:NonNullable<Student['appearance']>['outfit']=home
 function customize(close:boolean,outfit:number,tail:number,morphs:Record<string,number>,state?:Student){
   if(first!==close){human.firstPerson(first=close);rig.helmet.visible=false}
   if(state){
     // A committed wardrobe edit replaces the save object. A camera
     // update must never re-create the face or undo a committed style.
     const p=state.playerPortrait??base,clothes=state.appearance
     const next=clothes?.outfit??(p.attire==='authored'?home:p.attire)
     if(fitted!==p){
       fitted=p
       human.setPortrait(data.atelier,p,!id)
       rig.helmet.visible=false
     }
     if(worn!==clothes||suit!==next){
       worn=clothes;suit=next
       human.setOutfit(next,clothes)
       human.setLine(clothes?.reel??false)
       human.setMask(clothes?masked(clothes):false,clothes?.maskStyle)
       rig.helmet.visible=false
     }
     return
   }
   if(kit!==outfit)human.setOutfit((kit=outfit)?'varsity':'mist')
   const key=[tail,...Object.values(morphs)].join('/')
   if(data.atelier&&key!==shape){
     shape=key
     human.setPortrait(data.atelier,{...base,spacing:morphs.eyeSpan??0,browArch:morphs.browArch??0,
       jaw:morphs.jawWidth??0,cheeks:morphs.cheekFullness??0,volume:tail-1})
     rig.helmet.visible=false
   }
 }
 return {human,fitting,customize,apply(f:PoseFrame){
   for(const j of links){
     j.updateMatrix()
     if(j===origin)j.matrixWorld.copy(j.matrix)
     else j.matrixWorld.multiplyMatrices(j.parent!.matrixWorld,j.matrix)
   }
   write('hip',hips)
   write('spine',spine).position.copy(rig.hip.position)
   // Mint's thorax pivot sits 254 mm above the pelvis. Copying the
   // source chest origin stretches the waist and drives the collar into
   // the chin. Rebuild the torso at its own rest lengths.
   const thorax=write('thorax',chest)
   thorax.position.set(0,.254,0).applyQuaternion(rig.spine.quaternion).add(rig.spine.position)
   thorax.quaternion.slerp(q.setFromRotationMatrix(upperChest.matrixWorld).premultiply(frame).multiply(frame),.55)
   const neckBone=write('neck',neck)
   neckBone.position.set(0,.302,.001).applyQuaternion(thorax.quaternion).add(thorax.position)
   const skull=write('head',head)
   skull.position.set(0,.105,-.014).applyQuaternion(neckBone.quaternion).add(neckBone.position)
   const left=sides[0](f),right=sides[1](f)
   human.strain.sample(rig.hip.quaternion,thorax.quaternion,rig.armL.quaternion,rig.armR.quaternion,0)
   const blink=Math.max(0,1-Math.abs((f.time+id*.79)%4.3-2.4)*11)
   human.setEyes(-.12*f.look,0,blink)
   // Prevent the wardrobe's body fit from shortening a loaded forearm.
   human.posePortrait(f.time,left,right,+rig.helmet.visible)
 }}
}
