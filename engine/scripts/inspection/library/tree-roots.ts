// SPDX-License-Identifier: MIT
// Audit the same instances and IDs as the renderer, picker and map.ground.
// Keep the vertical reference separate from the nearest walking surface.
import {writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {compile} from '../../../src/content/compiler'
import {loadSources} from '../../../src/content/load'
import {families,family} from '../../../src/content/landscape'
import {surfaceFor} from '../../../src/content/surface'
import type {WorldDef} from '../../../src/content/schema'
import {plantingFor} from '../../../src/adapters/sitePlantings'
import {spraysFor} from '../../../src/adapters/siteSprays'
import {treeID,treeOrigins} from '../../../src/adapters/treeIdentity'
import {planGrove} from '../../../src/view/grounds/grovePlan'
import {trunkPaint} from '../../../src/view/botany/treeStyles'
import claims from './terrain-owners.json'

const precision=(x:number)=>Math.round(x*10000)/10000
type Reference={
  basis:'forest'|'site'|'box'|'boundary'
  addresses?:{before:string;current:string}
  planting?:{site:string;row:number}
  row?:number;from?:number[];contact:string;reservedBy?:string;source?:string;alias?:string;earlier?:string;street?:boolean;baseY?:number;wash?:number
}
export function treeRoots(game:WorldDef){
  const s=surfaceFor(game),atlas=game.atlas
  if(!s||!atlas)throw Error('A mounted campus is required')
  const boxes=game.entities.flatMap(e=>/^grounds\.grove-\d+$/.test(e.id)&&e.body?.shape==='box'?
    [{id:e.id.slice('grounds.'.length),center:e.p,size:e.body.size}]:[])
  const garden=planGrove(boxes)
  const instances=plantingFor(atlas)?.trees??[]
  const crowns=Array.from(spraysFor(atlas)?.byId.values()??[],({id,name,p,source,sprays})=>
    ({id,name,p,source,sprays:sprays.length}))
  const owners=new Map<number,string>()
  const origins=treeOrigins(s)
  for(const site of s.layers?.cuts?.sites??[])for(const [index] of site.trees??[]){
    if(owners.has(index))throw Error('Duplicate owned root '+index)
    owners.set(index,site.asset)
  }
  const brush=trunkPaint(s),frame=s.shape
  // Also usable by a base campus predating the optional terrain module.
  const displacement=s.layers&&'relief' in s.layers?s.layers.relief as
    {at(x:number,z:number):number}|undefined:undefined
  const byFamily:Record<string,number>={}
  const record=(id:string,host:string,values:ArrayLike<number>,ref:Reference)=>{
    const x=values[0],y=values[1],z=values[2],scale=values[3],height=values[4],code=values[5]
    if(![x,y,z,code,scale,height].every(Number.isFinite)||scale<=0||height<=0||!Number.isInteger(code)||code<0||code>8)
      throw Error('Bad tree profile '+id)
    const shape=families[family(code)]
    byFamily[shape]=(byFamily[shape]??0)+1
    const ground=s.height(x,z)
    const support=s.levels(x,z).sort((a,b)=>Math.abs(a.y-y)-Math.abs(b.y-y))[0]
    const dy=displacement?.at(x,z)??0
    return {id,host,shape,code,p:[x,y,z].map(precision),scale:precision(scale),height:precision(height),...ref,
      ground:precision(ground),relief:precision(dy)||undefined,
      inset:ref.baseY!==undefined?precision(y-ref.baseY):undefined,
      support:support?.id,residual:support?precision(y-support.y):null}
  }
  const held=new Map<number,string>()
  for(const {treeRows,owner} of claims)for(const row of treeRows){
    if(held.has(row)||row>=s.trees.length/6)throw Error('Invalid tree reservation '+row)
    held.set(row,owner)
  }
  const rows=[]
  for(let i=0;i<s.trees.length;i+=6){
    const x=s.trees[i],z=s.trees[i+2],row=i/6
    const current=treeID(x,z),from=origins.get(row)
    // Address the actual Float32 instance before rounding display coordinates.
    // A frontage kept the original ID while a site cut published the new one.
    const addresses=from?{before:treeID(from.from[0],from.from[2]),current}:undefined
    const contact='surface.trunk.'+Math.floor(x/frame.tile)+'.'+Math.floor(z/frame.tile)
    const boundary=x===frame.x+frame.width||z===frame.z+frame.height
    const planted=s.saplings[row-frame.trees]
    const host=planted?.asset??from?.owner??owners.get(row)??'campus'
    rows.push(record(from?.id??current,host,s.trees.subarray(i,i+6),
      {row,addresses,reservedBy:held.get(row),basis:boundary?'boundary':'forest',contact,
        alias:from?.alias,earlier:from?.earlier,street:from?.street,from:from?.from,wash:brush.get(row),
        source:planted?game.models[planted.asset].sha256:from?.source,
        planting:planted&&{site:planted.site,row:planted.row}}))
  }
  for(const [i,root] of garden.roots.entries()){
    const box=boxes[i],id='grounds.'+box.id
    const baseY=precision(box.center[1]-.5*box.size[1])
    rows.push(record(id,'arena',root,{basis:'box',contact:id,baseY}))
  }
  for(const t of instances){
    rows.push(record(t.id,t.host,[...t.p,t.radius,t.h,t.code],
      {basis:'site',contact:t.contact.spans[0][0],baseY:t.contact.ends[0],source:t.source,wash:t.white||undefined}))
  }
  const ordinary=rows.filter(r=>r.basis==='forest')
  const summary={count:rows.length,forest:s.trees.length/6,survey:frame.trees,saplings:s.saplings.length,
    reserved:held.size,assigned:owners.size+s.saplings.length,arena:garden.roots.length,
    planted:instances.length,byFamily,changed:rows.filter(r=>r.relief).length,crownOnly:crowns.length,
    boundary:rows.filter(r=>r.basis==='boundary').length,transplants:origins.size,
    otherLevels:ordinary.filter(r=>r.support&&!r.support.startsWith('surface.ground.')).length,
    missing:ordinary.filter(r=>r.residual===null).length,
    over8cm:ordinary.filter(r=>r.residual!==null&&Math.abs(r.residual)>.08).length}
  const addresses=rows.flatMap(r=>[r.id,r.alias,r.earlier].filter(Boolean))
  if(new Set(addresses).size!==addresses.length)throw Error('Tree address collision')
  return {version:2,world:game.version,contact:atlas.contact.sha256,geometry:atlas.geometry.sha256,
    layers:atlas.layers?.map(v=>[v.path,v.sha256]),summary,rows,crowns}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [target]=process.argv.slice(2)
  if(!target)throw Error('tree-roots.ts <new tree list.json>')
  const data=treeRoots(compile(loadSources('campus'),'campus'))
  writeFileSync(target,JSON.stringify(data)+'\n',{flag:'wx'})
  console.log(data.summary)
}
