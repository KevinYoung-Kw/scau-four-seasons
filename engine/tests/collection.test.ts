// SPDX-License-Identifier: MIT
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import * as T from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {clampSeats,towBracket} from '../src/view/vehicle/collection'
import assert from 'node:assert/strict'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {ready} from '../src/kernel/physics'
import {World} from '../src/kernel/world'
import {preParcel} from './fixtures/preGarage'
import {plane} from '../src/kernel/math'
import {bike,patrol,startCollection,fallenInReach} from '../src/systems/collection'
import {driveLane,driver} from '../scripts/qa/cabin-lane'
import {createAvatar,type AvatarFrame} from '../src/view/avatar'
import {binPose} from '../src/view/vehicle/binPose'
import {binFloorDepth,binHandle} from '../src/systems/binGeometry'
import {TowView} from '../src/view/vehicle/tow'
import {readCage} from '../src/view/atelier/cage'
import {resolvePortrait} from '../src/content/portrait'

await ready()
const campus=compile(loadSources('campus'),'campus')
const demoPath='content/examples/collection-patrol.json'
const demo=compile([...loadSources('campus'),{file:demoPath,data:JSON.parse(readFileSync(demoPath,'utf8'))}],'campus')
function mount(enabled=true,world=campus){
  const w=new World(world,true)
  const entry=w.defs.get('clean.start')!
  w.run({type:'debug.pose',p:entry.p,yaw:Math.PI},'debug')
  w.run({type:'use'})
  w.advance(240)
  assert.equal(w.actor.riding,bike)
  if(enabled)w.request({type:'toggleTow'})
  w.run({type:'move',forward:1,right:0})
  return w
}
function clear(w:World){
  const p=w.physics,c=w.state.collection!
  const ids=[...Object.keys(c.bins),bike]
  if(w.defs.has(patrol))ids.push(patrol)
  for(const [i,id] of ids.entries()){
    const a=p.object(id)
    for(const other of ids.slice(i+1)){
      if(plane(p.p(id),p.p(other))>2.2)continue
      const b=p.object(other)
      for(let k=0;k<a.numColliders();k++)for(let j=0;j<b.numColliders();j++){
        const hit=a.collider(k).contactCollider(b.collider(j),.001)
        assert(!hit||hit.distance>=-.0001,`tick ${w.state.tick}: ${id} / ${other}: ${hit?.distance}`)
      }
    }
  }
}
test('plaza: compact, collision-free train, saved links, one moving release and sharp turn',()=>{
  const w=mount()
  try{
    const log:string[]=[]
    w.events.subscribe(batch=>{for(const e of batch)if(e.type.startsWith('tow.'))log.push(e.type)})
    for(let i=0;i<332;i++){w.step();clear(w)}
    const train=w.state.collection!.train.slice()
    assert.equal(train.length,5)
    const first=plane(w.position(bike),w.position(train[0]))-.824
    assert(first>.68&&first<.71,'rear hitch to first bin: '+first)
    for(let i=1;i<4;i++){
      const gap=plane(w.position(train[i]),w.position(train[i-1]))
      const pitch=w.state.collection!.bins[train[i]].pitch
      assert(pitch<-.7&&pitch>-.78)
      assert(Math.abs(gap*Math.cos(pitch)-.646)<.012,String(gap))
    }
    const saved=w.save()
    w.load(saved)
    const c=w.state.collection!
    assert.deepEqual(c.train,train)
    const bad=structuredClone(saved)
    bad.state.collection!.train.push(train[0])
    assert.throws(()=>w.load(bad),/invalid-tow/)
    w.run({type:'unhook'})
    assert(w.state.vehicles[bike].speed>6)
    assert.deepEqual(c.train,train.slice(0,-1))
    for(let i=0;i<43;i++){w.step();clear(w)}
    w.run({type:'move',forward:1,right:1})
    for(let i=0;i<126;i++){w.step();clear(w)}
    assert(w.state.vehicles[bike].speed>1)
    assert.deepEqual(c.train,train.slice(0,-1))
    assert(c.train.every(id=>Math.abs(c.bins[id].roll)>1.5))
    assert.deepEqual(log.slice(-5),['tow.released',...Array(4).fill('tow.tipped')])
    const fallen=w.save()
    w.load(fallen)
    assert.deepEqual(w.state.collection!.spill,c.spill)
    assert.deepEqual(c.duty,[])
    assert.equal(c.distance,0)
    w.run({type:'move',forward:0,right:0,brake:true})
    for(let i=0;i<155;i++){w.step();clear(w)}
    assert.equal(w.state.collection!.train.length,4)
    assert(w.state.collection!.train.every(id=>Math.abs(w.state.collection!.bins[id].roll)>1.5))
    assert.equal(fallenInReach(w.state,w.physics),undefined)
    w.run({type:'dismount'});w.advance(250)
    assert.equal(w.actor.riding,null)
    assert.deepEqual(w.state.collection!.train,train.slice(0,-1))
    assert(w.state.collection!.spill)
    w.load(w.save())
    const parked=w.state.collection!
    const exit=w.actor.p.slice() as typeof w.actor.p
    assert.equal(fallenInReach(w.state,w.physics),undefined)
    w.run({type:'look',yaw:1.266,pitch:-.3})
    w.run({type:'move',forward:1,right:0})
    // Steering changes where the train stops. Leave room to roll the first bin upright.
    for(let i=0;i<93&&plane(w.actor.p,w.position(parked.train[0]))>1.34;i++)w.step()
    w.run({type:'move',forward:0,right:0})
    w.advance(22)
    assert(fallenInReach(w.state,w.physics))
    w.run({type:'use'})
    for(let i=0;i<80;i++){
      w.step();clear(w)
      assert(w.actor.p[1]<.14,'lifting displaced player')
    }
    assert(!parked.spill,'lift failed at '+w.actor.p)
    assert.deepEqual(parked.train,train.slice(0,-1))
    assert(parked.train.every(id=>Math.abs(parked.bins[id].roll)<.02))
    assert.equal(log.filter(x=>x==='tow.righted').length,4)
    w.load(w.save())
    w.run({type:'debug.pose',p:exit,yaw:-1.89},'debug')
    w.advance(5)
    w.run({type:'use'});w.advance(250)
    assert.equal(w.actor.riding,bike)
    assert.deepEqual(w.state.collection!.train,train.slice(0,-1))
    w.run({type:'move',forward:1,right:0})
    for(let i=0;i<45;i++){w.step();clear(w)}
    assert.deepEqual(w.state.collection!.train,train.slice(0,-1))
  }finally{w.dispose()}
})
test('eight bins tolerate sustained normal turns and a brief full deflection, but still overturn together',()=>{
  const w=mount()
  try{
    w.advance(435)
    const start=w.save(),train=start.state.collection!.train
    assert.equal(train.length,8)
    for(const right of [.7,1]){
      w.load(start)
      const c=w.state.collection!
      w.run({type:'move',forward:1,right})
      for(let i=0;i<155;i++){
        w.step();clear(w)
        if(i<42||right===.7)assert(!c.spill,'unexpected spill at '+i)
      }
      assert.deepEqual(c.train,train)
      if(right===1)assert(train.every(id=>Math.abs(c.bins[id].roll)>1.5))
      else{
        assert(w.state.vehicles[bike].speed>7.9)
        assert(train.every(id=>!c.bins[id].down&&Math.abs(c.bins[id].roll)<.3))
      }
    }
    w.load(start)
    w.run({type:'move',forward:1,right:1});w.advance(38)
    w.run({type:'move',forward:1,right:0});w.advance(33)
    assert(!w.state.collection!.spill)
  }finally{w.dispose()}
})
test('releasing one stationary tail at a time leaves each loose bin upright',()=>{
  const w=mount()
  try{
    w.advance(198)
    w.run({type:'move',forward:0,right:0,brake:true});w.advance(128)
    const c=w.state.collection!
    assert.equal(c.train.length,3)
    while(c.train.length){
      const n:number=c.train.length
      const id=c.train[n-1]
      w.run({type:'unhook'})
      for(let j=0;j<50;j++){w.step();clear(w)}
      assert.equal(c.train.length,n-1)
      assert.equal(c.bins[id].pitch,0)
    }
  }finally{w.dispose()}
})
test('the bin has an open mouth, solid walls and a floor. A saved game resumes on foot',()=>{
  const w=new World(campus,true),id='clean.bin0',p=w.physics
  try{
    w.run({type:'debug.pose',p:[106.5,.114,472.35],yaw:Math.PI},'debug')
    w.advance(8)
    const [x,y,z]=w.position(id)
    const wall=p.cast([x,y,z],[x+.48,y,z],.016,['player'])
    assert(wall&&wall.distance>.21&&wall.distance<.3)
    assert(!p.cast([x,y+1,z],[x,y-.24,z],.18,['player']))
    const bottom=p.cast([x,y,z],[x,y-.58,z],.04,['player'])
    assert(bottom&&bottom.distance>.39&&bottom.distance<.45)
    const entry=w.actor.p.slice()
    assert.equal(w.binRide.target(),id)
    w.run({type:'use'});w.advance(12)
    assert.equal(w.passengerSeat?.id,id)
    assert.equal(p.occupiedBin,id)
    w.run({type:'move',forward:1,right:1});w.advance(20)
    assert.equal(plane(w.actor.p,w.position(id)),0)
    assert(w.eye[1]>y+.535)
    const saved=w.save()
    assert.deepEqual(saved.state.actor.p,entry)
    w.run({type:'use'});w.advance(6)
    assert(!w.passengerSeat&&!p.occupiedBin)
    assert(p.canStand(w.actor.p)&&plane(w.actor.p,w.position(id))>.7)
    w.run({type:'use'});w.advance(3)
    assert(w.binRide.seat)
    w.load(saved)
    assert(!w.passengerSeat&&!p.occupiedBin)
    assert.deepEqual(w.actor.p,entry)
    w.state.collection!.bins[id].down=1
    assert(!w.binRide.target())
  }finally{w.dispose()}
})
test('bin riders brace on the front crossbar, look ahead and shift weight without sliding their hands',()=>{
  const avatar=createAvatar(Uint8Array.from(gunzipSync(readFileSync('public/models/player.bin.gz'))).buffer)
  try{
    const skin=avatar.root.getObjectByName('player-skin') as T.SkinnedMesh,v=new T.Vector3()
    const f:AvatarFrame={dt:1/60,time:5,pitch:0,speed:0,strafe:0,vertical:0,grounded:true,action:'free',
      charge:0,release:0,steer:0,carry:null,ride:null,held:null}
    const {handL,handR,head}=avatar.rig
    const standing={...f}
    const pose=(x:number,z:number,pitch:number,roll:number,look=0)=>{
      binPose(f,[x,0,z],{yaw:0,pitch,roll},look,'clean.bin0')
      f.time+=f.dt
      avatar.update(f)
      // In world space the rider should still be looking along the road.
      const forward=new T.Vector3(0,0,-1).applyQuaternion(head.quaternion).applyEuler(new T.Euler(pitch,0,roll,'YXZ'))
      assert(forward.z<-.92&&Math.abs(forward.y)<.16,'gaze '+forward.toArray())
      for(const side of ['L','R'] as const){
        const elbow=avatar.rig[`elbow${side}`].position,wrist=avatar.rig[`hand${side}`].position
        const forearm=v.subVectors(wrist,elbow)
        const palm=avatar.rig[`fingers${side}`].position.clone().sub(wrist)
        assert(forearm.angleTo(palm)<.35,'keep the wrist in line with the forearm')
      }
      return head.position.clone()
    }
    function clearance(){
      avatar.root.updateMatrixWorld(true);skin.skeleton.update()
      const contacts=[Infinity,Infinity,Infinity,Infinity]
      for(let i=0;i<skin.geometry.attributes.position.count;i++){
        skin.getVertexPosition(i,v)
        const z=v.z-binHandle.z,x=Math.abs(v.x)
        const gap=Math.hypot(v.y-binFloorDepth-binHandle.y,z)-binHandle.radius
        if(x<.256&&gap<.012){
          assert(gap>0,'crossbar penetration at '+v.toArray())
          assert(x<binHandle.tieX-.03,'rope binding at '+v.toArray())
          const k=Number(v.x>0)*2+Number(z>0)
          contacts[k]=Math.min(contacts[k],gap)
        }
        if(v.y>.926)continue
        const half=Math.min(.276,.259+.021*v.y)
        assert(v.y>.005&&Math.abs(v.x)<half&&Math.abs(v.z)<half,'outside at '+v.toArray())
      }
      assert(contacts.every(d=>d<.004),'each hand must straddle the bar: '+contacts)
    }
    pose(0,0,0,0)
    const left=handL.position.clone(),right=handR.position.clone()
    for(const look of [0,-1,1]){
      pose(0,0,0,0,look)
      clearance()
    }
    const neutral=pose(0,0,-.72,0)
    for(const [ax,az] of [[0,6],[0,-8],[7,0],[-7,0],[7,-8],[-7,6]]){
      let at=neutral
      for(let i=0;i<=42;i++){
        const t=i*f.dt
        at=pose(ax*t*t/2,az*t*t/2,-.72,Math.sign(ax)*.23)
        assert(handL.position.distanceTo(left)<.001&&handR.position.distanceTo(right)<.001)
      }
      if(ax)assert((at.x-neutral.x)*Math.sign(ax)<-.035,'lean out of the turn')
      if(az)assert((at.z-neutral.z)*Math.sign(az)<-.035,'shift against acceleration')
      clearance()
    }
    const cage=readCage(Uint8Array.from(gunzipSync(readFileSync('public/models/atelier.bin.gz'))).buffer)
    const palmLengths=()=>{
      avatar.root.updateMatrixWorld(true)
      return (['L','R'] as const).map(side=>avatar.rig[`hand${side}`].getWorldPosition(v)
        .distanceTo(avatar.rig[`fingers${side}`].getWorldPosition(new T.Vector3())))
    }
    for(const bodyFrame of [0,.5,1]){
      avatar.setPortrait(cage,resolvePortrait({model:'atelier',look:'ning',bodyFrame,height:176}),true)
      for(let i=0;i<10;i++){standing.time+=standing.dt;avatar.update(standing)}
      const free=palmLengths()
      for(let i=0;i<10;i++)pose(0,0,-.72,0)
      const held=palmLengths()
      assert(held.every((d,i)=>Math.abs(d-free[i])<.001),'palm length changed on contact: '+free+' -> '+held)
      clearance()
    }
  }finally{avatar.dispose()}
})
test('an oblique pickup keeps the near line and only spans both knots once clear of the hands',()=>{
  const w=mount(),scene=new T.Scene(),tow=new TowView(scene,new ArrayBuffer(0),undefined,2)
  try{
    const ids=[bike,'clean.bin0','clean.bin1']
    const bindings=new Map(ids.map(id=>[id,{e:w.defs.get(id)!,mesh:new T.Group()}]))
    const c=w.state.collection!
    c.owner=bike;c.train=ids.slice(1)
    const ropes=scene.getObjectByName('Collection.Tethers') as T.InstancedMesh
    bindings.get(bike)!.mesh.position.set(0,0,-1.65)
    const tail=bindings.get(ids[2])!.mesh
    for(const x of [-.8,.8,0]){
      tail.position.set(x,-.1,.77)
      tow.update(w.state,1/60,bindings)
      assert.equal(ropes.count,x?18:24)
      if(x){
        const last=new T.Matrix4()
        ropes.getMatrixAt(ropes.count-1,last)
        const end=new T.Vector3(0,.5,0).applyMatrix4(last)
        assert(Math.abs(end.x-(x-Math.sign(x)*binHandle.tieX))<.002)
      }
    }
  }finally{w.dispose()}
})
test('every distinct campus rig pulls and releases a physical bin at speed',()=>{
  const bin=campus.entities.find(e=>e.id==='clean.bin0')!
  const models=new Map(campus.entities.filter(e=>e.ride).map(e=>[e.view?.asset??e.id,e]))
  for(const [key,e] of models){
    assert(e.body?.shape==='box')
    const [width,,length]=e.body.size
    const fixture=structuredClone(bin)
    fixture.yaw=0;fixture.p=[width/2+.83,.535,-5]
    const w=driveLane(e,{degrees:0,dir:1,fixture})
    try{
      const tow=w.state.collection=startCollection([fixture])
      w.request({type:'toggleTow'})
      const v=w.state.vehicles[driver]
      const chassis=w.physics.object(driver),body=w.physics.object(bin.id)
      for(let i=0;i<900&&v.odometer<length/2+10;i++){
        w.step()
        for(let j=0;j<chassis.numColliders();j++){
          const hit=body.collider(0).contactCollider(chassis.collider(j),.001)
          assert(!hit||hit.distance>=-.0001,key+' overlap at '+i+': '+hit?.distance)
        }
      }
      assert.deepEqual(tow.train,[bin.id],key)
      assert(w.position(bin.id)[2]<-8&&v.speed>0,key)
      w.run({type:'move',forward:0,right:0,brake:true})
      w.advance(220)
      const head=w.position(driver)[2],tail=w.position(bin.id)[2]
      w.run({type:'move',forward:-1,right:0})
      w.advance(120)
      assert(w.position(driver)[2]>head+.75,key+' cannot reverse')
      assert(w.position(bin.id)[2]>tail+.75,key+' lost trailer')
      assert.deepEqual(tow.train,[bin.id])
      assert(v.speed<0,key)
      w.run({type:'unhook'})
      assert.equal(tow.train.length,0,key)
    }finally{w.dispose()}
  }
})

test('every rig backs into a loose bin, pushes without overlap and pulls away unhitched',()=>{
  const bin=campus.entities.find(e=>e.id==='clean.bin0')!
  const models=new Map(campus.entities.filter(e=>e.ride).map(e=>[e.view?.asset??e.id,e]))
  for(const [key,e] of models){
    assert(e.body?.shape==='box')
    const fixture=structuredClone(bin)
    fixture.yaw=0;fixture.p=[0,.535,e.body.size[2]*.5+1.6]
    const w=driveLane(e,{degrees:0,dir:1,fixture})
    try{
      const tow=w.state.collection=startCollection([fixture])
      w.run({type:'move',forward:-1,right:0})
      const chassis=w.physics.object(driver),body=w.physics.object(bin.id)
      let gap=Infinity
      for(let i=0;i<180;i++){
        w.step()
        for(let j=0;j<chassis.numColliders();j++){
          const hit=body.collider(0).contactCollider(chassis.collider(j),.05)
          if(hit)gap=Math.min(gap,hit.distance)
        }
      }
      assert(gap>=-.0001,key+' overlap '+gap)
      // The shopper walks between the handle and the bin.
      if(!e.ride!.cart)assert(gap<.04,key+' pushed too early '+gap)
      assert(w.position(bin.id)[2]>fixture.p[2]+.5,key+' failed to push')
      assert.equal(tow.train.length,0,key)
      w.run({type:'move',forward:1,right:0})
      w.advance(180)
      assert(w.state.vehicles[driver].speed>.5,key+' cannot leave bin')
      assert.equal(tow.train.length,0,key)
    }finally{w.dispose()}
  }
})

test('a preview convoy already on the move survives the plaza layout update',()=>{
  const w=mount()
  try{
    w.advance(332)
    const saved=w.save(),chain=w.state.collection!.train.slice()
    assert.equal(chain.length,5)
    const points=chain.map(id=>w.position(id))
    preParcel(saved)
    saved.compatibility=saved.version='616fba33a49f904f8148b19b8fdb616d869738daad3bf391e7ea490087a36433'
    w.advance(24)
    assert.equal(w.resume(saved),'upgrade')
    assert.equal(w.actor.riding,bike)
    assert.deepEqual(w.state.collection!.train,chain)
    for(const [i,id] of chain.entries())assert(plane(points[i],w.position(id))<.0001)
    w.advance(6)
    clear(w)
  }finally{w.dispose()}
})

test('reset: keep the entire hitch on failure, leave the bins behind on success',t=>{
  const w=mount()
  t.after(()=>w.dispose())
  w.advance(332)
  assert.equal(w.state.collection!.train.length,5)
  w.run({type:'move',forward:0,right:0,brake:true})
  w.advance(150)
  const train=w.state.collection!.train.slice()
  assert(train.length>=5)
  const parked=train.map(id=>w.position(id)),before=w.position(bike)
  const blocked=t.mock.method(w.physics,'dryEdge',()=> 'edge.water')
  const denied=w.run({type:'recoverRide',id:bike})
  assert(denied.some(e=>e.type==='command.rejected'))
  assert(!denied.some(e=>e.type==='tow.released'))
  assert.deepEqual(w.state.collection!.train,train)
  blocked.mock.restore()
  const moved=w.run({type:'recoverRide',id:bike})
  assert(moved.some(e=>e.type==='vehicle.recovered'))
  assert.equal(moved.filter(e=>e.type==='tow.released').length,1)
  assert(plane(before,w.position(bike))>.4)
  assert.equal(w.actor.riding,bike)
  assert.deepEqual(w.state.collection!.train,[])
  w.advance(45)
  for(const [i,id] of train.entries())assert(plane(parked[i],w.position(id))<.05,id)
  w.load(w.save())
  clear(w)
})

test('backing up moves the whole train and preserves the hitch gap',()=>{
  const w=mount()
  try{
    for(let i=0;i<260;i++){w.step();clear(w)}
    assert(w.state.collection!.train.length>=3)
    w.run({type:'move',forward:0,right:0,brake:true})
    for(let i=0;i<150;i++){w.step();clear(w)}
    const c=w.state.collection!,linked=c.train.slice(),ids=[bike,...linked]
    const before=ids.map(id=>w.position(id)[0])
    w.run({type:'move',forward:-1,right:0})
    for(let i=0;i<120;i++){w.step();clear(w)}
    assert.deepEqual(c.train,linked)
    for(const [i,id] of ids.entries()){
      const distance=before[i]-w.position(id)[0]
      assert(distance>1,id+' reversed only '+distance+' m')
      assert(Math.abs(distance-before[0]+w.position(bike)[0])<.015)
    }
    w.run({type:'move',forward:-1,right:.6})
    const yaw=w.state.vehicles[bike].yaw
    for(let i=0;i<66;i++){w.step();clear(w)}
    assert(Math.abs(w.state.vehicles[bike].yaw-yaw)>.02)
    w.run({type:'move',forward:1,right:0})
    for(let i=0;i<90;i++){w.step();clear(w)}
    assert(w.state.vehicles[bike].speed>1,'cannot pull forward again')
    assert.deepEqual(c.train,linked)
    assert(!Object.values(w.state.collection!.bins).some(b=>b.down))
  }finally{w.dispose()}
})

test('the default plaza has one usable bike, eight loose bins and no patrol collision',t=>{
  const w=new World(campus,true)
  t.after(()=>w.dispose())
  w.run({type:'debug.pose',p:w.defs.get('clean.start')!.p,yaw:Math.PI},'debug')
  w.advance(32)
  const c=w.state.collection!
  assert(w.defs.get(bike)?.ride)
  assert.deepEqual(Object.keys(c.bins),Array.from({length:8},(_,i)=>'clean.bin'+i))
  for(const id of [patrol,...Array.from({length:4},(_,i)=>'clean.duty'+i)]){
    assert(!w.defs.has(id))
    assert(!w.physics.mutable.includes(id))
    const [x,,z]=demo.entities.find(e=>e.id===id)!.p
    assert(w.physics.canStand([x,.114,z]),id)
  }
  w.advance(2350)
  assert.equal(c.phase,0)
  assert.equal(c.distance,0)
  assert.deepEqual(c.duty,[])
})

test('the optional four-bin patrol completes a circuit without overlapping',()=>{
  const w=new World(demo,true)
  try{
    w.run({type:'debug.pose',p:w.defs.get('clean.start')!.p,yaw:Math.PI},'debug')
    for(let i=0;i<2350;i++){w.step();clear(w)}
    const c=w.state.collection!
    assert(c.distance>61)
    assert(c.phase<1)
    assert.equal(c.duty.length,4)
    assert(c.duty.every(id=>c.bins[id].pitch<-.7))
  }finally{w.dispose()}
})

test('removing the patrol retains a moving five-bin train and its queued pickups',t=>{
  const previous=mount(true,demo),w=new World(campus)
  t.after(()=>{previous.dispose();w.dispose()})
  previous.advance(332)
  const save=previous.save(),tow=save.state.collection!
  preParcel(save)
  save.compatibility=save.version='c6271c9576ffa47d13e26dc2e04ed42cb57bc37c72639f9c52356042c939dad0'
  assert.equal(tow.train.length,5)
  assert(tow.pending.length>0&&tow.distance>14)
  const retired=[patrol,...tow.duty]
  const contact=tow.duty[0],key=contact+'/'+w.zones[0].id
  save.transient!.blocked=contact
  save.transient!.impacts[patrol]=save.state.tick
  save.state.inside.push(key)
  save.state.settled.push(key)
  const corrupt=structuredClone(save)
  corrupt.state.collection!.duty[0]=tow.train[0]
  assert.throws(()=>w.resume(corrupt),/invalid-mapping/)
  assert.equal(w.resume(save),'upgrade')
  const clean=w.save(),c=clean.state.collection!
  assert.equal(clean.state.actor.riding,bike)
  assert.equal(clean.state.vehicles[bike].speed,save.state.vehicles[bike].speed)
  assert.deepEqual(c.train,tow.train)
  assert.deepEqual(c.pending,tow.pending)
  assert.deepEqual(c.duty,[])
  assert.equal(c.distance,0)
  assert.equal(c.phase,0)
  for(const id of retired){
    assert(save.objects[id]&&!clean.objects[id]&&!c.bins[id])
    assert(!Object.hasOwn(clean.transient!.impacts,id))
  }
  assert.equal(clean.transient!.blocked,null)
  assert(!clean.state.inside.includes(key)&&!clean.state.settled.includes(key))
  for(const id of Object.keys(c.bins)){
    assert.deepEqual(c.bins[id],tow.bins[id])
    assert.deepEqual(clean.objects[id].p,save.objects[id].p)
  }
  w.load(clean)
  w.run({type:'unhook'})
  assert.deepEqual(w.state.collection!.train,tow.train.slice(0,-1))
})

test('earlier plaza upgrade removes the whole demo and clears the old moped exit',()=>{
  const w=new World(campus),previous=new World(demo)
  try{
    const save=previous.save(),c=save.state.collection!
    preParcel(save)
    save.compatibility=save.version='6a1c2ecbc485b56d01b3ce24a048957d252ed3f092166500bd14b30d0074abb3'
    for(const id of [patrol,...c.duty])save.objects[id].p[0]-=8
    save.objects['clean.bin2'].p=[107.7,.635,473.3]
    assert.equal(w.resume(save),'upgrade')
    const restored=w.save()
    for(const id of [patrol,...c.duty])assert(!restored.objects[id],id)
    assert(plane(w.position('clean.bin2'),w.defs.get('clean.bin2')!.p)<.001)
  }finally{w.dispose();previous.dispose()}
})

test('pre-collection checkpoints gain an empty train and all plaza bodies',()=>{
  const w=new World(campus)
  try{
    const preview=w.save()
    preParcel(preview)
    preview.version=preview.compatibility='2239a6310f1f8aad3117022bfe20e68333e8c33da1675b4c9c3a5a39ae56c16c'
    // The original sanitation preview predates the underground car park.
    for(const e of campus.entities.filter(e=>e.tags?.includes('garage.parked'))){
      delete preview.objects[e.id]
      delete preview.state.vehicles[e.id]
    }
    assert.equal(w.resume(preview),'upgrade')
    assert.equal(Object.keys(w.state.vehicles).length,campus.entities.filter(e=>e.ride).length)
    const data=w.save()
    preParcel(data)
    data.version=data.compatibility='2b1828a07543e264f9eae829052bd81a4f6860280598d30843d063ac9c5713f7'
    for(const id of [bike,...Object.keys(data.state.collection!.bins)])delete data.objects[id]
    delete data.state.collection
    delete data.state.vehicles[bike]
    assert.equal(w.resume(data),'upgrade')
    assert.equal(w.state.collection!.train.length,0)
    assert.deepEqual(w.state.collection!.duty,[])
    assert.equal(Object.keys(w.state.collection!.bins).length,8)
    assert(!w.save().objects[patrol])
    assert.equal(w.state.vehicles[bike].speed,0)
  }finally{w.dispose()}
})

test('both hitch feet meet rigid chassis geometry at every available detail level',async()=>{
  const rigs=new Map(campus.entities.filter(e=>e.ride).map(e=>[e.view?.asset??e.id,e]))
  const gltf=new GLTFLoader()
  for(const [key,e] of rigs){
    if(!e.view?.asset)continue
    const mount=towBracket(e)
    const clamp=clampSeats[key]
    for(const model of [key,e.view.detailAsset]){
      if(!model)continue
      const raw=gunzipSync(readFileSync('public/'+campus.models[model].path))
      const {scene}=await gltf.parseAsync(Uint8Array.from(raw).buffer,'')
      scene.updateMatrixWorld(true)
      const frames:T.Mesh[]=[]
      scene.traverseVisible(node=>{
        if(node instanceof T.Mesh&&/^(Frame|body)$/.test(node.name))frames.push(node)
      })
      for(const side of [-1,1]){
        const [x,y,z]=clamp??e.ride!.rearHub!
        const axis=clamp?new T.Vector3(0,0,1):new T.Vector3(side,0,0)
        const seat=new T.Vector3(x*side,y,z)
        const ray=new T.Raycaster(seat.clone().add(axis),axis.clone().negate())
        const surface=ray.intersectObjects(frames,false)[0]
        assert(surface,model+' missing frame on side '+side)
        // Cast from inside the body toward the *built* bracket. Its
        // inward cap must reach through the chassis skin into the socket.
        for(const sign of [-1,1]){
          const start=surface.point.clone().addScaledVector(axis,sign*.14)
          ray.set(start,axis.clone().multiplyScalar(-sign))
          const cap=ray.intersectObject(mount.mesh,false)[0]
          assert(cap&&cap.distance<=.1401,model+' free bracket on side '+side)
        }
      }
    }
  }
})

test('driving past a detached fallen bin cannot lift it or attach it',()=>{
  const w=mount()
  try{
    const tow=w.state.collection!
    tow.bins['clean.bin0'].down=1
    for(let i=0;i<270;i++)w.step()
    assert.equal(tow.bins['clean.bin0'].down,1)
    assert(!tow.train.includes('clean.bin0'))
    assert(tow.train.length>0)
  }finally{w.dispose()}
})

test('collection is opt-in, ignoring new bins never drops existing ones',()=>{
  const w=mount(false)
  try{
    w.advance(192)
    const c=w.state.collection!
    assert(!c.enabled)
    assert.deepEqual(c.train,[])
    assert.deepEqual(c.pending,[])
    w.run({type:'toggleTow'})
    w.advance(140)
    assert(c.enabled&&c.train.length)
    w.run({type:'toggleTow'})
    assert(!c.enabled)
    const held=c.train.slice()
    assert(held.length>0)
    w.advance(80)
    assert.deepEqual(c.train,held)
    assert.deepEqual(c.pending,[])
    w.run({type:'unhook'})
    assert.deepEqual(c.train,held.slice(0,-1))
  }finally{w.dispose()}
})

test('a reversing train pushes a loose bin without attaching it, then stops against a parked vehicle',()=>{
  const w=mount()
  try{
    w.advance(330)
    w.run({type:'move',forward:0,right:0,brake:true})
    w.advance(160)
    const c=w.state.collection!,train=c.train.slice()
    const tail=train.at(-1)!
    const [x,,z]=w.position(tail),wall='clean.bin7'
    assert(!train.includes(wall))
    w.physics.warp(wall,[x-1.65,.635,z],[0,0,0,1])
    const parked='fleet.blue'
    w.physics.warp(parked,[x-3.2,.69,z],[0,0,0,1])
    const start=w.position(bike)[0]
    w.run({type:'move',forward:-1,right:0})
    for(let i=0;i<160;i++){w.step();clear(w)}
    const distance=start-w.position(bike)[0]
    assert(distance>.85&&distance<3.2,String(distance))
    assert(w.position(wall)[0]<x-2.10)
    const hit=w.physics.object(wall).collider(0).contactCollider(w.physics.object(parked).collider(0),.03)
    assert(hit&&hit.distance>=-.0001,'expected a safe stop within 3 cm of the obstacle')
    assert.equal(w.state.vehicles[bike].speed,0)
    assert.deepEqual(c.train,train)
    w.run({type:'move',forward:1,right:0})
    w.advance(54)
    assert(w.state.vehicles[bike].speed>1)
  }finally{w.dispose()}
})

test('with towing disabled a reversing vehicle pushes successive loose bins without coupling',()=>{
  const w=mount(false)
  try{
    w.run({type:'move',forward:0,right:0,brake:true})
    w.advance(6)
    const [x,,z]=w.position(bike)
    for(const [i,id] of ['clean.bin0','clean.bin1'].entries()){
      w.physics.warp(id,[x-1.7-i*.9,.635,z],[0,0,0,1])
      w.state.collection!.bins[id].yaw=0
    }
    w.run({type:'move',forward:-1,right:0})
    for(let i=0;i<118;i++){w.step();clear(w)}
    const c=w.state.collection!
    assert(!c.enabled)
    assert.deepEqual(c.train,[])
    assert.deepEqual(c.pending,[])
    assert(w.position(bike)[0]<x-2.1)
    assert(w.position('clean.bin1')[0]<x-3.7)
    const end=w.position('clean.bin1')[0]
    w.run({type:'move',forward:1,right:0})
    w.advance(140)
    assert(w.state.vehicles[bike].speed>1)
    assert(w.position('clean.bin1')[0]<=end)
  }finally{w.dispose()}
})
