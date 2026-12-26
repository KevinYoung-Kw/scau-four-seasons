// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {gzipSync} from 'node:zlib'
import * as T from 'three'
import type {PlacedModel} from '../src/content/modelRegions'
import {SiteStream} from '../src/view/siteStream'
import {distantSite} from '../src/view/siteSilhouettes'
import data from '../src/view/siteSilhouettes.json'

function record(asset:keyof typeof data):PlacedModel{
  const entry=data[asset],{owner,p,sha256}=entry
  const survey='survey'in entry?entry.survey:undefined
  const s={asset,site:survey?.site??asset,sha256,bounds:[0,0,1,1] as PlacedModel['bounds']}
  const render=survey?.pages.map((page,i)=>{
    const n=i===0?survey.faces-survey.pages.length+1:1
    return {page,chunk:0,fragment:0,faces:n,drop:[[0,n] as [number,number]],lower:[]}
  })??[]
  return {...s,owner:{id:owner,name:asset,p:[p[0],p[1],p[2]]},entity:owner,source:{...s,render},bytes:123}
}
function layer(){
  return {stage:new T.Group(),material:new T.ShaderMaterial(),reach:153}
}

test('Landmarks / small verified geometry uses the campus material and never owns collision or picking',()=>{
  let sourceBytes=0
  for(const id of Object.keys(data) as (keyof typeof data)[]){
    const glb=readFileSync('public/models/'+id+'.glb.gz')
    sourceBytes+=glb.byteLength
    assert.equal(data[id].sha256,createHash('sha256').update(glb).digest('hex'))
    const target=layer(),r=record(id)
    const outline=distantSite(r,target)!
    outline.update(154,false)
    assert.equal(target.stage.children.length,0)
    outline.update(130,false)
    const [mesh]=target.stage.children
    assert.ok(mesh instanceof T.Mesh)
    assert.equal(mesh.material,target.material)
    assert.equal(mesh.castShadow,false)
    assert.notEqual(mesh.raycast,T.Mesh.prototype.raycast)
    const g=mesh.geometry as T.BufferGeometry
    const ink=g.getAttribute('ink'),p=g.getAttribute('position')
    assert.equal(ink.count,p.count)
    assert.ok(ink.normalized&&ink.itemSize===4&&ink.array instanceof Uint8Array)
    assert.ok(p.itemSize===3&&p.array instanceof Int16Array)
    assert.ok(g.index&&g.index.count%3===0&&g.index.count>=3&&g.index.count<=9500*3)
    for(let i=0;i<g.index.count;i++)assert.ok(g.index.getX(i)<p.count)
    let removed=0,shared=0
    target.material.addEventListener('dispose',()=>shared++)
    g.addEventListener('dispose',()=>removed++)
    outline.update(154,false)
    assert.equal(mesh.visible,false)
    outline.update(151,false)
    assert.equal(target.stage.children[0],mesh)
    outline.update(180,false)
    assert.equal(target.stage.children.length,0)
    assert.equal(removed,1)
    assert.equal(shared,0)
  }
  assert.ok(gzipSync(JSON.stringify(data)).byteLength<sourceBytes*.01)
})

test('Landmarks / no overlap at exchange, no additional loads on a quick return through the eviction band',async()=>{
  const target=layer(),scene=new T.Scene()
  let loads=0
  const stream=new SiteStream({entries:[record('linfeng')],load:async()=>{loads++;return new T.Group()}},
    scene,async()=>()=>{},true,()=>{},target)
  function state(full:number,coarse:number){
    assert.equal(scene.children.length,full)
    assert.equal(target.stage.children.filter(o=>o.visible).length,coarse)
  }
  stream.focus(-91.99,0)
  state(0,1)
  assert.equal(loads,0)
  stream.focus(-54,0)
  state(0,1)
  await stream.settle()
  state(1,0)
  stream.focus(-92,0)
  state(1,0)
  stream.focus(-92.01,0)
  state(0,1)
  stream.focus(-91.99,0)
  state(0,1)
  assert.equal(loads,1)
  stream.focus(-54,0)
  await stream.settle()
  state(1,0)
  stream.focus(-300,0)
  state(0,0)
  assert.equal(target.stage.children.length,0)
})

test('Landmarks / changed source, transform, owner and existing survey fallbacks stay untouched',()=>{
  const r=record('linfeng'),target=layer()
  assert.equal(distantSite({...r,sha256:'0'.repeat(64)},target),undefined)
  assert.equal(distantSite({...r,owner:{...r.owner,id:'another'}},target),undefined)
  assert.equal(distantSite({...r,owner:{...r.owner,yaw:1}},target),undefined)
  assert.equal(distantSite({...r,owner:{...r.owner,p:[23,-1,12]}},target),undefined)
  const row={page:'a',chunk:0,fragment:0,faces:1,drop:[[0,1] as [number,number]],lower:[]}
  assert.equal(distantSite({...r,source:{...r.source,render:[row]}},target),undefined)
  assert.equal(distantSite(r),undefined)
})

test('Landmarks / Huijing sloped plaza keeps the top skin of the tiles above the lawn',()=>{
  const target=layer()
  distantSite(record('huijinggate'),target)!.update(93,false)
  const mesh=target.stage.children[0] as T.Mesh
  const g=mesh.geometry,index=g.index!,points=g.getAttribute('position')
  let up=0,down=0
  const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3()
  for(let i=0;i<index.count;i+=3){
    a.fromBufferAttribute(points,index.getX(i)).applyMatrix4(mesh.matrix)
    b.fromBufferAttribute(points,index.getX(i+1)).applyMatrix4(mesh.matrix)
    c.fromBufferAttribute(points,index.getX(i+2)).applyMatrix4(mesh.matrix)
    if((a.x+b.x+c.x)/3<958.5||(a.y+b.y+c.y)/3>-7)continue
    const area=.5*b.sub(a).cross(c.sub(a)).y
    if(area>0)up+=area
    else down-=area
  }
  // The source tiles and curbs span about 2,400 square metres. Retaining
  // their undersides during simplification drops the plaza into the grass.
  assert.ok(up>2300&&up<2500)
  assert.ok(down<100)
})

for(const id of ['zijingspan','northfield'] as const)test('Landmarks / '+id+' keeps its survey cut across reloads, then restores it past the horizon',async()=>{
  const target=layer(),scene=new T.Scene(),r=record(id)
  const page=r.source.render.at(-1)!.page
  const changed={...r,source:{...r.source,render:r.source.render.slice(1)}}
  assert.equal(distantSite(changed,target),undefined)
  assert.equal(distantSite({...r,site:'other'},target),undefined)
  const stream=new SiteStream({entries:[r],load:async()=>new T.Group()},scene,async()=>()=>{},true,()=>{},target)
  const original=Int16Array.from([0,2,4,1,3,5,6,7,8])
  function attach(){
    const attr=new T.BufferAttribute(original.slice(),3)
    const mesh=new T.Mesh(new T.BufferGeometry().setAttribute('position',attr))
    stream.attach(page,[{mesh}])
    return attr
  }
  let attr=attach()
  stream.focus(-140,0)
  assert.equal(attr.version,1)
  assert.equal(stream.metrics.masked,1)
  assert.deepEqual(attr.array,Int16Array.from([0,2,4,0,2,4,0,2,4]))
  stream.focus(-51,0)
  await stream.settle()
  assert.equal(scene.children.length,1)
  assert.equal(target.stage.children[0].visible,false)
  stream.focus(-99,0)
  assert.equal(scene.children.length,0)
  assert.equal(target.stage.children[0].visible,true)
  assert.equal(attr.version,1)
  stream.detach(page)
  attr=attach()
  assert.equal(attr.version,1)
  stream.focus(-180,0)
  assert.equal(stream.metrics.maskBytes,0)
  assert.equal(stream.metrics.masked,0)
  assert.deepEqual(attr.array,original)
  assert.equal(attr.version,2)
  assert.equal(target.stage.children.length,0)
})

function surveyTriangles(id:'zijingspan'|'northfield',visit:(a:T.Vector3,b:T.Vector3,c:T.Vector3,ink:T.Color)=>void){
  const target=layer()
  distantSite(record(id),target)!.update(92,false)
  const mesh=target.stage.children[0] as T.Mesh,g=mesh.geometry
  const p=g.getAttribute('position'),ink=g.getAttribute('ink'),index=g.index!,color=new T.Color()
  const vertices=Array.from({length:p.count},(_,i)=>new T.Vector3().fromBufferAttribute(p,i).applyMatrix4(mesh.matrix))
  for(let i=0;i<index.count;i+=3){
    const a=index.getX(i),b=index.getX(i+1),c=index.getX(i+2)
    visit(vertices[a],vertices[b],vertices[c],color.fromBufferAttribute(ink,a))
  }
}

test('Landmarks / Zijing keeps a continuous elevated road and separate trellises',()=>{
  // Quarter-metre samples over the five-metre central carriageway. Check
  // height as well as coverage so the structure underneath cannot pass.
  const width=224*4,depth=5*4,top=new Float32Array(width*depth)
  let trellis=0
  surveyTriangles('zijingspan',(a,b,c)=>{
    if(a.y>8.5&&a.z<478&&a.x>480)trellis++
    const x1=(a.x-335)*4,x2=(b.x-335)*4,x3=(c.x-335)*4
    const z1=(a.z-479)*4,z2=(b.z-479)*4,z3=(c.z-479)*4
    const det=(z2-z3)*(x1-x3)+(x3-x2)*(z1-z3)
    if(!det)return
    for(let x=Math.max(0,Math.floor(Math.min(x1,x2,x3)));x<Math.min(width,Math.ceil(Math.max(x1,x2,x3)));x++){
      for(let z=Math.max(0,Math.floor(Math.min(z1,z2,z3)));z<Math.min(depth,Math.ceil(Math.max(z1,z2,z3)));z++){
        const u=((z2-z3)*(x+.5-x3)+(x3-x2)*(z+.5-z3))/det
        const v=((z3-z1)*(x+.5-x3)+(x1-x3)*(z+.5-z3))/det
        if(u<0||v<0||u+v>1)continue
        const i=z*width+x
        top[i]=Math.max(top[i],a.y*u+b.y*v+c.y*(1-u-v))
      }
    }
  })
  assert.ok(top.every(y=>y>3))
  assert.ok(trellis>20)
})

test('Landmarks / north courts keep the three blue playing areas inside the red apron',()=>{
  let blue=0,red=0
  surveyTriangles('northfield',(a,b,c,ink)=>{
    if(a.y<.34||a.y>.39||a.z<235||a.z>264||a.x<603||a.x>662)return
    const area=.5*((b.z-a.z)*(c.x-a.x)-(b.x-a.x)*(c.z-a.z))
    if(ink.b>ink.r*2&&ink.g>ink.r*2)blue+=area
    if(ink.r>ink.b*1.6&&ink.r>ink.g*1.6)red+=area
  })
  assert.ok(blue>980&&blue<1010)
  assert.ok(red>580&&red<620)
})
