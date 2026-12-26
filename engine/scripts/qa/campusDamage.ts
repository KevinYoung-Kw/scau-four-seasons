// SPDX-License-Identifier: MIT
// Run from engine/ with node --import tsx scripts/qa/campusDamage.ts
import assert from 'node:assert/strict'
import {compile} from '../../src/content/compiler'
import {loadSources} from '../../src/content/load'
import type {Vec} from '../../src/content/schema'
import {look,vadd} from '../../src/kernel/math'
import {ready} from '../../src/kernel/physics'
import {HZ} from '../../src/kernel/protocol'
import {World} from '../../src/kernel/world'
import {parkingPose} from '../../src/systems/chassis'
import {vehicleBody} from '../../src/systems/riding'
import {validDamage} from '../../src/physics/vehicleDamage'

await ready()
const w=new World(compile(loadSources('campus'),'campus'),true),p=w.physics
const seen=new Set<string>()
try{
  w.advance(2*HZ)
  const start=w.save()
  for(const car of w.rides){
    const {id,body,ride,view}=car,key=view?.asset||view?.kind
    assert.ok(key&&ride&&body?.shape==='box',id)
    if(seen.has(key))continue
    w.load(start)
    // South gate lawn. Keep the bumper-to-trunk gap independent of chassis length.
    const x=-127.4,z=569.1+body.size[2]*.5+10
    const foot:Vec=[x,p.stream!.data.height(x,z),z]
    p.refresh(foot);p.ensure(foot)
    const fit=parkingPose(p,car,foot,0)
    assert.ok(fit,key)
    w.run({type:'debug.place',id,p:vehicleBody(fit.p,ride,0,0),yaw:0},'debug')
    const entry=vadd(fit.p,ride.cabin?.entry.find(q=>q[0]<0)??(ride.cart?[0,0,.87]:[-.73,0,.12]))
    const support=p.support(entry,.64,.64)
    assert.ok(support,key)
    entry[1]=support.y+.016
    w.run({type:'debug.pose',p:entry,yaw:look(entry,vadd(foot,ride.seat)),pitch:-.34},'debug')
    w.advance(10)
    w.run({type:'use'},'player')
    const transition=w.actor.transition
    assert.ok(transition&&transition.host===id,key)
    w.advance(transition.duration+1)
    assert.equal(w.actor.riding,id)
    w.request({type:'move',forward:1,right:0},'player')
    let target:string|undefined
    for(let i=0;i<8*HZ&&!target;i++){
      const batch=w.step()
      const dent=batch.find(e=>e.subject===id&&e.type==='vehicle.damaged')
      if(dent){
        // An incidental rub and a frontal impact can both occur in this tick.
        const hit=batch.find(e=>e.id===dent.cause)
        assert.ok(hit&&hit.subject===id&&(hit.type==='vehicle.impact'||hit.type==='vehicle.scraped'),key)
        target=hit.target
        assert.equal(dent.origin,'physics',key)
        assert.equal(dent.target,target,key)
        assert.equal(dent.data?.face,'front',key)
      }
    }
    assert.match(target??'',/^surface\.trunk\./,key)
    const damage=w.state.vehicles[id].damage
    assert.ok(validDamage(damage)&&damage[1]>0,key)
    w.load(JSON.parse(JSON.stringify(w.save())))
    assert.deepEqual(w.state.vehicles[id].damage,damage,key)
    w.request({type:'move',forward:-1,right:0},'player')
    const before=p.p(id)[2]
    w.advance(2*HZ)
    const distance=p.p(id)[2]-before
    assert.ok(distance>1,key)
    assert.deepEqual(w.state.vehicles[id].damage,damage,key)
    const repaired=w.run({type:'repairRide',id},'player').find(e=>e.type==='vehicle.repaired')
    assert.equal(repaired?.subject,id,key)
    assert.equal(repaired?.data?.previous,Math.max(...damage),key)
    assert.equal(w.state.vehicles[id].damage,undefined,key)
    console.log(key,damage.slice(0,3).join('/'),distance.toFixed(2)+' m')
    seen.add(key)
  }
  console.log(seen.size+' models / '+w.rides.length+' vehicles')
}finally{w.dispose()}
