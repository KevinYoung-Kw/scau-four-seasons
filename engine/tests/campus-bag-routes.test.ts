// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {ready} from '../src/kernel/physics'
import {World} from '../src/kernel/world'
import {newDay,restock,withinReach} from '../src/systems/campusBag'

test('campus bag / navigate with authored entrances, basement pin and campus clock',async()=>{
  await ready()
  const w=new World(compile(loadSources('campus'),'campus'))
  try{
    w.step()
    const start=w.save(),day=newDay()
    assert.equal(day.stashes.length,19)
    for(const site of day.stashes){
      w.load(start)
      const id=site.anchor??'navigation.pin'
      if(!site.anchor)w.run({type:'pin',p:site.p})
      assert.ok(w.space.route({id}).reachable,site.name)
      if(site.anchor){
        assert.ok(w.space.route({id},'travel').allowed,site.name)
        w.run({type:'travel',id})
        w.advance(12)
        assert.ok(withinReach(w,site),site.name)
      }else{
        assert.equal(w.actor.destination,'navigation.pin')
        assert.equal(withinReach(w,site),false)
      }
    }
    w.load(start)
    delete day.stashes[0].items.bar
    w.run({type:'time',hour:23.9999999})
    const events=w.run({type:'cycle',pace:'fast'})
    assert.equal(restock(day,events),1)
    assert.equal(day.stashes[0].items.bar,1)
  }finally{w.dispose()}
})
