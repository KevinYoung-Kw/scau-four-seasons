// SPDX-License-Identifier: MIT
import {type Group,Object3D,Scene,Vector3} from 'three'
import type {Entity,Vec} from '../../content/schema'
import {resolvePortrait} from '../../content/portrait'
import {clamp,delta,look,plane,vadd,wave} from '../../kernel/math'
import {HZ,type TravelState,type Vehicle} from '../../kernel/protocol'
import {rimHandoff,steeringTurn} from '../../systems/cabin'
import {manifest,services} from '../../systems/shuttleService'
import {Sightlines} from '../sightlines'
import {serviceRange} from '../../systems/shuttleCall'
import {stepAside,waitingPose,walkingAt,walkLimit,reliefManifest,reliefSlot,slideTicks} from '../../systems/shuttleFoot'
import {transferSample} from '../../systems/transfer'
import {createAvatar,type AvatarFrame} from '../avatar'
import {cabinRim} from '../avatar/rim'
import type {Cage} from '../atelier/cage'
import type {Transit} from '../transit'

type Arrival=Pick<Transit,'stageCrew'|'stagingCrew'>

type Binding={e:Entity;mesh:Object3D}
type Model=ReturnType<typeof createAvatar>
type Spec=NonNullable<Entity['ride']>
// The driver's hands and feet use the same rim geometry and pedal anchors
// as the human's. The mesh origin is the road contact, not the body centre.
function controls(mesh:Object3D,s:Spec,v:Vehicle):AvatarFrame['ride']{
  const axis=new Vector3(...s.steeringAxis!).normalize(),pivot=new Vector3(...s.steeringPivot!)
  const offset=new Vector3(s.seat[0],0,s.seat[2])
  const rim=cabinRim(mesh,mesh.quaternion.clone().invert(),axis,pivot.clone().sub(offset).toArray(),
    pivot.distanceTo(new Vector3(...s.grip)),steeringTurn(s,v))
  function point(p:Vec,side:-1|1,turn=false):Vec{
    const at=new Vector3(...p)
    if(side===-1)at.x=2*s.seat[0]-at.x
    if(turn)at.sub(pivot).applyAxisAngle(axis,rimHandoff(rim.turn,side).turn).add(pivot)
    return at.sub(offset).toArray()
  }
  return {seat:[0,s.seat[1],0],cabin:{rim,steps:s.cabin!.steps},leftGrip:point(s.grip,-1,true),rightGrip:point(s.grip,1,true),
    leftRest:point(s.foot,-1),rightRest:point(s.foot,1)}
}

const portraits=[
  resolvePortrait({model:'atelier',look:'jun',style:'side',attire:'pine',height:176,dye:'ink'}),
  resolvePortrait({model:'atelier',look:'ning',style:'tail',attire:'varsity',height:165}),
  resolvePortrait({model:'atelier',look:'qiao',style:'fringe',attire:'mist',height:178}),
  resolvePortrait({model:'atelier',look:'lin',style:'bob',attire:'sprig',height:167,dye:'walnut'}),
  resolvePortrait({model:'atelier',look:'jun',style:'crop',attire:'relay',height:181}),
  resolvePortrait({model:'atelier',look:'ning',style:'knot',attire:'scholar',height:169,dye:'darkTea'})
]
/** One model per nearby identity. A rider is the same rig at the curb,
 * during the exchange, on the bench and on the walk away from the stop. */
export class ShuttleCrew{
  private people=new Map<number,Model>()
  private sight=new Sightlines()
  prepareApproach(compile:(objects:Group)=>void){
    for(const {root} of this.people.values())this.sight.prepareHorizon(root,compile)
  }
  cover(state:TravelState,bindings:ReadonlyMap<string,Binding>){
    this.sight.begin(0)
    const [x,,z]=state.actor.p
    for(const id of services.keys()){
      const mesh=bindings.get(id)?.mesh
      if(mesh?.visible&&(state.vehicles[id]?.service||state.vehicles[id]?.curb?.relief))
        this.sight.horizon(mesh,Math.hypot(mesh.position.x-x,mesh.position.z-z),serviceRange)
    }
    for(const {root} of this.people.values()){
      this.sight.horizon(root,Math.hypot(root.position.x-x,root.position.z-z),walkLimit)
    }
  }
  restore(){this.sight.end()}
  constructor(private scene:Scene,private data:ArrayBuffer,private cage?:Cage){}
  private assembling=new Map<number,Generator<void,void>>()
  private *build(index:number):Generator<void,void>{
    const a=createAvatar(this.data)
    try{
      const p=portraits[index===0?0:1+(index-1)%(portraits.length-1)]
      a.setOutfit(p.attire==='authored'?'home':p.attire)
      if(this.cage){
        yield
        a.setPortrait(this.cage,p,false,'torso')
        yield
        a.setPortrait(this.cage,p,false)
      }
      a.root.visible=false
      this.scene.add(a.root)
      this.people.set(index,a)
    }finally{
      this.assembling.delete(index)
      if(!this.people.has(index))a.dispose()
    }
  }
  private actor(index:number,arrival?:Arrival){
    const live=this.people.get(index)
    if(live)return live
    let build=this.assembling.get(index)
    if(!build)this.assembling.set(index,build=this.build(index))
    // A skip resumes a partially built person synchronously. Never start
    // a second rig, or publish an actor with an unfinished portrait.
    if(arrival?.stageCrew(index,build))return
    while(!build.next().done){ /* direct arrival */ }
    return this.people.get(index)
  }
  update(state:TravelState,dt:number,bindings:ReadonlyMap<string,Binding>,arrival?:Arrival){
    if(this.people.size)for(const a of this.people.values())a.root.visible=false
    const observer=state.actor.p,t=state.tick
    for(const [id,line] of services){
      const b=bindings.get(id),v=state.vehicles[id]
      if(!b||!v)continue
      const s=v.service
      for(const walker of v.curb?.walking??[]){
        const pose=walkingAt(walker,t)
        if(plane(observer,pose.p)<walkLimit)this.foot(walker.rider,id,dt,t,pose,arrival)
      }
      const r=v.curb?.relief
      if(!s&&!r)continue
      const {driver,riders}=s?manifest(id,s,t):reliefManifest(id,r!,t)
      if(b.mesh.visible){
        const tr=state.actor.transition
        const shift=r?r.returning===undefined?1:clamp(1-(t-r.returning)/slideTicks):
          tr?.host===id&&tr.kind==='mount'?clamp((tr.index/tr.duration-.04)*2.3):0
        let adjacent
        if(shift){
          const seat=b.e.seat!.slots.find(k=>k.id===reliefSlot)!,spec=b.e.ride!
          const start=delta(spec.seat,spec.offset)
          const at=vadd(start,delta(seat.at,start),shift*shift*(3-2*shift))
          at[1]+=.045*Math.sin(Math.PI*shift)
          adjacent={...seat,at}
        }
        this.pose(this.actor(0,arrival),driver.id,v,b,dt,t,driver.progress,false,adjacent)
        for(const r of riders){
          const slot=b.e.seat!.slots.find(s=>s.id===r.seat)!
          const k=Number(r.id.split('.').at(-1))
          this.pose(this.actor(k+1,arrival),r.id,v,b,dt,t,r.progress,r.leaving,slot)
        }
      }
      for(let k=0;k<line.stops.length;k++){
        const rider=this.people.get(k+1)
        if(plane(observer,line.stops[k].waiting)>walkLimit||rider?.root.visible)continue
        let waiting=waitingPose(id,k,v,t)
        // clearQueue has already run on the fixed boarding tick, while
        // Presentation may still be drawing the final stride to the door.
        // Keep this rider in that stride until the manifest takes over.
        if(!waiting&&s?.phase==='boarding'&&s.stop===k&&v.curb?.vacant.includes(k)&&(rider||this.assembling.has(k+1))){
          const enter=s.initial?(s.guestAt??s.since):s.since+3*HZ
          if(t>=enter-1&&t<enter)waiting=waitingPose(id,k,{...v,curb:{...v.curb,vacant:[]}},t)
        }
        if(waiting)this.foot(k,id,dt,t,waiting,arrival)
      }
    }
    if(!arrival?.stagingCrew)this.clearPending()
    for(const [key,a] of this.people){
      if(!a.root.visible){a.root.removeFromParent();a.dispose();this.people.delete(key)}
    }
  }
  private foot(k:number,id:string,dt:number,tick:number,pose:{p:Vec;yaw:number;speed:number},arrival?:Arrival){
    const a=this.actor(k+1,arrival),{p,yaw,speed}=pose
    if(!a)return
    a.root.name=id+'.rider.'+k;a.root.visible=true
    a.root.position.fromArray(p);a.root.rotation.set(0,yaw,0,'YXZ')
    a.update({dt,time:tick/HZ,action:'free',contact:0,side:1,speed,strafe:0,vertical:0,grounded:true,
      steer:0,charge:0,release:0,pitch:0,held:null,carry:null,yaw,looking:Math.sin(tick/HZ*.84+k)*.19,ride:null})
  }
  private pose(a:Model|undefined,id:string,v:Vehicle,b:Binding,dt:number,tick:number,progress:number,leaving:boolean,
    slot?:NonNullable<Entity['seat']>['slots'][number]){
    if(!a)return
    const s=b.e.ride!,mesh=b.mesh,root=a.root
    root.name=id;root.visible=true
    const cushion=slot?vadd(slot.at,s.offset):s.seat,height=slot?.height??s.seat[1]-.345
    const dock:Vec=[cushion[0],cushion[1]-height,cushion[2]],side=slot?1:-1
    const via=slot?vadd(slot.entry!,s.offset):s.cabin!.entry[0]
    const walk=slot?stepAside(via,leaving):vadd(via,[side*.93,0,-.92])
    const yaw=slot?.yaw??0,initialYaw=leaving?-Math.PI+.41:look(walk,via)
    const pose=transferSample({kind:'sit',passenger:true,walk,via,dock,host:b.e.id,id,side,yaw,
      index:0,duration:211,reversing:false,initialPitch:0,initialYaw},progress)
    const driving=!slot&&progress===1,angle=wave(v.yaw+pose.body)
    root.position.fromArray(driving?[s.seat[0],0,s.seat[2]]:pose.p).applyQuaternion(mesh.quaternion).add(mesh.position)
    root.rotation.set(driving?v.pitch:0,angle,driving?v.roll:0,'YXZ')
    const local=(p:Vec):Vec=>new Vector3(...delta(p,pose.p)).applyAxisAngle(new Vector3(0,1,0),-pose.body).toArray()
    const tilt=clamp((progress-.87)/.13)
    const action=driving?'ride':pose.stage?'sit':'free'
    a.update({dt,time:tick/HZ,action,contact:driving?1:pose.dock,side,
      speed:driving?v.speed:pose.stage?0:(leaving?-1:1)*1.45,strafe:0,vertical:0,grounded:true,
      steer:driving?v.steer:0,charge:0,release:0,pitch:0,held:null,carry:null,yaw:angle,
      looking:driving?v.steer*.5:Math.sin(tick/HZ*.83)*.18*tilt,
      ride:driving?controls(mesh,s,v):null,
      transfer:pose.stage&&progress<1?{via:local(via),dock:local(dock),stage:pose.stage}:undefined,
      sitting:action==='sit'?{height,depth:slot?.depth??.415,yaw:Math.sin(tick/HZ*.83)*.18*tilt,
        passengerTurn:progress<1?wave(yaw-pose.body):undefined}:undefined})
  }
  private clearPending(){
    if(!this.assembling.size)return
    for(const job of this.assembling.values())job.return()
    this.assembling.clear()
  }
  dispose(){
    this.clearPending()
    this.sight.dispose()
    for(const a of this.people.values()){a.root.removeFromParent();a.dispose()}
    this.people.clear()
  }
}
