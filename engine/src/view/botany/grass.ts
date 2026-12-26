// SPDX-License-Identifier: MIT
import * as T from 'three'
import {soilHeight} from './ground'
import {pathRoots} from './pathRoots'
import {finishes} from '../../content/landscape'
import type {ContactPage,SurfaceData} from '../../content/surface'

// Round up the largest tuft root radius times maximum shader growth.
// Enforced for both geometries by the cover regression.
export const rootInset=.182

// Authored hard surfaces in a separate GLB may lie on top of a streamed
// meadow. Only support pages can claim roots. Keep grass under high spans.
// A painted WSP road can turn into paving before the grass pass. Preserve
// the same mask for every authoring finish, including its shared edge.
const hardscape=new Uint8Array(256)
for(const kind of [0,3,5,8,9])hardscape[kind]=1
for(const finish of finishes)if(finish.id.startsWith('path.')&&finish.kind!==undefined)hardscape[finish.kind]=1
const groundCover=/-(?:floor|paving|parking|apron|steps|sand|strip|grate|base)$/
const scramble=(a:number)=>{
  a=Math.imul(a^(a>>>16),0x7feb352d)
  a=Math.imul(a^(a>>>15),0x846ca68b)
  return ((a^(a>>>16))>>>0)/4294967296
}

/** A bounded, world-aligned neighbourhood of possible tufts. Heights come
 * directly from streamed triangles, including the corrected soil relief.
 * The support table is read-only. Never load a page to grow scenery. */
export class GrassGrid{
  private startX=0
  private startZ=0
  private cellX=Infinity
  private cellZ=Infinity
  private soil:Float64Array
  private active:Uint32Array
  private count=0
  private x:Float32Array
  private z:Float32Array
  private h:Float32Array
  private grades:Int8Array
  private covered:Uint8Array
  private outside:Uint8Array
  private readonly masks:T.Mesh[]=[]
  private readonly paths:ReturnType<typeof pathRoots>
  private seed:Float32Array
  private order:number[]
  private probe=new T.Sphere(new T.Vector3(),1.16)
  readonly radius:number
  constructor(private data:SurfaceData,private n:number,private step:number){
    this.paths=pathRoots(data.layers)
    this.radius=n*step*.5
    const m=n*n
    this.x=new Float32Array(m)
    this.z=new Float32Array(m)
    this.h=new Float32Array(m)
    this.grades=new Int8Array(m*2)
    this.seed=new Float32Array(m)
    this.soil=new Float64Array(m)
    this.covered=new Uint8Array(m)
    const d=(k:number)=>(k%n-(n-1)*.5)**2+(Math.floor(k/n)-(n-1)*.5)**2
    this.order=Array.from({length:m},(_,i)=>i).sort((a,b)=>d(a)-d(b)).filter(i=>d(i)<m*.25)
    this.active=new Uint32Array(this.order.length)
    this.outside=new Uint8Array(m).fill(1)
    for(const k of this.order)this.outside[k]=0
  }
  reset(eye:T.Vector3){
    const n=this.n,step=this.step
    const u=Math.round(eye.x/step)-n/2,v=Math.round(eye.z/step)-n/2
    const dx=u-this.cellX,dz=v-this.cellZ
    this.cellX=u;this.cellZ=v
    this.startX=u*step;this.startZ=v*step
    this.h.fill(-Infinity);this.covered.set(this.outside);this.masks.length=0;this.count=0
    // Jitter, survey height and fixed exclusions belong to world cells.
    // Slide only those fields. Always resample the streamed ground, slopes
    // and hard surfaces, even on a page update at the same camera position.
    if(!dx&&!dz)return
    const shift=dx+n*dz
    if(Math.abs(dx)<n&&Math.abs(dz)<n){
      for(const values of [this.x,this.z,this.seed,this.soil])
        values.copyWithin(Math.max(0,-shift),Math.max(0,shift))
    }
    for(let j=0;j<n;j++)for(let i=0;i<n;i++){
      if(i+dx>=0&&i+dx<n&&j+dz>=0&&j+dz<n)continue
      const k=j*n+i
      const x=i+u,z=j+v
      const key=Math.imul(x,1720416353)^Math.imul(z,83492791)
      this.x[k]=(x+.05+.9*scramble(key))*step
      this.z[k]=(z+.05+.9*scramble(key^33197))*step
      this.seed[k]=scramble(key^2178937)
      this.soil[k]=NaN
    }
  }
  sample(mesh:T.Mesh,coverOnly=false){
    const g=mesh.geometry,p=g.attributes.position.array,a=g.attributes.ink?.array
    if(!(p instanceof Int16Array)||!(a instanceof Uint8Array))return
    // Find real roots first. Building fans can span an entire athletics
    // track, even on tiles with no meadow. Only a root can need a mask.
    this.masks.push(mesh)
    if(!coverOnly)this.raster(p,mesh.scale.x,mesh.position.x,mesh.position.y,mesh.position.z,false,a)
  }
  private raster(p:Int16Array|Float32Array,step:number,x:number,y:number,z:number,coverOnly:boolean,a?:Uint8Array){
    const n=this.n
    const minX=this.startX,minZ=this.startZ,maxX=minX+2*this.radius,maxZ=minZ+2*this.radius
    const pitch=this.step
    for(let i=0,b=3;i<p.length;i+=9,b+=12){
      const kind=a?.[b]??0,soil=kind===4||kind===7
      if(soil===coverOnly)continue
      if(!soil&&!hardscape[kind])continue
      const x0=x+step*p[i],x1=x+step*p[i+3],x2=x+step*p[i+6]
      const lo=Math.min(x0,x1,x2),hi=Math.max(x0,x1,x2)
      if(lo>maxX+rootInset||hi<minX-rootInset)continue
      const z0=z+step*p[i+2],z1=z+step*p[i+5],z2=z+step*p[i+8]
      const far=Math.max(z0,z1,z2),near=Math.min(z0,z1,z2)
      if(near>maxZ+rootInset||far<minZ-rootInset)continue
      const dx=x1-x0,dz=z1-z0,s=x2-x0,t=z2-z0,det=dx*t-dz*s
      if(Math.abs(det)<.0001)continue
      const y0=y+step*p[i+1],dy=step*(p[i+4]-p[i+1]),rise=step*(p[i+7]-p[i+1])
      const gradeX=(dy*t-dz*rise)/det,gradeZ=(rise*dx-dy*s)/det
      const steep=gradeX*gradeX+gradeZ*gradeZ>.64
      if(soil&&steep)continue
      // A centre sample on grass can still send a blade through the
      // pavement. Reserve the actual root footprint against level covers,
      // allowing stems to lean over an edge. Never extend onto a steep wall.
      const pad=soil||steep?0:rootInset,ratio=pad/Math.abs(det)
      const padF=pad?ratio*Math.sqrt(s*s+t*t):0,padG=pad?ratio*Math.sqrt(dx*dx+dz*dz):0
      const opposite=pad?ratio*Math.sqrt((dx-s)**2+(dz-t)**2):0
      const left=Math.max(0,Math.floor((lo-pad-minX)/pitch)),right=Math.min(n-1,Math.floor((hi+pad-minX)/pitch))
      const north=Math.max(0,Math.floor((near-pad-minZ)/pitch)),south=Math.min(n-1,Math.floor((far+pad-minZ)/pitch))
      for(let j=north;j<=south;j++)for(let k=j*n+left;k<=j*n+right;k++){
        if(this.covered[k])continue
        const u=this.x[k],v=this.z[k],r=u-x0,q=v-z0
        const f=(r*t-q*s)/det,g=(dx*q-dz*r)/det
        if(f < -padF||g < -padG||f+g>1+opposite)continue
        if(pad&&(u<lo-pad||u>hi+pad||v<near-pad||v>far+pad))continue
        const h=y0+f*dy+g*rise
        if(!soil){
          const offset=h-this.soil[k]
          if(offset>-.091&&offset<.25)this.covered[k]=1
        }else if(h>this.h[k]){
          // Preserve the survey's double precision at the 9 cm cut.
          // NaN means unknown and -Infinity rules out this world cell.
          if(Number.isNaN(this.soil[k]))
            this.soil[k]=this.paths?.(u,v)?-Infinity:soilHeight(this.data,u,v)??-Infinity
          if(!(Math.abs(h-this.soil[k])<=.09))continue
          this.h[k]=h
          // Record the tangent of the actual visible triangle. At 14 cm
          // across a tuft that can amount to over ten cm of height change.
          this.grades[2*k]=Math.round(gradeX*127)
          this.grades[2*k+1]=Math.round(gradeZ*127)
        }
      }
    }
  }
  /** Optional matching mask for a separately authored, procedural lawn. */
  landscape(contains:(x:number,z:number)=>number|undefined){
    for(const i of this.order){
      const y=contains(this.x[i],this.z[i])
      if(y!==undefined){
        this.h[i]=y;this.covered[i]=2
        this.grades[2*i]=this.grades[2*i+1]=0
      }
    }
  }
  private paving=new Map<ContactPage,Float32Array>()
  private overlays(){
    // Separate Blender models never appear in a WSP ink buffer. Rasterize
    // just their nearby floor contacts, without loading any model for grass.
    // A mezzanine or distant roof cannot erase the lawn underneath it.
    const {tile}=this.data.shape
    if(!this.data.layers||!tile)return
    const next=new Map<ContactPage,Float32Array>()
    const low=(v:number)=>Math.floor((v-rootInset)/tile)
    const high=(v:number)=>Math.floor((v+2*this.radius+rootInset)/tile)
    for(let i=low(this.startX);i<=high(this.startX);i++){
      for(let j=low(this.startZ);j<=high(this.startZ);j++){
        for(const row of this.data.pages.get(i*65536+j)??[]){
          if(!row.layer||!row.support||!groundCover.test(row.kind)||next.has(row))continue
          const points=this.paving.get(row)??this.data.triangles(row)
          next.set(row,points)
          this.raster(points,1,0,0,0,true)
        }
      }
    }
    this.paving=next
  }
  finish(){
    // Preserve near-to-far order once, so turning never scans bare cells.
    let any=false
    let count=0
    for(const i of this.order){
      if(!Number.isFinite(this.h[i])){this.covered[i]=1;continue}
      this.active[count++]=i
      if(this.covered[i]!==2)any=true
    }
    if(any){
      for(const mesh of this.masks){
        const {position,scale,geometry:{attributes}}=mesh
        this.raster(attributes.position.array as Int16Array,scale.x,position.x,position.y,position.z,true,
          attributes.ink.array as Uint8Array)
      }
      this.overlays()
      let keep=0
      for(let j=0;j<count;j++){
        const i=this.active[j]
        if(this.covered[i]!==1)this.active[keep++]=i
      }
      count=keep
    }else this.paving.clear()
    this.count=count
    this.masks.length=0
  }
  collect(out:T.InstancedBufferAttribute,frustum:T.Frustum,eye:T.Vector3,grade?:T.InstancedBufferAttribute){
    let count=0
    const sphere=this.probe
    for(let j=0;j<this.count;j++){
      const k=this.active[j]
      const h=this.h[k]
      sphere.center.set(this.x[k],h,this.z[k])
      if(Math.abs(h-eye.y)>this.radius*.62||!frustum.intersectsSphere(sphere))continue
      out.setXYZW(count,this.x[k],h,this.z[k],this.seed[k])
      // Bytes are already normalised for upload.
      if(grade){
        grade.array[2*count]=this.grades[2*k]
        grade.array[2*count+1]=this.grades[2*k+1]
      }
      if(++count>=out.count)break
    }
    if(count){
      out.clearUpdateRanges()
      out.addUpdateRange(0,count*4)
      out.needsUpdate=true
      if(grade){
        grade.clearUpdateRanges()
        grade.addUpdateRange(0,count*2)
        grade.needsUpdate=true
      }
    }
    return count
  }
}
