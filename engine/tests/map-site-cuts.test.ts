// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {SiteCuts,type SiteCut} from '../src/content/siteCuts'
import {ContactLayers} from '../src/content/contactLayers'
import type {Page,ContactRow} from '../src/content/surface'
import type {WorldDef} from '../src/content/schema'

const key='f'.repeat(16),sha='a'.repeat(64),id='surface.wall.0.0'
const page:Page=[1,0,0,6,0,0,0,1,1,1,12,key]
const physical:ContactRow=[0,0,'wall',5,0,0,1,1]
function sample():SiteCut{return {site:'survey',asset:'shop',sha256:sha,grid:[[2,41,35]],
  physical:[{id,faces:5,drop:[[0,1],[2,2]]}],
  render:[{page:key,chunk:1,fragment:1,faces:4,drop:[[1,2]],lower:[[1,4,1]]}]}}
function array(n:number){return Array.from({length:n},(_,i)=>i)}
test('placement / stable face numbers, untouched siblings, explicit grade and exact asset',()=>{
  const cuts=new SiteCuts([sample()],[page])
  const grid=new Int16Array([0,10,41,54])
  cuts.mount(grid,[physical])
  assert.deepEqual([...grid],[0,10,35,54])
  const raw=new Float32Array(array(45))
  assert.deepEqual([...cuts.physical(id,raw.slice())],[...raw.slice(9,18),...raw.slice(36)])
  assert.equal(cuts.physical('other',raw),raw)
  const art=new Int16Array(array(36))
  assert.equal(cuts.render(key,2,1,art),false)
  assert.equal(cuts.render(key,1,1,art),true)
  assert.deepEqual([...art.slice(0,9)],[0,1,2,3,1,5,6,7,8])
  for(const start of [9,18])assert.deepEqual([...art.slice(start,start+9)],
    [start,start+1,start+2,start,start+1,start+2,start,start+1,start+2])
  assert.deepEqual([...art.slice(27)],array(36).slice(27))
  const world={models:{shop:{sha256:sha}},entities:[{view:{kind:'model',asset:'shop'}}]} as unknown as WorldDef
  cuts.validateModels(world)
  world.models.shop.sha256='changed'
  assert.throws(()=>cuts.validateModels(world),/stale/)
})
test('placement / reject missing assets, overlapping edits, stale heights and invalid pages',()=>{
  const cuts=new SiteCuts([sample()],[page])
  assert.throws(()=>cuts.validateModels({models:{}} as WorldDef),/stale/)
  assert.throws(()=>cuts.mount(new Int16Array([0,10,42]),[physical]),/stale/)
  assert.throws(()=>cuts.mount(new Int16Array([0,10,41]),[]),/stale/)
  assert.throws(()=>cuts.render(key,1,2,new Int16Array(36)),/stale/)
  assert.throws(()=>cuts.render(key,1,1,new Int16Array(36)),/stale/)
  assert.throws(()=>new SiteCuts([sample(),sample()],[page]),/overlap/)
  assert.throws(()=>new SiteCuts([sample()],[]),/stale/)
  const bad=sample();bad.render[0].drop.push([2,1])
  assert.throws(()=>new SiteCuts([bad],[page]),/overlap/)
})
test('placement / applies only to its declared source geometry and contact volume',()=>{
  const ref={path:'campus/interiors.bin.gz',sha256:sha,bytes:100}
  const sources={pages:[page],geometry:{...ref,path:'mesh'},contact:{...ref,path:'land'},layers:[ref],textures:[]}
  const header=Buffer.from(JSON.stringify({schema:1,geometry:sha,contact:sha,name:'interiors',
    placements:[sample()],pages:[],supports:[]}))
  const length=Buffer.alloc(4);length.writeUInt32LE(header.length)
  const raw=Buffer.concat([length,header])
  assert.equal(new ContactLayers(sources,[raw]).cuts?.sites[0].site,'survey')
  assert.throws(()=>new ContactLayers({...sources,geometry:{...ref,path:'mesh',sha256:'other'}},[raw]),/Stale/)
})

test('placement / retire only the entire matched roof component, keep the adjacent dormitory active',()=>{
  const row=sample()
  row.retire=['campus.plot.205381523.roof']
  const cuts=new SiteCuts([row],[page])
  assert.ok(cuts.supersedes('campus.plot.205381523.roof'))
  assert.ok(!cuts.supersedes('campus.plot.205502524.roof'))
  assert.ok(!cuts.supersedes('campus.plot.205381523.shell'))
  assert.ok(!cuts.supersedes(undefined))
  assert.throws(()=>new SiteCuts([{...row,retire:['campus.plot.205381523']}],[page]),/Invalid/)
})

test('placement / adjacent replacements on one mesh and contact page remain independent',()=>{
  const a=sample(),b=sample()
  b.site='second';b.asset='gallery';b.grid=[]
  b.physical[0].drop=[[4,1]]
  b.render[0].drop=[[3,1]]
  b.render[0].lower=[]
  const cuts=new SiteCuts([a,b],[page])
  cuts.mount(new Int16Array([0,10,41]),[physical])
  assert.deepEqual([...cuts.physical(id,new Float32Array(array(45)))],array(45).slice(9,18))
  const mesh=new Int16Array(array(36))
  cuts.render(key,1,1,mesh)
  assert.deepEqual([...mesh.slice(27)],[27,28,29,27,28,29,27,28,29])
  b.render[0].drop=[[0,1]]
  assert.throws(()=>new SiteCuts([a,b],[page]),/overlap/)
  b.render[0].drop=[[3,1]]
  b.physical[0].drop=[[3,1]]
  assert.throws(()=>new SiteCuts([a,b],[page]),/overlap/)
})

test('placement / a tree size belongs to one signed transplant and is checked before any move',()=>{
  const input=sample()
  input.trees=[[0,70,22,-894,12,44,-554]]
  const forest=new Float32Array([.7,.22,-8.94,4,5,6,2,2,3,4,5,6])
  const original=forest.slice()
  const size:[number,number,number,number,number]=[0,400,500,282,761]
  for(const invalid of [[[1,400,500,282,761]],[[0,399,500,282,761]],[[0,400,500,0,761]],[size,size]]){
    const cut=new SiteCuts([{...input,treeSizes:invalid as typeof size[]}],[page])
    assert.throws(()=>cut.projected(new Int16Array(3),forest),/placement/)
    assert.deepEqual(forest,original)
  }
  const cut=new SiteCuts([{...input,treeSizes:[size]}],[page])
  cut.projected(new Int16Array(3),forest)
  assert.deepEqual(forest,new Float32Array([.12,.44,-5.54,2.82,7.61,6,2,2,3,4,5,6]))
})

test('placement / require the precise prior road and roots before moving either',()=>{
  const a=sample()
  a.survey={road:sha,grid:[[3,41,25]]}
  a.trees=[[0,70,22,-894,12,44,-554]]
  const grid=new Int16Array([0,10,41,41])
  const forest=new Float32Array([.7,.22,-8.95,4,5,6])
  const cut=new SiteCuts([a],[page])
  cut.mount(grid,[physical])
  assert.throws(()=>cut.projected(grid,forest,sha),/stale/)
  assert.equal(grid[3],41)
  forest[2]=-8.94
  assert.throws(()=>cut.projected(grid,forest,'other'),/stale/)
  assert.equal(grid[3],41)
  cut.projected(grid,forest,sha)
  assert.equal(grid[3],25)
  assert.deepEqual([...forest].map(x=>Math.round(x*100)),[12,44,-554,400,500,600])
})

test('placement / grading updates both live tree indexes and keeps the signed relocation intact',()=>{
  const site=sample()
  site.trees=[[3,0,130,20,42,112,40],[7,10,95,25,50,94,40]]
  const input=[site],before=structuredClone(input)
  const cuts=new SiteCuts(input,[page])
  assert.throws(()=>cuts.settleRoots([[3,111,120]]),/placement/)
  cuts.settleRoots([[3,112,120],[5,86,80]])
  assert.deepEqual(cuts.sites[0].trees,[[3,0,130,20,42,120,40],[7,10,95,25,50,94,40]])
  assert.equal(cuts.sites[0],cuts.all[0])
  assert.deepEqual(input,before)
})
