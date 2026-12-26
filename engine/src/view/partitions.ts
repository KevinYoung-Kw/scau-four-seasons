// SPDX-License-Identifier: MIT
import * as T from 'three'
import {reflectionPose} from './reflection'

type Indices=Uint32Array|Uint16Array
type Cell={box:T.Box3;levels:Indices[];last:number}
// A refined surface may be partitioned again after a planter or leaf
// replacement. Only the buffer identity registered here may remap clicks.
const cutFrom=new WeakMap<T.BufferGeometry,{source:T.BufferGeometry;draw:T.BufferAttribute}>()
export function partitionSource(g:T.BufferGeometry){
  const ref=cutFrom.get(g)
  return ref&&g.index===ref.draw?ref.source:undefined
}
type Batch={mesh:T.Mesh;parkedMask?:number;detailScale:number;cells:Cell[];draw:T.BufferAttribute;count:number}
export type InstanceDetail={geometry:T.BufferGeometry;material?:T.Material|T.Material[];enter:number;leave:number;sourceOrdinal?:boolean;reflectOriginal?:boolean}
type Near={mesh:T.InstancedMesh;enter2:number;leave2:number;selected:Uint8Array;ordinal?:T.InstancedBufferAttribute}
type SiteBands={near:number;reach:number;faces:number[];rooms?:number[][]}
type Rooms={local:T.Matrix4;eye:T.Vector3;boxes:number[][]}
type Range={enter2:number;leave2:number;reach2:number}
type Repeated={band?:Range;rooms?:Rooms;mesh:T.InstancedMesh;source:Float32Array;colors?:Float32Array;world:Float32Array;near?:Near;far?:T.InstancedMesh;coarse?:Uint8Array;radius:number}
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
const cuts=[0,.00047,.00235,.013,.066,.275]
const ranges=[7,14,27,47,83]
/**
 * Static, indexed Blender assemblies share all vertex buffers. Split by
 * world-space centroid but test the complete triangle bounds. On a view
 * change compact only the element buffer, one submission per material.
 */
export class Partitions{
  private batches:Batch[]=[]
  private repeated:Repeated[]=[]
  private frustum=new T.Frustum()
  private clip=new T.Matrix4()
  private last=new T.Vector3(Infinity,0,0)
  private rotation=new T.Quaternion()
  private dims=0
  private point=new T.Vector3()
  private sphere=new T.Sphere()
  constructor(private software:boolean,private compact:boolean){}
  add(root:T.Object3D){
    // The initial scene and tiny objects still assemble synchronously.
    for(const _ of this.stage(root)){ /* exhaust */ }
  }
  *stage(root:T.Object3D):Generator<void,void>{
    root.updateWorldMatrix(true,true)
    const meshes:T.Mesh[]=[]
    root.traverse(o=>{if(o instanceof T.Mesh&&o.visible)meshes.push(o)})
    for(const o of meshes){
      if(o instanceof T.InstancedMesh){
        const bands=siteBands(o)
        if(o.count>=90||details.has(o)||bands)this.instances(o,bands)
      }else if(o.geometry.index&&o.geometry.index.count>=4500&&!(o instanceof T.SkinnedMesh)&&!o.geometry.groups.length){
        yield* this.cluster(o)
      }
      yield
    }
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
    const batch:Repeated={mesh,source,colors,radius:radius+.63,world}
    function prepare(instance:T.InstancedMesh){
      instance.boundingSphere=extent.clone()
      instance.frustumCulled=mesh.frustumCulled
      instance.instanceMatrix.setUsage(T.DynamicDrawUsage)
      instance.instanceColor?.setUsage(T.DynamicDrawUsage)
      indices.set(instance,Uint32Array.from({length:mesh.count},(_,i)=>i))
    }
    function level(name:'-detail'|'-far',geometry:T.BufferGeometry,material=mesh.material){
      const child=new T.InstancedMesh(geometry,material,mesh.count)
      child.name=mesh.name+name;child.count=0
      child.castShadow=mesh.castShadow;child.receiveShadow=mesh.receiveShadow
      child.layers.mask=mesh.layers.mask
      if(colors)child.instanceColor=new T.InstancedBufferAttribute(new Float32Array(colors.length),3)
      // Children inherit the source transform and visibility. An instanced
      // draw does not multiply its children by each copy's transform.
      levels.set(child,{source:mesh,kind:name==='-detail'?'detail':'far'})
      prepare(child);mesh.add(child)
      return child
    }
    if(detail){
      const geometry=detail.sourceOrdinal?detail.geometry.clone():detail.geometry
      const fine=level('-detail',geometry,detail.material)
      const ordinal=detail.sourceOrdinal?new T.InstancedBufferAttribute(indices.get(fine)!,1).setUsage(T.DynamicDrawUsage):undefined
      if(ordinal)geometry.setAttribute('sourceOrdinal',ordinal)
      if(detail.reflectOriginal)reflectionPose(fine,()=>{
        // Preserve the exact subset of transforms and colours. Only the mesh
        // and finish switch to their cheaper source during the indirect pass.
        const {geometry,material}=fine
        fine.geometry=mesh.geometry;fine.material=mesh.material
        return ()=>{fine.geometry=geometry;fine.material=material}
      })
      batch.near={mesh:fine,ordinal,enter2:detail.enter**2,leave2:detail.leave**2,selected:new Uint8Array(mesh.count)}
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
    prepare(mesh)
    this.repeated.push(batch)
  }
  private *cluster(mesh:T.Mesh):Generator<void,void>{
    const g=mesh.geometry as T.BufferGeometry,idx=g.index!,p=g.getAttribute('position')
    // A tiled floor is a single skin even when a joint splits it into
    // millimetre-wide triangles. Omitting those faces exposes the layer
    // beneath. Keep one index list per cell for opted-in skins and glyphs.
    // GLTFLoader puts extras on the parent of multi-primitive nodes.
    const continuous=(mesh.userData.keepSurface??mesh.parent?.userData.keepSurface)===true
    const signs=mesh.userData.siteZone==='sign'&&mesh.userData.keepGlyphs===true||
      !Array.isArray(mesh.material)&&mesh.material.name==='gym-sign'
    const levels=continuous||signs?1:cuts.length
    const bins=new Map<number,{box:T.Box3;lists:number[][]}>()
    const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3()
    for(let i=0;i<idx.count;i+=3){
      if(i&&i%12288===0)yield
      const x=idx.getX(i),y=idx.getX(i+1),z=idx.getX(i+2)
      a.fromBufferAttribute(p,x).applyMatrix4(mesh.matrixWorld)
      b.fromBufferAttribute(p,y).applyMatrix4(mesh.matrixWorld)
      c.fromBufferAttribute(p,z).applyMatrix4(mesh.matrixWorld)
      const key=Math.floor((a.x+b.x+c.x)/21)*1048576+Math.floor((a.z+b.z+c.z)/21)*1024+Math.floor((a.y+b.y+c.y)/13.5)
      let block=bins.get(key)
      if(!block){block={box:new T.Box3(),lists:Array.from({length:levels},()=>[])};bins.set(key,block)}
      block.box.expandByPoint(a);block.box.expandByPoint(b);block.box.expandByPoint(c)
      block.lists[0].push(x,y,z)
      if(levels===1)continue
      const area=b.sub(a).cross(c.sub(a)).length()*.5
      for(let j=1;j<levels&&area>=cuts[j];j++)block.lists[j].push(x,y,z)
    }
    const Type=idx.array instanceof Uint32Array?Uint32Array:Uint16Array
    const cells=Array.from(bins.values(),({box,lists})=>({
      box:box.expandByScalar(.64),levels:lists.map(v=>new Type(v)),last:-2}))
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
    this.batches.push({mesh,detailScale,cells,draw,count:0})
  }
  update(camera:T.PerspectiveCamera){
    const eye=camera.position,dims=camera.aspect+camera.fov*10
    if(this.last.distanceToSquared(eye)<.092&&this.rotation.angleTo(camera.quaternion)<.021&&this.dims===dims)return
    this.last.copy(eye);this.rotation.copy(camera.quaternion);this.dims=dims
    this.frustum.setFromProjectionMatrix(this.clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    // Keep a guard band for the motion skipped by the early return above.
    // Half a degree matters tens of metres away. Retain nearby occluders
    // behind the eye as their shadows can still fall into the visible area.
    const weight=this.software?1:this.compact?.63:.34
    const caster=this.software?0:this.compact?11:17
    const guard=.031
    for(const b of this.batches){
      let changed=false
      for(const item of b.cells){
        const d=item.box.distanceToPoint(eye)
        let level=0
        const keep=b.mesh.castShadow?caster:4
        const visible=d<=keep||this.frustum.planes.every(p=>{
          const n=p.normal,{min,max}=item.box
          this.point.set(n.x>0?max.x:min.x,n.y>0?max.y:min.y,n.z>0?max.z:min.z)
          return p.distanceToPoint(this.point)>=-guard*d
        })
        if(!visible)level=-1
        else if(item.levels.length>1){
          const scaled=d*weight*b.detailScale
          // Moving back and forth over a threshold must not alternately
          // discard and restore whole batches of small triangles.
          level=Math.max(0,item.last)
          while(level<ranges.length&&scaled>ranges[level]*(item.last<0?1:1.08))level++
          while(level>0&&scaled<ranges[level-1]*.92)level--
        }
        if(level!==item.last){changed=true;item.last=level}
      }
      if(!changed)continue
      let n=0
      for(const c of b.cells){
        if(c.last<0)continue
        const ids=c.levels[c.last]
        b.draw.array.set(ids,n);n+=ids.length
      }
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
      if(n){
        b.draw.clearUpdateRanges();b.draw.addUpdateRange(0,n)
        b.draw.needsUpdate=true
      }
    }
    for(const {mesh,near,far,coarse,radius,world,source,colors,band,rooms} of this.repeated){
      if(rooms)rooms.eye.copy(eye).applyMatrix4(rooms.local)
      mesh.count=0
      if(near)near.mesh.count=0
      if(far)far.count=0
      for(let i=0;i<world.length;i+=3){
        this.sphere.center.fromArray(world,i)
        const d2=this.sphere.center.distanceToSquared(eye),id=i/3
        if(band&&d2>band.reach2)continue
        this.sphere.radius=radius+guard*Math.sqrt(d2)
        if((!mesh.castShadow||d2>caster*caster)&&!this.frustum.intersectsSphere(this.sphere))continue
        let m=mesh,interior=true
        if(rooms){
          const p=rooms.eye,b=rooms.boxes[id]
          interior=p.x>=b[0]&&p.y>=b[1]&&p.z>=b[2]&&p.x<=b[3]&&p.y<=b[4]&&p.z<=b[5]
          if(!interior&&!far)continue
        }
        if(far&&coarse){
          const reduced=!interior|| (band?d2>(coarse[id]?band.enter2:band.leave2):d2*weight*weight>(coarse[id]?7.2**2:8.8**2))
          coarse[id]=+reduced
          if(reduced)m=far
        }
        if(near){
          const selected=d2<=(near.selected[id]?near.leave2:near.enter2)
          near.selected[id]=+selected
          if(selected)m=near.mesh
        }
        indices.get(m)![m.count]=id
        if(colors&&m.instanceColor)m.instanceColor.setXYZ(m.count,colors[i],colors[i+1],colors[i+2])
        const dst=m.instanceMatrix.array,off=m.count++*16,src=id*16
        for(let k=0;k<16;k++)dst[off+k]=source[src+k]
      }
      if(near?.ordinal&&near.mesh.count){
        near.ordinal.clearUpdateRanges();near.ordinal.addUpdateRange(0,near.mesh.count)
        near.ordinal.needsUpdate=true
      }
      for(const m of [mesh,near?.mesh,far])if(m&&m.count){
        m.instanceMatrix.clearUpdateRanges();m.instanceMatrix.addUpdateRange(0,m.count*16)
        m.instanceMatrix.needsUpdate=true
        const c=m.instanceColor
        if(c){c.clearUpdateRanges();c.addUpdateRange(0,m.count*3);c.needsUpdate=true}
      }
    }
  }
}
