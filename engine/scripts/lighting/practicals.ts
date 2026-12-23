// SPDX-License-Identifier: MIT
// Optional, model-relative light descriptions. glTF remains the sole source
// of poses, copies, normals and occlusion. No campus keys or map coordinates.
import {existsSync,readFileSync} from 'node:fs'
import {siteGzip} from '../siteGzip.mjs'
import {gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import type {z} from 'zod'
import {lightingPlan} from './schedule'
import {Model,type Occurrence} from '../inspection/library/glb'
import type {Vec} from '../../src/content/schema'
import type {LensTags,PracticalField} from '../../src/view/lighting/practicalField'
import {Transport} from './transport'
import {bakeProbes,probeGrid,type Bulb} from './probes'

type Slot=z.infer<typeof lightingPlan>['parts'][number]
type Geo={xyz:Float32Array;indices:Uint32Array;ink?:(i:number)=>number;skip:boolean}
const axes=[0,1,2] as const
function geometry(m:Model,mesh:number,i:number,needColor:boolean):Geo{
  const p=m.g.meshes[mesh].primitives[i],position=p.attributes.POSITION
  const a=m.g.accessors[position]
  if((p.mode??4)!==4||a.type!=='VEC3'||a.componentType!==5126||a.count>8000000)throw Error('Fixtures require static float3 triangles')
  const bytes=m.payload(position),xyz=new Float32Array(a.count*3)
  for(let j=0;j<xyz.length;j++)xyz[j]=bytes.readFloatLE(j*4)
  if(!xyz.every(Number.isFinite))throw Error('Invalid lighting coordinates')
  const idx=p.indices===undefined?undefined:m.g.accessors[p.indices]
  const indices=new Uint32Array(idx?.count??a.count)
  if(idx){
    if(idx.type!=='SCALAR'||![5121,5123,5125].includes(idx.componentType))throw Error('Bad lighting index')
    const f=m.payload(p.indices!),width=f.length/idx.count
    for(let j=0;j<indices.length;j++)indices[j]=f.readUIntLE(j*width,width)
  }else for(let j=0;j<indices.length;j++)indices[j]=j
  if(indices.length%3||indices.some(i=>i>=a.count))throw Error('Out of range lighting triangle')
  let ink:Geo['ink']
  if(needColor){
    const c=p.attributes.COLOR_0,q=m.g.accessors[c]
    if(!q||q.count!==a.count||!['VEC3','VEC4'].includes(q.type)||![5121,5123,5126].includes(q.componentType))
      throw Error('A selected light needs a matching COLOR_0 accessor')
    const colors=m.payload(c),stride=colors.length/q.count,width=stride/(q.type==='VEC3'?3:4)
    const channel=(k:number)=>Math.round(255*(width===4?colors.readFloatLE(k):colors.readUIntLE(k,width)/(width===1?255:65535)))
    ink=i=>{const k=i*stride;return channel(k)*65536+channel(k+width)*256+channel(k+2*width)}
  }
  const mat=p.material===undefined?undefined:m.g.materials?.[p.material]
  return {xyz,indices,ink,skip:!!mat?.alphaMode&&mat.alphaMode!=='OPAQUE'}
}
function point(v:Vec,t:number[],p:Float32Array,i:number){
  const x=p[3*i],y=p[3*i+1],z=p[3*i+2]
  for(const k of axes)v[k]=t[k]*x+t[k+4]*y+t[k+8]*z+t[k+12]
  return v
}
function lenses(g:Geo,entry:Slot,faces:Uint8Array,tag:Uint8Array){
  const {indices:ix,xyz}=g,from=entry.first??0,to=from+(entry.faces??ix.length/3-from)
  if(from>=to||to>ix.length/3||to-from>100000)throw Error('Invalid light selection '+entry.node)
  const ink=entry.ink?parseInt(entry.ink.slice(1),16):undefined
  // Blender splits hard normals at the same position. Rejoin only coincident
  // corners of selected faces, never merge neighbouring light housings.
  const ids=new Map<string,number>(),parent:number[]=[]
  const root=(u:number):number=>{while(parent[u]!==u){parent[u]=parent[parent[u]];u=parent[u]}return u}
  const points=new Map<number,number>()
  let found=0
  for(let i=from;i<to;i++){
    const a=ix[3*i],b=ix[3*i+1],c=ix[3*i+2]
    if(ink!==undefined&&[a,b,c].some(n=>g.ink!(n)!==ink))continue
    if(faces[i])throw Error('Overlapping lighting selection '+entry.node)
    const style=entry.kind==='tile'?2:1
    faces[i]=style
    found++
    let first=-1
    for(const v of [a,b,c]){
      tag[v]=style
      if(style===2)continue
      const key=xyz[3*v]+','+xyz[3*v+1]+','+xyz[3*v+2]
      let id=ids.get(key)
      if(id===undefined){id=parent.length;parent.push(id);ids.set(key,id)}
      points.set(v,id)
      if(first<0)first=id
      else parent[root(id)]=root(first)
    }
  }
  if(!found)throw Error('No light faces for '+entry.node)
  const groups=new Map<number,number[]>()
  for(const [v,id] of points){const r=root(id);if(!groups.has(r))groups.set(r,[]);groups.get(r)!.push(v)}
  return [...groups.values()]
}
function addLamp(out:Bulb[],g:Geo,m:number[],vertices:number[],entry:Slot){
  const a:Vec=[Infinity,Infinity,Infinity],b:Vec=[-Infinity,-Infinity,-Infinity],p:Vec=[0,0,0]
  for(const v of vertices){
    point(p,m,g.xyz,v)
    for(const k of axes){a[k]=Math.min(a[k],p[k]);b[k]=Math.max(b[k],p[k])}
  }
  const width=b[0]-a[0],depth=b[2]-a[2],height=b[1]-a[1],down=entry.kind==='down'
  if(Math.max(width,depth)>10||height>2.4)throw Error('Select the diffuser, not a complete room: '+entry.node)
  const along=width>depth?0:2
  const n=Math.max(1,Math.ceil(Math.max(width,depth)/1.13))
  for(let j=0;j<n;j++){
    const c=a.map((v,k)=>v+(b[k]-v)*(k===along?(j+.5)/n:.5)) as Vec
    if(down)c[1]=a[1]-.085
    out.push({p:c,power:(entry.power??1)/Math.sqrt(n),reach:entry.reach??4.5,down})
    if(out.length>2048)throw Error('Too many emitters')
  }
}
// A repeated bed frame may have millions of screws and rounded bevels.
// Transport rejects triangles smaller than .024 in every projected plane.
// The largest possible area scale is bounded by the norm of the cofactor
// matrix. Filter once in mesh space; draw geometry and collider data stay intact.
function broadFaces(g:Geo,instances:Occurrence[]){
  let limit=0
  for(const {matrix:m} of instances){
    let squared=0
    for(const i of axes)for(const j of axes){
      const a=4*i,b=4*((i+1)%3),k=(j+1)%3
      squared+=(m[a+j]*m[b+k]-m[b+j]*m[a+k])**2
    }
    limit=Math.max(limit,squared)
  }
  const f=g.indices,p=g.xyz,kept:number[]=[]
  for(let k=0;k<f.length;k+=3){
    const a=3*f[k],b=3*f[k+1],c=3*f[k+2]
    const x=p[b]-p[a],y=p[b+1]-p[a+1],z=p[b+2]-p[a+2]
    const u=p[c]-p[a],v=p[c+1]-p[a+1],w=p[c+2]-p[a+2]
    if(limit*((y*w-z*v)**2+(z*u-x*w)**2+(x*v-y*u)**2)>=.024**2)kept.push(f[k],f[k+1],f[k+2])
  }
  g.indices=new Uint32Array(kept)
}
function silhouette(t:Transport,g:Geo,m:number[],faces?:Uint8Array){
  const a:Vec=[0,0,0],b:Vec=[0,0,0],c:Vec=[0,0,0],f=g.indices
  const {min,size,pitch}=t.grid,top=axes.map(i=>min[i]+size[i]*pitch[i])
  outer:for(let k=0;k<f.length;k+=3){
    if(faces?.[k/3]===1)continue
    point(a,m,g.xyz,f[k]);point(b,m,g.xyz,f[k+1]);point(c,m,g.xyz,f[k+2])
    for(const i of axes)if(Math.max(a[i],b[i],c[i])<min[i]||Math.min(a[i],b[i],c[i])>top[i])continue outer
    t.surface(a,b,c)
  }
}
export function compilePractical(raw:Buffer,plan:unknown){
  const cfg=lightingPlan.parse(plan),model=new Model(raw)
  const nodes=new Map<string,Occurrence[]>(),bulbs:Bulb[]=[],tags:LensTags[]=[]
  const work:{g:Geo;m:number[];faces?:Uint8Array}[]=[]
  for(const o of model.occurrences()){
    if(!nodes.has(o.node))nodes.set(o.node,[])
    nodes.get(o.node)!.push(o)
  }
  for(const p of cfg.parts)if(!nodes.has(p.node))throw Error('Missing light mesh '+p.node)
  let triangles=0
  for(const [node,instances] of nodes){
    const parts=cfg.parts.filter(p=>p.node===node),mesh=instances[0].mesh
    const count=model.g.meshes[mesh].primitives.length
    if(parts.length&&(count!==1||instances.some(o=>o.nodeIndex!==instances[0].nodeIndex)||
       parts.some(p=>p.copies&&p.copies!==instances.length)))throw Error('Ambiguous lamp geometry '+node)
    for(let i=0;i<count;i++){
      const g=geometry(model,mesh,i,parts.some(p=>!!p.ink))
      if(g.skip){if(parts.length)throw Error('Emitter must be opaque '+node);continue}
      let faces:Uint8Array|undefined
      if(parts.length){
        faces=new Uint8Array(g.indices.length/3)
        const tag=new Uint8Array(g.xyz.length/3)
        for(const entry of parts){
          const groups=lenses(g,entry,faces,tag)
          for(const o of instances)for(const vertices of groups)addLamp(bulbs,g,o.matrix,vertices,entry)
        }
        for(let k=0;k<g.indices.length;k++)if(tag[g.indices[k]]!==faces[Math.floor(k/3)])
          throw Error('Split shared lens vertices on '+node)
        const runs:LensTags['runs']=[]
        for(let start=0,j=0;j<=tag.length;j++)if(tag[start]!==tag[j]){
          if(tag[start])runs.push([start,j-start,tag[start]])
          start=j
        }
        tags.push({node,vertices:tag.length,faces:faces.length,runs})
      }
      if(!parts.length&&instances.length>1)broadFaces(g,instances)
      triangles+=g.indices.length/3*instances.length
      if(triangles>5000000)throw Error('Too many lighting triangles')
      for(const o of instances)work.push({g,m:o.matrix,faces})
    }
  }
  const grid=probeGrid(bulbs,cfg.pitch),t=new Transport(grid)
  for(const {g,m,faces} of work)silhouette(t,g,m,faces)
  const field=bakeProbes(t,bulbs)
  if(!field.some((v,k)=>k%4===3&&v>0))throw Error('No light reaches free space')
  const header:PracticalField={schema:1,...grid,sha256:cfg.sha256,tint:cfg.tint,day:cfg.day,lamps:bulbs.length,tags}
  return {header,field}
}

const sha=(b:Buffer)=>createHash('sha256').update(b).digest('hex')
export function fixtureFile(name:string,model:{sha256:string;path:string},emit:(name:string,b:Buffer)=>string){
  if(!/^[a-zA-Z0-9_.-]+$/.test(name))return
  const path='content/lighting/'+name+'.json'
  if(!existsSync(path))return
  const plan=lightingPlan.parse(JSON.parse(readFileSync(path,'utf8')))
  if(plan.sha256!==model.sha256)throw Error('Rebind lighting to the new model or remove '+path)
  const file=readFileSync('public/'+model.path)
  if(sha(file)!==plan.sha256)throw Error('Wrong geometry for '+path)
  const {header,field}=compilePractical(gunzipSync(file),plan)
  const desc=Buffer.from(JSON.stringify(header)),n=Buffer.alloc(4)
  n.writeUInt32LE(desc.length)
  const b=siteGzip(Buffer.concat([n,desc,field]),{level:6})
  console.log('Fixtures',name,header.lamps,'samples',header.size.join('×'),b.length,'bytes')
  return emit('models/lights.'+sha(b).slice(0,16)+'.bin.gz',b)
}
