// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import type {Vec} from '../src/content/schema'
import {HZ} from '../src/kernel/protocol'
import {planReturn,type StrokeIntent} from '../src/online/shuttleStroke'
import {court} from '../src/online/venues'
import {advance,corkRadius,netHeight,predict} from '../src/systems/badmintonFlight'

const [X,Y,Z]=court
type Setup=Partial<StrokeIntent>&{h?:number;d?:number;z?:number;reach?:number;side?:1|-1}

// Use the match integrator and actual crossing/landing, not the requested
// target. Mirroring a shot includes its lateral direction on the far side.
function trace({h=2.2,d=4,z=0,reach=.56,side=1,shot='smash',power=.5,aim=0,deep=0,fast=false}:Setup){
  const p:Vec=[X+d*side,Y+h,Z+z*side],feet:Vec=[p[0]+reach*side,Y,p[2]]
  const {velocity,label}=planReturn(p,feet,{shot,power,aim:aim*side,deep,fast},true)
  const state={p,v:velocity},initial=velocity[1],speed=Math.hypot(...velocity)
  const forecast=predict(state,court)
  let peak=h,gap=-Infinity,crossed=false
  for(let n=1;n<=450;n++){
    const [x,y,z]=p
    const event=advance(state,court,crossed)
    peak=Math.max(peak,p[1]-Y)
    if(event==='crossed'){
      crossed=true
      const t=(X-x)/(p[0]-x),offset=z+(p[2]-z)*t-Z
      gap=y+(p[1]-y)*t-Y-netHeight(offset)-corkRadius
    }
    if(event==='landed'||event==='net'){
      assert.deepEqual(p,forecast.landing)
      assert.equal(event==='net',forecast.hitsNet)
      return {label,gap,peak,initial,speed,depth:side*(X-p[0]),lane:side*(p[2]-Z),time:n/HZ,event}
    }
  }
  assert.fail('shuttle must land or hit the tape')
}

test('room / 630 K trajectories clear the sagging tape on both sides of the old 2.08 m cutoff',()=>{
  for(const h of [1.5,1.75,1.95,2,2.05,2.08,2.2,2.4,2.6,2.72]){
    for(const d of [.75,1.5,2.5,3.5,4.5,5.5,6.5]){
      for(const z of [-2.5,0,2.5])for(const aim of [-1,0,1]){
        const r=trace({d,h,z,aim})
        assert.ok(r.gap>0&&r.event==='landed'&&r.depth>2&&r.depth<5.2&&r.speed<=56,
          JSON.stringify({h,d,z,aim,...r}))
        assert.ok(Math.abs(r.lane-2.6*aim)<.15)
      }
    }
  }
})

test('room / high kills beat flat drives, late blocks fall short and a close low K can still net',()=>{
  const kill=trace({d:1,h:2.55}),rear=trace({d:5,h:2.55})
  const drive=trace({d:5,h:1.55}),block=trace({d:5,h:.8})
  assert.deepEqual([kill.label,rear.label,drive.label,block.label],['扣杀','扣杀','平抽','挡网'])
  assert.ok(kill.initial<rear.initial&&rear.initial<0&&drive.initial>0)
  assert.ok(kill.time<.4&&kill.time<rear.time&&rear.time<drive.time&&drive.time<block.time)
  assert.ok(rear.depth>3.5&&block.depth<2.3)
  assert.equal(trace({d:.75,h:.8}).event,'net')
  assert.equal(trace({d:.75,h:.8,shot:'clear',power:.1}).event,'landed')
  assert.equal(trace({d:.5,h:.58,shot:'clear',power:.1}).event,'net')
  assert.ok(trace({d:.5,h:.58,shot:'clear',power:1}).depth>5)
  const scoop=trace({d:.4,h:.61,shot:'clear',power:.93})
  assert.ok(scoop.depth>4&&scoop.depth<5.5&&scoop.peak<6.8)
})

test('room / J trades time and height for depth from front, mid and back court without duplicating R',()=>{
  for(const h of [.65,1.5,2.4])for(const d of [1,3,6.5])for(const aim of [-1,0,1]){
    const r=[.1,.5,.8,1].map(power=>trace({shot:'clear',power,h,d,z:2.5,aim}))
    assert.deepEqual(r.map(f=>f.label),['小挑球','深挑','高远球','极限高远'])
    assert.ok(r.every(f=>f.event==='landed'&&f.depth<6.7&&f.peak<6.3))
    for(let i=1;i<r.length;i++){
      const a=r[i-1],b=r[i]
      assert.ok(b.depth>a.depth+.4&&b.peak>a.peak+.55&&b.time>a.time+.08,JSON.stringify({h,d,aim,a,b}))
    }
    if(h>=1.5){
      assert.ok(r[0].depth<2.8&&r[3].depth>6.15)
      assert.ok(trace({shot:'drop',h,d,z:2.5,aim}).depth<r[0].depth-.8)
    }
  }
})

test('room / retreat on full power and stretched sideline efforts can miss, and both halves mirror',()=>{
  const stroke:Setup={shot:'clear',power:1,h:1.7,d:4}
  assert.ok(trace({...stroke,deep:1}).depth>6.7)
  assert.ok(trace({...stroke,deep:-1}).depth<trace(stroke).depth)
  const late={...stroke,h:.7,reach:1.12,aim:1,fast:true}
  const wide=trace(late)
  assert.ok(wide.lane>3.05&&wide.depth<trace(stroke).depth-1)
  assert.ok(trace({...late,aim:.7}).lane<3.05)
  for(const shot of ['clear','smash','drop'] as const){
    const setup={shot,aim:-.73,z:1.6,h:2.3,d:4.8}
    const a=trace(setup),b=trace({...setup,side:-1})
    for(const k of ['gap','peak','depth','lane','time'] as const)assert.ok(Math.abs(a[k]-b[k])<1e-8)
  }
})
