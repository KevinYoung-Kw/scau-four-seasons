// SPDX-License-Identifier: MIT
// Development-only join. Each compressed model is opened at most once per
// scan. The returned tables retain no mesh or binary buffers.
import {readFileSync} from 'node:fs'
import {mapDocuments,type MapDocument} from '../../art/inventory.mjs'
import {join} from 'node:path'
import {gunzipSync} from 'node:zlib'
import {Euler,Matrix4} from 'three'
import {hash} from '../../../src/content/compiler'
import type {Asset,Entity,SourceRef,WorldDef} from '../../../src/content/schema'
import {digest} from '../../../src/authoring/storage'
import {ensure} from '../../../src/authoring/contract'
import arena from '../../../src/adapters/arenaInstances.json'
import {Model,type Occurrence,type Signature} from './glb'

type Draw={node:string;instance?:number;firstFace?:number;faces?:number}
type Source={materials?:(string|null)[];id:string;name:string;role?:string;mesh?:string;collection?:string;site?:string;codes?:string[];
  sha256?:string;status?:string;packet?:string;first?:number;triangles?:number;vertex?:number;room?:string;floors?:number[];draw?:Draw}
type Part=Omit<Source,'draw'|'materials'>&{materials?:number[]}&{source?:string;start?:number;draw?:Draw[]}
export type AssetEntry={id:string;owner:SourceRef;model:Asset;hosts:string[];pages:Record<string,string>;generator?:string;copyright?:string;declaredOrigin?:{prototype:string;verified:false}}
export type Instance={id:string;prototype:string;asset:string;host:string;node:string;nodeIndex:number;mesh:number;
  ordinal?:number;matrix:number[];sources:Source[];renderGroup?:string;attachment?:string}
export type Prototype={id:string;scope:string;signature:Signature;uses:Instance[]}
export type Catalog={assets:Map<string,AssetEntry>;prototypes:Map<string,Prototype>;instances:Map<string,Instance>}
export function sourceModel(root:string,a:Asset){
  ensure(/^models\/[a-zA-Z0-9_-]+\.glb\.gz$/.test(a.path),'library-path')
  const bytes=readFileSync(join(root,'public',a.path))
  ensure(bytes.length===a.bytes&&hash(bytes)===a.sha256,'stale-library-model',{asset:a.path})
  const raw=gunzipSync(bytes,{maxOutputLength:256*1024*1024})
  ensure(raw.length===a.rawBytes,'stale-library-size')
  return new Model(raw)
}

// Resolve provenance once per collection, independently of the mesh parser.
// The lighter art directory also uses this table, including stale bindings.
export function sourcePages(root:string,documents=mapDocuments(root),withSurveys=false){
  const rows=new Map<string,MapDocument[]>()
  for(const row of documents){
    if(!row.asset||(!withSurveys&&row.role!=='drawing'))continue
    const bucket=rows.get(row.asset)??[]
    bucket.push(row)
    rows.set(row.asset,bucket)
  }
  return rows
}

export function addresses(root:string,asset:string,sha:string,revisions:Record<string,string>,pages:ReturnType<typeof sourcePages>){
  const byId=new Map<string,Source>(),byDraw=new Map<string,Source[]>()
  for(const {name,site} of pages.get(asset)??[]){
    const id=site.id
    if(site.glbSHA256&&site.glbSHA256!==sha)continue
    const zip=readFileSync(join(root,'content/authoring',name,id+'.json.gz'))
    ensure(site.bytes===zip.length&&hash(zip)===site.digest,'stale-library-source',{id})
    const data:{schema:number;id:string;objects:Part[];materials:(string|null)[];glbSHA256?:string}=JSON.parse(gunzipSync(zip,{maxOutputLength:16777216}).toString())
    ensure(data.schema===1&&data.id===id&&data.glbSHA256===site.glbSHA256,'library-page')
    revisions[id]=digest(site)
    for(const o of data.objects){
      const source:Source={id:o.id,name:o.name,role:o.role,mesh:o.mesh,collection:o.collection??site.collection,
        materials:o.materials?.map(i=>data.materials[i]),site:id,codes:site.codes,sha256:o.sha256??site.sha256,status:site.status,packet:o.source??id,first:o.start,
        triangles:o.triangles,room:o.room,floors:o.floors}
      byId.set(o.id,source)
      if(name!=='districts'&&name!=='huashan'&&!asset.startsWith('ts13'))continue
      for(const d of o.draw??[]){
        const key=d.node+'#'+(d.instance??'')
        const list=byDraw.get(key)??[]
        list.push({...source,draw:d})
        byDraw.set(key,list)
      }
    }
  }
  if(asset==='arena'&&sha===arena.modelSha256)revisions.arena=digest(arena)
  return (o:Occurrence):Source[]=>{
    const draw=byDraw.get(o.node+'#'+(o.ordinal??''))
    if(draw)return draw
    const key=o.extras?.sourceIds?.[o.ordinal??0]??o.extras?.wsId
    if(key)return [byId.get(key)??{id:key,name:key}]
    if(asset==='arena'&&sha===arena.modelSha256){
      const template=arena.nodes[o.node as keyof typeof arena.nodes]
      if(template&&o.ordinal!==undefined){
        const ordinal=o.ordinal
        const run=template.runs.find(([a,b])=>ordinal>=Number(a)&&ordinal<Number(b))
        ensure(run,'library-arena-instance')
        const [first,,collection,object,start]=run
        const vertex=start===null?undefined:Number(start)+ordinal-Number(first)
        const role=o.node.startsWith('instance-seat.')?'seat':o.node.startsWith('instance-bench.')?'bench':undefined
        const id='arena.'+digest({collection,object,vertex,template:o.node})
        return [{id,name:String(object),role,site:'arena',codes:['NQ-017'],mesh:template.object,
          sha256:arena.blendSha256,collection:String(collection),vertex,packet:arena.blend}]
      }
      if(['north-left','north-right'].includes(o.node))
        return [{id:'arena.'+o.node,name:o.node,site:'arena',codes:['NQ-017'],collection:'WS North / trial',sha256:arena.blendSha256,packet:arena.blend}]
    }
    return []
  }
}

function placement(e:Entity){
  const rotation=e.body?.rotation
  return new Matrix4().makeRotationFromEuler(rotation?new Euler(...rotation):new Euler(0,e.yaw??0,0)).setPosition(...e.p)
}

export function catalog(d:WorldDef,root:string,asset?:string):Catalog{
  const result:Catalog={assets:new Map(),prototypes:new Map(),instances:new Map()}
  const groups=new Map<string,Entity[]>(),bindings=new Map<string,string>()
  for(const e of d.entities){
    const v=e.view
    if(!v?.asset||asset&&v.asset!==asset)continue
    if(v.kind==='node'){bindings.set(v.asset+'#'+v.node,e.id);continue}
    // Vehicles, avatars and runtime-fitted poses are not static placement evidence.
    if(v.kind!=='model')continue
    const list=groups.get(v.asset)??[]
    list.push(e)
    groups.set(v.asset,list)
  }
  const registry=sourcePages(root)
  for(const [key,hosts]of groups){
    const a=d.models[key],owner=d.index['asset.'+key]
    ensure(a&&owner,'library-unowned-model')
    const revisions:Record<string,string>={}
    const file=sourceModel(root,a),lookup=addresses(root,key,a.sha256,revisions,registry),rows=file.occurrences()
    ensure(rows.length===a.instances,'library-scene-count',{key})
    const info:AssetEntry={id:key,owner,model:a,hosts:hosts.map(e=>e.id),pages:revisions,
      generator:file.g.asset.generator,copyright:file.g.asset.copyright}
    const origin=file.g.extras?.wushan?.prototype
    if(typeof origin==='string'&&/^proto\.[0-9a-f]{64}$/.test(origin))info.declaredOrigin={prototype:origin,verified:false}
    result.assets.set(key,info)
    const signatures=new Map<number,Signature>(),keys=new Map<string,string>()
    const objectNames=new Set<string>(),duplicates=new Set<string>()
    for(const n of file.g.nodes){
      if(n.name&&objectNames.has(n.name))duplicates.add(n.name)
      if(n.name)objectNames.add(n.name)
    }
    for(const row of rows){
      let signature=signatures.get(row.mesh)
      if(!signature){
        signature=file.isolate(row.mesh).signature
        signatures.set(row.mesh,signature)
      }
      const sources=lookup(row)
      const authority=sources[0]?.sha256
      // A content match does not by itself transfer provenance. Only published
      // siblings of one origin may share the same prototype key.
      const scope=authority&&sources.every(s=>s.sha256===authority&&s.status===sources[0].status)
        ?'source.'+authority+'.'+(sources[0].status??'original'):'pack.'+owner.pack+'.'+a.path
      const {geometry,material,uv}=signature
      // Preserve the Blender slot assignment as a guard when an offline
      // appearance has been baked down to a small runtime material palette.
      const authored=sources.some(s=>s.materials?.length)?sources.map(s=>s.materials):undefined
      const lookupKey=JSON.stringify([row.mesh,scope,authored])
      let prototype=keys.get(lookupKey)
      if(!prototype){
        prototype='proto.'+digest({schema:1,scope,geometry,material,uv,authored})
        keys.set(lookupKey,prototype)
      }
      let group=result.prototypes.get(prototype)
      if(!group){
        group={id:prototype,scope,signature,uses:[]}
        result.prototypes.set(prototype,group)
      }
      const {node,nodeIndex,mesh,ordinal}=row
      for(const host of hosts){
        // A single authored fixture can feed separate lamp and body
        // primitives. Only an unsplit occurrence owns the source id alone.
        const part=sources[0]
        const split=part?.draw?.faces!==undefined&&part.triangles!==undefined&&part.draw.faces<part.triangles
        const address=sources.length===1&&!split?{source:part.id}:{node,ordinal,index:duplicates.has(node)?nodeIndex:undefined}
        const id='instance.'+digest({asset:key,host:host.id,address})
        ensure(!result.instances.has(id),'duplicate-library-instance',{id,node})
        const matrix=placement(host).multiply(new Matrix4().fromArray(row.matrix)).toArray()
        const instance:Instance={id,prototype,asset:key,host:host.id,node,nodeIndex,mesh,ordinal,matrix,sources,
          renderGroup:row.extras?.siteZone,attachment:bindings.get(key+'#'+node)}
        result.instances.set(id,instance)
        group.uses.push(instance)
      }
    }
  }
  return result
}
