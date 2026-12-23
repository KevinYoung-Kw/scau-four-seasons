// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {gunzipSync} from 'node:zlib'
import * as T from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {measureTyres} from '../src/adapters/tyres'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {right} from '../src/kernel/math'
import {cornerSteer,hubX} from '../src/systems/cabin'
import {toVehicle} from '../src/systems/riding'
import {tyreSection} from '../src/systems/tyreSection'
import {designs} from '../scripts/qa/vehicle-designs'

const campus=compile(loadSources('campus'),'campus')
const rigs=designs(campus.entities).filter(e=>e.ride?.cabin&&!e.ride.cabin.trike)
const keys=['wheelFL','wheelFR','wheelRL','wheelRR']
type Spec=Parameters<typeof measureTyres>[0]
const read=(asset:string):Spec=>JSON.parse(readFileSync('content/vehicles/'+asset+'.json','utf8'))

test('each of the four sections is measured independently, bad dimensions name the wheel',()=>{
  assert(rigs.length>0)
  const s=read(rigs[0].view!.asset!)
  const original=measureTyres(s,'car'),part=s.parts.wheelRL
  part.box.min[0]-=.012
  part.box.size[0]+=.012
  const altered=measureTyres(s,'car')
  assert.deepEqual(altered.filter((_,i)=>i!==2),original.filter((_,i)=>i!==2))
  assert(Math.abs(altered[2].width-original[2].width-.012)<1e-8)
  assert(Math.abs(altered[2].outset-original[2].outset-.006)<1e-8)
  part.box.min[1]-=.01
  assert.throws(()=>measureTyres(s,'car'),/car .*wheelRL/)
  part.box.min[1]+=.01
  part.pivot[2]-=.03
  assert.throws(()=>measureTyres(s,'car'),/car .*wheelRL/)
})

for(const e of rigs)test(e.id+' / all tyre widths, offsets and steering axes match the actual GLB',async()=>{
  const asset=e.view!.asset!,s=e.ride!,spec=read(asset)
  const bytes=Uint8Array.from(gunzipSync(readFileSync('public/'+campus.models[asset].path)))
  const {scene}=await new GLTFLoader().parseAsync(bytes.buffer,'')
  scene.updateMatrixWorld(true)
  const tyres=s.cabin!.tyres!
  assert.deepEqual(tyres,measureTyres(spec,asset))
  keys.forEach((key,i)=>{
    const nodes:T.Object3D[]=[]
    scene.traverse(o=>{if(o.userData.ws_part===key)nodes.push(o)})
    assert.equal(nodes.length,1,key)
    const box=new T.Box3().setFromObject(nodes[0],true),pivot=nodes[0].getWorldPosition(new T.Vector3())
    // Inspect actual uncompressed vertices. The exported GLB uses quantised positions.
    for(const k of ['min','max'] as const)
      assert(box[k].distanceTo(new T.Vector3(...spec.parts[key].box[k]))<.00005,key+' '+k)
    assert(pivot.distanceTo(new T.Vector3(...spec.parts[key].pivot))<.00005,key+' pivot')
    assert(Math.abs(pivot.x-hubX(s,i))<.001,key+' track')
    const {width,outset}=tyres[i]
    assert(Math.abs(box.max.x-box.min.x-width)<.00005)
    assert(Math.abs((box.max.x+box.min.x)*.5-pivot.x-outset*(i%2?1:-1))<.00005)
    for(const steer of [-.48,0,.48]){
      const section=tyreSection(s,i,.49,.11,-.13,steer)!
      const axle=new T.Vector3(...toVehicle(right(cornerSteer(s,steer,i)),.49,.11,-.13))
      const axis=new T.Vector3(0,1,0).applyQuaternion(new T.Quaternion(...section.rotation))
      assert(axis.distanceTo(axle)<1e-8)
      assert(new T.Vector3(...section.offset).distanceTo(axle.multiplyScalar((i%2?1:-1)*outset))<1e-8)
      assert(Math.abs((section.shape.halfHeight+section.shape.borderRadius)*2-width)<1e-8)
      assert(Math.abs(section.shape.radius+section.shape.borderRadius-(i<2?s.frontRadius??s.wheelRadius:s.wheelRadius))<1e-8)
    }
  })
  const old=structuredClone(s)
  delete old.cabin!.tyres
  assert.equal(tyreSection(old,0,0,0,0,0),undefined)
})
