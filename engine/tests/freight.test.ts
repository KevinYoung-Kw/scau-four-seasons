// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import type {Entity,Pack,Vec} from '../src/content/schema'
import {gateTicks} from '../src/kernel/vehicleShell'
import {ready} from '../src/kernel/physics'
import {World} from '../src/kernel/world'
import {delta,dist,plane} from '../src/kernel/math'
import {vehicleBody} from '../src/systems/riding'
import {rotateBy} from '../src/systems/handPose'

await ready()
const campus=compile(loadSources('campus'),'campus')
const truck='truck',id='box'
function bag(key:string,p:Vec){
  const box=structuredClone(campus.entities.find(e=>e.id==='errand.supper')!)
  box.p=p;box.yaw=0;delete box.view;box.id=key
  return box
}
function street(key:string,at:Vec,item:Vec,extra:Entity[]=[]){
  const e=structuredClone(campus.entities.find(e=>e.ride&&e.view?.asset===key)!),s=e.ride!
  delete e.view;delete e.tags;delete s.parkPitch;delete s.access
  e.yaw=0;e.id=truck;e.p=vehicleBody([0,.003,0],s,0,0);s.parking=['park'];s.noRide=[]
  const data:Pack={schema:1,id:'test',title:'test',map:'test',spawn:'start',entities:[
    {id:'floor',name:'floor',p:[0,-.1,0],body:{mode:'fixed',shape:'box',size:[160,.2,160]}},
    {id:'start',name:'start',p:at,anchor:{target:[0,1.6,at[2]]}},
    {id:'park',name:'park',p:[4,0,-6],anchor:{target:[0,1,0]}},e,bag(id,item),...extra]}
  return new World(compile([{file:'test',data}],'test'),true)
}
function pickup(side:number,z:number,key='f76Orchard',extra:Entity[]=[]){
  const x=side*(key==='f76Orchard'||key==='hsCanopyTrike'?1.05:.77)
  const w=street(key,[x,.014,z],[x+side*.59,.1,z],extra)
  w.advance(30)
  w.run({type:'look',yaw:-side*Math.PI/2,pitch:-.45})
  w.run({type:'grab',id});w.advance(94)
  w.run({type:'look',yaw:side*Math.PI/2,pitch:-.15});w.advance(75)
  assert.equal(w.actor.held,id)
  return w
}
const cargoTrikes=['f76Orchard','hsCanopyTrike']
for(const asset of cargoTrikes)test(asset+' / repair keeps the occupied vehicle and loose freight in place',()=>{
  const w=pickup(-1,asset==='hsCanopyTrike'?-.34:-.52,asset)
  try{
    w.run({type:'ride',id:truck});w.advance(420)
    assert.equal(w.actor.riding,truck)
    assert.deepEqual(w.basketContents(truck),[id])
    const parked=w.save()
    parked.state.vehicles[truck].damage=[70,145,70,0,0,0,0,0,0,0,0,0]
    w.load(parked)
    const at=w.position(truck),freight=w.position(id)
    const events=w.run({type:'repairRide',id:truck},'player')
    assert.ok(events.some(e=>e.type==='vehicle.repaired'&&e.data?.previous===145))
    assert.ok(!events.some(e=>e.type==='vehicle.recovered'||e.type==='basket.left'))
    assert.equal(w.state.vehicles[truck].damage,undefined)
    assert.equal(w.actor.riding,truck)
    assert.ok(dist(at,w.position(truck))<.001)
    assert.ok(dist(freight,w.position(id))<.01)
    assert.ok(w.physics.object(id).isDynamic())
    assert.deepEqual(w.basketContents(truck),[id])
  }finally{w.dispose()}
})
for(const asset of cargoTrikes)test(asset+' carries supper from either side of the saddle, then boards and drives',()=>{
  for(const side of [-1,1]){
    const w=pickup(side,asset==='hsCanopyTrike'?-.34:-.52,asset)
    try{
      const facts:string[]=[]
      w.events.subscribe(batch=>facts.push(...batch.map(e=>e.type)))
      assert.equal(w.loadingFocus()?.board,true)
      w.run(side>0?{type:'use'}:{type:'ride',id:truck})
      assert.equal(w.actor.loading?.item,id)
      w.advance(420)
      assert.equal(w.actor.riding,truck)
      assert.deepEqual(w.basketContents(truck),[id])
      assert.ok(facts.indexOf('basket.entered')>facts.indexOf('grip.released'))
      assert.ok(!facts.some(t=>t==='command.rejected'||t==='cargo.interrupted'||t==='transfer.blocked'))
      const start=w.position(id)
      w.run({type:'move',forward:1,right:.12});w.advance(390)
      assert.ok(plane(w.position(id),start)>16)
      w.run({type:'move',forward:0,right:0,brake:true});w.advance(135)
      assert.deepEqual(w.basketContents(truck),[id])
      assert.ok(w.physics.object(id).isDynamic())
      w.run({type:'dismount'});w.advance(190)
      assert.equal(w.actor.riding,null)
      assert.deepEqual(w.basketContents(truck),[id])
    }finally{w.dispose()}
  }
})
for(const asset of cargoTrikes)test(asset+' releases the same load only through an open tailgate',()=>{
  const w=street(asset,[0,.01,2.61],[0,.71,asset==='hsCanopyTrike'?.78:1.01])
  try{
    w.run({type:'look',yaw:0,pitch:-.39});w.advance(65)
    assert.equal(w.panelFocus()?.id,truck)
    const closed=w.save(),kick=()=>{
      w.physics.object(id).setLinvel({x:0,y:0,z:3.95},true)
      w.advance(81)
    }
    kick()
    assert.deepEqual(w.basketContents(truck),[id])
    w.load(closed)
    w.run({type:'panel',id:truck,open:true});w.advance(52)
    assert.equal(w.state.vehicles[truck].tail?.step,gateTicks)
    const open=w.save()
    w.load(closed);w.load(open)
    assert.equal(w.panelFocus()?.open,false)
    kick()
    assert.equal(w.basketContents(truck).length,0)
    assert.ok(w.position(id)[2]>1.65&&w.position(id)[1]<.43,JSON.stringify(w.position(id)))
    w.load(open)
    w.run({type:'panel',id:truck,open:false});w.advance(52)
    assert.equal(w.state.vehicles[truck].tail,undefined)
    kick()
    assert.deepEqual(w.basketContents(truck),[id])
  }finally{w.dispose()}
})
test('the tailgate pauses at the player and resumes after they take a step back',()=>{
  const w=street('f76Orchard',[0,.01,1.85],[0,.72,.7])
  try{
    w.run({type:'look',yaw:0,pitch:-.54});w.advance(15)
    w.run({type:'panel',id:truck,open:true});w.advance(62)
    const tail=w.state.vehicles[truck].tail!
    assert.equal(tail?.blocked,'player')
    assert.ok(tail.step>0&&tail.step<gateTicks)
    w.run({type:'move',forward:-1,right:0});w.advance(82)
    assert.equal(tail.blocked,undefined)
    assert.equal(tail.step,gateTicks)
  }finally{w.dispose()}
})
test('the back rail is for loading only, a second parcel has its own space and can be picked up',()=>{
  const w=pickup(1,1.23,'f76Orchard',[bag('first',[0,.71,.7])])
  try{
    assert.equal(w.loadingFocus()?.board,false)
    w.run({type:'use'});w.advance(255)
    assert.equal(w.actor.riding,null)
    assert.deepEqual(w.basketContents(truck).sort(),[id,'first'])
    assert.ok(dist(w.position('first'),w.position(id))>.27)
    w.run({type:'look',yaw:Math.PI/2,pitch:-.58})
    assert.equal(w.basketFocus()?.id,id)
    w.run({type:'grab',id});w.advance(95)
    assert.equal(w.actor.held,id)
    assert.deepEqual(w.basketContents(truck),['first'])
    w.run({type:'look',yaw:-Math.PI/2,pitch:0});w.advance(110)
    assert.ok(w.position(id)[0]>1.2)
  }finally{w.dispose()}
})
test('interrupted lift keeps the item in hand, saved lift can resume without duplication',()=>{
  const w=pickup(-1,-.32)
  try{
    w.run({type:'load',id:truck})
    const data=w.save()
    assert.equal(w.actor.loading?.board,false)
    w.run({type:'cancel'});w.advance(20)
    assert.equal(w.actor.loading,undefined);assert.equal(w.actor.held,id)
    w.load(data);w.advance(310)
    assert.equal(w.actor.held,null);assert.equal(w.actor.riding,null)
    assert.deepEqual(w.basketContents(truck),[id])
  }finally{w.dispose()}
})
test('a wall blocks a hand-off even if the vehicle is within arm’s reach',()=>{
  const w=pickup(1,-.46,'f76Orchard',[{id:'wall',name:'wall',p:[.65,1,0],body:{mode:'fixed',shape:'box',size:[.035,2.2,4]}}])
  try{
    assert.equal(w.loadingFocus(),undefined)
    assert.ok(w.run({type:'load',id:truck},'agent').some(e=>e.type==='command.rejected'))
    assert.equal(w.actor.held,id)
    assert.equal(typeof w.boarding(truck),'string')
    assert.ok(w.run({type:'use'}).some(e=>e.type==='command.rejected'&&e.data?.reason==='load-obstructed'))
    assert.equal(w.actor.held,id)
  }finally{w.dispose()}
})
test('ordinary riding with a parcel works with fork mounted baskets too',()=>{
  for(const asset of ['blue','cycle']){
    const w=pickup(1,0,asset)
    try{
      w.run({type:'use'});w.advance(480)
      assert.equal(w.actor.riding,truck)
      assert.deepEqual(w.basketContents(truck),[id])
    }finally{w.dispose()}
  }
})
test('luggage on the roof does not close the door, and the bonnet leads to the roof',()=>{
  for(const key of ['so7','cove','wagon','fastback','hatch','sedan']){
    const w=street(key,[-1.5,.014,-.5],[0,2.1,.26])
    try{
      w.advance(150)
      assert.ok(w.position(id)[1]>1.3,key)
      assert.notEqual(typeof w.boarding(truck),'string',key)
      w.run({type:'debug.pose',p:[.52,.016,-3.18],yaw:Math.PI},'debug');w.advance(3)
      for(const min of [.76,1.21]){
        w.run({type:'jump'});w.run({type:'move',forward:1,right:0});w.advance(min<1?105:57)
        w.run({type:'move',forward:0,right:0});w.advance(70)
        assert.equal(w.physics.platform(w.actor.p),truck,key+' '+w.actor.p)
        assert.ok(w.actor.p[1]>min,key+' '+w.actor.p)
      }
    }finally{w.dispose()}
  }
})
test('a standing player rides the actual chassis and keeps momentum when jumping off',()=>{
  for(const key of ['f76Orchard','hatch','so7']){
    const w=street(key,[4,.016,0],[5,.25,5])
    try{
      const p=w.physics,a=w.actor,v=w.state.vehicles[truck],bed=key==='f76Orchard'
      w.run({type:'debug.pose',p:[0,bed?.66:1.72,bed?.7:.24],yaw:0},'debug');w.advance(60)
      const local=()=>{
        const [x,y,z,t]=p.q(truck)
        return rotateBy(delta(a.p,p.p(truck)),[-x,-y,-z,t])
      }
      const start=local()
      v.speed=4.8;v.coast={cause:1};v.steer=.33
      w.advance(100)
      assert.ok(v.odometer>4.9&&a.grounded)
      assert.ok(dist(start,local())<.02)
      w.run({type:'jump'})
      assert.ok(a.v[1]>4.3&&a.v[2]<-4)
    }finally{w.dispose()}
  }
})
