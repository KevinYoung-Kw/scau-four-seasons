// SPDX-License-Identifier: MIT
import {BufferAttribute,Vector3,type BufferGeometry,type SkinnedMesh} from 'three'
import type {Portrait} from '../../content/portrait'
import {neckline,prepareBody} from './join'
import {ramp} from './surface'
import {frameMorph,frameOffset,frameWeight} from './figure'

type Fit=Partial<Pick<Portrait,'shoulders'|'scapula'|'shoulderSlope'|'strength'|'waist'|'posture'|'chestDepth'|'bodyFrame'>>
type Shape={
  key:keyof Fit|'collarRise'
  axis:0|1|2
  offset(x:number,y:number,z:number):number
}

// Blend over the deltoid cap. The folds in front of and behind the
// shoulder are shared by torso and arm bones. Moving the entire sleeve
// across those creases can reverse small faces when both arms reach out.
function cap(x:number,y:number,z:number){
  const depth=ramp(z,.003,.075)*ramp(z,.162,.083)
  const armpit=ramp(y,1.37,1.29)*ramp(Math.abs(x),.22,.18)
  return (depth+(1-depth)*ramp(y,1.422,1.488))*(1-armpit)
}

// Rest coordinates of the campus body in metres. +Z is the back. Work
// from position rather than UV or sleeve ids so split seam vertices agree.
// Fade into the upper arm before the elbow and pin the welded collar.
const shapes:Shape[]=[
  {
    key:'shoulders',axis:0,
    offset:(x,y,z)=>.023*Math.sign(x)*ramp(Math.abs(x),.068,.247)
      *ramp(y,1.2,1.35)*ramp(y,1.48,1.422)*cap(x,y,z)
  },
  {
    key:'scapula',axis:2,
    offset(x,y,z){
      const side=Math.abs(x)
      const back=ramp(z,.055,.138)*ramp(y,1.11,1.275)*ramp(y,1.46,1.36)*ramp(side,.17,.104)
      if(!back)return 0
      // Two oblique shoulder blades, tapering towards the spine below
      // the armholes. Leave the sternum and the outside of each arm alone.
      const dx=(side-.096-.46*(y-1.298))/.088,dy=(y-1.298)/.131
      const blade=ramp(dx*dx+dy*dy,1,0)
      return back*(.008+.012*blade)*(.65+.35*ramp(side,.012,.064))
    }
  },
  {
    key:'shoulderSlope',axis:1,
    offset:(x,y,z)=>-.020*ramp(Math.abs(x),.074,.244)
      *ramp(y,1.2,1.405)*ramp(y,1.48,1.431)*cap(x,y,z)
  },
  {
    // Fill out the rib cage, upper arm and quad about their own axes.
    // No change to the length of a limb or a grafted head's neckline.
    key:'strength',axis:2,
    offset(x,y,z){
      const flank=ramp(Math.abs(x),.142,.222)
      const pec=ramp(y,1.114,1.276)*ramp(y,1.438,1.309)
      const arm=ramp(y,1.006,1.196)*ramp(y,1.42,1.298)
      const quad=ramp(y,.452,.637)*ramp(y,.86,.729)
      return .139*pec*(z-.03)*(1-flank)+.16*arm*(z-.065)*flank+.123*quad*(z-.042)
    }
  },
  {
    key:'waist',axis:2,
    offset(x,y,z){
      const middle=ramp(y,.842,1.002)*ramp(y,1.252,1.048)*ramp(Math.abs(x),.212,.135)
      return middle*(z-.044)*.191
    }
  },
  {
    // Rolling the shoulder girdle opens the sternum and retracts the
    // deltoids together. The hand, collar and pelvis remain anchored.
    key:'posture',axis:2,
    offset(x,y,z){
      const side=ramp(Math.abs(x),.065,.19)
      const chest=ramp(y,1.051,1.32)*ramp(y,1.454,1.381)
      return chest*(.037*side-.017-.006*ramp(z,.092,.17))
    }
  },
  {
    // The outward arc of a clothed chest. Cross the centreline smoothly,
    // fading before the armholes. Leaves the back and the waist unchanged.
    key:'chestDepth',axis:2,
    offset(x,y,z){
      const chest=ramp(y,1.058,1.248)*ramp(y,1.431,1.257)
      return -.020*chest*ramp(Math.abs(x),.155,.066)*ramp(z,.015,-.074)
    }
  }
]

// The player keeps a fixed physical crown and eye socket. In the workshop
// stature is instead applied to the whole body. Give the playable skin a
// separate shoulder height channel so that the distance from jaw to collar
// remains identical in both views. It is applied AFTER the garment shader.
export const collarTravel=.055
// Includes collar rise and the final frame field.
export const studentMorphCount=shapes.length+2
const collar:Shape={
  key:'collarRise',axis:1,
  offset:(x,y)=>collarTravel*ramp(y,1.128,1.469)*ramp(Math.abs(x),.282,.089)
}

function amount(p:Fit,key:Shape['key'],rise=0){
  if(key==='collarRise')return rise/collarTravel
  const v=p[key]??0
  return Number.isFinite(v)?Math.min(1,Math.max(-1,v)):0
}

/** Apply to a fresh RGBA tailoring pass for an exported outfit. Evaluate
 * the same rest-space field as the live mesh, never the clothed positions. */
export function bakeTorso(g:BufferGeometry,p:Fit,cut:Float32Array){
  const src=g.getAttribute('position')
  if(cut.length<src.count*4)throw Error('裁片坐标不足')
  for(const shape of shapes){
    const w=amount(p,shape.key)
    if(!w)continue
    const d=g.morphAttributes.position?.find(v=>v.name===shape.key)
    for(let i=0;i<src.count;i++){
      const delta=d?d.getComponent(i,shape.axis):Math.fround(shape.offset(src.getX(i),src.getY(i),src.getZ(i)))
      if(delta)cut[i*4+shape.axis]+=w*delta
    }
  }
  const w=frameWeight(p.bodyFrame)
  if(!w)return
  const d=g.morphAttributes.position?.find(v=>v.name==='bodyFrame'),v=new Vector3()
  for(let i=0;i<src.count;i++){
    if(d)v.fromBufferAttribute(d,i)
    else frameOffset(src.getX(i),src.getY(i),src.getZ(i),v)
    for(let j=0;j<3;j++)cut[i*4+j]+=w*Math.fround(v.getComponent(j))
  }
}

// Identical, unedited clones of a decoded campus skin all use the same
// rest-space fields. Geometry, draw ranges, joints, weight arrays and any
// subsequent tailoring stay private. Never key by vertex count or model id.
const fields=new WeakMap<BufferGeometry,ReturnType<typeof morphs>>()
function morphs(geometry:BufferGeometry,channels:Shape[]){
  const pos=geometry.getAttribute('position'),normal=geometry.getAttribute('normal')
  const positions:BufferAttribute[]=[],normals:BufferAttribute[]=[]
  const n=new Vector3(),gradient=new Vector3(),a=new Vector3(),b=new Vector3()
  for(const {key,axis,offset} of channels){
    const d=new BufferAttribute(new Float32Array(3*pos.count),3)
    const dn=new BufferAttribute(new Float32Array(3*pos.count),3)
    d.name=dn.name=key
    for(let i=0;i<pos.count;i++){
      const y=pos.getY(i)
      // Each field has its own range. Waist and thigh extend below the
      // shoulder masks, and collarRise must include the welded rim itself.
      if(y<.45||y>1.495)continue
      const x=pos.getX(i),z=pos.getZ(i),value=offset(x,y,z)
      if(!value)continue
      d.setComponent(i,axis,value)
      // For F(v) = v + e_axis d(v), the inverse-transpose is a single
      // rank-one correction. Fit both signs about the original normal to
      // preserve smoothing across UV islands and exact neutral shading.
      const h=.0005
      gradient.set(offset(x+h,y,z)-offset(x-h,y,z),offset(x,y+h,z)-offset(x,y-h,z),
        offset(x,y,z+h)-offset(x,y,z-h)).multiplyScalar(.5/h)
      n.fromBufferAttribute(normal,i).normalize()
      const k=gradient.getComponent(axis),u=n.getComponent(axis)
      a.copy(n).addScaledVector(gradient,-u/(1+k)).normalize()
      b.copy(n).addScaledVector(gradient,u/(1-k)).normalize()
      a.sub(b).multiplyScalar(.5)
      dn.setXYZ(i,a.x,a.y,a.z)
    }
    positions.push(d)
    normals.push(dn)
  }
  const [body,bodyNormal]=frameMorph(geometry)
  positions.push(body)
  normals.push(bodyNormal)
  return {positions,normals}
}

/** One crop per body. Only playable, known-identical templates share the
 * read-only morph fields. Generic or imported meshes always compute theirs. */
export function torso(source:BufferGeometry,playable=false,pattern?:BufferGeometry){
  const channels=playable?[...shapes,collar]:shapes
  const key=playable?pattern:undefined
  const geometry=prepareBody(source,key)
  geometry.setDrawRange(0,neckline(geometry).count)
  let shared=key&&fields.get(key)
  if(!shared){
    shared=morphs(geometry,channels)
    if(key)fields.set(key,shared)
  }
  geometry.morphTargetsRelative=true
  geometry.morphAttributes.position=shared.positions.slice()
  geometry.morphAttributes.normal=shared.normals.slice()
  let disposed=false
  return {
    geometry,
    fit(skin:SkinnedMesh,p?:Fit,rise=0){
      const next=p?geometry:source
      if(skin.geometry!==next||p&&!skin.morphTargetInfluences){
        skin.geometry=next
        skin.morphTargetDictionary=undefined
        skin.morphTargetInfluences=undefined
        skin.updateMorphTargets()
      }
      if(p){
        for(let i=0;i<channels.length;i++)skin.morphTargetInfluences![i]=amount(p,channels[i].key,rise)
        skin.morphTargetInfluences![channels.length]=frameWeight(p.bodyFrame)
      }
    },
    dispose(){
      if(!disposed)geometry.dispose()
      disposed=true
    }
  }
}
