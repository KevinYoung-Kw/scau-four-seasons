// SPDX-License-Identifier: MIT
// Read signed source faces, after the same elevation pass as the renderer.
// No unbounded plane, centroid-only extrusion, or modification of scene.wsp.
import {createHash} from 'node:crypto'
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {gzipSync,gunzipSync} from 'node:zlib'
import {SpatialPages} from '../../../src/adapters/mapGeometryPages'
import {compileAtlas,freshRoads,readSpatialAsset} from '../../../src/content/compileAtlas'
import type {Vec} from '../../../src/content/schema'
import {SurfaceData,type ContactRow,type FileRef} from '../../../src/content/surface'
import {ContactLayers,maxLayerBytes} from '../../../src/content/contactLayers'

type Address={page:string;chunk:number;sourceFace:number}
type Surface={site:string;host:string;source:string;y?:number;ink:number[];probes:Vec[];
  ranges:[string,number,number,number,number][]}
type Recipe={source:string;geometry:string;contact:string;surfaces:Surface[]}
type Panel=Address&{kind:string;triangle:Vec[];support?:string}
const digest=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex')
const area=([a,b,c]:Vec[])=>(b[2]-a[2])*(c[0]-a[0])-(b[0]-a[0])*(c[2]-a[2])
export function centre(t:Vec[]):Vec{
  return [0,1,2].map(i=>t.reduce((s,v)=>s+v[i]/3,0)) as Vec
}
export function onPlane(t:Vec[],x:number,z:number){
  const [a,b,c]=t,n=area(t)
  const p:Vec=[x,0,z]
  const u=area([p,b,c])/n,v=area([a,p,c])/n,w=1-u-v
  if(Math.min(u,v,w)>=-1e-7)return u*a[1]+v*b[1]+w*c[1]
}

function encode(items:Panel[],tile:number,recipe:Recipe){
  const groups=new Map<string,{tx:number;tz:number;kind:string;points:Vec[]}>()
  for(const {triangle,kind,support} of items){
    if(support)continue
    const [x,,z]=centre(triangle),tx=Math.floor(x/tile),tz=Math.floor(z/tile)
    const key=kind+'/'+tx+'/'+tz,group=groups.get(key)??{tx,tz,kind,points:[] as Vec[]}
    const cm=triangle.map(v=>v.map(n=>Math.round(n*100)) as Vec)
    if(area(cm)<=0)throw Error('collapsed-terrace-face')
    group.points.push(...cm)
    groups.set(key,group)
  }
  const pages:ContactRow[]=[],chunks:Buffer[]=[]
  for(const {tx,tz,kind,points} of groups.values()){
    const n=points.length/3,buf=Buffer.alloc(n*18)
    let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity
    points.forEach(([x,y,z],i)=>{
      left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,z);bottom=Math.max(bottom,z)
      const local=[x-tx*tile*100,y,z-tz*tile*100]
      for(const [j,v] of local.entries()){
        if(v< -32768||v>32767)throw Error('terrace-range')
        const k=Math.floor(i/3)+2*n*(3*(i%3)+j)
        buf[k]=v&255;buf[k+n]=(v>>8)&255
      }
    })
    pages.push([tx,tz,kind,n,Math.floor(left/100),Math.floor(top/100),Math.ceil(right/100),Math.ceil(bottom/100)])
    chunks.push(buf)
  }
  if(!pages.length)throw Error('no-missing-terrace-faces')
  const header=Buffer.from(JSON.stringify({schema:1,name:'terraces',geometry:recipe.geometry,contact:recipe.contact,
    pages,supports:[...new Set(pages.map(r=>r[2]))]}))
  const size=Buffer.alloc(4);size.writeUInt32LE(header.length)
  return gzipSync(Buffer.concat([size,header,...chunks]),{level:9})
}

const layerPath='campus/terraces.bin.gz'
// Reconstruct either variant without modifying the manifest, the cached
// SurfaceData, or the source pages. Works after the layer has been installed.
export function terraceVariant(root:string,trial?:{bytes:Buffer;proof:{ref:FileRef}}){
  const cached=compileAtlas('content/campus/atlas.json',root)
  const {meta,surface}=cached
  const installed=meta.layers?.find(r=>r.path===layerPath)
  if(!trial&&!installed)return cached
  if(trial&&installed?.sha256===trial.proof.ref.sha256)return cached
  // Removing or replacing the terrace invalidates the derived relief.
  // Keep the live manifest intact and rebuild only the source variant.
  const derived=surface.layers?.relief?.file.path
  const refs=meta.layers?.filter(r=>r.path!==layerPath&&r.path!==derived)??[]
  const data=refs.map(r=>gunzipSync(readSpatialAsset(r,root),{maxOutputLength:maxLayerBytes}))
  if(trial){
    if(digest(trial.bytes)!==trial.proof.ref.sha256)throw Error('terrace-digest')
    refs.push(trial.proof.ref)
    data.push(gunzipSync(trial.bytes,{maxOutputLength:maxLayerBytes}))
  }
  const atlas={...meta,layers:refs}
  const layers=new ContactLayers(atlas,data)
  return {meta:atlas,surface:new SurfaceData(gunzipSync(readSpatialAsset(meta.contact,root),{maxOutputLength:96*1048576}),
    freshRoads(meta,root),surface.cover,surface.finishes,layers)}
}

export function buildTerraces(root='.',stationsOnly=false){
  const url=new URL('../../../content/authoring/terraces/planes.json',import.meta.url)
  const recipe:Recipe=JSON.parse(readFileSync(url,'utf8'))
  const {meta,surface}=terraceVariant(root)
  if(meta.source!==recipe.source||meta.geometry.sha256!==recipe.geometry||meta.contact.sha256!==recipe.contact)
    throw Error('terrace-parent-mismatch')
  const pages=new SpatialPages(meta,root),assigned=new Set<string>()
  const items:Panel[]=[],probes:{site:string;p:Vec;yaw:number}[]=[]
  const includeRing=!stationsOnly&&!!surface.layers?.elevation
  function collect(region:Surface){
    const first=items.length,kind='terraces-'+region.host.slice('campus.plot.'.length)
    for(const range of region.ranges){
      const [page,chunk,begin,end,expected]=range as [string,number,number,number,number]
      const ref=pages.locate({page,chunk,sourceFace:begin}),block=pages.blocks(ref)[chunk]
      const {ink,part:[count,x,y,z,step],fragment}=block
      if(!(ink instanceof Uint8Array)||end>=count)throw Error('terrace-source-range')
      const p=block.position.slice()
      surface.layers?.elevation?.adjust(page,fragment,p)
      surface.layers?.cuts?.render(page,chunk,fragment,p)
      let matched=0
      for(let i=begin;i<=end;i++){
        if(!region.ink.every((v,k)=>ink[i*12+k]===v))continue
        const triangle=[0,3,6].map((j):Vec=>{
          const k=i*9+j
          return [x+step*p[k],y+step*p[k+1],z+step*p[k+2]]
        })
        if(area(triangle)<=.0001||region.y!==undefined&&triangle.some(v=>Math.abs(v[1]-region.y!)>.0002))continue
        const [cx,cy,cz]=centre(triangle)
        // Check the centre and three inset corners. Partial overlaps require
        // review, never add a duplicate coplanar support over a live face.
        const samples=[[cx,cy,cz],...triangle.map(v=>v.map((n,k)=>.75*n+.25*[cx,cy,cz][k]))]
        const owners=samples.map(([x,y,z])=>surface.levels(x,z).find(l=>Math.abs(l.y-y)<.012)?.id)
        if(owners.some(Boolean)&&!owners.every(Boolean))throw Error('partial-support '+page+'/'+chunk+'/'+i)
        const key=page+'/'+chunk+'/'+i
        if(assigned.has(key))throw Error('duplicate-terrace-face')
        assigned.add(key);matched++
        items.push({page,chunk,sourceFace:i,kind,triangle,support:owners[0]})
      }
      if(matched!==expected)throw Error('terrace-source-count '+page+'/'+chunk+' '+matched+'/'+expected)
    }
    const selected=items.slice(first)
    for(const [x,z,yaw] of region.probes){
      const y=selected.map(t=>onPlane(t.triangle,x,z)).find(n=>n!==undefined)
      if(y===undefined)throw Error('terrace-probe-outside-source')
      probes.push({site:region.site,p:[x,y,z],yaw})
    }
    const retained=selected.filter(t=>t.support).length
    return {site:region.site,host:region.host,from:region.source,level:region.y,faces:selected.length,
      retained,added:selected.length-retained,area:selected.reduce((s,t)=>s+area(t.triangle)*.5,0)}
  }
  const groups=recipe.surfaces.filter(r=>includeRing||r.site!=='ring').map(collect)
  const bytes=encode(items,surface.shape.tile,recipe)
  const ref={path:layerPath,bytes:bytes.length,sha256:digest(bytes)}
  const proof={schema:1,source:meta.source,geometry:meta.geometry.sha256,contact:meta.contact.sha256,
    layers:meta.layers?.map(r=>r.sha256)??[],ref,groups,probes,
    added:items.filter(t=>!t.support).length,retained:items.filter(t=>t.support).map(({triangle,...r})=>r)}
  return {bytes,proof,items}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const args=process.argv.slice(2),[out,root]=args.filter(s=>s!=='--stations-only')
  if(!out)throw Error('build.ts OUTPUT_DIRECTORY [ARCHIVE_ROOT] [--stations-only]')
  const {bytes,proof}=buildTerraces(root,args.includes('--stations-only'))
  mkdirSync(out,{recursive:true})
  writeFileSync(join(out,'terraces.bin.gz'),bytes,{flag:'wx'})
  writeFileSync(join(out,'terraces-proof.json'),JSON.stringify(proof,null,2)+'\n',{flag:'wx'})
  console.log(JSON.stringify(proof))
}
