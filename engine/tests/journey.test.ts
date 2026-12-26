// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import {Journey} from '../src/view/journey'

function trip(){
  let ready!:()=>void,fail!:()=>void
  const done=new Promise<void>((ok,no)=>{ready=ok;fail=()=>no(Error('offline'))})
  return {done,ready,fail}
}
test('journey / hold only the discontinuous view, not a hot site, a continuous swing or a passing tile',async()=>{
  const j=new Journey(),pending=trip()
  assert(!j.sample([5,0,10],()=>assert.fail('already primed')))
  for(let frame=1;frame<80;frame++)
    assert(!j.sample([5+frame,Math.sin(frame)*.45,10],()=>assert.fail('continuous')))
  assert(!j.sample([680,5,2],()=>undefined))
  assert(j.sample([680,15,2],()=>pending.done))
  assert(j.waiting&&j.pending)
  pending.ready();await pending.done
  assert(!j.waiting&&j.pending)
  assert(!j.sample([680,15,2],()=>assert.fail('do not fetch again')))
  assert.equal(j.metrics.waits,1)
  assert.equal(j.metrics.completed,1)
})
test('journey / abandoned, rejected and stalled page loads cannot trap or expose a later destination',async()=>{
  let now=0
  const j=new Journey(()=>now,1800),old=trip(),next=trip(),offline=trip()
  const sample=(x:number,job:Promise<void>)=>j.sample([x,0,0],()=>job)
  assert(!sample(0,old.done));assert(sample(500,old.done));assert(sample(-180,next.done))
  old.ready();await old.done
  assert(j.waiting)
  now=1800
  assert(!sample(-180,next.done));assert.equal(j.metrics.timeouts,1)
  assert(sample(400,offline.done))
  next.ready();await next.done
  assert(j.waiting)
  offline.fail();await offline.done.catch(()=>{})
  assert(!sample(400,offline.done))
  assert.equal(j.metrics.failures,1)
  assert.equal(j.metrics.abandoned,1)
})

test('journey / unthrottled work loses its cover at retarget or timeout, never the newer cover',async()=>{
  let now=0
  const j=new Journey(()=>now,2000),old=trip(),latest=trip(),signals:AbortSignal[]=[]
  const sample=(x:number,t=latest)=>j.sample([x,0,0],(_,cover)=>{signals.push(cover);return t.done})
  assert(!sample(1));assert(sample(100,old));assert(!signals[0].aborted)
  assert(sample(200));assert(signals[0].aborted&&!signals[1].aborted)
  old.ready();await old.done
  assert(!signals[1].aborted&&j.waiting)
  now=2000
  assert(!sample(200));assert(signals[1].aborted)
  latest.ready();await latest.done
  assert.equal(j.metrics.completed,0)
  assert.equal(j.metrics.abandoned,1)
  assert.equal(j.metrics.timeouts,1)
})
