// SPDX-License-Identifier: MIT
import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import * as T from 'three'
import type {SurfaceData} from '../src/content/surface'
import type {Vec} from '../src/content/schema'
import {FixtureShadows} from '../src/view/fixtureShadows'
import {Practicals,registerPractical} from '../src/view/lighting/practicals'
import {StreetLights} from '../src/view/lighting/street'
import type {StreetLamp} from '../src/view/lighting/streetSources'

function lights(compact:boolean,software:boolean){
  const scene=new T.Scene(),bank=new StreetLights(scene,compact,software)
  const flare=scene.getObjectByName('Outdoor lamp glare') as T.Points
  return {bank,flare,scene}
}

test('streamed lamp suffixes match a cold build across ties, duplicate refs, day and travel',()=>{
  for(const [compact,software] of [[false,false],[true,false],[true,true]]){
    const {bank,flare}=lights(compact,software),eye=new T.Vector3()
    const lamps:StreetLamp[]=[]
    function add(ref:string,x:number,z:number,role=2){
      const lamp:StreetLamp={ref,x,z,y:4,role,source:role===7?'arcade':'road'}
      lamps.push(lamp)
      bank.add(lamp)
    }
    function compare(){
      const cold=lights(compact,software)
      lamps.forEach(cold.bank.add)
      cold.bank.update(eye,0)
      bank.update(eye,0)
      assert.equal(bank.metrics.active,cold.bank.metrics.active)
      assert.deepEqual(bank.uniforms.streetGrid.value!.image.data,cold.bank.uniforms.streetGrid.value!.image.data)
      assert.deepEqual(flare.geometry.drawRange,cold.flare.geometry.drawRange)
      for(const key of ['position','fixture']){
        const a=flare.geometry.getAttribute(key),b=cold.flare.geometry.getAttribute(key)
        const n=a.itemSize*flare.geometry.drawRange.count
        assert.deepEqual(a.array.slice(0,n),b.array.slice(0,n))
      }
    }
    add('foyer',0,0,7)
    compare()
    assert.equal(flare.visible,false)
    assert.equal(bank.metrics.active,1)
    add('a',1,-4)
    compare()
    assert.equal(flare.visible,true)
    const table=bank.uniforms.streetGrid.value!,version=table.version
    add('b',280,-160)
    add('a',1,2)
    compare()
    assert.equal(table.version,version)
    const points=flare.geometry.getAttribute('position') as T.BufferAttribute
    const kinds=flare.geometry.getAttribute('fixture') as T.BufferAttribute
    assert.deepEqual(points.updateRanges,[{start:0,count:3}])
    points.clearUpdateRanges();kinds.clearUpdateRanges()
    const before=points.version
    add('strip',2,3,7)
    compare()
    assert.equal(points.version,before)
    bank.update(eye,1)
    for(let i=0;i<200;i++)add('road'+i,i%3,i%4,i%2?-2:2)
    bank.update(eye,1)
    assert.equal(flare.visible,false)
    assert.equal(bank.uniforms.streetPart.needsUpdate,false)
    compare()
    assert.equal(flare.geometry.drawRange.count,192)
    assert.deepEqual(points.updateRanges,[{start:3,count:191*3}])
    assert.deepEqual(kinds.updateRanges,[{start:1,count:191}])
    eye.set(280,0,-160)
    compare()
    assert.equal(bank.metrics.active,1)
    eye.set(-310,0,250)
    compare()
    assert.equal(bank.uniforms.streetCell.value.z,0)
    assert.equal(bank.uniforms.streetPart.needsUpdate,false)
    assert.equal(flare.visible,false)
    const empty=table.version
    eye.x-=42
    compare()
    assert.equal(table.version,empty)
    eye.set(0,1,0)
    compare()
    assert.equal(bank.uniforms.streetPart.needsUpdate,true)
  }
})

test('indoor samples follow a reused actor array, circuit gain and building visibility',()=>{
  const bank=new Practicals(),scene=new T.Scene(),root=new T.Group()
  const material=new T.MeshStandardMaterial()
  root.add(new T.Mesh(new T.BoxGeometry(),material));scene.add(root)
  const sha256='a'.repeat(64)
  const header=Buffer.from(JSON.stringify({schema:1,sha256,lamps:1,tint:'#fff8ee',tags:[],
    min:[0,0,0],size:[3,4,5],pitch:[1,1,1],day:.25}))
  const bytes=Buffer.alloc(4+header.length+3*4*5*4)
  bytes.writeUInt32LE(header.length);header.copy(bytes,4)
  bytes[4+header.length+4*40+3]=255 // X=1, Y=2, Z=3, packed in XZ slices.
  registerPractical(root,sha256,Uint8Array.from(bytes).buffer)
  bank.install(root,'test')
  const p:Vec=[1.5,1.27,3.5]
  bank.update(0)
  assert.equal(bank.at(p),1)
  assert.equal(bank.at(p),1)
  p[0]=1
  assert.equal(bank.at(p),.25)
  p[1]=.77;p[2]=3
  assert.equal(bank.at(p),1/64)
  p[1]=1.27;p[2]=3.5
  bank.update(1)
  assert.equal(bank.at(p),.0625)
  root.visible=false
  assert.equal(bank.at(p),0)
  root.visible=true;scene.remove(root)
  assert.equal(bank.at(p),0)
  scene.add(root)
  assert.equal(bank.at(p),.0625)
  material.dispose()
  assert.equal(bank.at(p),0)
})

test('a moving skeleton shares its parent chain and packs the current pose on every lit frame',()=>{
  const {scene,bank}=lights(false,false)
  const root=new T.Group(),carrier=new T.Group(),skin=new T.Group()
  root.name='wushan-player'
  scene.add(carrier);carrier.add(root);root.add(skin)
  const names=['hip','thorax','head','kneeL','footL','kneeR','footR']
  const bones=names.map(name=>{const b=new T.Bone();b.name=name;return b})
  const [hip,chest,head,left,footL,right,footR]=bones
  skin.add(hip);hip.add(chest,left,right);chest.add(head);left.add(footL);right.add(footR)
  hip.position.y=.92;chest.position.y=.42;head.position.y=.25
  footL.position.set(.13,-.34,.2);footR.position.set(-.13,-.34,-.2)
  let updates=0
  const update=hip.updateMatrix.bind(hip)
  hip.updateMatrix=()=>{updates++;update()}
  bank.add({ref:'local',x:0,y:5,z:3,role:2,source:'road'})
  const eye=new T.Vector3()
  for(const angle of [0,.3,-.75]){
    carrier.rotation.y=angle;root.position.z=angle*2
    left.rotation.x=angle;right.rotation.x=-angle
    updates=0
    bank.update(eye,0)
    assert.equal(updates,1)
    const packed=bank.uniforms.streetPart.value
    bones.forEach((bone,i)=>{
      const p=bone.getWorldPosition(new T.Vector3())
      assert.deepEqual(packed.slice(i*3,i*3+3),Float32Array.from(p.toArray()))
    })
  }
  assert.equal(bank.metrics.updates,1)
})

test('fixture bounds include every supported shadow, cap overflow and clear after unload',()=>{
  const flat={height:()=>0,inBounds:()=>true,omitted:()=>false,isWet:()=>false,cols:100,
    shape:{x:-40,z:-20,step:2} as SurfaceData['shape']}
  const field=new FixtureShadows(),u=field.uniforms
  const ring=(x:number,z:number)=>{
    const r=.25,d=r*Math.SQRT2
    return {x0:x-r,x1:x+r,z0:z-r,z1:z+r,y0:0,y1:.5,
      a0:x+z-d,a1:x+z+d,b0:x-z-d,b1:x-z+d,n:150}
  }
  const parts=Array.from({length:25},(_,i)=>ring(i-12,i%3-2))
  field.include(parts)
  field.update(flat)
  assert.equal(u.fixtureCount.value,24)
  assert.equal(u.fixtureBase.needsUpdate,true)
  assert.equal(u.fixtureRadii.needsUpdate,true)
  const b=u.fixtureBounds.value,r=Math.sqrt(18)
  for(const p of u.fixtureBase.value){
    assert.ok(b.x<=p.x-r&&b.z>=p.x+r&&b.y<=p.y-r&&b.w>=p.y+r)
  }
  field.include([ring(-28,4)])
  field.update(flat)
  assert.equal(u.fixtureCount.value,1)
  assert.ok(b.z< -23&&b.x<=-28-r)
  field.update(flat)
  assert.equal(u.fixtureCount.value,0)
  assert.equal(u.fixtureBase.needsUpdate,false)
  assert.equal(u.fixtureRadii.needsUpdate,false)
})
