// SPDX-License-Identifier: MIT
// Optional, separately signed physical geometry. The parent terrain and its
// checkpoint identity are unchanged, and a layer never reuses a base page ID.
import type {AdditiveRegion,RegionSource} from './modelRegions'
import {Openings,type OpeningSpec} from './openings'
import type {DeckProfile} from './roads'
import type {RoadEdges} from './roadEdges'
import {roadContacts,type RoadArcade} from './roadArcade'
import {Relief,walkDeck,vergeKind,type ReliefSpec} from './relief'
import {Roadbed,type RoadbedSpec} from './roadbed'
import {SiteFit,paintBytes,type SiteFitSpec} from './siteFit'
import {SiteCuts,type SiteCut,type Renewal} from './siteCuts'
import {Elevations,type ElevationSpec} from './elevation'
import {Finishes,type FinishHeader} from './finishes'
import {surfaces,type Surface} from './materials'
import {unpack,type Atlas,type FileRef,type ContactPage,type ContactRow} from './surface'

type Sources=Pick<Atlas,'contact'|'geometry'|'textures'|'cover'|'navigation'|'finishes'|'layers'>&Partial<Pick<Atlas,'pages'>>
type Header={schema:1;name:string;geometry:string;contact:string;supports:string[];pages:ContactRow[]
  viaduct?:DeckProfile;relief?:ReliefSpec;fit?:SiteFitSpec;elevation?:ElevationSpec;placements?:SiteCut[];renewal?:Renewal;parentLayer?:string;roadbed?:RoadbedSpec
  openings?:OpeningSpec;models?:Record<string,string>;regions?:Record<string,AdditiveRegion['bounds']>
  // Uniform materials by page kind, or a trailing signed Finishes volume.
  materials?:Record<string,Surface>;finishBytes?:number}
type Section={ref:FileRef;header:Header;bytes:Uint8Array}
const MiB=1048576
export const maxLayerBytes=32*MiB
// Give independent districts manifest slots without raising the 48 MiB
// combined decoded budget or the per-file limit.
export const maxLayers=32

export function layerFiles(atlas:Sources){
  if(atlas.layers===undefined)return []
  if(!Array.isArray(atlas.layers)||atlas.layers.length>maxLayers)throw Error('Bad contact layer manifest')
  const paths=new Set([atlas.contact,atlas.geometry,atlas.cover,atlas.finishes,atlas.navigation,...atlas.textures]
    .map(r=>r?.path))
  for(const r of atlas.layers){
    if(!r||!/^campus\/[a-z0-9][a-z0-9._-]*\.gz$/.test(r.path)||paths.has(r.path)||
      !/^[a-f0-9]{64}$/.test(r.sha256)||!Number.isSafeInteger(r.bytes)||r.bytes<1||r.bytes>8*MiB)
      throw Error('Invalid or duplicate contact layer file')
    paths.add(r.path)
  }
  return atlas.layers
}

function check(section:Section,sources:Sources){
  const {header:h,bytes}=section
  if(h.schema!==1||h.geometry!==sources.geometry.sha256||h.contact!==sources.contact.sha256)
    throw Error('Stale contact layer '+section.ref.path)
  if(typeof h.name!=='string'||!/^[a-z][a-z0-9]{0,31}$/.test(h.name)||
    ['ground','trunk','cover'].includes(h.name)||!Array.isArray(h.pages)||(!h.pages.length&&!h.placements&&!h.roadbed&&!h.fit&&!h.relief)||h.pages.length>40000||
    !Array.isArray(h.supports)||h.supports.length>h.pages.length)
    throw Error('Bad contact layer index')
  if(h.models!==undefined&&(!h.models||typeof h.models!=='object'||Array.isArray(h.models)||
    Object.keys(h.models).length>128||Object.entries(h.models).some(([key,digest])=>
      !/^[a-z0-9_][a-z0-9_.-]{0,119}$/.test(key)||typeof digest!=='string'||!/^[a-f0-9]{64}$/.test(digest))))
    throw Error('Invalid contact model binding')
  let count=0
  const kinds=new Set<string>()
  for(const row of h.pages){
    if(!Array.isArray(row)||row.length!==8)throw Error('Bad contact layer page')
    const [tx,tz,kind,n,x0,z0,x1,z1]=row
    if(typeof kind!=='string'||!/^[a-z0-9_-]{1,96}$/.test(kind)||
      kind!==h.name&&!kind.startsWith(h.name+'-')||
      ![tx,tz,n,x0,z0,x1,z1].every(Number.isSafeInteger)||Math.max(Math.abs(tx),Math.abs(tz))>32766||
      n<1||n>1e6||x0>x1||z0>z1||Math.max(x1-x0,z1-z0)>656)
      throw Error('Bad contact layer page')
    kinds.add(kind)
    count+=n
  }
  if(h.elevation?.owners?.some(([kind])=>!kinds.has(kind)))throw Error('Unknown structural contact group')
  if(h.materials!==undefined&&(!h.materials||typeof h.materials!=='object'||Array.isArray(h.materials)||
     Object.entries(h.materials).some(([kind,m])=>!kinds.has(kind)||!surfaces.includes(m))))
    throw Error('Invalid layer material')
  if(h.finishBytes!==undefined&&(h.elevation||!Number.isSafeInteger(h.finishBytes)||h.finishBytes<=4))
    throw Error('Invalid layer finish length')
  const texels=h.fit?paintBytes(h.fit):0
  if((h.elevation?count*18>bytes.length:count*18+(h.finishBytes??0)+texels+(h.relief?.bytes??0)!==bytes.length)||new Set(h.supports).size!==h.supports.length||h.supports.some(k=>!kinds.has(k)))
    throw Error('Incomplete contact layer '+h.name)
  return count*18
}

export class ContactLayers{
  private readonly sections:Section[]=[]
  private readonly additions:AdditiveRegion[]=[]
  /** New landmarks may have no old WSP faces to retire. Their bounds and
   * asset digests belong to the same signed layer as their collision. */
  get regionSites():RegionSource[]{
    const sites=this.cuts?.sites??[]
    const declared=new Set(this.additions.map(r=>r.asset))
    return [...sites.filter(s=>!declared.has(s.asset)),...this.additions]
  }
  private readonly origins=new Map<string,Section>()
  private readonly finishes=new Map<string,Finishes|Surface>()
  readonly viaduct?:DeckProfile
  readonly elevation?:Elevations
  readonly cuts?:SiteCuts
  readonly relief?:Relief
  readonly fit?:SiteFit
  readonly roadbed?:Roadbed
  private readonly edges?:RoadEdges
  private readonly arcade?:RoadArcade
  readonly openings?:Openings
  constructor(sources:Sources,data:Uint8Array[]){
    const refs=layerFiles(sources)
    if(refs.length!==data.length||data.reduce((n,b)=>n+b.byteLength,0)>48*MiB)
      throw Error('Contact layer count or budget mismatch')
    const names=new Set<string>(),placements:SiteCut[]=[]
    let renewal:Renewal|undefined
    for(let i=0;i<data.length;i++){
      if(data[i].length>maxLayerBytes)throw Error('Contact layer over budget')
      const {header,data:bytes}=unpack<Header>(data[i])
      const section={ref:refs[i],header,bytes}
      const at=check(section,sources)
      if(header.viaduct!==undefined){
        if(!header.viaduct||this.viaduct||!header.placements?.length||!header.supports.length||!sources.navigation)
          throw Error('Bridge routing needs one supported replacement')
        this.viaduct=header.viaduct
      }
      if(header.name==='relief'||header.relief!==undefined){
        if(!header.relief||header.viaduct||this.relief||header.name!=='relief'||header.placements||header.roadbed||
           header.fit||header.elevation||header.regions||header.openings||header.renewal||header.finishBytes||
           header.pages.some(row=>(row[2]!==walkDeck&&!vergeKind(row[2]))||!header.supports.includes(row[2])))
          throw Error('Invalid relief layer')
        if(i!==refs.length-1)throw Error('Relief must be the final layer')
        const parents=[sources.cover,sources.finishes,...refs.slice(0,i)]
          .filter((v):v is FileRef=>!!v)
        if(header.relief.terraces!==undefined&&header.relief.terraces?.geometry!==header.geometry)
          throw Error('Unbound court geometry')
        this.relief=new Relief(header.relief,section.ref,bytes.subarray(at),sources.navigation?.sha256,parents)
        for(const part of header.relief.graded??[])if(header.models?.[part.asset]!==part.sha256)
          throw Error('Unbound relief model')
        for(const post of header.relief.posts??[]){
          const source=this.origins.get(post.page)
          if(!source||source.header.name!=='hsreal'||source.header.models?.[post.asset]!==post.sha256||
             header.models?.[post.asset]!==post.sha256)throw Error('Unbound post model')
        }
        this.relief.checkSpan(sources.pages,header.pages)
      }
      if(header.fit!==undefined){
        if(header.name!=='sitefit'||this.fit||!sources.pages||!this.roadbed||header.placements||header.roadbed||
           header.elevation||header.regions||header.openings||header.renewal)throw Error('Invalid site assembly')
        if(header.finishBytes!==undefined)throw Error('Unexpected site finish data')
        this.fit=new SiteFit(header.fit,sources.pages,this.roadbed.file?.sha256,section.ref,bytes.subarray(at))
      }
      if(header.regions!==undefined){
        if(!header.regions||typeof header.regions!=='object'||Array.isArray(header.regions)||
           !header.models||!header.pages.length)throw Error('Missing additive model source')
        for(const [asset,bounds] of Object.entries(header.regions)){
          if(!Object.hasOwn(header.models,asset)||this.additions.some(r=>r.asset===asset)||this.additions.length>=128||
            !Array.isArray(bounds)||bounds.length!==4||bounds.some(n=>!Number.isFinite(n)||Math.abs(n)>1e5)||
            bounds[0]>=bounds[2]||bounds[1]>=bounds[3])throw Error('Invalid new landmark '+asset)
          const placement=Array.isArray(header.placements)?header.placements.find(s=>s?.asset===asset):undefined
          if(placement&&placement.sha256!==header.models[asset])throw Error('Mismatched model source '+asset)
          this.additions.push({site:placement?.site??header.name+'.'+asset,asset,bounds,
            sha256:header.models[asset],render:placement?.render??[],
            ...placement?.fallback===false?{fallback:false}:{}})
        }
      }
      if(header.openings!==undefined){
        if(!header.openings||this.openings||header.placements||header.roadbed||header.elevation)
          throw Error('Invalid opening layer')
        this.openings=new Openings(header.openings,section.ref)
      }
      if(header.name==='roadbed'&&!header.roadbed)throw Error('Missing roadbed source')
      if(header.roadbed){
        if(this.roadbed||header.name!=='roadbed'||header.placements||header.elevation)throw Error('Invalid roadbed layer')
        const road=roadContacts(header.roadbed,header.pages,sources.pages,header.supports,bytes)
        this.edges=road.edges;this.arcade=road.arcade
        this.roadbed=new Roadbed(header.roadbed,sources.navigation?.sha256,section.ref,sources.pages)
      }
      if(header.renewal!==undefined){
        const r=header.renewal
        if(!r||renewal||!sources.pages||!header.elevation||header.name!=='architecture'||
          r.geometry!==header.geometry||r.contact!==header.contact)
          throw Error('Stale entrance renewal layer')
        renewal=r
      }
      if(header.placements){
        if(!sources.pages||!Array.isArray(header.placements)||!header.placements.length||
          placements.length+header.placements.length>128||header.elevation||
          (header.pages.length&&!header.parentLayer))throw Error('Invalid placement layer')
        placements.push(...header.placements)
      }
      if(header.elevation){
        if(!Array.isArray(header.elevation.parts)||header.elevation.parts.reduce((n,p)=>n+p[5],0)!==at/18)
          throw Error('Structural contact count mismatch')
        if(this.elevation||!sources.pages)throw Error('Conflicting or missing elevation source')
        this.elevation=new Elevations(header.elevation,sources.pages,bytes.subarray(at))
      }
      if(names.has(header.name))throw Error('Duplicate contact layer name')
      // A chart follows the last triangle in this signed section. Bind
      // wildcard hosts to actual page IDs once, never to an XZ region.
      const tail=header.finishBytes?bytes.subarray(at):undefined
      const chart=tail&&new Finishes(tail,header)
      const hosts=tail&&new Set(unpack<FinishHeader>(tail).header.charts.flatMap(c=>c.hosts))
      const bound=new Set<string>()
      for(const [tx,tz,kind] of header.pages){
        const key='surface.'+kind+'.'+tx+'.'+tz
        if(this.origins.has(key))throw Error('Duplicate contact page '+key)
        this.origins.set(key,section)
        const fixed=header.materials&&Object.hasOwn(header.materials,kind)?header.materials[kind]:undefined
        if(fixed)this.finishes.set(key,fixed)
        if(chart&&hosts){
          const pattern='surface.'+kind+'.*'
          const match=hosts.has(key)?key:hosts.has(pattern)?pattern:undefined
          if(!match)continue
          if(fixed)throw Error('Conflicting layer finishes '+key)
          bound.add(match)
          this.finishes.set(key,chart)
        }
      }
      if(hosts&&bound.size!==hosts.size)throw Error('Unknown layer finish host')
      names.add(header.name);this.sections.push(section)
    }
    if(placements.length||renewal){
      // SiteCuts rejects duplicate site, physical page and render-block owners
      // across packages. Resolve prerequisites only after reading all sections.
      this.cuts=new SiteCuts(placements,sources.pages!,renewal,this.elevation)
      for(const {header:{placements:sites,parentLayer}}of this.sections){
        if(parentLayer!==undefined&&(!sites||typeof parentLayer!=='string'||
          !this.sections.some(s=>s.header.elevation&&s.ref.sha256===parentLayer)))
          throw Error('Missing signed structural layer for placement')
        for(const site of sites??[])for(const row of site.physical){
          const prior=this.origins.get(row.id)
          if(prior&&prior.ref.sha256!==parentLayer)throw Error('Unsigned placement contact '+row.id)
        }
      }
    }
    for(const r of this.additions){
      const cut=placements.filter(s=>s.asset===r.asset)
      if(cut.length>1||cut.length&&cut[0].render!==r.render)throw Error('Ambiguous landmark placement '+r.asset)
    }
    if(this.roadbed&&this.cuts){
      this.arcade?.verifyCuts(this.cuts.all)
      const used=new Set(this.cuts.all.flatMap(s=>s.render.map(b=>b.page+'/'+b.chunk)))
      for(const b of this.roadbed.spec.render??[])if(used.has(b.page+'/'+b.chunk))
        throw Error('Conflicting roadbed render block '+b.page+'/'+b.chunk)
    }
  }
  /** Streamed physics and read-only inspection use the same lookup.
   * A different floor at the same XZ keeps its own finish. */
  withFinishes(base?:Pick<Finishes,'at'>):Pick<Finishes,'at'>|undefined{
    if(!this.finishes.size)return base
    return {at:(id,x,z)=>{
      const finish=this.finishes.get(id)
      return typeof finish==='string'?finish:finish?.at(id,x,z)??base?.at(id,x,z)
    }}
  }
  /** Compare already inspected GLB archives. A signed scene alone cannot
   * vouch for separate meshes, even when they share its coordinate frame. */
  verifyModels(models:Record<string,{sha256:string}>){
    for(const {header} of this.sections)for(const [key,hash] of Object.entries(header.models??{})){
      if(!Object.hasOwn(models,key)||models[key].sha256!==hash)
        throw Error('Stale contact model '+header.name+' / '+key)
    }
  }
  mountPlacements(grid:Int16Array,base:ContactRow[]){
    if(!this.cuts)return
    const structural=this.sections.find(s=>s.header.elevation)?.header.pages
    this.cuts.mount(grid,structural?base.concat(structural):base)
  }
  mount(tile:number,base:ContactRow[],attach:(row:ContactRow,page:ContactPage)=>void){
    if(this.elevation&&this.elevation.contact.last>base.reduce((sum,row)=>sum+row[3],0))
      throw Error('Invalid elevation contact range')
    this.edges?.validate(tile)
    this.arcade?.validate(tile)
    this.openings?.mount(base,this.cuts)
    const reserved=new Set(base.map(row=>row[2]))
    let references=0
    for(const section of this.sections){
      const {header}=section,supports=new Set(header.supports)
      let offset=0
      for(const row of header.pages){
        const [tx,tz,kind,length,x0,z0,x1,z1]=row
        const x=tx*tile,z=tz*tile,key='surface.'+kind+'.'+tx+'.'+tz
        references+=(1+Math.floor(x1/tile)-Math.floor(x0/tile))*(1+Math.floor(z1/tile)-Math.floor(z0/tile))
        if(reserved.has(kind))throw Error('Duplicate contact page '+key)
        if(references>400000||Math.max(Math.abs(x0-x),Math.abs(x1-x),Math.abs(z0-z),Math.abs(z1-z))>328)
          throw Error('Invalid contact layer extent')
        if(!this.cuts?.supersedes(this.elevation?.owner(kind)?.id))
          attach(row,{x,z,key,kind,offset,length,layer:header.name,support:supports.has(kind)})
        offset+=18*length
      }
    }
  }
  note(host:string){return this.elevation?.note(host)}
  components(host?:string){
    const parts=this.elevation?.components(host)??[]
    return this.cuts?parts.filter(c=>!this.cuts!.supersedes(c.id)):parts
  }
  component(id:string,face?:number){return this.elevation?.component(id,face)}
  data(key:string){return this.origins.get(key)?.bytes}
  /** Compact, serialisable evidence. Never expose the backing byte views. */
  source(id:string){
    const s=this.origins.get(id)
    if(!s)return
    const {name,geometry,contact}=s.header
    const apron=s.header.fit?.aprons?.find(a=>id.startsWith('surface.sitefit-'+a.id+'-'))
    return {id,name,...(apron?{apron}:{}),path:s.ref.path,sha256:s.ref.sha256,geometry,contact,component:this.elevation?.owner(id.split('.')[1]),edge:this.edges?.source(id),arcade:this.arcade?.source(id)}
  }
}
