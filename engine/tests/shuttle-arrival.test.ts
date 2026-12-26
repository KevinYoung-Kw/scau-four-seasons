// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import * as T from 'three'
import {makeHuman} from '../src/view/avatar/human'
import {readCage,disposePigment} from '../src/view/atelier/cage'
import {ShuttleCrew} from '../src/view/vehicle/shuttleCrew'
import {Transit} from '../src/view/transit'
import {FlightPath,FlightClock} from '../src/view/flightPath'
import type {World} from '../src/kernel/world'
import type {TravelState} from '../src/kernel/protocol'
import type {Entity} from '../src/content/schema'

const load=(name:string)=>Uint8Array.from(gunzipSync(readFileSync('public/models/'+name+'.bin.gz'))).buffer
const data=load('player'),cage=readCage(load('atelier'))
const skin=(root:T.Object3D)=>root.getObjectByName('player-skin') as T.SkinnedMesh<T.BufferGeometry,T.MeshStandardMaterial>

test('Shared source decodes once, private fits own their fingers, draw ranges and inverse binds',async()=>{
  const saved=Object.getOwnPropertyDescriptor(globalThis,'Image')
  const images:FakeImage[]=[]
  class FakeImage{
    src=''
    cleared=false
    onload?:(()=>void)|null
    onerror?:(()=>void)|null
    constructor(){images.push(this)}
    removeAttribute(){this.cleared=true}
  }
  Object.defineProperty(globalThis,'Image',{configurable:true,value:FakeImage})
  try{
    const a=makeHuman(data),b=makeHuman(data)
    const x=skin(a.root),y=skin(b.root),map=x.material.map!
    assert.equal(images.length,1)
    assert.equal(a.ready,b.ready)
    assert.equal(y.material.map,map)
    assert.notEqual(x.geometry,y.geometry)
    assert.notEqual(x.geometry.attributes.skinWeight.array,y.geometry.attributes.skinWeight.array)
    assert.deepEqual(x.geometry.index!.array,y.geometry.index!.array)
    assert.notEqual(x.skeleton.boneInverses[0],y.skeleton.boneInverses[0])
    assert.notEqual(x.material,y.material)
    a.firstPerson(true)
    assert.notEqual(x.geometry.drawRange.count,y.geometry.drawRange.count)
    let disposed=0
    map.addEventListener('dispose',()=>disposed++)
    a.dispose();a.dispose()
    assert.equal(disposed,0)
    assert.equal(images[0].cleared,false)
    images[0].onload?.()
    await b.ready
    assert.equal(map.image,images[0])
    b.dispose()
    assert.equal(disposed,1)
    const c=makeHuman(data)
    assert.notEqual(skin(c.root).material.map,map)
    c.dispose()
    assert.equal(images[1].cleared,true)
    await c.ready
    const broken=makeHuman(data),alsoBroken=makeHuman(data)
    const failure=assert.rejects(broken.ready,/材质解码失败/)
    images[2].onerror?.()
    await failure
    assert.equal(alsoBroken.ready,broken.ready)
    broken.dispose();alsoBroken.dispose()
    const retry=makeHuman(data)
    images[3].onload?.()
    await retry.ready
    assert.equal(skin(retry.root).material.map!.image,images[3])
    retry.dispose()
  }finally{
    if(saved)Object.defineProperty(globalThis,'Image',saved)
    else Reflect.deleteProperty(globalThis,'Image')
  }
})

function platform(){
  const scene=new T.Scene(),crew=new ShuttleCrew(scene,data,cage)
  const id='fleet.zijing',bindings=new Map([[id,{e:{id} as Entity,mesh:new T.Group()}]])
  const walking=[0,1].map(rider=>({rider,p:[rider,0,0],to:[rider+1,0,0],yaw:0,since:0,until:40}))
  const state={actor:{p:[0,0,0]},tick:7,vehicles:{[id]:{curb:{walking}}}} as unknown as TravelState
  return {scene,crew,state,bindings}
}

test('A departing camera reuses the waiting riders’ prepared fade layers until they leave the scene',()=>{
  const {scene,crew,state,bindings}=platform(),prepared:T.Group[]=[]
  const prepare=()=>crew.prepareApproach(group=>prepared.push(group))
  const draw=(x:number)=>{
    state.actor.p=[x,0,0]
    crew.update(state,1/60,bindings)
    crew.cover(state,bindings)
  }
  try{
    prepare()
    assert.equal(prepared.length,0)
    draw(0);crew.restore()
    const people=scene.children.slice(),base=people.map(a=>skin(a).material)
    prepare();prepare()
    assert.equal(prepared.length,people.length)
    assert.equal(people.length,2)
    const masks=prepared.map((group,i)=>{
      const mesh=group.children.find(o=>o instanceof T.SkinnedMesh&&o.geometry===skin(people[i]).geometry) as T.SkinnedMesh
      assert.ok(mesh)
      assert.notEqual(mesh.material,base[i])
      return mesh.material as T.Material
    })
    let released=0
    for(const layer of masks)layer.addEventListener('dispose',()=>released++)
    for(const [distance,fading] of [[0,false],[78,false],[92,true],[76,false],[98,true]] as const){
      draw(distance)
      assert.equal(scene.children.length,2)
      for(const [i,body] of people.entries()){
        assert.equal(body.parent,scene)
        assert.equal(body.visible,true)
        assert.equal(skin(body).material,fading?masks[i]:base[i])
      }
      crew.restore()
      for(const [i,body] of people.entries())assert.equal(skin(body).material,base[i])
      assert.equal(released,0)
    }
    draw(300);crew.restore()
    assert.equal(scene.children.length,0)
    assert.equal(released,2)
  }finally{crew.dispose();disposePigment(cage)}
})

test('A covered shuttle arrival publishes only fitted people. Skipping resumes the in-progress rig and eviction releases it',()=>{
  const {crew,scene,state,bindings}=platform()
  const lead=makeHuman(data)
  const jobs=new Map<number,Generator<void,void>>()
  const defer={stagingCrew:true,stageCrew:(i:number,task:Generator<void,void>)=>{jobs.set(i,task);return true}}
  const update=()=>crew.update(state,1/60,bindings)
  try{
    crew.update(state,1/60,bindings,defer)
    assert.equal(jobs.size,2)
    assert.equal(scene.children.length,0)
    const first=jobs.get(1)!
    assert(!first.next().done)
    assert(!first.next().done)
    assert.equal(scene.children.length,0)
    update()
    assert(first.next().done)
    assert.equal(scene.children.length,2)
    const people=scene.children.slice()
    for(const person of people){
      assert(person.visible)
      assert(person.getObjectByName('atelier-face'))
      assert.equal(skin(person).material.map,skin(lead.root).material.map)
    }
    let disposed=0
    for(const person of people)skin(person).material.addEventListener('dispose',()=>disposed++)
    update()
    assert.deepEqual(scene.children.map(o=>o.id),people.map(o=>o.id))
    state.actor.p=[300,0,300]
    update()
    assert.equal(scene.children.length,0)
    assert.equal(disposed,2)
    state.actor.p=[0,0,0]
    crew.update(state,1/60,bindings,defer)
    const abandoned=jobs.get(1)!
    abandoned.next();abandoned.next()
    state.actor.p=[300,0,300];update()
    assert(abandoned.next().done)
    assert.equal(scene.children.length,0)
  }finally{crew.dispose();lead.dispose();disposePigment(cage)}
})

test('Transit budgets at most one fitting step per covered frame with no change to travel duration or skip',async()=>{
  for(const variant of ['full','short','skip']){
    const distance=variant==='short'?12:740,hz=variant==='short'?10:60
    const from={p:[0,0,0] as [number,number,number],yaw:0,pitch:0}
    const to={p:[distance,0,0] as [number,number,number],yaw:0,pitch:0}
    let submitted=0,steps=0,frames=0,cut=-1
    const camera=new T.PerspectiveCamera(60,16/9)
    const clock=new FlightClock(new FlightPath(from,to,camera.aspect))
    const state={tick:0},actor={p:from.p}
    const world={state,actor,defs:new Map([['site',{anchor:{travel:true}}]]),physics:{roof:()=>undefined},
      get view(){return structuredClone(submitted?to:from)},landing:()=>to,
      request(){submitted++;state.tick++;actor.p=to.p}} as unknown as World
    const renderer={getRenderTarget:()=>null,setRenderTarget:()=>{},getActiveCubeFace:()=>0,getActiveMipmapLevel:()=>0,info:{programs:[]},extensions:{has:()=>false},
      shadowMap:{enabled:false},compileAsync:()=>Promise.resolve()} as unknown as T.WebGLRenderer
    const scene=new T.Scene(),captures:boolean[]=[]
    const transit=new Transit(world,'absent',[],async()=>{throw Error('no atlas')},false,renderer,b=>captures.push(b))
    function* build(){for(let i=0;i<6;i++){steps++;yield}}
    const job=build()
    assert(!transit.stageCrew(1,job))
    assert(transit.begin({type:'travel',id:'site'},camera))
    let staged=false
    while(transit.active){
      const previous=steps
      const plate=transit.advance(1/hz,false)
      assert(++frames<=Math.ceil(clock.sum*hz)+1)
      if(steps>previous){
        assert.equal(steps-previous,1)
        assert(plate)
        assert.equal(transit.metrics.alpha,1)
        if(variant==='skip'&&steps===1){cut=frames;transit.skip()}
      }
      if(!plate&&transit.active){
        if(transit.stagingCrew&&!staged){assert(transit.stageCrew(1,job));staged=true}
        transit.prime(renderer,scene,camera,false)
        await Promise.resolve()
      }
    }
    assert.deepEqual(captures,[true,false])
    assert.equal(submitted,1)
    if(variant==='skip'){
      assert.equal(frames,cut+1)
      assert.equal(steps,1)
      assert.equal(transit.metrics.skipped,1)
    }else{
      assert.equal(frames,Math.ceil(clock.sum*hz))
      if(variant==='full')assert.equal(steps,6)
      else assert(steps<6)
    }
  }
})

test('Only ready new programs are inspected, with no forced lookup without parallel linking',async()=>{
  for(const parallel of [true,false]){
    const from={p:[0,0,0],yaw:0,pitch:0},to={p:[750,0,0],yaw:0,pitch:0}
    const state={tick:0}
    const world={state,actor:from,defs:new Map([['site',{anchor:{travel:true}}]]),physics:{roof:()=>undefined},
      get view(){return structuredClone(state.tick?to:from)},landing:()=>to,request(){state.tick++}} as unknown as World
    const camera=new T.PerspectiveCamera(60,16/9),scene=new T.Scene(),sun=new T.DirectionalLight()
    const map=new T.Texture(),depth=new T.MeshDepthMaterial(),material=new T.MeshStandardMaterial({map})
    map.image={width:2048,height:2048}
    const rider=new T.SkinnedMesh(new T.BufferGeometry(),material)
    rider.name='player-skin';rider.castShadow=true;rider.customDepthMaterial=depth
    const luggage=new T.Mesh(),hidden=new T.Mesh(),anotherLayer=new T.Mesh(),empty=new T.Mesh()
    hidden.visible=false;anotherLayer.layers.set(2);empty.geometry.setDrawRange(0,0)
    rider.add(luggage,hidden);sun.castShadow=true;scene.add(rider,anotherLayer,empty,sun)
    const targets:unknown[][]=[],queries:string[]=[],lookups:string[]=[]
    const program=(name:string,ready:boolean,disposed=false)=>({program:disposed?undefined:{},
      isReady(){queries.push(name);return ready},getUniforms(){lookups.push(name)}})
    const programs=[program('old',true)]
    let shadows=0,main=0
    const renderer={getRenderTarget:()=>null,setRenderTarget:(...args:unknown[])=>targets.push(args),
      getActiveCubeFace:()=>2,getActiveMipmapLevel:()=>1,info:{programs},extensions:{has:()=>parallel},
      shadowMap:{enabled:true},properties:{has:(obj:unknown)=>obj===map},initTexture(){assert.fail('already uploaded')},
      clearDepth(){},render(){},compile(pass:T.Scene){
        shadows++
        assert.equal(pass.fog,null)
        assert.equal(pass.children[0],sun)
        assert.equal((pass.children[1] as T.SkinnedMesh).material,depth)
        assert.equal(depth.side,T.BackSide)
        assert.equal(depth.map,map)
        programs.push(program('shadow',true))
      },
      compileAsync:(subset:T.Group,_:T.Camera,target?:T.Scene)=>{
        if(target){
          main++
          const draws:T.Object3D[]=[]
          subset.traverse(o=>draws.push(o))
          assert.deepEqual(draws.map(o=>o.id),[rider.id,luggage.id])
          assert.equal(depth.side,T.FrontSide)
          assert.equal(depth.map,null)
          assert.equal(sun.parent,scene)
          programs.push(program('available',true),program('busy',false),program('gone',true,true))
        }
        return Promise.resolve()
      }} as unknown as T.WebGLRenderer
    const transit=new Transit(world,'absent',[],async()=>{throw Error('no atlas')},false,renderer,()=>{})
    assert(transit.begin({type:'travel',id:'site'},camera))
    for(let n=0;n<100&&transit.metrics.programs!=='queued';n++)transit.advance(1/60,false)
    assert(transit.prime(renderer,scene,camera,true))
    await Promise.resolve()
    assert.equal(main,1)
    assert.equal(shadows,1)
    assert.deepEqual(targets.at(-1),[null,2,1])
    const sky={day:1,overcast:0,sun,fog:new T.FogExp2(0)} as Parameters<Transit['draw']>[1]
    for(let n=0;n<3;n++){
      transit.advance(1/60,false)
      transit.draw(renderer,sky,camera)
      if(n===0)assert.equal(lookups.length,0)
    }
    assert.deepEqual(queries,parallel?['busy','available','shadow']:[])
    assert.deepEqual(lookups,parallel?['available','shadow']:[])
    assert.equal(rider.parent,scene)
    assert.equal(luggage.parent,rider)
    assert.equal(hidden.visible,false)
  }
})
