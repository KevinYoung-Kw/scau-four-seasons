// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {trafficFixture} from '../scripts/qa/traffic'
import {World} from '../src/kernel/world'
import {crush,driveEfficiency,rollingEfficiency,validDamage,peakDamage,damageLevel} from '../src/physics/vehicleDamage'
import {simulationDebt,yieldDriving} from '../src/app/pacing'
import {DT,HZ} from '../src/kernel/protocol'
import {replay} from '../src/kernel/replay'
import {compile} from '../src/content/compiler'
import {eventCatalog} from '../src/kernel/catalog'
import {Garage} from '../src/ui/garage'
import type {View} from '../src/view/scene'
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
    assert.equal(crush(a,v,[0,0,0],[NaN,0,-1],8),undefined)
    assert.equal(crush(a,v,[0,0,0],[0,0,-1],8,[NaN,0,-2]),undefined)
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
    v.damage=Array(12).fill(255)
    const saturated=v.damage
    assert.equal(front(50),undefined)
    assert.equal(v.damage,saturated)
    const at=(speed:number)=>rollingEfficiency({...v,speed})
    assert.equal(at(-3),1)
    assert.equal(at(.6),1)
    assert.ok(at(.7)>at(1.1)&&at(1.1)>at(1.6))
    assert.equal(at(3),driveEfficiency(v))
    assert.equal(w.state.vehicles.target.damage,undefined)
  }finally{w.dispose()}
})

test('crush / mod events identify each participant, occupied repair is separate from relocation and replays',()=>{
  const {w,def}=trafficFixture('sedan','hatch')
  try{
    const before=w.save()
    assert.ok(!Object.hasOwn(before.state.vehicles.driver,'damage'))
    for(let i=0;i<550&&!w.state.vehicles.target.damage;i++)w.step()
    const history=w.events.since().events
    const dented=history.filter(e=>e.type==='vehicle.damaged')
    assert.equal(dented.length,2)
    assert.deepEqual(w.physics.fleet.damaged,new Set(['driver','target']))
    for(const event of dented){
      const other=event.subject==='driver'?'target':'driver'
      const peak=peakDamage(w.state.vehicles[event.subject])
      assert.equal(event.target,other)
      assert.equal(event.origin,'physics')
      assert.equal(history.find(h=>h.id===event.cause)?.type,'vehicle.impact')
      assert.equal(event.data?.previous,0)
      assert.equal(event.data?.peak,peak)
      assert.equal(event.data?.face,event.subject==='driver'?'front':'rear')
      assert.equal(event.data?.level,damageLevel(peak))
      assert.ok(Number(event.data?.deltaV)>1.45)
    }
    w.run({type:'move',forward:0,right:0,brake:true},'player')
    w.advance(290)
    const garage=new Garage(w,{} as View)
    garage.open()
    assert.match(garage.html(),/维修与脱困/)
    const {driver,target}=structuredClone(w.state.vehicles)
    assert.ok(w.run({type:'repairRide',id:'target'}).some(e=>e.type==='command.rejected'))
    assert.deepEqual(w.state.vehicles.target.damage,target.damage)
    assert.ok(w.run({type:'recoverRide',id:'driver'}).some(e=>e.type==='vehicle.recovered'))
    assert.deepEqual(w.state.vehicles.driver.damage,driver.damage)
    const p=w.position('driver')
    const repair=w.run({type:'repairRide',id:'driver'},'agent').find(e=>e.type==='vehicle.repaired')
    assert.equal(repair?.origin,'agent')
    assert.equal(repair?.subject,'driver')
    assert.equal(repair?.target,'player')
    assert.deepEqual(repair?.data,{previous:peakDamage(driver)})
    assert.deepEqual(w.position('driver'),p)
    assert.equal(w.state.vehicles.driver.odometer,driver.odometer)
    assert.equal(w.state.vehicles.driver.damage,undefined)
    assert.deepEqual(w.state.vehicles.target.damage,target.damage)
    assert.doesNotMatch(garage.html(),/维修与脱困/)
    assert.deepEqual(w.physics.fleet.damaged,new Set(['target']))
    assert.ok(!w.run({type:'repairRide',id:'driver'}).some(e=>e.type==='vehicle.repaired'))
    assert.deepEqual(replay(def,w.recording).snapshot,w.save())
    w.load(JSON.parse(JSON.stringify(before)))
    assert.equal(w.state.vehicles.driver.damage,undefined)
    assert.equal(w.physics.fleet.damaged.size,0)
  }finally{w.dispose()}
})

test('crush / a separately authored rule can measure real impact and repair events without a renderer',()=>{
  const {w,def}=trafficFixture('sedan','hatch')
  w.dispose()
  const host={file:'host.json',data:{schema:1,id:'lane',title:'lane',map:'lane',spawn:def.spawn,entities:def.entities}}
  const addon=(face:string)=>({file:'panel.json',data:{
    schema:1,id:'panel',title:'panel',map:'lane',requires:['lane'],entities:[],rules:[
      {id:'panel.hit',on:{type:'vehicle.damaged',origin:'physics',subject:'driver',target:'target',
        where:{face,deltaV:{gte:1.45}}},do:[{op:'measure',field:'peak',key:'panel.worst',keep:'max'}]},
      {id:'panel.fix',on:{type:'vehicle.repaired',origin:'agent',subject:'driver'},
        do:[{op:'measure',field:'previous',key:'panel.cleared',keep:'last'}]}
    ]
  }})
  assert.throws(()=>compile([host,addon('roof')],'lane'),/invalid-event-value|vehicle.damaged.face/)
  const installed=compile([host,addon('front')],'lane')
  assert.deepEqual(eventCatalog(installed)['vehicle.damaged'].values?.level,['minor','moderate','heavy'])
  const run=new World(installed)
  try{
    run.advance(12);run.run({type:'use'},'player')
    run.advance(run.actor.transition!.duration+2)
    run.run({type:'move',forward:1,right:0},'player')
    for(let i=0;i<550&&!run.state.vehicles.driver.damage;i++)run.step()
    const peak=peakDamage(run.state.vehicles.driver)
    assert.ok(peak>0)
    run.run({type:'move',forward:0,right:0,brake:true},'player')
    run.advance(290)
    assert.equal(run.state.flags['panel.worst'],peak)
    const repair=run.run({type:'repairRide',id:'driver'},'agent').find(e=>e.type==='vehicle.repaired')
    assert.ok(repair)
    assert.ok(run.state.timers.some(job=>job.cause===repair.id&&job.sample===peak))
    run.load(JSON.parse(JSON.stringify(run.save())))
    run.step()
    assert.equal(run.state.flags['panel.cleared'],peak)
  }finally{run.dispose()}
})

test('pacing / fixed-step driving preserves short stalls and bounds stale controls after long stalls or exit',()=>{
  for(const fps of [20,30,60,90,120,144]){
    let acc=0,steps=0
    for(let frame=0;frame<fps*2;frame++){
      acc=simulationDebt(acc,1/fps,true)
      let ticks=0
      while(acc>=DT&&!yieldDriving(ticks,ticks)){acc-=DT;steps++;ticks++}
    }
    assert.ok(Math.abs(steps+acc/DT-2*HZ)<.001)
  }
  assert.equal(simulationDebt(0,.2,true),.2)
  assert.equal(simulationDebt(.26,10,true),.3)
  assert.equal(simulationDebt(.26,.01,false),DT+.01)
  assert.equal(yieldDriving(2,20),false)
  assert.equal(yieldDriving(3,14),true)
  assert.equal(yieldDriving(9,2),true)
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
    assert.deepEqual(copy.physics.fleet.damaged,new Set(['driver','target']))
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
