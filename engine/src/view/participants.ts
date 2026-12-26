// SPDX-License-Identifier: MIT
import {HandStory,type HandProp} from './handStories'
import {palmWidth} from './atelier/figure'
import {proportion} from './atelier/surface'
import {BackSide,Bone,BufferGeometry,Float32BufferAttribute,Group,Light,Matrix4,Mesh,MeshDepthMaterial,MeshStandardMaterial,
  Scene,Skeleton,SkinnedMesh,Sphere,Uint8BufferAttribute,Vector3,Vector4,type Texture} from 'three'
import type {Vec,Entity} from '../content/schema'
import type {Cage} from './atelier/cage'
import type {HeadParts} from './atelier/shapesWire'
import {PortraitRack,coveredByHair,portraitRig,type Looks} from './residentPortrait'
import {clamp,wave} from '../kernel/math'
import {HZ} from '../kernel/protocol'
import type {Lace} from '../systems/story/lace'
import {equipment} from './avatar/equipment'
import {fitHands} from './avatar/grip'
import type {BodyRig} from './avatar/identity'
import {parts} from './avatar/model'
import type {Gesture} from './avatar/socialGestures'
import type {Offer} from './equipmentOffer'
import {outfit} from './avatar/outfit'
import {courtKit,residentHeadwear,residentKit} from './courtKit'
import type {CourtCue} from './courtPose'
import {FieldCloth} from './participantsCamo'
import {participantPose} from './participantsPose'
import {fieldAim,runHeading} from './participantsRun'
import {finish,heldToy,ToyRack} from './participantsToy'
import {contact} from './props'
import {glasses} from './residents'
import {builds} from './residentsPose'

export type Participant=Readonly<Looks&{
  id:string;p:Readonly<Vec>;yaw:number;pitch:number;velocity:Readonly<Vec>;stride?:number
  team:'jade'|'amber'|'none';outfit:keyof typeof builds
  prop?:HandProp
  sport?:{number:number;keeper:boolean;brace?:number;low:number;lunge:number;celebrate:boolean;leg?:import('./strikePose').FootMotion}
  /** A match camera is much farther from its player than a walking camera. */
  match?:{fullRate:boolean;offscreen:boolean;parts?:HeadParts}
  toy?:'kit.toy'|'kit.wave'|'kit.sun';camo?:boolean;face?:string;offer?:Offer
  coach?:CourtCue;lace?:Lace;floor?:(p:Vec)=>number|undefined
  /** Elapsed seconds from a world event. Omitted when inactive. */
  fire?:number;tag?:number;wave?:number;speech?:number;gesture?:Gesture;guideYaw?:number
  bound?:{tuck:number;squat:number;lead:1|-1;height:number}
  /** Normalised progress or compression. */
  reload?:number;crouch?:number;crouchRoom?:number;returnBall?:number;receiving?:Vec;headYaw?:number;focus?:number;observing?:boolean
}>

// fitHands made the player's final index layout. The layout is read-only
// here. Recover just the two original influences on the hands in a small
// scratch patch so every private finger driver finds its own measured pad.
function pattern(source:SkinnedMesh){
  const skin=source.geometry.clone()
  skin.setDrawRange(0,skin.index!.count)
  const {position:p,sleeve,skinIndex:j,skinWeight:w}=skin.attributes
  const positions:number[]=[],ids:number[]=[],weights:number[]=[],mask:number[]=[]
  const bind=source.skeleton.boneInverses
  const original=bind.map(m=>bind.indexOf(m))
  for(let i=0;i<p.count;i++){
    if(Math.abs(p.getX(i))<.22||p.getY(i)>.87||sleeve.getX(i)<.95)continue
    positions.push(p.getX(i),p.getY(i),p.getZ(i));mask.push(1)
    ids.push(original[j.getX(i)],original[j.getY(i)],0,0)
    weights.push(w.getX(i)+w.getZ(i),w.getY(i)+w.getW(i),0,0)
  }
  const patch=new BufferGeometry()
  patch.setAttribute('position',new Float32BufferAttribute(positions,3))
  patch.setAttribute('sleeve',new Float32BufferAttribute(mask,1))
  patch.setAttribute('skinIndex',new Uint8BufferAttribute(ids,4))
  patch.setAttribute('skinWeight',new Float32BufferAttribute(weights,4))
  return {skin,patch,bind,map:(source.material as MeshStandardMaterial).map!}
}

const digits=[63,6,91,79,102,109,125,7,127,111]

// A chevron for jade, paired bars for amber. The same marks wrap the
// sleeves, so a side view reads even with the arms across the bib.
function vest(material:MeshStandardMaterial){
  const tailor=material.onBeforeCompile
  const signal={value:new Vector4()},football={value:new Vector4()}
  material.customProgramCacheKey=()=>'wushan-participant'
  material.onBeforeCompile=(shader,renderer)=>{
    tailor.call(material,shader,renderer)
    shader.uniforms.teamSignal=signal
    shader.uniforms.squadKit=football
    shader.fragmentShader='uniform vec4 teamSignal;uniform vec4 squadKit;\n'+shader.fragmentShader.replace('#include <roughnessmap_fragment>',`
      if(teamSignal.x!=0. && p.y>.94 && p.y<1.46){
        float edge=max(.001,fwidth(p.y)*.65);
        bool jade=teamSignal.x>0.,sleeve=arm>.48;
        float yoke=1.324+.89*min(x,.108)+.032*smoothstep(-.02,.055,p.z);
        float cuff=abs(p.y-1.256);
        float cut=sleeve?.059-cuff:min(min(p.y-.963,yoke-p.y),.207-x-.37*max(0.,p.y-1.245));
        float bib=smoothstep(-edge,edge,cut)*(sleeve?smoothstep(.48,.72,arm):1.-smoothstep(.055,.36,arm));
        vec3 tint=jade?vec3(.002,.553,.404):vec3(1.,.201,.009);
        vec3 ink=vec3(.008,.022,.047);
        float bar=sleeve?(jade?cuff:abs(cuff-.021)):(jade?abs(p.y-1.126-.615*x):abs(abs(p.y-1.166)-.052));
        float piping=min(cut,bar-.015);
        float seam=1.-smoothstep(.003,.006+edge,abs(piping));
        float strap=1.-smoothstep(.014,.017+edge,abs(x-.103));
        float front=1.-smoothstep(-.04,.01,p.z);
        float zip=front*(1.-smoothstep(.003,.005+edge,x));
        float rib=sleeve?seam:max(seam,max(zip,strap*smoothstep(1.235,1.27,p.y)));
        vec3 panel=mix(tint*(.68+.49*brightness+.13*grain.r),ink,max(rib,1.-smoothstep(.001,.008,cut)));
        float strip=1.-smoothstep(.009-edge,.012+edge,bar);
        float live=step(x,.154*teamSignal.w);
        vec3 light=mix(tint,vec3(.95,1.,.83),.66+teamSignal.z*.31);
        panel=mix(panel,light,strip*(.5+.5*live));
        panel=mix(panel,vec3(1.,.78,.56),teamSignal.z*.51);
        if(squadKit.x>0.){
          vec3 jersey=jade?vec3(.012,.337,.263):vec3(.91,.129,.042);
          if(squadKit.y>.5)jersey=jade?vec3(.056,.172,.51):vec3(.96,.57,.024);
          vec3 accent=jade?vec3(.97,.92,.68):vec3(.998,.944,.879);
          float band=1.-smoothstep(.011,.017+edge,abs(p.y-(sleeve?1.212:1.338)-.135*x));
          float weave=.929+.038*sin(106.*p.x)+.09*grain.r;
          panel=mix(jersey*weave,accent,band*.91);
          bib=(sleeve?smoothstep(1.16,1.185,p.y):smoothstep(.941,.968,p.y))*
            (1.-smoothstep(1.445,1.462,p.y));
          if(!sleeve&&p.z>.02&&abs(p.y-1.207)<.113&&x<.128){
            float q=squadKit.x<10.?p.x:p.x-sign(p.x)*.057;
            vec2 u=abs(vec2(q,p.y-1.207));
            int bits=int(p.x<0.?squadKit.z:squadKit.w);
            int k=u.x<.04&&u.y<.01?6:u.x<.04&&u.y>.078&&u.y<.096?(p.y>1.207?0:3):
             abs(u.x-.038)<.009&&u.y>.006&&u.y<.083?(q>0.?(p.y>1.207?1:2):(p.y>1.207?5:4)):7;
            if((bits & (1<<k))!=0)panel=accent;
          }
        }
        diffuseColor.rgb=mix(diffuseColor.rgb,panel,bib);
        totalEmissiveRadiance+=bib*(light*strip*live*teamSignal.y+teamSignal.z*vec3(.72,.25,.04));
      }
      #include <roughnessmap_fragment>`)
  }
  return (row:Participant)=>{
    const number=row.sport?.number??0
    football.value.set(number,Number(!!row.sport?.keeper),digits[number<10?number:Math.floor(number/10)],digits[number%10])
    const hit=clamp(1-(row.tag??1)/.39),pulse=clamp(1-(row.fire??1)/.18)
    signal.value.set(row.team==='jade'?1:row.team==='amber'?-1:0,
      pulse*1.14,hit*hit,clamp(row.reload??1))
  }
}

// Match uniforms reuse the existing cuts and fittings. Key by the
// assigned equipment and side so reusing a civilian face stays independent.
type UniformRow=Pick<Participant,'id'|'outfit'|'team'|'camo'|'toy'|'face'|'appearance'|'overlay'|'match'>
function matchShirt(row:UniformRow,portrait:boolean){
  if(row.toy==='kit.wave'&&!row.camo){
    if(row.team==='jade'&&row.outfit==='varsity')return 'blueJacket'
    if(row.team==='amber'&&row.outfit==='court')return 'orangeBand'
  }
  return residentKit(row,portrait&&!row.toy&&row.team==='none',row.overlay?.attire??row.appearance?.attire)
}
type Shirt=ReturnType<typeof matchShirt>
const accessories=(s:Shirt)=>s==='blueJacket'?'home':s==='orangeBand'?'court':s

function actor(source:ReturnType<typeof pattern>,rack:ToyRack,field:FieldCloth,portraits:PortraitRack){
  const root=new Group(),cloth=outfit(source.map),lights=vest(cloth.material)
  const fieldKit=field.tailor(cloth.material),trim=courtKit()
  const skin=new SkinnedMesh(source.patch.clone(),cloth.material)
  skin.name='participant-skin';skin.receiveShadow=true;skin.customDepthMaterial=cloth.depth
  const bones=parts.map(name=>{const b=new Bone();b.name=name;skin.add(b);return b})
  const hands=fitHands(skin,bones,parts.map((_,i)=>source.bind[i].clone()))
  skin.geometry.dispose();skin.geometry=source.skin
  const skeleton=new Skeleton(hands.bones,hands.bind)
  skin.bind(skeleton,new Matrix4());root.add(skin)
  const rig=Object.fromEntries(bones.map(b=>[b.name,b])) as BodyRig
  rig.helmet.visible=rig.phone.visible=false
  const kit=equipment(root,rig,skeleton,cloth.fibreMap,source.skin)
  const shade=typeof document==='undefined'?undefined:contact()
  if(shade){
    shade.position.set(0,.009,.003);shade.scale.set(.84,.61,1)
    root.add(shade)
  }
  const portrait=portraitRig(portraits,rig,skin,cloth)
  const held=heldToy(rack,root)
  let story:HandStory|undefined
  let mechanism:Participant['toy'],raised=0
  const animate=participantPose(rig,cloth,hands.grip,
    (row,_near,lift,bob,drive,swing)=>{raised=lift;return held(row,!!mechanism,lift,bob,drive,swing)},portrait.look)
  let outfitId:Shirt|undefined,lastNear:boolean|undefined,playing=false,host=false
  let frames:ReturnType<typeof glasses>|undefined
  const garments:Mesh[]=[]
  function dress(row:UniformRow&Pick<Participant,'coach'>,near:boolean){
    const changed=portrait.fit(row,row.overlay,row.match?.parts)
    // The workshop also writes the current top on a face-only edit.
    // Keep the host's field kit unless a different cut was actually chosen.
    const choice=portrait.active&&row.camo&&row.face==='lin'?row.overlay?.attire:undefined
    const custom=choice&&choice!=='authored'&&choice!==row.appearance?.attire?choice:undefined
    const camo=!!row.camo&&!custom
    const style=custom??matchShirt(row,portrait.active)
    const active=row.team!=='none'||!!row.toy
    const refresh=changed||lastNear!==near||outfitId!==style||playing!==active||host!==camo
    if(outfitId!==style){
      // Different tops can share the same head and wrist fittings.
      // Recover the pieces hidden by the previous distance tier first.
      if(outfitId&&accessories(outfitId)===accessories(style))for(const mesh of garments)mesh.visible=true
      outfitId=style
      kit.set('human',accessories(style))
      cloth.setOutfit(style==='blueJacket'?'track':style==='orangeBand'?'home':style)
      if(style==='blueJacket'&&!frames){frames=glasses();rig.head.add(frames)}
      if(frames)frames.visible=style==='blueJacket'
      garments.length=0
      root.traverse(o=>{
        if(!(o instanceof Mesh)||!o.visible||o===shade||o.name.startsWith('participant:'))return
        if(o!==skin&&o.parent!==root&&!(o.parent instanceof Bone))return
        o.frustumCulled=true
        if(o instanceof SkinnedMesh)o.boundingSphere=new Sphere(new Vector3(0,.91,0),1.21)
        garments.push(o)
      })
      lastNear=undefined
    }
    trim(style==='orangeBand'||!!row.coach&&style==='court',garments)
    fieldKit(camo,garments)
    if(refresh){
      portrait.shade(near)
      lastNear=near;playing=active;host=camo
      const cut=custom??residentKit(row)
      for(const mesh of garments){
        mesh.castShadow=near&&mesh!==frames
        mesh.visible=(near||mesh===skin||residentHeadwear(cut,mesh.name)||active&&mesh.name==='court-band')
          &&!(portrait.active&&coveredByHair(mesh.name))
          &&!(active&&!custom&&mesh.name==='travel')
          &&!(host&&(mesh.name==='knit-left'||mesh.name==='knit-right'))
      }
      portrait.outfit(garments)
      if(shade)shade.visible=near
      const build=builds[row.camo?'varsity':row.outfit]
      const p=portrait.shape
      root.userData.stature=p?.height
      if(p)root.scale.set(p.build,proportion(p).bodyY,p.build)
      else root.scale.set(active?1:build.width,active?1:build.height,active?1:build.width)
    }
    return refresh
  }
  let last=-Infinity,offset=0,identity='',settled=0,duck=0,room=1
  return {root,dress,
    park(){root.removeFromParent()},
    place(row:Participant,p:Readonly<Vec>,tick:number,dt:number,near:boolean,engage:boolean){
      const reset=identity!==row.id||!root.parent||tick<last||tick-last>HZ*.47
      if(identity!==row.id){
        identity=row.id;root.name='participant:'+identity
        let hash=0
        for(let i=0;i<identity.length;i++)hash=(Math.imul(hash,31)+identity.charCodeAt(i))>>>0
        offset=(hash%251)*.163
      }
      // Require a closer approach to start the moving parts. Keep them up
      // to the existing near limit, but never inherit the last actor's tier.
      const next=near&&(engage||!reset&&mechanism===row.toy)?row.toy:undefined
      // Physical hand-offs and sports own the hands, even on a paused frame.
      const kind=row.toy||row.offer||row.returnBall!==undefined||row.receiving||row.lace||row.coach||row.sport
        ?undefined:row.prop?.kind
      const detailChanged=dress(row,near)||next!==mechanism||kind!==story?.kind
      mechanism=next
      const elapsed=reset?0:Math.min(.11,Math.max(0,dt,(tick-last)/HZ))
      const time=tick/HZ+offset
      root.position.fromArray(row.p)
      if(!reset&&tick===last&&!detailChanged)return
      lights(row)
      const speed=Math.hypot(row.velocity[0],row.velocity[2]),motion=speed>.05
      const up=fieldAim(row,speed),yaw=root.rotation.y,delta=wave(row.yaw-yaw)
      // Keep the stepping and pointing poses on the same clock as the
      // moving root. Only a settled distant player can hold a frame.
      if(reset)settled=0
      if(row.toy&&(motion||up===1||Math.abs(delta)>.007||Math.abs(raised-up)>.001||duck!==(row.crouch??0)||room!==(row.crouchRoom??1)||
        (row.tag??1)<.39||row.bound||row.reload!==undefined))settled=tick+HZ*.2
      // Followed players and nearby runners keep their actual pose rate even
      // when the camera pulls up. Never hold a distant turn for 12 ticks.
      const live=row.match&&(row.match.fullRate||Math.abs(delta)>.02||row.wave!==undefined)
      const stride=near||row.sport&&(row.sport.leg||row.sport.lunge||row.sport.brace)||row.toy&&tick<settled?1:motion||row.toy||row.lace?3:12
      if(!live&&!reset&&!detailChanged&&tick-last<stride&&row.returnBall===undefined&&!row.offer)return
      root.rotation.y=row.toy?runHeading(row,speed,yaw,elapsed,reset,up):
        reset||row.returnBall!==undefined?row.yaw:yaw+clamp(delta*(1-Math.exp(-16*elapsed)),-elapsed*5.8,elapsed*5.8)
      if(kind!==story?.kind){
        story?.dispose()
        story=kind?new HandStory(kind,rig,root):undefined
      }
      story?.fit(portrait.shape)
      const [left,right]=animate(row,p,time,elapsed,near,reset,root.rotation.y,root.scale.x,root.scale.y,up,
        row.offer?palmWidth(portrait.shape?.bodyFrame):1,story)
      portrait.pose(tick/HZ,row.speech,row.toy&&row.team!=='jade'?undefined:row.wave,row.tag,left,right,!!row.offer)
      last=tick;duck=row.crouch??0;room=row.crouchRoom??1
    },
    dispose(){
      story?.dispose();portrait.dispose();root.removeFromParent();kit.dispose();skeleton.dispose()
      cloth.dispose()
      frames?.geometry.dispose();frames?.material.dispose()
      shade?.geometry.dispose();shade?.material.dispose()
    }
  }
}

/** Entering the near band turns on PCF shadows. These use the same lights
 * but no fog. Compile the draped shirt, plain skinned layers and rigid kit
 * without moving a live lamp or uploading a second copy of the geometry. */
export function warmParticipantShadows(objects:Group,map:Texture,scene:Scene,compile:(pass:Scene)=>void,
  student?:{shirt:BufferGeometry;hair:BufferGeometry}){
  const skin=objects.getObjectByName('participant-skin')
  if(!(skin instanceof SkinnedMesh)||!(skin.customDepthMaterial instanceof MeshDepthMaterial))return
  const cloth=skin.customDepthMaterial,plain=new MeshDepthMaterial({side:BackSide})
  cloth.addEventListener('dispose',()=>plain.dispose())
  const pass=new Scene()
  scene.traverseVisible(o=>{if(o instanceof Light)pass.add(o.clone(false))})
  pass.add(new SkinnedMesh(skin.geometry,cloth),new SkinnedMesh(skin.geometry,plain),new Mesh(skin.geometry,plain))
  // A morph-enabled, skinned shadow is a distinct shader variant.
  const face=objects.getObjectByName('atelier-face')
  if(face instanceof SkinnedMesh)pass.add(new SkinnedMesh(face.geometry,plain))
  if(student)pass.add(new SkinnedMesh(student.shirt,cloth),new Mesh(student.hair,plain))
  const side=cloth.side,albedo=cloth.map
  try{
    cloth.side=BackSide;cloth.map=map
    compile(pass)
  }finally{cloth.side=side;cloth.map=albedo}
}

/** Pool by identity rather than row order. Parked actors leave the scene
 * graph entirely. Only the closest candidates can allocate a skeleton. */
export class ParticipantView{
  private source:SkinnedMesh
  private shared?:ReturnType<typeof pattern>
  private portraits:PortraitRack
  private rack:ToyRack
  private field=new FieldCloth()
  private pool=new Map<string,ReturnType<typeof actor>>()
  private reserved=new Set<string>()
  // Keep indices, never references to a previous snapshot or its floor
  // callback. Stable insertion preserves row order at equal distance.
  private chosen=Array.from({length:10},()=>({index:0,d2:0,score:0}))
  private parked:string[]=[]
  private standby:string[]=[]
  private mounted=false
  private closed=false
  constructor(private scene:Scene,player:{rig:BodyRig},private compact:boolean,cage?:Cage,bodies?:import('../app/bodyLibrary').ModelSource,
    defs?:ReadonlyMap<string,Entity>){
    this.rack=new ToyRack(defs)
    this.portraits=new PortraitRack(cage,compact,bodies)
    this.source=player.rig.hip.parent as SkinnedMesh
  }
  private get capacity(){return this.compact?6:this.chosen.length}
  private create(){return actor(this.shared??=pattern(this.source),this.rack,this.field,this.portraits)}
  collar(){return this.portraits.collar((this.shared??=pattern(this.source)).skin)}
  /** Prepare local heads, clothes and equipment. The actors stay parked and
   * do not enter the scene during this pass. */
  warm(rows:readonly (Pick<Participant,'id'|'outfit'|'toy'|'face'|'appearance'|'overlay'>&{team?:Participant['team']})[],compile:(objects:Group,map:Texture)=>void){
    if(this.closed)return
    const stage=new Group(),tools=new Set<ReturnType<typeof finish>>()
    for(const row of rows){
      if(this.pool.has(row.id)||this.pool.size>=this.capacity)continue
      const slot=this.create()
      this.pool.set(row.id,slot)
      if(this.portraits.cage&&(row.appearance||row.overlay))this.reserved.add(row.id)
      slot.dress({...row,team:row.team??'none'},true)
      stage.add(slot.root)
      if(row.toy)tools.add(finish(row.toy,row.team))
    }
    for(const toy of tools)stage.add(this.rack.get(toy,true),this.rack.get(toy,false))
    if(!stage.children.length)return
    try{compile(stage,this.shared!.map)}finally{stage.clear()}
  }
  update(observer:Readonly<Vec>,tick:number,dt:number,rows:readonly Participant[]){
    if(this.closed||!rows.length&&!this.mounted)return
    const range=this.compact?32:50,limit=this.compact&&rows.some(r=>r.sport)?9:this.capacity
    const {chosen,parked,standby}=this
    let count=0
    for(let index=0;index<rows.length;index++){
      const row=rows[index]
      const x=row.p[0]-observer[0],y=row.p[1]-observer[1],z=row.p[2]-observer[2]
      const d2=x*x+y*y+z*z
      if(!row.sport&&d2>(range+3)**2)continue
      const live=!!this.pool.get(row.id)?.root.parent
      if(!row.sport&&!live&&d2>range**2)continue
      const score=row.sport?d2-36000:d2*(live?.91:1)*(row.team==='none'&&row.returnBall===undefined?1:.68)
      if(count===limit&&score>=chosen[limit-1].score)continue
      let i=count<limit?count++:limit-1
      const entry=chosen[i]
      while(i&&chosen[i-1].score>score){chosen[i]=chosen[i-1];i--}
      entry.index=index;entry.d2=d2;entry.score=score
      chosen[i]=entry
    }
    if(!count&&!this.mounted)return
    this.mounted=count>0
    parked.length=standby.length=0
    pool:for(const id of this.pool.keys()){
      for(let i=0;i<count;i++)if(rows[chosen[i].index].id===id)continue pool
      const slot=this.pool.get(id)!
      if(slot.root.parent)slot.park()
      if(this.reserved.has(id))standby.push(id)
      else parked.push(id)
    }
    for(let rank=0;rank<count;rank++){
      const {index,d2}=chosen[rank],row=rows[index]
      let slot=this.pool.get(row.id)
      if(!slot){
        // Do not throw out a prebuilt team for the first passer-by.
        // These entries remain fully evictable under normal pool limits.
        const reuse=parked.pop()??(this.pool.size>=limit?standby.pop():undefined)
        if(reuse!==undefined){
          slot=this.pool.get(reuse)!
          this.pool.delete(reuse);this.reserved.delete(reuse)
        }else slot=this.create()
        this.pool.set(row.id,slot)
      }
      // Focus fitted accessories and moving mechanisms on the nearest few.
      if(row.match?.offscreen){
        // Keep the assigned shirt and the fitted skeleton out of the scene
        // graph. A camera turn can reattach it without rebuilding a face.
        if(slot.root.parent)slot.park()
        slot.dress(row,false)
        continue
      }
      const close=rank<(this.compact?3:4)&&d2<(this.compact?9:13)**2
      slot.place(row,observer,tick,dt,close,d2<(this.compact?7:11)**2)
      if(!slot.root.parent)this.scene.add(slot.root)
    }
  }
  visitMounted(visit:(root:Group,id:string)=>void){
    if(!this.mounted)return
    for(const [id,slot] of this.pool)if(slot.root.parent)visit(slot.root,id)
  }
  dispose(){
    this.closed=true
    for(const slot of this.pool.values())slot.dispose()
    this.pool.clear();this.reserved.clear()
    this.shared?.skin.dispose();this.shared?.patch.dispose();this.shared=undefined
    this.rack.dispose();this.field.dispose();this.portraits.dispose()
  }
}
