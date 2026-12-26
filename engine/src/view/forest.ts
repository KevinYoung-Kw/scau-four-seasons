// SPDX-License-Identifier: MIT
import * as T from 'three'
import {branchRoots} from './botany/branches'
import {crownCode,type TrainedTree} from '../adapters/siteSprays'
import type {SurfaceData} from '../content/surface'
import type {Precipitation} from './precipitation'
import type {Sky} from './sky'
import {branchCrown,tree,families,family} from './botany/forms'
import {materials} from './botany/materials'
import {trunkPaint} from './botany/treeStyles'
import {bankRoots} from './botany/bankRoots'
import {ShadeField} from './botany/shade'
import {treeBand} from './stability'
import {upload} from './attributeUpload'
import {forestReach} from './lighting/rangeFog'

type Batch={wood:T.InstancedMesh;leaves:T.InstancedMesh;capacity:number;ids:Int32Array;first:number;end:number
  depth?:T.InstancedBufferAttribute}
function pair(wood:T.InstancedMesh,leaves:T.InstancedMesh,capacity:number,roots=false):Batch{
  leaves.instanceMatrix=wood.instanceMatrix.setUsage(T.DynamicDrawUsage)
  leaves.instanceColor=wood.instanceColor=new T.InstancedBufferAttribute(new Float32Array(capacity*3),3)
  leaves.instanceColor.setUsage(T.DynamicDrawUsage)
  for(const m of [wood,leaves]){m.count=0;m.frustumCulled=false}
  wood.receiveShadow=true
  // Reflections reuse the far geometry. Its constant zero buffer must
  // never be overwritten with near-view data.
  if(!wood.geometry.hasAttribute('bankRoot')){
    const attr=new T.InstancedBufferAttribute(new Uint8Array(capacity),1,true)
    if(roots)attr.setUsage(T.DynamicDrawUsage)
    wood.geometry.setAttribute('bankRoot',attr)
  }
  const depth=roots?wood.geometry.getAttribute('bankRoot') as T.InstancedBufferAttribute:undefined
  return {wood,leaves,capacity,depth,ids:new Int32Array(capacity).fill(-1),first:capacity,end:0}
}
function commit(groups:Batch[]){
  for(const group of groups){
    const {wood,leaves,depth,first,end}=group
    wood.visible=leaves.visible=wood.count>0
    if(!end)continue
    upload(wood.instanceMatrix,first,end)
    upload(wood.instanceColor!,first,end)
    if(depth)upload(depth,first,end)
    group.first=group.capacity;group.end=0
  }
}
export type TreeRoot=[number,number,number,number,number,number]

/** Shared across the survey and the arena gardens. A species never changes
 * at a distance threshold. Branches and foliage share a single transform
 * and specimen attribute, even across the shadow pass. */
export class Forest{
  private model:Batch[]=[]
  private readonly boughs?:T.InstancedMesh
  private indirect?:{root:T.Group;groups:Batch[];frustum:T.Frustum;clip:T.Matrix4}

  private last=new T.Vector3(Infinity,0,0)
  private direction=new T.Quaternion()
  private projection=new T.Matrix4()
  private matrix=new T.Matrix4()
  private sphere=new T.Sphere()
  private scale=new T.Vector3()
  private roots:Float32Array
  private white:Float32Array
  private tiers:Uint8Array
  private readonly bank:ReturnType<typeof bankRoots>
  private paint:ReturnType<typeof materials>
  readonly shade:ShadeField
  readonly reach:number
  private readonly wash:Map<number,number>
  get grove(){return this.paint.grove}
  get focus(){return this.paint.follow}
  visible=0
  constructor(private data:SurfaceData,private scene:T.Scene,roots:TreeRoot[],private compact:boolean,
              weather:Precipitation,noise:T.Texture,veil:T.IUniform<T.Vector4>,
              authored:readonly {p:[number,number,number];radius:number;h:number;code:number;white:number}[]=[],pruned:readonly TrainedTree[]=[]){
    this.wash=trunkPaint(data)
    this.reach=forestReach(compact)
    const paint=this.paint=materials(compact,noise,weather,veil)
    this.roots=Float32Array.from([...roots.flat(),...authored.flatMap(v=>[...v.p,v.radius,v.h,v.code])])
    this.white=new Float32Array(this.roots.length/6)
    authored.forEach((v,i)=>this.white[roots.length+i]=v.white)
    this.tiers=new Uint8Array((this.roots.length+data.trees.length)/6).fill(255)
    const shelter=Array.from(this.roots.subarray(roots.length*6))
    if(pruned.length){
      const count=pruned.reduce((n,t)=>n+t.sprays.length,0)
      const tips=this.boughs=new T.InstancedMesh(branchCrown(compact),paint.canopy,count)
      tips.name='五山 · 修剪树冠'
      tips.customDepthMaterial=paint.canopyDepth
      const roots:TrainedTree['p'][]=[]
      const hue=tips.instanceColor=new T.InstancedBufferAttribute(new Float32Array(count*3),3)
      const spin=new T.Matrix4()
      for(const t of pruned){
        const [px,py,pz]=t.p
        let reach=0,top=0
        for(const [x,y,z,w,h,d] of t.sprays){
          const i=roots.length
          roots.push(t.p)
          reach=Math.max(reach,Math.hypot(x-px,z-pz)+Math.min(w,d))
          top=Math.max(top,y+h-py)
          // Spin the fans inside the original ellipsoid, never the
          // ellipsoid itself. Narrow wells keep their real clearances.
          this.matrix.makeRotationY(t.yaw).scale(this.scale.set(w,h,d))
          this.matrix.multiply(spin.makeRotationY(i*2.399963)).setPosition(x,y,z)
          tips.setMatrixAt(i,this.matrix)
          hue.setXYZ(i,crownCode,(i*.37787+.251)%1,-1)
        }
        shelter.push(px,py,pz,reach*.79,top,crownCode)
      }
      branchRoots.set(tips,roots)
      tips.computeBoundingSphere()
      scene.add(tips)
    }
    this.shade=new ShadeField(data,compact,Float32Array.from(shelter))
    for(let band=0;band<3;band++)for(const species of families){
      const form=tree(species,band,compact),capacity=[68,240,1080][band]
      const wood=new T.InstancedMesh(form.wood,paint.bark,capacity)
      const leaves=new T.InstancedMesh(form.leaves,paint.canopy,capacity)
      wood.customDepthMaterial=paint.woodDepth
      leaves.customDepthMaterial=paint.canopyDepth
      for(const m of [wood,leaves]){
        m.name='五山 · '+species+' '+band
        m.castShadow=band===0
      }
      this.model.push(pair(wood,leaves,capacity,band<2));scene.add(wood,leaves)
    }
    this.bank=bankRoots(data,this.model.map(pair=>pair.wood.geometry))
  }
  /** Keep the shadow tier around the eye. Add only the part of the grove
   * outside that tier which is visible from the mirror. Its buffers are
   * separate so querying the primary view still resolves the same instances. */
  reflection(camera:T.PerspectiveCamera){
    if(!this.indirect){
      const root=new T.Group(),capacity=128
      root.name='Reflection · crowns'
      const groups=this.model.slice(2*families.length).map(source=>{
        const wood=new T.InstancedMesh(source.wood.geometry,source.wood.material,capacity)
        const leaves=new T.InstancedMesh(source.leaves.geometry,source.leaves.material,capacity)
        root.add(wood,leaves)
        return pair(wood,leaves,capacity)
      })
      root.visible=false
      this.indirect={root,groups,clip:new T.Matrix4(),frustum:new T.Frustum()}
      this.scene.add(root)
    }
    const {groups,root,clip,frustum}=this.indirect
    frustum.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    if(Number.isFinite(this.last.x))this.populate(groups,this.last,frustum,94,true)
    root.visible=Number.isFinite(this.last.x)
    return ()=>{root.visible=false}
  }
  update(camera:T.PerspectiveCamera,frustum:T.Frustum,hidden:boolean,time:number,sky:Sky){
    this.paint.update(time,sky,camera.position)
    const eye=camera.position
    const boughs=this.boughs
    if(boughs){
      const dist=boughs.boundingSphere!.distanceToPoint(eye)
      boughs.visible=!hidden&&dist<this.reach
      boughs.castShadow=dist<32
    }
    if(hidden){
      for(const {wood,leaves} of this.model)wood.visible=leaves.visible=false
      this.last.x=Infinity;this.visible=0
      return
    }
    this.shade.update(eye,sky.season)
    if(this.last.distanceToSquared(eye)<.64&&this.direction.angleTo(camera.quaternion)<.045&&
       this.projection.equals(camera.projectionMatrix))return
    if(this.last.distanceToSquared(eye)>35**2)this.tiers.fill(255)
    this.projection.copy(camera.projectionMatrix)
    this.last.copy(eye);this.direction.copy(camera.quaternion)
    this.visible=this.populate(this.model,eye,frustum,this.reach,false)
  }
  private populate(groups:Batch[],eye:T.Vector3,frustum:T.Frustum,r:number,indirect:boolean){
    const a=this.data.trees,t=this.data.shape.tile
    let visible=0
    for(const {wood,leaves} of groups)wood.count=leaves.count=0
    const add=(buffer:Float32Array,i:number)=>{
      const x=buffer[i],y=buffer[i+1],z=buffer[i+2],width=buffer[i+3],h=buffer[i+4],code=buffer[i+5]
      const d=(x-eye.x)**2+(z-eye.z)**2
      if(d>r*r)return
      const id=(buffer===a?this.roots.length+i:i)/6
      const previous=this.tiers[id]
      if(indirect&&previous===0)return // high detail already in this reflection
      const seed=((Math.imul((x*10)|0,34712189)^Math.imul((z*10)|0,8489509))>>>0)/4294967296
      const level=indirect?0:treeBand(d,seed,this.compact,previous)
      if(indirect||level!==0){
        if(!indirect)this.tiers[id]=level
        this.sphere.center.set(x,y+h*.54,z)
        this.sphere.radius=Math.hypot(width*1.36,h*.59)+1.4+Math.sqrt(d)*.06
        if(!frustum.intersectsSphere(this.sphere))return
      }
      let key=level*families.length+family(code)
      while(key<groups.length&&groups[key].wood.count>=groups[key].capacity)key+=families.length
      if(key>=groups.length)return
      if(!indirect)this.tiers[id]=Math.floor(key/families.length)
      const group=groups[key],{wood,leaves,depth}=group,k=wood.count
      wood.count++;leaves.count++;visible++
      // Survey and authored roots are immutable. Keep the exact instance
      // order for picking. Wind, weather and seasons change in the shaders.
      if(group.ids[k]===id)return
      group.ids[k]=id
      if(!group.end)group.first=k
      group.end=k+1
      this.scale.set(width*.25,h*.1,width*(.219+.061*seed))
      this.matrix.makeRotationY(i*.243+seed*2.31).scale(this.scale).setPosition(x,y,z)
      if(depth)depth.array[k]=buffer===a?this.bank(i,this.matrix):0
      wood.setMatrixAt(k,this.matrix)
      // Height is already encoded by the matrix. Channel 3 carries the
      // measured limewash line in metres, zero for natural bark.
      wood.instanceColor!.setXYZ(k,code,seed,buffer===a?(this.wash.get(i/6)??0):this.white[i/6])
    }
    for(let i=0;i<this.roots.length;i+=6)add(this.roots,i)
    for(let x=Math.floor((eye.x-r)/t);x<=Math.floor((eye.x+r)/t);x++)for(let z=Math.floor((eye.z-r)/t);z<=Math.floor((eye.z+r)/t);z++){
      const ids=this.data.forest.get(x*65536+z)
      if(ids)for(const i of ids)add(a,i)
    }
    commit(groups)
    return visible
  }
}
