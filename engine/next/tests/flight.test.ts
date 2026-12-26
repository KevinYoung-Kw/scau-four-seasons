// SPDX-License-Identifier: MIT
// Run the real walking controller with one jump input. Vary both the
// thickness and the run-up so an ordinary leap can become a late catch.
import assert from 'node:assert/strict'
import test,{after} from 'node:test'
import R from '@dimforge/rapier3d-compat'
import {fixture} from './fixture'
import {Game,Person,blank} from '../src/sim'
import {Ground} from '../src/ground'
import {pace} from '../src/locomotion'
const campus=await fixture()
const floor=75
const g=new Ground(campus.data,[['floor',0,floor-.06,0,32,.12,20,0]],[])
after(()=>{g.world.free();campus.world.free()})
const s=new Game(g,undefined,undefined,false)
test('A single running jump resolves free flight, knee clearance, vault, pull-over and mantle by available support',t=>{
 let trials=0
 const counts:Record<string,number>={}
 for(const depth of [.15,2])for(const height of [.45,.74,.83,.98,1.08,1.25,1.38,1.59,1.65,1.94,2.28,2.39,2.5,2.68,2.84,2.93,3.06]){
   const box=g.world.createCollider(R.ColliderDesc.cuboid(4,height/2,depth/2).setTranslation(0,floor+height/2,depth/2))
   g.world.step()
   for(const gap of [.24,.7,1.08,1.24,1.38,1.6,1.9,2.2,2.45]){
     const a=s.p=new Person(0,0,-gap,0)
     a.y=floor;a.last=a.point();a.speed=a.vz=pace.run
     s.events=[];s.tick=0
     let route
     const label=JSON.stringify({height,depth,gap})
     for(let i=0;i<270;i++){
       s.step({...blank(),move:1,run:true,actions:i?[]:['jump']})
       if(a.climb)route=a.climb
       if(a.grounded&&i>40&&!a.climb)break
     }
     const events=s.events.map(e=>e.name)
     assert(a.grounded&&!a.climb&&!events.includes('support.recover'),label)
     assert(events.filter(n=>n==='jump').length<=1,label)
     if(height>3){
       assert(!route&&a.z<0&&a.y<floor+.01,label)
     }else if(depth>1){
       assert(a.y>floor+height-.035||a.z>depth+.19,label)
     }else assert(a.z>depth+.19&&Math.abs(a.y-floor)<.04,label)
     if(height>=1.65&&height<3){
       assert(route?.kind==='ledge'&&events.includes('ledge.hang'),label)
       assert.equal(!!route.landing,depth<1,label)
     }
     if(height===.45&&depth<1&&gap===1.6)assert(!route,'a clean jump was interrupted')
     if(height===1.08&&gap>=1.38&&gap<2.45)assert(route?.tuck,label)
     const action=route?.over?'over':route?.tuck?'tuck':route?.kind??(height>3?'blocked':'jump')
     counts[action]=(counts[action]??0)+1
     trials++
   }
   g.world.removeCollider(box,false)
 }
 t.diagnostic(JSON.stringify({trials,counts}))
})
