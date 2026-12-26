import {readCage} from '../view/atelier/cage'
import type {LightPage} from '../view/lighting/field'
import {registerPractical} from '../view/lighting/practicals'
import {registerArt} from '../view/modelArt'
import {registerModel} from '../view/modelSource'
import {ContactLayers,layerFiles,maxLayers} from '../content/contactLayers'
import {Finishes} from '../content/finishes'
import {Cover} from '../content/cover'
import {SurfaceData,registerSurface,type FileRef} from '../content/surface'
import type {WorldDef} from '../content/schema'
import {regionSources,type ModelRegion} from '../content/modelRegions'
import {activeModels} from '../content/modelRefs'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import type {Group} from 'three'
import {createResources,type Fingerprint} from './resources'
import {canInflateSite,siteInflate} from './siteInflate'
import {decodeTransfer,type ContactTransfer} from './contactTransport'
type Installation={title:string;roomProtocol?:number;mods?:import('../online/packs').Rules;overflight?:string;sectors?:{box:number[];path:string}[];version:string;guestBodies?:Record<string,string>;path:string;portraits?:boolean;paths:Record<string,string>;details:Record<string,string>
  practicals?:Record<string,string>;presentation?:Record<string,string>;vehicleDetails?:string[];regions?:ModelRegion[];lighting?:LightPage[];surface?:{contact:string;navigation?:string;cover?:string;finishes?:string;layers?:string[]}}
type Manifest={schema:1;records?:Record<string,string>;player:string;prints?:string;atelier?:string;preview?:{character?:string;arrival?:string};characters?:import('../view/art/cast').Catalogue;audio?:import('../content/audioBank').SoundDirectory;transfer?:ContactTransfer;files:Record<string,Fingerprint>;maps:Record<string,Installation>}
declare const __SPATIAL__:boolean,__GLB__:boolean
declare global{interface Window{__wushanContacts?:Promise<boolean>;__packed?:Record<string,string|WorldDef>}}

import {startupMeter,status} from './arrival'
let progress:ReturnType<typeof startupMeter>|undefined
function open(){
  try{
    const manifest=JSON.parse(document.getElementById('wushan-build')!.textContent!) as Manifest
    if(manifest.schema!==1||!manifest.player||!Object.keys(manifest.maps).length)throw Error()
    const sitePaths=__GLB__&&__SPATIAL__?new Set(Object.values(manifest.maps)
      .flatMap(m=>m.regions?.map(r=>m.paths[r.asset])??[]).filter(path=>canInflateSite(manifest.files[path]?.bytes))):undefined
    const resources=createResources(manifest.files,{packed:window.__packed,transfers:manifest.transfer,available:window.__wushanContacts,decodeTransfer,complete:path=>progress?.decoded(path),
      sitePaths,inflateSite:__GLB__&&__SPATIAL__?(_path,payload,signal)=>siteInflate(payload,signal):undefined,
      payload:id=>document.getElementById(id)?.textContent??null})
    return {manifest,resources}
  }catch(error){
    status(1,'资源目录损坏，请重新加载完整版本')
    throw error
  }
}
export const {manifest,resources}=open()
export const params=new URLSearchParams(location.search)
export const route=(location.hash.startsWith('#room=')?'':location.hash.substring(1))||manifest.preview?.arrival||''
export const mapId=params.get('map')||(Object.hasOwn(manifest.maps,route)?route:Object.keys(manifest.maps)[0])
export function pathFor(file:FileRef){return file.path.replace('.gz','.'+file.sha256.slice(0,12)+'.gz')}
export const inflate=resources.read

async function definition(map:Installation){
  const data=await resources.read(map.path)
  const d=JSON.parse(new TextDecoder().decode(data)) as WorldDef
  if(d.schema!==1||d.id!==mapId||d.version!==map.version||!!d.atlas!==!!map.surface)throw Error('地图版本不一致 · '+mapId)
  function verify(f:FileRef,path?:string){
    const ref=path&&manifest.files[path]
    if(path!==pathFor(f)||!ref||ref.bytes!==f.bytes||ref.sha256!==f.sha256)
      throw Error('资源版本不一致 · '+f.path)
  }
  for(const [key,f] of activeModels(d))verify(f,map.paths[key])
  if(d.atlas){
    for(const f of d.atlas.textures)verify(f,pathFor(f))
    for(const name of ['contact','navigation','cover','finishes'] as const){
      const f=d.atlas[name]
      if(f)verify(f,map.surface?.[name])
      else if(map.surface?.[name])throw Error('空间数据版本不一致 · '+name)
    }
    const layers=layerFiles(d.atlas)
    if(layers.length!==(map.surface?.layers?.length??0))throw Error('附加接触层与清单不一致')
    layers.forEach((f,i)=>verify(f,map.surface?.layers?.[i]))
    for(const row of d.atlas.pages){
      resources.declare('campus/pages/'+row[11]+'.gz',{bytes:row[10],sha256:row[11]})
    }
  }
  return d
}
async function terrain(files:Installation['surface'],world:Promise<WorldDef>){
  if(!files)return
  const extra=files.layers??[]
  if(!Array.isArray(extra)||extra.length>maxLayers||new Set(extra).size!==extra.length)throw Error('附加接触层重复或超限')
  const [contact,nav,cover,finishes,...raw]=await Promise.all([inflate(files.contact),
    files.navigation&&inflate(files.navigation),files.cover&&inflate(files.cover),files.finishes&&inflate(files.finishes),
    ...extra.map(file=>inflate(file))])
  const {atlas}=await world
  // Only spatial builds can have this decoder. esbuild inlines the import
  // into the same offline script. An unconditional import retains the
  // road module's initializers even in a standalone workshop.
  const roads=__SPATIAL__&&nav?new (await import('../content/roads')).Roads(new Uint8Array(nav)):undefined
  return new SurfaceData(new Uint8Array(contact),roads,
    cover?new Cover(new Uint8Array(cover)):undefined,
    finishes&&atlas?new Finishes(new Uint8Array(finishes),{geometry:atlas.geometry.sha256,contact:atlas.contact.sha256}):undefined,
    raw.length&&atlas?new ContactLayers(atlas,raw.map(data=>new Uint8Array(data))):undefined)
}
async function readModel(loader:GLTFLoader,key:string,path:string,presentation?:string,signal?:AbortSignal){
  const light=manifest.maps[mapId].practicals?.[key]
  const [bytes,field,display]=await Promise.all([inflate(path,signal),light&&inflate(light,signal).catch(error=>{
    if(!signal?.aborted)console.warn('Model lighting unavailable',key,error)
    return undefined
  }),presentation&&inflate(presentation,signal).catch(error=>{
    // Auxiliary decoration must never block the complete source model.
    if(!signal?.aborted)console.warn('Model art unavailable',key,error)
    return undefined
  })])
  signal?.throwIfAborted()
  const glb=await loader.parseAsync(bytes,'')
  registerModel(key,glb,/^models\/ws_[0-9a-f]{24}\.glb\./.test(path))
  if(display)registerArt(glb.scene,display)
  if(field)try{registerPractical(glb.scene,manifest.files[path].sha256,field)}
  catch(error){console.warn('Model lighting ignored',key,error)}
  return glb.scene
}
async function geometry(map:Installation,pairs:[string,string][],models:Record<string,Group>,details:Record<string,Uint8Array>){
  const loader=new GLTFLoader()
  const loads=pairs.map(async([key,path])=>{
    models[key]=await readModel(loader,key,path,map.presentation?.[key])
    progress?.assembled()
  })
  const jobs=Object.entries(map.details).map(async([k,path])=>{details[k]=new Uint8Array(await inflate(path))})
  await Promise.all([...loads,...jobs])
}
export async function assets(){
  const map=Object.hasOwn(manifest.maps,mapId)?manifest.maps[mapId]:null
  if(!map)throw Error('找不到世界 '+mapId)
  const deferred=new Set(map.regions?.map(r=>r.asset))
  for(const key of map.vehicleDetails??[])deferred.add(key)
  const pairs=__GLB__?Object.entries(map.paths).filter(([key])=>!deferred.has(key)):[]
  const gallery=map.portraits===false?undefined:manifest.atelier
  const files=[map.path,manifest.player,...(gallery?[gallery]:[]),...pairs.flatMap(([key,path])=>map.presentation?.[key]?[path,map.presentation[key]]:[path]),
    ...pairs.flatMap(([key])=>map.practicals?.[key]?[map.practicals[key]]:[]),...(__GLB__?Object.values(map.details):[]),...(__SPATIAL__?Object.values(map.surface??{}).flat():[])]
  progress=startupMeter(manifest.files,files,pairs.length,status)
  status(8,'加载校园')
  const models:Record<string,Group>={},details:Record<string,Uint8Array>={}
  // Contact, navigation and cover no longer wait for the world JSON. Mount
  // only after all required inputs have been verified against this build.
  const world=definition(map)
  const [def,body,atelier,ground]=await Promise.all([world,inflate(manifest.player),
    gallery?inflate(gallery).then(readCage):undefined,
    __SPATIAL__&&terrain(map.surface,world),__GLB__&&geometry(map,pairs,models,details)])
  progress=undefined
  status(80,'准备场地')
  if(ground)registerSurface(def,ground)
  const regional=__GLB__&&ground&&map.regions?.length?{
    entries:regionSources(def,ground.layers?.regionSites??[],map.regions),
    load:(key:string,signal:AbortSignal)=>readModel(new GLTFLoader(),key,map.paths[key],map.presentation?.[key],signal)
  }:undefined
  const art=manifest.characters?.length?{list:manifest.characters,read:inflate}:undefined
  const readVehicle=__GLB__&&map.vehicleDetails?.length?
    (key:string,signal:AbortSignal)=>readModel(new GLTFLoader(),key,map.paths[key],map.presentation?.[key],signal):undefined
  const readBody=map.guestBodies?
    (id:string)=>Object.hasOwn(map.guestBodies!,id)?resources.read(map.guestBodies![id]):undefined
    :undefined
  return {def,body,atelier,models,details,regional,art,readVehicle,...readBody&&{readBody}}
}
export type Assets=Awaited<ReturnType<typeof assets>>
