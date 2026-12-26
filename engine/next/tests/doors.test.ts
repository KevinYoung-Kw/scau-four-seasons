// SPDX-License-Identifier: MIT
import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import test,{after} from 'node:test'
import R from '@dimforge/rapier3d-compat'
import {fixture} from './fixture'
import {Ground,dist,local,off,type P} from '../src/ground'
import {Motor} from '../src/drive'
import {rig} from '../src/hardpoints'
import {Person} from '../src/sim'
import {Doors} from '../src/doors'
import type {Mount} from '../src/fleet/schema'

const campus=await fixture()
const g=new Ground(campus.data,[['pad',0,-.1,0,50,.2,50,0]],[])
g.world.step()
after(()=>{g.world.free();campus.world.free()})
const vehicle=(id:string):Mount=>JSON.parse(readFileSync('local/v15/rebind/fleet/'+id+'.json','utf8'))
function person(q:P,id=1){
  const a=new Person(id,q.x,q.z,0)
  a.place(q)
  return a
}
// Independent horizontal projection of an arbitrary point on the base GLB.
// u is the distance from the hinge down the panel, v the lateral offset.
function point(c:Motor,i:number,t:number,u:number,v=0,height=0){
  const [x,,z]=rig.doors[i].hinge
  const q=off({x,z},-Math.sign(x)*rig.limits.doorAngle*t,v,-u)
  return c.at(q.x,height,q.z)
}
test('Independent normalized openings, including both rear doors and the same-side fleet bench',()=>{
  const c=new Motor(0,0,0,0),d=new Doors(c)
  const exit=(i:number)=>{const [x,y,z]=rig.doors[i].exit;return c.at(x,y,z)}
  for(const i of [0,1,2,3]){
    assert.equal(d.angle(i),0)
    const p=person(exit(i))
    assert.equal(d.nearest(p),undefined)
    d.set(i,1.2)
    assert.equal(d.angle(i),1)
    assert.equal(d.nearest(p),i)
    assert.equal(d.nearest(person(exit(i^1))),undefined)
    assert.equal(d.nearest(person(c.at(5,0,5))),undefined)
    d.set(i,-.1)
    assert.equal(d.angle(i),0)
  }
  const truck=new Doors(new Motor(0,0,0,0,vehicle('hsparcel42')))
  truck.set(1,.76)
  assert.equal(truck.angle(2),.76)
  truck.set(2,.135)
  assert.equal(truck.angle(1),.135)
  assert.equal(truck.angle(0),0)
  const trike=new Doors(new Motor(0,0,0,0,vehicle('hsCanopyTrike')))
  trike.set(0,1)
  assert.equal(trike.angle(0),0)
  assert.equal(trike.nearest(person(c.at(...rig.doors[0].exit))),undefined)
})

test('An obstruction in the middle of the arc blocks both directions without moving people or the door',()=>{
  const c=new Motor(1,0,-2,.73),d=new Doors(c)
  for(const t of [0,1])assert.ok(d.clear(0,t,t,g,[]))
  const a=person(point(c,0,.5,1.07))
  const before=a.point()
  d.set(0,.23)
  assert.ok(d.clear(0,0,0,g,[a])&&d.clear(0,1,1,g,[a]))
  assert.ok(!d.clear(0,0,1,g,[a])&&!d.clear(0,1,0,g,[a]))
  assert.ok(d.clear(1,0,1,g,[a]))
  assert.ok(d.clear(0,0,1,g,[]))
  assert.deepEqual(a.point(),before)
  assert.equal(d.angle(0),.23)
  a.y=2.3
  assert.ok(d.clear(0,0,1,g,[a]))
  // A thin obstruction at window height cannot be detected by a single
  // horizontal ray at the handle's height.
  const q=point(c,0,.46,1.12,0,1.19)
  const post=g.world.createCollider(R.ColliderDesc.cuboid(.012,.041,.012).setTranslation(q.x,q.y,q.z))
  g.world.step()
  try{
    assert.ok(d.clear(0,0,0,g,[])&&d.clear(0,1,1,g,[]))
    assert.ok(!d.clear(0,0,1,g,[])&&!d.clear(0,1,0,g,[]))
    assert.ok(d.clear(1,0,1,g,[]))
  }finally{g.world.removeCollider(post,false);g.world.step()}
  assert.ok(d.clear(0,0,1,g,[]))
})

test('A walking person slides along each moving panel, can pass the tip and can walk through once closed',()=>{
  for(const yaw of [0,1.63])for(const i of [0,1,2,3]){
    const c=new Motor(2,0,-1,yaw),d=new Doors(c)
    const angle=yaw-(i%2?-1:1)*rig.limits.doorAngle
    const hinge=point(c,i,1,0)
    const sign=i%2?-1:1
    const a=person(point(c,i,1,.62,sign*.52),i%2)
    const step=(x:number,z:number)=>{
      const v=off({x:0,z:0},angle,x,z)
      a.vx=v.x;a.vz=v.z
      const before=a.point()
      g.slide(a,v.x/60,v.z/60,1.57,true)
      d.push(a,g)
      assert.ok(dist(a,before)<.052)
      return local(hinge,angle,a)
    }
    d.set(i,1)
    for(let n=0;n<20;n++)assert.ok(sign*step(-sign*1.5,0).x>.31)
    assert.ok(Math.abs(local({x:0,z:0},angle,{x:a.vx,z:a.vz}).x)<.01)
    for(let n=0;n<55;n++)step(0,-1.4)
    assert.ok(local(hinge,angle,a).z< -1.75)
    for(let n=0;n<28;n++)step(-sign*1.6,0)
    assert.ok(sign*local(hinge,angle,a).x<-.3)
    d.set(i,0)
    a.place(point(c,i,1,.62,sign*.52))
    for(let n=0;n<40;n++)step(-sign*1.5,0)
    assert.ok(sign*local(hinge,angle,a).x<-.35)
  }
})

test('The fleet uses the assigned hinge, including rear panel edges beyond the external handle',()=>{
  for(const id of ['cove','fastback','hatch','sedan','wagon','hsparcel42']){
    const m=vehicle(id),c=new Motor(-2,0,3,-1.24,m),d=new Doors(c)
    c.roll=.02;c.pitch=-.015
    for(const [i,seat] of m.seats.entries()){
      const door=m.doors[seat.door!]
      const [x,,z]=door.hinge
      const tip=off({x,z},door.angle,0,-.95)
      const a=person(c.at(tip.x,0,tip.z))
      assert.ok(d.clear(i,0,1,g,[]),id+' '+i)
      assert.equal(d.clear(i,0,1,g,[a]),false,id+' '+i)
      d.set(i,1)
      const nearest=d.nearest(a)
      assert.ok(nearest!==undefined&&m.seats[nearest].door===seat.door)
      c.x+=6
      assert.equal(d.nearest(a),undefined)
      assert.ok(d.clear(i,1,0,g,[a]))
      c.x-=6
      d.set(i,0)
    }
  }
})

test('The inside face cannot push a walker through the sill in the hinge corner',()=>{
  for(const yaw of [0,-1.83])for(const i of [0,1])for(const t of [.6,1]){
    const c=new Motor(2,0,1,yaw),d=new Doors(c),side=i?-1:1
    d.set(i,t)
    const a=person(c.at(side*1.23,0,-1.3)),v=off({x:0,z:0},yaw,0,.028)
    for(let j=0;j<90;j++){
      const before=a.point()
      g.slide(a,v.x,v.z,1.57,true)
      d.push(a,g)
      assert.ok(local(c,yaw,a).x*side>=1.222)
      assert.ok(dist(a,before)<.05)
    }
    const q=local(c,yaw,a)
    assert.ok(q.z>-.5&&q.z<.6)
  }
})
