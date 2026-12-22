// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {trafficFixture} from '../scripts/qa/traffic'
import {World} from '../src/kernel/world'
import {crush,driveEfficiency,validDamage} from '../src/systems/vehicleDamage'
import {vehicleDirectory} from '../src/systems/vehicleDirectory'
import {damageBinding,parkedDamage} from '../src/view/vehicle/damage'

test('crush / local face, offsets, accumulation, finite stroke and undamaged neighbours',()=>{
  const {w,a}=trafficFixture('sedan','sedan')
  try{
    const v=w.state.vehicles.driver
    const front=(dv:number)=>crush(a,v,[0,0,0],[0,0,-1],dv,[.82,0,-2])
    for(const dv of [-5,0,1.45,NaN,Infinity])front(dv)
    assert.equal(driveEfficiency(v),1)
    assert.equal(v.damage,undefined)
    front(8)
    const original=v.damage!
    assert.ok(validDamage(original)&&original[2]>original[1]&&original[1]>original[0])
    assert.ok(original.slice(3).every(n=>n===0))
    front(8)
    assert.ok(v.damage![2]>original[2])
    v.yaw=Math.PI/2
    crush(a,v,[0,0,0],[1,0,0],10)
    crush(a,v,[0,0,0],[0,0,1],10)
    crush(a,v,[0,0,0],[0,0,-1],10)
    assert.ok(v.damage!.every(n=>n>0))
    for(let i=0;i<50;i++)front(80)
    assert.ok(validDamage(v.damage))
    assert.ok(driveEfficiency(v)>.49&&driveEfficiency(v)<1)
    assert.equal(w.state.vehicles.target.damage,undefined)
  }finally{w.dispose()}
})

test('crush / both cars retain independent deformation through braking, reverse and restore',()=>{
  const {w,def}=trafficFixture('sedan','hatch')
  const copy=new World(def)
  try{
    const base=w.save()
    for(let i=0;i<550&&!w.state.vehicles.target.damage;i++)w.step()
    const save=w.save(),{driver,target}=save.state.vehicles
    assert.ok(driver.damage?.[1]&&target.damage?.[4])
    assert.equal(driver.damage[4]+target.damage[1],0)
    const row=vehicleDirectory(w)().items.find(v=>v.id==='target')!
    assert.deepEqual(row.damage,target.damage)
    row.damage![4]=0
    assert.deepEqual(w.state.vehicles.target.damage,target.damage)
    copy.load(JSON.parse(JSON.stringify(save)))
    copy.run({type:'move',forward:0,right:0,brake:true},'player')
    copy.advance(290)
    copy.run({type:'move',forward:-1,right:0},'player')
    copy.advance(90)
    assert.ok(copy.state.vehicles.driver.speed<-.3)
    assert.deepEqual(copy.state.vehicles.driver.damage,driver.damage)
    assert.deepEqual(copy.state.vehicles.target.damage,target.damage)
    for(const bad of [[],[1],null,Array(12).fill(256),Array(12).fill(-1),Array(12).fill(1.75),Array(12)]){
      const data=structuredClone(save)
      Object.assign(data.state.vehicles.target,{damage:bad})
      assert.throws(()=>w.load(data),/invalid-vehicle-damage/)
      assert.deepEqual(w.save(),save)
    }
    copy.load(base)
    assert.equal(copy.state.vehicles.driver.damage,undefined)
  }finally{w.dispose();copy.dispose()}
})

test('crush / parked, pinned, bike and coach contacts use the same impulse path',()=>{
  for(const [first,second] of [['sedan','hatch'],['blue','blue'],['coach','sedan']]){
    const {w}=trafficFixture(first,second,0,0,true)
    try{
      for(let i=0;i<600&&!w.state.vehicles.driver.damage;i++)w.step()
      assert.ok(w.state.vehicles.driver.damage?.[1],first)
      assert.ok(w.state.vehicles.target.damage?.[4],second)
    }finally{w.dispose()}
  }
})

test('crush / a reused presentation clears uniforms, templates, riders and parking instances stay separate',()=>{
  const {w,a}=trafficFixture('sedan','sedan')
  const root=new T.Group(),source=new T.MeshStandardMaterial()
  const model=new T.Mesh(new T.BoxGeometry(),source),rider=new T.Mesh(model.geometry,source)
  root.add(model)
  try{
    const update=damageBinding(root,a,()=>root.add(rider))
    const s={uniforms:{} as Record<string,{value:T.Vector3}>,vertexShader:'#include <project_vertex>',fragmentShader:'#include <color_fragment>'}
    model.material.onBeforeCompile(s as unknown as Parameters<T.Material['onBeforeCompile']>[0],{} as T.WebGLRenderer)
    assert.match(s.vertexShader,/wsBand/)
    assert.notEqual(model.material,source)
    assert.equal(rider.material,source)
    const {driver,target}=w.state.vehicles
    crush(a,driver,[0,0,0],[0,0,-1],8)
    update(driver)
    assert.ok(s.uniforms.wsFront.value.y>0)
    update(target)
    assert.equal(s.uniforms.wsFront.value.length(),0)
    const far=new T.Mesh(new T.BoxGeometry(),source)
    const {buffers}=parkedDamage(a,far,2)
    assert.equal(buffers.length,4)
    buffers[0].setXYZ(0,1,.7,.2)
    assert.equal(buffers[0].getX(0),1)
    assert.equal(buffers[0].getX(1),0)
    assert.equal(model.geometry.getAttribute('wsFront'),undefined)
  }finally{w.dispose()}
})
