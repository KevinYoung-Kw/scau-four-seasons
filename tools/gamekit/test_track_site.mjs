// SPDX-License-Identifier: MIT
// Test the installed module graph, including sharing a single simulation
// registry across bundles. Ordinary source-only CI has no campus meshes.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import test from 'node:test'

const folder=process.env.WUSHAN_TEST_TRACK
test('installed physics lab reuses verified campus assets and drives every rig',{skip:!folder},async t=>{
  const data=JSON.parse(readFileSync(join(folder,'models.json'),'utf8'))
  const entry=name=>import(pathToFileURL(join(folder,name+'.mjs')))
  const {Vehicle,dt,registerFleet}=await entry('vehicle')
  const {Run,courseStart}=await entry('run')
  const {CollisionWorld}=await entry('world')
  const {box}=await entry('boundary')
  const {useTruss}=await entry('truss')
  if(process.env.WUSHAN_TEST_SOLVER==='truss')
    useTruss(new WebAssembly.Module(readFileSync(join(folder,'space.wasm'))))
  assert.equal(data.schema,3)
  assert.deepEqual(new Set(Object.values(data.models)),new Set(Object.keys(data.files)))
  for(const [key,path] of Object.entries(data.models)){
    assert.match(path,/^(models|track)\/[a-zA-Z0-9_.-]+\.gz$/)
    const bytes=readFileSync(join(folder,'..',path))
    assert.equal(bytes.length,data.files[path].bytes,key)
    assert.equal(createHash('sha256').update(bytes).digest('hex'),data.files[path].sha256,key)
  }
  registerFleet(data.vehicles)
  const rigs=new Set(Object.values(data.ids))
  assert.deepEqual(rigs,new Set(['formula',...data.vehicles.map(v=>v.id)]))
  const world=new CollisionWorld({height:()=>0,walls:box(0,20,10,1,0,1.25)})
  const first=world.add(new Vehicle('formula',0,0))
  const last=world.add(new Vehicle('formula',0,11),{sleep:true})
  first.setSpeed(56/3.6)
  for(let i=0;i<Math.round(2/dt);i++)world.step()
  assert.ok(first.damage>0&&last.damage>0)
  if(data.su7)rigs.add('su7')
  for(const model of rigs)await t.test(model,()=>{
    for(const [test,wet,seconds] of [[0,false,4],[1,false,3.6],[2,false,5],[2,true,6],[3,false,2.3]]){
      const run=new Run({test,...courseStart(test),model,wet,auto:true,kmh:64,overlap:.5})
      const {car,stats}=run
      let turn=0
      for(let i=0;i<Math.round(seconds/dt);i++){
        run.step({auto:true})
        turn=Math.max(turn,Math.abs(car.rate))
      }
      const context=model+' course='+test+' wet='+wet
      assert.ok([car.s,car.x,car.speed,car.yaw,car.pitch,car.roll,car.damage,turn,stats.peak,stats.dist]
        .every(Number.isFinite),context)
      if(test===0)assert.ok(stats.peak>0&&car.s>12,context)
      if(test===1)assert.ok(turn>.01,context)
      if(test===2)assert.ok(run.brakeStart>=5&&stats.dist>0&&car.speed<5,context)
      if(test===3)assert.ok(stats.firstHit&&car.damage>0,context)
    }
  })
})
