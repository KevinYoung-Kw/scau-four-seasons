// SPDX-License-Identifier: MIT
import {strict as assert} from 'node:assert'
import test from 'node:test'
import {Mind,type Seen,type Sense,type Intent} from '../src/mind'
const person=(id:number,x:number,z:number,yaw=0):Seen=>({
  id,x,y:2,z,yaw,vx:0,vz:0,wave:0,sit:0,carry:0
})
function read(me=person(7,0,0)):Sense{
  return {time:0,dt:.1,me,player:person(0,25,26),others:[],
    car:{x:40,z:40,yaw:0,speed:0,horn:false},
    ball:{x:-30,y:2.12,z:-30,vx:0,vz:0,held:false},
    seats:[],waypoints:[{x:0,z:10}],clear:()=>true}
}
function move(p:Seen,o:Intent){
  p.x+=o.vx*.1;p.z+=o.vz*.1
  p.vx=o.vx;p.vz=o.vz;p.yaw=o.yaw??p.yaw
}

test('A crossing NPC reacts to a forward or reversing driver, then resumes the original destination',()=>{
  for(const sign of [-1,1]){
    const m=new Mind(7),s=read()
    const first=m.think(s)
    assert.ok(first.vz>0)
    s.car={x:0,z:-sign*9,yaw:0,speed:sign*8,horn:false}
    s.time=.1
    const avoid=m.think(s)
    assert.equal(avoid.reason,'避让来车')
    assert.ok(Math.abs(avoid.vx)>2)
    move(s.me,avoid)
    s.car.z=sign*8
    s.time=.2
    assert.equal(m.think(s).reason,'等车经过')
    // The previous target is remembered even if future destinations change.
    s.waypoints=[{x:12,z:0}];s.time=1
    const resumed=m.think(s)
    assert.ok(resumed.vz>1&&Math.abs(resumed.vx)<.2)
  }
})

test('A wall, a different storey, or the player being behind an observer prevents a wave response',()=>{
  const s=read(person(1,0,0))
  s.player=person(0,0,3,Math.PI)
  s.player.wave=.5
  s.clear=()=>false
  assert.equal(new Mind(1).think(s).act,undefined)
  s.clear=()=>true;s.player.y=6
  assert.equal(new Mind(1).think(s).act,undefined)
  s.player.y=2;s.player.z=-3
  assert.equal(new Mind(1).think(s).act,undefined)
  s.player.z=3
  const m=new Mind(1)
  assert.equal(m.think(s).act,'wave')
  s.time=.1
  assert.equal(m.think(s).act,undefined)
  s.car={x:.2,z:-4,yaw:0,horn:false,speed:5}
  assert.equal(m.think(s).reason,'避让来车')
})

test('A free seat can disappear during an approach, and a seated person gets up after resting',()=>{
  const m=new Mind(3),s=read(person(3,0,2))
  s.seats=[{x:0,z:0,yaw:0,id:42,free:true}]
  assert.equal(m.think(s).reason,'去长凳')
  s.seats[0].free=false;s.time=.1
  assert.equal(m.think(s).reason,'座位已占用')
  s.me.z=.68;s.seats[0].free=true;s.time=3
  const sit=m.think(s)
  assert.equal(sit.act,'sit');assert.equal(sit.seat,42)
  s.time=3.1
  assert.equal(m.think(s).act,undefined)
  s.me.sit=.3;s.seats[0].free=false;s.time=3.2
  assert.equal(m.think(s).reason,'休息')
  s.me.sit=1;s.time=15
  assert.equal(m.think(s).act,'stand')
  s.me.sit=0;s.time=16
  assert.ok(m.think(s).vz>0)
})

test('A return pass needs a free, visible ball, reachable by the right foot and a clear recipient',()=>{
  const s=read(person(1,.09,0))
  s.player=person(0,0,4,Math.PI)
  s.ball={x:0,y:2.12,z:.49,vx:0,vz:0,held:true}
  assert.notEqual(new Mind(1).think(s).act,'kick')
  s.ball.held=false;s.clear=(a,b)=>b.z<.4
  assert.notEqual(new Mind(1).think(s).act,'kick')
  s.clear=(a,b)=>b.z<2
  assert.notEqual(new Mind(1).think(s).act,'kick')
  s.clear=()=>true;s.me.yaw=1.2
  assert.notEqual(new Mind(1).think(s).act,'kick')
  s.me.yaw=0;s.ball.z=1.45
  assert.notEqual(new Mind(1).think(s).act,'kick')
  s.ball.z=.49
  const m=new Mind(1)
  const o=m.think(s)
  assert.equal(o.act,'kick');assert.equal(o.reason,'回传给玩家')
  s.time+=.1
  assert.notEqual(m.think(s).act,'kick')
})

test('Two students approach from opposite directions, only one asks to kick',()=>{
  const peers=[person(1,-4,0,Math.PI/2),person(2,4,0,-Math.PI/2)]
  const minds=peers.map(a=>new Mind(a.id))
  const ball={x:0,y:2.12,z:0,vx:0,vz:0,held:false}
  let shot:Intent|undefined
  for(let i=0;i<40&&!shot;i++){
    const intents=minds.map((m,k)=>m.think({...read(peers[k]),others:[peers[1-k]],ball,time:i*.1}))
    assert.ok(intents.filter(x=>x.act==='kick').length<=1)
    for(let k=0;k<2;k++){
      const o=intents[k]
      if(o.act==='kick'){
        shot=o
        assert.ok(Math.hypot(peers[k].x,peers[k].z)<=.7)
      }
      move(peers[k],o)
    }
  }
  assert.equal(shot?.reason,'传给队友')
})

test('The walking intent avoids a parked car while making progress',()=>{
  const s=read(),m=new Mind(7)
  s.car={x:0,z:5,yaw:0,speed:0,horn:false}
  for(let i=0;i<130;i++){
    s.time=i*.1
    move(s.me,m.think(s))
    const margin=Math.max(Math.abs(s.me.z-5)-2.5,Math.abs(s.me.x)-1)
    assert.ok(margin>.24,'walk entered parked car at '+JSON.stringify(s.me))
  }
  assert.ok(s.me.z>9)
})

test('Independent minds reproduce the same asynchronous 8-person sequence without shared mutable state',()=>{
  function sample(){
    const people=Array.from({length:8},(_,k)=>person(k+1,k*2-7,(k%2)*4))
    const minds=people.map(a=>new Mind(a.id))
    const log:string[]=[],visits=new Set<string>()
    const waypoints=[{x:0,z:12},{x:8,z:-6},{x:-4,z:-10},{x:-9,z:3}]
    for(let frame=0;frame<180;frame++){
      for(const [k,p] of people.entries()){
        const s=read(p)
        s.time=frame*.1+k/80;s.others=people.filter(q=>q!==p)
        s.waypoints=waypoints
        const o=minds[k].think(s)
        assert.ok(Number.isFinite(o.vx+o.vz)&&Math.hypot(o.vx,o.vz)<4.5)
        visits.add(o.reason)
        move(p,o)
        log.push(o.reason+p.x.toFixed(3)+','+p.z.toFixed(3))
      }
    }
    assert.ok(visits.has('散步')&&visits.has('去找同伴')&&visits.has('招呼同伴'))
    return log
  }
  assert.deepEqual(sample(),sample())
})
