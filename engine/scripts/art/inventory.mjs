// SPDX-License-Identifier: MIT
import {createHash} from 'node:crypto'
import {createReadStream,lstatSync,readdirSync,readFileSync} from 'node:fs'
import {isAbsolute,join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'
import {carryArt,planeArt} from './gear.mjs'

const image=/\.(?:webp|png|jpe?g|avif|ktx2|svg)(?:\.gz)?$/i
const sound=/\.(?:wav|ogg|mp3|m4a|flac)$/i
const excluded=/(^\.|(?:^|[._-])(?:local|credentials?|secrets?|private|tokens?|api[._-]?keys?|auth|passwords?|drafts?|incoming|unreviewed|quarantine)(?:[._-]|$))/i

// Match manifest media paths only to discovered regular files. Never open
// a media URL or traverse a symlink supplied by a content pack.
function sources(root){
  const at=file=>join(root,file)
  function entry(file){
    let path=root
    const parts=file.split('/')
    for(const [i,part] of parts.entries()){
      if(excluded.test(part))return
      path=join(path,part)
      const stat=lstatSync(path,{throwIfNoEntry:false})
      if(!stat||stat.isSymbolicLink())return
      if(i===parts.length-1)return stat
      if(!stat.isDirectory())return
    }
  }
  const regular=file=>entry(file)?.isFile()
  const files=(dir,deep=false)=>{
    if(!entry(dir)?.isDirectory())return []
    return readdirSync(at(dir),{withFileTypes:true}).flatMap(entry=>{
      if(excluded.test(entry.name))return []
      const path=dir+'/'+entry.name
      return entry.isFile()?[path]:deep&&entry.isDirectory()?files(path,true):[]
    }).sort()
  }
  const text=file=>regular(file)?readFileSync(at(file),'utf8'):''
  const json=file=>regular(file)?JSON.parse(readFileSync(at(file),'utf8')):{}
  return {regular,files,text,json}
}

export {sources as artFiles}

function catalog({files,text,json,regular}){
  const index=new Map()
  function bind(file,kind,source,data={}){
    if(!index.has(file))index.set(file,{kind,refs:[]})
    const fields=Object.fromEntries(Object.entries(data).filter(([,value])=>value!==undefined))
    index.get(file).refs.push({source,...fields})
  }
  for(const source of ['content/campus/street.pack.json',...files('content/packs').filter(f=>f.endsWith('.json'))]){
    const {models,id:pack,map}=json(source)
    for(const [key,path] of Object.entries(models??{}))
      bind('public/'+path,'model',source,{pack,map,key})
  }
  const venue='content/venues/arena.json'
  if(json(venue).asset?.file==='arena.glb')
    bind('public/models/arena.glb.gz','model',venue,{pack:'arena',map:'campus',key:'arena'})
  for(const group of ['parking','coach-parked','street-parked']){
    const source='content/vehicles/'+group+'.json'
    const list=json(source)
    const units=[...(list.vehicles??[]),...(list.cars??[]),...(list.units??[])]
    for(const key of [...new Set(units.map(u=>u.asset))].sort()){
      if(typeof key!=='string'||!/^[a-z][a-z0-9-]*$/.test(key))continue
      const metadata='content/vehicles/'+key+'.json'
      const {name,copyright,modelId}=json(metadata)
      if(modelId===key)bind('public/models/'+key+'.glb.gz','vehicle',source,{pack:'fleet',map:'campus',key,metadata,name,copyright})
    }
  }
  const build='scripts/build.mjs'
  if(text(build).includes('models/atelier.bin.gz'))bind('public/models/atelier.bin.gz','character',build,{key:'atelier'})
  if(text(build).includes('models/player.bin.gz'))bind('public/models/player.bin.gz','character',build,{key:'player'})

  // Only collect files in the build lists. In particular, don't index
  // unrelated source art or pending downloads beside the shipped models.
  for(const [dir,items,source,pack] of [
    ['art/carry',carryArt,build,'campus.carry'],
    ['optional/art',planeArt,'scripts/outing/package.mjs','optional.breakout']
  ]){
    if(!regular(source))continue
    for(const [key,name] of Object.entries(items)){
      bind(dir+'/'+key,image.test(key)?'texture':'model',source,
        {pack,map:'campus',key,name,metadata:dir+'/NOTICE.md',preview:image.test(key)?'texture':'model'})
    }
  }
  const cast='art/catalog.json'
  for(const row of json(cast).characters??[]){
    for(const item of [row,...row.outer])bind('public/models/wear-'+item.id+'.glb.gz','character',cast,
      {pack:'campus.people',map:'campus',key:item.id,name:item.name,character:row.id,
        part:item===row?'body':'outer',metadata:regular('art/edits/'+item.id+'.json')?
          'art/edits/'+item.id+'.json':'art/'+(item===row?'cast/':'wardrobe/')+item.id+'/asset.json'})
  }
  const atlas='content/campus/atlas.json',a=json(atlas)
  function layer(ref,pointer,kind='map'){
    if(!ref?.path)return
    // Same 8 MiB transport volumes as src/content/compileAtlas.ts.
    const count=ref.path.endsWith('.wsp')?Math.ceil(ref.bytes/(8*1024*1024)):1
    if(!Number.isSafeInteger(count)||count<1||count>20)throw Error('Invalid atlas volume count at '+pointer)
    for(let i=0;i<count;i++){
      const file=count===1?ref.path:ref.path.slice(0,-4)+'.'+String(i).padStart(3,'0')+'.wsp'
      bind('public/'+file,kind,atlas,{pack:'campus.world',map:'campus',pointer,...(count>1&&{volume:i})})
    }
  }
  for(const key of ['contact','cover','navigation','finishes'])layer(a[key],'/'+key)
  if(a.geometry?.storage){
    for(const key of ['base','revision'])layer(a.geometry.storage[key],'/geometry/storage/'+key)
  }else layer(a.geometry,'/geometry')
  a.layers?.forEach((l,i)=>layer(l,'/layers/'+i))
  a.textures?.forEach((l,i)=>layer(l,'/textures/'+i,'texture'))

  // Map sidecars have their own declarations. A preview is a derived
  // product, so only include files owned by the active authoring receipts.
  const art='content/authoring/campus-art.json'
  for(const [key,ref] of Object.entries(json(art))){
    if(!/^[a-zA-Z0-9_-]+$/.test(key)||ref?.path!=='campus/art/'+key+'.json.gz')continue
    bind('public/'+ref.path,'map',art,{pack:'campus.art',map:'campus',key,model:ref.model})
  }
  const base='content/authoring/overflight.json',regional='content/authoring/flight-regions.json'
  if(json(base).schema===1)bind('public/campus/overflight.bin.gz','map',base,{pack:'campus.flight',map:'campus',key:'base'})
  const sectors=json(regional)
  if(sectors.schema===1)for(const [i,tile]of (sectors.tiles??[]).entries()){
    if(/^sector--?\d+--?\d+\.bin\.gz$/.test(tile.file))bind('public/campus/flight/'+tile.file,'map',regional,
      {pack:'campus.flight',map:'campus',key:tile.file.split('.')[0],pointer:'/tiles/'+i})
  }
  const clips='content/audio/index.json'
  json(clips).clips?.forEach(({id,bank,group},i)=>
    bind('content/audio/'+id+'.wav','audio',clips,{key:id,bank,group,pointer:'/clips/'+i}))
  const arrival='scripts/arrival.mjs'
  const plates=text(arrival).match(/\bconst\s+plates\s*=\s*\[([^\]]*)\]/)?.[1]??''
  for(const [,key] of plates.matchAll(/['"]([\w-]+)['"]/g))
    bind('src/app/arrival/'+key+'.webp','arrival',arrival,{key})
  return index
}

export const assetId=file=>'art.'+createHash('sha256').update(file).digest('hex').slice(0,24)

function report(assets,notices){
  const byHash=new Map(),byKind={}
  let bytes=0
  for(const asset of assets){
    const group=byKind[asset.kind]??={count:0,bytes:0}
    group.count++
    group.bytes+=asset.bytes
    bytes+=asset.bytes
    if(!byHash.has(asset.sha256))byHash.set(asset.sha256,[])
    byHash.get(asset.sha256).push(asset.file)
  }
  const duplicates=[...byHash].filter(([,files])=>files.length>1).map(([sha256,files])=>({sha256,files}))
  return {schema:1,assets,duplicates,totals:{count:assets.length,bytes,byKind},notices}
}

// The mesh reader uses the draw ranges from installed packets. Earlier
// Blender surveys are provenance only, even when they describe that model.
// A shared site key alone cannot establish that both came from the same revision.
const bindings={
  dorm9:{'taishan-dorm-09':'dorm9'},blender:{'taishan-eastlab':'eastlab'},
  signs:{'taishan-eastlab-signs':'eastlab'},roof:{'taishan-eastlab-roof':'eastlab'},
  shop:{'ts-shop-13':'ts13'},banner:{'ts-shop-13-sign':'ts13sign'}
}
export function mapDocuments(root){
  const {regular,json}=sources(root)
  const docs=[],installed=new Map()
  for(const name of ['districts','huashan',...Object.keys(bindings)]){
    const folder='content/authoring/'+name,source=folder+'/index.json'
    if(!regular(source))continue
    const index=json(source),seen=new Set()
    if(index.schema!==1||!Array.isArray(index.sites))throw Error('district-source-register '+source)
    for(const [i,site] of index.sites.entries()){
      if(typeof site.id!=='string'||!/^[a-z][a-z0-9-]{0,79}$/.test(site.id)||seen.has(site.id))
        throw Error('district-site '+source)
      seen.add(site.id)
      const file=folder+'/'+site.id+'.json.gz'
      const mapped=Object.hasOwn(bindings,name)?
        (Object.hasOwn(bindings[name],site.id)?bindings[name][site.id]:undefined):site.asset
      const target=name==='blender'&&!mapped?installed.get(site.id):undefined
      const same=target&&typeof site.sha256==='string'&&/^[a-f0-9]{64}$/.test(site.sha256)&&site.sha256===target.sha256
      const asset=mapped||(same?target.asset:undefined)
      const role=mapped?'drawing':same?'survey':target?'revision':'unassigned'
      if(name==='districts'&&mapped)installed.set(site.id,site)
      docs.push({name,asset,site,role,source,file,pointer:'/sites/'+i})
    }
  }
  return docs
}

export async function inventory(root,{withSources=false}={}){
  if(!isAbsolute(root)||!lstatSync(root).isDirectory())throw Error('Expected absolute repository directory')
  const dirs=sources(root),refs=catalog(dirs)
  const registered=[]
  if(withSources)for(const {name,site,asset,role,file,source,pointer} of mapDocuments(root)){
    if(!dirs.regular(file))continue
    registered.push(file)
    refs.set(file,{kind:'source',refs:[{pack:'campus.'+name,map:'campus',source,pointer,site:site.id,
      role,...(asset&&{key:asset})}]})
  }
  const gear=['art/carry','optional/art'].flatMap(dir=>dirs.files(dir)).filter(file=>refs.has(file))
  const paths=[...registered,...gear,...dirs.files('public',true),...dirs.files('content/audio').filter(f=>sound.test(f)),
    ...dirs.files('src/app/arrival').filter(f=>image.test(f))].sort()
  const assets=[]
  for(const file of paths){
    const declaration=refs.get(file)
    // Binary models and packed data require a production declaration.
    const kind=declaration?.kind??(image.test(file)?file.startsWith('src/')?'arrival':'texture':sound.test(file)?'audio':null)
    if(!kind)continue
    const digest=createHash('sha256')
    let bytes=0
    for await(const chunk of createReadStream(join(root,file))){
      digest.update(chunk)
      bytes+=chunk.length
    }
    const id=assetId(file)
    assets.push({id,kind,file,sha256:digest.digest('hex'),bytes,refs:declaration?.refs??[]})
  }
  const notices=['CREDITS.md','LICENSE-MIT','LICENSE','Apache-2.0.txt','upstream.json']
    .map(f=>'content/campus/'+f).concat('art/carry/NOTICE.md','optional/art/NOTICE.md').filter(dirs.regular)
  return report(assets,notices)
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const {values:{kind,query,help,'with-sources':withSources}}=parseArgs({options:{'with-sources':{type:'boolean'},kind:{type:'string'},query:{type:'string'},help:{type:'boolean'}}})
  if(help)console.log('node scripts/art/inventory.mjs [--kind vehicle] [--query so7] [--with-sources]')
  else{
    const {assets,notices}=await inventory(fileURLToPath(new URL('../../',import.meta.url)),{withSources})
    const find=query?.toLowerCase()
    const matches=assets.filter(({id,file,sha256,kind:type,refs})=>(!kind||type===kind)&&
      (!find||[id,file,sha256,type,...refs.flatMap(Object.values)].some(v=>String(v).toLowerCase().includes(find))))
    console.log(JSON.stringify(report(matches,notices),null,2))
  }
}
