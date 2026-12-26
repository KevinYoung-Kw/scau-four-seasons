// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import {BinBalance} from '../src/view/vehicle/binBalance'
import {wave} from '../src/kernel/math'

const zero={back:0,side:0}
for(const hz of [30,60,90]){
  test('bin balance / acceleration, cruise, braking and rest at '+hz+' Hz',()=>{
    const b=new BinBalance()
    // World +X is forward at -π/2. Crossing a bump must not pitch the rider.
    function run(speed:number,accel:number,origin:number){
      let value=zero
      for(let i=1;i<=hz;i++){
        const t=i/hz
        value=b.sample('a',[origin+speed*t+accel*t*t/2,.6+.1*Math.sin(15*t),10],-Math.PI/2,1/hz)
        assert.equal(value.side,0)
        assert(Math.abs(value.back)<=1)
      }
      return value.back
    }
    assert(run(0,4.55,0)>.77)
    assert(Math.abs(run(4.55,0,2.275))<.001)
    assert(run(4.55,-4.55,6.825)<-.53)
    assert(Math.abs(run(0,0,9.1))<.001)
  })
  test('bin balance / turns across ±π swing outwards at '+hz+' Hz',()=>{
    for(const direction of [-1,1]){
      const b=new BinBalance()
      const omega=.72*direction,r=8/omega
      for(let i=0;i<=hz;i++){
        const yaw=Math.PI+omega*(i/hz-.5)
        const {side,back}=b.sample('a',[r*Math.cos(yaw),.6,-r*Math.sin(yaw)],wave(yaw),1/hz)
        if(i>=hz*.55){
          assert(Math.abs(back)<.01)
          assert(side*direction>.82&&side*direction<.87)
        }
      }
    }
  })
  test('bin balance / interpolated 12 Hz millimetre snapshots at '+hz+' Hz',()=>{
    const b=new BinBalance()
    const at=(k:number)=>Math.round((100+4.55*(k/12)**2/2)*1000)/1000
    for(let i=0;i<=hz;i++){
      const t=i*12/hz,k=Math.floor(t)
      const x=at(k)+(at(k+1)-at(k))*(t-k)
      const {back}=b.sample('a',[x,0,0],-Math.PI/2,1/hz)
      if(i>=hz*.5)assert(back>.74&&back<.85,'network sway '+back)
    }
  })
  test('bin balance / uneven render cadence does not cause repeated lurches at '+hz+' Hz',()=>{
    const b=new BinBalance()
    let t=0,noise=0
    for(let i=0;i<4*hz;i++){
      const dt=(1+.09*Math.sin(i*17))/hz
      t+=dt
      const z=Math.fround(473-8*Math.floor(t*90)/90)
      const {back}=b.sample('a',[0,1,z],0,dt)
      if(i>=hz)noise+=Math.abs(back)
    }
    assert(noise/(3*hz)<.09)
  })
}
test('bin balance / braking from 8 m/s visibly pitches forward and releases without overshoot',()=>{
  const b=new BinBalance()
  for(let i=0;i<=60;i++)b.sample('a',[0,0,-8*i/60],0,1/60)
  for(let i=1;i<=100;i++){
    const t=Math.min(i/60,1),z=-8-8*t+4*t*t
    const {back}=b.sample('a',[0,0,z],0,1/60)
    assert(back>=-1&&back<=.001)
    if(i===18)assert(back<-.73)
    if(i===60)assert(back<-.95)
    if(i===100)assert(back>-.001)
  }
})
test('bin balance / fixed-tick cruise, same-frame redraws, transfers and discontinuities',()=>{
  const b=new BinBalance()
  for(let i=0;i<120;i++){
    const z=Math.fround(473-8*Math.floor(i*1.5)/90)
    assert.deepEqual(b.sample('a',[0,1,z],0,1/60),zero)
  }
  for(let i=0;i<4;i++)b.sample('a',[0,1,457.178],0,1/60)
  const stop=b.sample('a',[0,1,457.178],0,1/60)
  assert(stop.back<0)
  assert.deepEqual(b.sample('a',[0,1,457.178],0,0),stop)
  assert.deepEqual(b.sample('b',[0,1,457.178],0,1/60),zero)
  assert.deepEqual(b.sample('b',[100,1,0],Math.PI,1/60),zero)
  assert.deepEqual(b.sample('b',[101,1,0],Math.PI,1),zero)
  b.reset()
  assert.deepEqual(b.sample('b',[0,1,0],0,0),zero)
})
