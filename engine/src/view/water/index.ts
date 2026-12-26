// SPDX-License-Identifier: MIT
import * as T from 'three'
import type {Basin} from '../../content/water'
import {clamp} from '../../kernel/math'
import {HZ} from '../../kernel/protocol'
import type {World} from '../../kernel/world'
import {wakeLifetime} from '../../systems/wake'
import type {Precipitation} from '../precipitation'
import {forestReach,setRangeFog,terrainReach} from '../lighting/rangeFog'
import {ReceiverVisibility} from '../lighting/receiver'
import {planarReflection} from '../reflection'
import type {Sky} from '../sky'
import {medium} from './medium'
import {cornerScale} from '../projection'
import {basinBed} from './bed'
import {WaterFootprint} from './footprint'
import {waterFragment,waterVertex} from './material'
import {spray} from './spray'
import {slopes} from './waves'

function basinShape(body:Basin){
  const positions=new Float32Array(body.faces.length*9)
  const parts:T.Box3[]=[]
  let offset=0
  for(const face of body.faces){
    const box=new T.Box3()
    for(const p of face){
      positions.set(p,offset);offset+=3
      box.expandByPoint(new T.Vector3(...p))
    }
    parts.push(box)
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.BufferAttribute(positions,3))
  g.computeBoundingBox()
  return {g,box:g.boundingBox!,parts}
}

export function createWater(scene:T.Scene,w:World,sky:Sky,weather:Precipitation,compact:boolean,software:boolean){
  const water=w.physics.water
  if(!water.bodies.length)return
  const small=compact||software
  const terrain=terrainReach(compact,software),forest=forestReach(small)
  // Software streams less land than forest. Draw up to the bank's limit
  // so the surface never disappears before the shared haze covers it.
  const reach=software?terrain:compact?175:238
  const veil=new T.Vector4()
  setRangeFog(veil,sky.outdoorFog,terrain,forest)
  const map=slopes(),day={value:1}
  const land=w.physics.stream?.data
  const bed=land&&water.floor?basinBed(land,water.floor,map,day,weather.uniforms.weatherTime):undefined
  const count=software?5:compact?9:16
  const shared={
    ...weather.uniforms,day,cloud:{value:0},veil:{value:veil},waveMap:{value:map},
    lightPower:{value:1},lightColor:{value:sky.sun.color},sunDir:{value:new T.Vector3()},zenith:{value:sky.zenith},
    bedMap:{value:bed?.info??map},bedUV:{value:bed?.uv??new T.Vector4()}
  }
  const underwater=medium(map,day,shared.weatherTime,shared.sunDir)
  const drops=spray(shared.skyTint,small)
  // Each body owns its depth material, but the program is shared. Offer
  // one real receiver to warm the cache without an extra depth draw.
  let receiver:T.Mesh<T.BufferGeometry,T.ShaderMaterial>|undefined
  const root=new T.Group()
  root.name='地表水';root.add(drops.mesh)
  if(bed)root.add(bed.mesh)
  scene.add(root)
  let selected:Basin|undefined
  const footprint=new WaterFootprint()
  const sheets=water.bodies.map(body=>{
    const {g,box,parts}=basinShape(body)
    const flat=box.max.y-box.min.y<.025
    const guard=flat&&!software?new ReceiverVisibility():undefined
    const reflection=planarReflection({height:(box.max.y+box.min.y)*.5,compact,software,maxSize:compact?292:650,
      active:()=>selected===body&&!guard?.hidden,
      prepare:mirror=>footprint.prepare(mirror,g,reflection.uniforms.reflectionTexel.value),
      include:o=>o!==root&&o.userData.reflect!==false&&footprint.include(o)})
    const uniforms={
      ...T.UniformsUtils.clone(T.UniformsLib.lights),...shared,...reflection.uniforms,
      flow:{value:new T.Vector2(...body.flow)},depth:{value:body.depth},carved:{value:body.carve&&bed?1:0},
      splashes:{value:Array.from({length:count},()=>new T.Vector4())},wakeCount:{value:0}
    }
    const mat=new T.ShaderMaterial({lights:true,defines:{MAX_WAKES:count},uniforms,transparent:true,
      side:T.DoubleSide,depthWrite:true,vertexShader:waterVertex,fragmentShader:waterFragment})
    mat.forceSinglePass=true
    const mesh=new T.Mesh(g,mat)
    mesh.userData.waterId=body.id
    mesh.name=body.name+' · '+body.id;mesh.receiveShadow=true;mesh.visible=false
    mesh.renderOrder=-4
    root.add(mesh)
    reflection.bind(mesh)
    const depth=guard?.bind(mesh,()=>selected===body)
    if(depth&&!receiver)receiver=new T.Mesh(g,depth)
    return {body,box,parts,mesh,flat,uniforms,guard}
  })
  const frustum=new T.Frustum(),clip=new T.Matrix4()
  let visible=0,active=0,near=false,submerged=0,waterline=0,throughWater=false
  const mirrorRange=compact?36:73
  function update(camera:T.PerspectiveCamera,height:number){
    const eye=camera.position,tick=w.state.tick,entries=w.wakes.samples
    const hit=water.at(eye.x,eye.z,eye.y)??water.at(eye.x,eye.z)
    // A partly wet near plane needs the same optical calculation as a
    // submerged lens. The actual depth remains zero until the eye crosses.
    const signed=hit?hit.level-eye.y:-Infinity
    const bound=camera.near*cornerScale(camera)
    throughWater=!!hit&&signed>=-bound-.014&&signed<=hit.body.depth+.015
    waterline=throughWater?signed:0
    submerged=Math.max(0,waterline)
    frustum.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    day.value=sky.day;shared.cloud.value=sky.overcast
    setRangeFog(veil,sky.outdoorFog,terrain,forest)
    shared.sunDir.value.subVectors(sky.sun.position,sky.sun.target.position).normalize()
    shared.lightPower.value=sky.outdoorSun*.39
    visible=active=0;near=false;selected=undefined
    let closest=mirrorRange
    for(const {body,box,parts,flat,mesh,uniforms:u} of sheets){
      mesh.visible=false
      u.wakeCount.value=0
      if(box.distanceToPoint(eye)>reach||!frustum.intersectsBox(box))continue
      // Non-convex canals can span kilometres with a dry centre. Use real
      // face bounds when deciding whether a reflection is worth rendering.
      let distance=Infinity
      for(const part of parts)if(frustum.intersectsBox(part))distance=Math.min(distance,part.distanceToPoint(eye))
      if(distance>reach)continue
      if(flat&&!software&&distance<closest&&eye.y>box.max.y+.003&&footprint.inView(frustum,mesh.geometry)){
        selected=body;closest=distance
      }
      mesh.visible=true;visible++
      if(distance<50)near=true
      for(let i=entries.length-1;i>=0&&u.wakeCount.value<count;i--){
        const e=entries[i]
        if(e.water!==body.id||Math.hypot(e.at[0]-eye.x,e.at[2]-eye.z)>42)continue
        const age=(tick-e.tick)/HZ
        const life=e.impulse?wakeLifetime:1.68
        if(age<0||age>life)continue
        const strength=e.power*Math.pow(clamp(1-age/life),1.38)
        const radius=e.radius+age*(e.impulse?1.46:.88)
        const h=e.impulse?.07:age*.21
        u.splashes.value[u.wakeCount.value++].set(e.at[0]+e.heading[0]*h,e.at[2]+e.heading[1]*h,radius,strength)
      }
      active+=u.wakeCount.value
    }
    // Looking straight down underwater culls the free surface, not the bed.
    bed?.update(eye,visible>0||throughWater)
    drops.update(entries,tick,height,eye)
  }
  // One shared surface program, independent of basin depth and visibility.
  return {update,receiver,surface:sheets[0]?.mesh,get near(){return near},get submerged(){return submerged},get throughWater(){return throughWater},
    render(renderer:T.WebGLRenderer,camera:T.PerspectiveCamera){underwater(renderer,scene,camera,waterline)},
    get metrics(){
    const probe=sheets.find(s=>s.body===selected)?.guard
    return {areas:sheets.length,visible,sampling:probe?.samples,hidden:probe?.hidden,skipped:probe?.skipped,reflection:sheets.find(s=>s.mesh.visible&&s.uniforms.reflectionEnabled.value)?.body.id,
      wakeCount:active,particles:drops.count,bedFaces:bed?.triangles??0,submerged}
  }}
}
