// SPDX-License-Identifier: MIT
import {strict as assert} from 'node:assert'
import test from 'node:test'
import {fixture} from './fixture'
import {additions,h} from '../src/court'
import {blank,Game} from '../src/sim'

const g=await fixture(additions),nav=g.nav!
test('Detour changes its route as a parked car arrives, departs and returns',()=>{
 const paths=[0,3,0].map(speed=>{
   nav.update({x:769,y:h,z:557.47,yaw:-Math.PI/2,speed})
   return nav.path({x:764,y:h,z:557.47},{x:774,z:557.47})
 })
 assert.ok(paths[0].some(p=>Math.abs(p.z-557.47)>1.3))
 assert.equal(paths[1].length,2)
 assert.deepEqual(paths[2],paths[0])
 console.log('Detour corner counts',paths.map(p=>p.length))
})
test('Real courtyard obstacle and service bay wall are both in the navmesh',()=>{
 assert.ok(nav.path({x:761,z:549,y:h},{x:761,z:554}).some(p=>Math.abs(p.x-761)>1.5))
 assert.ok(nav.path({x:711,z:557.47,y:h},{x:711,z:552}).some(p=>Math.abs(p.x-711)>5))
})
test('NPCs actually request Detour routes when occluded on the campus',()=>{
 const s=new Game(g),before=nav.queries
 for(let i=0;i<3600;i++)s.step(blank())
 console.log('60 s of integrated queries',nav.queries-before)
 assert.ok(nav.queries>before)
})
