// SPDX-License-Identifier: MIT
// The GLB is the in-world cabinet. No alternate mesh for studio images.
import * as T from 'three'
import {mergeVertices} from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {GLTFExporter} from 'three/examples/jsm/exporters/GLTFExporter.js'
import {cabinetScale,twin} from '../../src/systems/rhythm/dimensions'
import world from '../../content/packs/campus.ripple.json'
import {CabinetArt} from '../../src/view/rhythm/cabinet'
import {jackets} from '../../src/view/rhythm/decals'

async function model(url){
  const image=new Image();image.src=url;await image.decode()
  const entity=world.entities.find(e=>e.rhythm)
  const factor=cabinetScale(entity)
  const art=new CabinetArt({...entity,p:[0,entity.body.size[1]/2,0],yaw:0},false,jackets(image))
  art.draw(42)
  const {root,screens}=art
  root.name='Ripple.Centre'
  root.userData={unit:'m',source:entity.id,front:'+Z',tracks:entity.rhythm.songs,
    collision:entity.body.size,installationScale:factor,footMat:'non-solid',artist:'BarkTunes'}
  for(const o of [...root.children]){
    if(o.material.transparent){o.removeFromParent();continue}
    if(o.name==='Ripple.Chassis'||o.name==='Ripple.LED')o.geometry=mergeVertices(o.geometry,.00001)
    if(o.name==='Ripple.Chassis'){
      o.material=new T.MeshStandardMaterial({vertexColors:true,metalness:.13,roughness:.315})
      o.material.name='Powder coat'
    }
  }
  const edge=new T.MeshStandardMaterial({color:'#ffbd2b',roughness:.235,metalness:.11})
  edge.name='Key edges'
  for(const [i,screen] of screens.entries()){
    const side=i?'R':'L',key=screen.material.clone()
    key.name='Print.'+side
    screen.material.name='Glass.'+side
    for(const pad of screen.children)pad.material=[key,edge]
  }
  const scene=new T.Scene()
  scene.name='Xinghu Ripple';scene.add(root)
  root.updateMatrixWorld(true)
  const bounds=new T.Box3().setFromObject(root,true)
  const bytes=await new GLTFExporter().parseAsync(scene,{binary:true,trs:true})
  const text=await new Promise((resolve,reject)=>{
    const reader=new FileReader()
    reader.onerror=reject;reader.onload=()=>resolve(reader.result)
    reader.readAsDataURL(new Blob([bytes]))
  })
  return {factor,expected:[entity.body.size[0],entity.body.size[1],twin.depthWithMat*factor],min:bounds.min.toArray(),max:bounds.max.toArray(),data:text.split(',')[1]}
}
globalThis.exportRipple=model
