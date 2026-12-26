import * as T from 'three'
import {atmosphere} from './lighting/atmosphere'
import {clearNightDensity} from './lighting/rangeFog'
import {ShadowGrid} from './stability'
import type {Season,Weather} from '../systems/weather'
import {solar,type Site} from '../systems/solar'
import {clamp} from '../kernel/math'

// Bake a small tile of multi-scale water vapour once on the CPU. Project it onto
// a shallow layer over the eye so the clouds stay in the distance while moving.
function clouds(){
  const N=256,field=new Float32Array(N*N)
  let state=1761
  const rnd=()=>((state=Math.imul(48271,state)>>>0)/4294967296)
  for(let n=4;n<=128;n*=2){
    const cells=Float32Array.from({length:n*n},rnd)
    const at=(x:number,y:number)=>cells[(x%n)+n*(y%n)]
    const f=(n:number)=>n*n*(3-2*n)
    for(let i=0;i<field.length;i++){
      const x=(i%N)*n/N,y=(i>>8)*n/N
      const u=Math.floor(x),v=Math.floor(y),dx=f(x-u),dy=f(y-v)
      const a=at(u,v)*(1-dx)+at(u+1,v)*dx,b=at(u,v+1)*(1-dx)+at(u+1,v+1)*dx
      field[i]+=(a*(1-dy)+b*dy)*Math.pow(4/n,.82)
    }
  }
  const data=Uint8Array.from(field,x=>255*clamp(x*.46))
  const tex=new T.DataTexture(data,N,N,T.RedFormat)
  tex.magFilter=T.LinearFilter;tex.minFilter=T.LinearMipmapLinearFilter
  tex.generateMipmaps=true
  tex.wrapS=tex.wrapT=T.RepeatWrapping;tex.needsUpdate=true
  return tex
}
const c=(code:number)=>new T.Color(code)
// A running clock changes the sun every frame. Decode each colour stop
// once, then write straight into the existing light and uniform colours.
function ramp(night:number,noon:number,dusk=noon){
  const a=c(night),b=c(noon),low=dusk===noon?b:c(dusk)
  return (out:T.Color,day:number,amber=0)=>out.copy(a).lerp(b,day).lerp(low,amber)
}
const tint={
  zenith:ramp(0x091729,0x2769b4,0x3f5591),
  horizon:ramp(0x465b78,0xc9e3f4,0xffac69),
  cloud:ramp(0x273949,0xfffdfa,0xffc49d),
  slate:ramp(0x1e2e45,0x9bafbc),
  rain:ramp(0x283a4c,0xc6d1d3),
  mist:ramp(0x556278,0xe2e9e6,0xe7d1b8),
  sky:ramp(0x809bc9,0xe9f2ff,0xffe7d0),
  ground:ramp(0x858999,0xbbad9e,0xaa98a7),
  sun:ramp(0x99c9ff,0xffefd5,0xffa75e),
  clearHorizon:c(0xadd4f2),greySky:c(0xc9e0fa),wetGround:c(0x87909d),greySun:c(0xdceaff)
}
const nightKey=new T.Vector3(.55,.82,-.13)
export type {Season} from '../systems/weather'
export class Sky{
  private readonly shadowGrid=new ShadowGrid()
  season:Season='spring'
  sun=new T.DirectionalLight(0xffedcf,2.2)
  sky=new T.HemisphereLight(0xfff9ee,0xafb7c6,1.8)
  fill=new T.DirectionalLight(0xfff6e7,.48)
  fog=new T.FogExp2(0xe3eced,clearNightDensity)
  private uniforms={
    topColor:{value:c(0x6eb3df)},horizon:{value:c(0xe4ecec)},cloud:{value:c(0xfff8ed)},
    sunDir:{value:new T.Vector3()},t:{value:0},overcast:{value:0},mist:{value:0},night:{value:0},noiseMap:{value:clouds()}}
  private globe=new T.Mesh(new T.SphereGeometry(284,40,28),new T.ShaderMaterial({
    uniforms:this.uniforms,side:T.BackSide,depthWrite:false,
    vertexShader:`varying vec3 ray;void main(){ ray=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:atmosphere}))
  private last=-1
  private cloud=-1
  private mist=-1
  private rain=-1
  get day(){return this.daylight}
  get zenith(){return this.uniforms.topColor.value}
  get solarDirection(){return this.uniforms.sunDir.value}
  get overcast(){return this.cloud}
  get reflectedClouds(){
    const u=this.uniforms
    return {reflectedTop:u.topColor,reflectedCloud:u.cloud,reflectedTime:u.t,
      reflectedSun:u.sunDir,reflectedNoise:u.noiseMap,reflectedMist:u.mist}
  }
  private light=new T.Vector3()
  private daylight=1
  shelter=0
  // Distant terrain, trees and water use the world atmosphere. Three's
  // lights follow the local actors and props, including under a roof.
  outdoorSun=this.sun.intensity
  outdoorFog=this.fog.density
  private roomFog=this.outdoorFog
  private readonly rainHaze=new T.Color()
  private readonly blend=new T.Color()
  private readonly skyColor=new T.Color()
  private readonly groundColor=new T.Color()
  private readonly ceiling=c(0xfff4e4)
  private readonly floor=c(0xe7d6be)
  readonly leafTint=new T.Color()
  constructor(scene:T.Scene,compact:boolean){
    this.globe.name='天空'
    this.globe.renderOrder=999;this.globe.frustumCulled=false
    scene.fog=this.fog
    scene.add(this.globe,this.sun,this.sun.target,this.sky,this.fill)
    this.fill.position.set(8,20,7)
    const shadow=this.sun.shadow
    this.sun.castShadow=true
    shadow.mapSize.setScalar(compact?1024:2048)
    Object.assign(shadow.camera,{left:-26,right:26,bottom:-26,top:26,near:1,far:118})
    shadow.camera.updateProjectionMatrix()
    shadow.bias=-.00029;shadow.normalBias=.032;shadow.radius=2.1
  }
  update(time:number,hour:number,eye:T.Vector3,interior:number,weather:Weather,site?:Site,lamp=0,enclosed=0){
    const u=this.uniforms
    u.t.value=time;this.globe.position.copy(eye)
    const {cloud,mist,rain}=weather
    const season=weather.season??'spring'
    if(this.last!==hour||cloud!==this.cloud||mist!==this.mist||this.rain!==rain||this.season!==season){
      this.season=season
      this.last=hour;this.cloud=cloud;this.mist=mist;this.rain=rain
      u.overcast.value=cloud;u.mist.value=mist
      const {direction:[east,elevation,south]}=solar(hour,season,site)
      const day=this.daylight=clamp((elevation+.107)*3.35)
      const amber=clamp((.48-elevation)*2.2)*day
      u.night.value=1-day
      const rainHaze=tint.rain(this.rainHaze,day)
      // A high, unobscured sun leaves a blue horizon. Retain the low sun
      // palette and the original cloud deck at full overcast (.86).
      const blue=T.MathUtils.smoothstep(elevation,.3,.58)*(1-T.MathUtils.smoothstep(cloud,0,.86))*(1-mist)
      tint.horizon(u.horizon.value,day,amber).lerp(tint.clearHorizon,blue)
        .lerp(rainHaze,cloud).lerp(tint.mist(this.blend,day,amber),mist*.87)
      tint.zenith(u.topColor.value,day,amber).lerp(tint.slate(this.blend,day),cloud).lerp(u.horizon.value,mist*.5)
      tint.cloud(u.cloud.value,day,amber).lerp(rainHaze,cloud*.78).multiplyScalar(1-.26*rain)
      this.fog.color.copy(u.horizon.value)
      // Overcast and rain already carry .08 and .22 mist in the simulation.
      // Only stronger mist should reach the dense fog curve. Follow the
      // continuously blended amounts, including a retargeted weather change.
      const dense=T.MathUtils.smoothstep(mist,.22,1)
      // Keep the low golden sun clear. Ease into the night density across
      // twilight, from roughly 4 degrees above the horizon to 6 below.
      const clearDay=T.MathUtils.smoothstep(day,0,.6)*(1-dense)
      const haze=T.MathUtils.lerp(.0007*cloud+.00135*rain+.0125*mist,
        .0024*cloud+.0051*rain+.022*mist,dense)
      this.outdoorFog=T.MathUtils.lerp(clearNightDensity,.0016,clearDay)+haze
      this.roomFog=T.MathUtils.lerp(.00292,.0011,clearDay)+.16*haze
      tint.sky(this.skyColor,day,amber).lerp(tint.greySky,cloud*day*.81)
      tint.ground(this.groundColor,day,amber).lerp(tint.wetGround,rain*.74)
      tint.sun(this.sun.color,day,amber).lerp(tint.greySun,cloud*.89)
      u.sunDir.value.set(east,elevation,south)
      // Keep a soft key after sunset without reflecting a second sun into
      // the sky or throwing infinitely long shadows across a streaming tile.
      this.light.set(east,Math.max(.14,elevation),south).normalize()
      this.light.lerp(nightKey,1-day).normalize()
    }
    const day=this.daylight
    this.shelter=interior
    this.leafTint.setRGB(.089+day*.95,.132+day*.87,.226+day*.71)
      .multiplyScalar(1-.29*cloud-.095*rain)
    // Fold lamp spill into the existing hemisphere. Always start with
    // the unmodified outdoor colours, even if the game clock is paused.
    // An open canopy has daylight on three sides and already casts a
    // shadow. Reserve the full compensation for enclosed or lit rooms.
    const room=Math.max(enclosed,T.MathUtils.smoothstep(lamp,.002,.042))
    const shade=interior*(1-.78*day*(1-room))
    const spill=interior*(1.52-.55*day)*lamp*2.88/(1+2.38*lamp)
    this.sky.intensity=(.73+.62*day+cloud*.38)*(1.-.06*shade)+spill
    this.sky.color.copy(this.skyColor).lerp(this.ceiling,spill/this.sky.intensity)
    this.sky.groundColor.copy(this.groundColor).lerp(this.floor,spill/this.sky.intensity)
    this.outdoorSun=(.31+3.23*day)*(1-cloud*.87)*(1-mist*.63)
    this.sun.intensity=this.outdoorSun*(1-shade*.83)
    this.fill.intensity=.104+shade*(.72+.22*(1-day)+.095*rain)
    this.fog.density=T.MathUtils.lerp(this.outdoorFog,this.roomFog,enclosed)
    this.shadowGrid.follow(this.sun,eye,this.light)
  }
}
