// SPDX-License-Identifier: MIT
// From engine/: node --import tsx --test next/tests/parked-sleep.test.ts
import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import test,{after} from 'node:test'
import R from '@dimforge/rapier3d-compat'
import {fixture} from './fixture'
import {Game,blank} from '../src/sim'
import {Ground,type XZ} from '../src/ground'
import {Motor} from '../src/drive'
import {additions} from '../src/court'

const campus=await fixture(additions)
after(()=>campus.world.free())
const far={x:300,z:0}
function pad(run:(g:Ground,c:Motor,floor:R.Collider)=>void){
  const g=new Ground(campus.data,[['pad',0,-.5,0,40,1,40,0]],[],false)
  try{
    g.kind=()=>'paved'
    g.world.step()
    run(g,new Motor(0,0,0,0),g.world.getCollider([...g.names.keys()][0]))
  }finally{g.world.free()}
}
function park(g:Ground,c:Motor,viewer:XZ=far){
  for(let n=0;n<90&&!c.sleeping;n++)c.drive(g,0,0,false,false,viewer)
  assert.ok(c.sleeping,'fully supported car should settle')
}
function contacts(c:Motor){
  return [c.x,c.y,c.z,c.yaw,c.pitch,c.roll,c.spin,...c.contact,...c.wheels,
    ...c.axles.patches.flatMap(p=>[p.bottom,p.rotation,p.travel,p.load])]
}

test('At 300 m, stable apron support survives streaming with no wheel or chassis casts',t=>{
  const c=new Game(campus).car,viewer={x:c.x+300,z:c.z}
  const w=campus.world,cast=w.castShape,ray=w.castRay,normal=w.castRayAndGetNormal,hit=w.intersectionWithShape,broad=w.collidersWithAabbIntersectingAabb
  const frames=1200
  function measure(observer?:XZ){
    let shapes=0,rays=0,overlaps=0,bounds=0,ms=0
    w.castShape=(...args)=>{shapes++;return cast.call(w,...args)}
    w.castRayAndGetNormal=(...args)=>{rays++;return normal.call(w,...args)}
    w.castRay=(...args)=>{rays++;return ray.call(w,...args)}
    w.intersectionWithShape=(...args)=>{overlaps++;return hit.call(w,...args)}
    w.collidersWithAabbIntersectingAabb=(...args)=>{bounds++;return broad.call(w,...args)}
    try{
      for(let i=0;i<frames;i++){
        if(i%10===0)campus.focus([c,viewer])
        const start=performance.now()
        c.drive(campus,0,0,false,false,observer)
        ms+=performance.now()-start
      }
    }finally{
      w.castShape=cast;w.castRay=ray;w.castRayAndGetNormal=normal;w.intersectionWithShape=hit;w.collidersWithAabbIntersectingAabb=broad
    }
    t.diagnostic(JSON.stringify({frames,asleep:c.sleeping,shapes,rays,overlaps,bounds,usPerStep:+(ms*1000/frames).toFixed(2)}))
    return [shapes,rays,overlaps,bounds]
  }
  park(campus,c,viewer)
  const before=contacts(c)
  assert.deepEqual(measure(viewer),[0,0,0,frames])
  assert.deepEqual(contacts(c),before)
  assert.equal(c.grounded,4)
  // Same car and world. Omitting the observer requests full simulation.
  assert.deepEqual(measure(),[14*frames,12*frames,2*frames,0])
  assert.ok(!c.sleeping)
})

test('Removing, disabling, moving or reshaping the same support wakes gravity immediately',()=>{
  for(const mode of ['remove','disable','move','replace','resize'])pad((g,c,floor)=>{
    park(g,c)
    if(mode==='remove')g.world.removeCollider(floor,false)
    if(mode==='disable')floor.setEnabled(false)
    if(mode==='move')floor.setTranslation({x:0,y:-2,z:0})
    if(mode==='replace')floor.setShape(new R.Cuboid(1,.125,1))
    if(mode==='resize')floor.setHalfExtents({x:5,y:.17,z:5})
    g.world.step()
    const y=c.y
    c.drive(g,0,0,false,false,far)
    assert.ok(!c.sleeping&&c.grounded===0&&c.y<y&&c.vy<0,mode)
  })
})

test('Nearby obstacle wakes the car and blocks sleep until clear, distant colliders do not',()=>{
  pad((g,c)=>{
    park(g,c)
    const block=g.world.createCollider(R.ColliderDesc.cuboid(.25,.2,.2).setTranslation(-200,.6,.72))
    function sample(){g.world.step();c.drive(g,0,0,false,false,far)}
    sample()
    assert.ok(c.sleeping)
    block.setTranslation({x:-.83,y:.6,z:.72})
    for(let n=0;n<70;n++){sample();assert.ok(!c.sleeping)}
    g.world.removeCollider(block,false)
    sample()
    park(g,c)
    c.side=1.5
    c.drive(g,0,0,false,false,far)
    assert.ok(!c.sleeping&&c.x>0)
  })
})

test('A rolling empty vehicle coasts to rest. Approach, input, door and interruption wake on the same step',()=>{
  pad((g,c)=>{
    c.speed=5
    for(let n=0;n<60;n++)c.drive(g,0,0,false,false,far)
    assert.ok(!c.sleeping&&c.speed>0&&c.z>2)
    for(let n=0;n<240&&!c.sleeping;n++)c.drive(g,0,0,false,false,far)
    assert.ok(c.sleeping&&c.speed===0)
    c.drive(g,0,0,false,false,{x:20,z:c.z})
    assert.ok(c.sleeping)
    c.drive(g,0,0,false,false,{x:17,z:c.z})
    assert.ok(!c.sleeping)
    for(let n=0;n<70;n++)c.drive(g,0,0,false,false,{x:20,z:c.z})
    assert.ok(!c.sleeping)
    for(const mode of ['brake','driver','door','horn','interrupt','steer']){
      park(g,c)
      c.door=mode==='door'?.3:0;c.horn=mode==='horn'
      c.drive(g,0,mode==='steer'?1:0,mode==='brake',mode==='driver',mode==='interrupt'?undefined:far)
      assert.ok(!c.sleeping,mode)
      c.door=0;c.horn=false
    }
  })
})

test('Live Game returns from the far end of the apron, enters and interrupts without a stale wheel pose',()=>{
  const s=new Game(campus),start=s.p.point(),c=s.car
  s.p.place({...start,x:c.x-38,z:c.z});s.p.last=s.p.point()
  for(let n=0;n<60;n++)s.step(blank())
  assert.ok(s.p.grounded&&c.sleeping)
  s.p.place(start);s.p.last=start;s.refresh()
  s.step({...blank(),actions:['use']})
  assert.ok(s.trip&&!c.sleeping&&c.grounded===4)
  s.step({...blank(),actions:['cancel']})
  assert.ok(!c.sleeping&&s.events.some(e=>e.name==='transfer.cancel'))
})

test('Bike, wagon and coach preserve all loaded tyres and respond to steering and torque on first input',()=>{
  pad(g=>{
    for(const id of ['blue','wagon','coach']){
      const mount=JSON.parse(readFileSync('local/v15/rebind/fleet/'+id+'.json','utf8'))
      const c=new Motor(0,0,0,0,mount)
      park(g,c)
      const before=contacts(c)
      for(let n=0;n<60;n++)c.drive(g,0,0,false,false,far)
      assert.deepEqual(contacts(c),before)
      c.drive(g,1,.42,false,true,far)
      assert.ok(!c.sleeping&&c.speed>0&&c.steer>0,id)
      assert.equal(c.grounded,c.wheels.length)
      for(const p of c.axles.patches){
        assert.ok(p.contact&&p.load>0)
        assert.ok(Math.abs(c.y+p.x*c.roll-p.z*c.pitch+p.travel-p.bottom)<1e-6,id)
      }
    }
  })
})
