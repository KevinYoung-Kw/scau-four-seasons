// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {Model} from '../scripts/inspection/library/glb'
import {catalog} from '../scripts/inspection/library/catalog'
import {searchLibrary} from '../src/adapters/mapLibrary'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import type {Vec} from '../src/content/schema'
import {surfaceFor} from '../src/content/surface'
import {clamp,look,plane} from '../src/kernel/math'
import {ready} from '../src/kernel/physics'
import {World} from '../src/kernel/world'
import {Navigation} from '../src/systems/route'

await ready()
const d=compile(loadSources('campus'),'campus'),s=surfaceFor(d)!
const key='district.northfield.'
const cut=s.layers!.cuts!.all.find(c=>c.asset==='northfield')!

test('TS-013 / 3 courts, actual exercise strip, permeable fence texture and 28 seasonal trees',()=>{
  assert.equal(cut.sha256,d.models.northfield.sha256)
  assert.equal(cut.saplings?.length,28)
  assert.ok(cut.saplings?.every(([,,,r,h])=>r>=206&&r<=257&&h>=444&&h<=551))
  assert.equal(s.saplings.filter(src=>src.asset==='northfield'&&src.wash===1.15).length,28)
  assert.equal(cut.render.flatMap(b=>b.drop).reduce((n,[,k])=>n+k,0),2306+592-172)
  assert.equal(cut.physical.flatMap(b=>b.drop).reduce((n,[,k])=>n+k,0),150)
  const glb=new Model(gunzipSync(readFileSync('public/models/northfield.glb.gz')))
  assert.equal(glb.g.meshes.length,10)
  assert.equal(d.models.northfield.triangles,84363)
  const wire=glb.g.materials!.find(m=>m.name==='northfield_wire')
  assert.equal(wire?.alphaMode,'BLEND')
  const paint=wire?.pbrMetallicRoughness as {baseColorTexture?:{index:number}}
  assert.equal(typeof paint?.baseColorTexture?.index,'number')
  for(const [x,z,kind,h]of [
    [611.3,247,'court-floor',.36],[632.7,247,'court-floor',.36],[652.9,247,'court-floor',.36],
    [616,269,'fitness-strip',.38],[601,268,'paving',.37],[640,280,'rim-strip',.37],
    [618.5,234.81,'grate',.38],[648.9,271.85,'paving',.43]
  ]as const)assert.ok(s.levels(x,z).some(p=>p.id.startsWith('surface.northfield-'+kind+'.')&&Math.abs(h-p.y)<.012),
    JSON.stringify({x,z,kind,h,levels:s.levels(x,z)}))
})

test('TS-013 / court ink, gate and running strip each own one visible skin',async()=>{
  const loader=new GLTFLoader().register(()=>({name:'offline',loadTexture:async()=>new T.Texture()}))
  const bytes=gunzipSync(readFileSync('public/models/northfield.glb.gz'))
  const {scene}=await loader.parseAsync(Uint8Array.from(bytes).buffer,'')
  scene.position.fromArray(d.entities.find(row=>row.id===key+'ground')!.p)
  scene.updateMatrixWorld(true)
  assert.deepEqual(scene.children.filter(o=>o.userData.keepSurface).map(o=>o.name),['northfield_track'])
  const down=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0),0,.08)
  // Cast straight through the seven former near-coplanar stacks, below
  // people and equipment but above the buried concrete substrate.
  for(const [x,z,kind]of [
    [611.31,238.12,'track'],[632.76,249.40,'track'],[652.31,249.2,'track'],[621.14,241.74,'track'],
    [602.15,272.72,'track'],[604.4,266.49,'brick'],[641.02,272.48,'brick']
  ]as const){
    down.ray.origin.set(x,.42,z)
    const hits=down.intersectObject(scene,true)
    assert.deepEqual(hits.map(h=>h.object.name),['northfield_'+kind],JSON.stringify({x,z}))
    if(z<263){
      assert.ok(Math.abs(hits[0].point.y-.363)<.0001)
      assert.equal(s.levels(x,z).filter(r=>r.id.startsWith('surface.northfield-court-floor.')&&r.y>.34).length,1)
    }
  }
  down.ray.origin.set(596.7,.42,272.03)
  const drain=down.intersectObject(scene,true)
  assert.ok(drain.length&&!drain.some(h=>h.object.name==='northfield_brick'))
})

test('TS-013 / model-library source queries find six supports, both ladder banks and four screen posts',()=>{
  const book=catalog(d,'.','northfield')
  const find=(query:string)=>searchLibrary(book,d,{schema:1,asset:'northfield',layer:'sources',query,limit:100})
  assert.equal(find('运动场大屏支柱').total,4)
  assert.equal(find('普通单杠银色横杆').total,6)
  assert.equal(find('银色顶横档').total,26)
  assert.equal(find('网门扇').total,8)
})

test('TS-013 / three live destinations and the signed walk from the path through both open leaves',()=>{
  const w=new World(d,true)
  try{
    const nav=new Navigation(w),id=key+'court',corridor=nav.corridors.get(id)!,plaza=w.actor.p
    assert.equal(corridor.site,'northfield')
    for(const [x,y,z] of corridor.points)
      assert.ok(s.levels(x,z).some(t=>Math.abs(t.y-y)<.021),JSON.stringify([x,y,z,s.levels(x,z)]))
    for(const mode of ['walk','ride']as const){
      const inbound=nav.to(id,plaza,mode),outbound=nav.to('campus.zijing',w.defs.get(id)!.p,mode)
      for(const leg of [inbound,outbound]){
        assert.ok(leg.reachable&&!leg.approach&&leg.via.includes(corridor.id),JSON.stringify([mode,leg.blocked,leg.via]))
      }
    }
    for(const suffix of ['fitness','board','court']){
      const id=key+suffix
      w.run({type:'travel',id})
      w.advance(30)
      assert.ok(w.actor.grounded&&plane(w.actor.p,w.defs.get(id)!.p)<.06,id)
      assert.equal(w.physics.standBlocker(w.actor.p,['player'],.12),null,id)
    }
    const check=(a:Vec,b:Vec)=>w.physics.traceWalk(a,b,['player'])?.id
    assert.match(check([621,.36,265.4],[621,.36,262])??'',/northfield-net/)
    assert.match(check([632,.60,233],[632,.60,229])??'',/northfield-wall/)
    assert.match(check([622,.36,252],[622,.36,247])??'',/northfield-lamps/)
    assert.match(check([632.7,.36,236.7],[632.7,.36,235.1])??'',/northfield-racks/)
    assert.match(check([616.58,.38,271],[616.58,.38,269])??'',/northfield-gym/)
    assert.match(check([647.24,.36,269.7],[647.24,.36,272])??'',/northfield-board/)
    assert.equal(check([649,.36,269.7],[649,.36,274.8]),undefined)
    assert.equal(check([605.95,.36,265],[605.95,.36,262]),undefined)
  }finally{w.dispose()}
})

test('TS-013 / walk and run both ways through the court gate, past the tree pit and the parallel bars',()=>{
  const w=new World(d,true),initial=w.save()
  try{
    const path=new Navigation(w).corridors.get(key+'court')!
    for(const reverse of [false,true])for(const sprint of [false,true]){
      const points=[...path.points]
      if(reverse)points.reverse()
      w.load(initial)
      const [x,y,z]=points[0]
      w.run({type:'debug.pose',p:[x,y+.02,z],yaw:look(points[0],points[1])},'debug')
      w.advance(18)
      for(const q of points.slice(1)){
        let chunks=0
        while(plane(w.actor.p,q)>.11&&chunks++<70){
          const distance=plane(w.actor.p,q)
          w.request({type:'look',yaw:look(w.actor.p,q),pitch:-.10})
          w.request({type:'move',right:0,forward:clamp(distance*1.45,.3,1),sprint:sprint&&distance>1})
          w.advance(3)
        }
        assert.ok(plane(w.actor.p,q)<.12&&Math.abs(w.actor.p[1]-q[1])<.1&&w.actor.grounded,
          JSON.stringify({reverse,sprint,q,actual:w.actor.p}))
      }
    }
  }finally{w.dispose()}
})

test('TS-013 / old saves settle on the same patch and only step aside for new obstructions',()=>{
  const w=new World(d,true),initial=w.save()
  try{
    // Grounded feet recorded before this court was re-surveyed.
    const cases:[Vec,number,boolean][]=[
      [[647,.5639125,236.00009],.365,false],
      [[626,.1721,270.5],.395,false],
      [[609.5,.1721,270.5],.395,true],
      [[582.5,.46736,243.5],.375,true],
    ]
    for(const [p,y,obstructed] of cases){
      const old=structuredClone(initial)
      old.version=old.compatibility='0a202b9ef03bcd8531e41cf00b3526fd53b0c5d6b5ff106c5f8dcdf1969d4dc8'
      old.state.actor.p=[...p]
      old.state.lastSafe.p=[...p]
      const before=structuredClone(old)
      assert.equal(w.resume(old),'upgrade')
      assert.deepEqual(old,before)
      const foot:Vec=[...w.actor.p],dx=plane(p,foot)
      assert(obstructed?dx>.1&&dx<=1.601:dx<.001,JSON.stringify({p,foot}))
      assert(Math.abs(foot[1]-y)<.018)
      assert.equal(w.physics.standBlocker(foot,['player']),null)
      w.load(w.save())
      w.advance(12)
      assert(w.actor.grounded&&plane(w.actor.p,foot)<.02&&Math.abs(w.actor.p[1]-y)<.03)
    }
  }finally{w.dispose()}
})

test('TS-013 / the save compiler rejects walls as floors and over-wide searches',()=>{
  const inputs=loadSources('campus')
  const row=inputs.flatMap(i=>i.upgrades??[]).flatMap(u=>u.onGroundChange??[])
    .find(g=>'layer' in g&&g.layer==='northfield')
  assert(row&&'floors' in row)
  const floors=row.floors
  row.floors=[...floors,'northfield-wall']
  assert.throws(()=>compile(inputs,'campus'),/invalid-checkpoint-ground/)
  row.floors=floors
  row.radius=3
  assert.throws(()=>compile(inputs,'campus'),/invalid-checkpoint-ground/)
})
