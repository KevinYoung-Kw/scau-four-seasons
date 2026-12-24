// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {compile} from '../src/content/compiler'
import type {Entity,Pack} from '../src/content/schema'
import {loadSources} from '../src/content/load'
import {matchesPlace,namedPlot,placeEvidence,placeMatcher} from '../src/content/places'
import {context} from '../src/authoring/discovery'
import {ready} from '../src/kernel/physics'
import {World} from '../src/kernel/world'

await ready()
const sources=loadSources('campus'),def=compile(sources,'campus')
const candidates=def.entities.filter(e=>e.anchor?.travel||e.ride||namedPlot(e))
const find=(q:string)=>candidates.filter(e=>matchesPlace(def,e,placeMatcher(q)))
const scope=(e:Entity,q:string)=>placeEvidence(def,e,placeMatcher(q))?.scope
const survey=(s:string)=>JSON.parse(readFileSync('content/campus/'+s+'.json','utf8'))

test('places / the map and Agent resolve the same entrances as the start directory',()=>{
  for(const [q,id] of [
    ['紫金桥西','campus.zijing'],['紫荆桥东岸','campus.east-bank'],['紫金桥东','campus.east-bank'],
    ['东门停车场','district.huijinggate.parking'],['顺丰','district.tsexpress.canopy'],
    ['蓝色厢式轻卡','huashan.driver'],['华山快递站','huashan.shelves'],['HN001','hn001.start']
  ]){
    assert.deepEqual(find(q).filter(e=>e.anchor?.travel).map(e=>e.id),[id],q)
  }
  // A building query also returns labelled doors absent from the small atlas.
  const hall=find('华山9栋快递站').filter(e=>e.anchor?.travel)
  assert.deepEqual(hall.map(e=>e.id).sort(),['huashan.outward','huashan.parcel','huashan.shelves','huashan.sorting'])
  assert.deepEqual(hall.filter(e=>e.anchor?.aliases?.includes('华山9栋快递站')).map(e=>e.id),['huashan.shelves'])
})

test('places / every survey record is either bound once or pending with a reason and a source',()=>{
  const index=survey('index'),links=survey('links'),places=survey('places')
  const named=candidates.filter(namedPlot),assigned=named.flatMap(e=>e.plot!.inventory)
  const entries=Object.values(index.districts).flatMap((d:any)=>Object.entries(d.inventory))
  assert.deepEqual(index.coverage,places.coverage)
  assert.equal(index.ref,links.ref);assert.equal(places.ref,links.ref)
  assert.equal(entries.length,372)
  assert.equal(named.length,242)
  assert.equal(named.filter(e=>e.plot!.inventory.length).length,224)
  assert.deepEqual(assigned.sort(),Object.keys(links.bindings).sort())
  assert.equal(assigned.length,225)
  assert.equal(Object.keys(links.candidates).length,20)
  for(const [id,row] of entries as [string,any][]){
    if(row.engine){
      const plot=named.find(e=>e.id===(row.engine.plot??row.engine.entity))!
      assert(plot.plot!.inventory.includes(id),id)
      assert(find(id).includes(plot),id)
      assert(!row.pending&&!row.candidate)
    }else{
      assert.match(row.pending.source,/^content\/campus\/buildings\.csv#row=\d+$/)
      assert(row.pending.reason)
      const hits=find(id)
      if(row.pending.reason==='group-only'){
        assert.equal(hits.length,1,id)
        assert.equal(scope(hits[0],id),'group-only')
        assert.equal(hits[0].id,row.candidate.plot)
      }else assert.deepEqual(hits,[],id)
    }
  }
  for(const e of named){
    assert(e.plot!.model>=4&&e.plot!.contacts>0)
    for(const a of e.plot!.aliases??[]){
      assert(a.source.includes('#'))
      assert(find(a.name).includes(e),a.name)
    }
  }
})

test('places / shared groups, map points and component names never become independent doors',()=>{
  for(const [query,key,type] of [
    ['教五B','957193796','group-only'],['QN-001','957193796','assigned'],
    ['华山九栋','614119148','group-only'],['教五D','957193796','group-only'],
    ['丁颖楼','614119192','assigned'],['西园食堂','317102401','assigned'],
    ['西亚兴安','205502524','component'],['ZX022','986109451','component'],
    ['创客空间','205502513','point'],['农业工程实验楼','875393862','landmark']
  ]){
    const plot=find(query).find(e=>e.plot?.key===key)
    assert(plot,query);assert.equal(scope(plot,query),type,query)
    assert(!plot.anchor,query)
  }
  assert(find('教3').some(e=>e.id==='campus.js.sixth'))
  assert(find('第三教学大楼').some(e=>e.id==='campus.js.second'))
  assert.deepEqual(find('TS-012'),[])
  assert.deepEqual(find('HS-038'),[])
})

test('places / Agent and phone agree on a named landing and its shared exterior',()=>{
  const w=new World(def)
  try{
    const before=JSON.stringify([w.state,w.recording])
    for(const q of ['ＨＳ－０１２','hs12','华山十二栋','华山区学生宿舍12幢','HS-013','华山 13 栋']){
      const expected=q.includes('13')?'campus.hs.dorm13':'campus.hs.dorm12'
      const results=context(w,sources,{schema:1,query:q})
      const room=q.includes('13')?'district.hs17.mixed':'district.hs17.open'
      const named=q.startsWith('华山')
      assert.deepEqual(results.items.map(row=>row.id).sort(),[expected,'campus.plot.613986275',...(named?[room]:[])])
      if(named)assert.ok(results.items.find(row=>row.id===room)?.capabilities.includes('travel'))
      assert.deepEqual(find(q).map(e=>e.id).sort(),results.items.map(row=>row.id))
      const entry=results.items.find(row=>row.id===expected)!
      assert.equal(entry.place?.scope,'model-corridor')
      assert.equal(entry.place?.match?.entry,entry.id)
      assert.match(entry.place!.match!.source,/locations\.json#/)
      assert(entry.capabilities.includes('travel')&&!entry.writable)
      const group=results.items.find(row=>row.id==='campus.plot.613986275')!
      assert.equal(group.place?.scope,'group-only')
      assert(!group.capabilities.includes('travel')&&!group.writable)
    }
    const place=context(w,sources,{schema:1,query:'QN-002'}).items[0].place!
    assert.equal(place.scope,'group-only')
    assert.match(place.match!.source,/buildings\.csv#row=/)
    assert.equal(context(w,sources,{schema:1,query:'TS-012'}).total,0)
    assert.equal(JSON.stringify([w.state,w.recording]),before)
  }finally{w.dispose()}
})

test('places / compiler rejects a fabricated corridor or group and missing model evidence',()=>{
  const src=loadSources('campus')
  const get=(key:string)=>src.flatMap(s=>(s.data as Pack).entities??[]).find(e=>e.plot?.key===key)!.plot!
  const hall=get('613986275'),branch=hall.aliases![0],org=branch.entry
  branch.entry='campus.xy.dining'
  assert.throws(()=>compile(src,'campus'),/plot-corridor/)
  branch.entry=org
  const pair=get('614119148'),old=pair.candidates
  pair.candidates=[]
  assert.throws(()=>compile(src,'campus'),/plot-group/)
  pair.candidates=old
  pair.model=0
  assert.throws(()=>compile(src,'campus'),/plot-evidence/)
})

test('places / level approaches and parking advice keep the full riding route and unchanged world',()=>{
  const w=new World(def)
  try{
    w.advance(24)
    for(const cmd of ['summon','ride'] as const)w.run({type:cmd,id:'fleet.blue'},'agent')
    w.advance(w.actor.transition!.duration+2)
    const before=JSON.stringify([w.state,w.events.seq,w.recording])
    const road=w.space.navigation.outdoor!
    for(const [key,warning] of [['693481413','route.clearance'],['986109451','route.steep'],['205495150','route.steep']]){
      const id='campus.plot.'+key,goal=w.position(id)
      const plan=w.space.route({id},'ride'),foot=w.space.route({id},'walk')
      assert(plan.allowed&&plan.reachable&&plan.parking&&plan.approach&&plan.arrival)
      assert.equal(plan.advisory?.code,warning,id)
      assert(road.parking(plan.parking)&&road.parking(plan.arrival))
      assert.deepEqual(plan.arrival,foot.arrival)
      assert.deepEqual(plan.points.at(-1),plan.arrival)
      assert.notDeepEqual(plan.arrival,plan.parking)
      assert.notDeepEqual(plan.arrival,goal)
      const why=plan.reasons.find(r=>r.code===warning)!
      assert(why.source?.file&&why.cell!==undefined&&why.tile!==undefined)
      assert.deepEqual(why.at,plan.advisory?.at)
      assert.equal(why.evidence,'static')
    }
    assert.equal(JSON.stringify([w.state,w.events.seq,w.recording]),before)
  }finally{w.dispose()}
})
