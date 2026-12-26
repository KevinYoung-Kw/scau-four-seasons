// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import R from '@dimforge/rapier3d-compat'
import {ready} from '../src/kernel/physics'
import {PendingSurfaces} from '../src/kernel/stream'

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
