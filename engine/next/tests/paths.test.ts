// SPDX-License-Identifier: MIT
// These are corridor adapter tests. A callback fixture supplies the corners;
// actual mesh construction and navigation are tested in the Detour layer.
import test from 'node:test'
import {strict as assert} from 'node:assert'
import {ShortPath,type RouteInput} from '../src/paths'
import {Mind,type Sense} from '../src/mind'

test('Direct walking does not request a path, and a closed route stops until a successful requery',()=>{
  const walker=new ShortPath(),goal={x:5,z:0}
  let sealed=false,queries=0
  const view:RouteInput={
    time:0,me:{x:0,y:2,z:0},
    clear:(_,b)=>!sealed||b.z<0,
    path:(start,end)=>{
      queries++
      assert.deepEqual(start,view.me);assert.deepEqual(end,goal)
      return queries===1?[]:[start,{x:2,z:-2},end]
    }
  }
  assert.equal(walker.next(view,goal).state,'direct')
  assert.equal(queries,0)
  sealed=true
  assert.equal(walker.next(view,goal).state,'blocked')
  view.time=.1
  assert.equal(walker.next(view,goal).state,'blocked')
  assert.equal(queries,1)
  view.time=.5
  assert.deepEqual(walker.next(view,goal).via,{x:2,z:-2})
  view.time=.6
  assert.deepEqual(walker.next(view,goal).via,{x:2,z:-2})
  assert.equal(queries,2)
  sealed=false
  assert.equal(walker.next(view,goal).state,'direct')
  assert.equal(queries,2)
})

test('Reject a newly blocked cached leg and immediately check the replacement corners',()=>{
  const walker=new ShortPath(),goal={x:4,z:0}
  let queries=0,side=1
  const view:RouteInput={time:0,me:{x:0,y:2,z:0},
    clear:(_,to)=>to.z*side>0,
    path:()=>{queries++;return [{x:1,z:2*side},goal]}}
  assert.equal(walker.next(view,goal).via?.z,2)
  side=-1;view.time=.1
  assert.equal(walker.next(view,goal).via?.z,-2)
  assert.equal(queries,2)
})

test('A swept line above an unsupported gap, tall ledge or roof must not bypass the route service',()=>{
  for(const h of [-Infinity,-.52,1,6]){
    const s:RouteInput={time:0,me:{x:0,y:0,z:0},clear:()=>true,
      scanFloor:({x,z})=>x>1.7&&x<3.1&&Math.abs(z)<1.5?h:0,
      path:()=>[{x:1,z:-2},{x:5,z:0}]}
    const step=new ShortPath().next(s,{x:5,z:0})
    assert.deepEqual(step,{state:'detour',via:{x:1,z:-2}})
  }
})

test('A parked car blocks the old shortcut before the mesh has been rebuilt',()=>{
  const s:RouteInput={time:0,me:{x:0,y:2,z:-4},car:{x:0,z:0,yaw:0,speed:0},
    clear:()=>true,path:(_,end)=>[end]}
  const nav=new ShortPath(),goal={x:0,z:5}
  assert.equal(nav.next(s,goal).state,'blocked')
  s.car!.x=10
  assert.equal(nav.next(s,goal).state,'direct')
})

test('Vehicle occupancy suppresses waves and pass targets, and task priority is independent of text',()=>{
  const me={x:0,y:2,z:0,yaw:0,id:1,vx:0,vz:0,carry:0,wave:0,sit:0}
  const s:Sense={
    me,player:{...me,id:0,z:4,wave:.5},playerBusy:true,others:[],seats:[],waypoints:[{x:5,z:0}],
    car:{x:0,z:4,yaw:0,speed:0,horn:false},ball:{x:-.09,y:2.12,z:.49,vx:0,vz:0,held:false},
    time:0,dt:.1,clear:()=>true
  }
  const m=new Mind(1),original=m.think(s)
  assert.equal(original.act,undefined)
  assert.equal(original.priority,'travel')
  assert.equal(original.availableForRide,true)
  s.time=.1;s.car.speed=-4
  const response=m.think(s)
  assert.equal(response.priority,'hazard')
  assert.equal(response.availableForRide,false)
  s.car.x=20;s.car.speed=0;s.time=2;s.playerBusy=false;s.player.wave=0
  const sport=m.think(s)
  assert.equal(sport.priority,'sport')
  assert.equal(sport.availableForRide,false)
})
