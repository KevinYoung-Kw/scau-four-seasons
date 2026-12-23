// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {ready} from '../src/kernel/physics'
import {compile} from '../src/content/compiler'
import type {Pack,Vec} from '../src/content/schema'
import {World} from '../src/kernel/world'
import {replay} from '../src/kernel/replay'
import {checkCommand,HZ} from '../src/kernel/protocol'
import {songs,tunes,chart,angle,type Song,type Mode} from '../src/systems/rhythm/songs'
import {seconds,rank,total,grade} from '../src/systems/rhythm/session'
import {readFileSync} from 'node:fs'
import {pickPad} from '../src/view/rhythm/arcade'

await ready()
function fixture(p:Vec=[.52,0,1.5],wall=false):Pack{
  const data:Pack={schema:1,id:'lab',map:'lab',title:'排练室',spawn:'lab.start',entities:[
    {id:'lab.start',name:'起点',p,anchor:{target:[0,1,0]}},
    {id:'lab.slab',name:'地面',p:[0,-.1,0],body:{mode:'fixed',shape:'box',size:[9,.2,9]}},
    {id:'lab.machine',name:'回响',p:[0,1.1,0],body:{mode:'fixed',shape:'box',size:[2.03,2.20,.84]},
      view:{kind:'rhythm'},rhythm:{reach:1.57,songs:[...songs]}}
  ]}
  if(wall)data.entities.push({id:'lab.wall',name:'隔断',p:[0,1,.85],body:{mode:'fixed',shape:'box',size:[3,2,.12]}})
  return data
}
const build=(data:Pack)=>compile([{file:'test.json',data}],'lab')
const def=build(fixture())
function start(w:World,song:Song,mode:Mode=0){
  w.advance(10)
  w.run({type:'use'},'agent')
  assert.equal(w.rhythm.inspect(w).session?.phase,'select')
  for(let n=0;n<3&&w.rhythm.inspect(w).session?.song!==song;n++)w.run({type:'rhythm',op:'next'})
  assert.equal(w.rhythm.inspect(w).session?.song,song)
  if(mode)w.run({type:'rhythm',op:'level'})
  w.run({type:'rhythm',op:'play'})
  return w.rhythm.active!.round!
}

test('rhythm / proximity follows front, left and right, distance and line of sight',()=>{
  for(const [x,z,wall,side] of [[-.65,1.57,false,0],[.64,1.52,false,1],[.6,1.56,true,null],
    [.64,2.4,false,null],[.64,-1.3,false,null],[1.8,.96,false,null]] as const){
    const w=new World(build(fixture([x,0,z],wall)))
    try{
      w.advance(8)
      const p=w.actor.p.slice()
      assert.equal(w.rhythm.focus(w)?.side??null,side)
      w.run({type:'use'})
      assert.equal(w.rhythm.active?.side??null,side)
      if(side!==null){
        assert.equal(w.describeActor().focus?.kind,'rhythm')
        w.run({type:'rhythm',op:'exit'})
        assert(!w.rhythm.active)
        // The standing capsule continues to settle against the real floor.
        assert(Math.hypot(...w.actor.p.map((x,i)=>x-p[i]))<.001)
      }
    }finally{w.dispose()}
  }
})

test('rhythm / uniform installations tie interaction and collision to the sized box, not its mat',()=>{
  for(const s of [.94,1.1,1.14])for(const dir of [-1,1]){
    const data=fixture([dir*.509*s,0,.42*s+1.55])
    const machine=data.entities[2]
    assert.equal(machine.body?.shape,'box')
    if(machine.body?.shape!=='box')throw Error('missing box')
    machine.body.size=[2.03*s,2.2*s,.84*s]
    machine.p[1]=1.1*s
    const w=new World(build(data))
    try{
      w.advance(12)
      const focus=w.rhythm.focus(w)
      assert.equal(focus?.side,dir>0?1:0)
      assert(Math.abs(focus!.distance-1.55)<.001)
      assert.equal(w.physics.box([1.002*s,1,.41*s],[.012,.01,.01],['player']),machine.id)
      assert.equal(w.physics.box([0,.1,.72*s],[.012,.05,.012],['player']),null)
    }finally{w.dispose()}
  }
  const distorted=fixture()
  const body=distorted.entities[2].body
  if(body?.shape!=='box')throw Error('missing box')
  body.size[1]*=1.1
  assert.throws(()=>build(distorted),/rhythm-cabinet|uniformly scaled/i)
})

test('rhythm / invalid commands and invalid cabinet definitions are rejected before play',()=>{
  for(const cmd of [{op:'down'},{op:'down',lane:8},{op:'up',lane:-1},{op:'up',lane:1.5},
    {op:'play',lane:2},{op:'award'},{op:'play',score:99999}])assert(checkCommand({type:'rhythm',...cmd}))
  for(let lane=0;lane<8;lane++)assert.equal(checkCommand({type:'rhythm',op:'down',lane}),null)
  const bad=fixture()
  bad.entities[2].rhythm!.songs=['lagoon','lagoon']
  assert.throws(()=>build(bad),/rhythm-cabinet|twin console/i)
  const missing=fixture()
  delete missing.entities[2].body
  assert.throws(()=>build(missing),/rhythm-cabinet|twin console/i)
  assert.deepEqual([0,-.051,.08,-.14,.18].map(grade),['perfect','perfect','good','late','miss'])
})

test('rhythm / touch coordinates are clockwise on the projected glass, with a centre dead zone',()=>{
  const w=new World(def)
  try{
    start(w,'lagoon')
    const d=w.rhythm.active!
    for(let i=0;i<8;i++){
      const x=Math.cos(angle(i)),y=Math.sin(angle(i))
      for(const r of [.165,.354,.432])assert.deepEqual(pickPad(r*x,r*y,d),{lane:i})
    }
    for(const r of [0,.125,.55])assert.equal(pickPad(r,0,d),undefined)
    w.run({type:'rhythm',op:'pause'})
    assert.deepEqual(pickPad(0,0,d),{op:'resume'})
    w.run({type:'rhythm',op:'menu'})
    assert.deepEqual(pickPad(0,.21,d),{op:'play'})
    assert.deepEqual(pickPad(.287,0,d),{op:'next'})
    assert.deepEqual(pickPad(-.287,0,d),{op:'previous'})
  }finally{w.dispose()}
})

for(const song of songs)for(const mode of [0,1] as const)test('rhythm / deterministic full combo on the selected master · '+song+' / '+mode,()=>{
  const w=new World(def)
  try{
    const r=start(w,song,mode),s=chart(song,mode)
    assert.equal(r.mode,mode)
    assert.equal(s.lanes.length,mode?8:4)
    assert(s.notes.length>150)
    assert(s.notes.some(n=>n.pair)&&s.notes.some(n=>n.length))
    assert.equal(s.notes.some(n=>n.from!==undefined),!!mode)
    assert(s.notes.every(n=>n.at>=4*s.beat&&n.at+n.length<s.duration))
    assert(s.notes.filter(n=>n.next!==undefined).every(n=>{
      const j=s.notes[s.notes.indexOf(n)+1]
      return j.lane===n.next&&j.from===n.lane&&Math.abs(j.at-n.at-s.beat*.5)<1e-7
    }))
    const schedule=new Map<number,{lane:number;op:'down'|'up'}[]>()
    for(const n of s.notes){
      const tick=Math.round(n.at*HZ)
      for(const [key,op] of [[tick,'down'],[tick+Math.max(2,Math.ceil(n.length*HZ)+1),'up']] as const)
        schedule.set(key,[...schedule.get(key)??[],{lane:n.lane,op}])
    }
    const master=readFileSync('art/ripple/'+song+'.mp3')
    // 160 kb/s CBR plus Xing header, ID3 and codec delay. A different
    // length song or an accidentally imported original must fail.
    assert(Math.abs(master.length/20000-s.duration)<.14)
    assert(master.subarray(0,1024).includes('BarkTunes'))
    assert(master.subarray(0,1024).includes(s.title))
    assert(master.subarray(0,1024).includes('CC BY 4.0'))
    for(let i=1;i<=Math.ceil(s.duration*HZ)+1;i++){
      for(const cmd of schedule.get(i)??[])w.request({type:'rhythm',...cmd},'agent')
      w.step()
    }
    assert.equal(r.perfect,s.notes.length)
    assert.equal(r.peak,s.notes.length)
    assert.equal(r.misses,0)
    assert.equal(total(r),100000)
    assert.equal(rank(r),'S')
    assert.equal(w.rhythm.inspect(w).session?.phase,'result')
    const logs=w.events.since(0).events
    const result=logs.filter(e=>e.type==='rhythm.finished')
    assert.equal(result.length,1)
    assert.equal(result[0].data?.score,100000)
    if(song==='orbit'){
      const history=replay(def,w.recording).history.events
      assert.deepEqual(history.find(e=>e.type==='rhythm.finished'),result[0])
    }
    w.run({type:'rhythm',op:'play'})
    assert.equal(w.rhythm.active?.round?.points,0)
  }finally{w.dispose()}
})

test('rhythm / pause freezes ticks, dropped holds miss, re-grips score only once',()=>{
  for(const mode of ['drop','release','regrab','timeout']){
    const w=new World(def)
    try{
      const r=start(w,'soda'),s=tunes.soda,i=s.notes.findIndex(n=>n.length>0),n=s.notes[i]
      w.advance(Math.round(n.at*HZ)-1)
      w.run({type:'rhythm',op:'down',lane:n.lane})
      assert.equal(r.judged[i],'hold')
      assert.deepEqual(r.attacks.at(-1),{lane:n.lane,tick:w.state.tick,hit:true})
      assert.equal(w.rhythm.command({type:'rhythm',op:'level'},w.state.tick),'song-playing')
      assert.equal(w.rhythm.active?.mode,0)
      w.advance(6)
      if(mode==='release')w.run({type:'rhythm',op:'up',lane:n.lane})
      else if(mode!=='timeout'){
        w.run({type:'rhythm',op:'pause'})
        assert.equal(r.attacks.length,0)
        const before=seconds(r,w.state.tick)
        w.advance(126)
        assert.equal(seconds(r,w.state.tick),before)
        w.run({type:'rhythm',op:'resume'})
        assert.equal(seconds(r,w.state.tick),before)
        if(mode==='regrab')w.run({type:'rhythm',op:'down',lane:n.lane})
      }
      w.advance(56)
      const ok=mode==='regrab'||mode==='timeout'
      assert.equal(r.judged[i],ok?'perfect':'miss')
      assert.equal(r.hits,ok?1:0)
      w.run({type:'rhythm',op:'up',lane:n.lane})
      assert.equal(r.hits,ok?1:0)
    }finally{w.dispose()}
  }
})

test('rhythm / skip all, return, restart, reload and walk away without a stuck input',()=>{
  const w=new World(def)
  try{
    const r=start(w,'lagoon')
    w.advance(Math.ceil(tunes.lagoon.duration*HZ)+5)
    assert.equal(r.misses,tunes.lagoon.notes.length)
    assert.equal(rank(r),'D')
    w.run({type:'rhythm',op:'next'})
    assert.equal(w.rhythm.inspect(w).session?.song,'soda')
    w.run({type:'rhythm',op:'play'})
    const save=w.save()
    w.load(save)
    assert.equal(w.rhythm.inspect(w).session,null)
    w.run({type:'use'})
    assert(w.rhythm.active)
    w.run({type:'move',forward:-1,right:0})
    w.advance(160)
    assert.equal(w.rhythm.inspect(w).session,null)
  }finally{w.dispose()}
})
