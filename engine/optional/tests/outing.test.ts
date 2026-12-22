// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import * as T from '../../src/app/extraGraphics'
import {FieldArt} from '../breakout/air'
import {shell} from '../breakout/skyline'
import * as inv from '../../src/systems/inventory'
import {Network} from '../breakout/lanes'
import {Round} from '../breakout/match'
import {landingAt} from '../breakout/flight'
import {availability,buildCaches,circleAt,contact,exits,inGarage,makeCircles,outside,randomSource,span} from '../breakout/rules'
import {PersonalStore,bag,catalogue,deploy,finish,manage,newProfile,readProfile,type Finish} from '../breakout/profile'
import {World} from '../../src/kernel/world'
import {compile} from '../../src/content/compiler'
import {loadSources} from '../../src/content/load'
import {ready} from '../../src/kernel/physics'
import {HZ} from '../../src/kernel/protocol'
import {dist} from '../../src/kernel/math'
import type {Vec} from '../../src/content/schema'

const network=new Network(JSON.parse(readFileSync('local/outing/lanes.json','utf8')))
const types=catalogue(inv)

test('field / overflight preserves campus extent, facade colours and window markers',()=>{
  const art=new FieldArt(T)
  try{
    const bytes=gunzipSync(readFileSync('local/outing/skyline.bin.gz'))
    assert.equal(bytes.length%28,0)
    const g=shell(T,art,bytes)
    const points=g.getAttribute('position'),paint=g.getAttribute('paint'),panes=g.getAttribute('paneCorner')
    assert.equal(points.count,3*bytes.length/28)
    assert.equal(points.count,paint.count)
    assert.equal(points.count,panes.count)
    g.computeBoundingBox()
    const {min,max}=g.boundingBox!
    assert.ok(min.x< -1400&&max.x>1400&&min.z< -950&&max.z>660)
    assert.ok(min.y> -120&&max.y<136&&max.y>35)
    assert.ok(paint.array.some((n,i)=>i%4===3&&n===6))
    assert.ok(panes.array.some(n=>n>0))
  }finally{art.dispose()}
})
test('field / walkable floor changes, ring, permits and all cache rolls',()=>{
  const start=network.closest([146,.1,480])
  for(const pace of ['quick','standard'] as const){
    const duration=span(pace),ports=exits(network,duration),[a,b,c]=ports
    assert.equal(ports.length,12)
    for(const e of ports){
      const goal=network.closest(e.p)
      assert.ok(dist(e.p,network.points[goal])<2.8)
      assert.ok(network.route(start,goal).length>0)
    }
    assert.equal(availability(a,0,true),'wait')
    assert.equal(availability(b,2,false),'locked')
    assert.equal(availability(b,2,true),'open')
    assert.equal(availability(c,c.closes,false),'closed')
    b.used=b.limit
    assert.equal(availability(b,1,true),'closed')
    const series=makeCircles(network,randomSource(13))
    const ring=circleAt(series,duration*.75,duration)
    assert.equal(ring.stage,4)
    assert.equal(outside([ring.p[0],-4.7,ring.p[2]],ring),false)
    assert.equal(outside([164,-4.7,531],{...ring,p:[164,0,531]}),true)
    const first=circleAt(series,0,duration)
    for(const site of network.data.sites)assert.ok(!outside(site.at,first))
    for(let i=1;i<series.length;i++){
      const [x,z,r]=series[i],before=series[i-1]
      assert.ok(Math.hypot(x-before[0],z-before[1])+r<=before[2]+.001)
    }
    assert.equal(outside(ring.p,ring),false)
    assert.equal(circleAt(series,duration,duration).r,0)
  }
  assert.deepEqual(network.data.area,[-1600,-1152,3200,1984])
  assert.equal(network.drops.length,11)
  assert.equal(network.data.sites.length,44)
  for(const d of network.drops){
    const start=network.closest(d.p)
    for(const e of network.drops){
      if(e.key!==d.key)assert.ok(network.route(start,network.closest(e.p)).length>0)
    }
  }
  for(let seed=0;seed<12;seed++){
    const boxes=buildCaches(network,types,randomSource(seed))
    assert.equal(boxes.length,26)
    assert.ok(new Set(boxes.map(b=>b.kind)).size>=4)
    assert.ok(boxes.filter(b=>Math.hypot(b.p[0]-146,b.p[2]-508)<78).length<=3)
    for(const d of network.drops)assert.ok(boxes.some(b=>dist(b.p,d.p)<16))
    assert.ok(boxes.every(b=>Object.keys(b.items).every(k=>types.has(k)&&k!=='token')))
    assert.ok(boxes.some(b=>b.items.permit))
    assert.ok(boxes.some(b=>inGarage(b.p)))
  }
  assert.ok(contact([0,1,0],[0,1,6],[0,0,2],1.78)<1)
  assert.equal(contact([0,1,0],[0,1,6],[0,-4.7,2],1.78),Infinity)
})

test('field / one withdrawal, one payment, loss on exit and conflicting tabs',()=>{
  let data:string|null=null
  const db={getItem:()=>data,setItem:(_key:string,v:string)=>{data=v}}
  const account=new PersonalStore(db,inv,types),other=new PersonalStore(db,inv,types)
  account.write(p=>manage(p,inv,types,'equip','water'))
  assert.throws(()=>other.write(p=>deploy(p,'rival')))
  const o=account.write(p=>deploy(p,'one'))
  assert.deepEqual(o,{water:1})
  assert.deepEqual(account.data.loadout,{})
  assert.throws(()=>account.write(p=>deploy(p,'two')))
  const f:Finish={id:'one',end:'extract',items:{...o,permit:1},place:6,seconds:44,searched:3,tags:2,exit:'A'}
  account.write(p=>finish(p,f,inv,types))
  const saved=data
  account.write(p=>finish(p,f,inv,types))
  assert.equal(data,saved)
  const p=readProfile(data,inv,types)
  assert.equal(p.credits,1600+600+150+240)
  assert.equal(p.locker.permit,1)
  assert.equal(p.escaped,1)
  manage(p,inv,types,'equip','permit')
  deploy(p,'two')
  finish(p,{...f,id:'two',end:'quit'},inv,types)
  assert.equal(p.locker.permit,undefined)
  assert.equal(p.escaped,1)
  deploy(p,'three')
  finish(p,{...f,id:'three',end:'champion',place:1},inv,types)
  assert.equal(p.locker.token,1)
  assert.equal(p.titles,1)
  assert.throws(()=>readProfile(JSON.stringify({...newProfile(),credits:-1}),inv,types))
})

test('field / automatic landing and equipment across all districts and a custom point',async()=>{
  await ready()
  const w=new World(compile(loadSources('campus'),'campus'))
  try{
    w.step()
    const home=w.save()
    const selected=landingAt(w,network,-1238,-638)
    assert.ok(selected&&!selected.key&&selected.label.includes('自选落点'))
    for(const [i,drop] of [...network.drops,selected].entries()){
      w.activityAllows=undefined
      w.load(home)
      const match=new Round(w,network,inv,types,'glide',{},'quick',110+i,()=>{},drop)
      assert.equal(match.bots.length,23)
      const phases=new Set<string>()
      let grounded=0
      for(let j=0;j<62*HZ&&grounded<65;j++){
        match.before()
        const events=w.step()
        match.after(events)
        assert.ok(!events.some(e=>e.type==='actor.recovered'),drop.label)
        phases.add(match.phase)
        if(match.phase==='play')grounded++
      }
      assert.deepEqual([...phases],['flight','fall','glide','play'],drop.label)
      assert.ok(w.actor.grounded&&dist(w.actor.p,drop.p)<1.3,drop.label+' missed '+w.actor.p)
      assert.equal(w.actor.held,'kit.wave',drop.label)
    }
  }finally{w.dispose()}
})

test('field / final ring resolves the last rival and credits one champion reward',async()=>{
  await ready()
  const w=new World(compile(loadSources('campus'),'campus'))
  try{
    w.step()
    const profile=newProfile(),id='final'
    const match=new Round(w,network,inv,types,id,deploy(profile,id),'quick',2231,()=>{},network.drops[1])
    // Isolate the last second of stage six. Position the final pair on two
    // different sides of the boundary and let the zone resolve the round.
    const [x,z,,y]=match.circles.at(-1)!
    w.actor.p=[x,y,z]
    w.actor.v=[0,0,0]
    w.physics.place(w.actor.p)
    match.phase='play'
    match.landedAt=1-match.duration
    for(const b of match.bots){b.state='out';b.hp=0}
    const rival=match.bots[0]
    rival.state='in';rival.hp=10;rival.landed=true
    rival.p=[...network.drops.find(d=>dist(d.p,w.actor.p)>150)!.p]
    assert.equal(match.living,2)
    match.before();match.after(w.step())
    assert.equal(match.ring.stage,6)
    assert.equal(match.outOfBounds,false)
    assert.ok(match.ports.every(p=>availability(p,match.age,true)==='closed'))
    assert.equal(match.living,1)
    assert.equal(match.result?.end,'champion')
    assert.equal(match.result?.place,1)
    const report=finish(profile,match.result!,inv,types)
    assert.equal(finish(profile,match.result!,inv,types),report)
    assert.equal(profile.locker.token,1)
    assert.equal(profile.titles,1)
    assert.equal(report.bonus,2400)
  }finally{w.dispose()}
})

test('field / engine flight, contested cache, vehicle, ticket extraction and return to campus',async()=>{
  await ready()
  const w=new World(compile(loadSources('campus'),'campus'))
  try{
    w.step()
    const home=w.save()
    const crate=[...w.position('freight.crate')] as Vec
    const m=new Round(w,network,inv,types,'trip',{vest:1,permit:1},'quick',1234,()=>{},network.drops[0])
    const advance=(seconds:number)=>{
      for(let i=0;i<Math.round(seconds*HZ)&&!m.result;i++){
        m.before();m.after(w.step())
      }
    }
    w.request({type:'travel',id:'district.poyang.south'})
    advance(5.5)
    assert.equal(m.phase,'flight')
    assert.ok(w.actor.p[1]>101)
    assert.ok(w.position('freight.crate')[2]>574)
    advance(m.flightTime-5.5+.04)
    assert.equal(m.phase,'fall')
    advance(6.7)
    assert.equal(m.phase,'glide')
    advance(14)
    assert.equal(m.phase,'play')
    assert.ok(dist(w.actor.p,m.drop.p)<1.3)
    assert.equal(w.actor.held,'kit.wave')
    assert.ok(w.actor.grounded)
    // The physical tool and its actual remaining rounds survive storing,
    // interrupted reloading and a ride. A queued trigger must stay inert.
    w.request({type:'aim',raised:true});advance(.45)
    w.request({type:'activate'});advance(.52)
    assert.equal(m.clip,7)
    const reserves=m.reserves
    w.request({type:'reload'});advance(.12)
    assert.ok(w.actor.device?.feed)
    m.toggleWeapon()
    w.request({type:'activate'});advance(2.4)
    assert.equal(m.holstered,true)
    assert.equal(w.actor.held,null)
    assert.equal(w.physics.stored.get('kit.wave')?.carrier,'player')
    assert.ok(!w.physics.dynamic.includes('kit.wave'))
    assert.equal(w.physics.object('kit.wave').isEnabled(),false)
    assert.equal(m.clip,7)
    assert.equal(m.reserves,reserves)
    assert.ok(m.consume('vest'))
    assert.equal(m.you.guard,60)
    // The fixtures below position a player next to the relevant mechanism.
    // All subsequent interactions use the same inventory and world ticks.
    const stand=(p:Vec)=>{w.actor.p=[...p];w.actor.v=[0,0,0];w.physics.place(w.actor.p);advance(.2)}
    const box=m.boxes.find(c=>c.name.startsWith('体育馆北门'))!
    box.opened=true;box.claimed=true
    stand(network.points[box.access!])
    assert.equal(m.interact(),box)
    m.interact()
    assert.equal(m.searched,1)
    assert.ok(inv.collect(box.items,m.items,types,bag)>0)
    assert.equal(m.canReach({...box,p:[box.p[0],-4.684,box.p[2]]}),false)
    stand([153,-4.684,495])
    w.request({type:'look',yaw:Math.PI/2,pitch:-.06});advance(.32)
    assert.equal(m.prompt()?.ride,'fleet.garage.a19')
    const car='fleet.garage.a19'
    assert.equal(m.nearestVehicle(car)?.vehicle,car)
    m.interact();advance(4)
    assert.equal(w.actor.riding,car)
    m.toggleWeapon()
    w.request({type:'activate'});w.request({type:'reload'})
    assert.equal(m.holstered,true)
    const parked=[...w.actor.p] as Vec
    w.request({type:'move',forward:.23,right:0});advance(1.4)
    assert.ok(m.vehicle&&m.vehicle.speedKmh>0)
    w.request({type:'move',forward:0,right:0,brake:true});advance(1.9)
    assert.ok(dist(parked,w.actor.p)>1)
    m.interact();advance(4.8)
    assert.equal(w.actor.riding,null)
    assert.equal(w.actor.held,null)
    assert.equal(m.clip,7)
    assert.equal(m.reserves,reserves+(m.items.pods??0))
    m.toggleWeapon();advance(.9)
    assert.equal(w.actor.held,'kit.wave')
    assert.equal(m.clip,7)
    assert.equal(w.physics.dynamic.filter(id=>id==='kit.wave').length,1)
    assert.equal(w.physics.object('kit.wave').isEnabled(),true)
    // The door sweep needs a little space after stepping out between bays.
    // Keep the collision checks, and preview a viable approach with the
    // launcher in hand exactly as if it were already on the player's back.
    const nearby=m.prompt()
    if(nearby?.op==='ready')assert.match(nearby.note,/退半步/)
    stand([152.4,-4.684,498.31])
    w.request({type:'look',yaw:Math.PI/2,pitch:-.06});advance(.34)
    assert.equal(m.prompt()?.ride,car)
    m.interact();advance(4)
    assert.equal(w.actor.riding,car)
    assert.equal(w.actor.held,null)
    m.interact();advance(4)
    assert.equal(w.actor.riding,null)
    assert.equal(w.actor.held,'kit.wave')
    assert.equal(m.holstered,false)
    assert.equal(m.clip,7)
    m.toggleWeapon();advance(.2)
    const gate=m.ports[1],n=m.items.permit
    stand(gate.p)
    assert.equal(m.prompt()?.op,'exit')
    m.interact();advance(1.2)
    assert.ok(m.progress>0&&m.progress<1)
    m.interact();assert.equal(m.progress,0)
    assert.equal(m.items.permit,n)
    m.interact();advance(4.1)
    assert.equal(m.result?.end,'extract')
    assert.equal(m.items.permit??0,n-1)
    w.activityAllows=undefined
    w.load(home)
    assert.deepEqual(w.actor.p,home.state.actor.p)
    assert.ok(!w.physics.stored.has('kit.wave'))
    assert.equal(w.physics.object('kit.wave').isEnabled(),true)
    assert.ok(dist(w.position('kit.wave'),home.objects['kit.wave'].p)<.01)
    assert.ok(dist(w.position('freight.crate'),crate)<.01)
    assert.equal(w.actor.held,null)
  }finally{w.dispose()}
})
