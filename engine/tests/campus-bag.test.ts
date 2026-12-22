// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {newDay,readDay,dayAction,earnKeepsake,restock} from '../src/systems/campusBag'
import {measure,collect,moveItems,validStock,campusItems,bagLimit,type Stock} from '../src/systems/inventory'
import type {Fact} from '../src/kernel/events'

test('campus bag / stacking and gram limits apply before either stock changes',()=>{
  const before:Stock={water:7,book:1},pack:Stock={water:2}
  const limit={slots:1,grams:2120}
  assert.equal(collect(before,pack,campusItems,limit),2)
  assert.deepEqual(before,{water:5,book:1})
  assert.deepEqual(measure(pack,campusItems),{slots:1,count:4,grams:2120,value:72})
  assert.equal(moveItems(before,pack,'water',1,campusItems,{slots:12,grams:2649}),false)
  assert.equal(moveItems(before,pack,'water',0,campusItems,bagLimit),false)
  assert.equal(moveItems(before,pack,'water',-3,campusItems,bagLimit),false)
  assert.equal(moveItems(pack,pack,'water',1,campusItems,bagLimit),false)
  assert.deepEqual(pack,{water:4})
  assert.deepEqual(before,{water:5,book:1})
  for(const invalid of [[],null,{tea:0},{bread:1.4},{book:NaN},{water:24},{unknown:1},{constructor:3},JSON.parse('{"__proto__":3}')])
    assert.equal(validStock(invalid,campusItems,bagLimit),false)
})

test('campus bag / lockers, energy, nearby boxes, first awards and older files',()=>{
  const d=newDay(),site=d.stashes[0]
  const cold=structuredClone(d)
  assert.equal(new Set(d.stashes.map(s=>s.name)).size,19)
  assert.ok(d.stashes.every(s=>validStock(s.items,campusItems,{slots:160,grams:180000})))
  dayAction(d,'gather','',site)
  dayAction(d,'store','sports')
  dayAction(d,'get','milk')
  dayAction(d,'put','milk',site)
  dayAction(d,'use','water')
  assert.equal(d.energy,84)
  assert.deepEqual(site.items,{milk:1})
  assert.equal(d.locker.sports,1)
  assert.equal(d.bag.sports,undefined)
  assert.equal(d.bag.water,undefined)
  dayAction(d,'use','bread')
  assert.equal(d.energy,100)
  const complete:Fact={type:'activity.completed',subject:'sport.sprint',target:'player',id:4,tick:57,origin:'physics'}
  const missed:Fact={...complete,type:'badminton.finished',target:'court.a',data:{player:2,opponent:11}}
  assert.deepEqual(earnKeepsake(d,[complete,complete,missed]),['联赛奖杯'])
  assert.deepEqual(earnKeepsake(readDay(JSON.stringify(d)),[complete]),[])
  assert.deepEqual(readDay(JSON.stringify(d)),d)
  assert.deepEqual(readDay(null),cold)
  const old={...d,stashes:d.stashes.slice(0,5),rewards:undefined}
  old.stashes[0].name='广场补给箱'
  old.stashes[0].p=[1234,12,34]
  const migrated=readDay(JSON.stringify(old))
  assert.deepEqual(migrated.stashes[0].p,cold.stashes[0].p)
  assert.deepEqual(migrated.stashes[0].items,{milk:1})
  assert.deepEqual(migrated.stashes[8],cold.stashes[8])
  assert.throws(()=>readDay(JSON.stringify({...d,energy:300})))
  assert.throws(()=>readDay(JSON.stringify({...d,bag:{permit:1}})))
})

test('campus bag / midnight replenishes snacks without removing deposits or duplicating collectibles',()=>{
  const day=newDay(),box=day.stashes[0],gift=day.stashes[11]
  box.items={water:2,bar:3}
  gift.items={}
  const hour:Fact={subject:'world',type:'time.hour',data:{hour:0,day:1},id:42,tick:11850,origin:'system'}
  assert.equal(restock(day,[{...hour,data:{hour:23}}]),0)
  assert.equal(restock(day,[hour]),1)
  assert.deepEqual(box.items,{bar:3,water:2,sports:1})
  assert.deepEqual(gift.items,{})
  assert.equal(restock(day,[hour]),0)
})
