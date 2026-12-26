// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import {profileDraws} from '../src/view/drawProfile'

function rig(){
  const scene=new T.Scene(),eye=new T.PerspectiveCamera(),sun=new T.DirectionalLight()
  scene.add(sun)
  const mirror=new T.PerspectiveCamera(),screen=new T.OrthographicCamera()
  const render={calls:0,triangles:0}
  let reads=0
  const original=(_eye:T.Camera,_scene:T.Scene,_g:T.BufferGeometry,m:T.Material,o:T.Object3D)=>{
    if(!m.visible)return
    render.calls++
    render.triangles+=o instanceof T.InstancedMesh?o.count*12:2
  }
  const renderer={renderBufferDirect:original,info:{render},getContext:()=>({readPixels(){reads++}})} as unknown as T.WebGLRenderer
  const mat=new T.MeshBasicMaterial(),unit=new T.PlaneGeometry(),batch=new T.InstancedMesh(new T.BoxGeometry(),mat,15)
  batch.name='windows'
  function draw(camera:T.Camera,o:T.Mesh,m:T.Material=mat){
    renderer.renderBufferDirect(camera,scene,o.geometry,m,o,{start:0,count:6,materialIndex:0})
  }
  return {renderer,scene,eye,render,sun,screen,mirror,draw,batch,unit,original,reads:()=>reads}
}

test('Draw attribution separates shadow, nested mirror and depth probes from the visible asset',()=>{
  const {renderer,scene,eye,sun,mirror,screen,render,draw,batch,unit,original,reads}=rig()
  const surface=new T.Mesh(unit)
  surface.name='pond'
  const report=profileDraws(renderer,scene,eye,()=>{
    draw(sun.shadow.camera,batch)
    draw(mirror,batch)
    draw(eye,surface,new T.ShaderMaterial({colorWrite:false,depthWrite:false}))
    draw(eye,surface)
    draw(eye,batch,new T.MeshBasicMaterial({visible:false}))
    draw(screen,surface)
  })
  assert.equal(renderer.renderBufferDirect,original)
  assert.equal(reads(),1)
  assert.deepEqual(report.rows.map(r=>[r.node,r.instances,r.triangles]),[['windows',15,180],['pond',1,2]])
  assert.deepEqual(report.passes.map(b=>[b.pass,b.triangles]),[
    ['shadow',180],['reflection',180],['probe',2],['main',2],['composite',2]])
  assert.equal(report.passes.reduce((n,p)=>n+p.triangles,0),render.triangles)
  assert.equal(report.passes.reduce((n,p)=>n+p.draws,0),render.calls)
})
test('A failed diagnostic draw never installs a hook or forces a read on subsequent gameplay frames',()=>{
  const {renderer,scene,eye,batch,draw,original,reads}=rig()
  assert.throws(()=>profileDraws(renderer,scene,eye,()=>{throw Error('lost render target')}),/lost render target/)
  assert.equal(renderer.renderBufferDirect,original)
  draw(eye,batch)
  assert.equal(reads(),0)
})
