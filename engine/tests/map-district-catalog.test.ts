// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {mapModels} from '../src/adapters/mapModels'
import {searchLibrary} from '../src/adapters/mapLibrary'
import {catalog} from '../scripts/inspection/library/catalog'

const d=compile(loadSources('campus'),'campus')
const world=new Map(d.entities.map(e=>[e.id,e]))
const sites: {id:string;asset:string;area:string;owner:string;anchors:string[];glbSHA256:string;
  bindings?:{entity:string;source:string;kind:string}[]}[]=JSON.parse(readFileSync('content/authoring/districts/index.json','utf8')).sites

test('District models have unique live owners and correctly grouped travel destinations',()=>{
  const areas=new Map<string,number>(),points=new Set<string>()
  for(const key of ['asset','owner','id']as const)assert.equal(new Set(sites.map(s=>s[key])).size,sites.length)
  for(const s of sites){
    const owner=world.get(s.owner)
    assert.ok(owner?.view?.kind==='model'&&owner.view.asset===s.asset,s.owner)
    assert.equal(d.models[s.asset].sha256,s.glbSHA256)
    assert.ok(s.anchors.length>0)
    for(const id of s.anchors){
      const a=world.get(id)
      assert.ok(!points.has(id)&&a?.anchor?.travel&&a.tags?.includes('district.'+s.area),id)
      points.add(id)
      areas.set(s.area,(areas.get(s.area)??0)+1)
    }
  }
  assert.deepEqual(Object.fromEntries(areas),{south:17,center:17,taishan:24,qilin_south:32,history:4,yanshan:14,huashan:5})
  assert.deepEqual(new Set(d.entities.filter(e=>e.anchor?.travel&&/^(garden|district)\./.test(e.id)).map(e=>e.id)),points)
})
test('Both native pools resolve from original water mesh and runtime entity',()=>{
  const pool=sites.find(s=>s.asset==='eastpool')!
  assert.equal(pool.bindings?.length,2)
  for(const b of pool.bindings!){
    assert.equal(b.kind,'water')
    assert.ok(world.get(b.entity)?.water)
    for(const id of [b.entity,b.source]){
      const result=mapModels(d,{schema:1,id})
      assert.ok(result.available)
      assert.deepEqual(result.items.map(i=>i.id),[pool.id])
    }
  }
})
test('Qilin 40 room and floor identify an individual chair and keep a reversible instance address',()=>{
  const library=catalog(d,'.','qilin40')
  const match=searchLibrary(library,d,{schema:1,layer:'sources',asset:'qilin40',floor:2,room:'北侧第1跨',role:'seat'})
  assert.equal(match.total,1)
  const row=match.items[0]
  assert.ok('instance' in row&&row.name==='木椅'&&row.host==='district.qilin40')
  const reverse=searchLibrary(library,d,{schema:1,layer:'instances',source:row.id})
  assert.deepEqual(reverse.items.map(v=>v.id),[row.instance])
  assert.equal(searchLibrary(library,d,{schema:1,layer:'sources',instance:row.instance}).items[0].id,row.id)
})

test('District links preserve the R79 survey and provisional numbering independently of playable geometry',()=>{
  function rows(q:object){
    const result=mapModels(d,{schema:1,...q})
    assert.ok(result.available)
    return result.items
  }
  assert.equal(rows({id:'district.qilin40.gallery',layer:'plots'})[0].id,'campus.plot.1159609638')
  assert.equal(rows({id:'district.qilin40',layer:'survey'})[0].id,'QN-016')
  const maker=rows({id:'district.maker18'})[0]
  assert.ok('installed'in maker&&maker.installed&&maker.gap==='number-conflict')
  assert.equal(rows({id:'TS-012',layer:'plots'}).length,0)
  assert.deepEqual(rows({id:'JD-11a'}).map(v=>v.id),['south-arbgate','south-linfeng'])
  assert.equal(rows({id:'205495155'})[0].id,'taishan-eastpool')
})

test('Two ground-floor venues share one dormitory and do not displace its owner or routes',()=>{
  const owners=['district.qilin36','district.sichuang36','district.sichuangfood']
  for(const key of ['1159609640','campus.plot.1159609640','QN-012']){
    const rows=mapModels(d,{schema:1,id:key})
    assert.ok(rows.available)
    assert.deepEqual(rows.items.map(r=>'owner'in r?r.owner:'').sort(),owners)
  }
  for(const [i,key] of owners.entries()){
    const found=mapModels(d,{schema:1,layer:'plots',id:key+'.front'})
    assert.ok(found.available)
    assert.deepEqual(found.items.map(v=>v.id),['campus.plot.1159609640'])
    if(!i)continue
    const seats=d.entities.filter(e=>e.id.startsWith(key+'.seat.')).flatMap(e=>e.seat?.slots??[])
    assert.equal(seats.length,i===1?4:7)
    const direct=mapModels(d,{schema:1,layer:'survey',id:key+'.front'})
    assert.ok(direct.available)
    assert.deepEqual(direct.items.map(v=>v.id),['QN-012'])
  }
  assert.ok(!d.models.sichuangplant&&!world.has('district.sichuangplant'))
})
