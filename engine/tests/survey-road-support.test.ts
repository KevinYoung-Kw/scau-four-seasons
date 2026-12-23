// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import {gradeHit,roadSupport} from '../scripts/inspection/sitefit/roadSupport'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {surfaceFor} from '../src/content/surface'

test('survey / preserve a grade replacement over its buried slab, not other levels',()=>{
  const slab={id:'surface.ground.0.0',y:0},roof={id:'surface.architecture-roof-1.0.0',y:6}
  const fill={id:'surface.garden-ridge.0.0',y:2},gallery={id:'surface.floor.0.0',y:3}
  assert.equal(gradeHit([],0),undefined)
  assert.equal(gradeHit([roof,slab,gallery],0),slab)
  assert.equal(gradeHit([slab,fill,roof],0),fill)
  assert.equal(gradeHit([slab,{...fill,y:-2}],0),slab)
  assert.equal(gradeHit([gallery,fill,roof],3),gallery)
})

test('survey / installed paths, span, shore and garage hole require distinct evidence',()=>{
  const s=surfaceFor(compile(loadSources('campus'),'campus'))!
  for(const [x,z] of [[107.661,441.464],[86.235,440]]){
    const ridge=roadSupport(s,x,z)
    assert.match(ridge.id!,/^surface\.garden-ridge\./)
    assert.ok(ridge.y-ridge.bed>.75)
  }
  const bridge=roadSupport(s,433.35,485.57)
  assert.match(bridge.id!,/deck|bridge/)
  assert.ok(bridge.y-bridge.bed>6.9)
  assert.equal(bridge.water,false)
  assert.equal(roadSupport(s,-355.34,344.2).water,true)
  assert.equal(roadSupport(s,163.5,501.27).id,undefined)
})
