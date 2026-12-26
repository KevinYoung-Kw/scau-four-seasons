// SPDX-License-Identifier: MIT
// CC0 Mint rest pose. See docs/avatar.md and scripts/avatar/pack.py.
import {
  Bone, BufferAttribute, BufferGeometry, Group, Matrix4, Mesh, MeshStandardMaterial,
  Quaternion, Skeleton, SkinnedMesh, SRGBColorSpace, Texture, Vector3
} from 'three'
import type {Portrait} from '../../content/portrait'
import type {Cage} from '../atelier/cage'
import type {HeadParts} from '../atelier/shapesWire'
import {complexion} from '../atelier/fibre'
import {playerPortrait} from '../playerPortrait'
import {sockets} from './sockets'
import {groom} from './groom'
import {fingers} from './digits'
import {fitHands} from './grip'
import {headSlot} from './headwear'
import type {Separates,HeadStyle} from '../../systems/garments'
import { outfit,outfitId,type AvatarOutfit } from './outfit'
import {equipment} from './equipment'
import {reflectionPose} from '../reflection'
import { parts, type Part, type Side, accessories } from './model'
import type { Point } from './geometry'
import {anatomy as target,type AvatarModel,type ModelAdapter} from './identity'
export type {AvatarModel,FaceExpression,ModelAdapter} from './identity'
const v=(x=0,y=0,z=0)=>new Vector3(x,y,z)
const ramp=(x:number,a:number,b:number)=>{
  const r=Math.max(0,Math.min(1,(x-a)/(b-a)))
  return r*r*(3-2*r)
}
const sub=(a:Point,b:Point)=>v(...a).sub(v(...b))

/** Find each arm by connectivity below the underarm. Index seams on the
 * original UV islands coincide spatially but have separate vertex IDs. */
function seams(raw:Int16Array,pos:Float32Array,index:Uint16Array,normals:Int8Array){
  const n=pos.length/3,parent=new Uint16Array(n),welded=new Uint16Array(n)
  const key=new Map<number,number>()
  const leader=(i:number)=>{
    while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}
    return i
  }
  for(let i=0;i<n;i++){
    const k=raw[3*i]+65536*raw[3*i+1]+4294967296*raw[3*i+2]
    welded[i]=parent[i]=key.get(k)??i
    key.set(k,welded[i])
  }
  for(let i=0;i<index.length;i+=3){
    for(let e=0;e<3;e++){
      const a=index[i+e],b=index[i+(e+1)%3]
      if(pos[3*a+1]<1.19&&pos[3*b+1]<1.19)parent[leader(a)]=leader(b)
    }
  }
  const fingers=new Set<number>()
  for(let i=0;i<n;i++)if(Math.abs(pos[3*i])>.28&&pos[3*i+1]<.98)fingers.add(leader(i))
  // Diffuse only at the armpit, where an x/y cutoff tears the high-density
  // UV seams apart as soon as the player lifts an arm above the head.
  const weight=new Float32Array(n),scratch=new Float32Array(n)
  const handSeams=new Map<number,number[]>()
  const patch:number[]=[],adjacent=new Map<number,Set<number>>()
  for(let i=0;i<n;i++){
    const x=Math.abs(pos[3*i]),y=pos[3*i+1]
    if(y<1.19)weight[i]=fingers.has(leader(i))?1:0
    else{
      const inner=.174-.046*ramp(y,1.198,1.349)
      weight[i]=ramp(x,inner-.024,inner+.039)*(1-ramp(y,1.319,1.445))
    }
    const root=welded[i]
    if(root!==i&&x>.223&&y>.7&&y<.927){
      const ids=handSeams.get(root)??[root]
      ids.push(i);handSeams.set(root,ids)
    }
    if(welded[i]===i&&x>.111&&y>1.154&&y<1.468){
      patch.push(i)
      adjacent.set(i,new Set())
    }
  }
  for(let i=0;i<index.length;i+=3){
    for(let e=0;e<3;e++){
      const a=welded[index[i+e]],b=welded[index[i+(e+1)%3]]
      if(a===b)continue
      adjacent.get(a)?.add(b);adjacent.get(b)?.add(a)
    }
  }
  // UV boundaries on the back of each hand have split normals. Share
  // the lighting there, retaining opposing surfaces in the finger gaps.
  const mean=v(),sample=v()
  for(const ids of handSeams.values()){
    mean.set(0,0,0)
    for(const i of ids)mean.add(sample.fromArray(normals,i*3))
    mean.normalize()
    if(ids.some(i=>mean.dot(sample.fromArray(normals,i*3))<68))continue
    mean.multiplyScalar(127).round()
    for(const i of ids)mean.toArray(normals,i*3)
  }
  for(let pass=0;pass<12;pass++){
    for(const i of patch){
      let sum=0,degree=0
      for(const j of adjacent.get(i)!){
        const dx=pos[3*i]-pos[3*j],dy=pos[3*i+1]-pos[3*j+1],dz=pos[3*i+2]-pos[3*j+2]
        const k=1/Math.sqrt(dx*dx+dy*dy+dz*dz+.000016)
        sum+=weight[j]*k
        degree+=k
      }
      scratch[i]=degree>0?weight[i]*.27+.73*sum/degree:weight[i]
    }
    for(const i of patch)weight[i]=scratch[i]
  }
  for(let i=0;i<n;i++)weight[i]=weight[welded[i]]
  return weight
}

function landmark(at:Point,axis?:Vector3,length?:number,yaw=0,stretch=1){
  const q=new Quaternion().setFromAxisAngle(v(0,1,0),yaw)
  if(axis){
    const y=axis.clone().negate().normalize(),z=v().crossVectors(v(1,0,0),y).normalize()
    q.setFromRotationMatrix(new Matrix4().makeBasis(v().crossVectors(y,z),y,z))
  }
  const sy=axis&&length?axis.length()/length:stretch
  return new Matrix4().compose(v(...at),q,v(1,sy,1)).invert()
}

function skin(data:ArrayBuffer){
  if(data.byteLength!==488017)throw new Error('角色数据长度错误，请检查解压与打包版本')
  const [n,count]=new Uint32Array(data,0,2)
  if(n!==12624||count!==57054)throw new Error('角色网格与当前骨架不匹配')
  let cursor=8
  const raw=new Int16Array(data,cursor,n*3);cursor+=n*6
  const normals=new Int8Array(data.slice(cursor,cursor+n*3));cursor+=n*3
  const uv=new Uint16Array(data,cursor,2*n);cursor+=n*4
  const index=new Uint16Array(data,cursor,count);cursor+=count*2
  const pos=new Float32Array(n*3)
  let base=Infinity,height=-Infinity
  for(let i=1;i<raw.length;i+=3){base=Math.min(base,raw[i]);height=Math.max(height,raw[i])}
  const scale=1.76/(height-base)
  for(let i=0;i<n;i++){
    pos[3*i]=-raw[3*i]*scale;pos[3*i+1]=(raw[3*i+1]-base)*scale;pos[3*i+2]=-raw[3*i+2]*scale
    normals[3*i]*=-1;normals[3*i+2]*=-1
  }
  const patch=groom(sockets(pos,normals,uv,index))
  const vertices=patch.pos.length/3
  const sleeve=new Float32Array(vertices)
  sleeve.set(seams(raw,pos,index,patch.normals))
  const weights=new Float32Array(4*vertices),joints=new Uint8Array(4*vertices)
  const ids=Object.fromEntries(parts.map((p,i)=>[p,i])) as Record<Part,number>
  for(let i=0;i<n;i++){
    const side:Side=pos[3*i]<0?'L':'R'
    const x=Math.abs(pos[3*i]),y=pos[3*i+1]
    let k=i*4
    function add(part:Part,w:number){
      if(w<=0)return
      joints[k]=ids[part];weights[k++]=w
    }
    function pair(a:Part,b:Part,t:number){add(a,1-t);add(b,t)}
    function joint(a:Part,hinge:Part,b:Part,y:number,width:number){
      const t=ramp(Math.abs(y),0,width)
      add(y>0?a:b,t);add(hinge,1-t)
    }
    if(y<1.154&&sleeve[i]>.5){
      if(y<.813){
        const curl=ramp(.81-y,0,.046)
        pair(`fingers${side}`,`tips${side}`,curl)
      }else if(y<.844)pair(`fingers${side}`,`hand${side}`,ramp(y,.813,.844))
      else if(y<.945)pair(`hand${side}`,`wrist${side}`,ramp(y,.861,.94))
      else if(y<1.04)pair(`wrist${side}`,`sleeve${side}`,ramp(y,.949,1.037))
      else joint(`arm${side}`,`elbow${side}`,`sleeve${side}`,y-1.105,.064)
    }else if(y<.32)pair(`foot${side}`,`shin${side}`,ramp(y,.113,.203))
    else if(y<.66)joint(`thigh${side}`,`knee${side}`,`shin${side}`,y-.489,.102)
    else if(y<.92){
      const w=ramp(y,.654,.917)*(1-.55*ramp(x,.072,.189))+.55*ramp(x,.072,.189)*ramp(y,.79,.92)
      const inner=.5*(1-ramp(x,.001,.068))*ramp(y,.671,.757)
      add('hip',w)
      add(`thigh${side}`,(1-w)*(1-inner))
      add(side==='R'?'thighL':'thighR',(1-w)*inner)
    }else if(y<1.037)pair('hip','spine',ramp(y,.918,1.037))
    else if(y<1.154)pair('spine','thorax',ramp(y,1.037,1.154))
    else if(y<1.445){
      const w=sleeve[i],mid=1.33*w*(1-w)
      add('thorax',1-w-mid*.5)
      add(`shoulder${side}`,mid)
      if(y<1.169&&w>.5){
        const overlap=ramp(y,1.141,1.169)
        add(`arm${side}`,(w-mid*.5)*overlap)
        add(`elbow${side}`,(w-mid*.5)*(1-overlap))
      }else add(`arm${side}`,w-mid*.5)
    }else{
      // Chin and jaw are rigid with the cranium. At the back, spread the
      // rotation over the nape. A single horizontal cutoff distorts the
      // chin every time the gaze crosses a shoulder.
      const jaw=ramp(-pos[3*i+2],.013,.075)
      const skull=ramp(y,1.504-.041*jaw,1.585-.074*jaw)
      const neck=ramp(y,1.445,1.527)*(1-skull)
      add('thorax',1-skull-neck)
      add('neck',neck)
      add('head',skull)
    }
  }
  for(let i=n;i<vertices;i++){
    joints[4*i]=ids.head
    weights[4*i]=1
  }
  const g=new BufferGeometry()
  const shaped=fingers(raw,patch,sleeve,joints,weights)
  // The sealed hand pass owns these arrays. Bind them without another
  // copy of the packed mesh for each player or wardrobe preview.
  g.setIndex(new BufferAttribute(shaped.index,1))
  g.setAttribute('position',new BufferAttribute(shaped.pos,3))
  g.setAttribute('normal',new BufferAttribute(shaped.normal,3,true))
  g.setAttribute('uv',new BufferAttribute(shaped.uv,2,true))
  g.setAttribute('sleeve',new BufferAttribute(shaped.sleeve,1))
  g.setAttribute('skinIndex',new BufferAttribute(shaped.joints,4))
  g.setAttribute('skinWeight',new BufferAttribute(shaped.weights,4))
  const bind:Partial<Record<Part,Matrix4>>={
    hip:landmark([0,.90,.023]),spine:landmark([0,.90,.023]),
    thorax:landmark([0,1.154,.023]),neck:landmark([0,1.456,.024]),head:landmark([0,1.55,.01])
  }
  for(const s of [-1,1]){
    const k=s<0?'L':'R'
    const hip:Point=[s*.098,.892,.023],knee:Point=[s*.111,.489,.036],ankle:Point=[s*.118,.105,.067]
    const shoulder:Point=[s*.192,1.365,.052],elbow:Point=[s*.251,1.105,.072],wrist:Point=[s*.293,.905,.028]
    bind[`thigh${k}`]=landmark(hip,sub(knee,hip),target.thigh)
    bind[`shin${k}`]=landmark(knee,sub(ankle,knee),target.shin)
    bind[`knee${k}`]=landmark(knee,sub(ankle,hip))
    bind[`foot${k}`]=landmark(ankle,undefined,undefined,-s*.283)
    bind[`shoulder${k}`]=landmark(shoulder,sub(elbow,shoulder))
    bind[`arm${k}`]=landmark(shoulder,sub(elbow,shoulder),target.arm)
    bind[`sleeve${k}`]=landmark(elbow,sub(wrist,elbow),target.sleeve)
    bind[`elbow${k}`]=landmark(elbow,sub(wrist,shoulder))
    bind[`wrist${k}`]=landmark(wrist,sub(wrist,elbow),target.sleeve)
    bind[`hand${k}`]=landmark(wrist)
    bind[`fingers${k}`]=landmark([s*.293,.824,.028])
    bind[`tips${k}`]=landmark([s*.293,.791,.028])
  }
  return {g,bind,jpeg:data.slice(cursor)}
}

// The lead, shuttle and fitting room can use the very same verified bytes.
// Keep a rest pattern, never the first person's fitted or re-indexed mesh.
// Only the immutable albedo belongs to all live borrowers.
const patterns=new WeakMap<ArrayBuffer,ReturnType<typeof pattern>>()
function pattern(data:ArrayBuffer){
  const {g,bind,jpeg}=skin(data)
  const map=new Texture()
  map.colorSpace=SRGBColorSpace;map.flipY=false;map.anisotropy=4
  // The scene can await the albedo before exposing the first rendered frame.
  // Headless physics and skinning tests do not need a browser image decoder.
  let cancelDecode:(()=>void)|undefined
  const ready=typeof Image==='undefined'?Promise.resolve():new Promise<void>((resolve,reject)=>{
    const image=new Image(),url=URL.createObjectURL(new Blob([jpeg],{type:'image/jpeg'}))
    const release=()=>{
      image.onload=image.onerror=null
      URL.revokeObjectURL(url)
      cancelDecode=undefined
    }
    cancelDecode=()=>{image.removeAttribute('src');release();resolve()}
    image.onload=()=>{map.image=image;map.needsUpdate=true;release();resolve()}
    image.onerror=()=>{release();reject(new Error('主角材质解码失败，请校验 player.bin.gz'))}
    image.src=url
  })
  // First person keeps the real limbs, including knees and footwear when
  // looking down. Partition once so toggling views never reallocates indices.
  // The shadow pass always receives the complete silhouette.
  const whole=g.index!,near:number[]=[],yoke:number[]=[],upper:number[]=[]
  const rest=g.getAttribute('position')
  const belowCollar=(i:number)=>rest.getY(i)<1.469
  // The camera needs a lower cut than the face covering. Keep the
  // shoulder peaks intact while hiding every hair and chin triangle.
  const underHood=(i:number)=>rest.getY(i)<1.495
  const rim=new Set<number>()
  for(let j=0;j<whole.count;j+=3){
    const a=whole.getX(j),b=whole.getX(j+1),c=whole.getX(j+2)
    const faces=belowCollar(a)&&belowCollar(b)&&belowCollar(c)?near:
      underHood(a)&&underHood(b)&&underHood(c)?yoke:upper
    faces.push(a,b,c)
    if(faces!==near)for(const i of [a,b,c])if(belowCollar(i))rim.add(i)
  }
  const nearCount=near.length,maskedCount=nearCount+yoke.length
  whole.array.set(near);whole.array.set(yoke,nearCount);whole.array.set(upper,maskedCount)
  return {g,bind,map,ready,nearCount,maskedCount,edge:Array.from(rim),users:0,release(){
    cancelDecode?.()
    map.dispose();g.dispose()
  }}
}

export function makeHuman(data:ArrayBuffer,beforeFit?:()=>void){
  let source=patterns.get(data)
  if(!source){source=pattern(data);patterns.set(data,source)}
  const base=source,{map,ready,nearCount,maskedCount,edge}=base
  // fitHands writes joint weights. Each body also owns its draw range.
  // Inverse binds can later be edited by the portrait's frame rig.
  const g=base.g.clone()
  base.users++
  let released=false
  const {material,depth,dispose:releaseCloth,fibreMap,setOutfit:tailor,setSeparates,setComplexion,setEyes,setWet,setPocket,strain:shirt}=outfit(map)
  const mesh=new SkinnedMesh(g,material)
  mesh.customDepthMaterial=depth
  mesh.name='player-skin';mesh.castShadow=mesh.receiveShadow=true;mesh.frustumCulled=false
  const bones=parts.map(name=>{const b=new Bone();b.name=name;mesh.add(b);return b})
  const hands=fitHands(mesh,bones,parts.map(name=>base.bind[name]?.clone()??new Matrix4()))
  const skeleton=new Skeleton(hands.bones,hands.bind)
  mesh.bind(skeleton,new Matrix4())
  const whole=g.index!,rest=g.getAttribute('position')
  let count=whole.count
  let model:AvatarModel='human',custom:ModelAdapter|null=null,nearView=false
  function personalHelmet(){return model==='kite'}
  // The woven hood supplies its own closed head silhouette in mirrors
  // and the shadow atlas as well as the main view. Keep the original
  // facial animation running under it so removal is instantaneous.
  let portrait:ReturnType<typeof playerPortrait>|undefined,fitting:typeof portrait
  let shape:Portrait|undefined,cage:Cage|undefined,detail=false
  const visibleBody=()=>portrait||kit.covered()?maskedCount:whole.count
  const body=()=>portrait?mesh.geometry:g
  mesh.onBeforeShadow=()=>body().setDrawRange(0,visibleBody())
  mesh.onAfterShadow=()=>body().setDrawRange(0,count)
  function firstPerson(yes:boolean){
    nearView=yes
    kit.firstPerson(yes)
    if(custom?.root.visible)custom.firstPerson?.(yes)
    count=yes?nearCount:visibleBody()
    body().setDrawRange(0,count)
    headView(yes)
    // A personal hard shell occupies the head slot from the first frame.
    // Leave the shared bone and saddle copy intact when changing identity.
    helmet.visible=!personalHelmet()&&(!yes||!!rig.helmet.userData.inHand)
  }
  const rig=Object.fromEntries(bones.map(b=>[b.name,b])) as Record<Part,Bone>
  const root=new Group();root.name='wushan-player'
  root.add(mesh)
  const kit=equipment(root,rig,skeleton,fibreMap,g)
  const hats=headSlot(rig.head,g)
  function headView(first:boolean){
    const covered=kit.covered()||model!=='human'
    const cycling=rig.helmet.visible&&rig.helmet.userData.inHand===false
    hats.view(first,covered||cycling)
    portrait?.view(first,kit.covered(),hats.tucked)
  }
  function fitPortrait(parts?:HeadParts){
    if(model==='human'&&cage&&shape){
      portrait??=fitting??playerPortrait(mesh,rig,helmet,base.g)
      fitting=undefined
      portrait.fit(cage,shape,detail,parts)
      setComplexion(complexion(shape))
    }else if(portrait){
      portrait.dispose();portrait=undefined
      setComplexion()
    }
    hats.fit(portrait?.hair)
    kit.setHair(!!portrait||hats.explicit)
    firstPerson(nearView)
  }
  function setPortrait(source:Cage|undefined,p?:Portrait,fine=true,stage?:'torso'|HeadParts){
    // Build the fitted torso separately while a shuttle rider is offstage.
    // Keep it private until fit() has also attached the face and hair.
    if(stage==='torso'){
      if(source&&p&&!portrait)fitting??=playerPortrait(mesh,rig,helmet,base.g)
      return
    }
    if(cage===source&&shape===p&&detail===fine)return
    cage=source;shape=p;detail=fine
    if(portrait||cage&&p)fitPortrait(stage)
  }
  function setMask(value:boolean,style:'silk'|'visor'='silk'){
    kit.setMask(value,style)
    firstPerson(nearView)
  }
  let clothes:AvatarOutfit='home'
  let layers:(Separates&HeadStyle)|undefined
  function setOutfit(value:AvatarOutfit,pieces?:Separates&HeadStyle){
    clothes=value
    layers=pieces
    setSeparates(pieces)
    hats.set(pieces??{})
    kit.setHair(!!portrait||hats.explicit)
    headView(nearView)
    tailor(value,model==='kite')
    kit.set(model,outfitId(value))
  }
  const gaze={lookX:0,lookY:0,blink:0}
  function setModel(value:AvatarModel){
    model=value
    setOutfit(clothes,layers)
    const attached=value==='custom'&&custom!==null
    // The base mesh is also the skeleton's parent. A hidden node would
    // suppress hand props and prevent secondary cameras from seeing them.
    material.visible=mesh.castShadow=!attached
    if(custom){
      custom.root.visible=attached
      if(attached){custom.update?.(rig);custom.setExpression?.(gaze)}
    }
    fitPortrait()
  }
  function mountModel(adapter:ModelAdapter|null){
    if(custom===adapter)return
    if(custom){root.remove(custom.root);custom.dispose?.()}
    custom=adapter
    if(custom)root.add(custom.root)
    setModel(model)
  }
  // avatar.update's final pose sample, after both hands and feet have
  // resolved. Changing a model never restarts an in-progress action.
  const strain={sample(...args:Parameters<typeof shirt.sample>){
    shirt.sample(...args)
    kit.sample()
    if(!portrait&&hats.explicit)headView(nearView)
    if(custom?.root.visible)custom.update?.(rig)
  }}
  const point=v(),plane=v()
  // The open collar must stay below the bottom frustum plane. Test the
  // actual deformed boundary in world space, including roll on a moving
  // host. Solve for the smallest horizontal eye correction; no vertices
  // or ray directions are changed.
  function fitEye(eye:Vector3,view:Quaternion,halfFov:number,seatUp?:Vector3){
    root.updateMatrixWorld(true)
    plane.set(0,Math.cos(halfFov),-Math.sin(halfFov)).applyQuaternion(view)
    let support=-Infinity
    for(const i of edge){
      if(portrait)mesh.getVertexPosition(i,point)
      else mesh.applyBoneTransform(i,point.fromBufferAttribute(rest,i))
      point.applyMatrix4(mesh.matrixWorld)
      support=Math.max(support,point.dot(plane))
    }
    const d=support-plane.dot(eye)+.01
    // On a rising saddle, correcting horizontally in world space can
    // put the eye below the chin. Preserve height in the rider frame.
    if(seatUp)plane.addScaledVector(seatUp,-plane.dot(seatUp))
    else plane.y=0
    if(d>-.018&&plane.lengthSq()>.04){
      const push=d>.018?d:(d+.018)**2/.072
      eye.addScaledVector(plane,push/plane.lengthSq())
    }
    return eye
  }
  const extras=accessories()
  const fittings=new MeshStandardMaterial({vertexColors:true,roughness:.7})
  // The chin strap folds into the shell on the saddle. Keep the same shell
  // silhouette and the original free strap on the wearable joint.
  const strap=extras.helmet.getAttribute('position').clone()
  for(let i=0;i<strap.count;i++){
    if(strap.getY(i)<-.011)strap.setY(i,-.011)
  }
  extras.helmet.morphAttributes.position=[strap]
  function saddleHelmet(){
    const h=new Mesh(extras.helmet,fittings)
    h.position.set(0,.028,-.009)
    h.scale.set(.875,.9,.90)
    h.castShadow=true
    return h
  }
  const helmet=saddleHelmet()
  rig.helmet.add(helmet)
  reflectionPose(mesh,()=>{
    const g=body(),start=g.drawRange.start,length=g.drawRange.count,visor=helmet.visible
    g.setDrawRange(0,visibleBody())
    // Parent bones still determine which equipment is actually in use.
    helmet.visible=!personalHelmet()
    return ()=>{g.setDrawRange(start,length);helmet.visible=visor}
  })
  const foldStrap=(amount:number)=>{helmet.morphTargetInfluences![0]=amount}
  return {root,rig,foldStrap,saddleHelmet,firstPerson,fitEye,sizes:target,ready,setModel,mountModel,personalHelmet,
    setOutfit,setComplexion,setMask,setLine:kit.setLine,setPortrait,
    posePortrait(time:number,left:number,right:number,gear:number){
      // A fitted sleeve may own a manual matrix. Finalise the driver's
      // pose before copying those joints, even on a frame without a face.
      beforeFit?.()
      if(!portrait)return
      portrait.pose(time,left,right,-gaze.lookX*.302,gaze.lookY*.16,gaze.blink,gear)
      headView(nearView)
    },
    setEyes(x:number,y:number,blink:number){
      setEyes(x,y,blink);kit.blink(blink)
      // The aim sampler reports radians. Positive yaw turns toward local -X.
      gaze.lookX=-x/.302;gaze.lookY=y/.16;gaze.blink=blink
      if(custom?.root.visible)custom.setExpression?.(gaze)
    },
    setWet,setPocket,strain,grip:hands.grip,dispose(){
    if(released)return
    released=true
    mountModel(null)
    fitting?.dispose();portrait?.dispose()
    hats.dispose();kit.dispose()
    if(--base.users===0){patterns.delete(data);base.release()}
    g.dispose();releaseCloth();skeleton.dispose()
    extras.helmet.dispose();fittings.dispose()
  }}
}
