// SPDX-License-Identifier: MIT
import * as T from 'three'
import {reflectionPose} from './reflection'
import {upload} from './attributeUpload'
import {backgroundBins} from './partitionTasks'
import {binTriangles,levels as levelCount,type Shape,type Indices,type BinTable} from './triangleBins'
function indexed(o:T.Mesh){
  return o.geometry.index&&o.geometry.index.count>=4500&&!(o instanceof T.SkinnedMesh)&&!o.geometry.groups.length
}

type Cell={box:T.Box3;levels:Indices[];last:number;offset:number}
// A refined surface may be partitioned again after a planter or leaf
// replacement. Only the buffer identity registered here may remap clicks.
const cutFrom=new WeakMap<T.BufferGeometry,{source:T.BufferGeometry;draw:T.BufferAttribute}>()
export function partitionSource(g:T.BufferGeometry){
  const ref=cutFrom.get(g)
  return ref&&g.index===ref.draw?ref.source:undefined
}
type Batch={mesh:T.Mesh;parkedMask?:number;detailScale:number;cells:Cell[];draw:T.BufferAttribute;count:number}
export type InstanceDetail={geometry:T.BufferGeometry;material?:T.Material|T.Material[];enter:number;leave:number;sourceOrdinal?:boolean;reflectOriginal?:boolean}
type Draw={mesh:T.InstancedMesh;ids:Uint32Array;first:number;end:number;ordinal?:T.InstancedBufferAttribute}
type Near=Draw&{enter2:number;leave2:number;selected:Uint8Array}
type SiteBands={near:number;reach:number;faces:number[];rooms?:number[][]}
type Rooms={local:T.Matrix4;eye:T.Vector3;boxes:number[][]}
type Range={enter2:number;leave2:number;reach2:number}
type Repeated={band?:Range;rooms?:Rooms;main:Draw;source:Float32Array;colors?:Float32Array;world:Float32Array;near?:Near;far?:Draw;coarse?:Uint8Array;radius:number}
// Keep the fast path on native float positions. Respect normalized and
// interleaved attributes when a contributor uses another GLB layout.
function shape(mesh:T.Mesh):Shape{
  const g=mesh.geometry as T.BufferGeometry,p=g.getAttribute('position'),index=g.index!.array
  let positions:Shape['positions']
  if(p instanceof T.BufferAttribute&&!p.normalized&&p.itemSize===3&&
    (p.array instanceof Float32Array||p.array instanceof Float64Array))positions=p.array
  else{
    positions=new Float64Array(3*p.count)
    for(let i=0;i<p.count;i++){
      positions[3*i]=p.getX(i);positions[3*i+1]=p.getY(i);positions[3*i+2]=p.getZ(i)
    }
  }
  // Small triangles close gaps in tiled floors, seams and glyphs.
  const continuous=(mesh.userData.keepSurface??mesh.parent?.userData.keepSurface)===true||
    mesh.userData.siteZone==='sign'&&mesh.userData.keepGlyphs===true||
    !Array.isArray(mesh.material)&&mesh.material.name==='gym-sign'
  return {positions,index:index instanceof Uint32Array||index instanceof Uint16Array?index:new Uint16Array(index),
    matrix:mesh.matrixWorld.elements,continuous}
}

function unpackCells({records,elements}:BinTable,continuous:boolean){
  const n=continuous?1:levelCount,cells:Cell[]=[]
  let offset=0
  for(let i=0;i<records.length;){
    const box=new T.Box3()
    box.min.fromArray(records,i);box.max.fromArray(records,i+3);i+=6
    const levels:Indices[]=[]
    for(let j=0;j<n;j++){
      const size=records[i++],prev=levels[j-1]
      if(prev&&prev.length===size)levels.push(prev)
      else{levels.push(elements.subarray(offset,offset+size));offset+=size}
    }
    cells.push({box:box.expandByScalar(.64),levels,last:-2,offset:0})
  }
  return cells
}

type Assembly={root:T.Object3D;batches:Batch[];repeated:Repeated[];sleeping:boolean;wake?:T.Box3}
function commit(draw?:Draw){
  if(!draw?.end)return
  const {mesh,first,end,ordinal}=draw
  upload(mesh.instanceMatrix,first,end)
  if(mesh.instanceColor)upload(mesh.instanceColor,first,end)
  if(ordinal)upload(ordinal,first,end)
  draw.end=0
}
const details=new WeakMap<T.InstancedMesh,InstanceDetail>()
const indices=new WeakMap<T.InstancedMesh,Uint32Array>()
const levels=new WeakMap<T.InstancedMesh,{source:T.InstancedMesh;kind:'detail'|'far'}>()
export function instanceLevel(mesh:T.InstancedMesh){return levels.get(mesh)}

/** Register an alternative in the exact same local frame before add().
 * Compaction chooses one representation per source instance. */
export function registerInstanceDetail(source:T.InstancedMesh,detail:InstanceDetail){
  if(details.has(source)||indices.has(source))throw Error('Register instance detail once before partitioning')
  if(!(detail.enter>0&&detail.leave>detail.enter&&Number.isFinite(detail.leave)))throw Error('Invalid detail hysteresis')
  if(!detail.geometry.getAttribute('position')?.count||source.morphTexture||
    [source.geometry,detail.geometry].some(g=>Object.values(g.attributes).some(a=>a instanceof T.InstancedBufferAttribute)))
    throw Error('Instance details require static geometry with matrix and optional RGB')
  details.set(source,detail)
}

/** Resolve a ray hit on any current draw back to its immutable GLB ordinal. */
export function sourceInstance(mesh:T.InstancedMesh,drawIndex:number):number|undefined{
  if(!Number.isInteger(drawIndex)||drawIndex<0||drawIndex>=mesh.count)return
  return indices.get(mesh)?.[drawIndex]??drawIndex
}
/** An opt-in static GLB can retain a few of its own broad faces in the
 * distance. Only indices change, so picks still address the authored face
 * and copied object. Never allocate from a malformed asset hint. */
function siteBands(o:T.InstancedMesh):SiteBands|undefined{
  const bands=o.userData.siteBands??o.parent?.userData.siteBands
  if(!bands||!o.geometry.index||o.morphTexture||details.has(o))return
  const {near,reach,faces}=bands
  const n=o.geometry.index.count/3
  if(!Number.isFinite(near)||!Number.isFinite(reach)||near<1||reach<=near||reach>300||
      !Array.isArray(faces)||faces.length>512||faces.length>=n||
      !faces.every(i=>Number.isInteger(i)&&i>=0&&i<n)||new Set(faces).size!==faces.length)return
  const rooms=bands.rooms
  // Per-instance interior bounds in mesh space. Outside an opaque slab
  // only keep the coarse silhouette that may be visible through glazing.
  const valid=Array.isArray(rooms)&&rooms.length===o.count&&rooms.every(b=>Array.isArray(b)&&
    b.length===6&&b.every(Number.isFinite)&&b[0]<b[3]&&b[1]<b[4]&&b[2]<b[5])
  return {near,reach,faces,rooms:valid?rooms:undefined}
}
const ranges=[7,14,27,47,83]
const leaveScale=1.08,instanceLeave=8.8
// Pause hidden buildings only beyond their last LOD transition. An
// earlier pause could preserve close-up detail until a distant re-entry.
function wakeBounds(group:Assembly,weight:number){
  const bounds=new T.Box3(),box=new T.Box3()
  for(const b of group.batches){
    box.makeEmpty()
    for(const cell of b.cells)if(cell.levels.length>1)box.union(cell.box)
    bounds.union(box.expandByScalar(ranges[ranges.length-1]*leaveScale/(weight*b.detailScale)))
  }
  for(const r of group.repeated){
    const reach=Math.max(instanceLeave/weight,Math.sqrt(r.near?.leave2??0),Math.sqrt(r.band?.reach2??0))
    bounds.union(box.setFromArray(r.world).expandByScalar(reach))
  }
  return bounds
}
/**
 * Static, indexed Blender assemblies share all vertex buffers. Split by
 * world-space centroid but test the complete triangle bounds. On a view
 * change compact only the element buffer, one submission per material.
 */
export class Partitions{
  private assemblies:Assembly[]=[]
  private frustum=new T.Frustum()
  private clip=new T.Matrix4()
  private last=new T.Vector3(Infinity,0,0)
  private rotation=new T.Quaternion()
  private projection=new T.Matrix4()
  private point=new T.Vector3()
  private sphere=new T.Sphere()
  private readonly weight:number
  constructor(private software:boolean,private compact:boolean){
    this.weight=software?1:compact?.63:.34
  }
  add(root:T.Object3D){
    // The initial scene and tiny objects still assemble synchronously.
    for(const _ of this.stage(root)){ /* exhaust */ }
  }
  // Only the detached regional model is eligible. No player mesh, live
  // scene geometry or instance transforms ever leave the render thread.
  prepare(root:T.Object3D,signal:AbortSignal){
    root.updateWorldMatrix(true,true)
    const meshes:T.Mesh[]=[]
    let count=0
    root.traverse(o=>{
      if(o instanceof T.Mesh&&!(o instanceof T.InstancedMesh)&&o.visible&&indexed(o)){
        meshes.push(o)
        count+=o.geometry.index!.count
      }
    })
    if(count>=120000)return backgroundBins(meshes,shape,signal)
  }
  *stage(root:T.Object3D,tables?:Map<T.Mesh,BinTable>):Generator<void,void>{
    root.updateWorldMatrix(true,true)
    const meshes:T.Mesh[]=[],batches:Batch[]=[],repeated:Repeated[]=[]
    root.traverse(o=>{if(o instanceof T.Mesh&&o.visible)meshes.push(o)})
    for(const o of meshes){
      if(o instanceof T.InstancedMesh){
        const bands=siteBands(o)
        if(o.count>=90||details.has(o)||bands)repeated.push(this.instances(o,bands))
      }else if(indexed(o)){
        batches.push(yield* this.cluster(o,tables?.get(o)))
        tables?.delete(o)
      }
      yield
    }
    if(batches.length||repeated.length)this.assemblies.push({root,batches,repeated,sleeping:false})
    this.last.set(Infinity,0,0)
  }
  private instances(mesh:T.InstancedMesh,bands?:SiteBands){
    mesh.geometry.computeBoundingSphere()
    const s=mesh.geometry.boundingSphere!,source=new Float32Array(mesh.instanceMatrix.array)
    const m=new T.Matrix4(),world=new Float32Array(mesh.count*3)
    const detail=this.software?undefined:details.get(mesh)
    let reach=s.radius,radius=0
    if(detail){
      detail.geometry.computeBoundingSphere()
      const bound=detail.geometry.boundingSphere!
      reach=Math.max(reach,bound.radius+bound.center.distanceTo(s.center))
    }
    // Culling just against the player view still sends the entire
    // building into small shadow maps and mirrors. Bound every original
    // placement and both detail tiers in *local* space. Never compute
    // this from the visible prefix (it changes when the player turns).
    const extent=new T.Sphere(),one=new T.Sphere()
    for(let i=0;i<mesh.count;i++){
      m.fromArray(source,i*16)
      extent.union(one.set(s.center,reach+.01).applyMatrix4(m))
      m.premultiply(mesh.matrixWorld)
      this.point.copy(s.center).applyMatrix4(m).toArray(world,i*3)
      radius=Math.max(radius,reach*m.getMaxScaleOnAxis())
    }
    const colors=mesh.instanceColor?new Float32Array(mesh.instanceColor.array):undefined
    function prepare(instance:T.InstancedMesh){
      instance.boundingSphere=extent.clone()
      instance.frustumCulled=mesh.frustumCulled
      instance.instanceMatrix.setUsage(T.DynamicDrawUsage)
      instance.instanceColor?.setUsage(T.DynamicDrawUsage)
      // Original slots already hold their own transforms. Child tiers
      // start empty, so even source ordinal zero must be copied once.
      const ids=new Uint32Array(mesh.count)
      if(instance===mesh)for(let i=0;i<ids.length;i++)ids[i]=i
      else ids.fill(0xffffffff)
      indices.set(instance,ids)
      return {mesh:instance,ids,first:0,end:0}
    }
    const batch:Repeated={main:prepare(mesh),source,colors,radius:radius+.63,world}
    function level(name:'-detail'|'-far',geometry:T.BufferGeometry,material=mesh.material){
      const child=new T.InstancedMesh(geometry,material,mesh.count)
      child.name=mesh.name+name;child.count=0
      child.castShadow=mesh.castShadow;child.receiveShadow=mesh.receiveShadow
      child.layers.mask=mesh.layers.mask
      if(colors)child.instanceColor=new T.InstancedBufferAttribute(new Float32Array(colors.length),3)
      // Children inherit the source transform and visibility. An instanced
      // draw does not multiply its children by each copy's transform.
      levels.set(child,{source:mesh,kind:name==='-detail'?'detail':'far'})
      mesh.add(child)
      return prepare(child)
    }
    if(detail){
      const geometry=detail.sourceOrdinal?detail.geometry.clone():detail.geometry
      const draw=level('-detail',geometry,detail.material),fine=draw.mesh
      const ordinal=detail.sourceOrdinal?new T.InstancedBufferAttribute(draw.ids,1).setUsage(T.DynamicDrawUsage):undefined
      if(ordinal)geometry.setAttribute('sourceOrdinal',ordinal)
      if(detail.reflectOriginal)reflectionPose(fine,()=>{
        // Preserve the exact subset of transforms and colours. Only the mesh
        // and finish switch to their cheaper source during the indirect pass.
        const {geometry,material}=fine
        fine.geometry=mesh.geometry;fine.material=mesh.material
        return ()=>{fine.geometry=geometry;fine.material=material}
      })
      batch.near={...draw,ordinal,enter2:detail.enter**2,leave2:detail.leave**2,selected:new Uint8Array(mesh.count)}
    }
    const g=mesh.geometry
    // Keep top, both sides of the back rest and front of distant chairs.
    // The registered slots always use the full source geometry up close.
    if(bands&&g.index){
      const scale=this.software?.62:this.compact?.76:1
      if(bands.rooms)batch.rooms={local:mesh.matrixWorld.clone().invert(),eye:new T.Vector3(),boxes:bands.rooms}
      const handoff=bands.near*scale
      batch.band={enter2:handoff**2,leave2:(handoff*1.16)**2,
        reach2:(bands.reach*(this.software?.72:this.compact?.82:1)+radius)**2}
      if(bands.faces.length){
        const coarse=new T.BufferGeometry(),index=g.index
        for(const [name,a]of Object.entries(g.attributes))coarse.setAttribute(name,a)
        coarse.setIndex(bands.faces.flatMap(i=>[index.getX(3*i),index.getX(3*i+1),index.getX(3*i+2)]))
        coarse.boundingSphere=g.boundingSphere
        coarse.boundingBox=g.boundingBox
        batch.far=level('-far',coarse)
        batch.coarse=new Uint8Array(mesh.count)
      }
    }else if(mesh.count>=800&&g.index&&g.index.count<=96){
      const a=new T.Vector3(),b=a.clone(),c=a.clone(),pos=g.getAttribute('position')
      const rows=[]
      for(let i=0;i<g.index.count;i+=3){
        const row=[g.index.getX(i),g.index.getX(i+1),g.index.getX(i+2)]
        a.fromBufferAttribute(pos,row[0]);b.fromBufferAttribute(pos,row[1]);c.fromBufferAttribute(pos,row[2])
        rows.push({size:b.sub(a).cross(c.sub(a)).lengthSq(),row})
      }
      const coarse=g.clone()
      coarse.setIndex(rows.sort((a,b)=>b.size-a.size).slice(0,this.software?4:8).flatMap(x=>x.row))
      batch.far=level('-far',coarse)
      batch.coarse=new Uint8Array(mesh.count)
    }
    return batch
  }
  private *cluster(mesh:T.Mesh,prepared?:BinTable):Generator<void,Batch>{
    const g=mesh.geometry as T.BufferGeometry,idx=g.index!
    const input=shape(mesh)
    const table=prepared??(yield* binTriangles(input))
    const cells=unpackCells(table,input.continuous)
    const Type=idx.array instanceof Uint32Array?Uint32Array:Uint16Array
    // A geometry may be shared by a second Blender node with a different
    // transform. Index filtering belongs to this placement alone.
    const out=new T.BufferGeometry()
    for(const [k,attr] of Object.entries(g.attributes))out.setAttribute(k,attr)
    const draw=new T.BufferAttribute(new Type(idx.count),1)
    draw.setUsage(T.DynamicDrawUsage);out.setIndex(draw)
    out.boundingBox=g.boundingBox;out.boundingSphere=g.boundingSphere
    cutFrom.set(out,{source:g,draw})
    mesh.geometry=out
    // Dense assemblies can opt into faster transitions for their own
    // tiny fittings. The distance test still uses each full triangle box.
    const hint=mesh.userData.siteDetailScale
    const detailScale=Number.isFinite(hint)&&hint>=1&&hint<=6?hint:1
    return {mesh,detailScale,cells,draw,count:-1}
  }
  update(camera:T.PerspectiveCamera){
    const eye=camera.position
    const steady=this.last.distanceToSquared(eye)<.092&&this.rotation.angleTo(camera.quaternion)<.021&&
      this.projection.equals(camera.projectionMatrix)
    if(!steady){
      this.last.copy(eye);this.rotation.copy(camera.quaternion);this.projection.copy(camera.projectionMatrix)
      this.frustum.setFromProjectionMatrix(this.clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    }
    // A whole building can be hidden by the map while the eye moves
    // elsewhere. Refresh on its first visible frame, even at a still eye.
    for(const group of this.assemblies){
      if(steady&&!group.sleeping)continue
      const sleep=!group.root.visible&&!(group.wake??=wakeBounds(group,this.weight)).containsPoint(this.last)
      if(!sleep||!group.sleeping)this.project(group,this.last)
      group.sleeping=sleep
    }
  }
  private project({batches,repeated}:Assembly,eye:T.Vector3){
    // Keep a guard band for the motion between visibility updates.
    // Half a degree matters tens of metres away. Retain nearby occluders
    // behind the eye as their shadows can still fall into the visible area.
    const weight=this.weight
    const caster=this.software?0:this.compact?11:17
    const guard=.031
    for(const b of batches){
      let n=0,first=0,end=0
      const keep=b.mesh.castShadow?caster:4
      for(const item of b.cells){
        const d=item.box.distanceToPoint(eye)
        let level=0
        if(d>keep){
          const {min,max}=item.box
          for(const p of this.frustum.planes){
            const {x,y,z}=p.normal
            if(x*(x>0?max.x:min.x)+y*(y>0?max.y:min.y)+z*(z>0?max.z:min.z)+p.constant < -guard*d){
              level=-1
              break
            }
          }
        }
        if(level>=0&&item.levels.length>1){
          const scaled=d*weight*b.detailScale
          // Moving back and forth over a threshold must not alternately
          // discard and restore whole batches of small triangles.
          level=Math.max(0,item.last)
          while(level<ranges.length&&scaled>ranges[level]*(item.last<0?1:leaveScale))level++
          while(level>0&&scaled<ranges[level-1]*.92)level--
        }
        const previous=item.last
        item.last=level
        if(level<0)continue
        const ids=item.levels[level]
        if(!ids.length)continue
        // A preceding cell may shift this one without changing its LOD.
        if(n!==item.offset||previous<0||ids!==item.levels[previous]){
          if(!end)first=n
          end=n+ids.length
          b.draw.array.set(ids,n)
          item.offset=n
        }
        n+=ids.length
      }
      if(!end&&n===b.count)continue
      b.count=n
      b.mesh.geometry.setDrawRange(0,n)
      // A zero-sized element range still reaches WebGL's program, shadow
      // and draw setup. Suppress only this mesh, not its children or its
      // independent authored visibility (room, opening hour, layout).
      if(!n&&b.mesh.layers.mask){
        b.parkedMask=b.mesh.layers.mask
        b.mesh.layers.disableAll()
      }else if(n&&b.parkedMask!==undefined){
        if(!b.mesh.layers.mask)b.mesh.layers.mask=b.parkedMask
        b.parkedMask=undefined
      }
      if(end)upload(b.draw,first,end)
    }
    for(const {main,near,far,coarse,radius,world,source,colors,band,rooms} of repeated){
      if(rooms)rooms.eye.copy(eye).applyMatrix4(rooms.local)
      const {mesh}=main
      mesh.count=0
      if(near)near.mesh.count=0
      if(far)far.mesh.count=0
      for(let i=0;i<world.length;i+=3){
        this.sphere.center.fromArray(world,i)
        const d2=this.sphere.center.distanceToSquared(eye),id=i/3
        if(band&&d2>band.reach2)continue
        this.sphere.radius=radius+guard*Math.sqrt(d2)
        if((!mesh.castShadow||d2>caster*caster)&&!this.frustum.intersectsSphere(this.sphere))continue
        let draw:Draw=main,interior=true
        if(rooms){
          const p=rooms.eye,b=rooms.boxes[id]
          interior=p.x>=b[0]&&p.y>=b[1]&&p.z>=b[2]&&p.x<=b[3]&&p.y<=b[4]&&p.z<=b[5]
          if(!interior&&!far)continue
        }
        if(far&&coarse){
          const reduced=!interior|| (band?d2>(coarse[id]?band.enter2:band.leave2):d2*weight*weight>(coarse[id]?7.2**2:instanceLeave**2))
          coarse[id]=+reduced
          if(reduced)draw=far
        }
        if(near){
          const selected=d2<=(near.selected[id]?near.leave2:near.enter2)
          near.selected[id]=+selected
          if(selected)draw=near
        }
        const m=draw.mesh,pos=m.count++
        if(draw.ids[pos]===id)continue
        draw.ids[pos]=id
        if(!draw.end)draw.first=pos
        draw.end=pos+1
        if(colors&&m.instanceColor)m.instanceColor.setXYZ(pos,colors[i],colors[i+1],colors[i+2])
        const dst=m.instanceMatrix.array,off=pos*16,src=id*16
        for(let k=0;k<16;k++)dst[off+k]=source[src+k]
      }
      commit(main);commit(near);commit(far)
    }
  }
}
