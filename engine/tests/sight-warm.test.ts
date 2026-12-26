// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import {Group,Mesh,MeshStandardMaterial,SkinnedMesh,Texture,Vector3,type Material} from 'three'
import {Sightlines} from '../src/view/sightlines'
import type {Vec} from '../src/content/schema'

const eye=new Vector3(0,1.75,4),hero:Vec=[0,0,0]
function actor(id:string,x:number){
  const root=new Group(),map=new Texture(),source=new MeshStandardMaterial({map})
  const skin=new SkinnedMesh(undefined,source),kit=new Mesh(undefined,[source,source])
  const hidden=new Mesh()
  root.name=id;root.position.set(x,0,2)
  hidden.visible=false
  root.add(skin,kit,hidden)
  return {root,skin,source,map,kit}
}
function fixture(){
  const pass=new Sightlines(),compiled:Group[]=[],freed:Material[]=[]
  const warm=(group:Group)=>{
    compiled.push(group)
    const material=(group.children[0] as Mesh).material as Material
    material.addEventListener('dispose',()=>freed.push(material))
  }
  const draw=(dt:number,...roots:Group[])=>{
    pass.begin(dt,warm)
    for(const root of roots)pass.apply(root,eye,hero,false,dt)
  }
  return {pass,compiled,freed,draw}
}

test('A single nearby walker keeps the exact first-turn and return-turn shader copies without changing ordinary draws',()=>{
  const {pass,compiled,freed,draw}=fixture()
  const {root,skin,kit,source,map}=actor('one',2),other=actor('two',4)
  draw(.02,other.root,root);pass.end()
  assert.equal(compiled.length,1)
  const [body,hat]=compiled[0].children
  assert.equal(compiled[0].children.length,2)
  assert.ok(body instanceof SkinnedMesh&&hat instanceof Mesh)
  const variant=body.material as MeshStandardMaterial
  assert.equal(body.geometry,skin.geometry)
  assert.equal(variant.map,map)
  assert.notEqual(variant,source)
  const layer=(hat.material as Material[])[0]
  assert.notEqual(layer,variant)
  assert.equal((hat.material as Material[])[1],layer)
  assert.equal(skin.material,source)
  assert.equal(skin.parent,root)
  for(let lap=0;lap<3;lap++){
    root.position.x=0;draw(.02,root,other.root)
    assert.equal(skin.material,variant)
    assert.equal(kit.material[1],layer)
    assert.equal(other.skin.material,other.source)
    pass.end()
    root.position.x=2;draw(4.3,root,other.root)
    assert.equal(skin.material,source)
    pass.end()
  }
  assert.equal(compiled.length,1)
  assert.equal(freed.length,0)
  draw(.02);pass.end()
  assert.deepEqual(freed,[variant])
  pass.dispose()
  assert.equal(freed.length,1)
})

test('Nearby selection resists jitter and releases detached, distant, reassigned and disposed material sources',()=>{
  const {pass,compiled,freed,draw}=fixture()
  const a=actor('one',2),b=actor('two',2.1)
  draw(.02,a.root,b.root);pass.end()
  b.root.position.x=1.95
  draw(.02,b.root,a.root);pass.end()
  assert.equal(compiled.length,1)
  b.root.position.x=.7
  draw(.02,b.root,a.root);pass.end()
  assert.equal(compiled.length,2)
  assert.equal(freed.length,1)
  b.root.name='three'
  draw(.02,b.root);pass.end()
  assert.equal(compiled.length,3)
  assert.equal(freed.length,2)
  b.source.dispose()
  assert.equal(freed.length,3)
  b.root.position.x=8
  draw(.02,b.root);pass.end()
  assert.equal(compiled.length,3)
  draw(.02,a.root);pass.end()
  a.root.position.x=8
  draw(.02,a.root);pass.end()
  assert.equal(freed.length,4)
  a.root.position.x=2
  draw(.02,a.root)
  pass.dispose()
  assert.equal(compiled.length,4)
})

test('Active masks, first-person hiding and horizon fades do not schedule competing warmups',()=>{
  const {pass,compiled,draw}=fixture()
  const {root,skin,source}=actor('one',0)
  draw(.02,root)
  assert.notEqual(skin.material,source)
  pass.end()
  assert.equal(compiled.length,0)
  root.position.z=4
  pass.begin(.02);pass.apply(root,eye,hero,true,.02)
  assert.equal(root.visible,false)
  pass.end()
  assert.equal(root.visible,true)
  pass.begin(.02);pass.horizon(root,80,100)
  assert.notEqual(skin.material,source)
  pass.end()
  assert.equal(skin.material,source)
  assert.equal(compiled.length,0)
  pass.dispose()
})

test('An interrupted warm pass releases all copies and keeps normal turn masking available',()=>{
  const pass=new Sightlines(),{root,kit,skin,source}=actor('one',2)
  let attempts=0,disposed=0
  const prepare=(group:Group)=>{
    attempts++
    for(const part of group.children){
      const m=(part as Mesh).material
      const layer=Array.isArray(m)?m[0]:m
      layer.addEventListener('dispose',()=>disposed++)
    }
    throw Error('compile unavailable')
  }
  for(let i=0;i<3;i++){
    pass.begin(.02,prepare);pass.apply(root,eye,hero,false,.02);pass.end()
  }
  assert.equal(attempts,1)
  assert.equal(disposed,2)
  assert.equal(kit.material[0],source)
  root.position.x=0
  pass.begin(.02,prepare);pass.apply(root,eye,hero,false,.02)
  assert.notEqual(skin.material,source)
  pass.dispose()
  assert.equal(skin.material,source)
  assert.equal(kit.material[0],source)
})
