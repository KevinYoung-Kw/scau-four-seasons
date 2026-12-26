// SPDX-License-Identifier: MIT
import {strict as assert} from 'node:assert'
import test from 'node:test'
import {Vector3} from 'three'
import {RoadWear} from '../src/view/roadWear'
import {asphalt,slabs} from '../src/view/groundPaint'
import type {Way} from '../src/content/roads'

const way:Way=['test','',5,'service',[[-100,0],[20,0],[72,23]]]
const junction:Way=['test2','',7.2,'residential',[[0,-20],[0,20]]]
function sample(road:RoadWear,x:number,z:number){
  const {roadWear,wearOrigin,wearSpan}=road.uniforms
  const {data,width}=roadWear.value.image
  assert(data)
  const u=Math.floor((x-wearOrigin.value.x)*(width/wearSpan.value)+width*.5)
  const v=Math.floor((z-wearOrigin.value.y)*(width/wearSpan.value)+width*.5)
  return [data[2*(v*width+u)],data[2*(v*width+u)+1]]
}

test('visible wear is locked to a metric street, with shoulder dirt suppressed across junctions',()=>{
  for(const compact of [false,true]){
    const road=new RoadWear([way,junction],compact)
    const eye=new Vector3()
    road.update(eye)
    const map=road.uniforms.roadWear.value
    assert(map.image.data&&map.image.data.byteLength<170000)
    const start=map.version
    const shoulder=sample(road,7,2.5)
    assert(shoulder[1]>97&&shoulder[1]<160)
    assert.equal(sample(road,0,2.5)[1],255)
    assert(sample(road,7,1)[0]>sample(road,7,0)[0]+150)
    assert(sample(road,7,1)[0]>sample(road,7,2.5)[0]+150)
    const patch=(n:number)=>Array.from({length:400},(_,i)=>sample(road,n+i%20*.41,Math.floor(i/20)*.31-3))
    const before=patch(4)
    road.update(eye.set(8,25,7))
    assert.equal(map.version,start)
    road.update(eye.set(12,-22,13))
    assert.equal(map.version,start+1)
    assert.deepEqual(patch(4),before)
    road.update(eye.set(-882,0,1101))
    assert.deepEqual(sample(road,-882,1101),[0,0])
  }
})

test('no passenger-car tread on steps, a trail, a malformed segment, or a map without roads',()=>{
  for(const paths of [[],[['a','',4,'steps',way[4]]],[['a','',5,'footway',way[4]]],
    [['a','',5,'service',[[3,0],[3,0]]]]] as Way[][]){
    const road=new RoadWear(paths,true)
    road.update(new Vector3())
    assert.deepEqual(sample(road,7,1),[0,0])
    assert.equal(road.uniforms.roadWear.value.image.data?.byteLength,2)
  }
  for(const code of [0xd5a24b,0xe5b653,0xb3b1ac,0x48463e,0x273638])assert(!asphalt.includes(code))
  assert(asphalt.includes(0x797b77))
  assert(slabs.includes(0xb5ad99))
})

test('row shifts, reversals and long jumps match cold road textures in both resolutions',()=>{
  const ways:Way[]=[way,junction,['diagonal','',10,'service',[[-120,-100],[160,115],[210,160]]],
    ['south','',8,'residential',[[80,-160],[60,50],[-15,60]]]]
  for(const compact of [false,true]){
    const rolling=new RoadWear(ways,compact)
    for(const [x,z] of [[0,0],[0,16],[0,-16],[16,0],[0,16],[-16,0],[16,-16],[-48,-48],[-32,-48],
      [-48,-48],[0,0],[80,80],[0,0],[96,0],[96,-96],[210,160],[-96,-80],[0,0]]){
      const cold=new RoadWear(ways,compact)
      const eye=new Vector3(x,0,z)
      rolling.update(eye);cold.update(eye)
      assert.deepEqual(rolling.uniforms.roadWear.value.image.data,cold.uniforms.roadWear.value.image.data)
    }
  }
})
