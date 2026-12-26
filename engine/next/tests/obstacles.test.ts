// SPDX-License-Identifier: MIT
// npm run prepare:movement && node --import tsx --test next/tests/obstacles.test.ts
import assert from 'node:assert/strict'
import test,{after} from 'node:test'
import {fixture} from './fixture'
import {Ground,dist,delta,type Box} from '../src/ground'
import {Game,Person,blank} from '../src/sim'
import {additions,site} from '../src/court'
import {detect,stepTraverse} from '../src/traversal'

const campus=await fixture(additions)
after(()=>campus.world.free())
const level:Box=['floor',0,-.1,0,8,.2,8,0]
function lane(boxes:Box[],check:(g:Ground,a:Person)=>void){
  const g=new Ground(campus.data,[level,...boxes],[])
  try{
    g.world.step()
    const a=new Person(0,0,0,0)
    a.y=0;a.last=a.point()
    check(g,a)
  }finally{g.world.free()}
}

function complete(g:Ground,a:Person,moving:boolean,kind:'vault'|'mount'){
  const route=detect(g,a,moving)
  assert.ok(route)
  assert.equal(route.kind,kind)
  a.climb=route
  for(let j=1;j<=route.ticks;j++){
    const p=a.point()
    assert.equal(stepTraverse(g,a,false,false),j===route.ticks?'done':'active')
    assert.ok(Math.hypot(dist(p,a),a.y-p.y)<.145)
    assert.ok(g.safe(a,1.53,.205))
  }
  assert.ok(a.grounded&&!a.climb)
  assert.ok(Math.abs(a.y-g.floor(a.x,a.z,a.y+.08))<.008)
  return route
}

test('Zijing Bridge traffic side, east island and walkway use the streamed collision triangles',t=>{
  // The rail is only 60 mm thick and its top is between the old probes.
  // Cross both ways. The planter rises along the road and across its top.
  campus.focus([{x:554,z:475.1}])
  for(const [x,z,yaw,north] of [[554,477.94,Math.PI,1],[554,477.11,0,0],
                                [557,475.74,Math.PI,1],[554,474.40,0,0]]){
    const a=new Person(0,x,z,yaw)
    a.y=campus.floor(x,z,4.95)
    const r=complete(campus,a,true,'vault')
    assert.equal(a.z<r.edge.z,!!north)
    assert.ok(r.ticks>=48&&r.ticks<66)
    assert.ok(Math.abs(a.z-r.edge.z)>.4)
    for(const p of r.grips)assert.ok(Math.abs(campus.floor(p.x,p.z,p.y+.08)-p.y)<.004)
    t.diagnostic(JSON.stringify({x,z,kind:r.kind,to:a.point()}))
  }

  // The outer rail has no nearby landing. At a truss post the socket
  // is low, but the vertical tube still occupies the crossing path.
  for(const [x,z] of [[554,473.80],[555.50,478.0]]){
    const a=new Person(0,x,z,Math.PI)
    a.y=campus.floor(x,z,4.95)
    assert.equal(detect(campus,a,true),undefined)
  }
  const s=new Game(campus,undefined,undefined,false),p=s.p
  const yaw=-1.55879265
  p.x=562;p.z=475.10;p.yaw=yaw;s.refresh()
  p.y=campus.floor(p.x,p.z,4.95);p.last=p.point()
  for(let n=0;n<90&&p.x>560.2;n++)s.step({...blank(),move:1,yaw,run:true})
  // A single press while still more than a metre from the sloped end.
  assert.ok(p.x>560&&p.x<560.2)
  s.step({...blank(),move:1,yaw,run:true,actions:['jump']})
  const route=p.climb
  assert.ok(route&&route.kind==='mount'&&route.front>1)
  assert.ok(Math.abs(route.grips[0].y-route.grips[1].y)>.02)
  for(let i=0;i<route.ticks+3;i++)s.step({...blank(),yaw})
  assert.ok(!p.climb&&p.grounded&&p.x>558.50&&p.x<558.78&&p.y>3.5)
  assert.ok(s.events.some(e=>e.name==='mount.done'))
  assert.ok(!s.events.some(e=>e.name==='support.recover'))
})

test('Thin free rails accept a diagonal approach, but never a retreat or a free-standing post',()=>{
  const rail:Box=['rail',0,.548,.58,3,.042,.034,0]
  for(const turn of [-1,.91])lane([rail],(g,a)=>{
    a.yaw=turn
    a.intent.vx=Math.sin(turn);a.intent.vz=Math.cos(turn)
    const r=complete(g,a,true,'vault')
    assert.ok(Math.abs(delta(r.angle))<.005&&a.z>.96)
    assert.ok(r.grips.every(p=>p.z>.563&&p.z<.597))
  })
  lane([rail],(g,a)=>{
    a.intent.vz=-1
    assert.equal(detect(g,a,true),undefined)
    a.intent.vz=0
    complete(g,a,false,'vault')
  })
  lane([['post',0,.36,.5,.14,.72,.1,0]],(g,a)=>assert.equal(detect(g,a,true),undefined))
})

test('A broad slab is a destination, and a blocked first landing is never jumped over',()=>{
  lane([['wide block',0,.34,1.55,3,.68,2.36,0]],(g,a)=>{
    const r=complete(g,a,true,'mount')
    assert.ok(a.z<.8&&r.to.y>.67)
  })
  lane([['low curb',0,.12,.67,3,.24,.54,0]],(g,a)=>{
    const r=complete(g,a,true,'vault')
    assert.ok(r.ticks>=48&&r.ticks<=66)
  })
  const rail:Box=['rail',0,.685,.49,2,.05,.06,0]
  for(const obstruction of [
    ['behind',0,.76,.96,2,1.52,.08,0],
    ['beam',0,2.24,.51,2,.10,.15,0]
  ] as Box[])lane([rail,obstruction],(g,a)=>assert.equal(detect(g,a,true),undefined))
})

test('A running jump can catch a high wall near the apex, wait, pull up or drop',()=>{
  const [x,z,,depth]=site.ledge
  for(const release of [false,true]){
    const s=new Game(campus,undefined,undefined,false),p=s.p
    p.x=x;p.z=z+depth/2+2.51;p.yaw=Math.PI;s.refresh()
    p.y=campus.floor(x,p.z,4.95);p.last=p.point()
    p.vz=-3.8;p.speed=3.8
    const run={...blank(),move:1,run:true,yaw:Math.PI}
    s.step({...run,actions:['jump']})
    let airborne=0
    for(let i=0;i<100&&!p.climb;i++){
      s.step(run)
      if(!p.grounded&&!p.climb)airborne++
    }
    const r=p.climb
    assert.ok(airborne>8&&r?.kind==='ledge'&&r.gripTicks<24)
    for(let j=0;j<r.gripTicks+8;j++)s.step(blank())
    assert.equal(r.phase,'hang')
    const here=p.point()
    s.step({...blank(),actions:[release?'cancel':'jump']})
    assert.ok(Math.abs(p.y-here.y)<.03)
    for(let i=0;i<150;i++)s.step(blank())
    assert.ok(!p.climb&&p.grounded)
    assert.ok(s.events.some(e=>e.name===(release?'ledge.drop':'ledge.done')))
    assert.ok(!s.events.some(e=>e.name==='support.recover'))
    if(release)assert.ok(p.y<here.y&&p.z>here.z)
    else assert.ok(p.y>here.y+1.5&&p.z<here.z)
  }
})

test('An ordinary jump does not stick to a low wall or catch after the player turns away',()=>{
  for(const height of [.83,1.94])lane([['wall',0,height/2,1,2,height,1.2,0]],(g,a)=>{
    a.grounded=false;a.y=.47;a.vy=1
    a.intent.vz=height===.83?1:-1
    assert.equal(detect(g,a,true),undefined)
    assert.equal(detect(g,a,false),undefined)
  })
})

test('Walking up to the bridge island uses the same shin clearance before and after the step begins',()=>{
  campus.focus([{x:557,z:475.1}])
  for(const [x,z,yaw] of [[559.21344,475.10,-Math.PI/2],[557.0017,474.69544,0],[557,475.54,Math.PI]]){
    const a=new Person(0,x,z,yaw)
    a.y=campus.floor(x,z,4.95)
    const t=detect(campus,a,true)
    assert.ok(t&&t.front<.215)
    a.climb=t
    for(let i=0;i<8;i++)assert.equal(stepTraverse(campus,a,false,false),'active')
    for(let i=0;i<8;i++)stepTraverse(campus,a,true,false)
    assert.ok(a.grounded&&dist(t.from,a)<.001)
    const again=detect(campus,a,true)
    assert.ok(again)
    a.climb=again
    for(let i=0;i<again.ticks;i++){
      const result=stepTraverse(campus,a,false,false)
      assert.equal(result,i+1===again.ticks?'done':'active')
      if(i<again.ticks*.25)assert.ok(dist(t.from,a)<.001)
    }
    assert.ok(a.grounded&&campus.safe(a))
  }
  // An upright obstruction this close still intersects the shoulders.
  lane([['wall',0,.65,.62,3,1.30,1,0]],(g,a)=>assert.equal(detect(g,a,true),undefined))
})

test('Forward walking without a jump key climbs the long island and crosses the short side',()=>{
  for(const [x,z,yaw,kind] of [[562,475.10,-Math.PI/2,'mount'],[557,476.9,Math.PI,'vault'],[557,474.34,0,'vault']] as const){
    const s=new Game(campus,undefined,undefined,false),p=s.p
    p.x=x;p.z=z;p.yaw=yaw;s.refresh()
    p.y=campus.floor(x,z,4.95);p.last=p.point()
    for(let n=0;n<180&&!p.climb;n++)s.step({...blank(),move:1,yaw})
    const r=p.climb
    assert.ok(r&&r.kind===kind)
    for(let n=0;n<r.ticks+8;n++)s.step({...blank(),yaw})
    assert.ok(s.events.some(e=>e.name===kind+'.done'))
    assert.ok(!s.events.some(e=>e.name==='jump'||e.name==='support.recover'))
    assert.ok(!p.climb&&p.grounded&&dist(p,r.to)<.02)
  }
})
