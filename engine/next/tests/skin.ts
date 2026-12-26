// SPDX-License-Identifier: MIT
// Run the public skin on every checkout. WUSHAN_TEST_NING=1 adds the
// optional Capture12 comparisons on machines with the private meshes.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {Group,SkinnedMesh,Vector3} from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import {clone} from 'three/examples/jsm/utils/SkeletonUtils.js'
import {campusSkin,makeControls} from '../src/body'
import {makePose} from '../src/pose'
import type {performer} from '../src/performance'

const root='local/v15/rebind/'
const player=new Uint8Array(gunzipSync(readFileSync('public/models/player.bin.gz'))).buffer
const cache=new Map<string,Group>()

export function skinCases(...extra:string[]){
  return process.env.WUSHAN_TEST_NING==='1'?['player',...extra]:['player']
}

async function privateRig(file:string){
  if(!cache.has(file)){
    const bytes=readFileSync(root+file+'.glb')
    // Preserve the original skin, geometry, weights and hierarchy. Only
    // image decoding and materials are unnecessary in a headless test.
    const header=bytes.subarray(20,20+bytes.readUInt32LE(12))
    const doc=JSON.parse(header.toString('utf8'))
    delete doc.images;delete doc.textures;delete doc.materials
    for(const mesh of doc.meshes)for(const p of mesh.primitives)delete p.material
    const json=Buffer.from(JSON.stringify(doc))
    assert(json.length<=header.length)
    header.fill(32);json.copy(header)
    cache.set(file,(await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer,'')).scene)
  }
  return clone(cache.get(file)!) as Group
}

type Driver=ReturnType<typeof performer>
export async function testSkin(file:string,driver:(model:Group)=>Driver=makePose){
  const scene=file==='player'?makeControls():await privateRig(file)
  const anchor=new Group(),drive=driver(scene)
  const skin=file==='player'?campusSkin(scene,{body:player.slice(0)},0):undefined
  const mesh=skin?skin.human.rig.hip.parent:scene.getObjectByName('Body')
  assert(mesh instanceof SkinnedMesh)
  const body=mesh
  if(skin){
    await skin.human.ready
    anchor.add(skin.human.root)
  }
  anchor.add(scene)
  // Same hierarchy and order of operations as the campus client.
  const pose:Driver=frame=>{
    drive(frame)
    skin?.apply(frame)
    anchor.updateMatrixWorld(true)
  }
  function joint(name:string){
    assert(/^(left|right)(Hand|Foot)$/.test(name),name)
    const sign=name.startsWith('left')?'L':'R'
    const key=`${name.endsWith('Foot')?'foot':'hand'}${sign}` as const
    const bone=skin?skin.human.rig[key]:scene.getObjectByName(name)!
    return bone.getWorldPosition(new Vector3())
  }
  function soles(height:number){
    const p=body.geometry.attributes.position,shoes:number[][]=[[],[]]
    // Mint is -Z forward in bind space. Its left shoe has negative X.
    for(let j=0;j<p.count;j++)if(p.getY(j)<height)shoes[+(skin?p.getX(j)>0:p.getX(j)<0)].push(j)
    assert(shoes.every(side=>side.length>0))
    return shoes
  }
  function hands(){
    const attr=body.geometry.attributes
    if(!skin){
      const ranges=JSON.parse(readFileSync(root+'bind/'+file+'.parts.json','utf8')).Body as {name:string,start:number}[]
      return ['Hand.L','Hand.R'].map(name=>{
        const ix=ranges.findIndex(r=>r.name===name)
        assert(ix>=0)
        const start=ranges[ix].start,end=ranges[ix+1]?.start??attr.position.count
        return Array.from({length:end-start},(_,j)=>start+j)
      })
    }
    // Only vertices whose weight is predominantly on this palm or its
    // digits. Do not substitute a wrist socket for the rendered fingers.
    const sides=body.skeleton.bones.map(b=>/^(hand|fingers|tips|pull|hook|thumb|thumbBase|thumbPad|middle|middleTip|little|littleTip|indexPad)[LR]$/.test(b.name)?+b.name.endsWith('R'):-1)
    const out:number[][]=[[],[]]
    for(let v=0;v<attr.position.count;v++){
      const w=[0,0]
      for(let k=0;k<4;k++){
        const side=sides[attr.skinIndex.getComponent(v,k)]
        if(side>=0)w[side]+=attr.skinWeight.getComponent(v,k)
      }
      for(const i of [0,1])if(w[i]>.5)out[i].push(v)
    }
    assert(out.every(ids=>ids.length>100))
    return out
  }
  return {scene,anchor,body,pose,joint,soles,hands,skin}
}
