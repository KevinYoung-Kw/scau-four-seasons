// SPDX-License-Identifier: MIT
// Camera positions for the optional offline tree index. No changes to travel,
// collision, navigation or tree identity are needed in the game itself.
import {writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {enterWorld,postcard} from '../../../src/app/entry'
import {compile} from '../../../src/content/compiler'
import {loadSources} from '../../../src/content/load'
import type {Vec,WorldDef} from '../../../src/content/schema'
import {ready} from '../../../src/kernel/physics'
import {World} from '../../../src/kernel/world'
import {treeRoots} from './tree-roots'

type Tree={p:number[];height:number}
type Issue='outside'|'unsupported'|'wet'|'edge'|'blocked'|'level'|'occluded'
type View={location:string;distance:number;support:string;nearby?:true}
type Approach=(View|{anchor:string;distance:number})&{prior?:Issue}
const directions=[0,8,4,12,2,14,6,10,1,15,7,9,3,13,5,11]
const attempts=[3.8,2.7,5.6,7.5,10].flatMap(d=>directions.map(i=>
  [d*Math.sin(i*Math.PI/8),d*Math.cos(i*Math.PI/8)] as const))
const rim=[[.44,0],[-.44,0],[0,.44],[0,-.44]]
const tenth=(n:number)=>Math.round(n*10)
// The public postcard format has a 35 m inset from the terrain edge. Keep
// far-away trees on the same side of the map, even if a named arrival is
// much farther away. The parser below remains the authority for each link.
export function nearby(tree:Tree){
  const [x,,z]=tree.p
  const onMap=(n:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,n))
  const centre=[onMap(x,-1565,1565)-x,onMap(z,-1117,797)-z]
  return [[0,0],...attempts,[12,0],[0,12],[-12,0],[0,-12],[20,0],[0,20],[-20,0],[0,-20]]
    .map(([a,b])=>[a+centre[0],b+centre[1]])
    .filter(([a,b])=>Math.hypot(a,b)>9.9)
    .sort(([a,b],[c,d])=>Math.hypot(a,b)-Math.hypot(c,d))
}

// Use exactly the decimetre landing parsed by the public entry point, not
// its unrounded predecessor. A few cm can put an arrival on a curb or sill.
export function address(tree:Tree,u:number,v:number){
  const [a,,b]=tree.p,x=tenth(a+u),z=tenth(b+v)
  const yaw=(Math.round(Math.atan2(a-x/10,z/10-b)*180/Math.PI)+360)%360
  return `here_${x}_${-z}_${yaw}_0_840`
}

export function probe(w:World,tree:Tree,u:number,v:number,near=false):View|Issue{
  const loc=address(tree,u,v),pin=postcard(loc)
  if(!pin)return 'outside'
  const {x,z}=pin,p=w.physics,s=p.stream!.data
  if(!s.inBounds(x,z,.54))return 'outside'
  if(s.isWet(x,z))return 'wet'
  const foot:Vec=[x,s.height(x,z),z]
  p.ensure(foot)
  const floor=p.support(foot,1.25,1.25)
  if(!floor)return 'unsupported'
  foot[1]=floor.y+.016
  if((p.waterAt(foot)?.depth??-1)>0)return 'wet'
  if(!p.canStand(foot)||!p.support(foot,.28,.34))return 'blocked'

  const [tx,ty,tz]=tree.p,dist=Math.hypot(x-tx,z-tz)
  // Prefer a trunk sightline. On a river bank the dry promenade can be
  // above the trunk but still have a direct view into the foliage.
  const lift=foot[1]-ty
  if(!near&&(lift< -2.9||lift>Math.max(2.9,Math.min(6,.64*tree.height))))return 'level'
  for(const [dx,dz] of rim){
    const q:Vec=[x+dx,floor.y,z+dz]
    if(s.isWet(q[0],q[2])||!p.support(q,.135,.135))return 'edge'
  }
  if(near)return {location:loc,distance:Math.round(dist*10)/10,support:floor.id,nearby:true}
  const eye:Vec=[x,foot[1]+1.61,z]
  const target:Vec=[tx,ty+Math.min(Math.max(1.6,lift+1.1),tree.height*.62),tz]
  const hit=p.cast(eye,target,.045,['player'],true)
  if(hit&&hit.distance<Math.hypot(dist,target[1]-eye[1])-.78)return 'occluded'
  return {location:loc,distance:Math.round(dist*10)/10,support:floor.id}
}

export function approaches(w:World,trees:Tree[]){
  const stream=w.physics.stream!
  const anchors=w.anchors.filter(e=>e.anchor?.travel)
  if(!anchors.length)throw Error('No public arrivals')
  const byTile=trees.map(({p},i)=>({i,k:Math.floor(p[0]/16)*65536+Math.floor(p[2]/16)}))
  byTile.sort((a,b)=>a.k-b.k)
  const result=new Array<Approach>(trees.length)
  let last:number|undefined
  for(const {i,k} of byTile){
    const tree=trees[i],[x,y,z]=tree.p
    if(k!==last){
      stream.update([[x,y,z]])
      last=k
    }
    let prior:Issue|undefined
    for(const [u,v] of attempts){
      const view=probe(w,tree,u,v)
      if(typeof view==='string'){prior??=view;continue}
      result[i]={...view,prior}
      break
    }
    if(result[i])continue
    const distance=(p:Vec)=>Math.hypot(p[0]-x,p[2]-z)
    const near=anchors.reduce((a,b)=>distance(a.p)<=distance(b.p)?a:b)
    const limit=distance(near.p)
    if(limit>10||prior==='outside'){
      for(const [a,b] of nearby(tree)){
        if(Math.hypot(a,b)>limit)break
        const view=probe(w,tree,a,b,true)
        if(typeof view==='string')continue
        result[i]={...view,prior}
        break
      }
    }
    result[i]??={anchor:near.id,distance:Math.round(limit),prior}
  }
  return result
}

/** Follow the actual public link, leaving the normal world controller in
 * charge of settling each arrival. This optional author check never runs
 * while a player is browsing a map. */
export function replay(w:World,rows:ReadonlyArray<{id:string;approach:Approach}>){
  const s=w.physics.stream!.data
  let direct=0,nearby=0,named=0,maxShift=0
  const order=[...rows].sort((a,b)=>a.id.localeCompare(b.id,'en'))
  w.advance(24)
  for(const {id,approach:site} of order){
    let location:string,x:number,z:number
    if('location' in site){
      location=site.location
      const pin=postcard(location)
      if(!pin)throw Error('Invalid tree link '+id)
      x=pin.x;z=pin.z
      if(site.nearby)nearby++;else direct++
    }else{
      location=site.anchor
      const place=w.defs.get(location)
      if(!place?.anchor?.travel)throw Error('Unknown tree arrival '+id)
      x=place.p[0];z=place.p[2];named++
    }
    enterWorld(w,location)
    w.advance(18)
    const foot=w.actor.p,shift=Math.hypot(foot[0]-x,foot[2]-z)
    if(!Number.isFinite(shift)||shift>.13||!w.actor.grounded||s.isWet(foot[0],foot[2])||
       (w.physics.waterAt(foot)?.depth??-1)>0)
      throw Error('Inspect tree landing '+id+' at '+location+', actual '+foot.join(','))
    maxShift=Math.max(shift,maxShift)
  }
  return {direct,nearby,named,maxShift,ticks:18}
}

export async function treeViews(def:WorldDef,verify=false){
  const index=treeRoots(def)
  await ready()
  const world=new World(def,true)
  try{
    const views=approaches(world,index.rows)
    const rows=index.rows.map((r,i)=>({...r,approach:views[i]}))
    if(!verify)return {...index,rows}
    const run=new World(def,true)
    try{return {...index,rows,verified:replay(run,rows)}}finally{run.dispose()}
  }finally{world.dispose()}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [target,flag,...extra]=process.argv.slice(2)
  if(!target||extra.length||(flag&&flag!=='--verify'))throw Error('tree-stands.ts <new tree index.json> [--verify]')
  const index=await treeViews(compile(loadSources('campus'),'campus'),flag==='--verify')
  writeFileSync(target,JSON.stringify(index)+'\n',{flag:'wx'})
  const nearby=index.rows.filter(t=>'anchor'in t.approach).length
  console.log(index.world.slice(0,12),index.rows.length-nearby,'on foot,',nearby,'nearby anchors')
  if('verified'in index)console.log(index.verified)
}
