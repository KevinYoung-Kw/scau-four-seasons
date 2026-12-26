// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import {Matrix4} from 'three'
import type {SurfaceData} from '../src/content/surface'
import {bankRoots} from '../src/view/botany/bankRoots'
import {tree,families} from '../src/view/botany/forms'

const model=[0,1].flatMap(b=>families.map(f=>tree(f,b,false).wood))
const root=(h:number)=>new Matrix4().makeScale(1,.8,.9).setPosition(0,h,0)

function slope(config:{reserved?:boolean;rise?:number;cut?:boolean;wet?:boolean;height?:number;owner?:boolean;transplant?:boolean;sapling?:boolean}={}){
  let probes=0
  const surface={
    trees:Float32Array.from([0,config.height??1,0,4,8,0]),
    shape:{x:-16,z:-16,step:2,trees:config.sapling?0:1},cols:17,saplings:config.sapling?[{}]:[],
    layers:{relief:{spec:{reservedRows:config.reserved?[0]:[]}},cuts:{sites:config.owner?[{trees:[[0]]}]:[]},
      fit:{frontages:config.transplant?[{spec:{transplants:[[0]]}}]:[]}},
    inBounds:()=>true,isWet:()=>!!config.wet,omitted:()=>!!config.cut,
    height:(x:number)=>{probes++;return 1+(config.rise??1)*x}
  } as unknown as SurfaceData
  return {surface,probes:()=>probes}
}

test('bank / the foot grows into a steep grade without moving the root or resampling on each pass',()=>{
  const {surface,probes}=slope(),before=surface.trees.slice()
  const depth=bankRoots(surface,model),v=depth(0,root(1))
  assert.ok(v>0&&v<=254)
  assert.equal(probes(),19)
  for(let i=0;i<24;i++)assert.equal(depth(0,root(1)),v)
  assert.equal(probes(),19)
  assert.deepEqual(surface.trees,before)
  // Normalised bytes on the mesh keep the cache sentinel out of GLSL.
  assert.equal(bankRoots(slope({rise:12}).surface,model)(0,root(1)),254)
  for(const cfg of [{rise:.01},{wet:true},{cut:true},{height:1.3},{owner:true},{transplant:true},{reserved:true},{sapling:true}])
    assert.equal(bankRoots(slope(cfg).surface,model)(0,root(cfg.height??1)),0,JSON.stringify(cfg))
})

test('bank / only one buried loop of the trunk can move, on both device tiers',()=>{
  for(const species of families)for(const compact of [true,false])for(const band of [0,1]){
    const {wood,leaves}=tree(species,band,compact)
    const p=wood.getAttribute('position')
    const ids=Array.from({length:p.count},(_,i)=>i).filter(i=>p.getY(i)<-.2)
    assert.equal(ids.length,band?6:compact?10:12)
    for(const id of ids)assert.ok(Math.hypot(p.getX(id),p.getZ(id))<.8)
    assert.ok(leaves.getAttribute('position').count>0)
    wood.dispose();leaves.dispose()
  }
})
