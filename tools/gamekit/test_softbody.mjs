// SPDX-License-Identifier: MIT
// node --test tools/gamekit/test_softbody.mjs
// Set WUSHAN_TEST_TRACK to a built /track directory for WASM and fleet tests.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {Vehicle,cars,crashStart,dt,registerFleet,testCourse} from '../../engine/src/physics/track/vehicle.mjs'
import {CollisionWorld,pairStart} from '../../engine/src/physics/track/world.mjs'
import {Creases} from '../../engine/src/physics/track/crease.mjs'
import {useTruss,membrane} from '../../engine/src/physics/track/truss.mjs'
import {cloud,shellContact} from '../../engine/src/physics/track/envelope.mjs'
import {worldPlanes} from '../../engine/src/physics/track/contact.mjs'
import {outline,manifold} from '../../engine/src/physics/track/manifold.mjs'
import {box} from '../../engine/src/physics/track/boundary.mjs'
import {profile} from '../../engine/src/physics/track/fleet.mjs'

const folder=process.env.WUSHAN_TEST_TRACK
const meta=folder?JSON.parse(readFileSync(join(folder,'models.json'),'utf8')):null
const wasm=meta?.truss?new WebAssembly.Module(readFileSync(join(folder,'space.wasm'))):null
if(meta)registerFleet(meta.vehicles)
const live=()=>useTruss(wasm)
function shoot(kmh,ratio=1,id='su7',lane=ratio===1?1:0){
  const car=crashStart(id,lane,kmh,ratio)
  if(lane===0||lane===1)car.s=94-car.p.nose+car.cg-.013
  return car
}
function run(car,n){
  for(let i=0;i<n;i++)car.step()
  return car
}

test('a bent lens whose face spans a corner requires a common separating plane',()=>{
  const plane=worldPlanes(box(1,1,2,2,0,1.25))
  const shell={size:[.36,.18,.36],cloud:cloud([
    [-.18,0,-.18],[.18,.09,.18],[.17,-.09,.18]
  ],[0,0,0])}
  const pose={x:.022,y:.55,z:-.022,r:[1,0,0,0,1,0,0,0,1]},m={}
  const d=shellContact(pose,shell,plane,.002,m)
  assert.ok(d>0&&d<.09)
  pose.x+=m.a*d;pose.y+=m.b*d;pose.z+=m.c*d
  assert.ok(shellContact(pose,shell,plane,.002,m)<1e-7)
})

test('fleet registration rejects malformed wheel profiles atomically',()=>{
  const spec={id:'demo',name:'demo',kind:'single',mass:38,width:.3,height:1,
    nose:.81,tail:.79,speed:7,wheels:[['A',0,.16,-.59,.07],['B',0,.16,.61,.07]]}
  assert.equal(profile(spec).frontCount,1)
  assert.throws(()=>registerFleet([spec,{...spec,id:'bad',wheelSections:[[[1,-1]]]}]))
  assert.equal(cars.demo,undefined)
})

test('generic collision world manages sleeping targets and distinct copies',()=>{
  const w=new CollisionWorld()
  const a=w.add(new Vehicle('su7')),b=w.add(new Vehicle('su7',10,0),{sleep:true})
  assert.throws(()=>w.add(b))
  w.step()
  assert.equal(b.steps,0)
  w.step(new Map([[b,{drive:1}]]))
  assert.ok(b.steps>0)
  w.remove(a)
  assert.deepEqual(w.vehicles,[b])
})

test('WASM instantiation is inert and independent across cars',{skip:!wasm},()=>{
  live()
  assert.deepEqual(WebAssembly.Module.imports(wasm),[])
  const idle=new Vehicle('su7')
  const t=idle.structure.truss
  const other=shoot(80,.5)
  assert.notEqual(other.structure.truss.data.buffer,t.data.buffer)
  for(let i=0;i<64;i++)t.api.advance(dt/6)
  assert.equal(t.work.reduce((a,b)=>a+b),0)
  assert.equal(t.readings.some(n=>Math.abs(n)>.0001),false)
  run(other,100)
  assert.ok(other.damage>.3)
  assert.equal(t.work.reduce((a,b)=>a+b),0)
})

test('truss bends on three axes, keeps layers in order and yields repeatably',{skip:!wasm},()=>{
  live()
  const history=[]
  for(let repeat=0;repeat<2;repeat++){
    const v=shoot(80,.5),s=v.structure,z=s.zones[0]
    let cross=0,lift=0,clearance=10
    for(let i=0;i<170;i++){
      v.step()
      for(const n of z.nodes){
        cross=Math.max(cross,Math.abs(n.cross))
        lift=Math.max(lift,Math.abs(n.lift))
      }
      for(const q of z.rails)for(const [face,mid] of q.grid)
        clearance=Math.min(clearance,z.depth*.5-face.q+mid.q,z.depth*.5-mid.q)
    }
    assert.ok(clearance>0)
    assert.ok(cross>.01&&lift>.005)
    assert.ok(z.rails[2].plastic>.04&&z.rails[6].plastic>z.rails[2].plastic)
    assert.ok(v.work>0&&v.work<.5*v.p.mass*(80/3.6)**2)
    assert.ok(s.lid?.nodes.some(n=>n.dy>.05)&&s.lid.work>0)
    assert.equal(s.truss.ticks,170*6)
    history.push([v.x,v.s,v.yaw,v.damage,v.work,...s.truss.readings,...s.truss.data])
  }
  assert.deepEqual(history[0],history[1])
})

test('increasing frontal energy gives increasing residual crush',{skip:!wasm},()=>{
  live()
  const [low,medium,high]=[15,56,80].map(k=>run(shoot(k),300))
  assert.ok(low.damage<.14&&medium.damage>low.damage+.2&&high.damage>medium.damage+.06)
  const q=medium.rails
  assert.ok(Math.abs(q[3].bend-q[5].bend)<.018)
  assert.ok(q[4].bend>.32&&q[4].bend<.63)
})

test('opposed equal cars dissipate rather than create energy',{skip:!wasm},()=>{
  live()
  const {car,other,world}=pairStart(testCourse,'su7','su7',56,'opposed',1)
  const initial=car.p.mass*car.speed**2
  let first=0
  for(let i=0;i<480;i++){
    if(world.step().length&&!first)first=i
    const total=[car,other].reduce((v,c)=>v+.5*c.p.mass*c.speed**2+.5*c.p.yawI*c.rate**2,0)
    assert.ok(total<=initial*1.005)
  }
  assert.ok(first>0&&car.damage>.18&&other.damage>.18)
  assert.ok(Math.abs(car.damage-other.damage)<.035)
  assert.ok(Math.abs(car.v-other.v)<.32)
})

test('every installed vehicle has finite active front and side structures',{skip:!meta},()=>{
  live()
  for(const {id} of meta.vehicles){
    for(const lane of [0,4]){
      const car=shoot(cars[id].single?45:64,.5,id,lane)
      run(car,211)
      assert.ok(car.events.length,id+' contact '+lane)
      assert.ok(Number.isFinite(car.work+car.damage+car.speed+car.yaw),id)
      assert.equal(car.wheels.length,cars[id].wheels.length)
      if(wasm)assert.ok(car.structure.truss.ticks>0)
    }
  }
})

test('two tread shoulders carry load and the dent follows rim rotation',{skip:!wasm},()=>{
  live()
  const w=new Vehicle('su7').wheels[0],b=w.belt
  const load=(terrain=()=>0)=>b.react(w,0,0,0,terrain,dt)
  assert.ok(Math.abs(load()-w.rest)<1e-6)
  const length=b.length
  w.y=-.014
  const heavy=load()
  assert.ok(heavy>w.rest&&b.length>length)
  w.pressure=.42
  assert.ok(load()<heavy)
  const bias=b.bias
  load(x=>x<0?.021:0)
  assert.ok(b.bias<bias-.009)
  b.pinch(w,.26,1,.16)
  w.y=0;w.pressure=1
  load()
  const dent=Math.max(...b.dent),a=b.dent.indexOf(dent)
  w.spin+=Math.PI
  load()
  assert.ok(dent>.002)
  assert.equal(Math.abs(b.dent.indexOf(dent)-a),b.dent.length/4)
  const beta=.18
  const start=b.slip(beta,2,dt)
  assert.ok(start>0&&start<beta&&b.slip(beta,2,dt)>start)
  w.y=.12
  assert.equal(load(),0)
  assert.equal(b.patchCount,0)
})

test('the transverse member keeps its preload when a zone goes idle',{skip:!wasm},()=>{
  live()
  const v=shoot(15),t=v.structure.truss
  let peak=0,work
  for(let i=0;i<720;i++){
    v.step({brake:+(i>158)})
    if(i===360)work=v.work
    if(i>410)for(let j=3;j<t.data.length;j+=12)
      peak=Math.max(peak,Math.hypot(t.data[j],t.data[j+1],t.data[j+2]))
  }
  assert.ok(peak<.03,'residual node speed '+peak)
  assert.ok(v.damage>.035&&Math.abs(v.work-work)<2)
})

test('heat exchanger loads both headers without inverting its layers',{skip:!wasm},()=>{
  live()
  const v=shoot(80,.5),pack=v.structure.cooler
  for(let tick=0;tick<260;tick++){
    v.step()
    for(let k=0;k<pack.nodes.length;k+=2){
      const a=pack.nodes[k],b=pack.nodes[k+1]
      assert.ok(a.s+a.ds-b.s-b.ds>.18*(a.s-b.s))
    }
  }
  const middle=pack.nodes.filter((n,i)=>i%2===0&&Math.abs(n.y-.568)<.001)
  assert.ok(middle[0].ds<-.03)
  assert.ok(middle.at(-1).ds<middle[0].ds-.08)
  assert.ok(pack.work>0&&pack.work<v.work)
})

test('the struck pair of flaps can peel locally or detach and settle',{skip:!wasm},()=>{
  live()
  for(const [speed,lane,side,ratio] of [[45,3,-1,.5],[80,0,1,.5],[110,0,1,.25]]){
    const v=crashStart('formula',lane,speed,ratio)
    for(let i=0;i<1600;i++){
      const age=v.events.length?i-v.events[0].step:0
      v.step({brake:+(age>90)})
      if(age===30){
        for(const k of [2,3]){
          const g=v.foil.groups[side*k],far=v.foil.groups[-side*k]
          const livePins=a=>a.pins.filter(p=>!p.off).length
          assert.ok(livePins(g)<=2)
          if(lane){
            // The outer two must come away with the endplate. The
            // inboard pair can share the remnant load or lose one lug.
            assert.ok(livePins(g)>=1)
            assert.ok(g.pins.slice(2).every(p=>p.off))
            assert.equal(v.foil.bonds.owner(g.side),'hull')
            assert.equal(livePins(far),4)
            assert.equal(g.hit,null)
            assert.equal(v.wing.splits.length,0)
          }else{
            assert.ok(livePins(far)>=2&&livePins(far)>livePins(g))
            assert.equal(far.hit,v.wing.drop)
            assert.ok(v.wing.splits.some(p=>p.side===4*side))
            // At a glancing strike the mainplane can carry the flap
            // with it. Under direct shear all four rivets must let go.
            if(ratio===.25)assert.equal(livePins(g),0)
            if(livePins(g))assert.equal(g.hit,v.foil.groups[side*4].hit)
            else assert.ok(v.wing.flaps.includes(g.hit))
          }
        }
      }
      if(age===470)for(const f of v.wing.flaps)assert.ok(f.rest)
      // A blade still bolted to a heavier span settles with that span.
      if(age===900)break
    }
    assert.ok(v.foil?.groups[side].hit)
    if(!lane)for(const k of [2,3]){
      const g=v.foil.groups[k]
      assert.ok(g.hit?.rest)
      const group=v.foil.spans.filter(h=>h.hit===g.hit)
      assert.ok(Math.min(...group.flatMap(h=>h.nodes.map(n=>n.y)))<.012)
    }
  }
})

test('a high-speed offset strike shears the nose without drawing it out',{skip:!wasm},()=>{
  live()
  for(const lane of [0,2])for(const overlap of [.25,.5]){
    const car=crashStart('formula',lane,110,overlap)
    const {wing,structure}=car
    let at=-1
    for(let i=0;i<690;i++){
      car.step({brake:+(at>=0&&i>at+158)})
      if(at<0&&car.events.length)at=i
      if(at<0)continue
      const front=structure.panels.strips[0]
      for(const v of front.nodes){
        assert.ok(Math.abs(v.dx)<=.086&&v.dz>=0&&v.dz<=.143)
        assert.ok(-v.z<=wing.nose.end+.001)
      }
      if(wing.nose.cone>=0)assert.ok(wing.drop)
    }
    assert.ok(wing.nose.cone>0&&wing.nose.tip<=wing.nose.cone)
    assert.ok(wing.nose.end<2.2&&car.work>0&&car.work<.5*car.p.mass*(110/3.6)**2)
    assert.equal(wing.events.filter(e=>!e.side).length,1)
  }
})

// Use a new approaching vehicle. The wheel and the surviving shell must
// both participate, but the missing nose and wing must have no footprint.
test('a sheared nose clears the contact hull and face of a second obstacle',()=>{
  const v=new Vehicle('formula'),target=new Vehicle('su7',0,2.45+cars.su7.tail)
  assert.ok(manifold(v,target))
  v.wing.drop={};v.wing.nose.end=2.135
  const outlineEnd=()=>Math.max(...outline(v).points.map(p=>p.s))
  assert.ok(Math.abs(outlineEnd()-v.wing.nose.end)<1e-6)
  assert.equal(manifold(v,target),null)
  const z=v.structure.zones[0]
  v.structure.begin(v,box(0,2.95,12,1,0,1.25),z,dt)
  assert.ok(z.rails.every(q=>!q.wall))
  target.s-=.42
  assert.ok(manifold(v,target))
  // Crush both layers. The second hit must not count their displacement twice.
  const q=z.rails[4]
  q.bend=.49
  for(const row of q.grid){row[0].q=.49;row[1].q=.062}
  const d=2*(q.s-v.wing.nose.end)/z.depth
  assert.ok(Math.abs(outlineEnd()-(v.wing.nose.end-.062*(2-d)))<1e-6)
})

test('detached carbon keeps its shape, energy stays finite and supported groups settle',{skip:!wasm},()=>{
  live()
  for(const ratio of [.5,.25]){
    const v=crashStart('formula',0,110,ratio)
    let t=0
    for(let i=1;i<1900;i++){
      v.step({brake:+(t&&i>t+158)})
      if(!t&&v.events.length)t=i
      if(!t)continue
      const {spans,bonds}=v.foil
      let energy=0
      for(const g of spans){
        const parent=bonds.owner(g.side)
        if(parent==='hull')assert.equal(g.hit,null)
        else assert.equal(g.hit,v.foil.groups[parent].hit)
        for(const n of g.nodes){
          assert.ok(n.y>=.00199)
          energy+=g.mass*(n.vx**2+n.vy**2+n.vz**2+2*9.81*n.y)
        }
        if(i-t<45)for(const b of g.beams){
          assert.ok(b.rest>=.96*b.length&&b.rest<=b.length+1e-9)
        }
      }
      assert.ok(energy<1.15*13.1*(110/3.6)**2)
      if(i-t===1420)break
    }
    assert.ok(t&&v.wing.drop?.rest)
    for(const g of v.foil.spans){
      assert.ok(g.hit?.rest)
      let e=0,r=0
      for(const n of g.nodes)for(const q of g.nodes){
        const a=Math.hypot(q.x-n.x,q.y-n.y,q.z-n.z)
        const b=Math.hypot(q.rx-n.rx,q.ry-n.ry,q.rz-n.rz)
        e+=(a-b)**2
        r+=b*b
      }
      assert.ok(Math.sqrt(e/r)<.034)
    }
  }
})

test('a wheel hitting a square edge yields through the mount on a single front axle',{skip:!meta},()=>{
  live()
  for(const id of ['tricycle','courier']){
    if(!cars[id])continue
    const v=crashStart(id,0,64,.5)
    let first,initial=0,peak=0
    for(let i=0;i<720;i++){
      const before=v.speed
      v.step()
      if(v.events.length&&!first){first=v.steps;initial=before}
      if(!first)continue
      peak=Math.max(peak,(before-v.speed)/initial)
      if(v.steps>first+72)break
    }
    assert.ok(initial>15,id+' reaches the wall')
    assert.ok(peak<.24,id+' lost too much speed on a single tick')
    assert.ok(v.wheels[0].mount>.085&&v.damage>.09,id+' fork and structure')
    assert.ok(v.speed<initial*.35&&v.work>0,id+' dissipated energy')
  }
})

test('changing faces at a grazing corner cannot eject the car or stop it in one step',()=>{
  live()
  for(const [id,kmh,overlap] of [['su7',80,.25],['formula',110,.5]]){
    const v=crashStart(id,0,kmh,overlap)
    const speed=v.speed
    let peak=0,step=0
    for(let i=0;i<490;i++){
      const {x,s,speed:before}=v
      v.step()
      if(!v.events.length)continue
      peak=Math.max(peak,before-v.speed)
      step=Math.max(step,Math.hypot(x-v.x,s-v.s))
    }
    assert.ok(v.events.length>0,id)
    assert.ok(peak<.28*speed,id+' speed change '+peak)
    assert.ok(step<1.18*dt*speed,id+' step '+step)
  }
})

test('measured hood meshes transfer force to the opposite side without runaway stretch',{skip:!wasm},()=>{
  live()
  const decks=meta.vehicles.filter(v=>v.deck)
  for(const {id,deck} of decks){
    const car=shoot(80,.5,id),plate=car.structure.lid
    assert.equal(plate.nodes.length,deck.heights.length,id)
    assert.equal(plate.nodes.length,165)
    for(let i=0;i<plate.nodes.length;i++)assert.equal(plate.nodes[i].y,deck.heights[i])
    let stretch=1,rise=0,far=0
    for(let i=0;i<104;i++){
      car.step()
      for(const n of plate.nodes){
        rise=Math.max(rise,n.dy)
        if(n.x<-.28)far=Math.max(far,Math.hypot(n.dx,n.dy,n.ds))
      }
      if(i%3===0)for(const {a,b} of plate.beams){
        const rest=Math.hypot(a.x-b.x,a.y-b.y,a.s-b.s)
        const len=Math.hypot(a.x+a.dx-b.x-b.dx,a.y+a.dy-b.y-b.dy,a.s+a.ds-b.s-b.ds)
        stretch=Math.max(stretch,len/rest)
      }
    }
    assert.ok(plate.work>0&&plate.yielded>0&&plate.work<car.work,id+' hood energy')
    assert.ok(stretch<1.28&&far>.05&&rise>.04,id+' hood displacement '+[stretch,far,rise])
  }
})

test('WASM surface constraints weld material seams and clear entire corner triangles',{skip:!wasm},()=>{
  live()
  const v=new Vehicle('su7'),buffer=v.structure.truss.data.buffer
  const plane=worldPlanes(box(1,1,2,2,0,1.25))
  const p=Float32Array.of(-.01,.3,-.28,.28,.3,.01,-.02,.3,-.21,-.01,.3,-.28)
  const position={count:4,getX:i=>p[i*3],getY:i=>p[i*3+1],getZ:i=>p[i*3+2]}
  const mesh=new Creases(position,Uint32Array.of(0,1,2,3,2,1))
  mesh.bindPly(p)
  assert.ok(membrane(p,mesh,plane,null,true))
  assert.ok(plane.faces.some(f=>[0,1,2].every(i=>f.gap+
    f.a*p[3*i]+f.b*p[3*i+1]+f.c*p[3*i+2]>.0019)))
  assert.deepEqual(p.slice(0,3),p.slice(9))
  const n=30000
  const large={next:Uint32Array.from({length:n},(_,i)=>i),index:new Uint32Array(0),
    ply:new Float32Array(0),contacts:new Float32Array(3*n)}
  const points=new Float32Array(3*n)
  assert.ok(membrane(points,large,worldPlanes([]),null,false))
  assert.ok(points[1]>=.00199&&points[points.length-2]>=.00199)
  assert.equal(buffer,v.structure.truss.data.buffer)
  assert.ok(buffer.byteLength)
  assert.equal(v.structure.truss.data.some(x=>!Number.isFinite(x)),false)
})
