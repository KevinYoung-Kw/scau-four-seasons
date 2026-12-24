// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {ready} from '../src/kernel/physics'
import {World} from '../src/kernel/world'
import {vehicleDirectory} from '../src/systems/vehicleDirectory'
import {dist} from '../src/kernel/math'

await ready()
const def=compile(loadSources('campus'),'campus')
const id='fleet.stock.002'
test('fleet / complete current map, stable pages and multi-term name, code and live district',()=>{
  const w=new World(def)
  try{
    const before=w.save(),seq=w.events.seq,pages=Array.from(w.physics.stream!.active.keys())
    const find=vehicleDirectory(w),total=find().total
    assert.equal(total,w.rides.length)
    const seen:string[]=[]
    for(let offset:number|undefined=0;offset!==undefined;){
      const page=find({offset,limit:19})
      assert.equal(page.matched,total)
      assert(page.items.length<=19)
      seen.push(...page.items.map(x=>x.id))
      offset=page.next
    }
    assert.deepEqual(seen,find({limit:500}).items.map(v=>v.id))
    assert.deepEqual(new Set(seen),new Set(w.rides.map(v=>v.id)))
    for(let i=1;i<seen.length;i++)assert(dist(w.actor.p,w.position(seen[i-1]))<=dist(w.actor.p,w.position(seen[i])))
    assert.equal(find({kind:'car'}).matched,19+1)
    assert.deepEqual(find({kind:'car',text:'厢式轻卡'}).items.map(v=>v.id),['fleet.parcel42'])
    assert.equal(find({kind:'bus'}).matched,3)
    assert.equal(find({kind:'bike'}).matched,289+28)
    const canopy='fleet.depot.canopy'
    for(const text of ['三轮车 Ｈ９０２９','蓝篷','车牌H9029','#H9029','电三轮 H9029'])
      assert.deepEqual(find({text}).items.map(v=>v.id),[canopy],text)
    assert.equal(find({text:'四轮 H9029'}).matched,0)
    assert.equal(find({text:'H90 单车'}).matched,7)
    assert.equal(find({text:'H90 电瓶车'}).matched,21)
    assert.deepEqual(find({kind:'bike',text:'青柠'}).items.map(v=>v.id),['clean.mint'])
    assert(!seen.includes('clean.patrol')&&!seen.includes('hn001.lab'))
    assert.equal(find({text:'小蓝 002'}).matched,0)
    assert.equal(find({text:'车牌002'}).items[0].id,id)
    const machine=find({text:'嵩山 小黄 ００２'}).items
    assert.deepEqual(machine.map(x=>x.id),[id])
    assert.equal(find({text:'ＳＵＶ 教2'}).items[0].id,'fleet.street.teaching-wagon')
    machine[0].position[0]=NaN
    assert(Number.isFinite(find({text:id}).items[0].position[0]))
    for(const q of [[],null,{limit:501},{offset:-1},{recent:'true'},{text:'路'.repeat(97)},{kind:'anything'},{debug:true}])
      assert.throws(()=>find(q as never),/invalid-fleet-query/)
    assert.deepEqual(w.save(),before)
    assert.equal(w.events.seq,seq)
    assert.deepEqual(Array.from(w.physics.stream!.active.keys()),pages)
  }finally{w.dispose()}
})

test('fleet / original pose is a snapshot, fresh reads reflect summons, motion, rider and history',()=>{
  const w=new World(def)
  try{
    w.advance(24)
    const first=vehicleDirectory(w)
    assert.equal(first({recent:true}).matched,0)
    const before=first({text:id}).items[0]
    w.run({type:'mark',id})
    assert(vehicleDirectory(w)({text:id}).items[0].marked)
    w.run({type:'summon',id});w.advance(18)
    const second=vehicleDirectory(w)
    assert(second({text:id}).items[0].distance<5)
    assert(second({text:'西北广场 002'}).items.some(v=>v.id===id))
    assert(!second({text:'嵩山 002'}).items.some(v=>v.id===id))
    w.run({type:'use'})
    assert.equal(w.actor.transition?.host,id)
    assert.equal(vehicleDirectory(w)({text:id}).items[0].state,'transfer')
    w.advance(w.actor.transition!.duration+3)
    w.run({type:'move',forward:1,right:0});w.advance(67)
    const driven=vehicleDirectory(w)({recent:true})
    assert.equal(driven.items[0].id,id)
    assert.equal(driven.items[0].state,'riding')
    assert(driven.items[0].odometer>0&&driven.items[0].speed>0)
    assert.equal(first({recent:true}).matched,0)
    assert.deepEqual(first({text:id}).items[0],before)
    assert.deepEqual(driven.items[0].position,w.position(id))
  }finally{w.dispose()}
})

test('fleet / a vehicle-free scene exposes no campus names or placeholders',()=>{
  const source={schema:1,id:'stage',map:'stage',title:'空场',spawn:'start',entities:[
    {id:'start',name:'门口',p:[0,.02,0],anchor:{target:[0,1,-1]}},
    {id:'pad',name:'地坪',p:[0,-.1,0],body:{mode:'fixed',shape:'box',size:[40,.2,40]}}
  ]}
  const w=new World(compile([{file:'stage.json',data:source}],'stage'))
  try{
    const directory=vehicleDirectory(w)
    assert.equal(directory().total,0)
    assert.deepEqual(directory({kind:'bus'}).items,[])
  }finally{w.dispose()}
})
