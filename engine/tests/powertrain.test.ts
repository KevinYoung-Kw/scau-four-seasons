// SPDX-License-Identifier: MIT
import {strict as assert} from 'node:assert'
import test from 'node:test'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {ready} from '../src/kernel/physics'
import {DT,rest,type Vehicle} from '../src/kernel/protocol'
import {World} from '../src/kernel/world'
import {shaft} from '../src/systems/powertrain'
import {ambience,cueFor} from '../src/systems/acoustics'
import {designs} from '../scripts/qa/vehicle-designs'

await ready()
const def=compile(loadSources('campus'),'campus')
const cabins=designs(def.entities).filter(e=>e.ride?.cabin)
assert(cabins.length)
test('An independent electric kit can share the old four-wheel envelope without clutch slip',()=>{
  const source=cabins[0].ride!,ratio=11
  const spec={...source,cabin:{...source.cabin!,electricReduction:ratio}}
  const v:Vehicle={speed:0,yaw:0,roll:0,pitch:0,support:1,lastBell:0,odometer:0,
    wheelTravel:0,frontTravel:0,side:-1,steer:0,steerRate:0}
  assert.deepEqual(shaft(spec,v,rest()),{gear:0,shift:0,load:0,rpm:0})
  assert.equal(shaft(spec,v,{...rest(),forward:-1}).gear,-1)
  v.speed=-spec.wheelRadius*Math.PI*2
  const out=shaft(spec,v,{...rest(),forward:-1})
  assert.equal(out.gear,-1)
  assert(Math.abs(out.rpm-ratio*60)<1e-6)
  assert(out.load>0)
  assert.equal(shaft(spec,v,{...rest(),brake:true}).load,0)
})
for(const ride of cabins){
  const s=ride.ride!,id=ride.id
  if(s.cabin?.electricReduction){
    const ratio=s.cabin.electricReduction
    test(id+' / a fixed rotor follows forward and reverse speed without idle, shifts or ghost load',()=>{
      const v:Vehicle={speed:0,yaw:0,roll:0,pitch:0,support:1,lastBell:0,odometer:0,
        wheelTravel:0,frontTravel:0,side:-1,steer:0,steerRate:0}
      for(let k=-80;k<=400;k++){
        v.speed=k*.05
        v.engine=shaft(s,v,{...rest(),forward:Math.sign(k)})
        assert(Math.abs(v.engine.rpm-Math.abs(v.speed)*ratio*30/Math.PI/s.wheelRadius)<1e-8)
        assert.equal(v.engine.gear,Math.sign(k))
        assert.equal(v.engine.shift,0)
        assert.equal(v.speed,k*.05)
      }
      v.speed=0
      for(let i=0;i<20;i++)v.engine=shaft(s,v,rest())
      assert.deepEqual(v.engine,{rpm:0,gear:0,load:0,shift:0})
    })
  }else test(id+' / idle, reverse, gear spacing, coast and a limiter that does not change distance',()=>{
    const v:Vehicle={speed:0,yaw:0,roll:0,pitch:0,support:1,lastBell:0,odometer:0,
      wheelTravel:0,frontTravel:0,side:-1,steer:0,steerRate:0}
    const tick=(speed:number,forward:number)=>{
      v.speed=speed
      const prev=v.engine
      v.engine=shaft(s,v,{...rest(),forward})
      assert(v.engine.rpm>600&&v.engine.rpm<=5160&&v.engine.load>=0&&v.engine.load<=1)
      assert(!prev||Math.abs(v.engine.rpm-prev.rpm)<=5160*DT+1e-6)
      assert(v.speed===speed&&!v.odometer)
      return v.engine
    }
    const idle=tick(0,0)
    assert.equal(idle.gear,0)
    assert.equal(tick(0,-1).gear,-1)
    for(let i=0;i<80;i++)assert.equal(tick(-2,-1).gear,-1)
    assert.equal(tick(0,0).gear,0)
    // Presentation shaft driven on a test stand, beyond in-game road speeds.
    for(const load of [0,.3,1]){
      const gears=new Set<number>()
      for(let k=1;k<550;k++){
        const changes=new Set<number>()
        for(let i=0;i<73;i++){
          const shaft=tick(k*.08,load)
          gears.add(shaft.gear)
          if(i>=23)changes.add(shaft.gear)
        }
        assert.equal(changes.size,1,'hunts at '+k*.08+' m/s')
      }
      assert.deepEqual([...gears],[1,2,3,4,5])
      for(let i=0;i<200;i++)tick(0,0)
      assert.deepEqual(v.engine,idle)
    }
  })
  test(id+' / interrupted and complete door cycles have one causal pair and distinct local and finder horns',()=>{
    const w=new World(def)
    try{
      w.advance(15)
      // Calling the scheduled bus does not teleport it beside the
      // listener. Test both horns and both door cycles at its actual depot.
      if(id==='fleet.zijing')w.run({type:'travel',id:'shuttle.taishan9'})
      else w.run({type:'summon',id})
      w.advance(15)
      const ping=w.run({type:'bell',id}).find(e=>e.type==='vehicle.bell')!
      assert.equal(ping.data?.remote,true)
      assert.equal(cueFor(w,ping)!.parts.length,20)
      for(const cancel of [true,false]){
        const start=w.run({type:'use'},'agent').find(e=>e.type==='transfer.started')!
        const events=[]
        const budget=w.actor.transition!.duration+1
        assert(budget<=540,'unexpectedly long transfer')
        for(let i=0;i<budget;i++){
          const facts=cancel&&i===39?w.run({type:'cancel'},'agent'):w.step()
          events.push(...facts)
          if(!w.actor.transition)break
        }
        const pair=events.filter(e=>e.type.startsWith('vehicle.door.'))
        assert.deepEqual(pair.map(e=>e.type),['vehicle.door.opening','vehicle.door.latched'])
        for(const e of pair){
          assert.equal(e.cause,start.id)
          assert.equal(e.origin,'physics')
          assert.equal(e.subject,id)
          assert.equal(e.target,'player')
          assert(cueFor(w,e)!.parts.length>=2)
        }
        assert.equal(w.actor.riding,cancel?null:id)
      }
      const beep=w.run({type:'bell'}).find(e=>e.type==='vehicle.bell')!
      assert.notEqual(beep.data?.remote,true)
      assert.equal(cueFor(w,beep)!.parts.length,10)
      const start=w.run({type:'move',forward:1,right:0}).find(e=>e.type==='vehicle.shifted')!
      assert.equal(start.data?.from,0)
      assert.equal(start.data?.gear,1)
      w.advance(55)
      const saved=structuredClone(w.save())
      const audio=ambience(w).rolling!.shaft!
      assert.equal(!!audio.electric,!!s.cabin?.electricReduction)
      assert.equal(audio.rpm,saved.state.vehicles[id].engine!.rpm)
      if(s.cabin?.electricReduction)for(const patch of [{gear:2},{rpm:-.01},{shift:.07}]){
        const bad=structuredClone(saved)
        Object.assign(bad.state.vehicles[id].engine!,patch)
        assert.throws(()=>w.load(bad),/invalid-vehicle/)
      }
      const next=()=>{w.advance(21);return structuredClone(w.state.vehicles[id].engine)}
      const before=next()
      w.load(saved)
      assert.deepEqual(next(),before)
      const data=structuredClone(saved)
      data.state.vehicles[id].engine!.gear=1.25
      assert.throws(()=>w.load(data),/invalid-vehicle/)
    }finally{w.dispose()}
  })
}
