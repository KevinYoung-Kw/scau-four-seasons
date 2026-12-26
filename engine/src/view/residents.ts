// SPDX-License-Identifier: MIT
import {proportion} from './atelier/surface'
import {Bone,Group,Matrix4,Mesh,MeshStandardMaterial,Skeleton,SkinnedMesh,Sphere,Vector3,
  type BufferGeometry,type Scene} from 'three'
import type {Vec} from '../content/schema'
import type {Cage} from './atelier/cage'
import {PortraitRack,coveredByHair,portraitRig,type Looks} from './residentPortrait'
import {HZ} from '../kernel/protocol'
import type {BodyRig} from './avatar/identity'
import {parts} from './avatar/model'
import {gestureLength} from './avatar/socialGestures'
import {dialogue} from './residentsDialogue'
import {equipment} from './avatar/equipment'
import {Tailor,type Point} from './avatar/geometry'
import {outfit} from './avatar/outfit'
import {contact} from './props'
import {residentHeadwear,residentKit} from './courtKit'
import {builds,standing,type ResidentMotion} from './residentsPose'

export type Resident=Pick<Looks,'appearance'>&{id:string;p:Readonly<Vec>;yaw:number;outfit:keyof typeof builds;face?:string}

// A single wire frame in the head's local coordinates. The bridge sits
// over the scan's nose and both arms run back to the tops of the ears.
export function glasses(){
  const frame=new Tailor(),ink=0x1e3335,brass=0xcb9650
  for(const s of [-1,1]){
    const rim:Point[]=[]
    for(let i=0;i<=28;i++){
      const t=i*Math.PI/14,x=.036+.0268*Math.cos(t)
      rim.push([s*x,.076+.0197*Math.sin(t)+.0023*Math.cos(t),-.127+.216*x])
    }
    frame.cord(rim,.00163,ink)
    frame.cord([[s*.061,.085,-.114],[s*.07,.085,-.11],[s*.079,.083,-.071],
      [s*.086,.082,-.016],[s*.088,.081,.004],[s*.084,.077,.016],[s*.079,.055,.033]],.00165,ink)
    frame.block([s*.069,.085,-.11],[.005,.005,.007],brass)
  }
  frame.cord([[-.01,.08,-.125],[-.005,.084,-.127],[0,.085,-.127],
    [.005,.084,-.127],[.01,.08,-.125]],.00145,ink)
  const mesh=new Mesh(frame.build(),new MeshStandardMaterial({vertexColors:true,roughness:.38,metalness:.34}))
  mesh.name='reading-glasses'
  return mesh
}

function resident(row:Resident,source:SkinnedMesh,geometry:BufferGeometry,portraits:PortraitRack){
  const build=builds[row.outfit],root=new Group()
  root.name='resident:'+row.id
  root.position.fromArray(row.p);root.rotation.y=row.yaw
  root.scale.set(build.width,build.height,build.width)
  const cloth=outfit((source.material as MeshStandardMaterial).map!)
  let style:ReturnType<typeof residentKit>
  const skin=new SkinnedMesh(geometry,cloth.material)
  skin.name='resident-skin'
  skin.customDepthMaterial=cloth.depth
  skin.castShadow=skin.receiveShadow=true
  root.add(skin)
  // Start with fresh bones. A recursive scene clone would also bring along
  // the player's phone, cables, equipment and current pose.
  const bones=source.skeleton.bones.map(joint=>{
    const bone=new Bone();bone.name=joint.name;skin.add(bone);return bone
  })
  const bind=source.skeleton.boneInverses
  const skeleton=new Skeleton(bones,bind.map(m=>m.clone()))
  skin.bind(skeleton,new Matrix4())
  const rig=Object.fromEntries(bones.map(b=>[b.name,b])) as BodyRig
  rig.helmet.visible=rig.phone.visible=false
  // fitHands adds individual digit joints with the same bind matrices
  // as their unladen hand, finger or tip. They stay relaxed on this rig.
  const digits=bones.slice(parts.length).map((bone,i)=>({
    bone,parent:bones[bind.indexOf(bind[i+parts.length])]
  }))
  const kit=equipment(root,rig,skeleton,cloth.fibreMap,geometry)
  const portrait=portraitRig(portraits,rig,skin,cloth)
  const frames=row.outfit==='trail'?glasses():undefined
  if(frames)rig.head.add(frames)
  const shade=typeof document!=='undefined'?contact():undefined
  if(shade){
    shade.position.set(0,.011,.005);shade.scale.set(.83,.59,1)
    root.add(shade)
  }
  const pieces:Mesh[]=[]
  function dress(){
    style=residentKit(row,portrait.active,portrait.shape?.attire)
    cloth.setOutfit(style)
    for(const piece of pieces)piece.visible=true
    kit.set('human',style)
    pieces.length=0
    root.traverse(o=>{
      if(!(o instanceof Mesh)||!o.visible||o===shade)return
      if(o!==skin&&o.parent!==root&&!(o.parent instanceof Bone))return
      o.frustumCulled=true
      if(o instanceof SkinnedMesh)o.boundingSphere=new Sphere(new Vector3(0,.91,0),1.1)
      pieces.push(o)
    })
  }
  let detailed:boolean|undefined
  function showDetail(near:boolean,force=false){
    if(near===detailed&&!force)return
    detailed=near
    portrait.shade(near)
    for(const piece of pieces){
      piece.castShadow=near&&piece!==frames
      piece.visible=piece===skin||(near||residentHeadwear(style,piece.name))
        &&!(portrait.active&&coveredByHair(piece.name))
    }
    portrait.outfit(pieces)
    const p=portrait.shape
    if(p)root.scale.set(p.build,proportion(p).bodyY,p.build)
    else root.scale.set(build.width,build.height,build.width)
  }
  const animate=standing(rig,cloth,row.outfit,portrait.look),gesture=dialogue(rig,'arms')
  return {root,
    fit(near:boolean,overlay?:Looks['overlay']){
      const changed=portrait.fit(row,overlay)
      if(changed||!style)dress()
      showDetail(near,changed)
      return changed
    },
    leave(){root.removeFromParent()},
    pose(speech:number|undefined,x:number,y:number,z:number,yaw:number,time:number,dt:number,
      greeting:number,reset:boolean,motion?:ResidentMotion){
      const welcome=row.outfit==='court',tempo=welcome?1.67:1
      const reply=gesture.begin(welcome?'invite':'speak',greeting*tempo,dt*tempo,reset)/tempo
      animate(x,y,z,yaw,time,dt,reply,reset,portrait.active?root.scale.y:undefined,motion,portrait.shape?.build)
      gesture.pose(undefined,reset)
      for(const {bone,parent} of digits){
        bone.position.copy(parent.position);bone.quaternion.copy(parent.quaternion)
      }
      portrait.pose(time,speech,greeting)
    },
    dispose(){
      portrait.dispose();root.removeFromParent()
      kit.dispose();skeleton.dispose()
      cloth.dispose()
      frames?.geometry.dispose();frames?.material.dispose()
      shade?.geometry.dispose();shade?.material.dispose()
    }
  }
}

type Slot={row:Resident;body?:ReturnType<typeof resident>;last:number;greeted:number}

/** A small number of locally anchored residents. Keep only their data
 * until the player's first visit. Detached actors cost no matrix traversal. */
export class ResidentView{
  private geometry?:BufferGeometry
  private portraits:PortraitRack
  private source:SkinnedMesh
  private slots:Slot[]
  private talking?:string|null
  constructor(private scene:Scene,player:{rig:BodyRig},private compact:boolean,rows:readonly Resident[],cage?:Cage,bodies?:import('../app/bodyLibrary').ModelSource){
    this.portraits=new PortraitRack(cage,compact,bodies)
    this.source=player.rig.hip.parent as SkinnedMesh
    this.slots=rows.map(row=>({row,last:-Infinity,greeted:-Infinity}))
  }
  update(p:Readonly<Vec>,tick:number,dt:number,talkingId?:string|null,
    people?:Record<string,ResidentMotion>,spoken?:number){
    const range=this.compact?32:52
    for(const slot of this.slots){
      const r=slot.row,m=people?.[r.id],at=m?.p??r.p,yaw=m?.yaw??r.yaw
      const x=p[0]-at[0],y=p[1]-at[1],z=p[2]-at[2],d2=x*x+y*y+z*z
      const mounted=!!slot.body?.root.parent
      if(d2>(range+(mounted?4:0))**2){
        if(mounted)slot.body!.leave()
        continue
      }
      if(!slot.body){
        // First-person and mask cuts mutate the player's draw range. One
        // full-range copy serves all residents and owns no player buffers.
        if(!this.geometry){
          this.geometry=this.source.geometry.clone()
          this.geometry.setDrawRange(0,this.geometry.index!.count)
        }
        slot.body=resident(r,this.source,this.geometry,this.portraits)
      }
      const body=slot.body
      if(!mounted)this.scene.add(body.root)
      const reset=!mounted||tick<slot.last
      if(reset)slot.greeted=-Infinity
      if(talkingId===r.id){
        // Several replies can share the same speaker. Use the real utterance
        // tick if present, keeping the ID fallback for pose previews.
        if(m?.wave!==undefined)slot.greeted=m.wave
        else if(talkingId!==this.talking&&tick-slot.greeted>1.8*HZ)slot.greeted=tick
      }
      const changed=body.fit(d2<(this.compact?12:19)**2,m?.appearance)
      // The render root follows the collider even at a reduced pose rate.
      body.root.position.fromArray(at);body.root.rotation.y=yaw
      const interval=d2<64?1:m&&(m.v[0]||m.v[2])?3:d2<324?8:30
      if(!reset&&!changed&&tick-slot.last<interval)continue
      const speech=talkingId===r.id?(tick-(spoken??slot.greeted))/HZ:undefined
      body.pose(speech,x,y,z,yaw,tick/HZ,reset?0:Math.min(.08,Math.max(dt,(tick-slot.last)/HZ)),
        Math.min(gestureLength.speak,(tick-slot.greeted)/HZ),reset,m)
      slot.last=tick
    }
    this.talking=talkingId
  }
  visitMounted(visit:(root:Group,id:string)=>void){
    for(const slot of this.slots)if(slot.body?.root.parent)visit(slot.body.root,slot.row.id)
  }
  dispose(){
    for(const slot of this.slots)slot.body?.dispose()
    this.slots.length=0
    this.portraits.dispose();this.geometry?.dispose();this.geometry=undefined
  }
}
