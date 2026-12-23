// SPDX-License-Identifier: MIT
import * as T from 'three'
import type {World} from '../../kernel/world'
import {clamp,plane} from '../../kernel/math'
import {CabinetArt} from './cabinet'
import {unit} from './chassis'
import {jackets,type Covers} from './decals'
import type {Song,Mode} from '../../systems/rhythm/songs'
import type {Deck} from '../../systems/rhythm/session'

export type PadPick={lane:number}|{op:'previous'|'next'|'play'|'resume'|'level'}
export function pickPad(x:number,y:number,d:Deck):PadPick|undefined{
  const r=Math.hypot(x,y)
  if(r>.52)return
  if(d.round?.paused)return r<.34?{op:'resume'}:undefined
  if(!d.round||d.round.finished){
    if(Math.abs(x)>.215&&Math.abs(y)<.22&&d.songs.length>1)return {op:x<0?'previous':'next'}
    if(!d.round&&y>.071&&y<.171&&Math.abs(x)<.216)return {op:'level'}
    if(r<.376)return {op:'play'}
    return {op:x<0?'previous':'next'}
  }
  if(r>=.132)return {lane:(Math.floor((Math.atan2(y,x)+Math.PI/2)*4/Math.PI)+8)%8}
}

/** The glass, the touch plane and the lens all use the same transform.
 * No second scene, player transport or global focal-length change. */
export class ArcadeView{
  private art=new Map<string,CabinetArt>()
  private shot?:{id:string;side:number}
  private blend=0
  private ray=new T.Raycaster()
  private point=new T.Vector3()
  private q=new T.Quaternion()
  private across=new T.Vector3()
  private target=new T.Vector3()
  private normal=new T.Vector3()
  private plane=new T.Plane()
  private screen?:T.Mesh
  pad=false
  record?:(song:Song,mode:Mode)=>number
  prefs={speed:1,status:'ready'}
  jackets?:()=>Promise<ImageBitmap>
  private covers?:Covers
  private pending=false
  private load(){
    if(this.pending||!this.jackets||this.covers)return
    this.pending=true
    void this.jackets().then(file=>{
      try{
        this.covers=jackets(file)
        for(const cabinet of this.art.values())cabinet.finish(this.covers)
      }finally{file.close()}
    }).catch(()=>{this.pending=false})
  }
  get framing(){return this.blend>0}
  get ready(){return this.blend>=.98}
  get hidePlayer(){return this.blend>.635}
  constructor(private scene:T.Scene,private w:World,private compact:boolean){}
  pick(camera:T.PerspectiveCamera,x:number,y:number,dragging=false){
    const mesh=this.screen,d=this.w.rhythm.active
    if(!mesh||!this.ready||!d)return
    this.ray.setFromCamera(new T.Vector2(x*2-1,1-y*2),camera)
    mesh.getWorldPosition(this.point);mesh.getWorldQuaternion(this.q)
    this.plane.setFromNormalAndCoplanarPoint(this.normal.set(0,0,1).applyQuaternion(this.q),this.point)
    if(!this.ray.ray.intersectPlane(this.plane,this.point))return
    mesh.worldToLocal(this.point)
    // A sweep crosses the boundary half a note early. Wait for the
    // finger to approach the new pad centre before firing the key.
    if(dragging){
      const lane=(Math.atan2(-this.point.y,this.point.x)+Math.PI/2)*4/Math.PI
      if(Math.abs(lane-Math.floor(lane)-.5)>.25)return
    }
    return pickPad(this.point.x,-this.point.y,d)
  }
  frame(cam:T.PerspectiveCamera,dt:number,skipMotion:boolean,manual:boolean){
    const w=this.w,a=w.actor,d=w.rhythm.active
    if(d)this.shot={id:d.id,side:d.side}
    for(const e of w.rhythm.cabinets){
      const distance=plane(a.p,e.p)
      let art=this.art.get(e.id)
      if(!art&&distance<32){
        this.load()
        art=new CabinetArt(e,this.compact,this.covers)
        this.art.set(e.id,art)
        this.scene.add(art.root)
      }
      if(!art)continue
      if(distance>48){
        art.dispose();this.art.delete(e.id)
      }else{
        art.root.visible=distance<28
        if(art.root.visible)art.draw(w.state.tick,d,this.record,this.pad,this.prefs)
      }
    }
    if(!this.shot)return
    const mesh=this.art.get(this.shot.id)?.screens[this.shot.side]
    this.blend=mesh&&!manual?(skipMotion?Number(!!d):clamp(this.blend+(d?dt/.8:-dt/.61))):0
    this.screen=mesh
    if(!mesh||!this.blend){if(!d)this.shot=undefined;return}
    // Glide up past the shoulder before easing square to the actual glass.
    const f=this.blend,u=f*f*f*(10+f*(-15+6*f))
    mesh.getWorldPosition(this.point);mesh.getWorldQuaternion(this.q)
    const portrait=cam.aspect<1
    // Work in glass-local units so a larger cabinet is visibly larger
    // on the floor, while the same fingers can still reach all eight pads.
    const glass=mesh.getWorldScale(this.across).x
    const distance=(portrait?1.06:.81)*glass/unit
    const span=glass*Math.max(1.14,1.092/cam.aspect)
    const fov=2*Math.atan(.5*span/distance)*180/Math.PI
    const arc=Math.sin(Math.PI*u)
    cam.getWorldDirection(this.target).multiplyScalar(cam.position.distanceTo(this.point)).add(cam.position)
    this.target.lerp(this.point,1-(1-u)**2)
    this.across.set(1,0,0).applyQuaternion(this.q)
    const edge=this.across.dot(this.normal.fromArray(a.p).sub(this.point))
    const offset=Math.abs(edge)<.075?(this.shot.side?1:-1):Math.sign(edge)
    this.point.add(this.normal.set(0,0,distance).applyQuaternion(this.q))
    cam.position.lerp(this.point,u).addScaledVector(this.across,-offset*.6*arc)
    cam.position.y+=.44*arc
    cam.lookAt(this.target)
    cam.fov+=(fov-cam.fov)*u;cam.filmOffset*=1-u
    cam.updateProjectionMatrix();cam.updateMatrixWorld()
  }
}
