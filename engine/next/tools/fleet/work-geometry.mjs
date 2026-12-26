// SPDX-License-Identifier: MIT
// The only source-frame operation is baking the scene graph. All subsequent
// analysis sees a flat triangle list with no parent transforms or rig extras.
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'

export const V=(...v)=>new T.Vector3(...v)
export const round=n=>Math.round(n*1e5)/1e5
export const xyz=v=>v.toArray().map(round)
export const hash=b=>createHash('sha256').update(b).digest('hex')
export const mid=b=>b.getCenter(V())
export const span=b=>b.getSize(V())
export function bounds(parts){
  const b=new T.Box3()
  for(const {g} of parts){g.computeBoundingBox();b.union(g.boundingBox)}
  return b
}
export const words=(...nums)=>Buffer.from(new Uint32Array(nums).buffer)
export function glb(doc,bin){
  const text=Buffer.from(JSON.stringify(doc))
  const json=Buffer.concat([text,Buffer.alloc((-text.length)&3,32)])
  return Buffer.concat([words(0x46546c67,2,28+json.length+bin.length,json.length,0x4e4f534a),json,
    words(bin.length,0x004e4942),bin])
}
export function parse(bytes){
  const end=20+bytes.readUInt32LE(12)
  assert.equal(bytes.readUInt32LE(8),bytes.length)
  const doc=JSON.parse(bytes.subarray(20,end))
  const bin=bytes.subarray(end+8)
  return {doc,bin}
}
export async function readShell(bytes,yaw=0){
  const {doc,bin}=parse(bytes)
  const src=structuredClone(doc)
  // Never decode artwork in Node. The output writer retains the compressed
  // image bytes, samplers and original material references verbatim.
  for(const m of src.materials)delete m.pbrMetallicRoughness?.baseColorTexture
  for(const n of src.nodes)delete n.extras
  delete src.asset.extras
  delete src.images;delete src.textures
  const raw=glb(src,bin)
  const {scene,parser}=await new GLTFLoader().parseAsync(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.length),'')
  scene.updateMatrixWorld()
  const parts=[]
  const turn=new T.Matrix4().makeRotationY(yaw)
  scene.traverse(m=>{
    if(!m.isMesh)return
    const source=doc.nodes[parser.associations.get(m).nodes]
    const prim=doc.meshes[source.mesh].primitives
    assert.equal(prim.length,1)
    const material=structuredClone(doc.materials[prim[0].material])
    const g=new T.BufferGeometry()
    for(const [k,attr] of Object.entries(m.geometry.attributes)){
      const data=new Float32Array(attr.count*attr.itemSize)
      for(let i=0;i<attr.count;i++)for(let j=0;j<attr.itemSize;j++)data[i*attr.itemSize+j]=attr.getComponent(i,j)
      g.setAttribute(k==='_ws_pbr'?'_coat':k,new T.BufferAttribute(data,attr.itemSize))
    }
    const n=g.attributes.position.count
    g.setIndex(m.geometry.index?.clone()??new T.BufferAttribute(Uint32Array.from({length:n},(_,i)=>i),1))
    g.applyMatrix4(turn.clone().multiply(m.matrixWorld))
    g.computeBoundingBox()
    parts.push({g,name:source.name,material})
  })
  assert.equal(parts.length,doc.meshes.length)
  return {doc,bin,parts}
}
export async function load(id){
  const source='public/models/'+id+'.glb.gz',input=readFileSync(source)
  const data=await readShell(gunzipSync(input),id==='hn001'?-Math.PI/2:Math.PI)
  const b=bounds(data.parts),centre=mid(b)
  for(const {g} of data.parts)g.translate(-centre.x,-b.min.y,-centre.z)
  bounds(data.parts)
  return {...data,source,sourceSHA256:hash(input)}
}

// Weld only matching positions while finding connected components. Leave
// split normals, paint boundaries, triangle winding and UV seams intact.
export function islands({g}){
  const {position:p,color:c}=g.attributes
  const parent=Int32Array.from({length:p.count},(_,i)=>i),weld=new Map()
  const root=i=>{while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}return i}
  for(let i=0;i<p.count;i++){
    const k=[p.getX(i),p.getY(i),p.getZ(i)].map(n=>Math.round(n*1e5)).join('/')
    if(weld.has(k))parent[i]=weld.get(k)
    else weld.set(k,i)
  }
  const ix=g.index.array
  for(let i=0;i<ix.length;i+=3){
    const r=root(ix[i])
    parent[root(ix[i+1])]=r;parent[root(ix[i+2])]=r
  }
  const sets=new Map()
  for(let i=0;i<p.count;i++){
    const key=root(i)
    if(!sets.has(key))sets.set(key,[])
    const q=V().fromBufferAttribute(p,i);q.i=i
    sets.get(key).push(q)
  }
  return [...sets].map(([key,v])=>{
    const b=new T.Box3().setFromPoints(v)
    return {b,p:mid(b),s:span(b),v,color:c?new T.Color().fromBufferAttribute(c,key).getHexString():''}
  }).sort((a,b)=>b.v.length-a.v.length)
}

// HN-001 is an exhibition model batched by paint, with no axle nodes.
// Split complete islands of the tyre, chevrons, rotating discs and hubs;
// retain the outer fairings, brake housings and yokes on the chassis.
export function recoverDrone(parts){
  const fixed=[],wheels=new Map()
  for(const item of parts){
    const {g,name,material}=item
    if(!['Field rubber','Cleats','Graphite','Fasteners'].includes(name)){
      fixed.push(item);continue
    }
    const group=[]
    for(const {v,p,s} of islands(item)){
      if(name==='Graphite'&&!(p.y<.6&&s.y>.3&&s.y<.4))continue
      if(name==='Fasteners'&&!(p.y<.6&&s.y>.2&&s.y<.28))continue
      assert(Math.abs(p.z)>.9&&Math.abs(p.x)>.65)
      const key='wheel'+(p.z>0?'F':'R')+(p.x>0?'L':'R')
      for(const q of v)group[q.i]=key
    }
    assert.equal(g.index.count,g.attributes.position.count)
    const keep=[]
    for(let i=0;i<g.index.count;i+=3){
      const id=group[i]
      assert(id===group[i+1]&&id===group[i+2])
      if(!id){keep.push(i,i+1,i+2);continue}
      if(!wheels.has(id))wheels.set(id,{position:[],normal:[],color:[],_coat:[]})
      const a=wheels.get(id),m=material.pbrMetallicRoughness
      for(let j=i;j<i+3;j++){
        for(const k of ['position','normal'])a[k].push(...V().fromBufferAttribute(g.attributes[k],j).toArray())
        a.color.push(...m.baseColorFactor.slice(0,3))
        a._coat.push(m.roughnessFactor,m.metallicFactor)
      }
    }
    if(keep.length){
      const shell=new T.BufferGeometry()
      for(const [key,attr] of Object.entries(g.attributes)){
        const values=[]
        for(const j of keep)for(let k=0;k<attr.itemSize;k++)values.push(attr.getComponent(j,k))
        shell.setAttribute(key,new T.Float32BufferAttribute(values,attr.itemSize))
      }
      shell.setIndex(Array.from({length:keep.length},(_,i)=>i))
      fixed.push({name,material,g:shell})
    }
  }
  assert.equal(wheels.size,4)
  for(const [name,streams] of wheels){
    const g=new T.BufferGeometry()
    for(const [k,v] of Object.entries(streams))g.setAttribute(k,new T.Float32BufferAttribute(v,k==='_coat'?2:3))
    g.setIndex(Array.from({length:g.attributes.position.count},(_,i)=>i))
    fixed.push({name,g,material:{doubleSided:true,pbrMetallicRoughness:{roughnessFactor:.8,metallicFactor:.04}}})
  }
  bounds(fixed)
  return fixed
}

export function writeShell(parts,data,copyright){
  const doc={asset:{version:'2.0',generator:'Wushan • measured work fleet',copyright},
    scenes:[{nodes:[]}],scene:0,nodes:[],meshes:[],materials:[],buffers:[],bufferViews:[],accessors:[]}
  const chunks=[]
  let length=0
  const view=(buf,props={})=>{
    const start=length,pad=(-buf.length)&3
    chunks.push(buf,Buffer.alloc(pad))
    length+=buf.length+pad
    return doc.bufferViews.push({buffer:0,byteOffset:start,byteLength:buf.length,...props})-1
  }
  if(data.doc.images){
    doc.textures=data.doc.textures;doc.samplers=data.doc.samplers
    doc.images=data.doc.images.map(image=>{
      const {byteLength,byteOffset=0}=data.doc.bufferViews[image.bufferView]
      return {...image,bufferView:view(data.bin.subarray(byteOffset,byteOffset+byteLength))}
    })
  }
  function attribute(array,componentType,size,props={}){
    const bufferView=view(Buffer.from(array.buffer,array.byteOffset,array.byteLength),{target:size===1?34963:34962})
    return doc.accessors.push({bufferView,componentType,type:size===1?'SCALAR':'VEC'+size,count:array.length/size,...props})-1
  }
  for(const {name,g,material} of parts){
    const attributes={}
    for(const [key,a] of Object.entries(g.attributes)){
      const code={position:'POSITION',normal:'NORMAL',color:'COLOR_0',uv:'TEXCOORD_0',_coat:'_COAT'}[key]
      assert(code)
      assert(a.array.every(Number.isFinite))
      if(key==='color'||key==='_coat'){
        const values=new Uint16Array(a.count*(key==='color'?4:2))
        const size=values.length/a.count
        for(let i=0;i<a.count;i++)for(let j=0;j<size;j++){
          const x=j>=a.itemSize?1:a.getComponent(i,j)
          assert(x>=0&&x<=1.000001)
          values[i*size+j]=Math.round(x*65535)
        }
        attributes[code]=attribute(values,5123,size,{normalized:true})
      }else{
        const box=g.boundingBox
        const metrics=key==='position'?{min:box.min.toArray(),max:box.max.toArray()}:{}
        attributes[code]=attribute(a.array,5126,a.itemSize,metrics)
      }
    }
    const short=g.attributes.position.count<65536
    const indices=attribute(new (short?Uint16Array:Uint32Array)(g.index.array),short?5123:5125,1)
    const finish=doc.materials.push({...material,name:'Surface'+name})-1
    const mesh=doc.meshes.push({primitives:[{attributes,indices,material:finish}]})-1
    doc.scenes[0].nodes.push(doc.nodes.push({name,mesh})-1)
  }
  doc.buffers.push({byteLength:length})
  return glb(doc,Buffer.concat(chunks))
}
