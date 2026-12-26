// SPDX-License-Identifier: MIT
// From engine/: node --import tsx --test next/tests/driving.test.ts
// Requires the built apron / Eastlab boxes and next/tools/car.mjs export. Unit tracks replace only the
// terrain and its surface tag. All cases drive the production Rapier queries,
// 60 Hz input and both force substeps. The last case loads the actual campus.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { Mesh, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { bindCar } from '../src/carview'
import test, { after } from 'node:test'
import { fixture } from './fixture'
import { Motor, spec, step } from '../src/drive'
import { tune } from '../src/tyres'
import { Ground, type Box } from '../src/ground'
import { additions, h, site } from '../src/court'

const campus=await fixture(additions)
after(()=>campus.world.free())
const pad:Box=['road',0,-.1,0,120,.2,180,0]
const nums=(values: number[])=>values.map(n=>+n.toFixed(4))
type Surface='paved'|'grass'|'water'
function track(kind:Surface,boxes:Box[],fn:(g:Ground)=>void) {
  const ground=new Ground(campus.data,boxes,[])
  try {
    ground.kind=()=>kind
    ground.world.step()
    fn(ground)
  } finally { ground.world.free() }
}

test('Dampers respond to normal motion at each contact, not progress along a grade',t=>{
  const samples:number[]=[]
  for(const angle of [-.152,.152]){
    const slope=Math.tan(angle)
    const ramp:Box=['incline',0,-.1/Math.cos(angle),0,25,.2,44,[-angle,0,0]]
    track('paved',[ramp],g=>{
      for(const yaw of [0,.61,Math.PI,Math.PI*1.5]){
        const c=new Motor(0,spec.radius*(1/Math.cos(angle)-1),0,yaw)
        c.speed=8
        c.side=.64
        c.roll=-Math.sin(yaw)*slope
        c.pitch=-Math.cos(yaw)*slope
        c.vy=slope*(Math.cos(yaw)*c.speed-Math.sin(yaw)*c.side)
        const {kg}=tune
        for(const wheel of c.axles.patches)wheel.cast(g,c)
        const before=c.vy,height=c.y
        c.axles.solve(c,0,false,0,true,step/2)
        samples.push(c.vy-before)
        for(const wheel of c.axles.patches){
          assert(wheel.contact)
          assert(Math.abs(wheel.load/(kg*9.81*.25)-1)<.025,JSON.stringify({angle,yaw,load:wheel.load}))
        }
        assert(Math.abs(before-c.vy)<.002)
        // A real bump must still unload/reload the suspension.
        c.axles.rollRate=c.axles.pitchRate=0
        c.y=height;c.vy=before+.23
        c.axles.solve(c,0,false,0,true,step/2)
        assert(c.axles.patches.every(p=>p.load<kg*9.81*.208),JSON.stringify(c.axles.patches.map(p=>p.load)))
      }
    })
  }
  t.diagnostic('change in vertical speed on steady grades (m/s) '+nums(samples))
})

class Run {
  peakImpact=0
  peakPitch=0
  peakRoll=0
  supportError=0
  compressed=0
  drooped=0
  airborne=0
  partial=0
  peakTravel=[0,0,0,0]
  ticks=0
  constructor(readonly g:Ground,readonly car=new Motor(0,0,0,0)){}
  frame(gas=0,steer=0,brake=false,occupied=true){
    const c=this.car,x=c.x,z=c.z,v=c.speed
    c.drive(this.g,gas,steer,brake,occupied)
    this.ticks++
    assert(Number.isFinite(c.x+c.y+c.z+c.roll+c.pitch+c.yaw+c.speed+c.vy+c.side+c.omega+c.spin))
    assert(Math.hypot(c.x-x,c.z-z)<(Math.hypot(v,c.side)+1)*step,'no position warp')
    this.peakImpact=Math.max(this.peakImpact,c.impact)
    this.peakPitch=Math.max(this.peakPitch,Math.abs(c.pitch))
    this.peakRoll=Math.max(this.peakRoll,Math.abs(c.roll))
    if(c.grounded===0)this.airborne++
    else if(c.grounded<4)this.partial++
    for(const [i,w] of c.axles.patches.entries()){
      assert(Math.abs(w.angle)<=spec.lock+1e-6)
      assert(Number.isFinite(w.load+w.rotation+w.travel+w.slip))
      assert(w.load>=0 && w.travel>=-spec.droop-1e-6 && w.travel<=spec.bump+1e-6)
      this.peakTravel[i]=Math.max(this.peakTravel[i],w.travel)
      this.compressed=Math.max(this.compressed,w.travel)
      this.drooped=Math.min(this.drooped,w.travel)
      if(w.contact) {
        const bottom=c.y+w.x*c.roll-w.z*c.pitch+c.wheels[i]
        this.supportError=Math.max(this.supportError,Math.abs(w.bottom-bottom))
      }
    }
    return c
  }
  hold(n:number,gas=0,steer=0,brake=false,occupied=true){
    for(let i=0;i<n;i++)this.frame(gas,steer,brake,occupied)
  }
}

test('从静止起步、36 km/h 刹停与松手后回稳，铺装和草地的响应不同',t=>{
  const runs=[] as {surface:Surface,accelSpeed:number,stopDistance:number,seconds:number}[]
  for(const surface of ['paved','grass'] as const)track(surface,[pad],g=>{
    const launch=new Run(g)
    launch.hold(90,1)
    assert(launch.car.speed>4 && launch.car.z>3 && launch.car.pitch<0)
    assert.equal(launch.car.grounded,4)
    const stop=new Run(g)
    stop.car.speed=10
    while(stop.car.speed>.04&&stop.ticks<165){
      const old=stop.car.speed
      const c=stop.frame(0,0,true)
      assert(c.speed>=0 && c.speed<=old+.0001 && c.brake)
    }
    const travel=stop.car.z
    assert(stop.car.speed<.04 && stop.peakPitch>.006 && travel>3 && travel<11)
    runs.push({surface,accelSpeed:launch.car.speed,stopDistance:travel,seconds:stop.ticks*step})
    stop.hold(120,0,0,true)
    assert(Math.abs(stop.car.z-travel)<.01 && Math.abs(stop.car.pitch)<.005)
  })
  const [road,grass]=runs
  assert(road.accelSpeed>grass.accelSpeed*1.2)
  assert(grass.stopDistance>road.stopDistance*1.3 && grass.seconds>road.seconds)
  t.diagnostic('铺装 / 草地，1.5 秒车速 m/s、刹停距离 m、用时 s '+JSON.stringify(runs.map(r=>nums([r.accelSpeed,r.stopDistance,r.seconds]))))
})

test('左右满舵从转向节到车身有响应时间，内轮角更大，松手回中',t=>{
  track('paved',[pad],g=>{
    const arc=[]
    for(const sign of [-1,1]){
      const r=new Run(g), c=r.car
      c.speed=6
      r.hold(5,0,sign)
      const [l,rhs,bl,br]=c.axles.patches
      assert(sign*c.steer>.24 && sign*c.omega>.1 && sign*c.yaw>0)
      assert(sign*(Math.abs(l.angle)-Math.abs(rhs.angle))>0)
      assert(bl.angle===0 && br.angle===0)
      r.hold(35,0,sign)
      assert(sign*c.yaw>.28 && sign*c.x>.65 && sign*c.roll>.01)
      assert(sign*(rhs.rotation-l.rotation)>0 && sign*(br.rotation-bl.rotation)>0)
      const yaw=c.yaw
      r.hold(7)
      assert(Math.abs(c.steer)<.01 && sign*c.omega>.04 && sign*(c.yaw-yaw)>0)
      r.hold(45)
      assert(Math.abs(c.omega)<.02 && Math.abs(c.roll)<.02)
      arc.push(c.yaw)
    }
    assert(Math.abs(arc[0]+arc[1])<.045)
    t.diagnostic('回正后航向 rad '+nums(arc))
  })
})

test('撞墙不穿透，倒挡可脱困，行进中按反向先制动',()=>{
  track('paved',[pad,['wall',0,1,8,50,2,.1,0]],g=>{
    const r=new Run(g), c=r.car
    c.speed=8
    r.hold(90)
    assert(r.peakImpact>5 && Math.abs(c.speed)<.05 && c.z>5 && c.z<5.6)
    r.hold(90,-1)
    assert(c.speed< -3 && c.z<3)
    const change=new Run(g)
    change.car.speed=8
    change.hold(18,-1)
    assert(change.car.brake && change.car.speed>0 && change.car.speed<6)
    change.hold(120,-1)
    assert(change.car.speed< -3 && !change.car.brake && change.car.z<0)
  })
})

test('行驶中离座保留惯性，无人驾驶时减速停稳',t=>{
  track('paved',[pad],g=>{
    const r=new Run(g), c=r.car
    c.speed=8
    r.frame(0,0,false,false)
    assert(c.speed>7.4 && c.speed<8 && c.z>0)
    r.hold(30,0,0,false,false)
    assert(c.speed>2 && c.speed<7 && c.z>2)
    r.hold(146,0,0,false,false)
    assert(Math.abs(c.speed)<.025 && c.z>4 && c.z<13)
    const z=c.z
    r.hold(60,0,0,false,false)
    assert(Math.abs(c.z-z)<.01 && !r.peakImpact)
    t.diagnostic('8 m/s 离车后滑行 m '+z.toFixed(3))
  })
})

test('斜向 76 mm 路坎先后压缩四轮，驶离后回弹，108 mm 台阶不锁车',t=>{
  for(const [name,obstacle,v] of [
    ['斜坎',['bump',0,.038,6,10,.076,.19,.28],5],
    ['台阶',['step',0,.054,10,90,.108,10,0],4]
  ] as const)track('paved',[pad,[...obstacle]],g=>{
    const r=new Run(g), c=r.car
    c.speed=v
    const touched=[0,0,0,0]
    for(let i=1;i<=180;i++){
      r.frame()
      for(let j=0;j<4;j++)if(!touched[j] && c.contact[j]>.035)touched[j]=i
    }
    assert(touched.every(n=>n>0) && Math.max(...touched.slice(0,2))<Math.min(...touched.slice(2)))
    assert(r.peakTravel.every(v=>v>.018))
    if(name==='斜坎')assert(touched[0]!==touched[1] && r.peakRoll>.005 && Math.abs(c.y)<.015)
    else assert(Math.abs(c.y-.108)<.012)
    assert(c.z>8.2 && c.speed>1 && c.grounded===4 && r.peakImpact<.05)
    assert(Math.abs(c.pitch)<.01 && Math.abs(c.roll)<.01)
    assert(r.supportError<.00001,'contact error '+r.supportError)
    t.diagnostic(name+'首次触坎帧 '+touched+'，峰值压缩与最大轮底支撑误差 m '+nums([r.compressed,r.supportError]))
  })
})

test('单侧悬出时支撑轮保留负载，整车离地时无牵引，落回实地并恢复驾驶',t=>{
  track('paved',[['ledge',0,-.1,0,1.5,.2,180,0]],g=>{
    const r=new Run(g,new Motor(.66,0,0,0))
    r.hold(90)
    assert(r.partial>70 && r.car.grounded===2 && r.car.roll<-.1)
    assert(r.car.y>-.20 && r.car.y<-.07)
    for(const p of r.car.axles.patches){
      if(p.x>0)assert(!p.contact && p.load===0 && p.travel===-spec.droop)
      else assert(p.contact && p.load>0)
    }
  })
  track('paved',[pad],g=>{
    const r=new Run(g,new Motor(0,1.8,0,0)), c=r.car
    r.hold(18,1,1)
    assert(c.grounded===0 && c.speed===0 && c.omega===0)
    assert(c.y<1.46 && c.vy< -2 && c.wheels.every(v=>v===-spec.droop))
    r.hold(150)
    assert(r.airborne>25 && r.airborne<42 && Number(c.grounded)===4)
    assert(Math.abs(c.y)<.018 && Math.abs(c.vy)<.08 && r.compressed>.025)
    t.diagnostic('1.8 m 释放，腾空帧 '+r.airborne+'，压缩峰值 m '+r.compressed.toFixed(4))
    r.hold(60,1)
    assert(c.z>2 && c.speed>4)
  })
})

test('车辆从 38 cm 平台边缘驶出，前后轴依次落到下一层',()=>{
  track('paved',[pad,['deck',0,.19,-6,90,.38,20,0]],g=>{
    const r=new Run(g,new Motor(0,.38,0,0)), c=r.car
    c.speed=6
    let front=false,rear=false
    for(let i=0;i<180;i++){
      r.frame()
      const [l,rgt,bl,br]=c.axles.patches
      if(!l.contact&&!rgt.contact&&bl.contact&&br.contact)front=true
      if(front&&l.contact&&rgt.contact&&!bl.contact&&!br.contact)rear=true
    }
    assert(front && rear && r.partial>=10)
    assert(c.z>12 && c.grounded===4 && c.speed>2 && Math.abs(c.y)<.02)
    assert(r.peakPitch>.05 && r.peakPitch<.22 && r.peakImpact<.05)
  })
})

// Independent geometry readback. Use the same vehicle pose order as main.ts,
// then inspect the exported tyre vertices against the deck and both curb boxes.
// Nearest vertex is a conservative estimate of the nearest mesh surface.
async function tyreProbe() {
  const bytes=readFileSync('local/v15/rebind/car.glb')
  const {scene}=await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer,'')
  const {root,update}=bindCar(scene)
  const tyres=['FL','FR','RL','RR'].map(id=>{
    const m=root.getObjectByName('Tyre'+id)
    assert(m instanceof Mesh)
    return m
  })
  const curbs=additions.filter(box=>box[0].startsWith('threshold'))
  assert.equal(curbs.length,2)
  const v=new Vector3()
  return (c:Motor,clearances:number[])=>{
    root.position.set(c.x,c.y,c.z)
    root.rotation.set(c.pitch,c.yaw,c.roll,'YXZ')
    update({...c,side:1,first:false})
    root.updateMatrixWorld(true)
    for(const [j,tyre] of tyres.entries()){
      const w=c.axles.patches[j], q=c.at(w.x,0,w.z)
      const terrain=campus.floor(q.x,q.z,h+.22,.7)
      // Check the measured apron elevation away from the two raised strips.
      if(curbs.every(b=>Math.abs(q.x-b[1])>b[4]*.5+.001))assert(Math.abs(terrain-h)<.0002)
      let nearest=Infinity
      const p=tyre.geometry.attributes.position
      for(let k=0;k<p.count;k++){
        v.fromBufferAttribute(p,k).applyMatrix4(tyre.matrixWorld)
        if(v.y>h+.16)continue
        let gap=v.y-h
        for(const [,x,y,z,width,height,depth] of curbs){
          const dx=Math.abs(v.x-x)-width*.5
          const dy=Math.abs(v.y-y)-height*.5
          const dz=Math.abs(v.z-z)-depth*.5
          const outside=Math.max(dx,dy,dz)
          const distance=outside>0?Math.hypot(Math.max(0,dx),Math.max(0,dy),Math.max(0,dz)):outside
          gap=Math.min(gap,distance)
        }
        nearest=Math.min(nearest,gap)
      }
      assert(Number.isFinite(nearest))
      clearances.push(nearest)
    }
  }
}

test('东实南院实地双向穿过服务站，前后轴分别越过两条门槛',async t=>{
  const measure=await tyreProbe()
  const [bayX,bayZ]=site.depot
  for(const sign of [-1,1]){
    const [x,z,yaw]=sign===-1?site.car:[bayX-11,bayZ,Math.PI/2]
    const r=new Run(campus,new Motor(x,h,z,yaw)), c=r.car
    const crossings=[new Set<number>(),new Set<number>()]
    const clearances:number[]=[]
    let underRoof=0
    for(let i=0;i<420 && sign*(c.x-bayX)<10;i++){
      if(i%10===0)campus.focus([c])
      r.frame(c.speed<14?1:0)
      measure(c,clearances)
      if(Math.abs(c.x-bayX)<2){
        const y=campus.floor(c.x,c.z,h+3.9,1)
        assert(y>h+3.2 && y<h+3.7)
        underRoof++
      }
      for(const [j,w] of c.axles.patches.entries()){
        const p=c.at(w.x,0,w.z)
        if(w.contact && w.bottom>h+.033 && Math.abs(Math.abs(p.x-bayX)-4.78)<.45)
          crossings[Number(p.x>bayX)].add(j)
      }
    }
    assert(underRoof>8 && sign*(c.x-bayX)>=10 && Math.abs(c.z-bayZ)<.16)
    assert(crossings.every(s=>s.size===4),'all tyres must roll over both thresholds')
    assert(c.grounded===4 && !r.airborne && !r.partial && r.peakImpact<.05 && r.supportError<.00001)
    const absolute=clearances.map(Math.abs).sort((a,b)=>a-b)
    const p95=absolute[Math.floor(absolute.length*.95)]
    const min=Math.min(...clearances), max=Math.max(...clearances)
    assert.equal(clearances.length,r.ticks*4)
    assert(p95<.001 && min>-.003 && max<.015)
    t.diagnostic('实际 GLB 轮底顶点采样 '+clearances.length+'，绝对距离 P95 / 最小 / 最大 mm '+nums([p95*1000,min*1000,max*1000]))
    t.diagnostic((sign===-1?'西行':'东行')+' 距离 m / 时间 s / 终点 x / 峰值压缩及最大轮底支撑误差 m '+nums([Math.abs(c.x-x),r.ticks*step,c.x,r.compressed,r.supportError]))
  }
})
