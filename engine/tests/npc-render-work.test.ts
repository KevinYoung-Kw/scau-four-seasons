// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import {gunzipSync} from 'node:zlib'
import {BufferAttribute,BufferGeometry,DoubleSide,Group,Mesh,MeshBasicMaterial,Scene} from 'three'
import {DT} from '../src/kernel/protocol'
import type {World} from '../src/kernel/world'
import {createAvatar} from '../src/view/avatar'
import {ParticipantView,type Participant} from '../src/view/participants'
import {participantGround} from '../src/view/participantsGround'

test('participant ranking preserves equal scores, the active margin and compact pitch slots',()=>{
  const player=createAvatar(Uint8Array.from(gunzipSync(readFileSync('public/models/player.bin.gz'))).buffer)
  const scene=new Scene(),view=new ParticipantView(scene,player,true)
  const crowd=Array.from({length:12},(_,i):Participant=>({
    id:'p'+i,outfit:'court',p:[3,0,0],yaw:0,pitch:0,team:'none',velocity:[0,0,0]
  }))
  const names=()=>{
    const result:string[]=[]
    view.visitMounted((root,id)=>{
      assert.equal(root.parent,scene)
      assert.equal(root.name,'participant:'+id)
      result.push(id)
    })
    return result.sort()
  }
  try{
    const near=[0,0,0] as const
    view.update(near,0,DT,crowd)
    assert.deepEqual(names(),['p0','p1','p2','p3','p4','p5'])
    const original=scene.getObjectByName('participant:p0')!
    const late={...crowd[11],team:'jade' as const}
    view.update(near,1,DT,[...crowd.slice(0,11),late])
    assert.deepEqual(names(),['p0','p1','p11','p2','p3','p4'])
    assert.equal(scene.getObjectByName('participant:p0'),original)
    assert.equal(scene.getObjectByName('participant:p11')!.getObjectByName('participant-skin')!.castShadow,true)
    assert.equal(scene.getObjectByName('participant:p2')!.getObjectByName('participant-skin')!.castShadow,false)
    view.update([-31,0,0],2,DT,crowd)
    assert.equal(names().length,6)
    const pitch=crowd.map((row,i):Participant=>({...row,p:[85+i,0,0],
      sport:{number:i+1,keeper:i===0,low:0,lunge:0,celebrate:false}}))
    view.update(near,3,DT,pitch)
    assert.deepEqual(names(),crowd.slice(0,9).map(r=>r.id))
    view.update([200,0,200],4,DT,crowd)
    view.update([200,0,200],5,DT,crowd)
    view.update(near,6,DT,[])
    assert.deepEqual(names(),[])
    assert.equal(scene.children.length,0)
    view.update(near,0,DT,crowd.slice().reverse())
    assert.deepEqual(names(),crowd.slice(-6).map(r=>r.id).sort())
  }finally{view.dispose();player.dispose()}
})

test('shoe casts preserve the frontmost material, slope and source geometry after live edits',()=>{
  const scene=new Scene(),stage=new Group()
  stage.name='五山 · 地形与分区';scene.add(stage)
  const g=new BufferGeometry(),material=new MeshBasicMaterial({side:DoubleSide})
  const position=new BufferAttribute(Int16Array.from([
    -8000,0,-500, -7600,0,500, -7200,0,-500,
    -600,90,-600, 0,150,600, 600,210,-600,
    -600,230,-600, 0,230,600, 600,230,-600
  ]),3)
  const ink=new BufferAttribute(new Uint8Array(9*4),4,true)
  for(let i=3;i<6;i++)ink.setW(i,4/255)
  g.setAttribute('position',position);g.setAttribute('ink',ink)
  g.computeBoundingBox();g.computeBoundingSphere()
  const tile=new Mesh(g,material)
  tile.scale.setScalar(.001);tile.position.set(823,-10,-287);tile.name='campus.0.1.2.0'
  stage.add(tile);scene.updateMatrixWorld(true)
  const state={tick:0},w={state,physics:{support:()=>({id:'surface.ground.test',y:-10})}} as unknown as World
  const floor=participantGround(w,scene)
  const sample=(dx=0)=>{
    state.tick+=91
    return floor([823+dx,-10,-287])!
  }
  try{
    // The non-grass triangle above the lawn must not be filtered out.
    assert.equal(sample(),-10)
    for(let i=6;i<9;i++)position.setX(i,position.getX(i)-3000)
    position.needsUpdate=true
    assert.ok(Math.abs(sample() + 9.85)<1e-10)
    assert.ok(Math.abs(sample(.12) + 9.838)<1e-10)
    assert.equal(g.index,null)
    assert.deepEqual(g.drawRange,{start:0,count:Infinity})
    assert.equal(g.attributes.position,position)
    tile.layers.set(1)
    assert.equal(sample(),-10)
    tile.layers.set(0)
    g.setDrawRange(0,3)
    assert.equal(sample(),-10)
    g.setDrawRange(0,Infinity)
    tile.rotation.y=.4
    scene.updateMatrixWorld(true)
    assert.ok(Math.abs(sample() + 9.85)<1e-10)
    tile.visible=false
    assert.equal(sample(),-10)
  }finally{g.dispose();material.dispose()}
})
