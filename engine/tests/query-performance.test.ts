// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import R from '@dimforge/rapier3d-compat'
import {course} from '../scripts/qa/loose'
import type {Vec} from '../src/content/schema'
import {rot,xyz,yawQ} from '../src/kernel/math'
import {Physics,ready} from '../src/kernel/physics'

await ready()

test('queries / reject driver and chassis before overlap callbacks without hiding another attachment',t=>{
  const p=new Physics(course('crate'),[0,.01,0])
  t.after(()=>p.dispose())
  const pos:Vec=[0,.72,0],shape=new R.Cuboid(.4,.4,.4),ignore=['player','bike']
  const order:string[]=[]
  p.world.intersectionsWithShape(xyz(pos),rot(yawQ(0)),shape,c=>{order.push(p.id(c));return true})
  assert.deepEqual([...order].sort(),['bike','player'])
  assert.equal(p.blocked(pos,shape),order[0])
  let callbacks=0
  const broad=p.world.broadPhase,scan=broad.intersectionsWithShape.bind(broad)
  broad.intersectionsWithShape=(n,b,c,at,q,s,report,...filters)=>
    scan(n,b,c,at,q,s,handle=>{callbacks++;return report(handle)},...filters)
  assert.equal(p.blocked(pos,shape,ignore),null)
  assert.equal(callbacks,0)
  p.world.createCollider(R.ColliderDesc.ball(.12),p.object('player'))
  p.step(()=>{})
  assert.equal(p.blocked(pos,shape,ignore),'world')
  assert.ok(callbacks>0)
  assert.equal(p.blocked(pos,shape,[...ignore,'world']),null)
})

test('queries / a reserved chassis uses the latest pose and both rotated box extents',t=>{
  const p=new Physics(course('crate'),[4,.01,0])
  t.after(()=>p.dispose())
  const bike=p.object('bike'),shape=new R.Cuboid(.1,.1,.1),exact=shape.intersectsShape.bind(shape)
  let checks=0
  shape.intersectsShape=(...args)=>{checks++;return exact(...args)}
  p.watchChassis('bike')
  bike.setNextKinematicTranslation({x:20,y:1,z:0})
  assert.equal(p.blocked([0,.62,0],shape),null)
  assert.equal(checks,0)
  bike.setNextKinematicTranslation({x:8,y:1,z:0})
  bike.setNextKinematicRotation(rot(yawQ(Math.PI/2)))
  assert.equal(p.blocked([8.89,1,0],shape),'bike')
  assert.equal(p.blocked([8.91,1,0],shape),null)
  assert.equal(p.blocked([8.89,1,0],new R.Ball(.1)),'bike')
  shape.halfExtents.z=3
  assert.equal(p.blocked([11.7,1,0],shape,[],yawQ(Math.PI/2)),'bike')
  assert.equal(p.blocked([11.7,1,0],shape,['bike'],yawQ(Math.PI/2)),null)
})

test('queries / tyres ignore pinned cargo while shoes track relocated platforms and movable props',t=>{
  const p=new Physics(course('crate'),[4,.01,0])
  t.after(()=>p.dispose())
  const above:Vec=[0,1.23,0]
  assert.equal(p.platform(above),'bike')
  assert.equal(p.support(above,.1,1.4)?.id,'floor')
  p.reserve('load',true)
  p.warp('bike',[6,.62,0])
  const probe=(x:number,z:number,fixed=false)=>p.cast([x,2,z],[x,-.5,z],.05,[],fixed)?.id
  assert.equal(probe(0,0),'floor')
  assert.equal(probe(6,0),'bike')
  assert.equal(probe(6,0,true),'floor')
  p.step(()=>{})
  assert.equal(p.platform(above),undefined)
  assert.equal(p.platform([6,1.23,0]),'bike')
  assert.equal(p.footprint([0,.65,-10])?.id,'load')
  assert.equal(p.support([0,.65,-10],.1,.9)?.id,'floor')
  assert.equal(probe(0,-10),'load')
  assert.equal(probe(0,-10,true),'floor')
})
