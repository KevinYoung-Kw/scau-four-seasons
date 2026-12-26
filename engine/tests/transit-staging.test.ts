// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import type {World} from '../src/kernel/world'
import type {Position} from '../src/kernel/protocol'
import type {LandingPages} from '../src/view/landingPages'
import {FlightClock,FlightPath} from '../src/view/flightPath'
import {Transit} from '../src/view/transit'

function fixture(delay=false,stall=false){
  const from:Position={p:[0,0,0],yaw:0,pitch:0},to:Position={p:[740,0,0],yaw:0,pitch:0}
  const camera=new T.PerspectiveCamera(60,16/9),scene=new T.Scene()
  const state={tick:0,actor:{p:from.p},vehicles:{'fleet.zijing':{service:{}}}}
  const capture:boolean[]=[],stats={sent:0,released:0,prime:0}
  const landing={state:delay?'loading':'ready',release(){stats.released++}}
  const world={state,actor:state.actor,defs:new Map([['site',{anchor:{travel:true}}]]),
    get view(){return structuredClone(state.tick?to:from)},landing:()=>to,request(){stats.sent++},
    physics:{roof:()=>undefined,p:()=>to.p,q:()=>[0,0,0,1],stored:new Set()}} as unknown as World
  const renderer={getRenderTarget:()=>null,setRenderTarget(){},getActiveCubeFace:()=>0,getActiveMipmapLevel:()=>0,
    info:{programs:[]},extensions:{has:()=>false},shadowMap:{enabled:false},
    compileAsync(_:T.Object3D,_camera:T.Camera,target?:T.Scene){
      if(target!==scene)return Promise.resolve()
      stats.prime++
      return stall?new Promise(()=>{}):Promise.resolve()
    }} as unknown as T.WebGLRenderer
  const flight=new Transit(world,'absent',[],async()=>{throw Error('no atlas')},false,renderer,b=>capture.push(b),
    ()=>landing as unknown as LandingPages)
  const duration=new FlightClock(new FlightPath(from,to,camera.aspect)).sum
  function submit(){
    for(let i=0;i<600&&!stats.sent;i++)flight.advance(1/60,false)
    assert.equal(stats.sent,1)
    assert.equal(flight.stagingCrew,false)
    assert.equal(state.tick,0)
  }
  function commit(){state.tick=1;state.actor.p=to.p}
  function prime(){return flight.prime(renderer,scene,camera,false)}
  return {flight,camera,world,landing,state,capture,stats,duration,submit,commit,prime}
}

function* fit(id:number,steps:number[]){
  steps.push(id);yield
  steps.push(id);yield
  steps.push(id)
}

test('Transit / a long neighbourhood assembly does not collapse two fittings into the first camera frame',async()=>{
  // Includes the 829, 1,361 and 2,108 ms landing waits from the same trip.
  for(const delay of [0,86,829,1361,2108,2500]){
    const {flight,stats,camera,capture,state,duration,prime,commit}=fixture()
    assert.ok(flight.begin({type:'travel',id:'site'},camera))
    let frames=0,arrived=0,collections=0
    const steps:number[]=[]
    while(flight.active){
      if(stats.sent&&!state.tick)commit()
      const staging=!!state.tick&&arrived++*1000/60<delay
      const previous=steps.length,covered=flight.advance(1/60,staging)
      assert.ok(++frames<=Math.ceil(duration*60)+1)
      if(!covered&&flight.stagingCrew){
        assert.equal(arrived,1)
        assert.equal(flight.metrics.alpha,1)
        collections++
        for(const i of [0,1])assert.ok(flight.stageCrew(i,fit(i,steps)))
      }else if(!covered&&flight.active&&flight.metrics.programs==='queued'){
        assert.equal(staging,false)
        assert.deepEqual(steps,[0,0,0,1,1,1])
        assert.ok(prime())
        await Promise.resolve()
      }
      if(steps.length!==previous){
        assert.equal(steps.length,previous+1)
        assert.ok(covered)
        assert.equal(flight.metrics.alpha,1)
      }
      if(staging)assert.equal(stats.prime,0)
    }
    assert.equal(frames,Math.ceil(duration*60))
    assert.equal(collections,1)
    assert.deepEqual(stats,{sent:1,released:1,prime:1})
    assert.deepEqual(capture,[true,false])
  }
})

test('Transit / late landing splits fittings even in wait, never blocks on a shader, and skips immediately',()=>{
  for(const variant of ['complete','skip','overrun']){
    const {flight,camera,stats,landing,capture,submit,commit,prime}=fixture(true,true)
    assert.ok(flight.begin({type:'travel',id:'site'},camera))
    for(let i=0;i<300;i++)flight.advance(1/60,false)
    assert.equal(flight.metrics.phase,'wait')
    assert.equal(stats.sent,0)
    landing.state='ready';submit();commit()
    assert.equal(flight.advance(1/60,false),false)
    assert.ok(flight.stagingCrew)
    const steps:number[]=[]
    for(const i of [0,1])assert.ok(flight.stageCrew(i,fit(i,steps)))
    if(variant==='overrun')assert.ok(flight.stageCrew(2,fit(2,steps)))
    let frames=0
    while(flight.active){
      const previous=steps.length,covered=flight.advance(1/60,false)
      assert.ok(++frames<80)
      if(steps.length!==previous){
        assert.ok(covered)
        assert.equal(steps.length,previous+1)
        assert.equal(flight.metrics.phase,'wait')
        assert.equal(flight.metrics.alpha,1)
        if(variant==='skip')flight.skip()
      }else if(!covered&&flight.active&&flight.metrics.programs==='queued'){
        assert.equal(flight.stagingCrew,false)
        assert.ok(prime())
      }
    }
    assert.equal(stats.sent,1)
    assert.equal(stats.released,1)
    assert.deepEqual(capture,[true,false])
    if(variant==='skip'){
      assert.equal(frames,2)
      assert.deepEqual(steps,[0])
      assert.equal(flight.metrics.skipped,1)
      assert.equal(stats.prime,0)
    }else{
      assert.deepEqual(steps,[0,0,0,1,1,1])
      assert.equal(stats.prime,1)
    }
  }
})

// Load the actual View frame dispatcher without creating a renderer. Its
// module imports read the build manifest once, just as on a packed page.
async function loadView(){
  const manifest={schema:1,player:'player',maps:{campus:{}},files:{}}
  const globals={window:{},location:{search:'',hash:''},__GLB__:false,__SPATIAL__:false,
    document:{getElementById:(id:string)=>id==='wushan-build'?{textContent:JSON.stringify(manifest)}:undefined}}
  const previous=new Map(Object.keys(globals).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]))
  try{
    for(const [key,value] of Object.entries(globals))Object.defineProperty(globalThis,key,{value,configurable:true})
    return (await import('../src/view/scene')).View
  }finally{
    for(const [key,d] of previous)if(d)Object.defineProperty(globalThis,key,d)
    else Reflect.deleteProperty(globalThis,key)
  }
}

test('Transit / covered frames sample only service bindings at the accepted destination with zero elapsed time',async t=>{
  const View=await loadView()
  const {flight,camera,world,state,submit,commit}=fixture()
  const mesh=new T.Group()
  mesh.visible=false
  const bindings=new Map([['fleet.zijing',{mesh,e:{}}]])
  const work:number[]=[]
  let draws=0,visits=0
  t.mock.method(flight,'draw',()=>{draws++})
  const view=Object.assign(Object.create(View.prototype),{
    w:world,bindings,transit:flight,camera,drawFrame:0,journey:{sample:()=>true},
    renderer:{domElement:{hasAttribute:()=>true}},
    presentation:{at:()=>state,position:(_:string,p:number[])=>p,rotation:(_:string,q:number[])=>q},
    updatePose(){assert.fail('No full pose update before the destination is ready')},
    updateCamera(){assert.fail('No camera movement or terrain focus during assembly')},
    shuttle:{update(snapshot:typeof state,elapsed:number,buses:typeof bindings,trip:Transit){
      visits++
      assert.equal(snapshot,state)
      assert.equal(elapsed,0)
      assert.equal(buses,bindings)
      assert.equal(mesh.visible,true)
      assert.deepEqual(mesh.position.toArray(),state.actor.p)
      assert.ok(trip.stageCrew(0,fit(0,work)))
    }}
  })
  assert.ok(flight.begin({type:'travel',id:'site'},camera))
  submit()
  view.frame(1/60)
  assert.equal(visits,0)
  assert.equal(mesh.visible,false)
  commit()
  for(let n=0;n<40;n++)view.frame(1/60)
  assert.equal(visits,1)
  assert.equal(draws,41)
  assert.deepEqual(work,[0,0,0])
  assert.equal(state.tick,1)
  assert.equal(flight.metrics.programs,'queued')
  flight.skip()
  view.frame(1/60)
  assert.ok(flight.active)
  assert.equal(flight.advance(1/60,false),false)
  assert.equal(flight.active,false)
})

test('Transit / failed landing and reduced motion never enqueue a hidden destination',()=>{
  for(const quiet of [true,false]){
    const {flight,camera,stats,landing,capture,commit}=fixture(true)
    assert.ok(flight.begin({type:'travel',id:'site'},camera,quiet))
    assert.equal(flight.advance(1/60,false),quiet)
    assert.equal(flight.stagingCrew,false)
    if(quiet){
      landing.state='ready'
      assert.ok(flight.advance(1/60,false))
      commit()
      assert.ok(flight.advance(1/60,true))
    }else landing.state='failed'
    assert.equal(flight.advance(1/60,false),false)
    assert.equal(flight.metrics.refused,quiet?0:1)
    assert.equal(flight.stagingCrew,false)
    assert.equal(stats.prime,0)
    assert.equal(stats.sent,quiet?1:0)
    assert.equal(stats.released,1)
    assert.deepEqual(capture,[true,false])
  }
})
