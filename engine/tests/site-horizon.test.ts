// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import {SiteHorizon,siteVisibility} from '../src/view/lighting/siteHorizon'
import {rangeFog} from '../src/view/lighting/rangeFog'
import {VertexLight} from '../src/view/vertexLight'

const make=(small=false,software=false)=>{
  const veil={value:new T.Vector4()},color=new T.Color(0xababab)
  return {horizon:new SiteHorizon(veil,color,small,software),veil,color}
}

test('site horizon / grounds and hall use distance to the full world envelope, including height',()=>{
  for(const [small,cpu,reach] of [[false,false,229],[true,false,153],[true,true,143]] as const){
    const {horizon}=make(small,cpu)
    assert.equal(horizon.reach,reach)
    const root=new T.Group(),mesh=new T.Mesh(new T.BoxGeometry(12,20,40))
    root.position.set(149,5,545)
    root.rotation.y=Math.PI/2
    root.add(mesh)
    const visible=siteVisibility(root,reach)
    // Near/far compaction can hide the entire current draw. A building
    // must still come back when reapproached from either entrance.
    mesh.geometry.setDrawRange(0,0)
    root.visible=false
    const eye=new T.Vector3(149,5,545)
    for(const dir of [-1,1]){
      assert.ok(!visible(eye.set(149,5,545+dir*(6+reach+2.1))))
      assert.ok(visible(eye.set(149,5,545+dir*(6+reach+1.99))))
      assert.ok(visible(eye.set(149+dir*(20+reach+1),5,545)))
    }
    assert.ok(!visible(eye.set(149,15+reach+2.5,545)))
    assert.ok(visible(eye.set(149,15,545)))
  }
})

test('site horizon / preserve the original finish and share live uniforms across repeated materials',()=>{
  const {horizon,veil,color}=make()
  const m=new T.MeshStandardMaterial(),sign=new T.MeshBasicMaterial({fog:false})
  const raw=new T.ShaderMaterial(),unbound=raw.onBeforeCompile
  const source=sign.onBeforeCompile
  let visits=0
  m.customProgramCacheKey=()=> 'authored-variant'
  m.onBeforeCompile=function(s){
    assert.equal(this,m)
    visits++
    s.fragmentShader+='\n// existing finish'
  }
  const root=new T.Group()
  root.add(new T.Mesh(new T.BoxGeometry(),[m,m,sign,raw]))
  root.add(new T.Mesh(new T.BoxGeometry(),m))
  horizon.bind(root)
  const hook=m.onBeforeCompile
  horizon.bind(root)
  assert.equal(m.onBeforeCompile,hook)
  assert.equal(sign.onBeforeCompile,source)
  assert.equal(raw.onBeforeCompile,unbound)
  assert.equal(m.customProgramCacheKey(),'authored-variant-site-horizon')
  const s={...T.ShaderLib.standard,uniforms:{}} as Parameters<typeof hook>[0]
  m.onBeforeCompile(s,{} as T.WebGLRenderer)
  assert.equal(visits,1)
  assert.equal(s.uniforms.veil,veil)
  assert.equal(s.uniforms.siteHorizon.value,color)
  assert.ok(s.fragmentShader.endsWith('// existing finish'))
  assert.ok(s.fragmentShader.includes(rangeFog))
  assert.ok(s.fragmentShader.includes('#include <fog_fragment>'))
  assert.ok(s.vertexShader.includes('#include <fog_vertex>'))
})

test('site horizon / the software path keeps ordinary close-up fog in non-streamed worlds',()=>{
  for(const landscape of [false,true]){
    const g=new T.BoxGeometry()
    g.setAttribute('color',new T.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count*3),3))
    const mesh=new T.Mesh<T.BufferGeometry,T.Material>(g,new T.MeshStandardMaterial({vertexColors:true}))
    new VertexLight(landscape).add(mesh)
    assert.ok(mesh.material instanceof T.ShaderMaterial)
    assert.equal(mesh.material.vertexShader.includes(rangeFog),landscape)
    assert.ok(mesh.material.vertexShader.includes('mist*mist'))
  }
})
