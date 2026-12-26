// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {SiteCuts,type SiteCut} from '../src/content/siteCuts'
import {ContactLayers} from '../src/content/contactLayers'
import {SurfaceData,type Page,type ContactRow} from '../src/content/surface'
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

test('placement / local nursery uses shared trunk cells and preserves the signed survey slots',()=>{
  function pack(h:object,body=Buffer.alloc(0)){
    const header=Buffer.from(JSON.stringify(h)),size=Buffer.alloc(4)
    size.writeUInt32LE(header.length)
    return Buffer.concat([size,header,body])
  }
  const ref={path:'campus/park.bin.gz',sha256:sha,bytes:100}
  const source={pages:[page],geometry:{...ref,path:'mesh'},contact:{...ref,path:'land'},layers:[ref],textures:[]}
  const data=Buffer.alloc(18+2+1+12) // 3×3 grid, wet, gaps, one old tree
  ;[10,20,10,300,555,0].forEach((v,i)=>data.writeInt16LE(v,21+2*i))
  const raw=pack({schema:1,x:0,z:0,width:8,height:8,tile:4,step:4,trees:1,pages:[]},data)
  const copies=Buffer.from(raw),one=[201,-2,120,490,905,1,115],two=[430,6,570,370,605,5,0]
  function plant(rows:number[][]){
    const layer=pack({schema:1,geometry:sha,contact:sha,name:'park',pages:[],supports:[],
      placements:[{...sample(),physical:[],grid:[],saplings:rows}]})
    return new SurfaceData(raw,undefined,undefined,undefined,new ContactLayers(source,[layer]))
  }
  const s=plant([one,two])
  assert.equal(s.shape.trees,1)
  assert.deepEqual(s.trees,new Float32Array([1,.2,1,3,5.55,0,2.01,-.02,1.2,4.9,9.05,1,4.3,.06,5.7,3.7,6.05,5]))
  assert.deepEqual(s.forest.get(s.cell(1,1)),[0,6])
  assert.deepEqual(s.forest.get(s.cell(4.3,5.7)),[12])
  assert.deepEqual(s.saplings,[{site:'survey',asset:'shop',row:0,wash:1.15},{site:'survey',asset:'shop',row:1,wash:0}])
  for(const entry of [one,[99,0,101,380,770,2,0],[-3,0,128,400,900,1,0],two.slice(1),
    [380,0,120,400,800,9,0],[380,0,120,410,800,2,800],[380,0,120,410.5,800,2,0]]){
    assert.throws(()=>plant([one,entry]),/Invalid/)
  }
  assert.deepEqual(plant([]).trees,new SurfaceData(raw).trees)
  assert.deepEqual(raw,copies)
})
