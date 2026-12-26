// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import {RoomStream} from '../scripts/rooms/stream'
import type {Vec} from '../src/content/schema'
import {validFrame} from '../src/online/link'
import {RoomGame} from '../src/online/room'
import {expandDelta} from '../src/online/stream'
import {RATE,type BinSample,type RoomActor,type RoomFrame,type RoomInput,type VehiclePose} from '../src/online/types'
import {VehicleBook} from '../src/online/vehicleBook'
import {seatsFor} from '../src/online/vehicleSeats'
import {mountPoint,seatPoint} from '../src/online/vehicles'
import {stops,venues} from '../src/online/venues'

const blue='fleet.blue',yellow='fleet.yellow',car='fleet.so7'
const origin:Vec=[105,2,466]
const vehicle=(id=blue,patch:Partial<VehiclePose>={}):VehiclePose=>({
  id,p:[...origin],speed:0,travel:0,yaw:0,pitch:0,roll:0,steer:0,...patch
})
const foot=(p:Vec):RoomInput=>({op:'pose',p,mode:'foot',yaw:0,speed:0})
const driving=(v:VehiclePose)=>({op:'pose' as const,mode:'ride' as const,vehicle:v,
  p:seatPoint(v,seatsFor(v.id)!.driver),speed:Math.abs(v.speed),yaw:v.yaw})
const retryTicks=RATE/5
function session(p=origin){
  const game=new RoomGame()
  function frame(){
    const f=game.frame()
    assert(validFrame(f))
    assert(validFrame(JSON.parse(JSON.stringify(f))))
    return structuredClone(f)
  }
  // A well-formed intent can lose a race. Check the authoritative result
  // in the snapshot, independently of the input parser's return value.
  function send(id:string,v:RoomInput){
    assert.equal(game.input(id,v),true)
    assert(validFrame(game.frame()))
  }
  const drive=(id:string,v:VehiclePose)=>send(id,driving(v))
  const board=(who:string,driver='p1',id=blue)=>send(who,{op:'board',driver,id})
  const actor=(id:string)=>frame().actors.find(a=>a.id===id)!
  const run=(n:number)=>{while(n-->0)game.step()}
  for(const id of ['p1','p2','p3','p4','p5','p6']){
    game.add(id);send(id,foot(p))
  }
  return {game,send,drive,board,actor,frame,run}
}

const bin=(index:number,x:number,order:number):BinSample=>[index,x,635,473300,-1571,order?-735:0,0,0,order]
function tow(x:number,bins:BinSample[],speed=5){
  return {...driving(vehicle('clean.mint',{p:[x,.65,473.3],yaw:-Math.PI/2,speed})),bins}
}
test('room / one person per bin before pickup, during a spill and after unhooking',()=>{
  const {game,send,frame,actor,run}=session([106.5,.1,472.4])
  send('p2',{op:'bin',bin:0});send('p3',{op:'bin',bin:0})
  assert.equal(actor('p2').mode,'ride')
  assert.equal(actor('p3').mode,'foot')
  send('p3',foot([110.6,.1,472.4]));run(retryTicks)
  send('p3',{op:'bin',bin:1})
  send('p1',tow(112,[bin(0,110500,1),bin(1,109620,2)]))
  assert.deepEqual(frame().bins!.map(b=>[b.driver,b.rider]),[['p1','p2'],['p1','p3']])
  send('p2',foot(origin))
  assert.deepEqual(actor('p2').p,[110.5,.635,473.3])
  send('p2',{op:'glance',turn:.3})
  assert(Math.abs(actor('p2').yaw+1.271)<.001)
  const fallen=[bin(0,111500,1),bin(1,110620,2)]
  for(const row of fallen){row[5]=0;row[6]=-1571;row[7]=-1}
  send('p1',tow(113,fallen,0))
  assert(frame().bins!.every(b=>b.rider&&b.driver&&b.pose[7]===-1))
  send('p1',tow(113,[bin(0,111500,1),bin(1,110620,0)],0))
  const tail=frame().bins![1]
  assert.equal(tail.driver,undefined)
  assert.equal(tail.rider,'p3')
  game.suspend('p2');assert.equal(frame().bins![0].rider,'p2')
  game.resume('p2');game.remove('p1')
  assert(frame().bins!.every(b=>b.rider&&!b.driver&&!b.pose[8]))
  send('p3',{op:'alight'});assert.equal(actor('p3').mode,'foot')
  game.remove('p2')
  assert(frame().bins!.every(b=>!b.rider))
})
test('room / dismount to recover a fallen train preserves ropes and people until remount or release',()=>{
  for(const exit of ['remount','switch','load','leave','passenger','bin']){
    const {game,send,frame,actor,run,drive,board}=session([106.5,.1,472.4])
    send('p2',{op:'bin',bin:0})
    const bins=[bin(0,106500,1),bin(1,105650,2),bin(2,104800,3)]
    for(const row of bins){row[5]=0;row[6]=1571;row[7]=1}
    send('p1',tow(108,bins,0))
    const stream=new RoomStream()
    const walk={op:'pose' as const,mode:'foot' as const,p:[107,.1,472.3] as Vec,yaw:0,speed:1,bins}
    send('p1',walk)
    const f=frame(),head=f.bins![0]
    stream.prepare(f)!.commit()
    run(3)
    assert.equal(head.parked?.id,'clean.mint')
    assert.equal(f.vehicles,undefined)
    assert.deepEqual(f.bins!.map(b=>[b.driver,b.pose[8]]),[['p1',1],['p1',2],['p1',3]])
    assert.equal(actor('p2').speed,0)
    assert.equal(actor('p2').mode,'ride')
    assert(!validFrame({...f,bins:[head,{...f.bins![1],parked:head.parked}]}))
    assert(!validFrame({...f,bins:[{...head,parked:undefined}]}))
    send('p4',tow(108,bins,0))
    assert.equal(actor('p4').mode,'foot')
    assert.equal(frame().bins![0].driver,'p1')
    for(const row of bins){row[6]=0;row[7]=0}
    send('p1',walk)
    assert(frame().bins!.every(b=>b.driver==='p1'&&!b.pose[7]))
    const righted=frame(),delta=stream.prepare(righted)!
    assert.deepEqual(expandDelta(f,JSON.parse(delta.withBins!))?.bins,righted.bins)
    if(exit==='remount')send('p1',tow(108,bins,0))
    if(exit==='switch')drive('p1',vehicle(blue))
    if(exit==='load')send('p1',foot(origin))
    if(exit==='leave')game.remove('p1')
    if(exit==='passenger'){
      drive('p3',vehicle(blue,{p:walk.p}))
      board('p1','p3')
    }
    if(exit==='bin'){
      send('p1',{...walk,p:[116.8,.1,472.4]})
      send('p1',{op:'bin',bin:3})
    }
    const after=frame().bins!
    assert(!after.some(b=>b.parked))
    assert.equal(after[0].rider,'p2')
    assert.equal(after[0].driver,exit==='remount'?'p1':undefined,exit)
  }
})
test('room / moving, occupied, far or untrusted bins cannot be claimed',()=>{
  const {game,send,frame,actor,drive,run}=session()
  send('p2',{op:'bin',bin:0})
  assert.equal(actor('p2').mode,'foot')
  const row=bin(0,106500,1)
  send('p1',tow(108,[row],-3))
  send('p3',foot([106.5,.1,472.4]))
  send('p3',{op:'bin',bin:0});assert.equal(actor('p3').mode,'foot')
  const other=vehicle(blue,{p:[106,.65,473.3]})
  send('p4',{...driving(other),bins:[bin(0,106600,1)]})
  assert.equal(frame().bins![0].driver,'p1')
  drive('p4',other)
  const prior=frame()
  assert(!game.input('p3',{op:'bin',bin:99}))
  assert(!game.input('p1',tow(108,[row,row])))
  assert(!game.input('p1',tow(108,[bin(0,NaN,1)])))
  assert(!game.input('p1',tow(108,[bin(0,106500,9)])))
  assert.deepEqual(frame(),prior)
  assert(!validFrame({...prior,bins:[{driver:'p1',pose:bin(0,106500,2)}]}))
  assert(!validFrame({...prior,bins:[{driver:'p1',rider:'p1',pose:row}]}))
  run(retryTicks)
  send('p1',tow(108,[row],0))
  send('p3',{op:'bin',bin:0})
  assert.equal(actor('p3').mode,'ride')
  run(RATE)
  send('p1',tow(116,[bin(0,114500,1)],8))
  assert.equal(frame().bins![0].driver,'p1')
  assert.deepEqual(actor('p3').p,[114.5,.635,473.3])
  send('p1',tow(508,[bin(0,506500,1)]))
  assert.equal(frame().bins![0].driver,undefined)
  assert.deepEqual(actor('p3').p,[114.5,.635,473.3])
})
test('room / bin order, occupant and millimetre motion survive full and incremental frames',()=>{
  const {frame,run,send}=session([106.5,.1,472.4])
  const stream=new RoomStream()
  let received:RoomFrame|undefined
  function publish(){
    run(3)
    const f=frame(),update=stream.prepare(f)!
    const next=update.withBins?expandDelta(received,JSON.parse(update.withBins)):f
    assert(validFrame(next))
    assert.deepEqual(next.bins,f.bins)
    if(update.packed){
      const legacy=expandDelta({...received!,bins:undefined},JSON.parse(update.packed))
      assert(validFrame(legacy))
      assert(!legacy.bins)
    }
    received=next;update.commit()
  }
  publish()
  send('p2',{op:'bin',bin:0});publish()
  send('p1',tow(108,[bin(0,106500,1)]));publish()
  for(let i=1;i<8;i++){
    send('p1',tow(108+i*.24,[bin(0,106500+240*i,1)]))
    publish()
  }
  send('p1',tow(110,[bin(0,108180,0)]));publish()
  send('p2',{op:'alight'});publish()
})

test('room / malformed vehicles never replace a valid ride or inject driver and passenger identities',()=>{
  const {game,frame,board,drive,run}=session()
  const v=vehicle(),pose=driving(v)
  drive('p1',v);board('p2')
  const before=frame()
  const invalid=[
    ...['','__proto__','constructor','toString','fleet','fleet.stock.000','fleet.blue.extra','fleet.blue\0'].map(id=>({id})),
    {p:Array(3)},{p:[1,2]},{p:[1,2,'3']},{p:[0,NaN,0]},{p:[0,5001,0]},
    {yaw:Infinity},{pitch:-4},{roll:null},{steer:2.01},{travel:10001},{speed:-301},{crank:-4},{cart:true}
  ]
  for(const bad of invalid){
    assert.equal(game.input('p1',{...pose,vehicle:{...v,...bad}}),false)
    assert.equal(validFrame({...before,vehicles:[{...before.vehicles![0],...bad}]}),false)
  }
  for(const bad of [{...pose,mode:'foot'},{...pose,vehicle:null},{...pose,vehicle:[]},{op:'board',driver:'',id:blue},
    {op:'board',driver:'p1',id:123},{op:'board',driver:null,id:blue},{op:'board',driver:'p1',id:'x'.repeat(101)}])
    assert.equal(game.input('p3',bad),false)
  assert.deepEqual(frame(),before)
  const injected={...v,driver:'p3',passengers:['p4'],asset:'elsewhere',slot:99}
  drive('p1',injected)
  injected.p[0]+=80
  assert.deepEqual(frame(),before)
  for(const driver of ['__proto__','p99','p3']){
    board('p3',driver);run(retryTicks)
    assert.deepEqual(frame().vehicles,before.vehicles)
  }
})

test('room / board requires a posed walker, a valid member, a nearby door and the same floor',()=>{
  const {game,drive,send,board,run,frame,actor}=session()
  const v=vehicle(blue,{speed:14})
  drive('p1',vehicle(blue,{p:[0,0,0]}))
  game.remove('p6');game.add('p6')
  board('p6')
  assert(!frame().actors.some(a=>a.id==='p6'))
  drive('p1',v)
  assert.equal(game.input('stranger',{op:'board',id:blue,driver:'p1'}),false)
  board('p1')
  send('p2',foot([105,4,466]));board('p2')
  send('p3',foot([105,2,475]));board('p3')
  send('p4',{...driving(v),vehicle:undefined,mode:'sit'});board('p4')
  send('p5',{...driving(v),vehicle:undefined,mode:'swim'});board('p5')
  assert.deepEqual(frame().vehicles![0].passengers,[])
  run(retryTicks)
  send('p2',foot(mountPoint(v,[-.83,0,.53])));board('p2')
  assert.equal(actor('p2').mode,'ride')
  // A vehicle cannot persist independently of its driver's pose.
  send('p1',{...driving(v),p:[80,2,466]})
  assert.equal(frame().vehicles,undefined)
  assert.equal(actor('p1').mode,'foot');assert.equal(actor('p2').mode,'foot')
  drive('p1',vehicle('fleet.cycle'));board('p6','p1','fleet.cycle')
  send('p3',foot(origin));board('p3','p1','fleet.cycle')
  assert.deepEqual(frame().vehicles![0].passengers,[])
})

test('room / first claims win within one tick, including retries and stale passenger poses',()=>{
  const {game,drive,board,send,frame,run,actor}=session()
  drive('p1',vehicle());drive('p2',vehicle())
  assert.equal(actor('p2').mode,'foot')
  board('p3');board('p4')
  assert.deepEqual(frame().vehicles?.map(v=>[v.driver,v.passengers]),[['p1',['p3']]])
  drive('p2',vehicle(yellow));run(retryTicks)
  board('p3','p2',yellow)
  const owned=frame()
  send('p3',foot([900,0,-800]))
  drive('p3',vehicle(car));drive('p3',vehicle(blue,{speed:10}))
  assert.deepEqual(frame(),owned)
  const moving=vehicle(blue,{p:[101,2.8,463],yaw:1.73,pitch:.18,roll:-.2,speed:-2.3,steer:.4,travel:-8.7})
  drive('p1',moving)
  const seat=seatsFor(blue)!.passengers[0]
  assert.deepEqual(actor('p3').p,seatPoint(moving,seat))
  assert.equal(actor('p3').speed,2.3);assert.equal(actor('p3').yaw,moving.yaw)
  assert.deepEqual(frame().vehicles![1],owned.vehicles![1])
  send('p3',{op:'alight'});send('p3',{op:'alight'})
  assert.deepEqual(actor('p3').p,mountPoint(moving,seatsFor(blue)!.exits[0]))
  assert.equal(actor('p3').speed,0)
  send('p4',foot(moving.p));board('p4')
  assert.deepEqual(frame().vehicles![0].passengers,['p4'])
  send('p4',{op:'alight'});board('p4')
  assert.equal(actor('p4').mode,'foot')
  run(retryTicks);board('p4')
  assert.equal(actor('p4').mode,'ride')
  game.remove('p4');assert.deepEqual(frame().vehicles![0].passengers,[])
})

test('room / all 24 orderings of two driver claims and their two boarding requests',()=>{
  function orders(ids:string[]):string[][]{
    return ids.length?ids.flatMap(id=>orders(ids.filter(x=>x!==id)).map(tail=>[id,...tail])):[[]]
  }
  for(const order of orders(['p1','p2','p3','p4'])){
    const {drive,board,frame}=session()
    for(const id of order){
      if(id==='p1'||id==='p2')drive(id,vehicle())
      else board(id,id==='p3'?'p1':'p2')
    }
    const winner=order.indexOf('p1')<order.indexOf('p2')?'p1':'p2'
    const passenger=winner==='p1'?'p3':'p4'
    const riders=order.indexOf(passenger)>order.indexOf(winner)?[passenger]:[]
    assert.deepEqual(frame().vehicles?.map(v=>[v.driver,v.passengers]),[[winner,riders]],order.join(' '))
  }
})

test('room / a driver and passenger look independently without turning the chassis or each other',()=>{
  const {game,frame,drive,board,actor,send,run}=session()
  drive('p1',vehicle());board('p2')
  const before=frame().vehicles
  send('p1',{op:'glance',turn:-.65})
  send('p2',{op:'glance',turn:1.2})
  assert.equal(game.input('p2',{op:'glance',turn:1.9}),false)
  assert.equal(game.input('p1',{op:'glance',turn:NaN}),false)
  assert(Math.abs(actor('p2').yaw-1.2)<1e-6)
  assert(Math.abs(actor('p1').yaw+.65)<1e-6)
  assert.deepEqual(frame().vehicles,before)
  run(6);drive('p1',vehicle(blue,{yaw:2.98,speed:3}))
  assert(Math.abs(actor('p2').yaw-(2.98+1.2-2*Math.PI))<1e-6)
  assert(Math.abs(actor('p1').yaw-2.33)<1e-6)
  assert.equal(frame().vehicles![0].yaw,2.98)
  send('p2',{op:'alight'});send('p2',{op:'glance',turn:1})
  run(retryTicks);board('p2')
  assert.equal(actor('p2').yaw,2.98)
})

test('room / a discontinuous save jump releases guests at the old car, a delayed drive keeps them',()=>{
  const {drive,board,actor,frame,run,send}=session()
  const v=vehicle()
  drive('p1',v);board('p2');run(RATE)
  const delayed=vehicle(blue,{p:[145,2,466],speed:30})
  drive('p1',delayed)
  assert.equal(actor('p2').mode,'ride')
  run(3)
  drive('p1',vehicle(blue,{p:[900,2,-722]}))
  assert.deepEqual(frame().vehicles![0].passengers,[])
  assert.deepEqual(actor('p2').p,mountPoint(delayed,seatsFor(blue)!.exits[0]))
  assert.equal(actor('p2').mode,'foot')
  send('p2',foot(actor('p2').p));board('p2')
  assert.equal(actor('p2').mode,'foot')
})

test('room / the fleet rejects stale actor references and direct takeover by an occupied passenger',()=>{
  const driver:RoomActor={id:'p1',name:'甲',p:origin,yaw:0,speed:0,mode:'ride'}
  const guest:RoomActor={...driver,id:'p2',name:'乙',mode:'foot'}
  const book=new VehicleBook(new Map([[driver.id,driver],[guest.id,guest]]))
  assert(book.drive(driver,vehicle()))
  assert(book.board(guest.id,driver.id,blue))
  assert(!book.drive(guest,vehicle(yellow)))
  assert(!book.drive({...driver},vehicle(car)))
  assert(!book.drive(driver,vehicle(blue,{steer:NaN})))
  assert.deepEqual(book.list()?.map(v=>[v.id,v.driver,v.passengers]),[[blue,'p1',['p2']]])
})

test('room / a middle vacancy never reindexes the other passengers, even in the longest bus',()=>{
  for(const id of [car,'fleet.zijing','fleet.coach.yuehan']){
    const layout=seatsFor(id)!,v=vehicle(id,{yaw:2.64,pitch:.14,roll:-.11})
    const actors=new Map<string,RoomActor>()
    const book=new VehicleBook(actors)
    function place(name:string,p:Vec,mode:RoomActor['mode']='foot'){
      const a:RoomActor={id:name,name,p,mode,yaw:0,speed:0}
      actors.set(name,a)
      return a
    }
    const driver=place('p1',driving(v).p,'ride')
    assert(book.drive(driver,v))
    const last=layout.passengers.length-1
    const board=(name:string,slot:number)=>{
      const a=place(name,seatPoint(v,layout.passengers[slot]))
      assert(book.board(name,driver.id,id));assert.equal(book.get(driver.id)?.passengers[slot],name)
      return a
    }
    const rear=board('p2',last),first=board('p3',0)
    board('p4',1)
    assert(book.alight('p4'));assert(!book.alight('p4'))
    const row=book.get(driver.id)!
    assert.equal(row.passengers.length,last+1);assert.equal(row.passengers[1],'')
    assert.equal(row.passengers[last],rear.id);assert.equal(row.passengers[0],first.id)
    assert(validFrame({tick:0,actors:[...actors.values()],events:[],vehicles:book.list()}))
    const replacement=board('p5',1)
    const next=vehicle(id,{p:[17,4,26],yaw:-2.4,roll:.18,pitch:-.23,speed:8})
    driver.p=driving(next).p;assert(book.drive(driver,next))
    assert.deepEqual(rear.p,seatPoint(next,layout.passengers[last]))
    assert.deepEqual(first.p,seatPoint(next,layout.passengers[0]))
    book.release(driver.id)
    assert.equal(book.list(),undefined)
    assert.deepEqual(replacement.p,mountPoint(next,layout.exits[1]))
    assert.deepEqual(rear.p,mountPoint(next,layout.exits[last]))
  }
})

test('room / disconnect stops the car, reconnect keeps the same seat, departure releases everybody',()=>{
  const {game,frame,actor,drive,board,run}=session()
  const v=vehicle(car,{speed:6})
  drive('p1',v);board('p2','p1',car)
  const seats=frame().vehicles![0].passengers
  game.suspend('p1');game.suspend('p1')
  run(12*RATE)
  assert.deepEqual(frame().missing,['p1'])
  assert.equal(frame().vehicles![0].speed,0);assert.equal(actor('p2').speed,0)
  assert.equal(game.input('p1',driving(v)),false)
  board('p3','p1',car);drive('p4',v)
  assert.equal(actor('p3').mode,'foot');assert.equal(actor('p4').mode,'foot')
  game.resume('p1');assert.equal(frame().missing,undefined)
  assert.deepEqual(frame().vehicles![0].passengers,seats)
  run(retryTicks);board('p3','p1',car)
  game.suspend('p2')
  const next=vehicle(car,{p:[102,2,465],yaw:-1.1,speed:5})
  drive('p1',next)
  assert.deepEqual(actor('p2').p,seatPoint(next,seatsFor(car)!.passengers[seats.indexOf('p2')]))
  assert.equal(game.input('p2',{op:'alight'}),false)
  game.resume('p2')
  const final=frame().vehicles![0]
  assert.deepEqual(final.passengers.filter(Boolean).sort(),['p2','p3'])
  game.suspend('p1');game.remove('p1');game.resume('p1')
  assert.equal(frame().vehicles,undefined);assert.equal(frame().missing,undefined)
  for(const id of ['p2','p3']){
    assert.equal(actor(id).mode,'foot')
    assert.deepEqual(actor(id).p,mountPoint(next,seatsFor(car)!.exits[final.passengers.indexOf(id)]))
  }
  drive('p4',next)
  assert.equal(frame().vehicles![0].driver,'p4')
})

test('room / six travellers retain sparse coach seats across keyframes, deltas and a missed publish',()=>{
  const {game,frame,drive,board,send,run}=session()
  const id='fleet.coach.yuehan',seats=seatsFor(id)!,start=vehicle(id)
  const stream=new RoomStream()
  let received:RoomFrame|undefined
  function publish(){
    run(3)
    const f=frame(),update=stream.prepare(f)!
    const next:RoomFrame|undefined=update.packed?expandDelta(received,JSON.parse(update.packed)):JSON.parse(JSON.stringify(f))
    assert(validFrame(next))
    assert.deepEqual(next.vehicles,f.vehicles)
    for(const a of next.actors){
      const expected=f.actors.find(b=>b.id===a.id)!
      assert.equal(a.mode,expected.mode)
      assert(a.p.every((x,i)=>Math.abs(x-expected.p[i])<.00051))
    }
    received=next;update.commit()
    return next
  }
  drive('p1',start)
  for(const [j,slot] of [31,0,20,1,15].entries()){
    const who='p'+(j+2)
    send(who,foot(seatPoint(start,seats.passengers[slot])));board(who,'p1',id)
  }
  const full=publish().vehicles![0]
  assert.equal(full.passengers.length,32)
  assert.equal(full.passengers.filter(Boolean).length,5)
  send('p4',{op:'alight'})
  const less=publish().vehicles![0]
  assert.equal(less.passengers[20],'')
  assert.equal(full.passengers[20],'p4')
  drive('p1',vehicle(id,{p:[104,2.15,465],speed:13.1}))
  run(3);assert(stream.prepare(frame())?.packed) // no commit under backpressure
  drive('p1',vehicle(id,{p:[103,2.22,464],pitch:.02,roll:.05,yaw:.21,speed:14.35,travel:2.6}))
  assert.deepEqual(publish().vehicles![0].passengers,less.passengers)
  game.suspend('p1');assert.equal(publish().vehicles![0].speed,0)
  game.resume('p1');assert.deepEqual(publish().vehicles![0].passengers,less.passengers)
  game.remove('p1');assert.equal(publish().vehicles,undefined)
})

test('room / vehicle switch frees the old seat and rejects late boarding for the old driver',()=>{
  const {drive,send,board,frame,actor}=session()
  drive('p1',vehicle());board('p2')
  drive('p1',vehicle(yellow))
  drive('p3',vehicle())
  assert.equal(actor('p2').mode,'foot')
  board('p4','p1',blue)
  assert.equal(actor('p4').mode,'foot')
  board('p5','p3',blue);board('p6','p1',yellow)
  send('p1',foot(origin))
  assert.equal(actor('p6').mode,'foot')
  assert.deepEqual(frame().vehicles?.map(v=>[v.driver,v.passengers]),[['p3',['p5']]])
})

test('room / six drivers keep parked copies separate from the summonable bikes and trolley',()=>{
  const {drive,send,board,frame,run,actor}=session()
  const stock='fleet.stock.001',cart='fleet.cart'
  const fleet=[vehicle(blue,{crank:0}),vehicle(yellow),vehicle(stock,{crank:.8}),
    vehicle('fleet.stock.002'),vehicle(cart,{cart:false}),vehicle(car)]
  for(const [i,v] of fleet.entries())drive('p'+(i+1),v)
  const all=frame().vehicles!
  assert.equal(all.length,6)
  board('p6','p3',stock)
  assert.deepEqual(frame().vehicles,all)
  send('p6',foot(origin));run(retryTicks);board('p6','p3',stock)
  drive('p3',vehicle(stock,{crank:-.5,p:[110,2,466]}))
  drive('p5',vehicle(cart,{cart:true}))
  send('p2',foot(origin));board('p2','p5',cart)
  assert.equal(actor('p2').mode,'foot')
  run(retryTicks);board('p2')
  const remaining=frame().vehicles!
  assert.equal(remaining.length,4)
  assert.deepEqual(remaining.find(v=>v.id===blue),{...all[0],passengers:['p2']})
  assert.deepEqual(remaining.find(v=>v.id===stock),{...all[2],passengers:['p6'],crank:-.5,p:[110,2,466]})
  assert.deepEqual(remaining.find(v=>v.id===cart),{...all[4],cart:true})
  assert.deepEqual(remaining.find(v=>v.id==='fleet.stock.002'),all[3])
})

test('room / frame validation rejects duplicate ownership, forged occupants, overflow and mismatched actors',()=>{
  const {drive,board,frame}=session()
  drive('p1',vehicle());board('p2')
  drive('p3',vehicle(yellow));board('p4','p3',yellow)
  const f=frame(),[a,b]=f.vehicles!
  const bad=[
    null,{},[null],Array(7).fill(a),[a,{...b,id:blue}],[a,{...b,driver:'p1'}],
    [a,{...b,passengers:['p2']}],[a,{...b,passengers:['p1']}],
    ...[{driver:''},{driver:'p5'},{driver:'__proto__'},{passengers:'p2'},{passengers:null},
      {passengers:[null]},{passengers:['p1']},{passengers:['p5']},{passengers:['p2','p4']},
      {id:'fleet.cycle',passengers:['p2']},{id:car,passengers:['p2','','p2']}].map(p=>[{...a,...p}])
  ]
  for(const vehicles of bad)assert.equal(validFrame({...f,vehicles}),false,JSON.stringify(vehicles))
  for(const id of ['p1','p2']){
    const actors=f.actors.map(a=>a.id===id?{...a,bot:true}:a)
    assert.equal(validFrame({...f,actors}),false)
    assert.equal(validFrame({...f,actors:f.actors.filter(a=>a.id!==id)}),false)
  }
  assert.equal(validFrame({...f,actors:[...f.actors,f.actors[0]]}),false)
  assert(validFrame({...f,vehicles:undefined})) // earlier clients only know ride mode
})

for(const sport of ['football','badminton'] as const){
  test('room / '+sport+' requires dismounting, keeps spectator vehicles and excludes match participants',()=>{
    const p=venues[sport].point
    const {game,drive,board,send,frame,run,actor}=session(p)
    drive('p3',vehicle(car,{p}))
    send('p1',{op:'ask',sport,format:sport==='football'?'together':'doubles'})
    send('p2',{op:'accept'})
    send('p1',{op:'ready'})
    assert.deepEqual(frame().offer?.ready,['p1'])
    board('p1','p3',car)
    send('p1',{op:'ready'});send('p2',{op:'ready'})
    run(10*RATE+1)
    assert.equal(frame().game,undefined)
    assert.deepEqual(frame().offer?.ready,['p2'])
    send('p1',{op:'alight'});send('p1',{op:'ready'})
    assert.deepEqual(frame().game?.players,['p1','p2'])
    board('p4','p3',car)
    assert.equal(actor('p4').mode,'ride')
    const started=frame()
    drive('p2',vehicle(yellow,{p}))
    board('p1','p3',car)
    assert.deepEqual(frame(),started)
    for(const id of ['p3','p4']){
      const forged={...started.game!,players:[id,'p2']}
      assert.equal(validFrame({...started,game:forged}),false)
    }
    game.suspend('p3')
    if(sport==='badminton')send('p1',{op:'play',x:0,z:0,fast:false,key:'primary'})
    run(sport==='football'?RATE:3)
    assert.equal(frame().game?.phase,'live')
    game.resume('p3');game.suspend('p1')
    const paused=frame().game
    drive('p3',vehicle(car,{p:[p[0]+5,p[1],p[2]-2],speed:5,yaw:.7}))
    run(80)
    assert.deepEqual(frame().game,paused)
    assert.notDeepEqual(actor('p4').p,started.actors.find(a=>a.id==='p4')!.p)
    game.remove('p1')
    assert.deepEqual(frame().game?.players,['p2'])
    assert.equal(frame().actors.filter(a=>a.bot).length,sport==='football'?9:3)
    game.remove('p2')
    assert.equal(frame().game,undefined)
    assert.deepEqual(frame().vehicles![0].passengers,started.vehicles![0].passengers)
  })
}

test('room / a parcel remains with its rider and can only be handed over after alighting',()=>{
  const p=stops.west.point,{drive,send,board,frame}=session(p)
  drive('p1',vehicle(blue,{p}))
  send('p2',{op:'parcel',act:'take'})
  send('p2',{op:'parcel',act:'offer'})
  board('p2')
  send('p3',{op:'parcel',act:'receive'})
  assert.equal(frame().parcel?.holder,'p2')
  send('p2',{op:'alight'})
  send('p3',{op:'parcel',act:'receive'})
  assert.equal(frame().parcel?.holder,'p3')
})
