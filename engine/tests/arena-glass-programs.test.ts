// SPDX-License-Identifier: MIT
import {strict as assert} from 'node:assert'
import test from 'node:test'
import * as T from 'three'
import {glassPrograms} from '../src/view/arena/glassPrograms'
import {facade} from '../src/view/arena/facade'
import {isReflectionReceiver,planarReflection} from '../src/view/reflection'
import {Sky} from '../src/view/sky'

function setup(){
  const scene=new T.Scene(),eye=new T.PerspectiveCamera(60,1,.05,100)
  eye.position.z=5;eye.updateMatrixWorld()
  const node=()=>new T.Mesh(new T.BoxGeometry(),new T.MeshStandardMaterial())
  const glass=node(),cold=node(),outside=new T.Group(),old=node()
  cold.position.z=8 // behind the player, visible only in the glass
  old.position.z=2
  scene.add(glass,cold,old,outside)
  const plane=planarReflection({normal:new T.Vector3(0,0,1),height:0})
  plane.bind(glass)
  const programs=glassPrograms(scene,glass,new T.Vector3(0,0,1),0,o=>o!==outside)
  let calls=0
  const previous=scene.onBeforeRender=()=>{calls++}
  const batches:T.Object3D[][]=[]
  const properties=new WeakSet<T.Material>([old.material])
  const raw={
    getRenderTarget:()=>({}),
    properties,
    compile(batch:T.Group,mirror:T.PerspectiveCamera,world:T.Scene){
      assert.equal(world,scene)
      assert.equal(mirror.position.z,-5)
      assert.equal(scene.onBeforeRender,previous)
      const list:T.Object3D[]=[]
      batch.traverse(o=>{
        assert(o instanceof T.Mesh)
        list.push(o)
        properties.add(o.material)
      })
      batches.push(list)
    }
  }
  function draw(camera=eye){
    scene.updateMatrixWorld()
    scene.onBeforeRender(raw as unknown as T.WebGLRenderer,scene,camera,glass.geometry,glass.material,new T.Group())
  }
  return {node,scene,eye,glass,cold,old,outside,plane,programs,batches,previous,raw,draw,calls:()=>calls}
}

test('glass warms only uncompiled draws inside the mirror and leaves the scene graph intact',()=>{
  const {scene,eye,cold,old,outside,plane,programs,node,draw,batches,calls,previous}=setup()
  const back=node(),hidden=node(),off=node(),other=node(),zero=node(),child=node(),disabled=node()
  back.position.z=-2
  hidden.visible=false
  off.position.x=35
  zero.geometry.setDrawRange(0,0)
  disabled.material.visible=false
  child.layers.disableAll()
  cold.add(child)
  outside.add(node())
  old.add(node())
  scene.add(back,hidden,off,other,zero,disabled)
  plane.bind(other)
  const roots=scene.children.slice()
  programs.schedule(eye,'away')
  assert.equal(scene.onBeforeRender,previous)
  programs.schedule(eye,'approach')
  draw()
  assert.equal(calls(),1)
  assert.deepEqual(batches,[[cold,old.children[0]]])
  assert.equal(cold.parent,scene)
  assert.equal(child.parent,cold)
  assert.deepEqual(scene.children,roots)
  assert.equal(scene.onBeforeRender,previous)
  assert.equal(plane.uniforms.reflectionMap.value,null)
  const streamed=node()
  scene.add(streamed)
  programs.schedule(eye,'approach')
  assert.equal(scene.onBeforeRender,previous)
  programs.schedule(eye,'visible')
  draw()
  assert.deepEqual(batches[1],[streamed])
  programs.schedule(eye,'away')
  programs.schedule(eye,'visible')
  assert.equal(scene.onBeforeRender,previous)
  draw()
  assert.equal(batches.length,2)
  assert.equal(calls(),3)
  programs.dispose();plane.dispose()
})

test('direct arrivals batch on the first draw, skip wrong cameras and cancel unpainted trips',()=>{
  const {programs,plane,eye,draw,scene,previous,batches,glass,calls}=setup()
  programs.schedule(eye,'visible')
  programs.schedule(eye,'away')
  assert.equal(scene.onBeforeRender,previous)
  programs.schedule(eye,'visible')
  draw(eye.clone())
  assert.equal(scene.onBeforeRender,previous)
  assert.equal(batches.length,0)
  glass.visible=false
  programs.schedule(eye,'visible')
  draw()
  assert.equal(batches.length,0)
  glass.visible=true
  programs.schedule(eye,'visible')
  draw()
  assert.equal(batches.length,1)
  assert.equal(calls(),3)
  programs.dispose();plane.dispose()
})

test('disposal removes a queued hook, including when another view wrapped it',()=>{
  const {programs,plane,eye,draw,scene,previous,batches,calls}=setup()
  programs.schedule(eye,'approach')
  const pending=scene.onBeforeRender
  assert.notEqual(pending,previous)
  const later=scene.onBeforeRender=(...args)=>pending.apply(scene,args)
  programs.dispose()
  programs.schedule(eye,'visible')
  assert.equal(scene.onBeforeRender,later)
  draw()
  assert.equal(calls(),1)
  assert.equal(batches.length,0)
  plane.dispose()
})

test('the facade leaves the plaza and low-power views alone, and restores a pending hook when the glass is disposed',()=>{
  for(const [compact,software] of [[false,false],[true,false],[false,true]]){
    const scene=new T.Scene(),root=new T.Group(),wall=new T.Group(),eye=new T.PerspectiveCamera()
    const g=new T.PlaneGeometry(8,4).rotateY(Math.PI)
    g.setAttribute('color',new T.Uint8BufferAttribute(Array(4).fill([14,25,30]).flat(),3,true))
    const glass=new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true}))
    const draw=glass.onBeforeRender,before=scene.onBeforeRender
    wall.name='facade'
    glass.position.set(150,2,511.4);wall.add(glass);root.add(wall);scene.add(root)
    const update=facade(root,new Sky(new T.Scene(),compact),new T.Texture(),new Set(),new T.Group(),
      compact,software,undefined,scene)!
    function move(z:number,forward=true){
      eye.position.set(150,2,z)
      eye.lookAt(150,2,z+(forward?1:-1));eye.updateMatrixWorld()
      update(eye)
    }
    const supported=!compact&&!software
    move(463)
    assert.equal(scene.onBeforeRender,before)
    move(472,false)
    assert.equal(scene.onBeforeRender,before)
    move(472)
    assert.equal(scene.onBeforeRender!==before,supported)
    move(465)
    assert.equal(scene.onBeforeRender,before)
    move(500)
    assert.equal(isReflectionReceiver(glass),supported)
    assert.equal(scene.onBeforeRender!==before,supported)
    glass.material.dispose()
    assert.equal(scene.onBeforeRender,before)
    assert.equal(glass.onBeforeRender,draw)
    assert(!isReflectionReceiver(glass))
  }
})
