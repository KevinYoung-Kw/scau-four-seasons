// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import {cornerScale,screenProjection} from '../src/view/projection'

test('phone framing, a view offset and zoom keep contact, reflection and sun rays registered',()=>{
  const eye=new T.PerspectiveCamera(54,800/1100,.028,510)
  const focal=new T.Vector2(),principal=new T.Vector2()
  for(const cropped of [false,true])for(const offset of [0,6,-2.2])for(const zoom of [1,1.65]){
    eye.filmOffset=offset;eye.zoom=zoom
    if(cropped)eye.setViewOffset(1030,1270,155,125,800,1100)
    eye.updateProjectionMatrix()
    screenProjection(eye,focal,principal)
    const reach=Math.max(...[-1,1].flatMap(x=>[-1,1].map(y=>new T.Vector3(x,y,-1).unproject(eye).length())))
    assert.ok(Math.abs(cornerScale(eye)*eye.near-reach)<1e-10,'near plane sweep mismatch')
    for(const [u,v,z] of [[0,0,1],[.5,.5,20],[.96,.13,51],[.03,.98,2.17]]){
      const x=u*2-1,y=v*2-1
      const expected=new T.Vector3(x,y,0).unproject(eye)
      expected.multiplyScalar(-z/expected.z)
      const p=new T.Vector3((x+principal.x)*focal.x*z,(y+principal.y)*focal.y*z,-z)
      assert.ok(p.distanceTo(expected)<1e-10,'inverse projection mismatch')
      const projected=new T.Vector2(.5-.5*(principal.x+expected.x/focal.x/expected.z),
        .5-.5*(principal.y+expected.y/focal.y/expected.z))
      assert.ok(projected.distanceTo(new T.Vector2(u,v))<1e-10,'reflection mismatch')
    }
  }
})
