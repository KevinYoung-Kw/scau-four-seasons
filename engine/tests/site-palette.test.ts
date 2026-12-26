// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {sitePalette} from '../scripts/campus/sitePalette'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {surfaceFor} from '../src/content/surface'
import {SpatialPages} from '../src/adapters/mapGeometryPages'
import {paneCorners} from '../src/view/glazing'
import {siteFinish} from '../src/view/sitePigments'
import {SiteStream} from '../src/view/siteStream'
import palette from '../src/view/sitePalette.json'
import type {PlacedModel} from '../src/content/modelRegions'

test('site palette / source spans, shared page ownership and original colour buffer lifetimes',async()=>{
  const world=compile(loadSources('campus'),'campus')
  assert.deepEqual(await sitePalette(world),palette)
  const pages=new SpatialPages(world.atlas!,'.')
  const sources=surfaceFor(world)!.layers!.regionSites
  const counts:Record<string,number>={}
  for(const [asset,recipe]of Object.entries(palette.entries)){
    const source=sources.find(s=>s.asset===asset)!,owner=world.entities.find(e=>e.id===recipe.owner)!
    assert.ok('bounds'in source)
    const record:PlacedModel={source,asset,owner,entity:owner.id,site:source.site,sha256:source.sha256,
      bounds:source.bounds,bytes:world.models[asset].bytes}
    let walls=0,panes=0
    for(const row of source.render){
      if(!recipe.pages.includes(row.page))continue
      const ref=pages.locate({page:row.page,chunk:row.chunk,sourceFace:0})
      const {part,position,ink}=pages.blocks(ref)[row.chunk]
      const [,x,y,z,step]=part
      const g=new T.BufferGeometry(),mesh=new T.Mesh(g)
      mesh.position.set(x,y,z);mesh.scale.setScalar(step)
      g.setAttribute('position',new T.BufferAttribute(position.slice(),3))
      const a=new T.BufferAttribute(ink.slice(),4,true)
      g.setAttribute('ink',a)
      const original=ink instanceof Uint8Array?paneCorners(position,ink,x,y,z,step):undefined
      if(original)g.setAttribute('paneCorner',new T.BufferAttribute(original.slice(),1))
      const expected=g.getAttribute('paneCorner')
      siteFinish(record,row,mesh)
      const dropped=new Set<number>()
      for(const [first,n] of row.drop)for(let f=first;f<first+n;f++)dropped.add(f)
      for(let f=0;f<part[0];f++){
        const i=f*12,v=f*3
        if(!dropped.has(f)){
          assert.ok(ink.subarray(i,i+12).every((c,j)=>a.array[i+j]===c))
          if(original)assert.ok(original.subarray(v,v+3).every((c,j)=>expected.array[v+j]===c))
          continue
        }
        for(let j=i+3;j<i+12;j+=4)assert.equal(a.array[j],ink[j])
        if(ink[i+3]===11){
          assert.ok('wall'in recipe)
          for(let j=v;j<v+3;j++){
            assert.equal(original![j],0)
            const code=expected.array[j]
            assert.ok(code>=4&&code<=255)
            const bits=code%2+2*(Math.floor(code/2)%2)+4*Math.floor(code/4)
            assert.equal(bits-128,recipe.wall.splitDm)
          }
          walls++
        }else if(original){
          assert.ok(original.subarray(v,v+3).every((c,j)=>expected.array[v+j]===c))
          if(original[v]>=4&&a.array[i]!==ink[i])panes++
        }
      }
      assert.deepEqual(g.getAttribute('position').array,position)
      assert.equal(g.getAttribute('ink'),a)
      assert.equal(g.getAttribute('paneCorner'),expected)
      assert.equal(a.version,0)
      assert.equal(g.index,null)
      const after=a.array.slice()
      siteFinish(record,row,mesh)
      assert.deepEqual(a.array,after)
    }
    counts[asset]=walls
    assert.ok(panes>100)
  }
  assert.deepEqual(counts,{qilin31:8,qilin32:8,infobldg:0})
})

test('site palette / mismatched models, transforms and pages leave survey data untouched',async()=>{
  const entry=palette.entries.qilin31,asset='qilin31',page=entry.pages[0]
  const row={page,chunk:0,fragment:0,faces:2,drop:[[0,1] as [number,number]],lower:[]}
  const owner={id:entry.owner,name:'Test building',p:[...entry.p] as [number,number,number]}
  const source={site:'qilin-south-31',asset,sha256:entry.sha256,render:[row],physical:[],grid:[]}
  const record:PlacedModel={asset,entity:owner.id,owner,site:source.site,source,sha256:entry.sha256,
    bytes:42,bounds:[951,-120,986,-93]}
  const g=new T.BufferGeometry(),mesh=new T.Mesh(g)
  const {from}=entry.wall
  const ink=new Uint8Array(Array(6).fill([from>>16,from>>8&255,from&255,11]).flat())
  const a=new T.BufferAttribute(ink.slice(),4,true),h=new T.BufferAttribute(new Uint8Array(6),1)
  const p=new T.BufferAttribute(Int16Array.from({length:18},(_,i)=>i-8),3)
  g.setAttribute('position',p);g.setAttribute('ink',a);g.setAttribute('paneCorner',h)
  for(const change of [{sha256:'c'.repeat(64)},{asset:'other'},{owner:{...owner,yaw:1}},
    {owner:{...owner,id:'elsewhere'}},{owner:{...owner,p:[0,0,0] as [number,number,number]}}]){
    siteFinish({...record,...change},row,mesh)
  }
  siteFinish(record,{...row,page:'not-this-page'},mesh)
  assert.deepEqual(ink,a.array);assert.deepEqual(h.array,new Uint8Array(6))
  const stream=new SiteStream({entries:[record],load:async()=>new T.Group()},new T.Scene(),
    async()=>()=>{},false,()=>{})
  stream.attach(page,[{mesh}])
  const calibrated=a.array.slice(),before=p.array.slice()
  assert.notDeepEqual(calibrated,ink)
  assert.deepEqual(calibrated.slice(12),ink.slice(12))
  stream.focus(965,-15);await stream.settle()
  assert.equal(stream.metrics.masked,1)
  assert.notDeepEqual(p.array,before)
  stream.focus(965,24)
  assert.deepEqual(p.array,before)
  assert.deepEqual(a.array,calibrated)
  assert.equal(stream.metrics.maskBytes,0)
})
