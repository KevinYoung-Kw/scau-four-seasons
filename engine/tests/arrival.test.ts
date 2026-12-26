// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import {startupMeter,coverOpening} from '../src/app/arrival'

test('only verified first-frame assets and assembled models advance the loading meter',()=>{
  const values:number[]=[]
  const meter=startupMeter({small:{bytes:1},large:{bytes:7},deferred:{bytes:512}},['small','small','large'],2,v=>values.push(v))
  meter.decoded('deferred')
  meter.decoded('small')
  meter.decoded('small')
  meter.assembled()
  meter.decoded('large')
  meter.assembled()
  meter.assembled()
  assert.deepEqual(values,[15,22,71,78])
})
test('maps without GLBs still complete the same loading phase',()=>{
  const values:number[]=[]
  const meter=startupMeter({world:{bytes:3}},['world'],0,v=>values.push(v))
  meter.decoded('world')
  assert.deepEqual(values,[78])
})

test('opening / release the input gate on both fast and slow neighbourhoods',async()=>{
  let seen!:AbortSignal,finished=false
  await coverOpening(async signal=>{
    seen=signal
    assert.equal(signal.aborted,false)
    await Promise.resolve()
    finished=true
  })
  assert.ok(finished&&seen.aborted)
  let comeBack!:()=>void
  const blocked=new Promise<void>(resolve=>{comeBack=resolve})
  let late=false
  await coverOpening(async signal=>{
    seen=signal
    await blocked
    if(!signal.aborted)late=true
  },0)
  assert.ok(seen.aborted)
  comeBack();await blocked
  assert.equal(late,false)
  await assert.rejects(coverOpening(async()=>{throw Error('loading failed')}),/loading failed/)
})
