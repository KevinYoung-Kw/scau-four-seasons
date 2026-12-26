// SPDX-License-Identifier: MIT
import {BufferAttribute,BufferGeometry,Mesh,Raycaster,Vector3,type Intersection,type Object3D,type Scene} from 'three'
import type {Vec} from '../content/schema'
import type {World} from '../kernel/world'
import {clamp} from '../kernel/math'

// A vertical ray through an unrotated campus chunk cannot reach a triangle
// whose three corners are strictly on one side. Keep the original corner
// order, normals, material sides and depth test in Three's own raycast.
// The private index is never attached to the rendered or reflected mesh.
function shoeCandidates(){
  const probes=new WeakMap<Mesh,Mesh>()
  return (tile:Mesh,x:number,z:number)=>{
    const g=tile.geometry,p=g.attributes.position,box=g.boundingBox,m=tile.matrixWorld.elements
    if(!box||!g.boundingSphere||!m[0]||!m[10]||m[4]||m[8]||m[2]||m[6]||
      !(p instanceof BufferAttribute)||p.normalized||p.itemSize!==3||!(p.array instanceof Int16Array)||
      g.index||g.drawRange.start||g.drawRange.count<p.count||Array.isArray(tile.material)||
      g.morphAttributes.position||!g.attributes.ink||tile.raycast!==Mesh.prototype.raycast||
      tile.getVertexPosition!==Mesh.prototype.getVertexPosition)return tile
    const u=(x-m[12])/m[0],v=(z-m[14])/m[10]
    // Expand outwards by one quantisation unit at shared edges.
    const left=u-1,right=u+1,back=v-1,front=v+1
    if(right<box.min.x||left>box.max.x||front<box.min.z||back>box.max.z)return
    let probe=probes.get(tile)
    if(!probe||probe.geometry.attributes.position!==p){
      const copy=new BufferGeometry()
      copy.setAttribute('position',p)
      copy.setIndex(new BufferAttribute(p.count<=65535?new Uint16Array(p.count):new Uint32Array(p.count),1))
      probe=new Mesh(copy,tile.material)
      probes.set(tile,probe)
    }
    // Read live positions: a parked vehicle may have been hidden in place.
    const a=p.array,index=probe.geometry.index!.array
    let n=0
    for(let i=0;i<a.length;i+=9){
      if(a[i]<left&&a[i+3]<left&&a[i+6]<left||a[i]>right&&a[i+3]>right&&a[i+6]>right||
         a[i+2]<back&&a[i+5]<back&&a[i+8]<back||a[i+2]>front&&a[i+5]>front&&a[i+8]>front)continue
      const j=i/3
      index[n++]=j;index[n++]=j+1;index[n++]=j+2
    }
    if(!n)return
    probe.geometry.setDrawRange(0,n)
    probe.geometry.setAttribute('ink',g.attributes.ink)
    probe.geometry.boundingBox=box;probe.geometry.boundingSphere=g.boundingSphere
    probe.matrixWorld.copy(tile.matrixWorld)
    probe.material=tile.material;probe.layers.mask=tile.layers.mask
    return probe
  }
}

/** Imported campus lawns retain their original sloping triangles near
 * buildings. Only the shoe IK uses this visual plane. Slabs, steps,
 * decks, the actor's body and all shot origins stay on physical contact. */
export function participantGround(w:World,scene:Scene){
  const ray=new Raycaster(new Vector3(),new Vector3(0,-1,0),0,.69)
  let landscape:Object3D|undefined
  const tiles:Mesh[]=[],hits:Intersection<Mesh>[]=[],candidate=shoeCandidates()
  const recent:{x:number;y:number;z:number;dx:number;dz:number;at:number}[]=[]
  return (p:Vec)=>{
    const base=w.physics.support(p,.25,.31)
    if(!base?.id.startsWith('surface.ground.'))return base?.y
    const [x,,z]=p,tick=w.state.tick
    let patch:typeof recent[number]|undefined
    for(const a of recent)if(tick>=a.at&&tick-a.at<90&&(x-a.x)**2+(z-a.z)**2<.48**2){patch=a;break}
    if(!patch){
      landscape??=scene.getObjectByName('五山 · 地形与分区')
      if(!landscape?.visible)return base.y
      tiles.length=0
      for(const o of landscape.children)if(o.visible&&o instanceof Mesh&&o.name.startsWith('campus.0.')){
        const tile=candidate(o,x,z)
        if(tile)tiles.push(tile)
      }
      ray.ray.origin.set(x,base.y+.46,z)
      const hit=ray.intersectObjects<Mesh>(tiles,false,hits)[0]
      tiles.length=hits.length=0
      const face=hit?.face,ink=hit?.object.geometry.attributes.ink
      const soil=face&&ink&&Math.round(ink.getW(face.a)*255)
      const n=face?.normal
      // Tiled meshes have uniform scale and no rotation. Do not project
      // a wall or a building's sloping pavement over adjacent soil.
      patch=n&&Math.abs(n.y)>=.84&&(soil===4||soil===7)
        ?{x,y:hit.point.y,z,dx:-n.x/n.y,dz:-n.z/n.y,at:tick}
        :{x,y:NaN,z,dx:0,dz:0,at:tick}
      if(recent.length>=10)recent.shift()
      recent.push(patch)
    }
    if(!Number.isFinite(patch.y))return base.y
    const y=patch.y+patch.dx*(x-patch.x)+patch.dz*(z-patch.z)
    return base.y+clamp(y-base.y,-.085,.382)
  }
}
