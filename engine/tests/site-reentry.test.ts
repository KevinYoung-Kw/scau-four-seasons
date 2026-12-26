// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {Group,Scene} from 'three'
import {createResources} from '../src/app/resources'
import type {PlacedModel} from '../src/content/modelRegions'
import {SiteStream} from '../src/view/siteStream'

const path='models/park.glb',bytes=new Uint8Array([1,2,3,4])
const file={bytes:bytes.byteLength,sha256:createHash('sha256').update(bytes).digest('hex')}
const site={site:'garden',asset:'park',sha256:file.sha256,bounds:[0,0,1,1] as PlacedModel['bounds']}
const entry:PlacedModel={...site,owner:{id:'gate',name:'Gate',p:[0,0,0]},entity:'gate',bytes:file.bytes,
  source:{...site,render:[]}}

function fixture(){
  let status=200
  const files=createResources({[path]:file},{request:async()=>status===200?new Response(bytes):
    status===0?new Response(new Uint8Array([4,3,2,1])):new Response(null,{status})})
  const stream=new SiteStream({entries:[entry],load:async(_,signal)=>{
    await files.read(path,signal)
    return new Group()
  }},new Scene(),async()=>()=>{},true,()=>{})
  const visit=async(x=0)=>{stream.focus(x,0);await stream.settle()}
  return {files,stream,visit,reply:(code:number)=>{status=code}}
}
for(const status of [404,410])test('Site re-entry / '+status+' only recovers after a verified visit, full exit and cooldown',async t=>{
  let now=0
  t.mock.method(performance,'now',()=>now)
  const {files,stream,visit,reply}=fixture()
  await visit()
  await visit(100)
  reply(status);await visit()
  assert.equal(files.metrics.attempts,3)
  assert.equal(stream.metrics.ready.length,0)
  now=70000
  await visit();await visit(77);await visit()
  assert.equal(files.metrics.attempts,3)
  await visit(100);await visit()
  assert.equal(files.metrics.attempts,5)
  reply(200)
  await visit(100);await visit()
  now+=59999;await visit()
  assert.equal(files.metrics.attempts,5)
  now++;await visit()
  assert.equal(files.metrics.attempts,6)
  assert.deepEqual(stream.metrics.ready,['park'])
  assert.deepEqual(stream.metrics.errors,[])
})

test('Site re-entry / first missing asset and subsequent integrity failures stay blocked',async t=>{
  let now=0
  t.mock.method(performance,'now',()=>now)
  for(const initial of [true,false]){
    const {files,stream,visit,reply}=fixture()
    if(!initial){await visit();await visit(100)}
    reply(initial?404:0)
    await visit()
    reply(200)
    for(let i=0;i<3;i++){now+=70000;await visit(100);await visit()}
    assert.equal(files.metrics.attempts,initial?2:3)
    assert.equal(stream.metrics.ready.length,0)
    assert.equal(stream.metrics.errors.length,1)
  }
})
