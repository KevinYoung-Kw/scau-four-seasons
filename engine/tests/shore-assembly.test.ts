// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import type {SurfaceData} from '../src/content/surface'
import type {FanBlock,GradedPart} from '../src/content/relief'
import {gradeParts} from '../src/view/grounds/gradedParts'
import {soilFans} from '../src/view/grounds/soilFans'
import {courtApron} from '../src/content/courtBeds'

const digest='0'.repeat(64)
test('court / only the measured apron can move, without changing footprint or pigment',()=>{
  const source=[1,-2710,7,5,-2710,1,5,-2710,2]
  const replacement=source.map((v,i)=>i%3===1?v+68:v)
  const ink=new Uint8Array([50,108,97,0,50,108,97,0,50,108,97,0])
  const accepts=(address=192,patch=replacement)=>
    courtApron('1788d937ae56a7fd',2,address,520,3,456,.001,source,patch,ink,0)
  assert(accepts())
  assert(!accepts(191))
  assert(!accepts(272))
  assert(!accepts(192,[]))
  for(let i=0;i<replacement.length;i++){
    const copy=replacement.slice()
    copy[i]++
    assert(!accepts(192,copy))
  }
  ink[10]++
  assert(!accepts())
})
test('court / west shoulder keeps the apron flat and the two measured wall thicknesses',()=>{
  const ink=new Uint8Array([50,108,97,0,50,108,97,0,50,108,97,0])
  const left=[-3300,-1410,-5300,-1700,-1410,-2200,2600,-1410,-5400]
  const right=[-18700,-410,-6500,-17100,-410,-3400,-14100,-410,-3400]
  const accepts=(id:number,src:number[],patch:number[],west=true)=>
    courtApron('ec4a37262530d077',west?10:13,id,west?696:744,west?-2:-3,360,.001,src,patch,ink,0)
  const raise=(src:number[])=>src.map((v,i)=>i%3===1?v+68:v)
  assert(accepts(946,left,raise(left)))
  assert(accepts(857,right,raise(right),false))
  assert(!accepts(945,left,raise(left)))
  assert(!accepts(858,right,raise(right),false))
  assert(!accepts(946,left,raise(right)))
  const old=[-9700,-1409,-18000,-9200,-1181,7700,-9700,-1109,-18000]
  const patched=[-9700,-1670,-18000,-9200,-1370,7700,-9700,-1370,-18000]
  assert(!accepts(777,old,patched))
  ink.set([121,123,114,0,121,123,114,0,121,123,114,0])
  assert(accepts(777,old,patched))
  assert(!accepts(769,old,patched))
  assert(!accepts(946,old,patched))
  assert(!accepts(777,old,old))
  const short=[-9500,-1553,-11600,-9500,-1254,-11600,-6600,-1820,-18100]
  const keep=[-9500,-1669,-11600,-9500,-1370,-11600,-6600,-1820,-18100]
  assert(accepts(675,short,keep))
  for(let i=0;i<keep.length;i++){
    const copy=keep.slice()
    copy[i]++
    assert(!accepts(675,short,copy))
  }
  ink[6]++
  assert(!accepts(777,old,patched))
})
function model(name:string){
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute([0,0,0,1,0,2,1,0,0],3))
  g.setAttribute('surfaceDeck',new T.Uint8BufferAttribute([0,0,7],1))
  g.setIndex([0,1,2])
  const mesh=new T.Mesh(g)
  mesh.name=name
  return mesh
}
const edit:GradedPart={asset:'street',part:'lane',sha256:digest,vertices:3,asphalt:[1],rows:[[1,1000,0,2000,177]]}

test('bank / grade the signed road once and leave the Blender source and picking untouched',()=>{
  const lane=model('lane'),other=lane.clone(),g=lane.geometry
  assert.equal(gradeParts(lane,'other',digest,[edit]),0)
  assert.equal(gradeParts(lane,'street',digest,[edit]),1)
  const fixed=lane.geometry
  assert.notEqual(fixed,g)
  assert.equal(other.geometry,g)
  assert.deepEqual([...g.getAttribute('surfaceDeck').array],[0,0,7])
  assert.deepEqual([...fixed.getAttribute('surfaceDeck').array],[0,7,7])
  assert.equal(g.getAttribute('position').getY(1),0)
  assert.equal(fixed.getAttribute('position').getY(1),Math.fround(.177))
  assert.deepEqual(fixed.index!.array,g.index!.array)
  assert.equal(fixed.boundingBox!.max.y,Math.fround(.177))
  assert.equal(gradeParts(lane,'street',digest,[edit]),0)
  assert.equal(fixed,lane.geometry)
})

test('bank / a mismatch in a second primitive never installs a partial change',()=>{
  const group=new T.Group(),first=model('lane'),second=model('kerb')
  const a=first.geometry,b=second.geometry
  group.add(first,second)
  assert.throws(()=>gradeParts(group,'street','1'.repeat(64),[edit]),/Missing graded/)
  assert.throws(()=>gradeParts(group,'street',digest,[edit,{...edit,part:'kerb',rows:[[1,1001,0,2000,177]]}]),/Changed graded/)
  assert.throws(()=>gradeParts(group,'street',digest,[edit,{...edit,part:'kerb',asphalt:[2]}]),/Changed finish/)
  assert.equal(a,first.geometry)
  assert.equal(b,second.geometry)
  group.add(model('lane'))
  assert.throws(()=>gradeParts(group,'street',digest,[edit]),/Ambiguous graded/)
})

test('bank / a secondary strip can retire only its exact single-colour source triangle',()=>{
  const p=new Int16Array([1,2,3,4,5,6,7,8,9])
  const colour=[181,173,153,0]
  const ink=new Uint8Array([...colour,...colour,...colour])
  const row:FanBlock=['t',5,8,1,1,0,[],[[0,[...p],[]]]]
  const archive={layers:{relief:{fan:()=>row}}} as unknown as SurfaceData
  const cut=()=>soilFans(archive,'t',5,8,[1,0,0,0,.001,0],p,ink)!
  assert.deepEqual([...cut().position],[1,2,3,1,2,3,1,2,3])
  assert.equal(p[3],4)
  assert.equal(cut().parents,undefined,'single-face edits must not claim a planting index')
  ink[4]++
  assert.throws(cut,/Stale seam/)
  ink[4]--
  p[8]++
  assert.throws(cut,/Stale seam/)
  p[8]--
  for(const k of [3,7,11])ink[k]=3
  assert.throws(cut,/Stale seam/)
})
