// SPDX-License-Identifier: MIT
import {strict as assert} from 'node:assert'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {gunzipSync} from 'node:zlib'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {WebGLAttributes} from 'three/src/renderers/webgl/WebGLAttributes.js'
import {WebGLGeometries} from 'three/src/renderers/webgl/WebGLGeometries.js'
import {campusInterior} from '../src/adapters/campusInterior'
import data from '../src/adapters/dorm9Indices.json'
import type {PlacedModel} from '../src/content/modelRegions'
import type {WorldDef} from '../src/content/schema'
import {modelHit,registerModel,sourcePrimitive} from '../src/view/modelSource'
import {siteIndices} from '../src/view/siteIndices'
import {SiteStream} from '../src/view/siteStream'

const {asset,sha256}=data,path='models/dorm9.glb.gz'
const def={models:{[asset]:{sha256,path}}} as WorldDef
const hash=(s:string|Buffer)=>createHash('sha256').update(s).digest('hex')
function signed(change:(d:typeof data)=>void){
  const d=structuredClone(data)
  change(d)
  d.checksum=hash(JSON.stringify([d.asset,d.sha256,d.groups,d.corners]))
  return d
}

async function fixture(){
  const compressed=readFileSync('public/'+path)
  assert.equal(hash(compressed),sha256)
  const b=gunzipSync(compressed)
  const glb=await new GLTFLoader().parseAsync(new Uint8Array(b).buffer,'')
  registerModel(asset,glb,false)
  const root=glb.scene,screen={width:1440,height:810}
  root.rotation.y=.25
  root.position.set(920,-5,470)
  const camera=new T.PerspectiveCamera(60,16/9,.05,330)
  camera.position.set(0,1000,0)
  const all:T.InstancedMesh[]=[]
  root.traverse(o=>{
    if(o instanceof T.InstancedMesh){all.push(o);o.castShadow=o.receiveShadow=true}
  })
  campusInterior(root,false)
  const rows=data.groups.map(([node,primitive])=>{
    const mesh=all.find(m=>{
      const r=sourcePrimitive(m)
      return r?.nodeIndex===node&&r.primitive===primitive
    })!
    const {geometry,material,raycast,count,castShadow,visible,instanceMatrix}=mesh
    return {mesh,geometry,material,raycast,count,castShadow,visible,matrices:instanceMatrix.array.slice(),
      index:geometry.index!.array.slice(),bounds:mesh.boundingBox!.clone().applyMatrix4(mesh.matrixWorld)}
  })
  const other=all.filter(m=>!rows.some(r=>r.mesh===m)).map(m=>({mesh:m,geometry:m.geometry,raycast:m.raycast}))
  const install=(d=data)=>siteIndices(root,asset,sha256,d,screen)
  function check(near=true){
    for(const {mesh,geometry,material,raycast,count,castShadow,visible,index,matrices} of rows){
      assert.equal(mesh.geometry===geometry,near)
      assert.equal(mesh.raycast===raycast,near)
      assert.equal(Object.hasOwn(mesh,'raycast'),!near)
      assert.equal(mesh.geometry.attributes,geometry.attributes)
      assert.equal(mesh.geometry.boundingBox,geometry.boundingBox)
      assert.equal(mesh.material,material)
      assert.equal(mesh.count,count)
      assert.equal(mesh.visible,visible)
      assert.equal(mesh.castShadow,castShadow)
      assert.equal(mesh.receiveShadow,true)
      assert.deepEqual(geometry.index!.array,index)
      assert.deepEqual(mesh.instanceMatrix.array,matrices)
    }
    for(const r of other){
      assert.equal(r.mesh.geometry,r.geometry)
      assert.equal(r.mesh.raycast,r.raycast)
    }
  }
  return {root,camera,screen,rows,install,check}
}

// Probe four original faces on three different instances of every primitive.
function picks(rows:Awaited<ReturnType<typeof fixture>>['rows']){
  const ray=new T.Raycaster(),matrix=new T.Matrix4(),tri=new T.Triangle(),hits=[]
  const point=new T.Vector3(),direction=new T.Vector3()
  ray.far=.03
  for(const {mesh,geometry,count,index} of rows){
    const p=geometry.attributes.position
    for(const ordinal of [0,Math.floor(count/2),count-1]){
      mesh.getMatrixAt(ordinal,matrix)
      matrix.premultiply(mesh.matrixWorld)
      for(let j=0;j<4;j++){
        const k=Math.floor(index.length*(.125+.25*j)/3)*3
        tri.a.fromBufferAttribute(p,index[k]).applyMatrix4(matrix)
        tri.b.fromBufferAttribute(p,index[k+1]).applyMatrix4(matrix)
        tri.c.fromBufferAttribute(p,index[k+2]).applyMatrix4(matrix)
        tri.getNormal(direction)
        tri.getMidpoint(point)
        ray.set(point.addScaledVector(direction,.006),direction.negate())
        const h=ray.intersectObject(mesh,false)[0]
        assert.ok(h?.face)
        const model=modelHit(def,mesh,{face:h.face,faceIndex:h.faceIndex,instanceId:h.instanceId})
        assert.ok(model?.glb.sourceId&&model.glb.face!==undefined)
        assert.equal(model.glb.level,'source')
        hits.push({model,point:h.point.toArray(),distance:h.distance,face:h.faceIndex,normal:h.normal?.toArray()})
      }
    }
  }
  return hits
}

test('Static site / one draw per group, exact source picks and zoom-aware hysteresis',async()=>{
  const {rows,install,check,camera,screen}=await fixture()
  const original=picks(rows)
  assert.equal(original.length,300)
  const frame=install()!
  assert.ok(frame)
  assert.equal(install(),undefined)
  check()
  frame(camera)
  check(false)
  let main=0,shadow=0
  for(const {mesh,geometry,count,castShadow} of rows){
    const ids=mesh.geometry.index!
    assert.ok(ids.count<geometry.index!.count&&ids.count%3===0)
    assert.ok(ids.array.every(v=>v<geometry.attributes.position.count))
    const saved=count*(geometry.index!.count-ids.count)/3
    main+=saved
    if(castShadow)shadow+=saved
  }
  assert.deepEqual([main,shadow],[230532,95468])
  assert.deepEqual(picks(rows),original)
  const {mesh,bounds,geometry}=rows[0],far=mesh.geometry
  const move=(distance:number)=>{
    bounds.getCenter(camera.position)
    camera.position.y=bounds.max.y+distance
    frame(camera)
    return mesh.geometry
  }
  assert.equal(move(37),far)
  assert.equal(move(35.99),geometry)
  assert.equal(move(41.39),geometry)
  assert.equal(move(41.41),far)
  camera.zoom=3;camera.updateProjectionMatrix()
  assert.equal(move(42),geometry)
  camera.zoom=1;camera.updateProjectionMatrix()
  assert.equal(move(42),far)
  screen.width=4800
  assert.equal(move(42),geometry)
  screen.width=1440
  assert.equal(move(42),far)
  screen.height=0
  frame(camera)
  check()
  assert.deepEqual(picks(rows),original)
  mesh.dispose()
})

test('Static site / bad recipes, stale registrations and incomplete groups leave the entire source intact',async()=>{
  const {root,screen,rows,install,check,camera}=await fixture()
  assert.equal(siteIndices(root,'elsewhere',sha256,data,screen),undefined)
  assert.equal(siteIndices(root,asset,'0'.repeat(64),data,screen),undefined)
  for(const d of [
    {...data,checksum:'0'.repeat(64)},
    {...data,corners:data.corners.slice(4)},
    signed(r=>{r.corners='?'}),
    signed(r=>{r.groups[24]=r.groups[0]}),
    signed(r=>{r.groups[24][5]++}),
    signed(r=>{r.groups[24][7]--}),
    signed(r=>{r.groups[24][4]++}),
    signed(r=>{r.corners=r.corners.slice(0,-4)}),
    signed(r=>{r.corners='////////'+r.corners.slice(8)})
  ])assert.equal(install(d),undefined)
  const {mesh,geometry}=rows[24],index=geometry.index!
  geometry.setIndex(index.clone())
  assert.equal(install(),undefined)
  geometry.setIndex(index)
  mesh.count--
  assert.equal(install(),undefined)
  mesh.count++
  check()
  const failure=()=>{assert.equal(mesh.geometry,geometry);throw Error('pick failed')}
  mesh.raycast=failure
  const frame=install()!
  frame(camera)
  const far=mesh.geometry
  assert.notEqual(far,geometry)
  assert.throws(()=>mesh.raycast(new T.Raycaster(),[]),/pick failed/)
  assert.equal(mesh.geometry,far)
  mesh.dispose()
  assert.equal(mesh.raycast,failure)
  Reflect.deleteProperty(mesh,'raycast')
  frame(camera)
  check()
})

// Exercise Three's actual buffer registry without a GPU. Only the low-level
// GL calls and VAO release are stubs. Include groups never drawn up close.
function buffers(){
  const live=new Set<WebGLBuffer>(),memory={geometries:0}
  const gl={
    createBuffer(){const buffer={};live.add(buffer);return buffer},
    deleteBuffer(buffer:WebGLBuffer){assert.ok(live.delete(buffer))},
    bindBuffer(){},bufferData(){}
  } as unknown as WebGLRenderingContext
  const attributes=new WebGLAttributes(gl)
  // Three r187 accepts a fourth argument for binding states.
  const geometries:WebGLGeometries=Reflect.construct(WebGLGeometries,[gl,attributes,{memory},{releaseStatesOfGeometry(){}}])
  function draw(mesh:T.InstancedMesh){
    const geometry=geometries.get(mesh,mesh.geometry)
    geometries.update(geometry)
    attributes.update(geometry.index!,gl.ELEMENT_ARRAY_BUFFER)
  }
  return {live,memory,draw}
}

for(const cancel of [false,true])test('Static site / '+(cancel?'abandoned stage':'eviction')+' releases both index levels once',async()=>{
  const {root,rows,camera,install,check}=await fixture()
  const bounds:PlacedModel['bounds']=[-1,-1,1,1]
  const site={asset,site:'site',sha256,bounds}
  const entry:PlacedModel={...site,source:{...site,render:[]},entity:asset,bytes:100,owner:{id:asset,name:asset,p:[0,0,0]}}
  const scene=new T.Scene(),sources=new Set(rows.map(r=>r.geometry)),gpu=buffers()
  let originals=0,extras=0
  for(const g of sources)g.addEventListener('dispose',()=>originals++)
  const stream=new SiteStream({entries:[entry],load:async()=>root},scene,async()=>{
    const frame=install()!
    for(let i=0;i<rows.length;i+=2)gpu.draw(rows[i].mesh)
    frame(camera)
    for(const {mesh} of rows){
      gpu.draw(mesh)
      const far=mesh.geometry
      assert.ok(!sources.has(far))
      far.addEventListener('dispose',()=>{assert.equal(far.attributes,mesh.geometry.attributes);extras++})
    }
    assert.ok(gpu.live.size>25&&gpu.memory.geometries>25)
    if(cancel)stream.focus(200,0)
    return frame
  },false,()=>{})
  stream.focus(0,0)
  await stream.settle()
  assert.equal(stream.metrics.failed,0)
  if(!cancel){
    assert.equal(scene.children[0],root)
    stream.update(camera)
    check(false)
    assert.equal(extras+originals,0)
    stream.focus(200,0)
  }
  assert.equal(cancel?stream.metrics.cancelled:stream.metrics.evicted,1)
  assert.equal(scene.children.length,0)
  assert.equal(originals,sources.size)
  assert.equal(extras,25)
  assert.equal(gpu.live.size,0)
  assert.equal(gpu.memory.geometries,0)
  check()
  for(const {mesh} of rows)mesh.dispose()
  assert.equal(extras,25)
})
