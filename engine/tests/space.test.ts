// SPDX-License-Identifier: MIT
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import type {Vec} from '../src/content/schema'
import {clamp,dist,forward,look,plane,vadd} from '../src/kernel/math'
import {ready} from '../src/kernel/physics'
import {World} from '../src/kernel/world'
import {replay} from '../src/kernel/replay'
import {Space} from '../src/systems/space'

await ready()
const campus=compile(loadSources('campus'),'campus')
const workshop=compile(loadSources('workshop'),'workshop')

test('space / a zone guide uses the pavilion stairs and stops on the actual entry event',()=>{
  const w=new World(campus)
  try{
    w.advance(24)
    const s=w.space,id='garden.zone.pavilion'
    const plan=s.route({id})
    assert(plan.reachable&&plan.arrival)
    assert(plan.via.includes('route.garden.hall'))
    assert(!s.route({id},'travel').allowed)
    assert(s.arrived(id,plan.arrival))
    const under=vadd(plan.arrival,[0,-3,0])
    assert(!s.arrived(id,under)&&!s.progress(plan,under).arrived)
    w.run({type:'mark',id})
    assert.equal(w.actor.destination,id)
    // Follow the published route using movement commands, without teleporting.
    walk: for(const q of plan.points.slice(1)){
      let steps=0
      while(plane(w.actor.p,q)>.14){
        if(w.inside(id))break walk
        assert(++steps<160,'walk blocked '+JSON.stringify(w.actor.p))
        w.request({type:'look',yaw:look(w.actor.p,q),pitch:0})
        w.request({type:'move',right:0,forward:clamp(plane(w.actor.p,q),.16,1)})
        w.advance(4)
      }
    }
    w.run({type:'move',right:0,forward:0});w.advance(19)
    assert(w.inside(id)&&s.arrived(id)&&s.progress(plan).arrived)
    assert(!w.actor.destination)
    const facts=w.events.since(0).events.filter(e=>e.target===id&&e.subject==='player')
    const entered=facts.filter(e=>e.type==='zone.entered')
    const arrived=facts.filter(e=>e.type==='navigation.arrived')
    assert.equal(entered.length,1)
    assert.equal(arrived.length,1)
    assert.equal(entered[0].tick,arrived[0].tick)
  }finally{w.dispose()}
})

test('space / queries cannot load distant contacts, mutate returned vectors into the world or change replay',()=>{
  const w=new World(campus)
  try{
    const s=new Space(w),stream=w.physics.stream!
    w.advance(24)
    const inspect=()=>structuredClone({save:w.save(),events:w.events.since(),stats:stream.stats,
      active:[...stream.active.keys()],pending:stream.pending.size,recording:w.recording})
    const before=inspect()
    // The bag keeps Xiyuan's dining hall floor live even from across campus.
    // Riding there still crosses unloaded tiles and uses a static plan.
    const bag='errand.supper',meal=s.describe(w.position(bag))
    assert(w.physics.dynamic.includes(bag))
    assert.equal(meal.evidence,'live')
    assert.equal(meal.reason?.code,'item.occupied')
    assert.equal(meal.reason?.id,bag)
    for(const id of ['campus.js.sixth','campus.hs.sky','campus.xy.terrace','campus.east-bank','campus.red']){
      const p=w.position(id)
      const evidence=id==='campus.xy.terrace'?'live':'static'
      const site=s.describe(p)
      assert.equal(site.evidence,evidence,id)
      assert.equal(site.support?.evidence,evidence,id)
      const travel=s.resolve({id},'travel')
      assert(travel.allowed&&travel.evidence===evidence,id)
      const route=s.route({id},'ride')
      assert(route.allowed&&route.arrival&&route.evidence==='static')
      assert(s.progress(route,w.actor.p).distance!>100)
      assert.equal(s.arrived(id),false)
      s.trace(route.points[0],route.points.at(-1)!)
      route.requested[0]=0;route.arrival[1]=0;route.points[0][2]=0
      assert.notEqual(p[0],0)
    }
    assert.deepEqual(inspect(),before)
    w.run({type:'travel',id:'campus.js.sixth'})
    w.advance(22)
    const goal=w.position('campus.js.second'),p=s.route({point:goal})
    assert(p.reachable&&p.distance>80&&p.arrival)
    assert.equal(s.progress(p).arrived,false)
    assert.equal(s.progress(p,goal).arrived,true)
    assert.equal(s.arrived('campus.js.second'),false)
    assert.equal(s.trace(w.actor.p,goal).reason?.code,'road.level')
    assert.deepEqual(replay(w.def,w.recording).snapshot,w.save())
  }finally{w.dispose()}
})

test('space / a marker keeps its original shore, map permissions and a distinct reachable arrival',()=>{
  const w=new World(campus)
  try{
    w.advance(25)
    const s=new Space(w),road=s.navigation.outdoor!
    const wet:Vec=[1037.798,road.surfaceAt(1037.798,-385.746),-385.746]
    w.run({type:'pin',p:wet},'agent')
    const id='navigation.pin',p=s.route({id}),reason=p.reasons[0]
    assert(p.reachable&&p.approach&&p.arrival)
    assert.deepEqual(p.requested,wet)
    assert.equal(reason.code,'edge.water')
    assert(reason.tile!==undefined&&reason.source?.file===w.def.atlas!.contact.path)
    assert(!w.physics.outside(p.arrival))
    assert(s.progress(p,p.arrival).arrived&&s.arrived(id,p.arrival))
    assert(!s.arrived(id,wet))
    for(const target of [{id},{point:w.position('arena.point.plaza')},{id:'park.plaza'}]){
      const travel=s.route(target,'travel')
      assert(!travel.allowed&&travel.blocked==='not-a-destination'&&!travel.arrival)
    }
    assert.equal(s.describe([1610,0,0]).reason?.code,'edge.map')
    assert.equal(s.describe([118.2,.1,512],'ride').status,'clear')
    assert(!s.route({id:'arena.point.court'},'ride').parking)
    assert(s.describe(w.position('campus.red'),'ride').surface?.pedestrian)
    assert.equal(s.describe(w.position('campus.red'),'ride').status,'clear')
    const ride=s.route({id:'campus.js.sixth'},'ride')
    assert(ride.parking&&ride.reachable)
    assert(s.progress(ride).parking!<ride.distance&&s.progress(ride,ride.parking).parking!<.05)
    assert(!s.route({id:'campus.js.sixth'},'walk').parking)
    const travel=s.route({id:'campus.js.sixth'},'travel')
    assert(travel.allowed&&travel.points.length===1&&travel.distance===0)
    assert(s.describe([417,road.surfaceAt(417,480),480]).surface?.deck)
    const level=s.route({point:[417,road.data.height(417,480),480]})
    assert(!level.reachable&&level.reasons[0].code==='road.level')
  }finally{w.dispose()}
})

test('space / upper gallery reached by an entrance, parking and the same travel restrictions as the actor',()=>{
  const w=new World(campus),id='fleet.blue'
  try{
    const s=new Space(w),point:Vec=[152.6,5.22,506.22]
    w.run({type:'travel',id:'campus.east-bank'})
    w.advance(22)
    w.run({type:'summon',id});w.run({type:'ride',id});w.advance(w.actor.transition!.duration+2)
    const p=s.route({point})
    assert(p.reachable&&p.mode==='ride'&&p.arrival&&p.parking&&p.via.includes('route.upper'))
    assert.equal(p.arrival[1],5.22)
    assert(!s.progress(p,[point[0],.1,point[2]]).arrived)
    const denied=s.route({id:'arena.point.north'},'travel')
    assert(!denied.allowed&&denied.blocked==='dismount-first')
    const facts=w.run({type:'travel',id:'arena.point.north'})
    assert(facts.some(f=>f.type==='command.rejected'&&f.data?.reason===denied.blocked))
  }finally{w.dispose()}
})

test('space / second map distinguishes current door, imminent lock, solid wall and transport permission',()=>{
  const w=new World(workshop,true)
  try{
    w.advance(15)
    const s=new Space(w),a:Vec=[0,.1,-1],b:Vec=[0,.1,1],target={id:'workshop.hall'}
    assert(!s.navigation.outdoor)
    assert.equal(s.trace(a,b).reason?.code,'gate.closed')
    assert(s.route(target).reasons.some(r=>r.code==='gate.opening'))
    assert.equal(s.route(target,'ride').blocked,'mode.unavailable')
    w.run({type:'debug.gate',id:'workshop.door',mode:'open'},'debug')
    w.advance(90)
    assert.equal(s.trace(a,b).status,'clear')
    w.run({type:'debug.gate',id:'workshop.door',mode:'closed'},'debug')
    assert(w.state.gates['workshop.door'].fraction>.9)
    const issue=s.trace(a,b).reason!
    assert.equal(issue.code,'gate.locked')
    assert.equal(issue.id,'workshop.door')
    assert(issue.at[2]>-1&&issue.at[2]<0&&issue.source?.file==='content/packs/workshop.json')
    assert(!s.route(target).reachable)
    assert(s.route(target,'travel').allowed)
    const wall=s.trace([-2,.1,-2],[-2,.1,2]).reason!
    assert(wall.code==='space.obstacle'&&wall.source?.pointer.startsWith('/entities/'))
    assert(!s.route({point:[-2,.1,0]}).allowed)
  }finally{w.dispose()}
})

for(const [map,id] of [[campus,'grounds.bench-06'],[workshop,'workshop.bench']] as const){
  test('space / follow the chosen approach, sit and stand from '+id,()=>{
    const w=new World(map)
    try{
      const s=new Space(w)
      w.advance(36)
      const plan=s.route({id})
      assert(plan.reachable&&plan.arrival&&plan.interaction)
      const seat=w.seats.resolve(plan.interaction.slot)!
      assert(plane(plan.arrival,vadd(seat.p,forward(seat.yaw),1.22))<.04)
      const back=vadd(seat.p,forward(seat.yaw),-.72)
      assert(!s.arrived(id,back)&&!s.progress(plan,back).arrived)
      for(const q of plan.points.slice(1)){
        let steps=0
        while(plane(w.actor.p,q)>.14){
          assert(++steps<160,'walk blocked '+JSON.stringify(w.explain()))
          w.request({type:'look',yaw:look(w.actor.p,q),pitch:0})
          w.request({type:'move',right:0,forward:clamp(plane(w.actor.p,q),.16,1)})
          w.advance(5)
        }
      }
      w.run({type:'move',right:0,forward:0});w.advance(24)
      assert(dist(w.actor.p,plan.arrival)<.18&&s.arrived(id)&&s.progress(plan).arrived)
      w.run({type:'sit',id:plan.interaction.slot})
      assert(w.actor.transition);w.advance(w.actor.transition.duration+2)
      assert.equal(w.actor.seated?.slot,plan.interaction.slot)
      w.run({type:'stand'});w.advance(w.actor.transition!.duration+2)
      assert(!w.actor.seated&&w.actor.grounded)
    }finally{w.dispose()}
  })
}

test('space / one XZ carries several authored floors and both levels of a bridge',()=>{
  const w=new World(campus)
  try{
    const s=new Space(w),stream=w.physics.stream!,before=stream.stats
    const upper=s.describe(w.position('campus.js.sixth')),floors=upper.surface!.levels
    assert(floors.some(q=>Math.abs(q.y-8.57)<.02)&&floors.some(q=>Math.abs(q.y-24.29)<.02))
    assert(upper.support&&Math.abs(upper.support.y-24.29)<.02&&upper.support.evidence==='static')
    const bridge=s.describe([417,9.26,480]).surface!
    assert(bridge.levels.some(q=>q.id.startsWith('surface.zijing-deck.')&&Math.abs(q.y-9.26)<.015))
    assert(!bridge.levels.some(q=>q.id.startsWith('surface.deck.')))
    assert(bridge.levels.some(q=>q.id.startsWith('surface.ground.')&&Math.abs(q.y-.9)<.015))
    assert.deepEqual(stream.stats,before)
  }finally{w.dispose()}
})

test('space / a travel preflight considers held cargo and cannot move it or dislodge a blocker',()=>{
  const w=new World(workshop,true)
  try{
    const s=new Space(w),id='workshop.hall',ball='workshop.ball',crate='workshop.crate'
    w.advance(24)
    w.run({type:'look',yaw:look(w.actor.p,w.position(ball)),pitch:-.15})
    w.run({type:'grab',id:ball})
    assert.equal(w.actor.held,ball)
    const dest=w.landing(w.defs.get(id)!),cargo=w.carryPoint(w.defs.get(ball)!,dest)
    assert(s.resolve({id},'travel').allowed)
    // Offset the crate to catch the ball but leave the player's capsule clear.
    w.run({type:'debug.place',id:crate,p:vadd(cargo,[.23,0,0])},'debug')
    const before=w.save(),blocked=s.resolve({id},'travel')
    assert(!blocked.allowed&&blocked.reasons[0].code==='cargo-blocked',JSON.stringify({blocked,cargo,crate:w.position(crate)}))
    assert.deepEqual(w.save(),before)
    const denied=w.run({type:'travel',id})
    assert(denied.some(e=>e.type==='command.rejected'&&e.data?.reason===blocked.reasons[0].code))
    assert.equal(w.actor.held,ball)
  }finally{w.dispose()}
})

test('space / an independently authored stop can be walked to without granting fast travel',()=>{
  const id='guest.gather',file='content/packs/guest.json'
  const def=compile([...loadSources('workshop'),{file,data:{
    schema:1,id:'guest',map:'workshop',title:'访客',requires:['workshop'],
    entities:[{id,name:'集合处',p:[3.26,.1,-6.74],anchor:{target:[0,1.7,-2]}},
      {id:'guest.hidden',name:'坡道下',p:[4.5,.1,-5.1],anchor:{target:[0,1.7,-2]}}]
  }}],'workshop')
  const w=new World(def)
  try{
    w.advance(22)
    const space=new Space(w),plan=space.route({id})
    assert(plan.reachable&&plan.source?.file===file&&plan.arrival,JSON.stringify(plan))
    assert(dist(plan.arrival,w.position(id))<.04)
    assert.equal(space.route({id},'travel').blocked,'not-a-destination')
    assert.equal(space.route({id:'guest.missing'}).blocked,'unknown-id')
    const hidden=space.route({id:'guest.hidden'})
    assert(!hidden.reachable&&hidden.reasons[0].id==='workshop.ramp')
  }finally{w.dispose()}
})

test('world / authored maps accept pins and preserve a particular seat as destination',()=>{
  const w=new World(workshop)
  try{
    w.advance(25)
    const point:Vec=[7,.1,-7]
    assert.equal(w.containsPin(point),true)
    assert.equal(w.containsPin([90,0,0]),false)
    assert.equal(w.containsPin([0,800,0]),false)
    w.run({type:'pin',p:point},'agent')
    assert.deepEqual(w.state.pin,point)
    const slot=[...w.seats.byKey.keys()].find(id=>dist(w.seats.resolve(id)!.p,w.actor.p)>3)!
    assert.ok(slot)
    w.run({type:'mark',id:slot},'agent')
    assert.equal(w.actor.destination,slot)
    assert.equal(w.targetName(slot),w.seats.resolve(slot)!.name)
    assert.deepEqual(w.position(slot),w.seats.resolve(slot)!.p)
    const snapshot=w.save()
    w.run({type:'unmark'})
    w.load(snapshot)
    assert.equal(w.actor.destination,slot)
    assert.deepEqual(w.state.pin,point)
    assert.equal(w.space.route({id:slot}).interaction?.slot,slot)
  }finally{w.dispose()}
})

test('world / art-derived shelter can be traced to triangles and keeps open courtyards dry only in fair weather',()=>{
  const w=new World(campus)
  try{
    w.run({type:'weather',mode:'rain',seconds:.1})
    w.advance(22)
    for(const id of ['campus.hs.sky','campus.hs.lobby','campus.js.sixth','campus.xy.terrace']){
      w.run({type:'travel',id})
      assert.equal(w.conditions.weather.covered,true,id)
      const part=w.conditions.contact.roof!
      assert.match(part.id,/^surface\.cover\./)
      const face=w.explain(part.id)!.definition!
      assert.ok('vertices' in face&&face.vertices.length===9&&face.source)
    }
    for(const id of ['arena.point.plaza','campus.hs.yard','campus.js.tree','campus.xy.street']){
      w.run({type:'travel',id})
      assert.equal(w.conditions.weather.covered,false,id)
    }
  }finally{w.dispose()}
})
