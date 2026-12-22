// SPDX-License-Identifier: MIT
// Offline contact sheets. Reuse runtime geometry, decoded canopy masks,
// planted instance transforms and signed material channels. Studio lighting
// is for comparing shapes without render distance, weather or sky changes.
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js'
import {tree} from '../../../src/view/botany/forms'
import {groundcover} from '../../../src/view/botany/understory'
import {twigs} from '../../../src/view/botany/atlas'
import {assembleApron} from '../../../src/view/aprons'

const W=768,H=536,scale=W/H,background='#edf0ee'
const canvas=document.createElement('canvas')
const renderer=new T.WebGLRenderer({canvas,alpha:false,antialias:true,preserveDrawingBuffer:true})
renderer.setSize(W,H)
renderer.shadowMap.enabled=true
renderer.shadowMap.type=T.PCFShadowMap
renderer.setClearColor(background)
const loader=new GLTFLoader(),scene=new T.Scene()
const camera=new T.OrthographicCamera(-scale,scale,1,-1,.01,40)
const hemi=new T.HemisphereLight(0xfff9f2,0xb6c6dc,1.49)
const key=new T.DirectionalLight(0xfff4e1,1.73)
key.position.set(-3.2,7,4)
key.castShadow=true
key.shadow.mapSize.set(1536,1536)
Object.assign(key.shadow,{bias:-.00019,normalBias:.0025,radius:3.2})
Object.assign(key.shadow.camera,{near:.1,far:19,left:-2,right:2,top:2,bottom:-2})
const fill=new T.DirectionalLight(0xe5f2ff,.62)
fill.position.set(5,4,-3)
const pm=new T.PMREMGenerator(renderer),room=new RoomEnvironment()
scene.environment=pm.fromScene(room,.064).texture
scene.environmentIntensity=.27
pm.dispose()
room.dispose()
const floor=new T.Mesh(new T.PlaneGeometry(48,48),new T.ShadowMaterial({opacity:.24,color:0x203731}))
floor.rotation.x=-Math.PI/2
floor.receiveShadow=true
scene.add(hemi,key,fill,floor)
const decode=data=>Uint8Array.from(atob(data),c=>c.charCodeAt(0))
const asTexture=tex=>{
  tex.colorSpace=T.SRGBColorSpace
  tex.needsUpdate=true
  return tex
}
function wood(spec){
  const obj=new T.Group()
  const {wood,leaves}=tree(spec.family,0,false)
  obj.add(new T.Mesh(wood,new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide})))
  const tex=twigs(false),img=tex.image,c=img.getContext('2d'),data=c.getImageData(0,0,img.width,img.height)
  // The generator encodes leaf illumination, petal mask and twig mask in RGB.
  const bytes=data.data
  for(let i=0;i<bytes.length;i+=4){
    const bloom=spec.family==='flower'&&bytes[i+1]>80,branch=bytes[i+2]>90
    const rgb=bloom?[255,143,182]:branch?[89,69,43]:spec.family==='cypress'?[70,112,91]:[114,149,66]
    const shade=.46+.69*bytes[i]/255
    for(let j=0;j<3;j++)bytes[i+j]=Math.min(255,Math.round(rgb[j]*shade))
  }
  c.putImageData(data,0,0)
  tex.premultiplyAlpha=false
  obj.add(new T.Mesh(leaves,new T.MeshStandardMaterial({map:asTexture(tex),side:T.DoubleSide,alphaTest:.39})))
  return obj
}
function asPaint(root){
  const mat=new T.MeshStandardMaterial({side:T.DoubleSide,vertexColors:true})
  const seen=new Set()
  root.traverse(obj=>{
    if(!obj.isMesh)return
    obj.material=mat
    const g=obj.geometry
    if(seen.has(g))return
    seen.add(g)
    const ink=g.getAttribute('ink'),colors=[]
    for(let i=0;i<ink.count;i++)
      colors.push(...new T.Color().setRGB(ink.getX(i),ink.getY(i),ink.getZ(i),T.SRGBColorSpace).toArray())
    g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    g.computeVertexNormals()
  })
  return root
}
function finish(spec,size,pixels){
  const tile=document.createElement('canvas')
  tile.width=tile.height=size
  const c=tile.getContext('2d'),data=c.createImageData(size,size),d=data.data
  const rgb=spec.tone?spec.tone.match(/../g).map(s=>parseInt(s,16)):[239,237,230]
  const channel='rgb'.indexOf(spec.channel),[u,v]=spec.pitch
  const px=size/(u*4)
  for(let y=0,i=0;y<size;y++)for(let x=0;x<size;x++,i+=4){
    const a=x/px,b=y/px,ty=Math.floor(b/v),tx=Math.floor((a+ty*u/2)/u)
    const joint=Math.min((a+ty*u/2)%u,b%v)<(spec.kind===89?.0044:.0034)
    const fn=val=>val-Math.floor(val)
    const grain=.063*fn(Math.sin(27*x+74*y)*4385)
    const tone=channel>=0?pixels[i+channel]/255:
      .88+grain+fn(Math.sin(tx*7.3+ty*5.9)*177)*.099-(joint?.29:0)
    for(let k=0;k<3;k++)d[i+k]=Math.round(rgb[k]*tone)
    d[i+3]=255
  }
  c.putImageData(data,0,0)
  const tex=asTexture(new T.CanvasTexture(tile))
  tex.wrapT=tex.wrapS=T.RepeatWrapping
  tex.anisotropy=4
  if(!spec.channel)tex.repeat.set(1,1)
  const m=new T.Mesh(new T.BoxGeometry(1.21,.037,1.21),[
    ...Array.from({length:2},()=>new T.MeshLambertMaterial({color:0x938e80})),
    new T.MeshStandardMaterial({map:tex}),...Array.from({length:3},()=>new T.MeshLambertMaterial({color:0x938e80}))])
  return m
}
function free(root){
  const resources=new Set()
  root.traverse(o=>{
    if(o.isInstancedMesh)o.dispose()
    if(o.geometry)resources.add(o.geometry)
    if(o.material)for(const m of [o.material].flat()){
      resources.add(m)
      for(const v of Object.values(m))if(v?.isTexture)resources.add(v)
    }
  })
  for(const r of resources){
    r.dispose()
    r.image?.close?.()
  }
}
function photo(root,kind,id,view){
  const plant=kind==='tree'||kind==='cover'
  const box=new T.Box3().setFromObject(root,true),dim=box.getSize(new T.Vector3())
  const c=box.getCenter(new T.Vector3()),side=Math.max(dim.x,dim.z,dim.y)
  if(!Number.isFinite(side)||!side)throw Error('No measurable shape '+id)
  const rig=new T.Group()
  rig.add(root)
  root.position.sub(c)
  const s=2/side
  rig.scale.setScalar(s)
  floor.position.y=-dim.y*s*.5-.002
  root.traverse(o=>{
    if(o.isMesh){o.castShadow=true;o.receiveShadow=true}
  })
  scene.add(rig)
  let angle=dim.x>dim.z?.49:1.08
  let tilt=kind==='cover'?.39:plant?.105:kind==='finish'?.89:kind==='apron'?1.06:.46
  if(kind==='model'&&dim.y/side<.088)tilt=.93
  if(view){
    angle+=view.turn??0
    tilt=view.tilt??tilt
  }
  camera.position.set(10*Math.sin(angle)*Math.cos(tilt),10*Math.sin(tilt),10*Math.cos(angle)*Math.cos(tilt))
  camera.lookAt(0,0,0)
  camera.updateMatrixWorld()
  // Tight fit to the actual vertices. Instanced boxes may be much wider
  // than their silhouettes on long angled façades.
  const viewBox=new T.Box3(),q=new T.Vector3(),m=new T.Matrix4(),t=new T.Matrix4()
  rig.updateMatrixWorld(true)
  rig.traverse(obj=>{
    if(!obj.isMesh)return
    const p=obj.geometry.attributes.position
    if(!p)return
    const count=obj.isInstancedMesh?obj.count:1
    for(let k=0;k<count;k++){
      m.multiplyMatrices(camera.matrixWorldInverse,obj.matrixWorld)
      if(obj.isInstancedMesh){obj.getMatrixAt(k,t);m.multiply(t)}
      for(let i=0;i<p.count;i++)viewBox.expandByPoint(q.fromBufferAttribute(p,i).applyMatrix4(m))
    }
  })
  const vc=viewBox.getCenter(q),rx=vc.x,ry=vc.y,ext=viewBox.getSize(q)
  const span=Math.max(ext.x/scale,ext.y)*.61
  camera.top=ry+span;camera.bottom=ry-span
  camera.right=rx+span*scale;camera.left=rx-span*scale
  camera.updateProjectionMatrix()
  renderer.render(scene,camera)
  const data=canvas.toDataURL('image/webp',.91)
  scene.remove(rig)
  free(root)
  return {image:data,metres:dim.toArray().map(n=>+n.toFixed(3))}
}
async function imageSample(data,mime,limit=W){
  const img=await createImageBitmap(new Blob([decode(data)],{type:mime}))
  const pad=document.createElement('canvas')
  pad.width=limit
  pad.height=Math.round(limit*img.height/img.width)
  pad.getContext('2d').drawImage(img,0,0,limit,pad.height)
  img.close()
  return {image:pad.toDataURL('image/webp',.89)}
}
window.paintSample=async({id,kind,spec,data,size,mime,view})=>{
  if(kind==='flight')return imageSample(data,mime)
  if(kind==='texture')return imageSample(data,mime,288)
  let root
  if(kind==='model'){
    const raw=decode(data)
    const glb=mime==='model/gltf-binary'?raw.buffer:
      await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    root=(await loader.parseAsync(glb,'')).scene
  }else if(kind==='cover')root=asPaint(new T.Mesh(groundcover(spec.slot)))
  else if(kind==='tree')root=wood(spec)
  else if(kind==='apron')root=asPaint(assembleApron({spec,data:decode(data)},new T.ShaderMaterial(),false))
  else if(kind==='finish')root=finish(spec,size,decode(data))
  else throw Error('Not a display asset '+id)
  return photo(root,kind,id,view)
}
