// SPDX-License-Identifier: MIT
// Run after next/tools/assets.ts and next/tools/ground.ts. Real game inputs
// and collision data; no actor position overrides or injected intentions.
import {strict as assert} from 'node:assert'
import test from 'node:test'
import {fixture} from './fixture'
import {additions} from '../src/court'
import {Game,blank} from '../src/sim'
import {local,dist} from '../src/ground'

const ground=await fixture(additions)
const rounded=(x:number)=>Math.round(x*1000)/1000

function until(game:Game,seconds:number,label:string,done:()=>boolean,step=()=>game.step(blank())){
  const deadline=game.tick+Math.ceil(seconds*60)
  while(game.tick<deadline&&!done())step()
  assert.ok(done(),label+' timed out at '+rounded(game.time)+'s')
}
function drive(){
  const game=new Game(ground)
  game.step({...blank(),actions:['use']})
  until(game,8,'driver entering',()=>game.ride&&!game.trip)
  assert.ok(!game.rear&&game.p.sit===1)
  return game
}

test('Eastlab courtyard · 60 s of persistent students, actual ball contact and complete bench visits',()=>{
  const game=new Game(ground),input=blank()
  const crowd=game.others.slice(),minds=crowd.map(a=>a.mind)
  const times:number[]=[],reasons=new Map<string,number>(),speaking=new Set<number>()
  const last=crowd.map(a=>a.point())
  let longestStep=0,minSpace=Infinity,freeSeatErrors=0
  let next=0,requests=0,peakRequests=0
  for(let i=0;i<3600;i++){
    const start=performance.now()
    game.step(input)
    times.push(performance.now()-start)
    let issued=0
    for(const [k,a] of game.others.entries()){
      assert.equal(a,crowd[k]);assert.equal(a.mind,minds[k])
      assert.ok(Number.isFinite(a.x+a.y+a.z+a.yaw))
      longestStep=Math.max(longestStep,dist(a,last[k]))
      last[k]=a.point()
      for(let j=0;j<k;j++)minSpace=Math.min(minSpace,dist(a,game.others[j]))
      if(a.seat&&a.seat.free)freeSeatErrors++
      if((a.id+game.tick)%6!==0)continue
      issued++
      reasons.set(a.intent.reason,(reasons.get(a.intent.reason)??0)+1)
      if(a.intent.act==='wave')speaking.add(a.id)
      if(a.intent.act==='kick')requests++
    }
    const seats=game.others.flatMap(a=>a.seat?[a.seat.id]:[])
    assert.equal(new Set(seats).size,seats.length)
    assert.equal(seats.length,game.seats.filter(s=>!s.free).length)
    peakRequests=Math.max(peakRequests,issued);next+=issued
  }
  const kicks=game.events.filter(e=>e.name==='ball.kick'&&e.who!==0)
  const pairs=kicks.filter((e,i)=>i&&e.tick-kicks[i-1].tick<90&&kicks[i-1].who!==e.who)
  const sat=game.events.filter(e=>e.name==='seat.take')
  const rose=game.events.filter(e=>e.name==='seat.leave')
  const recoveries=game.events.filter(e=>e.name==='support.recover')
  times.sort((a,b)=>a-b)
  const percentile=(n:number)=>rounded(times[Math.floor(n*times.length)])
  console.info('courtyard',JSON.stringify({
    seconds:60,actors:crowd.length,decisions:next,peakDecisionsPerStep:peakRequests,
    simulationStepMs:{p50:percentile(.5),p95:percentile(.95),p99:percentile(.99),max:rounded(times.at(-1)!)},
    travelM:crowd.map(a=>rounded(a.travel)),maxPlanarStepM:rounded(longestStep),
    minPairCentreM:rounded(minSpace),kickRequests:requests,bootContacts:kicks.length,
    differentKickersWithin1p5s:pairs.length,firstTouches:kicks.slice(0,4),
    sit:sat.length,stand:rose.length,waved:[...speaking],recoveries:recoveries.length,freeSeatErrors
  }))
  assert.equal(crowd.length,8)
  assert.equal(next,8*600);assert.equal(peakRequests,2)
  assert.ok(crowd.every(p=>p.travel>3))
  assert.ok(longestStep<.25)
  assert.ok(minSpace>.38)
  assert.ok(kicks.length>=2&&pairs.length>=1&&kicks.length<=requests)
  assert.ok(rose.some(e=>sat.some(s=>s.who===e.who&&s.tick<e.tick-90)))
  assert.ok(speaking.size>=1&&reasons.has('去找同伴'))
  assert.equal(recoveries.length,0)
  assert.equal(freeSeatErrors,0)
})

test('Wave from the normal spawn elicits a visible response and the student returns to campus life',()=>{
  const game=new Game(ground),input=blank()
  let response=0,firstTick=0,travel=0
  for(let i=0;i<360;i++){
    input.actions=i===0?['wave']:[]
    game.step(input)
    if(response)continue
    const friend=game.others.find(a=>a.intent.reason==='回应招手'&&a.wave>0)
    if(friend){response=friend.id;firstTick=game.tick;travel=friend.travel}
  }
  const a=game.others.find(a=>a.id===response)
  assert.ok(a&&a.travel>travel+.5)
  console.info('player-wave',JSON.stringify({respondent:response,firstTick,subsequentTravelM:rounded(a.travel-travel)}))
})

test('Drive west from spawn, sound the horn, and pass a student who yields then resumes walking',()=>{
  const game=drive(),car=game.car,start=car.x
  // Entering the car takes long enough for the initial walkers to leave
  // the lane. Wait for an actual crossing, keeping every NPC autonomous.
  const crossing=()=>game.others.find(a=>{
    const q=local(car,car.yaw,a)
    return !a.seat&&q.z>5&&q.z<9&&Math.abs(q.x)<1.45
  })
  until(game,20,'pedestrian in lane',()=>!!crossing())
  const person=crossing()!,id=person.id
  let first=0,waiting=0,resumed=0,margin=Infinity,startTravel=0,horn=false
  until(game,14,'student clear and walking',()=>resumed>0&&person.travel>startTravel+1&&car.speed===0,()=>{
    const sound=!horn&&car.speed>1.5,brake=start-car.x>30
    game.step({...blank(),move:brake?0:1,brake,actions:sound?['wave']:[]})
    if(sound){assert.ok(car.horn);horn=true}
    const q=local(car,car.yaw,person)
    if(!first&&person.intent.reason==='避让来车')first=game.tick
    if(Math.abs(q.z)<2.5)margin=Math.min(margin,Math.abs(q.x)-1-.25)
    if(!waiting&&person.intent.reason==='等车经过')waiting=game.tick
    if(waiting&&!resumed&&q.z< -2.5&&person.intent.reason==='散步'){
      resumed=game.tick;startTravel=person.travel
    }
  })
  assert.ok(horn)
  const contacts=game.events.filter(e=>e.name==='car.contact')
  assert.ok(person&&game.ride&&start-game.car.x>29)
  console.info('driver-and-pedestrian',JSON.stringify({
    student:id,westM:rounded(start-game.car.x),yieldS:rounded(first/60),waitS:rounded(waiting/60),
    resumeS:rounded(resumed/60),postResumeTravelM:rounded(person.travel-startTravel),
    minimumSideMarginM:rounded(margin),contacts:contacts.length
  }))
  assert.ok(first>0&&first<waiting&&waiting<resumed&&person.travel>startTravel+1)
  assert.ok(Number.isFinite(margin)&&margin>0)
  assert.equal(contacts.length,0)
})

test('From spawn, run around the car, take the loose ball, roll it to the group and receive a return pass',()=>{
  const game=new Game(ground), input=blank(),p=game.p,b=game.ball
  const corners=[{x:772.3,z:558},{x:772.3,z:554.15}]
  let corner=0,take=-1,dropped=0,passed=0,received=0,kicker=0
  let furthest=0
  for(let frame=0;frame<1080;frame++){
    const to=corners[corner]??b,d=dist(p,to)
    if(corner<corners.length&&d<.72)corner++
    input.yaw=Math.atan2(to.x-p.x,to.z-p.z)
    input.move=Math.min(1,Math.max(0,(d-.45)*1.5))
    input.run=d>1.8;input.actions=[]
    if(corner===corners.length&&take<0&&d>=.43&&d<.65&&Math.hypot(b.vx,b.vz)<1){
      input.actions=['use'];take=frame
    }
    if(take>=0&&frame>take){
      const elapsed=frame-take
      input.move=0
      if(elapsed<58){input.yaw=Math.PI/2;input.move=1;input.run=false}
      if(elapsed===58)input.actions=['use']
      if(elapsed>58&&elapsed<112){input.yaw=Math.PI/2;input.move=-1;input.run=false}
      if(elapsed===100)input.actions=['wave']
      if(passed&&game.reachable(p))input.actions=['use']
    }
    game.step(input)
    const e=game.events.at(-1)
    if(e?.tick===game.tick){
      if(e.name==='ball.drop')dropped=e.tick
      if(e.name==='ball.kick'&&e.who&&dropped){passed=e.tick;kicker=e.who}
      if(e.name==='ball.take'&&passed){received=e.tick;break}
    }
    if(dropped)furthest=Math.max(furthest,dist(p,b))
  }
  console.info('player-and-students',JSON.stringify({
    playerFirstPickupS:rounded((take+1)/60),rollS:rounded(dropped/60),kicker,
    studentContactS:rounded(passed/60),playerSecondPickupS:rounded(received/60),
    furthestBallM:rounded(furthest)
  }))
  assert.ok(take>0&&take<dropped&&dropped<passed&&passed<received)
  assert.ok(kicker>0&&game.ball.held&&furthest>4)
  assert.equal(game.events.filter(e=>e.name==='ball.take').length,2)
})

test('A reserved passenger keeps the seat while the player drives, then resumes walking after release',()=>{
  const game=drive()
  until(game,8,'available companion',()=>!!game.guest.label)
  game.step({...blank(),actions:['invite']})
  const invited=game.guest.guest
  assert.ok(invited)
  const id=invited.id
  let initialX=0,seenSeated=false
  const step=(move=0,brake=false,actions:string[]=[])=>{
    game.step({...blank(),move,brake,actions})
    const guest=game.guest.guest
    if(guest)assert.equal(guest,invited)
    if(guest&&game.guest.phase==='seated'){
      if(!seenSeated)initialX=guest.x
      seenSeated=true
      assert.equal(guest.sit,1)
      assert.equal(guest.seat,undefined)
      assert.ok(dist(guest,game.car)<1)
    }
    if(Math.abs(game.car.speed)>1){
      assert.ok(guest)
      assert.equal(game.guest.phase,'seated')
    }
  }
  until(game,15,'passenger seated',()=>seenSeated,()=>step())
  step(0,false,['wave'])
  assert.ok(game.car.horn)
  const start=game.car.x
  until(game,5,'passenger riding',()=>start-game.car.x>6,()=>step(1))
  assert.ok(game.car.speed>1)
  until(game,5,'car stopped',()=>game.car.speed===0,()=>step(0,true))
  until(game,5,'passenger door clear',()=>!!game.guest.label,()=>step(0,true))
  step(0,true,['invite'])
  until(game,8,'passenger off board',()=>!game.guest.guest,()=>step(0,true))
  const release=game.tick,travel=invited.travel
  assert.ok(initialX-invited.x>5)
  until(game,6,'passenger walking again',()=>invited.travel-travel>.5,()=>step(0,true))
  const a=game.others.find(p=>p.id===id)
  assert.ok(a&&release>0&&game.ride&&a.travel-travel>.5)
  assert.deepEqual(game.events.filter(e=>e.name.startsWith('guest.')).map(e=>e.name),
    ['guest.invite','guest.enter','guest.leave'])
  console.info('passenger',JSON.stringify({id,releaseS:rounded(release/60),postRideTravelM:rounded(a.travel-travel)}))
})
