// SPDX-License-Identifier: MIT
// From engine/: node --import tsx --test next/tests/traversal.test.ts
import test,{after} from 'node:test'
import {strict as assert} from 'node:assert'
import R from '@dimforge/rapier3d-compat'
import {fixture} from './fixture'
import {Ground,dist,type P,type Box} from '../src/ground'
import {additions,h,site} from '../src/court'
import {Person,Game,blank} from '../src/sim'
import {detect,stepTraverse} from '../src/traversal'

const campus=await fixture(additions)
after(()=>campus.world.free())
const span=(a:P,b:P)=>Math.hypot(dist(a,b),a.y-b.y)
const start:Box=['start',0,-.1,0,8,.2,8,0]
const wall=(height=.77,depth=.82,width=2):Box=>['obstacle',0,height*.5,.36+depth/2,width,height,depth,0]
function track(boxes:Box[],run:(g:Ground,a:Person)=>void){
  const g=new Ground(campus.data,boxes,[])
  try{
    const a=new Person(0,0,0,0)
    a.y=0;a.last=a.point()
    g.world.step()
    run(g,a)
  }finally{g.world.free()}
}

test('Both palms find the lip and moving intent completely clears the actual low obstacle',()=>{
  const [x,z,,depth,height]=site.vault
  campus.focus([{x,z}])
  for(const moving of [false,true]){
    const a=new Person(0,x,z+depth/2+.239,Math.PI)
    a.y=campus.floor(x,a.z,h+.25)
    const t=detect(campus,a,moving)
    assert.ok(t)
    assert.equal(t.kind,moving?'vault':'mount')
    a.climb=t
    for(const p of t.grips)assert.ok(Math.abs(p.y-campus.floor(p.x,p.z,p.y+.13))<.005)
    let last=a.point(),max=0,peak=a.y,descended=false
    assert.ok(t.ticks>=80&&t.ticks<=110)
    for(let i=0;i<t.ticks;i++){
      const state=stepTraverse(campus,a,false,false)
      const now=a.point()
      max=Math.max(max,span(now,last))
      peak=Math.max(peak,a.y)
      if(t.phase==='descent')descended=true
      last=now
      if(state==='done')break
      assert.equal(state,'active')
    }
    assert.equal(descended,moving)
    assert.ok(!a.climb&&a.grounded&&a.vault===0)
    assert.ok(max<.14&&peak>=h+height)
    if(moving)assert.ok(a.z<z-depth/2-.28&&Math.abs(a.y-h)<.03)
    else assert.ok(Math.abs(a.z-z)<.14&&Math.abs(a.y-h-height)<.02)
    assert.ok(Math.abs(a.y-campus.floor(a.x,a.z,a.y+.11))<.01)
    console.info('traverse',t.kind,{frames:t.ticks,maxStepM:+max.toFixed(3),end:last})
  }
})

test('Hang persists until a second input, or drops from the same position without teleporting',()=>{
  for(const release of [false,true])track([start,wall(1.94,1.28)],(g,a)=>{
    const t=detect(g,a,true)
    assert.ok(t&&t.kind==='ledge')
    a.climb=t
    for(let i=0;i<t.gripTicks-1;i++)assert.equal(stepTraverse(g,a,false,false),'active')
    assert.equal(stepTraverse(g,a,false,false),'hang')
    const p=a.point()
    assert.ok(p.y>.18&&p.y<.36&&a.vault===.32&&t.phase==='hang')
    for(let i=0;i<180;i++)assert.equal(stepTraverse(g,a,false,false),'hang')
    assert.deepEqual(a.point(),p)
    if(release){
      for(let i=0;i<16;i++){
        const last=a.point()
        assert.equal(stepTraverse(g,a,i===0,false),i<15?'active':'drop')
        assert.ok(span(a,last)<.025)
      }
      assert.ok(!a.climb&&!a.grounded&&a.vy<0)
      assert.ok(a.y<p.y&&dist(a,p)<.06)
      return
    }
    let last=p
    const duration=t.ticks-t.gripTicks
    for(let i=0;i<duration;i++){
      assert.equal(stepTraverse(g,a,false,i===0),i<duration-1?'active':'done')
      assert.ok(span(a.point(),last)<.14)
      last=a.point()
    }
    assert.ok(a.grounded&&!a.climb&&Math.abs(a.y-1.94)<.01&&a.z>.66)
  })
})

test('Neither a single post nor a missing palm can hold a climber',()=>{
  for(const width of [.13,.33])track([start,wall(1.94,1.28,width)],(g,a)=>{
    assert.equal(detect(g,a,true),undefined)
  })
  track([start,wall(1.94,1.28)],(g,a)=>{
    a.x=.875
    assert.equal(detect(g,a,false),undefined)
  })
  track([start,wall(2.42,1.28)],(g,a)=>assert.equal(detect(g,a,false),undefined))
})

test('A low ceiling, blocked far side or unsupported landing invalidates the sweep',()=>{
  const over:Box=['low roof',0,2.47,.6,3,.18,1.7,0]
  const beyond:Box=['screen',0,.87,1.67,3,1.74,.11,0]
  const cliff:Box=['short bed',0,-.1,-.6,4,.2,2,0]
  for(const items of [[start,wall(),over],[start,wall(),beyond],[cliff,wall()]])
    track(items,(g,a)=>assert.equal(detect(g,a,true),undefined))
})

test('A new landing obstruction reverses along the entry path, then the same lip is usable again',()=>{
  track([start,wall()],(g,a)=>{
    const t=detect(g,a,true)
    assert.ok(t&&t.kind==='vault')
    a.climb=t
    for(let i=0;i<16;i++)assert.equal(stepTraverse(g,a,false,false),'active')
    const q=t.to
    const blocker=g.world.createCollider(R.ColliderDesc.cuboid(.25,.57,.17).setTranslation(q.x,q.y+.57,q.z))
    g.world.step()
    for(let i=0;i<16;i++)assert.equal(stepTraverse(g,a,false,false),i<15?'active':'cancel')
    assert.equal(span(a,t.from),0)
    assert.ok(a.grounded&&!a.climb)
    g.world.removeCollider(blocker,false)
    g.world.step()
    assert.equal(detect(g,a,true)?.kind,'vault')
  })
})

test('If the supporting wall is removed during a hang both hands release and normal falling takes over',()=>{
  track([start,wall(1.94,1.28)],(g,a)=>{
    const t=detect(g,a,false)
    assert.ok(t&&t.kind==='ledge')
    a.climb=t
    for(let i=0;i<t.gripTicks;i++)stepTraverse(g,a,false,false)
    const handle=[...g.names.entries()].find(([,name])=>name==='obstacle')![0]
    g.world.removeCollider(g.world.getCollider(handle),false)
    g.world.step()
    const p=a.point()
    assert.equal(stepTraverse(g,a,false,true),'drop')
    assert.ok(!a.climb&&!a.grounded&&span(a,p)===0)
  })
})

test('From the normal spawn: push against the obstacle, vault through, hang, climb or release',()=>{
  for(const input of ['vault','jump','cancel','low']){
    const [x,z,,depth,height]=input==='vault'?site.vault:site.ledge
    const s=new Game(campus),p=s.p
    const run=(count:number)=>{for(let i=0;i<count;i++)s.step(blank())}
    const events=(name:string)=>s.events.filter(e=>!e.who&&e.name===name)
    while(p.x>x+.78&&s.tick<210)s.step({...blank(),move:1,yaw:-Math.PI/2,run:true})
    for(let i=0;i<315;i++)s.step({...blank(),move:1,yaw:Math.PI})
    const start=p.point()
    assert.ok(p.speed<.02&&p.grounded&&Math.abs(p.z-z-depth/2-.239)<.035)
    // Velocity is zero against the front face. Forward intent still matters.
    s.step({...blank(),move:1,yaw:Math.PI,actions:['jump']})
    const duration=p.climb!.ticks,grip=p.climb!.gripTicks
    if(input==='vault'){
      run(duration)
      assert.equal(events('vault.done').length,1)
      assert.ok(p.z<z-depth/2-.28&&Math.abs(p.y-start.y)<.03)
    }else{
      run(grip)
      assert.equal(events('ledge.hang').length,1)
      const held=p.point()
      assert.ok(held.y>start.y+.17)
      run(50)
      assert.deepEqual(p.point(),held)
      s.step({...blank(),actions:[input]})
      if(input==='jump'){
        run(duration-grip)
        assert.equal(events('ledge.done').length,1)
        assert.ok(Math.abs(p.y-start.y-height)<.02)
      }else{
        assert.ok(!p.grounded&&p.climb?.phase==='release'&&span(p,held)<.006)
        run(32)
        assert.equal(events('ledge.drop').length,1)
        assert.ok(Math.abs(p.y-start.y)<.02&&dist(p,held)<.06&&p.z>held.z)
      }
    }
    assert.equal(events('support.recover').length,0)
    assert.ok(!p.climb&&p.grounded&&Math.abs(campus.floor(p.x,p.z,p.y+.14)-p.y)<.012)
    console.info('spawn',input,events('vault.done').concat(events('ledge.hang'),events('ledge.done'),events('ledge.drop')))
  }
})

test('Both outside shoulders and the braced toe need room at the edge',()=>{
  for(const sign of [-1,1])track([start,wall(1.94,1.28)],(g,a)=>{
    a.x=sign*.78
    assert.equal(detect(g,a,false),undefined)
    a.x=sign*.68
    assert.equal(detect(g,a,false)?.kind,'ledge')
  })
  track([start,['shelf',0,1.84,1,2,.2,1.28,0]],(g,a)=>{
    assert.equal(detect(g,a,true),undefined)
  })
})

test('Running vault carries momentum, releasing the input leaves both feet planted',()=>{
  for(const moving of [false,true])track([start,wall()],(g,a)=>{
    a.vz=a.speed=3.83
    a.intent.vz=moving?3.83:0
    const t=detect(g,a,true)
    assert.ok(t&&t.kind==='vault'&&t.run)
    assert.equal(t.ticks,81)
    a.climb=t
    for(let i=0;i<t.ticks;i++){
      const p=a.point()
      const result=stepTraverse(g,a,false,false,moving)
      assert.equal(result,i+1===t.ticks?'done':'active')
      assert.ok(span(a,p)<.105)
      if(i+1===t.ticks)assert.ok(Math.abs(a.vz-(a.z-p.z)*60)<.03)
    }
    if(moving)assert.ok(a.vz>2&&a.vz<3.83&&a.z>t.to.z)
    else assert.ok(a.speed===0&&Math.abs(a.z-t.to.z)<.001)
  })
})

test('Cancel in flight stops after landing instead of reversing midair',()=>{
  track([start,wall()],(g,a)=>{
    a.intent.vz=a.vz=3.83
    const t=detect(g,a,true)!
    a.climb=t
    for(let i=0;i<t.ticks;i++){
      const z=a.z
      const result=stepTraverse(g,a,i===50,false,true)
      if(i>50)assert.ok(a.z>=z)
      if(i+1===t.ticks)assert.equal(result,'cancel')
    }
    assert.ok(a.grounded&&!a.climb&&a.vz===0)
  })
})

test('Losing the rail or the exit after take-off releases the current flight without a rewind',()=>{
  for(const change of ['rail','exit'])track([start,wall()],(g,a)=>{
    a.intent.vz=a.vz=3.83
    const t=detect(g,a,true)!
    a.climb=t
    while(a.vault<.515)assert.equal(stepTraverse(g,a,false,false,true),'active')
    if(change==='rail'){
      const handle=[...g.names.entries()].find(([,name])=>name==='obstacle')![0]
      g.world.removeCollider(g.world.getCollider(handle),false)
    }else{
      const q=t.to
      g.world.createCollider(R.ColliderDesc.cuboid(.23,.6,.12).setTranslation(q.x,q.y+.6,q.z))
    }
    g.world.step()
    const p=a.point()
    assert.equal(stepTraverse(g,a,false,false,true),'drop')
    assert.equal(span(a,p),0)
    assert.ok(!a.climb&&!a.grounded&&a.air===1&&a.vz>=0)
    if(change==='rail')assert(a.vz>0)
    const s=new Game(g,undefined,undefined,false)
    s.p=a
    for(let i=0;i<100&&!a.grounded;i++)s.step(blank())
    assert(a.z>=p.z&&a.grounded&&!s.events.some(e=>e.name==='support.recover'))
    assert(g.safe(a,1.58))
  })
})

test('A dodge or retreat in front of a wall does not snap the player onto it',()=>{
  track([start,wall(1.94,1.28)],(g,a)=>{
    a.intent.vz=-1.49
    assert.equal(detect(g,a,true),undefined)
    a.intent.vz=0
    a.intent.vx=1.49
    assert.equal(detect(g,a,true),undefined)
    a.intent.vz=3.83
    assert.equal(detect(g,a,true)?.kind,'ledge')
  })
})
