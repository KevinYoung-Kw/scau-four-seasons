// SPDX-License-Identifier: MIT
import test from 'node:test'
import {strict as assert} from 'node:assert'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import type {Entity,Pack,Vec} from '../src/content/schema'
import {vadd,dist} from '../src/kernel/math'
import {ready} from '../src/kernel/physics'
import {DT,G,HZ,rest} from '../src/kernel/protocol'
import {World} from '../src/kernel/world'
import {cornerSteer} from '../src/systems/cabin'
import {controls,toVehicle,vehicleBody,vehicleFoot} from '../src/systems/riding'
import {handwheel,rackLock,steerCabin,steeringDemand} from '../src/systems/steering'
import {designs} from '../scripts/qa/vehicle-designs'

await ready()
const cars=designs(compile(loadSources('campus'),'campus').entities).filter(e=>e.ride?.cabin)
assert(cars.length)
const restRig=()=>({speed:0,roll:0,pitch:0,yaw:0,steer:0,steerRate:0,
  wheelTravel:0,frontTravel:0,odometer:0,lastBell:0,support:0,side:1})
const box=(id:string,p:Vec,size:Vec):Entity=>({id,name:id,p,body:{mode:'fixed',shape:'box',size}})

for(const source of cars){
  const s=source.ride!,L=s.wheelbase,T=s.cabin!.trike?0:s.cabin!.track
  test(source.id+' / lock geometry, progressive cornering force, dry and wet and a legacy end stop',()=>{
    const lock=rackLock(s),r=L/Math.tan(lock)
    // Keep the stock rack and wrist excursion checks on every design.
    // A separately authored stop can only reduce the physical travel.
    const limit=s.cabin!.steeringLimit
    const stock=limit===undefined?lock:rackLock({...s,cabin:{...s.cabin!,steeringLimit:undefined}})
    assert(stock>.59&&stock<=.618)
    assert.equal(lock,Math.min(stock,limit??stock))
    assert(cornerSteer(s,lock,0)<=.725000001)
    assert(Math.abs(L/Math.tan(cornerSteer(s,lock,1))-(r+T/2))<1e-7)
    assert(Math.abs(steeringDemand(s,1,0)-lock)<1e-7)
    assert(Math.abs(steeringDemand(s,-1,-3)+steeringDemand(s,1,3))<1e-7)
    // The visible short-throw wheel never wraps, even across the old
    // handoff boundary. The rack is still tested at its own end stops.
    assert.equal(handwheel(s,0),0)
    const radius=dist(s.grip,s.steeringPivot!),stroke=handwheel(s,stock)*radius
    if(s.cabin!.trike)assert.equal(handwheel(s,lock),lock)
    else assert(stroke>.095&&stroke<=.11&&handwheel(s,stock)<=Math.PI/4)
    if(lock<stock)assert(handwheel(s,lock)>0&&handwheel(s,lock)*radius<stroke)
    for(let i=1;i<=180;i++){
      const d=i*lock/180,angle=handwheel(s,d)
      assert(angle>handwheel(s,(i-1)*lock/180))
      assert.equal(handwheel(s,-d),-angle)
    }
    const initial={steer:.62,steerRate:15}
    const corrected=steerCabin(s,initial,1,0)
    assert(corrected.steer<=.62&&corrected.steer>.61&&corrected.steerRate<=0)
    for(const wet of [0,.55,1]){
      let prev=lock,force=0
      for(let u=.05;u<s.maxSpeed;u+=.05){
        const d=steeringDemand(s,1,u,wet),a=u*u*Math.tan(d)/L
        assert(d<=prev&&d>0&&a>=force-1e-9&&a<=(1.18+1e-8)*G*(1-.26*wet))
        assert(Math.abs(Math.tan(steeringDemand(s,.5,u,wet))-.5*Math.tan(d))<1e-7)
        prev=d;force=a
      }
      const v=restRig()
      let lastRate=0
      for(let i=0;i<10*HZ;i++){
        const motion={...rest(),forward:1}
        const straight=controls(v,s,motion,wet),q=controls(v,s,{...motion,right:-1},wet)
        assert.equal(q.speed,straight.speed,'steering must not cut throttle')
        assert(Math.abs(handwheel(s,q.steer)-handwheel(s,v.steer))<=6*DT+.00001)
        assert(q.lateral<1.23*G*(1-.26*wet))
        assert(q.change>=0&&Math.abs(q.change/DT-lastRate)<.25)
        lastRate=q.change/DT
        Object.assign(v,q)
      }
      assert(lastRate>.21)
    }
    assert(steeringDemand(s,1,10,1)<steeringDemand(s,1,10))
    for(const sign of [1,-1]){
      for(const speed of [0,5,10,s.maxSpeed]){
        let v=restRig()
        const demand=Math.abs(steeringDemand(s,sign,speed))
        for(let tick=0;tick<33;tick++)Object.assign(v,steerCabin(s,v,sign,speed))
        assert(sign*v.steer>=.9*demand)
        for(let tick=0;tick<33;tick++)Object.assign(v,steerCabin(s,v,0,speed))
        assert(Math.abs(v.steer)<.10*demand)
        for(let tick=0;tick<HZ;tick++)Object.assign(v,steerCabin(s,v,-sign,speed))
        assert(-sign*v.steer>=.99*demand)
      }
    }
    const air={...restRig(),axles:{air:3,front:-3,rear:-3},speed:6}
    const q=controls(air,s,{...rest(),right:1,forward:1})
    assert(q.steer<0&&q.change===0&&q.speed===6)
  })

  test(source.id+' / four fixed posts, alternating clearance, mid-corner save and continued ordinary input',()=>{
    const car=structuredClone(source),start:Vec=[2.3,.003,0]
    delete car.view;delete car.tags;delete car.ride!.access;delete car.ride!.parkPitch
    car.id='lane.car';car.ride!.parking=['lane.bay'];car.ride!.noRide=[];car.yaw=0
    car.p=vehicleBody(start,s,0,0)
    const at=vadd(start,s.cabin!.entry.find(q=>q[0]<0)!)
    at[1]=.016
    // One sinusoidal input of fixed amplitude, not a controller that
    // steers towards the next gate or corrects the position at a post.
    const count=4,speed=6,spacing=18,omega=Math.PI*speed/spacing
    const marks=Array.from({length:count},(_,i)=>-7.61+s.rearHub![2]-(i+1)*17.22)
    const data:Pack={schema:1,map:'test',id:'lane',title:'lane',spawn:'lane.start',entities:[
      {id:'lane.start',name:'start',p:at,anchor:{target:[start[0],1.25,0]}},
      {id:'lane.bay',name:'bay',p:start,anchor:{target:[0,0,-3]}},car,
      box('lane.floor',[0,-.25,-40],[100,.5,160]),
      ...marks.map((z,i)=>box('lane.post-'+i,[0,.6,z],[.33,1.2,.33]))
    ]}
    const w=new World(compile([{file:'lane.json',data}],'test'))
    try{
      w.advance(12);w.run({type:'use'});w.advance(w.actor.transition!.duration+3)
      assert.equal(w.actor.riding,car.id)
      const input=omega*.401*L/speed/Math.tan(steeringDemand(s,1,speed))
      const get=()=>w.state.vehicles[car.id]
      let age=0,passed=0
      const drive=(a:number)=>{
        const left=a>=0&&a<count*spacing*HZ/speed?input*Math.cos(omega*(a+.5)*DT):0
        w.request({...rest(),type:'move',forward:speed/s.maxSpeed,right:-left},'player')
        const ev=w.step()
        assert(!ev.some(e=>['actor.blocked','vehicle.impact','vehicle.scraped','command.rejected'].includes(e.type)))
      }
      for(let tick=0;tick<20*HZ;tick++){
        drive(get().speed<speed-.001?-1:age++)
        if(age===80){
          const mid=w.save()
          for(let j=age;j<age+26;j++)drive(j)
          const expected=structuredClone(get())
          w.load(mid)
          for(let j=age;j<age+26;j++)drive(j)
          assert.deepEqual(get(),expected)
          age+=26
        }
        const v=get(),foot=vehicleFoot(w.position(car.id),s,v.yaw,v.pitch,v.roll)
        const p=vadd(foot,toVehicle(s.rearHub!,v.yaw,v.pitch,v.roll))
        if(p[2]<marks[passed]){
          assert(p[0]*(passed%2?1:-1)>1.75)
          assert(Math.abs(v.yaw)<.10)
          passed++
        }
        if(p[2]<-82)break
      }
      assert.equal(passed,count)
      assert(get().odometer>83)
    }finally{w.dispose()}
  })
}
