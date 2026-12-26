// SPDX-License-Identifier: MIT
// Sparse deltas in centimetres on the four-way subdivision of one survey
// cell. Only the contact stream and offline height lookup need this detail.
// An edge owner is shared by adjacent cells, including across tile seams.
import type {SurfaceData} from './surface'
import type {StreetAccess} from './reliefAccess'
export const divisions=4
export type Refinement=[sample:number,delta:number]
const stride=divisions+1
export type AmendedSample=[index:number,before:number,after:number]
export type StreetRevision={asset:string;part:string;sha256:string;coarse:AmendedSample[];fine:AmendedSample[];access?:StreetAccess}

export class RoadRefinement{
  private cells=new Map<number,Int16Array>()
  private tiles=new Set<number>()
  private readonly cols:number
  private readonly step:number
  private readonly tile:number
  constructor(data:SurfaceData,rows:Refinement[]){
    const {cols,shape}=data,span=shape.tile/shape.step
    this.cols=cols;this.tile=shape.tile;this.step=shape.step
    const claimed=new Set(data.layers?.cuts?.sites.flatMap(site=>site.grid.map(([k])=>k)))
    const replaced=new Set(data.layers?.cuts?.sites.flatMap(site=>site.survey?.grid?.map(([k])=>k)??[]))
    const width=(cols-1)*divisions+1,height=(data.rows-1)*divisions+1
    if(!Array.isArray(rows)||!rows.length||rows.length>50000)throw Error('Invalid road subdivision')
    let last=-1
    for(const row of rows){
      if(!Array.isArray(row)||row.length!==2||!row.every(Number.isSafeInteger)||row[0]<=last||
        row[0]>=width*height||!row[1]||Math.abs(row[1])>250)throw Error('Invalid road sample')
      const [p,delta]=row
      last=p
      const x=p%width,z=Math.floor(p/width),u=x%divisions,v=z%divisions
      if(!u&&!v)throw Error('Road subdivision cannot replace a survey vertex')
      const nearest=Math.round(x/divisions)+Math.round(z/divisions)*cols
      if(data.wet[nearest>>3]&(1<<(nearest&7)))throw Error('Conflicting wet road sample '+p)
      // A delta belongs to the old interpolation. Retire it on both
      // sides of an edge when any contributing corner was resurveyed.
      let covered=false
      for(let i=Math.floor((x-1)/divisions);i<=Math.floor(x/divisions)+1&&replaced.size;i++)
        for(let j=Math.floor((z-1)/divisions);j<=Math.floor(z/divisions)+1;j++)
          if(replaced.has(j*cols+i))covered=true
      for(const m of u?[u]:[0,divisions])for(const n of v?[v]:[0,divisions]){
        const i=(x-m)/divisions,j=(z-n)/divisions,k=j*cols+i
        if(i<0||j<0||i>=cols-1||j>=data.rows-1||data.omitted(j*(cols-1)+i))
          throw Error('Invalid road cell '+k)
        let patch=this.cells.get(k)
        if(!patch){
          for(const q of [k,k+1,k+cols,k+cols+1])
            if(claimed.has(q))throw Error('Conflicting road subdivision '+q)
          patch=new Int16Array(stride*stride)
          this.cells.set(k,patch)
          this.tiles.add(Math.floor(i/span)*span+Math.floor(j/span)*span*cols)
        }
        if(!covered)patch[n*stride+m]=delta
      }
    }
  }
  /** Share the exact subdivision rules with the main bed. Never write into
   * a parent patch while validating a relief layer. Verify both owners of
   * an edge, including those referenced by different streamed tiles. */
  revised(data:SurfaceData,rows:AmendedSample[]){
    if(!Array.isArray(rows)||!rows.length||rows.length>8192)throw Error('Invalid street detail')
    const width=(data.cols-1)*divisions+1
    const differences:Refinement[]=[]
    for(const row of rows){
      if(!Array.isArray(row)||row.length!==3||!row.every(Number.isSafeInteger)||
         Math.abs(row[1])>250||Math.abs(row[2])>250||row[2]===row[1])
        throw Error('Invalid street sample')
      differences.push([row[0],row[2]-row[1]])
    }
    // Constructor also checks omissions, water, bounds, order and owners.
    const change=new RoadRefinement(data,differences)
    for(const [key,old,level] of rows){
      const x=key%width,z=Math.floor(key/width),u=x%divisions,v=z%divisions
      for(const m of u?[u]:[0,divisions])for(const n of v?[v]:[0,divisions]){
        const k=(x-m)/divisions+(z-n)/divisions*data.cols,at=n*stride+m
        if((this.cells.get(k)?.[at]??0)!==old||change.cells.get(k)?.[at]!==level-old)
          throw Error('Street sample no longer on the original grade')
      }
    }
    const grade:RoadRefinement=Object.assign(Object.create(RoadRefinement.prototype),this)
    grade.cells=new Map(this.cells)
    grade.tiles=new Set([...this.tiles,...change.tiles])
    for(const [k,d] of change.cells){
      const prior=this.cells.get(k)
      grade.cells.set(k,prior?d.map((v,i)=>v+prior[i]):d.slice())
    }
    return {grade,change}
  }

  offset(k:number,u:number,v:number){
    const p=this.cells.get(k)
    if(!p)return 0
    const x=u*divisions,z=v*divisions,i=Math.min(x|0,divisions-1),j=Math.min(z|0,divisions-1)
    const a=j*stride+i,m=x-i,n=z-j
    return p[a]+(p[a+1]-p[a])*m+(p[a+stride]-p[a])*n+
      Math.max(0,m+n-1)*(p[a]-p[a+1]-p[a+stride]+p[a+stride+1])
  }
  // Keep the coarse mesh and the same diagonal everywhere else. The
  // unmodified boundary of each patch interpolates its two parent vertices.
  refine(xs:number,zs:number,v:Float32Array,indices:Uint32Array){
    const {cols,tile,step}=this,w=tile/step+1
    if(!this.tiles.has(xs+zs*cols))return {v,indices}
    const positions=[...v],faces:number[]=[],shared=new Map<number,number>()
    const pitch=(w-1)*divisions+1
    for(let t=0;t<indices.length;t+=6){
      const a=indices[t],i=a%w,j=(a/w)|0,k=xs+i+(zs+j)*cols
      const p=this.cells.get(k)
      if(!p){
        for(let b=t;b<t+6;b++)faces.push(indices[b])
        continue
      }
      const y=v[a*3+1],x=v[a*3],z=v[a*3+2],dx=v[(a+1)*3+1]-y,dz=v[(a+w)*3+1]-y
      const diag=v[(a+w+1)*3+1]-y-dx-dz
      const samples=new Uint32Array(p.length)
      for(let n=0;n<=divisions;n++)for(let m=0;m<=divisions;m++){
        const h=n*stride+m,u=m/divisions,l=n/divisions
        if(m%divisions===0&&n%divisions===0){samples[h]=a+u+l*w;continue}
        const code=i*divisions+m+(j*divisions+n)*pitch
        let id=shared.get(code)
        if(id===undefined){
          id=positions.length/3
          positions.push(x+step*u,y+dx*u+dz*l+diag*Math.max(0,u+l-1)+p[h]*.01,z+step*l)
          shared.set(code,id)
        }
        samples[h]=id
      }
      for(let n=0;n<divisions;n++)for(let m=0;m<divisions;m++){
        const h=n*stride+m
        faces.push(samples[h],samples[h+stride],samples[h+1],samples[h+1],samples[h+stride],samples[h+stride+1])
      }
    }
    return {v:new Float32Array(positions),indices:new Uint32Array(faces)}
  }
}
