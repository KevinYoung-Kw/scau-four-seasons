// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {gunzipSync} from 'node:zlib'
import {Raycaster,Vector3} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {dist,vadd} from '../src/kernel/math'
import {RADIUS} from '../src/kernel/protocol'
import {seatsFor} from '../src/online/vehicleSeats'
import {reliefSlot} from '../src/systems/shuttleFoot'
import {collectionBike} from '../src/view/vehicle/collection'

// Keep the world and geometry on the test side of this boundary. Neither
// the room server nor a seat lookup should need to load a campus map.
const campus=compile(loadSources('campus'),'campus')
const rides=campus.entities.filter(e=>e.ride)
const ids=new Set(rides.map(e=>e.id))

test('room / every summonable or parked vehicle resolves its actual driver and a clear exit per passenger',()=>{
  const counts=new Map<number,number>()
  for(const e of rides){
    const {id,ride,body}=e,s=seatsFor(id)
    assert(s&&ride&&body?.shape==='box',id)
    assert.equal(s.name,e.name,id)
    assert.deepEqual(s.driver,ride.seat,id)
    const kind=ride.cart||ride.deck?'other':!ride.cabin?'bike':e.tags?.includes('coach')?'bus':'car'
    assert.equal(s.kind,kind,id)
    assert.equal(s.passengers.length,s.exits.length,id)
    assert(Object.isFrozen(s)&&Object.isFrozen(s.driver)&&Object.isFrozen(s.passengers)&&Object.isFrozen(s.exits),id)
    counts.set(s.passengers.length,(counts.get(s.passengers.length)??0)+1)
    const [width,height,length]=body.size
    const [cx,,cz]=ride.offset
    for(const [i,seat] of s.passengers.entries()){
      const exit=s.exits[i]
      assert(Object.isFrozen(seat)&&Object.isFrozen(exit),id)
      assert(Math.abs(seat[0]-cx)<width/2&&Math.abs(seat[2]-cz)<length/2&&seat[1]>0&&seat[1]<height,id)
      assert(Math.abs(exit[0]-cx)>width/2+RADIUS&&exit[1]===0&&Math.abs(exit[2]-cz)<length/2,id)
      if(ride.cabin&&!e.seat)assert(ride.cabin.entry.some(p=>dist(p,exit)<.001),id)
      for(const p of [s.driver,...s.passengers.slice(0,i)])assert(dist(p,seat)>(kind==='bike'?.29:.40),id)
    }
  }
  assert.equal(ids.size,341)
  assert.deepEqual(counts,new Map([[0,58],[1,266],[3,14],[9,1],[32,2]]))
})

test('room / parking gaps, names, malformed suffixes and non-vehicles cannot be supplied as IDs',()=>{
  for(const e of campus.entities)if(!e.ride)assert.equal(seatsFor(e.id),undefined,e.id)
  for(let n=0;n<=999;n++){
    const id='fleet.stock.'+String(n).padStart(3,'0')
    assert.equal(!!seatsFor(id),ids.has(id),id)
  }
  for(const id of ['','blue','fleet','__proto__','toString','constructor','小蓝','fleet.mint','fleet.coach',
    'fleet.sedan','fleet.stock.1','fleet.stock.0001','fleet.stock.001 ','fleet.stock.001\n','fleet.stock.001.extra',
    'fleet.depot.west-21','fleet.depot.east-05','fleet.depot.canopy.1','fleet.commuter.life-009-04',
    'fleet.commuter.hs-067-17','fleet.street.rice-11','fleet.garage.a01','fleet.garage.D60','fleet.blue\0'])
    assert.equal(seatsFor(id),undefined,id)
})

test('room / a rear saddle, a delivery box and a standing deck have different capacities',()=>{
  for(const e of rides){
    const s=seatsFor(e.id)!
    const kit=['blue','yellow','f76Pearl'].includes(e.view?.asset??'')
    assert.equal(s.accessory,kit?'pillion':undefined,e.id)
    if(s.kind==='bike'){
      const solo=e.ride!.pedals||e.view?.asset==='f76Maple'
      assert.equal(s.passengers.length,solo?0:1,e.id)
      if(!solo)assert(s.passengers[0][2]>s.driver[2]+.28,e.id)
    }
  }
  for(const id of ['fleet.arrow','fleet.cart','fleet.furrow','fleet.orchard','fleet.post',
    'fleet.depot.canopy','fleet.gale','fleet.breeze'])assert.equal(seatsFor(id)?.passengers.length,0,id)
  assert.equal(seatsFor('fleet.parcel42')?.passengers.length,1)
  for(const e of rides.filter(e=>e.tags?.includes('auto')&&e.id!=='fleet.parcel42')){
    const {driver,passengers}=seatsFor(e.id)!
    assert.equal(passengers.length,3,e.id)
    assert.deepEqual(passengers[0],[-driver[0],driver[1],driver[2]],e.id)
    assert(passengers[1][0]>0&&passengers[2][0]<0&&passengers[1][2]>driver[2]+.7,e.id)
  }
})

test('room / the minibus preserves the relief driver, guest and rear-facing bench',()=>{
  const e=rides.find(e=>e.id==='fleet.zijing')!,s=seatsFor(e.id)!
  const offset=e.ride!.offset
  const available=e.seat!.slots.filter(t=>t.id!==reliefSlot&&!t.yaw&&!(t.at[0]<0&&t.at[2]>0))
  assert.equal(s.passengers.length,available.length)
  for(const t of available){
    const i=s.passengers.findIndex(p=>dist(p,vadd(t.at,offset))<.001)
    assert(i>=0,t.id)
    assert(dist(s.exits[i],vadd(t.entry!,offset))<.001,t.id)
  }
})

test('room / passenger anchors meet the actual cushion, or leave space above the wheel for the added saddle',async()=>{
  const loader=new GLTFLoader(),seen=new Set<string>()
  for(const e of rides){
    const s=seatsFor(e.id)!
    if(!s.passengers.length)continue
    const asset=e.view?.detailAsset??e.view?.asset
    const key=asset??e.view!.kind
    if(seen.has(key))continue
    seen.add(key)
    if(!asset)assert.equal(key,'collectionBike')
    const scene=asset?(await loader.parseAsync(Uint8Array.from(gunzipSync(readFileSync('public/'+campus.models[asset].path))).buffer,'')).scene:collectionBike()
    scene.updateMatrixWorld(true)
    const body=scene.getObjectByName(s.kind==='bike'?'Frame':e.seat?'body':'cockpit')
    assert(body,key)
    for(const [x,y,z] of s.passengers){
      const ray=new Raycaster(new Vector3(x,y+.2,z),new Vector3(0,-1,0),0,1.5)
      const hit=ray.intersectObject(body,false)[0]
      assert(hit,key)
      const gap=y-hit.point.y
      if(s.accessory)assert(gap>=.066&&gap<.35,key)
      else assert(Math.abs(gap)<.002,key+' cushion offset '+gap)
    }
  }
})
