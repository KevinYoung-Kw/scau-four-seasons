// SPDX-License-Identifier: MIT
import type {Vec} from '../../src/content/schema'
import type {Stock,Catalog} from '../../src/systems/inventory'
import {clamp,delta,dist,dot,plane,vadd} from '../../src/kernel/math'
import type {Network} from './lanes'
import type {Carrier} from '../../src/systems/campusBag'
import type {World} from '../../src/kernel/world'

export type Pace='quick'|'standard'
export type Phase='flight'|'fall'|'glide'|'play'|'over'
export type Cache={uid:number;p:Vec;name:string;items:Stock;opened:boolean;loot:boolean;claimed:boolean;kind:Carrier;yaw:number;access?:number}
export type Port={code:string;title:string;p:Vec;opens:number;closes:number;seconds:number;limit:number;used:number;permit:boolean}
export const span=(pace:Pace)=>pace==='quick'?660:1440
export const people=['你','云杉','白榄','树影','飞羽','小满','初七','山雀','蓝桉','风铃','荔枝','阿禾',
  '夏木','重阳','秋分','林海','小棠','飞蓬','芒种','雁归','晨露','翠竹','墨兰','霜降']
export function inGarage([x,y,z]:Vec){
  return y<-1.4&&x>87.6&&x<199&&z>481.6&&z<577.4
}
export function locationOf(w:World,p:Vec){
  if(inGarage(p))return '体育馆 · 地下车库'
  const {name,region}=w.locality.at(p)
  return region&&name!==region&&!name.startsWith(region)?region+' · '+name:name
}
export function randomSource(seed:number){
  let n=seed>>>0
  return ()=>{
    n=(Math.imul(n,1664525)+1013904223)>>>0
    return n/4294967296
  }
}
export const atHeight=(p:Vec,height=1.17):Vec=>[p[0],p[1]+height,p[2]]
export const times=(s:number)=>{
  const t=Math.ceil(Math.max(s,0))
  return String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0')
}
export function exits(net:Network,duration:number):Port[]{
  // Stagger the free exits. B is on the parking level, directly below the
  // venue, so an XZ distance check alone cannot start its countdown.
  const stops:[string,string,number,number,number][]=[
    ['A','图书馆前',.035,.57,5],['B','体育馆地下车库',0,.64,4],
    ['C','体育馆北门',.09,.58,6],['D','华山西门',.04,.46,5],
    ['E','燕山车棚',.07,.54,5],['F','启林北桥',.03,.51,6],
    ['G','东南校门',.06,.49,5],['H','西南门',.02,.56,5],
    ['J','东区运动场',.16,.7,6],['K','教三北门',.19,.7,6],
    ['L','启林南宿舍区',.12,.64,6],['M','西湖步桥',.14,.63,6]
  ]
  return stops.map(([code,title,a,b,seconds])=>{
    const site=net.data.sites.find(s=>s.label===title)!
    const p:Vec=code==='B'?[168,-4.684,531]:[...net.points[site.node]]
    return {code,title,p,opens:Math.round(duration*a),closes:Math.round(duration*b),seconds,
      limit:code==='B'?2:4,used:0,permit:code==='B'}
  })
}
export function availability(exit:Port,age:number,ticket:boolean){
  if(age>=exit.closes||exit.used>=exit.limit)return 'closed'
  if(age<exit.opens)return 'wait'
  if(exit.permit&&!ticket)return 'locked'
  return 'open'
}
export type Ring={p:Vec;r:number;next:Vec;target:number;stage:number;moving:boolean;seconds:number;closing:boolean}
export const stages=[0,.275,.50,.69,.84,.935,1]
export function makeCircles(net:Network,rand:()=>number){
  const [x,z,width,height]=net.data.area
  const start=[x+width/2,0,z+height/2],radius=Math.ceil(Math.hypot(width,height)/2)+8
  // All finale locations have open sky, level support, and a route from
  // the campus road component. Nested discs never grow over a prior edge.
  const ground=net.data.sites.filter(s=>s.key)
  const last=net.points[ground[Math.floor(rand()*ground.length)].node]
  return [radius,1320,770,340,106,28,0].map(r=>{
    const u=1-r/radius
    return [start[0]+(last[0]-start[0])*u,start[2]+(last[2]-start[2])*u,r,last[1]]
  })
}
export function circleAt(series:number[][],t:number,duration:number):Ring{
  const fraction=clamp(t/duration)
  const step=Math.min(stages.length-2,stages.filter(b=>b<=fraction).length-1)
  const from=series[step],to=series[step+1],start=stages[step],end=stages[step+1]
  const move=start+(end-start)*(step===0?.36:step>=4?.23:.26)
  const q=clamp((fraction-move)/(end-move))
  return {p:[from[0]+(to[0]-from[0])*q,from[3],from[1]+(to[1]-from[1])*q],
    r:from[2]+(to[2]-from[2])*q,next:[to[0],to[3],to[1]],target:to[2],
    stage:step+1,moving:fraction>=move,seconds:Math.max(0,(fraction<move?move:end)*duration-t),closing:fraction>=.7}
}
export function outside(p:Vec,ring:Ring){
  return plane(p,ring.p)>ring.r||ring.stage>=4&&inGarage(p)||
    ring.stage>=6&&Math.abs(p[1]-ring.next[1])>8
}
export function supply(types:Catalog,rand:()=>number,rare:boolean):Stock{
  const choose=<T>(rows:T[])=>rows[Math.floor(rand()*rows.length)]
  const possible=[...types.values()].filter(t=>t.id!=='token'&&t.id!=='permit')
  const options=['bandage','water','bar','milk','pads','pods','tea','cold','tape']
  const chest:Stock={}
  function push(id:string){chest[id]=(chest[id]??0)+1}
  push(choose(options))
  if(rand()<.49)push('pods')
  if(rand()<(rare?.42:.18))push('permit')
  const n=rare?3:2
  for(let i=0;i<n;i++){
    const r=rand()
    const tier=rare&&i===0?(r<.045?5:r<.37?4:3):r<.008?5:r<.044?4:r<.16?3:r<.42?2:r<.7?1:0
    push(choose(possible.filter(t=>t.quality===tier)).id)
  }
  return chest
}
export const carrierName:Record<Carrier,string>={pack:'旅行背包',duffel:'训练包',folio:'资料袋',cooler:'保温袋',kit:'急救包'}
export function buildCaches(net:Network,types:Catalog,rand:()=>number,drop?:Vec){
  const sites:Cache[]=[]
  // One reliable find at each jump landmark. Other buildings rotate. Never
  // fill in the gaps between landmarks with a line of starter crates.
  const options=net.data.sites.map(s=>({s,roll:rand()})).sort((a,b)=>a.roll-b.roll)
  const accept=(s:typeof options[number]['s'])=>{
    const cellar=inGarage(s.at)
    const rare=cellar||s.label==='主球场西侧长凳'||rand()<.18
    const items=supply(types,rand,rare)
    if(s.kind==='kit')items.bandage=(items.bandage??0)+1
    if(s.kind==='cooler')items.water=(items.water??0)+1
    if(s.key==='gym')items.permit=1
    sites.push({uid:sites.length+1,p:[...s.at],items,name:s.label+' · '+carrierName[s.kind],kind:s.kind,
      yaw:s.yaw,access:s.access,loot:false,opened:false,claimed:false})
  }
  for(const {s} of options)if(s.key||inGarage(s.at)||drop&&plane(drop,s.at)<24)accept(s)
  for(const {s} of options){
    if(sites.length>=26)break
    if(s.key||inGarage(s.at)||sites.some(c=>plane(c.p,s.at)<105))continue
    accept(s)
  }
  return sites
}
// Segment versus an upright capsule, sampled at the nearest height to the
// interval on its axis. The same solver is used for every side of a tag.
export function contact(a:Vec,b:Vec,feet:Vec,height:number,radius=.38){
  const v=delta(b,a),d=delta(feet,a),h=v[0]*v[0]+v[2]*v[2]
  const t=clamp((d[0]*v[0]+d[2]*v[2])/Math.max(h,1e-9))
  const axis:Vec=[feet[0],clamp(a[1]+v[1]*t,feet[1]+radius,feet[1]+height-radius),feet[2]]
  const n=dot(v,v),m=delta(axis,a)
  if(dot(m,m)<radius*radius)return 0
  const along=dot(v,m),det=along*along-n*(dot(m,m)-radius*radius)
  if(det<0||n<1e-10)return Infinity
  const hit=(along-Math.sqrt(det))/n
  return hit<0||hit>1?Infinity:hit
}
