// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import R from '@dimforge/rapier3d-compat'
import {ready} from '../src/kernel/physics'
import {ContactStream,PendingSurfaces} from '../src/kernel/stream'
import type {SurfaceData} from '../src/content/surface'

await ready()

test('fresh pages / rays, arbitrarily rotated hulls and long sweeps still see overhanging triangles in mount order',()=>{
  const w=new R.World({x:0,y:-9.81,z:0}),set=new PendingSurfaces()
  function add(x:number,z=0,span=1){
    const v=Float32Array.from([x,0,z,x+span,0,z+span,x+span,0,z])
    const c=w.createCollider(R.ColliderDesc.trimesh(v,Uint32Array.of(0,1,2)))
    set.mount(c,v)
    return c
  }
  try{
    const far=add(150),floor=add(-35,-35,36),lip=add(8)
    for(let i=0;i<50;i++)add(500+i*11)
    assert.deepEqual([...set.near([0,3,0])],[floor])
    assert.deepEqual([...set.near([0,3,0],new R.Cuboid(.07,9,.3))],[floor,lip])
    assert.deepEqual([...set.near([0,3,0],new R.Capsule(9,.3))],[floor,lip])
    assert.deepEqual([...set.near([-1,1,0],new R.Ball(.1),[153,1,0])],[far,floor,lip])
    assert.equal(set.near([0,0,0],new R.Cylinder(1,1)),set)
    set.delete(floor)
    assert.deepEqual([...set.near([0,0,0])],[])
    const later=add(.1)
    assert.deepEqual([...set.near([0,0,0],new R.Ball(.2))],[later])
    set.clear()
    assert.deepEqual([...set.near([0,0,0])],[])
  }finally{w.free()}
})

test('driving / remote cargo retains its floor and an approaching chassis sees an overhanging box before the solver',()=>{
  const world=new R.World({x:0,y:-9.81,z:0})
  const data={shape:{tile:32,x:0,z:0,step:1},rows:0,cols:0,grid:new Int16Array(),forest:new Map(),pages:new Map()} as unknown as SurfaceData
  const stream=new ContactStream(data,()=>{throw Error('unexpected terrain')},()=>{})
  const floor=(x:number)=>{
    const c=world.createCollider(R.ColliderDesc.cuboid(16,.5,2).setTranslation(x,-.5,0))
    stream.registerBox(c,[x,-.5,0],[32,1,4])
    return c
  }
  try{
    const home=floor(0),cargo=floor(240),remote=floor(-320)
    const ball=world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(240,1,0))
    world.createCollider(R.ColliderDesc.ball(.25),ball)
    for(let i=0;i<180;i++){
      if(i%12===0)stream.update([[0,1,0],[240,1,0]])
      stream.driving(true);world.step();stream.pending.clear()
    }
    assert.ok(home.isEnabled()&&cargo.isEnabled()&&!remote.isEnabled())
    assert.ok(Math.abs(ball.translation().y-.25)<.01)
    stream.ensure([-303,1,0])
    assert.ok(remote.isEnabled()&&stream.pending.has(remote))
    assert.ok(remote.intersectsShape(new R.Ball(.25),{x:-305,y:.15,z:0},{x:0,y:0,z:0,w:1}))
    for(let i=0;i<4;i++){stream.update([[0,1,0],[240,1,0]]);stream.driving(true);world.step();stream.pending.clear()}
    assert.equal(remote.isEnabled(),false)
    stream.driving(false)
    assert.equal(remote.isEnabled(),true)
  }finally{world.free()}
})
