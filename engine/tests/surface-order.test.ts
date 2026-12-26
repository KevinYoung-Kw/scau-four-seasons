// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {gunzipSync} from 'node:zlib'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {orderSurfaces,decodeOrder,type OrderBook} from '../src/view/surfaceOrder'
import {registerArt,takeArt} from '../src/view/modelArt'
import {unpackCard} from '../src/view/displayInk'
import {surfaceLibrary} from '../src/view/sitePaint'
import {tileFinish} from '../src/view/ceramic'
import {campusTiles} from '../src/adapters/campusTiles'
import {dressDecks} from '../src/view/surfaceDecks'
import decks from '../src/adapters/surfaceDecks.json'
import refs from '../content/authoring/campus-art.json'

const noise=new T.Texture(),sha=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex')
const material=surfaceLibrary({size:1,data:new Uint8Array(4),axes:[],rect:[0,0,1,1],volume:[0,1,1]})
const loader=new GLTFLoader().register(()=>({name:'no_browser_images',loadTexture:async()=>new T.Texture()}))
test('regional colour and order data matches parsed source topology without changing the index or duplicating a model',async()=>{
  let panels=0,saved=0
  for(const [name,ref] of Object.entries(refs)){
    const packed=readFileSync('public/models/'+name+'.glb.gz'),aux=readFileSync('public/'+ref.path)
    assert.equal(sha(packed),ref.model,name)
    assert.equal(sha(aux),ref.sha256,name)
    assert.equal(aux.length,ref.bytes)
    const buffer=gunzipSync(aux)
    const plan:OrderBook[string]=JSON.parse(buffer.toString())
    assert.equal(plan.sha256,ref.model)
    const {scene}=await loader.parseAsync(Uint8Array.from(gunzipSync(packed)).buffer,'')
    if(campusTiles[ref.model])tileFinish(scene,campusTiles[ref.model],noise)
    dressDecks(scene,name,ref.model,decks,material,noise)
    const original=new Map<T.Mesh,T.BufferAttribute|null>()
    scene.traverse(o=>{if(o instanceof T.Mesh)original.set(o,o.geometry.index)})
    assert.equal(orderSurfaces(scene,name,'stale',{[name]:plan}),0)
    registerArt(scene,Uint8Array.from(buffer).buffer)
    assert.equal(orderSurfaces(scene,name,ref.model),plan.parts.length,name)
    assert.equal(takeArt(scene),undefined)
    assert.equal(orderSurfaces(scene,name,ref.model,{[name]:plan}),0)
    let found=0
    scene.traverse(o=>{
      if(!(o instanceof T.Mesh))return
      const g=o.geometry
      assert.equal(g.index,original.get(o))
      if(g.hasAttribute('surfaceOrder')){
        const ranks=g.getAttribute('surfaceOrder')
        assert.equal(ranks.count,g.getAttribute('position').count)
        assert.ok(ranks.array instanceof Int8Array&&ranks.array.some((n:number)=>n!==0))
        found++
      }
      if(g.hasAttribute('displayUV')){
        assert.equal(name,'eastlab')
        assert.equal(g.drawRange.count,36)
        assert.ok(o.material.displayInk instanceof T.DataTexture&&o.material.displayInk.generateMipmaps)
        for(let j=12;j<18;j++)assert.ok(g.getAttribute('displayUV').getX(g.index.getX(j))>=0)
        panels+=o.count
      }
      if(o instanceof T.InstancedMesh&&g.drawRange.count!==Infinity&&name==='eastlab')
        saved+=(g.index.count-g.drawRange.count)/3*o.count
    })
    assert.equal(found,plan.parts.length,name+' masks')
  }
  assert.equal(panels,37)
  assert.ok(saved>399000)
})
test('reject malformed or excessive source mask and palette runs',()=>{
  for(const bytes of [[1],[0,128],[4,8],[0,127],[0,7],[0,15],[0,128,128,128,128]])
    assert.throws(()=>decodeOrder(Buffer.from(bytes).toString('base64'),4))
  assert.deepEqual([...decodeOrder(Buffer.from([0,8,1,22]).toString('base64'),4)],[1,0,-1,-1])
  assert.throws(()=>decodeOrder('CA==',1e9))
  assert.throws(()=>unpackCard({node:'',size:[768,432],rect:[0,0,1,1],inks:'',pixels:'',meshes:[]}))
})

test('regional screens keep exact RGBA bytes across 8 and 16 bit palette boundaries',()=>{
  for(const n of [4,256,257,12548]){
    const inks=Buffer.from(Array.from({length:n*4},(_,i)=>i*19+(i>>8)))
    const width=n>256?2:1,pixels=Buffer.alloc(768*432*width)
    const expected=Buffer.alloc(768*432*4)
    for(let i=0;i<768*432;i++){
      const slot=(i*29)%n
      pixels.writeUIntLE(slot,i*width,width)
      expected.writeUInt32LE(inks.readUInt32LE(4*slot),4*i)
    }
    const card=()=>({node:'screen',size:[768,432],rect:[0,0,1,1],
      inks:inks.toString('base64'),pixels:pixels.toString('base64'),meshes:[]})
    assert.equal(Buffer.compare(unpackCard(card()),expected),0)
    if(n!==256){
      pixels.writeUIntLE(n,0,width)
      assert.throws(()=>unpackCard(card()),/Invalid ink/)
    }
  }
})
