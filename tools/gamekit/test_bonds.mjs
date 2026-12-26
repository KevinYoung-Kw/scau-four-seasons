// SPDX-License-Identifier: MIT
// node --test tools/gamekit/test_bonds.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import {pinStress} from '../../engine/src/physics/track/mounts.mjs'
import {Bonds} from '../../engine/src/physics/track/bonds.mjs'
import {sheetDrag,boxDrag} from '../../engine/src/physics/track/aero.mjs'
import {Cluster,freeFlight} from '../../engine/src/physics/track/cluster.mjs'
import {Cohesion,compound,inertiaOf} from '../../engine/src/physics/track/cohesion.mjs'
import {RigidContact} from '../../engine/src/physics/track/tumble.mjs'
import {Vehicle,dt,registerFleet,cars,crashStart} from '../../engine/src/physics/track/vehicle.mjs'
import {profile} from '../../engine/src/physics/track/fleet.mjs'
import {classify,fittings} from '../../engine/src/physics/track/fixtures.mjs'
import {Foil} from '../../engine/src/physics/track/foil.mjs'

const near=(a,b,tol=1e-9)=>assert.ok(Math.abs(a-b)<tol,`${a} != ${b}`)

test('parallel lugs and alternate paths survive until the last connection tears',()=>{
  const b=new Bonds(['frame','A','B','C','D'])
  const first=b.join('frame','A'),second=b.join('frame','A')
  const seam=b.join('A','B')
  b.join('A','C')
  const tie=b.join('C','B')
  b.join('D','B')
  assert.equal(b.owner('D'),'frame')
  assert.ok(b.cut(first,12))
  assert.equal(b.cut(first,13),false)
  assert.equal(first.step,12)
  assert.equal(b.owner('D'),'frame')
  b.cut(second,18)
  assert.deepEqual([...b.islands().values()],[['frame'],['A','B','C','D']])
  b.cut(seam,19)
  assert.equal(b.owner('D'),'A')
  b.cut(tie,20)
  assert.deepEqual([...b.islands().values()],[['frame'],['A','C'],['B','D']])
  assert.equal(b.cuts,4)
  assert.throws(()=>b.join('A','Q'))
  assert.throws(()=>b.join('C','C'))
  assert.throws(()=>new Bonds([1,1]))
})
test('fatigue uses the step duration and peak load, independent of iteration count',()=>{
  for(const hz of [180,360,720]){
    const b=new Bonds([0,1,2])
    const e=b.join(0,1,50,.1),brittle=b.join(1,2,100,.5,1.3)
    b.load(e,49,1,0)
    assert.equal(e.damage,0)
    for(let i=1;i<=hz/10;i++){
      for(const load of [68,100,100,54])b.load(e,load,1/hz,i)
      if(i<hz/10)assert.equal(e.off,false)
    }
    assert.equal(e.step,hz/10)
    assert.ok(b.load(brittle,130,1/hz,1))
  }
})
test('overlapping rotation constraints share material space and stop at a cut',()=>{
  const patches=[]
  for(const side of [-1,1]){
    const nodes=[[0,0,0],[.1,.3,0],[.3,0,.3],[.6,.3,.1]].map(([x,y,z])=>
      ({x:side+x,y:y+3,z:z-10,weight:1}))
    patches.push([side,{nodes}])
  }
  const origin=patches[0][1].nodes[0],b=new Bonds([-1,1])
  const e=b.join(-1,1)
  for(const [,g] of patches)g.cluster=new Cluster(g.nodes,origin)
  const [{shape}]=Cluster.connected(b,patches)
  const sum=axis=>shape.nodes.reduce((s,q)=>s+q[axis],0)
  const x=sum('x'),z=sum('z')
  for(const q of shape.nodes)q.y+=q.x<0?.2:-.2
  const y=sum('y')
  for(let i=0;i<14;i++)shape.match(.52)
  near(sum('x'),x);near(sum('y'),y);near(sum('z'),z)
  assert.ok(shape.match(1)<1e-8)
  b.cut(e,31)
  assert.deepEqual(Cluster.connected(b,patches),[])
})

function sample(){
  const cells=[[-.3,-.1,0],[0,.1,-.08],[.29,.22,.12]].map((center,i)=>{
    const points=[]
    for(const x of [-.12,.12])for(const y of [-.06,.06])for(const z of [-.03,.03])
      points.push([x,y,z])
    return {points,cloud:points.flat(),center,size:[.24,.12,.06],fraction:[.25,.5,.25][i]}
  })
  return {cells,material:'trim',kg:2,size:[.84,.44,.26],seamJPerM:80,seams:[
    {a:0,b:1,span:.05,point:[-.18,0,0]},{a:1,b:2,span:.22,point:[.24,.2,.11]}
  ]}
}
function fresh(shape){
  const r=[0,0,-1,0,1,0,1,0,0]
  const f=new RigidContact(.1,[1,1,1],shape.points,r,[])
  return Object.assign(f,{shape,x:5,y:1,z:-3,vx:.4,vy:-1,vz:3,wx:.1,wy:7,wz:2})
}
test('a modest hit separates one seam only and cannot damage a different island',()=>{
  const spec=sample(),net=new Cohesion(spec),twin=new Cohesion(spec)
  assert.ok(net.damage(0,[-.18,0,0],5,1))
  assert.ok(net.work<=5&&net.work>=4)
  net.release(fresh)
  assert.deepEqual(net.bodies.map(f=>f.cells),[[0],[1,2]])
  assert.equal(net.damage(0,[-.18,0,0],500,2),false)
  assert.equal(twin.work,0)
  twin.release(fresh)
  assert.equal(twin.bodies.length,1)
  assert.equal(twin.bodies[0].shape.cloud.length,3*8*3)
  assert.equal(compound(spec,[0]),spec.cells[0])
})
// Evaluate energy and momenta independently from the post-split bodies,
// including off-diagonal moments on an asymmetric cluster.
function balances(spec,bodies){
  const sums=Array(8).fill(0)
  for(const f of bodies){
    const m=1/f.im,x=m*f.vx,y=m*f.vy,z=m*f.vz
    const [a,b,c,d,e,h]=inertiaOf(spec,f.cells,f.shape.center)
    const r=f.r,u=f.wx*r[0]+f.wy*r[3]+f.wz*r[6]
    const v=f.wx*r[1]+f.wy*r[4]+f.wz*r[7],w=f.wx*r[2]+f.wy*r[5]+f.wz*r[8]
    const A=a*u+d*v+e*w,B=d*u+b*v+h*w,C=e*u+h*v+c*w
    const q=[m,x,y,z,r[0]*A+r[1]*B+r[2]*C+f.y*z-f.z*y,
      r[3]*A+r[4]*B+r[5]*C+f.z*x-f.x*z,r[6]*A+r[7]*B+r[8]*C+f.x*y-f.y*x,
      .5*(A*u+B*v+C*w+x*f.vx+y*f.vy+z*f.vz)]
    for(let j=0;j<q.length;j++)sums[j]+=q[j]
  }
  return sums
}
test('secondary fracture preserves mass, momentum, spin, energy and the material pose',()=>{
  const spec=sample(),net=new Cohesion(spec)
  net.release(fresh)
  const before=balances(spec,net.bodies)
  near(before[0],spec.kg)
  const poses=structuredClone(net.pose)
  Object.assign(net.bodies[0],{impact:22,localHit:[0,0,0],contactWork:1000})
  assert.ok(net.afterImpact([],78))
  assert.equal(net.bodies.length,3)
  assert.notEqual(net.bodies[0].r,net.bodies[1].r)
  for(const [i,x] of balances(spec,net.bodies).entries())near(x,before[i])
  for(const [i,p] of net.pose.entries())for(const k of ['x','y','z'])near(p[k],poses[i][k])
  assert.ok(!net.afterImpact([],79))
})
test('a real frictionless landing spends at most the dissipated normal energy once',()=>{
  const spec=sample(),net=new Cohesion(spec)
  net.release(fresh)
  const f=net.bodies[0]
  f.y=0;f.vy=-18
  const energy=balances(spec,[f]).at(-1)
  f.step(dt,()=>0,0,[])
  const delta=energy-balances(spec,[f]).at(-1)
  assert.ok(f.contactWork>0&&f.contactWork<=delta+1)
  net.afterImpact([],2)
  const used=net.work
  assert.ok(used>0&&used<=delta+1)
  net.afterImpact([],2)
  assert.equal(net.work,used)
})
const prototype={
  id:'test-rig',name:'test-rig',kind:'car',mass:970,width:.83,height:1.35,
  nose:1.85,tail:1.83,speed:32,
  wheels:[['A',-.74,.29,-1.2,.09],['B',.74,.29,-1.2,.09],
    ['C',-.74,.29,1.19,.09],['D',.74,.29,1.19,.09]]
}
const mount={key:'box',kg:2.9,mesh:['RearRack','Carrier'],bounds:[[.18,.35,1.44],[.7,.75,1.7]],
  material:'cargo',paired:true,stroke:.17,shock:14,
  anchors:[[.25,.38,1.49],[.66,.38,1.49],[.35,.61,1.49]]}
test('new vehicle recipes bind actual mesh centres, mirror all lugs and work headlessly',()=>{
  const [p]=registerFleet([{...prototype,attachments:[mount]}])
  const rules=fittings(p.id,p)
  assert.deepEqual(profile(p).attachments,p.attachments)
  assert.equal(classify(rules,'Carrier','base',[-330,521,1550],[100,100,100]).key,'box-L')
  assert.equal(classify(rules,'Carrier','base',[330,521,1550],[100,100,100]).key,'box-R')
  assert.equal(classify(rules,'Carrier','base',[-330,521,1050],[100,100,100]),undefined)
  assert.equal(classify(rules,'Hinge','base',[-330,521,1550],[100,100,100]),undefined)
  const a=new Vehicle(p.id),b=new Vehicle(p.id)
  assert.equal(a.joints[0].tabs.length,3)
  near(a.joints[0].spec.anchors[1][0],-.66)
  near(b.joints[1].spec.anchors[1][0],.66)
  assert.notEqual(p.attachments[0].bounds,mount.bounds)
  a.joints[0].graph.cut(a.joints[0].tabs[0],12)
  assert.equal(b.joints[0].graph.cuts,0)
  const hit=crashStart(p.id,1,80)
  for(let i=0;i<500;i++)hit.step()
  assert.ok(hit.events.length>0&&hit.joints.every(j=>j.forces.every(Number.isFinite)))
  const unknown=profile({...prototype,id:'fresh'})
  assert.equal(classify(fittings(unknown.id,unknown),'Headlamp','shell',[320,410,-1500],[160,80,40]).key,'light-R')
})
test('bad mount profiles are rejected before any row replaces a working profile',()=>{
  for(const entries of [[mount,mount],[{...mount,material:'foam'}],[{...mount,anchors:[[1,2,3]]}],
    [{...mount,anchors:[[1,2,3],[1,2,3]]}],[{...mount,bounds:[[0,0,0],[0,0,0]]}],
    [{...mount,kg:660}],[{...mount,stroke:NaN}],[{...mount,shock:0}],
    [{...mount,material:'trim',seamJPerM:-10}],[{...mount,paired:'yes'}],
    [{...mount,mesh:null}],[{...mount,flexible:true}],[{...mount,surface:19}]]){
    assert.throws(()=>registerFleet([{...prototype,id:'pending'},
      {...prototype,id:'bad',attachments:entries}]))
    assert.equal(cars.pending,undefined)
  }
})

// A comparison with the order of magnitude of FIA 2026 C3.18.2, not a
// homologation test. Hold the chassis still. Interpolate between the four
// surrounding top nodes so total force and pitch/roll moments are preserved.
function loadPad(rig,side){
  const g=rig.groups[side],p=g.nodes
  const rows=[],u=(.525-.435)/(.554-.435)
  for(const i of [0,8]){
    const w=i?u:1-u
    const a=p[i+1],b=p[i+3],v=(-.155-a.rz)/(b.rz-a.rz)
    rows.push([a,(1-v)*w],[b,v*w])
  }
  return {read:()=>rows.reduce((val,[n,w])=>val+n.y*w,0),
    load:F=>{for(const [n,w] of rows)n.vy-=dt*w*F/g.mass}}
}
test('a loaded spar transmits bending and recovers after unloading',()=>{
  for(const balanced of [true,false]){
    const car=new Vehicle('formula'),rig=new Foil(car,[])
    const r=loadPad(rig,1),l=loadPad(rig,-1)
    let ref
    for(let tick=0;tick<600;tick++){
      const force=1000*Math.max(0,Math.min(1,(tick-140)/120,(512-tick)/120))
      if(tick===135)ref=[r.read(),l.read()]
      r.load(force)
      if(balanced)l.load(force)
      car.steps++;rig.step(car,dt)
      if(tick>=320&&tick<=380){
        const drop=ref[0]-r.read(),far=ref[1]-l.read()
        assert.ok(drop>.001&&drop<(balanced?.015:.020))
        if(balanced)near(drop,far,.0005)
        else assert.ok(far<-.0005&&Math.abs(far)<drop)
      }
    }
    assert.equal(rig.bonds.cuts,0)
    near(r.read(),ref[0],.001)
    near(l.read(),ref[1],.001)
  }
})

test('a flexible cover samples all its lugs regardless of authoring order',()=>{
  const anchors=[[-1,0,0],[1,0,0],[0,.5,0],[.1,.2,.1]]
  const a={spec:{anchors},pins:[.1,.5,.75,.3]}
  const b={spec:{anchors:anchors.slice().reverse()},pins:a.pins.slice().reverse()}
  near(pinStress(a,0,.5,0),.75)
  near(pinStress(a,.1,.2,.1),.3)
  near(pinStress(a,.6,.45,.2),pinStress(b,.6,.45,.2))
})

// Match the projected area of a thin, one square metre sheet to a box
// with the same planform. A rotating loose panel can cross edge-on.
test('air drag scales with mass and projected area and cannot reverse a fragment',()=>{
  const box=(r,m=1)=>({r,im:1/m,shape:{size:[1,1,.02]},vx:0,vy:0,vz:10})
  const I=[1,0,0,0,1,0,0,0,1],R=[0,0,1,0,1,0,-1,0,0]
  const full=box(I),edge=box(R),heavy=box(I,2),split=box(I)
  boxDrag(full,.1);boxDrag(edge,.1);boxDrag(heavy,.1)
  assert.ok(full.vz<heavy.vz&&heavy.vz<edge.vz&&edge.vz<10)
  for(let i=0;i<10;i++)boxDrag(split,.01)
  near(full.vz,split.vz)
  const nodes=[]
  for(const x of [0,1])for(const y of [0,1])for(const z of [-.01,.01])
    nodes.push({x,y,z,vx:0,vy:0,vz:10})
  sheetDrag(nodes,4,1/8,.1)
  for(const n of nodes)near(n.vz,full.vz)
  const chip=box(I,.00001)
  boxDrag(chip,1)
  assert.ok(chip.vz>0&&chip.vz<.01)
})

test('an unbraced asymmetric assembly carries its linear and angular momentum',()=>{
  const nodes=[]
  for(const ox of [-1,1])for(const oy of [-.2,.2])for(const oz of [-.4,.4]){
    const mass=ox>0?2:1
    const vx=4-oy,vy=3+ox,vz=-6
    // A biased rotation and translation from an internal pin correction.
    const x=ox+dt*(vx+.5*oy),y=oy+dt*(vy-.5*ox+1),z=oz+dt*(vz-1)
    nodes.push({mass,ox,oy,oz,vx,vy,vz,x,y,z,predicted:vx*vx+vy*vy+vz*vz})
  }
  const original=nodes.map(n=>({...n}))
  nodes[0].contact=.002
  freeFlight(nodes,dt)
  near(nodes[2].z,original[2].z)
  nodes[0].contact=0
  freeFlight(nodes,dt)
  for(const p of nodes){
    near((p.x-p.ox)/dt,p.vx)
    near((p.y-p.oy)/dt,p.vy)
    near((p.z-p.oz)/dt,p.vz)
  }
})
