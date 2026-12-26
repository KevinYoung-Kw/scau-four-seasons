// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {binTriangles,type Shape,type BinTable} from '../src/view/triangleBins'
import {backgroundBins} from '../src/view/partitionTasks'
import {Partitions} from '../src/view/partitions'

function split(input:Shape){
  const work=binTriangles(input)
  for(;;){
    const next=work.next()
    if(next.done)return next.value
  }
}

function sample(continuous:boolean,index32=false){
  const positions:number[]=[],faces:number[]=[]
  for(let i=0;i<3011;i++){
    const size=[0,.009,.033,.091,.2,.41,.68,1.3,2][i%9]
    const x=7*(i%5-2),y=i%3,z=i%11-7
    const offset=positions.length/3
    positions.push(x,y,z, x+size,y,z, x,y+size,z+size/5)
    faces.push(offset,offset+1,offset+2)
  }
  const matrix=new T.Matrix4().makeRotationY(-.81).scale(new T.Vector3(-1,1,.95)).setPosition(0,2,14)
  return {positions:new Float32Array(positions),matrix:matrix.elements,
    index:index32?new Uint32Array(faces):new Uint16Array(faces),continuous}
}

test('triangle bins retain world bounds, cell and face order, thresholds and continuous placement',()=>{
  for(const continuous of [true,false])for(const wide of [true,false]){
    const input=sample(continuous,wide),{records,elements}=split(input)
    const matrix=new T.Matrix4().fromArray(input.matrix)
    const expected=new Map<number,{box:T.Box3;levels:number[][]}>()
    const cuts=continuous?[0]:[0,.00047,.00235,.013,.066,.275]
    for(let i=0;i<input.index.length;i+=3){
      const ids=Array.from(input.index.subarray(i,i+3))
      const [a,b,c]=ids.map(x=>new T.Vector3().fromArray(input.positions,3*x).applyMatrix4(matrix))
      const key=Math.floor((a.x+b.x+c.x)/21)*1048576+Math.floor((a.z+b.z+c.z)/21)*1024+Math.floor((a.y+b.y+c.y)/13.5)
      if(!expected.has(key))expected.set(key,{box:new T.Box3(),levels:cuts.map(()=>[])})
      const target=expected.get(key)!
      target.box.expandByPoint(a).expandByPoint(b).expandByPoint(c)
      const area=b.sub(a).cross(c.sub(a)).length()*.5
      cuts.forEach((v,j)=>{if(area>=v)target.levels[j].push(...ids)})
    }
    assert.equal(records.length,expected.size*(6+cuts.length))
    assert.equal(elements.constructor,input.index.constructor)
    let row=0,offset=0
    for(const {box,levels} of expected.values()){
      assert.deepEqual([...records.subarray(row,row+6)],[...box.min.toArray(),...box.max.toArray()])
      row+=6
      for(const [j,ids] of levels.entries()){
        assert.equal(records[row++],ids.length)
        if(j&&ids.length===levels[j-1].length)continue
        assert.deepEqual([...elements.subarray(offset,offset+ids.length)],ids)
        offset+=ids.length
      }
    }
    assert.equal(offset,elements.length)
  }
})

test('interleaved normalized positions retain their native layout and produce identical fallback draws',()=>{
  const g=new T.BufferGeometry()
  const raw=new T.InterleavedBuffer(new Int16Array([0,0,0,5,32767,0,0,4,0,32767,0,1]),4)
  const attr=new T.InterleavedBufferAttribute(raw,3,0,true)
  g.setAttribute('position',attr);g.setIndex(Array.from({length:4500},(_,i)=>i%3))
  const mesh=new T.Mesh(g),parts=new Partitions(false,false)
  parts.add(mesh)
  const eye=new T.PerspectiveCamera(56,1,.05,150)
  eye.position.z=6;eye.updateMatrixWorld()
  parts.update(eye)
  assert.equal(mesh.geometry.getAttribute('position'),attr)
  assert.equal(mesh.geometry.drawRange.count,4500)
  assert.deepEqual([...mesh.geometry.index!.array],[...g.index!.array])
})

test('background partitioning transfers private ranges, cleans up on abort and falls back on worker failure',async()=>{
  const original=Object.getOwnPropertyDescriptor(globalThis,'Worker')
  const urls:string[]=[]
  const source=sample(true),originalCopy=structuredClone(source)
  let alive=0,mode:'ok'|'blocked'|'pending'='ok'
  class WorkerStub{
    onmessage?:(ev:{data:BinTable[]})=>void
    constructor(url:string){alive++;urls.push(url)}
    postMessage(batch:Shape[],transfer:ArrayBuffer[]){
      if(mode==='blocked')throw Error('blocked')
      const incoming=structuredClone(batch,{transfer})
      if(mode==='ok')queueMicrotask(()=>this.onmessage?.({data:incoming.map(split)}))
    }
    terminate(){alive--}
  }
  Object.defineProperty(globalThis,'Worker',{value:WorkerStub,configurable:true})
  try{
    const a=new AbortController()
    const run=()=>backgroundBins([1,2],()=>source,a.signal,'worker')!
    const result=await run()
    assert.deepEqual(result?.get(1),split(originalCopy))
    assert.deepEqual(result?.get(2),split(originalCopy))
    assert.deepEqual(source,originalCopy)
    mode='blocked'
    assert.equal(await run(),undefined)
    mode='pending'
    const wait=run()
    a.abort()
    await assert.rejects(wait,{name:'AbortError'})
    assert.equal(alive,0)
    assert.equal(urls.length,3)
    for(const url of urls)await assert.rejects(fetch(url))
  }finally{
    if(original)Object.defineProperty(globalThis,'Worker',original)
    else Reflect.deleteProperty(globalThis,'Worker')
  }
})
