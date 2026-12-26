// SPDX-License-Identifier: MIT
import * as T from 'three'
import type {View} from './scene'
import {modelHit} from './modelSource'
import {sourceInstance} from './partitions'
import {branchRoots} from './botany/branches'
import {crownCode} from '../adapters/siteSprays'
import {families,family} from './botany/forms'

/** An explicit author query in normalized canvas coordinates (top left = 0,0).
 * Query the displayed geometry, including the current instance compaction.
 * No colliders are paged in. No events are produced. These are geometric
 * candidates, not an assertion about alpha cut-outs or shader displacement. */
export function pick(view:View,u:number,v:number){
  if(![u,v].every(n=>Number.isFinite(n)&&n>=0&&n<=1))throw Error('invalid-screen-position')
  const ray=new T.Raycaster()
  const eye=view.camera
  ray.setFromCamera(new T.Vector2(u*2-1,1-v*2),eye)
  // Camera clipping planes are perpendicular to its optical axis. At a
  // screen edge a visible point can be farther away than eye.far.
  const axial=ray.ray.direction.dot(eye.getWorldDirection(new T.Vector3()))
  ray.near=eye.near/axial;ray.far=eye.far/axial;ray.layers.mask=eye.layers.mask
  const objects:T.Mesh[]=[]
  view.scene.traverseVisible(o=>{
    if(o instanceof T.Mesh&&o.layers.test(eye.layers)&&o.geometry.attributes.position&&
      (!(o instanceof T.InstancedMesh)||o.count))objects.push(o)
  })
  const anchors=new Map<T.Object3D,string>([[view.player.root,'player']])
  for(const [id,b] of view.bindings)anchors.set(b.mesh,id)
  const hits=[]
  const w=view.w
  const shells=new Map<string,string>()
  for(const e of w.def.entities)if(e.view?.asset&&e.view.kind!=='node')shells.set(e.view.asset,e.id)
  // A raycast caches an aggregate sphere for instances. Partitioning can
  // completely replace its contents on the next frame. Recalculate for the
  // query only, leaving both culling and the caller's caches untouched.
  const bounds=new Map<T.InstancedMesh|T.SkinnedMesh,T.Sphere|null>()
  let intersections:T.Intersection[]
  try{
    for(const o of objects)if(o instanceof T.InstancedMesh||o instanceof T.SkinnedMesh){
      bounds.set(o,o.boundingSphere);o.boundingSphere=null
    }
    intersections=ray.intersectObjects(objects,false)
  }finally{for(const [mesh,sphere] of bounds)mesh.boundingSphere=sphere}
  for(const hit of intersections){
    const mesh=hit.object
    if(!(mesh instanceof T.Mesh)||!hit.face||!Number.isFinite(hit.distance))continue
    const mat=Array.isArray(mesh.material)?mesh.material[hit.face.materialIndex]:mesh.material
    if(!mat?.visible)continue
    const ink=mesh.geometry.getAttribute('ink')
    const paint=ink&&ink.itemSize===4&&ink.normalized?Math.round(ink.getW(hit.face.a)*255):undefined
    // Horizontal legacy sheets are replaced by the active basin meshes.
    if(paint===3&&Math.abs(hit.face.normal.y)>.001)continue
    let entity:string|undefined,basin:string|undefined
    if(mesh instanceof T.InstancedMesh&&hit.instanceId!==undefined){
      const id=mesh.userData.vehicles?.[hit.instanceId]
      if(typeof id==='string'&&w.defs.get(id)?.ride)entity=id
    }
    const path=[]
    for(let node:T.Object3D|null=mesh;node;node=node.parent){
      entity??=anchors.get(node)
      basin??=node.userData.waterId
      if(node.name)path.unshift(node.name)
    }
    const model=modelHit(w.def,mesh,{face:hit.face,faceIndex:hit.faceIndex,instanceId:hit.instanceId})
    const glb=model?.glb
    if(glb){
      if(model.entity&&w.defs.has(model.entity))entity=model.entity
      entity??=shells.get(glb.asset)
    }
    const ordinal=glb?.ordinal??(mesh instanceof T.InstancedMesh&&hit.instanceId!==undefined?sourceInstance(mesh,hit.instanceId):undefined)
    const nodeName=glb?.node??mesh.userData.name??mesh.name
    const instance=ordinal===undefined?undefined:nodeName+'#'+ordinal
    const slots:string[]=[]
    const sourceId=glb?.sourceId
    if(instance||sourceId){
      const pack=glb&&w.def.index['asset.'+glb.asset]?.pack
      for(const row of w.seats.byKey.values()){
        if(!row.slot.source||row.slot.source!==instance&&row.slot.source!==sourceId||
           pack&&w.def.index[row.e.id]?.pack!==pack)continue
        entity=row.e.id;slots.push(row.key)
      }
    }else if(entity){
      for(const s of w.defs.get(entity)?.seat?.slots??[])slots.push(entity+'.'+s.id)
    }
    const slotSources=slots.map(id=>{
      const seat=w.seats.resolve(id)!
      const centre=new T.Vector3().fromArray(seat.p);centre.y+=seat.height
      return {id,source:w.def.index[id],distance:centre.distanceTo(hit.point)}
    }).sort((a,b)=>a.distance-b.distance||a.id.localeCompare(b.id))
    if(basin)entity=basin
    const atlas=w.def.atlas
    const batch=mesh.userData.sourceBatch
    const origin=batch&&mesh.parent?mesh.parent:mesh
    const page=atlas&&/^campus\.(\d+)\.(-?\d+)\.(-?\d+)\.(\d+)$/.exec(origin.name)
    const slice=page&&atlas?.pages.find(q=>q[0]===+page[1]&&q[1]===+page[2]&&q[2]===+page[3])
    const face=hit.faceIndex
    const split=mesh.userData.parents as Uint32Array|undefined
    // Coarse indexed triangles reference the original non-indexed vertices.
    // Keep their three exact corner addresses alongside the first source face.
    const corners=page&&mesh.geometry.userData.sourceCorners===true?[hit.face.a,hit.face.b,hit.face.c]:undefined
    const index=corners?Math.floor(corners[0]/3):face!=null&&batch?batch.first[Math.floor(face/batch.per)] as number:face!=null&&split&&face>=mesh.userData.originalCount?
      split[Math.floor((face-mesh.userData.originalCount)/2)]:face
    const tile=slice&&page?{page:slice[11],level:slice[0],x:slice[1],z:slice[2],
      fragment:+page[4],revision:atlas?.source,chunk:origin.userData.chunk,sourceFace:index,
      ...(corners?{sourceCorners:corners}:{}),
      triangle:[hit.face.a,hit.face.b,hit.face.c].map(id=>new T.Vector3()
        .fromBufferAttribute(mesh.geometry.getAttribute('position'),id).applyMatrix4(mesh.matrixWorld).toArray())}:undefined
    if(tile&&index!=null){
      const link=atlas?.fragments?.[tile.page]?.find(([chunk,begin,count])=>tile.chunk===chunk&&index>=begin&&index<begin+count)
      if(link)entity=link[3]
    }
    if(tile&&atlas?.stock&&index!=null){
      const tag=atlas.stock.pages.indexOf(tile.page)
      if(tag>=0)for(const unit of atlas.stock.units){
        const spans=unit[8]
        for(let i=0;i<spans.length;i+=4)if(spans[i]===tag&&spans[i+1]===tile.chunk&&
            index>=spans[i+2]&&index<spans[i+2]+spans[i+3]){entity=unit[0];break}
        if(entity===unit[0])break
      }
    }
    // Forest repacks visible stems every time the eye moves. Capture the
    // shared root of leaf and bark, never the transient draw index. Read only
    // the picked instance, after excluding bound models and vehicle batches.
    let treeRoot:number[]|undefined,treeCode:number|undefined
    if(!entity&&!glb&&atlas&&mesh instanceof T.InstancedMesh&&hit.instanceId!==undefined&&
       mesh.instanceColor?.usage===T.DynamicDrawUsage&&mesh.instanceColor.itemSize===3){
      const code=mesh.instanceColor.getX(hit.instanceId)
      if(Number.isInteger(code)&&mesh.name.slice(0,-1)==='五山 · '+families[family(code)]+' '&&/[012]$/.test(mesh.name)){
        const local=new T.Matrix4()
        mesh.getMatrixAt(hit.instanceId,local)
        treeRoot=new T.Vector3().setFromMatrixPosition(local).applyMatrix4(mesh.matrixWorld).toArray()
        treeCode=code
      }
    }
    if(!entity&&!glb&&atlas&&mesh instanceof T.InstancedMesh&&hit.instanceId!==undefined){
      const root=branchRoots.get(mesh)?.[hit.instanceId]
      if(root){treeRoot=[...root];treeCode=crownCode}
    }
    const component=tile&&index!=null?w.physics?.stream?.data.layers?.component(tile.page,tile.fragment+index):undefined
    if(!entity&&component&&w.defs.has(component.host))entity=component.host
    const point=hit.point.toArray()
    hits.push({distance:hit.distance,point,path,entity,instance,slots,paint,tile,component,
      ...(mesh.userData.crossing&&{crossing:mesh.userData.crossing}),
      ...(treeRoot&&{treeRoot,treeCode,treeContact:atlas!.contact.sha256}),
      glb,part:model?.part,blender:model?.blender,slotSources,nearestSlot:slotSources[0]?.id,
      face:hit.faceIndex,material:mat.name||mat.type,source:entity?w.def.index[entity]:undefined})
    if(hits.length>=6)break
  }
  return structuredClone({tick:w.state.tick,version:w.def.version,screen:[u,v],
    camera:{eye:eye.position.toArray(),q:eye.quaternion.toArray(),fov:eye.fov,aspect:eye.aspect},
    origin:ray.ray.origin.toArray(),direction:ray.ray.direction.toArray(),hits})
}
