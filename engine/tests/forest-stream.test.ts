// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import type {SurfaceData} from '../src/content/surface'
import {Forest,type TreeRoot} from '../src/view/forest'
import type {Precipitation} from '../src/view/precipitation'
import type {Sky} from '../src/view/sky'

function grove(compact:boolean,roots:TreeRoot[],survey:TreeRoot[]=[],authored:ConstructorParameters<typeof Forest>[7]=[]){
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(65,1.7,.1,500)
  const index=new Map<number,number[]>()
  survey.forEach(([x,,z],i)=>{
    const key=Math.floor(x/32)*65536+Math.floor(z/32)
    if(!index.has(key))index.set(key,[])
    index.get(key)!.push(6*i)
  })
  const data={shape:{tile:32,trees:survey.length},trees:Float32Array.from(survey.flat()),forest:index,saplings:[]} as unknown as SurfaceData
  const sky={season:'summer',leafTint:new T.Color(),sun:new T.DirectionalLight(),outdoorSun:1,overcast:0} as Sky
  const weather={uniforms:{skyTint:{value:new T.Color()},rainfall:{value:0},wetness:{value:0}}} as Precipitation
  // Only the atlas needs a canvas. The scene, camera, frustum and all
  // instance attributes are the same Three objects used by the renderer.
  const saved=Object.getOwnPropertyDescriptor(globalThis,'document')
  const context=new Proxy({},{get:()=>()=>{}})
  Object.defineProperty(globalThis,'document',{configurable:true,value:{createElement:()=>({getContext:()=>context})}})
  let forest:Forest
  try{forest=new Forest(data,scene,roots,compact,weather,new T.Texture(),{value:new T.Vector4()},authored)}
  finally{
    if(saved)Object.defineProperty(globalThis,'document',saved)
    else Reflect.deleteProperty(globalThis,'document')
  }
  let time=0
  function update(left=-500,right=500,hidden=false){
    const f=new T.Frustum().setFromProjectionMatrix(new T.Matrix4().makeScale(.002,.002,.002))
    f.planes[0].setComponents(-1,0,0,right)
    f.planes[1].setComponents(1,0,0,-left)
    camera.position.y=++time // trigger the visibility pass without changing XZ distance
    camera.updateMatrixWorld()
    forest.update(camera,f,hidden,time,sky)
  }
  const meshes=(tier:number)=>scene.getObjectsByProperty('name','五山 · broad '+tier) as T.InstancedMesh[]
  return {forest,scene,camera,update,meshes}
}

test('forest / immutable instances survive clipping, re-entry and a skipped upload in survey order',()=>{
  for(const compact of [false,true]){
    const row=(x:number):TreeRoot=>[x,0,-94,1,4,0]
    const {forest,update,meshes}=grove(compact,[row(0),row(24),row(48)],[row(72)],
      [{p:[96,0,-94],code:0,radius:1,h:4,white:1.2}])
    update()
    const [wood,leaves]=meshes(2)
    const matrix=wood.instanceMatrix,colour=wood.instanceColor!
    const positions=()=>Array.from({length:wood.count},(_,k)=>matrix.array[16*k+12])
    assert.equal(leaves.instanceMatrix,matrix)
    assert.equal(leaves.instanceColor,colour)
    assert.equal(forest.reach,compact?153:229)
    assert.deepEqual(positions(),[0,24,48,96,72])
    assert.equal(colour.getZ(3),Math.fround(1.2))
    assert.deepEqual(matrix.updateRanges,[{start:0,count:80}])
    assert.deepEqual(colour.updateRanges,[{start:0,count:15}])
    matrix.clearUpdateRanges();colour.clearUpdateRanges()
    const version=matrix.version
    update(-500,500,true)
    assert.ok(!wood.visible&&!leaves.visible)
    update()
    assert.ok(wood.visible&&leaves.visible)
    assert.equal(matrix.version,version)
    assert.equal(forest.grove.windClock.value,3)
    update(-500,80)
    assert.deepEqual(positions(),[0,24,48,72])
    assert.equal(colour.getZ(3),0)
    assert.deepEqual(matrix.updateRanges,[{start:48,count:16}])
    assert.deepEqual(colour.updateRanges,[{start:9,count:3}])
    // A second update precedes the next render. Preserve the pending tail.
    update(38,80)
    assert.deepEqual(positions(),[48,72])
    assert.deepEqual(matrix.updateRanges,[{start:0,count:64}])
    assert.deepEqual(colour.updateRanges,[{start:0,count:12}])
    assert.equal(forest.visible,2)
    assert.equal(leaves.count,2)
    update()
    assert.deepEqual(positions(),[0,24,48,96,72])
  }
})

test('forest / mirror updates reuse their own slots and never overwrite the main shadow tier',()=>{
  const {forest,scene,camera,update,meshes}=grove(false,[[0,0,-4,4,10,0],[0,0,-54,4,10,0],[0,0,49,4,10,0]])
  update()
  const [wood]=meshes(0),near=wood.instanceMatrix
  assert.equal(wood.count,1)
  assert.equal(near.array[14],-4)
  const done=forest.reflection(camera)
  const mirror=scene.getObjectByName('Reflection · crowns')!
  const copy=mirror.children[0] as T.InstancedMesh
  assert.equal(copy.count,1)
  assert.equal(copy.instanceMatrix.array[14],-54)
  assert.ok(mirror.visible)
  done()
  assert.ok(!mirror.visible)
  const version=copy.instanceMatrix.version
  forest.reflection(camera)()
  assert.equal(copy.instanceMatrix.version,version)
  camera.rotateY(Math.PI)
  camera.updateMatrixWorld()
  forest.reflection(camera)()
  assert.equal(copy.instanceMatrix.version,version+1)
  assert.equal(copy.instanceMatrix.array[14],49)
  assert.equal(near.array[14],-4)
  assert.equal(wood.count,1)
})
