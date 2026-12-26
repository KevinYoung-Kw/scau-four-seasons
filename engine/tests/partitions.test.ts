// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {Partitions,registerInstanceDetail,sourceInstance} from '../src/view/partitions'

function build(n:number,software=false){
  const parent=new T.Group(),geometry=new T.BoxGeometry(.4,.5,.4)
  const source=new T.InstancedMesh(geometry,new T.MeshStandardMaterial(),n)
  parent.position.x=-7;source.position.x=10;source.name='bank'
  for(let i=0;i<n;i++){
    source.setMatrixAt(i,new T.Matrix4().makeTranslation(0,0,i===0?-12:i===1?2:i===2?-46:28))
    source.setColorAt(i,new T.Color(i/16,.5,.35))
  }
  parent.add(source)
  const detail={geometry:new T.SphereGeometry(.34),enter:4,leave:5}
  registerInstanceDetail(source,detail)
  const partitions=new Partitions(software,false)
  partitions.add(parent)
  const eye=new T.PerspectiveCamera(56,1.3,.05,150)
  const near=parent.getObjectByName('bank-detail') as T.InstancedMesh|undefined
  const far=parent.getObjectByName('bank-far') as T.InstancedMesh|undefined
  function update(z:number){
    eye.position.set(3,0,z);eye.updateMatrixWorld();partitions.update(eye)
    const ids:number[]=[]
    for(const mesh of [source,near,far])if(mesh){
      assert.equal(sourceInstance(mesh,-1),undefined)
      assert.equal(sourceInstance(mesh,mesh.count),undefined)
      for(let j=0;j<mesh.count;j++){
        const id:number=sourceInstance(mesh,j)!
        ids.push(id)
        const m=new T.Matrix4(),c=new T.Color()
        mesh.getMatrixAt(j,m);m.premultiply(mesh.matrixWorld)
        mesh.getColorAt(j,c)
        assert.equal(c.r,id/16)
        assert.equal(m.elements[12],3)
        assert.equal(m.elements[14],[-12,2,-46][id])
      }
    }
    assert.deepEqual(ids.sort(),[0,1,2])
  }
  parent.updateMatrixWorld(true)
  return {source,near,far,update,detail}
}

test('near/mid/far draws keep exactly one transform, colour and original instance per visible source',()=>{
  const {near,far,update,source}=build(801)
  assert.ok(near&&far)
  update(5.5)
  assert.equal(sourceInstance(near,0),1)
  assert.equal(sourceInstance(source,0),0)
  assert.equal(sourceInstance(far,0),2)
  update(6.7);assert.equal(near.count,1)
  update(7.2);assert.equal(near.count,0)
  update(6.5);assert.equal(near.count,0)
  update(5.8);assert.equal(near.count,1)
})

test('small batches opt in, invalid contracts reject and software keeps the original',()=>{
  const {near,source,update,detail}=build(3)
  update(5.5)
  assert.ok(near&&near.count===1)
  assert.throws(()=>registerInstanceDetail(source,detail),/once/)
  const empty=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshBasicMaterial(),1)
  assert.throws(()=>registerInstanceDetail(empty,{...detail,leave:3}),/hysteresis/)
  assert.throws(()=>registerInstanceDetail(empty,{...detail,geometry:new T.BufferGeometry()}),/static/)
  const low=build(3,true)
  low.update(5.5)
  assert.equal(low.near,undefined)
  assert.equal(low.source.count,3)
})

test('far instances keep their tier through repeated threshold crossings',()=>{
  const {near,far,source,update}=build(801)
  assert(near&&far)
  update(10.9)
  assert.equal(sourceInstance(source,0),0)
  for(const z of [12,11,12.7,11.1]){
    update(z)
    assert.equal(sourceInstance(source,0),0)
  }
  update(14.4)
  for(const z of [12,11,12.7,11.1]){
    update(z)
    assert.equal(sourceInstance(far,0),0)
  }
  update(8.5)
  assert.equal(sourceInstance(source,0),0)
})

test('small strokes survive distance filtering only on flagged signs, with ordinary frustum culling',()=>{
  const group=new T.Group()
  const label=(siteZone:string,keepGlyphs?:unknown)=>{
    const mesh=new T.Mesh(new T.PlaneGeometry(.6,.6,40,40))
    mesh.position.z=-40
    mesh.userData={siteZone,keepGlyphs}
    group.add(mesh)
    return mesh
  }
  const flagged=label('sign',true),plain=label('sign'),shell=label('shell',true),invalid=label('sign','true')
  const partitions=new Partitions(false,false),eye=new T.PerspectiveCamera(56,1,.05,125)
  partitions.add(group)
  eye.updateMatrixWorld();partitions.update(eye)
  assert.equal(flagged.geometry.drawRange.count,40*40*6)
  for(const mesh of [plain,shell,invalid])assert.equal(mesh.geometry.drawRange.count,0)
  eye.rotateY(Math.PI);eye.updateMatrixWorld();partitions.update(eye)
  assert.equal(flagged.geometry.drawRange.count,0)
})

test('continuous surfaces keep their seams through LOD changes and still cull out of view',()=>{
  for(const software of [false,true]){
    const group=new T.Group(),parent=new T.Group()
    const cell=(owner:T.Group,flag?:unknown)=>{
      const mesh=new T.Mesh(new T.PlaneGeometry(.6,.6,40,40))
      if(flag!==undefined)mesh.userData.keepSurface=flag
      owner.add(mesh)
      return mesh
    }
    group.add(parent)
    parent.userData.keepSurface=true
    const floor=cell(group,true),multi=cell(parent),standard=cell(group),invalid=cell(group,'true'),detail=cell(parent,false)
    const eye=new T.PerspectiveCamera(65,1,.05,200),parts=new Partitions(software,true)
    parts.add(group)
    for(const z of [1.5,37,99,37,1.5]){
      eye.position.z=z;eye.updateMatrixWorld();parts.update(eye)
      for(const mesh of [floor,multi])assert.equal(mesh.geometry.drawRange.count,40*40*6)
      for(const mesh of [standard,invalid,detail])assert.equal(mesh.geometry.drawRange.count,z<2?40*40*6:0)
    }
    eye.position.z=99;eye.rotateY(Math.PI);eye.updateMatrixWorld();parts.update(eye)
    for(const mesh of [floor,multi])assert.equal(mesh.geometry.drawRange.count,0)
    eye.rotateY(-Math.PI);eye.updateMatrixWorld();parts.update(eye)
    for(const mesh of [floor,multi])assert.equal(mesh.geometry.drawRange.count,40*40*6)
  }
})

test('empty index cells suppress the draw, preserve child layers and restore only the original mask',()=>{
  const group=new T.Group(),eye=new T.PerspectiveCamera(56,1,.05,125)
  const mesh=new T.Mesh(new T.PlaneGeometry(4,4,40,40))
  const child=new T.Mesh(new T.BoxGeometry(1,1,1))
  mesh.add(child);group.add(mesh)
  mesh.position.z=-32;mesh.layers.set(3);mesh.layers.enable(5)
  const initial=mesh.layers.mask
  const p=new Partitions(false,false)
  p.add(group)
  for(let i=0;i<3;i++){
    eye.rotation.y=Math.PI;eye.updateMatrixWorld();p.update(eye)
    assert.equal(mesh.geometry.drawRange.count,0)
    assert.equal(mesh.layers.mask,0)
    assert.equal(child.layers.mask,1)
    assert(mesh.visible)
    mesh.visible=false
    eye.rotation.y=0;eye.updateMatrixWorld();p.update(eye)
    assert.equal(mesh.layers.mask,initial)
    assert(mesh.geometry.drawRange.count>0)
    assert(!mesh.visible)
    mesh.visible=true
  }
})

test('a second camera sees the full instance envelope even after the first camera compacted the draw',()=>{
  const group=new T.Group(),eye=new T.PerspectiveCamera(57,1,.05,175)
  const mesh=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshBasicMaterial(),100)
  for(let i=0;i<mesh.count;i++){
    const m=new T.Matrix4().makeScale(.5,1.5,1)
    mesh.setMatrixAt(i,m.setPosition(0,0,i<50?-30:28))
  }
  group.add(mesh)
  const p=new Partitions(false,false)
  p.add(group)
  const full=mesh.boundingSphere!.clone()
  assert(mesh.frustumCulled)
  assert(full.containsPoint(new T.Vector3(0,.75,28.5)))
  assert(full.containsPoint(new T.Vector3(0,0,-30.5)))
  for(const x of [0,Math.PI,0]){
    eye.rotation.y=x;eye.updateMatrixWorld()
    p.update(eye)
    assert.equal(mesh.count,50)
    assert(mesh.boundingSphere!.equals(full))
    assert.equal(sourceInstance(mesh,12),x?62:12)
  }
})
