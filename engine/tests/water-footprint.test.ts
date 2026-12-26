// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import * as T from 'three'
import type {Entity} from '../src/content/schema'
import {WaterField} from '../src/content/water'
import {mirrorView} from '../src/view/reflection'
import {WaterFootprint} from '../src/view/water/footprint'

function surface(points:number[]){
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.BufferAttribute(Float32Array.from(points),3))
  g.computeBoundingBox()
  return g
}
function site(x:number,y:number,z:number,w=.1,h=.1,d=.1){
  const o=new T.Mesh(new T.BoxGeometry(w,h,d),new T.MeshStandardMaterial())
  o.geometry.computeBoundingBox()
  o.userData.siteZone='structure'
  o.position.set(x,y,z);o.updateMatrixWorld()
  return o
}

test('water / the avenue pond excludes dorm 9 only in its reflection and keeps the opposite shore',()=>{
  const survey:Entity[]=JSON.parse(readFileSync('content/campus/hydrology.json','utf8'))
  const pond=new WaterField(survey).bodies.find(b=>b.id==='campus.water.p854.p425')!
  const g=surface(pond.faces.flat(2))
  const eye=new T.PerspectiveCamera(56,16/9,.1,330),mirror=new T.PerspectiveCamera()
  eye.position.set(832.907,-2.062,484.09)
  eye.lookAt(932.907,-20.412,484.09)
  eye.updateMatrixWorld()
  assert.ok(mirrorView(eye,mirror,pond.faces[0][0][1],new T.Matrix4()))
  const dorm=site(921.39,3.893,462.798,47.418,25.862,34.982)
  const whole=new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(
    mirror.projectionMatrix,mirror.matrixWorldInverse))
  assert.ok(whole.intersectsObject(dorm))
  const footprint=new WaterFootprint()
  const restore=footprint.prepare(mirror,g,new T.Vector2(1/640,1/360))
  assert.equal(footprint.include(dorm),false)
  assert.equal(footprint.include(site(883,-8,442)),true)
  assert.equal(dorm.visible,true)
  restore()
  assert.equal(footprint.include(dorm),true)
  // A different water surface must get a fresh sampling area on the next pass.
  const toward=surface([906,-10.88,465,907,-10.88,466,905,-10.88,463])
  footprint.prepare(mirror,toward,new T.Vector2(1/640,1/360))
  assert.equal(footprint.include(dorm),true)
})

test('water / an offscreen shoreline cannot reserve a reflection with its empty bounding-box corner',()=>{
  const view=new T.PerspectiveCamera(90,1,.04,330)
  const frustum=new T.Frustum().setFromProjectionMatrix(view.projectionMatrix)
  const f=new WaterFootprint()
  const outside=surface([4.3,0,-4,6.3,0,-6,5.4,0,-5])
  assert.ok(frustum.intersectsBox(outside.boundingBox!))
  assert.equal(f.inView(frustum,outside),false)
  assert.equal(f.inView(frustum,surface([4.01,0,-4,6.3,0,-6,5.4,0,-5])),true)
  assert.equal(f.inView(frustum,surface([3.98,0,-4,6.3,0,-6,5.4,0,-5])),true)
  assert.equal(f.inView(frustum,surface([-3,0,-2,3,0,-2,0,0,1])),true)
})

test('water / wave displacement and the coarsest mip survive wide, portrait and shifted projections',()=>{
  const f=new WaterFootprint()
  for(const aspect of [16/9,.55]){
    const eye=new T.PerspectiveCamera(70,aspect,.04,330)
    eye.setViewOffset(1100*aspect,1100,105*aspect,40,900*aspect,900)
    eye.updateMatrixWorld()
    const p=eye.projectionMatrix.elements,texel=new T.Vector2(1/640,1/359)
    const far=surface([-.01,0,-40,.01,0,-40,.01,0,-39])
    const near=surface([-.01,0,-2,.01,0,-2,.01,0,-1.9])
    const at=(u:number,v=0)=>site(160*u/p[0],160*v/p[5],-80)
    f.prepare(eye,far,texel)
    for(const side of [-1,1]){
      assert.equal(f.include(at(side*.074)),true)
      assert.equal(f.include(at(0,side*.112)),true)
      assert.equal(f.include(at(side*.112)),false)
    }
    f.prepare(eye,near,texel)
    assert.equal(f.include(at(.112)),true)
    assert.equal(f.include(at(-.30)),false)
    f.prepare(eye,far,new T.Vector2(1/32,1/18))
    assert.equal(f.include(at(-.30)),true)
    f.prepare(eye,surface([-.01,0,-4,.01,0,-4,0,0,1]),texel)
    assert.equal(f.include(at(.30)),true)
  }
})

test('water / only bounded static site leaves can be removed, with all instance placements considered',()=>{
  const f=new WaterFootprint(),eye=new T.PerspectiveCamera(90,1,.1,300)
  f.prepare(eye,surface([-.1,0,-12,.1,0,-12,.1,0,-11]),new T.Vector2(1/640,1/360))
  const o=site(45,0,-70)
  assert.equal(f.include(o),false)
  o.frustumCulled=false
  assert.equal(f.include(o),true)
  o.frustumCulled=true
  const instance=new T.InstancedMesh(o.geometry,o.material,2)
  instance.userData.siteZone='structure'
  instance.setMatrixAt(0,o.matrixWorld)
  instance.setMatrixAt(1,new T.Matrix4().makeTranslation(0,0,-70))
  instance.computeBoundingBox();instance.count=1
  assert.equal(f.include(instance),true)
  o.add(instance)
  assert.equal(f.include(o),true)
  o.remove(instance)
  o.material.displacementMap=new T.Texture()
  assert.equal(f.include(o),true)
  o.material.displacementMap=null
  delete o.userData.siteZone
  assert.equal(f.include(o),true)
  o.userData.siteZone='structure';o.geometry.boundingBox=null
  assert.equal(f.include(o),true)
})
