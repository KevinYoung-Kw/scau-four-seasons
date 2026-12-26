// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import {on,once} from 'node:events'
import test from 'node:test'
import {setTimeout as pause} from 'node:timers/promises'
import {WebSocket} from 'ws'
import {startServer} from '../scripts/rooms/server'
import {RoomStream} from '../scripts/rooms/stream'
import {courtProtocol,expandDelta,fields} from '../src/online/stream'
import {CampusLink,validFrame} from '../src/online/link'
import type {RoomFrame,RoomVehicle,RoomInput,VehiclePose} from '../src/online/types'

const vehicle:RoomVehicle={id:'fleet.blue',driver:'p1',p:[3,1,4],yaw:1.1,pitch:-.1,roll:.2,
  speed:3.4,steer:-.3,travel:2.4,passengers:[]}
function baseFrame():RoomFrame{
  return {tick:3,actors:Array.from({length:4},(_,i)=>({id:'p'+(i+1),name:'同学',p:[3+i,1,4],
    mode:'ride',yaw:.5,speed:3})),events:[],vehicles:[structuredClone(vehicle)]}
}

test('room / motion packs short and long steps alongside slopes, fast vehicles and teleports',()=>{
  const stream=new RoomStream(),base=baseFrame(),copy=structuredClone(base)
  stream.prepare(base)!.commit()
  const next=structuredClone(base)
  next.tick+=3
  next.actors[0].p[0]-=.1
  next.actors[1].p[1]=1.23
  next.actors[2].p[2]=8
  Object.assign(next.actors[3],{p:[777,1,3],speed:180})
  Object.assign(next.vehicles![0],{p:[2.9,1,4],speed:-2.34,travel:-1.24,crank:3.142})
  const send=stream.prepare(next)!
  assert.ok(!send.packed!.includes('fleet.blue'),'do not repeat the same vehicle roster')
  assert.deepEqual(expandDelta(base,JSON.parse(send.packed!)),next)
  assert.deepEqual(base,copy)
  // Older clients have never been told about vehicles.
  const old=structuredClone(base),after=structuredClone(next)
  delete old.vehicles;delete after.vehicles
  assert.deepEqual(expandDelta(old,JSON.parse(send.delta!)),after)
  send.commit()
  const one=structuredClone(next)
  one.tick+=3
  delete one.vehicles![0].crank
  const dropped=stream.prepare(one)!
  assert.deepEqual(expandDelta(next,JSON.parse(dropped.packed!)),one)
  dropped.commit()
  const boarded=structuredClone(one)
  boarded.tick+=3
  boarded.vehicles![0].passengers=['p2']
  const two=stream.prepare(boarded)!
  assert.deepEqual(expandDelta(one,JSON.parse(two.packed!)),boarded)
  assert.ok(!two.delta!.includes('p2'))
  two.commit()
  const done=structuredClone(boarded)
  done.tick+=3
  delete done.vehicles
  const removal=stream.prepare(done)!
  assert.deepEqual(expandDelta(boarded,JSON.parse(removal.packed!)),done)
  assert.equal(boarded.vehicles!.length,1)
})

test('room / reject invalid packed offsets, forged vehicle slots and legacy extensions atomically',()=>{
  const base=baseFrame(),copy=structuredClone(base)
  for(const row of ['','0000','0'.repeat(20),'!'.repeat(10),'z'.repeat(12),'g'.repeat(10),'4'.repeat(10),
    'y','y'+'0'.repeat(15),'y'+'z'.repeat(16),'y0'+'z'.repeat(15)]){
    assert.equal(expandDelta(base,['m',3,6,[row],[],[]]),undefined)
  }
  const slot=fields.indexOf('vehicles')
  for(const row of [[0,'!'.repeat(27)],[0,'0'.repeat(26)],[0],[1,1,1,1,1,1,1,1,1,1],[0,1,1,1,1,1,1,1,1,10000001],
    [0,1,1,1,1,1,1,1,1,1,3144],[0,1,1,1,1,1,1,1.5,1,1],[0,1,1,1,1,1,1,1,2001,1]]){
    assert.equal(expandDelta(base,['m',3,6,[],[[slot,[row]]],[]]),undefined)
  }
  assert.equal(expandDelta(base,['a',3,6,[],[[slot,null]],[]]),undefined)
  assert.equal(expandDelta(base,['d',3,6,[],[[slot,[]]]]),undefined)
  assert.deepEqual(base,copy)
})

test('room / optional stream handshake upgrades only its own socket and starts from a new full frame',
  {timeout:6000},async t=>{
    const frame=baseFrame()
    const server=await startServer({port:0,compactOnly:true,createGame:()=>({
      add(){},remove(){},input(){return true},frame(){return frame},
      step(){
        frame.tick++
        frame.actors[0].p[0]=frame.vehicles![0].p[0]=frame.tick/100
        frame.vehicles![0].travel=frame.tick/100
      }
    })})
    t.after(()=>server.close())
    async function enter(invite?:string){
      const ws=new WebSocket('ws://127.0.0.1:'+server.port+'/room',invite?[courtProtocol]:[])
      const iter=on(ws,'message')
      const read=async()=>JSON.parse(String((await iter.next()).value[0]))
      await once(ws,'open')
      const send=(msg:object)=>ws.send(JSON.stringify(msg))
      send({type:'hello',v:2,world:'motion.2',mods:[],invite})
      const welcome=await read()
      assert.equal(welcome.type,'welcome')
      assert.equal(welcome.stream,2)
      return {send,read,welcome}
    }
    const modern=await enter(),old=await enter(modern.welcome.invite)
    const first=await modern.read(),legacy=await old.read()
    assert.equal(first.type,'frame')
    assert.equal(legacy.type,'frame')
    assert.equal(first.frame.vehicles,undefined)
    assert.equal(legacy.frame.vehicles,undefined)
    modern.send({type:'stream',v:2})
    // A pre-opt-in delta may already have been enqueued.
    let key=await modern.read()
    while(key[0]==='d')key=await modern.read()
    assert.equal(key.type,'frame')
    assert.equal(key.frame.vehicles[0].id,vehicle.id)
    const delta=await modern.read()
    assert.equal(delta[0],'m')
    const decoded=expandDelta(key.frame,delta)
    assert.ok(validFrame(decoded))
    assert.equal(decoded.vehicles![0].p[0],decoded.actors[0].p[0])
    assert.equal(decoded.vehicles![0].travel,decoded.tick/100)
    const slower=await old.read()
    assert.equal(slower[0],'d')
    assert.equal(expandDelta(legacy.frame,slower)?.vehicles,undefined)
    old.send({type:'input',seq:1,input:{op:'alight'}})
    let error=await old.read()
    while(Array.isArray(error))error=await old.read()
    assert.equal(error.code,'input')
  })

test('room / CampusLink renegotiates on resume, re-establishes a stopped car and releases a passenger',
  {timeout:12000},async t=>{
    const sent:string[]=[]
    class Wire extends WebSocket{
      override send(data:Parameters<WebSocket['send']>[0]){
        if(typeof data==='string')sent.push(data)
        super.send(data)
      }
    }
    for(const [key,value] of Object.entries({window:globalThis,WebSocket:Wire})){
      const old=Object.getOwnPropertyDescriptor(globalThis,key)
      Object.defineProperty(globalThis,key,{configurable:true,value})
      t.after(()=>{
        if(old)Object.defineProperty(globalThis,key,old)
        else Reflect.deleteProperty(globalThis,key)
      })
    }
    const server=await startServer({port:0,compactOnly:true})
    const address='ws://127.0.0.1:'+server.port+'/room'
    const driver=new CampusLink('campus.test'),rider=new CampusLink('campus.test')
    let frame:RoomFrame|undefined
    rider.onFrame=f=>{frame=f}
    async function until(check:()=>boolean){
      for(let i=0;i<300;i++){
        if(check())return
        await pause(10)
      }
      assert.fail('missing update at tick '+frame?.tick+' / '+driver.state+' / '+rider.state)
    }
    try{
      driver.connect(address)
      await until(()=>driver.sharedVehicles)
      rider.connect(address,driver.invite)
      await until(()=>rider.sharedVehicles)
      const car:VehiclePose={id:'fleet.blue',p:[3,1,4],yaw:0,pitch:0,roll:0,speed:0,steer:0,travel:0}
      const drive=(v:VehiclePose):RoomInput=>({op:'pose',mode:'ride',p:v.p,speed:Math.abs(v.speed),yaw:v.yaw,vehicle:v})
      const stand:RoomInput={op:'pose',mode:'foot',p:[3,1,4],speed:0,yaw:0}
      assert.ok(driver.send(drive(car)))
      assert.equal(JSON.parse(sent.at(-1)!).input.vehicle.id,car.id)
      assert.ok(rider.send(stand))
      await until(()=>frame?.vehicles?.[0].driver===driver.id&&frame.actors.length===2)
      assert.ok(rider.send({op:'board',id:car.id,driver:driver.id}))
      await until(()=>frame?.vehicles?.[0].passengers[0]===rider.id)
      const next={...car,steer:.19,travel:1.4}
      assert.ok(driver.send(drive(next)))
      assert.equal(JSON.parse(sent.at(-1)!)[0],'v')
      assert.ok(sent.at(-1)!.length<100)
      await until(()=>frame?.vehicles?.[0].travel===next.travel)
      const before=sent.length
      assert.ok(driver.send(drive(next)))
      assert.equal(sent.length,before)
      const id=driver.id
      driver.disconnected()
      assert.equal(driver.sharedVehicles,false)
      await until(()=>!!frame?.missing?.includes(id))
      driver.recovered()
      await until(()=>driver.sharedVehicles)
      assert.equal(driver.id,id)
      assert.ok(driver.send(drive(next)))
      assert.equal(JSON.parse(sent.at(-1)!).input.vehicle.id,car.id)
      assert.ok(rider.send({op:'alight'}))
      assert.ok(rider.send(stand))
      assert.equal(JSON.parse(sent.at(-1)!)[0],'p')
      await until(()=>!frame?.missing&&frame?.vehicles?.[0].passengers.length===0)
      assert.ok(driver.send(drive({...next,id:'fleet.yellow'})))
      assert.equal(JSON.parse(sent.at(-1)!).input.vehicle.id,'fleet.yellow')
      await until(()=>frame?.vehicles?.[0].id==='fleet.yellow')
      assert.ok(driver.send(stand))
      assert.equal(JSON.parse(sent.at(-1)!).input.mode,'foot')
      await until(()=>!frame?.vehicles)
    }finally{
      driver.leave();rider.leave()
      await server.close()
    }
  })
