// SPDX-License-Identifier: MIT
import * as T from 'three'
import type {Entity} from '../../content/schema'
import {columnTicks,cabinTicks,type TravelState} from '../../kernel/protocol'
import type {actorSample} from '../../systems/actor'
import {driver,driverProfile} from './driver.js'

type Binding={mesh:T.Object3D;e:Entity;fork?:T.Object3D}
type Sample=ReturnType<typeof actorSample>
type Rig=NonNullable<ReturnType<typeof driver>>
type Pedals=Parameters<Rig['pose']>[0]['pedals']

// Bind by the actual host, including pooled models and a changed player skin.
// Read the current frame after Three has updated world matrices. Undo the
// temporary pose after every pass so a reflection cannot double the IK.
export class RideDriver {
  private current?:{host:string;profile:string;skin:T.SkinnedMesh;rim?:T.Object3D;mesh:T.Object3D;rig:Rig}
  private stance=new Map<T.Bone,T.Matrix4>()
  private lastSkin?:T.SkinnedMesh
  private pending?:{s:TravelState;sample:Sample;binding:Binding;pedals?:Pedals}
  private hidden?:T.Bone
  private pushingAt?:number
  private releasing?:number
  metrics?:{id:string;profile:string;phase:string;joints:number}
  constructor(scene:T.Scene,private root:T.Object3D){
    const before=scene.onBeforeRender,after=scene.onAfterRender
    scene.onBeforeRender=(...args)=>{
      before.apply(scene,args)
      this.apply()
    }
    scene.onAfterRender=(...args)=>{
      this.current?.rig.restore()
      if(this.hidden){this.hidden.visible=true;this.hidden=undefined}
      after.apply(scene,args)
    }
  }
  update(s:TravelState,sample:Sample,binding?:Binding,pedals?:Pedals){
    this.metrics=undefined
    this.pending=binding?.e.ride?{s,sample,binding,pedals}:undefined
    const age=s.tick-(this.pushingAt??-Infinity)
    this.releasing=undefined
    if(binding?.e.ride?.cart&&sample.mode==='ride'&&!s.vehicles[sample.vehicleId!].cartSeat)
      this.pushingAt=s.tick
    else if(this.current?.profile==='cart'&&age>=0&&age<18&&sample.mode==='ground'&&sample.action==='free')
      this.releasing=age/18
    else this.pushingAt=undefined
    if(!this.pending&&this.releasing===undefined)this.current=undefined
  }
  private apply(){
    const frame=this.pending
    if(this.releasing!==undefined&&this.current){
      const {rig,host,profile}=this.current
      this.metrics={id:host,profile,phase:'release',joints:rig.release(this.releasing)}
      return
    }
    if(!frame&&!this.lastSkin)return
    const skin=this.root.getObjectByName('player-skin') as T.SkinnedMesh|undefined
    if(!skin?.skeleton)return
    if(this.lastSkin!==skin){this.lastSkin=skin;this.stance.clear()}
    if(!frame){this.stance.clear();this.lastSkin=undefined;return}
    const {sample,s,binding,pedals}=frame
    const {mesh,e}=binding,spec=e.ride!,profile=driverProfile(e)!
    const t=s.actor.transition,host=sample.vehicleId!
    if(t?.kind==='mount'&&sample.pose&&sample.pose.align<1){
      for(const bone of skin.skeleton.bones){
        const last=this.stance.get(bone)
        if(last)last.copy(bone.matrixWorld)
        else this.stance.set(bone,bone.matrixWorld.clone())
      }
      return
    }
    if(!t)this.stance.clear()
    if(!this.current||this.current.host!==host||this.current.mesh!==mesh||
       this.current.skin!==skin||this.current.rim&&!this.current.rim.parent){
      let rim=binding.fork
      if(spec.cabin)mesh.traverse(node=>{if(node.userData.ws_part==='steering')rim=node})
      const rig=driver(skin,rim,mesh,spec,profile,this.stance)
      if(!rig)return
      this.current={host,skin,mesh,rim,profile,rig}
    }
    if(spec.deck){
      const hat=skin.skeleton.bones.find(node=>node.name==='helmet')
      if(hat?.visible){this.hidden=hat;hat.visible=false}
    }
    const remaining=t?t.duration-t.index:0
    const prepare=t?.column&&remaining>cabinTicks
    // Exclude the walk to the doorway. If the player cancels or the path
    // is blocked, the same simulation clock reverses or holds the pose.
    const duration=t?.kind==='mount'&&spec.cabin?cabinTicks:t?.duration??1
    const transition=t?{kind:t.kind,progress:Math.max(0,1-remaining/duration),
      remaining:t.reversing?Math.max(0,duration-remaining):remaining,reversing:t.reversing}:undefined
    const entry=t?.column?{time:prepare?Math.max(0,1-(remaining-cabinTicks)/columnTicks):null}:undefined
    const joints=this.current.rig.pose({...sample,pedals,inBasket:!!s.vehicles[host].cartSeat},transition,entry)
    this.metrics={id:host,profile,phase:prepare?'prepare':t?.kind??'ride',joints}
  }
}
