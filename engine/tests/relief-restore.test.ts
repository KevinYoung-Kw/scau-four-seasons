// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import test from 'node:test'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {surfaceFor} from '../src/content/surface'
import {applyStreetAccess} from '../src/content/reliefAccess'
import {World} from '../src/kernel/world'
import {ready} from '../src/kernel/physics'
import {plane} from '../src/kernel/math'
import {preDepot} from './fixtures/preGarage'

await ready()

// Generate a genuine save from the parent, with all its route approvals,
// without editing the installed atlas or copying its 3D assets.
function unmounted(){
  const dir=mkdtempSync(join(tmpdir(),'wushan-parent-'))
  try{
    const file='content/campus/atlas.json',atlas=JSON.parse(readFileSync(file,'utf8'))
    assert.equal(atlas.layers.pop().path,'campus/relief.bin.gz')
    mkdirSync(join(dir,'content/campus'),{recursive:true})
    symlinkSync(resolve('public'),join(dir,'public'),'junction')
    writeFileSync(join(dir,file),JSON.stringify(atlas))
    return compile(loadSources('campus'),'campus',{root:dir})
  }finally{rmSync(dir,{recursive:true,force:true})}
}
const parent=unmounted(),now=compile(loadSources('campus'),'campus')
const old=surfaceFor(parent)!,next=surfaceFor(now)!
const eastGate='9255ffa0f23784923c453507cc04d23e40e7018678e90f57f2d385136f657044'
const previews=[
  '16c1205afef291ce47ffecb7b075433baa5f4d94c06540403b9ff8f194863c6e',
  'd4ede3b56ce501caa8d50b3c14219be9754d18a7fefe1beef5a708559ff0d3d3'
]
const finishedShore='a4552a463cec274baccd9e7c55fc97a9b5da607b1b7a5d6e7120fcbffed9f2bc'
const beforeCourts='676b8c47cc582e4d02433248d964052439d02fc5356cc0d66c9fc50e61c96af1'

test('relief / only the exact parent and its approved older saves are admitted',()=>{
  const approvals=parent.upgrades!.flatMap(r=>r.from)
  const base=parent.upgrades!.find(r=>r.from.includes(eastGate))!
  assert.equal(base.parked?.length,29)
  // All three contain the survey and predate the depot, north field and
  // east approach. Only the two earlier ones need the bank correction.
  for(const trial of previews){
    assert.deepEqual(now.upgrades!.filter(r=>r.from.includes(trial)),
      [{...base,from:[trial],relief:next.layers!.relief!.file.sha256,bankOnly:true}])
  }
  const patch=next.layers!.relief!
  const courts=patch.spec.terraces?{relief:patch.file.sha256,terracesOnly:true}:{}
  assert.deepEqual(now.upgrades!.filter(r=>r.from.includes(finishedShore)),[{...base,from:[finishedShore],...courts}])
  const playable=now.upgrades!.filter(r=>r.from.includes(beforeCourts))
  assert.deepEqual(playable,patch.spec.terraces?[{from:[beforeCourts],...courts}]:[])
  assert.equal(now.upgrades!.flatMap(r=>r.from).length,approvals.length+4+playable.length)
  for(const hash of [...approvals,parent.compatibility!]){
    const rules=now.upgrades!.filter(r=>r.from.includes(hash))
    assert.equal(rules.length,1)
    assert.equal(rules[0].relief,next.layers!.relief!.file.sha256)
  }
  const inputs=loadSources('campus'),source=inputs.find(p=>p.atlas)!
  const rule=source.upgrades!.find(r=>r.to===now.compatibility&&r.relief)!
  const oldTrial=source.upgrades!.find(r=>r.to===now.compatibility&&r.priorRelief)!
  const previous=oldTrial.priorRelief!
  oldTrial.priorRelief='a'.repeat(64)
  assert.throws(()=>compile(inputs,'campus'),/invalid-checkpoint-previous-relief/)
  oldTrial.priorRelief=previous
  const history=rule.reliefHistory!
  const layer=history.layers['campus/roadbed.bin.gz']
  history.layers['campus/roadbed.bin.gz']='0'.repeat(64)
  assert.throws(()=>compile(inputs,'campus'),/invalid-checkpoint-relief-history/)
  history.layers['campus/roadbed.bin.gz']=layer
  const path=history.paths.pop()!
  assert.throws(()=>compile(inputs,'campus'),/invalid-checkpoint-relief-history/)
  history.paths.push(path)
  const digest=rule.relief
  rule.relief='0'.repeat(64)
  assert.throws(()=>compile(inputs,'campus'),/invalid-checkpoint-relief/)
  rule.relief=digest
  rule.from=['1'.repeat(64)]
  assert.throws(()=>compile(inputs,'campus'),/invalid-checkpoint-relief-parent/)
})

test('relief / a content row cannot claim a completed bank or survey',()=>{
  const inputs=loadSources('campus'),source=inputs.find(p=>p.atlas)!
  const rules=source.upgrades!,k=rules.findIndex(r=>r.to===now.compatibility&&r.from.includes(finishedShore))
  assert.notEqual(k,-1)
  const original=rules[k]
  for(const key of ['terracesOnly','bankOnly']){
    rules[k]={...original,[key]:true}
    assert.throws(()=>compile(inputs,'campus'),/invalid-checkpoint-mode/)
  }
  rules[k]=original
  const playable=rules.find(r=>r.to===now.compatibility&&r.from.includes(beforeCourts))
  if(playable){
    playable.priorRelief=original.priorRelief
    assert.throws(()=>compile(inputs,'campus'),/invalid-checkpoint-previous-relief/)
  }
})

test('terraces / the playable release keeps all 341 vehicles including an already summoned depot bike',()=>{
  const w=new World(parent,true),target=new World(now,true)
  const id='fleet.depot.west-01',destination='district.tsexpress.aisle'
  try{
    w.run({type:'summon',id});w.advance(24)
    assert.ok(plane(w.position(id),w.actor.p)<5)
    w.run({type:'mark',id:destination})
    const input=w.save()
    input.version='36e248cc017758458d3a94d83dc6943d75671046c3882122aaf8a6863af9bc6e'
    input.compatibility=beforeCourts
    const frozen=structuredClone(input)
    const kind=target.resume(input)
    assert.equal(kind,next.layers!.relief!.spec.terraces?'upgrade':input.version===now.version?'exact':'presentation')
    assert.deepEqual(input,frozen)
    const restored=target.save()
    assert.equal(Object.keys(restored.state.vehicles).length,341)
    assert.deepEqual(restored.state.vehicles,input.state.vehicles)
    assert.deepEqual(restored.objects[id].p,input.objects[id].p)
    assert.equal(restored.state.actor.destination,destination)
    // This release owns those vehicles. A missing body is corrupt data,
    // not an instruction to manufacture 29 replacements.
    delete input.objects[id]
    assert.throws(()=>target.resume(input),/invalid-pose/)
    assert.deepEqual(target.save(),restored)
  }finally{w.dispose();target.dispose()}
})

test('terraces / apply a court raise or cut once, including the phone return point',()=>{
  const patch=next.layers!.relief!
  const finished=now.upgrades!.find(r=>r.from.includes(finishedShore))!
  if(!patch.spec.terraces){
    assert.equal(finished.relief,undefined)
    assert.equal(finished.terracesOnly,undefined)
    return
  }
  assert.equal(finished.terracesOnly,true)
  assert.equal(finished.bankOnly,undefined)
  // Neither an already surveyed hill nor the finished bank belongs to
  // this adjustment, even though they remain in the same relief layer.
  assert.equal(patch.at(126,138,'terraces'),0)
  assert.equal(patch.at(-1104,-366,'terraces'),0)
  const w=new World(parent,true),target=new World(now,true)
  const blank=w.save()
  try{
    for(const [x,z,expected] of [[686,343,-.84],[524.5,461.5,.225],[510,434,-.09]]){
      w.load(blank)
      const h=old.height(x,z),dy=next.height(x,z)-h
      assert.ok(Math.abs(dy-expected)<.001)
      assert.equal(patch.at(x,z,'survey'),0)
      const visit=w.run({type:'visit',p:[x,h+.013,z],yaw:0})
      assert.ok(!visit.some(e=>e.type==='command.rejected'),JSON.stringify(visit))
      w.advance(16)
      assert.ok(w.actor.grounded)
      const [u,y,v]=w.actor.p,delta=next.height(u,v)-old.height(u,v)
      assert.ok(Math.abs(patch.at(u,v,'terraces')-delta)<.00001)
      for(const prior of [parent.compatibility!,previews[0],finishedShore,beforeCourts]){
        const save=prior===parent.compatibility||prior===beforeCourts?w.save():preDepot(w.save())
        if(prior!==parent.compatibility)save.version=save.compatibility=prior
        const input=structuredClone(save)
        assert.equal(target.resume(save),'upgrade')
        assert.deepEqual(save,input)
        const p=target.actor.p
        assert.equal(plane(p,w.actor.p),0)
        assert.ok(Math.abs(p[1]-y-delta)<.04)
        assert.ok(!target.physics.standBlocker(p,['player']))
        assert.equal(target.resume(target.save()),'exact')
        assert.deepEqual(target.actor.p,p)
        target.advance(24)
        assert.ok(target.actor.grounded&&!target.actor.water&&plane(target.actor.p,p)<.04)
      }
      w.run({type:'visit',p:blank.state.actor.p,yaw:0})
      const away=preDepot(w.save())
      away.version=away.compatibility=finishedShore
      assert.equal(target.resume(away),'upgrade')
      const back=target.run({type:'back'})
      assert.ok(!back.some(e=>e.type==='command.rejected'),JSON.stringify(back))
      assert.ok(plane(target.actor.p,[u,y,v])<.01)
    }
  }finally{w.dispose();target.dispose()}
})

test('terraces / keep a sleeping or rolling basketball on its bed and an airborne one in flight',()=>{
  const w=new World(parent,true),target=new World(now,true)
  const blank=w.save(),id='sport.ball'
  const earlier=()=>{
    const save=preDepot(w.save())
    save.version=save.compatibility=finishedShore
    return save
  }
  try{
    for(const [x,z,sleep] of [[510,434,true],[524.5,461.5,false]] as const){
      w.load(blank)
      const h=old.height(x,z)
      w.run({type:'visit',p:[x+1,old.height(x+1,z)+.023,z],yaw:0})
      w.advance(16)
      w.run({type:'debug.place',id,p:[x,h+.123,z]},'debug')
      w.advance(230)
      const save=earlier(),b=save.objects[id],input=structuredClone(save)
      const [u,y,v]=b.p
      assert.equal(b.sleep,sleep)
      assert.ok(Math.abs(y-old.height(u,v)-.122)<.003)
      assert.equal(target.resume(save),'upgrade')
      assert.deepEqual(save,input)
      const out=target.save().objects[id]
      assert.equal(out.sleep,b.sleep)
      assert.deepEqual(out.v,b.v)
      assert.deepEqual(out.spin,b.spin)
      assert.equal(plane(out.p,b.p),0)
      assert.ok(Math.abs(out.p[1]-next.height(u,v)-.122)<.005)
      target.advance(30)
      const [a,alt,c]=target.position(id)
      assert.ok(Math.abs(alt-next.height(a,c)-.122)<.005)
      w.run({type:'debug.place',id,p:[x,h+.85,z]},'debug')
      w.advance(3)
      const air=earlier()
      assert.ok(air.objects[id].p[1]>h+.6)
      assert.equal(target.resume(air),'upgrade')
      assert.deepEqual(target.position(id),air.objects[id].p)
      assert.deepEqual(target.physics.velocity(id),air.objects[id].v)
    }
  }finally{w.dispose();target.dispose()}
})

test('terraces / keep the pilot seated and a borrowed bike at its recorded XZ',()=>{
  const w=new World(parent,true),target=new World(now,true),blank=w.save()
  const id='fleet.commuter.hs-067-09'
  try{
    for(const [x,z] of [[692.64,354.74],[517.17,447.4]]){
      w.load(blank)
      w.run({type:'visit',p:[x,old.height(x,z)+.013,z],yaw:0})
      w.advance(16)
      w.run({type:'summon',id});w.advance(30)
      assert.ok(plane(w.position(id),w.actor.p)<4)
      for(const aboard of [false,true]){
        if(aboard){
          w.run({type:'ride',id})
          for(let i=0;i<480&&w.actor.transition;i++)w.step()
          w.advance(15)
          assert.equal(w.actor.riding,id)
        }
        const input=preDepot(w.save()),before=input.state.vehicles[id]
        input.version=input.compatibility=finishedShore
        assert.equal(target.resume(input),'upgrade')
        assert.equal(target.actor.riding,w.actor.riding)
        assert.ok(plane(target.actor.p,w.actor.p)<.005)
        assert.ok(plane(target.position(id),w.position(id))<.005)
        const after=target.state.vehicles[id]
        assert.equal(after.lastUsed,before.lastUsed)
        assert.equal(after.odometer,before.odometer)
        assert.equal(after.speed,before.speed)
        assert.equal(after.steer,before.steer)
      }
    }
  }finally{w.dispose();target.dispose()}
})

test('relief / a borrowed bike survives both previews and the finished shore without a second grade change',()=>{
  const w=new World(now,true),target=new World(now,true)
  try{
    const id='fleet.commuter.hs-067-09',destination='district.tsexpress.aisle'
    w.run({type:'summon',id});w.advance(30)
    assert.ok(plane(w.position(id),w.defs.get(id)!.p)>1)
    const x=126,z=138,y=next.height(x,z)
    assert.ok(Math.abs(y-old.height(x,z))>2)
    assert.ok(!w.run({type:'visit',p:[x,y+.013,z],yaw:0}).some(e=>e.type==='command.rejected'))
    w.advance(15);w.run({type:'mark',id:destination})
    // Compare with ordinary restoration of the same parked kinematic
    // body. A live frame may still report the previous step's velocity.
    const live=w.save()
    target.load(live)
    const current=target.save()
    for(const prior of [...previews,finishedShore]){
      const input=preDepot(structuredClone(live))
      input.compatibility=input.version=prior
      const original=structuredClone(input)
      assert.equal(target.resume(input),'upgrade')
      assert.deepEqual(input,original)
      const restored=target.save()
      assert.deepEqual(restored.state.actor.p,current.state.actor.p)
      assert.equal(restored.state.actor.destination,destination)
      assert.deepEqual(restored.state.vehicles,current.state.vehicles)
      assert.deepEqual(restored.objects[id],current.objects[id])
      // A partial depot registration must not be repaired by overwriting it.
      const duplicate='fleet.depot.crest'
      input.objects[duplicate]=current.objects[duplicate]
      assert.throws(()=>target.resume(input),/invalid-mapping/)
      assert.deepEqual(target.save(),restored)
    }
  }finally{w.dispose();target.dispose()}
})

test('relief / preserve XZ and carry a live ball through a surveyed slope in both directions',()=>{
  const w=new World(parent,true),target=new World(now,true)
  const newSave=w.save()
  try{
    for(const [x,z] of [[126,138],[432,-16]]){
      const y=old.height(x,z),dy=next.height(x,z)-y
      assert.ok(x===126?dy< -2:dy>1)
      w.run({type:'visit',p:[x,y+.013,z],yaw:0})
      w.advance(15)
      const id='sport.ball'
      w.run({type:'debug.place',id,p:[x+.26,y+.18,z-.64]},'debug')
      w.advance(6)
      w.run({type:'grab',id})
      w.advance(6)
      assert.equal(w.actor.held,id)
      assert.equal(w.actor.dribble?.mode,'auto')
      const save=w.save(),frozen=structuredClone(save)
      assert.equal(target.resume(save),'upgrade')
      assert.deepEqual(save,frozen)
      assert.equal(plane(target.actor.p,w.actor.p),0)
      assert.ok(Math.abs(target.actor.p[1]-w.actor.p[1]-dy)<.001)
      assert.ok(Math.abs(target.physics.p(id)[1]-w.physics.p(id)[1]-dy)<.001)
      assert.equal(target.actor.held,id)
      w.advance(30)
      w.run({type:'dribble',mode:'once',side:1})
      let released=false
      for(let tick=0;tick<90;tick++)if(w.step().some(e=>e.type==='dribble.released')){released=true;break}
      assert.equal(released,true)
      const [u,h,v]=w.physics.p(id),offset=next.height(u,v)-old.height(u,v)
      assert.equal(target.resume(w.save()),'upgrade')
      assert.deepEqual(target.actor.dribble,w.actor.dribble)
      assert.ok(Math.abs(target.physics.p(id)[1]-h-offset)<.001)
      const phases=[]
      for(let tick=0;tick<108;tick++)for(const e of target.step())
        if(e.type==='dribble.bounced'||e.type==='dribble.caught')phases.push(e.type)
      assert.deepEqual(phases,['dribble.bounced','dribble.caught'])
      assert.equal(target.actor.held,id)
      w.load(newSave)
    }
  }finally{w.dispose();target.dispose()}
})

test('bank / only the last three dry road vertices are returned to their surveyed precursor',()=>{
  const relief=next.layers!.relief!
  assert.deepEqual(relief.spec.restoreBank,[629440,629441,629442])
  for(const [x,prior,change] of [[-1106,-577,-357],[-1104,-495,-247],[-1102,-421,-145]]){
    assert.equal(Math.round(next.height(x,-366)*100),prior)
    assert.equal(Math.round((next.height(x,-366)-old.height(x,-366))*100),change)
    assert.equal(relief.at(x,-366,'survey'),0)
    assert.equal(Math.round(relief.at(x,-366,'banks')*100),change)
  }
  assert.equal(relief.at(126,138,'banks'),0)
  assert.ok(Math.abs(relief.at(126,138,'survey'))>2)
  const tree=4490*6
  assert.equal(old.trees[tree],next.trees[tree])
  assert.equal(old.trees[tree+2],next.trees[tree+2])
  assert.ok(Math.abs(next.trees[tree+1]-next.height(next.trees[tree],next.trees[tree+2]))<.004)
})

test('bank / no buried travel level and no second correction when restoring an incline',()=>{
  const w=new World(parent,true),target=new World(now,true)
  try{
    for(const [x,z] of [[-1105.47,-365.99],[-1101.9,-366.25],[-1097.6,-328.6]]){
      const previous=old.levels(x,z).at(-1)!.y
      const current=next.levels(x,z)
      if(x===-1097.6){
        assert.equal(current.length,1)
        assert.match(current[0].id,/^surface\.relief-kerb\./)
        assert.ok(Math.abs(next.roadHeight(x,z)-current[0].y)<.002)
        assert.deepEqual(next.levels(x,z,1.76,true),old.levels(x,z))
      }
      assert.ok(!w.run({type:'visit',p:[x,previous+.013,z],yaw:0}).some(e=>e.type==='command.rejected'))
      w.advance(15)
      const checkpoint=w.save(),saved=w.actor.p.slice()
      assert.equal(target.resume(checkpoint),'upgrade')
      const after=target.actor.p.slice()
      assert.equal(saved[0],after[0])
      assert.equal(saved[2],after[2])
      assert.ok(Math.abs(after[1]-saved[1])>.25)
      const support=target.physics.support(target.actor.p,.05,.3,['player'])
      assert.ok(support&&after[1]>support.y&&after[1]-support.y<=.29)
      assert.ok(!target.physics.standBlocker(target.actor.p,['player']))
      target.resume(target.save())
      assert.deepEqual(target.actor.p,after)
      target.advance(24)
      assert.equal(target.actor.grounded,true)
      assert.ok(!target.actor.water)
      assert.ok(Math.abs(target.actor.p[1]-after[1])<.05)
      // The published shore bake already adjusted this sloping sole. Its
      // depot upgrade must not push the person down to the centre ray.
      const standing=[...target.actor.p]
      const shore=preDepot(target.save())
      shore.version=shore.compatibility=finishedShore
      assert.equal(target.resume(shore),'upgrade')
      assert.deepEqual(target.actor.p,standing)
      assert.ok(!target.physics.standBlocker(target.actor.p,['player']))
    }
  }finally{w.dispose();target.dispose()}
})

test('street / restore at a new post or transplanted trunk only as far as the free edge',()=>{
  const w=new World(parent,true),target=new World(now,true)
  try{
    for(const [x,z,shift] of [[-1120.5,-398.5,.52],[-1087.95,-428.32,.44],[-1100.64,-366.97,.44],
      [-1119.66,-398.5,0]]){
      const y=old.levels(x,z).at(-1)!.y
      const visit=w.run({type:'visit',p:[x,y+.013,z],yaw:0})
      assert.ok(!visit.some(e=>e.type==='command.rejected'),JSON.stringify({x,z,visit}))
      w.advance(15)
      const save=w.save(),input=structuredClone(save)
      assert.equal(target.resume(save),'upgrade')
      assert.deepEqual(input,save)
      const q=target.actor.p
      assert.ok(Math.abs(plane(w.actor.p,q)-shift)<.003,JSON.stringify({x,z,q}))
      const hit=target.physics.support(q,.07,.25,['player'])
      assert.ok(hit&&Math.abs(hit.y-q[1])<.04)
      assert.ok(!target.physics.standBlocker(q,['player'])&&!target.physics.waterAt(q))
      const second=target.save()
      target.resume(second)
      assert.deepEqual(target.actor.p,q)
      target.advance(24)
      assert.ok(target.actor.grounded&&!target.actor.water)
      assert.ok(plane(q,target.actor.p)<.015)
    }
  }finally{w.dispose();target.dispose()}
})

test('street / a refitted depot lamp moves only a foot inside its new footprint',()=>{
  const post=next.layers!.relief!.spec.posts!.find(p=>p.asset==='hscourts'&&p.post===1)!
  assert.deepEqual(post.base,[-96336,471,-31327])
  const [x,,z]=post.base.map(cm=>cm*.01)
  const w=new World(parent,true),target=new World(now,true)
  const blank=w.save(),both=[parent.compatibility!,finishedShore]
  try{
    // The finished shore already had a lamp at the original pavement,
    // so only the bare parent could have stood in that third column.
    for(const [u,v,expected,sources] of [[x,z,.44,both],[x,z+.63,0,both],[-964.5,-311.7,0,[parent.compatibility!]]] as const){
      w.load(blank)
      const y=old.levels(u,v).at(-1)!.y
      const visit=w.run({type:'visit',p:[u,y+.013,v],yaw:0})
      assert.ok(!visit.some(e=>e.type==='command.rejected'),JSON.stringify(visit))
      w.advance(15)
      assert.ok(w.actor.grounded&&!w.physics.standBlocker(w.actor.p,['player']))
      for(const prior of sources){
        const save=prior===finishedShore?preDepot(w.save()):w.save()
        if(prior===finishedShore)save.compatibility=save.version=prior
        const input=structuredClone(save)
        assert.equal(target.resume(save),'upgrade')
        assert.deepEqual(save,input)
        const q=target.actor.p,shift=plane(q,w.actor.p)
        assert.ok(Math.abs(shift-expected)<.003,JSON.stringify({prior,u,v,q}))
        assert.ok(!target.physics.standBlocker(q,['player'])&&!target.physics.waterAt(q))
        assert.equal(target.resume(target.save()),'exact')
        assert.deepEqual(target.actor.p,q)
        target.advance(24)
        assert.ok(target.actor.grounded&&!target.actor.water&&plane(target.actor.p,q)<.022)
      }
    }
  }finally{w.dispose();target.dispose()}
})

test('street / repair a blocked return point or a carry at the depot, never a released dribble',()=>{
  const w=new World(parent,true),target=new World(now,true)
  const x=-963.36,z=-313.27,y=old.levels(x,z).at(-1)!.y,id='sport.ball'
  const shore=()=>{
    const data=preDepot(w.save())
    data.version=data.compatibility=finishedShore
    return data
  }
  try{
    const spawn=w.actor.p
    w.run({type:'visit',p:[x,y+.013,z],yaw:0});w.advance(15)
    assert.ok(w.actor.grounded&&Math.abs(w.actor.p[0]-x)<.001)
    const atLamp=w.save()
    w.run({type:'visit',p:spawn,yaw:0})
    for(const input of [w.save(),shore()]){
      assert.equal(target.resume(input),'upgrade')
      assert.equal(plane(w.actor.p,target.actor.p),0)
      const events=target.run({type:'back'})
      assert.ok(!events.some(e=>e.type==='command.rejected'),JSON.stringify(events))
      assert.ok(Math.abs(plane(atLamp.state.actor.p,target.actor.p)-.44)<.003)
    }
    w.load(atLamp)
    w.run({type:'debug.place',id,p:[x+.26,y+.18,z-.64]},'debug')
    w.advance(6);w.run({type:'grab',id});w.advance(6)
    assert.equal(w.actor.dribble?.mode,'auto')
    assert.equal(target.resume(shore()),'upgrade')
    assert.equal(target.actor.held,id)
    assert.deepEqual(target.actor.dribble,w.actor.dribble)
    assert.ok(Math.abs(plane(w.position(id),target.position(id))-.44)<.003)
    const safe=target.save()
    w.advance(30);w.run({type:'dribble',mode:'once',side:1})
    for(let i=0;i<90;i++)if(w.step().some(e=>e.type==='dribble.released'))break
    assert.ok(w.actor.dribble?.cycle?.release!==undefined)
    assert.throws(()=>target.resume(shore()),/changed-clearance/)
    assert.deepEqual(target.save(),safe)
  }finally{w.dispose();target.dispose()}
})

test('street / a ball retains the clearance of its own paving during the free part of a dribble',()=>{
  const w=new World(parent,true),target=new World(now,true)
  const blank=w.save(),id='sport.ball'
  try{
    for(const [x,z,kind] of [[-1124.73,-408.37,'land'],[-1117,-406,'ground']] as const){
      w.load(blank)
      const previous=old.levels(x,z).at(-1)!,current=next.levels(x,z)
      assert.ok(previous.id.startsWith('surface.'+kind+'.'))
      assert.match(current.at(-1)!.id,/^surface\.relief-kerb\./)
      assert.ok(!current.some(r=>r.id===previous.id))
      const amount=current.at(-1)!.y-previous.y
      w.run({type:'visit',p:[x,previous.y+.013,z],yaw:0})
      w.advance(15)
      w.run({type:'debug.place',id,p:[x+.26,previous.y+.18,z-.64]},'debug')
      w.advance(6)
      w.run({type:'grab',id})
      w.advance(6)
      assert.equal(w.actor.held,id)
      assert.equal(w.actor.dribble?.mode,'auto')
      assert.equal(target.resume(w.save()),'upgrade')
      assert.equal(target.actor.held,id)
      assert.ok(Math.abs(target.physics.p(id)[1]-w.physics.p(id)[1]-amount)<.002)
      w.advance(30)
      w.run({type:'dribble',mode:'once',side:1})
      let released=false
      for(let i=0;i<90;i++)if(w.step().some(e=>e.type==='dribble.released')){released=true;break}
      assert.ok(released)
      const [u,h,v]=w.physics.p(id)
      const offset=next.levels(u,v).at(-1)!.y-old.levels(u,v).at(-1)!.y
      if(kind==='land')assert.ok(Math.abs(offset-amount)>.045)
      assert.equal(target.resume(w.save()),'upgrade')
      assert.deepEqual(target.actor.dribble,w.actor.dribble)
      assert.ok(Math.abs(target.physics.p(id)[1]-h-offset)<.001)
      const phases=[]
      for(let i=0;i<110;i++)for(const e of target.step())
        if(e.type==='dribble.bounced'||e.type==='dribble.caught')phases.push(e.type)
      assert.deepEqual(phases,['dribble.bounced','dribble.caught'])
      assert.equal(target.actor.held,id)
    }
  }finally{w.dispose();target.dispose()}
})


test('street / keep the original XZ destinations and move only the shared run-up to the new ramp',()=>{
  const access=next.layers!.relief!.spec.street!.access!
  const addresses=['huashan.lowsteps','huashan.westgarden','huashan.shore']
  assert.deepEqual(now.entities.filter((e,i)=>e.p.some((n,k)=>parent.entities[i].p[k]!==n)).map(e=>e.id),addresses)
  for(const id of addresses){
    const a=parent.entities.find(e=>e.id===id)!,b=now.entities.find(e=>e.id===id)!
    assert.notEqual(a.p[1],b.p[1])
    assert.deepEqual({...b,p:a.p},a)
    assert.equal(plane(a.p,b.p),0)
    assert.ok(Math.abs(next.levels(b.p[0],b.p[2]).at(-1)!.y+.014-b.p[1])<.001)
  }
  const paths=new Set(access.paths)
  assert.equal(paths.size,16)
  assert.equal(parent.paths.length,now.paths.length)
  for(let i=0;i<parent.paths.length;i++){
    const original=parent.paths[i],moved=now.paths[i]
    assert.equal(original.id,moved.id)
    if(!paths.delete(original.id)){
      assert.deepEqual(original,moved)
      continue
    }
    assert.deepEqual(original.points.slice(0,5),access.before.slice(1))
    assert.deepEqual(moved.points.slice(0,4),access.after.slice(1))
    assert.deepEqual(original.points.slice(4),moved.points.slice(4))
    assert.equal(original.destination,moved.destination)
  }
  assert.equal(paths.size,0)
  // Even the last bay must still own the original route. Validation is
  // atomic and cannot partially apply the earlier bays or travel points.
  const source={...parent,paths:structuredClone(parent.paths)}
  source.paths.find(p=>p.id===access.paths.at(-1))!.points[2][0]+=.125
  const saved=source.paths
  assert.throws(()=>applyStreetAccess(source,next),/Stale street waypoints/)
  assert.equal(source.entities,parent.entities)
  assert.equal(source.paths,saved)
})
