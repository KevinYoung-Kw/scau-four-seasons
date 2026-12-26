// SPDX-License-Identifier: MIT
// Real simulation, fixed 60 Hz, assembled Eastlab data. Player and car always
// start at the normal spawn. Isolated contact controls add one Rapier shape
// or reposition the football, never the player or animated skeleton.
import test from 'node:test'
import {strict as assert} from 'node:assert'
import R from '@dimforge/rapier3d-compat'
import {fixture} from './fixture'
import {Game,blank} from '../src/sim'
import {pace,takes} from '../src/locomotion'
import {additions,site} from '../src/court'
import {dist,local,off,rot,type P} from '../src/ground'

const ground=await fixture(additions)
const west=-Math.PI/2,north=Math.PI
const rounded=(n:number)=>Math.round(n*1000)/1000
const span=(a:P,b:P)=>Math.hypot(dist(a,b),a.y-b.y)
const press=(s:Game,action:string)=>s.step({...blank(),actions:[action]})
const go=(s:Game,yaw:number,run=false,actions:string[]=[])=>s.step({...blank(),move:1,yaw,run,actions})
const rest=(s:Game,steps:number)=>{for(let i=0;i<steps;i++)s.step(blank())}
const events=(s:Game,name:string)=>s.events.filter(e=>e.who===0&&e.name===name)
function onGround(s:Game){
  const p=s.p,floor=s.g.floor(p.x,p.z,p.y+.23)
  assert.ok(p.grounded&&Number.isFinite(floor))
  assert.ok(Math.abs(p.y-floor)<.01)
  assert.equal(events(s,'support.recover').length,0)
}

// Advance real control frames until the observed state is reached. The
// deadline is independent of the state under test, so a stalled transition
// fails with its stage and elapsed simulation time.
function untilFoot(s:Game,label:string,seconds:number,done:()=>boolean,frame:()=>void){
  const start=s.tick,limit=Math.ceil(seconds*60)
  while(s.tick-start<limit&&!done())frame()
  assert.ok(done(),label+' timed out at '+rounded(s.time)+'s')
}
function checkTransition(s:Game,start:number,seconds:number){
  const elapsed=(s.tick-start)/60
  assert.ok(Math.abs(elapsed-seconds)<=1/60+1e-6,'transition duration '+elapsed+'s, expected '+seconds+'s')
}

test('Walk, sprint, crouch-walk, stand, jump once and land without stopping',()=>{
  const s=new Game(ground),p=s.p,start=p.point()
  let apex=0,airborne=0,maxStep=0
  const atSpeed=(v:number)=>Math.abs(p.speed-v)<.005
  function frame(run=true,actions:string[]=[],stop=false){
    const before=p.point()
    if(stop)s.step(blank())
    else go(s,west,run,actions)
    if(!p.grounded){
      airborne++
      assert.ok(atSpeed(pace.run),'lost forward speed in air')
      apex=Math.max(apex,p.y-start.y)
    }
    maxStep=Math.max(maxStep,span(before,p))
  }
  function stride(speed:number,cycle:number,run:boolean){
    untilFoot(s,'accelerate to '+speed,1.5,()=>atSpeed(speed),()=>frame(run))
    for(let i=0;i<Math.ceil(cycle*60);i++){
      frame(run)
      assert.ok(atSpeed(speed)&&p.grounded)
    }
    return p.speed
  }
  const walk=stride(pace.walk,takes.walk.cycle,false)
  const run=stride(pace.run,takes.run.cycle,true)
  const lower=s.tick
  frame(true,['low'])
  untilFoot(s,'crouch',pace.lower+.15,()=>p.crouch===1,()=>frame())
  checkTransition(s,lower,pace.lower)
  const low=stride(pace.low,takes.low.cycle,true)
  assert.ok(p.low&&p.crouch>.99)
  const rise=s.tick
  frame(true,['low'])
  untilFoot(s,'rise',pace.rise+.15,()=>p.crouch===0,()=>frame())
  checkTransition(s,rise,pace.rise)
  assert.ok(!p.low&&p.crouch<.01&&atSpeed(pace.run))
  frame(true,['jump'])
  assert.ok(p.prepare>0&&p.grounded)
  const windup=s.tick
  untilFoot(s,'running takeoff',pace.leap+.15,()=>!p.grounded,()=>frame())
  checkTransition(s,windup,pace.leap)
  untilFoot(s,'touchdown',1,()=>p.grounded,()=>frame())
  assert.ok(p.landing>0&&atSpeed(pace.run))
  const landed=s.tick
  untilFoot(s,'landing recovery',pace.land+.15,()=>p.landing===0,()=>frame())
  checkTransition(s,landed,pace.land)
  untilFoot(s,'stop',1,()=>p.speed<.01,()=>frame(false,[],true))
  assert.ok(low>0&&low<walk&&run>walk*2)
  assert.ok(apex>.65&&apex<1.3&&airborne>25&&airborne<60)
  assert.equal(events(s,'jump').length,1)
  assert.equal(events(s,'land').length,1)
  assert.ok(start.x-p.x>11&&maxStep<.16&&p.speed<.01)
  onGround(s)
  console.info('on-foot',JSON.stringify({walkMps:rounded(walk),runMps:rounded(run),lowMps:rounded(low),
    apexM:rounded(apex),airS:rounded(airborne/60),maxStepM:rounded(maxStep)}))
})

test('A low overhang prevents standing or jumping until the body clears the edge',()=>{
  const s=new Game(ground),p=s.p,start=p.point()
  const overhead=ground.world.createCollider(R.ColliderDesc.cuboid(.9,.075,1)
    .setTranslation(start.x+2,start.y+1.47,start.z))
  s.refresh()
  try{
    const east=(key?:string)=>go(s,Math.PI/2,false,key?[key]:[])
    const under=()=>!ground.safe(p,1.57)&&ground.safe(p,1.25)
    const stillLow=()=>{
      assert.ok(p.low&&p.crouch>.99&&p.grounded&&!p.prepare)
      assert.ok(under())
    }
    east('low')
    untilFoot(s,'beneath overhang',1+2/pace.low,()=>p.x-start.x>1.35&&under(),east)
    stillLow()
    east('low')
    stillLow()
    assert.equal(p.standPending,true)
    east('low') // cancel the request without forcing the body to stand
    assert.equal(p.standPending,false)
    stillLow()
    east('low')
    east('jump')
    stillLow()
    // Hold both checks for the full rise time and jump preparation.
    for(let i=0;i<Math.ceil((pace.rise+pace.jump)*60);i++){
      east()
      stillLow()
    }
    untilFoot(s,'headroom restored',2/pace.low,()=>ground.safe(p,1.59),east)
    assert.ok(p.low&&p.standPending&&p.crouch>.99)
    const rise=s.tick
    east()
    assert.ok(!p.low&&!p.standPending)
    untilFoot(s,'stand after overhang',pace.rise+.15,()=>p.crouch===0,east)
    checkTransition(s,rise,pace.rise)
    assert.equal(events(s,'jump').length,0)
    assert.ok(p.x-start.x>3.6&&!p.low&&p.crouch<.01)
    onGround(s)
  }finally{ground.world.removeCollider(overhead,false);s.refresh()}
})

test('Approach the vault from spawn, abort mid-climb and retry, then walk off the far side',()=>{
  const s=new Game(ground),p=s.p,[x,z,,,height]=site.vault
  for(let i=0;i<235&&p.x>x+.78;i++)go(s,west,true)
  for(let i=0;i<375&&p.z>z+.66;i++)go(s,north)
  rest(s,10)
  const start=p.point()
  assert.ok(dist(start,{x,z})<.82&&p.grounded)
  press(s,'jump')
  for(let i=0;i<88&&p.vault<.36;i++)s.step(blank())
  assert.ok(p.vault>.27&&p.vault<.65&&p.y>start.y+.2)
  let before=p.point(),maxRetreat=0
  for(let i=0;i<84&&p.climb;i++){
    if(i===0)press(s,'cancel')
    else s.step(blank())
    maxRetreat=Math.max(maxRetreat,span(p,before));before=p.point()
  }
  assert.ok(!p.climb&&p.vault===0&&span(p,start)<.09)
  assert.equal(events(s,'vault.cancel').length,1)
  onGround(s)
  press(s,'jump')
  for(let i=0;i<148&&p.climb;i++)s.step(blank())
  const rise=p.y-start.y
  assert.ok(!p.climb&&Math.abs(rise-height)<.025)
  onGround(s)
  for(let i=0;i<120&&(p.z>=z-1||!p.grounded);i++)go(s,north)
  rest(s,20)
  assert.ok(p.z<z-.98&&p.y<start.y+.12)
  assert.equal(events(s,'vault').length,2)
  onGround(s)
  console.info('vault',JSON.stringify({riseM:rounded(rise),maxCancelStepM:rounded(maxRetreat),farZ:rounded(p.z)}))
  assert.ok(maxRetreat<.14,'cancelled vault moved '+rounded(maxRetreat)+' m in one step')
})

// Approach duration depends on distance and turn. Advance the real fixed
// clock to a transfer milestone or the end of the current trip, with a
// hard seven-second deadline. Never step past release on a moving exit.
function advanceTrip(s:Game,phase?:number,limit=420){
  assert.ok(s.trip,'expected a transfer to be in progress')
  let maxStep=0
  for(let i=0;i<limit;i++){
    const f=s.trip
    if(!f||phase!==undefined&&(f.enter?f.progress>=phase:f.progress<=phase))break
    const before=s.p.point()
    s.step(blank())
    maxStep=Math.max(maxStep,span(before,s.p))
  }
  const f=s.trip
  if(phase===undefined)assert.ok(!f,'transfer exceeded '+limit+' ticks')
  else assert.ok(f&&(f.enter?f.progress>=phase:f.progress<=phase),'missed transfer phase '+phase)
  return maxStep
}

test('Cancel entry at an open door, resume driving, and cancel an exit before leaving the seat',()=>{
  const s=new Game(ground),p=s.p,start=p.point()
  press(s,'use')
  advanceTrip(s,.66)
  assert.ok(s.trip&&s.car.door>.8&&p.sit>0&&p.sit<1)
  press(s,'cancel')
  const maxStep=advanceTrip(s)
  assert.ok(!s.onBoard&&s.car.door<.01&&p.sit===0&&span(p,start)<.05)
  assert.ok(maxStep<.15)
  onGround(s)
  assert.equal(events(s,'transfer.cancel').length,1)
  assert.equal(events(s,'car.leave').length,0)
  press(s,'use')
  advanceTrip(s)
  assert.ok(s.ride&&span(p,s.seatPoint)<.01)
  press(s,'use')
  advanceTrip(s,.81)
  assert.ok(s.trip&&s.car.door>.8)
  press(s,'use')
  advanceTrip(s)
  assert.ok(s.ride&&!s.trip&&s.car.door<.01&&span(p,s.seatPoint)<.01)
  assert.equal(events(s,'transfer.interrupt').length,1)
  assert.equal(events(s,'transfer.cancel').length,2)
  assert.equal(events(s,'car.leave').length,0)
  assert.equal(events(s,'car.enter').length,1,'reversing an exit is not another first entry')
})

test('When the door opens and the landing is occupied, return to the seat and retry after it clears',()=>{
  const s=new Game(ground)
  press(s,'use')
  advanceTrip(s)
  press(s,'use')
  advanceTrip(s,.91)
  assert.ok(s.ride&&s.trip&&s.car.door>.1)
  const q=s.exit(s.side)!
  const obstruction=ground.world.createCollider(R.ColliderDesc.cuboid(.34,.85,.34)
    .setTranslation(q.x,q.y+.85,q.z))
  s.refresh()
  try{
    advanceTrip(s)
    assert.ok(s.ride&&!s.trip&&s.car.door<.01&&span(s.p,s.seatPoint)<.01)
    assert.equal(events(s,'exit.recheck').length,1)
    assert.equal(events(s,'transfer.cancel').length,1)
    assert.equal(events(s,'car.leave').length,0)
  }finally{ground.world.removeCollider(obstruction,false);s.refresh()}
  press(s,'use')
  advanceTrip(s)
  assert.equal(events(s,'car.leave').length,1)
  // q is the space needed to swing out. The final stance is slightly nearer the sill.
  assert.ok(!s.onBoard&&s.g.safe(s.p)&&dist(s.p,q)<.25)
  assert.ok(local(s.car,s.car.yaw,s.p).x*s.side>1.22)
  onGround(s)
})

test('A blocked exit retains the driver, and a moving exit transfers the car velocity before landing',()=>{
  const s=new Game(ground),p=s.p,c=s.car
  press(s,'use')
  advanceTrip(s)
  assert.ok(s.ride)
  const props=[1,-1].map(side=>{
    const q=s.exit(side)!
    return ground.world.createCollider(R.ColliderDesc.cuboid(.34,.85,.34).setTranslation(q.x,q.y+.85,q.z))
  })
  s.refresh()
  try{
    press(s,'use')
    assert.ok(s.ride&&!s.trip)
    assert.equal(events(s,'exit.blocked').length,1)
  }finally{
    for(const prop of props)ground.world.removeCollider(prop,false)
    s.refresh()
  }
  for(let i=0;i<120;i++)go(s,west)
  assert.ok(c.speed>6)
  const requested=c.speed
  press(s,'use')
  advanceTrip(s,undefined,90)
  assert.ok(!s.onBoard&&!p.grounded&&p.vy>0&&c.speed>3)
  const release=p.point(),speed=c.speed
  const v=local({x:0,z:0},c.yaw,{x:p.vx,z:p.vz})
  assert.ok(Math.abs(v.z-c.speed)<.2&&Math.abs(v.x)>1)
  const q=local(c,c.yaw,p)
  assert.ok(Math.abs(q.x)>1.22)
  rest(s,100)
  onGround(s)
  assert.equal(events(s,'car.leave').length,1)
  assert.equal(events(s,'car.recover').length,0)
  assert.ok(dist(release,p)>1&&dist(p,c)>3&&p.speed<.05)
  const after=p.point()
  // The new walk now accelerates into a pivot. Require the first 5 cm
  // within 0.2 s and the full 28-tick walking distance after that.
  let launch=0
  while(launch<12&&dist(after,p)<.05){go(s,north);launch++}
  assert.ok(dist(after,p)>=.05&&p.grounded)
  const stride=p.point()
  for(let i=0;i<28;i++)go(s,north)
  assert.ok(dist(stride,p)>.62)
  onGround(s)
  console.info('rolling-exit',JSON.stringify({requestedMps:rounded(requested),releaseMps:rounded(speed),
    inheritedMps:rounded(v.z),outwardMps:rounded(v.x),coastM:rounded(dist(release,after)),launch,walkM:rounded(dist(stride,p))}))
})

test('A wider miss or intervening wall leaves the ball still, while the unobstructed stroke hits once',()=>{
  const rows=[]
  for(const mode of ['miss','wall','contact'] as const){
    const s=new Game(ground),p=s.p
    const target=off(p,p.yaw,-.12,mode==='miss'?.94:.56)
    Object.assign(s.ball,{...target,y:p.y+.12})
    const centre=off(p,p.yaw,0,.34)
    const wall=mode==='wall'?ground.world.createCollider(R.ColliderDesc.cuboid(.9,.66,.035)
      .setTranslation(centre.x,p.y+.66,centre.z).setRotation(rot(p.yaw))):undefined
    s.refresh()
    try{
      assert.equal(s.reachable(p),mode!=='wall')
      if(wall){
        press(s,'use')
        assert.equal(s.ball.held,false)
      }
      press(s,'kick')
      rest(s,10)
      assert.ok(p.kick>0)
      rest(s,28)
      const strikes=events(s,'ball.kick').length,moved=dist(target,s.ball)
      rows.push({mode,contacts:strikes,travelM:rounded(moved)})
      assert.equal(strikes,mode==='contact'?1:0)
      if(mode==='contact')assert.ok(moved>.3)
      else assert.ok(moved<.001&&Math.hypot(s.ball.vx,s.ball.vz)<.001)
    }finally{if(wall){ground.world.removeCollider(wall,false);s.refresh()}}
  }
  console.info('foot-and-ball',JSON.stringify(rows))
})

test('A narrow post in the final stance or swept door panel blocks a transfer without moving the driver',()=>{
 for(const [x,z] of [[1.15,-.39],[1.84,.3]]){
   const s=new Game(ground)
   press(s,'use');advanceTrip(s)
   const q=s.car.at(x,0,z)
   const post=ground.world.createCollider(R.ColliderDesc.cuboid(.055,.85,.055).setTranslation(q.x,q.y+.85,q.z))
   s.refresh()
   try{
     assert.equal(s.exit(1),undefined)
     press(s,'use');rest(s,75)
     assert.ok(s.ride&&!s.trip&&s.car.door===0&&span(s.p,s.seatPoint)<.01)
   }finally{ground.world.removeCollider(post,false);s.refresh()}
   press(s,'use');advanceTrip(s)
   assert.ok(!s.ride&&s.g.safe(s.p))
 }
})
