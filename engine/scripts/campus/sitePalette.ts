// SPDX-License-Identifier: MIT
// Offline only. Rebuild the reviewed facade swatches with
// node --import tsx scripts/campus/sitePalette.ts
import {readFileSync,writeFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {pathToFileURL} from 'node:url'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import districts from '../../content/authoring/districts/index.json'
import {compile,hash} from '../../src/content/compiler'
import {loadSources} from '../../src/content/load'
import {surfaceFor} from '../../src/content/surface'
import {SpatialPages} from '../../src/adapters/mapGeometryPages'
import type {WorldDef} from '../../src/content/schema'

type Part={name:string;bounds:number[][];draw:{node:string;firstFace?:number;faces:number}[]}
type Card={glbSHA256:string;objects:Part[]}

// Each selected Blender object has a single authored swatch. Reject an
// exporter change, mixed finish or inconsistent span instead of sampling an
// unrelated face. Fetch neither textures nor details of the linked rooms.
async function materials(asset:string,world:WorldDef){
  const entry=districts.sites.find(s=>s.asset===asset)!
  const packet=readFileSync('content/authoring/districts/'+entry.id+'.json.gz')
  const card:Card=JSON.parse(gunzipSync(packet).toString())
  const model=world.models[asset],bytes=readFileSync('public/'+model.path)
  if(hash(packet)!==entry.digest||card.glbSHA256!==entry.glbSHA256||hash(bytes)!==card.glbSHA256||
    model.sha256!==card.glbSHA256)throw Error('Stale palette source '+asset)
  const loader=new GLTFLoader().register(()=>({name:'palette',loadTexture:async()=>new T.Texture()}))
  const {scene,parser}=await loader.parseAsync(Uint8Array.from(gunzipSync(bytes)).buffer,'')
  const nodes=new Map<string,T.Mesh>()
  scene.traverse(o=>{
    if(o instanceof T.Mesh&&!(o instanceof T.InstancedMesh)){
      const index=parser.associations.get(o)?.nodes
      if(index!==undefined)nodes.set(parser.json.nodes[index].name,o)
    }
  })
  function swatch(part:Part){
    let color:number|undefined
    const sample=new T.Color()
    for(const span of part.draw){
      const g=nodes.get(span.node)!.geometry,attr=g.getAttribute('color')
      const first=(span.firstFace??0)*3,end=first+span.faces*3
      if(!g.index||end>g.index.count)throw Error('Stale colour span '+part.name)
      for(let i=first;i<end;i++){
        const rgb=sample.fromBufferAttribute(attr,g.index.getX(i)).getHex()
        if(color!==undefined&&color!==rgb)throw Error('Mixed facade finish '+part.name)
        color=rgb
      }
    }
    if(color===undefined)throw Error('Missing facade finish '+part.name)
    return color
  }
  return {swatch,byName:(name:string)=>card.objects.find(o=>o.name===name)}
}

// The survey glazing shader multiplies sRGB by these three factors. Retain
// its reflections and recess shading, normalising pale glass before clipping.
function pane(rgb:number){
  const r=(rgb>>16)/.747,g=(rgb>>8&255)/.855,b=(rgb&255)/.91
  const scale=255/Math.max(255,r,g,b)
  return Math.round(r*scale)*65536+Math.round(g*scale)*256+Math.round(b*scale)
}

export async function sitePalette(world:WorldDef){
  const sources=surfaceFor(world)!.layers!.regionSites,pages=new SpatialPages(world.atlas!,'.')
  const entries:Record<string,object>={}
  let brick:number|undefined
  for(const asset of ['qilin31','qilin32','infobldg']){
    const source=sources.find(s=>s.asset===asset)!,owner=world.entities.find(e=>e.view?.asset===asset)!
    const {byName,swatch}=await materials(asset,world)
    const glass=byName('高侧玻璃')??byName('南立面2层 · 建筑窗玻璃')!
    const selected=new Set<string>(),walls=new Set<number>()
    for(const row of source.render){
      if(!row.drop.length)continue
      const ref=pages.locate({page:row.page,chunk:row.chunk,sourceFace:0})
      if(ref.level!==0)continue
      const block=pages.blocks(ref)[row.chunk]
      if(block.part[5]!==0)continue
      if(block.fragment!==row.fragment||block.part[0]!==row.faces)throw Error('Stale site palette page')
      selected.add(row.page)
      const ink=block.ink
      for(const [start,n]of row.drop)for(let i=start*12;i<(start+n)*12;i+=12){
        if(ink[i+3]===11)walls.add(ink[i]*65536+ink[i+1]*256+ink[i+2])
      }
    }
    const record={sha256:source.sha256,owner:owner.id,p:owner.p,pages:[...selected],glass:pane(swatch(glass))}
    const base=byName('首层承重体')
    if(!base){entries[asset]=record;continue}
    const lower=swatch(base),edge=byName('南立面蓝灰边框肢')
    if(walls.size!==1||brick!==undefined&&brick!==lower)throw Error('Unreviewed facade palette '+asset)
    brick=lower
    const splitDm=Math.round(base.bounds[1][1]*10)
    if(splitDm< -124||splitDm>127)throw Error('Brick height exceeds the signed pane code')
    const wall={from:[...walls][0],upper:swatch(byName('阳台下窗墙')!),lowerPane:pane(lower),splitDm,
      ...(edge&&{edge:{left:glass.bounds[0][0],right:glass.bounds[1][0],front:edge.bounds[0][2],
        trim:swatch(edge),glass:pane(swatch(edge))}})}
    entries[asset]={...record,wall}
  }
  if(!brick)throw Error('No brick swatch')
  return {brick:[brick>>16,brick>>8&255,brick&255],entries}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const palette=await sitePalette(compile(loadSources('campus'),'campus'))
  writeFileSync('src/view/sitePalette.json',JSON.stringify(palette,null,2)+'\n')
}
