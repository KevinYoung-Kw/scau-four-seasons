// SPDX-License-Identifier: MIT
import type {SurfaceData} from '../content/surface'
import type {Vec} from '../content/schema'

// Retain the ID already published by map.ground. A frontage used the
// original address. A site cut published the current one. Both directions
// need to find the *current* cell, including transplants across tile edges.
export const treeID=(x:number,z:number)=>'ground.tree.'+Math.round(x*10)+'.'+Math.round(z*10)
type Move={id:string;alias?:string;earlier?:string;street?:boolean;from:Vec;owner:string;source:string}
type Index={origins:ReadonlyMap<number,Move>;moved:ReadonlyMap<string,number>}
const cache=new WeakMap<SurfaceData,Index>()
function index(s:SurfaceData){
  const found=cache.get(s)
  if(found)return found
  const origins=new Map<number,Move>(),moved=new Map<string,number>()
  const street=s.layers?.relief?.spec.transplants??[]
  const surveyed=new Set(street.map(r=>r.tree))
  const older=new Map<number,string>()
  const add=(row:number,x:number,y:number,z:number,owner:string,source:string,frontage=false)=>{
    const current=treeID(s.trees[6*row],s.trees[6*row+2]),old=treeID(x/100,z/100)
    if(surveyed.has(row)){
      if(frontage||older.has(row))throw Error('Conflicting street tree '+row)
      older.set(row,old)
      return
    }
    const id=frontage?old:current,alias=current===old?undefined:frontage?current:old
    if(origins.has(row))throw Error('Duplicate tree move '+row)
    origins.set(row,{id,alias,from:[x/100,y/100,z/100],owner,source})
    for(const address of [id,alias])if(address){
      if(moved.has(address))throw Error('Ambiguous tree address '+address)
      moved.set(address,row)
    }
  }
  for(const {spec} of s.layers?.fit?.frontages??[])for(const [row,x,y,z] of spec.transplants??[])
    add(row,x,y,z,'apron.'+spec.id,spec.source,true)
  for(const site of s.layers?.cuts?.sites??[])for(const [row,x,y,z] of site.trees??[])
    add(row,x,y,z,site.asset,site.sha256)
  for(const {tree:row,before,asset,sha256} of street){
    // The site had already published its second address when the road
    // was widened. Keep that public ID, plus both geographic aliases.
    const from=before.map(v=>Math.fround(v*.01)) as Vec
    const id=treeID(from[0],from[2]),current=treeID(s.trees[row*6],s.trees[row*6+2])
    const alias=current!==id?current:undefined,old=older.get(row)
    const earlier=old&&old!==id&&old!==alias?old:undefined
    origins.set(row,{id,from,alias,earlier,owner:asset,street:true,source:sha256})
    for(const address of [id,alias,earlier])if(address){
      if(moved.has(address))throw Error('Ambiguous street tree '+address)
      moved.set(address,row)
    }
  }
  const result={origins,moved}
  cache.set(s,result)
  return result
}
export const treeOrigins=(s:SurfaceData)=>index(s).origins

// Resolve only the explicit tree address. Avoid a second array of all
// campus coordinates. A rounded decimetre can straddle a 32 m boundary.
export function treePoint(s:SurfaceData,address:string){
  const match=/^ground\.tree\.(-?\d+)\.(-?\d+)$/.exec(address)
  if(!match)return
  const trees=s.trees,t=s.shape.tile,k=index(s).moved.get(address)
  const point=(i:number):Vec=>[trees[i],trees[i+1],trees[i+2]]
  if(k!==undefined)return point(k*6)
  const x=Number(match[1])/10,z=Number(match[2])/10
  if(Math.abs(x)>100000||Math.abs(z)>100000)return
  for(let a=Math.floor((x-.051)/t);a<=Math.floor((x+.051)/t);a++)
    for(let b=Math.floor((z-.051)/t);b<=Math.floor((z+.051)/t);b++)
      for(const i of s.forest.get(a*65536+b)??[])
        if(treeID(trees[i],trees[i+2])===address)return point(i)
}
