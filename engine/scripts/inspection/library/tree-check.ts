// SPDX-License-Identifier: MIT
// Offline review of the installed GLBs or a contributor's static export.
// It never changes a model. A narrow vertical stem plus a volumetric group
// of faceted leaves is evidence for review, not authority to delete a mesh.
import {existsSync,readFileSync,readdirSync,statSync,writeFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {basename,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {Matrix4,Vector3} from 'three'
import {hash} from '../../../src/content/compiler'
import {Model,type Occurrence} from './glb'
import {addresses,sourcePages} from './catalog'
import profiles from '../../../src/view/botany/treeProfiles.json'

type Point=[number,number,number]
type Stem={base:Point;radius:number;height:number;node:string;face:number}
type Leaf={p:Point;area:number;node:string;face:number;normal:Point}
type Column={points:Map<string,Point>;faces:Map<Point,number>;node:string;height:number}
const mm=(n:number)=>Math.round(n*1000)
const round=(n:number)=>mm(n)/1000
const add=(p:Point)=>p.map(round) as Point
const labelled=/(?:树[冠干枝叶]|乔木|行道树|榕树|木棉树|(?:^|[ _.-])(?:tree[s]?|trunk|leaves|foliage|canopy|crown)(?:$|[ _.-]))/i

function reader(m:Model,index:number){
  const a=m.g.accessors[index],b=m.payload(index)
  const stride=({SCALAR:1,VEC2:2,VEC3:3,VEC4:4} as Record<string,number>)[a.type]
  if(!stride)throw Error('tree-accessor-shape')
  const raw=(()=>{
    switch(a.componentType){
      case 5120:return (n:number)=>b.readInt8(n)
      case 5121:return (n:number)=>b.readUInt8(n)
      case 5122:return (n:number)=>b.readInt16LE(2*n)
      case 5123:return (n:number)=>b.readUInt16LE(2*n)
      case 5125:return (n:number)=>b.readUInt32LE(4*n)
      case 5126:return (n:number)=>b.readFloatLE(4*n)
      default:throw Error('tree-accessor-format')
    }
  })()
  const scale=a.normalized?({5120:127,5121:255,5122:32767,5123:65535} as Record<number,number>)[a.componentType]:1
  if(!scale)throw Error('tree-accessor-normalization')
  return (i:number,n=0)=>{
    if(i<0||i>=a.count||n>=stride)throw Error('tree-accessor-bounds')
    const value=raw(i*stride+n)/scale
    if(!Number.isFinite(value))throw Error('tree-accessor-value')
    return a.normalized?Math.max(-1,value):value
  }
}

// Work in the transformed metres of the exported scene. Verify a ring rather
// than assuming every vertical green sign, wall or glass canopy is a tree.
function trunks(rows:Map<string,Column>){
  const found:Stem[]=[]
  for(const col of rows.values()){
    if(col.points.size<5)continue
    const points=[...col.points.values()]
    const cells=new Map<string,Point[]>()
    for(const p of points){
      const key=Math.floor(p[0]/1.1)+'/'+Math.floor(p[2]/1.1)
      if(!cells.has(key))cells.set(key,[])
      cells.get(key)!.push(p)
    }
    const used=new Set<Point>()
    for(const a of points){
      if(used.has(a))continue
      const ring:Point[]=[]
      for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
        const group=cells.get((Math.floor(a[0]/1.1)+i)+'/'+(Math.floor(a[2]/1.1)+j))
        if(group)for(const p of group){
          if((p[0]-a[0])**2+(p[2]-a[2])**2<=1.08**2)ring.push(p)
        }
      }
      if(ring.length<5)continue
      const x=ring.reduce((n,p)=>n+p[0],0)/ring.length,z=ring.reduce((n,p)=>n+p[2],0)/ring.length
      const d=ring.map(p=>Math.hypot(p[0]-x,p[2]-z))
      const r=d.reduce((n,k)=>n+k,0)/d.length
      if(r<.046||r>.54||d.some(v=>Math.abs(v-r)>.16*r+.004))continue
      for(const p of ring)used.add(p)
      found.push({base:[x,a[1],z],radius:r,height:col.height,node:col.node,face:col.faces.get(a)!})
    }
  }
  return found.sort((a,b)=>a.base[1]-b.base[1])
}

export function matchCrowns(stems:Stem[],leaves:Leaf[]){
  const marks:{node:string;face:number;base:Point;radius:number;stem:number;leafNode:string;leafFace:number;facets:number;area:number;height:number;directions:number;upper:number;lower:number;slopes:number}[]=[]
  for(const t of stems){
    const [x,y,z]=t.base
    const near=leaves.filter(({p:[a,b,c]})=>b-y>=1.7&&b-y<=12&&Math.hypot(a-x,c-z)<3.9)
    const area=near.reduce((n,q)=>n+q.area,0)
    if(near.length<8||area<2.2)continue
    let top=0,low=Infinity,minX=Infinity,minZ=Infinity,maxX=-Infinity,maxZ=-Infinity
    const octants=new Set<number>()
    for(const {p:[a,b,c]} of near){
      top=Math.max(top,b-y);low=Math.min(low,b-y)
      minX=Math.min(minX,a);maxX=Math.max(maxX,a);minZ=Math.min(minZ,c);maxZ=Math.max(maxZ,c)
      octants.add(Math.floor((Math.atan2(c-z,a-x)+Math.PI)*4/Math.PI)%8)
    }
    if(octants.size<5||top<2.25||top-low<.57||Math.min(maxX-minX,maxZ-minZ)<1.13)continue
    if(marks.some(r=>Math.hypot(r.base[0]-x,r.base[2]-z)<.16&&Math.abs(r.base[1]-y)<4))continue
    // Green screen walls, window frames and green-tiled gables also have
    // columns. A crown wraps in 3D with independently sloped undersides.
    let upper=0,lower=0
    const directions=new Set<number>(),slopes=new Map<number,number>()
    for(const {normal:[nx,ny,nz],area} of near){
      if(Math.abs(ny)<.13)continue
      const band=Math.floor(Math.abs(ny)*8)
      slopes.set(band,(slopes.get(band)??0)+area)
      if(ny>0)upper+=area
      else lower+=area
      directions.add(Math.floor((Math.atan2(nz,nx)+Math.PI)*8/Math.PI)%16+(ny>0?16:0))
    }
    const varied=[...slopes.values()].filter(s=>s>area*.025).length
    // A flat lawn, an upright window, and a single-sided roof plane do
    // not enclose a three-dimensional crown above a trunk.
    if(Math.min(upper,lower)<.12*area||directions.size<8)continue
    const first=near.reduce((a,b)=>b.area>a.area?b:a)
    marks.push({node:t.node,face:t.face,base:add(t.base),radius:round(t.radius),stem:round(t.height),
      leafNode:first.node,leafFace:first.face,facets:near.length,area:round(area),height:round(top),directions:directions.size,slopes:varied,upper:round(upper/area),lower:round(lower/area)})
  }
  return marks
}

export function inspectTrees(m:Model){
  const named=new Set<string>(),columns=new Map<string,Column>(),leaves:Leaf[]=[]
  const point=[new Vector3(),new Vector3(),new Vector3()]
  const side=new Vector3(),along=new Vector3()
  let faces=0,textured=0
  const instances=m.occurrences()
  for(const entry of instances){
    const matrix=new Matrix4().fromArray(entry.matrix)
    const name=entry.node
    if(labelled.test(name))named.add(name)
    for(const part of m.g.meshes[entry.mesh].primitives){
      if((part.mode??4)!==4)throw Error('tree-triangles-required')
      const mat=part.material===undefined?undefined:m.g.materials?.[part.material]
      const paint=mat?.pbrMetallicRoughness as {baseColorTexture?:unknown;baseColorFactor?:number[]}|undefined
      const base=paint?.baseColorFactor??[1,1,1,1]
      const pos=part.attributes.POSITION,colour=part.attributes.COLOR_0
      const count=m.g.accessors[part.indices??pos].count
      if(count%3)throw Error('tree-face-count')
      faces+=count/3
      if(paint?.baseColorTexture){textured+=count/3;continue}
      const position=reader(m,pos)
      const shade=colour===undefined?undefined:reader(m,colour)
      const at=part.indices===undefined?(n:number)=>n:reader(m,part.indices)
      for(let k=0;k<count;k+=3){
        const i=at(k)
        const r=base[0]*(shade?.(i,0)??1),g=base[1]*(shade?.(i,1)??1),b=base[2]*(shade?.(i,2)??1)
        const green=g>.012&&g>r*1.13&&g>b*1.27
        if(!green&&(b>r*1.18||g>r*1.1))continue
        for(let v=0;v<3;v++){
          const idx=v?at(k+v):i
          point[v].set(position(idx,0),position(idx,1),position(idx,2)).applyMatrix4(matrix)
        }
        if(green){
          const [a,b,c]=point
          side.subVectors(b,a).cross(along.subVectors(c,a))
          const area=side.length()*.5
          if(area<.035||area>4||Math.abs(side.y)>1.97*area)continue
          const p=along.copy(a).add(b).add(c).multiplyScalar(1/3)
          leaves.push({p:p.toArray(),area,node:name,face:k/3,normal:side.normalize().toArray()})
          continue
        }
        for(let j=0;j<3;j++){
          let a=point[j],b=point[(j+1)%3]
          if(Math.abs(a.y-b.y)<.85||Math.abs(a.x-b.x)>.005||Math.abs(a.z-b.z)>.005)continue
          if(a.y>b.y)[a,b]=[b,a]
          const key=[entry.nodeIndex,entry.ordinal,mm(a.y),mm(b.y)].join('/')
          let row=columns.get(key)
          if(!row)columns.set(key,row={node:name,faces:new Map(),points:new Map(),height:b.y-a.y})
          const posKey=mm(a.x)+'/'+mm(a.z)
          if(!row.points.has(posKey)){
            const p=a.toArray()
            row.points.set(posKey,p)
            row.faces.set(p,k/3)
          }
        }
      }
    }
  }
  const stems=leaves.length>=8?trunks(columns):[]
  return {faces,textured,instances:instances.length,labels:[...named],stems:stems.length,
    facets:leaves.length,review:matchCrowns(stems,leaves)}
}

// A match is advisory. A building often combines round columns with green
// roof tiles in the same GLB. Only suppress a structural match when its
// actual source span belongs to the exact same checked export.
type Source=ReturnType<ReturnType<typeof addresses>>[number]
function atFace(resolve:(entry:Occurrence)=>Source[],items:Occurrence[],node:string,k:number){
  const entries=items.filter(o=>o.node===node)
  if(entries.length!==1)return
  const spans=resolve(entries[0])
  const row=spans.find(v=>v.draw?.firstFace!==undefined&&v.draw.faces!==undefined&&
    k>=v.draw.firstFace&&k<v.draw.firstFace+v.draw.faces)??(spans.length===1&&!spans[0].draw?spans[0]:undefined)
  if(!row)return
  const {id,name,role}=row
  return {id,name,role}
}
const architecture=/(?:屋面|墙体|门框|窗洞|屋顶|琉璃|檐口|瓦面|正脊|百叶|圆柱|亭柱|层窗|(?:^|[ ._-])(?:roof|door|window|shutter|column|frame|porchtiles)[a-z]*(?:$|[ ._-]))/i
export function survey(file:string,pages?:ReturnType<typeof sourcePages>){
  const name=basename(file),data=readFileSync(file)
  const bytes=/\.gz$/i.test(name)?gunzipSync(data):data
  const info={name,sha256:hash(data)}
  const doc=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)))
  if(doc.skins?.length||doc.animations?.length){
    return {...info,skipped:'animated or skinned',faces:0,textured:0,review:[]}
  }
  const model=new Model(bytes)
  const {review,...stats}=inspectTrees(model)
  const asset=name.replace(/\.glb(?:\.gz)?$/i,'')
  const profile=profiles.authored.find(t=>t.asset===asset&&t.sha256===info.sha256)
  const addressed=pages&&review.length?addresses('.',asset,info.sha256,{},pages):undefined
  const occurrences=addressed?model.occurrences():[]
  const results=review.map(hit=>{
    const stem=addressed&&atFace(addressed,occurrences,hit.node,hit.face)
    const leaf=addressed&&atFace(addressed,occurrences,hit.leafNode,hit.leafFace)
    const structure=[stem,leaf].some(q=>q&&
      (['window','roof','column'].includes(q.role??'')||architecture.test(q.name)))
    return {...hit,structure,stemSource:stem,crownSource:leaf}
  })
  const identified=results.filter(r=>r.structure)
  return {...info,...stats,profile:profile?.page,identified,review:results.filter(r=>!r.structure)}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [source,out]=process.argv.slice(2)
  if(!source||!out)throw Error('tree-check.ts <GLB file or directory> <new report.json>')
  const files=statSync(source).isDirectory()?readdirSync(source).filter(n=>/\.glb(?:\.gz)?$/i.test(n)).sort().map(n=>join(source,n)):[source]
  if(!files.length)throw Error('tree-no-models')
  const pages=existsSync('content/authoring/districts/index.json')?sourcePages('.'):undefined
  const models=files.map(f=>survey(f,pages))
  const summary={files:files.length,animated:models.filter(r=>'skipped'in r).length,faces:models.reduce((n,v)=>n+v.faces,0),
    textured:models.reduce((n,v)=>n+v.textured,0),
    structural:models.reduce((n,v)=>n+('identified'in v?v.identified.length:0),0),
    review:models.reduce((n,v)=>n+v.review.length,0)}
  writeFileSync(out,JSON.stringify({version:1,summary,models},null,2)+'\n',{flag:'wx'})
  console.log(summary)
  for(const v of models)for(const p of v.review)console.log(v.name,p.node,p.base,p.facets)
}
