// SPDX-License-Identifier: MIT
import type {ExtraHost} from '../../src/app/extraApi'
import type {AvatarOutfit} from '../../src/view/avatar'
import {carryPose} from '../../src/systems/toolPose'
import {palmSockets} from '../../src/systems/palmSockets'
import {clamp,dist,forward,plane} from '../../src/kernel/math'
import type {Round,Bot} from './match'
import {availability,inGarage,type Cache} from './rules'
import {FieldArt} from './air'
import {overflight} from './vista'
import {along,groundAt} from './flight'

const shirts:AvatarOutfit[]=['court','trail','varsity','expedition','pine','relay','kapok','mist','sprig','home','weave']
const colors=[0xab6442,0xcd9f48,0x528c82,0xb75141,0x4979a4]
export function scenario(h:ExtraHost,m:Round){
  const {gfx:T,view:v}=h,art=new FieldArt(T),root=new T.Group(),planeModel=art.plane()
  const vista=overflight(h,art,m.drop.p)
  const canopy=art.wing(0xc76937),secondary=art.wing(0x42866e)
  const harness=new T.Group()
  const pack=h.chest([0,.934,.188],'pack',0,true)
  pack.root.scale.set(.69,.83,.66);harness.add(pack.root)
  for(const side of [-1,1]){
    art.block(harness,0x263935,[side*.186,1.24,0],[.049,.43,.266])
    art.block(harness,0xf6b650,[side*.186,1.276,.14],[.052,.066,.026])
  }
  v.player.root.add(harness)
  v.activityPose=()=>{
    if(!m.airborne)return
    const elapsed=m.clock-m.stageAt
    const flight={bank:m.w.actor.motion.right*.53,brace:clamp(1-m.altitude/4),seconds:elapsed}
    if(m.phase==='fall')return {flight}
    return {flight,line:{hand:'right',aim:[.73,2.64,-.38],elapsed,tension:25,
      other:{hand:'left',aim:[-.73,2.64,-.38],elapsed,tension:25}}}
  }
  const curtain=art.keep(new T.MeshBasicMaterial({color:0x6195f2,side:T.DoubleSide,opacity:.15,transparent:true,depthWrite:false}))
  const wall=new T.Mesh(art.keep(new T.CylinderGeometry(1,1,1,160,1,true)),curtain)
  const horizon=new T.Mesh(art.keep(new T.CylinderGeometry(1,1,1,160,1,true)),
    art.keep(new T.MeshBasicMaterial({color:0x82d6ff,side:T.DoubleSide,transparent:true,opacity:.86,depthWrite:false})))
  wall.frustumCulled=horizon.frustumCulled=false
  const guide=art.keep(new T.MeshBasicMaterial({color:0xffd683,side:T.DoubleSide,transparent:true,opacity:.5,depthWrite:false}))
  const drop=new T.Mesh(art.keep(new T.CylinderGeometry(.48,2.15,1,24,1,true)),guide)
  root.add(drop)
  let edgeAt=-1
  function ringEdge(){
    const r=m.ring
    const gap=Math.abs(plane(m.you.p,r.p)-r.r)
    wall.visible=horizon.visible=m.phase==='play'&&gap<295&&r.r>.1
    if(!wall.visible||m.clock<edgeAt)return
    edgeAt=m.clock+(gap>30?.16:.045)
    const a=wall.geometry.attributes.position,b=horizon.geometry.attributes.position
    const sc=m.w.physics.stream!.data
    for(let i=0;i<=160;i++){
      const angle=2*Math.PI*i/160,x=r.p[0]+Math.sin(angle)*r.r,z=r.p[2]+Math.cos(angle)*r.r
      const terrain=sc.inBounds(x,z,1)?groundAt(m.w,[x,0,z]):0
      a.setXYZ(i,x,terrain+38,z);a.setXYZ(i+161,x,terrain-13,z)
      b.setXYZ(i,x,terrain+.68,z);b.setXYZ(i+161,x,terrain+.5,z)
    }
    a.needsUpdate=b.needsUpdate=true
    curtain.opacity=(m.outOfBounds?.24:.105)+.023*Math.sin(m.clock*2)
  }
  const sites=m.ports.map(e=>{
    const beacon=art.beacon(e.code)
    beacon.root.position.fromArray(e.p)
    root.add(beacon.root)
    return beacon
  })
  const cases=new Map<Cache,ReturnType<ExtraHost['chest']>>()
  root.add(wall,horizon,planeModel.root,canopy);v.scene.add(root)
  const mark=art.keep(new T.MeshBasicMaterial({color:0xf5fb78,side:T.DoubleSide,depthWrite:false}))
  const lozenge=art.keep(new T.RingGeometry(.069,.115,4))
  const trails=Array.from({length:30},()=>{
    const streak=new T.Mesh(art.keep(new T.BoxGeometry(1,1,1)),art.keep(new T.MeshBasicMaterial({color:0xff965c})))
    streak.visible=false;root.add(streak)
    return streak
  })
  const kit=m.w.defs.get('kit.wave')!,size=kit.body!.shape==='box'?kit.body!.size:[.19,.22,.48] as [number,number,number]
  // Share the campus tool mesh. The chest bone follows walking and leaning.
  const sling=v.bindings.get(kit.id)!.mesh.clone(true)
  sling.scale.setScalar(1);sling.visible=false
  sling.rotation.set(0,Math.PI/2,-1.03,'ZXY')
  sling.position.set(.015,.094,.205)
  v.player.rig.thorax.add(sling)
  const grips=palmSockets('blaster',size,kit.grip?.sockets)
  function newRunner(){
    const avatar=h.avatar()
    const launcher=v.bindings.get('kit.wave')!.mesh.clone(true)
    launcher.visible=true;launcher.scale.setScalar(1)
    avatar.root.add(launcher)
    avatar.setMask(true,'visor')
    root.add(avatar.root)
    return {avatar,launcher,id:-1}
  }
  const pool:ReturnType<typeof newRunner>[]=[]
  // At distance a reduced rig, animated by the same velocity, replaces the
  // full facial, finger and clothing simulation used for nearby players.
  const rivals=m.bots.map(b=>{
    const group=new T.Group(),cloth=colors[b.id%5],chute=secondary.clone()
    art.ellipse(group,0xc69672,[0,1.58,0],[.145,.18,.15])
    art.ellipse(group,0x293d40,[0,1.68,.015],[.16,.13,.16])
    art.block(group,cloth,[0,1.58,-.124],[.256,.096,.067])
    art.ellipse(group,cloth,[0,1.175,0],[.243,.356,.16])
    art.ellipse(group,0x384546,[0,1.21,.155],[.185,.239,.12])
    const legs=[-1,1].map(dir=>{
      const item=new T.Group()
      item.position.set(dir*.105,.89,0)
      art.ellipse(item,0x304255,[0,-.226,0],[.097,.26,.113])
      art.ellipse(item,0x384655,[0,-.575,.01],[.078,.245,.093])
      art.block(item,0xeff1e4,[0,-.822,-.04],[.16,.115,.27])
      art.ellipse(group,cloth,[dir*.22,1.23,-.135],[.082,.097,.257]).rotation.x=-.38
      group.add(item)
      return item
    })
    const gun=art.block(group,0xff7536,[.085,1.28,-.49],[.115,.13,.58])
    const tell=new T.Mesh(lozenge,mark)
    root.add(group,chute,tell)
    return {group,chute,legs,gun,tell}
  })
  const sight=new T.Vector3(),separation=new T.Vector3(),wingAt=new T.Vector3()
  // A canopy on the near side of the follow camera can fill most of the
  // viewport. Cull only fabric crossing the segment to the player's harness.
  function blocksCamera(b:Bot){
    const eye=v.camera.position
    sight.fromArray(m.you.p);sight.y+=1.55;sight.sub(eye)
    wingAt.fromArray(b.p);wingAt.y+=4.91
    separation.copy(wingAt).sub(eye)
    const q=clamp(separation.dot(sight)/Math.max(.001,sight.lengthSq()))
    const n=separation.addScaledVector(sight,-q)
    return n.x*n.x+n.z*n.z<23.04&&Math.abs(n.y)<3.45
  }
  function drawRivals(dt:number){
    const max=v.software?3:6
    const near=m.bots.filter(b=>b.state==='in'&&b.landed&&Math.abs(m.you.p[1]-b.p[1])<8&&dist(b.p,m.you.p)<(v.software?23:39))
      .sort((a,b)=>dist(a.p,m.you.p)-dist(b.p,m.you.p)).slice(0,max)
    if(pool.length<near.length)pool.push(newRunner())
    for(const slot of pool)if(!near.find(b=>slot.id===b.id)){slot.id=-1;slot.avatar.root.visible=false}
    for(const b of m.bots){
      const {group,legs,gun,tell,chute}=rivals[b.id-1]
      if(b.state!=='in'||m.waiting||dist(b.p,m.you.p)>100){
        group.visible=tell.visible=chute.visible=false;continue
      }
      let slot=pool.find(s=>s.id===b.id)
      if(!slot&&near.includes(b)){
        slot=pool.find(s=>s.id===-1)
        if(slot){slot.id=b.id;slot.avatar.setOutfit(shirts[(b.id-1)%shirts.length])}
      }
      tell.visible=b.landed&&dist(b.p,m.you.p)<30
      if(tell.visible){
        tell.position.fromArray(b.p);tell.position.y+=2.06
        tell.quaternion.copy(v.camera.quaternion)
        tell.scale.setScalar((m.clock-b.hit<.25?1.75:1)*Math.max(.72,dist(b.p,m.you.p)/17))
      }
      group.visible=!slot
      if(slot)pose(b,slot,dt)
      else{
        group.position.fromArray(b.p);group.rotation.y=b.yaw;gun.visible=b.landed
        legs[0].rotation.x=Math.sin(m.clock*9+b.id)*Math.min(b.velocity*.16,.65)
        legs[1].rotation.x=-legs[0].rotation.x
      }
      chute.visible=!b.landed&&m.phase==='glide'&&!blocksCamera(b)
      if(chute.visible){
        chute.position.fromArray(b.p);chute.rotation.set(0,b.yaw,.08*Math.sin(b.id+m.clock),'YXZ')
        const width=clamp((m.clock-m.stageAt)*2.3,.05,1)
        chute.scale.set(width,Math.sqrt(width),width)
      }
    }
  }
  function pose(b:Bot,slot:ReturnType<typeof newRunner>,dt:number){
    const {launcher,avatar}=slot,phase=m.clock-b.flash,lift=b.target>=0&&b.reload<m.clock?1:.06
    const pose=carryPose(kit,'right',false,0,phase,lift,0)
    avatar.root.visible=true;avatar.root.position.fromArray(b.p);avatar.root.rotation.y=b.yaw
    launcher.position.fromArray(pose.p);launcher.quaternion.fromArray(pose.q)
    avatar.update({dt:Math.min(dt,.1),time:m.clock,action:'carry',yaw:b.yaw,speed:b.velocity,strafe:0,grounded:true,vertical:0,
      charge:0,release:0,steer:0,pitch:0,ride:null,carry:pose.p,held:{round:false,halfWidth:size[0]/2,halfHeight:size[1]/2,halfDepth:size[2]/2},
      tool:{kind:'blaster',...pose,...grips,phase,progress:lift}})
  }
  function air(){
    const a=m.w.actor,[x,y,z]=a.p,cam=v.camera,jet=planeModel.root
    const air=m.waiting||m.airborne,alt=m.altitude
    vista.draw(air?alt:0)
    jet.visible=m.waiting||m.airborne&&m.clock-m.flightAge<2.8
    v.player.root.visible=!m.waiting
    harness.visible=m.airborne
    const actor=m.w.actor
    sling.visible=m.phase==='play'&&!m.armed&&!v.eyeView&&!actor.transition&&
      !(actor.riding&&m.w.defs.get(actor.riding)?.ride?.cabin)
    canopy.visible=m.phase==='glide'
    drop.visible=air&&alt>13
    if(drop.visible){
      const size=Math.min(138,alt*.7)
      drop.position.fromArray(m.drop.p);drop.position.y+=size*.5;drop.scale.y=size
      guide.opacity=.28+.07*Math.sin(3*m.clock)
    }
    if(jet.visible){
      jet.position.fromArray(along(m.line,m.clock))
      jet.rotation.set(.05*Math.sin(m.clock*1.06),m.line.yaw+Math.PI,0,'YXZ')
      for(const fan of planeModel.props)fan.rotation.z=m.clock*36
    }
    if(m.waiting){
      const [u,,v]=m.line.axis
      cam.position.set(x-9*u+10*v,y+13.3,z-9*v-10*u)
      cam.lookAt(x+2.2*u,y-2.2,z+2.2*v)
    }else if(m.airborne){
      const u=clamp((m.clock-m.flightAge)*1.5)
      const f=forward(a.yaw),high=clamp(alt/14),range=5.3+high*5.7
      const lift=clamp(.5-a.pitch,.35,1.5)
      canopy.position.fromArray(a.p)
      canopy.rotation.set(-.065+clamp(a.motion.forward,-1,1)*.09,a.yaw,-a.motion.right*.23,'YXZ')
      const open=clamp((m.clock-m.stageAt)*2.4,.01,1)
      canopy.scale.set(open,Math.sqrt(open),open)
      cam.position.set(x-range*f[0],y+2.45+high*lift*9.8,z-range*f[2])
      cam.lookAt(x+f[0]*2.3,y+1.95-high*(.15+u),z+f[2]*2.3)
    }else return
    cam.fov=55;cam.updateProjectionMatrix();cam.updateMatrixWorld()
  }
  const temp=new T.Vector3()
  function draw(dt:number){
    air()
    drawRivals(dt)
    ringEdge()
    for(let i=0;i<sites.length;i++){
      const {root,marker,beam,line}=sites[i],e=m.ports[i],state=availability(e,m.age,!!m.items.permit)
      root.visible=state!=='closed'&&dist(e.p,m.you.p)<125&&inGarage(m.you.p)===e.permit
      if(!root.visible)continue
      marker.position.y=(e.permit?2.24:3.18)+.12*Math.sin(2.1*m.clock)
      marker.scale.setScalar(clamp(plane(e.p,m.you.p)*.044,.29,e.permit?.92:1.65))
      const color=state==='open'?0x60ffad:0xffcb69
      beam.color.set(color);line.color.set(color);marker.material.color.setHex(state==='open'?0xffffff:0xffcb70)
      beam.opacity=.115+.049*Math.sin(m.clock*3)
    }
    for(const box of m.boxes){
      let obj=cases.get(box)
      const d=dist(m.you.p,box.p)
      if(d>(v.software?34:57)||!Object.keys(box.items).length||inGarage(m.you.p)!==inGarage(box.p)){if(obj)obj.root.visible=false;continue}
      if(!obj){
        obj=h.chest(box.p,box.kind,box.yaw)
        obj.root.scale.setScalar(box.loot?.88:1)
        cases.set(box,obj);root.add(obj.root)
      }
      obj.root.visible=true
      obj.lid.rotation.x+=((box.opened?-1.46:0)-obj.lid.rotation.x)*Math.min(1,dt*11)
    }
    for(let i=0;i<trails.length;i++){
      const flash=trails[i],s=m.shots[i]
      flash.visible=!!s
      if(!s)continue
      flash.position.fromArray(s.pos);temp.fromArray(s.old);flash.lookAt(temp)
      flash.scale.set(.066,.066,.51);flash.material.color.setHex(s.owner?0xff753b:0xd2ff71)
    }
  }
  function dispose(){
    for(const {avatar,launcher} of pool){launcher.removeFromParent();avatar.dispose()}
    v.activityPose=undefined;sling.removeFromParent();harness.removeFromParent();vista.dispose()
    v.player.root.visible=true;root.removeFromParent();art.dispose()
  }
  return {draw,dispose}
}
