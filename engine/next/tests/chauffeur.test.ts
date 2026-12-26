// SPDX-License-Identifier: MIT
// Real Game steps with rear-seat player input, the campus navmesh, and
// both front and rear doors. No position or velocity overrides.
import test from 'node:test'
import {strict as assert} from 'node:assert'
import R from '@dimforge/rapier3d-compat'
import {fixture} from './fixture'
import {Game,blank} from '../src/sim'
import {site,additions} from '../src/court'
import {dist,delta,local} from '../src/ground'
import {spec} from '../src/drive'
import {seatHipY} from '../src/pose'

const g=await fixture(additions)
const press=(s:Game,action:string)=>s.step({...blank(),actions:[action]})
const rest=(s:Game,n:number)=>{for(let k=0;k<n;k++)s.step(blank())}
const round=(n:number)=>Math.round(n*1000)/1000
const events=(s:Game,name:string)=>s.events.filter(e=>e.name===name)
function until(s:Game,condition:()=>boolean,max:number){
  for(let k=0;k<max&&!condition();k++)s.step(blank())
  assert.ok(condition(),'timeout at '+round(s.time)+'s in '+s.chauffeur.phase)
}
function rear(){
  const s=new Game(g)
  press(s,'rear')
  until(s,()=>s.ride&&!s.trip,8*60)
  assert.ok(s.rear&&s.ride&&!s.trip&&s.seatIndex===2)
  assert.ok(s.chauffeur.label)
  return s
}
function invite(s:Game){
  press(s,'invite')
  const a=s.chauffeur.driver
  assert.ok(a&&s.others.includes(a)&&!s.guest.guest)
  return a
}
function clean(s:Game){
  for(const name of ['car.contact','car.hit','car.recover','support.recover'])
    assert.equal(events(s,name).length,0,name)
}

// With the shorter door approach, an immediate invitation reaches the
// crossing before the walkers. Keep both full trips. Offset the second
// invitation on the actual society clock without moving any pedestrians.
for(const wait of [0,75])test('A student drives through the bay twice and parks '+(wait?'with a pedestrian crossing':'on immediate departure'),()=>{
  const s=rear(),c=s.car
  rest(s,wait)
  for(let leg=0;leg<2;leg++){
    const start=s.tick
    const a=invite(s)
    let nearest=Infinity,maxStep=0,walk=0,minX=Infinity,peak=0,travel=0,maxDoor=0,reverse=0
    const gears:number[]=[]
    let walker=0,brakeDistance=0
    let previous=a.point(),last={x:c.x,z:c.z}
    for(let n=0;n<60*60&&s.chauffeur.driver;n++){
      // A passenger cannot steer, accelerate or brake for the driver.
      s.step({...blank(),move:-1,left:1,brake:true})
      assert.ok(s.rear&&s.ride&&s.seatIndex===2)
      assert.ok(dist(s.p,s.seatPoint)<.001&&Math.abs(s.p.y-s.seatPoint.y)<.001)
      const d=Math.hypot(dist(a,previous),a.y-previous.y)
      maxStep=Math.max(maxStep,d)
      const movement=dist(c,last)
      assert.ok(movement<.16)
      travel+=movement
      minX=Math.min(c.x,minX)
      maxDoor=Math.max(maxDoor,s.chauffeur.door)
      peak=Math.max(peak,c.speed);reverse=Math.min(reverse,c.speed)
      if(Math.abs(c.speed)>.08){
        assert.equal(s.chauffeur.phase,'seated')
        const gear=Math.sign(c.speed)
        if(gear!==gears[gears.length-1])gears.push(gear)
      }
      if(s.chauffeur.driver&&s.chauffeur.phase==='approach'){
        const q=local(c,c.yaw,a)
        assert.ok(Math.abs(q.x)>=1.215||Math.abs(q.z)>=2.72)
        nearest=Math.min(nearest,dist(a,s.exit(1)!))
        walk+=d
      }
      if(!walker&&c.brake&&c.speed>4){
        for(const b of s.others){
          const q=local(c,c.yaw,b)
          if(b!==a&&b.intent.priority==='hazard'&&q.z>4&&q.z<14&&Math.abs(q.x)<1.55){
            walker=b.id;brakeDistance=q.z;break
          }
        }
      }
      if(s.chauffeur.phase==='seated'){
        const seat=c.at(spec.seat[0],spec.seat[1]-seatHipY,spec.seat[2])
        assert.ok(a.sit===1&&dist(a,seat)<.001&&Math.abs(a.y-seat.y)<.001)
      }
      previous=a.point();last={x:c.x,z:c.z}
    }
    assert.ok(!s.chauffeur.driver&&c.speed===0&&a.sit===0&&g.safe(a))
    const history=s.events.filter(e=>e.tick>start&&e.name.startsWith('driver.'))
    const milestones=history.filter(e=>e.name!=='driver.yield')
    assert.deepEqual(milestones.map(e=>e.name),['driver.invite','driver.enter','driver.bay','driver.return','driver.park','driver.leave'])
    assert.ok(milestones.every(e=>e.who===a.id))
    assert.ok(maxStep<.18&&maxDoor>.95&&peak>7&&travel>190&&minX<site.depot[0]-28)
    assert.ok(Math.abs(c.x-site.car[0])<.35&&Math.abs(c.z-site.car[1])<.15&&Math.abs(delta(c.yaw-Math.PI/2))<.06)
    if(!leg){
      assert.ok(walk>5&&nearest<.17)
      assert.deepEqual(gears,[1])
      if(wait){
        assert.ok(walker>0,'driver should slow before the crossing student')
        assert.ok(history.some(e=>e.name==='driver.yield'))
      }
    }else{
      assert.ok(reverse< -1)
      assert.deepEqual(gears,[-1,1,-1,1])
    }
    const leave=a.point()
    if(leg)until(s,()=>dist(a,leave)>1.5,6*60)
    else until(s,()=>!!s.chauffeur.label,6*60)
    if(leg)assert.ok(dist(a,leave)>1.5)
    clean(s)
    console.info('rear ride',JSON.stringify({ride:leg+1,driver:a.id,walkM:round(walk),travelM:round(travel),
      maxBodyStepM:round(maxStep),gears,walker,brakeDistanceM:round(brakeDistance),seconds:milestones.map(e=>round(e.tick/60)),yields:history.length-milestones.length}))
  }
})

test('G cancels the walk or reverses the open-door transfer, without seating a driver',()=>{
  const s=rear()
  for(const when of ['approach','enter']){
    const a=invite(s)
    if(when==='enter')until(s,()=>s.chauffeur.progress>.57&&a.sit>0,20*60)
    else{
      const origin=a.point()
      until(s,()=>dist(a,origin)>.4,3*60)
    }
    assert.equal(s.chauffeur.phase,when)
    if(when==='enter')assert.ok(s.chauffeur.door>.75&&a.sit>0)
    press(s,'invite')
    until(s,()=>!s.chauffeur.driver,6*60)
    assert.ok(!a.sit&&!s.chauffeur.door&&s.ride&&s.rear&&g.safe(a))
    rest(s,36)
  }
  assert.equal(events(s,'driver.cancel').length,2)
  assert.equal(events(s,'driver.enter').length,0)
  assert.equal(s.car.x,site.car[0])
  clean(s)
})

test('Requesting a stop while cruising pulls toward the shoulder and returns the driver to walking',()=>{
  const s=rear(),a=invite(s),c=s.car
  until(s,()=>c.speed>8.2,620)
  const before={x:c.x,z:c.z},speed=c.speed
  press(s,'invite')
  until(s,()=>!s.chauffeur.driver,12*60)
  const coast=dist(c,before),offset=Math.abs(c.z-before.z)
  assert.ok(s.rear&&s.ride&&c.speed===0&&coast>6&&coast<16&&offset>.47)
  assert.ok(events(s,'driver.stop').length===1&&events(s,'driver.leave').length===1)
  const atDoor=a.point()
  until(s,()=>dist(a,atDoor)>1.5,6*60)
  assert.ok(dist(a,atDoor)>1.5)
  press(s,'use')
  until(s,()=>!s.onBoard,8*60)
  assert.ok(!s.onBoard&&!s.rear&&s.p.grounded&&g.safe(s.p))
  clean(s)
  console.info('shoulder',JSON.stringify({speedMps:round(speed),coastM:round(coast),lateralM:round(offset)}))
})

test('The driver brakes for a newly blocked lane and resumes after it opens',()=>{
  const s=rear(),a=invite(s),c=s.car
  until(s,()=>c.x<752,740)
  const x=c.x-15,cruise=c.speed
  assert.ok(cruise>7.9)
  const van=g.world.createCollider(R.ColliderDesc.cuboid(2.25,.7,.95).setTranslation(x,c.y+.7,c.z))
  s.refresh()
  try{
    until(s,()=>c.brake&&c.speed<.04,160)
    const margin=c.x-x-spec.length/2-2.25
    assert.ok(margin>.4&&margin<2&&events(s,'driver.yield').length>0)
    rest(s,48)
    assert.ok(s.chauffeur.driver===a&&s.ride&&c.speed===0)
    console.info('blocked lane',JSON.stringify({cruiseMps:round(cruise),marginM:round(margin)}))
  }finally{g.world.removeCollider(van,false);s.refresh()}
  until(s,()=>c.x<x-3,230)
  assert.ok(s.chauffeur.driver===a&&c.speed>6)
  clean(s)
})

test('A passenger leaving early cancels the route, stops the car and releases the driver',()=>{
  const s=rear(),a=invite(s),c=s.car
  until(s,()=>c.speed>7.7,630)
  press(s,'use')
  assert.ok(s.trip&&c.brake)
  until(s,()=>!s.chauffeur.driver&&!s.onBoard,12*60)
  rest(s,90)
  assert.ok(s.p.grounded&&!s.rear&&g.safe(s.p)&&c.speed===0&&a.sit===0&&g.safe(a))
  for(const event of ['rear.leave','driver.park','driver.leave'])assert.equal(events(s,event).length,1)
  clean(s)
})

test('A blocked landing reverses the driver’s exit until the door is clear',()=>{
  const s=rear(),a=invite(s)
  until(s,()=>s.car.speed>8,640)
  press(s,'invite')
  until(s,()=>s.chauffeur.phase==='leave'&&s.chauffeur.door>.45,300)
  const q=s.exit(1)!
  const obstacle=g.world.createCollider(R.ColliderDesc.cuboid(.24,.86,.24).setTranslation(q.x,q.y+.86,q.z))
  s.refresh()
  try{
    until(s,()=>s.chauffeur.phase==='seated'&&s.chauffeur.door===0,6*60)
    rest(s,80)
    assert.equal(s.chauffeur.driver,a)
    assert.ok(a.sit===1&&s.chauffeur.phase==='seated'&&s.chauffeur.door===0)
    assert.equal(events(s,'driver.leave').length,0)
    assert.equal(events(s,'driver.enter').length,1)
  }finally{g.world.removeCollider(obstacle,false);s.refresh()}
  until(s,()=>!s.chauffeur.driver,8*60)
  assert.equal(events(s,'driver.leave').length,1)
  assert.ok(g.safe(a)&&dist(a,q)<.32)
  clean(s)
})
