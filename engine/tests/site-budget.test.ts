// SPDX-License-Identifier: MIT
import * as T from 'three'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {WorkQueue} from '../src/app/work'
import {SiteBudget} from '../src/view/siteBudget'

const turn=()=>new Promise<void>(resolve=>queueMicrotask(resolve))
const empty=function*(){}
function fixture(prime?:(root:T.Group)=>Promise<unknown>){
  const scene=new T.Scene(),eye=new T.PerspectiveCamera(),root=new T.Group()
  const budget=new SiteBudget(scene,new WorkQueue(1),64,prime)
  const geometry=new T.BufferGeometry()
  const color=new T.InterleavedBuffer(new Float32Array(12),4)
  geometry.setAttribute('position',new T.BufferAttribute(new Float32Array(24),3))
  geometry.setAttribute('alpha',new T.InterleavedBufferAttribute(color,1,3))
  geometry.setAttribute('rgb',new T.InterleavedBufferAttribute(color,3,0))
  geometry.setIndex([0,1,2])
  const attrs=geometry.attributes,index=geometry.index
  const excluded=new T.Mesh(new T.BoxGeometry())
  excluded.visible=false
  root.add(new T.Mesh(geometry),new T.Mesh(geometry),excluded)
  const frame=async(used=0)=>{budget.frame(eye,used);await turn()}
  const fresh=()=>{
    assert.equal(root.parent,null)
    assert.equal(scene.children.length,0)
    assert.equal(geometry.attributes,attrs)
    assert.equal(geometry.index,index)
    assert.equal(geometry.boundingSphere,null)
  }
  return {scene,eye,root,geometry,frame,budget,fresh}
}

test('Site vertices share storage, split at attribute boundaries and never draw or change the original mesh',async()=>{
  const {scene,root,geometry,frame,budget,fresh}=fixture()
  await frame(64)
  const job=budget.prepare(root,empty(),new AbortController().signal)
  fresh()
  for(const expected of [96,48]){
    await frame()
    assert.equal(scene.children.length,1)
    const [proxy]=scene.children[0].children
    assert.ok(proxy instanceof T.Mesh)
    assert.equal(proxy.geometry,geometry)
    assert.equal(proxy.material.visible,false)
    assert.equal(proxy.castShadow,false)
    assert.equal(proxy.frustumCulled,false)
    assert.equal(root.parent,null)
    assert.deepEqual(Object.values(geometry.attributes).map(a=>a.array.byteLength),[expected])
  }
  await frame()
  await job
  fresh()
  assert.equal(budget.metrics.bytes,144)
  assert.equal(budget.metrics.peakBytes,96)
  assert.equal(budget.metrics.uploads,2)
})

test('Cancelling a partly uploaded site restores its attributes before disposal and permits a fresh visit',async()=>{
  const {root,frame,budget,fresh}=fixture(),a=new AbortController()
  await frame()
  const job=budget.prepare(root,empty(),a.signal)
  a.abort()
  await assert.rejects(job,{name:'AbortError'})
  fresh()
  const next=budget.prepare(root,empty(),new AbortController().signal)
  await frame()
  await frame()
  await next
  fresh()
})

test('Boot, travel and capture drains do not wait for another animation frame',async()=>{
  const {root,frame,budget,fresh}=fixture()
  const signal=new AbortController().signal
  await budget.prepare(root,empty(),signal)
  fresh()
  assert.equal(budget.metrics.uploads,0)
  await frame()
  const job=budget.prepare(root,empty(),signal)
  await budget.drain(job)
  fresh()
  assert.equal(budget.metrics.uploads,1)
})

test('A heavy partition generator yields to a displayed frame and closes on cancellation',async()=>{
  const {root,frame,budget,fresh}=fixture(),a=new AbortController()
  let count=0,closed=false
  function* heavy(){
    try{for(;;){count++;yield}}finally{closed=true}
  }
  await frame()
  const job=budget.prepare(root,heavy(),a.signal)
  assert.equal(budget.metrics.slices,1)
  const before=count
  await turn()
  assert.equal(count,before)
  await frame()
  assert.equal(budget.metrics.slices,2)
  assert.ok(count>before)
  a.abort()
  await assert.rejects(job,{name:'AbortError'})
  assert.equal(closed,true)
  fresh()
})

test('Site warm-up overlaps partitioning and visible vertex uploads, but handover waits for program readiness',async()=>{
  const marks:string[]=[]
  let done!:()=>void
  const {root,frame,budget,fresh}=fixture(model=>{
    assert.equal(model,root)
    marks.push('compile')
    return new Promise<void>(resolve=>{done=resolve})
  })
  function* partition(){marks.push('partition')}
  await frame()
  const job=budget.prepare(root,partition(),new AbortController().signal).then(()=>marks.push('shown'))
  await frame()
  await frame()
  fresh()
  assert.equal(budget.metrics.uploads,2)
  assert.deepEqual(marks,['compile','partition'])
  assert.equal(budget.metrics.programFrames,1)
  done()
  await turn()
  await frame()
  await job
  assert.deepEqual(marks,['compile','partition','shown'])
})

test('An abort and a travel drain both break a pending link, and the old link cannot wake its replacement',async()=>{
  const release:(()=>void)[]=[]
  const {root,frame,budget,fresh}=fixture(()=>new Promise<void>(resolve=>release.push(resolve)))
  root.clear()
  const abort=new AbortController()
  await frame()
  const job=budget.prepare(root,empty(),abort.signal)
  abort.abort()
  await assert.rejects(job,{name:'AbortError'})
  let shown=false
  const next=budget.prepare(root,empty(),new AbortController().signal).then(()=>{shown=true})
  release[0]()
  await turn()
  await frame()
  assert.equal(shown,false)
  await budget.drain(next)
  assert.equal(shown,true)
  assert.equal(release.length,2)
  release[1]()
  fresh()
})

test('Warm-up failure leaves regular material compilation available on first render',async()=>{
  for(const prime of [()=>{throw new Error('no renderer')},()=>Promise.reject(new Error('driver lost'))]){
    const {root,frame,budget,fresh}=fixture(prime)
    await frame()
    const job=budget.prepare(root,empty(),new AbortController().signal)
    await frame()
    await frame()
    await job
    fresh()
    assert.equal(budget.metrics.uploads,2)
  }
})

test('an expired arrival cannot bypass uploads or release a later arrival twice',async()=>{
  const {root,frame,budget,fresh}=fixture(),first=new AbortController(),second=new AbortController()
  const live=new AbortController().signal
  let done!:()=>void,done2!:()=>void
  const a=budget.drain(new Promise<void>(r=>{done=r}),first.signal)
  const b=budget.drain(new Promise<void>(r=>{done2=r}),second.signal)
  first.abort()
  done();await a
  await frame()
  await budget.prepare(root,empty(),live)
  assert.equal(budget.metrics.uploads,0)
  second.abort()
  const job=budget.prepare(root,empty(),live)
  assert.equal(budget.metrics.uploads,1)
  done2();await b
  await budget.drain(job)
  fresh()
})
