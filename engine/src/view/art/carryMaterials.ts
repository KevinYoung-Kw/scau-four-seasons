// SPDX-License-Identifier: MIT
import * as T from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'

declare const __CAMPUS_CARRY__:Record<string,string>
const shared=typeof __CAMPUS_CARRY__==='undefined'?{}:__CAMPUS_CARRY__
const loader=new GLTFLoader()
export async function decodeCarryModel(encoded:string|ArrayBuffer){
  const data=typeof encoded==='string'?Uint8Array.from(atob(encoded),s=>s.charCodeAt(0)).buffer:encoded
  const {scene}=await loader.parseAsync(data,'')
  scene.updateMatrixWorld(true)
  return scene
}
export function materialMap(encoded:string,repeat=1,colour=false){
  const map=new T.TextureLoader().load('data:image/webp;base64,'+encoded)
  map.repeat.set(repeat,repeat);map.wrapS=map.wrapT=T.RepeatWrapping
  if(colour)map.colorSpace=T.SRGBColorSpace
  map.anisotropy=4
  return map
}
// Most low-poly CC0 meshes have neither UVs nor tangents. Project each
// triangle in local metres and keep the original normals at its edges.
export function textileUV(mesh:T.Mesh,scale:number){
  const src=mesh.geometry
  if(src.getAttribute('uv'))return
  if(src.index)mesh.geometry=src.toNonIndexed()
  const g=mesh.geometry,xyz=g.getAttribute('position')
  const uv=new Float32Array(xyz.count*2)
  const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3(),normal=new T.Vector3()
  for(let i=0;i<xyz.count;i+=3){
    a.fromBufferAttribute(xyz,i);b.fromBufferAttribute(xyz,i+1);c.fromBufferAttribute(xyz,i+2)
    T.Triangle.getNormal(a,b,c,normal)
    const x=Math.abs(normal.x),y=Math.abs(normal.y),z=Math.abs(normal.z)
    for(const [k,q] of [a,b,c].entries()){
      uv[2*(i+k)]=scale*(x>y&&x>z?q.z:q.x)
      uv[2*(i+k)+1]=scale*(y>x&&y>z?q.z:q.y)
    }
  }
  g.setAttribute('uv',new T.BufferAttribute(uv,2))
}
let cloth:ReturnType<typeof fabrics>|undefined
function fabrics(){
  return {
    linen:materialMap(shared['stretch_poplin.webp'],2,true),
    ripstop:materialMap(shared['stretch_poplin_nor_gl.webp'],5),
    canvas:materialMap(shared['denim_nor.webp'],3),
    // Use the green channel as a fibre mask, independent of the source dye.
    thread:materialMap(shared['denim.webp'],2.5),
    grain:materialMap(shared['stretch_poplin_rough.webp'],2)
  }
}
export function fabricMaps(){return cloth??=fabrics()}
const templates=new Map<string,Promise<T.Group>>()
export function luggageModel(kind:'duffel'|'hiking'){
  if(!templates.has(kind))templates.set(kind,decodeCarryModel(shared[kind+'.glb']).then(scene=>{
    scene.traverse(part=>{
      if(!(part instanceof T.Mesh))return
      if(kind==='duffel'&&part.material.name==='dark'){
        // The two rigid hoops in the centre of this mesh are replaced
        // by slack woven straps. Keep the original exterior webbing.
        const pos=part.geometry.getAttribute('position'),keep:number[]=[]
        for(let i=0;i<pos.count;i+=3){
          if(Math.max(Math.abs(pos.getZ(i)),Math.abs(pos.getZ(i+1)),Math.abs(pos.getZ(i+2)))>.14)keep.push(i,i+1,i+2)
        }
        part.geometry.setIndex(keep)
      }
      textileUV(part,kind==='hiking'?63:.8)
      part.castShadow=part.receiveShadow=true
    })
    const bounds=new T.Box3().setFromObject(scene,true),center=bounds.getCenter(new T.Vector3())
    scene.position.set(-center.x,-bounds.min.y,-center.z)
    const root=new T.Group()
    root.scale.setScalar(kind==='hiking'?.199:1.23);root.add(scene)
    return root
  }))
  return templates.get(kind)!
}
