// SPDX-License-Identifier: MIT
import test from 'node:test'
import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {telemetry} from '../src/view/vehicle/instruments'
import {campusMotor} from '../src/adapters/campusFleet'
import {surfaces,type Decode} from '../src/view/vehicle/finish'
import {chassis} from '../src/view/vehicle/models'
import {rest,type TravelState} from '../src/kernel/protocol'

test('instruments use simulation time, signed drive mode and per-vehicle distance',()=>{
  const v={speed:-2,odometer:1102.8}
  assert.deepEqual(telemetry(v,16.4,false),{n:7,mode:'R',time:'16:24',distance:'1.10 km'})
  assert.deepEqual(telemetry({speed:5,odometer:34.1},23.999,true),{n:18,mode:'B',time:'00:00',distance:'34 m'})
  assert.equal(telemetry({speed:0,odometer:0},12,false).mode,'D')
})

for(const bike of ['blue','yellow'])test(bike+' / identical scooters share decoded finishes, not controls or LOD switches',async()=>{
  const bytes=readFileSync('public/models/'+bike+'.glb.gz')
  const digest=createHash('sha256').update(bytes).digest('hex')
  const source=(await new GLTFLoader().parseAsync(Uint8Array.from(gunzipSync(bytes)).buffer,'')).scene
  const a=chassis(source),b=chassis(source)
  assert(campusMotor(a,digest,'a',0))
  assert(campusMotor(b,digest,'b',0))
  for(const name of ['Frame','RearWheel','Steering','FrontWheel']){
    const part=(root:T.Object3D)=>root.getObjectByName(name) as T.Mesh<T.BufferGeometry>
    const first=part(a),second=part(b),raw=part(source)
    assert.notEqual(first.geometry,second.geometry)
    assert.notEqual(first.material,second.material)
    for(const key of ['normal','finish']){
      const attr=first.geometry.getAttribute(key)
      assert(attr&&attr===second.geometry.getAttribute(key))
      assert(!raw.geometry.hasAttribute(key))
    }
    first.geometry.setIndex(null)
    first.geometry.setDrawRange(0,3)
    assert.equal(second.geometry.index,raw.geometry.index)
    assert.deepEqual(second.geometry.drawRange,raw.geometry.drawRange)
  }
})

test('finish reuse honours vertex edits, topology, part identity and authored normals',()=>{
  const pos=new T.Float32BufferAttribute([0,0,0,1,0,0,0,1,0],3)
  const rgb=new T.Float32BufferAttribute([1,0,0,0,1,0,0,0,1],3)
  const faces=new T.Uint16BufferAttribute([0,1,2],1)
  const decode:Decode=(_name,v,ink)=>[v.x,ink===0xff0000?1:0]
  const part=(name='Frame',normal?:T.BufferAttribute)=>{
    const g=new T.BufferGeometry().setAttribute('position',pos).setAttribute('color',rgb).setIndex(faces)
    if(normal)g.setAttribute('normal',normal)
    surfaces(g,name,decode)
    return g
  }
  const original=part().getAttribute('finish')
  assert.equal(original,part().getAttribute('finish'))
  rgb.setXYZ(0,0,0,0);rgb.needsUpdate=true
  assert.equal(original.getY(0),1)
  assert.equal(part().getAttribute('finish').getY(0),0)
  pos.setX(1,0);pos.setZ(1,1);pos.needsUpdate=true
  assert.equal(part().getAttribute('finish').getX(1),0)
  assert.equal(part().getAttribute('normal').getX(0),-1)
  faces.set([0,2,1]);faces.needsUpdate=true
  assert.equal(part().getAttribute('normal').getX(0),1)
  assert.notEqual(part().getAttribute('finish'),part('Steering').getAttribute('finish'))
  const normal=new T.Float32BufferAttribute(new Float32Array(9),3)
  assert.equal(part('Steering',normal).getAttribute('normal'),normal)
})

test('the embossed basket label faces outwards and clears the wire without altering the imported mesh',async()=>{
  const bytes=readFileSync('public/models/yellow.glb.gz')
  const digest=createHash('sha256').update(bytes).digest('hex')
  const source=(await new GLTFLoader().parseAsync(Uint8Array.from(gunzipSync(bytes)).buffer,'')).scene
  const steering=(x:T.Object3D)=>(x.getObjectByName('Steering') as T.Mesh).geometry
  const raw=steering(source).getAttribute('position'),original=raw.clone()
  const a=chassis(source),b=chassis(source),other=chassis(source)
  assert(!campusMotor(other,'unrelated','other'))
  assert(campusMotor(a,digest,'a'))
  assert(campusMotor(b,digest,'b'))
  const position=steering(a).getAttribute('position')
  assert.equal(position,steering(b).getAttribute('position'))
  assert.equal(raw,steering(other).getAttribute('position'))
  assert.deepEqual(raw.array,original.array)
  const moved=new Uint8Array(raw.count),rgb=steering(source).getAttribute('color'),c=new T.Color()
  let letters=0,plate=0
  for(let i=0;i<raw.count;i++){
    const dz=position.getZ(i)-raw.getZ(i)
    if(dz===0)continue
    moved[i]=1
    assert.equal(position.getY(i),raw.getY(i))
    assert(dz<-.002)
    if(c.fromBufferAttribute(rgb,i).getHex()===0x282a30){
      letters++;assert.equal(position.getX(i),-raw.getX(i))
    }else{
      plate++;assert.equal(position.getX(i),raw.getX(i))
      assert(Math.abs(dz+.0036)<1e-6)
    }
  }
  assert.deepEqual({letters,plate},{letters:460,plate:192})
  const index=steering(a).index!.array
  for(let i=0;i<index.length;i+=3){
    assert.equal(moved[index[i]],moved[index[i+1]])
    assert.equal(moved[index[i]],moved[index[i+2]])
  }
})

for(const name of ['blue','yellow']){
  test(name+' / all original triangles keep a single part role; instruments share a steering atlas',async()=>{
    const data=readFileSync('public/models/'+name+'.glb.gz')
    const mesh=(await new GLTFLoader().parseAsync(Uint8Array.from(gunzipSync(data)).buffer,'')).scene
    const digest=createHash('sha256').update(data).digest('hex')
    const update=campusMotor(mesh,digest,'scooter')!
    const steering=mesh.getObjectByName('Steering')!
    const display=mesh.getObjectByName('VehicleDisplay') as T.Mesh
    assert.equal(display.parent,steering)
    assert.equal(display.geometry.index!.count,name==='blue'?12:6)
    const materials=new Set(),roles=new Set(),optics=[0,0]
    for(const part of ['Frame','RearWheel','Steering','FrontWheel']){
      const bike=mesh.getObjectByName(part) as T.Mesh
      materials.add(bike.material)
      const g=bike.geometry,finish=g.getAttribute('finish')
      assert.equal(g.getAttribute('normal').count,g.getAttribute('position').count)
      for(let i=2;i<finish.array.length;i+=3){
        const role=finish.array[i]
        if(role===1||role===2)optics[role-1]++
      }
      const ii=g.index!.array
      const channel=(i:number)=>finish.array[ii[i]*3+2]
      for(let i=0;i<ii.length;i+=3){
        const key=channel(i)
        assert.equal(channel(i+1),key)
        assert.equal(channel(i+2),key)
        roles.add(key)
      }
    }
    assert.equal(materials.size,1)
    // Lens and housing vertices from these two signed source exports.
    assert.deepEqual(optics,name==='blue'?[32+243,44+100]:[80+236,1456])
    assert.deepEqual([...roles].sort(),[0,1,2,3,4,5,6,7])
    const state={actor:{riding:'scooter',motion:rest()},hour:18,weather:{wet:.34},
      vehicles:{scooter:{speed:4.2,odometer:12}}} as unknown as TravelState
    const frozen=structuredClone(state)
    update(state,new T.Vector3(0,1,0))
    assert(display.visible)
    update(state,new T.Vector3(31,0,0))
    assert(!display.visible)
    assert.deepEqual(state,frozen)
    state.actor.riding=null
    update(state,new T.Vector3())
    // The blue auxiliary clock needs a dark blanking plate when unlocked
    // circuitry powers down. The yellow parking screen exposes its QR motif.
    assert.equal(display.visible,name==='blue')
  })
}
