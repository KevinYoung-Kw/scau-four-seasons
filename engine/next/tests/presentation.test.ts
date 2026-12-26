// SPDX-License-Identifier: MIT
// node --import tsx --test next/tests/presentation.test.ts
import assert from 'node:assert/strict'
import test,{after} from 'node:test'
import {HZ} from '../../src/kernel/protocol'
import {Game} from '../src/sim'
import {delta} from '../src/ground'
import {pace} from '../src/locomotion'
import {MotionClock,MotionPresentation,motionHz} from '../src/presentation'
import {inBasket} from '../src/fleet/helmet'
import {fixture} from './fixture'
const g=await fixture()
after(()=>g.world.free())
const near=(n:number,ref:number)=>assert(Math.abs(n-ref)<2e-8,n+' vs '+ref)
function runner(){
 const s=new Game(g,undefined,undefined,false)
 const time=new MotionClock(),rig=new MotionPresentation()
 const pose=(tick:number)=>{
   s.tick=tick;s.time=tick/motionHz
   s.p.x=tick*.08;s.p.yaw=delta(3.12+tick*.056)
   s.p.stride.phase=(.98+tick*.033)%1;s.p.stride.feet[0].x=tick*.12
   s.car.x=tick*.21;s.car.yaw=delta(-3.11-tick*.046)
   s.car.wheels[2]=tick*.003
   s.car.axles.patches[2].rotation=tick*.51
 }
 pose(0)
 const advance=()=>time.advance(()=>{rig.remember(s);pose(s.tick+1)})
 const read=(frac:number)=>rig.at(s,time.phase(frac))
 return {s,rig,time,advance,read}
}
test('The visible player, tyre, yaw and gait advance together on fixed, fast and uneven displays',()=>{
 for(const hz of [24,30,50,60,75,90,120,144,165,240,0]){
   const {s,advance,read}=runner()
   let world=0,seconds=0,frame=0
   while(seconds<3){
     seconds+=hz?1/hz:[.016,.016,.008,.032,.054,.007,.021][frame++%7]
     while(world<Math.floor(seconds*HZ)){advance();world++}
     const current=s.tick,shown=read(seconds*HZ-world)
     const tick=Math.max(0,seconds*motionHz-1)
     near(shown.time,tick/motionHz)
     near(shown.p.x,tick*.08);near(shown.car.x,tick*.21)
     near(shown.car.wheels[2],tick*.003)
     near(shown.car.axles.patches[2].rotation,tick*.51)
     near(delta(shown.p.yaw-3.12-tick*.056),0)
     near(delta(shown.car.yaw+3.11+tick*.046),0)
     near(delta((shown.p.stride.phase-.98-tick*.033)*Math.PI*2),0)
     near(s.p.x,current*.08);near(s.p.stride.feet[0].x,current*.12)
     near(s.car.axles.patches[2].rotation,current*.51)
     near(s.tick,Math.floor(world*motionHz/HZ+.5))
   }
 }
})
test('The launch impulse and first touchdown frame never play a reversed crouch',()=>{
 const {s,rig}=runner()
 s.p.prepare=.99
 rig.remember(s)
 s.tick++;s.p.prepare=0;s.p.grounded=false;s.p.vy=5.48
 for(const f of [0,.01,.5,.96]){
   const p=rig.at(s,f).p
   near(p.prepare,0)
   near(p.vy,5.48+(1-f)*15.3/60)
 }
 s.p.vy=-5.31
 rig.remember(s)
 s.tick++;s.p.vy=0;s.p.grounded=true;s.p.landing=pace.land-1/60
 for(const f of [0,.01,.5,.96])near(rig.at(s,f).p.landing,pace.land-f/60)
 near(s.p.landing,pace.land-1/60)
})

test('Sampling is repeatable and resets on restart, a new car, a visit and paused motion',()=>{
 const {s,rig,advance,time,read}=runner()
 for(let n=0;n<7;n++)advance()
 inBasket.add(s.car)
 const a=read(.125),x=a.p.x
 assert(a!==s&&a.p!==s.p&&a.car!==s.car&&!inBasket.has(a.car))
 assert(a.p.stride.feet[0]!==s.p.stride.feet[0])
 const b=read(.86)
 assert(a===b&&b.p.x>x&&inBasket.has(b.car))
 near(read(.125).p.x,x)
 inBasket.delete(s.car)
 assert(!inBasket.has(read(.86).car))
 s.p.x+=100
 assert.equal(read(.2),s)
 advance();advance()
 rig.reset();time.reset()
 assert.equal(read(.87),s)
 near(time.phase(0),0)
 const other=runner().s
 assert.equal(rig.at(other,.4),other)
 rig.remember(s)
 s.select(other.car,other.doors)
 s.tick++
 assert.equal(read(.58),s)
})
