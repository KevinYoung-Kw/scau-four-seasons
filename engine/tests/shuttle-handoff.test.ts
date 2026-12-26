// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {Group,Scene,SkinnedMesh,Vector3} from 'three'
import type {Entity} from '../src/content/schema'
import type {World} from '../src/kernel/world'
import {HZ,type Vehicle} from '../src/kernel/protocol'
import {dispatch,manifest,services,startService} from '../src/systems/shuttleService'
import {openDoor,waitingPose} from '../src/systems/shuttleFoot'
import {Presentation} from '../src/view/presentation'
import {ShuttleCrew} from '../src/view/vehicle/shuttleCrew'
import {disposePigment,readCage} from '../src/view/atelier/cage'

const id='fleet.zijing'
const pack=JSON.parse(readFileSync('content/packs/campus.shuttle76.json','utf8'))
const e=(pack.entities as Entity[]).find(v=>v.id===id)!
const load=(name:string)=>Uint8Array.from(gunzipSync(readFileSync('public/models/'+name+'.bin.gz'))).buffer
const data=load('player')
function fixture(){
  const mesh=new Group(),scene=new Scene(),bindings=new Map([[id,{mesh,e}]])
  mesh.position.fromArray(e.p)
  mesh.rotation.y=e.yaw!
  const bus={yaw:e.yaw,pitch:0,roll:0,speed:0,steer:0,support:0,frontTravel:0,wheelTravel:0} as Vehicle
  const actor={p:[838,-4.75,483.85],v:[0,0,0],yaw:0,pitch:0}
  const position=()=>mesh.position.toArray()
  const world={state:{tick:1,actor,vehicles:{[id]:bus}},actor,defs:new Map([[id,e]]),events:{epoch:1},
    position,physics:{p:position,q:()=>mesh.quaternion.toArray()}} as unknown as World
  startService(world,id,1)
  assert(bus.service)
  return {world,bus,scene,bindings,mesh}
}

for(const initial of [true,false])test('shuttle / same visible rider crosses the fractional boarding tick '+(initial?'at first departure':'on a later stop without portraits'),()=>{
  const {world,bus,scene,bindings,mesh}=fixture()
  const s=bus.service!,cage=initial?readCage(load('atelier')):undefined
  const crew=new ShuttleCrew(scene,data,cage),view=new Presentation(world)
  const stop=initial?0:1
  if(!initial){
    const next=services.get(id)!.stops[stop]
    mesh.position.fromArray(next.at)
    world.actor.p=[...next.waiting]
    s.stop=stop;s.initial=false;s.since=2100
    delete s.guestAt;delete s.departAt
    openDoor(world,id)
  }
  const enter=initial?s.guestAt!:s.since+3*HZ
  const name=id+'.rider.'+stop
  const draw=(fraction=1)=>crew.update(view.at(fraction),1/60,bindings)
  try{
    world.state.tick=enter-1
    draw()
    const rider=scene.getObjectByName(name)!
    assert(rider?.visible)
    const face=rider.getObjectByName('atelier-face')
    assert.equal(!!face,initial)
    const skin=rider.getObjectByName('player-skin') as SkinnedMesh
    let freed=0
    skin.geometry.addEventListener('dispose',()=>freed++)
    const waiting=structuredClone(bus)
    view.remember([id])
    world.state.tick++
    dispatch(world,id,s,()=>{})
    assert(bus.curb?.vacant.includes(stop))
    const committed=structuredClone(bus)
    for(const fraction of [0,.125,.5,.999]){
      const shown=view.at(fraction)
      assert.equal(shown.tick,enter-1+fraction)
      assert.equal(manifest(id,s,shown.tick).riders.length,0)
      const step=waitingPose(id,stop,waiting,shown.tick)!
      draw(fraction)
      assert.equal(scene.getObjectByName(name)?.id,rider.id,'missing at '+shown.tick)
      assert(rider.visible)
      assert(rider.position.distanceTo(new Vector3(...step.p))<1e-6)
      assert.equal(freed,0)
    }
    draw()
    assert.equal(manifest(id,s,world.state.tick).riders[0].id,name)
    assert.deepEqual(bus,committed)
    assert.equal(rider.getObjectByName('atelier-face'),face)
    assert.equal(scene.getObjectByName(name)?.id,rider.id)
    assert.equal(scene.children.filter(a=>a.name===name).length,1)
    assert.equal(freed,0)
    mesh.visible=false
    world.actor.p=[0,0,0]
    draw()
    assert.equal(scene.children.length,0)
    assert.equal(freed,1)
  }finally{crew.dispose();if(cage)disposePigment(cage)}
})

test('shuttle / skipping during a fitting resumes that rider only, and a cold empty queue stays empty',()=>{
  const {world,bus,scene,bindings,mesh}=fixture(),s=bus.service!
  const cage=readCage(load('atelier')),crew=new ShuttleCrew(scene,data,cage),view=new Presentation(world)
  const jobs=new Map<number,Generator<void,void>>()
  const deferred={stagingCrew:true,stageCrew:(i:number,g:Generator<void,void>)=>{jobs.set(i,g);return true}}
  const current=id+'.rider.0'
  try{
    world.state.tick=s.guestAt!-1
    crew.update(world.state,0,bindings,deferred)
    const building=jobs.get(1)!
    assert(!building.next().done)
    assert(!building.next().done)
    view.remember([id]);world.state.tick++
    dispatch(world,id,s,()=>{})
    crew.update(view.at(.5),0,bindings)
    assert(building.next().done)
    const first=scene.getObjectByName(current)!
    assert(first?.visible)
    crew.update(world.state,0,bindings)
    assert.equal(scene.getObjectByName(current)?.id,first.id)
    mesh.visible=false
    world.actor.p=[0,0,0]
    crew.update(world.state,0,bindings)
    assert.equal(scene.children.length,0)
    // No former rider exists here. A vacant queue must not spawn a new one.
    world.actor.p=[838,-4.75,483.85]
    crew.update({...world.state,tick:world.state.tick-.5},0,bindings)
    assert.equal(scene.children.length,0)
    mesh.visible=true
    s.stop=1;s.initial=false;s.since=world.state.tick-3*HZ
    const next=services.get(id)!.stops[1]
    mesh.position.fromArray(next.at)
    world.actor.p=[...next.waiting]
    crew.update(world.state,0,bindings)
    const other=scene.getObjectByName(id+'.rider.1')
    assert(other?.visible)
    assert.notEqual(first.id,other.id)
    assert.equal(scene.getObjectByName(current),undefined)
  }finally{crew.dispose();disposePigment(cage)}
})
