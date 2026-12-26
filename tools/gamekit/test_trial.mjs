// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {Vehicle,cars,dt,registerFleet,testCourse} from '../../engine/src/physics/track/vehicle.mjs'
import {incoming,motion} from '../../engine/src/physics/track/mass.mjs'
import {installTrolley,trolleyId,originalId} from '../../engine/src/physics/track/sled.mjs'
import {trial,approach} from '../../engine/src/physics/track/trial.mjs'
import {box} from '../../engine/src/physics/track/boundary.mjs'
import {CrushFace} from '../../engine/src/physics/track/barrier.mjs'
import {exchange} from '../../engine/src/physics/track/loads.mjs'
import {manifold} from '../../engine/src/physics/track/manifold.mjs'
import {coupledStep} from '../../engine/src/physics/track/pair.mjs'
import {foldGuide,railLid,su7Front,su7Back} from '../../engine/src/physics/track/fold.mjs'
import {Clearance,tyreDepth,wheelShapes,contactAt,worldPlanes} from '../../engine/src/physics/track/contact.mjs'
import {Run} from '../../engine/src/physics/track/run.mjs'
import {parked,snapshot,present,surfacePose,newMarks,joinMarks,between} from '../../engine/src/physics/track/pose.mjs'
import {cloud,gap,shellContact,supports} from '../../engine/src/physics/track/envelope.mjs'
import {inside,fixedContacts} from '../../engine/src/physics/track/owner.mjs'
import {SkinField} from '../../engine/src/physics/track/skin.mjs'
import {Creases} from '../../engine/src/physics/track/crease.mjs'
import {partitionSkin,uploadSkin,rebuildNormals} from '../../engine/src/physics/track/project.mjs'
import {concurrency,projectionPlan,stream} from '../../engine/src/physics/track/stream.mjs'
import {membrane,useTruss,surfaceRuns} from '../../engine/src/physics/track/truss.mjs'

const folder=process.env.WUSHAN_TEST_TRACK
if(folder)registerFleet(JSON.parse(readFileSync(join(folder,'models.json'),'utf8')).vehicles)
if(process.env.WUSHAN_TEST_SOLVER==='truss')
  useTruss(new WebAssembly.Module(readFileSync(join(folder,'space.wasm'))))
installTrolley(cars)

function near(a,b,e=1e-8){
  assert.ok(Math.abs(a-b)<=e,`${a} differs from ${b} by more than ${e}`)
}
function run(set,n,check){
  const {car,other,world}=set
  let before,first=0,impulse=0,roll=0
  for(let step=1;step<=n;step++){
    approach(car)
    if(!first)before=incoming(car,other)
    if(world){
      for(const hit of world.step())impulse+=hit.impulse
    }else car.step()
    if(!first&&(world?world.contacts.length:car.peakImpact>.2))first=step
    assert.ok(Number.isFinite(car.x+car.y+car.s+car.damage+car.work+car.speed))
    roll=Math.max(roll,Math.abs(car.roll))
    check?.(step,car,other)
  }
  assert.ok(first>0)
  return {car,other,before,first,impulse,roll}
}
const left={lane:2,overlap:.4,gate:true,deformable:true}
const su=(kg,opts=left)=>trial('su7',64,{...opts,massKg:kg})

test('trial mass changes inertia and wheel loads without strengthening a single beam',()=>{
  const a=su().car,b=su(2430).car
  assert.equal(a.p.mass,2050)
  assert.equal(b.p.mass,2430)
  assert.equal(cars.su7.mass,2050)
  for(const axis of ['pitchI','rollI','yawI'])near(b.p[axis]/a.p[axis],2430/2050)
  for(const car of [a,b]){
    near(car.wheels.reduce((s,w)=>s+w.load,0),car.p.mass*9.81)
    near(car.wheels.reduce((s,w)=>s+w.load*w.f,0),0)
    near(motion(car).energyKJ,.0005*car.p.mass*(64/3.6)**2)
    near(motion(car).momentumKNs,.001*car.p.mass*64/3.6)
  }
  const shape=c=>[c.p.wheelMass,c.p.spring,c.p.rubber,c.structure.frame.nodeMass,
    ...c.structure.frame.beams.map(x=>x.k),
    ...c.structure.zones.flatMap(z=>[z.mass,...z.beams.map(x=>x.k)])]
  assert.deepEqual(shape(a),shape(b))
  for(const kg of [-1,0,Infinity,NaN,'2050',4000])assert.throws(()=>su(kg))
  assert.throws(()=>trial('su7',64,{targetMassKg:2200}))
  assert.throws(()=>trial('su7',50,{target:originalId,targetMassKg:1900,mode:'cross'}))
})

test('world momentum includes direction, not just the sum of speed magnitudes',()=>{
  const {car,other}=trial('su7',64,{mode:'opposed',target:'su7',overlap:1})
  const p=incoming(car,other)
  near(p.netKNs,0)
  near(p.relativeKJ,2*motion(car).energyKJ)
  other.setSpeed(0)
  const h=incoming(car,other)
  near(h.netKNs,p.a.momentumKNs)
  near(h.relativeKJ,p.a.energyKJ/2)
  car.yaw=Math.PI/2
  near(motion(car).pxKNs,h.netKNs)
  near(motion(car).psKNs,0)
})

test('isolated off-centre contact conserves both components with unequal masses',()=>{
  // Exclude wheel/ground forces from this contact-only check.
  const a=new Vehicle('su7',0,0,2430),b=new Vehicle('su7',.24,4.85,1980)
  b.yaw=Math.PI
  a.setSpeed(15);b.setSpeed(3)
  a.u=.45
  const pair=manifold(a,b)
  assert.ok(pair)
  const pre=incoming(a,b)
  coupledStep([pair],[],dt)
  assert.ok(pair.impulse>100)
  const post=incoming(a,b)
  for(const key of ['pxKNs','psKNs'])near(post.a[key]+post.b[key],pre.a[key]+pre.b[key],1e-8)
  near((post.a.pxKNs-pre.a.pxKNs)*1000,pair.nx*pair.impulse+pair.ns*pair.drag)
  near((post.a.psKNs-pre.a.psKNs)*1000,pair.ns*pair.impulse-pair.nx*pair.drag)
  assert.ok(post.energyKJ<pre.energyKJ)
  assert.ok(Math.abs(a.rate)+Math.abs(b.rate)>.001)
})

test('mass matters at the same speed, and equal momentum does not imply equal energy',()=>{
  const light=run(su(1980),175),heavy=run(su(2430),175)
  const matching=run(trial('su7',64*1980/2430,{...left,massKg:2430}),175)
  near(light.before.netKNs,matching.before.netKNs)
  assert.ok(matching.before.energyKJ<light.before.energyKJ)
  assert.ok(matching.car.damage<light.car.damage)
  assert.ok(heavy.car.damage>light.car.damage+.02)
  assert.ok(heavy.car.work>light.car.work)
  assert.ok(heavy.car.structure.frame.peak>light.car.structure.frame.peak)
})

test('each wall slice yields irreversibly and the mirrored fixture absorbs work',()=>{
  const face=new CrushFace(testCourse)
  assert.equal(face.cells.length,8)
  face.cells[1].push(.1,2);face.step(dt)
  assert.equal(face.peak,0)
  face.cells[1].push(800,12);face.step(dt)
  const work=face.work,s=face.peak
  assert.ok(s>0&&s<12*dt&&work>0&&work<800*12)
  assert.equal(face.cells.at(-1).stroke,0)
  face.step(dt)
  assert.equal(face.peak,s);assert.equal(face.work,work)
  const a=run(su(),216),b=run(su(undefined,{...left,lane:0}),216)
  const hard=run(su(undefined,{...left,deformable:false}),216)
  near(a.before.a.speedKmh,64)
  near(a.car.damage,b.car.damage,.009)
  near(a.car.fixture.work,b.car.fixture.work,2500)
  assert.ok(a.car.damage+.06<hard.car.damage)
  assert.ok(a.car.fixture.work>35000&&a.car.fixture.work<90000)
  assert.ok(a.car.work+a.car.fixture.work<a.before.energyKJ*1000)
  assert.ok(a.car.fixture.cells.every(c=>c.stroke>=0&&c.stroke<.43021))
  assert.equal(su().car.fixture.work,0)
  assert.ok(a.car.wheels.every(w=>!w.free))
})

test('a crushed bonnet keeps the hem in front of its hinges at a block corner',()=>{
  const {structure:s}=new Vehicle('su7')
  const lid=s.lid??railLid(s.zones[0],s.fascia)
  const plane=worldPlanes(box(.9,1.79,1.08,.98))
  const hit={}
  // A buckled middle row has travelled past the next two rows.
  // The beam positions must not be reordered to fix the drawing.
  const middle=lid.cols*5+9
  lid.nodes[middle].ds=.53
  lid.nodes[middle+lid.cols].ds=-.32
  const solve=foldGuide(lid,plane,[],[]),out={}
  let highest=0
  for(let i=-14;i<=14;i++){
    const x=i*.05,lo=su7Back(x),hi=su7Front(x)
    let previous=0
    for(let j=0;j<=48;j++){
      const z=-(lo+(hi-lo)*j/48)
      solve(x,z,out)
      const forward=-z-out.q
      assert.ok(forward>previous,'material order reversed at '+x+'/'+j)
      assert.equal(contactAt(plane,x+out.x,.93+out.fold,-forward,0,hit),0)
      highest=Math.max(highest,out.fold)
      previous=forward
    }
  }
  assert.ok(highest>.08&&highest<.65)
  near(lid.nodes[middle].ds,.53)
  near(lid.nodes[middle+lid.cols].ds,-.32)
})

test('a sheet clears a tilted wheel and a loose housing without separating its layers',()=>{
  const {structure:s}=new Vehicle('su7')
  const lid=s.lid??railLid(s.zones[0],s.fascia)
  const tyre={x:.596,y:.602,z:-1.81,a:.8,b:.6,c:0,radius:.375,half:.141}
  const bracket={x0:-.4,x1:-.25,z0:-1.98,z1:-1.76,y0:.77,y1:1.05,planes:[]}
  const fresh=foldGuide(lid,worldPlanes([]),[],[])
  const loaded=foldGuide(lid,worldPlanes([]),[bracket],[tyre])
  const a={},b={}
  fresh(-.32,-1.88,a)
  loaded(-.32,-1.88,b)
  assert.ok(b.fold>a.fold+.10)
  // The paint in this patch is 862–885 mm above the road.
  assert.ok(.862+b.fold-.041>bracket.y1)
  // Inner support collapses into the gap but may not cross the liner.
  const depth=.051+.042*(1.88-1.08)/1.21
  assert.ok(.862+b.fold-depth+b.give>bracket.y1)
  assert.ok(depth-b.give>.041)
  loaded(.498,-1.81,b)
  assert.ok(b.fold>.05)
  for(const y of [.82,.87])
    assert.equal(tyreDepth(tyre,.498+b.x,y+b.fold,-1.81+b.q,.001,{}),0)
})

test('neighbours near a severed hub stay on the inboard side through yaw and camber',()=>{
  for(const side of [-1,1])for(const turn of [-1,1]){
    const wheel={w:{free:{},restX:side*.822},restZ:-1.5,x:side*.963,y:.413,z:-.968,
      a:turn*side*.8918,b:turn*.18,c:turn*Math.sqrt(1-.8918**2-.18**2),radius:.375,half:.141}
    const fit=new Clearance(worldPlanes([]),[wheel])
    for(const bias of [-.01,.01]){
      const {x,y,z,a,b,c}=wheel
      assert.ok(fit.arch(0,x+bias*a,y+bias*b,z+bias*c,side*.93,.22,-1.09))
      const lane=((fit.x-x)*a+(fit.y-y)*b+(fit.z-z)*c)*turn
      near(lane,-.15)
    }
  }
})

test('bonnet constraints leave the complete face list available for normals and replay',()=>{
  const rest=new Float32Array([0,0,0,1,0,0,0,1,0,0,0,1,1,0,1,0,1,1])
  const pos={count:6,getX:i=>rest[i*3],getY:i=>rest[i*3+1],getZ:i=>rest[i*3+2]}
  const faces=new Uint32Array([0,1,2,3,4,5]),mesh=new Creases(pos,faces)
  mesh.bindPly(rest)
  mesh.arch=[faces,faces.subarray(3),faces.subarray(0,3),faces.subarray(0,0)]
  const mask=Uint8Array.of(0,0,0,1,1,1)
  const shell=mesh.shell(mask)
  assert.equal(mesh.shell(mask),shell)
  assert.equal(shell.allFaces,faces)
  assert.deepEqual([...shell.index],[0,1,2])
  assert.deepEqual(shell.arch.map(a=>a.length),[3,0,3,0])
  assert.equal(shell.ply.length,9)
  assert.equal(mesh.ply.length,18)
  assert.equal(mesh.index.length,6)
})

test('a facet spanning both shoulders takes one tread tangent and also clears the road',()=>{
  const plane=worldPlanes([]),w={x:0,y:.338,z:0,a:1,b:0,c:0,half:.141,radius:.375}
  function solve(rest){
    const a=Float32Array.from(rest)
    const pos={count:3,getX:i=>a[3*i],getY:i=>a[3*i+1],getZ:i=>a[3*i+2]}
    const t=new Creases(pos,Uint32Array.of(0,1,2))
    t.bindPly(a)
    t.arch=[t.index]
    const ref=a.slice()
    assert.ok(t.tyres(ref,[w],null,true,plane))
    const packed=membrane(a,t,plane,[w],false,null,null,null)
    for(const v of packed?[a,ref]:[ref]){
      for(let i=0;i<9;i+=3){
        near(v[i],rest[i],1e-5)
        assert.ok(v[i+1]>=.002-1e-6)
      }
      for(const [i,j] of [[0,3],[3,6],[6,0]])for(let k=0;k<=10;k++){
        const h=k/10
        const y=v[i+1]*(1-h)+v[j+1]*h,z=v[i+2]*(1-h)+v[j+2]*h
        assert.ok(Math.hypot(y-w.y,z)>=w.radius+.00299)
      }
    }
    if(process.env.WUSHAN_TEST_SOLVER==='truss')assert.equal(packed,true)
  }
  solve([-.15,.338,.06,.15,.338,.06,.15,.343,.06])
  solve([-.02,.004,.16,.02,.004,.16,0,.006,.16])
})

test('front arch set survives unloading and seek restores the matching material history',()=>{
  const s=trial('su7',110,{gate:true,lane:0,overlap:.5}),c=s.car
  const initial=snapshot(c),copy=new Vehicle('su7')
  const peak=w=>w.archSet.reduce((n,v,i)=>i%4===3?Math.max(n,v):n,0)
  run(s,110)
  const stamp=snapshot(c),w=c.wheels[1],value=peak(w)
  assert.ok(value>.025)
  for(let n=0;n<170;n++)c.step({brake:1})
  assert.ok(peak(w)>=value)
  present(copy,surfacePose(stamp))
  near(peak(copy.wheels[1]),value)
  assert.notEqual(copy.wheels[1].archSet,w.archSet)
  present(copy,initial)
  assert.equal(copy.wheels[1].archSet,undefined)
})

test('parcel truck has twin rear tyres and can strike a wall or receive a car impact',{skip:!cars.hsparcel42},()=>{
  const truck=trial('hsparcel42',64,{lane:0,gate:true,overlap:.5})
  const {car}=run(truck,120)
  assert.ok(car.damage>.025)
  assert.ok(car.wheels[2].half>car.wheels[0].half)
  const hit=run(trial('su7',50,{target:'hsparcel42',mode:'opposed',overlap:.5}),255)
  assert.ok(hit.impulse>0&&hit.other.damage>.01)
})

test('a small-overlap hub needs both pickups to fail and then follows its independent body',()=>{
  const right=new Map()
  for(const lane of [0,2])for(const speed of [45,64]){
    let lost=0
    const state=trial('su7',speed,{gate:true,lane,overlap:.25})
    const {car}=run(state,235,(i,c)=>{
      for(const w of c.wheels)if(w.free){
        assert.ok(w.broken&&w.links.arm.off&&w.links.top.off)
        lost++
        const [x,s]=c.point(w.x,w.f-w.setback+c.cg)
        near(x,w.free.x);near(s,-w.free.z);near(w.y+w.radius,w.free.y)
        near(c.p.mass+1/w.free.im,2050)
      }
    })
    assert.deepEqual(car.wheels.filter(w=>w.free).map(w=>w.key),speed===64?[lane===2?'FL':'FR']:[])
    if(speed===64)assert.ok(lost>80)
    if(!lane)right.set(speed,car)
    else{
      near(car.damage,right.get(speed).damage,.002)
      near(car.yaw,-right.get(speed).yaw,.003)
    }
  }
})

test('original and updated sleds free-run before impact, then brake after the protocol delay',()=>{
  for(const [target,kg,kmh,delay] of [[originalId,1500,50,.5],[trolleyId,1900,60,.2]]){
    let brake=0
    const state=trial('su7',kmh,{target,mode:'cross'})
    const {car,other,before,first,impulse,roll}=run(state,330,(step,a,b)=>{
      if(!brake&&b.braking)brake=step-1
    })
    assert.equal(before.b.massKg,kg)
    near(before.b.speedKmh,kmh,.02);near(before.a.momentumKNs,0)
    near(before.netKNs,before.b.momentumKNs)
    near(before.relativeKJ,before.energyKJ*2050/(2050+kg))
    assert.ok(first>other.tow.step)
    near((brake-other.tow.step)*dt,delay,dt)
    assert.ok(car.damage>.04&&other.damage>.04&&impulse>9000&&roll>.08)
    assert.ok(car.x>-9)
  }
})

test('a heavier stationary target moves less at unchanged incoming sled momentum',()=>{
  const side=massKg=>run(trial('su7',50,{massKg,target:originalId,mode:'cross'}),204)
  const a=side(1980),b=side(2430)
  near(a.before.netKNs,b.before.netKNs)
  near(a.before.energyKJ,b.before.energyKJ)
  assert.ok(b.before.relativeKJ>a.before.relativeKJ)
  assert.ok(b.car.speed<a.car.speed)
  assert.ok(b.car.x<a.car.x)
  assert.ok(b.impulse>a.impulse)
})

test('a moving support receives an equal and opposite impulse',()=>{
  const body=(m,v)=>({im:1/m,vx:v,vy:0,vz:0})
  const a=body(75,11),b=body(94,3)
  const j=exchange(a,b,{},1,0,0,0,16000,900,dt)
  assert.ok(j<0)
  near(a.vx*75+b.vx*94,11*75+3*94)
  assert.ok(a.vx**2*75+b.vx**2*94<11**2*75+3**2*94)
})

test('seated two-wheelers transfer a separate 75 kg load through their joints',{skip:!folder},()=>{
  for(const model of ['delivery','uqi','nqi','e125s','b110s']){
    const state=trial(model,40,{gate:true,lane:1,rider:true})
    const r=state.car.rider
    assert.equal(r.nodes.length,17)
    near(motion(state.car).massKg,cars[model].mass+75)
    let release=0,peak=0,lift=0,lengthError=0,penetration=0
    const {car,first,before}=run(state,355,(i,c)=>{
      const w=wheelShapes(c,true)[1]
      lift=Math.max(lift,w.y-w.radius)
      for(const p of r.nodes){
        peak=Math.max(peak,Math.hypot(p.vx,p.vy,p.vz))
        const margin=p.extent??p.radius
        penetration=Math.max(penetration,-p.z+margin-94,margin-p.y)
      }
      for(const {hip,knee} of r.legs)
        lengthError=Math.max(lengthError,Math.abs(Math.hypot(hip.x-knee.x,hip.y-knee.y,hip.z-knee.z)-.422))
      if(!release&&r.arms.every(a=>!a.hand.held))release=i
    })
    near(before.a.momentumKNs,(cars[model].mass+75)*40/3600,1e-6)
    near(before.a.energyKJ,(cars[model].mass+75)*(40/3.6)**2/2000,1e-6)
    assert.ok(release>first&&release<first+60,model)
    assert.ok(lengthError<.03&&peak<16,model)
    assert.ok(lift>.2&&penetration<.004,model+' '+penetration)
    assert.ok(car.fall.column.angle>0&&car.fall.column.angle<=car.fall.column.limit,model)
  }
})

test('rack fasteners peel in stages at 40 km/h but stay attached in the 15 km/h test',{skip:!folder},()=>{
  for(const kmh of [15,40]){
    let partial=0,free=0
    const {first}=run(trial('delivery',kmh,{gate:true,lane:1,rider:true}),365,(i,c)=>{
      const tag=c.joints.find(j=>j.spec.material==='cargo')
      if(!tag?.load)return
      if(!partial&&tag.tabs[2].off&&!tag.failed)partial=i
      if(!free&&tag.failed)free=i
    })
    if(kmh===40)assert.ok(partial>first&&free>partial)
    else assert.equal(partial+free,0)
  }
})

test('a transferred pose preserves both cars, the exposed nose, hit identities and particle channels',()=>{
  const plans=[
    {model:'formula',kmh:110,lane:0,overlap:.5,gate:true},
    {model:'su7',kmh:64,lane:2,overlap:.4,gate:true,deformable:true},
    {model:'su7',kmh:50,mode:'opposed',target:'su7',overlap:1,massKg:1980,targetMassKg:2430}
  ]
  if(folder)plans.push({model:'delivery',kmh:40,lane:1,gate:true,rider:true})
  for(const plan of plans){
    const config={test:3,auto:true,...plan}
    const input={auto:true,drive:0,brake:0,steer:0}
    const sim=new Run(config),replica=new Run(config)
    function check(from,to,other,inspect){
      const frame=snapshot(from,inspect)
      const transferred=structuredClone(frame,{transfer:[frame.data.buffer]})
      assert.equal(frame.data.byteLength,0)
      present(to,transferred,other)
      assert.equal(from.steps,to.steps)
      assert.equal(from.damage,to.damage)
      assert.equal(from.work,to.work)
      assert.equal(from.debris.items.length,to.debris.items.length)
      assert.deepEqual(snapshot(to,inspect).data,transferred.data)
      const skin=surfacePose(transferred)
      assert.equal(skin.items,0)
      assert.deepEqual(skin.marks,[])
      assert.equal(skin.data.byteLength,skin.data.buffer.byteLength)
      if(from.debris.items.length)assert.ok(skin.data.byteLength<transferred.data.byteLength)
      present(to,structuredClone(skin),other)
      assert.equal(to.debris.items.length,0)
      assert.deepEqual(snapshot(to,inspect).data,skin.data)
      assert.equal(transferred.items,from.debris.items.length)
      if(from.foil){
        assert.deepEqual(to.wing.flaps.map(q=>q.side),from.wing.flaps.map(q=>q.side))
        for(let i=0;i<from.foil.spans.length;i++)for(let j=0;j<i;j++){
          const same=f=>f.spans[i].hit===f.spans[j].hit
          assert.equal(same(to.foil),same(from.foil))
        }
      }
    }
    const zero=structuredClone(snapshot(sim.car,true))
    for(let i=0;i<700;i++){
      sim.step(input)
      const tick=sim.car.steps-(sim.stats.firstHit??Infinity)
      if(![0,13,58,126].includes(tick))continue
      check(sim.car,replica.car,replica.other,tick!==13)
      if(sim.other)check(sim.other,replica.other,replica.car,tick!==13)
      if(tick===126)break
    }
    assert.ok(sim.stats.firstHit)
    assert.equal(sim.history.count,sim.car.steps)
    present(replica.car,zero,replica.other)
    assert.equal(replica.car.steps,0)
    assert.deepEqual(snapshot(replica.car,true).data,zero.data)
  }
})

test('support bins keep the exact first extremum on flat sheets, seams and rotating axes',()=>{
  const a=[]
  for(let i=-24;i<=24;i++)for(let j=-24;j<=24;j++){
    a.push([i*.01,j*.01,i<0?.003:j<0?.0031:.0032])
  }
  const xyz=cloud(a,[0,0,0])
  const pose={x:.4,y:.2,z:.3,r:[1,0,0,0,1,0,0,0,1]}
  for(const vertices of [xyz,structuredClone(xyz)]){
    const shape={size:[.5,.5,.01],cloud:vertices}
    for(let i=0;i<480;i++){
      const u=i<2?0:i<96?1e-6*Math.sin(i):Math.sin(i*.47)
      const v=i<2?0:i<96?1e-6*Math.cos(i):Math.cos(i*.39)
      const w=i<96?(i%2?1:-1):Math.cos(i*.29)
      let d=Infinity,best
      for(const p of a){
        const q=u*p[0]+v*p[1]+w*p[2]
        if(q<d){d=q;best=p}
      }
      for(const x of [.4,.9]){
        pose.x=x
        const out={}
        assert.equal(gap(pose,shape,u,v,w,-2,out),x*u+.2*v+.3*w-2+d)
        assert.deepEqual([out.i,out.j,out.k],best)
      }
    }
  }
})

test('phones and small devices bound the number of concurrent whole-mesh jobs',()=>{
  assert.equal(concurrency(8,undefined,true),1)
  assert.equal(concurrency(8,2,true),1)
  assert.equal(concurrency(6,4,true),1)
  assert.equal(concurrency(8,4,true),2)
  assert.equal(concurrency(8,8,true),2)
  assert.equal(concurrency(2,2,false),1)
  assert.equal(concurrency(16,8,false),4)
  assert.equal(concurrency(24,8,false),6)
  assert.equal(concurrency(24,undefined,false),4)
})

test('panel partitions keep full welds, remap field samples and join only visible channels',()=>{
  const nodes=Array.from({length:7},(_,x)=>({x}))
  const panel=(i,length)=>({
    id:i,rest:new Float32Array(length),userData:{},
    bind:{ids:new Uint32Array([i*4,24,i*4,12])}
  })
  const info={nodes,parts:[panel(0,102000),panel(1,96000),panel(2,18000),panel(3,9000)]}
  assert.equal(partitionSkin({...info,wing:{}}),null)
  assert.equal(partitionSkin({...info,links:{}}),null)
  assert.equal(partitionSkin({...info,parts:info.parts.slice(-2)}),null)
  const {order,lanes}=partitionSkin(info)
  const pose=info.parts.map((_,i)=>({
    m:{visible:i!==1,geometry:{attributes:{normal:{array:new Float32Array(3)}}}},
    pos:{array:new Float32Array(3)}
  }))
  const result=lanes.map(({nodes:local,parts},lane)=>{
    const out=[]
    for(const p of parts){
      const i=p.id
      assert.equal(order[i],lane)
      assert.deepEqual([...p.bind.ids].map(x=>local[x/4].x),[i,6,i,3])
      assert.deepEqual([...info.parts[i].bind.ids],[i*4,24,i*4,12])
      if(pose[i].m.visible)out.push(i+1,0,1,0,1,i+2)
    }
    return Float32Array.from(out)
  })
  const used=result.map(a=>a.length)
  uploadSkin(pose,{order,result,used})
  for(let i=0;i<pose.length;i++){
    assert.equal(pose[i].pos.array[0],i===1?0:i+1)
    assert.equal(pose[i].m.geometry.attributes.normal.array[2],i===1?0:i+2)
  }
  assert.throws(()=>uploadSkin(pose,{order,result,used:[used[0]-1,used[1]]}),/分区/)
})

test('heavy skins can use three independent banks without losing a channel',()=>{
  const parts=[280000,250000,210000,5000].map((length,i)=>({
    id:i,rest:{length},userData:{},bind:{ids:new Uint32Array([i*4])}
  }))
  const info={nodes:parts.map(p=>p.id),parts}
  const {order,lanes}=partitionSkin(info,3)
  const large=projectionPlan({tourer:info},['tourer'],16,8,false)
  assert.equal(large.slots,2)
  assert.equal(large.plans.length,2)
  assert.equal(projectionPlan({tourer:info},['tourer'],24,8,false).plans.length,3)
  assert.equal(large.a,large.b)
  const compact=projectionPlan({tourer:info},['tourer'],4,2,true)
  assert.equal(compact.slots,1)
  assert.equal(compact.a.size,2)
  assert.equal(projectionPlan({tourer:info},['tourer'],2,2,true).a.size,1)
  assert.equal(projectionPlan({tourer:info},['tourer'],4,1,true).a.size,1)
  const coupled=projectionPlan({formula:{...info,wing:{}}},['formula'],16,8,false)
  assert.equal(coupled.slots,3)
  assert.equal(coupled.plans.length,1)
  for(let cores=1;cores<=20;cores++){
    const plan=projectionPlan({tourer:info},['tourer'],cores,8,false)
    assert.ok(plan.slots>=1&&plan.slots*plan.plans.length<=concurrency(cores,8,false))
  }
  assert.equal(lanes.length,3)
  assert.equal(partitionSkin(info).lanes.length,2)
  const result=lanes.map(({parts})=>Float32Array.from(parts.flatMap(p=>[p.id,2,3,4,5,p.id])))
  const shape=parts.map(()=>({pos:{array:new Float32Array(3)},
    m:{visible:true,geometry:{attributes:{normal:{array:new Float32Array(3)}}}}}))
  uploadSkin(shape,{order,result,used:result.map(a=>a.length)})
  shape.forEach((p,i)=>{
    assert.equal(p.pos.array[0],i)
    assert.equal(p.m.geometry.attributes.normal.array[2],i)
  })
})

test('mixed models share a bounded worker pool with a separate binding per model',()=>{
  const big={parts:[250001,148000,111000].map(length=>({rest:{length},userData:{},
    bind:{ids:new Uint32Array([0])}})),nodes:[0]}
  const formula={wing:{},parts:[{rest:{length:180000}}]}
  const skins={tourer:big,formula}
  const low=projectionPlan(skins,['tourer','formula'],4,2,true)
  assert.equal(low.slots,1)
  assert.deepEqual(low.plans,[skins])
  for(const names of [['tourer','formula'],['formula','tourer']]){
    const plan=projectionPlan(skins,names,8,4,true)
    assert.equal(plan.slots,2)
    assert.equal(plan.plans.length,2)
    assert.equal(plan.a.size,1)
    assert.equal(plan.b.size,1)
    const wide=projectionPlan(skins,names,12,8,true)
    assert.equal(wide.plans.length,3)
    for(const [i,spec] of [wide.a,wide.b].entries()){
      const models=wide.plans.slice(spec.start,spec.start+spec.size)
      assert.ok(models.every(row=>Object.keys(row).join()===names[i]))
      assert.equal(spec.size,names[i]==='formula'?1:2)
    }
    const desk=projectionPlan(skins,names,16,8,false)
    assert.equal(desk.slots*desk.plans.length,4)
    const workstation=projectionPlan(skins,names,24,8,false)
    assert.equal(workstation.slots*workstation.plans.length,6)
  }
})

test('the common support of crushed pads retains individual boundaries and finite ends',()=>{
  const face=new CrushFace(testCourse)
  face.cells.forEach((cell,k)=>cell.move(.012+.031*k))
  const plane=worldPlanes(face.walls),slow={...plane,cover:undefined}
  assert.ok(plane.cover)
  for(const cell of face.cells)for(const solid of cell.skins)for(const point of solid.points){
    const {x,s}=point
    for(const dx of [-.33,0,.31,.77,1.35])for(const ds of [-1,-.01,.002,.043,.357,.58,1.1]){
      const a={},b={}
      assert.equal(contactAt(plane,x+dx,solid.top,-s-ds,.002,a),contactAt(slow,x+dx,solid.top,-s-ds,.002,b))
      assert.deepEqual(a,b)
    }
  }
})

test('edge pages include both endpoints once, across page and partial run boundaries',()=>{
  const edges=new Float32Array(65*3)
  edges.set([0,64,.0002],0)
  edges.set([129,0,.0002],63*3)
  edges.set([64,130,.0002],64*3)
  const table=surfaceRuns(edges,131)
  assert.deepEqual([...table],[3,6,8,0,1,2,1,2])
  assert.equal(surfaceRuns(edges,131),table)
})

test('sparse membrane passes exactly match exhaustive sweeps at welds and ground contact',
  {skip:process.env.WUSHAN_TEST_SOLVER!=='truss'||!folder},()=>{
    const wasm=new WebAssembly.Instance(new WebAssembly.Module(readFileSync(join(folder,'space.wasm')))).exports
    assert.ok(wasm.surfaceRuns&&wasm.surfacePairs)
    const n=1024,m=n-1,edges=new Float32Array(m*3)
    for(let i=0;i<m;i++)edges.set([i,i+1,.000103],3*i)
    const table=surfaceRuns(edges,n),offset=wasm.scratch(),input=7*n+3*m+4
    const bytes=offset+4*(input+n+3*m+table.length)
    if(bytes>wasm.memory.buffer.byteLength)wasm.memory.grow(Math.ceil((bytes-wasm.memory.buffer.byteLength)/65536))
    function solve(run,hot){
      const f=new Float32Array(wasm.memory.buffer,offset),u=new Uint32Array(wasm.memory.buffer,offset)
      f.fill(0,0,input)
      for(let i=0;i<n;i++){
        f[i*3]=i*.01
        f[i*3+1]=i===hot?-.13:.07
        u[i+6*n]=i
      }
      u[6*n+hot]=hot+1;u[6*n+hot+1]=hot
      f.set(edges,7*n)
      if(run===wasm.surfacePairs)for(let k=7*n;k<7*n+3*m;k+=3){u[k]=f[k];u[k+1]=f[k+1]}
      f.set([0,1,0,.002],input-4)
      u.set(table,input+n+3*m)
      assert.equal(run(n,m,0,0,0,0,0,11,5,0,0,0,1),1)
      return f.slice(0,3*n)
    }
    for(const hot of [0,63,252,703,1022]){
      const expected=solve(wasm.surfaceContacts,hot)
      assert.deepEqual(solve(wasm.surfaceRuns,hot),expected)
      assert.deepEqual(solve(wasm.surfacePairs,hot),expected)
      assert.ok(expected[3*hot+1]>=.00199)
    }
  })

test('rotated chip material axes are strictly antipodal in the contact traversal',()=>{
  const raw=Float64Array.of(-.23,.41,.22,.13,.31,-.53,.14,.37,.57)
  const planes=supports({cloud:raw})
  assert.equal(planes.length,26)
  const axis=[.138,-.236,.578]
  for(let j=0;j<13;j++){
    const u=planes[j],v=planes[25-j]
    for(const k of ['x','y','z'])assert.equal(u[k]+v[k],0)
    const project=p=>axis[0]*p.x+axis[1]*p.y+axis[2]*p.z
    assert.equal(project(u)+project(v),0)
  }
  assert.ok(planes.some((p,i)=>p.h!==planes[25-i].h))
})

test('WASM panel normals retain winding, creases and per-corner Float32 rounding',
  {skip:process.env.WUSHAN_TEST_SOLVER!=='truss'||!folder},()=>{
    const wasm=new WebAssembly.Instance(new WebAssembly.Module(readFileSync(join(folder,'space.wasm')))).exports
    const n=73,m=7,p=new Float32Array(n*3)
    for(let i=0;i<p.length;i++)p[i]=Math.sin(i*2.36)*Math.cos(i*.21)
    const index=[0,0,2,1,4,5,1,5,4]
    for(let i=2;i<n-2;i++)index.push(0,i,i+1,1,i+1,i)
    const triangles=Uint32Array.from(index)
    const expect=new Float32Array(n*3)
    rebuildNormals({attributes:{position:{array:p},normal:{array:expect}},index:{array:triangles}})
    const base=wasm.scratch(),size=base+4*(7*n+3*m+triangles.length)
    if(size>wasm.memory.buffer.byteLength)wasm.memory.grow(Math.ceil((size-wasm.memory.buffer.byteLength)/65536))
    const f=new Float32Array(wasm.memory.buffer,base)
    f.set(p);f.fill(19,3*n,6*n)
    new Uint32Array(wasm.memory.buffer,base).set(triangles,7*n+3*m)
    wasm.panelNormals(n,m,triangles.length)
    assert.deepEqual(f.slice(0,3*n),p)
    assert.deepEqual(f.slice(3*n,6*n),expect)
  })

test('an idle manual start settles, sleeps, then wakes on input without skipping a tick',()=>{
  const input={auto:false,drive:0,steer:0,brake:0}
  for(const model of ['su7','formula']){
    const r=new Run({test:0,model,x:0,s:0,speed:12,auto:false})
    for(let i=0;i<720&&!parked(r,input);i++)r.step(input)
    assert.ok(r.resting)
    const t=r.car.steps
    assert.ok(t>=180)
    assert.equal(parked(r,input),true)
    assert.equal(r.car.steps,t)
    for(const flag of ['auto','brake','steer','paused']){
      r.resting=true
      assert.equal(parked(r,{...input,[flag]:1}),false)
    }
    r.resting=true
    assert.equal(parked(r,{...input,drive:1}),false)
    r.step({...input,drive:1})
    assert.equal(r.car.steps,t+1)
    assert.ok(!r.resting&&r.car.throttle>0)
  }
})

test('identical rigs share only immutable seams, never constraint responses',()=>{
  const pos={count:4,getX:i=>+(i===1),getY:i=>+(i===2),getZ:()=>0}
  const indices=new Uint16Array([0,1,2,3,2,1]),base=new Creases(pos,indices)
  const rest=new Float32Array([0,0,0,1,0,0,0,1,0,0,0,0])
  base.bindPly(rest)
  const other=new Creases(pos,indices,base)
  assert.ok(base.ply instanceof Uint32Array)
  assert.deepEqual([...base.ply].filter((v,i)=>i%3!==2),[0,1,1,2,2,0])
  const lengths=new Float32Array(base.ply.buffer)
  for(const [i,l] of [[2,1],[5,Math.SQRT2],[8,1]])assert.equal(lengths[i],Math.fround((1.042*l+.00036)**2))
  const stretched=rest.slice()
  stretched[3]=1.8
  assert.ok(base.laminate(stretched,false)>0)
  assert.ok(stretched[3]<1.8)
  for(const k of ['next','ply'])assert.equal(other[k],base[k])
  for(const k of ['mask','contacts'])assert.notEqual(other[k],base[k])
  const moved=rest.slice()
  other.collect=true
  other.move(moved,0,0,.2,0)
  assert.equal(other.contacts[1],1)
  assert.equal(other.contacts[10],1)
  assert.equal(base.contacts[1],0)
  assert.equal(base.contacts[10],0)
  assert.equal(rest[10],0)
})

test('fixture bins keep list order when a contact moves a chip into a later cell',()=>{
  const part={size:[.05,.04,.03],points:[[0,0,0]]}
  for(const size of [4,32,41])for(const shape of [null,part]){
    const wanted=size===4?[0,1,3]:[0,7,18,31]
    const fixed=Array.from({length:size},(_,id)=>{
      const k=wanted.indexOf(id)
      const x=k<0?50.0625:1.25*k-1.125
      return {body:{x,y:0,z:0,id},radius:.08,planes:[{a:1,b:0,c:0,d:-x-.03,shell:0}]}
    })
    const p={x:-1.125,y:0,z:0,r:[1,0,0,0,1,0,0,0,1]},hits=[]
    fixedContacts({fixed},p,shape,.002,{},(d,b)=>{hits.push(b.id);p.x+=1.25})
    assert.deepEqual(hits,wanted)
  }
})

test('a witness prunes only losing planes of a rotated off-centre solid',()=>{
  const xyz=Float64Array.from({length:321},(_,k)=>.19*Math.cos(k*3.19)+.08*Math.sin(k*.47)+.04)
  const shape={size:[.72,.72,.72],cloud:xyz}
  const edges=Array.from({length:17},(_,k)=>{
    const t=k*2*Math.PI/17
    return {a:Math.cos(t),b:0,c:Math.sin(t),gap:-.46-.08*Math.cos(5*t),wall:{peer:true}}
  })
  edges.push({...edges[0]})
  const owner={radius:2,body:{x:0,y:0,z:0},planes:edges.map(e=>({...e,d:e.gap}))}
  const plane={faces:[],count:0,solids:[{edges,bottom:-4,top:4}]}
  const pad=.005
  for(let k=0;k<190;k++){
    const t=k*.071,u=Math.cos(t),v=Math.sin(t)
    const p={x:.81*Math.sin(.41*k),y:.47,z:.37*Math.cos(.12*k),r:[u,0,v,0,1,0,-v,0,u]}
    let best=Infinity,index
    for(const [i,f] of edges.entries()){
      const depth=-gap(p,shape,f.a,f.b,f.c,f.gap-pad)
      if(depth<best){best=depth;index=i}
    }
    const a={},b={},expected=Math.max(0,best)
    assert.equal(inside(owner,p,shape,pad,a),expected)
    assert.equal(shellContact(p,shape,plane,pad,b),expected)
    if(expected>0){
      assert.equal(a.face,index)
      assert.deepEqual([b.a,b.b,b.c,b.i,b.j,b.k],[a.a,a.b,a.c,a.i,a.j,a.k])
    }
  }
})


test('tyre trail resumes from the last transmitted pose and survives trim, skip and seek',()=>{
  let tail,previous
  const rows=Array.from({length:1750},(_,j)=>({a:{x:j},b:{x:j+1},heat:j/2000}))
  function send(lo,hi,expected){
    const packet={marks:rows.slice(lo,hi)}
    tail=newMarks(packet,tail)
    assert.equal(packet.marks.length,expected)
    const received=structuredClone(packet)
    const merged=joinMarks(received,previous)
    assert.deepEqual(merged,rows.slice(lo,hi))
    assert.equal(received.marks,merged)
    previous=merged
    return merged
  }
  const early=send(0,1200,1200)
  assert.equal(send(0,1200,0),early)
  const skipped=send(240,1205,5)
  const late=send(240,1208,3)
  assert.equal(late[0],early[240])
  assert.equal(late.at(-4),skipped.at(-1))
  assert.equal(early.length,1200)
  assert.equal(skipped.length,965)
  send(1400,1640,240)
  tail=null
  send(0,10,10)
  send(0,0,0)
})

test('world-space rejection keeps the exact near-wall, end and top contact',()=>{
  const plane=worldPlanes(testCourse.walls)
  assert.ok(plane.clear)
  const all={...plane,clear:undefined}
  assert.equal(worldPlanes(box(0,0,10,.3,.54)).clear,undefined)
  assert.equal(worldPlanes([...testCourse.walls,...box(-1,6,2,.6)]).clear,undefined)
  for(const f of plane.faces){
    const {x,s,nx,ns,half,top}=f.wall
    for(const t of [-half-.002,-half,0,half,half+.003]){
      for(const y of [.012,.87,1.25,Number.isFinite(top)?top+.006:1.36]){
        for(const d of [-1,-.004,0,.001,.002,.006,.1,3]){
          const a={},b={},px=x+t*ns+nx*d,pz=-s+t*nx-ns*d
          assert.equal(contactAt(plane,px,y,pz,.002,a),contactAt(all,px,y,pz,.002,b))
          assert.deepEqual(a,b)
        }
      }
    }
  }
})

test('fill independent projection slots before the next redraw and ignore stale results',async()=>{
  const created=[],restore=[]
  const install=(name,value)=>{
    const old=Object.getOwnPropertyDescriptor(globalThis,name)
    restore.push(()=>{
      if(old)Object.defineProperty(globalThis,name,old)
      else delete globalThis[name]
    })
    Object.defineProperty(globalThis,name,{value,configurable:true})
  }
  class Port{
    constructor(){created.push(this);this.queue=[]}
    receive(data){this.onmessage({data})}
    postMessage(m){
      if(m.type==='boot'||!m.type&&m.config){
        queueMicrotask(()=>this.receive({ready:true,epoch:m.epoch}))
      }else if(m.type==='reset'){
        queueMicrotask(()=>this.receive({loaded:true,epoch:m.epoch}))
      }else this.queue.push(m)
    }
    terminate(){}
  }
  try{
    install('Worker',Port)
    install('navigator',{hardwareConcurrency:8,deviceMemory:4,userAgentData:{mobile:true}})
    const feed=await stream(null,()=>({parts:[],nodes:[]}),assert.fail)
    const control={paused:false},car=new Vehicle('su7',0,0),view=new Vehicle('su7',0,0)
    feed.reset({model:'su7'},control)
    await feed.ready()
    const [runner,first,second]=created
    assert.equal(created.length,3)
    const pose=step=>{
      const m=runner.queue.shift()
      assert.equal(m.type,'next')
      car.steps=step
      runner.receive({epoch:m.epoch,step,a:snapshot(car),project:true})
    }
    const finish=w=>{
      const {epoch}=w.queue.shift()
      w.receive({epoch,a:{used:0,result:new Float32Array(3)}})
    }
    const read=()=>feed.read(view,null,control)
    read()
    pose(12)
    assert.ok(runner.queue[0].spacing>=10&&runner.queue[0].spacing<=13)
    pose(16)
    assert.equal(first.queue.length,1)
    assert.equal(second.queue.length,1)
    assert.equal(runner.queue.length,0)
    finish(second)
    assert.equal(read().step,16)
    finish(first)
    assert.equal(read(),undefined)
    assert.equal(view.steps,16)
    pose(20)
    const freeze={paused:true}
    feed.seek(7,freeze)
    finish(first)
    assert.equal(feed.read(view,null,freeze),undefined)
    assert.equal(view.steps,16)
    car.steps=7
    const seek=runner.queue.find(m=>m.type==='seek')
    runner.receive({epoch:seek.epoch,step:7,a:snapshot(car),project:true})
    finish(first)
    assert.equal(feed.read(view,null,freeze).step,7)

    // Start an automatic approach before the first draw (WebGL warm-up).
    // Finishing the second mesh first must never rewind the display.
    let time=0
    install('performance',{now:()=>time})
    const auto={auto:true,paused:false}
    runner.queue.length=0
    feed.reset({model:'su7',test:3},auto)
    await feed.ready()
    const approach=step=>{
      const m=runner.queue.shift()
      assert.equal(m.type,'next')
      car.steps=step
      runner.receive({epoch:m.epoch,step,a:snapshot(car),project:false})
    }
    approach(4)
    time=60;approach(12)
    time=110;pose(21)
    time=140;pose(28)
    time=165;finish(second)
    time=200;finish(first)
    const live=()=>feed.read(view,null,auto,time)
    time=250
    assert.equal(live().step,4)
    assert.equal(view.upcomingSkin?.id>0,true)
    let previous=4,partial=false
    for(time+=16;time<680;time+=16){
      live()
      assert.ok(view.poseTime>=previous&&view.poseTime<=28)
      // Arrival gaps of 50–60 ms must not stretch eight approach ticks.
      const expected=Math.min(28,4+(time-250)*.001/dt)
      assert.ok(Math.abs(view.poseTime-expected)<1e-8)
      if(view.projected?.next){
        assert.equal(view.steps,21)
        assert.ok(view.projected.id<view.projected.next.id)
        partial=true
      }
      previous=view.poseTime
    }
    assert.ok(partial)
    assert.equal(previous,28)
    assert.equal(view.upcomingSkin,undefined)
    assert.equal(live(),undefined)
  }finally{
    for(const f of restore.reverse())f()
  }
})

test('light and realtime modes apply to both cars and leave the detailed run intact',()=>{
  const config={model:'su7',test:3,target:'su7',mode:'opposed',kmh:50,overlap:1,auto:true}
  const input={auto:true,drive:0,brake:0,steer:0}
  const reference=new Run(config)
  for(let i=0;i<48;i++)reference.step(input)
  for(const mode of ['lite','realtime']){
    const fast=new Run({...config,[mode]:true})
    for(let i=0;i<48;i++)fast.step(input)
    for(const id of ['car','other']){
      const c=fast[id],original=reference[id]
      assert.ok(c.lite&&c.debris.lite)
      assert.equal(c.realtime,mode==='realtime')
      assert.ok(!original.realtime)
      assert.ok(!original.lite&&!original.debris.lite)
      assert.equal(c.steps,48)
      assert.equal(c.s,original.s)
      assert.equal(c.v,original.v)
      c.debris.burst({x:0,y:.5,z:0,nx:1,nz:0},12,[['glass',100],['dust',12],['spark',12]],80)
      assert.ok(c.debris.items.length>0&&c.debris.items.length<=12)
      assert.ok(c.debris.items.every(p=>p.hot||p.dust))
    }
  }
})

test('presentation follows spin and chip identities without feeding an interpolated pose into a solver',()=>{
  const c=new Vehicle('su7',0,0),copy=new Vehicle('su7',0,0)
  const w=c.wheels[0]
  w.spin=2*Math.PI-.2;w.omega=36
  c.steps=25;c.s=0
  c.debris.items=[1,2].map(serial=>({x:serial,serial,key:'paint',life:Infinity}))
  const a=structuredClone(snapshot(c))
  w.spin=.2
  c.steps=29;c.s=1
  c.debris.items=[{x:4,serial:2,key:'paint',life:Infinity},{x:20,serial:3,key:'glass'}]
  const b=structuredClone(snapshot(c)),mem={}
  const mid=between(c,a,b,.5,mem)
  present(copy,mid)
  assert.equal(copy.steps,25)
  assert.equal(copy.s,.5)
  assert.ok(Math.abs(copy.wheels[0].spin-2*Math.PI)<1e-10)
  assert.deepEqual(copy.debris.items.map(p=>[p.serial,p.x]),[[1,1],[2,3]])
  assert.equal(copy.debris.items[1].life,Infinity)
  assert.equal(between(c,a,b,0,mem),a)
  assert.equal(between(c,a,b,1,mem),b)
  assert.equal(c.s,1)
  assert.equal(c.steps,29)
  assert.equal(c.wheels[0].spin,.2)
  assert.deepEqual(snapshot(c).data,b.data)
  assert.equal(a.data[2],0)
})

test('all fragment channels survive the display tape and a shrinking particle list',()=>{
  const a=new Vehicle('su7'),b=new Vehicle('su7')
  const p={x:1,y:2,z:3,size:.03,h:.01,breadth:.02,age:2,life:Infinity,variant:4,
    pitch:.4,yaw:.5,roll:.6,tint:.76,vx:7,vy:-8,vz:9,serial:21,key:'steel'}
  a.debris.items=[{...p,key:'spark',serial:20},p]
  present(b,snapshot(a))
  assert.deepEqual(b.debris.items[1],{...p,dust:false,hot:false})
  a.debris.items=[p]
  present(b,snapshot(a))
  assert.deepEqual(b.debris.items,[{...p,dust:false,hot:false}])
})

test('an unloaded skin clears old strain on replay but still follows its contacts',()=>{
  const car=new Vehicle('formula'),field=new SkinField()
  const rest=new Float32Array([.02,.61,.1, .01,-.04,.1])
  const pos={array:rest.slice(),count:2},marks={array:new Float32Array(2)}
  const part={m:{userData:{}},rest,pos,marks,bind:field.bind(rest)}
  field.seal()
  const fit=new Clearance(worldPlanes([]),wheelShapes(car))
  const active=[false,false,false,false]
  field.update(car,fit,true,active,[])
  field.values.fill(.34);field.base.fill(.22);marks.array.fill(.8)
  field.update(car,fit,false,active,[])
  field.apply(part,fit,car.structure.zones[0],false)
  assert.ok(field.empty)
  assert.ok(!field.values.some(Boolean)&&!field.base.some(Boolean))
  assert.deepEqual(pos.array.subarray(0,3),rest.subarray(0,3))
  near(pos.array[4],.002)
  assert.deepEqual([...marks.array],[0,0])
  field.update(car,fit,true,active,[])
  assert.equal(field.empty,false)
})

test('tumbling pieces retain a proper rotation and do not blend across a release',()=>{
  const c=new Vehicle('su7',0,0),w=c.wheels[0]
  const intact=structuredClone(snapshot(c))
  w.free={x:0,y:.36,z:0,r:[1,0,0,0,1,0,0,0,1]}
  const a=structuredClone(snapshot(c))
  w.free.x=.9;w.free.r=[-1,0,0,0,1,0,0,0,-1]
  c.steps++
  const b=structuredClone(snapshot(c))
  assert.ok(!between(c,intact,a,.9,{}).wheels[0].free)
  const body=between(c,a,b,.5,{}).wheels[0].free
  assert.equal(body.x,.45)
  const {r}=body
  for(let i=0;i<3;i++)for(let j=0;j<3;j++){
    const dot=r[3*i]*r[3*j]+r[3*i+1]*r[3*j+1]+r[3*i+2]*r[3*j+2]
    assert.ok(Math.abs(dot-Number(i===j))<1e-12)
  }
  assert.ok(Math.abs(r[0])<1e-12&&Math.abs(r[2]+r[6])<1e-12)
})

test('a detached panel does not shift the next pose into a neighbour’s vertex buffer',()=>{
  const attr=()=>({array:new Float32Array(3)})
  const meshes=[0,1,2].map(()=>({m:{visible:true,geometry:{attributes:{normal:attr()}}},pos:attr()}))
  const part=v=>[v,v,v,0,1,0]
  const a={order:[0,1,0],used:[12,6],result:[Float32Array.of(...part(1),...part(3)),Float32Array.of(...part(2))]}
  const b={order:a.order,used:[6,6],starts:[-1,0,0],result:[Float32Array.of(...part(5)),Float32Array.of(...part(6))]}
  uploadSkin(meshes,{...a,next:b,t:.5})
  assert.deepEqual(meshes.map(p=>p.pos.array[0]),[1,4,4])
  meshes[0].m.visible=false
  uploadSkin(meshes,b)
  assert.deepEqual(meshes.map(p=>p.pos.array[0]),[1,6,5])
  // A mesh worker can finish a previous shell while the physics stream
  // already shows a missing lamp. The packing still belongs to that shell.
  uploadSkin(meshes,{...a,starts:[0,0,6],sampled:true})
  assert.equal(meshes[0].m.visible,false)
  assert.deepEqual(meshes.slice(1).map(p=>p.pos.array[0]),[2,3])
  meshes[0].m.visible=true
  uploadSkin(meshes,{...b,sampled:true})
  assert.deepEqual(meshes.slice(1).map(p=>p.pos.array[0]),[6,5])
  assert.throws(()=>uploadSkin(meshes,{...b,sampled:true,used:[5,6]}),/分区/)
})
