// SPDX-License-Identifier: MIT
import {createHash} from 'node:crypto'
import {mkdirSync,writeFileSync,realpathSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {gunzipSync,gzipSync} from 'node:zlib'
import {SpatialPages} from '../../../src/adapters/mapGeometryPages'
import {compileAtlas,freshRoads,readSpatialAsset} from '../../../src/content/compileAtlas'
import {ContactLayers,maxLayerBytes} from '../../../src/content/contactLayers'
import {qilinFlights} from './qilin'
import {flights} from './flights'
import {r78Flights} from './r78'
import {encode} from './encode'
import {SurfaceData} from '../../../src/content/surface'
import type {Pack,Vec} from '../../../src/content/schema'

const geometry='e74b7c7ef72a54c369af5f9863853078583037fc7ad347261bf22000b94cd5f2'
const contact='ace3d87bafe448da4038c346078cdb255c5dc60791b66d6b9aea1290c7592236'
const path='campus/ascent.bin.gz'
type Face={page:string;chunk:number;sourceFace:number;kind:string;triangle:Vec[]}
type Range=[string,number,number,number,number,string,number]
const ranges:Range[]=[
  ['2f8d169b3efd43a5',15,851,1051,172,'bridge',52],
  ['ab9fd78856e0b851',2,924,979,201,'training',15],
  ['68410c54b7b0d4bc',22,393,631,201,'training',61],
  ['68410c54b7b0d4bc',22,110,111,37,'glass',2]
]
export const authorPack={
  file:'content/packs/campus.ascent.json',
  get data():Pack{
    const url=new URL('../../../content/authoring/ascent/campus.ascent.json',import.meta.url)
    return JSON.parse(readFileSync(url,'utf8'))
  }
}
const area=([a,b,c]:Vec[])=>(b[2]-a[2])*(c[0]-a[0])-(b[0]-a[0])*(c[2]-a[2])
const sha=(data:Buffer)=>createHash('sha256').update(data).digest('hex')
export function buildAscent(root='.'){
  const apron=authorPack.data
  const {meta,surface}=compileAtlas('content/campus/atlas.json',root)
  const building=meta.layers?.find(l=>l.path==='campus/architecture.bin.gz')?.sha256
  if(meta.geometry.sha256!==geometry||meta.contact.sha256!==contact||!meta.layers||!building||!surface.layers?.elevation)
    throw Error('ascent-source-mismatch')
  const pages=new SpatialPages(meta,root),faces:Face[]=[]
  function face(page:string,chunk:number,i:number,kind:string){
    const block=pages.blocks(pages.locate({page,chunk,sourceFace:i}))[chunk]
    const {position,part:[count,x,y,z,step],fragment,ink}=block
    if(i>=count)throw Error('ascent-missing-face')
    const v=position.slice(i*9,i*9+9)
    surface.layers!.elevation!.adjust(page,fragment+i,v)
    const triangle=[0,3,6].map((j):Vec=>[x+step*v[j],y+step*v[j+1],z+step*v[j+2]])
    return {face:{page,chunk,sourceFace:i,kind,triangle},red:ink[i*12]}
  }
  for(const [page,chunk,start,end,red,kind,expected]of ranges){
    const first=faces.length
    for(let i=start;i<=end;i++){
      const r=face(page,chunk,i,kind)
      if(red===r.red&&(kind==='glass'||area(r.face.triangle)>.5))faces.push(r.face)
    }
    if(faces.length-first!==expected)throw Error('ascent-count '+kind+' '+(faces.length-first))
  }
  // The top step terminates at a sill 8 mm higher. Keep its exposed
  // surface only, ending at the panel of glass in the source model.
  const last=face('68410c54b7b0d4bc',22,639,'training').face
  const sill=face('68410c54b7b0d4bc',15,1017,'training').face
  const end=Math.max(...sill.triangle.map(v=>v[0]))
  const glass=faces.find(t=>t.kind==='glass')!.triangle[0][0]
  const p=(x:number,z:number):Vec=>{
    const [a,b,c]=sill.triangle
    const q:Vec=[x,0,z],u=area([q,b,c])/area(sill.triangle),v=area([a,q,c])/area(sill.triangle)
    if(Math.min(u,v,1-u-v)<-1e-6)throw Error('ascent-sill-outside')
    return [x,u*a[1]+v*b[1]+(1-u-v)*c[1],z]
  }
  const lo=Math.min(...last.triangle.map(v=>v[2])),hi=Math.max(...last.triangle.map(v=>v[2]))
  const a=p(end,hi),b=p(end,lo),c=p(glass,lo),d=p(glass,hi)
  faces.push({...sill,triangle:[a,b,c]},{...sill,triangle:[a,c,d]})
  const tile=surface.shape.tile
  // The new HS17 floors meet their own west terraces. Both the original
  // wall boxes and their four interim thresholds belong to retired geometry.
  const extra=flights(face)
  const south=extra&&qilinFlights(face)
  const pack=extra?{...apron,title:'室外楼梯、数信楼、总馆、启林南与教五',entities:[...apron.entities,extra.entity]}:apron
  if(extra&&south)faces.push(...extra.faces,...south.faces)
  const replacement=r78Flights(face,surface.layers?.cuts?.renewal,surface.pages)
  if(replacement)faces.push(...replacement.faces)
  const {rows,parts}=encode('ascent',tile,faces)
  const header=Buffer.from(JSON.stringify({schema:1,name:'ascent',contact,geometry,pages:rows,supports:['ascent-training','ascent-bridge',...(extra?['ascent-library','ascent-college','ascent-qilin','ascent-fifth']:[]),...(replacement?.supports??[])]}))
  const size=Buffer.alloc(4);size.writeUInt32LE(header.length)
  const bytes=gzipSync(Buffer.concat([size,header,...parts]),{level:9})
  const ref={path,bytes:bytes.length,sha256:sha(bytes)}
  // This is an upstream preview. Relief is signed over the original
  // ordered stack and cannot be reused after replacing/reordering ascent.
  const derived=surface.layers.relief?.file.path
  const refs=meta.layers.filter(l=>l.path!==path&&l.path!==derived)
  const atlas={...meta,layers:[...refs,ref]}
  const layers=new ContactLayers(atlas,[...refs.map(r=>gunzipSync(readSpatialAsset(r,root),{maxOutputLength:maxLayerBytes})),gunzipSync(bytes)])
  // SiteFit installs the surveyed lanes and routing costs on first mount.
  // The cached world already owns them. Start this independent assembly
  // from the same signed navigation bytes so every patch applies once.
  const roads=freshRoads(meta,root)
  const data=new SurfaceData(gunzipSync(readSpatialAsset(meta.contact,root),{maxOutputLength:96*1048576}),
    roads,surface.cover,surface.finishes,layers)
  const proof={schema:1,source:meta.source,geometry,contact,building,ref,ranges,rows,flights:extra?.evidence,qilin:south?.evidence,r78:replacement?.evidence}
  return {atlas,data,faces,bytes,proof,pack}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(realpathSync(process.argv[1])).href){
  const [out,root]=process.argv.slice(2)
  if(!out)throw Error('build.ts OUTPUT_DIRECTORY [ARCHIVE_ROOT]')
  const {bytes,proof,pack}=buildAscent(root)
  mkdirSync(out,{recursive:true})
  writeFileSync(join(out,'ascent.bin.gz'),bytes,{flag:'wx'})
  writeFileSync(join(out,'campus.ascent.json'),JSON.stringify(pack,null,2)+'\n',{flag:'wx'})
  writeFileSync(join(out,'ascent-proof.json'),JSON.stringify(proof,null,2)+'\n',{flag:'wx'})
  console.log(JSON.stringify(proof))
}
