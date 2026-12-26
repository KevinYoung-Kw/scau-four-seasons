// SPDX-License-Identifier: MIT
import {Bone,BufferAttribute,BufferGeometry,Matrix4,Quaternion,Skeleton,SkinnedMesh,Vector3,Mesh,type Group} from 'three'
import type {Portrait} from '../content/portrait'
import type {BodyRig} from './avatar/identity'
import {crownLiner} from './avatar/headwear'
import {eyeCut} from './avatar/retarget'
import {bindHead} from './atelier/model'
import {eyeLevel,proportion,ramp} from './atelier/surface'
import {frameRig} from './atelier/frameRig'
import {collarTravel,studentMorphCount,torso} from './atelier/torso'
import type {Cage} from './atelier/cage'
import type {HeadParts} from './atelier/shapesWire'

/** Resident pools read their source lazily, sometimes long after the player
 * changed figure. Keep one unmounted source for both pools. All attributes,
 * inverse matrices and textures still belong to the original student. */
export function studentPattern({rig}:{rig:BodyRig}){
  const skin=rig.hip.parent as SkinnedMesh
  const source=new SkinnedMesh(skin.geometry,skin.material)
  source.skeleton=new Skeleton(skin.skeleton.bones,skin.skeleton.boneInverses)
  const hip=new Bone()
  source.add(hip)
  return {rig:{...rig,hip}}
}

/** A first-time visitor may skip admission and use the original uniform.
 * Prime the fitted student variants used by the studio, shuttle and friends
 * with the skin and porcelain materials already owned by campus. Include
 * normal attributes: Three otherwise chooses flat shading and discards the
 * morph-normal variant. No extra body is fitted,
 * nothing is attached to the world and no preview is drawn. */
export function studentPrograms(stage:Group,rig:BodyRig){
  const lead=rig.hip.parent,face=stage.getObjectByName('atelier-face')
  if(!(lead instanceof SkinnedMesh)||!(face instanceof SkinnedMesh))return
  const empty=new BufferAttribute(new Float32Array(0),3)
  const layout=()=>new BufferGeometry().setAttribute('position',empty).setAttribute('normal',empty)
  const shirt=layout(),hair=layout()
  shirt.morphAttributes.position=Array(studentMorphCount).fill(empty)
  shirt.morphAttributes.normal=Array(studentMorphCount).fill(empty)
  // The two live hair channels correspond to the helmet and the tucked cut.
  hair.morphAttributes.position=[empty,empty]
  stage.add(new SkinnedMesh(shirt,lead.material),new Mesh(hair,face.material))
  return {shirt,hair}
}

// A studio mannequin scales its entire root. A playable body must still fit
// the seat, controls, feet, hands and collar. Size just the fabric about the
// torso and leg axes. Read the original every time, never the last fitting.
function tailor(rest:BufferGeometry,body:BufferGeometry,build:number){
  const p=body.getAttribute('position'),n=body.getAttribute('normal')
  const P=rest.getAttribute('position'),N=rest.getAttribute('normal'),normal=new Vector3()
  for(let i=0;i<P.count;i++){
    const y=P.getY(i)
    if(y<=.11||y>=1.418)continue
    const x=P.getX(i),z=P.getZ(i)
    const leg=ramp(y,.79,.56)
    const trunk=1-ramp(Math.abs(x),.145,.214)*ramp(y,.635,.716)
    const delta=(build-1)*trunk*ramp(y,.11,.29)*ramp(y,1.418,1.332)
    p.setXYZ(i,x+(x-Math.sign(x)*.114*leg)*delta,y,z+(z-.03-.027*leg)*delta)
    normal.fromBufferAttribute(N,i)
    normal.y*=1+delta
    normal.normalize()
    n.setXYZ(i,normal.x,normal.y,normal.z)
  }
  p.needsUpdate=n.needsUpdate=true
}

// Tuck the crown inside the cycling shell, allowing the ends of tied or
// long hair to hang below the rim. Work once in the liner's local metres;
// its leading edge is raised (see avatar/model.lid). Relative travel lets
// the original strands continue to sway on the uncovered section.
const tilt=.115
function liner(hair:Mesh,centre:Vector3,size:Vector3){
  hair.updateMatrix()
  const rotation=new Quaternion().setFromAxisAngle(new Vector3(1,0,0),tilt)
  const toLiner=new Matrix4().compose(centre,rotation,size).invert().multiply(hair.matrix)
  const fromLiner=toLiner.clone().invert()
  const geometry=hair.geometry,points=geometry.getAttribute('position')
  const tucked=new BufferAttribute(new Float32Array(points.count*3),3)
  const p=new Vector3(),rest=new Vector3()
  for(let i=0;i<points.count;i++){
    rest.fromBufferAttribute(points,i)
    p.copy(rest).applyMatrix4(toLiner)
    const front=Math.max(0,-p.z/(Math.hypot(p.x,p.z)||1))
    const rim=-.011+.097*front
    if(p.y<rim-.052)continue
    const tuck=ramp(p.y,rim-.052,rim-.009)
    const radius=(1-.3*ramp(p.y,.108,.182))/Math.hypot(p.x/.096,p.z/.115)
    const k=1-tuck*Math.max(0,1-radius)
    p.set(p.x*k,Math.min(.139,p.y),p.z*k).applyMatrix4(fromLiner).sub(rest)
    tucked.setXYZ(i,p.x,p.y,p.z)
  }
  geometry.morphTargetsRelative=true
  geometry.morphAttributes.position=[tucked,crownLiner(hair)]
  hair.updateMorphTargets()
}

const fields=Object.keys as (p:Portrait)=>(keyof Portrait)[]
export function playerPortrait(skin:SkinnedMesh,rig:BodyRig,helmet:Mesh,template?:BufferGeometry){
  const shell=helmet.position.clone(),size=helmet.scale.clone()
  const worn=shell.clone(),dome=size.clone()
  let gear=1
  const rest=skin.geometry,cut=torso(rest,true,template),frame=frameRig(skin,true)
  let pattern:BufferGeometry|undefined
  let face:ReturnType<typeof bindHead>|undefined
  let gazeCut:ReturnType<typeof eyeCut>,hairCut:ReturnType<typeof eyeCut>
  let current:Portrait|undefined,source:Cage|undefined,detail=false
  return {
    fit(cage:Cage,p:Portrait,fine:boolean,parts?:HeadParts){
      // A wardrobe change writes a new save object, but should not restart
      // hair physics, allocate another body, or lose the current blink.
      if(current&&cage===source&&detail===fine&&
        (p===current||fields(p).every(k=>k==='attire'||p[k]===current![k]))){
        current=p
        return
      }
      face?.dispose()
      if(p.build!==(current?.build??1)){
        // Refit from the stitched pattern. Reading the uncut scan here
        // would restore its depth on the first build change.
        pattern??=new BufferGeometry()
          .setAttribute('position',cut.geometry.getAttribute('position').clone())
          .setAttribute('normal',cut.geometry.getAttribute('normal').clone())
        tailor(pattern,cut.geometry,p.build)
      }
      // Bake the studio's parent transform into the head only. This preserves
      // its aspect and crown height without moving the eye or hand sockets.
      const dimensions=proportion(p),scale=dimensions.ratio*p.build
      const lift=(eyeLevel+dimensions.lift)*dimensions.bodyY-eyeLevel
      const rise=Math.max(-.018,Math.min(collarTravel,lift-dimensions.lift))
      cut.fit(skin,p,rise)
      frame.fit(p.bodyFrame,rise,p)
      face=bindHead(cage,p,rig,skin,fine,true,{...dimensions,ratio:scale,vertical:scale,lift},rise,parts)
      // The mounting motion is calibrated against the stowed shell.
      // Size the liner while it clears the head. In the fitted frame the
      // lower visor sits above the eye and the chin strap below the jaw.
      const head=scale*p.headSize
      dome.set(size.x*(.5+.5*head),size.y*(.4+.6*head),size.z*(.65+.35*head))
      worn.y=.196-.215*head+.085*dome.y
      worn.z=-.015
      liner(face.hair,worn,dome)
      face.shade(true)
      gazeCut=eyeCut(face.head)
      hairCut=eyeCut(face.hair)
      source=cage;current=p;detail=fine
    },
    pose(time:number,left:number,right:number,yaw:number,pitch:number,blink:number,wearing:number){
      gear=wearing
      frame.pose(left,right)
      face!.pose(yaw*12,pitch*12,blink,0,0,time)
    },
    get hair(){return face?.hair},
    view(near:boolean,covered:boolean,tucked=false){
      face!.head.visible=!covered
      const wornNow=rig.helmet.visible&&!covered?ramp(gear,.56,.95):0
      helmet.position.lerpVectors(shell,worn,wornNow)
      helmet.scale.lerpVectors(size,dome,wornNow)
      helmet.rotation.x=tilt*wornNow
      face!.hair.morphTargetInfluences![0]=wornNow
      face!.hair.morphTargetInfluences![1]=tucked&&!covered?1-wornNow:0
      face!.hair.visible=!covered
      // The eye camera alone loses face and hair. They remain available
      // to light-space shadow passes and reflections in the same frame.
      gazeCut(near);hairCut(near)
    },
    dispose(){
      face?.dispose()
      helmet.position.copy(shell);helmet.scale.copy(size);helmet.rotation.x=0
      frame.dispose()
      cut.fit(skin)
      pattern?.dispose()
      cut.dispose()
    }
  }
}
