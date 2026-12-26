// SPDX-License-Identifier: MIT
// Localized retirement of baked mesh and collision spans when installing
// genuine source assets. No mutation of the base WSP or cached contact file.
import type {ContactRow,Page} from './surface'
import type {WorldDef} from './schema'
import type {BuildingPart,Elevations} from './elevation'
type Span=[first:number,count:number]
type Edit=[vertex:number,before:number,after:number]
type RootMove=[index:number,oldX:number,oldY:number,oldZ:number,x:number,y:number,z:number]
// Signed centimetre dimensions for replacing a baked tree with a live
// forest instance. Rendering, shade, picking and trunks share this row.
type TreeSize=[index:number,oldWidth:number,oldHeight:number,width:number,height:number]
// A district may add trees in a previously bare region. Units are centimetres
// except for the species code. Forest instances use crown radius in the
// width channel, just like TreeSize on the original survey.
export type Sapling=[x:number,y:number,z:number,radius:number,height:number,code:number,wash:number]
type Contact={id:string;faces:number;drop:Span[]}
type Chunk={page:string;chunk:number;fragment:number;faces:number;drop:Span[];lower:Edit[]}
export type SiteCut={fallback?:false;site:string;asset:string;sha256:string;retire?:string[];grid:Edit[];survey?:{road:string;grid:Edit[]};trees?:RootMove[];treeSizes?:TreeSize[];saplings?:Sapling[];physical:Contact[];render:Chunk[]}
// A newer survey can already be present in the signed WSP. Its replaced
// entrance pieces belong to source rows, never to an optional GLB.
export type Renewal={schema:1;geometry:string;contact:string;ledger:string;
  entries:{row:number;site:string;stationSha256:string}[]
  physical:Contact[];render:Chunk[]}
function check(ok:unknown):asserts ok{
  if(!ok)throw Error('Invalid, stale or overlapping campus placement')
}
function spans(r:{faces:number;drop:Span[]}){
  check(Number.isSafeInteger(r.faces)&&r.faces>0&&r.faces<=2000000&&Array.isArray(r.drop))
  let end=0
  for(const a of r.drop){
    check(Array.isArray(a)&&a.length===2&&a.every(Number.isSafeInteger)&&a[0]>=end&&a[1]>0)
    end=a[0]+a[1]
    check(end<=r.faces)
  }
}
function edits(list:Edit[],size:number){
  check(Array.isArray(list))
  let end=-1
  for(const v of list){
    check(Array.isArray(v)&&v.length===3&&v.every(Number.isSafeInteger)&&v[0]>end&&v[0]<size&&
      v[1]>=-32768&&v[1]<=32767&&v[2]>=-32768&&v[2]<=32767)
    end=v[0]
  }
}
/** A later structure export may add tread contacts to an entrance that
 * was already replaced by a GLB. Only a ground entrance fully covered
 * by one replacement may give up its added supports. A partial edit or
 * even one surviving/matched face must never open an adjacent staircase. */
export function replacedEntries(cut:Pick<SiteCut,'physical'|'render'>,elevation:Pick<Elevations,'component'>){
  const covered=new Map<BuildingPart,Set<string>>()
  const replaced=new Set<string>()
  if(!cut.physical.some(r=>r.id.startsWith('surface.wall-ground.')&&r.drop.length))return replaced
  for(const row of cut.render)for(const [start,count] of row.drop){
    for(let i=start;i<start+count;i++){
      const face=row.fragment+i,part=elevation.component(row.page,face)
      if(!part||part.source!=='ground'||part.matched||!part.added||!/^entry-\d+$/.test(part.role))continue
      let ids=covered.get(part)
      if(!ids)covered.set(part,ids=new Set())
      ids.add(row.page+'/'+face)
    }
  }
  for(const [part,ids] of covered)if(ids.size===part.faces)replaced.add(part.id)
  return replaced
}
export class SiteCuts{
  private readonly retired=new Set<string>()
  private readonly contact=new Map<string,Contact>()
  private readonly chunks=new Map<string,Map<number,Chunk[]>>()
  readonly all:SiteCut[]
  private readonly permanent=new Set<Chunk>()
  constructor(readonly sites:SiteCut[],pages:Page[],readonly renewal?:Renewal,elevation?:Elevations){
    const available=new Map(pages.map(p=>[p[11],p[3]]))
    check(Array.isArray(sites)&&sites.length<=128)
    // Keep signed placement records available to export tools. Public
    // placements describe the resolved campus, including later grading.
    this.sites=sites.slice()
    this.all=sites.slice()
    if(renewal!==undefined){
      const r=renewal,hash=(s:string)=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)
      check(r&&r.schema===1&&hash(r.geometry)&&hash(r.contact)&&hash(r.ledger)&&
        Array.isArray(r.entries)&&r.entries.length>0&&r.entries.length<=4096&&
        Array.isArray(r.render)&&r.render.length>0&&Array.isArray(r.physical)&&r.physical.length>0)
      let previous=0
      const stations=new Map<string,string>()
      for(const e of r.entries){
        check(Number.isSafeInteger(e.row)&&e.row>previous&&/^[a-z][a-z0-9.-]{0,79}$/.test(e.site)&&
          hash(e.stationSha256)&&(!stations.has(e.site)||stations.get(e.site)===e.stationSha256))
        stations.set(e.site,e.stationSha256);previous=e.row
      }
      for(const b of r.render){
        check(b.drop?.length&&Array.isArray(b.lower)&&b.lower.length===0)
        this.permanent.add(b)
      }
      for(const b of r.physical)check(/^surface\.wall-ground\.-?\d+\.-?\d+$/.test(b.id)&&b.drop?.length)
      this.all.push({site:'r78-entries',asset:'wsp.ground',sha256:r.geometry,
        grid:[],physical:r.physical,render:r.render})
    }
    check(this.all.length>0)
    const hosts=new Set<string>()
    for(const s of this.all){
      check(typeof s.site==='string'&&/^[a-z][a-z0-9.-]{0,79}$/.test(s.site)&&!hosts.has(s.site)&&
        /^[a-z][a-z0-9.-]{0,79}$/.test(s.asset)&&/^[a-f0-9]{64}$/.test(s.sha256))
      hosts.add(s.site)
      if(s.saplings!==undefined){
        check(Array.isArray(s.saplings))
        for(const row of s.saplings){
          check(Array.isArray(row)&&row.length===7&&row.every(Number.isSafeInteger))
          const [,y,,w,h,code,wash]=row
          check(Math.abs(y)<=32767&&w>=40&&w<=2400&&h>=50&&h<=4500&&code>=0&&code<=8&&wash>=0&&wash<h)
        }
      }
      if(s.retire!==undefined){
        check(Array.isArray(s.retire)&&s.retire.length<=64)
        for(const id of s.retire){
          check(typeof id==='string'&&/^[a-z0-9.-]{1,128}\.roof$/.test(id)&&!this.retired.has(id))
          this.retired.add(id)
        }
      }
      check(Array.isArray(s.physical)&&Array.isArray(s.render)&&s.render.length>0)
      for(const row of s.physical){
        spans(row)
        const prior=this.contact.get(row.id)
        if(prior){
          check(prior.faces===row.faces)
          const merged={...row,drop:[...prior.drop,...row.drop].sort((a,b)=>a[0]-b[0])}
          spans(merged)
          this.contact.set(row.id,merged)
        }else this.contact.set(row.id,row)
      }
      if(s.fallback!==undefined)check(s.fallback===false)
      for(const row of s.render){
        if(s.fallback===false)this.permanent.add(row)
        spans(row);edits(row.lower,row.faces*3)
        const n=available.get(row.page)
        check(n&&Number.isSafeInteger(row.chunk)&&row.chunk>=0&&row.chunk<n&&
          Number.isSafeInteger(row.fragment)&&row.fragment>=0&&row.fragment+row.faces<=n)
        let parts=this.chunks.get(row.page)
        if(!parts)this.chunks.set(row.page,parts=new Map())
        const prior=parts.get(row.chunk)
        if(prior){
          // Independent sites can share a spatial page. A given triangle
          // must still have a single owner, including its lowered corners.
          const occupied=new Uint8Array(row.faces)
          for(const other of prior){
            check(other.fragment===row.fragment&&other.faces===row.faces)
            for(const [first,n] of other.drop)occupied.fill(1,first,first+n)
            for(const [v] of other.lower)occupied[Math.floor(v/3)]=1
          }
          for(const [first,n] of row.drop)check(!occupied.subarray(first,first+n).includes(1))
          for(const [v] of row.lower)check(!occupied[Math.floor(v/3)])
          prior.push(row)
        }else parts.set(row.chunk,[row])
      }
    }
    if(elevation)for(const site of sites){
      for(const id of replacedEntries(site,elevation))this.retired.add(id)
    }
  }
  // Only retire added supports with a declared component owner. Legacy
  // contacts still require exact source spans. A parcel alone is insufficient.
  supersedes(id?:string){return !!id&&this.retired.has(id)}
  validateModels(d:WorldDef){
    for(const s of this.sites)check(d.models[s.asset]?.sha256===s.sha256&&
      d.entities.some(e=>e.view?.kind==='model'&&e.view.asset===s.asset))
  }
  mount(grid:Int16Array,rows:ContactRow[]){
    const pages=new Map(rows.map(([x,z,k,n])=>['surface.'+k+'.'+x+'.'+z,n]))
    for(const r of this.contact.values())check(pages.get(r.id)===r.faces)
    const seen=new Set<number>()
    for(const s of this.sites){
      edits(s.grid,grid.length)
      for(const [i,before] of s.grid){check(!seen.has(i)&&grid[i]===before);seen.add(i)}
    }
    for(const s of this.sites)for(const [i,,height] of s.grid)grid[i]=height
  }
  // A surveyed replacement of an older roadbed is always tied to that
  // specific road revision. It cannot silently override a later resurvey.
  projected(grid:Int16Array,trees:Float32Array,road?:string){
    const used=new Set(this.sites.flatMap(s=>s.grid.map(([k])=>k)))
    const roots=new Set<number>()
    for(const s of this.sites){
      if(s.survey!==undefined){
        check(s.survey&&road&&s.survey.road===road)
        edits(s.survey.grid,grid.length)
        for(const [k,before,after] of s.survey.grid){
          check(!used.has(k)&&grid[k]===before&&after<before)
          used.add(k)
        }
      }
      if(s.trees!==undefined){
        check(Array.isArray(s.trees)&&s.trees.length<=trees.length/6)
        for(const row of s.trees){
          check(Array.isArray(row)&&row.length===7&&row.every(Number.isSafeInteger))
          const [k,...v]=row
          check(k>=0&&k<trees.length/6&&!roots.has(k))
          for(let j=0;j<3;j++)check(Math.round(trees[k*6+j]*100)===v[j]&&Math.abs(v[j]-v[j+3])<=4000)
          roots.add(k)
        }
      }
      if(s.treeSizes!==undefined){
        const local=new Set(s.trees?.map(([i])=>i))
        check(Array.isArray(s.treeSizes)&&s.treeSizes.length<=local.size)
        for(const row of s.treeSizes){
          check(Array.isArray(row)&&row.length===5&&row.every(Number.isSafeInteger))
          const [i,w,h,width,height]=row
          check(local.delete(i)&&Math.round(trees[i*6+3]*100)===w&&Math.round(trees[i*6+4]*100)===h)
          check(width>0&&height>0&&width<=32767&&height<=32767)
        }
      }
    }
    for(const s of this.sites){
      for(const [k,,y] of s.survey?.grid??[])grid[k]=y
      for(const [i,,,,x,y,z] of s.trees??[])trees.set([x*.01,y*.01,z*.01],i*6)
      for(const [i,,,width,height]of s.treeSizes??[])trees.set([width*.01,height*.01],6*i+3)
    }
  }
  settleRoots(roots:Edit[]){
    if(!roots.length)return
    const moves=new Map(roots.map(row=>[row[0],row]))
    for(let i=0;i<this.sites.length;i++){
      const site=this.sites[i]
      if(!site.trees?.some(([id])=>moves.has(id)))continue
      const trees=site.trees.map((row):RootMove=>{
        const move=moves.get(row[0])
        if(!move)return row
        check(move[1]===row[5])
        const result:RootMove=[...row]
        result[5]=move[2]
        return result
      })
      this.all[i]=this.sites[i]={...site,trees}
    }
  }
  physical(id:string,v:Float32Array){
    const spec=this.contact.get(id)
    if(!spec)return v
    check(v.length===spec.faces*9)
    let cursor=0,n=0
    for(const [i,count] of spec.drop){
      v.copyWithin(n,cursor,i*9);n+=i*9-cursor;cursor=(i+count)*9
    }
    v.copyWithin(n,cursor)
    return v.subarray(0,n+v.length-cursor)
  }
  render(page:string,chunk:number,first:number,v:Int16Array,keepSource=false){
    const specs=this.chunks.get(page)?.get(chunk)
    if(!specs)return false
    for(const spec of specs){
      check(first===spec.fragment&&spec.faces*9===v.length)
      for(const [i,before,after] of spec.lower){
        check(v[3*i+1]===before)
        v[3*i+1]=after
      }
      // An old GLB shell remains visible while loading. Survey withdrawals
      // are unconditional because their replacement is in the base WSP.
      if(keepSource&&!this.permanent.has(spec))continue
      // Collapse in place to preserve all other source addresses.
      for(const [start,count] of spec.drop)for(let j=start*9;j<(start+count)*9;j+=9){
        v.copyWithin(j+3,j,j+3);v.copyWithin(j+6,j,j+3)
      }
    }
    return true
  }
}
