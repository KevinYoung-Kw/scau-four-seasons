// SPDX-License-Identifier: MIT
// Rebuild the articulation graph from measurements in vehicle space. The GLB
// stays in metres, +X left, +Y up, +Z forward. Simulation owns every angle.
import * as T from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import type {Mount,Vec,Wheel} from './schema'

export type MountFrame={
  steer:number;speed:number;first:boolean;brake:boolean;lights:boolean;doors:number[];crank:number
  wheels:{travel:number;angle:number;rotation:number;contact:boolean}[]
}
type Part=T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>
const origin:Vec=[0,0,0]
const unit=(v:Vec)=>new T.Vector3(...v).normalize()
const fork=(m:Mount)=>m.kind==='bike'||m.kind==='trike'||m.kind==='board'
const clamp=(v:number)=>Math.min(1,Math.max(0,v))
export function steeringAngle(m:Mount,steer:number){
  if(!m.steering.meshes.length)return 0
  const axis=m.steering.axis
  // The extracted passenger car columns point away from the driver. Bus
  // columns point towards the driver. In either case the inside hand drops.
  return steer*(fork(m)?Math.sign(axis[1]):axis[2]>0?-1.15:1.15)
}
function marker(parent:T.Object3D,name:string,p:Vec=origin,relative:Vec=origin){
  const g=new T.Group()
  g.name=name
  g.position.set(p[0]-relative[0],p[1]-relative[1],p[2]-relative[2])
  parent.add(g)
  return g
}
function bounds(part:Part){
  if(!part.geometry.boundingBox)part.geometry.computeBoundingBox()
  return part.geometry.boundingBox!
}

// The fleet export stores linear base colour and a normalized
// (roughness,metalness) pair per vertex. Special finishes survive batching.
function paint(part:Part){
  const mat=part.material
  part.castShadow=!mat.transparent&&!/^(Cabin|cockpit|Belt)/i.test(part.name)
  part.receiveShadow=!mat.transparent
  if(mat.transparent){
    mat.depthWrite=false
    mat.forceSinglePass=true
    part.renderOrder=1
  }
  if(!part.geometry.hasAttribute('_coat'))return
  mat.customProgramCacheKey=()=> 'campus-fleet-coat-1'
  mat.onBeforeCompile=program=>{
    program.vertexShader='attribute vec2 _coat; varying vec2 vFinish;\n'+
      program.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvFinish = _coat;')
    program.fragmentShader='varying vec2 vFinish;\n'+program.fragmentShader
      .replace('#include <roughnessmap_fragment>','float roughnessFactor=clamp(vFinish.x,.14,1.);')
      .replace('#include <metalnessmap_fragment>','float metalnessFactor=clamp(vFinish.y,0.,1.);')
      .replace('#include <opaque_fragment>',`
        #ifndef USE_ENVMAP
          vec3 eyeDir=normalize(vViewPosition);
          vec3 reflected=transformDirectionByInverseViewMatrix(reflect(-eyeDir,normal),viewMatrix);
          vec3 above=mix(vec3(.91,.96,.99),vec3(.25,.53,.86),clamp(reflected.y,0.,1.));
          vec3 ambient=mix(vec3(.11,.14,.105),above,smoothstep(-.07,.18,reflected.y));
          float fresnel=pow(1.-abs(clamp(dot(normal,eyeDir),-1.,1.)),4.);
          outgoingLight+=ambient*pow(1.-roughnessFactor,2.)*
            (vec3(.042+.39*fresnel)+.71*diffuseColor.rgb*metalnessFactor);
        #endif
        #include <opaque_fragment>`)
  }
}

// Recover the existing amber speed needle on the right hand dial. Its two
// rings of vertices describe the pin, tip and slope of the gauge surface.
// The other dial is left alone: the vehicle frame supplies no engine RPM.
function speedometer(dial:Part,centreX:number){
  const {position:p,normal:n,color:c}=dial.geometry.attributes
  if(!c||!n)return
  const verts:{i:number;point:T.Vector3;normal:T.Vector3}[]=[]
  for(let i=0;i<p.count;i++){
    if(p.getX(i)>=centreX||Math.abs(c.getX(i)-.867)>.0001||Math.abs(c.getY(i)-.26)>.0001||
      Math.abs(c.getZ(i)-.013)>.0001)continue
    verts.push({i,point:new T.Vector3().fromBufferAttribute(p,i),normal:new T.Vector3().fromBufferAttribute(n,i)})
  }
  if(verts.length!==20)return
  verts.sort((a,b)=>a.point.x-b.point.x)
  const end=(i:number)=>verts.slice(i,i+10).reduce((v,a)=>v.add(a.point),new T.Vector3()).multiplyScalar(.1)
  const pin=end(10),d=end(0).sub(pin)
  if(d.x>-.02||d.x<-.04||d.y<=.01||d.z<=0)return
  const axis=new T.Vector3(0,-d.z,d.y).normalize(),rest=Math.atan2(Math.hypot(d.y,d.z),d.x)
  const q=new T.Quaternion(),v=new T.Vector3()
  let last=0
  dial.userData.speedNeedle=true
  return (f:MountFrame)=>{
    const angle=f.first?-.58+4.3*clamp(Math.abs(f.speed)*3.6/120)-rest:0
    if(last===angle)return
    last=angle
    q.setFromAxisAngle(axis,angle)
    for(const {i,point,normal} of verts){
      v.copy(point).sub(pin).applyQuaternion(q).add(pin)
      p.setXYZ(i,v.x,v.y,v.z)
      v.copy(normal).applyQuaternion(q)
      n.setXYZ(i,v.x,v.y,v.z)
    }
    p.needsUpdate=n.needsUpdate=true
  }
}

// The passenger-car family bakes its instrument glass into Cabin. Recover
// each flat, dark face once and inset the readout on the actual display.
// An unrelated cabin with different geometry keeps its original trim.
function instruments(cabin:Part){
  if(typeof document==='undefined')return
  const {position:p,normal:n,color:c}=cabin.geometry.attributes
  if(!c||!n)return
  const groups=[new T.Box3(),new T.Box3()],v=new T.Vector3()
  for(let i=0;i<p.count;i++){
    if(n.getZ(i)>-.8||n.getY(i)<.2||Math.abs(n.getX(i))>.001)continue
    if(Math.abs(c.getX(i)-.004)>.0001||Math.abs(c.getY(i)-.018)>.0001||Math.abs(c.getZ(i)-.025)>.0001)continue
    groups[p.getX(i)>.2?1:0].expandByPoint(v.fromBufferAttribute(p,i))
  }
  const screens:((f:MountFrame)=>void)[]=[]
  groups.forEach((face,i)=>{
    const size=face.getSize(v),height=Math.hypot(size.y,size.z)
    if(size.x<.18||size.x>.38||height<.04||height>.18)return
    const canvas=document.createElement('canvas'),w=canvas.width=320,h=canvas.height=Math.round(w*height/size.x)
    const ctx=canvas.getContext('2d')
    if(!ctx)return
    const tex=new T.CanvasTexture(canvas)
    tex.colorSpace=T.SRGBColorSpace
    const screen=new T.Mesh(new T.PlaneGeometry(size.x-.004,height-.004),
      new T.MeshBasicMaterial({map:tex,toneMapped:false}))
    screen.name='Display'+i
    screen.userData.instrument=true
    screen.position.copy(face.getCenter(new T.Vector3()))
    screen.rotation.set(-Math.atan2(size.z,size.y),Math.PI,0,'YXZ')
    screen.translateZ(.001)
    cabin.add(screen)
    let state=-1
    screens.push(f=>{
      screen.visible=f.first
      if(!screen.visible)return
      const km=Math.round(Math.abs(f.speed)*3.6)
      const key=km*8+(f.speed<-.1?4:0)+(f.brake?2:0)+(f.lights?1:0)
      if(key===state)return
      state=key
      ctx.fillStyle='#0d242c'
      ctx.fillRect(0,0,w,h)
      ctx.textBaseline='middle'
      ctx.textAlign='center'
      ctx.fillStyle=f.brake?'#ff7853':'#8bd2cf'
      ctx.font='600 36px sans-serif'
      ctx.fillText(f.speed<-.1?'R':km?'D':'–',37,h*.46)
      ctx.fillStyle='#f3feff'
      ctx.font='600 '+Math.round(Math.min(99,h*.82))+'px sans-serif'
      ctx.fillText(String(km),146,h*.48,154)
      ctx.fillStyle='#a7dcdd'
      ctx.font='500 26px sans-serif'
      ctx.fillText('km/h',263,h*.5)
      if(i===0){
        ctx.fillStyle='#315158'
        ctx.fillRect(19,h*.82,282,5)
        ctx.fillStyle=f.brake?'#ff7853':'#4dd7c4'
        ctx.fillRect(19,h*.82,282*clamp(km/120),5)
      }
      if(f.lights){
        ctx.fillStyle='#7ff0ba'
        ctx.fillRect(249,7,29,4)
      }
      tex.needsUpdate=true
    })
  })
  return (f:MountFrame)=>{for(const draw of screens)draw(f)}
}
function footprint(){
  const pixels=new Uint8Array(32*32*4)
  for(let i=0;i<1024;i++){
    const d=((i%32-15.5)**2+((i>>5)-15.5)**2)/256
    pixels.set([23,25,29,Math.round(186*Math.max(0,1-d)**2)],4*i)
  }
  const map=new T.DataTexture(pixels,32,32)
  map.magFilter=map.minFilter=T.LinearFilter
  map.needsUpdate=true
  return new T.MeshBasicMaterial({map,transparent:true,depthWrite:false,polygonOffset:true,
    polygonOffsetFactor:-1,polygonOffsetUnits:-1})
}
// The shopping cart's caster plate leads its rolling axle. If no surveyed
// pin was supplied, average the extrema of the flat upper mounting plate.
function caster(w:Wheel,swivel?:Part):Vec{
  const measured=w.casterPivot
  if(measured)return measured
  if(!swivel)return w.hub
  const p=swivel.geometry.attributes.position,h=bounds(swivel).max.y
  const b=new T.Box3(),v=new T.Vector3()
  for(let i=0;i<p.count;i++)if(p.getY(i)>h-.001)b.expandByPoint(v.fromBufferAttribute(p,i))
  return b.getCenter(v).toArray() as Vec
}
export async function loadMount(m:Mount){
  const {scene}=await new GLTFLoader().loadAsync('fleet/'+m.id+'.glb')
  return bindMount(m,scene)
}
export function bindMount(m:Mount,scene:T.Group){
  const root=new T.Group(),parts=new Map<string,Part>(),used=new Set<string>()
  root.name=m.name;root.userData.mount=m.id
  const glazing:{mat:T.MeshStandardMaterial;alpha:number}[]=[]
  const lights:{mat:T.MeshStandardMaterial;mode:'head'|'stop'|'reverse'|'indicator'}[]=[]
  const matrix=new T.Matrix4()
  for(const node of [...scene.children]){
    const part=node as Part,name=part.name
    part.updateMatrix()
    if(!part.isMesh||part.children.length||!part.material.isMeshStandardMaterial||
      !part.matrix.equals(matrix)||parts.has(name))throw Error(m.id+' expects flat, unique fleet node '+name)
    // A source GLB can use the same base material on a lens and tailgate.
    // Give each runtime light/finish private state without copying geometry.
    part.material=part.material.clone()
    paint(part)
    const mat=part.material
    if(mat.transparent){
      const alpha=/roof/i.test(name)?.44:/lens|lamp/i.test(name)?.145:/front|shield/i.test(name)?.225:.28
      glazing.push({mat,alpha});mat.opacity=alpha
    }
    if(/^(frontlamps|headlamp|vehicleheadlamp|worklights|lamp|lowbeam)$/i.test(name)||
      name==='Lens'&&m.kind==='tractor'){
      mat.emissive.setHex(0xfff5dd)
      lights.push({mat,mode:'head'})
      if(!root.getObjectByName('Beam')){
        const box=bounds(part),v=box.getCenter(new T.Vector3())
        marker(part,'Beam',[v.x,v.y,box.max.z+.024])
      }
    }else if(/^(stop|brake|brakelight|stoplamp|vehiclestop|taillamps)$/i.test(name)){
      mat.emissive.setHex(0xff140c)
      lights.push({mat,mode:'stop'})
    }else if(/^reverse$/i.test(name)){
      mat.emissive.setHex(0xfff7e9)
      lights.push({mat,mode:'reverse'})
    }else if(/^(signal|indicators)$/i.test(name)){
      mat.emissive.setHex(0xff8e1c)
      lights.push({mat,mode:'indicator'})
    }
    parts.set(name,part)
    root.add(part)
  }
  function mount(parent:T.Object3D,p:Vec,name:string){
    const mesh=parts.get(name)
    if(!mesh||used.has(name))throw Error(m.id+' missing or multiply bound node '+name)
    used.add(name)
    mesh.position.set(-p[0],-p[1],-p[2])
    parent.add(mesh)
  }
  const cabin=parts.get('Cabin'),dial=parts.get('Dashboard')
  const dashboard=m.kind==='car'&&cabin&&dial?instruments(cabin):undefined
  const needle=dashboard&&dial?speedometer(dial,m.steering.pivot[0]):undefined
  const shade=footprint()
  const plane=new T.PlaneGeometry().rotateX(-Math.PI/2)
  const wheels=m.wheels.map((w,i)=>{
    const suffix=w.mesh.replace(/^(Tyre|Hub|wheel)/i,'')
    const swivel='Swivel'+suffix
    const pivot=caster(w,parts.get(swivel))
    const strut=marker(root,'Strut'+i,pivot)
    const joint=marker(strut,'Knuckle'+i)
    const axle=marker(joint,'Axle'+i,w.hub,pivot)
    mount(axle,w.hub,w.mesh)
    for(const name of [swivel,'Brake'+suffix,'Pad'+suffix,'caliper'+suffix]){
      if(parts.has(name))mount(joint,pivot,name)
    }
    const patch=new T.Mesh(plane,shade)
    patch.name='Contact'+i
    patch.scale.set(w.width*2.22,1,w.radius*2.27)
    root.add(patch)
    return {strut,joint,axle,patch,pivot,w,axis:w.steer&&fork(m)?unit(m.steering.axis):new T.Vector3(0,1,0)}
  })
  const {steering,pedals}=m
  const column=marker(root,'Column',steering.pivot)
  const axis=unit(steering.axis)
  for(const name of steering.meshes)mount(column,steering.pivot,name)
  steering.grips.forEach((p,j)=>marker(column,'Grip'+j,p,steering.pivot))
  const doors=m.doors.map((door,i)=>{
    const pivot=marker(root,'Hinge'+i,door.hinge)
    for(const name of door.meshes)mount(pivot,door.hinge,name)
    marker(pivot,'Handle'+i,door.handle,door.hinge)
    const step=door.step?marker(root,'Step'+i):undefined
    if(step&&door.step)mount(step,origin,door.step.mesh)
    if(door.inner)marker(pivot,'Inner'+i,door.inner,door.hinge)
    if(door.rail)marker(root,'Rail'+i,door.rail)
    if(door.sill)marker(step??root,'Sill'+i,door.sill,door.step?.slide)
    return {door,pivot,step,axis:unit(door.axis)}
  })
  for(const [i,s] of m.seats.entries()){
    marker(root,'Hip'+i,s.hip).rotation.y=s.yaw??0
    marker(root,'Eye'+i,s.eye).rotation.y=s.yaw??0
    marker(root,'Exit'+i,s.exit)
    s.approach?.forEach((p,j)=>marker(root,'Approach'+i+'_'+j,p))
    if(i!==0||!pedals)s.feet.forEach((p,j)=>marker(root,'Foot'+i+'_'+j,p))
  }
  const turnCrank=(()=>{
    if(!pedals)return
    const crank=marker(root,'CrankAxis',pedals.pivot),rod=unit(pedals.axis)
    const platforms:T.Group[]=[]
    for(const name of pedals.meshes){
      const foot=name==='PedalLeft'?0:name==='PedalRight'?1:-1
      if(foot===-1){mount(crank,pedals.pivot,name);continue}
      const part=parts.get(name)
      if(!part)throw Error('Missing pedal '+name)
      const axle=bounds(part).getCenter(new T.Vector3()).toArray() as Vec
      const platform=marker(crank,'PedalAxis'+foot,axle,pedals.pivot)
      mount(platform,axle,name)
      marker(platform,'Foot0_'+foot,m.seats[0].feet[foot],axle)
      platforms.push(platform)
    }
    if(platforms.length!==2)throw Error(m.id+' requires two pedal platforms')
    return (angle:number)=>{
      crank.quaternion.setFromAxisAngle(rod,angle)
      for(const platform of platforms)platform.quaternion.copy(crank.quaternion).invert()
    }
  })()
  function update(f:MountFrame){
    for(let i=0;i<wheels.length;i++){
      const {strut,joint,axle,patch,pivot,w,axis:pin}=wheels[i]
      const s=f.wheels[i]
      const angle=s?.angle??(w.steer?f.steer:0)
      strut.position.y=pivot[1]+(s?.travel??0)
      joint.quaternion.setFromAxisAngle(pin,angle)
      axle.rotation.x=(s?.rotation??0)%(2*Math.PI)
      patch.visible=s?.contact??true
      if(patch.visible){
        patch.position.copy(axle.position).applyQuaternion(joint.quaternion).add(strut.position)
        patch.position.y+=Math.min(.008,w.radius*.05)-w.radius
        patch.rotation.y=angle
      }
    }
    column.quaternion.setFromAxisAngle(axis,steeringAngle(m,f.steer))
    turnCrank?.(f.crank)
    for(let i=0;i<doors.length;i++){
      const {door,pivot,step,axis}=doors[i],t=clamp(f.doors[i]??0)
      pivot.quaternion.setFromAxisAngle(axis,door.angle*t)
      if(door.step&&step)step.position.fromArray(door.step.slide).multiplyScalar(clamp((t-.25)/.55))
      if(door.slide){
        const [x,y,z]=door.hinge,[dx,dy,dz]=door.slide
        // Clear the seals first, then retract along the outside of the coach.
        pivot.position.set(x+dx*clamp(t/.22),y+dy*t,z+dz*clamp((t-.18)/.82))
      }
    }
    dashboard?.(f)
    needle?.(f)
    for(const {mat,alpha} of glazing)mat.opacity=f.first?Math.min(alpha,.035):alpha
    for(const {mat,mode} of lights)mat.emissiveIntensity=mode==='head'?(f.lights?2.8:.042):
      mode==='stop'?(f.brake?3.55:f.lights?.45:.046):
      mode==='reverse'?(f.speed<-.1?1.9:0):f.lights?.09:.01
  }
  update({brake:false,first:false,speed:0,lights:false,steer:0,crank:0,wheels:[],doors:[]})
  return {root,update}
}
