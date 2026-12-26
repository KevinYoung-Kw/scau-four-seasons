// SPDX-License-Identifier: MIT
// node --test tools/gamekit/test_contacts.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readFileSync} from 'node:fs'
import {Vehicle,dt,testCourse} from '../../engine/src/physics/track/vehicle.mjs'
import {useTruss,membrane} from '../../engine/src/physics/track/truss.mjs'
import {CrushFace,treadPatch} from '../../engine/src/physics/track/barrier.mjs'
import {base,at} from '../../engine/src/physics/track/loads.mjs'
import {socket,roofDepth,fixedFitting,parentSurface,inside,returnContact,againstWheel,returnChip,treadSpeed} from '../../engine/src/physics/track/owner.mjs'
import {islandContacts,islandPair} from '../../engine/src/physics/track/islands.mjs'
import {gap} from '../../engine/src/physics/track/envelope.mjs'
import {carrierShape,joint,partsStep} from '../../engine/src/physics/track/release.mjs'
import {Cohesion} from '../../engine/src/physics/track/cohesion.mjs'
import {RigidContact} from '../../engine/src/physics/track/tumble.mjs'
import {Debris,particleContact,particlePlanes} from '../../engine/src/physics/track/debris.mjs'
import {chipSolid,chipPose,chipBounds,chipFoot,variants} from '../../engine/src/physics/track/chip.mjs'
import {Creases} from '../../engine/src/physics/track/crease.mjs'
import {patchBand,press,fittingContacts} from '../../engine/src/physics/track/interlock.mjs'
import {worldPlanes} from '../../engine/src/physics/track/contact.mjs'

const wasm=process.env.WUSHAN_TEST_SOLVER==='truss'
if(wasm)useTruss(new WebAssembly.Module(readFileSync(join(process.env.WUSHAN_TEST_TRACK,'space.wasm'))))
const identity=[1,0,0,0,1,0,0,0,1]
const near=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<tol,`${a} != ${b}`)
function block(x=.02,y=.02,z=.02){
  const points=[]
  for(const i of [-x,x])for(const j of [-y,y])for(const k of [-z,z])points.push([i,j,k])
  return {size:[2*x,2*y,2*z],points,cloud:points.flat()}
}
function fixture(shape=block()){
  const f=new RigidContact(1,[.022,.022,.022],shape.points,identity.slice(),[])
  return Object.assign(f,{shape,recovery:.1,rollingGap:.1,floorY:.002})
}
function tyre(x=0,y=.35,z=0){
  return {x,y,z,a:1,b:0,c:0,radius:.35,half:.13,w:{dy:0,omega:0}}
}

test('a straddling wheel loads the entire patch with exactly one impulse',()=>{
  const face=new CrushFace(testCourse)
  const pads=face.walls.filter(w=>w.load)
  const q=treadPatch(pads,face.x,93.65,1,0,.14,.375)
  assert.ok(q&&q.depth>.02&&q.depth<.05)
  q.push(312,13)
  const forces=face.cells.map(c=>c.impulse)
  near(forces.reduce((s,v)=>s+v),312)
  assert.equal(forces.filter(v=>v>0).length,4)
  for(let i=0;i<4;i++)near(forces[i],forces.at(-1-i))
  face.step(dt)
  assert.ok(face.peak>0)
  assert.equal(treadPatch(pads,face.x+1,93.99,1,0,.14,.375),null)
  assert.equal(treadPatch(pads,face.x,93.59,1,0,.14,.375),null)
})

test('a narrow shoulder strip is hit even when the hub misses that strip',()=>{
  const face=new CrushFace(testCourse)
  const pads=face.walls.filter(w=>w.load)
  const a=.993,b=.098
  const q=treadPatch([pads[1]],28.36,93.66,a,b,.141,.375)
  assert.ok(q&&q.depth>0)
  near(q.depth,treadPatch([pads[6]],28.64,93.66,a,-b,.141,.375).depth)
  assert.equal(treadPatch([pads[0]],28.36,93.66,a,b,.141,.375),null)
})

test('real fragment support is used even without a dense surface cloud',()=>{
  const shape=block(.32,.05,.018),out={}
  delete shape.cloud
  const f=fixture(shape)
  near(gap(f,shape,1,1,-1,0,out),-.388)
  near(out.i,-.32);near(out.j,-.05);near(out.k,.018)
})

test('a detached rail cannot run between two wheel samples or between spokes',()=>{
  const shape=block(.34,.006,.012)
  const f=fixture(shape),w=tyre(),hit={}
  f.y=w.y;f.z=.33
  assert.ok(shape.points.every(([x])=>Math.abs(x)>w.half))
  const d=againstWheel(f,shape,[w],.005,hit)
  near(d,.037);near(hit.c,1)
  f.z+=d+.0001
  near(againstWheel(f,shape,[w],.005,hit),0)
})

test('a tyre resting on a flake leaves a tangential escape along the road',()=>{
  const f=fixture(block(.033,.016,.026)),w=tyre(),h={}
  f.x=.12;f.y=.018
  const depth=againstWheel(f,f.shape,[w],.002,h,.002)
  assert.ok(depth>0&&h.b>=-1e-6)
  f.x+=h.a*depth;f.y+=h.b*depth;f.z+=h.c*depth
  near(againstWheel(f,f.shape,[w],.001,h),0)
  w.a=0;w.b=1;w.y=.132
  f.x=f.z=0
  const slide=againstWheel(f,f.shape,[w],.002,h,.002)
  assert.ok(slide>0&&Number.isFinite(slide)&&h.b>=-1e-6)
})

test('a stopped wheel cannot launch a loose clip at chassis speed',()=>{
  const w=tyre(1,.35,-3)
  Object.assign(w,{vz:-19,bed:0});Object.assign(w.w,{prevX:1,prevS:3})
  near(treadSpeed(w,{a:0,b:0,c:-1},dt),0)
  w.w.prevS-=dt*4
  near(treadSpeed(w,{a:0,b:0,c:-1},dt),4)
})

test('a part leaves a moving socket once and can still hit it on its return',()=>{
  const owner={planes:[{a:1,b:0,c:0,d:0,shell:0}],radius:3,
    body:{x:0,y:0,z:0,vx:8,vy:0,vz:0,wx:0,wy:0,wz:0}}
  const f=fixture()
  f.x=.003;f.y=.4
  returnContact(owner,f,dt,[])
  near(f.vx,0);near(f.x,.023)
  f.x=.12
  returnContact(owner,f,dt,[])
  f.x=.019;f.vx=-1;f.rest=true
  returnContact(owner,f,dt,[])
  assert.ok(f.vx>0&&!f.rest)
})

test('a loose fitting sees a yawed, pitching, shortened body and open floor',()=>{
  const car=new Vehicle('su7',27,96)
  car.yaw=.79;car.pitch=-.06;car.roll=.12
  const position=(x,y,z)=>at(base(car),x,y,z)
  const before=parentSurface(car),hit={}
  const test=(surf,x,y,z)=>inside(surf,position(x,y,z),null,.002,hit)
  assert.ok(test(before,0,.41,-2.16)>0)
  near(test(before,.1,.04,0),0)
  near(test(before,0,1.69,.12),0)
  for(const rail of car.structure.zones[0].rails)rail.bend=.66
  car.steps++
  const after=parentSurface(car)
  assert.notEqual(before,after)
  near(test(after,0,.41,-2.16),0)
  assert.ok(test(after,0,.42,0)>0)
})

test('a resting chip wakes up when the original vehicle touches it again',()=>{
  const car=new Vehicle('su7'),o=parentSurface(car)
  const p={...at(base(car),.97,.42,0),vx:-2,vy:0,vz:0,bounce:.2,spin:1,grounded:true,asleep:true}
  const hit={}
  assert.ok(returnChip(o,p,.023,hit,dt))
  assert.ok(!p.asleep&&!p.grounded&&p.vx>0)
  assert.ok(inside(o,p,null,.023,hit)<1e-7)
})

test('lost optics do not keep supporting the remaining carrier',()=>{
  const cells=[[-.4,0,0],[.1,0,0],[.2,.1,0]].map((center,i)=>({
    ...block(.03,.01,.02),center,fraction:[.28,.18,.54][i]
  }))
  const j={spec:{cells},pieces:cells.map((q,i)=>({local:q.center,held:i!==0}))}
  const f=carrierShape(j)
  near(f.fraction,.72)
  near(f.center[0],.175);near(f.center[1],.075)
  near(j.pieces[1].local[0],-.075)
  near(cells[1].center[0],.10)
  assert.ok(f.size[0]<.22)
  for(const q of j.pieces)q.held=false
  assert.equal(carrierShape(j),null)
})

test('concentrated shear only severs loaded bridges, within its work budget',()=>{
  const spec={flexible:true,material:'trim',cells:[-.28,0,.28].map(x=>({center:[x,0,0]})),
    seams:[{a:0,b:1,span:.17},{a:1,b:2,span:.17}]}
  const net=new Cohesion(spec)
  const profile=[0,1,2].map(()=>({dx:.13,dy:0,ds:0}))
  net.shear(profile,50,1)
  near(net.work,0)
  profile[0].ds=.2
  net.shear(profile,1.3,2)
  near(net.work,1.3)
  assert.equal(net.bonds.cuts,0)
  net.shear(profile,11,3)
  near(net.work,net.bonds.edges[0].strength)
  assert.deepEqual([...net.bonds.islands().values()],[[0],[1,2]])
  net.shear(profile,1000,4)
  assert.equal(net.bonds.cuts,1)
})

test('each chip has a closed, oriented volume and uses its actual floor support',()=>{
  for(const key of ['glass','lens','steel','paint','carbon','trim','rubber']){
    for(let id=0;id<variants;id++){
      const g=chipSolid(key,id),edges=new Map()
      assert.ok(g.volume>0)
      for(const [a,b,c] of g.faces){
        const v=g.points[a],u=g.points[b],w=g.points[c]
        const normal=(u[2]-v[2])*(w[0]-v[0])-(w[2]-v[2])*(u[0]-v[0])
        if(v[0]===0&&v[2]===0)assert.ok(normal*v[1]>0)
        for(const [i,j] of [[a,b],[b,c],[c,a]]){
          const label=i+'-'+j
          edges.set(label,(edges.get(label)||0)+1)
        }
      }
      for(const [label,n] of edges){
        assert.equal(n,1)
        assert.equal(edges.get(label.split('-').reverse().join('-')),1)
      }
      const p={key,variant:id,size:.047,breadth:.013,h:.002,density:1234}
      chipBounds(p)
      for(let i=0;i<40;i++){
        p.pitch=i*.27;p.roll=i*.51
        const low=chipFoot(p)
        let actual=Infinity
        for(const [x,y,z] of g.points){
          const h=x*p.size*Math.sin(p.roll)+y*p.h*Math.cos(p.roll)
          actual=Math.min(actual,h*Math.cos(p.pitch)-z*p.breadth*Math.sin(p.pitch))
        }
        near(low,-actual,1e-10)
        assert.ok(low<=p.radius+1e-8)
      }
    }
  }
})

test('debris replay, ground contact, energy budget and settled height agree',()=>{
  const run=()=>{
    const car=new Vehicle('su7',0,40),debris=new Debris('qa')
    const origin={x:4,y:.31,z:-40,vx:0,vy:0,vz:0,nx:0,nz:1}
    const material=['glass','lens','trim','paint','carbon','steel','rubber']
    debris.burst(origin,17,material.map(k=>[k,11]),.31)
    assert.ok(debris.dissipation<=.31000001)
    assert.equal(debris.items.length,77)
    const env={height:()=>0,walls:[],wheels:[]}
    let observed=false,rest=0
    for(let i=0;i<710;i++){
      car.steps++
      debris.step(car,dt,env)
      for(const p of debris.items){
        assert.ok(Number.isFinite(p.x+p.y+p.z+p.vy+p.roll+p.mass))
        assert.ok(p.y-chipFoot(p)>-.00001)
        if(!p.grounded&&Math.abs(p.spin)>1)observed=true
        if(i===709&&p.asleep)rest++
      }
    }
    assert.ok(observed&&rest>65)
    return debris.items.map(p=>[p.key,p.variant,p.x,p.y,p.z,p.roll,p.pitch,p.yaw])
  }
  assert.deepEqual(run(),run())
})

test('the full panel triangle clears a moving solid even across a material seam',()=>{
  const car=new Vehicle('su7'),f=fixture(block(.026,.07,.02))
  f.y=.44;f.z=-2
  car.joints=[{failed:true,spec:{...f.shape,material:'trim'},body:f}]
  const list=fittingContacts(car)
  assert.equal(list.length,1)
  const p=Float32Array.from([-.15,.45,-2,.15,.45,-2,0,.42,-2,0,.42,-2])
  const position={count:4,getX:i=>p[3*i],getY:i=>p[3*i+1],getZ:i=>p[3*i+2]}
  const c=new Creases(position,Uint32Array.of(0,1,2))
  c.bindPly(p,1.047,.00042);c.backing=1
  const plane=worldPlanes([])
  if(wasm)assert.ok(membrane(p,c,plane,[],true,null,list))
  else{
    const band=patchBand(c,p,list)
    assert.ok(press(c,p,band)>0)
  }
  for(let j=0;j<3;j++)near(p[6+j],p[9+j])
  assert.ok(list[0].planes.some(({a,b,c,h})=>[0,3,6].every(i=>a*p[i]+b*p[i+1]+c*p[i+2]>h-1e-6)))
})

test('motion of a neighbouring car wakes a sleeping fitting on the first step',()=>{
  const f=fixture(block(.04,.02,.1))
  Object.assign(f,{x:0,y:.023,z:0,rest:true,quiet:.3})
  const frame=x=>worldPlanes([],[{bottom:0,top:1,
    points:[{x:-1,s:-1},{x,s:-1},{x,s:1},{x:-1,s:1}]}])
  f.plane=frame(-.06)
  f.step(dt,()=>0,.35)
  assert.ok(f.rest)
  for(let i=1;i<=110;i++){
    const front=-.046+i*.001
    f.plane=frame(front)
    f.peerGap=.01
    const old=f.x
    f.step(dt,()=>0,.35)
    assert.ok(f.x-old<.002)
    near(gap(f,f.shape,1,0,0,-front-.006),0,1e-6)
  }
})

test('a loose wheel can tip onto a plate resting on the road',()=>{
  const f=fixture(block(.07,.02,.04))
  Object.assign(f,{x:0,y:.022,z:0})
  const w=tyre(0,.171)
  w.a=0;w.b=1
  const b=w.w.free=fixture()
  b.y=w.y;b.vy=-.48
  const before=b.vy,low=f.y
  const owner={planes:[],body:{x:10,y:0,z:0},radius:1}
  returnContact(owner,f,dt,[w])
  assert.ok(b.vy>before)
  assert.ok(w.y>=.042+w.half)
  near(w.y,b.y)
  near(f.y,low);near(f.x,0);near(f.z,0)
  near(againstWheel(f,f.shape,[w],.004,{}),0)
})

test('a loose strip sees an attached fitting separately from the floor pan',()=>{
  const f=fixture(block(.09,.025,.02))
  f.y=.524;f.fixedGap=.09
  const body={x:0,y:.48,z:0,r:identity,vx:0,vy:0,vz:0}
  const support=fixedFitting(body,block(.17,.03,.09))
  const owner={planes:[],body:{x:10,y:0,z:0},radius:1,fixed:[support]}
  assert.ok(inside(support,f,f.shape,.003,{})>.01)
  returnContact(owner,f,dt,[])
  near(inside(support,f,f.shape,.0025,{}),0)
  near(f.y,.538)
})

test('neighbouring absorber strips never trap grit at an internal seam',()=>{
  const face=new CrushFace(testCourse)
  const plane=particlePlanes(face.walls)
  const hit={}
  const d=particleContact(plane,face.x,.53,-94.025,.026,hit)
  near(hit.a,0);near(hit.b,0);near(hit.c,1)
  near(d,.051)
  near(particleContact(plane,face.x,.53,-94.025+d,.026,hit),0)
  for(const q of face.cells)q.move(.12)
  near(particleContact(plane,face.x,.53,-94.025,.026,hit),0)
})

test('angled facets and grounded fragments use the same mass and oriented supports',()=>{
  const p={key:'trim',variant:3,size:.045,breadth:.02,h:.002,density:1050,
    x:0,y:.002,z:0,pitch:0,yaw:0,roll:0}
  chipBounds(p)
  for(let i=0;i<29;i++){
    p.yaw=i*.86;p.roll=i*.91;p.pitch=i*1.05
    const f=chipPose(p,null)
    near(gap(f,f.shape,0,1,0,-.2)+.2,p.y-chipFoot(p))
    near(f.shape.radius,p.radius)
  }
  const a=chipPose(p,null)
  const b=chipPose({...p,solid:undefined},null)
  assert.notEqual(a,b)
  assert.deepEqual(a,b)
})

test('a backing panel remains behind the cover under repeated loading',()=>{
  const car=new Vehicle('su7'),f=fixture(block(.01,.12,.071))
  f.y=.4;f.z=-2
  car.joints=[{failed:true,spec:{...f.shape,material:'trim'},body:f}]
  const list=fittingContacts(car)
  const p=Float32Array.from([-.008,.4,-2,.008,.41,-2,0,.48,-2])
  const position={count:3,getX:i=>p[3*i],getY:i=>p[3*i+1],getZ:i=>p[3*i+2]}
  const c=new Creases(position,Uint32Array.of(0,1,2))
  c.bindPly(p,1.047,.00042);c.backing=4
  if(wasm)assert.ok(membrane(p,c,worldPlanes([]),[],true,null,list))
  else{
    const band=patchBand(c,p,list)
    for(let i=0;i<5;i++)press(c,p,band)
  }
  for(const k of [2,5,8])assert.ok(p[k]>-1.93)
  near(p[0],-.008)
})

test('a freed assembly and an adjacent car exchange one dissipative impulse',()=>{
  const a=fixture(block(.049,.03,.03)),b=fixture(block(.04,.027,.025))
  Object.assign(a,{x:-.047,y:.51,vx:3.7})
  Object.assign(b,{x:.039,y:.51,im:.5,vx:-.64})
  const pose=f=>({failed:true,spec:{material:'trim'},body:f})
  const cars=[{speed:0,joints:[pose(a)]},{speed:0,joints:[pose(b)]}]
  const env={walls:[],height:()=>0,wheels:[]}
  const momentum=()=>a.vx/a.im+b.vx/b.im
  const energy=()=>[a,b].reduce((e,f)=>e+(f.vx**2+f.vy**2+f.vz**2)/f.im+
    (f.wx**2+f.wy**2+f.wz**2)*.022,0)
  const u=momentum(),e=energy()
  assert.ok(islandPair({f:a},{f:b}).depth>0)
  islandContacts(cars,env,dt)
  assert.ok(a.vx<3.7&&b.vx>-.64)
  near(momentum(),u)
  assert.ok(energy()<e)
  assert.equal(islandPair({f:a},{f:b},.001),null)
  assert.ok(cars.some(c=>c.partsMoving))
  const v=b.vx
  islandContacts(cars,env,dt)
  near(b.vx,v)
})

test('a settling piece cannot push its neighbour below the asphalt',()=>{
  const a=fixture(),b=fixture()
  a.y=.022;b.y=.057;b.vy=-.24
  const joints=[a,b].map(body=>({failed:true,spec:{material:'trim'},body}))
  const car={speed:0,joints}
  for(let k=0;k<4;k++)islandContacts([car],{walls:[],wheels:[],height:()=>0},dt)
  near(a.y,.022)
  assert.ok(b.y>=a.y+.04)
})

test('a loose cowl loads a live wing and the node reactions balance',()=>{
  const f=fixture(block(.03,.04,.02))
  f.x=.057;f.y=.42;f.vx=-3
  const nodes=block(.03,.03,.026).points.map(([x,y,z])=>({
    x,y:y+.42,z,vx:0,vy:0,vz:0,mass:.23
  }))
  const wing={nodes,hit:{rest:true,quiet:1}}
  const car={speed:0,joints:[{failed:true,spec:{material:'carbon'},body:f}],foil:{spans:[wing]}}
  const momentum=()=>f.vx/f.im+nodes.reduce((s,n)=>s+n.vx*n.mass,0)
  const old=momentum()
  islandContacts([car],{walls:[],height:()=>0,wheels:[]},dt)
  assert.ok(f.vx>-3)
  assert.equal(wing.hit.rest,false)
  assert.ok(nodes.some(n=>n.vx<0))
  near(momentum(),old)
  assert.ok(f.x>.057)
})

test('the inboard duct follows the hub without widening the tread at the road',()=>{
  for(const side of [-1,1]){
    const h=tyre(0,.37),f=fixture(block(.012,.01,.008))
    Object.assign(h.w,{side,duct:0,guard:[.254,.251]})
    f.x=-side*.224;f.y=.37
    const hit={}
    near(againstWheel(f,f.shape,[h],0,hit),.042)
    near(hit.a,-side)
    h.w.duct=.06
    near(againstWheel(f,f.shape,[h],0,hit),0)
    h.w.duct=0;f.y=.039
    near(againstWheel(f,f.shape,[h],0,hit),0)
    f.y=.37;f.x=side*.224
    near(againstWheel(f,f.shape,[h],0,hit),0)
  }
})

test('a paint flake skims the housing even outside the load-bearing hull',()=>{
  const lens=fixedFitting({x:.9,y:.71,z:-1.9,r:identity,vx:0,vy:0,vz:0},block(.154,.049,.043))
  const owner={body:{x:0,y:.57,z:0},radius:.5,planes:[],fixed:[lens]}
  const p={x:.9,y:.76,z:-1.9,vx:1,vy:-.3,vz:0,spin:3,bounce:.1,age:.32,grounded:false}
  assert.ok(returnChip(owner,p,.004,{},dt))
  near(inside(lens,p,null,.004,{}),0)
  assert.ok(p.vy>0&&p.vy<.3)
  near(p.vx,1)
  const y=p.y
  assert.equal(returnChip(owner,p,.004,{},dt),false)
  near(p.y,y)
})

test('the upper contact follows a folded bonnet and leaves its underside open',()=>{
  const n=(x,s)=>({x,y:.76,s,dx:0,dy:s===2?.089:.04,ds:0})
  const lid={cols:2,nodes:[n(-.8,1),n(.8,1),n(-.8,2),n(.8,2)]}
  const frame={r:identity,x:0,y:0,z:0}
  const owner={planes:[],radius:.12,lid,frame,body:{...frame,vx:0,vy:0,vz:0,wx:0,wy:0,wz:0}}
  const p={x:.27,y:.82,z:-1.5,vx:0,vy:-1,vz:0,bounce:.13,spin:7,age:.1}
  assert.ok(returnChip(owner,p,.004,{},dt))
  assert.ok(p.y>.824&&p.vy>0&&p.vz>0)
  p.y=.44
  assert.equal(returnChip(owner,p,.004,{},dt),false)
  near(p.y,.44)
  for(const q of lid.nodes)q.dy+=.1
  p.y=.92
  assert.ok(returnChip(owner,p,.004,{},dt))
  assert.ok(p.y>.925)
})

function chip(pose){
  const p={key:'trim',density:990,variant:1,size:.007,h:.001,breadth:.004,
    x:0,y:.45,z:0,vx:0,vy:0,vz:0,roll:0,pitch:0,yaw:0,spin:3,
    contacts:0,bounce:.2,age:.11,...pose}
  chipBounds(p)
  return p
}
const road={height:()=>0,wheels:[],walls:[]}

test('a separating face hint cannot hide a later impact or change a tie',()=>{
  const body={x:0,y:0,z:0}
  const planes=[
    {a:1,b:0,c:0,d:-1,shell:0},
    {a:0,b:1,c:0,d:-1,shell:0}
  ]
  const owner={body,planes,radius:5},hit={},p=chip({x:.98,y:1.05})
  assert.equal(inside(owner,p,null,.01,hit,p),0)
  assert.equal(p.lastFace,1)
  // Move the second plane. Its old separating face was a miss, but
  // the chip is now inside both planes and the first one wins a tie.
  planes[1].d=-1.125
  p.x=1-.015625
  p.y=1.125-.015625
  near(inside(owner,p,null,0,hit,p),.015625)
  assert.equal(hit.face,0)
  planes.length=1
  p.lastFace=1
  near(inside(owner,p,null,0,hit,p),.015625)
  assert.equal(hit.face,0)
})

test('chip sweeps straddling a bin wrap still hit the near edge of a plate',()=>{
  for(const start of [-8,0,8])for(const span of [.06,.13]){
    const plate=fixture(block(.002,.08,.08))
    plate.y=.45;plate.x=start+.007
    const p=chip({ox:start-span,oy:.45,oz:0,x:start+span,vx:2*span/dt})
    const joints=[{failed:true,spec:{material:'trim'},body:plate}]
    islandContacts([{speed:0,joints,debris:{items:[p]}}],road,dt)
    assert.ok(p.x<plate.x-.005&&p.vx<0)
    assert.equal(p.contacts,1)
  }
})

test('a chip that crosses both sides of a detached plate returns to its entry side',()=>{
  const plate=fixture(block(.002,.08,.08))
  plate.y=.45
  const a=chip({ox:-.041,oy:.45,oz:0,x:.039,vx:.08/dt})
  const b=chip({ox:.041,oy:.45,oz:0,x:-.039,vx:-.08/dt})
  const c=chip({ox:-.041,oy:.58,oz:0,x:.039,y:.58,vx:.08/dt})
  const joints=[{failed:true,spec:{material:'trim'},body:plate}]
  islandContacts([{speed:0,joints,debris:{items:[a,b,c]}}],road,dt)
  assert.ok(a.x<-.005&&b.x>.005)
  assert.ok(a.vx<0&&b.vx>0)
  near(c.vx,.08/dt)
  near(c.x,.039)
  near(plate.vx,0)
  assert.equal(a.contacts,1)
})

test('chip contact travels with a free flap, even with no rigid fitting left',()=>{
  const nodes=block(.16,.003,.073).points.map(([x,y,z])=>({
    x,y:y+.45,z,vx:0,vy:1.2,vz:0,mass:.1
  }))
  const wing={nodes,hit:{rest:false,quiet:0}}
  const a=chip({oy:.49,ox:0,oz:0,y:.436,vy:-19})
  const b=chip({oy:.475,ox:0,oz:0,y:.482,vy:2.52})
  const car={speed:32,joints:[],foil:{spans:[wing]},debris:{items:[a,b]}}
  islandContacts([car],road,dt)
  assert.ok(a.y>.453&&a.vy>1.2&&a.vy<6)
  near(b.vy,2.52)
  near(b.y,.482)
})

test('a loose strip catches on the opposing car after leaving its original shell',()=>{
  const f=fixture(block(.2,.06,.05))
  f.y=.51
  const car=new Vehicle('su7')
  const frame=base(car)
  const a=at(frame,0,.51,-1.7)
  Object.assign(f,a)
  assert.equal(fittingContacts(car).length,0)
  car.nearby=[{fittings:[{failed:true,spec:{...f.shape,material:'trim'},body:f}]}]
  const list=fittingContacts(car)
  assert.equal(list.length,1)
  assert.ok(list[0].z0<-1.74&&list[0].z1>-1.66)
})

test('cracked lamps remain a pair of mounted housings when cars close the gap',()=>{
  function vehicle(sign){
    const a={x:0,y:.44,z:sign*.026,r:identity,held:true}
    const b={x:0,y:.61,z:sign*.026,r:identity,held:true}
    const spec={material:'lamp',cells:[block(.048,.026,.032),block(.046,.034,.032)]}
    const j={spec,failed:true,pieces:[a,b],previous:{vx:0,vy:0,vz:0}}
    return {speed:0,x:0,s:-2*sign,joints:[j],debris:{items:[chip({y:.9})]}}
  }
  const a=vehicle(1),b=vehicle(-1)
  islandContacts([a,b],road,dt)
  for(const c of [a,b]){
    const [p,q]=c.joints[0].pieces
    near(p.z,q.z)
    near(p.y,.44);near(q.y,.61)
    assert.ok(Math.abs(p.z)>.032)
    assert.ok(p.held&&q.held)
  }
})

function tornLamp(work){
  const spec={key:'test-light',material:'lamp',kg:1,size:[.4,.15,.09],center:[0,.66,-1.7],
    cells:[
      {...block(.04,.04,.04),center:[-.12,0,0],fraction:.5,optic:1},
      {...block(.04,.04,.04),center:[.12,0,0],fraction:.5,housing:true}
    ]}
  const j=joint(spec),car=new Vehicle('su7')
  car.joints=[j]
  j.failed=true
  j.pieces=spec.cells.map(c=>({held:true,local:c.center,offset:c.center,d:.1,seam:.45,opening:0}))
  j.event={fragments:1,cover:0,optics:0,held:false,carrier:true}
  for(const tab of j.tabs)j.graph.cut(tab,0)
  j.body=fixture(block(.16,.04,.04))
  Object.assign(j.body,{x:9,y:1,lamp:true,contactWork:work,localHit:[-.12,0,0]})
  return {car,j,advance(n){
    while(n-->0){partsStep(car,dt,road);car.steps++}
  }}
}

test('a torn but unloaded headlight keeps its projectors and cannot accumulate work at rest',()=>{
  for(const work of [0,.4,8]){
    const {j,advance}=tornLamp(work)
    advance(60)
    near(j.event.seamWork||0,work)
    assert.equal(j.event.fragments,1)
    assert.ok(j.body&&j.pieces.every(p=>p.held))
  }
})

test('a secondary strike opens the loaded projector first, with no duplicate mass or kick',()=>{
  const {j,advance}=tornLamp(18)
  advance(1)
  assert.ok(j.pieces[0].held&&j.pieces[0].opening>0)
  assert.ok(j.pieces[1].held&&!j.pieces[1].opening)
  advance(21)
  const [a,b]=j.pieces
  assert.ok(!a.held&&b.held)
  assert.equal(j.event.optics,1)
  assert.equal(j.event.fragments,2)
  near(j.event.seamWork,18)
  near(1/a.im+1/j.body.im,1)
  near(a.x,9-.12)
  near(b.x,9+.12)
  near(j.body.x,b.x)
  near(a.y,j.body.y,.0001)
  near(a.vx,0)
  near(j.body.vx,0)
})

test('a split leaves no invisible carrier and retains the angular velocity field',()=>{
  const {j,advance}=tornLamp(120)
  let stepped=false
  for(let k=0;k<22&&j.pieces[0].held;k++){
    assert.ok(j.pieces[0].opening<1)
    if(j.pieces[0].opening>.65){
      j.body.wy=1.4
      stepped=true
    }
    advance(1)
    near(j.event.seamWork,120)
  }
  assert.ok(stepped)
  assert.ok(j.pieces[0].vz>0&&j.body.vz<0)
  near(j.pieces[0].vz+j.body.vz,0,.0001)
  advance(21)
  assert.ok(j.spent&&!j.body&&!j.event.carrier)
  assert.equal(j.event.fragments,2)
  assert.equal(j.event.housing,1)
  near(j.pieces.reduce((m,p)=>m+1/p.im,0),1)
})

test('the lamp recess blocks the bonnet and inner flange while leaving a forward exit',()=>{
  const frame={x:0,y:0,z:0,r:identity}
  const lid={cols:2,nodes:[-1,1].map(x=>({x,y:.86,s:2,dy:0,ds:0}))}
  const owner={frame,body:frame,planes:[],radius:4,lid}
  for(const side of [-1,1]){
    const f=fixture()
    f.recess={sill:.49,top:.83,side,width:.9,inner:.48,depth:.43}
    Object.assign(f,{x:side*.67,y:.89,z:-1.97})
    f.slot=socket(owner,f)
    const h={}
    assert.ok(roofDepth(f,.002,h)>.01&&h.b<-.95)
    f.y=.68;f.x=side*.17
    assert.ok(roofDepth(f,.002,h)>.04&&side*h.a>0&&h.c<0)
    f.z=-2.11
    near(roofDepth(f,.002,h),0)
    f.z=-2.41
    assert.equal(socket(owner,f),null)
    assert.equal(f.recess,null)
  }
})
