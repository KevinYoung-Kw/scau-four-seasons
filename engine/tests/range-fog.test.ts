// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict'
import test from 'node:test'
import {MathUtils,Scene,ShaderLib,Vector3,Vector4} from 'three'
import {solar} from '../src/systems/solar'
import {advanceWeather,climates,fairWeather,seasons,type Climate} from '../src/systems/weather'
import {fragment} from '../src/view/campusMaterials'
import {forestReach,rangeFog,setRangeFog,terrainReach,treeFog} from '../src/view/lighting/rangeFog'
import {Sky} from '../src/view/sky'

// Linear-light transmission, as evaluated by the shared fragment chunk.
const air=(d:number,density:number)=>density*MathUtils.lerp(.68,1.24,MathUtils.smoothstep(d,55,180))
const pass=(d:number,veil:Vector4)=>{
  const edge=MathUtils.lerp(veil.y,veil.z,MathUtils.smoothstep(d*veil.w,.73,1.06))
  return Math.exp(-((d*Math.max(air(d,veil.x),edge))**2))
}
const settled=(mode:Climate)=>{
  const weather={...fairWeather(),mode,remaining:1}
  advanceWeather(weather,1/60)
  return weather
}

test('range fog / the same radial veil runs before output in the terrain, trunk and crown shaders',()=>{
  assert.ok(fragment.includes(rangeFog))
  assert.ok(fragment.includes('float d=length(relative)'))
  assert.ok(fragment.indexOf('rangeFog(d)')>0&&fragment.indexOf('rangeFog(d)')<fragment.indexOf('#include <tonemapping_fragment>'))
  for(const shader of [ShaderLib.basic,ShaderLib.lambert]){
    const source=treeFog(shader.fragmentShader)
    assert.ok(source.includes(rangeFog))
    const distance=source.indexOf('float treeDistance=length(toLeaf);')
    const fog=source.indexOf('float haze=rangeFog(treeDistance);')
    assert.ok(distance>0&&fog>distance)
    assert.ok(source.includes('skyTint,haze'))
    assert.ok(fog<source.indexOf('#include <tonemapping_fragment>'))
    assert.ok(source.includes('max(haze,treeDistance*veil.w-.36)'))
    assert.ok(!source.includes('#include <fog_fragment>'),'a second, view-axis fog would change with camera yaw')
  }
})

test('range fog / clear night near ground stays put, middle distance survives and the shorter stream fades first',()=>{
  const veil=new Vector4()
  for(const [terrain,trees] of [[240,229],[170,153],[143,153]]){
    const end=Math.min(terrain,trees)
    setRangeFog(veil,.00424,terrain,trees)
    for(const d of [0,1,15,30,55]){
      const old=Math.exp(-((d*air(d,1.53/terrain))**2))
      assert.ok(Math.abs(pass(d,veil)-old)<1e-8)
    }
    let prev=1
    for(let d=1;d<=terrain+10;d++){
      const now=pass(d,veil)
      assert.ok(now>=0&&now<=prev)
      prev=now
    }
    assert.ok(pass(end*.7,veil)>.47)
    assert.ok(pass(end,veil)<.04)
  }
  // A distant trunk at the edge of a roof view used to retain 41.5%
  // while the underlying turf retained 4.4%.
  setRangeFog(veil,.00424,240,229)
  assert.ok(pass(223.847,veil)<.06)
  assert.ok(pass(180,veil)>.35)
})

test('range fog / dense air keeps its original optical depth even on a small budget',()=>{
  const veil=new Vector4()
  for(const [terrain,trees] of [[240,229],[170,153],[143,153]])for(const density of [.01658,.02698]){
    setRangeFog(veil,density,terrain,trees)
    for(const d of [5,50,100,125,180,229]){
      assert.ok(Math.abs(pass(d,veil)-Math.exp(-((d*air(d,density))**2)))<1e-8)
    }
  }
})

test('range fog / ordinary weather keeps roads legible and only mist hides the far bank',()=>{
  const scene=new Scene(),sky=new Sky(scene,false),eye=new Vector3(),veil=new Vector4()
  assert.equal(scene.fog,sky.fog)
  for(const [compact,software,minimum] of [[false,false,.97],[true,false,.94],[false,true,.92],[true,true,.92]] as const){
    const terrain=terrainReach(compact,software),trees=forestReach(compact||software)
    const reach=Math.min(terrain,trees)
    for(const mode of climates){
      sky.update(0,13,eye,0,settled(mode))
      assert.equal(sky.fog.density,sky.outdoorFog)
      setRangeFog(veil,sky.outdoorFog,terrain,trees)
      const contrast=pass(100,veil)
      if(mode==='clear'){
        assert.ok(contrast>minimum&&pass(55,veil)>.975)
        assert.ok(pass(reach*.7,veil)>.9&&pass(reach*.8,veil)>.8)
        if(terrain===240)assert.ok(pass(180,veil)>.8&&pass(223.847,veil)<.06)
      }else if(mode==='overcast')assert.ok(contrast>.73&&contrast<.91)
      else if(mode==='rain')assert.ok(contrast>.58&&contrast<.76)
      else assert.ok(contrast<.006&&Math.abs(sky.outdoorFog-.026984)<1e-9)
      assert.ok(pass(reach,veil)<.04)
      for(let d=1;d<=reach+10;d++){
        const loss=pass(d-1,veil)-pass(d,veil)
        assert.ok(loss>=0&&loss<.045,'no sudden step at the stream boundary')
      }
    }
  }
})

test('range fog / only high clear daylight turns the horizon blue, leaving low sun and cloud tints intact',()=>{
  const sky=new Sky(new Scene(),false),eye=new Vector3()
  const noon={clear:0xadd4f2,overcast:0xc9d5d9,rain:0xccd6d7,mist:0xdfe8e7}
  for(const mode of climates){
    sky.update(0,13,eye,0,settled(mode))
    assert.equal(sky.fog.color.getHex(),noon[mode])
  }
  const weather=fairWeather()
  sky.update(0,0,eye,0,weather)
  assert.equal(sky.fog.color.getHex(),0x465b78)
  const previous=sky.fog.color.clone()
  for(let minute=7*60;minute<=10*60;minute++){
    sky.update(0,minute/60,eye,0,weather)
    if(minute===7*60)assert.equal(sky.fog.color.getHex(),0xecc1ab)
    else assert.ok(Math.abs(sky.fog.color.r-previous.r)<.009)
    previous.copy(sky.fog.color)
  }
  assert.equal(sky.fog.color.getHex(),noon.clear)
})

test('range fog / retargeting never jumps, and a doorway only attenuates local materials',()=>{
  const sky=new Sky(new Scene(),true),eye=new Vector3()
  for(const hour of [0,13]){
    const weather=settled('clear')
    sky.update(0,hour,eye,0,weather)
    const start=sky.outdoorFog
    if(hour===0)assert.equal(start,.00424)
    else assert.ok(start<.0017)
    for(const mode of ['rain','mist','overcast','clear'] as const){
      weather.mode=mode
      weather.remaining=120
      const initial=sky.outdoorFog
      sky.update(0,hour,eye,0,weather)
      assert.equal(sky.outdoorFog,initial,'a new target has no effect until the weather advances')
      const rising=mode==='rain'||mode==='mist'
      for(let t=0;t<(mode==='rain'?60:120);t++){
        const last=sky.outdoorFog
        advanceWeather(weather,1/60)
        sky.update(t,hour,eye,0,weather)
        const change=(sky.outdoorFog-last)*(rising?1:-1)
        assert.ok(change>=0&&change<.0004)
      }
      const outside=sky.outdoorFog
      sky.update(0,hour,eye,1,weather,undefined,0,1)
      const inside=sky.fog.density
      assert.ok(inside>0&&inside<outside)
      if(mode==='mist'){
        assert.ok(Math.abs(outside-.026984)<1e-9)
        assert.ok(Math.abs(inside-.00655904)<1e-9)
      }
      for(const depth of [.75,.5,.25,0]){
        sky.update(0,hour,eye,depth,weather,undefined,0,depth)
        assert.equal(sky.outdoorFog,outside)
        assert.ok(Math.abs(sky.fog.density-MathUtils.lerp(outside,inside,depth))<1e-9)
      }
    }
    assert.equal(sky.outdoorFog,start)
  }
})

test('range fog / clear sunrise and sunset retain the skyline and fade continuously into the night',()=>{
  const sky=new Sky(new Scene(),true),eye=new Vector3(),veil=new Vector4()
  const site={latitude:23.16,longitude:113.353,utcOffset:8}
  for(const season of seasons){
    const weather={...fairWeather(),season}
    const {sunrise,sunset}=solar(12,season,site)
    for(const horizon of [sunrise,sunset]){
      const direction=horizon===sunset?1:-1
      let previous=1
      for(let minute=-30;minute<=35;minute++){
        sky.update(0,horizon+direction*minute/60,eye,0,weather,site)
        setRangeFog(veil,sky.outdoorFog,170,153)
        const contrast=pass(100,veil)
        if(minute===-10)assert.ok(contrast>.92)
        if(minute===0)assert.ok(contrast>.86)
        assert.ok(contrast<=previous&&(minute===-30||previous-contrast<.01))
        previous=contrast
      }
      assert.equal(sky.outdoorFog,.00424)
    }
  }
})

test('range fog / direct output protects near crowns but does not leave distant trees behind',()=>{
  const veil=new Vector4()
  for(const [land,trees] of [[240,229],[170,153],[143,153]])for(const density of [.0016,.003202,.00424,.0064,.026984]){
    setRangeFog(veil,density,land,trees)
    for(let d=1;d<=Math.min(land,trees);d++){
      const haze=1-pass(d,veil)
      const adjusted=(value:number)=>haze*MathUtils.lerp(.085,1,MathUtils.smoothstep(value,.027,.45))
      const tree=adjusted(Math.max(haze,d*veil.w-.36))
      if(d<=55||density>=.00424)assert.equal(tree,adjusted(haze))
      if(d*veil.w>=.8)assert.ok(Math.abs(tree-haze)<.001)
    }
  }
})
