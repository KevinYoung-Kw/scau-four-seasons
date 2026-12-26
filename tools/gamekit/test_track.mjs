// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import {tyreDepth,wheelShapes} from '../../engine/src/physics/track/contact.mjs'
import {groundSupport} from '../../engine/src/physics/track/wing.mjs'
import {Vehicle,dt,crashStart,impacts,testCourse} from '../../engine/src/physics/track/vehicle.mjs'

import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {useTruss} from '../../engine/src/physics/track/truss.mjs'

// Run this same regression suite, with identical inputs and tolerances,
// against the optional installed solver on demand.
if(process.env.WUSHAN_TEST_SOLVER==='truss'){
  const binary=join(process.env.WUSHAN_TEST_TRACK,'space.wasm')
  useTruss(new WebAssembly.Module(readFileSync(binary)))
}

function advance(v,time,controls) {
  for(let i=0;i<Math.round(time/dt);i++) v.step(controls)
}
for (const model of ['formula','su7']) {
  test(model+' static equilibrium, acceleration and load transfer',()=>{
    const v=new Vehicle(model,-16)
    advance(v,1)
    assert.equal(v.speed,0)
    assert.ok(Math.abs(v.wheels.reduce((sum,w)=>sum+w.load,0)-v.p.mass*9.81)<1e-6)
    advance(v,1.5,{drive:1})
    assert.ok(v.v>4 && v.pitch>0 && v.wheels[2].load>v.wheels[2].rest)
    advance(v,.26,{brake:1})
    assert.ok(v.pitch<0 && v.wheels[0].load>v.wheels[0].rest)
  })
  test(model+' asymmetric kerb, rebound and settling',()=>{
    const v=new Vehicle(model)
    v.setSpeed(12)
    let delta=0
    while (v.s<14 && v.steps<720) {
      v.step()
      delta=Math.max(delta,v.wheels[0].travel-v.wheels[1].travel)
    }
    assert.ok(delta>.009)
    advance(v,5)
    assert.ok(Math.abs(v.roll)<.001 && Math.abs(v.pitch)<.003)
  })
  test(model+' steering loads the outside tyres and respects combined grip',()=>{
    const v=new Vehicle(model,-20,47)
    v.setSpeed(20)
    advance(v,.55,{steer:.62})
    const [fl,fr,rl,rr]=v.wheels
    assert.ok(v.rate>0 && v.roll>0 && fl.load+rl.load>fr.load+rr.load)
    assert.ok(fr.steer>fl.steer)
    for(let i=0;i<240;i++){
      v.step({steer:.96,brake:.8})
      assert.ok(v.wheels.every(w=>w.use<=1.00001 && w.load>=0))
    }
  })
  test(model+' wet stopping distance exceeds dry from the same initial speed',()=>{
    function stop(wet) {
      const v=new Vehicle(model,-17.5)
      v.wet=wet
      v.setSpeed(80/3.6)
      const start=v.s
      advance(v,5,{brake:1})
      assert.ok(v.speed<.02)
      return v.s-start
    }
    const dry=stop(false),wet=stop(true)
    assert.ok(dry>8 && wet>dry*1.25 && wet<60)
  })
  test(model+' offset barrier causes persistent crush, yaw and reversible motion',()=>{
    const v=new Vehicle(model,15.42,74)
    v.setSpeed(23)
    advance(v,.7)
    assert.equal(v.damage,0)
    advance(v,.6)
    advance(v,1,{brake:1})
    assert.ok(v.s<93 && v.speed<.1 && v.damage>.2 && v.yaw>.04)
    assert.ok(v.wheels[1].wear>v.wheels[0].wear)
    if(model==='formula')assert.deepEqual(Object.keys(v.breaks),['1'])
    const {damage,s}=v
    advance(v,1.5,{drive:-1})
    assert.ok(v.s<s-1 && v.v<0)
    assert.equal(v.damage,damage)
  })
}

// Run the same coast-in and delayed braking as the browser demonstration.
function impact(model,kmh,x=15.42) {
  const car=new Vehicle(model,x,74)
  car.setSpeed(kmh/3.6)
  let contact=-1, lastWork=0, maxVelocity=0
  for(let i=0;i<2800;i++){
    car.step({brake:+(contact>=0&&i-contact>158)})
    if(contact<0&&car.peakImpact>.2)contact=i
    assert.ok(Number.isFinite(car.speed)&&car.work>=lastWork)
    lastWork=car.work
    if(car.steps<=contact+55){
      for(const node of car.structure.zones[0].nodes)maxVelocity=Math.max(maxVelocity,Math.abs(node.v))
    }
    if(contact>=0&&i>contact+1030)break
  }
  assert.ok(contact>0&&maxVelocity<kmh/3.6+6)
  assert.ok(car.work<.5*car.p.mass*(kmh/3.6)**2)
  assert.ok(car.speed<.1&&car.s<94)
  return car
}

for(const model of ['formula','su7']){
  test(model+' elastic contact unloads without damage',()=>{
    const v=new Vehicle(model,22,94-(model==='formula'?2.8:2.438)-.08)
    v.setSpeed(.45)
    let peak=0
    for(let i=0;i<420;i++){
      v.step()
      peak=Math.max(peak,v.rails[4].bend)
    }
    assert.ok(peak>.003&&Math.abs(v.rails[4].bend)<.0001)
    assert.equal(v.structure.yielded,0)
    assert.equal(v.work,0)
    assert.equal(v.damage,0)
  })
  test(model+' speed sweep increases plastic work and crush, finite edge stays stable',()=>{
    let prev
    for(const speed of [15,45,80,110]){
      const v=impact(model,speed)
      if(prev){
        assert.ok(v.damage>prev.damage&&v.work>prev.work)
        assert.ok(v.structure.broken>=prev.structure.broken)
      }else {
        assert.equal(v.structure.broken,0)
        assert.ok(v.wheels.every(w=>w.pressure===1))
      }
      prev=v
    }
    assert.ok(prev.structure.broken>0&&prev.structure.yielded>0)
  })
  test(model+' centred impact preserves symmetry, mirrored offsets reverse yaw and puncture side',()=>{
    const straight=impact(model,80,22)
    assert.ok(Math.abs(straight.yaw)<1e-6)
    assert.ok(Math.abs(straight.wheels[0].wear-straight.wheels[1].wear)<1e-6)
    const right=impact(model,80), left=impact(model,80,28.58)
    assert.ok(right.yaw>.1&&left.yaw<-.1&&Math.abs(left.yaw+right.yaw)<.015)
    assert.ok(Math.abs(right.damage-left.damage)<.01)
    for(const [v,i] of [[left,0],[right,1]]){
      const w=v.wheels[i]
      assert.ok(w.pressure<.9&&w.radiusNow<w.radius&&w.setback>.04)
      assert.equal(v.wheels[i^1].pressure,1)
      const pressure=w.pressure,work=v.work
      // Isolate the original block. The left-hand case can reverse
      // far enough to hit the OUTER rail at x=36 before 1.5 seconds.
      const block={...testCourse,walls:testCourse.walls.filter(w=>w.solid)}
      const x=v.x,s=v.s
      for(let j=0;j<Math.round(1.5/dt);j++)v.step({drive:-1},block)
      assert.ok(Math.hypot(x-v.x,s-v.s)>2)
      assert.ok(w.pressure<=pressure&&v.v<0)
      assert.equal(v.work,work)
      if(model==='formula'){
        const part=v.breaks[i?1:-1]
        assert.ok(part.rest&&part.y>.1&&part.s<94)
      }
    }
  })
  test(model+' side and rear impacts load independent crush zones',()=>{
    for(const side of [true,false]){
      const v=side?new Vehicle(model,31,50):new Vehicle(model,0,-33)
      if(side)v.u=14
      else v.setSpeed(-13)
      advance(v,.64)
      advance(v,2,{brake:1})
      assert.ok(v.damage>.05&&v.speed<.1&&v.s>-38&&v.x<36)
      const active=v.structure.zones.map(z=>z.rails.some(q=>q.plastic>0))
      assert.deepEqual(active,[false,side,!side,false])
      assert.equal(v.noseLoss,0)
    }
  })
}

test('SU7 high speed offset impact folds the hub behind the wall contact plane',()=>{
  const v=new Vehicle('su7',15.42,74)
  v.setSpeed(110/3.6)
  const w=v.wheels[1]
  let maxS=-Infinity
  for(let i=0;i<450;i++){
    v.step()
    const [x,s]=v.point(w.x,w.f+v.cg-w.setback)
    if(x<15)continue
    const axis=Math.sin(v.yaw+w.steer)*Math.cos(w.camber)
    const extent=w.radius*Math.sqrt(1-axis**2)+.137*Math.abs(axis)
    maxS=Math.max(maxS,s+extent)
  }
  assert.ok(w.mount>.07&&maxS>93.98&&maxS<=94.001)
})

function trial(model,mode,kmh,wet=false) {
  const index=impacts.findIndex(row=>row[0]===mode)
  const v=crashStart(model,index,kmh)
  v.wet=wet
  let hit=-1
  for(let i=0;i<2700;i++){
    v.step({brake:+(hit!==-1&&i-hit>158)})
    if(v.peakImpact>.2&&hit===-1)hit=i
    if(i>hit+805&&hit!==-1)break
  }
  assert.ok(hit>0&&hit<2100)
  assert.ok(v.structure.frame.nodes.every(n=>Number.isFinite(n.dx+n.dy+n.ds)))
  assert.ok(v.work<=.5*v.p.mass*(kmh/3.6)**2)
  return v
}
for(const model of ['formula','su7']){
  test(model+' local truss loading reaches all three axes and propagates beyond the loaded station',()=>{
    const car=new Vehicle(model)
    const frame=car.structure.frame
    frame.load(.48,.4,frame.half,5000,9000,-24000)
    for(let i=0;i<6;i++)frame.step(dt)
    for(const key of ['dx','dy','ds'])assert.ok(frame.stations[5].some(n=>Math.abs(n[key])>1e-6))
    assert.equal(frame.yielded,0)
    for(let i=0;i<1200;i++)frame.step(dt)
    assert.ok(frame.flex<.0001)
  })
  test(model+' oblique impact disconnects only the struck tie rod, frame retains set on reverse',()=>{
    const v=trial(model,'angle',110)
    const frame=v.structure.frame
    assert.ok(frame.peak>.08&&frame.flex>.014&&frame.yielded>0&&frame.work>0)
    assert.deepEqual(v.wheels.map(w=>w.broken),[true,false,false,false])
    const before=v.point(0,0)
    advance(v,1.1,{drive:-1,steer:.72})
    const after=v.point(0,0)
    assert.ok(v.v<-.6&&Math.hypot(after[0]-before[0],after[1]-before[1])>.5)
    assert.ok(Math.abs(v.wheels[0].alignment)>.08)
    assert.ok(frame.flex>.01)
  })
  test(model+' narrow side contact remains reachable on both surfaces, without plastic damage at rest',()=>{
    for(const wet of [false,true]){
      const slow=trial(model,'side',15,wet)
      const fast=trial(model,'side',80,wet)
      assert.ok(fast.damage>slow.damage&&fast.structure.frame.work>slow.structure.frame.work)
      assert.ok(fast.structure.frame.peak>.075&&fast.structure.frame.flex>.015)
      assert.ok(fast.s>91&&fast.s<98&&fast.x<15)
      assert.ok(fast.marks.length>0&&fast.marks.length<=1200)
    }
    const reset=crashStart(model,4,0)
    advance(reset,1)
    assert.equal(reset.structure.frame.peak,0)
    assert.equal(reset.marks.length,0)
    assert.ok(reset.wheels.every(w=>!w.broken))
  })
  test(model+' repeated simulation from the same initial conditions is deterministic',()=>{
    const a=trial(model,'angle',80)
    const b=trial(model,'angle',80)
    for(const key of ['damage','work','x','s','yaw','rate'])assert.equal(a[key],b[key])
    assert.deepEqual(a.structure.frame.nodes,b.structure.frame.nodes)
    assert.deepEqual(a.wheels,b.wheels)
  })
}

for(const [lane,tip] of [[0,1],[1,0],[2,-1],[3,-1]]){
  test('F1 '+impacts[lane][0]+' loses its mainplane and leaves it on the road when reversing',()=>{
    const v=crashStart('formula',lane,80)
    let contact,detached=false
    for(let tick=0;tick<1450;tick++){
      v.step({brake:+(tick>contact+158)})
      if(contact==null&&v.peakImpact>.2)contact=tick
      const {mounts,drop}=v.wing
      assert.equal(!!drop,!mounts[-1]&&!mounts[1])
      if(detached)assert.ok(drop)
      if(drop){
        detached=true
        assert.ok(Number.isFinite(drop.y)&&drop.y>0)
      }
    }
    const {events,drop}=v.wing
    assert.ok(drop?.grounded&&drop.rest&&Math.abs(drop.y-groundSupport(drop,v.breaks))<1e-6)
    assert.equal(events.filter(e=>!e.side).length,1)
    if(tip)assert.deepEqual(Object.keys(v.breaks),[String(tip)])
    else assert.deepEqual(Object.keys(v.breaks).sort(),['-1','1'])
    const before={...drop},{s,x,yaw}=v
    const patch=v.foil.spans.filter(g=>g.hit===drop)
      .flatMap(g=>g.nodes.map(({x,y,z})=>({x,y,z})))
    // A stationary tyre can be the third support of a tilted panel.
    // Check the exact solver skin before the car pulls that support away.
    const braced=before.brace&&wheelShapes(v,true).some(w=>
      patch.some(n=>tyreDepth(w,n.x,n.y,n.z,.009,{})>0))
    if(before.brace)assert.ok(braced)
    let rolledOver=false
    for(let tick=0;tick<Math.round(1.25/dt);tick++){
      v.step({drive:-1})
      // Sample the previously stationary part independently. A wheel
      // can run back over it after a quarter turn at the barrier.
      if(!rolledOver)rolledOver=wheelShapes(v,true).some(w=>
        patch.some(n=>tyreDepth(w,n.x,n.y,n.z,.001,{})>.002))
      if(!rolledOver&&!braced)assert.deepEqual(drop,before)
    }
    // Yaw can exceed 70 degrees after the cone separates. Test travel
    // along the post-impact heading, not just the track's north axis.
    const reverse=(s-v.s)*Math.cos(yaw)+(x-v.x)*Math.sin(yaw)
    assert.ok(reverse>2&&v.v<0)
    const slide=Math.hypot(drop.x-before.x,drop.s-before.s)
    if(rolledOver||braced){
      // A second, measured tyre contact can wake a resting part. Once
      // that support is gone the part must stop independently again.
      assert.ok(slide<.85&&slide<reverse*.4)
      advance(v,.95,{brake:1})
      assert.ok(drop.grounded&&drop.rest)
      const end={...drop}
      advance(v,.25,{brake:1})
      assert.deepEqual(drop,end)
    }else{
      assert.ok(slide<.05)
      assert.ok(drop.grounded&&drop.rest)
    }
    for(const part of Object.values(v.breaks))assert.ok(part.grounded&&part.rest)
  })
}
test('F1 intact pylons support a light hit and an isolated endplate failure',()=>{
  const light=impact('formula',15)
  assert.equal(light.wing.events.length,0)
  const corner=crashStart('formula',3,45)
  advance(corner,2)
  assert.ok(corner.breaks[-1]&&!corner.breaks[1])
  assert.ok(corner.wing.mounts[1]&&corner.wing.mounts[-1])
  assert.equal(corner.wing.drop,null)
})
test('F1 fast angled contact never releases a wing through the impact plane',()=>{
  const v=crashStart('formula',3,110)
  let contact
  for(let i=0;i<2100;i++){
    v.step({brake:+(i>contact+158)})
    if(contact==null&&v.peakImpact>.2)contact=i
    for(const p of [v.breaks[-1],v.wing.drop]){
      if(!p)continue
      if(p.x>=15&&p.x<=29)assert.ok(p.s<94)
      assert.ok(p.y>=groundSupport(p,v.breaks)-1e-6)
    }
  }
  assert.ok(v.breaks[-1].rest&&v.wing.drop.rest)
})
