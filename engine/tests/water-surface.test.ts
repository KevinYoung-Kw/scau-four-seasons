// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import * as T from 'three'
import {compile} from '../src/content/compiler'
import {loadSources} from '../src/content/load'
import {surfaceFor} from '../src/content/surface'
import {WaterField} from '../src/content/water'
import {ready} from '../src/kernel/physics'
import {World} from '../src/kernel/world'
import {fairWeather} from '../src/systems/weather'
import {forestReach,rangeFog,setRangeFog,terrainReach} from '../src/view/lighting/rangeFog'
import {Precipitation} from '../src/view/precipitation'
import {Sky} from '../src/view/sky'
import {createWater} from '../src/view/water'
import {basinBed} from '../src/view/water/bed'
import {pool} from './pool'

test('water / sparse depth matches the full campus survey and is baked only on first use',()=>{
  const def=compile(loadSources('campus'),'campus'),s=surfaceFor(def)!
  const field=WaterField.for(def,s),floor=field.floor!
  const bed=basinBed(s,floor,new T.Texture(),{value:1},{value:0})
  const eye=new T.Vector3(-530,-4.2,-270)
  assert.ok(field.at(eye.x,eye.z,eye.y))
  bed.update(eye,false)
  assert.equal(bed.info.version,0)
  bed.update(eye,true)
  assert.ok(bed.triangles>0)
  const full=new Uint8Array(s.grid.length)
  for(let i=0;i<full.length;i++)full[i]=Math.min(255,Math.max(0,Math.round((s.grid[i]-floor[i])*.4)))
  assert.deepEqual(bed.info.image.data,full)
  const baked=bed.info.version
  assert.ok(baked>0)
  bed.update(eye,false)
  assert.equal(bed.triangles,0)
  bed.update(eye,true)
  assert.ok(bed.triangles>0)
  assert.equal(bed.info.version,baked)
})

for(const [name,compact,software,reach] of [
  ['desktop',false,false,238],['compact',true,false,175],['software',false,true,143]
] as const)test('water / '+name+' shoreline tracks outdoor air across shelter, rain, immersion and clearing',async()=>{
  await ready()
  const w=new World(pool(false))
  try{
    const scene=new T.Scene(),sky=new Sky(scene,compact),rain=new Precipitation(scene,w,compact||software)
    const camera=new T.PerspectiveCamera(65,1,.04,320)
    camera.position.set(0,1.6,1)
    sky.update(0,12,camera.position,0,fairWeather())
    const clear=sky.outdoorFog
    const water=createWater(scene,w,sky,rain,compact,software)!
    const sheet=scene.getObjectByName('地表水')!.children.find(o=>o.userData.waterId==='pool.water')
    assert.ok(sheet instanceof T.Mesh&&sheet.material instanceof T.ShaderMaterial)
    if(software)assert.equal(water.receiver,undefined)
    else{
      assert.equal(water.receiver?.parent,null)
      assert.equal(water.receiver?.geometry,sheet.geometry)
      assert.equal(water.receiver?.material.name,'Water depth probe')
      assert.equal(water.receiver?.material.colorWrite,false)
      assert.equal(water.receiver?.material.depthWrite,false)
    }
    const u=sheet.material.uniforms
    const veil:T.Vector4=u.veil.value
    const terrain=terrainReach(compact,software),trees=forestReach(compact||software)
    const bank=new T.Vector4()
    setRangeFog(bank,clear,terrain,trees)
    assert.ok(sheet.material.fragmentShader.includes(rangeFog))
    assert.equal(sheet.material.fragmentShader.match(/rangeFog\(d\)/g)?.length,1)
    assert.equal(veil.x,clear)
    assert.deepEqual(veil,bank)
    assert.equal(veil.w,1/Math.min(reach,terrain,trees))
    // The deck is clear at 30 m. The last draw already meets the horizon.
    assert.ok(Math.exp(-((30*Math.max(.68*clear,veil.y))**2))>.99)
    const edge=T.MathUtils.lerp(veil.y,veil.z,T.MathUtils.smoothstep(reach*veil.w,.73,1.06))
    assert.ok(Math.exp(-((reach*edge)**2))<.04)
    assert.equal(u.skyTint,rain.uniforms.skyTint)
    const edgeZ=sheet.geometry.boundingBox!.max.z
    for(const offset of [-.2,.2]){
      camera.position.set(0,1.6,edgeZ+reach+offset)
      camera.lookAt(0,0,0)
      camera.updateMatrixWorld()
      water.update(camera,720)
      assert.equal(sheet.visible,offset<0)
    }
    camera.position.z=1
    for(const wet of [false,true,false]){
      camera.position.y=wet?-.4:1.6
      camera.lookAt(0,0,-1)
      camera.updateMatrixWorld()
      w.run({type:'weather',mode:wet?'rain':'clear',seconds:0})
      sky.update(1,12,camera.position,1,w.state.weather,undefined,0,1)
      rain.update(sky.fog.color)
      water.update(camera,720)
      assert.ok(sheet.visible)
      assert.equal(water.throughWater,wet)
      assert.equal(u.veil.value,veil)
      assert.equal(veil.x,sky.outdoorFog)
      assert.equal(u.rainfall.value,wet?1:0)
      if(wet)assert.ok(veil.x>clear)
      else assert.equal(veil.x,clear)
    }
  }finally{w.dispose()}
})
