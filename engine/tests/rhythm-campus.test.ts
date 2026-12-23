// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {plane} from '../src/kernel/math'
import {ready} from '../src/kernel/physics'
import {World} from '../src/kernel/world'
import type {Vec} from '../src/content/schema'

test('campus / walk past the maker hall sign and use either cabinet from the same floor',async()=>{
  await ready()
  const def=compile(loadSources('campus'),'campus')
  const w=new World(def)
  try{
    const machine=w.defs.get('ripple.cabinet')!
    assert(machine.body?.shape==='box')
    assert.deepEqual(machine.body.size,[2.233,2.42,.924])
    assert(Math.abs(machine.p[1]-machine.body.size[1]/2+1.15)<.001)
    w.physics.ensure(machine.p)
    // The back of the refitted shell should still clear the wall by 7 cm.
    const envelope:Vec=[machine.body.size[0]+.14,machine.body.size[1]-.014,machine.body.size[2]+.14]
    assert.equal(w.physics.box(machine.p,envelope,['player',machine.id],machine.yaw),null)
    const walk=(goal:Vec)=>{
      for(let i=0;i<240&&plane(w.actor.p,goal)>.11;i++){
        const [x,,z]=w.actor.p
        w.request({type:'look',yaw:Math.atan2(x-goal[0],z-goal[2]),pitch:-.11},'agent')
        w.run({type:'move',forward:Math.min(1,plane(w.actor.p,goal)*3),right:0})
      }
      assert(plane(w.actor.p,goal)<=.11,'Blocked before '+goal)
      assert(Math.abs(w.actor.p[1]-goal[1])<.17,'Unexpected level at '+goal)
    }
    for(const id of ['district.maker18.door','district.maker18.lobby']){
      w.run({type:'travel',id},'agent')
      w.advance(36)
      assert(plane(w.actor.p,w.position(id))<.09)
      const plan=w.space.navigation.to('campus.arcade')
      assert(plan.reachable&&!plan.approach)
      assert(plane(plan.points.at(-1)!,w.position('campus.arcade'))<.05)
      for(const p of plan.points)walk(p)
      assert(!w.rhythm.focus(w))
      for(const side of [1,0]){
        walk([1063.04,-1.13,side?668.07:666.8])
        w.run({type:'move',forward:0,right:0})
        w.advance(16)
        assert.equal(w.rhythm.focus(w)?.side,side)
        assert.equal(w.rhythm.inspect(w).near?.playlist?.length,3)
        w.run({type:'use'},'agent')
        assert.equal(w.rhythm.active?.id,'ripple.cabinet')
        assert.equal(w.rhythm.active?.side,side)
        assert.equal(w.rhythm.inspect(w).session?.phase,'select')
        w.run({type:'cancel'},'agent')
        assert(!w.rhythm.active)
      }
    }
  }finally{w.dispose()}
})
