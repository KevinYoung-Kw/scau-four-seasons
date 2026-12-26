// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import {Air,beamStrength} from '../src/view/lighting/sunbeams'
import type {Sky} from '../src/view/sky'

test('air follows low sun and moisture, fades to zero under cover and at night',()=>{
  const dry=beamStrength(.21,0,0,.004)
  assert.ok(dry>beamStrength(.88,0,0,.004))
  assert.ok(dry<beamStrength(.21,0,0,.02))
  assert.ok(dry>beamStrength(.21,.63,0,.004))
  assert.ok(dry>beamStrength(.21,0,.7,.004))
  for(const [sun,cloud,roof] of [[-.7,0,0],[.01,0,0],[.4,1,0],[.35,0,1]])
    assert.equal(beamStrength(sun,cloud,roof,.025),0)
})

test('sun volume follows the camera and clears retired or incompatible shadow maps',()=>{
  const air=new Air(),uniforms=air.uniforms
  const camera=new T.PerspectiveCamera(63,1.65,.05,400)
  camera.position.set(-32,7,14)
  camera.lookAt(-56,9,33)
  camera.updateMatrixWorld()
  const sun=new T.DirectionalLight(0xffbe7b,2)
  sun.castShadow=true
  sun.shadow.matrix.makeScale(.016,.016,.002).setPosition(.4,.3,.7)
  const dir=new T.Vector3(1,.26,-.09).normalize()
  const sky={sun,solarDirection:dir,overcast:0,shelter:0,outdoorFog:.01} as Sky
  const bind=()=>air.bind(camera,sky)
  bind()
  assert.equal(uniforms.rayGain.value,0)
  const rt=sun.shadow.map=new T.WebGLRenderTarget(8,8)
  const depth=rt.depthTexture=new T.DepthTexture(8,8)
  bind()
  assert.equal(uniforms.rayGain.value,0)
  depth.compareFunction=T.LessEqualCompare
  bind()
  assert.ok(uniforms.rayGain.value>0)
  assert.equal(uniforms.rayShadow.value,depth)
  assert.ok(uniforms.rayTint.value.equals(sun.color))
  const q=new T.Vector3(1.7,-.6,-8)
  const target=q.clone().applyMatrix4(camera.matrixWorld).applyMatrix4(sun.shadow.matrix)
  assert.ok(q.applyMatrix4(uniforms.rayVolume.value).distanceTo(target)<1e-8)
  assert.ok(uniforms.raySun.value.clone().transformDirection(camera.matrixWorld).distanceTo(dir)<1e-8)
  sun.castShadow=false
  bind()
  assert.equal(uniforms.rayGain.value,0)
  assert.equal(uniforms.rayShadow.value,null)
  sun.castShadow=true
  bind()
  air.bind(camera)
  assert.equal(uniforms.rayGain.value,0)
  assert.equal(uniforms.rayShadow.value,null)
  rt.dispose()
})

test('clear noon leaves shadows clean, while morning rays and mist keep their depth',()=>{
  const clear=beamStrength(.86,0,0,.0016)
  const humid=beamStrength(.86,0,0,.00424)
  assert.ok(clear>0&&clear<humid*.5)
  assert.ok(beamStrength(.21,0,0,.0016)>clear*3)
  assert.equal(beamStrength(.86,.86,0,.003202),0)
  assert.ok(beamStrength(.21,.31,0,.026984)>1)
  let last=0
  for(let i=0;i<=500;i++){
    const gain=beamStrength(.7,0,0,.0016+i*.00005)
    assert.ok(gain>=last-1e-12&&gain-last<.015 || i===0)
    last=gain
  }
})
