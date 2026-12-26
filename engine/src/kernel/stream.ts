// SPDX-License-Identifier: MIT
import R from '@dimforge/rapier3d-compat'
import type {SurfaceData,ContactPage} from '../content/surface'
import type {Vec} from '../content/schema'
import {norm,delta,xyz,vec} from './math'

/** Rapier incorporates a mounted page in the next step. In the meantime a
 * visit, service approach or an Agent can request many districts on one
 * tick. Narrow queries must still see every new page, in insertion order,
 * without a separate JS→WASM call for every remote mesh on every probe.
 * A page's triangles can overhang its tile, so use the actual vertices. */
export class PendingSurfaces extends Set<R.Collider>{
  private bounds=new WeakMap<R.Collider,{x:number;z:number;right:number;back:number}>()
  private window?:{x:number;z:number;right:number;back:number;pages:R.Collider[]}
  mount(c:R.Collider,vertices:Float32Array){
    let x=Infinity,z=Infinity,right=-Infinity,back=-Infinity
    for(let i=0;i<vertices.length;i+=3){
      const a=vertices[i],b=vertices[i+2]
      x=Math.min(x,a);right=Math.max(right,a)
      z=Math.min(z,b);back=Math.max(back,b)
    }
    if(Number.isFinite(x+right+z+back))this.bounds.set(c,{x,z,right,back})
    this.add(c)
  }
  box(c:R.Collider,p:Vec,r:number){
    this.bounds.set(c,{x:p[0]-r,z:p[2]-r,right:p[0]+r,back:p[2]+r})
    this.add(c)
  }
  override add(c:R.Collider){this.window=undefined;return super.add(c)}
  override delete(c:R.Collider){this.window=undefined;this.bounds.delete(c);return super.delete(c)}
  override clear(){this.window=undefined;super.clear()}
  near(p:Vec,shape?:R.Shape,end=p):Iterable<R.Collider>{
    if(this.size<3)return this
    // A sphere encloses every rotation throughout a sweep. Unknown shapes
    // receive the original exhaustive query. Retain a small quantisation pad.
    let r=.025
    if(shape instanceof R.Ball)r+=shape.radius
    else if(shape instanceof R.Capsule)r+=shape.radius+shape.halfHeight
    else if(shape instanceof R.Cuboid)r+=norm(vec(shape.halfExtents))
    else if(shape)return this
    const x=Math.min(p[0],end[0])-r,right=Math.max(p[0],end[0])+r
    const z=Math.min(p[2],end[2])-r,back=Math.max(p[2],end[2])+r
    const last=this.window
    if(last&&last.x<=x&&last.z<=z&&last.right>=right&&last.back>=back)return last.pages
    const pages:R.Collider[]=[]
    const area=this.window={x:x-1.5,z:z-1.5,right:right+1.5,back:back+1.5,pages}
    for(const c of this){
      const b=this.bounds.get(c)
      if(!b||b.right>=area.x&&b.back>=area.z&&b.x<=area.right&&b.z<=area.back)pages.push(c)
    }
    return pages
  }
}

type Mount=(id:string,shape:R.ColliderDesc)=>R.Collider
type Unmount=(id:string,c:R.Collider)=>void
type Resident={c:R.Collider;seen:number;faces:number}
type Fixture={c:R.Collider;seen:number;p:Vec;r:number}

/** Synchronous, bounded contacts. Render streaming can lag behind without
 * removing floors. Keep tiles supporting loose cargo, even off camera. */
export class ContactStream{
  readonly active=new Map<string,Resident>()
  readonly pending=new PendingSurfaces()
  private generation=0
  // Only immutable cuboids in dense streamed maps are eligible. Keep
  // identities and transforms intact, including the original collider IDs.
  private fixtures=new Map<number,Fixture[]>()
  private awake=new Set<Fixture>()
  private quiet=new Set<Fixture>()
  private checked=-1
  registerBox(c:R.Collider,p:Vec,size:Vec){
    const tile=this.data.shape.tile,r=norm(size)*.5
    if(r>tile*2)return
    // Enclose every rotation plus a complete vehicle and an extra step of
    // travel. A box spanning two tiles is covered from either side.
    const pad=r+12,box={c,p,r,seen:0}
    this.awake.add(box)
    for(let i=Math.floor((p[0]-pad)/tile);i<=Math.floor((p[0]+pad)/tile);i++)
      for(let j=Math.floor((p[2]-pad)/tile);j<=Math.floor((p[2]+pad)/tile);j++){
        const key=i*65536+j
        let list=this.fixtures.get(key)
        if(!list)this.fixtures.set(key,list=[])
        list.push(box)
      }
  }
  // Run immediately before Rapier incorporates changes. The regular
  // stream already follows remote shuttles, airborne cargo and loose frames.
  wakeFixtures(){
    if(!this.quiet.size)return false
    for(const box of this.quiet){box.c.setEnabled(true);this.awake.add(box)}
    this.quiet.clear()
    this.checked=-1
    return true
  }
  driving(active:boolean){
    if(!active){this.wakeFixtures();return}
    if(this.checked===this.generation)return
    // Spread initial deactivation across ticks. Reactivation is synchronous.
    let remaining=192
    for(const box of this.awake){
      if(box.seen>=this.generation-2)continue
      box.c.setEnabled(false)
      this.awake.delete(box);this.quiet.add(box)
      if(!--remaining)return
    }
    this.checked=this.generation
  }
  private touched=new Set<number>()
  faces=0
  loads=0
  peakFaces=0
  constructor(readonly data:SurfaceData,private mount:Mount,private unmount:Unmount,
    private floor:Int16Array=data.grid){}
  /** Tree pages are generated from the trunk channel. Use that source
   * material even when the page has been evicted since the contact. */
  surfaceAt(id:string,point?:Vec){
    if(id.startsWith('surface.trunk.'))return 'wood' as const
    return point&&this.data.finishes?.at(id,point[0],point[2])
  }
  private mesh(key:string,v:Float32Array,indices?:Uint32Array,terrain=false){
    if(!v.length||indices?.length===0)return
    if(!indices){
      indices=new Uint32Array(v.length/3)
      for(let i=0;i<indices.length;i++)indices[i]=i
    }
    const shape=R.ColliderDesc.trimesh(v,indices,terrain?R.TriMeshFlags.FIX_INTERNAL_EDGES:undefined)
    shape.setFriction(.74).setRestitution(.036)
    const c=this.mount(key,shape),faces=indices.length/3
    this.active.set(key,{c,seen:this.generation,faces})
    this.pending.mount(c,v);this.loads++;this.faces+=faces
    this.peakFaces=Math.max(this.peakFaces,this.faces)
  }
  private marked(id:string){
    const resident=this.active.get(id)
    if(!resident)return false
    resident.seen=this.generation
    return true
  }
  private land(tx:number,tz:number){
    const surface=this.data,h=surface.shape,size=h.tile/h.step,n=size+1
    const xs=(tx*h.tile-h.x)/h.step,zs=(tz*h.tile-h.z)/h.step
    if(xs<0||zs<0||xs+size>=surface.cols||zs+size>=surface.rows)return
    const v=new Float32Array(n*n*3),indices=new Uint32Array(6*size*size)
    let index=0
    for(let j=0;j<n;j++)for(let i=0;i<n;i++){
      const a=j*n+i
      v[3*a]=h.x+(xs+i)*h.step
      v[3*a+1]=this.floor[(zs+j)*surface.cols+xs+i]*.01
      v[3*a+2]=h.z+(zs+j)*h.step
      if(i===size||j===size||surface.omitted((zs+j)*(surface.cols-1)+xs+i))continue
      indices[index++]=a;indices[index++]=a+n;indices[index++]=a+1
      indices[index++]=a+1;indices[index++]=a+n;indices[index++]=a+n+1
    }
    if(index){
      const used=indices.subarray(0,index)
      return surface.layers?.roadbed?.grade?.refine(xs,zs,v,used)??{v,indices:used}
    }
  }
  private trees(ids:number[]){
    const v:number[]=[],index:number[]=[],a=this.data.trees
    for(const i of ids){
      const x=a[i],y=a[i+1],z=a[i+2],r=Math.min(.32,Math.max(.067,a[i+3]*.045)),h=a[i+4]*.69
      const base=v.length/3
      for(let j=0;j<8;j++){
        const t=Math.PI*j/4,u=r*Math.cos(t),w=r*Math.sin(t)
        v.push(x+u,y-.18,z+w,x+u*.69,y+h,z+w*.69)
        const l=base+2*j,b=base+(j+1)%8*2
        index.push(l,l+1,b,b,l+1,b+1)
      }
    }
    return {v:new Float32Array(v),indices:new Uint32Array(index)}
  }
  /** Read-only save preflight. Reconstruct the indicated shape without
   * paging it into the live world or changing broad-phase ordering. */
  touches(id:string,point:Vec,skin:number){
    let shape:R.Shape|undefined
    const face=this.data.cover?.inspect(id)?.vertices
    if(face){
      const at=(i:number)=>({x:face[i],y:face[i+1],z:face[i+2]})
      shape=new R.Triangle(at(0),at(3),at(6))
    }else{
      const row=/^surface\.(ground|trunk)\.(-?\d{1,6})\.(-?\d{1,6})$/.exec(id)
      if(row){
        const i=Number(row[2]),j=Number(row[3])
        if(id!=='surface.'+row[1]+'.'+i+'.'+j||Math.abs(i)>1e4||Math.abs(j)>1e4)return false
        const trees=this.data.forest.get(i*65536+j)
        const geometry=row[1]==='ground'?this.land(i,j):trees&&this.trees(trees)
        if(geometry)shape=new R.TriMesh(geometry.v,geometry.indices)
      }else if(id.startsWith('surface.')){
        for(const pages of this.data.pages.values()){
          const found=pages.find(page=>page.key===id)
          if(!found)continue
          const v=this.data.triangles(found)
          if(v.length)shape=new R.TriMesh(v,Uint32Array.from({length:v.length/3},(_,i)=>i))
          break
        }
      }
    }
    if(!shape)return false
    const hit=shape.projectPoint({x:0,y:0,z:0},{x:0,y:0,z:0,w:1},xyz(point),false)
    return norm(delta(point,vec(hit.point)))<=skin
  }
  private page(p:ContactPage){
    if(!this.marked(p.key))this.mesh(p.key,this.data.triangles(p))
  }
  ensure(point:Vec,range=9){
    const [x,,z]=point,h=this.data.shape
    for(let i=Math.floor((x-range)/h.tile);i<=Math.floor((x+range)/h.tile);i++){
      for(let j=Math.floor((z-range)/h.tile);j<=Math.floor((z+range)/h.tile);j++){
        const k=i*65536+j
        if(this.touched.has(k))continue
        this.touched.add(k)
        const row=this.fixtures.get(k)
        if(row)for(const box of row){
          box.seen=this.generation
          if(!this.quiet.delete(box))continue
          this.awake.add(box);box.c.setEnabled(true)
          this.pending.box(box.c,box.p,box.r)
        }
        const ground='surface.ground.'+i+'.'+j,trunk='surface.trunk.'+i+'.'+j
        if(!this.marked(ground)){
          const g=this.land(i,j)
          if(g)this.mesh(ground,g.v,g.indices,true)
        }
        const trees=this.data.forest.get(k)
        if(trees&&!this.marked(trunk)){
          const g=this.trees(trees)
          this.mesh(trunk,g.v,g.indices)
        }
        for(const p of this.data.pages.get(k)??[])this.page(p)
      }
    }
  }
  update(points:Vec[]){
    this.generation++;this.touched.clear()
    for(const p of points)this.ensure(p)
    for(const [id,row] of this.active)if(row.seen<this.generation-2){
      this.active.delete(id);this.pending.delete(row.c);this.faces-=row.faces
      this.unmount(id,row.c)
    }
  }
  get stats(){return {resident:this.active.size,faces:this.faces,loads:this.loads,peakFaces:this.peakFaces}}
}
