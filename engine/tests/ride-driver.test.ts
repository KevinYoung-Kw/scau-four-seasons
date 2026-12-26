// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import * as T from 'three'
import {createAvatar} from '../src/view/avatar'
import {driver,driverProfile} from '../src/view/vehicle/driver.js'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {ready} from '../src/kernel/physics'
import {World} from '../src/kernel/world'
import {actorSample} from '../src/systems/actor'
import {driveLane,driver as lane} from '../scripts/qa/cabin-lane'

await ready()
const campus=compile(loadSources('campus'),'campus')
test('scau-rides / every vehicle binds the actual student, solves both sides and releases its bones',()=>{
  const player=createAvatar(Uint8Array.from(gunzipSync(readFileSync('public/models/player.bin.gz'))).buffer)
  const skin=player.root.getObjectByName('player-skin') as T.SkinnedMesh
  player.root.updateMatrixWorld(true)
  const fleet=campus.entities.filter(e=>e.ride)
  const types=new Map(fleet.map(e=>[e.view?.asset??e.id,e]))
  try{
    for(const e of fleet)assert(driverProfile(e),e.id)
    for(const [key,e] of types){
      const profile=driverProfile(e)!
      if(key.startsWith('f76')){
        const asset='ws'+profile.replaceAll('-','')
        assert.equal(driverProfile({...e,view:{...e.view!,asset}}),profile,asset)
      }
      // Keep the sample vehicle clear of the lane's default side wall.
      const world=driveLane(e,{degrees:0,dir:1,fixture:{
        id:'test.block',name:'end',p:[0,1,-20],body:{mode:'fixed',shape:'box',size:[6,2,.2]}}})
      try{
        const spec=e.ride!,car=new T.Group(),rim=new T.Group()
        car.add(rim)
        rim.position.fromArray(spec.steeringPivot!)
        car.updateMatrixWorld(true)
        const sample=actorSample(world.state)
        assert.equal(sample.vehicleId,lane)
        const before=skin.skeleton.bones.map(b=>b.matrixWorld.clone())
        for(const side of [-1,1]){
          const rig=driver(skin,rim,car,spec,driverProfile(e)!,new Map())
          assert(rig,key)
          for(const kind of ['mount','ride','dismount']){
            const ride=kind==='ride'
            const count=rig.pose({...sample,side,stage:ride?1:.6,inBasket:false,mode:ride?'ride':'transfer'},
              ride?undefined:{kind,progress:.6,remaining:66,reversing:false})
            assert(count>0,key+' '+kind)
            if(ride&&key.startsWith('f76')){
              const bone=(name:string)=>skin.skeleton.getBoneByName(name)!.matrixWorld
              const point=(name:string)=>new T.Vector3().setFromMatrixPosition(bone(name))
              for(const side of ['L','R']){
                const axis=new T.Vector3(0,-1,0).transformDirection(bone('wrist'+side))
                const forearm=point('wrist'+side).sub(point('elbow'+side)).normalize()
                assert(axis.dot(forearm)>.999,key+' wrist '+side)
              }
            }
            for(const bone of skin.skeleton.bones)assert(bone.matrixWorld.elements.every(Number.isFinite),key+' '+bone.name)
            rig.restore()
            for(const [i,b] of skin.skeleton.bones.entries())assert(b.matrixWorld.equals(before[i]),key+' '+b.name)
          }
        }
      }finally{world.dispose()}
    }
  }finally{player.dispose()}
})

test('HN-001 / display only, all four tyres touch the plaza and the open belly is clear',()=>{
  const w=new World(campus,true)
  try{
    assert(!w.defs.get('hn001.lab')?.ride)
    w.run({type:'travel',id:'hn001.start'})
    w.advance(18)
    assert(w.run({type:'ride',id:'hn001.lab'}).some(e=>e.type==='command.rejected'))
    assert(!w.actor.riding&&!w.actor.transition)
    const p=w.physics
    for(const e of campus.entities.filter(e=>e.id.startsWith('hn001.wheel'))){
      const [x,,z]=e.p
      const floor=p.support([x,.13,z],.08,.3,[e.id])
      assert(floor&&Math.abs(.1-floor.y)<.004)
      assert.equal(p.box([x,.41,z],[.03,.03,.03],[]),e.id)
    }
    assert.equal(p.box([87,.52,468],[1,.8,1],[]),null)
    assert.equal(p.box([87,1.54,468],[.04,.04,.04],[]),'hn001.body')
  }finally{w.dispose()}
})
