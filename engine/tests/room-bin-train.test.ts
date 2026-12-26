// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {dist,plane} from '../src/kernel/math'
import {ready} from '../src/kernel/physics'
import {World} from '../src/kernel/world'
import {BinTrain} from '../src/online/binTrain'
import {CampusLink} from '../src/online/link'
import {RoomRides} from '../src/online/rides'
import {roomDelayMs} from '../src/online/timeline'
import type {RoomBin,RoomFrame,VehiclePose} from '../src/online/types'
import {binFloor} from '../src/systems/binRide'
import {vehicleBody} from '../src/systems/riding'
import type {View} from '../src/view/scene'

await ready()
const campus=compile(loadSources('campus'),'campus'),id='clean.bin0',bike='clean.mint'
class LocalLink extends CampusLink{
  readonly sent:string[]=[]
  connected=true
  get sharedBins(){return true}
  send(input:Parameters<CampusLink['send']>[0]){
    this.sent.push(input.op)
    return this.connected
  }
}
function setup(){
  const w=new World(campus,true),link=new LocalLink('campus.test')
  link.id='p2'
  w.run({type:'debug.pose',p:[106.5,.114,472.35],yaw:Math.PI},'debug')
  w.advance(8)
  const bins=new BinTrain(w,link,()=>link.sent.push('pose'),()=>{})
  const saved=w.save()
  const loose=(x=106500,z=473300):RoomBin=>({pose:[0,x,635,z,-1571,0,0,0,0],rider:link.id})
  const pulling=(x:number):RoomBin=>({pose:[0,x,716,474550,-1571,-719,0,0,1],rider:link.id,driver:'p1'})
  const start=performance.now()
  function receive(row:RoomBin,t:number){
    const frame:RoomFrame={tick:t,events:[],actors:[
      {id:'p1',name:'A',mode:'ride',p:[row.pose[1]/1000+1.5,.1,474.55],yaw:-1.571,speed:4},
      {id:'p2',name:'B',mode:'ride',p:[row.pose[1]/1000,.6,row.pose[3]/1000],yaw:-1.571,speed:0}
    ],bins:[row],vehicles:[]}
    if(row.driver)frame.vehicles!.push({id:bike,driver:row.driver,passengers:[],p:frame.actors[0].p,
      yaw:-1.571,pitch:0,roll:0,speed:4,steer:0,travel:t*.004})
    bins.push(frame,start+t,start+t)
    bins.update(start+t)
  }
  return {w,link,bins,saved,loose,pulling,receive,start,dispose:()=>{bins.dispose();w.dispose()}}
}
test('room / the passenger follows the same moving bin through pickup and release, without changing the personal save',()=>{
  const {w,link,bins,saved,loose,pulling,receive,start,dispose}=setup()
  try{
    w.run({type:'use'})
    assert.deepEqual(link.sent,['pose','bin'])
    assert.equal(bins.passenger,undefined)
    const entry=w.actor.p.slice()
    receive(loose(),10)
    assert.equal(w.passengerSeat?.id,id)
    receive(pulling(109000),100)
    receive(pulling(109400),200)
    bins.update(start+150+roomDelayMs+30)
    assert(Math.abs(w.position(id)[0]-109.2)<.001)
    assert.deepEqual(bins.trains.get(bike),[id])
    assert(w.physics.remoteBins.has(id))
    assert(!bins.available(id))
    assert.equal(bins.samples(false),undefined)
    w.advance(3)
    assert(dist(w.actor.p,binFloor(w.position(id),w.state.collection!.bins[id]))<.001)
    assert.equal(w.passengerSeat?.id,id)
    const save=w.save()
    assert.deepEqual(save.state.actor.p,entry)
    assert.deepEqual(save.objects[id],saved.objects[id])
    assert.deepEqual(save.state.collection!.bins[id],saved.state.collection!.bins[id])
    receive(loose(109400,474550),340)
    assert(!w.physics.remoteBins.has(id)&&!bins.trains.size)
    assert.equal(w.passengerSeat?.id,id)
    assert(plane(w.actor.p,w.position(id))<.001)
    w.run({type:'use'});w.advance(5)
    assert.deepEqual(link.sent.slice(-2),['alight','pose'])
    assert(!w.passengerSeat&&w.physics.canStand(w.actor.p))
    assert(plane(w.actor.p,w.position(id))>.7)
    bins.reset()
    assert(dist(w.position(id),saved.objects[id].p)<.001)
  }finally{dispose()}
})
test('room / a failed send, expired seat request or load cannot seat the player on a stale confirmation',()=>{
  const {w,link,bins,saved,loose,receive,start,dispose}=setup()
  try{
    link.connected=false
    w.run({type:'use'})
    link.connected=true
    receive(loose(),30)
    assert(!w.passengerSeat)
    assert(link.sent.includes('alight'))
    bins.reset()
    w.run({type:'use'})
    w.load(saved)
    receive(loose(),120)
    assert(!w.passengerSeat&&!w.physics.occupiedBin)
    assert.deepEqual(w.actor.p,saved.state.actor.p)
    bins.reset()
    w.run({type:'use'})
    receive(loose(),Math.ceil(performance.now()-start)+3000)
    assert(!w.passengerSeat)
    assert.equal(link.sent.filter(op=>op==='bin').length,3)
  }finally{dispose()}
})
test('room / a late visitor sees the parked rescue bike and every link until the driver leaves',()=>{
  const w=new World(campus,true),link=new LocalLink('campus.test')
  link.id='p2'
  const view={bindings:new Map()} as View
  const rides=new RoomRides(w,view,link,()=>{},()=>{})
  try{
    const parked:VehiclePose={id:bike,p:[118,.1,474.55],yaw:-1.571,pitch:0,roll:0,speed:0,steer:0,travel:14}
    const at=vehicleBody(parked.p,w.defs.get(bike)!.ride!,parked.yaw,0,0)
    const tail='clean.bin1'
    const rows:RoomBin[]=[
      {driver:'p1',pose:[1,115600,422,474550,-1571,0,1571,1,2]},
      {driver:'p1',parked,pose:[0,116500,422,474550,-1571,0,1571,1,1]}
    ]
    const f:RoomFrame={tick:100,events:[],vehicles:[],bins:rows,actors:[
      {id:'p1',name:'A',mode:'foot',p:[117,.1,473.4],yaw:0,speed:0},
      {id:link.id,name:'B',mode:'foot',p:w.actor.p,yaw:0,speed:0}
    ]}
    rides.push(f,1000,1000)
    w.advance(3)
    assert(w.guestFleet?.ids.has(bike))
    assert(dist(w.position(bike),at)<.001)
    assert.deepEqual(rides.bins?.trains.get(bike),[id,tail])
    assert.deepEqual(w.physics.remoteBins,new Set([id,tail]))
    assert(dist(w.position(tail),[115.6,.422,474.55])<.001)
    const free=rows.map(({pose})=>({pose:[...pose] as typeof pose}))
    for(const b of free)b.pose[8]=0
    rides.push({...f,tick:104,bins:free,actors:f.actors.slice(1)},1140,1140)
    assert(!w.guestFleet?.ids.has(bike))
    assert.equal(w.physics.remoteBins.size,0)
    assert.equal(rides.bins?.trains.size,0)
    assert(dist(w.position(bike),at)<.001)
  }finally{rides.dispose();w.dispose()}
})
