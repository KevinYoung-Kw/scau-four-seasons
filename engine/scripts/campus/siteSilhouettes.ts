// SPDX-License-Identifier: MIT
// Rebuild only after reviewing the corresponding GLBs and their sightlines.
// node --import tsx scripts/campus/siteSilhouettes.ts
import {readFileSync,writeFileSync} from 'node:fs'
import {gunzipSync,gzipSync} from 'node:zlib'
import {pathToFileURL} from 'node:url'
import * as T from 'three'
import {MeshoptSimplifier as opt} from 'meshoptimizer'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {compile,hash} from '../../src/content/compiler'
import {loadSources} from '../../src/content/load'
import {modelOwner,type RegionSource} from '../../src/content/modelRegions'
import {surfaceFor} from '../../src/content/surface'
import type {WorldDef} from '../../src/content/schema'

// Landmarks with a verified gap or an obsolete distant survey. The error
// budget in metres limits movement of structural details such as columns.
// The sloping plaza needs a tighter fit than the structures above it.
type Part=[faces:number,metres:number]|'crown'|'paving'|'span'|'court'
const recipes:Record<string,Record<string,Part>>={
  zijingspan:{mineral:'span',steel:'span',enamel:'span',paint:'span'},
  northfield:{brick:[750,.21],enamel:[90,.245],mineral:[250,.23],soil:[160,.13],track:'court',screen:[12,.05],metal:[175,.055]},
  tsnorth:{stone:[280,.39],paint:[255,.32]},
  linfeng:{stone:[220,.4],paint:[90,.4],lacquer:[180,.4],roof:[210,.4]},
  huijinggate:{stone:'paving',paint:[64,.4],pr57metal:[75,.4],pr57solid:[730,.56],pr57satin:[84,.4],pr57pane:[42,.4]},
  westgate:{pr27metal:[150,.24],pr27solid:[650,.48],pr27foliage:[250,.36],crown:'crown'}
}

function base64(a:Uint8Array|Int16Array|Uint16Array){
  return Buffer.from(a.buffer,a.byteOffset,a.byteLength).toString('base64')
}

// Signed and unsigned coordinates both wrap modulo 2^16. Deltas reduce
// compressed transfer size while keeping a direct typed view at runtime.
function deltas(a:Int16Array|Uint16Array,stride:number){
  for(let i=a.length-1;i>=stride;i--)a[i]-=a[i-stride]
  return base64(a)
}

// Preserve the separate clusters and holes in each tree. Simplifying a
// disconnected tree as one mesh stretches triangles across empty space.
function crown(p:T.BufferAttribute|T.InterleavedBufferAttribute){
  const extremes:number[]=[]
  for(const axis of [0,2,1])for(const sign of [1,-1]){
    let best=-Infinity,id=0
    for(let i=0;i<p.count;i++){
      const score=sign*p.getComponent(i,axis)
      if(score>best){best=score;id=i}
    }
    extremes.push(id)
  }
  return [0,4,2,2,4,1,1,4,3,3,4,0,0,2,5,2,1,5,1,3,5,3,0,5].map(i=>extremes[i])
}

// Each slab has two skins. Merging both can put the top of the plaza
// underneath the grass. Keep upward faces and the actual surveyed slope.
function paving(index:Uint32Array,p:Float32Array){
  const skin:number[]=[]
  for(let i=0;i<index.length;i+=3){
    const a=index[i]*3,b=index[i+1]*3,c=index[i+2]*3
    const area=(p[b+2]-p[a+2])*(p[c]-p[a])-(p[b]-p[a])*(p[c+2]-p[a+2])
    if(area>.08)skin.push(index[i],index[i+1],index[i+2])
  }
  return opt.simplify(Uint32Array.from(skin),p,3,480*3,.005,['Permissive','Prune','ErrorAbsolute'])[0]
}

// Preserve the deck and the trellis as different surfaces. Joining them
// by position alone can pull the pale supporting slab through the asphalt.
function bridge(index:Uint32Array,p:Float32Array,spans:[number,number,string][]){
  const rows:number[]=[]
  for(const [first,count,name] of spans){
    let error:number
    if(/^Deck\.(Asphalt|Cycle|Wing|Slab)$|^Approach\.(Asphalt|Walk)$|^Pier\.|^Layby\./.test(name))error=.12
    else if(/^Trellis\.(Steel|Dark|Jade|Wire)$/.test(name))error=.055
    else if(name==='Balustrade.Cap')error=.17
    else if(name==='Balustrade.Post')error=.24
    else if(/^Walk\.Mortar$|^Bed\.Limestone$/.test(name))error=.56
    else if(/^Trellis\.Rust$|^Sign\.Blue$/.test(name))error=.078
    else continue
    const part=index.subarray(first*3,(first+count)*3)
    const [ids]=opt.simplify(part,p,3,0,error,['Permissive','Prune','ErrorAbsolute','Sparse'])
    for(const i of ids)rows.push(i)
  }
  return rows
}

// Keep the cut edges between blue paint, the red apron and white lines.
// Permissive seam collapse would turn the entire flat deck red.
function courts(index:Uint32Array,p:Float32Array){
  return opt.simplify(index,p,3,500*3,.15,['Prune','ErrorAbsolute'])[0]
}

// Only the two reviewed replacements may supersede a survey. Tie the
// decision to the actual affected pages and their retired face budget.
function survey(asset:string,source:RegionSource){
  const rows=source.render.filter(r=>r.drop.length)
  const replace=asset==='zijingspan'||asset==='northfield'
  if(replace!==!!rows.length||replace&&source.fallback===false)throw Error('Review survey '+asset)
  if(!replace)return
  const faces=rows.reduce((n,row)=>row.drop.reduce((sum,[,count])=>sum+count,n),0)
  return {site:source.site,faces,pages:[...new Set(rows.map(row=>row.page))].sort()}
}

async function bake(world:WorldDef,asset:string,recipe:Record<string,Part>,source:RegionSource){
  const owner=modelOwner(world,asset),model=world.models[asset]
  const glb=readFileSync('public/'+model.path)
  if(!owner||owner.yaw||owner.body?.rotation||hash(glb)!==model.sha256||source.sha256!==model.sha256)throw Error('Stale source '+asset)
  const loader=new GLTFLoader().register(()=>({name:'silhouette',loadTexture:async()=>new T.Texture()}))
  const {scene}=await loader.parseAsync(Uint8Array.from(gunzipSync(glb)).buffer,'')
  scene.position.fromArray(owner.p)
  scene.updateMatrixWorld(true)
  const origin=new T.Box3().setFromObject(scene).getCenter(new T.Vector3()).round()
  const points:number[]=[],inks:number[]=[],indices:number[]=[]
  const known=new Map<string,number>()
  const vertex=(a:Float32Array,c:number[],id:number)=>{
    const x=Math.round((a[id*3]-origin.x)*100),y=Math.round((a[id*3+1]-origin.y)*100),z=Math.round((a[id*3+2]-origin.z)*100)
    const rgb=c[id],key=x+','+y+','+z+','+rgb
    let next=known.get(key)
    if(next===undefined){
      next=known.size;known.set(key,next)
      points.push(x,y,z);inks.push(rgb>>16,rgb>>8&255,rgb&255,0)
    }
    return next
  }
  function emit(ids:Uint32Array|number[],a:Float32Array,c:number[]){
    for(let i=0;i<ids.length;i+=3){
      const x=vertex(a,c,ids[i]),y=vertex(a,c,ids[i+1]),z=vertex(a,c,ids[i+2])
      if(x!==y&&y!==z&&z!==x)indices.push(x,y,z)
    }
  }

  const matched=new Set<string>(),tmp=new T.Vector3(),paint=new T.Color(),matrix=new T.Matrix4()
  scene.traverse(o=>{
    if(!(o instanceof T.Mesh))return
    const name=asset==='zijingspan'?o.name.replace(/^zijing_\d+_/,''):o.name.slice(asset.length).replace(/^_/,'')
    const key=name.replace(/crown\d+$/,'crown'),part=recipe[key]
    if(!part)return
    const g=o.geometry,p=g.getAttribute('position'),ink=g.getAttribute('color')
    if(!g.index||!ink||!o.material.color)throw Error('Missing source ink '+o.name)
    // Compensate for lost leaf self-shadow, and the texture attenuation
    // of the court and its surrounds, without baking the sky or sun.
    const gain=part==='crown'?.44:part==='court'?.53:asset==='northfield'?.68:1
    const albedo=o.material.color.clone().multiplyScalar(gain)
    const rgb=Array.from({length:p.count},(_,i)=>paint.fromBufferAttribute(ink,i).multiply(albedo).getHex())
    const a=new Float32Array(3*p.count)
    matched.add(key)
    if(part==='crown'){
      if(!(o instanceof T.InstancedMesh))throw Error('Missing cluster transforms '+o.name)
      const sample=crown(p),used=new Set(sample)
      for(let n=0;n<o.count;n++){
        o.getMatrixAt(n,matrix);matrix.premultiply(o.matrixWorld)
        for(const i of used)tmp.fromBufferAttribute(p,i).applyMatrix4(matrix).toArray(a,3*i)
        emit(sample,a,rgb)
      }
      return
    }
    if(o instanceof T.InstancedMesh)throw Error('Unexpected instance '+o.name)
    for(let i=0;i<p.count;i++)tmp.fromBufferAttribute(p,i).applyMatrix4(o.matrixWorld).toArray(a,3*i)
    const idx=Uint32Array.from(g.index.array)
    const ids=part==='span'?bridge(idx,a,o.userData.sourceSpans):
      part==='court'?courts(idx,a):part==='paving'?paving(idx,a):
      opt.simplify(idx,a,3,part[0]*3,part[1],['Permissive','Prune','ErrorAbsolute'])[0]
    emit(ids,a,rgb)
  })
  if(matched.size!==Object.keys(recipe).length||!indices.length||known.size>65535||
    points.some(n=>!Number.isFinite(n)||Math.abs(n)>32767))throw Error('Invalid silhouette '+asset)
  return {owner:owner.id,p:owner.p,sha256:model.sha256,origin:origin.toArray(),survey:survey(asset,source),
    positionDelta:deltas(Int16Array.from(points),3),ink:base64(Uint8Array.from(inks)),indexDelta:deltas(Uint16Array.from(indices),1)}
}

export async function siteSilhouettes(world:WorldDef){
  await opt.ready
  const result:Record<string,Awaited<ReturnType<typeof bake>>>={}
  const sites=surfaceFor(world)?.layers?.regionSites
  for(const [asset,recipe] of Object.entries(recipes)){
    const source=sites?.find(s=>s.asset===asset)
    if(!source)throw Error('Missing region '+asset)
    result[asset]=await bake(world,asset,recipe,source)
  }
  return result
}

if(import.meta.url===pathToFileURL(process.argv[1]).href){
  const data=await siteSilhouettes(compile(loadSources('campus'),'campus'))
  const json=JSON.stringify(data,null,2)+'\n'
  for(const [asset,row] of Object.entries(data))console.log(asset,Buffer.byteLength(row.indexDelta,'base64')/6,'triangles')
  console.log('bytes',json.length,'gzipped',gzipSync(json,{level:9}).length)
  writeFileSync('src/view/siteSilhouettes.json',json)
}
