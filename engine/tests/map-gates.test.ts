// SPDX-License-Identifier: MIT
import {preDepot} from './fixtures/preGarage'
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {compile,hash} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import type {Vec} from '../src/content/schema'
import {dist,look,plane} from '../src/kernel/math'
import {ready} from '../src/kernel/physics'
import {World} from '../src/kernel/world'
import type {Cmd} from '../src/kernel/protocol'
import {driver} from '../scripts/qa/path-driver'
import pins from '../scripts/inspection/gates/pins.json'
import arrival from '../scripts/inspection/gates/arrival.json'

await ready()
const def=compile(loadSources('campus'),'campus')
const east='district.huijinggate',west='district.westgate'
function gate(w:World,owner:string){
  const [x,z,deg]=owner===east?[955.423,699.962,-1.3274056219030599]:[-1258.885,-664.865,-150.35673204252282]
  const c=Math.cos(deg*Math.PI/180),s=Math.sin(deg*Math.PI/180)
  return (u:number,v:number,h?:number):Vec=>{
    const a=x+c*u-s*v,b=z-s*u-c*v
    return [a,h??w.physics.stream!.data.height(a,b),b]
  }
}

test('Gates / original characters, archive receipts, compact instancing and plaza identity',()=>{
  function page(site:string,asset:string){
    const raw=readFileSync('public/models/'+asset+'.glb.gz')
    const data=JSON.parse(gunzipSync(readFileSync('content/authoring/districts/'+site+'.json.gz')).toString())
    assert.equal(hash(raw),data.glbSHA256)
    const blob=gunzipSync(raw)
    const gl=JSON.parse(blob.subarray(20,20+blob.readUInt32LE(12)).toString())
    assert(gl.nodes.length<=16&&!gl.images?.some((i:{uri?:string})=>i.uri))
    // The #57 courtyard adds 26 bays, six lights, the lockers and planted
    // stands. No parked demonstration cars or surrounding proxy blocks.
    assert(raw.length<(asset==='huijinggate'?4300000:3000000))
    if(asset==='huijinggate'){
      // A driver's home key can say "open" while the exported mesh
      // spans the whole lane. Verify the projected geometry itself.
      const folded=data.objects.filter((o:{mesh:string})=>o.mesh.includes('.Fold'))
      assert.equal(folded.length,92)
      for(const o of folded)assert(o.bounds[1][0]<952.2,o.mesh)
      // The TS-011 tree frame starts at local X 10.86. Check all
      // shelf legs at their actual world locations, including the far end.
      const legs=data.objects.find((o:{mesh:string})=>o.mesh==='E01.TakeawayRack.rack_rubber')
      assert(legs&&legs.bounds[1][0]<966.03)
      const plan=JSON.parse(readFileSync('content/lighting/huijinggate.json','utf8'))
      assert.equal(plan.sha256,data.glbSHA256)
      assert(plan.parts.some((p:{source:string;faces:number})=>p.source.endsWith('.BlueLights.glow_lamp')&&p.faces===72))
      const {pivots,pose}=data.access
      assert.equal(Object.keys(pivots).length,53)
      assert.deepEqual(Object.keys(pose).filter(k=>!pose[k]).sort(),['boothE','boothW'])
      assert.equal(new Set(data.objects.map((o:{id:string})=>o.id)).size,data.objects.length)
      const mapped=new Set(data.objects.map((o:{joint?:string})=>o.joint).filter(Boolean))
      assert.deepEqual(mapped,new Set(Object.keys(pivots)))
      assert.equal(gl.nodes.length,9)
    }
    const rows=data.objects as {name:string;source:string;mesh:string;sha256:string;triangles:number;draw:{instance?:number}[]}[]
    assert(rows.every(s=>/^[a-f0-9]{64}$/.test(s.sha256)))
    return rows
  }
  const a=page('taishan-huijinggate','huijinggate'),b=page('huashan-westgate','westgate')
  const before=a.filter(o=>o.source.startsWith('taishan-huijinggate.blend'))
  assert(before.some(o=>o.name.includes('三叠片景墙碑')))
  assert(before.some(o=>o.name.includes('东门广场回纹拼花地砖')))
  assert(!before.some(o=>/门房|闸机|雨棚|道闸/.test(o.name)))
  const apron=a.filter(o=>o.sha256===arrival.exports['East-Gate.glb'])
  const meshes=new Set(apron.map(o=>o.mesh.split('.')[1]))
  assert.deepEqual(meshes,new Set(['LotStops','LotStud','LotTees','LotJoint','LotAggregate','LotMarker',
    'BlueLights','PickupBank','GardenPots','ContainerPlants','FlowerStands','Tent','BoxJunction','MedianTrough']))
  for(const [objects,sha,faces]of [[a,arrival.exports['East-Gate-Core.glb'],148614],
    [b,pins.exports['West-Gate-Core.glb'],202936]]as const){
    const sum=objects.filter(o=>o.sha256===sha).reduce((n,o)=>n+o.triangles,0)
    assert.equal(sum,faces)
  }
  const text=(prefix:string)=>b.filter(o=>o.mesh.startsWith(prefix)).map(o=>o.mesh.split('.').at(-1)).join('')
  assert.equal(text('School.'),'华南农业大学')
  assert.equal(text('Gate.'),'西门')
  assert.equal(b.filter(o=>o.draw[0].instance!==undefined).length,480)
})

test('Gates / booth and barriers block, two narrow passages and the old plaza stay open',()=>{
  const w=new World(def,true)
  try{
    const g=w.physics,p=gate(w,east)
    const ray=(from:Vec,to:Vec)=>{g.ensure(from);return g.cast(from,to,.01,['player'])?.id}
    for(const [x,from,to,h]of [[9,-5,0,-6.5],[1.68,-1,.6,-6.94],[10.51,-8.85,-7.93,-6.58],[6.16,-2,1,-6.85]])
      assert.match(ray(p(x,from,h),p(x,to,h))??'',/^surface\.taishan-entry-shell\./)
    for(const x of [-.3,2.92,3.2])assert(!ray(p(x,-1.08,-6.58),p(x,2,-6.58)),'upright vehicle arm')
    for(const y of [-5.06,-6.62])assert(!ray(p(9.2,y,-6.87),p(11.7,y,-6.87)),'open bicycle lane')
    assert(!ray(p(14,-3,-7),p(14,6,-7)),'old east wing')
    assert(g.support(p(14,2),.1,.1)?.id.startsWith('surface.taishan-entry-floor.'))
    for(const [u,v,V]of [[5.56,-8,6],[6.72,-8,6],[13.9,-7,8],[5.56,6,-8],[6.72,6,-8],[13.9,8,-7]]){
      const start=p(u,v),end=p(u,V)
      // Shared visits require the actual finished plaza level above the terrain.
      for(const point of [start,end]){
        g.ensure(point)
        const surface=g.support(point,.21,.23)
        assert(surface)
        point[1]=surface.y
      }
      assert(w.run({type:'visit',p:start,yaw:look(start,end)}).some(e=>e.type==='actor.travelled'))
      w.advance(20)
      driver(w,'',(cmd,n)=>{
        w.request(cmd,'agent')
        for(let i=0;i<n;i++){
          for(const e of w.step())assert(!['actor.recovered','actor.travelled','command.rejected'].includes(e.type))
          assert(w.actor.grounded)
        }
      }).walk([start,end])
      assert(plane(w.actor.p,end)<.14)
    }
    const q=gate(w,west)
    for(const [x,from,to,h]of [[-6.6,-2,2,0],[8.6,-3,1,-1.2],[13.8,1,6,.1]])
      assert.match(ray(q(x,from,h),q(x,to,h))??'',/^surface\.gates-west-shell\./)
    assert(!ray(q(13.858,1,.1),q(13.858,6,.1)),'true opening in brick screen')
  }finally{w.dispose()}
})

test('Gates / all seven travel anchors connect, with a continuous journey along the west spur',()=>{
  const w=new World(def,true)
  try{
    for(const owner of [east,west]){
      const p=gate(w,owner)
      for(const stop of ['entry','square','inside',...(owner===east?['parking']:[])]){
        const id=owner+'.'+stop,goal=w.position(id)
        const route=w.space.navigation.toPoint(goal,p(0,65),'walk')
        assert(route.reachable&&!route.approach&&dist(goal,route.points.at(-1)!)<.09,id)
        assert(w.run({type:'travel',id}).some(e=>e.type==='actor.travelled'))
        w.advance(24)
        assert(w.actor.grounded&&dist(goal,w.actor.p)<.04,id)
        assert(w.run({type:'summon',id:'fleet.blue'}).some(e=>e.type==='vehicle.summoned'),id)
        w.advance(12)
      }
    }
  }finally{w.dispose()}
})

test('Gates / summon and drive through the actual open lane in both districts',()=>{
  const id='fleet.street.teaching-hatch'
  for(const owner of [east,west]){
    const w=new World(def,true),p=gate(w,owner)
    try{
      w.run({type:'travel',id:owner+'.entry'});w.advance(24)
      w.run({type:'summon',id});w.advance(6)
      w.run({type:'ride',id});w.advance(w.actor.transition!.duration+2)
      assert.equal(w.actor.riding,id)
      const pass=(cmd:Cmd,n:number)=>{
        w.request(cmd,'agent')
        for(let i=0;i<n;i++)for(const e of w.step())
          assert(!['vehicle.impact','actor.recovered','actor.travelled','command.rejected'].includes(e.type),e.type)
      }
      const path=owner===east?[p(-.3,-5),p(-.4,.9),p(-.222,5),p(0,14)]:[p(0,-4),p(0,5),p(0,38)]
      driver(w,id,pass).rideTo([w.position(id),...path])
      assert.equal(w.actor.riding,id)
      assert(plane(w.actor.p,path.at(-1)!)<.5)
    }finally{w.dispose()}
  }
})

test('East entrance / all 26 signed parking bays, wheel stops and the open throat line up',()=>{
  const w=new World(def,true)
  try{
    const p=gate(w,east),s=w.physics.stream!.data
    for(let i=0;i<26;i++){
      const u=-12.45-(i%13)*2.95,v=i<13?7.35:24.15
      for(const [x,y,kind]of [[u,v,'parking'],[u-.78,v+(i<13?-2.335:2.335),'stops'],
        [u+.78,v+(i<13?-2.335:2.335),'stops']]as const){
        const point=p(x,y)
        w.physics.ensure(point)
        const hit=w.physics.support(point,.27,.1)
        assert(hit?.id.startsWith('surface.taishan-entry-'+kind+'.'),i+' '+kind)
        const h=hit!.y-s.height(point[0],point[2])
        assert(Math.abs(h-(kind==='parking'?.112:.215))<.014,String(i)+' '+h)
        if(kind==='parking'){
          point[1]=hit!.y+.015
          assert.equal(w.physics.standBlocker(point,['player']),null)
        }
      }
    }
    for(const v of [15.3,16.37,18.35,20.37,21.4]){
      const a=p(-2,v),b=p(-9.65,v)
      w.physics.ensure(a);a[1]+=.49;b[1]+=.61
      assert(!w.physics.cast(a,b,.18,['player']),'bollard in driveway at '+v)
    }
    for(const v of [14.1,22.6]){
      const a=p(-3,v),b=p(-4.8,v)
      w.physics.ensure(a);a[1]+=.39;b[1]+=.39
      assert.match(w.physics.cast(a,b,.06,['player'])?.id??'',/^surface\.taishan-entry-shell\./)
    }
  }finally{w.dispose()}
})

test('East entrance / a car enters from outside, turns into the aisle and parks in bay seven',()=>{
  const id='fleet.street.teaching-hatch',w=new World(def,true),p=gate(w,east)
  try{
    w.run({type:'travel',id:east+'.entry'});w.advance(24)
    w.run({type:'summon',id});w.advance(6)
    w.run({type:'ride',id});w.advance(w.actor.transition!.duration+2)
    const end=p(-30.15,7.35)
    const pass=(cmd:Cmd,n:number)=>{
      w.request(cmd,'agent')
      for(let i=0;i<n;i++)for(const e of w.step())
        assert(!['vehicle.impact','actor.recovered','actor.travelled','command.rejected'].includes(e.type),e.type)
    }
    driver(w,id,pass).rideTo([w.position(id),p(-.3,-5),p(-.4,.9),p(-.22,5),p(0,11),
      p(-.8,14.55),p(-2.5,16.55),p(-5.5,18.13),p(-9.7,18.35),p(-18.35,17),
      p(-24.8,17),p(-27.9,15.78),p(-29.65,13.9),end])
    assert.equal(w.actor.riding,id)
    assert(plane(w.actor.p,end)<.5)
    assert(Math.abs(w.state.vehicles[id].speed)<.04)
  }finally{w.dispose()}
})

test('East entrance / old unobstructed feet keep XZ, new fixture conflicts settle locally',()=>{
  const w=new World(def,true),seed=w.save()
  try{
    for(const [x,y,z,moved] of [[907.756,-7.2579,691.505,false],[965.604,-8.0154,696.136,true],
        [968.717,-8.174,695.619,true],[901.73,-7.84,684.78,true],[930.28,-9.06,671.46,true]]as const){
      const data=preDepot(structuredClone(seed))
      data.version=data.compatibility='523d0f800ec7f7345a51ea956cf746d6c7bcbdfb930ecacc5a4fdd86b193d0e7'
      const p:Vec=[x,y,z]
      data.state.actor.p=[...p];data.state.lastSafe.p=[...p]
      assert.equal(w.resume(data),'upgrade')
      w.advance(30)
      const offset=plane(p,w.actor.p)
      assert(w.actor.grounded&&(moved?offset>.2&&offset<=1.61:offset<.03))
      assert.equal(w.physics.standBlocker(w.actor.p,['player']),null)
    }
  }finally{w.dispose()}
})
