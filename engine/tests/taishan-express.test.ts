// SPDX-License-Identifier: MIT
import {preDepot} from './fixtures/preGarage'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {Model} from '../scripts/inspection/library/glb'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import type {Vec} from '../src/content/schema'
import {surfaceFor} from '../src/content/surface'
import {clamp,dist,look,plane} from '../src/kernel/math'
import {ready} from '../src/kernel/physics'
import {World} from '../src/kernel/world'
import {Navigation} from '../src/systems/route'

await ready()
const campus=compile(loadSources('campus'),'campus'),surface=surfaceFor(campus)!
const prior='5c2c17f88ce2bef1d41b79a59cf31666b8b7f7a4d2cd30538ceaed8b94dcd338'

test('Taishan express / both entrances and all four starts have an unobstructed landing',()=>{
  const w=new World(campus,true)
  try{
    const plate=surface.layers!.cuts!.all.find(c=>c.asset==='tsexpress')!
    assert.equal(plate.sha256,campus.models.tsexpress.sha256)
    assert.deepEqual(plate.physical,[]) // preserve the Maker 18 staircase and rails
    assert(plate.render.every(p=>!p.drop.length))
    for(const key of ['hall','aisle','counter','canopy']){
      const id='district.tsexpress.'+key
      w.run({type:'travel',id})
      w.advance(30)
      assert(w.actor.grounded&&plane(w.defs.get(id)!.p,w.actor.p)<.05,id)
      assert.equal(w.physics.standBlocker(w.actor.p,['player'],.15),null)
    }
    for(const [x,z,kind,y]of [
      [1119.66,647.8,'hall',-2.65],[1087.9,646,'tent',-4.96],[1095.33,644.45,'stair',-3.77]
    ]as const){
      assert(surface.levels(x,z).some(l=>l.id.startsWith('surface.tsexpress-'+kind+'.')&&Math.abs(l.y-y)<.005))
    }
    assert.equal(surface.layers!.cuts!.all.filter(c=>c.asset==='maker18').length,1)
  }finally{w.dispose()}
})

test('Taishan express / wayfinding from the plaza reaches the aisle and leads back out to campus',()=>{
  const w=new World(campus)
  try{
    const nav=new Navigation(w),id='district.tsexpress.aisle',aisle=w.defs.get(id)!.p
    const corridor=nav.corridors.get(id)!
    assert.equal(corridor.site,'tsexpress')
    for(const [x,y,z] of corridor.points)
      assert(surface.levels(x,z).some(l=>Math.abs(l.y-y)<.02),JSON.stringify({x,y,z}))
    const bridge=w.defs.get('campus.zijing')!.p
    for(const mode of ['walk','ride'] as const){
      const inbound=nav.to(id,w.actor.p,mode),outbound=nav.to('campus.zijing',aisle,mode)
      for(const leg of [inbound,outbound]){
        assert(leg.reachable&&!leg.approach,JSON.stringify({mode,blocked:leg.blocked}))
        assert(leg.via.includes(corridor.id))
      }
      assert(dist(inbound.points.at(-1)!,aisle)<.06)
      assert(dist(outbound.points.at(-1)!,bridge)<.06)
    }
  }finally{w.dispose()}
})

test('Taishan express / walk and sprint both ways, including the intermediate stair landing',()=>{
  const w=new World(campus,true),save=w.save()
  try{
    // Exercise the whole KCC, rather than a ray test at each end.
    for(const [x,start,end,h,endH] of [
      [1132.2,639,647.81,-2.89,-2.65],
      [1076.29,639,648.25,-6.05,-4.96],
      [1095.36,639.35,650.5,-4.74,-1.49]
    ])for(const reverse of [false,true])for(const sprint of [false,true]){
      const a:Vec=[x,surface.height(x,start)+.025,start],b:Vec=[x,endH+.025,end]
      assert(Math.abs(a[1]-h)<.1)
      const [p,q]=reverse?[b,a]:[a,b]
      w.load(save)
      w.run({type:'debug.pose',p,yaw:look(p,q)},'debug')
      w.advance(18)
      let ticks=0
      while(plane(w.actor.p,q)>.13&&ticks<128){
        const distance=plane(w.actor.p,q)
        w.request({type:'look',yaw:look(w.actor.p,q),pitch:-.12})
        w.request({type:'move',right:0,forward:clamp(distance*1.45,.32,1),sprint:sprint&&distance>1})
        w.advance(4)
        ticks++
      }
      assert(plane(w.actor.p,q)<.14&&Math.abs(w.actor.p[1]-q[1])<.09&&w.actor.grounded,
        JSON.stringify({p,q,sprint,actual:w.actor.p}))
    }
  }finally{w.dispose()}
})

test('Taishan express / reproject old feet to the associated surface, not to roofs or lockers',()=>{
  const w=new World(campus,true),seed=w.save()
  try{
    for(const [p,expected] of [
      [[1119.66,-2.431,647.8],[1119.66,-2.65,647.8]],
      [[1095.35,-4.182,644.528],[1095.35,-3.77,644.528]],
      [[1122.30,-2.683,646.42],w.defs.get('district.tsexpress.hall')!.p],
      [[1071.36,-4.84,646.75],w.defs.get('district.tsexpress.canopy')!.p]
    ] as [Vec,Vec][]){
      const data=preDepot(structuredClone(seed))
      data.version=data.compatibility=prior
      data.state.actor.p=[...p];data.state.lastSafe.p=[...p]
      assert.equal(w.resume(data),'upgrade')
      w.advance(30)
      assert(w.actor.grounded&&plane(w.actor.p,expected)<.05&&Math.abs(w.actor.p[1]-expected[1])<.05)
      assert.equal(w.physics.standBlocker(w.actor.p,['player'],.12),null)
    }
  }finally{w.dispose()}
})

test('Station textiles / correct maps and sheen survive independent mesh extraction',()=>{
  const model=new Model(gunzipSync(readFileSync('public/models/tsexpress.glb.gz')))
  for(const name of ['KHR_materials_clearcoat','KHR_materials_sheen']){
    const material=model.g.materials!.findIndex(m=>Object.hasOwn(m.extensions??{},name))
    const mesh=model.g.meshes.findIndex(m=>m.primitives.some(p=>p.material===material))
    assert(mesh>=0&&material>=0)
    const {exportGLB,signature}=model.isolate(mesh,true)
    const part=new Model(exportGLB([{name:'fabric'}],{}))
    assert.deepEqual(part.g.images?.map(i=>i.name).sort(),
      name==='KHR_materials_clearcoat'?['TS-sheet-N','TS-sheet-ORM']:['TS-sheet-N'])
    assert(part.g.extensionsUsed!.includes(name))
    assert.deepEqual(part.isolate(0).signature,signature)
    const data=(model.g.materials![material].extensions as Record<string,Record<string,unknown>>)[name]
    if(name==='KHR_materials_sheen')data.sheenColorFactor=[1,2,3]
    else data.clearcoatNormalTexture={index:99999}
    assert.throws(()=>model.isolate(mesh),/library-(material-factor|index)/)
  }
})
