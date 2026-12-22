// SPDX-License-Identifier: MIT
// Bake a walkable lane graph from this revision's collision map, never screen
// positions. The route solver also checks vehicles at run time.
import {mkdirSync,writeFileSync} from 'node:fs'
import {compile} from '../../src/content/compiler'
import {loadSources} from '../../src/content/load'
import {communityInputs} from '../../src/content/community'
import {World} from '../../src/kernel/world'
import {ready} from '../../src/kernel/physics'
import {rampHeight,garage} from '../../src/adapters/arenaGarage'
import {addresses,survey} from './sites'
import {skyline} from './skyline'
import {dist,plane} from '../../src/kernel/math'
import type {Vec} from '../../src/content/schema'
await ready()
const w=new World(compile([...loadSources('campus'),...communityInputs('..')],'campus')), p=w.physics
w.run({type:'travel',id:'arena.garage.entry'})
for(const [id,g] of Object.entries(w.state.gates))if(id.startsWith('arena.door.north-'))g.mode='open'
w.advance(140)
const here:Vec=[146.5,.11,491]
const outside=w.space.navigation.outdoor!,roads=outside.roads
const {address}=survey(w)
const nodes:Vec[]=[],arcs:number[][]=[],skip=['player']
function add(x:number,z:number,y=.1,exact=false){
  const mark:Vec=[x,y,z]
  p.ensure(mark)
  const floor=p.support(mark,.25,.27,skip)
  if(!floor)return -1
  mark[1]=Math.round(floor.y*1000)/1000+.016
  if(!p.canStand(mark,undefined,.055)||nodes.some(n=>dist(n,mark)<(exact?.35:1.13)))return -1
  nodes.push(mark);arcs.push([])
  return nodes.length-1
}
// Beside the return wall and main bench. Both are reached from the same
// walk network as the public ramp and the northern entrance.
for(const point of [[162.7,-4.7,521],[145,.1,540],[168,-4.7,531],[158,.1,548]])add(point[0],point[2],point[1],true)
// Extra samples down the narrow gate, lobby, passage and the ramp.
for(const z of [486,490,494,498,502,506,510,514,517,520,524,528,531,534,537,541,545,549,554])add(146.5,z)
for(let z=486;z<=526;z+=2)add(garage.x,z,Math.max(garage.level,Math.min(garage.top,rampHeight(z))),true)
for(let x=91;x<=196;x+=3)for(let z=467;z<=557;z+=3){
  if(z<=495||x>=120&&x<=187)add(x,z)
}
for(let x=93;x<=195;x+=3)for(let z=495;z<=573;z+=3)add(x,z,garage.level)
function link(a:number,b:number){
  const start=nodes[a],end=nodes[b],d=dist(start,end)
  if(d>4.62||d<.12||Math.abs(start[1]-end[1])>plane(start,end)*.24+.08||p.traceWalk(start,end,skip))return
  const n=Math.ceil(d/.68)
  for(let j=1;j<n;j++){
    const point=start.map((v,k)=>v+(end[k]-v)*j/n) as Vec
    if(!p.support(point,.13,.19,skip))return
  }
  arcs[a].push(b);arcs[b].push(a)
}
for(let i=0;i<nodes.length;i++)for(let j=0;j<i;j++){
  const a=nodes[i],b=nodes[j]
  if(Math.abs(a[0]-b[0])<4.7&&Math.abs(a[2]-b[2])<4.7)link(i,j)
}
function closest(v:Vec){
  return nodes.reduce((at,q,i)=>dist(v,q)<dist(v,nodes[at])?i:at,0)
}
const start=closest(here)
function connect(a:number,b:number){
  if(a===b||arcs[a].includes(b))return
  arcs[a].push(b);arcs[b].push(a)
}
function reachable(){
  const found=new Set([start])
  for(const i of found)for(const j of arcs[i])found.add(j)
  return found
}
const indoor=reachable(),cells=new Map<string,number>()
// Site drops and the street grid share vertices. Join a road to an interior
// lane only through a verified outdoor approach at the northern plaza.
function street(q:Vec){
  // RoadPlanner inserts sub-cell samples to follow slopes. Rounding them
  // to road cells can cut a corner or erase a short ramp.
  const k=Math.round(q[0]*1000)+','+Math.round(q[2]*1000),other=cells.get(k)
  if(other!==undefined)return other
  const r:Vec=[q[0],outside.surfaceAt(q[0],q[2])+.016,q[2]]
  const i=nodes.length
  nodes.push(r);arcs.push([]);cells.set(k,i)
  return i
}
function lane(a:number,b:number){
  const path=outside.route(nodes[a],nodes[b])
  if(!path||path.startGap>.8||path.endGap>.8)return false
  let last=a
  for(const q of path.points.slice(1,-1)){
    const k=street(q)
    connect(last,k);last=k
  }
  connect(last,b)
  return true
}
const hubs:number[]=[]
for(const [x,z] of [[96,471],[107,482],[144,489],[162,484],[188,478]]){
  const at:Vec=[x,.116,z],near=closest(at)
  if(!indoor.has(near)||!outside.allowed(roads.cell(x,z)))continue
  const node=street(at)
  if(dist(nodes[node],nodes[near])>2.6||p.traceWalk(nodes[node],nodes[near],skip))continue
  connect(near,node);hubs.push(node)
}
if(!hubs.length)throw Error('Missing access to campus')
const locations=addresses.flatMap(entry=>{
  const point=address(entry)
  if(!point){
    if(entry[3])throw Error('Missing site '+entry[0])
    console.log('Skipped exposed site',entry[0])
    return []
  }
  const {key,label,kind,drop,at,stand,yaw}=point
  const node=street(drop),access=street(stand)
  if(!outside.clear(drop,stand))throw Error('Unreachable supplies '+label)
  connect(node,access)
  hubs.push(node)
  return [{key,label,kind,at,yaw,node,access}]
})
// Pick road centres throughout the surveyed area. Every connection uses the
// same planner as campus walking, including its bridge and water checks.
const grid=new Map<string,{k:number;score:number}>(),step=108
for(let k=0;k<roads.cost.length;k++){
  const cost=roads.cost[k]&63
  if(!cost||cost>18)continue
  const x=roads.x(k),z=roads.z(k),u=Math.round(x/step),v=Math.round(z/step)
  if(x>82&&x<205&&z>461&&z<584)continue
  const cell=u+','+v,score=Math.hypot(x-u*step,z-v*step)+cost*3
  if((grid.get(cell)?.score??Infinity)<=score||!outside.allowed(k))continue
  grid.set(cell,{k,score})
}
for(const {k} of grid.values()){
  const point=outside.point(k)
  if(hubs.every(i=>plane(nodes[i],point)>35))hubs.push(street(point))
}
const attempted=new Set<string>()
for(const a of hubs){
  const near=hubs.filter(i=>i!==a&&plane(nodes[i],nodes[a])<232)
    .sort((i,j)=>plane(nodes[i],nodes[a])-plane(nodes[j],nodes[a]))
  for(const b of near.slice(0,5)){
    const key=a<b?a+'-'+b:b+'-'+a
    if(attempted.has(key))continue
    attempted.add(key)
    lane(a,b)
  }
}
let live=reachable()
for(const a of [...new Set(hubs)]){
  if(live.has(a))continue
  const near=hubs.filter(i=>live.has(i)).sort((i,j)=>plane(nodes[i],nodes[a])-plane(nodes[j],nodes[a]))
  for(const b of near.slice(0,3))if(lane(a,b)){live=reachable();break}
}
const local=[
  {label:'体育馆地下车库',kind:'kit',at:[163.58,-4.684,521.2],yaw:-1.57,stand:[162.7,-4.7,521]},
  {label:'主球场西侧长凳',kind:'duffel',at:[145.323,.116,539.067],yaw:0,stand:[145,.1,540]}
] as const
for(const site of local){
  const node=closest([...site.stand])
  if(!indoor.has(node)||dist(nodes[node],[...site.at])>2.3)throw Error('Interior not connected '+site.label)
  locations.push({label:site.label,kind:site.kind,at:[...site.at],yaw:site.yaw,node,access:node,key:undefined})
}
const output=[...live].sort((a,b)=>a-b),id=new Map(output.map((idx,i)=>[idx,i]))
const coords=output.map(i=>nodes[i].map(n=>Math.round(n*1000)/1000))
const edges=output.map(i=>arcs[i].filter(j=>i<j&&live.has(j)).map(j=>id.get(j)))
const sites=locations.map(({node,access,...site})=>{
  if(!live.has(node)||!live.has(access))throw Error('No path to '+site.label)
  return {...site,node:id.get(node),access:id.get(access)}
})
for(const district of roads.meta.districts){
  if(!sites.some(site=>site.key===district[0]))throw Error('Missing district '+district[0])
}
const bounds=outside.data.shape
const area=[bounds.x,bounds.z,bounds.width,bounds.height]
const stops=hubs.filter(i=>live.has(i)).map(i=>id.get(i))
console.log('Connected',coords.length,'nodes,',stops.length,'hubs,',sites.length,'sites,',indoor.size,'arena nodes')
if(coords.length>=65536||sites.length<32||indoor.size<400||!live.has(closest([168,-4.7,531])))throw Error('Missing campus access')
mkdirSync('local/outing',{recursive:true})
writeFileSync('local/outing/lanes.json',JSON.stringify({coords,edges,sites,area,stops}))
writeFileSync('local/outing/world.txt',w.def.version)
writeFileSync('local/outing/skyline.bin.gz',skyline(w.def))
w.dispose()
