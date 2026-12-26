// SPDX-License-Identifier: MIT
import * as T from 'three'
import type {Entity,Vec} from '../../content/schema'
import {patrol,bike,eyeHeight} from '../../systems/collection'
import {binHandle} from '../../systems/binGeometry'
import {HZ,type TravelState} from '../../kernel/protocol'
import {towBracket} from './collection'
import {resolvePortrait} from '../../content/portrait'
import {createAvatar} from '../avatar'
import type {Cage} from '../atelier/cage'

type Binding={e:Entity;mesh:T.Object3D}
const up=new T.Vector3(0,1,0)
function point(b:Binding,at:Vec){
  return new T.Vector3(...at).applyQuaternion(b.mesh.quaternion).add(b.mesh.position)
}
const segments=6
export class TowView{
  private rider?:ReturnType<typeof createAvatar>
  private ropes:T.InstancedMesh
  private lateral=new T.Vector3()
  private span=new T.Vector3()
  private link=new T.Object3D()
  private brackets=new Map<string,ReturnType<typeof towBracket>>()
  constructor(private scene:T.Scene,private data:ArrayBuffer,private cage:Cage|undefined,count:number){
    this.ropes=new T.InstancedMesh(new T.CylinderGeometry(.011,.011,1,8),
      new T.MeshStandardMaterial({color:0xe2a655,roughness:.78}),segments*(2*count+3))
    this.ropes.name='Collection.Tethers'
    this.ropes.frustumCulled=false
    this.ropes.instanceMatrix.setUsage(T.DynamicDrawUsage)
    scene.add(this.ropes)
  }
  private rope(a:T.Vector3,b:T.Vector3){
    const link=this.link,sag=Math.min(.005,a.distanceTo(b)*.008)
    let from=a
    for(let i=1;i<=segments;i++){
      const t=i/segments,end=a.clone().lerp(b,t)
      end.y-=sag*4*t*(1-t)
      link.position.lerpVectors(from,end,.5)
      link.scale.y=from.distanceTo(end)+.002
      link.quaternion.setFromUnitVectors(up,new T.Vector3().subVectors(end,from).normalize())
      link.updateMatrix()
      this.ropes.setMatrixAt(this.ropes.count++,link.matrix)
      from=end
    }
  }
  update(s:TravelState,dt:number,bindings:ReadonlyMap<string,Binding>,remote?:ReadonlyMap<string,string[]>){
    const c=s.collection!
    this.ropes.count=0
    for(const bracket of this.brackets.values())bracket.mesh.visible=false
    for(const id of [bike,patrol]){
      const rail=bindings.get(id)?.mesh.getObjectByName('Collection.Rail')
      if(rail)rail.visible=id===patrol?c.duty.length>0:c.owner===id&&c.train.length>0||!!remote?.get(id)?.length
    }
    const draw=(id:string,train:string[])=>{
      if(!train.length)return
      let b=bindings.get(id)!
      if(!b?.mesh.visible)return
      const rack=b.e.view?.kind==='collectionBike'
      let eyeZ=.824
      if(!rack){
        let bracket=this.brackets.get(id)
        if(!bracket){
          bracket=towBracket(b.e)
          this.brackets.set(id,bracket)
          this.scene.add(bracket.mesh)
        }
        // Use the same interpolated root as both clamp seats and the pin.
        // A world-up post peels away when the vehicle pitches or rolls.
        const {mesh,z}=bracket
        mesh.visible=true
        mesh.position.copy(b.mesh.position)
        mesh.quaternion.copy(b.mesh.quaternion)
        eyeZ=z
      }
      for(const [i,key] of train.entries()){
        const bin=bindings.get(key)!
        if(!bin?.mesh.visible)break
        const across=this.lateral.set(1,0,0).applyQuaternion(bin.mesh.quaternion)
        const centre=point(b,i?[0,.446,.321]:[0,eyeHeight,eyeZ])
        const near=centre.sub(bin.mesh.position).dot(across)<0?-1:1
        for(const side of [-1,1]){
          const eye=i?point(b,[side*.19,.446,.321]):point(b,[side*(rack ? .085 : .034),eyeHeight,eyeZ])
          const knot=point(bin,[side*binHandle.tieX,binHandle.y+.015,binHandle.z-.012])
          // An oblique pickup loads the near strand first. Pay out the
          // opposite strand once its line clears the fingers on the bar.
          const span=this.span.subVectors(eye,knot)
          if(side!==near&&-side*span.dot(across)>Math.max(binHandle.tieX,.58*span.length()))continue
          this.rope(eye,knot)
        }
        b=bin
      }
    }
    if(c.owner)draw(c.owner,c.train)
    if(remote)for(const [id,train] of remote)draw(id,train)
    draw(patrol,c.duty)
    for(const [id,{mesh}] of this.brackets)if(!mesh.visible){
      this.brackets.delete(id);mesh.removeFromParent()
      mesh.geometry.dispose();mesh.material.dispose()
    }
    this.ropes.visible=this.ropes.count>0
    if(this.ropes.visible)this.ropes.instanceMatrix.needsUpdate=true
    // The optional demo rider has no binding in the playable plaza.
    // Always finish drawing the player's tethers before testing for it.
    const unit=c.duty.length?bindings.get(patrol)?.mesh:undefined
    if(this.rider)this.rider.root.visible=!!unit?.visible
    if(!unit?.visible)return
    if(!this.rider){
      this.rider=createAvatar(this.data)
      this.rider.setOutfit('relay')
      this.rider.setPortrait(this.cage,resolvePortrait({model:'atelier',look:'jun',style:'crop',attire:'relay',height:174}),false)
      this.rider.root.name='clean.patrol.driver'
      this.scene.add(this.rider.root)
    }
    const a=this.rider,spec=bindings.get(bike)!.e.ride!
    a.root.position.copy(unit.position);a.root.rotation.setFromQuaternion(unit.quaternion,'YXZ')
    const turn=-Math.atan(spec.wheelbase*12*6.2/Math.hypot(12*Math.sin(c.phase),6.2*Math.cos(c.phase))**3)
    const fork=unit.getObjectByName('Steering')!
    fork.quaternion.setFromAxisAngle(new T.Vector3(...spec.steeringAxis).normalize(),turn)
    for(const part of ['FrontWheel','RearWheel'])unit.getObjectByName(part)!.rotation.x=-c.distance/.21
    const grip=(side:number):Vec=>{
      const [x,y,z]=spec.grip
      return new T.Vector3(side*x,y,z).sub(fork.position).applyQuaternion(fork.quaternion).add(fork.position).toArray()
    }
    a.update({dt,time:s.tick/HZ,action:'ride',side:1,speed:2.45,contact:1,grounded:true,strafe:0,vertical:0,
      steer:turn,charge:0,release:0,pitch:0,yaw:a.root.rotation.y,
      held:null,carry:null,looking:turn*.5,ride:{seat:spec.seat,leftGrip:grip(-1),rightGrip:grip(1),
        leftRest:[-spec.foot[0],spec.foot[1],spec.foot[2]],rightRest:spec.foot}})
  }
}
