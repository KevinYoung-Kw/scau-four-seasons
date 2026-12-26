// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {surfaceFor} from '../src/content/surface'
import {humpHeight,speedHumpsFor} from '../src/content/speedHumps'
import type {Vec} from '../src/content/schema'
import {ready} from '../src/kernel/physics'
import {World} from '../src/kernel/world'
import {dist} from '../src/kernel/math'
import {vehicleBody,vehicleQ} from '../src/systems/riding'
import {passengerFrame} from '../src/systems/transfer'
import {RoadPlanner} from '../src/systems/roadPlanner'
import {preParcel} from './fixtures/preGarage'

await ready()
const campus=compile(loadSources('campus'),'campus')
const release='96c5f6c35c11ea550d6215beafaf99e7a3d7d0adab8f9d0c6266e2a6051060fb'
const s=surfaceFor(campus)!,g=s.roads!
const mid=(x:number)=>483.97322-(x-307)*.011971

test('Zijing / replace the old bridge once, keep the underpass, the western crown and both gate strips',()=>{
  const mounts=s.layers!.regionSites.filter(r=>r.asset==='zijingspan')
  assert.equal(mounts.length,1)
  const [site]=mounts
  assert.equal(site.sha256,campus.models.zijingspan.sha256)
  assert.equal(site.render.reduce((n,p)=>n+p.drop.reduce((sum,[,count])=>sum+count,0),0),22420+36)
  assert.equal(campus.entities.filter(e=>e.view?.asset==='zijingspan').length,1)
  const levels=s.levels(417,480)
  assert.equal(levels.filter(a=>a.y>8).length,1)
  assert(levels.some(a=>a.id.startsWith('surface.ground.')&&Math.abs(a.y-.90)<.01))
  const humps=speedHumpsFor(campus)
  assert.equal(humps.length,5)
  assert(humps.every(h=>h.existingArt))
  const hump=humps.find(h=>h.id==='surface.hump.zijing-west')!
  assert(Math.abs(hump.center[1]-2.79)<.01)
  assert.equal(humpHeight(hump,282,483.663),.06)
  assert.equal(humpHeight(hump,282,490.5),0)
})

test('Zijing / both narrow paths, cycle strips and sharp changes at the abutments remain connected',()=>{
  const planner=new RoadPlanner(s,campus.entities)
  for(const sign of [-1,1]){
    for(const d of [1.72,4.55,6.98]){
      let last:Vec|undefined
      for(let x=307;x<=559;x++){
        const z=mid(x)+sign*d,y=g.upper(x,z)!
        // At X 307 the approach shares the exact edge. levels() merges
        // coplanar triangles and may return either side of the seam.
        const hit=s.levels(x,z).find(h=>h.id.startsWith(d>6?'surface.zijing-walk.':'surface.zijing-deck.')||
          x===307&&d<6&&h.id.startsWith('surface.zijing-approach.'))
        assert(hit&&Math.abs(hit.y-y)<.008,'deck contact '+x+','+z)
        const p=planner.point(g.cell(x,z))
        if(d>3)assert(Math.abs(p[2]-z)<.065,'routing cell drift')
        if(last)assert(planner.clear(last,p,{riding:d<6,walkClearance:d>6}),'disconnected '+x+','+z)
        last=p
      }
    }
    const from=planner.point(g.cell(257,483.45+sign*7.98))
    const to=planner.point(g.cell(565,480.89+sign*6.98))
    for(const [a,b] of [[from,to],[to,from]]){
      const trip=planner.route(a,b,{walkClearance:true})
      assert(trip&&trip.distance<312)
      for(const [x,,z] of trip.points)if(x>=311&&x<=555)
        assert(Math.abs(z-mid(x)-sign*6.98)<.10,'route left its own footway')
    }
  }
})

test('Zijing / a rail and a planter have continuous lateral contacts, the covered path has headroom',()=>{
  const w=new World(campus)
  try{
    const ph=w.physics
    for(const x of [350.44,432.5,509.5])for(const sign of [-1,1]){
      const z=mid(x)+sign*6.98,y=g.upper(x,z)!,p:Vec=[x,y,z]
      ph.refresh(p);ph.ensure(p)
      assert(ph.canStand(p))
      assert(ph.support(p,.14,.2)?.id.startsWith('surface.zijing-walk.'))
      const cast=(h:number,to:number)=>ph.cast([x,y+h,z],[x,y+h,mid(x)+to*sign],.035,['player'],true)
      assert(cast(.7,8.5)?.id.startsWith('surface.zijing-outer.'))
      assert(cast(.117,5.53)?.id.startsWith('surface.zijing-bed.'))
    }
  }finally{w.dispose()}
})

test('Zijing / saved vehicles keep their history, only an untouched old bay is relocated',()=>{
  const id='fleet.arrow'
  const before:Vec=[263.701236,3.548708,491.817376]
  for(const used of [false,true]){
    const w=new World(campus,true)
    try{
      const data=preParcel(w.save())
      data.version=data.compatibility=release
      data.objects[id].p=before.slice() as Vec
      data.objects[id].q=[.000831872,.707106292,-.000831872,.707106292]
      data.state.vehicles[id].pitch=.00235289
      if(used)data.state.vehicles[id].lastUsed=0
      w.resume(data)
      assert(w.state.vehicles['fleet.parcel42'])
      assert(dist(w.position(id),used?before:w.defs.get(id)!.p)<.01)
    }finally{w.dispose()}
  }
})

test('Zijing / a passenger in transit continues in the correct direction on the same bus',()=>{
  const w=new World(campus,true),id='fleet.zijing',slot=id+'.s01'
  try{
    w.run({type:'travel',id:'shuttle.taishan9'});w.advance(24)
    w.run({type:'sit',id:slot})
    w.advance(w.actor.transition!.duration)
    for(let n=0;n<1500&&w.state.vehicles[id].service?.phase!=='driving';n++)w.step()
    assert.equal(w.state.vehicles[id].service?.phase,'driving')
    const data=preParcel(w.save()),bus=data.state.vehicles[id],a=data.state.actor
    data.version=data.compatibility=release
    // Before the new piers the eastbound bus ran at this Z on segment 24.
    const front:Vec=[433.5,9.487,485.45]
    const body=data.objects[id],spec=w.defs.get(id)!.ride!
    const yaw=-Math.PI/2
    Object.assign(bus,{yaw,pitch:0,roll:0,speed:6.9,odometer:3541,steer:0,steerRate:0})
    Object.assign(bus.service!,{phase:'driving',initial:false,stop:4,segment:24,drop:0})
    body.p=vehicleBody(front,spec,yaw,0,0);body.q=vehicleQ(yaw,0,0)
    const chair=passengerFrame(w.seats.byKey.get(slot)!.slot,body)
    a.p=chair.p;a.seated!.yaw=chair.yaw
    w.resume(data)
    const v=w.state.vehicles[id]
    assert.equal(v.odometer,3541)
    assert.equal(v.service!.drop,0)
    assert.equal(v.service!.segment,27)
    assert.equal(w.actor.seated?.slot,slot)
    assert.equal(data.state.vehicles[id].service!.segment,24)
    assert(Math.abs(w.position(id)[0]-body.p[0])<.03)
    assert(Math.abs(w.position(id)[2]-mid(433.5)-1.72)<.08)
    for(let i=0;i<190;i++)for(const event of w.step())
      assert(!['shuttle.blocked','vehicle.impact','actor.recovered'].includes(event.type))
    assert(w.position(id)[0]>443)
  }finally{w.dispose()}
})

test('Zijing / restore the same crossing at a new planter, leave an unobstructed road user alone',()=>{
  const w=new World(campus,true)
  try{
    for(const [d,z] of [[5.91,6.98],[-3.53,-4.55],[1.72,1.72]]){
      const data=preParcel(w.save())
      data.version=data.compatibility=release
      const pos:Vec=[433.5,9.49,mid(433.5)+d]
      data.state.actor.p=pos;data.state.lastSafe.p=[...pos]
      w.resume(data)
      assert.equal(w.actor.p[0],pos[0])
      assert(Math.abs(w.actor.p[2]-mid(pos[0])-z)<.025)
      assert(w.physics.canStand(w.actor.p))
    }
  }finally{w.dispose()}
})
