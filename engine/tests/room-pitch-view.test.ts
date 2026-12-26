// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {Scene,PerspectiveCamera,Vector3,GreaterDepth,type Mesh,type MeshBasicMaterial} from 'three'
import {PeerView,type RidePose} from '../src/online/peers'
import {RoomStage} from '../src/online/stage'
import type {RoomActor,RoomFrame} from '../src/online/types'
import type {Assets} from '../src/app/assets'
import {ShapeQueue} from '../src/view/atelier/shapeQueue'
import {readCage} from '../src/view/atelier/cage'
import {Pacing} from '../src/app/pacing'
import type {View} from '../src/view/scene'
import type {World} from '../src/kernel/world'

const read=(name:string)=>Uint8Array.from(gunzipSync(readFileSync('public/models/'+name+'.bin.gz'))).buffer
const models={body:read('player'),atelier:readCage(read('atelier'))}
const actor=(change:Partial<RoomActor>={}):RoomActor=>({id:'one',name:'球员',team:0,mode:'football',
  p:[0,0,-4],speed:0,yaw:0,...change})

test('room pitch / only a match camera shows an occluded ball and releases its kit',()=>{
  const scene=new Scene(),camera=new PerspectiveCamera(56,16/9,.08,400)
  const view={scene,camera,w:{state:{},actor:{}},bindings:new Map()} as unknown as View
  const stage=new RoomStage(view,models as Assets)
  const frame:RoomFrame={actors:[actor({p:[0,-2.844,0]})],events:[],tick:1,
    game:{sport:'football',players:['one'],phase:'ready',score:[0,0],time:180,
      ball:[0,-2.725,-.62],velocity:[0,0,0],serve:0,hint:'',hits:0}}
  let released=0
  try{
    stage.push(frame,'one',performance.now())
    stage.draw(.016)
    const ball=scene.getObjectByName('football:panels')!
    const cue=scene.getObjectByName('football:occluded') as Mesh
    const paint=cue.material as MeshBasicMaterial
    assert.ok(cue.visible&&stage.pitchCamera)
    assert.equal(paint.depthFunc,GreaterDepth)
    assert.equal(paint.depthWrite,false)
    assert.ok(cue.quaternion.equals(camera.quaternion))
    const diff=cue.position.clone().sub(ball.position).applyQuaternion(camera.quaternion.clone().invert())
    assert.ok(diff.distanceTo(new Vector3(0,0,.13))<1e-6)
    assert.deepEqual(ball.position.toArray(),frame.game!.ball)
    cue.geometry.addEventListener('dispose',()=>released++)
    paint.addEventListener('dispose',()=>released++)
    stage.push({...frame,tick:4},'bystander',performance.now()+50)
    stage.draw(.016)
    assert.equal(cue.visible,false)
    stage.watching=true
    stage.draw(.016)
    assert.ok(cue.visible&&stage.pitchCamera)
  }finally{stage.dispose()}
  assert.equal(released,2)
  assert.equal(scene.children.length,0)
})

for(const hz of [60,120])test('room pitch / actual ankle and standing turns advance at the chase camera distance at '+hz+' Hz',()=>{
  const scene=new Scene(),camera=new PerspectiveCamera(56,16/9,.08,400),peers=new PeerView(scene,models)
  const foot=new Vector3()
  let yaw=0,running=0,turning=0
  try{
    // Neither a distant camera nor the physics tick rate should hold a
    // pose between the room's 20 snapshots per second.
    const scale=hz/60
    for(let frame=0;frame<144*scale;frame++){
      const t=frame*1000/hz,z=-Math.min(1.4,t/1000)*4
      if(!(frame%(hz/20)))peers.push([actor({p:[0,0,z],speed:t<1400?4:0,yaw:Math.max(0,Math.min(Math.PI,(t-1500)*.004))})],t)
      camera.position.set(0,9.2,z+11.4);camera.lookAt(0,.4,z-4.55);camera.updateMatrixWorld(true)
      peers.update(t,camera,[0,.12,z-.7],'one')
      const root=scene.getObjectByName('participant:room:one')!,shoe=root.getObjectByName('footR')!.position
      if(frame>=18*scale&&frame<78*scale&&foot.distanceTo(shoe)>1e-6)running++
      if(frame>=100*scale&&frame<142*scale&&Math.abs(yaw-root.rotation.y)>1e-6)turning++
      foot.copy(shoe);yaw=root.rotation.y
    }
    assert.equal(running,hz)
    assert.equal(turning,42*scale)
  }finally{peers.dispose()}
})

test('room pitch / a slow first portrait does not hide a moving player for the worker timeout',t=>{
  const scene=new Scene(),camera=new PerspectiveCamera(),peers=new PeerView(scene,models)
  const job={done:false,cancel(){this.done=true}}
  t.mock.method(ShapeQueue.prototype,'request',()=>job)
  const draw=(time:number)=>{
    peers.push([actor({p:[0,0,-4-time*.005],speed:5})],time)
    peers.update(time,camera,[0,.1,-6],'one')
    return scene.getObjectByName('participant:room:one')
  }
  try{
    assert.equal(draw(0),undefined)
    const original=draw(110)!
    const z=original.position.z
    assert.ok(original.getObjectByName('participant-skin'))
    assert.equal(original.getObjectByName('atelier-hair'),undefined)
    assert.equal(draw(190),original)
    assert.ok(original.position.z<z)
    job.done=true
    assert.equal(draw(230),original)
    assert.ok(original.getObjectByName('atelier-hair'))
  }finally{peers.dispose()}
})

test('room pitch / park behind camera, keep identities through edits and cancel outstanding fittings',t=>{
  const scene=new Scene(),camera=new PerspectiveCamera(),peers=new PeerView(scene,models)
  const jobs:{done:boolean;cancelled:boolean}[]=[]
  t.mock.method(ShapeQueue.prototype,'request',()=>{
    const job={done:false,cancelled:false,cancel(){this.cancelled=true}}
    jobs.push(job)
    return job
  })
  const draw=(time:number)=>peers.update(time,camera,[0,.1,-25])
  const player=actor({p:[0,0,-28],hair:'crop',height:174})
  const root=()=>scene.getObjectByName('participant:room:one')
  try{
    peers.push([player],0);draw(0)
    assert.equal(jobs.length,1)
    jobs[0].done=true;draw(17)
    const original=root()!,hair=original.getObjectByName('atelier-hair') as Mesh
    let disposed=0
    hair.geometry.addEventListener('dispose',()=>disposed++)
    camera.lookAt(0,0,1);camera.updateMatrixWorld(true)
    draw(34)
    assert.equal(root(),undefined)
    camera.lookAt(0,0,-1);camera.updateMatrixWorld(true)
    draw(51)
    assert.equal(root(),original)
    assert.equal(original.getObjectByName('atelier-hair'),hair)
    assert.equal(jobs.length,1)
    peers.push([{...player,hair:'braid'}],68);draw(68)
    peers.push([{...player,hair:'tail',height:165}],85);draw(85)
    assert.ok(jobs[1].cancelled)
    jobs[1].done=true;draw(102)
    assert.equal(root()!.getObjectByName('atelier-hair'),hair)
    jobs[2].done=true;draw(119)
    assert.equal(root(),original)
    assert.equal(disposed,1)
    assert.equal(original.userData.stature,165)
    assert.notEqual(original.getObjectByName('atelier-hair'),hair)
    peers.push([player],136);draw(136)
    peers.push([],153)
    assert.ok(jobs[3].cancelled)
    assert.equal(root(),undefined)
    peers.push([],170,[player])
    const waiting=jobs.slice(4)
    assert.ok(waiting.length>=10)
    peers.push([],187)
    assert.ok(waiting.every(job=>job.cancelled))
    assert.equal(disposed,1)
  }finally{peers.dispose()}
  assert.equal(scene.children.length,0)
})

test('room ride / distant seat follows every chassis pose and dismount resets scale, pitch and roll',()=>{
  const scene=new Scene(),camera=new PerspectiveCamera(),peers=new PeerView(scene,models)
  const rider=actor({mode:'ride',height:158,p:[0,0,-24]})
  let calls=0
  const seat:RidePose=(id,frame)=>{
    assert.equal(id,rider.id)
    assert.equal(frame.action,'ride')
    return {p:[++calls*.01,1,-24],yaw:.3,roll:-.09,pitch:.06}
  }
  try{
    peers.push([rider],0)
    for(let k=0;k<6;k++)peers.update(k*16,camera,undefined,undefined,undefined,seat)
    const root=scene.getObjectByName('room:one')!
    assert.equal(calls,6)
    assert.deepEqual(root.position.toArray(),[.06,1,-24])
    assert.deepEqual(root.rotation.toArray(),[.06,.3,-.09,'YXZ'])
    assert.equal(root.scale.y,1)
    const shoe=root.getObjectByName('footR')!.position.clone()
    peers.push([{...rider,mode:'foot'}],100)
    peers.update(116,camera,undefined,undefined,undefined,seat)
    assert.equal(calls,6)
    assert.equal(root.rotation.x,0)
    assert.equal(root.rotation.z,0)
    assert.equal(root.scale.y,158/176)
    assert.ok(shoe.distanceTo(root.getObjectByName('footR')!.position)>1e-4)
  }finally{peers.dispose()}
})

test('room pitch / a stationary campus player cannot put an active software-rendered match to sleep',()=>{
  const room={moving:false}
  const gl={fenceSync:()=>({}),flush(){},clientWaitSync:()=>1,deleteSync(){},TIMEOUT_EXPIRED:0}
  const view={software:true,renderer:{getContext:()=>gl},player:{display:{}},sharedRoom:room,
    arcade:{},weather:{},metrics:{frame:20},frame(){}} as unknown as View
  const world={actor:{p:[0,0,0]},state:{weather:{}},rhythm:{},rides:[],doors:[],
    physics:{dynamic:[]},events:{}} as unknown as World
  const pace=new Pacing(view,world)
  const sizes=['innerWidth','innerHeight'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)] as const)
  try{
    for(const [key] of sizes)Object.defineProperty(globalThis,key,{configurable:true,value:720})
    assert.equal(pace.draw(10,.016,false),true)
    assert.equal(pace.draw(350,.016,false),false)
    room.moving=true
    for(let i=0;i<15;i++)assert.equal(pace.draw(370+i*17,.017,false),true)
    room.moving=false
    assert.equal(pace.draw(640,.017,false),false)
  }finally{
    for(const [key,old] of sizes){
      if(old)Object.defineProperty(globalThis,key,old)
      else Reflect.deleteProperty(globalThis,key)
    }
  }
})
