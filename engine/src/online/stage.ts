// SPDX-License-Identifier: MIT
import * as T from 'three'
import type {View} from '../view/scene'
import type {Assets} from '../app/assets'
import type {Vec} from '../content/schema'
import {shuttlecock,mat,posts,net} from '../view/badmintonKit'
import {clamp} from '../kernel/math'
import {PeerMotion,PeerView} from './peers'
import type {RoomFrame,RoomActor} from './types'
import {ExchangePose} from './exchange'
import {RoomTimeline,roomDelayMs} from './timeline'
import {court} from './venues'

type Sample={t:number;p:Vec;v:Vec}
const up=new T.Vector3(0,1,0)
function circle(r:number,thick:number,color:number,alpha:number){
  const ring=new T.Mesh(new T.RingGeometry(r-thick,r,48),new T.MeshBasicMaterial({
    color,opacity:alpha,transparent:true,depthWrite:false,side:T.DoubleSide}))
  ring.rotation.x=-Math.PI/2
  return ring
}
function football(){
  const result=new T.Group()
  const geo=new T.IcosahedronGeometry(.119,0)
  const vertices=geo.getAttribute('position')
  const seen=new Set<string>()
  result.add(new T.Mesh(new T.SphereGeometry(.119,26,20),new T.MeshStandardMaterial({color:0xfff8e0,roughness:.7})))
  const patch=new T.CircleGeometry(.043,5),ink=new T.MeshStandardMaterial({color:0x132f43})
  for(let i=0;i<vertices.count;i++){
    const p=new T.Vector3().fromBufferAttribute(vertices,i)
    const key=p.toArray().join()
    if(seen.has(key))continue
    seen.add(key)
    const dot=new T.Mesh(patch,ink)
    dot.position.copy(p).setLength(.12);dot.lookAt(p.clone().multiplyScalar(3))
    result.add(dot)
  }
  geo.dispose()
  return result
}
function feather(){
  const obj=shuttlecock()
  const spark=new T.Mesh(new T.SphereGeometry(.043,10,8),new T.MeshBasicMaterial({color:0xfff297,transparent:true,opacity:.78}))
  spark.position.y=.008;obj.add(spark);obj.scale.setScalar(1.34)
  return obj
}
function accessories(){
  const root=new T.Group(),courtRoot=new T.Group(),bird=feather(),ball=football()
  const shadow=circle(.155,.155,0x15231f,.47),marker=circle(.42,.049,0xbaffdc,.97),target=circle(.24,.042,0xfde187,.91)
  const trail=new T.BufferGeometry(),points=new T.Float32BufferAttribute(new Float32Array(21),3)
  trail.setAttribute('position',points)
  const line=new T.Line(trail,new T.LineBasicMaterial({transparent:true,color:0xfff4ab,opacity:.54,depthWrite:false}))
  line.frustumCulled=false
  courtRoot.position.fromArray(court);courtRoot.add(mat(),net(),posts())
  root.name='shared-sports';root.add(bird,ball,shadow,marker,target,courtRoot,line)
  return {root,courtRoot,bird,ball,shadow,marker,target,line,points}
}
function release(root:T.Object3D){
  root.traverse(x=>{
    const mesh=x as T.Mesh
    mesh.geometry?.dispose()
    for(const m of Array.isArray(mesh.material)?mesh.material:[mesh.material]){
      if(m instanceof T.MeshStandardMaterial||m instanceof T.MeshBasicMaterial)m.map?.dispose()
      m?.dispose()
    }
  })
  root.removeFromParent()
}
export class RoomStage{
  private timeline=new RoomTimeline()
  private peers:PeerView
  private exchange=new ExchangePose()
  get exchangeYaw(){
    const a=this.view.w.actor
    if(a.riding||a.seated||a.held||a.water?.swimming||a.transition||a.device||this.view.phone||this.view.eyeView||Math.hypot(a.v[0],a.v[2])>.35)return
    return this.exchange.facing(this.self)
  }
  private kit?:ReturnType<typeof accessories>
  private f?:RoomFrame
  private local?:RoomActor
  private anchor=new PeerMotion()
  private samples:Sample[]=[]
  private self=''
  private tracking=false
  private spectator=false
  set watching(value:boolean){
    if(this.spectator!==value){this.tracking=false;this.spectator=value}
  }
  private food?:T.Object3D
  private tray=new T.Vector3()
  private start=new T.Vector3()
  private lastOwner=''
  private passAt=0
  private citizen?:{id:string;at:number;recipient?:string}
  private called=0
  // A bystander can still be playing a private game on the same court.
  // Keep the room simulation live, but only draw one set of players and kit.
  private get visibleGame(){
    const g=this.f?.game,s=this.view.w.state
    if(g&&!this.local&&!this.spectator&&(g.sport==='badminton'?s.badminton:s.football||s.training))return
    return g
  }
  get onPitch(){return this.visibleGame?.sport==='football'}
  get resident(){
    const c=this.citizen
    if(!c)return
    const elapsed=(performance.now()-c.at)/1000
    if(elapsed>2.8)return
    const face=this.f?.actors.find(a=>a.id===c.recipient)?.p
    return {id:c.id,elapsed,face}
  }
  get carry():Vec|undefined{
    const w=this.view.w,a=w.actor,p=this.f?.parcel
    if(!p||p.delivered||p.holder!==this.self||a.seated||a.held||a.riding||a.transition||a.water?.swimming||this.view.phone)return
    return [0,1.06,p.offerUntil?-.56:-.43]
  }
  private ball=new T.Vector3()
  private drift=new T.Vector3()
  private dest=new T.Vector3()
  private center=new T.Vector3()
  constructor(private view:View,data:Assets){
    this.peers=new PeerView(view.scene,data,view.compact||view.software)
  }
  push(f:RoomFrame,id:string,now:number){
    this.self=id
    const g=f.game
    for(const e of f.events){
      if(e.id<=this.called)continue
      this.called=e.id
      if(e.kind==='line'&&(e.actor==='town.he'||e.actor==='town.ning')&&f.tick-e.at<70){
        this.citizen={id:e.actor,at:now,recipient:f.parcel?.holder}
      }
    }
    const at=this.timeline.push(f.tick,now)
    const member=g?.players.includes(id)
    this.local=member?f.actors.find(a=>a.id===id):undefined
    this.peers.push(this.exchange.sample(f,at).filter(a=>member||a.id!==id),at)
    if(this.local)this.anchor.push(this.local,at)
    if(g){
      if(!this.kit){this.kit=accessories();this.view.scene.add(this.kit.root)}
      const prev=this.f?.game
      if(!prev||g.sport!==prev.sport||g.phase==='ready'&&prev.phase!=='ready'||at-(this.samples.at(-1)?.t??0)>700){
        this.samples=[];this.tracking=false
      }
      this.samples.push({t:at,p:g.ball,v:g.velocity})
      if(this.samples.length>14)this.samples.shift()
    }else{
      this.samples=[];this.tracking=false
      if(this.kit)this.kit.root.visible=false
    }
    this.f=f
  }
  private interpolate(t:number,out:T.Vector3){
    let k=0
    while(k+2<this.samples.length&&this.samples[k+1].t<=t)k++
    const l=this.samples[k],r=this.samples[k+1]??l
    if(!l)return out
    const s=clamp((t-l.t)/Math.max(1,r.t-l.t))
    return out.set(l.p[0]+s*(r.p[0]-l.p[0]),l.p[1]+s*(r.p[1]-l.p[1]),l.p[2]+s*(r.p[2]-l.p[2]))
  }
  draw(dt:number){
    const now=performance.now(),g=this.visibleGame,cam=this.view.camera,k=this.kit
    const me=this.local
    if(k)k.root.visible=!!g
    if(g&&k){
      const bird=g.sport==='badminton',s=me?.team===1?-1:1
      const b=this.interpolate(now-roomDelayMs,this.ball)
      const floor=bird?court[1]+.032:-2.844
      if(me||this.spectator){
        const [x,y,z]=me?this.anchor.sample(now).p:court
        const portrait=cam.aspect<1
        const airborne=bird?clamp((b.y-floor-2.17)/3.4):0
        const fx=bird?(portrait?81:70)+airborne*9:portrait?74:56
        const smooth=this.tracking?1-Math.exp(-10*Math.min(.25,dt)):1
        if(bird){
          // The gym wall is just behind the baseline. A longer camera arm
          // would exit the building. Tilt down to frame both near corners.
          this.dest.set(court[0]+8.16*s,court[1]+(portrait?5.66:5.26),court[2]+(z-court[2])*(g.doubles?.09:.17))
          this.center.set(court[0]+2.56*s,court[1]+.26+airborne*.96,court[2]+(z-court[2])*(g.doubles?.08:.12))
        }else if(!me){
          // Follow the play from above the touchline. Use ground height, not
          // flight height, so the horizon stays level through a lofted pass.
          const side=clamp((b.x+284.728)*.29,-8,8)
          this.dest.set(b.x+side,floor+(portrait?25:18.2),b.z+16)
          this.center.set(b.x+side*.25,floor+.7,b.z-1)
        }else{
          const vx=clamp((b.x-x)*.34,-5.2,5.2),vz=clamp((b.z-z)*.25,-4.4,4.4)
          const lift=clamp((Math.hypot(b.x-x,b.z-z)-7)*.2,0,7)
          this.dest.set(x+vx*.44,y+9.2+lift+(portrait?2:0),z+s*(11.4+lift)+(vz*.36))
          this.center.set(x+vx,y+.4,z-4.55*s+vz)
        }
        if(!this.tracking){cam.position.copy(this.dest);this.drift.copy(this.center)}
        else {cam.position.copy(this.pan.lerp(this.dest,smooth));this.drift.lerp(this.center,smooth)}
        this.pan.copy(cam.position)
        cam.lookAt(this.drift)
        cam.fov=fx;cam.updateProjectionMatrix();cam.updateMatrixWorld()
        k.marker.position.set(x,floor+.008,z)
        k.marker.material.color.setHex(me?.team===1?0xffbb65:0x75fbd4)
        this.tracking=true
      }else this.tracking=false
      k.marker.visible=!!me;k.bird.visible=k.courtRoot.visible=bird;k.ball.visible=!bird
      k.shadow.position.set(b.x,floor+.005,b.z)
      k.shadow.scale.setScalar(bird?.53:1.12)
      k.shadow.material.opacity=clamp(.58-.065*(b.y-floor),.18,.59)
      if(bird){
        k.bird.position.copy(b)
        if(Math.hypot(...g.velocity)>.05)k.bird.quaternion.setFromUnitVectors(up,this.spin.fromArray(g.velocity).normalize().negate())
      }else{
        k.ball.position.copy(b)
        k.ball.rotation.z-=dt*g.velocity[0]/.119;k.ball.rotation.x+=dt*g.velocity[2]/.119
      }
      k.target.visible=!!me&&bird&&!!g.target&&g.phase==='live'
      if(g.target)k.target.position.set(g.target[0],floor+.004,g.target[2])
      k.line.visible=bird&&g.phase==='live'
      if(k.line.visible){
        for(let i=0;i<7;i++){
          const p=this.interpolate(now-roomDelayMs-i*12,this.tail)
          k.points.setXYZ(i,p.x,p.y,p.z)
        }
        k.points.needsUpdate=true
      }
    }
    this.peers.update(now,cam,g?this.ball.toArray():undefined,me?.id,g?undefined:this.f?.game?.sport)
    this.serveLunch(now)
  }
  private serveLunch(now:number){
    const p=this.f?.parcel
    if(!p||p.delivered){
      if(this.food)this.food.visible=false
      this.lastOwner=''
      return
    }
    const actor=this.f?.actors.find(a=>a.id===p.holder)
    if(!actor)return
    if(!this.food){
      // Borrow the campus bag's model only. The single-player physics entity
      // and its transform remain owned by the local save.
      const mesh=this.view.bindings.get('errand.supper')?.mesh
      if(!mesh)return
      this.food=mesh.clone(true);this.food.name='room-supper'
      this.view.scene.add(this.food)
    }
    const item=this.food,local=p.holder===this.self
    const center=local&&this.carry
    if(center)this.view.player.root.localToWorld(this.tray.fromArray(center))
    else if(local||actor.mode!=='foot'||!this.peers.parcelPoint(p.holder,this.tray)){
      item.visible=false
      return
    }
    if(this.lastOwner!==p.holder){
      const passing=this.lastOwner&&item.visible&&item.position.distanceTo(this.tray)<3.5
      this.start.copy(passing?item.position:this.tray);this.passAt=passing?now:now-430
      this.lastOwner=p.holder
    }
    item.visible=true
    const u=clamp((now-this.passAt)/420),smooth=u*u*(3-2*u)
    item.position.lerpVectors(this.start,this.tray,smooth)
    item.position.y+=.06*Math.sin(u*Math.PI)
    item.rotation.set(0,local?this.view.player.root.rotation.y:actor.yaw,0)
  }
  private pan=new T.Vector3()
  private spin=new T.Vector3()
  private tail=new T.Vector3()
  /** Restore all hidden solo meshes even if a renderer pass throws. */
  mask(solo:T.Object3D[]){
    const g=this.visibleGame
    if(!g&&!this.f?.parcel)return
    const hidden:T.Object3D[]=[]
    const hide=(element?:T.Object3D)=>{
      if(element?.visible){element.visible=false;hidden.push(element)}
    }
    if(this.local||this.spectator)solo.forEach(hide)
    const food=this.view.bindings.get('errand.supper')
    if(this.f?.parcel&&this.view.w.actor.held!=='errand.supper'){hide(food?.mesh);hide(food?.shadow)}
    if(g?.sport==='badminton')hide(this.view.scene.getObjectByName('badminton'))
    else if(g?.sport==='football'){
      const ball=this.view.bindings.get('liuyi.ball')
      hide(ball?.mesh);hide(ball?.shadow)
    }
    return ()=>{for(const item of hidden)item.visible=true}
  }
  dispose(){
    this.food?.removeFromParent()
    this.peers.dispose()
    if(this.kit)release(this.kit.root)
    this.tracking=false
  }
}
