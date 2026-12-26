// SPDX-License-Identifier: MIT
// node --import tsx --test next/tests/jolt.test.ts
// bash next/tools/jolt/build.sh --check also compares with native Jolt.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {Quaternion,Vector3} from 'three'
import {initJoints,limit} from '../src/jolt'

const bytes=readFileSync('next/data/joints.wasm')
const pi=Math.PI
const x=(t:number)=>new Quaternion().setFromAxisAngle(new Vector3(1,0,0),t)
const y=(t:number)=>new Quaternion().setFromAxisAngle(new Vector3(0,1,0),t)
const z=(t:number)=>new Quaternion().setFromAxisAngle(new Vector3(0,0,1),t)
const near=(v:number,w:number)=>assert(Math.abs(v-w)<2e-6,v+' vs '+w)
const match=(q:Quaternion,r:Quaternion)=>q.toArray().forEach((v,i)=>near(v,r.toArray()[i]))

test('Jolt swing/twist module',async t=>{
  const module=new WebAssembly.Module(bytes)
  assert.deepEqual(WebAssembly.Module.imports(module),[])
  let count=0
  t.mock.method(globalThis,'fetch',async(url:string)=>{
    assert.equal(url,'./joints.wasm')
    if(++count===1)return new Response(null,{status:503})
    return new Response(new Uint8Array(bytes),{headers:{'content-type':'application/octet-stream'}})
  })
  const q=x(1),copy=q.clone()
  assert.equal(limit(q,0,0,0,0),0)
  assert(q.equals(copy))
  await assert.rejects(initJoints(),/503/)
  assert.equal(limit(q,0,0,0,0),0)
  assert(q.equals(copy))
  const pending=initJoints()
  assert.equal(limit(q,0,0,0,0),0)
  assert(q.equals(copy))
  await Promise.all([pending,initJoints()])
  assert.equal(count,2)

  await t.test('in-range samples and invalid bounds never mutate input',()=>{
    const q=y(.18).multiply(x(.14)),before=q.clone()
    assert.equal(limit(q,-.3,.2,.8,.26),0)
    assert.equal(limit(q,.8,-.4,.8,.26),0)
    assert.equal(limit(q,0,0,NaN,.2),0)
    assert(q.equals(before))
    const zero=new Quaternion(0,0,0,0)
    assert.equal(limit(zero,0,0,0,0),0)
    assert.deepEqual(zero.toArray(),[0,0,0,0])
  })
  await t.test('X twist is asymmetric, signed and preserves a negative representative',()=>{
    for(const sign of [-1,1]){
      const q=y(.33).multiply(x(sign*1.24))
      const r=y(.33).multiply(x(sign>0?.44:-.27))
      assert.equal(limit(q,-.27,.44,.52,.82),sign>0?2:1)
      match(q,r)
      const neg=new Quaternion().fromArray(y(.33).multiply(x(sign*1.24)).toArray().map(n=>-n))
      assert.equal(limit(neg,-.27,.44,.52,.82),sign>0?2:1)
      neg.toArray().forEach((v,i)=>near(v,-r.toArray()[i]))
    }
  })
  await t.test('locked axes, hinges, free rotations and 180 degree singularity',()=>{
    const twist=x(.3),hinge=z(-1.2),swing=y(.7),halfTurn=new Quaternion(0,1,0,0)
    assert.equal(limit(twist,0,0,0,0),3);match(twist,new Quaternion())
    assert.equal(limit(hinge,-.5,.4,0,.42),16);match(hinge,z(-.42))
    assert.equal(limit(swing,-.5,.4,.34,0),8);match(swing,y(.34))
    assert.equal(limit(halfTurn,-pi,pi,pi,pi),0)
    assert.equal(limit(halfTurn,-pi,pi,.42,.8),60);match(halfTurn,y(.42))
  })
  await t.test('the two swing coordinates meet one elliptical boundary',()=>{
    const swing=new Quaternion().setFromAxisAngle(new Vector3(0,1,2).normalize(),1.5)
    const q=swing.multiply(x(1.4))
    assert.equal(limit(q,-.5,.4,.26,.75),60|2)
    near(q.length(),1)
    q.multiply(x(-.4))
    near(q.x,0)
    near((q.y/Math.sin(.13))**2+(q.z/Math.sin(.375))**2,1)
  })

  const exe=process.env.JOLT_NATIVE
  if(exe)await t.test('4096 deterministic rotations against host JPH::SwingTwistConstraintPart',()=>{
    let seed=0x6e696e67
    const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
    const rows=Array.from({length:4096},(_,i)=>{
      const q=new Quaternion(random()-.5,random()-.5,random()-.5,random()-.5).normalize()
      const bounds:[number,number,number,number]=[
        i%7?-random()*pi:0,i%7?random()*pi:0,i%13?random()*pi:0,i%17?random()*pi:0]
      return {q,bounds}
    })
    const input=rows.map(({q,bounds})=>[...q.toArray(),...bounds].map(Math.fround).join(' ')).join('\n')+'\n'
    const ref=execFileSync(exe,[],{input,encoding:'utf8'}).trim().split('\n')
    assert.equal(ref.length,rows.length)
    let max=0
    for(const [i,{q,bounds}] of rows.entries()){
      const [mask,...values]=ref[i].split(' ').map(Number)
      const got=limit(q,...bounds)
      assert.equal(got,mask,'mask at row '+i)
      near(q.length(),1)
      const delta=Math.max(...q.toArray().map((x,j)=>Math.abs(x-values[j])))
      max=Math.max(max,delta)
      assert(delta<2e-6,'row '+i+' differs by '+delta)
    }
    t.diagnostic('Maximum XYZW component difference '+max)
  })
})
