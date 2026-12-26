// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import {test} from 'node:test'
import * as T from 'three'
import type {PlacedModel} from '../src/content/modelRegions'
import type {SiteCut} from '../src/content/siteCuts'
import {SiteStream} from '../src/view/siteStream'

function record(asset:string,x:number,drop:SiteCut['render'][number]['drop']):PlacedModel{
  const owner={id:asset,name:asset,p:[x,0,0] as [number,number,number]}
  const info={asset,site:asset,sha256:'b'.repeat(64),bounds:[x,0,x,0] as PlacedModel['bounds']}
  const render=[{page:'shared',chunk:0,fragment:0,faces:6,drop,lower:[]}]
  return {...info,owner,entity:owner.id,bytes:128,source:{...info,render}}
}

test('Shared survey chunks survive repeated swaps, disposal and reattachment with widened coordinates',async()=>{
  const scene=new T.Scene(),freed={geometry:0,material:0,map:0}
  const entries=[record('first',0,[[0,1],[2,1]]),record('second',120,[[1,1],[4,2]])]
  const stream=new SiteStream({entries,load:async()=>{
    const map=new T.Texture(),m=new T.MeshBasicMaterial({map}),g=new T.BufferGeometry()
    map.addEventListener('dispose',()=>freed.map++)
    m.addEventListener('dispose',()=>freed.material++)
    g.addEventListener('dispose',()=>freed.geometry++)
    return new T.Group().add(new T.Mesh(g,m),new T.Mesh(g,m))
  }},scene,async()=>()=>{},false,()=>{})
  const original=Float32Array.from({length:90},(_,i)=>i===4?-0:(i-39)*1024.125)
  function attach(){
    const attr=new T.BufferAttribute(original.slice(),3)
    const mesh=new T.Mesh(new T.BufferGeometry().setAttribute('position',attr))
    mesh.userData.parents=new Uint32Array([0,4])
    stream.attach('shared',[{mesh}])
    return attr
  }
  function check(attr:T.BufferAttribute,hidden:number[]){
    const expected=original.slice()
    for(const i of hidden)for(let j=3;j<9;j++)expected[9*i+j]=original[9*i+j%3]
    assert.deepEqual(attr.array,expected)
    assert.equal(stream.metrics.maskBytes,hidden.length*6*original.BYTES_PER_ELEMENT)
  }
  for(let lap=1;lap<=8;lap++){
    const old=attach()
    stream.focus(0,0);await stream.settle()
    check(old,[0,2,6,7])
    stream.focus(60,0);await stream.settle()
    check(old,[0,1,2,4,5,6,7,8,9])
    stream.detach('shared')
    assert.equal(stream.metrics.maskBytes,0)
    const fresh=attach()
    check(fresh,[0,1,2,4,5,6,7,8,9])
    stream.focus(120,0)
    check(fresh,[1,4,5,8,9])
    stream.focus(400,0)
    check(fresh,[])
    assert.equal(old.version,2)
    stream.detach('shared')
    assert.equal(scene.children.length,0)
    assert.equal(stream.metrics.residentSourceBytes,0)
    assert.equal(stream.metrics.evicted,2*lap)
    assert.deepEqual(freed,{geometry:2*lap,material:2*lap,map:2*lap})
  }
})
